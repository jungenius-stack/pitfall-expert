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
  '资金': '先核对收款方、金额和退款条件，确认付错了能追回多少。',
  '删除': '先在隔离环境试恢复备份，确认数据能找回来。再用只预览的方式核对要删的范围，避免连备份一起删掉。',
  'force': '先把即将覆盖的版本另存一份，核对副本能打开，免得覆盖后找不回来。',
  '发布': '出问题后能否退回上一版还没查。先在测试环境演练一次，确认服务能恢复。涉及备份时，也要试一次恢复。',
  '外发': '先核对收件人、附件和链接权限，发错了可能收不回来。公开仓库前，也要检查当前文件和 Git 历史里有没有私有数据。',
  '合并': '先核对目标分支、将合入的提交和必需检查是否通过，再确认如何撤回合并。',
  '重装': '先确认哪些配置和本地改动会被覆盖，检查备份是否能恢复，再试装到临时目录。',
  '配置': '先核对哪些服务会读这条配置，再在测试环境确认改回旧值后是否要重启。',
  '保留期': '先预览策略会删哪些数据，核对首次清理时间和通知接收人，并试恢复备份。',
  '迁移': '先试迁一小批，对比新旧数据的条数和关键字段。再试恢复备份，确认中途失败时能找回旧数据和新写入的数据。',
  '生产': '从部署面板或连接配置核对服务名、集群和账号，避免把测试操作落到生产。'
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

function feedbackHint(r) {
  if (!r.ticket) return null; // 无票据就没法回填，不提示（否则用户做了也记不上）
  const lines = [];
  lines.push(`- 想记一下报告有没有帮上忙？用 \`pitfall-expert --feedback-ok ${r.ticket}\` 或 \`pitfall-expert --feedback-no ${r.ticket}\`。反馈只留在本机。`);
  // 2026-12-20 第二步：报告主动给「后来救到你没」的入口——结果账不能只靠用户自己想起。
  lines.push(`- 如果你根据报告拦住了问题，可以填报 \`--outcome ${r.ticket} saved --cmd "<命令>" --expect "<预期输出>" --output "<实际输出>" --exit <实际退出码>\`。误报填 false-alarm，发现把没查的说成查过填 false-verified（同样需要四项证据）。用 \`--verify-outcome ${r.ticket}\` 核对已保存的记录。`);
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
    return `描述和这张卡都提到了「${cls.join('、')}」这类动作`;
  }
  if (trig.length) {
    return `你的任务里有「${trig.join('」「')}」，这张卡的触发词里也有`;
  }
  const toks = s.m.sampleTokens || [];
  if (toks.length) {
    return `描述里有「${toks.slice(0, 3).join('」「')}」这几个字，卡片里也出现了`;
  }
  return '这张卡属于同一领域，任务描述里没有直接相符的细节';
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
  lines.push(`- 留意这种情况：${c.symptom}`);
  lines.push(`- 可以先做：${c.fix}`);
  lines.push(`- 为什么列给你：${whyMatched(s, actionKeys)}。是否适用还要核对。`);
  // 三合一免责 + 一句「查了没有」：前者说出处靠不靠得住，后者说这次动没动手。
  // 2026-11-30 精简时曾把「这次查了没有」并进出处行，被测试抓住——
  // 这是报告最关键的一句（这卡到底查没查），不能藏在从句里，必须独立成句。
  const level = LEVEL_LABEL[c.evidence.level] || c.evidence.level;
  const src = opts.detail ? c.evidence.source : String(c.evidence.source).slice(0, 60) + (String(c.evidence.source).length > 60 ? '…' : '');
  lines.push(`- 卡库出处：${src}（${level}，本次未核读）`);
  if (opts.detail && c.endorsement) {
    // 历史背书混有未核归因与“亲读”自称；只展示可追溯链接，不将旧叙述当本次查证。
    const urls = [...new Set(String(c.endorsement).match(/https?:\/\/[^\s<>"\u3000-\u303f\u4e00-\u9fff—]+/g) || [])];
    lines.push(`- 补充出处线索（本次未核读，相关性待核）：${urls.length ? urls.join('；') : '这条补充记录未提取到可追溯网址'}`);
  }
  const rv = runnableFor(c.id);
  if (rv && rv.cmd) {
    lines.push(`- 可用这条只读命令检查：\`${rv.cmd}\`。 ${rv.note}`);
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
  const actions = r.tierHints?.irreversible || detectIrreversibleHints(r.task);
  const checks = actions.filter(h => ACTION_SELFCHECK[h.key]);
  const compact = r.tier === 'quick' && !r.full;
  const keys = checks.map(h => h.key);
  const matched = r.matched;
  const task = String(r.task || '').replace(/\s+/g, ' ').trim();
  const pushingRepo = keys.includes('外发') && /仓库|github|gitlab|\b(?:repository|repo)\b|^git\s+push\b/i.test(task);
  const noteTools = /笔记工具|笔记软件/.test(task) && /比较|选/.test(task) && checks.length === 0;
  const L = [];
  if (checks.length) {
    const first = checks[0];
    const action = first.key === '发布' ? (/部署|上线/.test(task) ? '上线' : '发版') : `涉及${first.label}的操作`;
    const next = first.key === '外发' && pushingRepo
      ? '先核对要推送的分支，以及当前文件和提交历史里的私有内容。'
      : ACTION_SELFCHECK[first.key];
    L.push(`**先暂停${action}。** ${next}`);
  } else if (r.sourceErrors.length) {
    L.push('**这次没能扫完卡库。** 检查卡库路径或文件格式，修好后再扫一次。');
  } else if (noteTools) {
    L.push('**可以先用同一份旧周报试写。** 如果周报要多人共编，试一下共享和编辑权限。再导出一份，确认换工具后还能打开。');
  } else {
    L.push(matched.length
      ? '**可以先核对线索。** 看看它和你准备做的事是否相符，再决定要不要专门检查。'
      : '**描述里暂时没找到需要先停下的线索。** 如果后续会写生产、删数据或公开内容，把实际动作补上再查。');
  }
  if (r.sourceErrors.length) {
    L.push(`这次只读到 ${r.cardsLoaded} 张卡。卡库读取出问题时，先核对路径和文件格式。我还没检查你的环境。`);
  } else {
    L.push('我只按你的描述对照了本地卡库。我还没检查你的环境。');
  }
  if (checks.length) {
    for (const h of checks.slice(1, 3)) L.push(`- ${ACTION_SELFCHECK[h.key]}`);
    if (pushingRepo) {
      L.push('- 先在目标仓库跑 `git status --short --untracked-files=all`，核对待提交和未跟踪文件。再跑 `git log --name-only --format= HEAD`，若推送的是其他分支，用目标分支替换 HEAD。看到私有素材时，先暂停推送。这两条检查只列文件路径。');
    }
    if (keys.includes('删除') && /sqlite|会话库|会话记录/i.test(task)) {
      L.push('- 先用 `sqlite3 -readonly` 打开目标库，查时间列的最小值和最大值、子表的 `PRAGMA foreign_key_list`。用拟执行的同一个 WHERE 跑 `SELECT count(*)` 预览。时间单位对不上、计数异常或级联未核实时，先暂停。');
    }
    if (keys.includes('发布') && /提交/.test(task)) L.push('- 提交前先跑 `git status --short`，逐项核对哪些文件会进新版。');
    if (checks.length > 3) L.push(`- 还有 ${checks.length - 3} 类动作待查，见后面的检查清单。`);
    const hasCommand = /\bnpm\s+publish\b|\b(?:kubectl|terraform|docker|git\s+(?:push|merge)|rm|drop|truncate|delete\s+from|update\s+\w+)\s+\S/i.test(task);
    if (keys.includes('发布') || keys.includes('生产') || keys.includes('删除') || keys.includes('迁移') || keys.includes('配置')) {
      if (!hasCommand) L.push('- 请贴出准备执行的命令或流水线名称（隐去凭据），才能核对它实际会改哪里。');
      else if (!/生产|线上|\bprod(?:uction)?\b|测试|本地|staging|预发/i.test(task)) L.push('- 请补充目标环境，先核对命令连的是本地、测试还是生产。');
    }
  }
  if (r.sourceErrors.length) {
    L.push(`卡库读取出问题，以下文件未参与扫描：${r.sourceErrors.map(e => `${e.file}（${e.error}）`).join('；')}`);
  }
  const strength = s => (cardActionClasses(s.card).some(k => keys.includes(k)) ? 2 : 0)
    + ((s.m.triggerHits || []).length ? 1 : 0);
  const ordered = [...matched].sort((a, b) => strength(b) - strength(a) || b.m.score - a.m.score);
  const relevant = ordered.filter(s => strength(s) > 0);
  if (compact) {
    if (!noteTools) for (const { card } of relevant.slice(0, 2)) {
      L.push(`- 待查 · ${card.title}。${String(card.fix).replace(/\s+/g, ' ')}`);
    }
    if (relevant.length) {
      const details = r.source === 'cli'
        ? '命令行加 `--full` 看出处和匹配细节，加 `--tier deep --full` 看完整检查建议。'
        : '想知道怎么查，可以再扫一次，指定深审。';
      L.push(`按描述找到了 ${relevant.length} 条可能相关的线索。${details}`);
    }
  } else {
    if (r.tier !== 'quick') L.push('', r.tier === 'deep' ? '深审报告' : '检查清单（旧兼容入口）');
    L.push('', `## 待查线索（${matched.length} 条候选）`);
    if (checks.length > 3) for (const h of checks.slice(3)) L.push(`- ${h.label}。${ACTION_SELFCHECK[h.key]}`);
    const shown = r.full ? ordered : relevant.slice(0, INLINE_CARD_MAX);
    for (const s of shown) L.push('', cardEntry(s, checks, { detail: r.full === true }));
    const shownIds = new Set(shown.map(s => s.card.id));
    const rest = ordered.filter(s => !shownIds.has(s.card.id));
    if (rest.length) L.push('', foldedLine(rest));
    if (checks.length) {
      const pool = r.cardIndex || matched.map(s => s.card);
      const related = selectBlockingByClass(pool, keys);
      if (related.cards.length || related.nearMiss.length || related.missingClasses.length) {
        L.push('', '### 同类操作的参考卡（待核对）');
        for (const card of related.cards.slice(0, BLOCK_LIST_MAX)) L.push(`- [${card.id}] ${card.title}。${card.verifier}`);
        if (related.cards.length > BLOCK_LIST_MAX) L.push(`- 只列前 ${BLOCK_LIST_MAX} 条。`);
        if (related.missingClasses.length) L.push(`- 卡库缺少以下动作的高损失参考卡：${related.missingClasses.join('、')}。`);
        for (const card of related.nearMiss) L.push(`- 补充参考 [${card.id}] ${card.title}。`);
      }
    }
    const verifierCards = r.tier === 'standard' ? ordered : shown;
    if (TIERS[r.tier].verify && verifierCards.length) {
      L.push('', '## 具体怎么查（还没跑）');
      for (const { card } of verifierCards) L.push(`- [${card.id}] ${card.verifier}${card.pass_k_relevant ? '（至少跑 3 次看结果是否一致）' : ''}`);
    }
    if (r.full && r.tier === 'deep' && matched.length) {
      const rows = matched.map(({ card }) => ({ card, score: card.severity.S * card.severity.O * card.severity.D }));
      rows.sort((a, b) => b.score - a.score);
      L.push('', '### 卡库排序（用于排检查顺序）');
      for (const { card, score } of rows) L.push(`- [${card.id}] ${score}（严重度 ${card.severity.S} × 可能性 ${card.severity.O} × 发现难度 ${card.severity.D}）`);
    }
    if (checks.length && r.tierHints?.midzone?.length) L.push('', '先小范围试，再放量。开始前确认出问题时怎么退回。');
    L.push('', '## 扫描记录');
    if (r.unbuiltDomains.length) L.push(`- 卡库未覆盖：${r.unbuiltDomains.map(d => DOMAINS[d]).join('、')}。`);
    const feedback = feedbackHint(r);
    if (feedback) L.push(feedback);
  }
  if (r.lang === 'en') L.push('Read this in English: this scan lists possible risks. It runs no checks. Card details stay in Chinese.');
  L.push(`- 扫描范围：${r.cardsLoaded} 张本地卡（${coverageLine(r.coverage)}）。`);
  L.push(`- 任务：⟦TASK⟧${r.task}⟦/TASK⟧`);
  if (r.ticket || r.showTicket === true || r.ledgerStatus === 'failed') {
    if (!r.ticket) L.push(`- 运行票据：**未签发**（${r.ledgerStatus === 'failed' ? '账本写入失败' : '账本关闭或无可核对记录'}）`);
    else L.push(`- 运行票据：\`${r.ticket}\`（${r.ts ? r.ts.slice(0, 19).replace('T', ' ') + ' UTC' : ''}｜本机扫描记录）`);
  }
  return L.join('\n');
}

/**
 * 反馈包（--feedback，M1 最小化采集）：默认不含任务原文，附原文须显式 --with-task。
 * 卡库置信度与本任务状态分列；反馈包同样不能用卡的证据标签冒充实测结果。
 */
function buildFeedback(r, opts = {}) {
  const pkg = require('../package.json');
  const L = [];
  L.push('## 扫描反馈草稿');
  L.push('');
  L.push(`- 引擎版本：pitfall-expert-engine ${pkg.version}`);
  const libVersions = Object.entries(r.cardVersions || {})
    .map(([f, v]) => `${f.replace(/\.ya?ml$/, '')} ${v}`).join(' · ');
  L.push(`- 卡库版本：${libVersions || '未知'}（共 ${r.cardsLoaded} 张）`);
  L.push(`- 档位：${r.tier}${r.tier === 'standard' ? '（旧兼容入口）' : ''}；域判定：${r.domain || '未能判定'}（${r.domainConfidence}）`);
  L.push(`- 读卡库出错：${r.sourceErrors.length ? r.sourceErrors.map(e => `${e.file}：${e.error}`).join('；') : '无'}`);
  L.push('- 分享前检查这些内容。下面是按描述筛出的候选，这次没有检查你的环境。');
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
    L.push('这次没匹配到卡片。如果实际遇到了问题，可以在漏报反馈里写下发生了什么。');
  }
  L.push('');
  L.push(opts.withTask
    ? `- 任务原文：${r.task}`
    : '- 任务原文：未包含（不保证匿名；如需附原文请加 --with-task，分享前自查敏感信息）');
  return L.join('\n');
}

module.exports = { buildReport, buildFeedback, cardActionClasses, selectBlockingByClass, isBlocking };
