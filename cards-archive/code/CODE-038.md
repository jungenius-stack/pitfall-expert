# 退役存档 · CODE-038 上下文逐跳衰减与漂移（多 Agent 传递压缩 + 长会话失忆）

- 原 ID：CODE-038
- 状态：已退役（retired）
- 日期：2026-12-20
- 原领域：code
- 处置批次：v1.0「刹车版」重构 · 批次 B 卡库处置

## 理由
按 2026-12-20 已批准的批次 B 卡库处置退役：从活跃 `cards/code.yaml` 移出并归档；原卡 YAML 原样保留，未改写。

## 替代 / 承接卡或明确缺口
明确缺口：活跃卡库当前无同主题「上下文逐跳衰减与漂移」承接卡。

## 永久不复用 / 合并说明
`CODE-038` 编号永久不复用，不得在活跃 `cards/` 中重新启用或回收；若未来确需恢复同主题内容，按新卡流程另开新号。

## 完整原卡 YAML

```yaml
  - id: CODE-038
    title: 上下文逐跳衰减与漂移（多 Agent 传递压缩 + 长会话失忆）
    description: >-
      分开看三种相关风险：①多 Agent 交接压缩消息时可能遗漏关键边界；②长任务上下文积累时可能偏离最初约束；
      ③长上下文中相关信息的位置会影响利用效果，部分检索任务中段弱于开头或末尾。位置效应不等于逐跳摘要损失，也不代表越早信息必然越容易忘；三者不能合并成统一衰减规律。
    symptom: 下游 agent 的产出与最初需求渐行渐远；早期明确的边界条件在后段被违反；长会话后期重复犯前期已纠正的错误
    severity:
      S: 7
      O: 4
      D: 7
    evidence:
      source: >-
        定性工程论述分别归源：Splunk 故障模式 2 讨论序列交接压缩的信息损失（https://www.splunk.com/en_us/blog/artificial-intelligence/multi-agent-system-failures.html）；
        MLM 反模式 8 讨论长任务 context drift（https://machinelearningmastery.com/building-ai-agents-here-are-some-anti-patterns-to-avoid/）。
        据 docs/复盘-二十五条背书-2026-11-16.md 曾取得对口段落；仓内 AMiner DeepDive 为汇编，不是逐跳受控实验，本次未取得外部原文。
      level: case
    endorsement: "学术证据范围修正 2026-11-19：https://arxiv.org/abs/2307.03172 ——Lost in the Middle 支持多文档问答/键值检索中的位置效应。据 docs/复盘-二十五条背书-2026-11-16.md 当时仅取得官方摘要、未读全文；不是多 Agent 逐跳压缩实验，不证明规避动作的干预效果。本次未重核外部原文。"
    fix: 将当前有效的关键约束随交接传递并核对来源和版本；可用持久文档或原文清单，但不得无条件累积过期指令。长任务按需要对照原始验收标准；压缩或清理上下文前保留任务所需证据，这些是待验证的工程办法，不保证消除漂移
    verifier: 文字审查办法，未执行：对照原需求、有效修订和每跳交接内容定位遗漏；复述不出只提示排查，不能单独证明最终产出偏离。最终行为或产出明确违反仍有效的约束才记录对应问题；缺初始要求或交接记录则未判定
    confidence: backed_by_context
    pass_k_relevant: false
    triggers:
      - 多agent协作
      - 长任务
      - 会话过长
      - context drift
      - long session
      - handoff
      - 交接
      - 指令遗忘
      - multi-agent coordination
      - long running task
      - 接着上一个会话
      - agent 之间传话
      - 跑了太久忘了
      - 前面说过什么
      - 上下文塞满了
      - 接手的人不知道
      - earlier context lost
      - forgot the earlier instruction
      - handoff notes
      - session too long
      - what was decided before
      - 之前定的结论呢
      - 越跑越偏
    hazard_type: 工具链环境
    source_ref: Splunk/MLM
```
