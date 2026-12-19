# 输出契约

默认输出目录：`zhijikexun-pack/<slug>/`。`slug` 用小写英文/数字/连字符。
临时 `trace.md`、`trace.jsonl`、草稿放 `zhijikexun-work/`，不要混进教学包。

## 必交文件

```
zhijikexun-pack/<slug>/
  README.md
  01-lesson.md
  02-reproduce.md
  03-practice.md
  04-teacher.md
  05-evidence.md
  evidence.json
  manifest.json
```

可以多交（如 `assets/` 的练习起点、截图或 `rubric.csv`），但不要用附件替代上面八件。若用户明确要求只给一段文本，则在回答中给出同样结构，并说明没有落盘。

### `README.md`

- 标题（含“智迹可循”与本次主题）；一句话说明：**这是从一次真实 AI 工程过程重建的，不是事后美化的标准答案**。
- 学生画像、预计时长、前置知识、学习目标（编号 G1–G3）。
- 一句 outcome（用中文：已验证成功 / 部分达成 / 未达成 / 无法判定）与一句依据；然后指向 `05-evidence.md`。
- **复现状态**一行（`not-run` 未在本机复测 / `partial` 仅部分只读复核 / `verified` 已跑通），与 `manifest.reproductionStatus` 一致。
- **3 条使用路线**：5 分钟只看 L0；20 分钟读 L1；60–90 分钟完整学习（lesson → reproduce → practice）。
- 文件导航表：一行一个文件，写清什么时候读什么。
- 来源与边界：一句话说明轨迹来源与主要未验证点；不暴露隐私。

### `01-lesson.md`

必须包含以下三级标题（层级可调整，但文字要能检索到 `L0`、`L1`、`L2`）：

- `## L0 · 一分钟俯瞰`：100–200 字，任务、结果、路径、最大转折。
- `## L1 · 主线重走`：2–4 个检查点，每个按“处境 → 看到什么 → 可选做法 → 选择与理由 → 反馈 → 验证 → 带走”。至少一个预测停顿。事实句带 `[E##]`。
- `## L2 · 深挖`：1–2 个失败分支或决策点，含反事实与未证明之处。
- `## 带走什么`：1 条可迁移的规则/检查表；不要把 `L2` 原文再说一遍。
- 末尾可以放 `## 术语小卡`，没有就省略。

正文事实性断言的引用格式：`[E03]` 或 `[E03](./05-evidence.md#e03)`。引用编号必须来自 `evidence.json`；不要引用不存在的编号。

### `02-reproduce.md`

必须能让人在干净环境里独立尝试，并区分“真复现过”和“只是照写”：

- `## 复现目标与级别`：完整从零 / 从给定起点 / 仅分析复盘（三选一），以及**成功长什么样**。
- `## 起点基线与环境快照`：起点比环境版本更重要——写 commit hash / 文件快照、依赖 lock、最小输入夹具或初始故障现场从哪来；再写 OS/架构、工作目录、工具版本、依赖。没有记录的字段写“未记录”，不要猜。
- `## 复现步骤`：编号 R1…；**每步开头**标 `〔未实测·据轨迹整理〕` 或 `〔已复测：E##〕`（后者的 E 必须是 `kind: "check"`）。每步写命令/操作、**预期观察**、失败时检查什么。危险操作要写警告和回滚。不要复制没有必要的 secret。
- `## 成功判据`：可检验的检查单（`- [ ] …`），最好给出实际命令。
- `## 常见坑`：来自轨迹的真实误路 + 一句线索；没遇到过的别写。
- `## 未复现 / 未验证`：哪些没做、为什么、需要什么。
- 如果在本机实际跑过只读复测，写清结果并给 `R#` 编号；没跑就明确说“未在本机复测”。**不要脑补预期输出**：未实测的预期观察只能标“据原轨迹”，不能伪装成你跑出来的结果。

### `03-practice.md`

- `## 自测`：5–8 题，带 ★/★★/★★★ 难度和对应的 G 编号；题干先说情境界定。不要紧邻给答案。
- `## 渐进提示`：每题 H1/H2/H3；用 `<details>` 折叠，三级由弱到强。不需要三级都写时说明缘由。
- `## 迁移任务`：1–2 个；每个有场景、**可直接开始的最小起点材料**、约束、交付物、成功标准、与源任务的同构/不同点。任务不能是原题改数字。
- **不要在这里放答案或 rubric**：用一句链接指向 `04-teacher.md`。答案与评分只有一个单源。

### `04-teacher.md`

- `## 目标—内容—评价对应`：G1… ↔ lesson 检查点 ↔ 题号 ↔ 迁移点。
- `## 建议课表`：分钟数、活动、教师动作。总时长与 README 一致。
- `## 答案与评分`：**全部**自测答案（带证据编号与推理，不只是选项字母）、全部迁移任务的参考答案/评分 rubric、常见错误的反馈。rubric 用 0–3 四档，描述“可观察表现”。
- `## 常见误解`：3–5 条，每条“学生可能会说 → 用哪个问题纠正 → 依据”。
- `## 边界与设计限制`：哪些只能算复盘、哪些复现没做、你裁剪了什么。不要宣传效果。

### `05-evidence.md`

- `<a id="e01"></a>` 放在每个证据条目前；条目编号与 `evidence.json` 一致。
- 每条包括：类型（原文/文件/复测/推断）、锚点（如 `T#184`）、最短原文摘录（代码块或引用）、支持哪条断言、**不能证明什么**。
- `## 验收标准与判定`：C1… 的标准、权重、verdict、证据编号，最后写总 outcome 和一句理由。
- `## 局限与缺口`：至少 2 条具体的证据边界（不是为了免责的空话）。
- `## 来源卡`：来源、会话 id、时间、事件数/读了哪些范围、锚点方案、脱敏记录。若来源是 zip/导出，也写。
- 如有复测：`## 复测记录`（R#1…）。

### `evidence.json`

按 `references/evidence-rules.md` 的格式。注意：字段可以多，但 `schema`, `source`, `items`, `criteria`, `outcome` 不可少。

### `manifest.json`

```json
{
  "schema": "zhijikexun.pack.v1",
  "slug": "example-slug",
  "title": "……",
  "language": "zh-CN",
  "createdAt": "2026-12-19T00:00:00+08:00",
  "audience": "有基础编程能力的大学生",
  "durationMinutes": 60,
  "outcome": "partial",
  "reproductionStatus": "not-run",
  "scope": "本次教学切片覆盖的范围（例如 Turn 2–5；舍弃了什么）",
  "learningObjectives": ["G1：……", "G2：……"],
  "source": {
    "kind": "dsh-session",
    "sessionId": "session-…",
    "locator": "脱敏后的来源位置",
    "anchorScheme": "T#<seq>"
  },
  "files": ["README.md", "01-lesson.md", "02-reproduce.md", "03-practice.md", "04-teacher.md", "05-evidence.md", "evidence.json"]
}
```

- `createdAt` 用 ISO 8601；`durationMinutes` 是 15–180 的整数；`outcome` 与 `evidence.json` 一致。
- `reproductionStatus` 只能是 `not-run | partial | verified`，且与 README、`02-reproduce.md` 的实际标注一致。默认 `not-run`：不要为了好看写 `verified`。
- `scope` 写清你选的切片（和舍弃了什么），并在证据来源卡中呼应。
- `learningObjectives` 要写 G1/G2/G3 前缀；`source.anchorScheme` 要和实际用的一致。
- 没有把握的字段可以省略，但不要编造。

## 最后检查

```sh
node "<skill_dir>/scripts/check_pack.mjs" zhijikexun-pack/<slug> --trace zhijikexun-work/trace/trace.jsonl
```

`check_pack.mjs` 是结构检查：文件/标题/引用/锚点/明显未脱敏内容。通过它不等于内容好；仍要按 `evidence-rules.md` 的自查表人工审核。若没有 trace.jsonl，可以省略 `--trace`，但就少了 seq 的真实性校验；最好提供。

通过标准的最后一关是：一个没看过原轨迹的大学生，能否只看你的包就复述任务的结局、解释一个关键判断、用给定材料做一次练习，并知道什么还没有被证明。
