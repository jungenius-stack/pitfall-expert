'use strict';
/**
 * pitfall-expert report — 三区契约报告生成
 * 依据 docs/踩坑专家方法论_v0.3.md 第六层：三区任何一区不允许空着不写。
 */

const { DOMAINS, TIERS, detectIrreversibleHints } = require('./scanner');
const { runnableFor } = require('./runnable-verifiers');

const CONFIDENCE_LABEL = {
  backed_by_context: '卡库标为"有依据"（不是本次任务已验证）',
  needs_verification: '卡库标为"待核"',
  assumption: '卡库标为"假设"'
};

const LEVEL_LABEL = {
  empirical: '实证',
  case: '案例',
  consensus: '共识',
  opinion: '观点'
};

function coverageLine(coverage) {
  return Object.entries(coverage)
    .map(([d, v]) => `${DOMAINS[d] || d} ${v.matched}/${v.total}`)
    .join('，');
}

/**
 * 「动手前必须完成的检查」的设计（2026-11-29，第四轮定稿；前三轮全错，错法留在下面防复发）。
 *
 * 前三轮都栽在同一个错误前提：假设引擎能判断「这张卡和这个任务有关」。
 *   一轮·纯严重度     → 16 任务实测：88% 条目零触发词命中、45% 相关度 ≤3。迁移任务把
 *                        「API 中转站风险」推进前置清单，只因它的字段里有「数据」二字。
 *   二轮·加相关性门   → 「把线上数据删掉」排进 CSV 列错位、挡掉 CODE-026（删库+删备份，损失 10，
 *                        相关度只有 3）。相关性门用字段重合计分，通用词多的卡天然占优。
 *   三轮·卡的动作语义 → 「把服务上线」选中 SEC-001 供应链投毒，只因它的 fix 写着「核对发布者身份」。
 *                        拿自然语言去匹配卡的描述文本，结果描述（"部署后才崩"）会被当成动作。
 * 根因：卡库里除 triggers 外，title/symptom/fix/description/severity 全都在描述卡自己，
 *   没有一个是「这张卡与本次任务的关系」。引擎没有这个能力，硬做出来就是噪音。
 *
 * 定稿：把「可靠的」和「不可靠的」拆开呈现，各自不许越界。
 *   可靠层 —— 任务里有没有危险动作。只读任务文本、查固定词表，不涉及任何卡判断；
 *             给出该动作对应的固定自查问题（ACTION_SELFCHECK）。这一层可以当结论用。
 *   卡图层 —— 卡库里「按 triggers 归到同一动作类」的高损失卡。两边都在 triggers 这个
 *             人工筛过的词汇层上匹配（任务文本→动作类；卡 triggers→动作类），不跨层。
 *             这一层仍标「词面归类，不是相关性判断」——归类对不代表这张卡真适用。
 *   空缺层 —— 任务有某动作，但卡库没有该类的高损失卡。如实说「这个动作我们没卡」，
 *             不拿别的卡凑数（实测卡库在「发布/部署」上确实没有 S≥8 的卡）。
 */

// 每类危险动作对应的自查问题：固定文本，不是判断结果。
// 来源：references/tier-triggers.md「不可逆/高危动作显式清单」9 组 + 卡库高频事故的共同结构。
const ACTION_SELFCHECK = {
  '资金': '钱花出去能不能退？如果这一笔是错的，损失上限是多少、谁承担？',
  '删除': '删掉的东西能不能恢复？备份在不在 agent 碰得到的同一个权限域里？先 dry-run 看清会删掉多少行，再动手。',
  'force': '被覆盖的那一版还在不在？force 类操作没有回收站，先确认远端/本地各留一份。',
  '发布': '出问题能不能回滚到上一版？回滚动作本身演练过吗？首个影响到的用户是谁？',
  '外发': '发出去的东西能撤回吗？收件人、附件、链接权限逐项核对过吗？',
  '配置': '改的这条配置生效范围有多大？回滚只需改回来，还是需要重启/重新部署？',
  '保留期': '这条策略什么时候第一次真正删数据？到那天有人会收到通知吗？',
  '迁移': '迁移过程中旧数据还在写吗？中途失败时新旧两份数据怎么对账？回滚要不要把新数据也回滚？',
  '生产': '这条命令连的是生产还是测试？凭据权限有多大——是不是同时覆盖了生产和备份？'
};

/**
 * 卡分类词表（卡图层）：只用「动作本身」，且避开同词异义。
 * 三条实测教训（前两条来自 2026-11-29 前后两轮审计）：
 *   1. 「生产」当独立类会把 SEC-003（提示注入）、STRAT-001 拉进删除类任务——它们只是
 *      triggers 里带「生产凭据」，动作和删除无关。→ 只留动作本身，不留修饰词。
 *   2. 卡侧不能用裸 import/export：CODE-033（幻觉包名）的 trigger 是「import 什么包」，
 *      指的是代码导入，却被归成数据迁移类。中文「导入/导出」歧义小，保留；英文交给多词短语。
 *   3. **删除类不能有裸「删」和裸「delete」（2026-11-29 三轮）。** 实测误归类：
 *      CODE-019 触发词「删除冗余代码」、CODE-007「删除无用代码」被归进删除类，
 *      于是「把线上数据删掉」的前置清单里出现「隐性业务规则遗漏」这种不相干的卡。
 *      删代码和删数据是两件事：前者 git 能回滚，后者回滚不了——把两者混为一类，
 *      等于让「危险程度」失去了意义。裸 delete 同理：JS/Go 里它是语言关键字，代码任务几乎必现。
 *      → 删除类只收明确指「数据/库/表」的词。
 * 误报率是硬指标（Google Tricorder：新检查有效误报率 <10% 才允许上线）。改这张表必须重测。
 */
const ACTION_CLASSES = {
  '删除': ['删库', '删表', '删数据', '删除数据', '清空', '清除数据', 'drop table', 'drop database', 'truncate', 'wipe'],
  '迁移': ['迁移', '搬家', '导入数据', '导出数据', '数据迁移', 'migrate', 'migration', 'backfill', '回填'],
  '发布': ['上线', '发布', '部署', 'deploy', 'publish', 'release'],
  '切换': ['切换', '切流', '灰度', '双写', '蓝绿', 'canary', 'cutover']
};

// 「够严重」的门槛。只决定进不进候选池，不参与相关性判断（那是 action 层的事）。
// 为什么是这个值：交接文档建议 S>=7 || O>=6，实测 12 任务平均筛 3.1 条、最差 11/17 条，
// 清单退化成第二份 ❓ 清单。这个值配合动作类过滤后，实测每任务 0–3 条。
const BLOCK_S_MIN = 8;              // 损失上限 ≥8 直接进候选
const BLOCK_PAIR_S = 6;             // 或：损失 ≥6 且发生率 ≥7
const BLOCK_PAIR_O = 7;
const BLOCK_LIST_MAX = 5;           // Li 2013 工作记忆 4±1 chunk：单段超过 5 项就开始漏读（研究二已核）
const INLINE_CARD_MAX = 5;          // ❓ 区默认展开的卡数；其余折叠成一行（2026-11-30）

/** 英文词要按词边界匹配：子串匹配会让 "import" 命中 "importance"（实测把 RD-023 归进了迁移类）。 */
function containsWord(hay, w) {
  if (!/^[a-z0-9 ._-]+$/.test(w)) return hay.includes(w); // 中文/含标点的词按子串
  return new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(hay);
}

/** 卡的 triggers 归到哪几个动作类（卡图层）。空数组 = 这张卡不归任何动作类。 */
function cardActionClasses(card) {
  const hay = (card.triggers || []).join(' ').toLowerCase();
  return Object.keys(ACTION_CLASSES).filter(k => ACTION_CLASSES[k].some(w => containsWord(hay, w)));
}

/** 「够严重」只用来决定进不进候选池，不用来判断相关性。 */
function isBlocking(card) {
  const { S, O } = card.severity;
  return S >= BLOCK_S_MIN || (S >= BLOCK_PAIR_S && O >= BLOCK_PAIR_O);
}

/**
 * 挑卡图层条目：卡的动作类与任务的危险动作类有交集，且够严重。
 * **扫全库，不限于 matched**（2026-11-29 修正）：实测「把线上数据删掉」在代码域召回 0 张候选，
 * 但 CODE-026（删库+删备份，损失 10）就在库里，只是字段没重合——只看 matched 会漏掉最该查的那张。
 * 卡图层本来就是「按类查表」，不是「从召回结果里挑」，扫全库才符合它的定位。
 * @param pool 全量卡（r.cardIndex）
 * @returns {{ cards, missingClasses, nearMiss }}
 *   nearMiss —— 该类有卡但差一档没进门槛（例：发布类只有 SEC-008 S7/O6）。
 *               单独的缺口披露不够诚实：「没卡」和「有卡但差一档」对用户是不同的信息。
 *               **不改门槛去凑它**——判据是用来筛事实的，不是用来凑数据的。
 */
function selectBlockingByClass(pool, taskActions) {
  const severe = pool.filter(c => isBlocking(c));
  const cards = severe
    .filter(c => {
      const cls = cardActionClasses(c);
      return taskActions.some(k => cls.includes(k));
    })
    .sort((a, b) => (b.severity.S - a.severity.S) || (b.severity.O - a.severity.O));

  const missingClasses = taskActions.filter(k =>
    !severe.some(c => cardActionClasses(c).includes(k))
  );
  // 差一档的卡：归类命中该动作、但严重度不到门槛。给用户看「有这么张卡，你自己判断」。
  const nearMiss = pool
    .filter(c => !isBlocking(c))
    .filter(c => {
      const cls = cardActionClasses(c);
      return missingClasses.some(k => cls.includes(k));
    })
    .sort((a, b) => (b.severity.S + b.severity.O) - (a.severity.S + a.severity.O))
    .slice(0, 2);
  return { cards, missingClasses, nearMiss };
}

/** 一句话说清「动手前要做什么」：优先验证器（可执行），退化到规避动作。 */
function oneLiner(card) {
  const raw = String(card.verifier || card.fix || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '卡库未提供动作，请手工确认';
  // 截到第一个分句：前置清单整句太长，用户会跳过。
  const cut = raw.search(/[；。]|；;/);
  let s = cut > 0 ? raw.slice(0, cut) : raw;
  if (s.length > 70) s = s.slice(0, 70) + '…';
  return s;
}

/**
 * 「为什么给你这一档」——2026-11-30 从「定级理由」改写成人话。
 *
 * 原来写的是「档位来源：调用方显式指定 → 标准档；任务文本命中升档线索：…（按 L0 应锁标准档以上；
 * 引擎不自行升降档）」。用户读完不知道「档位」是什么、更不知道自己该做什么。
 * 现在改成说你实际得到的东西：这次给了几条检查、为什么给这些。
 *
 * 边界不变：引擎不执行 L0 的两问闸门（最坏会改坏什么 / 会重复多少次），也无权替用户定级，
 * 所以这里既不写「已协商」，也不写「无不可恢复风险」——那是调用方的判断，不是词面匹配能给的。
 */
function scanDepthLine(r) {
  const hints = (r.tierHints && r.tierHints.irreversible) || [];
  if (r.tier === 'quick') {
    // 两档运行时：未指定 --tier 时默认实际走 quick；显式 --tier quick 也走这里。
    const defaultNote = r.tierSource === 'default' ? '（未指定 --tier，默认走快速过一遍）' : '';
    let s = `- 这次给了什么：只做快速过一遍${defaultNote}，**没有给检查办法**——所有可疑项都列在下面，需要怎么查得你自己想`;
    if (hints.length) s += `。⚠️ 但你这条任务里有「${hints.map(h => h.label).join('、')}」，这种活值得再扫一次拿检查清单（加 \`--tier deep\`）`;
    return s;
  }
  const base = r.tier === 'deep'
    ? '- 这次给了什么：报告 + 待办检查清单 + 先查哪条的排序 + 对抗追问（检查由你执行，本引擎不代跑）'
    : '- 这次给了什么：报告 + 待办检查清单（旧兼容入口：--tier standard 仍可用，行为同旧标准档；检查由你执行，本引擎不代跑）';
  if (!hints.length) {
    return `${base}。任务里没出现「不可逆动作」类的词，所以按最少打扰的方式给你——**但这不代表安全**：最坏会改坏什么，还得你自己过一遍`;
  }
  return `${base}。因为任务里有「${hints.map(h => h.label).join('、')}」这类不可逆动作，所以把检查提到了最前面`;
}

/**
 * 反馈入口（2026-11-30 补，研究报告点名的核心指标）。
 * 研究原话：「下载量或安装量不能作为采用成功的判断标准——需要追踪的是工具实际运行次数**和输出处理率**」。
 * 我们此前只有运行次数（账本 hits 表），没有任何「用户看了之后照做了吗」的信号。
 *
 * 设计边界：
 *   · 不自动采集——只有用户主动跑 `--feedback-ok` / `--feedback-no` 才记录一行；
 *   · 只记票据 + 一个布尔值 + 时间，不记任务原文、不记看了哪条；
 *   · `--stats` 里汇总成「处理率」，并同时显示样本量——样本小于 10 时明说「不足以下结论」。
 */
function feedbackHint(r) {
  if (!r.ticket) return null; // 无票据就没法回填，不提示（否则用户做了也记不上）
  const lines = [];
  lines.push(`- 这份报告有用吗？有用就跑 \`--feedback-ok ${r.ticket}\`，没用跑 \`--feedback-no ${r.ticket}\`（只记一次，不含任务内容）`);
  // 2026-12-20 第二步：报告主动给「后来救到你没」的入口——结果账不能只靠用户自己想起。
  lines.push(`- 这条后来救到你没？按报告真拦住了事就跑 \`--outcome ${r.ticket} saved --cmd \"<命令>\" --expect \"<预期输出>\" --output \"<实际输出>\" --exit 0\`（要绑命令指纹，光写一句「救了我」不算数）；误报了跑 false-alarm；把没查的说成查过跑 false-verified（同样要绑证据）`);
  return lines.join('\n');
}

/**
 * 「为什么列给你」——只回答引擎真能回答的那一层（2026-11-29 补）。
 *
 * 原来这里写的是 `命中依据：字段重合：title/description/symptom/fix（数据）`——
 * 那是匹配过程的日志，用户读不出「这跟我有什么关系」。研究（采用漏斗 §5.3）说：
 * 预检工具只输出「有风险」而不解释为什么，价值会被严重低估。
 *
 * 但也不能反过来假装能回答「你为什么有风险」——那是判断，引擎只做词面匹配。
 * 所以这句只写引擎知道的事实：任务里哪个词，对上了这张卡的哪个词。
 * 并紧跟一句「词对上≠适用」，因为「删除代码」和「删除数据」共享一个「删」字，
 * 语义却相反——这正是 2026-11-29 修掉的那个误报的成因，值得直接告诉用户。
 */
function whyMatched(s, actionKeys) {
  const trig = s.m.triggerHits || [];
  // 先看它是不是靠「动作类」进来的（前置清单那条路径）——那比词面重合强得多，
  // 不能因为 triggerHits 为空就说成「弱信号」。实测 CODE-026 在「把线上数据删掉」里
  // 触发词 0 命中（它的 triggers 是「删库」「备份」这类短语），但分类命中删除类、
  // 进了前置清单第一名。两者都算「为什么列给你」，但理由完全不同，不能写混。
  // actionKeys 是 [{key,label,selfcheck}] 对象数组（不是字符串），必须取 key 再比——
  // 2026-11-29 实测踩过：直接 includes(k) 拿字符串比对象永远 false，
  // 于是所有卡都退化成「弱信号」，「为什么列给你」这句变成了一句错的解释。
  const keys = (actionKeys || []).map(h => (h && h.key) || h);
  const cls = keys.length ? cardActionClasses(s.card).filter(k => keys.includes(k)) : [];
  if (cls.length) {
    return `你的任务里有「${cls.join('、')}」这类动作，这张卡讲的正是这个动作（按前缀清单的分类对上来）`;
  }
  if (trig.length) {
    return `你的任务里有「${trig.join('」「')}」，这张卡的触发词里也有`;
  }
  const toks = s.m.sampleTokens || [];
  if (toks.length) {
    return `你的任务和这张卡都提到了「${toks.slice(0, 3).join('」「')}」这类词（弱信号，只说明话题沾边）`;
  }
  return '没有具体词重合，按领域默认对照列出';
}

/**
 * 卡片条目（2026-11-30 改版：从 7–9 行压到 4–6 行）。
 *
 * 原来每张卡有 7 行，其中三行是同一句免责的不同说法：
 *   「这条来源有多硬」「卡库把握程度」「这次查了没有」——都在说「我没验证」。
 * 同一件事说三遍，不增加信息，只增加长度。实测 ❓ 区 13 张卡占 17,108 字节，
 * 是报告变长的主因。研究（AgentIF）说约束/信息越长越难遵循，Stanford 实证说格式零效应。
 *
 * 现在保留的：症状（是什么）/ 规避动作（怎么躲）/ 为什么列给你（凭什么相关）。
 * 合并成一句的：「卡库出处 X（等级 Y），本次未核读；这次没查过」——三层意思一句话说完。
 * `detail=true` 时把完整出处摊开（极少用，留给「我要看原始链接」的场景）。
 */
function cardEntry(s, actionKeys, opts = {}) {
  const c = s.card;
  const lines = [];
  lines.push(`### [${c.id}] ${c.title}`);
  lines.push(`- 症状信号：${c.symptom}`);
  lines.push(`- 规避动作：${c.fix}`);
  lines.push(`- 为什么列给你：${whyMatched(s, actionKeys)}。**词对上不等于适用**——同一个字可能是两件事（删代码 vs 删数据）`);
  // 三合一免责 + 一句「查了没有」：前者说出处靠不靠得住，后者说这次动没动手。
  // 2026-11-30 精简时曾把「这次查了没有」并进出处行，被测试抓住——
  // 这是报告最关键的一句（这卡到底查没查），不能藏在从句里，必须独立成句。
  const level = LEVEL_LABEL[c.evidence.level] || c.evidence.level;
  const src = opts.detail ? c.evidence.source : String(c.evidence.source).slice(0, 60) + (String(c.evidence.source).length > 60 ? '…' : '');
  lines.push(`- 出处：${src}（${level}；卡库怎么记的，本次未核读）`);
  lines.push('- 这次查了没有：❓ 没有。只说明任务里出现了相关词，你这条任务会不会踩，还不知道');
  if (opts.detail && c.endorsement) {
    // 历史背书混有未核归因与“亲读”自称；只展示可追溯链接，不将旧叙述当本次查证。
    const urls = [...new Set(String(c.endorsement).match(/https?:\/\/[^\s<>"\u3000-\u303f\u4e00-\u9fff—]+/g) || [])];
    lines.push(`- 补充出处线索（本次未核读，相关性待核）：${urls.length ? urls.join('；') : '卡库有补充背书记录，但未提取到可追溯网址'}；不据此认可整卡主张`);
  }
  const rv = runnableFor(c.id);
  if (rv && rv.cmd) {
    lines.push(`- 可直接跑（只读，复制改目标即可）：\`${rv.cmd}\` — ${rv.note}`);
  } else if (rv) {
    lines.push(`- 这条没有可复制命令：${rv.note}`);
  }
  if (c.pass_k_relevant) lines.push('- ⚠️ 这类坑一次通过不算数，至少跑 3 次看结果稳不稳');
  return lines.join('\n');
}

/** 折叠行：剩下那些卡压成一句话，只列卡号不列标题（标题截断后会变成半个词，反而更难读）。 */
function foldedLine(rest) {
  return `（另有 ${rest.length} 条相关度更低的：${rest.map(s => s.card.id).join('、')}。要全看，加 \`--full\`）`;
}

function buildReport(r) {
  const L = [];
  const tierInfo = TIERS[r.tier];
  const en = r.lang === 'en';
  // 报告仅消费词面召回，不信任旧版 verified 分组或调用方自行塞入的“已验证”数组。
  const matched = r.matched;

  // 2026-11-30：标题直接带任务名，用户第一眼就知道这是关于什么任务的报告。
  // 原来标题只有「踩坑报告」，任务名在后面五行元数据里——用户得读到第三行才知道这是针对什么的。
  {
    // 2026-12-01：用户点市场示例时，任务文本带着触发词（「先踩坑：我要…」）。
    // 标题里不该复述触发词——那对用户是噪音，他关心的是后面那件事。
    let t = String(r.task || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(先踩坑|帮我踩坑|查坑|pitfall-check|premortem|查一下坑)[:：]\s*/i, '').trim();
    if (!t) t = String(r.task || '').trim();
    const short = t.length > 40 ? t.slice(0, 40) + '…' : t;
    // 2026-11-30 盲测抓到的矛盾：标题断言「把线上数据删掉」，正文却说「如果那条命令确认是只读的…」
    // 报告自己不确定任务是不是在删数据，标题就不该用肯定语气复述任务。
    // 加引号标明「这是你的原话」，不是报告的判断——判断在下面。
    L.push(`# 踩坑报告：你说的是「${short}」${en ? ' / Pitfall Report' : ''}`);
  }
  if (en) {
    // 卡正文仍为中文；英文对照必须同时说明证据标签与任务验证的区别。
    L.push('');
    L.push('> **Read this in English**: the card library (110 cards) is originally written in Chinese, so card bodies below stay in Chinese. Structure — `✅ 已查证区` = **verified for this task** (empty: this engine does not execute verifiers); `❓ 未验证区` = **unverified candidates**, including cards labeled backed_by_context; `🚫 盲区` = **declared blind spots**; `验证器清单` = **verifier list** (proposed checks, not executed here). Source links and evidence labels are library metadata, not sources inspected during this scan or proof that a pitfall applies. Field labels: 任务=task, 领域判定=domain routing, 扫描范围=cards scanned, 症状信号=symptom, 规避动作=mitigation, 卡库置信度=library confidence, 为什么列给你=why this card is listed (word match only, not proof it applies).');
  }
  L.push('');
  // 票据只出现在末尾「这次怎么算出来的」那一块——一份报告只能有一个「- 运行票据：」行，
  // 因为验票工具靠它唯一定位（2026-11-30 实测：两行会让验票直接拒绝）。
  // 2026-11-30 第二轮：报告头只留「这次给你什么」一句话，其余全挪到末尾的技术附注。
  // 用户打开报告第一个问题永远是「我该干什么」，不是「你怎么算的」。
  // 实测：原来前五行元数据把第一屏全占了，「动手前必须完成的检查」要到第六屏才出现。
  // 「你给的信息够不够我判断」（2026-11-30 盲测补，两个盲测者都卡在这）
  // 盲测原话：「报告没拿到那条命令，所以它无法判断『删除』是真删数据还是删代码、
  //           那条连接是只读还是可写」——这是整份报告最大的信息缺失，两版都有。
  // 做法：自查任务描述里有没有三样关键信息，缺哪样就明说缺。
  // 边界：不因为缺信息就拒绝出报告（那样用户什么也拿不到）；而是把「我判断不了的边界」写清楚。
  {
    const t = String(r.task || '');
    const hasCmd = /\b(select|delete|drop|truncate|update|insert|alter|create|rm|mv|cp|curl|wget|kubectl|terraform|docker|git\s+push|npm\s+publish)\b/i.test(t)
      || /(SELECT|DELETE|DROP|TRUNCATE|UPDATE|INSERT|ALTER|CREATE)/.test(t);
    const hasEnv = /生产|线上|prod(uction)?|测试|本地|staging|预发|灰度/i.test(t);
    const hasTarget = /表|库|table|database|文件|目录|服务|配置|集群|实例|容器/i.test(t);
    const missing = [];
    if (!hasCmd) missing.push('**要跑的原始命令**（现在只有一句描述，我只能拿字面去猜，猜不准）');
    if (!hasTarget) missing.push('**动的是哪个对象**（哪张表 / 哪个库 / 哪些文件）');
    if (!hasEnv) missing.push('**在哪个环境**（生产 / 测试 / 本地）');
    if (missing.length) {
      // 2026-12-01 修三处：
      //  ① 硬编码「两件事」，实际列了几条不确定（实测列 1 条时写着「两件事」）
      //  ② 语气太生硬：用户刚点开第一条示例就被说「信息不够」，体验是劝退
      //  ③ 没给「就这么继续也行」的选项——用户可能就是不想贴命令
      L.push('');
      const n = missing.length;
      L.push(`> **还差 ${n} 样信息，补上能判断得更准**（不补也能往下看，只是结论会粗一些）：`);
      missing.forEach((m, i) => L.push(`> ${i + 1}. ${m}`));
      L.push('> 补的方式：把命令直接贴给我再扫一次，或者在下一次提问里带上。');
      L.push('');
    }
  }
  L.push(scanDepthLine(r));
  if (r.sourceErrors.length) {
    L.push(`- ⚠️ 卡库读取出问题：${r.sourceErrors.map(e => `${e.file}（${e.error}）`).join('；')} —— 这些文件没读出来，不算进下面的统计`);
    L.push('- 注意：这不等于"没有坑"，而是"有卡但没读出来"，没读到的卡这次完全没参与对照');
  }
  L.push('');

  // ① 阻断待办前置（2026-11-29 C-1）：放在 ✅ 区之前——报告最该先回答的是「动手前必须先做什么」。
  // 结构见 ACTION_SELFCHECK 上方的设计说明：可靠层（任务动作 → 固定自查问题）与
  // 卡图层（卡库按 triggers 归到同类动作的高损失卡）分开写，空缺层如实披露。
  L.push('## ⚠️ 动手前必须完成的检查');
  L.push('');
  const taskActions = detectIrreversibleHints(r.task);
  const actionKeys = taskActions.filter(h => ACTION_SELFCHECK[h.key]); // 只对已有自查问题的类出题
  // 卡图层扫全库（r.cardIndex）；老调用方（测试/旧版 CLI）没有 cardIndex 时退回 matched。
  const cardPool = r.cardIndex || matched.map(s => s.card);
  const sel = selectBlockingByClass(cardPool, actionKeys.map(h => h.key));

  if (actionKeys.length === 0) {
    // 可靠层也没有线索：不许编造检查项，只能把 L0 闸门交还调用方。
    // 否证条件（2026-11-29 补，SKILL.md L0 硬要求）：引擎在这里确实做了一个判断
    // （「没识别到不可逆动作」），所以必须给出「什么信号说明这判断错了」。
    // 写法要点：每条都能被用户用 5 分钟核对（翻一遍任务原文 / 看一条命令有没有写进去），
    // 不写「如果判断有误请重新评估」这种无法执行的套话。
    L.push('本次没有识别到「删除/迁移/发布/覆盖/外发/改配置/保留期/生产库/付款」这类不可逆动作（本次无疑似阻断项，**不代表安全**）。');
    L.push('');
    L.push(`> 这个判断**可以被推翻**——出现任一条，就说明上面这句「没识别到」是错的，按不可逆任务重新处理：`);
    L.push('> 1. 任务原文里有同义替换：把「清掉/抹掉/换掉/推上去/对外发一下/上到服务器」这类说法代替了清单里的词；');
    L.push('> 2. 这条任务只是更大动作的一环（如「先导出成 CSV」之后还要「导入覆盖旧表」），单看这一句看不出不可逆；');
    L.push('> 3. 你要跑的脚本/命令里含 `rm`、`--force`、`DROP`、`TRUNCATE`、`DELETE`、`kubectl delete`、`terraform apply` 等（任务描述没写，但实际会执行）；');
    L.push('> 4. 目标环境是生产/线上，而你上面写的是「本地/测试」——环境归属本身是需要核实的假设，不是可采信的前提。');
    L.push('');
    // 用户不知道「L0 闸门」是什么（2026-11-30）——直接问问题，不报流程编号
    L.push('> 以上都没出现，也只说明「这次没识别到不可逆面」，不等于任务没有不可逆面。请你自己再问两句：最坏会改坏什么、坏了之后就回不来的东西？这操作会重复多少次？');
  } else {
    L.push(`任务里出现了 ${actionKeys.length} 类不可逆动作。**下面每一项都还没查过**——查完打个勾再开工：`);
    L.push('');
    actionKeys.forEach((h, i) => {
      L.push(`${i + 1}. [ ] **${h.label}** — ${ACTION_SELFCHECK[h.key]}`);
    });
    L.push('');
    // 2026-11-30 盲测改版：原来这里有两句紧挨着的免责——
    //   ①「以上是通用水位线，不是针对你这个任务的风险判定」
    //   ②「这个判断也可以被推翻…这检查项对你多余，可跳过」
    // 两个盲测者都停在这一段，其中一个原话：
    //   「它给自己留了对称的退路，所以它无法替我做任何决定。」
    // 问题不是「该不该免责」，是**两句挨着写等于自我抵消**：
    // 前一句说「我判断了」，后一句说「你不必听」，读者读完不知道该做还是不该做。
    //
    // 现在只留一句「什么条件下这些不适用」——把它写成**可满足的条件**，不是可以跳过的退路。
    L.push(`> 上面这些是「${actionKeys.map(h => h.label).join('、')}」这类动作的通用水位线，不是对你这个任务的裁决。**如果你那条命令确认是只读的**（纯查询/查看，不写不删），这些不适用；确认不了就按上面的做。`);
  }

  // 卡图层：卡库按 triggers 归到同类动作的高损失卡。明确标「归类」而非「相关性判断」。
  if (actionKeys.length > 0) {
    L.push('');
    if (sel.cards.length) {
      const shown = sel.cards.slice(0, BLOCK_LIST_MAX);
      L.push(`**卡库里归到同一类动作的高损失卡**（${shown.length} 条${sel.cards.length > shown.length ? `，另有 ${sel.cards.length - shown.length} 条见 ❓ 区` : ''}）：`);
      L.push('');
      shown.forEach((s, i) => {
        const { S, O } = s.severity;
        const cls = cardActionClasses(s).filter(k => actionKeys.some(h => h.key === k));
        L.push(`${i + 1}. [${s.id}] ${s.title} — ${oneLiner(s)}`);
        L.push(`   - 归到「${cls.join('、')}」类。卡库里人工打的「出事多严重 ${S}/10、多容易发生 ${O}/10」——**这是编卡的人拍的，不是测出来的，也没有样本量**；归类不等于适用，你的任务会不会踩还看 ❓ 区的症状信号`);
      });
      if (sel.cards.length > shown.length) L.push(`\n> 只列前 ${BLOCK_LIST_MAX} 条：更长的清单用户当天做不完。完整清单见 ❓ 区。`);
    } else {
      L.push('**卡库在这一类动作上没有达到门槛的高损失卡**——不是「这类动作没坑」，而是「我们的卡库还没覆盖到这一档」（可能是卡库缺口，欢迎把这题记进卡库）。');
    }
    if (sel.missingClasses.length) {
      L.push('');
      // 2026-11-30 盲测抓到的歧义：上一行刚说「（1 条）」，这一行说「没有…的卡」——
      // 两句指的不是同一类，但挨着放读起来像自相矛盾。
      // 现在明说「哪一类缺、哪一类有」，不再让读者自己去对齐。
      const shownCards = sel.cards.length ? sel.cards : [];
      const shownClasses = [...new Set(shownCards.flatMap(c => cardActionClasses(c).filter(k => actionKeys.some(h => h.key === k))))];
      L.push(`> 注意：上面那 ${shownCards.length} 条属于「${shownClasses.join('、') || '无'}」，` +
        `而「${sel.missingClasses.join('、')}」这一类**库里一张够分量的卡都没有**（不是「没坑」，是「我们没写」）。` +
        `这一类只能靠上面第 ${actionKeys.findIndex(h => h.key === sel.missingClasses[0]) + 1} 条那条自查问题。`);
    }
    // 差一档的卡：如实告诉用户「有这么张卡，但按门槛它不够格」。
    // 这比只说「没卡」诚实——用户有权知道自己被门槛挡掉了什么，也有权不认同这个门槛。
    if (sel.nearMiss && sel.nearMiss.length) {
      L.push('');
      L.push('**差一档、按门槛没进清单的卡**（供你判断，不作为前置项）：');
      L.push('');
      sel.nearMiss.forEach(c => {
        L.push(`- [${c.id}] ${c.title} — 卡库人工分：严重 ${c.severity.S}/10、可能 ${c.severity.O}/10（门槛是严重 ≥8，或严重 ≥6 且可能 ≥7；分数是编卡人拍的，不是测的）；你觉得它沾边就自己去 ❓ 区看`);
      });
    }
  }
  L.push('');

  // ✅ 区只留给当前任务的实际核验；此扫描接口不执行或接收验证结果。
  // ✅ 区改版（2026-11-23）：原来固定写「已查证区（0 项）」，用户读完只知道"引擎没验过"，
  // 看不出工具到底干了什么，容易觉得"这技能不好用"。
  // 现在改为陈述本次扫描确实完成的工作（可核对的事实），并紧跟边界：
  // 确认的是"筛选过程"，不是"你的任务安全"。两条不能混——11-16 复盘的核心教训。
  L.push('## ✅ 这次扫描确认了什么');
  L.push('');
  const scannedDomains = Object.keys(r.coverage).length;
  // 2026-11-30：「逐条对照率 100%」会被读成「100% 准确」，实际只是「每张都拿去比了一遍」。
  // explain-the-number：说出这个数字到底在测什么。
  L.push(`- 把 **${r.cardsLoaded} 张**坑卡逐张拿去比了一遍，覆盖 ${scannedDomains} 个领域。`);
  L.push('  这个「全部比过」只说明流程完整，**不说明准确率**——比了多少张和判对多少张是两件事（见「这次看不到什么」那一节）');
  L.push(`- 从库里筛出 **${matched.length} 条**与本次任务相关的候选${matched.length === 0 ? '（本次没有匹配到）' : ''}`);
  if (matched.length > 0) {
    const listed = matched.slice(0, 5).map(s => s.card.id).join('、');
    L.push(`  主要命中：${listed}${matched.length > 5 ? ` 等 ${matched.length} 条` : ''}`);
  }
  L.push(`- 领域判定：${r.domain ? (DOMAINS[r.domain] || r.domain) : '未能判定'}（把握：${r.domainConfidence}）`);
  // 2026-11-30：删掉这里的第二行票据（报告头已经有一行）。
  // 两行 `- 运行票据：` 会让验票器无法判断哪一行是真的——验票器要求唯一。
  // 票据是「这次确实执行」的凭据，一份报告只该有一个。
  L.push('');
  L.push('> ⚠️ 以上确认的是**"这次扫描做了什么"**（扫了多少、筛出哪些、跑了没有），**不是"你的任务安全"**。');
  L.push('> 卡库里的出处和标签，也不代表这次任务已经查过。你的任务有没有坑，看下面 ❓ 区。');
  L.push('');

  // ❓ 区（2026-11-30 改版）：默认只展开相关性最高的 5 条，其余压成一行。
  // 依据：实测 13 张卡占 17,108 字节，是报告变长的主因；卡库里第五条之后的
  // 全是「碰巧含同一个词」的弱相关。研究（AgentIF）说信息越长越难遵循。
  // 关键：**折叠不等于丢弃**——折叠行列出卡号和标题，`--full` 可全看，且明说不代表不重要。
  L.push(`## ❓ 需要你去查的（${matched.length} 项）`);
  L.push('');
  if (matched.length === 0) {
    L.push('（本次没有候选——任务描述里没有和任何卡对得上的词。但这不等于任务没有风险：可能是卡库没覆盖，也可能是说法不同没匹配上。）');
  } else {
    if (r.tier !== 'quick') {
      L.push('下面这些是**你或调用方要执行**的检查。做了就记下原始结果，没做就保持 ❓——别凭这份报告直接放行。');
      L.push('');
    }
    // 排序（2026-11-29 补）：动作类命中 > 触发词命中 > 纯词面重合。
    // 原来纯按 score 排，实测「把线上数据删掉」的前三条是 CODE-036/SCI-001/CODE-044——
    // 它们只是碰巧含「数据」二字，和删数据毫无关系；真正该先看的 CODE-026 排第四。
    // 排序错了等于没解释「为什么列给你」：用户先看到的都是弱相关的。
    // 相关性分级（2026-11-30 第二轮，只展开「真的相关」的）：
    //   2 = 动作类命中（任务里出现了这类动作，卡讲的正是这个动作）
    //   1 = 触发词命中（任务里有这张卡人工筛过的具体短语）
    //   0 = 纯词面重合（只是碰巧有同一个词）
    //
    // 实测数据（4 个任务）：每 5 张展开的卡里只有 1–2 张是真相关。
    // 「把线上数据删掉」展开 5 张，4 张只是因为都含「数据」二字；
    // 「把用户表迁移到新库」展开 5 张，4 张只因为都含「用户」二字。
    // 用户读这些等于白读——而报告的主体篇幅就在这里。
    //
    // 新规则：只展开 strength ≥ 1 的卡（封顶 5 条），**纯词面重合的全部折叠**。
    // 折叠不等于丢弃：卡号写进折叠行，`--full` 能全看，且明说「不是判定它们不重要」。
    const keys = actionKeys.map(h => h.key);
    const strength = s => {
      const byAction = cardActionClasses(s.card).some(k => keys.includes(k)) ? 2 : 0;
      const byTrigger = (s.m.triggerHits || []).length > 0 ? 1 : 0;
      return byAction + byTrigger;
    };
    const ordered = [...matched].sort((a, b) => strength(b) - strength(a) || b.m.score - a.m.score);
    // 真相关的才有资格展开；纯词面重合直接进折叠行
    const relevant = ordered.filter(s => strength(s) >= 1);
    const weakOnly = ordered.filter(s => strength(s) < 1);
    const shown = r.full === true ? ordered : relevant.slice(0, INLINE_CARD_MAX);
    const rest = r.full === true ? [] : [...relevant.slice(INLINE_CARD_MAX), ...weakOnly];
    for (const s of shown) L.push(cardEntry(s, actionKeys, { detail: r.full === true }), '');
    if (rest.length) {
      L.push(foldedLine(rest), '');
      L.push('> 折叠的是相关性最低的那些，**不是判定它们不重要**——只是全展开后没人读得完。');
      L.push('');
    }
  }
  if (r.tier === 'quick') {
    // 快扫档的边界（2026-11-30 说人话）：不提「档位」，只说你得到了什么、怎么补。
    L.push(`- 这次没给检查办法：上面 ${matched.length} 项都只是列出来，一项都没验。要具体怎么查，加 \`--tier deep\` 再跑一次。`);
  }
  L.push('');

  // ③ 迁移/切换类提醒（2026-11-30 从「中间地带警报」压成一句话）。
  // 用户裁决：这条有用，所以留；但它原来的理由是书（塔勒布杠铃策略），不是事故——
  // 「杠铃两端」「金丝雀 + 回滚预留」「九成资源一成一成」这些说法是读书心得，不是可执行指令。
  // 压成一句能照做的话：先小范围试，再放量。
  const midzone = (r.tierHints && r.tierHints.midzone) || [];
  if (midzone.length) {
    L.push(`> **${midzone.map(h => h.label).join('、')}这类活：先小范围试，再放量。**别一次全换完——出问题时你要能退回上一版。`);
    L.push('');
  }

  // ④⑤ 假设倾倒 / 预验尸：2026-11-30 按「说不清理由的规则就该删」删除。
  // 理由（用户裁决：假设倾倒=记不清；且证据库零依据）：
  //   · 这两节从来是空的——引擎不会生成假设，也不会编失败路径；
  //   · 空节占约 550B，用户读完什么也没得到，还得自己填作业；
  //   · Vance 2018（MISQ）：重复暴露 3 周依从 87%→55%。空节第 3 次出现就没人看了。
  // 原来写在这里的「引擎自己的前提」（领域把握、卡库覆盖、未建卡领域）并未丢失：
  //   领域判定在报告头、卡库覆盖在扫描范围行、未建卡领域在盲区声明——三处都还在。

  // 🚫 看不到的部分（2026-11-30：「盲区声明」是内部说法，改成用户能懂的问句式标题）
  L.push('## 🚫 这次看不到什么');
  L.push('');
  if (r.unbuiltDomains.length) {
    L.push(`- 未建卡领域：${r.unbuiltDomains.map(d => DOMAINS[d]).join('、')} —— 这些领域当前无坑卡可对照，本次扫描对其零覆盖（不是“没有坑”，是“没有卡”）`);
  } else {
    L.push('- 未建卡领域：无（全部领域已有坑卡）');
  }
  L.push('- 未知的未知：坑卡是对已知坑的采样——**没被记录过的坑，任何清单都抓不到**（这是这类工具的根本限制）');
  L.push(`- 信源边界：本次仅对照本地坑卡库（${r.cardsLoaded} 张），未检索任何外部实时信源；原始来源和补充出处均未在本次核读，类型、相关性和时效须另核`);
  if (r.crossDomainWeakCount > 0) {
    L.push(`- 跨域弱信号：另有 ${r.crossDomainWeakCount} 张非指定领域坑卡有低分重合，低于跨域门槛未列入（宁漏报不错报）`);
  }
  if (r.domainConfidence === '低' || r.domainConfidence === '无法判定') {
    L.push(`- 领域没把握（${r.domainConfidence === '低' ? '低' : '判不出来'}）：建议指定领域后重扫一次，免得拿错领域的卡来对照`);
  }
  L.push('');

  // 验证器清单（标准/深审档）：只列待执行动作，不伪造完成状态。
  if (tierInfo.verify) {
    L.push('## 具体怎么查（下面这些我都没跑，需要你或你的 AI 去执行）');
    L.push('');
    if (matched.length === 0) {
      L.push('（没有命中坑卡，所以没有要查的东西）');
    } else {
      matched.forEach((s, i) => {
        L.push(`${i + 1}. [${s.card.id}] ${s.card.verifier}${s.card.pass_k_relevant ? '（需复跑 ≥3 次看一致性）' : ''}`);
      });
      L.push('');
      L.push('注意：以上是卡库提供的检查办法，不保证已验证其有效性。调用方须在授权与资源边界内执行，记录结果后再判断本任务成立、范围内未观察到或未判定；本接口不会自动把结果回填为 ✅。');
    }
    L.push('');
  }

  // 深审档：FMEA RPN + Tiger 三分类 + 对抗追问
  if (r.tier === 'deep') {
    L.push('## 🔬 深审附加：先查哪条的排序（只是排序建议，不是风险评分）');
    L.push('');
    const rows = matched
      .map(s => ({ id: s.card.id, title: s.card.title, rpn: s.card.severity.S * s.card.severity.O * s.card.severity.D, s: s.card.severity }))
      .sort((a, b) => b.rpn - a.rpn);
    if (rows.length === 0) {
      L.push('（这次没有匹配到坑卡）');
    } else {
      L.push('下面是"先查哪条"的建议顺序，按卡库里记的三个维度算出来：出事有多严重、发生可能性、发现难度。它不代表你的任务已经核实过什么，也不是放行或阻断的结论。');
      L.push('| 坑卡 | 严重度 | 可能性 | 难发现 | 排序分 | 建议（待核） |');
      L.push('|---|---|---|---|---|---|');
      for (const row of rows) {
        const tiger = row.rpn >= 60 ? '🐯 建议先查' : row.rpn >= 20 ? '🐘 值得看一眼' : '可能用不上（没核过，别据此忽略）';
        L.push(`| ${row.id} ${row.title} | ${row.s.S} | ${row.s.O} | ${row.s.D} | ${row.rpn} | ${tiger} |`);
      }
      L.push('');
      L.push('再追问一句：');
      for (const s of matched.slice(0, 3)) {
        L.push(`- 如果「${s.card.title}」真的发生了，当前方案里哪一层防御会失效？这一层预设过自己的失效模式吗？`);
      }
    }
    L.push('');
  }

  L.push('---');
  L.push('');
  L.push('## 这次怎么算出来的（技术细节，不看也不影响你做事）');
  L.push('');
  // 任务行带显式边界标记（验票用）。放在末尾而不是头部：
  // 用户不需要在开头读这串记号；验票工具在全文里找它，位置无关。
  L.push(`- 任务：⟦TASK⟧${r.task}⟦/TASK⟧`);
  L.push(`- 领域判定：${r.domain ? (DOMAINS[r.domain] || r.domain) : '没判出来'}（把握：${r.domainConfidence}${r.domainBasis ? '；' + r.domainBasis : ''}）`);
  // 说出这个数字是什么（pstack explain-the-number）：110 是什么、波动在哪、限制是什么
  L.push(`- 扫了多少：本地卡库 ${r.cardsLoaded} 张，全部过了一遍（${coverageLine(r.coverage)}）。` +
    `这个数只跟你装的是哪个版本的卡库有关，和任务难度无关；**它证明「扫过」，不证明「扫到了」**`);
  L.push('- 扫描方式：拿你这句话去卡库里找字面对得上的条目（只看字面，不做语义推理，也不跑任何检查）');
  if (r.showTicket === true) {
    if (!r.ticket) L.push(`- 运行票据：**未签发**（${r.ledgerStatus === 'failed' ? '账本写入失败' : '账本关闭或无可核对记录'}，本次无账本凭据可核；不等于引擎未运行）`);
    else L.push(`- 运行票据：\`${r.ticket}\`（${r.ts ? r.ts.slice(0, 19).replace('T', ' ') + ' UTC' : ''}｜本机运行记录，已同步记入账本；不是防伪签名，不证明验证器已执行；引用时须原样抄写）`);
  }
  const fbx = feedbackHint(r);
  if (fbx) L.push(fbx);
  L.push('');
  L.push('披露状态：上面该说的都写了，但"格式写全"不等于"事实查过、检查跑过、事情能放行"。事后发现漏了坑，请回来补卡（错题本长期开放）。');
  L.push('踩坑专家方法论 v0.3 ｜ pitfall-expert-engine');
  return L.join('\n');
}

/**
 * 反馈包（--feedback，M1 最小化采集）：默认不含任务原文，附原文须显式 --with-task。
 * 卡库置信度与本任务状态分列；反馈包同样不能用卡的证据标签冒充实测结果。
 */
function buildFeedback(r, opts = {}) {
  const pkg = require('../package.json');
  const L = [];
  L.push('## pitfall-expert 反馈包（--feedback 生成，分享前须审查）');
  L.push('');
  L.push(`- 引擎版本：pitfall-expert-engine ${pkg.version}`);
  const libVersions = Object.entries(r.cardVersions || {})
    .map(([f, v]) => `${f.replace(/\.ya?ml$/, '')} ${v}`).join(' · ');
  L.push(`- 卡库版本：${libVersions || '未知'}（共 ${r.cardsLoaded} 张）`);
  L.push(`- 档位：${r.tier}${r.tier === 'standard' ? '（旧兼容入口）' : ''}；域判定：${r.domain || '未能判定'}（${r.domainConfidence}）`);
  L.push(`- 读卡库出错：${r.sourceErrors.length ? r.sourceErrors.map(e => `${e.file}：${e.error}`).join('；') : '无'}`);
  L.push('- 说明：下面这些只是"任务描述里出现了相关词"，没做任何检查；卡库怎么标的不等于这次任务查过了。');
  L.push('');
  if (r.matched.length) {
    L.push('| 命中卡 | 分 | 命中依据 | 卡库把握程度 | 本任务状态 |');
    L.push('|---|---|---|---|---|');
    for (const s of r.matched) {
      const basis = [
        s.m.triggerHits.length ? `触发词：${s.m.triggerHits.join('、')}` : '',
        s.m.matchedFields.length ? `字段：${s.m.matchedFields.join('/')}` : ''
      ].filter(Boolean).join('；') || '领域默认';
      L.push(`| ${s.card.id} | ${s.m.score} | ${basis} | ${CONFIDENCE_LABEL[s.card.confidence] || s.card.confidence} | ❓ 未验证 |`);
    }
  } else {
    L.push('命中卡：无（matched=0）——若实际踩了坑，这是漏报样本，请选「漏报」模板提交');
  }
  L.push('');
  L.push(opts.withTask
    ? `- 任务原文：${r.task}`
    : '- 任务原文：未包含（不保证匿名；如需附原文请加 --with-task，分享前自查敏感信息）');
  return L.join('\n');
}

module.exports = { buildReport, buildFeedback, cardActionClasses, selectBlockingByClass, isBlocking };
