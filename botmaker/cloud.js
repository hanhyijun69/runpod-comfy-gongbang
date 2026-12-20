// ☁️ 클라우드 저장 (수파베이스): 폰·PC·Claude가 같은 봇을 봐요.
// 봇 글(JSON)은 botmaker_bots, 그림 같은 파일(Blob)은 botmaker_blobs. 모두 코드가 맞아야 읽고 써요.
// s.cloudPause: 이 기기만 동기화 일시정지 (받기·올리기 모두 안 해요. 다시 켜면 합쳐요)
export const configured = (s) => !!(s && s.cloud && s.cloud.url && s.cloud.key && s.cloud.code && !s.cloudPause);

// 📱 폰 서버 모드: s.cloud = { url: 폰 주소, key: 'phone', code, phone: true, mail: { url, key } (수파베이스 우편함) }
// PC는 폰의 임시 터널 주소로 붙어요. 주소가 바뀌면(폰에서 다시 켬) 우편함의 'phoneUrl' 을 읽어 알아서 따라가요.
let onConf = null;
export const setOnConfChange = (fn) => { onConf = fn; };
export const isPhone = (s) => !!(s && s.cloud && s.cloud.phone);
const onPhoneItself = (c) => typeof location !== 'undefined' && c && c.url === location.origin;
export async function phoneUrlRefresh(s) {
  const c = s && s.cloud;
  if (!c || !c.phone || !c.mail || !c.mail.url || onPhoneItself(c)) return false;
  try {
    const res = await fetch(c.mail.url.replace(/\/+$/, '') + '/rest/v1/rpc/bm_kv_get', {
      method: 'POST',
      headers: { apikey: c.mail.key, Authorization: 'Bearer ' + c.mail.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: c.code, p_key: 'phoneUrl' }),
    });
    const j = res.ok ? await res.json() : null;
    const u = j && j.data && j.data.url;
    if (u && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(u) && u !== c.url) { c.url = u; if (onConf) await onConf(s); return true; }
  } catch {}
  return false;
}
async function rpc(s, fn, args, again) {
  const c = s.cloud;
  let res;
  try {
    res = await fetch(c.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: c.code, ...args }),
    });
  } catch {
    if (c.phone && !again && await phoneUrlRefresh(s)) return rpc(s, fn, args, true);
    throw new Error(c.phone ? '📱 폰 서버에 연결하지 못했어요 (폰에서 Termux의 gongbang 이 켜져 있는지 봐 주세요)' : '클라우드에 연결하지 못했어요 (인터넷 확인)');
  }
  // 터널 주소가 죽으면 클라우드플레어가 오류 쪽지(530 등)를 줘요 → 새 주소로 한 번 더
  if (c.phone && !again && !onPhoneItself(c) && [502, 503, 504, 530, 1033].includes(res.status) && await phoneUrlRefresh(s)) return rpc(s, fn, args, true);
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
  // 📖 이야기 봇이 원본에서 빌려 쓰는 그림(sharedFrom)은 올리지 않아요 (원본 봇 쪽에 이미 있어요)
  if (bot && bot.story && Array.isArray(bot.images) && bot.images.some((im) => im && im.sharedFrom && im.blob)) bot = { ...bot, images: bot.images.map((im) => { if (!(im && im.sharedFrom && im.blob)) return im; const { blob, ...rest } = im; return rest; }) };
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
        // 클라우드에 지금 없는 그림(다른 기기가 지워서 정리된 것)을 이 기기가 다시 살렸으면, '이미 올렸다'는 기록을 지워서 파일도 다시 올려요 (안 그러면 글만 있고 그림은 빈 채로 남아요)
        const there = new Set((g.blobs || []).map((x) => x.key));
        for (const k of Object.keys(sent)) if (!there.has(k)) delete sent[k];
        await db.putBot(bot);
        merged = true;
      }
    }
  } else if (r && !r.deleted && base && (bot.updated || 0) !== base.updated && (bot.updated || 0) <= r.updated) {
    // 이 기기 시계가 느려서 방금 고친 시각이 클라우드보다 옛날로 찍힌 경우: 그대로 올리면 서버가 조용히 무시해요(더 새것만 받음). 클라우드는 마지막으로 맞춘 그대로니 시각만 앞으로 당겨 올려요
    bot = { ...bot, updated: r.updated + 1 };
    await db.putBot(bot);
  }
  if (r && r.deleted) for (const k of Object.keys(sent)) delete sent[k]; // 클라우드에서 지워진 봇을 다시 올릴 땐 그림 파일도 지워져 있으니 전부 다시 올려요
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
  const put = await rpc(s, 'bm_put', { p_id: bot.id, p_name: bot.name || '', p_updated: updated, p_data: data });
  if (put === false) { await db.setKv(sentKey(bot.id), sent); return { stale: true }; } // (서버가 알려 주면) 그 사이 클라우드가 더 새것이 됨 → 기준을 바꾸지 않고 다음에 받아서 합쳐요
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
export async function sync(s, db, { onBefore, onProgress, only, skip } = {}) { // only: 봇 id 목록이면 그 봇들만 맞춰요 · skip: 이 기기에서 지웠는데 아직 클라우드에 못 알린 봇 id (다시 받아 오지 않게)
  if (!configured(s)) return { pulled: [], pushed: 0 };
  const want = only ? new Set(only) : null;
  const remote = ((await rpc(s, 'bm_list', {})) || []).filter((r) => (!want || want.has(r.id)) && !(skip && skip.has(r.id)));
  const local = (await db.listBots()).filter((b) => !want || want.has(b.id));
  const byId = new Map(local.map((b) => [b.id, b]));
  const pulled = [];
  const done = new Set(), late = new Set();
  let pushed = 0;
  // 봇 하나가 탈이 나도(그림 하나가 안 받아짐, 서버 오류 등) 나머지 봇은 계속 맞춰요. 예전엔 첫 오류에서 전부 멈춰서 봇 하나 때문에 모든 봇이 안 맞춰졌어요
  let error = null;
  const guard = async (name, fn) => { try { await fn(); } catch (e) { if (/연결하지 못했어요|코드가 틀렸어요/.test(e.message)) throw e; error ||= `"${name || '봇'}": ${e.message}`; } };
  for (const r of remote) await guard(r.name, async () => {
    const l = byId.get(r.id);
    if (r.deleted) { if (l && (l.updated || 0) <= r.updated) { await db.deleteBot(r.id); pulled.push({ id: r.id, name: r.name, deleted: true }); } return; }
    const base = l ? await db.getKv(baseKey(r.id)) : null;
    const localChanged = !!(l && base && (l.updated || 0) !== base.updated); // 시계가 느린 기기는 고친 시각이 기준보다 옛날일 수도 있어요
    if (localChanged && (l.updated || 0) !== r.updated && r.updated > base.updated) {
      // 이 기기도, 클라우드도 마지막으로 맞춘 뒤에 바뀌었어요 → 덮지 않고 합쳐요
      if (onProgress) onProgress(`☁️ "${r.name || '봇'}" 합치는 중`);
      if (onBefore) await onBefore(l, r);
      const res = await push(s, db, l, { remote: r });
      if (res.merged) pulled.push({ id: r.id, name: r.name, by: r.edited_by, merged: true });
      done.add(r.id);
      return;
    }
    if (l && !base && (l.updated || 0) === r.updated && !hasEmptyBlob(l)) await setBase(db, r.id, r.updated, split(l).data); // 처음 한 번: 지금 모습을 기준으로 적어 둬요
    if (localChanged && r.updated === base.updated && (l.updated || 0) < r.updated) { late.add(r.id); return; } // 클라우드는 그대로, 이 기기만 고쳤는데 시각이 뒤처짐 → 받아 덮지 말고 올려요
    if (!l || (l.updated || 0) < r.updated || ((l.updated || 0) === r.updated && hasEmptyBlob(l))) {
      const heal = !!l && (l.updated || 0) === r.updated;
      if (onProgress) onProgress(`☁️ "${r.name || '봇'}" 받는 중`);
      const g = await rpc(s, 'bm_get', { p_id: r.id });
      if (!g || !g.data || !g.data.id) return;
      const have = new Map();
      if (l) { for (const im of l.images || []) if (im.blob) have.set('img:' + im.id, im.blob); }
      const sentOld = (l && (await db.getKv(sentKey(r.id)))) || {};
      const fresh = new Set((g.blobs || []).filter((x) => { const mb = have.get(x.key); return mb && mb.size !== x.size && sentOld[x.key] === mb.size + ':' + mb.type; }).map((x) => x.key));
      const bot = await join(s, r.id, g.data, have, fresh);
      bot.updated = r.updated;
      if (heal && hasEmptyBlob(bot) && (bot.images || []).filter((im) => im.blob instanceof Blob && !im.blob.size).length >= (l.images || []).filter((im) => im.blob instanceof Blob && !im.blob.size).length) return; // 아직도 못 받았으면 그대로
      if (l && onBefore && !heal) await onBefore(l, r);
      await db.putBot(bot);
      // 방금 받은 그림은 클라우드에 이미 있으니 다시 올리지 않게 적어 둬요
      const sent = {};
      for (const im of bot.images || []) if (im.blob instanceof Blob && im.blob.size) sent['img:' + im.id] = im.blob.size + ':' + im.blob.type;
      await db.setKv(sentKey(r.id), sent);
      if (!hasEmptyBlob(bot)) await setBase(db, r.id, r.updated, g.data);
      pulled.push({ id: r.id, name: r.name, by: heal ? '' : r.edited_by, heal });
    }
  });
  const remoteIds = new Map(remote.map((r) => [r.id, r]));
  for (const l of local) await guard(l.name, async () => {
    const r = remoteIds.get(l.id);
    if (done.has(l.id)) return;
    if (!r || (!r.deleted && ((l.updated || 0) > r.updated || late.has(l.id)))) {
      if (onProgress) onProgress(`☁️ "${l.name || '봇'}" 올리는 중`);
      const res = await push(s, db, l, { remote: r || null });
      if (res.merged) pulled.push({ id: l.id, name: l.name, by: r.edited_by, merged: true });
      pushed++;
    }
  });
  return { pulled, pushed, error };
}

export const backupStatus = (s) => rpc(s, 'bm_backup_status', {});
// 'Claude 고치는 중' 표시 (폰 서버 모드에서만 · 우편함에서 읽어요)
export const locks = (s) => (isPhone(s) ? rpc(s, 'bm_locks', {}).then((r) => r || []).catch(() => []) : Promise.resolve([]));
export const phoneStatus = (s) => fetch(s.cloud.url.replace(/\/+$/, '') + '/phone/status').then((r) => r.json());
// 🛟 백업에서 되살리기: 백업 목록, 그리고 봇 글·그림 / 플레이 이야기 되살리기 (서버가 되살리기 직전 상태를 'pre-restore-…' 로 먼저 저장해요)
export const backupList = (s) => rpc(s, 'bm_backup_list', {});
export const backupRestore = (s, label, botId, what) => rpc(s, 'bm_backup_restore', { p_label: label, p_bot: botId, p_what: what });

// 💾 백업 파일용: 클라우드 전체를 읽어요 (봇·그림·플레이)
export const rawRpc = rpc;
export const botGet = (s, id) => rpc(s, 'bm_get', { p_id: id });
export const blobList = (s, id) => rpc(s, 'bm_blob_list', { p_id: id });
export const blobGetRaw = (s, id, key) => rpc(s, 'bm_blob_get', { p_id: id, p_key: key });
export async function botList(s) { return (await rpc(s, 'bm_list', {})) || []; }
// 되살린 봇은 클라우드 것을 이기게: 예전에 맞춘 기준과 올린 기록을 비워요
export async function forgetBot(db, id) { await db.setKv(baseKey(id), null); await db.setKv(sentKey(id), null); }
export async function check(s) {
  await rpc(s, 'bm_list', {});
  return true;
}

// ---------- ▶ 플레이 이야기 · 함께 쓰는 설정 ----------
export const playList = (s, botId) => rpc(s, 'bm_play_list', { p_bot: botId }).then((r) => r || []);
export const playGet = (s, id) => rpc(s, 'bm_play_get', { p_id: id });
export const playPut = (s, p) => rpc(s, 'bm_play_put', { p_id: p.id, p_bot: p.botId, p_title: p.title || '', p_turns: ((p.snap && p.snap.message) || []).length, p_updated: p.updated || Date.now(), p_data: p });

// ---- 이야기 증분 저장: 마지막으로 올린 모습의 지문(해시 나무)을 기억해 두고, 바뀐 곳만 보내요 ----
// 서버가 가진 이야기가 그때 그대로일 때만 고쳐지고(bm_play_patch), 조금이라도 어긋나면 예전처럼 전체를 올려요.
const PT_DEPTH = 3; // 이 깊이까지는 나눠서 비교해요 (예: snap → message → 한 메시지)
const cyrb = (str) => {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + '.' + str.length.toString(36);
};
// 나무 마디: {t:'o', h, c:{키: 마디}} · {t:'a', h, c:[마디]} · {t:'l', h}
export function playTree(v, d = 0) {
  if (d < PT_DEPTH && v && typeof v === 'object') {
    if (Array.isArray(v)) { const c = v.map((x) => playTree(x, d + 1)); return { t: 'a', h: cyrb('[' + c.map((x) => x.t + x.h).join(',')), c }; }
    const c = {}; const ks = Object.keys(v).sort();
    for (const k of ks) c[k] = playTree(v[k], d + 1);
    return { t: 'o', h: cyrb('{' + ks.map((k) => JSON.stringify(k) + ':' + c[k].t + c[k].h).join(',')), c };
  }
  return { t: 'l', h: cyrb(JSON.stringify(v === undefined ? null : v)) };
}
// 예전 나무(o)와 새 나무(n, 값 v)를 비교해 서버에서 그대로 따라 할 고치기 목록을 만들어요
export function playDiff(o, n, v, path = [], ops = []) {
  if (o.h === n.h && o.t === n.t) return ops;
  if (o.t === 'o' && n.t === 'o') {
    for (const k of Object.keys(n.c)) { if (!(k in o.c)) ops.push({ p: [...path, k], v: v[k] }); else playDiff(o.c[k], n.c[k], v[k], [...path, k], ops); }
    for (const k of Object.keys(o.c)) if (!(k in n.c)) ops.push({ p: [...path, k], d: 1 });
    return ops;
  }
  if (o.t === 'a' && n.t === 'a') {
    const ol = o.c.length, nl = n.c.length;
    if (nl !== ol) ops.push({ p: path, n: nl, add: nl > ol ? v.slice(ol) : [] });
    for (let i = 0; i < Math.min(ol, nl); i++) playDiff(o.c[i], n.c[i], v[i], [...path, String(i)], ops);
    return ops;
  }
  if (!path.length) throw new Error('root');
  ops.push({ p: path, v });
  return ops;
}
// 이 diff 를 JS 로 그대로 적용해요 (시험용 · 서버 bm_play_patch 와 같은 규칙)
export function playApply(doc, ops) {
  const d = JSON.parse(JSON.stringify(doc));
  for (const op of ops) {
    const par = op.p.slice(0, -1).reduce((x, k) => (x == null ? x : x[k]), d);
    const last = op.p[op.p.length - 1];
    if ('n' in op) { const a = par[last]; const k = op.n - op.add.length; if (!Array.isArray(a) || k < 0 || k > a.length) throw new Error('bad array op'); par[last] = a.slice(0, k).concat(op.add); }
    else if (par == null || typeof par !== 'object') throw new Error('no parent');
    else if (op.d) { if (Array.isArray(par)) throw new Error('del in array'); delete par[last]; }
    else { if (Array.isArray(par) && !(+last < par.length)) throw new Error('index'); par[last] = op.v; }
  }
  return d;
}
const sentPlayKey = (id) => 'playSent:' + id;
export const playForget = (db, id) => db.setKv(sentPlayKey(id), null);
// 클라우드에서 받은 이야기: 서버가 가진 모습 그대로를 기준으로 적어 둬요 (다음 저장부터 바로 조금씩 보내요)
export async function playSeen(db, id, data, updated) {
  try { await db.setKv(sentPlayKey(id), { updated, tree: playTree(JSON.parse(JSON.stringify(data))), n: 0, at: Date.now() }); } catch {}
}
export const PLAY_FULL_EVERY = 150, PLAY_FULL_MS = 6 * 60 * 60 * 1000; // 혹시 모를 어긋남 대비로 가끔은 전체를 올려요
// 이야기 올리기: 바뀐 곳만(patch) 보내고, 처음이거나 기준이 어긋나면 전체(full)를 보내요.
// 돌려주는 값: { mode: 'patch'|'full'|'same'|'stale'|'conflict', bytes: 보낸 글 크기, full: 전체였다면 크기 }
// conflict: 이 기기가 마지막으로 본 뒤에 클라우드의 이야기가 바뀜(다른 기기·Claude) → 덮지 않고 알려요. force 면 그래도 이 기기 것으로 덮어요.
export async function playPush(s, db, p, { force } = {}) {
  const doc = JSON.parse(JSON.stringify(p));
  const tree = playTree(doc);
  const updated = doc.updated || Date.now();
  const st = await db.getKv(sentPlayKey(p.id)).catch(() => null);
  const meta = { p_id: p.id, p_bot: p.botId, p_title: p.title || '', p_turns: ((doc.snap && doc.snap.message) || []).length };
  if (st && st.tree && st.tree.h === tree.h && st.updated === updated) return { mode: 'same', bytes: 0 };
  let full = null;
  if (st && st.tree && (st.n || 0) < PLAY_FULL_EVERY && Date.now() - (st.at || 0) < PLAY_FULL_MS && updated >= st.updated) {
    let ops = null;
    try { ops = playDiff(st.tree, tree, doc); } catch { ops = null; }
    if (ops) {
      const body = JSON.stringify(ops);
      full = JSON.stringify(doc).length;
      if (body.length < full * 0.5) {
        let ok = false;
        try { ok = await rpc(s, 'bm_play_patch', { ...meta, p_base: st.updated, p_updated: updated, p_ops: ops }); }
        catch (e) { if (/연결하지 못했어요|bad code|코드가 틀렸어요/.test(e.message)) throw e; ok = false; } // 서버 쪽 문제면 전체로 다시
        if (ok === true) { await db.setKv(sentPlayKey(p.id), { updated, tree, n: (st.n || 0) + 1, at: st.at }); return { mode: 'patch', bytes: body.length, full }; }
      }
    }
  }
  // 전체를 올리기 전에: 클라우드 것이 이 기기가 마지막으로 맞춘 모습에서 더 나아갔는지 봐요. 예전엔 그냥 덮어서, 열어 둔 채 오래된 화면에서 한마디 보내면 다른 기기에서 진행한 이야기가 통째로 사라졌어요
  if (st && !force) {
    let row = null;
    try { row = ((await rpc(s, 'bm_play_list', { p_bot: p.botId })) || []).find((x) => x.id === p.id) || null; } catch (e) { if (/연결하지 못했어요|bad code|코드가 틀렸어요/.test(e.message)) throw e; }
    if (row && row.deleted) { await playForget(db, p.id); return { mode: 'stale', bytes: 0 }; }
    if (row && row.updated > st.updated && row.updated !== updated) return { mode: 'conflict', bytes: 0, remote: row.updated };
  }
  const body = JSON.stringify(doc);
  const ok = await rpc(s, 'bm_play_put', { ...meta, p_updated: updated, p_data: doc });
  if (ok === false) { await playForget(db, p.id); return { mode: 'stale', bytes: body.length, full: body.length }; } // 클라우드가 더 새것: 기준을 비워 둬요
  await db.setKv(sentPlayKey(p.id), { updated, tree, n: 0, at: Date.now() });
  return { mode: 'full', bytes: body.length, full: body.length };
}
export const playDelete = (s, id) => rpc(s, 'bm_play_delete', { p_id: id, p_updated: Date.now() });
export const kvGet = (s, key) => rpc(s, 'bm_kv_get', { p_key: key });
// 🔑 비밀값(NAI 토큰): 폰 서버 모드에서만, 폰 안에만 저장돼요 (수파베이스 우편함엔 안 올라가요)
export const secretGet = (s, key) => (isPhone(s) ? rpc(s, 'bm_secret_get', { p_key: key }) : Promise.resolve(null));
export const secretPut = (s, key, updated, data) => (isPhone(s) ? rpc(s, 'bm_secret_put', { p_key: key, p_updated: updated, p_data: data }) : Promise.resolve(null));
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
