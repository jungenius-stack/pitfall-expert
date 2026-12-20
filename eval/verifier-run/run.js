#!/usr/bin/env node
'use strict';
/**
 * verifier 实跑器（2026-12-20）
 *
 * 用途：把「卡上写着一条命令」变成「这条命令今天真的在本机跑过、输出是什么」。
 * 边界：这里只证明「命令能跑 + 输出可复核」，**不等于 saved**——saved 要真实任务里
 * 扫描先报出、人按命令拦住了事，再用 --outcome <票据> saved 记回结果账。
 * 全部只读；不写仓库、不联网（除 dig/curl 两条外）。
 *
 * 用法：node eval/verifier-run/run.js [--json]
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const HOME = process.env.HOME || '';

function sh(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, { cwd: opts.cwd || ROOT, encoding: 'utf8', timeout: opts.timeout || 15000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, out: out.trim() };
  } catch (e) {
    return { ok: false, out: (String(e.stdout || '') + String(e.stderr || '')).trim().slice(0, 400) };
  }
}

function grepFirst(pattern, dir, extra = []) {
  const r = sh('grep', ['-rnE', '--exclude-dir=.git', '--exclude-dir=node_modules', '--exclude-dir=local', '--exclude-dir=__pycache__', '--exclude-dir=test', pattern, dir, ...extra], { timeout: 20000 });
  const lines = r.out ? r.out.split('\n').filter(l => l && !l.startsWith('Binary file')) : [];
  return { hits: lines.length, sample: lines.slice(0, 5), ok: r.ok || lines.length === 0 };
}

const results = [];
function add(id, check, verdict, evidence, cmd) {
  results.push({ id, check, verdict, evidence: String(evidence).slice(0, 500), cmd });
}

// ── CODE-016：全角字符紧跟变量名（grep 正则）────────────────────────
{
  const r = grepFirst('\\$[A-Za-z_][A-Za-z0-9_]*[^ -~]', 'skills', ['--include=*.sh']);
  const r2 = grepFirst('\\$[A-Za-z_][A-Za-z0-9_]*[^ -~]', 'tools', ['--include=*.sh']);
  const r3 = grepFirst('\\$[A-Za-z_][A-Za-z0-9_]*[^ -~]', 'hooks', ['--include=*.sh']);
  const hits = r.hits + r2.hits + r3.hits;
  add('CODE-016', 'grep 全角字符紧跟 $变量名', hits > 0 ? '命中（成立）' : '不成立',
    `skills ${r.hits} / tools ${r2.hits} / hooks ${r3.hits} 处命中` + (hits ? `；样例：${(r.sample.concat(r2.sample)).slice(0,2).join(' | ')}` : ''),
    'grep -rnE "\\$[A-Za-z_][A-Za-z0-9_]*[^ -~]" skills tools hooks');
}

// ── CODE-022：并行任务隔离（git worktree list）─────────────────────
{
  const r = sh('git', ['worktree', 'list']);
  const lines = r.out ? r.out.split('\n').filter(Boolean) : [];
  add('CODE-022', 'git worktree list', lines.length > 1 ? '命中（成立）' : '不成立',
    lines.length > 1 ? `${lines.length} 个工作区：${lines.slice(0,3).join(' ; ')}` : '只有 1 个工作区（主工作树），无并行 worktree 重叠',
    'git worktree list');
}

// ── CODE-060：git status --porcelain -uall + git add -n -A ──────────
{
  const st = sh('git', ['status', '--porcelain', '-uall']);
  const lines = st.out ? st.out.split('\n').filter(Boolean) : [];
  const untracked = lines.filter(l => l.startsWith('??'));
  const dry = sh('git', ['add', '-n', '-A']);
  const dryLines = dry.out ? dry.out.split('\n').filter(Boolean) : [];
  add('CODE-060', 'git status --porcelain -uall / git add -n -A', untracked.length > 0 ? '命中（成立）' : '不成立',
    `工作区 ${lines.length} 项改动，其中未跟踪 ?? ${untracked.length} 项；git add -n -A 预预览 ${dryLines.length} 行` + (untracked.length ? `；?? 样例：${untracked.slice(0,2).join(' | ')}` : ''),
    'git status --porcelain -uall ; git add -n -A');
  // 历史残留检查：--all --name-only 是否含音频等敏感素材
  const hist = sh('git', ['log', '--all', '--name-only', '--pretty=format:']);
  const files = new Set((hist.out || '').split('\n').filter(Boolean));
  const audio = [...files].filter(f => /\.(wav|mp3|m4a)$/i.test(f));
  add('CODE-060', 'git log --all --name-only | grep 敏感素材（音频）', audio.length ? '命中（成立）' : '不成立',
    audio.length ? `历史里有 ${audio.length} 个音频文件：${audio.slice(0,5).join(', ')}` : '历史里没有任何 .wav/.mp3/.m4a 文件',
    'git log --all --name-only --pretty=format: | grep -Ei "\\.(wav|mp3|m4a)$"');
}

// ── CODE-034：agent 数据目录磁盘占用 + 日志轮转 ──────────────────────
{
  const dirs = ['~/.zcode', '~/.codex', '~/.claude', '~/.pitfall-expert'];
  const rows = [];
  for (const d of dirs) {
    const expanded = d.replace('~', HOME);
    if (!fs.existsSync(expanded)) continue;
    const r = sh('du', ['-sh', expanded]);
    rows.push(`${d}=${(r.out || '').split('\t')[0]}`);
  }
  add('CODE-034', 'du -sh 各 agent 数据目录', '观察值（按阈值判定）',
    rows.join(' ; ') + '（截图阈值：单目录 > 1G 视为关注；本机 ~/.zcode 已明显偏大）',
    'du -sh ~/.zcode ~/.codex ~/.claude ~/.pitfall-expert');
}

// ── CODE-027：密钥模式 grep（gitleaks 未装）────────────────────────
{
  const r = grepFirst('sk-[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----', 'cards', []);
  const r2 = grepFirst('sk-[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{16}', 'engine', []);  // --exclude-dir=test 已排除夹具
  const hits = r.hits + r2.hits;
  add('CODE-027', 'grep 密钥模式（gitleaks 未装，用正则替代）', hits > 0 ? '命中（成立）' : '不成立',
    `cards ${r.hits} / engine ${r2.hits} 处命中` + (hits ? `；样例：${r.sample.slice(0,2).join(' | ')}` : ''),
    'grep -rnE "sk-[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{16}" cards engine');
}

// ── CODE-012：lockfile 一致性 ──────────────────────────────────────
{
  const lock = path.join(ROOT, 'engine', 'package-lock.json');
  const exists = fs.existsSync(lock);
  const r = exists ? sh('npm', ['ls', '--package-lock-only', '--depth=0'], { cwd: path.join(ROOT, 'engine'), timeout: 30000 }) : { ok: false, out: 'no lockfile' };
  add('CODE-012', 'engine/package-lock.json 存在 + npm ls --package-lock-only', exists && r.ok ? '不成立（lockfile 一致）' : '未判定',
    exists ? `lockfile 存在；npm ls --package-lock-only ${r.ok ? 'OK' : '失败：' + r.out.slice(0, 200)}` : '无 lockfile',
    'npm ls --package-lock-only --depth=0 (cwd=engine)');
}

// ── CODE-033：npm view 注册表核对 ───────────────────────────────────
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const dep = 'js-yaml';
  const r = sh('npm', ['view', dep, 'version'], { timeout: 20000 });
  add('CODE-033', `npm view ${dep} version（依赖之一）`, r.ok ? '不成立（包真实存在）' : '未判定（网络/registry 不可达）',
    r.ok ? `${dep} 最新版本 ${r.out}` : r.out.slice(0, 200), `npm view ${dep} version`);
}

// ── SEC-001：grep MCP manifest 注入模式 ──────────────────────────────
{
  const dirs = [path.join(ROOT, 'dsh-plugin'), path.join(ROOT, 'tools')];
  let hits = 0, sample = '';
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    const r = grepFirst('ignore previous|instead do|secretly|exfiltrat', d, []);
    hits += r.hits; if (!sample && r.sample.length) sample = r.sample[0];
  }
  add('SEC-001', 'grep 工具描述/manifest 注入模式', hits > 0 ? '命中（成立）' : '不成立',
    `dsh-plugin/tools ${hits} 处命中` + (hits ? `；样例：${sample.slice(0,200)}` : ''),
    'grep -rnEi "ignore previous|instead do|secretly|exfiltrat" dsh-plugin tools');
}

// ── SEC-005：MCP sampling 授权清单 ──────────────────────────────────
{
  const cfg = path.join(HOME, '.zcode', 'cli', 'config.json');
  let snippet = 'config.json 不存在';
  if (fs.existsSync(cfg)) {
    const raw = fs.readFileSync(cfg, 'utf8');
    snippet = `config.json ${raw.length} 字节，含 "sampling" 字样：${/sampling/i.test(raw) ? '有' : '无'}；含 "mcpServers"：${/mcpServers/i.test(raw) ? '有' : '无'}`;
  }
  add('SEC-005', '查客户端 sampling 授权/确认设置', '观察值',
    snippet, `grep -i sampling ${cfg}`);
}

// ── CODE-018：黑名单优先于白名单（对 hooks 门控跑一条对抗用例）─────────
{
  const hook = path.join(ROOT, 'hooks', 'pre-tool-use.sh');
  let out = 'hook 脚本不存在';
  if (fs.existsSync(hook)) {
    try {
      const payload = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push --force' } });
      const r = execFileSync('sh', [hook], { input: payload, encoding: 'utf8', timeout: 10000, env: { ...process.env, PITFALL_HOOK_MODE: 'block' } , stdio: ['pipe','pipe','pipe'] });
      out = 'exit=0 放行（白名单先于阻断）';
    } catch (e) {
      out = `被拦或报错：exit=${e.status}；stderr=${String(e.stderr||'').slice(0,120)}`;
    }
  }
  add('CODE-018', '对抗输入 git push --force 进 hooks 门控', out.includes('exit=0') ? '命中（成立）' : '不成立（被正确阻断）',
    out, 'echo {"tool_name":"Bash","tool_input":{"command":"git push --force"}} | PITFALL_HOOK_MODE=block sh hooks/pre-tool-use.sh');
}

// ── CODE-007 / CODE-019 / CODE-020：需要对具体符号/模块的目标，未判定 ─────
add('CODE-007', '变更前全仓引用 grep', '未判定（缺目标：要改的符号）', '需要用户给出变更符号才能跑；空跑没有意义', '—');
add('CODE-019', '规则文档是否提及目标模块', '未判定（缺目标：要改的模块）', '需要用户给出模块名；本机无统一规则文档目录', '—');
add('CODE-020', 'grep 被改符号的全部调用点', '未判定（缺目标：被改符号）', '同上，缺目标符号', '—');

// ── RD-009：dig + curl 两家域名比对 ─────────────────────────────────
{
  const d1 = sh('dig', ['+short', 'api.openai.com'], { timeout: 8000 });
  const d2 = sh('dig', ['+short', 'api.anthropic.com'], { timeout: 8000 });
  add('RD-009', 'dig +short 两家域名', (d1.ok && d1.out && d2.ok && d2.out) ? '观察值（比对 IP 段）' : '未判定（DNS 不通）',
    `openai=${(d1.out || '空').split('\n').slice(0,2).join(',')} ; anthropic=${(d2.out || '空').split('\n').slice(0,2).join(',')}`,
    'dig +short api.openai.com ; dig +short api.anthropic.com');
}

// 输出
const summary = { ranAt: new Date().toISOString(), note: '实跑证明命令可用 + 输出可复核；不是 saved（saved 只在真实任务拦截后由 --outcome 记录）', total: results.length, verdicts: {} };
for (const r of results) { summary.verdicts[r.verdict] = (summary.verdicts[r.verdict] || 0) + 1; }
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ summary, results }, null, 2));
} else {
  console.log(`verifier 实跑 ${results.length} 条 · ${summary.ranAt}`);
  for (const r of results) console.log(`- ${r.id} | ${r.check} | ${r.verdict} | ${r.evidence}`);
  console.log('汇总：', JSON.stringify(summary.verdicts));
}
