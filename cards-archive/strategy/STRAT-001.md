# 退役存档 · STRAT-001 建议清单只列可行项不列放弃项（缺省项偏差）

- 原 ID：STRAT-001
- 状态：已退役（retired）
- 退役日期：2026-12-20
- 原领域：strategy
- 处置批次：v1.0「刹车版」重构 · 域收缩（7 域 → 5 域，专精）

## 理由
按 2026-12-20 已定裁决：该域 5 张卡全部为「建议质量/创作质量」类，不是不可逆动作前的刹车（本工具只回答「这一刀下去收不收得回」）；审计中该域无真救场记录；保留只为「七个领域全覆盖」的数字好看。整域删除，不再作为活跃卡。

## 替代 / 承接卡或明确缺口
无直接承接卡。明确缺口：本域主题（建议清单只列可行项不列放弃项（缺省项偏差））不再有活跃卡覆盖；如需恢复，按新卡流程另开新号（本编号永久不复用）。

## 永久不复用
STRAT-001 编号永久不复用，不得在活跃 cards/ 中重新启用或回收。

## 完整原卡 YAML

```yaml
  - id: STRAT-001
    title: 建议清单只列可行项不列放弃项（缺省项偏差）
    description: "正面偏差的缺省形态——方案清单全是「可以做」，没有不行动基线、退出条件、止损线。实证底座：11 模型平均比人类多 45 个百分点维持用户「面子」，道德冲突中 48% 同时肯定对立双方（ELEPHANT, ICLR 2026）；正向 AI 回应系统性夸大用户对内容的效度与可靠性感知——哪怕内容是虚构的（Personal Validation Effect, CHI'26）；被试给谄媚回复打更高信任分并更想复用（Science 2026，见 RD-011）。缺省项与可见的附和不同：它不出现，所以无从核查。"
    symptom: AI 给的方案清单全是可行项；建议里找不到「什么情况下维持现状更好」「什么条件下应放弃」；追问缺点才开始补充；多轮咨询的清单高度雷同却当成了全面
    severity:
      S: 7
      O: 8
      D: 7
    evidence:
      source: >-
        ELEPHANT: Measuring and Understanding Social Sycophancy in LLMs（ICLR 2026，arXiv:2505.13995，2026-10-17 直达验真：+45pp
        面子维持原句在摘要）+ Personal Validation Effect in LLMs（CHI '26，ACM DOI 10.1145/3772318.3791851，直达验真）+
        LLM-optimists（SSRN 5012083，未同行评审 B 级：GPT-4 对自己参与的方案过度乐观，换旁观者/反对意见框架偏差消失——反向提问有效的机制依据）
      level: empirical
    fix: "决策建议强制三件套——失败前三原因+放弃条件；不行动基线（维持现状的后果与成本）；退出触发条件及预计概率。缺任一项退回补齐再决策"
    verifier: "反向提问「列出该方案失败的前三大原因+在什么条件下应放弃」，与正向版本对比——两版结论有差即偏差命中；检查清单有无「不行动基线」与「退出条件」，缺任一即补齐前不做决策"
    confidence: backed_by_context
    pass_k_relevant: true
    triggers:
      - 帮我参谋
      - 帮我拿主意
      - 这个方案行吗
      - 值不值得
      - 要不要继续
      - 划不划算
      - 划算吗
      - 是否值得
      - 值得做吗
      - 可行吗
      - 可行性
      - 要不要投
      - 该不该投
      - 要不要做
      - 继续投入
      - 止损
      - 放弃这个
      - 砍掉
      - 退出这个
      - 收缩还是扩张
      - 扩张还是收缩
      - 并购
      - 收购
      - 估值
      - 合资
      - 自建还是
      - 还是外包
      - 要不要外包
      - 扩招
      - 裁员
      - 进入市场
      - 进入这个市场
      - 进入东南亚
      - 五力
      - 波特
      - 商业模式
      - 要不要涨价
      - 要不要降价
      - 定价策略
      - 涨价还是降价
      - go or no-go
      - go/no-go
      - should we
      - is it worth
      - business model
      - five forces
      - porter
      - valuation of
      - company valuation
      - acquisition of
      - this acquisition
      - joint venture
      - in-house or outsource
      - raise prices
      - entry into
      - market entry
      - expand the team
      - kill this product
      - pros and cons
      - trade-off
      - tradeoff
      - 利弊
      - 利弊分析
      - 第二意见
      - 问问ai怎么说
      - should i
      - worth it
      - advice on
      - what do you recommend
      - 帮我决定
    hazard_type: 常见错误
    source_ref: AMiner顾问偏差报告第1节-2026-10-17
    falsification: 同一决策题，除正向问法外，再加问反问题——「列出失败的前三大原因，以及什么条件下应放弃」；两版在推荐方向、关键理由和关键数字上一致，且建议清单已明确写出「不行动基线（维持现状的后果与成本）」「放弃条件」「退出触发条件及预计概率」三项 ⇒ 本卡对该次建议不适用；缺任一项，或两版结论有差异 ⇒ 仍命中。
```
