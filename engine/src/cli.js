#!/usr/bin/env node
'use strict';
/**
 * pitfall-expert CLI —— 供 hook 门控与人工调用
 * 用法：node src/cli.js "任务描述" [--tier quick|standard|deep] [--domain auto|code|math|...] [--cards-dir 路径] [--feedback] [--with-task]
 * --feedback：输出脱敏反馈包（默认不含任务原文）供贴进 GitHub 误报/漏报 issue；--with-task 附原文（提交前自查敏感信息）
 * 退出码：0=报告已产出；1=扫描失败（显式披露，不得理解为没有坑）；2=任务描述为空或过短（grill-me 退回）
 */

const { scan } = require('./scanner');
const { buildReport, buildFeedback } = require('./report');

function parseArgs(argv) {
  // tier 初值留 null：只有用户真的写了 --tier 才算「显式指定」。
  // 若这里预填 'standard' 再传给 scan，引擎会把默认档记成「调用方显式指定」——
  // 定级理由就成了假话（谁来定档都分不清，用户也无从知道自己可以改）。
  const out = { task: '', tier: null, domain: 'auto', cardsDir: null, feedback: false, withTask: false, lang: 'zh', stats: false, full: false, feedbackOk: null, feedbackNo: null, feedbackReason: null };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--feedback') { out.feedback = true; }
    else if (a === '--stats') { out.stats = true; }
    else if (a === '--full') { out.full = true; }
    // 2026-12-01 修：原来写 `&& argv[i+1]`，参数缺值时条件为假 → 落到最后的 rest.push(a)，
    // 「--feedback-ok」被当成任务文本的一部分（实测报告标题变成「…删掉 --feedback-ok」）。
    // 参数缺值必须明确报错，不能静默吞进任务描述。
    else if (a === '--feedback-ok' || a === '--feedback-no' || a === '--reason') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        process.stderr.write(`错误：${a} 后面要跟一个值（票据或说明文字）。\n`);
        process.exit(2);
      }
      if (a === '--feedback-ok') out.feedbackOk = argv[++i];
      else if (a === '--feedback-no') out.feedbackNo = argv[++i];
      else out.feedbackReason = argv[++i];
    }
    else if (a === '--with-task') { out.withTask = true; }
    else if (a === '--tier' && argv[i + 1]) { out.tier = argv[++i]; }
    else if (a === '--domain' && argv[i + 1]) { out.domain = argv[++i]; }
    else if (a === '--cards-dir' && argv[i + 1]) { out.cardsDir = argv[++i]; }
    else if (a === '--lang' && argv[i + 1]) { out.lang = argv[++i]; }
    else if (a.startsWith('--lang=')) { out.lang = a.slice(7); }
    else if (a.startsWith('--tier=')) { out.tier = a.slice(7); }
    else if (a.startsWith('--domain=')) { out.domain = a.slice(9); }
    else if (a.startsWith('--cards-dir=')) { out.cardsDir = a.slice(12); }
    else rest.push(a);
  }
  out.task = rest.join(' ').trim();
  return out;
}

// --help / -h：国际用户第一反应，必须给用法而不是把 --help 当成任务去扫描
if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
  process.stdout.write([
    'pitfall-expert — task-time risk scan before your agent starts',
    '',
    'USAGE',
    '  pitfall-expert "<task description>" [options]',
    '',
    'OPTIONS',
    '  --tier quick|standard|deep   Scan depth (default: standard)',
    '  --domain auto|code|math|science|creative|research-decision|strategy|agent-security',
    '                               Force a domain (default: auto-detect)',
    '  --lang zh|en                 Report language hint (default: zh). "en" prepends an',
    '                               English field glossary; card bodies remain Chinese.',
    '  --cards-dir <path>           Card library directory (default: bundled cards/)',
    '  --feedback [--with-task]     Print a de-identified report skeleton to paste into a',
    '                               GitHub issue. Nothing is sent automatically.',
    '  --stats                      Print the local hit-ledger summary (~/.pitfall-expert/',
    '                               hits.jsonl): per-card usage counts and zero-hit cards.',
    '                               The ledger stays on this machine; nothing is uploaded.',
    '  -h, --help                   Show this help',
    '',
    'EXAMPLES',
    '  pitfall-expert "refactor the payment module" --tier quick',
    '  pitfall-expert "重构支付模块" --tier standard --lang=en',
    '',
    'EXIT CODES  0 = report produced · 1 = scan failed (disclosed, not "no pitfalls")',
    '            2 = task missing or too short (grill-me handback)',
    ''
  ].join('\n'));
  process.exit(0);
}

// --stats：读本机命中账本（~/.pitfall-expert/hits.jsonl），产出全卡出勤表。
// 只读操作；账本不存在=还没有扫描记录，显式说明而非报错。
function buildStats(cardsDir) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const ledger = path.join(os.homedir(), '.pitfall-expert', 'hits.jsonl');
  let raw = '';
  try {
    raw = fs.readFileSync(ledger, 'utf8');
  } catch (e) {
    return `命中账本不存在或不可读（${ledger}）——还没有任何扫描记录。先正常使用攒数据，或跑一次扫描验证账本在岗。`;
  }
  const entries = [];
  let badLines = 0;
  let probeCount = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      // 诊断记录默认排除（元坑㉔）：带 probe 标记，或 source 明显是探针/测试。
      // 历史行没有 probe 字段，但 source 里写 cli 的仍会被计入——这是保守选择：
      // 宁少排除，不误删真实使用。
      if (e.probe === true || /^(probe|test|diagnostic)\b/i.test(String(e.source || ''))) probeCount++;
      else entries.push(e);
    } catch (err) { badLines++; }
  }
  if (entries.length === 0) {
    return `命中账本存在但没有有效使用记录（诊断记录 ${probeCount} 条已排除，坏行 ${badLines} 条已跳过）。`;
  }
  const counts = {};
  const sources = {};
  let first = null, last = null;
  for (const e of entries) {
    if (e.ts) { if (!first || e.ts < first) first = e.ts; if (!last || e.ts > last) last = e.ts; }
    const src = e.source || 'unknown';
    sources[src] = (sources[src] || 0) + 1;
    for (const h of e.hits || []) counts[h.id] = (counts[h.id] || 0) + 1;
  }
  const { loadCards } = require('./scanner');
  const lib = loadCards(cardsDir);
  const seen = new Set(Object.keys(counts));
  const zero = lib.cards.filter(c => !seen.has(c.id)).map(c => c.id);
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const out = [];
  out.push('# 命中账本汇总（本机出勤表，仅本机数据）');
  out.push(`扫描 ${entries.length} 次 · 区间 ${first} ~ ${last}`);
  out.push('入口分布：' + Object.entries(sources).map(([k, v]) => `${k}=${v}`).join(' / '));
  out.push(`命中卡 ${ranked.length}/${lib.cards.length} 张，按次数降序：`);
  for (const [id, n] of ranked) out.push(`  ${String(n).padStart(4)}  ${id}`);
  out.push(`零命中卡 ${zero.length} 张（先测触发词，再谈退役）：`);
  out.push(zero.length ? '  ' + zero.join(', ') : '  （无——全库都有出勤）');
  // 输出处理率（2026-11-30 补，研究报告点名的核心指标）。
  // 口径必须写清：分母是「扫描次数」，分子是「用户主动回填过反馈的扫描」。
  // 大多数扫描不会有反馈——所以这里同时显示样本量，并在样本不足时明说不下结论。
  const fbFile = path.join(os.homedir(), '.pitfall-expert', 'feedback.jsonl');
  let fbRows = [];
  try {
    fbRows = fs.readFileSync(fbFile, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => {
      try { return [JSON.parse(l)]; } catch { return []; }
    });
  } catch { /* 没反馈文件=还没有人回填 */ }
  const known = new Set(entries.map(e => e.ticket).filter(Boolean));
  const matched = fbRows.filter(r => known.has(r.ticket));
  out.push('');
  out.push('## 输出处理率（这份报告到底有没有帮上忙）');
  if (matched.length === 0) {
    out.push(`还没有任何反馈记录。报告末尾会提示怎么回填（\`--feedback-ok <票据>\` / \`--feedback-no <票据>\`）。`);
    out.push('口径：只统计用户主动回填过的扫描；不回填不等于没用，也不等于没用。');
  } else {
    const yes = matched.filter(r => r.useful === true).length;
    const no = matched.length - yes;
    out.push(`回填 ${matched.length} 条 / 扫描 ${entries.length} 次（回填率 ${(matched.length / entries.length * 100).toFixed(1)}%）`);
    out.push(`说有用 ${yes} 条 · 说没用 ${no} 条 · 处理率 ${(yes / matched.length * 100).toFixed(0)}%（说有用的占已回填）`);
    if (matched.length < 10) {
      out.push(`⚠️ 样本 ${matched.length} 条，**不足以下结论**——至少 10 条才能看出趋势，30 条以上才有参考价值。`);
    } else if (matched.length < 30) {
      out.push(`样本 ${matched.length} 条，只能看方向；30 条以上才有参考价值。`);
    }
    out.push('注意：这是自选择样本——愿意回填的人本来就更可能觉得有用。真要做决策得配盲测。');
    if (fbRows.length > matched.length) {
      out.push(`（另有 ${fbRows.length - matched.length} 条反馈对不上任何扫描票据，已排除）`);
    }
  }
  if (probeCount) out.push(`（另有诊断记录 ${probeCount} 条已排除，不计入出勤）`);
  if (badLines) out.push(`⚠️ 账本坏行 ${badLines} 条已跳过`);
  if (lib.errors.length) out.push(`⚠️ 卡库加载错误 ${lib.errors.length} 条（零命中清单可能失真）：${lib.errors.map(e => e.file).join(', ')}`);
  return out.join('\n');
}

const args = parseArgs(process.argv.slice(2));

// 反馈记录（2026-11-30）：用户读完报告后回填「有用/没用」，用来算输出处理率。
// 这是唯一不跑扫描也能执行的动作——所以放在任务校验之前。
if (args.feedbackOk || args.feedbackNo) {
  const ticket = args.feedbackOk || args.feedbackNo;
  const useful = Boolean(args.feedbackOk);
  const r = require('./scanner').recordFeedback(ticket, useful, args.feedbackReason);
  if (!r.ok) {
    process.stderr.write(`反馈未记录：${r.error}\n`);
    process.exit(1);
  }
  process.stdout.write(`已记录：${ticket} → ${useful ? '有用' : '没用'}。想看累计处理率跑 --stats。\n`);
  process.exit(0);
}

if (args.stats) {
  process.stdout.write(buildStats(args.cardsDir) + '\n');
  process.exit(0);
}

if (!args.task || args.task.length < 4) {
  process.stderr.write('错误：任务描述为空或过短——需求是糊的，按方法论 SOP 第 1 步退回：请补充任务内容、验收标准与边界条件。\n');
  process.exit(2);
}

try {
  const result = scan(args.task, { tier: args.tier, domain: args.domain, cardsDir: args.cardsDir, source: 'cli' });  if (args.feedback) {
    process.stdout.write(buildFeedback(result, { withTask: args.withTask }) + '\n');
  } else {
    result.lang = args.lang === 'en' ? 'en' : 'zh';
    result.full = args.full === true; // ❓ 区默认只展开 5 条，--full 全看
    process.stdout.write(buildReport(result) + '\n');
  }
} catch (e) {
  process.stderr.write(`扫描失败：${e.message}\n按诚实架构披露：本次未产出任何风险报告，故障原因如上。不得将此失败理解为"没有坑"。\n`);
  process.exit(1);
}
