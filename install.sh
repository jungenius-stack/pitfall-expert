#!/bin/sh
# pitfall-expert 一键安装 / uninstall（抄 REA 的作业：安装零门槛是第一转化率）
# 用法：sh install.sh            安装/更新（幂等，重复跑=升级）
#       sh install.sh --uninstall
# 技能装到所有检测到的外壳技能目录；卡库随技能目录带副本（仓库是唯一真源）。
#
# 2026-12-13 补：光装技能目录只算「半血」——用户下载后主对话仍会自己读 SKILL.md 正文。
# 现在同时做三件事：①技能目录 + 卡库 + 引擎（原有）②各端全局规则块（叫车说明）③扫描子代理定义。
# 全部幂等、可卸载：规则块只写标记区，卸载只删标记区和本技能建的定义文件，不碰用户其他内容。
set -u

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
SKILL_SRC="$REPO_ROOT/skills/pitfall-expert"
NAME="pitfall-expert"
AGENT_NAME="pitfall-scanner"

say() { printf '%s\n' "$*"; }

# 全局规则块与子代理定义的单一真源（被 . 引入；与 tools/install-dad.sh 共用，避免两处写死）
if [ -f "$REPO_ROOT/tools/global-block.sh" ]; then
  . "$REPO_ROOT/tools/global-block.sh"
  HAVE_BLOCK="yes"
else
  HAVE_BLOCK="no"
fi

# 子代理定义的落点（各端约定；只建「该端目录存在」的，不替用户凭空创建外壳）
agent_dirs() {
  [ -d "$HOME/.zcode" ] && printf '%s\n' "$HOME/.zcode/agents"
  [ -d "$HOME/.claude" ] && printf '%s\n' "$HOME/.claude/agents"
  [ -d "$HOME/.qoder/forge/agents" ] && printf '%s\n' "$HOME/.qoder/forge/agents"
  [ -d "$HOME/.opencode" ] && printf '%s\n' "$HOME/.opencode/agent"
  return 0
}

# 本机覆盖（v0.8.37）：模板故意写 model: inherit，但 ZCode 的代理定义是 zod .strict() 校验，
# 只认 model/thoughtLevel/maxTurns 等固定键——写 effort 会被静默丢掉（v0.8.35/0.8.36 的 bug），
# 于是子代理继承主对话最高档，单步想 2–4 万 token，一次扫描 15–34 分钟。
# 用户在 ~/.pitfall-expert/scanner-model 写一行 `provider/model$level`，安装器替换进 model 行。
# 放仓外：重装不被冲掉，也不把某台机器的模型名写进公开包。
scanner_override() {
  _ov="$HOME/.pitfall-expert/scanner-model"
  [ -f "$_ov" ] || return 0
  head -n 1 "$_ov" 2>/dev/null | tr -d ' \t\r'
}

# $provider/model$level 是 ZCode 专有的写法；套到 Claude Code / Qoder / OpenCode 上会让定义失效。
# 只对 ZCode 的落点替换，其他外壳一律照原样写 inherit。
install_agent_def() {
  _dir="$1"
  _src="$REPO_ROOT/tools/pitfall-scanner.md"
  _tmp=""
  [ -f "$_src" ] || return 0
  mkdir -p "$_dir" || return 0
  _ov=""
  case "$_dir" in
    "$HOME/.zcode/agents") _ov="$(scanner_override)" ;;
  esac
  if [ -n "$_ov" ]; then
    _tmp="$_dir/${AGENT_NAME}.md.new"
    # ZCode 不认 effort 键（结构校验静默丢弃），档位已写进 model 行的 $level 后缀——顺手删掉死键，免得两边打架
    sed -e "s|^model: .*|model: $_ov|" -e "/^effort: .*/d" "$_src" > "$_tmp" || { rm -f "$_tmp"; return 0; }
    _src="$_tmp"
  fi
  if [ -f "$_dir/${AGENT_NAME}.md" ] && cmp -s "$_src" "$_dir/${AGENT_NAME}.md"; then
    [ -n "${_tmp:-}" ] && rm -f "$_tmp"
    say "  └ 扫描子代理定义已是最新：$_dir/${AGENT_NAME}.md"
    return 0
  fi
  # 覆盖前留档（用户可能自己改过）
  [ -f "$_dir/${AGENT_NAME}.md" ] && cp "$_dir/${AGENT_NAME}.md" "$_dir/${AGENT_NAME}.md.bak-$(date '+%Y%m%d-%H%M%S')"
  if [ -n "${_tmp:-}" ]; then
    mv "$_tmp" "$_dir/${AGENT_NAME}.md" && say "  └ 已写入扫描子代理定义（本机档位覆盖：${_ov}）：$_dir/${AGENT_NAME}.md"
  else
    cp "$_src" "$_dir/${AGENT_NAME}.md" && say "  └ 已写入扫描子代理定义：$_dir/${AGENT_NAME}.md"
  fi
}

uninstall() {
  found=0
  for dir in "$HOME/.agents/skills" "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.workbuddy/skills" \
             "$HOME/.workbuddy-ai/skills" "$HOME/.dsh/skills" "$HOME/.agnes/skills" "$HOME/.qoder/skills" "$HOME/.qoder-cn/skills"; do
    if [ -d "${dir}/${NAME}" ]; then
      rm -rf "${dir}/${NAME}"
      say "已移除 $dir/${NAME}"
      found=1
    fi
  done
  # 豆包三个 profile 的自建区
  for _prof in "$HOME/Library/Application Support/Doubao"/*/; do
    _u="${_prof}.doubao/agent_mode/workspace/.user_skills/${NAME}"
    if [ -d "$_u" ]; then rm -rf "$_u"; say "已移除 $_u"; found=1; fi
  done

  # 子代理定义（只删本技能建的那个文件）
  while IFS= read -r _adir; do
    if [ -f "${_adir}/${AGENT_NAME}.md" ]; then
      rm -f "${_adir}/${AGENT_NAME}.md" && say "已移除 ${_adir}/${AGENT_NAME}.md"
    fi
  done <<EOF
$(agent_dirs)
EOF

  # 全局规则块（只删标记区，原文件备份）
  if [ "${HAVE_BLOCK}" = "yes" ]; then
    while IFS="$(printf '\t')" read -r _f _mode; do
      [ -f "$_f" ] || continue
      if grep -q 'pitfall-global:start\|【踩坑专家·全局规则】' "$_f" 2>/dev/null; then
        cp "$_f" "$_f.bak-$(date '+%Y%m%d-%H%M%S')"
        strip_block "$_f"
        say "已从 $_f 移除规则块（原文件已备份）"
      fi
    done <<EOF
$(pitfall_targets)
EOF
  fi
  [ "$found" = "1" ] || say "未发现已安装的 ${NAME}"
  exit 0
}

[ "${1:-}" = "--uninstall" ] && uninstall

if [ ! -f "$SKILL_SRC/SKILL.md" ]; then
  say "错误：$SKILL_SRC/SKILL.md 不存在——请在仓库根目录运行本脚本" >&2
  exit 1
fi

installed=0

# 精简引擎装配（2026-11-22 补）：
# 只带 CLI 链路需要的 engine/src + js-yaml，不带 MCP SDK（28M 用不上）。
# 让"只装技能、没装引擎"的应用（WorkBuddy 等）也能真跑扫描、出票据、记本地账本——
# 此前这类应用只能靠模型全盘 find 找引擎，实测找到过 10-20 的旧副本并跑出旧报告。
install_engine() {
  target="$1"
  [ -f "$REPO_ROOT/engine/src/cli.js" ] || { say "⚠ 引擎源缺失，跳过引擎装配（技能仍可用）"; return 0; }
  mkdir -p "$target/engine"
  cp -r "$REPO_ROOT/engine/src" "$target/engine/src" || { say "⚠ 引擎源码复制失败（技能仍可用）"; return 0; }
  cp "$REPO_ROOT/engine/package.json" "$target/engine/package.json" 2>/dev/null || true
  if [ -d "$REPO_ROOT/engine/node_modules/js-yaml" ]; then
    mkdir -p "$target/engine/node_modules"
    cp -r "$REPO_ROOT/engine/node_modules/js-yaml" "$target/engine/node_modules/js-yaml" || { say "⚠ js-yaml 复制失败（引擎不可用，技能可用）"; return 0; }
  else
    say "⚠ 未找到 engine/node_modules/js-yaml——副本引擎不可用，可稍后在仓库 npm install"
    return 0
  fi
  # 装完即测：读不出卡库就当没装，不靠"复制成功"冒充可用
  if node -e "const{loadCards}=require('$target/engine/src/scanner');const r=loadCards('$target/cards');process.exit(r.errors.length?1:0)" 2>/dev/null; then
    say "  └ 副本引擎已装配（可本地扫描，未含 MCP SDK）"
  else
    say "  └ ⚠ 副本引擎装配后自检失败（技能仍可用，扫描请走仓库）"
  fi
}

# 覆盖已有技能目录前先留档（2026-12-13 补：原来 rm -rf 紧跟 cp，用户自己写的卡会一起没）
# 只备份「用户可能改过」的部分：cards/（用户会把踩过的坑写成卡）+ 用户自己加的顶层文件。
# 不备份 engine/（可从仓库再生，每份约 2M × N 个端会白占几百 MB）。
BACKUP_ROOT="${HOME}/.pitfall-install-backups"
KEEP_BACKUPS=10
backup_existing() {
  _target="$1"
  [ -d "$_target" ] || return 0
  _label=$(printf '%s' "$_target" | sed "s|^${HOME}/||; s|/|_|g; s|^\.||")
  _bdir="${BACKUP_ROOT}/$(date '+%Y%m%d-%H%M%S')-${_label}"
  mkdir -p "$_bdir" || return 0
  if [ -d "$_target/cards" ]; then
    cp -r "$_target/cards" "$_bdir/cards" 2>/dev/null || true
  fi
  # 用户自己加的顶层文件（不在标准分发清单里的）
  for _f in "$_target"/*; do
    [ -f "$_f" ] || continue
    case "$(basename "$_f")" in
      SKILL.md|manifest.json) : ;;   # 标准文件，会被覆盖
      *) cp "$_f" "$_bdir/" 2>/dev/null || true ;;
    esac
  done
  if [ -n "$(ls -A "$_bdir" 2>/dev/null)" ]; then
    say "  └ 覆盖前已留档：$_bdir"
  else
    rmdir "$_bdir" 2>/dev/null || true
  fi
  # 轮转：只留最近 KEEP_BACKUPS 份
  if [ -d "$BACKUP_ROOT" ]; then
    ls -1t "$BACKUP_ROOT" 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while IFS= read -r _old; do
      rm -rf "$BACKUP_ROOT/$_old"
    done
  fi
}

for dir in "$HOME/.agents/skills" "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.workbuddy/skills"; do
  parent="$(dirname "$dir")"
  # 目录已存在（= 用户在用该外壳）才安装；不替用户凭空创建外壳目录
  if [ -d "$parent" ]; then
    mkdir -p "$dir"
    backup_existing "${dir}/${NAME}"
    rm -rf "${dir}/${NAME}"
    cp -r "$SKILL_SRC" "${dir}/${NAME}"
    cp -r "$REPO_ROOT/cards" "$dir/$NAME/cards"
    install_engine "${dir}/${NAME}"
    installed=$((installed + 1))
    say "✓ 已安装到 ${dir}/${NAME}（含卡库副本）"
  fi
done

if [ "$installed" = "0" ]; then
  mkdir -p "$HOME/.agents/skills"
  backup_existing "$HOME/.agents/skills/${NAME}"
  rm -rf "$HOME/.agents/skills/${NAME}"
  cp -r "$SKILL_SRC" "$HOME/.agents/skills/${NAME}"
  cp -r "$REPO_ROOT/cards" "$HOME/.agents/skills/$NAME/cards"
  install_engine "$HOME/.agents/skills/${NAME}"
  installed=1
  say "✓ 未检测到已知外壳目录，默认安装到 ~/.agents/skills/${NAME}（ZCode / dsh 等共享此目录）"
fi

say ""
say "装好了。对话里说「先踩坑：我要 <任务>」或英文 'pitfall-check this: <task>' 即可触发。"

# ---------- 全局规则块（叫车说明）：这是「满血」和「半血」的分界 ----------
if [ "$HAVE_BLOCK" = "yes" ]; then
  say ""
  say "全局规则（叫车说明）——写到下面这些文件；只写标记区，可卸载："
  _wrote=0
  while IFS="$(printf '\t')" read -r _f _mode; do
    [ -n "$_f" ] || continue
    _had=0
    [ -f "$_f" ] && grep -q 'pitfall-global:start\|【踩坑专家·全局规则】' "$_f" 2>/dev/null && _had=1
    [ -f "$_f" ] && cp "$_f" "$_f.bak-$(date '+%Y%m%d-%H%M%S')"
    append_block "$_f" "$_mode" && {
      say "  ✓ $_f"
      _wrote=$((_wrote + 1))
    }
  done <<EOF
$(pitfall_targets)
EOF
  [ "$_wrote" = "0" ] && say "  （本机没检测到已知外壳的规则文件位置——技能仍可用，但没有叫车说明）"
else
  say ""
  say "⚠ 找不到 tools/global-block.sh（安装包可能不完整）——技能已装好，但没写全局规则块。"
  say "  手动办法：把 README 里「全局规则」那段贴进你所用外壳的规则文件。"
fi

# ---------- 扫描子代理定义（让主对话能「叫车」而不是自己读说明书） ----------
say ""
say "扫描子代理定义（能派子代理的外壳才用得上）："
_a=0
while IFS= read -r _adir; do
  [ -n "$_adir" ] || continue
  install_agent_def "$_adir" && _a=$((_a + 1))
done <<EOF
$(agent_dirs)
EOF
[ "$_a" = "0" ] && say "  （本机没找到任何子代理定义目录；没有也能用，会退回「在当前对话里执行」）"

say ""
say "升级 = 重新跑本脚本（幂等，只更新标记区与本技能建的定义）；卸载 = sh install.sh --uninstall"

# 引擎依赖引导（2026-11-02 干净克隆实测：node engine/src/cli.js 崩 Cannot find module 'js-yaml'——
# 作者机永远装着依赖，此坑只在新用户机器上可见）。原则：有 node+npm 就装；没有就明说；
# 任何失败都不阻塞技能安装——技能是模型读卡模式，不依赖引擎。
say ""
if command -v node >/dev/null 2>&1; then
  if node -e "require('$REPO_ROOT/engine/src/scanner.js')" >/dev/null 2>&1; then
    say "✓ 引擎依赖已就绪：命令行扫描 node engine/src/cli.js \"任务\" --tier standard ｜ MCP 见 README"
  elif command -v npm >/dev/null 2>&1; then
    say "… 安装引擎依赖（npm install，运行依赖两个包）"
    NPM_LOG="$(cd "$REPO_ROOT" && npm install --omit=dev --no-audit --no-fund 2>&1)"
    if node -e "require('$REPO_ROOT/engine/src/scanner.js')" >/dev/null 2>&1; then
      say "✓ 引擎依赖已安装：命令行扫描 node engine/src/cli.js \"任务\" --tier standard ｜ MCP 见 README"
    else
      say "⚠ npm install 未成功（网络/registry？）——技能已装好可用；引擎需手动：cd \"$REPO_ROOT\" && npm install"
      printf '%s\n' "$NPM_LOG" | tail -3 | sed 's/^/    /'
    fi
  else
    say "⚠ 有 node 无 npm——技能已装好可用；引擎需手动装依赖（js-yaml、@modelcontextprotocol/sdk）"
  fi
else
  say "提示：未检测到 node——技能可用（模型读卡），引擎/门控需要 Node ≥20"
fi

# 门控（踏板）注册片段：只打印，不写用户的 settings.json——拦人的东西不静默装（设计原则，见 hooks/README.md）。
# 格式为 Claude Code 官方 matcher-group 形式（code.claude.com/docs/en/hooks，2026-11-02 核验；
# 省略 matcher = 对该事件全部触发）；其他 harness 字段名以其官方文档为准。路径已填好并加引号（含空格也安全）。
say ""
say "可选强化——门控（强制拦截，不靠自觉）：把下面这段合并进 ~/.claude/settings.json 的 \"hooks\"（其他 harness 见 hooks/README.md）："
cat <<EOF
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [ { "type": "command", "command": "'$REPO_ROOT/hooks/user-prompt-submit.sh'" } ] }
    ],
    "PreToolUse": [
      { "hooks": [ { "type": "command", "command": "PITFALL_HOOK_MODE=report '$REPO_ROOT/hooks/pre-tool-use.sh'" } ] }
    ]
  }
}
EOF
say "  PITFALL_HOOK_MODE=report 只警告不拦（默认）；改成 block 才真拦 rm -rf / git push --force / 密钥落盘。"
exit 0
