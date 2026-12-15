"""看看学生留的反馈。在项目根目录运行：python3 server/feedback.py"""
import time

import storage

TITLE = {"what": "你这次用它学的是？", "smooth": "问完问题以后，接着往下读顺不顺？",
         "vs_chat": "和直接在聊天框（ChatGPT、豆包等）里问相比，你更想用哪个学？", "again": "下次学东西还会用它吗？"}


def main():
    storage.setup()                                      # 表还没建的话先建
    with storage.db() as con:
        rows = [dict(zip(storage.FEEDBACK, row)) for row in con.execute("select what, smooth, vs_chat, again from feedback")]
        notes = con.execute("select at, text from feedback where text<>'' order by at desc limit 30").fetchall()
    total = len(rows)
    print(f"一共收到 {total} 条反馈\n")
    for i, (key, options) in enumerate(storage.FEEDBACK.items(), 1):
        print(f"{i}. {TITLE[key]}")
        for option in [*options, "没答"]:
            count = sum((row[key] or "没答") == option for row in rows)
            print(f"   {option}：{count} 人" + (f"，{count / total:.1%}" if total else ""))
        print()
    print("最近的文字建议（最多 30 条，新的在前）" if notes else "还没有文字建议。")
    for at, text in notes:
        print(time.strftime("%F %T", time.localtime(at)) + "  " + text.replace("\n", "\n" + " " * 20))


if __name__ == "__main__":
    main()
