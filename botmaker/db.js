// 폰 브라우저 안(IndexedDB)에 봇을 저장해요.
const DB_NAME = 'gongbang-botmaker';
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('bots')) db.createObjectStore('bots', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
  }));
}
// 📖 이야기 봇의 그림은 원본 봇의 그림을 가리켜요(sharedFrom = 그림이 들어 있는 봇 id). 저장할 땐 그림 파일을 빼고(용량·클라우드 중복 방지),
// 읽을 때 원본에서 파일을 끼워 줘요. 원본에 그 그림이 없으면 파일 없이 둬요.
const isShared = (im) => im && im.sharedFrom;
const hydrate = (bot, byId) => {
  if (!bot || !bot.story || !Array.isArray(bot.images)) return bot;
  for (const im of bot.images) {
    if (!isShared(im) || im.blob) continue;
    const o = byId(im.sharedFrom);
    const src = o && (o.images || []).find((x) => x.id === im.id);
    if (src && src.blob) im.blob = src.blob;
  }
  return bot;
};
const stripShared = (bot) => (bot && bot.story && Array.isArray(bot.images) && bot.images.some((im) => isShared(im) && im.blob)
  ? { ...bot, images: bot.images.map((im) => { if (!(isShared(im) && im.blob)) return im; const { blob, ...rest } = im; return rest; }) } : bot);
export const listBots = () => tx('bots', 'readonly', (s) => s.getAll()).then((all) => { const m = new Map(all.map((b) => [b.id, b])); return all.map((b) => hydrate(b, (id) => m.get(id))); });
export const getBot = (id) => open().then((db) => new Promise((resolve, reject) => {
  const t = db.transaction('bots', 'readonly'); const st = t.objectStore('bots');
  const r = st.get(id); let bot = null;
  r.onsuccess = () => {
    bot = r.result;
    if (!bot || !bot.story || !(bot.images || []).some((im) => isShared(im) && !im.blob)) return;
    const need = [...new Set(bot.images.filter((im) => isShared(im) && !im.blob).map((im) => im.sharedFrom))];
    const got = new Map();
    for (const oid of need) { const q = st.get(oid); q.onsuccess = () => { if (q.result) got.set(oid, q.result); }; }
    // 위 요청들이 끝난 뒤(같은 트랜잭션 안) 끼워 줘요
    const fin = st.get(id); fin.onsuccess = () => hydrate(bot, (x) => got.get(x));
  };
  t.oncomplete = () => resolve(bot);
  t.onerror = () => reject(t.error);
}));
export const putBot = (bot) => tx('bots', 'readwrite', (s) => s.put(stripShared(bot)));
export const deleteBot = (id) => tx('bots', 'readwrite', (s) => s.delete(id));
export const getKv = (k) => tx('kv', 'readonly', (s) => s.get(k));
export const setKv = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
}
