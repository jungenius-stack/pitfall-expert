# 给 AI 的安装说明（照这五步做，做完给报告）

这是一份**踩坑专家**技能包。你的任务是把它装进用户机器上所有支持的客户端，
并让「踩坑规则」在**每次对话**都生效（不是只装个文件夹就完事）。

> **先说边界**：你没做成的步骤要明说，不要假装做到。
> 用户拿这份报告去判断装没装好——你报错了，他会截图问我；
> 你假装成功，他会在下次真要用的时候才发现，那时已经来不及。

---

## 第 0 步：摸清环境（不许跳过）

1. 确认家目录：{{HOME_HINT}}。下面的路径里 `~` 都指它。

2. 确认你有能力：读压缩包内文件、写文件、改 JSON。
   **有就继续。**
   没有就直说「我没有文件操作权限」，然后告诉用户改用包里的一键脚本
   （{{MANUAL_RUN}}）——**不要让他去 WorkBuddy 技能页点「导入」**：
   这个包解压后约 23M／三千多个文件，应用内导入器实测上限约 2MB，会装失败或只装一半。

3. **确认这台机器上有哪些客户端**——以目录实际存在为准，不要凭想象列。
   WorkBuddy 可能有两个家目录（中国版 `~/.workbuddy`、国际版 `~/.workbuddy-ai`），
   两个都可能同时存在；用「本会话能加载到哪些技能」或 `app/app-config.json`
   的修改时间判断哪个真的在跑。两个都在就两个都装。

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

{{CLIENTS_SECTION}}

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

### DSH（仅当这台机器上确实有 `~/.dsh`）

写 `~/.dsh/profiles/desktop/agent-instructions.md`（追加规则块，幂等）。

**这个路径没有跨平台验证过。** 如果 DSH 确实装了、但这个文件写完后
用户在 DSH 里发「先踩坑」没反应，说明路径不对——报告里要写清楚这一点。

### Codex（仅当这台机器上确实有 `~/.codex`）

写 `~/.codex/AGENTS.md`（追加规则块，幂等）。

---

## 第 5 步：给报告（照这个格式，别自由发挥）

**只列第 2 步真去查过、并且这台机器上确实存在的客户端。**
用户没装的东西不要写进表里——那不是信息，是噪音。

```
| 客户端 | 技能 | 全局规则 | 路径 / 备注 |
|---|---|---|---|
| WorkBuddy 中国版 | ✅ 已装 | ✅ 已写 | ~/.workbuddy |
| WorkBuddy 国际版 | ⏭ 没装 | — | 目录不存在 |

没做成的事：
- xxx（原因：xxx）
```

如果三个客户端全都没装（说明用户可能还没启动过它们），就写一行字：
「这台机器上没找到 WorkBuddy / Qoder 的技能目录，请先打开其中一个再让我装。」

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

包内还有一键脚本，让用户手动跑：{{MANUAL_RUN}}

但这种方式**不会像你一样发现环境问题**，所以能用第 1–5 步就别用备选。
