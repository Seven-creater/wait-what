import html.parser
import ipaddress
import json
import re
import socket
import urllib.error
import urllib.parse
import urllib.request

from config import OCR
from models import post
from prompts import OCR_ASK


def read_image(data):
    if not re.fullmatch(r"data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+", data or ""):
        raise ValueError("这张图片读不了，换成 PNG 或 JPG 再试。")
    body = {"model": OCR, "max_tokens": 6000, "messages": [{"role": "user", "content": [
        {"type": "image_url", "image_url": {"url": data}},
        {"type": "text", "text": OCR_ASK}]}]}
    with post(body, 90) as reply:
        got = json.load(reply)
    words = got["choices"][0]["message"]["content"].strip()
    # 模型有时把整页包进 ```latex ... ``` 里。这是要学的文字，不是代码，去掉最外面那层
    words = re.sub(r"^```[\w-]*\s*\n([\s\S]*?)\n?```$", r"\1", words).strip()
    if len(re.sub(r"\s", "", words)) < 10:
        raise ValueError("这张图片里没认出几个字，换一张清楚些的。")
    return {"text": words, "tokens": got.get("usage", {}).get("total_tokens", 0)}


FAKE_IP = ipaddress.ip_network("198.18.0.0/15")


def reachable(address):
    # Clash 之类的代理开 fake-ip 模式时，所有域名都被解析成 198.18.x.x。
    # 这一段是留给测试用的，不是内网。不放行的话，本机开着代理时所有网页都读不了
    return address.is_global or address in FAKE_IP


def public(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("只能读 http 或 https 开头的网页地址。")
    try:
        found = socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError):
        raise ValueError("找不到这个网站，检查一下地址。")
    # 一个域名可能解析出好几个地址，必须每一个都是公网的
    if not found or not all(reachable(ipaddress.ip_address(info[4][0].split("%")[0])) for info in found):
        raise ValueError("这个地址不能读。")


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None          # 不自动跳；跳转会变成 HTTPError，由下面自己处理


def read_url(url):
    url = (url or "").strip()
    opener = urllib.request.build_opener(Stay)
    for _ in range(5):                                   # 最多跳 4 次
        url = urllib.parse.quote(url, safe=":/?#[]@!$&'()*+,;=%~")   # 网址里有中文时先转码，不然直接报错
        public(url)
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (study page reader)", "Accept": "text/html,text/plain"})
        try:
            reply = opener.open(request, timeout=12)
        except urllib.error.HTTPError as error:
            if error.code in (301, 302, 303, 307, 308) and error.headers.get("Location"):
                url = urllib.parse.urljoin(url, error.headers["Location"])
                continue                                 # 下一圈会重新检查新地址
            raise ValueError(f"这个网页打不开（{error.code}）。")
        except (urllib.error.URLError, TimeoutError, OSError, UnicodeError):
            # UnicodeError：域名里有中文时，http.client 拼请求头会报英文的编码错
            raise ValueError("这个网页打不开，检查地址或者过一会儿再试。")
        with reply:
            kind = reply.headers.get_content_type()
            if kind == "application/pdf":
                raise ValueError("这是一个 PDF。先下载下来，再用「导入文件」。")
            if not kind.startswith("text/"):
                raise ValueError("这个地址不是网页，读不了。")
            raw = reply.read(3_000_000)                  # 最多读 3MB，防止被一个巨大的文件拖死
            charset = reply.headers.get_content_charset() or \
                (re.search(rb'charset=["\']?([\w-]+)', raw[:3000]) or [None, b"utf-8"])[1].decode()
        try:
            page = raw.decode(charset, errors="replace")
        except LookupError:
            page = raw.decode("utf-8", errors="replace")
        if kind == "text/plain":
            return {"title": "", "text": page.strip()}
        reader = Words()
        reader.feed(page)
        words = reader.text()
        # 标题里用「 - 」「 | 」「 _ 」「 — 」隔开的最后一段是网站名；
        # 正文里和网站名完全一样的段落（多半是网站标语）去掉，学生不用自己删
        title = re.sub(r"\s+", " ", reader.title).strip()
        at, sep = max((title.rfind(s), s) for s in (" - ", " | ", " _ ", " — "))
        name, site = (title[:at], title[at + len(sep):].strip()) if at >= 0 else (title, "")
        if site:
            parts = [p for p in words.split("\n\n") if p.strip() != site]
            # 开头三段里又短、又把网站名带在里面的，多半也是标语（比如英文维基的 From Wikipedia, the free encyclopedia）
            if len(site) >= 2:
                parts = [p for i, p in enumerate(parts)
                         if not (i < 3 and len(p.strip()) < 60 and site.lower() in p.strip().lower())]
            words = "\n\n".join(parts)
        if len(words) < 50:
            raise ValueError("这个网页里没读到正文，可能要登录或者是动态加载的。把正文复制进来吧。")
        return {"title": name, "text": words}
    raise ValueError("这个网页跳转太多次了。")


class Words(html.parser.HTMLParser):
    SKIP = {"script", "style", "noscript", "nav", "header", "footer", "aside", "form", "svg", "button", "template", "select"}
    BLOCK = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "blockquote", "tr", "div", "section",
             "article", "main", "br", "dd", "dt", "figcaption", "table", "ul", "ol"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = self.focus = 0        # 现在在几层「跳过」的标签里、几层 article/main 里
        self.titled = False
        self.title, self.all, self.main = "", [], []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag in ("article", "main"):
            self.focus += 1
        if tag == "title":
            self.titled = True
        if tag in self.BLOCK:
            self.add("\n\n")              # 块级标签前后断段

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)     # 网页标签不配对时不能变成负数
        elif tag in ("article", "main"):
            self.focus = max(0, self.focus - 1)
        if tag == "title":
            self.titled = False
        if tag in self.BLOCK:
            self.add("\n\n")

    def handle_data(self, data):
        if self.titled:
            self.title += data
        elif not self.skip:
            self.add(data)

    def add(self, words):
        self.all.append(words)
        if self.focus:
            self.main.append(words)

    def text(self):
        def tidy(parts):
            lines = (re.sub(r"[ \t\r\f\v ]+", " ", line).strip() for line in "".join(parts).split("\n\n"))
            lines = (re.sub(r"\s*\n\s*", " ", line) for line in lines)
            # 维基百科每个小标题后面的「[编辑]」不要
            return "\n\n".join(line for line in lines if line and not re.fullmatch(r"\[(编辑|編輯|edit)\]", line, re.I))
        main = tidy(self.main)
        return main if len(main) >= 200 else tidy(self.all)   # 有像样的 article/main 就只要它
