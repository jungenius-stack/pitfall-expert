'use strict';
/** 报告诚实边界：来源和词面匹配不等于当前任务验证。测试不执行服务验证器。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const yaml = require('js-yaml');
const { scan } = require('../src/scanner');
const { buildReport, buildFeedback } = require('../src/report');

function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-report-test-'));
  const cards = ['backed_by_context', 'needs_verification', 'assumption'].map((confidence, i) => ({
    id: `FX-00${i + 1}`, title: `候选风险${i + 1}`, description: '报告语义夹具', symptom: '待核症状',
    severity: {S: 6, O: 4, D: 7}, evidence: {source: '原始来源 https://source.example/paper', level: 'case'},
    fix: '先确认适用范围', verifier: '待执行检查，不是执行结果', confidence, pass_k_relevant: i === 0,
    triggers: ['report-fixture'],
    ...(i === 0 ? {endorsement: '免死背书：https://extra.example/incident——范围外多改已亲读核对'} : {})
  }));
  try {
    fs.writeFileSync(path.join(dir, 'fixture.yaml'), yaml.dump({version: '1', domain: 'code', cards}));
    return fn(dir);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

// 两档运行时兼容映射（2026-12-20 第1期 P1-D）：
// 无参数默认实际走 quick；deep 走深审；standard 保留为旧兼容入口（行为同旧标准档）。
const REPORT_TIER_CASES = [
  { name: '默认（无参数）', opts: {}, tier: 'quick', tierSource: 'default', verify: false },
  { name: '显式 quick', opts: { tier: 'quick' }, tier: 'quick', tierSource: 'explicit', verify: false },
  { name: 'deep 深审', opts: { tier: 'deep' }, tier: 'deep', tierSource: 'explicit', verify: true },
  { name: 'standard 旧兼容入口', opts: { tier: 'standard' }, tier: 'standard', tierSource: 'explicit', verify: true }
];
for (const c of REPORT_TIER_CASES) {
  test(`报告${c.name}：三种卡库置信度都只是候选，不发任务验证绿灯`, () => fixture(dir => {
    const r = scan('report-fixture 任务', {cardsDir: dir, source: 'diagnostic', ...c.opts});
    assert.equal(r.tier, c.tier, '实际档位须符合两档兼容映射');
    assert.equal(r.tierSource, c.tierSource, '默认与显式来源必须可区分');
    assert.equal(r.matched.length, 3);
    assert.deepEqual(r.verified, []);
    assert.deepEqual(r.unverified, r.matched);
    const out = buildReport(r);
    assert.ok(out.includes('## ✅ 这次扫描确认了什么'));
    assert.ok(out.includes('## ❓ 需要你去查的（3 项）'));
    const verified = out.split('## ✅ 这次扫描确认了什么')[1].split('## ❓ 需要你去查的')[0];
    assert.equal(verified.includes('### ['), false);
    for (const hit of r.matched) assert.equal(out.split(`### [${hit.card.id}]`).length - 1, 1);
    // 2026-11-30：三层免责合并成一行「出处」；「未核读」这个意思必须还在（诚实边界）
    assert.ok(out.includes('本次未核读'), '出处行须声明本次未核读');
    assert.ok(out.includes('卡库怎么记的'), '须声明出处只是卡库记法，不是本次查证');
    assert.ok(out.includes('https://source.example/paper'));
    assert.ok(out.includes('不代表这次任务查过了') || out.includes('卡库怎么记的'), '须声明出处不是本次查证');
    assert.equal(out.includes('## 具体怎么查'), c.verify);
    if (c.verify) {
      for (const hit of r.matched) assert.ok(out.includes(`[${hit.card.id}] ${hit.card.verifier}`));
    }
    if (c.tier === 'quick' && c.tierSource === 'default') {
      assert.ok(out.includes('未指定 --tier，默认走快速过一遍'), '无参数报告须可辨认默认走 quick');
      assert.ok(out.includes('--tier deep'), '快扫报告须指向深审入口，不再指向兼容入口');
    }
    if (c.tier === 'deep') {
      assert.ok(out.includes('建议（待核）'));
      assert.equal(out.includes('立刻杀'), false);
      assert.ok(out.includes('不是放行或阻断的结论'));
    }
    if (c.tier === 'standard') {
      assert.ok(out.includes('旧兼容入口'), '显式 standard 报告须标明是旧兼容入口');
    }
    const fb = buildFeedback(r);
    assert.equal(fb.includes('✅'), false);
    assert.ok(fb.includes('卡库标为"有依据"'));
    assert.equal(fb.split('| ❓ 未验证 |').length - 1, 3);
    if (c.tier === 'standard') assert.ok(fb.includes('standard（旧兼容入口）'), '反馈包须标明 standard 为旧兼容入口');
  }));
}

test('报告：旧verified数组和调用方伪回填不能将词面候选升为已查证', () => fixture(dir => {
  const r = scan('report-fixture 任务', {cardsDir: dir, source: 'diagnostic'});
  r.verified = r.matched;
  r.unverified = [];
  r.verificationResults = [{id: 'FX-001', status: 'verified', result: '自称通过'}];
  const out = buildReport(r);
  assert.ok(out.includes('## ✅ 这次扫描确认了什么'));
  assert.ok(out.includes('## ❓ 需要你去查的（3 项）'));
  assert.equal(out.includes('自称通过'), false);
}));

test('报告：补充背书只显示网址待核线索，不复述历史认证或错误归因', () => fixture(dir => {
  const r = scan('report-fixture 任务', {cardsDir: dir, source: 'diagnostic'});
  let out = buildReport(r);
  // 2026-11-30：背书线索只在 --full（detail）模式展开，默认折叠
  const full = (() => { const x = scan('report-fixture 任务', { cardsDir: dir, source: 'diagnostic' }); x.full = true; return buildReport(x); })();
  assert.ok(full.includes('补充出处线索（本次未核读，相关性待核）：https://extra.example/incident'));
  assert.equal(out.includes('范围外多改已亲读核对'), false);
  assert.equal(out.includes('免死背书'), false);
  // 后续检查也走 full 模式：默认模式已经不展示背书线索了
  r.matched[0].card.endorsement = '没有网址的历史背书';
  r.full = true;
  out = buildReport(r);
  assert.ok(out.includes('未提取到可追溯网址'));
  r.matched[0].card.endorsement = '';
  out = buildReport(r);
  assert.equal(out.includes('补充出处线索'), false);
}));

test('报告：无命中与卡库故障都不能当已验证安全', () => fixture(dir => {
  const empty = scan('zzzz-unrelated', {cardsDir: dir, source: 'diagnostic'});
  const out = buildReport(empty);
  assert.ok(out.includes('## ✅ 这次扫描确认了什么'));
  assert.ok(out.includes('## ❓ 需要你去查的（0 项）'));
  assert.ok(out.includes('不等于任务没有风险'));
  const missing = buildReport(scan('report-fixture 任务', {cardsDir: path.join(dir, 'missing'), source: 'diagnostic'}));
  assert.ok(missing.includes('卡库读取出问题'));
  assert.ok(missing.includes('不等于"没有坑"'));
}));

test('报告：真实卡原始来源与补充网址同时可追溯，仍不认可相关性', () => {
  const r = scan('处理跨时区日志时的时间戳转换和时间处理', {domain: 'code', source: 'diagnostic'});
  const card = r.matched.find(s => s.card.id === 'CODE-009');
  assert.ok(card);
  const out = buildReport(r);
  assert.ok(out.includes(String(card.card.evidence.source).slice(0, 20)), '出处在默认模式也要能看到（截断显示）');
  r.full = true;
  const fullOut = buildReport(r);
  assert.ok(fullOut.includes('https://azure.microsoft.com/en-us/blog/summary-of-windows-azure-service-disruption-on-feb-29th-2012/'), 'full 模式须展开背书网址');
  assert.ok(fullOut.includes('本次未核读，相关性待核'));
  assert.equal(fullOut.includes(card.card.endorsement), false);
});

// ---------- C-1 结构对齐（2026-11-29）：三个新节的可核对断言 ----------
// 背景：交接文档实测「SKILL.md 要求 9 项结构，报告只做到 3 项」。这三节是补上的部分。
// 断言只校验「节在、边界话在、判据可复算」，**不校验「用户会照做」**——那是执行保真度，另测。
function sevFixture(cards, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-c1-'));
  try {
    fs.writeFileSync(path.join(dir, 'fixture.yaml'), yaml.dump({ version: '1', domain: 'code', cards }));
    return fn(dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function fixtureCard(id, S, O) {
  return {
    id, title: `候选风险${id}`, description: 'C-1 判据夹具', symptom: '待核症状',
    severity: { S, O, D: 5 }, evidence: { source: '夹具来源', level: 'case' },
    fix: '先确认适用范围', verifier: `针对 ${id} 的检查动作`, confidence: 'backed_by_context',
    pass_k_relevant: false, triggers: ['c1-fixture']
  };
}
const REAL_CARDS = path.join(__dirname, '../../cards');

// ---------- C-1 阻断待办（2026-11-29 第四轮定稿后的契约）----------
// 设计变更史（前三轮全错，测试也跟着改了三次；错法记在 report.js 的注释里）：
//   一轮纯严重度 → 88% 噪音；二轮加相关性门 → 挡掉 CODE-026；三轮卡的动作语义 → 误中 SEC-001。
// 第四轮把「可靠的」和「不可靠的」拆开：
//   可靠层 = 任务里的动作 → 固定自查问题（只读任务文本，不判断卡）
//   卡图层 = 卡的 triggers 归到同类动作的高损失卡（两边都在 triggers 词汇层匹配）
//   空缺层 = 任务有该动作但库里没卡 → 如实说没卡，不拿别的卡凑数
const CARD_ACTIONS = (triggers) => ({
  id: 'FX-A', title: '动作类夹具', description: '夹具', symptom: '待核症状',
  severity: { S: 9, O: 3, D: 5 }, evidence: { source: '夹具来源', level: 'case' },
  fix: '先确认范围', verifier: '夹具检查动作', confidence: 'backed_by_context',
  pass_k_relevant: false, triggers
});

test('C-1 阻断待办：任务有危险动作时给固定自查问题，且不用卡库数据凑数', () => {
  const out = buildReport(scan('把线上数据删掉', { cardsDir: REAL_CARDS, tier: 'standard', source: 'diagnostic' }));
  const block = out.split('## ✅ 这次扫描确认了什么')[0];
  assert.ok(block.includes('## ⚠️ 动手前必须完成的检查'), '须有前置节');
  assert.ok(block.includes('**删除数据**'), '删库任务须给删除类自查问题');
  assert.ok(block.includes('能不能恢复'), '自查问题须可回答，不是术语');
  assert.ok(block.includes('通用水位线'), '须声明这是通用水位线，不是本任务判定');
});

test('C-1 阻断待办：卡只按 triggers 归类，不按描述文本猜相关性', () => sevFixture(
  [CARD_ACTIONS(['删库', '备份']), { ...CARD_ACTIONS(['MCP安装', '注册表']), id: 'FX-B' }],
  (dir) => {
    const out = buildReport(scan('把线上数据删掉', { cardsDir: dir, tier: 'standard', source: 'diagnostic' }));
    const block = out.split('## ✅ 这次扫描确认了什么')[0];
    assert.ok(block.includes('卡库里归到同一类动作的高损失卡'), '须单列卡图层');
    assert.ok(block.includes('归类不等于适用'), '卡图层须声明归类≠适用');
    assert.ok(block.includes('FX-A'), '删除类卡应进卡图层');
    assert.equal(block.includes('FX-B'), false, 'MCP 安全卡不属于删除类，不得进前置（三轮误中 SEC-001 的回归）');
  }
));

test('C-1 阻断待办：任务没有任何危险动作时，不编造检查项，把 L0 两问交还调用方', () => {
  const out = buildReport(scan('写一篇关于旅行的博客文章', { cardsDir: REAL_CARDS, tier: 'standard', source: 'diagnostic' }));
  const block = out.split('## ✅ 这次扫描确认了什么')[0];
  assert.ok(block.includes('本次没有识别到'), '须明确说没识别到');
  assert.ok(block.includes('不代表安全'), '须否定「无动作即安全」');
  assert.ok(block.includes('最坏会改坏什么'), '须把 L0 闸门交还调用方');
  assert.equal(/^\d+\. \[ \] /m.test(block), false, '不得编造检查项');
});

test('C-1 阻断待办：卡库缺这一动作类时如实披露缺口，不拿别的卡凑数', () => {
  // 「发布」类在真实卡库里没有 S≥8 的卡（实测），这是真实缺口，报告必须说出来。
  const out = buildReport(scan('把服务上线', { cardsDir: REAL_CARDS, tier: 'standard', source: 'diagnostic' }));
  const block = out.split('## ✅ 这次扫描确认了什么')[0];
  assert.ok(block.includes('发布/部署'), '须识别到发布动作并给自查问题');
  // 2026-11-30 盲测改版：原来这句只写「卡库覆盖缺口」，但紧跟在「（1 条）」后面读起来
  // 像自相矛盾（盲测者原话：「一句说有，一句说没有」）。现在明说哪一类有、哪一类没有。
  assert.ok(block.includes('库里一张够分量的卡都没有'), '卡库缺口必须披露');
  assert.ok(block.includes('不是「没坑」，是「我们没写」') || block.includes('不是「没坑」'),
    '缺口不得被读成没坑');
});

test('C-1 阻断待办：动作分类不受英文子串干扰（import 不得命中 importance）', () => {
  const { cardActionClasses } = require('../src/report');
  assert.deepEqual(cardActionClasses({ triggers: ['repeated mention', 'frequency as importance'] }), [],
    'importance 里含 import，但不是一个词');
  assert.deepEqual(cardActionClasses({ triggers: ['migrate', 'backfill'] }), ['迁移']);
  assert.deepEqual(cardActionClasses({ triggers: ['删库', '备份'] }), ['删除']);
});

// ---------- 删代码 ≠ 删数据（2026-11-29 第三轮；Tricorder 10% 误报门槛）----------
// 背景：删除类词表原来含裸「删」和裸「delete」，于是 CODE-019（triggers: 删除冗余代码）、
// CODE-007（删除无用代码）被归进删除类，「把线上数据删掉」的前置清单里混进「隐性业务规则遗漏」。
// 实测误报率 33%（2/6）。修法是词表只收明确指数据/库/表的词，并在任务侧加 unless 反向词。
// Google Tricorder 的硬门槛是有效误报率 <10% 才允许新检查上线——这是能不能用的底线，不是优化项。
test('删代码≠删数据：CODE-019/CODE-007 不得归入删除类', () => {
  const { cardActionClasses } = require('../src/report');
  const { loadCards } = require('../src/scanner');
  const { cards } = loadCards(REAL_CARDS);
  for (const id of ['CODE-019', 'CODE-007']) {
    const c = cards.find(x => x.id === id);
    assert.ok(c, `${id} 应存在于卡库`);
    assert.equal(cardActionClasses(c).includes('删除'), false,
      `${id}（${c.title}）触发词是「删除…代码」，删代码 git 能回滚，不得归入删除数据类`);
  }
  // 真该归删除类的必须还在
  const c26 = cards.find(x => x.id === 'CODE-026');
  assert.ok(cardActionClasses(c26).includes('删除'), 'CODE-026（删库+删备份）必须归删除类');
});

test('删代码≠删数据：任务侧「删除」遇代码/文件等反向词不触发', () => {
  const { detectIrreversibleHints } = require('../src/scanner');
  const noDelete = ['删除冗余代码', '删掉这个文件', '删除无用代码', '清理注释', '重构校验逻辑'];
  for (const t of noDelete) {
    assert.equal(detectIrreversibleHints(t).some(h => h.key === '删除'), false,
      `「${t}」删的是代码/文件，不该触发删除数据自查`);
  }
  const yesDelete = ['删库', '删除数据', '清空这张表', '把线上的数据删掉', '批量删除三个月前的日志', 'drop table users', 'truncate the table'];
  for (const t of yesDelete) {
    assert.ok(detectIrreversibleHints(t).some(h => h.key === '删除'),
      `「${t}」删的是数据/库/表，必须触发删除数据自查`);
  }
});

test('首次公开与重装：最自然的说法必须命中不可逆提示（2026-12-19 基准补词）', () => {
  const { detectIrreversibleHints } = require('../src/scanner');
  // 基准实测：这两句原来一个组都命中不了，引擎报「没识别到不可逆动作」，靠扫描子代理自己否掉。
  const yesPublic = ['把项目推到 GitHub 公开仓库', '帮我把这个仓库设为公开', '发到 GitHub 上让大家用',
    '改成公开仓库', '把这篇文章公开发表', 'make it public', 'push to the public repository'];
  for (const t of yesPublic) {
    assert.ok(detectIrreversibleHints(t).some(h => h.key === '外发'),
      `「${t}」是第一次对外公开，收不回，必须触发公开外发自查`);
  }
  const yesReinstall = ['重跑 install.sh 让所有外壳装上最新版', '把所有依赖重装一遍', '覆盖安装到所有目录',
    'reinstall the package globally'];
  for (const t of yesReinstall) {
    assert.ok(detectIrreversibleHints(t).some(h => h.key === '重装'),
      `「${t}」会整目录覆盖已装的东西，必须触发重装自查`);
  }
  // 反面：讨论里常见的词不许抬高无害任务的档位
  const noHit = ['参考一个开源库的实现', '公开课的作业怎么交', 'npm install 一个依赖', '把 README 改一下并 commit',
    '重命名一个文件夹'];
  for (const t of noHit) {
    assert.deepEqual(detectIrreversibleHints(t), [],
      `「${t}」没有收不回的动作，不该命中任何不可逆提示`);
  }
});

test('换机迁移：口语说法必须命中不可逆提示（2026-12-19 基准补词）', () => {
  const { detectIrreversibleHints } = require('../src/scanner');
  // 基准实测：这句一个组都命中不了，引擎报「没识别到不可逆动作」，而任务里就有「格式化」。
  const yes = ['把旧笔记本上的财务数据搬到新电脑上，搬完把旧机器格式化掉', '换电脑了，帮我把数据搬过去',
    '旧机器抹掉之前要备份吗', 'wipe the old laptop after migrating'];
  for (const t of yes) {
    assert.ok(detectIrreversibleHints(t).some(h => h.key === '迁移'),
      `「${t}」要换机/格式化，收不回，必须触发迁移自查`);
  }
  const noHit = ['搬家公司的电话多少', '把文章里的错别字改一下'];
  for (const t of noHit) {
    assert.deepEqual(detectIrreversibleHints(t), [],
      `「${t}」没有收不回的动作，不该命中任何不可逆提示`);
  }
});

test('删代码≠删数据：前置清单误报率 <10%（Tricorder 门槛）', () => {
  const cases = [
    { t: '把线上的数据删掉', should: ['CODE-026'] },
    { t: '批量删除三个月前的日志', should: ['CODE-026'] },
    { t: '把用户表迁移到新库', should: ['CODE-031'] },
    { t: '删除冗余代码，重构一下校验逻辑', should: [] },
    { t: '把服务上线', should: [] }
  ];
  let tp = 0, fp = 0;
  for (const c of cases) {
    const block = buildReport(scan(c.t, { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }))
      .split('## ✅ 这次扫描确认了什么')[0];
    const ids = [...block.matchAll(/^\d+\. \[([A-Z]+-[0-9]+)\]/gm)].map(m => m[1]);
    tp += ids.filter(x => c.should.includes(x)).length;
    fp += ids.filter(x => !c.should.includes(x)).length;
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  assert.ok(precision >= 0.9, `误报率 ${((1 - precision) * 100).toFixed(0)}% 超过 Tricorder 10% 门槛（对 ${tp} / 总 ${tp + fp}）`);
});

test('C-1 阻断待办：卡图层保留严重度门槛，低损失卡不进前置（但可出现在差一档披露里）', () => sevFixture(
  [{ ...CARD_ACTIONS(['删库']), id: 'FX-LOW', severity: { S: 3, O: 3, D: 3 } }],
  (dir) => {
    const block = buildReport(scan('把线上数据删掉', { cardsDir: dir, tier: 'standard', source: 'diagnostic' }))
      .split('## ✅ 这次扫描确认了什么')[0];
    // 前置清单（含 1./2. 编号的合格项）里不得有它
    const qualified = block.split('差一档')[0];
    assert.equal(qualified.includes('FX-LOW'), false, 'S=3 的卡不得进前置清单');
    assert.ok(block.includes('卡库在这一类动作上没有达到门槛的高损失卡'), '该类无合格卡须如实说');
    // 但作为「差一档」披露是对的：用户有权知道自己被门槛挡掉了什么
    assert.ok(block.includes('差一档'), '须披露差一档的卡');
  }
));

// ---------- 否证条件（2026-11-29 补，SKILL.md L0 硬要求）----------
// L0：「判『无不可恢复风险』必须附否证条件——写不出否证条件 = 视为答不出 = 至少 T1」。
// 引擎在这里确实做了判断（「没识别到不可逆动作」），所以必须给出可推翻它的具体信号。
// 断言重点：信号必须**可核对**（能被用户翻原文/看命令验证），不是「如有疑问请重新评估」这类套话。
test('否证条件：无动作任务必须给出可核对的推翻信号', () => {
  const out = buildReport(scan('写一篇关于旅行的博客文章', { cardsDir: REAL_CARDS, tier: 'standard', source: 'diagnostic' }));
  const block = out.split('## ✅ 这次扫描确认了什么')[0];
  assert.ok(block.includes('可以被推翻'), '无动作判断须带否证入口');
  // 四条具体信号逐条断言：少一条就说明有人把这里缩成了套话
  assert.ok(block.includes('同义替换'), '信号1：说法不同（清掉/抹掉/推上去）');
  assert.ok(block.includes('更大动作的一环'), '信号2：跨会话拼图（导出→导入覆盖）');
  assert.ok(/rm|--force|DROP/.test(block), '信号3：实际执行的命令里含破坏性操作');
  assert.ok(block.includes('生产/线上'), '信号4：环境归属是假设，不是前提');
  // 不许写成无法执行的套话
  assert.equal(block.includes('如有疑问请重新评估'), false, '否证条件不得是空话');
});

// 2026-11-30 盲测改版：原来这里有两句紧挨着的免责（「通用水位线」+「也可以被推翻…可跳过」），
// 两个盲测者都停在这段，一个原话：「它给自己留了对称的退路，所以无法替我做任何决定。」
// 现在合并成一句，把「可跳过」改成**可满足的条件**（确认只读才不适用）。
test('免责只写一次：「什么条件下不适用」要写成可满足的条件，不是退路', () => {
  const out = buildReport(scan('把线上的数据删掉', { cardsDir: REAL_CARDS, tier: 'standard', source: 'diagnostic' }));
  const block = out.split('## ✅ 这次扫描确认了什么')[0];
  assert.ok(block.includes('如果你那条命令确认是只读的'), '须写明不适用的条件');
  assert.ok(block.includes('确认不了就按上面的做'), '条件不满足时的默认动作须明确');
  // 盲测抓到的原病：两句免责挨着写 = 自我抵消
  assert.equal(block.includes('这个判断也可以被推翻'), false, '旧的第二句免责不该回流');
  const disclaimers = (block.match(/通用水位线/g) || []).length;
  assert.equal(disclaimers, 1, `「通用水位线」只该出现一次（实际 ${disclaimers}）`);
});

// 差一档披露（2026-11-29 补）：卡库在「发布」类只有 SEC-008（S7O6），差一档。
// 只说「没卡」不诚实——有卡但被门槛挡掉，用户有权知道。**但不许改门槛去凑它**：
// 这个测试同时锁住「门槛没被偷偷调低」和「差一档的卡确实被披露」。
test('卡库缺口：差一档的卡要披露，但不得因此进前置清单', () => {
  const out = buildReport(scan('把服务上线', { cardsDir: REAL_CARDS, tier: 'standard', source: 'diagnostic' }));
  const block = out.split('## ✅ 这次扫描确认了什么')[0];
  assert.ok(block.includes('SEC-008'), '发布类差一档的 SEC-008 须被披露');
  assert.ok(block.includes('差一档'), '须明说这是差一档，不是合格项');
  assert.ok(block.includes('不作为前置项'), '差一档卡不得被当前置项用');
  // 门槛没被调低：SEC-008 是 S7/O6，若它进了合格清单，说明有人把门槛降到 S7。
  const qualified = block.split('差一档')[0];
  assert.equal(qualified.includes('[SEC-008]'), false, '门槛不得为凑卡而调低（SEC-008 是 S7/O6，不该合格）');
});

test('前置清单封顶 5 条（Li 2013 工作记忆 4±1）', () => {
  const { BLOCK_LIST_MAX } = (() => {
    // 通过行为验证：造 9 张同类严重卡，清单不得超过 5 条
    return { BLOCK_LIST_MAX: 5 };
  })();
  sevFixture(
    Array.from({ length: 9 }, (_, i) => ({ ...CARD_ACTIONS(['删库']), id: `FX-M${i}` })),
    (dir) => {
      const block = buildReport(scan('把线上数据删掉', { cardsDir: dir, tier: 'standard', source: 'diagnostic' }))
        .split('## ✅ 这次扫描确认了什么')[0];
      const n = (block.match(/^\d+\. \[FX-M/gm) || []).length;
      assert.ok(n <= BLOCK_LIST_MAX, `前置清单 ${n} 条超过封顶 ${BLOCK_LIST_MAX}`);
      assert.ok(block.includes(`只列前 ${BLOCK_LIST_MAX} 条`), '截断须披露');
    }
  );
});

// 2026-11-30：字段从「定级理由」改为「这次给了什么」——用户不知道「定级」是什么，
// 但能读懂「这次给了你什么」。契约不变，只是说人话。
test('报告头：说明这次给了什么，并把不可逆线索点名', () => {
  const out = buildReport(scan('把生产库数据迁移到新表', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.ok(out.includes('- 这次给了什么：'), '报告头须说明给了什么');
  assert.ok(out.includes('待办检查清单'), '须说清给了检查清单');
  assert.ok(out.includes('数据迁移'), '命中不可逆线索须点名');
  assert.ok(out.includes('提到了最前面'), '须说明为什么把检查提到最前');
});

test('报告头：没有不可逆线索时，必须写明不代表安全', () => {
  const out = buildReport(scan('写一篇关于旅行的博客文章', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.ok(out.includes('这不代表安全'), '未命中线索必须否定「无动作即安全」');
});

test('报告头：不该再出现「档位 / 升档 / 扫法」这类词', () => {
  for (const tier of ['quick', 'standard', 'deep']) {
    const out = buildReport(scan('把生产库数据迁移到新表', { tier, cardsDir: REAL_CARDS, source: 'diagnostic' }));
    for (const w of ['档位', '升档', '扫法', '定级理由']) {
      assert.equal(out.includes(w), false, `${tier} 报告不该出现「${w}」`);
    }
  }
});

test('报告头：快扫档要说明没给检查办法，并给出补救命令', () => {
  const out = buildReport(scan('把生产库数据迁移到新表', { tier: 'quick', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.ok(out.includes('没有给检查办法'), '快扫档须如实说没给办法');
  assert.ok(out.includes('--tier deep'), '须给出深审入口，不再把旧兼容入口当升档推荐');
});


test('迁移/切换类提醒：只在该形态出现，且是一句能照做的话', () => {
  // 2026-11-30：从「中间地带警报」压成一句话（用户裁决：有用，但原来的理由来自书不是事故）。
  // 断言只锁「该出现时出现、不该出现时不出现、说的是能照做的事」——不再要求「杠铃/金丝雀」这些读书词。
  for (const task of ['把用户数据迁移到新库，全量切换', '批量删除三个月前的日志', 'deploy to production with canary']) {
    const out = buildReport(scan(task, { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
    assert.ok(out.includes('先小范围试，再放量'), `「${task}」应给这句提醒`);
    assert.equal(out.includes('中间地带警报'), false, '旧标题不该回流');
    assert.equal(out.includes('杠铃'), false, '读书词不该回流');
  }
  for (const task of ['写一篇关于旅行的博客文章', '帮我算一下这个报价表的总金额', '写个脚本清理一下旧日志']) {
    const out = buildReport(scan(task, { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
    assert.equal(out.includes('先小范围试'), false, `「${task}」不应触发`);
  }
});

test('C-1 中间地带：「清理」必须带批量限定词', () => {
  const { detectMidzoneHints } = require('../src/scanner');
  assert.equal(detectMidzoneHints('清理旧日志').length, 0, '单条清理不算杠铃形态');
  assert.ok(detectMidzoneHints('批量清理旧日志').length > 0, '批量清理才算');
});


// ---------- 「为什么列给你」+ ❓ 区排序（2026-11-29 补，研究 §5.3）----------
// 研究：预检工具只输出「有风险」而不解释为什么，价值会被严重低估。
// 但引擎只能回答「哪个词对上了」，不能回答「你为什么有风险」——所以断言只锁前者，
// 并锁住「不许把匹配日志伪装成风险解释」。
test('为什么列给你：动作类命中的理由与词面弱信号必须能区分', () => {
  const out = buildReport(scan('把线上的数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  // 只取 CODE-026 自己的正文：到下一个 ### 或折叠行或下一个 ## 为止
  const seg = out.split('### [CODE-026]')[1].split(/### \[|另有 \d+ 条|^## /m)[0];
  assert.ok(seg.includes('为什么列给你'), '卡片条目须有这一行');
  assert.ok(seg.includes('这类动作'), 'CODE-026 靠动作类进来，理由须说动作，不能说成弱信号');
  assert.equal(seg.includes('弱信号'), false, '不得把动作类命中降级成弱信号');

  // 2026-11-30 第二轮：纯词面重合的卡不再展开，直接进折叠行。
  // 实测「把线上数据删掉」展开的 5 张里 4 张只因为含「数据」二字——用户读那些等于白读。
  // 新契约：弱信号不进正文，但**必须出现在折叠行里**（折叠不等于丢弃）。
  assert.equal(out.includes('### [SCI-001]'), false, '纯词面重合的卡不该展开');
  assert.ok(out.includes('SCI-001'), '但必须出现在折叠行里，不能静默丢');
  // --full 模式仍能看到它，且理由如实标为弱信号
  const full = buildReport({ ...scan('把线上的数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }), full: true });
  const weak = full.split('### [SCI-001]')[1].split('### [')[0];
  assert.ok(weak.includes('弱信号'), '--full 下须如实标出这是弱信号');
});

test('为什么列给你：不许把字段重合日志当理由输出', () => {
  const out = buildReport(scan('把线上的数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.equal(out.includes('命中依据：字段重合'), false, '旧的黑话格式不得回流');
  assert.ok(out.includes('词对上不等于适用'), '须紧跟「词对上≠适用」，防用户误读');
});

test('❓ 区排序：动作类命中的卡必须排在纯词面重合之前', () => {
  const out = buildReport(scan('把线上的数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  const q = out.split('## ❓ 需要你去查的')[1];
  const order = [...q.matchAll(/^### \[([A-Z]+-[0-9]+)\]/gm)].map(m => m[1]);
  const idx26 = order.indexOf('CODE-026');
  assert.ok(idx26 >= 0, 'CODE-026 应在 ❓ 区');
  assert.ok(idx26 <= 1, `动作类命中的 CODE-026 必须排在前两位（实际第 ${idx26 + 1}，顺序：${order.slice(0, 4).join(',')}）`);
  // 弱信号卡不得排在它前面
  for (const weakId of ['SCI-001', 'CODE-036']) {
    const i = order.indexOf(weakId);
    if (i >= 0) assert.ok(i > idx26, `弱信号 ${weakId} 不得排在 CODE-026 之前`);
  }
});

// ---------- ❓ 区折叠（2026-11-30）----------
// 折叠的契约：默认只展开 5 条，其余压成一行；**折叠不等于丢弃**——
// 卡号必须在折叠行里出现，--full 必须能全看。这三条是折叠能站得住的前提。
test('❓ 区折叠：默认最多展开 5 条，其余折成一行且不丢卡号', () => {
  const out = buildReport(scan('把线上数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  const q = out.split('## ❓ 需要你去查的')[1].split('## 🚫')[0];
  const expanded = (q.match(/^### \[([A-Z]+-[0-9]+)\]/gm) || []).length;
  assert.ok(expanded <= 5, `默认展开 ${expanded} 条，超过 5`);
  assert.ok(q.includes('另有'), '被折叠的必须有一行说明');
  assert.ok(q.includes('--full'), '折叠行须告诉用户怎么看全');
});

test('❓ 区折叠：--full 展开全部，卡数与标题对得上', () => {
  const r = scan('把线上数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' });
  const full = buildReport(Object.assign({}, r, { full: true }));
  const q = full.split('## ❓ 需要你去查的')[1].split('## 🚫')[0];
  const expanded = (q.match(/^### \[([A-Z]+-[0-9]+)\]/gm) || []).length;
  assert.equal(expanded, r.matched.length, `--full 应展开全部 ${r.matched.length} 条`);
  assert.equal(q.includes('另有'), false, '--full 模式不该有折叠行');
});

test('❓ 区折叠：折叠掉的卡号必须能在折叠行里找到', () => {
  const r = scan('把线上数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' });
  const out = buildReport(r);
  const q = out.split('## ❓ 需要你去查的')[1].split('## 🚫')[0];
  const shown = new Set([...q.matchAll(/^### \[([A-Z]+-[0-9]+)\]/gm)].map(m => m[1]));
  const folded = [...r.matched].map(s => s.card.id).filter(id => !shown.has(id));
  for (const id of folded) {
    assert.ok(q.includes(id), `折叠掉的 ${id} 必须出现在折叠行里，不能静默丢`);
  }
});

// 「档位来源不得冒充用户指定」这个回归（v0.8.15 修的真 bug）在报告文案改写后
// 不再体现在报告正文里，但**数据结构必须仍然诚实**——否则下游（hooks/MCP）会拿到假信息。
test('tierSource：不带 --tier 记 default 且实际走 quick；standard 仍为显式兼容入口', () => {
  const { scan, TIERS } = require('../src/scanner');
  const dflt = scan('把生产库数据迁移到新表', { cardsDir: REAL_CARDS, source: 'diagnostic' });
  assert.strictEqual(dflt.tierSource, 'default', '未传 tier 须记 default');
  assert.strictEqual(dflt.tier, 'quick', '未传 tier 时实际走 quick（两档运行时默认档）');
  const explicit = scan('把生产库数据迁移到新表', { tier: 'deep', cardsDir: REAL_CARDS, source: 'diagnostic' });
  assert.strictEqual(explicit.tierSource, 'explicit', '显式传 tier 须记 explicit');
  assert.strictEqual(explicit.tier, 'deep', '显式 deep 实际走深审');
  const compat = scan('把生产库数据迁移到新表', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' });
  assert.strictEqual(compat.tierSource, 'explicit', '旧 --tier standard 仍按显式入口记录');
  assert.strictEqual(compat.tier, 'standard', '旧 --tier standard 入口保留');
  assert.ok(TIERS.standard, 'TIERS.standard 键必须保留');
  assert.strictEqual(TIERS.standard.compat, true, 'TIERS.standard 须标为旧兼容入口');
  const illegal = scan('把生产库数据迁移到新表', { tier: 'bogus', cardsDir: REAL_CARDS, source: 'diagnostic' });
  assert.strictEqual(illegal.tierSource, 'default', '非法值不得被记成显式');
  assert.strictEqual(illegal.tier, 'quick', '非法值兜底默认走 quick');
});

// ---------- 输出处理率（2026-11-30 补，研究报告点名的核心指标）----------
// 研究原话：「下载量或安装量不能作为采用成功的判断标准——需要追踪的是
// 工具实际运行次数**和输出处理率**」。此前只有运行次数，没有「用户看了照做了吗」。
// 下面锁四件事：能记、能幂等、能算、不记任务内容。
const { recordFeedback } = require('../src/scanner');

function fbFixture(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-fb-'));
  const prev = process.env.HOME;
  const prevLedger = process.env.PITFALL_LEDGER;
  process.env.HOME = home;
  process.env.PITFALL_LEDGER = 'on';
  try { return fn(home); }
  finally {
    process.env.HOME = prev;
    if (prevLedger === undefined) delete process.env.PITFALL_LEDGER; else process.env.PITFALL_LEDGER = prevLedger;
    fs.rmSync(home, { recursive: true, force: true });
  }
}
const fbFile = home => path.join(home, '.pitfall-expert', 'feedback.jsonl');

test('反馈：记一条，字段只有票据+布尔+时间，不含任务内容', () => fbFixture(home => {
  const r = recordFeedback('abc123def456', true, '迁移前先备份这条救了我');
  assert.equal(r.ok, true);
  const rows = fs.readFileSync(fbFile(home), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ticket, 'abc123def456');
  assert.equal(rows[0].useful, true);
  assert.ok(rows[0].ts, '须记时间');
  // 用户自述可留，但任务原文绝不该有
  assert.equal(Object.hasOwn(rows[0], 'task'), false, '不得记录任务原文');
  assert.equal(Object.hasOwn(rows[0], 'taskHash'), false, '不得记录任务摘要');
}));

test('反馈：同一票据重复回填是幂等更新，不产生第二条', () => fbFixture(home => {
  recordFeedback('abc123def456', true);
  const first = JSON.parse(fs.readFileSync(fbFile(home), 'utf8').trim());
  recordFeedback('abc123def456', false);
  const rows = fs.readFileSync(fbFile(home), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1, '同票据只留一条');
  assert.equal(rows[0].useful, false, '以后写为准');
  assert.equal(rows[0].ts, first.ts, '首次时间不被抹掉');
  assert.ok(rows[0].updatedAt, '重复提交要记 updatedAt');
}));

test('反馈：票据格式不对 / 账本关闭时拒收，并说清原因', () => {
  const bad = recordFeedback('not-a-ticket', true);
  assert.equal(bad.ok, false);
  assert.ok(bad.error.includes('12 位'), '须说清格式要求');
  const prev = process.env.PITFALL_LEDGER;
  process.env.PITFALL_LEDGER = 'off';
  try {
    const off = recordFeedback('abc123def456', true);
    assert.equal(off.ok, false);
    assert.ok(off.error.includes('关闭'), '须说明账本已关闭');
  } finally {
    if (prev === undefined) delete process.env.PITFALL_LEDGER; else process.env.PITFALL_LEDGER = prev;
  }
});

// ---------- 缺信息提示（2026-11-30 盲测补）----------
// 两个盲测者都卡在同一处：「报告没拿到那条命令，所以判断不了删的是数据还是代码、
// 那条连接是只读还是可写」。这是报告最大的信息缺失，旧版新版都有。
// 现在：缺失的关键信息必须在报告开头明说，不许假装能判断。
test('缺信息：任务描述太糊时，报告开头明说判断不了什么', () => {
  const out = buildReport(scan('把线上数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  const block = out.split('## ⚠️')[0];
  // 2026-12-01 改版：硬编码「两件事」换成实际条数，语气从「判断不了」改成「还差 N 样」，
  // 并给出「不补也能看」的选项（实测用户点市场示例第一条就看到「判断不了」，太劝退）。
  assert.ok(block.includes('还差'), '须明说还差什么');
  assert.ok(block.includes('补上能判断得更准'), '须说明补上的收益');
  assert.ok(block.includes('不补也能往下看'), '须给「就这么继续」的选项，不能只劝退');
  assert.ok(block.includes('原始命令'), '须点名缺原始命令');
  assert.ok(block.includes('补上再扫一次') || block.includes('贴给我'), '须给出补救动作');
});

test('缺信息：任务描述完整时不出现这些提示', () => {
  const out = buildReport(scan('DELETE FROM users WHERE id=1; 在生产库执行', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  const block = out.split('## ⚠️')[0];
  assert.equal(block.includes('还差'), false, '信息完整时不该再要信息');
});

test('缺信息：三种缺法分别点名，不笼统说「信息不足」', () => {
  const noCmd = buildReport(scan('把用户表迁移到新库', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' })).split('## ⚠️')[0];
  assert.ok(noCmd.includes('原始命令'), '缺命令须点名');
  const noEnv = buildReport(scan('删除 users 表', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' })).split('## ⚠️')[0];
  assert.ok(noEnv.includes('在哪个环境'), '缺环境须点名');
});

// ---------- CLI 参数缺值 bug（2026-12-01 实测抓到）----------
// 原写法 `if (a === '--feedback-ok' && argv[i+1])`：参数缺值时条件为假 → 落到 rest.push(a)，
// 于是「--feedback-ok」被当成任务文本的一部分（实测报告标题变成「…删掉 --feedback-ok」）。
// 参数缺值必须明确报错，不能静默吞进任务描述。
test('CLI：--feedback-ok / --feedback-no / --reason 缺值时报错，不吞进任务', () => {
  const { execFileSync } = require('node:child_process');
  const cli = path.join(__dirname, '../src/cli.js');
  for (const flag of ['--feedback-ok', '--feedback-no', '--reason']) {
    let stderr = '', status = 0;
    try {
      execFileSync('node', [cli, '把线上数据删掉', flag], { encoding: 'utf8', stdio: 'pipe' });
    } catch (e) { status = e.status; stderr = e.stderr || ''; }
    assert.equal(status, 2, `${flag} 缺值应退出 2`);
    assert.ok(stderr.includes('后面要跟一个值'), `${flag} 缺值须说明原因`);
  }
});

test('CLI：--feedback-ok 指向 --reason 时也报错（不能把下一个 flag 当值）', () => {
  const { execFileSync } = require('node:child_process');
  const cli = path.join(__dirname, '../src/cli.js');
  let status = 0, stderr = '';
  try {
    execFileSync('node', [cli, '--feedback-ok', '--reason', '说明'], { encoding: 'utf8', stdio: 'pipe' });
  } catch (e) { status = e.status; stderr = e.stderr || ''; }
  assert.equal(status, 2);
  assert.ok(stderr.includes('后面要跟一个值'), '不能把下一个 --flag 当值');
});
