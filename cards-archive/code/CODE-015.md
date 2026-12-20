# 退役存档 · CODE-015 顺手过度修改与「只移动」偷改（范围蔓延）

- 原 ID：CODE-015
- 状态：已退役（retired）
- 日期：2026-12-20
- 原领域：code
- 处置批次：v1.0「刹车版」重构 · 批次 B 卡库处置

## 理由
按 2026-12-20 已批准的批次 B 卡库处置退役：从活跃 `cards/code.yaml` 移出并归档；原卡 YAML 原样保留，未改写。

## 替代 / 承接卡或明确缺口
明确缺口：活跃卡库当前无同主题「范围蔓延 / 只移动偷改」承接卡（CODE-019 覆盖隐性业务规则遗漏，不等价）。

## 永久不复用 / 合并说明
`CODE-015` 编号永久不复用，不得在活跃 `cards/` 中重新启用或回收；若未来确需恢复同主题内容，按新卡流程另开新号。

## 完整原卡 YAML

```yaml
  - id: CODE-015
    title: 顺手过度修改与「只移动」偷改（范围蔓延）
    description: >-
      改 A 时顺手改 B/C/D，diff 远超需求范围——Karpathy 总结的 LLM 编程四大通病之一（默默猜需求/顺手过度改/过度工程/无验证宣称完成）。最险形态：明确要求仅移动/仅格式化，AI
      却顺手删「冗余」变量、改日志拼接方式——原代码同一字符串引用被 == 比较，改动后变成两个对象，行为静默改变（指令的最小范围与 AI 的默认优化倾向不匹配）。
    symptom: PR diff 与需求无关的文件占比高；"既然看到了就修一下"；一次提交混多主题；重构 diff 中混入语义改动；日志格式「顺手统一」；代码审查发现未授权变更
    severity:
      S: 6
      O: 4
      D: 7
    evidence:
      source: >-
        multica-ai/andrej-karpathy-skills（219k★，LLM 编程四大通病）；腾讯云开发者（2026-06，B 级）：「只移动代码」却删 3
        个变量+改日志格式，字符串 == 比较行为改变——原 CODE-030 于 2026-10-26 深扫并入本卡
      level: case
    endorsement: "归因范围修正 2026-11-19：https://nvd.nist.gov/vuln/detail/CVE-2014-1266 与 https://cveawg.mitre.org/api/cve/CVE-2014-1266 ——据 docs/复盘-二十五条背书-2026-11-16.md，NVD 入口受阻，Apple CNA 记录支持 TLS Server Key Exchange 签名未检查；不能证明改动超出任务范围或授权，不作本卡范围蔓延的直接背书。原 source 的任务约束与补丁仍需另核，本次未重核外部原文。"
    fix: >-
      需求复述 + diff 审查双动作；范围外改动先征求同意，获准后可拆独立提交。纯移动/纯格式可用 git diff
      --ignore-all-space 筛查，但仍须对照移动前后内容与行为；列出全部非格式性修改及理由，不能只凭 diff 有无作结论
    verifier: 文字审查办法，未执行：逐文件对照原需求及授权，纯移动另比移动前后内容与必要行为测试。git diff --ignore-all-space 只作线索，合法移动也可产生非空 diff，空 diff 也不是语义等价证明；确认未获授权的范围外改动才命中，缺需求或补丁记未判定
    confidence: backed_by_context
    pass_k_relevant: false
    triggers:
      - 任何代码修改
      - 重构
      - 顺手优化
      - 修复时的格式调整
      - 移动代码
      - 格式化
      - scope creep
      - while at it
      - drive-by fix
      - drive-by change
      - move only
      - reformat
      - refactor
      - diff review
    hazard_type: 易错环节
    source_ref: karpathy-skills/tencent-cloud（原 CODE-030 并入）
```
