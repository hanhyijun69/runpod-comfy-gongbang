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
export const listBots = () => tx('bots', 'readonly', (s) => s.getAll());
export const getBot = (id) => tx('bots', 'readonly', (s) => s.get(id));
export const putBot = (bot) => tx('bots', 'readwrite', (s) => s.put(bot));
export const deleteBot = (id) => tx('bots', 'readwrite', (s) => s.delete(id));
export const getKv = (k) => tx('kv', 'readonly', (s) => s.get(k));
export const setKv = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));
// 여러 개를 한 번에 (그림 파일 수백 개를 하나씩 따로 적으면 느려요)
export const setKvMany = (pairs) => tx('kv', 'readwrite', (s) => { for (const [k, v] of pairs) s.put(v, k); });
export const delKvMany = (keys) => tx('kv', 'readwrite', (s) => { for (const k of keys) s.delete(k); });
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
}
