import json
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager

from config import DAILY_ASKS, DAILY_FEEDBACK, DAILY_TOKENS, PER_NETWORK, STORE

SCHEMA = """create table if not exists codes(code text primary key, made real);
create table if not exists docs(code text, id text, edited real, gone int default 0, body text, primary key(code, id));
create table if not exists used(who text, day text, asks int default 0, made int default 0, primary key(who, day));
create table if not exists spent(day text primary key, tokens int default 0);
create table if not exists feedback(at real, what text, smooth text, vs_chat text, again text, text text, network text);"""

# 反馈的四道题和各自的选项。服务器只收这些选项，没答的存空。顺序也是打印统计时的顺序
FEEDBACK = {"what": ["课程资料", "论文或技术文档", "面试题", "其他"],
            "smooth": ["很顺", "还行", "不顺"],
            "vs_chat": ["停一下", "差不多", "聊天框"],
            "again": ["会", "看情况", "不会"]}


def setup():
    STORE.parent.mkdir(parents=True, exist_ok=True)
    with db() as con:
        con.executescript(SCHEMA)
        con.execute("pragma journal_mode=wal")


@contextmanager
def db():
    con = sqlite3.connect(STORE, timeout=10)
    try:
        with con:          # 正常结束自动提交，出错自动回滚
            yield con
    finally:
        con.close()


LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"   # 去掉了 0 O 1 I L 这些容易看错的


class Refused(ValueError):
    """要原样告诉学生的拒绝理由，比如次数用完了。"""


def today():
    return time.strftime("%F")                 # "2026-12-12"


def tidy_code(code):
    """学生手输的码，不管有没有横线、大小写，都整理成 XXXX-XXXX-XXXX-XXXX。"""
    code = re.sub(r"[^0-9A-Z]", "", str(code or "").upper())
    return "-".join(code[at:at + 4] for at in range(0, len(code), 4))


def known(code):
    with db() as con:
        return bool(code) and con.execute("select 1 from codes where code=?", (code,)).fetchone() is not None


def new_code(network):
    """发一个新码。同一个网络一天最多发 5 × PER_NETWORK 个，防止有人不停新开码来绕过次数限制。"""
    day = today()
    with db() as con:
        con.execute("insert or ignore into used(who, day) values(?, ?)", (f"n:{network}", day))
        if con.execute("select made from used where who=? and day=?", (f"n:{network}", day)).fetchone()[0] >= 5 * PER_NETWORK:
            raise Refused("这个网络今天新开的页面太多了，明天再来。")
        con.execute("update used set made=made+1 where who=? and day=?", (f"n:{network}", day))
        code = "-".join("".join(secrets.choice(LETTERS) for _ in range(4)) for _ in range(4))
        con.execute("insert into codes values(?, ?)", (code, time.time()))
    return code


def use(code, network):
    """记一次。任何一道闸到了，就抛 Refused，并且不记。"""
    day = today()
    with db() as con:
        if (con.execute("select tokens from spent where day=?", (day,)).fetchone() or [0])[0] >= DAILY_TOKENS:
            raise Refused("今天整个网站的额度用完了，明天再来。")
        for who, cap, why in ((f"c:{code}", DAILY_ASKS, f"今天的提问次数用完了（每天 {DAILY_ASKS} 次），明天再来。"),
                              (f"n:{network}", DAILY_ASKS * PER_NETWORK, "这个网络今天问得太多了，明天再来。")):
            con.execute("insert or ignore into used(who, day) values(?, ?)", (who, day))
            if con.execute("select asks from used where who=? and day=?", (who, day)).fetchone()[0] >= cap:
                raise Refused(why)
        for who in (f"c:{code}", f"n:{network}"):
            con.execute("update used set asks=asks+1 where who=? and day=?", (who, day))


def give_back(code, network):
    """模型一个字都没答出来就出错了，这次不算。"""
    with db() as con:
        for who in (f"c:{code}", f"n:{network}"):
            con.execute("update used set asks=max(0, asks-1) where who=? and day=?", (who, today()))


def spend(tokens):
    with db() as con:
        con.execute("insert or ignore into spent(day) values(?)", (today(),))
        con.execute("update spent set tokens=tokens+? where day=?", (int(tokens or 0), today()))


def left(code):
    with db() as con:
        row = con.execute("select asks from used where who=? and day=?", (f"c:{code}", today())).fetchone() or (0,)
    return {"asks": max(0, DAILY_ASKS - row[0])}


def feedback(network, answers, text):
    """存一条反馈。不记同步码，也不记学习内容。同一个网络一天最多 DAILY_FEEDBACK 条，多了抛 Refused。"""
    dawn = time.mktime(time.strptime(today(), "%Y-%m-%d"))   # 今天零点，at 是 1970 年到现在的秒数
    with db() as con:
        if con.execute("select count(*) from feedback where network=? and at>=?", (network, dawn)).fetchone()[0] >= DAILY_FEEDBACK:
            raise Refused("今天提交得太多了，明天再来。")
        con.execute("insert into feedback(at, what, smooth, vs_chat, again, text, network) values(?, ?, ?, ?, ?, ?, ?)",
                    (time.time(), *(answers[key] for key in FEEDBACK), text, network))
