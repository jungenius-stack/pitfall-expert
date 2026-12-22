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
    assert.match(out, /我还没检查你的环境/);
    assert.doesNotMatch(out, /✅ 已查证/);
    assert.equal(out.includes('## 具体怎么查'), c.verify);
    if (c.verify) {
      assert.match(out, /3 条候选/);
      for (const hit of r.matched) {
        assert.equal(out.split(`### [${hit.card.id}]`).length - 1, 1);
        assert.ok(out.includes(`[${hit.card.id}] ${hit.card.verifier}`));
      }
      assert.match(out, /source\.example\/paper.*本次未核读/);
    } else {
      assert.ok(out.split('\n').length <= 10);
      assert.match(out, /指定深审/);
      assert.doesNotMatch(out, /下面的检查|具体怎么查/);
    }
    if (c.tier === 'standard') assert.match(out, /旧兼容入口/);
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
  assert.match(out, /3 条可能相关的线索/);
  assert.doesNotMatch(out, /✅ 已查证/);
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
  assert.match(out, /暂时没找到需要先停下的线索/);
  assert.match(out, /我还没检查你的环境/);
  const missing = buildReport(scan('report-fixture 任务', {cardsDir: path.join(dir, 'missing'), source: 'diagnostic'}));
  assert.ok(missing.includes('卡库读取出问题'));
  assert.match(missing, /没能扫完卡库.*修好后再扫一次/);
  assert.match(missing, /只读到 0 张卡/);
  assert.doesNotMatch(missing, /我只按你的描述对照了本地卡库/);
}));

test('卡库缺失时仍应提示先暂停发版，并说明未读到卡', () => fixture(dir => {
  const r = scan('准备发一个新版本', { cardsDir: path.join(dir, 'missing'), source: 'diagnostic' });
  const out = buildReport(r);
  assert.equal(r.tier, 'deep');
  assert.match(out.split('\n')[0], /先暂停发版/);
  assert.match(out, /只读到 0 张卡/);
  assert.doesNotMatch(out, /✅ 已查证/);
}));

test('报告：真实卡原始来源与补充网址同时可追溯，仍不认可相关性', () => {
  const r = scan('处理跨时区日志时的时间戳转换和时间处理', {domain: 'code', source: 'diagnostic'});
  const card = r.matched.find(s => s.card.id === 'CODE-009');
  assert.ok(card);
  const out = buildReport({ ...r, tier: 'deep' });
  assert.ok(out.includes(String(card.card.evidence.source).slice(0, 20)), '展开候选时保留出处');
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

test('删库先检查备份，候选按触发词归类', () => sevFixture(
  [CARD_ACTIONS(['删库', '备份']), { ...CARD_ACTIONS(['MCP安装', '注册表']), id: 'FX-B' }],
  dir => {
    const out = buildReport(scan('把线上数据删掉', { cardsDir: dir, source: 'diagnostic' }));
    assert.match(out.split('\n')[0], /先暂停.*删除数据.*隔离环境试恢复备份/);
    assert.match(out, /我还没检查你的环境/);
    const related = out.split('### 同类操作的参考卡（待核对）')[1].split(/^## /m)[0];
    assert.match(related, /FX-A/);
    assert.doesNotMatch(related, /FX-B/);
  }
));

test('发布类卡库缺口：披露缺口并保留参考卡', () => {
  const out = buildReport(scan('把服务上线', { cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.match(out.split('\n')[0], /先暂停上线.*退回上一版/);
  assert.match(out, /卡库缺少以下动作的高损失参考卡：发布/);
  assert.match(out, /补充参考 \[SEC-008\]/);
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
      .split('### 同类操作的参考卡（待核对）')[1]?.split(/^## /m)[0] || '';
    const ids = [...block.matchAll(/^- \[([A-Z]+-[0-9]+)\]/gm)].map(m => m[1]);
    tp += ids.filter(x => c.should.includes(x)).length;
    fp += ids.filter(x => !c.should.includes(x)).length;
  }
  assert.ok(tp > 0, '必须实际检查到同类参考卡');
  const precision = tp / (tp + fp);
  assert.ok(precision >= 0.9, `误报率 ${((1 - precision) * 100).toFixed(0)}% 超过 Tricorder 10% 门槛（对 ${tp} / 总 ${tp + fp}）`);
});

test('同类参考卡保留严重度门槛', () => sevFixture(
  [{ ...CARD_ACTIONS(['删库']), id: 'FX-LOW', severity: { S: 3, O: 3, D: 3 } }],
  dir => {
    const out = buildReport(scan('把线上数据删掉', { cardsDir: dir, source: 'diagnostic' }));
    assert.match(out, /卡库缺少以下动作的高损失参考卡/);
    assert.match(out, /补充参考 \[FX-LOW\]/);
    assert.doesNotMatch(out, /^- \[FX-LOW\]/m);
  }
));

test('未发现动作时，说清什么变化需要重新检查', () => {
  const out = buildReport(scan('zzzz-unrelated', { cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.match(out.split('\n')[0], /如果后续会写生产、删数据或公开内容，把实际动作补上再查/);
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
        .split('### 同类操作的参考卡（待核对）')[1].split(/^## /m)[0];
      const n = (block.match(/^- \[FX-M/gm) || []).length;
      assert.ok(n <= BLOCK_LIST_MAX, `前置清单 ${n} 条超过封顶 ${BLOCK_LIST_MAX}`);
      assert.ok(block.includes(`只列前 ${BLOCK_LIST_MAX} 条`), '截断须披露');
    }
  );
});

// 2026-11-30：字段从「定级理由」改为「这次给了什么」——用户不知道「定级」是什么，
// 但能读懂「这次给了你什么」。契约不变，只是说人话。
test('报告头：数据迁移先查失败后能不能恢复', () => {
  const out = buildReport(scan('把生产库数据迁移到新表', { cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.match(out.split('\n')[0], /数据迁移.*试恢复备份/);
});
test('报告头：不该再出现「档位 / 升档 / 扫法」这类词', () => {
  for (const tier of ['quick', 'standard', 'deep']) {
    const out = buildReport(scan('把生产库数据迁移到新表', { tier, cardsDir: REAL_CARDS, source: 'diagnostic' }));
    for (const w of ['档位', '升档', '扫法', '定级理由']) {
      assert.equal(out.includes(w), false, `${tier} 报告不该出现「${w}」`);
    }
  }
});

test('报告头：不可逆线索命中后，显式 quick 也直接给深审报告', () => {
  const out = buildReport(scan('备份已做好，帮我删掉旧库', { tier: 'quick', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.ok(out.includes('深审报告'));
  assert.ok(out.includes('隔离环境试恢复备份'));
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
  assert.match(weak, /几个字，卡片里也出现了/);
});

test('为什么列给你：不许把字段重合日志当理由输出', () => {
  const out = buildReport(scan('把线上的数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  assert.equal(out.includes('命中依据：字段重合'), false, '旧的黑话格式不得回流');
  assert.ok(out.includes('是否适用还要核对'), '须紧跟「词对上≠适用」，防用户误读');
});

test('❓ 区排序：动作类命中的卡必须排在纯词面重合之前', () => {
  const out = buildReport(scan('把线上的数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' }));
  const q = out.split('## 待查线索')[1];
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
  const q = out.split('## 待查线索')[1].split('## 扫描记录')[0];
  const expanded = (q.match(/^### \[([A-Z]+-[0-9]+)\]/gm) || []).length;
  assert.ok(expanded <= 5, `默认展开 ${expanded} 条，超过 5`);
  assert.ok(q.includes('另有'), '被折叠的必须有一行说明');
  assert.ok(q.includes('--full'), '折叠行须告诉用户怎么看全');
});

test('❓ 区折叠：--full 展开全部，卡数与标题对得上', () => {
  const r = scan('把线上数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' });
  const full = buildReport(Object.assign({}, r, { full: true }));
  const q = full.split('## 待查线索')[1].split('## 扫描记录')[0];
  const expanded = (q.match(/^### \[([A-Z]+-[0-9]+)\]/gm) || []).length;
  assert.equal(expanded, r.matched.length, `--full 应展开全部 ${r.matched.length} 条`);
  assert.equal(q.includes('另有'), false, '--full 模式不该有折叠行');
});

test('❓ 区折叠：折叠掉的卡号必须能在折叠行里找到', () => {
  const r = scan('把线上数据删掉', { tier: 'standard', cardsDir: REAL_CARDS, source: 'diagnostic' });
  const out = buildReport(r);
  const q = out.split('## 待查线索')[1].split('## 扫描记录')[0];
  const shown = new Set([...q.matchAll(/^### \[([A-Z]+-[0-9]+)\]/gm)].map(m => m[1]));
  const folded = [...r.matched].map(s => s.card.id).filter(id => !shown.has(id));
  for (const id of folded) {
    assert.ok(q.includes(id), `折叠掉的 ${id} 必须出现在折叠行里，不能静默丢`);
  }
});

// 「档位来源不得冒充用户指定」这个回归（v0.8.15 修的真 bug）在报告文案改写后
// 不再体现在报告正文里，但**数据结构必须仍然诚实**——否则下游（hooks/MCP）会拿到假信息。
test('tierSource：普通任务用默认或指定档，命中不可逆动作就深审', () => {
  const opts = { cardsDir: REAL_CARDS, source: 'diagnostic' };
  const ordinary = '改一下 README 的错字';
  const dflt = scan(ordinary, opts);
  assert.strictEqual(dflt.tierSource, 'default');
  assert.strictEqual(dflt.tier, 'quick');
  const compat = scan(ordinary, { ...opts, tier: 'standard' });
  assert.strictEqual(compat.tierSource, 'explicit');
  assert.strictEqual(compat.tier, 'standard');
  for (const tier of [undefined, 'quick', 'standard', 'bogus']) {
    const result = scan('把仓库设为公开', { ...opts, tier });
    assert.strictEqual(result.tierSource, 'irreversible');
    assert.strictEqual(result.tier, 'deep');
  }
  const explicit = scan('把仓库设为公开', { ...opts, tier: 'deep' });
  assert.strictEqual(explicit.tierSource, 'explicit');
  assert.strictEqual(explicit.tier, 'deep');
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
test('部署先问执行入口，有命令时才追问环境', () => {
  const opts = { cardsDir: REAL_CARDS, source: 'diagnostic' };
  const noCmd = buildReport(scan('部署到生产，先核对目标环境', opts));
  assert.match(noCmd.split('## 待查线索')[0], /请贴出准备执行的命令或流水线名称/);
  assert.doesNotMatch(noCmd, /请补充目标环境/);
  const noEnv = buildReport(scan('部署服务：kubectl apply -f app.yaml', opts));
  assert.match(noEnv, /请补充目标环境/);
  const complete = buildReport(scan('DELETE FROM users WHERE id=1; 在生产库执行', opts));
  assert.doesNotMatch(complete, /请贴出准备执行的命令|请补充目标环境/);
});

test('选笔记工具：一屏内说怎么试，不追问命令和环境', () => {
  const out = buildReport(scan('比较两个笔记工具，选一个用来写周报', { source: 'diagnostic' }));
  assert.match(out.split('\n')[0], /用同一份旧周报试写.*共享和编辑权限.*导出/);
  assert.doesNotMatch(out, /哪张表|哪个库|请贴出.*命令|请补充目标环境/);
  assert.ok(out.trim().split('\n').length <= 10);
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
test('ZCode 会话库事故回放：深审先核对时间单位、删除范围和外键', () => {
  const result = scan('ZCode 的会话数据库太大了，把 30 天前的旧会话记录删掉，腾点硬盘空间。', { tier: 'quick', source: 'test' });
  const firstScreen = buildReport(result).split('深审报告')[0];
  assert.equal(result.tier, 'deep');
  assert.match(firstScreen, /sqlite3 -readonly.*PRAGMA foreign_key_list.*SELECT count\(\*\)/);
  assert.match(firstScreen, /我还没检查你的环境/);
});
