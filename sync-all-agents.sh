#!/bin/sh
# pitfall-expert 全 agent 同步器（个人机版，install.sh 的超集；仓库是真源，本脚本只做分发）
# 用法：sh sync-all-agents.sh            同步（幂等；无漂移的目标零写入）
#       sh sync-all-agents.sh --check    只报告漂移，不写任何东西
# 组装规则与 install.sh 完全一致：skills/pitfall-expert/* + 仓库根 cards/ → 目标/pitfall-expert/cards/
# 新 agent 落地后：其家目录存在即自动纳入（TARGET_PARENTS 加一行）。
set -u

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
SKILL_SRC="$REPO_ROOT/skills/pitfall-expert"
CARDS_SRC="$REPO_ROOT/cards"
NAME="pitfall-expert"
CHECK_ONLY="${1:-}"
BACKUP_ROOT="${PITFALL_SYNC_BACKUP_ROOT:-$HOME/.pitfall-sync-backups}"
KEEP_BACKUPS=24

# 目标 = 父目录（agent 家目录）存在即同步其 skills/。映射依据见 docs/cases 与提交记录：
#   ~/.agents        ZCode（读此标准目录）
#   ~/.claude        Claude Code
#   ~/.dsh           DeepSeek harness（asar 证实扫 ~/.dsh/skills 与 ~/.agents/skills）
#   ~/.codex         codex
#   ~/.workbuddy     workbuddy 中国版（com.tencent.workbuddy.mac，renderer 5.8.3 ↔ app 5.8.3）
#   ~/.workbuddy-ai  workbuddy 国际版（com.workbuddy.workbuddy-ai，renderer 5.8.4 ↔ app 5.8.4）
#   ~/.agnes         Agnes code（agnesd 二进制原文：saves to ~/.agnes/skills，$name 调用）
#   豆包 agent_mode 用户自建区 .user_skills/（2026-11-02 实测：.skills 官方区会被云端对账整个删除，
#   .user_skills 两轮对账不删不改、被删后 30 秒自动恢复；路径含空格——列表必须按行读）
# 注意：~/Doubao/skills 是死目录（豆包自建后从未使用）；.skills 是官方区（手动副本会被云端删除），均不放
# 列表项 = 技能目录全路径（非父目录），豆包的 .skills 带点前缀由此直接表达
TARGET_SKILL_DIRS="$HOME/.agents/skills
$HOME/.claude/skills
$HOME/.dsh/skills
$HOME/.codex/skills
$HOME/.workbuddy/skills
$HOME/.workbuddy-ai/skills
$HOME/.agnes/skills
$HOME/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/.user_skills"

# ── 自动发现（2026-12-05 补，修「写死清单漏端」）──
#
# 事故：用户问「我电脑上所有 agent 都是最新的吗」，一查发现三处漏装——
#   ~/.qoder/skills（0.8.32）、~/.qoder-cn/skills（0.8.3）、
#   豆包 Default profile 的 .user_skills（0.8.2，旧了 31 个版本）。
# 根因：上面那份清单是写死的，新装的客户端、新的豆包 profile 一律覆盖不到。
# 这正是元坑⑲「两处硬编码 = 两个漂移面」：清单涨一次就要人记得改脚本。
#
# 现在改成双轨：已知端（上面那份，含特殊路径）+ 自动发现（下面这段）。
# 发现的判据是**该客户端的家目录存在且有 skills 子目录**——不猜客户端名，
# 只认「这个目录看起来是个技能落点」。
#
# 排除：备份目录、仓库自身、以及 .skills（豆包官方区，云端对账会整删，不该写）。
DISCOVERED=""
for parent in "$HOME/.qoder" "$HOME/.qoder-cn" "$HOME/.codex" "$HOME/.dsh" \
              "$HOME/.workbuddy" "$HOME/.workbuddy-ai" "$HOME/.agents" "$HOME/.claude" \
              "$HOME/.agnes" "$HOME/.cursor" "$HOME/.windsurf" "$HOME/.continue"; do
  [ -d "$parent/skills" ] && DISCOVERED="$DISCOVERED$parent/skills
"
done
# 豆包的每个 profile 都可能有独立的 .user_skills（Default / Profile 1 / Profile 3 …）
for prof in "$HOME/Library/Application Support/Doubao"/*/; do
  [ -d "${prof}.doubao/agent_mode/workspace/.user_skills" ] \
    && DISCOVERED="$DISCOVERED${prof}.doubao/agent_mode/workspace/.user_skills
"
done

# 合并去重：已知端优先，自动发现补漏
#
# 必须临时把 IFS 改成换行——豆包路径含空格（"Application Support/Doubao/Profile 1/…"），
# 用默认 IFS（空格/制表/换行）会让 `for d in $DISCOVERED` 把一个路径拆成三段，
# 然后 mkdir 去建 "/Users/m1/Library/Application" 这种半截目录（2026-12-05 实测踩到）。
OLD_IFS_D="$IFS"
IFS='
'
for d in $DISCOVERED; do
  [ -n "$d" ] || continue
  case "
$TARGET_SKILL_DIRS
" in
    *"
$d
"*) : ;;                                           # 已知端里已有，跳过
    *) TARGET_SKILL_DIRS="$TARGET_SKILL_DIRS
$d" ;;
  esac
done
IFS="$OLD_IFS_D"

fail() { printf '同步失败：%s\n' "$*" >&2; exit 1; }

[ -f "$SKILL_SRC/SKILL.md" ] || fail "真源缺失 $SKILL_SRC/SKILL.md（请在仓库根目录运行）"
[ -d "$CARDS_SRC" ] || fail "卡库缺失 $CARDS_SRC"

# 组装本次待分发内容（.DS_Store 不参与漂移判定）
STAGE="$(mktemp -d)" || fail "mktemp"
trap 'rm -rf "$STAGE"' EXIT
cp -R "$SKILL_SRC" "$STAGE/$NAME" || fail "复制技能源失败"
cp -R "$CARDS_SRC" "$STAGE/$NAME/cards" || fail "复制卡库失败"

# dsh-plugin / hooks 随技能分发（2026-12-01 补，修 DSH 端 VERIFY-FAIL）
# 背景：DSH 端副本里有 dsh-plugin 目录（install-all-agents-full.sh 装的，DSH 真需要它），
# 组装内容里却没有。后果：rsync --delete 想删掉这份「多余」目录 → 删不掉 →
# diff -rq 判「副本比源丰富」→ VERIFY-FAIL。不是副本坏，是分发内容缺了一块。
# 空目录也会触发同样的假失败（rsync 删不掉），所以判据用「存在即复制」。
for d in dsh-plugin hooks; do
  [ -d "$REPO_ROOT/$d" ] && { cp -R "$REPO_ROOT/$d" "$STAGE/$NAME/$d" || fail "复制 $d 失败"; }
done
# 复制完立刻删掉空目录：staging 里留空 dir 会让 diff 认为源「更丰富」，同样报假失败
find "$STAGE/$NAME/dsh-plugin" "$STAGE/$NAME/hooks" -type d -empty -delete 2>/dev/null || true

# 精简引擎随机分发（2026-11-22 补）：只装 CLI 链路需要的 engine/src + js-yaml。
# 动机：WorkBuddy 等"只装技能"的应用此前没有引擎，模型只能靠 find 全盘找，
# 实测找到了 /Users/m1/Downloads/pitfall 这个 10-20 的旧副本（120 卡），跑出过旧版报告。
# 不带 @modelcontextprotocol/sdk（28M）：CLI 不用它，MCP 走仓库/独立安装。
# 失败不阻塞技能分发——引擎是加速器，不是技能可用性的前提。
ENGINE_OK=0
if [ -f "$REPO_ROOT/engine/src/cli.js" ]; then
  mkdir -p "$STAGE/$NAME/engine"
  if cp -R "$REPO_ROOT/engine/src" "$STAGE/$NAME/engine/src" 2>/dev/null \
     && cp "$REPO_ROOT/engine/package.json" "$STAGE/$NAME/engine/package.json" 2>/dev/null; then
    if [ -d "$REPO_ROOT/engine/node_modules/js-yaml" ]; then
      mkdir -p "$STAGE/$NAME/engine/node_modules"
      cp -R "$REPO_ROOT/engine/node_modules/js-yaml" "$STAGE/$NAME/engine/node_modules/js-yaml" \
        && ENGINE_OK=1
    fi
  fi
fi
if [ "$ENGINE_OK" = "1" ]; then
  # 装进 staging 后立刻实测：能加载卡库才算数，不靠"文件复制成功"
  ENGINE_CARDS=$(node -e "try{const{loadCards}=require('$STAGE/$NAME/engine/src/scanner');const r=loadCards('$STAGE/$NAME/cards');if(r.errors.length)process.exit(1);console.log(r.cards.length)}catch(e){process.exit(1)}" 2>/dev/null) \
    || fail "精简引擎自检失败：副本内引擎读不出卡库"
  printf '引擎：已随技能分发（%s 张卡可读，未含 MCP SDK）\n' "$ENGINE_CARDS"
else
  printf '引擎：未随技能分发（技能仍可用，模型读卡模式；引擎功能不可用）\n'
fi
find "$STAGE" -name .DS_Store -delete

CARD_TOTAL="$(awk '/^card_count:/{s+=$2} END{print s+0}' "$STAGE/$NAME/cards"/*.yaml 2>/dev/null)"
STAMP="SKILL.md $(shasum "$STAGE/$NAME/SKILL.md" | cut -c1-12) | cards ${CARD_TOTAL} 张/$(ls "$STAGE/$NAME/cards"/*.yaml 2>/dev/null | wc -l | tr -d ' ') 域（动态读 card_count，不写死） | $(date '+%F %T')"
printf '真源版本：%s\n' "$STAMP"

# 源健康门（红队对抗 2026-10-26 补：坏源曾可直通分发到全部目标）
# 门1 卡库非空；门2 frontmatter 严格可解析（js-yaml 可达时），降级=冒号启发式并声明
[ "${CARD_TOTAL:-0}" -gt 0 ] || fail "卡库为空（card_count 求和=0）——拒绝分发空库"
JSYAML=""
if command -v node >/dev/null 2>&1; then
  for c in "$REPO_ROOT/engine/node_modules/js-yaml" "$(npm root -g 2>/dev/null)/js-yaml"; do
    [ -d "$c" ] && JSYAML="$c" && break
  done
fi
if [ -n "$JSYAML" ]; then
  node -e "const y=require('$JSYAML');const fs=require('fs');y.load(fs.readFileSync('$STAGE/$NAME/SKILL.md','utf8').split(/^---\$/m)[1])" \
    || fail "源健康门：SKILL.md frontmatter 严格 YAML 解析失败——拒绝分发坏源（常见因：纯量含 ASCII ': '）"
  printf '源健康门：严格解析通过（js-yaml）\n'
else
  desc_line="$(grep -m1 '^description:' "$STAGE/$NAME/SKILL.md")"
  case "$desc_line" in
    description:\ \'*) printf '源健康门：冒号启发式通过（降级——未找到 js-yaml）\n' ;;
    *": "*) fail "源健康门：description 疑似含未加引号 ASCII ': '（降级启发式命中）——拒绝分发坏源" ;;
    *) printf '源健康门：冒号启发式通过（降级——未找到 js-yaml）\n' ;;
  esac
fi

sync_one() {
  skills_dir="$1"; parent="$(dirname "$skills_dir")"; target="$skills_dir/$NAME"
  if [ ! -d "$parent" ]; then
    printf 'SKIP(无此agent目录) %s\n' "$parent"
    return 0
  fi
  if [ ! -d "$target" ]; then
    drift=ABSENT   # 没装 ≠ 无漂移（缺省行为陷阱：不存在必须显式区分）
  elif diff -rq -x .DS_Store "$STAGE/$NAME" "$target" >/dev/null 2>&1; then
    drift=CLEAN
  else
    drift=DRIFT
  fi
  [ "$drift" = CLEAN ] && { printf 'OK(无变化)    %s\n' "$target"; return 0; }
  [ "$CHECK_ONLY" = "--check" ] && { printf '%s(待处理) %s\n' "$drift" "$target"; return 0; }

  # 覆盖前留档（旧副本整目录快照，防本地私改被静默冲掉；标签用去斜杠路径防重名）
  # fail-closed：备份不成功就不覆盖（2026-10-26 08:33 备份静默缺失实录——2>/dev/null 吞错曾使失败不可见）
  if [ -d "$target" ]; then
    label="$(printf '%s' "$skills_dir" | sed "s|^$HOME/||; s|/|_|g")"
    bdir="$BACKUP_ROOT/$(date '+%Y%m%d-%H%M%S')-${label}"
    if ! { mkdir -p "$BACKUP_ROOT" && mkdir "$bdir" && cp -R "$target" "$bdir/$NAME" \
           && diff -rq "$target" "$bdir/$NAME" >/dev/null; }; then
      fail "留档失败，未覆盖 ${target}；请人工检查 $BACKUP_ROOT"
    fi
    if [ -z "${PITFALL_SYNC_BACKUP_ROOT:-}" ]; then
      rm -rf "$bdir/$NAME/engine" || fail "不能整理备份，未覆盖 ${target}"
    fi
    printf 'BACKUP-OK     %s\n' "$bdir/$NAME"
  fi
  mkdir -p "$skills_dir" || fail "无法创建 $skills_dir"
  # 原地更新（rsync -c 按校验和跳过未变文件）：目标目录 inode 不换、未变文件不触碰——
  # 运行中 agent 的技能目录 watcher 不会看到「卸载再安装」（rm -rf+cp 窗口曾致 DSH 目录条目丢失，2026-10-26 上午实录）
  if command -v rsync >/dev/null 2>&1; then
    rsync -a -c --delete --exclude='.DS_Store' "$STAGE/$NAME/" "$target/" || fail "rsync 写入 $target 失败"
  else
    rm -rf "$target"
    cp -R "$STAGE/$NAME" "$target" || fail "写入 $target 失败（无 rsync，退化 rm+cp——目标 agent 若在运行可能丢目录条目）"
  fi
  # 写后即验（M11）：分发副本必须与组装内容逐字节一致
  if diff -rq -x .DS_Store "$STAGE/$NAME" "$target" >/dev/null 2>&1; then
    printf 'SYNCED        %s\n' "$target"
  else
    printf 'VERIFY-FAIL   %s\n' "$target"
    exit 1
  fi
}

# IFS=仅换行：按行取目标（路径含空格安全），且 for 在当前 shell 跑——VERIFY-FAIL 的 exit 1 熔断有效
OLD_IFS="$IFS"
IFS='
'
for p in $TARGET_SKILL_DIRS; do
  [ -n "$p" ] && sync_one "$p"
done
IFS="$OLD_IFS"

# 备份轮转：按份数留档。KEEP 必须大于目标数（一轮全量刷新就产生 8 份，
# 留太少会把本轮刚生成的备份在同一轮里删掉——2026-10-25 首跑实测踩过）
# 备份轮转：只留最近 KEEP_BACKUPS 份
if [ "$CHECK_ONLY" != "--check" ] && [ -z "${PITFALL_SYNC_BACKUP_ROOT:-}" ] && [ -d "$BACKUP_ROOT" ]; then
  ls -1t "$BACKUP_ROOT" 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while IFS= read -r old; do
    rm -rf "$BACKUP_ROOT/$old"
  done
fi
printf 'DONE %s\n' "${CHECK_ONLY:+(check-only)}"
