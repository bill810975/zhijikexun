# 智迹可循 · DSH skill

版本 0.1.0 · 2026-12-19

把一个真实的 AI 智能体工程过程，重构成 **有证据、分层次、能复现** 的教学包。

它不是“把日志改写成故事”，而是让学习者看见：任务要做到什么才算成功、agent 当时看到了什么证据、为什么选这一步、失败是如何被证伪的、结果到底证明了什么。教学包还配套复现实验、自测、三级提示和迁移任务。

> 本项目是独立开源的社区 skill，与 DeepSeek Harness 官方无隶属关系，也不代表官方意见。

## 核心能力与设计对应

| 能力 | 在 skill 里怎么落实 |
|---|---|
| 不干扰智能体正常工作 | 不挂实时钩子、不改轨迹；事后只读 DSH 已落盘的 session 日志（或用户导出的 ZIP） |
| 有证据 | 每个事实断言带 E 编号 → `evidence.json` → `T#seq` 原文锚点；inference 不能单独支持 outcome |
| 分层次 | L0 一分钟俯瞰 → L1 主线重走 → L2 深挖；题目另分 ★/★★/★★★，另有 5/20/60–90 分钟三条阅读路线 |
| 能复现 | `02-reproduce.md` 写起点基线、环境、步骤、预期观察、成功判据；每步标“未实测/已复测”，manifest 写 `reproductionStatus` |
| 自测 | 5–8 题，每题映射学习目标 G#，答案单源放教师版 |
| 提示 | 每题 H1 定向 → H2 线索 → H3 关键步骤的三级折叠提示 |
| 迁移 | 换场景/约束/数据的任务 + 可直接开始的起点材料 + 0–3 档 rubric |

## 安装

### 让 agent 帮你安装（复制下面这段发给它）

```text
请帮我安装「智迹可循」DSH skill。

仓库：https://github.com/bill810975/zhijikexun

安装说明：
1. 这是一个 DSH skill，不是 npm 包，也不是 DSH 插件。仓库根目录就是 skill 根目录，入口是根目录的 SKILL.md；references/ 和 scripts/ 都是它自带的资源。不需要 cherry-pick，也没有需要另外安装的组件、依赖或构建步骤（不用 npm install）。只安装这一个 skill，不要把仓库拷进我的业务源码目录，也不要改 DSH 的其它配置。
2. 安装位置二选一：
   - 仅当前项目可用（优先）：<项目根>/.dsh/skills/zhijikexun/
   - 所有项目可用：$DSH_HOME/skills/zhijikexun/（在 DSH 里用 echo "$DSH_HOME" 查看；没有设置时一般是 ~/.dsh/skills/zhijikexun/）
   不确定选哪个就先问我。
3. 目标目录不存在时，创建父目录并执行：
   git clone --depth 1 https://github.com/bill810975/zhijikexun.git <目标目录>
   如果目标已存在，不要覆盖：先告诉我它是不是已经安装过，并问我要不要用 git -C <目标目录> pull --ff-only 更新。
4. 完成后确认 <目标目录>/SKILL.md 存在，且开头的 frontmatter 里 name: zhijikexun。告诉我安装到了哪里、选的是项目级还是用户级、是否需要新开 DSH 会话。不要执行这个 skill 的内容。

如果我的 DSH 还没装，请先告诉我，不要擅自安装 DSH。
```

### 手动安装

本目录本身就是一个 DSH skill（`SKILL.md` 是入口）。

1. **项目内安装（推荐先试用）**：把整个 `zhijikexun/` 文件夹放到当前项目的
   `.dsh/skills/zhijikexun/`（即里面直接有 `SKILL.md`）。
2. **用户级安装**：把 `zhijikexun/` 放到你的 DSH 主目录下的 `skills/zhijikexun/`。
   在 DSH 的 bash 里可以用 `echo "$DSH_HOME"` 看主目录；没有设置时一般是 `~/.dsh`。
   也可以放到 `~/.agents/skills/zhijikexun/`（DSH 会扫描的另一个用户级位置）。
3. 目录结构应是这样：

   ```
   .dsh/skills/zhijikexun/
     SKILL.md
     README.md
     references/…
     scripts/…
   ```

4. 新开一个 DSH 会话（或在原会话下一条消息）说一次触发语即可。DSH 会监视 skill 目录，通常不需要重启。

`scripts/` 只需要 Node（DSH 自带 Node）；不需要另外的 API、服务器或软件包。`trace_view.mjs` 处理 DSH 的 `session.v4.jsonl.zstd` 时会用 Node 24 自带的 zstd 解压。若 `node` 不在 PATH，见 `references/dsh-trace.md` 的 `DSH_NODE_EXECUTABLE` 写法。

## 怎么用

在 DSH 里做完了（或半途卡住了）一个任务后，在同会话里直接说：

> 用智迹可循（zhijikexun）复盘刚才这次任务，面向大二学生，60 分钟，写到 `zhijikexun-pack/`。

或者指定别的会话/导出的日志：

> 用 zhijikexun 把会话 `<session-id>` 做成教学包。轨迹在 `/path/to/session.v4.jsonl`。

如果不知道会话 id，可在被分析的 DSH 会话里执行 `/export`（或会话头部“下载 Session 日志”）得到 ZIP，把 ZIP 路径直接给 agent；`trace_view.mjs` 能读 ZIP 内的 `session.v4.jsonl`。

DSH 会自动加载本 skill 的入口说明。它默认会：

1. 只读提取轨迹（含 `T#seq` 锚点）并建立证据底账；
2. 按用户原目标判 outcome，不把“agent 说完成了”当成功；
3. 选 1–3 个学习目标、2–4 个主线检查点和最多 2 个深挖点；
4. 生成教学包；
5. 跑 `scripts/check_pack.mjs` 校验引用与结构。

## 产出（默认在 `zhijikexun-pack/<slug>/`）

| 文件 | 内容 |
|---|---|
| `README.md` | 学习目标、阅读路线、文件导航 |
| `01-lesson.md` | L0 一分钟俯瞰 → L1 主线重走 → L2 深挖 |
| `02-reproduce.md` | 环境快照、复现步骤、预期观察、成功判据、未验证项 |
| `03-practice.md` | 自测、H1/H2/H3 渐进提示、迁移任务 |
| `04-teacher.md` | 目标映射、课表、答案、rubric、常见误解 |
| `05-evidence.md` | 人类可读的证据卡与局限 |
| `evidence.json` | 机器可读证据底账（E 编号 → 原文摘录 → T#seq 锚点） |
| `manifest.json` | 来源、读者、时长、outcome 等元数据 |

核心约定只有两句：**每个事实断言有证据编号；每个 outcome 有可核对的标准和证据。**

## 目录

```
zhijikexun/
  SKILL.md                     # DSH 入口（先读这个）
  references/
    evidence-rules.md          # 证据锚点、evidence.json、脱敏、自查表
    teaching-design.md         # 三层教学、自测、提示、迁移任务的设计规则
    output-contract.md         # 8 个交付文件和 manifest.json 的格式
    dsh-trace.md               # 怎么找 DSH session、怎么用 trace_view
  scripts/
    trace_view.mjs             # DSH session(.zstd/.jsonl/.zip) → 带 T#seq 的速读视图
    check_pack.mjs             # 结构 / 引用 / 锚点检查
```

## 设计底线

- **不干扰原过程**：分析只读；原工程和原会话都不改。
- **不编剧情**：轨迹没有的动机、备选方案、结果不补；推断要标明。
- **不把过程讲成流水账**：只选有因果、有证据、可迁移的 1–3 个点。
- **不把回答当能力**：自测不是复述；提示分三级；迁移任务换场景不换推理结构。
- **不泄露隐私**：先脱敏，引用只用最短片段。

## 验证状态与局限

- **已做**：在本地项目的 DSH skill 目录中验证可被发现并加载；用真实 DSH v4 会话日志验证 `trace_view.mjs` 对 zstd 多帧、jsonl 与 ZIP 三种输入产出一致、带 `T#seq` 的视图；`check_pack.mjs` 有正例/反例测试（不存在 seq 会失败，`已复测` 必须绑定 `check` 证据）。
- **还没做**：尚未覆盖多平台、多版本 DSH 的兼容性，也未完成端到端真实课程实测。完整教学包的质量仍取决于输入轨迹与运行模型；这是一条工作规范，不是“自动出好课”的保证。
- **使用提醒**：不要把未脱敏的真实轨迹或 `zhijikexun-work/` 中间产物提交到公开仓库；`04-teacher.md` 含全部答案与 rubric，分发给学生前请移出教师版。

## License

MIT。详见 [LICENSE](LICENSE)；`scripts/trace_view.mjs` 中的 zstd 多帧扫描逻辑改编自 DeepSeek Harness（MIT），第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
