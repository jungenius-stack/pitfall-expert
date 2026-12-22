/**
 * pitfall-expert dsh 插件（Cordis 函数形式）
 *
 * API 依据（2026-10-14 拉取 deepseek-ai/deepseek-harness 官方仓库文档核验）：
 *   - 插件 = 导出 apply(ctx) 的模块（官方示例为 TS；此处用 .mjs，任何 Node loader 均可加载）
 *   - ctx.on('tools/pre-execute', async (exec, next) => ({ kind:'deny', reason }) | next())
 *   - ctx.tools.register(defineTool({...})) 注册面向模型的工具
 *   - cordis.yml 以 insert 覆盖层注册，插件路径必须绝对路径
 *
 * 注意：dsh 为 developer preview（官方明示会有破坏性变更），本插件对 API 形状做防御式读取，
 * 官方 API 变更时优先坏在"放行+告警"，不坏在"误拦"。
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decide, resolveEngineDir } from './decide.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const name = 'pitfall-expert';

export async function apply(ctx, config) {
  // 配置优先级：cordis config（常驻注册用，见 cordis.patch.yml）> 环境变量 > 默认
  const cfg = (config && typeof config === 'object') ? config : {};
  const mode = cfg.mode || process.env.PITFALL_HOOK_MODE || 'report';
  const tier = cfg.tier || process.env.PITFALL_HOOK_TIER || 'quick';
  const log = cfg.log === true;
  const logger = (ctx.logger && typeof ctx.logger.info === 'function') ? ctx.logger : console;

  logger.info(`[pitfall-expert] dsh 插件加载（mode=${mode}, tier=${tier}${log ? ', log=on' : ''}）`);

  const engineDir = resolveEngineDir();
  if (!engineDir) {
    // 引擎缺失：告警但继续注册门禁——fail-open 的正确形态是"门禁在场但放行"，
    // 不是"门禁缺席"（方法论 5.5：门控失效必须显式，且不得被理解为没有坑）
    logger.warn('[pitfall-expert] 未找到引擎，暂时无法扫描或拦截。请把 PITFALL_ENGINE_DIR 指向包含 src/scanner.js 的目录。');
  }

  // ---- 1. 门禁：tools/pre-execute 瀑布式拦截（官方核验形状）----
  if (typeof ctx.on === 'function') {
    ctx.on('tools/pre-execute', async (exec, next) => {
      let d;
      try {
        d = await decide(exec, { mode, tier, log });
      } catch (e) {
        // fail-open：门控自身故障不阻塞工作流，但显式披露（方法论 5.5）
        logger.warn(`[pitfall-expert] 扫描失败，没有生成报告，也没有拦下这次调用。原因：${e && e.message}。请核对操作目标后再单独扫描。`);
        return typeof next === 'function' ? next() : { kind: 'allow' };
      }
      if (d.action === 'deny') {
        return { kind: 'deny', reason: d.report ? `${d.reason}\n\n${d.report}` : d.reason };
      }
      if (d.warn) {
        logger.warn(`[pitfall-expert] ${d.warn}`);
      }
      if (d.report) {
        logger.info(`[pitfall-expert] 这次调用没有被拦下。扫描报告如下。\n${d.report}`);
      }
      if (d.degraded) {
        logger.warn(`[pitfall-expert] ${d.reason}`);
      }
      return typeof next === 'function' ? next() : { kind: 'allow' };
    });
    logger.info('[pitfall-expert] 已注册 tools/pre-execute 门禁');
  } else {
    logger.warn('[pitfall-expert] 这个 dsh 版本没有提供调用前的拦截接口。本插件没有启用门禁，接法见 dsh-plugin/hooks-bridge/README.md。');
  }

  // ---- 2. 工具：pitfall_scan（面向模型的显式扫描；defineTool 动态加载，缺失则跳过）----
  if (ctx.tools && typeof ctx.tools.register === 'function') {
    try {
      const toolsMod = await import('@deepseek-ai/dsh-tools');
      const defineTool = toolsMod.defineTool || (toolsMod.default && toolsMod.default.defineTool);
      if (typeof defineTool === 'function') {
        ctx.tools.register(defineTool({
          name: 'pitfall_scan',
          description: '动手前用任务描述查本地卡库，看看应该先核对什么。扫描不会执行检查，也不会读取你的目标环境。',
          parameters: {
            task: { type: 'string', required: true, description: '待执行任务的自然语言描述' },
            tier: { type: 'string', description: '默认 quick。命中不可逆动作线索就用 deep。standard 只供旧调用兼容。' }
          },
          output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }]
          },
          async execute(args) {
            const task = String(args.task || '').trim();
            if (task.length < 4) return '还没开始扫描。请用一句话写清准备做什么。';
            try {
              const { scan } = await import(pathToFileURL(path.join(engineDir, 'src', 'scanner.js')).href);
              const { buildReport } = await import(pathToFileURL(path.join(engineDir, 'src', 'report.js')).href);
              const tierArg = ['quick', 'standard', 'deep'].includes(args.tier) ? args.tier : tier;
              return buildReport(scan(task, { tier: tierArg, domain: 'auto' }));
            } catch (e) {
              return `扫描失败，这次没有生成报告。原因：${e.message}。请检查引擎目录后重试。`;
            }
          }
        }));
        logger.info('[pitfall-expert] 已注册工具 pitfall_scan');
      }
    } catch (e) {
      // dsh-tools 不可用（如在仓库外单独测试）——门禁仍然有效，工具跳过
      logger.info(`[pitfall-expert] pitfall_scan 未启用。请检查 dsh 的工具组件 @deepseek-ai/dsh-tools。原因：${e && e.message}`);
    }
  }
}

export default { name, apply };
