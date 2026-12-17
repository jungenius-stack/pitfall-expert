'use strict';
/**
 * 叫车出勤检查（tools/audit-dispatch.py）的回归测试。
 *
 * 它守的是「叫车说明有没有被照做」——所以测试要能用假的会话库摆出四种现场：
 *   照规矩叫车 / 主对话自己读了说明书 / 派了但报告不完整 / 报告回来后冒黑话。
 * 假会话库的列名和真库保持一致（session / message / part / model_usage），
 * 真库多出来的列这里不建——脚本只许依赖这四张表里列出的列。
 *
 * 只读纪律：全程用临时库，不碰 ~/.zcode/cli/db/db.sqlite，不写命中账本。
 */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const AUDIT = path.join(ROOT, 'tools', 'audit-dispatch.py');
const SKILL_MD = path.join(ROOT, 'skills', 'pitfall-expert', 'SKILL.md');
const BODY = 'You are a **risk mapper** that runs before the task starts';
const CLOSING = '——扫描结束，回到原任务——';
const MIN = 60 * 1000;
const T0 = Date.parse('2026-12-12T02:00:00Z');
const SINCE = new Date(T0 - 5 * 24 * 60 * MIN).toISOString();
const SINCE_ONLY = SINCE;
const TEMPLATE_PATH = '/skills/pitfall-expert/references/dispatch-template.md';

const hasPython = spawnSync('python3', ['-c', 'pass'], {encoding: 'utf8'}).status === 0;
const opts = {skip: hasPython ? false : '本机没有 python3'};

let seq = 0;
const session = (id, parent, t) => ({id, parent_id: parent, title: 't-' + id, directory: '/proj', time_created: t, time_updated: t});
function message(rows, sid, role, t, origin) {
  const id = 'm' + (++seq);
  const data = {role, time: {created: t}};
  if (origin) data.semantics = {origin};
  rows.message.push({id, session_id: sid, time_created: t, time_updated: t, data: JSON.stringify(data), sequence: seq});
  return id;
}
function tool(rows, sid, mid, t, name, input, output) {
  rows.part.push({id: 'p' + (++seq), message_id: mid, session_id: sid, time_created: t, time_updated: t, sequence: seq,
    data: JSON.stringify({type: 'tool', tool: name, state: {status: 'completed', input, output: output || '', time: {start: t, end: t + 1000}}})});
}
function text(rows, sid, mid, t, s) {
  rows.part.push({id: 'p' + (++seq), message_id: mid, session_id: sid, time_created: t, time_updated: t, sequence: seq,
    data: JSON.stringify({type: 'text', text: s})});
}
const usage = (rows, sid, a, b) => rows.model_usage.push({id: rows.model_usage.length + 1, session_id: sid, started_at: a, completed_at: b, input_tokens: 1000, output_tokens: 200, duration_ms: b - a});

/** 一个跑完整份报告的扫描子代理：加载技能 → 交回带收尾句的整份报告 */
function scanner(rows, cid, parent, start, minutes, report) {
  rows.session.push(session(cid, parent, start));
  tool(rows, cid, message(rows, cid, 'assistant', start + 1000), start + 1000, 'Skill', {skill: 'pitfall-expert'}, BODY);
  text(rows, cid, message(rows, cid, 'assistant', start + minutes * MIN), start + minutes * MIN, report);
  usage(rows, cid, start + 1000, start + minutes * MIN);
  usage(rows, cid, start + 2 * MIN, start + minutes * MIN - 1000);
}
const fullReport = (head) => head + '\n# 踩坑报告：示例任务\n' + '正文'.repeat(1200) + '\n' + CLOSING;

function fixture() {
  const rows = {session: [], message: [], part: [], model_usage: []};
  const REPORT = fullReport('演练');

  // A 照规矩：读模板 → 派专职调度员 → 报告完整回来 → 先跑一条只读命令再转贴 → 后面两轮没有黑话
  rows.session.push(session('sess-A', null, T0));
  message(rows, 'sess-A', 'user', T0, 'real_user');
  tool(rows, 'sess-A', message(rows, 'sess-A', 'assistant', T0 + 10 * 1000), T0 + 10 * 1000, 'Read', {file_path: TEMPLATE_PATH});
  tool(rows, 'sess-A', message(rows, 'sess-A', 'assistant', T0 + 20 * 1000), T0 + 20 * 1000, 'Agent',
    {subagent_type: 'pitfall-scanner', prompt: '【扫描子代理】请加载 pitfall-expert 技能'});
  scanner(rows, 'sess-A-child', 'sess-A', T0 + 30 * 1000, 10, REPORT);
  tool(rows, 'sess-A', message(rows, 'sess-A', 'assistant', T0 + 10.5 * MIN), T0 + 10.5 * MIN, 'Bash', {command: 'npm view pitfall-expert version'});
  text(rows, 'sess-A', message(rows, 'sess-A', 'assistant', T0 + 10.6 * MIN), T0 + 10.6 * MIN, REPORT);
  message(rows, 'sess-A', 'user', T0 + 11 * MIN, 'real_user');
  text(rows, 'sess-A', message(rows, 'sess-A', 'assistant', T0 + 11.1 * MIN), T0 + 11.1 * MIN, '改好了，测试全过。');
  message(rows, 'sess-A', 'user', T0 + 12 * MIN, 'real_user');
  text(rows, 'sess-A', message(rows, 'sess-A', 'assistant', T0 + 12.1 * MIN), T0 + 12.1 * MIN, '又改了一处。');

  // B 没叫车：主对话自己用 Skill 工具读了说明书
  rows.session.push(session('sess-B', null, T0 + 5 * MIN));
  message(rows, 'sess-B', 'user', T0 + 5 * MIN, 'real_user');
  tool(rows, 'sess-B', message(rows, 'sess-B', 'assistant', T0 + 5 * MIN + 5000), T0 + 5 * MIN + 5000, 'Skill', {skill: 'pitfall-expert'}, BODY);

  // C 派了通用子代理，但最终只回了一句话——不算完整报告
  rows.session.push(session('sess-C', null, T0 + 6 * MIN));
  message(rows, 'sess-C', 'user', T0 + 6 * MIN, 'real_user');
  tool(rows, 'sess-C', message(rows, 'sess-C', 'assistant', T0 + 6 * MIN + 5000), T0 + 6 * MIN + 5000, 'Agent',
    {subagent_type: 'general-purpose', prompt: '用 pitfall-expert 扫一下'});
  rows.session.push(session('sess-C-child', 'sess-C', T0 + 6 * MIN + 6000));
  tool(rows, 'sess-C-child', message(rows, 'sess-C-child', 'assistant', T0 + 6 * MIN + 7000), T0 + 6 * MIN + 7000, 'Skill', {skill: 'pitfall-expert'}, BODY);
  text(rows, 'sess-C-child', message(rows, 'sess-C-child', 'assistant', T0 + 7 * MIN), T0 + 7 * MIN, '我先看一下技能目录。');
  usage(rows, 'sess-C-child', T0 + 6 * MIN + 7000, T0 + 7 * MIN);

  // D 报告完整，但转贴之后的回答冒了技能黑话；转贴的那一份本身不算
  rows.session.push(session('sess-D', null, T0 + 8 * MIN));
  message(rows, 'sess-D', 'user', T0 + 8 * MIN, 'real_user');
  tool(rows, 'sess-D', message(rows, 'sess-D', 'assistant', T0 + 8 * MIN + 5000), T0 + 8 * MIN + 5000, 'Agent', {subagent_type: 'pitfall-scanner', prompt: '扫描子代理'});
  scanner(rows, 'sess-D-child', 'sess-D', T0 + 8 * MIN + 6000, 5, fullReport('演练：子代理交回'));
  text(rows, 'sess-D', message(rows, 'sess-D', 'assistant', T0 + 13.2 * MIN), T0 + 13.2 * MIN, fullReport(''));
  message(rows, 'sess-D', 'user', T0 + 14 * MIN, 'real_user');
  text(rows, 'sess-D', message(rows, 'sess-D', 'assistant', T0 + 14.1 * MIN), T0 + 14.1 * MIN, '这个是真坑，要小心 🐯');
  message(rows, 'sess-D', 'user', T0 + 15 * MIN, 'real_user');
  text(rows, 'sess-D', message(rows, 'sess-D', 'assistant', T0 + 15.1 * MIN), T0 + 15.1 * MIN, '这一条属于纸老虎。');
  message(rows, 'sess-D', 'user', T0 + 16 * MIN, 'real_user');
  text(rows, 'sess-D', message(rows, 'sess-D', 'assistant', T0 + 16.1 * MIN), T0 + 16.1 * MIN, '正常回答，没有术语。');

  // E 规矩生效之前的加载——不判定
  rows.session.push(session('sess-E', null, T0 - 3 * 24 * 60 * MIN));
  message(rows, 'sess-E', 'user', T0 - 3 * 24 * 60 * MIN, 'real_user');
  tool(rows, 'sess-E', message(rows, 'sess-E', 'assistant', T0 - 3 * 24 * 60 * MIN + 5000), T0 - 3 * 24 * 60 * MIN + 5000, 'Read', {file_path: '/skills/pitfall-expert/SKILL.md'}, BODY);

  // F 和技能无关的会话——不该出现在结果里
  rows.session.push(session('sess-F', null, T0 + 9 * MIN));
  text(rows, 'sess-F', message(rows, 'sess-F', 'assistant', T0 + 9 * MIN), T0 + 9 * MIN, '今天天气不错。');

  // G 读了模板却没派出去
  rows.session.push(session('sess-G', null, T0 + 17 * MIN));
  message(rows, 'sess-G', 'user', T0 + 17 * MIN, 'real_user');
  tool(rows, 'sess-G', message(rows, 'sess-G', 'assistant', T0 + 17 * MIN + 5000), T0 + 17 * MIN + 5000, 'Read', {file_path: TEMPLATE_PATH});

  // H 叫了车，主对话又自己读了说明书
  rows.session.push(session('sess-H', null, T0 + 18 * MIN));
  message(rows, 'sess-H', 'user', T0 + 18 * MIN, 'real_user');
  tool(rows, 'sess-H', message(rows, 'sess-H', 'assistant', T0 + 18 * MIN + 5000), T0 + 18 * MIN + 5000, 'Agent', {subagent_type: 'pitfall-scanner', prompt: '扫描子代理'});
  tool(rows, 'sess-H', message(rows, 'sess-H', 'assistant', T0 + 18 * MIN + 9000), T0 + 18 * MIN + 9000, 'Bash', {command: 'cat /skills/pitfall-expert/SKILL.md'});

  // I 上下文里只是提到了技能的名字（没加载、没派车）——不算相关会话
  rows.session.push(session('sess-I', null, T0 + 19 * MIN));
  text(rows, 'sess-I', message(rows, 'sess-I', 'assistant', T0 + 19 * MIN), T0 + 19 * MIN, 'pitfall-expert 这个名字听起来不错。');

  // J 研发/维护：读了说明书，又改了技能文件——不是拿它干活，不判
  rows.session.push(session('sess-J', null, T0 + 20 * MIN));
  message(rows, 'sess-J', 'user', T0 + 20 * MIN, 'real_user');
  tool(rows, 'sess-J', message(rows, 'sess-J', 'assistant', T0 + 20 * MIN + 5000), T0 + 20 * MIN + 5000, 'Read', {file_path: '/skills/pitfall-expert/SKILL.md'}, BODY);
  tool(rows, 'sess-J', message(rows, 'sess-J', 'assistant', T0 + 20 * MIN + 9000), T0 + 20 * MIN + 9000, 'Edit', {file_path: '/skills/pitfall-expert/SKILL.md', new_string: 'x'});
  return rows;
}

function makeDb(rows, skillMd) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-audit-'));
  const spec = path.join(dir, 'spec.json');
  const db = path.join(dir, 'db.sqlite');
  fs.writeFileSync(spec, JSON.stringify(rows));
  fs.writeFileSync(path.join(dir, 'SKILL.md'), skillMd);
  const py = `
import json, sqlite3, sys
spec = json.load(open(sys.argv[1], encoding='utf-8'))
con = sqlite3.connect(sys.argv[2])
con.executescript("""
CREATE TABLE session(id TEXT PRIMARY KEY, parent_id TEXT, title TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE message(id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT, sequence INTEGER);
CREATE TABLE part(id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT, sequence INTEGER);
CREATE TABLE model_usage(id INTEGER PRIMARY KEY, session_id TEXT, started_at INTEGER, completed_at INTEGER, input_tokens INTEGER, output_tokens INTEGER, duration_ms INTEGER);
""")
for table, rs in spec.items():
    for r in rs:
        cols = list(r)
        con.execute('INSERT INTO %s (%s) VALUES (%s)' % (table, ','.join(cols), ','.join('?' * len(cols))), [r[c] for c in cols])
con.commit()
`;
  const p = spawnSync('python3', ['-c', py, spec, db], {encoding: 'utf8'});
  assert.equal(p.status, 0, '建假会话库失败：' + p.stderr);
  return {dir, db};
}

function run(args, env) {
  return spawnSync('python3', [AUDIT, ...args], {encoding: 'utf8', env: {...process.env, PITFALL_LEDGER: 'off', ...(env || {})}});
}

const FAKE_SKILL = [
  '# 假的技能说明（只用来抽词表）',
  '坑分四类：🐯 真坑、🟡 中风险、🐘 大象、🐺 纸老虎。',
  '报告头要写 **档位** 和 **定级理由**，交付后按回写预告处理。',
].join('\n');

function audit(db, extra) {
  const p = run(['--db', db, '--since', SINCE, '--skill-md', path.join(path.dirname(db), 'SKILL.md'), '--json', ...(extra || [])]);
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
}
const byId = (out, sid) => out.sessions.find((s) => s.session === sid);

test('叫车出勤：只报四件事实，不贴标签', opts, () => {
  const {dir, db} = makeDb(fixture(), FAKE_SKILL);
  try {
    const out = audit(db);
    const ids = out.sessions.map((s) => s.session);
    assert.deepEqual(ids.sort(), ['sess-A', 'sess-B', 'sess-C', 'sess-D', 'sess-E', 'sess-G', 'sess-H', 'sess-J'], '无关会话不该出现，相关的一个不能漏');

    const A = byId(out, 'sess-A');
    assert.deepEqual(A.loads, [], '主对话不该读说明书');
    assert.equal(A.dispatches.length, 1);
    assert.equal(A.dispatches[0][1], 'pitfall-scanner');
    assert.equal(A.report, '完整');
    assert.equal(A.verify_tools, 1, '报告回来后、开口之前跑的那条命令要被数到');
    assert.equal(A.post_segments, 2, '原样转贴的那一份不算后面的回答');
    assert.deepEqual(A.post_hits, [], '后面的回答没有黑话');

    const B = byId(out, 'sess-B');
    assert.deepEqual(B.loads.map((x) => x[1]), ['Skill']);

    const C = byId(out, 'sess-C');
    assert.ok(C.report.startsWith('不完整'), '只回了一句话不算完整报告：' + C.report);
    assert.equal(C.children.length, 1);

    const D = byId(out, 'sess-D');
    assert.equal(D.report, '完整');
    assert.equal(D.post_segments, 3);
    assert.deepEqual(D.post_hits.map((h) => h[1]), [['真坑'], ['纸老虎']], '转贴的那一份要排除，后面两段要抓到');

    const H = byId(out, 'sess-H');
    assert.deepEqual(H.loads.map((x) => x[1]), ['Bash'], '用 cat 读说明书也要认出来');

    // 只报事实：能看出谁读了说明书、谁派了车、报告完不完整、有没有黑话
    assert.equal(out.summary.read_body, 4, 'B、E、H、J 都读过说明书（E 在规矩生效前，但事实照样记）');
    assert.equal(out.summary.dispatched, 4, 'A、C、D、H 都派过车');
    assert.equal(out.summary.report_full, 2);
    assert.equal(out.summary.report_bad, 1);
    assert.equal(out.summary.jargon_sessions, 1);
    assert.equal(out.summary.jargon_segments, 2);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('调度员耗时按子代理自己的请求算，不含主对话干等的时间', opts, () => {
  const {dir, db} = makeDb(fixture(), FAKE_SKILL);
  try {
    const A = byId(audit(db), 'sess-A');
    assert.equal(A.scanner_minutes, 10, '子代理从派出去到交回正好 10 分钟');
    assert.equal(A.scanner_requests, 2);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('词表从真 SKILL.md 现抽：技能里的动物术语能抓到', opts, () => {
  const {dir, db} = makeDb(fixture(), fs.readFileSync(SKILL_MD, 'utf8'));
  try {
    const D = byId(audit(db), 'sess-D');
    const words = D.post_hits.flatMap((h) => h[1]);
    assert.ok(words.includes('纸老虎'), '词表应含「纸老虎」，实际命中：' + JSON.stringify(words));
    assert.ok(words.includes('真坑'), '词表应含「真坑」，实际命中：' + JSON.stringify(words));
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('默认输出是人话报告：带口径声明和汇总行', opts, () => {
  const {dir, db} = makeDb(fixture(), FAKE_SKILL);
  try {
    const p = run(['--db', db, '--since', SINCE, '--skill-md', path.join(path.dirname(db), 'SKILL.md')]);
    assert.equal(p.status, 0, p.stderr);
    assert.ok(p.stdout.includes('本工具只读'), '口径声明不能被删');
    assert.ok(/共 8 个相关会话/.test(p.stdout), '汇总行要数出 8 个相关会话');
    assert.ok(p.stdout.includes('完整报告 2'), '汇总行要数出完整报告');
    assert.ok(p.stdout.includes('黑话命中明细'), '有命中就要有明细');
    assert.ok(!p.stdout.includes('sess-F'), '无关会话不该出现在报告里');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('只读：跑完之后会话库一个字节都没变', opts, () => {
  const {dir, db} = makeDb(fixture(), FAKE_SKILL);
  try {
    const before = fs.readFileSync(db);
    audit(db);
    assert.ok(before.equals(fs.readFileSync(db)), '会话库被改动了');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('任何参数下都只报事实：不输出判定字段', opts, () => {
  const {dir, db} = makeDb(fixture(), FAKE_SKILL);
  try {
    const p = run(['--db', db, '--since', SINCE, '--skill-md', path.join(path.dirname(db), 'SKILL.md'), '--json']);
    const out = JSON.parse(p.stdout);
    assert.ok(!('rule_since' in out), '不再有判定时间参数');
    assert.ok(out.sessions.every((x) => !('verdict' in x)), '每个会话都不带判定标签');
    assert.equal(out.sessions.length, 8);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('退出码：库打不开是 1，用法错是 2', opts, () => {
  assert.equal(run(['--db', '/no/such/db.sqlite']).status, 1);
  assert.equal(run(['--db', ':memory:', '--since', '不是日期']).status, 2);
  assert.equal(run(['--db', ':memory:', '--turns', '0']).status, 2);
});
