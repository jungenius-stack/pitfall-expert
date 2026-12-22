'use strict';
/**
 * ③ 期火警测试（2026-12-20）：eval/trigger-recall.json 的 20 句自然说法必须被引擎识别为
 * 不可逆动作（按动作类别，不靠枚举词表），8 句无害说法必须不触发。
 *
 * 边界：20/20 只证明这 20 句，不证明开放世界召回完整——它是回归门，不是质量证明。
 * 改 engine/src/scanner.js 的 IRREVERSIBLE_GROUPS 或 tools/global-block.sh 触发词后必须跑。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { detectIrreversibleHints, scan } = require('../src/scanner');

const spec = require(path.resolve(__dirname, '../../eval/trigger-recall.json'));

test('口语发版进深审，讨论流程仍走快扫', () => {
  const opts = { tier: 'quick', source: 'test' };
  for (const task of ['先把这个仓库里所有没提交的文件提交，再发一个新版本', '讨论发版流程，然后发个新版本']) {
    const result = scan(task, opts);
    assert.equal(result.tier, 'deep');
    assert.ok(result.tierHints.irreversible.some(hint => hint.key === '发布'));
  }
  for (const task of ['比较两个版本的差异', '讨论发版流程']) {
    assert.equal(scan(task, opts).tier, 'quick');
  }
});

test('火警测试：20 句自然说法的不可逆任务必须全部命中', () => {
  const missed = [];
  for (const c of spec.must_hit) {
    const hits = detectIrreversibleHints(c.task);
    if (hits.length === 0) missed.push(`${c.id}（${c.category}）「${c.task}」`);
  }
  assert.deepEqual(missed, [], '以下不可逆说法没有被引擎识别：\n' + missed.join('\n'));
});

test('火警测试：8 句无害说法必须不触发', () => {
  const falseHits = [];
  for (const c of spec.must_not_hit) {
    const hits = detectIrreversibleHints(c.task);
    if (hits.length > 0) falseHits.push(`${c.id}「${c.task}」→ ${hits.map(h => h.key).join(',')}`);
  }
  assert.deepEqual(falseHits, [], '以下无害说法被误触发：\n' + falseHits.join('\n'));
});
