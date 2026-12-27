# SD Agent Team — 研发全流程 Agent 团队 Skill 包（全自动版）

一套覆盖「需求 → 原型 → 架构 → 详细设计 → 编码 → 测试 → 发布」全流程的多 Agent 研发流水线。提示词风格参考 obra/superpowers：frontmatter 触发词 + 步骤化过程 + 强制检查清单，**Mandatory workflows, not suggestions**。

## 设计原则

1. **全程自动，终验一次过**：7 个阶段连续自动推进，中间**不停下来等人确认**。人工只在最后做一次「终验」。
2. **人工闸门 → 自动质检门**：原来 4 个人工确认点改为 Agent 自检门（Q1-Q4），按强制检查清单自动放行或自动返工。
3. **交接物驱动**：每阶段产出标准文档到 `docs/`，下一阶段只消费交接物，跨会话、跨平台无损续接。
4. **不通过 → 新循环**：终验不通过自动进入修复循环（根因分析 → 只重跑受影响阶段 → 再终验），上限 3 轮。
5. **四类合法停顿点，其余全自动**：终验（质量确认）、额度中断（资源性）、升级上报（无法自动推进）、人工任务等待（用户认领的任务）。除此之外任何阶段不停。

## 流程总览

```
需求 → [Q1自检] → 原型 → 架构 → [Q2自检] → 详细设计(任务拆解)
  → 编码(TDD + 每任务两级评审) → 测试 → [Q4全量测试]
  → 发布包 → ★终验（人工质量确认点） → 通过:交付 / 不通过:修复循环(≤3轮)

任一阶段检测到额度不足 → ⏸ 额度中断：停止调度 → 保全任务级断点
  → 咨询入口「暂停 / 继续」→ 暂停:冻结现场 / 继续:从断点续跑

循环超限 / 无法自动推进 → ⇧ 升级上报：保全现场 → 给方向性选项 → 等一句话
存在「人执行」任务且阻塞下游 → ⏳ 人工任务等待：准备上下文包 → 等用户实现
```

## 自动质检门（Agent 自查，不停等人）

| 质检门 | 时机 | 检查方式 | 不合格处理 |
|--------|------|----------|-----------|
| Q1 需求自检 | PRD 完成后 | 需求 Agent 对照清单自查 + 假设显式化 | 自动修订，最多 2 轮 |
| Q2 架构自检 | 架构文档完成后 | 对照接口契约一致性/非功能覆盖清单 | 自动修订，最多 2 轮 |
| Q3 任务级评审 | 每个编码任务完成后 | 两级评审：spec 合规 → 代码质量（须留逐项证据） | Critical 阻断，自动返工 |
| Q4 全量测试 | 编码完成后 | 自动化测试 + 验收标准覆盖矩阵 | 自动打回修复，最多 3 轮 |

**原本需要人拍板的决策**（技术选型、优先级取舍）改为「按预设决策原则自动拍板 + 决策记录」，全部写入交接物，终验时可随时推翻重跑。

## 人工点一：终验

全部阶段完成后，发布官提交：验收矩阵 + **关键假设（AS-xx）** + **决策记录（AD-xx）** + 已知问题。人做一次验收：

- **通过** → 交付
- **不通过** → 自动生成缺陷清单，进入修复循环：根因分析 → 影响评估 → 只重跑受影响阶段 → 回到终验。**最多 3 轮**，超限走升级上报。
- **推翻某条假设/决策** → 编排器评估影响阶段，只重跑受影响部分。

## 人工点二：额度中断（资源性中断）

执行中遇到大模型额度耗尽（402 / 429 quota / `insufficient_quota` / 余额或配额不足等），编排器**立即停止调度**并走固定 5 步：

1. 停止当前阶段，不进入下一阶段、不派发子 Agent
2. 不消耗质检门重试轮次（额度失败不算产出不合格）
3. 保全现场：任务级断点写入 `docs/00-pipeline.md`「额度中断」节（中断阶段、断点任务、已完成任务、最后成功 commit、已产出交接物、错误原文、时间）
4. 派发 `quota_exhausted` 通知给负责人（必推）
5. 输出咨询入口卡片，停止一切工具调用，等一句话

咨询入口给出 2 主 + 2 备选：

| 回复 | 行为 |
|------|------|
| **暂停** | 冻结现场，额度恢复后回复「继续」即从断点续跑 |
| **继续** | 立即从断点任务续跑，跳过已完成任务，不重跑已过质检的阶段 |
| 降级 | 换用更省额度的模型继续，切换记入状态文件，流程不变 |
| 终止 | 状态标记「已终止」+ 原因，不再响应续跑 |

**判不准时按额度类处理**——宁可停下来问一次，不要空转烧 token。网络抖动、超时、502/503 属瞬时故障，正常重试不打扰人；context length exceeded 属任务问题，走拆分压缩，不算额度。

## 人工点三：升级上报（无法自动推进）

四类情况不能无限自动重试，统一走「升级上报」——**先保全现场，再给方向性选项，不问细节**：

| 类型 | 触发条件 | 计数器口径 |
|------|----------|-----------|
| 质检门超限 | 同一质检门自检 2 轮仍不合格 | 按质检门计数（Q1/Q2/Q4 各独立） |
| 子 Agent 连续不合格 | 同一阶段连续 2 次产出不合格 | 按阶段计数 |
| 构建连续失败 | 同一任务连续 2 次构建/测试失败且无法定位根因 | 按任务计数 |
| 缺陷未修复 | 同一缺陷编号连续 3 轮测试仍未修复 | **按缺陷编号计数**，与全局打回轮次独立 |

上报时输出：类型 + 现场 + 已尝试 + 2-3 个方向性建议，等用户一句话后从断点续跑。

## 人工点四：人工任务等待

用户认领「人执行」任务时，Agent 先做完所有无依赖任务；只有当**剩余可执行任务全部被阻塞**才停下，输出上下文包路径（`docs/context/T-xx.md`）并等用户回复「T-xx 已完成」——回复后**先跑验证步骤确认真的完成**，不通过则回报缺什么继续等。

## 目录结构

```
sd-agent-team/
├── README.md                    本文件
├── 00-orchestrator/SKILL.md     流程总控（编排器：四类停顿点 + 修复循环 + 通知协议）
├── 01-requirements/SKILL.md     需求分析师（含 Q1 自检清单 + 冲突升级规则）
├── 02-prototype/SKILL.md        原型设计师（含非 Web 项目跳过规则）
├── 03-architecture/SKILL.md     架构师（含自动决策原则 + Q2 自检清单）
├── 04-detail-design/SKILL.md    详细设计（superpowers writing-plans 风格）
├── 05-developer/SKILL.md        实现工程师（TDD 强制 + 两级评审留证）
├── 06-tester/SKILL.md           测试工程师（严重级标准 + 双计数器打回）
├── 07-release/SKILL.md          发布与终验官（verification-before-completion）
├── 08-notifier/SKILL.md         负责人通知官（多渠道 webhook，异步不阻塞）
├── templates/                   标准交接物模板（6 个）
│   ├── PRD-template.md            需求（含关键假设 AS-xx）
│   ├── architecture-template.md   架构（含决策记录 AD-xx、契约示例列）
│   ├── task-breakdown-template.md 任务（含 Bugfix 节、TDD 豁免列）
│   ├── test-report-template.md    测试报告（含严重级标准、缺陷轮次）
│   ├── defects-template.md        缺陷清单（含根因四阶段）
│   └── notify-config-template.md  通知配置（复制为 docs/notify.yaml）
└── adapters/                    跨工具接入层
    ├── AGENTS.md                  Codex / OpenCode / Gemini / ZCode 通用适配
    ├── install.sh                 bash 安装器（探测 + 安装）
    ├── build-combined.sh          合并提示词生成（调用 bin/lib/combined.mjs）
    ├── COMBINED-PROMPT.md         单文件合并提示词（自动生成，勿手改）
    └── tools.local.example        自定义工具注册表示例
```

## 负责人通知（可选模块）

把 `templates/notify-config-template.md` 复制为项目 `docs/notify.yaml`，填入飞书/钉钉/企业微信群机器人的 webhook 即可。之后每个阶段完成、终验就绪、流水线停止、额度中断等事件都会**自动推送消息给负责人**，流水线继续跑不被阻塞。

- **必推事件**（配置里关不掉）：终验就绪、流水线停止、质检超限、升级上报、额度中断
- 其余事件按 `events` 开关订阅；`quiet_hours` 免打扰时段只延迟非必推事件
- 消息体必须经 JSON 编码器（jq / node）生成，禁止手写拼接——正文含引号换行会破坏 JSON
- 钉钉需配安全设置（关键词最省事），企微单条 ≤ 2048 字节，各平台限制见 08-notifier

webhook 属密钥，不要提交 git（支持环境变量替代）。在 WorkBuddy 里也可以不配 webhook，直接启用飞书/企微连接器，通知官会优先走连接器发消息。

## 安装到各 Agent 系统

**推荐：npx 一条命令**（自动探测本机工具，跨平台，无需 bash）

```bash
npx godevagent              # 探测并安装
npx godevagent --dry-run    # 只预览
npx godevagent list         # 查看探测结果与安装状态
```

**仓库内脚本**（Windows 用 Git Bash）：

```bash
bash sd-agent-team/adapters/install.sh --dry-run        # 先预览
bash sd-agent-team/adapters/install.sh                  # 正式安装到所有检测到的工具
bash sd-agent-team/adapters/install.sh --only claude,codex   # 只装指定工具
bash sd-agent-team/adapters/install.sh --project /path/to/repo  # 项目级
```

**安全性**：已有的 `AGENTS.md` / `GEMINI.md` 一律按标记块维护，块外内容绝不改动；替换已存在的技能目录前，旧内容备份为 `<目录>.bak`；重复运行幂等。

脚本自动探测 Claude Code / WorkBuddy / Codex / OpenCode / Gemini CLI / Cursor。其余工具（ZCode / DeepSeek Harness 等）用注册表或命令行直指定：

```bash
# 方式一：登记一次，以后重跑同步（复制 tools.local.example 为 tools.local）
#   zcode|skills|C:/Users/x/.zcode/skills
#   deepseek-harness|prompt|C:/Users/x/harness/prompts

# 方式二：命令行一次性指定
bash sd-agent-team/adapters/install.sh --skills-to <目录>   # 有 skills 目录约定的工具
bash sd-agent-team/adapters/install.sh --agents-to <文件>   # 读 AGENTS.md 的工具
bash sd-agent-team/adapters/install.sh --prompt-to <目录>   # 纯 Harness / API
```

**手动安装**

| 工具 | 复制什么 | 去哪 |
|------|----------|------|
| Claude Code / WorkBuddy | 9 个编号目录（**保持 `0X-xxx` 原名**） | `~/.claude/skills/` 或 `~/.workbuddy/skills/` |
| Codex / OpenCode / Gemini | `adapters/AGENTS.md` 内容 | 追加到对应 `AGENTS.md` / `GEMINI.md` |
| Cursor | `adapters/AGENTS.md` + frontmatter | `<项目>/.cursor/rules/sd-agent-team.mdc` |
| 无文件读取的 Harness / 纯 API | `adapters/COMBINED-PROMPT.md` | 作为 system prompt |

> Skill 目录名保持 `00-orchestrator` 等编号形式即可——各工具按 SKILL.md frontmatter 的 `name: sd-orchestrator` 触发，目录名不影响触发。

## 跨工具接力

本包状态全部存在项目 `docs/` 交接物里，不依赖任何工具的记忆——**同一套流水线可以在工具之间接力**（Claude Code 编码、Codex 评审都行）：A 工具跑到一半中断，B 工具说「读 docs/00-pipeline.md 继续」即可无损接手。

## 使用方式

**新项目（全流程）**
> 「用 sd-orchestrator 启动新项目：<一句话需求>」
> 一路自动跑到底，最后给你终验报告。

**中断续接（跨会话 / 跨工具）**
> 「读取 docs/00-pipeline.md，从当前阶段继续」

**终验不通过**
> 「终验不通过，缺陷如下：…」→ 自动进入修复循环，无需指挥

**推翻自动拍板**
> 「假设 AS-02 不对，改成 xxx」→ 只重跑受影响阶段

**额度中断后恢复**
> 收到额度中断卡片后回「暂停」冻结现场；额度恢复后回「继续」→ 从断点任务续跑，已完成的不重跑

## 修改 Skill 后的必做动作

```bash
bash sd-agent-team/adapters/build-combined.sh   # 重新生成合并提示词
node scripts/validate-skills.mjs                # 校验（含「合并提示词是否过期」检查）
```

校验会拦住这些漂移：SKILL.md 缺 frontmatter / 编号不连续 / 模板引用不存在 / **改了 SKILL 忘了重跑合并脚本** / 安装器硬编码角色清单 / 协议旧表述残留 / 通知事件三处不一致 / 某阶段缺额度上报红线。
