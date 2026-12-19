#!/usr/bin/env node
/*
 * check_pack.mjs — structural / anchor checker for a zhijikexun teaching pack.
 *
 * Usage:
 *   node check_pack.mjs zhijikexun-pack/<slug> [--trace zhijikexun-work/trace/trace.jsonl]
 *
 * It checks structure and evidence references, not pedagogical quality.
 * Exit code 1 when there are errors. Warnings do not fail the check.
 */
import fs from 'node:fs';
import path from 'node:path';

const REQUIRED = ['README.md', '01-lesson.md', '02-reproduce.md', '03-practice.md', '04-teacher.md', '05-evidence.md', 'evidence.json', 'manifest.json'];
const OUTCOMES = new Set(['verified-success', 'partial', 'not-achieved', 'unknown']);
const VERDICTS = new Set(['met', 'partial', 'not-met', 'unknown']);
const KINDS = new Set(['observation', 'artifact', 'check', 'inference']);
const REPRO = new Set(['not-run', 'partial', 'verified']);
const HELP = `用法: node check_pack.mjs <pack-dir> [--trace trace.jsonl]

检查教学包结构（不是教学质量）：
- 8 个必交文件、manifest.json / evidence.json 字段
- [E##] 引用都能在 evidence.json 找到
- evidence.json 的锚点与 criteria 一致
- 如果给出 --trace：T#<seq> 存在；quote 的片段能在对应事件中检索到
- 明显未脱敏的密钥、未替换占位符
`;

function main() {
  const argv = process.argv.slice(2);
  let dir = null, tracePath = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help' || argv[i] === '-h') { console.log(HELP); return; }
    if (argv[i] === '--trace') tracePath = argv[++i];
    else if (!dir) dir = argv[i];
  }
  if (!dir) { console.error(HELP); process.exit(2); }
  dir = path.resolve(dir);
  const errors = [], warnings = [];
  const err = m => errors.push(m), warn = m => warnings.push(m);

  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { console.error('不是目录: ' + dir); process.exit(2); }
  for (const f of REQUIRED) if (!fs.existsSync(path.join(dir, f))) err(`缺必交文件: ${f}`);

  let manifest = null, evidence = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch (e) { err(`manifest.json 不是合法 JSON: ${e.message}`); }
  try { evidence = JSON.parse(fs.readFileSync(path.join(dir, 'evidence.json'), 'utf8')); } catch (e) { err(`evidence.json 不是合法 JSON: ${e.message}`); }

  if (manifest) {
    if (manifest.schema !== 'zhijikexun.pack.v1') err(`manifest.schema 应为 zhijikexun.pack.v1，实际 ${manifest.schema}`);
    for (const k of ['slug', 'title', 'language', 'createdAt', 'audience', 'durationMinutes', 'outcome', 'reproductionStatus', 'learningObjectives', 'source'])
      if (manifest[k] === undefined || manifest[k] === null || manifest[k] === '') err(`manifest 缺字段: ${k}`);
    if (manifest.durationMinutes !== undefined && (!Number.isInteger(manifest.durationMinutes) || manifest.durationMinutes < 15 || manifest.durationMinutes > 180))
      err('manifest.durationMinutes 应为 15–180 的整数');
    if (manifest.outcome && !OUTCOMES.has(manifest.outcome)) err(`manifest.outcome 非法: ${manifest.outcome}`);
    if (manifest.reproductionStatus && !REPRO.has(manifest.reproductionStatus)) err(`manifest.reproductionStatus 非法: ${manifest.reproductionStatus}`);
    if (!Array.isArray(manifest.learningObjectives) || manifest.learningObjectives.length === 0) err('manifest.learningObjectives 应为非空数组');
    else if (manifest.learningObjectives.length > 3) warn('manifest.learningObjectives 超过 3 个，考虑聚焦');
    if (manifest.source && !manifest.source.anchorScheme) warn('manifest.source 缺 anchorScheme');
    if (manifest.createdAt && isNaN(Date.parse(manifest.createdAt))) err('manifest.createdAt 不是 ISO 时间');
    if (manifest.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.slug)) warn('manifest.slug 建议用小写 kebab-case');
  }

  if (evidence) {
    if (evidence.schema !== 'zhijikexun/evidence.v1') err(`evidence.schema 应为 zhijikexun/evidence.v1，实际 ${evidence.schema}`);
    if (!evidence.source) err('evidence.source 缺失');
    if (!Array.isArray(evidence.items) || evidence.items.length === 0) err('evidence.items 应为非空数组');
    if (!Array.isArray(evidence.criteria) || evidence.criteria.length === 0) err('evidence.criteria 应为非空数组');
    if (!OUTCOMES.has(evidence.outcome)) err(`evidence.outcome 非法: ${evidence.outcome}`);
    if (manifest?.outcome && evidence?.outcome && manifest.outcome !== evidence.outcome) err('manifest.outcome 与 evidence.outcome 不一致');
    const ids = new Map();
    for (const it of evidence.items || []) {
      if (!it.id || !/^E\d+$/.test(it.id)) { err('evidence item 的 id 应为 E01 之类: ' + JSON.stringify(it.id)); continue; }
      if (ids.has(it.id)) err('evidence id 重复: ' + it.id);
      ids.set(it.id, it);
      if (!KINDS.has(it.kind)) err(`${it.id}: kind 非法 (${it.kind})`);
      if (!Array.isArray(it.anchors) || !it.anchors.length) err(`${it.id}: anchors 不能为空`);
      if (!it.limits) warn(`${it.id}: 缺 limits（不能证明什么）`);
      if (it.kind !== 'inference' && !it.quote) err(`${it.id}: 缺 quote 原文摘录`);
      if (it.kind === 'inference') warn(`${it.id}: inference 不能单独支持 outcome`);
    }
    const cids = new Set();
    for (const c of evidence.criteria || []) {
      if (!c.id) err('criterion 缺 id'); else cids.add(c.id);
      if (!VERDICTS.has(c.verdict)) err(`${c.id}: verdict 非法 (${c.verdict})`);
      for (const e of c.evidence || []) if (!ids.has(e)) err(`${c.id}: 引用了不存在的证据 ${e}`);
      if (c.verdict === 'met' && (!c.evidence || !c.evidence.length)) err(`${c.id}: met 但无 evidence`);
      if (c.verdict === 'met') {
        const direct = (c.evidence || []).some(e => ids.get(e) && ids.get(e).kind !== 'inference');
        if (!direct) err(`${c.id}: met 只能由 inference 支持 (或不存在)`);
      }
    }
    if (evidence.outcome === 'verified-success') {
      for (const c of evidence.criteria || []) if (c.verdict !== 'met') err(`outcome=verified-success 但 ${c.id} 的 verdict=${c.verdict}`);
    }
    if (evidence.outcome === 'partial') {
      if ((evidence.criteria || []).every(c => c.verdict === 'met')) warn('outcome=partial 但所有 criteria 都是 met；解释清楚存疑点');
    }
    for (const e of evidence.items || []) for (const s of e.supports || []) if (/^C\d+$/.test(s) && !cids.has(s)) warn(`${e.id}: supports 指向不存在的 criterion ${s}`);
  }

  let seqSet = null;
  if (tracePath) {
    try {
      const lines = fs.readFileSync(path.resolve(tracePath), 'utf8').split(/\r?\n/).filter(Boolean);
      seqSet = new Set();
      for (const l of lines) { try { const o = JSON.parse(l); if (o.seq !== undefined) seqSet.add(Number(o.seq)); } catch {} }
      if (!seqSet.size) warn('trace 里没读到 seq');
    } catch (e) { err(`无法读 trace: ${e.message}`); }
  }

  if (evidence) {
    const bySeq = new Map();
    if (seqSet) {
      const lines = fs.readFileSync(path.resolve(tracePath), 'utf8').split(/\r?\n/).filter(Boolean);
      for (const l of lines) { try { const o = JSON.parse(l); if (o.seq !== undefined) bySeq.set(Number(o.seq), o); } catch {} }
    }
    for (const it of evidence.items || []) {
      for (const a of it.anchors || []) {
        if (typeof a !== 'string') { err(`${it.id}: anchor 不是字符串`); continue; }
        const m = a.match(/^T#(\d+)$/);
        if (m && seqSet) {
          const seq = Number(m[1]);
          if (!seqSet.has(seq)) { err(`${it.id}: 锚点 T#${seq} 在 trace 中不存在`); continue; }
          if (it.quote && it.kind !== 'inference' && !it.quote.includes('REDACTED')) {
            const ev = bySeq.get(seq) || {};
            const hay = ((ev.text || '') + '\n' + (ev.reasoning || '')).replace(/\s+/g, ' ');
            const parts = String(it.quote).replace(/\s+/g, ' ').split(/\s*(?:…|\.\.\.)\s*/).filter(Boolean);
            const missing = parts.filter(p => p.length > 1 && !hay.includes(p));
            if (missing.length) warn(`${it.id}: T#${seq} 中未逐字找到 quote 片段（可能被截断/改写了）：${JSON.stringify(missing[0].slice(0,80))}`);
          }
        } else if (m && !seqSet) {
          warn('未提供 --trace，跳过 T#seq 存在性检查');
        }
        if (!m && !/^(L#\d+|F:.+#L\d+(?:-L?\d+)?|R#\d+)$/.test(a)) warn(`${it.id}: 非标准锚点 ${a}`);
      }
    }
  }

  // All [E##] mentions in markdown must exist; and each E should be used.
  const mdFiles = fs.readdirSync(dir).filter(f => f.endsWith('.md'));
  const used = new Set();
  for (const f of mdFiles) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of s.matchAll(/\bE\d{2,}\b/g)) {
      used.add(m[0]);
      if (evidence?.items && !evidence.items.some(x => x.id === m[0])) err(`${f}: 引用了不存在的证据 ${m[0]}`);
    }
    if (/\{\{[^}]+\}\}/.test(s)) err(`${f}: 还有 {{…}} 模板占位符`);
    if (/\b(TODO|TBD|待补|此处省略)\b/i.test(s)) warn(`${f}: 占位式文字 TODO/TBD/待补（确认不是必要内容）`);
    // obvious secret-like strings — do not print the value.
    const secretPatterns = [
      [/\bsk-[A-Za-z0-9_-]{20,}\b/g, 'OpenAI 风格 sk- 密钥'],
      [/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}\b/g, 'GitHub token'],
      [/\bAIza[0-9A-Za-z_-]{30,}\b/g, 'Google API key'],
      [/\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/g, 'Bearer token'],
    ];
    for (const [re, label] of secretPatterns) {
      if (re.test(s)) err(`${f}: 疑似未脱敏的 ${label}`);
      re.lastIndex = 0;
    }
  }
  for (const it of evidence?.items || []) if (!used.has(it.id)) warn(`证据 ${it.id} 未在任何 .md 中被引用`);
  if (!used.size) warn('教学文里没有任何 [E##] 证据引用');

  // Search for secret-like material in evidence.json too.
  if (/\bsk-[A-Za-z0-9_-]{20,}\b|\bghp_[A-Za-z0-9_]{20,}\b|\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/.test(fs.existsSync(path.join(dir, 'evidence.json')) ? fs.readFileSync(path.join(dir, 'evidence.json'), 'utf8') : '')) err('evidence.json: 疑似未脱敏的密钥');

  // Required section landmarks (soft structural checks).
  const read = f => fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '';
  const l01 = read('01-lesson.md'), l02 = read('02-reproduce.md'), l03 = read('03-practice.md'), l04 = read('04-teacher.md'), l05 = read('05-evidence.md'), lr = read('README.md');
  for (const k of ['L0', 'L1', 'L2']) if (!l01.includes(k)) err('01-lesson.md 缺 ' + k + ' 层');
  if (!/复现/.test(l02)) warn('02-reproduce.md 看起来没有复现内容');
  for (const k of ['自测', '提示', '迁移']) if (!l03.includes(k)) err('03-practice.md 缺 ' + k);
  if (/^##+\s*参考答案/m.test(l03)) warn('03-practice.md 不应自带答案；答案/rubric 统一放 04-teacher.md');
  for (const m of l02.matchAll(/已复测[^\n]{0,20}?(E\d+)/g)) {
    const it = (evidence?.items || []).find(x => x.id === m[1]);
    if (!it) err(`02-reproduce.md: 已复测引用不存在 ${m[1]}`);
    else if (it.kind !== 'check') err(`02-reproduce.md: 已复测 ${m[1]} 必须是 kind=check`);
  }
  if (manifest?.reproductionStatus === 'verified' && !(evidence?.items || []).some(x => x.kind === 'check')) err('reproductionStatus=verified 但 evidence 里没有 check 证据');
  if (manifest?.reproductionStatus === 'verified' && !/已复测/.test(l02)) err('reproductionStatus=verified 但 02-reproduce.md 没有「已复测」步骤标注');
  if (!/复现状态/.test(lr)) warn('README.md 建议写明「复现状态」');
  if (!/目标|课表|答案|rubric/i.test(l04)) warn('04-teacher.md 可能缺教师指南要素');
  if (!/证据|来源/.test(l05)) err('05-evidence.md 缺证据/来源');
  if (!/outcome|判定|结果/i.test(lr)) warn('README.md 可能没写结果判定');

  for (const w of warnings) console.log('⚠ ' + w);
  for (const e of errors) console.log('✗ ' + e);
  if (errors.length) { console.log(`\ncheck_pack: FAIL (${errors.length} errors, ${warnings.length} warnings) — ${dir}`); process.exitCode = 1; }
  else console.log(`\ncheck_pack: PASS (${warnings.length} warnings) — ${dir}`);
}
main();
