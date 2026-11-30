#!/usr/bin/env node
// 验票：核对报告票据和本机账本中的任务摘要，不是防伪签名或验证器执行证明。
// 新记录比对完整任务 SHA-256；旧记录只能精确比对前 60 字符，不修改原账本。
// 用法：node tools/verify-ticket.mjs <引擎报告文件>
//       node tools/verify-ticket.mjs --ticket <票据> --task <完整任务>
// 退出码：0=任务与记录对应 1=无法核对 2=用法错误
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const HOME = process.env.HOME || process.env.USERPROFILE || '.';
const LEDGER = path.join(HOME, '.pitfall-expert', 'hits.jsonl');
function die(msg) { console.error(msg); process.exit(2); }
function fail(msg) { console.log(`❌ 不通过：${msg}`); process.exit(1); }
function loadLedger() {
  if (!fs.existsSync(LEDGER)) return [];
  return fs.readFileSync(LEDGER, 'utf8').split('\n').flatMap(line => {
    try {
      const row = JSON.parse(line);
      return row && typeof row.ticket === 'string' ? [row] : [];
    } catch { return []; }
  });
}

const args = process.argv.slice(2);
if (!args.length || ['--help', '-h'].includes(args[0])) {
  console.log(`验票工具
用法:
  node tools/verify-ticket.mjs <引擎报告文件>
  node tools/verify-ticket.mjs --ticket <票据> --task "<完整任务>"
新记录核对完整任务摘要；旧记录只核对原有前60字符。输出不回显任务原文。
报告头缺失或有歧义时拒绝；CRLF报告允许披露后的LF规范化回退，不改其他空白。
严格核对任务原字节请用显式票据和完整任务；命令参数可能被 shell/系统留存。
票据是本机匹配痕迹，不是签名；通过不证明卡已读懂、验证器已执行或任务已完成。
退出码: 0=对应 1=无法核对 2=用法错误`);
  process.exit(args.length ? 0 : 2);
}
let ticket, task, normalizedTask;
if (args[0] === '--ticket') {
  if (args.length !== 4 || args[2] !== '--task') die('需提供 --ticket <票据> --task <完整任务>');
  ticket = args[1];
  task = args[3];
} else {
  if (args.length !== 1) die('报告模式只接受一个文件');
  let text;
  try { text = fs.readFileSync(args[0], 'utf8'); }
  catch { die('报告文件不存在或不可读'); }
  // 定位逻辑（2026-11-30 第二次重写）：
  // 旧版要求「领域判定 / 扫描范围 / 运行票据」三行**连续**出现——任何一行改名都会断链。
  // 实际撞过两次：一次是票据挪位置，一次是「扫描范围」改名成「扫了多少」。
  // 同一个前提失败两次就该换前提（pstack: attack the premise）。新前提：
  //   **只认两行——唯一的「- 任务：」和唯一的「- 运行票据：」，中间隔什么不管。**
  // 这样报告头怎么改文案都不影响验票。
  //
  // 仍然拒绝的：多于一行的票据行（正文里嵌入旧票）。
  const ticketLines = [...text.matchAll(/^- 运行票据[：:]([^\r\n]*)/gm)];
  if (ticketLines.length !== 1) {
    fail(ticketLines.length === 0
      ? '报告未签发可核对票据；不能据此判断未运行。'
      : `报告出现 ${ticketLines.length} 行「运行票据」，无法确定哪一行是真的；不能据此判断未运行。`);
  }
  const ticketLine = ticketLines[0];
  ticket = ticketLine[1].match(/^[ \t]*`?([0-9a-f]{12})`?(?=\s|[（(]|$)/)?.[1];
  if (!ticket) fail('报告未签发可核对票据；不能据此判断未运行。');

  // 任务：**优先用显式边界标记**，没有标记才退回启发式。
  //
  // 2026-11-30 定稿。前五版都在猜边界，全部失败——因为它们共用一个被证伪的前提：
  // 「报告文本足以唯一确定任务在哪结束」。任务原文可以含「- 领域判定：」、含「运行票据：`x`」、
  // 含空行——任何基于文本特征的推断都会在某些输入上错。
  //
  // 所以报告生成时加标记：`- 任务：⟦TASK⟧<原文>⟦/TASK⟧`。
  // 标记用 Unicode 数学括号（⟦⟧），任务原文里几乎不可能出现，且成对出现便于校验。
  //
  // 老报告（v0.8.24 及之前）没有标记 → 退回「到第一条 - 领域判定：为止」的启发式，
  // 并**如实声明这是降级路径**（含伪造元数据的任务在旧格式下仍可能失败，这是格式缺陷不是bug）。
  const taskLines2 = [...text.matchAll(/^- 任务[：:]/gm)];
  if (taskLines2.length !== 1) {
    fail(taskLines2.length === 0
      ? '缺少完整任务，不能只凭存在同号票据判通过。'
      : `报告出现 ${taskLines2.length} 行「- 任务：」，无法确定哪一行是真的；不能据此判断未运行。`);
  }
  const start = taskLines2[0];
  if (start.index > ticketLine.index) fail('任务行在票据行之后，报告头顺序异常。');
  {
    const bodyStart = start.index + start[0].length;
    const marked = text.slice(bodyStart).match(/^⟦TASK⟧([\s\S]*?)⟦\/TASK⟧/);
    if (marked) {
      // 主路径：显式标记，无歧义
      task = marked[1];
      if (task.includes('\r\n')) normalizedTask = task.replace(/\r\n/g, '\n');
    } else {
      // 降级路径：老格式。到第一条「- 领域判定：」为止。
      // 这条路径在任务原文含「- 领域判定：」时会失败——如实失败，不静默通过。
      const after = text.slice(bodyStart);
      const m = after.match(/\r?\n- 领域判定[：:]/);
      if (m) {
        task = after.slice(0, m.index);
        if (task.includes('\r\n')) normalizedTask = task.replace(/\r\n/g, '\n');
      } else {
        task = text.slice(bodyStart, ticketLine.index);
        if (task.endsWith('\r\n')) task = task.slice(0, -2);
        else if (task.endsWith('\n')) task = task.slice(0, -1);
      }
    }
  }
}
if (!/^[0-9a-f]{12}$/.test(ticket || '')) die('票据须为12位小写十六进制');
if (typeof task !== 'string' || !task.length) fail('缺少完整任务，不能只凭存在同号票据判通过。');
let rows;
try { rows = loadLedger().filter(row => row.ticket === ticket); }
catch { fail('账本不可读；不回显文件内容。'); }
if (!rows.length) fail('账本无此记录；可能未记录、已清除、抄错或票据不实，不能单独证明未运行。');
if (rows.length !== 1) fail('票据对应多条记录，无法唯一核对。');
const row = rows[0];
if (row.schemaVersion !== undefined && row.schemaVersion !== 1 && row.schemaVersion !== 2) fail('不支持的账本版本。');
if (row.schemaVersion === 2) {
  if (typeof row.taskHash !== 'string' || !/^[0-9a-f]{64}$/.test(row.taskHash)) fail('任务摘要缺失或格式错误。');
  const digest = crypto.createHash('sha256').update(task).digest('hex');
  if (digest !== row.taskHash) {
    if (normalizedTask === undefined || crypto.createHash('sha256').update(normalizedTask).digest('hex') !== row.taskHash) {
      fail('完整任务与账本摘要不符；未输出任一任务原文。');
    }
    console.log('⚠️ 报告经 CRLF→LF 换行规范化后摘要对应，不保证文件中的任务原字节相同；需严格核对请用 --ticket 与 --task。');
  }
  console.log('✅ 完整任务摘要与唯一账本票据对应（SHA-256，无密钥，不是匿名化或防伪签名）。');
} else {
  if (Object.hasOwn(row, 'taskHash')) fail('账本版本与任务摘要字段不符。');
  if (typeof row.task !== 'string' || !row.task.length || row.task !== task.slice(0, 60)) fail('旧账本任务前缀不符或不足；未输出任务原文。');
  console.log('⚠️ 旧账本仅核对前60字符，无法区分同前缀任务，不提供完整任务对应保证。');
}
console.log('✅ 验票通过：只核对上述新/旧记录的任务对应范围，不证明引擎执行未被伪造、验证器执行或结果正确。');
