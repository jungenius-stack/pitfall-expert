#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""叫车出勤：只读 ZCode 本机会话库，报四件事实，不做判定。

为什么不做判定（2026-12-13 重写）：上一版给了七档判定（照规矩叫车 / 没叫车自己读了 /
研发维护不判 …）。真数据一跑就误报两次——我修技能时读 SKILL.md、另一个会话加载马斯克技能时读
SKILL.md，都被判成「违规」。加了两条例外才闭嘴。一个需要不断加例外才不出错的判定，是在用
一个容易错的规则去审另一个容易错的行为。所以这里只报事实，判断留给看的人。

报四件事实：
  1. 主对话有没有自己把技能说明书读进来（Skill 工具 / Read / cat SKILL.md）
  2. 有没有派扫描子代理，派的是哪个类型
  3. 子代理交回的报告完不完整（长度 + 收尾句）
  4. 报告回来后的若干轮里，主对话的回答有没有出现技能黑话

口径声明（写在输出里，不许删）：
  本工具只看会话库里留下的记录，查不到模型当时怎么想。
  「没派子代理」可能是规矩没被遵守，也可能本来就是研发对话——要人看一眼再下结论。
  「黑话」只做词面匹配：命中不等于被带偏（同一个词可以另有含义，比如「档位」也能指思考档位）。
  「报告后核验动作」只是参考信号：报告回来后、主对话开口之前跑过几条命令。跑过不等于核对了。
  本工具只读：不写会话库，不写命中账本。

用法：python3 tools/audit-dispatch.py [--db 路径] [--since 日期] [--turns 10] [--project 子串] [--json] [--help]
退出码：0=报告已产出；1=会话库打不开；2=用法错误
"""

import argparse
import datetime as dt
import json
import re
import sqlite3
import sys
import urllib.parse
from pathlib import Path

NAME = 'pitfall-expert'
SCANNER = 'pitfall-scanner'
TEMPLATE = 'references/dispatch-template.md'
BODY_MARK = 'You are a **risk mapper**'
CLOSING = '扫描结束，回到原任务'
MIN_REPORT_CHARS = 1500          # 一份「快速过一遍」的报告实测 8000 字符以上；低于这个数不算整份
DEFAULT_DB = Path.home() / '.zcode' / 'cli' / 'db' / 'db.sqlite'
DEFAULT_SKILL_MD = Path(__file__).resolve().parent.parent / 'skills' / 'pitfall-expert' / 'SKILL.md'

# 读不到 SKILL.md 时的保底词表（平时从 SKILL.md 现抽，和「说人话」测试同一套规则）
FALLBACK_TERMS = ['纸老虎', '真坑', '三区', '验证器铸造', '档位', '定级理由', '盲区声明', '回写预告', '🐯', '🟡', '🐘', '🐺']
EXTRA_TERMS = ['词面召回', '词面候选', '词面评分', '词面规则', '卡库证据标签', '卡库置信度',
               'backed_by_context', 'needs_verification', '信源故障', 'pass^k', 'RPN', '元坑⑧',
               '档位', '定级理由', '盲区声明', '中间地带警报', '假设倾倒', '预验尸', '回写预告', '验证器铸造', '三区']
WHITELIST = {'症状信号', '规避动作', '本区为空', '不构成', '安全', '注意', '边界', '本次', '这一点', '其余',
             '至少', '不能', '一律', 'TASK', '样本量', '波动范围', '限制因素'}


def fail(msg, code):
    sys.stderr.write('叫车出勤检查失败：%s\n' % msg)
    sys.exit(code)


def jargon_terms(skill_md):
    """从 SKILL.md 现抽内部术语——和 engine/test/plain-language.test.js 同一套规则。
    不收 M1/L0/T0 这类短编号：日常对话里太容易撞（T1、L1 另有含义），会淹没真信号。"""
    try:
        text = Path(skill_md).read_text(encoding='utf-8')
    except OSError:
        return sorted(set(FALLBACK_TERMS))
    terms = set()
    for m in re.finditer(r'[🐯🐘🐺🟡]\s*([\u4e00-\u9fff]{2,4})(?![\u4e00-\u9fff])', text):
        terms.add(m.group(1))
    for m in re.finditer(r'\*\*([\u4e00-\u9fff]{2,6})\*\*', text):
        terms.add(m.group(1))
    terms.update(EXTRA_TERMS)
    terms.difference_update(WHITELIST)
    return sorted(terms)


def parse_when(s):
    s = (s or '').strip()
    try:
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', s):
            d = dt.datetime(int(s[:4]), int(s[5:7]), int(s[8:10]))
        else:
            d = dt.datetime.fromisoformat(s.replace('Z', '+00:00'))
        if d.tzinfo is None:
            d = d.astimezone()
        return int(d.timestamp() * 1000)
    except Exception:
        fail('日期看不懂：%r（请用 2026-12-12 或 2026-12-12T17:03:00+08:00）' % s, 2)


def fmt(ms):
    if not ms:
        return '-'
    return dt.datetime.fromtimestamp(ms / 1000).strftime('%m-%d %H:%M')


def load_json(s):
    try:
        return json.loads(s)
    except Exception:
        return {}


def tool_info(data):
    st = data.get('state') or {}
    t = st.get('time') or {}
    return data.get('tool'), (st.get('input') or {}), str(st.get('output') or ''), t.get('start'), t.get('end')


def load_kind(tool, inp, output):
    """主对话把技能说明书读进了自己的上下文——返回读法（Skill/Read/Bash），否则 None。"""
    if tool == 'Skill' and inp.get('skill') == NAME:
        return 'Skill'
    if tool == 'Read':
        p = str(inp.get('file_path') or '')
        if p.endswith('SKILL.md') and NAME in p:
            return 'Read'
    if tool == 'Bash':
        c = str(inp.get('command') or '')
        if re.search(re.escape(NAME) + r'[/\\\\]SKILL\.md', c) and re.search(r'\b(cat|sed|head|tail|less|bat|grep|awk)\b', c):
            return 'Bash'
    if tool in ('Skill', 'Read', 'Bash', 'Grep', 'Glob') and BODY_MARK in output:
        return str(tool)
    return None


def dispatch_type(tool, inp):
    if tool not in ('Agent', 'Task'):
        return None
    typ = str(inp.get('subagent_type') or inp.get('subagentType') or inp.get('type') or '')
    prompt = str(inp.get('prompt') or inp.get('args') or inp.get('description') or '')
    if typ == SCANNER or NAME in prompt or '扫描子代理' in prompt:
        return typ or '未注明类型'
    return None


def words_in(text, terms):
    return [w for w in terms if w in text]


def analyze(con, sid, args, terms):
    row = con.execute("SELECT title, directory, time_created FROM session WHERE id=?", (sid,)).fetchone()
    title, directory, created = row if row else ('', '', None)
    out = dict(session=sid, title=(title or '')[:36], directory=directory or '', created=created,
               loads=[], dispatches=[], template_reads=0, other_skills=[], children=[],
               report='没派出（找不到子代理）', report_chars=0, scanner_minutes=None, scanner_requests=0,
               verify_tools=0, post_segments=0, post_hits=[])

    msgs = {}
    for mid, tc, data in con.execute("SELECT id, time_created, data FROM message WHERE session_id=?", (sid,)):
        d = load_json(data)
        msgs[mid] = (d.get('role'), (d.get('semantics') or {}).get('origin'), tc)
    user_times = sorted(tc for (role, origin, tc) in msgs.values() if role == 'user' and origin == 'real_user' and tc)

    texts, tools, tpl_times = [], [], []
    for mid, tc, seq, data in con.execute(
            "SELECT message_id, time_created, sequence, data FROM part WHERE session_id=? ORDER BY time_created, sequence", (sid,)):
        d = load_json(data)
        ty = d.get('type')
        role = msgs.get(mid, (None, None, None))[0]
        if ty == 'tool':
            tool, inp, output, ts, te = tool_info(d)
            t = ts or tc
            kind = load_kind(tool, inp, output)
            if kind:
                out['loads'].append((t, kind))
            if tool == 'Skill' and inp.get('skill') and inp.get('skill') != NAME:
                out['other_skills'].append(str(inp.get('skill')))
            if tool == 'Read' and str(inp.get('file_path') or '').endswith(TEMPLATE):
                out['template_reads'] += 1
                tpl_times.append(t)
            dtype = dispatch_type(tool, inp)
            if dtype:
                out['dispatches'].append((t, dtype))
            tools.append((t, tool))
        elif ty == 'text' and role == 'assistant' and not d.get('synthetic'):
            texts.append((tc, str(d.get('text') or '')))

    kids = []
    for cid, ctc, ctu in con.execute("SELECT id, time_created, time_updated FROM session WHERE parent_id=?", (sid,)):
        n_req, first, last, msum, mx = con.execute(
            "SELECT COUNT(*), MIN(started_at), MAX(COALESCE(completed_at, started_at)), SUM(COALESCE(duration_ms, 0)), MAX(input_tokens) "
            "FROM model_usage WHERE session_id=? AND input_tokens>0", (cid,)).fetchone()
        n_tool, n_skill = con.execute(
            "SELECT COUNT(*), SUM(json_extract(data, '$.tool')='Skill' AND json_extract(data, '$.state.input.skill')=?) "
            "FROM part WHERE session_id=? AND json_extract(data, '$.type')='tool'", (NAME, cid)).fetchone()
        body = con.execute(
            "SELECT COUNT(*) FROM part WHERE session_id=? AND json_extract(data, '$.state.output') LIKE ?",
            (cid, '%' + BODY_MARK + '%')).fetchone()[0]
        if not (n_skill or body):
            continue                                  # 不是踩坑扫描的子代理，不算
        frow = con.execute(
            "SELECT p.data FROM part p JOIN message m ON m.id=p.message_id WHERE p.session_id=? "
            "AND json_extract(p.data, '$.type')='text' AND json_extract(m.data, '$.role')='assistant' "
            "ORDER BY p.time_created DESC, p.sequence DESC LIMIT 1", (cid,)).fetchone()
        final = str(load_json(frow[0]).get('text') or '') if frow else ''
        kids.append(dict(session=cid, created=ctc, updated=ctu, requests=n_req or 0, first=first, last=last,
                         model_ms=msum or 0, max_input_tokens=mx, tool_calls=n_tool or 0,
                         report_chars=len(final), closing=CLOSING in final))
    kids.sort(key=lambda k: k['created'] or 0)
    out['children'] = kids

    if kids:
        last = kids[-1]
        out['report_chars'] = last['report_chars']
        out['report'] = ('完整' if last['report_chars'] >= MIN_REPORT_CHARS and last['closing']
                         else '不完整（最终正文 %d 字符，收尾句%s）' % (last['report_chars'], '有' if last['closing'] else '没有'))
        if last['first'] and last['last']:
            out['scanner_minutes'] = round((last['last'] - last['first']) / 60000, 1)
        out['scanner_requests'] = last['requests']
        r_end = max([k['last'] or 0 for k in kids] + [k['updated'] or 0 for k in kids])
    elif out['dispatches']:
        r_end = max(d[0] for d in out['dispatches'] if d[0])
    else:
        r_end = 0

    # 报告回来之后的窗口：到第 N 个真实用户提问为止
    after_users = [t for t in user_times if t > r_end]
    window_end = after_users[args.turns - 1] if len(after_users) >= args.turns else None
    post = [(t, s) for (t, s) in texts if r_end and t > r_end and (window_end is None or t < window_end)]
    for t, s in post:
        relayed = CLOSING in s or ('踩坑报告' in s and len(s) >= 1000)   # 原样转贴的那一份不算外溢
        if relayed:
            continue
        out['post_segments'] += 1
        w = words_in(s, terms)
        if w:
            out['post_hits'].append((t, w))
    # 报告后核验动作：报告回来之后、主对话第一次开口之前跑过的工具调用（边界含同时刻）
    first_post = post[0][0] if post else None
    verify_end = first_post if first_post else (max([t for (t, tool) in tools if r_end and t >= r_end] + [r_end]) if r_end else r_end)
    out['verify_tools'] = sum(1 for (t, tool) in tools if r_end and r_end <= t and (not verify_end or t <= verify_end))
    return out


def main():
    ap = argparse.ArgumentParser(prog='audit-dispatch.py', add_help=True,
                                 description='叫车出勤：只读 ZCode 本机会话库，报四件事实，不做判定。')
    ap.add_argument('--db', default=str(DEFAULT_DB), help='ZCode 会话库路径（默认 ~/.zcode/cli/db/db.sqlite）')
    ap.add_argument('--since', default=None, help='只看这个日期之后的会话；默认最近 7 天')
    ap.add_argument('--turns', type=int, default=10, help='报告回来后往后看几个用户轮次（默认 10）')
    ap.add_argument('--project', default=None, help='只看目录路径含这个子串的会话')
    ap.add_argument('--skill-md', default=str(DEFAULT_SKILL_MD), help='从哪份 SKILL.md 抽黑话词表')
    ap.add_argument('--json', action='store_true', help='输出 JSON')
    args = ap.parse_args()
    if args.turns < 1:
        fail('--turns 至少是 1', 2)
    now_ms = int(dt.datetime.now().timestamp() * 1000)
    since = parse_when(args.since) if args.since else now_ms - 7 * 86400 * 1000

    db = Path(args.db).expanduser()
    if not db.exists():
        fail('找不到会话库 %s（可用 --db 指定）' % db, 1)
    try:
        con = sqlite3.connect('file:%s?mode=ro' % urllib.parse.quote(str(db)), uri=True)
        con.execute('SELECT 1 FROM session LIMIT 1')
    except sqlite3.Error as e:
        fail('会话库打不开（%s）' % e, 1)

    terms = jargon_terms(args.skill_md)
    try:
        # 只认「工具调用里出现的」：正文里只是提到技能名字的会话不算相关
        cand = [r[0] for r in con.execute(
            "SELECT DISTINCT p.session_id FROM part p JOIN session s ON s.id=p.session_id "
            "WHERE p.time_created>=? AND json_extract(p.data, '$.type')='tool' "
            "AND (p.data LIKE ? OR p.data LIKE ? OR p.data LIKE ?)",
            (since, '%' + NAME + '%', '%' + SCANNER + '%', '%' + TEMPLATE + '%'))]
        roots = set()
        for sid in cand:
            par = con.execute("SELECT parent_id FROM session WHERE id=?", (sid,)).fetchone()
            roots.add(par[0] if (par and par[0]) else sid)
    except sqlite3.Error as e:
        fail('查会话库出错（%s）' % e, 1)

    rows = []
    for sid in sorted(roots):
        if args.project:
            d = con.execute("SELECT directory FROM session WHERE id=?", (sid,)).fetchone()
            if not d or args.project not in (d[0] or ''):
                continue
        rows.append(analyze(con, sid, args, terms))
    rows.sort(key=lambda r: r['created'] or 0)

    summary = dict(
        sessions=len(rows),
        read_body=sum(1 for r in rows if r['loads']),
        dispatched=sum(1 for r in rows if r['dispatches']),
        report_full=sum(1 for r in rows if r['report'] == '完整'),
        report_bad=sum(1 for r in rows if r['report'] != '完整' and r['children']),
        report_none=sum(1 for r in rows if not r['children']),
        jargon_sessions=sum(1 for r in rows if r['post_hits']),
        jargon_segments=sum(len(r['post_hits']) for r in rows),
        jargon_terms=len(terms))

    if args.json:
        print(json.dumps(dict(generated_at=now_ms, since=since, db=str(db), summary=summary,
                              sessions=rows), ensure_ascii=False, indent=1))
        return

    out = []
    out.append('# 叫车出勤（只读，只报事实）')
    out.append('范围：%s 之后 ｜ 会话库：%s ｜ 检查时间：%s ｜ 黑话词表 %d 个（从 SKILL.md 现抽）' % (
        fmt(since), db, fmt(now_ms), len(terms)))
    out.append('口径：只看会话库留下的记录，查不到模型当时怎么想。「没派子代理」可能是规矩没被遵守，'
               '也可能本来就是研发对话——要人看一眼再下结论。「黑话」是词面匹配，命中不等于被带偏。'
               '本工具只读，不写会话库，不写命中账本。')
    out.append('')
    out.append('共 %d 个相关会话：主对话读过技能说明书 %d ｜ 派过扫描子代理 %d' % (
        summary['sessions'], summary['read_body'], summary['dispatched']))
    out.append('派出去的调度员：完整报告 %d ｜ 不完整 %d ｜ 没找到子代理 %d' % (
        summary['report_full'], summary['report_bad'], summary['report_none']))
    out.append('报告回来后的黑话：%d 个会话命中，共 %d 段' % (summary['jargon_sessions'], summary['jargon_segments']))
    out.append('')
    out.append('| 会话 | 开始 | 主对话读说明书 | 派遣 | 报告 | 调度员耗时 | 调度员工具数 | 报告后核验动作 | 报告后黑话 | 加载的别的技能 |')
    for r in rows:
        kinds = ','.join(sorted({k for (_, k) in r['loads']})) or '没有'
        disp = '、'.join('%s×%d' % (t, sum(1 for d in r['dispatches'] if d[1] == t)) for t in sorted({d[1] for d in r['dispatches']})) or '没有'
        mins = ('%.1f 分钟' % r['scanner_minutes']) if r['scanner_minutes'] is not None else '-'
        jar = ('%d/%d 段' % (len(r['post_hits']), r['post_segments'])) if r['post_segments'] else '-'
        others = ','.join(sorted(set(r['other_skills']))) or '-'
        kid_tools = ('%d 次' % r['children'][-1]['tool_calls']) if r['children'] else '-'
        out.append('| …%s | %s | %s | %s | %s | %s | %s | %s 次 | %s | %s |' % (
            r['session'][-8:], fmt(r['created']), kinds, disp, r['report'], mins, kid_tools, r['verify_tools'], jar, others))
    hits = [(r['session'][-8:], t, w) for r in rows for (t, w) in r['post_hits']]
    if hits:
        out.append('')
        out.append('黑话命中明细（请人工看一眼是不是另有含义）：')
        for sid_short, t, w in hits[:40]:
            out.append('  …%s  %s  %s' % (sid_short, fmt(t), '、'.join(w)))
        if len(hits) > 40:
            out.append('  ……另有 %d 段未列出（加 --json 看全部）' % (len(hits) - 40))
    if not rows:
        out.append('| （这个范围内没有相关会话） |')
    print('\n'.join(out))


if __name__ == '__main__':
    main()
