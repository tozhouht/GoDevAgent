# GoDevAgent

[![ci](https://github.com/tozhouht/GoDevAgent/actions/workflows/ci.yml/badge.svg)](https://github.com/tozhouht/GoDevAgent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/godevagent.svg)](https://www.npmjs.com/package/godevagent)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**全流程研发 Agent 团队 —— 需求 → 原型 → 架构 → 详细设计 → 编码 → 测试 → 发布**

九个可组合的 Markdown Skill 加一个快捷入口，把任何编码 Agent 变成一支能自己跑完整个交付流程的团队：一条需求进去，一路自动跑到终点，**只在终验时停下**；你打回，它自己进修复循环。另有三类例外只在必要时打断你——大模型额度耗尽（冻结断点问你「暂停还是继续」）、循环超限无法自动推进（升级上报给方向）、你亲自认领的任务阻塞了下游（等你实现）。

**新项目和已有项目都能用**：在已有项目里提一条修改需求，它会先做现状盘点（摸清现有代码、跑一遍现有测试留基线），再走增量流水线，同样一次性跑到底、中间不打扰你。

**English** · [README_en.md](README_en.md)

---

## 为什么做这个

市面上的 Agent 工作流大多卡在同一个地方：每做一步就停下来问「要继续吗」。GoDevAgent 把这些打断全部去掉——人工审查只发生在**最后一次性验收**，中间由机器可判定的质量清单代替人工点头。

支撑这个设计的四个决定：

1. **质检门替代人工闸门** —— 四个自动检查点（Q1–Q4），按明确清单校验每个阶段，不合格自动返工，合格自动放行。
2. **单点验收** —— 你只看一次：验收矩阵、自动拍板的假设与决策、已知问题。通过就交付，不通过就丢缺陷清单回来。
3. **循环有上限** —— 自检 ≤2 轮、测试打回 ≤3 轮、修复迭代 ≤3 轮。绝不无限重试，超限走「升级上报」给方向性选项后停止。
4. **只在必要时打断** —— 四类合法停顿点：终验、额度中断（资源性）、升级上报（无法自动推进）、人工任务等待（你认领的任务阻塞下游）。其余全程自动。
5. **选型保守** —— 你不指定语言/框架时，按「既有栈 → 场景默认成熟锚点 → 满足硬门槛的主流替代」自动拍板，只选稳定、成熟、最适合的主流方案，**禁止尝鲜炫技**；每项附成熟度证据（版本/发布时间/背书/生态），终验可推翻。
6. **代码原地可见** —— 代码一律写在你指定的项目目录下，**不用 git worktree 隔离到别处**（免得你找不到）；有 git 环境且目录还不是仓库时自动 `git init`，没有 git 就跳过不阻断。

## 流水线

```
需求 →[Q1自检]→ 原型 → 架构 →[Q2自检]→ 详细设计(任务拆解)
  → 编码(TDD + 每任务两级评审) → 测试 →[Q4全量测试]
  → 发布包 → ★终验(唯一人工质量确认点) → 通过:交付 / 不通过:修复循环(≤3轮)
```

**已有项目（变更模式）**在阶段 1 之前多一步：

```
★阶段0 现状盘点（只读：摸清现有代码 + 跑现有测试留基线）
  → 增量PRD → 仅变更页面 → 增量架构(沿用技术栈+影响面+兼容性) → 任务(标改动类型+回归范围)
  → 编码(每任务跑基线回归) → 测试(回归+增量) → ★终验
```

只有 ★ 需要你出手。另有三类只在必要时触发的停顿：

| 停顿 | 触发 | 你要做的 |
|------|------|----------|
| 额度中断 | 大模型额度耗尽 | 回「暂停 / 继续」（可选降级 / 终止），断点已保全 |
| 升级上报 | 循环超限或无法自动推进 | 给一个方向（编排器已列出 2-3 个选项与代价） |
| 人工任务等待 | 你认领的任务阻塞了下游 | 实现完回「T-xx 已完成」，Agent 会先跑验证确认 |

## 两种模式

启动时自动判定，写入 `docs/00-pipeline.md`，之后不再切换：

| | 绿地模式 | 变更模式 |
|---|---|---|
| 适用 | 全新项目 | 已有项目里改需求 |
| 阶段 0 | 无 | **现状盘点** → `docs/00-baseline.md` |
| 需求 | 完整 PRD | 增量 PRD（含「明确不改的既有功能」） |
| 原型 | 全量页面 | 只做变更涉及的页面，沿用现有风格 |
| 架构 | 选型自动拍板 | **沿用既有技术栈**，补影响面分析 / 兼容性 / 数据迁移 |
| 编码 | TDD | TDD + 每任务跑基线回归，只提交本次改动 |
| 测试 | 全量 | 回归 + 增量 |
| 停顿点 | 四类 | **同样四类，不新增** |

**变更模式最关键的一条纪律**：先跑一遍现有测试留「基线快照」。之后 **基线通过 → 变更后失败 = 回归 = Blocker，必须修**；基线本来就失败的不算本次缺陷，但会在终验报告里单列——不会让你替历史问题背锅，也不会让它蒙混过关。破坏性变更（删改接口、改返回结构）必须登记决策、给迁移路径、在终验报告置顶声明。

## 九个角色 + 快捷入口

| Skill | 角色 | 关键产出 |
|-------|------|----------|
| `00-orchestrator` | 流程总控：判定模式、调度阶段、守护质检门、驱动修复循环 | `docs/00-pipeline.md` |
| `01-requirements` | 需求分析师：澄清意图、假设显式化；变更模式下先做现状盘点 | `docs/01-prd.md`（+ `docs/00-baseline.md`） |
| `02-prototype` | 原型设计师：多页 HTML 原型，零依赖直开 | `docs/02-prototype/` |
| `03-architecture` | 架构师：稳定成熟选型护栏下自动拍板并记录成熟度证据、接口契约 | `docs/03-architecture.md` |
| `04-detail-design` | 详细设计：2–5 分钟粒度任务，含精确路径与验证步骤 | `docs/04-tasks.md` |
| `05-developer` | 实现工程师：强制 TDD，每任务两级评审 | 代码 + `docs/05-impl-log.md` |
| `06-tester` | 测试工程师：分层测试、验收覆盖矩阵、自动打回 | `docs/06-test-report.md` |
| `07-release` | 发布与终验官：完成前逐条验证、产出终验报告 | `docs/07-release.md` |
| `08-notifier` | 通知官：阶段事件推送负责人（飞书/钉钉/企微） | 可选 |
| `09-shortcut` | 快捷入口：把 `/godev` 短指令翻译成对编排器的调度 | 无（纯翻译层） |

## 安装

### 方式一：npx 直接运行（推荐，无需安装）

> 要求 Node.js ≥ 18。不落盘、随用随跑：

```bash
npx godevagent              # 探测本机 Agent 工具并安装
npx godevagent --dry-run    # 只预览，不做任何改动
npx godevagent list         # 查看探测结果与安装状态
```

### 方式二：npm 安装

```bash
npm install -g godevagent   # 全局安装
godevagent                  # 之后直接运行（无需 npx 前缀）
godevagent --dry-run
godevagent list
```

或安装为某个项目的开发依赖：

```bash
npm install -D godevagent
npx godevagent --dry-run
```

升级版本：`npm update -g godevagent`。

### 方式三：从 GitHub 仓库直装（不经过 npm）

```bash
npx github:tozhouht/GoDevAgent --dry-run
```

### 安装器会做什么

自动探测本机已装的 Agent 工具（Claude Code、WorkBuddy、Codex、OpenCode、Gemini CLI、Cursor），按各自约定把九个研发角色加一个快捷入口装进去；技能包会落盘到稳定目录 `~/.godevagent/skills`，各工具的引用路径长期有效。

**安全性**：已有的 `AGENTS.md` / `GEMINI.md` 一律按标记块维护，**块外内容绝不改动**；替换已存在的技能目录前，旧内容备份为 `<目录>.bak`；重复运行幂等。

### 其他安装途径

**仓库内脚本**（Windows 用 Git Bash）：

```bash
cd sd-agent-team
bash adapters/install.sh --dry-run   # 预览：探测本机有哪些 Agent 工具
bash adapters/install.sh             # 装进所有检测到的工具
```

内置探测 Claude Code、WorkBuddy、Codex、OpenCode、Gemini CLI、Cursor。其余工具：

```bash
bash adapters/install.sh --skills-to <目录>    # 有 skills 目录约定的工具
bash adapters/install.sh --agents-to <文件>    # 读 AGENTS.md 的工具
bash adapters/install.sh --prompt-to <目录>    # 纯 Harness / API
```

**手动安装**

| 工具 | 复制什么 | 去哪 |
|------|----------|------|
| Claude Code / WorkBuddy | 9 个编号目录 + `09-shortcut` | `~/.claude/skills/` 或 `~/.workbuddy/skills/` |
| Codex / OpenCode | `adapters/AGENTS.md` | 追加到 `~/.codex/AGENTS.md` |
| Cursor | `adapters/AGENTS.md` | `<项目>/.cursor/rules/sd-agent-team.mdc` |
| ZCode 等 | 登记 `adapters/tools.local` | 参考 `tools.local.example` |
| DeepSeek Harness / 纯 API | `adapters/COMBINED-PROMPT.md` | 作为 system prompt |

修改任何 Skill 后重新生成合并提示词：`bash adapters/build-combined.sh`。

## 使用

**推荐：用 `/godev` 短指令**（装了 `09-shortcut` 即可用，一句话启动，不用记长句）：

```
/godev <一句话需求>          # 新项目，全流程
/godev-change <要改什么>     # 已有项目，先盘点再增量
/godev-resume                # 中断后续跑（额度/换会话/换工具）
/godev-status                # 只看当前状态，不推进
/godev-stop                  # 终止本次流水线
```

想只跑单个阶段（手动挡，跑完即停、不自动衔接）：`/godev-req`、`/godev-proto`、`/godev-arch`、`/godev-task`、`/godev-code`、`/godev-test`、`/godev-release`。

**等价的完整指令**（未装快捷入口时直接用）：

```
用 sd-orchestrator 启动新项目：<一句话需求>
用 sd-orchestrator 改这个项目：<要改什么>
读取 docs/00-pipeline.md，从当前阶段继续。
```

之后它自己跑到底，最后给你一份终验报告。回「通过」就交付；回「不通过：<缺陷>」它自动进修复循环。

换会话或换工具续跑：

```
读取 docs/00-pipeline.md，从当前阶段继续。
```

这之所以成立，是因为**状态存在文件里，不在 Agent 的记忆里**——`docs/` 是唯一事实来源，所以流水线甚至能在工具之间交接（Claude Code 编码、Codex 评审）。

## 方法论

提示词结构与工程纪律参考 [superpowers](https://github.com/obra/superpowers) 的 Agentic Skills 方法论：brainstorming、writing-plans、test-driven development、subagent-driven development 两级评审、systematic debugging、verification before completion。

核心理念：**Mandatory workflows, not suggestions（流程是强制的，不是建议）**。

## 仓库结构

```
README.md                中文说明（默认）
README_en.md             英文说明
README.txt               纯文本版中文说明
LICENSE                  MIT
package.json             npm 包配置（npx godevagent）
bin/cli.mjs              CLI 安装器（Node 实现，跨平台，无需 bash）
bin/lib/combined.mjs     合并提示词生成算法（CLI / 校验脚本共用，唯一实现）
scripts/validate-skills.mjs   技能包校验（CI 每次提交跑）
PUBLISHING.md            发布到 npm 的流程说明
sd-agent-team/
  README.md              完整详细文档
  00-orchestrator … 09-shortcut/    各角色定义（各自 SKILL.md，含 /godev 快捷入口）
  templates/             交接物模板（现状盘点/PRD/架构/任务/测试/缺陷/通知）
  adapters/              跨工具接入层（AGENTS.md、install.sh、build-combined.sh、COMBINED-PROMPT.md）
```

## 许可

MIT —— 见 [LICENSE](LICENSE)。
