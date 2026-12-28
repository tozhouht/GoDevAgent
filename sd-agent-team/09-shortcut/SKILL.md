---
name: sd-shortcut
description: 研发流水线·快捷入口。把冗长的启动指令压缩成几个短命令：/godev 新项目、/godev-change 改存量项目、/godev-resume 续跑、/godev-status 看状态、/godev-stop 终止，以及 /godev-req /godev-proto /godev-arch /godev-task /godev-code /godev-test /godev-release 单独调某个角色。用户想用短指令启动流水线、恢复中断、查看进度、或只跑单个阶段时使用。
---

# SD Shortcut — 快捷入口（短指令 → 编排器）

本技能**不实现任何研发逻辑**，只做一件事：把用户的短指令翻译成对 `sd-orchestrator` 的一次标准调度。全部规则仍由编排器与各角色 SKILL.md 决定。

## 短指令对照表

| 短指令 | 等价原指令 | 用途 |
|--------|-----------|------|
| `/godev <一句话需求>` | 用 sd-orchestrator 启动新项目：\<需求\> | 绿地模式，全流程 |
| `/godev-change <要改什么>` | 用 sd-orchestrator 改这个项目：\<改动\> | 变更模式，先做现状盘点 |
| `/godev-resume` | 读取 docs/00-pipeline.md，从当前阶段继续 | 中断后续跑（额度/换会话/换工具） |
| `/godev-status` | 汇报 docs/00-pipeline.md 当前状态 | 只读，不推进 |
| `/godev-stop` | 终止本次流水线 | 标记已终止，不再响应续跑 |
| `/godev-req <需求>` | 只跑 sd-requirements | 单独出 PRD |
| `/godev-proto` | 只跑 sd-prototype | 单独出原型 |
| `/godev-arch` | 只跑 sd-architecture | 单独出架构 |
| `/godev-task` | 只跑 sd-detail-design | 单独拆任务 |
| `/godev-code` | 只跑 sd-developer | 单独写代码 |
| `/godev-test` | 只跑 sd-tester | 单独跑测试 |
| `/godev-release` | 只跑 sd-release | 单独出终验报告 |

## 执行规则

1. **识别指令**：用户消息以短指令开头（`/godev`、`/godev-change`、`/godev-resume`、`/godev-status`、`/godev-stop`、`/godev-req`、`/godev-proto`、`/godev-arch`、`/godev-task`、`/godev-code`、`/godev-test`、`/godev-release`）时启用本技能。带参数时，指令后的全部内容作为参数。
2. **翻译并调度**：按下表转成对编排器的一次调用，**不额外询问确认**（编排器自己会判定模式）：
   - `/godev`、`/godev-change`、`/godev-resume`、`/godev-stop` → 交给 **sd-orchestrator**，由它按「模式判定」与「自动衔接协议」处理
   - `/godev-status` → **本技能自己读** `docs/00-pipeline.md` 输出状态摘要，**不调度任何角色、不推进流水线**
   - `/godev-req` … `/godev-release` → 单独调度对应角色，**只跑该阶段**，跑完即停并汇报，不自动进入下一阶段
3. **无参数时**：短指令后面没跟内容 → 不要反问一堆问题。`/godev` 与 `/godev-change` 缺参数时，用一句话问「要做什么？」；`/godev-resume`、`/godev-status`、`/godev-stop` 无需参数，直接执行。
4. **指令不识别**：不是上表任何指令 → 不启用本技能，交回正常对话处理。
5. **前缀精确匹配**：只认 `/godev` 这一套前缀。`/dev`、`/godev-xxx`（未列出的后缀）、或把 `/godev` 写在句子中间而非开头 → 都不算短指令，交回正常对话处理。

## /godev-status 输出格式

只读汇报，一屏可读：

```
【流水线状态】<项目名>
模式：绿地 / 变更
阶段：X/7 <阶段名>
进度：已完成 <n>/<m> 任务
状态：运行中 / 额度中断(等决策) / 已暂停 / 已终止 / 等终验
断点：<任务编号>（若有）
下一步：<一句话>
```

无 `docs/00-pipeline.md` → 输出「当前目录没有流水线状态，可用 /godev 或 /godev-change 启动」。

## 单角色调用的边界

`/godev-req` … `/godev-release` 是**手动挡**，与全自动流水线不同：

- 跑完该阶段就停，**不自动衔接下一阶段**（否则就失去「单独调」的意义）
- 仍遵守该角色 SKILL.md 的质检门与红线
- 产出照常写入 `docs/` 对应文件，**不修改** `docs/00-pipeline.md` 的阶段推进记录（避免污染全自动状态）
- 汇报时提示：想继续跑完整流程请用 `/godev-resume`

## 红线

- 本技能**不复制**任何角色的规则——只做指令翻译，规则一律以对应 SKILL.md 为准
- **不新增停顿点**：短指令是启动方式，不是审批环节；不得因为「用了短指令」就多问一轮
- `/godev-status` 严格只读，**绝不**借查看状态之名推进流水线或修改 docs/
- 单角色调用不得自动串到下一阶段
- 短指令不改变额度中断、升级上报、人工任务等待、终验这四类合法停顿点的任何规则
