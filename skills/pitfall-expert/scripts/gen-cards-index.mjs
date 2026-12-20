#!/usr/bin/env node
/**
 * 生成 references/cards-index.md —— 按当前 cards/ 实数生成的一行式全表。
 *
 * 为什么要这张表：引擎只按字面匹配，很多「字面不沾、结构相同」的旧卡它召不回来。
 * 派活单要求扫描子代理先写出这次的失效路径，再拿这张全表按结构反查。
 *
 * 什么时候跑：改完 cards/ 之后。自检不检查这张表是否过期，所以这是纪律问题——
 * 改了卡不加表，扫描时会按一份旧目录反查。
 *
 * 用法：node scripts/gen-cards-index.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');
const CARDS_CANDIDATES = [
  path.resolve(SKILL, 'cards'),                  // 安装副本：卡在技能目录下一层
  path.resolve(SKILL, '..', '..', 'cards'),      // 仓库：skills/pitfall-expert/ → 仓库根/cards
  path.resolve(SKILL, '..', 'cards'),
];
const CARDS = CARDS_CANDIDATES.find(p => fs.existsSync(p) && fs.readdirSync(p).some(n => n.endsWith('.yaml')));
const OUT = path.resolve(SKILL, 'references', 'cards-index.md');

const HEAD = `# 坑卡全表（\{N} 张，一行一张）

> 用途：按**失效路径**找卡，不按字面找词。读一遍全表，找「字面不沾、但结构相同」的旧事故。
> 每行：编号 ｜ 领域 ｜ 一句话。要看正文，打开对应的 \`cards/<domain>.yaml\` 搜编号。
> 本文件由 \`scripts/gen-cards-index.mjs\` 从 \`cards/*.yaml\` 生成，改卡后重跑脚本，不要手改。
`;

/** 按文件顺序读卡，保持与 cards/ 目录一致（不排序，免得每次生成产生无意义 diff）。 */
function loadCards(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.yaml'))) {
    const doc = yaml.load(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const c of (doc.cards || [])) {
      out.push({ id: c.id || '(无编号)', domain: c.domain || doc.domain || f.replace(/\.yaml$/, ''),
                 title: String(c.title || c.description || '').replace(/\s+/g, ' ').trim() });
    }
  }
  return out;
}

const cards = loadCards(CARDS);
if (!CARDS || !cards.length) { console.error('没有读到任何卡，试过的路径：' + CARDS_CANDIDATES.join(' / ')); process.exit(1); }

const lines = cards.map(c => `- ${c.id} ｜ ${c.domain} ｜ ${c.title}`);
fs.writeFileSync(OUT, HEAD.replace('{N}', String(cards.length)) + '\n' + lines.join('\n') + '\n');
console.log(`已写 ${OUT}：${cards.length} 张卡、${lines.length} 行`);
