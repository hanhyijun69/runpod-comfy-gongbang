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
// 희준의 NAI V5 Full 생성 정보에서 뽑은 기본값 (인물 특정 태그는 뺐어요). 그림체·품질·네거티브 칸은 NAI 문법 그대로 보내요(변환 안 함)
export const NAI_STYLE_DEFAULT = '0.8::artist:lobelia (saclia)::, [[artist:kusamie, artist:yuyuharu_1027]], artist:pigeon666, 0.7::artist:ugonba (howatoro)::, 0.9::artist:ciloranko::, year 2024, year 2025, 1.2::detail eyes, realistic eyes, animated texture, animated detaill::';
export const NAI_QUALITY_DEFAULT = '1.2::best quality, amazing quality, very aesthetic, highres, incredibly absurdres, masterpiece::, very aesthetic, masterpiece, no text';
export const NAI_NEG_DEFAULT = 'worst quality, bad quality, very displeasing, displeasing, lowres, error, artistic error, bad, bad anatomy, bad perspective, bad proportions, bad aspect ratio, bad face, bad teeth, bad neck, bad arm, bad hands, bad leg, bad feet, bad reflection, bad shadow, fewer digits, extra faces, extra eyes, extra eyebrows, extra mouth, extra tongue, extra teeth, extra ears, extra arms, extra hands, extra legs, extra digits, missing limb, missing eye, missing finger, wrong hand, wrong feet, mutation, deformed, disfigured, unfinished, jpeg artifacts, watermark, scan, scan artifacts, signature, artist name, username, artist logo, logo, brand logo, text, multiple views';
const GEN_BASE = { sampler: 'k_euler_ancestral', schedule: 'karras' };
const NEW_NEG = 'blank page, watermark, too many watermarks, signature, artist name, dated, 2koma, 4koma, page number, english text, chinese text, korean text, scan artifacts, jpeg artifacts, upscaled, aliasing, film grain, heavy film grain, dithering, chromatic aberration, digital dissolve, halftone, screentones, artist collaboration, one-hour drawing challenge, oekaki, toon (style), 1990s (style), bad face, mob face, bad facial features, unnatural facial features, bad eyes, empty eyes, pointy ears, distorted, deformed, super deformed, malformed, disfigured, bad anatomy, distorted anatomy, anatomical error, bad proportions, bad body parts, bad limbs, impossible limb position, amputee, anatomically impossible pose, bad arm, bad hands, extra hands, bad hand structure, imperfect fingers, unclear fingertips, extra digits, fewer digits, bad leg, distorted composition, bad perspective, wrong perspective, multiple views, sketchy, graphite (medium), flat color, no lineart, incomplete, displeasing, very displeasing, artistic error, inconsistent disorganized messy unnatural disproportionate unsatisfactory inadequate deficient cluttered amateurish rough art, worst quality, bad quality, blurry, lowres, fewer details, bad portrait, bad illustration, worst portrait, worst illustration, thick lips, pattern, collage, paper, notes, wall of text';
// 12-14 시험: 0.6::artist:pigeon666:: 는 V5 Full에서 그림이 점박이 노이즈로 깨져서 뺐고, 0.2::artist:hungry clicker:: 는 종이 낙서 벽 같은 배경이 자주 나와서 뺐어요.
const NEW_STYLE = '0.8::artist:arisaka_ako::, 0.8::artist:naku (naku999ziye)::, 0.6::artist:lal!role::, 0.65::artist:horikoshi_kouhei::, 0.5::artist:ebora::, 0.55::artist:xipa::, 0.3::artist:saadiya74::, 0.45::artist:reagan_long::, 0.5::artist:vanripper::, 0.4::artist:starshadowmagician::, 0.8::artist:dlckrpwjd111::, 0.8::artist:tacfigure::, 0.7::artist:riffraffhellyea::, 0.6::artist:mx2j::, year 2025, year 2024, -5::artist collaboration::';
// 프리셋: quality = 인물 대표용(흰 배경 포함), qualityScene = 장면 삽화용(흰 배경·속눈썹 감소 뺀 것)
export const NAI_PRESETS = {
  new: { name: '새 프리셋 (작가 믹스·best illustration · pigeon666 뺌: V5에서 그림이 깨져서)', style: NEW_STYLE, quality: 'very aesthetic, masterpiece, best illustration, -1::eyelashes::, white background', qualityScene: 'very aesthetic, masterpiece, best illustration', neg: NEW_NEG, steps: 28, scale: 5, rescale: 0, ...GEN_BASE },
  sample: { name: '이전 기본 (lobelia·ciloranko 믹스)', style: NAI_STYLE_DEFAULT, quality: NAI_QUALITY_DEFAULT, qualityScene: NAI_QUALITY_DEFAULT, neg: NAI_NEG_DEFAULT, steps: 28, scale: 7, rescale: 0.7, ...GEN_BASE },
};
export const presetOf = (s) => NAI_PRESETS[s.naiPreset] || NAI_PRESETS.new;
export const NAI_GEN_DEFAULT = NAI_PRESETS.new;
export const NAI_PRESET_KEYS = ['naiStyle', 'naiQuality', 'naiQualityScene', 'naiNeg', 'naiSteps', 'naiScale', 'naiRescale', 'naiSampler', 'naiSchedule'];
export function applyPreset(s, id) { s.naiPreset = id; for (const k of NAI_PRESET_KEYS) delete s[k]; }
export const NAI_SAMPLERS = ['k_euler_ancestral', 'k_euler', 'k_dpmpp_2s_ancestral', 'k_dpmpp_2m_sde', 'k_dpmpp_2m', 'k_dpmpp_sde'];
export const NAI_SCHEDULES = ['karras', 'native', 'exponential', 'polyexponential'];
const pick = (v, d) => (v == null || v === '' ? d : v);
const orDef = (v, d) => (v == null ? d : v); // 칸을 비워 두면 비운 대로(기본값으로 안 돌아가요)
// 장면 삽화(군중·풍경·괴물 등 인물이 작은 그림)에 풀 작가 믹스를 쓰면 작은 형체가 프랙탈처럼 빽빽해져요(12-14 시험). 장면에는 줄인 작가 믹스 + 반복무늬 네거티브를 써요. 사용자가 그림체 칸을 직접 고쳤으면 그대로 따라요.
const SCENE_STYLE = '0.8::artist:arisaka_ako::, 0.8::artist:naku (naku999ziye)::, 0.8::artist:tacfigure::, 0.7::artist:riffraffhellyea::, 0.6::artist:mx2j::, year 2025';
const SCENE_NEG = 'repeating pattern, tiny figures, fractal, crowd, many small people, mosaic, tiled, dark noise, pitch black, muddy, japanese text, signboard text, shop sign text, gibberish text, extra weapons, extra swords, extra limbs';
const cfgOf = (s, kind) => { const p = presetOf(s); const sc = kind === 'scene' && s.naiStyle == null && p === NAI_PRESETS.new; return { style: sc ? SCENE_STYLE : orDef(s.naiStyle, p.style), quality: kind === 'scene' ? orDef(s.naiQualityScene, p.qualityScene != null ? p.qualityScene : p.quality) : orDef(s.naiQuality, p.quality), neg: [orDef(s.naiNeg, p.neg), sc ? SCENE_NEG : ''].filter(Boolean).join(', ') }; };
// Opus 무료 조건: 한 장씩 · 1024×1024(1,048,576px) 이하 · 28스텝 이하
const SIZES = { portrait: [832, 1216], landscape: [1216, 832], square: [1024, 1024] };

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

// 얼굴·머리·눈·피부 같은 '그 사람이라는 표시' 태그를 앞으로 모으고, 머리색·눈색·피부 태그는 약하게 힘을 줘서(1.15) 장면이 바뀌어도 덜 변하게 해요.
// 이미 ::가중치:: 가 있는 태그는 그대로 둬요. 나머지(체형·표정 등)는 원래 순서 그대로 뒤에 붙어요.
const IDENT = /\b(hair|eyes?|skin|ears?|freckles|mole|scar|glasses|heterochromia|beard|mustache|horns?|wings?|halo)\b/i;
const IDENT_STRONG = /^(?!.*(?:ponytail|braid|bun|bangs|ahoge|hair over|hair ornament|hairpin|hairclip|hair tied|tied|scar|mole|glasses|wings|halo|horns)).*\b(hair|eyes?|skin)\b/i;
export function identityFirst(tags) {
  const id = []; const rest = [];
  for (const t of tags) (IDENT.test(t) ? id : rest).push(t);
  const w = id.map((t) => (/::/.test(t) || !IDENT_STRONG.test(t) || /\b(and|with|in)\b/.test(t) ? t : `1.15::${t}::`));
  return [...w, ...rest];
}
// 🧹 장면 태그 정리(AI 호출 없이 규칙만): 언더스코어 → 공백, 서로 부딪히는 태그 하나만 남기기, 구도·인원 태그를 앞으로.
// 사람이 쓴 태그는 순서·내용 그대로 두고, 부딪히는 것만 앞에 나온 쪽을 남겨요. (참고: 사용자 태그를 '고치지' 않아요 — 지울 뿐)
const SHOT_SIZE = ['close-up', 'portrait', 'upper body', 'cowboy shot', 'full body', 'wide shot', 'very wide shot'];
const SHOT_RANK = { 'close-up': 0, portrait: 1, 'upper body': 2, 'cowboy shot': 3, 'full body': 4, 'wide shot': 5, 'very wide shot': 6 };
const COMP_FIRST = /^(\d+\+?\s*(girl|boy|other)s?|solo|solo focus|no humans|\d?\s*others?|multiple (girls|boys)|from (above|below|behind|side)|dutch angle|pov|close-up|portrait|upper body|cowboy shot|full body|wide shot|very wide shot)$/i;
const FRAME = /^(vignette|frame|border|panel|picture frame|letterboxed|pillarboxed)$/i;
export function cleanSceneTags(text) {
  const tags = String(text || '').split(/\s*,\s*/).map((t) => t.trim().replace(/_/g, ' ')).filter(Boolean);
  const seen = new Set(); const out = [];
  const bare = (t) => t.replace(/^-?\d*\.?\d+::|\s*::$/g, '').replace(/[()[\]{}]/g, '').replace(/:\s*-?\d*\.?\d+$/, '').trim().toLowerCase();
  let shot = null; // 가장 먼저 나온 샷 크기만
  for (const t of tags) {
    const b = bare(t);
    if (!b || FRAME.test(b) || seen.has(b)) continue;
    if (b in SHOT_RANK) { if (shot != null && !/::|:\s*\d/.test(t)) continue; if (shot == null) shot = b; }
    seen.add(b); out.push(t);
  }
  const has = (re) => out.some((t) => re.test(bare(t)));
  const drop = (re) => { for (let i = out.length - 1; i >= 0; i--) if (re.test(bare(out[i]))) out.splice(i, 1); };
  if (has(/^from behind$/)) drop(/^(looking at viewer|eye contact|facing viewer|smile|:d)$/);
  if (has(/^(closed eyes|eyes closed)$/)) drop(/^(looking at viewer|eye contact)$/);
  if (has(/^(\d+\+?\s*(girl|boy)s?|\d?\s*others?|1girl|1boy)$/)) drop(/^no humans$/);
  if (has(/^(2|3|4|5|6)\+?\s*(girl|boy)s$|^multiple (girls|boys)$/)) drop(/^solo$/);
  const head = out.filter((t) => COMP_FIRST.test(bare(t)));
  const rest = out.filter((t) => !COMP_FIRST.test(bare(t)));
  return [...head, ...rest].join(', ');
}
// chars: [{appearance, outfit}] , scene: 장면 태그, style: 그림체 태그
// 장면 글에서 '태그 부분'과 '영어 문장(서술)'을 나눠요: 앱은 "태그, 태그. 문장." 으로 이어 붙여 보내요.
// 12-15 비교 시험: 문장+구도 태그 섞기가 태그만보다 장면 뜻(균열·눈 달린 괴물 등)을 더 잘 그려요.
export function splitProse(text) {
  const s = String(text || '');
  const m = s.search(/\.\s+(?=[A-Z][A-Za-z'-]*[:\s])/);
  if (m < 0) return { tags: s, sentence: '' };
  const sentence = s.slice(m + 1).trim();
  return sentence.split(/\s+/).length >= 4 ? { tags: s.slice(0, m), sentence } : { tags: s, sentence: '' };
}
export function buildPrompt({ chars = [], scene = '', style = '', quality = '', neg = '', negative = '', sentence = '' }) {
  const sp = splitProse(scene); scene = sp.tags; sentence = sentence || sp.sentence;
  const parts = chars.map((c) => {
    const { count, rest } = splitCount(toNaiTags(c.appearance));
    return { count, caption: [genderWord(count), ...identityFirst(rest), toNaiTags(c.outfit)].filter(Boolean).join(', ') };
  });
  const tally = { girl: 0, boy: 0, other: 0 };
  for (const p of parts) tally[genderWord(p.count) || 'other']++;
  const countTags = [tally.girl && (tally.girl === 1 ? '1girl' : `${tally.girl}girls`), tally.boy && (tally.boy === 1 ? '1boy' : `${tally.boy}boys`), tally.other && (tally.other === 1 ? '' : `${tally.other}others`)].filter(Boolean);
  if (parts.length === 1) countTags.push('solo');
  if (parts.length) scene = String(scene || '').split(/\s*,\s*/).filter((k) => !COUNT.test(k.trim()) && !/^[23]people$/i.test(k.trim())).join(', ');
  const base = [toNaiTags([...countTags].filter(Boolean).join(', ')), String(style || '').trim(), toNaiTags(cleanSceneTags(scene)), String(sentence || '').replace(/\s+/g, ' ').trim().slice(0, 600), String(quality || '').trim()].filter(Boolean).join(', ');
  const n = parts.length;
  const centers = (i) => ({ x: n > 1 ? +((i + 0.5) / n).toFixed(2) : 0.5, y: 0.5 });
  return {
    base,
    chars: parts.map((p, i) => ({ char_caption: p.caption, centers: [centers(i)] })),
    negative: [String(neg || '').trim(), toNaiTags(negative)].filter(Boolean).join(', '),
    coords: n > 1,
  };
}


// ---- 캐릭터 레퍼런스 (장당 +5 안라스) · 기본 꺼짐 ----
// 켜면 컷마다 규칙으로 판단: 얼굴이 크게 나오는 컷·처음 나오는 인물·핵심 장비가 보이는 컷은 켜고, 먼 풍경·뒷모습·작은 인물은 끔. 하루 상한을 넘으면 알아서 꺼요.
const REF_DAY_KEY = 'gongbang_nai_ref_day';
const dayKey = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
export function refUsedToday() { try { const o = JSON.parse(localStorage.getItem(REF_DAY_KEY) || '{}'); return o.d === dayKey() ? o.n || 0 : 0; } catch { return 0; } }
function refCount() { try { localStorage.setItem(REF_DAY_KEY, JSON.stringify({ d: dayKey(), n: refUsedToday() + 1 })); } catch { /* 저장 못 해도 그림은 그려요 */ } }
export const refEnabled = (s) => !!s.naiRef && refUsedToday() < (Number(s.naiRefMax) || 30);
// 컷 하나에 레퍼를 쓸지: tags = {scene, appearance}, firstTime = 이 이야기에서 처음 나오는 인물
export function wantRef(tags = {}, { firstTime = false, thing = false } = {}) {
  if (thing) return false;
  const t = String((tags.scene || '') + ',' + (tags.focus || '')).toLowerCase();
  if (/from behind|back view|silhouette|tiny|distant|wide shot|very wide|scenery|no humans/.test(t)) return false;
  if (firstTime) return true;
  return /close-up|portrait|face|upper body|bust|cowboy shot|looking at viewer|holding|weapon|sword|spear|bow|staff/.test(t);
}
async function refPng(src) { // 레퍼 그림을 NAI가 받는 큰 캔버스(1024×1536·1536×1024·1472×1472)에 검은 여백으로 맞춰 png로
  const blob = new Blob([Uint8Array.from(atob(src.b64), (c) => c.charCodeAt(0))]);
  const bmp = await createImageBitmap(blob);
  const r = bmp.width / bmp.height;
  const [W, H] = r < 0.8 ? [1024, 1536] : r > 1.25 ? [1536, 1024] : [1472, 1472];
  const k = Math.min(W / bmp.width, H / bmp.height);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.drawImage(bmp, (W - bmp.width * k) / 2, (H - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
  const png = c.toDataURL('image/png').split(',')[1];
  refCount();
  return { png, strength: Math.min(1, Math.max(0, Number(src.strength) || 0.5)) };
}

// ---- NAI 호출 ----
function requestBody({ model, prompt, size, seed, ref }, s = {}) {
  const g = presetOf(s);
  const [width, height] = SIZES[size] || SIZES.portrait;
  const empty = prompt.chars.map((c) => ({ char_caption: '', centers: c.centers }));
  return {
    input: prompt.base,
    model: model || NAI_MODELS[0][0],
    action: 'generate',
    parameters: {
      params_version: 3, width, height, scale: Number(pick(s.naiScale, g.scale)), sampler: pick(s.naiSampler, g.sampler), steps: Number(pick(s.naiSteps, g.steps)), n_samples: 1, seed,
      ucPreset: 4, qualityToggle: false, autoSmea: false, dynamic_thresholding: false, controlnet_strength: 1, legacy: false,
      add_original_image: true, cfg_rescale: Number(pick(s.naiRescale, g.rescale)), noise_schedule: pick(s.naiSchedule, g.schedule), legacy_v3_extend: false, skip_cfg_above_sigma: null,
      use_coords: prompt.coords, legacy_uc: false, normalize_reference_strength_multiple: true, inpaintImg2ImgStrength: 1,
      deliberate_euler_ancestral_bug: false, prefer_brownian: true,
      characterPrompts: prompt.chars.map((c) => ({ prompt: c.char_caption, uc: '', center: c.centers[0], enabled: true })),
      v4_prompt: { caption: { base_caption: prompt.base, char_captions: prompt.chars }, use_coords: prompt.coords, use_order: true },
      v4_negative_prompt: { caption: { base_caption: prompt.negative, char_captions: empty }, legacy_uc: false },
      negative_prompt: prompt.negative,
      ...(ref ? { director_reference_images: [ref.png], director_reference_strength_values: [ref.strength], director_reference_secondary_strength_values: [0], director_reference_descriptions: [{ caption: { base_caption: 'character', char_captions: [] }, legacy_uc: false }], director_reference_information_extracted: [1] } : {}),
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
  if (res.status === 429 || res.status === 409) throw Object.assign(new Error('NAI가 동시에 여러 장은 안 받아요(너무 빨리 부름)'), { retry: true });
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
// NAI는 동시 호출이 안 돼요: 모든 호출(인물 시험·삽화·다시 그리기·검수)을 줄 하나로 세워 한 장씩 보내요.
// 429(동시·너무 빠름)가 오면 잠깐 쉬었다 다시, 호출 사이에도 1초는 쉬어요.
let chain = Promise.resolve(); let pending = 0;
export const queued = () => pending; // 줄에 서 있는(그리는 중 포함) 그림 수
const sleep = (ms, signal) => new Promise((res, rej) => { const t = setTimeout(res, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('멈췄어요'), { name: 'AbortError' })); }, { once: true }); });
function enqueue(fn, signal) {
  pending++;
  const p = chain.then(async () => {
    if (signal && signal.aborted) throw Object.assign(new Error('멈췄어요'), { name: 'AbortError' });
    return fn();
  });
  chain = p.then(() => sleep(1000), () => sleep(1000));
  return p.finally(() => { pending--; });
}
function draw(s, one, signal) {
  return enqueue(async () => {
    for (let n = 0; ; n++) {
      try { return await unzipFirst(await post(s, requestBody(one.refSrc ? { ...one, ref: await refPng(one.refSrc) } : one, s), signal)); }
      catch (e) { if (!e.retry || n >= 4) throw e; await sleep(4000 * (n + 1), signal); }
    }
  }, signal);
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

// 인물 그림 여러 장 (gb.startJob 과 같은 인자)
export function startJob(s, { character, look, outfit, scenes, seed, style, naiStyle }) {
  const o = (look.outfits || []).find((x) => x.name === outfit) || { name: outfit || 'default', tags: '' };
  const id = newId();
  const job = { id, state: 'queued', character, total: scenes.length, done: 0, failed: 0, items: scenes.map((sc) => ({ key: `${o.name}|${sc.name}`, scene: sc.name, outfit: o.name, state: 'queued', seed: Number.isInteger(seed) && seed >= 0 ? seed : rnd(), prompt: String(sc.prompt || '').replace(/(^|,\s*)upper body(?=,|$)/i, '$11.3::upper body::'), size: 'portrait' })) };
  jobs.set(id, job);
  run(job, s, (it) => ({ ...cfg(s), size: it.size, seed: it.seed, prompt: buildPrompt({ chars: [{ appearance: look.appearance, outfit: o.tags }], scene: it.prompt, ...cfgOf(s, 'portrait') }) }));
  return { id, total: scenes.length };
}
// 장면 한 장 (gb.startScene 과 같은 인자)
export function startScene(s, { character, appearance, outfitTags, prompt, size, seed, negative, naiStyle, reference }) {
  const id = newId();
  const who = appearance || outfitTags ? [{ appearance, outfit: outfitTags }] : [];
  const sd = Number.isInteger(seed) && seed >= 0 ? seed : rnd();
  const job = { id, state: 'queued', character: character || '장면', total: 1, done: 0, failed: 0, items: [{ key: 'scene', scene: '장면', outfit: '', state: 'queued', seed: sd }] };
  jobs.set(id, job);
  run(job, s, (it) => ({ ...cfg(s), refSrc: reference && reference.b64 && refEnabled(s) ? reference : null, size: size || 'portrait', seed: it.seed, prompt: buildPrompt({ chars: who, scene: prompt, ...cfgOf(s, /white background|simple background/i.test(prompt || '') ? 'portrait' : 'scene'), negative }) }));
  return { id, total: 1 };
}
// 여러 인물 장면 (gb.startMulti 와 같은 인자: scene, composition, negative, characters:[{name,prompt}])
export function startMulti(s, body) {
  const id = newId();
  const chars = (body.characters || []).map((c) => ({ appearance: c.prompt, outfit: '' }));
  const sp = splitProse(body.scene);
  const job = { id, multi: true, state: 'queued', character: '장면', total: 1, done: 0, failed: 0, items: [{ key: 'multi', scene: '장면', outfit: '', state: 'queued', seed: rnd() }] };
  jobs.set(id, job);
  run(job, s, (it) => ({ ...cfg(s), size: 'landscape', seed: it.seed, prompt: buildPrompt({ chars, scene: [sp.tags, body.composition].filter(Boolean).join(', '), sentence: sp.sentence, ...cfgOf(s, 'scene'), negative: body.negative }) }));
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
  const blob = await draw(s, { ...cfg(s), size: 'square', seed: rnd(), prompt: buildPrompt({ scene: '1girl, solo, upper body, smile, simple background', ...cfgOf(s, 'portrait') }) });
  return blob;
}

// 🧪 비교 시험용: 모델·시드를 지정해서 한 장 (인물 look 의 외형·옷 태그 그대로)
export async function lab(s, { model, appearance, outfit, scene, seed, size, kind }) {
  return draw({ ...s, naiModel: model }, { model, size: size || 'portrait', seed, prompt: buildPrompt({ chars: [{ appearance, outfit }], scene, ...cfgOf(s, kind || 'portrait') }) });
}
