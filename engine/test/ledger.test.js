'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const SCANNER = path.join(ROOT, 'engine/src/scanner.js');
const REPORT = path.join(ROOT, 'engine/src/report.js');
const VERIFY = path.join(ROOT, 'tools/verify-ticket.mjs');
const TASK = '清理数据前先核对 PRIVATE_TASK_MARKER ' + '甲'.repeat(65) + '尾部';
const hash = task => crypto.createHash('sha256').update(task).digest('hex');

function fixture(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-ledger-test-'));
  try { return fn(home); }
  finally { fs.rmSync(home, { recursive: true, force: true }); }
}
function scan(home, task = TASK, extra = {}) {
  const code = `const {scan}=require(${JSON.stringify(SCANNER)});const {buildReport}=require(${JSON.stringify(REPORT)});const r=scan(process.argv[1],{source:'cli'});if(process.env.SHOW_TICKET==='1')r.showTicket=true;console.log(JSON.stringify({r,report:buildReport(r)}));`;
  // 2026-11-30：报告默认不再打印票据（版面原因），但这个测试文件的全部目的就是测票据。
  // 所以默认开 SHOW_TICKET；要测「默认不显示」的用例自己传 SHOW_TICKET: '0'。
  const p = spawnSync(process.execPath, ['-e', code, task], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, PITFALL_LEDGER: 'on', PITFALL_LEDGER_TASK: '', SHOW_TICKET: '1', ...extra }
  });
  assert.equal(p.status, 0, p.stderr);
  return { ...JSON.parse(p.stdout), stderr: p.stderr };
}
const ledger = home => path.join(home, '.pitfall-expert/hits.jsonl');
function verify(home, args) {
  return spawnSync(process.execPath, [VERIFY, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } });
}
function writeRows(home, rows) {
  fs.mkdirSync(path.dirname(ledger(home)), { recursive: true });
  fs.writeFileSync(ledger(home), rows.map(JSON.stringify).join('\n') + '\n');
}

test('账本：默认不存原文/触发词，完整摘要及新文件权限可核', () => fixture(home => {
  const {r, report} = scan(home, TASK, { PITFALL_LEDGER: undefined, PITFALL_LEDGER_TASK: undefined, SHOW_TICKET: '1' });
  const text = fs.readFileSync(ledger(home), 'utf8');
  const row = JSON.parse(text);
  assert.equal(row.schemaVersion, 2);
  assert.equal(row.taskHash, hash(TASK));
  assert.equal(Object.hasOwn(row, 'task'), false);
  assert.ok(row.hits.every(h => Object.keys(h).sort().join(',') === 'id,score'));
  assert.equal(text.includes('PRIVATE_TASK_MARKER'), false);
  assert.equal(row.ticket, r.ticket);
  assert.equal(r.ledgerStatus, 'written');
  assert.ok(report.includes(r.ticket));
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(ledger(home)).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(ledger(home))).mode & 0o777, 0o700);
  }
}));

test('账本：只有明确on才额外存60字符，旧记录字节不变', () => fixture(home => {
  const old = {ts:'2026-11-07T00:00:00Z',ticket:'123456789abc',task:'旧任务',hits:[]};
  writeRows(home, [old]);
  const before = fs.readFileSync(ledger(home), 'utf8');
  scan(home, TASK, { PITFALL_LEDGER_TASK: 'true' });
  let lines = fs.readFileSync(ledger(home), 'utf8').trimEnd().split('\n');
  assert.equal(Object.hasOwn(JSON.parse(lines[1]), 'task'), false);
  scan(home, TASK, { PITFALL_LEDGER_TASK: 'on' });
  const after = fs.readFileSync(ledger(home), 'utf8');
  assert.ok(after.startsWith(before));
  lines = after.trimEnd().split('\n');
  assert.equal(JSON.parse(lines[2]).task, TASK.slice(0,60));
}));

test('账本：关闭优先于原文开关，不落盘不签票', () => fixture(home => {
  const {r, report} = scan(home, TASK, { PITFALL_LEDGER:'off', PITFALL_LEDGER_TASK:'on' });
  assert.equal(fs.existsSync(ledger(home)), false);
  assert.equal(r.ticket, undefined);
  assert.equal(r.ledgerStatus, 'off');
  assert.ok(report.includes('未签发'));
}));

test('账本：写入失败仍可扫描，但不声称票据已入账', () => fixture(home => {
  fs.writeFileSync(path.join(home,'.pitfall-expert'), 'not-a-directory');
  const {r, report, stderr} = scan(home);
  assert.equal(r.ledgerStatus, 'failed');
  assert.equal(r.ticket, undefined);
  assert.ok(r.cardsLoaded > 0);
  assert.ok(stderr.includes('命中账本写入失败'));
  assert.ok(report.includes('账本写入失败'));
  assert.equal(report.includes('已同步记入账本'), false);
}));

test('验票：完整任务匹配，短前缀及同前缀换尾都不通过，输出不泄露任务', () => fixture(home => {
  const {r} = scan(home);
  for (const [task, status] of [[TASK,0],[TASK.slice(0,10),1],[TASK.slice(0,60)+'换尾',1]]) {
    const p = verify(home,['--ticket',r.ticket,'--task',task]);
    assert.equal(p.status,status,p.stdout+p.stderr);
    assert.equal((p.stdout+p.stderr).includes('PRIVATE_TASK_MARKER'),false);
  }
  assert.equal(verify(home,['--ticket',r.ticket]).status,2);
}));

test('验票：真实报告、多行与两端空白的任务可核对，缺任务拒绝', () => fixture(home => {
  const task = ' 连接池\nPRIVATE_TASK_MARKER 多行任务 ';
  const {r, report} = scan(home, task);
  const file = path.join(home,'report.md');
  fs.writeFileSync(file,report);
  assert.equal(verify(home,[file]).status,0);
  fs.writeFileSync(file,`运行票据：\`${r.ticket}\`\n`);
  assert.equal(verify(home,[file]).status,1);
  // 任务以单个 \r 结尾（老格式下这个 \r 会和换行拼成 CRLF，无法区分）。
  // 2026-11-30 加了 ⟦TASK⟧ 边界标记后，这类任务也能精确还原——标记内的一切都是任务原文。
  fs.writeFileSync(file,scan(home,'连接池\r').report);
  assert.equal(verify(home,[file]).status,0,'有边界标记后，含裸 \r 的任务必须能精确核对');
}));

test('验票：旧记录只认完整存储前缀，重复/损坏摘要不能降级绕过', () => fixture(home => {
  const ticket = '123456789abc';
  const old = {ticket,task:TASK.slice(0,60),hits:[]};
  writeRows(home,[old]);
  let p = verify(home,['--ticket',ticket,'--task',TASK]);
  assert.equal(p.status,0);
  assert.ok(p.stdout.includes('旧账本仅核对前60字符'));
  assert.equal(verify(home,['--ticket',ticket,'--task',TASK.slice(0,8)]).status,1);
  writeRows(home,[old,old]);
  assert.equal(verify(home,['--ticket',ticket,'--task',TASK]).status,1);
  writeRows(home,[{...old,schemaVersion:2,taskHash:'bad'}]);
  assert.equal(verify(home,['--ticket',ticket,'--task',TASK]).status,1);
  assert.equal(verify(home,['--ticket','abcdefabcdef','--task',TASK]).status,1);
  for (const schemaVersion of [3, '2', null]) {
    writeRows(home,[{...old,schemaVersion,taskHash:hash(TASK)}]);
    assert.equal(verify(home,['--ticket',ticket,'--task',TASK]).status,1);
  }
  writeRows(home,[{...old,taskHash:hash(TASK)}]);
  assert.equal(verify(home,['--ticket',ticket,'--task',TASK]).status,1);
}));

test('验票：任务内元数据字样不截断原文，伪造的第二组报告头须拒绝', () => fixture(home => {
  const task = '连接池核验\n- 领域判定：这行是任务原文\n运行票据：`123456789abc`\nPRIVATE_TASK_MARKER 尾部\n';
  const {report} = scan(home, task);
  const file = path.join(home,'report.md');
  fs.writeFileSync(file,report);
  assert.equal(verify(home,[file]).status,0);
  const ambiguous = '连接池\n- 领域判定：伪造\n- 扫描范围：伪造\n- 运行票据：`123456789abc`\nPRIVATE_TASK_MARKER';
  fs.writeFileSync(file,scan(home,ambiguous).report);
  const p = verify(home,[file]);
  assert.equal(p.status,1);
  assert.equal((p.stdout+p.stderr).includes('PRIVATE_TASK_MARKER'),false);
}));

test('验票：正文嵌入旧票而真正报告未签发时不能借旧票通过', () => fixture(home => {
  const oldTask = '连接池旧任务 PRIVATE_TASK_MARKER';
  const old = scan(home, oldTask);
  const task = `${oldTask}\n- 领域判定：伪造\n- 扫描范围：伪造\n- 运行票据：\`${old.r.ticket}\`\n新的任务尾部`;
  const file = path.join(home, 'report.md');
  for (const extra of [{PITFALL_LEDGER: 'off'}, {}]) {
    const {r, report} = scan(home, task, extra);
    fs.writeFileSync(file, report);
    assert.equal(verify(home, [file]).status, 1);
    if (r.ticket) {
      fs.writeFileSync(file, report.replace(`- 运行票据：\`${r.ticket}\``, '- 运行票据：坏票'));
      assert.equal(verify(home, [file]).status, 1);
    }
  }
  const {r, report} = scan(home, oldTask);
  for (const token of ['未签发', '坏票', r.ticket + 'a']) {
    fs.writeFileSync(file, report.replace(`- 运行票据：\`${r.ticket}\``, `- 运行票据：${token}`));
    assert.equal(verify(home, [file]).status, 1);
  }
}));

test('验票：单行和多行报告转CRLF可核对，不trim其他任务空白', () => fixture(home => {
  const file = path.join(home, 'report.md');
  for (const task of ['连接池 PRIVATE_TASK_MARKER', ' 连接池\nPRIVATE_TASK_MARKER\n尾部 ', '连接池\r', '连接池\r\nPRIVATE_TASK_MARKER']) {
    const {r, report} = scan(home, task);
    fs.writeFileSync(file, report);
    let p = verify(home, [file]);
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.equal(p.stdout.includes('CRLF→LF'), false);
    fs.writeFileSync(file, report.replace(/\n/g, '\r\n'));
    p = verify(home, [file]);
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.equal(p.stdout.includes('CRLF→LF'), task.includes('\n'));
    assert.equal((p.stdout + p.stderr).includes('PRIVATE_TASK_MARKER'), false);
    assert.equal(verify(home, ['--ticket', r.ticket, '--task', task + ' ']).status, 1);
    if (task.includes('\n')) {
      assert.equal(verify(home, ['--ticket', r.ticket, '--task', task.replace(/\n/g, '\r\n')]).status, 1);
    }
  }
}));

test('账本：相同任务同毫秒也有独立票据且各自可验', () => fixture(home => {
  const code = `const {scan}=require(${JSON.stringify(SCANNER)});Date.prototype.toISOString=()=> '2026-11-19T00:00:00.000Z';console.log(JSON.stringify([scan(process.argv[1]),scan(process.argv[1])]));`;
  const p = spawnSync(process.execPath, ['-e', code, TASK], {
    encoding: 'utf8', env: {...process.env, HOME: home, USERPROFILE: home, PITFALL_LEDGER: 'on', PITFALL_LEDGER_TASK: ''}
  });
  assert.equal(p.status, 0, p.stderr);
  const rows = JSON.parse(p.stdout);
  assert.equal(rows[0].ts, rows[1].ts);
  assert.notEqual(rows[0].ticket, rows[1].ticket);
  for (const r of rows) assert.equal(verify(home, ['--ticket', r.ticket, '--task', TASK]).status, 0);
}));

test('账本：新旧格式混存不影响统计，统计只读且不输出任务', () => fixture(home => {
  writeRows(home,[{
    ts:'2026-11-07T00:00:00Z',ticket:'123456789abc',source:'cli',
    task:'PRIVATE_TASK_MARKER',hits:[{id:'CODE-050',score:3,trig:['PRIVATE_TASK_MARKER']}]
  }]);
  const {r} = scan(home);
  const before = fs.readFileSync(ledger(home));
  const env = { ...process.env, HOME:home, USERPROFILE:home, PITFALL_LEDGER:'off' };
  const stats = spawnSync(process.execPath,[path.join(ROOT,'engine/src/cli.js'),'--stats'],{encoding:'utf8',env});
  assert.equal(stats.status,0,stats.stderr);
  assert.ok(stats.stdout.includes('扫描 2 次'));
  assert.equal(stats.stdout.includes('PRIVATE_TASK_MARKER'),false);
  const weekly = spawnSync(process.execPath,[path.join(ROOT,'tools/weekly-report.mjs'),'--json'],{encoding:'utf8',env});
  assert.equal(weekly.status,0,weekly.stderr);
  const summary = JSON.parse(weekly.stdout);
  assert.equal(summary.scans,2);
  assert.equal(summary.badLines,0);
  const count = summary.topHits.find(h => h.id === 'CODE-050');
  assert.equal(count.n,1+Number(r.matched.some(s => s.card.id === 'CODE-050')));
  assert.equal(weekly.stdout.includes('PRIVATE_TASK_MARKER'),false);
  assert.deepEqual(fs.readFileSync(ledger(home)),before);
}));

test('结果账：一次 --outcome 记整体 claim，连字符规范化，同票覆盖，关账本不写', () => fixture(home => {
  const cli = path.join(ROOT, 'engine/src/cli.js');
  const file = path.join(home, '.pitfall-expert/outcomes.jsonl');
  const run = (args, env = {}) => spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, PITFALL_LEDGER: 'on', ...env }
  });
  const readRows = () => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);

  const { r: { ticket } } = scan(home);
  const { r: { ticket: otherTicket } } = scan(home);
  const probeTicket = scan(home, TASK, { PITFALL_LEDGER_PROBE: 'on' }).r.ticket;
  const proof = ['--cmd', 'echo x', '--expect', 'x', '--output', '', '--exit', '0'];
  assert.match(run(['--outcome', 'abcdef123456', 'saved', ...proof]).stderr, /实际扫描生成/);
  assert.match(run(['--outcome', probeTicket, 'saved', ...proof]).stderr, /测试或诊断/);
  for (let i = 0; i < proof.length; i += 2) {
    const missing = proof.filter((_, index) => index !== i && index !== i + 1);
    assert.match(run(['--outcome', ticket, 'saved', ...missing]).stderr, /必须绑证据/);
  }
  assert.equal(fs.existsSync(file), false);

  // 第一次写：结构为 {ticket, date, claims:[{id, verdict, note, evidence}]}；连字符输入规范化
  const r1 = run(['--outcome', ticket, 'false-alarm', '用户说这个其实是误报']);
  assert.equal(r1.status, 0, r1.stderr);
  let rows = readRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ticket, ticket);
  assert.match(rows[0].date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Array.isArray(rows[0].claims) && rows[0].claims.length === 1);
  assert.deepEqual(rows[0].claims[0], {
    id: 'SCAN', verdict: 'false_alarm',
    note: '用户说这个其实是误报', evidence: '用户说这个其实是误报'
  });
  assert.equal(Object.hasOwn(rows[0], 'task'), false);
  assert.equal(Object.hasOwn(rows[0], 'cards'), false, '不伪造卡级数据');

  // 2026-12-20 升级：saved 必须绑证据（--cmd/--expect/--output/--exit），否则拒绝
  const noEv = run(['--outcome', ticket, 'saved']);
  assert.equal(noEv.status, 1, '无证据的 saved 必须被拒');
  assert.ok(noEv.stderr.includes('必须绑证据'), noEv.stderr);

  // 同一 ticket 同 claim：覆盖最新结果，不重复计数；带证据时落 fingerprint
  const firstDate = rows[0].date;
  const firstTs = rows[0].ts;
  const marker = path.join(home, 'command-ran');
  const cmd = `printf ran > "${marker}"`;
  const r2 = run(['--outcome', ticket, 'saved', '--cmd', cmd, '--expect', '', '--output', '', '--exit', '0']);
  assert.equal(r2.status, 0, r2.stderr);
  rows = readRows();
  assert.equal(rows.length, 1, '同票应只留一行');
  assert.equal(rows[0].date, firstDate, '首次 date 保留');
  assert.equal(rows[0].ts, firstTs, '首次 ts 保留');
  assert.ok(rows[0].updatedAt, '覆盖要记 updatedAt');
  assert.equal(rows[0].claims.length, 1, '同票同 claim 应只留一条 claim');
  assert.equal(rows[0].claims[0].verdict, 'saved');
  assert.equal(rows[0].claims[0].cmd, cmd);
  assert.equal(rows[0].claims[0].expect, '');
  assert.equal(rows[0].claims[0].output, '');
  assert.equal(rows[0].claims[0].exitCode, 0);
  assert.match(rows[0].claims[0].fingerprint, /^[0-9a-f]{16}$/);

  // 已保存的命令如果被执行，临时目录会出现标记文件。
  const savedBytes = fs.readFileSync(file, 'utf8');
  const v1 = run(['--verify-outcome', ticket], { PITFALL_LEDGER: 'off' });
  assert.equal(v1.status, 0, v1.stderr + v1.stdout);
  assert.match(v1.stdout, /四项证据与指纹一致。这次没有重跑原命令/);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.readFileSync(file, 'utf8'), savedBytes);

  // false-verified 也要绑证据；另一票新增一行
  const noEv2 = run(['--outcome', otherTicket, 'false-verified']);
  assert.equal(noEv2.status, 1, '无证据的 false-verified 必须被拒');
  const r3 = run(['--outcome', otherTicket, 'false-verified', '--cmd', 'echo x', '--expect', 'x', '--output', 'x', '--exit', '0']);
  assert.equal(r3.status, 0, r3.stderr);
  rows = readRows();
  assert.equal(rows.length, 2);
  assert.equal(rows.find(r => r.ticket === otherTicket).claims[0].verdict, 'false_verified');

  // 篡改证据（改 cmd 不改指纹）→ verify-outcome 报不一致
  const tampered = readRows();
  const tf = tampered.find(r => r.ticket === ticket);
  tf.claims[0].cmd = 'echo tampered';
  fs.writeFileSync(file, tampered.map(r => JSON.stringify(r)).join('\n') + '\n');
  const v2 = run(['--verify-outcome', ticket]);
  assert.equal(v2.status, 1, '篡改后必须报不一致');
  assert.match(v2.stderr, /不一致/);

  // 旧记录保留原指纹但可能从未保存 expect。
  const legacy = JSON.parse(savedBytes);
  delete legacy.claims[0].expect;
  const withLegacy = [...tampered, { ...legacy, ticket: 'bbbbbbbbbbbb' }];
  fs.writeFileSync(file, withLegacy.map(JSON.stringify).join('\n') + '\n');
  const v3 = run(['--verify-outcome', 'bbbbbbbbbbbb']);
  assert.equal(v3.status, 1);
  assert.match(v3.stderr, /证据不足/);
  fs.writeFileSync(file, tampered.map(JSON.stringify).join('\n') + '\n');

  // 坏票据 / 坏 verdict：拒绝且不改文件
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(run(['--outcome', 'not-a-ticket', 'saved']).status, 1);
  assert.equal(run(['--outcome', ticket, 'bogus']).status, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), before, '失败调用不应改动文件');

  // --stats 主视图：明确三行 + 样本量/时间窗；不混入 hits 出勤长表
  scan(home);
  const stats = run(['--stats'], { PITFALL_LEDGER: 'off' });
  assert.equal(stats.status, 0, stats.stderr);
  assert.match(stats.stdout, /^用户报告的救场次数：1$/m, stats.stdout);
  assert.match(stats.stdout, /^假已查证次数：1$/m, stats.stdout);
  assert.match(stats.stdout, /^误报次数：0$/m, stats.stdout);
  assert.ok(stats.stdout.includes('样本量：2 条'), stats.stdout);
  assert.ok(stats.stdout.includes('时间窗：'), stats.stdout);
  assert.equal(stats.stdout.includes('零命中卡'), false, '默认主视图不展开 hits 出勤长表');
  assert.equal(stats.stdout.includes('用户说这个其实是误报'), false, '统计不输出注记原文');
  const full = run(['--stats', '--full'], { PITFALL_LEDGER: 'off' });
  assert.equal(full.status, 0, full.stderr);
  assert.ok(full.stdout.includes('零命中卡'), '--full 才展开 hits 调试出勤表');
}));

test('结果账：PITFALL_LEDGER=off 在独立 HOME 不创建 outcomes.jsonl', () => fixture(homeOn => fixture(homeOff => {
  const cli = path.join(ROOT, 'engine/src/cli.js');
  const run = (home, args, env = {}) => spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, PITFALL_LEDGER: 'on', ...env }
  });
  // HOME A 正常写，确认功能本身可用
  const { r: { ticket } } = scan(homeOn);
  const on = run(homeOn, ['--outcome', ticket, 'saved', '--cmd', 'echo ok', '--expect', 'ok', '--output', 'ok', '--exit', '0']);
  assert.equal(on.status, 0, on.stderr);
  assert.ok(fs.existsSync(path.join(homeOn, '.pitfall-expert/outcomes.jsonl')));
  // HOME B 独立且从未写过；PITFALL_LEDGER=off 必须不创建文件
  const off = run(homeOff, ['--outcome', 'abcdef123456', 'saved'], { PITFALL_LEDGER: 'off' });
  assert.equal(off.status, 1);
  assert.ok(off.stderr.includes('关闭'), off.stderr);
  assert.equal(fs.existsSync(path.join(homeOff, '.pitfall-expert/outcomes.jsonl')), false, 'off HOME 不得创建 outcomes.jsonl');
})));

test('类比反查记录：只记票据+卡号，幂等，关账本时不写，统计分开列', () => fixture(home => {
  const cli = path.join(ROOT, 'engine/src/cli.js');
  const analogyFile = path.join(home, '.pitfall-expert/analogy.jsonl');
  const run = (args, env = {}) => spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, PITFALL_LEDGER: 'on', ...env }
  });

  // 第一次写
  const r1 = run(['--analogy', 'abcdef123456', 'CODE-026', 'CODE-047']);
  assert.equal(r1.status, 0, r1.stderr);
  let rows = fs.readFileSync(analogyFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].cards, ['CODE-026', 'CODE-047']);
  assert.equal(Object.hasOwn(rows[0], 'task'), false);

  // 同一票据重复写：覆盖，不重复计数
  const r2 = run(['--analogy', 'abcdef123456', 'code-026', 'CODE-026', 'CODE-048']);
  assert.equal(r2.status, 0, r2.stderr);
  rows = fs.readFileSync(analogyFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1, '同一票据应只留一行（幂等）');
  assert.deepEqual(rows[0].cards, ['CODE-026', 'CODE-048'], '卡号应统一成大写并去重');

  // 坏票据 / 坏卡号 / 没卡号：都拒绝且不写文件
  const before = fs.readFileSync(analogyFile, 'utf8');
  assert.equal(run(['--analogy', 'not-a-ticket', 'CODE-026']).status, 1);
  assert.equal(run(['--analogy', 'ffffffffffff', 'foo-bar']).status, 1);
  assert.equal(run(['--analogy', 'ffffffffffff']).status, 1);
  assert.equal(fs.readFileSync(analogyFile, 'utf8'), before, '失败调用不应改动文件');

  // 关账本：不写
  const off = run(['--analogy', 'ffffffffffff', 'CODE-026'], { PITFALL_LEDGER: 'off' });
  assert.equal(off.status, 1);
  assert.equal(fs.readFileSync(analogyFile, 'utf8'), before, 'PITFALL_LEDGER=off 时不应写入');

  // 统计里单独出现「迁移命中」，且与字面命中分开（先扫一次，让 hits.jsonl 存在）
  scan(home);
  const stats = run(['--stats'], { PITFALL_LEDGER: 'off' });
  assert.equal(stats.status, 0, stats.stderr);
  assert.ok(stats.stdout.includes('迁移命中'), '统计应含迁移命中小节');
  assert.ok(stats.stdout.includes('CODE-026'));
}));
