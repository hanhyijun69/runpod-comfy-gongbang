// 공방 봇 만들기 ↔ 내 구독(Claude Code·Codex) 연결 프로그램
//
// 봇 만들기 웹페이지가 AI 글을 부탁하면, 이 PC에 설치되어 내 계정으로 로그인된
// 공식 Claude Code(`claude -p`)나 Codex(`codex exec`)를 그대로 실행해서 답만 돌려준다.
//   - 로그인 정보(토큰)는 읽지도, 보내지도 않는다. 공식 프로그램이 스스로 로그인한다.
//   - 이 PC 안(127.0.0.1)에서만 열리고, 봇 만들기 페이지에서 온 요청만 받는다.
//   - AI에게 도구(파일 읽기·명령 실행 등)는 하나도 주지 않는다. 글만 쓴다.
//
// 실행: 구독연결.bat 더블클릭 (또는 node subscription-relay.js)
// 외부 패키지 없음. Node 18 이상 또는 Dusk Studio.exe(ELECTRON_RUN_AS_NODE=1)로 돈다.
"use strict";
const http = require("node:http"), https = require("node:https"), fs = require("node:fs"), path = require("node:path"), os = require("node:os"), crypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");

const PORT = Number(process.env.SUB_RELAY_PORT) || 8790;
const ORIGINS = (process.env.SUB_RELAY_ORIGINS || "https://hanhyijun69.github.io,http://127.0.0.1:8792,http://localhost:8792").split(",").map((s) => s.trim()).filter(Boolean);
const TIMEOUT_MS = 10 * 60 * 1000;
const MAX_RUNNING = 4; // 답 쓰기 + 기억 기록 + 삽화 고르기 + 기사·게시글 미리 받기를 동시에
const MAX_BODY = 4 * 1024 * 1024;
const WIN = process.platform === "win32";
// 폰 연결: 클라우드플레어 임시 주소(trycloudflare)로 바깥에서 이 PC에 닿게 하고, 연결 코드로 막는다.
const TUNNEL = process.argv.includes("--phone") || process.env.SUB_RELAY_TUNNEL === "1";
const SITE = process.env.SUB_RELAY_SITE || "https://hanhyijun69.github.io/runpod-comfy-gongbang/";
const CONF = path.join(__dirname, "subscription-relay.json");
function loadToken() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONF, "utf8")); } catch {}
  if (typeof c.token === "string" && c.token.length >= 16 && !process.argv.includes("--new-code")) return c.token;
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 헷갈리는 글자(0·O·1·I) 뺌
  const bytes = crypto.randomBytes(16);
  const token = Array.from(bytes, (x) => abc[x % abc.length]).join("");
  try { fs.writeFileSync(CONF, JSON.stringify({ token }, null, 2)); } catch (e) { console.warn("코드 저장 실패:", e.message); }
  return token;
}
const TOKEN = TUNNEL ? loadToken() : null;
let tunnelHost = null;
// 틀린 코드를 자꾸 넣으면 잠시 막기
const fails = new Map();
function blocked(ip) { const f = fails.get(ip); return f && f.n >= 10 && Date.now() - f.at < 60000; }
function failed(ip) { const f = fails.get(ip) || { n: 0, at: Date.now() }; if (Date.now() - f.at > 60000) { f.n = 0; f.at = Date.now(); } f.n++; fails.set(ip, f); }
function tokenOk(req) {
  const got = Buffer.from(String(req.headers["x-relay-token"] || ""));
  const want = Buffer.from(TOKEN || "");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ---- 공식 프로그램 찾기 ----
function findExe(name) {
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  if (WIN) {
    dirs.push(path.join(home, ".local", "bin"), path.join(process.env.APPDATA || "", "npm"), path.join(process.env.LOCALAPPDATA || "", "Programs", name));
  } else {
    dirs.push(path.join(home, ".local", "bin"), path.join(home, ".claude", "local"), "/usr/local/bin", "/opt/homebrew/bin");
  }
  const exts = WIN ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const d of dirs) for (const x of exts) {
    const p = path.join(d, name + x);
    try { if (fs.statSync(p).isFile()) return p; } catch {}
  }
  return null;
}
const EXE = { claude: findExe("claude"), codex: findExe("codex") };

function versionOf(engine) {
  const exe = EXE[engine];
  if (!exe) return null;
  try {
    const shell = WIN && /\.(cmd|bat)$/i.test(exe);
    return String(execFileSync(shell ? `"${exe}"` : exe, ["--version"], { timeout: 20000, shell, windowsHide: true })).trim().split(/\r?\n/)[0];
  } catch { return null; }
}

// ---- 실행 ----
const SAFE_ARG = /^[\w.:\-\[\]\/\\ ~가-힣]*$/; // .cmd 를 셸로 돌릴 때 따옴표 안에 넣어도 안전한 글자만
function run(engine, args, input, cwd, signal, onOut) {
  return new Promise((resolve, reject) => {
    const exe = EXE[engine];
    const shell = WIN && /\.(cmd|bat)$/i.test(exe);
    if (shell && !args.every((a) => SAFE_ARG.test(a))) return reject(new Error("설정 값에 쓸 수 없는 글자가 있어요"));
    const q = (a) => (shell ? `"${a}"` : a);
    const child = spawn(q(exe), args.map(q), { cwd, shell, windowsHide: true, env: { ...process.env, NO_COLOR: "1" } });
    let out = "", err = "";
    // 폰·브라우저에서 ⏹ 멈추기를 누르면(연결이 끊기면) AI 프로그램도 같이 끝내요
    const kill = () => {
      if (WIN && child.pid) { try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); } catch {} }
      else child.kill();
    };
    if (signal) { if (signal.aborted) kill(); else signal.addEventListener("abort", kill, { once: true }); }
    const timer = setTimeout(() => { child.kill(); reject(new Error("AI 답이 10분 넘게 안 와서 멈췄어요")); }, TIMEOUT_MS);
    child.stdout.on("data", (b) => { out += b; if (onOut) onOut(String(b)); });
    child.stderr.on("data", (b) => { err += b; if (err.length > 20000) err = err.slice(-20000); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    child.stdin.on("error", () => {});
    child.stdin.end(input, "utf8");
  });
}

// 여러 차례 대화를 한 덩어리 글로
function flatten(messages) {
  const turns = messages.filter((m) => m && typeof m.text === "string");
  if (turns.length === 1) return turns[0].text;
  const lines = ["아래는 지금까지의 대화야. 마지막 [사용자] 말에 [조수]로서 답만 써.", ""];
  for (const t of turns) lines.push(t.role === "assistant" ? "[조수]" : "[사용자]", t.text, "");
  return lines.join("\n");
}

const MODEL_OK = /^[\w.\-:\[\]]{1,80}$/;
// 그림 검수용: 이미지를 같이 보낼 수 있어요 (Claude Code의 stream-json 입력에 이미지 블록으로)
const IMG_TYPES = /^image\/(png|jpeg|webp|gif)$/;
function userImageLine(text, images) {
  const content = images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.type, data: im.b64 } }));
  content.push({ type: "text", text });
  return JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
}
async function askClaude({ system, messages, model, images }, dir, signal, onDelta) {
  const sp = path.join(dir, "system.txt");
  fs.writeFileSync(sp, system || "", "utf8");
  const withImg = Array.isArray(images) && images.length > 0;
  const live = typeof onDelta === "function" || withImg;
  if (typeof onDelta !== "function") onDelta = () => {};
  const args = ["-p", ...(withImg ? ["--input-format", "stream-json"] : []), "--output-format", live ? "stream-json" : "json", ...(live ? ["--verbose", "--include-partial-messages"] : []), "--tools", "", "--no-session-persistence", "--system-prompt-file", sp];
  if (model) args.push("--model", model);
  let buf = "", last = null;
  const onOut = live ? (chunk) => {
    buf += chunk;
    let k;
    while ((k = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
      if (!line) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type === "result") last = ev;
      const e = ev.type === "stream_event" && ev.event;
      if (e && e.type === "content_block_delta" && e.delta) {
        if (e.delta.type === "text_delta" && e.delta.text) onDelta({ d: e.delta.text });
        else if (e.delta.type === "thinking_delta" && e.delta.thinking) onDelta({ think: e.delta.thinking.length });
      }
    }
  } : null;
  const r = await run("claude", args, withImg ? userImageLine(flatten(messages), images) : flatten(messages), dir, signal, onOut);
  let j = last;
  if (!j) { try { j = JSON.parse(r.out.trim().split(/\r?\n/).pop()); } catch {} }
  if (j && !j.is_error && typeof j.result === "string") return j.result;
  const why = (j && j.result) || r.err.trim() || (live ? "" : r.out.trim()) || `종료 코드 ${r.code}`;
  throw new Error("Claude Code: " + String(why).slice(0, 600));
}
async function askCodex({ system, messages, model }, dir, signal) {
  const outFile = path.join(dir, "answer.txt");
  const args = ["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--color", "never", "-C", dir, "-o", outFile];
  if (model) args.push("-m", model);
  args.push("-");
  const prompt = [
    "너는 지금 코드 작업을 하는 게 아니야. 파일을 읽거나 명령을 실행하지 말고, 아래 지시에 맞는 글만 답해.",
    "", "[지시]", system || "", "", "[요청]", flatten(messages),
  ].join("\n");
  const r = await run("codex", args, prompt, dir, signal);
  let text = "";
  try { text = fs.readFileSync(outFile, "utf8"); } catch {}
  if (r.code === 0 && text.trim()) return text;
  throw new Error("Codex: " + (r.err.trim().split(/\r?\n/).slice(-6).join(" ") || `종료 코드 ${r.code}`).slice(0, 600));
}

let running = 0;
async function chat(body, signal, onDelta) {
  const engine = body.engine === "codex" ? "codex" : "claude";
  if (!EXE[engine]) throw Object.assign(new Error(engine === "claude"
    ? "이 PC에서 Claude Code(claude)를 찾지 못했어요. 설치하고 한 번 로그인한 뒤 연결 프로그램을 다시 켜 주세요."
    : "이 PC에서 Codex(codex)를 찾지 못했어요. 설치하고 한 번 로그인한 뒤 연결 프로그램을 다시 켜 주세요."), { status: 400 });
  const model = String(body.model || "").trim();
  if (model && !MODEL_OK.test(model)) throw Object.assign(new Error("모델 이름이 이상해요"), { status: 400 });
  const messages = Array.isArray(body.messages) ? body.messages : [{ role: "user", text: String(body.user || "") }];
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 4).map((im) => ({ type: String((im && im.type) || ""), b64: String((im && im.b64) || "") })).filter((im) => IMG_TYPES.test(im.type) && /^[A-Za-z0-9+\/=]+$/.test(im.b64) && im.b64.length < 8e6);
  if (Array.isArray(body.images) && body.images.length && !images.length) throw Object.assign(new Error("그림 형식을 읽지 못했어요"), { status: 400 });
  if (images.length && engine !== "claude") throw Object.assign(new Error("그림을 보는 일은 Claude Code로만 할 수 있어요 (Codex는 안 돼요)"), { status: 400 });
  if (running >= MAX_RUNNING) throw Object.assign(new Error("이미 AI가 일하는 중이에요. 잠시 뒤 다시 해 주세요."), { status: 429 });
  running++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gongbang-sub-"));
  const started = Date.now();
  try {
    const text = engine === "claude" ? await askClaude({ system: String(body.system || ""), messages, model, images }, dir, signal, onDelta) : await askCodex({ system: String(body.system || ""), messages, model }, dir, signal);
    if (signal && signal.aborted) throw new Error("멈췄어요");
    console.log(`[${new Date().toLocaleTimeString()}] ${engine} 답 ${text.length}자 (${Math.round((Date.now() - started) / 1000)}초)`);
    return text;
  } finally {
    running--;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

// ---- 서버 ----
function allowedOrigin(o) {
  if (!o) return false;
  if (ORIGINS.includes(o)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
}
function send(req, res, status, body) {
  const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "Origin" };
  const o = req.headers.origin;
  if (allowedOrigin(o)) h["access-control-allow-origin"] = o;
  res.writeHead(status, h);
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  // 다른 이름으로 이 PC를 가리키는 수법(DNS 리바인딩) 막기
  const host = String(req.headers.host || "").replace(/:\d+$/, "");
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(host);
  // 터널로 들어온 요청: 클라우드플레어가 cf-* 머리말을 붙인다(떼어 낼 수 없음)
  const remote = TUNNEL && (!local || req.headers["cf-ray"] || req.headers["cf-connecting-ip"]);
  if (!local && !(TUNNEL && (host === tunnelHost || /\.trycloudflare\.com$/.test(host)))) { res.writeHead(403); return res.end(); }
  const origin = req.headers.origin;
  if (req.method === "OPTIONS") {
    if (!allowedOrigin(origin)) { res.writeHead(403); return res.end(); }
    res.writeHead(204, {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type, X-Relay-Token, X-Nai-Token",
      "access-control-allow-private-network": "true",
      "access-control-max-age": "600",
      vary: "Origin",
    });
    return res.end();
  }
  if (!allowedOrigin(origin)) return send(req, res, 403, { error: "봇 만들기 페이지에서만 쓸 수 있어요" });
  if (remote) {
    const ip = String(req.headers["cf-connecting-ip"] || req.socket.remoteAddress);
    if (blocked(ip)) return send(req, res, 429, { error: "코드를 너무 많이 틀렸어요. 1분 뒤 다시 해 주세요." });
    if (!tokenOk(req)) { failed(ip); return send(req, res, 401, { error: "연결 코드가 맞지 않아요. PC 창에 나온 코드를 확인해 주세요." }); }
  }
  const url = new URL(req.url, "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/health") {
    return send(req, res, 200, { ok: true, app: "gongbang-sub-relay", vision: true, claude: versionOf("claude"), codex: versionOf("codex") });
  }
  if (req.method === "POST" && url.pathname === "/chat") {
    if (!/^application\/json/i.test(req.headers["content-type"] || "")) return send(req, res, 415, { error: "JSON만 받아요" });
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
    req.on("end", async () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(req, res, 400, { error: "요청을 읽지 못했어요" }); }
      const ac = new AbortController();
      res.on("close", () => { if (!res.writableFinished) { ac.abort(); console.log(`[${new Date().toLocaleTimeString()}] 멈춤 요청 → AI 작업을 끝냈어요`); } });
      if (body.stream) {
        // 한 줄씩 실시간으로 보내요(받은 글자·생각 중). 15초마다 빈 줄로 연결이 끊기지 않게 해요
        const h = { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", vary: "Origin", "x-accel-buffering": "no" };
        if (allowedOrigin(req.headers.origin)) h["access-control-allow-origin"] = req.headers.origin;
        res.writeHead(200, h);
        const line = (o) => { if (!res.writableEnded) res.write(JSON.stringify(o) + "\n"); };
        const tick = setInterval(() => line({ tick: 1 }), 15000);
        try { line({ text: await chat(body, ac.signal, line) }); }
        catch (e) { console.warn("실패:", e.message); line({ error: e.message }); }
        finally { clearInterval(tick); res.end(); }
        return;
      }
      try { send(req, res, 200, { text: await chat(body, ac.signal) }); }
      catch (e) { console.warn("실패:", e.message); send(req, res, e.status || 502, { error: e.message }); }
    });
    return;
  }
  if (req.method === "POST" && url.pathname === "/nai") {
    // 🖼 NAI 그림: 앱이 보낸 요청을 NovelAI로 그대로 전달해요(토큰은 이번 요청에만 쓰고 저장·기록하지 않아요)
    const token = String(req.headers["x-nai-token"] || "");
    if (!token) return send(req, res, 400, { error: "NAI 토큰이 없어요" });
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
    req.on("end", async () => {
      try {
        const r = await fetch("https://image.novelai.net/ai/generate-image", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: Buffer.concat(chunks) });
        const buf = Buffer.from(await r.arrayBuffer());
        const h = { "content-type": r.ok ? "application/zip" : "text/plain; charset=utf-8", "cache-control": "no-store", vary: "Origin" };
        if (allowedOrigin(req.headers.origin)) h["access-control-allow-origin"] = req.headers.origin;
        res.writeHead(r.status, h); res.end(buf);
      } catch (e) { console.warn("NAI 실패:", e.message); send(req, res, 502, { error: "NAI에 닿지 않아요: " + e.message }); }
    });
    return;
  }
  send(req, res, 404, { error: "없는 주소예요" });
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") console.error(`${PORT}번 자리를 다른 프로그램이 쓰고 있어요. 연결 프로그램이 이미 켜져 있는지 확인해 주세요.`);
  else console.error(e.message);
  process.exit(1);
});
server.listen(PORT, "127.0.0.1", () => {
  console.log("");
  console.log("  공방 봇 만들기 ↔ 내 구독 연결 프로그램이 켜졌어요.");
  console.log(`  주소: http://127.0.0.1:${PORT}`);
  console.log(`  Claude Code: ${EXE.claude ? (versionOf("claude") || EXE.claude) : "못 찾음"}`);
  console.log(`  Codex:       ${EXE.codex ? (versionOf("codex") || EXE.codex) : "못 찾음"}`);
  console.log("  이 창을 켜 둔 동안만 봇 만들기에서 구독으로 AI를 쓸 수 있어요. 끄려면 창을 닫으세요.");
  console.log("");
  if (TUNNEL) startTunnel().catch((e) => console.error("폰 연결을 못 열었어요:", e.message));
});

// ---- 폰 연결 (cloudflared 임시 터널) ----
function fetchFile(url, dest, depth = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { "user-agent": "gongbang-sub-relay" } }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && depth < 6) { r.resume(); return resolve(fetchFile(new URL(r.headers.location, url).href, dest, depth + 1)); }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error("내려받기 실패 " + r.statusCode)); }
      const tmp = dest + ".part";
      const out = fs.createWriteStream(tmp);
      r.pipe(out);
      out.on("finish", () => out.close(() => { fs.renameSync(tmp, dest); resolve(dest); }));
      out.on("error", reject);
    }).on("error", reject);
  });
}
async function cloudflaredPath() {
  const found = findExe("cloudflared");
  if (found) return found;
  const name = WIN ? "cloudflared.exe" : "cloudflared";
  const local = path.join(__dirname, name);
  if (fs.existsSync(local)) return local;
  const asset = WIN ? "cloudflared-windows-amd64.exe" : process.platform === "darwin" ? null : "cloudflared-linux-amd64";
  if (!asset) throw new Error("맥에서는 brew install cloudflared 로 설치해 주세요");
  console.log("  폰 연결 도구(cloudflared, 클라우드플레어 공식)를 처음 한 번 내려받는 중…");
  await fetchFile(`https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`, local);
  if (!WIN) fs.chmodSync(local, 0o755);
  return local;
}
async function startTunnel() {
  const exe = await cloudflaredPath();
  const child = spawn(exe, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${PORT}`], { windowsHide: true });
  let shown = false;
  const onData = (b) => {
    const m = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (!m || shown) return;
    shown = true;
    tunnelHost = new URL(m[0]).host;
    const link = `${SITE}#sub=${encodeURIComponent(m[0])}&code=${TOKEN}`;
    console.log("");
    console.log("  ================= 폰에서 쓰기 =================");
    console.log("  아래 링크를 폰으로 보내서(카톡 나에게 보내기 등) 누르면 설정이 끝나요:");
    console.log("");
    console.log("  " + link);
    console.log("");
    console.log("  직접 넣을 때: ⚙︎ 설정 → 내 구독 (PC) → 연결 프로그램 주소 / 연결 코드");
    console.log("    주소: " + m[0]);
    console.log("    코드: " + TOKEN);
    console.log("  주소는 이 창을 켤 때마다 바뀌어요(코드는 그대로). 코드는 남에게 주지 마세요.");
    console.log("  ===============================================");
    console.log("");
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.on("exit", (code) => { tunnelHost = null; console.error(`폰 연결이 끊겼어요(코드 ${code}). 창을 닫고 다시 켜 주세요.`); });
  const stop = () => { try { child.kill(); } catch {} process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}
