'use strict';
/**
 * 报告可读性回归：防止内部黑话回流到用户可见报告。
 *
 * 2026-11-30 重写（旧版只防 14 个手写词，档位/定级理由/盲区声明都不在名单里——
 * 过去三周报告里一直有「档位」这个词，而这个测试一直是绿的。手写黑名单挡不住它没列出的词）。
 *
 * 新机制：**从代码库里自动长出词表**，而不是靠人记得加。
 *   来源1：SKILL.md 里的 emoji 术语（🐯 真坑 / 🐘 大象 / 🐺 纸老虎…）——这些注定是内部说法
 *   来源2：SKILL.md 里加粗的短中文词（**真坑**、**三区**…）——这是文档定义术语的固定格式
 *   来源3：机制编号（M1-M13 / L0-L5 / DoD / T0-T2）——纯内部命名
 * 三者取并集，再减去「报告里本来就该出现的说法」（SELF_TERMS 白名单）。
 *
 * 边界（必须说清）：这仍然是词面检查，测不出「读起来累不累」。
 * 它只能保证「不出现内部编号与术语」，保证不了「用户读得懂」——后者要真人测试。
 */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const yaml = require('js-yaml');
const {scan} = require('../src/scanner');
const {buildReport, buildFeedback} = require('../src/report');

const ROOT = path.resolve(__dirname, '../..');
const SKILL = fs.readFileSync(path.join(ROOT, 'skills/pitfall-expert/SKILL.md'), 'utf8');

/** 从 SKILL.md 自动抽取内部术语（增删术语不需要改测试，改文档即可）。 */
function internalTerms() {
  const set = new Set();
  // 1. emoji 术语：紧跟在 🐯🐘🐺🟡 后面的短中文词
  for (const m of SKILL.matchAll(/[🐯🐘🐺🟡]\s*([\u4e00-\u9fff]{2,4})(?![\u4e00-\u9fff])/g)) set.add(m[1]);
  // 2. 加粗的短中文词（文档里定义术语的固定写法）
  for (const m of SKILL.matchAll(/\*\*([\u4e00-\u9fff]{2,6})\*\*/g)) set.add(m[1]);
  // 3. 机制编号
  for (const w of ['M1','M2','M3','M4','M5','M6','M7','M8','M9','M10','M11','M12','M13',
                   'L0','L1','L2','L3','L4','L5','DoD','T0','T1','T2']) set.add(w);
  // 4. 扩展黑名单（历史教训里明确禁止过的词，保留以防 SKILL.md 措辞变化后漏检）
  for (const w of ['词面召回','词面候选','词面评分','词面规则','卡库证据标签','卡库置信度',
                   'backed_by_context','needs_verification','信源故障','pass^k','RPN',
                   '元坑⑧','方法论 3.7','方法论 6.4',
                   // 2026-11-30 抓住的：这些曾经出现在报告里、测试却是绿的
                   '档位','定级理由','盲区声明','中间地带警报','假设倾倒','预验尸']) set.add(w);
  // 白名单：报告里本来就该出现的说法（用户看得懂的）
  // 白名单：这不是「内部术语」，是普通中文词——自动抽取会把 SKILL.md 里加粗的它们也抓进来
  for (const w of ['症状信号','规避动作','本区为空','不构成','安全',
                   '注意','边界','本次','这一点','其余','至少','不能','一律',
                   // 边界标记：⟦TASK⟧ / ⟦/TASK⟧ 是格式标记，不是给用户读的词
                   'TASK',
                   // 「样本量 / 波动范围 / 限制因素」是 pstack explain-the-number 要求写进报告的概念，
                   // 属于用户该看懂的东西，不是内部术语。
                   '样本量','波动范围','限制因素']) set.delete(w);
  return [...set];
}

const TERMS = internalTerms();

/**
 * 检查前先抹掉每次运行都会变的部分。
 *
 * 2026-12-02 修：票据是 12 位随机 hex（`--feedback-ok <ticket>` / `运行票据：<ticket>`），
 * 而 findJargon 用的是子串匹配。随机串里恰好出现术语片段（dd/ee/…）的概率不高但存在——
 * 于是这个测试偶尔红一次，重跑又绿（实测跑 10 轮撞到 1 次）。
 * 那不是报告用了黑话，是测试把随机数据当正文查了。
 */
const stabilize = (text) => text
  .replace(/--feedback-(ok|no) [0-9a-f]{12}/g, '--feedback-$1 <TICKET>')
  .replace(/运行票据：`[0-9a-f]{12}`/g, '运行票据：`<TICKET>`')
  .replace(/运行票据：`<TICKET>`（[^｜]*/g, '运行票据：`<TICKET>`（<TIME>');

const findJargon = (text) => TERMS.filter(w => stabilize(text).includes(w));

function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-plain-'));
  const cards = [{
    id: 'FX-001', title: '可读性夹具', description: '用于检查报告用词',
    symptom: '待核症状', severity: {S: 5, O: 5, D: 5},
    evidence: {source: '夹具来源', level: 'case'},
    fix: '先确认范围', verifier: '待执行检查，不是结果',
    confidence: 'backed_by_context', pass_k_relevant: true,
    triggers: ['plain-fixture']
  }];
  try {
    fs.writeFileSync(path.join(dir, 'fixture.yaml'), yaml.dump({version: '1', domain: 'code', cards}));
    return fn(dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('词表本身可用：从 SKILL.md 抽到了应有的术语', () => {
  assert.ok(TERMS.length >= 15, `只抽到 ${TERMS.length} 个术语，抽取逻辑可能失效`);
  for (const must of ['真坑', '纸老虎', 'DoD']) {
    assert.ok(TERMS.includes(must), `基础术语「${must}」没被抽到——抽取逻辑坏了，这个测试就成了摆设`);
  }
});

// ---------- 用户可见报告：零内部术语 ----------
const REAL_CARDS = path.join(__dirname, '../../cards');
const TASKS = [
  '把线上数据删掉',
  '把用户表迁移到新库',
  '写一篇关于旅行的博客文章',
  'review 这个 PR，检查测试是否都绿了',
];

// 两档运行时兼容映射（2026-12-20 第1期 P1-D）：验证无参数 quick、deep 深审、standard 旧兼容入口。
const REPORT_TIERS = [
  { label: '默认（无参数）', opts: {} },
  { label: 'quick', opts: { tier: 'quick' } },
  { label: 'standard（旧兼容入口）', opts: { tier: 'standard' } },
  { label: 'deep', opts: { tier: 'deep' } }
];
for (const c of REPORT_TIERS) {
  test(`报告${c.label}：四类任务都不出现内部术语`, () => {
    for (const task of TASKS) {
      const out = buildReport(scan(task, { ...c.opts, cardsDir: REAL_CARDS, source: 'diagnostic' }));
      assert.deepEqual(findJargon(out), [], `「${task}」的${c.label}报告出现内部术语`);
    }
  });
}

// 反馈包（--feedback）是给**开发者**提交 issue 用的，不是给最终用户读的。
// 它需要精确的版本/档位信息才能复现问题，所以「档位」在这里是**该出现的**——
// 把检查范围收窄到「用户可见报告」，而不是硬把反馈包的 debug 字段改傻。
test('反馈包：保留 debug 字段，但不出现内部机制编号', () => fixture(dir => {
  const fb = buildFeedback(scan('plain-fixture 任务', { cardsDir: dir, source: 'diagnostic' }));
  const codesOnly = ['M1','M2','M3','M13','L0','L1','L4','DoD','pass^k','RPN','元坑⑧'];
  assert.deepEqual(codesOnly.filter(w => fb.includes(w)), [], '反馈包不得出现内部机制编号');
  assert.ok(fb.includes('卡库把握程度'));
  assert.ok(fb.includes('本任务状态'));
  assert.ok(fb.includes('档位'), '反馈包需要档位字段才能复现问题，这是 debug 信息不是黑话');
}));

test('空命中与卡库故障也不出现内部术语', () => fixture(dir => {
  const empty = buildReport(scan('zzzz-完全无关', { cardsDir: dir, source: 'diagnostic' }));
  assert.deepEqual(findJargon(empty), []);
  const broken = buildReport(scan('plain-fixture 任务', { cardsDir: path.join(dir, 'nope'), source: 'diagnostic' }));
  // 路径来自临时目录随机后缀，可能恰好包含 M2 一类的编号。
  assert.deepEqual(findJargon(broken.replaceAll(dir, '<临时目录>')), []);
  assert.ok(broken.includes('卡库读取出问题'));
}));

// ---------- 诚实边界不能为去术语而牺牲 ----------
test('去黑话不牺牲诚实：✅ 区不是「已查证」、不承诺安全', () => fixture(dir => {
  const out = buildReport(scan('plain-fixture 任务', { cardsDir: dir, source: 'diagnostic' }));
  assert.match(out, /我还没检查你的环境/);
  assert.match(out, /可能相关的线索/);
  assert.doesNotMatch(out, /✅ 已查证/);
  assert.equal(out.includes('已验证通过'), false);
  assert.equal(out.includes('可以放行'), false);
}));
