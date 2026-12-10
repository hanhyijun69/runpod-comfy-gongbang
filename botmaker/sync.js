// 기기 간 동기화: 구글 클라우드 저장소(GCS) 버킷 하나에 봇을 올려두고 어느 기기에서든 이어서 써요.
// 인증은 Vertex AI에 쓰는 서비스 계정 JSON을 그대로 써요.
//
// 버킷 안 모양
//   bots/<봇id>.json      봇 글 (그림은 id만), 지운 봇은 {"id","deleted":true,"updated"}
//   blobs/<파일id>         그림·리스 모듈 같은 파일 (한 번 올리면 안 바뀜)
import * as db from './db.js';
import { vertexToken } from './ai.js';

const API = 'https://storage.googleapis.com/storage/v1/b/';
const UP = 'https://storage.googleapis.com/upload/storage/v1/b/';

let running = null;
const listeners = new Set();
export const status = { state: 'off', msg: '', at: 0 };
export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setStatus(state, msg = '') {
  Object.assign(status, { state, msg, at: Date.now() });
  for (const fn of listeners) try { fn(status); } catch {}
}

export function enabled(settings) { return !!(settings && settings.sa && settings.bucket); }

async function gcs(settings, url, opts = {}) {
  const token = await vertexToken(settings.sa);
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
  if (!res.ok) {
    let msg = res.status;
    try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch {}
    if (res.status === 403) msg = '버킷 권한이 없어요. 서비스 계정에 "저장소 개체 사용자" 역할을 주세요. (' + msg + ')';
    if (res.status === 404 && !opts.allow404) msg = '버킷을 못 찾았어요. 이름을 확인해 주세요. (' + msg + ')';
    const e = new Error(msg);
    e.status = res.status;
    throw e;
  }
  return res;
}

async function listAll(settings, prefix) {
  const out = [];
  let page = '';
  do {
    const u = `${API}${encodeURIComponent(settings.bucket)}/o?prefix=${encodeURIComponent(prefix)}&fields=items(name,metadata),nextPageToken${page ? '&pageToken=' + encodeURIComponent(page) : ''}`;
    const j = await (await gcs(settings, u)).json();
    out.push(...(j.items || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

async function upload(settings, name, blob, metadata = {}) {
  const boundary = 'gbm' + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, metadata });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);
  await gcs(settings, `${UP}${encodeURIComponent(settings.bucket)}/o?uploadType=multipart&fields=name`, {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
    body,
  });
}

async function download(settings, name) {
  return (await gcs(settings, `${API}${encodeURIComponent(settings.bucket)}/o/${encodeURIComponent(name)}?alt=media`)).blob();
}

// 봇 → 올릴 글 (파일은 id만)
function toRemote(bot) {
  const { syncedAt, ...rest } = bot;
  return {
    ...rest,
    images: bot.images.map(({ blob, up, ...im }) => ({ ...im, type: blob && blob.type })),
    risum: bot.risum ? { module: bot.risum.module, tailId: bot.risum.tailId } : undefined,
  };
}

// 로컬에서 지운 봇 기록
export async function markDeleted(id) {
  const t = (await db.getKv('tombstones')) || {};
  t[id] = Date.now();
  await db.setKv('tombstones', t);
}

let again = null;
export function syncNow(settings, live = null) {
  if (!enabled(settings)) { setStatus('off'); return Promise.resolve(); }
  if (running) {
    // 도는 중이면 끝난 뒤 한 번 더 돌려요 (그사이 바뀐 것도 올라가게)
    if (!again) again = running.catch(() => {}).then(() => { again = null; return syncNow(settings, live); });
    return again;
  }
  running = doSync(settings, live).finally(() => { running = null; });
  return running;
}

async function doSync(settings, live) {
  setStatus('busy', '동기화 중…');
  try {
    const [remoteBots, remoteBlobs] = await Promise.all([listAll(settings, 'bots/'), listAll(settings, 'blobs/')]);
    const blobSet = new Set(remoteBlobs.map((o) => o.name.slice('blobs/'.length)));
    const remote = new Map();
    for (const o of remoteBots) {
      const id = o.name.slice('bots/'.length).replace(/\.json$/, '');
      remote.set(id, { updated: Number((o.metadata && o.metadata.updated) || 0), deleted: (o.metadata && o.metadata.deleted) === '1' });
    }
    const locals = await db.listBots();
    const localMap = new Map(locals.map((b) => [b.id, b]));
    const tomb = (await db.getKv('tombstones')) || {};
    let pulled = 0, pushed = 0;

    // 1) 지운 봇 알리기
    for (const [id, at] of Object.entries(tomb)) {
      const r = remote.get(id);
      if (!r || (!r.deleted && r.updated <= at)) {
        await upload(settings, `bots/${id}.json`, new Blob([JSON.stringify({ id, deleted: true, updated: at })], { type: 'application/json' }), { updated: String(at), deleted: '1' });
        remote.set(id, { updated: at, deleted: true });
      }
      delete tomb[id];
    }
    await db.setKv('tombstones', tomb);

    // 2) 받기 (다른 기기에서 바뀐 것)
    if (live) localMap.set(live.id, live);
    for (const [id, r] of remote) {
      if (live && id === live.id) continue; // 지금 고치는 봇은 덮어쓰지 않아요
      const local = localMap.get(id);
      if (r.deleted) {
        if (local && (local.syncedAt || 0) >= (local.updated || 0)) { await db.deleteBot(id); localMap.delete(id); pulled++; }
        // 이 기기에서 지운 뒤 고친 거면 남겨 둬요 (아래에서 다시 올라가요)
        continue;
      }
      if (local && r.updated <= (local.syncedAt || 0)) continue; // 이미 받은 판
      const localChanged = local && local.updated > (local.syncedAt || 0);
      if (localChanged) {
        // 양쪽에서 다 고쳤어요: 이 기기 판은 사본으로 남겨요
        const copy = structuredClone(local);
        copy.id = crypto.randomUUID();
        copy.name = (local.name || '봇') + ' (이 기기 판)';
        copy.syncedAt = 0;
        copy.images = copy.images.map((im) => ({ ...im, up: false }));
        await db.putBot(copy);
        localMap.set(copy.id, copy);
      }
      const data = JSON.parse(await (await download(settings, `bots/${id}.json`)).text());
      const oldImgs = new Map(((local && local.images) || []).map((im) => [im.id, im]));
      for (const im of data.images || []) {
        const have = oldImgs.get(im.id);
        im.blob = have && have.blob ? have.blob : await download(settings, `blobs/${im.id}`).then((b) => new Blob([b], { type: im.type || b.type }));
        im.up = true;
        delete im.type;
      }
      if (data.risum) {
        const have = local && local.risum && local.risum.tailId === data.risum.tailId && local.risum.tail;
        data.risum.tail = have || await download(settings, `blobs/${data.risum.tailId}`);
      }
      data.syncedAt = r.updated;
      data.updated = r.updated;
      await db.putBot(data);
      localMap.set(id, data);
      pulled++;
    }

    // 3) 올리기 (이 기기에서 바뀐 것)
    for (const bot of localMap.values()) {
      const r = remote.get(bot.id);
      if (r && !r.deleted && (bot.syncedAt || 0) >= bot.updated) continue;
      for (const im of bot.images) {
        if (!blobSet.has(im.id)) { await upload(settings, `blobs/${im.id}`, im.blob); blobSet.add(im.id); }
        im.up = true;
      }
      if (bot.risum && !blobSet.has(bot.risum.tailId)) { await upload(settings, `blobs/${bot.risum.tailId}`, bot.risum.tail); blobSet.add(bot.risum.tailId); }
      const at = bot.updated;
      await upload(settings, `bots/${bot.id}.json`, new Blob([JSON.stringify(toRemote(bot))], { type: 'application/json' }), { updated: String(at) });
      const fresh = live && live.id === bot.id ? live : await db.getBot(bot.id);
      if (fresh) {
        fresh.images.forEach((im) => { if (blobSet.has(im.id)) im.up = true; });
        fresh.syncedAt = at;
        await db.putBot(fresh);
      }
      pushed++;
    }
    setStatus('ok', pulled || pushed ? `동기화됨 (받음 ${pulled}, 올림 ${pushed})` : '동기화됨');
    return { pulled, pushed };
  } catch (e) {
    setStatus('error', e.message);
    throw e;
  }
}

// 버킷 연결 시험
export async function testBucket(settings) {
  await gcs(settings, `${API}${encodeURIComponent(settings.bucket)}/o?maxResults=1&fields=items(name)`);
}
