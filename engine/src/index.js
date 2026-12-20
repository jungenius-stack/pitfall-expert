#!/usr/bin/env node
'use strict';
/**
 * pitfall-expert-engine — MCP server 入口（stdio）
 * 工具：scan_task —— AI 任务执行前的系统性风险预判
 * 架构位置：混合三层中的“核”（MCP server 为核，skill 为壳，hook 为闸）
 */

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  CallToolRequestSchema,
  ListToolsRequestSchema
} = require('@modelcontextprotocol/sdk/types.js');
const { scan, DOMAINS } = require('./scanner');
const { buildReport } = require('./report');
const { version: engineVersion } = require('../package.json');

const server = new Server(
  { name: 'pitfall-expert-engine', version: engineVersion },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{
    name: 'scan_task',
    // 能力注解（MCP 2025-06 规范）：客户端据此决定调用前是否需确认。
    // 逐条与默认行为对齐（2026-11-19）：
    //   readOnlyHint    —— false：默认追加本机命中账本，不是零写入工具
    //   destructiveHint —— false：不删除/覆盖旧记录
    //   idempotentHint  —— false：每次追加新记录，报告时间/票据也可能不同
    //   openWorldHint   —— false：匹配只读本地卡库，不发网络请求
    // 关闭账本可减少副作用，但注解按默认行为保守声明，不能假称始终只读。
    annotations: {
      title: '任务前风险扫描（踩坑预检）',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    description: '踩坑专家扫描引擎：在 AI 执行任务之前，对该任务做系统性风险预判。' +
      '按领域坑卡库逐条对照，输出三块内容：查过什么（本次为空，引擎不跑检查）、需要你查什么（按字面筛出的候选）、这次看不到什么（盲区），外加一份待执行的检查清单。' +
      '卡库覆盖五域：代码、数学、调研/决策、Agent 安全、科学/ML（旧 strategy/creative 已退役归档）；' +
      '没有坑卡的领域（决策/战略、元任务）会在「这次看不到什么」里明说。' +
      '当用户要求“踩坑/避坑/预判风险/动手前先查坑/premortem”，或任何任务执行前的风险审查场景时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        task: {
          type: 'string',
          description: '待执行任务的自然语言描述（越具体，坑卡匹配越准）'
        },
        domain: {
          type: 'string',
          enum: ['auto', ...Object.keys(DOMAINS)],
          default: 'auto',
          description: '任务领域；auto = 自动判定。已建卡五域：code/math/research-decision/agent-security/' +
            'science（旧 strategy→research-decision、creative→science 别名仍认）。未建卡领域（decision/meta）也可指定，' +
            '此时本域无卡可对照，会在「这次看不到什么」里明说'
        },
        tier: {
          type: 'string',
          enum: ['quick', 'standard', 'deep'],
          default: 'quick',
          description: '扫描深度（两档运行时）：quick=快速过一遍（默认，只列候选，不给检查办法）；deep=深审（报告+待执行检查清单+风险排序和对抗追问）；standard=旧兼容入口（保留旧标准档行为，不建议新调用方使用）'
        },
        cards_dir: {
          type: 'string',
          description: '坑卡目录路径，默认为仓库 cards/ 目录'
        },
        lang: {
          type: 'string',
          enum: ['zh', 'en'],
          default: 'zh',
          description: 'Report language hint. zh (default) = header as-is. en = prepend an ' +
            'English field-glossary so non-Chinese speakers can locate the verified / ' +
            'unverified / blind-spot sections. Card bodies stay Chinese because the ' +
            '110-card library is written in Chinese.'
        }
      },
      required: ['task']
    }
  }, {
    name: 'record_outcome',
    annotations: {
      title: '记录扫描结果账（saved/false-alarm/false-verified/missed）',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    description: '记录一次扫描的后续结果（结果账 outcomes.jsonl，本机）：saved=真拦住了事；false-alarm=误报；false-verified=把没查的说成查过；missed=漏报。saved/false-verified 必须绑证据（cmd/expect/output/exit_code），落 16 位指纹。不存任务原文；PITFALL_LEDGER=off 时不写。',
    inputSchema: {
      type: 'object',
      properties: {
        ticket: { type: 'string', description: '扫描报告的 12 位运行票据' },
        verdict: { type: 'string', enum: ['saved', 'false-alarm', 'false-verified', 'missed'] },
        note: { type: 'string', description: '可选注记（≤200 字）' },
        cmd: { type: 'string', description: 'saved/false-verified 必填：复现那条检查的命令' },
        expect: { type: 'string', description: '预期输出（可选）' },
        output: { type: 'string', description: 'saved/false-verified 必填：实际输出（不要放凭据）' },
        exit_code: { type: 'number', description: 'saved/false-verified 必填：命令退出码' }
      },
      required: ['ticket', 'verdict']
    }
  }]
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const args = (req.params && req.params.arguments) || {};
  if (req.params && req.params.name === 'record_outcome') {
    const { recordOutcome } = require('./scanner');
    const r = recordOutcome(args.ticket, args.verdict, args.note, { cmd: args.cmd, expect: args.expect, output: args.output, exitCode: args.exit_code });
    if (!r.ok) return { content: [{ type: 'text', text: `结果未记录：${r.error}` }], isError: true };
    return { content: [{ type: 'text', text: `已记录结果：${args.ticket} → ${r.verdict}${r.updated ? '（覆盖旧结果）' : ''}${r.fingerprint ? ` · 指纹 ${r.fingerprint}` : ''}` }] };
  }
  const { task, domain = 'auto', cards_dir, lang = 'zh' } = args;
  // tier 不能给默认值再往下传：MCP 的 schema 默认值只有客户端会填，
  // 若这里兜成 'quick' 或 'standard'，引擎会把「没人指定」记成「调用方显式指定」；
  // 不传 tier 时引擎按 DEFAULT_TIER=quick 处理。
  const tier = args.tier;

  // grill-me：需求是糊的 → 立刻退回（方法论 SOP 第 1 步）
  if (!task || typeof task !== 'string' || task.trim().length < 4) {
    return {
      content: [{ type: 'text', text: '错误：task 为空或过短——需求是糊的，按方法论 SOP 第 1 步退回：请补充任务的具体内容、验收标准与边界条件。' }],
      isError: true
    };
  }

  try {
    const result = scan(task.trim(), { domain, tier, cardsDir: cards_dir, source: 'mcp' });
    result.lang = lang === 'en' ? 'en' : 'zh';
    return { content: [{ type: 'text', text: buildReport(result) }] };
  } catch (e) {
    // 诚实架构：引擎故障本身必须显式披露，不得静默放行
    return {
      content: [{ type: 'text', text: `扫描失败：${e.message}\n\n按诚实架构披露：本次未产出任何风险报告，故障原因如上。不得将此失败理解为“没有坑”。` }],
      isError: true
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[pitfall-expert] engine v${engineVersion} ready (stdio)`);
}

main().catch(e => {
  console.error('[pitfall-expert] fatal:', e);
  process.exit(1);
});
