// ☁️ 클라우드 저장 (수파베이스): 폰·PC·Claude가 같은 봇을 봐요.
// 봇 글(JSON)은 botmaker_bots, 그림 같은 파일(Blob)은 botmaker_blobs. 모두 코드가 맞아야 읽고 써요.
export const configured = (s) => !!(s && s.cloud && s.cloud.url && s.cloud.key && s.cloud.code);

async function rpc(s, fn, args) {
  const c = s.cloud;
  let res;
  try {
    res = await fetch(c.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: c.code, ...args }),
    });
  } catch { throw new Error('클라우드에 연결하지 못했어요 (인터넷 확인)'); }
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try { msg = JSON.parse(text).message || text; } catch {}
    if (/bad code/.test(msg)) throw new Error('클라우드 코드가 틀렸어요. 설정을 다시 넣어 주세요');
    throw new Error('클라우드 오류: ' + String(msg).slice(0, 200));
  }
  return text ? JSON.parse(text) : null;
}

const b64of = async (blob) => {
  const u8 = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const blobOf = (b64, type) => {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type });
};

// 봇 안의 Blob 을 {__blob:키} 로 바꿔 JSON 으로 만들어요. 그림은 그림 id 를 키로 써요.
function split(bot) {
  const blobs = new Map();
  const walk = (v, path) => {
    if (v instanceof Blob) {
      const key = path;
      blobs.set(key, v);
      return { __blob: key };
    }
    if (Array.isArray(v)) return v.map((x, i) => walk(x, x && typeof x === 'object' && x.id && x.blob instanceof Blob ? 'img:' + x.id : path + '.' + i));
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, x] of Object.entries(v)) {
        if (x === undefined || typeof x === 'function') continue;
        o[k] = walk(x, k === 'blob' && v.id ? path : path + '.' + k);
      }
      return o;
    }
    return v;
  };
  const data = walk(bot, 'bot');
  return { data, blobs };
}
async function join(s, id, data, have, fresh) {
  const need = [];
  const walk = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.__blob === 'string' && Object.keys(v).length === 1) { need.push(v.__blob); return; }
    if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(data);
  const got = new Map();
  for (const key of need) {
    if (have && have.has(key) && have.get(key).size > 0 && !(fresh && fresh.has(key))) { got.set(key, have.get(key)); continue; } // 빈 그림, 클라우드에서 바뀐 그림은 다시 받아요
    let r = null;
    for (let n = 0; n < 2 && !(r && r.b64); n++) r = await rpc(s, 'bm_blob_get', { p_id: id, p_key: key }).catch((e) => { if (n) throw e; return null; });
    if (r && r.b64) got.set(key, blobOf(r.b64, r.type));
  }
  const fill = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.__blob === 'string' && Object.keys(v).length === 1) return got.get(v.__blob) || new Blob([]);
    if (Array.isArray(v)) return v.map(fill);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = fill(x); return o; }
    return v;
  };
  return fill(data);
}

// 올린 파일 기록(같은 그림을 매번 다시 올리지 않게)
const sentKey = (id) => 'cloudSent:' + id;
// 그림이 비어 있는 봇(받다가 끊겼거나 그림이 늦게 올라온 경우)은 다음에 다시 받아요
const hasEmptyBlob = (bot) => (bot.images || []).some((im) => im.blob instanceof Blob && !im.blob.size);

// ---- 합치기: 마지막으로 클라우드와 맞춘 모습(base)을 기억해 두고, 그 뒤로 양쪽이 다 바뀌었으면 덮지 않고 합쳐요 ----
const baseKey = (id) => 'cloudBase:' + id;
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const idList = (v) => Array.isArray(v) && v.every((x) => isObj(x) && x.id != null);
// base 에서 local 과 remote 가 각각 어떻게 바뀌었는지 보고 합쳐요. 한쪽만 바뀐 곳은 그쪽을, 둘 다 바뀐 곳은 더 잘게 나눠 보고, 끝까지 겹치면 이 기기 것을 써요.
export function merge3(base, local, remote) {
  const cb = canon(base), cl = canon(local), cr = canon(remote);
  if (cl === cb) return remote;
  if (cr === cb || cl === cr) return local;
  if (isObj(local) && isObj(remote) && !('__blob' in local) && !('__blob' in remote)) {
    const bo = isObj(base) ? base : {}; const out = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) { const v = merge3(bo[k], local[k], remote[k]); if (v !== undefined) out[k] = v; }
    return out;
  }
  if (idList(local) && idList(remote) && (base === undefined || idList(base))) {
    const bm = new Map((base || []).map((x) => [x.id, x])), lm = new Map(local.map((x) => [x.id, x])), rm = new Map(remote.map((x) => [x.id, x]));
    const moved = canon(local.filter((x) => bm.has(x.id)).map((x) => x.id)) !== canon((base || []).filter((x) => lm.has(x.id)).map((x) => x.id));
    const order = moved ? [...local.map((x) => x.id), ...remote.map((x) => x.id)] : [...remote.map((x) => x.id), ...local.map((x) => x.id)];
    const out = [];
    for (const id of new Set(order)) {
      const b0 = bm.get(id), l = lm.get(id), r = rm.get(id);
      if (l && r) out.push(merge3(b0, l, r));
      else if (l) { if (!b0 || canon(l) !== canon(b0)) out.push(l); } // 클라우드에서 지워졌어도 이 기기에서 고친 건 남겨요
      else if (r) { if (!b0 || canon(r) !== canon(b0)) out.push(r); } // 이 기기에서 지웠어도 클라우드에서 고친 건 남겨요
    }
    return out;
  }
  return local;
}
const setBase = (db, id, updated, data) => db.setKv(baseKey(id), { updated, data });

// 올리기. 마지막으로 맞춘 뒤 클라우드도 바뀌었으면(Claude·다른 기기) 먼저 받아 합친 다음 올려요.
// 돌려주는 값: { merged: 합쳤으면 true(bot 이 합친 봇), stale: 클라우드가 더 새것이라 안 올렸으면 true }
export async function push(s, db, bot, { remote } = {}) {
  if (!configured(s) || !bot || !bot.id) return {};
  const base = await db.getKv(baseKey(bot.id));
  const sent = (await db.getKv(sentKey(bot.id))) || {};
  let r = remote;
  if (r === undefined) r = ((await rpc(s, 'bm_list', {})) || []).find((x) => x.id === bot.id) || null;
  let merged = false;
  if (r && !r.deleted && r.updated !== (bot.updated || 0) && r.updated > ((base && base.updated) || 0)) {
    if (!base) { if (r.updated > (bot.updated || 0)) return { stale: true }; } // 기준이 없으면 예전처럼: 더 새것이 이겨요
    else {
      const g = await rpc(s, 'bm_get', { p_id: bot.id });
      if (g && g.data && g.data.id) {
        const mine = split(bot);
        const md = merge3(base.data, mine.data, g.data);
        // 같은 이름의 그림인데 클라우드 쪽 내용이 바뀐 것(이 기기는 예전에 올린 그대로)은 다시 받아요
        const fresh = new Set((g.blobs || []).filter((x) => { const mb = mine.blobs.get(x.key); return mb && mb.size !== x.size && sent[x.key] === mb.size + ':' + mb.type; }).map((x) => x.key));
        bot = await join(s, bot.id, md, mine.blobs, fresh);
        bot.updated = Math.max(Date.now(), g.updated + 1, (bot.updated || 0) + 1);
        for (const x of g.blobs || []) { const im = (bot.images || []).find((y) => 'img:' + y.id === x.key); if (im && im.blob instanceof Blob && im.blob.size === x.size && (fresh.has(x.key) || !mine.blobs.has(x.key))) sent[x.key] = im.blob.size + ':' + im.blob.type; }
        await db.putBot(bot);
        merged = true;
      }
    }
  }
  const { data, blobs } = split(bot);
  for (const [key, blob] of blobs) {
    const sig = blob.size + ':' + blob.type;
    if (!blob.size) continue; // 아직 못 받은 빈 그림을 올리면 클라우드의 멀쩡한 그림을 덮어 버려요
    if (sent[key] === sig) continue;
    await rpc(s, 'bm_blob_put', { p_id: bot.id, p_key: key, p_type: blob.type || '', p_size: blob.size, p_b64: await b64of(blob) });
    sent[key] = sig;
  }
  for (const k of Object.keys(sent)) if (!blobs.has(k)) { delete sent[k]; }
  const updated = bot.updated || Date.now();
  await rpc(s, 'bm_put', { p_id: bot.id, p_name: bot.name || '', p_updated: updated, p_data: data });
  await rpc(s, 'bm_blob_keep', { p_id: bot.id, p_keys: [...blobs.keys()] });
  await db.setKv(sentKey(bot.id), sent);
  await setBase(db, bot.id, updated, data);
  return { merged, bot };
}

export async function remove(s, id) {
  if (!configured(s)) return;
  await rpc(s, 'bm_delete', { p_id: id, p_updated: Date.now() });
}

// 클라우드와 맞추기: 클라우드가 더 새로우면 받아서 덮고(덮기 전 버전은 onBefore로 남겨요), 이 기기가 더 새로우면 올려요.
export async function sync(s, db, { onBefore, onProgress } = {}) {
  if (!configured(s)) return { pulled: [], pushed: 0 };
  const remote = (await rpc(s, 'bm_list', {})) || [];
  const local = await db.listBots();
  const byId = new Map(local.map((b) => [b.id, b]));
  const pulled = [];
  const done = new Set();
  let pushed = 0;
  for (const r of remote) {
    const l = byId.get(r.id);
    if (r.deleted) { if (l && (l.updated || 0) <= r.updated) { await db.deleteBot(r.id); pulled.push({ id: r.id, name: r.name, deleted: true }); } continue; }
    const base = l ? await db.getKv(baseKey(r.id)) : null;
    if (l && base && (l.updated || 0) !== r.updated && (l.updated || 0) > base.updated && r.updated > base.updated) {
      // 이 기기도, 클라우드도 마지막으로 맞춘 뒤에 바뀌었어요 → 덮지 않고 합쳐요
      if (onProgress) onProgress(`☁️ "${r.name || '봇'}" 합치는 중`);
      if (onBefore) await onBefore(l, r);
      const res = await push(s, db, l, { remote: r });
      if (res.merged) pulled.push({ id: r.id, name: r.name, by: r.edited_by, merged: true });
      done.add(r.id);
      continue;
    }
    if (l && !base && (l.updated || 0) === r.updated && !hasEmptyBlob(l)) await setBase(db, r.id, r.updated, split(l).data); // 처음 한 번: 지금 모습을 기준으로 적어 둬요
    if (!l || (l.updated || 0) < r.updated || ((l.updated || 0) === r.updated && hasEmptyBlob(l))) {
      const heal = !!l && (l.updated || 0) === r.updated;
      if (onProgress) onProgress(`☁️ "${r.name || '봇'}" 받는 중`);
      const g = await rpc(s, 'bm_get', { p_id: r.id });
      if (!g || !g.data || !g.data.id) continue;
      const have = new Map();
      if (l) { for (const im of l.images || []) if (im.blob) have.set('img:' + im.id, im.blob); }
      const sentOld = (l && (await db.getKv(sentKey(r.id)))) || {};
      const fresh = new Set((g.blobs || []).filter((x) => { const mb = have.get(x.key); return mb && mb.size !== x.size && sentOld[x.key] === mb.size + ':' + mb.type; }).map((x) => x.key));
      const bot = await join(s, r.id, g.data, have, fresh);
      bot.updated = r.updated;
      if (heal && hasEmptyBlob(bot) && (bot.images || []).filter((im) => !im.blob.size).length >= (l.images || []).filter((im) => !im.blob.size).length) continue; // 아직도 못 받았으면 그대로
      if (l && onBefore && !heal) await onBefore(l, r);
      await db.putBot(bot);
      // 방금 받은 그림은 클라우드에 이미 있으니 다시 올리지 않게 적어 둬요
      const sent = {};
      for (const im of bot.images || []) if (im.blob instanceof Blob && im.blob.size) sent['img:' + im.id] = im.blob.size + ':' + im.blob.type;
      await db.setKv(sentKey(r.id), sent);
      if (!hasEmptyBlob(bot)) await setBase(db, r.id, r.updated, g.data);
      pulled.push({ id: r.id, name: r.name, by: heal ? '' : r.edited_by, heal });
    }
  }
  const remoteIds = new Map(remote.map((r) => [r.id, r]));
  for (const l of local) {
    const r = remoteIds.get(l.id);
    if (done.has(l.id)) continue;
    if (!r || (!r.deleted && (l.updated || 0) > r.updated)) {
      if (onProgress) onProgress(`☁️ "${l.name || '봇'}" 올리는 중`);
      const res = await push(s, db, l, { remote: r || null });
      if (res.merged) pulled.push({ id: l.id, name: l.name, by: r.edited_by, merged: true });
      pushed++;
    }
  }
  return { pulled, pushed };
}

export const backupStatus = (s) => rpc(s, 'bm_backup_status', {});

export async function check(s) {
  await rpc(s, 'bm_list', {});
  return true;
}

// ---------- ▶ 플레이 이야기 · 함께 쓰는 설정 ----------
export const playList = (s, botId) => rpc(s, 'bm_play_list', { p_bot: botId }).then((r) => r || []);
export const playGet = (s, id) => rpc(s, 'bm_play_get', { p_id: id });
export const playPut = (s, p) => rpc(s, 'bm_play_put', { p_id: p.id, p_bot: p.botId, p_title: p.title || '', p_turns: ((p.snap && p.snap.message) || []).length, p_updated: p.updated || Date.now(), p_data: p });
export const playDelete = (s, id) => rpc(s, 'bm_play_delete', { p_id: id, p_updated: Date.now() });
export const kvGet = (s, key) => rpc(s, 'bm_kv_get', { p_key: key });
export const kvPut = (s, key, updated, data) => rpc(s, 'bm_kv_put', { p_key: key, p_updated: updated, p_data: data });
// 플레이 삽화 파일 (botmaker_blobs 에 'play:<이야기 id>' 묶음으로)
export const playBlobPut = async (s, playId, key, blob) => rpc(s, 'bm_blob_put', { p_id: 'play:' + playId, p_key: key, p_type: blob.type || '', p_size: blob.size, p_b64: await b64of(blob) });
export const playBlobGet = async (s, playId, key) => { const r = await rpc(s, 'bm_blob_get', { p_id: 'play:' + playId, p_key: key }); return r && r.b64 ? blobOf(r.b64, r.type) : null; };
export const playBlobKeep = (s, playId, keys) => rpc(s, 'bm_blob_keep', { p_id: 'play:' + playId, p_keys: keys });

// 🎨 공방(런팟) 켜기·끄기·자동 교체: 수파베이스 Edge Function `gongbang-pod` (런팟 키는 그쪽에만 있어요)
// action: 'status' | 'start' | 'stop' | 'setKey'
export async function pod(s, action, extra = {}) {
  const c = s.cloud;
  let res;
  try {
    res = await fetch(c.url.replace(/\/+$/, '') + '/functions/v1/gongbang-pod', {
      method: 'POST',
      headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ k: c.code, action, ...extra }),
    });
  } catch { throw new Error('클라우드에 연결하지 못했어요 (인터넷 확인)'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok && !j.message) throw new Error(j.error || `공방 켜기 오류 (${res.status})`);
  if (j.error) throw new Error(j.error);
  return j;
}
