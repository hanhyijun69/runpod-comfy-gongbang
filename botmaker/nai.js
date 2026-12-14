// 🖼 NovelAI(NAI) 그림 엔진: 런팟 공방 대신 내 NAI 구독으로 그려요.
// - 공방 통로(gongbang.js)와 같은 모양의 작업 번호('nai:…')를 돌려줘서, 앱의 나머지 코드는 그대로 써요.
// - 토큰은 이 기기(설정)에만 있고 어디로도 안 올라가요. 기본은 브라우저에서 NAI로 바로 부르고,
//   막히면(CORS) 내 구독 연결 프로그램(/nai)을 거쳐서 불러요.
// - 레퍼런스(바이브·캐릭터 레퍼)는 안 써요: 인물마다 고정한 외형 태그로 일관성을 맞춰요. (레퍼는 장당 +5 안라스)
const NAI_URL = 'https://image.novelai.net/ai/generate-image';
export const NAI_MODELS = [
  ['nai-diffusion-5-full', 'NAI 5 Full (최신·문장도 됨·추천)'],
  ['nai-diffusion-4-5-full', 'NAI 4.5 Full (제한 없음·안정)'],
  ['nai-diffusion-5-curated', 'NAI 5 Curated'],
  ['nai-diffusion-4-5-curated', 'NAI 4.5 Curated'],
];
export const NAI_STYLE_DEFAULT = 'very aesthetic, clean lineart, soft cel shading, bright colors';
// Opus 무료 조건: 한 장씩 · 1024×1024(1,048,576px) 이하 · 28스텝 이하
const SIZES = { portrait: [832, 1216], landscape: [1216, 832], square: [1024, 1024] };
const NEG_BASE = 'lowres, worst quality, bad quality, jpeg artifacts, blurry, text, logo, signature, watermark, bad anatomy, extra fingers, missing fingers, multiple views';

const jobs = new Map(); // 'nai:…' → {state, items, total, character, ctl}
let seq = 0;
const newId = () => `nai:${Date.now().toString(36)}${(seq++).toString(36)}`;
const rnd = () => Math.floor(Math.random() * 2 ** 32);

export const hasToken = (s) => !!String(s.naiToken || '').trim();
export const isNai = (id) => String(id || '').startsWith('nai:');

// ---- 태그 변환: 공방(anima) 방식 → NAI 방식 ----
// (태그:1.3) → 1.3::태그:: , (태그) [태그] \( → 괄호만 벗김, 중복 태그 제거
export function toNaiTags(text) {
  let t = String(text || '').replace(/\\\(/g, '\u0001').replace(/\\\)/g, '\u0002').replace(/<lora:[^>]*>/gi, '');
  for (let i = 0; i < 4; i++) t = t.replace(/\(([^()]*?):\s*(-?\d*\.?\d+)\)/g, (m, a, w) => (Number(w) === 1 ? a : `${w}::${a.trim()}::`));
  t = t.replace(/[()[\]{}]/g, '').replace(/\u0001/g, '(').replace(/\u0002/g, ')');
  const seen = new Set(); const out = [];
  for (const part of t.split(/\s*,\s*/)) {
    const k = part.trim(); if (!k) continue;
    const key = k.toLowerCase(); if (seen.has(key)) continue;
    seen.add(key); out.push(k);
  }
  return out.join(', ');
}
const COUNT = /^(\d+\+?\s*(girl|boy|other)s?|solo|solo focus)$/i;
// 외형 태그에서 인원수 태그(1girl 등)만 따로 빼요: 인원수는 장면(base)에, 나머지는 인물 칸(char)에
function splitCount(tags) {
  const count = []; const rest = [];
  for (const k of String(tags || '').split(/\s*,\s*/).filter(Boolean)) (COUNT.test(k) ? count : rest).push(k);
  return { count, rest };
}
const genderWord = (count) => { const j = count.join(' ').toLowerCase(); return /girl/.test(j) ? 'girl' : /boy/.test(j) ? 'boy' : ''; };

// chars: [{appearance, outfit}] , scene: 장면 태그, style: 그림체 태그
export function buildPrompt({ chars = [], scene = '', style = '', negative = '' }) {
  const parts = chars.map((c) => {
    const { count, rest } = splitCount(toNaiTags(c.appearance));
    return { count, caption: [genderWord(count), ...rest, toNaiTags(c.outfit)].filter(Boolean).join(', ') };
  });
  const tally = { girl: 0, boy: 0, other: 0 };
  for (const p of parts) tally[genderWord(p.count) || 'other']++;
  const countTags = [tally.girl && (tally.girl === 1 ? '1girl' : `${tally.girl}girls`), tally.boy && (tally.boy === 1 ? '1boy' : `${tally.boy}boys`), tally.other && (tally.other === 1 ? '' : `${tally.other}others`)].filter(Boolean);
  if (parts.length === 1) countTags.push('solo');
  if (parts.length) scene = String(scene || '').split(/\s*,\s*/).filter((k) => !COUNT.test(k.trim()) && !/^[23]people$/i.test(k.trim())).join(', ');
  const base = toNaiTags([...countTags, scene, style].filter(Boolean).join(', '));
  const n = parts.length;
  const centers = (i) => ({ x: n > 1 ? +((i + 0.5) / n).toFixed(2) : 0.5, y: 0.5 });
  return {
    base,
    chars: parts.map((p, i) => ({ char_caption: p.caption, centers: [centers(i)] })),
    negative: [NEG_BASE, toNaiTags(negative)].filter(Boolean).join(', '),
    coords: n > 1,
  };
}

// ---- NAI 호출 ----
function requestBody({ model, prompt, size, seed }) {
  const [width, height] = SIZES[size] || SIZES.portrait;
  const empty = prompt.chars.map((c) => ({ char_caption: '', centers: c.centers }));
  return {
    input: prompt.base,
    model: model || NAI_MODELS[0][0],
    action: 'generate',
    parameters: {
      params_version: 3, width, height, scale: 5, sampler: 'k_euler_ancestral', steps: 28, n_samples: 1, seed,
      ucPreset: 4, qualityToggle: false, autoSmea: false, dynamic_thresholding: false, controlnet_strength: 1, legacy: false,
      add_original_image: true, cfg_rescale: 0, noise_schedule: 'karras', legacy_v3_extend: false, skip_cfg_above_sigma: null,
      use_coords: prompt.coords, legacy_uc: false, normalize_reference_strength_multiple: true, inpaintImg2ImgStrength: 1,
      deliberate_euler_ancestral_bug: false, prefer_brownian: true,
      characterPrompts: prompt.chars.map((c) => ({ prompt: c.char_caption, uc: '', center: c.centers[0], enabled: true })),
      v4_prompt: { caption: { base_caption: prompt.base, char_captions: prompt.chars }, use_coords: prompt.coords, use_order: true },
      v4_negative_prompt: { caption: { base_caption: prompt.negative, char_captions: empty }, legacy_uc: false },
      negative_prompt: prompt.negative,
    },
  };
}
const relayBase = (s) => String(s.subUrl || 'http://127.0.0.1:8790').replace(/\/+$/, '');
async function post(s, body, signal) {
  const token = String(s.naiToken || '').trim();
  if (!token) throw new Error('⚙︎ 설정에서 NAI 토큰을 넣어 주세요');
  const json = JSON.stringify(body);
  let res;
  if (s.naiVia !== 'relay') {
    try { res = await fetch(NAI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, Accept: 'application/x-zip-compressed, application/zip, image/png' }, body: json, signal }); }
    catch (e) { if (e.name === 'AbortError') throw e; res = null; } // 브라우저가 막은 것(CORS)이면 연결 프로그램으로
  }
  if (!res) {
    try {
      res = await fetch(relayBase(s) + '/nai', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nai-Token': token, ...(s.subToken ? { 'X-Relay-Token': s.subToken } : {}) }, body: json, signal });
    } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('NAI에 닿지 않아요. 브라우저가 직접 부르는 걸 막았고, 구독 연결 프로그램(/nai)도 안 닿아요. 연결 프로그램을 최신으로 켜 주세요'); }
  }
  if (res.status === 401) throw new Error('NAI 토큰이 맞지 않아요 (설정에서 다시 넣어 주세요)');
  if (res.status === 402) throw new Error('NAI 안라스가 모자라요 (Opus 무료 조건을 벗어난 크기·스텝이거나 구독이 끝났을 수 있어요)');
  if (res.status === 429) throw new Error('NAI가 너무 빨리 부른다고 해요. 잠시 뒤 다시 해 주세요');
  if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`NAI 오류 (${res.status}) ${t.slice(0, 120)}`); }
  return new Uint8Array(await res.arrayBuffer());
}

// 응답은 zip 한 장(그림 1장). 압축 안 된 것·deflate 둘 다 읽어요. zip이 아니고 바로 png면 그대로 써요.
export async function unzipFirst(u8) {
  if (u8[0] === 0x89 && u8[1] === 0x50) return new Blob([u8], { type: 'image/png' });
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x04034b50) throw new Error('NAI가 이상한 답을 줬어요');
  const method = dv.getUint16(8, true); let csize = dv.getUint32(18, true);
  const nlen = dv.getUint16(26, true), elen = dv.getUint16(28, true), start = 30 + nlen + elen;
  if (!csize) { // 크기가 뒤에 적힌 zip: 중앙 목록에서 읽어요
    for (let i = u8.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { const cd = dv.getUint32(i + 16, true); csize = dv.getUint32(cd + 20, true); break; }
  }
  const data = u8.subarray(start, start + csize);
  if (method === 0) return new Blob([data], { type: 'image/png' });
  if (method !== 8) throw new Error('NAI 그림 압축 방식을 몰라요');
  const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  return new Blob([out], { type: 'image/png' });
}
async function draw(s, one, signal) {
  const u8 = await post(s, requestBody(one), signal);
  return unzipFirst(u8);
}

// ---- 공방과 같은 모양의 작업 ----
function run(job, s, todo) {
  job.ctl = new AbortController();
  (async () => {
    job.state = 'running';
    for (const it of job.items) {
      if (job.ctl.signal.aborted) { it.state = 'cancelled'; continue; }
      it.state = 'running';
      try { it.blob = await draw(s, todo(it), job.ctl.signal); it.state = 'done'; job.done++; }
      catch (e) { if (job.ctl.signal.aborted) { it.state = 'cancelled'; continue; } it.state = 'error'; it.error = e.message || String(e); job.failed++; }
    }
    job.state = job.ctl.signal.aborted ? 'cancelled' : 'finished';
  })();
}
const cfg = (s) => ({ model: s.naiModel || NAI_MODELS[0][0] });
const styleOf = (s, style) => (style != null && style !== '' ? style : (s.naiStyle != null ? s.naiStyle : NAI_STYLE_DEFAULT));

// 인물 그림 여러 장 (gb.startJob 과 같은 인자)
export function startJob(s, { character, look, outfit, scenes, seed, style, naiStyle }) {
  const o = (look.outfits || []).find((x) => x.name === outfit) || { name: outfit || 'default', tags: '' };
  const id = newId();
  const job = { id, state: 'queued', character, total: scenes.length, done: 0, failed: 0, items: scenes.map((sc) => ({ key: `${o.name}|${sc.name}`, scene: sc.name, outfit: o.name, state: 'queued', seed: Number.isInteger(seed) && seed >= 0 ? seed : rnd(), prompt: sc.prompt, size: 'portrait' })) };
  jobs.set(id, job);
  run(job, s, (it) => ({ ...cfg(s), size: it.size, seed: it.seed, prompt: buildPrompt({ chars: [{ appearance: look.appearance, outfit: o.tags }], scene: it.prompt, style: naiStyle != null ? naiStyle : styleOf(s) }) }));
  return { id, total: scenes.length };
}
// 장면 한 장 (gb.startScene 과 같은 인자)
export function startScene(s, { character, appearance, outfitTags, prompt, size, seed, negative, naiStyle }) {
  const id = newId();
  const who = appearance || outfitTags ? [{ appearance, outfit: outfitTags }] : [];
  const sd = Number.isInteger(seed) && seed >= 0 ? seed : rnd();
  const job = { id, state: 'queued', character: character || '장면', total: 1, done: 0, failed: 0, items: [{ key: 'scene', scene: '장면', outfit: '', state: 'queued', seed: sd }] };
  jobs.set(id, job);
  run(job, s, (it) => ({ ...cfg(s), size: size || 'portrait', seed: it.seed, prompt: buildPrompt({ chars: who, scene: prompt, style: naiStyle != null ? naiStyle : styleOf(s), negative }) }));
  return { id, total: 1 };
}
// 여러 인물 장면 (gb.startMulti 와 같은 인자: scene, composition, negative, characters:[{name,prompt}])
export function startMulti(s, body) {
  const id = newId();
  const chars = (body.characters || []).map((c) => ({ appearance: c.prompt, outfit: '' }));
  const job = { id, multi: true, state: 'queued', character: '장면', total: 1, done: 0, failed: 0, items: [{ key: 'multi', scene: '장면', outfit: '', state: 'queued', seed: rnd() }] };
  jobs.set(id, job);
  run(job, s, (it) => ({ ...cfg(s), size: 'landscape', seed: it.seed, prompt: buildPrompt({ chars, scene: [body.scene, body.composition].filter(Boolean).join(', '), style: styleOf(s), negative: body.negative }) }));
  return { id };
}
export function jobStatus(id) {
  const j = jobs.get(id);
  if (!j) throw new Error('없는 작업이에요 (NAI 작업은 앱을 닫으면 사라져요)');
  return { id, state: j.state, character: j.character, total: j.total, done: j.done, items: j.items.map((it) => ({ key: it.key, scene: it.scene, outfit: it.outfit, state: it.state, seed: it.seed, error: it.error, file: it.blob ? id + '#' + it.key : '' })) };
}
export function multiStatus(id) {
  const j = jobStatus(id);
  const it = j.items[0];
  return { state: it.state === 'done' ? 'completed' : it.state === 'error' ? 'error' : j.state === 'cancelled' ? 'cancelled' : 'running', error: it.error };
}
export function image(id, key) {
  const j = jobs.get(id);
  const it = j && j.items.find((x) => !key || x.key === key);
  if (!it || !it.blob) throw new Error('NAI 그림이 없어요');
  return it.blob;
}
export function cancel(id) { const j = jobs.get(id); if (j && j.ctl) j.ctl.abort(); return { success: true }; }
export async function ping(s) { // 연결 시험: 아주 작은 그림 1장 (Opus면 안라스 0)
  const blob = await draw(s, { ...cfg(s), size: 'square', seed: rnd(), prompt: buildPrompt({ scene: '1girl, solo, upper body, smile, simple background', style: '' }) });
  return blob;
}

// 🧪 비교 시험용: 모델·시드를 지정해서 한 장 (인물 look 의 외형·옷 태그 그대로)
export async function lab(s, { model, appearance, outfit, scene, seed, size }) {
  return draw({ ...s, naiModel: model }, { model, size: size || 'portrait', seed, prompt: buildPrompt({ chars: [{ appearance, outfit }], scene, style: s.naiStyle != null ? s.naiStyle : NAI_STYLE_DEFAULT }) });
}
