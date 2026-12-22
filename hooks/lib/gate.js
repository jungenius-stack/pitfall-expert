#!/usr/bin/env node
'use strict';
/**
 * pitfall-expert hook 门控核心
 * 用法：node gate.js <PreToolUse|UserPromptSubmit>  （hook JSON 从 stdin 进）
 *
 * 事件语义（经 2026-10-14 官方文档核验）：
 *   - UserPromptSubmit：stdout 纯文本追加进模型上下文（本事件用于"值班注入"）
 *   - PreToolUse：exit 0=放行；exit 2=阻断且 stderr 回给模型（本事件用于"高危拦截"）
 *
 * 模式（环境变量）：
 *   PITFALL_HOOK_MODE=report（默认）先报告后放行；=block 硬规则命中才拦
 *   PITFALL_HOOK_TIER=quick|standard|deep（默认 quick，控制时延）
 *   PITFALL_HOOK_DISABLE=1 总开关（kill switch）
 *   PITFALL_ENGINE_DIR 指向 engine/（默认相对本文件定位）
 *   PITFALL_HOOK_LOG=1 选开拦截日志（默认关；与默认开启的引擎命中账本独立）
 *   PITFALL_HOOK_LOG_FILE 日志路径（默认 ~/.pitfall-expert/hook-log.jsonl；仅供测试/自用观察）
 *
 * v0.7.8 分级语义（元坑⑳「少而重」）：
 *   hard —— 坑卡 intercept 确定性规则命中 → block 模式 exit 2；report 模式 🔴 标注放行
 *   soft —— 软规则命中 或 扫描型高危卡（S≥4 且 O≥3，词面匹配）→ 一律放行 + 显著警告
 *   阻断必须可解释「拦了哪条规则」；词面匹配不配阻断权。
 *
 * 设计纪律：门控自身也是会失效的一层（方法论 5.5）——
 * 输入解析失败/引擎缺失/规则表构建失败一律 fail-open 放行，绝不让门控成为阻塞源；
 * 但引擎扫描失败会显式输出披露，不允许被理解为"没有坑"。
 * 规则构建/判定/跳过启发式收敛在 engine/src/gate-core.cjs，与 dsh 插件共用一处。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const event = process.argv[2] || 'PreToolUse';
const engineDir = process.env.PITFALL_ENGINE_DIR || path.resolve(__dirname, '../../engine');
const mode = process.env.PITFALL_HOOK_MODE || 'report';
const tier = process.env.PITFALL_HOOK_TIER || 'quick';

if (process.env.PITFALL_HOOK_DISABLE === '1') process.exit(0);

let gate;
try {
  gate = require(path.join(engineDir, 'src/gate-core.cjs'));
} catch (error) {
  if (mode !== 'shadow') {
    const status = event === 'UserPromptSubmit' ? '' : '这次调用没有被拦下。';
    emit(`踩坑专家没能启动扫描。${status}请检查引擎目录 ${engineDir}。原因：${error.message}`);
  }
  process.exit(0);
}
const { extractTask, buildInterceptRules, decideRules, highRiskCards, ruleNotice } = gate;

function loadScanner() {
  const scanner = require(path.join(engineDir, 'src/scanner'));
  const { buildReport } = require(path.join(engineDir, 'src/report'));
  return { scan: scanner.scan, loadCards: scanner.loadCards, detectIrreversibleHints: scanner.detectIrreversibleHints, buildReport };
}

/** 拦截规则表：从卡库构建（fail-open：构建失败=无规则拦截） */
function loadRules() {
  try {
    const { loadCards } = loadScanner();
    return buildInterceptRules(loadCards().cards).rules;
  } catch (_) { return []; }
}

/** 选开日志（PITFALL_HOOK_LOG=1）：本地 JSONL，只记非跳过决策；失败绝不影响放行 */
function appendLog(entry) {
  if (process.env.PITFALL_HOOK_LOG !== '1') return;
  try {
    const file = process.env.PITFALL_HOOK_LOG_FILE || path.join(os.homedir(), '.pitfall-expert', 'hook-log.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(entry) + '\n');
  } catch (_) { /* 日志失败静默——门不得成为阻塞源 */ }
}

function emit(text) { process.stdout.write(text + '\n'); }

function toolNameOf(json) {
  return json && (json.name || json.tool || json.tool_name || json.toolName) || '';
}

function main(json) {
  if (event === 'UserPromptSubmit') {
    if (mode === 'shadow') process.exit(0);
    const prompt = String(json.prompt || json.user_prompt || '').trim();
    if (prompt.length < 4) { process.exit(0); }
    let report;
    try {
      const { scan, detectIrreversibleHints, buildReport } = loadScanner();
      if (!detectIrreversibleHints(prompt.slice(0, 2000)).length) process.exit(0);
      report = buildReport(scan(prompt.slice(0, 2000), { tier, domain: 'auto', source: 'hook' }));
    } catch (e) {
      emit(`踩坑专家没能生成扫描报告。原因：${e.message}。请检查引擎目录，再单独重试扫描。`);
      process.exit(0);
    }
    emit(report);
    process.exit(0);
  }

  // PreToolUse
  // shadow 模式（2026-12-20 借鉴 ratchet）：只记不拦不打印——用来量「本来会拦多少次、谁在看」
  if (mode === 'shadow') {
    try {
      const rules = loadRules();
      const d = decideRules(json, rules);
      const ext = extractTask(json);
      const cards = [...new Set((d.hits || []).map(h => h.cardId))];
      const file = process.env.PITFALL_HOOK_SHADOW_FILE || path.join(os.homedir(), '.pitfall-expert', 'hook-shadow.jsonl');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), event, mode, decision: d.decision, cards, tool: toolNameOf(json), input: String(ext.task || '').slice(0, 200) }) + '\n');
    } catch (_) { /* shadow 永不阻塞、永不报错 */ }
    process.exit(0);
  }

  // 顺序纪律（CODE-018）：确定性规则判定必须先于跳过启发式——git push --force 首词是 git
  const rules = loadRules();
  const d = decideRules(json, rules);
  const ext = extractTask(json);
  const tool = toolNameOf(json);
  const digest = String(ext.task || '').slice(0, 200); // 输入摘要（任务文本前 200 字符）

  // 硬规则：block 模式阻断；report 模式 🔴 标注放行
  // 文案按护栏研究（2026-12-19）：具体异常 + 后果 + 行动（三要素；该研究标注为未验证推论，但成本低）
  if (d.decision === 'block') {
    const cards = [...new Set(d.hits.filter(h => h.tier === 'hard').map(h => h.cardId))];
    if (mode === 'block') {
      appendLog({ ts: new Date().toISOString(), event, mode, decision: 'hard_block', tool, rules: cards, input: digest });
      process.stderr.write(ruleNotice(cards, true) + '\n');
      process.exit(2);
    }
    appendLog({ ts: new Date().toISOString(), event, mode, decision: 'hard_warn', tool, rules: cards, input: digest });
    emit(ruleNotice(cards, false, true));
  }

  // 琐碎命令跳过前，软规则警告必须先浮出（echo x > .env 首词是 echo——警告不能被跳过启发式吞掉）
  const softRuleCards = [...new Set(d.hits.filter(h => h.tier === 'soft').map(h => h.cardId))];
  if (ext.skip) {
    if (softRuleCards.length > 0) {
      appendLog({ ts: new Date().toISOString(), event, mode, decision: 'soft_warn', tool, rules: softRuleCards, cards: [], input: digest });
      process.stderr.write(ruleNotice(softRuleCards) + '\n');
    }
    process.exit(0);
  }

  let report;
  let result;
  try {
    const { scan, detectIrreversibleHints, buildReport } = loadScanner();
    if (!d.decision && (d.channel !== 'Bash' || !detectIrreversibleHints(ext.task).length)) process.exit(0);
    result = scan(ext.task, { tier, domain: 'auto', source: 'hook' });
    report = buildReport(result); // 只扫一次（v0.7.8 前的 block 路径扫两遍）
  } catch (e) {
    appendLog({ ts: new Date().toISOString(), event, mode, decision: 'error', tool, input: digest });
    emit(`踩坑专家扫描失败，没有生成报告，也没有拦下这次调用。原因：${e.message}。请先核对操作目标，再单独扫描一次。`);
    process.exit(0); // fail-open：门控故障不阻塞工作流，但显式披露
  }

  // 软警告分级（元坑⑳实测教训：一份普通文档可命中 9 张词面高危卡——stderr 只留给确定性规则）：
  //   stderr 警告 = 仅软规则命中（可解释「哪条规则」）；词面高危卡回报告正文，block 模式加一行 stdout 提示
  const high = highRiskCards(result);
  if (softRuleCards.length > 0) {
    appendLog({
      ts: new Date().toISOString(), event, mode, decision: 'soft_warn', tool,
      rules: softRuleCards, cards: high.map(s => s.card.id), input: digest
    });
    process.stderr.write(ruleNotice(softRuleCards) + '\n');
  } else {
    appendLog({ ts: new Date().toISOString(), event, mode, decision: 'pass', tool, cards: high.map(s => s.card.id), input: digest });
  }
  if (mode === 'block' && high.length > 0) {
    emit(`描述里有 ${high.length} 条待查线索，见下方报告。`);
  }

  if (d.decision !== 'block') emit('踩坑专家没有拦下这次调用。');
  emit('');
  emit(report);
  process.exit(0);
}

let input = '';
process.stdin.on('data', d => { input += d; if (input.length > 1e6) process.exit(0); });
process.stdin.on('end', () => {
  try { main(JSON.parse(input)); } catch (_) { process.exit(0); } // 输入异常→fail-open
});
process.stdin.resume();
