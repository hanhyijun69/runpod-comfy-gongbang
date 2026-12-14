// 💾 내 기기에 백업 파일 받기 / 백업 파일에서 되살리기
// 클라우드(수파베이스)에 있는 봇·그림·플레이 이야기를 하나의 .zip 으로 기기에 저장해요.
// - 압축 없는 zip 이라(그림은 이미 압축돼 있어요) 한 조각씩 만들어 바로 내려놓아서, 폰 메모리를 거의 안 써요.
// - 되살릴 때도 파일을 통째로 읽지 않고, 필요한 조각만 꺼내 써요.
import { crc32 } from './card.js';
import * as cloud from './cloud.js';

export const BACKUP_FORMAT = 'gongbang-backup';
export const BACKUP_VER = 1;
const enc = new TextEncoder(), dec = new TextDecoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 80);
const extOf = (type) => { const m = /^(?:image|audio|video)\/([\w.+-]+)/.exec(type || ''); const e = m ? m[1].replace('jpeg', 'jpg').replace('+xml', '') : 'bin'; return e.slice(0, 5); };
const b64u8 = (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const retry = async (fn) => { try { return await fn(); } catch (e) { await sleep(900); return fn(); } };

// ---------- zip 쓰기 (한 조각씩 sink 로 내려보내요) ----------
export class ZipWriter {
  constructor(sink) { this.sink = sink; this.off = 0; this.central = []; }
  async add(name, u8) {
    const nm = enc.encode(name), crc = crc32(u8);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(12, 33, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, u8.length, true); lh.setUint32(22, u8.length, true); lh.setUint16(26, nm.length, true);
    await this.sink(new Uint8Array(lh.buffer)); await this.sink(nm); await this.sink(u8);
    this.central.push({ nm, crc, size: u8.length, off: this.off });
    this.off += 30 + nm.length + u8.length;
    if (this.off > 0xe0000000) throw new Error('백업이 너무 커요 (3.5GB 넘음). 그림 빼고 받아 주세요');
  }
  addJson(name, obj) { return this.add(name, enc.encode(JSON.stringify(obj))); }
  async finish() {
    let size = 0;
    for (const e of this.central) {
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(14, 33, true);
      cd.setUint32(16, e.crc, true); cd.setUint32(20, e.size, true); cd.setUint32(24, e.size, true); cd.setUint16(28, e.nm.length, true); cd.setUint32(42, e.off, true);
      await this.sink(new Uint8Array(cd.buffer)); await this.sink(e.nm); size += 46 + e.nm.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, this.central.length, true); end.setUint16(10, this.central.length, true); end.setUint32(12, size, true); end.setUint32(16, this.off, true);
    await this.sink(new Uint8Array(end.buffer));
    return this.off + size + 22;
  }
}
// 메모리에 안 쌓이게, 조각마다 Blob 으로 바꿔 모아요 (브라우저가 디스크로 내려 보관해요)
export function blobSink() {
  const parts = [];
  return { sink: (x) => { parts.push(x instanceof Blob ? x : new Blob([x])); }, blob: () => new Blob(parts, { type: 'application/zip' }) };
}

// ---------- 백업 만들기 ----------
// opts: { sink, images=true, onProgress(text, done, total), cancelled() }
export async function buildBackup(s, opts) {
  const { sink, images = true, onProgress = () => {}, cancelled = () => false } = opts;
  const zw = new ZipWriter(sink);
  const warn = [];
  const sum = { bots: 0, plays: 0, images: 0, bytes: 0, imagesIncluded: images, warnings: warn };
  const stop = () => { if (cancelled()) throw new Error('취소했어요'); };
  const list = (await cloud.botList(s)).filter((b) => !b.deleted);
  const man = { format: BACKUP_FORMAT, v: BACKUP_VER, at: Date.now(), images, bots: [], plays: [], kv: [] };

  // 파일(그림) 묶음 하나를 zip 에 넣어요. 세 개씩 동시에 받고 순서대로 써요.
  const putBlobs = async (group, dir, label) => {
    const meta = await retry(() => cloud.blobList(s, group)).catch(() => null);
    if (!meta) { warn.push(`${label}: 그림 목록을 못 받았어요`); return []; }
    if (!images) return meta.map((m) => ({ key: m.key, type: m.type, size: m.size, file: null }));
    const out = [];
    for (let i = 0; i < meta.length; i += 3) {
      stop();
      const chunk = meta.slice(i, i + 3);
      const got = await Promise.all(chunk.map((m) => retry(() => cloud.blobGetRaw(s, group, m.key)).catch(() => null)));
      for (let j = 0; j < chunk.length; j++) {
        const m = chunk[j], r = got[j], n = i + j;
        if (!r || !r.b64) { warn.push(`${label}: 그림 ${m.key} 를 못 받았어요`); out.push({ key: m.key, type: m.type, size: m.size, file: null }); continue; }
        const u8 = b64u8(r.b64);
        if (m.size && u8.length !== Number(m.size)) warn.push(`${label}: 그림 ${m.key} 크기가 달라요 (${u8.length}/${m.size})`);
        const file = `${dir}/${n}.${extOf(r.type || m.type)}`;
        await zw.add(file, u8);
        out.push({ key: m.key, type: r.type || m.type || '', size: u8.length, file });
        sum.images++;
      }
      onProgress(`${label} 그림 ${Math.min(i + 3, meta.length)}/${meta.length}`);
    }
    return out;
  };

  let bi = 0;
  for (const b of list) {
    stop();
    bi++;
    onProgress(`📖 ${b.name || '봇'} (${bi}/${list.length})`, bi - 1, list.length);
    const g = await retry(() => cloud.botGet(s, b.id));
    if (!g || !g.data) { warn.push(`${b.name || b.id}: 봇 내용을 못 받았어요`); continue; }
    const blobs = await putBlobs(b.id, `bots/${safe(b.id)}`, `📖 ${b.name || '봇'}`);
    const file = `bots/${safe(b.id)}.json`;
    await zw.addJson(file, { id: b.id, name: b.name, updated: g.updated, edited_by: g.edited_by, data: g.data, blobs });
    man.bots.push({ id: b.id, name: b.name || '', updated: g.updated, file, images: blobs.length, lore: ((g.data && g.data.lore) || []).length });
    sum.bots++;
    // 이 봇의 플레이 이야기
    const pl = ((await retry(() => cloud.playList(s, b.id)).catch(() => [])) || []).filter((p) => !p.deleted);
    for (const p of pl) {
      stop();
      onProgress(`▶ ${p.title || '이야기'} (${b.name || '봇'})`);
      const pg = await retry(() => cloud.playGet(s, p.id)).catch(() => null);
      if (!pg || !pg.data) { warn.push(`이야기 "${p.title}" 를 못 받았어요`); continue; }
      const pb = await putBlobs('play:' + p.id, `plays/${safe(p.id)}`, `▶ ${p.title || '이야기'}`);
      const pfile = `plays/${safe(p.id)}.json`;
      await zw.addJson(pfile, { id: p.id, bot: b.id, title: p.title, turns: p.turns, updated: pg.updated, data: pg.data, blobs: pb });
      man.plays.push({ id: p.id, bot: b.id, title: p.title || '', turns: p.turns || 0, updated: pg.updated, file: pfile, images: pb.length });
      sum.plays++;
    }
  }
  // 함께 쓰는 설정 (프롬프트 등). 공방 비밀번호가 든 'pod' 는 일부러 안 넣어요
  for (const key of ['playPrompt']) {
    const k = await retry(() => cloud.kvGet(s, key)).catch(() => null);
    if (k && k.data != null) { await zw.addJson(`kv/${key}.json`, k); man.kv.push({ key, updated: k.updated, file: `kv/${key}.json` }); }
  }
  man.warnings = warn;
  await zw.addJson('gongbang-backup.json', man);
  await zw.add('읽어보세요.txt', enc.encode('공방 봇 만들기 백업 파일이에요.\n- 이 파일은 압축 없는 zip 이라 보관만 해 두세요. 열어 보지 않아도 돼요.\n- 앱의 ⚙ 설정 → 💾 내 기기 백업 → "백업 파일에서 되살리기"로 되살려요.\n- 안에는 봇(JSON)·그림 파일·플레이 이야기가 있고, 비밀번호·키는 안 들어 있어요.\n'));
  sum.bytes = await zw.finish();
  sum.man = man;
  return sum;
}

// ---------- 백업 파일 읽기 (파일을 통째로 안 올려요) ----------
export async function openBackup(file) {
  const size = file.size;
  if (size < 22) throw new Error('백업 파일이 아니에요');
  const tailLen = Math.min(size, 65557);
  const tail = new Uint8Array(await file.slice(size - tailLen, size).arrayBuffer());
  const tv = new DataView(tail.buffer);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('백업 파일이 아니에요 (zip 이 아니거나 끝이 잘렸어요)');
  const count = tv.getUint16(e + 10, true), cdSize = tv.getUint32(e + 12, true), cdOff = tv.getUint32(e + 16, true);
  const cd = new Uint8Array(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dv = new DataView(cd.buffer);
  const idx = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    idx.set(dec.decode(cd.subarray(p + 46, p + 46 + nlen)), { method, crc, size: csize, off });
    p += 46 + nlen + xlen + clen;
  }
  const readU8 = async (name) => {
    const ent = idx.get(name);
    if (!ent) throw new Error('백업 파일에 ' + name + ' 이(가) 없어요');
    if (ent.method !== 0) throw new Error('이 앱이 만든 백업 파일이 아니에요 (압축된 zip)');
    const lh = new DataView(await file.slice(ent.off, ent.off + 30).arrayBuffer());
    const start = ent.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const u8 = new Uint8Array(await file.slice(start, start + ent.size).arrayBuffer());
    if (crc32(u8) !== ent.crc) throw new Error(name + ' 이(가) 깨졌어요 (파일이 중간에 잘렸거나 손상됐어요)');
    return u8;
  };
  const manU = idx.has('gongbang-backup.json') ? await readU8('gongbang-backup.json') : null;
  if (!manU) throw new Error('공방 백업 파일이 아니에요');
  const man = JSON.parse(dec.decode(manU));
  if (man.format !== BACKUP_FORMAT) throw new Error('공방 백업 파일이 아니에요');
  if (man.v > BACKUP_VER) throw new Error('더 새 버전 앱이 만든 백업이에요. 앱을 새로 고쳐 주세요');
  return { man, readU8, readJson: async (n) => JSON.parse(dec.decode(await readU8(n))), has: (n) => idx.has(n) };
}

// {__blob:키} 자리를 파일로 채워요. 파일이 없으면(그림 빼고 받은 백업) fallback(이 기기에 있는 같은 그림) 또는 빈 파일.
async function fillBlobs(bk, data, blobs, fallback) {
  const byKey = new Map((blobs || []).map((b) => [b.key, b]));
  let missing = 0;
  const cache = new Map();
  const get = async (key) => {
    if (cache.has(key)) return cache.get(key);
    const m = byKey.get(key);
    let out = null;
    if (m && m.file && bk.has(m.file)) out = new Blob([await bk.readU8(m.file)], { type: m.type || '' });
    else if (fallback) out = await fallback(key);
    if (!out) { out = new Blob([]); missing++; }
    cache.set(key, out);
    return out;
  };
  const walk = async (v) => {
    if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await walk(x)); return o; }
    if (v && typeof v === 'object') {
      if (typeof v.__blob === 'string' && Object.keys(v).length === 1) return get(v.__blob);
      const o = {}; for (const [k, x] of Object.entries(v)) o[k] = await walk(x); return o;
    }
    return v;
  };
  return { value: await walk(data), missing };
}

// ctx: { db, state, settings(), addVersion, cloudPushSoon, playSave, playList, afterBot(id) }
export async function restoreBot(ctx, bk, entry, mode) {
  const f = await bk.readJson(entry.file);
  if (ctx.beforeBot) await ctx.beforeBot(f.id); // 열려 있는 봇의 저장 안 된 수정을 먼저 저장 (그래야 🕘 에 남고, 나중에 옛 모습이 덮어쓰지 않아요)
  const existing = await ctx.db.getBot(f.id);
  const local = new Map(((existing && existing.images) || []).filter((im) => im.blob instanceof Blob && im.blob.size).map((im) => ['img:' + im.id, im.blob]));
  const { value, missing } = await fillBlobs(bk, f.data, f.blobs, async (k) => local.get(k) || null);
  const bot = value;
  bot.lore ||= []; bot.images ||= [];
  bot.lore.forEach((l) => { l.ext ||= {}; });
  if (mode === 'copy') {
    bot.id = crypto.randomUUID(); bot.name = '↩ ' + (bot.name || '봇') + ' (백업)';
  } else if (existing) {
    await ctx.addVersion(existing, '📥 백업 복원 전'); // 지금 모습은 🕘 버전 기록에 남겨요
  }
  bot.updated = Date.now();
  await ctx.db.putBot(bot);
  await cloud.forgetBot(ctx.db, bot.id);
  ctx.cloudPushSoon(bot.id);
  if (ctx.afterBot) ctx.afterBot(bot.id);
  return { id: bot.id, missing, replaced: !!existing && mode !== 'copy' };
}

// 이야기: 같은 이야기가 이미 있으면(이 기기·클라우드, 지워진 것 포함) 지우지 않고 복사본으로 되살려요.
export async function restorePlay(ctx, bk, entry, remoteIds) {
  const f = await bk.readJson(entry.file);
  if (!(await ctx.db.getBot(f.bot))) throw new Error('이 이야기의 봇이 이 기기에 없어요. 먼저 봇을 되살려 주세요');
  const have = (await ctx.playList(f.bot)).some((x) => x.id === f.id) || remoteIds.has(f.id);
  const p = f.data;
  const oldId = p.id;
  if (have) { p.id = crypto.randomUUID(); p.title = '↩ ' + (p.title || '이야기') + ' (백업)'; }
  p.botId = f.bot;
  for (const b of f.blobs || []) {
    if (!b.file || !bk.has(b.file)) continue;
    const blob = new Blob([await bk.readU8(b.file)], { type: b.type || '' });
    const m = /^ill:(.+)$/.exec(b.key);
    if (m) await ctx.db.setKv('playimg:' + m[1], blob);
    if (cloud.configured(ctx.settings())) cloud.playBlobPut(ctx.settings(), p.id, b.key, blob).catch((e) => console.warn('백업 그림 올리기 실패', e));
  }
  await cloud.playForget(ctx.db, p.id).catch(() => {});
  await ctx.playSave(p); // updated=지금, 클라우드에도 올려요
  return { id: p.id, copied: have, oldId };
}

// ---------- 화면 ----------
const LAST = 'lastBackup';
const WEEK = 7 * 86400000;
export const fmtAgo = (ms) => { const d = Date.now() - ms; return d < 3600000 ? '방금' : d < 86400000 ? Math.floor(d / 3600000) + '시간 전' : Math.floor(d / 86400000) + '일 전'; };
const fmtBytes = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + 'GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1e3)) + 'KB');
const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };

export function createUI(ctx) {
  const { h, sheet, toast, db } = ctx;
  const S = () => ctx.settings();
  const markLast = (sum) => db.setKv(LAST, { at: Date.now(), bots: sum.bots, plays: sum.plays, images: sum.images, bytes: sum.bytes, imagesIncluded: sum.imagesIncluded });

  async function runBackup() {
    const s = S();
    if (!cloud.configured(s)) { toast('☁️ 클라우드가 켜져 있어야 받을 수 있어요'); return; }
    let handle = null;
    const name = `gongbang-backup-${stamp()}.zip`;
    // PC(크롬·엣지): 파일을 디스크에 바로 써요. 폰 등: 조각 Blob 으로 모았다가 저장/공유 버튼
    if (window.showSaveFilePicker) {
      try { handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: '공방 백업', accept: { 'application/zip': ['.zip'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return; handle = null; }
    }
    const withImages = !(S().backupNoImages);
    let cancel = false;
    const bar = h('div', { style: { height: '8px', background: 'var(--line, #ddd)', borderRadius: '4px', overflow: 'hidden', margin: '8px 0' } }, h('div', { style: { height: '100%', width: '0%', background: 'var(--accent, #6c5ce7)', transition: 'width .3s' } }));
    const line = h('p', { class: 'hint' }, '준비 중…');
    const cancelBtn = h('button', { class: 'btn', onclick: () => { cancel = true; line.textContent = '취소하는 중…'; } }, '취소');
    const close = sheet('💾 백업 파일 만드는 중', h('p', { class: 'hint' }, '이 창을 닫지 말고 기다려 주세요. 그림이 많으면 몇 분 걸려요.'), bar, line, cancelBtn);
    let writable = null, bs = null;
    try {
      let sink;
      if (handle) { writable = await handle.createWritable(); sink = (x) => writable.write(x); }
      else { bs = blobSink(); sink = bs.sink; }
      let total = 1, done = 0;
      const sum = await buildBackup(s, {
        sink, images: withImages, cancelled: () => cancel,
        onProgress: (t, d, n) => { line.textContent = t; if (n) { total = n; done = d; } bar.firstChild.style.width = Math.min(95, Math.round((done / total) * 100)) + '%'; },
      });
      bar.firstChild.style.width = '100%';
      if (writable) { await writable.close(); writable = null; await markLast(sum); close(); resultSheet(sum, null, null); return; }
      close();
      resultSheet(sum, bs.blob(), name);
    } catch (e) {
      try { if (writable) await writable.abort(); } catch {}
      close();
      toast(e.message === '취소했어요' ? '백업을 취소했어요' : '백업 실패: ' + e.message, 7000);
    }
  }

  function resultSheet(sum, blob, name) {
    const info = h('p', {}, `✅ 봇 ${sum.bots}개 · 플레이 이야기 ${sum.plays}개 · 그림 ${sum.images}장 · ${fmtBytes(sum.bytes)}${sum.imagesIncluded ? '' : ' (그림 뺀 백업)'}`);
    const warn = sum.warnings.length ? h('details', {}, h('summary', { style: { color: 'var(--bad, #c0392b)' } }, `⚠️ 못 받은 것 ${sum.warnings.length}개`), h('ul', {}, sum.warnings.slice(0, 30).map((w) => h('li', {}, w)))) : null;
    const kids = [info, warn];
    let close;
    if (blob) {
      const file = new File([blob], name, { type: 'application/zip' });
      const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
      kids.push(h('p', { class: 'hint' }, '아직 저장 전이에요. 아래 버튼으로 이 기기에 저장하세요.'));
      kids.push(h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn primary', onclick: async () => {
          const url = URL.createObjectURL(blob);
          const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          await markLast(sum); toast('📥 받았어요. 다운로드 폴더를 확인하세요', 6000);
        } }, '📥 이 기기에 저장'),
        canShare && h('button', { class: 'btn', onclick: async () => {
          try { await navigator.share({ files: [file], title: '공방 백업' }); await markLast(sum); toast('공유했어요'); }
          catch (e) { if (e && e.name !== 'AbortError') toast('공유를 못 했어요: ' + e.message, 5000); }
        } }, '📤 공유로 보내기 (드라이브 등)')));
    } else {
      kids.push(h('p', { class: 'hint' }, '고른 위치에 저장했어요. 클라우드와 다른 곳에 보관해 두세요.'));
    }
    close = sheet('💾 백업 파일 완성', ...kids);
  }

  // ---- 되살리기 ----
  async function pickAndRestore() {
    const inp = h('input', { type: 'file', accept: '.zip,application/zip', style: { display: 'none' } });
    document.body.append(inp);
    inp.onchange = async () => {
      const f = inp.files[0]; inp.remove();
      if (!f) return;
      try { restoreSheet(f, await openBackup(f)); } catch (e) { toast(e.message, 7000); }
    };
    inp.click();
  }
  async function restoreSheet(file, bk) {
    const man = bk.man;
    const body = h('div', {});
    const close = sheet('📂 백업 파일에서 되살리기',
      h('p', { class: 'hint' }, `${new Date(man.at).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}에 받은 백업이에요${man.images ? '' : ' (그림 빠짐)'}. 덮어쓰기 전, 지금 모습은 🕘 버전 기록에 자동으로 남아요. 이야기는 같은 게 이미 있으면 복사본으로 되살려서 지우지 않아요.`),
      body);
    const remoteIds = new Set();
    if (cloud.configured(S())) for (const b of man.bots) (await cloud.playList(S(), b.id).catch(() => [])).forEach((p) => remoteIds.add(p.id));
    const run = async (label, fn) => {
      toast('📂 되살리는 중… ' + label, 30000);
      try { const r = await fn(); toast(r, 7000); } catch (e) { toast('되살리기 실패: ' + e.message, 9000); }
      draw();
    };
    const draw = async () => {
      const local = new Map((await db.listBots()).map((b) => [b.id, b]));
      body.replaceChildren(...man.bots.map((b) => {
        const cur = local.get(b.id);
        const plays = man.plays.filter((p) => p.bot === b.id);
        return h('div', { class: 'card' },
          h('b', {}, '📖 ' + (b.name || '이름 없는 봇')),
          h('p', { class: 'hint', style: { margin: '2px 0' } }, `백업: 로어북 ${b.lore} · 그림 ${b.images}장 · 이야기 ${plays.length}개` + (cur ? ` — 지금 이 기기: 로어북 ${cur.lore.length} · 그림 ${cur.images.length}장` : ' — 지금 이 기기에는 없어요')),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('button', { class: 'btn', onclick: () => { if (cur && !confirm(`"${b.name}"을(를) 백업 때 모습으로 덮어써요.\n지금 모습은 🕘 버전 기록에 남아요.\n계속할까요?`)) return; run(b.name, async () => { const r = await restoreBot(ctx, bk, b, 'overwrite'); return `✅ "${b.name}" 되살렸어요` + (r.missing ? ` (그림 ${r.missing}장은 백업에 없어 비어 있어요)` : ''); }); } }, cur ? '덮어써서 되살리기' : '되살리기'),
            cur && h('button', { class: 'btn', onclick: () => run(b.name, async () => { await restoreBot(ctx, bk, b, 'copy'); return `✅ "${b.name}" 을(를) 새 봇(복사본)으로 되살렸어요`; }) }, '새 봇으로 복사'),
            plays.length > 0 && h('button', { class: 'btn', onclick: () => run('이야기', async () => { let n = 0, c = 0; for (const p of plays) { const r = await restorePlay(ctx, bk, p, remoteIds); n++; if (r.copied) c++; } return `✅ 이야기 ${n}개 되살렸어요` + (c ? ` (같은 이야기가 있던 ${c}개는 복사본으로)` : ''); }) }, `이야기 ${plays.length}개 되살리기`)));
      }), man.kv.length ? h('p', { class: 'hint' }, '※ 프롬프트 설정은 앱이 알아서 클라우드 것을 써요 (백업에는 보관만 돼 있어요).') : null);
    };
    draw();
  }

  // ---- 설정 카드 · 홈 알림 ----
  function card() {
    const s = S();
    const status = h('p', { class: 'hint' }, '확인 중…');
    db.getKv(LAST).then((l) => {
      if (!l) { status.textContent = '⚠️ 이 기기에는 아직 백업 파일이 없어요.'; return; }
      const stale = Date.now() - l.at > WEEK;
      status.textContent = `이 기기에서 마지막으로 받은 백업: ${new Date(l.at).toLocaleDateString('ko-KR')} (${fmtAgo(l.at)}) · 봇 ${l.bots} · 이야기 ${l.plays}${l.imagesIncluded ? ` · 그림 ${l.images}장` : ' · 그림 빠짐'} · ${fmtBytes(l.bytes)}${stale ? ' — 일주일 넘었어요' : ''}`;
      if (stale) status.style.color = 'var(--bad, #c0392b)';
    });
    return h('div', { class: 'card' },
      h('b', {}, '💾 내 기기 백업 (서버와 별개로 한 벌 더)'),
      h('p', { class: 'hint' }, '클라우드가 일시정지되거나 없어져도 되살릴 수 있게, 봇·그림·플레이 이야기를 파일 하나로 이 기기에 저장해요. 폰·집 PC·사무실 PC 어디서든 눌러서 받을 수 있어요. 폰은 "공유"로 구글 드라이브 같은 곳에 보내 둘 수도 있어요.'),
      status,
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn primary', onclick: runBackup }, '💾 전체 백업 파일 받기'),
        h('button', { class: 'btn', onclick: pickAndRestore }, '📂 백업 파일에서 되살리기')),
      h('label', { class: 'chk', style: { marginTop: '8px' } }, h('input', { type: 'checkbox', checked: !!s.backupNoImages, onchange: (e) => { s.backupNoImages = e.target.checked; ctx.saveSettings(); } }), ' 그림 빼고 글만 받기 (아주 작아져요)'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: s.backupRemind !== false, onchange: (e) => { s.backupRemind = e.target.checked; ctx.saveSettings(); } }), ' 일주일에 한 번 홈 화면에서 알려 주기 (이 기기 기준)'));
  }
  // 홈 맨 위 알림: 이 기기에서 일주일 넘게 안 받았으면
  function banner() {
    const box = h('div', {});
    if (!cloud.configured(S()) || S().backupRemind === false) return box;
    db.getKv(LAST).then(async (l) => {
      const snooze = (await db.getKv('backupSnooze')) || 0;
      if ((l && Date.now() - l.at < WEEK) || Date.now() < snooze) return;
      box.replaceChildren(h('div', { class: 'card', style: { marginBottom: '10px' } },
        h('b', {}, l ? `💾 백업 파일을 받은 지 ${fmtAgo(l.at)}예요` : '💾 이 기기에는 백업 파일이 아직 없어요'),
        h('p', { class: 'hint', style: { margin: '2px 0 6px' } }, '클라우드와 별개로 파일 한 벌을 이 기기에 두면 안전해요.'),
        h('div', { class: 'row', style: { gap: '6px' } },
          h('button', { class: 'btn primary', onclick: () => { box.replaceChildren(); runBackup(); } }, '지금 받기'),
          h('button', { class: 'btn', onclick: async () => { await db.setKv('backupSnooze', Date.now() + 2 * 86400000); box.replaceChildren(); } }, '이틀 뒤에'))));
    }).catch(() => {});
    return box;
  }
  return { card, banner, runBackup, pickAndRestore };
}
