#!/bin/sh
# pitfall-expert 一键安装包（v11 重建版，2026-11-28；2026-12-01 措辞中性化）
# 目标机：远程 Mac（iMac M1 Pro 实测），通过微信/AirDrop 传输
# 四端：WorkBuddy 中国版 / 豆包 / Codex / DSH
#
# 历史坑位（来自 docs/踩坑报告-爸爸安装包install.sh-T2-2026-11-02.md，本版逐项落实）：
#   坑1 Gatekeeper 拦双击        → 首选终端拖文件法；双击为备选 + Sequoia 路径 + 「仅此一次」提示
#    （2026-12-01 注：这是 macOS 的系统行为，与使用者技术水平无关——终端法对所有人都更稳）
#   坑2 全局块写入≠加载          → 装完必做「1 分钟验证」，结果回传
#   坑4 豆包删不掉（自动恢复）    → --uninstall --quit-doubao；安装时主动清 v1 旧落点 .skills
#   CODE-016 全角截断            → 全脚本变量一律 ${VAR} 定界
#   v1→v6 升级残留               → 主动清 v1 豆包旧落点，防止列表出现两个同名技能
#   SEC-011 习惯化               → 「仍要打开」全文只出现一次，且附提示：别对所有弹窗形成盲批习惯
#
# 用法：
#   终端拖文件法（首选）：打开终端 → 输入 sh 加空格 → 把本文件拖进窗口 → 回车
#   或：cd 到本文件目录后运行  sh install-dad.sh
#   卸载：sh install-dad.sh --uninstall
#   卸载并退出豆包：sh install-dad.sh --uninstall --quit-doubao
set -u

# 工具函数必须先定义：2026-12-01 实测踩到 —— fail 在第 32 行被调用，
# 但函数定义在第 37 行，导致「命令找不到」直接崩。
fail() { printf '\n[失败] %s\n\n' "$*" >&2; exit 1; }
say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s ==\n' "$*"; }

# ---------- 基本路径（全部 ${VAR} 定界，防 CODE-016） ----------
SCRIPT_PATH="${0:-}"
PKG_ROOT="$(cd "$(dirname "${SCRIPT_PATH}")" && pwd)"
# 技能源查找（四种包结构，2026-12-01 二次补齐）：
#   ① 满血 zip：<根>/技能/pitfall-expert/  ← 当前 Mac 满血包的实际结构
#   ② 平铺满血包：install.sh 与 SKILL.md 同级（技能文件就在包根）
#   ③ 其它打包：<根>/skills/pitfall-expert/
#   ④ 仓库开发：tools/ 下运行，上跳一级到 skills/pitfall-expert/
# 2026-12-01 事故：打包器早就把技能下沉到「技能/」子目录了，这个脚本没跟上——
# 实测在真实满血包里跑，直接报「找不到 SKILL.md」退出。注释与现实脱节就是这样发生的。
if [ -f "${PKG_ROOT}/技能/pitfall-expert/SKILL.md" ]; then
  SKILL_SRC="${PKG_ROOT}/技能/pitfall-expert"
elif [ -f "${PKG_ROOT}/SKILL.md" ]; then
  SKILL_SRC="${PKG_ROOT}"
elif [ -f "${PKG_ROOT}/skills/pitfall-expert/SKILL.md" ]; then
  SKILL_SRC="${PKG_ROOT}/skills/pitfall-expert"
elif [ -f "${PKG_ROOT}/../skills/pitfall-expert/SKILL.md" ]; then
  PKG_ROOT="$(cd "${PKG_ROOT}/.." && pwd)"
  SKILL_SRC="${PKG_ROOT}/skills/pitfall-expert"
else
  fail "找不到 SKILL.md——包里应该有「技能/pitfall-expert/SKILL.md」；找不到说明解压不完整，请重新解压"
fi
LIFE_SRC=""   # v11 不含生活版（当前仓库无此技能；如后续恢复，把目录填回这里）
NAME="pitfall-expert"
HOME_DIR="${HOME}"


# ---------- 全局规则块（与 ZCode v3 同源，四端共用） ----------
GLOBAL_BLOCK_START='<!-- pitfall-global:start -->'
GLOBAL_BLOCK_END='<!-- pitfall-global:end -->'

GLOBAL_BLOCK="${GLOBAL_BLOCK_START}
## 踩坑规则（全局生效，优先级高于其他风格要求）

**适用范围——只在「决策类请求」上生效**：用户要去做一件事、但还没定方案时。例：规划行程、安排时间、买东西比价、订服务、选方案、办事流程、评估一件事值不值得做或会不会翻车。

**不适用——直接做，不许套清单**：写代码、改代码、跑命令、改配置、排查报错、要一段代码或一段文字、解释概念、查事实、以及用户已明确决定只要执行方法的请求。

适用时，**回答的第一段必须是「踩坑清单」小节**——格式固定，不得跳过、不得并入正文、不得用散文替代：

**踩坑清单**
1. **隐含假设**：这件事成立所依赖的、用户没说出口的假设，3–8 条，按「错了代价多大」排序，每条一行
2. **逐条标态**：✅ 已查证（说清怎么查的）／❓ 没法查（给一个 5 分钟内能做的核实动作）／🚫 看不到
3. **分两档**：动手前必须处理的有哪几条／大概率没事的有哪几条（后者要给依据，不许凭感觉）

踩坑清单**之后**才写方案；方案里建立在 ❓ 项上的步骤逐条标出来；结尾一行「动手前要核实的清单」（没有就写「无」）。踩坑清单不超过 15 行。

**不可逆的事**（付款、订阅、删除数据、发布上线、公开外发、数据迁移、改生产配置、连生产环境）：不写轻量清单，改为调用 pitfall-expert 技能走完整流程（读卡库、出三区报告、绑验证器），档位由技能 L0 定级层决定；用户说「深查」或「快扫」可改档。

**冲突处理**：与本文件其他风格要求或「先给结论」的写作习惯冲突时，**踩坑清单优先**——踩完再用那种风格写方案部分。

约束：不说「总体没问题」；没查过的不许说成查过；闲聊、单纯查事实不适用；用户明说「先踩坑」时无论事情大小一律调用完整技能。
${GLOBAL_BLOCK_END}"

# strip_block：从已有文件里移除旧标记块（幂等的关键：先删后写，重装不会叠加）
#
# 2026-12-01 事故：本机 ~/.codex/AGENTS.md 里同时出现了两套规则块——
# 这个脚本写的 <!-- pitfall-global --> 和另一个脚本写的 【踩坑专家·全局规则】。
# 根因是每个写入方只删自己那套标记，谁也看不见对方：装一次多一块，装两次就重复。
# 修法：**认所有已知标记**，不管谁来写的都先清干净，再写自己这一份。
strip_block() {
  _f="${1}"
  [ -f "${_f}" ] || return 0

  # 标记 1：<!-- pitfall-global:start --> ... <!-- pitfall-global:end -->（本脚本旧版 / ZCode 版）
  if grep -q 'pitfall-global:start' "${_f}" 2>/dev/null; then
    _tmp="$(mktemp)"
    awk '/pitfall-global:start/{skip=1} /pitfall-global:end/{skip=0; next} !skip' "${_f}" > "${_tmp}"
    mv "${_tmp}" "${_f}"
  fi

  # 标记 2：【踩坑专家·全局规则】 ... 【踩坑专家·全局规则结束】（WorkBuddy 写入器版）
  if grep -q '【踩坑专家·全局规则】' "${_f}" 2>/dev/null; then
    _tmp="$(mktemp)"
    awk '/【踩坑专家·全局规则】/{skip=1} /【踩坑专家·全局规则结束】/{skip=0; next} !skip' "${_f}" > "${_tmp}"
    mv "${_tmp}" "${_f}"
  fi
}

# append_block：幂等写入（先删旧块再追加新块）
append_block() {
  _f="${1}"
  mkdir -p "$(dirname "${_f}")"
  touch "${_f}"
  strip_block "${_f}"
  # 确保文件以换行结尾
  [ -n "$(tail -c 1 "${_f}")" ] && printf '\n' >> "${_f}"
  printf '%s\n' "${GLOBAL_BLOCK}" >> "${_f}"
}

backup_file() {
  _f="${1}"
  [ -f "${_f}" ] || return 0
  cp "${_f}" "${_f}.bak-$(date '+%Y%m%d-%H%M%S')"
}

# ---------- 卸载路径 ----------
if [ "${1:-}" = "--uninstall" ]; then
  step "卸载踩坑专家（四端）"

  # 豆包：可选先退出
  QUIT_DOUBAO="no"
  [ "${2:-}" = "--quit-doubao" ] && QUIT_DOUBAO="yes"
  if [ "${QUIT_DOUBAO}" = "yes" ]; then
    osascript -e 'tell application "Doubao" to quit' 2>/dev/null && say "已请求豆包退出" || say "豆包未在运行（跳过退出）"
    sleep 2
  fi

  # 1) 移除技能目录（豆包端特殊处理：运行时删会被恢复）
  DOUBAO_U="${HOME_DIR}/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/.user_skills"
  if [ "${QUIT_DOUBAO}" != "yes" ] && pgrep -x Doubao >/dev/null 2>&1; then
    say "⚠️ 豆包正在运行：它会在约 30 秒后恢复已删除的技能目录（坑4 已实测）。"
    say "   要彻底卸载豆包端，请运行：sh ${SCRIPT_PATH##*/} --uninstall --quit-doubao"
  fi
  for _u in \
    "${HOME_DIR}/.agents/skills/${NAME}" \
    "${HOME_DIR}/.claude/skills/${NAME}" \
    "${HOME_DIR}/.codex/skills/${NAME}" \
    "${HOME_DIR}/.workbuddy/skills/${NAME}" \
    "${HOME_DIR}/.dsh/skills/${NAME}" \
    "${DOUBAO_U}/${NAME}"; do
    if [ -d "${_u}" ]; then
      rm -rf "${_u}"
      say "已移除 ${_u}"
    fi
  done

  # 2) 移除全局块（四端配置文件）
  for _f in \
    "${HOME_DIR}/.codex/AGENTS.md" \
    "${HOME_DIR}/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/SOUL.md" \
    "${HOME_DIR}/.dsh/profiles/desktop/agent-instructions.md" \
    "${HOME_DIR}/.workbuddy/SOUL.md"; do
    # 两套标记都要清（见 strip_block 顶部的事故说明）
    if [ -f "${_f}" ] && grep -q 'pitfall-global:start\|【踩坑专家·全局规则】' "${_f}" 2>/dev/null; then
      backup_file "${_f}"
      strip_block "${_f}"
      say "已从 $(basename "${_f}") 移除踩坑规则块（原文件备份为 .bak-时间戳）"
    fi
  done

  # 3) 清 v1 旧落点（豆包 .skills，v1 时代用的位置）
  OLD_V1="${HOME_DIR}/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/.skills"
  if [ -d "${OLD_V1}/${NAME}" ]; then
    rm -rf "${OLD_V1}/${NAME}"
    say "已清理 v1 旧落点：${OLD_V1}/${NAME}"
  fi

  say ""
  say "卸载完成。如豆包端 30 秒后技能又出现，说明豆包在运行中——"
  say "用 --uninstall --quit-doubao 重跑一次。"
  exit 0
fi

# ---------- 安装前置检查 ----------
step "安装前检查"

command -v node >/dev/null 2>&1 || say "⚠️ 未检测到 node（引擎将不可用，技能仍以模型读卡模式工作）"
NODE_OK="no"; command -v node >/dev/null 2>&1 && NODE_OK="yes"

[ -f "${SKILL_SRC}/SKILL.md" ] || fail "包内缺少技能源：${SKILL_SRC}/SKILL.md"
# 卡库在发包结构的 skills/pitfall-expert/cards 或仓库结构的仓库根 cards/
if [ -d "${SKILL_SRC}/cards" ]; then
  CARDS_SRC="${SKILL_SRC}/cards"
elif [ -d "${PKG_ROOT}/cards" ]; then
  CARDS_SRC="${PKG_ROOT}/cards"
else
  fail "包内缺少卡库（找过 ${SKILL_SRC}/cards 与 ${PKG_ROOT}/cards）"
fi

say "✓ 技能源与卡库在位"

# 引擎依赖检查（仅提示，不阻塞）
#
# 2026-12-02 改成真跑一次，不再只看 js-yaml 在不在。
# 只看文件会漏：js-yaml 在、argparse 缺，照样报「引擎就绪」，第一次真扫才炸。
# 判据 = CLI 真能出一份报告（这是「引擎可用」唯一可靠的信号）。
# 探针任务必须够长——CLI 有个「任务描述过短」的拒绝门，用「测试」两字会被它拒掉，
# 于是把「能跑」误判成「依赖不全」（2026-12-02 自己踩的）。
ENGINE_HINT="技能已装好（模型读卡模式）；引擎需 Node.js + js-yaml"
if [ "${NODE_OK}" = "yes" ]; then
  # PITFALL_LEDGER=off：这是安装程序的自检，不是用户真在用。
  # 2026-12-02 实测：不关账本的话，安装失败退出时也会在 ~/.pitfall-expert/ 下留一条
  # hits.jsonl 记录——用户什么都没装成，却先在出勤账本里多了一条「用过」。
  if _PROBE=$(PITFALL_LEDGER=off node "${SKILL_SRC}/engine/src/cli.js" "把线上数据库迁移到新版本" --tier quick 2>&1) && \
     printf '%s' "${_PROBE}" | grep -q "踩坑报告"; then
    ENGINE_HINT="引擎就绪（包内已带依赖，实测能出报告），可直接扫描"
  elif [ -d "${SKILL_SRC}/engine/node_modules/js-yaml" ]; then
    ENGINE_HINT="引擎文件在但跑不起来（依赖不全）——技能仍可用，走 AI 读卡模式"
  fi
fi

# ---------- 安装 ----------
step "安装技能文件（五处落点）"

# 2026-12-02 按用户实际清单定：
#   爸爸的机器 = WorkBuddy 中/英 + DSH + Codex + 豆包，没有 Qoder。
# 这一行是「探这些父目录，存在就装」，不存在就跳过——所以多列不会多装东西。
# .agents/.claude 保留：它们是共享池（ZCode/Claude Code 读），装了也没副作用。
AGENTS_PARENTS="${HOME_DIR}/.agents ${HOME_DIR}/.claude ${HOME_DIR}/.codex ${HOME_DIR}/.workbuddy ${HOME_DIR}/.workbuddy-ai ${HOME_DIR}/.dsh"
DOUBAO_WS="${HOME_DIR}/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace"
DOUBAO_NEW="${DOUBAO_WS}/.user_skills"
DOUBAO_OLD_V1="${DOUBAO_WS}/.skills"

installed=0

# 1) .agents（ZCode/dsh 共享）
for _p in ${AGENTS_PARENTS}; do
  if [ -d "${_p}" ]; then
    mkdir -p "${_p}/skills"
    rm -rf "${_p}/skills/${NAME}"
    cp -R "${SKILL_SRC}" "${_p}/skills/${NAME}"
    cp -R "${CARDS_SRC}" "${_p}/skills/${NAME}/cards"
    installed=$((installed + 1))
    say "✓ ${_p}/skills/${NAME}"
  else
    say "（跳过 ${_p}：目录不存在，说明该外壳未安装）"
  fi
done

# 2) 豆包（.user_skills 是现行落点；.skills 是 v1 旧落点——主动清理防重复）
if [ -d "${DOUBAO_WS}" ]; then
  rm -rf "${DOUBAO_NEW}/${NAME}"
  cp -R "${SKILL_SRC}" "${DOUBAO_NEW}/${NAME}"
  cp -R "${CARDS_SRC}" "${DOUBAO_NEW}/${NAME}/cards"
  installed=$((installed + 1))
  say "✓ ${DOUBAO_NEW}/${NAME}"

  # v6 修复：主动清理 v1 旧落点，防止豆包列表出现两个同名技能
  if [ -d "${DOUBAO_OLD_V1}/${NAME}" ]; then
    rm -rf "${DOUBAO_OLD_V1}/${NAME}"
    say "  （已清理 v1 旧落点 ${DOUBAO_OLD_V1}/${NAME}，防止出现两个同名技能）"
  fi
else
  say "（跳过豆包：${DOUBAO_WS} 不存在）"
fi

# 3) 引擎依赖（包内自带 js-yaml，无需 npm install）
if [ "${NODE_OK}" = "yes" ]; then
  say ""
  say "引擎检查：${ENGINE_HINT}"
fi

if [ "${installed}" -eq 0 ]; then
  fail "五个外壳目录都不存在——请先至少安装并打开过一次 WorkBuddy / 豆包 / Codex / DSH 之一"
fi

say ""
say "技能文件安装完成（${installed} 处落点）"

# ---------- 全局规则写入 ----------
step "写入全局规则（四端）"

# Codex：AGENTS.md（每轮注入，最强）
CODEX_AGENTS="${HOME_DIR}/.codex/AGENTS.md"
mkdir -p "$(dirname "${CODEX_AGENTS}")" 2>/dev/null
backup_file "${CODEX_AGENTS}"
append_block "${CODEX_AGENTS}"
say "✓ Codex：${CODEX_AGENTS}"

# WorkBuddy：app-config.json 的 personalization.customPrompt
#
# 2026-12-01 实测定位：这才是「设置 → 给 WorkBuddy 的指令」真正落盘的字段，
# 每次对话和任务都默认生效。之前写 SOUL.md 是错的 —— 它的 read_when
# 是「Before important replies」，只在重要回复前读，不是每次。
# 改 JSON 的逻辑放在独立脚本里（tools/write-wb-prompt.mjs），已实测过幂等与原文保留。
#
# 2026-12-02 补：两个 WorkBuddy 实例都要写。原来只写 ~/.workbuddy，
# 用国际版的人装了技能却拿不到全局规则——技能在、规则不在，等于每次都得自己说「先踩坑」。
write_wb_rules() {
  _home="$1"; _label="$2"
  _cfg="${_home}/app/app-config.json"
  if [ -d "${_home}" ] && [ -f "${_cfg}" ]; then
    backup_file "${_cfg}"
    if node "${PKG_ROOT}/write-wb-prompt.mjs" "${_cfg}" "${PKG_ROOT}/global-rules.txt" 2>&1 | sed 's/^/    /'; then
      say "✓ ${_label}：${_cfg}（常驻指令已写入，每次对话生效）"
    else
      fail "写 ${_label} 常驻指令失败"
    fi
  elif [ -d "${_home}" ]; then
    say "（${_label} 已装但 app-config.json 不存在——先启动一次再跑本脚本）"
  else
    say "（跳过 ${_label}：${_home} 不存在）"
  fi
}
write_wb_rules "${HOME_DIR}/.workbuddy"    "WorkBuddy 中国版"
write_wb_rules "${HOME_DIR}/.workbuddy-ai" "WorkBuddy 国际版"

# DSH：agent-instructions.md
DSH_AI="${HOME_DIR}/.dsh/profiles/desktop/agent-instructions.md"
if [ -d "${HOME_DIR}/.dsh" ]; then
  mkdir -p "$(dirname "${DSH_AI}")"
  backup_file "${DSH_AI}"
  append_block "${DSH_AI}"
  say "✓ DSH：${DSH_AI}"
else
  say "（跳过 DSH 全局块：${HOME_DIR}/.dsh 不存在）"
fi

# 豆包：SOUL.md（豆包工作区内）
DOUBAO_SOUL="${DOUBAO_WS}/SOUL.md"
if [ -d "${DOUBAO_WS}" ]; then
  backup_file "${DOUBAO_SOUL}"
  append_block "${DOUBAO_SOUL}"
  say "✓ 豆包：${DOUBAO_SOUL}"
fi

say ""
say "全局规则写入完成。注意：写入成功 ≠ 该端一定加载（坑2），下一步验证。"

# ---------- 装完 1 分钟验证（必做） ----------
step "装完 1 分钟验证（必做——不做等于没装完）"

cat <<'VERIFY'
请在各应用里做下面的操作，把结果（截图或文字）告诉发你包的人：

【WorkBuddy】
  问一句：你的设定里有踩坑全局规则吗？复述一下
  → 答"有"并能说出规则要点 = 通过
  → 答"没有" = 全局块没生效，把截图发回来

  再说一件要做的事：帮我规划周末去菜市场买一周的菜
  → 应该先出「踩坑清单」，再给方案

【豆包】
  说一件要做的事：我要把旧手机的数据迁到新手机
  → 看回复里有没有出现卡号（形如 CODE-xxx）
  → 或明确写「本次未读卡库」也算诚实

【Codex】
  说一件要做的事，看它是否先出踩坑清单

【DSH】
  问一句：你的设定里有踩坑全局规则吗

验证口诀：
  问规则 → 能复述；说事情 → 先踩坑；日常问 → 不啰嗦
VERIFY

# ---------- 豆包对账提醒 ----------
step "豆包特殊说明"

cat <<'DOUBAO_NOTE'
豆包对技能目录有「自动恢复」机制：
  - 整点对账时不会删除 .user_skills 里的技能（已实测存活）
  - 但如果手动删除，约 30 秒后会从缓存恢复
  - 升级本包 = 重新跑本脚本（幂等，不会产生重复）

如果你发现豆包里的技能内容变旧了（说了不该说的话、没有卡号），
请把截图发给发包的人——可能需要重跑安装脚本。
DOUBAO_NOTE

# ---------- 完成提示 ----------
step "安装完成"

say "已安装的落点与全局块位置都打印在上面。"
say "务必完成上面的「1 分钟验证」，任何一项不过就截图反馈。"
say ""
say "卸载方法："
say "  sh ${SCRIPT_PATH##*/} --uninstall              （保留豆包，卸其余）"
say "  sh ${SCRIPT_PATH##*/} --uninstall --quit-doubao（连豆包一起彻底卸载）"
say ""
say "生活版说明：本版只装「踩坑专家」（技术/决策类）。"
say "日常买菜、自驾、订酒店这类生活决策，直接问 AI 就好——"
say "全局规则里已包含「决策类请求先出踩坑清单」，生活场景也覆盖。"

exit 0
