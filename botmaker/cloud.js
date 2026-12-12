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
async function join(s, id, data, have) {
  const need = [];
  const walk = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.__blob === 'string' && Object.keys(v).length === 1) { need.push(v.__blob); return; }
    if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(data);
  const got = new Map();
  for (const key of need) {
    if (have && have.has(key) && have.get(key).size > 0) { got.set(key, have.get(key)); continue; } // 빈 그림은 다시 받아요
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

export async function push(s, db, bot) {
  if (!configured(s) || !bot || !bot.id) return;
  const { data, blobs } = split(bot);
  const sent = (await db.getKv(sentKey(bot.id))) || {};
  for (const [key, blob] of blobs) {
    const sig = blob.size + ':' + blob.type;
    if (!blob.size) continue; // 아직 못 받은 빈 그림을 올리면 클라우드의 멀쩡한 그림을 덮어 버려요
    if (sent[key] === sig) continue;
    await rpc(s, 'bm_blob_put', { p_id: bot.id, p_key: key, p_type: blob.type || '', p_size: blob.size, p_b64: await b64of(blob) });
    sent[key] = sig;
  }
  for (const k of Object.keys(sent)) if (!blobs.has(k)) { delete sent[k]; }
  await rpc(s, 'bm_put', { p_id: bot.id, p_name: bot.name || '', p_updated: bot.updated || Date.now(), p_data: data });
  await rpc(s, 'bm_blob_keep', { p_id: bot.id, p_keys: [...blobs.keys()] });
  await db.setKv(sentKey(bot.id), sent);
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
  let pushed = 0;
  for (const r of remote) {
    const l = byId.get(r.id);
    if (r.deleted) { if (l && (l.updated || 0) <= r.updated) { await db.deleteBot(r.id); pulled.push({ id: r.id, name: r.name, deleted: true }); } continue; }
    if (!l || (l.updated || 0) < r.updated || ((l.updated || 0) === r.updated && hasEmptyBlob(l))) {
      const heal = !!l && (l.updated || 0) === r.updated;
      if (onProgress) onProgress(`☁️ "${r.name || '봇'}" 받는 중`);
      const g = await rpc(s, 'bm_get', { p_id: r.id });
      if (!g || !g.data || !g.data.id) continue;
      const have = new Map();
      if (l) { for (const im of l.images || []) if (im.blob) have.set('img:' + im.id, im.blob); }
      const bot = await join(s, r.id, g.data, have);
      bot.updated = r.updated;
      if (heal && hasEmptyBlob(bot) && (bot.images || []).filter((im) => !im.blob.size).length >= (l.images || []).filter((im) => !im.blob.size).length) continue; // 아직도 못 받았으면 그대로
      if (l && onBefore && !heal) await onBefore(l, r);
      await db.putBot(bot);
      // 방금 받은 그림은 클라우드에 이미 있으니 다시 올리지 않게 적어 둬요
      const sent = {};
      for (const im of bot.images || []) if (im.blob instanceof Blob && im.blob.size) sent['img:' + im.id] = im.blob.size + ':' + im.blob.type;
      await db.setKv(sentKey(r.id), sent);
      pulled.push({ id: r.id, name: r.name, by: heal ? '' : r.edited_by, heal });
    }
  }
  const remoteIds = new Map(remote.map((r) => [r.id, r]));
  for (const l of local) {
    const r = remoteIds.get(l.id);
    if (!r || (!r.deleted && (l.updated || 0) > r.updated)) {
      if (onProgress) onProgress(`☁️ "${l.name || '봇'}" 올리는 중`);
      await push(s, db, l);
      pushed++;
    }
  }
  return { pulled, pushed };
}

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
