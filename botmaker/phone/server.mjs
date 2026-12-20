// 📱 공방 폰 서버 (Termux에서 돌아요)
//
// 하는 일
//  1) 봇 만들기 앱 화면(이 파일이 들어 있는 앱 폴더)을 http://127.0.0.1:8792/ 로 띄워요.
//  2) 봇·그림·플레이 이야기·설정을 폰 안(~/gongbang-data)에 저장해요.
//     앱이 예전에 수파베이스에 부탁하던 말(/rest/v1/rpc/bm_*)에 똑같이 대답해서, 앱은 주소만 바꾸면 돼요.
//  3) 수파베이스는 '우편함'으로만 써요:
//     - Claude가 고친 봇·그림이 우편함(botmaker_mail)에 오면 가져와 합치고, 잘 들어간 걸 확인한 뒤 지워요.
//     - 봇 글만(그림·이야기 빼고) 거울(botmaker_mirror)에 올려 둬서, 폰이 꺼져 있어도 Claude가 읽을 수 있어요.
//     - PC가 폰에 닿는 임시 주소(클라우드플레어 터널)를 적어 둬요(botmaker_kv 'phoneUrl').
//  4) 매일 새벽 3시 스냅샷(7일치) + 폰 다운로드 폴더에 백업 zip + (설정했으면) 구글 드라이브 주 1회.
//
// 외부 패키지 없음. Node 18 이상. 실행: node server.mjs  (보통은 Termux 명령 `gongbang` 이 켜 줘요)
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = process.env.GB_APP_DIR || path.resolve(HERE, '..');
const DATA = process.env.GB_DATA || path.join(os.homedir(), 'gongbang-data');
const PORT = Number(process.env.GB_PORT) || 8792;
const HOST = process.env.GB_HOST || '127.0.0.1';
const MAX_BODY = 200 * 1024 * 1024;
const now = () => Date.now();
const log = (...a) => console.log(new Date().toLocaleString('ko-KR', { hour12: false }), ...a);

// 합치기·이야기 고치기 규칙은 앱과 똑같은 코드를 써요 (cloud.js 는 다른 파일을 안 불러요)
const { merge3, playApply } = await import(pathToFileURL(path.join(APP_DIR, 'cloud.js')).href);

// ---------- 설정 ----------
// ~/gongbang-data/config.json: { code, mail: { url, key }, tunnel: true, backupDir, drive: 'gdrive:공방백업' }
const CONF_FILE = path.join(DATA, 'config.json');
fs.mkdirSync(DATA, { recursive: true });
let conf = {};
try { conf = JSON.parse(fs.readFileSync(CONF_FILE, 'utf8')); } catch {}
if (!conf.code || conf.code.length < 16) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  conf.code = Array.from(crypto.randomBytes(16), (x) => abc[x % abc.length]).join('');
  fs.writeFileSync(CONF_FILE, JSON.stringify(conf, null, 2));
}
const CODE = conf.code;
const MAIL = conf.mail && conf.mail.url && conf.mail.key ? conf.mail : null; // 수파베이스(우편함). 우편함 코드는 conf.mail.code 또는 같은 코드
const MAIL_CODE = (MAIL && MAIL.code) || CODE;

// ---------- 저장소 ----------
const D = (...p) => path.join(DATA, ...p);
for (const d of ['bots', 'plays', 'kv', 'blobs', 'files', 'history', 'snaps', 'claude-kept', 'secrets']) fs.mkdirSync(D(d), { recursive: true });
const safe = (s) => String(s).replace(/[^\w.-]+/g, (m) => '_' + Buffer.from(m).toString('hex')).slice(0, 180);
async function readJson(f, dflt = null) { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return dflt; } }
async function writeJson(f, v) {
  const tmp = f + '.tmp-' + process.pid;
  await fsp.writeFile(tmp, JSON.stringify(v));
  await fsp.rename(tmp, f);
}
// 쓰기는 한 줄로 차례차례 (폰·PC·우편함이 동시에 써도 서로 덮지 않게)
let chain = Promise.resolve();
const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

// 목록은 메모리에 들고 있어요 (이야기 파일은 커서 목록 볼 때마다 읽지 않게)
const botMeta = new Map(); // id → {id,name,updated,edited_by,deleted}
const playMeta = new Map(); // id → {id,bot_id,title,turns,updated,deleted}
async function loadMeta() {
  for (const f of await fsp.readdir(D('bots'))) {
    if (!f.endsWith('.json')) continue;
    const r = await readJson(D('bots', f));
    if (r && r.id) botMeta.set(r.id, { id: r.id, name: r.name || '', updated: r.updated || 0, edited_by: r.edited_by || 'app', deleted: !!r.deleted });
  }
  for (const f of await fsp.readdir(D('plays'))) {
    if (!f.endsWith('.json')) continue;
    const r = await readJson(D('plays', f));
    if (r && r.id) playMeta.set(r.id, { id: r.id, bot_id: r.bot_id, title: r.title || '', turns: r.turns || 0, updated: r.updated || 0, deleted: !!r.deleted });
  }
}
const botFile = (id) => D('bots', safe(id) + '.json');
const playFile = (id) => D('plays', safe(id) + '.json');
// 🔑 비밀값(NAI 토큰 등): 폰 안 secrets/ 에만. 백업·스냅샷·수파베이스·드라이브에 안 들어가요
const SECRET_KEYS = new Set(['naiToken']);
const secretFile = (k) => D('secrets', safe(k) + '.json');
const kvFile = (k) => D('kv', safe(k) + '.json');
const blobIdx = (group) => D('blobs', safe(group) + '.json');

// 봇이 바뀔 때마다 그 모습을 history 에 남겨요 (Claude 가 '이 버전을 보고 고쳤어요' 하면 기준으로 찾게). 14일·봇당 60개까지.
async function keepHistory(id, row) {
  if (!row || row.deleted) return;
  const dir = D('history', safe(id));
  await fsp.mkdir(dir, { recursive: true });
  await writeJson(path.join(dir, row.updated + '.json'), row.data);
  const fs_ = (await fsp.readdir(dir)).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(b) - parseInt(a));
  for (const f of fs_.slice(60)) await fsp.rm(path.join(dir, f), { force: true });
  for (const f of fs_.slice(5)) if (now() - parseInt(f) > 14 * 86400000) await fsp.rm(path.join(dir, f), { force: true });
}
async function historyAt(id, updated) { return readJson(D('history', safe(id), Number(updated) + '.json')); }

// 그림 파일: 내용(sha256)으로 이름 지어 한 번만 저장
async function putFile(buf) {
  const h = crypto.createHash('sha256').update(buf).digest('hex');
  const f = D('files', h.slice(0, 2), h);
  if (!fs.existsSync(f)) {
    await fsp.mkdir(path.dirname(f), { recursive: true });
    await fsp.writeFile(f + '.tmp', buf);
    await fsp.rename(f + '.tmp', f);
  }
  return h;
}
const fileOf = (h) => D('files', h.slice(0, 2), h);

let botsChangedAt = 0; // 거울 올리기 신호
const touchBots = () => { botsChangedAt = now(); scheduleMirror(); };

// ---------- 앱이 부르는 함수들 (수파베이스 bm_* 와 같은 이름·같은 대답) ----------
const fns = {
  async bm_list() { return [...botMeta.values()]; },
  async bm_get({ p_id }) {
    const r = await readJson(botFile(p_id));
    if (!r) return null;
    const idx = (await readJson(blobIdx(p_id))) || {};
    return { data: r.data, updated: r.updated, edited_by: r.edited_by, blobs: Object.entries(idx).map(([key, x]) => ({ key, size: x.size })) };
  },
  bm_put({ p_id, p_name, p_updated, p_data }) {
    return serial(async () => {
      const cur = botMeta.get(p_id);
      if (cur && cur.updated > p_updated) return null; // 더 새것이 있으면 안 덮어요 (수파베이스와 같은 규칙)
      const row = { id: p_id, name: p_name || '', updated: p_updated, edited_by: 'app', deleted: false, data: p_data };
      await writeJson(botFile(p_id), row);
      botMeta.set(p_id, { id: p_id, name: row.name, updated: row.updated, edited_by: 'app', deleted: false });
      await keepHistory(p_id, row);
      touchBots();
      return null;
    });
  },
  bm_delete({ p_id, p_updated }) {
    return serial(async () => {
      const row = { id: p_id, name: (botMeta.get(p_id) || {}).name || '', updated: p_updated, edited_by: 'app', deleted: true, data: {} };
      await writeJson(botFile(p_id), row);
      botMeta.set(p_id, { id: p_id, name: row.name, updated: p_updated, edited_by: 'app', deleted: true });
      await fsp.rm(blobIdx(p_id), { force: true });
      touchBots();
      return null;
    });
  },
  async bm_blob_get({ p_id, p_key }) {
    const idx = (await readJson(blobIdx(p_id))) || {};
    const x = idx[p_key];
    if (!x) return null;
    try { return { type: x.type, b64: (await fsp.readFile(fileOf(x.hash))).toString('base64') }; } catch { return null; }
  },
  bm_blob_put({ p_id, p_key, p_type, p_b64 }) {
    const buf = Buffer.from(p_b64 || '', 'base64');
    return serial(async () => {
      const hash = await putFile(buf);
      const idx = (await readJson(blobIdx(p_id))) || {};
      idx[p_key] = { type: p_type || '', size: buf.length, hash, put_at: now() };
      await writeJson(blobIdx(p_id), idx);
      return null;
    });
  },
  bm_blob_keep({ p_id, p_keys }) {
    return serial(async () => {
      const keep = new Set(p_keys || []);
      const idx = (await readJson(blobIdx(p_id))) || {};
      let n = 0;
      for (const [k, x] of Object.entries(idx)) if (!keep.has(k) && now() - (x.put_at || 0) > 30 * 60000) { delete idx[k]; n++; }
      if (n) await writeJson(blobIdx(p_id), idx);
      return null;
    });
  },
  async bm_blob_list({ p_id }) {
    const idx = (await readJson(blobIdx(p_id))) || {};
    return Object.keys(idx).sort().map((key) => ({ key, type: idx[key].type, size: idx[key].size }));
  },
  async bm_play_list({ p_bot }) { return [...playMeta.values()].filter((p) => p.bot_id === p_bot).map(({ bot_id, ...r }) => r); },
  async bm_play_get({ p_id }) {
    const r = await readJson(playFile(p_id));
    return r && !r.deleted ? { data: r.data, updated: r.updated } : null;
  },
  bm_play_put({ p_id, p_bot, p_title, p_turns, p_updated, p_data }) {
    return serial(async () => {
      const cur = playMeta.get(p_id);
      if (cur && (cur.updated > p_updated || cur.deleted)) return false;
      const row = { id: p_id, bot_id: p_bot, title: p_title || '', turns: p_turns || 0, updated: p_updated, deleted: false, data: p_data };
      await writeJson(playFile(p_id), row);
      playMeta.set(p_id, { id: p_id, bot_id: p_bot, title: row.title, turns: row.turns, updated: p_updated, deleted: false });
      return true;
    });
  },
  bm_play_patch({ p_id, p_bot, p_title, p_turns, p_base, p_updated, p_ops }) {
    return serial(async () => {
      if (!Array.isArray(p_ops)) return false;
      const cur = playMeta.get(p_id);
      if (!cur || cur.deleted || cur.updated !== p_base || p_updated < cur.updated) return false;
      const r = await readJson(playFile(p_id));
      if (!r) return false;
      let d;
      try {
        for (const op of p_ops) if (!Array.isArray(op.p) || !op.p.length) return false;
        d = playApply(r.data, p_ops);
      } catch { return false; }
      const row = { ...r, bot_id: p_bot, title: p_title || '', turns: p_turns || 0, updated: p_updated, data: d };
      await writeJson(playFile(p_id), row);
      playMeta.set(p_id, { id: p_id, bot_id: p_bot, title: row.title, turns: row.turns, updated: p_updated, deleted: false });
      return true;
    });
  },
  bm_play_delete({ p_id, p_updated }) {
    return serial(async () => {
      const cur = playMeta.get(p_id);
      const row = { id: p_id, bot_id: cur ? cur.bot_id : '', title: cur ? cur.title : '', turns: 0, updated: p_updated, deleted: true, data: {} };
      await writeJson(playFile(p_id), row);
      playMeta.set(p_id, { id: p_id, bot_id: row.bot_id, title: row.title, turns: 0, updated: p_updated, deleted: true });
      await fsp.rm(blobIdx('play:' + p_id), { force: true });
      return null;
    });
  },
  async bm_kv_get({ p_key }) {
    if (REMOTE_KV.has(p_key) && MAIL) return mailRpc('bm_kv_get', { p_key });
    const r = await readJson(kvFile(p_key));
    return r ? { data: r.data, updated: r.updated } : null;
  },
  bm_kv_put({ p_key, p_updated, p_data }) {
    if (REMOTE_KV.has(p_key) && MAIL) return mailRpc('bm_kv_put', { p_key, p_updated, p_data });
    return serial(async () => {
      const r = await readJson(kvFile(p_key));
      if (!r || r.updated <= p_updated) await writeJson(kvFile(p_key), { key: p_key, updated: p_updated, data: p_data });
      return null;
    });
  },
  // 🔑 비밀값 (코드가 맞아야만, 폰에만 저장). 앱이 폰·PC에서 같은 NAI 토큰을 쓰게 해요
  async bm_secret_get({ p_key }) {
    if (!SECRET_KEYS.has(p_key)) return null;
    const r = await readJson(secretFile(p_key));
    return r ? { data: r.data, updated: r.updated } : null;
  },
  bm_secret_put({ p_key, p_updated, p_data }) {
    if (!SECRET_KEYS.has(p_key)) return null;
    return serial(async () => {
      const r = await readJson(secretFile(p_key));
      if (!r || r.updated <= p_updated) { await writeJson(secretFile(p_key), { key: p_key, updated: p_updated, data: p_data }); try { await fsp.chmod(secretFile(p_key), 0o600); } catch {} }
      return null;
    });
  },
  // 🛟 백업 (폰 안 스냅샷)
  async bm_backup_status() {
    const s = await snapList();
    const days = s.filter((x) => /^d-/.test(x.label));
    return { last: days.length ? Math.max(...days.map((x) => x.at)) : null, count: days.length, phone: true, zip: (await readJson(D('backup-state.json'), {})) };
  },
  async bm_backup_list() {
    const nowBots = await botSummaries(null);
    const snaps = [];
    for (const sn of await snapList()) snaps.push({ label: sn.label, at: sn.at, bots: await botSummaries(sn.label) });
    return { now: nowBots, snaps };
  },
  bm_backup_restore({ p_label, p_bot, p_what }) { return restore(p_label, p_bot, p_what); },
  // 우편함 쪽 (수파베이스) 그대로 넘겨요: Claude 고치는 중 표시
  async bm_locks() { return MAIL ? mailRpc('bm_locks', {}) : []; },
  async bm_phone_status() { return phoneStatus(); },
};
// 이 키들은 모든 기기·Claude·런팟 함수가 같이 보는 값이라 수파베이스에 그대로 둬요 (작아요)
const REMOTE_KV = new Set(['gongbangUrl', 'pod']);

// ---------- 스냅샷 (매일 새벽 3시, 7일치) ----------
async function snapList() {
  const out = [];
  for (const label of await fsp.readdir(D('snaps')).catch(() => [])) {
    const m = await readJson(D('snaps', label, 'meta.json'));
    if (m) out.push({ label, at: m.at });
  }
  return out.sort((a, b) => b.at - a.at);
}
async function botSummaries(label) {
  const base = label ? D('snaps', label) : DATA;
  const out = [];
  const plays = [];
  for (const f of await fsp.readdir(path.join(base, 'plays')).catch(() => [])) {
    const r = await readJson(path.join(base, 'plays', f));
    if (r && !r.deleted) plays.push({ bot: r.bot_id, turns: r.turns || 0 });
  }
  for (const f of await fsp.readdir(path.join(base, 'bots')).catch(() => [])) {
    const r = await readJson(path.join(base, 'bots', f));
    if (!r || r.deleted) continue;
    const mine = plays.filter((p) => p.bot === r.id);
    out.push({ id: r.id, name: r.name, lore: ((r.data && r.data.lore) || []).length, images: ((r.data && r.data.images) || []).length, plays: mine.length, turns: mine.reduce((a, p) => a + p.turns, 0) });
  }
  return out;
}
async function copyDir(src, dst) {
  await fsp.mkdir(dst, { recursive: true });
  for (const f of await fsp.readdir(src).catch(() => [])) if (f.endsWith('.json')) await fsp.copyFile(path.join(src, f), path.join(dst, f));
}
function takeSnapshot(label) {
  return serial(async () => {
    const dir = D('snaps', label);
    await fsp.rm(dir, { recursive: true, force: true });
    for (const d of ['bots', 'plays', 'kv', 'blobs']) await copyDir(D(d), path.join(dir, d));
    await writeJson(path.join(dir, 'meta.json'), { at: now() });
    // 오래된 것 정리: 매일 7개, 되살리기 직전 5개 (이름 붙인 건 안 지워요)
    const all = await snapList();
    for (const [re, keep] of [[/^d-/, 7], [/^pre-restore-/, 5]]) for (const s of all.filter((x) => re.test(x.label)).slice(keep)) await fsp.rm(D('snaps', s.label), { recursive: true, force: true });
    return label;
  });
}
async function restore(label, botId, what) {
  const dir = D('snaps', label);
  if (!fs.existsSync(path.join(dir, 'meta.json'))) throw new Error('그 백업이 없어요');
  await takeSnapshot('pre-restore-' + new Date().toISOString().replace(/[:.]/g, '-'));
  return serial(async () => {
    const t = now();
    if (what === 'bot') {
      const r = await readJson(path.join(dir, 'bots', safe(botId) + '.json'));
      if (!r) throw new Error('그 백업에 이 봇이 없어요');
      const row = { ...r, updated: t, edited_by: 'restore', deleted: false };
      await writeJson(botFile(botId), row);
      botMeta.set(botId, { id: botId, name: row.name, updated: t, edited_by: 'restore', deleted: false });
      const idx = await readJson(path.join(dir, 'blobs', safe(botId) + '.json'));
      if (idx) { for (const x of Object.values(idx)) x.put_at = t; await writeJson(blobIdx(botId), idx); }
      await keepHistory(botId, row);
      touchBots();
      return true;
    }
    let n = 0;
    for (const f of await fsp.readdir(path.join(dir, 'plays')).catch(() => [])) {
      const r = await readJson(path.join(dir, 'plays', f));
      if (!r || r.deleted || r.bot_id !== botId) continue;
      const row = { ...r, updated: t };
      await writeJson(playFile(r.id), row);
      playMeta.set(r.id, { id: r.id, bot_id: r.bot_id, title: r.title, turns: r.turns, updated: t, deleted: false });
      const idx = await readJson(path.join(dir, 'blobs', safe('play:' + r.id) + '.json'));
      if (idx) await writeJson(blobIdx('play:' + r.id), idx);
      n++;
    }
    return n;
  });
}
// 어떤 목록(지금·스냅샷)도 안 쓰는 그림 파일 지우기 (하루 지난 것만)
async function gcFiles() {
  const used = new Set();
  const scan = async (dir) => { for (const f of await fsp.readdir(dir).catch(() => [])) { const idx = await readJson(path.join(dir, f)); if (idx) for (const x of Object.values(idx)) used.add(x.hash); } };
  await scan(D('blobs'));
  for (const s of await snapList()) await scan(D('snaps', s.label, 'blobs'));
  let n = 0;
  for (const sub of await fsp.readdir(D('files')).catch(() => [])) {
    for (const h of await fsp.readdir(D('files', sub)).catch(() => [])) {
      if (used.has(h)) continue;
      const f = D('files', sub, h);
      const st = await fsp.stat(f).catch(() => null);
      if (st && now() - st.mtimeMs > 86400000) { await fsp.rm(f, { force: true }); n++; }
    }
  }
  if (n) log(`🧹 안 쓰는 그림 파일 ${n}개 정리`);
}

// ---------- 백업 zip (앱의 💾 내 기기 백업과 같은 모양 → 앱에서 그대로 되살릴 수 있어요) ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
async function writeZip(file, build) {
  const fd = await fsp.open(file + '.tmp', 'w');
  let off = 0; const central = [];
  const w = async (b) => { await fd.write(b); off += b.length; };
  const add = async (name, buf) => {
    const nm = Buffer.from(name), crc = crc32(buf);
    if (off > 0xe0000000) throw new Error('백업이 너무 커요');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(33, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(buf.length, 18); lh.writeUInt32LE(buf.length, 22); lh.writeUInt16LE(nm.length, 26);
    central.push({ nm, crc, size: buf.length, off });
    await w(lh); await w(nm); await w(buf);
  };
  await build(add);
  let size = 0; const start = off;
  for (const e of central) {
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(33, 14);
    cd.writeUInt32LE(e.crc, 16); cd.writeUInt32LE(e.size, 20); cd.writeUInt32LE(e.size, 24); cd.writeUInt16LE(e.nm.length, 28); cd.writeUInt32LE(e.off, 42);
    await w(cd); await w(e.nm); size += 46 + e.nm.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(start, 16);
  await w(end);
  await fd.close();
  await fsp.rename(file + '.tmp', file);
  return off;
}
const extOf = (type) => { const m = /^(?:image|audio|video)\/([\w.+-]+)/.exec(type || ''); return (m ? m[1].replace('jpeg', 'jpg').replace('+xml', '') : 'bin').slice(0, 5); };
const zsafe = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 80);
async function backupZip(dir) {
  await fsp.mkdir(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, `gongbang-backup-${day}.zip`);
  const man = { format: 'gongbang-backup', v: 1, at: now(), images: true, bots: [], plays: [], kv: [], from: 'phone' };
  const bytes = await writeZip(file, async (add) => {
    const blobs = async (group, zdir) => {
      const idx = (await readJson(blobIdx(group))) || {};
      const out = []; let n = 0;
      for (const key of Object.keys(idx).sort()) {
        const x = idx[key];
        const buf = await fsp.readFile(fileOf(x.hash)).catch(() => null);
        if (!buf) { out.push({ key, type: x.type, size: x.size, file: null }); continue; }
        const f = `${zdir}/${n++}.${extOf(x.type)}`;
        await add(f, buf);
        out.push({ key, type: x.type, size: buf.length, file: f });
      }
      return out;
    };
    for (const b of [...botMeta.values()].filter((x) => !x.deleted)) {
      const r = await readJson(botFile(b.id));
      if (!r) continue;
      const bl = await blobs(b.id, `bots/${zsafe(b.id)}`);
      const f = `bots/${zsafe(b.id)}.json`;
      await add(f, Buffer.from(JSON.stringify({ id: b.id, name: b.name, updated: r.updated, edited_by: r.edited_by, data: r.data, blobs: bl })));
      man.bots.push({ id: b.id, name: b.name, updated: r.updated, file: f, images: bl.length, lore: ((r.data && r.data.lore) || []).length });
      for (const p of [...playMeta.values()].filter((x) => !x.deleted && x.bot_id === b.id)) {
        const pr = await readJson(playFile(p.id));
        if (!pr) continue;
        const pb = await blobs('play:' + p.id, `plays/${zsafe(p.id)}`);
        const pf = `plays/${zsafe(p.id)}.json`;
        await add(pf, Buffer.from(JSON.stringify({ id: p.id, bot: b.id, title: p.title, turns: p.turns, updated: pr.updated, data: pr.data, blobs: pb })));
        man.plays.push({ id: p.id, bot: b.id, title: p.title, turns: p.turns, updated: pr.updated, file: pf, images: pb.length });
      }
    }
    const k = await readJson(kvFile('playPrompt'));
    if (k) { await add('kv/playPrompt.json', Buffer.from(JSON.stringify({ data: k.data, updated: k.updated }))); man.kv.push({ key: 'playPrompt', updated: k.updated, file: 'kv/playPrompt.json' }); }
    man.warnings = [];
    await add('gongbang-backup.json', Buffer.from(JSON.stringify(man)));
    await add('읽어보세요.txt', Buffer.from('공방 폰 서버가 만든 백업 파일이에요.\n앱의 ⚙ 설정 → 💾 내 기기 백업 → "백업 파일에서 되살리기"로 되살려요.\n비밀번호·키는 안 들어 있어요.\n'));
  });
  // 7개만 남겨요
  const old = (await fsp.readdir(dir)).filter((f) => /^gongbang-backup-\d{4}-\d\d-\d\d\.zip$/.test(f)).sort().reverse();
  for (const f of old.slice(7)) await fsp.rm(path.join(dir, f), { force: true });
  return { file, bytes };
}
const backupDir = () => conf.backupDir || path.join(os.homedir(), 'storage', 'downloads', '공방백업');
async function dailyBackup(force) {
  const st = (await readJson(D('backup-state.json'), {})) || {};
  const label = 'd-' + new Date().toISOString().slice(0, 10);
  if (!force && fs.existsSync(D('snaps', label, 'meta.json')) && st.zipAt && now() - st.zipAt < 20 * 3600e3) return st;
  await takeSnapshot(label);
  log('🛟 스냅샷', label);
  try {
    const dir = backupDir();
    if (fs.existsSync(path.dirname(dir))) { const z = await backupZip(dir); st.zipAt = now(); st.zipFile = z.file; st.zipBytes = z.bytes; log('💾 백업 zip', z.file, Math.round(z.bytes / 1e6) + 'MB'); }
    else st.zipError = '다운로드 폴더가 없어요 (termux-setup-storage 를 한 번 해 주세요)';
  } catch (e) { st.zipError = e.message; log('💾 백업 zip 실패', e.message); }
  // 구글 드라이브 (rclone 리모트를 설정해 뒀으면 주 1회)
  if (conf.drive && st.zipFile && (!st.driveAt || now() - st.driveAt > 6.5 * 86400000 || force)) {
    const r = spawnSync('rclone', ['copy', st.zipFile, conf.drive], { encoding: 'utf8', timeout: 30 * 60000 });
    if (r.status === 0) { st.driveAt = now(); st.driveError = null; spawnSync('rclone', ['delete', '--min-age', '35d', conf.drive], { timeout: 10 * 60000 }); log('☁️ 구글 드라이브에 올림'); }
    else { st.driveError = (r.stderr || r.error && r.error.message || '실패').slice(-300); log('☁️ 구글 드라이브 실패', st.driveError); }
  }
  await writeJson(D('backup-state.json'), st);
  gcFiles().catch(() => {});
  return st;
}
function scheduleDaily() {
  // 다음 새벽 3시(폰 시각)에. 켜 둔 시각이 3시를 지났는데 오늘 것이 없으면 5분 뒤에.
  const d = new Date(); const next = new Date(d); next.setHours(3, 0, 0, 0); if (next <= d) next.setDate(next.getDate() + 1);
  setTimeout(() => { dailyBackup().catch((e) => log('백업 실패', e.message)).finally(scheduleDaily); }, next - d);
}

// ---------- 우편함 (수파베이스) ----------
async function mailRpc(fn, args) {
  if (!MAIL) throw new Error('우편함(수파베이스) 설정이 없어요');
  const res = await fetch(MAIL.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: MAIL.key, Authorization: 'Bearer ' + MAIL.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_code: MAIL_CODE, ...args }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`우편함 ${fn} 오류 ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const status = { mail: { at: 0, ok: null, msg: '' }, mirror: { at: 0, ok: null, msg: '' }, tunnel: { url: null, msg: '' }, applied: [] };
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));

// 편지 하나 처리. 돌려주는 값: 짧은 설명 (실패하면 throw → 편지는 그대로 남아 다음에 다시)
async function applyMail(m) {
  const files = async (group) => {
    for (const f of m.files || []) {
      const r = await mailRpc('bm_mail_file', { p_mail: m.id, p_key: f.key });
      if (!r || !r.b64) throw new Error('그림 ' + f.key + ' 을 못 받았어요');
      const buf = Buffer.from(r.b64, 'base64');
      if (f.size && buf.length !== Number(f.size)) throw new Error('그림 ' + f.key + ' 크기가 달라요');
      await fns.bm_blob_put({ p_id: group, p_key: f.key, p_type: r.type, p_b64: r.b64 });
    }
  };
  if (m.kind === 'bot' || m.kind === 'bot_new') {
    const id = m.bot_id;
    await files(id); // 그림 먼저 (글이 가리키기 전에 있어야 해요)
    return serial(async () => {
      const cur = await readJson(botFile(id));
      const claude = m.data;
      if (!claude || typeof claude !== 'object') throw new Error('편지에 봇 내용이 없어요');
      let merged, how;
      if (!cur || cur.deleted) { merged = claude; how = '새로 넣음'; }
      else {
        const base = m.base != null ? (m.base === cur.updated ? cur.data : await historyAt(id, m.base)) : null;
        if (base) { merged = merge3(base, cur.data, claude); how = m.base === cur.updated ? '그대로 받음' : '합침'; }
        else {
          // 기준 버전을 못 찾으면: 지금 폰 것을 기준 삼아 Claude가 바꾼 곳만 덮어쓰는 대신, 같은 칸은 폰 것을 남겨요
          merged = merge3(undefined, cur.data, claude); how = '기준 없이 합침';
        }
        if (canon(merged) !== canon(claude)) await writeJson(D('claude-kept', `${safe(id)}-${now()}.json`), { mail: m.id, base: m.base, data: claude });
      }
      merged.id = id;
      const t = Math.max(now(), cur ? cur.updated + 1 : 0);
      const row = { id, name: merged.name || (cur && cur.name) || '', updated: t, edited_by: 'claude', deleted: false, data: merged };
      await writeJson(botFile(id), row);
      // 확인: 다시 읽어서 같은지
      const back = await readJson(botFile(id));
      if (!back || back.updated !== t || canon(back.data) !== canon(merged)) throw new Error('저장 확인 실패');
      botMeta.set(id, { id, name: row.name, updated: t, edited_by: 'claude', deleted: false });
      await keepHistory(id, row);
      touchBots();
      return `${row.name || id}: ${how}`;
    });
  }
  if (m.kind === 'bot_delete') { await fns.bm_delete({ p_id: m.bot_id, p_updated: now() }); return `${m.bot_id}: 지움`; }
  if (m.kind === 'play') {
    // Claude 가 고친 이야기 (기준 updated 가 같을 때만. 그 사이 이어 썼으면 안 덮고 알려요)
    const cur = playMeta.get(m.play_id);
    await files('play:' + m.play_id);
    if (cur && m.base != null && cur.updated !== m.base) {
      await writeJson(D('claude-kept', `play-${safe(m.play_id)}-${now()}.json`), { mail: m.id, base: m.base, data: m.data });
      await sendToClaude('note', { bot: cur.bot_id, play: m.play_id, data: { error: '이야기가 그 사이 바뀌어서 안 덮었어요. 다시 받아서 고쳐 주세요', updated: cur.updated } });
      return `이야기 ${m.play_id}: 그 사이 바뀌어서 보류`;
    }
    const t = Math.max(now(), cur ? cur.updated + 1 : 0);
    const d = { ...(m.data || {}), updated: t };
    const ok = await fns.bm_play_put({ p_id: m.play_id, p_bot: d.botId || (cur && cur.bot_id) || m.bot_id, p_title: d.title || (cur && cur.title) || '', p_turns: ((d.snap && d.snap.message) || []).length, p_updated: t, p_data: d });
    if (!ok) throw new Error('이야기 저장 실패');
    return `이야기 ${m.play_id}: 고침 받음`;
  }
  if (m.kind === 'want_play') {
    const r = await readJson(playFile(m.play_id));
    await sendToClaude('play', { bot: r && r.bot_id, play: m.play_id, base: r && r.updated, data: r && !r.deleted ? r.data : null });
    return `이야기 ${m.play_id}: 보냄`;
  }
  if (m.kind === 'want_bot_images') {
    // Claude 가 그림을 봐야 할 때: 요청한 키들만 보내요
    const keys = (m.data && m.data.keys) || [];
    const send = [];
    for (const k of keys.slice(0, 40)) { const r = await fns.bm_blob_get({ p_id: m.bot_id, p_key: k }); if (r) send.push({ key: k, type: r.type, b64: r.b64 }); }
    await sendToClaude('images', { bot: m.bot_id, data: { keys: send.map((x) => x.key) }, files: send });
    return `그림 ${send.length}장 보냄`;
  }
  if (m.kind === 'ping') { await sendToClaude('pong', { data: { at: now(), bots: botMeta.size, plays: playMeta.size } }); return '응답함'; }
  throw new Error('모르는 편지 종류: ' + m.kind);
}
async function sendToClaude(kind, { bot = null, play = null, base = null, data = null, files = [] }) {
  return mailRpc('bm_mail_send', { p_kind: kind, p_bot: bot, p_play: play, p_base: base, p_data: data, p_files: files });
}
let mailBusy = false;
async function checkMail() {
  if (!MAIL || mailBusy) return;
  mailBusy = true;
  try {
    const list = (await mailRpc('bm_mail_take', {})) || [];
    for (const m of list) {
      try {
        const msg = await applyMail(m);
        await mailRpc('bm_mail_done', { p_id: m.id, p_result: msg });
        status.applied.unshift({ at: now(), id: m.id, kind: m.kind, msg });
        status.applied = status.applied.slice(0, 20);
        log('📬', m.kind, msg);
      } catch (e) {
        log('📬 편지 처리 실패', m.id, e.message);
        await mailRpc('bm_mail_fail', { p_id: m.id, p_error: String(e.message).slice(0, 300) }).catch(() => {});
      }
    }
    status.mail = { at: now(), ok: true, msg: list.length ? `${list.length}통 처리` : '' };
  } catch (e) { status.mail = { at: now(), ok: false, msg: e.message }; }
  finally { mailBusy = false; }
}
// 거울: 봇 글을 그대로(그림 자리는 {__blob} 표시만) 올려요. 바뀐 봇만.
let mirrorTimer = null, mirrorBusy = false;
function scheduleMirror() { if (!MAIL) return; clearTimeout(mirrorTimer); mirrorTimer = setTimeout(syncMirror, 15000); }
async function syncMirror() {
  if (!MAIL || mirrorBusy) return;
  mirrorBusy = true;
  try {
    const remote = new Map(((await mailRpc('bm_mirror_list', {})) || []).map((r) => [r.id, r]));
    let n = 0;
    for (const b of botMeta.values()) {
      const r = remote.get(b.id);
      if (r && Number(r.updated) === b.updated && !!r.deleted === b.deleted) continue;
      const row = await readJson(botFile(b.id));
      if (!row) continue;
      await mailRpc('bm_mirror_put', { p_id: b.id, p_name: b.name, p_updated: b.updated, p_edited_by: b.edited_by, p_deleted: b.deleted, p_data: b.deleted ? {} : row.data });
      n++;
    }
    status.mirror = { at: now(), ok: true, msg: n ? `${n}개 올림` : '' };
  } catch (e) { status.mirror = { at: now(), ok: false, msg: e.message }; scheduleMirror(); }
  finally { mirrorBusy = false; }
}

// ---------- PC용 터널 (클라우드플레어 임시 주소) ----------
let tunnelProc = null;
function startTunnel() {
  if (!conf.tunnel || process.env.GB_NO_TUNNEL) return;
  const bin = process.env.GB_CLOUDFLARED || 'cloudflared';
  try { tunnelProc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { status.tunnel.msg = 'cloudflared 를 못 켰어요: ' + e.message; return; }
  const onData = (buf) => {
    const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && m[0] !== status.tunnel.url) {
      status.tunnel.url = m[0];
      log('🌐 PC용 주소', m[0]);
      if (MAIL) mailRpc('bm_kv_put', { p_key: 'phoneUrl', p_updated: now(), p_data: { url: m[0] } }).catch((e) => log('주소 적기 실패', e.message));
    }
  };
  tunnelProc.stdout.on('data', onData); tunnelProc.stderr.on('data', onData);
  tunnelProc.on('exit', (c) => { status.tunnel = { url: null, msg: '터널이 꺼졌어요 (' + c + '). 30초 뒤 다시 켜요' }; tunnelProc = null; setTimeout(startTunnel, 30000); });
}
const pcLink = () => {
  if (!status.tunnel.url) return null;
  const site = conf.site || 'https://hanhyijun69.github.io/runpod-comfy-gongbang/';
  let u = `${site}#phone=${encodeURIComponent(status.tunnel.url)}&code=${CODE}`;
  if (MAIL) u += `&mail=${encodeURIComponent(MAIL.url)}&key=${encodeURIComponent(MAIL.key)}`;
  return u;
};
async function phoneStatus() {
  const bk = (await readJson(D('backup-state.json'), {})) || {};
  return { phone: true, bots: [...botMeta.values()].filter((b) => !b.deleted).length, plays: [...playMeta.values()].filter((p) => !p.deleted).length, mail: status.mail, mirror: status.mirror, tunnel: status.tunnel.url, applied: status.applied.slice(0, 5), backup: bk, mailbox: !!MAIL };
}

// ---------- HTTP ----------
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`, 'https://hanhyijun69.github.io', ...String(process.env.GB_ORIGINS || '').split(',').filter(Boolean)]);
const isTunnel = (req) => !!(req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for']);
const isLocal = (req) => !isTunnel(req) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
function cors(req, h = {}) {
  const o = req.headers.origin;
  if (o && (ALLOWED_ORIGINS.has(o) || (status.tunnel.url && o === status.tunnel.url))) {
    h['access-control-allow-origin'] = o; h['vary'] = 'Origin';
    h['access-control-allow-headers'] = 'apikey, authorization, content-type, x-client-info';
    h['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    h['access-control-allow-private-network'] = 'true';
    h['access-control-max-age'] = '600';
  }
  return h;
}
const fails = new Map();
const blocked = (ip) => { const f = fails.get(ip); return f && f.n >= 10 && now() - f.at < 60000; };
const failed = (ip) => { const f = fails.get(ip) || { n: 0, at: now() }; if (now() - f.at > 60000) { f.n = 0; f.at = now(); } f.n++; fails.set(ip, f); };
function send(res, req, code, body, type = 'application/json; charset=utf-8') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, cors(req, { 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-store' }));
  res.end(buf);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(new Error('too big')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json' };
async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (!rel) rel = 'index.html';
  if (/(^|\/)\.|^(phone|cloud)\//.test(rel)) return send(res, req, 404, 'not found', 'text/plain');
  const f = path.resolve(APP_DIR, rel);
  if (!f.startsWith(APP_DIR + path.sep)) return send(res, req, 404, 'not found', 'text/plain');
  const st = await fsp.stat(f).catch(() => null);
  if (!st || !st.isFile()) return send(res, req, 404, 'not found', 'text/plain');
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'content-length': st.size, 'cache-control': rel === 'index.html' ? 'no-cache' : 'public, max-age=300' });
  fs.createReadStream(f).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
  try {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, cors(req)); return res.end(); }
    const o = req.headers.origin;
    if (o && !ALLOWED_ORIGINS.has(o) && !(status.tunnel.url && o === status.tunnel.url)) return send(res, req, 403, { message: 'origin not allowed' });
    // 앱이 처음 열릴 때 '폰 서버구나' 알아보는 곳. 이 폰 안에서 연 경우에만 코드를 줘요(터널로 온 건 안 줘요).
    if (u.pathname === '/phone/info') {
      const local = isLocal(req);
      return send(res, req, 200, { phone: true, local, code: local ? CODE : undefined, mail: local && MAIL ? { url: MAIL.url, key: MAIL.key } : undefined, pc: local ? pcLink() : undefined, version: await fsp.readFile(path.join(APP_DIR, 'app-version.txt'), 'utf8').then((s) => s.trim()).catch(() => '') });
    }
    if (u.pathname === '/phone/status') return send(res, req, 200, { ...(await phoneStatus()), pc: isLocal(req) ? pcLink() : undefined });
    if (u.pathname === '/phone/check-mail' && req.method === 'POST' && isLocal(req)) { await checkMail(); await syncMirror(); return send(res, req, 200, await phoneStatus()); }
    if (u.pathname === '/phone/backup-now' && req.method === 'POST' && isLocal(req)) return send(res, req, 200, await dailyBackup(true));
    const rpc = u.pathname.match(/^\/rest\/v1\/rpc\/(bm_[a-z_]+)$/);
    if (rpc && req.method === 'POST') {
      if (blocked(ip)) return send(res, req, 429, { message: '잠시 뒤에 다시 (코드를 너무 많이 틀렸어요)' });
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      if (body.p_code !== CODE) { failed(ip); return send(res, req, 400, { message: 'bad code' }); }
      const fn = fns[rpc[1]];
      if (!fn) return send(res, req, 404, { message: '폰 서버에 없는 기능이에요: ' + rpc[1] });
      const out = await fn(body);
      return send(res, req, 200, out === undefined ? null : out);
    }
    // ⚡ 공방(런팟) 켜기·끄기는 수파베이스 함수가 해요 → 그대로 넘겨요
    if (u.pathname === '/functions/v1/gongbang-pod' && req.method === 'POST') {
      if (!MAIL) return send(res, req, 400, { error: '우편함(수파베이스) 설정이 없어서 공방 켜기를 못 써요' });
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      if (body.k !== CODE) { failed(ip); return send(res, req, 400, { error: 'bad code' }); }
      const r = await fetch(MAIL.url.replace(/\/+$/, '') + '/functions/v1/gongbang-pod', { method: 'POST', headers: { apikey: MAIL.key, Authorization: 'Bearer ' + MAIL.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, k: MAIL_CODE }) });
      return send(res, req, r.status, Buffer.from(await r.arrayBuffer()));
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, u.pathname);
    send(res, req, 404, { message: 'not found' });
  } catch (e) {
    log('오류', req.url, e.message);
    send(res, req, 500, { message: String(e.message || e) });
  }
});

await loadMeta();
server.listen(PORT, HOST, () => {
  log(`📱 공방 폰 서버 켜짐: http://127.0.0.1:${PORT}/  (봇 ${botMeta.size}개, 이야기 ${playMeta.size}개, 저장 위치 ${DATA})`);
  log(MAIL ? '📬 우편함 연결됨 (1분마다 확인)' : '📭 우편함 설정 없음 (gongbang-setup 에서 연결 링크를 넣어 주세요)');
});
startTunnel();
if (MAIL) { setTimeout(() => { checkMail(); syncMirror(); }, 3000); setInterval(checkMail, Number(process.env.GB_MAIL_MS) || 60000); setInterval(syncMirror, 10 * 60000); }
scheduleDaily();
// 켤 때 오늘 백업이 아직 없으면 5분 뒤에 (폰을 3시에 꺼 두는 날도 하루 한 번은 찍히게)
setTimeout(() => dailyBackup().catch((e) => log('백업 실패', e.message)), Number(process.env.GB_FIRST_BACKUP_MS) || 5 * 60000);
const bye = () => { try { tunnelProc && tunnelProc.kill(); } catch {} chain.finally(() => process.exit(0)); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
