#!/usr/bin/env python3
"""dod_check.py — 踩坑报告 DoD 机检（纯标准库）。

用法：
  python3 dod_check.py <报告.md>            # 机检报告结构项（逐条检查，不固定条数）

坑卡校验（cards/*.yaml）由引擎 loadCards 承担，见 references/card-format.md——职责分离。
机检只能证明「结构完整」，不能证明「内容真实」——证据链真伪仍需人工抽查（见 references/dod.md）。
"""
import re
import sys
from pathlib import Path

PASS = "✅ PASS"
FAIL = "❌ FAIL"

# ---------- 报告 DoD 机检 ----------

def section(text, num):
    """提取 '## N. ' 开头的节内容（到下一个 ## 或文末）。标题行用 [^\n]* 约束，防 re.S 吞行。
    节号后面必须是行尾、句点或非数字字符——防 `## 1` 误命中 `## 10`（2026-12-13 修）。"""
    m = re.search(rf"^##\s*{num}(?![0-9])\.?[^\n]*\n(.*?)(?=^##\s|\Z)", text, re.M | re.S)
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
    #    2026-12-13 修两处：
    #      a) 「判定表 + 执行结果」这两个词模板里根本没有，照模板填必挂 4b。
    #         改成认模板里真实出现的写法：先说「什么结果算成立/算不成立」，再说实际跑没跑、结果是什么。
    #         同时保留旧写法（含「判定表」「执行结果」）和更白话的等价说法。
    #      b) 🟠「埋着的雷」区块原来被算进「阻断级」——它和🔴「动手前必须处理」是两回事，模板要求分开写。
    #         现在按 🔴 与 🟡/🟠/🐘/🐺/⚪ 切块，只有 🔴 区算阻断级。
    sec2 = section(text, 2)
    pit_count = taint_count = verifier_count = asym_count = 0
    if sec2:
        # 阻断区 = 🔴 之后、下一个同级或更高的小标题之前
        m_block = re.search(r"^#{3,4}\s*[^\n]*🔴[^\n]*\n(.*?)(?=^#{1,4}\s|\Z)", sec2, re.M | re.S)
        tiger_zone = m_block.group(1) if m_block else ""
        pit_count = len(re.findall(r"[-*]\s*\*\*坑\*\*", tiger_zone))
        for block in re.split(r"(?=^[-*]\s*\*\*坑\*\*)", tiger_zone, flags=re.M):
            if block.startswith(("- **坑**", "* **坑**")) or "**坑**" in block.split("\n", 1)[0]:
                # 三个锚点：查了没有 / 怎么验 / 输了会多惨（模板里用户看到的就是这三个词）
                has_query = bool(re.search(r"(?:查了没有|三态)\*{0,2}[:：]\s*[✅✓❓?]", block))
                if has_query:
                    taint_count += 1
                # 「怎么验」这一段必须同时给出：判定标准（什么算成立/不成立）+ 实际结果（跑了没有、结果是什么）
                has_how = bool(re.search(r"怎么验|验证器|判定表", block))
                has_judge = bool(re.search(r"判定表|什么结果算|算成立|算不成立|判不出来|成立\s*[⇒→]|不成立\s*[⇒→]", block))
                has_result = bool(re.search(r"执行结果|实际跑|已跑|未执行|没跑|跑了", block))
                if has_query and has_how and has_judge and has_result:
                    verifier_count += 1
                if has_query and re.search(r"输了会多惨|不对称性|最坏", block):
                    asym_count += 1

    # 2026-12-13 修空集漏洞：pit_count == 0 时不能白拿分。
    # 没有任何阻断级条目本身是合法的（这次真没发现），但报告必须**显式写明**「本次无阻断级条目」+ 依据，
    # 否则一份三行空壳报告也能全绿——那会让机检从结构闸门退化成格式表演。
    if not is_t0 and pit_count == 0:
        explicit_none = bool(re.search(r"(本次|这次|本轮)[^。\n]{0,12}无[^。\n]{0,8}(阻断|动手前必须处理)", text))
        item(4, "阻断级条目：本次确实没有，且写明了依据", explicit_none,
             "没有阻断级条目时必须显式写「本次无阻断级条目」并给依据；空着不算合格")
        item("4b", "「怎么验」检查（无阻断级条目，跳过）", explicit_none, "同上")
        item("4c", "「输了会多惨」检查（无阻断级条目，跳过）", explicit_none, "同上")
    else:
        item(4, f"阻断级条目写清了「查了没有」（{taint_count}/{pit_count}）", pit_count == taint_count and (pit_count > 0 or is_t0),
             "存在缺少 '查了没有：✅/❓' 行的阻断级坑条目")
        item("4b", f"每条阻断级都给了判定标准和实际结果（{verifier_count}/{pit_count}）",
             pit_count == verifier_count and (pit_count > 0 or is_t0),
             "存在缺「什么算成立/不成立」或「实际跑了没有、结果是什么」的阻断级坑条目")
        item("4c", f"每条都写了「输了会多惨」（{asym_count}/{pit_count}）", pit_count == asym_count and (pit_count > 0 or is_t0),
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
    print(f"\n{'✅ DoD 机检通过（结构项全过）' if ok else '❌ DoD 机检未通过：条目 ' + ','.join(map(str, failures))}")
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
