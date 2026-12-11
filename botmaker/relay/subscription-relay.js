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
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { spawn, execFileSync } = require("node:child_process");

const PORT = Number(process.env.SUB_RELAY_PORT) || 8790;
const ORIGINS = (process.env.SUB_RELAY_ORIGINS || "https://hanhyijun69.github.io").split(",").map((s) => s.trim()).filter(Boolean);
const TIMEOUT_MS = 10 * 60 * 1000;
const MAX_RUNNING = 2;
const MAX_BODY = 4 * 1024 * 1024;
const WIN = process.platform === "win32";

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
function run(engine, args, input, cwd) {
  return new Promise((resolve, reject) => {
    const exe = EXE[engine];
    const shell = WIN && /\.(cmd|bat)$/i.test(exe);
    if (shell && !args.every((a) => SAFE_ARG.test(a))) return reject(new Error("설정 값에 쓸 수 없는 글자가 있어요"));
    const q = (a) => (shell ? `"${a}"` : a);
    const child = spawn(q(exe), args.map(q), { cwd, shell, windowsHide: true, env: { ...process.env, NO_COLOR: "1" } });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("AI 답이 10분 넘게 안 와서 멈췄어요")); }, TIMEOUT_MS);
    child.stdout.on("data", (b) => { out += b; });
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
async function askClaude({ system, messages, model }, dir) {
  const sp = path.join(dir, "system.txt");
  fs.writeFileSync(sp, system || "", "utf8");
  const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--system-prompt-file", sp];
  if (model) args.push("--model", model);
  const r = await run("claude", args, flatten(messages), dir);
  let j = null;
  try { j = JSON.parse(r.out.trim().split(/\r?\n/).pop()); } catch {}
  if (j && !j.is_error && typeof j.result === "string") return j.result;
  const why = (j && j.result) || r.err.trim() || r.out.trim() || `종료 코드 ${r.code}`;
  throw new Error("Claude Code: " + why.slice(0, 600));
}
async function askCodex({ system, messages, model }, dir) {
  const outFile = path.join(dir, "answer.txt");
  const args = ["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--color", "never", "-C", dir, "-o", outFile];
  if (model) args.push("-m", model);
  args.push("-");
  const prompt = [
    "너는 지금 코드 작업을 하는 게 아니야. 파일을 읽거나 명령을 실행하지 말고, 아래 지시에 맞는 글만 답해.",
    "", "[지시]", system || "", "", "[요청]", flatten(messages),
  ].join("\n");
  const r = await run("codex", args, prompt, dir);
  let text = "";
  try { text = fs.readFileSync(outFile, "utf8"); } catch {}
  if (r.code === 0 && text.trim()) return text;
  throw new Error("Codex: " + (r.err.trim().split(/\r?\n/).slice(-6).join(" ") || `종료 코드 ${r.code}`).slice(0, 600));
}

let running = 0;
async function chat(body) {
  const engine = body.engine === "codex" ? "codex" : "claude";
  if (!EXE[engine]) throw Object.assign(new Error(engine === "claude"
    ? "이 PC에서 Claude Code(claude)를 찾지 못했어요. 설치하고 한 번 로그인한 뒤 연결 프로그램을 다시 켜 주세요."
    : "이 PC에서 Codex(codex)를 찾지 못했어요. 설치하고 한 번 로그인한 뒤 연결 프로그램을 다시 켜 주세요."), { status: 400 });
  const model = String(body.model || "").trim();
  if (model && !MODEL_OK.test(model)) throw Object.assign(new Error("모델 이름이 이상해요"), { status: 400 });
  const messages = Array.isArray(body.messages) ? body.messages : [{ role: "user", text: String(body.user || "") }];
  if (running >= MAX_RUNNING) throw Object.assign(new Error("이미 AI가 일하는 중이에요. 잠시 뒤 다시 해 주세요."), { status: 429 });
  running++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gongbang-sub-"));
  const started = Date.now();
  try {
    const text = engine === "claude" ? await askClaude({ system: String(body.system || ""), messages, model }, dir) : await askCodex({ system: String(body.system || ""), messages, model }, dir);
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
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) { res.writeHead(403); return res.end(); }
  const origin = req.headers.origin;
  if (req.method === "OPTIONS") {
    if (!allowedOrigin(origin)) { res.writeHead(403); return res.end(); }
    res.writeHead(204, {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type",
      "access-control-allow-private-network": "true",
      "access-control-max-age": "600",
      vary: "Origin",
    });
    return res.end();
  }
  if (!allowedOrigin(origin)) return send(req, res, 403, { error: "봇 만들기 페이지에서만 쓸 수 있어요" });
  const url = new URL(req.url, "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/health") {
    return send(req, res, 200, { ok: true, app: "gongbang-sub-relay", claude: versionOf("claude"), codex: versionOf("codex") });
  }
  if (req.method === "POST" && url.pathname === "/chat") {
    if (!/^application\/json/i.test(req.headers["content-type"] || "")) return send(req, res, 415, { error: "JSON만 받아요" });
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
    req.on("end", async () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(req, res, 400, { error: "요청을 읽지 못했어요" }); }
      try { send(req, res, 200, { text: await chat(body) }); }
      catch (e) { console.warn("실패:", e.message); send(req, res, e.status || 502, { error: e.message }); }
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
});
