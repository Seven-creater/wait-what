import json
import time
import urllib.error
import urllib.request

from config import THINKING, USE, key, tuned


def post(body, patience=None):
    secret = key()
    if not secret:
        raise ValueError("没找到模型密钥。在项目文件夹里建一个 .env.local，写上 API_KEY=你的密钥，再重启。")
    if not USE["endpoint"]:
        raise ValueError("还没填模型接口的地址。在 .env.local 里写上 BASE_URL=接口地址，再重启。")
    if not body.get("model"):
        raise ValueError("还没填模型名。在 .env.local 里写上 MODEL=模型名，再重启。")
    for wait in (1, 3, 0):                       # 限流时等 1 秒、3 秒再试，第三次还不行就放弃
        request = urllib.request.Request(USE["endpoint"], json.dumps(tuned(body)).encode(),
                                         {"Authorization": f"Bearer {secret}", "Content-Type": "application/json"})
        try:
            return urllib.request.urlopen(request, timeout=patience or USE["patience"])
        except urllib.error.HTTPError as error:
            said = error.read().decode("utf-8", "replace")
            if error.code == 400 and THINKING["on"] and USE["think"] in said:
                THINKING["on"] = False       # 这家接口不认「关思考」的参数：去掉它重发，以后也都不发
                continue
            if "1113" in said or "余额" in said or "Arrearage" in said:
                # 账户没钱也返回 429，和限流同一个码。必须先认出来，等多久都没用，不要重试
                raise ValueError("模型账户余额不足或没有可用的资源包，充值后再试。")
            if error.code != 429 or not wait:
                raise
            time.sleep(wait)


def call(model, size, turns, *, stream=False, heat=0.4, shape=None, patience=None):
    """turns 是 [(角色, 内容), ...]。size 是最多写多少 token。shape="json_object" 让模型只输出 JSON。"""
    body = {"model": model, "max_tokens": size, "temperature": heat,
            "messages": [{"role": role, "content": words} for role, words in turns]}
    if stream:
        body.update(stream=True, stream_options={"include_usage": True})
    if shape:
        body["response_format"] = {"type": shape}
    return post(body, patience)


def whole(*args, **options):
    """不流式，等全部写完再返回 (文字, token 数)。举例子的草稿和审稿用它。"""
    with call(*args, **options) as reply:
        got = json.load(reply)
    return got["choices"][0]["message"]["content"].strip(), got["usage"]["total_tokens"]


def spoken(ask, **extra):
    from answers import prompt     # prompt 在 answers.py 里，两个文件互相要用，这里现用现拿
    model, size, turns = prompt(ask)
    figures = {"kind": ask.get("kind"), "model": model, **extra}
    with call(model, size, turns, stream=True) as reply:
        for raw in reply:
            line = raw.decode("utf-8").strip()
            if not line.startswith("data:") or line.endswith("[DONE]"):
                continue
            part = json.loads(line[5:])
            if part.get("usage"):
                figures["tokens"] = part["usage"]["total_tokens"]
            for choice in part.get("choices") or []:
                words = choice["delta"].get("content")
                if words:
                    yield {"t": words}
                if choice.get("finish_reason") == "length":
                    figures["cut"] = True            # 写到上限被截断了，记下来
    yield {"done": True, **figures}
