# 给 AI 的安装说明（照这五步做，做完给报告）

这是一份**踩坑专家**技能包。你的任务是把它装进用户机器上所有支持的客户端，
并让「踩坑规则」在**每次对话**都生效（不是只装个文件夹就完事）。

> **先说边界**：你没做成的步骤要明说，不要假装做到。
> 用户拿这份报告去判断装没装好——你报错了，他会截图问我；
> 你假装成功，他会在下次真要用的时候才发现，那时已经来不及。

---

## 第 0 步：摸清环境（不许跳过）

1. **确认当前是哪个实例在跑**。WorkBuddy 有两个可能的家目录：
   - `~/.workbuddy`（中国版）
   - `~/.workbuddy-ai`（国际版）

   **两个都可能同时存在。** 用「本会话能加载到哪些技能」来判断哪个是真的在跑，
   或者看哪个目录的 `app/app-config.json` 修改时间更新。
   **两个都存在就两个都装** —— 用户可能两边都用。

2. 算一下 `~` = 什么。Windows 上是 `%USERPROFILE%`，Mac 上是 `$HOME`。

3. 确认你有能力：读压缩包内文件、写文件、改 JSON。
   **有就继续；没有就直说「我没有文件操作权限，请手动解压后把 pitfall-expert
   文件夹放进 ~/.workbuddy/skills/」，然后停下。**

---

## 第 1 步：解压

解压到**临时目录**，不要解压到技能目录里。

**注意编码**：如果压缩包里的文件名是 UTF-8 但没打 UTF-8 标记，`unzip` 会解出乱码目录名。
遇到乱码就改用 Python 显式解码：

```python
import zipfile, os, sys
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src) as z:
    for info in z.infolist():
        name = info.filename
        try:
            name.encode('ascii')
        except UnicodeEncodeError:
            # 未被标记为 UTF-8 的名字会被 cp437 解出来，转回去
            name = name.encode('cp437').decode('utf-8')
        target = os.path.join(dst, name)
        if info.is_dir():
            os.makedirs(target, exist_ok=True)
        else:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with z.open(info) as f, open(target, 'wb') as o:
                o.write(f.read())
```

解压完确认：临时目录里有 `pitfall-expert/SKILL.md`。
**没有就停下来问用户包是不是坏的。**

---

## 第 2 步：找客户端目录（这一步别猜，去查）

按下面的表逐个检查**目录是否存在**。存在才装，不存在就跳过并记下来。

| 客户端 | 技能目录 | 全局规则写在哪 |
|---|---|---|
| **WorkBuddy 中国版** | `~/.workbuddy/skills/` | `~/.workbuddy/app/app-config.json` → `personalization.customPrompt` |
| **WorkBuddy 国际版** | `~/.workbuddy-ai/skills/` | `~/.workbuddy-ai/app/app-config.json` → 同上 |
| **Qoder** | `~/.qoder/skills/` | `~/.qoder/memory/`（新建 `pitfall-rules.md` + 在 `MEMORY.md` 加一行索引） |
| **DeepSeek Harness** | `~/.dsh/skills/` | `~/.dsh/profiles/desktop/agent-instructions.md` |
| **Codex** | `~/.codex/skills/` | `~/.codex/AGENTS.md` |
| **Claude Code** | `~/.claude/skills/` | —（无全局规则文件，只装技能） |
| **ZCode / .agents 共享** | `~/.agents/skills/` | — |

**如果某个客户端用户说在用，但表里的目录不存在**：
去它附近找。例如 Qoder 可能在 `~/Library/Application Support/...`（Mac）
或 `%APPDATA%\...`（Windows）。找到就记下真实路径，找不到就报告「这个客户端的
技能目录没找到，请打开它的技能页面截图给我」。

---

## 第 3 步：装技能

对每个**存在**的技能目录：

1. **先备份**已有版本（如果 `skills/pitfall-expert/` 已存在）：
   移到 `skills/.backup/pitfall-expert-<时间戳>/`，或者直接改名加 `.bak`
2. 把 `pitfall-expert/` 整个复制过去
3. **补可执行位**（解压后常丢）：`hooks/*.sh`、`scripts/*.sh` 要 `chmod +x`
4. **校验**：目标目录的文件数应与源一致；`SKILL.md` 内容逐字节一致

---

## 第 4 步：写全局规则（关键，别漏）

**为什么这一步不能省**：技能装了不写规则 = 用户每次要自己说「先踩坑」。
写了规则 = 每次对话 AI 都带着这套要求。

规则正文在这个包的 **`rules-block.txt`** 里，原样使用，不要改写压缩。

### WorkBuddy（中国版 / 国际版）

改 `app/app-config.json`：

- 目标字段：`personalization.customPrompt`
- **幂等**：先删旧块（`【踩坑专家·全局规则】` 到 `【踩坑专家·全局规则结束】`），再写新块
- **不覆盖用户原文**：用户可能已经填了自己的要求，新规则接在他的内容**后面**
- 写前先备份 `app-config.json`
- 写完确认 JSON 还能解析，`toneStyle` / `locale` / `disableAgentTeams` 等其它字段都还在

### Qoder

Qoder 的记忆是「索引 + 分文件」结构，不是单个 AGENTS.md：

1. 新建 `~/.qoder/memory/pitfall-rules.md`，内容 = 规则块（含起止标记）
2. 在 `~/.qoder/memory/MEMORY.md` 末尾加一行（如果还没有）：
   ```
   - [踩坑规则](pitfall-rules.md) — 决策类请求先出「踩坑清单」：隐含假设 / 逐条标态 / 分两档
   ```

### DSH

写 `~/.dsh/profiles/desktop/agent-instructions.md`（追加规则块，幂等）。

**这个路径我没在 Windows 上验证过。** 如果 DSH 确实装了但这个文件写完后
用户在 DSH 里发「先踩坑」没反应，就说明路径不对——报告里要写清楚这一点。

### Codex

写 `~/.codex/AGENTS.md`（追加规则块，幂等）。

---

## 第 5 步：给报告（照这个格式，别自由发挥）

```
| 客户端 | 技能 | 全局规则 | 路径 / 备注 |
|---|---|---|---|
| WorkBuddy 中国版 | ✅ 已装 | ✅ 已写 | ~/.workbuddy |
| WorkBuddy 国际版 | ⏭ 没装 | — | 目录不存在 |
| Qoder | ✅ 已装 | ✅ 已写 | ~/.qoder |
| DSH | ✅ 已装 | ⚠️ 已写但未验证路径 | ~/.dsh/profiles/desktop/agent-instructions.md |

没做成的事：
- xxx（原因：xxx）
```

**然后告诉用户怎么验证（30 秒）：**

> 打开 WorkBuddy 新开对话，发这句：
> `先踩坑：我要把旧手机的照片和微信记录迁到新手机`
> 看到报告、里面有 `CODE-026` 这种卡号 = 装好了。
> 什么都没出 = 把截图发我。

---

## 硬规矩（违反任何一条 = 这次装得不算数）

1. **目录不存在就跳过并报告**，不许假装装了
2. **覆盖前先备份**，不许直接删用户的旧版
3. **写配置必须幂等**，重装不许把规则写两遍
4. **不许动用户配置里的其他字段**（只加/删规则块）
5. **没跑通的不许报 ✅**，用 ⚠️ 或 ❌，写明卡在哪
6. **两个 WorkBuddy 实例都存在就都装**，别只装一个

---

## 备选：如果 AI 没有文件权限

包内还有平台脚本，让用户手动跑：

- **Mac**：`sh install.sh`
- **Windows**：双击 `install.ps1`（或右键 → 使用 PowerShell 运行）

但这两种方式**不会像你一样发现环境问题**，所以能用第 1–5 步就别用备选。
