// 런팟 Comfy공방에 그림 맡기기 (런팟을 켰을 때만).
// 공방 8080 주소의 /api/dusk/* 통로(patches/dusk_bridge.py)를 비밀번호 헤더로 불러요.
// 런팟 auth_proxy 가 이 페이지 주소(github.io)에서 오는 요청을 허락해야 해요(GONGBANG_CORS_ORIGINS).

import * as nai from './nai.js';
export const SCENES = [
  { name: '대표', prompt: 'upper body, looking at viewer, smile, simple background', kind: 'icon' },
  { name: '기본', prompt: 'upper body, looking at viewer, neutral expression, simple background', kind: 'emotion' },
  { name: '웃음', prompt: 'upper body, looking at viewer, smile, happy, simple background', kind: 'emotion' },
  { name: '화남', prompt: 'upper body, looking at viewer, angry, frown, simple background', kind: 'emotion' },
  { name: '슬픔', prompt: 'upper body, looking at viewer, sad, tears, simple background', kind: 'emotion' },
  { name: '놀람', prompt: 'upper body, looking at viewer, surprised, open mouth, simple background', kind: 'emotion' },
  { name: '부끄러움', prompt: 'upper body, looking at viewer, blush, embarrassed, simple background', kind: 'emotion' },
  { name: '전신', prompt: 'full body, standing, looking at viewer, simple background', kind: 'other' },
];

function base(s) {
  const u = String(s.podUrl || '').trim().replace(/\/+$/, '');
  if (!u) throw new Error('⚙︎ 설정에서 공방 주소를 넣어 주세요');
  return /^https?:\/\//.test(u) ? u : 'https://' + u;
}
export async function request(s, path, opts = {}) {
  let res;
  try {
    res = await fetch(base(s) + path, { ...opts, headers: { ...(opts.headers || {}), 'X-Gongbang-Password': s.podPassword || '' } });
  } catch {
    throw new Error('공방에 닿지 않아요. 런팟이 켜져 있는지, 주소가 맞는지 봐 주세요');
  }
  if (res.status === 401) throw new Error('공방 비밀번호가 맞지 않아요');
  if (res.status === 502 || res.status === 503) throw new Error('공방이 아직 켜지는 중이에요. 잠시 뒤 다시 해 주세요');
  return res;
}
async function json(s, path, opts) {
  const res = await request(s, path, opts);
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.success === false) throw new Error(j.error || `공방 오류 (${res.status})`);
  return j;
}

export async function health(s) { return json(s, '/api/dusk/health'); }

// look: {appearance: "태그, 태그", outfits: [{name, tags}]}
// seed: 얼굴 고정 시드(⭐ 고른 그림의 시드). 없으면 장면마다 새 시드를 정해서 보내고, 결과에 그 시드가 남아요.
// 봇마다 그림 엔진이 달라요: bot.imageEngine === 'nai' 이면 NAI로 (토큰·모델은 설정에서)
// NAI 봇이면 토큰이 없어도 NAI 경로로 보내요 (토큰이 없으면 NAI가 "토큰을 넣어 주세요"라고 알려 줘요). 예전엔 토큰이 없으면 조용히 런팟 공방으로 갔어요.
// 런팟 공방 주소가 없고 NAI 토큰이 저장돼 있으면, 엔진을 따로 안 고른 봇도 NAI로 그려요 (NAI-first). 'pod' 로 골랐으면 공방.
export const forBot = (s, b) => (b && (b.imageEngine === 'nai' || (b.imageEngine !== 'pod' && !s.podUrl && String(s.naiToken || '').trim())) ? { ...s, imageEngine: 'nai' } : s);
export const newSeed = () => Math.floor(Math.random() * 2 ** 31);
// reference: 같은 얼굴로 그릴 때 참조할 그림(Blob). 공방이 이 그림을 보고 얼굴·머리·옷을 맞춰 그려요(시드보다 훨씬 잘 맞아요).
async function refPayload(blob) {
  if (!blob || !blob.size) return null;
  let src = blob;
  if (blob.size > 900 * 1024) { // 너무 크면 줄여서 보내요
    try {
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      src = await new Promise((r) => c.toBlob((x) => r(x || blob), 'image/jpeg', 0.92));
    } catch { src = blob; }
  }
  const bytes = new Uint8Array(await src.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { b64: btoa(bin), ext: (src.type.split('/')[1] || 'png').replace('jpeg', 'jpg') };
}
// 공방 통로가 참조 그림을 받을 수 있는지 (런팟을 껐다 켜야 새 통로가 켜져요). 주소마다 한 번만 물어봐요.
const refSupport = new Map();
export async function supportsReference(s) {
  if (s.imageEngine === 'nai') return nai.refEnabled(s);
  const key = String(s.podUrl || '');
  if (!refSupport.has(key)) {
    try { refSupport.set(key, !!(await health(s)).reference); } catch { return false; }
  }
  return refSupport.get(key);
}
// style: 이 봇의 그림체 이름(없으면 공방에 저장된 기본 그림체)
export async function startJob(s, { character, look, outfit, scenes, meta, seed, reference, style }) {
  if (s.imageEngine === 'nai') return nai.startJob(s, { character, look, outfit, scenes, seed });
  const ref = await refPayload(reference);
  const o = (look.outfits || []).find((x) => x.name === outfit) || { name: outfit || 'default', tags: '' };
  const fixed = Number.isInteger(seed) && seed >= 0 ? seed : null;
  return json(s, '/api/dusk/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      character,
      appearance: look.appearance || '',
      outfits: [{ name: o.name || 'default', tags: o.tags || '' }],
      scenes: scenes.map((sc) => ({ name: sc.name, prompt: sc.prompt, size: 'portrait', seed: fixed ?? newSeed() })),
      ...(ref ? { reference: ref } : {}),
      ...(style ? { options: { style_preset: style } } : {}),
      meta: { from: 'botmaker', ...(meta || {}) },
    }),
  });
}

// ▶ 플레이 삽화 한 장: 외형·옷·장면 태그를 그대로 보내요 (size: portrait|landscape|square)
// reference: {b64, ext} — 대표 그림 참조(브리지가 지원할 때만 쓰이고, 옛 브리지는 그냥 무시해요)
// 플레이 삽화용 그림체: 기본 그림체는 '흰 배경 서 있는 그림'용이라 장면 배경이 사라진다.
// 그래서 배경이 살아 있는 그림체를 골라 한 번만 쓴다. (사용자가 고르면 그걸 쓴다)
const SCENE_STYLE_PREFER = ['공방-애니마용', '공방-애니마_IL용', '게임 일러스트'];
let sceneStyleCache = null;
export async function sceneStyles(s) {
  if (sceneStyleCache && sceneStyleCache.url === s.podUrl) return sceneStyleCache.list;
  let list = [];
  try { list = ((await json(s, '/api/dusk/style')).styles || []).map((x) => x.name).filter((n) => n && !/투명/.test(n)); } catch { list = []; }
  sceneStyleCache = { url: s.podUrl, list };
  return list;
}
export async function sceneStyle(s, wanted) {
  const list = await sceneStyles(s);
  if (wanted && list.includes(wanted)) return wanted;
  return SCENE_STYLE_PREFER.find((n) => list.includes(n)) || '';
}
// 장면 그림에 액자·테두리·검은 여백이 끼지 않게 늘 붙이는 네거티브 (실제 플레이에서 타원 액자처럼 나온 적이 있어요)
// 실제 팟 시험: black border·black background 같은 "검정" 네거티브를 넣으면 검은 머리가 갈색으로 바뀌어서 뺐어요
export const FRAME_NEGATIVE = 'vignette, oval frame, round frame, picture frame, framed, border, letterboxed, pillarboxed, comic panel, multiple views, speech bubble, text';
export async function startScene(s, { character, appearance, outfitTags, prompt, size, seed, meta, reference, style, negative }) {
  if (s.imageEngine === 'nai') return nai.startScene(s, { character, appearance, outfitTags, prompt, size, seed, negative, reference });
  const stylePreset = await sceneStyle(s, style);
  return json(s, '/api/dusk/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(reference && reference.b64 ? { reference } : {}),
      ...(stylePreset ? { options: { style_preset: stylePreset } } : {}),
      character,
      appearance: appearance || '',
      outfits: [{ name: '플레이', tags: outfitTags || '' }],
      scenes: [{ name: '플레이 장면', prompt: [prompt || '', /background|scenery/.test(prompt || '') ? '' : 'detailed background'].filter(Boolean).join(', '), size: size || 'portrait', seed: Number.isInteger(seed) && seed >= 0 ? seed : newSeed(), ...(negative ? { negative } : {}) }],
      meta: { from: 'botmaker-play', ...(meta || {}) },
    }),
  });
}

// ---- 여러 인물 장면 (공방 삽화 파이프라인: 인물마다 영역·대표 그림 참조) ----
const sceneSupport = new Map();
export async function supportsMulti(s) {
  if (s.imageEngine === 'nai') return true;
  const key = String(s.podUrl || '');
  if (!sceneSupport.has(key)) {
    try { const hh = await health(s); if (!hh.scene) { sceneSupport.set(key, false); return false; } await json(s, '/api/dusk/scene/bots'); sceneSupport.set(key, true); } catch { return false; }
  }
  return sceneSupport.get(key);
}
export async function sceneBots(s) { if (s.imageEngine === 'nai') return []; return (await json(s, '/api/dusk/scene/bots')).bots || []; }
// 인물 등록·갱신: {bot, name(영문), tags, outfit, negative, image:{b64, ext}}
export async function sceneCharacter(s, body) { if (s.imageEngine === 'nai') return { success: true }; return json(s, '/api/dusk/scene/character', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
// {bot, scene, composition, supplement, negative, characters:[{name, prompt, negative?, ref?}]} → {id}
export async function startMulti(s, body) { if (s.imageEngine === 'nai') return nai.startMulti(s, body); return json(s, '/api/dusk/scene', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
export async function multiStatus(s, id) { if (nai.isNai(id)) return nai.multiStatus(id); return json(s, '/api/dusk/scene/' + encodeURIComponent(id)); }
export async function multiImage(s, id) {
  if (nai.isNai(id)) return nai.image(id);
  const res = await request(s, '/api/dusk/scene/' + encodeURIComponent(id) + '/image');
  if (!res.ok) throw new Error(`그림을 받지 못했어요 (${res.status})`);
  return res.blob();
}
export async function jobStatus(s, id) { if (nai.isNai(id)) return nai.jobStatus(id); return json(s, '/api/dusk/batch/' + encodeURIComponent(id)); }
export async function cancelJob(s, id) { if (nai.isNai(id)) return nai.cancel(id); return json(s, '/api/dusk/batch/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }); }

export async function fetchImage(s, character, item) {
  if (nai.isNai(String(item.file || ''))) { const [jid, key] = String(item.file).split('#'); return nai.image(jid, key); }
  const file = item.file || (item.result && item.result.filename);
  if (!file) throw new Error('그림 파일 이름이 없어요');
  const seg = (x) => encodeURIComponent(String(x));
  const path = `/api/asset/asset_mode/characters/${seg(character)}/outfits/${seg(item.outfit)}/expressions/${seg(item.scene)}/images/${seg(String(file).split('/').pop())}`;
  const res = await request(s, path);
  if (!res.ok) throw new Error(`그림을 받지 못했어요 (${res.status})`);
  return res.blob();
}

export const LOOK_SYSTEM = `너는 애니메이션 그림 AI(Danbooru 태그 방식)용 캐릭터 태그 작가야.
캐릭터 설정을 읽고 그 인물의 겉모습 태그를 영어 Danbooru 태그로 만들어.
반드시 JSON 하나만 답해: {"appearance": "1girl, long hair, silver hair, blue eyes, ...", "outfits": [{"name": "평소", "tags": "school uniform, red ribbon, holding sword, ..."}]}
- appearance: 성별·나이대·머리(길이·색·모양)·눈 색·체형·피부·종족 특징처럼 옷을 갈아입어도 안 바뀌는 것만.
- outfits: 상황별 옷차림 1~3개. 이름은 한국어(평소, 전투, 잠옷 등). 들고 다니는 무기·장신구·소품(sword, earrings, glasses 등)도 그 옷차림 태그에 넣어.
- 설정에 없는 건 지어내지 말고, 정보가 적으면 무난한 태그로.`;
