"""런팟 공개 포트 → Comfy공방 설정 화면(127.0.0.1:28201) 비밀번호 중계 서버.

Comfy공방의 설정/삽화/에셋 화면은 같은 컴퓨터(127.0.0.1)에서만 열리도록 막혀 있다.
런팟에서는 폰 브라우저가 런팟 HTTP 프록시 주소로 접속하므로, 이 서버가
  1) 비밀번호 로그인을 먼저 받고
  2) 통과한 요청만 Host/Origin 을 127.0.0.1:28201 로 바꿔 넘긴다.

환경변수
  GONGBANG_PASSWORD   필수. 로그인 비밀번호(8자 이상).
  PROXY_PORT          공개 포트(기본 8080). 런팟 템플릿의 HTTP 포트와 같아야 한다.
  UPSTREAM            기본 http://127.0.0.1:28201
  PROXY_SECRET_FILE   쿠키 서명 키 저장 위치(기본 /workspace/.gongbang_proxy_secret)

Comfy공방 venv 의 파이썬(aiohttp 포함)으로 실행한다.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import html
import os
import secrets
import sys
import time
from collections import defaultdict, deque
from pathlib import Path
from urllib.parse import quote

import aiohttp
from aiohttp import web

UPSTREAM = os.environ.get("UPSTREAM", "http://127.0.0.1:28201").rstrip("/")
UPSTREAM_HOST = UPSTREAM.split("://", 1)[1]
PROXY_PORT = int(os.environ.get("PROXY_PORT", "8080"))
PASSWORD = os.environ.get("GONGBANG_PASSWORD", "")
SECRET_FILE = Path(os.environ.get("PROXY_SECRET_FILE", "/workspace/.gongbang_proxy_secret"))
COOKIE = "gongbang_proxy"
SESSION_SECONDS = 30 * 24 * 3600
LOGIN_PATH = "/__login"
ACTIVITY_FILE = Path(os.environ.get("ACTIVITY_FILE", "/tmp/gongbang_activity"))
_last_activity = 0.0
LOGOUT_PATH = "/__logout"
# PC 프로그램(Dusk Studio 연결기 등)은 쿠키 대신 이 헤더로 비밀번호를 보낸다.
PASSWORD_HEADER = "X-Gongbang-Password"
# 다른 주소의 웹페이지(봇 만들기)가 비밀번호 헤더로 부를 수 있게 허락하는 출처. 쉼표로 여러 개.
CORS_ORIGINS = {o.strip().rstrip("/") for o in os.environ.get(
    "GONGBANG_CORS_ORIGINS", "https://hanhyijun69.github.io").split(",") if o.strip()}

# 요청/응답에서 그대로 넘기면 안 되는 홉 단위 헤더
HOP_HEADERS = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "host", "content-length",
}


def _load_secret() -> bytes:
    try:
        if SECRET_FILE.is_file():
            value = SECRET_FILE.read_bytes().strip()
            if len(value) >= 32:
                return value
        SECRET_FILE.parent.mkdir(parents=True, exist_ok=True)
        value = secrets.token_hex(32).encode()
        SECRET_FILE.write_bytes(value)
        os.chmod(SECRET_FILE, 0o600)
        return value
    except OSError as exc:
        print(f"[proxy] 서명 키 파일을 쓸 수 없어 임시 키를 사용합니다: {exc}", flush=True)
        return secrets.token_hex(32).encode()


SECRET = b""


def _password_tag() -> str:
    # 비밀번호를 바꾸면 기존 로그인 쿠키가 모두 무효가 되도록 서명에 섞는다.
    return hashlib.sha256(PASSWORD.encode()).hexdigest()[:16]


def _make_token() -> str:
    expires = str(int(time.time()) + SESSION_SECONDS)
    body = f"{expires}.{_password_tag()}"
    sig = hmac.new(SECRET, body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def _valid_token(token: str | None) -> bool:
    if not token:
        return False
    try:
        expires, tag, sig = token.split(".")
    except ValueError:
        return False
    expected = hmac.new(SECRET, f"{expires}.{tag}".encode(), hashlib.sha256).hexdigest()
    return (
        hmac.compare_digest(sig, expected)
        and hmac.compare_digest(tag, _password_tag())
        and expires.isdigit()
        and int(expires) > time.time()
    )


_failures: dict[str, deque] = defaultdict(deque)


def _mark_activity() -> None:
    """자동 종료 감시(idle_watch.sh)에 '지금 누가 쓰는 중'이라고 알린다. 30초에 한 번만 기록."""
    global _last_activity
    now = time.time()
    if now - _last_activity < 30:
        return
    _last_activity = now
    try:
        ACTIVITY_FILE.touch()
    except OSError:
        pass


def _client_ip(request: web.Request) -> str:
    # 런팟 프록시(Cloudflare) 뒤에서는 실제 IP 가 이 헤더로 들어온다.
    return (
        request.headers.get("CF-Connecting-IP")
        or request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        or (request.remote or "?")
    )


def _rate_limited(ip: str) -> bool:
    window = _failures[ip]
    now = time.time()
    while window and now - window[0] > 600:
        window.popleft()
    return len(window) >= 10  # 10분에 10회 실패하면 잠시 차단


LOGIN_HTML = """<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Comfy공방 로그인</title>
<style>
:root{{--bg:#f6f5f2;--fg:#1d1d1f;--card:#fff;--line:#d9d6cf;--accent:#9a4a6f;--err:#c0392b}}
@media (prefers-color-scheme:dark){{:root{{--bg:#141416;--fg:#ececf1;--card:#1e1e22;--line:#34343a;--accent:#c77a9c;--err:#ff7b6b}}}}
*{{box-sizing:border-box}}
body{{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);
font-family:system-ui,-apple-system,"Noto Sans KR",sans-serif;padding:16px}}
form{{width:100%;max-width:360px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px 22px}}
h1{{font-size:20px;margin:0 0 18px}}
input{{width:100%;font-size:16px;padding:12px;border-radius:10px;border:1px solid var(--line);background:transparent;color:inherit}}
button{{width:100%;margin-top:14px;font-size:16px;padding:12px;border:0;border-radius:10px;background:var(--accent);color:#fff}}
p{{color:var(--err);font-size:14px;min-height:1em;margin:10px 0 0}}
</style></head><body>
<form method="post" action="{login}">
<h1>Comfy공방</h1>
<input type="password" name="password" placeholder="비밀번호" autocomplete="current-password" autofocus required>
<input type="hidden" name="next" value="{next}">
<button type="submit">들어가기</button>
<p>{error}</p>
</form></body></html>"""


def _login_page(next_url: str, error: str = "", status: int = 200) -> web.Response:
    body = LOGIN_HTML.format(login=LOGIN_PATH, next=html.escape(next_url, quote=True), error=html.escape(error))
    return web.Response(text=body, content_type="text/html", status=status,
                        headers={"Cache-Control": "no-store"})


def _safe_next(value: str | None) -> str:
    if not value or not value.startswith("/") or value.startswith("//"):
        return "/setting/"
    return value


async def login(request: web.Request) -> web.StreamResponse:
    if request.method == "GET":
        return _login_page(_safe_next(request.query.get("next")))
    ip = _client_ip(request)
    form = await request.post()
    next_url = _safe_next(str(form.get("next", "")))
    if _rate_limited(ip):
        return _login_page(next_url, "실패가 너무 많습니다. 10분 뒤에 다시 시도하세요.", 429)
    if not hmac.compare_digest(str(form.get("password", "")).encode(), PASSWORD.encode()):
        _failures[ip].append(time.time())
        await asyncio.sleep(1)
        return _login_page(next_url, "비밀번호가 맞지 않습니다.", 401)
    _failures.pop(ip, None)
    response = web.HTTPFound(next_url)
    response.set_cookie(COOKIE, _make_token(), max_age=SESSION_SECONDS, httponly=True,
                        secure=request.secure or request.headers.get("X-Forwarded-Proto") == "https",
                        samesite="Lax", path="/")
    raise response


async def logout(request: web.Request) -> web.StreamResponse:
    response = web.HTTPFound(LOGIN_PATH)
    response.del_cookie(COOKIE, path="/")
    raise response


def _upstream_headers(request: web.Request) -> dict[str, str]:
    # 비밀번호 헤더는 원본에 넘기지 않는다.
    headers = {k: v for k, v in request.headers.items()
               if k.lower() not in HOP_HEADERS and k.lower() != PASSWORD_HEADER.lower()}
    # 원본 서버의 '로컬 전용' 검사를 통과시키는 부분. 로그인한 요청만 여기까지 온다.
    headers["Host"] = UPSTREAM_HOST
    if "Origin" in headers:
        headers["Origin"] = f"http://{UPSTREAM_HOST}"
    if "Referer" in headers:
        headers["Referer"] = f"http://{UPSTREAM_HOST}/"
    headers.pop("Sec-Fetch-Site", None)
    # 프록시 로그인 쿠키는 원본에 넘기지 않는다.
    cookie = request.headers.get("Cookie")
    if cookie:
        kept = "; ".join(p for p in cookie.split("; ") if not p.startswith(COOKIE + "="))
        if kept:
            headers["Cookie"] = kept
        else:
            headers.pop("Cookie", None)
    for key in list(headers):
        if key.lower() in {"x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "x-real-ip"}:
            headers.pop(key)
        # 런팟 프록시(Cloudflare)는 응답을 압축하면서 ETag 를 약한 ETag(W/"...")로 바꾼다.
        # 브라우저가 그 값을 If-Match 로 돌려보내면 원본의 설정 저장이 '다른 창에서 변경됨'(409)으로
        # 실패해 "설정을 불러오지 못했습니다"가 뜬다. 원본이 준 강한 ETag 형태로 되돌린다.
        elif key.lower() in {"if-match", "if-none-match"}:
            headers[key] = ", ".join(
                v.strip()[2:] if v.strip().startswith("W/") else v.strip()
                for v in headers[key].split(",")
            )
    return headers


async def _proxy_websocket(request: web.Request, session: aiohttp.ClientSession) -> web.StreamResponse:
    client_ws = web.WebSocketResponse(autoping=True, max_msg_size=0)
    await client_ws.prepare(request)
    headers = _upstream_headers(request)
    for key in list(headers):
        if key.lower().startswith("sec-websocket"):
            headers.pop(key)
    url = UPSTREAM + str(request.rel_url)  # aiohttp 는 http:// 주소로도 웹소켓 연결을 연다
    try:
        async with session.ws_connect(url, headers=headers, max_msg_size=0, autoping=True) as upstream_ws:
            async def pump(src, dst):
                async for msg in src:
                    if msg.type == aiohttp.WSMsgType.TEXT:
                        await dst.send_str(msg.data)
                    elif msg.type == aiohttp.WSMsgType.BINARY:
                        await dst.send_bytes(msg.data)
                    else:
                        break
            tasks = [asyncio.create_task(pump(client_ws, upstream_ws)),
                     asyncio.create_task(pump(upstream_ws, client_ws))]
            _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
    except aiohttp.ClientError as exc:
        print(f"[proxy] 웹소켓 중계 실패: {request.rel_url} {exc}", flush=True)
    finally:
        await client_ws.close()
    return client_ws


def _header_login(request: web.Request) -> bool | None:
    """비밀번호 헤더가 없으면 None, 있으면 맞는지(틀리면 실패 횟수에 넣는다)."""
    given = request.headers.get(PASSWORD_HEADER)
    if given is None:
        return None
    ip = _client_ip(request)
    if _rate_limited(ip):
        return False
    if hmac.compare_digest(given.encode(), PASSWORD.encode()):
        return True
    _failures[ip].append(time.time())
    return False


def _cors_origin(request: web.Request) -> str | None:
    origin = (request.headers.get("Origin") or "").rstrip("/")
    return origin if origin in CORS_ORIGINS else None


@web.middleware
async def cors(request: web.Request, handler):
    """허락한 출처에서 오는 요청만: 사전 확인(OPTIONS)에 답하고 응답에 허락 헤더를 붙인다.
    쿠키는 받지 않는다(credentials 없음) — 비밀번호 헤더로만 들어온다."""
    origin = _cors_origin(request)
    if origin and request.method == "OPTIONS" and request.headers.get("Access-Control-Request-Method"):
        return web.Response(status=204, headers={
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": f"{PASSWORD_HEADER}, Content-Type, X-Comfy-Settings, X-Comfy-Settings-Schema",
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
        })
    if origin:
        request["cors_origin"] = origin
    try:
        response = await handler(request)
    except web.HTTPException as exc:
        response = exc
    if origin and not response.prepared:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    if isinstance(response, web.HTTPException):
        raise response
    return response


async def proxy(request: web.Request) -> web.StreamResponse:
    if request.get("cors_origin") and request.headers.get(PASSWORD_HEADER) is None:
        # 다른 출처에서는 쿠키 로그인을 쓰지 않는다
        return web.json_response({"error": "비밀번호가 필요합니다."}, status=401)
    by_header = _header_login(request)
    if by_header is False:
        await asyncio.sleep(1)
        return web.json_response({"error": "비밀번호가 맞지 않습니다."}, status=401)
    if not by_header and not _valid_token(request.cookies.get(COOKIE)):
        accept = request.headers.get("Accept", "")
        if request.method == "GET" and "text/html" in accept:
            raise web.HTTPFound(f"{LOGIN_PATH}?next={quote(str(request.rel_url), safe='/?=&')}")
        return web.json_response({"error": "로그인이 필요합니다."}, status=401)

    _mark_activity()
    session: aiohttp.ClientSession = request.app["session"]
    if request.headers.get("Upgrade", "").lower() == "websocket":
        return await _proxy_websocket(request, session)

    data = request.content if request.body_exists else None
    try:
        async with session.request(
            request.method, UPSTREAM + str(request.rel_url),
            headers=_upstream_headers(request), data=data,
            allow_redirects=False, auto_decompress=False,
        ) as upstream:
            response = web.StreamResponse(status=upstream.status, reason=upstream.reason)
            for key, value in upstream.headers.items():
                lower = key.lower()
                if lower in HOP_HEADERS or lower.startswith("access-control-"):
                    continue
                if lower == "location":
                    value = value.replace(UPSTREAM, "")
                response.headers.add(key, value)
            if upstream.headers.get("Content-Length") and "Content-Encoding" not in upstream.headers:
                response.content_length = int(upstream.headers["Content-Length"])
            if request.get("cors_origin"):  # 스트리밍 응답은 미들웨어보다 먼저 보내지므로 여기서 붙인다
                response.headers["Access-Control-Allow-Origin"] = request["cors_origin"]
                response.headers["Vary"] = "Origin"
            await response.prepare(request)
            async for chunk in upstream.content.iter_any():
                await response.write(chunk)
            await response.write_eof()
            return response
    except aiohttp.ClientConnectorError:
        return web.Response(
            status=503, content_type="text/html",
            text="<meta charset=utf-8><meta name=viewport content='width=device-width'>"
                 "<p style='font:16px system-ui;padding:16px'>Comfy공방이 아직 켜지는 중입니다. "
                 "잠시 뒤 새로고침하세요. (처음 실행은 몇 분 걸립니다)</p>",
        )
    except (ConnectionResetError, asyncio.CancelledError):
        raise


async def _on_startup(app: web.Application) -> None:
    app["session"] = aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=None, sock_connect=10),
        cookie_jar=aiohttp.DummyCookieJar(),
    )


async def _on_cleanup(app: web.Application) -> None:
    await app["session"].close()


def main() -> None:
    global SECRET
    if len(PASSWORD) < 8:
        print("[proxy] GONGBANG_PASSWORD 환경변수(8자 이상)를 설정해야 합니다. 중계 서버를 켜지 않습니다.", flush=True)
        sys.exit(2)
    SECRET = _load_secret()
    app = web.Application(client_max_size=2 * 1024**3, middlewares=[cors])
    app.router.add_route("*", LOGIN_PATH, login)
    app.router.add_get(LOGOUT_PATH, logout)
    app.router.add_route("*", "/{tail:.*}", proxy)
    app.on_startup.append(_on_startup)
    app.on_cleanup.append(_on_cleanup)
    print(f"[proxy] 0.0.0.0:{PROXY_PORT} → {UPSTREAM} (비밀번호 로그인)", flush=True)
    web.run_app(app, host="0.0.0.0", port=PROXY_PORT, access_log=None, print=None)


if __name__ == "__main__":
    main()
