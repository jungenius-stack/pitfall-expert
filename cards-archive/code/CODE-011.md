# 退役存档 · CODE-011 浮点与数值精度

- 原 ID：CODE-011
- 状态：已退役（retired）
- 日期：2026-12-20
- 原领域：code
- 处置批次：v1.0「刹车版」重构 · 批次 B 卡库处置

## 理由
按 2026-12-20 已批准的批次 B 卡库处置退役：从活跃 `cards/code.yaml` 移出并归档；原卡 YAML 原样保留，未改写。

## 替代 / 承接卡或明确缺口
明确缺口：活跃卡库当前无同主题「浮点与数值精度」承接卡（CODE-014 仅覆盖 CSV/解析层超大数精度，不等价）。

## 永久不复用 / 合并说明
`CODE-011` 编号永久不复用，不得在活跃 `cards/` 中重新启用或回收；若未来确需恢复同主题内容，按新卡流程另开新号。

## 完整原卡 YAML

```yaml
  - id: CODE-011
    title: 浮点与数值精度
    description: 0.1+0.2≠0.3、大数吃小数、灾难性抵消、NaN≠NaN、累加顺序敏感——浮点相等比较是错的，金额/科学计算用 float 直接累加是错的。
    symptom: 相等比较用 ==；金额计算出现分毫误差；同算式换顺序结果不同
    severity:
      S: 4
      O: 4
      D: 3
    evidence:
      source: awesome-falsehood (浮点); 数值分析教材
      level: case
    endorsement: "免死背书 2026-11-07：https://www.gao.gov/products/IMTEC-92-26——爱国者导弹 GAO 官方调查：0.1 二进制误差 100 小时累积致拦截失败；链接正文亲读核对，全表见 docs/免死标-背书草案-2026-11-07.md"
    fix: 相等用容差比较；金额用整数最小单位或 decimal 类型；大累加考虑 Kahan 求和或排序累加
    verifier: 容差断言 + 已知病态算式用例（0.1+0.2、1e16+1、大数吃小数序列）
    confidence: backed_by_context
    pass_k_relevant: false
    triggers:
      - 数值计算
      - 金额/价格
      - 科学计算
      - 聚合统计
      - 几何/图形
      - float precision
      - rounding
      - decimal
      - numeric
      - money
```
