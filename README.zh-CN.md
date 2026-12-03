<div align="center">

**简体中文** · [English](README.md)

# 踩坑专家：AI 开工前，先把坑踩一遍

### 一个给 AI 代理用的任务前风险扫描，覆盖代码、数学、调研决策、Agent 安全、科学/ML、创意写作与决策战略七域。

**看到一件想让它干的活，先知道它会在哪翻车。**

[![M8ven Score](https://m8ven.ai/badge/mcp/jungenius-stack-pitfall-expert-25pguy?v=4166e02af23fc5a86ed33a78fa10e700)](https://m8ven.ai/mcp/jungenius-stack-pitfall-expert-25pguy?s=readme)

[Quick start](#快速开始) · [工作原理](#工作原理) · [能防什么](#能防什么) · [战绩](#战绩) · [FAQ](#faq)

**立刻跑一次**（免安装、免克隆）：

```bash
npx pitfall-expert "重构支付模块" --tier quick
```

> 已发布到 npm（[pitfall-expert](https://www.npmjs.com/package/pitfall-expert)）。registry 不可达时的 GitHub 兜底：`npx --yes github:jungenius-stack/pitfall-expert "重构支付模块" --tier quick`。

**装成依赖**（装完 `pitfall-expert` / `pitfall-expert-scan` / `pitfall-expert-mcp` 三个命令都可用）：

```bash
npm install pitfall-expert
```

**接进 MCP 客户端**（Claude Desktop / Codex / DeepSeek Harness，stdio）——装完上面那条后，指向装好的入口：

```json
{
  "mcpServers": {
    "pitfall-expert": {
      "command": "node",
      "args": ["/你的项目路径/node_modules/pitfall-expert/engine/src/index.js"]
    }
  }
}
```

若 `node_modules/.bin` 已在 PATH 上，直接写命令名即可：

```json
{
  "mcpServers": {
    "pitfall-expert": { "command": "pitfall-expert-mcp" }
  }
}
```

**装技能 + hooks 到所有已检测的 Agent 外壳**：

```bash
git clone https://github.com/jungenius-stack/pitfall-expert.git && cd pitfall-expert && sh install.sh
```

</div>

---

你的 agent 说**「搞定了」**——迁移根本没成。它顺着注定翻车的方案点头，把单次走运当稳定，你是在收到账单时才发现的。

**踩坑专家**在任务动手**之前**扫描：拿任务对照 `cards/` 七域 128 张坑卡——每张都从真实事故与同行评审研究提纯——每条阻断级坑绑定**可执行验证器**（判定表前置+执行结果回填），输出**诚实的结构化报告**：先说「动手前必须完成的检查」，再分三块交代——✅ 这次扫描确认了什么 / ❓ 需要你去查的（每条附 5 分钟内的补验动作）/ 🚫 这次看不到什么。

这些失效模式都有测量数字背书：agent 把可做任务判成「做不到」占 WebArena 失败的 54.9%；宣称完成但环境没变（MAST）；弱测试假绿（SWE-bench 7.8%「通过」补丁是错的）；单次走运当稳定（pass^8 < 25%）；用户错了也附和（Science 2026：51%）。这些研究本身就是卡库的种子卡——卡数以 `cards/` 目录实数为准。

匹配在本地对 YAML 卡做关键词扫描，引擎不联网。报告仍含完整任务并返回 AI 客户端，客户端可能留存或传输；见[本地数据与隐私](#本地数据与隐私)。

> **效应上限（诚实声明，2026-10-18 补）**：同类「检查清单」干预在真实高风险场景的实证是**分叉的**——WHO 手术清单全球对照死亡率 RR≈0.53（Haynes, NEJM 2009），但加拿大安大略 101 家医院、n≈21.5 万台的强制推行实验**零效应**（死亡 OR=0.91, P=0.13；Urbach, NEJM 2014）。分歧的中介变量是**执行保真度**（挪威阶梯楔形 RCT 证实「三部分全做」才有效）。所以：**本工具的效果取决于你是否真的按报告执行阻断待办**，纸面合规状态下效应可以归零。我们不承诺「装了就更安全」，只承诺「你能分清哪些查过、哪些没查」。

<details>
<summary><strong>你的 agent 交回什么</strong>——未发布工作区引擎输出节选（快扫档，省略部分字段和候选）</summary>

```text
# 踩坑报告 · ⚡ 快扫
- 任务：帮我把 users.csv 按省份汇总人数，注意处理空值和重复行
- 领域判定：代码（中）｜128 张坑卡逐条词面评分，不是逐条事实核验

## ✅ 已查证区（0 项）
本引擎只做坑卡召回，未执行验证器，也未核读外部来源。

## ❓ 未验证区（5 项）
### [CODE-014] CSV/数据解析 …
- 本次任务状态：❓ 仅词面召回；未执行验证器，尚不能判断本任务是否存在此坑
### [CODE-013] 空值与边界输入 …
……其余三项候选略；不表示三个坑已经成立

## 🚫 盲区声明
原始来源和补充出处均未在本次核读，相关性与时效须另核。
```

上面5项是实跑召回数量，不是5项已证实风险。报告分开展示卡库原始来源与补充网址线索；有出处也不等于本任务已验证。调用方完成实际检查、记录原始结果与适用边界后，才能在最终报告中作核验结论。

</details>

> **完成 = 披露完整，而非结果完美。漏报可原谅，谎报不可原谅。**

## 快速开始

**装技能**（一条命令，装到检测到的所有外壳目录）：

```bash
git clone https://github.com/jungenius-stack/pitfall-expert.git && cd pitfall-expert && sh install.sh
```

兼容 ZCode / DeepSeek Harness（`~/.agents/skills/`）、Claude Code（`~/.claude/skills/`）、Codex CLI（`~/.codex/skills/`）、WorkBuddy。卸载：`sh install.sh --uninstall`。

**对话里说**：

```text
先踩坑：我打算把生产数据库从 MySQL 迁到 PostgreSQL
```

**命令行扫**（`install.sh` 已顺手装好引擎依赖；只 clone 没跑 install.sh 的，先 `npm install`）：

```bash
node engine/src/cli.js "把 users.csv 导入 SQLite，注意空值和编码" --tier standard
```

**装门控（推荐）**——技能自动激活率只有 20–50%（社区实测，非同行评审测量），门控不靠任何人的自觉：`install.sh` 末尾会打印一段填好绝对路径的注册片段，合并进 `~/.claude/settings.json` 即可（不自动写入——拦人的东西不静默装）；细节与分级见 [hooks/README.md](hooks/README.md)（默认先报告后放行；`PITFALL_HOOK_MODE=block` 硬拦 `rm -rf`、`git push --force`）与 [dsh-plugin/README.md](dsh-plugin/README.md)。

**不装也行**——零安装入门版：一段提示词贴进任何聊天模型，保命机制全保留（[docs/入门版-贴即用.md](docs/入门版-贴即用.md)）。

**交工那一刻**——交付对账·贴即用姊妹篇：AI 说"做完了"，拿单子对——需求逐条打勾（防少做）+ 改动文件清单（防多做）（[docs/交付对账-贴即用.md](docs/交付对账-贴即用.md)）。

## 工作原理

agent（或 CLI）拿任务对照 `cards/<domain>.yaml` 扫描——每张命中带证据，每条真坑绑可运行验证器。技能人格（L0–L5 流水线 + M1–M13 机制）跑引擎跑不了的部分：L2 两问分级、不对称性判断、回写预告。报告写完过五条 DoD 机检（`dod_check.py`）。**技能=说明书，引擎=肌肉，门控=安全带。**

## 卡库分层：公共精萃 + 个人案例模板

128 张卡分两层（`origin` 字段区分）：**公共层**（115 张，未标注）——empirical/case/共识锚定的通用坑，随技能分发；**个人案例层**（13 张，`origin: personal-case`）——来自真实用户自己踩的坑（调研选型连环翻车 D1–D8、设计系统实战、开发本项目时的亲测），**内容已通用化、出处是个人实践**。它们同时是新用户的活教材：照这 13 张的写法（真实事件→通用化→独立证据锚定）把你自己的翻车写成卡，替换成你的，就是你的专属踩坑专家。

## 能防什么

| 领域 | 卡库 | 能防 | 诚实声明「不能防」 |
|---|---|---|---|
| 代码/工程 | code.yaml | 幻觉式完成、复跑不一致、测试假绿、缺省行为坑、类型强转、falsehoods、级联失败、LLM 评代码不可靠；不可逆操作只能做**事前提醒** | 架构品味、业务逻辑正确性、闭源内部、**模型在执行那一刻自己判断失效** |
| 数学 | math.yaml | 循环论证、逆否命题混淆、归纳跳步、量纲误用、边界遗漏、概率/p 值陷阱 | 开放猜想 |
| Agent 安全 | agent-security.yaml | MCP 供应链投毒、OAuth 适配层 RCE、间接提示注入三要素、工具调用零可见性、sampling 反向操控、agent 身份权限滥用 | 物理隔离、零日漏洞 |
| 调研/决策 | research-decision.yaml | 「搜不到≠不存在」误判、口径坑、小样本容量结论、传言驱动分析、隐性条款层、优势归属错配、AI 谄媚与判断偏差系（稳定≠正确/裁判抓不出坏答案/自纠幻觉/权威偏置） | 预测未来、对手策略 |
| 科学/ML | science.yaml | 训练/测试泄漏、join 行爆炸/丢行、口径不一、回测未来数据、准确率悖论、事实一致性打分失效；表格取值错位、图表矛盾不拒绝、统计检验适用性、命令参数错配、图表误读与误导图预检 | 特征工程陷阱、实验设计 |
| 创意/写作 | creative.yaml | 长篇一致性漂移、中段遗忘、风格趋同/AI 味、AI 评委弱区、结构计划失守 | 真实读者偏好、原创性判断 |
| 战略 | strategy.yaml | 建议遗漏偏差（无「不动作」基线/退出条件）、语气框架敏感、自报置信度未校准、自动化偏置（独立判断先行）、博弈论对手假设与 AI 起草承诺 | 真实概率预测、非公开条款、替代人类担责 |

卡数以 `cards/` 目录实数为准（勿信写死的数字）。未建卡领域（如未来新增域）在每份报告的盲区区显式声明。

### ⚠️ 它不防什么（2026-12-03 补，起因是一次真实事故）

**它不防模型在动手那一刻的失控。**

真实案例：有人在 agent 里让它跑项目脚本，模型切错目录、只看了目录里前 3 个文件，
就执行 `rm -rf` 把整个工作区删了——包括工具包和文档资产。权限全开着，模型自己也没有做任何校验
（没问自己在哪个路径、删的是什么、能不能恢复）。

**这类事故，本技能管不了。** 原因是结构性的：

| 你的期待 | 它实际能做的 |
|---|---|
| 让模型不犯这个错 | 做不到。卡库是「事前扫一遍已知的坑」，模型在那一秒判断失效，任何提示词都挡不住 |
| 拦下危险命令 | 只能认命令**文本**（`rm -rf` 这类），认不出「你正站在哪个目录」「这目录里有什么」 |
| 删了还能捞回来 | 完全不提供。它没有回收站，不接管你的删除动作 |

**要防这类事，得在它之外另配三样**（这些都不属于本技能）：

1. **让删除可恢复**：把 `rm` 换成一个「挪到回收站」的包装，别让它真删。
2. **开快照**：Time Machine、目录级快照、或高频 git commit。
3. **客户端层面收权限**：这个得看你用的 agent 支不支持（见下）。

### 门控在哪能用、在哪用不了

技能带 `hooks/`（命令门控），但**不是所有客户端都支持 hook**：

| 客户端 | 门控能用吗 |
|---|---|
| Claude Code | 支持 PreToolUse hook，注册后可拦 |
| DeepSeek Harness | 支持（走 `dsh-plugin/`） |
| **ZCode / 多数 GUI agent** | **不支持 hook 机制**——门控装不上，等于没有 |
| WorkBuddy / 豆包 / Qoder / Codex | 只吃技能（`SKILL.md`），不执行 `hooks/` 里的 shell |

**在「不支持 hook」的客户端上，本技能只能做「事前建议」，做不了「执行时拦截」。**
装之前先确认你用的客户端在不在上表的「支持」那一栏——别以为装了就有保护。

## 战绩（数字说话）

- **10/10** 真实翻车案例回放通过（源自 56K 字事故记录精读）；
- **12/13** 外部盲测覆盖——两份实战分享 13 条坑，唯一没接住的恰好落在能力表声明过的盲区；
- **4 次开发实盘自我抓坑**（如「白名单规则放过 git push --force」）——公开记录在[元坑登记簿](skills/pitfall-expert/references/meta-pitfalls.md)（现 24 条，含两次「看似纯增益、当日回滚」的匹配实验）；
- **双源红队评审**（v0.6）：同源局外人子代理 + 异源 GLM-4.6 各攻击一轮，20+ 失效场景全部落档、已修 13 条（[红队评审](docs/红队评审-v1.md)/[沉思评审](docs/沉思评审-v1.md)）；
- 两个并行独立实现收敛到同一套诚实公理（v0.4 合并）；41 万 star 的 [REA](https://github.com/morluto/rea) 独立选了同样的「技能+引擎+插件」分发形态。

## 反馈漏报 / 误报

卡库靠真实案例升级。踩了坑没拦住（漏报）或不相干任务被命中（误报），重跑一次带 `--feedback`：输出脱敏反馈包——卡 ID、分数、卡库/引擎版本、域判定；**默认不含任务原文**（附原文加 `--with-task`，提交前自查敏感信息）——直接贴进[漏报](.github/ISSUE_TEMPLATE/false-negative.md)/[误报](.github/ISSUE_TEMPLATE/false-positive.md) issue 模板。每个案例都会变成噪音电池与评测集的回归样本。

```bash
node engine/src/cli.js "你的任务" --tier standard --feedback
```

> **实战征集**：如果它真的替你拦下过一次坑，开一个带 `showcase` 标签的 issue——真实案例会变成新卡，署名进 source_ref。

## 本地数据与隐私

引擎默认向 `~/.pitfall-expert/hits.jsonl` 写本地命中账本，用于统计与验票，不会自动上传。**仅源码变更，尚未同步已安装端、未发版**：即将采用的新默认仅存 `schemaVersion: 2`、`ts`、`ticket`、`source`、`tier`、`domain`、`taskHash`（完整任务的 SHA-256），以及仅含 `id`/`score` 的 `hits`，不存任务原文或 `trig`。无盐摘要只用于匹配，不是匿名化、防伪或抗字典措施。旧记录原样保留。

`PITFALL_LEDGER_TASK=on` 才额外以 `task` 保存前 60 个 UTF-16 码元，短前缀也可能泄密，不建议公开。`PITFALL_LEDGER=off` 关闭账本写入且不签票，不清理旧记录，不去除 stdout/返回 AI 客户端报告中的完整任务，也不关闭独立日志。hook 决策日志默认关，开启后可保留最多 200 个 UTF-16 码元的输入。文件权限、客户端处理与新旧验票边界见 [PRIVACY.md](PRIVACY.md#中文)；票据不是签名，有票不证明 verifier 已执行。

## FAQ

<details>
<summary><strong>哪些外壳能用？</strong></summary>

任何扫描技能目录读 SKILL.md 的外壳：ZCode、DeepSeek Harness、Claude Code、WorkBuddy。引擎另支持 MCP；hooks 遵循 Claude Code / WorkBuddy 契约。

</details>

<details>
<summary><strong>会把我的任务上传或收集遥测吗？</strong></summary>

不会。匹配是对 YAML 卡文件的本地关键词扫描——引擎零网络调用。可选的 `--feedback` 反馈包默认不含任务原文（只有卡 ID、分数与版本号）。

</details>

<details>
<summary><strong>命中看起来不对劲</strong></summary>

先更新——`git pull`。卡库在持续演进，过期卡是怪异命中的主因。还不对？附上 `--feedback` 反馈包提一个误报 issue，每个案例都会变成回归样本。

</details>

<details>
<summary><strong>必须装 Node 吗？</strong></summary>

技能不用（模型直接读卡）。引擎/CLI/hooks 需要 Node ≥20（直接依赖为 js-yaml 与 MCP SDK）。资源缺失一律显式声明降级，绝不静默、绝不虚构。

</details>

<details>
<summary><strong>门控会拖慢我的 agent 吗？</strong></summary>

门控跑快扫档（亚秒级本地关键词匹配）。默认模式只报告不拦；block 模式只拦破坏性命令。急停开关：`PITFALL_HOOK_DISABLE=1`。

</details>

<details>
<summary><strong>这和「风险清单」模板有什么区别？</strong></summary>

三个区别：每条真坑必须绑**可执行验证器**（判定表前置、执行结果回填——绑不上降级 ❓ 区，担忧不算数）；发现四分级，纸老虎**判狼须 A 级一手证据**且可被重新质疑（防清单通胀也防错判免疫）；报告结构有机检脚本把关。没有验证器的清单只是愿望清单。

</details>

<details>
<summary><strong>漏了坑 / 出了 bug？</strong></summary>

漏坑是预期内的（公理 1），[报 issue](../../issues) 回写坑卡就是贡献（未遂坑优先）；谎报是最严重的 bug，追根因。提交前先跑 `sh skills/pitfall-expert/scripts/selfcheck.sh`。

</details>

## 文档

- [SKILL.md](skills/pitfall-expert/SKILL.md)——流程本体（L0–L5、M1–M13、迷你样例）
- [方法论 v0.3](docs/踩坑专家方法论_v0.3.md)——真源（九层结构+自举回放）
- [docs/cases/](docs/cases/)——回放考题档案（真实案例+外部盲测）
- [CONTRIBUTING.md](CONTRIBUTING.md)——坑卡贡献：四件套、双语 triggers、证据分级

## 出身（诚实声明）

v0.4+ 是**两个并行独立实现的合并**（ZCode 线 + WorkBuddy 线，同一需求两平台各跑全程），双方独立收敛到同一套诚实公理，各贡献所长。融合过程自己踩的坑登记为元坑 ⑨–⑫，不藏。欢迎贡献更多语言翻译。

## 许可

代码（engine/ skills/ hooks/ dsh-plugin/）：**MIT**。坑卡数据与文档（cards/ docs/）：**CC BY 4.0**——救命清单不该被锁起来。
