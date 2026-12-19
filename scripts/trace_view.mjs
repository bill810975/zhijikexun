#!/usr/bin/env node
/*
 * trace_view.mjs — turn a DSH v4 session log (jsonl / jsonl.zstd / export zip)
 * into a readable, seq-anchored view for the zhijikexun skill.
 *
 * Usage:
 *   node trace_view.mjs --session "$DSH_SESSION_ID" --out zhijikexun-work/trace
 *   node trace_view.mjs --file session.v4.jsonl(.zstd|.zip) --out DIR
 *   node trace_view.mjs --list
 *
 * Read-only with respect to the input. Writes trace.md, trace.jsonl, stats.json.
 *
 * The zstd multi-frame scanner is adapted from @deepseek-ai/dsh-session-persistence-jsonl
 * (DeepSeek Harness, Copyright (c) 2026 DeepSeek, MIT). See THIRD_PARTY_NOTICES.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const HELP = `trace_view.mjs — DSH 轨迹只读视图

用法:
  node trace_view.mjs --session "$DSH_SESSION_ID" --out zhijikexun-work/trace
  node trace_view.mjs --file /path/session.v4.jsonl[.zstd|.zip] --out DIR
  node trace_view.mjs --list
选项:
  --session ID     从 $DSH_HOME/sessions 下查找该 session 的最新日志
  --file PATH      指定 jsonl / jsonl.zstd / DSH 导出 zip
  --out DIR        输出目录（默认 zhijikexun-work/trace）
  --max-chars N    每个块在 trace.md 中最多显示的字符数，0 = 不截断（默认 1200）
  --zip-entry E    当 zip 内有多个 session.jsonl 时指定一个（unzip -Z1 FILE 可看）
  --list           打印会话日志路径（按修改时间从新到旧）
  --help
`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--list') out.list = true;
    else if (a === '--session' || a === '--file' || a === '--out' || a === '--max-chars' || a === '--zip-entry') {
      const v = argv[++i];
      if (v === undefined) throw new Error(`缺少参数值: ${a}`);
      out[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    } else out._.push(a);
  }
  return out;
}

function sessionsRoot() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'sessions');
}

function walk(dir, depth = 0, acc = []) {
  if (depth > 5) return acc;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, acc);
    else if (/^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(e.name)) acc.push(p);
  }
  return acc;
}

function listSessions() {
  const root = sessionsRoot();
  const files = walk(root).map(p => {
    let st; try { st = fs.statSync(p); } catch { return null; }
    return { p, mtime: st.mtimeMs, size: st.size };
  }).filter(Boolean).sort((a, b) => b.mtime - a.mtime);
  for (const f of files) console.log(`${new Date(f.mtime).toISOString()}\t${(f.size/1024).toFixed(0)}KB\t${f.p}`);
  if (!files.length) console.log(`(没有找到会话日志；检查 DSH_HOME=${process.env.DSH_HOME || '(unset)'} / ${root})`);
}

function findSession(id) {
  const root = sessionsRoot();
  const files = walk(root).filter(p => p.includes(id) || p.split(path.sep).some(seg => seg === id || seg === `session-${id}`));
  if (!files.length) throw new Error(`没有在 ${root} 下找到 session ${id} 的 session.v*.jsonl[.zstd]。请确认 DSH_HOME / DSH_SESSION_ID。`);
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0];
}

// DSH appends one checksummed Zstandard frame per batch; Node's one-shot
// zstdDecompressSync stops after the first frame, so scan frames ourselves.
function scanZstdFrames(buffer) {
  const ZSTD_MAGIC = 0xfd2fb528;
  const frames = [];
  let offset = 0;
  while (offset < buffer.length) {
    const start = offset;
    if (buffer.length - offset < 4) return { frames, tornStart: start };
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) throw new Error(`zstd 魔数不对（byte ${offset}）——不是 DSH 的 zstd session 日志？`);
    offset += 4;
    if (offset === buffer.length) return { frames, tornStart: start };
    const descriptor = buffer.readUInt8(offset++);
    if ((descriptor & 0x18) !== 0) throw new Error('zstd frame header 保留位非 0');
    const contentSizeFlag = descriptor >>> 6;
    const singleSegment = (descriptor & 0x20) !== 0;
    const checksum = (descriptor & 0x04) !== 0;
    const dictionaryFlag = descriptor & 0x03;
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag;
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag;
    const remaining = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes;
    if (buffer.length - offset < remaining) return { frames, tornStart: start };
    offset += remaining;
    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start };
      const bh = buffer.readUIntLE(offset, 3);
      offset += 3;
      const last = (bh & 1) !== 0;
      const bt = (bh >>> 1) & 3;
      const bs = bh >>> 3;
      if (bt === 3) throw new Error('zstd block type 非法');
      const payload = bt === 1 ? 1 : bs;
      if (buffer.length - offset < payload) return { frames, tornStart: start };
      offset += payload;
      if (last) break;
    }
    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start };
      offset += 4;
    }
    frames.push({ start, end: offset });
  }
  return { frames };
}
function decompressZstdFrames(buf) {
  const { frames, tornStart } = scanZstdFrames(buf);
  if (!frames.length) throw new Error('zstd 文件里没有完整帧（可能还在写入或格式不同）');
  const out = [];
  for (const fr of frames) out.push(zlib.zstdDecompressSync(buf.subarray(fr.start, fr.end)));
  if (tornStart !== undefined) console.error(`trace_view: 注意：最后有一个未写完的 zstd 帧（byte ${tornStart}），已跳过；稍后可重读。`);
  return Buffer.concat(out).toString('utf8');
}

function readInput(file, zipEntry) {
  if (/\.zip$/i.test(file)) {
    const listing = execFileSync('unzip', ['-Z1', file], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const candidates = listing.split(/\r?\n/).filter(x => !x.startsWith('-') && /(^|\/)session(?:\.v\d+)?\.jsonl$/.test(x) && !x.includes('__MACOSX'));
    if (!candidates.length) throw new Error('zip 里没找到 session.v*.jsonl。DSH 的 /export zip 应包含它；也可先解压再用 --file。');
    const chosen = zipEntry || candidates[0];
    if (!candidates.includes(chosen)) throw new Error(`zip 无此条目: ${chosen}。可用条目:\n${candidates.join('\n')}`);
    const text = execFileSync('unzip', ['-p', file, chosen], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
    return { text, entry: chosen, candidateCount: candidates.length };
  }
  let st;
  try { st = fs.statSync(file); } catch { throw new Error(`文件不存在: ${file}`); }
  if (st.isDirectory()) {
    const fileCandidates = walk(file);
    if (!fileCandidates.length) throw new Error(`目录里没找到 session.v*.jsonl[.zstd]: ${file}`);
    file = fileCandidates.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  }
  const buf = fs.readFileSync(file);
  const isZstd = /\.zstd$/i.test(file) || (buf.length >= 4 && buf[0] === 0x28 && buf[1] === 0xb5 && buf[2] === 0x2f && buf[3] === 0xfd);
  if (isZstd) return { text: decompressZstdFrames(buf), entry: null };
  return { text: buf.toString('utf8'), entry: null };
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const b of content) {
    if (typeof b === 'string') parts.push(b);
    else if (b && typeof b === 'object') {
      if (typeof b.text === 'string') parts.push(b.text);
      else if (b.type === 'image') parts.push('[image]');
      else if (typeof b.content === 'string') parts.push(b.content);
    }
  }
  return parts.join('\n');
}

function clip(s, max) {
  s = String(s ?? '').replace(/\r/g, '');
  if (max > 0 && s.length > max) return `${s.slice(0, max)}\n… [trace_view 已截断，原文 ${s.length} 字符；取全文请看 trace.jsonl 或原始日志]`;
  return s;
}
function oneLine(s, n = 200) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
}
function tryJSON(s) {
  try { return JSON.parse(s); } catch { return s; }
}

function argPreview(name, rawArgs) {
  let a = tryJSON(rawArgs);
  if (!a || typeof a !== 'object') return String(rawArgs ?? '');
  if (name === 'bash' && typeof a.command === 'string') return a.command;
  if (typeof a.code === 'string') return a.code;
  if (typeof a.path === 'string' && Object.keys(a).length <= 3) return JSON.stringify(a);
  if (typeof a.command === 'string') return a.command;
  return JSON.stringify(a);
}

function normalizeEvent(ev) {
  const type = ev.type || '';
  const d = ev.data || {};
  const base = { seq: ev.seq, time: ev.time, type };
  if (type === 'session') return { ...base, kind: 'session', text: JSON.stringify({ id: ev.id ?? d.id, cwd: ev.cwd ?? d.cwd, createdAt: ev.createdAt ?? d.createdAt, agentPreset: ev.agentPreset ?? d.agentPreset }) };
  if (type === 'user/message') return { ...base, kind: 'user', text: contentText(d.content) };
  if (type === 'assistant/message') {
    let text = '', reasoning = '', tools = [];
    for (const b of (d.message?.content || [])) {
      if (!b) continue;
      if (b.type === 'text' && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
      else if (b.type === 'reasoning' && typeof b.text === 'string') reasoning += (reasoning ? '\n' : '') + b.text;
      else if (b.type === 'tool_use' || b.type === 'toolCall') tools.push(b.name || '?');
    }
    return { ...base, kind: 'assistant', text, reasoning, tools, turn: d.turn, step: d.step };
  }
  if (type === 'tool/call') return { ...base, kind: 'tool_call', name: d.name, callId: d.callId, text: typeof d.arguments === 'string' ? d.arguments : JSON.stringify(d.arguments), turn: d.turn, step: d.step };
  if (type === 'tool/result') {
    const m = d.message || {};
    let text = contentText(m.content) || contentText(d.content);
    if (!text && d.error) text = typeof d.error === 'string' ? d.error : JSON.stringify(d.error);
    const isError = Boolean(d.error) || m.isError === true || /^Error[:\s]/.test(text);
    return { ...base, kind: 'tool_result', callId: m.toolCallId || d.callId, text, isError, turn: d.turn, step: d.step };
  }
  if (type === 'tool/ptc-dispatch') {
    return { ...base, kind: 'ptc', name: d.name, callId: d.rootCallId, subCallId: d.subCallId, text: contentText(d.content), isError: Boolean(d.isError), turn: d.turn, step: d.step };
  }
  if (type === 'todo/write') return { ...base, kind: 'todo', text: (d.todos || []).map(t => `- [${t.status}] ${t.content}`).join('\n') };
  if (type === 'turn/start') return { ...base, kind: 'turn_start', text: `turn ${d.turn}` };
  if (type === 'turn/end') return { ...base, kind: 'turn_end', text: JSON.stringify(d.reason ?? '') };
  if (type === 'session/title') return { ...base, kind: 'title', text: d.title };
  if (type === 'goal/change') return { ...base, kind: 'goal', text: JSON.stringify(d.goal ?? d, null, 0) };
  if (type === 'deliverables/presented') return { ...base, kind: 'deliverable', text: JSON.stringify(d, null, 0) };
  if (type === 'workspace/changes') return { ...base, kind: 'changes', text: JSON.stringify(d, null, 0) };
  if (type === 'command/run' || type === 'command/done') return { ...base, kind: 'command', text: JSON.stringify(d, null, 0) };
  if (type === 'compaction/start' || type === 'compaction/end' || type === 'compaction/summary' || type === 'compaction/prune') return { ...base, kind: 'compaction', text: JSON.stringify(d, null, 0) };
  return { ...base, kind: 'other', text: '' };
}

function renderBlock(n, max) {
  if (n.kind === 'session' || n.kind === 'turn_start') return null;
  if (n.kind === 'other') return null;
  const head = `#### T#${n.seq} · ${n.type}${n.name ? ' · ' + n.name : ''}`;
  if (n.kind === 'user') return `${head}\n\n${clip(n.text, max)}\n`;
  if (n.kind === 'assistant') {
    let out = head;
    if (n.reasoning) out += `\n\n**模型自述（reasoning，不是事实）**\n\n${clip(n.reasoning, max)}`;
    if (n.text) out += `${n.reasoning ? '\n\n**回复正文**' : '\n\n'}${clip(n.text, max)}`;
    return out + '\n';
  }
  if (n.kind === 'tool_call') {
    return `${head}\n\n调用摘要：\n\n\`\`\`text\n${clip(argPreview(n.name, n.text), max)}\n\`\`\`\n\n（原始参数见 trace.jsonl；callId=${n.callId}）\n`;
  }
  if (n.kind === 'tool_result') return `${head}${n.isError ? ' · ERROR?' : ''}\n\n${clip(n.text || '(empty)', max)}\n`;
  if (n.kind === 'ptc') return `${head}${n.isError ? ' · ERROR?' : ''}\n\n${clip(n.text || '', Math.min(max, 500))}\n`;
  if (n.kind === 'todo') return `${head}\n\n${clip(n.text, max)}\n`;
  if (n.kind === 'turn_end') return `${head} · reason=${clip(n.text, 500)}\n`;
  if (n.kind === 'title') return `${head} · ${oneLine(n.text, 200)}\n`;
  if (n.kind === 'goal' || n.kind === 'deliverable' || n.kind === 'changes' || n.kind === 'command' || n.kind === 'compaction') return `${head}\n\n${clip(n.text, max)}\n`;
  return null;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help || (!a.session && !a.file && !a.list)) { console.log(HELP); return; }
  if (a.list) { listSessions(); return; }

  const max = a.maxChars === undefined ? 1200 : Number(a.maxChars);
  if (!Number.isFinite(max) || max < 0) throw new Error('--max-chars 必须是非负数字');
  const out = a.out || 'zhijikexun-work/trace';

  let file = a.file;
  if (!file && a.session) file = findSession(a.session);
  if (!file && !a.session) {
    if (!process.env.DSH_SESSION_ID) throw new Error('没给 --file 或 --session，且没有 DSH_SESSION_ID');
    file = findSession(process.env.DSH_SESSION_ID);
  }
  file = path.resolve(file);
  const { text, entry, candidateCount } = readInput(file, a.zipEntry);

  const lines = text.split(/\r?\n/).filter(Boolean);
  const records = [];
  let parseErrors = 0;
  for (const line of lines) {
    try { records.push(JSON.parse(line)); } catch { parseErrors++; }
  }
  if (!records.length) throw new Error('没有解析出事件。确认输入是 DSH JSONL 会话日志。');
  records.sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0));

  const norm = [];
  const counts = {};
  let sessionInfo = null;
  for (const ev of records) {
    const n = normalizeEvent(ev);
    norm.push(n);
    counts[n.type] = (counts[n.type] || 0) + 1;
    if (n.kind === 'session' && !sessionInfo) {
      try { sessionInfo = JSON.parse(n.text); } catch { sessionInfo = undefined; }
    }
  }

  const seqVals = norm.map(n => n.seq).filter(n => Number.isFinite(n));
  const firstSeq = seqVals.length ? Math.min(...seqVals) : null;
  const lastSeq = seqVals.length ? Math.max(...seqVals) : null;

  // Heuristic hints only: must be verified against the raw event.
  const signals = [];
  for (const n of norm) {
    if (signals.length >= 40) break;
    if (n.kind === 'tool_result' && n.isError) signals.push({ seq: n.seq, why: 'tool_result 看起来是错误', excerpt: oneLine(n.text, 220) });
    else if (n.kind === 'turn_end' && /aborted|error|fail/i.test(n.text)) signals.push({ seq: n.seq, why: 'turn_end 非正常结束?', excerpt: oneLine(n.text, 220) });
    else if ((n.kind === 'tool_result' || n.kind === 'assistant') && /\b(FAILED|Traceback|AssertionError|command not found)\b/.test(n.text || '')) signals.push({ seq: n.seq, why: '失败线索（正则启发式）', excerpt: oneLine(n.text, 220) });
  }

  fs.mkdirSync(out, { recursive: true });
  let md = `# DSH 轨迹视图 · ${sessionInfo?.id || a.session || path.basename(file)}\n\n`;
  md += `> 这是只读脚本生成的**速读视图**，不是原始证据本身。锚点 \`T#<seq>\` 来自原始事件。完整文本在 trace.jsonl 或原日志。\n\n`;
  const userName = path.basename(os.homedir());
  const displayPath = s => (s || '').split(os.homedir()).join('$HOME').split(userName).join('<USER>');
  md += `- source: \`${displayPath(file)}${entry ? ' :: ' + displayPath(entry) : ''}\`\n`;
  if (candidateCount > 1) md += `- 注意：zip 内有 ${candidateCount} 个 session 日志，当前选了 \`${entry}\`；可用 --zip-entry 指定别的。\n`;
  md += `- session id: \`${sessionInfo?.id || '?'}\`\n- cwd: \`${(sessionInfo?.cwd || '?').replace(os.homedir(), '$HOME')}\`\n`;
  md += `- events: ${norm.length}; first seq=${firstSeq}; last seq=${lastSeq}\n`;
  md += `- 最大块长度在 trace.md 中: ${max || '不截断'}; parse errors=${parseErrors}\n\n`;
  md += `各级标题是 turn 边界；\`T#seq\` 是原始事件序号。\n\n`;

  for (const n of norm) {
    if (n.kind === 'turn_start') { md += `\n---\n\n## Turn ${n.text.replace(/^turn /, '')}  (T#${n.seq})\n\n`; continue; }
    if (n.kind === 'session') continue;
    const block = renderBlock(n, max);
    if (block) md += block + '\n';
  }

  fs.writeFileSync(path.join(out, 'trace.md'), md);
  fs.writeFileSync(path.join(out, 'trace.jsonl'), norm.map(x => JSON.stringify(x)).join('\n') + '\n');
  const stats = {
    input: displayPath(file),
    zipEntry: entry ? displayPath(entry) : null,
    sessionId: sessionInfo?.id || null,
    cwd: sessionInfo?.cwd ? displayPath(sessionInfo.cwd) : null,
    createdAt: sessionInfo?.createdAt || null,
    events: norm.length,
    firstSeq,
    lastSeq,
    counts,
    parseErrors,
    maxChars: max,
    note: 'signals are heuristic candidates, verify each against raw evidence',
    signals,
  };
  fs.writeFileSync(path.join(out, 'stats.json'), JSON.stringify(stats, null, 2) + '\n');
  console.log(`trace_view: ${norm.length} events -> ${out}/trace.md, trace.jsonl, stats.json`);
  console.log(`session=${sessionInfo?.id || '?'} firstSeq=${firstSeq} lastSeq=${lastSeq} signals=${signals.length}`);
  if (candidateCount > 1) console.log(`NOTE: zip had ${candidateCount} session logs; selected ${entry}. Use --zip-entry for another.`);
}

try { main(); } catch (err) { console.error('trace_view: ' + (err?.stack || err)); process.exit(1); }
