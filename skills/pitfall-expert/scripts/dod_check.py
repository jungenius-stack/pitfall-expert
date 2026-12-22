#!/usr/bin/env python3
"""dod_check.py — 踩坑报告 DoD 机检（纯标准库，P1-A 新三门口径）。

用法：
  python3 dod_check.py <报告.md>

非 T0（给检查清单 / 深审）只保留三类格式门，任一不过即失败：
  1) 任何 `✅ 已查证` 缺命令、原样输出、时间（三件套，缺一 = 降级为没查）=> 失败；
  2) 结论区「拦 / 动手前必须处理」条目 > 3 => 失败；
  3) 结论区「没查 / 还没查的」条目 > 5 => 失败。
旧的结构/八股检查（## 0/3/4/6、怎么验、覆盖率、否证条件等）只作提示，不再阻断。
快速过一遍（T0）保留既有紧凑格式豁免，三个新门对 T0 不强制。

坑卡校验（cards/*.yaml）由引擎 loadCards 承担，见 references/card-format.md——职责分离。
机检只能证明「格式过门」，不能证明「内容真实」——证据链真伪仍需人工抽查（见 references/dod.md）。
"""
import re
import sys
from pathlib import Path

PASS = "✅ PASS"
FAIL = "❌ FAIL"

PLACEHOLDER_VALUES = {"无", "没有", "暂无", "没跑", "未跑", "未执行", "N/A", "n/a", "-", "—", "…", "..."}
DATE_RE = re.compile(r"\d{4}[-/.]\d{1,2}[-/.]\d{1,2}")


def _after_colon(line: str) -> str:
    m = re.search(r"[:：]\s*(.*)$", line)
    return m.group(1).strip() if m else ""


def _usable(value: str) -> bool:
    """值不是空、不是模板占位符 <...>、也不是「无/没跑」这类空话。"""
    v = value.strip().strip("`").strip()
    if not v:
        return False
    if re.fullmatch(r"<[^>]*>", v):
        return False
    if v in PLACEHOLDER_VALUES:
        return False
    return True


def _conclusion_field(concl: str, label_re: str):
    """取结论区某个顶层字段（`- **标签**…` 开头的行 + 后续子项），到下一个顶层加粗字段/标题/空行为止。"""
    lines = concl.splitlines()
    for i, line in enumerate(lines):
        if re.match(rf"^\s*(?:[-*+]\s+)?\*\*(?:{label_re})", line):
            block = [line]
            for nxt in lines[i + 1:]:
                if not nxt.strip():
                    break
                if re.match(r"^(?:#{1,6}\s|[-*+]\s+\*\*)", nxt):
                    break
                block.append(nxt)
            return "\n".join(block)
    return None


def _count_field_items(block: str) -> int:
    """数结论区字段里的条目：有子行就数子行（编号/项目符号），没有子行时行内值算 1 条（行内编号按个数）。"""
    if not block:
        return 0
    lines = block.splitlines()
    sub = sum(1 for line in lines[1:]
              if re.match(r"^\s*(?:\d+[.)、]|[-*•])\s+\S", line))
    if sub:
        return sub
    inline = _after_colon(lines[0])
    if not inline or inline in PLACEHOLDER_VALUES or re.fullmatch(r"<[^>]*>", inline):
        return 0
    nums = re.findall(r"(?:^|\s)\d+[.)、]\s*", inline)
    return len(nums) if nums else 1


def _evidence_block(text: str, match: re.Match) -> str:
    """取一条 ✅ 已查证 所在的条目块：本行 + 后续续行，到空行/标题/下一个加粗字段为止。"""
    start = text.rfind("\n", 0, match.start()) + 1
    line_end = text.find("\n", match.end())
    if line_end == -1:
        line_end = len(text)
    block = [text[start:line_end]]
    pos = line_end + 1
    while pos < len(text):
        nxt = text.find("\n", pos)
        if nxt == -1:
            nxt = len(text)
        line = text[pos:nxt]
        if not line.strip():
            break
        if re.match(r"^(?:#{1,6}\s|[-*+]\s+\*\*坑\*\*|\d+[.)]\s+\*\*坑\*\*|\||\s*[-*+]\s+)", line):
            break
        if re.match(r"^\s*\d+[.)]\s+", line):
            break
        block.append(line)
        pos = nxt + 1
    return "\n".join(block)


def _field_value(block: str, label_re: str):
    """在条目块里找 `标签：值`，返回去掉反引号/首尾空白后的值；找不到返回 None。"""
    m = re.search(rf"(?:{label_re})\*{{0,2}}\s*[:：]\s*([^\n；;]+)", block)
    if not m:
        return None
    return m.group(1).strip().strip("`").strip()


def _verified_evidence(text: str):
    """门 1 原料：返回 (总数, 缺件说明列表)。三件套 = 命令 + 原样输出 + 时间（日期）。"""
    verified = list(re.finditer(r"✅\s*已查证", text))
    bad = []
    for m in verified:
        blk = _evidence_block(text, m)
        cmd_val = _field_value(blk, r"(?:执行命令|查证命令|复核命令|命令)")
        out_val = _field_value(blk, r"(?:原样输出|原文输出|原文片段|原文引用|输出片段|输出)")
        time_val = _field_value(blk, r"时间")
        has_cmd = bool(cmd_val) and _usable(cmd_val)
        has_out = bool(out_val) and _usable(out_val) and not re.fullmatch(r"<[^>]*>", out_val.strip())
        has_time = bool(time_val) and bool(DATE_RE.search(time_val))
        if not (has_cmd and has_out and has_time):
            missing = [name for name, ok in (("命令", has_cmd), ("原样输出", has_out), ("时间", has_time)) if not ok]
            bad.append(f"{m.group(0)} 缺 {'/'.join(missing)}")
    return len(verified), bad


def _detect_level(text: str):
    """认「这次做了多少：快速过一遍/给检查清单/深审」或旧写法「档位：T0/T1/T2」；认不出返回 None。"""
    depth = re.search(r"这次做了多少[:：]\s*(快速过一遍|给检查清单|深审|快扫|标准|深)", text)
    tier = re.search(r"(?:档位[:：]\s*)?T([012])\b", text)
    if depth:
        return {"快速过一遍": "0", "快扫": "0", "给检查清单": "1", "标准": "1", "深审": "2", "深": "2"}[depth.group(1)]
    if tier:
        return tier.group(1)
    return None


def check_report(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    failures = []

    def item(idx, name: str, ok: bool, detail: str = ""):
        print(f"  [{idx}] {name}: {PASS if ok else FAIL}" + (f"  ({detail})" if detail and not ok else ""))
        if not ok:
            failures.append(idx)

    level = _detect_level(text)
    is_t0 = level == "0"

    if is_t0:
        # T0 既有紧凑格式豁免保持：只看档位声明、是否声明全部扫过、✅/❓/🚫 三标记；三门不强制。
        print("  [1] 报告头写清了这次做了多少: ✅ PASS  (快速过一遍)")
        print("  [2] 第 0 节：快速过一遍豁免（任务即标题，低风险任务无前提可列）")
        cov_ok = bool(re.search(r"(?:坑卡扫描|扫了多少)[^\n]*?(\d+)\s*/\s*(\d+)", text)) \
            or bool(re.search(r"已扫[^\n]*全部", text))
        item(3, "扫了多少（快速过一遍：声明全部扫过即可）", cov_ok, "未找到 '全部扫过' 或 'N/N' 声明")
        zones_ok = all(z in text for z in ("✅", "❓", "🚫"))
        item(5, "快速过一遍：✅/❓/🚫 三种标记齐备", zones_ok, "缺少三种状态标记之一")
        print("  [6] 第 6 节：快速过一遍豁免（仅发现新坑时要求）")
        print("  [门1-3] 已查证回执 / 拦 ≤3 / 没查 ≤5：快速过一遍豁免（T0 不强制）")
        ok = not failures
        print(f"\n{'✅ DoD 机检通过（结构项全过）' if ok else '❌ DoD 机检未通过：条目 ' + ','.join(map(str, failures))}")
        print("提示：机检只证结构完整，内容真实（证据链真伪/补验动作可执行性）仍需抽查。")
        return 0 if ok else 1

    # ---------- 非 T0：只保留三类格式门 ----------

    # 门 1：任何 ✅ 已查证 必须带 命令 + 原样输出 + 时间（缺一项 = 没查）
    n_verified, bad_evidence = _verified_evidence(text)
    item(1, f"每条 ✅ 已查证 都带命令+原样输出+时间（{n_verified - len(bad_evidence)}/{n_verified}）",
         not bad_evidence,
         "；".join(bad_evidence[:3]) if bad_evidence else "存在缺三件套的已查证条目")

    # 门 2 / 门 3：结论区条数上限
    concl_m = re.search(r"^##\s*结论[^\n]*\n(.*?)(?=^##\s|\Z)", text, re.M | re.S)
    concl = concl_m.group(1) if concl_m else ""
    block_field = _conclusion_field(concl, r"动手前必须处理|必须处理|阻断|拦")
    notyet_field = _conclusion_field(concl, r"还没查的|还没查|没查的|没查")
    n_block = _count_field_items(block_field)
    n_notyet = _count_field_items(notyet_field)
    item(2, f"结论区阻断/必须处理条目 ≤3（当前 {n_block}）", n_block <= 3,
         "结论区「拦 / 动手前必须处理」条目超过 3 条")
    item(3, f"结论区没查条目 ≤5（当前 {n_notyet}）", n_notyet <= 5,
         "结论区「没查 / 还没查的」条目超过 5 条")

    # 门 4（2026-12-20 本地翻车回放补）：主对话复核写「不一致」= 结论已被自己的复核推翻，
    # 必须退回补查，不能当成品交付。只抓「不一致」字样；没写复核行不在此门卡（仍按旧结构项提示）。
    review_field = _conclusion_field(concl, r"主对话复核")
    evidence_reviews = re.findall(r"^-\s*主对话复核[^\n]*", text, re.M)
    inconsistent = any("不一致" in review for review in [review_field or "", *evidence_reviews])
    item(4, "主对话复核没有写「不一致」", not inconsistent,
         "主对话复核写的是「不一致」：结论与复核冲突，须退回补查后再交付")

    # ---------- 旧结构项：仅诊断，不计失败 ----------
    print("  [诊断·不计失败] 以下旧结构项已降级为提示，不再作为非 T0 的阻断门：")
    print(f"    - 档位/这次做了多少：{'已声明 T' + level if level is not None else '未声明（不影响判定）'}")
    for num, label in ((0, "## 0 任务与前提"), (3, "## 3 还没查的部分"),
                       (4, "## 4 这次看不到什么"), (6, "## 6 这次要回写什么")):
        exists = bool(re.search(rf"^##\s*{num}(?![0-9])\.?[^\n]*\n(.*?)(?=^##\s|\Z)", text, re.M | re.S))
        print(f"    - {label}: {'存在' if exists else '缺（仅提示）'}")
    print(f"    - 结论区字段：动手前必须处理/拦={'有' if block_field is not None else '缺（仅提示）'}，"
          f"还没查的/没查={'有' if notyet_field is not None else '缺（仅提示）'}")

    ok = not failures
    print(f"\n{'✅ DoD 机检通过（三门口径全过）' if ok else '❌ DoD 机检未通过：条目 ' + ','.join(map(str, failures))}")
    print("提示：机检只证格式过门，内容真实（证据链真伪/补验动作可执行性）仍需抽查。")
    return 0 if ok else 1


def main() -> int:
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        return 2
    return check_report(Path(args[0]))


if __name__ == "__main__":
    sys.exit(main())
