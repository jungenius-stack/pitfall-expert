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
    description: '动手前把任务描述与本地卡库对照，找出值得先核对的线索。扫描不会执行检查，也不会读取目标环境。' +
      '适合用户说「先踩坑」「查坑」或需要核对一次收不回的操作时使用。卡库覆盖代码、数学、调研/决策、Agent 安全和科学/ML。',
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
          description: 'quick 默认给一屏建议。deep 给动手前的检查清单。standard 兼容旧调用。识别到不可逆动作时自动给深审。'
        },
        cards_dir: {
          type: 'string',
          description: '坑卡目录路径，默认为仓库 cards/ 目录'
        },
        lang: {
          type: 'string',
          enum: ['zh', 'en'],
          default: 'zh',
          description: '默认中文。en 在报告末尾加英文说明，卡片仍为中文。'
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
    description: '记录用户填报的扫描结果（本机 outcomes.jsonl）：saved=用户报告拦住了事；false-alarm=误报；false-verified=把没查的说成查过；missed=漏报。saved/false-verified 必须提供命中账本中的扫描票据和四项证据（cmd/expect/output/exit_code）。指纹只用于核对已保存的记录。不存任务原文；PITFALL_LEDGER=off 时不写。',
    inputSchema: {
      type: 'object',
      properties: {
        ticket: { type: 'string', description: '扫描报告的 12 位运行票据' },
        verdict: { type: 'string', enum: ['saved', 'false-alarm', 'false-verified', 'missed'] },
        note: { type: 'string', description: '可选注记（≤200 字）' },
        cmd: { type: 'string', description: 'saved/false-verified 必填：复现那条检查的命令' },
        expect: { type: 'string', description: 'saved/false-verified 必填：预期输出，可显式填空字符串' },
        output: { type: 'string', description: 'saved/false-verified 必填：实际输出，可显式填空字符串（不要放凭据）' },
        exit_code: { type: 'integer', description: 'saved/false-verified 必填：命令退出码' }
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
  // 引擎统一根据不可逆动作线索和请求档位定档。
  const tier = args.tier;

  // grill-me：需求是糊的 → 立刻退回（方法论 SOP 第 1 步）
  if (!task || typeof task !== 'string' || task.trim().length < 4) {
    return {
      content: [{ type: 'text', text: '还没开始扫描。请在 task 里用一句话写清准备做什么。' }],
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
      content: [{ type: 'text', text: `扫描失败，这次没有生成报告。原因：${e.message}\n请检查报错里提到的文件或参数，再用原任务重试。` }],
      isError: true
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[pitfall-expert] MCP 扫描服务已就绪（v${engineVersion}，stdio）。`);
}

main().catch(e => {
  console.error('[pitfall-expert] MCP 扫描服务没能启动。请检查启动配置后重试。', e);
  process.exit(1);
});
