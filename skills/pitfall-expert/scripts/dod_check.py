#!/usr/bin/env python3
"""dod_check.py — 踩坑报告 DoD 机检（纯标准库）。

用法：
  python3 dod_check.py <报告.md>            # 机检报告六条结构项

坑卡校验（cards/*.yaml）由引擎 loadCards 承担，见 references/card-format.md——职责分离。
机检只能证明「结构完整」，不能证明「内容真实」——证据链真伪仍需人工抽查（见 references/dod.md）。
"""
import re
import sys
from pathlib import Path

PASS = "✅ PASS"
FAIL = "❌ FAIL"

# ---------- 报告 DoD 机检 ----------

def section(text: str, num: int) -> str | None:
    """提取 '## N. ' 开头的节内容（到下一个 ## 或文末）。标题行用 [^\n]* 约束，防 re.S 吞行。"""
    m = re.search(rf"^##\s*{num}\.?[^\n]*\n(.*?)(?=^##\s|\Z)", text, re.M | re.S)
    return m.group(1).strip() if m else None


def check_report(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    failures = []

    def item(idx: int, name: str, ok: bool, detail: str = ""):
        line = f"  [{idx}] {name}: {PASS if ok else FAIL}" + (f"  ({detail})" if detail and not ok else "")
        print(line)
        if not ok:
            failures.append(idx)

    # 1. 报告头写清了「这次做了多少」（2026-11-30：从认「档位：T?」改成认语义）
    #    兼容三种写法：新模板「这次做了多少：快速过一遍/给检查清单/深审」、
    #    旧报告「档位：T0/T1/T2」、以及直接写 T0/T1/T2 的。
    #    为什么改成认多写法：用户看不懂「档位」这个词，模板已改；但历史报告还得能过检。
    depth = re.search(r"这次做了多少[:：]\s*(快速过一遍|给检查清单|深审|快扫|标准|深)", text)
    tier = re.search(r"(?:档位[:：]\s*)?T([012])\b", text)
    if depth:
        level = {"快速过一遍": "0", "快扫": "0", "给检查清单": "1", "标准": "1", "深审": "2", "深": "2"}[depth.group(1)]
    elif tier:
        level = tier.group(1)
    else:
        level = None
    is_t0 = level == "0"
    item(1, "报告头写清了这次做了多少", level is not None,
         "未找到 '这次做了多少：快速过一遍/给检查清单/深审'（旧格式 '档位：T0/T1/T2' 也可）")

    # 2. 第 0 节（T1/T2 要求；快速过一遍豁免——任务就是标题，没有前提可列）
    if is_t0:
        print("  [2] 第 0 节：快速过一遍豁免（任务即标题，低风险任务无前提可列）")
    else:
        sec0 = section(text, 0)
        item(2, "第0节 这个任务到底要什么、有什么前提", sec0 is not None, "缺 ## 0 节")

    # 3. 覆盖率（T1/T2 需 N/N 计数；快速过一遍允许只写「全部」）
    cov = re.search(r"(?:坑卡扫描|扫了多少)[^\n]*?(\d+)\s*/\s*(\d+)", text)
    if is_t0:
        cov_ok = bool(cov) or bool(re.search(r"已扫[^\n]*全部", text))
        item(3, "扫了多少（快速过一遍：声明全部扫过即可）", cov_ok, "未找到 '全部扫过' 或 'N/N' 声明")
    else:
        cov_ok = bool(cov) and cov.group(1) == cov.group(2)
        item(3, "坑卡扫描覆盖率 100%（N/N）", cov_ok,
             "未找到 '坑卡扫描 … N/N' 行，或 N<N（抽样跳过）")

    # 4. 阻断级条目：查了没有 / 怎么验 / 输了多惨（2026-11-30：认语义不认 emoji 标题）
    sec2 = section(text, 2)
    pit_count = taint_count = verifier_count = asym_count = 0
    if sec2:
        tiger_zone = re.split(r"^###?\s*[🟡🐘🐺]", sec2, maxsplit=1, flags=re.M)[0]
        pit_count = len(re.findall(r"[-*]\s*\*\*坑\*\*", tiger_zone))
        for block in re.split(r"(?=^[-*]\s*\*\*坑\*\*)", tiger_zone, flags=re.M):
            if block.startswith(("- **坑**", "* **坑**")) or "**坑**" in block.split("\n", 1)[0]:
                # 2026-11-30：三个锚点从「三态/验证器/不对称性」（内部词）改成
                # 「查了没有 / 怎么验 / 输了会多惨」（模板里用户看到的就是这三个词）。
                # 同时兼容旧报告：老写法 '三态：' / '验证器（M13）' / '不对称性' 也算。
                has_query = bool(re.search(r"(?:查了没有|三态)\*{0,2}[:：]\s*[✅✓❓?]", block))
                if has_query:
                    taint_count += 1
                if has_query and re.search(r"怎么验|验证器", block) and "判定表" in block and "执行结果" in block:
                    verifier_count += 1
                if has_query and re.search(r"输了会多惨|不对称性", block):
                    asym_count += 1
    item(4, f"阻断级条目写清了「查了没有」（{taint_count}/{pit_count}）", pit_count == taint_count,
         "存在缺少 '查了没有：✅/❓' 行的阻断级坑条目")
    item("4b", f"每条都给了「怎么验」+ 判定表 + 结果（{verifier_count}/{pit_count}）",
         pit_count == verifier_count,
         "存在缺 怎么验/判定表/执行结果 的阻断级坑条目")
    item("4c", f"每条都写了「输了会多惨」（{asym_count}/{pit_count}）", pit_count == asym_count,
         "存在缺 '输了会多惨' 行的阻断级坑条目（深审档必填）")

    # 5. 披露：T1/T2 要求 ## 3 与 ## 4 节存在；快速过一遍改为检查三种状态标记齐备
    if is_t0:
        zones_ok = all(z in text for z in ("✅", "❓", "🚫"))
        item(5, "快速过一遍：✅/❓/🚫 三种标记齐备", zones_ok,
             "缺少三种状态标记之一")
    else:
        sec3, sec4, sec5 = section(text, 3), section(text, 4), section(text, 5)
        gate_ok = bool(sec3) and bool(sec4)
        todo_ok = bool(sec5) and "动手前" in sec5
        item(5, "「还没查的部分」与「这次看不到什么」都写了", gate_ok,
             f"## 3 {'缺' if not sec3 else 'ok'} / ## 4 {'缺' if not sec4 else 'ok'}（空也须写「本节为空」+依据）")
        item("5b", "阻断待办前置（第5节含「动手前必须完成的检查」）", todo_ok,
             "## 5 缺或无 '动手前' 清单（无阻断待办也须写「无」）")
        # 2026-11-30：不再认「中间地带警报」这个内部词。这里检查的是**一致性**：
        # 报告第 0 节若自称是迁移/切换类任务，第 5 节就必须有「先在小范围试」（或旧写法的「中间地带警报」）。
        # 非该类任务不要求——所以不是恒真，也不是恒假，而是看任务类型与实际内容对不对得上。
        task_line = (sec0 or "") + (section(text, 2) or "")
        is_migration = bool(re.search(r"迁移|切换|上线|全量发布|批量删除|批量清理", task_line))
        has_midzone = bool(sec5) and ("先在小范围试" in sec5 or "中间地带警报" in sec5)
        midzone_ok = (not is_migration) or has_midzone
        item("5c", "迁移/切换类任务给了「先在小范围试」提示", midzone_ok,
             "报告是迁移/切换类任务，但第 5 节没写「先在小范围试」")

    # 6. 回写就绪（T1/T2 要求 ## 6 节；T0 仅在发现新坑时要求回写，无新坑则豁免）
    if is_t0:
        print("  [6] 第 6 节：快速过一遍豁免（仅发现新坑时要求）")
    else:
        sec6 = section(text, 6)
        item(6, "第6节 这次要回写什么", sec6 is not None, "缺 ## 6 节")

    ok = not failures
    print(f"\n{'✅ DoD 机检通过（六条结构项全过）' if ok else '❌ DoD 机检未通过：条目 ' + ','.join(map(str, failures))}")
    print("提示：机检只证结构完整，内容真实（证据链真伪/补验动作可执行性）仍需抽查。")
    return 0 if ok else 1


# ---------- main ----------

def main() -> int:
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        return 2
    return check_report(Path(args[0]))


if __name__ == "__main__":
    sys.exit(main())
