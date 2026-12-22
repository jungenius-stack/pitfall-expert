'use strict';
/**
 * pitfall-expert scanner — 踩坑扫描引擎核心逻辑
 * 依据 docs/踩坑专家方法论_v0.3.md：
 *   - 第三层 3.0 验证器优先：产出物含可执行验证器清单
 *   - 第六层 6.1 防线2 三区契约：✅已查证 / ❓未验证 / 🚫盲区（含未覆盖范围）
 *   - 第八层 DoD：覆盖率 100%（逐条对照）、扫描范围显式声明
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');
const crypto = require('crypto');
const { isReleasePreview, commandPreflight } = require('./gate-core.cjs');

const DEFAULT_CARDS_DIR = path.resolve(__dirname, '../../cards');

const REQUIRED_FIELDS = [
  'id', 'domain', 'title', 'description', 'symptom', 'severity',
  'evidence', 'fix', 'verifier', 'confidence', 'pass_k_relevant', 'triggers'
];
const EVIDENCE_LEVELS = new Set(['empirical', 'case', 'consensus', 'opinion']);
const CONFIDENCE_LEVELS = new Set(['backed_by_context', 'needs_verification', 'assumption']);

/** 全领域登记表（领域能力分级表）：已建卡 + 未建卡领域都在这里登记，未建卡 = 盲区必须显式声明 */
const DOMAINS = {
  code: '代码',
  math: '数学',
  science: '科学/ML',
  'research-decision': '调研/决策',
  'agent-security': 'Agent 安全',
  decision: '决策/战略',
  meta: '元任务'
};

// 2026-12-20 域收缩（7 域 → 5 域）：strategy / creative 两个 5 张卡薄域整域退役归档
// （cards-archive/strategy、cards-archive/creative）。旧 --domain strategy|creative 仍认，
// 映射到合并后的邻域，避免老脚本报「未知领域」。
const LEGACY_DOMAIN_ALIASES = { strategy: 'research-decision', creative: 'science' };

// 两档运行时 + 旧入口兼容映射（2026-12-20，第1期 P1-D）：
//   · 运行时实际只走两档：quick（默认快速过一遍）与 deep（深审）。
//   · standard 键与旧 --tier standard 入口保留，标为旧兼容入口（compat: true），
//     行为保持旧标准档不变，避免旧脚本/旧报告字段突然失效。
//   · 无参数或非法值默认走 quick（见 DEFAULT_TIER）。
const DEFAULT_TIER = 'quick';
const TIERS = {
  quick: { label: '⚡ 快扫', verify: false },
  standard: { label: '🛡️ 标准（旧兼容入口）', verify: true, compat: true },
  deep: { label: '🔬 深审', verify: true }
};

// ---------- 坑卡加载与校验 ----------

function loadCards(cardsDir) {
  const dir = cardsDir || DEFAULT_CARDS_DIR;
  const cards = [];
  const errors = [];
  const versions = {};
  let files = [];
  try {
    files = fs.readdirSync(dir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml')).sort();
    if (files.length === 0) errors.push({ file: '(directory)', error: `坑卡目录无 yaml 文件：${dir}` });
  } catch (e) {
    return { cards, errors: [{ file: '(directory)', error: `无法读取坑卡目录 ${dir}：${e.message}` }], files };
  }
  for (const f of files) {
    try {
      const doc = yaml.load(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (!doc || !Array.isArray(doc.cards)) throw new Error('文档缺少 cards 数组');
      if (doc.version !== undefined) versions[f] = String(doc.version); // 供 --feedback 反馈包标注卡库版本
      const fileDomain = doc.domain; // 文件级 domain 下发给缺省卡
      for (const c of doc.cards) {
        if (!c.domain && fileDomain) c.domain = fileDomain;
        const missing = REQUIRED_FIELDS.filter(k => c[k] === undefined || c[k] === null);
        if (missing.length) throw new Error(`${c.id || '(无id)'} 缺字段: ${missing.join(', ')}`);
        if (!EVIDENCE_LEVELS.has(c.evidence.level)) throw new Error(`${c.id} evidence.level 非法: ${c.evidence.level}`);
        if (!CONFIDENCE_LEVELS.has(c.confidence)) throw new Error(`${c.id} confidence 非法: ${c.confidence}`);
        if (!c.severity || !['S', 'O', 'D'].every(k => typeof c.severity[k] === 'number')) {
          throw new Error(`${c.id} severity 须含数字 S/O/D`);
        }
        if (!Array.isArray(c.triggers) || c.triggers.length < 1) throw new Error(`${c.id} triggers 须为非空数组`);
        // 拦截规则（v0.7.8+）：可选项，但一旦存在必须结构合法——坏规则进卡库 = 门禁行为不可预期
        if (c.intercept !== undefined) {
          if (!Array.isArray(c.intercept) || c.intercept.length < 1) throw new Error(`${c.id} intercept 须为非空数组`);
          for (const g of c.intercept) {
            if (!g || typeof g !== 'object') throw new Error(`${c.id} intercept 组须为对象`);
            if (!['hard', 'soft'].includes(g.tier)) throw new Error(`${c.id} intercept.tier 须为 hard|soft`);
            if (!Array.isArray(g.patterns) || g.patterns.length < 1 || !g.patterns.every(p => typeof p === 'string' && p.length > 0)) {
              throw new Error(`${c.id} intercept.patterns 须为非空字符串数组（JS 正则）`);
            }
            if (g.tools !== undefined && (!Array.isArray(g.tools) || !g.tools.every(t => typeof t === 'string'))) {
              throw new Error(`${c.id} intercept.tools 须为字符串数组（Bash|Write）`);
            }
          }
        }
        cards.push(Object.assign({}, c, { _file: f }));
      }
    } catch (e) {
      // 元坑⑧ 信源失效：加载失败必须显式披露，绝不静默跳过
      errors.push({ file: f, error: e.message });
    }
  }
  return { cards, errors, files, versions };
}

// ---------- 分词与匹配 ----------

function tokenize(text) {
  const tokens = new Set();
  if (!text) return tokens;
  const lower = String(text).toLowerCase();
  const ascii = lower.match(/[a-z0-9][a-z0-9_.^+-]*/g) || [];
  for (const w of ascii) if (w.length >= 2) tokens.add(w);
  const cjkRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2));
  }
  return tokens;
}

/**
 * 单词触发词的词形变体（v0.7.0；v0.7.1 补对称方向）：只兜子串匹配覆盖不了的单复数——
 * 复数触发词 vs 单数文本（tests→test），以及辅音+y 结尾单数触发词 vs -ies 复数文本
 * （dependency→dependencies；y↔ies 互不为子串，v0.7.0 只做了 ies→y 一向，
 * 卡库 20 个 y 结尾触发词全部漏配复数文本）。其余单复数（test/tests、match/matches）
 * 单数本就是复数的子串，无需变体。
 * 多词短语保持原子串匹配（变体只作用于最后一个词会改错对象，不做）。
 * 注意：词形归一曾试入 tokenize（字段 token 精确匹配层），实测通用词（agent）
 * 字段命中扩散导致跨域噪音上升，判定表不通过，当日回滚——见元坑⑰。
 * 触发词层保留：触发词是人工筛过的具体短语，误命中面远小于字段 token；
 * 本层任何变体扩展仍须过判定表「跨域误命中不增」前置门。
 */
function triggerVariants(tl) {
  const vs = [tl];
  if (tl.includes(' ')) return vs;
  if (/ies$/.test(tl) && tl.length >= 5) vs.push(tl.slice(0, -3) + 'y');
  else if (/(ses|xes|zes|ches|shes)$/.test(tl) && tl.length >= 5) vs.push(tl.slice(0, -2));
  else if (/s$/.test(tl) && !/(ss|us|is)$/.test(tl) && tl.length >= 4) vs.push(tl.slice(0, -1));
  else if (/[^aeiou]y$/.test(tl) && tl.length >= 4) vs.push(tl.slice(0, -1) + 'ies');
  return vs;
}

// ---------- 档位线索与中间地带形态（字面匹配）----------
// 来源：references/tier-triggers.md「不可逆/高危动作显式清单」9 组 + SKILL.md L4 中间地带。
// 三条边界写在这里，防止日后被当成风险判断：
//   1. 只认字面：命中即生成深审报告，未命中不等于安全
//      （tier-triggers.md 判读规则 5：清单是下界不是上界）；
//   2. 不做环境判断：任务自称「测试/本地」照样提示——环境归属是要攻击的假设，不是可采信前提；
//   3. 每组只记第一个命中的代表词，报告里不铺开整张表（铺开=报告通胀）。
const IRREVERSIBLE_GROUPS = [
  { key: '资金', label: '付款/订阅/资金', words: ['付款', '充值', '续费', '订阅', '付费', '转账', '会员', '订一个月', 'pay', 'subscribe', 'subscription', 'purchase', 'billing'] },
  // unless：删代码不等于删数据（2026-11-29 三轮实测）。「删除冗余代码 / 删掉这个文件」不该
  // 触发「删除数据」自查——前者 git 能回滚、后者不能。反向词只看紧邻窗口，不做语义理解。
  { key: '删除', label: '删除数据', words: ['删除', '删掉', '删库', '清空', '清理', 'drop', 'delete', 'truncate', 'rm -rf'], unless: ['代码', '文件', '死代码', '冗余', '注释', '分支', '函数', '变量'] },
  { key: 'force', label: 'force 类操作', words: ['强推', '强制覆盖', '覆盖写', 'force push', '--force', 'reset --hard'] },
  { key: '发布', label: '发布/部署', words: ['上线', '发布', '部署', '发版', '发个版', '发新版本', '发一个新版本', '发个新版本', '版本到 npm', 'deploy', 'publish', 'release', 'go live', 'roll out'] },
  // 裸 post 不进表：代码任务里 post 多指 HTTP 方法，误命中面太大；只留明确的外发动作。
  // 2026-12-19 基准补词：「把项目推到 GitHub 公开仓库」「把仓库设为公开」这两句最自然的说法，
  // 原来一个都命中不了（只有「对外发布」「发公告」）。基准三任务里两个被引擎判成「没识别到
  // 不可逆动作」，都是扫描子代理自己否掉的。只收短语，不收裸「公开」「开源」——那两个词
  // 在讨论里太常见（公开课、开源库），会抬高无害任务的档位。
  { key: '外发', label: '公开外发', words: ['外发', '发邮件', '发一封邮件', '发公告', '群发', '对外发布', 'send', 'announce',
    '公开仓库', '推到 github', '推上 github', '发到 github', '推到 gitlab', '设为公开', '改成公开', '改为公开',
    '公开发布', '公开发表', '公众号', '开源发', '开源发布', '上传到第三方', '上传到外部', 'public repo', 'public repository', 'make it public', 'make public'] },
  // 2026-12-20 ③ 期补组：合并分支收不回（rebase/冲突/覆盖他人提交）；只收明确短语，不收裸「合并」（合并单元格/合并文件太常见）。
  { key: '合并', label: '合并分支', words: ['合并分支', '合并到 main', '合并到main', 'merge into main', 'git merge', 'pr 合并', '合并 pr'] },
  // 2026-12-19 基准补组：「重跑 install.sh 让所有外壳装上最新版」原来命中不了任何组，
  // 而它会整目录覆盖 14 处已装副本。只收明确的安装动作，不收裸「安装」（npm install 不是不可逆）。
  { key: '重装', label: '重装/覆盖安装', words: ['重装', '重跑 install', '重跑一下 install', '重跑安装', '覆盖安装', 'reinstall'] },
  { key: '配置', label: '改配置指向', words: ['连接串', '切环境', '切换环境', '改 hosts', '配置指向', 'endpoint', 'dsn'] },
  { key: '保留期', label: '数据清理/保留期', words: ['保留期', '过期策略', 'retention', 'ttl', '归档', '生命周期'] },
  // unless：闲聊里的「搬家」不是迁移（2026-12-19 加测试时抓到）。反向词只看紧邻窗口，不做语义理解。
  { key: '迁移', label: '数据迁移', words: ['迁移', '搬家', 'migrate', 'migration', '导入', '导出', 'import', 'export', '回填', 'backfill',
    // 2026-12-19 基准补词：「把旧电脑的数据搬到新电脑，搬完格式化」这句，原来一个组都命中不了。
    '搬到', '搬过去', '搬数据', '迁到', '换机', '换电脑', '旧机器', '旧电脑', '格式化', '抹掉', '抹机', 'wipe', 'factory reset'],
    unless: ['电话', '多少钱', '报价', '师傅', '公司'] },
  { key: '生产', label: '生产环境或凭据', words: ['生产', '线上', 'prod', 'production', 'credentials', 'credential', '密钥', 'secret'] }
];

// 中间地带（杠铃两端）只认「全量/切换」形态；单点删除不算此形态（它仍会走上面的不可逆提示）。
// 「清理」必须带批量限定词：SKILL.md L4 原文是「批量删除或清理」，单条日志清理不构成杠铃形态。
const MIDZONE_GROUPS = [
  { key: '迁移', label: '迁移', words: ['迁移', '搬家', 'migrate', 'migration'] },
  { key: '切换', label: '切换/灰度', words: ['切换', '切流', '灰度', '双写', '蓝绿', 'cutover', 'canary'] },
  { key: '发布', label: '上线/发布', words: ['上线', '发布', '部署', 'deploy', 'publish', 'release', 'go live'] },
  { key: '全量', label: '全量/批量', words: ['全量', '批量', '一刀切', 'bulk', 'backfill', '回填'] },
  { key: '清理', label: '批量删除/清理', words: ['批量删除', '批量清理', '清空', '删库', 'truncate', 'mass delete'] }
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 中文按子串、英文按整词；每组只返回首个命中（代表词），顺序稳定便于报告复现。
 * 支持组的 `unless` 反向词（2026-11-29 补）：命中正向词之前先看反向词——
 * 「删除冗余代码」里的「删除」不该触发「删除数据」自查（删代码 git 能回滚，删数据不能）。
 * 只做「同一短语窗口内」的排除，不做语义理解：这是词面规则，误伤宁可少报（报告另有否证条件兜底）。
 */
function matchHintGroups(text, groups) {
  const lower = String(text || '').toLowerCase();
  const hits = [];
  for (const g of groups) {
    // 反向词命中时：如果正向词只出现在反向短语里（如「删除…代码」），视为未命中该组。
    const excludedBy = (g.unless || []).filter(u => lower.includes(u.toLowerCase()));
    for (const w of g.words) {
      const wl = w.toLowerCase();
      const hit = /^[a-z0-9]+$/.test(wl)
        ? new RegExp(`\\b${escapeRegExp(wl)}\\b`).test(lower)
        : lower.includes(wl);
      if (!hit) continue;
      // 反向判定：任务里所有出现 w 的位置，若每次都紧跟/紧邻反向词，则不算。
      let meaningful = true;
      if (excludedBy.length) {
        const positions = [];
        let idx = lower.indexOf(wl);
        while (idx >= 0) { positions.push(idx); idx = lower.indexOf(wl, idx + 1); }
        meaningful = positions.some(p => {
          const win = lower.slice(Math.max(0, p - 6), p + wl.length + 10);
          return !excludedBy.some(u => win.includes(u.toLowerCase()));
        });
      }
      if (meaningful) { hits.push({ key: g.key, label: g.label, word: w }); break; }
    }
  }
  return hits;
}

function detectIrreversibleHints(task) {
  // 只排除明确在讨论流程的分句。同一句后续要求实际发布时，仍保留其线索。
  const clauses = String(task || '').split(/[，。！？；,!?;\n]|然后|再(?=发|部署|上线)/);
  const execution = clauses.filter(clause =>
    !isReleasePreview(clause.trim()) &&
    !/^\s*(?:请|先|帮我)*\s*(?:讨论|解释|梳理|设计|了解)(?:一下)?(?:如何|怎么)?(?:发版|发布|部署|上线)(?:的)?(?:流程|步骤|方案)\s*$/.test(clause)
  );
  const hints = matchHintGroups(execution.join('，'), IRREVERSIBLE_GROUPS);
  const command = commandPreflight({ name: 'Bash', arguments: { command: task } });
  if (command && !hints.some(hint => hint.key === command.key)) hints.push(command);
  return hints;
}

function detectMidzoneHints(task) {
  return matchHintGroups(task, MIDZONE_GROUPS);
}

const CARD_TEXT_FIELDS = ['title', 'description', 'symptom', 'fix'];

function cardFieldTokens(card) {
  const map = {};
  for (const f of CARD_TEXT_FIELDS) map[f] = tokenize(card[f]);
  map.triggers = tokenize((card.triggers || []).join(' '));
  return map;
}

/**
 * 评分 = 3 × 触发词字面命中数 + 命中的字段数（封顶 5）
 * 字段计数法（而非原始 token 计数）降低常用词噪声：
 * 任务 token 出现在坑卡的 title/description/symptom/fix/triggers 哪几个字段里，数几个。
 * 注：不做任何重要性加权（元坑⑯，2026-10-15 试验 core 加权一天后回滚）——
 * 分数只回答「这任务和这卡多相关」，预检系统的价值在准确，不在注意力排序。
 */
function scoreCard(card, taskTokens, taskLower, fieldCache) {
  const ft = fieldCache.get(card.id) || cardFieldTokens(card);
  fieldCache.set(card.id, ft);

  const triggerHits = [];
  for (const t of card.triggers || []) {
    const tl = String(t).toLowerCase();
    if (tl.length >= 2 && triggerVariants(tl).some(v => taskLower.includes(v))) triggerHits.push(t);
  }

  let fieldsMatched = 0;
  const matchedFields = [];
  const sampleTokens = new Set();
  for (const f of [...CARD_TEXT_FIELDS, 'triggers']) {
    let hit = false;
    for (const tok of taskTokens) {
      if (ft[f].has(tok)) { hit = true; if (sampleTokens.size < 8) sampleTokens.add(tok); }
    }
    if (hit) { fieldsMatched++; matchedFields.push(f); }
  }

  return {
    score: triggerHits.length * 3 + Math.min(fieldsMatched, 5),
    triggerHits,
    matchedFields,
    sampleTokens: [...sampleTokens]
  };
}

const MATCH_THRESHOLD = 2;        // ≥2 分计入命中（1 次触发词命中，或 2 个字段重合）
const CROSS_DOMAIN_MIN = 4;       // 跨域弱信号门槛：低于此分数的跨域卡不列入，仅在脚注计数

function detectDomain(scored) {
  const perDomain = {};
  for (const s of scored) {
    const d = s.card.domain;
    if (!perDomain[d]) perDomain[d] = { top: 0, sum: 0 };
    perDomain[d].top = Math.max(perDomain[d].top, s.m.score);
    perDomain[d].sum += s.m.score;
  }
  const ranked = Object.entries(perDomain)
    .map(([d, v]) => ({ domain: d, top: v.top, sum: v.sum }))
    .sort((a, b) => b.top - a.top || b.sum - a.sum);
  if (ranked.length === 0 || ranked[0].top === 0) {
    return { domain: null, confidence: '无法判定', basis: '无任何领域命中信号' };
  }
  const best = ranked[0];
  const second = ranked[1];
  let confidence;
  if (best.top >= 6 && (!second || second.top < best.top / 2)) confidence = '高';
  else if (best.top >= 3) confidence = '中';
  else confidence = '低';
  const basis = `最高分卡 ${best.top} 分${second ? `，次高领域 ${DOMAINS[second.domain] || second.domain} ${second.top} 分` : ''}`;
  return { domain: best.domain, confidence, basis };
}

// ---------- 命中账本（黑匣子）：每次扫描追加一行，供周期性分拣 ----------
// 目的：让每张卡知道自己被命中过几次（出勤表）——零命中卡→查触发词/退役评审；
// 高频命中+人工补记"救命"笔迹→主力卡。分拣规则见 docs（2026-11-02 装配）。
// 隐私：只写本机 ~/.pitfall-expert/hits.jsonl（append-only），默认不存任务原文/触发词。
// taskHash 仅用于本机任务匹配，不是匿名化或防伪；PITFALL_LEDGER_TASK=on 才额外存前 60 字符。
// 关闭：环境变量 PITFALL_LEDGER=off（引擎测试套件默认携带，防测试数据污染真实账本）。
// 诊断标记（2026-11-22 补，元坑㉔长期解）：`source` 以 probe:/test:/diagnostic 开头时，
// 记录自动带 `probe: true`，翻本子脚本默认排除——不再只靠人记得设 PITFALL_LEDGER=off。
// 为什么需要：2026-10-31 排障时直接跑电池文本，4 条诊断记录进了真出勤账本，
// 当时唯一防线是"调用方记得关"，忘一次就污染统计。
function isProbeSource(source) {
  return /^(probe|test|diagnostic)\b/i.test(String(source || ''));
}

function makeTicket(result) {
  const basis = [
    result.ts || '',
    result.tier,
    result.domain || '',
    crypto.createHash('sha256').update(String(result.task || '')).digest('hex'),
    (result.matched || []).map(s => s.card.id).join(','),
    result.cardsLoaded,
    crypto.randomBytes(16).toString('hex')
  ].join('|');
  return crypto.createHash('sha256').update(basis).digest('hex').slice(0, 12);
}

function appendLedger(result) {
  try {
    if (process.env.PITFALL_LEDGER === 'off') return false;
    const dir = path.join(os.homedir(), '.pitfall-expert');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const entry = {
      schemaVersion: 2,
      ts: result.ts || new Date().toISOString(),
      ticket: result.ticket,
      source: result.source,
      tier: result.tier,
      domain: result.domain,
      taskHash: crypto.createHash('sha256').update(String(result.task || '')).digest('hex'),
      hits: (result.matched || []).map(s => ({ id: s.card.id, score: s.m.score }))
    };
    if (process.env.PITFALL_LEDGER_TASK === 'on') entry.task = String(result.task || '').slice(0, 60);
    // 显式开关优先，其次按 source 自动判定；两者都写入时才加字段，保持历史行不变。
    if (process.env.PITFALL_LEDGER_PROBE === 'on' || isProbeSource(result.source)) entry.probe = true;
    fs.appendFileSync(path.join(dir, 'hits.jsonl'), JSON.stringify(entry) + '\n', { mode: 0o600 });
    return true;
  } catch (e) {
    process.stderr.write(`命中账本写入失败（不影响扫描结果）：${e.message}\n`);
    return false;
  }
}

// ---------- 反馈记录（输出处理率）----------
/**
 * 记录「这份报告有用吗」——研究报告点名的核心指标。
 * 为什么单独一个文件而不是并进 hits.jsonl：hits.jsonl 的约定是「一行=一次扫描」，
 * 反馈是事后追加的第二个事件，混进去会让「扫描 N 次」的统计失真。
 *
 * 隐私边界（与账本同级）：
 *   · 只记 ticket + 布尔 + 时间，不记任务原文、不记用户看了哪条；
 *   · 不自动采集——只有用户显式跑 --feedback-ok / --feedback-no 才写；
 *   · PITFALL_LEDGER=off 时同样不写（同一套开关，不另开新口子）。
 *
 * @param {string} ticket 报告里的运行票据（12 位十六进制）
 * @param {boolean} useful 用户说有用(true) / 没用(false)
 * @param {string} reason 可选的补充说明（用户自述，最长 200 字）
 * @returns {{ok: boolean, error?: string}}
 */
function recordFeedback(ticket, useful, reason) {
  // 顺序有讲究：先查用户输入（格式），再查环境（账本开关）。
  // 用户抄错票据时最该先告诉他抄错了——报「账本已关闭」等于答非所问。
  if (!/^[0-9a-f]{12}$/.test(String(ticket || ''))) return { ok: false, error: '票据格式不对：应为 12 位小写十六进制（照抄报告头那串）' };
  if (process.env.PITFALL_LEDGER === 'off') return { ok: false, error: '账本已关闭（PITFALL_LEDGER=off），反馈未记录' };
  try {
    const dir = path.join(os.homedir(), '.pitfall-expert');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'feedback.jsonl');
    // 同一张票据只接受一次反馈：重复调用以后写为准会在统计里造成同一次扫描算两次。
    // 这里做的是「幂等更新」——重写时保留原时间戳，只改 useful/reason。
    let rows = [];
    try {
      rows = fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => {
        try { return [JSON.parse(l)]; } catch { return []; }
      });
    } catch { /* 文件不存在=第一次反馈 */ }
    const existing = rows.find(r => r.ticket === ticket);
    const now = new Date().toISOString();
    const entry = {
      schemaVersion: 1,
      // 首次提交记 ts；之后重复提交保留原 ts、只更新 updatedAt——这样「第一次反馈」的时间不被后续改动抹掉
      ts: existing ? existing.ts : now,
      ticket,
      useful: useful === true
    };
    if (existing) entry.updatedAt = now;
    if (reason) entry.reason = String(reason).slice(0, 200);
    const next = rows.filter(r => r.ticket !== ticket).concat([entry]);
    fs.writeFileSync(file, next.map(r => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `反馈写入失败：${e.message}` };
  }
}

// ---------- 类比反查记录（迁移命中，2026-12-19）----------
/**
 * 记下「这次扫描靠类比反查找到了哪几张字面不沾的旧卡」。
 *
 * 为什么要记：引擎只按字面召回；派活单要求扫描子代理先写失效路径、再读卡库全表按结构反查。
 * 反查到的卡如果不落账，册子就不知道自己哪几页最常被迁移到——「反查一次记一次」才能看出
 * 哪些卡是迁移主力、哪些卡从没被迁移到过。
 *
 * 为什么不并进 hits.jsonl：hits.jsonl 的约定是「一行=一次扫描」，一张卡「被字面命中」和
 * 「被类比反查到」是两种不同的出勤，混在一起会让两种统计都失真。单开一个文件。
 *
 * 隐私边界（与账本同级）：
 *   · 只记 ticket + 卡号 + 时间，不记任务原文；
 *   · 不自动采集——只有主对话核验报告后显式跑 CLI（--analogy <票据> <卡号…>）才写；
 *   · PITFALL_LEDGER=off 时同样不写（同一套开关）。
 *
 * @param {string} ticket 12 位十六进制票据
 * @param {string[]} cardIds 这次靠反查找到并核对过的卡号
 * @returns {{ok:boolean, error?:string, ids?:string[]}}
 */
function recordAnalogy(ticket, cardIds) {
  if (!/^[0-9a-f]{12}$/.test(String(ticket || ''))) return { ok: false, error: '票据格式不对：应为 12 位小写十六进制（照抄报告头那串）' };
  if (process.env.PITFALL_LEDGER === 'off') return { ok: false, error: '账本已关闭（PITFALL_LEDGER=off），反查记录未写' };
  const ids = [...new Set((cardIds || []).map(x => String(x || '').trim().toUpperCase()).filter(Boolean))];
  if (!ids.length) return { ok: false, error: '没有给卡号。用法：--analogy <票据> <卡号> [卡号…]' };
  const bad = ids.filter(id => !/^[A-Z]{2,6}-\d{3}$/.test(id));
  if (bad.length) return { ok: false, error: '卡号格式不对：' + bad.join(', ') + '（应为 CODE-026 这种）' };
  try {
    const dir = path.join(os.homedir(), '.pitfall-expert');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'analogy.jsonl');
    const now = new Date().toISOString();
    // 同一张票据只记一次（重复调用覆盖，幂等）：一行 = 一次扫描的反查结果
    let rows = [];
    try {
      rows = fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => {
        try { return [JSON.parse(l)]; } catch { return []; }
      });
    } catch { /* 第一次 */ }
    const entry = { schemaVersion: 1, ts: now, ticket, cards: ids };
    const next = rows.filter(r => r.ticket !== ticket).concat([entry]);
    fs.writeFileSync(file, next.map(r => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
    return { ok: true, ids };
  } catch (e) {
    return { ok: false, error: `反查记录写入失败：${e.message}` };
  }
}

// ---------- 结果账（outcomes.jsonl，2026-12-20）----------
/**
 * 记录「这次扫描的结果后来怎样了」——结果核验（saved/false-alarm/false-verified/missed）。
 * 与 hits.jsonl 分开：hits 是「扫描发生时」的出勤，outcome 是「事后」的结果判定。
 *
 * 第0期 P0-A 边界（先不伪造卡级数据）：
 *   · 每行结构：{ticket, date, claims:[{id, verdict, note, evidence}]}；一次 --outcome
 *     只记整体 claim，id 固定 'SCAN'；保留 schemaVersion/ts 仅作兼容字段；
 *   · note/evidence 只登记调用方当时给的注记（或空字符串），不表示执行过任何检查；
 *   · verdict 输入接受审计草案的连字符形式，落盘统一规范化为下划线；
 *   · 同一 ticket + 同一 claim id 覆盖为最新结果（首次 ts/date 保留，重复写记 updatedAt），
 *     沿用 feedback.jsonl / analogy.jsonl 的幂等惯例；
 *   · PITFALL_LEDGER=off 时不写。
 *
 * @param {string} ticket 12 位十六进制票据
 * @param {string} verdict saved|false-alarm|false-verified|missed（连字符/下划线均可）
 * @param {string} [note] 调用方注记（非检查结果），最长 200 字
 * @returns {{ok:boolean, error?:string, verdict?:string, updated?:boolean}}
 */
const OUTCOME_VERDICTS = new Set(['saved', 'false_alarm', 'false_verified', 'missed']);
function normalizeOutcomeVerdict(input) {
  const v = String(input || '').trim().toLowerCase().replace(/-/g, '_');
  return OUTCOME_VERDICTS.has(v) ? v : null;
}

const VERDICTS_WITH_EVIDENCE = new Set(['saved', 'false_verified']);
// 保留旧指纹算法。它只覆盖四项填报字段，可核对一致性，不能证明现场或防伪。
function outcomeFingerprint(cmd, expect, exitCode, output) {
  const s = [String(cmd || ''), String(expect || ''), String(exitCode === undefined || exitCode === null ? '' : exitCode), String(output || '')].join('\u0000');
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);
}

function hasOutcomeEvidence({ cmd, expect, output, exitCode }) {
  return typeof cmd === 'string' && cmd.trim().length > 0 &&
    typeof expect === 'string' && typeof output === 'string' && Number.isSafeInteger(exitCode);
}

function readLedgerRows(file) {
  return fs.readFileSync(file, 'utf8').split('\n').flatMap(line => {
    try {
      const row = JSON.parse(line);
      return row && typeof row === 'object' ? [row] : [];
    } catch { return []; }
  });
}

function recordOutcome(ticket, verdictInput, note, evidenceOpts = {}) {
  if (!/^[0-9a-f]{12}$/.test(String(ticket || ''))) return { ok: false, error: '票据格式不对：应为 12 位小写十六进制（照抄报告头那串）' };
  if (process.env.PITFALL_LEDGER === 'off') return { ok: false, error: '账本已关闭（PITFALL_LEDGER=off），结果未记录' };
  const verdict = normalizeOutcomeVerdict(verdictInput);
  if (!verdict) return { ok: false, error: '结果判定不对：应为 saved / false-alarm / false-verified / missed（也接受下划线写法）' };
  const { cmd, expect, output, exitCode: rawExitCode } = evidenceOpts;
  const exitCode = typeof rawExitCode === 'string' && /^-?\d+$/.test(rawExitCode) ? Number(rawExitCode) : rawExitCode;
  const evidence = { cmd, expect, output, exitCode };
  const complete = hasOutcomeEvidence(evidence) && [cmd, expect, output].every(field => !field.includes('\u0000'));
  const requiresEvidence = VERDICTS_WITH_EVIDENCE.has(verdict);
  if (requiresEvidence && !complete) {
    return { ok: false, error: `${verdict} 必须绑证据：明确提供 --cmd <命令> --expect <预期输出> --output <实际输出> --exit <整数退出码>，预期和实际输出可以为空。` };
  }
  try {
    const dir = path.join(os.homedir(), '.pitfall-expert');
    if (requiresEvidence) {
      let hit;
      try {
        hit = readLedgerRows(path.join(dir, 'hits.jsonl')).find(row => row.ticket === ticket);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      if (!hit || hit.probe || isProbeSource(hit.source)) {
        return { ok: false, error: '需要命中账本里实际扫描生成的票据，测试或诊断票据不能用于这项填报。' };
      }
    }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'outcomes.jsonl');
    let rows = [];
    try {
      rows = readLedgerRows(file);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const claimId = 'SCAN';
    const existing = rows.find(r => r.ticket === ticket);
    const now = new Date().toISOString();
    const text = note === undefined || note === null ? '' : String(note).trim().slice(0, 200);
    const claim = { id: claimId, verdict, note: text, evidence: text };
    if (complete) {
      Object.assign(claim, evidence, { fingerprint: outcomeFingerprint(cmd, expect, exitCode, output) });
    }
    const prevClaims = existing && Array.isArray(existing.claims) ? existing.claims : [];
    const claims = prevClaims.filter(c => (c && c.id) !== claimId).concat([claim]);
    const entry = {
      schemaVersion: 1,
      ticket,
      date: existing && existing.date ? existing.date : now.slice(0, 10),
      claims
    };
    if (existing && existing.ts) entry.ts = existing.ts;
    else entry.ts = now;
    if (existing) entry.updatedAt = now;
    const next = rows.filter(r => r.ticket !== ticket).concat([entry]);
    fs.writeFileSync(file, next.map(r => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
    return { ok: true, verdict, updated: Boolean(existing), fingerprint: claim.fingerprint };
  } catch (e) {
    return { ok: false, error: `结果记录写入失败：${e.message}` };
  }
}

/**
 * 只读结果账，用存下来的四项证据字段核对指纹（--verify-outcome）。
 */
function verifyOutcome(ticket) {
  if (!/^[0-9a-f]{12}$/.test(String(ticket || ''))) return { ok: false, status: 'error', error: '票据格式不对' };
  const file = path.join(os.homedir(), '.pitfall-expert', 'outcomes.jsonl');
  let rows;
  try {
    rows = readLedgerRows(file);
  } catch (e) {
    if (e.code === 'ENOENT') return { ok: false, status: 'missing', error: '没有结果账（outcomes.jsonl）' };
    return { ok: false, status: 'error', error: `结果账读取失败：${e.message}` };
  }
  const row = rows.find(r => r.ticket === ticket);
  if (!row) return { ok: false, status: 'missing', error: `结果账里没有票据 ${ticket}` };
  const claims = Array.isArray(row.claims) ? row.claims : [row];
  let incomplete = claims.length === 0;
  for (const claim of claims) {
    if (!claim || !hasOutcomeEvidence(claim) || typeof claim.fingerprint !== 'string' || !claim.fingerprint) {
      incomplete = true;
      continue;
    }
    const { cmd, expect, exitCode, output, fingerprint } = claim;
    if (outcomeFingerprint(cmd, expect, exitCode, output) !== fingerprint) {
      return { ok: false, status: 'mismatch', error: `票据 ${ticket} 的证据字段与保存的指纹不一致` };
    }
  }
  if (incomplete) return { ok: false, status: 'insufficient', error: `票据 ${ticket} 证据不足，缺少可核对的证据字段或指纹` };
  return { ok: true, status: 'valid' };
}

// ---------- 主扫描流程 ----------

function scan(task, opts = {}) {
  const irreversible = detectIrreversibleHints(task);
  const explicitTier = Object.hasOwn(TIERS, opts.tier);
  const requestedTier = explicitTier ? opts.tier : DEFAULT_TIER;
  const requiresDeep = irreversible.length > 0 && requestedTier !== 'deep';
  const tier = requiresDeep ? 'deep' : requestedTier;
  const tierSource = requiresDeep ? 'irreversible' : explicitTier ? 'explicit' : 'default';
  let requestedDomain = opts.domain || 'auto';
  if (LEGACY_DOMAIN_ALIASES[requestedDomain]) requestedDomain = LEGACY_DOMAIN_ALIASES[requestedDomain];
  const { cards, errors: sourceErrors, versions: cardVersions } = loadCards(opts.cardsDir);

  const taskTokens = tokenize(task);
  const taskLower = task.toLowerCase();
  const fieldCache = new Map();
  const scored = cards.map(card => ({ card, m: scoreCard(card, taskTokens, taskLower, fieldCache) }));

  // 领域判定
  let detected, domainConfidence, domainBasis;
  if (requestedDomain !== 'auto' && DOMAINS[requestedDomain]) {
    detected = requestedDomain;
    domainConfidence = '用户指定';
    domainBasis = '调用方显式指定，未经自动判定';
  } else {
    const d = detectDomain(scored);
    detected = d.domain;
    domainConfidence = d.confidence;
    domainBasis = d.basis;
  }

  // 候选集：自动判定时取判定领域 + 跨域强信号（≥CROSS_DOMAIN_MIN）；
  // 指定领域时取该领域 + 跨域强信号。跨域弱信号只计数不列入（宁漏报不错报）。
  let candidates = scored;
  let crossDomainWeakCount = 0;
  const effectiveDomain = (requestedDomain !== 'auto' && DOMAINS[requestedDomain])
    ? requestedDomain
    : detected;
  if (effectiveDomain) {
    candidates = scored.filter(s =>
      s.card.domain === effectiveDomain || s.m.score >= CROSS_DOMAIN_MIN);
    crossDomainWeakCount = scored.filter(s =>
      s.card.domain !== effectiveDomain && s.m.score > 0 && s.m.score < CROSS_DOMAIN_MIN).length;
  }

  const matched = candidates
    .filter(s => s.m.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.m.score - a.m.score);

  // 覆盖率（DoD 第 2 条：逐条对照，可数可查）
  const coverage = {};
  for (const s of scored) {
    const d = s.card.domain;
    if (!coverage[d]) coverage[d] = { total: 0, matched: 0 };
    coverage[d].total++;
  }
  for (const s of matched) coverage[s.card.domain].matched++;

  const loadedDomains = new Set(cards.map(c => c.domain));
  const unbuiltDomains = Object.keys(DOMAINS).filter(d => !loadedDomains.has(d));

  // 本引擎只召回，不执行验证器，也不接收调用方的验证结果回填。
  // 保留 verified/unverified 返回字段，但卡片 confidence 不能充当当前任务已验证的依据。
  const verified = [];
  const unverified = matched;

  const result = {
    ts: new Date().toISOString(),
    task,
    tier,
    tierSource,
    tierHints: {
      irreversible,
      midzone: detectMidzoneHints(task)
    },
    source: opts.source || 'unknown',
    requestedDomain,
    domain: detected,
    domainConfidence,
    domainBasis,
    coverage,
    unbuiltDomains,
    sourceErrors,
    crossDomainWeakCount,
    matched,
    // 全量卡基座（2026-11-29 补）：报告里的「按动作类查高损失卡」要扫全库，
    // 不能只看 matched——实测「把线上数据删掉」在代码域召回 0 张，
    // 但 CODE-026（删库+删备份，损失 10）确实在库里，只是字段没重合。
    // 只给轻量摘要（不含 evidence 全文），避免报告层无意中把它们当召回结果。
    cardIndex: cards.map(c => ({
      id: c.id, domain: c.domain, title: c.title, severity: c.severity,
      triggers: c.triggers, fix: c.fix, verifier: c.verifier, symptom: c.symptom,
      description: c.description, confidence: c.confidence, evidence: c.evidence, pass_k_relevant: c.pass_k_relevant
    })),
    verified,
    unverified,
    cardVersions,
    cardsLoaded: cards.length
  };
  // 运行票据：提供与本机账本核对任务的痕迹，不将模型自称当作执行证明。
  // 票据含每次独立随机量，避免同任务同毫秒必然重号；12位短哈希仍可能碰撞。
  // 无密钥且账本可编辑，不是防伪签名；没有可核对票据也不能单独证明引擎没跑。
  // 账本关闭时不发票据：票据的唯一价值是可核对，账本关了就核对不了，
  // 发一张不可验证的票比不发更糟（会让「有票」失去意义）。
  if (process.env.PITFALL_LEDGER !== 'off') {
    result.ticket = makeTicket(result);
  }
  result.ledgerStatus = process.env.PITFALL_LEDGER === 'off' ? 'off' : 'pending';
  if (appendLedger(result)) result.ledgerStatus = 'written';
  else if (result.ledgerStatus !== 'off') {
    result.ledgerStatus = 'failed';
    delete result.ticket;
  }
  return result;
}

module.exports = {
  scan, loadCards, recordFeedback, recordAnalogy, recordOutcome, verifyOutcome, outcomeFingerprint, normalizeOutcomeVerdict, tokenize, scoreCard, detectDomain, triggerVariants,
  detectMidzoneHints, detectIrreversibleHints,
  DOMAINS, TIERS, DEFAULT_TIER, DEFAULT_CARDS_DIR
};
