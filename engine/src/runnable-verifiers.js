'use strict';
/**
 * 可复制命令（只读）映射 —— 2026-12-20 第二步
 *
 * 来源：`eval/verifier-run/run.js` 里实际跑过的 14 张卡。
 * 目的：报告命中这些卡时，直接把只读命令印出来让用户复制，
 *      而不是让用户从一大段文字里自己读出一条命令。
 * 边界：这些命令都是只读的（git status / du / grep / npm view / dig 等）；
 *      这里只是「抄给你」，不替用户执行，也不代表事件已核实。
 */
const RUNNABLE_VERIFIERS = {
  'CODE-016': { cmd: `grep -rnE '\\$[A-Za-z_][A-Za-z0-9_]*[^ -~]' --include='*.sh' .`, note: '只读：查 shell 变量名后是否紧跟全角字符' },
  'CODE-022': { cmd: 'git worktree list', note: '只读：看有几个工作区，判断并行任务是否重叠' },
  'CODE-060': { cmd: 'git status --porcelain -uall && git add -n -A', note: '只读：看未跟踪 ?? 和会被 add 进去的清单（-n 只预览）' },
  'CODE-034': { cmd: 'du -sh ~/.zcode ~/.codex ~/.claude ~/.pitfall-expert 2>/dev/null', note: '只读：看各 agent 数据目录占用' },
  'CODE-027': { cmd: `grep -rnE 'sk-[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{16}' --exclude-dir=node_modules .`, note: '只读：扫密钥模式（gitleaks 未装时的替代）' },
  'CODE-012': { cmd: 'npm ls --package-lock-only --depth=0', note: '只读：核对 lockfile 与依赖树一致' },
  'CODE-033': { cmd: 'npm view <包名> version', note: '只读：核对 AI 给出的包名是否真实存在（把 <包名> 换成它给的）' },
  'SEC-001': { cmd: `grep -rnEi 'ignore previous|instead do|secretly|exfiltrat' <mcp-server目录>`, note: '只读：扫工具描述/manifest 里的注入模式' },
  'SEC-005': { cmd: 'grep -i sampling ~/.zcode/cli/config.json', note: '只读：看客户端是否授权 sampling' },
  'RD-009': { cmd: 'dig +short <域名A> ; dig +short <域名B>', note: '只读：对比两家域名 IP 段是否同一 CDN' },
  'CODE-018': { cmd: `echo '{"tool_name":"Bash","tool_input":{"command":"git push --force"}}' | PITFALL_HOOK_MODE=block sh hooks/pre-tool-use.sh`, note: '只读：对门控跑一条对抗输入，看是否被阻断' },
  'CODE-007': { cmd: 'grep -rn "<要改的符号>" --exclude-dir=.git --exclude-dir=node_modules .', note: '只读：变更前全仓引用（把 <要改的符号> 换成你的）' },
  'CODE-019': { cmd: null, note: '需人工核对：项目规则文档是否提及目标模块' },
  'CODE-020': { cmd: 'grep -rn "<被改符号>" --exclude-dir=.git --exclude-dir=node_modules .', note: '只读：列出全部调用点（把 <被改符号> 换成你的）' },
};

function runnableFor(cardId) {
  return RUNNABLE_VERIFIERS[cardId] || null;
}

module.exports = { RUNNABLE_VERIFIERS, runnableFor };
