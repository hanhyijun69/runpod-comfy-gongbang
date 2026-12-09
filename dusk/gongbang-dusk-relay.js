// Dusk Studio ↔ 런팟 Comfy공방 연결기 (PC에서 켜 두는 작은 중계 프로그램)
//
// Dusk Studio는 그림 서버 주소가 "내 컴퓨터(127.0.0.1:8189)"로 정해져 있다.
// 이 프로그램이 그 자리에 앉아서, 들어온 요청에 비밀번호를 붙여 런팟 공방(8080 주소)으로 넘긴다.
//   - /api/dusk/*            → 런팟 공방의 Dusk 통로(patches/dusk_bridge.py)
//   - /api/asset_mode/...    → 런팟 쪽 경로(/api/asset/asset_mode/...)로 바꿔서(그림 받기)
//   - /?app=asset            → 런팟 공방의 에셋 화면(/asset/)으로
//   - /api/frontend-auth/status, POST /api/config 는 여기서 바로 답한다(Dusk 개조판 전용 확인·설정).
//
// 실행: Dusk연결.bat 를 더블클릭(설정 파일이 없으면 주소·비밀번호를 물어본다).
// 직접 실행: node gongbang-dusk-relay.js   (환경변수 GONGBANG_URL·GONGBANG_PASSWORD 또는 gongbang-dusk.json)
// 외부 패키지 없음. Node 18 이상 또는 Dusk Studio.exe(ELECTRON_RUN_AS_NODE=1)로 돈다.
"use strict";
const http = require("node:http"), https = require("node:https"), fs = require("node:fs"), path = require("node:path");

const PORT = Number(process.env.DUSK_COMFY_PORT) || 8189;
const CONF = path.join(__dirname, "gongbang-dusk.json");
const PASSWORD_HEADER = "x-gongbang-password";
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "trailers", "transfer-encoding", "upgrade", "host"]);

function loadConf() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONF, "utf8")); } catch {}
  let url = process.env.GONGBANG_URL || c.url || "", password = process.env.GONGBANG_PASSWORD || c.password || "";
  url = url.trim().replace(/\/+$/, "");
  if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  // 런팟 Pod ID만 넣어도 되게: abc123 → https://abc123-8080.proxy.runpod.net
  if (/^https:\/\/[a-z0-9]{8,20}$/i.test(url)) url = `${url}-8080.proxy.runpod.net`;
  if (!url || !password) {
    console.error("주소나 비밀번호가 없어요. Dusk연결.bat 를 다시 실행해서 입력해 주세요.");
    process.exit(2);
  }
  if (process.env.GONGBANG_URL || process.env.GONGBANG_PASSWORD) {
    try { fs.writeFileSync(CONF, JSON.stringify({ url, password }, null, 2)); } catch (e) { console.warn("설정 저장 실패:", e.message); }
  }
  return { url: new URL(url), password };
}
const { url: REMOTE, password: PASSWORD } = loadConf();
const lib = REMOTE.protocol === "http:" ? http : https;
const agent = new lib.Agent({ keepAlive: true, maxSockets: 16 });

const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };

// Dusk가 쓰는 경로를 런팟 공방(설정 서버 28201) 경로로
function mapPath(u) {
  if (u.pathname.startsWith("/api/asset_mode/")) return "/api/asset/" + u.pathname.slice("/api/".length) + u.search;
  return u.pathname + u.search;
}
function upstreamHeaders(req, extra = {}) {
  const h = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && k !== PASSWORD_HEADER) h[k] = v;
  h.host = REMOTE.host;
  h[PASSWORD_HEADER] = PASSWORD;
  if (h.origin) h.origin = REMOTE.origin;
  if (h.referer) h.referer = REMOTE.origin + "/";
  return Object.assign(h, extra);
}
function fixLocation(v) {
  if (typeof v !== "string") return v;
  return v.startsWith(REMOTE.origin) ? v.slice(REMOTE.origin.length) || "/" : v;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  // Dusk Studio는 이 답이 "disabled"가 아니면 '예전 판이 남아 있다'고 보고 이 포트를 끄려 한다
  if (u.pathname === "/api/frontend-auth/status") return json(res, 200, { state: "disabled", relay: true });
  // Dusk 개조판 전용 설정(Gemini Base64·Risu64 훅)은 원본 공방에 없으니 받은 척만 한다
  if (u.pathname === "/api/config" && req.method === "POST") { req.resume(); return json(res, 200, { success: true, ignored: true }); }
  if (u.pathname === "/" && u.searchParams.get("app")) { res.writeHead(302, { location: "/asset/" }); return res.end(); }

  const up = lib.request({ protocol: REMOTE.protocol, hostname: REMOTE.hostname, port: REMOTE.port || undefined, method: req.method,
    path: mapPath(u), headers: upstreamHeaders(req), agent }, (r) => {
    const h = {};
    for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k)) h[k] = k === "location" ? fixLocation(v) : v;
    // 공방은 다른 창 안에 못 들어가게(X-Frame-Options: DENY) 막아 두는데, Dusk Studio는 공방 화면을 창 안 틀(iframe)로 띄운다
    delete h["x-frame-options"];
    if (typeof h["content-security-policy"] === "string") h["content-security-policy"] = h["content-security-policy"].replace(/frame-ancestors[^;]*;?/gi, "");
    if (r.statusCode === 401 && u.pathname.startsWith("/api/")) console.warn("[연결기] 런팟이 비밀번호를 거절했어요. Dusk연결.bat --setup 으로 다시 입력해 주세요.");
    res.writeHead(r.statusCode || 502, h);
    r.pipe(res);
  });
  up.setTimeout(10 * 60e3, () => up.destroy(new Error("시간 초과")));
  up.on("error", (e) => {
    if (!res.headersSent) json(res, 502, { success: false, error: `런팟 공방에 연결하지 못했어요(${e.code || e.message}). Pod가 켜져 있는지 확인해 주세요.` });
    else res.destroy();
  });
  req.pipe(up);
});

// 공방 화면이 쓰는 웹소켓도 그대로 넘긴다
server.on("upgrade", (req, socket, head) => {
  const u = new URL(req.url, "http://127.0.0.1");
  const h = upstreamHeaders(req, { connection: "Upgrade", upgrade: req.headers.upgrade || "websocket" });
  const up = lib.request({ protocol: REMOTE.protocol, hostname: REMOTE.hostname, port: REMOTE.port || undefined, method: req.method, path: mapPath(u), headers: h });
  up.on("upgrade", (r, rsock, rhead) => {
    const lines = [`HTTP/1.1 ${r.statusCode} ${r.statusMessage}`];
    for (let i = 0; i < r.rawHeaders.length; i += 2) lines.push(`${r.rawHeaders[i]}: ${r.rawHeaders[i + 1]}`);
    socket.write(lines.join("\r\n") + "\r\n\r\n");
    if (rhead?.length) socket.write(rhead);
    if (head?.length) rsock.write(head);
    rsock.pipe(socket); socket.pipe(rsock);
    const close = () => { rsock.destroy(); socket.destroy(); };
    rsock.on("error", close); socket.on("error", close); rsock.on("close", close); socket.on("close", close);
  });
  up.on("response", (r) => { socket.end(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\n\r\n`); r.resume(); });
  up.on("error", () => socket.destroy());
  up.end();
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`\n127.0.0.1:${PORT} 자리를 이미 다른 프로그램이 쓰고 있어요.`);
    console.error("Dusk Studio의 '로컬 그림(Dusk Comfy)'이 켜져 있으면 설정 › 로컬 그림에서 끄고, 이 창을 다시 실행해 주세요.");
  } else console.error("연결기를 켜지 못했어요:", e.message);
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Dusk Studio 연결기 켜짐: 127.0.0.1:${PORT} → ${REMOTE.origin}`);
  console.log("이 창을 열어 둔 채로 Dusk Studio를 쓰세요. 끄려면 창을 닫으면 돼요.\n");
  const check = lib.request({ protocol: REMOTE.protocol, hostname: REMOTE.hostname, port: REMOTE.port || undefined, path: "/api/dusk/health", headers: { host: REMOTE.host, [PASSWORD_HEADER]: PASSWORD }, timeout: 30000 }, (r) => {
    let body = ""; r.setEncoding("utf8"); r.on("data", (d) => { body += d; });
    r.on("end", () => {
      if (r.statusCode === 200 && /"ok"\s*:\s*true/.test(body)) console.log("런팟 공방 확인: Dusk 통로 정상 ✔");
      else if (r.statusCode === 401) console.log("런팟 공방이 비밀번호를 거절했어요. Dusk연결.bat --setup 으로 다시 입력해 주세요.");
      else if (r.statusCode === 404) console.log("런팟 공방에 Dusk 통로가 없어요. Pod를 한 번 껐다 켜서(Stop → Start) 최신 패치를 받게 해 주세요.");
      else console.log(`런팟 공방 응답 ${r.statusCode}: Pod가 아직 켜지는 중일 수 있어요. 켜진 뒤에는 Dusk Studio가 알아서 다시 확인해요.`);
    });
  });
  check.on("timeout", () => check.destroy(new Error("timeout")));
  check.on("error", (e) => console.log(`런팟 공방에 아직 닿지 않아요(${e.code || e.message}). Pod가 켜져 있는지 확인해 주세요.`));
  check.end();
});
