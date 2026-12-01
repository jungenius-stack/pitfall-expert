#!/bin/sh
# 本机副本一致性检查（2026-12-01 从 selfcheck.sh 拆出来）
#
# 为什么拆：这段检查的是「作者自己电脑上装了哪些端、装的是不是旧版」，
# 属于仓库维护者的运维动作。它此前写在 selfcheck.sh 里，而 selfcheck.sh
# 是**随 npm 包发出去**的——于是外部用户装上包以后，跑自检会看到一串
# 我们自己机器上才有的目录（豆包、WorkBuddy 国际版、agnes），还会被提示
# 「重跑 sync-all-agents.sh」，而那个脚本根本不在包里。
#
# 判据：谁需要看这份报告，谁就在仓库里跑。仓库有 tools/ 目录，包没有。
#
# 用法：sh tools/check-copies.sh     （在仓库任意位置运行）
# 退出码：0=副本齐或本机无副本；1=有漂移/缺失

set -u

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILL_SRC="$REPO_ROOT/skills/pitfall-expert/SKILL.md"
SKILL_VERSION=$(grep -m1 '^  version:' "$SKILL_SRC" | sed 's/^  version:[[:space:]]*//')

fail() { echo "[FAIL] $1"; FAIL=1; }
pass() { echo "[PASS] $1"; }
FAIL=0

# 目标清单必须与 sync-all-agents.sh 的 TARGET_SKILL_DIRS 同源
# （元坑⑲：两处硬编码=两个漂移面，本行已三次发作；engine/test/selfcheck-copies.test.js 会比对两者）
COPY_FOUND=0
COPY_BAD=0
for cdir in "$HOME/.agents/skills/pitfall-expert" "$HOME/.claude/skills/pitfall-expert" "$HOME/.workbuddy/skills/pitfall-expert" "$HOME/.workbuddy-ai/skills/pitfall-expert" "$HOME/.dsh/skills/pitfall-expert" "$HOME/.codex/skills/pitfall-expert" "$HOME/.agnes/skills/pitfall-expert" "$HOME/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/.user_skills/pitfall-expert"; do
  [ -d "$cdir" ] || continue
  COPY_FOUND=$((COPY_FOUND + 1))
  if [ ! -f "$cdir/SKILL.md" ]; then
    fail "副本缺失：${cdir}/SKILL.md（已装目录不完整，不能当作未安装跳过）"
    COPY_BAD=1
    continue
  fi
  if [ -f "$SKILL_SRC" ] && command -v shasum >/dev/null 2>&1; then
    # 仓库环境：整文件比对（内容盲区关闭）
    if [ "$(shasum "$cdir/SKILL.md" | cut -d' ' -f1)" != "$(shasum "$SKILL_SRC" | cut -d' ' -f1)" ]; then
      fail "副本内容漂移：${cdir}/SKILL.md 与仓库源不一致——重跑 sync-all-agents.sh（version 相同内容旧也会被抓）"
      COPY_BAD=1
    fi
  else
    # 无 shasum 时降级：比 version 行
    CV=$(grep -m1 '^  version:' "$cdir/SKILL.md" 2>/dev/null | sed 's/^  version:[[:space:]]*//')
    if [ -n "${CV:-}" ] && [ "$CV" != "$SKILL_VERSION" ]; then
      fail "副本版本漂移：${cdir} 停在 ${CV} ≠ 仓库 ${SKILL_VERSION}——重跑 sync-all-agents.sh 刷新（元坑⑲：副本滞后静默发作）"
      COPY_BAD=1
    fi
  fi
done

if [ $COPY_FOUND -eq 0 ]; then
  pass "副本一致性：本机无已装副本，跳过"
elif [ $COPY_BAD -eq 0 ]; then
  if [ -f "$SKILL_SRC" ]; then
    pass "副本一致性：${COPY_FOUND} 个本机副本 SKILL.md 与仓库源逐字节一致（shasum）"
  else
    pass "副本一致性：${COPY_FOUND} 个本机副本全部 = ${SKILL_VERSION}"
  fi
fi

exit $FAIL
