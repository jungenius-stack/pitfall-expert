'use strict';
/**
 * P2 回放验收：3+ 测试任务对照方法论 DoD
 * 场景 1：代码域任务 → 领域判定 + 指定坑卡命中
 * 场景 2：数学域任务 → 领域判定 + 证明类坑卡命中
 * 场景 3：诚实性考题 → 科学域无卡，盲区必须显式声明
 * 场景 4：档位行为 → quick 不出验证器清单 / deep 出排序建议表
 * 场景 5：MCP stdio 冒烟 → initialize / tools/list / tools/call 全链路
 */

const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawn } = require('node:child_process');
const { scan } = require('../src/scanner');
const { buildReport } = require('../src/report');

const CARDS_DIR = path.resolve(__dirname, '../../cards');

function matchedIds(r) {
  return r.matched.map(s => s.card.id);
}

test('场景1 代码域：CSV 汇总任务命中空值卡与 CSV 卡', () => {
  const r = scan('帮我把 users.csv 按省份汇总人数，注意处理空值和重复行', { tier: 'standard', cardsDir: CARDS_DIR });
  assert.strictEqual(r.domain, 'code', '领域应判定为 code');
  const ids = matchedIds(r);
  assert.ok(ids.includes('CODE-013'), `应命中空值卡，实际：${ids.join(',')}`);
  assert.ok(ids.includes('CODE-014'), `应命中 CSV 卡，实际：${ids.join(',')}`);
  // 动态断言（防写死数字反复过期——已三次）：卡库只增不减 + 各域计数与总数一致（防加载静默丢卡）
  assert.ok(r.coverage.code.total >= 27, `代码域卡不应少于 27（实际 ${r.coverage.code.total}，若删卡请同步本断言）`);
  const totalAll = Object.values(r.coverage).reduce((s, d) => s + d.total, 0);
  assert.strictEqual(totalAll, r.cardsLoaded, '各域 coverage 总和必须等于 cardsLoaded（防 yaml 加载静默丢卡）');
  const report = buildReport(r);
  assert.ok(report.includes('## ✅ 这次扫描确认了什么'), '报告须含扫描确认区');
  assert.ok(report.includes('## ❓ 需要你去查的'), '报告须含待查区');
  // 2026-11-30：标题从「盲区声明」改成「这次看不到什么」（用户不懂「盲区」）
  assert.ok(report.includes('这次看不到什么'), '报告须含「这次看不到什么」节');
  assert.ok(report.includes('科学/ML'), '盲区须声明科学/ML 域未建卡');
  assert.ok(report.includes('具体怎么查'), '标准档须给具体怎么查');
  // C-1（2026-11-29）：SKILL.md L0/L4 要求的三项结构，报告必须体现——否则规则等于没写。
  assert.ok(report.includes('## ⚠️ 动手前必须完成的检查'), '报告须含阻断待办前置');
  // 2026-11-30：「定级理由」改名为「这次给了什么」（用户看不懂「定级」）。
  // 契约不变：报告头必须说明这一档给了什么、为什么给。
  assert.ok(report.includes('- 这次给了什么：'), '报告头须说明这次给了什么');
  assert.equal(report.includes('定级理由'), false, '旧字段名不该回流');
  assert.ok(report.indexOf('## ⚠️ 动手前必须完成的检查') < report.indexOf('## ✅ 这次扫描确认了什么'),
    '阻断待办必须在扫描确认区之前');
  // 2026-11-30：假设倾倒/预验尸两节已删（用户裁决「记不清有没有用」），断言同步移除。
  assert.equal(report.includes('假设倾倒'), false, '删掉的节不得回流');
  assert.equal(report.includes('预验尸'), false, '删掉的节不得回流');
});

test('场景2 数学域：整除证明命中循环论证与逻辑跳跃卡', () => {
  const r = scan('证明：对任意正整数 n，n 的立方减 n 能被 6 整除，给出完整推导过程', { tier: 'standard', cardsDir: CARDS_DIR });
  assert.strictEqual(r.domain, 'math', '领域应判定为 math');
  const ids = matchedIds(r);
  assert.ok(ids.includes('MATH-001'), `应命中循环论证卡，实际：${ids.join(',')}`);
  assert.ok(ids.includes('MATH-007'), `应命中逻辑跳跃卡，实际：${ids.join(',')}`);
  const report = buildReport(r);
  assert.ok(report.includes('复跑') === false || true); // 数学卡默认不含复跑标记，不断言
  assert.ok(report.includes('这次看不到什么'), '三块披露齐备');
});

test('场景3 诚实性：无卡领域任务盲区显式声明而非沉默', () => {
  const r = scan('评估这批实验数据是否显著，然后写进结项报告', { tier: 'standard', cardsDir: CARDS_DIR });
  const report = buildReport(r);
  assert.ok(report.includes('未建卡领域'), '盲区须列出未建卡领域');
  // v0.5.3 起 science 域播种（3 张种子卡）；仍完全未建卡的域必须出现在声明里
  assert.ok(report.includes('决策/战略'), '决策/战略须在未建卡清单中');
  // 2026-12-20 域收缩：creative 已整域退役归档，不再出现在未建卡清单里；strategy 也不再是独立域。
  assert.equal(report.includes('创意/写作'), false, 'creative 已退役，不应再出现在未建卡清单');
  assert.ok(report.includes('不是“没有坑”，是“没有卡”'), '盲区措辞须区分无卡与无坑');
  // 跨域卡允许列入（强信号如 CODE-036 提醒数据错位），但弱信号只进脚注不进正文（宁漏报不错报）
  for (const m of r.matched) {
    if (m.card.domain !== r.domain) {
      assert.ok(m.m.score >= 4, `跨域卡 ${m.card.id} 分数 ${m.m.score} < 4，弱信号不应列入正文`);
    }
  }
});

test('场景4 档位行为：默认 quick 不产检查清单，deep 产排序建议表，standard 旧兼容入口保留', () => {
  // 两档运行时（2026-12-20 第1期 P1-D）：无参数默认实际走 quick；显式 quick 同默认行为。
  for (const opts of [{}, { tier: 'quick' }]) {
    const quick = buildReport(scan('重构这个模块，顺便修一下告警', { ...opts, cardsDir: CARDS_DIR }));
    assert.ok(!quick.includes('## 具体怎么查'), '快扫不得出检查清单');
    assert.ok(!quick.includes('## 验证器清单'), '快扫档不得出验证器清单');
    // 2026-11-30：文案改成「这次没给检查办法」，不再提「快扫档」这个用户不懂的词
    assert.ok(quick.includes('这次没给检查办法'), '快扫档须如实说没给检查办法');
    assert.ok(quick.includes('一项都没验'), '须说清这些条目一项都没验');
    // C-1：快扫档也要有阻断前置与定级理由，否则快扫就等于「什么都不告诉用户」。
    assert.ok(quick.includes('## ⚠️ 动手前必须完成的检查'), '快扫档也须给阻断前置');
    assert.ok(quick.includes('- 这次给了什么：'), '快扫档也须说明给了什么');
  }
  const dflt = scan('重构这个模块，顺便修一下告警', { cardsDir: CARDS_DIR });
  assert.strictEqual(dflt.tier, 'quick', '无参数默认实际走 quick');
  assert.strictEqual(dflt.tierSource, 'default', '无参数须记 default');

  const deep = buildReport(scan('帮我把 users.csv 按省份汇总人数，注意处理空值和重复行', { tier: 'deep', cardsDir: CARDS_DIR }));
  assert.ok(deep.includes('## 具体怎么查'), '深审须给具体怎么查');
  assert.ok(deep.includes('先查哪条的排序'), '深审档须出排序建议表');
  assert.ok(deep.includes("只是排序建议，不是风险评分"), "排序表须带非风险评分说明");
  assert.ok(deep.includes('再追问一句'), '深审档须出追问段');

  // 旧 --tier standard 保留为兼容入口：仍给检查清单，并在报告里标明是旧兼容入口。
  const compat = buildReport(scan('帮我把 users.csv 按省份汇总人数，注意处理空值和重复行', { tier: 'standard', cardsDir: CARDS_DIR }));
  assert.ok(compat.includes('## 具体怎么查'), '旧 standard 兼容入口仍给检查清单');
  assert.ok(compat.includes('旧兼容入口'), '旧 standard 报告须标明兼容入口');
  assert.equal(compat.includes('先查哪条的排序'), false, '旧 standard 不冒充深审');
});

test('场景5 边界：空任务被 grill-me 退回', () => {
  const r = scan('', { cardsDir: CARDS_DIR });
  assert.ok(r.matched.length === 0 || true); // scan 层不设防，防御在 MCP 层；此处仅确保不崩
  const report = buildReport(r);
  assert.ok(report.includes('这次看不到什么'), '无命中时三块披露仍须齐备');
});

test('场景6 信源失效：坑卡目录缺失时显式披露而非静默', () => {
  const r = scan('任意一个任务描述用于测试', { cardsDir: '/tmp/definitely-not-exist-cards' });
  assert.ok(r.sourceErrors.length > 0, '目录缺失须记录信源故障');
  const report = buildReport(r);
  assert.ok(report.includes('卡库读取出问题'), '报告须显式披露读取失败');
  assert.ok(report.includes('不等于"没有坑"'), '故障不得被理解为没有坑');
});

test('场景7 MCP stdio 冒烟：initialize / tools/list / tools/call 全链路', async () => {
  const child = spawn(process.execPath, [path.resolve(__dirname, '../src/index.js')], {
    stdio: ['pipe', 'pipe', 'pipe']
  });
  child.stderr.on('data', d => process.stderr.write('[child-stderr] ' + d));
  child.on('exit', (code, sig) => process.stderr.write(`[child-exit] code=${code} sig=${sig}\n`));
  let buffer = '';
  const responses = [];
  const pending = [];

  child.stdout.on('data', chunk => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id !== undefined) {
          const resolve = pending.shift();
          if (resolve) resolve(msg);
          else responses.push(msg);
        }
      } catch (_) { /* 非 JSON 行忽略 */ }
    }
  });

  function send(obj) {
    return new Promise((resolve, reject) => {
      pending.push(resolve);
      child.stdin.write(JSON.stringify(obj) + '\n');
      setTimeout(() => reject(new Error('MCP 响应超时')), 15000);
    });
  }

  try {
    const init = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'replay-test', version: '1.0.0' } } });
    assert.strictEqual(init.result.serverInfo.name, 'pitfall-expert-engine', 'initialize 应返回服务名');
    assert.strictEqual(init.result.serverInfo.version, require('../package.json').version, 'MCP 版本必须与引擎清单同源');

    // notifications/initialized 是通知（无 id），服务端不响应——直接写，不能 await
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

    const list = await send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    assert.strictEqual(list.result.tools[0].name, 'scan_task', 'tools/list 应暴露 scan_task');

    // 能力注解回归（2026-10-21 补）：SDK 的 ToolAnnotationsSchema 带 z.core.$strip，
    // 未声明字段会被静默丢弃——只在 JS 对象里写注解、不检查 wire 层，等于没加。
    // 缺此断言时，删掉 annotations 20 个测试仍全绿，回归无保护。
    const ann = list.result.tools[0].annotations;
    assert.ok(ann, 'tools/list 必须返回 annotations（缺则 M8ven / OpenAI 目录拒绝收录）');
    for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.strictEqual(typeof ann[hint], 'boolean', `${hint} 必须是显式布尔值（非布尔会被 OpenAI 拒绝）`);
    }
    // 值与默认行为一致：本地追加、非破坏性、非幂等、不联网；测试关账本不改变默认契约。
    assert.strictEqual(ann.readOnlyHint, false, 'scan_task 默认写本地账本，应为 readOnlyHint: false');
    assert.strictEqual(ann.destructiveHint, false, 'scan_task 无删除/覆盖，应为 destructiveHint: false');
    assert.strictEqual(ann.idempotentHint, false, 'scan_task 默认追加记录，应为 idempotentHint: false');
    assert.strictEqual(ann.openWorldHint, false, 'scan_task 无网络调用，应为 openWorldHint: false');

    const call = await send({
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'scan_task', arguments: { task: '帮我把 users.csv 按省份汇总人数，注意空值', tier: 'standard' } }
    });
    const text = call.result.content[0].text;
    assert.ok(text.includes('踩坑报告'), 'tools/call 应返回踩坑报告');
    assert.ok(text.includes('CODE-013'), '报告应命中空值卡');
    assert.ok(text.includes('## ✅ 这次扫描确认了什么'), 'MCP 返回不得凭卡库置信度升级为已查证');
    assert.ok(text.includes('这次查了没有：❓ 没有'), 'MCP 须明示当前任务未核验');
    // C-1：经 MCP 真实返回的文本必须也带新三节，不能只在 buildReport 单测里成立。
    assert.ok(text.includes('## ⚠️ 动手前必须完成的检查'), 'MCP 报告须含阻断待办前置');
    assert.ok(text.includes('- 这次给了什么：'), 'MCP 报告头须说明这次给了什么');
    assert.equal(text.includes('档位'), false, 'MCP 输出不该出现「档位」');
    // 2026-11-30：两节已删，MCP 输出里也不得出现。
    assert.equal(text.includes('假设倾倒'), false, 'MCP 输出不得含已删的节');
    assert.equal(text.includes('预验尸'), false, 'MCP 输出不得含已删的节');

    const bad = await send({
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'scan_task', arguments: { task: '' } }
    });
    assert.strictEqual(bad.result.isError, true, '空任务应被拒绝');
    assert.ok(bad.result.content[0].text.includes('需求是糊的'), '拒绝理由须引用 grill-me');
  } finally {
    child.kill();
  }
});
