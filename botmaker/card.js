// 봇 카드 읽기·쓰기 (Character Card V3 / RisuAI charx·json·png)
// 이 프로젝트에서 직접 작성한 코드예요.
import { readRisum, writeRisum, loreFromRisu, loreToRisu } from './risum.js';

// ---------- 기본 봇 ----------
export function newBot() {
  return {
    id: crypto.randomUUID(),
    updated: Date.now(),
    name: '',
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    alternate_greetings: [],
    mes_example: '',
    system_prompt: '',
    post_history_instructions: '',
    creator_notes: '',
    creator: '',
    character_version: '1.0',
    tags: [],
    lore: [], // {id, name, keys:[], content, enabled, constant, order}
    images: [], // {id, kind:'icon'|'emotion'|'other', name, ext, blob}
    extra: null, // 불러온 카드에서 우리가 모르는 값(그대로 돌려줌)
  };
}

export function newLore() {
  return { id: crypto.randomUUID(), name: '', keys: [], content: '', enabled: true, constant: false, order: 100, ext: {} };
}

// 리스·포켓은 enabled:false를 무시해서 '끔'은 본문 맨 앞 @@dont_activate 로도 적어요 (더스크와 같은 방식)
const OFF = '@@dont_activate';
export function contentOut(l) {
  return l.enabled === false && !/^@@dont_activate\s*$/m.test(l.content) ? OFF + '\n' + l.content : l.content;
}
export function contentIn(text) {
  const lines = String(text || '').split('\n');
  let off = false;
  for (let i = 0; i < lines.length && lines[i].startsWith('@@'); i++) {
    if (lines[i].trim() === OFF) { lines.splice(i, 1); off = true; break; }
  }
  return { content: lines.join('\n'), off };
}

// ---------- 봇 → CCv3 ----------
function assetUri(img) {
  return `embeded://assets/${img.kind}/${img.id}.${img.ext}`;
}

// ---------- 시기·장소 배지 (리스 정규식, 화면에만 적용) ----------
// 봇이 적은 [시기: 10년 후] [장소: 헌터 길드] 를 채팅 화면에서 작은 배지로 바꿔 보여 줘요.
// 화면 표시(editdisplay)만 바꾸므로 원래 글은 그대로 남아 공방 삽화가 그 표시를 읽어요.
const BADGE = 'display:inline-block;padding:1px 9px;margin:2px 4px 0 0;border-radius:999px;font-size:0.8em;line-height:1.6;background:rgba(124,92,255,0.14);color:#6b4fe0;border:1px solid rgba(124,92,255,0.35)';
export const SCRIPT_TAG = '[공방] ';
// 📰 세상 반응: 답 끝의 <gb-buzz> 안 줄들을 실제 뉴스·게시판·SNS처럼 보이는 카드로 바꿔요 (화면 표시만).
// 줄 형식: [뉴스] 매체 | 시각 | 제목 | 리드   [게시판] 게시판 | 제목 | 조회 | 댓글 | 추천   [댓글] 닉네임 | 내용 | 추천
//          [SNS] @아이디 | 내용 | 반응   [속보] 기관 | 내용
// 색을 전부 직접 적어서 밝은 화면·어두운 화면(포켓리스 테마) 어디서든 같게 보여요.
const BZ = {
  wrap: 'margin:14px 0 2px;padding:9px;border-radius:14px;background:#14161f;border:1px solid #2c3040;font-size:0.86em;line-height:1.5;white-space:normal;text-align:left',
  head: 'font-size:0.74em;color:#8e96aa;margin:0 2px 6px;letter-spacing:0.02em',
  card: 'display:block;margin:0 0 6px;padding:8px 10px;border-radius:10px;background:#1f2330;border:1px solid #30364a',
  meta: 'display:block;font-size:0.76em;color:#8e96aa',
  title: 'display:block;font-weight:700;color:#f2f4f8;margin:1px 0',
  lead: 'display:block;font-size:0.9em;color:#b8bfcc',
  text: 'display:block;color:#e4e7ee',
};
const bzField = (n, need) => Array.from({ length: n }, (_, i) => (i < need ? (i ? '[ \\t]*\\|[ \\t]*' : '') + '([^|\\n]+?)' : '(?:[ \\t]*\\|[ \\t]*([^|\\n]*?))?')).join('');
// 카드는 <gb-buzz> 블록 안의 줄만 바꿔요 (본문의 [게시판] 의뢰 게시판 소품 줄이 세상 반응 카드로 잘못 바뀌지 않게)
const BZ_IN = '(?=(?:(?!<gb-buzz>)[\\s\\S])*?</gb-buzz>)';
const bzLine = (tag, n, need) => `[\\r\\n]*${BZ_IN}[ \\t]*\\[${tag}\\][ \\t]*${bzField(n, need)}[ \\t]*(?:[\\r\\n]+|(?=<)|$)`;
function buzzScripts() {
  const s = (name, inRe, out) => ({ comment: SCRIPT_TAG + '세상 반응 · ' + name, in: inRe, out, type: 'editdisplay', ableFlag: false });
  return [
    s('뉴스', bzLine('뉴스', 4, 3), `<span data-gb="뉴스" style="${BZ.card}"><span style="${BZ.meta}"><b style="color:#ff6b61">$1</b> · $2</span><span data-gbt="1" style="${BZ.title}">$3</span><span style="${BZ.lead}">$4</span></span>`),
    s('속보', bzLine('속보', 2, 2), `<span data-gb="속보" style="${BZ.card};background:#3a1518;border-color:#7a2a2f"><span style="${BZ.meta};color:#ff9a92"><b style="color:#fff;background:#e5352b;border-radius:4px;padding:0 5px;margin-right:5px">속보</b>$1</span><span data-gbt="1" style="${BZ.title}">$2</span></span>`),
    s('게시판', bzLine('게시판', 5, 2), `<span data-gb="게시판" style="${BZ.card}"><span style="${BZ.meta}"><b style="color:#7fb4ff">$1</b></span><span data-gbt="1" style="${BZ.title}">$2</span><span style="${BZ.meta}">$3 &nbsp; 💬 $4 &nbsp; 👍 $5</span></span>`),
    s('댓글', bzLine('댓글', 3, 2), `<span style="${BZ.card};margin:-3px 0 6px 14px;padding:5px 9px;background:#191c27;border-left:2px solid #4a5270"><span style="${BZ.meta}">ㄴ <b style="color:#c9cfdc">$1</b> &nbsp; 👍 $3</span><span style="${BZ.text}">$2</span></span>`),
    s('SNS', bzLine('SNS', 3, 2), `<span style="${BZ.card};border-radius:14px"><span style="${BZ.meta}"><b style="color:#e4e7ee">$1</b></span><span style="${BZ.text}">$2</span><span style="${BZ.meta}">♡ $3</span></span>`),
    // 예전 형식(📰 매체 · 제목)이나 형식이 어긋난 줄도 깨지지 않게 줄바꿈은 살려요
    s('틀', '<gb-buzz>\\s*([\\s\\S]*?)\\s*</gb-buzz>', `<div style="${BZ.wrap}"><div style="${BZ.head}">📡 지금 세상은</div><div style="display:flex;flex-direction:column;white-space:pre-line;color:#e4e7ee">$1</div></div>`),
  ];
}
export function storyScripts(bot) {
  const out = [];
  if ((bot.eras || []).filter((e) => e && e.name).length > 1) {
    out.push({ comment: SCRIPT_TAG + '시기 배지', in: '\\[\\s*(?:시기|era)\\s*[:：]\\s*([^\\]\\n]{1,40}?)\\s*\\]', out: `<span style="${BADGE}">⏳ $1</span>`, type: 'editdisplay', ableFlag: false });
  }
  const hasPlaces = bot.lore.some((l) => l.ext && (l.ext.da_kind === 'place' || (!l.ext.da_kind && l.ext.da_place)) && l.ext.gongbang_place && String(l.ext.gongbang_place.tags || '').trim());
  if (hasPlaces) {
    out.push({ comment: SCRIPT_TAG + '장소 배지', in: '\\[\\s*(?:장소|place)\\s*[:：]\\s*([^\\]\\n]{1,40}?)\\s*\\]', out: `<span style="${BADGE}">📍 $1</span>`, type: 'editdisplay', ableFlag: false });
  }
  if (bot.buzz === true) out.push(...buzzScripts());
  return out;
}
// 🎨 대사·묘사 색: 리스는 봇의 배경 HTML(card의 risuai.backgroundHTML)을 채팅 화면에 깔아요 → 포켓리스에서도 같은 색
const COLOR_RE = /<!--gongbang-colors-->[\s\S]*?<!--\/gongbang-colors-->\n?/g;
export const PLAY_STYLE_DEFAULT = { on: true, dialog: '#ffd866', narr: '#9ecbff', thought: '#c9b3ff' };
export const colorCss = (st) => `p,li{color:${st.narr} !important} mark[risu-mark="quote2"],mark[risu-mark="blockquote2"]{color:${st.dialog} !important;background:none !important} mark[risu-mark="quote1"],mark[risu-mark="blockquote1"]{color:${st.thought} !important;background:none !important}`;
const safeColor = (c, d) => (/^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : d);
export const styleOf = (bot) => { const s = { ...PLAY_STYLE_DEFAULT, ...(bot.playStyle || {}) }; for (const k of ['dialog', 'narr', 'thought']) s[k] = safeColor(s[k], PLAY_STYLE_DEFAULT[k]); return s; };
const colorBlock = (bot) => (bot.playStyle && bot.playStyle.on ? `<!--gongbang-colors--><style>${colorCss(styleOf(bot))}</style><!--/gongbang-colors-->` : '');
function risuExt(extra, bot) {
  const risuai = { ...(((extra.data && extra.data.extensions) || {}).risuai || {}) };
  const scripts = mergeScripts(risuai.customScripts, bot);
  const hadBg = typeof risuai.backgroundHTML === 'string';
  const bg = [String(risuai.backgroundHTML || '').replace(COLOR_RE, '').trim(), colorBlock(bot)].filter(Boolean).join('\n');
  if (!scripts.length && !risuai.customScripts && !bg && !hadBg) return {};
  const out = { ...risuai };
  if (scripts.length || risuai.customScripts) out.customScripts = scripts;
  if (bg || hadBg) out.backgroundHTML = bg;
  return { risuai: out };
}
// 이미 있는 정규식은 두고, 이 도구가 넣은 것([공방] …)만 새로 바꿔요
const mergeScripts = (list, bot) => [...(Array.isArray(list) ? list : []).filter((x) => !String((x && x.comment) || '').startsWith(SCRIPT_TAG)), ...storyScripts(bot)];

export function toCardJson(bot, { withAssets = true } = {}) {
  const extra = bot.extra || {};
  const data = {
    ...(extra.data || {}),
    name: bot.name,
    description: bot.description,
    personality: bot.personality,
    scenario: bot.scenario,
    first_mes: bot.first_mes,
    alternate_greetings: bot.alternate_greetings.filter((g) => g.trim()),
    mes_example: bot.mes_example,
    system_prompt: bot.system_prompt,
    post_history_instructions: bot.post_history_instructions,
    creator_notes: bot.creator_notes,
    creator: bot.creator,
    character_version: bot.character_version,
    tags: bot.tags,
    group_only_greetings: (extra.data && extra.data.group_only_greetings) || [],
    nickname: (extra.data && extra.data.nickname) || '',
    // 이 도구가 같은 봇인지 알아보는 표시 (리스·더스크는 모르는 칸이라 무시하고 그대로 둬요)
    extensions: { ...((extra.data && extra.data.extensions) || {}), ...risuExt(extra, bot), gongbang_botmaker: { id: bot.id, updated: bot.updated, ...(bot.look ? { look: bot.look } : {}), ...(bot.illust ? { illust: bot.illust } : {}), ...(bot.eras && bot.eras.length ? { eras: bot.eras } : {}), ...(bot.board ? { board: bot.board } : {}), ...(bot.relations && bot.relations.length ? { relations: bot.relations } : {}), ...(bot.tiers ? { tiers: bot.tiers } : {}), ...(bot.items ? { items: bot.items } : {}), ...(bot.moduleIds ? { moduleIds: bot.moduleIds } : {}), ...(bot.embedMods ? { embedMods: bot.embedMods } : {}), ...(bot.playStyle ? { playStyle: bot.playStyle } : {}), ...(typeof bot.buzz === 'boolean' ? { buzz: bot.buzz } : {}), ...(bot.world ? { world: bot.world } : {}),
      // 이 앱에서 내보낸 파일을 이 앱으로 다시 가져올 때 잃지 않게: 지도 위치·달력·그림체·그림 엔진·삽화 지침, 그림마다 누구 그림인지(who·복장·시기·시드…), 로어북 항목 id(이야기·도감 스킬이 id 로 이어져 있어요)
      ...(bot.geo ? { geo: bot.geo } : {}), ...(bot.calendar ? { calendar: bot.calendar } : {}), ...(bot.artStyle ? { artStyle: bot.artStyle } : {}), ...(bot.imageEngine ? { imageEngine: bot.imageEngine } : {}), ...(bot.illustGuide ? { illustGuide: bot.illustGuide } : {}),
      loreIds: bot.lore.map((l) => l.id), ...(withAssets ? { imgs: bot.images.map((im) => { const { blob, sharedFrom, ...m } = im; return m; }) } : {}) } },
    character_book: {
      ...((extra.data && extra.data.character_book) || {}),
      name: bot.name,
      extensions: ((extra.data && extra.data.character_book) || {}).extensions || {},
      entries: bot.lore.map((l, i) => {
        const r = l.risu || {};
        const ext = { ...(l.ext || (l.raw && l.raw.extensions) || r.extentions || {}) };
        return {
          ...(l.raw || {}),
          keys: l.keys,
          content: contentOut(l),
          extensions: ext,
          enabled: l.enabled,
          insertion_order: Number(l.order) || 0,
          constant: l.constant,
          selective: (l.raw && l.raw.selective) || r.selective || false,
          secondary_keys: (l.raw && l.raw.secondary_keys) || (r.secondkey ? r.secondkey.split(',').map((x) => x.trim()) : []),
          use_regex: (l.raw && l.raw.use_regex) || r.useRegex || false,
          case_sensitive: (l.raw && l.raw.case_sensitive) || false,
          name: l.name,
          comment: l.name,
          id: i,
          ...(r.mode && r.mode !== 'normal' ? { mode: r.mode } : {}),
          ...(r.folder ? { folder: r.folder } : {}),
        };
      }),
    },
    assets: [],
  };
  if (withAssets) {
    const icon = bot.images.find((im) => im.kind === 'icon');
    data.assets = bot.images.map((im) => ({
      type: im.kind,
      uri: assetUri(im),
      name: im === icon ? 'main' : im.name || im.id,
      ext: im.ext,
    }));
  } else {
    data.assets = [{ type: 'icon', uri: 'ccdefault:', name: 'main', ext: 'png' }];
  }
  return { spec: 'chara_card_v3', spec_version: '3.0', data };
}

// ---------- CCv3 → 봇 ----------
// 이 앱이 내보낸 파일이면 로어북 항목 id 를 그대로 되살려요 (개수·순서가 같을 때만)
function keepLoreIds(bot, mark) {
  if (mark && Array.isArray(mark.loreIds) && mark.loreIds.length === bot.lore.length && mark.loreIds.every((x) => typeof x === 'string' && x) && new Set(mark.loreIds).size === mark.loreIds.length) bot.lore.forEach((l, i) => { l.id = mark.loreIds[i]; });
}
export function fromCardJson(card, files = {}) {
  let data = card.data || card; // V1은 data 없이 바로 값이 있어요
  if (card.spec === undefined && !card.data) data = card;
  const bot = newBot();
  const str = (v) => (typeof v === 'string' ? v : '');
  bot.name = str(data.name) || str(data.char_name);
  bot.description = str(data.description) || str(data.char_persona);
  bot.personality = str(data.personality);
  bot.scenario = str(data.scenario) || str(data.world_scenario);
  bot.first_mes = str(data.first_mes) || str(data.char_greeting);
  bot.alternate_greetings = Array.isArray(data.alternate_greetings) ? data.alternate_greetings.map(str) : [];
  bot.mes_example = str(data.mes_example) || str(data.example_dialogue);
  bot.system_prompt = str(data.system_prompt);
  bot.post_history_instructions = str(data.post_history_instructions);
  bot.creator_notes = str(data.creator_notes);
  bot.creator = str(data.creator);
  bot.character_version = str(data.character_version) || '1.0';
  bot.tags = Array.isArray(data.tags) ? data.tags.map(str) : [];
  const book = data.character_book;
  if (book && Array.isArray(book.entries)) {
    bot.lore = book.entries.map((e) => { const c = contentIn(str(e.content)); return {
      id: crypto.randomUUID(),
      name: str(e.name) || str(e.comment),
      keys: Array.isArray(e.keys) ? e.keys.map(str) : [],
      content: c.content,
      enabled: e.enabled !== false && !c.off,
      constant: !!e.constant,
      order: Number(e.insertion_order) || 0,
      folder: e.mode === 'folder',
      ext: { ...(e.extensions || {}) },
      raw: e,
    }; });
  }
  // 그림
  const mark0 = data.extensions && data.extensions.gongbang_botmaker;
  const metas = mark0 && Array.isArray(mark0.imgs) && Array.isArray(data.assets) && mark0.imgs.length === data.assets.length ? mark0.imgs : null;
  if (Array.isArray(data.assets)) {
    for (const [ai, a] of data.assets.entries()) {
      const uri = str(a.uri);
      let path = null;
      if (uri.startsWith('embeded://')) path = uri.slice('embeded://'.length);
      else if (uri.startsWith('embedded://')) path = uri.slice('embedded://'.length);
      else if (uri.startsWith('__asset:')) path = uri; // PNG 안 에셋
      if (!path || !files[path]) continue;
      const ext = (str(a.ext) || path.split('.').pop() || 'png').toLowerCase();
      const kind = a.type === 'icon' ? 'icon' : a.type === 'emotion' ? 'emotion' : 'other';
      bot.images.push({
        id: crypto.randomUUID(),
        kind,
        name: a.name === 'main' && kind === 'icon' ? '대표' : str(a.name),
        ext,
        blob: new Blob([files[path]], { type: mimeOf(ext) }),
      });
      // 이 앱이 내보낸 파일이면 그림 정보(누구 그림인지·복장·시기·시드·id)를 그대로 되살려요
      const m = metas && metas[ai];
      if (m && typeof m === 'object' && (m.kind || 'other') === kind) { const im = bot.images[bot.images.length - 1]; const { blob: _b, ext: _e, sharedFrom: _s, ...keep } = m; Object.assign(im, keep, { ext, blob: im.blob }); if (typeof im.id !== 'string' || !im.id) im.id = crypto.randomUUID(); }
    }
  }
  const mark = data.extensions && data.extensions.gongbang_botmaker;
  if (mark && typeof mark.id === 'string') { bot.id = mark.id; bot.updated = Number(mark.updated) || Date.now(); }
  if (mark && mark.look && typeof mark.look === 'object') bot.look = mark.look;
  if (mark && mark.illust && typeof mark.illust === 'object') bot.illust = mark.illust;
  if (mark && Array.isArray(mark.eras)) bot.eras = mark.eras.filter((e) => e && e.id && e.name);
  if (mark && mark.board && typeof mark.board === 'object') bot.board = mark.board;
  if (mark && mark.tiers && typeof mark.tiers === 'object') bot.tiers = mark.tiers;
  if (mark && mark.items && typeof mark.items === 'object') bot.items = mark.items;
  if (mark && mark.moduleIds && typeof mark.moduleIds === 'object') bot.moduleIds = mark.moduleIds;
  if (mark && mark.embedMods && typeof mark.embedMods === 'object') bot.embedMods = mark.embedMods;
  if (mark && mark.playStyle && typeof mark.playStyle === 'object') bot.playStyle = mark.playStyle;
  if (mark && typeof mark.buzz === 'boolean') bot.buzz = mark.buzz;
  if (mark && mark.world && typeof mark.world === 'object') bot.world = mark.world;
  if (mark && Array.isArray(mark.relations)) bot.relations = mark.relations.filter((r) => r && r.a && r.b);
  if (mark && mark.geo && typeof mark.geo === 'object') bot.geo = mark.geo;
  if (mark && mark.calendar && typeof mark.calendar === 'object') bot.calendar = mark.calendar;
  if (mark && mark.artStyle && typeof mark.artStyle === 'object') bot.artStyle = mark.artStyle;
  if (mark && typeof mark.imageEngine === 'string') bot.imageEngine = mark.imageEngine;
  if (mark && typeof mark.illustGuide === 'string') bot.illustGuide = mark.illustGuide;
  keepLoreIds(bot, mark);
  const { character_book, assets, ...rest } = data;
  const keepBook = character_book ? { ...character_book } : undefined;
  if (keepBook) delete keepBook.entries;
  bot.extra = { data: { ...rest, character_book: keepBook } };
  return bot;
}

export function mimeOf(ext) {
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext] || 'application/octet-stream';
}

// ---------- ZIP (저장 방식 쓰기, 읽기는 저장·deflate 둘 다) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function makeZip(entries) {
  // entries: [{name, data:Uint8Array}]
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 이름
    local.setUint16(8, 0, true); // 저장(압축 안 함)
    local.setUint16(12, 33, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, e.data.length, true);
    local.setUint32(22, e.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, e.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(14, 33, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, e.data.length, true);
    cd.setUint32(24, e.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + e.data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

async function inflateRaw(data) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Blob([data]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function readZip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip 파일이 아니에요');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = {};
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const loff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const lnlen = dv.getUint16(loff + 26, true);
    const lxlen = dv.getUint16(loff + 28, true);
    const start = loff + 30 + lnlen + lxlen;
    const raw = u8.subarray(start, start + csize);
    if (method === 0) files[name] = raw.slice();
    else if (method === 8) files[name] = await inflateRaw(raw);
  }
  return files;
}

// ---------- PNG 카드 ----------
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function readPngText(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const dec = new TextDecoder('latin1');
  const out = {};
  let p = 8;
  while (p + 8 <= u8.length) {
    const len = dv.getUint32(p);
    const type = dec.decode(u8.subarray(p + 4, p + 8));
    if (type === 'tEXt') {
      const body = u8.subarray(p + 8, p + 8 + len);
      const z = body.indexOf(0);
      const key = dec.decode(body.subarray(0, z));
      const val = dec.decode(body.subarray(z + 1));
      if (key === 'chara' || key === 'ccv3') out[key] = val;
      else if (key.startsWith('chara-ext-asset_')) out[key] = val;
    }
    if (type === 'IEND') break;
    p += 12 + len;
  }
  return out;
}

export function writePngText(buf, chunks) {
  // chunks: {key: latin1 string}
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const parts = [u8.subarray(0, 8)];
  let p = 8;
  const dec = new TextDecoder('latin1');
  while (p + 8 <= u8.length) {
    const len = dv.getUint32(p);
    const type = dec.decode(u8.subarray(p + 4, p + 8));
    const whole = u8.subarray(p, p + 12 + len);
    if (type === 'IEND') {
      for (const [k, v] of Object.entries(chunks)) parts.push(pngChunk('tEXt', latin1(k + '\0' + v)));
      parts.push(whole);
      break;
    }
    if (type === 'tEXt') {
      const body = u8.subarray(p + 8, p + 8 + len);
      const key = dec.decode(body.subarray(0, body.indexOf(0)));
      if (key === 'chara' || key === 'ccv3' || key.startsWith('chara-ext-asset_')) { p += 12 + len; continue; }
    }
    parts.push(whole);
    p += 12 + len;
  }
  return new Blob(parts, { type: 'image/png' });
}
function latin1(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(latin1(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function utf8ToB64(s) {
  return bytesToB64(new TextEncoder().encode(s));
}
function b64ToUtf8(b) {
  return new TextDecoder().decode(b64ToBytes(b));
}

// ---------- 불러오기 ----------
export async function importFile(file) {
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const name = file.name.toLowerCase();
  // PNG
  if (u8[0] === 0x89 && u8[1] === 0x50) {
    const t = readPngText(buf);
    const raw = t.ccv3 || t.chara;
    if (!raw) throw new Error('이 PNG에는 봇 정보가 없어요');
    const card = JSON.parse(b64ToUtf8(raw));
    const files = {};
    for (const [k, v] of Object.entries(t)) {
      if (k.startsWith('chara-ext-asset_')) files['__asset:' + k.slice('chara-ext-asset_'.length)] = b64ToBytes(v);
    }
    const bot = fromCardJson(card, files);
    if (!bot.images.some((im) => im.kind === 'icon')) {
      bot.images.unshift({ id: crypto.randomUUID(), kind: 'icon', name: '대표', ext: 'png', blob: new Blob([u8], { type: 'image/png' }) });
    }
    return bot;
  }
  // ZIP (charx)
  if (u8[0] === 0x50 && u8[1] === 0x4b) {
    const files = await readZip(buf);
    if (!files['card.json']) throw new Error('charx 안에 card.json이 없어요');
    const card = JSON.parse(new TextDecoder().decode(files['card.json']));
    const bot = fromCardJson(card, files);
    // 리스 모듈(module.risum: 로어북·정규식·트리거). 리스·더스크는 이쪽 로어북을 써요.
    if (files['module.risum']) {
      const { module, tail } = await readRisum(files['module.risum']);
      if (Array.isArray(module.lorebook)) {
        // 봇에 넣어 둔 공방 기능(상태판·도감 등)은 내보낼 때마다 새로 만들어요 → 로어북으로 안 가져와요
        bot.lore = module.lorebook.filter((l) => !(l && l.extentions && l.extentions.gongbang_embed)).map((l) => {
          const x = loreFromRisu(l);
          const c = contentIn(x.content);
          x.content = c.content;
          if (c.off) x.enabled = false;
          return x;
        });
        keepLoreIds(bot, card.data && card.data.extensions && card.data.extensions.gongbang_botmaker);
      }
      const { lorebook, ...rest } = module;
      bot.risum = { module: rest, tail: new Blob([tail]), tailId: crypto.randomUUID() };
    }
    return bot;
  }
  // JSON
  const text = new TextDecoder().decode(u8);
  if (name.endsWith('.json') || text.trim().startsWith('{')) {
    return fromCardJson(JSON.parse(text));
  }
  throw new Error('charx, png, json 파일만 불러올 수 있어요');
}

// ---------- 내보내기 ----------
// embed = { lorebook, trigger }: 상태판·도감 같은 공방 기능을 봇 파일 자체에 넣어요(리스에서 모듈을 따로 안 넣어도 돼요)
const isOurTrigger = (t) => String((t && t.comment) || '').startsWith('공방 ');
export async function exportCharx(bot, { embed, lite } = {}) {
  // 아직 못 받은(비어 있는) 그림 하나 때문에 리스 엔진이 'asset not found' 로 봇 열기를 통째로 실패하지 않게, 비어 있는 그림은 빼고 담아요 (클라우드에서 받으면 채워져요)
  bot = { ...bot, images: (bot.images || []).filter((im) => im.blob && im.blob.size) };
  // lite: 플레이·시험용 엔진에는 글만 필요해요. 그림 수백 장(수십 MB)을 통째로 압축·풀면 폰 메모리가 터져서 앱이 꺼져요 → 그림이 많으면 대표 그림 하나만 담아요
  // 단, 그림이 적은 봇(리스에서 가져온 감정 그림·{{asset}} 봇 등)은 엔진이 그림을 쓸 수 있어서 그대로 담아요
  if (lite && (bot.images.length > 30 || bot.images.reduce((n, im) => n + im.blob.size, 0) > 12e6)) bot = { ...bot, images: bot.images.filter((im) => im.kind === 'icon').slice(0, 1) };
  const card = toCardJson(bot, { withAssets: true });
  const enc = new TextEncoder();
  const entries = [{ name: 'card.json', data: enc.encode(JSON.stringify(card)) }];
  for (const im of bot.images) {
    entries.push({ name: assetUri(im).slice('embeded://'.length), data: new Uint8Array(await im.blob.arrayBuffer()) });
  }
  const ex = { lorebook: (embed && embed.lorebook) || [], trigger: (embed && embed.trigger) || [] };
  const base = bot.risum ? bot.risum.module : null;
  if (base || ex.lorebook.length || ex.trigger.length) {
    // 리스는 module.risum이 있으면 그 안의 정규식·트리거로 캐릭터 것을 바꿔요 → 카드에 있던 것도 같이 담아요
    const rx = (((bot.extra || {}).data || {}).extensions || {}).risuai || {};
    const oldTrig = (base ? base.trigger : rx.triggerscript) || [];
    const module = {
      ...(base || { name: `${bot.name || '봇'} Module`, description: 'Module for ' + (bot.name || '봇'), id: crypto.randomUUID() }),
      regex: mergeScripts(base ? base.regex : rx.customScripts, bot),
      trigger: [...(Array.isArray(oldTrig) ? oldTrig : []).filter((t) => !isOurTrigger(t)), ...ex.trigger],
      lorebook: [...bot.lore.map((l) => {
        const r = loreToRisu({ ...l, content: contentOut(l) });
        if (l.risu && l.risu.content !== r.content) r.loreCache = null; // 내용이 바뀌면 옛 캐시는 버려요
        return r;
      }), ...ex.lorebook],
    };
    const tail = base ? new Uint8Array(await bot.risum.tail.arrayBuffer()) : undefined;
    entries.push({ name: 'module.risum', data: await writeRisum(module, tail) });
  }
  return makeZip(entries);
}

export function exportJson(bot) {
  const card = toCardJson(bot, { withAssets: false });
  return new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' });
}

export async function exportPng(bot) {
  const icon = bot.images.find((im) => im.kind === 'icon');
  if (!icon) throw new Error('대표 그림이 있어야 PNG로 내보낼 수 있어요');
  const pngBuf = await toPngBuffer(icon.blob);
  const card = toCardJson(bot, { withAssets: false });
  const chunks = {};
  // 대표 외 그림도 PNG 안에 넣어요 (리스 방식)
  let n = 0;
  const assets = [{ type: 'icon', uri: 'ccdefault:', name: 'main', ext: 'png' }];
  for (const im of bot.images) {
    if (im === icon) continue;
    n++;
    chunks['chara-ext-asset_' + n] = bytesToB64(new Uint8Array(await im.blob.arrayBuffer()));
    assets.push({ type: im.kind, uri: '__asset:' + n, name: im.name || im.id, ext: im.ext });
  }
  card.data.assets = assets;
  chunks.ccv3 = utf8ToB64(JSON.stringify(card));
  const v2 = JSON.parse(JSON.stringify(card));
  v2.spec = 'chara_card_v2';
  v2.spec_version = '2.0';
  chunks.chara = utf8ToB64(JSON.stringify(v2));
  return writePngText(pngBuf, chunks);
}

async function toPngBuffer(blob) {
  if (blob.type === 'image/png') return blob.arrayBuffer();
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  const png = await new Promise((r) => c.toBlob(r, 'image/png'));
  return png.arrayBuffer();
}
