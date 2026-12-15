import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent   # 项目根目录


def read_local():
    """项目根目录 .env.local 里的设置，一行一个「名字=值」。没有这个文件就是空的。"""
    path, found = ROOT / ".env.local", {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if value.strip():
                found.setdefault(name.strip(), value.strip().strip("'\""))
    return found


LOCAL = read_local()


def setting(name, fallback=""):
    """一项设置：环境变量里有就用它，没有就用 .env.local 里的，都没有才用 fallback。"""
    return os.environ.get(name, "").strip() or LOCAL.get(name) or fallback


# 两家现成的，只要密钥：key 是放密钥的名字，think 是「关掉思考」的参数名（各家写法不一样，见 tuned）。
# 别的模型接口（OpenAI 兼容格式）不用改代码，在 .env.local 里写 BASE_URL、API_KEY、MODEL 就行
PROVIDERS = {
    "glm": {"base": "https://open.bigmodel.cn/api/coding/paas/v4", "key": "GLM_API_KEY",
            "clever": "glm-5.4", "ocr": "glm-5.3-flash", "patience": 30, "think": "thinking"},
    "qwen": {"base": "https://dashscope.aliyuncs.com/compatible-mode/v1", "key": "DASHSCOPE_API_KEY",
             "clever": "qwen4-max", "ocr": "qwen-vl-ocr", "patience": 25, "think": "enable_thinking"},
}
ONE = PROVIDERS.get(setting("PROVIDER", "glm"), {})   # PROVIDER 写了别的名字也行，接口地址、密钥、模型名自己填


def chat_url(base):
    """BASE_URL 写到 /v1 这样的根地址，或者写完整的 …/chat/completions，都行。"""
    base = base.strip().rstrip("/")
    return base if not base or base.endswith("/chat/completions") else base + "/chat/completions"


USE = {
    "endpoint": chat_url(setting("BASE_URL", ONE.get("base", ""))),
    "patience": ONE.get("patience", 30),
    "think": ONE.get("think", "thinking"),   # 智谱、豆包、DeepSeek 是 thinking，千问是 enable_thinking
}
THINKING = {"on": True}   # 「关思考」的参数还发不发。接口回了不认，models.post 会把它关掉
MODEL = setting("MODEL", "")
CLEVER = setting("CLEVER_MODEL", MODEL or ONE.get("clever", ""))   # 写讲解、回答、例子，也当审稿人
OCR = setting("OCR_MODEL", MODEL or ONE.get("ocr", ""))            # 读图片，没单独写就和讲解用同一个模型
LIMIT = 12000                                       # 原文最多 12,000 字

PORT = int(os.getenv("PORT", 8790))
HOST = os.getenv("HOST", "127.0.0.1")
DAILY_ASKS = int(os.getenv("DAILY_ASKS", 300))       # 每个同步码每天能问几次
PER_NETWORK = int(os.getenv("PER_NETWORK", 5))      # 同一个网络（IP）最多是上面的几倍
DAILY_TOKENS = int(os.getenv("DAILY_TOKENS", 10000000))   # 全站每天的 token 上限
DAILY_FEEDBACK = int(os.getenv("DAILY_FEEDBACK", 20))      # 同一个网络每天最多交几条反馈
BEHIND_PROXY = os.getenv("BEHIND_PROXY") == "1"     # 放在 Nginx 后面时设成 1，IP 从 X-Forwarded-For 取
STORE = Path(os.getenv("STORE", ROOT / "数据" / "存档.db"))   # 存档文件放哪


def tuned(body):
    # 思考模式一律关掉，不然开始出字要等好几秒
    if not THINKING["on"]:
        return body
    if USE["think"] == "enable_thinking":
        return {**body, "enable_thinking": False}
    return {**body, "thinking": {"type": "disabled"}}


def key():
    for name in ("API_KEY", ONE.get("key", "")):   # 通用的 API_KEY 优先，其次才是这家现成的名字
        found = setting(name)
        if found:
            return found
    return None
