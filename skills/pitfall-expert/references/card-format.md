# 坑卡字段规范与回写流程（cards/*.yaml）

> 单一真源：仓库根 `cards/<domain>.yaml`，技能与引擎共用。任何格式变更必须先过引擎校验器（见文末）。

## 文件结构

每个领域一个 yaml 文件：文件头（version/domain/updated/card_count）+ `cards:` 数组。

```yaml
version: "0.4.0"
domain: code            # code | math | research-decision | …
updated: "2026-10-15"
card_count: 23
cards:
  - id: CODE-001        # 前缀=来源族（CODE 文献卡 / CI 案例卡 / RD 调研决策 / MATH 数学），全库唯一
    title: 虚假不可能性
    description: …      # ① 描述：这个坑是什么、为什么会发生
    symptom: …          # 症状：什么迹象说明正在踩（供人工对照）
    severity: {S: 4, O: 3, D: 4}   # FMEA：S 伤害 / O 发生率 / D 隐蔽度，0–10
    evidence: {source: "Zhou et al., WebArena, ICLR 2024 (arXiv:2307.13854)", level: empirical}
    fix: …              # ② 规避动作：可执行的防御
    verifier: …         # ③ 验证器：一条可执行的检查/命令/可观测信号（M13）
    confidence: backed_by_context  # backed_by_context | needs_verification | assumption
    pass_k_relevant: true   # 该坑是否与复跑一致性相关（pass^k）
    triggers: [方案选型, feasibility, impossible]   # ④ 触发词：强制双语（中文+英文）
    # —— 可选扩展字段（引擎不校验，供溯源）——
    hazard_type: 事实性陷阱      # 常见错误/隐含前提/易错环节/工具链环境/事实性陷阱/逻辑漏洞/隐性条款坑
    latent_condition: …          # 长期隐患（潜伏条件）
    source_ref: docs/cases/坑点案例库-v1.md D1   # 案例溯源（路径必须真实存在于仓库；未入仓的原始记录写明「未入仓，结论内联」）
    origin: personal-case（用户真实翻车案例提炼，证据已独立锚化）  # 个人案例层标注：坑通用但出处为个人实践——新用户的换卡模板；不写=公共层
    falsification: …             # 否证动作（L5 强制）：拿什么能推翻这张卡——无否证动作的 ✅ 不入库（元坑㉒）
    # —— 可选拦截规则（引擎校验结构；门控 gate-core 直接消费，v0.7.8+）——
    # 仅给判定可机器化的坑挂：hard=block 模式下硬阻断（exit 2）；soft=放行但显著警告+日志。
    # patterns 为 JS 正则字符串；缺省 tools=['Bash']（作用于命令文本）；作用于 Write/Edit 写入内容的规则必须显式 tools: [Write]。
    # 每条 pattern 必须有正反例测试（在开发仓库里是 engine/test/gate-core.test.js，
    # 良性语料回归是准入门槛）——误拦一条，用户拆一次门。
    intercept:
      - tier: hard              # hard | soft
        tools: [Bash]           # Bash（命令文本）| Write（Write/Edit/MultiEdit/NotebookEdit 的写入内容）
        patterns:
          - '\brm\s+…'          # 正则字符串，YAML 单引号风格（反斜杠字面保留）
```

## 四件套 = 入库硬标准

一张卡必须同时有：**描述（description+symptom）、证据（evidence，带等级）、规避动作（fix）、验证器（verifier）**。缺任何一件不许入库——没有验证器的坑卡只是一条担忧，担忧不改变失败概率。

- `evidence.level`：`empirical`（实证研究）/ `case`（真实翻车案例）/ `consensus`（社区共识）/ `opinion`（观点，尽量不用）；
- `triggers` 双语是硬要求（元坑⑩）：中文任务靠中文词、英文任务靠英文词，缺一边就是半个盲区；
- `confidence` 表达当前把握：`needs_verification` 的卡命中时只能进 ❓ 区；

## 回写流程（L5）

1. 报告「回写预告」节列出草案 → 用户确认；
2. 按上述 schema 写入对应 `cards/<domain>.yaml`（新领域先建文件并在 SKILL.md 能力表登记）；
3. 新领域激活三件套：capability 边界 + ≥5 张带溯源坑卡 + ≥1 条案例回放；
4. **未遂坑优先**（海因里希 1:29:300）：被拦下的坑、低损害小坑优先入卡；
5. **跨域查重门（元坑㉑，2026-10-26 起）**：入库前对新卡跑全库触发词交集比对——命中（与任何既有卡共享 ≥2 个触发词）即强制人工裁决「合并 or 分立」，裁决理由写入卡头注释；脚本只抓词面，标题/描述语义近似仍需人工读一遍全库目录（查重缘由：8 对同义双卡全部漏过无查重的旧流程）：

```bash
# 引擎层级随安装形态不同（市场包/技能包压平在 engine/，开发仓库在 engine/src/）——
# 先探测再用，不要写死其中一个（写死会在另一种形态上必然失败）。
node -e "const fs=require('fs'); const P=fs.existsSync('./engine/scanner.js')?'./engine/scanner.js':'./engine/src/scanner.js'; const {loadCards}=require(P); const cards=loadCards('./cards').cards; \
const NEW='CODE-046'; const me=cards.find(c=>c.id===NEW); \
if(!me){console.log('未找到 '+NEW);process.exit(1)} \
const myT=new Set(me.triggers.map(t=>t.toLowerCase())); let hit=0; \
for(const c of cards){ if(c.id===NEW) continue; \
  const shared=c.triggers.filter(t=>myT.has(t.toLowerCase())); \
  if(shared.length>=2){hit++;console.log('疑似重复 '+c.id+'《'+c.title+'》共享: '+shared.join(','))}} \
console.log(hit?hit+' 张待人工裁决':'词面查重通过（语义近似仍需人工复核）')"
```

6. 入库前跑校验（不通过不入库）：

```bash
node -e "const fs=require('fs'); const P=fs.existsSync('./engine/scanner.js')?'./engine/scanner.js':'./engine/src/scanner.js'; const {loadCards}=require(P); const r=loadCards('./cards'); console.log(r.cards.length+' cards', r.errors.length? JSON.stringify(r.errors):'✓ no errors')"
```

**引擎在哪**：不同安装形态的引擎层级不同——`./engine/scanner.js`（技能包/市场包，引擎压平在 `engine/` 一层）或
`./engine/src/scanner.js`（满血包/开发仓库，未压平）。**上面的命令已经自带探测，不用手改**；
手写路径时路径错了 Node 报 `Cannot find module`，那不等于卡库有问题。
