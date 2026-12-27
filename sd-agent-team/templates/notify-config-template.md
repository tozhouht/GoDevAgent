# 通知配置模板 — 复制为 docs/notify.yaml 后按需修改
# webhook/密钥属敏感信息：此文件不要提交到 git（或用环境变量替代）

project: "项目名"
owner: "项目负责人名字"

channels:
  feishu:                       # 飞书群机器人
    enabled: true
    webhook: "https://open.feishu.cn/open-apis/bot/v2/hook/<token>"
    # 也可用环境变量 NOTIFY_FEISHU_WEBHOOK，配置里留空即可
  dingtalk:                     # 钉钉群机器人
    enabled: false
    webhook: ""
    # 钉钉安全设置三选一必配：关键词（最省事，正文须含关键词）/ 加签 / IP 白名单
    keyword: "流水线"
  wecom:                        # 企业微信群机器人
    enabled: false
    webhook: ""
  connector:                    # WorkBuddy 飞书/企微连接器（会话内已启用时优先）
    enabled: false
    target: "群名或联系人"

# 订阅事件（对应 sd-notifier 事件清单；false = 静默）
# 标「必推」的事件不受本开关控制，也不受 quiet_hours 影响——写 false 也不会生效
events:
  stage_completed: true         # 每个阶段完成
  gate_overlimit: true          # 质检门自检超限【必推】
  escalation_needed: true       # 升级上报【必推】
  quota_exhausted: true         # 大模型额度不足，停下等负责人决策【必推】
  test_rejected: false          # 测试打回（频繁，默认关）
  test_recovered: true          # 打回后修复通过
  final_ready: true             # 终验就绪，等验收【必推】
  fixloop_round: true           # 修复循环每轮
  pipeline_stopped: true        # 流水线停止（超限）【必推】
  change_applied: true          # 需求变更生效
  human_task_wait: true         # 等待人工实现某任务

# 免打扰时段：命中时段时，非必推事件延迟到时段结束后补推（记录在 docs/00-pipeline.md「通知延迟」节）
# 必推事件（终验就绪/流水线停止/质检超限/升级上报/额度中断）不受此限制
quiet_hours: ""                 # 形如 "23:00-07:00"，留空表示不启用
