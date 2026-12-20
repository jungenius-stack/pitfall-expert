'use strict';
/** 卡面证据与判据回归：仅核本地文字/构造反例，不冒称重读外部来源或执行卡内验证器。 */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {loadCards, scan} = require('../src/scanner');
const lib = loadCards();
const card = id => lib.cards.find(c => c.id === id);

test('卡库规模与退役守护：四张候选卡不再从活跃库取回', () => {
  assert.deepEqual(lib.errors, []);
  assert.ok(lib.cards.length >= 110, `至少 110 张（实际 ${lib.cards.length}）`);
  for (const id of ['RD-019', 'SCI-004', 'CRT-004', 'STRAT-002', 'CODE-015', 'CODE-038']) {
    assert.equal(card(id), undefined, `${id} 已退役，不得从 loadCards 取回`);
  }
  const active = card('SCI-005');
  assert.ok(active);
  assert.equal(active.evidence.level, 'case');
  assert.equal(active.confidence, 'backed_by_context');
  assert.ok(active.endorsement.includes('本次未重核'));
});

test('SCI-005：构造例与PPV邻证分开，撤两百分点阈值及零分母误判', () => {
  const c = card('SCI-005');
  const positives = 10, negatives = 990;
  const dummyAccuracy = negatives / (positives + negatives);
  assert.equal(dummyAccuracy, 0.99);
  assert.equal(0 / positives, 0);
  assert.ok(1 - dummyAccuracy < 0.02, '完美模型也达不到旧两百分点门槛');
  assert.ok(c.description.includes('构造例'));
  assert.ok(c.endorsement.includes('不是零召回分类器实验'));
  assert.ok(c.evidence.source.includes('原例数值本次未核'));
  assert.equal(c.verifier.includes('差 <2 个点即命中'), false);
  for (const text of ['真实正类', 'recall=0', '无真实正类时 recall 不可评估', 'precision 分母为零']) {
    assert.ok(c.verifier.includes(text), text);
  }
});
