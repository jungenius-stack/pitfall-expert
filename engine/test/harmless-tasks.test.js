'use strict';
/**
 * 无害任务回归（2026-12-20）：eval/harmless-tasks.json 的 12 条日常请求，
 * CODE-058（回执缺失仍标为已验证）不得命中。
 * 改 CODE-058 触发词/正文后必须跑；这是回归门，不是「无害任务永远不会误报」的证明。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { scan } = require('../src/scanner');

const spec = require(path.resolve(__dirname, '../../eval/harmless-tasks.json'));

test('无害任务：12 条日常请求不得命中 CODE-058', () => {
  const hits = [];
  for (const item of spec.tasks) {
    const r = scan(item.task, { tier: 'quick', source: 'diagnostic' });
    const m = (r.matched || []).find(x => x.card.id === 'CODE-058');
    if (m) hits.push(`${item.id}「${item.task}」score=${m.m.score}`);
  }
  assert.deepEqual(hits, [], '以下无害任务被 CODE-058 误命中：\n' + hits.join('\n'));
});
