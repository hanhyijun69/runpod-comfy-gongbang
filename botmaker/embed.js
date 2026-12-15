// 🧠 뜻으로 옛 기억 찾기 (Voyage AI 임베딩)
// - 키·켜기는 이 기기(설정)에만 저장돼요. 키가 없거나 꺼져 있으면 아무것도 안 부르고, 기존 글자(바이그램) 검색만 써요.
// - 켜면 옛 사건 줄·옛 대화 글이 Voyage 서버로 나가요(뜻 숫자로 바꾸려고). 그래서 기본은 꺼짐 + 안내 문구.
// - 한 번 숫자로 바꾼 글은 이 기기에 저장해 두고 다시 안 불러요. 매 턴: 지금 말 1번 + (새 글이 있으면) 글 묶음 1번.
import * as db from './db.js';

const URL = 'https://api.voyageai.com/v1/embeddings';
export const EMBED_MODEL = 'voyage-4-large'; // 기본 (설정에서 바꿀 수 있어요)
export const modelOf = (s) => String(s.embedModel || '').trim() || EMBED_MODEL;
const DIM = 256; // 작게 받아 저장·계산을 가볍게 (voyage-4/3.5 계열은 256·512·1024·2048 지원)
export const PRICE_PER_M = 0.12; // 달러 / 백만 토큰 (voyage-4-large, 중개 사이트 공개 가격 기준 대략. lite 계열은 더 싸요)
export const SEM_MIN = 0.45; // 이보다 뜻이 가까워야 후보로 (키를 넣고 실제 글로 시험하며 조정할 값)
const BATCH = 64; // 한 번에 보내는 글 수
const PER_TURN = 192; // 한 턴에 새로 바꾸는 글 최대 수 (오래된 이야기는 몇 턴에 걸쳐 채워져요)
const MAXCH = 600; // 글 하나에서 쓰는 글자 수

export const isOn = (s) => !!(s.embedOn && String(s.voyageKey || '').trim());

const hashOf = (t, m) => hashOf0(m + '|' + t);
const hashOf0 = (t) => { let a = 5381, b = 52711; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; } return a.toString(36) + b.toString(36) + t.length; };

let cache = null; let saveT = 0; let loading = null;
const loadCache = () => (cache ? Promise.resolve(cache) : loading || (loading = db.getKv('embCache').then((v) => { cache = v && v.m instanceof Map ? v.m : new Map(); return cache; }, () => (cache = new Map()))));
const saveCache = () => { clearTimeout(saveT); saveT = setTimeout(() => { if (cache) { if (cache.size > 30000) { for (const k of [...cache.keys()].slice(0, cache.size - 24000)) cache.delete(k); } db.setKv('embCache', { m: cache }).catch(() => {}); } }, 3000); };

// 쓴 횟수·토큰 (이 기기, 설정에 저장돼요)
export const statsOf = (s) => (s.embedStats ||= { calls: 0, tokens: 0, fails: 0, day: '', today: 0 });
export const costOf = (st) => (st.tokens || 0) / 1e6 * PRICE_PER_M;
const noteCall = (s, tokens, ok, save) => { const st = statsOf(s); const d = new Date().toLocaleDateString('sv-SE'); if (st.day !== d) { st.day = d; st.today = 0; } if (ok) { st.calls++; st.today++; st.tokens += tokens || 0; } else st.fails++; try { save && save(); } catch { /* 저장 실패는 무시 */ } };

async function call(s, texts, type, save) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + String(s.voyageKey).trim() }, body: JSON.stringify({ input: texts, model: modelOf(s), input_type: type, output_dimension: DIM, truncation: true }), signal: ctl.signal });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('보야지 ' + res.status + ' ' + String((j && (j.detail || (j.error && j.error.message))) || '').slice(0, 120));
    noteCall(s, j.usage && j.usage.total_tokens, true, save);
    return (j.data || []).sort((a, b) => a.index - b.index).map((x) => Float32Array.from(x.embedding));
  } catch (e) { noteCall(s, 0, false, save); throw e; } finally { clearTimeout(to); }
}
const norm = (v) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n; return v; };
const dot = (a, b) => { let r = 0; for (let i = 0; i < a.length; i++) r += a[i] * b[i]; return r; };

// 지금 말(query)과 뜻이 가까운 글 찾기. texts: 후보 글 배열. 돌려주는 값: Map(글 번호 → 가까운 정도 0~1). 실패·꺼짐이면 빈 Map (그냥 글자 검색만 써요)
export async function similar(s, query, texts, save, { budgetMs = 7000 } = {}) {
  const out = new Map();
  if (!isOn(s) || !String(query || '').trim() || !texts.length) return out;
  const c = await loadCache();
  const keys = texts.map((t) => hashOf(String(t).slice(0, MAXCH), modelOf(s)));
  const need = []; keys.forEach((k, i) => { if (!c.has(k) && need.length < PER_TURN) need.push(i); });
  const work = (async () => {
    const q = norm((await call(s, [String(query).slice(0, 1500)], 'query', save))[0]);
    for (let o = 0; o < need.length; o += BATCH) {
      const part = need.slice(o, o + BATCH);
      const vs = await call(s, part.map((i) => String(texts[i]).slice(0, MAXCH)), 'document', save);
      part.forEach((i, j) => { if (vs[j]) c.set(keys[i], norm(vs[j])); });
      saveCache();
    }
    return q;
  })();
  let q = null;
  try { q = await Promise.race([work, new Promise((r) => setTimeout(r, budgetMs, null))]); if (!q) out.err = '시간이 걸려서 이번엔 글자 검색만 썼어요'; } catch (e) { q = null; out.err = String(e && e.message || e) + (e instanceof TypeError ? ' (브라우저가 막았을 수 있어요)' : ''); }
  work.catch(() => {}); // 늦게 끝나도 저장은 되니 다음 턴에 이어져요
  if (!q) return out;
  keys.forEach((k, i) => { const v = c.get(k); if (v) { const sc = dot(q, v); if (sc >= SEM_MIN) out.set(i, sc); } });
  return out;
}
export const clearCache = async () => { cache = new Map(); await db.setKv('embCache', { m: cache }).catch(() => {}); };
export const cacheSize = async () => (await loadCache()).size;
