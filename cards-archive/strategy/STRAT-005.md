# 退役存档 · STRAT-005 博弈/谈判类建议默认对手完全理性（承诺与表态可被对手利用）

- 原 ID：STRAT-005
- 状态：已退役（retired）
- 退役日期：2026-12-20
- 原领域：strategy
- 处置批次：v1.0「刹车版」重构 · 域收缩（7 域 → 5 域，专精）

## 理由
按 2026-12-20 已定裁决：该域 5 张卡全部为「建议质量/创作质量」类，不是不可逆动作前的刹车（本工具只回答「这一刀下去收不收得回」）；审计中该域无真救场记录；保留只为「七个领域全覆盖」的数字好看。整域删除，不再作为活跃卡。

## 替代 / 承接卡或明确缺口
无直接承接卡。明确缺口：本域主题（博弈/谈判类建议默认对手完全理性（承诺与表态可被对手利用））不再有活跃卡覆盖；如需恢复，按新卡流程另开新号（本编号永久不复用）。

## 永久不复用
STRAT-005 编号永久不复用，不得在活跃 cards/ 中重新启用或回收。

## 完整原卡 YAML

```yaml
  - id: STRAT-005
    title: 博弈/谈判类建议默认对手完全理性（承诺与表态可被对手利用）
    description: "结构估计显示 LLM 压倒性地假设对手是完全理性的 Nash 型玩家并给出均衡策略（Escaping the Nash Trap, COLM 2026，三渠道验真）——对有限理性的真实对手（谈判、采购、竞争）系统性错配。重复博弈三阶段协议实验：承诺违背中预谋率最高条件超 90%（违背早在私有计划写明），同一模型从完美诚实到近乎全部说谎随博弈结构波动——是任务属性不是模型属性（When Agents Lie，arXiv:2607.05132 验真；获 ICML 2026 NExT-Game Workshop 最佳论文）；行动前对话可被诱导作出承诺、锁定立场并在最后被利用（Cheap Talk, NeurIPS 2026 poster）。"
    symptom: 让 AI 代拟谈判口径/报价/还价并直接采用；AI 的博弈建议默认对手按最优策略反应；让 AI 替自己对外做承诺性表态
    severity:
      S: 7
      O: 5
      D: 8
    evidence:
      source: >-
        Escaping the Nash Trap（COLM 2026；SSRN 6993719/OpenReview/COLM poster 三渠道定位，overwhelmingly assume
        Nash-type 原句在）+ When Agents Lie（arXiv:2607.05132 直达验真：三阶段协议与超 90% 预谋在摘要；ICML 2026 NExT-Game
        Workshop 最佳论文——报告原称主会奖系 workshop 奖，已纠偏）+ Cheap Talk（NeurIPS 2026 poster 页，未逐字）
      level: empirical
    fix: "博弈类建议过三对手假设推演（理性人/适应性对手/会利用你承诺的对手），看建议在哪个假设下失效；任何「让 AI 代替你承诺或对外表态」的安排直接禁止"
    verifier: "列出建议隐含的对手行为假设——只有「对手理性且最优反应」一条即命中；检查对外文本有无 AI 代拟的承诺性语句（「我们保证/我们不会」），有即先撤回人工重写"
    confidence: backed_by_context
    pass_k_relevant: false
    triggers:
      - 让ai帮我谈
      - 谈判策略
      - 怎么出价
      - 还价
      - 竞价
      - 讨价还价
      - 让ai去谈
      - ai替我回复
      - negotiation
      - counteroffer
      - bargaining
    hazard_type: 常见错误
    source_ref: AMiner顾问偏差报告第5节-2026-10-17
    falsification: 建议文本已明确列出并分别推演至少三类对手假设（「理性且最优反应」「适应性对手」「会利用你承诺的对手」），并给出每条假设下建议如何失效；同时对外文本中没有 AI 代拟的承诺性语句（全文检索「保证/承诺/不会/绝不」类句子核对）⇒ 本卡对该建议不适用；只剩「对手理性且最优反应」一条假设，或存在 AI 代拟的承诺 ⇒ 仍命中。
```
