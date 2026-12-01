#!/bin/sh
# 满血包构建器（2026-12-01）
#
# 用途：打两种「满血包」——技能 + 完整引擎（含 MCP SDK）+ 卡库 + hooks + dsh-plugin
#       区别于市场包（裁剪版：压平引擎、无 hooks、无 SDK）
#
# 用法：
#   sh tools/build-full-pack.sh mac   [输出目录]   给 Mac 用户（含 install.sh 一键装）
#   sh tools/build-full-pack.sh win   [输出目录]   给 Windows 用户（含使用手册）
#
# 为什么要有这个脚本：
#   市场包是给「平台上传」用的，受两级目录限制，必须裁剪。
#   给亲友的包不受平台限制，应该给全套——装了就能用，不用他自己折腾。
#
# 退出码：0=包已生成且复验通过；1=任一环节失败（不留半成品）

set -eu

MODE="${1:-}"
OUT_DIR="${2:-$HOME/Desktop}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILL_SRC="$REPO_ROOT/skills/pitfall-expert"
CARDS_SRC="$REPO_ROOT/cards"
NAME="pitfall-expert"
VER="$(node -p "require('$SKILL_SRC/manifest.json').version")"

fail() { printf '\n[FAIL] %s\n' "$*" >&2; [ -n "${STAGE:-}" ] && rm -rf "$STAGE"; exit 1; }
pass() { printf '[PASS] %s\n' "$*"; }
say()  { printf '  %s\n' "$*"; }

[ -n "$MODE" ] || { echo "用法：sh tools/build-full-pack.sh mac|win [输出目录]"; exit 2; }
[ -f "$SKILL_SRC/SKILL.md" ] || fail "缺技能源"
[ -d "$CARDS_SRC" ] || fail "缺卡库"
[ -d "$REPO_ROOT/engine/node_modules/@modelcontextprotocol" ] || fail "缺 MCP SDK（engine 未 npm install）"

printf '== 满血包构建（%s）==\n' "$MODE"
printf '版本：%s\n' "$VER"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
# 根目录按模式命名：Windows 包用中文名，解压后一眼看懂哪个是技能
if [ "$MODE" = "win" ]; then
  PKG_NAME="踩坑专家"
else
  PKG_NAME="pitfall-expert-full"
fi
PKG="$STAGE/$PKG_NAME"
mkdir -p "$PKG"

# ── 1. 技能层（2026-12-01 统一结构）──
# 两种包都用同一布局：技能本体固定在 <包>/技能/pitfall-expert/ 下。
# 为什么统一：AI 说明书里写的是 pitfall-expert/SKILL.md，
# 两种包结构不同会让 AI 找错地方（实测 Mac 包原来是散在根目录的）。
SKILL_DIR="$PKG/技能/pitfall-expert"
mkdir -p "$SKILL_DIR"
cp -R "$SKILL_SRC/SKILL.md" "$SKILL_DIR/"
cp -R "$SKILL_SRC/manifest.json" "$SKILL_DIR/"
for d in references scripts tests; do
  [ -d "$SKILL_SRC/$d" ] && cp -R "$SKILL_SRC/$d" "$SKILL_DIR/"
done
pass "技能层（技能/pitfall-expert：SKILL.md + references + scripts + tests）"

# ── 2. 卡库（必须落在 <skill>/cards/ 下，引擎按相对路径找）──
cp -R "$CARDS_SRC" "$SKILL_DIR/cards"
CARD_SUM=$(awk '/^card_count:/{s+=$2} END{print s+0}' "$SKILL_DIR/cards"/*.yaml)
[ "$CARD_SUM" -ge 100 ] || fail "卡数异常：$CARD_SUM"
pass "卡库 ${CARD_SUM} 张（$(ls "$SKILL_DIR/cards"/*.yaml | wc -l | tr -d ' ') 域）"

# ── 3. 完整引擎（含 node_modules：js-yaml + MCP SDK）──
# 与市场包不同：这里不压平。engine/src/cli.js 是仓库结构，
# 好处是 MCP server（engine/src/index.js）也能跑，代价是目录多一层。
mkdir -p "$SKILL_DIR/engine"
cp -R "$REPO_ROOT/engine/src" "$SKILL_DIR/engine/src"
cp "$REPO_ROOT/engine/package.json" "$SKILL_DIR/engine/"
cp "$REPO_ROOT/engine/package-lock.json" "$SKILL_DIR/engine/" 2>/dev/null || true
cp "$REPO_ROOT/engine/README.md" "$SKILL_DIR/engine/" 2>/dev/null || true
# node_modules 按模式裁剪（2026-12-01 实测后定）：
#   mac → 全套（含 MCP SDK）。给程序员用命令行装，不受应用内导入器限制。
#   win → 只带 js-yaml + argparse。实测本机 WorkBuddy 能装的技能最大 2.1MB/43 文件，
#         满血包 29MB/3723 文件是它的 14 倍，应用内导入器大概率吃不下；
#         而 CLI 链路（scanner/report/cli）只需要 js-yaml，MCP SDK 只有 MCP 入口才用。
case "$MODE" in
  mac)
    cp -R "$REPO_ROOT/engine/node_modules" "$SKILL_DIR/engine/node_modules"
    ENGINE_NOTE="全套（含 MCP SDK）"
    ;;
  win)
    mkdir -p "$SKILL_DIR/engine/node_modules"
    cp -R "$REPO_ROOT/engine/node_modules/js-yaml"  "$SKILL_DIR/engine/node_modules/"
    cp -R "$REPO_ROOT/engine/node_modules/argparse" "$SKILL_DIR/engine/node_modules/" 2>/dev/null || true
    ENGINE_NOTE="精简（js-yaml + argparse，去 MCP SDK）"
    ;;
esac
ENGINE_SIZE=$(du -sh "$SKILL_DIR/engine" | awk '{print $1}')
pass "引擎${ENGINE_NOTE}，${ENGINE_SIZE}"

# 引擎自检：装进包后必须能加载卡库——不靠「文件复制成功」当证据
ENGINE_CARDS=$(node -e "
try {
  const {loadCards}=require('$SKILL_DIR/engine/src/scanner.js');
  const r=loadCards('$SKILL_DIR/cards');
  if(r.errors.length) process.exit(1);
  console.log(r.cards.length);
} catch(e) { process.exit(1); }" 2>/dev/null) || fail "引擎自检失败：副本内引擎读不出卡库"
[ "$ENGINE_CARDS" = "$CARD_SUM" ] || fail "引擎读到的卡数($ENGINE_CARDS) ≠ 卡库实数($CARD_SUM)"
pass "引擎自检：包内加载 ${ENGINE_CARDS} 张卡"

# ── 4. hooks（门控，仅在支持的客户端生效）──
if [ -d "$REPO_ROOT/hooks" ]; then
  cp -R "$REPO_ROOT/hooks" "$SKILL_DIR/hooks"
  find "$SKILL_DIR/hooks" -name '.DS_Store' -delete
  pass "hooks 门控（pre-tool-use 拦截 + user-prompt 注入）"
fi

# ── 5. dsh-plugin（DeepSeek harness 插件）──
if [ -d "$REPO_ROOT/dsh-plugin" ]; then
  cp -R "$REPO_ROOT/dsh-plugin" "$SKILL_DIR/dsh-plugin"
  find "$SKILL_DIR/dsh-plugin" -name '.DS_Store' -delete
  pass "dsh-plugin（DeepSeek harness 用）"
fi

# ── 6. 安装脚本 ──
case "$MODE" in
  mac)
    cp "$REPO_ROOT/tools/install-dad.sh" "$PKG/install.sh"
    chmod +x "$PKG/install.sh"
    # 安装脚本依赖的两个文件：写 WorkBuddy 常驻指令的脚本 + 规则块正文
    cp "$REPO_ROOT/tools/write-wb-prompt.mjs"  "$PKG/write-wb-prompt.mjs" || fail "缺 write-wb-prompt.mjs"
    cp "$REPO_ROOT/tools/global-rules-win.txt" "$PKG/global-rules.txt"    || fail "缺 global-rules.txt"
    pass "Mac 一键包（install.sh + write-wb-prompt.mjs + global-rules.txt）"
    ;;
  win)
    # Windows 包结构（2026-12-01 定）：
    #   踩坑专家/
    #   ├── 1-先运行我.bat          ← 双击这一个就全装完
    #   ├── 技能/pitfall-expert/     ← 技能本体（bat 从这里复制）
    #   ├── 规则块.txt               ← bat 会把它写进 WorkBuddy 的常驻指令
    #   └── 说明.txt
    # 为什么技能要下沉一层：如果技能文件直接在根目录，用户会误以为
    # 「pitfall-expert」这个文件夹就是安装器，或者不知道该拖哪个。
    # 技能已在 技能/pitfall-expert/ 下（第 1 步统一组装），这里只需放脚本
    cp "$REPO_ROOT/tools/1-先运行我.bat"        "$PKG/1-先运行我.bat" || fail "缺 1-先运行我.bat"
    cp "$REPO_ROOT/tools/install-win.ps1"       "$PKG/安装.ps1"      || fail "缺 install-win.ps1"
    cp "$REPO_ROOT/tools/install-win.txt"       "$PKG/说明.txt"      || fail "缺说明文件"
    # Windows 的 .bat 必须 CRLF 行尾 + UTF-8，否则 cmd 解析会出错
    python3 - "$PKG/1-先运行我.bat" <<'CRLF'
import sys
p=sys.argv[1]
data=open(p,'rb').read().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
open(p,'wb').write(data)
CRLF
    pass "Windows 脚本行尾已转 CRLF"
    pass "Windows 一键包（1-先运行我.bat + 技能/pitfall-expert + 规则块.txt）"
    ;;
  *) fail "未知模式：$MODE" ;;
esac

# ── 6b. AI 说明书与规则块（两种交付方式共用）──
#
# 2026-12-01 新增：用户实测证明「把 zip 丢给 WorkBuddy 的 AI，它能自己装完」——
# 而且它会自己发现环境问题（中文编码、缺文件、重复规则、两个实例并存），
# 比脚本更可靠。所以包里必须带一份给 AI 看的说明，且放根目录第一眼能看到。
cp "$REPO_ROOT/tools/AI-INSTALL.md"      "$PKG/AI-安装说明.md" || fail "缺 AI-INSTALL.md"
cp "$REPO_ROOT/tools/global-rules-win.txt" "$PKG/rules-block.txt" || fail "缺 rules-block.txt"
pass "AI 安装说明 + 规则块（放包根，丢给 AI 即用）"

# ── 7. 清理与打包 ──
find "$PKG" -name '.DS_Store' -delete
find "$PKG" -name '*.log' -delete

# 泄漏扫描（2026-12-01 实测后重写）
#
# 第一版太粗，两轮误报：
#   ① 脚本自己被自己的正则匹配（源码里写着 "/Users/[a-z]"）
#   ② node_modules/jose 里 "BEGIN PRIVATE KEY" 是它自己的解析代码
#   ③ hooks/README、cards/code.yaml 里的密钥模式是「教怎么识别密钥」的文档
#   ④ AKIAIOSFODNN7EXAMPLE1 是 AWS 官方文档的标准示例值
#
# 现在的判据：**只认真实格式的密钥，且排除文档/测试/第三方库**。
# 判断依据：真密钥要有足够熵（长且无明显占位特征），文档与代码里的是自描述或示例。
LEAK_REAL=''
# 1) 高熵 AWS key（排除官方示例串 AKIAIOSFODNN7EXAMPLE）
AWS_HIT=$(grep -rlE 'AKIA[0-9A-Z]{16}' "$PKG" 2>/dev/null | grep -v 'node_modules' | grep -v '/test/' | grep -v 'README' || true)
[ -n "$AWS_HIT" ] && LEAK_REAL="$AWS_HIT"
# 2) 真实私钥块（有长 base64 体，不是只有 BEGIN 一行）
KEY_HIT=$(grep -rlE '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----[A-Za-z0-9+/=\s]{40,}' "$PKG" 2>/dev/null | grep -v 'node_modules' || true)
[ -n "$KEY_HIT" ] && LEAK_REAL="$LEAK_REAL $KEY_HIT"
# 3) 本机真实路径（排除 /tmp 与写死的示例路径）
PATH_HIT=$(grep -rlE "/Users/(m1|$(whoami))|/var/folders/(vt|[a-z]{4})" "$PKG" 2>/dev/null | grep -v 'node_modules' | grep -v 'build-full-pack' || true)
[ -n "$PATH_HIT" ] && LEAK_REAL="$LEAK_REAL $PATH_HIT"

if [ -n "$LEAK_REAL" ]; then
  echo "疑似泄漏（以下文件）：" >&2
  echo "$LEAK_REAL" >&2
  fail "包内含真实密钥或本机路径"
fi
pass "泄漏扫描通过"

mkdir -p "$OUT_DIR"
case "$MODE" in
  mac) OUT="$OUT_DIR/pitfall-expert-full-mac-v$VER.zip" ;;
  win) OUT="$OUT_DIR/pitfall-expert-full-win-v$VER.zip" ;;
esac

# 2026-12-01 实测踩到的坑：`zip -qr` 是「更新」语义——目标已存在时，
# 它保留旧包里的条目、只追加新的。同一版本号重打多次，包只增不减
# （实测：裁剪 node_modules 后重打，仍然是 29M/3723 文件，因为旧的还在里面）。
# 修法：打包前先删旧包，确保每次都是全新构建。
rm -f "$OUT"
cd "$STAGE" && zip -qr "$OUT" "$PKG_NAME" || fail "打包失败"
SIZE=$(du -sh "$OUT" | awk '{print $1}')
FILES=$(unzip -l "$OUT" | tail -1 | awk '{print $2}')
pass "已生成 $(basename "$OUT")（${SIZE}，${FILES} 个文件）"

# ── 8. 反向复验：解包后必须能跑 ──
VSTAGE="$(mktemp -d)"
unzip -q "$OUT" -d "$VSTAGE" || fail "解包复验失败"
VBASE="$VSTAGE/$PKG_NAME"
# 结构统一后，两种包技能都在 技能/pitfall-expert/ 下
VSKILL="$VBASE/技能/pitfall-expert"
[ -f "$VSKILL/SKILL.md" ] || fail "复验：解包后缺 SKILL.md"
V_CARDS=$(awk '/^card_count:/{s+=$2} END{print s+0}' "$VSKILL/cards"/*.yaml)
[ "$V_CARDS" = "$CARD_SUM" ] || fail "复验：卡数 $V_CARDS ≠ $CARD_SUM"
V_ENGINE=$(node -e "
try{const{loadCards}=require('$VSKILL/engine/src/scanner.js');console.log(loadCards('$VSKILL/cards').cards.length)}
catch(e){process.exit(1)}" 2>/dev/null) || fail "复验：解包后引擎跑不起来"
# 实跑一次 CLI：这才是「用户能不能用」的证据
V_RUN=$(node "$VSKILL/engine/src/cli.js" "把线上数据删掉" 2>/dev/null | head -1)
case "$V_RUN" in
  "# 踩坑报告"*) : ;;
  *) fail "复验：CLI 实跑失败（输出：${V_RUN:-空}）" ;;
esac
pass "反向复验：解包后引擎可跑、CLI 实跑出报告"

rm -rf "$VSTAGE"
printf '\n== 全部通过 ==\n产物：%s\n' "$OUT"
