import json
import re
import time
import urllib.error
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import answers
import config
import reading
import storage
from config import BEHIND_PROXY, HOST, PORT, ROOT

TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript",
         ".mjs": "text/javascript", ".woff2": "font/woff2"}
WEB = ROOT / "web"           # ROOT 是项目根目录
DOC_ID = re.compile(r"[a-z0-9]{1,24}")


def plain(error):
    if isinstance(error, urllib.error.HTTPError):
        return {401: "模型密钥无效。", 429: "问得太快，模型在限流，过几秒再试。"}.get(
            error.code, f"模型服务返回了错误 {error.code}。")
    if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError):
        return str(error)                    # 我们自己抛的 ValueError，消息本来就是写给学生的
    if isinstance(error, TimeoutError) or "timed out" in str(error):
        return "模型这次太慢了，再试一次。"
    return "没连上模型服务，检查网络后再试。"


class Page(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"   # 流式回答靠关连接来表示结束，不用自己写分块编码

    def send(self, status, kind, data=None, cache="no-store"):
        """发一个完整的回应。kind 是 Content-Type，比如 "text/html"。"""
        self.sent = True                      # 记住已经发过头了，出错时用（见 stream_error）
        self.send_response(status)
        # 字体文件不加 charset，其他都加 utf-8
        self.send_header("Content-Type", kind if kind.startswith("font/") else f"{kind}; charset=utf-8")
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if data:
            self.wfile.write(data)

    def reply(self, status, data):
        """发一个 JSON。"""
        self.send(status, "application/json", json.dumps(data, ensure_ascii=False).encode())

    def network(self):
        """请求从哪个网络来，用来限次。放在 Nginx 后面时，真实 IP 在 X-Forwarded-For 第一个。"""
        if BEHIND_PROXY and self.headers.get("X-Forwarded-For"):
            return self.headers["X-Forwarded-For"].split(",")[0].strip()
        return self.client_address[0]

    def body(self, most):
        """读请求体并解析 JSON。超过 most 字节直接拒绝，防止有人发一个巨大的请求把内存撑爆。"""
        size = int(self.headers.get("Content-Length") or 0)
        if size > most:
            raise storage.Refused("内容太大了。")
        return json.loads(self.rfile.read(size) or b"{}")

    def allowed(self):
        origin = self.headers.get("Origin")
        if origin and urllib.parse.urlsplit(origin).netloc != self.headers.get("Host"):
            return False
        return self.command == "GET" or self.headers.get("Content-Type") == "application/json"

    def do_GET(self):
        path = urllib.parse.unquote(self.path.split("?")[0])
        if path.startswith("/api/docs") and self.allowed():
            return self.docs(path)                       # 见 04
        file = WEB / "index.html" if path == "/" else (WEB / path.lstrip("/")).resolve()
        if file.is_file() and file.is_relative_to(WEB) and file.suffix in TYPES:
            cache = "public, max-age=604800" if "/vendor/" in path else "no-store"
            return self.send(200, TYPES[file.suffix], file.read_bytes(), cache)
        self.send(404, "text/plain", "没有这个页面".encode())

    def do_PUT(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/docs/") and self.allowed():
            return self.docs(path)
        self.send(404, "text/plain", "没有这个接口".encode())

    do_DELETE = do_PUT

    def do_POST(self):
        path = self.path.split("?")[0]
        if path not in ("/api/ask", "/api/me", "/api/read", "/api/feedback") or not self.allowed():
            return self.send(404, "text/plain", "没有这个接口".encode())
        network = self.network()
        if path == "/api/me":
            return self.me(network)                       # 见 04
        if path == "/api/feedback":
            return self.feedback(network)                 # 反馈不用同步码，也不记同步码
        code = storage.tidy_code(self.headers.get("X-Sync-Code"))
        if not storage.known(code):
            if path == "/api/read":
                return self.reply(403, {"error": "同步码不对，刷新页面再试。"})
            return self.stream_error("页面需要刷新一下，再问一次。")
        if path == "/api/read":
            return self.read(code, network)               # 见 05
        self.ask(code, network)

    def me(self, network):
        try:
            asked = storage.tidy_code(self.body(1000).get("code"))
            if asked and not storage.known(asked):
                return self.reply(404, {"error": "没有这个同步码，检查一下有没有输错。"})
            code = asked or storage.new_code(network)
        except storage.Refused as error:
            return self.reply(429, {"error": str(error)})
        return self.reply(200, {"code": code, "left": storage.left(code)})

    def feedback(self, network):
        """收一条反馈。选项只能是 storage.FEEDBACK 里列出的，没答的存空；文字去掉首尾空白，最多 500 字。"""
        try:
            request = self.body(20_000)
            if not isinstance(request, dict) or not isinstance(request.get("answers"), dict):
                raise ValueError("反馈格式不对。")
            answers = {key: request["answers"].get(key, "") for key in storage.FEEDBACK}
            if any(answers[key] != "" and answers[key] not in options for key, options in storage.FEEDBACK.items()):
                raise ValueError("反馈格式不对。")
            text = request.get("text") or ""
            if not isinstance(text, str):
                raise ValueError("反馈格式不对。")
            storage.feedback(network, answers, text.strip()[:500])
        except storage.Refused as error:
            return self.reply(429, {"error": str(error)})
        except ValueError as error:
            return self.reply(400, {"error": str(error) if not isinstance(error, json.JSONDecodeError) else "反馈格式不对。"})
        except Exception:
            return self.reply(500, {"error": "这次没存上，再试一次。"})
        self.reply(200, {"ok": True})

    def docs(self, path):
        code = storage.tidy_code(self.headers.get("X-Sync-Code"))
        if not storage.known(code):
            return self.reply(403, {"error": "同步码不对，刷新页面再试。"})
        name = path[len("/api/docs/"):]
        if path == "/api/docs" and self.command == "GET":
            # 列表：只给 id、改动时间、是否已删，不给内容，省流量
            with storage.db() as con:
                rows = con.execute("select id, edited, gone from docs where code=?", (code,)).fetchall()
            return self.reply(200, [{"id": i, "edited": e, "gone": bool(g)} for i, e, g in rows])
        if not DOC_ID.fullmatch(name):
            return self.reply(404, {"error": "没有这份内容。"})
        if self.command == "GET":
            with storage.db() as con:
                row = con.execute("select body from docs where code=? and id=? and not gone", (code, name)).fetchone()
            return self.send(200, "application/json", row[0].encode()) if row else self.reply(404, {"error": "没有这份内容。"})
        with storage.db() as con:
            had = con.execute("select edited from docs where code=? and id=?", (code, name)).fetchone()
            if self.command == "DELETE":
                # 不真删，留一个「已删除」标记，另一台电脑同步时看到它，也把自己那份删掉
                con.execute("insert or replace into docs values(?, ?, ?, 1, '')", (code, name, time.time() * 1000))
                return self.reply(200, {"ok": True})
            try:
                doc = self.body(4_000_000)
            except (ValueError, json.JSONDecodeError) as error:
                return self.reply(400, {"error": str(error) if isinstance(error, storage.Refused) else "存档格式不对。"})
            edited = doc.get("edited") if isinstance(doc, dict) else None
            if not isinstance(edited, (int, float)) or doc.get("id") != name:
                return self.reply(400, {"error": "存档格式不对。"})
            if had and had[0] > edited:
                # 服务器上那份比这次发来的还新：不覆盖，让浏览器下次同步时拿新的
                return self.reply(409, {"error": "另一台电脑上的更新。", "edited": had[0]})
            if not had and con.execute("select count(*) from docs where code=?", (code,)).fetchone()[0] >= 500:
                return self.reply(400, {"error": "存的内容太多了，删掉几份以前的再存。"})
            con.execute("insert or replace into docs values(?, ?, ?, 0, ?)", (code, name, edited, json.dumps(doc, ensure_ascii=False)))
        self.reply(200, {"ok": True})

    def ask(self, code, network):
        begun, first, written, counted = time.time(), None, 0, False
        try:
            request = self.body(400_000)
            storage.use(code, network)          # 今天的次数够不够，够就记一次；不够抛 Refused
            counted = True
            self.send(200, "application/x-ndjson")
            for piece in answers.answer(request):          # 见 03，一个一个吐出 dict
                if piece.get("t"):
                    first = first or round(time.time() - begun, 2)
                written += len(piece.get("t", ""))
                if piece.get("done"):
                    storage.spend(piece.get("tokens"))     # 记全站用了多少 token
                    piece = {**piece, "left": storage.left(code)}
                self.wfile.write((json.dumps(piece, ensure_ascii=False) + "\n").encode())
                self.wfile.flush()                         # 必须 flush，不然浏览器要等攒够一大块才收到
                if piece.get("done"):
                    self.log({k: v for k, v in piece.items() if k != "left"} |
                             {"first": first, "all": round(time.time() - begun, 2), "chars": written})
        except (BrokenPipeError, ConnectionResetError):
            pass                                           # 学生点了停或者刷新了，不用管
        except Exception as error:
            if counted and not written:
                storage.give_back(code, network)           # 一个字都没答出来，这次不算
            if not isinstance(error, storage.Refused):      # 次数用完不算故障，不记
                self.log({"error": type(error).__name__, "code": getattr(error, "code", None)})
            self.stream_error(plain(error))

    def read(self, code, network):
        try:
            request = self.body(12_000_000)
            kind = request.get("kind")
            if kind not in ("image", "url"):
                raise ValueError("读不了这种内容。")
            storage.use(code, network)                    # 读一次也算一次提问
            try:
                got = reading.read_image(request.get("data")) if kind == "image" else reading.read_url(request.get("url"))
            except Exception:
                storage.give_back(code, network)          # 没读出来，这次不算
                raise
            storage.spend(got.pop("tokens", 0))
            self.log({"kind": f"read-{kind}", "chars": len(got["text"])})
            self.reply(200, {**got, "left": storage.left(code)})
        except urllib.error.HTTPError as error:
            self.reply(502, {"error": f"读图片的模型返回了错误 {error.code}。"})
        except ValueError as error:
            self.reply(400, {"error": str(error) if not isinstance(error, json.JSONDecodeError) else "请求格式不对。"})
        except Exception:
            self.reply(502, {"error": "这次没读出来，再试一次。"})

    def stream_error(self, message):
        try:
            if not getattr(self, "sent", False):
                self.send(200, "application/x-ndjson")
            self.wfile.write((json.dumps({"error": message}, ensure_ascii=False) + "\n").encode())
        except OSError:
            pass

    def log(self, figures):
        with open(ROOT / "用时记录.jsonl", "a", encoding="utf-8") as out:
            out.write(json.dumps({"at": time.strftime("%F %T"), **figures}, ensure_ascii=False) + "\n")

    def log_message(self, *_):
        pass   # 关掉默认的每行访问日志，终端太吵


if __name__ == "__main__":
    storage.setup()                       # 建表，见 04
    print(f"打开 http://127.0.0.1:{PORT}" + ("" if config.key() else "（还没有模型密钥）"))
    ThreadingHTTPServer((HOST, PORT), Page).serve_forever()
