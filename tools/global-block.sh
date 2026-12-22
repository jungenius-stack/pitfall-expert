#!/bin/sh
# 全局规则块的唯一真源（install.sh 与 tools/install-dad.sh 共用，避免两处写死——元坑⑲）。
#
# 用法（被 . 引入，不要直接执行）：
#   . "$REPO_ROOT/tools/global-block.sh"
#   append_block "$HOME/.codex/AGENTS.md"        # 幂等：先删旧块再写新块
#   strip_block  "$HOME/.codex/AGENTS.md"        # 只删块，不动别的内容
#   pitfall_targets                               # 打印所有可能的规则文件路径（每行一个）
#
# 设计原则：
#   - 只写标记块，不碰用户文件的其他内容；卸载 = 只删块（原文件可恢复）。
#   - 认所有已知标记（本项目不同版本用过两套），先清干净再写，重装不会叠加。
#   - 块里的「叫车说明」按端分两种（能派子代理 / 不能），由调用方传入能力标记：
#       block_for dispatch   → 能派子代理的端（ZCode/Codex/Claude Code/OpenCode/Qoder/WorkBuddy）
#       block_for inline     → 没有子代理的端（豆包）

GLOBAL_BLOCK_START='<!-- pitfall-global:start -->'
GLOBAL_BLOCK_END='<!-- pitfall-global:end -->'

# block_for <dispatch|inline>：生成规则块正文（不含首尾标记行）
block_for() {
  _mode="${1:-dispatch}"
  cat <<'EOF'
## 踩坑规则（全局生效，优先级高于其他风格要求）

**适用范围——只在「决策类请求」上生效**：用户要去做一件事、但还没定方案时。例：规划行程、安排时间、买东西比价、订服务、选方案、办事流程、评估一件事值不值得做或会不会翻车。

**不适用——直接做，不许套清单**：写代码、改代码、跑命令、改配置、排查报错、要一段代码或一段文字、解释概念、查事实、以及用户已明确决定只要执行方法的请求。

适用时，**回答的第一段必须是「踩坑清单」小节**——格式固定，不得跳过、不得并入正文、不得用散文替代：

**踩坑清单**
1. **隐含假设**：这件事成立所依赖的、用户没说出口的假设，3–8 条，按「错了代价多大」排序，每条一行
2. **逐条标态**：✅ 已查证（说清怎么查的）／❓ 没法查（给一个 5 分钟内能做的核实动作）／🚫 看不到
3. **分两档**：动手前必须处理的有哪几条／大概率没事的有哪几条（后者要给依据，不许凭感觉）

踩坑清单**之后**才写方案；方案里建立在 ❓ 项上的步骤逐条标出来；结尾一行「动手前要核实的清单」（没有就写「无」）。踩坑清单不超过 15 行。

**不可逆的事**（付款、订阅、删除数据、发布上线、公开外发、把仓库公开、重装覆盖、数据迁移、改生产配置、连生产环境）：不写轻量清单，改为走下面的「叫车说明」。
**命中不可逆动作类别就走深审。有备份也要在深审里核对能否恢复。** 其他适用任务默认快速过一遍。`standard` 只供旧调用兼容。

**什么时候自动叫车——按动作类别判断，不是按词表**：只要这一轮紧接着要做下面任一类动作（不管用户怎么说，换个说法也算），就在动手之前叫车：
1. **删除/清空数据**：删库、删表、删数据、清空、批量清理、drop/truncate/rm -rf
2. **对外公开/外发**：推到 GitHub 公开仓库、设为公开、公开发布、发到公众号、发邮件通知、群发、开源发布
3. **覆盖重装**：重装、重跑 install、覆盖安装、reinstall
4. **数据迁移**：迁移、搬到新机器、换电脑、格式化、抹掉、wipe、导入导出、回填
5. **发布/部署/合并**：上线、发布、发版、发新版本到 npm、部署、打 tag、合并分支
6. **改生产/连生产**：改生产配置、连生产库、生产凭据、密钥写入生产
7. **资金**：付款、订阅、续费、订会员、转账
- 只有「好」「继续」也算：看上下文正在做什么，不看这句话本身。
- 光讨论不算（「怎么设计发版流程」），要动手才算。
- 命中不可逆动作类别就在动手之前叫车。其他任务用户明说「不用查」时可跳过，并说明已跳过。
- 为什么按类别：12-12 实测 17 个发版轮次里自动叫车 0 次——不可逆动作常是模型自己决定的，让它对自己的念头先停一下等于自审。词表漏一个词就永远漏；动作类别是模型能直接看见的信号。

**叫车说明**（命中上面，或用户点名——`$`/`/` 调用、说「先踩坑」「查坑」）：
EOF
  if [ "${_mode}" = "dispatch" ]; then
    cat <<'EOF'
1. **能派子代理就派**：先找到本技能装在哪（依次找 `~/.agents/skills/pitfall-expert`、`~/.claude/skills/pitfall-expert`、`~/.codex/skills/pitfall-expert`、`~/.workbuddy/skills/pitfall-expert`、`~/.workbuddy-ai/skills/pitfall-expert`、`~/.dsh/skills/pitfall-expert`、`~/.agnes/skills/pitfall-expert`、`~/.qoder/skills/pitfall-expert`，第一个存在的就是它），读那个目录下的 `references/dispatch-template.md`，按它写好派活单。有专用代理定义的外壳（ZCode / Claude Code / Qoder）按名字 `pitfall-scanner` 派；没有定义的外壳（Codex / dsh / WorkBuddy 等）把派活单整段交给本外壳自带的通用子代理工具（Codex `spawn_agent`、dsh `subagent`、WorkBuddy `Agent`）。
   **不要在主对话里读 SKILL.md 正文**——那份说明书进了主对话就一直留在上下文里。主对话先按模板核验目标和证据，再把关键风险逐条落实为执行步骤、放行条件和验收证据。发出报告后继续做已授权的检查和处理，条件未满足就停在受阻步骤，交付时交代实际验收结果。
2. **派不出去就在当前对话做**：用 Skill 工具加载 pitfall-expert，按它的流程执行；执行完把命中的坑和要查的动作收成一段话，别把说明书和查证过程反复搬进后续对话。
3. 以下两种活不要派，就地做：要不停回看主对话的、结果要立刻用到下一步的。
EOF
  else
    cat <<'EOF'
1. **就在当前对话做**：用 Skill 工具加载 pitfall-expert，按它的流程执行。你的环境没有派子代理的工具，这是唯一路径。
2. 执行完把命中的坑和要查的动作收成一段话；别把整份说明书和查证过程反复搬进后续对话。
EOF
  fi
  cat <<'EOF'

决策类回复仍从「踩坑清单」开头。清单标题后的第一句就写现在能做哪一步，紧接着写先查什么和为什么。没取证就说没查。缺信息只问会改变判断的那一项。进度只说发现、卡点或下一步，报告交付后接着处理原任务。
证据说明也要说清实际查了什么、还缺什么。命令、原样输出、时间、出处和票据照抄。格式检查、记账和内部交接留在工作记录里。

约束：不说「总体没问题」；没查过的不许说成查过；闲聊、单纯查事实不适用；用户明说「先踩坑」时无论事情大小一律走「叫车说明」。

**为什么按动作类别判**：12-12 实测 17 个发版轮次里自动叫车 0 次——因为不可逆动作常是模型自己决定的，要求它对着自己的念头先停一下，等于让它自审。列出的类别（删除/公开/重装/迁移/发布/生产/资金）+ 典型说法是它能直接看见的信号；类别里没写到的具体说法，只要属于同一类就照样触发。
EOF
}

# strip_block <file>：删掉所有已知标记的规则块（不动文件其他内容）
strip_block() {
  _f="${1}"
  [ -f "${_f}" ] || return 0
  # 标记 1：<!-- pitfall-global:start --> ... <!-- pitfall-global:end -->
  if grep -q 'pitfall-global:start' "${_f}" 2>/dev/null; then
    _tmp="$(mktemp)"
    awk '/pitfall-global:start/{skip=1; next} /pitfall-global:end/{skip=0; next} !skip' "${_f}" > "${_tmp}"
    mv "${_tmp}" "${_f}"
  fi
  # 标记 2：【踩坑专家·全局规则】 ... 【踩坑专家·全局规则结束】
  if grep -q '【踩坑专家·全局规则】' "${_f}" 2>/dev/null; then
    _tmp="$(mktemp)"
    awk '/【踩坑专家·全局规则】/{skip=1; next} /【踩坑专家·全局规则结束】/{skip=0; next} !skip' "${_f}" > "${_tmp}"
    mv "${_tmp}" "${_f}"
  fi
}

# append_block <file> <dispatch|inline>：幂等写入（先删旧块再追加新块）
append_block() {
  _f="${1}"
  _mode="${2:-dispatch}"
  mkdir -p "$(dirname "${_f}")"
  touch "${_f}"
  strip_block "${_f}"
  [ -n "$(tail -c 1 "${_f}" 2>/dev/null)" ] && printf '\n' >> "${_f}"
  {
    printf '%s\n' "${GLOBAL_BLOCK_START}"
    block_for "${_mode}"
    printf '%s\n' "${GLOBAL_BLOCK_END}"
  } >> "${_f}"
}

# pitfall_targets：所有可能装规则块的文件（每行 "路径<TAB>能力"），供安装器遍历。
# 只列「该端目录存在」的（不替用户凭空创建外壳）。
pitfall_targets() {
  _h="${HOME}"
  _d="$HOME/.agents/skills/pitfall-expert/references/dispatch-template.md"
  [ -d "${_h}/.zcode" ]        && printf '%s\tdispatch\n' "${_h}/.zcode/AGENTS.md"
  [ -d "${_h}/.codex" ]        && printf '%s\tdispatch\n' "${_h}/.codex/AGENTS.md"
  [ -d "${_h}/.claude" ]       && printf '%s\tdispatch\n' "${_h}/.claude/CLAUDE.md"
  [ -d "${_h}/.config/opencode" ] && printf '%s\tdispatch\n' "${_h}/.config/opencode/AGENTS.md"
  [ -d "${_h}/.qoder/memory" ] && printf '%s\tdispatch\n' "${_h}/.qoder/memory/pitfall-rules.md"
  [ -d "${_h}/.workbuddy" ]    && printf '%s\tdispatch\n' "${_h}/.workbuddy/SOUL.md"
  [ -d "${_h}/.workbuddy-ai" ] && printf '%s\tdispatch\n' "${_h}/.workbuddy-ai/SOUL.md"
  [ -d "${_h}/Library/Application Support/Doubao" ] && \
    for _prof in "${_h}/Library/Application Support/Doubao"/*/; do
      [ -d "${_prof}.doubao/agent_mode/workspace" ] && \
        printf '%s\tinline\n' "${_prof}.doubao/agent_mode/workspace/SOUL.md"
    done
  return 0
}
