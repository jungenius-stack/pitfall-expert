'use strict';
/** 真selfcheck+临时HOME验证副本门，不同步真实应用、不写真实账本。 */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, 'skills/pitfall-expert/scripts/selfcheck.sh');
const SOURCE = path.join(ROOT, 'skills/pitfall-expert/SKILL.md');
const DOUBAO = 'Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace';

function fixture(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pitfall-copy-check-'));
  try { return fn(home); }
  finally { fs.rmSync(home, {recursive: true, force: true}); }
}
function check(home) {
  const p = spawnSync('sh', [SCRIPT], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000,
    env: {...process.env, HOME: home, USERPROFILE: home, PITFALL_LEDGER: 'off', PITFALL_HOOK_LOG: '0'}
  });
  assert.equal(fs.existsSync(path.join(home, '.pitfall-expert/hits.jsonl')), false);
  return p;
}
function target(home, parent) {
  const dir = path.join(home, parent, 'pitfall-expert');
  fs.mkdirSync(dir, {recursive: true});
  return dir;
}

test('副本门：豆包真实.user_skills漂移必须报红，旧.skills同源副本不能掩盖', () => fixture(home => {
  const actual = target(home, path.join(DOUBAO, '.user_skills'));
  const obsolete = target(home, path.join(DOUBAO, '.skills'));
  fs.copyFileSync(SOURCE, path.join(obsolete, 'SKILL.md'));
  fs.writeFileSync(path.join(actual, 'SKILL.md'), 'outdated copy');
  const p = check(home);
  assert.equal(p.status, 1, p.stdout + p.stderr);
  assert.ok(p.stdout.includes(`副本内容漂移：${actual}/SKILL.md`));
  assert.equal(p.stdout.includes('本机无已装副本'), false);
}));

test('副本门：豆包.user_skills同源可通过，已装目录缺SKILL须报红', () => fixture(home => {
  const dir = target(home, path.join(DOUBAO, '.user_skills'));
  fs.copyFileSync(SOURCE, path.join(dir, 'SKILL.md'));
  let p = check(home);
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.ok(p.stdout.includes('1 个本机副本 SKILL.md 与仓库源逐字节一致'));
  fs.unlinkSync(path.join(dir, 'SKILL.md'));
  p = check(home);
  assert.equal(p.status, 1, p.stdout + p.stderr);
  assert.ok(p.stdout.includes(`副本缺失：${dir}/SKILL.md`));
}));

test('副本门：检查脚本的端路径集与同步器的已知端同源（不执行同步器）', () => {
  // 2026-12-01：这份「本机装了哪些端」的逻辑已从 selfcheck.sh 迁到 tools/check-copies.sh
  // —— selfcheck.sh 随 npm 包发出去，带着我们自己机器上才有的端名对用户毫无意义。
  //
  // 2026-12-05：同步器改成「已知端 + 自动发现」双轨后，这里比对的是**已知端那段字面量**
  // （check-copies.sh 仍按那份清单做本机体检）；自动发现部分由下一条测试单独守。
  const sync = fs.readFileSync(path.join(ROOT, 'sync-all-agents.sh'), 'utf8');
  const checker = fs.readFileSync(path.join(ROOT, 'tools/check-copies.sh'), 'utf8');
  const block = sync.match(/TARGET_SKILL_DIRS="([^\"]+)"/)[1];
  const expected = block.split('\n').map(p => `${p}/pitfall-expert`).sort();
  const loop = checker.match(/for cdir in ([^\n]+); do/)[1];
  const actual = [...loop.matchAll(/"([^\"]+)"/g)].map(m => m[1]).sort();
  assert.equal(expected.length, 8);
  assert.deepEqual(actual, expected);
});

test('同步器必须能自动发现新端（防「写死清单漏端」复发）', () => {
  // 2026-12-05 事故：用户问「所有 agent 都是最新的吗」，一查发现三处漏装——
  // ~/.qoder（0.8.32）、~/.qoder-cn（0.8.3）、豆包 Default profile（0.8.2，旧了 31 版）。
  // 根因是清单写死：新装的客户端、新的豆包 profile 一律覆盖不到。
  // 这条测试守两件事：① 自动发现逻辑必须在；② 豆包必须遍历所有 profile，不能只写 Profile 1。
  const sync = fs.readFileSync(path.join(ROOT, 'sync-all-agents.sh'), 'utf8');
  assert.ok(/DISCOVERED=/.test(sync), '同步器缺少自动发现逻辑（DISCOVERED）');
  assert.ok(/Doubao"\/(\*|.*\*)\//.test(sync) || /for prof in .*Doubao.*\*/s.test(sync),
    '同步器必须遍历豆包的所有 profile（* 通配），不能只写死 Profile 1');
  // 常见的、容易漏的客户端目录必须在候选里
  for (const p of ['.qoder', '.qoder-cn', '.agnes']) {
    assert.ok(sync.includes(p), `自动发现候选里缺少 ${p}（这个端曾被写死清单漏掉）`);
  }
});

test('同步器的自动发现必须按行切分路径（豆包路径含空格）', () => {
  // 2026-12-05 实测踩到：合并去重那段用默认 IFS 跑 for 循环，
  // "…/Application Support/Doubao/Profile 1/…" 被空格拆成三段，
  // 然后 mkdir 去建 "/Users/m1/Library/Application" 这种半截目录。
  //
  // 注意：不能用 indexOf('for d in $DISCOVERED')——注释里也引用这句，
  // 第一次命中是注释（2026-12-05 自己踩的，测试先红了一次）。
  // 用行首锚定的正则找真正的循环语句。
  const sync = fs.readFileSync(path.join(ROOT, 'sync-all-agents.sh'), 'utf8');
  const m = sync.match(/^\s*for d in \$DISCOVERED; do$/m);
  assert.ok(m, '找不到真正的 for d in $DISCOVERED 循环语句（只在注释里出现过？）');
  const before = sync.slice(Math.max(0, m.index - 200), m.index);
  assert.ok(/IFS='\n'/m.test(before) || /IFS="\n"/m.test(before),
    '合并循环前必须先把 IFS 设成换行，否则含空格的豆包路径会被拆散（实测会建出 /Users/m1/Library/Application 半截目录）');
});

test('副本门：本机端清单不得回到随包发出去的 selfcheck.sh', () => {
  // 判据是「硬编码端路径」，不是「提到端名」——
  // 注释里说「Agnes/豆包这类严格解析器会拒技能」是正当内容，不该误伤。
  const selfcheck = fs.readFileSync(SCRIPT, 'utf8');
  for (const p of ['.workbuddy-ai/skills', '.agnes/skills', 'Doubao/Profile', '.codex/skills', '.dsh/skills']) {
    assert.equal(selfcheck.includes(p), false,
      `selfcheck.sh 里不该出现本机端路径 ${p}——该逻辑已迁到 tools/check-copies.sh`);
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'skills/pitfall-expert/tools')), false,
    '技能目录下不该有 tools/（npm 包不允许带运维脚本）');
});
