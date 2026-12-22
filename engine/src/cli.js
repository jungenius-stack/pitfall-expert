#!/usr/bin/env node
'use strict';
/**
 * pitfall-expert CLI —— 供 hook 门控与人工调用
 * 用法：node src/cli.js "任务描述" [--tier quick|deep]（默认 quick；--tier standard 为旧兼容入口） [--domain auto|code|math|...] [--cards-dir 路径] [--feedback] [--with-task]
 * --feedback：输出脱敏反馈包（默认不含任务原文）供贴进 GitHub 误报/漏报 issue；--with-task 附原文（提交前自查敏感信息）
 * 退出码：0=报告已产出；1=扫描失败（显式披露，不得理解为没有坑）；2=任务描述为空或过短（grill-me 退回）
 */

const { scan } = require('./scanner');
const { buildReport, buildFeedback } = require('./report');

function parseArgs(argv) {
  // tier 初值留 null：只有用户真的写了 --tier 才算「显式指定」。
  // 若这里预填 'standard' 再传给 scan，引擎会把默认档记成「调用方显式指定」——
  // 定级理由就成了假话（谁来定档都分不清，用户也无从知道自己可以改）。
  const out = { task: '', tier: null, domain: 'auto', cardsDir: null, feedback: false, withTask: false, lang: 'zh', stats: false, full: false, feedbackOk: null, feedbackNo: null, feedbackReason: null, analogyTicket: null, analogyCards: [], outcomeTicket: null, outcomeVerdict: null, outcomeEvidence: null, outcomeCmd: null, outcomeExpect: null, outcomeOutput: null, outcomeExit: null, verifyOutcomeTicket: null };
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
    else if (a === '--outcome') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--') || !argv[i + 2] || argv[i + 2].startsWith('--')) {
        process.stderr.write('错误：--outcome 后面要跟票据和结果判定（saved|false-alarm|false-verified|missed），可再跟一段注记。\n');
        process.exit(2);
      }
      out.outcomeTicket = argv[++i];
      out.outcomeVerdict = argv[++i];
      const notes = [];
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) notes.push(argv[++i]);
      if (notes.length) out.outcomeEvidence = notes.join(' ');
    }
    // 2026-12-20 指纹绑定证据：saved / false-verified 必须绑命令+输出+退出码
    else if (/^--(?:cmd|expect|output|exit)(?:=|$)/.test(a)) {
      const separator = a.indexOf('=');
      const flag = separator < 0 ? a : a.slice(0, separator);
      if (separator < 0 && (argv[i + 1] === undefined || argv[i + 1].startsWith('--'))) {
        process.stderr.write(`错误：${flag} 后面要跟一个值。以 -- 开头的值请用 ${flag}=<值>。\n`);
        process.exit(2);
      }
      const v = separator < 0 ? argv[++i] : a.slice(separator + 1);
      if (flag === '--cmd') out.outcomeCmd = v;
      else if (flag === '--expect') out.outcomeExpect = v;
      else if (flag === '--output') out.outcomeOutput = v;
      else out.outcomeExit = v;
    }
    else if (a === '--verify-outcome') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        process.stderr.write('错误：--verify-outcome 后面要跟票据。\n');
        process.exit(2);
      }
      out.verifyOutcomeTicket = argv[++i];
    }
    else if (a === '--analogy') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        process.stderr.write('错误：--analogy 后面要跟票据和至少一个卡号，例如 --analogy abcdef123456 CODE-026。\n');
        process.exit(2);
      }
      out.analogyTicket = argv[++i];
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) out.analogyCards.push(argv[++i]);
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
    "用法：pitfall-expert \"准备做的事\" [选项]",
    "",
    "  --tier quick|deep            默认快扫。识别到不可逆动作时直接给深审检查。",
    "  --tier standard              兼容旧调用。",
    "  --domain auto|code|math|science|research-decision|agent-security",
    "                               指定领域，默认自动识别。旧 strategy、creative 仍可用。",
    "  --lang zh|en                 默认中文。en 会加英文说明，卡片仍是中文。",
    "  --cards-dir <路径>            改用指定的卡库。",
    "  --full                       展开候选、出处和匹配细节。",
    "  --feedback [--with-task]     生成反馈草稿。默认不含任务原文，分享前请检查内容。",
    "  --feedback-ok <票据>         记录报告有用。--feedback-no <票据> 记录没用。",
    "  --reason <说明>              补充反馈原因。",
    "  --stats [--full]             查看本机结果统计。加 --full 看匹配和反馈明细。",
    "  --analogy <票据> <卡号...>    补记按同类事故找到的卡。同一票据保留最新记录。",
    "  --outcome <票据> <结果> [注记]  在本机记录用户填报的结果。",
    "                               saved 避免了问题，false-alarm 误报，",
    "                               false-verified 把没查的写成已查，missed 漏报。",
    "                               saved 和 false-verified 需要扫描票据及以下字段：",
    "                               --cmd <命令> --expect <预期输出> --output <原样输出> --exit <退出码>",
    "                               输出可以留空，不要填凭据。同一票据保留最新结果。",
    "  --verify-outcome <票据>      核对保存的字段和指纹。不运行记录里的命令。",
    "  -h, --help                   查看用法。",
    "",
    "示例：pitfall-expert \"比较两个笔记工具，选一个写周报\"",
    "退出码：0 已输出结果，1 操作失败，2 缺少参数或任务描述太短。",
    "",
  ].join('\n'));
  process.exit(0);
}

// 结果账（outcomes.jsonl）：第0期 P0-A 只记整体 claim（claim id=SCAN），不伪造卡级数据。
// 主视图汇总用户填报的救场、假已查证和误报，并带样本量与时间窗。
function outcomeStatsLines() {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const file = path.join(os.homedir(), '.pitfall-expert', 'outcomes.jsonl');
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { /* 还没有结果记录 */ }
  const rows = [];
  let bad = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { bad++; }
  }
  const out = [];
  out.push('# 结果账（用户填报）');
  if (rows.length === 0) {
    out.push('（还没有结果记录。可用 `--outcome <票据> <saved|false-alarm|false-verified|missed> [注记]` 回填。）');
    if (bad) out.push(`⚠️ 结果账坏行 ${bad} 条已跳过`);
    return out;
  }
  const { normalizeOutcomeVerdict } = require('./scanner');
  const counts = { saved: 0, false_verified: 0, false_alarm: 0, missed: 0 };
  let first = null, last = null;
  for (const r of rows) {
    const claims = Array.isArray(r.claims) ? r.claims : [{ verdict: r.verdict }];
    for (const c of claims) {
      const v = normalizeOutcomeVerdict(c && c.verdict);
      if (v) counts[v]++;
    }
    const d = r.date || (typeof r.ts === 'string' ? r.ts.slice(0, 10) : null);
    if (d) { if (!first || d < first) first = d; if (!last || d > last) last = d; }
  }
  out.push(`样本量：${rows.length} 条 · 时间窗：${first || '未知'} ~ ${last || '未知'}`);
  out.push(`用户报告的救场次数：${counts.saved}`);
  out.push(`假已查证次数：${counts.false_verified}`);
  out.push(`误报次数：${counts.false_alarm}`);
  if (counts.missed) out.push(`（另有漏报/错过次数：${counts.missed}）`);
  // 绑定证据统计（2026-12-20 升级）：多少条绑了指纹、多少条只是人填注记
  let bound = 0, unbound = 0;
  for (const r of rows) {
    const cs = Array.isArray(r.claims) ? r.claims : [r];
    for (const c of cs) {
      if (c && typeof c.fingerprint === 'string') bound++; else unbound++;
    }
  }
  out.push(`填报记录：${bound} 条带证据字段指纹 · ${unbound} 条无指纹。指纹只用于核对已保存的记录。`);
  if (rows.length < 10) {
    out.push(`⚠️ 样本 ${rows.length} 条，**不足以下结论**——至少 10 条才能看出趋势，30 条以上才有参考价值。`);
  }
  if (bad) out.push(`⚠️ 结果账坏行 ${bad} 条已跳过`);
  return out;
}

// 结果账是主视图；hits 出勤表降为调试摘要（一行计数），完整出勤表只在 --full 展开。
// 旧测试依赖的若干关键词（扫描 N 次 / 诊断记录 N 条已排除 / 没有有效使用记录 / 迁移命中）保留在摘要行里。
function hitsDebugSummary(cardsDir) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const ledger = path.join(os.homedir(), '.pitfall-expert', 'hits.jsonl');
  const lines = [];
  let raw = null;
  try { raw = fs.readFileSync(ledger, 'utf8'); } catch { /* 没有账本 */ }
  if (raw === null) {
    lines.push(`hits 调试摘要：命中账本不存在或不可读（${ledger}）——还没有任何扫描记录。`);
  } else {
    const entries = [];
    let badLines = 0, probeCount = 0;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line);
        if (e.probe === true || /^(probe|test|diagnostic)\b/i.test(String(e.source || ''))) probeCount++;
        else entries.push(e);
      } catch { badLines++; }
    }
    if (entries.length === 0) {
      lines.push(`hits 调试摘要：没有有效使用记录（诊断记录 ${probeCount} 条已排除，坏行 ${badLines} 条已跳过）。`);
    } else {
      let first = null, last = null;
      for (const e of entries) if (e.ts) { if (!first || e.ts < first) first = e.ts; if (!last || e.ts > last) last = e.ts; }
      lines.push(`hits 调试摘要：扫描 ${entries.length} 次 · 区间 ${first} ~ ${last}` + (probeCount ? ` · 诊断记录 ${probeCount} 条已排除` : '') + (badLines ? ` · 坏行 ${badLines} 条已跳过` : ''));
    }
  }
  const anFile = path.join(os.homedir(), '.pitfall-expert', 'analogy.jsonl');
  try {
    const anRows = fs.readFileSync(anFile, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => {
      try { return [JSON.parse(l)]; } catch { return []; }
    });
    if (anRows.length) {
      const anCounts = {};
      for (const row of anRows) for (const id of (row.cards || [])) anCounts[id] = (anCounts[id] || 0) + 1;
      const anRanked = Object.entries(anCounts).sort((a, b) => b[1] - a[1]);
      lines.push(`迁移命中：反查记录 ${anRows.length} 次，共涉及 ${anRanked.length} 张卡（` + anRanked.map(([id, n]) => `${id}×${n}`).join(', ') + '）');
    }
  } catch { /* 还没有反查记录 */ }
  return lines;
}

// --stats：读本机命中账本（~/.pitfall-expert/hits.jsonl），产出全卡出勤表。
// 只读操作；账本不存在=还没有扫描记录，显式说明而非报错。
function buildStats(cardsDir, opts = {}) {
  if (!opts.full) {
    // 默认主视图 = 结果账三行统计；hits 出勤表等细节只在 --full 调试视图展开。
    return outcomeStatsLines().join('\n') + '\n\n' + hitsDebugSummary(cardsDir).join('\n')
      + '\n（完整 hits 出勤表/输出处理率/迁移命中排行：--stats --full）';
  }
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const ledger = path.join(os.homedir(), '.pitfall-expert', 'hits.jsonl');
  let raw = '';
  try {
    raw = fs.readFileSync(ledger, 'utf8');
  } catch (e) {
    return `命中账本不存在或不可读（${ledger}）——还没有任何扫描记录。先正常使用攒数据，或跑一次扫描验证账本在岗。` + outcomeStatsLines().join('\n');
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
    return `命中账本存在但没有有效使用记录（诊断记录 ${probeCount} 条已排除，坏行 ${badLines} 条已跳过）。` + outcomeStatsLines().join('\n');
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
    out.push('这里统计主动留下的反馈。目前还不知道这些报告帮上了多少忙。');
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
  // 结果账（outcomes.jsonl）：三类核心统计放主视图。
  out.push(...outcomeStatsLines());
  // 迁移命中排行（2026-12-19）：按结构反查找到的旧卡，与字面命中分开统计。
  const anFile = path.join(os.homedir(), '.pitfall-expert', 'analogy.jsonl');
  let anRows = [];
  try {
    anRows = fs.readFileSync(anFile, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => {
      try { return [JSON.parse(l)]; } catch { return []; }
    });
  } catch { /* 还没有反查记录 */ }
  if (anRows.length) {
    const anCounts = {};
    for (const row of anRows) for (const id of (row.cards || [])) anCounts[id] = (anCounts[id] || 0) + 1;
    const anRanked = Object.entries(anCounts).sort((a, b) => b[1] - a[1]);
    out.push('');
    out.push('## 迁移命中（靠结构反查找到的旧卡，不是字面命中的）');
    out.push(`反查记录 ${anRows.length} 次，共涉及 ${anRanked.length} 张卡：`);
    for (const [id, n] of anRanked) out.push(`  ${String(n).padStart(4)}  ${id}`);
    out.push('用途：次数高的卡就是「字面不沾、结构同源」的迁移主力；从没出现过的卡，说明还没被反查用到过。');
  }
  if (probeCount) out.push(`（另有诊断记录 ${probeCount} 条已排除，不计入出勤）`);
  if (badLines) out.push(`⚠️ 账本坏行 ${badLines} 条已跳过`);
  if (lib.errors.length) out.push(`⚠️ 卡库加载错误 ${lib.errors.length} 条（零命中清单可能失真）：${lib.errors.map(e => e.file).join(', ')}`);
  return out.join('\n');
}

const args = parseArgs(process.argv.slice(2));

// 结果账记录（2026-12-20，第0期 P0-A）：先于任务校验执行，不跑扫描也能记。
if (args.verifyOutcomeTicket) {
  const r = require('./scanner').verifyOutcome(args.verifyOutcomeTicket);
  if (r.status === 'valid') {
    process.stdout.write(`核对已保存的记录：票据 ${args.verifyOutcomeTicket} 的四项证据与指纹一致。这次没有重跑原命令。\n`);
    process.exit(0);
  }
  process.stderr.write(`核对已保存的记录：${r.error}。这次没有重跑原命令。请先核对票据和原始检查记录。\n`);
  process.exit(1);
}

if (args.outcomeTicket) {
  const r = require('./scanner').recordOutcome(args.outcomeTicket, args.outcomeVerdict, args.outcomeEvidence, {
    cmd: args.outcomeCmd, expect: args.outcomeExpect, output: args.outcomeOutput, exitCode: args.outcomeExit
  });
  if (!r.ok) {
    process.stderr.write(`结果未记录：${r.error}\n`);
    process.exit(1);
  }
  process.stdout.write(`已记录结果：${args.outcomeTicket} → ${r.verdict}${r.updated ? '（覆盖该票据旧结果）' : ''}${r.fingerprint ? ` · 指纹 ${r.fingerprint}` : ''}。跑 --stats 看结果账统计。\n`);
  process.exit(0);
}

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

// 类比反查记录（2026-12-19）：主对话核验报告后，把「靠结构反查找到的旧卡」记一笔。
// 与 feedback 一样，不跑扫描也能执行，所以放在任务校验之前。
if (args.analogyTicket) {
  const r = require('./scanner').recordAnalogy(args.analogyTicket, args.analogyCards);
  if (!r.ok) {
    process.stderr.write(`反查记录未写入：${r.error}\n`);
    process.exit(1);
  }
  process.stdout.write(`已记录类比反查：${args.analogyTicket} → ${r.ids.join(', ')}。跑 --stats 看迁移命中排行。\n`);
  process.exit(0);
}

if (args.stats) {
  process.stdout.write(buildStats(args.cardsDir, { full: args.full === true }) + '\n');
  process.exit(0);
}

if (!args.task || args.task.length < 4) {
  process.stderr.write('还没开始扫描。请用一句话写清准备做什么，例如「比较两个笔记工具，选一个写周报」。\n');
  process.exit(2);
}

try {
  const result = scan(args.task, { tier: args.tier, domain: args.domain, cardsDir: args.cardsDir, source: 'cli' });
  if (args.feedback) {
    process.stdout.write(buildFeedback(result, { withTask: args.withTask }) + '\n');
  } else {
    result.lang = args.lang === 'en' ? 'en' : 'zh';
    result.full = args.full === true; // ❓ 区默认只展开 5 条，--full 全看
    process.stdout.write(buildReport(result) + '\n');
  }
} catch (e) {
  process.stderr.write(`扫描失败，这次没有生成报告。原因：${e.message}\n请检查报错里提到的文件或参数，再用原任务重试。\n`);
  process.exit(1);
}
