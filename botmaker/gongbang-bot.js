// 봇 만들기 → 공방 '삽화 봇' 보내기.
// 공방의 봇 가져오기(soya-illustration-bot v1 ZIP: manifest.json + bot.json + characters/<인물>/<그림>)
// 형식으로 만들어서, 런팟이 켜져 있으면 바로 넣고 아니면 파일로 내려받아요.
// 공방은 봇·인물 이름(폴더 이름)에 영문·숫자·_-. 만 받아서, 한글 이름은 로마자로 바꾸고
// 원래 이름은 별명(aliases)으로 넣어요. 대화에 그 이름이 나오면 공방이 그 인물로 알아봐요.
import { makeZip } from './card.js';
import { request } from './gongbang.js';

// ---------- 이름 ----------
const CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];

export function romanize(text) {
  let out = '';
  for (const ch of String(text || '')) {
    const c = ch.codePointAt(0) - 0xac00;
    if (c >= 0 && c < 11172) {
      out += CHO[Math.floor(c / 588)] + JUNG[Math.floor((c % 588) / 28)] + JONG[c % 28];
    } else out += ch;
  }
  return out;
}

// 공방 폴더 이름 규칙(영문·숫자·_-.)에 맞게
export function storageName(text, fallback = 'Character') {
  const words = romanize(text).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/).filter(Boolean);
  let s = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('_').slice(0, 48).replace(/[._-]+$/, '');
  if (!s || /^(CON|PRN|AUX|NUL|COM\d|LPT\d)$/i.test(s)) s = fallback;
  return s;
}
export const validName = (s) => /^[A-Za-z0-9_.-]+$/.test(s || '') && !/\.$/.test(s) && !/^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)/i.test(s);

// ---------- 태그 ----------
const splitTags = (s) => String(s || '').split(',').map((t) => t.trim()).filter(Boolean);
const GENDER = /^(\d\+?(girl|boy|other)s?|no humans)$/i;
const EYE = /\beyes?\b|\bpupils?\b|heterochromia|eyelash|eyepatch/i;
const FACE = /\bhair\b|bangs|ponytail|twintails|braid|ahoge|sidelocks|hime cut|bob cut|bun\b|forehead|hair intake/i;

export function splitAppearance(appearance) {
  const tags = splitTags(appearance);
  const gender = tags.find((t) => GENDER.test(t)) || '1girl';
  return {
    gender,
    eye: tags.filter((t) => EYE.test(t) && !/\bhair\b/i.test(t)),
    face: tags.filter((t) => FACE.test(t)),
    all: tags.includes(gender) ? tags : [gender, ...tags],
  };
}

// ---------- 공방 삽화 봇 만들기 ----------
// people: [{name, keys:[], look:{appearance, outfits:[{name,tags}]}, image?: {blob, ext},
//           firstEra?: {name, note}, eras?: [{name, note, look, image?}]}]
// 시기(eras)가 있으면 카드 이름이 "[시기] 옷차림" 이 되고, 런팟 공방의 시기 고정 패치(patches/era_cards.py)가
// 채팅의 [시기: ...] 표시를 보고 그 시기 카드만 남겨요.
export const eraLabel = (era, outfit) => (era ? `[${era}] ` : '') + (outfit || '평소');
// kind: 'default' = 인물 첫 카드, 'main' = 그 시기의 첫 카드, 'outfit' = 그 밖의 옷차림
export function eraGuide(person, era, note, outfit, tags, kind) {
  const when = era ? ` in the "${era}" period${note ? ` (${note})` : ''}` : '';
  const mark = era ? ` The story marks the current period with [시기: ${era}]; use this only while that period is active.` : '';
  if (kind === 'outfit') return `Select this profile only when ${person}${when} is in the "${outfit}" outfit or situation (${tags}).${mark}`;
  return `${kind === 'default' ? 'Default' : 'Main'} profile for ${person}${when} (${outfit || 'everyday outfit'}). Use this unless another profile clearly fits the scene better.${mark}`;
}

export function buildBotDoc(botName, people, template = {}, places = []) {
  const used = new Set();
  const characters = people.map((p, i) => {
    let id = p.id && validName(p.id) ? p.id : storageName(p.name, `Character_${i + 1}`);
    for (let n = 2; used.has(id.toLowerCase()); n++) id = `${id.replace(/_\d+$/, '')}_${n}`;
    used.add(id.toLowerCase());
    const a = splitAppearance(p.look.appearance);
    const aliases = [...new Set([id, p.name, ...(p.keys || [])].map((x) => String(x || '').trim()).filter(Boolean))];
    const images = [];
    const addImage = (img, file) => { if (!img) return []; images.push({ ...img, file: `${file}.${img.ext}` }); return [`${file}.${img.ext}`]; };
    const rep = addImage(p.image, 'rep');
    const eras = (p.eras || []).filter((e) => e && e.name && e.look && String(e.look.appearance || '').trim());
    const looks = [{ era: eras.length ? (p.firstEra && p.firstEra.name) || '' : '', note: p.firstEra && p.firstEra.note, look: p.look, rep },
      ...eras.map((e, k) => ({ era: e.name, note: e.note, look: e.look, rep: addImage(e.image, `rep_era${k + 1}`) }))];
    const cards = [];
    for (const v of looks) {
      const va = splitAppearance(v.look.appearance);
      const outfits = (v.look.outfits || []).filter((o) => o && (o.tags || o.name));
      (outfits.length ? outfits : [{ name: '평소', tags: '' }]).forEach((o, k) => {
        const first = !cards.length;
        cards.push({
          id: `card_${cards.length + 1}`,
          label: eraLabel(v.era, o.name || `카드 ${k + 1}`),
          selection_guide: eraGuide(p.name, v.era, v.note, o.name, splitTags(o.tags).slice(0, 6).join(', '), first ? 'default' : k === 0 ? 'main' : 'outfit'),
          visual_context: '',
          aliases,
          appearance: va.all.map((tag) => ({ tag })),
          default_outfit: splitTags(o.tags).map((tag) => ({ tag })),
          outfit_presets: [],
          gender_tag: va.gender,
          face_tags: va.face.join(', '),
          eye_tags: va.eye.join(', '),
          absolute_tags: '',
          character_negative: '',
          rep_images: k === 0 ? v.rep : [],
          loras: [],
        });
      });
    }
    return {
      id,
      doc: {
        name: id,
        gender_tag: a.gender,
        visual_cards: cards,
        rep_images: rep,
        absolute_tags: '',
        eye_tags: a.eye.join(', '),
        face_tags: a.face.join(', '),
        character_negative: '',
        image_name_tag: '',
        use_image_name_tag: false,
        loras: [],
      },
      images,
    };
  });
  // 공방에 이미 있는 봇(기본 배포 봇)의 그림 설정을 그대로 빌려 와요. 없으면 공방 기본값.
  const base = {};
  for (const [k, v] of Object.entries(template || {})) {
    if (!['name', 'characters', 'npc_lifetime_flows', 'distribution_scope', 'persona_character_name', 'genre', 'genre_work_title',
      'genre_crossover_background', 'genre_crossover_works'].includes(k)) base[k] = v;
  }
  return {
    bot: {
      ...base, name: botName, persona_character_name: '', genre: '', characters: characters.map((c) => c.doc),
      // 런팟 공방의 장소 카드 패치(patches/place_cards.py)가 읽어요. 원본 공방은 모르는 칸이라 그대로 둬요.
      ...(places && places.length ? { gongbang_places: places.map((p) => ({ name: p.name, keys: p.keys || [], tags: p.tags, note: p.note || '' })) } : {}),
    },
    characters,
  };
}

export async function buildZip(botName, people, { template, systemPrompt, places } = {}) {
  const { bot, characters } = buildBotDoc(botName, people, template, places);
  const enc = (o) => new TextEncoder().encode(JSON.stringify(o, null, 2));
  const manifest = {
    format: 'soya-illustration-bot',
    version: 1,
    exported_at: new Date().toISOString(),
    source_bot_name: botName,
    options: { include_loras: false, include_extras: false, include_all_images: false },
    loras: [],
    has_word_replacements: false,
    has_lb_extra: false,
    has_character_lore: false,
    from: 'gongbang-botmaker',
  };
  if (systemPrompt) manifest.system_prompt_preset = systemPrompt; // {name, scope, content}
  const entries = [{ name: 'manifest.json', data: enc(manifest) }, { name: 'bot.json', data: enc(bot) }];
  for (const c of characters) {
    for (const img of c.images) entries.push({ name: `characters/${c.id}/${img.file}`, data: new Uint8Array(await img.blob.arrayBuffer()) });
  }
  return { zip: makeZip(entries), bot };
}

// 대표 그림은 공방 요청 크기 제한(12MB) 안에 들어가게 줄여서 넣어요
export async function shrinkImage(blob, max = 1024) {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const [type, ext] of [['image/webp', 'webp'], ['image/jpeg', 'jpg']]) {
      const out = await new Promise((r) => canvas.toBlob(r, type, 0.9));
      if (out && out.type === type) return { blob: out, ext };
    }
  } catch { /* 그대로 */ }
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  return { blob, ext };
}

// ---------- 런팟 공방에 바로 넣기 ----------
const SETTINGS_HEADERS = { 'X-Comfy-Settings': '1', 'X-Comfy-Settings-Schema': '2' };
async function illust(s, path, opts = {}) {
  const res = await request(s, '/api/illust/' + path, { ...opts, headers: { ...SETTINGS_HEADERS, ...(opts.headers || {}) } });
  const j = await res.json().catch(() => ({}));
  if (res.status === 404) throw new Error('공방에 삽화 기능이 아직 없어요. 공방 초기 설치를 먼저 끝내 주세요');
  if (res.status === 409) throw new Error('공방 버전이 달라요. 런팟을 껐다 켜 주세요');
  if (!res.ok || j.success === false) throw new Error(j.error || `공방 오류 (${res.status})`);
  return j;
}

// 공방에 있는 봇 목록과 기본 배포 봇(설정 본보기)
export async function remoteBots(s) {
  const j = await illust(s, 'bot_mode/bots');
  return j.bots || [];
}

async function templateFrom(s, bots) {
  const t = bots.find((b) => b.distribution_scope !== 'local' && (b.characters || []).length) || bots[0];
  if (!t) return {};
  let systemPrompt = null;
  try {
    const sp = await illust(s, 'bot_mode/system_prompt?bot_name=' + encodeURIComponent(t.name));
    if (sp.preset && typeof sp.text === 'string') systemPrompt = { name: sp.preset, scope: sp.scope, content: sp.text };
  } catch { /* 없으면 공방 기본 */ }
  return { template: t, systemPrompt };
}

// 파일로 받을 때도 런팟이 켜져 있으면 공방 기본 봇의 설정을 빌려 와요 (꺼져 있으면 없이)
export async function workshopDefaults(s) {
  if (!s || !s.podUrl) return {};
  try { return await templateFrom(s, await remoteBots(s)); } catch { return {}; }
}

// 넣고 나서 리스 플러그인이 이 봇을 쓰도록 '활성 봇'으로 골라요
export async function pushToWorkshop(s, botName, people, { activate = true, places = [] } = {}) {
  const bots = await remoteBots(s);
  const { template, systemPrompt } = await templateFrom(s, bots);
  const { zip } = await buildZip(botName, people, { template, systemPrompt, places });
  if (zip.size > 11.5 * 1024 * 1024) throw new Error('그림이 너무 커요. 인물 수를 줄이거나 그림을 빼고 보내 주세요');
  const form = new FormData();
  form.append('file', new File([zip], `${botName}.zip`, { type: 'application/zip' }));
  const inspected = await illust(s, 'bot_mode/import/inspect', { method: 'POST', body: form });
  const name = inspected.suggested_name || botName;
  const done = await illust(s, 'bot_mode/import/commit', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ import_id: inspected.import_id, bot_name: name }),
  });
  const finalName = done.bot_name || done.name || name;
  if (activate) {
    try {
      await illust(s, 'illustration_context/bridge/bots', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bot_selected: finalName }),
      });
    } catch { /* 고르는 건 공방 화면에서도 돼요 */ }
  }
  return { name: finalName, renamed: name !== botName, warnings: done.warnings || inspected.warnings || [] };
}

// ---------- 시기 표시 규칙 (리스 봇에 '언제나 활성화' 로어북으로 들어가요) ----------
export const ERA_MARK = /\[\s*(?:시기|era)\s*[:：]\s*([^\]\n]{1,40}?)\s*\]/gi;
export function eraRuleText(eras) {
  const list = eras.map((e) => `${e.name}${e.note ? `(${e.note})` : ''}`).join(', ');
  return [
    '[시기 표시 규칙]',
    `이 이야기의 시기: ${list}. 처음은 "${eras[0].name}"이다.`,
    `- 모든 답변의 맨 마지막 줄에 지금 장면의 시기를 [시기: 시기이름] 형식으로 딱 한 번 적는다. 예: [시기: ${eras[0].name}]`,
    '- 시간이 흘러 다음 시기로 넘어가면 그 답변부터 새 시기를 적는다. 회상 장면이면 회상 속 시기를 적는다.',
    '- {{user}}가 [시기: ...]를 쓰면 그 시기로 이야기를 이어 간다.',
    '- 시기 이름은 위 목록에 있는 그대로 쓴다. 인물의 나이·외모도 그 시기에 맞춘다.',
  ].join('\n');
}

// 기본 모습 태그 + 시기 설명 → 그 시기 모습 (AI)
export const ERA_LOOK_SYSTEM = `너는 애니메이션 그림 AI(Danbooru 태그 방식)용 캐릭터 태그 작가야.
한 인물의 '기본 모습' 태그와 '다른 시기' 설명을 받아, 그 시기의 모습 태그를 만들어.
반드시 JSON 하나만 답해: {"appearance": "...", "outfits": [{"name": "평소", "tags": "..."}]}
- 눈 색·머리 색·얼굴 특징처럼 같은 사람임을 알려 주는 태그는 그대로 두고, 나이·체격·머리 길이·흉터·수염·주름처럼 시간이 지나 바뀌는 것만 고쳐.
- 나이대 태그를 꼭 넣어(예: child, teenage, young adult, mature male, mature female, old man, old woman).
- outfits: 그 시기에 어울리는 옷차림 1~3개(한국어 이름, 영어 태그).`;

// ---------- 장소 ----------
export function placeRuleText(names, withEra) {
  return [
    '@@unrecursive', // 장소 이름을 늘어놓은 글이라, 이 글이 장소 설정(부산·교토…)을 줄줄이 깨우지 않게 해요
    '[장소 표시 규칙]',
    `이 이야기의 주요 장소: ${names.join(', ')}.`,
    `- 장면이 위 장소 중 하나에서 벌어지면 답변 맨 마지막 줄에 [장소: 장소이름] 을 적는다.${withEra ? ' 시기 표시와 같은 줄에 적는다. 예: [시기: ' + '…] [장소: ' + names[0] + ']' : ' 예: [장소: ' + names[0] + ']'}`,
    '- 장소 이름은 위 목록 그대로 쓴다. 목록에 없는 곳이면 장소 표시는 적지 않는다.',
  ].join('\n');
}
export const PLACE_SYSTEM = `너는 애니메이션 그림 AI(Danbooru 태그 방식)용 배경 태그 작가야.
장소 설명을 읽고 그 장소 배경을 그릴 영어 Danbooru 태그를 만들어.
반드시 JSON 하나만 답해: {"tags": "indoors, guild hall, wooden counter, ..."}
- 실내/실외(indoors/outdoors), 장소 종류, 눈에 띄는 물건·건축, 조명·분위기 순서로 8~15개.
- 사람·인물 태그는 넣지 마. 설정에 없는 건 지어내지 말고 무난하게.`;
