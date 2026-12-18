// 예전 수파베이스(gongbang-botmaker)에 있던 봇·그림·이야기·설정을 폰 서버로 가져와요. (gongbang-import)
// 폰 서버가 켜져 있어야 해요. 폰에 이미 더 새것이 있으면 건드리지 않아요. 여러 번 돌려도 괜찮아요.
// 사용: node import.mjs [--only <봇 id>] [--no-images]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DATA = process.env.GB_DATA || path.join(os.homedir(), 'gongbang-data');
const conf = JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8'));
if (!conf.mail) { console.log('우편함(수파베이스) 연결이 없어요. gongbang-setup 에서 예전 클라우드 링크를 넣어 주세요.'); process.exit(1); }
const LOCAL = process.env.GB_LOCAL || 'http://127.0.0.1:' + (process.env.GB_PORT || 8792);
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const images = !args.includes('--no-images');

async function call(base, key, fn, body) {
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(base.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
      const t = await res.text();
      if (!res.ok) throw new Error(`${fn} ${res.status}: ${t.slice(0, 200)}`);
      return t ? JSON.parse(t) : null;
    } catch (e) { if (n >= 2) throw e; await new Promise((r) => setTimeout(r, 1500 * (n + 1))); }
  }
}
const remote = (fn, a = {}) => call(conf.mail.url, conf.mail.key, fn, { p_code: conf.mail.code || conf.code, ...a });
const local = (fn, a = {}) => call(LOCAL, 'phone', fn, { p_code: conf.code, ...a });

await local('bm_list').catch(() => { console.log('폰 서버가 꺼져 있어요. 먼저 gongbang 을 켜 주세요.'); process.exit(1); });
const mine = new Map((await local('bm_list')).map((b) => [b.id, b]));
const bots = (await remote('bm_list')).filter((b) => !only || b.id === only);
let nb = 0, np = 0, ni = 0;
const copyBlobs = async (group) => {
  if (!images) return;
  const have = new Map(((await local('bm_blob_list', { p_id: group })) || []).map((x) => [x.key, x]));
  for (const m of (await remote('bm_blob_list', { p_id: group })) || []) {
    const h = have.get(m.key);
    if (h && Number(h.size) === Number(m.size)) continue;
    const r = await remote('bm_blob_get', { p_id: group, p_key: m.key });
    if (!r || !r.b64) { console.log('  ⚠️ 그림 못 받음', group, m.key); continue; }
    await local('bm_blob_put', { p_id: group, p_key: m.key, p_type: r.type || m.type || '', p_size: m.size, p_b64: r.b64 });
    ni++;
  }
};
for (const b of bots) {
  const cur = mine.get(b.id);
  if (b.deleted) { if (!cur) await local('bm_delete', { p_id: b.id, p_updated: b.updated }); continue; }
  process.stdout.write(`📖 ${b.name || b.id} … `);
  await copyBlobs(b.id);
  if (!cur || cur.updated < b.updated) {
    const g = await remote('bm_get', { p_id: b.id });
    if (g && g.data) { await local('bm_put', { p_id: b.id, p_name: b.name || '', p_updated: g.updated, p_data: g.data }); nb++; }
  }
  const lp = new Map(((await local('bm_play_list', { p_bot: b.id })) || []).map((p) => [p.id, p]));
  for (const p of (await remote('bm_play_list', { p_bot: b.id })) || []) {
    if (p.deleted) continue;
    const c = lp.get(p.id);
    await copyBlobs('play:' + p.id);
    if (c && c.updated >= p.updated) continue;
    const g = await remote('bm_play_get', { p_id: p.id });
    if (!g || !g.data) continue;
    await local('bm_play_put', { p_id: p.id, p_bot: b.id, p_title: p.title || '', p_turns: p.turns || 0, p_updated: g.updated, p_data: g.data });
    np++;
  }
  console.log('끝');
}
if (!only) for (const key of ['playPrompt']) {
  const k = await remote('bm_kv_get', { p_key: key }).catch(() => null);
  if (k && k.data != null) await local('bm_kv_put', { p_key: key, p_updated: k.updated, p_data: k.data });
}
console.log(`✅ 가져오기 끝: 봇 ${nb}개, 이야기 ${np}개, 그림 ${ni}장 (이미 폰에 더 새것이 있던 건 건드리지 않았어요)`);
