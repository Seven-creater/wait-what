import json
import time
from concurrent.futures import ThreadPoolExecutor

from config import CLEVER, LIMIT, USE
from models import spoken, whole
from prompts import ANOTHER, ASKED, CHECK, EXAMPLE, EXPLAIN, FOLLOW, FREE


def prompt(ask):
    def text(name, limit=LIMIT):
        return str(ask.get(name) or "").strip()[:limit]
    material, lesson, question, kind = text("material"), text("lesson"), text("question", 2000), ask.get("kind")
    if kind == "explain":
        wish = f"\n\n学生的要求：{text('wish', 300)}" if text("wish") else ""
        return CLEVER, 4000, [("system", EXPLAIN), ("user", f"学习内容：\n{material}{wish}")]
    if kind == "follow":
        said = f"学习内容：\n{material}\n\n前面的讲解：\n{lesson}"
        # 右边单独问过的问答：只有学生这句话提到了右边才会带上
        recent = ask.get("recent")
        recent = [(str(p.get("q") or "").strip()[:200], str(p.get("text") or "").strip()[:800])
                  for p in (recent if isinstance(recent, list) else [])[:2] if isinstance(p, dict)]
        recent = [(q, a) for q, a in recent if q or a]
        if recent:
            said += ("\n\n下面是学生在右边单独问过的问答，只作参考。只有学生明确提到它（比如『右边』『刚才那个例子』『上面那个推导』）时才用；"
                     "否则当它不存在。『讲简单点』『再讲一遍』『没听懂』这类话，指的都是前面的讲解，不是这里。\n"
                     + "\n---\n".join(f"问：{q}\n答：{a}" for q, a in recent))
        return CLEVER, 4000, [("system", FOLLOW), ("user", f"{said}\n\n学生说：{question}")]
    quotes = [str(q).strip()[:LIMIT] for q in (ask.get("quotes") or [])[:8] if str(q).strip()]
    place = f"学习内容：\n{material}\n\n讲解：\n{lesson}"
    if quotes:
        place += "".join(f"\n\n学生选中的内容{i if len(quotes) > 1 else ''}：\n{q}" for i, q in enumerate(quotes, 1))
    history = [(str(p.get("q") or "")[:1000], str(p.get("text") or "")[:3000]) for p in (ask.get("history") or [])[-5:]]
    if kind == "example":
        if history:
            place += "\n\n这里刚才已经问过：\n" + "\n---\n".join(f"问：{q}\n答：{a}" for q, a in history)
            place += f"\n\n{ANOTHER}上面回答里的例子。"
        return CLEVER, 700, [("system", EXAMPLE + ASKED), ("user", f"{place}\n\n学生的问题：{question}")]
    if kind == "free":
        first = history[0][0] if history else question
        turns = [("system", FREE), ("user", place + "\n\n" + ("只围绕选中的内容回答。" if quotes else "他没有选内容，问的是整篇。") + f"\n\n学生说：{first}")]
        # 之前几轮按「模型答、学生问」交替接上，最后是这一次的问题
        for i, (_, said) in enumerate(history):
            turns += [("assistant", said), ("user", history[i + 1][0] if i + 1 < len(history) else question)]
        return CLEVER, 4000, turns
    raise ValueError("不认识的提问类型")


def soonest(job, count=3, enough=2, grace=1.5, limit=USE["patience"]):
    pool = ThreadPoolExecutor(count)
    runs = [pool.submit(job) for _ in range(count)]
    pool.shutdown(wait=False)
    begun, ready = time.time(), None
    while True:
        good = [r for r in runs if r.done() and not r.exception()]
        now = time.time()
        if len(good) >= enough and ready is None:
            ready = now
        if all(r.done() for r in runs) or ready and now - ready > grace or now - begun > limit:
            break
        time.sleep(0.05)
    if good:
        return [r.result() for r in good]
    raise next((r.exception() for r in runs if r.done()), TimeoutError())


def verdicts(words, count):
    """审稿结果，不管模型把列表包成什么样都能读。读不出来的一律当错。"""
    try:
        rows = json.loads(words)
        rows = rows.get("drafts", rows) if isinstance(rows, dict) else rows
        rows = [r for r in (rows.values() if isinstance(rows, dict) else rows) if isinstance(r, dict)]
    except (ValueError, AttributeError, TypeError):
        rows = []
    rows = [(str(r.get("wrong") or "").strip(), bool(r.get("same")),
             r.get("score") if isinstance(r.get("score"), (int, float)) else 0) for r in rows]
    return rows if len(rows) == count else [("没有审完", False, 0)] * count


def best_example(ask):
    model, size, turns = prompt(ask)
    complaints, tokens = [], 0
    for attempt in (1, 2):
        yield {"phase": "正在想三个例子" if attempt == 1 else "刚才的例子不够准，重新想"}
        asked = turns if not complaints else [turns[0], (turns[1][0], turns[1][1] + "\n\n之前的草稿有这些错，别再犯：\n" + "\n".join(complaints))]
        drafts = soonest(lambda: whole(model, size, asked, heat=0.9))
        yield {"phase": "正在检查例子有没有错"}
        shown = turns[1][1] + "".join(f"\n\n### 草稿 {i}\n{d}" for i, (d, _) in enumerate(drafts))
        words, spent = whole(CLEVER, 900, [("system", CHECK), ("user", shown)], heat=0, shape="json_object")
        tokens += spent + sum(used for _, used in drafts)
        found = verdicts(words, len(drafts))
        right = [i for i, (wrong, _, _) in enumerate(found) if not wrong]
        chosen = max(right, key=lambda i: (not found[i][1], found[i][2])) if right else None
        if right and (attempt == 2 or found[chosen][2] >= 6):
            yield {"t": drafts[chosen][0]}
            yield {"done": True, "kind": "example", "model": model, "tokens": tokens, "attempt": attempt, "right": len(right)}
            return
        complaints = [wrong[:200] or "例子太绕，要停下来算，换一个不用算的" for wrong, _, _ in found]
    yield {"phase": "没找到又准又巧的例子，先直接讲清楚"}
    yield from spoken({**ask, "kind": "free", "question": f"{ask.get('question') or ''}（不用例子，把中间省掉的步骤补全）"}, fallback=True)


def answer(ask):
    return best_example(ask) if ask.get("kind") == "example" else spoken(ask)
