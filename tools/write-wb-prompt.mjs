#!/usr/bin/env node
'use strict';
/**
 * 往 WorkBuddy 的「常驻指令」里写踩坑规则（2026-12-01）
 *
 * 为什么单独一个文件：塞进 shell 的 node -e 里，正则和引号要转义三层，
 * 出错难查。独立脚本用 fs + JSON，最直白。
 *
 * 目标字段（用户亲自设置后实测确认）：
 *   ~/.workbuddy/app/app-config.json → personalization.customPrompt
 * 注意不是 SOUL.md —— 那个 read_when 是「Before important replies」，不是每次生效。
 *
 * 行为：
 *   · 追加，不覆盖用户已有内容（新规则接在原文后面）
 *   · 幂等：重新运行会删掉旧规则块再写新的，不会越装越长
 *   · 写前自动备份
 *
 * 用法：node tools/write-wb-prompt.mjs <app-config.json 路径> <规则块文件>
 * 退出码：0=成功 1=失败（会打印原因）
 */
import fs from 'node:fs';
import path from 'node:path';

const [cfgPath, rulesPath] = process.argv.slice(2);
const START = '【踩坑专家·全局规则】';
const END = '【踩坑专家·全局规则结束】';

function fail(msg) { console.error(`写 WorkBuddy 常驻指令失败：${msg}`); process.exit(1); }

if (!cfgPath || !rulesPath) fail('用法：node write-wb-prompt.mjs <app-config.json> <规则块文件>');
if (!fs.existsSync(cfgPath)) fail(`配置文件不存在：${cfgPath}（先启动一次 WorkBuddy）`);
if (!fs.existsSync(rulesPath)) fail(`规则块文件不存在：${rulesPath}`);

let json;
try {
  json = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
} catch (e) {
  fail(`配置文件不是合法 JSON：${e.message}`);
}

if (!json.personalization || typeof json.personalization !== 'object') {
  json.personalization = { toneStyle: '', customPrompt: '' };
}

let cur = String(json.personalization.customPrompt || '');

// 幂等：删掉旧的规则块（含标记），重装不会叠加
//
// 2026-12-01 事故：本机 ~/.codex/AGENTS.md 里同时躺着两套规则块——
// 这个写入器的【踩坑专家·全局规则】和另一个脚本的 <!-- pitfall-global -->。
// 根因是每个写入方只删自己那套标记，谁也看不见对方。
// 修法：两套已知标记都先清掉，再写自己这一份。
const strip = (s, start, end) => {
  const re = new RegExp(
    start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    'g'
  );
  return s.replace(re, '');
};
cur = strip(strip(cur, START, END), '<!-- pitfall-global:start -->', '<!-- pitfall-global:end -->').trimEnd();

const rules = fs.readFileSync(rulesPath, 'utf8').trimEnd();
const block = `${START}\n${rules}\n${END}`;

json.personalization.customPrompt = cur ? `${cur}\n\n${block}` : block;

// 备份
const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
fs.copyFileSync(cfgPath, `${cfgPath}.bak-${stamp}`);

fs.writeFileSync(cfgPath, JSON.stringify(json, null, 2) + '\n', 'utf8');

console.log(`OK  已写入 ${path.basename(cfgPath)} 的 personalization.customPrompt`);
console.log(`    用户原有 ${cur.length} 字符保留，新规则 ${rules.length} 字符追加在后`);
