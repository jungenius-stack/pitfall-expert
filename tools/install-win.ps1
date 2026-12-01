# ============================================================
# 踩坑专家 · Windows 一键安装（PowerShell）
# ============================================================
#
# 用法（给不懂技术的朋友看的那三行）：
#   1. 右键这个文件 → 「使用 PowerShell 运行」
#   2. 如果弹窗问你"是否允许"，点「是」
#   3. 等窗口里出现「全部完成」就可以关掉了
#
# 如果右键运行没反应，改用这个办法：
#   1. 按 Windows 键，输入 powershell，回车
#   2. 把下面这一行粘进去，回车（把路径换成你解压出来的位置）：
#      & "C:\你解压的路径\安装.ps1"
#
# 它做三件事：
#   ① 把技能复制到各端（WorkBuddy 中国版 / 国际版 / Qoder / DSH，装在哪个装哪个）
#   ② 往各端的配置文件里写「全局规则块」（让 AI 每次对话都看到）
#   ③ 装完自动检查一遍，告诉你成没成
#
# 它不会动的：你的其他技能、你的配置里的其他内容
# 它会改的：各端目录下的 pitfall-expert 文件夹 + 各端配置里的「踩坑规则」块
# 改配置文件前会自动备份（同目录下 .bak-时间戳）
# ============================================================

$ErrorActionPreference = 'Stop'

# ---------- 配置 ----------
$SkillName = 'pitfall-expert'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# 技能源：脚本旁边那个 pitfall-expert-full 文件夹（或者 script 就在技能目录里）
$Candidates = @(
  (Join-Path $ScriptDir '技能\pitfall-expert'),
  (Join-Path $ScriptDir 'pitfall-expert'),
  $ScriptDir
)
$SkillSrc = $null
foreach ($c in $Candidates) {
  if (Test-Path (Join-Path $c 'SKILL.md')) { $SkillSrc = $c; break }
}
if (-not $SkillSrc) {
  Write-Host ""
  Write-Host "找不到技能文件。" -ForegroundColor Red
  Write-Host "请确认：这个安装文件和解压出来的「技能」文件夹在同一个位置。" -ForegroundColor Yellow
  Write-Host ""
  Write-Host "按任意键关闭..."
  $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
  exit 1
}

$HomeDir = $env:USERPROFILE

# ---------- 全局规则块 ----------
$GlobalStart = '<!-- pitfall-global:start -->'
$GlobalEnd   = '<!-- pitfall-global:end -->'
$GlobalBlock = @"
$GlobalStart
## 踩坑规则（全局生效，优先级高于其他风格要求）

**适用范围——只在「决策类请求」上生效**：用户要去做一件事、但还没定方案时。例：规划行程、安排时间、买东西比价、订服务、选方案、办事流程、评估一件事值不值得做或会不会翻车。

**不适用——直接做，不许套清单**：写代码、改代码、跑命令、改配置、排查报错、要一段代码或一段文字、解释概念、查事实、以及用户已明确决定只要执行方法的请求。

适用时，**回答的第一段必须是「踩坑清单」小节**——格式固定，不得跳过、不得并入正文、不得用散文替代：

**踩坑清单**
1. **隐含假设**：这件事成立所依赖的、用户没说出口的假设，3–8 条，按「错了代价多大」排序，每条一行
2. **逐条标态**：✅ 已查证（说清怎么查的）／❓ 没法查（给一个 5 分钟内能做的核实动作）／🚫 看不到
3. **分两档**：动手前必须处理的有哪几条／大概率没事的有哪几条（后者要给依据，不许凭感觉）

踩坑清单**之后**才写方案；方案里建立在 ❓ 项上的步骤逐条标出来；结尾一行「动手前要核实的清单」（没有就写「无」）。踩坑清单不超过 15 行。

**不可逆的事**（付款、订阅、删除数据、发布上线、公开外发、数据迁移、改生产配置、连生产环境）：不写轻量清单，改为调用 pitfall-expert 技能走完整流程（读卡库、出报告、绑验证器），档位由技能自己的定级规则决定；用户说「深查」或「快扫」可改档。

**冲突处理**：与本文件其他风格要求或「先给结论」的写作习惯冲突时，**踩坑清单优先**——踩完再用那种风格写方案部分。

约束：不说「总体没问题」；没查过的不许说成查过；闲聊、单纯查事实不适用；用户明说「先踩坑」时无论事情大小一律调用完整技能。
$GlobalEnd
"@

# ---------- 工具函数 ----------
function Write-Step($msg) { Write-Host ""; Write-Host "[$msg]" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "  OK  $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  --  $msg" -ForegroundColor Yellow }
function Write-Bad($msg)  { Write-Host "  !!  $msg" -ForegroundColor Red }

function Backup-File($path) {
  if (Test-Path $path) {
    $stamp = Get-Date -Format 'yyyyMMddHHmmss'
    Copy-Item $path "$path.bak-$stamp" -Force
  }
}

# 幂等写入：先删旧标记块，再追加新块（重装不会叠加）
function Set-GlobalBlock($path) {
  $dir = Split-Path -Parent $path
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }

  $existing = if (Test-Path $path) { Get-Content $path -Raw -Encoding UTF8 } else { '' }
  # 移除旧块
  $pattern = [regex]::Escape($GlobalStart) + '(?s).*?' + [regex]::Escape($GlobalEnd)
  $cleaned = [regex]::Replace($existing, $pattern, '')
  $cleaned = $cleaned.TrimEnd() + "`r`n"

  Backup-File $path
  $final = $cleaned + "`r`n" + $GlobalBlock + "`r`n"
  Set-Content -Path $path -Value $final -Encoding UTF8 -NoNewline
}

function Copy-Skill($targetDir, $label) {
  # 2026-12-01 加固：每个客户端用独立 try/catch。
  # 原来 $ErrorActionPreference='Stop' + Copy-Item 抛异常 = 一个端失败整个脚本中断，
  # 后面的端和全局规则全都不做。现在失败只影响自己那一端，其余照做。
  if (-not (Test-Path $targetDir)) {
    Write-Warn "$label : 这个软件没装（找不到 $targetDir），跳过"
    return $false
  }
  $dest = Join-Path $targetDir $SkillName
  try {
    if (Test-Path $dest) { Remove-Item $dest -Recurse -Force -ErrorAction Stop }
    Copy-Item $SkillSrc $dest -Recurse -Force -ErrorAction Stop
    Write-Ok "$label : $dest"
    return $true
  } catch {
    Write-Bad "$label : 复制失败 —— $($_.Exception.Message)"
    Write-Host "      如果这个软件确实装了，它的技能目录可能不在 $targetDir" -ForegroundColor Yellow
    Write-Host "      打开它的「技能」页面截图发我，我按实际路径改" -ForegroundColor Yellow
    return $false
  }
}

# ---------- 开始 ----------
Write-Host ""
Write-Host "============================================" -ForegroundColor White
Write-Host "  踩坑专家 · 安装" -ForegroundColor White
Write-Host "============================================" -ForegroundColor White
Write-Host ""
Write-Host "技能源: $SkillSrc"

# ---------- 1. 复制技能到各端 ----------
Write-Step "1/3 装技能"

# 四个端，与 AI-安装说明.md 第 2 步的表保持一致（2026-12-01 对齐）。
# 脚本和 AI 说明书是两条独立的安装路径，端清单漂移过一次：
# 脚本缺 WorkBuddy 国际版，AI 说明缺 DSH。现在两边都是这 4 个，
# 三个端，与 AI-安装说明.md 第 2 步的表一致（2026-12-02 按用户实际在用重排）：
#   朋友的机器 = WorkBuddy 中国版 + Qoder CN + DeepSeek harness，没有国际版。
# 改一边时必须同步另一边——这两处漂移过一次（脚本 4 端 / 说明 3 端）。
$installed = 0
$targets = @(
  @{ Dir = (Join-Path $HomeDir '.workbuddy\skills'); Label = 'WorkBuddy 中国版' },
  @{ Dir = (Join-Path $HomeDir '.qoder\skills');     Label = 'Qoder' },
  @{ Dir = (Join-Path $HomeDir '.dsh\skills');       Label = 'DeepSeek Harness' }
)
foreach ($t in $targets) {
  if (Copy-Skill $t.Dir $t.Label) { $installed++ }
}

if ($installed -eq 0) {
  Write-Bad "一个客户端目录都没找到——WorkBuddy / Qoder / DSH 可能都还没装，或装在了别的位置。"
  Write-Host ""
  Write-Host "请把你在用的那个软件的「技能」或「插件」页面截图发给我，我看一下装在哪。" -ForegroundColor Yellow
  Write-Host ""
  Write-Host "按任意键关闭..."
  $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
  exit 1
}

# ---------- 2. 写全局规则块 ----------
Write-Step "2/3 写全局规则（让 AI 每次对话都看到）"

# 全局规则写入（2026-12-01 实测定位，这才是「每次对话都生效」的那个入口）
#
# 用户亲自在 WorkBuddy 设置里填了一次，我全盘扫描后确认它写到这里：
#   %USERPROFILE%\.workbuddy\app\app-config.json  →  personalization.customPrompt
#
# 写入方式：追加，用起止标记包住，重装时先删旧块再写新块（幂等，不会越装越长）。
# 用户已有的自定义指令不会被覆盖——新规则接在他原文后面。

$RuleFile = Join-Path $ScriptDir '规则块.txt'
$MarkStart = '【踩坑专家·全局规则】'
$MarkEnd   = '【踩坑专家·全局规则结束】'

# 两个 WorkBuddy 实例都要写（中国版 + 国际版）。
# 2026-12-01 实测：朋友机器上两个目录可能同时存在，只写一个等于只对一半会话生效。
function Write-GlobalRule($cfgPath, $label) {
  if (-not (Test-Path $cfgPath)) { Write-Warn "${label} : 没装或没启动过，跳过常驻指令"; return }
  try {
    $raw = Get-Content $cfgPath -Raw -Encoding UTF8
    $json = $raw | ConvertFrom-Json

    if (-not $json.personalization) {
      $json | Add-Member -NotePropertyName personalization -NotePropertyValue ([PSCustomObject]@{ toneStyle=''; customPrompt='' }) -Force
    }

    $cur = [string]$json.personalization.customPrompt
    # 移除旧的规则块（幂等）
    #
    # 2026-12-01 事故：同一台机器上可能躺着一套别的脚本写的规则块
    # （<!-- pitfall-global:start --> ... <!-- pitfall-global:end -->）。
    # 每个写入方只删自己那套标记，结果就是装一次多一块。
    # 这里两套都清，再写自己这一份。
    $pattern = [regex]::Escape($MarkStart) + '(?s).*?' + [regex]::Escape($MarkEnd)
    $cur = [regex]::Replace($cur, $pattern, '')
    $oldPat = '<!-- pitfall-global:start -->' + '(?s).*?' + '<!-- pitfall-global:end -->'
    $cur = [regex]::Replace($cur, $oldPat, '').TrimEnd()

    $rules = Get-Content $RuleFile -Raw -Encoding UTF8
    $block = $MarkStart + "`r`n" + $rules.TrimEnd() + "`r`n" + $MarkEnd

    if ($cur.Length -gt 0) {
      $json.personalization.customPrompt = $cur + "`r`n`r`n" + $block
    } else {
      $json.personalization.customPrompt = $block
    }

    # 备份原文件
    $stamp = Get-Date -Format 'yyyyMMddHHmmss'
    Copy-Item $cfgPath "$cfgPath.bak-$stamp" -Force

    $json | ConvertTo-Json -Depth 20 | Set-Content $cfgPath -Encoding UTF8 -NoNewline
    Write-Ok "${label} : 已写入常驻指令（app-config.json → personalization.customPrompt）"
    Write-Host "      （你原来填的内容保留了，新规则接在后面）" -ForegroundColor Gray
  } catch {
    Write-Bad "${label} : 写常驻指令失败：$($_.Exception.Message)"
    Write-Host "      文件在：$cfgPath" -ForegroundColor Yellow
    Write-Host "      也可以手动把 规则块.txt 的内容粘到 WorkBuddy 设置的「给 WorkBuddy 的指令」里" -ForegroundColor Yellow
  }
}

if (Test-Path $RuleFile) {
  # 只写中国版（2026-12-02：朋友的机器没有国际版；Write-GlobalRule 自带存在性判断，
  # 没装就跳过，所以写错了也不会出错，但报告里会多一行他没装的东西——那正是要避免的）
  Write-GlobalRule (Join-Path $HomeDir '.workbuddy\app\app-config.json') 'WorkBuddy 中国版'
} else {
  Write-Warn "找不到 规则块.txt，跳过常驻指令"
}

Write-Host ""
Write-Host "  注意：「写入成功」不等于「AI 一定读到」——下一步会验证。" -ForegroundColor Yellow

# ---------- 3. 自检 ----------
Write-Step "3/3 自检"

if ($installed -ge 1) {
  Write-Ok "技能已装到 $installed 个客户端"
}

# 卡库完整性
$cardsDir = Join-Path $SkillSrc 'cards'
if (Test-Path $cardsDir) {
  $cardCount = (Get-ChildItem $cardsDir -Filter '*.yaml' | Measure-Object).Count
  Write-Ok "卡库：$cardCount 个领域文件"
} else {
  Write-Bad "卡库缺失——装上也用不了"
}

# 引擎完整性（2026-12-02 改成真跑，不再只看文件在不在）
#
# 原来只 Test-Path 就报「引擎：在」——文件在但依赖缺一样会这样：
# 报告 ✅ 引擎在，用户第一次真扫发现 MODULE_NOT_FOUND。
# 判据改成「能加载卡库」，这是引擎能不能用的唯一可靠信号。
$engineCli = Join-Path $SkillSrc 'engine\src\cli.js'
$engineDecide = Join-Path $SkillSrc 'engine\src\scanner.js'
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ((Test-Path $engineDecide) -and $nodeCmd) {
  $probe = & node -e "try{const{loadCards}=require('$($engineDecide -replace '\\','/')');const r=loadCards('$($cardsDir -replace '\\','/')');process.exit(r.errors.length?1:0)}catch(e){process.exit(2)}" 2>&1
  if ($LASTEXITCODE -eq 0) {
    Write-Ok "引擎：能跑（实测加载卡库成功）"
  } elseif ($LASTEXITCODE -eq 2) {
    Write-Bad "引擎：文件在但依赖缺失（会被当成没装）——把整个「技能」文件夹重新复制一次"
  } else {
    Write-Bad "引擎：卡库读取失败——包可能不完整"
  }
} elseif (Test-Path (Join-Path $SkillSrc 'engine\cli.js')) {
  Write-Ok "引擎：在（精简版）"
} elseif (-not $nodeCmd) {
  Write-Warn "引擎：有文件但没 Node.js 跑不了（AI 改成自己读卡，慢一点但能用）"
} else {
  Write-Warn "引擎：没有（AI 自己读卡，慢一点但能用）"
}

# Node.js 检查
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  $ver = & node -v
  Write-Ok "Node.js：$ver（引擎能跑）"
} else {
  Write-Warn "Node.js：没装。技能照样能用，只是引擎跑不起来（AI 改成自己读卡）"
  Write-Host "      想装的话：打开 https://nodejs.org 下载 LTS 版本，一路点下一步" -ForegroundColor Yellow
}

# ---------- 完成 ----------
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "  全部完成" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "接下来请做这个验证（30 秒）：" -ForegroundColor White
Write-Host ""
Write-Host "  打开 WorkBuddy，新开一个对话，发这句：" -ForegroundColor White
Write-Host ""
Write-Host "    先踩坑：我要把旧手机的照片和微信记录迁到新手机" -ForegroundColor Cyan
Write-Host ""
Write-Host "  看到有报告、里面有 CODE-026 这种卡号 = 装好了" -ForegroundColor White
Write-Host ""
Write-Host "  什么都没出 = 没装上，把截图发我" -ForegroundColor White
Write-Host ""
Write-Host "按任意键关闭..."
$null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
