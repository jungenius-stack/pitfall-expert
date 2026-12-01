#!/bin/sh
# 本机全 agent 满血安装 / 刷新（2026-12-01）
#
# 和 sync-all-agents.sh 的区别：
#   sync-all-agents.sh  —— 只同步 skills 目录（SKILL.md + references + cards），**不带引擎**
#   本脚本           —— 每个端都装「对它有意义的全部」：引擎 + 卡库 + hooks/dsh-plugin/MCP SDK 按需
#
# 为什么按需而不是无脑全塞：
#   实测本机 9 端里只有 Qoder 配了 mcpServers（MCP SDK 28MB 只对它有意义）；
#   没有任何一端配了 hook 机制（WorkBuddy 的 "hook" 字样是 webhook 和 .githooks，不是 hook）。
#   无脑塞 9×28MB = 252MB，其中 8 份永远用不上，只会让后续升级变慢、排查变难。
#
# 用法：sh tools/install-all-agents-full.sh [--check]
# 退出码：0=全部到位；1=有失败项（逐项打印）

set -u

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILL_SRC="$REPO_ROOT/skills/pitfall-expert"
CARDS_SRC="$REPO_ROOT/cards"
ENGINE_SRC="$REPO_ROOT/engine"
NAME="pitfall-expert"
CHECK_ONLY="${1:-}"

fail() { printf '[FAIL] %s\n' "$*"; FAIL=1; }
pass() { printf '  [PASS] %s\n' "$*"; }
FAIL=0

[ -f "$SKILL_SRC/SKILL.md" ] || { echo "缺技能源"; exit 1; }
[ -d "$CARDS_SRC" ] || { echo "缺卡库"; exit 1; }

VER=$(node -p "require('$SKILL_SRC/manifest.json').version")
printf '\n== 本机全 agent 满血安装 v%s ==\n\n' "$VER"

# 目标清单：路径 | 需要 hooks | 需要 dsh-plugin | 需要 MCP SDK
# 依据见文件头注释（每一条都是实测过的）
install_one() {
  TARGET="$1"; NEED_DSH="$2"; NEED_MCP="$3"; LABEL="$4"
  DEST="$TARGET/$NAME"

  if [ "$CHECK_ONLY" = "--check" ]; then
    if [ -d "$DEST" ]; then
      v=$(grep -m1 '^  version:' "$DEST/SKILL.md" 2>/dev/null | sed 's/.*: //')
      n=$(find "$DEST" -type f 2>/dev/null | wc -l | tr -d ' ')
      mcp=$([ -d "$DEST/engine/node_modules/@modelcontextprotocol" ] && echo 有 || echo 无)
      printf '  %-14s v%s / %s 文件 / MCP%s\n' "$LABEL" "${v:-?}" "$n" "$mcp"
    else
      printf '  %-14s 未装\n' "$LABEL"
    fi
    return 0
  fi

  [ -d "$TARGET" ] || { pass "${LABEL}：目录不存在，跳过"; return 0; }

  BEGIN_TIME=$(date +%s)

  # 备份旧版（如果有）
  if [ -d "$DEST" ]; then
    BK="$TARGET/.backup"
    mkdir -p "$BK"
    mv "$DEST" "$BK/$NAME-$(date +%Y%m%d-%H%M%S)" 2>/dev/null || fail "${LABEL}：旧版备份失败"
  fi

  mkdir -p "$DEST" || { fail "${LABEL}：建目录失败"; return 1; }

  # ── 技能层 ──
  cp -R "$SKILL_SRC/SKILL.md" "$DEST/" 2>/dev/null || { fail "${LABEL}：SKILL.md 复制失败"; return 1; }
  cp "$SKILL_SRC/manifest.json" "$DEST/" 2>/dev/null
  for d in references scripts tests; do
    [ -d "$SKILL_SRC/$d" ] && cp -R "$SKILL_SRC/$d" "$DEST/"
  done

  # ── 卡库 ──
  cp -R "$CARDS_SRC" "$DEST/cards"

  # ── 引擎（必需：所有端都要能跑 CLI）──
  mkdir -p "$DEST/engine"
  cp -R "$ENGINE_SRC/src" "$DEST/engine/src"
  cp "$ENGINE_SRC/package.json" "$DEST/engine/"
  cp "$ENGINE_SRC/package-lock.json" "$DEST/engine/" 2>/dev/null || true
  cp "$ENGINE_SRC/README.md" "$DEST/engine/" 2>/dev/null || true
  mkdir -p "$DEST/engine/node_modules"
  cp -R "$ENGINE_SRC/node_modules/js-yaml"  "$DEST/engine/node_modules/" 2>/dev/null || fail "${LABEL}：js-yaml 缺失"
  cp -R "$ENGINE_SRC/node_modules/argparse" "$DEST/engine/node_modules/" 2>/dev/null || true

  # ── MCP SDK（按需：只有配了 mcpServers 的端）──
  if [ "$NEED_MCP" = "yes" ]; then
    cp -R "$ENGINE_SRC/node_modules/@modelcontextprotocol" "$DEST/engine/node_modules/" 2>/dev/null || { fail "${LABEL}：MCP SDK 复制失败"; return 1; }
    # MCP SDK 的传递依赖
    for dep in zod zod-to-json-schema hono eventsource eventsource-parser pkce-challenge cross-spawn ajv ajv-formats express; do
      [ -d "$ENGINE_SRC/node_modules/$dep" ] && cp -R "$ENGINE_SRC/node_modules/$dep" "$DEST/engine/node_modules/" 2>/dev/null
    done
  fi

  # ── hooks（按需）──
  if [ "$NEED_DSH" = "dsh" ] && [ -d "$REPO_ROOT/dsh-plugin" ]; then
    cp -R "$REPO_ROOT/dsh-plugin" "$DEST/dsh-plugin"
  fi

  # hooks 目前没有任何一端支持（实测），所以统一带上，用户以后接 Claude Code 时不用再找
  if [ -d "$REPO_ROOT/hooks" ]; then
    cp -R "$REPO_ROOT/hooks" "$DEST/hooks"
    chmod +x "$DEST/hooks"/*.sh 2>/dev/null
  fi
  chmod +x "$DEST/scripts"/*.sh 2>/dev/null

  # ── 校验：引擎必须能读卡 ──
  N=$(node -e "
try{const{loadCards}=require('$DEST/engine/src/scanner.js');const r=loadCards('$DEST/cards');
if(r.errors.length)process.exit(1);console.log(r.cards.length)}catch(e){process.exit(1)}" 2>/dev/null)
  if [ -z "$N" ]; then
    fail "${LABEL}：引擎读不出卡库"
    return 1
  fi

  COST=$(( $(date +%s) - BEGIN_TIME ))
  FSIZE=$(du -sh "$DEST" 2>/dev/null | awk '{print $1}')
  pass "${LABEL}：v$VER / ${N} 卡 / ${FSIZE} / ${COST}s"
}

printf '安装中...\n'
install_one "$HOME/.agents/skills"                         "no"  "no"  "ZCode/.agents"
install_one "$HOME/.claude/skills"                         "no"  "no"  "Claude Code"
install_one "$HOME/.codex/skills"                          "no"  "no"  "Codex"
install_one "$HOME/.dsh/skills"                            "dsh" "no"  "DeepSeek harness"
install_one "$HOME/.workbuddy/skills"                      "no"  "no"  "WorkBuddy 中国版"
install_one "$HOME/.workbuddy-ai/skills"                   "no"  "no"  "WorkBuddy 国际版"
install_one "$HOME/.agnes/skills"                          "no"  "no"  "Agnes"
install_one "$HOME/.qoder/skills"                          "no"  "yes" "Qoder（带 MCP SDK）"
install_one "$HOME/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/.user_skills" "no" "no" "豆包"

printf '\n'
[ "$FAIL" -eq 0 ] && echo "== 全部到位 ==" || echo "== 有失败项（见上）=="
exit $FAIL
