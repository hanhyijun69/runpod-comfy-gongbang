// 공방 봇 만들기 — 더스크 스튜디오처럼: 홈(만들기 입력 + 내 작품) → 작업판(카드 | 지도) + 아래 AI 입력줄 + 시험 대화
import * as db from './db.js';
// 사이트에 올릴 때 바뀌어요(옛 파일이 남아 있는지 설정 맨 위에서 확인)
const APP_VERSION = '__GB_VERSION__';
// 폰 브라우저가 옛 화면을 들고 있으면 새 버전으로 한 번 다시 열어요
const newestVersion = async () => {
  const html = await (await fetch('./index.html?check=' + Date.now(), { cache: 'no-store' })).text();
  return (html.match(/app\.js\?v=([^"']+)/) || [])[1];
};
const reloadTo = (v) => location.replace(location.pathname + '?r=' + encodeURIComponent(v) + location.hash);
(async () => {
  if (APP_VERSION.startsWith('__')) return;
  try {
    const v = await newestVersion();
    const key = 'gbReloadedFor';
    if (v && v !== APP_VERSION && sessionStorage.getItem(key) !== v) {
      sessionStorage.setItem(key, v);
      reloadTo(v);
    }
  } catch {}
  // 탭을 계속 열어 둔 PC에서도 새 버전이 나오면 알려요 (돌아올 때, 그리고 5분마다)
  let told = '';
  const again = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const v = await newestVersion();
      if (!v || v === APP_VERSION || v === told) return;
      told = v;
      const bar = document.createElement('div');
      bar.className = 'newver';
      const btn = document.createElement('button');
      btn.textContent = '지금 새로고침';
      btn.onclick = () => reloadTo(v);
      bar.append('✨ 새 버전이 나왔어요. 새로고침하면 바뀐 화면이 보여요 ', btn);
      document.querySelectorAll('.newver').forEach((e) => e.remove());
      document.body.append(bar);
    } catch {}
  };
  document.addEventListener('visibilitychange', again);
  setInterval(again, 300000);
})();
import { readRisum, writeRisum, loreFromRisu } from './risum.js';
import { autoRuleEntry, autoTrigger } from './risu-auto.js';
import { newBot, newLore, importFile, exportCharx, exportJson, exportPng, mimeOf, makeZip, PLAY_STYLE_DEFAULT, colorCss, styleOf } from './card.js';
import * as ai from './ai.js';
import { abilIcon, abilKind } from './abilicons.js';
import * as SK from './skillfx.js';
import * as K from './calendar.js';
import * as cloud from './cloud.js';
import * as bk from './backup.js';
import * as gb from './gongbang.js';
import * as nai from './nai.js';
import * as emb from './embed.js';
import * as ib from './gongbang-bot.js';
import { scanAssets, probeImages, contactSheet } from './assetcheck.js';
import { mountWorldMap, geoKey, hasGeo, osmRefine, GEO_PLACES_SYSTEM, GEO_LORE_SYSTEM, WORLD_GEN_SYSTEM, GEO_WORLDS_RULE, worldsBrief, wxy2ll, W_PALETTES } from './worldmap.js';
ai.setRole('side', GEO_PLACES_SYSTEM, GEO_LORE_SYSTEM, gb.LOOK_SYSTEM, ib.ERA_LOOK_SYSTEM);
ai.setRole('light', ib.PLACE_SYSTEM);

// ---------- 작은 도구 ----------
// 그림 없는 칸에 넣는 첫 글자: 이모지(두 칸짜리 글자)가 반쪽으로 깨지지 않게, '[장비] 이름'은 괄호 말고 글자를 써요
const ch1 = (s) => { const t = String(s || ''); const m = t.match(/[\p{L}\p{N}\p{Extended_Pictographic}]/u); return m ? m[0] : (Array.from(t.trim())[0] || '?'); };
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const $app = document.getElementById('app');
let toastTimer;
// AI 연결이 안 돼서 난 오류에는 [연결하러 가기] 버튼을 붙여요 (글만 있으면 어디로 가야 할지 막막해서)
const AI_CONN_ERR = /AI 연결을 먼저|서비스 계정 JSON|구독 연결 프로그램|구독 연결 오류|내 PC의 구독 연결|모델 이름을 적어|Claude Code\) 연결에서만/;
const POD_OFF_ERR = /공방에 닿지 않아요|공방이 아직 켜지는 중|공방이 꺼져/;
// 브라우저가 내는 영어 오류에 쉬운 말 한 줄을 붙여요 (무슨 일인지, 뭘 하면 되는지)
const ERR_HINTS = [
  [/Failed to fetch|NetworkError|Load failed|ERR_INTERNET|ERR_NETWORK|network error/i, '인터넷이 끊겼거나 서버에 닿지 못했어요. 잠시 뒤 다시 해 보세요'],
  [/QuotaExceeded|quota.*exceed|storage.*full/i, '이 기기의 저장 공간이 모자라요. 안 쓰는 이야기·그림을 지우거나 🧹 정리를 해 보세요'],
  [/Unexpected token|Unexpected end of JSON|is not valid JSON/i, 'AI 답이 약속한 모양이 아니었어요. 한 번 더 해 보면 대개 돼요'],
  [/timed? ?out|timeout/i, '너무 오래 걸려서 끊겼어요. 잠시 뒤 다시 해 보세요'],
];
const errHint = (msg) => { if (typeof msg !== 'string' || /[가-힣]{2,}.*[.요]\s*\)?$/.test(msg) && !/[A-Za-z]{4,}/.test(msg)) return msg; for (const [re, tip] of ERR_HINTS) if (re.test(msg) && !msg.includes(tip)) return `${msg} · ${tip}`; return msg; };
function toast(msg, ms = 2500, action, kind) {
  { const m2 = errHint(msg); if (m2 !== msg) { msg = m2; ms = Math.max(ms, 6000); } }
  if (!action && !kind && POD_OFF_ERR.test(String(msg))) { action = ['⚡ 공방 켜기', () => podPower()]; ms = Math.max(ms, 9000); }
  if (!action && !kind && AI_CONN_ERR.test(String(msg))) { action = ['⚙ 연결하러 가기', () => settingsSheet()]; ms = Math.max(ms, 9000); }
  const t = document.getElementById('toast');
  t.className = kind === 'ach' ? 'ach' : action ? 'has-act' : '';
  t.replaceChildren(...(kind === 'ach' ? [h('span', { class: 'ach-ic' }, String(msg).match(/^\p{Extended_Pictographic}/u)?.[0] || '🏆'), h('div', {}, h('small', {}, '새 소식'), h('b', {}, String(msg).replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')))] : [h('span', { class: 't-msg' }, msg)]), action ? h('button', { class: 'btn small', style: 'margin-left:8px', onclick: () => { t.hidden = true; action[1](); } }, action[0]) : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const safeName = (s) => (s || '봇').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
const urls = new Map();
// 같은 그림(id·크기·종류가 같음)이면 클라우드에서 다시 받아 blob 객체만 새로 생겨도 같은 그림으로 봐요 (매번 주소를 새로 만들고 작은 그림을 다시 만들면 그림이 깜빡이고 메모리가 낭비돼요)
const sameBlob = (a, b) => a === b || (!!a && !!b && a.size > 0 && a.size === b.size && a.type === b.type);
function blobUrl(img) {
  const c = urls.get(img.id);
  if (c && sameBlob(c.blob, img.blob)) return c.url;
  if (c) URL.revokeObjectURL(c.url); // 같은 id 의 그림이 바뀌었으면(다시 받음·교체) 새로 만들어요
  const url = URL.createObjectURL(img.blob);
  urls.set(img.id, { blob: img.blob, url });
  return url;
}

// 🖼 목록·카드의 작은 그림: 큰 그림(832×1216 ≈ 디코딩 4MB)을 수십~수백 장 한꺼번에 풀면 폰 메모리가 터져 앱이 꺼지거나 하얀 칸만 떠요
// → 화면에 보이는 것만, 한 번에 하나씩, 작게 줄인 그림을 대신 써요 (원본은 눌러서 크게 볼 때만 읽어요)
// 🧑 그림에서 인물(배경과 다른 부분)의 테두리 상자를 찾아 '위쪽 상반신' 3:4 창을 계산해요.
// 배경이 한 색에 가깝지 않거나 인물이 이미 화면을 꽉 채우면 null (= 지금 그대로 보여줘요)
export function upperBodyWindow(bmp, opts = {}) {
  try {
    const W = bmp.width, H = bmp.height; if (!W || !H) return null;
    const aw = 64, ah = Math.max(8, Math.round(64 * H / W));
    const cv = document.createElement('canvas'); cv.width = aw; cv.height = ah;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0, aw, ah);
    const d = cx.getImageData(0, 0, aw, ah).data;
    const at = (x, y) => (y * aw + x) * 4;
    const edge = [];
    for (let x = 0; x < aw; x++) { edge.push(at(x, 0), at(x, 1)); }
    for (let y = 0; y < ah - 4; y++) { edge.push(at(0, y), at(1, y), at(aw - 1, y), at(aw - 2, y)); }
    const med = (c) => { const v = edge.map((i) => d[i + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const bg = [med(0), med(1), med(2)];
    const far = (i) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 70;
    if (edge.filter((i) => !far(i)).length < edge.length * 0.8) return null; // 배경이 장면처럼 복잡해요
    const col = new Array(aw).fill(0), row = new Array(ah).fill(0);
    let on = 0;
    for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) if (far(at(x, y))) { col[x]++; row[y]++; on++; }
    if (on < aw * ah * 0.02) return null;
    const lo = (a, k) => { let i = 0; while (i < a.length && a[i] < k) i++; return i; };
    const hi = (a, k) => { let i = a.length - 1; while (i >= 0 && a[i] < k) i--; return i; };
    let x0 = lo(col, 2), x1 = hi(col, 2), y0 = lo(row, 2), y1 = hi(row, 2);
    if (x1 <= x0 || y1 <= y0) return null;
    const nx = (x1 + 1 - x0) / aw, ny = (y1 + 1 - y0) / ah;
    if (nx > 0.9 && ny > 0.9) return null; // 이미 꽉 찬 상반신 그림
    const bx = x0 / aw * W, by = y0 / ah * H, bw = nx * W, bh = ny * H;
    let ww = Math.min(W, Math.max(W * (opts.min || 0.5), bw * 1.18)), wh = ww * 4 / 3;
    if (wh > H) { wh = H; ww = wh * 3 / 4; }
    // 키 큰 인물(전신)은 위쪽 절반쯤만, 머리 위 여백은 조금만
    let wx = bx + bw / 2 - ww / 2, wy = by - wh * 0.06;
    wx = Math.max(0, Math.min(W - ww, wx)); wy = Math.max(0, Math.min(H - wh, wy));
    if (ww > W * 0.97 && wy < 2) return null;
    return { x: wx, y: wy, w: ww, h: wh };
  } catch { return null; }
}
const smalls = new Map();
const SMALL_BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const smallQ = []; let smallBusy = false, smallObs = null;
async function smallPump() {
  if (smallBusy) return; smallBusy = true;
  try {
    while (smallQ.length) {
      const job = smallQ.shift(); const { img, px, cbs } = job;
      let url = '';
      try {
        const hit = smalls.get(img.id);
        if (hit && sameBlob(hit.blob, img.blob) && hit.px >= px) url = hit.url;
        else {
          // 🧑 프로필 칸(focus): 인물이 작거나 전신이면 위쪽 상반신 3:4 로 확대해 보여줘요 (원본은 그대로)
          const bmp = await createImageBitmap(img.blob, { resizeWidth: img.focus ? Math.round(px * 2) : px, resizeQuality: 'medium' });
          const cv = document.createElement('canvas');
          if (img.focus) {
            const r = upperBodyWindow(bmp), W = bmp.width, H = bmp.height;
            const sw = r ? r.w : W, sh = r ? r.h : Math.min(H, Math.round(W * 4 / 3)), sx = r ? r.x : 0, sy = r ? r.y : 0;
            cv.width = px; cv.height = Math.round(px * sh / sw);
            const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
          } else { cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0); }
          bmp.close && bmp.close();
          const out = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.9)); cv.width = cv.height = 0;
          if (out && out.size) { if (hit) URL.revokeObjectURL(hit.url); url = URL.createObjectURL(out); smalls.set(img.id, { blob: img.blob, px, url }); }
        }
      } catch { url = ''; }
      for (const f of cbs) { try { f(url); } catch { /* 칸이 이미 사라졌어도 괜찮아요 */ } }
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally { smallBusy = false; }
}
function smallAsk(img, px, cb) {
  const q = smallQ.find((j) => j.img.id === img.id && sameBlob(j.img.blob, img.blob) && j.px >= px);
  if (q) q.cbs.push(cb); else smallQ.push({ img, px, cbs: [cb] });
  smallPump();
}
function sImg(img, props = {}, px = 200, opts = {}) {
  const el = h('img', { alt: '', ...props });
  el.decoding = 'async';
  if (!img || !img.blob) return el;
  if (opts.focus) img = { id: img.id + '#f', blob: img.blob, focus: true };
  const hit = smalls.get(img.id);
  if (hit && sameBlob(hit.blob, img.blob) && hit.px >= px) { el.src = hit.url; return el; }
  el.src = SMALL_BLANK;
  const go = () => smallAsk(img, px, (u) => { el.src = u || blobUrl(img); });
  if (typeof IntersectionObserver === 'undefined') { go(); return el; }
  smallObs ||= new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { smallObs.unobserve(e.target); const f = e.target._go; e.target._go = null; f && f(); } }, { rootMargin: '240px' });
  el._go = go; smallObs.observe(el);
  return el;
}
// 작은 칸에 큰 그림을 그대로 줄여 띄우면 가는 선이 계단처럼 깨져 보여요 → 반씩 여러 번 곱게 줄인 작은 그림을 대신 보여줘요
const thumbs = new Map();
function thumbImg(img, cssW, attrs = {}) {
  const el = document.createElement('img');
  el.alt = ''; el.decoding = 'async';
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  const want = Math.round(cssW * Math.min(3, Math.max(2, window.devicePixelRatio || 1)));
  const c = thumbs.get(img.id);
  if (c && c.blob === img.blob && c.want >= want) { el.src = c.url; return el; }
  el.src = blobUrl(img);
  (async () => {
    try {
      let bmp = await createImageBitmap(img.blob);
      if (bmp.width <= want * 1.2) return;
      let cur = bmp;
      while (cur.width > want * 1.5) {
        const w = Math.max(want, Math.round(cur.width / 2)), hh = Math.round(cur.height * w / cur.width);
        const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
        const cx = cv.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high'; cx.drawImage(cur, 0, 0, w, hh);
        cur = cv;
      }
      const cv = document.createElement('canvas'); cv.width = want; cv.height = Math.round(cur.height * want / cur.width);
      const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(cur, 0, 0, cv.width, cv.height);
      const out = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.95));
      if (!out) return;
      if (c) URL.revokeObjectURL(c.url);
      const url = URL.createObjectURL(out);
      thumbs.set(img.id, { blob: img.blob, want, url });
      el.src = url;
    } catch { /* 그대로 큰 그림 */ }
  })();
  return el;
}
function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, multiple });
    inp.onchange = () => resolve([...inp.files]);
    inp.click();
  });
}
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; };
const clip = (s, n = 80) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
// 시트가 닫히면 작업판 다시 그리기
function onClose(fn) {
  const root = document.querySelector('.sheet-bg:last-of-type');
  if (!root) return;
  const obs = new MutationObserver(() => { if (!root.isConnected) { obs.disconnect(); fn(); } });
  obs.observe(document.body, { childList: true });
}

// ---------- 로어북 모양 (더스크와 같은 표시: extentions.da_*) ----------
const KINDS = { person: '인물', setting: '설정', place: '장소', system: '시스템' };
const GKINDS = { group: '그룹', aff: '소속', region: '지역', setting: '설정' };
const COLORS = ['#8ea2ff', '#c4b1ff', '#f2b8d6', '#9fd8c2', '#f4c98b', '#a8c8f0'];
const extOf = (l) => (l.ext ||= {});
const groupIdOf = (l) => (extOf(l).da_folder && extOf(l).da_folder.id) || (l.folder && l.risu && l.risu.key) || null;
const parentOf = (l) => extOf(l).da_parent || (l.risu && l.risu.folder) || null;
const kindOf = (l) => extOf(l).da_kind || (extOf(l).da_place ? 'place' : 'setting');
function groupsOf(bot) {
  const gs = [];
  for (const l of bot.lore) {
    const id = groupIdOf(l);
    const f = extOf(l).da_folder || {};
    if (id) gs.push({ id, l, name: l.name.replace(/^\[(소속|장소|지역)\]\s*/, '') || '(이름 없는 묶음)', color: f.color || '#c9c6d6', kind: f.kind || 'group', parent: parentOf(l) });
  }
  return gs;
}
// 묶음을 나무 순서로: [{g, depth, path}] (부모가 없거나 서로 물린 묶음은 맨 위로 꺼내요)
function groupTree(bot) {
  const gs = groupsOf(bot);
  const ids = new Set(gs.map((g) => g.id));
  const out = [], seen = new Set();
  const walk = (g, depth, path) => {
    if (seen.has(g.id)) return;
    seen.add(g.id);
    const p = path ? `${path} › ${g.name}` : g.name;
    out.push({ g, depth, path: p });
    for (const c of gs) if (c.parent === g.id) walk(c, depth + 1, p);
  };
  for (const g of gs) if (!g.parent || !ids.has(g.parent)) walk(g, 0, '');
  for (const g of gs) if (!seen.has(g.id)) walk(g, 0, '');
  return out;
}
function groupDescendants(bot, gid) {
  const gs = groupsOf(bot), out = new Set([gid]);
  for (let grew = true; grew;) { grew = false; for (const g of gs) if (g.parent && out.has(g.parent) && !out.has(g.id)) { out.add(g.id); grew = true; } }
  return out;
}
const foldKey = (b) => 'gbFold:' + b.id;
function foldSet(b) { try { return new Set(JSON.parse(localStorage.getItem(foldKey(b)) || '[]')); } catch { return new Set(); } }
function toggleFold(b, gid) {
  const f = foldSet(b);
  if (f.has(gid)) f.delete(gid); else f.add(gid);
  try { localStorage.setItem(foldKey(b), JSON.stringify([...f])); } catch { /* 저장 못 해도 화면은 그대로 */ }
}
function setParent(l, gid) {
  const e = extOf(l);
  if (l.risu && l.risu.folder) l.risu = { ...l.risu, folder: '' };
  if (gid) e.da_parent = gid; else delete e.da_parent;
}
function addGroup(bot, name, kind = 'group') {
  const l = newLore();
  l.name = name;
  l.ext = { da_folder: { id: crypto.randomUUID(), color: COLORS[groupsOf(bot).length % COLORS.length], kind } };
  bot.lore.push(l);
  return l;
}
function findGroupByName(bot, name) {
  if (!name) return null;
  const n = String(name).trim();
  return groupsOf(bot).find((g) => g.name === n) || null;
}
const stripCbs = (s) => String(s || '').replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
// 미리보기용: 장식 줄·CBS 태그를 걷어낸 글
function plain(s) {
  let t = stripCbs(s).replace(/^@@.*$/gm, '').replace(/\{\{user\}\}/gi, '유저').replace(/\{\{char\}\}/gi, '봇');
  for (let i = 0; i < 4; i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  return t.replace(/<[^>]+>/g, ' ');
}
// 더스크 규칙 항목은 리스용으로 '언제나'가 켜져 있지만 실제로는 키·조건으로 켜져요
function isAlways(l) {
  const r = extOf(l).da_rule;
  if (r) return !l.keys.length && !(r.cond || []).length;
  return !!l.constant;
}
// 시험 문장에 켜지는 항목
function litBy(l, text) {
  if (!text || groupIdOf(l)) return false;
  const t = text.toLowerCase();
  return l.keys.some((k) => k && t.includes(k.toLowerCase()));
}

// ---------- 상태 ----------
const state = { bot: null, view: 'card', settings: {}, nav: 0, probe: '', undo: null };
let saveTimer;
function touch() {
  if (!state.bot || state.viewOnly) return; // 📚 플레이 안 위키(보기 전용)에서는 저장하지 않아요
  state.bot.updated = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
const cloudStamp = new Map(); // 봇 id → 마지막으로 클라우드에 올리라고 한 때의 updated (안 바뀐 봇을 1분마다 통째로 다시 올리지 않게)
let savedSig = '';
const blobNos = new WeakMap(); let blobSeq = 0;
const blobNo = (bl) => { let n = blobNos.get(bl); if (!n) { n = ++blobSeq; blobNos.set(bl, n); } return n; };
// 🪟 같은 봇을 두 창(탭 두 개, 또는 설치한 앱 + 브라우저)에서 열어 두고 고치면, 예전엔 나중에 저장한 창이 봇을 통째로 덮어써서 다른 창에서 고친 글이 말없이 사라졌어요.
// 이제 저장 직전에 "내가 마지막으로 본 뒤에 다른 창이 저장했는지"를 보고, 그랬으면 덮지 않고 합쳐요(같은 칸을 둘 다 고쳤으면 이 창 것).
let tabBase = null; // { id, updated, json }: 이 창이 마지막으로 읽거나 적은 봇 (그림 파일은 표식으로)
function tabMark(bot) { return JSON.stringify(bot, function (k, v) { return v instanceof Blob ? { __blob: this && this.id ? 'img:' + this.id : 'k:' + k + ':' + v.size } : v; }); }
function tabNote(bot) { try { tabBase = bot ? { id: bot.id, updated: bot.updated || 0, json: tabMark(bot) } : null; } catch { tabBase = null; } }
async function tabMerge() {
  const b = state.bot;
  if (!b || !tabBase || tabBase.id !== b.id) return false;
  const theirs = await db.getBot(b.id);
  if (!theirs || (theirs.updated || 0) === tabBase.updated) return false;
  const blobs = new Map();
  const grab = (bot) => JSON.stringify(bot, function (k, v) { if (v instanceof Blob) { const key = this && this.id ? 'img:' + this.id : 'k:' + k + ':' + v.size; if (!blobs.has(key) || !blobs.get(key).size) blobs.set(key, v); } return v; });
  grab(theirs); grab(b); // 같은 그림이면 이 창 것을 써요
  const canon = (v) => JSON.stringify(v, (k, x) => (k === 'updated' ? undefined : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
  const mine = JSON.parse(tabMark(b));
  const merged = cloud.merge3(JSON.parse(tabBase.json), mine, JSON.parse(tabMark(theirs)));
  if (canon(merged) === canon(mine)) return false; // 다른 창에서 온 새 내용이 없어요 (이 창이 직접 받아 적은 경우 등)
  const fill = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.__blob === 'string' && Object.keys(v).length === 1) return blobs.get(v.__blob) || new Blob([]);
    if (Array.isArray(v)) return v.map(fill);
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = fill(v[k]); }
    return v;
  };
  const out = fill(merged);
  if (!out || !Array.isArray(out.lore) || !Array.isArray(out.images)) return false;
  out.updated = Math.max(Date.now(), (theirs.updated || 0) + 1);
  out.lore.forEach((l) => { l.ext ||= {}; });
  for (const k of Object.keys(b)) delete b[k];
  Object.assign(b, out); // 같은 봇 객체를 그대로 써요 (플레이 화면 등이 쥐고 있는 봇이 끊기지 않게)
  return true;
}
async function saveNow(opt) {
  clearTimeout(saveTimer);
  if (state.bot && !state.viewOnly) {
    try { syncLoreSkills(state.bot); } catch {}
    // 바뀐 게 없으면 다시 적지 않아요: 그림 수백 장짜리 봇을 1분마다(클라우드 맞출 때마다) 통째로 다시 쓰면 폰이 느려지고 뜨거워져요
    let sig = '';
    const mkSig = () => { try { return state.bot.id + '\n' + JSON.stringify(state.bot, (k, v) => (v instanceof Blob ? 'blob#' + blobNo(v) : v)); } catch { return ''; } };
    sig = mkSig();
    if (!sig || sig !== savedSig) {
      const bot = state.bot; let merged = false;
      // 닫히는 중(새로고침·탭 닫기)엔 시간이 없어 바로 적어요
      if (!(opt && opt.fast)) { try { merged = await tabMerge(); } catch (e) { console.warn('다른 창과 합치기', e); } }
      if (state.bot !== bot) return; // 기다리는 사이 다른 봇으로 넘어갔어요
      if (merged) sig = mkSig();
      await db.putBot(bot); savedSig = sig; tabNote(bot);
      if (merged) {
        if (!document.querySelector('.playpage')) { document.querySelectorAll('.sheet-bg').forEach((x) => x.remove()); if (document.querySelector('.board')) renderBot(); }
        toast('🪟 다른 창에서 고친 내용과 합쳤어요', 5000);
      }
    }
    const u = state.bot.updated || 0;
    if (cloudStamp.get(state.bot.id) !== u) { cloudStamp.set(state.bot.id, u); cloudPushSoon(state.bot.id); }
  }
}

// ⚙ 일의 무게에 맞는 모델: 본 이야기는 가장 좋은 모델, 보조 작업은 더 빠른 모델 (Claude 구독일 때)
function roleModelBox(s) {
  const pick = (role) => {
    const cur = () => { const v = (s.subModels || {})[role]; return v === undefined ? ai.SUB_MODEL_DEFAULT[role] : v; };
    const opts = [['same', '본 이야기와 같게'], ['opus', 'Opus (가장 좋음)'], ['sonnet', 'Sonnet (빠름)'], ['haiku', 'Haiku (가장 빠름)']];
    const known = opts.some(([k]) => k === cur());
    const sel = h('select', { onchange: (e) => { (s.subModels ||= {})[role] = e.target.value; saveSettings(); } },
      opts.map(([k, t]) => h('option', { value: k, selected: cur() === k }, t)), !known && h('option', { value: cur(), selected: true }, cur()));
    return h('div', { style: { margin: '8px 0' } }, h('div', { class: 'row', style: { alignItems: 'center', gap: '8px' } }, h('b', { class: 'grow' }, ai.ROLES[role].name), sel),
      h('div', { class: 'hint', style: { margin: '2px 0 0' } }, ai.ROLES[role].what));
  };
  return h('details', { style: { marginTop: '10px' }, open: true },
    h('summary', {}, '일마다 알맞은 모델 쓰기 (Claude 구독)'),
    h('p', { class: 'hint' }, '이야기 답은 위의 본 이야기 모델이 쓰고, 뒤에서 도는 일은 더 빠른 모델이 맡아요. 그만큼 빨라지고 구독 사용량도 아껴요.'),
    h('div', { style: { margin: '8px 0' } }, h('b', {}, ai.ROLES.main.name), h('div', { class: 'hint', style: { margin: '2px 0 0' } }, ai.ROLES.main.what)),
    pick('side'), pick('light'));
}

// ---------- 💾 내 기기 백업 파일 (backup.js) ----------
let bkUI = null;
const getBk = () => (bkUI ||= bk.createUI({
  h, sheet, toast, db, settings: () => state.settings, saveSettings, addVersion, cloudPushSoon: (id) => cloudPushSoon(id),
  playSave: (p) => playSave(p), playList: (id) => playList(id),
  beforeBot: async (id) => { if (state.bot && state.bot.id === id) await saveNow(); },
  afterBot: async (id) => {
    if (state.bot && state.bot.id === id) { const f = await db.getBot(id); if (f) { f.lore.forEach((l) => { l.ext ||= {}; }); state.bot = f; tabNote(f); cloudStamp.set(id, f.updated || 0); renderBot(); } }
    else if (!state.bot) home();
  },
}));

// ---------- ☁️ 클라우드 저장: 폰·PC·Claude가 같은 봇을 봐요 ----------
let cloudTimer, cloudBusy = false;
const cloudPending = new Set();
function cloudPushSoon(id) {
  if (!cloud.configured(state.settings)) return;
  cloudPending.add(id);
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(cloudFlush, 2500);
}
async function cloudFlush() {
  if (cloudBusy) { clearTimeout(cloudTimer); cloudTimer = setTimeout(cloudFlush, 1500); return; }
  cloudBusy = true;
  let again = false;
  try {
    for (const id of [...cloudPending]) {
      cloudPending.delete(id);
      const b = await db.getBot(id);
      if (!b) continue;
      const res = await cloud.push(state.settings, db, b);
      if (res.stale) again = true; // 클라우드가 더 새것 → 올리지 않고 받아요
      if (res.merged) {
        // 열어 둔 사이 Claude·다른 기기가 고친 내용과 합쳤어요. 화면의 봇도 합친 것으로 바꿔요 (안 바꾸면 다음 저장 때 옛 모습으로 되돌아가요)
        if (state.bot && state.bot.id === id) {
          if ((state.bot.updated || 0) > (b.updated || 0)) { await db.putBot(state.bot); cloudPending.add(id); again = true; } // 합치는 사이 또 고쳤으면 한 번 더 합쳐요
          else { const fresh = await db.getBot(id); if (fresh) { fresh.lore.forEach((l) => { l.ext ||= {}; }); state.bot = fresh; tabNote(fresh); cloudStamp.set(fresh.id, fresh.updated || 0); if (!document.querySelector('.playpage')) renderBot(); } }
        }
        toast('☁️ 다른 곳에서 고친 내용과 합쳤어요', 4000);
      }
    }
    cloudMark('ok');
  } catch (e) { cloudMark('bad', e.message); }
  cloudBusy = false;
  if (again) { if (cloudPending.size) { clearTimeout(cloudTimer); cloudTimer = setTimeout(cloudFlush, 300); } else cloudSync(); }
}
// 🗑 지우기 대기줄: 봇·이야기를 지울 때 클라우드에 못 알리면(인터넷 끊김·동기화 일시정지) 다음에 맞출 때 지운 것이 도로 내려와 되살아났어요.
// 지운 것을 이 기기에 적어 두고(kv 'cloudDel'), 클라우드에 알릴 때까지 다시 시도해요. 그동안은 그 봇·이야기를 받아 오지 않아요.
let delChain = Promise.resolve();
const delQueue = async () => (await db.getKv('cloudDel').catch(() => null)) || [];
function cloudDelLater(t, id) {
  delChain = delChain.then(async () => { const q = await delQueue(); if (!q.some((x) => x.t === t && x.id === id)) { q.push({ t, id, at: Date.now() }); await db.setKv('cloudDel', q); } }).catch(() => {});
  return cloudDelFlush();
}
function cloudDelFlush() {
  delChain = delChain.then(async () => {
    let q = await delQueue();
    if (!q.length || !cloud.configured(state.settings)) return q;
    const left = [];
    for (const x of q) {
      if (x.t === 'bot' ? await db.getBot(x.id).catch(() => null) : await db.getKv('play:' + x.id).catch(() => null)) continue; // 그 사이 다시 생겼으면(백업 파일로 되살림 등) 지우지 않아요
      try { if (x.t === 'bot') await cloud.remove(state.settings, x.id); else await cloud.playDelete(state.settings, x.id); }
      catch (e) { if (Date.now() - (x.at || 0) < 30 * 86400000) left.push(x); cloudMark('bad', e.message); }
    }
    await db.setKv('cloudDel', left);
    return left;
  }).catch(() => []);
  return delChain;
}
// 🛟 클라우드 자동 백업 상태 (매일 새벽 3시에 서버가 찍어요. Claude에게 말하면 복원해 줘요)
const BACKUP_STALE_MS = 2 * 86400000;
function backupAgo(ms) { const d = Date.now() - ms; return d < 3600000 ? '방금' : d < 86400000 ? Math.floor(d / 3600000) + '시간 전' : Math.floor(d / 86400000) + '일 전'; }
function backupLine() {
  const p = h('p', { class: 'hint' }, '🛟 백업 확인 중…');
  cloud.backupStatus(state.settings).then((r) => {
    if (!r || !r.last) { p.textContent = '⚠️ 아직 자동 백업이 없어요. Claude에게 알려 주세요.'; p.style.color = 'var(--bad, #c0392b)'; return; }
    const stale = Date.now() - r.last > BACKUP_STALE_MS;
    p.textContent = `🛟 마지막 자동 백업: ${new Date(r.last).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })} (${backupAgo(r.last)}) · ${r.count}일치 보관${stale ? ' — ⚠️ 이틀 넘게 백업이 안 찍혔어요. Claude에게 알려 주세요' : ''}`;
    if (stale) { p.style.color = 'var(--bad, #c0392b)'; p.style.fontWeight = '700'; }
  }).catch(() => { p.textContent = '🛟 백업 상태를 못 불러왔어요 (인터넷 확인)'; });
  return p;
}
// 📱 폰 서버 상태 (우편함·거울·백업 zip·PC 주소)
function phoneLine() {
  const p = h('div', { class: 'hint' }, '📱 폰 서버 상태 확인 중…');
  cloud.phoneStatus(state.settings).then((r) => {
    const ago = (t) => (t ? backupAgo(t) : '없음');
    const bk = r.backup || {};
    const lines = [
      `📬 우편함: ${!r.mailbox ? '설정 안 됨 (gongbang-setup 에서 연결 링크 넣기)' : r.mail && r.mail.ok === false ? '⚠️ ' + r.mail.msg : '마지막 확인 ' + ago(r.mail && r.mail.at)}`,
      `🪞 Claude용 봇 글 거울: ${r.mirror && r.mirror.ok === false ? '⚠️ ' + r.mirror.msg : '마지막 ' + ago(r.mirror && r.mirror.at)}`,
      `💾 폰 다운로드 폴더 백업 zip: ${bk.zipAt ? ago(bk.zipAt) : bk.zipError ? '⚠️ ' + bk.zipError : '아직 없음'}${bk.driveAt ? ' · ☁️ 구글 드라이브 ' + ago(bk.driveAt) : bk.driveError ? ' · ⚠️ 드라이브: ' + bk.driveError : ''}`,
      r.tunnel ? `🌐 PC용 주소 켜짐` : '🌐 PC용 주소 꺼짐',
    ];
    const kids = lines.map((t) => h('div', {}, t));
    if ((r.applied || []).length) kids.push(h('div', {}, '최근 받은 Claude 편지: ' + r.applied.map((a) => a.msg).join(' · ')));
    if (r.pc && navigator.clipboard) kids.push(h('button', { class: 'btn', style: { marginTop: '6px' }, onclick: () => navigator.clipboard.writeText(r.pc).then(() => toast('PC용 링크를 복사했어요. PC 브라우저 주소창에 붙여 넣으세요', 6000)) }, '🖥 PC용 링크 복사'));
    p.replaceChildren(...kids);
  }).catch(() => { p.textContent = '📱 폰 서버 상태를 못 불러왔어요'; });
  return p;
}
// 🤖 "Claude 고치는 중" 띠: 봇을 열 때 한 번 확인해요 (막지는 않아요. 다 받으면 저절로 사라져요)
async function lockNotice(botId) {
  if (!cloud.isPhone(state.settings)) return;
  const l = (await cloud.locks(state.settings)).find((x) => x.bot_id === botId);
  if (!l || !(state.bot && state.bot.id === botId)) return;
  toast(`🤖 Claude가 이 봇을 고치는 중이에요${l.note ? ' (' + l.note + ')' : ''}${l.waiting ? ` · 받을 편지 ${l.waiting}통` : ''}. 같은 곳을 동시에 고치면 희준 쪽이 남고, Claude 것은 폰에 따로 보관돼요`, 8000);
}
// ---- 🛟 백업에서 되살리기 ----
function backupName(sn) {
  const d = new Date(sn.at), t = `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}시 ${String(d.getMinutes()).padStart(2, '0')}분`;
  if (/^d-/.test(sn.label)) return { icon: '📅', title: `${t} 자동 백업`, sub: '매일 새벽 3시에 찍혀요' };
  if (/^pre-restore-/.test(sn.label)) return { icon: '↩️', title: `${t} · 되살리기 직전 모습`, sub: '되살리기를 하기 바로 전에 자동으로 저장된 거예요' };
  return { icon: '🏷', title: `${sn.label.replace(/^before-/, '').replace(/-/g, ' ')} (${t})`, sub: '이름 붙여 저장해 둔 백업이에요' };
}
async function backupRestoreSheet() {
  const s = state.settings;
  const body = h('div', {}, h('p', { class: 'hint' }, '백업 목록을 불러오는 중…'));
  const close = sheet('🛟 백업에서 되살리기', h('p', { class: 'hint' }, '실수로 지웠거나 망가졌을 때, 예전 모습으로 되돌려요. 되살리기 직전 모습도 자동으로 따로 저장돼서, 마음에 안 들면 그걸로 다시 되돌릴 수 있어요.'), body);
  let data;
  try { data = await cloud.backupList(s); } catch (e) { body.replaceChildren(h('p', { class: 'hint', style: { color: 'var(--bad, #c0392b)' } }, e.message)); return; }
  const nowBy = new Map((data.now || []).map((b) => [b.id, b]));
  const snaps = (data.snaps || []).filter((x) => (x.bots || []).length);
  if (!snaps.length) { body.replaceChildren(h('p', { class: 'hint' }, '되살릴 백업이 아직 없어요.')); return; }
  body.replaceChildren(...snaps.map((sn) => {
    const nm = backupName(sn);
    return h('div', { class: 'card' },
      h('b', {}, `${nm.icon} ${nm.title}`),
      h('p', { class: 'hint' }, nm.sub),
      ...sn.bots.map((b) => {
        const cur = nowBy.get(b.id);
        const cmp = (a, c) => (c == null ? `${a}` : a === c ? `${a} (지금과 같아요)` : `${a} (지금 ${c})`);
        return h('div', { style: { marginTop: '8px' } },
          h('b', {}, '📖 ' + (b.name || '이름 없는 봇')),
          h('p', { class: 'hint', style: { margin: '2px 0' } }, `그때: 로어북 ${cmp(b.lore, cur && cur.lore)} · 그림 ${cmp(b.images, cur && cur.images)} · 플레이 이야기 ${cmp(b.plays, cur && cur.plays)}개`),
          !cur && h('p', { class: 'hint', style: { margin: '2px 0', color: 'var(--bad, #c0392b)' } }, '지금은 클라우드에 없는 봇이에요 (지워졌어요). 되살리면 다시 생겨요.'),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('button', { class: 'btn', onclick: () => doBackupRestore(close, sn, b, 'bot') }, '이 봇 되살리기 (글+그림)'),
            b.plays > 0 && h('button', { class: 'btn', onclick: () => doBackupRestore(close, sn, b, 'plays') }, `플레이 이야기 ${b.plays}개 되살리기`)));
      }));
  }));
}
async function doBackupRestore(close, sn, b, what) {
  const nm = backupName(sn);
  const isBot = what === 'bot';
  const msg = [
    `⚠️ "${b.name || '봇'}"의 ${isBot ? '글(로어북·설정)과 그림' : `플레이 이야기 ${b.plays}개`}을(를)`,
    `「${nm.title}」 때의 모습으로 되돌려요.`,
    '',
    isBot ? '• 그 뒤에 이 봇에 한 수정(새로 만든 인물·그림 등)은 사라져요.' : '• 이야기 ' + b.plays + '개가 그때 모습으로 덮여요. 그 뒤에 이어 쓴 부분은 사라져요. (이 백업에 없던 이야기는 그대로예요)',
    '• 바로 직전 모습은 자동으로 저장돼서, 마음에 안 들면 다시 되돌릴 수 있어요.',
    '• 폰·PC 모두 이 모습으로 바뀌어요.',
    '',
    '정말 되살릴까요?'].join('\n');
  if (!confirm(msg)) return;
  close();
  toast('🛟 되살리는 중… (이미지가 많으면 조금 걸려요)', 20000);
  try {
    // 되살리기 전에 이 기기의 최신 상태를 클라우드에 올려 두면, 직전 저장본에도 담겨요
    if (cloudBusy) { for (let i = 0; i < 40 && cloudBusy; i++) await new Promise((r) => setTimeout(r, 500)); }
    if (playPending.size) { clearTimeout(playPushTimer); await playFlush(); }
    await cloudSync(true);
    await cloud.backupRestore(state.settings, sn.label, b.id, what);
    if (isBot) {
      for (let i = 0; i < 40 && cloudBusy; i++) await new Promise((r) => setTimeout(r, 500));
      await cloudSync(true);
      const fresh = await db.getBot(b.id);
      if (fresh && state.bot && state.bot.id === b.id) { fresh.lore.forEach((l) => { l.ext ||= {}; }); state.bot = fresh; tabNote(fresh); cloudStamp.set(fresh.id, fresh.updated || 0); renderBot(); }
      else if (!state.bot) home();
    } else {
      // 열려 있던 이야기 화면을 닫고, 목록을 클라우드 모습으로 다시 맞춰요
      await playCloudMerge(b.id);
      if (state.bot && state.bot.id === b.id) renderBot(); else home();
    }
    toast(`🛟 "${b.name || '봇'}" ${isBot ? '글과 그림을' : '플레이 이야기를'} ${nm.title} 모습으로 되살렸어요`, 9000);
  } catch (e) { toast('되살리기에 실패했어요: ' + e.message + ' (아무것도 안 바뀌었을 수 있어요. Claude에게 알려 주세요)', 12000); }
}
// 앱을 열 때 하루 한 번, 백업이 이틀 넘게 멈췄으면 눈에 띄게 알려요
async function backupWatch() {
  try {
    if (!cloud.configured(state.settings)) return;
    const last = Number(localStorage.getItem('bm_backup_warned') || 0);
    if (Date.now() - last < 86400000) return;
    const r = await cloud.backupStatus(state.settings);
    if (!r || !r.last || Date.now() - r.last > BACKUP_STALE_MS) {
      localStorage.setItem('bm_backup_warned', String(Date.now()));
      toast('⚠️ 클라우드 자동 백업이 이틀 넘게 안 찍혔어요. Claude에게 "백업 확인해줘"라고 말해 주세요', 15000);
    }
  } catch {}
}
let cloudState = { st: '', msg: '', at: 0 };
function cloudMark(st, msg = '') { cloudState = { st, msg, at: Date.now() }; }
async function cloudSync(quiet = true) {
  if (!cloud.configured(state.settings) || cloudBusy) return;
  if (document.querySelector('.playpage')) return; // 플레이 중에는 봇을 받아 바꾸지 않아요 (뒤 화면을 다시 그리며 메모리를 쓰지 않게). 나오면 다시 맞춰요
  cloudBusy = true;
  try {
    await saveNow();
    const left = await cloudDelFlush(); // 지운 것부터 클라우드에 알려요 (못 알린 봇은 이번엔 받지 않아요)
    const r = await cloud.sync(state.settings, db, { onBefore: (l) => addVersion(l, '☁️ 받기 전').catch(() => {}), skip: new Set((left || []).filter((x) => x.t === 'bot').map((x) => x.id)) });
    if (r.error) { cloudMark('bad', r.error); if (!quiet) toast('☁️ 일부 봇을 못 맞췄어요 — ' + r.error, 7000); } else if (!(left || []).length) cloudMark('ok');
    // Claude가 관계·티어·도감·세력 등을 고쳤으면, 로어북의 [·자동] 칸도 앱이 다시 맞춰요
    for (const x of r.pulled.filter((y) => y.by === 'claude' && !y.deleted)) {
      const bb = await db.getBot(x.id);
      if (!bb) continue;
      bb.lore.forEach((l) => { l.ext ||= {}; });
      const before = JSON.stringify(bb.lore);
      for (const f of [syncStoryRules, syncRelLore, syncTierLore, syncItemLore, syncFactionLore, syncEventLore, syncPlaceLore]) { try { f(bb); } catch (e) { console.warn('auto sync', e); } }
      if (JSON.stringify(bb.lore) !== before) { bb.updated = Date.now(); await db.putBot(bb); cloudPushSoon(bb.id); }
    }
    const mine = state.bot && r.pulled.find((x) => x.id === state.bot.id);
    if (mine && !mine.deleted) {
      const fresh = await db.getBot(state.bot.id);
      if (fresh) { fresh.lore.forEach((l) => { l.ext ||= {}; }); state.bot = fresh; tabNote(fresh); cloudStamp.set(fresh.id, fresh.updated || 0); renderBot(); }
    }
    if (mine && mine.deleted) { state.bot = null; home(); }
    else if (!state.bot && r.pulled.length) home();
    if (r.pulled.length) toast(`☁️ ${r.pulled.map((x) => `"${x.name || '봇'}"`).join(', ')} ${r.pulled.every((x) => x.heal) ? '빠진 그림을 다시' : r.pulled.every((x) => x.merged) ? '다른 곳에서 고친 내용과 합쳐서' : r.pulled.some((x) => x.by === 'claude') ? 'Claude가 고친 내용을' : '새 내용을'} 받았어요`, 5000);
    else if (!quiet) toast(`☁️ 맞췄어요${r.pushed ? ` (올린 봇 ${r.pushed}개)` : ''}`);
  } catch (e) { cloudMark('bad', e.message); if (!quiet) toast(e.message, 6000); }
  cloudBusy = false;
}
async function loadSettings() { state.settings = (await db.getKv('settings')) || { provider: 'sub', region: 'global', model: '' }; state.settings.imageEngine = 'nai'; } // 처음 쓰는 기기는 '내 Claude 구독'이 기본이에요
async function saveSettings() { await db.setKv('settings', state.settings); }
// 🔑 NAI 토큰 기기 간 공유: 폰 서버(secrets/)에만 저장. 새 값이 이기고, 이 기기가 비었으면 폰 것을 받아요
let naiPushT = null;
function naiTokenPushSoon() {
  if (!cloud.isPhone(state.settings)) return;
  clearTimeout(naiPushT);
  naiPushT = setTimeout(() => naiTokenSync().catch(() => {}), 1200);
}
async function naiTokenSync() {
  const s = state.settings;
  if (!cloud.isPhone(s) || s.cloudPause) return;
  const r = await cloud.secretGet(s, 'naiToken');
  const rt = r && r.data && typeof r.data.token === 'string' ? r.data.token : '';
  const ra = r ? r.updated || 0 : 0;
  const lt = String(s.naiToken || '').trim(), la = s.naiTokenAt || 0;
  if (rt && (!lt || ra > la) && rt !== lt) { s.naiToken = rt; s.naiTokenAt = ra; await saveSettings(); return; }
  if (lt && (!r || la > ra) && lt !== rt) await cloud.secretPut(s, 'naiToken', la || Date.now(), { token: lt });
}

// ---------- 홈 ----------
let homeFilter = '';
// ---------- 장르 시작 틀: 고르면 AI 초안에 장르 규칙을 더하고, 티어·도감·상태판 칸을 장르에 맞게 ----------
const GENRES = [
  { key: 'hunter', label: '⚔️ 헌터물', hint: `장르: 현대 헌터물. 게이트(던전)가 열리는 세계, 각성한 사람이 헌터가 돼요.
로어북에 꼭 넣어: 헌터 등급 기준(E~S, 그 위 SS·EX는 아주 드묾), 게이트 등급·종류와 브레이크(던전 범람), 헌터 협회, 주요 길드 2~3곳, 각성 규칙(각성 시기·능력 종류), 상태창(시스템 창) 표시 규칙, 마석·아이템 거래.
인물마다 헌터 등급과 대표 스킬을 정해.`,
    setup(b) {
      Object.assign(tiersOf(b), { title: '헌터 등급', rows: ['EX', 'SS', 'S', 'A', 'B', 'C', 'D', 'E'].map((name, i) => ({ name, color: ['#ff5f8f', ...TIER_COLORS][i % 7] })) });
      worldOf(b).status.fields = ['등급', '레벨', 'HP', 'MP', '상태이상', '위치'];
      worldOf(b).toLore.factions = true;
    } },
  { key: 'fantasy', label: '🏰 판타지', hint: '장르: 검과 마법의 판타지. 로어북에 나라·세력, 마법 체계, 종족, 주요 장소, 화폐를 넣어.', setup(b) { worldOf(b).status.fields = ['부상', '위치', '소지품', '감정']; worldOf(b).toLore.factions = true; } },
  { key: 'murim', label: '🗡 무협', hint: '장르: 무협. 로어북에 문파·세가(정파·사파·마교), 무공 경지(삼류~화경·현경), 강호 규칙, 주요 장소를 넣어. 인물마다 경지와 대표 무공을 정해.',
    setup(b) { Object.assign(tiersOf(b), { title: '무공 경지', rows: ['현경', '화경', '초절정', '절정', '일류', '이류', '삼류'].map((name, i) => ({ name, color: TIER_COLORS[i % 6] })) }); worldOf(b).status.fields = ['경지', '내상', '위치', '감정']; worldOf(b).toLore.factions = true; } },
  { key: 'school', label: '🏫 학원', hint: '장르: 학원물. 로어북에 학교·반·동아리, 선생님, 학교 행사, 자주 가는 장소를 넣어.', setup(b) { worldOf(b).status.fields = ['호감도', '기분', '위치']; } },
  { key: 'romance', label: '💕 연애', hint: '장르: 연애 시뮬. 로어북에 주요 인물들의 취향·비밀·연애 조건, 데이트 장소를 넣어. 인물마다 처음 호감도를 정해.', setup(b) { worldOf(b).status.fields = ['호감도', '기분', '관계']; } },
];
let homeGenre = '';
// ----- ❓ 처음 쓰는 사람용 가이드: 첫 실행에 한 번 뜨고, 홈 ❓ · 봇 ⋯ · 플레이 ☰ 에서 다시 열어요 -----
// 홈 "시작 3걸음": AI 연결 → 봇 만들기 → 플레이. 다 되면 사라져요
function startSteps(nBots) {
  const aiOk = !!(state.settings.sa || state.settings.provider === 'sub');
  if (aiOk && nBots) return '';
  const row = (ok, text, btn) => h('div', { class: 'ss-row' + (ok ? ' ok' : '') }, h('span', {}, ok ? '✔' : '○'), h('span', { class: 'grow' }, text), btn || '');
  return h('div', { class: 'start-steps' }, h('b', {}, '🚀 시작 3걸음'),
    row(aiOk, 'AI 연결 (내 Claude 구독 또는 Vertex)', aiOk ? '' : h('button', { class: 'btn small', onclick: () => settingsSheet() }, '⚙ 연결하러 가기')),
    row(!!nBots, '봇 만들기 (위 칸에 적고 ✨ AI로 만들기)'),
    row(false, '봇을 열고 ▶ 플레이 눌러 이야기 시작'));
}

function guideSheet() {
  const row = (ic, t, d) => h('div', { class: 'gd-row' }, h('span', { class: 'gd-ic' }, ic), h('div', {}, h('b', {}, t), h('small', {}, d)));
  const close = sheet('❓ 처음이세요? 한눈에 보기',
    h('div', { class: 'guide' },
      h('div', { class: 'gd-h' }, '🚀 처음 해볼 3단계'),
      h('ol', { class: 'gd-steps' },
        h('li', {}, h('b', {}, '봇 만들기'), ' 홈 위쪽 칸에 어떤 봇인지 한두 줄 적고 ✨ AI로 만들기를 눌러요. (먼저 ⚙︎ 설정에서 AI 연결이 필요해요)'),
        h('li', {}, h('b', {}, '카드 다듬기'), ' 만들어진 봇을 열면 🗂 카드에 인물·장소가 보여요. 눌러서 고치고, 💬 시험으로 대화해 봐요.'),
        h('li', {}, h('b', {}, '▶ 플레이'), ' 봇 위쪽 ▶ 플레이를 누르면 이야기가 시작돼요. 기억과 삽화는 알아서 쌓여요.')),
      h('div', { class: 'gd-h' }, '🧭 화면마다 뭐예요?'),
      row('🏠', '홈', '내 봇 목록, 새 봇 만들기, ▶ 채팅 시작(이어서 플레이)'),
      row('🗂', '카드', '봇의 인물·몬스터·장소·세력·기타를 칩으로 나눠 봐요. 위키처럼 눌러서 읽고 고쳐요'),
      row('▶', '플레이', 'Claude와 긴 이야기를 해요. 오래된 일도 기억하고, 글 사이에 삽화가 나와요. ☰ 더보기에 연표·인물 근황·기억 점검 등이 있어요'),
      row('🎨', '삽화·그림', '공방(런팟)을 켜 두면 인물 그림과 장면 삽화를 그려요. 설정에서 ⚡ 켜기·끄기'),
      row('🏆', '티어', '인물·몬스터 강함 순위표. 기준을 바꿔 가며 볼 수 있어요'),
      row('🗺', '지도', '실제 세계지도에서 누가 어디 있는지 봐요'),
      row('📦', '도감', '아이템·장비·스킬 모음. 플레이 중 나온 것도 쌓여요'),
      row('⚙︎', '설정', 'AI 연결(내 구독), 클라우드 저장, 공방 주소, 화면 밝기'),
      h('p', { class: 'hint' }, '이 안내는 홈의 ❓, 봇 화면의 ⋯, 플레이의 ☰ 더보기에서 언제든 다시 열 수 있어요.'),
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '6px' }, onclick: () => close() }, '알겠어요, 시작할게요')));
  db.setKv('guideSeen', 1).catch(() => {});
}

const closeHiddenPlay = () => document.querySelectorAll('.playpage').forEach((x) => { if (x.style.display === 'none') { if (x.__close) x.__close(); else x.remove(); } });
async function home() {
  closeHiddenPlay();
  await saveNow();
  state.bot = null;
  state.nav++;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const bots = (await db.listBots()).filter((b) => !pendingDel.has(b.id)).sort((a, b) => b.updated - a.updated);
  const prompt = h('textarea', { class: 'hero-in', rows: 3, placeholder: '어떤 봇을 만들까요?\n예) 조선 궁궐 배경, 무뚝뚝하지만 다정한 호위무사. 궁궐 인물들 로어북도.' });
  const go = h('button', { class: 'btn primary' }, '✨ AI로 만들기');
  const full = h('input', { type: 'checkbox', checked: state.settings.draftFull !== false, onchange: (e) => { state.settings.draftFull = e.target.checked; saveSettings(); } });
  const drawToo = h('input', { type: 'checkbox', checked: !!state.settings.podUrl && !!state.settings.draftDraw, onchange: (e) => { state.settings.draftDraw = e.target.checked; saveSettings(); } });
  go.onclick = () => aiCreate(prompt.value, go, { full: full.checked, draw: full.checked && drawToo.checked, genre: GENRES.find((g) => g.key === homeGenre) });
  const genreRow = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px', margin: '0 0 6px' } });
  const drawGenres = () => genreRow.replaceChildren(h('span', { class: 'hint' }, '장르:'), ...GENRES.map((g) => h('button', { class: 'btn small' + (homeGenre === g.key ? ' on' : ''), onclick: () => { homeGenre = homeGenre === g.key ? '' : g.key; drawGenres(); } }, g.label)));
  drawGenres();
  const list = h('div', { class: 'list' });
  const draw = () => {
    const q = homeFilter.trim().toLowerCase();
    const hit = (b) => !q || (b.name || '').toLowerCase().includes(q) || (b.story && (b.story.title || '').toLowerCase().includes(q));
    // 📖 이야기 봇은 원본 봇 밑에 들여써서 묶어요 (원본이 없으면 따로)
    const ids = new Set(bots.filter((b) => !b.story).map((b) => b.id));
    const kids = new Map(); const loose = [];
    for (const b of bots) if (b.story) { if (ids.has(b.story.of)) { (kids.get(b.story.of) || kids.set(b.story.of, []).get(b.story.of)).push(b); } else loose.push(b); }
    const rows = [];
    for (const b of bots.filter((x) => !x.story).concat(loose)) { const ks = (kids.get(b.id) || []).filter(hit); if (hit(b) || ks.length) { rows.push([b, false]); ks.forEach((k) => rows.push([k, true])); } }
    const shown = rows;
    list.replaceChildren(...(shown.length ? shown.map(([b, kid]) => {
      const icon = b.images.find((i) => i.kind === 'icon');
      const meta = new Date(b.updated).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
      return h('div', { class: 'botcard' + (kid ? ' storycard' : ''), onclick: () => openBot(b.id) },
        icon ? sImg(icon, {}, 160) : h('div', { class: 'ph' }, ch1(b.name)),
        h('div', { class: 'grow' },
          h('div', { class: 't' }, b.story ? '📖 ' + b.story.title : (b.name || '(이름 없음)'), b.story ? h('span', { class: 'story-pill' }, '이야기 봇') : ''),
          h('div', { class: 's' }, b.story ? `원본: ${b.name || '(이름 없음)'} · ${meta}` : `로어북 ${b.lore.filter((l) => !groupIdOf(l)).length} · 그림 ${b.images.length} · ${(kids.get(b.id) || []).length ? `📖 이야기 ${(kids.get(b.id) || []).length} · ` : ''}${meta}`)),
        b.story ? h('button', { class: 'btn small ghost', title: '이 이야기 메뉴', 'aria-label': '이야기 메뉴', style: { fontSize: '20px', padding: '6px 12px' }, onclick: (e) => { e.stopPropagation(); storyRowMenu(b); } }, '⋯') : '');
    }) : [h('div', { class: 'empty' }, bots.length ? '찾는 봇이 없어요.' : '아직 봇이 없어요. 위에 적어서 AI로 만들거나 파일을 가져오세요.')]));
  };
  draw();
  $app.replaceChildren(
    h('header', { class: 'top' }, h('div', { class: 'brand grow' }, h('span', { class: 'dot' }), '공방 봇 만들기'), h('button', { class: 'btn ghost', onclick: guideSheet, 'aria-label': '가이드', title: '처음 쓰는 사람용 가이드' }, '❓'), h('button', { class: 'btn ghost', onclick: settingsSheet, 'aria-label': '설정' }, '⚙︎')),
    h('main', { class: 'home' },
      h('button', { class: 'btn primary', style: { width: '100%', padding: '14px', fontSize: '17px', margin: '0 0 12px' }, onclick: () => { if (!bots.length) { toast('먼저 봇이 필요해요. 아래에 어떤 봇인지 적어서 만들어 보세요'); prompt.scrollIntoView({ behavior: 'smooth', block: 'center' }); prompt.focus(); return; } chatStartSheet(bots); } }, '▶ 채팅 시작'),
      getBk().banner(),
      h('section', { class: 'hero' },
        h('div', { class: 'hero-t' }, '봇 만들기'),
        genreRow,
        prompt,
        h('div', { class: 'row', style: { gap: '12px', margin: '2px 0 8px' } },
          h('label', { class: 'chk' }, full, ' 통째로 (인물·관계·외형까지)'),
          h('label', { class: 'chk' }, drawToo, ' 그림까지 (런팟 켰을 때)')),
        h('div', { class: 'row' }, go, h('div', { class: 'grow' }),
          h('button', { class: 'btn', onclick: async () => { const b = newBot(); await db.putBot(b); openBot(b.id); } }, '빈 봇'),
          h('button', { class: 'btn', onclick: doImport }, '파일 가져오기'),
          h('button', { class: 'btn', onclick: startFromTemplate }, '📋 템플릿')),
        startSteps(bots.length),
      ),
      h('div', { class: 'row sec-h' }, h('b', { class: 'grow' }, '내 작품'), h('input', { type: 'search', class: 'mini', placeholder: '찾기', value: homeFilter, oninput: (e) => { homeFilter = e.target.value; draw(); } })),
      list,
      h('p', { class: 'hint', style: 'margin-top:24px' }, cloud.configured(state.settings) ? '봇은 이 브라우저와 ☁️ 클라우드에 자동 저장돼요. 다른 기기에서도 같은 클라우드 링크로 한 번 열면 이어서 할 수 있어요.' : '봇은 이 브라우저에 자동 저장돼요. 다른 기기에서 이어 하려면 ⚙︎ 설정 → ☁️ 클라우드 저장을 켜거나, 작업판의 💾 저장으로 파일을 보내 그 기기에서 "파일 가져오기"로 여세요.'),
    ),
  );
}

async function doImport() {
  const files = await pickFile('.charx,.png,.json,.jpg,.jpeg,.webp,application/json,image/png', true);
  let last = null;
  for (const f of files) {
    try {
      const bot = await importFile(f);
      const old = await db.getBot(bot.id);
      if (old) {
        const newer = (bot.updated || 0) >= (old.updated || 0);
        const ok = confirm(`"${old.name || '이 봇'}"이(가) 이미 있어요.\n${newer ? '가져온 파일이 더 최근이에요.' : '⚠ 지금 있는 게 더 최근이에요.'}\n\n확인: 가져온 파일로 바꾸기\n취소: 따로 새 봇으로 추가`);
        if (!ok) { bot.id = crypto.randomUUID(); bot.name = (bot.name || '봇') + ' (가져옴)'; }
        else await addVersion(old, '가져오기 전').catch((e) => console.warn(e));
      }
      await db.putBot(bot);
      last = bot;
      toast(`${bot.name || f.name} 가져왔어요`);
    } catch (e) {
      toast(`${f.name}: ${e.message}`, 5000);
    }
  }
  if (last && files.length === 1) openBot(last.id);
  else home();
}

// ---------- 작업판 ----------
async function openBot(id) {
  if (!(state.bot && state.bot.id === id)) closeHiddenPlay();
  state.nav++;
  const bot = await db.getBot(id);
  if (!bot) return home();
  bot.lore.forEach((l) => { l.ext ||= {}; });
  state.bot = bot;
  tabNote(bot);
  masteryUses = null;
  try { if (syncLoreSkills(bot)) touch(); } catch {}
  cloudStamp.set(bot.id, bot.updated || 0); // 열기만 한 봇은 다시 올리지 않아요 (고치면 updated 가 바뀌어 올라가요)
  state.probe = '';
  state.undo = null;
  if (location.hash !== '#bot/' + id) location.hash = 'bot/' + id;
  renderBot();
  lockNotice(id).catch(() => {});
}

function renderBot() {
  const b = state.bot;
  if (state.view === 'board' || state.view === 'world') state.view = 'card'; // 💡 보드·🌍 세계 화면은 뺐어요 (세력·연표·장소·상태는 🗂 카드 안으로)
  const body = h('div', { class: 'board' });
  const story_strip = h('button', { class: 'orig-strip', hidden: true, onclick: () => origCheckNow(b) });
  const drawBody = () => body.replaceChildren(state.view === 'map' ? worldMapTab() : state.view === 'tier' ? tierView() : state.view === 'items' ? itemsView() : cardView());
  const probe = h('input', { type: 'search', class: 'probe', placeholder: '🧪 시험 문장: 아무 말이나 적어 보세요', value: state.probe, oninput: (e) => { state.probe = e.target.value; drawBody(); } });
  const probeHelp = h('button', { class: 'btn ghost small probe-i', 'aria-label': '시험 문장이 뭐예요?', onclick: () => sheet('🧪 시험 문장이 뭐예요?', h('p', {}, '여기에 대화 문장을 적으면, 그 말에 반응해서 AI에게 같이 보여질 설정(로어북)에 불이 들어와요.'), h('p', { class: 'hint' }, '예) "한도윤이 문을 열었다"를 적으면 한도윤 카드가 켜져요. 봇이 설정을 제대로 불러오는지 확인하는 칸이라 안 써도 괜찮아요.')) }, 'ⓘ');
  const seg = h('div', { class: 'seg' }, (b.story ? [['chat', '💬 채팅']] : []).concat([['card', '🗂 카드'], ['map', '🗺 지도'], ['tier', '🏆 티어'], ['items', '📦 도감']]).map(([k, t]) => h('button', { class: state.view === k ? 'on' : '', onclick: () => { if (k === 'chat') return showPlay(); state.view = k; renderBot(); } }, t)));
  drawBody();
  $app.replaceChildren(
    h('header', { class: 'top' },
      h('button', { class: 'btn ghost', onclick: () => home(), 'aria-label': '홈' }, '‹ 홈'),
      b.story
        ? h('div', { class: 'bname grow', title: '눌러서 이야기 이름 바꾸기', onclick: () => { const t = prompt('이야기 이름', b.story.title); if (t && t.trim()) { b.story.title = t.trim(); touch(); renderBot(); } } }, '📖 ', b.story.title, h('small', { class: 'story-of' }, '원본: ' + (b.name || '(이름 없음)')))
        : h('div', { class: 'bname grow', onclick: () => fieldSheet('name') }, b.name || '(이름 없음)'),
      h('button', { class: 'btn ghost save', onclick: saveOut, 'aria-label': '저장', title: '저장하기 (파일로 내보내기)' }, '💾', h('span', { class: 'lbl' }, ' 저장')),
      h('button', { class: 'btn ghost', onclick: () => testChat(), 'aria-label': '시험 대화', title: '시험 대화 (AI와 대화해 보기)' }, '💬', h('span', { class: 'lbl' }, ' 시험')),
      h('button', { class: 'btn ghost play', onclick: () => (b.story ? showPlay() : playHome()) }, b.story ? '▶ 이어하기' : '▶ 플레이'),
      h('button', { class: 'btn ghost', onclick: moreMenu, 'aria-label': '더 보기', title: '더 보기' }, '⋯'),
    ),
    h('div', { class: 'subbar' }, seg, !['map', 'tier', 'items'].includes(state.view) && probe, !['map', 'tier', 'items'].includes(state.view) && probeHelp, story_strip),
    body,
  );
  if (b.story) origChangeCount(b).then((n) => { if (state.bot === b && n > 0) { story_strip.hidden = false; story_strip.replaceChildren(h('b', {}, `🔄 원본에서 바뀐 것 ${n}개`), h('small', {}, '확인하기 ›')); } });
}
function redraw() { if (pwRedraw) return pwRedraw(); if (state.bot && document.querySelector('.board')) renderBot(); }

// ----- 카드 보기 -----
const cardMem = {};
const cardUiOf = (b) => { if (cardMem[b.id]) return cardMem[b.id]; let v = {}; try { v = JSON.parse(localStorage.getItem('gbCardUi:' + b.id) || '{}'); } catch {} return (cardMem[b.id] = { sec: 'all', folder: '*', q: '', ...v, q: '' }); };
const saveCardUi = (b, ui) => localStorage.setItem('gbCardUi:' + b.id, JSON.stringify({ sec: ui.sec, folder: ui.folder }));
// 빈 칸일 때: 무엇이고 뭘 하면 되는지 큰 버튼으로 (그냥 "아직 없어요"만 있으면 막막해요)
const EMPTY_CAT = {
  person: ['👤', '아직 인물이 없어요', '인물은 이야기에 나오는 사람이에요. 이름이나 한 줄만 적어도 AI가 성격·외형·말투를 채워 줘요.', '인물 몇 명 만들어 줘: '],
  monster: ['👾', '아직 몬스터가 없어요', '이야기에 나오는 괴물·적이에요. 생김새와 약점을 AI가 채워 줘요.', '몬스터 몇 종 만들어 줘: '],
  place: ['📍', '아직 장소가 없어요', '이야기가 일어나는 곳이에요. 분위기와 사는 사람까지 AI가 채워 줘요.', '장소 몇 곳 만들어 줘: '],
  faction: ['🏛', '아직 세력이 없어요', '길드·가문·단체 같은 무리예요.', '세력 몇 개 만들어 줘: '],
};
function emptyCat(k, CATS) {
  const e = EMPTY_CAT[k] || ['📄', '아직 없어요', '', '항목 몇 개 만들어 줘: '];
  if (state.viewOnly) return h('div', { class: 'hint' }, '아직 없어요');
  const aiOk = !!(state.settings.sa || state.settings.provider === 'sub');
  const first = k === 'person' && !(state.bot.lore || []).length;
  return h('div', { class: 'empty-big' },
    h('div', { class: 'eb-ic' }, e[0]), h('b', {}, e[1]), h('p', { class: 'hint' }, e[2]),
    h('button', { class: 'btn primary big', onclick: () => aiPrefill(e[3]) }, '✨ AI로 만들기'),
    h('button', { class: 'btn', onclick: () => loreSheet(null) }, '✏️ 직접 하나 추가'),
    first && h('div', { class: 'eb-steps' }, h('b', {}, '시작 3걸음'),
      h('div', { class: aiOk ? 'ok' : '' }, (aiOk ? '✔ ' : '○ ') + 'AI 연결' + (aiOk ? '' : ' — 홈 ⚙︎ 설정에서'), !aiOk && h('button', { class: 'btn small', onclick: () => settingsSheet() }, '연결하러 가기')),
      h('div', {}, '○ 인물 1명 만들기 (위 버튼)'),
      h('div', {}, '○ ▶ 플레이 눌러 이야기 시작')));
}

function cardView() {
  const b = state.bot;
  const sec = (title, onAdd, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-h row' }, h('b', { class: 'grow' }, title), onAdd && h('button', { class: 'btn small', onclick: onAdd }, '+ 추가')), ...kids);
  const fcard = (key, label) => h('div', { class: 'fcard', onclick: () => fieldSheet(key) },
    h('div', { class: 'fl' }, label), h('div', { class: 'fv' + (b[key] ? '' : ' none') }, b[key] ? clip(b[key], 140) : '비어 있어요'));
  const icon = b.images.find((i) => i.kind === 'icon');
  const groups = groupsOf(b);
  const nodes = b.lore.filter((l) => !groupIdOf(l));
  const byGroup = new Map([[null, []], ...groups.map((g) => [g.id, []])]);
  for (const l of nodes) { const p = parentOf(l); (byGroup.has(p) ? byGroup.get(p) : byGroup.get(null)).push(l); }
  const tree = groupTree(b);
  const subOf = (gid) => tree.filter((t) => t.g.parent === gid && t.depth > 0).map((t) => t.g);
  const total = (g) => (byGroup.get(g.id) || []).length + subOf(g.id).reduce((n, c) => n + total(c), 0);
  const folded = new Set(foldSet(b));
  const loreBox = (title, color, arr, g) => {
    const subs = g ? subOf(g.id) : [];
    const shut = !!g && folded.has(g.id);
    return h('div', { class: 'gbox', style: { borderColor: color } },
      h('div', { class: 'gbox-h row' },
        g && h('button', { class: 'fold', title: shut ? '펼치기' : '접기', onclick: (e) => { e.stopPropagation(); toggleFold(b, g.id); redraw(); } }, shut ? '▸' : '▾'),
        h('span', { class: 'gdot', style: { background: color } }),
        h('b', { class: 'grow', onclick: g ? () => { toggleFold(b, g.id); redraw(); } : null }, title),
        g && h('span', { class: 'tag' }, GKINDS[g.kind] || '그룹'), h('span', { class: 'cnt' }, g ? total(g) : arr.length),
        g && h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); groupSheet(g); } }, '✎')),
      !shut && arr.map((l) => nodeCard(l)),
      !shut && subs.map((c) => loreBox(c.name, c.color, byGroup.get(c.id), c)),
      !shut && !arr.length && !subs.length && h('div', { class: 'hint' }, '비어 있어요'),
    );
  };
  // 분야 탭: 한 번 눌러 그 칸만 봐요 (봇마다 기억)
  const ui = cardUiOf(b);
  const tops = tree.filter((t) => t.depth === 0).map(({ g }) => g);
  if (ui.folder !== '*' && ui.folder !== '@person' && ui.folder !== '@none' && !tops.some((g) => g.id === ui.folder)) ui.folder = '*';
  const setUi = (k, v) => { ui[k] = v; saveCardUi(b, ui); redraw(); };
  const persons = nodes.filter((l) => kindOf(l) === 'person');
  // 분야 칩: 인물 · 몬스터 · 장소 · 세력 (있을 때만) + 기타(봇 정보·첫 메시지·설정 항목·그림 …)
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const ancestors = (l) => { const out = []; let id = parentOf(l); for (let k = 0; id && k < 20; k++) { const g = groupById.get(id); if (!g) break; out.push(g); id = g.parent; } return out; };
  const catOf = (l) => {
    const anc = ancestors(l); const c = plain(l.content || '');
    // 도감·위계표·개요처럼 설명용 항목은 몬스터 칩이 아니라 기타로 (이름에 그런 말이 있고, 몬스터 자신의 "등급:" 줄이 없을 때)
    if (/도감|위계|개요|목록|분류표|설계|규칙/.test(l.name) && !/^등급\s*[:：]/m.test(c)) return 'etc';
    if (anc.some((g) => /몬스터|괴수|잔형|각인체/.test(g.name)) || (/^등급\s*[:：]/m.test(c) && /^(약점|습성)\s*[:：]/m.test(c))) return 'monster';
    if (extOf(l).gongbang_faction || anc.some((g) => g.kind === 'aff')) return 'faction';
    if (kindOf(l) === 'place' || extOf(l).da_place) return 'place';
    if (kindOf(l) === 'person') return 'person';
    return 'etc';
  };
  const catList = { person: [], monster: [], place: [], faction: [], etc: [], sys: [] };
  for (const l of nodes) { if (!l.name || Object.keys(extOf(l)).some((k) => /^(da_rule|da_gauge|da_gimmick|da_blocks)$|^gongbang_.*_rule$/.test(k))) { catList.sys.push(l); continue; } catList[catOf(l)].push(l); }
  const CATS = [['person', '👤 인물'], ['monster', '👾 몬스터'], ['place', '📍 장소'], ['faction', '🏛 세력']].filter(([k]) => k === 'person' || k === 'faction' || catList[k].length);
  if (!CATS.some(([k]) => k === ui.sec) && ui.sec !== 'etc') ui.sec = 'person';
  const show = (k) => ui.sec === 'etc';
  const topNameOf = (l) => { const a = ancestors(l); return a.length ? a[a.length - 1].name : ''; };
  const q = (ui.q || '').trim().toLowerCase();
  const hit = (l) => (l.name + ' ' + (l.keys || []).join(' ') + ' ' + plain(l.content || '')).toLowerCase().includes(q);
  const faceTile = (l) => { const pic = picsOf(b, l)[0]; const pl = extOf(l).__play; return h('div', { class: 'ptile' + (pl ? (pl.isNew ? ' pw-new' : ' pw-chg') : ''), onclick: () => profileSheet(l) }, pic ? sImg(pic, {}, 320, { focus: true }) : h('span', { class: 'ph' }, ch1(l.name)), pl && h('span', { class: 'pw-badge pw-tb' + (pl.isNew ? ' new' : '') }, pl.isNew ? '새로' : `바뀜 ${pl.list.length}`), h('span', { class: 'pn' }, l.name)); };
  const loreBody = () => {
    if (q) { const xs = nodes.filter(hit); return [h('div', { class: 'hint', style: { margin: '2px 0 8px' } }, `"${ui.q.trim()}" 찾은 항목 ${xs.length}`), ...xs.map((l) => nodeCard(l))]; }
    if (ui.folder === '@person') return [h('div', { class: 'ptiles' }, persons.map(faceTile)), !persons.length && h('div', { class: 'hint' }, '종류가 "인물"인 항목이 없어요')];
    if (ui.folder === '@none') return [loreBox('묶음 없음', '#d9d6e3', byGroup.get(null), null)];
    if (ui.folder !== '*') { const g = tops.find((x) => x.id === ui.folder); if (folded.has(g.id)) folded.delete(g.id); return [loreBox(g.name, g.color, byGroup.get(g.id), g)]; }
    return [...tops.map((g) => loreBox(g.name, g.color, byGroup.get(g.id), g)), (byGroup.get(null).length || !groups.length) && loreBox(groups.length ? '묶음 없음' : '로어북', '#d9d6e3', byGroup.get(null), null)];
  };
  const search = h('input', { type: 'search', class: 'csearch', value: ui.q || '', placeholder: '🔍 설정집(로어북)에서 찾기 (이름·내용)', oninput: (e) => { ui.q = e.target.value; clearTimeout(search._t); search._t = setTimeout(() => { const pos = e.target.selectionStart; redraw(); const el = document.querySelector('.csearch'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 250); } });
  const tilesOf = (arr) => h('div', { class: 'ptiles' }, arr.map(faceTile));
  const catBody = (k) => {
    if (k === 'faction') return factionCat(catList.faction.filter((l) => !extOf(l).gongbang_faction), tilesOf);
    const xs = catList[k]; const names = [...new Set(xs.map(topNameOf))];
    const tiles = tilesOf;
    return h('div', {},
      !state.viewOnly && h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn small', onclick: () => loreSheet(null) }, '+ 추가'), h('button', { class: 'btn small ai', onclick: () => aiPrefill(`${(CATS.find((c) => c[0] === k) || ['', '항목'])[1].replace(/^\S+\s/, '')} 몇 명 더 만들어 줘: `) }, '✨ AI로 더 만들기')),
      !xs.length ? emptyCat(k, CATS) : names.length > 1 ? names.map((n) => h('div', {}, h('div', { class: 'pf-h' }, n || '묶음 없음', h('small', {}, ` ${xs.filter((l) => topNameOf(l) === n).length}`)), tiles(xs.filter((l) => topNameOf(l) === n)))) : tiles(xs),
      k === 'place' && h('details', { class: 'wk-gallery', style: { marginTop: '12px' } }, h('summary', {}, '📍 분위기·사는 인물·숨은 이벤트 (장소 사전)'), placesPane()));
  };
  const folderChips = h('div', { class: 'cchips' },
    [['*', '모두', nodes.length], ['@person', '👤 인물', persons.length], ...tops.map((g) => [g.id, g.name, total(g)]), ...(groups.length && byGroup.get(null).length ? [['@none', '묶음 없음', byGroup.get(null).length]] : [])]
      .map(([k, label, n]) => h('button', { class: 'cchip' + (ui.folder === k && !q ? ' on' : ''), onclick: () => { ui.q = ''; setUi('folder', k); } }, label, h('small', {}, ` ${n}`))));
  return h('div', { class: 'cards' + (ui.sec === 'etc' && !q ? ' etc' : '') },
    stickUnderBar(h('div', { class: 'cnav' }, h('div', { class: 'cchips main' }, [...CATS.map(([k, label]) => [k, label, k === 'faction' ? catList.faction.filter((l) => !extOf(l).gongbang_faction).length + worldOf(b).factions.length : catList[k].length]), ['etc', '⚙ 기타', null]].map(([k, label, n]) => h('button', { title: k === 'etc' ? '기타: 규칙·연표·도감처럼 인물·장소가 아닌 설정이 모여 있어요' : label, class: 'cchip' + (ui.sec === k && !q ? ' on' : ''), onclick: () => { ui.q = ''; setUi('sec', k); } }, label, n != null ? h('small', {}, ` ${n}`) : ''))))),
    h('div', { class: 'csearch-wrap' }, search),
    q ? h('div', {}, h('div', { class: 'hint', style: { margin: '2px 0 8px' } }, `"${ui.q.trim()}" 찾은 항목 ${nodes.filter(hit).length}`), h('div', { class: 'ptiles' }, nodes.filter(hit).map(faceTile))) : ui.sec !== 'etc' ? catBody(ui.sec) : '',
    !q && show('info') && catList.etc.length > 0 && sec(`📚 설정·도감 ${catList.etc.length}`, null, h('div', { class: 'ptiles' }, catList.etc.map(faceTile))),
    !q && show('info') && sec('봇 정보', null,
      h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '12px' } },
        h('div', { class: 'avatar', onclick: () => imagesSheet() }, icon ? h('img', { src: blobUrl(icon), alt: '' }) : '그림'),
        h('div', { class: 'grow' }, fcard('description', '설명'))),
      fcard('personality', '성격 요약'), fcard('scenario', '상황 설정'),
      h('div', { class: 'fcard', onclick: () => calSheet() }, h('div', { class: 'fl' }, '📅 이야기 시작 날짜'), h('div', { class: 'fv' + (K.calOf(b) ? '' : ' none') }, K.calOf(b) ? `D+0 = ${K.fmtWhen(K.calOf(b), `D+0 ${K.clock(K.calOf(b).hour, K.calOf(b).minute)}`, { keepD: false })}` : '아직 안 정했어요 · 정하면 연표·플레이에 \"2015년 3월 12일\"처럼 달력 날짜가 보여요')),
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: () => lookSheet(null) }, '🎨 외형·의상 · 공방에서 그리기'))),
    !q && show('info') && sec('📜 세계 연표', null, eventsPane()),
    !q && show('info') && sec('📋 인물 상태판', null, statusPane()),
    !q && show('greet') && sec('첫 메시지', () => { b.alternate_greetings.push(''); touch(); greetingSheet(b.alternate_greetings.length - 1); },
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn small ai', onclick: greetingsGenSheet }, '✨ 여러 개 뽑기')),
      fcard('first_mes', '첫 메시지'),
      b.alternate_greetings.map((g, i) => h('div', { class: 'fcard', onclick: () => greetingSheet(i) }, h('div', { class: 'fl' }, `다른 첫 메시지 ${i + 1}`), h('div', { class: 'fv' + (g ? '' : ' none') }, g ? clip(g, 120) : '비어 있어요')))),
    !q && show('lore') && h('details', { class: 'wk-gallery etc-lore' }, h('summary', {}, `📚 전체 로어북 ${nodes.length} (묶음별 보기·고치기)`), sec('로어북', () => loreSheet(null),
      folderChips,
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn small primary', onclick: profilesSheet }, '👥 프로필'), h('button', { class: 'btn small', onclick: () => newGroup() }, '+ 묶음'), h('button', { class: 'btn small ai', onclick: () => aiPrefill('로어북 항목 몇 개 더 만들어 줘: ') }, '✨ AI로 항목'), h('button', { class: 'btn small', onclick: loreCheckSheet }, '🔍 점검'), (() => { const r = tokenReport(b); const t = r.baseTok + r.alwaysTok; return h('button', { class: 'btn small' + (t > TOK.always ? ' warnb' : ''), onclick: tokenSheet }, `🧮 ${t > TOK.always ? '⚠️ ' : ''}약 ${t.toLocaleString()}토큰`); })()),
      loreBody())),
    !q && show('img') && sec(`그림 ${b.images.length}`, () => addImages(),
      h('div', { class: 'thumbs', onclick: () => imagesSheet() }, b.images.length ? b.images.slice(0, 8).map((im) => sImg(im, { alt: im.name }, 200)) : h('div', { class: 'hint' }, '대표 그림·감정 그림을 넣어요'))),
    !q && show('more') && sec('더 보기', null,
      fcard('mes_example', '대화 예시'), fcard('system_prompt', '시스템 프롬프트'), fcard('post_history_instructions', '마지막 지시'),
      fcard('creator_notes', '제작자 메모 (봇 소개)'),
      h('div', { class: 'fcard', onclick: () => illustGuideSheet() }, h('div', { class: 'fl' }, '🎨 삽화 지침 (플레이 그림 규칙)'), h('div', { class: 'fv' + (String(b.illustGuide || '').trim() ? '' : ' none') }, String(b.illustGuide || '').trim() ? clip(b.illustGuide, 90) : '비어 있어요 · 이 봇의 그림에만 더할 규칙을 적어요')),
      h('div', { class: 'fcard', onclick: () => tagsSheet() }, h('div', { class: 'fl' }, '태그 · 제작자 · 버전'), h('div', { class: 'fv' }, [b.tags.join(', ') || '태그 없음', b.creator, b.character_version].filter(Boolean).join(' · ')))),
    h('div', { style: { height: '90px' } }),
  );
}

// ----- 👤 프로필: 그림을 크게, 정보를 읽기 좋게 -----
// 그 항목(인물·몬스터 등)의 그림: ⭐ 얼굴 기준 → 대표 → 나머지 순 ("(이전…)" 그림은 맨 뒤)
function picsOf(b, l) {
  const name = l ? l.name || '' : '';
  const mine = (b.images || []).filter((im) => im.blob && im.blob.size && (l ? im.who === name && !im.main && !im.stage : im.main || !im.who));
  const rank = (im) => (/\(이전/.test(im.name) ? 9 : im.face ? 0 : im.kind === 'icon' || /_대표$/.test(im.name) ? 1 : /_기본$/.test(im.name) ? 2 : im.kind === 'emotion' ? 4 : 3);
  return mine.map((im, i) => [rank(im), i, im]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((x) => x[2]);
}
const hasProfile = (b, l) => kindOf(l) === 'person' || picsOf(b, l).length > 0;
function zoomImage(pics, at) {
  let i = at;
  const img = h('img', { alt: '' });
  const cap = h('div', { class: 'zoom-cap' });
  const show = () => { img.src = blobUrl(pics[i]); cap.textContent = `${pics[i].name}  ·  ${i + 1} / ${pics.length}`; };
  const move = (d) => { i = (i + d + pics.length) % pics.length; show(); };
  const bg = h('div', { class: 'zoom-bg', onclick: () => bg.remove() }, img, cap,
    pics.length > 1 && h('button', { class: 'zoom-nav l', 'aria-label': '이전 그림', onclick: (e) => { e.stopPropagation(); move(-1); } }, '‹'),
    pics.length > 1 && h('button', { class: 'zoom-nav r', 'aria-label': '다음 그림', onclick: (e) => { e.stopPropagation(); move(1); } }, '›'),
    h('button', { class: 'zoom-x', 'aria-label': '닫기' }, '✕'));
  let x0 = null;
  bg.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  bg.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50 && pics.length > 1) { e.preventDefault(); move(dx < 0 ? 1 : -1); } });
  show();
  document.body.append(bg);
}
// 로어북 글을 "이름: 값" 줄은 표처럼, [머리말]은 소제목으로 보여 줘요
function profileBody(text) {
  const out = [];
  for (const raw of plain(text).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^\[([^\]]{1,30})\]\s*(.*)$/);
    const kv = line.match(/^([가-힣A-Za-z·\s]{1,10})\s*[:：]\s*(.+)$/);
    if (head) { out.push(h('div', { class: 'pf-h' }, head[1])); if (head[2]) out.push(h('p', { class: 'pf-p' }, head[2])); }
    else if (kv) { const k = kv[1].trim(); const form = /^(전투|변신)/.test(k) ? ' form' : /^평소 모습/.test(k) ? ' calm' : ''; out.push(h('div', { class: 'pf-row' + form }, h('b', {}, (form === ' form' ? '⚔ ' : form ? '🧍 ' : '') + k), h('span', {}, kv[2]))); }
    else out.push(h('p', { class: 'pf-p' }, line));
  }
  return out;
}
// 복장별 그림 나누기: 기본 / 전투·변신 / 그 밖의 복장. 그림에 outfit(복장 이름)이 적혀 있으면 그대로, 없으면 이름으로 짐작해요.
const isBattleName = (n) => /^(전투|변신)/.test(String(n || '').trim());
const shotOf = (im) => (im.shot === 'body' ? 'full' : im.shot) || (/전신/.test(im.name) ? 'full' : 'face'); // 'body' = 예전 도감→메인 봇 넣기가 쓰던 이름
function outfitSlots(b, l) {
  const pics = picsOf(b, l).filter((im) => !/\(이전/.test(im.name));
  const outfits = (lookOf(l).outfits || []).filter((o) => o && o.name);
  const base = outfits[0] ? outfits[0].name : '평소';
  const short = (n) => String(n).replace(/^(전투|변신)[·\s]*(변신)?\s*[:：]?\s*/, '').trim();
  const which = (im) => {
    if (im.outfit && (im.outfit === base || outfits.some((o) => o.name === im.outfit))) return im.outfit;
    if (im.outfit) return im.outfit;
    const hit = outfits.slice(1).find((o) => im.name.includes(o.name) || (short(o.name).length > 1 && im.name.includes(short(o.name))));
    if (hit) return hit.name;
    if (/전투|변신/.test(im.name)) return (outfits.find((o) => isBattleName(o.name)) || { name: '전투' }).name;
    return base;
  };
  const names = [base, ...outfits.slice(1).map((o) => o.name)];
  const by = new Map(names.map((n) => [n, []]));
  for (const im of pics) { const n = which(im); if (!by.has(n)) by.set(n, []); by.get(n).push(im); }
  const row = (n) => { const list = by.get(n) || []; const face = list.find((im) => shotOf(im) === 'face'); const full = list.find((im) => shotOf(im) === 'full'); return { name: n, face, full, more: list.filter((im) => im !== face && im !== full) }; };
  const battleName = [...by.keys()].find(isBattleName);
  return { pics, base: row(base), battle: battleName ? row(battleName) : null, extra: [...by.keys()].filter((n) => n !== base && n !== battleName).map(row) };
}
function profileSheet(l, opts = {}) {
  const b = state.bot;
  const pics = picsOf(b, l);
  const name = l ? l.name || '(이름 없음)' : b.name || '주인공';
  const tier = l && b.tiers && b.tiers.items && b.tiers.items[l.name];
  const strip = h('div', { class: 'pf-strip' }, pics.map((im, i) => h('figure', { onclick: () => zoomImage(pics, i) }, sImg(im, { alt: im.name }, 360), h('figcaption', {}, im.name.replace(name + '_', '')))));
  // 인물은 복장별 칸으로: 기본(얼굴·전신) → 전투(얼굴·전신) → 다른 복장 1, 2, 3…
  const slots = l && kindOf(l) === 'person' && pics.length ? outfitSlots(b, l) : null;
  const cell = (im, label) => (im
    ? h('figure', { class: 'pf-cell', onclick: () => zoomImage(slots.pics, slots.pics.indexOf(im)) }, h('img', { src: blobUrl(im), alt: im.name, onload: (e) => { const g = e.target; if (g.naturalWidth > g.naturalHeight * 1.1) g.parentElement.classList.add('wide'); } }), h('figcaption', {}, label))
    : h('figure', { class: 'pf-cell empty' }, h('div', {}, '아직 없음'), h('figcaption', {}, label)));
  const fitRow = (r, title, cls) => h('div', { class: 'pf-fit ' + cls },
    h('div', { class: 'pf-fit-h' }, title),
    h('div', { class: 'pf-pair' }, cell(r.face, '얼굴'), cell(r.full, '전신')),
    r.more.length ? h('div', { class: 'pf-more' }, r.more.map((im) => sImg(im, { alt: im.name, title: im.name, onclick: () => zoomImage(slots.pics, slots.pics.indexOf(im)) }, 200))) : null);
  const board = slots && h('div', { class: 'pf-fits' },
    fitRow(slots.base, '🧍 기본 복장' + (/^(평소|기본)$/.test(slots.base.name) ? '' : ' · ' + slots.base.name), 'calm'),
    slots.battle ? fitRow(slots.battle, '⚔ 전투 모습 · ' + slots.battle.name.replace(/^(전투|변신)[·\s]*(변신)?\s*[:：]?\s*/, ''), 'form') : null,
    slots.extra.map((r, i) => fitRow(r, `${isBattleName(r.name) ? '⚔' : '👕'} 복장 ${i + 1} · ${r.name}`, isBattleName(r.name) ? 'form' : 'extra')));
  return wikiCard({ b, l, name, pics, slots, board, strip, opts });
}
// ---------- 📖 카드 보기 (읽기 전용): 나무위키 글 + 게임 카드 느낌. 고치는 건 ✎ 글 고치기에서 ----------
let wikiAuthor = false; // 작가 전용 줄 보기 (열 때마다 꺼진 채로 시작: 스포일러 방지)
const WK_INFO = ['나이', '국적', '분류', '성별', '등급', '소속', '직업', '신분', '출신', '크기', '각성 여부', '처음 등장', '위험도'];
const WK_SEC = [
  ['개요', ['사정', '각성 여부', '처음 등장', '초기에 부르는 이름', '국적', '소속', '나이', '직업', '신분', '출신']],
  ['외형', ['외형', '평소 모습', '전투 모습', '또 다른 모습', '변신 조건', '크기', '소리']],
  ['능력', ['사용 능력', '능력', '습성', '약점', '위험도', '남기는 것']],
  ['성격·말투', ['성격', '말투']],
  ['장비', ['장비']],
];
const WK_ICON = [[/날개|하늘|날아|깃털/, '🪽'], [/창|검|칼|활|화살|주먹|권|무기|베/, '⚔️'], [/방패|막|지킴|보호|버팀/, '🛡️'], [/불|화염|태우/, '🔥'], [/물|얼음|비/, '💧'], [/눈|보|읽|접속|신호/, '👁️'], [/시간|되감|시계/, '⏳'], [/그림자|어둠|검은/, '🌑'], [/소환|부르/, '🌀'], [/고리|문|봉인|결/, '🔮'], [/무게|저울|무거/, '⚖️']];
// 로어북 글 → {info, sec:{이름:[{k,v,subs}]}, rels, authorLines, free}
function wikiParse(text) {
  const out = { kv: [], rels: [], author: [], free: [] };
  let inRel = false, last = null;
  for (const raw0 of plain(text).split('\n')) {
    const raw = raw0.replace(/\s+$/, ''); const line = raw.trim();
    if (!line) { continue; }
    if (/^\[관계·자동\]/.test(line)) { inRel = true; continue; }
    if (/^\[티어·자동\]/.test(line)) continue;
    if (inRel) { const m = line.match(/^-\s*([^:：]+)[:：]\s*(.*)$/); if (m) out.rels.push({ name: m[1].trim(), text: m[2].trim() }); continue; }
    if (/^\(작가 전용\)/.test(line)) { out.author.push({ k: '작가 전용', v: line.replace(/^\(작가 전용\)\s*/, '') }); continue; }
    // 하위 항목: "- 이름: 설명", "① 이름: 설명", "· 이름: 설명", 그리고 들여쓴 "대가: …" 줄
    const bullet = line.match(/^(?:[-•·]|[①-⑳]|\d{1,2}[.)])\s*([^:：]{1,28})[:：]\s*(.+)$/) || (/^\s+\S/.test(raw) ? line.match(/^([가-힣A-Za-z·\s]{1,12})[:：]\s*(.+)$/) : null);
    if (bullet && last) { last.subs.push({ k: bullet[1].trim(), v: bullet[2].trim() }); continue; }
    const kv = line.match(/^([가-힣A-Za-z·\s]{1,12})\s*[:：]\s*(.*)$/);
    if (kv) { const k = kv[1].trim(); if (k === '앞으로') { out.author.push({ k: '앞으로', v: kv[2] }); last = null; continue; } if (k === '이름') { last = null; continue; } last = { k, v: kv[2].trim(), subs: [] }; out.kv.push(last); continue; }
    const head = line.match(/^\[([^\]]{1,30})\]\s*(.*)$/);
    if (head) { last = { k: head[1], v: head[2], subs: [] }; out.kv.push(last); continue; }
    out.free.push(line); last = null;
  }
  return out;
}
// 글 속 다른 카드 이름을 파란 링크로 (이름·키가 2글자 이상인 것)
function wikiLinker(b, self, go, selfItem) {
  const terms = new Map();
  // 도감의 아이템·장비·스킬 이름도 파란 링크로 (먼저 넣어서 "[장비] 이름" 로어북보다 앞서요)
  for (const it of itemsOf(b).list) if (it !== selfItem) for (const t of [it.name, ...(it.alias || [])]) { const k = String(t || '').trim(); if (k.length >= 2 && !terms.has(k)) terms.set(k, { __item: it, name: it.name, content: it.effect || it.desc || '' }); }
  for (const x of mapLoreList(b)) {
    if (x === self) continue;
    const cand = [x.name.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\(.*\)\s*$/, ''), ...(x.keys || [])];
    for (const t of cand) { const k = String(t || '').trim(); if (k.length >= 2 && !terms.has(k)) terms.set(k, x); }
  }
  if (!terms.size) return (s) => [s];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp([...terms.keys()].sort((x, y) => y.length - x.length).map(esc).join('|'), 'g');
  return (s) => {
    const parts = []; let at = 0; s = String(s || '');
    for (const m of s.matchAll(re)) {
      const x = terms.get(m[0]);
      parts.push(s.slice(at, m.index));
      parts.push(h('a', { class: 'wl', role: 'link', tabindex: 0, title: clip(plain(x.content).replace(/^이름:.*$/m, ''), 70), onclick: (e) => { e.stopPropagation(); go(x); } }, m[0]));
      at = m.index + m[0].length;
    }
    parts.push(s.slice(at));
    return parts;
  };
}
function wikiRadar(vals) {
  const n = vals.length, R = 62, C = 80, pt = (i, r) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [C + Math.cos(a) * r, C + Math.sin(a) * r]; };
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (t, at, txt) => { const e = document.createElementNS(ns, t); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (txt) e.textContent = txt; return e; };
  const svg = mk('svg', { viewBox: '-26 -6 212 172', class: 'wk-radar', role: 'img', 'aria-label': vals.map((v) => `${v.label} ${v.rowName}`).join(', ') });
  for (const f of [0.33, 0.66, 1]) svg.append(mk('polygon', { points: vals.map((_, i) => pt(i, R * f).join(',')).join(' '), class: 'wk-grid' }));
  vals.forEach((_, i) => svg.append(mk('line', { x1: C, y1: C, x2: pt(i, R)[0], y2: pt(i, R)[1], class: 'wk-grid' })));
  svg.append(mk('polygon', { points: vals.map((v, i) => pt(i, R * Math.max(0.12, v.score)).join(',')).join(' '), class: 'wk-area' }));
  vals.forEach((v, i) => { const [x, y] = pt(i, R + 13); svg.append(mk('text', { x, y: y + 3, 'text-anchor': 'middle', class: 'wk-rl' }, v.label)); });
  return svg;
}
// 한 덩어리 능력 글 → 카드 여러 장 (아이콘은 이름·묶음으로 정해요)
const SUB_NOTE = /^(대가|약점|제약|한계|부작용)$/;
const ABIL_CAT = [[/몸으로 싸우는/, 'fist'], [/몸이 달라지는/, 'fist'], [/바깥에 힘/, 'thunder'], [/부르는/, 'summon'], [/막는/, 'shield'], [/보는/, 'eye'], [/다루는/, 'chain'], [/베는/, 'blade'], [/그리는/, 'mark']];
function abilSplit(v) {
  const t = String(v || '').trim();
  if (/^없음/.test(t)) return [{ k: '능력 없음', d: t.replace(/^없음[.\s]*(대신\s*)?/, '').trim() || '아직 알려진 능력이 없어요', kind: 'star', none: true }];
  const out = []; const re = /\[([^\]]+)\]\s*([^\[]*)/g; let m;
  while ((m = re.exec(t))) {
    const tag = m[1].trim(), d = m[2].trim();
    if (/쪽/.test(tag)) { const hit = ABIL_CAT.find(([r]) => r.test(tag)); out.push({ k: tag, d, kind: hit ? hit[1] : abilKind('', d) }); }
    else out.push({ k: tag, d, kind: abilKind(tag, d) });
  }
  return out.length ? out : [{ k: '능력', d: t, kind: abilKind('', t) }];
}
// ---------- ⏳ 인물 시기: 어린 시절·열여섯·노년처럼 나이·시간에 따라 달라지는 모습과 프로필 ----------
// 로어북 인물마다 ext.gongbang_stages = [{id, label, t:'past'|'future', when, age, role, looks, ability, heart, note, secret, tags, outfit, fromOutfit}]
// '지금'은 따로 적지 않아요(원래 카드 = 지금). 그림은 b.images 에 stage: <시기 id> 로 들어가고, 지금 카드·참조에는 안 섞여요.
// 리스 프롬프트에는 안 들어가요(앞일 스포일러 방지). 플레이는 시기 그림을 그 나이대 모습으로 쓸 수 있어요.
// 나이 숫자 → 생애 단계 이름 (유년기·청소년기·청년기·중년기·노년기). 칩에 자동으로 붙여요
const lifeStageOf = (n) => (n == null ? '' : n <= 12 ? '유년기' : n <= 19 ? '청소년기' : n <= 39 ? '청년기' : n <= 64 ? '중년기' : '노년기');
const ageNumOf = (t) => { const m = String(t || '').match(/(\d{1,3})\s*(?:살|세|years?\s*old|yo\b)?/i); return m ? +m[1] : null; };
// 이야기 시작 때 나이: 글의 '나이: 34세' → 외형 태그의 'NN years old' 순
const baseAgeOf = (l) => { if (!l) return null; const m = String(l.content || '').match(/나이\s*[:：]\s*(?:약\s*)?(\d{1,3})/); if (m) return +m[1]; const g = String(((l.ext || {}).gongbang_look || {}).appearance || '').match(/(\d{1,3})\s*years?\s*old/i); return g ? +g[1] : null; };
const ageChip = (age) => { const n = ageNumOf(age); const st = lifeStageOf(n); return age ? ` · ${age}${st ? ' ' + st : ''}` : ''; };
const stagesOf = (l) => (l && l.ext && Array.isArray(l.ext.gongbang_stages) ? l.ext.gongbang_stages : []);
function stageList(l, author) { // 지난 시기 → (지금) → 앞으로 순서. 작가 전용 시기는 author 일 때만
  const all = stagesOf(l).filter((s) => s && s.label && (author || !s.secret));
  const past = all.filter((s) => s.t === 'past'), fut = all.filter((s) => s.t !== 'past');
  return [...past, null, ...fut];
}
function stagePics(b, l, st) {
  const mine = (b.images || []).filter((im) => im.blob && im.blob.size > 0 && im.who === l.name && !im.main && im.stage === st.id);
  // 예전에 '성장: 열여섯' 같은 복장으로 그린 그림이 있으면 그것도 이 시기 그림으로 봐요
  const old = st.fromOutfit ? (b.images || []).filter((im) => im.blob && im.blob.size > 0 && im.who === l.name && !im.main && !im.stage && im.outfit === st.fromOutfit) : [];
  const list = [...mine, ...old];
  const face = list.find((im) => im.face) || list.find((im) => shotOf(im) === 'face');
  const full = list.find((im) => shotOf(im) === 'full');
  return { list, face, full };
}
const STAGES_SYSTEM = `너는 캐릭터 설정 작가야. 로어북 인물 한 명의 '시기별 모습과 프로필'을 만든다.
'지금'(이야기 시작 시점의 이 인물)은 이미 카드에 있으니 빼고, 설정상 의미 있는 다른 시기만 1~4개 고른다.
- 고를 수 있는 시기: 어린 시절·학생 시절 같은 지난 시기, 몇 년 뒤·어른이 된 뒤·중년·노년 같은 앞으로의 시기. 이름은 짧게(예: "어린 시절", "열여섯", "10년 뒤", "노년").
- 아이 인물이면 자라난 모습이, 어른이면 나이 든 모습이 중요하다. 이야기에 나올 일이 없는 시기는 만들지 않는다.
- 글의 '앞으로'·'(작가 전용)' 줄과 절대 모순되지 않게. 그 줄에서 온 미래 내용이 담긴 시기는 secret: true (작가만 봄). 지난 시기는 비밀을 드러내지 않으면 secret: false.
- 무기·장비 수 같은 고정 규칙(예: 칼은 늘 두 자루)은 그대로 지킨다. 성적·노출 내용 금지. 아이는 평범한 옷.
- 나이가 들어도 매력 있게(잘생기고 예쁘게, 초라하거나 추하게 X).
각 칸은 한국어 1~2문장으로 짧게:
- when: 언제인지 (예: "이야기 시작 8년 전", "D+10년 무렵")
- age: 그때 나이 (예: "9살", "70대 초반")
- role: 그때의 직책·처지 한 줄
- looks: 지금과 달라진 모습
- ability: 능력이 어떻게 다른지 (없으면 빈 문자열)
- heart: 성격·관계가 어떻게 다른지
tags: 그 시기 모습 전체를 그림 AI용 Danbooru 영어 태그로 (지금 외형 태그를 바탕으로 머리색·눈색·흉터·상징물은 유지하고, 나이 태그는 가중치로 강하게. 예: "1boy, (child:1.4), (young boy:1.3), black hair, ..." / "1man, (old man:1.5), (elderly:1.4), handsome elderly, grey hair, ...").
outfit: 그 시기 옷·장비 태그 (영어).
JSON만 출력: {"stages":[{"label":"","t":"past|future","when":"","age":"","role":"","looks":"","ability":"","heart":"","secret":false,"tags":"","outfit":""}]}`;
ai.setRole('side', STAGES_SYSTEM);
function stageClean(x) {
  const s = (v, n = 300) => String(v == null ? '' : v).trim().slice(0, n);
  return { id: x.id || crypto.randomUUID(), label: s(x.label, 20) || '다른 시기', t: x.t === 'past' ? 'past' : 'future', when: s(x.when, 60), age: s(x.age, 30), role: s(x.role), looks: s(x.looks, 500), ability: s(x.ability, 500), heart: s(x.heart, 500), note: s(x.note, 500), secret: !!x.secret, tags: s(x.tags, 1500), outfit: s(x.outfit, 800), ...(x.fromOutfit ? { fromOutfit: s(x.fromOutfit, 40) } : {}) };
}
// AI로 한 인물의 시기를 만들어요. replace=false 면 이미 있는 시기 이름은 건너뛰어요
async function genStages(b, l, { replace = false } = {}) {
  const look = lookOf(l);
  const growOutfits = (look.outfits || []).filter((o) => /^성장/.test(o.name || '')).map((o) => o.name);
  const j = await ai.chatJson(state.settings, STAGES_SYSTEM,
    `세계관 요약: ${clip(plain(b.scenario || b.description || ''), 700)}\n\n인물: ${l.name}\n${clip(plain(l.content).replace(/\[관계·자동\][\s\S]*$/, ''), 3500)}\n\n지금 외형 태그: ${look.appearance || '(없음)'}\n지금 옷차림: ${(look.outfits || []).map((o) => `${o.name}=${o.tags}`).join(' / ')}${growOutfits.length ? `\n이미 있는 성장 복장(이 시기들은 꼭 포함하고 label을 맞춰 줘): ${growOutfits.join(', ')}` : ''}`, { maxTokens: 2500 });
  const got = (Array.isArray(j.stages) ? j.stages : []).filter((x) => x && x.label).slice(0, 5).map(stageClean);
  for (const st of got) { const o = growOutfits.find((n) => n.replace(/^성장\s*[:：]?\s*/, '') === st.label || n.includes(st.label)); if (o) st.fromOutfit = o; }
  const cur = extOf(l).gongbang_stages || [];
  extOf(l).gongbang_stages = replace ? got : [...cur, ...got.filter((x) => !cur.some((c) => c.label === x.label))];
  return got.length;
}
// 🎨 시기 그림: 얼굴(상반신)·전신 두 장. 참조 그림은 안 써요(참조가 있으면 나이가 안 바뀌어요 — 팟 시험). 같은 얼굴 시드만 같이.
async function drawStage(l, st) {
  const b = state.bot; const look = lookOf(l);
  const own = stagePics(b, l, st);
  const scenes = gb.SCENES.filter((sc) => sc.name === '기본' || sc.name === '전신');
  const base = look.outfits && look.outfits[0];
  const sent = { appearance: st.tags || look.appearance, outfits: [{ name: st.label, tags: st.outfit || (base && base.tags) || '' }] };
  await saveNow();
  const ref = own.face && own.list.find((im) => im.stage === st.id && im.face); // 이 시기 ⭐ 얼굴 기준이 있으면 그것만 참조
  const r = await gb.startJob(gb.forBot(state.settings, state.bot), { character: l.name, look: sent, outfit: st.label, scenes, seed: Number.isInteger(look.seed) ? look.seed : null, reference: ref ? ref.blob : null, style: artStyleOf(b, 'portrait'), meta: { bot: b.name, stage: st.label } });
  const jobs = (await db.getKv('gbJobs')) || [];
  jobs.push({ id: r.id, botId: b.id, character: l.name, main: false, era: '', outfit: st.label, stage: st.id, stageLabel: st.label, got: [], at: Date.now() });
  await db.setKv('gbJobs', jobs);
  toast(`⏳ ${l.name} · ${st.label} 그림 ${r.total}장 맡겼어요`);
  pollJobs();
}
// ✎ 시기 고치기
function stagesSheet(l, { onDone, focus } = {}) {
  const b = state.bot;
  const arr = (extOf(l).gongbang_stages ||= []);
  const list = h('div', {});
  const fld = (st, k, label, ph, big) => h('label', { class: 'f' }, label, h(big ? 'textarea' : 'input', { type: 'text', value: st[k] || '', placeholder: ph, style: big ? { minHeight: '56px' } : {}, oninput: (e) => { st[k] = e.target.value; touch(); } }));
  const draw = () => list.replaceChildren(...(arr.length ? arr.map((st, i) => h('details', { class: 'card', open: focus ? focus === st.id : arr.length <= 2 },
    h('summary', {}, h('b', {}, `${st.t === 'past' ? '⏪' : '⏩'} ${st.label || '(이름 없음)'}`), ` ${st.age || ''}`, st.secret ? ' 🔒' : ''),
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '6px' } },
      h('select', { onchange: (e) => { st.t = e.target.value; touch(); draw(); } }, h('option', { value: 'past', selected: st.t === 'past' }, '⏪ 지난 시기'), h('option', { value: 'future', selected: st.t !== 'past' }, '⏩ 앞으로')),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!st.secret, onchange: (e) => { st.secret = e.target.checked; touch(); } }), ' 🔒 작가 전용'),
      h('button', { class: 'btn small', disabled: i === 0, onclick: () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); touch(); draw(); } }, '▲'),
      h('button', { class: 'btn small', disabled: i === arr.length - 1, onclick: () => { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); touch(); draw(); } }, '▼'),
      h('button', { class: 'btn small danger', onclick: () => { arr.splice(i, 1); touch(); draw(); } }, '지우기')),
    fld(st, 'label', '시기 이름', '예: 어린 시절, 열여섯, 노년'), fld(st, 'when', '언제', '예: 이야기 시작 8년 전'), fld(st, 'age', '나이', '예: 9살'),
    fld(st, 'role', '그때 처지·직책', '', true), fld(st, 'looks', '모습 변화', '', true), fld(st, 'ability', '능력 변화', '', true), fld(st, 'heart', '성격·관계 변화', '', true), fld(st, 'note', '메모', '', true),
    h('details', {}, h('summary', {}, '🎨 그림 태그 (영어)'), fld(st, 'tags', '외형 태그', '1man, (old man:1.5), grey hair, ...', true), fld(st, 'outfit', '옷차림 태그', '', true)),
    h('button', { class: 'btn small', style: { marginTop: '6px' }, onclick: async (e) => { busy(e.target, true); try { await drawStage(l, st); } catch (er) { toast(er.message, 7000); } busy(e.target, false, `🎨 "${st.label}" 그리기`); } }, `🎨 "${st.label}" 그리기`)))
    : [h('p', { class: 'hint' }, '아직 시기가 없어요. ✨ AI로 만들기를 누르면 설정(앞으로·작가 전용 줄 포함)을 읽고 의미 있는 시기만 골라 채워요.')]));
  const aiBtn = h('button', { class: 'btn small ai' }, arr.length ? '✨ AI로 더 채우기' : '✨ AI로 만들기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try { const n = await genStages(b, l); touch(); draw(); toast(n ? `시기 ${n}개를 만들었어요. 고칠 건 고쳐 주세요` : 'AI가 따로 둘 시기가 없다고 했어요'); }
    catch (e) { toast(e.message, 6000); }
    busy(aiBtn, false, '✨ AI로 더 채우기');
  };
  sheet(`⏳ ${l.name} · 시기`,
    h('p', { class: 'hint' }, '어린 시절·열여섯·노년처럼 나이나 시간이 지나 달라진 모습과 프로필이에요. 카드에서 시기 칩을 누르거나 옆으로 넘겨 봐요. 리스 채팅 프롬프트에는 안 들어가요.'),
    h('div', { class: 'row', style: { gap: '6px' } }, aiBtn, h('button', { class: 'btn small', onclick: () => { arr.push(stageClean({ label: '', t: 'future' })); touch(); draw(); } }, '+ 시기')),
    list);
  draw();
  onClose(() => { extOf(l).gongbang_stages = arr.filter((s) => s.label && s.label.trim()); touch(); if (onDone) onDone(); });
}
// ⏳ 시기 없는 인물 한꺼번에 (AI 보조 모델)
function stagesBatchSheet() {
  const b = state.bot;
  const people = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person');
  const missing = people.filter((l) => !stagesOf(l).length);
  const log = h('div', { class: 'hint' });
  const go = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, disabled: !missing.length }, `✨ 시기 없는 ${missing.length}명 채우기`);
  let stop = false;
  go.onclick = async () => {
    busy(go, true); let ok = 0;
    for (const [i, l] of missing.entries()) {
      if (stop || !grid.isConnected) break;
      log.textContent = `${i + 1}/${missing.length} · ${l.name} 쓰는 중…`;
      try { if (await genStages(b, l)) ok++; touch(); await saveNow(); } catch (e) { toast(`${l.name}: ${e.message}`, 5000); }
    }
    log.textContent = `${ok}명 시기를 만들었어요. 카드에서 ⏳ 칩으로 볼 수 있어요.`;
    busy(go, false, '다 했어요'); go.disabled = true;
  };
  sheet('⏳ 인물 시기 한꺼번에 만들기',
    h('p', { class: 'hint' }, `인물 ${people.length}명 중 ${people.length - missing.length}명은 시기가 있어요. 없는 사람만 AI가 설정을 읽고 의미 있는 시기(어린 시절·어른·노년 등)를 채워요. 그림은 각 카드의 ⏳ 시기에서 🎨로 그려요.`),
    missing.length ? h('div', { class: 'hint' }, missing.slice(0, 40).map((l) => l.name).join(', ') + (missing.length > 40 ? ` 외 ${missing.length - 40}명` : '')) : '',
    go, log);
  onClose(() => { stop = true; redraw(); });
}
// 카드의 시기 보기 (지금 카드 대신 그려요)
function stageView({ b, l, name, st, link, bar, tog }) {
  const pics = stagePics(b, l, st);
  const photo = h('div', { class: 'wk-photo' });
  const formBar = h('div', { class: 'wk-forms' });
  const shots = [pics.full && ['전신', pics.full], pics.face && ['얼굴', pics.face]].filter(Boolean);
  const show = (i) => {
    const s = shots[i];
    photo.replaceChildren(s ? h('img', { src: blobUrl(s[1]), alt: `${name} ${st.label}`, onclick: () => zoomImage(pics.list, Math.max(0, pics.list.indexOf(s[1]))) })
      : h('div', { class: 'wk-nopic stage' }, h('b', {}, '⏳'), h('small', {}, '아직 그림이 없어요'), h('button', { class: 'btn small', onclick: async (e) => { e.stopPropagation(); busy(e.target, true); try { await drawStage(l, st); e.target.textContent = '공방에 맡겼어요'; } catch (er) { toast(er.message, 7000); busy(e.target, false, '🎨 이 시기 그리기'); } } }, '🎨 이 시기 그리기')));
    [...formBar.children].forEach((x, k) => x.classList.toggle('on', k === i));
  };
  if (shots.length > 1) shots.forEach((s, i) => formBar.append(h('button', { onclick: () => show(i) }, s[0])));
  show(0);
  const rows = [['시기', st.label], st.when && ['언제', st.when], st.age && ['나이', st.age], st.role && ['처지', st.role]].filter(Boolean);
  const info = h('aside', { class: 'wk-info stage' },
    h('div', { class: 'wk-info-h' }, name, h('small', { class: 'wk-stage-tag' }, `${st.t === 'past' ? '⏪' : '⏩'} ${st.label}`)),
    bar, photo, formBar,
    h('table', { class: 'wk-table' }, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, link(v)))))));
  const secs = [['개요', st.role || st.when], ['모습', st.looks], ['능력', st.ability], ['성격·관계', st.heart], ['메모', st.note]].filter((x) => x[1]);
  const art = h('article', { class: 'wk-art' },
    h('div', { class: 'wk-title' }, h('h1', {}, name), h('span', { class: 'tag k-person' }, `⏳ ${st.label}`), st.secret ? h('span', { class: 'tag' }, '🔒 작가 전용') : '', tog),
    h('p', { class: 'hint wk-stage-note' }, `${st.when || ''}${st.when && st.age ? ' · ' : ''}${st.age || ''} — 지금 카드와 다른 시기의 모습이에요. 옆으로 넘기거나 칩을 눌러 다른 시기로.`),
    secs.length ? secs.map(([t, v], i) => h('section', { class: 'wk-sec' }, h('h3', {}, `${i + 1}. ${t}`), h('p', { class: 'pf-p' }, link(v)))) : h('p', { class: 'hint' }, '이 시기 글이 아직 비어 있어요. ⏳ 시기 고치기에서 적어 보세요.'),
    pics.list.length > 2 ? h('div', { class: 'pf-more' }, pics.list.map((im) => sImg(im, { alt: im.name, title: im.name, onclick: () => zoomImage(pics.list, pics.list.indexOf(im)) }, 200))) : '');
  return [info, art];
}
function wikiCard({ b, l, name, pics, slots, board, strip, opts = {} }) {
  const parsed = wikiParse(l ? l.content : [b.description, b.personality].filter(Boolean).join('\n'));
  let closeFn = () => {};
  const go = (x) => { closeFn(); if (x && x.__item) itemWiki(b, x.__item, { backFn: () => profileSheet(l, opts), backName: name }); else profileSheet(x, { back: l || 'main', backName: name }); };
  const link = wikiLinker(b, l, go);
  const para = (s) => h('p', { class: 'pf-p' }, link(s));
  // 티어 → 등급 테두리·별·레이더
  const crits = b.tiers && l ? tierCrits(tiersOf(b)).map((c) => { const v = c.items && c.items[l.name]; const i = v ? c.rows.findIndex((r) => r.name === v.tier) : -1; return i >= 0 ? { label: tierShort(c), row: c.rows[i], rowName: tierRowLabel(c.rows[i]), score: c.rows.length > 1 ? 1 - i / (c.rows.length - 1) : 1, note: v.note } : null; }).filter(Boolean) : [];
  const top = crits[0];
  // ✨ 카드 연출 단계: 각성 기준이 있으면 그 단계, 없으면 첫 기준 (0 없음 · 1 옅음 · 2 짙음 · 3 정점)
  const fxCrit = crits.find((c) => /각성/.test(c.label)) || top;
  const fxLv = fxCrit && fxCrit.score > 0 ? (fxCrit.score < 0.34 ? 1 : fxCrit.score < 0.67 ? 2 : 3) : 0;
  const stars = top ? Math.max(1, Math.round(top.score * 5)) : 0;
  // 정보 상자 (사진 + 표)
  const forms = [];
  if (slots) {
    const add = (r, label) => { const im = r.full || r.face; if (im) forms.push({ label, im }); };
    add(slots.base, /^(평소|기본)$/.test(slots.base.name) ? '평소' : slots.base.name);
    if (slots.battle) add(slots.battle, '⚔ ' + (slots.battle.name.replace(/^(전투|변신)[·\s]*(변신)?\s*[:：]?\s*/, '') || '전투'));
    // ⏳ 시기로 옮겨 간 '성장: …' 복장은 시기 칩에서만 보여요 (작가 전용 시기가 복장 칩으로 새지 않게)
    const stageOut = new Set(l ? stagesOf(l).map((st) => st.fromOutfit).filter(Boolean) : []);
    slots.extra.filter((r) => !stageOut.has(r.name)).forEach((r) => add(r, (isBattleName(r.name) ? '⚔ ' : '') + r.name.replace(/^(전투|변신)[·\s]*(변신)?\s*[:：]?\s*/, '')));
  } else pics.slice(0, 6).forEach((im, i) => forms.push({ label: i ? `그림 ${i + 1}` : '대표', im }));
  const zoomList = slots ? slots.pics : pics;
  const photo = h('div', { class: 'wk-photo' });
  const formBar = h('div', { class: 'wk-forms' });
  const showForm = (i) => {
    const f = forms[i];
    photo.replaceChildren(f ? h('img', { src: blobUrl(f.im), alt: f.label, onclick: () => zoomImage(zoomList, Math.max(0, zoomList.indexOf(f.im))) }) : h('div', { class: 'wk-nopic' }, ch1(name)));
    [...formBar.children].forEach((x, k) => x.classList.toggle('on', k === i));
  };
  if (forms.length > 1) forms.forEach((f, i) => formBar.append(h('button', { onclick: () => showForm(i) }, f.label)));
  const infoRows = [];
  const usedInfo = new Set();
  const kindTag = l ? KINDS[kindOf(l)] || '설정' : '주인공';
  for (const k of WK_INFO) { const e = parsed.kv.find((x) => x.k === k && x.v && x.v.length <= 30); if (e) { infoRows.push([k, e.v]); usedInfo.add(e); } else if (k === '분류') infoRows.push([k, kindTag]); }
  const pathOf = new Map(groupTree(b).map((t) => [t.g.id, t.path]));
  const where = l && pathOf.get(parentOf(l));
  const isPerson = !!l && kindOf(l) === 'person';
  const nowBar = h('div', { class: 'wk-stages' });
  const info = h('aside', { class: 'wk-info' + (stars >= 4 ? ' glow' : ''), 'data-fx': fxLv, style: top ? { '--rar': top.row.color } : {} },
    h('div', { class: 'wk-info-h' }, top ? h('span', { class: 'wk-hex', title: `${top.label} ${top.rowName}`, style: { fontSize: Math.max(11, 18 - Math.max(0, [...top.rowName].length - 3) * 0.9).toFixed(1) + 'px' } }, top.rowName) : '', name, top ? h('span', { class: 'wk-stars', title: `${top.label} ${top.rowName}` }, '★'.repeat(stars) + '☆'.repeat(5 - stars)) : ''),
    nowBar, photo, formBar,
    h('table', { class: 'wk-table' }, h('tbody', {},
      infoRows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, link(v)))),
      where ? h('tr', {}, h('th', {}, '묶음'), h('td', {}, where)) : '',
      crits.map((c) => h('tr', {}, h('th', {}, c.label), h('td', {}, h('span', { class: 'wk-badge', style: { background: c.row.color } }, c.rowName), c.note ? h('small', {}, ' ' + c.note) : ''))))),
    crits.length ? h('div', { class: 'wk-stats' }, crits.map((c) => h('div', { class: 'wk-stat', title: c.rowName }, h('span', {}, c.label), h('div', { class: 'wk-bar' }, h('i', { style: { '--c': c.row.color, width: Math.round(8 + c.score * 92) + '%' } })), h('b', {}, c.rowName)))) : '',
    crits.length >= 3 ? h('div', { class: 'wk-radar-box' }, wikiRadar(crits), h('small', {}, '티어표 순위로 그린 모양이에요')) : '');
  showForm(0);
  // 본문 구역
  const secs = [];
  const taken = new Set([...usedInfo]);
  // 능력 글이 한 덩어리뿐이어도 카드로: "[몸이 달라지는 쪽] …" · "[저울] … [붉은 눈] …" · "없음. 대신 …"
  const abilFallback = (e) => {
    if ((e.subs || []).length || !e.v) return null;
    const cards = abilSplit(e.v);
    return h('div', { class: 'wk-abil' }, h('div', { class: 'wk-cards' + (cards.length === 1 ? ' one' : '') }, cards.map((c) => { const sk = c.none ? null : skillOfLore(b, l, c.k); return h('div', { class: 'wk-ac' + (c.none ? ' none' : '') + (sk ? ' ln' : ''), role: sk ? 'link' : null, tabindex: sk ? 0 : null, title: sk ? '도감 스킬 카드 보기' : null, onclick: sk ? () => go({ __item: sk, name: sk.name }) : null }, abilIcon(c.k, c.d, { kind: c.kind }), h('div', {}, h('b', {}, c.k, sk ? h('small', { class: 'itag' }, ' ✨ 스킬') : ''), c.d ? h('div', {}, link(c.d)) : '', sk && showMst(sk) ? SK.masteryEl(h, skillMst(sk, l ? l.name : '')) : '')); })));
  };
  const abil = (e) => abilFallback(e) || h('div', { class: 'wk-abil' },
    e.v && !/^\[.*\]$/.test(e.v) ? h('p', { class: 'wk-lead' }, link(e.v)) : (e.v ? h('div', { class: 'wk-sub' }, e.v.replace(/^\[|\]$/g, '')) : ''),
    e.subs.filter((s) => SUB_NOTE.test(s.k)).map((s) => h('div', { class: 'wk-call ' + (/약점|한계/.test(s.k) ? 'weak' : 'danger') }, h('b', {}, (/약점|한계/.test(s.k) ? '⚠ ' : '☠ ') + s.k), h('div', {}, link(s.v)))),
    e.subs.filter((s) => !SUB_NOTE.test(s.k)).length ? h('div', { class: 'wk-cards' }, e.subs.filter((s) => !SUB_NOTE.test(s.k)).map((s) => (() => { const gm = (s.k + ' ' + s.v).match(/(?:등급\s*[:：]?\s*|\b)([SABCDEF])\s*(?:급|등급)|등급\s*[:：]?\s*([SABCDEF])\b/); const g = gm && (gm[1] || gm[2]); const sk = skillOfLore(b, l, s.k); return h('div', { class: 'wk-ac' + (g ? ' g-' + g.toLowerCase() : '') + (sk ? ' ln' : ''), role: sk ? 'link' : null, tabindex: sk ? 0 : null, title: sk ? '도감 스킬 카드 보기' : null, onclick: sk ? () => go({ __item: sk, name: sk.name }) : null }, g ? h('span', { class: 'wk-g' }, g) : '', abilIcon(s.k, s.v), h('div', {}, h('b', {}, s.k, sk ? h('small', { class: 'itag' }, ' ✨ 스킬') : ''), h('div', {}, link(s.v)), sk && showMst(sk) ? SK.masteryEl(h, skillMst(sk, l.name)) : '')); })())) : '');
  const kvBlock = (e) => {
    if (e.k === '약점') return h('div', { class: 'wk-call weak' }, h('b', {}, '⚠ 약점'), h('div', {}, link(e.v)));
    if (e.k === '위험도') return h('div', { class: 'wk-call danger' }, h('b', {}, '☠ 위험도'), h('div', {}, link(e.v)));
    if (e.k === '사용 능력' || e.k === '능력' || e.subs.length) return h('div', {}, h('div', { class: 'pf-h' }, e.k), abil(e));
    const form = /^(전투|변신)/.test(e.k) ? ' form' : /^평소 모습/.test(e.k) ? ' calm' : '';
    return h('div', { class: 'wk-line' + form }, h('b', {}, (form === ' form' ? '⚔ ' : form ? '🧍 ' : '') + e.k), h('span', {}, link(e.v)));
  };
  for (const [title, keys] of WK_SEC) {
    const es = parsed.kv.filter((e) => !taken.has(e) && keys.includes(e.k));
    es.sort((x, y) => keys.indexOf(x.k) - keys.indexOf(y.k));
    es.forEach((e) => taken.add(e));
    const free = title === '개요' ? parsed.free : [];
    if (!es.length && !free.length && !(title === '외형' && board)) continue;
    secs.push({ title, el: h('div', {}, free.map(para), es.map(kvBlock), title === '외형' && board ? h('details', { class: 'wk-gallery' }, h('summary', {}, '🖼 그림 모아 보기 (얼굴·전신·복장별)'), board) : '') });
  }
  const mine = l ? itemsOf(b).list.filter((it) => !it.auto && (splitNames(it.owner).includes(l.name) || it.origin === l.name)) : [];
  if (mine.length) secs.push({ title: '장비·스킬', el: itemChips(b, mine, (it) => go({ __item: it, name: it.name })) });
  // 능력·장비(글)·장비·스킬(도감)을 한 구역으로 — 표시만 합쳐요 (데이터는 그대로)
  {
    const grp = secs.filter((x) => x.title === '능력' || x.title === '장비' || x.title === '장비·스킬');
    if (grp.length > 1) {
      const sub = (x) => (x.title === '능력' ? '✨ 능력' : x.title === '장비' ? '🗡 장비' : '📦 가진 장비·스킬');
      const merged = { title: '능력·장비·스킬', el: h('div', {}, grp.map((x) => h('div', { class: 'wk-merge' }, h('div', { class: 'pf-h' }, sub(x)), x.el))) };
      secs.splice(secs.indexOf(grp[0]), 1, merged);
      grp.slice(1).forEach((x) => secs.splice(secs.indexOf(x), 1));
    } else if (grp.length === 1 && grp[0].title === '장비·스킬') grp[0].title = '능력·장비·스킬';
  }
  if (parsed.rels.length) {
    const byName = new Map(mapLoreList(b).map((x) => [x.name, x]));
    secs.push({ title: '관계', el: h('div', { class: 'wk-rels' }, parsed.rels.map((r) => {
      const t = byName.get(r.name); const pic = t && picsOf(b, t)[0];
      return h('div', { class: 'wk-rel' + (t ? ' ln' : ''), onclick: t ? () => go(t) : null },
        pic ? sImg(pic, {}, 120) : h('span', { class: 'wk-rph' }, ch1(r.name)),
        h('div', {}, h('b', { class: t ? 'wl' : '' }, r.name), h('small', {}, link(r.text))));
    })) });
  }
  const rest = parsed.kv.filter((e) => !taken.has(e));
  if (rest.length) secs.push({ title: '기타', el: h('div', {}, rest.map(kvBlock)) });
  const hasAuthor = parsed.author.length > 0;
  const authorEl = h('div', { class: 'wk-author', hidden: !wikiAuthor }, parsed.author.map((a) => h('div', { class: 'wk-line' }, h('b', {}, '🔒 ' + a.k), h('span', {}, link(a.v)))));
  if (hasAuthor) secs.push({ title: '작가 전용', el: authorEl, author: true });
  // 📖 구역 접기: 제목을 누르면 접고 펼쳐요. 폰은 개요·외형만 펴 둔 채 시작 (PC는 다 펴 둠)
  const phoneNarrow = typeof window !== 'undefined' && window.innerWidth < 760;
  const secEls = secs.map((s, i) => {
    const sec = h('section', { class: 'wk-sec' + (s.author ? ' author' : '') + (phoneNarrow && i >= 2 ? ' shut' : ''), id: 'wk' + i, hidden: s.author && !wikiAuthor },
      h('h3', { class: 'wk-fold', role: 'button', tabindex: 0, onclick: () => sec.classList.toggle('shut') }, `${i + 1}. ${s.title}`), s.el);
    return sec;
  });
  authorEl.hidden = false;
  const openSec = (i) => { secEls[i].classList.remove('shut'); secEls[i].scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const toc = h('nav', { class: 'wk-toc' }, h('b', {}, '목차'), h('ol', {}, secs.map((s, i) => h('li', { class: s.author ? 'author' : '', hidden: s.author && !wikiAuthor }, h('a', { onclick: () => openSec(i) }, `${i + 1}. ${s.title}`)))));
  // 📋 맨 위 한눈 요약: 한 줄 요약 · 관계 칩 · 주요 스킬 숙련도 (있는 것만)
  const oneLine = (() => { const t = parsed.free[0] || (parsed.kv.find((e) => e.k === '사정' || e.k === '성격') || {}).v || ''; const f = plain(t).split(/(?<=[.!?。다요])\s/)[0] || ''; return f.length > 2 ? clip(f, 90) : ''; })();
  const byNameAll = new Map(mapLoreList(b).map((x) => [x.name, x]));
  const relChips = parsed.rels.slice(0, 6).map((r) => { const t = byNameAll.get(r.name); const pic = t && picsOf(b, t)[0]; const tag = (r.text.split(/[.,，。]|\s-\s/)[0] || '').trim(); return h('button', { class: 'wk-rchip', disabled: !t, onclick: t ? () => go(t) : null }, pic ? sImg(pic, {}, 60) : h('i', {}, r.name.slice(0, 1)), r.name, tag ? h('small', {}, ' · ' + clip(tag, 8)) : ''); });
  const topSk = l ? itemsOf(b).list.filter((it) => !it.auto && showMst(it) && (splitNames(it.owner).includes(l.name) || it.origin === l.name)).slice(0, 4) : [];
  const statusEl = (oneLine || relChips.length || topSk.length) ? h('div', { class: 'wk-status' },
    oneLine ? h('div', { class: 'wk-one' }, '💬 ', link(oneLine)) : '',
    relChips.length ? h('div', { class: 'wk-rchips' }, relChips) : '',
    topSk.length ? h('div', { class: 'wk-topsk' }, h('div', { class: 'wk-sth' }, '주요 스킬 숙련도'), topSk.map((sk) => h('div', { class: 'wk-sk', role: 'link', tabindex: 0, onclick: () => go({ __item: sk, name: sk.name }) }, h('b', {}, sk.name), SK.masteryEl(h, skillMst(sk, l.name))))) : '') : '';
  // 🔠 읽기 도구: 글자 크기 · 줄 간격 · 전부 펼치기/접기 (이 기기에 기억)
  const rdKey = 'wkRead'; let rd = { z: 0, loose: false }; try { rd = { ...rd, ...JSON.parse(localStorage.getItem(rdKey) || '{}') }; } catch {}
  const ZOOM = [0.9, 1, 1.12, 1.25, 1.4];
  const applyRd = () => { article.style.zoom = ZOOM[rd.z + 1] || 1; article.classList.toggle('loose', !!rd.loose); try { localStorage.setItem(rdKey, JSON.stringify(rd)); } catch {} };
  const rdBar = h('div', { class: 'wk-rd' }, h('span', {}, '글자'),
    h('button', { title: '글자 작게', onclick: () => { rd.z = Math.max(-1, rd.z - 1); applyRd(); } }, '가−'),
    h('button', { title: '글자 크게', onclick: () => { rd.z = Math.min(3, rd.z + 1); applyRd(); } }, '가+'),
    h('button', { title: '줄 간격', onclick: () => { rd.loose = !rd.loose; applyRd(); } }, '줄간격'),
    h('button', { class: 'grow', onclick: (e) => { const shut = secEls.some((x) => !x.hidden && x.classList.contains('shut')); secEls.forEach((x) => x.classList.toggle('shut', !shut)); e.target.textContent = shut ? '전부 접기' : '전부 펼치기'; } }, secEls.some((x) => x.classList.contains('shut')) ? '전부 펼치기' : '전부 접기'));
  const sync = () => { secs.forEach((s, i) => { if (s.author) { secEls[i].hidden = !wikiAuthor; toc.querySelectorAll('li')[i].hidden = !wikiAuthor; } }); if (tog && tog.nodeType) tog.textContent = wikiAuthor ? '🔒 작가 전용 숨기기' : '🔓 작가 전용 보기'; paintStage(); };
  const tog = hasAuthor || stagesOf(l).some((x) => x.secret) ? h('button', { class: 'btn small', onclick: () => { wikiAuthor = !wikiAuthor; sync(); } }, '') : '';
  const kw = l && l.keys.length ? h('p', { class: 'hint wk-keys' }, '불러오는 키: ' + l.keys.join(', ')) : '';
  const titleEl = h('div', { class: 'wk-title' }, h('h1', {}, name), h('span', { class: 'tag k-' + (l ? kindOf(l) : 'person') }, kindTag), tog);
  const article = h('article', { class: 'wk-art' }, titleEl, statusEl, secEls.length > 2 ? rdBar : '', toc,
    secEls.length ? secEls : h('p', { class: 'hint' }, '아직 적힌 글이 없어요. ✎ 글 고치기에서 써 보세요.'), kw);
  const wrap = h('div', { class: 'wk-wrap', 'data-fx': fxLv }, info, article);
  applyRd();
  // ⏳ 시기 칩: 지난 시기 · 지금 · 앞으로. 옆으로 밀어도 넘어가요
  let curStage = opts.stage || null;
  const stageBar = () => {
    const list = stageList(l, wikiAuthor);
    if (list.length < 2) return state.viewOnly ? '' : h('div', { class: 'wk-stages' }, h('button', { class: 'add', title: '나이·시간에 따라 달라진 모습과 프로필', onclick: () => stagesSheet(l, { onDone: paintStage }) }, stagesOf(l).length ? '⏳ 시기 (🔓 작가 전용 보기)' : '⏳ 시기 + 만들기'));
    return h('div', { class: 'wk-stages' }, h('span', { class: 'lbl' }, '⏳'), list.map((st) => h('button', { class: (st ? st.id : null) === curStage ? 'on' : '', onclick: () => { curStage = st ? st.id : null; paintStage(); } }, st ? (st.secret ? '🔒 ' : '') + st.label + ageChip(st.age) : '지금' + (baseAgeOf(l) != null ? ` · ${baseAgeOf(l)}세 ${lifeStageOf(baseAgeOf(l))}` : ''))));
  };
  function paintStage() {
    if (!isPerson) return;
    const list = stageList(l, wikiAuthor);
    const st = curStage ? list.find((x) => x && x.id === curStage) : null;
    if (curStage && !st) curStage = null;
    if (!st) { nowBar.replaceChildren(stageBar()); if (tog && tog.nodeType) titleEl.append(tog); wrap.replaceChildren(info, article); return; }
    wrap.replaceChildren(...stageView({ b, l, name, st, link, bar: stageBar(), tog }));
  }
  if (isPerson) {
    let sx = 0, sy = 0, live = false;
    wrap.addEventListener('touchstart', (e) => { const t = e.touches[0]; live = e.touches.length === 1 && !e.target.closest('.wk-stages, .wk-forms, .pf-more, table, input, textarea'); sx = t.clientX; sy = t.clientY; }, { passive: true });
    wrap.addEventListener('touchend', (e) => {
      if (!live) return; live = false;
      const t = e.changedTouches[0]; const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      const list = stageList(l, wikiAuthor); if (list.length < 2) return;
      const i = list.findIndex((x) => (x ? x.id : null) === curStage);
      const j = Math.max(0, Math.min(list.length - 1, i + (dx < 0 ? 1 : -1)));
      if (j !== i) { curStage = list[j] ? list[j].id : null; paintStage(); wrap.closest('.sheet')?.scrollTo({ top: 0, behavior: 'smooth' }); }
    }, { passive: true });
  }
  const close = sheet(`📖 ${name}`,
    (opts.back !== undefined || opts.backFn) ? h('div', { class: 'row', style: { margin: '0 0 6px' } }, h('button', { class: 'btn small', onclick: () => { close(); if (opts.backFn) opts.backFn(); else profileSheet(opts.back === 'main' ? null : opts.back); } }, `‹ ${opts.backName || '돌아가기'}`)) : '',
    state.viewOnly ? playChgBox(l, pwHooks && l ? () => { close(); pwHooks.chg(l.name); } : null) : '',
    wrap,
    state.viewOnly ? h('p', { class: 'hint', style: { marginTop: '14px' } }, '📚 이 이야기 기준으로 보는 중이라 여기서는 못 고쳐요. 원본은 봇 화면에서 고쳐요.') : h('div', { class: 'row', style: { gap: '8px', marginTop: '14px', clear: 'both' } },
      h('button', { class: 'btn grow', onclick: () => { close(); if (l) loreSheet(l); else fieldSheet('description'); } }, '✎ 글 고치기'),
      h('button', { class: 'btn grow', onclick: () => { close(); lookSheet(l); } }, '🎨 외형·그리기'),
      isPerson ? h('button', { class: 'btn grow', onclick: () => stagesSheet(l, { focus: curStage, onDone: () => { if (curStage && !stagesOf(l).some((x) => x.id === curStage)) curStage = null; paintStage(); } }) }, '⏳ 시기') : ''));
  closeFn = close;
  sync();
  const sh = document.querySelector('.sheet-bg:last-of-type .sheet'); sh.classList.add('tall', 'wiki');
  return close;
}
// 👥 프로필 모아 보기: 그림이 있거나 인물인 항목을 큰 카드로
function profilesSheet() {
  const b = state.bot;
  const list = b.lore.filter((l) => !groupIdOf(l) && hasProfile(b, l));
  const tree = groupTree(b);
  const pathOf = new Map(tree.map((t) => [t.g.id, t.path]));
  const groups = new Map();
  for (const l of list) { const k = pathOf.get(parentOf(l)) || '묶음 없음'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); }
  const order = [...tree.map((t) => t.path), '묶음 없음'].filter((k) => groups.has(k));
  const card = (l) => { const pic = picsOf(b, l)[0]; return h('button', { class: 'pf-card', onclick: () => profileSheet(l) }, pic ? sImg(pic, {}, 360, { focus: true }) : h('div', { class: 'pf-noimg' }, '🎨'), h('b', {}, l.name || '(이름 없음)'), h('small', {}, clip(plain(l.content).replace(/^이름:.*$/m, ''), 34))); };
  sheet(`👥 프로필 ${list.length}`,
    h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn small', onclick: () => stagesBatchSheet() }, '⏳ 인물 시기 한꺼번에 만들기')),
    list.length ? order.map((k) => h('div', {}, h('div', { class: 'pf-h' }, k), h('div', { class: 'pf-grid' }, groups.get(k).map(card)))) : h('p', { class: 'hint' }, '인물이나 그림이 있는 항목이 아직 없어요.'));
  document.querySelector('.sheet-bg:last-of-type .sheet').classList.add('tall');
}
function nodeCard(l) {
  const lit = litBy(l, state.probe);
  const off = l.enabled === false;
  const cls = 'node' + (lit ? ' lit' : '') + (off ? ' off' : '') + (isAlways(l) && !off ? ' always' : '');
  const pic = picsOf(state.bot, l)[0];
  const prof = pic || kindOf(l) === 'person';
  // 인물·그림 있는 항목은 누르면 프로필(크게 보기), 나머지는 바로 고치기
  const pl = extOf(l).__play;
  return h('div', { class: cls + (pic ? ' haspic' : '') + (pl ? (pl.isNew ? ' pw-new' : ' pw-chg') : ''), onclick: (e) => { e.stopPropagation(); if (prof || state.viewOnly) profileSheet(l); else loreSheet(l); } },
    pic && sImg(pic, { class: 'npic' }, 200, { focus: true }),
    h('div', { class: 'nbody' },
      h('div', { class: 'row' }, h('span', { class: 'nn grow' }, l.name || '(이름 없음)'), h('span', { class: 'tag k-' + kindOf(l) }, KINDS[kindOf(l)] || '설정'),
        pl && h('span', { class: 'pw-badge' + (pl.isNew ? ' new' : '') }, pl.isNew ? '새로' : `바뀜 ${pl.list.length}`),
        prof && !state.viewOnly && h('button', { class: 'btn small nedit', title: '고치기', onclick: (e) => { e.stopPropagation(); loreSheet(l); } }, '✎')),
      h('div', { class: 'nk' }, isAlways(l) ? '언제나 활성화' : l.keys.length ? l.keys.join(', ') : '키 없음'),
      h('div', { class: 'nc' }, clip(plain(l.content), 70))),
  );
}

// ----- 💡 보드(예전 기능, 화면은 뺐어요): 저장된 관계 선은 "🔗 인물 관계" 로어북으로 계속 들어가요 -----
// 저장: b.board = { notes:[{id,text,x,y,color}], pos:{[로어북 id]:{x,y}}, links:[{id,a,b,label}] }
// 관계 선은 "🔗 인물 관계" 로어북으로 리스에도 들어가요(그 인물 이름이 나오면 켜짐).
const bidOf = (l) => (extOf(l).gongbang_bid ||= l.id);
const boardOf = (b) => { const bd = (b.board ||= {}); bd.notes ||= []; bd.pos ||= {}; bd.links ||= []; return bd; };
// 보드의 관계 선 → "🔗 인물 관계" 로어북 (그 인물 이름·키가 나오면 켜져요)
function syncLinksRule(b) {
  const bd = boardOf(b);
  const nameOfId = (id) => id === '@main' ? { name: b.name || '주인공', keys: [] } : (b.lore.find((l) => bidOf(l) === id) || null);
  const rows = bd.links.map((k) => ({ a: nameOfId(k.a), b: nameOfId(k.b), label: k.label })).filter((r) => r.a && r.b && r.a.name && r.b.name);
  const i = b.lore.findIndex((l) => extOf(l).gongbang_links_rule);
  if (!rows.length) { if (i >= 0) b.lore.splice(i, 1); return; }
  const l = i >= 0 ? b.lore[i] : (() => { const n = { ...newLore(), name: '🔗 인물 관계', order: 200 }; extOf(n).gongbang_links_rule = true; b.lore.push(n); return n; })();
  l.keys = [...new Set(rows.flatMap((r) => [r.a.name, r.b.name, ...(r.a.keys || []), ...(r.b.keys || [])]).filter(Boolean))];
  l.content = '[인물 관계]\n' + rows.map((r) => `- ${r.a.name} ↔ ${r.b.name}${r.label ? `: ${r.label}` : ''}`).join('\n');
  l.enabled = true;
}

// ----- 🗺 세계 지도 (실제 지구 땅 모양 위에 우리 앱 색으로) -----
// 봇 설정(로어북)의 장소·균열·출몰지·인물 거점: b.geo.lore[로어북 bid] = {lat,lng,zoom,q,where,kind,src:'ai'|'ai2'|'osm'|'manual'} 또는 {none:true}
// 이야기(플레이) 속 위치: p.mem.geo[장소 키] = {lat,lng,zoom,q,label,src} ← p.mem.cast[이름].where · p.mem.sites[이름].where · p.mem.trail[이름]
const geoOf = (b) => { const g = (b.geo ||= {}); g.lore ||= {}; return g; };
const mapLoreList = (b) => b.lore.filter((l) => !groupIdOf(l) && l.name && !Object.keys(extOf(l)).some((k) => /^gongbang_.*_rule$/.test(k)) && !/^(🔗|🎬|🧍|\[기록\]|공방 )/.test(l.name));
const LORE_KIND_SUB = { person: '인물 · 설정상 거점', place: '장소', portal: '균열·관문', danger: '출몰 · 서식지', faction: '세력 본부', event: '사건 장소' };
function mapImgOf(b, name) {
  const im = faceRef(b, name) || (name === b.name ? faceRef(b, name, { main: true }) : null) || (b.images || []).find((x) => x.who === name && !x.stage && x.blob && x.blob.size > 0);
  return im ? blobUrl(im) : '';
}
function loreMapItems(b, { people = true } = {}) {
  const g = geoOf(b); const out = [];
  for (const l of mapLoreList(b)) {
    const x = g.lore[bidOf(l)];
    if (!x || x.none || (!people && x.kind === 'person')) continue;
    out.push({ id: 'L:' + bidOf(l), kind: x.kind || 'place', name: l.name, img: mapImgOf(b, l.name), geo: hasGeo(x) ? x : null, where: x.where || '', sub: LORE_KIND_SUB[x.kind] || '',
      lines: [['📘 설정', clip(plain(l.content), 160)]],
      actions: [{ label: '📘 로어북 열기', fn: () => loreSheet(l) }] });
  }
  return out;
}
const loreTodo = (b) => { const g = geoOf(b); return mapLoreList(b).filter((l) => geoStale(b, g.lore[bidOf(l)])); };
const lorePending = (b) => loreTodo(b).length;
// ---- 지구 밖 세계 지도 (b.geo.worlds) ----
const worldsOf = (b) => (geoOf(b).worlds ||= []);
const worldByName = (b, name) => { const n = String(name || '').trim(); if (!n) return null; const ws = worldsOf(b); return ws.find((w) => w.name === n) || ws.find((w) => n.includes(w.name) || w.name.includes(n)) || null; };
// 다시 찾아야 하는 위치: 없음 · 세계 지도 전에 '못 놓음'으로 남은 것 · 그 세계 지도가 새로 생긴 것
function geoStale(b, x) {
  if (!x) return true;
  if (x.src === 'manual' || !x.none) return false;
  if (!x.v) return true;
  const w = x.worldHint && worldByName(b, x.worldHint);
  return !!(w && x.wtry !== w.id + ':' + (w.gen || 0));
}
// AI가 준 위치 하나 → 지구 좌표 / 세계 지도 좌표 / 못 놓음
function geoFromAI(b, r, base) {
  if (r && r.real !== false && hasGeo(r)) return { ...base, lat: +r.lat, lng: +r.lng, zoom: +r.zoom || 10, src: 'ai' };
  const name = r && typeof r.world === 'string' && r.world !== 'fictional' && r.world !== 'earth' ? r.world.trim().slice(0, 30) : '';
  const w = name && worldByName(b, name);
  if (w && Number.isFinite(+r.x) && Number.isFinite(+r.y)) {
    const x = Math.max(4, Math.min(96, +r.x)), y = Math.max(4, Math.min(96, +r.y));
    return { ...base, ...wxy2ll(x, y), x, y, world: w.id, zoom: 5, src: 'aiw' };
  }
  return { none: true, v: 2, label: base.label, worldHint: name || undefined, wtry: w ? w.id + ':' + (w.gen || 0) : undefined };
}
const worldsPromptPart = (b) => { const ws = worldsOf(b); return `[지구 밖 세계]${GEO_WORLDS_RULE}${ws.length ? '\n\n' + worldsBrief(ws) : ''}\n- JSON 맨 위에 "worlds": [이 설정에 나오는 지구 밖 세계 이름들] 도 적어(없으면 []).`; };
const noteWorldNames = (b, j) => { if (!Array.isArray(j.worlds)) return; const g = geoOf(b); const set = new Set(g.worldNames || []); for (const n of j.worlds) if (typeof n === 'string' && n.trim() && n.length <= 30) set.add(n.trim()); g.worldNames = [...set].slice(0, 20); };
// 지도가 아직 없는 세계: 이름과 기다리는 핀 수
function worldHints(b, extra = []) {
  const cnt = new Map();
  for (const n of geoOf(b).worldNames || []) cnt.set(n, 0);
  for (const x of [...Object.values(geoOf(b).lore), ...extra]) if (x && x.none && x.worldHint) cnt.set(x.worldHint, (cnt.get(x.worldHint) || 0) + 1);
  return [...cnt].filter(([n]) => !worldByName(b, n)).map(([name, count]) => ({ name, count })).sort((a, c) => c.count - a.count);
}
const WORLD_TYPES = ['continent', 'island', 'sea', 'lake', 'mountains', 'forest', 'crystal', 'desert', 'ice', 'waste', 'city', 'village', 'tower', 'ruin', 'portal', 'landmark'];
async function genWorld(b, name, old) {
  const words = [name, ...(old ? (old.regions || []).map((r) => r.name) : [])];
  const rel = b.lore.filter((l) => l.name && !/^(🔗|🎬|🧍|\[기록\]|공방 )/.test(l.name)).map((l) => {
    const t = `${l.name} ${plain(l.content)}`; const hit = t.includes(name) ? 3 : words.some((w) => w && w.length > 1 && t.includes(w)) ? 1 : 0; return { l, hit };
  }).filter((x) => x.hit).sort((a, c) => c.hit - a.hit).slice(0, 30);
  const prompt = [`지을 세계: ${name}`, `봇: ${b.name || ''}`, `봇 설정 요약: ${clip(b.scenario || b.description, 1200)}`,
    rel.length && `이 세계와 관련된 로어북:\n${rel.map(({ l }) => `- ${l.name}: ${clip(plain(l.content), 320)}`).join('\n')}`,
    old && `전에 지은 지도(이름은 되도록 유지하고 모양·배치는 더 좋게): ${(old.regions || []).map((r) => `${r.name}[${r.type}]`).join(', ')}`].filter(Boolean).join('\n\n');
  const j = await ai.chatJson(state.settings, WORLD_GEN_SYSTEM, prompt, { maxTokens: 7000 });
  const num = (v, d, lo, hi) => { const n = +v; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const regions = (Array.isArray(j.regions) ? j.regions : []).filter((r) => r && r.name && WORLD_TYPES.includes(r.type)).slice(0, 48)
    .map((r) => ({ name: String(r.name).slice(0, 20), type: r.type, x: num(r.x, 50, 2, 98), y: num(r.y, 50, 2, 98), w: num(r.w, 6, 1, 40), h: num(r.h, 5, 1, 40), desc: String(r.desc || '').slice(0, 60) }));
  if (!regions.some((r) => r.type === 'continent' || r.type === 'island')) throw new Error('AI가 땅을 그리지 않았어요. 다시 해 주세요');
  const rivers = (Array.isArray(j.rivers) ? j.rivers : []).slice(0, 6).map((r) => ({ name: String(r.name || '').slice(0, 20), path: (Array.isArray(r.path) ? r.path : []).filter((q) => Array.isArray(q)).slice(0, 8).map(([x, y]) => [num(x, 50, 0, 100), num(y, 50, 0, 100)]) })).filter((r) => r.path.length >= 2);
  return { name: old ? old.name : name.slice(0, 20), icon: String(j.icon || '🗺').slice(0, 4), blurb: String(j.blurb || '').slice(0, 60),
    palette: W_PALETTES.includes(j.palette) ? j.palette : 'lavender', sea: ['ocean', 'void', 'mist'].includes(j.sea) ? j.sea : 'ocean', seed: Math.floor(Math.random() * 1e9), regions, rivers };
}
// 지도 화면에 넘겨줄 세계 관련 기능. play 가 있으면 그 이야기의 장소도 같이 다시 놓아요.
function worldModel(b, { play, save } = {}) {
  const pgeo = () => (play && play.mem && play.mem.geo) || {};
  const unplace = (pred) => { // 그 세계에 AI가 놓은 핀을 다시 찾게
    const g = geoOf(b);
    for (const [k, x] of Object.entries(g.lore)) if (x && pred(x) && x.src !== 'manual') delete g.lore[k];
    for (const [k, x] of Object.entries(pgeo())) if (x && pred(x) && x.src !== 'manual') delete pgeo()[k];
  };
  const viewKey = 'gbWmWorld:' + b.id;
  return {
    worlds: () => worldsOf(b),
    worldHints: () => worldHints(b, Object.values(pgeo())),
    initialWorld: () => { const v = localStorage.getItem(viewKey); return v && (v === 'earth' || worldsOf(b).some((w) => w.id === v)) ? v : null; },
    onWorld: (id) => localStorage.setItem(viewKey, id),
    newWorld: async (name, note) => {
      const old = worldByName(b, name);
      if (old) return old.id;
      note(`✨ ${name} 지도를 짓는 중… (AI가 설정을 읽고 있어요)`);
      const w = { id: 'w' + Date.now().toString(36), ...(await genWorld(b, name)), gen: 1 };
      worldsOf(b).push(w);
      touch(); if (save) await save();
      return w.id;
    },
    worldAct: async (id, act, note = () => {}) => {
      const ws = worldsOf(b); const i = ws.findIndex((w) => w.id === id); if (i < 0) return;
      const w = ws[i];
      if (act === 'regen') { note(`↻ ${w.name} 지도를 다시 짓는 중…`); ws[i] = { ...w, ...(await genWorld(b, w.name, w)), id: w.id, gen: (w.gen || 0) + 1 }; unplace((x) => x.world === id); }
      if (act === 'color') { const k = W_PALETTES.indexOf(w.palette); ws[i] = { ...w, palette: W_PALETTES[(k + 1) % W_PALETTES.length] }; }
      if (act === 'delete') { ws.splice(i, 1); for (const st of [geoOf(b).lore, pgeo()]) for (const [k, x] of Object.entries(st)) if (x && x.world === id) st[k] = { none: true, v: 2, label: x.label, worldHint: w.name }; }
      touch(); if (save) await save();
      return id;
    },
  };
}
// 거리·건물 수준으로 놓은 곳은 OpenStreetMap 검색으로 한 번 더 맞춰요 (한 번만)
async function refineGeo(store, note) {
  const fine = Object.entries(store).filter(([, x]) => x && x.src === 'ai' && (x.zoom || 0) >= 13 && x.q);
  let n = 0;
  for (const [k, x] of fine) { note(`📍 위치를 거리 수준으로 맞추는 중… ${++n}/${fine.length}`); const r = await osmRefine(x); store[k] = { ...x, ...r, src: r.src === 'osm' ? 'osm' : 'ai2' }; }
  return fine.length;
}
async function resolveLore(b, note = () => {}, update = () => {}) {
  const g = geoOf(b);
  const todo = loreTodo(b);
  for (let i = 0; i < todo.length; i += 50) {
    const part = todo.slice(i, i + 50);
    note(`📍 로어북에서 지도 위치 찾는 중… ${Math.min(i + 50, todo.length)}/${todo.length}`);
    const prompt = `봇: ${b.name || ''}\n봇 설정 요약: ${clip(b.scenario || b.description, 800)}\n\n${worldsPromptPart(b)}\n\n로어북 항목:\n${part.map((l, k) => `${k}. [${KINDS[kindOf(l)] || '설정'}] ${l.name}: ${clip(plain(l.content), 260)}`).join('\n')}`;
    const j = await ai.chatJson(state.settings, GEO_LORE_SYSTEM, prompt, { maxTokens: 6000 });
    if (j.world === 'fictional' || j.world === 'earth') g.world = j.world;
    noteWorldNames(b, j);
    const got = new Map((Array.isArray(j.items) ? j.items : []).map((x) => [+x.i, x]));
    // AI 답에 위치가 하나도 없으면(빈 답·다른 모양) '못 놓음'으로 굳히지 않아요. 굳히면 다시 안 찾게 돼서 핀이 영영 안 생겨요
    if (!got.size) throw new Error('AI가 위치를 하나도 안 알려 줬어요');
    part.forEach((l, k) => {
      const x = got.get(k);
      g.lore[bidOf(l)] = geoFromAI(b, x, x ? { q: String(x.q || '').slice(0, 80), where: String(x.where || '').slice(0, 40), kind: ['person', 'place', 'portal', 'danger', 'faction', 'event'].includes(x.kind) ? x.kind : 'place' } : {});
    });
    touch();
    update();
  }
  if (await refineGeo(g.lore, note)) { touch(); update(); }
}
const HURT_RE = /부상|다침|다쳤|골절|출혈|피투성|피범벅|기절|의식\s*(불명|없)|위독|중상|화상|상처|쓰러|탈진|혼수|중태/;
const DEAD_RE = /사망|죽었|죽음|숨졌|숨짐|전사|시신|유해/;
// 🌌 시간 연출: 사이트에 날짜(day)를 달아 지도 시간 슬라이더·균열 번짐·봉인석 깨짐에 써요
const SEAL_RE = /봉인석|봉인\s*(?:구|비|탑)/, BROKEN_RE = /깨(?:졌|짐|진|지)|부서|파괴|무너|금이\s*갔|균열이\s*생/;
function siteFx(name, s, kind) {
  const seal = SEAL_RE.test(name);
  const lastDay = dayOf(s.when);
  const day = s.day0 ?? lastDay;
  const broken = seal && BROKEN_RE.test(`${s.state || ''} ${s.note || ''}`);
  if (day == null && !seal && kind !== 'portal') return {};
  return { day: day ?? undefined, fx: { seal, rift: kind === 'portal' && !seal, brokenDay: broken ? (lastDay ?? day ?? 0) : null } };
}
const SITE_KINDS = ['portal', 'danger', 'battle', 'event'];
const SITE_SUB = { portal: '균열·관문', danger: '출몰', battle: '전투', event: '사건' };
// 아직 좌표가 없는 이야기 속 장소: [{where, who:[...]}]
function playGeoMissing(b, m) {
  m.geo ||= {};
  const ks = new Map();
  const add = (where, who) => { const k = geoKey(where); if (!k || !geoStale(b, m.geo[k])) return; if (!ks.has(k)) ks.set(k, { where, who: [] }); if (who) ks.get(k).who.push(who); };
  for (const [n, c] of Object.entries(m.cast || {})) add(c.where, n);
  for (const [n, s] of Object.entries(m.sites || {})) add(s.where, `${n}(${SITE_SUB[s.kind] || '사건'})`);
  for (const [n, t] of Object.entries(m.trail || {})) for (const x of t || []) add(x.where, n + '(전에)');
  return [...ks.values()];
}
async function resolvePlayPlaces(b, p, note = () => {}, update = async () => {}) {
  const m = p.mem; m.geo ||= {};
  const list = playGeoMissing(b, m);
  const known = Object.values(m.geo).filter((x) => hasGeo(x) && !x.world).slice(-15).map((x) => `${x.label || x.q}(${(+x.lat).toFixed(3)}, ${(+x.lng).toFixed(3)})`);
  for (let i = 0; i < list.length; i += 40) {
    const part = list.slice(i, i + 40);
    note(`📍 이야기 속 장소를 지도에서 찾는 중… ${Math.min(i + 40, list.length)}/${list.length}곳`);
    const prompt = [`봇: ${b.name || ''}`, `봇 설정 요약: ${clip(b.scenario || b.description, 800)}`, m.now && `지금 상황: ${clip(m.now, 500)}`,
      known.length && `이미 지도에 놓은 곳(같은 이야기 안이니 서로 맞게): ${known.join(', ')}`, worldsPromptPart(b),
      `장소:\n${part.map((x, k) => `${k}. ${x.where}${x.who.length ? ` — 여기 있는 것: ${x.who.slice(0, 5).join(', ')}` : ''}`).join('\n')}`].filter(Boolean).join('\n\n');
    const j = await ai.chatJson(state.settings, GEO_PLACES_SYSTEM, prompt, { maxTokens: 5000 });
    if (j.world === 'fictional' || j.world === 'earth') m.geoWorld = j.world;
    noteWorldNames(b, j);
    const got = new Map((Array.isArray(j.places) ? j.places : []).map((x) => [+x.i, x]));
    if (!got.size) throw new Error('AI가 위치를 하나도 안 알려 줬어요');
    part.forEach((x, k) => {
      const r = got.get(k);
      m.geo[geoKey(x.where)] = geoFromAI(b, r, { q: String((r && r.q) || '').slice(0, 80), label: String((r && r.label) || x.where).slice(0, 30) });
    });
    known.push(...part.map((x) => m.geo[geoKey(x.where)]).filter((x) => hasGeo(x) && !x.world).map((x) => `${x.label}(${(+x.lat).toFixed(3)}, ${(+x.lng).toFixed(3)})`));
  }
  await update();
  if (await refineGeo(m.geo, note)) await update();
}
// 이야기 한 개를 지도에 올리는 방법 (봇 작업판 탭과 ▶ 플레이 화면이 같이 써요)
function playMapModel(b, p, { save, onCast, head } = {}) {
  const m = p.mem; m.geo ||= {};
  const gAt = (where, name) => { const x = (where && m.geo[geoKey(where)]) || (name && m.geo['@' + name]) || null; return x && hasGeo(x) ? x : null; };
  const items = () => {
    const out = [];
    for (const [name, c] of Object.entries(m.cast || {})) {
      const lk = (m.looks || {})[name] || {};
      const trail = [];
      for (const t of (m.trail || {})[name] || []) { const x = gAt(t.where); if (x && !(trail.length && trail[trail.length - 1].lat === x.lat && trail[trail.length - 1].lng === x.lng)) trail.push({ lat: x.lat, lng: x.lng, world: x.world, where: t.where, when: t.when }); }
      out.push({ id: 'P:' + name, kind: 'person', name, img: mapImgOf(b, name), geo: gAt(c.where, name), where: c.where || '', sub: c.depth || '',
        state: DEAD_RE.test(c.state || '') ? 'dead' : HURT_RE.test(c.state || '') ? 'hurt' : '', trail,
        lines: [['🎯 하는 일', c.doing], ['🩹 상태', c.state], ['👕 옷차림', lk.outfit && lk.outfit.ko], ['⚡ 변신·전투', lk.form && lk.form.ko], ['🕰 마지막', cw(c.when)]],
        actions: onCast ? [{ label: '👥 근황 전체', fn: () => onCast(name) }] : [] });
    }
    for (const [name, s] of Object.entries(m.sites || {})) {
      const kind = SITE_KINDS.includes(s.kind) ? s.kind : 'event';
      out.push({ id: 'S:' + name, kind, name, img: kind === 'danger' ? mapImgOf(b, name) : '', geo: gAt(s.where), where: s.where || '', sub: [SITE_SUB[kind], s.state].filter(Boolean).join(' · '),
        dim: /닫힘|닫혔|소멸|토벌|정리됨|끝남|사라짐/.test(s.state || ''), lines: [['📝 무슨 일', s.note], ['🕰 언제', cw(s.when)]],
        ...siteFx(name, s, kind) });
    }
    // 봇 설정에 있는 장소·균열·출몰지도 같이 (인물 거점은 빼요: 이야기 속 지금 위치가 따로 있어요)
    const names = new Set(out.map((x) => x.name));
    for (const it of loreMapItems(b, { people: false })) if (!names.has(it.name)) out.push({ ...it, sub: [it.sub, '봇 설정'].filter(Boolean).join(' · ') });
    return out;
  };
  return {
    items, head, ...worldModel(b, { play: p, save }),
    when: () => m.when || '',
    today: () => dayOf(m.when),
    pending: () => playGeoMissing(b, m).length + lorePending(b),
    fictional: () => (m.geoWorld || geoOf(b).world) === 'fictional',
    empty: () => '두 번 주고받을 때마다 기록하면서 인물이 있는 곳도 같이 적어요. 이야기가 진행되면 여기에 얼굴 핀이 나타나고, 움직이면 핀도 따라 움직여요.',
    resolve: async (note, update = () => {}) => { if (playGeoMissing(b, m).length) await resolvePlayPlaces(b, p, note, async () => { await save(); update(); }); if (lorePending(b)) await resolveLore(b, note, update); },
    setPin: async (it, g) => {
      if (it.id.startsWith('L:')) { const k = it.id.slice(2); geoOf(b).lore[k] = { ...(geoOf(b).lore[k] || {}), ...g, src: 'manual' }; touch(); return; }
      const key = it.where ? geoKey(it.where) : '@' + it.name;
      m.geo[key] = { ...(m.geo[key] || {}), ...g, none: false, label: it.where || it.name, src: 'manual' };
      await save();
    },
  };
}
// 봇 작업판의 🗺 지도 탭: 보기 = 📘 봇 설정(로어북) 또는 ▶ 이야기 하나
const wmTab = { botId: null, el: null, handle: null, view: '' };
function worldMapTab() {
  const b = state.bot;
  if (wmTab.botId !== b.id) {
    if (wmTab.handle) wmTab.handle.destroy();
    Object.assign(wmTab, { botId: b.id, el: null, handle: null, view: localStorage.getItem('gbWmView:' + b.id) || '' });
  }
  if (wmTab.el) { // 다시 그릴 때는 지도를 새로 만들지 않고 그대로 붙여요
    requestAnimationFrame(() => { const hd = wmTab.handle; if (hd && hd.map) { hd.map.resize(); hd.refresh(); } });
    return wmTab.el;
  }
  const host = h('div', { class: 'wm-intab' });
  wmTab.el = host;
  mountMapTab(b, host);
  wmIdleWatch();
  return host;
}
// 🗜 지도 탭을 떠난 지 1분이 넘으면 지도(WebGL·타일)를 내려놓아요. 폰에서 카드·플레이로 가도 지도가 메모리를 계속 쥐고 있었어요 (돌아오면 새로 그려요)
let wmIdleT = 0;
function wmIdleWatch() {
  if (wmIdleT) return;
  let away = 0;
  wmIdleT = setInterval(() => {
    if (!wmTab.el) { clearInterval(wmIdleT); wmIdleT = 0; return; }
    if (wmTab.el.isConnected) { away = 0; return; }
    if (++away < 4) return;
    try { if (wmTab.handle) wmTab.handle.destroy(); } catch {}
    wmTab.handle = null; wmTab.el = null; clearInterval(wmIdleT); wmIdleT = 0;
  }, 15000);
}
async function mountMapTab(b, host) {
  const plays = (await playList(b.id).catch(() => [])).filter((x) => !x.deleted);
  if (wmTab.view && !plays.some((x) => x.id === wmTab.view)) wmTab.view = '';
  const remount = () => { if (wmTab.handle) wmTab.handle.destroy(); wmTab.handle = null; mountMapTab(b, host); };
  const sel = h('select', { 'aria-label': '지도에 올릴 것', onchange: (e) => { wmTab.view = e.target.value; localStorage.setItem('gbWmView:' + b.id, wmTab.view); remount(); } },
    h('option', { value: '' }, '📘 봇 설정 (로어북)'),
    plays.map((x) => h('option', { value: x.id, selected: x.id === wmTab.view }, '▶ ' + x.title)));
  const redo = h('button', { class: 'btn small', title: '로어북에서 지도 위치를 다시 찾아요 (직접 옮긴 핀은 그대로)', onclick: () => {
    if (!confirm('로어북 항목들의 지도 위치를 다시 찾을까요? 직접 옮긴 핀은 그대로 둬요.')) return;
    const g = geoOf(b); for (const [k, x] of Object.entries(g.lore)) if (x.src !== 'manual') delete g.lore[k]; delete g.world; touch();
    if (wmTab.handle) { wmTab.handle.refresh(); wmTab.handle.resolve(); }
  } }, '↻ 다시 찾기');
  const head = h('div', { class: 'wm-view' }, '보기', sel, !wmTab.view ? redo : '');
  let model;
  if (wmTab.view) {
    const p = await playLoad(plays.find((x) => x.id === wmTab.view)).catch(() => null);
    if (!p) { toast('이야기를 열지 못했어요. 봇 설정 지도로 보여 드릴게요', 5000); wmTab.view = ''; return remount(); }
    p.mem ||= newMem();
    model = playMapModel(b, p, { save: () => playSave(p), head });
  } else {
    model = {
      items: () => loreMapItems(b), head, ...worldModel(b),
      pending: () => lorePending(b), resolve: (note, update) => resolveLore(b, note, update),
      fictional: () => geoOf(b).world === 'fictional',
      empty: () => '로어북에 지구 위의 장소·인물·균열이 생기면 여기에 핀으로 나타나요.',
      setPin: async (it, g) => { const k = it.id.slice(2); geoOf(b).lore[k] = { ...(geoOf(b).lore[k] || {}), ...g, src: 'manual' }; touch(); },
    };
  }
  if (!host.isConnected && wmTab.el !== host) return;
  wmTab.handle = await mountWorldMap(host, model);
  if (wmTab.el !== host) { wmTab.handle.destroy(); wmTab.handle = null; }
}

// ---------- 시트 ----------
// 폰의 뒤로 가기·PC의 Esc 로 맨 위 창부터 닫아요 (창이 열려 있으면 방문 기록을 한 칸 쌓아 둬서 봇 화면을 떠나지 않게)
// ▶ 플레이 화면 안의 창은 플레이 화면이 따로 챙겨요.
const sheetBack = (() => {
  let pushed = false, stale = false, at = '';
  const open = () => document.querySelectorAll('.sheet-bg');
  const inPlay = () => document.body.classList.contains('inplay');
  new MutationObserver(() => {
    const n = open().length;
    if (n && !pushed && !inPlay()) { history.pushState({ gbSheet: 1 }, '', location.href); pushed = true; stale = false; at = location.href; }
    else if (!n && pushed) { pushed = false; stale = true; } // 버튼으로 닫으면 쌓아 둔 한 칸이 남아요 → 다음 뒤로 가기 때 건너뛰어요
  }).observe(document.body, { childList: true });
  window.addEventListener('popstate', () => {
    if (inPlay()) return;
    if (pushed) {
      pushed = false;
      const all = open();
      if (all.length) all[all.length - 1].remove();
      if (open().length) { history.pushState({ gbSheet: 1 }, '', location.href); pushed = true; at = location.href; }
      else stale = false;
      return;
    }
    if (stale) { stale = false; if (location.href === at) history.back(); } // 아무 일도 안 일어나는 뒤로 가기를 한 번 더 눌러 줘요
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || inPlay()) return;
    const all = open();
    if (all.length) { e.preventDefault(); all[all.length - 1].remove(); }
  });
})();
function sheet(title, ...body) {
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } });
  const close = () => { bg.remove(); };
  bg.append(h('div', { class: 'sheet' }, h('div', { class: 'row sheet-h' }, h('h2', { class: 'grow' }, title), h('button', { class: 'btn small', onclick: close }, '닫기')), ...body));
  document.body.append(bg);
  return close;
}
function busy(btn, on, label) {
  if (on) ai.setTask(btn.textContent.trim().replace(/\s*…$/, ''));
  btn.disabled = on;
  btn.replaceChildren(...(on ? [h('span', { class: 'spin' }), ' 쓰는 중…'] : [label]));
}

// ----- AI 작업 중 창: 지금 무엇을 하는지, 몇 초째인지 보여요. 누르면 작업 기록 -----
const aiPanel = (() => {
  let el, timer, since = 0, hideT;
  const draw = () => {
    const A = ai.activity;
    const last = A.log[A.log.length - 1];
    if (!el) { el = h('div', { id: 'aipanel', class: 'aipanel', onclick: () => activitySheet() }); document.body.append(el); }
    clearTimeout(hideT);
    if (A.running > 0) {
      if (!since) since = Date.now();
      const sec = Math.round((Date.now() - since) / 1000);
      el.className = 'aipanel';
      el.replaceChildren(h('span', { class: 'spin' }), h('span', { class: 'aip-t' }, h('b', {}, (A.task || 'AI 작업') + ` · ${sec}초`), h('small', {}, A.live || (last ? last.text : '준비 중…'))),
        h('button', { class: 'aip-stop', onclick: (e) => { e.stopPropagation(); ai.stopAll(); } }, '⏹ 멈추기'));
      el.hidden = false;
      if (!timer) timer = setInterval(draw, 1000);
    } else {
      clearInterval(timer); timer = null;
      if (!since) return;
      const sec = Math.round((Date.now() - since) / 1000);
      since = 0;
      const bad = last && last.kind === 'error';
      const stop = last && last.kind === 'stop';
      el.className = 'aipanel ' + (bad ? 'bad' : stop ? '' : 'ok');
      el.replaceChildren(h('span', {}, bad ? '⚠️' : stop ? '⏹' : '✅'), h('span', { class: 'aip-t' }, h('b', {}, `${A.task || 'AI 작업'} · ${bad ? '실패' : stop ? '멈춤' : '끝'} (${sec}초)`), h('small', {}, bad ? last.text.replace(/^⚠️\s*/, '') + ' · 눌러서 기록 보기' : '눌러서 기록 보기')), h('button', { class: 'aip-x', title: '닫기', 'aria-label': '닫기', onclick: (e) => { e.stopPropagation(); clearTimeout(hideT); el.hidden = true; } }, '✕'));
      el.hidden = false;
      hideT = setTimeout(() => { el.hidden = true; }, bad ? 12000 : 4000); // 실패는 12초 뒤 알아서 닫혀요 (✕로 먼저 닫아도 돼요)
    }
  };
  ai.activity.listeners.add(draw);
  return { draw };
})();
function activitySheet() {
  const A = ai.activity;
  const tm = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const rows = [...A.log].reverse().slice(0, 120);
  sheet('🧾 AI 작업 기록',
    h('p', { class: 'hint' }, A.running ? `지금 ${A.running}개 하는 중이에요. 길게는 1~3분 걸릴 수 있어요.` : '최근 AI 작업이에요(새로고침하면 지워져요).'),
    rows.length ? h('div', { class: 'actlog' }, rows.map((r) => h('div', { class: 'act ' + r.kind }, h('span', { class: 'when' }, tm(r.t)), h('span', {}, (r.task ? `[${r.task}] ` : '') + r.text))))
      : h('p', { class: 'hint' }, '아직 기록이 없어요.'));
}
// 📅 이야기 달력: 설정에서 시작 날짜를 정하면 "D+3 밤" 이 "2015년 3월 15일(일) 밤" 으로 보여요
const cw = (w, o) => K.fmtWhen(K.calOf(state.bot), w, o);
const FIELDS = { name: '이름', description: '설명', personality: '성격 요약', scenario: '상황 설정', first_mes: '첫 메시지', mes_example: '대화 예시', system_prompt: '시스템 프롬프트', post_history_instructions: '마지막 지시', creator_notes: '제작자 메모' };
const HINTS = { description: '외모·성격·말투·배경·관계. {{char}}·{{user}} 쓸 수 있어요', mes_example: '<START>로 나눠요', system_prompt: '비우면 리스 기본값', creator_notes: '봇 소개글' };

function fieldSheet(key) {
  const b = state.bot;
  const single = key === 'name';
  const count = h('span', { class: 'count' }, `${(b[key] || '').length}자`);
  const input = single
    ? h('input', { type: 'text', value: b[key] || '', oninput: (e) => { b[key] = e.target.value; touch(); } })
    : h('textarea', { class: 'tall', value: b[key] || '', oninput: (e) => { b[key] = e.target.value; count.textContent = `${b[key].length}자`; touch(); } });
  const close = sheet(FIELDS[key], HINTS[key] && h('p', { class: 'hint' }, HINTS[key]), input,
    !single && h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn small ai', onclick: () => { close(); rewriteSheet(FIELDS[key], () => b[key], (v) => { b[key] = v; touch(); redraw(); }); } }, '✨ 다듬기'),
      h('div', { class: 'grow' }), count));
  onClose(redraw);
  setTimeout(() => input.focus(), 50);
}

function greetingSheet(i) {
  const b = state.bot;
  const ta = h('textarea', { class: 'tall', value: b.alternate_greetings[i] || '', oninput: (e) => { b.alternate_greetings[i] = e.target.value; touch(); } });
  const close = sheet(`다른 첫 메시지 ${i + 1}`, ta,
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn small ai', onclick: () => { close(); rewriteSheet('다른 첫 메시지', () => b.alternate_greetings[i], (v) => { b.alternate_greetings[i] = v; touch(); redraw(); }); } }, '✨ 다듬기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small danger', onclick: () => { const gone = b.alternate_greetings.splice(i, 1)[0]; touch(); close(); toast('첫 메시지를 지웠어요', 8000, ['↶ 되돌리기', () => { b.alternate_greetings.splice(Math.min(i, b.alternate_greetings.length), 0, gone); touch(); redraw(); }]); } }, '지우기')));
  onClose(redraw);
}

function groupOptions(cur) {
  const gs = groupTree(state.bot);
  return [h('option', { value: '', selected: !cur }, '묶음 없음'), ...gs.map(({ g, path }) => h('option', { value: g.id, selected: cur === g.id }, path)), h('option', { value: '__new' }, '+ 새 묶음…')];
}

function loreSheet(l) {
  const b = state.bot;
  const isNew = !l;
  if (isNew) { l = newLore(); l.ext.da_kind = 'setting'; b.lore.push(l); touch(); }
  const e = extOf(l);
  const gsel = h('select', { onchange: (ev) => {
    let v = ev.target.value;
    if (v === '__new') { const n = prompt('새 묶음 이름'); if (!n) { ev.target.value = parentOf(l) || ''; return; } v = addGroup(b, n).ext.da_folder.id; gsel.replaceChildren(...groupOptions(v)); }
    setParent(l, v || null); touch();
  } }, groupOptions(parentOf(l)));
  const placeBox = placeSection(l);
  placeBox.style.display = kindOf(l) === 'place' ? '' : 'none';
  const close = sheet(isNew ? '새 로어북' : '로어북',
    h('label', { class: 'f' }, '이름'),
    h('input', { type: 'text', value: l.name, placeholder: '예) 강운, 경복궁', oninput: (ev) => { l.name = ev.target.value; touch(); } }),
    h('div', { class: 'row two' },
      h('div', { class: 'grow' }, h('label', { class: 'f' }, '종류'), h('select', { onchange: (ev) => { e.da_kind = ev.target.value; placeBox.style.display = ev.target.value === 'place' ? '' : 'none'; touch(); } }, Object.entries(KINDS).map(([k, v]) => h('option', { value: k, selected: kindOf(l) === k }, v)))),
      h('div', { class: 'grow' }, h('label', { class: 'f' }, '묶음'), gsel)),
    h('label', { class: 'f' }, '활성화 키', h('small', {}, ' · 대화에 나오면 켜져요. 쉼표로 구분')),
    h('input', { type: 'text', value: l.keys.join(', '), oninput: (ev) => { l.keys = ev.target.value.split(',').map((s) => s.trim()).filter(Boolean); touch(); } }),
    h('label', { class: 'f' }, '프롬프트 (내용)'),
    h('textarea', { class: 'tall', value: l.content, oninput: (ev) => { l.content = ev.target.value; touch(); } }),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('label', {}, h('input', { type: 'checkbox', checked: l.constant, onchange: (ev) => { l.constant = ev.target.checked; touch(); } }), ' 언제나 활성화'),
      h('label', {}, h('input', { type: 'checkbox', checked: l.enabled !== false, onchange: (ev) => { l.enabled = ev.target.checked; touch(); } }), ' 켜짐'),
      h('label', {}, '배치 순서 ', h('input', { type: 'number', value: l.order, style: { width: '76px' }, oninput: (ev) => { l.order = Number(ev.target.value) || 0; touch(); } }))),
    placeBox,
    h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', { class: 'btn small', onclick: () => { close(); lookSheet(l); } }, '🎨 외형·의상 · 공방에서 그리기')),
    (e.da_rule || /\{\{#if|@@/.test(l.content)) && h('p', { class: 'hint' }, '더스크 규칙·장식(@@, {{#if}})이 들어 있는 항목이에요. 그 줄은 건드리지 않는 게 좋아요.'),
    h('div', { class: 'row', style: { marginTop: '12px' } },
      h('button', { class: 'btn small ai', onclick: () => { close(); rewriteSheet('로어북: ' + l.name, () => l.content, (v) => { l.content = v; touch(); redraw(); }); } }, '✨ 다듬기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small danger', onclick: () => { const at = b.lore.indexOf(l); if (at < 0) return; b.lore.splice(at, 1); touch(); close(); toast(`"${l.name || '이 항목'}"을 지웠어요`, 8000, ['↶ 되돌리기', () => { b.lore.splice(Math.min(at, b.lore.length), 0, l); touch(); redraw(); }]); } }, '지우기')),
  );
  onClose(() => { if (isNew && !l.name && !l.content && b.lore.includes(l)) { b.lore.splice(b.lore.indexOf(l), 1); touch(); } syncStoryRules(b); redraw(); });
}
// 🏞 장소 카드: 장소 로어북에 배경 태그를 적어 두면 📤 로 공방에 같이 가서 그 장소 배경이 매번 같게 그려져요
const placeOf = (l) => (extOf(l).gongbang_place ||= { tags: '' });
const placesFor = (b) => b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'place' && l.name && String((extOf(l).gongbang_place || {}).tags || '').trim());
function placeSection(l) {
  const pl = placeOf(l);
  const tags = h('textarea', { value: pl.tags, placeholder: '예: guild hall, indoors, wooden counter, quest board, chandelier, crowd', oninput: (ev) => { pl.tags = ev.target.value; touch(); } });
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 설명에서 배경 태그 뽑기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try {
      const j = await ai.chatJson(state.settings, ib.PLACE_SYSTEM, `세계관 요약: ${clip(state.bot.scenario || state.bot.description, 500)}\n\n장소: ${l.name}\n${plain(l.content)}`, { maxTokens: 800 });
      if (typeof j.tags === 'string' && j.tags.trim()) { pl.tags = j.tags.trim(); tags.value = pl.tags; touch(); toast('배경 태그를 채웠어요'); }
    } catch (err) { toast(err.message, 6000); }
    busy(aiBtn, false, '✨ 설명에서 배경 태그 뽑기');
  };
  return h('div', { class: 'card', style: { marginTop: '10px' } },
    h('div', { class: 'row' }, h('b', { class: 'grow' }, '🏞 삽화 배경'), aiBtn),
    tags,
    h('small', { class: 'hint' }, '리스 대화에 이 장소 이름·키가 나오거나 [장소: 이름] 표시가 있으면, 공방이 이 태그로 배경을 그려요. 📤 공방으로 보낼 때 같이 가요.'));
}
// 시기·장소 표시 규칙 로어북을 지금 연표·장소에 맞춰요
function syncStoryRules(b) {
  syncEraRule(b);
  syncLinksRule(b);
  const places = placesFor(b);
  const i = b.lore.findIndex((l) => extOf(l).gongbang_place_rule);
  if (!places.length) { if (i >= 0) b.lore.splice(i, 1); return; }
  const l = i >= 0 ? b.lore[i] : (() => { const n = { ...newLore(), name: '📍 장소 표시 규칙', constant: true, order: 998 }; extOf(n).gongbang_place_rule = true; b.lore.push(n); return n; })();
  l.content = ib.placeRuleText(places.map((x) => x.name), erasOf(b).filter((e) => e.name.trim()).length > 1);
  l.constant = true;
  l.enabled = true;
}

function newGroup() {
  const n = prompt('새 묶음 이름 (예: 궁궐 사람들, 장소)');
  if (!n) return;
  addGroup(state.bot, n);
  touch();
  redraw();
}

function groupSheet(g) {
  const b = state.bot;
  const l = g.l;
  const f = extOf(l).da_folder || (extOf(l).da_folder = { id: g.id, color: g.color, kind: g.kind });
  const close = sheet('묶음',
    h('label', { class: 'f' }, '이름'),
    h('input', { type: 'text', value: l.name, oninput: (ev) => { l.name = ev.target.value; touch(); } }),
    h('label', { class: 'f' }, '종류'),
    h('select', { onchange: (ev) => { f.kind = ev.target.value; touch(); } }, Object.entries(GKINDS).map(([k, v]) => h('option', { value: k, selected: f.kind === k }, v))),
    h('label', { class: 'f' }, '색'),
    h('div', { class: 'row' }, COLORS.map((c) => h('button', { class: 'swatch' + (f.color === c ? ' on' : ''), style: { background: c }, onclick: (ev) => { f.color = c; touch(); ev.currentTarget.parentNode.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on')); ev.currentTarget.classList.add('on'); } }))),
    h('label', { class: 'f' }, '어디 안에 둘까요'),
    h('select', { onchange: (ev) => { setParent(l, ev.target.value || null); touch(); } }, [h('option', { value: '' }, '맨 위'), ...(() => { const mine = groupDescendants(b, g.id); return groupTree(b).filter((t) => !mine.has(t.g.id)).map((t) => h('option', { value: t.g.id, selected: parentOf(l) === t.g.id }, t.path)); })()]),
    h('div', { class: 'row', style: { marginTop: '14px' } }, h('div', { class: 'grow' }),
      h('button', { class: 'btn small danger', onclick: () => {
        if (!confirm('묶음만 지우고 안의 항목은 한 칸 바깥으로 옮길까요?')) return;
        for (const x of b.lore) if (parentOf(x) === g.id) setParent(x, parentOf(l));
        b.lore.splice(b.lore.indexOf(l), 1); touch(); close();
      } }, '묶음 지우기')),
  );
  onClose(redraw);
}

// 📅 이야기 시작 날짜: D+0 이 언제인지 정해요. 이 날짜로 모든 D+n 이 달력 날짜로 바뀌어 보여요
function calSheet() {
  const b = state.bot;
  b.calendar = { ...K.DEFAULT_CAL, ...(b.calendar || {}) };
  const c = b.calendar;
  const prev = h('div', { class: 'hint', style: { margin: '8px 0' } });
  const sched = h('div', {});
  const paint = () => {
    const cc = K.calOf(b);
    const sc = cc ? scheduleOf(b) : [];
    sched.replaceChildren(...(sc.length ? [h('h3', {}, `📌 설정에 적힌 앞날 일정 ${sc.length}개`), h('p', { class: 'hint' }, '로어북·상황 설정에 "D+n"으로 적힌 앞으로의 큰 사건이에요. 플레이 중 그날이 되기 전에는 먼저 일어나지 않게 지켜져요.'), ...sc.slice(0, 60).map((x) => h('div', { class: 'hint', style: { margin: '4px 0' } }, h('b', {}, K.fmtDay(cc, x.day)), ` (D+${x.day}) · ${x.who ? x.who + ' — ' : ''}${x.text}`))] : []));
    prev.replaceChildren(cc ? h('div', {}, h('b', {}, `D+0 = ${K.fmtWhen(cc, `D+0 ${K.clock(cc.hour, cc.minute)}`, { keepD: false })}`), h('div', {}, `D+10 = ${K.fmtDay(cc, 10)} · D+100 = ${K.fmtDay(cc, 100)} · D+365 = ${K.fmtDay(cc, 365)}`)) : '꺼져 있어요. 켜면 아래 날짜가 D+0 이 돼요.');
  };
  const num = (key, label, min, max, w = '70px') => h('label', { class: 'f', style: { display: 'inline-flex', alignItems: 'center', gap: '4px', marginRight: '8px' } }, h('input', { type: 'number', min, max, value: c[key], style: { width: w }, oninput: (e) => { c[key] = +e.target.value; touch(); paint(); } }), label);
  sheet('📅 이야기 시작 날짜',
    h('p', { class: 'hint' }, '이야기가 시작하는 날(D+0)이 달력으로 언제인지 정해요. 정하면 연표·플레이·이야기 기록·위키·사건 기록에 "2015년 3월 15일(일) 밤"처럼 보이고, 플레이 중 Claude도 지금 날짜·요일·계절·밤낮·인물 나이를 이 달력으로 지켜요. 설정에 적힌 D+n 글자는 그대로 두고 달력 날짜만 덧붙여요.'),
    h('label', { class: 'f', style: { display: 'flex', gap: '8px', alignItems: 'center' } }, h('input', { type: 'checkbox', checked: !!c.on, onchange: (e) => { c.on = e.target.checked; touch(); paint(); } }), '달력 날짜 쓰기'),
    h('div', { style: { margin: '8px 0' } }, num('year', '년', 1, 9999, '84px'), num('month', '월', 1, 12), num('day', '일', 1, 31), num('hour', '시', 0, 23), num('minute', '분', 0, 59)),
    h('p', { class: 'hint' }, 'D+n 은 "시작한 날로부터 n번째 날"이에요. 몇 시에 시작했든 다음 날 0시가 되면 D+1이에요.'),
    prev, sched);
  paint();
  onClose(redraw);
}

const ILLUST_GUIDE_BASE = `[찐빠 방지 기본 문구]
- 글에 나오는 사람은 한 명도 빼지 말고 그려(다친 사람·아이·적 포함). 글에 없는 사람·동물은 그리지 마.
- 서 있는 사람과 쓰러진 사람의 자세를 섞지 마. 지키는 사람은 서 있어.
- 직업복·제복은 정확히(간호복은 스크럽, 군복은 전투복). 교복·세일러복으로 그리지 마.
- 아이·노인은 나이대 체형으로, 글에 적힌 옷 그대로.
- 괴물이 핵심인 장면은 괴물을 크게 가운데에, 사람은 작게.
- 한 사람이 손에 든 것은 글에 나온 것만, 하나씩.
- 시간·장소는 글 맨 앞 [시기][장소] 그대로.
- 끌려가거나 넘어지는 사람은 읽기 쉬운 자세로: 서서 발목이 잡힘, 한쪽 무릎 꿇음, 쓰러져 앉음. 거꾸로 서거나 몸이 꺾인 자세, 엉덩이·다리가 화면을 채우는 구도는 절대 그리지 마. 사람은 항상 얼굴이 보이게 전신이나 허리 위로.
- 물 장면은 knee-deep water, ripples, 인물 전신이 보이게. 물에 빠져도 얼굴은 물 위에.
- 여러 명이면 모두 같은 방·같은 조명. 한 사람 뒤만 흰 문·흰 배경이 되지 않게(문은 어두운 문으로).
- 인원수는 글 그대로: 한 명이면 한 명(solo), 여럿이면 각자 머리색·옷 색을 다르게. 군중은 멀리 흐리게만, 큰 얼굴로 끼어들지 못하게.
- 무기는 글에 나온 것만 한 사람에 하나씩, 어느 손인지. 총·창·칼 모두 두 자루로 그리지 마. 헬멧을 쓴 사람은 머리카락이 삐져나오지 않게.
- 낮이면 daytime·bright sunlight, 밤이면 night·dark sky 하나만. 실내·실외도 하나만.
- 동물은 네 발 짐승으로(사람 귀 소녀로 그리지 마), 사물은 사람 없이. 아이와 어른이 같이 나오면 키 차이를 분명히(아이는 어른 허리쯤).
- 사람과 괴물이 같이 나오면 둘을 따로 그려: 사람은 앞쪽 한쪽, 괴물은 반대쪽 멀리, 사이에 빈 공간. 괴물 다리·털·발톱 태그는 사람에게 붙이지 마. 가능하면 괴물도 한 명으로 세어 칸을 나눠 그려.
- 자세는 태그로 정확히: 공중에 뜬 = mid-air, feet off the ground, 바닥에 그림자. 뛰어오름 = leaping, airborne. 굳음 = frozen mid-motion. 기어감 = crawling on all fours.
- 합체 방지 네거티브: fusion, merged body, hybrid, human-monster hybrid, centaur, extra limbs, overlapping bodies.
- 새 찐빠를 발견하면 이 칸 맨 아래에 한 줄씩 쌓아 가: "어떤 장면에서 → 무엇이 이렇게 그려짐 → 이렇게 그려". 예) 체육관에서 → 아이와 괴물이 한 몸으로 합쳐짐 → 둘을 좌우로 떼고 사이에 빈 공간.`;
function illustGuideSheet() {
  const b = state.bot;
  const ta = h('textarea', { rows: 9, placeholder: '예) 모든 그림은 어두운 톤. 한도윤이 나오면 늘 헬멧을 벗은 모습. 괴물이 나오는 장면은 인물을 작게. 목욕·잠자리 장면은 그리지 마.', oninput: (e) => { b.illustGuide = e.target.value; touch(); } });
  ta.value = b.illustGuide || '';
  sheet('🎨 삽화 지침',
    h('p', { class: 'hint' }, '▶ 플레이에서 그림을 그릴 때 그림 감독 AI가 늘 읽는 이 봇만의 규칙이에요. 한국어로 편하게 적으면 돼요. 기본 구도 규칙(전투·괴물 등장·발밑·대화 등)과 부딪히면 여기 적은 게 먼저예요.'),
    ta,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn small primary', onclick: () => { ta.value = (ta.value ? ta.value.replace(/\s*$/, '\n') : '') + ILLUST_GUIDE_BASE; b.illustGuide = ta.value; touch(); } }, '＋ 찐빠 방지 기본 문구 넣기')),
    h('div', { class: 'row', style: { marginTop: '8px', gap: '6px', flexWrap: 'wrap' } },
      ['늘 같은 분위기: ', '이 인물은 늘: ', '이런 장면은 그리지 마: ', '괴물이 나오면: '].map((t) => h('button', { class: 'btn small', onclick: () => { ta.value = (ta.value ? ta.value.replace(/\s*$/, '\n') : '') + t; ta.focus(); b.illustGuide = ta.value; touch(); } }, '+ ' + t.replace(/: $/, '')))));
  onClose(redraw);
}

function tagsSheet() {
  const b = state.bot;
  sheet('태그 · 제작자 · 버전',
    h('label', { class: 'f' }, '태그', h('small', {}, ' · 쉼표로 구분')),
    h('input', { type: 'text', value: b.tags.join(', '), oninput: (e) => { b.tags = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); touch(); } }),
    h('label', { class: 'f' }, '제작자'),
    h('input', { type: 'text', value: b.creator, oninput: (e) => { b.creator = e.target.value; touch(); } }),
    h('label', { class: 'f' }, '버전'),
    h('input', { type: 'text', value: b.character_version, oninput: (e) => { b.character_version = e.target.value; touch(); } }));
  onClose(redraw);
}

// ----- 그림 -----
const IKIND = { icon: '대표', emotion: '감정', other: '기타' };
async function addImages() {
  const b = state.bot;
  const files = await pickFile('image/*', true);
  for (const f of files) {
    const ext = (f.name.split('.').pop() || 'png').toLowerCase();
    const kind = b.images.some((x) => x.kind === 'icon') ? 'emotion' : 'icon';
    b.images.push({ id: crypto.randomUUID(), kind, name: kind === 'icon' ? '대표' : f.name.replace(/\.[^.]+$/, ''), ext, blob: new Blob([await f.arrayBuffer()], { type: f.type || mimeOf(ext) }) });
  }
  if (files.length) { touch(); redraw(); }
}
function imagesSheet() {
  const b = state.bot;
  const grid = h('div', { class: 'imgs' });
  const draw = () => grid.replaceChildren(...b.images.map((im, i) => h('div', { class: 'imgcard' },
    h('img', { src: blobUrl(im), alt: im.name, loading: 'lazy' }),
    h('select', { onchange: (e) => { if (e.target.value === 'icon') b.images.forEach((o) => { if (o.kind === 'icon') o.kind = 'other'; }); im.kind = e.target.value; touch(); draw(); } }, Object.entries(IKIND).map(([k, v]) => h('option', { value: k, selected: im.kind === k }, v))),
    h('input', { type: 'text', value: im.name, placeholder: '이름 (예: 웃음)', oninput: (e) => { im.name = e.target.value; touch(); } }),
    im.who && h('button', { class: 'btn small' + (im.face ? ' primary' : ''), onclick: () => { setFace(im); draw(); } }, im.face ? '⭐ 얼굴 기준' : '☆ 얼굴 기준으로'),
    h('button', { class: 'btn small danger', onclick: () => { const gone = b.images.splice(i, 1)[0]; touch(); draw(); toast('그림을 지웠어요', 8000, ['↶ 되돌리기', () => { b.images.splice(Math.min(i, b.images.length), 0, gone); touch(); try { draw(); } catch {} redraw(); }]); } }, '지우기'))));
  draw();
  sheet('그림',
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: async () => { await addImages(); draw(); } }, '+ 그림 넣기'),
      h('button', { class: 'btn', onclick: () => pickPersonSheet() }, '🎨 공방에서 그리기')),
    h('p', { class: 'hint' }, '대표는 봇 프로필, 감정 그림은 이름(웃음·화남…)으로 리스 감정 표시에 쓰여요. 공방에서 그린 그림은 ☆를 누르면 그 인물(시기)의 얼굴 기준이 돼요: 다음 그림부터 그 그림을 보고 같은 얼굴로 그려요(한 번 더 누르면 풀려요). 📤 공방에 보내면 리스 삽화도 이 그림을 기준으로 얼굴을 맞춰요.'),
    grid);
  onClose(redraw);
}


// ---------- 공방: 인물 외형·의상과 그리기 ----------
// 주인공은 bot.look, 로어북 인물은 ext.gongbang_look 에 둬요 (charx에 같이 들어가요)
const charName = (target) => (target ? target.name : state.bot.name) || '이름 없음';
function lookOf(target) {
  if (target) return (extOf(target).gongbang_look ||= { appearance: '', outfits: [{ name: '평소', tags: '' }] });
  return (state.bot.look ||= { appearance: '', outfits: [{ name: '평소', tags: '' }] });
}
function pickPersonSheet() {
  const b = state.bot;
  const people = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person');
  const close = sheet('누구를 그릴까요?',
    h('div', { class: 'menu' },
      h('button', { onclick: () => { close(); drawAllSheet(); } }, h('b', {}, '🎨 모두 한 번에 그리기'), h('small', {}, '주인공·인물 전부의 프로필·표정을 한 번에 공방에')),
      h('button', { onclick: () => { close(); stagesBatchSheet(); } }, h('b', {}, '⏳ 인물 시기 한꺼번에 만들기'), h('small', {}, '어린 시절·어른·노년처럼 나이·시간에 따른 모습과 프로필을 시기 없는 인물만 AI로')),
      h('button', { onclick: () => { close(); assetCheckSheet(); } }, h('b', {}, '🧪 에셋 자동 검사'), h('small', {}, '빠진 그림·어긋난 그림을 찾아서 한 번에 다시 그리기')),
      h('button', { onclick: () => { close(); lookSheet(null); } }, h('b', {}, `${b.name || '주인공'} (봇)`), h('small', {}, '대표 그림·감정 그림')),
      people.map((l) => h('button', { onclick: () => { close(); lookSheet(l); } }, h('b', {}, l.name || '(이름 없음)'), h('small', {}, l.keys.join(', ')))),
      !people.length && h('p', { class: 'hint' }, '로어북에 종류가 "인물"인 항목이 있으면 여기 나와요.'),
      h('button', { onclick: () => { close(); illustSheet(); } }, h('b', {}, '📤 공방 삽화 봇으로 보내기'), h('small', {}, '리스 채팅에 삽화가 나오게 인물 정보를 공방에 넣어요'))));
}
// ----- ⏳ 시기(연표): 같은 인물이 시기마다 다르게 생겼을 때 -----
const erasOf = (b) => (b.eras ||= []);
function eraLookOf(look, era) {
  look.eras ||= {};
  return (look.eras[era.id] ||= { appearance: '', outfits: [{ name: '평소', tags: '' }] });
}
const eraHas = (look, era) => !!(look.eras && look.eras[era.id] && !look.eras[era.id].off && String(look.eras[era.id].appearance || '').trim());
// 시기가 둘 이상이면 봇에 '시기 표시 규칙' 로어북(언제나 활성화)을 넣고, 아니면 빼요
function syncEraRule(b) {
  const eras = erasOf(b).filter((e) => e.name.trim());
  const i = b.lore.findIndex((l) => extOf(l).gongbang_era_rule);
  if (eras.length < 2) { if (i >= 0) b.lore.splice(i, 1); return; }
  const l = i >= 0 ? b.lore[i] : (() => { const n = { ...newLore(), name: '⏳ 시기 표시 규칙', constant: true, order: 999 }; extOf(n).gongbang_era_rule = true; b.lore.push(n); return n; })();
  l.content = ib.eraRuleText(eras);
  l.constant = true;
  l.enabled = true;
}
function erasSheet() {
  const b = state.bot;
  const eras = erasOf(b);
  if (!eras.length) eras.push({ id: crypto.randomUUID(), name: '초기', note: '' });
  const list = h('div', {});
  const draw = () => list.replaceChildren(...eras.map((e, i) => h('div', { class: 'card' },
    h('div', { class: 'row' },
      h('b', {}, i === 0 ? '처음 ' : `${i + 1}. `),
      h('input', { type: 'text', class: 'grow', value: e.name, placeholder: '시기 이름 (예: 10년 후)', style: { flex: '1' }, oninput: (ev) => { e.name = ev.target.value.replace(/[\[\]:：]/g, '').slice(0, 30); touch(); } }),
      i > 0 && h('button', { class: 'btn small', onclick: () => { [eras[i - 1], eras[i]] = [eras[i], eras[i - 1]]; touch(); draw(); } }, '▲'),
      eras.length > 1 && h('button', { class: 'btn small danger', onclick: () => { if (confirm(`"${e.name}" 시기를 지울까요? 인물들의 이 시기 모습도 안 쓰게 돼요.`)) { eras.splice(i, 1); touch(); draw(); } } }, '지우기')),
    h('input', { type: 'text', value: e.note || '', placeholder: '설명 (예: 대격변 10년 뒤, 주인공 29세)', style: { marginTop: '6px' }, oninput: (ev) => { e.note = ev.target.value; touch(); } }))));
  draw();
  const close = sheet('⏳ 시기 (연표)',
    h('p', { class: 'hint' }, '이야기가 시간을 건너뛰어 인물 모습이 바뀔 때 써요. 봇이 답변 끝에 [시기: 10년 후]처럼 지금 시기를 적게 하고(로어북 규칙이 자동으로 들어가요), 런팟 공방은 그 표시를 보고 그 시기 모습으로만 그려요. 리스에서 직접 [시기: 초기]라고 써서 되돌릴 수도 있어요.'),
    list,
    h('button', { class: 'btn', style: { width: '100%', marginTop: '8px' }, onclick: () => { eras.push({ id: crypto.randomUUID(), name: '', note: '' }); touch(); draw(); } }, '+ 시기 추가'),
    h('p', { class: 'hint' }, '시기마다 인물 모습은 🎨 인물 그림 화면의 "시기별 모습"에서 적어요. 모습을 안 적은 인물은 모든 시기에 처음 모습 그대로 그려져요.'));
  onClose(() => { b.eras = eras.filter((e) => e.name.trim()); syncStoryRules(b); touch(); redraw(); });
}
const OUTFIT_PARTS = [
  ['head', /\b(hat|cap|beanie|helmet|hood|crown|circlet|headband|headscarf|glasses|mask|hair ?(ornament|clip|pin)|ribbon|visor|loupe|earphones|headphones|earrings?)\b/i, '머리·얼굴', 'black beanie, round glasses'],
  ['outer', /\b(coat|jacket|cloak|cape|vest|poncho|robe|cardigan|parka|blazer|armor|armour|pauldrons?|breastplate)\b/i, '겉옷·갑옷', 'long grey coat'],
  ['top', /\b(shirt|t-?shirt|blouse|hoodie|sweater|turtleneck|tank top|uniform|kimono|kurta|scrubs|bodysuit|dress)\b/i, '상의', 'white shirt, tie'],
  ['bottom', /\b(pants|trousers|skirt|jeans|shorts|hakama|leggings|cargo pants|slacks|overalls)\b/i, '하의', 'dark jeans'],
  ['shoes', /\b(shoes|boots|sneakers|sandals|slippers|socks|stockings|barefoot|loafers)\b/i, '신발·양말', 'black boots'],
  ['acc', /(?!)/, '소품·장신구·무기', 'silver earrings, holding sword']];
function outfitEditor(outfits) {
  const box = h('div', {});
  const draw = () => box.replaceChildren(...outfits.map((o, i) => h('div', { class: 'card' },
    h('div', { class: 'row' },
      h('input', { type: 'text', class: 'grow', value: o.name, placeholder: '옷차림 이름 (예: 평소, 전투)', style: { flex: '1' }, oninput: (e) => { o.name = e.target.value; touch(); } }),
      h('button', { class: 'btn small danger', onclick: () => { outfits.splice(i, 1); touch(); draw(); } }, '지우기')),
    (() => {
      // 🧩 부위별 입력: 머리·겉옷·상의·하의·신발·소품 순서를 고정해서 태그로 합쳐요(순서가 늘 같으면 그림이 덜 흔들려요)
      const ta = h('textarea', { value: o.tags, placeholder: '옷·무기·장신구 태그 (예: black coat, holding sword, silver earrings)', style: { marginTop: '6px', minHeight: '70px' }, oninput: (e) => { o.tags = e.target.value; if (o.parts) delete o.parts; touch(); } });
      const compose = () => { o.tags = OUTFIT_PARTS.map(([k]) => String((o.parts || {})[k] || '').trim()).filter(Boolean).join(', '); ta.value = o.tags; touch(); };
      const split = () => {
        if (!o.parts) { o.parts = {}; const rest = []; for (const t of String(o.tags || '').split(/\s*,\s*/).filter(Boolean)) { const k = OUTFIT_PARTS.find(([, re]) => re.test(t)); if (k) o.parts[k[0]] = [o.parts[k[0]], t].filter(Boolean).join(', '); else rest.push(t); } o.parts.acc = [o.parts.acc, ...rest].filter(Boolean).join(', '); touch(); }
      };
      return h('div', {}, ta, h('details', { style: { marginTop: '6px' }, ontoggle: (e) => { if (e.target.open) { split(); [...e.target.querySelectorAll('input')].forEach((inp) => { inp.value = o.parts[inp.dataset.k] || ''; }); } } },
        h('summary', {}, '🧩 부위별로 고치기 (머리·겉옷·상의·하의·신발·소품)'),
        h('div', { class: 'hint' }, '태그를 부위별로 나눠 적으면 늘 같은 순서로 합쳐져서 그림이 덜 흔들려요. 위 칸에 직접 고치면 부위 나눔은 다시 계산해요.'),
        ...OUTFIT_PARTS.map(([k, , label, ph]) => h('label', { class: 'f' }, label, h('input', { type: 'text', 'data-k': k, placeholder: ph, oninput: (e) => { split(); o.parts[k] = e.target.value; compose(); } })))));
    })())));
  draw();
  return { el: box, redraw: draw, add: () => { outfits.push({ name: '', tags: '' }); touch(); draw(); } };
}
function eraSection(target, look, closeParent) {
  const b = state.bot;
  const eras = erasOf(b).filter((e) => e.name.trim());
  if (eras.length < 2) {
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('b', { class: 'grow' }, '⏳ 시기별 모습'), h('button', { class: 'btn small', onclick: () => { closeParent(); erasSheet(); } }, '시기 만들기')),
      h('small', { class: 'hint' }, '"10년 후"처럼 시간이 흘러 모습이 바뀌는 이야기라면 시기를 만들어 시기마다 모습을 따로 적을 수 있어요.'));
  }
  return h('div', {},
    h('div', { class: 'row', style: { marginTop: '14px' } }, h('label', { class: 'f grow' }, `⏳ 시기별 모습 (위 모습 = "${eras[0].name}")`), h('button', { class: 'btn small', onclick: () => { closeParent(); erasSheet(); } }, '연표')),
    eras.slice(1).map((era) => {
      const has = eraHas(look, era);
      const body = h('div', { style: { display: has ? '' : 'none' } });
      const fill = () => {
        const v = eraLookOf(look, era);
        if (!v.appearance.trim()) v.appearance = look.appearance;
        const appear = h('textarea', { value: v.appearance, placeholder: '이 시기 외형 태그', oninput: (e) => { v.appearance = e.target.value; touch(); } });
        const outs = outfitEditor(v.outfits);
        const aiBtn = h('button', { class: 'btn small ai' }, '✨ 이 시기 모습 AI로');
        aiBtn.onclick = async () => {
          busy(aiBtn, true);
          try {
            const who = target ? `${target.name}: ${clip(plain(target.content), 400)}` : `${b.name}: ${clip(b.description, 400)}`;
            const j = await ai.chatJson(state.settings, ib.ERA_LOOK_SYSTEM,
              `인물 ${who}\n기본 모습("${eras[0].name}"): ${look.appearance}\n기본 옷차림: ${look.outfits.map((o) => `${o.name}=${o.tags}`).join(' / ')}\n바꿀 시기: "${era.name}" ${era.note || ''}`, { maxTokens: 1500 });
            if (typeof j.appearance === 'string') { v.appearance = j.appearance; appear.value = j.appearance; }
            if (Array.isArray(j.outfits) && j.outfits.length) { v.outfits.splice(0, v.outfits.length, ...j.outfits.filter((o) => o && o.tags).map((o) => ({ name: String(o.name || '평소'), tags: String(o.tags) }))); outs.redraw(); }
            touch();
            toast('이 시기 태그를 채웠어요. 고칠 건 고쳐 주세요');
          } catch (e) { toast(e.message, 6000); }
          busy(aiBtn, false, '✨ 이 시기 모습 AI로');
        };
        body.replaceChildren(
          h('div', { class: 'row' }, h('label', { class: 'f grow' }, '외형'), aiBtn), appear,
          h('div', { class: 'row' }, h('label', { class: 'f grow' }, '옷차림'), h('button', { class: 'btn small', onclick: outs.add }, '+ 옷차림')), outs.el,
          h('div', { class: 'row', style: { marginTop: '8px' } },
            h('button', { class: 'btn small', onclick: () => { closeParent(); drawSheet(target, era); } }, `🎨 "${era.name}" 모습 그리기`),
            h('button', { class: 'btn small danger', onclick: () => { delete look.eras[era.id]; touch(); toggle.checked = false; body.style.display = 'none'; body.replaceChildren(); tip.style.display = ''; } }, '이 시기 모습 지우기')));
      };
      const tip = h('small', { class: 'hint', style: { display: has ? 'none' : '' } }, '체크하면 이 시기 모습을 따로 적어요. 안 하면 처음 모습 그대로.');
      const toggle = h('input', { type: 'checkbox', checked: has, onchange: (e) => { const on = e.target.checked; if (on && !body.childElementCount) fill(); eraLookOf(look, era).off = !on; body.style.display = on ? '' : 'none'; tip.style.display = on ? 'none' : ''; touch(); } });
      if (has) fill();
      return h('div', { class: 'card' },
        h('label', { class: 'row' }, toggle, h('b', { class: 'grow' }, ` ${era.name}`), h('small', {}, era.note || '')),
        tip, body);
    }));
}
function lookSheet(target) {
  const b = state.bot;
  const look = lookOf(target);
  const outs = outfitEditor(look.outfits);
  const appear = h('textarea', { value: look.appearance, placeholder: '예: 1boy, black hair, short hair, red eyes, tall, scar on cheek', oninput: (e) => { look.appearance = e.target.value; touch(); } });
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 설정에서 태그 뽑기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try {
      const src = target ? `인물: ${target.name}\n${plain(target.content)}` : `인물: ${b.name}\n${b.description}\n${b.personality}`;
      const j = await ai.chatJson(state.settings, gb.LOOK_SYSTEM, `세계관 요약: ${clip(b.scenario || b.description, 600)}\n\n${src}`, { maxTokens: 1500 });
      if (typeof j.appearance === 'string') { look.appearance = j.appearance; appear.value = j.appearance; }
      if (Array.isArray(j.outfits) && j.outfits.length) { look.outfits.splice(0, look.outfits.length, ...j.outfits.filter((o) => o && o.tags).map((o) => ({ name: String(o.name || '평소'), tags: String(o.tags) }))); outs.redraw(); }
      touch();
      toast('태그를 채웠어요. 고칠 건 고쳐 주세요');
    } catch (e) { toast(e.message, 6000); }
    busy(aiBtn, false, '✨ 설정에서 태그 뽑기');
  };
  let close = () => {};
  close = sheet(`🎨 ${charName(target)}`,
    h('p', { class: 'hint' }, '공방(ComfyUI)은 영어 태그로 그려요. 외형은 늘 같은 것, 옷차림은 상황마다 바꾸는 것(무기·장신구 포함)이에요.'),
    h('div', { class: 'row' }, h('label', { class: 'f grow' }, '외형'), aiBtn),
    appear,
    h('div', { class: 'row' }, h('label', { class: 'f grow' }, '옷차림'), h('button', { class: 'btn small', onclick: outs.add }, '+ 옷차림')),
    outs.el,
    h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px' }, onclick: () => { close(); drawSheet(target); } }, '🎨 공방에서 그리기…'),
    eraSection(target, look, () => close()),
  );
  onClose(redraw);
}
// ⭐ 얼굴 기준: 공방에서 그린 그림 하나를 그 인물(시기)의 대표 그림으로 삼고 시드를 기억해요
function personByName(b, who, main) {
  if (main) return null;
  const named = b.lore.filter((l) => !groupIdOf(l) && (l.name || '') === who);
  return named.find((l) => kindOf(l) === 'person') || named[0] || undefined; // 몬스터처럼 인물이 아닌 항목의 그림도 돼요
}
// 봇마다 정해 둔 그림체: bot.artStyle = {portrait: '인물 그림(흰 배경)용', scene: '플레이 장면용', monster?: '인물이 아닌 항목(몬스터 등)용'}. 없으면 공방 기본값
function artStyleOf(b, kind) { const a = (b && b.artStyle) || {}; return typeof a[kind] === 'string' ? a[kind] : ''; }
// 같은 얼굴로 그릴 때 공방에 같이 보낼 참조 그림: ⭐ 얼굴 기준 → 대표 그림 순. 없으면 null
function faceRef(b, who, { main = false, era = '' } = {}) {
  const ok = (x) => x.blob && x.blob.size > 0 && !x.stage && (x.era || '') === (era || '');
  const mine = (b.images || []).filter((x) => ok(x) && (main ? !!x.main || !x.who : x.who === who && !x.main));
  const rep = era ? `${who}_${era}_대표` : `${who}_대표`;
  return mine.find((x) => x.face)
    || (main && !era ? mine.find((x) => x.kind === 'icon') : null)
    || mine.find((x) => x.name === rep) || null;
}
function setFace(im) {
  const b = state.bot;
  const target = personByName(b, im.who, im.main);
  if (target === undefined) return toast(`로어북에서 "${im.who}" 인물을 찾지 못했어요 (이름이 바뀌었나요?)`, 5000);
  const era = im.era ? erasOf(b).find((e) => e.name === im.era) : null;
  if (im.era && !era) return toast(`연표에 "${im.era}" 시기가 없어요`, 5000);
  const look = era ? eraLookOf(lookOf(target), era) : lookOf(target);
  if (im.face) { // 다시 누르면 얼굴 기준 풀기
    im.face = false;
    if (Number.isInteger(im.seed) && look.seed === im.seed) delete look.seed;
    touch();
    return toast(`${im.who} 얼굴 기준을 풀었어요`, 4000);
  }
  if (Number.isInteger(im.seed)) look.seed = im.seed; else delete look.seed;
  const sameFace = (x) => x !== im && x.face && x.who === im.who && (x.era || '') === (im.era || '') && !!x.main === !!im.main;
  for (const x of b.images) if (sameFace(x)) x.face = false;
  im.face = true;
  if (im.main && !era) {
    for (const x of b.images) if (x.kind === 'icon' && x !== im) x.kind = 'other';
    im.kind = 'icon';
  }
  touch();
  toast(`${im.who}${era ? ` · ${era.name}` : ''} 얼굴 기준으로 정했어요. 다음 그림부터 이 그림을 보고 같은 얼굴로 그려요`, 5000);
}
function drawSheet(target, era = null) {
  const base = lookOf(target);
  const look = era ? eraLookOf(base, era) : base;
  const who = charName(target) + (era ? ` · ${era.name}` : '');
  const picks = new Set(target || era ? ['기본'] : ['대표']);
  const osel = h('select', {}, look.outfits.map((o) => h('option', { value: o.name }, o.name || '(이름 없음)')));
  const go = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px' } }, '그리기 시작');
  const hasSeed = Number.isInteger(look.seed);
  const useSeed = h('input', { type: 'checkbox', checked: hasSeed });
  const ref = faceRef(state.bot, charName(target), { main: !target, era: era ? era.name : '' });
  const useRef = h('input', { type: 'checkbox', checked: !!ref });
  const close = sheet(`공방에서 그리기 · ${who}`,
    h('p', { class: 'hint' }, era
      ? `"${era.name}" 시기 모습으로 그려요. 다 그려지면 "${charName(target)}_${era.name}_장면" 이름으로 봇 그림에 들어가고, 📤 공방으로 보낼 때 이 시기 대표 그림으로 쓰여요.`
      : '런팟 공방이 켜져 있어야 해요. 다 그려지면 봇 그림에 자동으로 들어가요(앱을 닫았다 열어도 이어 받아요).'),
    h('label', { class: 'f' }, '옷차림'), osel,
    h('label', { class: 'f' }, '그릴 장면'),
    h('div', { class: 'row' }, gb.SCENES.map((sc) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: picks.has(sc.name), onchange: (e) => { if (e.target.checked) picks.add(sc.name); else picks.delete(sc.name); } }), ' ' + sc.name))),
    ref && h('label', { class: 'row', style: { marginTop: '10px' } }, useRef,
      h('img', { src: blobUrl(ref), style: { width: '36px', height: '36px', objectFit: 'cover', borderRadius: '8px' } }),
      h('span', { class: 'grow' }, ` 이 그림과 같은 얼굴로 그리기 (${ref.face ? '⭐ 얼굴 기준' : '대표 그림'} 참조)`)),
    hasSeed && h('label', { class: 'row', style: { marginTop: '10px' } }, useSeed, h('span', { class: 'grow' }, ' 시드도 같게 (구도까지 비슷해져요)')),
    !ref && h('p', { class: 'hint' }, '마음에 드는 그림이 나오면 그림 목록에서 ☆ 얼굴 기준을 눌러 주세요. 그다음부터 그 그림을 보고 같은 얼굴로 그려요.'),
    go);
  go.onclick = async () => {
    if (!picks.size) return toast('장면을 하나 이상 골라 주세요');
    busy(go, true);
    try {
      await saveNow();
      const scenes = gb.SCENES.filter((sc) => picks.has(sc.name));
      const sent = era ? { appearance: look.appearance, outfits: look.outfits.map((o) => ({ ...o, name: `${era.name} ${o.name}` })) } : look;
      const r = await gb.startJob(gb.forBot(state.settings, state.bot), { character: charName(target), look: sent, outfit: era ? `${era.name} ${osel.value}` : osel.value, scenes, seed: hasSeed && useSeed.checked ? look.seed : null, reference: ref && useRef.checked ? ref.blob : null, style: (target && kindOf(target) !== 'person' && artStyleOf(state.bot, 'monster')) || artStyleOf(state.bot, 'portrait'), meta: { bot: state.bot.name, era: era ? era.name : '' } });
      if (ref && useRef.checked && !(await gb.supportsReference(gb.forBot(state.settings, state.bot)))) toast('공방이 아직 예전 버전이라 참조 없이 그려요. 런팟을 껐다 켜면 참조가 켜져요', 7000);
      const jobs = (await db.getKv('gbJobs')) || [];
      jobs.push({ id: r.id, botId: state.bot.id, character: charName(target), main: !target, era: era ? era.name : '', outfit: osel.value, got: [], at: Date.now() });
      await db.setKv('gbJobs', jobs);
      close();
      toast(`공방에 ${r.total}장 맡겼어요`);
      pollJobs();
    } catch (e) { toast(e.message, 7000); busy(go, false, '그리기 시작'); }
  };
}
let polling = null;
function jobPill(text) {
  let p = document.getElementById('gbpill');
  if (!text) { if (p) p.remove(); return; }
  if (!p) { p = h('div', { id: 'gbpill', class: 'gbpill' }); document.body.append(p); }
  p.textContent = text;
}
async function pollJobs() {
  if (polling) return;
  polling = (async () => {
    for (;;) {
      let jobs = (await db.getKv('gbJobs')) || [];
      if (!jobs.length || (!state.settings.podUrl && !state.settings.naiToken)) { jobPill(''); break; }
      let left = 0;
      for (const job of jobs) {
        let st;
        try { st = await gb.jobStatus(state.settings, job.id); }
        catch (e) { if (/없는 작업/.test(e.message)) { job.gone = true; continue; } jobPill('🎨 공방 연결 대기…'); left++; continue; }
        let retry = false;
        for (const it of st.items || []) {
          if (it.state !== 'done' || job.got.includes(it.key)) continue;
          try {
            const blob = await gb.fetchImage(state.settings, job.character, it);
            await addDrawn(job, it, blob);
            job.got.push(it.key);
            toast(`🎨 ${job.character} · ${it.scene} 그림이 들어왔어요`);
          } catch (e) {
            console.warn(e);
            job.miss = job.miss || {};
            job.miss[it.key] = (job.miss[it.key] || 0) + 1;
            if (job.miss[it.key] >= 3) { job.got.push(it.key); toast(`${job.character} · ${it.scene} 그림을 받지 못했어요: ${e.message}`, 7000); }
            else retry = true;
          }
        }
        const fails = (st.items || []).filter((i) => i.state === 'error').length;
        if (retry) { left++; continue; } // 그림 받기가 한 번 실패해도 작업을 버리지 않고 다시 받아 봐요
        if (['finished', 'cancelled', 'error'].includes(st.state)) { job.gone = true; if (fails) toast(`${job.character}: ${fails}장은 실패했어요`, 5000); }
        else left += (st.total || 0) - (st.done || 0);
      }
      jobs = jobs.filter((j) => !j.gone);
      await db.setKv('gbJobs', jobs);
      jobPill(jobs.length ? `🎨 공방에서 그리는 중… 남은 ${left}장` : '');
      if (!jobs.length) break;
      await new Promise((r) => setTimeout(r, 4000));
    }
  })().finally(() => { polling = null; });
}
async function addDrawn(job, it, blob) {
  const live = state.bot && state.bot.id === job.botId;
  const b = live ? state.bot : await db.getBot(job.botId);
  if (!b) return;
  const sc = gb.SCENES.find((x) => x.name === it.scene) || { kind: 'other' };
  let kind = 'other', name = job.era ? `${job.character}_${job.era}_${it.scene}` : `${job.character}_${it.scene}`;
  if (job.stage) { // ⏳ 시기 그림: 지금 카드·참조와 섞이지 않게 stage 로 따로
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    b.images.push({ id: crypto.randomUUID(), kind: 'other', name: `${job.character}_${job.stageLabel}_${it.scene === '전신' ? '전신' : '얼굴'}`, ext, blob, who: job.character, main: false, era: '', stage: job.stage, outfit: job.stageLabel, shot: it.scene === '전신' ? 'full' : 'face', ...(Number.isInteger(it.seed) ? { seed: it.seed } : {}) });
    b.updated = Date.now();
    if (live) { await saveNow(); redraw(); } else await db.putBot(b);
    return;
  }
  if (job.outfit && !job.main && !/^(평소|기본)$/.test(job.outfit)) name += ` (${job.outfit})`;
  if (job.main && !job.era) {
    if (sc.kind === 'icon') { kind = b.images.some((x) => x.kind === 'icon') ? 'other' : 'icon'; name = kind === 'icon' ? '대표' : `${job.character}_대표`; }
    else if (sc.kind === 'emotion') { kind = 'emotion'; name = it.scene; }
  }
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  b.images.push({ id: crypto.randomUUID(), kind, name, ext, blob, who: job.character, main: !!job.main, era: job.era || '', ...(job.outfit ? { outfit: job.outfit } : {}), ...(Number.isInteger(it.seed) ? { seed: it.seed } : {}) });
  // 🧪 에셋 검사에서 "다시 그리기"로 맡긴 그림이면, 새 그림이 들어온 뒤에 옛 그림을 "(이전)"으로 숨겨요 (지우지는 않아요)
  const rep = job.replaceBy && job.replaceBy[it.scene];
  if (rep) for (const im of b.images) if (rep.includes(im.id) && !/\(이전/.test(im.name)) im.name += ' (이전)';
  b.updated = Date.now();
  if (live) { await saveNow(); redraw(); } else await db.putBot(b);
}

// ----- 💾 저장: 파일로 내보내서 카톡 등으로 옮기기 -----
async function saveOut() {
  const b = state.bot;
  try {
    b.updated = Date.now();
    await saveNow();
    await addVersion(b, '💾 저장').catch((e) => console.warn(e));
    const blob = await charxOut(b);
    const name = safeName(b.name) + '.charx';
    const file = new File([blob], name, { type: 'application/zip' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ files: [file], title: b.name || '봇' }); toast('보냈어요'); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    download(blob, name);
    toast('저장했어요. 내려받은 파일을 카톡 등으로 옮기세요', 4000);
  } catch (e) { toast(e.message, 5000); }
}

// ----- 📤 공방 삽화 봇 -----
// 주인공·로어북 인물의 외형·옷차림·대표 그림을 공방 '삽화 봇'으로 보내요.
// 리스 채팅에서 이 인물 이름이 나오면 공방이 같은 외형으로 그려요.
function peopleFor(b) {
  const persons = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person');
  const eras = erasOf(b).filter((e) => e.name.trim());
  const by = (n) => b.images.find((im) => im.name === n);
  const eraPrefix = (name) => eras.map((e) => `${name}_${e.name}_`);
  const findImg = (name, main) => {
    const skip = eraPrefix(name);
    return (main && (b.images.find((im) => im.kind === 'icon') || by('기본') || by('대표')))
      || b.images.find((im) => im.face && !im.main && !im.era && im.who === name)
      || by(`${name}_대표`) || by(`${name}_기본`)
      || b.images.find((im) => im.kind !== 'emotion' && !im.stage && im.name.startsWith(`${name}_`) && !skip.some((x) => im.name.startsWith(x))) || null;
  };
  const findEraImg = (name, era) => b.images.find((im) => im.face && !im.main && im.who === name && im.era === era.name) || by(`${name}_${era.name}_대표`) || by(`${name}_${era.name}_기본`)
    || b.images.find((im) => im.name.startsWith(`${name}_${era.name}_`)) || null;
  const withEras = (p) => {
    if (eras.length < 2) return p;
    const list = eras.slice(1).filter((e) => eraHas(p.look, e)).map((e) => ({ name: e.name, note: e.note, look: p.look.eras[e.id], img: findEraImg(p.name, e) }));
    return list.length ? { ...p, firstEra: { name: eras[0].name, note: eras[0].note }, eras: list } : p;
  };
  return [
    { key: '@main', name: b.name || '주인공', keys: String(b.name || '').trim().split(/\s+/).length > 1 ? [String(b.name).trim().split(/\s+/).pop()] : [], look: lookOf(null), img: findImg(b.name, true) },
    ...persons.map((l) => ({ key: l.id, name: l.name || '이름 없음', keys: l.keys, look: lookOf(l), img: findImg(l.name, false) })),
  ].map(withEras);
}
function illustSheet() {
  const b = state.bot;
  const conf = (b.illust ||= { name: '', ids: {}, skip: {} });
  conf.ids ||= {}; conf.skip ||= {}; conf.aliases ||= {};
  if (!conf.name) conf.name = ib.storageName(b.name, 'MyBot');
  const people = peopleFor(b);
  for (const p of people) {
    if (!conf.ids[p.key]) conf.ids[p.key] = ib.storageName(p.name, 'Character');
    if (conf.aliases[p.key] == null) conf.aliases[p.key] = [p.name, ...p.keys].filter(Boolean).join(', ');
  }
  const nameIn = h('input', { type: 'text', value: conf.name, oninput: (e) => { conf.name = e.target.value.trim(); touch(); } });
  const rows = people.map((p) => {
    const ready = String(p.look.appearance || '').trim();
    return h('div', { class: 'card' },
      h('label', { class: 'row' },
        h('input', { type: 'checkbox', checked: !conf.skip[p.key], onchange: (e) => { conf.skip[p.key] = !e.target.checked; touch(); } }),
        h('b', { class: 'grow' }, ' ' + p.name), h('small', {}, p.img ? '🖼 대표 그림 있음' : '그림 없음')),
      h('input', { type: 'text', value: conf.ids[p.key], placeholder: '영문 이름', oninput: (e) => { conf.ids[p.key] = e.target.value.trim(); touch(); } }),
      h('input', { type: 'text', value: conf.aliases[p.key], placeholder: '대화에서 부르는 이름들 (쉼표로)', style: { marginTop: '6px' }, oninput: (e) => { conf.aliases[p.key] = e.target.value; touch(); } }),
      h('small', { class: 'hint' }, ready
        ? `외형 ${ready.split(',').length}개 태그 · 옷차림 ${(p.look.outfits || []).filter((o) => o.tags).length}벌${p.eras ? ` · ⏳ 시기 ${p.eras.length + 1}개 (${[p.firstEra.name, ...p.eras.map((e) => e.name)].join(' → ')})` : ''}`
        : '⚠ 외형 태그가 비어 있어요. 🎨에서 먼저 채우면 그림이 일관돼요'));
  });
  const placeList = () => placesFor(b).map((l) => ({ name: l.name, keys: l.keys, tags: extOf(l).gongbang_place.tags.trim() }));
  const nPlaces = placesFor(b).length;
  const goPush = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px' } }, '공방에 바로 넣기 (런팟 켜져 있을 때)');
  const goFile = h('button', { class: 'btn', style: { width: '100%', marginTop: '8px' } }, '파일로 받기 (공방 화면에서 가져오기)');
  const collect = async () => {
    if (!ib.validName(conf.name)) throw new Error('봇 영문 이름은 영문·숫자·_ - . 만 돼요');
    syncStoryRules(b);
    const picked = people.filter((p) => !conf.skip[p.key]);
    if (!picked.length) throw new Error('보낼 인물을 하나 이상 골라 주세요');
    const out = [];
    for (const p of picked) {
      const id = conf.ids[p.key];
      if (!ib.validName(id)) throw new Error(`${p.name}의 영문 이름은 영문·숫자·_ - . 만 돼요`);
      const keys = String(conf.aliases[p.key] || '').split(',').map((x) => x.trim()).filter(Boolean);
      const eras = [];
      for (const e of p.eras || []) eras.push({ ...e, image: e.img ? await ib.shrinkImage(e.img.blob) : null });
      out.push({ id, name: p.name, keys, look: p.look, image: p.img ? await ib.shrinkImage(p.img.blob) : null, firstEra: p.firstEra, eras });
    }
    return out;
  };
  goPush.onclick = async () => {
    busy(goPush, true);
    try {
      await saveNow();
      const r = await ib.pushToWorkshop(state.settings, conf.name, await collect(), { places: placeList() });
      close();
      toast(`공방에 "${r.name}" 삽화 봇을 넣고 활성 봇으로 골랐어요${r.renamed ? ' (같은 이름이 있어 새 이름으로)' : ''}`, 6000);
    } catch (e) { toast(e.message, 7000); busy(goPush, false, '공방에 바로 넣기 (런팟 켜져 있을 때)'); }
  };
  goFile.onclick = async () => {
    busy(goFile, true);
    try {
      const { zip } = await ib.buildZip(conf.name, await collect(), { ...(await ib.workshopDefaults(state.settings)), places: placeList() });
      download(zip, conf.name + '.zip');
      toast('공방 → 삽화 → 봇 → 가져오기에서 이 파일을 넣으세요', 6000);
    } catch (e) { toast(e.message, 6000); }
    busy(goFile, false, '파일로 받기 (공방 화면에서 가져오기)');
  };
  const close = sheet('📤 공방 삽화 봇으로 보내기',
    h('p', { class: 'hint' }, '공방은 봇·인물 이름을 영문으로만 저장해요. 한글 이름과 로어북 키워드는 별명으로 같이 들어가서, 리스 대화에 그 이름이 나오면 공방이 같은 외형·옷차림으로 그려요. 옷차림마다 카드가 하나씩 생겨요.'),
    h('label', { class: 'f' }, '삽화 봇 이름 (영문)'), nameIn,
    h('label', { class: 'f' }, '보낼 인물'), rows,
    h('p', { class: 'hint' }, nPlaces ? `🏞 배경 태그가 있는 장소 ${nPlaces}곳도 같이 보내요: ${placesFor(b).map((l) => l.name).join(', ')}` : '🏞 장소 로어북에 배경 태그를 적어 두면 그 장소 배경도 매번 같게 그려져요.'),
    goPush, goFile,
    h('p', { class: 'hint' }, '같은 이름의 봇이 이미 있으면 덮어쓰지 않고 새 이름(예: 이름_import)으로 넣어요. 그림 설정·시스템 지침은 공방 기본 봇 것을 빌려 써요. 런팟이 꺼진 채 파일로 받았다면 공방 화면에서 이 봇의 시스템 지침 프리셋(예: 공방-다인)을 골라 주세요.'));
}

// ----- ⋯ 메뉴 -----
function moreMenu() {
  const b = state.bot;
  const run = (fn, ext) => async () => {
    try { await saveNow(); download(await fn(b), safeName(b.name) + ext); }
    catch (e) { toast(e.message, 5000); }
  };
  const close = sheet('더 보기', menuGrouped([
      ['', [
        h('button', { onclick: () => { close(); guideSheet(); } }, h('b', {}, '❓ 가이드'), h('small', {}, '처음 쓰는 사람용: 화면마다 뭔지, 처음 해볼 3단계')),
        b.story && h('button', { onclick: () => { close(); origCheckNow(b); } }, h('b', {}, '🔄 원본에서 바뀐 것 확인'), h('small', {}, '원본 봇에 새로 생기거나 고쳐진 카드를 찾아서, 고른 것만 이 이야기 봇에 들여요')),
        h('button', { onclick: () => { close(); sendToRisu(); } }, h('b', {}, '📲 리스·포켓리스로 보내기'), h('small', {}, '폰: 공유 창에서 포켓리스 고르기 / PC: charx 받기')),
        h('button', { onclick: () => { close(); autoTestSheet(); } }, h('b', {}, '🤖 자동 시험'), h('small', {}, 'AI가 유저 역할로 여러 턴 대화해 보고 무너진 곳 찾기')),
        h('button', { onclick: () => { close(); polishSheet(); } }, h('b', {}, '✨ 봇 전체 다듬기'), h('small', {}, '설정·첫 메시지·로어북 문장과 어긋난 설정 한 번에')),
        h('button', { onclick: () => { close(); relationSheet(); } }, h('b', {}, '🕸 인물 관계도'), h('small', {}, `관계 ${(b.relations || []).length}개 · 빈 관계 AI로 채우기`)),
        h('button', { onclick: () => { close(); versionsSheet(); } }, h('b', {}, '🕘 버전 기록'), h('small', {}, '💾 저장할 때마다 남은 이전 버전으로 되돌리기')),
        h('button', { onclick: () => { close(); if (!state.undo) return toast('되돌릴 게 없어요'); undoNow(); } }, h('b', {}, '되돌리기'), h('small', {}, '마지막 AI 적용 전으로')),
        h('button', { onclick: async () => { const c = structuredClone(b); delete c.story; c.id = crypto.randomUUID(); c.name = (b.name || '봇') + ' 사본'; c.updated = Date.now(); c.images = c.images.map((im) => { const { sharedFrom, ...r } = im; return { ...r, id: crypto.randomUUID() }; }); await db.putBot(c); toast('사본을 만들었어요'); close(); } }, h('b', {}, '사본 만들기')),
      ]],
      ['📤 내보내기', [
        h('button', { onclick: run(charxOut, '.charx') }, h('b', {}, 'charx로 내보내기'), h('small', {}, '리스·포켓리스·더스크 스튜디오에서 그대로 열려요 (추천)')),
        h('button', { onclick: run(exportPng, '.png') }, h('b', {}, 'PNG로 내보내기'), h('small', {}, '대표 그림 안에 봇을 넣어요')),
        h('button', { onclick: run(async (x) => exportJson(x), '.json') }, h('b', {}, 'JSON으로 내보내기'), h('small', {}, '글만 (그림 빠짐)')),
        b.risum && h('p', { class: 'hint' }, '이 봇엔 리스 모듈(정규식·트리거·더스크 규칙)이 들어 있어요. 그것까지 옮기려면 charx로 내보내세요.'),
      ]],
      ['🎨 그림·시기 (공방·NAI)', [
        h('button', { onclick: () => { close(); naiProfiles(); } }, h('b', {}, '🖼 NAI 프로필(상반신) 한 번에 뽑기'), h('small', {}, '대표 그림이 없는 인물만 · 얼굴 시드를 정해서 고정하고 한 장씩 그려요')),
        h('button', { onclick: async () => { const c = structuredClone(b); delete c.story; c.id = crypto.randomUUID(); c.name = (b.name || '봇') + ' (NAI용)'; c.updated = Date.now(); c.images = []; c.imageEngine = 'nai'; await db.putBot(c); toast('NAI용 복사본을 만들었어요 (로어는 그대로, 그림은 비어 있어요)', 6000); close(); } }, h('b', {}, '🖼 NAI용 복사본 만들기'), h('small', {}, '로어·설정은 복사, 그림은 비움 · 이 복사본은 NAI로 그려요')),
        h('button', { onclick: () => { close(); naiLab(); } }, h('b', {}, '🧪 NAI 인물 시험 (모델·시드 비교)'), h('small', {}, '한 인물을 V5/V4.5로 여러 시드 뽑아 보고 마음에 드는 시드를 고정')),
        h('button', { onclick: () => { b.imageEngine = gb.forBot(state.settings, b).imageEngine === 'nai' ? 'pod' : 'nai'; touch(); close(); toast(b.imageEngine === 'nai' ? '🖼 이 봇은 이제 NAI로 그려요 (설정에서 토큰 필요)' : '🎨 이 봇은 런팟 공방으로 그려요', 5000); } }, h('b', {}, `🖼 그림 엔진: ${gb.forBot(state.settings, b).imageEngine === 'nai' ? 'NAI → 공방으로 바꾸기' : '공방 → NAI로 바꾸기'}`), h('small', {}, '이 봇의 인물 그림·플레이 삽화를 어디서 그릴지')),
        h('button', { onclick: () => { close(); illustSheet(); } }, h('b', {}, '📤 공방 삽화 봇으로 보내기'), h('small', {}, '인물 외형·옷차림·대표 그림을 공방에 넣어 리스 채팅 삽화를 일관되게')),
        h('button', { onclick: () => { close(); erasSheet(); } }, h('b', {}, '⏳ 시기 (연표)'), h('small', {}, (b.eras || []).length > 1 ? b.eras.map((e) => e.name).join(' → ') : '"10년 후"처럼 시간이 흘러 인물 모습이 바뀌는 이야기')),
        h('button', { onclick: () => { close(); drawAllSheet(); } }, h('b', {}, '🎨 모두 한 번에 그리기'), h('small', {}, '런팟 켰을 때 모든 인물 프로필·표정')),
      ], true],
      ['🔍 점검·기록', [
        h('button', { onclick: () => { close(); activitySheet(); } }, h('b', {}, '🧾 AI 작업 기록'), h('small', {}, 'AI에게 언제 뭘 보냈고, 답이 왔는지·끊겼는지·실패했는지')),
        h('button', { onclick: () => { close(); tokenSheet(); } }, h('b', {}, '🧮 토큰 계산기'), h('small', {}, `매번 들어가는 양 약 ${(() => { const r = tokenReport(b); return (r.baseTok + r.alwaysTok).toLocaleString(); })()}토큰 · 무거운 로어북 줄이기`)),
        h('button', { onclick: () => { close(); loreCheckSheet(); } }, h('b', {}, '🔍 로어북 점검'), h('small', {}, '안 켜지는 항목·겹치는 키워드·빠진 설정 찾기')),
        h('button', { onclick: () => { close(); assetCheckSheet(); } }, h('b', {}, '🧪 에셋 자동 검사'), h('small', {}, '빠진 그림·어긋난 그림·도감과 안 맞는 그림 찾고 다시 그리기')),
      ], true],
      ['📦 모듈·템플릿 (고급)', [
        h('button', { onclick: () => { close(); moduleBundleSheet(); } }, h('b', {}, '📦 묶음 모듈로 내보내기'), h('small', {}, '도감·티어·세력·상태판을 리스 모듈 파일 하나로')),
        h('button', { onclick: () => { close(); moduleInSheet(); } }, h('b', {}, '📦 리스 모듈 가져오기'), h('small', {}, '티어표·아이템 도감·다른 모듈의 로어북을 이 봇에')),
        h('button', { onclick: () => { close(); saveTemplateSheet(); } }, h('b', {}, '📋 템플릿으로 저장'), h('small', {}, '이 봇이나 로어북 묶음을 틀로 남기기')),
        h('button', { onclick: () => { close(); insertTemplate(); } }, h('b', {}, '📋 템플릿 넣기'), h('small', {}, '저장한 틀의 로어북을 이 봇에 붙이기')),
      ], true],
      ['⚙ 설정', [
        h('button', { onclick: () => { close(); settingsSheet(); } }, h('b', {}, '🖼 NAI 토큰·모델 설정'), h('small', {}, 'NovelAI로 그림 그리기: 토큰 넣고 연결 시험')),
        h('button', { onclick: () => { close(); settingsSheet(); } }, h('b', {}, '설정')),
      ]],
      ['', [
        h('button', { class: 'danger', onclick: async () => { if (b.story) { close(); deleteStoryBot(b); return; } if (confirm(`"${b.story ? '📖 ' + b.story.title : (b.name || '이 봇')}"을 지울까요? 되돌릴 수 없어요.` + (!b.story && (await db.listBots()).some((x) => x.story && x.story.of === b.id) ? '\n이 봇에서 시작한 📖 이야기 봇들은 지워지지 않고 그림을 가진 채 따로 남아요.' : ''))) { clearTimeout(saveTimer); await storyHandOver(b.id); await db.deleteBot(b.id); await db.setKv(verKey(b.id), []); for (const x of await playList(b.id)) await playRemove({ id: x.id, botId: b.id }); cloudDelLater('bot', b.id); state.bot = null; close(); home(); } } }, h('b', {}, b.story ? '🗑 이야기 지우기' : '봇 지우기')),
      ]],
    ]));
}

// ⋯·☰ 메뉴 공통: 찾기칸 + 묶음(접기 가능). 묶음 = [제목, 버튼들, 접어 둘지]
function menuGrouped(groups) {
  const wrap = h('div', { class: 'menu' });
  const q = h('input', { type: 'search', class: 'menu-q', placeholder: '🔍 메뉴 찾기 (예: 내보내기, 그림, 기억)' });
  const parts = groups.map(([title, btns, fold]) => {
    const list = btns.filter(Boolean);
    const box = h('div', { class: 'menu-g' }, ...list);
    const det = title ? h('details', { class: 'menu-d' }, h('summary', {}, title + ` (${list.length})`), box) : box;
    if (title && !fold) det.open = true;
    return { det, list, fold };
  });
  const apply = () => {
    const t = q.value.trim().toLowerCase();
    for (const p of parts) {
      let n = 0;
      for (const b of p.list) { const hit = !t || (b.textContent || '').toLowerCase().includes(t); b.hidden = !hit; if (hit) n++; }
      p.det.hidden = !n;
      if (p.det.tagName === 'DETAILS' && t) p.det.open = true;
    }
  };
  q.oninput = apply;
  wrap.append(q, ...parts.map((p) => p.det));
  return wrap;
}

// ---------- AI ----------
function botContext(b) {
  const lore = b.lore.filter((l) => !groupIdOf(l));
  const gname = new Map(groupsOf(b).map((g) => [g.id, g.name]));
  return [
    `이름: ${b.name}`,
    `설명:\n${b.description}`,
    `성격: ${b.personality}`,
    `상황: ${b.scenario}`,
    `첫 메시지:\n${clip(b.first_mes, 600)}`,
    `묶음: ${[...gname.values()].join(', ') || '없음'}`,
    `로어북 항목 (${lore.length}개):\n` + lore.map((l) => `- ${l.name} [${KINDS[kindOf(l)]}${parentOf(l) && gname.get(parentOf(l)) ? ' / ' + gname.get(parentOf(l)) : ''}] 키: ${l.keys.join(', ')} :: ${clip(stripCbs(l.content), 160)}`).join('\n'),
  ].join('\n');
}

// ✨ AI에게 시키기 팝업 (예전 아래 입력줄 자리): 버튼이 문장을 채워 주고, 고쳐서 보내요
function aiPrefill(text = '') {
  const inp = h('textarea', { rows: 4, class: 'ai-ask', placeholder: '예) 츤데레 소꿉친구로 바꾸고 학교 설정도 만들어 줘', style: { width: '100%' } });
  inp.value = text;
  const send = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '8px' } }, '✨ AI에게 시키기');
  let close = () => {};
  send.onclick = async () => { await aiEdit(inp.value, send, inp); if (!inp.value) close(); else send.textContent = '✨ AI에게 시키기'; };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send.click(); });
  close = sheet('✨ AI에게 시키기', h('p', { class: 'hint' }, '말로 적으면 AI가 봇을 고칠 안을 만들어요. 적용 전에 미리 볼 수 있고 되돌릴 수 있어요.'), inp, send);
  inp.focus(); inp.setSelectionRange(text.length, text.length);
}

async function aiCreate(text, btn, opts = {}) {
  if (!text.trim() && !opts.genre) return toast('어떤 봇인지 적어 주세요');
  if (!text.trim()) text = `${opts.genre.label.replace(/^\S+\s/, '')} 봇을 알아서 만들어 줘`;
  busy(btn, true);
  try {
    const j = await ai.chatJson(state.settings, ai.DRAFT_SYSTEM + '\n' + ai.DRAFT_V2_HINT + (opts.full ? '\n' + ai.DRAFT_FULL_HINT : '') + (opts.genre ? '\n\n' + opts.genre.hint : ''), text, { maxTokens: opts.full ? 16000 : 8000 });
    const b = newBot();
    if (opts.genre) opts.genre.setup(b);
    for (const k of ['name', 'description', 'personality', 'scenario', 'first_mes']) if (typeof j[k] === 'string' && j[k]) b[k] = j[k];
    if (Array.isArray(j.alternate_greetings)) b.alternate_greetings.push(...j.alternate_greetings.filter((x) => typeof x === 'string' && x));
    for (const x of j.lore || []) applyChange(b, { op: 'lore_add', ...x });
    if (opts.full) {
      const cast = new Set([b.name, ...b.lore.filter((l) => kindOf(l) === 'person').map((l) => l.name)]);
      b.relations = (Array.isArray(j.relations) ? j.relations : []).filter((r) => r && cast.has(r.a) && cast.has(r.b) && r.a !== r.b).map((r) => ({ a: r.a, b: r.b, label: String(r.label || '관계') }));
      const looks = j.looks && typeof j.looks === 'object' ? j.looks : {};
      const toLook = (v) => (v && typeof v.appearance === 'string' ? { appearance: v.appearance, outfits: (Array.isArray(v.outfits) && v.outfits.length ? v.outfits : [{ name: '평소', tags: '' }]).map((o) => ({ name: String(o.name || '평소'), tags: String(o.tags || '') })) } : null);
      syncRelLore(b);
      if (toLook(looks[b.name])) b.look = toLook(looks[b.name]);
      for (const l of b.lore) if (kindOf(l) === 'person' && toLook(looks[l.name])) l.ext.gongbang_look = toLook(looks[l.name]);
    }
    b.updated = Date.now();
    await db.putBot(b);
    toast('초안을 만들었어요');
    await openBot(b.id);
    if (opts.draw) {
      const list = [{ t: null, name: b.name }, ...state.bot.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person').map((l) => ({ t: l, name: l.name }))];
      const r = await drawPeople(state.bot, list, new Set(['대표', '웃음', '화남', '슬픔']), new Set(['기본']), true, (t) => jobPill('🎨 ' + t));
      toast(r.sent ? `그림도 ${r.sent}명 ${r.total}장 공방에 맡겼어요` : `그림은 못 맡겼어요: ${r.skipped.join(', ')}`, 6000);
    }
  } catch (e) {
    toast(e.message, 6000);
    busy(btn, false, '✨ AI로 만들기');
  }
}

function findLore(b, name) {
  const n = String(name || '').trim();
  return b.lore.find((l) => !groupIdOf(l) && l.name === n) || b.lore.find((l) => !groupIdOf(l) && l.name.replace(/\s/g, '') === n.replace(/\s/g, ''));
}
function groupIdFor(b, name) {
  if (!name) return null;
  const g = findGroupByName(b, name);
  return g ? g.id : addGroup(b, String(name).trim()).ext.da_folder.id;
}
function applyChange(b, c) {
  const keys = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : String(v || '').split(',').map((s) => s.trim()).filter(Boolean));
  if (c.op === 'set' && FIELDS[c.field] && typeof c.value === 'string') b[c.field] = c.value;
  else if (c.op === 'greeting_add' && c.value) b.alternate_greetings.push(String(c.value));
  else if (c.op === 'greeting_set' && Number.isInteger(c.index) && c.index >= 0 && c.index < b.alternate_greetings.length && typeof c.value === 'string') b.alternate_greetings[c.index] = c.value;
  else if (c.op === 'group_add' && c.name) { if (!findGroupByName(b, c.name)) addGroup(b, c.name, GKINDS[c.kind] ? c.kind : 'group'); }
  else if (c.op === 'lore_add' && typeof c.content === 'string') {
    const l = { ...newLore(), name: String(c.name || ''), keys: keys(c.keys), content: c.content, constant: !!c.constant };
    l.ext.da_kind = KINDS[c.kind] ? c.kind : 'setting';
    const gid = groupIdFor(b, c.group);
    if (gid) l.ext.da_parent = gid;
    b.lore.push(l);
  } else if (c.op === 'lore_edit') {
    const l = findLore(b, c.target || c.name);
    if (!l) return false;
    if (c.name && c.target && c.name !== c.target) l.name = String(c.name);
    if (c.keys) l.keys = keys(c.keys);
    if (typeof c.content === 'string') l.content = c.content;
    if (typeof c.constant === 'boolean') l.constant = c.constant;
    if (c.kind && KINDS[c.kind]) extOf(l).da_kind = c.kind;
    if (c.group !== undefined) setParent(l, groupIdFor(b, c.group));
  } else if (c.op === 'lore_delete') {
    const l = findLore(b, c.target || c.name);
    if (!l) return false;
    b.lore.splice(b.lore.indexOf(l), 1);
  } else return false;
  return true;
}
function describe(b, c) {
  if (c.op === 'set') return { t: `${FIELDS[c.field] || c.field} 바꾸기`, before: b[c.field] || '', after: c.value };
  if (c.op === 'greeting_add') return { t: '다른 첫 메시지 추가', before: '', after: c.value };
  if (c.op === 'greeting_set') return { t: `다른 첫 메시지 ${(c.index ?? 0) + 1} 고치기${b.alternate_greetings[c.index] === undefined ? ' (없음)' : ''}`, before: b.alternate_greetings[c.index] || '', after: c.value };
  if (c.op === 'group_add') return { t: `묶음 추가: ${c.name}`, before: '', after: GKINDS[c.kind] || '그룹' };
  if (c.op === 'lore_add') return { t: `로어북 추가: ${c.name}`, before: '', after: `[${KINDS[c.kind] || '설정'}${c.group ? ' / ' + c.group : ''}] 키: ${[].concat(c.keys || []).join(', ')}\n${c.content}` };
  if (c.op === 'lore_edit') { const l = findLore(b, c.target || c.name); return { t: `로어북 고치기: ${c.target || c.name}${l ? '' : ' (못 찾음)'}`, before: l ? `키: ${l.keys.join(', ')}\n${l.content}` : '', after: `키: ${[].concat(c.keys || (l ? l.keys : [])).join(', ')}\n${typeof c.content === 'string' ? c.content : l ? l.content : ''}` }; }
  if (c.op === 'lore_delete') { const l = findLore(b, c.target || c.name); return { t: `로어북 지우기: ${c.target || c.name}${l ? '' : ' (못 찾음)'}`, before: l ? l.content : '', after: '' }; }
  return { t: '알 수 없는 변경', before: '', after: JSON.stringify(c) };
}

function snapshot() { state.undo = structuredClone(state.bot); }
function undoNow() {
  if (!state.undo) return;
  state.bot = state.undo;
  state.undo = null;
  touch();
  redraw();
  toast('되돌렸어요');
}

async function aiEdit(text, btn, inp) {
  const b = state.bot;
  if (!text.trim()) return toast('무엇을 할지 적어 주세요');
  btn.disabled = true;
  btn.replaceChildren(h('span', { class: 'spin' }));
  try {
    const j = await ai.chatJson(state.settings, ai.EDIT_SYSTEM, `지금 봇:\n${botContext(b)}\n\n요청: ${text}`);
    const changes = Array.isArray(j.changes) ? j.changes : [];
    if (!changes.length) throw new Error('AI가 바꿀 내용을 안 줬어요' + (j.summary ? ': ' + j.summary : ''));
    inp.value = '';
    if (state.settings.autoApply) {
      snapshot();
      const had = new Set(b.lore);
      let n = 0;
      for (const c of changes) if (applyChange(b, c)) n++;
      touch(); redraw();
      autoDrawPeople(b, b.lore.filter((l) => !had.has(l) && kindOf(l) === 'person' && l.name));
      toast(`${n}가지 바꿨어요`, 8000, ['되돌리기', undoNow]);
    } else reviewSheet(j.summary || '', changes);
  } catch (e) {
    toast(e.message, 6000);
  }
  btn.disabled = false;
  btn.replaceChildren('↑');
}

function reviewSheet(summary, changes) {
  const b = state.bot;
  const picks = changes.map(() => true);
  const close = sheet('AI가 바꿀 내용',
    summary && h('p', {}, summary),
    changes.map((c, i) => {
      const d = describe(b, c);
      return h('div', { class: 'diff' },
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { picks[i] = e.target.checked; } }), h('b', { class: 'grow' }, d.t)),
        d.before && h('pre', { class: 'del' }, cut(d.before, 1500)),
        d.after && h('pre', { class: 'add' }, cut(d.after, 3000)));
    }),
    h('label', { class: 'row', style: { margin: '10px 0' } }, h('input', { type: 'checkbox', checked: !!state.settings.autoApply, onchange: (e) => { state.settings.autoApply = e.target.checked; saveSettings(); } }), ' 다음부터 바로 적용 (확인 없이)'),
    h('button', { class: 'btn primary', style: { width: '100%' }, onclick: () => {
      snapshot();
      const had = new Set(b.lore);
      let n = 0;
      changes.forEach((c, i) => { if (picks[i] && applyChange(b, c)) n++; });
      touch(); close(); redraw();
      autoDrawPeople(b, b.lore.filter((l) => !had.has(l) && kindOf(l) === 'person' && l.name));
      toast(`${n}가지 적용했어요`, 8000, ['되돌리기', undoNow]);
    } }, '적용'),
  );
}

function rewriteSheet(label, get, set) {
  const ta = h('textarea', { placeholder: '예) 더 길고 자세하게 / 반말로 / 문장만 다듬기' });
  const go = h('button', { class: 'btn ai', style: { marginTop: '10px', width: '100%' } }, '✨ 다듬기');
  const close = sheet(`다듬기: ${label}`, ta, go);
  go.onclick = async () => {
    busy(go, true);
    try {
      const prompt = `봇 설정:\n${botContext(state.bot)}\n\n고칠 글 (${label}):\n${get()}\n\n요청: ${ta.value || '자연스럽고 생생하게 다듬어 줘'}`;
      const text = (await ai.chat(state.settings, ai.REWRITE_SYSTEM, prompt)).trim();
      if (!text) throw new Error('AI가 빈 답을 줬어요');
      const before = get();
      set(text);
      close();
      toast('다듬었어요', 8000, ['되돌리기', () => { set(before); }]);
    } catch (e) {
      toast(e.message, 6000);
      busy(go, false, '✨ 다듬기');
    }
  };
}

// ---------- 시험 대화 (간이: 키워드 로어북 + 글 조립) ----------
const CHAT_RULES = '너는 아래 캐릭터를 연기하는 롤플레이 작가야. {{user}}의 대사나 행동은 쓰지 말고, {{char}}와 세계의 반응만 소설체로 써.';
const fill = (s, b, user) => String(s || '').replace(/\{\{char\}\}/gi, b.name || '캐릭터').replace(/\{\{user\}\}/gi, user);
function buildPrompt(b, msgs, user) {
  const recent = msgs.slice(-6).map((m) => m.text).join('\n');
  const active = b.lore.filter((l) => !groupIdOf(l) && l.enabled !== false && (isAlways(l) || litBy(l, recent)))
    .sort((x, y) => (y.order || 0) - (x.order || 0));
  const lore = active.map((l) => stripCbs(l.content).replace(/^@@.*$/gm, '').trim()).filter(Boolean);
  const sys = [b.system_prompt || CHAT_RULES, `# {{char}}\n${b.description}`, b.personality && `성격: ${b.personality}`, b.scenario && `상황: ${b.scenario}`,
    lore.length && `# 참고 설정\n${lore.join('\n\n')}`, b.mes_example && `# 대화 예시\n${b.mes_example}`, b.post_history_instructions].filter(Boolean).join('\n\n');
  return { sys: fill(sys, b, user), active };
}
function testChatSimple() {
  const b = state.bot;
  const user = state.settings.persona || '나';
  const greets = [b.first_mes, ...b.alternate_greetings].filter(Boolean);
  let gi = 0;
  const msgs = greets.length ? [{ role: 'assistant', text: greets[0] }] : [];
  const log = h('div', { class: 'chatlog' });
  const info = h('div', { class: 'hint' });
  const draw = () => {
    log.replaceChildren(...msgs.map((m, i) => h('div', { class: 'msg ' + m.role },
      h('div', { class: 'who' }, m.role === 'user' ? user : b.name || '봇',
        i === 0 && m.role === 'assistant' && greets.length > 1 && msgs.length === 1 && h('span', { class: 'gsw' },
          h('button', { class: 'btn small', onclick: () => { gi = (gi - 1 + greets.length) % greets.length; msgs[0].text = greets[gi]; draw(); } }, '‹'), ` ${gi + 1}/${greets.length} `,
          h('button', { class: 'btn small', onclick: () => { gi = (gi + 1) % greets.length; msgs[0].text = greets[gi]; draw(); } }, '›'))),
      h('div', { class: 'txt' }, fill(m.text, b, user).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n').replace(/<[^>]+>/g, '')))));
    log.scrollTop = log.scrollHeight;
  };
  const inp = h('textarea', { rows: 2, placeholder: `${user}(으)로 말하기` });
  const send = h('button', { class: 'btn primary' }, '보내기');
  const reply = async () => {
    const { sys, active } = buildPrompt(b, msgs, user);
    info.textContent = `켜진 로어북: ${active.map((l) => l.name).join(', ') || '없음'}`;
    send.disabled = true;
    const wait = { role: 'assistant', text: '…' };
    msgs.push(wait); draw();
    try {
      const turns = msgs.slice(0, -1).map((m) => ({ role: m.role, text: fill(m.text, b, user) }));
      if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', text: '(대화 시작)' });
      wait.text = (await ai.chat(state.settings, sys, turns, { maxTokens: 2000 })).trim() || '(빈 답)';
    } catch (e) { msgs.pop(); toast(e.message, 6000); }
    send.disabled = false; draw();
  };
  send.onclick = () => { if (!inp.value.trim()) return; msgs.push({ role: 'user', text: inp.value }); inp.value = ''; draw(); reply(); };
  sheet(`시험 대화 · ${b.name || '봇'}`,
    h('p', { class: 'hint' }, '간이 시험이에요: 키워드로 로어북을 켜고 글을 조립해 설정한 AI로 답해요. 리스의 정규식·트리거·더스크 규칙은 돌지 않아요.'),
    log, info,
    h('div', { class: 'row', style: { alignItems: 'flex-end' } }, h('div', { class: 'grow' }, inp), send),
    h('div', { class: 'row', style: { marginTop: '6px' } },
      h('button', { class: 'btn small', onclick: () => { if (msgs.length > 1 && msgs[msgs.length - 1].role === 'assistant') { msgs.pop(); reply(); } } }, '↻ 다시 생성'),
      h('button', { class: 'btn small', onclick: () => { msgs.splice(0, msgs.length, ...(greets.length ? [{ role: 'assistant', text: greets[gi] }] : [])); info.textContent = ''; draw(); } }, '처음부터'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small ai', onclick: (e) => voiceCheck(msgs, user, e.currentTarget) }, '🗣 말투 점검'),
      h('button', { class: 'btn small ai', onclick: () => autoTestSheet() }, '🤖 자동 시험')));
  document.querySelector('.sheet-bg:last-of-type .sheet').classList.add('full');
  draw();
}

// ---------- 💬 시험 대화: 리스 엔진 (RisuAI 원본을 앱 안에서) ----------
// risu/ 폴더(사이트 올릴 때 engine/build.sh로 묶음)가 있으면 리스와 똑같이: 로어북·CBS·정규식·트리거·Lua·모듈.
// 없으면(내 컴퓨터에서 안 묶었을 때) 예전 간이 시험으로.
let risuMod = null;
async function risuEngine() {
  if (!risuMod) {
    // 🛡 열어 둔 옛 화면이 새로 올라온 엔진 파일을 섞어 쓰지 않게: 새 버전이 나왔으면 엔진을 부르기 전에 한 번 새로 열어요
    try {
      const v = APP_VERSION.startsWith('__') ? '' : await newestVersion();
      if (v && v !== APP_VERSION && sessionStorage.getItem('gbReloadedFor') !== v) { sessionStorage.setItem('gbReloadedFor', v); reloadTo(v); return new Promise(() => {}); }
    } catch {}
    risuMod = import('./risu/risu-engine.js').then((m) => m.engine).catch((e) => {
      risuMod = null;
      try { toast('새 버전이 올라오는 중이라 엔진을 못 불렀어요. 1~2분 뒤 새로고침해 주세요 🔄'); } catch {}
      throw e;
    });
  }
  return risuMod;
}
// 리스가 만든 요청(OpenAI 형식) → 앱 AI 형식 {system, turns}
function risuToTurns(msgs) {
  const text = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p.text || '').join('\n') : String(c || ''));
  const sys = [];
  let i = 0;
  while (i < msgs.length && msgs[i].role === 'system') sys.push(text(msgs[i++].content));
  const turns = [];
  for (; i < msgs.length; i++) {
    const m = msgs[i];
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const t = m.role === 'system' ? `[System]\n${text(m.content)}` : text(m.content);
    if (!t.trim()) continue;
    if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].text += '\n\n' + t;
    else turns.push({ role, text: t });
  }
  if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', text: '(대화 시작)' });
  if (turns[turns.length - 1].role !== 'user') turns.push({ role: 'user', text: '(이어서)' });
  return { system: sys.join('\n\n'), turns };
}
// 소품·문서 카드 모양만 (readCss 중 .prop/.pr- 줄 + 종이 + 문서함). 시험 대화처럼 플레이 화면이 아닌 곳에서 써요
const propOnlyCss = () => readCss(READ_DEFAULT, '#b9adff').split('\n').filter((l) => /^(\.prop|\.pr-|@keyframes prOpen|@media \(prefers-reduced-motion:reduce\)\{\.prop|:host-context\(html\[data-fx=off\]\) \.prop)/.test(l)).join('\n') + PAPER_CSS + DH_CSS;
const RISU_BASE_CSS = `:host{display:block} .m{margin-bottom:12px} .who{font-size:12px;font-weight:700;color:var(--dim,#7b7593);margin-bottom:3px;display:flex;gap:6px;align-items:center}
.body{background:var(--paper,#fff);border:1px solid var(--line,#e7e3f1);border-radius:12px;padding:8px 12px;line-height:1.65;overflow-wrap:anywhere;color:var(--text,#2b2838)}
.u .body{background:var(--accent-weak,#f1edff);border-color:var(--line2,#ddd4ff)} .body p{margin:0 0 .6em} .body p:last-child{margin-bottom:0} .body img{max-width:100%;border-radius:8px}
mark{background:none;color:var(--accent,#5b46d6)} mark[risu-mark=quote1]{color:var(--quote,#8a6d1f)} .wait{color:var(--faint,#9a94b5)} button.gsw{border:1px solid var(--line2,#ddd);background:var(--paper,#fff);color:inherit;border-radius:6px;padding:0 6px;cursor:pointer}`;
function availableModules(b) {
  const out = [];
  const tryK = (kind, label) => { try { const m = moduleFor(b, kind, true); m.id = (b.moduleIds && b.moduleIds[kind]) || 'gb-' + kind; out.push({ kind, label, mod: m }); } catch {} };
  tryK('items', '📦 도감'); tryK('tier', '🏆 티어'); tryK('factions', '🏛 세력'); tryK('status', '📋 상태판');
  return out;
}
// 봇 파일에 같이 넣을 공방 기능(📋 상태판·📦 도감·🏆 티어·🏛 세력). 리스에서 모듈을 따로 안 넣어도 돌아가요.
const embedOn = (b) => Object.keys(b.embedMods || {}).filter((k) => b.embedMods[k]);
function embedExtras(b) {
  const out = { lorebook: [], trigger: [] };
  for (const k of embedOn(b)) {
    let m;
    try { m = moduleFor(b, k, true); } catch { continue; }
    for (const l of m.lorebook) { l.extentions = { ...(l.extentions || {}), gongbang_embed: k }; out.lorebook.push(l); }
    out.trigger.push(...(m.trigger || []));
  }
  if (buzzOn(b)) out.lorebook.push({ key: '', secondkey: '', comment: '공방 세상 반응 규칙', content: BUZZ_RULE, mode: 'normal', insertorder: 950, alwaysActive: true, selective: false, useRegex: false, extentions: { gongbang_embed: 'buzz' } });
  return out;
}
// 📰 세상 반응: 답 끝에 그 시점의 게시판·뉴스 반응을 짧게 붙여요. 규칙(로어)과 카드 모양(정규식)이 봇 파일에 들어가 포켓리스에서도 똑같아요.
const BUZZ_RULE = `[세상 반응 카드]
매 답변의 맨 끝에, 방금 장면을 그 시점의 세상이 어떻게 받아들이는지 보여 주는 짧은 카드를 <gb-buzz> 와 </gb-buzz> 사이에 붙여. 실제 뉴스 사이트·커뮤니티 게시판·SNS 화면처럼 보이게, 아래 줄 형식을 글자 그대로 지켜(대괄호 머리말과 | 구분).
[뉴스] 매체 이름 | 시각 | 기사 제목 | 기사 첫 문장(리드) 한 줄
[속보] 기관·매체 이름 | 발표·속보 한 줄
[게시판] 게시판 이름 | 글 제목 | 조회 3,412 | 41 | 120
[댓글] 닉네임 | 댓글 내용 | 12
[SNS] @아이디 | 짧은 글 | 1.2천
- [게시판]의 뒤 세 칸은 조회수, 댓글 수, 추천 수. [댓글]의 마지막 칸은 추천 수이고 바로 위 [게시판] 글에 달린 댓글이야. [SNS]의 마지막 칸은 좋아요 수.
- 한 번에 3~6줄(예: 뉴스 1 + 게시판 1 + 댓글 2 + SNS 1). 매번 구성을 바꿔. 전부 합쳐 300자 안팎.
- 진짜처럼: 기사 제목은 언론사 말투(따옴표 인용, "…경찰 조사 중"), 게시판 제목은 그 커뮤니티 말투(줄임말, ㅋㅋ, "실시간", "(사진)"), 닉네임은 그럴듯한 한국 인터넷 닉네임, 시각은 이야기 속 시각에 맞춰(예: 04:52, 3분 전). 숫자는 사건 크기에 맞게.
- 그 시기·장소·기술 수준에 맞는 매체와 말투로 써(현대가 아니면 방, 벽보, 소문, 전보, 길드 게시판 등으로 바꿔서 같은 형식에 담아). 사건 초기에는 혼란·헛소문·부정·음모론·늑장 발표가 섞이고, 시간이 흐르면 그 시대에 자리 잡은 말로 바뀌어. 이야기 속에 아직 없는 용어는 쓰지 마.
- 세상은 본문의 비밀·속마음·목격자 없는 일을 몰라. 그런 장면이면 빗나간 추측, 단편적인 목격담, 또는 사건과 무관해 보이는 일상 글로 채워. 본문에 없는 새 사실을 확정해서 흘리지 마.
- 웃긴 글, 화난 글, 무관심한 글, 서로 싸우는 댓글이 섞이면 더 진짜 같아.
- 세계 정세도 이야기 날짜를 따라 굴러가: 서너 번에 한 번은 본문 장면과 별개로 다른 곳의 움직임(정부·기관 발표, 다른 지역의 비슷한 사건, 경제·사회·여론의 변화)을 [속보] 한 줄로 넣어. 앞서 나온 소식이 있으면 새로 지어내기보다 후속 보도·정정·여파로 이어 가. 설정과 어긋나지 않게, 본문의 큰 비밀을 앞질러 밝히지 마.
- 카드 자체는 독자만 봐. 다만 카드에 실린 보도·소문은 그 세계에 실제로 퍼진 것이라 시간이 지나면 인물들도 들었을 수 있어. 본문은 카드와 상관없이 평소대로 써.`;
const buzzOn = (b) => b.buzz === true;
const charxOut = (b) => exportCharx(b, { embed: embedExtras(b) });
const charxLite = (b) => exportCharx(b, { embed: embedExtras(b), lite: true }); // 플레이 엔진용: 그림 빼고 글만

// {{user}}를 이름으로 바꿀 때 조사가 틀리지 않게 (기본 이름 "나" 뒤에 "가"가 오면 "내가", 받침에 따라 은/는·이/가·을/를·과/와·(으)로)
const JOSA = { '은': ['은', '는'], '는': ['은', '는'], '이': ['이', '가'], '가': ['이', '가'], '을': ['을', '를'], '를': ['을', '를'], '과': ['과', '와'], '와': ['과', '와'], '으로': ['으로', '로'], '로': ['으로', '로'] };
function fixUser(text, user) {
  if (typeof text !== 'string' || !text.includes('{{user}}')) return text;
  const name = String(user || '').trim();
  if (!name) return text;
  const last = name.charCodeAt(name.length - 1);
  const hangul = last >= 0xac00 && last <= 0xd7a3;
  const jong = hangul ? (last - 0xac00) % 28 : -1;
  return text.replace(/\{\{user\}\}(으로|[은는이가을를과와로])(?![가-힣])/g, (m, j) => {
    if (name === '나' && (j === '가' || j === '이')) return '내가';
    if (name === '나') return m;
    if (!hangul) return m;
    const [a, b] = JOSA[j];
    if (j === '으로' || j === '로') return name + (jong === 0 || jong === 8 ? '로' : '으로');
    return name + (jong === 0 ? b : a);
  });
}
const fixDeep = (v, user) => (typeof v === 'string' ? fixUser(v, user) : Array.isArray(v) ? v.map((x) => fixDeep(x, user)) : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fixDeep(x, user)])) : v);
const fixBotUser = (b, user) => ({ ...b, description: fixUser(b.description, user), personality: fixUser(b.personality, user), scenario: fixUser(b.scenario, user), first_mes: fixUser(b.first_mes, user), alternate_greetings: (b.alternate_greetings || []).map((x) => fixUser(x, user)), mes_example: fixUser(b.mes_example, user), system_prompt: fixUser(b.system_prompt, user), post_history_instructions: fixUser(b.post_history_instructions, user), lore: (b.lore || []).map((l) => ({ ...l, content: fixUser(l.content, user) })) });
// 엔진에 넣는 글에만 조사를 고쳐요 (내보내는 파일은 {{user}} 그대로)
function fixEngine(E, user) {
  E.__user = user;
  if (E.__fixed) return;
  E.__fixed = true;
  for (const k of ['setMainPrompt', 'setAppLore']) { const f = E[k]; if (typeof f === 'function') E[k] = (...a) => f.apply(E, a.map((x) => fixDeep(x, E.__user))); }
}

const setEmbed = (b, kind, on) => { b.embedMods ||= {}; if (on) b.embedMods[kind] = true; else delete b.embedMods[kind]; touch(); };
async function testChat() {
  const b = state.bot;
  let E;
  try { E = await risuEngine(); } catch (e) { console.warn('리스 엔진 없음 → 간이 시험', e); return testChatSimple(); }
  const user = state.settings.persona || '나';
  const mods = availableModules(b);
  const greets = [b.first_mes, ...b.alternate_greetings];
  let gi = b.first_mes ? 0 : greets.findIndex(Boolean);
  if (gi < 0) gi = 0;
  const host = h('div', { class: 'chatlog risu' });
  const root = host.attachShadow({ mode: 'open' });
  const info = h('div', { class: 'hint' }, '리스 엔진 준비 중…');
  const inp = h('textarea', { rows: 2, placeholder: `${user}(으)로 말하기` });
  const send = h('button', { class: 'btn primary' }, '보내기');
  let busyNow = false;
  const draw = async (pending) => {
    const msgs = E.messages();
    const parts = [h('style', {}, RISU_BASE_CSS + propOnlyCss())];
    const bg = await E.background().catch(() => '');
    if (bg) { const d = h('div', {}); d.innerHTML = bg; parts.push(d); }
    const block = async (idx, role) => {
      const body = h('div', { class: 'body chattext' });
      body.innerHTML = await E.render(idx).catch((err) => `<pre>${String(err.message || err)}</pre>`);
      // 시험 대화(밝은 화면)에는 소품·문서 카드만 입혀요 (예전엔 없는 변수를 불러 조용히 실패해 표식이 글자 그대로 보였어요)
      if (role !== 'user') { const rd = readOf(); try { if (rd.fxDocs !== false || rd.fxProp !== false) propPrep(body); if (rd.fxDocs !== false) dossify(body, user); if (rd.fxProp !== false) propify(body, rd, user); } catch (e) { console.warn('소품 카드 실패', e); } }
      const who = h('div', { class: 'who' }, role === 'user' ? user : b.name || '봇');
      if (idx < 0 && greets.filter(Boolean).length > 1 && !msgs.length) {
        const go = (d) => async () => { do gi = (gi + d + greets.length) % greets.length; while (!greets[gi]); E.setGreeting(gi - 1); draw(); };
        who.append(h('button', { class: 'gsw', onclick: go(-1) }, '‹'), ` ${greets.slice(0, gi + 1).filter(Boolean).length}/${greets.filter(Boolean).length} `, h('button', { class: 'gsw', onclick: go(1) }, '›'));
      }
      return h('div', { class: 'm ' + (role === 'user' ? 'u' : 'c') }, who, body);
    };
    if (greets[gi]) parts.push(await block(-1, 'char'));
    for (let i = 0; i < msgs.length; i++) parts.push(await block(i, msgs[i].role));
    if (pending) parts.push(h('div', { class: 'm c' }, h('div', { class: 'who' }, b.name || '봇'), h('div', { class: 'body chattext wait' }, pending)));
    root.replaceChildren(...parts);
    host.scrollTop = msgs.length || pending ? host.scrollHeight : 0;
  };
  const model = async (risuMsgs) => {
    const { system, turns } = risuToTurns(risuMsgs);
    return (await ai.chat(state.settings, system, turns, { maxTokens: 2000 })).trim() || '(빈 답)';
  };
  const run = async (text) => {
    if (busyNow) return;
    busyNow = true; send.disabled = true;
    await draw('…');
    try { await E.send(text, model); } catch (e) { toast(e.message || String(e), 7000); }
    const al = E.lastAlert();
    if (al && al.type === 'error') toast('리스: ' + al.msg, 7000);
    busyNow = false; send.disabled = false;
    await draw();
    showVars();
  };
  const showVars = () => {
    const v = E.vars();
    const keys = Object.keys(v).filter((k) => !/^\$?(da_|__)/.test(k));
    const ll = E.localLore();
    info.textContent = [keys.length && `변수: ${keys.slice(0, 8).map((k) => `${k.replace(/^\$/, '')}=${clip(String(v[k]), 20)}`).join(', ')}${keys.length > 8 ? ' …' : ''}`, ll.length && `채팅 로어북 ${ll.length}개: ${ll.map((l) => l.comment).join(', ')}`].filter(Boolean).join(' · ') || '리스 엔진으로 돌리는 중이에요.';
  };
  const start = async () => {
    info.textContent = '리스 엔진에 봇 넣는 중…';
    await saveNow();
    const bytes = new Uint8Array(await (await charxLite({ ...fixBotUser(b, user), playStyle: null })).arrayBuffer()); // 시험 화면은 밝아서 플레이 색은 빼요
    await E.load(bytes, safeName(b.name) + '.charx', user);
    E.setGreeting(gi - 1);
    await draw();
    showVars();
  };
  send.onclick = () => { const t = inp.value.trim(); if (!t) return; inp.value = ''; run(t); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send.click(); });
  const promptSheet = async (btn) => {
    busy(btn, true);
    try {
      const msgs = await E.preview();
      const tok = msgs.reduce((a, m) => a + estTokens(typeof m.content === 'string' ? m.content : JSON.stringify(m.content)), 0);
      sheet('🔎 AI가 받는 글',
        h('p', { class: 'hint' }, `리스가 지금 대화로 실제 만드는 요청이에요 (모델은 안 불러요). 메시지 ${msgs.length}개 · 약 ${tok.toLocaleString()}토큰`),
        msgs.map((m) => h('div', { class: 'diff' }, h('b', {}, { system: '⚙️ 시스템', user: '🙂 유저', assistant: '✨ 봇' }[m.role] || m.role), h('pre', {}, cut(typeof m.content === 'string' ? m.content : JSON.stringify(m.content), 6000)))));
    } catch (e) { toast(e.message, 6000); }
    busy(btn, false, '🔎 AI가 받는 글');
  };
  const modRow = mods.length ? h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px', margin: '2px 0 4px' } }, h('span', { class: 'hint' }, '봇에 넣을 기능:'),
    mods.map((m) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: embedOn(b).includes(m.kind), onchange: async (e) => { setEmbed(b, m.kind, e.target.checked); await saveNow(); await start(); } }), ' ' + m.label)), h('span', { class: 'hint', style: { flexBasis: '100%' } }, '체크한 기능은 이 봇 파일(💾 저장·📲 리스로 보내기)에 같이 들어가서, 리스에서 모듈을 따로 안 넣어도 돌아가요.')) : null;
  sheet(`시험 대화 · ${b.name || '봇'}`,
    h('p', { class: 'hint' }, '리스 엔진으로 돌려요: 로어북·정규식·트리거·Lua·상태창이 리스와 똑같이 움직여요. 답은 설정한 AI(구독·버텍스)가 써요.'),
    modRow,
    host, info,
    h('div', { class: 'row', style: { alignItems: 'flex-end' } }, h('div', { class: 'grow' }, inp), send),
    h('div', { class: 'row', style: { marginTop: '6px', flexWrap: 'wrap', gap: '6px' } },
      h('button', { class: 'btn small', onclick: () => { const m = E.messages(); if (m.length && m[m.length - 1].role === 'char') { E.popLast(); run(''); } } }, '↻ 다시 생성'),
      h('button', { class: 'btn small', onclick: async () => { E.reset(); await draw(); showVars(); } }, '처음부터'),
      h('button', { class: 'btn small', onclick: (e) => promptSheet(e.currentTarget) }, '🔎 AI가 받는 글'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small ai', onclick: (e) => voiceCheck(E.messages().map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.data })), user, e.currentTarget) }, '🗣 말투 점검'),
      h('button', { class: 'btn small ai', onclick: () => autoTestSheet() }, '🤖 자동 시험')));
  document.querySelector('.sheet-bg:last-of-type .sheet').classList.add('full');
  try { await start(); } catch (e) { info.textContent = ''; toast('리스 엔진이 봇을 못 열었어요: ' + (e.message || e), 8000); }
}

// ---------- ▶ 플레이: 긴 이야기 (리스 엔진 + 장기 기억) ----------
// 리스바드(BardWiki)의 생각을 빌려 새로 만든 것: 최근 대화만 원문으로 보내고, 오래된 일은
// 📖 이야기 위키(인물·장소·물건·세력 문서, 이름이 나올 때만) · 📌 지금 상황 · 📚 지난 줄거리(장·부 요약)로 넣어요.
// 기록은 "확정된 답"만 해요: 다음 말을 보낼 때 앞의 답을 기록(다시 생성한 후보는 기록 안 함).
// 기억은 이 대화의 채팅 로어북(localLore)에 들어가서, 대화 파일로 내보내면 포켓리스에서도 그대로 이어져요.
const PLAY_TAG = '[기록] ';
const playsKey = (botId) => 'plays:' + botId;
const playKey = (id) => 'play:' + id;
const KIND_LABEL = { person: '👤 인물', monster: '👹 괴물', place: '📍 장소', thing: '📦 물건', faction: '🏛 세력', event: '⚡ 사건', other: '📄 기타' };
const FACT_KIND = { death: '죽음·실종', promise: '약속·맹세', secret: '비밀', change: '영구 변화', rule: '금기·조건' };
const newMem = () => ({ now: '', looks: {}, wiki: [], events: [], eventAt: [], chapters: [], arcs: [], posters: [], chapN: 0, arcN: 0, recordedTo: 0, chapteredTo: 0, facts: [], threads: [], prev: null });
async function playList(botId) { return (await db.getKv(playsKey(botId))) || []; }
// 🍞 꺼짐 추적용 기록: 최근 40개 동작과 메모리를 이 기기에 적어 둬요. 앱이 꺼진 뒤 다시 열면 클라우드(botmaker_kv 'crash-report')로 보내서 원인을 볼 수 있어요
const crumbs = [];
function crumb(what, extra) {
  try {
    const m = performance.memory;
    crumbs.push({ t: Date.now(), w: what, ...(extra || {}), ...(m ? { heap: Math.round(m.usedJSHeapSize / 1e6) } : {}) });
    if (crumbs.length > 40) crumbs.shift();
    localStorage.setItem('gb.crumbs', JSON.stringify(crumbs));
  } catch (_) {}
}
try { window.addEventListener('error', (e) => crumb('error', { m: String(e.message || '').slice(0, 120) })); window.addEventListener('unhandledrejection', (e) => crumb('reject', { m: String((e.reason && e.reason.message) || e.reason || '').slice(0, 120) })); } catch (_) {}
try { new PerformanceObserver((l) => { for (const x of l.getEntries()) if (x.duration > 1500) crumb('longtask', { ms: Math.round(x.duration) }); }).observe({ entryTypes: ['longtask'] }); } catch (_) {}
async function playSave(p, pulled) {
  crumb('save', { turns: (p.snap?.message || []).length });
  if (!pulled) p.updated = Date.now();
  await db.setKv(playKey(p.id), p);
  const list = (await playList(p.botId)).filter((x) => x.id !== p.id);
  list.unshift({ id: p.id, title: p.title, updated: p.updated, turns: (p.snap?.message || []).length, ...(p.fork ? { fork: { root: p.fork.root, fromTitle: p.fork.fromTitle, at: p.fork.at } } : {}) });
  list.sort((a, c) => c.updated - a.updated);
  await db.setKv(playsKey(p.botId), list);
  if (!pulled) playPushSoon(p.id);
}
async function playRemove(p) {
  await db.setKv(playKey(p.id), null);
  await db.setKv(playsKey(p.botId), (await playList(p.botId)).filter((x) => x.id !== p.id));
  playPending.delete(p.id);
  cloud.playForget(db, p.id).catch(() => {});
  if (state.settings && state.settings.cloud) cloudDelLater('play', p.id);
}
// ☁️ 이야기도 클라우드로: 어느 기기에서든 같은 이야기를 이어 해요 (나중에 저장한 쪽이 이겨요)
const playPending = new Set();
// 이번에 연 뒤로 이야기 올리기에 쓴 양 (콘솔에서 playSent 로 봐요): bytes = 실제로 보낸 양, full = 통째로 보냈다면 들었을 양
const playSent = { n: 0, bytes: 0, full: 0 }; window.playSent = playSent;
let playPushTimer, playPushing = false;
function playPushSoon(id, ms = 6000) {
  if (!cloud.configured(state.settings)) return;
  playPending.add(id);
  clearTimeout(playPushTimer);
  playPushTimer = setTimeout(playFlush, ms);
}
async function playFlush() {
  crumb('flush');
  if (playPushing) { playPushSoon([...playPending][0], 2000); return; }
  playPushing = true;
  try {
    for (const id of [...playPending]) {
      playPending.delete(id);
      const p = await db.getKv(playKey(id));
      if (!p) continue;
      try { const r = await cloud.playPush(state.settings, db, { ...p, mem: { ...p.mem, prev: null } }, { force: playForce.delete(id) }); playSent.n++; playSent.bytes += r.bytes || 0; playSent.full += r.full || r.bytes || 0; playSent[r.mode] = (playSent[r.mode] || 0) + 1; cloudMark('ok'); if (r.mode === 'stale') playStaleNote(p); if (r.mode === 'conflict') playConflictNote(p); }
      catch (e) { playPending.add(id); cloudMark('bad', e.message); throw e; }
    }
  } catch (e) { console.warn('이야기 올리기 실패', e); }
  playPushing = false;
}
// 이 기기의 이야기가 클라우드에 안 올라갔을 때(다른 기기에서 더 진행했거나 그쪽에서 지움) 한 번 알려요. 예전엔 아무 말 없이 이 기기에만 남았어요
const staleTold = new Set();
function playStaleNote(p) {
  if (!p || staleTold.has(p.id)) return; staleTold.add(p.id);
  toast(`☁️ "${p.title || '이야기'}": 다른 기기에서 더 진행했거나 지운 이야기라, 여기서 쓴 내용은 클라우드에 올라가지 않았어요 (이 기기에는 그대로 있어요). 이야기를 나갔다 다시 열면 최신 것을 받을지 물어봐요`, 12000);
}
// 두 곳에서 같은 이야기가 따로 진행됐을 때: 덮지 않고 어느 쪽을 남길지 물어요
const playForce = new Set(), conflictTold = new Map();
function playConflictNote(p) {
  if (Date.now() - (conflictTold.get(p.id) || 0) < 60000) return; conflictTold.set(p.id, Date.now());
  toast(`☁️ "${p.title || '이야기'}"가 다른 곳(다른 기기·Claude)에서도 바뀌었어요. 덮지 않고 기다리는 중이에요`, 20000, ['어느 쪽 남길지 고르기', () => playConflictSheet(p.id)]);
}
function playConflictSheet(id) {
  const close = sheet('☁️ 이야기가 두 곳에서 달라졌어요',
    h('p', { class: 'hint' }, '이 기기에서 이어 쓴 것과, 클라우드(다른 기기나 Claude가 고친 것)가 서로 달라요. 둘을 합칠 수는 없어서 한쪽을 골라야 해요. 고르기 전까지 이 기기 것은 이 기기에만 있어요.'),
    h('div', { class: 'menu' },
      h('button', { onclick: async () => {
        close();
        try {
          const g = await cloud.playGet(state.settings, id);
          if (!g || !g.data || !g.data.id) { toast('클라우드에서 이야기를 못 받았어요'); return; }
          const mine = await db.getKv(playKey(id)); if (mine) await db.setKv('playbak:' + id, mine); // 이 기기 것은 사본으로 남겨요
          const pg = document.querySelector('.playpage'); if (pg) { if (pg.__close) pg.__close(); else pg.remove(); } // 먼저 옛 화면을 닫아요 (닫기 전에 저장하면 옛 화면이 다시 덮을 수 있어요)
          await cloud.playSeen(db, id, g.data, g.updated); const np = g.data; np.updated = g.updated; playPending.delete(id); await playSave(np, true);
          if (pg) playScreen(np);
          toast('☁️ 클라우드 것으로 바꿨어요 (이 기기에서 쓰던 건 사본으로 남겨 뒀어요)', 6000);
        } catch (e) { toast(e.message || String(e), 6000); }
      } }, h('b', {}, '☁️ 클라우드 것 받기'), h('small', {}, '다른 기기·Claude 쪽이 최신일 때. 이 기기에서 그 뒤에 쓴 답은 화면에서 사라져요 (사본은 남겨요)')),
      h('button', { onclick: () => { close(); playForce.add(id); playPushSoon(id, 200); toast('이 기기 것으로 올려요'); } }, h('b', {}, '📱 이 기기 것으로 덮기'), h('small', {}, '지금 이 화면의 이야기가 맞을 때. 다른 곳에서 진행한 부분은 사라져요'))));
}
document.addEventListener('visibilitychange', () => { if (document.hidden && playPending.size) { clearTimeout(playPushTimer); playFlush(); } });
// 이 봇의 이야기 목록을 클라우드와 맞춰요. 클라우드가 더 새로우면 목록에 ☁️ 표시만 해 두고, 열 때 받아요.
async function playCloudMerge(botId) {
  if (!cloud.configured(state.settings)) return false;
  const gone = new Set((await delQueue()).filter((x) => x.t === 'play').map((x) => x.id)); // 이 기기에서 지웠는데 아직 클라우드에 못 알린 이야기는 다시 받지 않아요
  const remote = (await cloud.playList(state.settings, botId)).filter((r) => !gone.has(r.id));
  let list = await playList(botId);
  const byId = new Map(list.map((x) => [x.id, x]));
  let changed = false;
  for (const r of remote) {
    const l = byId.get(r.id);
    if (r.deleted) {
      if (l && l.updated <= r.updated) { await db.setKv(playKey(r.id), null); list = list.filter((x) => x.id !== r.id); changed = true; }
      continue;
    }
    if (!l) { list.push({ id: r.id, title: r.title, updated: r.updated, turns: r.turns, cloud: true }); changed = true; }
    else if (l.updated < r.updated) { Object.assign(l, { title: r.title, updated: r.updated, turns: r.turns, cloud: true }); changed = true; }
  }
  const rIds = new Map(remote.map((r) => [r.id, r]));
  for (const l of list) { const r = rIds.get(l.id); if (!l.cloud && (!r || (!r.deleted && r.updated < l.updated))) playPushSoon(l.id, 500); }
  if (changed) { list.sort((a, c) => c.updated - a.updated); await db.setKv(playsKey(botId), list); }
  return changed;
}
// 이야기 열기: 클라우드 것이 더 새로우면 먼저 받아요
async function playLoad(x) {
  let p = await db.getKv(playKey(x.id));
  if (cloud.configured(state.settings) && (!p || x.cloud || (p.updated || 0) < x.updated)) {
    try {
      const g = await cloud.playGet(state.settings, x.id);
      if (g && g.data && g.data.id && (!p || (p.updated || 0) < g.updated)) { await cloud.playSeen(db, x.id, g.data, g.updated); p = g.data; p.updated = g.updated; await playSave(p, true); }
    } catch (e) { if (!p) throw e; toast('클라우드에서 최신 이야기를 못 받았어요. 이 기기에 있던 것으로 열어요', 6000); }
  }
  return p;
}
// 프롬프트 설정(기본·내 프롬프트·리스 프리셋)도 같이 써요
const b64u8 = (u8) => { let t = ''; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(t); };
const u8b64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
async function playPromptPush() {
  state.settings.playPromptAt = Date.now(); await saveSettings();
  if (!cloud.configured(state.settings)) return;
  const pr = await db.getKv('playPreset');
  cloud.kvPut(state.settings, 'playPrompt', state.settings.playPromptAt, { mode: state.settings.playPromptMode || 'basic', prompt: state.settings.playPrompt || '', preset: pr && pr.bytes ? { name: pr.name, file: pr.file, b64: b64u8(new Uint8Array(pr.bytes)) } : null }).catch((e) => cloudMark('bad', e.message));
}
async function playPromptPull() {
  if (!cloud.configured(state.settings)) return;
  try {
    const g = await cloud.kvGet(state.settings, 'playPrompt');
    if (!g || !g.data || g.updated <= (state.settings.playPromptAt || 0)) return;
    const d = g.data;
    Object.assign(state.settings, { playPromptMode: d.mode || 'basic', playPrompt: d.prompt || '', playPromptAt: g.updated });
    await db.setKv('playPreset', d.preset && d.preset.b64 ? { name: d.preset.name, file: d.preset.file, bytes: u8b64(d.preset.b64) } : null);
    await saveSettings();
  } catch (e) { console.warn('프롬프트 설정 받기 실패', e); }
}
// 🎨 공방 주소: 팟을 새로 만들 때마다 주소가 바뀌어요. 지금 주소는 내 클라우드 'gongbangUrl' 에 적혀 있고(비밀번호 없음),
// 앱이 열릴 때·돌아올 때·그림 그리기 전에 읽어서 알아서 따라가요. 비밀번호는 podSync 를 켠 경우만 'pod' 에 같이 둬요.
const podClean = (u) => String(u || '').trim().replace(/\/+$/, '');
async function podPush(urlToo = true) {
  const s = state.settings;
  s.podAt = Date.now(); if (urlToo) s.podUrlAt = s.podAt; await saveSettings();
  if (!cloud.configured(s)) return;
  try {
    if (urlToo && podClean(s.podUrl)) await cloud.kvPut(s, 'gongbangUrl', s.podUrlAt, { url: podClean(s.podUrl) });
    if (s.podSync) await cloud.kvPut(s, 'pod', s.podAt, { url: s.podUrl || '', password: s.podPassword || '' });
  } catch (e) { cloudMark('bad', e.message); }
}
let podPullAt = 0, podPulling = null;
async function podPull(force = true) {
  const s = state.settings;
  if (!cloud.configured(s)) return false;
  if (podPulling) return podPulling;
  if (!force && Date.now() - podPullAt < 30000) return false;
  podPulling = (async () => {
    try {
      const [g, u] = await Promise.all([cloud.kvGet(s, 'pod').catch(() => null), cloud.kvGet(s, 'gongbangUrl').catch(() => null)]);
      podPullAt = Date.now();
      const before = podClean(s.podUrl); let got = false;
      if (g && g.data && g.data.url && g.updated > (s.podAt || 0)) {
        if (g.updated > (s.podUrlAt || 0)) { s.podUrl = g.data.url; s.podUrlAt = g.updated; }
        Object.assign(s, { podPassword: g.data.password || '', podAt: g.updated, podSync: true }); got = true;
      }
      if (u && u.data && u.data.url && u.updated > (s.podUrlAt || 0)) { s.podUrl = u.data.url; s.podUrlAt = u.updated; got = true; }
      if (!got) return false;
      await saveSettings();
      if (before && podClean(s.podUrl) !== before) toast('🎨 공방 주소가 새 팟으로 바뀌어서 알아서 맞췄어요', 5000);
      return true;
    } catch (e) { console.warn('공방 주소 받기 실패', e.message); return false; }
    finally { podPulling = null; }
  })();
  return podPulling;
}
// 공방 연결 창: 플레이 화면 등에서 바로 열어요. 저장하기 전에 연결을 확인해요.
function podSheet(onDone) {
  const s = state.settings;
  const hasCloud = cloud.configured(s);
  const url = h('input', { type: 'text', value: s.podUrl || '', placeholder: 'https://xxxx-8080.proxy.runpod.net', inputmode: 'url', autocapitalize: 'off' });
  const pw = h('input', { type: 'password', value: s.podPassword || '', placeholder: '공방 비밀번호' });
  const sync = h('input', { type: 'checkbox', checked: hasCloud && s.podSync !== false });
  const msg = h('p', { class: 'hint' }, '');
  const naiTok = h('input', { type: 'password', placeholder: 'pst-… (붙여넣기)', autocomplete: 'off' });
  const c = sheet('🎨 공방 연결',
    h('p', { class: 'hint' }, '삽화는 런팟 공방이 그려요. 주소와 비밀번호를 한 번만 넣으면 돼요. 공방(런팟)이 꺼져 있으면 삽화만 안 되고 이야기는 그대로 할 수 있어요.'),
    h('label', { class: 'f' }, '공방 주소'), url,
    h('label', { class: 'f' }, '공방 비밀번호'), pw,
    hasCloud ? h('label', { class: 'chk', style: { marginTop: '10px' } }, sync, ' 다른 기기에서도 쓰기 (내 클라우드에 주소와 비밀번호를 같이 저장)') : h('p', { class: 'hint' }, '☁ 클라우드를 연결해 두면 한 번 넣은 주소를 다른 기기에서도 쓸 수 있어요.'),
    msg,
    nai.hasToken(s) ? '' : h('div', { class: 'card', style: { marginTop: '10px' } },
      h('b', {}, '🖼 런팟 없이 NAI로 그리기'),
      h('p', { class: 'hint' }, 'NAI 토큰(pst-…)을 넣으면 공방 없이 NAI로 그려요.'),
      naiTok,
      h('button', { class: 'btn', onclick: async () => { const v = naiTok.value.trim(); if (!v) { msg.textContent = '토큰을 넣어 주세요'; return; } s.naiToken = v; s.naiTokenAt = Date.now(); await saveSettings(); naiTokenPushSoon(); c(); toast('🖼 NAI로 그려요', 3000); if (onDone) onDone(); } }, 'NAI로 그리기')),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      h('button', { class: 'btn primary', onclick: async (e) => {
        const btn = e.currentTarget;
        const u = url.value.trim().replace(/\/+$/, '');
        if (!/^https?:\/\//.test(u)) { msg.textContent = '주소는 https:// 로 시작해야 해요.'; return; }
        const next = { ...s, podUrl: u, podPassword: pw.value };
        btn.disabled = true; msg.textContent = '공방에 연결해 보는 중…';
        let ok = false, why = '';
        try { await gb.health(next); ok = true; } catch (err) { why = err.message || String(err); }
        btn.disabled = false;
        if (!ok && !confirm(`공방에 연결하지 못했어요: ${why}\n\n공방이 꺼져 있거나 주소·비밀번호가 다를 수 있어요. 그래도 저장할까요?`)) { msg.textContent = '연결 실패: ' + why; return; }
        Object.assign(s, { podUrl: u, podPassword: pw.value, podSync: hasCloud && sync.checked });
        await podPush();
        c(); toast(ok ? '🎨 공방에 연결했어요' : '저장했어요. 공방을 켠 뒤 다시 해 보세요', 4000);
        if (ok && onDone) onDone();
      } }, '연결 확인하고 저장'),
      hasCloud ? h('button', { class: 'btn', onclick: () => { c(); podPower(onDone); } }, '⚡ 공방 켜기') : '',
      h('button', { class: 'btn', onclick: () => c() }, '취소')));
}
// ⚡ 공방 켜기·끄기: 앱에서 바로 런팟을 켜요. 지금 팟에 GPU 자리가 없으면 예전 팟 → 새 팟 순으로 알아서 바꾸고,
// 바뀐 주소는 클라우드 'gongbangUrl' 에 적혀서 모든 기기가 따라가요 (수파베이스 함수 gongbang-pod).
let podWaitTimer = null;
function podPower(onReady) {
  const s = state.settings;
  if (!cloud.configured(s)) { toast('☁️ 클라우드를 먼저 연결해야 앱에서 공방을 켤 수 있어요', 6000); return; }
  const info = h('div', { class: 'hint', style: { whiteSpace: 'pre-line' } }, '공방 상태를 보는 중…');
  const note = h('div', { class: 'hint', style: { whiteSpace: 'pre-line', fontWeight: '600' } }, '');
  const wait = h('div', { class: 'hint', style: { whiteSpace: 'pre-line' } }, '');
  const keyBox = h('div', { style: { display: 'none' } });
  const btns = h('div', { class: 'row', style: { marginTop: '10px', gap: '6px', flexWrap: 'wrap' } });
  const c = sheet('⚡ 공방 켜기·끄기',
    h('p', { class: 'hint' }, '켜는 동안 시간당 요금이 나가요(4090 약 $0.89). 지금 팟에 빈 GPU 가 없으면 같은 저장공간으로 다른 팟을 알아서 켜거나 새로 만들어요. 그림·설정은 저장공간에 있어서 그대로예요. 60분 동안 안 쓰면 알아서 꺼져요.'),
    info, note, wait, keyBox, btns);
  const fmtPod = (p) => p ? `${p.name || p.id} · ${String(p.gpu || '').replace('NVIDIA ', '').replace('GeForce ', '')}${p.cost != null ? ` · 시간당 $${p.cost}` : ''}` : '';
  const say = (t) => { info.textContent = t; };
  const waitReady = async () => {
    clearInterval(podWaitTimer);
    await podPull(true);
    const t0 = Date.now();
    const tick = async () => {
      const min = Math.floor((Date.now() - t0) / 60000);
      try {
        await gb.health(state.settings);
        clearInterval(podWaitTimer); podWaitTimer = null;
        if (wait.isConnected) wait.textContent = '✅ 공방이 준비됐어요. 이제 그림을 그릴 수 있어요.';
        toast('🎨 공방이 준비됐어요', 5000);
        if (onReady) onReady();
      } catch (e) {
        if (min >= 30) { clearInterval(podWaitTimer); podWaitTimer = null; if (wait.isConnected) wait.textContent = '30분이 지나도 공방이 답하지 않아요. 런팟 화면에서 팟 기록(로그)을 봐 주세요.'; return; }
        if (wait.isConnected) wait.textContent = (`⏳ 공방이 켜지는 중이에요 (${min}분 지남). 보통 3~5분, 새 팟이면 15~20분 걸려요. 이 창을 닫아도 계속 확인해요.`);
      }
    };
    podWaitTimer = setInterval(tick, 15000); tick();
  };
  const askKey = (why) => {
    const inp = h('input', { type: 'password', placeholder: 'rpa_… 로 시작하는 런팟 API 키', autocomplete: 'off' });
    keyBox.style.display = '';
    keyBox.replaceChildren(
      h('p', { class: 'hint' }, why || '처음 한 번만: 런팟 API 키가 있어야 앱에서 켤 수 있어요. 런팟 사이트 → Settings → API Keys → Create API Key (권한 All) 로 만든 키를 붙여 넣어 주세요. 키는 내 클라우드의 잠긴 칸에만 저장되고 앱·다른 기기에는 다시 보이지 않아요.'),
      h('a', { href: 'https://console.runpod.io/user/settings', target: '_blank', rel: 'noopener', class: 'hint' }, '런팟 API 키 만들러 가기 ↗'),
      inp,
      h('button', { class: 'btn primary', style: { marginTop: '8px' }, onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true; say('키를 확인하는 중…');
        try { const r = await cloud.pod(s, 'setKey', { key: inp.value }); toast(r.message || '저장했어요'); keyBox.style.display = 'none'; await load(); }
        catch (err) { say('⚠️ ' + err.message); }
        btn.disabled = false;
      } }, '키 저장'));
  };
  const act = async (action, btn) => {
    if (action === 'stop' && !confirm('공방(런팟)을 끌까요? 그리는 중인 그림이 있으면 멈춰요.')) return;
    btns.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    note.textContent = action === 'start' ? '⚡ 켜는 중… 자리가 없으면 다른 팟을 찾아요 (최대 1분)' : '끄는 중…';
    try {
      const r = await cloud.pod(s, action);
      if (r.needKey) { askKey(); return; }
      if (r.busy) { note.textContent = r.message; return; }
      if (action === 'start') {
        if (!r.ok) { note.textContent = ('😥 ' + (r.message || '켜지 못했어요') + (r.tried && r.tried.length ? `\n(시도: ${r.tried.map((x) => x.name || x.gpu).join(', ')})` : '')); return; }
        if (r.replaced) toast('🔁 ' + r.message, 7000); else toast(r.message, 4000);
        note.textContent = (r.replaced ? '🔁 ' : '') + r.message;
        await waitReady();
        await load();
      } else {
        clearInterval(podWaitTimer); podWaitTimer = null;
        note.textContent = r.message || '껐어요'; wait.textContent = ''; toast(r.message || '껐어요');
        await load();
      }
    } catch (err) { note.textContent = '⚠️ ' + err.message; }
    finally { btns.querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
  };
  const load = async () => {
    try {
      const r = await cloud.pod(s, 'status');
      if (r.needKey) { say('런팟 키가 아직 없어요.'); askKey(); btns.replaceChildren(); return; }
      const run = r.running;
      say(run ? `🟢 켜져 있어요: ${fmtPod(run)}${run.status !== 'RUNNING' ? ` (${run.status})` : ''}` : `⚪ 꺼져 있어요${r.current ? ` · 마지막 팟 ${(r.pods.find((p) => p.id === r.current) || {}).name || r.current}` : ''}`);
      btns.replaceChildren(
        run ? '' : h('button', { class: 'btn primary', onclick: (e) => act('start', e.currentTarget) }, '⚡ 공방 켜기'),
        run ? h('button', { class: 'btn', onclick: (e) => act('stop', e.currentTarget) }, '⏹ 공방 끄기') : '',
        run && !podWaitTimer ? h('button', { class: 'btn', onclick: () => waitReady() }, '준비됐는지 확인') : '',
        h('button', { class: 'btn small', onclick: () => askKey('런팟 API 키를 바꿀 때만 새로 넣어 주세요.') }, '🔑 키 바꾸기'),
        h('button', { class: 'btn small', onclick: () => c() }, '닫기'));
      if (run && run.id !== podIdOf(s.podUrl)) await podPull(true);
    } catch (err) { say('⚠️ ' + err.message); btns.replaceChildren(h('button', { class: 'btn', onclick: () => load() }, '다시 보기')); }
  };
  load();
}
const podIdOf = (u) => (String(u || '').match(/https?:\/\/([a-z0-9]+)-8080\.proxy\.runpod\.net/i) || [])[1] || '';
// 📜 옛 기억 찾기: 지금 말·직전 답과 글자(두 글자 묶음)가 많이 겹치는 오래된 사건 줄과 옛 대화 원문을 골라요.
// 요약으로 뭉개진 아주 오래전 일도, 이름·물건·장소가 다시 나오면 그때의 원래 기록을 꺼내 와요.
const bigrams = (t) => { const s = String(t || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' '); const out = new Set(); for (const w of s.split(' ')) for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2)); return out; };
const gramCache = new Map(); // 같은 글은 한 번만 쪼개요 (몇천 턴에서도 빠르게)
const gramsOf = (t) => { let g = gramCache.get(t); if (!g) { if (gramCache.size > 20000) gramCache.clear(); g = bigrams(t); gramCache.set(t, g); } return g; };
// 🔤 같은 뜻 다른 말: 지금 말에 한쪽이 나오면 나머지 말로도 찾아요 (임베딩 없이 흔한 상황 말만 · 보야지 뜻 검색을 켜면 그것과 합쳐져요)
const SAME_MEANING = [
  ['실종', '행방불명', '사라졌', '연락 두절', '소식이 끊', '없어졌'], ['조사', '취조', '심문', '진술', '참고인', '조사받'], ['체포', '연행', '잡혀', '구속', '수갑', '붙잡'],
  ['입원', '병원', '치료', '수술', '응급실', '병실'], ['죽었', '사망', '숨졌', '숨을 거', '목숨을 잃', '전사', '순직'], ['구조', '구출', '살려', '빼냈', '건져'],
  ['약속', '맹세', '다짐', '계약', '언약'], ['배신', '뒤통수', '등을 돌', '팔아넘'], ['고백', '좋아한다', '사랑한다', '마음을 전'], ['싸움', '전투', '교전', '격돌', '맞붙'],
  ['도망', '달아', '탈출', '빠져나'], ['돈', '현금', '빚', '대금', '값'], ['비밀', '숨기', '감추', '모르게'], ['다쳤', '부상', '상처', '피를 흘', '쓰러졌'],
  ['떠났', '출발', '떠나', '이사', '옮겨'], ['돌아왔', '귀환', '복귀', '돌아온', '풀려났', '퇴원'],
];
function recallDocs(mem, msgs, keep, query, b, user, skip = null) {
  const qDays = new Set([...String(query || '').matchAll(/D\s*\+\s*(\d+)(?!\d)/gi)].map((m) => +m[1]));
  const docs = [];
  mem.events.forEach((e, i) => { if (i < mem.chapteredTo) { const w = (String((mem.eventWhen || [])[i] || '').match(/D\s*\+\s*\d+/) || [''])[0].replace(/\s/g, ''); docs.push({ kind: 'e', text: w && !String(e).replace(/\s/g, '').includes(w) ? `[${w} 무렵] ${e}` : e, at: (mem.eventAt || [])[i], day: dayOf(/D\s*\+\s*\d+/.test(e) ? e : (mem.eventWhen || [])[i]) }); } }); // 언제 일인지 같이 (같은 곳에서 비슷한 일이 여러 번 있었을 때 헷갈리지 않게)
  const cutAt = keep > 0 ? msgs.length - keep : 0;
  for (let i = 0; i < cutAt; i++) if (!(skip && skip.has(i))) docs.push({ kind: 'm', text: msgText(msgs[i], b, user), at: i, day: qDays.size ? dayOf((String(msgs[i].data || '').match(/\[시기\s*[:：]\s*([^\]]{1,30})\]/) || [])[1]) : null }); // ⚠️ 기억과 어긋난다고 경고가 뜬 채 남은 답은 옛 기억으로 꺼내지 않아요
  return docs;
}
function recallOld(mem, msgs, keep, query, b, user, extra = '', skip = null, pre = null) {
  // 지금 말이 두 배로 중요해요(직전 답은 거들기만)
  const q = new Map();
  for (const x of bigrams(extra)) q.set(x, 1);
  for (const x of bigrams(query)) q.set(x, 2);
  { const all = `${query}\n${extra}`; for (const g of SAME_MEANING) if (g.some((w) => all.includes(w))) for (const w of g) for (const x of bigrams(w)) if (!q.has(x)) q.set(x, 1); }
  // 지금 말·직전 답에 나온 인물(이야기 근황에 있는 사람)의 이름이 든 옛 기록은 조금 더 앞으로 (누가 겪은 일인지로 찾기)
  const who = Object.keys(mem.cast || {}).filter((n) => n.length >= 2 && n !== user).map((n) => personKeys(mem, b, n).filter((k) => !GENERIC_NAME.test(k) || k === n)).filter((ks) => ks.some((k) => query.includes(k) || String(extra).includes(k)));
  // 지금 말에 나온 다른 이름(예: "은재 엄마")이 기억 문서의 키면 그 사람 이름(서정미)으로도 찾아요
  { const ql = String(query || '').toLowerCase(); for (const w of mem.wiki || []) if (w && w.name && (w.keys || []).some((k) => String(k || '').trim().length >= 2 && ql.includes(String(k).toLowerCase())) && !ql.includes(String(w.name).toLowerCase())) for (const x of bigrams(w.name)) if (!q.has(x)) q.set(x, 2); }
  if (!q.size) return '';
  // "D+4 아침"처럼 날짜를 짚으면 그날 일을 먼저 (날마다 되풀이되는 배식·순찰 같은 장면에서 그날 것을 고르게)
  const qDays = new Set([...String(query || '').matchAll(/D\s*\+\s*(\d+)(?!\d)/gi)].map((m) => +m[1]));
  const docs = pre ? pre.docs : recallDocs(mem, msgs, keep, query, b, user, skip);
  if (!docs.length) return '';
  const grams = docs.map((d) => gramsOf(d.text));
  const df = new Map();
  for (const g of grams) for (const x of g) df.set(x, (df.get(x) || 0) + 1);
  const N = docs.length;
  const scored = docs.map((d, i) => {
    let sc = 0, hits = 0; const dm = qDays.size && d.day != null && qDays.has(d.day);
    for (const x of grams[i]) if (q.has(x)) { const f = df.get(x); if (f / N <= (dm ? 0.5 : 0.12) || N < 8) { sc += q.get(x) * Math.log(1 + N / f); hits++; } }
    if (dm) { sc += 6; hits++; }
    const wn = who.filter((ks) => ks.some((k) => d.text.includes(k))).length; if (wn && hits) sc += 2.5 * wn;
    return { d, i, sc: sc / Math.sqrt(1 + grams[i].size / 40), hits };
  }).filter((x) => x.hits >= 2 && x.sc > 3).sort((a, c) => c.sc - a.sc);
  // 🧠 뜻 검색(보야지)을 켰으면: 글자 순위와 뜻 순위를 합쳐요(RRF). 켜져 있지 않으면 scored 그대로예요.
  if (pre && pre.sem && pre.sem.size) {
    const semList = [...pre.sem.entries()].sort((a, c) => c[1] - a[1]).slice(0, 12);
    const rrf = new Map(); const by = new Map(scored.map((x) => [x.i, x]));
    scored.forEach((x, r) => rrf.set(x.i, 1 / (60 + r)));
    semList.forEach(([i], r) => { rrf.set(i, (rrf.get(i) || 0) + 1 / (60 + r)); if (!by.has(i) && docs[i]) by.set(i, { d: docs[i], i, sc: 0, hits: 0 }); });
    scored.splice(0, scored.length, ...[...rrf.entries()].sort((a, c) => c[1] - a[1]).map(([i]) => by.get(i)).filter(Boolean));
  }
  const ev = scored.filter((x) => x.d.kind === 'e').slice(0, 6);
  const seen = new Set();
  const raw = scored.filter((x) => x.d.kind === 'm' && !seen.has(x.d.text.slice(0, 200)) && seen.add(x.d.text.slice(0, 200))).slice(0, 3);
  if (!ev.length && !raw.length) return '';
  return [ev.length && '오래전에 있었던 일:\n' + ev.map((x) => '- ' + x.d.text).join('\n'),
    raw.length && '그때 실제로 오간 말(원문 일부):\n' + raw.sort((a, c) => a.d.at - c.d.at).map((x) => `(#${x.d.at + 1}) ${cut(x.d.text, 700)}`).join('\n\n')].filter(Boolean).join('\n\n');
}
// 🧍 인물의 지금 모습: perm(영구 변화) · form(변신) · outfit(지금 옷) · temp(일시 상태). 칸마다 {ko, tags(영어 그림 태그)}
const LOOK_PARTS = [['age', '시기(자라거나 늙은 지금 모습)'], ['perm', '몸의 변화(계속 남음)'], ['form', '변신·각성 상태'], ['outfit', '지금 옷차림'], ['held', '지금 손에 든 장비'], ['temp', '지금 상태(곧 사라짐)']];
const lookText = (lk) => LOOK_PARTS.map(([k, t]) => (lk && lk[k] && String(lk[k].ko || '').trim() ? `- ${t}: ${k === 'outfit' && lk[k].name ? `[${lk[k].name}] ` : ''}${k === 'age' && lk[k].label ? `[${lk[k].label}] ` : ''}${lk[k].ko.trim()}` : '')).filter(Boolean).join('\n')
  + (lk && (lk.wardrobe || []).length > 1 ? `\n- 이 이야기에서 입었던 다른 옷차림: ${lk.wardrobe.filter((o) => !lk.outfit || o.name !== lk.outfit.name).slice(-8).map((o) => o.name).join(', ')}` : '');
// 🔁 오랜만에 다시 나온 인물: 한참 안 나오다 지금 말·직전 답에 다시 나오면, 그 인물의 마지막 상태·위치·관계·말투를 이번 턴에만 짧게 다시 알려 줘요 (최대 4명 · AI 호출 없음)
const BACK_GAP = 24; // 마지막 기록에서 이만큼(메시지 수) 지나 있어야 "오랜만"
const personKeys = (mem, b, name) => {
  const wk = (mem.wiki || []).find((y) => y.name === name); const lo = b.lore.find((l) => !groupIdOf(l) && kindOf(l) === 'person' && l.name === name);
  // 봇 작가가 부르는 말을 정해 둔 인물은 그 말을 믿어요. '윤소리'의 '소리'처럼(지금 이름은 윤채율) 흔한 말이 되는 이름은 작가가 일부러 뺐는데,
  // 여기서 이름만 덧붙이면 "비명 소리"가 든 남의 사건이 윤소리의 '최근 겪은 일'로 새어 들어갔어요 (진짜 Claude 62턴 시험)
  const given = /^[가-힣]{3}$/.test(name) ? name.slice(1) : '';
  const authored = !!(lo && (lo.keys || []).some((k) => String(k || '').trim().length >= 2));
  const ks = new Set([name, ...((wk && wk.keys) || []).filter((k) => !(authored && String(k || '').trim() === given)), ...((lo && lo.keys) || [])].map((k) => String(k || '').trim()).filter((k) => k.length >= 2));
  if (given && (!authored || ks.has(given))) ks.add(given); // 한국 이름은 이름만 불러도
  return [...ks];
};
function returnLore(mem, b, msgs, query) {
  const low = String(query || '').toLowerCase();
  if (!low || !Object.keys(mem.cast || {}).length) return [];
  const older = msgs.slice(-40, -2).map((m) => String(m.data || '').toLowerCase());
  const out = [];
  for (const [name, c] of Object.entries(mem.cast)) {
    if (!c || msgs.length - (c.at || 0) < BACK_GAP) continue;
    const ks = personKeys(mem, b, name).map((k) => k.toLowerCase());
    if (!ks.some((k) => low.includes(k))) continue; // 지금 말에 안 나오면 건너뜀
    if (older.some((t) => ks.some((k) => t.includes(k)))) continue; // 최근에도 나왔으면 오랜만이 아님
    const rels = Object.values(mem.rels || {}).filter((r) => r && r.label && (r.a === name || r.b === name)).sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 3).map((r) => `${r.a === name ? r.b : r.a}: ${r.label}`);
    const lk = lookText((mem.looks || {})[name]);
    out.push({ at: c.at || 0, line: `- ${name} — 마지막으로 나온 때 ${c.when || '?'} / 있던 곳 ${c.where || '?'} / 하던 일 ${c.doing || '?'} / 상태 ${c.state || '멀쩡'}${c.mood ? ' / 표정 ' + c.mood : ''}${c.depth ? ' / 단계 ' + c.depth : ''}${rels.length ? ' / 사이 ' + rels.join(', ') : ''}${c.voice ? ' / 말투 ' + clip(c.voice, 60) : ''}${lk ? '\n  ' + lk.split('\n').slice(0, 3).join('; ') : ''}` });
  }
  if (!out.length) return [];
  const pick = out.sort((x, y) => x.at - y.at).slice(0, 4); // 가장 오래 안 나온 사람부터
  return [{ name: '🔁 오랜만에 다시 나온 인물', always: true, order: 690, content: `[오랜만에 다시 나온 인물 — 마지막으로 나왔을 때의 모습이야. 그 사이 이야기 속 시간이 지났다면 자연스럽게 달라졌을 수 있지만, 아래 상태·관계·말투를 이어 쓰고 어기지 마]\n${pick.map((x) => x.line).join('\n')}` }];
}
// 📅 일정 지키기: 설정(로어북·시나리오)에 "D+10 …" 처럼 적힌 앞날 일정을 뽑아, 이야기 속 지금 날짜와 비교해요 (AI 호출 없음)
const dayOf = (t) => { const x = String(t || ''); const m = x.match(/D\s*\+\s*(\d+)/i) || x.match(/(\d+)\s*일\s*(?:차|째)/); return m ? +m[1] : null; };
function scheduleOf(b) {
  const out = []; const seen = new Set();
  const srcs = [['시나리오', b.scenario || ''], ...b.lore.filter((l) => l && !groupIdOf(l)).map((l) => [l.name || '', plain(l.content || '')])];
  for (const [who, text] of srcs) {
    if (!/D\s*\+\s*\d/i.test(text)) continue;
    for (const seg of text.split(/\n|(?<=[.。!?])\s+/)) {
      if (!/D\s*\+\s*\d/i.test(seg) || /^\s*\[?(?:관계|티어|소지|소속|장소)·자동/.test(seg)) continue;
      const m = seg.match(/D\s*\+\s*(\d+)/i); const day = +m[1];
      if (!day || /기준(?:일|점)?|정의|D\s*\+\s*0\b/.test(seg)) continue;
      const k = day + seg.slice(0, 40); if (seen.has(k)) continue; seen.add(k);
      out.push({ day, who, text: clip(seg.replace(/\s+/g, ' ').trim(), 90) });
    }
  }
  return out.sort((x, y) => x.day - y.day);
}
const FLASH_RE = /회상|기억|떠올|예전|그날|그때|전에|이었|였던|했던|꿈|과거|옛/;
// 실종자가 다시 나오는 '찾은 장면'에 흔히 나오는 말 (답 전체에서 찾아요)
const KIN_AFTER = /^\s*(?:씨\s*)?(?:의\s*)?(?:마누라|아내|와이프|남편|신랑|부인|집사람|아들|딸|자식|애들|엄마|아빠|어머니|아버지|어머님|아버님|가족|식구|유족|동생|형님|누나|오빠|언니|조카|손자|손녀|할머니|할아버지|댁|네\s*(?:집|가족|식구|애|아이)|친구|동료|딸내미|아들내미)/;
const GENERIC_NAME = /^[가-힣]{1,2}\s*(씨|군|양|님|형|누나|언니|오빠|선배|후배|아저씨|아줌마|아주머니|할머니|할아버지|할매|할배|영감|노인|사장|사장님|반장|팀장|과장|부장|실장|소장|순경|경장|경사|경위|형사|대원|병장|상병|일병|이병|하사|중사|상사|소위|중위|대위|소령|중령|대령|기사|선생|선생님|교수|박사|원장|씨네|씨 아저씨|씨 할머니)$/;
// '점장'·'선생님'처럼 직함만인 부르는 말은 다른 사람일 때가 많아 사망 경고에 쓰지 않아요 (문기태 점장이 죽은 뒤 새 점장 얘기에도 경고가 떴어요)
const TITLE_ONLY = /^(?:점장|사장|반장|팀장|과장|부장|실장|소장|원장|국장|선생|교수|박사|기사|의사|간호사|아저씨|아줌마|할머니|할아버지|형|누나|언니|오빠|선배|후배|순경|경장|경사|경위|형사|대원|병장|상병|일병|이병|하사|중사|상사|소위|중위|대위|소령|중령|대령|사모|사부|스승|주인|이모|삼촌)(?:님)?$/;
const FOUND_RE = /찾았|찾아냈|찾아 ?냈|발견|살아\s*(?:있|돌아|서|남)|무사|생존|생환|귀환|구조|구출|돌아왔|돌아온|나타났|재회|갇혀\s*있었|끌어안|부둥켜|명단|기적|어디\s*(?:있었|갔었)/;
// ⚰️ 지금 죽었거나 실종된 사람: 인물 근황의 상태 + '죽음' 사실. 사실 문장에서 목적어·곁사람(유하린을 감싸다…)으로만 나온 이름은 빼고,
// 그 뒤 근황이 살아 있는 상태로 다시 적힌 사람(찾음·되살아남)도 빼요
const GONE_RE = /사망|죽음|숨졌|숨짐|전사|실종|순직/;
// 🧭 인물의 지금 처지를 네 갈래로: dead(사망) · missing(행방을 아무도 모름) · away(조사·입원·연행·출장처럼 있는 곳을 아는 '자리 비움') · here
// "해경에 조사받으러 감"을 실종처럼 다뤄서, 몇 턴 뒤 그 사람이 다시 나오면 경고·되물음이 생기던 문제를 막아요
const ST_DEAD_RE = /사망|죽음|숨졌|숨짐|전사|순직|즉사|시신/;
const MISSING_RE = /실종|행방\s*불명|행불|연락\s*두절|소식이?\s*끊|생사\s*불명|행방을\s*모름/;
// '이송 통보를 들음'·'대피소에서 밥 먹는 중'은 아직 그 자리에 있어요 (진짜 Claude 시험: 체육관에 앉아 있는 사람들이 [자리 비움]으로 나왔어요)
const AWAY_RE = /조사\s*(?:를\s*)?받|참고인|피의자|취조|심문|진술|연행|체포|구금|구속|수감|구치소|유치장|교도소|감옥|입원|병원|병실|응급실|중환자실|수술\s*(?:을\s*)?받|치료\s*(?:를\s*)?받|치료\s*중|(?:격리|요양|대피|피신|피난|출장|파견|이송|호송|후송|입대)(?!\s*(?:소|처|시설|통보|대상|명단|예정|준비|명령|령|계획|지시|얘기|이야기|소식|문제|여부|버스|차량|을\s*기다|를\s*기다|하라|시키|안내|방송|훈련))|붙잡혀|잡혀\s*감|끌려\s*감|끌려갔/;
const UNKNOWN_WHERE = /^\s*(?:\?|모름|불명|알\s*수\s*없음|행방\s*불명|어딘가|미상|-)?\s*$/;
// ✏️ 작가가 👥 인물 근황에서 처지를 직접 고칠 때 (사망·실종 사실도 같이 맞춰요)
function castSetStatus(mem, name, v, note = '') {
  const c = ((mem.cast ||= {})[name] ||= { where: '', doing: '', state: '', at: mem.recordedTo || 0, when: mem.when || '' });
  const before = { where: c.where, doing: c.doing, state: c.state, when: c.when, at: c.at };
  const strip = (t) => String(t || '').replace(ST_DEAD_RE, '').replace(MISSING_RE, '').replace(/^[\s,·/]+|[\s,·/]+$/g, '');
  if (v === 'dead') c.state = '사망';
  else if (v === 'missing') { c.state = '실종'; c.where = '?'; }
  else if (v === 'away') { c.state = strip(c.state); if (!AWAY_RE.test(`${c.doing} ${c.state}`)) c.doing = (note || '잠시 자리를 비움 (조사·입원 등)').slice(0, 80); }
  else { c.state = strip(c.state); if (AWAY_RE.test(c.doing || '') || /^\?$/.test(c.where || '')) { c.doing = (note || '돌아옴').slice(0, 80); if (/^\?$/.test(c.where || '')) c.where = ''; } }
  if (note && v !== 'away' && v !== 'here') c.doing = note.slice(0, 80);
  c.hist = castHistPush(before, c);
  if (v === 'here' || v === 'away') for (const f of (mem.facts || []).filter((f) => f.kind === 'death' && !f.done && (f.who || []).includes(name))) Object.assign(f, { kind: 'change', text: `${f.text} → ${note || (v === 'away' ? '살아 있음(자리 비움)' : '돌아옴')}`.slice(0, 120) });
  if (v === 'dead' && !(mem.facts || []).some((f) => f.kind === 'death' && (f.who || []).includes(name) && !f.done)) (mem.facts ||= []).push({ id: crypto.randomUUID(), kind: 'death', text: `${name} 사망${note ? ' — ' + note : ''} (작가가 고침)`.slice(0, 120), who: [name], at: mem.recordedTo || 0, when: mem.when || '', src: 'user' });
}
function castStatus(c) {
  if (!c) return 'here';
  const st = String(c.state || '');
  if (ST_DEAD_RE.test(st)) return 'dead';
  if (MISSING_RE.test(st)) return !UNKNOWN_WHERE.test(String(c.where || '')) && AWAY_RE.test(`${c.where || ''} ${c.doing || ''}`) && !MISSING_RE.test(`${c.where || ''} ${c.doing || ''}`) ? 'away' : 'missing'; // 있는 곳을 아는 조사·입원이면 실종이 아니에요
  if (MISSING_RE.test(`${c.where || ''} ${c.doing || ''}`) && UNKNOWN_WHERE.test(String(c.where || '').replace(MISSING_RE, ''))) return 'missing';
  if (AWAY_RE.test(`${c.doing || ''} ${st}`)) return 'away'; // 하는 일·상태로만 (병원에서 일하는 의사를 '자리 비움'으로 보지 않게)
  return 'here';
}
const STATUS_WORD = { dead: '사망', missing: '실종(행방 모름)', away: '자리 비움(있는 곳은 앎 · 살아 있음 · 돌아올 수 있음)', here: '' };
function deadNow(mem) {
  const out = new Map();
  for (const [n, c] of Object.entries(mem.cast || {})) { const cs = castStatus(c); if (c && (cs === 'dead' || cs === 'missing')) out.set(n, c.at || 0); }
  for (const f of mem.facts || []) {
    if (!f || f.kind !== 'death') continue;
    const t = String(f.text || ''); const who = (f.who || []).filter((w) => w && t.includes(w));
    const owner = who.filter((w) => new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?:\\S{0,4}\\s)?의\\s*(?:죽음|사망|시신|유해|장례|실종|전사|순직)').test(t)); // "오민규의 죽음"
    for (const w of owner.length ? owner : who) {
      if (!owner.length && /^(?:을|를|에게|한테|께|와|과|랑|이랑|하고)/.test(t.slice(t.indexOf(w) + w.length))) continue; // 죽은 사람이 아니라 목적어·곁사람
      if (!out.has(w)) out.set(w, f.at || 0);
    }
  }
  for (const [n, at] of [...out]) { const c = (mem.cast || {})[n]; if (c && (c.at || 0) > at && !GONE_RE.test(String(c.state || ''))) out.delete(n); else if (c && (c.at || 0) >= at && castStatus(c) === 'away') out.delete(n); } // 실종 사실보다 뒤(또는 같은 기록)에 '조사 중·입원 중'처럼 있는 곳이 적혔으면 실종이 아니에요
  return [...out.keys()];
}
// 🚪 등장 시기: 설정에 "처음 등장: D+9", "D+13 새벽 … 걸어 나온다. 그 전에는 등장하지 않는다"처럼 적힌 인물·괴물·장소 (각성 예정인 사람은 그 전에도 평범한 사람으로 있으니 빼요)
function arrivalsOf(b) {
  const out = [];
  for (const l of b.lore || []) {
    if (!l || groupIdOf(l) || !l.name) continue;
    const text = plain(l.content || '');
    let day = null;
    for (const line of text.split('\n')) {
      const m = line.match(/처음\s*등장\s*[:：]\s*D\s*\+\s*(\d+)/) || (/그\s*전에는\s*등장하지\s*않는다/.test(line) && line.match(/D\s*\+\s*(\d+)/));
      if (m) { day = +m[1]; break; }
    }
    if (!day) continue;
    const keys = [...new Set((l.keys || []).map((k) => String(k || '').trim()).filter((k) => k.length >= 2))]; // 봇 작가가 고른 부르는 말만 (이름이 '빈 집'처럼 흔한 말이면 키에 없어요)
    if (!keys.length) continue;
    out.push({ name: l.name, day, keys });
  }
  return out;
}
// 기록은 두 번 주고받을 때마다 묶어서 하니 mem.when 은 몇 답 늦어요. 📅 앞날 일정·🕰 시계는 가장 최근 답 머리글 [시기: D+n]을 '지금'으로 봐요
// (진짜 Claude 62턴 시험: 이야기는 D+2 아침인데 일정 블록이 "지금은 D+1 무렵, D+1은 아직 오지 않음"이라고 알려 줬어요). 회상처럼 날짜가 뒤로 가면 기록 쪽을 믿어요
function memNow(mem, msgs) {
  const rec = dayOf(mem.when);
  for (let i = (msgs || []).length - 1, n = 0; i >= 0 && n < 8; i--, n++) {
    const m = msgs[i]; if (!m || m.role !== 'char') continue;
    const hs = [...String(m.data || '').matchAll(/\[시기\s*[:：]\s*([^\]]{1,30})\]/g)].map((x) => x[1].trim()).filter((w) => dayOf(w) != null);
    if (!hs.length) continue;
    const w = hs[hs.length - 1];
    return rec == null || dayOf(w) >= rec ? { ...mem, when: w } : mem;
  }
  return mem;
}
const RUMOR_RE = /소문|예언|예고|훗날|나중에|앞으로|미래|꿈|상상|만약|전설|옛이야기|그림|사진|기록/;
// 지금 이야기 날짜 뒤에 올 일정 몇 개를 이번 턴 프롬프트에 알려 줘요 (일정 목록 전체가 아니라 가까운 4개 · 크기 일정)
function scheduleLore(mem, b) {
  const today = dayOf(mem.when); if (today == null) return [];
  const all = scheduleOf(b).filter((s) => s.day >= today);
  const fut = all.filter((s) => s.day > today);
  if (!fut.length) return [];
  // 가까운 사흘(다음 일정 날 + 이틀)의 일정은 로어북 하나에 한 줄씩 다 알려 줘요. 4개만 보여 주면 같은 날 여럿이 몰린 봇에서
  // 뒤쪽 사람은 한 번도 AI에게 닿지 않아 이야기에 나오지 못했어요 (첫 균열: 일정 293개 가운데 178개가 한 번도 안 보임)
  const end = fut[0].day + 2; const seen = new Set(); let near = [];
  for (const s of all) { if (s.day > end) break; if (seen.has(s.who)) continue; seen.add(s.who); near.push(s); }
  const kinds = new Map((b.lore || []).filter((l) => l && !groupIdOf(l)).map((l) => [l.name || '', kindOf(l)]));
  const rank = (s) => (kinds.get(s.who) === 'person' ? 0 : /^(?:🔒|📜|💎|🌐)/u.test(s.who) ? 2 : 1); // 사람 먼저, 작가 메모·연표는 나중
  near.sort((x, y) => (x.day === today) - (y.day === today) || rank(x) - rank(y) || x.day - y.day);
  near = near.slice(0, 14).sort((x, y) => x.day - y.day);
  for (const s of fut) { if (near.length >= 4) break; if (!near.includes(s)) near.push(s); }
  const c = K.calOf(b);
  const whoOf = (s) => (s.who && s.who !== '시나리오' ? ` · ${s.who}` : '');
  return [{ name: '📅 앞날 일정', always: true, order: 860, content: `[설정에 적힌 앞날 일정 — 지금 이야기는 D+${today} 무렵이야. 아래는 아직 오지 않았거나 오늘 남은 일이니 그날이 되기 전에 앞당겨 일어나게 하지 말고, 그날이 가까워지면 조짐만 자연스럽게 깔아 둬. 이미 일어난 일은 되풀이하지 마. 같은 무렵 여러 사람이 처음 나오면 한 장면에 몰아넣지 말고 장면과 날을 나눠 쓰고, 먼 곳 사람은 뉴스·방송·소문으로 먼저 비춰]\n${near.map((s) => `- D+${s.day}${s.day === today ? ' (오늘)' : ''}${c ? ` = ${K.fmtDay(c, s.day)}` : ''}${whoOf(s)}: ${s.text}`).join('\n')}` }];
}
// 🕰 이야기 속 시계: 시작 날짜를 정한 봇은 지금 날짜·요일·계절·밤낮과 인물 나이를 달력으로 지키게 매 답 프롬프트에 넣어요 (AI 호출 없음)
function clockLore(mem, b, query = '') {
  const c = K.calOf(b); if (!c) return [];
  const start = K.fmtWhen(c, `D+0 ${K.clock(c.hour, c.minute)}`, { keepD: false });
  const p = K.parseWhen(mem.when);
  const now = p.day == null ? '' : K.clockBrief(c, mem.when);
  const low = String(query).toLowerCase();
  const ages = [];
  for (const l of b.lore || []) {
    if (!l || groupIdOf(l) || kindOf(l) !== 'person') continue;
    const names = [l.name, ...(l.keys || [])].filter((k) => k && String(k).length > 1);
    const recent = (mem.cast || {})[l.name] && (mem.cast[l.name].at || 0) >= ((mem.recordedTo || 0) - 20);
    if (!recent && !names.some((k) => low.includes(String(k).toLowerCase()))) continue;
    const a = K.ageNow(c, plain(l.content || ''), p.day || 0); if (!a) continue;
    ages.push(a.age < 0 ? `${l.name}: 아직 태어나기 전(${a.born}년생)` : `${l.name}: 지금 만 ${a.age}세 가량(${a.born}년생${a.start !== a.age ? ', 시작 때 ' + a.start + '세' : ''})`);
    if (ages.length >= 8) break;
  }
  const body = [
    `이야기 시작(D+0)은 ${start}이야. 설정·기록에 적힌 "D+n"은 시작한 날로부터 n번째 달력 날이야 (D+1 = ${K.fmtDay(c, 1)}).`,
    now ? `지금 이야기 속 시각: ${now}.` : '지금 이야기 속 시각은 아직 기록되지 않았어. 첫 장면은 시작 시각에서 이어 가.',
    '시간 지키기:',
    '- 시간은 앞으로만 흐르고, 장면이 이어지면 시각도 이어져. 한 장면이 길면 밤→새벽→아침처럼 자연스럽게 흘러가게 쓰고, 날짜나 시간대가 바뀌는 장면(자고 일어남, 며칠 뒤, 이동 등)은 글에 한 줄로 분명히 드러내 줘.',
    '- 밤낮·요일·계절·날씨에 맞게 써 (해가 진 시각에 밝은 햇빛, 평일 낮에 한적한 출근길 같은 어긋남 금지). 상점·관공서·교통 같은 일상은 요일과 시각을 따라.',
    '- 인물 나이는 달력으로 계산해. 몇 해가 흐르면 나이를 한 살씩 더하고 생일·기념일도 지나가게 해.',
    '- 회상이 아닌 이상 이미 지나간 날짜로 되돌아가지 마.',
    `- 이야기 속 지금은 ${p.day == null ? c.year : K.ymdOf(c, p.day).y}년이야. 뉴스·기사·게시판·간판·달력·자막에 나오는 연도, "올해/작년/내년", 수능 학년도, 시대 유행·물건·기술·가격·정치·사회 분위기는 모두 이 시기 기준으로 써. 이보다 뒤의 연도나 그 뒤에 생긴 것(예: 2015년이면 2020년대 앱·기기·사건)은 나오면 안 돼. 설정에 이 세계만의 일이 따로 적혀 있으면 그 설정이 우선이야.`,
    ages.length ? `지금 장면에 나올 만한 인물의 나이:\n${ages.map((x) => '- ' + x).join('\n')}` : '',
  ].filter(Boolean).join('\n');
  return [{ name: '🕰 이야기 속 시계', always: true, order: 865, content: `[이야기 속 달력과 시간]\n${body}` }];
}
// 🗣 지금 장면 인물의 말투: 봇 설정(인물 로어)의 "말투:" 줄을 뽑아, 방금 답·지금 말에 나온 인물(또는 최근에 나온 인물)만 매 답 짧게 다시 알려 줘요.
// 인물 로어는 이름이 나와야 켜지고 긴 글 가운데 묻혀서, 존댓말·반말·사투리가 자주 어긋났어요 (AI 호출 없음)
const voiceOfLore = (l) => { const m = plain(l.content || '').match(/말투\s*[:：]\s*([^\n]+)/); return m ? clip(m[1].trim(), 170) : ''; };
function voiceLore(mem, b, query = '') {
  const low = String(query || '').toLowerCase();
  const hits = [];
  for (const l of b.lore || []) {
    if (!l || groupIdOf(l) || kindOf(l) !== 'person' || !l.name) continue;
    const v = voiceOfLore(l); if (!v) continue;
    const ks = personKeys(mem, b, l.name).map((k) => k.toLowerCase());
    const pos = Math.max(-1, ...ks.map((k) => low.lastIndexOf(k))); // 뒤에 나올수록(지금 말·방금 장면 끝) 먼저
    const c = (mem.cast || {})[l.name];
    const recent = c && (c.at || 0) >= ((mem.recordedTo || 0) - 8);
    if (pos < 0 && !recent) continue;
    hits.push({ name: l.name, v, pos });
  }
  for (const [name, c] of Object.entries(mem.cast || {})) { // 봇 설정에 없는, 이야기에서 새로 나온 인물은 기록된 말투로
    if (!c || !c.voice || hits.some((x) => x.name === name)) continue;
    const i = low.lastIndexOf(name.toLowerCase()); if (i < 0) continue;
    hits.push({ name, v: clip(c.voice, 120), pos: i });
  }
  if (!hits.length) return [];
  const pick = hits.sort((x, y) => y.pos - x.pos).slice(0, 12);
  return [{ name: '🗣 지금 인물들의 말투', always: true, order: 940, content: `[지금 장면에 나올 만한 인물의 말투 — 설정에 적힌 그대로야. 이 인물들이 말할 때는 존댓말·반말, 사투리, 말 길이, 버릇을 이 결대로 지켜. "부하에겐 반말, 윗사람에겐 보고체"처럼 상대에 따라 달라지는 규칙도 그대로 따르고, 한 장면 안에서 까닭 없이 존댓말과 반말을 오가지 마. 예문을 그대로 베끼지는 말고 결만 따라]\n${pick.map((x) => `- ${x.name}: ${x.v}`).join('\n')}` }];
}
// 👥 지금 장면 인물의 근황 흐름: 방금 답·지금 말에 나온 인물(또는 최근 인물)의 지금 처지 + 바뀌어 온 길 + 그 사람이 겪은 최근 일.
// 이름으로 찾으니 말이 달라도("조사받으러 감" ↔ "해경에서 풀려남") 그 사람의 앞뒤 사정이 늘 같이 들어가요 (AI 호출 없음)
function personEvents(mem, keys, n = 3) {
  const out = []; const ev = mem.events || [];
  for (let i = ev.length - 1; i >= 0 && out.length < n; i--) { const t = String(ev[i] || ''); if (keys.some((k) => t.includes(k))) out.push({ t, when: (mem.eventWhen || [])[i] || '' }); }
  return out.reverse();
}
function castLore(mem, b, query = '', user = '') {
  const cast = mem.cast || {}; if (!Object.keys(cast).length) return [];
  const low = String(query || '').toLowerCase();
  const hits = [];
  for (const [name, c] of Object.entries(cast)) {
    if (!c || name === user) continue;
    const ks = personKeys(mem, b, name).filter((k) => !GENERIC_NAME.test(k) || k === name);
    const pos = Math.max(-1, ...ks.map((k) => low.lastIndexOf(k.toLowerCase())));
    const recent = (c.at || 0) >= ((mem.recordedTo || 0) - 6);
    const moved = castStatus(c) !== 'here' && (c.at || 0) >= ((mem.recordedTo || 0) - 80); // 최근에 자리 비움·실종·사망이 된 사람은 이름이 안 나와도 (AI가 다시 등장시킬 때 사정을 알게)
    if (pos < 0 && !recent && !moved) continue;
    hits.push({ name, c, ks, pos, recent });
  }
  if (!hits.length) return [];
  // 이름이 나온 사람 → 죽음·실종·자리 비움 → 방금 나온 사람 순. 전엔 이름 순서·최근 순만 봐서 죽은 사람이 조연에 밀려 턴마다 빠졌다 나왔다 했어요
  const prio = (x) => (x.pos >= 0 ? 0 : castStatus(x.c) !== 'here' ? 1 : 2);
  const pick = hits.sort((x, y) => prio(x) - prio(y) || y.pos - x.pos || (y.c.at || 0) - (x.c.at || 0)).slice(0, 12);
  const cwh = (w) => { try { return K.calOf(b) ? K.fmtWhen(K.calOf(b), w, { short: true, keepD: true }) : w; } catch { return w; } };
  const lines = pick.map(({ name, c, ks }) => {
    const stt = castStatus(c);
    const now = [c.where && `있는 곳 ${c.where}`, c.doing && `하는 일 ${c.doing}`, c.state && `상태 ${c.state}`].filter(Boolean).join(' / ');
    const flow = (c.hist || []).slice(-3).map((h0) => `${h0.when ? cwh(h0.when) + ' ' : ''}${[h0.where, h0.doing].filter(Boolean).join('·') || h0.state || '?'}`);
    const evs = personEvents(mem, ks, 2).map((e) => `${e.when && !/D\s*\+\s*\d/.test(e.t) ? `[${cwh(e.when)}] ` : ''}${clip(e.t, 90)}`);
    return `- ${name}${STATUS_WORD[stt] ? ` [${STATUS_WORD[stt]}]` : ''}: ${now || '(근황 없음)'}${c.when ? ` (${cwh(c.when)} 기준)` : ''}${flow.length ? `\n  지나온 길: ${flow.join(' → ')} → 지금` : ''}${evs.length ? `\n  최근 겪은 일: ${evs.join(' / ')}` : ''}`;
  });
  return [{ name: '👥 지금 인물 근황', always: true, order: 856, content: `[지금 장면에 나올 만한 인물의 근황 — 이야기 기록에 적힌 그대로야. 누가 어디서 무엇을 하다 지금 어떤 처지인지 이 흐름대로 이어 써.\n- [자리 비움]은 조사·입원·연행·출장처럼 있는 곳을 아는 상태야. 실종·사망이 아니니, 다시 나올 때는 어떻게 돌아왔는지(조사를 마치고 풀려남, 퇴원 등)를 한 줄로 자연스럽게 이어 주면 돼.\n- [실종]은 아무도 행방을 모르는 상태, [사망]은 죽은 상태야. 이 둘은 찾거나 되살아나는 장면 없이 멀쩡히 나오게 하지 마.\n- 기록과 헷갈리는 점이 있어도 본문 밖에서 사용자에게 되묻지 말고(“실종인데 등장해도 되나요?” 같은 말 금지), 위 흐름에 가장 자연스럽게 맞는 쪽으로 이어 써]\n${lines.join('\n')}` }];
}
// 기억 → 채팅 로어북 항목
// 🎓 스킬 숙련도 기록: mem.mastery[인물|스킬] = { who, skill, lv0, log:[{at,n}] } (되돌리기·갈림길 때 기억과 같이 되돌아가요)
const mstUses = (mem, who, skill) => { const e = ((mem && mem.mastery) || {})[SK.masteryKey(who, skill)]; return e ? (e.log || []).reduce((a, x) => a + (x.n || 0), 0) : 0; };
// 오래 이어진 이야기에서 목록이 길어져도 죽음·약속(그리고 손으로 잠근 것)은 빠지지 않게, 나머지는 최근 것부터 골라요
const factMust = (f) => f.locked || (!f.done && (f.kind === 'death' || f.kind === 'promise'));
// 끝난 사실(지킨 약속·찾은 실종자·들통난 비밀)은 [약속·맹세 → 지킴]처럼 끝난 모양으로 보여 줘요
const factLine = (f) => `[${FACT_KIND[f.kind] || '기타'}${f.done ? ' → ' + f.done : ''}] ${f.text}`;
// ✅ 기록 AI가 새 사실을 "약속을 지켰다"처럼 따로 적어 와도, 앱이 직접 예전 약속·실종·비밀 사실과 짝지어 끝난 걸로 고쳐요
const FACT_DONE_RE = [['지킴', /지켰|지킴|지켜[냈졌]|이행|약속대로|약속한\s*대로|갚았|갚음|해냈/], ['깨짐', /어겼|어김|깨뜨|깨졌|저버|파기|못\s*지[켰킴]/], ['찾음', /찾았|찾음|발견|살아\s*(?:있|돌아|서|남)|생환|귀환|구조|구출|돌아왔|재회/], ['들통남', /들통|들켰|알게\s*됨|알아챘|밝혀졌|드러났/], ['끝남', /끝났|끝남|해제|풀렸|풀림|취소/]];
const factDoneHow = (t) => { for (const [how, re] of FACT_DONE_RE) if (re.test(t)) return how; return ''; };
function factMatchOld(facts, text, who) {
  // 따옴표 속 대사("약속 지켰죠?")는 그 일이 끝났다는 뜻이 아니에요. 비밀은 '지킴'으로 끝나지 않아요 (지키는 동안은 아직 살아 있는 비밀)
  // (진짜 Claude 시험: 철판 너머 목소리가 "약속 지켰죠?"라고 한 새 사실이 옛 비밀을 '지킴'으로 끝내 버렸어요)
  const how = factDoneHow(String(text || '').replace(/["“'‘][^"”'’\n]{0,200}["”'’]/g, ' ')); if (!how) return null;
  const want = how === '찾음' ? ['death'] : how === '들통남' ? ['secret'] : how === '지킴' ? ['promise', 'rule'] : ['promise', 'rule', 'secret'];
  const g = bigrams(text); let best = null, bs = 0;
  for (const f of facts) {
    if (!f || f.done || f.locked || !want.includes(f.kind)) continue;
    const share = (f.who || []).some((w) => who.includes(w) || text.includes(w));
    if (!share) continue;
    const og = bigrams(f.text); let n = 0; for (const x of og) if (g.has(x)) n++;
    const sc = n / Math.max(1, Math.min(og.size, g.size));
    if (sc > bs) { bs = sc; best = f; }
  }
  return best && bs >= 0.3 ? { f: best, how } : null;
}
function factPick(facts, n) { const m = facts.filter(factMust).slice(-Math.round(n * 0.8)); return [...m, ...facts.filter((f) => !factMust(f)).slice(-(n - m.length))]; }
// 열린 떡밥: 가장 오래된 큰 줄기 몇 개 + 최근 것 (예전엔 최근 14개만 넣어서 오래된 떡밥이 조용히 잊혔어요)
// 기록 AI용: 오래된 것 + 가운데를 돌아가며 한 묶음 + 최근 것 (떡밥이 40개를 넘으면 가운데 것은 영영 안 보여서 풀렸다고 표시할 기회가 없었어요)
function threadRot(list, n, turn) {
  if (list.length <= n) return list;
  const a = Math.round(n * 0.25), z = Math.round(n * 0.45), m = n - a - z; const mid = list.slice(a, list.length - z);
  if (!mid.length) return threadPick(list, n);
  const st = ((Math.floor(turn / 4) * m) % mid.length); const rot = [...mid.slice(st), ...mid.slice(0, st)].slice(0, m).sort((x, y) => mid.indexOf(x) - mid.indexOf(y));
  return [...list.slice(0, a), ...rot, ...list.slice(-z)];
}
function threadPick(list, n) { return list.length > n ? [...list.slice(0, Math.round(n * 0.4)), ...list.slice(-(n - Math.round(n * 0.4)))] : list; }
// 🎯 지금 장면에 나온 이름(인물·장소·위키 키)이 들어간 오래된 사실·떡밥을 골라요. 기본 목록(최근 위주)에 못 든 옛 일이 그 사람이 다시 나올 때 되살아나게요
// 글에 이 인물이 나왔나: 봇 작가가 부르는 말을 정해 뒀는데 맨 이름은 일부러 뺐으면('루나' → '강아지 루나'·'루나야') 맨 이름으로는 찾지 않아요
// (진짜 Claude 시험: "하루 한 번"이 강아지(그때 이름 하루, 지금 루나)로 잡혀 기록 AI에게 그 개의 스킬·등급이 딸려 갔어요)
function whoHit(b, name, low) {
  const l = (b.lore || []).find((x) => x && x.name === name);
  const ks = ((l && l.keys) || []).map((k) => String(k || '').trim()).filter((k) => k.length > 1);
  const bare = !ks.length || ks.includes(name) || String(name).length >= 3;
  return (bare && low.includes(String(name).toLowerCase())) || ks.some((k) => low.includes(k.toLowerCase()));
}
function sceneNames(mem, scene) {
  const low = String(scene || ''); if (!low.trim()) return [];
  const out = new Set();
  for (const n of Object.keys(mem.cast || {})) if (n.length >= 2 && low.includes(n)) out.add(n);
  for (const w of mem.wiki || []) for (const k of [w.name, ...(w.keys || [])]) { const t = String(k || '').trim(); if (t.length >= 2 && low.includes(t)) { out.add(w.name); break; } }
  return [...out];
}
function sceneExtra(list, picked, names, textOf, n) {
  if (!names.length) return [];
  const got = new Set(picked);
  return list.filter((x) => !got.has(x) && names.some((nm) => textOf(x).includes(nm))).slice(-n);
}
function memLore(mem, recall = '', extra = [], scene = '') {
  const out = [...extra];
  const sNames = sceneNames(mem, scene);
  if (recall) out.push({ name: '📜 관련된 옛 기억', always: true, order: 700, content: `[관련된 옛 기억 — 지금 장면과 이어지는 예전 일. 사실을 어기지 말고 자연스럽게 이어 써]\n${recall}` });
  out.push({ name: '🎬 작가 개입 규칙', always: true, order: 950, content: `[작가 개입] 사용자 메시지가 🎬 로 시작하면 그건 {{user}}의 말이나 행동이 아니라, 작가가 이 세계에 던지는 사건이야. 그 일이 지금 장면에서 원인과 결과에 맞게 자연스럽게 일어나도록 바로 이어서 써. {{user}}가 그 일을 했다고 쓰지 말고, "작가"·"개입"·🎬 표시는 본문에 꺼내지 마.` });
  const intro = (mem.intro || []).filter((x) => x && !x.done);
  if (intro.length) out.push({ name: '🆕 새로 들어온 인물·설정', always: true, order: 862, content: `[작가가 이 세계에 새로 넣은 인물·설정 — 이야기에 아직 안 나왔어. 지금 흐름·장소·시간이 허락하는 때에 자연스럽게 등장시키거나(만남·소식·뉴스·소문으로 먼저 비춰도 돼) 설정을 반영해. 한 답에 여럿을 몰아넣지 말고, 설정에 처음 등장할 날짜가 적혀 있으면 그날을 지켜]\n${intro.slice(0, 8).map((x) => `- ${x.name} (${x.kind}): ${x.brief}`).join('\n')}` });
  const pins = (mem.pins || []).filter((x) => x && String(x.text || '').trim() && !x.off);
  if (pins.length) out.push({ name: '📌 항상 기억', always: true, order: 958, content: `[작가가 고정한 기억·설정 — 이야기 내내 반드시 지켜. 다른 기록과 어긋나면 이쪽이 맞아]\n${pins.map((x) => '- ' + String(x.text).trim()).join('\n')}` });
  if (mem.now.trim()) out.push({ name: '📌 지금 상황', always: true, order: 900, content: `[지금 상황 — 이야기 기록]\n${mem.now.trim()}` });
  const relNow = Object.values(mem.rels || {}).filter((r) => r && r.label).sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 14);
  if (relNow.length) out.push({ name: '💞 지금 관계', always: true, order: 850, content: `[인물 사이의 지금 관계 — 이야기에서 달라진 사이. 이 사이를 어기지 말고 이어 써]\n${relNow.map((r) => { const l = r.hist[r.hist.length - 1] || {}; return `- ${r.a} ↔ ${r.b}: ${r.label}${l.why ? ` (${l.why})` : ''}`; }).join('\n')}` });
  const bonds = Object.values(mem.bonds || {}).filter((r) => r && (r.like || r.trust)).sort((x, y) => ((y.hist.at(-1) || {}).at || 0) - ((x.hist.at(-1) || {}).at || 0)).slice(0, 16);
  if (bonds.length) out.push({ name: '💗 마음의 온도', always: true, order: 849, content: `[마음의 온도 — 한 사람이 다른 사람에게 품은 호감·신뢰(−100~100). 말투·거리감·눈길·행동·선택에 은근히 묻어나게 써. 숫자나 "호감도" 같은 말은 본문에 꺼내지 마]\n${bonds.map((r) => `- ${r.a} → ${r.b}: 호감 ${bondWord('like', r.like)}(${r.like}), 신뢰 ${bondWord('trust', r.trust)}(${r.trust})`).join('\n')}` });
  const evGo = (mem.bondEv || []).filter((e) => e.state === 'go' && BOND_EV[e.kind]);
  if (evGo.length) out.push({ name: '💞 관계 이벤트', always: true, order: 955, content: `[이번 답에서 열 관계 장면 — 쌓여 온 마음이 문턱을 넘었어. 지금 흐름·장소·인물 성격이 허락하는 선에서 아래 장면을 자연스럽게 열어(갑자기 끼워 넣지 말고, 계기를 만들어 이어지게). 상대의 반응·결과는 미리 정하지 말고, 상대가 {{user}}일 때는 {{user}}의 말·행동·속마음을 대신 쓰지 마]\n${evGo.map((e) => '- ' + BOND_EV[e.kind].cue(e.a, e.b)).join('\n')}` });
  const facts = (mem.facts || []).filter((f) => f && f.text);
  if (facts.length) { const order = ['death', 'promise', 'secret', 'change', 'rule']; const fl0 = factPick(facts, 50); const fl = [...fl0, ...sceneExtra(facts, fl0, sNames, (f) => `${(f.who || []).join(' ')} ${f.text}`, 10)].sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || (x.at || 0) - (y.at || 0));
    out.push({ name: '🔒 확정된 사실', always: true, order: 880, content: `[확정된 사실 — 이미 일어나 되돌릴 수 없는 일과 지켜야 할 약속·비밀. 어기거나 잊지 말고, 작가가 뒤집으라고 하기 전에는 그대로 둬]\n${fl.map((f) => `- ${factLine(f)}`).join('\n')}` }); }
  const openAll = (mem.threads || []).filter((t) => t && !t.done && t.text);
  const openTh = threadPick(openAll, 16); const thNear = sceneExtra(openAll, openTh, sNames, (t) => t.text, 6);
  if (openTh.length) out.push({ name: '🧵 열린 떡밥', always: true, order: 870, content: `[아직 풀리지 않은 떡밥·복선 — 억지로 서둘러 풀지 말고, 장면이 맞을 때 단서를 조금씩 쌓다가 자연스럽게 이어 써. 이미 답이 나온 것처럼 쓰지 마]\n${openTh.map((t) => `- ${t.text}`).join('\n')}${thNear.length ? `\n(지금 장면의 인물·장소와 이어진 옛 떡밥 — 잊지 말고, 맞으면 단서 하나쯤 다시 비춰)\n${thNear.map((t) => `- [${t.when || ''}] ${t.text}`).join('\n')}` : ''}` });
  for (const [name, c] of Object.entries(mem.cast || {})) {
    if (!c || !c.voice || !c.voice.trim()) continue;
    const w = mem.wiki.find((x) => x.name === name);
    const keys = [...new Set([name, ...((w && w.keys) || [])].map((k) => String(k || '').trim()).filter(Boolean))];
    out.push({ name: '🗣 ' + name, key: keys.join(','), order: 310, content: `[${name}의 말투 — 대사를 쓸 때 이 결을 지켜]\n${c.voice.trim()}` });
  }
  const mst = Object.values(mem.mastery || {}).filter((e) => e && e.log && e.log.length).sort((x, y) => (y.log[y.log.length - 1].at || 0) - (x.log[x.log.length - 1].at || 0)).slice(0, 24);
  if (mst.length) out.push({ name: '🎓 스킬 숙련도', always: true, order: 846, content: `[이야기에서 쌓인 스킬 숙련도 — 단계에 맞게 묘사해. 초급·중급은 서툴거나 불안정하고 시간·집중이 더 들며, 상급·숙련은 능숙하고, 달인·정점은 군더더기 없이 정확해. 숙련이 높아도 설정에 없는 새 힘이 생기지는 않아]\n${mst.map((e) => { const m = SK.mastery({ lv: e.lv0 }, mstUses(mem, e.who, e.skill)); return `- ${e.who}의 ${e.skill}: ${m.name}`; }).join('\n')}` });
  const own = Object.entries(mem.itemOwn || {}).map(([name, io]) => ({ name, io, c: io.log[io.log.length - 1] })).filter((x) => x.c).slice(-24);
  if (own.length) out.push({ name: '🎒 지금 소지품', always: true, order: 845, content: `[이야기에서 주인이 바뀐 물건·장비의 지금 주인 — 이 소유를 어기지 말고 이어 써. 주인이 아닌 사람이 들고 있으려면 글에 넘겨받은 일이 나와야 해]\n${own.map((x) => `- ${x.name}${x.io.type === '스킬' ? ' (스킬)' : ''}: ${x.c.owner ? '지금 ' + x.c.owner : '주인 없음(잃음)'}${x.c.stored ? ' · 보관 중' : ''}${x.c.from && x.c.from !== x.c.owner ? ` (이전: ${x.c.from})` : ''}`).join('\n')}` });
  const story = [];
  for (const a of mem.arcs) story.push(`■ ${a.title}\n${a.text}`);
  for (const c of mem.chapters) story.push(`■ ${c.title}\n${c.text}`);
  const rest = mem.events.slice(mem.chapteredTo);
  if (rest.length) story.push(`■ 최근 일\n${rest.slice(-30).map((e) => '- ' + e).join('\n')}`);
  if (story.length) out.push({ name: '📚 지난 줄거리', always: true, order: 800, content: `[지금까지의 이야기 — 이 흐름과 어긋나지 않게 이어 써]\n${story.join('\n\n')}` });
  for (const [name, lk] of Object.entries(mem.looks || {})) {
    const t = lookText(lk);
    if (!t) continue;
    const w = mem.wiki.find((x) => x.name === name);
    const keys = [...new Set([name, ...((w && w.keys) || []), ...(lk.keys || [])].map((k) => String(k || '').trim()).filter(Boolean))];
    out.push({ name: '🧍 ' + name, key: keys.join(','), order: 320, content: `[${name}의 지금 모습 — 묘사할 때 반드시 지켜. 옷을 갈아입는 장면이 없으면 지금 옷차림 그대로 써]\n${t}` });
  }
  for (const w of mem.wiki) {
    if (w.policy === 'off' || !w.text.trim()) continue;
    const keys = [...new Set([w.name, ...(w.keys || [])].map((k) => String(k || '').trim()).filter(Boolean))];
    out.push({ name: '📖 ' + w.name, key: keys.join(','), always: w.policy === 'always', order: w.src === 'user' ? 330 : 300, content: w.src === 'user' ? `[작가가 이 이야기에 넣은 설정: ${w.name}${w.note ? ` (${String(w.note).replace(/^\S+\s*/, '')})` : ''} — 봇 설정처럼 지켜]\n${w.text.trim()}` : `[이야기 위키: ${w.name} (${(KIND_LABEL[w.kind] || '📄 기타').split(' ')[1]}) — 이야기에서 지금까지 바뀐 것]\n${w.text.trim()}` });
  }
  return out;
}
// 전투·변신 때 모습이 달라지는 인물: 옷차림 이름이 "전투"·"변신"으로 시작하면 그게 전투 모습 태그예요 (봇 쪽 약속)
const battleOutfits = (lk) => ((lk && lk.outfits) || []).filter((o) => o && /^(전투|변신)/.test(String(o.name || '').trim()) && String(o.tags || '').trim());
// 👕 인물 옷장 = 봇에 적힌 옷차림(전투·변신 제외) + 이 이야기에서 새로 나온 옷차림
const normName = (x) => String(x || '').replace(/\s/g, '').toLowerCase();
const botLookOf = (b, name) => { const l = b.lore.find((y) => !groupIdOf(y) && y.name === name); return l ? (extOf(l).gongbang_look || null) : null; };
function wardrobeOf(b, name, lk) {
  const out = [];
  for (const o of [...(((botLookOf(b, name) || {}).outfits) || []), ...((lk && lk.wardrobe) || [])]) {
    if (!o || !String(o.name || '').trim() || !String(o.tags || '').trim() || /^(전투|변신)/.test(String(o.name).trim())) continue;
    if (!out.some((y) => normName(y.name) === normName(o.name))) out.push({ name: String(o.name).trim(), tags: String(o.tags).trim() });
  }
  return out;
}
const BUZZ_RE = /<gb-buzz>[\s\S]*?(?:<\/gb-buzz>|$)/g; // 📰 세상 반응 카드는 분위기용이라 기억·삽화에는 안 넣어요
const msgText = (m, b, user) => `${m.role === 'user' ? user : b.name || '봇'}: ${String(m.data || '').replace(BUZZ_RE, ' ').replace(/<[^>]+>/g, ' ').trim()}`;
// ⚠️ 경고가 뜬 채 다시 쓰지 않은 답 (p.warns: {at, kind, names, why, ok}). ok = 작가가 "의도한 장면"이라고 한 것
const warnOpen = (p) => (p.warns || []).filter((w) => w && !w.ok);
const warnSkip = (p) => new Set(warnOpen(p).map((w) => w.at));
// 📰 속보 틱커: 답마다 붙은 세상 반응 카드에서 [속보]·[뉴스]·[게시판] 줄을 모아 이야기 날짜(D+n)별로 보여 줘요.
// 따로 저장하지 않고 대화에서 바로 뽑아서, 지우기·되돌리기·갈림길과 늘 맞아요. 날짜는 기록할 때 적어 둔 시점(eventAt·eventWhen)으로 매겨요.
function newsOf(mem, msgs) {
  const da = []; { const ea = mem.eventAt || [], ew = mem.eventWhen || []; ea.forEach((at, i) => { const d = dayOf(ew[i]); if (d != null) da.push([at, d]); }); da.sort((x, y) => x[0] - y[0]); }
  const out = []; let j = 0, day = null;
  msgs.forEach((m, idx) => {
    while (j < da.length && da[j][0] <= idx) day = da[j++][1];
    if (m.role !== 'char' || !/<gb-buzz>/.test(m.data || '')) return;
    const hd = String(m.data).match(/\[시기\s*[:：][^\]]*?D\s*\+\s*(\d+)/); const dayM = hd ? +hd[1] : day; // 답 머리글 [시기: D+n]이 있으면 그 날짜가 가장 정확해요 (기록은 몇 답씩 묶어 적어서 날짜가 밀릴 수 있어요)
    const block = (String(m.data).match(BUZZ_RE) || []).join('\n').replace(/<\/?gb-buzz>/g, '');
    for (const ln of block.split('\n')) {
      const mm = ln.trim().match(/^\[(뉴스|속보|게시판)\]\s*(.+)$/); if (!mm) continue;
      const f = mm[2].split('|').map((t) => t.trim());
      const o = mm[1] === '뉴스' ? { src: f[0], title: f[2] || f[1] || '', lead: f[3] || '' } : mm[1] === '속보' ? { src: f.length > 1 ? f[0] : '', title: f.length > 1 ? f[1] : f[0] } : { src: f[0], title: f[1] || '', hot: f[2] || '' };
      if (o.title) out.push({ idx, day: dayM, kind: mm[1], ...o });
    }
  });
  return out;
}
const newsDay = (d) => (d == null ? '초반' : 'D+' + d);
// 다음 장면에 넣을 "세간에 퍼진 소식" (최근 것 위주, 게시판은 조금만)
function newsLore(mem, msgs) {
  const all = newsOf(mem, msgs); if (!all.length) return [];
  const hard = all.filter((x) => x.kind !== '게시판').slice(-8), board = all.filter((x) => x.kind === '게시판').slice(-2);
  const pick = [...hard, ...board].sort((x, y) => x.idx - y.idx);
  return [{ name: '📰 세간에 퍼진 소식', always: true, order: 840, content: `[세간에 퍼진 소식 — 이 세계에 이미 보도되거나 소문으로 퍼진 일(오래된 것부터). 시간이 지났다면 인물들도 들었을 수 있어. 장면이 맞을 때만 TV·휴대폰·라디오·벽보·수군거림·손님 잡담 같은 배경이나 대화 속 "소문·세간 반응"으로 자연스럽게 비춰(매번 넣지 말고, 보도는 보도일 뿐 사실과 다를 수 있어). 다음 세상 반응 카드는 이 흐름을 이어 받아 후속 보도·정정·여론 변화로 써]\n${pick.map((x) => `- ${newsDay(x.day)} [${x.kind}] ${x.src ? x.src + ': ' : ''}${x.title}${x.lead ? ' — ' + clip(x.lead, 60) : ''}`).join('\n')}` }];
}
// 💗 마음(호감·신뢰): 한 사람(a)이 다른 사람(b)에게 품은 마음을 −100~100으로 쌓아요. 기록할 때 조금씩 오르내리고, 문턱을 넘으면 관계 이벤트가 열려요.
// mem.bonds["a>b"] = { a, b, like, trust, low, hist:[{at, when, dl, dt, l, t, why}] } · mem.bondEv = [{ id, kind, a, b, at, when, state:'new'|'go'|'used'|'skip' }]
const BOND_WORD = { like: [[80, '사랑'], [55, '깊은 호감'], [25, '호감'], [-24, '보통'], [-54, '반감'], [-101, '증오']], trust: [[80, '목숨을 맡김'], [55, '굳은 믿음'], [25, '믿음'], [-24, '보통'], [-54, '의심'], [-101, '불신']] };
const bondWord = (k, v) => (BOND_WORD[k].find(([t]) => v >= t) || [0, ''])[1];
const jo = (w, a, b) => { const c = String(w || '').trim().slice(-1).charCodeAt(0); return w + (c >= 0xac00 && c <= 0xd7a3 ? ((c - 0xac00) % 28 ? a : b) : `${a}(${b})`); };
const BOND_EV = {
  confess: { icon: '💗', name: '고백', test: (o, n) => o.like < 60 && n.like >= 60, what: (a, b) => `${a}의 마음이 ${b}에게 고백하고 싶을 만큼 깊어졌어요`, cue: (a, b) => `${jo(a, '이', '가')} ${b}에게 마음을 털어놓는(고백하는) 장면, 또는 고백하려다 망설이는 순간` },
  ally: { icon: '🤝', name: '동맹', test: (o, n) => o.trust < 60 && n.trust >= 60, what: (a, b) => `${jo(a, '이', '가')} ${jo(b, '을', '를')} 등을 맡길 만큼 믿게 됐어요`, cue: (a, b) => `${jo(a, '이', '가')} ${b}에게 손을 내밀어 동맹·약속·맹세를 청하거나, 둘이 서로 등을 맡기는 장면` },
  break: { icon: '💔', name: '결별', test: (o, n) => o.like > -50 && n.like <= -50, what: (a, b) => `${a}의 마음이 ${b}에게서 완전히 돌아섰어요`, cue: (a, b) => `${jo(a, '이', '가')} ${b}에게 절교·결별을 말하거나 차갑게 등을 돌리는 장면` },
  betray: { icon: '🗡', name: '배신', test: (o, n) => o.trust > -50 && n.trust <= -50, what: (a, b) => `${jo(a, '이', '가')} ${jo(b, '을', '를')} 더는 믿지 않아요`, cue: (a, b) => `${jo(a, '이', '가')} ${jo(b, '을', '를')} 정면으로 의심해 따지거나, 몰래 등을 돌릴(배신할) 마음을 굳히는 장면` },
  reconcile: { icon: '🕊', name: '화해', test: (o, n, r) => (r.low || 0) <= -40 && o.like < 0 && n.like >= 0, what: (a, b) => `${jo(a, '이', '가')} ${b}에게 품었던 앙금이 풀려 가요`, cue: (a, b) => `${jo(a, '이', '가')} ${b}에게 먼저 사과하거나 화해의 손을 내미는 장면` },
};
function bondApply(mem, list, to, when, canon) {
  mem.bonds ||= {}; mem.bondEv ||= [];
  const moved = [];
  for (const x of Array.isArray(list) ? list : []) {
    const a = canon(x && x.a), bb = canon(x && x.b);
    const cl = (v) => Math.max(-20, Math.min(20, Math.round(Number(v) || 0)));
    const dl = cl(x && x.like), dt = cl(x && x.trust);
    if (!a || !bb || a === bb || (!dl && !dt)) continue;
    const r = (mem.bonds[a + '>' + bb] ||= { a, b: bb, like: 0, trust: 0, low: 0, hist: [] });
    const o = { like: r.like, trust: r.trust };
    r.like = Math.max(-100, Math.min(100, r.like + dl)); r.trust = Math.max(-100, Math.min(100, r.trust + dt)); r.low = Math.min(r.low || 0, r.like);
    r.hist.push({ at: to, when: when || mem.when || '', dl, dt, l: r.like, t: r.trust, why: String((x && x.why) || '').trim().slice(0, 60) });
    if (r.hist.length > 40) r.hist.splice(0, r.hist.length - 40);
    moved.push({ a, b: bb, dl, dt });
    for (const [k, ev] of Object.entries(BOND_EV)) if (ev.test(o, r, r)) mem.bondEv.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: k, a, b: bb, at: to, when: when || mem.when || '', state: 'new' });
  }
  if (mem.bondEv.length > 60) mem.bondEv.splice(0, mem.bondEv.length - 60);
  return moved;
}
const bondSign = (v) => (v > 0 ? '+' + v : String(v));
// 🕰 이 이야기에서 바뀐 것 (원본 봇은 그대로, 바뀐 것을 한 줄씩 쌓아요 → 나중에 원본에 반영할지 항목마다 골라요)
// mem.chg = [{ id, at(기록 끝 메시지 번호), msg(그 기록이 시작된 메시지), when, kind, who, what, from, to, why }]
// mem.stat[who][what] = [{ to, from, at, when, why }]  (등급·전투력·각성 깊이·소속 같은 '수치' 변화. 기록 단계 statMove에서 와요)
const CHG_KIND = {
  body: { icon: '🦾', name: '몸·외형', time: true }, age: { icon: '🌱', name: '나이·시기', time: true }, outfit: { icon: '👕', name: '옷차림' },
  ability: { icon: '⚡', name: '새 능력', time: true }, item: { icon: '📦', name: '새 물건' }, mastery: { icon: '🎓', name: '숙련도' },
  tier: { icon: '🏆', name: '등급' }, aff: { icon: '🏛', name: '소속' }, rel: { icon: '💞', name: '관계' }, own: { icon: '🗡', name: '물건 주인' },
  gone: { icon: '🕯', name: '죽음·실종' }, new: { icon: '🆕', name: '새로 나옴' }, hand: { icon: '✏️', name: '직접 고침' },
};
const CHG_FILTERS = [['', '전체'], ['body,age', '🦾 몸·시기'], ['ability,mastery', '⚡ 능력'], ['tier,aff', '🏆 등급·소속'], ['rel', '💞 관계'], ['own,item,outfit', '🗡 물건·옷'], ['new,gone', '🆕 인물']];
const chgKey = (c) => `${c.kind}|${c.who || ''}|${c.what || ''}`;
// 바뀐 것의 '지금' 값: 같은 칸(kind·who·what)이 여러 번 바뀌면 마지막 것
function chgLatest(mem) { const m = new Map(); for (const c of (mem && mem.chg) || []) m.set(chgKey(c), c); return [...m.values()]; }
// 기록 직전 기억(prev)과 지금 기억을 비교해서 바뀐 것을 쌓아요 (AI 호출 없음)
function chgCollect(mem, prev, b, from, to, when) {
  prev ||= {}; mem.chg ||= [];
  const out = [];
  const add = (kind, who, what, fromV, toV, why = '') => {
    if (String(fromV || '') === String(toV || '') && kind !== 'new' && kind !== 'ability' && kind !== 'item') return;
    out.push({ id: crypto.randomUUID(), at: to, msg: from, when: when || mem.when || '', kind, who: String(who || '').slice(0, 40), what: String(what || '').slice(0, 40), from: String(fromV || '').slice(0, 160), to: String(toV || '').slice(0, 160), why: String(why || '').slice(0, 100) });
  };
  const inLore = (n) => { const k = normName(n); return !!k && b.lore.some((l) => !groupIdOf(l) && (normName(l.name) === k || (l.keys || []).some((x) => normName(x) === k))); };
  // 몸·외형(영구) · 나이 시기 · 새 옷차림
  for (const [name, lk] of Object.entries(mem.looks || {})) {
    const o = (prev.looks || {})[name] || {};
    const pk = (x) => (x && (x.ko || x.tags)) || '';
    if (pk(lk.perm) && pk(lk.perm) !== pk(o.perm)) add('body', name, '몸', (o.perm && o.perm.ko) || '', lk.perm.ko || lk.perm.tags);
    if (lk.age && lk.age.label && normName(lk.age.label) !== normName((o.age || {}).label)) add('age', name, '시기', (o.age || {}).label || '', `${lk.age.label}${lk.age.ko ? ' — ' + lk.age.ko : ''}`);
    const had = new Set((o.wardrobe || []).map((x) => normName(x.name)));
    for (const w of lk.wardrobe || []) if (w && w.name && !had.has(normName(w.name))) add('outfit', name, w.name, '', normName(w.ko) === normName(w.name) ? w.tags : (w.ko || w.tags));
  }
  // 새 능력·물건 (이야기에 처음 나온 것)
  const hadItem = new Set(((prev.itemsNew) || []).map((x) => normName(x.name)));
  for (const x of mem.itemsNew || []) if (!hadItem.has(normName(x.name))) add(x.type === '스킬' ? 'ability' : 'item', x.owner || '', x.name, '', [x.effect, x.type !== '스킬' && x.grade].filter(Boolean).join(' · ') || x.desc || '');
  // 숙련도 단계 오름
  for (const [k, e] of Object.entries(mem.mastery || {})) {
    const it = { lv: e.lv0 };
    const was = SK.mastery(it, mstUses(prev, e.who, e.skill)), now = SK.mastery(it, mstUses(mem, e.who, e.skill));
    if (now.i > was.i) add('mastery', e.who, e.skill, was.name, now.name);
  }
  // 관계
  for (const [k, r] of Object.entries(mem.rels || {})) { const o = (prev.rels || {})[k]; const last = (r.hist || [])[r.hist.length - 1]; if (r.label && (!o || o.label !== r.label)) add('rel', `${r.a} ↔ ${r.b}`, '관계', (o && o.label) || ((r.hist || []).find((x) => x.at === 0) || {}).label || '', r.label, last && last.why); }
  // 물건 주인
  for (const [name, io] of Object.entries(mem.itemOwn || {})) { const ol = ((prev.itemOwn || {})[name] || {}).log || []; for (const x of (io.log || []).slice(ol.length)) add('own', name, '주인', x.from || '', x.owner || (x.stored ? '보관' : '주인 없음')); }
  // 죽음·실종
  for (const [name, c] of Object.entries(mem.cast || {})) { const o = (prev.cast || {})[name] || {}; if (GONE_RE.test(String(c.state || '')) && !GONE_RE.test(String(o.state || ''))) add('gone', name, '상태', o.state || '살아 있음', c.state); }
  // 새로 나온 인물·괴물·장소·세력 (봇 로어북에 없는 것)
  const hadW = new Set(((prev.wiki) || []).map((w) => normName(w.name)));
  for (const w of mem.wiki || []) if (['person', 'monster', 'place', 'faction'].includes(w.kind) && !hadW.has(normName(w.name)) && !inLore(w.name)) add('new', w.name, KIND_LABEL[w.kind] || w.kind, '', clip(w.text, 120));
  // 등급·소속 (statMove)
  for (const [who, m] of Object.entries(mem.stat || {})) for (const [what, hist] of Object.entries(m)) { const ph = (((prev.stat || {})[who] || {})[what]) || []; for (const x of hist.slice(ph.length)) add(what === '소속' ? 'aff' : 'tier', who, what, x.from, x.to, x.why); }
  mem.chg.push(...out);
  if (mem.chg.length > 600) mem.chg.splice(0, mem.chg.length - 600);
  return out;
}
// 기록 AI가 알려 준 등급·소속 변화를 쌓아요. from은 이 이야기의 직전 값(없으면 원본 봇 값)
function statApply(mem, list, b, to, when, canon) {
  mem.stat ||= {};
  const crits = b.tiers ? tierCrits(tiersOf(b)) : [];
  for (const x of Array.isArray(list) ? list : []) {
    const who = canon(x && x.who); let what = String((x && x.what) || '').trim().slice(0, 30); let val = String((x && x.to) || '').trim().slice(0, 40);
    if (!who || !what || !val) continue;
    let base = '';
    if (what !== '소속') {
      const c = crits.find((c) => normName(tierShort(c)) === normName(what) || normName(c.title) === normName(what)) || crits.find((c) => normName(c.title).includes(normName(what)));
      if (!c) continue; what = tierShort(c);
      const row = c.rows.find((r) => normName(r.name) === normName(val)) || c.rows.find((r) => normName(tierRowLabel(r)) === normName(val)) || c.rows.find((r) => r.sub && normName(r.sub) === normName(val));
      if (!row) continue; val = row.name;
      base = ((c.items || {})[who] || {}).tier || '';
    } else { const l = b.lore.find((y) => !groupIdOf(y) && y.name === who); base = l ? ((plain(l.content).match(/^소속\s*[:：]\s*(.+)$/m) || [])[1] || '').trim() : ''; }
    const hist = ((mem.stat[who] ||= {})[what] ||= []);
    const cur = hist.length ? hist[hist.length - 1].to : base;
    if (normName(cur) === normName(val)) continue;
    hist.push({ to: val, from: cur, at: to, when: when || mem.when || '', why: String((x && x.why) || '').trim().slice(0, 80) });
  }
}
// 이 이야기 기준 지금 등급 (없으면 원본 값)
const statNow = (mem, b, who, what, base = '') => { const h = (((mem && mem.stat) || {})[who] || {})[what]; return h && h.length ? h[h.length - 1].to : base; };
// 예전 플레이: 이미 쌓여 있던 기록(관계·옷장·물건 주인·숙련도·새 물건·위키)에서 한 번 채워요
function chgBackfill(mem, b) {
  if (mem.chg) return false;
  const at = mem.recordedTo || 0;
  const empty = { looks: {}, itemsNew: [], mastery: {}, rels: {}, itemOwn: {}, cast: {}, wiki: [], stat: {} };
  const keep = mem.chg = [];
  const got = chgCollect(mem, empty, b, 0, at, '');
  // 관계·물건 주인은 hist에 언제 바뀌었는지가 있어서 그 시점으로 맞춰요
  for (const c of got) {
    if (c.kind === 'rel') { const r = Object.values(mem.rels || {}).find((r) => `${r.a} ↔ ${r.b}` === c.who); const l = r && r.hist[r.hist.length - 1]; if (l) { c.at = l.at; c.msg = l.at; c.when = l.when || ''; } }
    if (c.kind === 'ability' || c.kind === 'item') { const x = (mem.itemsNew || []).find((y) => y.name === c.what); if (x && x.at) { c.at = x.at; c.msg = x.at; c.when = x.when || ''; } }
    if (c.kind === 'age') { const lk = (mem.looks || {})[c.who]; if (lk && lk.age && lk.age.at) { c.at = lk.age.at; c.msg = lk.age.at; c.when = lk.age.when || ''; } }
  }
  keep.sort((x, y) => (x.at || 0) - (y.at || 0));
  return true;
}
// 📚 플레이 안 위키: 원본 봇을 복사해서 이 이야기에서 바뀐 것을 얹은 "보기 전용 봇" (원본은 안 바뀌어요)
// 바뀐 항목은 ext.__play = { list:[chg…], isNew } 로 표시해 카드에 '바뀜·새로'와 "이 이야기에서" 상자를 붙여요
function playViewBot(b, p) {
  const v = structuredClone(b);
  const mem = p.mem || {};
  const latest = chgLatest(mem);
  const findL = (n) => { const k = normName(n); return k ? v.lore.find((l) => !groupIdOf(l) && (normName(l.name) === k || (l.keys || []).some((x) => normName(x) === k))) : null; };
  const mark = (l, c, isNew) => { const e = extOf(l); const pl = (e.__play ||= { list: [], isNew: false }); if (c && !pl.list.includes(c)) pl.list.push(c); if (isNew) pl.isNew = true; };
  const setLine = (l, key, val) => { const re = new RegExp(`^${key}\\s*[:：].*$`, 'm'); l.content = re.test(l.content) ? l.content.replace(re, `${key}: ${val}`) : `${key}: ${val}\n${l.content}`; };
  // 새로 나온 인물·괴물·장소·세력 → 카드로
  for (const w of mem.wiki || []) {
    if (!['person', 'monster', 'place', 'faction'].includes(w.kind) || findL(w.name)) continue;
    const l = newLore(); l.name = w.name; l.keys = [...new Set([w.name, ...(w.keys || [])])];
    l.ext.da_kind = w.kind === 'person' ? 'person' : w.kind === 'place' ? 'place' : 'setting';
    if (w.kind === 'faction') l.ext.gongbang_faction = true;
    l.content = (w.kind === 'monster' ? `등급: 이야기에서 처음 나옴\n습성: ${clip(w.text, 200)}\n\n` : '') + w.text;
    v.lore.push(l);
    mark(l, latest.find((c) => c.kind === 'new' && c.who === w.name), true);
  }
  // 몸·시기·죽음·소속·관계·능력 등 바뀐 것 → 그 인물 카드에
  for (const c of latest) {
    const names = c.kind === 'rel' ? String(c.who).split(' ↔ ') : c.kind === 'own' || c.kind === 'item' ? [] : [c.who];
    for (const n of names) { const l = findL(n); if (!l) continue; mark(l, c);
      if (c.kind === 'aff') setLine(l, '소속', c.to);
      if (c.kind === 'gone') setLine(l, '사정', `${c.to} (이 이야기 ${dayOfLabel(c.when)})`);
      if (c.kind === 'body') setLine(l, '이 이야기 속 몸', c.to);
      if (c.kind === 'age') setLine(l, '이 이야기 속 시기', c.to);
    }
  }
  // 등급
  if (v.tiers) for (const [who, m] of Object.entries(mem.stat || {})) for (const [what, hh] of Object.entries(m)) {
    if (what === '소속' || !hh.length) continue;
    const c = tierCrits(tiersOf(v)).find((x) => tierShort(x) === what); if (!c) continue;
    c.items[who] = { ...(c.items[who] || {}), tier: hh[hh.length - 1].to };
  }
  // 관계
  for (const r of Object.values(mem.rels || {})) {
    const rs = relsOf(v); const o = rs.find((x) => (x.a === r.a && x.b === r.b) || (x.a === r.b && x.b === r.a));
    if (o) o.label = r.label; else rs.push({ a: r.a, b: r.b, label: r.label });
  }
  // 도감: 물건 주인 + 새 물건·능력
  const t = itemsOf(v);
  for (const [name, io] of Object.entries(mem.itemOwn || {})) { const it = t.list.find((o) => o.name === name); const last = (io.log || [])[io.log.length - 1]; if (it && last) { it.owner = last.owner; it.stored = !!last.stored; it.__play = true; } }
  for (const x of [...(mem.itemsNew || []), ...((p.dex && p.dex.items) || [])]) if (x && x.name && !t.list.some((o) => normName(o.name) === normName(x.name))) t.list.push({ id: 'play-' + normName(x.name), type: x.type || '아이템', name: x.name, grade: t.grades.some((g) => g.name === x.grade) ? x.grade : t.grades[0].name, owner: x.owner || '', origin: '', history: [], effect: x.effect || '', desc: x.desc || '', __play: 'new' });
  return v;
}
const dayOfLabel = (w) => { const m = /D\s*\+\s*\d+/i.exec(String(w || '')); return m ? m[0].replace(/\s/g, '').toUpperCase() : String(w || '').trim(); };
let pwRedraw = null, pwHooks = null; // 플레이 안 위키가 열려 있으면 다시 그리기를 거기로
// 카드 위 "이 이야기에서 달라진 것" 상자
function playChgBox(l, onAll) {
  const pl = l && extOf(l).__play; if (!pl || !pl.list.length) return '';
  return h('div', { class: 'pw-box' }, h('div', { class: 'pw-box-h' }, h('b', { class: 'grow' }, `✨ 이 이야기에서 달라진 것 · ${pl.list.length}`), onAll && h('button', { class: 'pw-more', onclick: onAll }, '🕰 다 보기')),
    pl.list.slice(-8).reverse().map((c) => { const k = CHG_KIND[c.kind] || { icon: '•' }; return h('div', { class: 'pw-li' }, h('span', { class: 'pw-ic' }, k.icon),
      h('div', { class: 'grow' }, h('div', {}, c.kind === 'rel' ? c.who.split(' ↔ ').find((n) => n !== l.name) + ' · ' : c.kind === 'body' || c.kind === 'gone' ? '' : (c.what ? h('b', {}, c.what) : ''), c.what && c.kind !== 'body' && c.kind !== 'gone' && c.kind !== 'rel' ? (c.from ? ' ' : ' · ') : '', c.from ? h('span', { class: 'chg-old' }, c.from) : '', c.from ? ' → ' : '', c.to), h('small', {}, [dayOfLabel(c.when), c.why].filter(Boolean).join(' · ')))); }));
}
// 🧩 원본에 반영: 바뀐 것을 항목마다 골라 원본 봇에 넣어요. 몸·시기·새 능력은 기본이 "⏳ 새 시기로 추가"(원본의 '지금'은 그대로)
// p.merge = { pick: { chgKey: { v:'yes'|'no', id: 고른 때의 chg id } }, log: [{ id, t, label, n, undo:[…], undone }] }
const MERGE_REC = new Set(['body', 'age', 'ability', 'mastery', 'tier', 'aff', 'outfit', 'new', 'item', 'hand']); // 처음에 체크해 두는 것 (관계·죽음·물건 주인은 그 이야기만의 일일 때가 많아요)
const loreAddLine = (l, line) => { const tail = (String(l.content).match(AUTO_TAIL) || [''])[0]; const body = String(l.content).slice(0, String(l.content).length - tail.length).replace(/\s+$/, ''); l.content = `${body}\n${line}${tail}`; };
const loreSetLine = (l, key, val) => { const re = new RegExp(`^${key}\\s*[:：].*$`, 'm'); if (re.test(l.content)) l.content = l.content.replace(re, `${key}: ${val}`); else loreAddLine(l, `${key}: ${val}`); };
const loreLineOf = (l, key) => ((plain(l.content).match(new RegExp(`^${key}\\s*[:：]\\s*(.+)$`, 'm')) || [])[1] || '').trim();
function mergeState(p) { const m = (p.merge ||= {}); m.pick ||= {}; m.log ||= []; return m; }
// 지금 원본 값 (충돌 보기용)
function mergeNowVal(b, c) {
  if (c.kind === 'hand') return c.handNow || '';
  const findL = (n) => b.lore.find((l) => !groupIdOf(l) && l.name === n);
  if (c.kind === 'tier') { const cr = b.tiers && tierCrits(tiersOf(b)).find((x) => tierShort(x) === c.what); return cr ? ((cr.items || {})[c.who] || {}).tier || '' : null; }
  if (c.kind === 'aff') { const l = findL(c.who); return l ? loreLineOf(l, '소속') : null; }
  if (c.kind === 'rel') { const [a, bb] = c.who.split(' ↔ '); const r = relsOf(b).find((o) => (o.a === a && o.b === bb) || (o.a === bb && o.b === a)); return r ? r.label : ''; }
  if (c.kind === 'own') { const it = itemsOf(b).list.find((o) => o.name === c.who); return it ? it.owner || '' : null; }
  return null;
}
// 반영 하나를 원본에 써요. 바꾼 칸의 전·후 값을 undo 에 남겨요
function mergeApply(b, p, rows, stageNames, src) {
  const mem = p.mem; const undo = []; const t = itemsOf(b);
  const findL = (n) => { const k = normName(n); return b.lore.find((l) => !groupIdOf(l) && (normName(l.name) === k || (l.keys || []).some((x) => normName(x) === k))); };
  const loreSnap = (l) => JSON.stringify({ content: l.content, keys: l.keys, stages: extOf(l).gongbang_stages || null, look: extOf(l).gongbang_look || null });
  const touched = new Map(); const beforeOf = (l) => { if (!touched.has(l.id)) touched.set(l.id, loreSnap(l)); };
  const stageFor = new Map(); // 인물 → 이번 반영으로 만든 시기
  const stageOf = (l, c) => {
    if (stageFor.has(l.name)) return stageFor.get(l.name);
    const label = String(stageNames[l.name] || `${dayOfLabel(c.when) || '이야기'} 이후`).trim().slice(0, 20);
    const list = (extOf(l).gongbang_stages ||= []);
    let st = list.find((x) => normName(x.label) === normName(label));
    if (!st) { st = { id: crypto.randomUUID(), label, t: 'future', when: dayOfLabel(c.when), age: '', role: '', looks: '', ability: '', heart: '', note: `이야기 "${p.title}"에서`, secret: false, tags: '', outfit: '' }; list.push(st); }
    stageFor.set(l.name, st); return st;
  };
  let n = 0;
  for (const { c, mode } of rows) {
    const lk = (mem.looks || {})[c.who] || {};
    if (c.kind === 'hand' && c.handSub === 'rel') {
      const rs = relsOf(b); const r = rs.find((o) => relKey(o) === [c.ra, c.rb].sort().join('↔'));
      undo.push({ t: 'rel', a: c.ra, b: c.rb, before: r ? r.label : null, after: c.to });
      if (r) r.label = c.to; else rs.push({ a: c.ra, b: c.rb, label: c.to }); n++; continue;
    }
    if (c.kind === 'hand' && c.handSub === 'tier') {
      const cr = b.tiers && tierCrits(tiersOf(b)).find((x) => tierShort(x) === c.crit); if (!cr) continue;
      const before = ((cr.items || {})[c.tw] || {}).tier || '';
      cr.items[c.tw] = { ...(cr.items[c.tw] || {}), tier: c.to };
      undo.push({ t: 'tier', crit: c.crit, who: c.tw, before, after: c.to }); n++; continue;
    }
    if (c.kind === 'hand' && c.handSub === 'item') {
      const sit = src && itemsOf(src).list.find((x) => x.id === c.itemId); if (!sit) continue;
      let it = t.list.find((x) => x.id === sit.id) || t.list.find((x) => normName(x.name) === normName(sit.name));
      const gradeOk = (g) => t.grades.some((x) => x.name === g);
      if (!it) { const ni = structuredClone(sit); if (!gradeOk(ni.grade)) ni.grade = t.grades[0].name; t.list.push(ni); undo.push({ t: 'itemAdd', id: ni.id }); n++; continue; }
      const before = JSON.stringify(it); const keepId = it.id; const grade = gradeOk(sit.grade) ? sit.grade : it.grade;
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, structuredClone(sit), { id: keepId, grade });
      undo.push({ t: 'itemSet', id: keepId, before, after: JSON.stringify(it) }); n++; continue;
    }
    if (c.kind === 'hand') { // 📖 이야기 봇에서 직접 만들거나 고친 카드 → 원본에 (원본의 자동 칸은 그대로)
      const sl = src && src.lore.find((x) => x.id === c.handId); if (!sl) continue;
      const bodyS = loreBody(sl);
      const l = b.lore.find((x) => x.id === sl.id) || b.lore.find((x) => !groupIdOf(x) && normName(x.name) === normName(sl.name));
      if (!l) { const nl = structuredClone(sl); nl.content = bodyS; b.lore.push(nl); undo.push({ t: 'loreAdd', id: nl.id, after: loreSnap(nl) }); n++; continue; }
      beforeOf(l); const tail = (String(l.content).match(AUTO_TAIL) || [''])[0];
      l.content = bodyS + tail; l.keys = [...(sl.keys || [])];
      for (const k of ['gongbang_look', 'gongbang_stages', 'da_kind']) if (extOf(sl)[k] !== undefined) extOf(l)[k] = structuredClone(extOf(sl)[k]);
      n++; continue;
    }
    if (c.kind === 'new') {
      const w = (mem.wiki || []).find((x) => x.name === c.who); if (!w || findL(w.name)) continue;
      const l = newLore(); l.name = w.name; l.keys = [...new Set([w.name, ...(w.keys || [])])].slice(0, 6);
      l.ext.da_kind = w.kind === 'person' ? 'person' : w.kind === 'place' ? 'place' : 'setting';
      if (w.kind === 'faction') l.ext.gongbang_faction = true;
      l.content = (w.kind === 'monster' ? `등급: 이야기에서 처음 나옴\n습성: ${clip(w.text, 200)}\n\n` : '') + w.text;
      const dl = p.dex && p.dex.look && p.dex.look[w.name];
      if (w.kind === 'person' && (dl || (lk.perm && lk.perm.tags))) l.ext.gongbang_look = { appearance: (dl && dl.appearance) || lk.perm.tags || '', outfits: [{ name: '평소', tags: (dl && dl.outfit) || (lk.outfit && lk.outfit.tags) || '' }], ...(dl && dl.seed ? { seed: dl.seed } : {}) };
      b.lore.push(l); undo.push({ t: 'loreAdd', id: l.id, after: loreSnap(l) }); n++; continue;
    }
    if (c.kind === 'item' || c.kind === 'ability') {
      const x = (mem.itemsNew || []).find((y) => y.name === c.what) || ((p.dex && p.dex.items) || []).find((y) => y.name === c.what); if (!x) continue;
      let it = t.list.find((o) => normName(o.name) === normName(x.name));
      if (!it) { it = { id: crypto.randomUUID(), type: ['아이템', '장비', '스킬'].includes(x.type) ? x.type : '아이템', name: x.name, grade: t.grades.some((g) => g.name === x.grade) ? x.grade : t.grades[0].name, owner: x.owner || '', origin: `이야기 "${p.title}" ${dayOfLabel(c.when)}`, history: [], effect: x.effect || '', desc: x.desc || '' }; t.list.push(it); undo.push({ t: 'itemAdd', id: it.id }); n++; }
      if (c.kind === 'ability' && mode !== 'base') { const l = findL(c.who); if (l && kindOf(l) === 'person') { beforeOf(l); const st = stageOf(l, c); st.ability = [st.ability, `${x.name}: ${x.effect || ''}`].filter(Boolean).join(' / '); } }
      continue;
    }
    if (c.kind === 'tier') {
      const cr = b.tiers && tierCrits(tiersOf(b)).find((x) => tierShort(x) === c.what); if (!cr) continue;
      const before = ((cr.items || {})[c.who] || {}).tier || '';
      cr.items[c.who] = { ...(cr.items[c.who] || {}), tier: c.to };
      undo.push({ t: 'tier', crit: c.what, who: c.who, before, after: c.to }); n++; continue;
    }
    if (c.kind === 'rel') {
      const [a, bb] = c.who.split(' ↔ '); const rs = relsOf(b); const r = rs.find((o) => (o.a === a && o.b === bb) || (o.a === bb && o.b === a));
      undo.push({ t: 'rel', a, b: bb, before: r ? r.label : null, after: c.to });
      if (r) r.label = c.to; else rs.push({ a, b: bb, label: c.to }); n++; continue;
    }
    if (c.kind === 'own') { const it = t.list.find((o) => o.name === c.who); if (!it) continue; undo.push({ t: 'item', id: it.id, k: 'owner', before: it.owner || '', after: c.to }); it.owner = c.to; n++; continue; }
    if (c.kind === 'mastery') {
      const it = t.list.find((o) => normName(o.name) === normName(c.what)); if (!it) continue;
      const i = SK.LEVELS.findIndex((x) => x.n === c.to); if (i < 0) continue;
      const before = it.lvBy ? JSON.parse(JSON.stringify(it.lvBy)) : null;
      it.lvBy = { ...(it.lvBy || {}), [c.who]: i };
      undo.push({ t: 'item', id: it.id, k: 'lvBy', before, after: JSON.parse(JSON.stringify(it.lvBy)) }); n++; continue;
    }
    // 아래는 인물 카드(로어)에 쓰는 것
    const l = findL(c.who); if (!l) continue;
    beforeOf(l); n++;
    if (c.kind === 'aff') loreSetLine(l, '소속', c.to);
    else if (c.kind === 'gone') loreAddLine(l, `(작가 전용) 이야기 "${p.title}" ${dayOfLabel(c.when)}: ${c.to}`);
    else if (c.kind === 'outfit') { const look = (extOf(l).gongbang_look ||= { appearance: '', outfits: [] }); look.outfits ||= []; const w = (lk.wardrobe || []).find((x) => x.name === c.what); if (!look.outfits.some((o) => normName(o && o.name) === normName(c.what))) look.outfits.push({ name: c.what, tags: (w && w.tags) || '' }); }
    else if (c.kind === 'body' || c.kind === 'age') {
      const tags = c.kind === 'body' ? (lk.perm && lk.perm.tags) || '' : (lk.age && lk.age.tags) || '';
      if (mode === 'base' && c.kind === 'body') { const look = (extOf(l).gongbang_look ||= { appearance: '', outfits: [] }); if (tags && !String(look.appearance || '').includes(tags)) look.appearance = [look.appearance, tags].filter(Boolean).join(', '); loreSetLine(l, '외형 변화', c.to); }
      else {
        if (c.kind === 'age' && lk.age && lk.age.label && !stageNames[l.name]) stageNames[l.name] = lk.age.label;
        const st = stageOf(l, c);
        st.looks = [st.looks, c.kind === 'age' ? String(c.to).replace(/^[^—]*—\s*/, '') : c.to].filter(Boolean).join(' / ');
        st.tags = [st.tags, tags].filter(Boolean).join(', ');
        if (c.kind === 'age' && lk.age && lk.age.label) st.age = st.age || lk.age.label;
      }
    }
  }
  for (const [id, before] of touched) { const l = b.lore.find((x) => x.id === id); if (l) undo.push({ t: 'lore', id, before, after: loreSnap(l) }); }
  return { n, undo };
}
// 이번 반영만 되돌려요: 반영 뒤에 원본에서 또 고친 칸은 건드리지 않아요
function mergeUndo(b, entry) {
  const t = itemsOf(b); let ok = 0, skip = 0;
  const snapOf = (l) => JSON.stringify({ content: l.content, keys: l.keys, stages: extOf(l).gongbang_stages || null, look: extOf(l).gongbang_look || null });
  for (const u of [...entry.undo].reverse()) {
    if (u.t === 'loreAdd') { const i = b.lore.findIndex((l) => l.id === u.id); if (i < 0) continue; if (snapOf(b.lore[i]) === u.after) { b.lore.splice(i, 1); ok++; } else skip++; }
    else if (u.t === 'lore') { const l = b.lore.find((x) => x.id === u.id); if (!l) continue; if (snapOf(l) !== u.after) { skip++; continue; } const o = JSON.parse(u.before); l.content = o.content; l.keys = o.keys; if (o.stages) extOf(l).gongbang_stages = o.stages; else delete extOf(l).gongbang_stages; if (o.look) extOf(l).gongbang_look = o.look; else delete extOf(l).gongbang_look; ok++; }
    else if (u.t === 'tier') { const cr = b.tiers && tierCrits(tiersOf(b)).find((x) => tierShort(x) === u.crit); const v = cr && (cr.items || {})[u.who]; if (!v || v.tier !== u.after) { skip++; continue; } if (u.before) v.tier = u.before; else delete cr.items[u.who]; ok++; }
    else if (u.t === 'rel') { const rs = relsOf(b); const i = rs.findIndex((o) => (o.a === u.a && o.b === u.b) || (o.a === u.b && o.b === u.a)); if (i < 0 || rs[i].label !== u.after) { skip++; continue; } if (u.before == null) rs.splice(i, 1); else rs[i].label = u.before; ok++; }
    else if (u.t === 'itemSet') { const it = t.list.find((o) => o.id === u.id); if (!it || JSON.stringify(it) !== u.after) { skip++; continue; } for (const k of Object.keys(it)) delete it[k]; Object.assign(it, JSON.parse(u.before)); ok++; }
    else if (u.t === 'itemAdd') { const i = t.list.findIndex((o) => o.id === u.id); if (i >= 0) { t.list.splice(i, 1); ok++; } }
    else if (u.t === 'item') { const it = t.list.find((o) => o.id === u.id); if (!it || JSON.stringify(it[u.k] ?? null) !== JSON.stringify(u.after ?? null)) { skip++; continue; } if (u.before == null) delete it[u.k]; else it[u.k] = u.before; ok++; }
  }
  return { ok, skip };
}
// 메시지 [from, to)를 기록해요 (참고용 앞 대화 4개 포함)
// 🎞 장 포스터: 장 요약이 만들어질 때 같이 적어 두는 정보 (그림은 보여 줄 때 이미 그려진 삽화에서 골라요. AI 호출·새 그림 없음)
function posterAdd(mem, c, s, ev, n) {
  const ea = (mem.eventAt || []).slice(s, s + ev.length), ew = (mem.eventWhen || []).slice(s, s + ev.length);
  const ats = ea.filter(Number.isInteger);
  const days = ev.map((e, i) => dayOf(ew[i]) ?? dayOf(e)).filter((d) => d != null);
  const bi = Math.round(Number(c.best)); const bAt = Number.isInteger(ea[bi]) ? ea[bi] : null;
  const line = String(c.line || '').replace(/\s+/g, ' ').trim() || String(c.text || '').split(/(?<=[.!?。])\s/)[0].slice(0, 50);
  const po = { n, title: String(c.title || '').trim() || `${n}장`, line: line.slice(0, 80), from: ats.length ? Math.min(...ats) : null, to: ats.length ? Math.max(...ats) : null, bestAt: bAt, who: String(c.who || '').trim().slice(0, 30), d0: days.length ? Math.min(...days) : null, d1: days.length ? Math.max(...days) : null, t: Date.now() };
  return [...(mem.posters || []), po].slice(-200);
}
// 🧭 인물 근황 흐름: 있는 곳·하는 일·상태가 바뀌기 직전 모습을 한 칸씩 남겨요 (최근 6칸). "D+3 해경 조사 → D+4 집으로 돌아옴"을 AI가 이어서 알 수 있게
const castSig = (c) => `${geoKey(c.where || '') || String(c.where || '').replace(/\s/g, '')}|${castStatus(c)}`; // 있는 곳·처지가 바뀔 때만 (하는 일만 바뀐 건 한 칸으로 치지 않아요)
function castHistPush(old, neu) {
  if (!old) return [];
  const h0 = Array.isArray(old.hist) ? old.hist : [];
  if (!(old.where || old.doing || old.state) || castSig(old) === castSig(neu)) return h0;
  const last = h0[h0.length - 1];
  const snap = { where: old.where || '', doing: old.doing || '', state: old.state || '', when: old.when || '', at: old.at || 0 };
  if (last && castSig(last) === castSig(snap)) return h0;
  return [...h0, snap].slice(-6);
}
async function playRecordRange(p, b, user, msgs, from, to, greeting) {
  const mem = p.mem;
  const lines = msgs.slice(from, to).map((m) => msgText(m, b, user));
  if (from === 0 && greeting) lines.unshift(`${b.name || '봇'}: ${String(greeting).replace(/<[^>]+>/g, ' ').trim()}`);
  if (!lines.join('').trim()) { mem.recordedTo = to; return; }
  const before = msgs.slice(Math.max(0, from - 4), from).map((m) => msgText(m, b, user));
  const chunk = lines.join('\n\n');
  const low = (chunk + '\n' + mem.now).toLowerCase();
  const rel = mem.wiki.filter((w) => [w.name, ...(w.keys || [])].some((k) => k && low.includes(String(k).toLowerCase()))).slice(0, 10);
  const others = mem.wiki.filter((w) => !rel.includes(w)).map((w) => w.name);
  const cast = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person').map((l) => l.name).filter(Boolean);
  const prompt = [
    `봇: ${b.name || ''}\n봇 설정 요약: ${clip(b.scenario || b.description, 600)}`,
    cast.length && `봇 로어북에 이미 있는 인물: ${cast.join(', ')}`,
    (() => { const f = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person' && battleOutfits(extOf(l).gongbang_look).length).map((l) => `- ${l.name}: ${battleOutfits(extOf(l).gongbang_look).map((o) => `[${o.name}] ${o.tags}`).join(' / ')}`); return f.length ? `전투·변신 때 모습이 정해진 인물 (그 인물이 전투·변신 중이면 looks의 form에 이 모습을 적고, 끝나면 form을 비워):\n${f.join('\n')}` : ''; })(),
    `지금 상황(예전 기록):\n${mem.now || '(없음)'}`,
    rel.length && `관련 위키 문서(고칠 때는 이 내용을 합쳐서 전체를 새로 써):\n${rel.map((w) => `## ${w.name} [${w.kind}] 키: ${(w.keys || []).join(', ')}\n${w.text}`).join('\n\n')}`,
    (() => { const f = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person' && (extOf(l).gongbang_look || {}).appearance && whoHit(b, l.name, low)).slice(0, 8).map((l) => `- ${l.name}: ${clip(extOf(l).gongbang_look.appearance, 200)}${stagesOf(l).length ? ` · 정해 둔 시기: ${stagesOf(l).map((x) => `${x.label}(${[x.age, x.when].filter(Boolean).join(', ')})`).join(' / ')}` : ''}`); return f.length ? `인물의 기본 외형 태그(이야기 시작 때 기준 · looks의 age를 쓸 때 여기서 나이·체형·얼굴만 바꿔. 이야기가 '정해 둔 시기'에 닿으면 ageName을 그 시기 이름 그대로 써):\n${f.join('\n')}` : ''; })(),
    Object.keys(mem.looks || {}).length && `인물의 지금 모습(예전 기록 · 바뀐 인물만 looks에 전체를 다시 써):\n${Object.entries(mem.looks).filter(([n, lk]) => low.includes(n.toLowerCase()) || (lk.keys || []).some((k) => low.includes(String(k).toLowerCase()))).slice(0, 8).map(([n, lk]) => `## ${n}\n${LOOK_PARTS.map(([k]) => `${k}${k === 'age' && lk[k] && lk[k].label ? ` [${lk[k].label}]` : ''}: ${(lk[k] && lk[k].ko) || ''} | ${(lk[k] && lk[k].tags) || ''}`).join('\n')}${wardrobeOf(b, n, lk).length ? '\n옷장: ' + wardrobeOf(b, n, lk).map((o) => o.name).join(', ') : ''}`).join('\n') || '(이번 대화에 나온 인물 기록 없음)'}`,
    Object.keys(mem.cast || {}).length && (() => { const cs = Object.entries(mem.cast).filter(([n]) => personKeys(mem, b, n).filter((k) => !GENERIC_NAME.test(k) || k === n).some((k) => low.includes(k.toLowerCase()))).slice(0, 12); return cs.length ? `인물 근황(예전 기록 · 이번 대화에 나온 인물은 cast에 지금 기준으로 다시 써. [자리 비움]인 사람이 돌아왔으면 지금 있는 곳으로 고쳐 적어):\n${cs.map(([n, c]) => `- ${n}${STATUS_WORD[castStatus(c)] ? ` [${STATUS_WORD[castStatus(c)].split('(')[0]}]` : ''}: 있는 곳 ${c.where || '?'} / 하는 일 ${c.doing || '?'} / 상태 ${c.state || '멀쩡'}${c.depth ? ' / 단계 ' + c.depth : ''}${(c.hist || []).length ? ` (그 전: ${(c.hist || []).slice(-2).map((h0) => [h0.when, h0.where, h0.doing].filter(Boolean).join(' ')).join(' → ')})` : ''}`).join('\n')}` : ''; })(),
    Object.keys(mem.rels || {}).length && (() => { const rs = Object.values(mem.rels).filter((r) => low.includes(r.a.toLowerCase()) || low.includes(r.b.toLowerCase())).sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 14); return rs.length ? `인물 사이의 지금 관계(예전 기록 · 이번 대화로 달라진 사이만 rels에 적어):\n${rs.map((r) => `- ${r.a} ↔ ${r.b}: ${r.label}`).join('\n')}` : ''; })(),
    Object.keys(mem.bonds || {}).length && (() => { const bs = Object.values(mem.bonds).filter((r) => low.includes(r.a.toLowerCase()) || low.includes(r.b.toLowerCase())).slice(-16); return bs.length ? `마음의 온도(지금 값, −100~100 · a의 마음 → b · 이번 대화로 움직인 만큼만 bond에 변화량으로 적어):\n${bs.map((r) => `- ${r.a} → ${r.b}: 호감 ${r.like}(${bondWord('like', r.like)}), 신뢰 ${r.trust}(${bondWord('trust', r.trust)})`).join('\n')}` : ''; })(),
    (mem.facts || []).length && `확정된 사실(번호 · 이미 적힌 것이니 facts에 다시 적지 마. 이번 대화에서 끝났거나 뒤집힌 것은 factsDone에 번호로):\n${factPick(mem.facts, 60).sort((x, y) => mem.facts.indexOf(x) - mem.facts.indexOf(y)).map((f) => `${mem.facts.indexOf(f) + 1}. ${factLine(f)}`).join('\n')}`,
    (mem.threads || []).some((t) => !t.done) && `열린 떡밥(번호 · 풀린 것은 threadsDone에 번호로):\n${threadRot(mem.threads.map((t, i) => t.done ? '' : `${i + 1}. ${t.text}`).filter(Boolean), 40, mem.recordedTo || 0).join('\n')}`,
    mem.when && `지금까지의 이야기 속 시점: ${mem.when}${K.calOf(b) ? ` (${cw(mem.when, { keepD: false })})` : ''}`,
    K.calOf(b) && `이야기 달력: D+0 = ${cw(`D+0 ${K.clock(K.calOf(b).hour, K.calOf(b).minute)}`, { keepD: false })}. 이번 기록의 "when"은 반드시 "D+n HH:MM" 형식(24시간, 예: "D+3 20:10")으로 적어 — 대화 속 마지막 장면의 시각이야. 시각이 글에 안 나오면 분위기(밤·낮)와 앞 시점에서 가장 그럴듯하게 추정해. 시점은 앞 시점보다 앞서면 안 돼(회상 장면은 제외).`,
    p.opts.autoItems !== false && (() => { const t = itemsOf(b); return `봇 도감에 이미 있는 것: ${t.list.map((x) => x.name).join(', ') || '(없음)'}\n도감 등급(낮은 순): ${t.grades.map((g) => g.name).join(', ')}`; })(),
    (() => { // 🎓 이번 대화에 나온 인물이 가진 스킬 목록 (skillUse에 이름 그대로 적게)
      const t = itemsOf(b); const sk = [...t.list, ...((p.dex && p.dex.items) || []), ...(mem.itemsNew || [])].filter((o) => itemType(o) === '스킬');
      const by = new Map();
      for (const o of sk) for (const who of splitNames(o.owner)) if (whoHit(b, who, low)) { if (!by.has(who)) by.set(who, new Set()); by.get(who).add(o.name); }
      return by.size ? `인물별 스킬 (skillUse에는 이 이름 그대로):\n${[...by].slice(0, 12).map(([w, ss]) => `- ${w}: ${[...ss].slice(0, 14).join(', ')}`).join('\n')}` : '';
    })(),
    b.tiers && (() => { // 🏆 등급 기준과 이번 대화에 나온 인물의 지금 등급 (statMove에 이 줄 이름 그대로)
      const crits = tierCrits(tiersOf(b)).filter((c) => Object.keys(c.items || {}).length);
      if (!crits.length) return '';
      const who = castOf(b).filter((n) => whoHit(b, n, low)).slice(0, 10);
      return `등급 기준(높은 순 · statMove의 what은 기준 이름, to는 줄 이름 그대로):\n${crits.map((c) => `- ${tierShort(c)}: ${c.rows.map(tierRowLabel).join(' > ')}`).join('\n')}${who.length ? `\n이번 대화에 나온 인물의 지금 등급:\n${who.map((n) => `- ${n}: ${crits.map((c) => `${tierShort(c)} ${statNow(mem, b, n, tierShort(c), ((c.items || {})[n] || {}).tier || '(없음)')}`).join(', ')}${statNow(mem, b, n, '소속') ? ` · 소속 ${statNow(mem, b, n, '소속')}` : ''}`).join('\n')}` : ''}`;
    })(),
    others.length && `다른 위키 문서 이름: ${others.slice(0, 120).join(', ')}`,
    before.length && `참고용 앞 대화(이미 기록됨):\n${before.map((t) => clip(t, 800)).join('\n')}`,
    (() => { const ws = (p.warns || []).filter((w) => w && w.at >= from && w.at < to); if (!ws.length) return '';
      const bad = ws.filter((w) => !w.ok), okd = ws.filter((w) => w.ok);
      return [bad.length && `⚠️ 주의: 새 대화의 답 중에 앱이 "기억과 어긋난다"고 경고했는데 작가가 그대로 둔 것이 있어. 실수로 쓰인 내용일 수 있으니, 그 어긋난 부분은 사실로 기록하지 마(죽었거나 실종된 사람을 살아 있거나 찾은 걸로 적지 말고, 확정된 사실을 뒤집거나 factsDone에 넣지 말고, 아직 올 날이 아닌 일을 일어난 걸로 적지 마). 그 답의 나머지는 평소처럼 기록해.\n${bad.map((w) => `- ${w.why}`).join('\n')}`,
        okd.length && `작가가 "의도한 장면"이라고 확인한 것(이건 실제로 일어난 일이니 기록을 맞춰 고쳐. 실종자를 찾았거나 죽은 줄 알았던 사람이 살아 있으면 factsDone how "찾음"):\n${okd.map((w) => `- ${w.why}${w.note ? ` (작가 메모: ${w.note})` : ''}`).join('\n')}`].filter(Boolean).join('\n\n'); })(),
    `새 대화(이걸 기록해):\n${cut(chunk, 24000)}`,
  ].filter(Boolean).join('\n\n');
  const j = await ai.chatJson(state.settings, ai.PLAY_RECORD_SYSTEM, prompt, { maxTokens: 6000 });
  mem.prev = JSON.parse(JSON.stringify({ ...mem, prev: null }));
  if (typeof j.now === 'string' && j.now.trim()) mem.now = j.now.trim();
  for (const w of Array.isArray(j.wiki) ? j.wiki : []) {
    const name = String(w.name || '').trim();
    if (!name) continue;
    const cur = mem.wiki.find((x) => x.name === name || (x.keys || []).includes(name));
    if (w.delete) { if (cur && !cur.pinned && !cur.locked) mem.wiki.splice(mem.wiki.indexOf(cur), 1); continue; }
    if (cur && cur.locked) continue;
    const text = String(w.text || '').trim();
    if (!text) continue;
    const keys = [...new Set([...(cur?.keys || []), ...(Array.isArray(w.keys) ? w.keys : [])].map((k) => String(k).trim()).filter(Boolean))].slice(0, 6);
    if (cur) Object.assign(cur, { text, keys, kind: w.kind || cur.kind, updatedAt: to });
    else mem.wiki.push({ id: crypto.randomUUID(), name, kind: KIND_LABEL[w.kind] ? w.kind : 'other', keys, text, policy: 'auto', updatedAt: to });
  }
  mem.looks ||= {};
  for (const x of Array.isArray(j.looks) ? j.looks : []) {
    const name = String((x && x.name) || '').trim();
    if (!name) continue;
    const cur = mem.looks[name] || (mem.looks[name] = {});
    if (cur.locked) continue;
    const part = (v) => ({ ko: String((v && v.ko) || '').trim(), tags: String((v && v.tags) || '').trim() });
    for (const [k] of LOOK_PARTS) {
      if (!x[k] || typeof x[k] !== 'object') continue;
      const nv = part(x[k]);
      // 영구 변화는 AI가 빠뜨려도 지워지지 않게: 비어 오면 예전 것을 지켜요 (없애려면 📖 기록에서 직접)
      if (k === 'perm' && !nv.ko && !nv.tags && cur.perm && (cur.perm.ko || cur.perm.tags)) continue;
      // 🌱 시기(자람·늙음)도 한번 적히면 AI가 빠뜨려도 남아요. 시기 이름이 바뀌면 새 시기의 얼굴을 새로 그려요(예전 시기는 ages 에 남김)
      if (k === 'age') {
        const old = cur.age;
        if (!nv.ko && !nv.tags) { if (old && (old.ko || old.tags)) continue; }
        else {
          nv.label = String(x.ageName || '').trim().slice(0, 20) || (old && old.label) || '';
          if (old && old.img && normName(old.label) === normName(nv.label)) nv.img = old.img;
          else if (old && (old.ko || old.tags)) { (cur.ages ||= []).push(old); if (cur.ages.length > 8) cur.ages.shift(); }
          nv.at = to; nv.when = String(j.when || mem.when || '').trim().slice(0, 30);
        }
      }
      cur[k] = nv;
    }
    // 👕 옷장: 새 옷차림은 쌓고, 전에 입던 옷차림을 다시 입으면 저장해 둔 태그를 그대로 써요(삽화가 같아지게)
    const oname = String(x.outfitName || '').trim().slice(0, 30);
    if (oname && cur.outfit && cur.outfit.tags && !/^(전투|변신)/.test(oname)) {
      const known = wardrobeOf(b, name, cur).find((o) => normName(o.name) === normName(oname));
      if (known) { cur.outfit.tags = known.tags; cur.outfit.name = known.name; }
      else { (cur.wardrobe ||= []).push({ name: oname, tags: cur.outfit.tags, ko: cur.outfit.ko }); cur.outfit.name = oname; if (cur.wardrobe.length > 30) cur.wardrobe.shift(); }
    }
    const w = mem.wiki.find((y) => y.name === name || (y.keys || []).includes(name));
    cur.keys = [...new Set([...(cur.keys || []), ...((w && w.keys) || []), ...((b.lore.find((l) => l.name === name) || {}).keys || [])])].slice(0, 6);
    if (!LOOK_PARTS.some(([k]) => cur[k] && (cur[k].ko || cur[k].tags))) delete mem.looks[name];
  }
  mem.eventAt ||= []; mem.eventWhen ||= [];
  // 🗓 세계 연표: 사건마다 이야기 속 시점을 같이 적어 둬요
  let when = String(j.when || '').trim().slice(0, 30);
  // 달력을 쓰는 봇은 시점이 뒤로 가면(회상 제외) 예전 시점을 지켜요
  if (when && K.calOf(b)) { const a = K.whenMin(when), o = K.whenMin(mem.when); if (a != null && o != null && a < o - 30) when = ''; }
  if (when) mem.when = when;
  mem.eventWhen ||= [];
  // ⚠️ 경고를 무시한 답에서 죽은·실종된 사람이 멀쩡히 한 일은 사건 연표에 넣지 않아요 (떠올림·장례·꿈 같은 건 남겨요)
  const deadInRange = warnOpen(p).filter((x) => x.kind === 'dead' && x.at >= from && x.at < to).flatMap((x) => x.names || []);
  if (deadInRange.length && Array.isArray(j.events)) j.events = j.events.filter((e) => { const t = String(e || ''); const bad = deadInRange.some((n) => t.includes(n)) && !/떠올|회상|기억|꿈|추모|영결|장례|순직|숨|죽|사망|애도|국화|영정|무덤|기일|실종|찾/.test(t); if (bad) console.log('[기록] 경고 무시된 답의 사건 줄 뺌:', t); return !bad; });
  { // 사건마다 시점: 줄에 D+n이 적혀 있으면 그걸, 여러 답을 한 번에 적었으면 답 머리글 [시기: …]을 차례대로 나눠 붙여요 (한꺼번에 마지막 시점으로 몰리지 않게)
    const hdr = []; for (let i = from; i < to; i++) { const m = msgs[i]; if (!m || m.role !== 'char') continue; const mm = String(m.data || '').match(/\[시기\s*[:：]\s*([^\]]{1,30})\]/); if (mm && dayOf(mm[1]) != null) hdr.push(mm[1].trim()); }
    const evs = (Array.isArray(j.events) ? j.events : []).map((e) => String(e || '').trim()).filter(Boolean);
    evs.forEach((e, i) => { const own = e.match(/D\s*\+\s*\d+(?:\s+\d{1,2}:\d{2})?/); const w0 = own ? own[0] : hdr.length > 1 ? hdr[Math.min(hdr.length - 1, Math.floor((i * hdr.length) / evs.length))] : '';
      mem.events.push(e); mem.eventAt[mem.events.length - 1] = from; mem.eventWhen[mem.events.length - 1] = w0 || when || mem.when || ''; }); }
  // 👥 인물 근황: 나온 인물만 지금 기준으로 덮어써요 (오래 안 나온 인물은 마지막 근황이 그대로 남아요)
  mem.cast ||= {};
  for (const c of Array.isArray(j.cast) ? j.cast : []) {
    let name = String((c && c.name) || '').trim();
    if (!name) continue;
    const lo = b.lore.find((l) => kindOf(l) === 'person' && (l.name === name || (l.keys || []).includes(name)));
    const wk = mem.wiki.find((y) => y.name === name || (y.keys || []).includes(name));
    name = (lo && lo.name) || (wk && wk.name) || name;
    const line = (v) => String(v || '').trim().slice(0, 80);
    const old = mem.cast[name] || null;
    const prevWhere = (old || {}).where || '';
    mem.cast[name] = { where: line(c.where), doing: line(c.doing), state: line(c.state), mood: String(c.mood || '').trim().slice(0, 40), depth: line(c.depth) || ((old || {}).depth || ''), voice: String(c.voice || '').trim().slice(0, 90) || ((old || {}).voice || ''), at: to, when: when || mem.when || '', hist: [] };
    { const cn = mem.cast[name]; if (castStatus(cn) === 'away' && MISSING_RE.test(cn.state)) cn.state = cn.state.replace(MISSING_RE, '').replace(/^[\s,·/]+|[\s,·/]+$/g, ''); } // "해경 조사받으러 감 · 실종"처럼 잘못 적힌 실종은 지워요 (있는 곳을 아니까)
    mem.cast[name].hist = castHistPush(old, mem.cast[name]);
    // 🗺 지나온 길: 있는 곳이 바뀌면 한 칸씩 쌓아요
    const nowWhere = mem.cast[name].where;
    if (nowWhere && geoKey(nowWhere) !== geoKey(prevWhere)) {
      const t = ((mem.trail ||= {})[name] ||= []);
      if (!t.length && prevWhere) t.push({ where: prevWhere, at: from, when: '' });
      t.push({ where: nowWhere, at: to, when: when || mem.when || '' });
      if (t.length > 30) t.splice(0, t.length - 30);
    }
  }
  // 💞 관계 변화: 두 사람 사이가 달라졌을 때만 한 칸씩 쌓아요 (지금 관계 + 달라진 까닭 + 언제)
  mem.rels ||= {};
  const canonP = (v) => { const n = String(v || '').trim(); if (!n) return ''; if (n === user || n === '{{user}}') return user; if (n === '{{char}}') return b.name || n; const lo = b.lore.find((l) => kindOf(l) === 'person' && (l.name === n || (l.keys || []).includes(n))); const wk = mem.wiki.find((y) => y.kind === 'person' && (y.name === n || (y.keys || []).includes(n))); return ((lo && lo.name) || (wk && wk.name) || n).slice(0, 40); };
  // 💗 마음(호감·신뢰) 오르내림 + 문턱을 넘으면 관계 이벤트
  p.bondMoved = [...(p.bondMoved || []), ...bondApply(mem, j.bond, to, when, canonP)];
  // 🏆 등급·전투력·각성 깊이·소속 변화 (원본 봇은 그대로, 이 이야기에만 쌓여요)
  statApply(mem, j.statMove, b, to, when, canonP);
  for (const r of Array.isArray(j.rels) ? j.rels : []) {
    const canon = (v) => { const n = String(v || '').trim(); if (!n) return ''; if (n === user || n === '{{user}}') return user; if (n === '{{char}}') return b.name || n; const lo = b.lore.find((l) => kindOf(l) === 'person' && (l.name === n || (l.keys || []).includes(n))); const wk = mem.wiki.find((y) => y.kind === 'person' && (y.name === n || (y.keys || []).includes(n))); return ((lo && lo.name) || (wk && wk.name) || n).slice(0, 40); };
    const [ra, rb] = [canon(r && r.a), canon(r && r.b)].sort();
    const label = String((r && r.label) || '').trim().slice(0, 24);
    if (!ra || !rb || ra === rb || !label) continue;
    const key = ra + '|' + rb;
    const cur = (mem.rels[key] ||= { a: ra, b: rb, label: '', at: 0, hist: [] });
    if (!cur.hist.length) { // 봇 관계도에 있던 사이면 그걸 출발점으로 적어 둬요
      const base = relsOf(b).find((o) => (o.a === ra && o.b === rb) || (o.a === rb && o.b === ra));
      if (base && base.label && base.label !== label) cur.hist.push({ label: String(base.label).slice(0, 24), why: '이야기 시작 때', at: 0, when: '' });
    }
    const last = cur.hist[cur.hist.length - 1];
    if (last && last.label === label) continue;
    cur.hist.push({ label, why: String((r && r.why) || '').trim().slice(0, 80), at: to, when: when || mem.when || '' });
    if (cur.hist.length > 24) cur.hist.splice(1, cur.hist.length - 24); // 맨 처음과 최근 것을 남겨요
    cur.label = label; cur.at = to;
  }
  // 🔒 확정된 사실(죽음·약속·비밀·영구 변화·금기) · 🧵 열린 떡밥
  mem.facts ||= []; mem.threads ||= [];
  for (const f of Array.isArray(j.facts) ? j.facts : []) {
    const text = String((f && f.text) || '').trim().slice(0, 120);
    if (!text) continue;
    const kind = FACT_KIND[f.kind] ? f.kind : 'rule';
    const who = (Array.isArray(f.who) ? f.who : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 4);
    const nn = (x) => String(x || '').replace(/\s+/g, '');
    if (f.replace) { const i = mem.facts.findIndex((o) => !o.locked && nn(o.text).includes(nn(f.replace))); if (i >= 0) { const how = factDoneHow(text); mem.facts[i] = { ...mem.facts[i], text, kind: mem.facts[i].kind === 'death' && how === '찾음' ? 'change' : kind, who, at: to, when: when || mem.when || '', ...(how && mem.facts[i].kind !== 'death' ? { done: how, doneAt: to, at: mem.facts[i].at } : {}) }; continue; } }
    if (mem.facts.some((o) => nn(o.text) === nn(text))) continue;
    { const mo = factMatchOld(mem.facts, text, who); // 기록 AI가 replace를 빠뜨려도 앱이 짝을 찾아 고쳐요
      if (mo) { const o = mo.f; if (o.kind === 'death') Object.assign(o, { kind: 'change', text, who: [...new Set([...(o.who || []), ...who])].slice(0, 4), at: to, when: when || mem.when || '' }); else Object.assign(o, { done: mo.how, doneAt: to, text, doneWhen: when || mem.when || '' }); continue; } }
    mem.facts.push({ id: crypto.randomUUID(), kind, text, who, at: to, when: when || mem.when || '', src: 'ai' });
  }
  for (const d of Array.isArray(j.factsDone) ? j.factsDone : []) { // 번호로 끝났다고 알려 온 사실
    const o = mem.facts[(+(d && (d.n ?? d.i)) || +d || 0) - 1]; if (!o || o.locked || o.done) continue;
    const how = ['지킴', '깨짐', '찾음', '들통남', '끝남'].includes(d && d.how) ? d.how : '끝남'; const t2 = String((d && d.text) || '').trim().slice(0, 120);
    if (o.kind === 'death') { if (how === '찾음') Object.assign(o, { kind: 'change', text: t2 || o.text + ' → 찾음', at: to, when: when || mem.when || '' }); continue; }
    Object.assign(o, { done: how, doneAt: to, doneWhen: when || mem.when || '', ...(t2 ? { text: t2 } : {}) });
  }
  // ⚠️ 경고를 무시한 답 때문에 죽음·실종 기록이 뒤집히지 않게 지켜요 (작가가 '의도한 장면'이라고 한 건 그대로 둬요)
  for (const w of warnOpen(p).filter((x) => x.kind === 'dead' && x.at >= from && x.at < to)) {
    for (const n of w.names || []) {
      const was = (mem.prev.cast || {})[n], now = (mem.cast || {})[n];
      const df = (mem.prev.facts || []).filter((f) => f.kind === 'death' && (f.who || []).includes(n));
      const gone = was && GONE_RE.test(String(was.state || '')) ? was.state : df.length ? (/실종/.test(df[df.length - 1].text) ? '실종 (기록상)' : '사망 (기록상)') : '';
      if (gone && now && !GONE_RE.test(String(now.state || ''))) mem.cast[n] = was ? { ...was } : { ...now, where: '', doing: '', state: gone };
      for (const of of df) {
        const i = mem.facts.findIndex((f) => f.id === of.id);
        if (i < 0) mem.facts.push({ ...of }); else if (mem.facts[i].kind !== 'death') mem.facts[i] = { ...of };
      }
    }
  }
  if (mem.facts.length > 120) { const keep = mem.facts.filter((f) => f.locked || f.kind === 'death'); const rest = mem.facts.filter((f) => !f.locked && f.kind !== 'death').slice(-(120 - keep.length)); mem.facts = [...keep, ...rest].sort((x, y) => (x.at || 0) - (y.at || 0)); }
  for (const t of Array.isArray(j.threads) ? j.threads : []) {
    const text = String(typeof t === 'string' ? t : (t && t.text) || '').trim().slice(0, 120);
    if (!text) continue;
    const nn = (x) => String(x || '').replace(/\s+/g, '');
    if (mem.threads.some((o) => nn(o.text) === nn(text))) continue;
    mem.threads.push({ id: crypto.randomUUID(), text, at: to, when: when || mem.when || '', done: false });
  }
  for (const n of Array.isArray(j.threadsDone) ? j.threadsDone : []) { const t = mem.threads[(+n || 0) - 1]; if (t && !t.done) { t.done = true; t.doneAt = to; } }
  if (mem.threads.length > 80) mem.threads = [...mem.threads.filter((t) => !t.done), ...mem.threads.filter((t) => t.done).slice(-20)].sort((x, y) => (x.at || 0) - (y.at || 0));
  // 🗺 지도에 올릴 곳(균열·출몰·전투·사건)과 그 좌표
  mem.sites ||= {};
  for (const x of Array.isArray(j.sites) ? j.sites : []) {
    const name = String((x && x.name) || '').trim().slice(0, 40);
    if (!name || !String(x.where || '').trim()) continue;
    const old = mem.sites[name] || {};
    mem.sites[name] = { kind: ['portal', 'danger', 'battle', 'event'].includes(x.kind) ? x.kind : (old.kind || 'event'), where: String(x.where).trim().slice(0, 80), note: String(x.note || old.note || '').trim().slice(0, 120), state: String(x.state || '').trim().slice(0, 30), at: to, first: old.first || to, when: when || mem.when || '', day0: old.day0 ?? dayOf(when || mem.when) };
  }
  { const ks = Object.keys(mem.sites); if (ks.length > 300) ks.sort((x, y) => (mem.sites[x].at || 0) - (mem.sites[y].at || 0)).slice(0, ks.length - 300).forEach((k) => delete mem.sites[k]); }
  mem.geo ||= {};
  for (const x of Array.isArray(j.places) ? j.places : []) {
    const k = geoKey(x && x.where);
    if (!k || (mem.geo[k] && !mem.geo[k].none) || (mem.geo[k] && mem.geo[k].src === 'manual')) continue;
    mem.geo[k] = x.real !== false && hasGeo(x) ? { lat: +x.lat, lng: +x.lng, zoom: +x.zoom || 10, q: String(x.q || '').slice(0, 80), label: String(x.where).slice(0, 30), src: 'ai' } : { none: true, label: String(x.where).slice(0, 30) };
  }
  // 📦 도감: 이야기에 처음 나온 아이템·장비·스킬을 모아 둬요 (기록이 끝나면 봇 도감에 넣어요)
  if (p.opts.autoItems !== false) {
    const t = itemsOf(b); const nn = (x) => String(x || '').replace(/\s+/g, '').toLowerCase();
    mem.itemsNew ||= [];
    for (const x of Array.isArray(j.items) ? j.items : []) {
      const name = String((x && x.name) || '').trim().slice(0, 40);
      if (!name || t.list.some((o) => nn(o.name) === nn(name) || (o.alias || []).some((a) => nn(a) === nn(name))) || mem.itemsNew.some((o) => nn(o.name) === nn(name)) || ((p.dex && p.dex.items) || []).some((o) => nn(o.name) === nn(name))) continue;
      const line = (v, n) => String(v || '').trim().slice(0, n);
      mem.itemsNew.push({ name, type: ['아이템', '장비', '스킬'].includes(x.type) ? x.type : '아이템', grade: t.grades.some((g) => g.name === x.grade) ? x.grade : t.grades[0].name, owner: line(x.owner, 60), effect: line(x.effect, 200), desc: line(x.desc, 400), at: to, when: when || mem.when || '' });
    }
  }
  // 🔁 이미 도감에 있는 물건의 주인이 바뀐 일 (건넴·빼앗김·유품·분실·보관)
  if (p.opts.autoItems !== false) {
    mem.itemMoves ||= [];
    for (const x of Array.isArray(j.itemMoves) ? j.itemMoves : []) {
      const item = String((x && x.item) || '').trim().slice(0, 40);
      if (!item) continue;
      const m = { item, to: String(x.to || '').trim().slice(0, 60), from: String(x.from || '').trim().slice(0, 60), at: to };
      if (typeof x.stored === 'boolean') m.stored = x.stored;
      mem.itemMoves.push(m);
      // 이 이야기 안의 소유 기록 (되돌리기·갈림길 때 기억과 같이 되돌아가요) + 사건 줄
      const t0 = itemsOf(b); const nn0 = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
      const base = t0.list.find((o) => nn0(o.name) === nn0(item) || (o.alias || []).some((a) => nn0(a) === nn0(item))) || (mem.itemsNew || []).find((o) => nn0(o.name) === nn0(item));
      if (!base) continue;
      const io = ((mem.itemOwn ||= {})[base.name] ||= { type: base.type || '아이템', log: [] });
      const cur = io.log[io.log.length - 1] || { owner: base.owner || '', stored: !!base.stored };
      const skill = (base.type || '아이템') === '스킬';
      let owner = cur.owner;
      if (m.to || (!m.to && typeof m.stored !== 'boolean')) owner = skill && m.to ? [...new Set([...String(cur.owner).split(/[,，、]/).map((v) => v.trim()).filter(Boolean), ...m.to.split(/[,，、]/).map((v) => v.trim()).filter(Boolean)])].join(', ') : m.to;
      const stored = typeof m.stored === 'boolean' ? m.stored : cur.stored;
      if (owner === cur.owner && stored === cur.stored) continue;
      io.log.push({ at: to, owner, stored, from: cur.owner });
      const who0 = m.from || cur.owner;
      const line = owner !== cur.owner ? (owner ? `${who0 ? who0 + '의 ' : ''}${base.name}이(가) ${owner}에게 ${skill ? '전해짐' : '넘어감'}` : `${who0 ? who0 + '의 ' : ''}${base.name}을(를) 잃음(주인 없음)`) : `${cur.owner ? cur.owner + '의 ' : ''}${base.name}이(가) ${stored ? '보관 중' : '다시 몸에 지님'}`;
      mem.events.push('🎒 ' + line); mem.eventAt[mem.events.length - 1] = from; mem.eventWhen[mem.events.length - 1] = when || mem.when || '';
    }
  }
  // 🎓 스킬 숙련도: 이번 대화에서 쓴 스킬마다 횟수를 쌓고, 단계가 오르면 사건 줄로 남겨요
  {
    const t = itemsOf(b); const all = [...t.list, ...((p.dex && p.dex.items) || []), ...(mem.itemsNew || [])].filter((o) => itemType(o) === '스킬');
    const nn = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
    mem.mastery ||= {};
    for (const x of Array.isArray(j.skillUse) ? j.skillUse : []) {
      const who = String((x && x.who) || '').trim().slice(0, 40), sn = String((x && x.skill) || '').trim();
      const it = all.find((o) => nn(o.name) === nn(sn) || (o.alias || []).some((a) => nn(a) === nn(sn)));
      if (!who || !it) continue;
      const own = splitNames(it.owner); const whoFull = own.find((o) => nn(o) === nn(who)) || own.find((o) => nn(who).length >= 2 && (nn(o).includes(nn(who)) || nn(who).includes(nn(o)))) || (own.length ? '' : who);
      if (!whoFull) continue;
      const key = SK.masteryKey(whoFull, it.name);
      const e = (mem.mastery[key] ||= { who: whoFull, skill: it.name, lv0: SK.lvIdx(it, whoFull), log: [] });
      const was = SK.mastery({ lv: e.lv0 }, mstUses(mem, e.who, e.skill)).i;
      e.log.push({ at: to, n: Math.min(3, Math.max(1, Math.round(Number(x.n)) || 1)) });
      const now = SK.mastery({ lv: e.lv0 }, mstUses(mem, e.who, e.skill));
      if (now.i > was) { mem.events.push(`🎓 ${e.who}의 ${e.skill}이(가) ${now.name} 단계에 이름`); mem.eventAt[mem.events.length - 1] = from; mem.eventWhen[mem.events.length - 1] = when || mem.when || ''; }
    }
    const ks = Object.keys(mem.mastery); if (ks.length > 300) ks.sort((x, y) => ((mem.mastery[x].log.slice(-1)[0] || {}).at || 0) - ((mem.mastery[y].log.slice(-1)[0] || {}).at || 0)).slice(0, ks.length - 300).forEach((k) => delete mem.mastery[k]);
  }
  { const ks = Object.keys(mem.cast); if (ks.length > 400) ks.sort((x, y) => (mem.cast[x].at || 0) - (mem.cast[y].at || 0)).slice(0, ks.length - 400).forEach((k) => delete mem.cast[k]); }
  // 🕰 바뀐 것 모으기 (기록 전 기억과 비교)
  try { if (!mem.chg) chgBackfill(mem.prev || {}, b); mem.chg ||= (mem.prev && mem.prev.chg) || []; chgCollect(mem, mem.prev, b, from, to, when || mem.when || ''); } catch (e) { console.warn('[바뀐 것]', e); }
  mem.recordedTo = to;
  // 사건이 20줄 쌓이면 한 장으로, 장이 10개 넘으면 오래된 6장을 한 부로
  while (mem.events.length - mem.chapteredTo >= 20) {
    const ev = mem.events.slice(mem.chapteredTo, mem.chapteredTo + 20);
    const c = await ai.chatJson(state.settings, ai.PLAY_CHAPTER_SYSTEM, `${mem.chapters.length ? `바로 앞 장: ${mem.chapters[mem.chapters.length - 1].title}\n${clip(mem.chapters[mem.chapters.length - 1].text, 600)}\n\n` : ''}사건 기록:\n${ev.map((e) => '- ' + e).join('\n')}`, { maxTokens: 3000 });
    mem.chapN = (mem.chapN || 0) + 1;
    // AI가 앞 장 제목을 따라 '2장. …'을 붙여 와도 '2장. 2장.'으로 겹치지 않게
    mem.chapters.push({ title: `${mem.chapN}장. ${String(c.title || '').replace(/^\s*(?:제\s*)?\d+\s*장\s*[.:·)\-]?\s*/, '')}`.trim(), text: String(c.text || ev.join(' / ')) });
    mem.posters = posterAdd(mem, c, mem.chapteredTo, ev, mem.chapN);
    mem.chapteredTo += 20;
  }
  if (mem.chapters.length > 8) {
    const old = mem.chapters.slice(0, 5);
    const a = await ai.chatJson(state.settings, ai.PLAY_ARC_SYSTEM, old.map((c) => `■ ${c.title}\n${c.text}`).join('\n\n'), { maxTokens: 4000 });
    mem.arcN = (mem.arcN || mem.arcs.length) + 1;
    mem.arcs.push({ title: `${mem.arcN}부. ${a.title || ''}`.trim(), text: String(a.text || old.map((c) => c.title).join(' / ')) });
    mem.chapters.splice(0, 5);
  }
  // 부가 6개를 넘으면 가장 오래된 3부를 하나로 (몇천 턴이 가도 줄거리 크기가 일정하게)
  if (mem.arcs.length > 6) {
    const old = mem.arcs.slice(0, 3);
    const a = await ai.chatJson(state.settings, ai.PLAY_ARC_SYSTEM, old.map((c) => `■ ${c.title}\n${c.text}`).join('\n\n'), { maxTokens: 4000 });
    mem.arcs.splice(0, 3, { title: `옛이야기 (${old[0].title.split('.')[0]}~${old[2].title.split('.')[0]}). ${a.title || ''}`.trim(), text: String(a.text || '') });
  }
}

// 삽화를 그 장면이 나오는 문단 바로 아래에 넣어요 (감독이 골라 준 본문 구절로 자리를 찾고, 못 찾으면 고르게 나눠요)
const buzzWrapOf = (body) => [...body.querySelectorAll('div')].find((d) => d.firstElementChild && /^📡/.test(d.firstElementChild.textContent || ''));
function placeIll(body, done) {
  if (!done.length) return;
  const wrap = buzzWrapOf(body);
  const paras = [...body.querySelectorAll('p, li, blockquote')].filter((e) => !(wrap && wrap.contains(e)) && e.textContent.trim() && !e.querySelector('p'));
  const norm = (t) => String(t || '').replace(/[\s"'“”‘’*_.,!?…]/g, '');
  const lastAt = new Map();
  done.forEach(({ x, el, badge }, i) => {
    const a = norm(x.anchor);
    let t = a.length >= 4 ? (paras.find((e) => norm(e.textContent).includes(a)) || paras.find((e) => norm(e.textContent).includes(a.slice(0, 8)))) : null;
    if (!t && paras.length) t = paras[Math.min(paras.length - 1, Math.floor(((i + 1) * paras.length) / (done.length + 1)))];
    if (t) { (lastAt.get(t) || t).after(el); lastAt.set(t, el); if (badge) { el.after(badge); lastAt.set(t, badge); } }
    else { if (wrap) wrap.before(el); else body.append(el); if (badge) el.after(badge); }
  });
}
// ----- ✨ 몰입 연출 도우미 (AI 호출 없이 글에서 바로 짐작해요) -----
const SKY_STOPS = [[0, 235, 45, 12], [5, 250, 40, 18], [6.5, 18, 45, 30], [8, 205, 45, 28], [12, 205, 55, 32], [16, 200, 45, 28], [18, 20, 55, 30], [20, 255, 40, 19], [24, 235, 45, 12]];
function skyColor(hr) {
  let a = SKY_STOPS[0], c = SKY_STOPS[SKY_STOPS.length - 1];
  for (let i = 0; i < SKY_STOPS.length - 1; i++) if (hr >= SKY_STOPS[i][0] && hr <= SKY_STOPS[i + 1][0]) { a = SKY_STOPS[i]; c = SKY_STOPS[i + 1]; break; }
  const t = c[0] === a[0] ? 0 : (hr - a[0]) / (c[0] - a[0]);
  let dh = c[1] - a[1]; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
  return `hsl(${Math.round((a[1] + dh * t + 360) % 360)} ${Math.round(a[2] + (c[2] - a[2]) * t)}% ${Math.round(a[3] + (c[3] - a[3]) * t)}%)`;
}
const skyIcon = (hr) => (hr >= 20 || hr < 5 ? '🌙' : hr < 8 ? '🌅' : hr < 17 ? '☀️' : '🌇');
const MOOD_BATTLE = /전투|칼날|검을|검이|총성|총알|폭발|베었|베어|휘둘|찔렀|찔러|비명|충돌|공격|피가|피를|피투성|쓰러졌|돌진|발톱|으르렁|포효|터져|핏|주먹|타격|막아냈|맞부딪/g;
const MOOD_HORROR = /소름|섬뜩|오싹|공포|무서|괴물|그림자|속삭|어둠 속|기괴|비릿|썩은|시체|악취|울음소리|시선이|등골|떨리|숨을 죽|불길|으스스/g;
const MOODS = { night: { ico: '🌙', name: '밤' }, dusk: { ico: '🌇', name: '해 질 녘' }, battle: { ico: '⚔️', name: '전투' }, horror: { ico: '👁', name: '긴장·공포' } };
// 마지막 답에서 분위기를 짐작: 전투·공포는 낱말이 여러 번 나올 때만, 아니면 시각(밤·해질녘)
function moodOf(text, hr) {
  const t = String(text || '');
  const nb = (t.match(MOOD_BATTLE) || []).length, nh = (t.match(MOOD_HORROR) || []).length;
  if (nb >= 4 && nb >= nh) return 'battle';
  if (nh >= 3) return 'horror';
  if (hr != null) return hr >= 20 || hr < 5 ? 'night' : hr >= 17 ? 'dusk' : '';
  return /밤|새벽|달빛|한밤|자정/.test(t) ? 'night' : /노을|해질녘|해 질 녘|석양/.test(t) ? 'dusk' : '';
}
// ----- 🌧 날씨·분위기 입자 (AI 호출 없이 글에서 짐작, canvas 몇 십 개만 은은하게) -----
const WX_RE = {
  rain: /비가 (?:내리|내렸|내려|쏟|퍼붓|퍼부|왔|온다|오고|오는)|빗방울|빗줄기|빗소리|폭우|소나기|장대비|보슬비|가랑비|비에 젖|비를 맞|굵은 비/g,
  snow: /눈발|눈송이|함박눈|눈보라|첫눈|눈이 (?:내리|내렸|내려|쌓|흩날|펑펑|왔|온다|오고)|흰 눈|설원|폭설/g,
  ash: /잿가루|재가 (?:날|흩|떨|내)|재처럼|불티|불똥|불꽃이 (?:튀|날)|불길이 (?:번|치솟)|화염|타오르는|잿더미/g,
  fog: /안개|자욱|짙은 연기|연기가 (?:가득|피어)|뿌연|운무|물안개/g,
};
const WX_STOP = /비가 (?:그쳤|멎|잦아들)|비는 그쳤|눈이 (?:그쳤|멎)|하늘이 개|구름이 걷|맑게 갰|안개가 (?:걷|사라|흩어)|연기가 (?:걷|사라)|재가 가라앉/;
const WX_NAME = { rain: '🌧 비', snow: '❄ 눈', ash: '🔥 재', fog: '🌫 안개' };
// 최근 답 3개를 새것부터 보며 날씨를 정해요. 비·눈은 한 번만 나와도, 재·안개는 두 번 이상 나와야 해요. 그쳤다는 말이 있으면 없음
function weatherOf(texts, mood) {
  for (const t0 of texts.slice(0, 3)) {
    const t = String(t0 || '');
    let best = '', bn = 0;
    for (const k of Object.keys(WX_RE)) { const n = (t.match(WX_RE[k]) || []).length; if (n >= (k === 'rain' || k === 'snow' ? 1 : 2) && n > bn) { best = k; bn = n; } }
    if (WX_STOP.test(t) && bn < 3) return { kind: '' };
    if (best) return { kind: best, heavy: bn >= 3 };
  }
  return mood === 'horror' ? { kind: 'fog', heavy: false } : { kind: '' };
}
const fxReduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const lightOn = () => readOf().light === true; // 🪶 가벼운 모드: 연출·움직임을 끄고 삽화를 화면 근처 것만 메모리에 둬요
const fxOn = (key) => !fxReduced() && !lightOn() && document.documentElement.dataset.fx !== 'off' && readOf()[key] !== false;
// 날씨 캔버스: 개수를 제한하고(폰 적게) 약 30프레임, 화면이 안 보이면 멈춰요
function makeWeather(layer, canvas) {
  const ctx = canvas.getContext('2d');
  let kind = '', heavy = false, parts = [], W = 0, H = 0, raf = 0, last = 0, swapT = 0;
  const small = () => Math.min(innerWidth, innerHeight) < 700;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const init = () => {
    W = canvas.width = Math.max(1, canvas.clientWidth); H = canvas.height = Math.max(1, canvas.clientHeight);
    const n = ({ rain: small() ? 42 : 80, snow: small() ? 34 : 60, ash: small() ? 26 : 46 }[kind] || 0) * (heavy ? 1.8 : 1);
    parts = Array.from({ length: Math.round(n) }, () => mk(true));
  };
  const mk = (anyY) => {
    const x = rnd(0, W), y = anyY ? rnd(0, H) : (kind === 'ash' ? H + 10 : -12);
    if (kind === 'rain') return { x, y, v: rnd(9, 15), l: rnd(9, 18), a: rnd(0.12, 0.28) };
    if (kind === 'snow') return { x, y, v: rnd(0.6, 1.6), r: rnd(1, 2.6), s: rnd(0, 6.28), a: rnd(0.35, 0.7) };
    return { x, y, v: rnd(0.5, 1.4), r: rnd(0.8, 2.2), s: rnd(0, 6.28), a: rnd(0.25, 0.6), h: Math.random() < 0.6 ? 22 : 0 };
  };
  const frame = (t) => {
    raf = 0;
    if (!canvas.isConnected) return;
    if (document.hidden || !kind || kind === 'fog') return;
    raf = requestAnimationFrame(frame);
    if (t - last < 33) return; last = t;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      if (kind === 'rain') {
        ctx.strokeStyle = `rgba(190,210,255,${p.a})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.l * 0.18, p.y + p.l); ctx.stroke();
        p.y += p.v; p.x -= p.v * 0.18; if (p.y > H) Object.assign(p, mk(false), { y: -p.l }); if (p.x < -10) p.x = W + 10;
      } else if (kind === 'snow') {
        ctx.fillStyle = `rgba(255,255,255,${p.a})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
        p.s += 0.03; p.x += Math.sin(p.s) * 0.5; p.y += p.v; if (p.y > H + 4) Object.assign(p, mk(false));
      } else {
        ctx.fillStyle = p.h ? `rgba(255,150,70,${p.a})` : `rgba(170,170,180,${p.a * 0.8})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
        p.s += 0.04; p.x += Math.sin(p.s) * 0.6 + 0.2; p.y -= p.v; if (p.y < -6) Object.assign(p, mk(false));
      }
    }
  };
  const go = () => { cancelAnimationFrame(raf); raf = 0; ctx.clearRect(0, 0, canvas.width, canvas.height); layer.dataset.wx = kind; if (kind && kind !== 'fog') { init(); raf = requestAnimationFrame(frame); } layer.classList.toggle('on', !!kind); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && kind && kind !== 'fog' && !raf && canvas.isConnected) raf = requestAnimationFrame(frame); });
  addEventListener('resize', () => { if (canvas.isConnected && kind && kind !== 'fog') init(); });
  return {
    // 칸 크기가 바뀌면 캔버스 해상도도 맞춰요 (안 맞으면 입자가 세로로 길게 늘어져 글자를 가리는 줄처럼 보여요)
    resize() { if (canvas.isConnected && kind && kind !== 'fog' && (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight)) init(); },
    set(k, hv) {
      if (k === kind && !!hv === heavy) return;
      clearTimeout(swapT);
      const change = () => { kind = k; heavy = !!hv; go(); };
      if (kind && k !== kind) { layer.classList.remove('on'); swapT = setTimeout(change, 700); } else change();
    },
  };
}
const PLAY_CSS = `:host{display:block} .povs{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px} .warnbar{margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(240,170,60,.12);border:1px solid rgba(240,170,60,.45);font-size:13px;line-height:1.5} .warnbar small{display:block;opacity:.75;margin-top:2px} .warnbar.ok{background:transparent;border-style:dashed;opacity:.7} .m{margin-bottom:14px} .who{font-size:12px;font-weight:700;color:#a9a3c9;margin-bottom:4px;display:flex;gap:6px;align-items:center}
.body{background:#23232d;border:1px solid #34343f;border-radius:12px;padding:10px 14px;line-height:1.8;font-size:15.5px;color:#e8e8f0;overflow-wrap:anywhere}
.u .body{background:#2c2940;border-color:#4a4470} .body p{margin:0 0 .75em} .body p:last-child{margin-bottom:0} .body img{max-width:100%;border-radius:8px}
img.ill{display:block;max-width:100%;max-height:70vh;border-radius:12px;margin:8px auto 0;cursor:pointer} .body img.ill{display:block;width:calc(100% + 28px);max-width:none;max-height:none;margin:2px -14px 16px;border-radius:0;border:0;background:none}
@media (min-width:900px){.body img.ill{width:min(100%,560px);margin:4px auto 18px;border-radius:14px}} .illwait{margin-top:8px;padding:10px 12px;border:1px dashed #4a4470;border-radius:12px;color:#a9a3c9;font-size:13px}
mark{background:none;color:#ffd866} .wait{color:#a9a3c9;display:flex;align-items:center;gap:8px;flex-wrap:wrap} button.gsw{border:1px solid #444;background:#2a2a34;color:#ddd;border-radius:6px;padding:0 6px;cursor:pointer}
@media (min-width:900px){.body{font-size:17px;line-height:1.9;padding:14px 20px} .who{font-size:13px} .m{margin-bottom:18px}}
.sp{display:inline-block;width:14px;height:14px;border:2px solid #8f7bff;border-right-color:transparent;border-radius:50%;animation:gbs .8s linear infinite;flex:none} @keyframes gbs{to{transform:rotate(360deg)}}
button.gsw.illmore{font-size:12px;padding:0 8px;margin-left:6px;opacity:.9} button.gsw.more{margin-left:auto;padding:0 9px;font-size:15px;line-height:20px;opacity:.75} .alts{font-weight:400;color:#c9c4e6} .alts button.gsw{padding:0 8px}
button.gsw.stop{margin-left:auto;padding:3px 10px;font-size:12.5px;flex:none}
.illstrip{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;margin-top:8px;padding-bottom:4px;-webkit-overflow-scrolling:touch}
.illstrip>*{flex:0 0 82%;scroll-snap-align:center;margin-top:0 !important;min-width:0} .illstrip>img.ill{object-fit:contain;background:#111117;max-height:70vh}
.m.flash .body{outline:2px solid #8f7bff;transition:outline-color .6s} .m.go{margin:2px 0 6px}.m.go .body{display:none}.m.go .who{justify-content:center;font-size:11px;opacity:.5;gap:8px}.m.go .who::before,.m.go .who::after{content:'';flex:1;border-top:1px dashed currentColor;opacity:.5} .m.cue .who{justify-content:center;color:#8f88c4} .m.cue .body{background:none;border:1px dashed #5a5390;text-align:center;font-style:italic;color:#c9c4e6;padding:8px 12px}
.chfold{display:block;width:100%;text-align:left;font:inherit;color:inherit;border:1px solid #34344a;background:#1c1c27;border-radius:12px;padding:9px 12px;margin:0 0 8px;cursor:pointer} .chfold .t{display:flex;gap:6px;align-items:center;font-weight:700;font-size:14px} .chfold .t em{margin-left:auto;font-style:normal;font-size:11.5px;color:#a29cc6;font-weight:400;white-space:nowrap} .chfold p{margin:3px 0 0;font-size:12.5px;color:#a9a3c9;line-height:1.5} .chdiv{display:flex;align-items:center;gap:8px;margin:10px 0 8px;font-size:12.5px;color:#a9a3c9;cursor:default} .chdiv:before,.chdiv:after{content:'';flex:1;height:1px;background:#34344a} .chdiv b{color:#e8e8f0;font-size:13.5px} .chdiv button{border:0;background:none;color:#8d8aa5;font:inherit;font-size:11.5px;cursor:pointer;padding:0} .fcard{margin:8px 0 12px;padding:10px;border:1px solid #4a4380;background:linear-gradient(135deg,#232040,#1b1b2c);border-radius:14px;display:flex;gap:10px;position:relative} .fcard.term{border-color:#3d6b5a;background:linear-gradient(135deg,#1c3a30,#1b2a26)} .fcard .f{width:52px;height:52px;border-radius:12px;background:#3a3566;flex:none;display:flex;align-items:center;justify-content:center;font-size:22px;overflow:hidden} .fcard.term .f{background:#2f5a4a} .fcard .f img{width:100%;height:100%;object-fit:cover} .fcard b{font-size:14px} .fcard small{display:block;color:#a9a3c9;font-size:12px} .fcard p{margin:3px 0 0 !important;font-size:12.5px !important;line-height:1.5 !important;color:#d9d6ea !important} .fcard .tg{display:inline-block;font-size:10.5px;padding:1px 7px;border-radius:99px;background:#4a4380;color:#fff;margin-right:4px} .fcard.term .tg{background:#2f7a5e} .fcard .x{position:absolute;top:4px;right:6px;border:0;background:none;color:#8d8aa5;font-size:15px;cursor:pointer;padding:2px 6px}
.illhint{font-size:11.5px;color:#a29cc6;text-align:center;margin-top:2px}
@media (min-width:900px){.illstrip>*{flex-basis:44%}}
.illwait{line-height:1.5} .illwait.err{border-color:#7a2a2f;color:#ffb3ad} .illrow{display:flex;align-items:center;gap:8px;color:#e8e8f0} .illcap{margin-top:4px;font-size:12px;color:#8d8aa5}
.illsteps{display:flex;gap:4px;margin-top:8px} .illsteps span{flex:1;text-align:center;font-size:11px;padding:3px 0;border-radius:6px;background:#23232d;color:#6f6c86;border:1px solid #34343f}
.illsteps span.on{background:#2b2550;color:#b9adff;border-color:#4a4470} .illsteps span.now{background:#4b3fb0;color:#fff;border-color:#6d5fe0}
.illrv{font-size:12px;line-height:1.5;color:#8d8aa5;text-align:center;margin:-10px 0 14px;padding:0 6px} .illrv.warn{color:#e6c07a} .illrv.ok{color:#8fc9a0} .illrv.spin::before{content:'';display:inline-block;width:9px;height:9px;margin-right:6px;border:2px solid #6c6a88;border-top-color:transparent;border-radius:50%;animation:rvs 1s linear infinite;vertical-align:-1px} @keyframes rvs{to{transform:rotate(360deg)}}
.illbtns{display:flex;gap:6px;margin-top:8px} .illbtns button.gsw{padding:4px 10px;font-size:12.5px}
[data-gb="뉴스"],[data-gb="속보"],[data-gb="게시판"]{cursor:pointer;position:relative}
[data-gb="뉴스"]::after,[data-gb="속보"]::after{content:'기사 전문 보기 ›';display:block;margin-top:4px;font-size:.76em;color:#7fb4ff;text-align:right}
[data-gb="게시판"]::after{content:'게시글 보기 ›';display:block;margin-top:4px;font-size:.76em;color:#7fb4ff;text-align:right}
.body{color:var(--mt,#e8e8f0);transition:color 1.2s}
.ln.whisper{font-size:.86em;opacity:.7;letter-spacing:.03em}
@keyframes gbShake{0%,100%{transform:translateX(0)}15%{transform:translateX(-4px) rotate(-.4deg)}30%{transform:translateX(4px)}45%{transform:translateX(-3px)}60%{transform:translateX(3px)}80%{transform:translateX(-1px)}}
.ln.shock{animation:gbShake .5s ease-in-out 1}
@media (prefers-reduced-motion:reduce){.ln.shock{animation:none}}
.body .illw{display:block;margin:2px -14px 16px;overflow:hidden;line-height:0;background:#111117}
.body .illw img.ill{width:100%;max-width:none;max-height:none;margin:0;border-radius:0;transform-origin:var(--ko,50% 50%)}
@media (min-width:900px){.body .illw{width:min(100%,560px);margin:4px auto 18px;border-radius:14px}}
@keyframes illKb{from{transform:scale(1) translate(0,0)}to{transform:scale(var(--ks,1.08)) translate(var(--kx,-1.2%),var(--ky,-.8%))}}
:host(.fx-kb) .illw.vis img.ill{animation:illKb 28s ease-in-out var(--kd,0s) infinite alternate;will-change:transform}
@keyframes illRv{from{opacity:.15;filter:blur(14px) brightness(1.25)}60%{opacity:1}to{opacity:1;filter:none}}
.illw.rv{animation:illRv 1.1s ease-out var(--rd,0s) both}.illw.rvb{animation:illRv 1.1s ease-out var(--rd,0s) both,gbShake .5s ease-in-out calc(.7s + var(--rd,0s)) 1}
@media (prefers-reduced-motion:reduce){.illw,.illw img.ill{animation:none !important}}
.spk .av{width:1.25em;height:1.25em;border-radius:50%;object-fit:cover;vertical-align:-.28em;margin:0 .35em 0 -6px;border:1.5px solid #17171d}`;
// ----- 📖 읽기 모양: 글자 크기·줄 간격·폭, 장면 머리글, 채팅 말풍선 (보이는 방식만 바꿔요. 이야기 글은 그대로) -----
const READ_DEFAULT = { size: 1, line: 1, width: 2, gap: 1, head: true, bubble: true, say: true, name: true, fx: true, memo: true, fxMood: true, fxText: true, fxCut: true, fxFold: true, fxRoom: true, fxFirst: true, fxChap: true, fxBattle: true, fxBar: true, spkc: true, fxKb: true, fxReveal: true, fxWx: true, fxProp: true, fxDocs: true, light: false, stSpeed: 1, stLen: 0, stDesc: 1, stEvent: 1, stTalk: 1, stFocus: 1 };
const READ_OPTS = {
  size: ['작게', '보통', '크게', '아주 크게'], line: ['촘촘', '보통', '넉넉'], gap: ['좁게', '보통', '넓게'], width: ['좁게', '중간', '꽉 차게'], stSpeed: ['느리게', '보통', '빠르게'], stLen: ['짧게', '보통', '길게'], stDesc: ['적게', '보통', '많게'], stEvent: ['잔잔하게', '보통', '자주'], stTalk: ['적게', '보통', '많게'], stFocus: ['한 줄기', '보통', '여러 곳'],
};
// 📖 이야기 진행: 전개 속도·분량·묘사·사건·대사를 고르면 다음 답부터 작가에게 알려 줘요 (Aa 읽기 설정 맨 위, 플레이 중에도 바로 바꿔요)
const STORY_RULE = {
  stSpeed: ['전개 느리게: 한 답에 이야기 속 시간은 몇 분~한두 시간만 흐르게 해. 한 순간을 깊게 파고, 큰 사건은 서두르지 말고 조짐부터 쌓아.', '전개 보통: 한 답에 장면 하나둘 분량의 일이 일어나고, 이야기가 분명히 한 걸음 나아가게 해.', '전개 빠르게: 한 답에서 이야기가 크게 나아가게 해. 지루한 이동·대기·준비는 "사흘 뒤" 같은 한 줄로 건너뛰고, 다음 중요한 순간으로 바로 가. 결정·결과가 빨리 나오게 해.'],
  stLen: ['분량 짧게: 한 답 1,500~2,500자, 장면 1~2개. 문장은 대부분 40자 안쪽, 문단은 1~3문장.', '분량 보통: 한 답 2,500~4,000자, 장면 1~3개. 문단은 2~4문장.', '분량 길게: 한 답 4,000~6,000자, 장면 2~3개. 문단은 3~6문장.'],
  stDesc: ['묘사 적게: 장소·분위기는 장면 첫머리 한두 문장으로만. 나머지는 행동과 대사로. 비유는 답 전체에 한두 개.', '묘사 보통: 장면 첫머리 두세 문장으로 그림을 세우고 그다음은 행동·대사 위주. 비유는 장면 하나에 한두 개.', '묘사 많게: 오감 묘사를 촘촘하게 써서 분위기를 쌓아. 그래도 같은 말 되풀이·비유 겹치기는 피해.'],
  stEvent: ['사건 잔잔하게: 일상·관계·감정 위주로. 큰 사건은 드물게, 작은 변화와 여운을 살려.', '사건 보통: 장면마다 새 정보·갈등·위험 중 하나는 생기게.', '사건 자주: 답마다 눈에 띄는 사건·반전·위험이 하나 이상 터지게. 긴장을 늦추지 마.'],
  stFocus: ['장면 한 줄기: 한 답은 한 곳·한 무리의 이야기만 쓴다. 직전 장면에서 이어 가고, 다른 곳으로 넘어가지 않는다. 다른 곳의 일은 뉴스·연락·소문으로 한 줄만 들어와도 된다.', '장면 보통: 첫 장면은 직전 장면이 끝난 자리에서 이어 쓴다(같은 사람들, 같은 곳, 그 직후). 곁가지로 다른 곳 장면은 한 답에 하나까지, 그 앞뒤에 줄기와의 연결을 한 줄 적는다.', '장면 여러 곳: 세계 곳곳을 돌아가며 보여 줘도 좋다. 그래도 한 답 장면은 셋 이하, 처음 나오는 곳·사람은 누구인지 먼저 밝힌다.'],
  stTalk: ['대사 적게: 서술 위주로, 대사는 꼭 필요한 말만.', '대사 보통: 서술과 대사를 고르게.', '대사 많게: 인물끼리 주고받는 대화로 장면을 끌고 가. 서술은 화자·동작을 밝히는 정도로 짧게.'],
};
const paceLore = () => { const r = readOf(); return [{ name: '📖 이야기 진행', always: true, order: 945, content: `[이야기 진행 — 독자가 고른 전개·분량·밀도. 이번 답은 이대로 써]\n${Object.keys(STORY_RULE).map((k) => '- ' + (STORY_RULE[k][r[k] ?? READ_DEFAULT[k]] || STORY_RULE[k][1])).join('\n')}` }]; };
const readOf = () => ({ ...READ_DEFAULT, ...(state.settings.read || {}) });
function readCss(r, dialog) {
  const sc = [0.9, 1, 1.15, 1.3][r.size] ?? 1;
  const lh = [1.6, 1.8, 2.05][r.line] ?? 1.8;
  const gp = [0.45, 0.75, 1.15][r.gap] ?? 0.75;
  const mw = [700, 860, 0][r.width] || 0;
  return `.body{font-size:${(15.5 * sc).toFixed(1)}px;line-height:${lh}} .body p{margin-bottom:${gp}em} .body p:last-child{margin-bottom:0}
@media (min-width:900px){.body{font-size:${(17 * sc).toFixed(1)}px;line-height:${(lh + 0.1).toFixed(2)}}${mw ? ` .m{max-width:${mw}px;margin-left:auto;margin-right:auto}` : ''}}
.body blockquote{margin:12px 0 4px;padding:8px 12px;border-left:3px solid #6d5fe0;background:#1d1d27;border-radius:0 10px 10px 0;font-size:.92em}
.body blockquote p{margin:0 0 .4em} .body blockquote p:last-child{margin:0} .body hr{border:0;border-top:1px dashed #3b3b4c;margin:16px 0}
.scene{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:20px 0 10px;padding-top:12px;border-top:1px dashed #3d3d50;font-size:.78em;line-height:1.4;color:#8d8aa5}
.body>.scene:first-child{margin-top:0;padding-top:0;border-top:0}
.scene .t{font-variant-numeric:tabular-nums;letter-spacing:.02em;color:#a9a3c9;font-weight:700} .scene .pl{padding:1px 9px;border-radius:999px;background:#2b2550;color:#b9adff;border:1px solid #4a4470}
.ln{display:block} .ln.say{margin:.3em 0;padding-left:.65em;border-left:3px solid ${dialog}66}
.memo{margin:12px 0 2px} .memo>summary{cursor:pointer;display:inline-block;padding:2px 12px;border-radius:999px;font-size:.78em;color:#8d8aa5;border:1px solid #3d3d50;background:#1d1d27;list-style:none} .memo>summary::-webkit-details-marker{display:none} .memo[open]>summary{margin-bottom:6px;color:#b9adff}
.spk{display:inline-block;margin-right:.55em;padding:0 8px;border-radius:999px;font-size:.74em;font-weight:700;line-height:1.7;vertical-align:.12em;color:#17171d;background:var(--sc,#b9adff)}
.ln.sfx{margin:.5em 0;text-align:center;font-weight:800;font-size:1.35em;letter-spacing:.12em;color:#fff !important}
.ln.big{margin:.7em 0;padding:6px 12px;text-align:center;font-weight:800;border-top:1px solid #4a4470;border-bottom:1px solid #4a4470;background:#211f33}
.ln.sys{margin:.55em 0;padding:7px 12px;border:1px solid #3f6d8f;border-radius:8px;background:#14232f;color:#a9d6f5 !important;font-size:.92em;font-family:ui-monospace,Menlo,Consolas,monospace}
.chatbox{display:flex;flex-direction:column;align-items:flex-start;gap:4px;margin:.55em 0;padding:8px 10px;border-radius:12px;background:#1a1a23;border:1px solid #2e2e3c}
.cb{max-width:94%;padding:3px 12px;border-radius:4px 14px 14px 14px;background:#2d2d3c;font-size:.92em;line-height:1.55;color:#dcdcf0}
.prop{margin:14px 0;border-radius:12px;border:1px solid #4a4470;background:#1d1d27;overflow:hidden;line-height:1.5}
.prop>summary{display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:pointer;list-style:none;font-size:.9em;color:#d9d4f5}
.prop>summary::-webkit-details-marker{display:none} .prop .pr-ic{font-size:1.25em} .prop .pr-t{font-weight:700;flex:none} .prop .pr-s{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#8d8aa5;font-size:.9em} .prop .pr-go{flex:none;margin-left:auto;font-size:.8em;color:#b9adff;padding:1px 9px;border:1px solid #4a4470;border-radius:999px}
.prop[open] .pr-go{font-size:0}.prop[open] .pr-go::after{content:'접기';font-size:11px}
.prop[open]>.pr-in{animation:prOpen .35s ease-out}
@keyframes prOpen{from{opacity:0;transform:translateY(-6px) scale(.98)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.prop[open]>.pr-in{animation:none}}
:host-context(html[data-fx=off]) .prop[open]>.pr-in{animation:none}
.pr-in{margin:0 10px 10px;padding:14px 16px;border-radius:6px;font-size:.95em;color:#2b241a !important}
.pr-in *{color:inherit !important}
.pr-letter{background:#f1e6cf;font-family:'Nanum Myeongjo','Batang',serif;line-height:1.85;box-shadow:inset 0 0 0 1px #d8c8a3}
.pr-doc{background:#f4f4f2;border:1px solid #c8c8c0;font-family:'Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:.92em;line-height:1.75;word-break:keep-all}
.pr-note{background:#f6eaa6;background-image:repeating-linear-gradient(transparent 0 1.7em,#d9c96e55 1.7em calc(1.7em + 1px));line-height:1.7em;font-family:'Gaegu','Nanum Pen Script','Noto Sans KR','Malgun Gothic',sans-serif;font-size:1.1em;font-weight:500}
.pr-news{background:#e9e6dd;font-family:'Nanum Myeongjo','Batang',serif;border-top:3px double #333}
.pr-hd{font-weight:800;font-size:1.15em;line-height:1.35;margin-bottom:.4em;padding-bottom:.35em;border-bottom:1px solid #8a867a}
.pr-sms{background:#0f1118;padding:10px;color:#eee !important}
.pr-phone{display:flex;flex-direction:column;gap:6px;max-width:340px;margin:0 auto;padding:10px;border-radius:18px;background:#10131c;border:2px solid #2c3142}
.pr-b{align-self:flex-start;max-width:82%;padding:6px 12px;border-radius:4px 16px 16px 16px;background:#2d3142;color:#eef0fa !important;font-size:.95em;overflow-wrap:anywhere;word-break:keep-all}
.pr-b *{color:inherit !important} .pr-b small{display:block;font-size:.78em;color:#aeb3c8 !important;margin-bottom:1px}
.pr-b.me{align-self:flex-end;border-radius:16px 4px 16px 16px;background:#3563d6}.pr-b.me small{color:#dce5ff !important}
.pr-l+.pr-l{margin-top:.35em}${PAPER_CSS}`;
}

// 📜 소품 카드: 편지·문자·기사·수첩 같은 글 소품이 나오면 접힌 카드로 보여 줘요 (AI 호출 없음. 글에서 표식을 찾아요)
const PROP_RULE = `[소품 표식 — 편지·문자·기사·수첩·서류·공문·보고서·쪽지·재난문자가 이야기에 나올 때만]
그 소품의 글을 본문과 별도 문단으로, 문단 맨 앞에 표식을 붙여 써. 표식: [편지] [문자] [기사] [수첩] [서류] [공문] [보고서] [쪽지] [재난문자]. 한 문단 안에서 줄을 바꿔 이어 써도 되고(여러 문단이면 마지막에 [/끝]), 따옴표는 붙이지 마.
예) [편지] 소리에게,\\n거기는 많이 춥지? 밥 거르지 말고.\\n— 서현 씀
예) [문자] 서현: 어디야?\\n나: 지금 가는 중
예) [기사] 균열 인근 폐업 상점 잇따라 | 4일 오전 북구 일대에서…
예) [서류] 제목: 정밀 검사 동의서\\n대상: 민간 협조 인원 1번\\n항목: 채혈 / 영상 촬영\\n비고: 이상 반응 시 현장 판단에 따름\\n서명:
예) [쪽지] 오늘 밤엔 문 열지 마.\\n날 밝으면 설명할게.\\n— 소리
예) [공문] 기관: 합동대응본부\\n문서번호: 합동대응-2026-0142호\\n시행일자: 2026. 12. 14.\\n수신: 수도권 지부장\\n보안: 대외비\\n제목: 통제구역 설정 알림\\n1. 관련: 지침 제12호.\\n구역 | 반경 | 시간\\nA | 300m | 상시\\n결재: 담당 이서진, 팀장 구민서\\n명의: 합동대응본부장
예) [보고서] 제목: 북구 3번 균열 조사\\n등급: 위험 B+\\n작성: 한도윤\\n일시: 12. 13. 22:40\\n■ 요약\\n균열이 80m 번졌다.\\n막대: 마나 농도 | 72\\n- 발자국 7개\\n- 피해자 [가림:김아무개]
예) [재난문자] [합동대응본부] 북구 균열 확대. 18시 이후 외출을 자제하세요.
- [문자]는 줄마다 "보낸 사람: 내용". {{user}}가 보낸 줄은 "나: 내용".
- [공문]은 빈 줄 없이 가능한 칸을 다 채워 써: 기관·문서번호·시행일자·수신·보안(대외비 등 있을 때)·제목·번호 붙은 본문·표 1개·붙임·결재(직함 이름, …)·명의. [보고서]도 제목·등급·작성·일시·■ 요약·막대·표·조치까지. 표는 칸을 | 로 나눈 줄을 연달아 쓰면 돼. 문서번호·수신·관인은 앱이 채워 주지만 결재선은 앱이 못 채워.
- [공문]에는 반드시 "결재:" 줄을 써. 상황에 맞게 2~4칸을 "칸이름 이름"으로 쉼표로 이어 써 (칸이름: 담당·검토·협조·결재·전결). 모든 칸에 이야기 속 인물 이름을 꼭 넣어 (빈 칸·'미정' 금지). 예) 결재: 담당 이서진, 검토 구민서, 결재 윤도현 / 급하거나 높은 사람이 직접 처리하면 "결재: 담당 이서진, 전결 윤도현" (전결 칸에 처리한 사람 이름). 이름은 인물 카드·이야기에 이미 나온 인물에서 골라 — 그 인물의 실제 직책에 맞는 칸에. 기관·부서도 이 세계의 가상 기관만 쓰고 현실의 기관·부처·실명은 쓰지 마.
- 소품 속 결재·서명·수신에 쓰는 계급·직함·이름도 인물 카드에 적힌 그대로 써 (카드에 없는 계급을 지어내지 마).
- 인물이 공문·보고서·통지서를 받아 읽는 장면이면 말로만 풀지 말고 꼭 표식 문단으로 한 번 보여 줘. 메일·DM·알림 창에 뜬 글, 한 줄짜리 문자도 마찬가지야.
- 기관이 보낸 문서(수신·제목·번호 붙은 지시)는 [서류] 말고 [공문]. [서류]는 동의서·서약서·계약서·신청서·명단 같은 양식.
- 소품 안에 번호 줄(1. 2.)이나 - 목록·표가 있거나 빈 줄로 문단을 나눴으면 마지막에 꼭 [/끝]을 붙여.
- 표식은 문단 맨 앞에 그대로 써(**굵게**·# 제목·> 인용으로 감싸지 마).
- 소품이 안 나오는 장면에는 쓰지 마. 소품 글을 본문 문장에 풀어서 또 쓰지 마(중복 금지).`;
const PROP_KINDS = [
  ['letter', '✉️', '편지', /^(편지|서신|쪽지편지|유서|이메일|메일|전자우편)$/], ['sms', '💬', '문자', /^(문자|메시지|메세지|카톡|톡|DM|디엠)$/],
  ['news', '📰', '기사', /^(기사|신문|호외)$/], ['note', '📓', '수첩', /^(수첩|메모|일기|노트|기록)$/], ['doc', '📄', '서류', /^(서류|문서|계약서|진단서|소견서|처방전|영수증|증명서|허가증|신청서|확인서|각서|서약서|위임장|합의서|명세서|청구서)$/],
  ['gm', '📄', '공문', /^(공문|공고|통지서|통보|지침|명령서|공지|안내문|고지|공시)$/], ['rp', '📑', '보고서', /^(보고서|조사서|리포트|보고)$/],
  ['scrap', '🗒️', '쪽지', /^(쪽지)$/], ['alert', '🚨', '재난문자', /^(재난문자|긴급문자|재난|긴급재난문자|속보문자)$/],
];
const propKind = (w) => PROP_KINDS.find((k) => k[3].test(w));
const PROP_OPEN = new RegExp('^\\s*\\[\\s*(' + ['편지', '서신', '유서', '이메일', '메일', '전자우편', '문자', '메시지', '메세지', '카톡', '톡', 'DM', '디엠', '기사', '신문', '호외', '수첩', '메모', '일기', '노트', '기록', '서류', '문서', '계약서', '진단서', '소견서', '처방전', '영수증', '증명서', '허가증', '신청서', '확인서', '각서', '서약서', '위임장', '합의서', '명세서', '청구서', '공문', '공고', '통지서', '통보', '지침', '명령서', '공지', '안내문', '고지', '공시', '보고서', '조사서', '리포트', '보고', '쪽지', '재난문자', '긴급문자', '긴급재난문자', '속보문자', '재난'].join('|') + ')\\s*\\]\\s*');

// 📄 종이 모양 소품 (공문·보고서·쪽지·기사·재난문자): 글자는 AI가 쓴 그대로, 관인·결재란·도장 같은 장식만 붙여요
const PAPER_CSS = `
.pr-paper{margin:0 10px 12px}
.pr-badge{flex:none;font-size:11px;padding:1px 6px;border-radius:4px;background:#7a1f2b;color:#ffd9de;font-weight:700}
.pr-act{display:flex;gap:6px;margin-top:8px}
.pr-btn{flex:1;padding:8px 0;border-radius:8px;border:1px solid #4a4470;background:#23232f;color:#d9d4f5;font-size:13px;cursor:pointer}
.pr-btn:disabled{opacity:.6}
.pp-big{zoom:1.18;padding:4px 0}
.pp{font-size:14px;line-height:1.6;color:#1c1c1c;text-align:left;word-break:keep-all;overflow-wrap:anywhere}
.pp *{color:inherit}
.pp p,.pp li,.chattext .pp p,.chattext .pp li{color:inherit !important}
.pp-p{margin:.3em 0}
.pp-red{background:#111;color:#111 !important;border-radius:2px;padding:0 3px;user-select:none}
.pp-tb{width:100%;border-collapse:collapse;font-size:.88em;margin:.5em 0;font-family:'Noto Sans KR',sans-serif}
.pp-tb th,.pp-tb td{border:1px solid #888;padding:3px 5px;text-align:center}.pp-tb th{background:#ecece4}
.pp-ul{margin:.3em 0;padding-left:1.3em}
.pp-h5{margin:.9em 0 .25em;font-size:.95em;border-left:4px solid #2a3350;padding-left:6px;color:#2a3350 !important}
.pp-bl{font-size:.82em;color:#555 !important;margin-top:.4em}.pp-bar{height:8px;background:#ddd;border-radius:4px;overflow:hidden;margin:3px 0 6px}.pp-bar i{display:block;height:100%;background:linear-gradient(90deg,#e9a23b,#c0392b)}
.pp-gm{position:relative;background:#fbfbf8;border:1px solid #cfcfc6;padding:16px 14px 14px;font-family:'Nanum Myeongjo','Batang',serif;box-shadow:0 6px 18px #0008;overflow:hidden}
.gm-org{text-align:center;font-weight:800;font-size:1.35em;letter-spacing:.08em;border-bottom:2px solid #1c1c1c;padding-bottom:6px}
.gm-org small{display:block;font-size:.55em;font-weight:400;letter-spacing:.02em;color:#555 !important;margin-top:2px}
.gm-stamp{position:absolute;top:58px;right:10px;transform:rotate(-12deg);border:3px solid #b3262e;color:#b3262e !important;font-weight:800;font-size:1.2em;padding:1px 8px;letter-spacing:.15em;border-radius:3px;opacity:.82;font-family:'Noto Sans KR',sans-serif;mix-blend-mode:multiply}
.gm-meta{display:grid;grid-template-columns:5.2em 1fr;font-size:.92em;margin-top:10px;border-top:1px solid #999;border-left:1px solid #999}
.gm-meta>*{padding:3px 7px;border-right:1px solid #999;border-bottom:1px solid #999}.gm-meta b{background:#efefe8;font-weight:800;font-size:.9em}
.gm-ti{margin:12px 0 6px;font-weight:800;font-size:1.15em}
.gm-bd{font-size:1em}.gm-at{text-align:right;font-size:.86em;margin-top:6px}
.gm-sign{text-align:center;margin:16px 0 4px;font-weight:800;font-size:1.3em;letter-spacing:.2em}
.gm-seal{display:inline-block;width:3em;height:3em;border:2.5px solid #b3262e;color:#b3262e !important;font-size:.5em;line-height:1.35;border-radius:6px;margin-left:10px;vertical-align:middle;transform:rotate(6deg);font-weight:800;letter-spacing:0;padding-top:.55em;mix-blend-mode:multiply}
.gm-appr{display:flex;border:1px solid #888;margin-top:10px;font-size:.8em;font-family:'Noto Sans KR',sans-serif}
.gm-appr div{flex:1;min-width:0;text-align:center;border-right:1px solid #888}.gm-appr div:last-child{border:0}
.gm-appr i{display:block;background:#ecece4;border-bottom:1px solid #888;font-style:normal;padding:2px 0;font-weight:700}
.gm-appr span{display:block;height:2.6em;line-height:2.6em;font-family:'Nanum Pen Script',cursive;font-size:1.45em;color:#1b3a8a !important}
.gm-ft{font-size:.76em;color:#666 !important;margin-top:8px;text-align:center;border-top:1px solid #bbb;padding-top:5px}
.pp-dc{position:relative;background:#fcfcf9;border:1px solid #cfcfc6;padding:16px 14px 14px;font-family:'Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',sans-serif;box-shadow:0 6px 18px #0008;overflow:hidden;color:#1c1c1c}
.dc-top{display:flex;justify-content:space-between;gap:8px;font-size:.78em;color:#555 !important;margin-bottom:8px}
.dc-ti{text-align:center;font-weight:800;font-size:1.45em;letter-spacing:.14em;line-height:1.35;padding:8px 0 10px;margin-bottom:10px;border-top:3px double #1c1c1c;border-bottom:3px double #1c1c1c;word-break:keep-all}
.dc-ti-sm{font-size:.95em;letter-spacing:.12em;padding:4px 0 6px;border-top:1px solid #1c1c1c;border-bottom:1px solid #1c1c1c}
.dc-stamp{position:absolute;bottom:16px;right:10px;transform:rotate(-12deg);border:3px solid #b3262e;color:#b3262e !important;font-weight:800;font-size:1.1em;padding:1px 8px;letter-spacing:.15em;border-radius:3px;opacity:.82;mix-blend-mode:multiply}
.dc-kv{display:grid;grid-template-columns:5.2em 1fr;border-top:1px solid #999;border-left:1px solid #999;font-size:.95em;margin:6px 0 10px}
.dc-kv>*{padding:6px 8px;border-right:1px solid #999;border-bottom:1px solid #999;line-height:1.55}.dc-kv b{background:#efefe8;font-weight:800;text-align:center;font-size:.92em}
.dc-bd{font-size:.96em;line-height:1.75}.dc-ok{text-align:center;margin:14px 0 4px;font-size:.92em}
.dc-sg{margin-top:14px;border-top:1px solid #999;padding-top:10px}
.dc-sr{display:flex;align-items:flex-end;gap:8px;margin:12px 0 4px;font-size:.95em}.dc-sr b{flex:none;font-weight:800}
.dc-ln{flex:1;min-width:0;border-bottom:1.5px solid #1c1c1c;height:2.3em;line-height:2.3em;font-family:'Nanum Pen Script',cursive;font-size:1.5em;color:#1b3a8a !important;padding-left:6px}
.dc-in{flex:none;width:2.6em;height:2.6em;border:1.5px dashed #888;border-radius:50%;color:#6b6b6b !important;font-size:.72em;display:flex;align-items:center;justify-content:center}
.dc-in{white-space:nowrap;letter-spacing:0}.dc-in.on{font-size:.68em;border:2.5px solid #b3262e;color:#b3262e !important;border-style:solid;transform:rotate(6deg);font-weight:800;mix-blend-mode:multiply}
.dc-org{text-align:center;font-size:.9em;margin-top:12px;font-weight:700;letter-spacing:.1em}
.pp-rp{background:#f7f7f4;border:1px solid #bdbdb3;font-family:'Noto Sans KR',sans-serif;box-shadow:0 6px 18px #0008;overflow:hidden}
.rp-top{background:#2a3350;color:#e6ebff !important;padding:9px 14px;display:flex;justify-content:space-between;align-items:center;font-size:.86em}
.rp-top *{color:#e6ebff !important}.rp-top b{letter-spacing:.1em}.rp-top .rp-grade{background:#c0392b;color:#fff !important;font-weight:700;padding:1px 8px;border-radius:3px;font-size:.9em}
.rp-bd{padding:12px 14px 14px;font-size:.96em}.rp-bd h4{margin:0 0 6px;font-size:1.15em;line-height:1.35}
.rp-kv{display:grid;grid-template-columns:5em 1fr;gap:2px 8px;font-size:.88em;background:#ebebe5;padding:7px 9px;border-radius:5px;margin-bottom:6px}.rp-kv b{color:#555 !important}
.pp-scrapw{padding:6px 6px 4px}
.pp-scrap{position:relative;padding:18px 18px 22px;background:radial-gradient(ellipse at 20% 15%,#fff7 0,#fff0 40%),linear-gradient(115deg,#e9ddc0 0,#f4ecd4 22%,#dccfae 24%,#f2e8cc 48%,#e2d5b4 51%,#f5edd6 75%,#d8caa8 78%,#efe4c6 100%);color:#2b241a;font-family:'Gaegu','Nanum Pen Script','Noto Sans KR','Malgun Gothic',sans-serif;font-size:1.3em;font-weight:500;line-height:1.5;word-break:keep-all;transform:rotate(-1.4deg);clip-path:polygon(0 2%,6% 0,14% 1.5%,25% 0,38% 1%,52% 0,66% 1.5%,79% 0,92% 1%,100% 2%,99% 25%,100% 48%,98.5% 72%,100% 97%,88% 100%,72% 98.5%,55% 100%,38% 98.5%,20% 100%,7% 98.5%,0 100%,1% 70%,0 45%,1.2% 22%);filter:drop-shadow(0 5px 7px #000a)}
.pp-scrap s{text-decoration-thickness:2px}.sc-sm{display:block;font-size:.7em;color:#7a6d55 !important;margin-top:8px;text-align:right}
.sc-stain{position:absolute;left:14px;bottom:10px;width:44px;height:44px;border-radius:50%;border:3px solid #8a4a2a33;box-shadow:inset 0 0 8px #8a4a2a22}
.pp-nw{background:#ebe7dc;font-family:'Nanum Myeongjo','Batang',serif;border-top:4px double #222;padding:10px 14px 14px;box-shadow:0 6px 18px #0008;color:#1d1a14}
.nw-mast{display:flex;justify-content:space-between;font-size:.76em;color:#555 !important;border-bottom:1px solid #777;padding-bottom:3px;font-family:'Noto Sans KR',sans-serif}
.nw-hd{font-weight:800;font-size:1.6em;line-height:1.22;margin:8px 0 3px;letter-spacing:-.02em}.nw-sub{font-size:.96em;color:#444 !important;font-weight:800;margin-bottom:6px}
.nw-by{font-size:.78em;color:#666 !important;margin-bottom:6px;font-family:'Noto Sans KR',sans-serif}
.nw-ph{min-height:80px;background:repeating-linear-gradient(45deg,#c9c5b8 0 6px,#d6d2c6 6px 12px);display:flex;align-items:flex-end;font-size:.72em;color:#555 !important;padding:3px 6px;margin-bottom:6px;font-family:'Noto Sans KR',sans-serif}
.nw-bd{line-height:1.75}
.pp-al{background:#111;border-radius:16px;padding:12px;border:2px solid #2c3142}
.al-hd{font-size:.8em;color:#aaa !important;margin-bottom:6px}
.al-bx{background:#fff;color:#111;border-radius:10px;padding:10px 12px;border-left:6px solid #d62d2d;font-family:'Noto Sans KR',sans-serif}.al-bx b{color:#d62d2d !important}
@media (prefers-reduced-motion:reduce){.pp-big{zoom:1.1}}`;
// 소품 글이 여러 문단·번호 목록(<ol>/<ul>)으로 이어질 때: 표식 문단 뒤 형제 요소를 [/끝]까지 모아요 (마크다운 목록이 <p>가 아니라서 카드가 첫 문단에서 끊기던 문제)
function propSibs(pEl, stopRe) {
  const nxt = []; let closed = false, q = pEl.nextElementSibling;
  for (let n = 0; q && n < 12; n++, q = q.nextElementSibling) {
    if (!/^(P|OL|UL|TABLE)$/.test(q.tagName) || stopRe.test(q.innerHTML)) break;
    nxt.push(q); if (PROP_END.test(q.textContent)) { closed = true; break; }
  }
  return { nxt, closed };
}
// 닫는 표식: [/끝] 또는 [/공문]·[/보고서] 처럼 종류 이름
const PROP_END = /\[\s*\/\s*(?:끝|[가-힣A-Za-z]{1,6})\s*\]/;
// 문서 줄처럼 보이는지 ("항목: 값"·표 줄·번호·목록·■ 머리·막대·붙임/결재/명의) — [/끝] 없이 문단이 갈라졌을 때 이어 붙일지 판단
const propDocLine = (l) => /^(?:[^\s:：|"“][^:：|"“]{0,13}\s*[:：]\s*\S|\d{1,2}\s*[.)]\s|[-·•*]\s|[■□▶▪※#]|막대\s*[:：])/.test(l) || isRow(l);
const propSig = (l) => /^[—–-]{1,2}\s*\S/.test(l) || /(?:올림|드림|씀|보냄|으로부터)\.?$/.test(l) && l.length <= 24;
// [/끝] 없이 끝난 소품: 마크다운이 번호·목록 줄에서 문단을 끊어 버리면 나머지가 카드 밖으로 새요 → 종류에 맞게 이어지는 형제만 더 모아요
function propLoose(pEl, key, rows, stopRe) {
  const out = []; let q = pEl.nextElementSibling;
  const txt = (e) => (e.tagName === 'P' ? e.innerHTML.split(/<br\s*\/?>/i).map((x) => x.replace(/<[^>]+>/g, '').trim()).filter(Boolean) : []);
  const docish = /^(gm|rp|doc|req|exam|death|miss|notice|cert|map|hud|board|price)$/.test(key);
  if (docish) {
    for (let n = 0; q && n < 12; n++, q = q.nextElementSibling) {
      if (!/^(P|OL|UL|TABLE)$/.test(q.tagName) || stopRe.test(q.innerHTML)) break;
      if (q.tagName === 'P') { const L = txt(q); if (!L.length || !L.every(propDocLine)) break; }
      out.push(q);
    }
  } else if (/^(note|news|letter|scrap)$/.test(key) && q && /^(OL|UL|TABLE)$/.test(q.tagName)) {
    // 수첩·기사·편지에 바로 붙은 번호 목록·표 (마크다운이 문단 밖으로 뺀 것)
    for (let n = 0; q && n < 4 && /^(OL|UL|TABLE)$/.test(q.tagName) && !stopRe.test(q.innerHTML); n++, q = q.nextElementSibling) out.push(q);
  } else if (key === 'letter' || key === 'scrap') {
    // 맺음말(— 이름 / 올림·드림)이 나올 때까지만. 끝내 안 나오면 아무것도 안 붙여요
    if (rows.length && propSig(rows[rows.length - 1].replace(/<[^>]+>/g, '').trim())) return [];
    const got = [];
    for (let n = 0; q && n < 8; n++, q = q.nextElementSibling) {
      if (q.tagName !== 'P' || stopRe.test(q.innerHTML) || /^[“"]/.test(q.textContent.trim())) break;
      got.push(q); const L = txt(q); if (L.length && propSig(L[L.length - 1])) return got;
    }
  } else if (key === 'sms' || key === 'chat') {
    for (let n = 0; q && n < 6; n++, q = q.nextElementSibling) {
      if (q.tagName !== 'P' || stopRe.test(q.innerHTML)) break;
      const L = txt(q); if (!L.length || !L.every((l) => PROP_SMS_LINE.test(l))) break;
      out.push(q);
    }
  }
  return out;
}
const PROP_SMS_LINE = /^[^:："“'‘\s][^:："“'‘]{0,11}?(?:\s*\(\d{1,2}:\d{2}\))?\s*[:：]\s*[^"“\s]/;
// 표식 손질 (dossify·propify 전에 한 번): **[공문]**·### [공문]·> [편지]·문장 중간 [문자] 를 문단 맨 앞 표식으로 바꿔요
function propPrep(body) {
  const wrap = buzzWrapOf(body);
  const ANY = new RegExp('\\[\\s*(?:' + PROP_OPEN.source.match(/\(([^)]*)\)/)[1] + '|' + DH_WORDS.join('|') + ')\\s*\\]');
  const out = (e) => (wrap && wrap.contains(e)) || e.closest('details') || e.closest('pre') || e.closest('code');
  // 제목(#)만 표식인 줄 → 문단
  for (const hd of [...body.querySelectorAll(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6')]) {
    if (out(hd)) continue;
    if (new RegExp('^\\s*' + ANY.source + '\\s*$').test(hd.textContent)) { const np = document.createElement('p'); np.textContent = hd.textContent.trim(); hd.replaceWith(np); }
  }
  // 인용(>) 안에 표식으로 시작하는 소품 → 인용을 벗겨요 ('관찰 메모' 인용은 그대로)
  for (const bq of [...body.querySelectorAll(':scope > blockquote')]) {
    if (out(bq)) continue;
    const f = bq.firstElementChild; if (!f || f.tagName !== 'P' || !new RegExp('^\\s*' + ANY.source).test(f.textContent)) continue;
    bq.replaceWith(...bq.childNodes);
  }
  for (const pEl of [...body.querySelectorAll(':scope > p, :scope > div > p')]) {
    if (out(pEl) || pEl.closest('blockquote')) continue;
    // **[문자]** → [문자]
    { const o = pEl.innerHTML, n = o.replace(/^\s*<(strong|b|em)>\s*(\[[^\]<]{1,12}\])\s*<\/\1>/i, '$2'); if (n !== o) pEl.innerHTML = n; }
    if (!ANY.test(pEl.innerHTML)) continue;
    // 문장 중간·줄 중간의 표식 → 앞부분은 본문 문단으로 떼어 내요 (줄바꿈 뒤, 또는 문장 끝 . ! ? … 뒤에 올 때만)
    const html = pEl.innerHTML;
    const re = new RegExp('(<br\\s*/?>\\s*|[.!?…。][”"’\']?\\s+)(?=' + ANY.source + ')', 'i');
    const m = html.match(re);
    if (m && m.index > 0 && !new RegExp('^\\s*' + ANY.source).test(html)) {
      const before = html.slice(0, m.index + (m[1].startsWith('<') ? 0 : m[1].trimEnd().length)).trim();
      const after = html.slice(m.index + m[0].length);
      if (before.replace(/<[^>]+>/g, '').trim()) { const bp = document.createElement('p'); bp.innerHTML = before; pEl.before(bp); pEl.innerHTML = after; }
    }
  }
}
const propBlockHtml = (q) => {
  const flat = (x) => x.replace(/<\/?p[^>]*>/gi, (m) => (m[1] === '/' ? '<br>' : '')).replace(/(<br\s*\/?>\s*)+$/i, '');
  if (/^(OL|UL)$/.test(q.tagName)) return [...q.children].map((li, i) => (q.tagName === 'OL' ? ((+q.getAttribute('start') || 1) + i) + '. ' : '- ') + flat(li.innerHTML)).join('<br>');
  if (q.tagName === 'TABLE') return [...q.rows].map((r) => [...r.cells].map((c) => c.textContent.trim()).join(' | ')).join('<br>');
  return q.innerHTML;
};
const PAPER_KINDS = new Set(['doc', 'gm', 'rp', 'scrap', 'news', 'alert']);
// 글자만 꺼내되, 마크다운이 이미 바꾼 굵게·그은 글은 **·~~ 로 되살려요 (inl 이 다시 그려요)
const ptxt = (x) => { const d = document.createElement('div'); d.innerHTML = String(x).replace(/<\/?(?:strong|b)\b[^>]*>/gi, '**').replace(/<\/?(?:del|s|strike)\b[^>]*>/gi, '~~'); return d.textContent.replace(/\s+/g, ' ').replace(/\*\*\s*\*\*/g, '').trim(); };
// [가림:글] → 검은 줄로 가린 글, **굵게**, ~~그은 글~~
const inl = (t) => {
  const out = [], re = /\[\s*가림\s*[:：]?\s*([^\]]*)\]|\*\*([^*]+)\*\*|~~([^~]+)~~/g; let i = 0, m;
  while ((m = re.exec(t))) { if (m.index > i) out.push(t.slice(i, m.index)); out.push(m[1] !== undefined ? h('span', { class: 'pp-red' }, m[1] || '██████') : m[2] ? h('b', {}, m[2]) : h('s', {}, m[3])); i = re.lastIndex; }
  if (i < t.length) out.push(t.slice(i));
  return out;
};
const ppTable = (lines) => {
  const cells = lines.map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
  const [hd, ...rest] = cells.filter((r) => !r.every((c) => /^[-:]+$/.test(c)));
  return h('table', { class: 'pp-tb' }, h('tr', {}, hd.map((c) => h('th', {}, inl(c)))), rest.map((r) => h('tr', {}, r.map((c) => h('td', {}, inl(c))))));
};
const isRow = (l) => (l.match(/\|/g) || []).length >= 1 && l.split('|').filter((c) => c.trim()).length >= 2;
// 줄 목록을 문단·표·목록으로 묶어요
const ppBody = (lines, opt = {}) => {
  const out = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const bm = opt.bars && l.match(/^막대\s*[:：]\s*(.+?)\s*[|｜]\s*(\d{1,3})\s*%?$/);
    if (bm) { out.push(h('div', { class: 'pp-bl' }, bm[1]), h('div', { class: 'pp-bar' }, h('i', { style: { width: Math.min(100, +bm[2]) + '%' } }))); i++; continue; }
    if (isRow(l)) { const g = []; while (i < lines.length && isRow(lines[i])) g.push(lines[i++]); out.push(ppTable(g)); continue; }
    if (/^[-·•*]\s+/.test(l)) { const g = []; while (i < lines.length && /^[-·•*]\s+/.test(lines[i])) g.push(lines[i++].replace(/^[-·•*]\s+/, '')); out.push(h('ul', { class: 'pp-ul' }, g.map((x) => h('li', {}, inl(x))))); continue; }
    const hm = opt.heads && l.match(/^(?:[■▶▪#]+\s*)(.+)$/);
    if (hm) { out.push(h('h5', { class: 'pp-h5' }, inl(hm[1]))); i++; continue; }
    out.push(h('p', { class: 'pp-p' }, inl(l))); i++;
  }
  return out;
};
const KV = (keys) => new RegExp('^(' + keys + ')\\s*[:：]\\s*(.*)$');
// 결재선 한 칸: "직함 이름" · "이름 직함" · "전결 이름" · "결재 소장 윤도현" · "결재 윤도현(전결)" 모두 → [칸 제목, 이름]
const APPR_ROLE = /^(담당|검토|협조|결재|전결|대결|승인|확인|기안|심사|작성|팀장|과장|부장|실장|국장|소장|본부장|반장|단장|처장|원장|사무관|주무관|계장|대리)$/;
const apprCell = (x) => {
  x = x.replace(/[()（）\[\]]/g, (c) => (/[(（]/.test(c) ? ' (' : c === ')' || c === '）' ? ') ' : ' ')).trim();
  let jeon = /전결/.test(x) && !/^\s*전결(\s|$)/.test(x); if (jeon) x = x.replace(/\(?\s*전결\s*\)?/g, ' ').trim();
  const t = x.replace(/[()]/g, ' ').trim().split(/\s+/).filter(Boolean); if (!t.length) return null;
  let role, name;
  if (t.length === 1) { role = APPR_ROLE.test(t[0]) ? t[0] : ''; name = role ? '' : t[0]; }
  else if (APPR_ROLE.test(t[0])) { role = t[0]; name = t.slice(1).join(' '); }
  else if (APPR_ROLE.test(t[t.length - 1])) { role = t[t.length - 1]; name = t.slice(0, -1).join(' '); }
  else { role = t[0]; name = t.slice(1).join(' '); }
  if (jeon && role !== '전결') name = name + ' (전결)';
  return [role || '결재', name];
};
function paperGm(rows) {
  const L = rows.map(ptxt).filter(Boolean);
  const meta = [], appr = [], body = []; let org = '', sub = '', title = '', stamp = '', sign = '', attach = '', foot = '';
  const mk = KV('문서번호|시행일자|시행일|일자|수신|참조|발신|경유');
  for (const l of L) {
    let m;
    if ((m = l.match(KV('기관|발신기관')))) org = m[2];
    else if ((m = l.match(KV('부서|소속')))) sub = m[2];
    else if ((m = l.match(mk))) meta.push([m[1], m[2]]);
    else if ((m = l.match(KV('제목')))) title = m[2];
    else if ((m = l.match(KV('보안|도장')))) stamp = m[2];
    else if ((m = l.match(KV('결재|결재선')))) m[2].split(/[,，/·]/).forEach((x) => { const a = apprCell(x); if (a) appr.push(a); });
    else if ((m = l.match(KV('명의|서명')))) sign = m[2];
    else if ((m = l.match(KV('붙임')))) attach = m[2];
    else if ((m = l.match(KV('하단|푸터')))) foot = m[2];
    else body.push(l);
  }
  // 칸이 비어도 종이다운 틀: 문서번호·수신·관인을 앱이 채워요 (결재란은 본문에 결재 줄이 있을 때만) (글자는 지어내지 않고 번호만 이름에서 만든 값)
  const hs = (x) => { let n = 7; for (const c of x) n = (n * 31 + c.charCodeAt(0)) % 9973; return String(n).padStart(4, '0'); };
  if (org && !meta.some(([k]) => /문서번호/.test(k))) meta.unshift(['문서번호', org.replace(/\s/g, '').slice(0, 4) + '-' + hs(org + title) + '호']);
  if (org && !meta.some(([k]) => /수신/.test(k))) meta.push(['수신', '수신자 참조']);
  if (!stamp && /대외비|기밀|비밀|극비/.test(L.join(' '))) stamp = /극비/.test(L.join(' ')) ? '극비' : /기밀|비밀/.test(L.join(' ')) ? '비밀' : '대외비';
  if (org && !sign) sign = org.trim() + (/장$/.test(org.trim()) ? '' : '장');
  const seal = (org || sign).replace(/[\s*~]/g, '').slice(0, 4);
  const el = h('div', { class: 'pp pp-gm' },
    org && h('div', { class: 'gm-org' }, inl(org), sub && h('small', {}, inl(sub))),
    stamp && h('div', { class: 'gm-stamp' }, stamp),
    meta.length > 0 && h('div', { class: 'gm-meta' }, meta.map(([k, v]) => [h('b', {}, k), h('span', {}, inl(v))])),
    title && h('div', { class: 'gm-ti' }, '제목: ', inl(title)),
    h('div', { class: 'gm-bd' }, ppBody(body)),
    attach && h('div', { class: 'gm-at' }, '붙임: ' + attach + (/끝\.?$/.test(attach) ? '' : '  끝.')),
    sign && h('div', { class: 'gm-sign' }, inl(sign), seal && h('span', { class: 'gm-seal' }, seal.slice(0, 2), h('br'), seal.slice(2))),
    appr.length > 0 && h('div', { class: 'gm-appr' }, appr.map(([r, n]) => h('div', {}, h('i', {}, r), h('span', {}, n)))),
    foot && h('div', { class: 'gm-ft' }, foot));
  return { el, title: title || L[0] || '', badge: stamp };
}
function paperDoc(rows) {
  // '성명: ____ 서명: ____' 처럼 빈칸 밑줄이 한 줄에 여럿 → 칸마다 나눠요 (밑줄은 빈칸)
  const L = rows.map(ptxt).filter(Boolean).flatMap((l) => (/_{3,}/.test(l) ? l.split(/\s+(?=[가-힣]{1,6}\s*[:：])/) : [l])).map((l) => l.replace(/_{3,}/g, '').trim()).filter(Boolean);
  const kv = [], body = [], signs = []; let title = '', org = '', no = '', date = '', stamp = '', hadSign = false;
  for (const l of L) {
    let m;
    if ((m = l.match(KV('제목|문서명|서식')))) title = m[2];
    else if ((m = l.match(KV('기관|발급기관|발신|발급처')))) org = m[2];
    else if ((m = l.match(KV('문서번호|번호')))) no = m[2];
    else if ((m = l.match(KV('작성일|발급일|일자|날짜')))) date = m[2];
    else if ((m = l.match(KV('보안|도장')))) stamp = m[2];
    else if ((m = l.match(KV('서명|서명란|날인|동의자|서약자|신청인|본인|갑|을'))) || ((m = l.match(KV('성명|이름'))) && !m[2].trim())) { hadSign = true; signs.push([m[1] === '서명란' || m[1] === '날인' ? '서명' : m[1], m[2].replace(/\s*\((인|서명)\)\s*$/, '').trim()]); }
    else if (!/^\d+[.)]/.test(l) && !isRow(l) && (m = l.match(/^([^:：|\d\s][^:：|]{0,11})\s*[:：]\s*(.*)$/)) && (m[1].match(/\s/g) || []).length <= 2) kv.push([m[1].trim(), m[2]]);
    else body.push(l);
  }
  // 제목: 줄이 없으면: 첫 줄이 짧은 이름(예: '조건')이면 그걸 제목으로, 아니면 큰 제목 대신 작은 '추가 기재' 줄
  if (!title && body.length && body[0] === L[0] && body[0].length <= 24 && !/[.。!?]$/.test(body[0])) title = body.shift();
  const needSign = hadSign || /동의서|계약서|서약서|확약|각서|신청서|승낙|위임장|합의서/.test(title);
  if (needSign && !signs.length) signs.push(['서명', '']);
  if (!stamp && /대외비|기밀|비밀|극비/.test(L.join(' '))) stamp = /극비/.test(L.join(' ')) ? '극비' : /기밀|비밀/.test(L.join(' ')) ? '비밀' : '대외비';
  const el = h('div', { class: 'pp pp-dc' },
    (org || no) && h('div', { class: 'dc-top' }, h('span', {}, org), h('span', {}, no && '문서번호 ' + no)),
    stamp && h('div', { class: 'dc-stamp' }, stamp),
    h('div', { class: 'dc-ti' + (title ? '' : ' dc-ti-sm') }, inl(title || '추가 기재')),
    kv.length > 0 && h('div', { class: 'dc-kv' }, kv.map(([k, v]) => [h('b', {}, k), h('span', {}, inl(v))])),
    body.length > 0 && h('div', { class: 'dc-bd' }, ppBody(body)),
    needSign && h('div', { class: 'dc-ok' }, '위와 같이 확인합니다.'),
    date && h('div', { class: 'dc-ok' }, date),
    signs.length > 0 && h('div', { class: 'dc-sg' }, signs.map(([k, v]) => h('div', { class: 'dc-sr' }, h('b', {}, k + ':'), h('span', { class: 'dc-ln' }, v), h('span', { class: 'dc-in' + (v ? ' on' : '') }, v ? v.trim().split(/\s+/).pop().slice(0, 3) : '(인)')))),
    needSign && org && h('div', { class: 'dc-org' }, org));
  return { el, title: title || L[0] || '', badge: stamp };
}
function paperRp(rows) {
  const L = rows.map(ptxt).filter(Boolean);
  const kv = [], body = []; let title = '', grade = '', label = '';
  for (const l of L) {
    let m;
    if ((m = l.match(KV('제목')))) title = m[2];
    else if ((m = l.match(KV('등급|위험|위험도')))) grade = m[2];
    else if ((m = l.match(KV('문서명|종류')))) label = m[2];
    else if ((m = l.match(KV('작성자|작성|일시|조사일|일자|구역|장소|대상|보고|수신|발신|위치|담당')))) kv.push([m[1], m[2]]);
    else body.push(l);
  }
  if (!kv.some(([k]) => /번호/.test(k))) { let n = 11; for (const c of title + L.length) n = (n * 29 + c.charCodeAt(0)) % 9973; kv.unshift(['문서번호', 'RP-' + String(n).padStart(4, '0')]); }
  const el = h('div', { class: 'pp pp-rp' },
    h('div', { class: 'rp-top' }, h('b', {}, label || '보고서'), grade && h('span', { class: 'rp-grade' }, grade)),
    h('div', { class: 'rp-bd' }, title && h('h4', {}, inl(title)), kv.length > 0 && h('div', { class: 'rp-kv' }, kv.map(([k, v]) => [h('b', {}, k), h('span', {}, inl(v))])), ppBody(body, { heads: true, bars: true })));
  return { el, title: title || L[0] || '', badge: grade };
}
// ✍️ 손글씨 글꼴(Gaegu·나눔손글씨 펜): 앱에 글꼴이 안 들어 있어서, 쪽지·수첩이 나올 때 한 번만 받아 와요 (못 받으면 고딕체로 읽기 좋게 나와요). 글꼴은 화면 안쪽(shadow)이 아니라 문서 머리에 걸어야 해요
let handFontOn = false;
function ensureHandFont() {
  if (handFontOn || typeof document === 'undefined') return; handFontOn = true;
  try { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Gaegu:wght@700&family=Nanum+Pen+Script&display=swap'; document.head.append(l); } catch {}
}
function paperScrap(rows) {
  ensureHandFont();
  const L = rows.map(ptxt).filter(Boolean);
  const sg = L.length > 1 && /^[—–-]{1,2}\s*\S/.test(L[L.length - 1]) ? L.pop() : '';
  const el = h('div', { class: 'pp-scrapw' }, h('div', { class: 'pp pp-scrap' }, h('div', {}, L.map((l, i) => [i ? h('br') : '', inl(l)])), sg && h('span', { class: 'sc-sm' }, sg), h('i', { class: 'sc-stain' })));
  return { el, title: L[0] || '', badge: '' };
}
function paperNews(rows) {
  const L = rows.map(ptxt).filter(Boolean);
  let title = '', sub = '', paper = '', date = '', by = '', photo = ''; const body = [];
  for (const l of L) {
    let m;
    if (!title && l.includes('|') && !l.match(/^(부제|기자|신문|일자|사진)\s*[:：]/)) { const [t, ...r] = l.split('|'); title = t.trim(); if (r.join('|').trim()) body.push(r.join('|').trim()); }
    else if ((m = l.match(KV('제목')))) title = m[2];
    else if ((m = l.match(KV('부제')))) sub = m[2];
    else if ((m = l.match(KV('신문|신문사')))) paper = m[2];
    else if ((m = l.match(KV('일자|날짜')))) date = m[2];
    else if ((m = l.match(KV('기자')))) by = m[2];
    else if ((m = l.match(KV('사진')))) photo = m[2];
    else if (!title && l === L[0] && (L.length > 1 || l.length <= 60)) title = l;
    else body.push(l);
  }
  const el = h('div', { class: 'pp pp-nw' },
    (paper || date) && h('div', { class: 'nw-mast' }, h('span', {}, paper), h('span', {}, date)),
    h('div', { class: 'nw-hd' }, inl(title || '기사')), sub && h('div', { class: 'nw-sub' }, sub), by && h('div', { class: 'nw-by', }, by.replace(/(기자)?$/, ' 기자').replace(/ 기자 기자$/, ' 기자')),
    photo && h('div', { class: 'nw-ph' }, '▲ ' + photo), h('div', { class: 'nw-bd' }, body.map((l) => h('p', { class: 'pp-p' }, inl(l)))));
  return { el, title: title || L[0] || '', badge: '' };
}
function paperAlert(rows) {
  const L = rows.map(ptxt).filter(Boolean); let time = '';
  const body = L.filter((l) => { const m = l.match(KV('시각|시간')); if (m) { time = m[2]; return false; } return true; });
  const el = h('div', { class: 'pp pp-al' }, h('div', { class: 'al-hd' }, '🚨 긴급재난문자' + (time ? ' · ' + time : '')),
    h('div', { class: 'al-bx' }, body.map((l) => { const m = l.match(/^\[([^\]]{1,20})\]\s*(.*)$/); return h('p', { class: 'pp-p' }, m ? [h('b', {}, '[' + m[1] + '] '), inl(m[2])] : inl(l)); })));
  return { el, title: (L[0] || '').replace(/^\[[^\]]*\]\s*/, ''), badge: '' };
}
const PAPER_FN = { doc: paperDoc, gm: paperGm, rp: paperRp, scrap: paperScrap, news: paperNews, alert: paperAlert };
const PROP_HOOK = { keep: null, docs: () => [] }; // 플레이 화면이 넣어 줘요 (보관 📌)
function paperBig(kind, rows, title) {
  const w = h('div', { class: 'pp-big' }, PAPER_FN[kind](rows).el);
  return sheet((kind === 'gm' ? '📄 ' : PROP_KINDS.find((k) => k[0] === kind)[1] + ' ') + String(title || PROP_KINDS.find((k) => k[0] === kind)[2]).replace(/\*\*|~~/g, '').replace(/\[\s*가림[^\]]*\]/g, '██').replace(/^\[[^\]]{1,20}\]\s*/, '').replace(/^(.{34}).+$/, '$1…'), h('style', {}, PAPER_CSS), w);
}
function propCard(kind, rows, user) {
  const [key, ico, label] = kind;
  if (key === 'note') ensureHandFont();
  const paper = PAPER_KINDS.has(key) ? PAPER_FN[key](rows) : null;
  const inner = paper ? h('div', { class: 'pr-paper' }, paper.el, h('div', { class: 'pr-act' },
    h('button', { class: 'pr-btn', onclick: (e) => { e.stopPropagation(); paperBig(key, rows, paper.title); } }, '🔍 크게 보기'),
    h('button', { class: 'pr-btn', onclick: async (e) => { e.stopPropagation(); const b = e.currentTarget; if (!PROP_HOOK.keep) return toast('이 화면에서는 보관할 수 없어요'); const r = await PROP_HOOK.keep({ kind: key, title: paper.title, rows: rows.map(ptxt) }); b.textContent = r === 'dup' ? '📌 이미 보관함' : '📌 보관했어요'; b.disabled = true; } }, '📌 보관'))) : h('div', { class: 'pr-in pr-' + key });
  const mine = (n) => !!n && (n === '나' || n === user);
  if (paper) { /* 위에서 만듦 */ } else if (key === 'sms') {
    const box = h('div', { class: 'pr-phone' });
    for (const x of rows) {
      const m = x.match(/^(?:<[^>]+>)*\s*([^:：<>"“(]{1,12}?)\s*(?:\((\d{1,2}:\d{2})\))?\s*[:：]\s*([\s\S]+)$/);
      const name = m ? m[1].trim() : '', at = m && m[2] ? m[2] : '', txt = m ? m[3] : x;
      const sp = h('div', { class: 'pr-b' + (mine(name) ? ' me' : '') });
      if ((name && !mine(name)) || at) sp.append(h('small', {}, [mine(name) ? '' : name, at].filter(Boolean).join(' · ')));
      const t = h('span', {}); t.innerHTML = txt; sp.append(t); box.append(sp);
    }
    inner.append(box);
  } else {
    let first = true;
    for (const x of rows) {
      const ln = h('div', { class: 'pr-l' });
      ln.innerHTML = x;
      if (key === 'news' && first && x.includes('|')) { const [t, ...rest] = x.split('|'); ln.className = 'pr-hd'; ln.innerHTML = t.trim(); inner.append(ln); const r = h('div', { class: 'pr-l' }); r.innerHTML = rest.join('|').trim(); inner.append(r); first = false; continue; }
      first = false; inner.append(ln);
    }
  }
  const sum = paper ? paper.title.replace(/~~|\*\*/g, '').replace(/\[\s*가림[^\]]*\]/g, '██').slice(0, 26) : rows[0] ? rows[0].replace(/<[^>]+>/g, '').replace(/^(?!\d)[^:：]{1,12}[:：]\s*/, '').trim().slice(0, 26) : '';
  const d = h('details', { class: 'prop prop-' + key }, h('summary', {}, h('span', { class: 'pr-ic' }, ico), h('span', { class: 'pr-t' }, key === 'sms' ? label + ' 도착' : label), paper && paper.badge && h('span', { class: 'pr-badge' }, paper.badge.slice(0, 8)), sum && h('span', { class: 'pr-s' }, sum + '…'), h('span', { class: 'pr-go' }, '펼치기')), inner);
  return d;
}
function propify(body, r, user) {
  const wrap = buzzWrapOf(body);
  const skip = (e) => (wrap && wrap.contains(e)) || e.closest('blockquote') || e.closest('details');
  const ps = [...body.querySelectorAll(':scope > p, :scope > div > p')];
  const splitRows = (html) => html.split(/<br\s*\/?>\s*|\n/i).map((x) => x.trim()).filter(Boolean);
  const stripQ = (x) => x.replace(/^(?:<[^>]+>)*\s*[“"‘']\s*/, (m) => m.replace(/[“"‘']\s*$/, '')).replace(/\s*[”"’']\s*(<\/[^>]+>)*\s*$/, (m) => m.replace(/[”"’']/, ''));
  for (let i = 0; i < ps.length; i++) {
    const pEl = ps[i]; if (!body.contains(pEl) || skip(pEl)) continue; // (답을 화면에 붙이기 전에 불려서 isConnected 로 보면 늘 건너뛰어요 → body 안에 아직 있는지만 봐요)
    const html = pEl.innerHTML.trim();
    const text = pEl.textContent.trim();
    const mk = html.match(PROP_OPEN);
    if (mk) {
      const kind = propKind(mk[1]);
      let rest = html.slice(mk[0].length);
      const stopRe = new RegExp(PROP_OPEN.source + '|' + DH_OPEN.source);
      // 여러 문단: [/끝](또는 [/공문] 같은 닫는 표식)이 있으면 그 문단까지 (최대 12개)
      if (!PROP_END.test(rest)) {
        const { nxt, closed } = propSibs(pEl, stopRe);
        let more = closed ? nxt : kind ? propLoose(pEl, kind[0], splitRows(rest), stopRe) : [];
        if (!more.length && kind && !/^(gm|rp|doc)$/.test(kind[0]) && !splitRows(rest).some((x) => x.replace(/<[^>]+>/g, '').trim()) && nxt.length && nxt[0].tagName === 'P' && !/^[“"'‘—–-]/.test(nxt[0].textContent.trim())) more = [nxt[0]]; // 표식만 한 줄에 쓰고 내용은 다음 문단
        if (more.length) { rest += '<br>' + more.map(propBlockHtml).join('<br>'); more.forEach((q) => q.remove()); }
      }
      rest = rest.replace(/\[\s*\/\s*[가-힣A-Za-z]{1,6}\s*\]/g, '');
      if (!kind) continue;
      // 한 문단 안에 표식이 또 나오면: 같은 종류는 표식만 지우고, 다른 종류는 카드를 따로 만들어요
      const groups = [[kind, []]];
      for (const row of splitRows(rest)) {
        const m2 = row.match(PROP_OPEN); const k2 = m2 && propKind(m2[1]);
        if (k2 && k2 !== groups[groups.length - 1][0]) groups.push([k2, [row.slice(m2[0].length)].filter((x) => x.trim())]);
        else groups[groups.length - 1][1].push(k2 ? row.slice(m2[0].length) : row);
      }
      const cards = groups.filter(([, rs]) => rs.some((x) => x.replace(/<[^>]+>/g, '').trim())).map(([k, rs]) => propCard(k, rs.filter((x) => x.trim()).map(stripQ), user));
      if (cards.length) pEl.replaceWith(...cards); else pEl.remove(); // 내용 없는 표식만 덩그러니 있으면 지워요
      continue;
    }
    // 표식이 없어도 (보수적으로만): ① '제목:'과 수신·기관·문서번호 줄이 있는 문서 문단 → 공문
    const lines = splitRows(html).map((x) => x.replace(/<[^>]+>/g, '').trim()).filter(Boolean);
    if ((lines.length >= 3 || (lines.length === 2 && /^(OL|UL|TABLE)$/.test((pEl.nextElementSibling || {}).tagName || ''))) && lines.some((l) => /^제목\s*[:：]/.test(l)) && lines.some((l) => /^(수신|기관|발신|문서번호|시행일자)\s*[:：]/.test(l)) && lines.filter(propDocLine).length >= lines.length * 0.6) {
      const more = propLoose(pEl, 'gm', [], new RegExp(PROP_OPEN.source + '|' + DH_OPEN.source));
      const rows = splitRows(html + (more.length ? '<br>' + more.map(propBlockHtml).join('<br>') : '')); more.forEach((q) => q.remove());
      pEl.replaceWith(propCard(propKind('공문'), rows, user)); continue;
    }
    // ② 휴대폰·문자 얘기 바로 다음에 "이름: 내용" 줄만 2줄 이상 → 문자
    const prevT = (pEl.previousElementSibling && pEl.previousElementSibling.textContent || '').slice(-90);
    if (lines.length >= 2 && lines.every((l) => PROP_SMS_LINE.test(l)) && /(?:문자|메시지|카톡|톡|알림|답장|DM)[가-힣]{0,2}\s?(?:[가-힣]+\s)?(?:왔|떴|도착|울|들어|와 있)|(?:휴대폰|핸드폰|폰)[가-힣]{0,2}\s?(?:[가-힣]+\s)?(?:울렸|울린|진동|떴|켜|들여다|확인)|진동(?:했|이 울)|화면에\s?(?:[가-힣]+\s)?(?:떴|뜬|떠)/.test(prevT)) {
      const more = propLoose(pEl, 'sms', [], new RegExp(PROP_OPEN.source + '|' + DH_OPEN.source));
      const rows = splitRows(html + (more.length ? '<br>' + more.map(propBlockHtml).join('<br>') : '')); more.forEach((q) => q.remove());
      pEl.replaceWith(propCard(PROP_KINDS[1], rows, user)); continue;
    }
    // ③ 문자·메시지로 시작하는 줄, 또는 맺음말이 뚜렷한 편지 대사 한 문단
    const sm = text.match(/^(?:[가-힣A-Za-z ]{0,10})?(?:문자|메시지|카톡)\s*[:：]\s*[“"]([^”"]{1,140})[”"]$/);
    if (sm && pEl.querySelectorAll('br').length === 0) { pEl.replaceWith(propCard(PROP_KINDS[1], [stripQ(html.replace(/^[^“"]*(?=[“"])/, ''))], user)); continue; }
    if (/^[“"][\s\S]{40,}[”"]$/.test(text) && pEl.querySelectorAll('mark').length <= 1) {
      const sal = /^[“"]\s*(?:[^\s,，.。!?"“”]{1,10}(?:에게|께|님께|앞)\s*[,，]|(?:사랑하는|친애하는|존경하는)\s)/.test(text);
      const sig = /(?:올림|드림|씀|보냄|拜上)\s*[”"]$/.test(text);
      if ((sal && (sig || text.length >= 90)) || (sig && text.length >= 50)) { pEl.replaceWith(propCard(PROP_KINDS[0], splitRows(html.replace(/^(<[^>]+>)*/, '$&')).map(stripQ), user)); }
    }
  }
  dropOrphanEnds(body);
}
// 🗄 문서함·💬 단톡방 (소품 카드와 따로: 의뢰서·심사표·통지서·단톡방 표식을 찾아 카드로 보여 주고, 서랍에 모아요. 클래스는 dh-/gc- 로 시작)
const DH_KINDS = [
  ['req', '📋', '의뢰서', ['의뢰서', '의뢰']], ['exam', '📊', '심사표', ['심사표', '등급심사표', '심사서']],
  ['death', '🕯', '사망 통지서', ['사망통지서', '사망통지', '부고']], ['miss', '⚠️', '실종 통지서', ['실종통지서', '실종통지']],
  ['notice', '📨', '통지서', ['통지서', '통지']],
  ['cert', '🪪', '헌터 인증서', ['인증서', '사원증', '헌터증']], ['map', '📍', '현장 지도', ['현장지도', '지도']], ['hud', '⚔️', '전투 상황판', ['상황판', '전투판', 'HUD']],
  ['board', '📌', '의뢰 게시판', ['게시판', '의뢰게시판', '의뢰목록']], ['price', '💹', '결정 시세표', ['시세표', '시세판', '시세']], ['chat', '💬', '단톡방', ['단톡방', '단톡', '채팅방', '그룹챗']],
];
const DH_WORDS = DH_KINDS.flatMap((k) => k[3]).sort((a, c) => c.length - a.length);
const DH_OPEN = new RegExp('^\\s*\\[\\s*(' + DH_WORDS.join('|') + ')\\s*\\]\\s*');
const dhKind = (w) => DH_KINDS.find((k) => k[3].includes(w));
const DH_RULE = `[화면 소품 표식 — 의뢰서·심사표·통지서·단톡방·인증서·지도·전투 상황판·게시판·시세표가 이야기에 나올 때만]
그 글을 본문과 별도 문단으로, 맨 앞에 표식을 붙여 써: [의뢰서] [심사표] [사망통지서] [실종통지서] [통지서] [단톡방] [인증서] [현장지도] [상황판] [게시판] [시세표]. 줄마다 "항목: 값"으로 쓰고(여러 문단이면 끝에 [/끝]), 따옴표는 붙이지 마.
예) [의뢰서] 등급: E\\n내용: 하수구 정찰\\n보수: 80만\\n기한: D+5
예) [심사표] 대상: 한도윤\\n현재 등급: B\\n심사 결과: A 승급
예) [실종통지서] 성명: 윤채율\\n마지막 확인: 북구 제3게이트 인근\\n담당: 협회 수색2팀
예) [단톡방] 수색2팀 단톡방\\n서현: 어디야?\\n한도윤: 5분 안에 간다\\n나: 알겠어
- 예) [인증서] 이름: 한도윤\n등급: A\n소속: 협회 수색2팀\n능력: 마나 육체 강화\n번호: 24-0391
예) [현장지도] 제3게이트: 게이트 발생\n협회 지부: 집결지\n대피소: 북쪽 체육관
예) [상황판] 한도윤: HP 62 마나 34\n적1: HP 80\n적2: HP 40  (적은 이름에 '적'/몬스터 이름, 숫자는 %)
예) [게시판] E | 하수구 정찰 | 80만\nC | 균열 봉쇄 지원 | 450만
예) [시세표] E급 잔결정 | 12만 | +3.2%\nC급 마나핵 | 340만 | -1.1%
- [단톡방]은 첫 줄에 방 이름, 이어서 "보낸 사람: 내용". {{user}}가 보낸 줄은 "나: 내용".
- 소품이 안 나오는 장면에는 쓰지 마. 같은 글을 본문에 풀어서 또 쓰지 마(중복 금지).`;
const DH_CSS = `
.dh-card{margin:14px 0;border-radius:12px;border:1px solid #4a4470;background:#1d1d27;overflow:hidden;line-height:1.5}
.dh-card>summary{display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:pointer;list-style:none;font-size:.9em;color:#d9d4f5}
.dh-card>summary::-webkit-details-marker{display:none} .dh-card .dh-ic{font-size:1.25em} .dh-card .dh-t{font-weight:700;flex:none} .dh-card .dh-s{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#8d8aa5;font-size:.9em} .dh-card .dh-go{flex:none;margin-left:auto;font-size:.8em;color:#b9adff;padding:1px 9px;border:1px solid #4a4470;border-radius:999px}
.dh-card[open] .dh-go{font-size:0}.dh-card[open] .dh-go::after{content:'접기';font-size:11px}
.dh-card[open]>.dh-in{animation:dhOpen .35s ease-out}
@keyframes dhOpen{from{opacity:0;transform:translateY(-6px) scale(.98)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.dh-card[open]>.dh-in{animation:none}}
.dh-in{margin:0 10px 10px;padding:14px 16px;border-radius:6px;font-size:.95em;color:#2b241a !important;background:#f4f4f2;border:1px solid #c8c8c0;font-family:'Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',sans-serif;line-height:1.75;word-break:keep-all;position:relative}
.dh-in *{color:inherit !important}
.dh-in h5{margin:0 0 8px;padding-bottom:6px;text-align:center;font-size:1.05em;letter-spacing:.3em;border-bottom:2px solid #333}
.dh-in .dh-r{margin:.2em 0;font-size:.88em;word-break:keep-all;overflow-wrap:anywhere}.dh-in .dh-r b{font-weight:800}
.dh-in .dh-stamp{display:inline-block;margin-top:10px;border:2px solid #c0392b;padding:0 9px;font-weight:800;transform:rotate(-6deg);border-radius:4px;color:#c0392b !important}
.dh-in.dh-death{background:#ecebea;border-color:#555}.dh-in.dh-death .dh-stamp{border-color:#222;color:#222 !important}
.dh-in.dh-req{background:#f1e6cf;border-color:#d8c8a3}
.dh-in.dh-chat{padding:10px;background:#b2c7da;border-color:#8fa6ba;font-family:inherit}
.gc-t{text-align:center;font-weight:700;font-size:.82em;color:#fff !important;background:#0007;border-radius:99px;padding:2px 0;margin-bottom:8px}
.gc-m{display:flex;gap:6px;margin:6px 0;align-items:flex-start}.gc-av{width:34px;height:34px;border-radius:13px;flex:none;display:grid;place-items:center;font-size:.8em;color:#fff !important;font-weight:700}
.gc-nm{font-size:.72em}.gc-b{background:#fff;border-radius:2px 12px 12px 12px;padding:5px 10px;font-size:.9em;max-width:230px;color:#111 !important}
.gc-m.me{justify-content:flex-end}.gc-m.me .gc-b{background:#fee500;border-radius:12px 2px 12px 12px}

.dh-in.dh-cert{background:linear-gradient(135deg,#1f2a44,#2e1f44);border-color:#6a5aa8;color:#e6e6f2 !important;font-family:inherit;display:flex;gap:12px}
.dh-in.dh-cert *{color:inherit !important}.dh-cert .ci-ph{width:64px;height:84px;background:#554;border-radius:6px;flex:none;display:grid;place-items:center;font-size:1.8em}.dh-cert .ci-k{font-size:.68em;letter-spacing:.15em;color:#b9adff !important}.dh-cert .ci-rk{font-size:1.4em;font-weight:900;color:#ffd76a !important}.dh-cert .ci-n{font-weight:800}.dh-cert .ci-r{font-size:.78em;opacity:.9}
.dh-in.dh-map{padding:0;height:190px;background:#1c2a24 repeating-linear-gradient(45deg,#ffffff08 0 8px,transparent 8px 16px);border-color:#3a5a48;overflow:hidden;font-family:inherit}
.gm-pin{position:absolute;font-size:.7em;transform:translate(-50%,-100%);text-align:center;color:#fff !important}.gm-pin:before{content:'📍';display:block;font-size:1.8em;line-height:1}.gm-pin.g:before{content:'🌀'}.gm-pin span{background:#000a;padding:1px 6px;border-radius:5px;color:#fff !important}.gm-rg{position:absolute;width:90px;height:90px;margin:-45px;border:2px dashed #ff5a7a88;border-radius:50%;background:#ff5a7a18}
.dh-in.dh-hud{background:#101018;border-color:#7a3a4a;color:#e6e6f2 !important;font-family:inherit}.dh-in.dh-hud *{color:inherit !important}
.gh-r{margin:4px 0 8px}.gh-h{display:flex;justify-content:space-between;font-size:.8em}.gh-bar{height:9px;border-radius:5px;background:#2a2a38;overflow:hidden;margin:2px 0}.gh-bar i{display:block;height:100%}
.dh-in.dh-board{background:#3b2f22;border-color:#6b4f33;display:grid;grid-template-columns:1fr 1fr;gap:10px;font-family:inherit}
.gb-n{background:#f1e6cf;color:#2b241a !important;padding:8px;border-radius:2px;font-size:.8em;box-shadow:2px 3px 0 #0005;position:relative}.gb-n b{display:block;font-size:1.15em;padding-right:18px}.gb-n.l{transform:rotate(-1.5deg)}.gb-n.r{transform:rotate(1.5deg)}.gb-g{position:absolute;top:-6px;right:6px;background:#c0392b;border-radius:50%;width:22px;height:22px;display:grid;place-items:center;font-weight:800;font-size:.85em;color:#fff !important}
.dh-in.dh-price{background:#0d1117;border-color:#2a6a4a;padding:0;overflow:hidden;font-family:inherit;color:#e6e6f2 !important}.dh-in.dh-price *{color:inherit !important}
.gp-r{display:grid;grid-template-columns:1.3fr 1fr .8fr;padding:6px 10px;border-top:1px solid #1d2a24;font-size:.85em}.gp-r.hd{background:#13201a;border-top:0;color:#7fd !important}.gp-r .up{color:#ff5a6a !important}.gp-r .dn{color:#5a9aff !important}
.dh-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.dh-tabs button{padding:4px 11px;border-radius:999px;border:1px solid #4a4470;background:transparent;font-size:.85em;color:inherit}.dh-tabs button.on{background:#b9adff;color:#17171d;font-weight:700}
.dh-d{font-size:.78em;color:#8d8aa5;flex:none}`;
const dhEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dhHue = (n) => { let x = 0; for (const c of n) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
// 의뢰서·심사표·통지서도 서류와 같은 종이 양식으로 (옛 회색 상자 모양 대신)
const DH_PAPER = { req: ['의뢰서', ''], exam: ['심사표', ''], death: ['사망 통지서', '사망 확인'], miss: ['실종 통지서', '접수 완료'], notice: ['통지서', '접수 완료'] };
function dhCard(kind, rows, user, date) {
  const [key, ico, label] = kind;
  const plain = (x) => x.replace(/<[^>]+>/g, '').trim();
  let paperDoc2 = null;
  if (DH_PAPER[key]) {
    const [ti, st] = DH_PAPER[key];
    const pr = rows.slice();
    if (!pr.some((x) => /^\s*(?:제목|문서명|서식)\s*[:：]/.test(plain(x)))) pr.unshift('제목: ' + ti);
    if (st && !pr.some((x) => /^\s*(?:보안|도장)\s*[:：]/.test(plain(x)))) pr.push('도장: ' + st);
    paperDoc2 = { rows: pr, paper: paperDoc(pr) };
  }
  const inner = paperDoc2
    ? h('div', { class: 'pr-paper' }, paperDoc2.paper.el, h('div', { class: 'pr-act' },
      h('button', { class: 'pr-btn', onclick: (e) => { e.stopPropagation(); paperBig('doc', paperDoc2.rows, paperDoc2.paper.title); } }, '🔍 크게 보기'),
      h('button', { class: 'pr-btn', onclick: async (e) => { e.stopPropagation(); const b = e.currentTarget; if (!PROP_HOOK.keep) return toast('이 화면에서는 보관할 수 없어요'); const r = await PROP_HOOK.keep({ kind: 'doc', title: paperDoc2.paper.title, rows: paperDoc2.rows.map(ptxt) }); b.textContent = r === 'dup' ? '📌 이미 보관함' : '📌 보관했어요'; b.disabled = true; } }, '📌 보관')))
    : h('div', { class: 'dh-in dh-' + key });
  if (paperDoc2) { /* 종이 양식으로 만듦 */ } else if (key === 'chat') {
    const mine = (n) => !!n && (n === '나' || n === user);
    const parse = (x) => { const m = plain(x).match(/^([^:：]{1,12}?)\s*[:：]\s*([\s\S]+)$/); return m ? [m[1].trim(), m[2]] : null; };
    let title = '단톡방'; const body = rows.slice();
    if (body.length && !parse(body[0])) title = plain(body.shift());
    const names = new Set(); body.forEach((x) => { const p = parse(x); if (p) names.add(mine(p[0]) ? '나' : p[0]); });
    inner.append(h('div', { class: 'gc-t' }, `${title} (${Math.max(names.size, 2)})`));
    for (const x of body) {
      const p = parse(x); const me = p && mine(p[0]);
      const bb = h('div', { class: 'gc-b' }); bb.innerHTML = p ? p[1] : x;
      if (me) inner.append(h('div', { class: 'gc-m me' }, bb));
      else inner.append(h('div', { class: 'gc-m' }, h('div', { class: 'gc-av', style: { background: `hsl(${dhHue(p ? p[0] : '?')},45%,35%)` } }, p ? [...p[0]][0] : '?'), h('div', {}, p && h('div', { class: 'gc-nm' }, p[0]), bb)));
    }
  } else if (key === 'cert') {
    const f = {}; rows.forEach((x) => { const m = plain(x).match(/^([^:：]{1,10}?)\s*[:：]\s*([\s\S]+)$/); if (m) f[m[1].trim()] = m[2]; });
    const nm = f['이름'] || f['성명'] || '';
    const side = h('div', {}, h('div', { class: 'ci-k' }, 'HUNTER LICENSE'), f['등급'] && h('div', { class: 'ci-rk' }, f['등급'].replace(/급?$/, '') + '급'), h('div', { class: 'ci-n' }, nm));
    for (const [k, v] of Object.entries(f)) if (!['이름', '성명', '등급'].includes(k)) side.append(h('div', { class: 'ci-r' }, `${k}: ${plain(v)}`));
    inner.append(h('div', { class: 'ci-ph' }, nm ? [...nm][0] : '🧑'), side);
  } else if (key === 'map') {
    const pts = rows.map((x) => { const m = plain(x).match(/^([^:：]{1,14}?)\s*[:：]\s*([\s\S]*)$/); return m ? [m[1].trim(), m[2]] : [plain(x), '']; });
    pts.forEach(([n, d], i) => {
      const hh = dhHue(n + i); const left = 14 + (hh * 7) % 72, top = 30 + (hh * 13) % 55;
      const gate = /게이트|균열|발생/.test(n + d);
      if (gate) inner.append(h('div', { class: 'gm-rg', style: { left: left + '%', top: (top - 12) + '%' } }));
      inner.append(h('div', { class: 'gm-pin' + (gate ? ' g' : ''), style: { left: left + '%', top: top + '%' } }, h('span', {}, n + (d && !gate ? ` · ${plain(d).slice(0, 8)}` : ''))));
    });
  } else if (key === 'hud') {
    for (const x of rows) {
      const t = plain(x); const m = t.match(/^([^:：]{1,12}?)\s*[:：]\s*([\s\S]*)$/); const nm = m ? m[1] : t, rest = m ? m[2] : '';
      const foe = /^적|몬스터|괴물/.test(nm);
      const r = h('div', { class: 'gh-r' }, h('div', { class: 'gh-h' }, h('b', {}, (foe ? '👾 ' : '') + nm)));
      const vals = [...rest.matchAll(/(HP|체력|마나|MP|기력)\s*[:=]?\s*(\d{1,3})/gi)];
      for (const v of vals) { const mp = /마나|MP|기력/i.test(v[1]); const n = Math.min(100, +v[2]); r.firstChild.append(h('span', {}, `${mp ? '마나' : 'HP'} ${n}%`)); r.append(h('div', { class: 'gh-bar' }, h('i', { style: { width: n + '%', background: mp ? '#59f' : (foe ? '#e5a' : '#e55') } }))); }
      const extra = rest.replace(/(HP|체력|마나|MP|기력)\s*[:=]?\s*\d{1,3}%?/gi, '').trim(); if (extra) r.append(h('div', { class: 'gh-h' }, h('span', {}, extra)));
      inner.append(r);
    }
  } else if (key === 'board') {
    rows.forEach((x, i) => { const c = plain(x).split('|').map((y) => y.trim()); const n = h('div', { class: 'gb-n ' + (i % 2 ? 'r' : 'l') }, c.length > 1 && h('span', { class: 'gb-g' }, c[0].replace(/급$/, '')), h('b', {}, c.length > 1 ? c[1] : c[0]), c.slice(2).join(' · ')); inner.append(n); });
  } else if (key === 'price') {
    inner.append(h('div', { class: 'gp-r hd' }, h('span', {}, '결정'), h('span', {}, '시세'), h('span', {}, '등락')));
    for (const x of rows) { const c = plain(x).split('|').map((y) => y.trim()); const ch = c[2] || ''; const zero = /^[+\-±]?0(?:\.0+)?\s*%?$/.test(ch); const cls = zero ? '' : /^[+▲↑]|^\d/.test(ch) && !/^[-▼↓]/.test(ch) ? 'up' : /^[-▼↓]/.test(ch) ? 'dn' : ''; inner.append(h('div', { class: 'gp-r' }, h('span', {}, c[0]), h('span', {}, c[1] || ''), h('span', { class: cls }, ch ? (zero ? '－ 0%' : /[▲▼]/.test(ch) ? ch : (cls === 'dn' ? '▼' + ch.replace(/^[-▼↓]/, '') : '▲' + ch.replace(/^[+▲↑]/, ''))) : ''))); }
  } else {
    inner.append(h('h5', {}, label));
    for (const x of rows) {
      const m = plain(x).match(/^([^:：]{1,10}?)\s*[:：]\s*([\s\S]+)$/);
      const r = h('div', { class: 'dh-r' });
      if (m) { r.append(h('b', {}, m[1] + ': ')); const s = h('span', {}); s.innerHTML = x.replace(/^(<[^>]+>)*[^:：<]{1,10}[:：]\s*/, ''); r.append(s); } else r.innerHTML = x;
      inner.append(r);
    }
    if (key === 'death') inner.append(h('span', { class: 'dh-stamp' }, '사망 확인'));
    else if (key === 'miss' || key === 'notice') inner.append(h('span', { class: 'dh-stamp' }, '접수 완료'));
  }
  const first = plain(rows.find((x) => plain(x)) || '').replace(/^[^:：]{1,10}[:：]\s*/, '').slice(0, 24);
  return h('details', { class: 'dh-card dh-card-' + key }, h('summary', {}, h('span', { class: 'dh-ic' }, ico), h('span', { class: 'dh-t' }, key === 'chat' ? label : label), first && h('span', { class: 'dh-s' }, first + '…'), date && h('span', { class: 'dh-d' }, date), h('span', { class: 'dh-go' }, '펼치기')), inner);
}
// 답 글(DOM) 안의 표식 문단을 카드로 바꿔요
// 카드로 안 이어진 채 혼자 남은 닫는 표식([/끝] 등) 문단은 글자가 보이지 않게 지워요
function dropOrphanEnds(body) {
  for (const q of [...body.querySelectorAll(':scope > p, :scope > div > p')]) if (/^\[\s*\/\s*[가-힣A-Za-z]{1,6}\s*\]$/.test(q.textContent.trim()) && !q.closest('blockquote') && !q.closest('details')) q.remove();
}
function dossify(body, user) {
  const wrap = buzzWrapOf(body);
  const ps = [...body.querySelectorAll(':scope > p, :scope > div > p')];
  for (let i = 0; i < ps.length; i++) {
    const pEl = ps[i];
    if (!body.contains(pEl) || (wrap && wrap.contains(pEl)) || pEl.closest('blockquote') || pEl.closest('details')) continue;
    const html = pEl.innerHTML.trim(); const mk = html.match(DH_OPEN); if (!mk) continue;
    let rest = html.slice(mk[0].length);
    const kind = dhKind(mk[1]);
    if (!PROP_END.test(rest)) {
      const stopRe = new RegExp(PROP_OPEN.source + '|' + DH_OPEN.source);
      const { nxt, closed } = propSibs(pEl, stopRe);
      let more = closed ? nxt : kind ? propLoose(pEl, kind[0], [], stopRe) : [];
      if (more.length) { rest += '<br>' + more.map(propBlockHtml).join('<br>'); more.forEach((q) => q.remove()); }
    }
    rest = rest.replace(/\[\s*\/\s*[가-힣A-Za-z]{1,6}\s*\]/g, '');
    const rows = rest.split(/<br\s*\/?>\s*|\n/i).map((x) => x.replace(DH_OPEN, '').trim()).filter((x) => x.replace(/<[^>]+>/g, '').trim());
    if (!kind) continue;
    if (!rows.length) { pEl.remove(); continue; }
    pEl.replaceWith(dhCard(kind, rows, user));
  }
  dropOrphanEnds(body);
}
// 이야기 전체(원문)에서 문서를 모아요 → 문서함
function dhScan(msgs) {
  const out = [];
  msgs.forEach((m, idx) => {
    if (!m || m.role === 'user') return;
    const text = String(m.data || '').replace(BUZZ_RE, ' ');
    const paras = text.split(/\n{2,}/); let date = '';
    for (let i = 0; i < paras.length; i++) {
      const dm = paras[i].match(/\[시기\s*[:：]\s*([^\]]{1,30})\]/); if (dm) date = dm[1].trim();
      const mk = paras[i].match(DH_OPEN); if (!mk) continue;
      let rest = paras[i].slice(mk[0].length);
      if (!/\[\s*\/\s*끝\s*\]/.test(rest)) {
        const nxt = []; let closed = false;
        for (let j = i + 1; j < paras.length && j <= i + 8; j++) { if (DH_OPEN.test(paras[j]) || PROP_OPEN.test(paras[j])) break; nxt.push(paras[j]); if (/\[\s*\/\s*끝\s*\]/.test(paras[j])) { closed = true; break; } }
        if (closed) { rest += '\n' + nxt.join('\n'); i += nxt.length; }
        else { // [/끝] 없이 문서 줄(항목: 값·표·번호)만 이어지는 문단은 같은 문서로
          const more = []; for (let j = i + 1; j < paras.length && j <= i + 8; j++) { const L = paras[j].split('\n').map((x) => x.trim()).filter(Boolean); if (!L.length || DH_OPEN.test(paras[j]) || PROP_OPEN.test(paras[j]) || !L.every(propDocLine)) break; more.push(paras[j]); }
          if (more.length) { rest += '\n' + more.join('\n'); i += more.length; }
        }
      }
      const rows = rest.replace(/\[\s*\/\s*끝\s*\]/g, '').split(/\n/).map((x) => x.trim()).filter(Boolean).map(dhEsc);
      const kind = dhKind(mk[1]); if (kind && rows.length) out.push({ kind, rows, date, idx });
    }
  });
  return out;
}
function dhSheet(msgs, user) {
  const list = dhScan(msgs).reverse();
  const GROUPS = [['전체', null], ['의뢰서', ['req']], ['심사표', ['exam']], ['통지서', ['death', 'miss', 'notice']], ['단톡방', ['chat']], ['기타', ['cert', 'map', 'hud', 'board', 'price']]];
  let cur = 0;
  const box = h('div', {}); const tabs = h('div', { class: 'dh-tabs' });
  const draw = () => {
    tabs.replaceChildren(...GROUPS.map((g, i) => { const n = list.filter((x) => !g[1] || g[1].includes(x.kind[0])).length; return h('button', { class: i === cur ? 'on' : '', onclick: () => { cur = i; draw(); } }, `${g[0]} ${n}`); }));
    const sel = list.filter((x) => !GROUPS[cur][1] || GROUPS[cur][1].includes(x.kind[0]));
    box.replaceChildren(...(sel.length ? sel.map((x) => dhCard(x.kind, x.rows, user, x.date)) : [h('p', { class: 'hint' }, list.length ? '이 종류는 아직 없어요.' : '아직 모인 문서가 없어요. 이야기에 의뢰서·심사표·통지서·단톡방이 나오면 여기에 쌓여요.')]));
  };
  draw();
  sheet('🗄 문서함', h('style', {}, DH_CSS + PAPER_CSS), h('p', { class: 'hint' }, '이야기에 나온 공문과 단톡방을 모아 봐요. 눌러서 펼쳐요.'), tabs, box);
}

// 답 글을 읽기 좋게 고쳐 놓아요: ① [시기: …] [장소: …] 줄 → 작은 장면 머리글 ② "— …" 줄 → 채팅 말풍선 ③ 대사 줄 강조
function readify(body, r, b, names = []) {
  if (r.fxDocs !== false || r.prop) { try { propPrep(body); } catch (e) { console.warn('소품 표식 손질 실패', e); } }
  if (r.fxDocs !== false) { try { dossify(body, state.settings.persona || '나'); } catch (e) { console.warn('문서 카드 실패', e); } }
  if (r.prop) { try { propify(body, r, state.settings.persona || '나'); } catch (e) { console.warn('소품 카드 실패', e); } }
  const wrap = buzzWrapOf(body);
  const skip = (e) => (wrap && wrap.contains(e)) || e.closest('blockquote');
  const when = (t) => { try { const c = K.calOf(b); return c && /D\s*\+\s*\d+/i.test(t) ? K.fmtWhen(c, t, { keepD: false }) : t; } catch { return t; } };
  // 📝 '관찰 메모'로 시작하는 인용 줄(작가용 요약)은 접어 둬요
  if (r.memo) {
    for (const q of [...body.querySelectorAll('blockquote')]) {
      if (skip(q) && !(q.parentElement === body)) continue;
      const t = q.textContent.trim();
      if (!/^(📝\s*)?관찰\s*메모/.test(t)) continue;
      const d = h('details', { class: 'memo' }, h('summary', {}, '📝 관찰 메모 보기'));
      q.replaceWith(d); d.append(q);
    }
    for (const pEl of [...body.querySelectorAll('p')]) {
      if (skip(pEl) || pEl.closest('details')) continue;
      if (!/^(📝\s*)?관찰\s*메모\s*[:：]/.test(pEl.textContent.trim())) continue;
      const d = h('details', { class: 'memo' }, h('summary', {}, '📝 관찰 메모 보기'));
      pEl.replaceWith(d); d.append(pEl);
    }
  }
  if (r.head) {
    for (const pEl of [...body.querySelectorAll('p')]) {
      if (skip(pEl)) continue;
      let time = '', place = '', n = 0;
      for (const nd of [...pEl.childNodes]) {
        if (nd.nodeType === 3) {
          let t = nd.textContent;
          const re = /\[\s*(시기|era|장소|place)\s*[:：]\s*([^\]\n]{1,60}?)\s*\]/gi;
          t = t.replace(re, (_, k, v) => { n++; if (/^(시기|era)$/i.test(k)) time = time || v; else place = place || v; return ''; });
          if (t !== nd.textContent) nd.textContent = t;
        } else if (nd.nodeType === 1 && nd.tagName === 'SPAN' && /^\s*(?:⏳|📍)/.test(nd.textContent) && nd.textContent.length < 70) {
          const v = nd.textContent.replace(/^\s*(?:⏳|📍)\s*/, '').trim();
          if (nd.textContent.trim().startsWith('⏳')) time = time || v; else place = place || v; n++;
          nd.remove();
        }
      }
      if (!n) continue;
      const head = h('div', { class: 'scene' }, time && h('span', { class: 't' }, '🕓 ' + when(time)), place && h('span', { class: 'pl' }, '📍 ' + place));
      if (!pEl.textContent.trim() && !pEl.querySelector('img,mark')) pEl.replaceWith(head); else pEl.before(head);
    }
  }
  if (r.bubble || r.say || r.fx) {
    const nm = [...new Set(names.filter((x) => x && x.length >= 2))].sort((x, y) => y.length - x.length);
    // 호칭(사장·대표…)만 따로 떼어 열쇠로 쓰면 "황 사장"이 "오 사장"으로 잘못 붙어요 → 호칭 글자는 열쇠로 쓰지 않아요
    const TITLE = /^(사장|사장님|대표|대표님|선생|선생님|팀장|팀장님|부장|과장|실장|형사|박사|교수|관장|주임|반장|씨|군|양|님)$/;
    const keysOf = (n) => { const ks = [n]; if (/^[가-힣]{3}$/.test(n)) ks.push(n.slice(1)); else if (/\s/.test(n)) ks.push(...n.split(/\s+/).filter((k) => k.length >= 2 && !TITLE.test(k))); return ks; };
    // 이름 찾기: 글 안에서 가장 앞에 나온 사람. 다른 낱말 속에 든 글자거나, "태오에게/태오를"처럼 말을 듣는 쪽이거나, skipNames(대사 안에서 불린 사람)면 말한 사람이 아니에요
    const findName = (t, skipNames) => {
      let best = null;
      for (const n of nm) {
        if (skipNames && skipNames.has(n)) continue;
        for (const k of keysOf(n)) {
          let from = 0, i;
          while ((i = t.indexOf(k, from)) >= 0) {
            from = i + 1;
            const pre = t[i - 1], post = t.slice(i + k.length, i + k.length + 3);
            if (pre && /[가-힣]/.test(pre) && k.length < 3) continue;
            if (/^(에게|한테|께|을|를|의\s|과\s|와\s)/.test(post)) continue;
            if (!best || i < best.i) best = { n, i };
            break;
          }
        }
      }
      return best && best.n;
    };
    // 대사 안에서 "태오야," "태오 씨,"처럼 불린 사람은 그 대사를 말한 사람이 아니에요
    const called = (q) => {
      const set = new Set();
      for (const n of nm) for (const k of keysOf(n)) {
        const i = q.indexOf(k); if (i < 0) continue;
        if (/^\s?(?:아|야|이야|씨|님|군|양|선배|형|누나|오빠|언니)?\s?[,!?…~]/.test(q.slice(i + k.length, i + k.length + 8)) || /^(?:아|야|이야)[\s,!?…]/.test(q.slice(i + k.length, i + k.length + 3)) || /^이\s?[.,!?…~]/.test(q.slice(i + k.length, i + k.length + 3)) || /^\s?(?:씨|님|군|양|선배님?|팀장님?|형사님?)(?![가-힣])/.test(q.slice(i + k.length, i + k.length + 5))) set.add(n);
      }
      return set;
    };
    // 모르는 사람이 주어로 나오면("황 사장은 …말했다") 앞줄에서 억지로 짐작하지 않아요
    const OTHER = /^[\s,.·]*[가-힣]{1,3}\s?(?:사장|대표|팀장|부장|과장|실장|형사|박사|교수|관장|주임|반장|선생)(?:님)?\s?(?:은|는|이|가)\s/;
    const EXTRA = /(?:[A-Z]\d{1,3}\s)?(?:할머니|할아버지|할멈|할망|영감|노인|노파|아저씨|아주머니|아줌마|아가씨|아기|아이|청년|남자|여자|사내|소년|소녀|경찰|순경|형사|사장님?|대표님?|주인|직원|점원|간호사|의사|군인|병사|기사|상인|경비|관리인|통신병|대원|엄마|아빠|어머니|아버지|부인|남편)/;
    const firstSent = (t) => (t.match(/^[^.!?…。]*[.!?…。]?/) || [''])[0];
    const lastSent = (t) => { const a = t.trim().split(/(?<=[.!?…。])\s+/).filter(Boolean); return a.length ? a[a.length - 1] : t; };
    const extraSet = new Set();
    let spkOf = {};
    // 문장에서 가장 먼저 주어로 나온 사람: 등록 인물이면 그 이름, 엑스트라면 호칭. 엑스트라가 먼저면 등록 인물로 넘기지 않아요
    const pick = (t, skip) => {
      const nmr = findName(t, skip);
      const m = t.match(new RegExp('^[\\s,.·"“”‘’\'\\-—]*(' + EXTRA.source + ')(?:이|가|은|는|도|만)(?=[\\s,])'));
      const ex = m ? m[1].trim() : null;
      if (!ex) return nmr;
      if (nmr && t.indexOf(nmr) < t.indexOf(ex)) return nmr;
      extraSet.add(ex); return ex;
    };
    // 바로 앞 문장이 "…그의 아버지였다."처럼 엑스트라의 정체를 밝히며 끝나면, 이어지는 대사는 그 사람이 한 말이에요
    const IDENT = new RegExp('(?:^|[\\s,·])(' + EXTRA.source.replace('(?:[A-Z]\\d{1,3}\\s)?', '') + ')(?:이었다|였다|이었습니다|였습니다|이다|이었다는|이었다\\.)[\\s.!?…]*$');
    const ident = (t) => { const m = t.match(IDENT); if (!m) return null; const ex = m[1].trim(); extraSet.add(ex); return ex; };
    const hue = (n) => { let x = 0; for (const c of n) x = (x * 137 + c.charCodeAt(0) * 53) % 360; return x; };
    const plain = (x) => x.replace(/<[^>]+>/g, '').trim();
    const SFX = /^[…\-—~ㅡ]*[가-힣A-Za-z]{1,6}[가-힣A-Za-z\-—~… ]{0,6}[!?]+[!?…]*$/;
    const kind = (x) => {
      const t = plain(x);
      if (r.bubble && /^[—–]\s*\S/.test(t)) return 'chat';
      if (r.say && /^<mark risu-mark="quote2"/.test(x)) return 'say';
      if (r.fx) {
        if (/^\[[^\]]{2,}\]$/.test(t) && !/^\[(시기|장소)/.test(t)) return 'sys';
        if (/^<(strong|b)>[\s\S]*<\/\1>$/.test(x) && t.length <= 60) return 'big';
        if (t.length <= 14 && SFX.test(t) && !/[“"‘']/.test(t)) return 'sfx';
      }
      return '';
    };
    for (const pEl of body.querySelectorAll('p')) {
      if (skip(pEl)) continue;
      const parts = pEl.innerHTML.split(/<br\s*\/?>\s*/i).map((x) => x.trim()).filter(Boolean);
      const kinds = parts.map(kind);
      if (!kinds.some(Boolean)) continue;
      spkOf = {};
      if (parts.some((x) => (x.match(/<mark/g) || []).length !== (x.match(/<\/mark>/g) || []).length)) continue;
      const out = [];
      let box = null;
      parts.forEach((x, i) => {
        const k = kinds[i];
        if (k === 'chat') {
          if (!box) { box = h('span', { class: 'chatbox' }); out.push(box); }
          const sp = h('span', { class: 'cb' }); sp.innerHTML = x.replace(/^(\s*(?:<[^>]+>)*)[—–]\s*/, '$1'); box.append(sp);
        } else {
          box = null;
          const sp = h('span', { class: 'ln' + (k ? ' ' + k : '') + (r.fxs && (k === 'sfx' || k === 'big') ? ' shock' : '') }); sp.innerHTML = x;
          if (k === 'say' && ((r.name && nm.length) || r.fxt)) {
            // 대사 뒤에 붙은 글 → 앞 줄 → 다음 줄 순서로 말한 사람을 짐작해요 (없으면 이름표를 안 달아요)
            const after = x.replace(/^[\s\S]*?<\/mark>/, '');
            const quote = plain(x.slice(0, x.length - after.length));
            if (r.fxt) {
              const an = plain(after);
              if (/속삭|귓속말|나직|낮게|작게|웅얼|중얼|숨죽|들릴락 ?말락|가느다랗/.test(an) || /^[\s“"‘']*[(（]/.test(quote)) sp.classList.add('whisper');
              else if (r.fxs && (/외쳤|소리쳤|소리치|고함|절규|포효|비명|악을 썼/.test(an) || /!{2,}|!\?|\?!/.test(quote))) sp.classList.add('shock');
            }
            if (r.name && nm.length) {
              const cl = called(quote), an2 = plain(after);
              // 이름 없는 엑스트라(할머니·사장·순경…)가 주어로 먼저 나오면 그 사람 이름표를 달아요 (등록 인물로 잘못 붙이지 않아요)
              let who = pick(an2, cl);
              if (!who && !OTHER.test(an2)) {
                const pv = i > 0 && kinds[i - 1] !== 'say' && kinds[i - 1] !== 'chat' ? plain(parts[i - 1]) : null;
                const nx = i + 1 < parts.length && !kinds[i + 1] ? plain(parts[i + 1]) : null;
                // 앞 줄은 대사 바로 앞 문장만, 다음 줄은 첫 문장만 봐요 (줄 안 다른 곳의 이름이 섞이지 않게)
                // 대사가 "할아버지, …" "이모님!"처럼 누군가를 부르는 말이면 앞 줄의 인물은 말한 쪽이 아니라 불린 쪽일 수 있어요 → 줄 글로 짐작하지 않아요
                // 물음표로 끝나는 대사 다음 줄의 인물은 대답하는 쪽일 때가 많아서, 앞 줄이 없을 때만 다음 줄을 봐요
                const ADDR = new RegExp('^[\\s“"‘\'(（…]*(?:' + EXTRA.source.replace('(?:[A-Z]\\d{1,3}\\s)?', '') + '|[가-힣]{1,3}(?:님|선배|형|누나|오빠|언니))\\s?[,.!?…~]|(?:' + EXTRA.source.replace('(?:[A-Z]\\d{1,3}\\s)?', '') + '|[가-힣]{1,3}(?:님|선배|형|누나|오빠|언니))\\s?[!?…~.]*[”"’\'）)\\s]*$');
                if (!ADDR.test(quote.trim())) {
                  const asks = /[?？]\s*[”"’']?\s*$/.test(quote.trim());
                  who = (pv ? (pick(lastSent(pv), cl) || ident(lastSent(pv))) : null) || (nx && !pv && !asks ? pick(firstSent(nx), cl) : null);
                }
              }
              // 번갈아 말하는 줄: 바로 앞 두 대사가 서로 다른 사람 X, Y로 이어졌으면 이번엔 X
              if (!who && !OTHER.test(an2) && i >= 2 && kinds[i - 1] === 'say' && kinds[i - 2] === 'say' && spkOf[i - 1] && spkOf[i - 2] && spkOf[i - 1] !== spkOf[i - 2] && !cl.has(spkOf[i - 2])) who = spkOf[i - 2];
              if (who) spkOf[i] = who;
              if (who && extraSet.has(who)) {
                sp.prepend(h('span', { class: 'spk', style: { '--sc': `hsl(${hue(who)} 40% 80%)` } }, who));
                sp.style.borderLeftColor = `hsl(${hue(who)} 40% 70%)`;
              } else if (who) {
                const tag = h('span', { class: 'spk', style: { '--sc': `hsl(${hue(who)} 70% 78%)` } }, who);
                if (r.spkc) {
                  sp.style.borderLeftColor = `hsl(${hue(who)} 70% 68%)`;
                  try { const im = faceRef(b, who) || (who === b.name ? faceRef(b, who, { main: true }) : null); if (im) tag.prepend(sImg(im, { class: 'av' }, 72)); } catch { /* 얼굴 그림이 없으면 이름표만 */ }
                }
                sp.prepend(tag);
              }
            }
          }
          out.push(sp);
        }
      });
      pEl.replaceChildren(...out);
    }
  }
}
// 읽기 모양 고르는 칸들 (플레이 화면의 Aa 버튼과 ⚙ 설정에서 같이 써요)
function readControls(onChange) {
  const box = h('div', {});
  const set = (k, v) => { state.settings.read = { ...readOf(), [k]: v }; saveSettings(); onChange(); draw(); };
  const seg = (k, label) => h('div', { style: { margin: '8px 0' } }, h('div', { class: 'hint', style: { margin: '0 0 4px' } }, label),
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, READ_OPTS[k].map((t, i) => h('button', { class: 'btn small' + (readOf()[k] === i ? ' primary' : ''), onclick: () => set(k, i) }, t))));
  const chk = (k, t) => h('label', { class: 'chk', style: { margin: '6px 0', display: 'flex' } }, h('input', { type: 'checkbox', checked: readOf()[k] !== false, onchange: (e) => { state.settings.read = { ...readOf(), [k]: e.target.checked }; saveSettings(); onChange(); } }), ' ' + t);
  const nameSeg = () => h('div', { style: { margin: '4px 0 10px' } }, h('div', { class: 'hint', style: { margin: '0 0 4px' } }, '🏷 대사 이름표 (말한 사람 아이콘+이름. 글에서 짐작해서 가끔 틀려요)'),
    h('div', { class: 'row', style: { gap: '6px' } }, [['자동', true], ['끄기', false]].map(([t, v]) => h('button', { class: 'btn small' + ((readOf().name !== false) === v ? ' primary' : ''), onclick: () => set('name', v) }, t))));
  const draw = () => box.replaceChildren(nameSeg(), h('h3', { style: { margin: '4px 0 2px' } }, '📖 이야기 진행'), h('p', { class: 'hint', style: { margin: '0 0 4px' } }, '바꾸면 다음 답부터 그렇게 써요.'), seg('stSpeed', '전개'), seg('stLen', '분량'), seg('stDesc', '묘사'), seg('stEvent', '사건'), seg('stTalk', '대사'), seg('stFocus', '장면'), h('h3', { style: { margin: '14px 0 2px' } }, '🔤 글 모양'), seg('size', '글자 크기'), seg('line', '줄 사이'), seg('gap', '문단 사이'), seg('width', '글 폭 (PC)'),
    chk('head', '시기·장소를 장면 머리글로 작게 정리하고 장면 사이에 줄 긋기'), chk('bubble', '채팅·문자·댓글("— …" 줄)을 말풍선으로'), chk('say', '대사 줄 앞에 줄 표시'), chk('memo', '"관찰 메모" 인용 줄은 접어 두기 (누르면 펼쳐요)'), chk('fx', '효과음(쾅!)·**굵은 글**·[시스템 창] 줄 강조'), chk('spkc', '인물마다 대사 줄 색·작은 얼굴 아이콘 (이름표와 같이 보여요)'),
    h('h3', { style: { margin: '14px 0 2px' } }, '✨ 몰입 연출 (과하면 여기서 끄세요)'),
    chk('fxBar', '위쪽에 날짜·시간 줄 (낮·밤에 따라 하늘색이 바뀌어요)'), chk('fxRoom', '넓게 읽기 (위로 올려 읽는 동안 입력창·장 이동 줄을 접고, "이야기 이어가기"만 보낸 말은 얇은 줄로 보여요)'), chk('fxMood', '장면 분위기 색감 (밤·전투·공포일 때 배경·글자 색이 은은하게 바뀜)'), chk('fxText', '글자 연출 (충격 장면은 살짝 흔들림, 속삭임은 작고 흐리게)'), chk('fxCut', '인물 등장·각성 컷인 (그 구절을 읽는 자리에 닿으면 카드가 잠깐 떠요)'), chk('fxFold', '지난 장은 제목+요약 한 줄로 접기 (지금 장만 펼쳐요. 길어져도 가볍고 안 튕겨요)'), chk('fxFirst', '처음 나온 인물·말 카드 (그 답 아래에 작은 카드가 한 번 떠요)'), chk('fxChap', '장이 끝나면 포스터 카드가 잠깐 떠요 (🗓 연표에서 다시 볼 수 있어요)'), chk('fxBattle', '전투 연출 (세게 맞는 줄·능력 이름이 나오는 줄을 읽을 때 번쩍·흔들, 능력 이름·아이콘이 잠깐 떠요)'),
    chk('fxKb', '삽화가 아주 천천히 움직여요 (살짝 확대·이동)'), chk('fxReveal', '새 삽화가 흐릿했다가 또렷하게 나타나요 (전투 장면은 살짝 흔들림)'), chk('fxWx', '날씨 입자 (비·눈·재·안개가 글에 나올 때 배경에 은은하게)'), chk('fxDocs', '의뢰서·심사표·통지서·단톡방·인증서·현장 지도·전투 상황판·게시판·시세표는 카드로 (카톡 화면처럼 펼치고, ☰ 더보기 → 🗄 문서함에 모아요)'), chk('fxProp', '편지·문자·기사·수첩·공문·보고서·쪽지·재난문자 같은 소품은 접힌 카드로 (누르면 종이·폰 화면 모양으로 펼쳐요. 🔍 크게 보기·📌 보관도 있어요)'), chk('light', '🪶 가벼운 모드 (폰이 느리거나 앱이 꺼질 때: 모든 연출을 끄고 메모리를 아껴요. 플레이를 다시 열면 적용돼요)'),
    h('p', { class: 'hint', style: { margin: '2px 0 6px' } }, '폰의 "동작 줄이기" 설정을 켜 두면 움직이는 연출은 저절로 꺼져요.'),
    h('button', { class: 'btn small', onclick: () => { state.settings.read = { ...READ_DEFAULT }; saveSettings(); onChange(); draw(); } }, '기본으로'),
    h('p', { class: 'hint' }, '보이는 모양만 바뀌어요. 이야기 글과 기억은 그대로예요.'));
  draw();
  return box;
}
// 프롬프트: 가져온 리스 프리셋이 있고 켜 두었으면 그것, 아니면 기본 시뮬 프롬프트(직접 고친 글이 있으면 그것)
async function applyPlayPrompt(E) {
  const s = state.settings;
  const pr = s.playPromptMode === 'preset' ? await db.getKv('playPreset') : null;
  if (pr && pr.bytes) {
    try { const r = await E.usePreset(new Uint8Array(pr.bytes), pr.name); return `📜 프리셋: ${r.name}`; }
    catch (e) { toast('프리셋을 못 썼어요. 기본 프롬프트로 할게요: ' + (e.message || e), 7000); }
  }
  E.setMainPrompt(s.playPrompt || ai.PLAY_SIM_PROMPT);
  return s.playPrompt ? '📜 내 프롬프트' : '📜 기본 시뮬 프롬프트';
}
// ---------- 📖 이야기 봇: 원본 봇은 순정으로 두고, 이야기마다 원본을 복사한 봇 하나를 만들어요 ----------
// bot.story = { of: 원본 봇 id, title, created, playId, base: {로어 id: 지문}, baseUpdated, root?, from? }
// 그림은 복사하지 않고 원본 그림을 가리켜요(images[].sharedFrom). 저장·클라우드에선 파일을 빼고, 읽을 때 db.js 가 끼워 줘요.
const sigStr = (str) => { let h1 = 0x811c9dc5; for (let i = 0; i < str.length; i++) h1 = Math.imul(h1 ^ str.charCodeAt(i), 16777619); return (h1 >>> 0).toString(36) + '.' + str.length.toString(36); };
const AUTO_TAIL = /\n*\[(관계|티어|소지|소속|장소)·자동\][\s\S]*$/;
const loreBody = (l) => String((l && l.content) || '').replace(AUTO_TAIL, '').trim();
const loreSig = (l) => sigStr(JSON.stringify([l.name, l.keys, loreBody(l), l.enabled, l.constant, l.order])); // [관계·자동] 같은 자동 칸은 빼고 지문을 내요
const loreSigFull = (l) => sigStr(JSON.stringify([l.name, l.keys, l.content, l.enabled, l.constant, l.order])); // 1단계 때 만든 예전 지문과도 맞춰 봐요
// 원본에서 (이야기 시작 뒤) 이미 있던 카드를 고친 것 → 이야기 봇으로 가져올 후보. 이야기 봇에서도 고쳤으면 conflict
function introEdits(sb, ob, seen) {
  const base = (sb.story && sb.story.base) || {}; const out = [];
  for (const o of ob.lore) {
    if (groupIdOf(o) || !String(o.name || '').trim() || !Object.prototype.hasOwnProperty.call(base, o.id)) continue;
    const sig = loreSig(o);
    if (base[o.id] === sig || base[o.id] === loreSigFull(o)) continue; // 원본은 그대로
    if (seen && seen[o.id] === sig) continue; // 이미 물어봤어요
    const l = sb.lore.find((x) => x.id === o.id); if (!l) continue;
    if (loreBody(l) === loreBody(o)) continue; // 이미 같아요
    out.push({ o, l, conflict: base[o.id] !== loreSig(l) && base[o.id] !== loreSigFull(l) });
  }
  return out;
}
// 이야기 봇에서 직접 만들거나 고친 카드 → 원본에 보낼 후보 (원본이 이야기 시작 뒤 같은 카드를 또 고쳤으면 conflict)
function handRows(sb, ob) {
  const st = sb && sb.story; if (!st || !ob) return [];
  const base = st.base || {}; const out = [];
  for (const l of sb.lore) {
    if (groupIdOf(l) || !String(l.name || '').trim()) continue;
    const had = Object.prototype.hasOwnProperty.call(base, l.id);
    const o = ob.lore.find((x) => x.id === l.id) || ob.lore.find((x) => !groupIdOf(x) && normName(x.name) === normName(l.name));
    let sub;
    if (had && base[l.id] !== loreSig(l) && base[l.id] !== loreSigFull(l)) sub = o ? 'edit' : 'new';
    else if (!had && !o) sub = 'new';
    else continue;
    if (o && loreBody(o) === loreBody(l)) continue; // 원본에 이미 같은 글이 있어요
    const conflict = !!o && sub === 'edit' && base[l.id] !== loreSig(o) && base[l.id] !== loreSigFull(o);
    out.push({ id: `hand:${l.id}:${sigStr(loreBody(l))}`, kind: 'hand', who: l.name, what: sub === 'new' ? '직접 만듦' : '직접 고침', from: '', to: clip(loreBody(l).replace(/\s+/g, ' '), 60), when: '', handId: l.id, handConflict: conflict, handNow: o ? clip(loreBody(o).replace(/\s+/g, ' '), 60) : '' });
  }
  return out.concat(handRowsX(sb, ob));
}
// 이야기 봇에서 직접 고친 관계·도감(물건·스킬)·티어 → 원본에 보낼 후보 (시작 모습 story.baseX 와 비교)
function handRowsX(sb, ob) {
  const bx = sb.story && sb.story.baseX; if (!bx) return [];
  const out = []; const mk = (o) => ({ kind: 'hand', when: '', handConflict: false, handNow: '', ...o });
  for (const r of relsOf(sb)) {
    const k = relKey(r); if (bx.rels[k] === r.label) continue;
    const o = relsOf(ob).find((x) => relKey(x) === k); if (o && o.label === r.label) continue;
    out.push(mk({ id: `hand:rel:${k}:${sigStr(r.label)}`, who: '💞 관계', what: `${r.a} ↔ ${r.b}`, from: bx.rels[k] || '', to: r.label, handSub: 'rel', ra: r.a, rb: r.b, handConflict: !!o && bx.rels[k] !== undefined && o.label !== bx.rels[k], handNow: o ? o.label : '' }));
  }
  const ot = itemsOf(ob).list;
  for (const it of itemsOf(sb).list) {
    const sg = itemSig(it); if (bx.items[it.id] === sg) continue;
    const o = ot.find((x) => x.id === it.id) || ot.find((x) => normName(x.name) === normName(it.name));
    if (o && itemSig(o) === sg) continue;
    out.push(mk({ id: `hand:item:${it.id}:${sg}`, who: '📦 도감', what: `${it.type || '물건'} 「${it.name}」 ${o ? '직접 고침' : '직접 만듦'}`, from: '', to: clip([it.owner, it.effect || it.desc].filter(Boolean).join(' · '), 60) || it.grade || '', handSub: 'item', itemId: it.id, handConflict: !!o && bx.items[it.id] !== undefined && itemSig(o) !== bx.items[it.id], handNow: o ? clip([o.owner, o.effect || o.desc].filter(Boolean).join(' · '), 60) : '' }));
  }
  try {
    if (sb.tiers) for (const c of tierCrits(tiersOf(sb))) for (const [who, v] of Object.entries(c.items || {})) {
      const key = `${tierShort(c)}|${who}`; if (!v || !v.tier || bx.tiers[key] === v.tier) continue;
      const oc = ob.tiers && tierCrits(tiersOf(ob)).find((x) => tierShort(x) === tierShort(c)); const ov = oc && ((oc.items || {})[who] || {}).tier;
      if (!oc || ov === v.tier) continue;
      out.push(mk({ id: `hand:tier:${key}:${v.tier}`, who: '🏆 티어', what: `${who} · ${tierShort(c)}`, from: bx.tiers[key] || '', to: v.tier, handSub: 'tier', crit: tierShort(c), tw: who, handConflict: ov !== undefined && bx.tiers[key] !== undefined && ov !== bx.tiers[key], handNow: ov || '' }));
    }
  } catch (e) { console.warn('티어 비교', e); }
  return out;
}
// 관계·도감·티어의 "시작 모습" (이야기 봇에서 직접 고친 것을 알아내려고 지문만 적어 둬요)
const relKey = (r) => [r.a, r.b].sort().join('↔');
const itemSig = (it) => sigStr(JSON.stringify([it.name, it.type, it.grade, it.owner, it.effect, it.desc, it.origin, it.lvBy || null]));
function xSnapshot(b) {
  const tiers = {};
  try { if (b.tiers) for (const c of tierCrits(tiersOf(b))) for (const [who, v] of Object.entries(c.items || {})) if (v && v.tier) tiers[`${tierShort(c)}|${who}`] = v.tier; } catch {}
  return { rels: Object.fromEntries(relsOf(b).map((r) => [relKey(r), r.label])), items: Object.fromEntries(itemsOf(b).list.map((it) => [it.id, itemSig(it)])), tiers };
}
function makeStoryBot(src, title, extra) {
  const c = structuredClone(src);
  const root = src.story ? src.story.of : src.id;
  c.id = crypto.randomUUID(); c.updated = Date.now();
  c.images = c.images.map((im) => ({ ...im, sharedFrom: im.sharedFrom || src.id })); // 이미 빌려 온 그림은 그 주인을 그대로, 내 그림은 이 봇을 가리켜요
  c.story = { of: root, title, created: Date.now(), playId: null, base: {}, baseUpdated: src.updated || 0, ...(extra || {}) };
  c.story.base = src.story && src.story.base ? { ...src.story.base } : Object.fromEntries(src.lore.map((l) => [l.id, loreSig(l)]));
  c.story.baseX = src.story && src.story.baseX ? structuredClone(src.story.baseX) : xSnapshot(src);
  return c;
}
const storiesOf = async (origId) => (await db.listBots()).filter((x) => x.story && x.story.of === origId).sort((a, c) => (c.updated || 0) - (a.updated || 0));
// 지우는 봇의 그림을 빌려 쓰던 이야기 봇에게 그림 파일을 넘겨요 (그 봇이 지워져도 이야기의 그림이 남게)
async function storyHandOver(id) {
  for (const y of await db.listBots()) {
    if (y.id === id || !(y.images || []).some((im) => im.sharedFrom === id)) continue;
    y.images = y.images.map((im) => { if (im.sharedFrom !== id) return im; const { sharedFrom, ...r } = im; return r; });
    y.updated = Date.now(); await db.putBot(y);
    if (cloud.configured(state.settings)) cloud.push(state.settings, db, y).catch((e) => console.warn('이야기 봇 올리기', e));
  }
}
// 🗑 이야기 지우기: 확인 한 번 → 목록에서 바로 사라지고, 9초 동안 ↶ 되돌리기가 돼요. 시간이 지나면(또는 앱을 닫으면) 그때 진짜 지워요.
// 지워지는 건 이 이야기 봇과 그 이야기(대화·기억)뿐이에요. 원본 봇과 원본의 그림은 건드리지 않고, 이 봇이 가진 그림을 빌려 쓰던 다른 이야기 봇엔 그림 파일을 넘겨 줘요(storyHandOver).
const pendingDel = new Set();
async function purgeStoryBot(id) {
  const b = await db.getBot(id).catch(() => null);
  if (!b) return;
  await storyHandOver(id);
  await db.deleteBot(id); await db.setKv(verKey(id), []);
  for (const x of await playList(id)) await playRemove({ id: x.id, botId: id });
  if (state.settings && state.settings.cloud) await cloudDelLater('bot', id);
}
function deleteStoryBot(b) {
  if (!b || !b.story) return;
  if (!confirm(`"📖 ${b.story.title}"을 지울까요?\n\n이 이야기의 대화·기억·그림이 지워져요.\n원본 봇("${b.name || '이름 없음'}")과 원본 그림은 그대로예요.\n지운 뒤 9초 동안은 ↶ 되돌리기가 돼요.`)) return;
  const id = b.id; pendingDel.add(id);
  clearTimeout(saveTimer);
  if (state.bot && state.bot.id === id) state.bot = null;
  document.querySelectorAll('.playpage').forEach((x) => { if (x.__close) x.__close(); else x.remove(); });
  let done = false, timer;
  const onHide = () => { if (document.hidden) commit(); };
  const commit = async () => {
    if (done) return; done = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onHide);
    try { await purgeStoryBot(id); } catch (e) { console.warn('이야기 지우기', e); toast('이야기를 지우다 멈췄어요: ' + (e.message || e), 6000); }
    pendingDel.delete(id);
  };
  document.addEventListener('visibilitychange', onHide);
  timer = setTimeout(commit, 9000);
  home();
  toast(`🗑 "${b.story.title}"을 지웠어요`, 9000, ['↶ 되돌리기', () => {
    if (done) return; done = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onHide);
    pendingDel.delete(id); toast('되돌렸어요'); home();
  }]);
}
// 홈 목록의 이야기 줄 ⋯ 메뉴
function storyRowMenu(b) {
  const close = sheet('📖 ' + b.story.title, h('div', { class: 'menu' },
    h('button', { onclick: () => { close(); openBot(b.id); } }, h('b', {}, '📖 열기')),
    h('button', { onclick: async () => { const t = prompt('이야기 이름', b.story.title); if (t && t.trim()) { const x = await db.getBot(b.id); x.story.title = t.trim(); x.updated = Date.now(); await db.putBot(x); cloudPushSoon(x.id); close(); home(); } } }, h('b', {}, '✏️ 이름 바꾸기')),
    h('button', { class: 'danger', onclick: () => { close(); deleteStoryBot(b); } }, h('b', {}, '🗑 이야기 지우기'), h('small', {}, '대화·기억·그림이 지워져요. 원본 봇은 그대로예요 (9초 안엔 되돌리기)'))));
}
// 숨겨 둔 채팅 화면이 있으면 그대로 다시 보여 주고, 없으면 이야기를 열어요
function showPlay() { const pg = document.querySelector('.playpage'); if (pg && pg.__show) pg.__show(); else playStory(); }
// 📖 예전 방식 이야기를 이야기 봇으로 옮겨요: 원본 복사본(이야기 봇)을 만들고 이야기(대화·기억·삽화)는 그대로 그 봇에 붙여요.
// 옮기기 전에 원본의 🕘 버전과 이야기 사본(이 기기 'playbak:<id>')을 남겨요. 위키의 바뀐 것은 지금처럼 이야기 기억(mem)에서 겹쳐 보여요.
async function playToStory(p, orig) {
  await addVersion(orig, `📖 "${p.title}" 이야기 봇으로 옮기기 전`).catch((e) => console.warn(e));
  await db.setKv('playbak:' + p.id, JSON.parse(JSON.stringify(p)));
  const oldBot = p.botId;
  const sb = makeStoryBot(orig, p.title, { migrated: Date.now() });
  sb.story.playId = p.id;
  p.origId = orig.id; p.loreSeen = Object.keys(sb.story.base); // 지금까지 원본에 있던 카드는 "새로 생긴 것"으로 묻지 않아요
  await db.putBot(sb); cloudPushSoon(sb.id);
  await db.setKv(playsKey(oldBot), (await playList(oldBot)).filter((x) => x.id !== p.id));
  p.botId = sb.id;
  await playSave(p);
  return sb;
}
// 열려 있는 이야기 봇의 이야기(플레이)를 이어서 열어요
async function playStory() {
  const b = state.bot;
  try { await risuEngine(); } catch { toast('플레이는 리스 엔진이 필요해요. 사이트에서 열어 주세요', 6000); return; }
  await saveNow();
  if (cloud.configured(state.settings)) await playCloudMerge(b.id).catch(() => {});
  const x = (await playList(b.id)).filter((y) => !y.deleted).find((y) => y.id === b.story.playId) || (await playList(b.id)).filter((y) => !y.deleted)[0];
  if (!x) return toast('이 이야기 봇의 이야기를 못 찾았어요. ☁️ 클라우드를 한 번 맞춰 보세요', 6000);
  let p; try { p = await playLoad(x); } catch (e) { return toast(e.message || String(e), 6000); }
  if (!p) return toast('이 이야기를 못 찾았어요');
  playScreen(p);
}
// 새 이야기를 바로 시작해요: 지금 열린 원본 봇을 복사한 "이야기 봇"을 만들고 거기서 시작
async function playNew(count) {
  let b = state.bot;
  if (b.story) return playStory(); // 이야기 봇에서는 새로 만들지 않고 이어 해요
  try { await risuEngine(); } catch { toast('플레이는 리스 엔진이 필요해요. 사이트에서 열어 주세요', 6000); return; }
  if (!b.playStyle) { b.playStyle = { ...PLAY_STYLE_DEFAULT }; touch(); await saveNow(); }
  if (count == null) count = (await playList(b.id)).length + (await storiesOf(b.id)).length;
  const sb = makeStoryBot(b, `이야기 ${count + 1}`);
  const greets = [sb.first_mes, ...sb.alternate_greetings];
  const gi = Math.max(0, greets.findIndex(Boolean));
  const p = { id: crypto.randomUUID(), botId: sb.id, origId: b.id, title: sb.story.title, created: Date.now(), snap: { message: [], scriptstate: {}, localLore: [], fmIndex: gi - 1 }, mem: newMem(), opts: { keep: 24, record: true } };
  sb.story.playId = p.id;
  await saveNow();
  await db.putBot(sb);
  cloudPushSoon(sb.id);
  await playSave(p);
  await openBot(sb.id);
  playScreen(p, true);
}
// 첫 화면 ▶ 채팅 시작 = 플레이 홈: 맨 위 큰 "이어하기" 한 번이면 가장 최근 이야기로, 아래에 새로 시작·최근 이야기
const playAgo = (t) => {
  const d = Date.now() - t;
  if (!(d >= 0)) return '';
  if (d < 60e3) return '방금';
  if (d < 3600e3) return Math.floor(d / 60e3) + '분 전';
  if (d < 86400e3) return Math.floor(d / 3600e3) + '시간 전';
  if (d < 172800e3) return '어제';
  if (d < 7 * 86400e3) return Math.floor(d / 86400e3) + '일 전';
  return new Date(t).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
};
// 마지막 장면: 마지막 이야기 답의 끝부분 (카드·태그 제거)
function playSnippet(p, n = 64) {
  const ms = (p && p.snap && p.snap.message) || [];
  for (let i = ms.length - 1; i >= 0; i--) {
    if (ms[i].role === 'user') continue;
    const t = String(ms[i].data || '').replace(BUZZ_RE, ' ').replace(/<[^>]+>/g, ' ').replace(/\[시기:[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (t) return t.length > n ? '…' + t.slice(-n) : t;
  }
  return '';
}
async function chatStartSheet(bots) {
  if (!bots.length) return toast('먼저 봇을 만들거나 파일을 가져와 주세요');
  const lists = await Promise.all(bots.map((b) => playList(b.id).then((l) => (Array.isArray(l) ? l.filter((x) => !x.deleted) : [])).catch(() => [])));
  const all = [];
  bots.forEach((b, i) => lists[i].forEach((x) => all.push({ b, x })));
  all.sort((p, q) => q.x.updated - p.x.updated);
  const recent = all.slice(0, 6);
  const snips = await Promise.all(recent.map((r) => db.getKv(playKey(r.x.id)).then((p) => playSnippet(p)).catch(() => '')));
  const icon = (b) => { const ic = b.images.find((x) => x.kind === 'icon'); return ic ? h('img', { src: blobUrl(ic), alt: '' }) : h('div', { class: 'ph' }, ch1(b.name)); };
  let close;
  const resume = async (r) => {
    close(); await openBot(r.b.id);
    let p; try { p = await playLoad(r.x); } catch (e) { return toast(e.message || String(e), 6000); }
    if (!p) return toast('이 이야기를 못 찾았어요');
    playScreen(p);
  };
  const top = recent[0];
  const parts = [];
  if (top) {
    parts.push(h('button', { class: 'playresume', onclick: () => resume(top) },
      h('div', { class: 'pr-big' }, '▶ 이어하기'),
      h('div', { class: 'pr-sub' }, `${top.b.story ? '📖 ' : ''}${top.b.name || '봇'} · ${top.x.title}`),
      snips[0] ? h('div', { class: 'pr-scene' }, snips[0]) : null,
      h('div', { class: 'pr-meta' }, `메시지 ${top.x.turns}개 · ${playAgo(top.x.updated)}`)));
  } else parts.push(h('p', { class: 'hint' }, '아직 이야기가 없어요. 아래에서 봇을 골라 시작해 보세요.'));
  parts.push(h('h4', { class: 'playh' }, '＋ 새 플레이'));
  const nStory = (b) => bots.filter((x) => x.story && x.story.of === b.id).length;
  parts.push(h('div', { class: 'list' }, bots.map((b, i) => (b.story ? null : h('div', { class: 'botcard', onclick: async () => { close(); await openBot(b.id); await playNew(); } },
    icon(b), h('div', { class: 'grow' }, h('div', { class: 't' }, b.name || '(이름 없음)'), h('div', { class: 's' }, (lists[i].length + nStory(b)) ? `하던 이야기 ${lists[i].length + nStory(b)}개` : '아직 이야기 없음')),
    h('span', { class: 'btn primary small' }, '새로 시작'))))));
  if (recent.length > 1) {
    parts.push(h('h4', { class: 'playh' }, '🕘 최근 이야기'));
    parts.push(h('div', { class: 'list' }, recent.slice(1).map((r, i) => h('div', { class: 'botcard playrow', onclick: () => resume(r) },
      icon(r.b), h('div', { class: 'grow' },
        h('div', { class: 't' }, `${r.b.story ? '📖 ' : ''}${r.b.name || '봇'} · ${r.x.title}`),
        snips[i + 1] ? h('div', { class: 's playsnip' }, snips[i + 1]) : null,
        h('div', { class: 's' }, `메시지 ${r.x.turns}개 · ${playAgo(r.x.updated)}`))))));
  }
  close = sheet('▶ 플레이', ...parts);
}
async function playHome() {
  const b = state.bot;
  let E;
  try { E = await risuEngine(); } catch { toast('플레이는 리스 엔진이 필요해요. 사이트에서 열어 주세요', 6000); return; }
  await saveNow();
  let cloudNote = '';
  if (cloud.configured(state.settings)) {
    try { await Promise.all([playCloudMerge(b.id), playPromptPull(), podPull()]); cloudNote = '☁️ 이야기가 클라우드에 저장돼서 다른 기기에서도 이어 할 수 있어요.'; }
    catch (e) { cloudNote = '☁️ 클라우드에 못 닿았어요. 이 기기에 있는 이야기만 보여요.'; }
  } else cloudNote = '이야기는 이 기기에만 저장돼요. ⚙ 설정에서 ☁️ 클라우드를 연결하면 폰·PC에서 같이 써요.';
  const list = (await playList(b.id)).filter((x) => !x.deleted);
  // 📖 이 봇에서 시작한 이야기 봇들 (가장 최근 플레이 순)
  const stories = [];
  for (const sb of await storiesOf(b.id)) { const pl = (await playList(sb.id).catch(() => [])).filter((x) => !x.deleted)[0]; stories.push({ sb, at: (pl && pl.updated) || sb.updated || 0, turns: pl ? pl.turns : 0 }); }
  stories.sort((x, y) => y.at - x.at);
  const topStory = stories[0] && (!list[0] || stories[0].at > list[0].updated) ? stories[0] : null;
  const openStory = async (sb, c) => { c(); await openBot(sb.id); await playStory(); };
  const topSnip = list[0] ? await db.getKv(playKey(list[0].id)).then((p) => playSnippet(p)).catch(() => '') : '';
  const greets = [b.first_mes, ...b.alternate_greetings];
  const close = sheet(`▶ 플레이 · ${b.name || '봇'}`,
    h('p', { class: 'hint' }, cloudNote),
    topStory ? h('button', { class: 'playresume', onclick: () => openStory(topStory.sb, close) },
      h('div', { class: 'pr-big' }, '▶ 이어하기'), h('div', { class: 'pr-sub' }, '📖 ' + topStory.sb.story.title), h('div', { class: 'pr-meta' }, `메시지 ${topStory.turns}개 · ${playAgo(topStory.at)}`)) : null,
    list.length && !topStory ? h('button', { class: 'playresume', onclick: async () => { let p; try { p = await playLoad(list[0]); } catch (e) { return toast(e.message || String(e), 6000); } if (!p) return toast('이 이야기를 못 찾았어요'); close(); playScreen(p); } },
      h('div', { class: 'pr-big' }, '▶ 이어하기'), h('div', { class: 'pr-sub' }, list[0].title), topSnip ? h('div', { class: 'pr-scene' }, topSnip) : null, h('div', { class: 'pr-meta' }, `메시지 ${list[0].turns}개 · ${playAgo(list[0].updated)}`)) : null,
    !list.length && !topStory && h('p', { class: 'hint' }, '이야기는 Claude와 번갈아 글을 쓰며 만드는 긴 대화예요. 처음이면 아래 "+ 새 이야기"를 누르세요. 시작하면 글을 안 써도 "이어가기"만 눌러 볼 수 있어요.'),
    h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } },
      h('button', { class: 'btn primary', onclick: async () => {
        close(); await playNew();
      } }, '+ 새 이야기'),
      h('button', { class: 'btn', onclick: async () => {
        const [f] = await pickFile('.json,application/json');
        if (!f) return;
        try {
          const j = JSON.parse(await f.text());
          const d = Array.isArray(j.data) ? j.data[0] : j.data;
          if (!d || !Array.isArray(d.message)) throw new Error('리스 대화 파일(.json)이 아니에요');
          const p = { id: crypto.randomUUID(), botId: b.id, title: d.name || f.name.replace(/\.json$/, ''), created: Date.now(),
            snap: { message: d.message.map((m) => ({ role: m.role === 'user' ? 'user' : 'char', data: String(m.data || ''), time: m.time || Date.now() })), scriptstate: d.scriptstate || {}, localLore: (d.localLore || []).filter((l) => !String(l.comment || '').startsWith(PLAY_TAG)), fmIndex: d.fmIndex ?? -1 },
            mem: newMem(), opts: { keep: 24, record: true } };
          p.mem.recordedTo = p.snap.message.length; // 가져온 긴 대화는 자동으로 다 읽지 않아요 (📖 기록 → 처음부터 기록 만들기)
          await playSave(p); close();
          toast(`대화 ${p.snap.message.length}개를 가져왔어요. 📖 기록에서 "처음부터 기록 만들기"를 누르면 기억이 생겨요`, 7000);
          playScreen(p);
        } catch (e) { toast(e.message, 6000); }
      } }, '📥 리스 대화 가져오기')),
    stories.length ? h('div', {}, h('h4', { class: 'playh' }, '📖 이야기 봇'), h('p', { class: 'hint', style: { margin: '0 0 6px' } }, '이야기마다 원본을 복사한 봇이 따로 생겨요. 원본은 그대로예요.'), stories.map((x) => h('div', { class: 'diff row', style: { alignItems: 'center', gap: '8px' } },
      h('div', { class: 'grow', style: { cursor: 'pointer' }, onclick: () => openStory(x.sb, close) }, h('b', {}, '📖 ' + x.sb.story.title), h('div', { class: 'hint', style: { margin: 0 } }, `메시지 ${x.turns}개 · ${playAgo(x.at)}`)),
      h('button', { class: 'btn small', onclick: () => openStory(x.sb, close) }, '열기')))) : null,
    list.length ? h('div', {}, h('h4', { class: 'playh' }, '예전 방식 이야기'), list.map((x) => h('div', { class: 'diff row', style: { alignItems: 'center', gap: '8px' } },
      h('div', { class: 'grow', style: { cursor: 'pointer' }, onclick: async (e) => { const row = e.currentTarget; if (row.dataset.busy) return; row.dataset.busy = '1'; let p; try { if (x.cloud) toast('☁️ 이야기 받는 중…', 4000); p = await playLoad(x); } catch (er) { delete row.dataset.busy; return toast(er.message || String(er), 6000); } delete row.dataset.busy; if (!p) return toast('이 이야기를 못 찾았어요'); close(); playScreen(p); } },
        h('b', {}, (x.cloud ? '☁️ ' : '') + x.title), h('div', { class: 'hint', style: { margin: 0 } }, `메시지 ${x.turns}개 · ${playAgo(x.updated)}${x.fork ? ` · 🔀 "${x.fork.fromTitle}"에서 갈라짐` : ''}`)),
      h('button', { class: 'btn small ai', title: '이 이야기를 원본을 복사한 이야기 봇으로 옮겨요', onclick: async (e) => {
        if (!confirm(`"${x.title}"을 📖 이야기 봇으로 옮길까요?\n\n대화·기억·삽화는 그대로예요. 원본 봇은 안 바뀌고, 옮기기 전 버전은 🕘 버전 기록과 이 기기의 백업으로 남겨요.`)) return;
        const btn = e.currentTarget; btn.disabled = true;
        try { const p = await playLoad(x); if (!p) throw new Error('이 이야기를 못 찾았어요'); const sb = await playToStory(p, b); close(); await openBot(sb.id); toast('📖 이야기 봇으로 옮겼어요. 위 탭에서 카드·지도·티어·도감도 볼 수 있어요', 6000); await playStory(); }
        catch (er) { btn.disabled = false; toast('못 옮겼어요: ' + (er.message || er), 7000); }
      } }, '📖 옮기기'),
      h('button', { class: 'btn small', onclick: async () => { const p = await playLoad(x).catch(() => null); if (!p) return; const t = prompt('이야기 이름', p.title); if (t) { p.title = t; await playSave(p); close(); playHome(); } } }, '이름'),
      h('button', { class: 'btn small danger', onclick: async () => { if (!confirm(`"${x.title}"을 지울까요? 대화와 기록이 모두 지워져요.`)) return; await playRemove({ id: x.id, botId: b.id }); close(); playHome(); } }, '지우기')))) : h('p', { class: 'hint' }, '아직 이야기가 없어요. "+ 새 이야기"로 시작하세요.'));
}

// 폰의 뒤로 가기 버튼으로 플레이 화면을 닫을 수 있게, 열 때 방문 기록을 한 칸 쌓아요
const playBack = (() => {
  const stack = []; let skip = 0;
  window.addEventListener('popstate', () => {
    if (skip > 0) { skip--; if (stack.length) history.pushState({ gbPlay: 1 }, '', stack[stack.length - 1].url); return; } // 닫자마자 새 화면을 연 경우 한 칸을 되살려요
    const top = stack[stack.length - 1];
    if (!top) return;
    if (top.fn()) history.pushState({ gbPlay: 1 }, '', top.url); // 안쪽 창만 닫았으면 한 칸 다시 쌓아요
  });
  return {
    enter(fn, url) { stack.push({ fn, url }); history.pushState({ gbPlay: 1 }, '', url); },
    leave(fn, fromPop) { const i = stack.findIndex((x) => x.fn === fn); if (i >= 0) stack.splice(i, 1); if (!fromPop) { skip++; history.back(); } },
  };
})();
async function playScreen(p, fresh) {
  // 🛟 튕김 감지: 플레이 화면이 떠 있는 동안 5초마다 표시를 남겨요. 화면을 정상으로 닫거나 앱이 백그라운드로 가면 지워요.
  // 표시가 남은 채 다시 열렸다면 앱이 (메모리 부족 등으로) 꺼진 거예요 → 다음 실행에서 가벼운 모드로 열고 그 이야기로 바로 돌아와요
  try { document.documentElement.dataset.fx = lightOn() ? 'off' : (localStorage.getItem('gbFx') === '0' ? 'off' : 'on'); } catch (_) {}
  let aliveTimer = 0;
  const aliveMark = (hid) => { try { localStorage.setItem('gb.playAlive', JSON.stringify({ b: p.botId || (state.bot && state.bot.id), p: p.id, t: Date.now(), ...(hid ? { hid: 1 } : {}) })); } catch (_) {} };
  const aliveClear = () => { try { localStorage.removeItem('gb.playAlive'); } catch (_) {} };
  const aliveVis = () => { if (!document.getElementById('app') || !aliveTimer) return; if (document.hidden) aliveMark(true); else aliveMark(); }; // 백그라운드로 가면 hid 표시: 그 뒤 안드로이드가 앱을 치워도(Termux 등을 쓰는 동안) 다시 열 때 이 이야기로 돌아와요
  aliveMark(); aliveTimer = setInterval(() => { let gone = false; try { gone = !document.contains(host); } catch (_) { /* 화면(host)이 아직 안 만들어졌어요: 엔진이 느리게 올라올 때 */ } if (gone) { clearInterval(aliveTimer); aliveTimer = 0; document.removeEventListener('visibilitychange', aliveVis); aliveClear(); } else if (!document.hidden) { aliveMark(); crumb('tick', { dom: document.getElementsByTagName('*').length, blobs: urls.size + imgUrls.size }); } }, 5000);
  document.addEventListener('visibilitychange', aliveVis);
  const b = state.bot;
  const sbot = b; // 📖 이야기 봇이면 이 이야기의 봇 (원본에 반영·원본 보기는 아래 mergeTarget / origBot 이 진짜 원본을 가리켜요)
  let origBot = null; if (b.story) origBot = await db.getBot(b.story.of).catch(() => null);
  const E = await risuEngine();
  const user = state.settings.persona || '나';
  fixEngine(E, user);
  const greets = [b.first_mes, ...b.alternate_greetings];
  p.mem ||= newMem(); p.opts ||= { keep: 24, record: true };
  masteryUses = (who, skill) => mstUses(p.mem, who, skill);
  const host = h('div', { class: 'chatlog risu play' });
  const root = host.attachShadow({ mode: 'open' });
  const plogs = []; // 이 화면의 진행 기록 (답 쓰기·기록·삽화). 상태 줄을 누르면 보여요
  const plog = (text, kind = 'info') => { plogs.push({ t: Date.now(), text, kind }); if (plogs.length > 150) plogs.shift(); };
  // 📊 AI 호출 횟수(이 이야기): 본 이야기 · 보조 · 가벼움 별로 세요. 기록에 같이 저장돼요
  const todayStr = () => new Date().toLocaleDateString('sv-SE');
  p.usage ||= { main: 0, side: 0, light: 0, day: todayStr(), today: { main: 0, side: 0, light: 0 } };
  let usageTimer = 0;
  ai.setOnCall((role, feat) => {
    if (!host.isConnected) return;
    const u = p.usage;
    u.by ||= {}; u.byToday ||= {}; if (feat) { u.by[feat] = (u.by[feat] || 0) + 1; u.byToday[feat] = (u.byToday[feat] || 0) + 1; } const r = ['main', 'side', 'light'].includes(role) ? role : 'main';
    if (u.day !== todayStr()) { u.day = todayStr(); u.today = { main: 0, side: 0, light: 0 }; u.byToday = {}; }
    u[r]++; u.today[r]++;
    clearTimeout(usageTimer); usageTimer = setTimeout(() => { playSave(p); status(); }, 4000);
  });
  const info = h('button', { class: 'pp-status', title: '눌러서 세계 소식·진행 기록 보기', onclick: () => statusMenu() }, '이야기 여는 중…');
  // ----- ✨ 몰입 연출: 날짜·시간 줄 / 장면 분위기 색감 / 인물 컷인 (모두 읽기 모양 Aa 에서 끌 수 있어요) -----
  const skyEl = h('div', { class: 'pp-sky', hidden: true });
  const cutLayer = h('div', { class: 'cutlayer' });
  const lastChar = () => { let ms; try { ms = E.messages(); } catch { return null; } for (let i = ms.length - 1; i >= 0; i--) if (ms[i].role === 'char') return { i, text: String(ms[i].data || '') }; return null; };
  // 📍 지금 읽고 있는 답: 맨 아래 근처면 최신 답, 위로 올려 읽는 중이면 화면 가운데 글 (그 글의 분위기·시각·날씨로 연출)
  let fxFocus = null;
  const focusIdx = () => {
    let ms; try { ms = E.messages(); } catch { return null; }
    if (!ms.length) return null;
    const last = ms.length - 1;
    if (host.scrollHeight - host.scrollTop - host.clientHeight < 150) return last;
    const hr = host.getBoundingClientRect(), mid = hr.top + hr.height * 0.4;
    let best = null;
    for (const m of root.querySelectorAll('.m[data-idx]')) { const r = m.getBoundingClientRect(); if (r.bottom >= mid) { best = Number(m.dataset.idx); break; } }
    if (best == null || !Number.isFinite(best)) return last;
    return Math.min(best, last);
  };
  const curWhen = (upTo) => { // 가장 가까운 [시기: …] 줄, 없으면 기록에 적힌 지금 시점
    const ms = E.messages();
    for (let i = Math.min(ms.length - 1, upTo == null ? 1e9 : upTo), n = 0; i >= 0 && n < 8; i--, n++) { if (ms[i].role !== 'char') continue; const all = [...String(ms[i].data || '').matchAll(/\[\s*(?:시기|era)\s*[:：]\s*([^\]\n]{1,60}?)\s*\]/gi)]; if (all.length) return all[all.length - 1][1]; }
    if (upTo != null && upTo < 8) { try { const g = [...String(greeting() || '').matchAll(/\[\s*(?:시기|era)\s*[:：]\s*([^\]\n]{1,60}?)\s*\]/gi)]; if (g.length) return g[g.length - 1][1]; } catch (_) {} } // 맨 앞(첫 메시지)을 읽는 중이면 첫 메시지의 시점
    return (p.mem && p.mem.when) || '';
  };
  const wxLayer = h('div', { class: 'wxlayer' }, h('div', { class: 'wxfog' }, h('i'), h('i'), h('i')));
  const wxCanvas = h('canvas', { class: 'wxcv' }); wxLayer.prepend(wxCanvas);
  const wx = makeWeather(wxLayer, wxCanvas);
  const wxPlace = () => { Object.assign(wxLayer.style, { top: host.offsetTop + 'px', left: host.offsetLeft + 'px', width: host.offsetWidth + 'px', height: host.offsetHeight + 'px' }); };
  try { new ResizeObserver(() => { wxPlace(); wx.resize(); }).observe(host); } catch { /* 없으면 갱신 때만 */ }
  const fxUpdate = () => {
    const rd = readOf();
    let mood = '';
    try {
      const fi = focusIdx(); fxFocus = fi; const atEnd = fi == null || fi >= E.messages().length - 1;
      const w = curWhen(atEnd ? null : fi); const pw = K.parseWhen(w);
      let lc = lastChar();
      if (!atEnd) { const ms0 = E.messages(); for (let i = fi; i >= 0; i--) if (ms0[i].role === 'char') { lc = { i, text: String(ms0[i].data || '') }; break; } }
      const hr = pw.h != null ? pw.h + (pw.m || 0) / 60 : null;
      mood = rd.fxMood !== false ? moodOf(lc && lc.text, hr) : '';
      if (rd.fxBar !== false && (pw.day != null || pw.h != null)) {
        const c = K.calOf(b);
        const day = c ? K.fmtWhen(c, w, { short: true, keepD: true }) : `${pw.day != null ? 'D+' + pw.day : ''}${pw.h != null && /\d{1,2}\s*(:|시)/.test(w) ? ' · ' + K.clock(pw.h, pw.m) : pw.tod ? ' · ' + pw.tod : ''}`;
        skyEl.hidden = false;
        skyEl.style.background = hr != null ? skyColor(hr) : '#262a3a';
        skyEl.replaceChildren(h('span', { class: 'sk-ic' }, hr != null ? skyIcon(hr) : '🕓'), h('span', { class: 'sk-t' }, day), mood && (mood === 'battle' || mood === 'horror') ? h('span', { class: 'sk-m' }, MOODS[mood].ico + ' ' + MOODS[mood].name) : '');
      } else skyEl.hidden = true;
    } catch (e) { skyEl.hidden = true; }
    const pg = host.closest('.playpage'); if (pg) pg.dataset.mood = mood;
    host.classList.toggle('fx-kb', fxOn('fxKb'));
    try { // 🌧 날씨 입자: 최근 답 3개의 글에서
      const ms = msgsSafe() || []; const txts = [];
      for (let i = (fxFocus == null ? ms.length - 1 : Math.min(fxFocus, ms.length - 1)); i >= 0 && txts.length < 3; i--) if (ms[i].role === 'char') txts.push(String(ms[i].data || ''));
      const w = fxOn('fxWx') ? weatherOf(txts, mood) : { kind: '' };
      wxPlace(); wx.set(w.kind, w.heavy);
    } catch (e) { console.warn('날씨 연출 실패', e); }
    const tone = { night: '#dfe4fa', battle: '#f6e6e1', horror: '#dcebe2', dusk: '#f3e8dc' }[mood];
    if (tone) host.style.setProperty('--mt', tone); else host.style.removeProperty('--mt');
  };
  // 🎴 컷인: 처음 나온 인물·각성하는 인물 (글에서 이름을 찾아요. 이미 지난 대화는 조용히 "본 것"으로 쳐요)
  p.seenCast ||= null;
  const nameKeys = (n) => { const k = [n]; if (/^[가-힣]{3}$/.test(n)) k.push(n.slice(1)); else if (/\s/.test(n)) k.push(...n.split(/\s+/).filter((x) => x.length >= 2)); return k; };
  const cutNames = () => [...new Set(castOf(b).filter((n) => n && n.length >= 2 && n !== user))];
  const AWAKE = /각성|변신|해방|폭주|개방|본모습|본 모습|정체를 드러|눈을 떴다|힘이 터져/;
  const cutScan = (idx, text, backfill) => {
    const seen = new Set(p.seenCast || []);
    const found = [];
    const names = cutNames().sort((x, y) => y.length - x.length);
    const sents = String(text).split(/(?<=[.!?…。])\s+|\n+/);
    for (const n of names) {
      const ks = nameKeys(n);
      // 이름 일부(성 뗀 이름)는 "소리가 났다" 같은 일반 낱말에도 걸려서, 앞이 한글이 아닐 때만 쳐요. 처음 등장은 전체 이름이 나와야 해요
      const keyIn = (t, k) => { if (k === n) return t.includes(k); for (let i = t.indexOf(k); i >= 0; i = t.indexOf(k, i + 1)) if (!/[가-힣]/.test(t[i - 1] || ' ')) return true; return false; };
      const hit = ks.some((k) => keyIn(text, k));
      if (!hit) continue;
      if (!seen.has(n)) { if (!text.includes(n)) continue; seen.add(n); if (!backfill && n !== b.name) found.push({ n, kind: 'first', keys: ks }); continue; }
      if (!backfill && AWAKE.test(text)) {
        const near = sents.some((st) => AWAKE.test(st) && ks.some((k) => keyIn(st, k)));
        p.cutAt ||= {};
        if (near && !(p.cutAt[n] != null && idx - p.cutAt[n] < 8)) { p.cutAt[n] = idx; found.push({ n, kind: 'awake', keys: ks, awake: true }); }
      }
    }
    p.seenCast = [...seen];
    return found;
  };
  let cutBusy = false; const cutQ = [];
  const cutShow = async () => {
    if (cutBusy || !cutQ.length) return; cutBusy = true;
    const c = cutQ.shift();
    let url = '';
    try { const im = faceRef(b, c.n) || (c.n === b.name ? faceRef(b, c.n, { main: true }) : null); if (im) url = blobUrl(im); } catch { /* 그림이 없어도 카드는 떠요 */ }
    const el = h('div', { class: 'cutin ' + c.kind }, url ? h('img', { src: url, alt: '' }) : h('div', { class: 'cut-noimg' }, '👤'),
      h('div', { class: 'cut-t' }, h('small', {}, c.kind === 'awake' ? '⚡ 각성' : '✨ 처음 등장'), h('b', {}, c.n)));
    const done = () => { if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => { el.remove(); cutBusy = false; cutShow(); }, 380); };
    el.onclick = done; cutLayer.append(el); setTimeout(done, 2800);
  };
  const cutIns = (idx, text) => {
    const found = cutScan(idx, text, false);
    if (readOf().fxCut === false) return;
    // 읽는 자리에 닿았을 때 떠요 (답이 오자마자 뜨면 글을 읽기도 전에 미리 보여서 별로예요)
    for (const c of found.slice(0, 2)) readWhen(idx, (t) => c.keys.some((k) => k === c.n ? t.includes(k) : [...t.matchAll(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))].some((m) => !/[가-힣]/.test(t[m.index - 1] || ' '))) && (!c.awake || AWAKE.test(t)), () => { cutQ.push(c); cutShow(); });
  };
  // 👀 읽는 자리 기다리기: 그 구절이 화면 안에 들어와 잠깐 머물러야 연출이 떠요 (스크롤·읽는 속도에 맞춤. 요소가 아니라 위치만 보니 다시 그려도 안 끊겨요)
  const readQ = []; let readTm = 0;
  const readTick = () => {
    if (!readQ.length) { clearInterval(readTm); readTm = 0; return; }
    if (!root.isConnected) { readQ.length = 0; return; }
    if (document.visibilityState !== 'visible') return;
    const hr = host.getBoundingClientRect(), now = Date.now();
    for (const q of readQ.slice()) {
      const m = root.querySelector(`.m[data-idx="${q.idx}"]`); if (!m) { readQ.splice(readQ.indexOf(q), 1); continue; }
      const lns = [...m.querySelectorAll('.body .ln, .body p')]; let el = lns.find((e) => q.pred(e.textContent || '')) || null;
      if (!el) { const bd = m.querySelector('.body'); if (!bd) continue; el = bd; const r0 = bd.getBoundingClientRect(); if (r0.bottom > hr.bottom - 8 || r0.top < hr.top - r0.height) { q.since = 0; continue; } }
      const r = el.getBoundingClientRect(), vis = r.bottom > hr.top + 24 && r.top < hr.bottom - 24 && (r.height > hr.height * .8 || (r.top >= hr.top - 4 && r.bottom <= hr.bottom + 4));
      if (!vis) { q.since = 0; continue; }
      q.since ||= now;
      if (now - q.since >= 1100) { readQ.splice(readQ.indexOf(q), 1); try { q.fn(); } catch (e) { console.warn('연출 실패', e); } }
    }
  };
  const readWhen = (idx, pred, fn) => { readQ.push({ idx, pred, fn, since: 0 }); if (readQ.length > 12) readQ.shift(); if (!readTm) readTm = setInterval(readTick, 350); };
  // ⚔️ 전투·능력 발동 연출: 새로 온 답 하나에 최대 타격 번쩍 1번 + 능력 이름 띠 1번 (AI 호출 없음. 이전 답·다시 열기엔 안 떠요)
  const HIT = /쾅|콰앙|콰쾅|직격|가격했|가격당|강타|후려|내리쳤|내려쳤|꿰뚫|관통|베어|베었|베였|찢어|폭발|터졌|부서졌|박살|으스러|날아갔|튕겨|나가떨어|피가 튀|피를 토|충격파|굉음/g;
  const hitFlash = (n, calm) => {
    const el = h('div', { class: 'hitfx' + (n >= 4 ? ' big' : '') }); cutLayer.parentElement.append(el);
    setTimeout(() => el.remove(), 700);
    if (!calm) { const col = cutLayer.parentElement; col.classList.remove('hitshake'); void col.offsetWidth; col.classList.add('hitshake'); setTimeout(() => col.classList.remove('hitshake'), 450); }
  };
  const castBanner = (it) => {
    const el = h('div', { class: 'castfx' }, abilIcon(it.name, `${it.effect || ''} ${it.desc || ''}`, { big: true, fallback: 'star' }), h('div', { class: 'cast-t' }, h('small', {}, '✨ 능력 발동'), h('b', {}, it.name)));
    cutLayer.parentElement.append(el); setTimeout(() => el.remove(), 2300);
  };
  const battleFx = (idx, text) => {
    if (!fxOn('fxBattle')) return;
    p.fxSkillAt ||= {};
    let skill = null;
    try {
      const norm = (x) => String(x || '').replace(/[\s·\-_'"「」『』]/g, '');
      const T = norm(text);
      const cands = itemsOf(b).list.filter((it) => isSkill(it) && it.name && norm(it.name).length >= 2 && T.includes(norm(it.name)) && !(p.fxSkillAt[it.id] != null && idx - p.fxSkillAt[it.id] < 4) && skillCastIn(text, it));
      cands.sort((x, y) => norm(y.name).length - norm(x.name).length);
      skill = cands[0] || null;
    } catch (e) { console.warn('능력 찾기 실패', e); }
    const hits = (String(text).match(HIT) || []).length;
    const mood = moodOf(text, 12);
    const flash = hits >= 2 || (hits >= 1 && (!!skill || mood === 'battle'));
    if (!flash && !skill) return;
    if (skill) p.fxSkillAt[skill.id] = idx;
    const nm = (x) => String(x || '').replace(/[\s·\-_'"「」『』]/g, '');
    // 능력 이름·타격 낱말이 나오는 줄을 읽을 때 떠요
    const pred = (t) => (skill && nm(t).includes(nm(skill.name))) || (!skill && /쾅|콰앙|콰쾅|직격|가격|강타|후려|내리쳤|내려쳤|꿰뚫|관통|베어|베었|베였|찢어|폭발|터졌|부서졌|박살|으스러|날아갔|튕겨|나가떨어|피가 튀|피를 토|충격파|굉음/.test(t));
    readWhen(idx, pred, () => {
      const calm = !!root.querySelector('.ln.shock'); // 글자 흔들림이 이미 있으면 화면은 흔들지 않고 번쩍만
      if (flash) hitFlash(hits, calm);
      if (skill) {
        const go = () => { if (cutBusy || cutQ.length) return setTimeout(go, 600); castBanner(skill); };
        setTimeout(go, flash ? 350 : 150);
      }
    });
  };
  const cutBackfill = () => { if (p.seenCast) return; p.seenCast = []; E.messages().forEach((m, i) => { if (m.role === 'char') cutScan(i, String(m.data || ''), true); }); cutScan(-1, String(greeting() || ''), true); p.seenCast = [...new Set([...p.seenCast, b.name].filter(Boolean))]; }
  const inp = h('textarea', { rows: 2, placeholder: `${user}(으)로 말하기 · 비워 두고 보내면 이야기가 이어져요` });
  const send = h('button', { class: 'btn primary' }, '보내기');
  let promptName = '';
  let shown = 30, busyNow = false, recQ = Promise.resolve(), recording = 0;
  let mapOpen = null; // 🗺 열린 세계 지도
  const greeting = () => { const i = p.snap.fmIndex ?? -1; return i < 0 ? b.first_mes : b.alternate_greetings[i]; };
  const applyMem = () => E.setAppLore(PLAY_TAG, memLore(p.mem));
  const persist = async () => { p.snap = E.snapshot(); await playSave(p); };
  // 📌 종이 소품 보관: p.mem.docs 에 글만 저장 (그림 없음, 최대 40개)
  PROP_HOOK.keep = async (d) => {
    const m = p.mem; m.docs ||= []; const key = d.kind + '|' + (d.rows || []).join('/').slice(0, 80);
    if (m.docs.some((x) => x.key === key)) return 'dup';
    m.docs.unshift({ id: crypto.randomUUID(), key, kind: d.kind, title: d.title, rows: d.rows, t: Date.now() });
    if (m.docs.length > 40) m.docs.length = 40;
    await persist(); try { status(); } catch { /* 화면 갱신 실패는 무시 */ }
    return 'ok';
  };
  const docsSheet = () => {
    const m = p.mem; m.docs ||= [];
    const c = sheet(`📁 보관한 문서 (${m.docs.length})`,
      m.docs.length ? h('div', {}, m.docs.map((d) => h('div', { class: 'row', style: { gap: '6px', margin: '6px 0', alignItems: 'center' } },
        h('button', { class: 'btn grow', style: { textAlign: 'left' }, onclick: () => paperBig(d.kind, d.rows, d.title) }, `${(PROP_KINDS.find((k) => k[0] === d.kind) || [])[1] || '📄'} ${clip(String(d.title || '(제목 없음)').replace(/\*\*|~~/g, ''), 30)}`),
        h('button', { class: 'btn small', 'aria-label': '지우기', onclick: async () => { m.docs = m.docs.filter((x) => x.id !== d.id); await persist(); c(); docsSheet(); } }, '🗑')))) : h('p', { class: 'hint' }, '아직 없어요. 이야기 속 공문·보고서·쪽지를 펼친 뒤 📌 보관을 눌러 보세요.'));
  };
  // 📅 이어하기 요약: 열 때 지난 줄거리·인물 근황을 한눈에 (AI 호출 없이 기록에서 바로 만들어요)
  const recapEl = h('div', { class: 'pp-recap' });
  const introEl = h('div', { class: 'pp-recap pp-intro' });
  const introCheck = async (opt = {}) => {
    const manual = !!opt.manual, showAll = !!opt.all; // 🔄 버튼으로 직접 눌렀는지 / ✕로 넘겼던 것도 다시 보는지
    if (manual && !showAll) await pullOrigFresh(b);
    // 원본 봇: 📖 이야기 봇이면 p.origId(원본)를 읽어요. 아니면 지금 봇이 원본이에요
    const ob = (p.origId && p.origId !== b.id && (await db.getBot(p.origId).catch(() => null))) || (b.story && b.story.of && (await db.getBot(b.story.of).catch(() => null))) || b;
    if (fresh && !Array.isArray(p.loreSeen)) { p.loreSeen = b.story && b.story.base ? Object.keys(b.story.base) : introLoreList(ob).map((l) => l.id); persist(); if (!(b.story && ob !== b)) return; } // 새 이야기는 지금 원본이 기준
    const base = await introBase(p, ob === b ? b : { ...ob, story: b.story }); if (base) { p.loreSeen = base; persist(); }
    const sc = introScan(p, b, ob, showAll);
    const { news, edits, toStory, silent } = sc; // 📖 이야기 봇이면 고른 카드를 이야기 봇에 실제로 복사해요 (안 고른 건 이 이야기엔 없는 걸로)
    if (silent.length && !showAll) { p.loreSeen = [...new Set([...(p.loreSeen || []), ...silent.map((l) => l.id)])]; persist(); } // 이미 이야기에 나온 이름은 조용히 '안다'로
    if (!news.length && !edits.length) {
      introEl.replaceChildren();
      if (manual) {
        const hid = showAll ? 0 : (() => { const a = introScan(p, b, ob, true); return a.news.length + a.edits.length; })();
        toast(hid ? `🔄 새로 바뀐 건 없어요. 전에 ✕로 넘긴 것 ${hid}개가 있어요` : '🔄 원본에서 바뀐 거 없어요', hid ? 7000 : 3500, hid ? ['넘긴 것 보기', () => introCheck({ manual: true, all: true })] : undefined);
      }
      return;
    }
    const epicks = new Map(edits.map((e) => [e.o.id, !e.conflict]));
    const picks = new Map(news.map((l) => [l.id, toStory || ['person', 'monster'].includes(kindOf(l))]));
    const done = async (bring) => {
      const ch = news.filter((l) => bring && picks.get(l.id));
      if (edits.length) { // ✏️ 원본에서 고친 카드: 고른 건 이야기 봇 카드에 덮고, 안 고른 건 이번 고침은 다시 안 물어요
        let nEd = 0; p.editSeen ||= {};
        for (const { o, l } of edits) {
          p.editSeen[o.id] = loreSig(o);
          if (!(bring && epicks.get(o.id))) continue;
          const tail = (String(l.content).match(AUTO_TAIL) || [''])[0];
          l.content = loreBody(o) + tail; l.keys = [...(o.keys || [])]; l.enabled = o.enabled; l.constant = o.constant; l.order = o.order;
          for (const k of ['gongbang_look', 'gongbang_stages', 'da_kind']) if (extOf(o)[k] !== undefined) extOf(l)[k] = structuredClone(extOf(o)[k]);
          b.story.base[o.id] = loreSig(o); nEd++;
        }
        if (nEd) { touch(); await saveNow(); if (!busyNow) { try { await reload(); } catch (e) { console.warn('엔진 다시 올리기', e); } } plog(`✏️ 원본에서 고친 카드 ${nEd}개를 이야기 봇에 반영`); toast(`✏️ 카드 ${nEd}개를 이야기에 반영했어요`, 4000); }
      }
      if (toStory && ch.length) {
        let nCard = 0, nImg = 0;
        for (const l of ch) {
          if (b.lore.some((x) => x.id === l.id)) continue;
          b.lore.push(structuredClone(l)); b.story.base[l.id] = loreSig(l); nCard++;
          for (const im of ob.images || []) if (im.who === l.name && !b.images.some((x) => x.id === im.id)) { b.images.push({ ...im, sharedFrom: ob.id }); nImg++; } // 그림은 복사 없이 원본 것을 가리켜요
        }
        if (nCard) { touch(); await saveNow(); if (!busyNow) { try { await reload(); } catch (e) { console.warn('엔진 다시 올리기', e); } } plog(`🆕 원본에서 카드 ${nCard}개를 이야기 봇에 복사${nImg ? ` (그림 ${nImg}장)` : ''}`); }
      }
      p.mem.intro = [...(p.mem.intro || []).filter((x) => !x.done), ...ch.map((l) => ({ id: l.id, name: l.name, kind: introKind(l).split(' ')[1], brief: introBrief(l), keys: [...new Set([l.name, ...(l.keys || [])])].filter((k) => String(k).length >= 2).slice(0, 6), at: E.messages().length }))].slice(-12);
      p.loreSeen = [...new Set([...(p.loreSeen || []), ...news.map((l) => l.id)])];
      origCnt.delete(b.id); introEl.replaceChildren(); applyMem(); await persist();
      if (ch.length) { plog(`🆕 이 이야기에 들일 것: ${ch.map((l) => l.name).join(', ')}`); toast(`🆕 ${ch.length}개를 이야기에 들여보낼게요. 흐름에 맞을 때 나와요`, 5000); }
    };
    introEl.replaceChildren(h('div', { class: 'pp-boxscroll', style: { margin: '6px 10px', padding: '8px 10px', borderRadius: '10px', background: 'var(--bg2, #7c5cff22)', border: '1px solid var(--line, #8884)', fontSize: '.88em', lineHeight: 1.5 } },
      h('div', { class: 'row pp-box-top', style: { alignItems: 'center' } }, h('b', { class: 'grow' }, news.length ? `🆕 원본 봇에 새로 생긴 것 ${news.length}개` : `✏️ 원본 봇에서 고쳐진 카드 ${edits.length}개`), h('button', { class: 'btn small', title: '알고만 있기', onclick: () => done(false) }, '✕')),
      !news.length ? '' : h('div', { class: 'hint', style: { margin: '2px 0 4px' } }, toStory ? '체크한 카드는 이 이야기 봇에 복사하고(그림은 원본 것을 같이 써요) 자연스럽게 등장시켜요. 체크 안 한 건 이 이야기에는 없는 걸로 해요.' : '체크한 건 이 이야기에 자연스럽게 들여보내요. 안 한 것도 이름이 나오면 설정은 들어가요.'),
      news.slice(0, 12).map((l) => h('label', { class: 'chk', style: { display: 'flex', gap: '6px', margin: '3px 0', alignItems: 'flex-start' } }, h('input', { type: 'checkbox', checked: picks.get(l.id), onchange: (e) => picks.set(l.id, e.target.checked) }), h('span', {}, h('b', {}, `${introKind(l)} ${l.name}`), h('small', { style: { display: 'block', opacity: 0.75 } }, introBrief(l))))),
      news.length > 12 ? h('div', { class: 'hint' }, `…그리고 ${news.length - 12}개 더 (알고만 있어요)`) : '',
      edits.length ? h('div', { style: { marginTop: '6px' } },
        news.length ? h('b', {}, `✏️ 원본에서 고쳐진 카드 ${edits.length}개`) : h('div', { class: 'hint', style: { margin: '2px 0 4px' } }, '체크한 카드는 이야기 봇의 같은 카드에 덮어써요 (자동 칸은 그대로).'),
        edits.slice(0, 12).map((e) => h('label', { class: 'chk', style: { display: 'flex', gap: '6px', margin: '3px 0', alignItems: 'flex-start' } }, h('input', { type: 'checkbox', checked: epicks.get(e.o.id), onchange: (ev) => epicks.set(e.o.id, ev.target.checked) }),
          h('span', {}, h('b', {}, `${introKind(e.o)} ${e.o.name}`), e.conflict ? h('small', { style: { display: 'block', color: '#ffb38a' } }, '⚠ 이야기에서도 이 카드를 고쳤어요 · 체크하면 원본 글로 덮어요') : '', h('small', { style: { display: 'block', opacity: 0.75 } }, clip(loreBody(e.o).replace(/\s+/g, ' '), 80)))))) : '',
      h('div', { class: 'row pp-box-acts', style: { gap: '6px', marginTop: '6px' } }, h('button', { class: 'btn small primary', onclick: () => done(true) }, '고른 것 이야기에 들이기'), h('button', { class: 'btn small', onclick: () => done(false) }, '알고만 있기'),
        showAll ? '' : h('button', { class: 'btn small ghost', title: '전에 ✕로 넘긴 것도 다시 보기', onclick: () => introCheck({ manual: true, all: true }) }, '넘긴 것 다시 보기'))));
    if (manual) { try { host.scrollTop = 0; } catch {} }
  };
  // 들여보낸 인물이 답에 나오면(또는 40개 메시지가 지나면) 목록에서 빼요
  const introSeen = (idx, text) => { const list = (p.mem.intro || []).filter((x) => !x.done); if (!list.length) return; let ch = false; for (const x of list) { if ((x.keys || [x.name]).some((k) => text.includes(k)) || idx - (x.at || 0) > 40) { x.done = true; ch = true; plog(`🆕 ${x.name}이(가) 이야기에 들어왔어요`); } } if (ch) { p.mem.intro = p.mem.intro.filter((x) => !x.done); applyMem(); persist(); } };
  const recap = (force) => {
    const m = p.mem; const n = E.messages().length;
    if (!force && (!state.settings.recapAuto || fresh || n < 6)) return;
    if (!(m.now || m.events.length)) return toast('아직 요약할 기록이 없어요');
    const recent = Object.entries(m.cast || {}).sort((x, y) => (y[1].at || 0) - (x[1].at || 0)).slice(0, 4);
    const rels = Object.values(m.rels || {}).filter((r) => r.label).sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 2);
    const line = (t) => h('div', { style: { margin: '2px 0' } }, t);
    recapEl.replaceChildren(h('div', { class: 'pp-boxscroll', style: { margin: '6px 10px', padding: '8px 10px', borderRadius: '10px', background: 'var(--bg2, #7c5cff22)', border: '1px solid var(--line, #8884)', fontSize: '.88em', lineHeight: 1.5 } },
      h('div', { class: 'row', style: { alignItems: 'center' } }, h('b', { class: 'grow' }, `📅 지난 이야기${m.when ? ` · 지금은 ${cw(m.when)}` : ''}`), h('button', { class: 'btn small', onclick: () => recapEl.replaceChildren() }, '✕')),
      m.now ? line(clip(m.now, 220)) : '',
      m.events.length ? line('최근: ' + m.events.slice(-3).map((e) => clip(e, 50)).join(' → ')) : '',
      recent.length ? line('근황: ' + recent.map(([nm, c]) => `${nm}(${[c.where, c.state].filter(Boolean).join(', ') || '?'})`).join(' · ')) : '',
      rels.length ? line('사이: ' + rels.map((r) => `${r.a}↔${r.b} ${r.label}`).join(' · ')) : ''));
  };
  // ---------- 📰 속보 틱커 (맨 위 한 줄, 6초마다 넘어가요) · 💞 관계 이벤트 카드 ----------
  const newsEl = h('button', { class: 'pp-news', hidden: true, title: '눌러서 세계 소식 모아 보기', onclick: () => newsSheet() });
  let newsCache = { k: '', list: [] }, newsI = 0, newsTimer = 0;
  const msgsSafe = () => { try { return E.messages(); } catch { return null; } }; // 답 쓰는 동안엔 엔진이 대화를 잠깐 떼어 둬서 못 읽을 때가 있어요
  const newsList = () => { const ms = msgsSafe(); if (!ms) return newsCache.list; const lm = ms[ms.length - 1]; const k = `${ms.length}:${lm ? String(lm.data || '').length : 0}:${(p.mem.eventAt || []).length}`; if (k !== newsCache.k) newsCache = { k, list: newsOf(p.mem, ms) }; return newsCache.list; };
  const chipCls = (x) => 'pn-chip' + (x.kind === '속보' ? ' pn-hot' : x.kind === '게시판' ? ' pn-board' : '');
  const newsPaint = () => {
    const list = buzzOn(b) ? newsList() : [];
    if (!list.length) { newsEl.hidden = true; return; }
    newsEl.hidden = false;
    const recent = list.slice(-8).reverse();
    newsI %= recent.length; const x = recent[newsI];
    newsEl.replaceChildren(h('span', { class: chipCls(x) }, x.kind), h('span', { class: 'pn-day' }, newsDay(x.day)), h('span', { class: 'pn-text' }, (x.src ? x.src + ' · ' : '') + x.title), h('span', { class: 'pn-more' }, `소식 ${list.length} ›`));
  };
  const newsTick = () => { clearInterval(newsTimer); newsTimer = setInterval(() => { if (!newsEl.isConnected) return clearInterval(newsTimer); newsI++; newsPaint(); }, 6000); };
  const newsSheet = () => {
    const list = newsList();
    const groups = new Map(); for (const x of [...list].reverse()) { const k = newsDay(x.day); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
    let c = () => {};
    c = sheet('📰 세계 소식',
      h('p', { class: 'hint' }, list.length ? '이야기 날짜별로 쌓인 속보·뉴스·게시판 소식이에요. 위가 최근이에요. 누르면 전문을 열어요. 최근 소식은 다음 장면에서도 소문·세간 반응으로 이어져요.' : '아직 쌓인 소식이 없어요. 답 아래에 붙는 📡 세상 반응 카드의 속보·뉴스·게시판이 여기에 날짜별로 모여요.'),
      !buzzOn(b) ? h('p', { class: 'hint' }, '지금은 세상 반응이 꺼져 있어요. ☰ 더보기 → ⚙ 설정에서 켜면 다시 쌓여요.') : '',
      [...groups].map(([d, xs]) => h('div', { class: 'pn-group' }, h('div', { class: 'pn-gday' }, d === '초반' ? '이야기 초반' : d),
        xs.map((x) => h('button', { class: 'pn-row', onclick: () => { c(); openBuzz(x.idx, x.kind, x.title); } }, h('span', { class: chipCls(x) }, x.kind),
          h('span', { class: 'grow' }, h('b', {}, x.title), h('small', {}, [x.src, x.lead && clip(x.lead, 70), x.hot].filter(Boolean).join(' · '))))))));
  };
  const bondEl = h('div', { class: 'pp-bond' });
  const bondShow = () => {
    const ms = msgsSafe(); if (!ms) return;
    const n = ms.length;
    const evs = (p.mem.bondEv || []).filter((e) => (e.state === 'new' || e.state === 'go') && BOND_EV[e.kind] && true); // 선택이 필요한 카드는 시간이 지나도 사라지지 않아요 (고르거나 넘길 때까지 보관)
    const nwAll = evs.filter((e) => e.state === 'new').length;
    { const go = evs.filter((e) => e.state === 'go'), nw = evs.filter((e) => e.state === 'new').slice(-1); evs.length = 0; evs.push(...go, ...nw); } // 화면을 덜 가리게: 기다리는 것 + 새 카드 하나만
    bondEl.replaceChildren(...evs.map((e) => { const ev = BOND_EV[e.kind]; if (e.state === 'go') return h('div', { class: 'pb-card pb-go ' + e.kind }, h('div', { class: 'pb-acts', style: { marginTop: 0 } }, h('span', { class: 'grow pb-wait' }, `${ev.icon} ⏳ 다음 답에서 열려요 · ${ev.name}: ${e.a} → ${e.b}`), h('button', { class: 'btn small', onclick: () => setEv(e, 'new') }, '취소')));
      return h('div', { class: 'pb-card ' + e.kind },
      h('div', { class: 'pb-top' }, h('span', { class: 'pb-ic' }, ev.icon), h('div', { class: 'grow' }, h('b', {}, `관계 이벤트 · ${ev.name}`), h('div', {}, ev.what(e.a, e.b)))),
      e.state === 'go'
        ? h('div', { class: 'pb-acts' }, h('span', { class: 'grow pb-wait' }, '⏳ 다음 답에서 이 장면이 열려요'), h('button', { class: 'btn small', onclick: () => setEv(e, 'new') }, '취소'))
        : h('div', { class: 'pb-acts' }, h('button', { class: 'btn small primary', onclick: () => setEv(e, 'go') }, '▶ 다음 장면에서 열기'), h('button', { class: 'btn small', onclick: () => setEv(e, 'skip') }, '넘기기'), h('button', { class: 'btn small', onclick: () => relSheet(e.a) }, '💞 마음 보기'))); }),
      nwAll > 1 ? h('button', { class: 'btn small', style: { width: '100%', marginTop: '4px' }, onclick: () => relSheet() }, `📬 기다리는 관계 카드 ${nwAll - 1}개 더 보기`) : '');
  };
  const setEv = async (e, st) => { e.state = st; bondShow(); applyMem(); await playSave(p); if (st === 'go') toast(`${BOND_EV[e.kind].icon} 다음 답에서 열려요. 그냥 보내거나, 하고 싶은 말을 써서 보내세요`, 4500); };
  const bondAfterRecord = () => {
    const mode = p.opts.bondEv || 'ask';
    const justSeen = []; for (const e of p.mem.bondEv || []) if (e.state === 'new' && !e.seen) { e.seen = 1; justSeen.push(e); if (mode === 'auto') e.state = 'go'; else if (mode === 'off') e.state = 'skip'; }
    const mv = (p.bondMoved || []).filter((x) => Math.abs(x.dl) >= 5 || Math.abs(x.dt) >= 5); p.bondMoved = [];
    if (mv.length && p.opts.bondToast !== false) toast(mv.slice(0, 3).map((x) => `${x.a} → ${x.b}${x.dl ? ' 💗' + bondSign(x.dl) : ''}${x.dt ? ' 🤝' + bondSign(x.dt) : ''}`).join(' · '), 4500);
    { const fresh = justSeen.filter((e) => e.state === 'new' && BOND_EV[e.kind]);
      // 🤖 자율주행 중 고르는 카드가 새로 뜨면 사람이 못 보고 지나가지 않게 멈춰요 (설정에서 끌 수 있어요. 끄면 카드는 보관만 하고 저절로 열지 않아요)
      if (fresh.length && auto.on && mode === 'ask' && p.opts.autoBondStop !== false) { const e = fresh[0]; autoStop(`${BOND_EV[e.kind].icon} ${BOND_EV[e.kind].name} 카드가 떴어요 (${e.a} → ${e.b}). 열지 넘길지 골라 주세요`); } }
    bondShow(); applyMem();
  };
  const usageShort = () => { const u = p.usage; const n = u ? u.main + u.side + u.light : 0; return n ? `🔢 AI ${n}회` : ''; };
  const usageLines = () => { const u = p.usage || { main: 0, side: 0, light: 0, today: {} }; const t = u.today || {}; const row = (nm, k, tip) => h('div', { class: 'row', style: { gap: '8px', padding: '3px 0' } }, h('span', { class: 'grow' }, nm, h('span', { class: 'hint' }, ' ' + tip)), h('b', {}, `${u[k] || 0}회`), h('span', { class: 'hint' }, `오늘 ${t[k] || 0}`));
    return h('div', { style: { margin: '6px 0 10px', padding: '8px 10px', borderRadius: '10px', border: '1px solid var(--line, #8884)' } }, h('b', {}, '🔢 이 이야기에서 AI를 부른 횟수'),
      row('✍️ 본 이야기', 'main', '답 쓰기·초안'), row('🧰 보조', 'side', '기억 기록·삽화 장면·세상 반응'), row('⚡ 가벼움', 'light', '짧은 보조'),
      emb.isOn(state.settings) && (() => { const st = emb.statsOf(state.settings); return h('div', { class: 'row', style: { gap: '8px', padding: '3px 0' } }, h('span', { class: 'grow' }, '🧠 뜻 검색(보야지)', h('span', { class: 'hint' }, ' 옛 기억 찾기 · 모든 이야기 합계')), h('b', {}, `${st.calls || 0}회`), h('span', { class: 'hint' }, `오늘 ${st.today || 0} · 약 $${emb.costOf(st).toFixed(4)}`)); })(),
      u.by && Object.keys(u.by).length ? h('div', { style: { margin: '6px 0 0' } }, h('b', { class: 'hint' }, '기능별 (많이 부른 순)'),
        ...Object.entries(u.by).sort((a, b) => b[1] - a[1]).map(([k, n]) => h('div', { class: 'row', style: { gap: '8px', padding: '2px 0' } }, h('span', { class: 'grow' }, k), h('b', {}, `${n}회`), h('span', { class: 'hint' }, `오늘 ${(u.byToday || {})[k] || 0}`)))) : '',
      h('p', { class: 'hint', style: { margin: '4px 0 0' } }, '이 기기에서 센 횟수예요(구독 사용량의 대략적인 가늠용).')); };
  const status = () => {
    const m = p.mem;
    const drawing = (p.illust || []).filter((y) => y.state === 'wait' && !y.cancel).length;
    info.replaceChildren((busyNow || recording || drawing) ? h('span', { class: 'spin' }) : '', ' ', [busyNow ? '✍️ 답 쓰는 중…' : '', recording ? '📖 기록하는 중…' : '', drawing ? `🎨 삽화 그리는 중…${drawing > 1 ? ` (${drawing}장)` : ''}` : '',
      p.opts.record ? (m.wiki.length || m.events.length ? `📖 기억하는 중 · 인물·장소 ${m.wiki.length} · 사건 ${m.events.length}` : '📖 두 번 주고받으면 Claude가 기억을 적기 시작해요') : '📖 자동 기록이 꺼져 있어요 (☰ 더보기 → ⚙ 설정)', usageShort(), (buzzOn(b) && newsList().length) ? `📰 소식 ${newsList().length}` : ''].filter(Boolean).join(' · '), h('span', { class: 'pp-more' }, '더보기 ›'));
    side(); newsPaint(); bondShow();
  };
  // 넓은 화면(PC)에서는 오른쪽에 삽화·지금 상황·인물 모습을 늘 보여 줘요
  const sideEl = h('aside', { class: 'pp-side' });
  let sideN = 0;
  const side = async () => {
    const my = ++sideN;
    const m = p.mem;
    const pics = (p.illust || []).filter((x) => x.state === 'done' && !illHidden(x)).slice(-9).reverse();
    const urls = [];
    for (const x of pics) urls.push([x, await illustUrl(x)]);
    if (my !== sideN) return;
    const looks = Object.entries(m.looks || {}).filter(([, v]) => v && ((v.age && v.age.ko) || (v.outfit && v.outfit.ko) || (v.perm && v.perm.ko) || (v.form && v.form.ko) || (v.held && v.held.ko) || (v.temp && v.temp.ko)));
    const good = urls.filter(([, u]) => u);
    const put = (...kids) => sideEl.replaceChildren(...kids.flat(Infinity).filter((k) => k !== '' && k != null && k !== false));
    put(
      h('h3', {}, '🎨 삽화'),
      good.length ? h('img', { class: 'ps-big', src: good[0][1], title: good[0][0].caption || '', onclick: () => illustSheet(good[0][0]) }) : h('p', { class: 'ps-dim' }, imgReady() ? '아직 삽화가 없어요. 아래 🎨 삽화를 누르면 방금 장면을 그려요.' : '삽화는 런팟 공방이 켜져 있을 때 그릴 수 있어요.'),
      isNaiBot() ? h('p', { class: 'ps-dim', style: { marginTop: '6px' } }, '🖼 이 봇은 NAI로 그려요') : '',
      !imgReady() ? h('div', { class: 'ps-btns', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: () => podSheet(() => status()) }, '🎨 공방 연결하기')) : '',
      !isNaiBot() && state.settings.podUrl && cloud.configured(state.settings) ? h('div', { class: 'ps-btns', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: () => podPower(() => status()) }, '⚡ 공방 켜기·끄기')) : '',
      good.length && good[0][0].caption ? h('p', { class: 'ps-cap' }, good[0][0].caption) : '',
      good.length > 1 ? h('div', { class: 'ps-thumbs' }, good.slice(1).map(([x, u]) => { const im = h('img', { src: illSmallHit(x, 300) || SMALL_BLANK, title: x.caption || '', onclick: () => illustSheet(x) }); if (im.src === SMALL_BLANK) illSmall(x, 300, (v) => { im.src = v || u; }); return im; })) : '',
      h('h3', {}, '📍 지금 상황'),
      h('p', { class: m.now ? '' : 'ps-dim' }, m.now || '두 번 주고받으면 여기에 지금 상황이 적혀요.'),
      looks.length ? h('h3', {}, '🧍 인물 모습') : '',
      looks.map(([name, v]) => h('div', { class: 'ps-look' }, h('b', {}, name),
        [v.age && v.age.ko && `시기: ${v.age.label ? `[${v.age.label}] ` : ''}${v.age.ko}`, v.form && v.form.ko && `변신·전투: ${v.form.ko}`, v.outfit && v.outfit.ko && `옷: ${v.outfit.name ? `[${v.outfit.name}] ` : ''}${v.outfit.ko}`, v.perm && v.perm.ko && `몸: ${v.perm.ko}`, v.held && v.held.ko && `손에 든 것: ${v.held.ko}`, v.temp && v.temp.ko && `상태: ${v.temp.ko}`].filter(Boolean).map((t) => h('span', {}, t)))),
      h('h3', {}, `📖 기억 · 인물·장소 ${m.wiki.length} · 사건 ${m.events.length}`),
      h('div', { class: 'ps-btns' },
        h('button', { class: 'btn small', onclick: () => memSheet(p, { E, b, user, applyMem, persist, status, recordUpTo, greeting, wait: () => recQ }) }, '📖 이야기 기록 보기'),
        h('button', { class: 'btn small', onclick: () => timelineSheet() }, '🗓 연표'),
        h('button', { class: 'btn small', onclick: () => docsSheet() }, `📁 보관 문서${(p.mem.docs || []).length ? ' ' + p.mem.docs.length : ''}`),
        h('button', { class: 'btn small', onclick: () => castSheet() }, '👥 인물 근황'),
        h('button', { class: 'btn small', onclick: () => povSheet() }, '👁 인물 시점'),
        h('button', { class: 'btn small', onclick: () => duelSheet() }, '⚔️ 대결'),
        h('button', { class: 'btn small', onclick: () => mapPage() }, '🗺 세계 지도'),
        h('button', { class: 'btn small', onclick: () => freshSheet() }, freshCount() ? `✨ 새로 생김 (${freshCount()})` : '✨ 새로 생김'),
        h('button', { class: 'btn small', onclick: () => playItemsSheet() }, '📦 도감'),
        h('button', { class: 'btn small', onclick: () => logSheet() }, '🧾 진행 기록'),
        h('button', { class: 'btn small', onclick: () => optSheet() }, '⚙ 설정')));
  };
  // 위쪽 한 줄을 누르면 세계 소식(속보)·진행 기록 중에 골라요 (속보는 화면에 계속 띄우지 않아요)
  const statusMenu = () => {
    const n = buzzOn(b) ? newsList().length : 0;
    if (!n) return logSheet();
    const x = newsList().slice(-1)[0];
    sheet('📖 이야기 상태',
      h('button', { class: 'btn', style: { width: '100%', margin: '4px 0', textAlign: 'left', whiteSpace: 'normal' }, onclick: () => newsSheet() }, `📰 세계 소식 ${n}개 보기`, h('div', { class: 'hint' }, `최근: ${x.kind} · ${clip((x.src ? x.src + ' · ' : '') + x.title, 40)}`)),
      h('button', { class: 'btn', style: { width: '100%', margin: '4px 0', textAlign: 'left' }, onclick: () => logSheet() }, '🧾 진행 기록·AI 호출 횟수'),
      h('button', { class: 'btn', style: { width: '100%', margin: '4px 0', textAlign: 'left' }, onclick: () => memSheet(p, { E, b, user, applyMem, persist, status, recordUpTo, greeting, wait: () => recQ }) }, '📖 이야기 기록 (기억한 인물·장소·사건)'));
  };
  const logSheet = () => {
    const tm = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    sheet('🧾 진행 기록',
      h('p', { class: 'hint' }, '이 이야기에서 방금 한 일이에요. 답 쓰기, 기억 기록, 삽화가 어디까지 됐는지 볼 수 있어요.'),
      usageLines(),
      plogs.length ? h('div', { class: 'actlog' }, [...plogs].reverse().map((r) => h('div', { class: 'act ' + r.kind }, h('span', { class: 'when' }, tm(r.t)), h('span', {}, r.text)))) : h('p', { class: 'hint' }, '아직 기록이 없어요.'),
      h('button', { class: 'btn small', style: { marginTop: '10px' }, onclick: () => activitySheet() }, '🧾 AI와 주고받은 기록 자세히'));
  };
  // 삽화 진행 표시: 단계와 걸린 시간
  const ILL_STEPS = ['장면 고르기', '공방에 맡기기', '그리기', '받기'];
  const illLine = (x) => `${x.stage || '준비하는 중'} · ${Math.max(0, Math.round((Date.now() - (x.t0 || Date.now())) / 1000))}초`;
  const illBox = (x) => {
    if (x.state === 'error') return h('div', { class: 'illwait err' }, h('div', {}, `🎨 삽화를 못 그렸어요: ${x.error || '알 수 없는 문제'}`),
      h('div', { class: 'illbtns' }, h('button', { class: 'gsw', onclick: () => { p.illust = p.illust.filter((y) => y !== x); illustrate(x.at, false, true); } }, '↻ 다시 그리기'),
        h('button', { class: 'gsw', onclick: async () => { p.illust = p.illust.filter((y) => y !== x); await playSave(p); draw(); } }, '지우기')));
    return '';
  };
  // 한 답의 삽화 여러 장은 진행 카드 하나로: "1/3장 완성 · 지금 하는 일 · 걸린 시간", 취소도 한 번에
  const illGroup = (at) => {
    const all = p.illust.filter((y) => y.at === at && y.state !== 'error' && !y.redoOf);
    const waits = all.filter((y) => y.state === 'wait' || holding.has(y.id));
    const done = all.length - waits.length;
    const cur = [...waits].sort((a, c) => (c.step || 0) - (a.step || 0))[0];
    // 그림마다 지금 어디쯤인지 따로 세요: 그리는 중 / 공방 차례 대기 / 그 밖(장면 고르기·맡기기·받기)
    const drawing = waits.filter((y) => y.state === 'wait' && (y.stage === '공방에서 그리는 중' || (y.step || 0) >= 3)).length;
    const queued = waits.filter((y) => /^공방 대기/.test(y.stage || '')).length;
    const sec = Math.max(0, Math.round((Date.now() - Math.min(...waits.map((y) => y.t0 || Date.now()))) / 1000));
    const what = drawing ? `${drawing}장 그리는 중${queued ? ` · ${queued}장 차례 대기` : ''}` : queued ? `공방이 앞선 그림을 그리는 중 · ${queued}장 차례 대기` : cur ? (cur.stage || '준비하는 중') : '';
    return { all, waits, done, cur, line: cur ? `삽화 ${done}/${all.length}장 완성 · ${what} · ${sec}초` : '' };
  };
  const illGroupBox = (at) => {
    const g = illGroup(at);
    if (!g.cur) return '';
    return h('div', { class: 'illwait', 'data-illg': String(at) },
      h('div', { class: 'illrow' }, h('span', { class: 'sp' }), h('span', { class: 'illtxt' }, '🎨 ' + g.line),
        h('button', { class: 'gsw stop', title: '남은 그림 그만 그리기', onclick: async () => { for (const x of g.waits) { if (x.state === 'wait') await cancelIll(x, true); else releaseIll0(x); } await playSave(p); await draw(); status(); } }, '✕ 취소')),
      h('div', { class: 'illsteps' }, g.all.map((y, i) => h('span', { class: y.state !== 'wait' && !holding.has(y.id) ? 'on' : (y.step || 0) >= 2 && !/^공방 대기/.test(y.stage || '') ? 'now' : '' }, y.state !== 'wait' && !holding.has(y.id) ? `${i + 1}장 ✓` : holding.has(y.id) ? `${i + 1}장 검수` : `${i + 1}장 ${/^공방 대기/.test(y.stage || '') ? '차례 대기' : ILL_STEPS[y.step || 0]}`))),
      g.cur.caption ? h('div', { class: 'illcap' }, g.cur.caption) : '');
  };
  const illStage = (x, step, stage) => {
    x.step = step; x.stage = stage; plog(`🎨 ${stage}${x.caption ? ` — ${x.caption}` : ''}`);
    const el = root.querySelector(`[data-illg="${x.at}"]`);
    if (el) { const nb = illGroupBox(x.at); if (nb) el.replaceWith(nb); }
  };
  let pendEl = null, pendInfo = null;
  const ticker = setInterval(() => {
    if (!host.isConnected) { clearInterval(ticker); return; }
    for (const el of root.querySelectorAll('[data-illg]')) { const g = illGroup(Number(el.dataset.illg)); const t = el.querySelector('.illtxt'); if (g.cur && t) t.textContent = '🎨 ' + g.line; }
    if (pendEl && pendInfo) {
      const sec = Math.round((Date.now() - pendInfo.t0) / 1000);
      pendEl.textContent = `${pendInfo.stage} · ${sec}초${sec >= 45 ? ' (긴 답은 1~3분 걸려요)' : ''}`;
    }
  }, 1000);
  // 읽는 중이면 화면 위치를 건드리지 않아요: 맨 아래 근처일 때와 새 말(내가 보냄·답이 옴)일 때만 아래로 따라가요
  let stuck = true, lastCount = -1, wasPending = false;
  let fxLive = null; // 방금 온 답 {idx, done}: 글자 흔들림을 한 번만
  const nearBottom = () => host.scrollHeight - host.scrollTop - host.clientHeight < 150;
  host.addEventListener('scroll', () => { stuck = nearBottom(); const tb = root.querySelector('.tobottom'); if (tb) tb.style.display = stuck ? 'none' : 'block'; }, { passive: true });
  // 📍 스크롤하면 읽는 자리에 맞게 분위기·날씨 연출을 바꿔요 (읽는 답이 바뀔 때만)
  { let fxRaf = 0, fxT = 0, lastFi = null;
    host.addEventListener('scroll', () => { if (fxRaf) return; fxRaf = requestAnimationFrame(() => { fxRaf = 0; clearTimeout(fxT); fxT = setTimeout(() => { try { const fi = focusIdx(); if (fi !== lastFi) { lastFi = fi; fxUpdate(); } } catch (e) { console.warn('연출 실패', e); } }, 220); }); }, { passive: true }); }
  // 📖 넓게 읽기: 위로 올려 지난 글을 읽는 동안엔 입력창·장 이동 줄을 접어 글 칸을 넓혀요. 맨 아래로 오면 다시 나와요 (Aa에서 끌 수 있어요)
  { let lastTop = host.scrollTop, roomRaf = 0, userAt = 0; // 손가락·휠로 직접 올릴 때만 접어요 (글이 다시 그려지며 위치가 바뀐 건 빼요)
    for (const ev of ['touchmove', 'wheel']) host.addEventListener(ev, () => { userAt = Date.now(); }, { passive: true });
    host.addEventListener('scroll', () => { if (roomRaf) return; roomRaf = requestAnimationFrame(() => { roomRaf = 0;
      const pg = host.closest('.pp-col'); if (!pg) return; const t = host.scrollTop;
      if (nearBottom()) pg.classList.remove('readpin');
      if (readOf().fxRoom === false || busyNow || nearBottom() || document.activeElement === inp) pg.classList.remove('reading');
      else if (pg.classList.contains('readpin')) pg.classList.remove('reading');
      else if (t < lastTop - 24 && Date.now() - userAt < 700) pg.classList.add('reading');
      lastTop = t; }); }, { passive: true });
    inp.addEventListener('focus', () => { const pg = host.closest('.pp-col'); if (pg) pg.classList.remove('reading'); }); }
  // 이 답에 아직 모자란 삽화 장수 (실패한 건 안 센다). 삽화를 끈 이야기·오프닝 인사는 버튼을 안 보여요
  const illMissing = (idx) => {
    if (idx < 0 || p.opts.illust === 'off') return 0;
    const have = p.illust.filter((y) => y.at === idx && y.state !== 'error' && !(y.redoOf)).length;
    return Math.max(0, Math.min(6, Math.max(1, Number(p.opts.illustCount || state.settings.illustCount) || 3)) - have);
  };
  // 🎞 삽화 연출: 천천히 움직임(켄 번스)·새로 그려진 삽화가 흐릿→또렷 (전투 글이면 살짝 흔들림). 다시 그려져도 이어서 움직이게 시작 시각을 기억해요
  const illT0 = new Map(), illRv = new Map(); let illSeeded = false;
  const illWrap = (x, idx, img) => {
    const now = Date.now();
    let hsh = 0; for (const c of String(x.id)) hsh = (hsh * 31 + c.charCodeAt(0)) >>> 0;
    const dir = [[-1.4, -1], [1.4, -1], [-1.2, 1], [1.2, 1]][hsh % 4];
    const w = h('div', { class: 'illw', style: { '--kx': dir[0] + '%', '--ky': dir[1] * 0.8 + '%', '--ks': (1.06 + (hsh % 5) * 0.01).toFixed(2), '--ko': ['30% 30%', '70% 30%', '30% 70%', '70% 70%'][(hsh >> 3) % 4] } }, img);
    let t0 = illT0.get(x.id);
    if (t0 == null) { t0 = now; illT0.set(x.id, t0); if (illSeeded) illRv.set(x.id, now); }
    w.style.setProperty('--kd', -(((now - t0) / 1000) % 56) + 's');
    const rt = illRv.get(x.id);
    if (rt != null && now - rt < 1600 && fxOn('fxReveal')) {
      const msg = E.messages()[idx]; const bat = moodOf(msg && String(msg.data || ''), null) === 'battle';
      w.classList.add(bat ? 'rvb' : 'rv'); w.style.setProperty('--rd', -((now - rt) / 1000) + 's');
    }
    return w;
  };
  let illIO = null;
  const illWatch = () => { // 화면에 보이는 삽화만 움직여요 (배터리)
    try {
      if (!illIO) illIO = new IntersectionObserver((es) => { for (const e of es) e.target.classList.toggle('vis', e.isIntersecting); }, { threshold: 0.1 });
      illIO.disconnect(); root.querySelectorAll('.illw').forEach((el) => illIO.observe(el));
    } catch { root.querySelectorAll('.illw').forEach((el) => el.classList.add('vis')); }
    illFarWatch();
  };
  // 🧠 화면에서 먼 삽화는 그림 데이터를 내려 둬요 (자리 높이는 그대로). 이야기가 길어도 한 번에 메모리에 있는 삽화는 화면 근처 몇 장뿐이에요
  let illFar = null;
  // 글 사이 삽화 한 장: 처음엔 빈 칸(자리 비율만 잡아 둠) → 화면 근처에 오면 줄인 그림을 채워요
  const illImg = (x, url) => {
    const im = h('img', { class: 'ill', 'data-ill': x.id, alt: x.caption || '삽화', title: x.caption || '', onclick: () => illustSheet(x) });
    im.dataset.full = url;
    const hit = illSmallHit(x);
    if (hit) im.src = hit; else { im.src = SMALL_BLANK; im.style.aspectRatio = '832 / 1216'; }
    im.addEventListener('load', () => { if (im.src !== SMALL_BLANK) { im.style.height = ''; im.style.aspectRatio = ''; } });
    return im;
  };
  const illFill = (im) => {
    if (im.src !== SMALL_BLANK) return;
    const x = (p.illust || []).find((y) => y.id === im.dataset.ill); if (!x) return;
    const hit = illSmallHit(x); if (hit) { im.src = hit; return; }
    illSmall(x, ILL_PX, (u) => { if (im.isConnected && im.dataset.on === '1') im.src = u || im.dataset.full; });
  };
  const illFarWatch = () => {
    try {
      if (!illFar) illFar = new IntersectionObserver((es) => {
        for (const e of es) {
          const im = e.target;
          if (e.isIntersecting) { im.dataset.on = '1'; illFill(im); }
          else { im.dataset.on = '0'; if (im.src !== SMALL_BLANK && im.complete && im.naturalHeight && im.clientHeight > 0) { im.style.height = im.clientHeight + 'px'; im.src = SMALL_BLANK; } }
        }
      }, { rootMargin: lightOn() ? '500px 0px' : '1600px 0px' });
      illFar.disconnect();
      root.querySelectorAll('img.ill[data-ill]').forEach((im) => illFar.observe(im));
    } catch { root.querySelectorAll('img.ill[data-ill]').forEach((im) => { im.dataset.on = '1'; illFill(im); }); }
  };
  // ── 📕 지난 장 접기 · 장 이동 · 줄거리 ── (장 구분은 '장 끝 포스터' 기록의 대화 번호를 그대로 써요)
  const chOpen = []; let plan = null;
  const chapPlan = (len) => {
    if (readOf().fxFold === false) return null;
    const out = []; let prev = -1;
    for (const po of (p.mem.posters || []).filter((x) => Number.isInteger(x.to)).sort((a, c) => a.n - c.n)) { if (po.to <= prev || po.to >= len - 6) continue; out.push({ n: po.n, po, from: prev + 1, to: po.to }); prev = po.to; }
    return out.length ? { list: out, cur: prev + 1 } : null;
  };
  const chapTitle = (po) => String(po.title || `${po.n}장`);
  const chapLine = (po) => po.line || String(((p.mem.chapters || []).find((c) => parseInt(c.title, 10) === po.n) || {}).text || '').split(/(?<=[.!?。])\s/)[0].slice(0, 70);
  const chapTurns = (c) => Math.max(1, Math.round((c.to - c.from + 1) / 2));
  const chapDays = (po) => (po.d0 != null ? `D+${po.d0}${po.d1 != null && po.d1 !== po.d0 ? '~' + po.d1 : ''}` : '');
  // 처음 나온 인물·말 카드: 이름이 처음 글에 나온 답 번호를 p.firstAt에 한 번만 적어 둬요
  const firstNames = () => {
    const out = new Map(); const skip = new Set([b.name, user].filter(Boolean));
    const add = (name, keys, kind, desc, term) => { const ks = [...new Set([name, ...(keys || [])].map((x) => String(x || '').trim()).filter((x) => x.length >= 3 || x === name && x.length >= 2))].map((x) => x.toLowerCase()); if (name && !skip.has(name) && ks.length && !out.has(name)) out.set(name, { name, ks, kind, desc, term }); };
    for (const l of b.lore) {
      if (groupIdOf(l) || !l.name) continue; const k = kindOf(l);
      const lines = plain(l.content || '').split(/\n/).map((x) => x.trim()).filter((x) => x && !/^@@/.test(x));
      // '[아이와 노인이 균열을 겪는 방식…]'처럼 대괄호 안내로 시작하는 카드, '(D+0~D+40)'·규칙·사건표 같은 작가용 카드는 이야기 속 '처음 나온 말'이 아니에요
      if (k !== 'person' && (/^[\[<]/.test(lines[0] || '') || /\(\s*D\s*\+\s*\d+\s*[~\-–]|규칙|작가|사건표|씨앗|변주|프롬프트/.test(l.name))) continue;
      const ln = lines.find((x) => !/^[\[<#]/.test(x) && !/^(이름|나이|국적|성별|분류)\s*[:：]/.test(x)) || '';
      add(l.name, l.keys, KINDS[k] || '설정', clip(ln, 72), k !== 'person');
    }
    for (const w of (p.mem.wiki || [])) add(w.name, w.keys, w.kind === 'person' ? '인물' : '용어', clip(String(w.text || '').split(/\n/).find((x) => x.trim()) || '', 72), w.kind !== 'person');
    return [...out.values()];
  };
  const firstScan = () => {
    const msgs = E.messages(), n = msgs.length;
    if (!p.firstAt || (p.firstTo || 0) > n) { p.firstAt = {}; p.firstTo = 0; }
    if (p.firstTo >= n) return;
    const names = firstNames();
    const seen = (nm) => Object.prototype.hasOwnProperty.call(p.firstAt, nm);
    if (!p.firstTo) { const g = String(greeting() || '').replace(/<[^>]+>/g, ' ').toLowerCase(); for (const x of names) if (x.ks.some((k) => g.includes(k))) p.firstAt[x.name] = -1; }
    for (let i = p.firstTo; i < n; i++) {
      const m = msgs[i]; if (m.role !== 'char') continue;
      const t = String(m.data || '').replace(BUZZ_RE, ' ').replace(/<[^>]+>/g, ' ').toLowerCase();
      for (const x of names) if (!seen(x.name) && x.ks.some((k) => t.includes(k))) p.firstAt[x.name] = i;
    }
    p.firstTo = n;
  };
  const firstCards = (idx) => {
    if (readOf().fxFirst === false || idx < 0 || !p.firstAt) return null;
    const hit = Object.entries(p.firstAt).filter(([nm, at]) => at === idx && !(p.cardOff || {})[nm]).map(([nm]) => nm);
    if (!hit.length) return null;
    const info = new Map(firstNames().map((x) => [x.name, x]));
    const list = hit.map((nm) => info.get(nm)).filter((x) => x && x.desc).sort((a, c) => (a.term ? 1 : 0) - (c.term ? 1 : 0)).slice(0, 3);
    if (!list.length) return null;
    return h('div', { class: 'fcards' }, list.map((x) => {
      let fu = ''; if (!x.term) { try { fu = faceOf(x.name); } catch (_) {} }
      const el = h('div', { class: 'fcard' + (x.term ? ' term' : '') },
        h('div', { class: 'f' }, fu ? h('img', { src: fu, alt: '' }) : x.term ? '📖' : '👤'),
        h('div', {}, h('span', { class: 'tg' }, x.term ? '처음 나온 말' : '처음 등장'), h('b', {}, x.name), h('small', {}, x.kind), h('p', {}, x.desc)),
        h('button', { class: 'x', title: '닫기', onclick: () => { (p.cardOff ||= {})[x.name] = 1; el.remove(); playSave(p).catch(() => {}); } }, '✕'));
      return el;
    }));
  };
  const chapBar = h('button', { class: 'pp-chapbar', hidden: true, onclick: () => chapSheet() });
  const chapPrev = h('button', { onclick: () => chapGo(-1) }), chapNext = h('button', { onclick: () => chapGo(1) });
  const chapNav = h('div', { class: 'pp-chapnav', hidden: true }, chapPrev, h('button', { class: 'c', onclick: () => chapSheet() }, '📖 줄거리·목차'), chapNext);
  const chapOrder = () => plan ? [...plan.list.map((c) => String(c.n)), 'cur'] : [];
  const chapView = () => { // 지금 화면 위쪽에 걸친 장
    const ord = chapOrder(); if (!ord.length) return -1;
    const top = host.getBoundingClientRect().top + 30; let at = 0;
    root.querySelectorAll('[data-chap]').forEach((el) => { if (el.getBoundingClientRect().top <= top) at = Math.max(at, ord.indexOf(el.dataset.chap)); });
    return at;
  };
  const chapName = (k) => k === 'cur' ? `${plan.list[plan.list.length - 1].n + 1}장` : `${k}장`;
  let chapAt = -1;
  const chapUi = () => {
    if (!plan) { chapBar.hidden = true; chapNav.hidden = true; return; }
    const ord = chapOrder(); const v = Math.max(0, Math.min(ord.length - 1, chapView())); chapAt = v;
    const k = ord[v]; const c = plan.list.find((x) => String(x.n) === k);
    chapBar.hidden = false; chapNav.hidden = false;
    chapBar.replaceChildren(h('span', {}, '📖 ' + (c ? chapTitle(c.po) : `${chapName(k)} · 지금`)), h('em', {}, '줄거리 ▸'));
    chapPrev.textContent = v > 0 ? `◀ ${chapName(ord[v - 1])}` : '◀ 처음'; chapPrev.disabled = v <= 0;
    chapNext.textContent = v < ord.length - 1 ? `${chapName(ord[v + 1])} ▶` : '지금 ▶'; chapNext.disabled = v >= ord.length - 1;
  };
  let chapRaf = 0;
  host.addEventListener('scroll', () => { if (chapRaf) return; chapRaf = requestAnimationFrame(() => { chapRaf = 0; try { chapUi(); } catch (_) {} }); }, { passive: true });
  const chapScroll = (k) => { const el = root.querySelector(`[data-chap="${k}"]`); if (el) host.scrollTop += el.getBoundingClientRect().top - host.getBoundingClientRect().top - 4; };
  const openChap = async (n, only) => { // 접힌 장 펼치기 (펼친 옛 장은 최대 3개만 둬서 가볍게)
    if (only) chOpen.length = 0;
    if (!chOpen.includes(n)) chOpen.push(n);
    while (chOpen.length > 3) chOpen.shift();
    await draw(); chapScroll(n); chapUi();
  };
  const chapGo = async (d) => {
    const ord = chapOrder(); const v = chapView() + d; if (v < 0 || v >= ord.length) return;
    const k = ord[v];
    if (k === 'cur') { chOpen.length = 0; await draw(); chapScroll('cur'); chapUi(); return; }
    await openChap(Number(k), true);
  };
  const chapSheet = () => {
    const now = String((p.mem && p.mem.now) || '').trim();
    const posters = (p.mem.posters || []).slice().sort((a, c) => a.n - c.n);
    const rows = posters.map((po) => {
      const c = plan && plan.list.find((x) => x.n === po.n);
      return h('div', { class: 'cs-row', onclick: () => { close(); if (c) openChap(c.n, true); else if (po.bestAt != null) jumpTo(po.bestAt); } },
        h('div', { class: 'cs-t' }, h('b', {}, chapTitle(po)), h('em', {}, [chapDays(po), c ? `${chapTurns(c)}턴` : ''].filter(Boolean).join(' · '))),
        h('p', {}, chapLine(po) || '(요약 없음)'));
    });
    const lastN = posters.length ? posters[posters.length - 1].n : 0;
    const curRow = h('div', { class: 'cs-row on', onclick: () => { close(); chOpen.length = 0; draw().then(() => { chapScroll('cur'); chapUi(); }); } },
      h('div', { class: 'cs-t' }, h('b', {}, `${lastN + 1}장 · 지금 ●`), h('em', {}, '진행 중')), h('p', {}, '아직 쓰고 있는 장이에요. 사건이 20건쯤 쌓이면 한 장이 끝나요.'));
    const close = sheet('📖 지난 줄거리',
      h('div', { class: 'cs-now' }, h('b', {}, '지금 상황'), h('div', {}, now ? clip(now, 260) : '(아직 기록 전이에요)')),
      rows.length ? h('div', {}, rows, plan ? curRow : null) : h('p', { class: 'hint' }, '아직 끝난 장이 없어요. 사건이 20건쯤 쌓이면 첫 장이 끝나고 여기에 줄거리가 생겨요.'),
      h('p', { class: 'hint', style: { marginTop: '8px' } }, '장을 누르면 그 장이 펼쳐져요. 제목·요약은 🎞 장 포스터에서 고칠 수 있어요.'));
  };
  let engineUp = false; // 엔진에 이야기가 올라온 뒤에만 그려요 (열자마자 멈춘 삽화를 이어 받을 때 먼저 그리려다 오류가 났어요)
  const draw = async (pending) => {
    if (!engineUp) return;
    crumb('draw', { imgs: root.querySelectorAll('img').length, nodes: root.querySelectorAll('*').length });
    const msgs = E.messages();
    const st = styleOf(b);
    const rd = readOf();
    const parts = [h('style', {}, PLAY_CSS + (st.on ? colorCss(st) : '') + readCss(rd, st.dialog) + (rd.fxDocs !== false ? DH_CSS : ''))];
    const bg = await E.background().catch(() => '');
    if (bg) { const d = h('div', {}); d.innerHTML = bg; parts.push(d); }
    const block = async (idx, role) => {
      const body = h('div', { class: 'body chattext' });
      body.innerHTML = await E.render(idx).catch((err) => `<pre>${String(err.message || err)}</pre>`);
      if (role !== 'user') {
        // 읽기 모양(장면 머리글·말풍선·이름표)과 글자 연출. 흔들림은 방금 온 답에서 한 번만 보여줘요
        try { readify(body, { ...rd, prop: rd.fxProp !== false, fxt: rd.fxText !== false, fxs: rd.fxText !== false && !!fxLive && fxLive.idx === idx && !fxLive.done }, b, [...new Set([...castOf(b), ...Object.keys((p.mem && p.mem.cast) || {}), user])]); } catch (e) { console.warn('읽기 모양 실패', e); }
      }
      const who = h('div', { class: 'who' }, role === 'user' ? user : b.name || '봇');
      if (idx >= 0 && !pending) {
        const al = p.alts;
        if (al && al.at === idx && idx === msgs.length - 1 && al.list.length > 1) who.append(h('span', { class: 'alts' }, h('button', { class: 'gsw', title: '앞의 답', onclick: () => pickAlt(al.cur - 1) }, '‹'), ` ${al.cur + 1}/${al.list.length} `, h('button', { class: 'gsw', title: '다음 답', onclick: () => pickAlt(al.cur + 1) }, '›')));
        who.append(h('button', { class: 'gsw more', title: '지우기·고치기·다시 쓰기', onclick: () => msgMenu(idx) }, '⋯'));
        if (role !== 'user' && !p.illust.some((y) => y.at === idx && y.state === 'wait')) {
          const need = illMissing(idx);
          if (need > 0) who.append(h('button', { class: 'gsw illmore', title: '이 답의 삽화를 그려요', onclick: () => illustrate(idx, false, need) }, p.illust.some((y) => y.at === idx && y.state === 'error') ? '🎨 다시 그리기' : (p.illust.some((y) => y.at === idx && y.state === 'done') ? `🎨 ${need}장 더` : '🎨 그리기')));
        }
      }
      if (idx < 0 && !msgs.length && greets.filter(Boolean).length > 1) {
        const go = (d) => async () => { let gi = (p.snap.fmIndex ?? -1) + 1; do gi = (gi + d + greets.length) % greets.length; while (!greets[gi]); E.setGreeting(gi - 1); p.snap.fmIndex = gi - 1; draw(); };
        const gi = (p.snap.fmIndex ?? -1) + 1;
        who.append(h('button', { class: 'gsw', onclick: go(-1) }, '‹'), ` ${greets.slice(0, gi + 1).filter(Boolean).length}/${greets.filter(Boolean).length} `, h('button', { class: 'gsw', onclick: go(1) }, '›'));
      }
      const pics = (p.illust || []).filter((x) => x.at === idx);
      // 삽화는 그 장면이 나오는 문단 바로 아래에 넣어요 (감독이 골라 준 본문 구절로 자리를 찾고, 못 찾으면 고르게 나눠요)
      const rest = [];
      const done = [];
      for (const x of pics) {
        if (illHidden(x)) continue;
        const url = await illustUrl(x);
        if (url) done.push({ x, el: illWrap(x, idx, illImg(x, url)), badge: reviewBadge(x) });
        else if (x.state === 'error') rest.push(illBox(x));
      }
      { const gb0 = illGroupBox(idx); if (gb0) rest.push(gb0); }
      { const ws = (p.warns || []).filter((w) => w.at === idx); if (ws.length && !pending) {
        const open = ws.filter((w) => !w.ok);
        rest.push(open.length ? h('div', { class: 'warnbar' }, h('span', {}, '⚠️ 기억과 어긋날 수 있어요: ' + open.map((w) => w.msg || w.why).join(' / ')),
          h('small', {}, '다시 쓰지 않으면 이 답은 옛 기억으로 꺼내지 않고, 어긋난 부분은 기록하지 않아요'),
          h('div', { class: 'row', style: { gap: '6px', marginTop: '4px' } },
            idx === msgs.length - 1 ? h('button', { class: 'gsw', onclick: () => reroll() }, '↻ 다시 쓰기') : '',
            h('button', { class: 'gsw', onclick: async () => { for (const w of open) w.ok = true; plog('✓ 의도한 장면으로 뒀어요 — 기록이 이걸 사실로 받아들여요'); await recQ; if (p.mem.recordedTo > idx) { await rewindMem(idx); applyMem(); recordUpTo(E.messages().length); } await persist(); draw(); } }, '✓ 의도한 장면이에요'),
            h('button', { class: 'gsw', onclick: (e) => { const box = e.currentTarget.closest('.warnbar').querySelector('.warn-note'); box.hidden = !box.hidden; if (!box.hidden) box.querySelector('input').focus(); } }, '✏️ 한마디 적기')),
          h('div', { class: 'warn-note', hidden: true }, h('input', { placeholder: open.some((w) => w.kind === 'dead') ? '예) 정 씨는 구조돼서 돌아옴 / 다른 정 씨야' : '예) 회상 장면이야 / 날짜는 맞아', onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.nextSibling.click(); } }),
            h('button', { class: 'gsw', onclick: async (e) => { const t = e.currentTarget.previousSibling.value.trim(); if (!t) return; await warnNote(idx, open, t); } }, '기억에 넣기')))
          : h('div', { class: 'warnbar ok' }, h('small', {}, '✓ 의도한 장면으로 둔 답 (기억과 달라도 이걸 따라요)'))); } }
      { const ns = (p.notes || []).filter((x) => x.at - 1 === idx); if (ns.length) rest.push(...ns.map((x) => h('div', { class: 'warnbar ok' }, h('small', {}, `✓ 이 이야기에 저장됨: ${x.saved.join(', ')}`), h('small', { style: { display: 'block', opacity: 0.75 } }, `"${clip(x.text, 80)}"`)))); }
      { const pvs = (p.povs || []).filter((v) => v.at === idx); if (pvs.length && !pending) rest.push(h('div', { class: 'povs' }, pvs.map((v) => h('button', { class: 'gsw', title: '이 장면을 이 인물의 눈으로', onclick: () => povView(v) }, `👁 ${v.who}의 시점`)))); }
      placeIll(body, done);
      { const fc = !pending ? firstCards(idx) : null; if (fc) rest.unshift(fc); }
      const cue = role === 'user' && idx >= 0 && /^\s*🎬/.test(String((msgs[idx] || {}).data || ''));
      if (cue) who.firstChild.textContent = '🎬 작가 개입';
      // 그냥 "이야기 이어가기"만 보낸 말은 말풍선 대신 얇은 줄로 (글 사이가 덜 끊겨요 · Aa '넓게 읽기')
      const go = role === 'user' && idx >= 0 && readOf().fxRoom !== false && /^\s*이야기 이어가기\s*$/.test(String((msgs[idx] || {}).data || ''));
      if (go) who.firstChild.textContent = '▶ 이어서';
      return h('div', { class: 'm ' + (role === 'user' ? 'u' : 'c') + (cue ? ' cue' : '') + (go ? ' go' : ''), 'data-idx': String(idx) }, who, body, rest);
    };
    try { firstScan(); } catch (e) { console.warn('첫등장 검사 실패', e); }
    plan = chapPlan(msgs.length);
    if (plan) {
      for (const c of plan.list) {
        const isOpen = chOpen.includes(c.n);
        if (!isOpen) {
          parts.push(h('button', { class: 'chfold', 'data-chap': String(c.n), onclick: () => openChap(c.n) }, h('div', { class: 't' }, `📕 ${chapTitle(c.po)}`, h('em', {}, `${chapTurns(c)}턴 · 펼치기 ▾`)), h('p', {}, chapLine(c.po))));
          continue;
        }
        parts.push(h('div', { class: 'chdiv', 'data-chap': String(c.n) }, h('b', {}, chapTitle(c.po)), h('button', { onclick: () => { chOpen.splice(chOpen.indexOf(c.n), 1); draw(); } }, '접기 ▴')));
        if (c.from === 0 && greeting()) parts.push(await block(-1, 'char'));
        for (let i = c.from; i <= c.to && i < msgs.length; i++) parts.push(await block(i, msgs[i].role));
      }
      const lastN = plan.list[plan.list.length - 1].n;
      const cs = Math.max(plan.cur, msgs.length - shown);
      parts.push(h('div', { class: 'chdiv', 'data-chap': 'cur' }, h('b', {}, `${lastN + 1}장 · 지금`)));
      if (cs > plan.cur) parts.push(h('button', { class: 'gsw', style: { margin: '0 auto 10px', display: 'block', padding: '4px 12px' }, onclick: () => { shown += 30; draw(); } }, `↑ 이 장의 앞부분 더 보기 (${cs - plan.cur}개 더 있어요)`));
      for (let i = cs; i < msgs.length; i++) parts.push(await block(i, msgs[i].role));
    } else {
    const start = Math.max(0, msgs.length - shown);
    if (start > 0) parts.push(h('button', { class: 'gsw', style: { margin: '0 auto 10px', display: 'block', padding: '4px 12px' }, onclick: () => { shown += 30; draw(); } }, `↑ 이전 대화 더 보기 (${start}개 더 있어요)`));
    else if (greeting()) parts.push(await block(-1, 'char'));
    for (let i = start; i < msgs.length; i++) parts.push(await block(i, msgs[i].role));
    }
    pendEl = null;
    if (pending) {
      pendEl = h('span', {}, pendInfo ? `${pendInfo.stage} · 0초` : '쓰는 중…');
      parts.push(h('div', { class: 'm c' }, h('div', { class: 'who' }, b.name || '봇'), h('div', { class: 'body chattext wait' }, h('span', { class: 'sp' }), pendEl,
        h('button', { class: 'gsw stop', onclick: () => ai.stopAll() }, '⏹ 멈추기'))));
    }
    const count = msgs.length;
    // 읽는 중에는 절대 안 내려가요: 내가 보냈을 때·답이 새로 왔을 때(맨 아래 근처였을 때)·답 쓰기가 시작될 때(맨 아래 근처였을 때)만 따라가요. 삽화·진행 표시 갱신으로는 안 움직여요
    const pendStart = !!pending && !wasPending; wasPending = !!pending;
    const follow = lastCount < 0 || (count > lastCount && ((msgs[count - 1] || {}).role === 'user' || stuck)) || (pendStart && stuck);
    lastCount = count;
    let anchor = null;
    if (!follow) {
      const hr = host.getBoundingClientRect();
      for (const el of root.querySelectorAll('.m[data-idx]')) { const r = el.getBoundingClientRect(); if (r.bottom > hr.top + 4) { anchor = { idx: el.dataset.idx, off: r.top - hr.top }; break; } }
    }
    parts.push(h('button', { class: 'gsw tobottom', style: { position: 'sticky', bottom: '12px', marginLeft: 'auto', display: (follow || stuck) ? 'none' : 'block', padding: '6px 12px', boxShadow: '0 2px 10px #0006' }, onclick: () => { host.scrollTop = host.scrollHeight; } }, '↓ 맨 아래로'));
    root.replaceChildren(...parts);
    const place = () => {
      if (follow) { if (stuck || lastCount < 0 || pending) host.scrollTop = host.scrollHeight; return; }
      if (!anchor) return;
      const el = root.querySelector(`.m[data-idx="${anchor.idx}"]`);
      if (el) host.scrollTop += el.getBoundingClientRect().top - host.getBoundingClientRect().top - anchor.off;
    };
    if (follow) { stuck = true; host.scrollTop = host.scrollHeight; } else place();
    const t0 = Date.now();
    for (const im of root.querySelectorAll('img')) if (!im.complete) im.addEventListener('load', () => { if (follow ? stuck : Date.now() - t0 < 4000) place(); }, { once: true });
    illSeeded = true; illWatch();
    try { fxUpdate(); } catch (e) { console.warn('연출 실패', e); }
    try { chapUi(); } catch (e) { console.warn('장 표시 실패', e); }
  };
  // 아직 기록 안 한 확정된 대화를 기록해요 (뒤에서, 다음 답을 기다리게 하지 않음)
  // msgs는 부를 때 바로 떠 둬요 (답 쓰는 동안 엔진이 앞 대화를 잠깐 떼어 두기 때문)
  const recordUpTo = (to, force) => {
    if (!p.opts.record && !force) return recQ;
    const msgs = E.messages();
    to = Math.min(to, msgs.length);
    recQ = recQ.then(async () => {
      if (p.mem.recordedTo >= to) return;
      recording++; status(); plog('📖 지난 대화를 기억에 적는 중');
      const rt0 = Date.now(); const posN0 = (p.mem.posters || []).length;
      try {
        for (let a = p.mem.recordedTo; a < to; a = p.mem.recordedTo) {
          await pushSnap(); // 기록 전 기억을 남겨 둬요 (나중에 그 대화를 지우거나 다시 쓰면 여기로 되돌려요)
          await playRecordRange(p, b, user, msgs, a, Math.min(to, a + 12), greeting());
          applyMem(); await playSave(p); status();
        }
        await itemsToBot();
        agesAfterRecord();
        bondAfterRecord();
        { const nw = (p.mem.posters || []).slice(posN0); if (nw.length) { plog(`🎞 ${nw[nw.length - 1].title} 포스터를 만들었어요`); posterCard(nw[nw.length - 1]); } }
        plog(`📖 기록 끝 · ${Math.round((Date.now() - rt0) / 1000)}초 · 인물·장소 ${p.mem.wiki.length} · 사건 ${p.mem.events.length}`);
      } catch (e) { plog('📖 기록 실패: ' + (e.message || e), 'error'); if (!e.stopped) toast('📖 기록을 못 했어요: ' + (e.message || e) + ' (다음에 다시 해요)', 6000); }
      finally { recording--; status(); if (mapOpen) mapOpen.refresh(); }
    });
    return recQ;
  };
  // 📦 이야기에 나온 새 아이템·장비·스킬을 봇 도감에 알아서 넣어요 (같은 이름은 건너뛰고, 그 대화를 지우면 같이 빠져요)
  // 🎨 한 번에 그릴 장수 (1~6). 바꾸면 새 이야기에도 그 장수로 시작해요
  const illN = () => Math.min(6, Math.max(1, Number(p.opts.illustCount || state.settings.illustCount) || 3));
  const setIllN = async (n) => { p.opts.illustCount = Math.min(6, Math.max(1, n)); state.settings.illustCount = p.opts.illustCount; saveSettings(); await playSave(p); };
  const illQuick = () => {
    if (!imgReady()) return illustrate();
    const num = h('b', { class: 'ill-n' }, `${illN()}장`);
    const step = (d) => async () => { await setIllN(illN() + d); num.textContent = `${illN()}장`; };
    const auto = h('input', { type: 'checkbox', checked: p.opts.illust !== 'off', onchange: async (e) => { p.opts.illust = e.target.checked ? 'auto' : 'off'; await playSave(p); } });
    const c = sheet('🎨 삽화',
      h('label', { class: 'chk', style: { margin: '4px 0 12px' } }, auto, ' 답이 올 때마다 자동으로 그리기'),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '10px', marginBottom: '4px' } }, h('span', { class: 'grow' }, '한 번에 그릴 장수'),
        h('button', { class: 'btn ill-step', 'aria-label': '줄이기', onclick: step(-1) }, '−'), num, h('button', { class: 'btn ill-step', 'aria-label': '늘리기', onclick: step(1) }, '+')),
      reviewOpt(),
      proseOpt(),
      h('label', { class: 'chk', style: { margin: '8px 0 4px' } }, h('input', { type: 'checkbox', checked: p.opts.illustMulti !== false, onchange: async (e) => { p.opts.illustMulti = e.target.checked; await playSave(p); } }), ' 두세 명이 함께 나오는 장면은 한 그림에 같이 그리기'),
      h('p', { class: 'hint' }, '1장부터 6장까지예요. 장수가 많을수록 장면의 서로 다른 순간이 더 담기고, 그만큼 시간과 공방 비용이 더 들어요.'),
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '8px' }, onclick: () => { c(); illustrate(); } }, '지금 장면 그리기'));
  };
  // 📦 새 아이템·장비·스킬은 메인 봇 도감에 바로 넣지 않고 '✨ 새로 생김' 목록에 모아요 (확정한 것만 플레이 도감에, 메인 봇은 따로 보내기 전까지 그대로)
  const itemsToBot = async () => { freshNotify(); };
  // 대화 n번째 이후를 지우면, 그 대화에서 생겨 도감에 들어간 것도 빼요 (손으로 고친 것은 남겨요)
  const itemsUnwind = (n) => {
    const t = itemsOf(b); const before = t.list.length;
    t.list = t.list.filter((o) => !(o.fromPlay === p.id && (o.fromAt || 0) > n && !o.edited));
    let undone = 0;
    for (const o of t.list) {
      while (o.moves && o.moves.length && o.moves[o.moves.length - 1].play === p.id && o.moves[o.moves.length - 1].at > n) { const r = o.moves.pop(); o.owner = r.owner; o.history = r.history; if (r.stored) o.stored = true; else delete o.stored; undone++; }
      if (o.moves && !o.moves.length) delete o.moves;
    }
    if (p.mem.itemMoves) p.mem.itemMoves = p.mem.itemMoves.filter((x) => x.at <= n);
    if (t.list.length !== before || undone) { try { syncItemLore(b); } catch {} touch(); }
  };
  const playItemsSheet = () => {
    const t = itemsOf(b);
    const color = (g) => (t.grades.find((x) => x.name === g) || {}).color || '#ddd';
    const mine = (o) => o.fromPlay === p.id || o._dex;
    const effOwn = (o) => { const l = ((p.mem.itemOwn || {})[o.name] || {}).log; return l && l.length ? l[l.length - 1].owner : o.owner; };
    const list = [...t.list, ...p.dex.items.filter((x) => !t.list.some((o) => dn(o.name) === dn(x.name))).map((x) => ({ ...x, _dex: true }))].sort((x, y) => (mine(y) ? (y.fromAt || 0) + 1 : 0) - (mine(x) ? (x.fromAt || 0) + 1 : 0) || gradeIdx(t, y.grade) - gradeIdx(t, x.grade));
    const auto = h('input', { type: 'checkbox', checked: p.opts.autoItems !== false, onchange: async (e) => { p.opts.autoItems = e.target.checked; await playSave(p); } });
    let c = () => {};
    c = sheet('📦 도감',
      h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, `${list.length}개 · 이 이야기에서 확정한 것 ${list.filter(mine).length}개. 새로 나온 장비는 ✨ 새로 생김에서 확정하면 여기에 들어와요.`),
      h('label', { class: 'chk', style: { margin: '0 0 10px' } }, auto, ' 이야기에 나온 새 아이템·장비·스킬을 ✨ 새로 생김에 모으기'),
      list.length ? h('div', { class: 'items' }, list.map((it) => h('div', { class: 'icard', style: { borderColor: color(it.grade) }, onclick: () => { if (it._dex) return toast('플레이 도감에만 있는 장비예요. ✨ 새로 생김에서 메인 봇으로 보낼 수 있어요'); c(); itemWiki(b, it, { after: () => { it.edited = true; touch(); playItemsSheet(); }, backFn: () => playItemsSheet(), backName: '도감' }); } },
        h('div', { class: 'row' }, h('span', { class: 'itype' }, typeIcon(itemType(it))), h('b', { class: 'grow iname' }, it.name), h('span', { class: 'igrade', style: { background: color(it.grade) } }, it.grade)),
        mine(it) ? h('div', { class: 'inew' }, `🆕 이 이야기에서${it._dex ? ' (플레이 도감)' : ''}${it.fromWhen || it.when ? ' · ' + (it.fromWhen || it.when) : ''}`) : '',
        h('div', { class: 'iown' }, `${isSkill(it) ? '익힌 사람' : '주인'}: `, h('b', {}, splitNames(effOwn(it)).join(', ') || '없음')),
        it.effect && h('div', {}, it.effect), showMst(it) ? SK.masteryEl(h, topMst(it)) : '', it.desc && h('div', { class: 'hint' }, clip(it.desc, 90)))))
        : h('p', { class: 'hint' }, '아직 도감이 비어 있어요. 이름 붙은 아이템·장비·스킬이 나오면 ✨ 새로 생김에 모이고, 확정하면 여기에 들어와요.'),
      t.list.length ? h('button', { class: 'btn small', style: { marginTop: '10px' }, onclick: () => { c(); moduleOutSheet('items'); } }, '📦 리스 모듈로 내보내기') : '');
  };
  // ---------- ✨ 새로 생김 · 📚 플레이 도감 ----------
  // 메인 봇은 그대로 두고, 이 이야기에서 새로 나온 인물·괴물·장소·세력·장비를 '새로 생김' 목록에 모아요.
  // 마음에 들어 ✅ 확정하면 플레이 도감에 들어가고(인물·괴물은 얼굴·전신 그림 기준까지 만들어요), 원하는 것만 메인 봇으로 보내요.
  p.dex ||= {}; p.dex.state ||= {}; p.dex.look ||= {}; p.dex.items ||= []; p.dex.sent ||= [];
  const dn = (x) => String(x || '').replace(/\s+/g, '').toLowerCase();
  const DEX_KIND = { person: ['👤', '인물'], monster: ['👹', '괴물'], place: ['📍', '장소'], faction: ['🏛', '세력'], item: ['📦', '장비·아이템'] };
  // 장면 그림에서 한 사람의 기준 외형 (메인 봇 인물 · 주인공 · 플레이 도감 인물)
  const lookOfWho = (who) => (who && who.dex ? { appearance: who.dex.appearance || '', outfits: [{ name: '평소', tags: who.dex.outfit || '' }] } : who && who.t ? (extOf(who.t).gongbang_look || {}) : (b.look || {}));
  const dexImg = async (who) => { const d = who && who.dex; const id = d && (d.face || d.body); if (!id) return null; const blob = await ageBlob(id); return blob ? { id, blob } : null; };
  // 봇 로어의 이름·키를 한 번 모아 두고 찾아요 (답마다 기억 속 항목 × 로어 × 키를 전부 견주느라 폰에서 1초 넘게 멈칫했어요). 0.5초 지나면 다시 모아요
  let loreNames = null, loreNamesAt = 0;
  const botLoreNames = () => {
    if (loreNames && Date.now() - loreNamesAt < 500) return loreNames;
    loreNames = new Set([dn(b.name)]);
    for (const l of b.lore) if (!groupIdOf(l) && l.name) { loreNames.add(dn(l.name)); for (const kk of l.keys || []) loreNames.add(dn(kk)); }
    loreNamesAt = Date.now(); return loreNames;
  };
  const inBotLore = (names) => { const S = botLoreNames(); return names.some((k) => k && String(k).trim().length >= 2 && S.has(dn(k))); };
  const freshList = () => {
    const out = [];
    for (const w of p.mem.wiki) {
      if (!DEX_KIND[w.kind] || !w.name || dn(w.name) === dn(user)) continue;
      if (inBotLore([w.name, ...(w.keys || [])])) continue;
      const key = 'c:' + dn(w.name);
      out.push({ key, kind: w.kind, name: w.name, keys: w.keys || [], text: String(w.text || ''), st: p.dex.state[key] || 'new', at: w.updatedAt || 0 });
    }
    const t = itemsOf(b);
    for (const x of p.mem.itemsNew || []) {
      if (!x || !x.name || t.list.some((o) => dn(o.name) === dn(x.name))) continue;
      const key = 'i:' + dn(x.name);
      out.push({ key, kind: 'item', name: x.name, item: x, text: [x.type, x.grade, x.owner && `가진 사람: ${x.owner}`, x.effect, x.desc].filter(Boolean).join(' · '), st: p.dex.state[key] || 'new', at: x.at || 0 });
    }
    return out;
  };
  const freshCount = () => freshList().filter((e) => e.st === 'new').length;
  const freshNotify = () => {
    const n = freshCount();
    if (n > (p.dex.seenN || 0) && p.opts.autoItems !== false) toast(`✨ 새로 생긴 것이 ${n}개 있어요`, 6000, ['보기', () => freshSheet()], 'ach');
    if (p.dex.seenN !== n) { p.dex.seenN = n; playSave(p).catch(() => {}); }
    autoFaces();
    if (typeof status === 'function' && host.isConnected) status();
  };
  // 🖼 새 인물 대표 얼굴 자동 그리기 (NAI 봇만 · 얼굴 한 장씩, 한 이야기에 최대 autoFaceMax 장 → Anlas 아껴요). 전신은 ✨ 확정할 때 그려요
  const autoFaces = () => {
    try {
      if (!isNaiBot(b) || p.opts.autoFace === false || !imgReady(b) || !nai.hasToken(state.settings)) return;
      const cap = Number(p.opts.autoFaceMax ?? 8); p.dex.autoFaceN ||= 0;
      for (const e of freshList()) {
        if (p.dex.autoFaceN >= cap) break;
        if (e.kind !== 'person' || e.st !== 'new' || dexBusy.has(e.name)) continue;
        const d = p.dex.look[e.name]; if (d && (d.face || d.autoTried)) continue;
        // 이름만 겨우 나온 인물은 건너뛰어요 (위키 글이 어느 정도 쌓인 뒤)
        if (String(e.text || '').length < 60) continue;
        p.dex.autoFaceN++;
        (p.dex.look[e.name] ||= { name: e.name, kind: e.kind, keys: e.keys || [], text: e.text || '', state: 'ai' }).autoTried = 1;
        playSave(p).catch(() => {});
        dexMake(e, undefined, true);
      }
    } catch (er) { console.warn('자동 얼굴 실패', er); }
  };
  let dexRefresh = null;
  const dexBusy = new Set();
  const dexScene = async (args) => {
    const r = await gb.startScene(gb.forBot(state.settings, b), args);
    const jid = r.id || (r.job && r.job.id);
    if (!jid) throw new Error('공방이 작업 번호를 안 줬어요');
    for (let n = 0; ; n++) {
      if (n > 120) throw new Error('너무 오래 걸려요');
      await new Promise((res) => setTimeout(res, 3000));
      const js = await gb.jobStatus(state.settings, jid); const it = (js.items || [])[0];
      if (it && it.state === 'done') return gb.fetchImage(state.settings, js.character || args.character, it);
      if ((it && it.state === 'error') || ['error', 'cancelled'].includes(js.state)) throw new Error((it && it.error) || '공방에서 그리지 못했어요');
    }
  };
  // 확정한 인물·괴물의 기준 외형(AI가 태그로 정리) + 얼굴·전신 그림 한 장씩
  const dexMake = async (e, again, faceOnly) => {
    const name = e.name;
    if (dexBusy.has(name)) return;
    dexBusy.add(name);
    const d = (p.dex.look[name] ||= { name, kind: e.kind, keys: e.keys || [], text: e.text || '', state: 'ai' });
    d.kind = e.kind; d.keys = e.keys || d.keys; d.text = e.text || d.text;
    const ping = () => { if (dexRefresh) dexRefresh(); };
    try {
      if (!d.appearance || again === 'look') {
        d.state = 'ai'; d.err = ''; ping();
        const j = await ai.chatJson(state.settings, ai.PLAY_DEX_LOOK_SYSTEM, `세계관: ${clip(b.scenario || b.description, 400)}\n지금 상황: ${clip(p.mem.now, 300)}\n\n[${name}] (${(DEX_KIND[e.kind] || [])[1] || ''}) 위키:\n${cut(e.text, 1200)}\n\n최근 줄거리:\n${(p.mem.events || []).slice(-8).join('\n')}`, { maxTokens: 1500 });
        d.ko = String(j.ko || '').trim().slice(0, 300); d.appearance = String(j.appearance || '').trim().slice(0, 400); d.outfit = String(j.outfit || '').trim().slice(0, 300);
        if (!d.appearance) throw new Error('외형을 정리하지 못했어요');
        d.face = ''; d.body = '';
        await playSave(p);
      }
      if (!imgReady()) { d.state = 'noimg'; ping(); await playSave(p); return; }
      d.seed = Number.isInteger(d.seed) ? d.seed : Math.floor(Math.random() * 2 ** 30);
      const save = async (blob) => {
        const id = 'dex-' + crypto.randomUUID();
        await db.setKv('playimg:' + id, blob);
        if (cloud.configured(state.settings)) cloud.playBlobPut(state.settings, p.id, 'ill:' + id, blob).catch((er) => console.warn('도감 그림 올리기 실패', er));
        return id;
      };
      const person = e.kind === 'person';
      if (person && (!d.face || again === 'img')) {
        d.state = 'draw'; d.err = ''; ping();
        d.face = await save(await dexScene({ style: artStyleOf(b, 'portrait'), character: name, appearance: d.appearance, outfitTags: d.outfit || 'casual clothes', prompt: 'upper body, looking at viewer, (face visible:1.2), simple background, white background', size: 'portrait', seed: d.seed, meta: { bot: b.name, play: p.title, dex: name } }));
        await playSave(p); ping();
      }
      if (faceOnly) { d.state = 'ready'; d.err = ''; plog(`🖼 새 인물 ${name}의 대표 얼굴 그림을 자동으로 그렸어요`); return; }
      if (!d.body || again === 'img') {
        d.state = 'draw'; d.err = ''; ping();
        d.body = await save(await dexScene({ style: artStyleOf(b, 'portrait'), character: name, appearance: d.appearance, outfitTags: person ? (d.outfit || 'casual clothes') : '', prompt: person ? 'full body, standing, looking at viewer, (face visible:1.1), simple background, white background' : 'full body, no humans, monster, simple background, white background', size: 'portrait', seed: d.seed, meta: { bot: b.name, play: p.title, dex: name } }));
      }
      d.state = 'ready'; d.err = '';
      plog(`✨ 플레이 도감: ${name}의 얼굴·전신 기준 그림 완성`);
    } catch (er) {
      d.state = 'error'; d.err = er.stopped ? '멈췄어요' : (er.message || String(er));
      plog(`✨ ${name} 도감 그림 실패: ${d.err}`, 'error');
    } finally { dexBusy.delete(name); await playSave(p).catch(() => {}); ping(); if (host.isConnected) status(); }
  };
  const dexSet = async (e, st) => {
    p.dex.state[e.key] = st;
    if (e.kind === 'item') { p.dex.items = p.dex.items.filter((o) => dn(o.name) !== dn(e.name)); if (st === 'ok') p.dex.items.push({ ...e.item, id: crypto.randomUUID() }); }
    await playSave(p);
    if (st === 'ok' && (e.kind === 'person' || e.kind === 'monster')) dexMake(e);
    if (host.isConnected) status();
  };
  const thumb = (id) => { const im = h('img', { class: 'dex-th', alt: '' }); im.src = SMALL_BLANK; ageBlob(id).then((bl) => { if (!bl) return im.remove(); smallAsk({ id: 'age:' + id, blob: bl }, 200, (u) => { im.src = u || URL.createObjectURL(bl); }); }); return im; };
  const freshSheet = () => {
    const wrap = h('div', {});
    const render = () => {
      const all = freshList();
      const news = all.filter((e) => e.st === 'new'), oks = all.filter((e) => e.st === 'ok'), nos = all.filter((e) => e.st === 'no');
      const sent = p.dex.sent.length;
      const one = (e) => h('div', { class: 'diff dex-card' },
        h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } }, h('b', { class: 'grow' }, `${DEX_KIND[e.kind][0]} ${e.name}`), h('span', { class: 'hint' }, DEX_KIND[e.kind][1])),
        e.text && h('div', { class: 'hint', style: { margin: '2px 0 6px' } }, clip(e.text.replace(/\s+/g, ' '), 140)),
        h('div', { class: 'row', style: { gap: '6px' } },
          h('button', { class: 'btn small primary', onclick: async () => { await dexSet(e, 'ok'); render(); toast(`✅ ${e.name}을(를) 플레이 도감에 넣었어요${e.kind === 'person' || e.kind === 'monster' ? '. 얼굴·전신 그림도 만들어요' : ''}`, 4000); } }, '✅ 확정'),
          h('button', { class: 'btn small', onclick: async () => { await dexSet(e, 'no'); render(); } }, '✕ 빼기')));
      const okCard = (e) => {
        const d = p.dex.look[e.name];
        const msg = !d ? '' : d.state === 'ai' ? '외형을 정리하는 중…' : d.state === 'draw' ? '🎨 그림 그리는 중…' : d.state === 'noimg' ? '공방이 꺼져 있어요 (켜면 그려요)' : d.state === 'error' ? `⚠️ ${d.err}` : d.state === 'ready' ? '그림 기준 완성 — 삽화에서 이 얼굴로 그려요' : '';
        return h('div', { class: 'diff dex-card' },
          h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
            d && d.face ? thumb(d.face) : '', d && d.body ? thumb(d.body) : '',
            h('div', { class: 'grow' }, h('b', {}, `${DEX_KIND[e.kind][0]} ${e.name}`), h('div', { class: 'hint', style: { margin: 0 } }, e.kind === 'item' ? clip(e.text, 80) : (d && d.ko) || clip(e.text.replace(/\s+/g, ' '), 80)), msg && h('div', { class: 'hint', style: { margin: 0 } }, msg))),
          h('div', { class: 'row', style: { gap: '6px', marginTop: '4px' } },
            d && (e.kind === 'person' || e.kind === 'monster') && !dexBusy.has(e.name) ? h('button', { class: 'btn small', onclick: () => { dexMake(e, 'img'); } }, '🎨 다시 그리기') : '',
            h('button', { class: 'btn small', onclick: async () => { await dexSet(e, 'new'); render(); } }, '↩ 확정 취소')));
      };
      wrap.replaceChildren(h('div', {},
        h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, '이야기에서 새로 나온 인물·괴물·장소·세력·장비예요. 메인 봇은 건드리지 않아요. ✅ 확정하면 이 이야기의 플레이 도감에 들어가고, 인물은 얼굴·전신 그림 기준도 만들어서 삽화마다 같은 얼굴로 나와요.'),
        news.length ? h('div', { class: 'row', style: { gap: '6px', margin: '0 0 8px' } }, h('b', { class: 'grow' }, `🆕 새로 생김 ${news.length}개`), h('button', { class: 'btn small', onclick: async () => { for (const e of news) await dexSet(e, 'ok'); render(); toast(`✅ ${news.length}개를 확정했어요`, 4000); } }, '모두 확정')) : h('p', { class: 'hint' }, '지금 새로 확인할 것이 없어요. 이야기가 진행되면 여기에 쌓여요.'),
        news.map(one),
        oks.length ? h('h3', {}, `📚 플레이 도감 ${oks.length}개`) : '',
        oks.map(okCard),
        sent ? h('p', { class: 'hint' }, `메인 봇으로 보낸 것 ${sent}개`) : '',
        oks.length ? h('button', { class: 'btn primary', style: { width: '100%', marginTop: '8px' }, onclick: () => dexToBotSheet() }, '🧩 고른 것 메인 봇으로 보내기') : '',
        nos.length ? h('details', { style: { marginTop: '10px' } }, h('summary', { class: 'hint' }, `뺀 것 ${nos.length}개`), nos.map((e) => h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', margin: '4px 0' } }, h('span', { class: 'grow' }, `${DEX_KIND[e.kind][0]} ${e.name}`), h('button', { class: 'btn small', onclick: async () => { await dexSet(e, 'new'); render(); } }, '되살리기')))) : ''));
    };
    sheet('✨ 새로 생김', wrap);
    dexRefresh = () => { if (wrap.isConnected) render(); else dexRefresh = null; };
    render();
  };
  // 🧩 확정한 것 중 고른 것을 메인 봇에 넣어요 (넣기 전 상태는 🕘 버전 기록에 남아요)
  const dexToBotSheet = async () => {
    const b = await mergeTarget(); if (!b) return; // 📖 이야기 봇이면 "메인 봇"은 진짜 원본 봇이에요
    const ok = freshList().filter((e) => e.st === 'ok').map((e) => ({ e, on: true }));
    if (!ok.length) return toast('메인 봇으로 보낼 확정한 것이 없어요');
    const chk = (x) => h('input', { type: 'checkbox', checked: x.on, onchange: (ev) => { x.on = ev.target.checked; } });
    const close = sheet('🧩 메인 봇으로 보내기',
      h('p', { class: 'hint' }, `"${p.title}"에서 확정한 것 중 메인 봇(${b.name})에 넣을 것만 체크하세요. 인물은 로어북·외형 태그·얼굴/전신 그림까지, 장비는 도감으로 들어가요. 넣기 전 상태는 🕘 버전 기록에 남아요.`),
      ok.map((x) => h('label', { class: 'diff row', style: { gap: '6px', alignItems: 'center' } }, chk(x), h('span', { class: 'grow' }, `${DEX_KIND[x.e.kind][0]} ${x.e.name}`, h('div', { class: 'hint', style: { margin: 0 } }, clip(x.e.text.replace(/\s+/g, ' '), 70))))),
      h('div', { class: 'row', style: { gap: '6px', marginTop: '10px' } },
        h('button', { class: 'btn primary', onclick: async (ev) => {
          const btn = ev.currentTarget; if (btn.disabled) return;
          btn.disabled = true; btn.replaceChildren(h('span', { class: 'spin' }), ' 넣는 중…');
          const fail = (er) => { console.error(er); btn.disabled = false; btn.replaceChildren('메인 봇에 넣기'); toast('⚠️ 메인 봇에 못 넣었어요: ' + (er && er.message || er), 9000); };
          try {
          toast('🧩 메인 봇에 넣는 중… (그림이 많으면 조금 걸려요)', 20000);
          // 그림이 많은 봇은 버전 기록(전체 복사)이 오래 걸려요. 6초가 넘으면 기다리지 않고 진행해요 (복사는 뒤에서 계속돼요)
          await Promise.race([addVersion(b, `✨ "${p.title}" 새로 생김 보내기 전`).catch((er) => console.warn('버전 기록 실패', er)), new Promise((res) => setTimeout(res, 6000))]);
          const t = itemsOf(b); const names = []; let nImg = 0;
          for (const { e, on } of ok) {
            if (!on) continue;
            if (e.kind === 'item') {
              const x = e.item;
              if (!t.list.some((o) => dn(o.name) === dn(x.name))) t.list.push({ id: crypto.randomUUID(), type: x.type, name: x.name, grade: x.grade, owner: x.owner || '', origin: '', history: [], effect: x.effect || '', desc: x.desc || '', fromPlay: p.id, fromAt: x.at, fromWhen: x.when });
              p.dex.items = p.dex.items.filter((o) => dn(o.name) !== dn(x.name));
              names.push(x.name); continue;
            }
            if (b.lore.some((l) => !groupIdOf(l) && dn(l.name) === dn(e.name))) { names.push(e.name); continue; } // 이미 보낸 이름은 또 넣지 않아요 (예전에 여러 번 눌러 같은 인물이 15번 들어간 일)
            const wk = p.mem.wiki.find((w) => w.name === e.name);
            const d = p.dex.look[e.name];
            const l = newLore(); l.name = e.name; l.keys = [...new Set([e.name, ...(e.keys || [])].map((k) => String(k).trim()).filter(Boolean))];
            l.content = String((wk && wk.text) || e.text || '').trim();
            extOf(l).da_kind = e.kind === 'person' ? 'person' : e.kind === 'place' ? 'place' : 'setting';
            if (d && d.appearance) extOf(l).gongbang_look = { appearance: d.appearance, outfits: [{ name: '평소', tags: d.outfit || '' }], ...(Number.isInteger(d.seed) ? { seed: d.seed } : {}) };
            b.lore.push(l);
            for (const [k, id, nm, shot] of [['face', d && d.face, `${e.name}_대표`, 'face'], ['body', d && d.body, `${e.name}_전신`, 'full']]) {
              if (!id) continue;
              const bl = await ageBlob(id); if (!bl) continue;
              const ext = (bl.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
              b.images.push({ id: crypto.randomUUID(), kind: 'other', name: nm, ext, blob: bl, who: e.name, main: false, era: '', outfit: '평소', shot, ...(k === 'face' ? { face: true } : {}), ...(Number.isInteger(d.seed) ? { seed: d.seed } : {}) });
              nImg++;
            }
            names.push(e.name);
          }
          p.dex.sent.push(...names);
          const sb0 = state.bot; state.bot = b;
          try { for (const f of [syncStoryRules, syncRelLore, syncItemLore]) { try { f(b); } catch (er) { console.warn('auto sync', er); } } touch(); await saveNow(); } finally { state.bot = sb0; }
          await playSave(p); redraw(); close();
          const newPeople = ok.filter((x) => x.on && x.e.kind === 'person').length;
          toast(`🧩 ${names.length}개를 메인 봇에 넣었어요${nImg ? ` (그림 ${nImg}장)` : ''}. 되돌리려면 ⋯ → 🕘 버전 기록${newPeople ? ' · 새 인물의 ⏳ 시기(어린 시절·노년) 초안은 AI가 뒤에서 써 줘요 (그림은 안 그려요)' : ''}`, newPeople ? 9000 : 6000);
          // 새 인물의 ⏳ 시기 초안을 뒤에서 자동으로 (보조 모델). 실패하면 카드의 ⏳ 시기 + 만들기로 직접 채우면 돼요
          const fresh = ok.filter((x) => x.on && x.e.kind === 'person').map((x) => b.lore.find((l) => !groupIdOf(l) && dn(l.name) === dn(x.e.name))).filter((l) => l && !stagesOf(l).length);
          if (fresh.length) (async () => {
            let n = 0;
            for (const l of fresh) { try { if (await genStages(b, l)) { n++; const s0 = state.bot; state.bot = b; try { touch(); await saveNow(); } finally { state.bot = s0; } } } catch (er) { console.warn('시기 초안', l.name, er); } }
            toast(n ? `⏳ 새 인물 ${n}명의 시기 초안을 써 뒀어요. 카드의 ⏳ 칩에서 확인·고쳐 주세요` : '⏳ 시기 초안은 못 썼어요. 카드의 ⏳ 시기 + 만들기로 채워 주세요', 7000);
          })();
          if (dexRefresh) dexRefresh(); if (host.isConnected) status();
          } catch (er) { fail(er); }
        } }, '메인 봇에 넣기'),
        h('button', { class: 'btn', onclick: () => close() }, '취소')));
  };
  // ---------- 🎨 장면 삽화 (런팟 공방) ----------
  p.illust ||= [];
  const imgUrls = new Map(), imgBlobs = new Map();
  const illKey = (x) => 'playimg:' + x.id;
  const illustUrl = async (x) => {
    if (x.state !== 'done') return '';
    if (imgUrls.has(x.id)) return imgUrls.get(x.id);
    let blob = await db.getKv(illKey(x));
    if (!blob && cloud.configured(state.settings)) {
      // 다른 기기에서 그린 삽화는 처음 볼 때 받아요
      try { blob = await cloud.playBlobGet(state.settings, p.id, 'ill:' + x.id); if (blob) await db.setKv(illKey(x), blob); } catch {}
    }
    if (!blob) return '';
    const u = URL.createObjectURL(blob);
    imgUrls.set(x.id, u); imgBlobs.set(x.id, blob);
    return u;
  };
  // 🪶 글 사이·옆 칸 삽화는 화면 크기에 맞춰 줄인 그림으로 읽어요 (원본은 눌러서 크게 볼 때만) — 832×1216 한 장이 디코딩되면 4MB라 72장이면 폰이 무거워져요
  const ILL_PX = 720;
  const illSmall = (x, px, cb) => { const bl = imgBlobs.get(x.id); if (!bl) { cb(''); return; } smallAsk({ id: 'ill:' + x.id, blob: bl }, px || ILL_PX, cb); };
  const illSmallHit = (x, px) => { const bl = imgBlobs.get(x.id); const hit = bl && smalls.get('ill:' + x.id); return hit && sameBlob(hit.blob, bl) && hit.px >= (px || ILL_PX) ? hit.url : ''; };
  const castForIllust = (text) => {
    const low = text.toLowerCase();
    const all = [{ name: b.name || '주인공', keys: [], t: null }, ...b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person' && l.name).map((l) => ({ name: l.name, keys: l.keys || [], t: l }))];
    // ✨ 플레이 도감에서 확정한 인물(얼굴 기준이 있는 사람)도 장면에 나오면 같이 넘겨요
    const dexAll = Object.values(p.dex.look || {}).filter((d) => d.kind === 'person' && d.appearance && !all.some((a) => a.name === d.name)).map((d) => ({ name: d.name, keys: d.keys || [], t: null, dex: d }));
    const hit = [...all, ...dexAll].filter((c) => [c.name, ...c.keys].some((k) => k && low.includes(String(k).toLowerCase())));
    return (hit.length ? hit : all).slice(0, 8);
  };
  // 삽화 감독: 장면 글 → 그릴 순간들(shots). 플레이 삽화와 ⚔️ 대결 삽화가 같이 써요
  // 🗡 도감에서 이 인물이 가진 장비 (보관 중인 것은 빼요) — 그림 태그가 있으면 같이 줘요
  const gearOf = (name) => {
    try {
      const eff = (o) => { const l = ((p.mem.itemOwn || {})[o.name] || {}).log; return l && l.length ? l[l.length - 1] : { owner: o.owner, stored: o.stored }; };
      const mine = [...itemsOf(b).list, ...(p.dex.items || []), ...(p.mem.itemsNew || [])].filter((o, i, all) => all.findIndex((y) => y.name === o.name) === i).filter((o) => itemType(o) === '장비' && splitNames(eff(o).owner).includes(name)).map((o) => ({ ...o, stored: eff(o).stored }));
      if (!mine.length) return '';
      return '\n가진 장비(후보): ' + mine.slice(0, 6).map((o) => `${o.name}${o.stored ? ' [보관 중]' : o.hold ? ' [평소 손에 듦]' : ''}${o.look && o.look.appearance ? ` [그림 태그: ${String(o.look.appearance).replace(/no humans,?\s*|object focus,?\s*|still life,?\s*|simple background,?\s*/g, '').trim()}]` : ''}${o.desc || o.effect ? ` (${clip(o.desc || o.effect, 70)})` : ''}`).join(' / ');
    } catch { return ''; }
  };
  // 💥 이 인물의 스킬 이펙트 태그 (장면에서 그 스킬을 쓸 때만 그림에 넣어요 · 숙련 단계가 세기를 정해요)
  const skillFxOf = (name) => {
    try {
      const all = [...itemsOf(b).list, ...(p.dex.items || []), ...(p.mem.itemsNew || [])].filter((o, i, a) => a.findIndex((y) => y.name === o.name) === i && itemType(o) === '스킬' && splitNames(o.owner).includes(name));
      const ls = all.map((o) => SK.fxLine(o, mstUses(p.mem, name, o.name))).filter(Boolean).slice(0, 8);
      return ls.length ? `\n스킬 이펙트(장면 글에서 쓰는 순간에만): ${ls.join(' / ')}` : '';
    } catch { return ''; }
  };
  // 🎬 최근 삽화의 카메라·빛 태그를 기억해서 다음 삽화가 같은 구도를 되풀이하지 않게 해요 (저장 안 함, 화면 세션 동안만)
  const recentCams = [];
  const CAM_RE = /\b(close-up|extreme close-up|portrait|upper body|cowboy shot|full body|wide shot|extreme wide shot|medium shot|bust shot|from above|from below|from behind|from side|over shoulder|low angle|high angle|dutch angle|eye level|backlighting|rim light|silhouette|dramatic lighting|soft lighting|window light)\b/gi;
  const recentCamLine = () => recentCams.length ? `최근 그림의 구도(같은 카메라·거리·빛을 또 쓰지 마): ${recentCams.slice(-4).map((c, i) => `${i + 1}) ${c}`).join(' / ')}\n\n` : '';
  const noteCams = (shots) => { for (const sh of shots) { const m = String(sh.scene || '').match(CAM_RE); if (m && m.length) recentCams.push([...new Set(m.map((x) => x.toLowerCase()))].join(', ')); } while (recentCams.length > 6) recentCams.shift(); };
  const directShots = async (plainScene, before, want, cast) => {
    const castText = cast.map((c) => {
      const lk = lookOfWho(c);
      const st = (p.mem.looks || {})[c.name];
      const ag = st && st.age && st.age.tags ? st.age : null;
      return `## ${c.name}\n${ag ? `지금 시기${ag.label ? ` [${ag.label}]` : ''}의 외형 태그(자라거나 늙은 지금 모습 · 이걸 기본으로 써): ${ag.tags}` : `기본 외형 태그: ${lk.appearance || '(없음 — 설정에서 짐작)'}`}\n기본 옷차림 태그: ${((lk.outfits || [])[0] || {}).tags || '(없음)'}${battleOutfits(lk).map((o) => `\n전투·변신 모습 [${o.name}]: ${o.tags}`).join('')}${gearOf(c.name)}${skillFxOf(c.name)}${c.t ? `\n설정: ${clip(plain(c.t.content), 300)}` : c.dex ? `\n설정: ${clip(c.dex.ko || c.dex.text, 300)}` : ''}${(p.mem.cast || {})[c.name] && ((p.mem.cast[c.name].state || '').trim() || (p.mem.cast[c.name].mood || '').trim()) ? `\n이야기 속 지금 몸 상태·표정(기록): ${[p.mem.cast[c.name].state && '상태 ' + p.mem.cast[c.name].state, p.mem.cast[c.name].mood && '표정·기분 ' + p.mem.cast[c.name].mood].filter(Boolean).join(' / ')}` : ''}${st ? '\n지금 모습:\n' + LOOK_PARTS.map(([k]) => `  ${k}: ${(st[k] && st[k].tags) || ''}${st[k] && st[k].ko ? ` (${st[k].ko})` : ''}`).join('\n') : ''}`;
    }).join('\n\n');
    const j = await ai.chatJson(state.settings, (proseOn() ? ai.PLAY_ILLUST_PROSE_SYSTEM : ai.PLAY_ILLUST_SYSTEM) + (isNaiBot(b) ? ai.ILLUST_NAI_ADDON : ''), `세계관: ${clip(b.scenario || b.description, 400)}\n지금 상황: ${clip(p.mem.now, 400)}\n\n인물 목록:\n${castText}\n\n${before ? `바로 앞:\n${before}\n\n` : ''}${recentCamLine()}그릴 장면:\n${cut(plainScene, 4000)}\n\n${String(b.illustGuide || '').trim() ? `이 봇의 삽화 지침(작가가 정함, 규칙과 부딪히면 이쪽이 먼저):\n${cut(String(b.illustGuide).trim(), 1500)}\n\n` : ''}그릴 장수: ${want}장`, { maxTokens: 900 + 700 * want });
    const outShots = (Array.isArray(j.shots) && j.shots.length ? j.shots : [j]).filter((t) => t && typeof t === 'object').slice(0, want).map((sh) => repairShot(sh, plainScene, cast));
    try { noteCams(outShots); } catch {}
    return outShots;
  };
  // 🩹 연출 결과를 그리기 전에 한 번 더 바로잡아요 (실제 사고 두 건: 핵심 대상이 인물 등에 붙어 그려짐 / 인물 없는 그림에 엉뚱한 소녀가 끼어듦)
  // 헷갈리기 쉬운 옷을 자동으로 네거티브에 (간호복→세일러복, 군복→교복 사고). 장면 태그에 그 옷이 직접 있으면 막지 않아요
  const autoNeg = (...texts) => {
    const t = texts.join(' ').toLowerCase(); const out = [];
    const sailor = 'school uniform, sailor uniform, serafuku, sailor collar, pleated skirt';
    if (/scrubs|nurse|stethoscope/.test(t) && !/school uniform|sailor/.test(t)) out.push(sailor);
    if (/camouflage|fatigues|military uniform|tactical vest|soldier/.test(t) && !/school uniform|sailor/.test(t)) out.push('school uniform, sailor uniform');
    if (/coveralls|work clothes|jumpsuit/.test(t) && !/school uniform|sailor/.test(t)) out.push('school uniform, sailor uniform');
    // 사람 + 괴물이 한 그림이면 한 몸으로 합쳐지는 사고(체육관 장면)를 막아요
    if (/\b(monster|creature|beast|claw(ed)?|fangs|tentacles?|reverse-bent|wolf|demon)\b/.test(t) && /\b(1girl|1boy|girl|boy|child|man|woman)\b/.test(t)) out.push('fusion, merged body, hybrid, human-monster hybrid, centaur, girl with monster legs, girl with animal legs, claws on her body, fur on her body, monster body attached to person');
    // 무기: 한 자루여야 하는데 두 자루로 그려지는 사고 (글에 두 자루라고 적히면 막지 않아요)
    if (/\b(sword|greatsword|katana|blade|spear|staff|pistol|gun|rifle|axe|bokken|dagger)\b/.test(t) && !/\b(two|dual|pair|twin|2)\b/.test(t)) out.push('two swords, dual wielding, extra weapons, extra hands');
    // 투구·헬멧: 머리카락·포니테일이 삐져나옴
    if (/\b(helmet|helm|visor|full-face)\b/.test(t) && !/\b(bare head|no helmet|helmet off|helmet in hand)\b/.test(t)) out.push('hair, ponytail, long hair, plume, hair coming out of helmet');
    // 아이·노인 체형
    if (/\b(child|little girl|little boy|kid|toddler)\b/.test(t) && !/\b(adult|woman|man|mother|father|teacher)\s*$/.test(t)) out.push('mature, adult body, tall, large breasts, muscular');
    if (/\b(elderly|old man|old woman|grandfather|grandmother|old age)\b/.test(t)) out.push('young face, youthful, smooth skin');
    // 낮·밤
    const night = /\b(night|moonlight|midnight|dark sky)\b/.test(t), day = /\b(daytime|sunlight|bright sunlight|noon|morning)\b/.test(t);
    if (night && !day) out.push('daytime, bright sunlight, blue sky'); else if (day && !night && !/\b(sunset|evening|dusk|dawn)\b/.test(t)) out.push('night, dark sky, moonlight');
    // 실내·실외
    if (/\bindoors\b/.test(t) && !/\boutdoors\b/.test(t)) out.push('outdoors, sky, clouds'); else if (/\boutdoors\b/.test(t) && !/\bindoors\b/.test(t)) out.push('indoors, ceiling');
    // 동물·사물이 사람으로 그려짐
    if (/\b(dog|cat|poodle|puppy|kitten|bird|horse|rabbit|fox)\b/.test(t) && !/\b(ears|kemonomimi|catgirl|furry)\b/.test(t)) out.push('furry, kemonomimi, animal ears, animal girl, anthro, animal person');
    // 인원수: 한 명인데 여럿 / 여럿인데 한 얼굴 복제
    const ones = (t.match(/\b1(girl|boy)\b/g) || []).length;
    if (ones === 1 && !/\b([2-9])(girls|boys|people|others?)\b|\bmultiple\b|\bcrowd\b/.test(t)) out.push('2girls, multiple girls, multiple boys, extra people, clone');
    else if (ones >= 2) out.push('same face, clone, twins, identical faces, mixed clothes');
    // 네 발 괴물이 진짜 개로 그려짐(뚝섬 사고: '개만 한 괴물' → 도베르만·리트리버). 진짜 개가 나오는 장면은 빼고 막아요
    if (/\b(monster|creature|beast|eyeless|faceless)\b/.test(t) && /\b(quadruped|four legs|on all fours|knee-high)\b/.test(t) && !/\b(1dog|poodle|puppy|pet dog)\b/.test(t)) out.push('real dog, doberman, labrador, retriever, dog collar, pet, cute animal');
    // 거꾸로·꺾인 자세, 몸 일부 크롭이 나오지 않게 (사람이 나오면 늘)
    if (/\b(1girl|1boy|2girls|2boys|girl|boy|man|woman|child|people|2people|3people)\b/.test(t)) out.push('upside down, bent over, head down, headstand, ass focus, butt focus, legs focus, upskirt, panties, crotch focus, body part focus');
    return out.join(', ');
  };
  const PERSON_TAG = /\b(\d+(girls?|boys?|men|women|people|persons?|others?)|workers?|staff|employees?|rescuers?|soldiers?|crowd|people|persons?|man|men|woman|women|boys?|girls?|1other|figures?|villagers?|onlookers?|citizens?|students?|police|officers?|children|child|kids?|elderly|old man)\b/i;
  // 서술 문장 정리: 영어 문장만, 너무 길면 자르고, 뒤집힘·꺾임 같은 나쁜 자세 말은 걸러요 (실험 기능)
  const cleanProse = (t) => String(t || '').replace(/[\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter((x) => x && /[A-Za-z]{3}/.test(x) && !/upside[- ]?down|bent over|head ?first|headstand/i.test(x)).slice(0, 5).join(' ').slice(0, 600);
  const repairShot = (sh, plainScene, cast) => {
    // 🧽 비유 정리: 비유 속 물건이 그림에 나오지 않게 ("like burning wet newspaper" → 괴물 대신 신문이 그려진 사고), 크기 비유 "dog-sized"는 진짜 개를 불러요 → 크기로 (동물을 장면 태그로 옮기는 아래 검사보다 먼저 해야 괴물이 '개'로 옮겨지지 않아요)
    const SIMILE = /,?\s*(?<![\w-])(?:like|as if|as though|resembling|reminiscent of)\b[^,.;()|]*/gi;
    const unSimile = (v) => String(v).replace(SIMILE, '').replace(/\bdog-sized\b/gi, 'knee-high, about one meter long').replace(/\(\s*:[\d.]+\)/g, '').replace(/,\s*,/g, ',').trim();
    for (const k of ['scene', 'outfit', 'appearance', 'focus', 'composition']) {
      if (sh[k] && typeof sh[k] === 'string') sh[k] = unSimile(sh[k]);
      if (Array.isArray(sh.others)) for (const o of sh.others) if (o && typeof o[k] === 'string') o[k] = unSimile(o[k]);
    }
    if (sh.prose) sh.prose = unSimile(sh.prose);
    const hasOthers = Array.isArray(sh.others) && sh.others.length;
    const nm = String(sh.who || '').trim();
    let thing = String(sh.subject || '') === 'thing';
    // 🐈 동물이 core의 주인공인데 중심 인물이 core 문장에 없으면(가까운 목록 인물이 끼어든 사고) 인물을 빼고 동물을 가운데에
    const ANIMAL_KO = /(고양이|냥이|길냥|강아지|멍멍|까마귀|비둘기|앵무|토끼|여우|다람쥐)/;
    const coreTxt = String(sh.core || '');
    let animalCore = false;
    if (ANIMAL_KO.test(coreTxt) && !hasOthers) {
      const wc = cast.find((c) => c.name === nm);
      const named = wc && [wc.name, ...(/^[가-힣]{3}$/.test(wc.name) ? [wc.name.slice(1)] : []), ...(wc.keys || [])].filter(Boolean).some((k) => coreTxt.includes(k));
      if (!named) { animalCore = true; thing = true; sh.who = ''; sh.appearance = ''; sh.outfit = ''; sh.form = ''; sh.held = null; }
    }
    // 인물이 핵심인데 who가 비었으면, 글에 먼저 나오는 목록 인물을 중심으로
    if (!nm && !thing && !hasOthers) {
      const hits = cast.map((c) => ({ c, i: Math.min(...[c.name, ...(/^[가-힣]{3}$/.test(c.name) ? [c.name.slice(1)] : []), ...(c.keys || [])].filter(Boolean).map((k) => { const at = plainScene.toLowerCase().indexOf(String(k).toLowerCase()); return at < 0 ? 1e9 : at; })) })).filter((y) => y.i < 1e9).sort((a, b2) => a.i - b2.i);
      if (hits.length) sh.who = hits[0].c.name;
    }
    // 사람이 안 나오는 그림: 사람 태그를 걷어내고 no humans + 사람 네거티브 (안 그러면 엉뚱한 얼굴이 끼어요)
    if (!String(sh.who || '').trim() && !hasOthers) {
      const keep = (t) => !PERSON_TAG.test(t) || /no humans/.test(t);
      sh.scene = String(sh.scene || '').split(',').map((t) => t.trim()).filter(Boolean).filter(keep).join(', ');
      sh.focus = String(sh.focus || '').split(',').map((t) => t.trim()).filter(Boolean).filter(keep).join(', ');
      sh.scene = 'no humans, ' + sh.scene.replace(/\b(solo|1girl|1boy|2boys|2girls)\b,?\s*/g, '');
      sh.negative = [sh.negative, animalCore ? '1girl, 1boy, person, human, solo focus, 6+boys, girl in cage, person in cage' : '1girl, 1boy, person, face, solo focus, 6+boys'].filter(Boolean).join(', ');
      if (animalCore && !/animal focus/.test(sh.scene)) sh.scene = 'animal focus, ' + sh.scene;
      sh.noHumans = true;
    }
    // 발밑·바닥이 핵심인데 상체·가까이 구도면 발밑이 잘려요 → 전신·위에서 내려다보기로 바꿔요
    if (/under (his|her|their) feet|underfoot|beneath|manhole|floor|ground/i.test(String(sh.focus || '')) && /cowboy shot|upper body|close-up|portrait|bust/i.test(String(sh.scene || ''))) {
      sh.scene = String(sh.scene).replace(/\b(cowboy shot|upper body|close-up|portrait|bust)\b,?\s*/gi, '') + ', full body, from above, high angle, looking down';
      sh.size = 'landscape';
    }
    // 동물이 others에 들어왔으면 사람 수가 늘어나 그림이 틀어져요 → 장면 태그로 옮겨요
    if (Array.isArray(sh.others)) {
      const ANIMAL = /\b(dog|puppy|poodle|cat|kitten|bird|crow|pigeon|horse|animal|fox|wolf|rabbit)\b/i; const HUMAN = /\b(boy|girl|man|woman|male|female|child|person|people|elderly|soldier|1other)\b/i;
      const pets = sh.others.filter((o) => o && ANIMAL.test(String(o.appearance || '')) && !HUMAN.test(String(o.appearance || '')));
      if (pets.length) {
        sh.others = sh.others.filter((o) => !pets.includes(o));
        sh.scene = [sh.scene, ...pets.map((o) => [o.appearance, o.outfit].filter(Boolean).join(', '))].filter(Boolean).join(', ');
        if (!sh.others.length) sh.composition = '';
      }
    }
    // 거꾸로·꺾인 자세, 몸 일부가 화면을 채우는 구도는 어떤 장면에서도 지워요 (물구나무처럼 머리가 박힌 사고)
    const BAD_POSE = /\b(upside[- ]?down|bent over|bending over|head down|head first|headstand|face[- ]?down|ass|butt|buttocks|hips? (focus|up)|legs? (up|focus)|thighs? focus|spread legs|upskirt|panties|(?<!long |thermal )underwear|crotch|body part focus)\b/i;
    let strippedPose = false;
    for (const k of ['scene', 'outfit', 'appearance', 'focus', 'composition']) {
      if (!sh[k] || typeof sh[k] !== 'string') continue;
      const kept = sh[k].split(',').map((x) => x.trim()).filter(Boolean).filter((x) => { if (BAD_POSE.test(x.replace(/^\(|:[\d.]+\)$/g, ''))) { strippedPose = true; return false; } return true; });
      sh[k] = kept.join(', ');
    }
    if (strippedPose && !thing) sh.scene = [sh.scene, 'full body, standing or sitting upright, from side, wide shot, face visible'].filter(Boolean).join(', ');
    sh.prose = proseOn() ? cleanProse(sh.prose) : '';
    sh.thing = thing;
    return sh;
  };
  // 검수가 준 고침 태그 정리: 말줄임(…)·사람 수/성별 태그·중복을 빼요 (사람 없는 그림에 "1girl"을 더해 소녀가 나온 사고)
  const cleanFix = (s, isNeg) => {
    const seen = new Set();
    return String(s || '').replace(/[…]+/g, ',').split(',').map((t) => t.trim()).filter(Boolean).filter((t) => {
      const k = t.toLowerCase().replace(/[()]/g, '').replace(/:[\d.]+$/, '');
      if (seen.has(k)) return false; seen.add(k);
      if (/^(solo|1person|\d+(girl|boy|girls|boys|people|other))$/i.test(k)) return !!isNeg && !/^(1girl|1boy|solo|1person)$/i.test(k);
      return t.split(' ').length <= 12;
    }).join(', ');
  };
  // ---------- 🔍 삽화 자동 검수 ----------
  // 그림이 나온 뒤 Claude가 그림을 직접 보고 장면 글과 맞는지(사람 수·손에 든 장비·핵심 대상·옷) 점검해요.
  // 어긋나면 이유를 반영해 딱 한 번만 다시 그려요. 글 답은 기다리지 않고, 삽화 쪽 뒤에서만 돌아요. 그림 한 장당 검수 1번(다시 그린 그림까지 최대 2번).
  const shotCtx = new WeakMap(); // 삽화 → { sh, cast, scene } (다시 그릴 때 써요. 저장은 안 해요)
  // 🧪 실험: 서술형(이름: 외형) 보강. 기본 꺼짐
  const proseOn = () => { const v = p.opts.illustProse; return v === undefined ? state.settings.illustProse !== false : !!v; };
  const proseOpt = () => h('div', { style: { margin: '4px 0' } },
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: proseOn(), onchange: async (e) => { p.opts.illustProse = e.target.checked; state.settings.illustProse = e.target.checked; saveSettings(); await playSave(p); } }), ' ✍️ 서술형 연출 보강 ("이름: 외형" 영어 문장을 태그 뒤에 덧붙여요 — 다인물·물/괴물 장면 찐빠가 줄어요. 기본 켜짐)'),
    h('p', { class: 'hint', style: { margin: '2px 0 0' } }, '꺼 두면 지금 방식 그대로예요. 켜면 사람+괴물이 한 몸이 되거나 두 사람이 섞이는 문제가 줄어드는지 시험하는 기능이에요. 그림당 AI 호출 횟수는 같아요.'));
  // NAI 봇은 검수를 기본으로 꺼요(그림당 AI 호출이 늘고 NAI는 다시 그리면 장수가 나가서). 이 이야기에서 직접 켠 경우에만 켜져요.
  const reviewOn = () => { if (isNaiBot()) return p.opts.illustReviewNai === true; const v = p.opts.illustReview; return v === undefined ? state.settings.illustReview !== false : !!v; };
  const reviewOpt = () => {
    const box = h('input', { type: 'checkbox', checked: reviewOn(), onchange: async (e) => {
      if (isNaiBot()) { p.opts.illustReviewNai = e.target.checked; await playSave(p); } else { p.opts.illustReview = e.target.checked; state.settings.illustReview = e.target.checked; saveSettings(); await playSave(p); }
      if (e.target.checked) { const v = await visionOk(true); if (!v.ok) toast('🔍 켰지만 지금은 못 써요: ' + v.why, 9000); }
    } });
    const stat = h('p', { class: 'hint', style: { margin: '2px 0 0' } }, '');
    const fix = h('div', {});
    const check = async () => {
      const v = await visionOk(true);
      stat.textContent = v.ok ? '✅ 연결 확인됐어요. 검수가 켜져 있으면 그림마다 자동으로 해요.' : '⚠️ ' + (v.old ? '지금 쓰는 연결 프로그램이 옛 버전이라 검수가 건너뛰어져요.' : v.why);
      fix.replaceChildren(...(v.old ? [
        h('p', { class: 'hint', style: { margin: '2px 0' } }, '폰(Termux)이면: 아래 버튼으로 복사 → Termux에 붙여넣고 엔터 → 끝나면 gongbang 다시 켜기 → 여기서 다시 확인. PC면 ⚙ 설정에서 연결 프로그램을 새로 받아 구독연결.bat 을 다시 켜세요.'),
        h('button', { class: 'btn small', onclick: () => navigator.clipboard.writeText(ai.TERMUX_UPDATE).then(() => toast('복사했어요. Termux에 붙여넣고 엔터!'), () => toast('복사를 못 했어요'))}, '📋 폰 업데이트 한 줄 복사')] : []));
    };
    return h('div', { style: { margin: '8px 0 4px' } },
      h('label', { class: 'chk' }, box, ' 🔍 삽화 자동 검수 (퀄리티 ↑, 그림당 약 10~25초 더, 어긋나면 한 번 다시 그려요)'),
      h('p', { class: 'hint', style: { margin: '2px 0 0' } }, '그림이 나오면 Claude가 그림을 보고 장면과 맞는지 확인해요(사람 수·손에 든 장비·핵심 대상·옷). 글 답은 안 기다려요. 그림당 AI 호출이 1번(다시 그리면 2번) 더 들어요. 내 구독(Claude Code) 연결과 새 연결 프로그램이 필요해요.'),
      h('button', { class: 'btn small', onclick: check }, '🔍 연결 확인'), stat, fix);
  };
  let visionMemo = null; let oldRelayNoted = false;
  const visionOk = async (fresh) => {
    if (!fresh && visionMemo && (visionMemo.r.ok || Date.now() - visionMemo.t < 60000)) return visionMemo.r;
    const r = await ai.visionCheck(state.settings); visionMemo = { r, t: Date.now() }; return r;
  };
  // 화면에는 더 맞는 한 장만 조용히 보여요. 검수 결과·다른 후보는 삽화를 열었을 때만 (숨긴 그림은 지우지 않고 '다른 후보'로 남아요)
  // 검수가 끝날 때까지는 그림을 화면에 내보내지 않아요 (이미 본 그림이 바뀌거나 사라지는 일이 없게). 이 화면에서만 쓰는 임시 표시라 껐다 켜면 풀려요
  const holding = new Set(); const releaseIll0 = (x) => { holding.delete(x.id); };
  const holdIll = (x) => { holding.add(x.id); };
  const releaseIll = (x) => { if (x && holding.delete(x.id) && host.isConnected) { draw(); } };
  const illHidden = (x) => { if (holding.has(x.id)) return true; const r = x.review; if (!r) return false; if (x.redoOf) return !(r.state === 'fixed' || (r.state === 'still' && r.best)); return r.state === 'still' && r.best === false; };
  const illAlt = (x) => p.illust.find((q) => q.state === 'done' && (q.redoOf === x.id || q.id === x.redoOf));
  const reviewBadge = (x) => {
    return '';
    const r = x.review; if (!r) return '';
    const tip = (r.issues || []).map((i) => `· ${i.who ? i.who + ': ' : ''}${i.problem}`).join('\n');
    const mk = (cls, text) => h('div', { class: 'illrv ' + cls, 'data-rv': x.id, title: [r.seen && '본 것: ' + r.seen, tip].filter(Boolean).join('\n') }, text);
    if (r.state === 'check') return mk('spin', '그림을 검수하는 중');
    if (r.state === 'pass') return mk('ok', '🔍 검수 통과 · 장면과 맞아요');
    if (r.state === 'redo') return mk('spin warn', `🔍 어긋남: ${r.summary} — 한 번 다시 그리는 중`);
    if (r.state === 'redoing') return mk('spin', '🔍 검수 결과를 반영해 다시 그린 그림');
    if (r.state === 'fixed') return mk('ok', '🔍 검수 후 다시 그려서 고친 그림');
    if (r.state === 'still') return mk('warn', r.best ? '⚠️ 다시 그려도 아직 어긋나요 · 이 그림이 더 맞아요 ✓' : '⚠️ 아직 어긋나요 · 다른 한 장이 더 맞아요');
    if (r.state === 'redofail') return mk('warn', `🔍 어긋남: ${r.summary} (다시 그리지 못했어요: ${r.why || ''})`);
    if (r.state === 'skip') return mk('', `🔍 검수 건너뜀: ${r.why}`);
    if (r.state === 'error') return mk('', `🔍 검수 못 했어요: ${r.why}`);
    return '';
  };
  const rvRefresh = (x) => {
    const old = root.querySelector(`[data-rv="${x.id}"]`); const nb = reviewBadge(x);
    if (old) { if (nb) old.replaceWith(nb); else old.remove(); return; }
    const img = root.querySelector(`img[data-ill="${x.id}"]`); if (img && nb) img.after(nb);
  };
  // 검수에 알려 줄 "그려야 했던 것"
  const reviewBrief = (x, sh, cast, scene) => {
    const people = [sh, ...(Array.isArray(sh.others) ? sh.others : [])].map((o) => {
      const nm = String((o && o.who) || '').trim(); if (!nm) return null;
      const lk = (p.mem.looks || {})[nm] || {};
      const held = lk.held && (lk.held.ko || lk.held.tags);
      const gear = gearOf(nm).replace(/^\n가진 장비\(후보\): /, '');
      return `- ${nm}: 외형 ${clip(String(o.appearance || '(기본)'), 160)} / 옷·자세 ${clip(String(o.outfit || ''), 160)}${o.form ? ` / 모습 ${o.form}` : ''}\n  손에 든 것: ${held ? clip(String(lk.held.ko || '') + (lk.held.tags ? ` (${lk.held.tags})` : ''), 160) : '장면 글·옷 태그 기준(없으면 맨손)'}${gear ? `\n  가진 장비 후보: ${clip(gear, 200)}` : ''}`;
    }).filter(Boolean);
    return [`그림 설명: ${x.caption || sh.caption || ''}`, `등장 인물 수: ${people.length || 1}명`, people.join('\n'), sh.focus ? `핵심 대상(그림에 보여야 함): ${sh.focus}` : '', sh.composition ? `구도: ${sh.composition}` : '', sh.negative ? `나오면 안 되는 것: ${sh.negative}` : '', `\n그림이 그리는 장면 글:\n${clip(scene, 700)}`].filter(Boolean).join('\n');
  };
  const releaseIllOrig = (x) => { const o = x.redoOf && p.illust.find((q) => q.id === x.redoOf); if (o) releaseIll0(o); releaseIll(x); };
  const reviewShot = async (x, blob) => {
    const ctx = shotCtx.get(x); if (!ctx || x.duel || x.cancel) { releaseIll(x); return; }
    const redo = !!x.redoOf;
    let keep = false; // 처음 그림은 다시 그린 그림의 검수가 끝날 때까지 계속 숨겨 둬요
    const v = await visionOk();
    if (!v.ok) { x.review = { state: 'skip', why: v.why }; releaseIllOrig(x); if (!v.old || !oldRelayNoted) { if (v.old) oldRelayNoted = true; plog('🔍 검수 건너뜀: ' + v.why + (v.old ? ' (이 안내는 한 번만 보여요)' : '')); } if (host.isConnected) { rvRefresh(x); await playSave(p); } return; }
    x.review = { state: 'check' }; rvRefresh(x); status();
    plog(`🔍 그림 검수 중${x.caption ? ` — ${x.caption}` : ''}${redo ? ' (다시 그린 그림)' : ''}`);
    const t0 = Date.now();
    try {
      const small = await ib.shrinkImage(blob, 896);
      const type = (small.blob && small.blob.type) || 'image/jpeg';
      const b64 = b64u8(new Uint8Array(await small.blob.arrayBuffer()));
      const j = await ai.chatJson(state.settings, ai.PLAY_REVIEW_SYSTEM, reviewBrief(x, ctx.sh, ctx.cast, ctx.scene), { maxTokens: 900, images: [{ type, b64 }] });
      const issues = (Array.isArray(j.issues) ? j.issues : []).filter((i) => i && i.problem).slice(0, 4).map((i) => ({ kind: String(i.kind || ''), who: String(i.who || ''), problem: clip(String(i.problem), 140), fix_tags: clip(String(i.fix_tags || ''), 180), fix_negative: clip(String(i.fix_negative || ''), 180) }));
      const pass = j.pass === true && !issues.length;
      const rv = { score: Math.max(0, Math.min(10, Math.round(Number(j.score) || (pass ? 9 : 4)))), summary: clip(String(j.summary || (pass ? '장면과 맞아요' : '어긋난 곳이 있어요')), 140), seen: clip(String(j.seen || ''), 200), issues, comp: clip(String(j.fix_composition || ''), 200), sec: Math.round((Date.now() - t0) / 1000) };
      plog(`🔍 검수 ${pass ? '통과' : '어긋남'} (${rv.score}/10, ${rv.sec}초) — ${rv.summary}`);
      if (pass) {
        x.review = { ...rv, state: 'pass' };
        if (redo) await settleRedo(x, true);
      } else if (redo) { x.review = { ...rv, state: 'still' }; await settleRedo(x, false); }
      else { x.review = { ...rv, state: 'redo' }; rvRefresh(x); keep = true; await redoShot(x, ctx, rv); }
    } catch (e) {
      x.review = { state: 'error', why: e.stopped ? '멈췄어요' : (e.message || String(e)) };
      plog('🔍 검수 못 했어요: ' + x.review.why, 'error');
      keep = false;
    }
    if (!keep) releaseIllOrig(x);
    if (host.isConnected) { rvRefresh(x); await playSave(p); status(); }
  };
  // 어긋났으면 이유를 반영해 딱 한 번만 다시 그려요
  const redoShot = async (x, ctx, rv) => {
    const y = { id: crypto.randomUUID(), at: x.at, state: 'wait', caption: x.caption, who: x.who, anchor: x.anchor, t0: Date.now(), step: 0, stage: '검수 결과를 반영해 다시 그리는 중', redoOf: x.id, review: { state: 'redoing' } };
    p.illust.push(y); shotCtx.set(y, ctx);
    plog(`🎨 검수 결과를 반영해 다시 그려요 — ${rv.issues.map((i) => i.problem).join(' / ') || rv.summary}`);
    if (host.isConnected) { await draw(); status(); }
    const fix = { redo: true, tags: cleanFix(rv.issues.map((i) => i.fix_tags).filter(Boolean).join(', ')), negative: cleanFix(rv.issues.map((i) => i.fix_negative).filter(Boolean).join(', '), true), composition: rv.comp };
    await drawShot(y, ctx.sh, ctx.cast, true, fix); // 다 그리면 안에서 한 번 더 검수해요
    if (y.state !== 'done' && !y.redoDone) {
      p.illust = p.illust.filter((q) => q !== y);
      x.review = { ...x.review, state: 'redofail', why: y.cancel ? '취소했어요' : (y.error || '공방에서 그리지 못했어요') };
      releaseIll0(x);
      if (host.isConnected) { rvRefresh(x); await draw(); }
    }
  };
  // 다시 그린 그림 y의 검수가 끝난 뒤: 맞으면 틀린 처음 그림을 치우고, 또 틀리면 두 장 다 남기고 더 맞는 쪽을 표시해요
  const settleRedo = async (y, ok) => {
    const x = p.illust.find((q) => q.id === y.redoOf); y.redoDone = true;
    if (!x) return;
    releaseIll0(x); releaseIll0(y);
    if (ok) {
      y.review.state = 'fixed';
      p.illust = p.illust.filter((q) => q !== x); await db.setKv(illKey(x), null);
      plog('🔍 다시 그린 그림이 맞아서, 어긋났던 처음 그림은 치웠어요');
    } else {
      const better = (y.review.score || 0) >= ((x.review && x.review.score) || 0) ? y : x;
      x.review = { ...(x.review || {}), state: 'still', best: better === x }; y.review.best = better === y;
      plog(`🔍 다시 그려도 아직 어긋나요. 두 장 다 남기고 ${better === y ? '다시 그린 그림' : '처음 그림'}이 더 맞다고 표시했어요`);
    }
    if (host.isConnected) { await playSave(p); await draw(); }
  };
  const illustrate = async (idx, quiet, single) => {
    await podPull(!state.settings.podUrl); // 팟이 바뀌었으면 새 공방 주소를 받아 와요 (30초에 한 번만)
    if (!state.settings.podUrl && gb.forBot(state.settings, b).imageEngine !== 'nai') { if (!quiet) podSheet(() => illustrate(idx)); return; }
    const msgs = E.messages();
    if (idx == null) idx = msgs.length - 1;
    const scene = idx < 0 ? String(greeting() || '') : String((msgs[idx] || {}).data || '');
    if (!scene.trim()) return;
    // 같은 장면을 두 번 맡기지 않아요
    if (p.illust.some((y) => y.at === idx && y.state === 'wait')) { if (!quiet) toast('이 장면은 이미 그리는 중이에요'); return; }
    p.illust = p.illust.filter((y) => !(y.at === idx && y.state === 'error')); // 실패 카드는 새로 그리면 치워요
    const want = typeof single === 'number' ? single : single ? 1 : illN();
    const xs = Array.from({ length: want }, () => ({ id: crypto.randomUUID(), at: idx, state: 'wait', caption: '', who: '', t0: Date.now(), step: 0, stage: '어떤 장면을 그릴지 고르는 중' }));
    p.illust.push(...xs);
    plog(`🎨 삽화 ${want}장 시작: 어떤 순간을 그릴지 고르는 중`);
    await draw(); status();
    let shots = [], cast = [], plainSceneForReview = '';
    try {
      const before = msgs.slice(Math.max(0, idx - 2), Math.max(0, idx)).map((m) => clip(msgText(m, b, user), 500)).join('\n');
      const plainScene = scene.replace(BUZZ_RE, ' ').replace(/<[^>]+>/g, ' ');
      plainSceneForReview = plainScene;
      cast = castForIllust(plainScene + '\n' + before);
      shots = await directShots(plainScene, before, want, cast);
      if (!shots.length) throw new Error('그릴 장면을 못 골랐어요');
    } catch (e) {
      const why = e.stopped ? '멈췄어요' : (e.message || String(e));
      for (const x of xs) { x.state = 'error'; x.error = why; }
      // 실패 카드는 하나만 남겨요
      p.illust = p.illust.filter((y) => !xs.slice(1).includes(y));
      plog('🎨 삽화 실패: ' + why, 'error');
      if (!quiet) toast('🎨 ' + why, 7000);
    }
    // 고른 장면이 적으면 남는 자리는 치워요
    p.illust = p.illust.filter((y) => !xs.slice(Math.max(shots.length, 1)).includes(y));
    await Promise.all(xs.map(async (x, i) => {
      if (shots[i] && !x.cancel && x.state === 'wait') { shotCtx.set(x, { sh: shots[i], cast, scene: cut(plainSceneForReview, 900) }); await drawShot(x, shots[i], cast, quiet); }
    }));
    if (host.isConnected) { await playSave(p); await draw(); status(); }
  };
  // ---- 🔁 이어 그리기: 화면을 나갔다 오거나 연결이 끊겨도, 공방에 맡긴 그림은 번호로 다시 받아요 ----
  const driving = new Set(); // 이번 화면에서 지금 지켜보고 있는 그림
  const attach = async (x) => {
    if (x.attached || x.cancel || x.state !== 'wait') return;
    x.attached = true; x.beat = Date.now(); driving.add(x.id);
    illStage(x, 2, '삽화 이어서 그리는 중');
    if (host.isConnected) draw();
    try {
      for (let n = 0, miss = 0; ; n++) {
        if (n > 240) throw new Error('너무 오래 걸려서 멈췄어요');
        if (n) await new Promise((res) => setTimeout(res, 2500));
        if (x.cancel) return;
        if (!host.isConnected) { x.attached = false; return; } // 또 나갔어요: 다음에 다시 이어받아요
        x.beat = Date.now();
        let blob = null;
        try {
          if (x.mid) {
            const st = await gb.multiStatus(state.settings, x.mid); miss = 0;
            if (st.state === 'completed') { blob = await gb.multiImage(state.settings, x.mid); try { const small = await ib.shrinkImage(blob, 1600); if (small.blob && small.blob.size && small.blob.size < blob.size) blob = small.blob; } catch {} }
            else if (['error', 'gone', 'failed', 'cancelled'].includes(st.state)) throw Object.assign(new Error(st.error || '공방에서 그리지 못했어요 (공방이 바뀌었거나 작업이 사라졌어요)'), { final: true });
          } else {
            const st = await gb.jobStatus(state.settings, x.jid); miss = 0;
            const it = (st.items || [])[0];
            if (it && it.state === 'done') blob = await gb.fetchImage(state.settings, st.character || x.who || '장면', it);
            else if ((it && it.state === 'error') || ['error', 'cancelled'].includes(st.state)) throw Object.assign(new Error((it && it.error) || '공방에서 그리지 못했어요'), { final: true });
          }
        } catch (e) { if (e.final || ++miss > 4) throw e; continue; }
        if (blob) {
          await db.setKv(illKey(x), blob);
          x.state = 'done';
          plog(`🎨 삽화 이어받아 완성${x.caption ? ` — ${x.caption}` : ''}`);
          if (cloud.configured(state.settings)) cloud.playBlobPut(state.settings, p.id, 'ill:' + x.id, blob).catch((e) => console.warn('삽화 올리기 실패', e));
          break;
        }
      }
    } catch (e) {
      if (x.cancel) return;
      x.state = 'error'; x.error = e.message || String(e);
      plog('🎨 삽화 이어받기 실패: ' + x.error, 'error');
    }
    x.attached = false;
    if (host.isConnected) { await playSave(p); await draw(); status(); }
  };
  // 화면을 열 때(한 번)와 다시 보일 때: 멈춘 그림을 찾아 이어요. 번호가 없는 건(장면 고르는 중에 끊김) 같은 장면을 처음부터 다시 맡겨요
  let resumedOnce = false;
  const resumeIllust = (opening) => {
    if (!state.settings.podUrl && opening) { /* 공방 주소는 podPull 뒤에 확인해요 */ }
    const stale = (x) => x.state === 'wait' && !x.cancel && !x.attached && (opening ? !driving.has(x.id) : (Date.now() - (x.beat || 0) > 30000));
    for (const x of p.illust.filter((y) => stale(y) && (y.jid || y.mid))) attach(x);
    if (!opening) return;
    const lost = p.illust.filter((y) => y.state === 'wait' && !y.cancel && !y.jid && !y.mid && !driving.has(y.id));
    const ats = [...new Set(lost.filter((y) => !y.redoOf).map((y) => y.at))];
    p.illust = p.illust.filter((y) => !lost.includes(y));
    for (const at of ats) {
      const n = lost.filter((y) => y.at === at && !y.redoOf).length;
      plog(`🎨 끊겼던 삽화 ${n}장을 이어서 다시 시작해요`);
      illustrate(at, true, n);
    }
    if (lost.length) { playSave(p); draw(); }
  };
  const onShow = () => { if (!host.isConnected) { document.removeEventListener('visibilitychange', onShow); return; } if (document.visibilityState === 'visible') resumeIllust(false); };
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('online', () => { if (host.isConnected) resumeIllust(false); });
  // ✕ 취소: 그리던 것을 멈추고(공방에 맡긴 뒤면 공방 작업도 취소) 카드를 치워요
  const cancelIll = async (x, many) => {
    x.cancel = true;
    if (x.jid) gb.cancelJob(state.settings, x.jid).catch(() => {});
    p.illust = p.illust.filter((y) => y !== x);
    plog('🎨 삽화 취소' + (x.caption ? ` — ${x.caption}` : ''));
    if (!many) { await playSave(p); await draw(); status(); }
  };
  // ---- 🌱 시기별 모습: 이야기 속 시간이 흘러 자라거나 늙은 인물은, 그때 그 시기의 얼굴을 공방으로 한 장 그려 두고 이후 삽화의 기준으로 써요 ----
  const ageOf = (who) => { const a = who && ((p.mem.looks || {})[who.name] || {}).age; return a && a.tags ? a : {}; };
  const ageBlob = async (id) => {
    let blob = await db.getKv('playimg:' + id);
    if (!blob && cloud.configured(state.settings)) { try { blob = await cloud.playBlobGet(state.settings, p.id, 'ill:' + id); if (blob) await db.setKv('playimg:' + id, blob); } catch {} }
    return blob || null;
  };
  const agePending = new Map(), ageFail = new Map();
  // 그 인물의 지금 시기 얼굴({id, blob})을 돌려줘요. 없으면 그려요(공방이 켜져 있을 때만). 못 그리면 null → 원래 대표 그림을 써요
  // 이야기 속 시기가 카드에 정해 둔 ⏳ 시기와 같으면(이름·나이로 맞춰요) 그 시기의 그림·태그를 써요
  const cardStageOf = (who, a) => { if (!who || !who.t || !a || !a.label) return null; const n = normName(a.label); return stagesOf(who.t).find((x) => normName(x.label) === n || (x.age && normName(x.age) === n)) || null; };
  const ensureAge = (who) => {
    const a = ageOf(who);
    if (!a.tags) return Promise.resolve(null);
    const cs = cardStageOf(who, a);
    if (cs) { const sp = stagePics(b, who.t, cs); if (sp.face) return Promise.resolve({ id: 'stage-' + sp.face.id, blob: sp.face.blob }); }
    if (a.img) return ageBlob(a.img).then((blob) => (blob ? { id: a.img, blob } : null));
    const key = who.name + '|' + (a.label || '') + '|' + a.tags;
    if (agePending.has(key)) return agePending.get(key);
    if (!imgReady() || Date.now() - (ageFail.get(key) || 0) < 120000) return Promise.resolve(null);
    const job = (async () => {
      try {
        plog(`🌱 ${who.name}${a.label ? ` (${a.label})` : ''}의 새 모습을 그리는 중`); status();
        const lk = lookOfWho(who);
        const st = (p.mem.looks || {})[who.name] || {};
        // 원래 대표 그림은 참조하지 않아요: 약하게(0.15)만 참조해도 어린 모습 그대로 나와요 (실제 공방 시험).
        // 같은 시드 + 나이 태그에 힘을 실어 그리면 머리·특징은 이어지면서 나이가 바뀌어요
        const aged = (cs && cs.tags ? cs.tags : a.tags).split(',').map((t) => t.trim()).filter(Boolean).map((t) => (/^\(|:\d/.test(t) ? t : /years? old|adult|mature|elderly|old (man|woman)|teen|middle[- ]aged|aged|wrinkle|grey hair|gray hair|white hair/i.test(t) ? `(${t}:1.3)` : t)).join(', ');
        const r = await gb.startScene(gb.forBot(state.settings, b), { style: artStyleOf(b, 'portrait'), character: who.name, appearance: [aged, st.perm && st.perm.tags].filter(Boolean).join(', '), outfitTags: (st.outfit && st.outfit.tags) || 'casual clothes', prompt: 'upper body, looking at viewer, (face visible:1.2), simple background, white background', size: 'portrait', seed: Number.isInteger(lk.seed) ? lk.seed : null, meta: { bot: b.name, play: p.title, age: a.label || '' } });
        const jid = r.id || (r.job && r.job.id);
        if (!jid) throw new Error('공방이 작업 번호를 안 줬어요');
        for (let n = 0; ; n++) {
          if (n > 100) throw new Error('너무 오래 걸려요');
          await new Promise((res) => setTimeout(res, 4000));
          const js = await gb.jobStatus(state.settings, jid); const it = (js.items || [])[0];
          if (it && it.state === 'done') {
            const blob = await gb.fetchImage(state.settings, js.character || who.name, it);
            const id = 'age-' + crypto.randomUUID();
            await db.setKv('playimg:' + id, blob);
            if (cloud.configured(state.settings)) cloud.playBlobPut(state.settings, p.id, 'ill:' + id, blob).catch((e) => console.warn('시기 그림 올리기 실패', e));
            const cur = ageOf(who);
            if (cur.tags === a.tags) { cur.img = id; await playSave(p); }
            // 카드의 ⏳ 시기 그림이 아직 없었으면 봇에도 넣어요 → 카드에서도 이 시기 얼굴이 보여요
            if (cs && who.t && !stagePics(b, who.t, cs).face) {
              const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
              b.images.push({ id: crypto.randomUUID(), kind: 'other', name: `${who.name}_${cs.label}_얼굴`, ext, blob, who: who.name, main: false, era: '', stage: cs.id, outfit: cs.label, shot: 'face' });
              touch();
              plog(`⏳ ${who.name} 카드의 "${cs.label}" 시기 그림으로도 넣었어요`);
            }
            plog(`🌱 ${who.name}${a.label ? ` (${a.label})` : ''}의 새 모습 완성. 이제 삽화가 이 모습을 따라가요`);
            if (host.isConnected) status();
            return { id, blob };
          }
          if (js.state === 'failed' || js.state === 'error' || js.state === 'cancelled' || (it && (it.state === 'failed' || it.state === 'error'))) throw new Error((it && it.error) || js.error || '공방에서 그리지 못했어요');
        }
      } catch (e) { ageFail.set(key, Date.now()); plog(`🌱 ${who.name}의 새 모습을 못 그렸어요: ${e.message || e}`, 'error'); return null; }
      finally { agePending.delete(key); }
    })();
    agePending.set(key, job);
    return job;
  };
  // 기록이 끝난 뒤: 새 시기가 생긴 인물이 있으면 미리 그려 둬요 (삽화를 꺼 뒀으면 안 그려요)
  const agesAfterRecord = () => {
    if (p.opts.illust === 'off' || !imgReady()) return;
    for (const [name, lk] of Object.entries(p.mem.looks || {})) {
      if (!lk || !lk.age || !lk.age.tags || lk.age.img) continue;
      const t = b.lore.find((l) => !groupIdOf(l) && kindOf(l) === 'person' && l.name === name);
      if (t || name === b.name) ensureAge({ name, t: t || null });
      else if (p.dex.look[name] && p.dex.look[name].appearance) ensureAge({ name, t: null, dex: p.dex.look[name] });
    }
  };
  // ---- 여러 인물이 함께 나오는 그림: 공방 '삽화' 통로로 인물마다 영역과 대표 그림을 따로 써요 (얼굴·옷이 안 섞이게) ----
  const sceneId = (t) => { let hh = 2166136261; for (const ch of String(t)) { hh ^= ch.codePointAt(0); hh = Math.imul(hh, 16777619) >>> 0; } return hh.toString(36); };
  const sceneBot = 'GB_' + String(b.id || 'bot').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
  const formRefOf = (who, form) => {
    const formName = normName(String(form || '').replace(/^\[|\]$/g, ''));
    const imgs = who && !who.dex && formName ? (b.images || []).filter((im) => im.blob && im.blob.size > 0 && (who.t ? im.who === who.name && !im.main && !im.stage : !!im.main || !im.who) && im.outfit && /^(전투|변신)/.test(im.outfit) && (normName(im.outfit) === formName || normName(im.outfit).includes(formName) || formName.includes(normName(im.outfit)))) : [];
    return imgs.find((im) => im.shot === 'face') || imgs[0] || null;
  };
  // 그 인물(그 모습)을 공방에 등록해요. 대표 그림이나 태그가 바뀌었을 때만 다시 올려요.
  const sceneRegister = async (who, form, tags, outfit) => {
    const fr = formRefOf(who, form);
    const ar = fr ? null : await ensureAge(who);
    const img = fr || ar || (who.dex ? await dexImg(who) : (faceRef(b, who.name, { main: !who.t }) || (b.images || []).find((im) => im.blob && im.blob.size > 0 && (who.t ? im.who === who.name && !im.stage : !!im.main))));
    const name = 'P' + sceneId(who.name) + (fr ? '_' + sceneId(fr.outfit) : ar ? '_a' + sceneId(ar.id) : '');
    const sig = [img ? img.id : '', tags, outfit].join('|');
    const key = 'gbscene:' + sceneId(state.settings.podUrl || '') + ':' + sceneBot;
    const done = (await db.getKv(key)) || {};
    if (done[name] !== sig) {
      const body = { bot: sceneBot, name, tags, outfit, aliases: [who.name] };
      if (img) { const small = await ib.shrinkImage(img.blob, 1024); body.image = { b64: b64u8(new Uint8Array(await small.blob.arrayBuffer())), ext: small.ext }; }
      await gb.sceneCharacter(gb.forBot(state.settings, b), body);
      done[name] = sig; await db.setKv(key, done);
    }
    return { name, hasRef: !!img, form: fr ? fr.outfit : '' };
  };
  const SKETCH_TAGS = 'anime style, (sketchy lineart:1.1), loose lines, thin lines, (painterly:1.3), (soft painted shading:1.2), visible brush strokes, (muted colors:1.1), matte colors';
  // 칸마다 도감식 흰 배경 태그가 새면 한 사람만 흰 사각형에 붙은 것처럼 나와요
  const noWhiteBg = (s) => String(s || '').split(',').map((z) => z.trim()).filter((z) => z && !/^\(?(white|simple|plain|grey|gray) background|^\(?(isolated|transparent) background|^\(?standing figure|^\(?full body on white/i.test(z)).join(', ');
  const drawMulti = async (x, sh, cast, quiet, fix) => {
    // 인물 목록에 없는 엑스트라(다친 군인·환자·아이 등)도 appearance가 있으면 한 사람으로 그려요. 적어도 한 명은 목록의 인물이어야 해요
    const people = [sh, ...(Array.isArray(sh.others) ? sh.others : [])].map((o) => { const nm = String((o && o.who) || '').trim(); const who = cast.find((c) => c.name === nm); return who ? { o, who } : (o !== sh && nm && String(o.appearance || '').trim() ? { o, who: { name: nm, t: null, extra: true } } : { o, who: null }); }).filter((y) => y.who).filter((y, i, all) => all.findIndex((z) => z.who.name === y.who.name) === i).slice(0, 3);
    if (people.length < 2 || !people.some((y) => !y.who.extra) || !(await gb.supportsMulti(gb.forBot(state.settings, b)))) return false;
    x.who = people.map((y) => y.who.name).join(', '); x.caption = String(sh.caption || '').trim(); x.anchor = String(sh.anchor || '').trim().slice(0, 60); x.multi = people.length;
    illStage(x, 1, `인물 ${people.length}명을 공방에 알려 주는 중`);
    const chars = [];
    for (const { o, who } of people) {
      if (who.extra) { // 엑스트라: 대표 그림 없이 태그만 등록
        const app = String(o.appearance || '').trim(); const fit = String(o.outfit || '').trim();
        const name = 'X' + sceneId(who.name + '|' + app);
        const key = 'gbscene:' + sceneId(state.settings.podUrl || '') + ':' + sceneBot; const done = (await db.getKv(key)) || {}; const sig = app + '|' + fit;
        if (done[name] !== sig) { await gb.sceneCharacter(gb.forBot(state.settings, b), { bot: sceneBot, name, tags: app, outfit: fit, aliases: [who.name] }); done[name] = sig; await db.setKv(key, done); }
        const creature = /\b(monster|creature|beast|eyeless|claws?|fangs|tentacles?|demon)\b/i.test(app);
        chars.push({ name, prompt: [app, fit, creature ? '' : '(face visible:1.2)'].filter(Boolean).join(', '), ref: creature ? '' : 'face' });
        continue;
      }
      const lk = lookOfWho(who);
      const app = String(o.appearance || ageOf(who).tags || lk.appearance || '').trim(); const fit = String(o.outfit || ((lk.outfits || [])[0] || {}).tags || '').trim();
      const reg = await sceneRegister(who, o.form, String(ageOf(who).tags || lk.appearance || app), String(((lk.outfits || [])[0] || {}).tags || fit));
      if (!reg.hasRef) plog(`⚠️ ${who.name}: 얼굴 참조 그림이 없어서 얼굴이 흔들릴 수 있어요 (대표 그림을 먼저 만들어 두면 맞아요)`);
      chars.push({ name: reg.name, prompt: noWhiteBg([app, fit, '(face visible:1.2)'].filter(Boolean).join(', ')), ref: 'face' });
      if (reg.form) x.form = reg.form;
    }
    if (x.cancel) return true;
    const style = String(p.opts.illustStyle || artStyleOf(b, 'scene') || '');
    const n = people.length;
    const boys = chars.filter((c) => /\b1?boy\b|\bmale\b/.test(c.prompt) && !/\b1?girl\b/.test(c.prompt)).length; const girls = chars.filter((c) => /\b1?girl\b|\bfemale\b/.test(c.prompt)).length;
    const headTag = boys + girls === n ? [boys && (boys > 1 ? `${boys}boys` : '1boy'), girls && (girls > 1 ? `${girls}girls` : '1girl')].filter(Boolean).join(', ') : (n === 2 ? '2people' : '3people');
    const scene = [/스케치|붓/.test(style) ? SKETCH_TAGS : 'anime style', headTag, String(sh.focus || '').trim(), String(sh.scene || ''), fix && fix.tags, 'cinematic lighting', /background|scenery/.test(String(sh.scene || '')) ? '' : 'detailed background, scenery'].filter(Boolean).join(', ') + (sh.prose ? '. ' + sh.prose : '');
    const composition = [String(sh.composition || '').trim(), fix && fix.composition, n === 2 ? '(both faces visible:1.3)' : '(all faces visible:1.3)', 'a gap between them', 'same room and same lighting for everyone, one continuous background behind all of them'].filter(Boolean).join(', ');
    x.tags = { appearance: chars.map((c) => c.prompt).join(' | '), outfit: '', scene: scene + ' / ' + composition };
    const r = await gb.startMulti(gb.forBot(state.settings, b), { bot: sceneBot, style_preset: style, scene, composition, supplement: '', negative: 'white background, simple background, split background, collage, panel border, cutout, white rectangle, bright white doorway, overexposed doorway, text, watermark, extra people, merged bodies, ' + gb.FRAME_NEGATIVE + (autoNeg(chars.map((c) => c.prompt).join(' '), scene) ? ', ' + autoNeg(chars.map((c) => c.prompt).join(' '), scene) : '') + (sh && sh.negative ? ', ' + String(sh.negative).replace(/[\n]/g, ' ').slice(0, 160) : '') + (fix && fix.negative ? ', ' + fix.negative : ''), characters: chars });
    x.mid = r.id; x.beat = Date.now(); driving.add(x.id);
    await playSave(p);
    illStage(x, 2, '공방 대기 줄에서 차례를 기다리는 중');
    for (let k = 0, miss = 0; ; k++) {
      if (k > 240) throw new Error('너무 오래 걸려서 멈췄어요');
      await new Promise((res) => setTimeout(res, 2500));
      if (x.cancel) return true;
      if (x.attached) return true;
      if (!host.isConnected) return true;
      x.beat = Date.now();
      let st;
      try { st = await gb.multiStatus(state.settings, r.id); miss = 0; } catch (e) { if (++miss > 4) throw e; continue; } // 잠깐 끊긴 건 넘어가요
      if (st.state === 'completed') {
        illStage(x, 3, '다 그렸어요. 그림을 받는 중');
        let blob = await gb.multiImage(state.settings, r.id);
        try { const small = await ib.shrinkImage(blob, 1600); if (small.blob && small.blob.size && small.blob.size < blob.size) blob = small.blob; } catch {}
        await db.setKv(illKey(x), blob);
        x.state = 'done';
        plog(`🎨 삽화 완성(인물 ${n}명) · ${Math.round((Date.now() - x.t0) / 1000)}초${x.caption ? ` — ${x.caption}` : ''}`);
        if (cloud.configured(state.settings)) cloud.playBlobPut(state.settings, p.id, 'ill:' + x.id, blob).catch((e) => console.warn('삽화 올리기 실패', e));
        return blob;
      }
      if (['error', 'gone', 'failed', 'cancelled'].includes(st.state)) throw new Error(st.error || '공방에서 그리지 못했어요');
      if (x.stage !== '공방에서 그리는 중' && !['queued', 'pending', 'waiting'].includes(st.state)) illStage(x, 2, '공방에서 그리는 중');
    }
  };
  // 검수할 그림은 검수가 끝날 때까지 화면에 안 내보내요 (reviewShot/settleRedo가 풀어 줘요)
  const drawShot = async (x, sh, cast, quiet, fix) => {
    const hold = !x.duel && shotCtx.get(x) && (reviewOn() || (fix && fix.redo));
    if (hold) { x.stage = '그림 검수하는 중'; holdIll(x); }
    try { await drawShot0(x, sh, cast, quiet, fix); }
    finally { if (hold && (x.state !== 'done' || x.cancel)) releaseIll(x); }
  };
  const drawShot0 = async (x, sh, cast, quiet, fix) => {
    let doneBlob = null;
    try {
      // 두세 명이 함께 나오는 그림이면 여러 인물 통로로. 통로가 없거나 실패하면 아래 한 사람 그림으로 이어 가요
      if (Array.isArray(sh.others) && sh.others.length && p.opts.illustMulti !== false) {
        let handled = false;
        try { handled = await drawMulti(x, sh, cast, quiet, fix); }
        catch (e) { if (x.cancel) return; plog('🎨 여러 인물 그림 실패 → 한 사람 그림으로 다시: ' + (e.message || e), 'error'); x.multi = 0; x.state = 'wait'; }
        if (handled) { if (host.isConnected && !x.cancel) { await playSave(p); await draw(); status(); } if (handled instanceof Blob && x.state === 'done' && !x.cancel && (reviewOn() || (fix && fix.redo))) reviewShot(x, handled).catch((e) => console.warn('review', e)); return; }
      }
      const who = cast.find((c) => c.name === String(sh.who || '').trim());
      const lk = who ? (lookOfWho(who)) : {};
      x.who = who ? who.name : ''; x.caption = String(sh.caption || '').trim(); x.anchor = String(sh.anchor || '').trim().slice(0, 60);
      // 괴물·사물이 핵심이고 인물은 곁다리면: 인물 외형·옷 태그를 빼고 멀리 작게만 둬요 (인물 태그가 많으면 인물이 화면을 차지하고 핵심 대상이 작게 잘려요 — 실제 사고)
      const thingOnly = !!sh.thing && who && !(Array.isArray(sh.others) && sh.others.length);
      x.tags = { appearance: thingOnly ? '' : String(sh.appearance || ageOf(who).tags || lk.appearance || ''), outfit: thingOnly ? '' : String(sh.outfit || ''), scene: [String(sh.focus || '').trim(), String(sh.scene || '').trim(), thingOnly ? 'wide shot, tiny distant silhouette of a person standing far back in the street, small in frame' : '', fix && fix.tags].filter(Boolean).join(', ') + (sh.prose ? '. ' + sh.prose : '') };
      illStage(x, 1, '공방에 그림을 맡기는 중');
      // 대표 그림 참조: 얼굴·분위기를 대표 그림에 맞춰요 (공방이 지원하고, 그 인물의 대표 그림이 있을 때)
      let reference = null;
      try {
        // 전투·변신 모습으로 그릴 때는 그 모습의 그림(얼굴 우선)을 참조해요. 평소 대표 그림을 쓰면 투구·갑옷이 풀려 버려요 (실제 팟 시험)
        const formName = normName(String(sh.form || '').replace(/^\[|\]$/g, ''));
        const formImgs = who && !who.dex && formName ? (b.images || []).filter((im) => im.blob && im.blob.size > 0 && (who.t ? im.who === who.name && !im.main && !im.stage : !!im.main || !im.who) && im.outfit && /^(전투|변신)/.test(im.outfit) && (normName(im.outfit) === formName || normName(im.outfit).includes(formName) || formName.includes(normName(im.outfit)))) : [];
        const formRef = formImgs.find((im) => im.shot === 'face') || formImgs[0] || null;
        if (formRef) x.form = formRef.outfit;
        const refImg = formRef || (who && await ensureAge(who)) || (who && who.dex ? await dexImg(who) : who && typeof faceRef === 'function' ? faceRef(b, who.name, { main: !who.t }) : null);
        const naiCut = gb.forBot(state.settings, b).imageEngine === 'nai';
        const seenWho = (p.refSeen = p.refSeen || {}); const firstTime = !!who && !seenWho[who.name]; if (who) seenWho[who.name] = 1;
        if (refImg && refImg.blob && !(sh.thing && !(Array.isArray(sh.others) && sh.others.length)) && (!naiCut || nai.wantRef({ scene: x.tags.scene, focus: sh.focus }, { firstTime, thing: !!sh.thing })) && typeof gb.supportsReference === 'function' && await gb.supportsReference(gb.forBot(state.settings, b))) {
          const small = await ib.shrinkImage(refImg.blob, 1024);
          const u8 = new Uint8Array(await small.blob.arrayBuffer());
          // 장면 삽화는 참조를 조금 약하게(0.5): 얼굴·그림체는 대표 그림을 따르되, 대표 그림의 흰 배경·옷이 장면을 덮지 않게 (실제 팟 시험)
          reference = { b64: b64u8(u8), ext: small.ext, strength: sh.thing ? 0.3 : 0.5 };
          x.ref = true;
        }
      } catch (e) { console.warn('대표 그림 참조 준비 실패', e); }
      const r = await gb.startScene(gb.forBot(state.settings, b), { style: p.opts.illustStyle || artStyleOf(b, 'scene'), negative: [gb.FRAME_NEGATIVE, String(sh.negative || '').replace(/[\n]/g, ' ').slice(0, 160), fix && fix.negative, autoNeg(x.tags.appearance, x.tags.outfit, x.tags.scene)].filter(Boolean).join(', '), reference, character: who ? who.name : '장면', appearance: who ? x.tags.appearance : '', outfitTags: x.tags.outfit, prompt: x.tags.scene, size: sh.size === 'landscape' ? 'landscape' : 'portrait', seed: !fix && Number.isInteger(lk.seed) ? lk.seed : null, meta: { bot: b.name, play: p.title } });
      const jid = r.id || (r.job && r.job.id);
      x.jid = jid; x.beat = Date.now(); driving.add(x.id);
      await playSave(p); // 나갔다 와도 이어받을 수 있게 작업 번호를 저장해 둬요
      if (x.cancel) { gb.cancelJob(state.settings, jid).catch(() => {}); return; }
      if (!jid) throw new Error('공방이 작업 번호를 안 줬어요');
      const character = who ? who.name : '장면';
      illStage(x, 2, '공방 대기 줄에서 차례를 기다리는 중');
      for (let n = 0, miss = 0; ; n++) {
        if (n > 240) throw new Error('너무 오래 걸려서 멈췄어요');
        await new Promise((res) => setTimeout(res, 2500));
        if (x.cancel) return;
        if (x.attached) return; // 이어받기가 마무리해요
        if (!host.isConnected) return; // 나갔다 와도 이어받아요 (작업 번호는 저장돼 있어요)
        x.beat = Date.now();
        let st;
        try { st = await gb.jobStatus(state.settings, jid); miss = 0; } catch (e) { if (++miss > 4) throw e; continue; } // 잠깐 끊긴 건 넘어가요
        const it = (st.items || [])[0];
        if (x.stage !== '공방에서 그리는 중' && (st.state === 'running' || (it && it.state === 'running'))) illStage(x, 2, '공방에서 그리는 중');
        if (it && it.state === 'done') {
          illStage(x, 3, '다 그렸어요. 그림을 받는 중');
          const blob = await gb.fetchImage(state.settings, st.character || character, it);
          doneBlob = blob;
          await db.setKv(illKey(x), blob);
          x.state = 'done';
          plog(`🎨 삽화 완성 · ${Math.round((Date.now() - x.t0) / 1000)}초${x.caption ? ` — ${x.caption}` : ''}`);
          if (cloud.configured(state.settings)) cloud.playBlobPut(state.settings, p.id, 'ill:' + x.id, blob).catch((e) => cloudMark('bad', e.message));
          break;
        }
        if ((it && it.state === 'error') || ['error', 'cancelled'].includes(st.state)) throw new Error((it && it.error) || '공방에서 그리지 못했어요');
      }
    } catch (e) {
      if (x.cancel) return;
      x.state = 'error'; x.error = e.stopped ? '멈췄어요' : (e.message || String(e));
      plog('🎨 삽화 실패: ' + x.error, 'error');
      if (!quiet) toast('🎨 ' + x.error, 7000);
    }
    if (host.isConnected && !x.cancel) { await playSave(p); await draw(); status(); }
    if (doneBlob && x.state === 'done' && !x.cancel && (reviewOn() || (fix && fix.redo))) reviewShot(x, doneBlob).catch((e) => console.warn('review', e));
  };
  const illustSheet = async (x) => {
    const url = await illustUrl(x);
    const alt = illAlt(x); const altUrl = alt ? await illustUrl(alt) : '';
    const c = sheet('🎨 삽화', h('img', { src: url, style: { maxWidth: '100%', borderRadius: '12px', display: 'block', margin: '0 auto' } }),
      x.caption && h('p', { class: 'hint' }, x.caption),
      altUrl ? h('div', { style: { margin: '6px 0' } }, h('div', { class: 'hint' }, `다른 후보 (${illHidden(alt) ? '화면에는 안 보여요' : '화면에 보이는 그림'} · ${alt.review && alt.review.score != null ? alt.review.score + '/10' : '검수 전'})`), h('img', { src: altUrl, style: { width: '38%', borderRadius: '8px', cursor: 'pointer' }, onclick: () => { c(); illustSheet(alt); } })) : '',
      x.review && x.review.state !== 'check' ? h('div', { class: 'hint', style: { whiteSpace: 'pre-wrap' } }, [`🔍 검수: ${{ pass: '통과', redo: '어긋나서 다시 그림', redoing: '검수 후 다시 그린 그림', fixed: '다시 그려서 고침', still: '다시 그려도 어긋남', redofail: '어긋남(다시 못 그림)', skip: '건너뜀', error: '못 했어요' }[x.review.state] || ''}${x.review.score != null ? ` · ${x.review.score}/10` : ''}`, x.review.summary, x.review.seen && `AI가 본 것: ${x.review.seen}`, ...(x.review.issues || []).map((i) => `· ${i.who ? i.who + ': ' : ''}${i.problem}`), x.review.why].filter(Boolean).join('\n')) : '',
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
        h('button', { class: 'btn small', onclick: async () => { const blob = await db.getKv(illKey(x)); if (blob) download(blob, safeName(`${p.title}_${x.who || '장면'}_${x.at + 1}`) + '.png'); } }, '💾 저장'),
        h('button', { class: 'btn small ai', onclick: () => { c(); illustrate(x.at, false, true); } }, '↻ 이 장면 한 장 더 그리기'),
        h('button', { class: 'btn small danger', onclick: async () => { if (!confirm('이 삽화를 지울까요?')) return; p.illust = p.illust.filter((y) => y !== x); await db.setKv(illKey(x), null); await playSave(p); c(); draw(); } }, '지우기')),
      x.tags && h('details', { class: 'diff' }, h('summary', {}, '그림 태그 보기'), h('pre', {}, `외형: ${x.tags.appearance}\n옷·상태: ${x.tags.outfit}\n장면: ${x.tags.scene}`)));
  };
  const model = async (risuMsgs) => {
    const { system, turns } = risuToTurns(risuMsgs);
    return (await ai.chat(state.settings, system, turns, { maxTokens: 3000 })).trim() || '(빈 답)';
  };
  const auto = { on: false, n: 0, timer: 0 }; let autoEl = null;
  const run = async (text) => {
    if (busyNow) return;
    busyNow = true; send.disabled = true;
    ai.setTask('▶ 플레이 답 쓰는 중');
    const t0 = Date.now();
    pendInfo = { t0, stage: '옛 기억에서 관련된 일을 찾는 중' };
    if (text) p.alts = null;
    plog(text ? '✍️ 보냄. 답 쓰기 시작' : '✍️ 답 다시 쓰기 시작'); status();
    // 지금까지 대화는 확정 → 뒤에서 기록 시작 (이번 답은 앞 기록을 쓰고, 방금 대화는 원문으로 들어가요)
    // 사용량을 아끼려고 확정된 대화가 4개(두 번 주고받음) 쌓일 때마다 한 번에 기록해요
    if (text && E.messages().length - p.mem.recordedTo >= Math.min(12, Math.max(4, Number(p.opts.recordGap) || 4))) recordUpTo(E.messages().length);
    await draw('…');
    { const msgs = E.messages(); const last = msgs.filter((m) => m.role === 'char').slice(-1)[0];
      const qText = text || (msgs.filter((m) => m.role === 'user').slice(-1)[0] || {}).data || '';
      let pre = null; // 🧠 뜻으로 옛 기억 찾기 (보야지 키를 넣고 켠 경우만)
      if (emb.isOn(state.settings)) { try { pendInfo.stage = '뜻으로 옛 기억을 찾는 중'; const docs = recallDocs(p.mem, msgs, p.opts.keep, qText, b, user, warnSkip(p)); const sem = await emb.similar(state.settings, qText + (last ? '\n' + clip(last.data, 400) : ''), docs.map((d) => d.text), () => saveSettings()); if (sem.err) plog('🧠 뜻 검색 건너뜀: ' + sem.err, 'error'); else plog(`🧠 뜻이 가까운 옛 기억 ${sem.size}개 찾음`); pre = { docs, sem }; } catch (e) { plog('🧠 뜻 검색 실패: ' + (e.message || e), 'error'); } }
      E.setAppLore(PLAY_TAG, memLore(p.mem, recallOld(p.mem, msgs, p.opts.keep, qText, b, user, last ? clip(last.data, 1500) : '', warnSkip(p), pre), [...returnLore(p.mem, b, msgs, qText + '\n' + (last ? clip(last.data, 1500) : '')), ...scheduleLore(memNow(p.mem, msgs), b), ...clockLore(memNow(p.mem, msgs), b, qText + '\n' + (last ? clip(last.data, 1500) : '')), ...paceLore(), ...voiceLore(p.mem, b, (last ? String(last.data || '').replace(BUZZ_RE, ' ') : '') + '\n' + qText), ...castLore(p.mem, b, (last ? String(last.data || '').replace(BUZZ_RE, ' ') : '') + '\n' + qText, user), ...(buzzOn(b) ? newsLore(p.mem, msgs) : []), ...(readOf().fxDocs !== false ? [{ name: '🗄 문서함 표식 규칙', always: true, order: 843, content: DH_RULE }] : []), ...(readOf().fxProp !== false ? [{ name: '📜 소품 표식 규칙', always: true, order: 842, content: PROP_RULE }] : [])], (last ? String(last.data || '').replace(BUZZ_RE, ' ').slice(-1500) : '') + '\n' + qText)); }
    const goNow = (p.mem.bondEv || []).filter((e) => e.state === 'go');
    pendInfo.stage = '답을 쓰는 중';
    let failed = '';
    const len0 = E.messages().length;
    try { await E.send(text, model, p.opts.record ? p.opts.keep : 0, ''); } catch (e) { failed = e.message || String(e); toast(failed, 7000); }
    const al = E.lastAlert();
    // 리스 엔진의 오류 알림은 한 번 뜨면 그대로 남아 있어요. 새 답이 실제로 붙었으면(끝이 봇 답이고 말이 늘었으면) 예전 오류로 보고 넘어가요
    // (안 그러면 한 번 실패한 뒤로 모든 답이 '못 받음'으로 처리돼 오류 알림이 계속 뜨고, 다시 쓴 답 후보·경고·자동 이어쓰기가 멈췄어요)
    { const mmA = E.messages(); const got = mmA.length > len0 && mmA[mmA.length - 1].role === 'char';
      if (al && al.type === 'error' && !got) { failed = al.msg; toast('리스: ' + al.msg, 7000); } }
    { const mm0 = E.messages(); const lastM = mm0[mm0.length - 1];
      if (failed) plog('⚠️ 답을 못 받았어요: ' + failed, 'error');
      else plog(`✅ 답 받음 · ${Math.round((Date.now() - t0) / 1000)}초${lastM && lastM.role === 'char' ? ` · ${String(lastM.data || '').length}자` : ''}`); }
    pendInfo = null;
    { const mm1 = E.messages(); const li = mm1.length - 1; // 다시 쓴 답은 앞의 답들과 함께 두고 ‹ › 로 고를 수 있어요
      if (p.alts && p.alts.at === li && mm1[li] && mm1[li].role === 'char' && !failed) { p.alts.list.push(String(mm1[li].data || '')); if (p.alts.list.length > 8) p.alts.list.shift(); p.alts.cur = p.alts.list.length - 1; }
      else if (p.alts && (p.alts.at !== li || !mm1[li] || mm1[li].role !== 'char')) { if (p.alts.at === li + 1 && p.alts.list.length && failed) { const s0 = E.snapshot(); s0.message.push(p.alts.keep); E.restore(s0); p.alts.cur = p.alts.list.length - 1; } else p.alts = null; } }
    if (!failed) { const li2 = E.messages().length - 1; for (const e of goNow) if (e.state === 'go') { e.state = 'used'; e.usedAt = li2; } bondShow(); }
    applyMem(); // 이번 턴에만 넣은 옛 기억은 빼고 저장
    await persist();
    busyNow = false; send.disabled = false;
    { const m2 = E.messages(); fxLive = !failed && m2.length && m2[m2.length - 1].role === 'char' ? { idx: m2.length - 1, done: false } : null; }
    await draw(); status();
    if (fxLive) { fxLive.done = true; try { cutIns(fxLive.idx, String(E.messages()[fxLive.idx].data || '')); battleFx(fxLive.idx, String(E.messages()[fxLive.idx].data || '')); await playSave(p); } catch (e) { console.warn('컷인 실패', e); } }
    const mm = E.messages();
    if (!failed && mm.length && mm[mm.length - 1].role === 'char') { preloadBuzz(mm.length - 1); deadWarn(mm.length - 1, String(mm[mm.length - 1].data || '')); introSeen(mm.length - 1, String(mm[mm.length - 1].data || '')); schedWarn(String(mm[mm.length - 1].data || '')); }
    if (p.opts.illust !== 'off' && imgReady() && mm.length && mm[mm.length - 1].role === 'char' && !p.illust.some((y) => y.at === mm.length - 1)) { const pr = illustrate(mm.length - 1, true); auto.ill = pr; Promise.resolve(pr).catch(() => {}).finally(() => { if (auto.ill === pr) auto.ill = null; }); }
    if (auto.on && !failed) { const li = E.messages().length - 1; // 🤖 자율주행 중 ⚠️ 경고가 뜨면 사람이 없으니 한 번은 알아서 다시 써요 (또 뜨면 경고를 남긴 채 이어가요)
      if ((p.warns || []).some((w) => w.at === li && !w.ok) && auto.rr !== li) { auto.rr = li; plog('🤖 ⚠️ 경고가 떠서 이 답을 한 번 다시 써요'); return reroll(); } }
    if (auto.on) { if (failed) autoStop('답을 못 받아서 멈췄어요: ' + failed); else autoNext(); }
  };
  // 🤖 자율주행: 답이 끝나고 기록이 정리되면 잠시 뒤 "이야기 이어가기"를 알아서 보내요. 실패·직접 입력·멈추기·최대 턴이면 멈춰요
  const autoStop = (why) => { if (!auto.on) return; auto.on = false; clearTimeout(auto.timer); autoBtn(); status(); if (why) { toast('🤖 자율주행 멈춤 — ' + why, 6000); plog('🤖 자율주행 멈춤: ' + why + ` (자동 ${auto.n}턴)`); } };
  const autoNext = () => {
    clearTimeout(auto.timer);
    const max = Number(p.opts.autoMax) || 0;
    if (max && auto.n >= max) return autoStop(`정한 ${max}턴을 다 했어요`);
    const wait = Math.max(2, Number(p.opts.autoSec) || 8) * 1000;
    auto.timer = setTimeout(function tick() {
      if (!auto.on) return;
      if (!page.isConnected) { auto.on = false; return; }
      if (busyNow || recording) { auto.timer = setTimeout(tick, 1500); return; }
      // 삽화(검수 포함)가 다 나온 뒤에 다음 턴으로 가요. 실패·건너뜀이면 바로 풀리고, 15분 넘게 멈춰 있으면 그냥 이어가요
      if (auto.ill || p.illust.some((y) => y.state === 'wait' || holding.has(y.id))) { auto.since = auto.since || Date.now(); if (Date.now() - auto.since < 15 * 60 * 1000) { if (!auto.said) { auto.said = true; plog('🤖 삽화가 다 나오면 다음 턴으로 가요'); } auto.timer = setTimeout(tick, 1500); return; } plog('🤖 삽화가 15분째 안 끝나서 그냥 이어가요'); }
      auto.since = 0; auto.said = false;
      if (inp.value.trim()) return autoStop('직접 쓰고 있어서');
      auto.n++; autoBtn(); plog(`🤖 자율주행 ${auto.n}턴째`); run('이야기 이어가기');
    }, wait);
  };
  const autoBtn = () => { const bt = autoEl; if (!bt) return; bt.textContent = auto.on ? `⏹ 자동 이어쓰기 멈추기 (${auto.n}턴${Number(p.opts.autoMax) ? '/' + p.opts.autoMax : ''})` : '🤖 자동 이어쓰기'; bt.classList.toggle('primary', auto.on); bt.classList.toggle('running', auto.on); }; // 폰에선 이 버튼이 ☰ 더보기 안에 있고, 켜져 있는 동안만 아래 줄에 '멈추기'로 나와요
  // ⚠️ 경고를 답에 붙여 둬요. 다시 쓰지 않고 넘어가면 그 답은 옛 기억으로 꺼내지 않고, 기록할 때도 어긋난 부분을 사실로 적지 않아요
  // ✏️ 경고에 한마디: "정 씨는 구조돼서 돌아옴" / "다른 정 씨야" → 기억에 [정정]으로 넣고, 이 답은 의도한 장면으로 받아요
  const warnNote = async (idx, ws, note) => {
    await recQ;
    const names = [...new Set(ws.flatMap((w) => w.names || []))];
    for (const w of ws) { w.ok = true; w.note = note.slice(0, 120); }
    const found = FOUND_RE.test(note) && !/다른|딴|아니/.test(note);
    for (const n of names) {
      addFact({ name: n, keys: [n], line: note }, '[정정]');
      if (found) { // 돌아왔다고 적었으면 실종·사망 기록을 '찾음'으로 바꿔요
        const c = (p.mem.cast || {})[n]; if (c && GONE_RE.test(String(c.state || ''))) c.state = '돌아옴';
        for (const f of (p.mem.facts || []).filter((f) => f.kind === 'death' && (f.who || []).includes(n))) Object.assign(f, { kind: 'change', text: `${f.text} → ${note}`.slice(0, 120) });
      }
    }
    (p.mem.facts ||= []).push({ id: crypto.randomUUID(), kind: 'rule', text: `[작가 메모] ${note}`.slice(0, 120), who: names.slice(0, 4), at: idx, when: p.mem.when || '', src: 'user' });
    plog(`✏️ 기억에 넣었어요: ${note}`);
    if (p.mem.recordedTo > idx) { await rewindMem(idx); for (const n of names) addFact({ name: n, keys: [n], line: note }, '[정정]'); applyMem(); recordUpTo(E.messages().length); }
    applyMem(); await persist(); draw();
    toast('✏️ 기억에 넣었어요. 다음 답부터 이걸 따라요', 4000);
  };
  const addWarn = (at, kind, names, why, msg) => { p.warns ||= []; const w = p.warns.find((x) => x.at === at && x.kind === kind); if (w) Object.assign(w, { names, why, msg, ok: false }); else p.warns.push({ at, kind, names, why, msg, ok: false }); if (p.warns.length > 200) p.warns.splice(0, p.warns.length - 200); persist(); draw(); };
  // ⚠️ 기억에 사망·실종으로 적힌 인물이 새 답에 멀쩡히 나오면 알려 줘요 (AI 호출 없음. 회상·장례 같은 말이 가까이 있으면 건너뛰어요)
  const deadWarn = (idx, text) => {
    const clean = text.replace(/<gb-buzz>[\s\S]*?<\/gb-buzz>/g, ' ').split('\n').filter((l) => !/^\s*>/.test(l) && !/^\s*연결\s*[:：]/.test(l)).join('\n'); // '> 관찰 메모: 잃은 것: 민수…' 같은 정리 줄, '연결: 하린 소동 다음 날' 같은 이음 줄은 등장이 아니에요
    const skip = /잃은|잃었|희생|떠나보낸|빼앗긴|회상|기억|떠올|무덤|묘|장례|시신|유해|유골|영정|사진|죽은|죽었|사망|순직|전사|실종|세상을 떠|그리워|꿈|환영|유령|넋|이름|말했던|했었|였다던|안내문|추모|애도|명복|조문|분향|위패|헌화|합동|기일|제사|유품|유서|전단|찾습니다|행방|살아\s*(?:있|돌아|서|남)|무사|생존|발견|찾았|돌아왔|있었던|있었지|있었는데|있었을|있었으면|였었|쓰던|입던|앉던|타던|지키던|생전|고인|故|빈\s*자리|자리였|이제\s*(?:는\s*)?아무도|더\s*(?:는|이상)\s*(?:없|못)|그분의?\s|남긴|남기고 간/; // 실종 전단, 살아서 발견됨 같은 일부러 쓴 장면도 건너뛰어요
    const hits = [];
    const deadNames = new Set(deadNow(p.mem));
    // 따옴표 속 말("점장님이 문자로 불렀어요", "하린아!")은 남이 그 사람 얘기를 하거나 부르는 거예요. 죽은·사라진 사람이 직접 나오면 서술에 이름이 나와요
    const quoted = [...clean.matchAll(/["“][^"”\n]{0,600}["”]/g)].map((m) => [m.index, m.index + m[0].length]);
    const inQuote = (i) => quoted.some(([a, z]) => i > a && i < z);
    // 빈소·장례식 장면에서 죽은 사람 이름은 그 사람을 기리는 말이에요 (진짜 Claude 시험: 장례식 답마다 사망 경고가 떴어요)
    const funeral = /빈소|장례식|발인|영결|조문객|상주|영정|입관|화장터|납골/.test(clean);
    // 기록은 몇 답씩 늦어요: 바로 앞 답(아직 기록 전)에서 이미 찾은 실종자면 경고하지 않아요
    const since = E.messages().slice(Math.max(0, Math.min(p.mem.recordedTo || 0, idx - 8)), idx).filter((m) => m.role === 'char').map((m) => String(m.data || '')).join('\n');
    const prevU = (() => { const mm = E.messages(); const u = mm[idx - 1]; return u && u.role === 'user' ? String(u.data || '') : ''; })();
    const castOf = (n) => String(((p.mem.cast || {})[n] || {}).state || '');
    const missOnlyN = (n) => { const st = castOf(n); const df = (p.mem.facts || []).filter((f) => f.kind === 'death' && (f.who || []).includes(n)); return (/실종/.test(st) || df.some((f) => /실종/.test(f.text))) && !/사망|죽음|숨졌|숨짐|전사|순직/.test(st) && !df.some((f) => /사망|죽|숨졌|숨짐|전사|순직/.test(f.text)); };
    for (const name of deadNames) {
      if (name.length < 2) continue;
      const wk = p.mem.wiki.find((y) => y.name === name); const lo = b.lore.find((l) => l.name === name);
      // '정 씨'·'김 반장'처럼 성 + 호칭만인 이름은 같은 성의 다른 사람일 때가 많아서 경고에 쓰지 않아요
      const names = [...new Set([name, ...((wk && wk.keys) || []), ...((lo && lo.keys) || [])].map((k) => String(k || '').trim()).filter((k) => k.length >= 2 && !GENERIC_NAME.test(k) && !TITLE_ONLY.test(k)))];
      if (!names.length) continue;
      if (funeral && !missOnlyN(name)) continue;
      if (missOnlyN(name) && FOUND_RE.test(since) && names.some((nm) => since.includes(nm))) continue;
      if (names.some((nm) => prevU.includes(nm))) continue; // 내가 직접 그 사람을 불러낸 장면이면 의도한 거예요
      let bad = false;
      for (const nm of names) { let at = -1; while ((at = clean.indexOf(nm, at + 1)) >= 0) { if (at > 0 && /[가-힣]/.test(clean[at - 1])) continue; /* 더 긴 이름의 일부(박정훈 속 정훈)는 빼요 */ if (inQuote(at)) continue; if (/^\s?의\s?(?!(?:목소리|주먹|손|발|팔|얼굴|눈|몸|그림자|모습)[이가은는을를])[가-힣]/.test(clean.slice(at + nm.length, at + nm.length + 8))) continue; /* '오민규의 무전기'처럼 죽은 사람의 물건·자리를 가리키는 소유격은 그 사람이 나온 게 아니에요 (몸·목소리가 직접 움직이면 경고) */ if (KIN_AFTER.test(clean.slice(at + nm.length, at + nm.length + 8))) continue; /* '정씨 마누라'·'민규 어머니'처럼 가족을 가리키면 본인이 아니에요 */ if (!skip.test(clean.slice(Math.max(0, at - 30), at + nm.length + 30))) { bad = true; break; } } if (bad) break; }
      // 실종자가 다시 나오는 건 대개 '찾은 장면'이에요: 답 어디에든 찾음·재회·갇혀 있었음 같은 말이 있으면 경고하지 않아요
      if (bad && missOnlyN(name) && FOUND_RE.test(clean)) { plog(`🔎 실종으로 적힌 ${name}이(가) 다시 나왔어요. 찾은 장면으로 보고 기록할게요`); bad = false; }
      if (bad) hits.push(name);
    }
    if (hits.length) {
      const missOnly0 = hits.every(missOnlyN);
      addWarn(idx, 'dead', hits, `${hits.join(', ')}: 기억에는 ${missOnly0 ? '실종' : '사망·실종'}으로 적혀 있는데 #${idx + 1} 답에 멀쩡히 나옴`, `기억에는 ${hits.join(', ')}이(가) ${missOnly0 ? '실종' : '사망·실종'}인데 멀쩡히 나와요`);
      // 실종으로만 적힌 사람이 다시 나오는 건 '찾았다'는 장면일 수 있어요 → 말을 부드럽게
      const missOnly = missOnly0;
      plog(`⚠️ 기억에는 ${hits.join(', ')} 이(가) ${missOnly ? '실종' : '사망·실종'}으로 적혀 있는데 새 답에 나와요`, 'error');
      if (!auto.on) toast(missOnly ? `⚠️ 기억엔 "${hits[0]}"${hits.length > 1 ? ` 외 ${hits.length - 1}명` : ''}이(가) 실종으로 적혀 있어요. 찾은 장면이면 그대로 두고, 아니면 다시 써 보세요` : `⚠️ 기억엔 "${hits[0]}"${hits.length > 1 ? ` 외 ${hits.length - 1}명` : ''}이(가) 사망·실종으로 적혀 있어요. 회상이 아니면 다시 써 보세요`, 9000, ['다시 쓰기', () => reroll()]);
    }
  };
  // ⚠️ 일정 어긋남: 이야기 시간이 뒤로 갔거나, 아직 오지 않은 설정 일정이 먼저 일어난 듯하면 알려 줘요 (AI 호출 없음)
  // 🕰 시대 검사: 달력을 쓰는 봇인데 이야기 속 지금보다 한참 뒤의 연도(예: 2015년인데 "2027학년도 수능")가 나오면 알려요
  const eraMsgs = (text) => {
    const c = K.calOf(b); if (!c) return [];
    const day = K.parseWhen(p.mem.when).day || 0; const cur = K.ymdOf(c, day).y; const out = [];
    for (const m of String(text || '').matchAll(/(?<!\d)(19\d\d|20\d\d)\s*(학년도|년)/g)) {
      const y = +m[1]; if (y <= cur + 1) continue;
      if (/예정|계획|목표|오는|내년|후에|뒤에|전망|앞으로|까지|되면|미래|SF|예언/.test(text.slice(Math.max(0, m.index - 14), m.index + 16))) continue;
      out.push(`지금 이야기는 ${cur}년인데 "${m[0]}"이 나왔어요`); break;
    }
    return out;
  };
  const schedWarn = (text) => {
    const eraM = eraMsgs(text);
    const hd0 = [...String(text).matchAll(/\[시기\s*[:：]\s*D\s*\+\s*(\d+)/g)].map((m) => +m[1]);
    const today = dayOf(p.mem.when) ?? (hd0.length ? Math.min(...hd0) : null); // 첫 기록 전에도 답 머리의 [시기: D+n]으로 따져요
    if (today == null) { if (eraM.length) { plog('⚠️ 시대: ' + eraM.join(' / '), 'error'); toast('⚠️ ' + eraM[0] + '. 의도한 게 아니면 다시 써 보세요', 9000, ['다시 쓰기', () => reroll()]); } return; }
    const clean = text.replace(/<gb-buzz>[\s\S]*?<\/gb-buzz>/g, ' ');
    const msgs = [...eraM];
    const hdOnly = /\[시기\s*[:：][^\]]*D\s*\+\s*\d+/.test(clean); // 답 머리글에 날짜가 있으면 그 날짜만 봐요. 본문·대사 속 "D+1에 저를 지켜 준" 같은 지난 날 이야기는 시간이 뒤로 간 게 아니에요
    const body = hdOnly ? [...clean.matchAll(/\[시기\s*[:：][^\]]*\]/g)].map((m) => m[0]).join('\n') : clean.split('\n').filter((l) => !/^\s*>/.test(l)).join('\n'); // 관찰 메모·이레 정리(> 줄)의 "D+7~D+14" 같은 지난 기간은 빼요
    for (const m of body.matchAll(/D\s*\+\s*(\d+)(?!\d)(?!\s*[~\-–])/gi)) { const n = +m[1]; if (n < today && !/[~\-–]\s*$/.test(body.slice(Math.max(0, m.index - 3), m.index)) && !FLASH_RE.test(body.slice(Math.max(0, m.index - 30), m.index + 40))) { msgs.push(`이야기 시간이 뒤로 갔어요 (기억은 D+${today}인데 답에 D+${n})`); break; } }
    const low = clean.toLowerCase();
    for (const s of scheduleOf(b).filter((x) => x.day > today).slice(0, 12)) {
      if (new RegExp(`D\\s*\\+\\s*${s.day}\\b`, 'i').test(clean)) continue;
      const own = new Set(String(s.who).split(/[^가-힣A-Za-z0-9]+/).filter(Boolean));
      const toks = [...new Set(s.text.replace(/D\s*\+\s*\d+(?:\s*[~\-–]\s*\d+)?/gi, ' ').split(/[^가-힣A-Za-z0-9]+/).filter((t) => t.length >= 2 && !own.has(t)))];
      if (toks.length < 3) continue;
      const hit = toks.filter((t) => low.includes(t.toLowerCase()));
      if (hit.length >= Math.max(3, Math.ceil(toks.length * 0.7))) { msgs.push(`D+${s.day} 일정인 "${clip(s.text, 40)}"이 먼저 나온 듯해요 (지금은 D+${today})`); break; }
    }
    // 🚪 아직 등장할 날이 아닌 인물·괴물이 나왔는지 (이미 이야기에 나와 기억된 이름은 작가가 부른 것이니 건너뛰어요)
    { const hd = [...clean.matchAll(/\[시기\s*[:：]\s*D\s*\+\s*(\d+)/g)].map((m) => +m[1]); const dayNow = Math.max(today, ...hd);
      for (const a of arrivalsOf(b)) {
        if (a.day <= dayNow || (p.mem.cast || {})[a.name] || p.mem.wiki.some((w) => w.name === a.name)) continue;
        let bad = '';
        for (const k of a.keys) { let at = -1; while ((at = clean.indexOf(k, at + 1)) >= 0) { if (!RUMOR_RE.test(clean.slice(Math.max(0, at - 30), at + k.length + 30)) && !FLASH_RE.test(clean.slice(Math.max(0, at - 20), at + k.length + 20))) { bad = k; break; } } if (bad) break; }
        if (bad) { msgs.push(`"${bad}"은(는) 설정상 D+${a.day}에 처음 나오는데 지금은 D+${dayNow}이에요`); break; }
      } }
    if (msgs.length) { addWarn(E.messages().length - 1, 'sched', [], `#${E.messages().length} 답: ${msgs[0]}`, msgs[0]); plog('⚠️ 일정·시대: ' + msgs.join(' / '), 'error'); toast('⚠️ ' + msgs[0] + '. 의도한 게 아니면 다시 써 보세요', 9000, ['다시 쓰기', () => reroll()]); }
  };
  // 입력창을 비운 채 보내면 "이야기 이어가기"가 대신 보내져요
  const sendLabel = () => { send.textContent = inp.value.trim() ? '보내기' : '이어가기'; };
  inp.addEventListener('input', () => { sendLabel(); if (auto.on && inp.value.trim()) autoStop('직접 쓰기 시작해서'); }); sendLabel();
  // 📌 채팅에 "○○ 설정 추가해줘 / 기억해줘 / (OOC …)"라고 쓰면 이야기 답 대신 이 이야기의 기억에 넣어요 (이야기 속 행동이 섞여 있으면 그 부분만 보내요)
  const noteFromChat = async (t, auto = false) => {
    busyNow = true; send.disabled = true; info.replaceChildren(h('span', { class: 'spin' }), auto ? ' ✍️ 이어 쓰는 중…' : ' 📌 기억에 넣을 설정을 읽는 중…');
    let j = null;
    try { j = await ai.chatJson(state.settings, auto ? ai.PLAY_NOTE_AUTO_SYSTEM : ai.PLAY_NOTE_SYSTEM, [`이야기 위키에 이미 있는 문서: ${(p.mem.wiki || []).map((w) => w.name).slice(0, 80).join(', ') || '(없음)'}`, `봇 로어북의 이름들: ${b.lore.filter((l) => !groupIdOf(l) && l.name).map((l) => l.name).slice(0, 120).join(', ')}`, `사용자가 쓴 말:\n${t}`].join('\n\n'), { maxTokens: 2500 }); }
    catch (e) { plog('📌 설정 읽기 실패: ' + (e.message || e), 'error'); }
    busyNow = false; send.disabled = false; status();
    if (auto && (!j || String(j.intent || '').trim().toUpperCase() !== 'B' || !Array.isArray(j.items) || !j.items.some((x) => x && String(x.text || '').trim()))) return run(t); // 설정 지시가 아니면 그냥 이야기로
    const items = (j && Array.isArray(j.items) ? j.items : []).filter((x) => x && String(x.text || '').trim());
    const saved = []; const undo = [];
    if (j) for (const x of items) { if (x.type === 'pin' || auto && x.type !== 'doc') { const pn = addPin(p.mem, x.text, 'chat'); if (pn) { saved.push('📌 ' + clip(x.text, 30)); undo.push({ pin: pn.id }); } } else { const w = addUserDoc(p.mem, x); if (w) { saved.push(`📖 ${w.name}`); undo.push({ doc: w.id, name: w.name, chg: (p.mem.chg || []).slice(-1)[0] && p.mem.chg.slice(-1)[0].id }); } } }
    else { const pn = addPin(p.mem, t.replace(/^\s*(?:\(\(|\(?\s*OOC\s*[:：]?|📌)\s*/i, '').replace(/\)+\s*$/, ''), 'chat'); if (pn) { saved.push('📌 ' + clip(t, 30)); undo.push({ pin: pn.id }); } } // AI를 못 쓰면 말 그대로 고정해요
    const story = j && typeof j.story === 'string' ? j.story.trim() : '';
    if (saved.filter(Boolean).length) {
      const note = { t: Date.now(), text: t.slice(0, 600), saved: saved.filter(Boolean), at: E.messages().length + (auto ? 1 : 0), auto: !!auto }; (p.notes ||= []).push(note); if (p.notes.length > 100) p.notes.shift();
      const undoAll = async () => { for (const u of undo) { if (u.pin) p.mem.pins = (p.mem.pins || []).filter((x) => x.id !== u.pin); if (u.doc) { p.mem.wiki = (p.mem.wiki || []).filter((x) => x.id !== u.doc); p.mem.chg = (p.mem.chg || []).filter((x) => x.id !== u.chg); } } p.notes = (p.notes || []).filter((x) => x !== note); applyMem(); await persist(); await draw(); toast('↶ 되돌렸어요 (다음 답부터 빠져요)', 4000); };
      applyMem(); await persist(); if (!story && !auto) await draw();
      plog(`📌 이 이야기에 넣었어요: ${saved.filter(Boolean).join(', ')}`);
      toast(`✓ ${auto ? '반영됨' : ((j && j.confirm) || '이 이야기에 저장했어요')} · ${(auto && j && j.confirm) || saved.filter(Boolean).join(', ')}`, auto ? 6000 : 7000, ['되돌리기', undoAll]);
      if (auto) return run(t); // 말한 그대로 이야기로 보내요 → 📌 항상 기억에 들어 있어 다음 장면에 자연스럽게 나타나요
    } else if (!story) { if (!auto) toast('저장할 설정을 찾지 못했어요. 이야기로 보낼게요', 4000); return run(t); }
    if (story) run(story);
  };
  send.onclick = () => { if (busyNow) return; if (auto.on && !inp.value.trim()) return; autoStop(inp.value.trim() ? '직접 보내서' : ''); if (!inp.value.trim()) { const mm = E.messages(); if (mm.length && mm[mm.length - 1].role === 'user') return run(''); } /* 답을 못 받았거나 답만 지운 뒤(내 말로 끝남)엔 '이야기 이어가기'를 또 붙이지 않고 그 말의 답만 받아요 */ const t = inp.value.trim() || '이야기 이어가기'; inp.value = ''; sendLabel(); if (!/^\s*🎬/.test(t) && noteAsk(t)) return noteFromChat(t); if (p.opts.autoNote !== false && directiveLook(t)) return noteFromChat(t, true); run(t); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send.click(); });
  // ---------- 지우기·고쳐 보내기·다시 쓰기 (장기 기억도 같이 되돌려요) ----------
  const snapKey = 'playsnap:' + p.id; // 기록 전 기억 사본들 (이 기기에만 둬요)
  const pushSnap = async () => {
    const l = ((await db.getKv(snapKey)) || []).filter((x) => x.to < p.mem.recordedTo);
    l.push({ to: p.mem.recordedTo, mem: JSON.parse(JSON.stringify({ ...p.mem, prev: null })) });
    // 최근 12개는 모두, 더 오래된 것은 40번째 말마다 하나씩만 남겨요 (오래전 지점으로 되돌리거나 갈라 볼 때 써요)
    const old = l.slice(0, -12).filter((x, i, a) => !i || Math.floor(x.to / 40) !== Math.floor(a[i - 1].to / 40));
    while (old.length > 24) for (let i = old.length - 2; i > 0; i -= 2) old.splice(i, 1);
    await db.setKv(snapKey, [...old, ...l.slice(-12)]);
  };
  // 대화 n번째 이후가 바뀌었을 때: 그 뒤 내용으로 적은 기억을 버리고, n번째 이전까지만 알던 기억으로 되돌려요.
  // 되돌린 뒤 아직 안 적힌 대화는 다음 기록 때 다시 적혀요.
  const trimMem = (mem, n) => {
    mem.posters = (mem.posters || []).filter((x) => x.from == null || x.from < n);
    const ea = mem.eventAt || [];
    if (ea.length === mem.events.length) { const keepN = ea.filter((t) => t < n).length; mem.events = mem.events.slice(0, keepN); mem.eventAt = ea.slice(0, keepN); if (mem.eventWhen) mem.eventWhen = mem.eventWhen.slice(0, keepN); }
    for (const [k, c] of Object.entries(mem.cast || {})) if ((c.at || 0) > n) delete mem.cast[k];
    for (const [k, s] of Object.entries(mem.sites || {})) if ((s.first || s.at || 0) > n) delete mem.sites[k];
    for (const t of Object.values(mem.trail || {})) while (t.length && (t[t.length - 1].at || 0) > n) t.pop();
    for (const [k, r] of Object.entries(mem.rels || {})) { r.hist = (r.hist || []).filter((x) => (x.at || 0) <= n); const l = r.hist[r.hist.length - 1]; if (!l || !r.hist.some((x) => x.at > 0)) delete mem.rels[k]; else { r.label = l.label; r.at = l.at; } }
    for (const [k, r] of Object.entries(mem.bonds || {})) { r.hist = (r.hist || []).filter((x) => (x.at || 0) <= n); const l = r.hist[r.hist.length - 1]; if (!l) delete mem.bonds[k]; else { r.like = l.l; r.trust = l.t; r.low = Math.min(0, ...r.hist.map((x) => x.l)); } }
    if (mem.bondEv) mem.bondEv = mem.bondEv.filter((e) => (e.at || 0) <= n).map((e) => (e.state === 'used' && (e.usedAt || 0) >= n ? { ...e, state: 'new', usedAt: 0 } : e));
    for (const [k, io] of Object.entries(mem.itemOwn || {})) { io.log = (io.log || []).filter((x) => (x.at || 0) <= n); if (!io.log.length) delete mem.itemOwn[k]; }
    for (const [k, e] of Object.entries(mem.mastery || {})) { e.log = (e.log || []).filter((x) => (x.at || 0) <= n); if (!e.log.length) delete mem.mastery[k]; }
    mem.itemMoves = (mem.itemMoves || []).filter((x) => (x.at || 0) <= n);
    if (mem.chg) mem.chg = mem.chg.filter((c) => (c.at || 0) <= n);
    for (const [w, m] of Object.entries(mem.stat || {})) { for (const [k, hh] of Object.entries(m)) { m[k] = hh.filter((x) => (x.at || 0) <= n); if (!m[k].length) delete m[k]; } if (!Object.keys(m).length) delete mem.stat[w]; }
    mem.facts = (mem.facts || []).filter((f) => f.locked || f.src === 'user' || (f.at || 0) <= n).map((f) => (f.done && (f.doneAt || 0) > n) ? { ...f, done: '', doneAt: 0 } : f);
    mem.threads = (mem.threads || []).filter((t) => (t.at || 0) <= n).map((t) => (t.done && (t.doneAt || 0) > n) ? { ...t, done: false, doneAt: 0 } : t);
    // 기억 사본이 없는 기기(다른 기기에서 이어 하기·오래전으로 되돌리기)에선 '지금 시점·지금 상황'도 남은 사건에 맞춰요.
    // 전엔 D+15로 되돌려도 D+20 시점이 남아 '시간이 뒤로 갔어요' 경고와 틀린 앞날 일정이 나왔어요 (진짜 Claude 60턴 시험)
    const ew = (mem.eventWhen || []).slice(0, mem.events.length).filter(Boolean);
    if (ea.length === mem.events.length && mem.events.length) { if (ew.length) mem.when = ew[ew.length - 1]; mem.now = mem.events.slice(-4).map((e) => '- ' + e).join('\n'); }
    mem.recordedTo = n; mem.chapteredTo = Math.min(mem.chapteredTo || 0, mem.events.length);
  };
  const rewindMem = async (n) => {
    if (p.mem.recordedTo <= n) return true;
    const l = (await db.getKv(snapKey)) || [];
    const cand = l.filter((x) => x.to <= n);
    if (p.mem.prev && p.mem.prev.recordedTo <= n) cand.push({ to: p.mem.prev.recordedTo, mem: p.mem.prev });
    cand.sort((x, y) => x.to - y.to);
    const best = cand[cand.length - 1];
    await db.setKv(snapKey, l.filter((x) => x.to <= n && x !== best));
    if (best) {
      const keep = p.mem; // 손으로 잠근 문서·모습은 지키고 나머지만 되돌려요
      p.mem = JSON.parse(JSON.stringify({ ...best.mem, prev: null }));
      for (const w of keep.wiki.filter((x) => x.locked || x.pinned)) { const i = p.mem.wiki.findIndex((x) => x.id === w.id || x.name === w.name); if (i >= 0) p.mem.wiki[i] = w; else p.mem.wiki.push(w); }
      for (const [k, v] of Object.entries(keep.looks || {})) if (v && v.locked) (p.mem.looks ||= {})[k] = v;
      if ((keep.pins || []).length) p.mem.pins = keep.pins; if ((keep.intro || []).length) p.mem.intro = keep.intro; // 📌 작가가 고정한 기억은 대화를 되돌려도 남아요
      plog(`📖 기억을 ${best.to}번째 말 전으로 되돌렸어요 (바뀐 대화는 다시 기록해요)`);
      return true;
    }
    // 너무 오래전이라 사본이 없을 때: 그 뒤에 생긴 사건 줄만 빼고 알려요
    trimMem(p.mem, n);
    plog('📖 오래전 대화라 기억을 완전히 되돌리지 못했어요', 'error');
    toast('아주 오래전 대화를 바꿔서 기억을 다 되돌리지는 못했어요. ☰ 더보기 → 📖 이야기 기록에서 확인해 주세요', 9000);
    return false;
  };
  // 대화를 n개만 남기고 뒤를 지워요
  const cutTo = async (n) => {
    if (recording) { info.replaceChildren(h('span', { class: 'spin' }), ' 기록이 끝나길 기다리는 중…'); }
    await recQ;
    const s0 = E.snapshot();
    if (n >= s0.message.length) return;
    for (const x of p.illust.filter((y) => y.at >= n && y.state === 'wait')) { x.cancel = true; if (x.jid) gb.cancelJob(state.settings, x.jid).catch(() => {}); }
    for (const x of p.illust.filter((y) => y.at >= n && y.state === 'done')) db.setKv(illKey(x), null);
    p.illust = p.illust.filter((y) => y.at < n);
    for (const k of Object.keys(p.buzzViews || {})) if (Number(k.split(':')[0]) >= n) delete p.buzzViews[k];
    if (p.alts && p.alts.at >= n) p.alts = null;
    if (p.povs) p.povs = p.povs.filter((v) => v.at < n);
    if (p.warns) p.warns = p.warns.filter((w) => w.at < n);
    if (p.notes) p.notes = p.notes.filter((x) => x.at <= n); // 저장한 설정은 남고, 지운 대화 뒤의 ✓ 표시만 빼요
    s0.message = s0.message.slice(0, n); E.restore(s0);
    const evBack = new Set((p.mem.bondEv || []).filter((e) => e.state === 'used' && (e.usedAt || 0) >= n).map((e) => e.id)); // 지운 답에서 열렸던 관계 장면은 다시 '다음 답에서 열기'로 (다시 쓰면 그 장면을 다시 써요)
    await rewindMem(n); itemsUnwind(n);
    for (const e of p.mem.bondEv || []) if (evBack.has(e.id)) { e.state = 'go'; e.usedAt = 0; }
    applyMem();
  };
  const after = async () => { await persist(); await draw(); status(); };
  // ↻ 답 다시 쓰기 (맨 끝 답): 앞의 답은 남겨 두고 ‹ › 로 고를 수 있어요
  const reroll = async () => {
    const m = E.messages(); const li = m.length - 1;
    if (busyNow || li < 0) return;
    if (m[li].role !== 'char') return run(''); // 답이 없는 상태면 그냥 답을 받아요
    const full = E.snapshot().message[li];
    if (!p.alts || p.alts.at !== li) p.alts = { at: li, list: [String(m[li].data || '')], cur: 0 };
    const al = p.alts; al.keep = full;
    await cutTo(li); p.alts = al;
    await run('');
  };
  const pickAlt = async (k) => {
    const al = p.alts; const m = E.messages();
    if (busyNow || !al || al.at !== m.length - 1) return;
    k = (k + al.list.length) % al.list.length;
    if (k === al.cur) return;
    await recQ;
    const s0 = E.snapshot(); s0.message[al.at].data = al.list[k]; E.restore(s0);
    for (const x of p.illust.filter((y) => y.at === al.at)) { x.cancel = true; if (x.jid) gb.cancelJob(state.settings, x.jid).catch(() => {}); if (x.state === 'done') db.setKv(illKey(x), null); }
    p.illust = p.illust.filter((y) => y.at !== al.at);
    if (p.warns) p.warns = p.warns.filter((w) => w.at !== al.at);
    al.cur = k;
    await rewindMem(al.at); applyMem();
    await after();
  };
  const undoLast = async () => {
    const m = E.messages();
    if (!m.length || busyNow) return;
    if (!confirm('마지막 주고받은 말을 지울까요?')) return;
    let n = m.length;
    if (m[n - 1].role === 'char') n--;
    if (n > 0 && m[n - 1].role === 'user') n--;
    await cutTo(n); await after();
  };
  // ---------- 🔀 갈림길: 이야기의 한 지점까지를 새 이야기로 떼어 "다른 선택"을 해 봐요. 원래 이야기는 그대로 남아요 ----------
  const forkRoot = () => (p.fork && p.fork.root) || p.id;
  const forkAt = async (n, draft) => {
    if (busyNow) return toast('답을 쓰는 중이에요. 끝난 뒤에 해 주세요');
    await recQ; await persist();
    const total = p.snap.message.length; n = Math.max(0, Math.min(n, total));
    // 기억: 그 지점까지만 아는 기억으로 (지우기와 같은 규칙. 지금 이야기의 기억은 건드리지 않아요)
    let mem, exact = true;
    if ((p.mem.recordedTo || 0) <= n) mem = { ...p.mem, prev: null };
    else {
      const cand = ((await db.getKv(snapKey)) || []).filter((x) => x.to <= n);
      if (p.mem.prev && p.mem.prev.recordedTo <= n) cand.push({ to: p.mem.prev.recordedTo, mem: p.mem.prev });
      cand.sort((x, y) => x.to - y.to);
      const best = cand[cand.length - 1];
      if (best) mem = { ...best.mem, prev: null };
      else { mem = JSON.parse(JSON.stringify({ ...p.mem, prev: null })); trimMem(mem, n); exact = false; }
    }
    mem = JSON.parse(JSON.stringify(mem));
    const fam = b.story ? (await storiesOf(b.story.of)).filter((x) => (x.story.root || x.id) === (b.story.root || b.id) && x.id !== (b.story.root || b.id)).length : (await playList(b.id)).filter((x) => x.fork && x.fork.root === forkRoot()).length;
    // 📖 이야기 봇이면 갈림길도 봇을 복사해서 따로 가요 (카드·티어를 한쪽에서 고쳐도 다른 쪽은 그대로)
    let sb2 = null;
    if (b.story) {
      await saveNow();
      sb2 = makeStoryBot(b, `${p.title.replace(/ · 갈림길 \d+$/, '')} · 갈림길 ${fam + 1}`, { root: b.story.root || b.id, from: b.id, fromTitle: b.story.title, at: n });
    }
    const q = { id: crypto.randomUUID(), botId: sb2 ? sb2.id : b.id, title: `${p.title.replace(/ · 갈림길 \d+$/, '')} · 갈림길 ${fam + 1}`, created: Date.now(),
      snap: { ...JSON.parse(JSON.stringify(p.snap)), message: JSON.parse(JSON.stringify(p.snap.message.slice(0, n))) },
      mem, opts: JSON.parse(JSON.stringify(p.opts)), illust: [], buzzViews: {},
      fork: { root: forkRoot(), from: p.id, fromTitle: p.title, at: n, when: mem.when || '' }, ...(Array.isArray(p.loreSeen) ? { loreSeen: [...p.loreSeen] } : {}), notes: (p.notes || []).filter((x) => x.at <= n) };
    if ((p.mem.pins || []).length) mem.pins = JSON.parse(JSON.stringify(p.mem.pins)); // 📌 고정한 기억은 갈림길에도 그대로
    for (const [k, v] of Object.entries(p.buzzViews || {})) if (Number(k.split(':')[0]) < n) q.buzzViews[k] = v;
    if (p.warns) q.warns = JSON.parse(JSON.stringify(p.warns.filter((w) => w.at < n))); // ⚠️ 경고·✓ 의도한 장면 표시도 같이
    // 삽화도 그 지점까지 복사해요 (한쪽에서 지워도 다른 쪽 그림은 남게 새 이름으로)
    const copies = [];
    for (const x of p.illust.filter((y) => y.at < n && y.state === 'done')) {
      const nx = { ...JSON.parse(JSON.stringify(x)), id: crypto.randomUUID() }; delete nx.jid; delete nx.mid; delete nx.cancel;
      q.illust.push(nx); copies.push([x.id, nx.id]);
    }
    for (const lk of Object.values(mem.looks || {})) for (const a of [lk && lk.age, ...((lk && lk.ages) || [])]) if (a && a.img) copies.push([a.img, a.img]);
    for (const [from, to] of copies) { if (from === to) continue; const blob = await db.getKv('playimg:' + from); if (blob) await db.setKv('playimg:' + to, blob); }
    if (sb2) { sb2.story.playId = q.id; await db.putBot(sb2); cloudPushSoon(sb2.id); }
    await playSave(q);
    if (cloud.configured(state.settings)) (async () => { // 다른 기기에서도 보이게 그림을 차례로 올려요
      for (const [from, to] of copies) {
        try { let blob = await db.getKv('playimg:' + to); if (!blob) { blob = await cloud.playBlobGet(state.settings, p.id, 'ill:' + from); if (blob) await db.setKv('playimg:' + to, blob); } if (blob) await cloud.playBlobPut(state.settings, q.id, 'ill:' + to, blob); } catch (e) { console.warn('갈림길 그림 올리기 실패', e); }
      }
    })();
    closeMe();
    if (sb2) await openBot(sb2.id);
    await playScreen(q);
    if (draft) { const ta = document.querySelector('.playpage textarea'); if (ta) { ta.value = draft; ta.dispatchEvent(new Event('input')); } }
    toast(exact ? '🔀 갈림길을 만들었어요. 여기서 다른 선택을 해 보세요. 원래 이야기는 그대로 있어요 (☰ 더보기 → 🔀 갈림길)' : '🔀 갈림길을 만들었어요. 아주 오래전 지점이라 기억에 그 뒤의 일이 조금 남아 있을 수 있어요. 📖 이야기 기록에서 확인해 주세요', 9000);
  };
  const forkSheet = async () => {
    await recQ;
    const root = forkRoot();
    let list = (await playList(b.id)).filter((x) => x.id === root || (x.fork && x.fork.root === root));
    if (b.story) { // 📖 이야기 봇은 갈래마다 봇이 따로라서, 같은 뿌리의 이야기 봇들의 이야기를 모아요
      list = []; const rt = b.story.root || b.id;
      for (const sx of (await storiesOf(b.story.of)).filter((x) => (x.story.root || x.id) === rt || x.id === rt)) { const pl = (await playList(sx.id)).filter((y) => !y.deleted)[0]; if (pl) list.push({ ...pl, sbId: sx.id }); }
      list.sort((x, y) => (x.fork ? x.fork.at : -1) - (y.fork ? y.fork.at : -1));
    }
    const total = E.messages().length;
    let c = () => {};
    const go = async (x) => { let np; try { np = await playLoad(x); } catch (e) { return toast(e.message || String(e), 6000); } if (!np) return toast('이 이야기를 못 찾았어요'); c(); await persist(); closeMe(); if (x.sbId && x.sbId !== b.id) await openBot(x.sbId); playScreen(np); };
    c = sheet('🔀 갈림길',
      h('p', { class: 'hint' }, '지금 지점을 저장해 두고 "그때 다르게 했다면?"을 해 보는 곳이에요. 갈라 보면 지금까지의 대화·기억·삽화가 새 이야기로 복사되고, 원래 이야기는 그대로 남아요.'),
      h('button', { class: 'btn primary', style: { width: '100%' }, disabled: !total, onclick: () => { c(); forkAt(total); } }, '🔀 지금 여기서 갈라 보기'),
      h('p', { class: 'hint' }, '더 앞에서 갈라 보려면 그 말의 ⋯ 를 눌러 "🔀 여기서 갈라 보기"를 고르세요.'),
      list.length > 1 || p.fork ? h('div', {}, h('b', {}, '이 이야기의 갈래'), list.map((x) => h('div', { class: 'diff row', style: { alignItems: 'center', gap: '8px', cursor: x.id === p.id ? 'default' : 'pointer' }, onclick: () => { if (x.id !== p.id) go(x); } },
        h('div', { class: 'grow' }, h('b', {}, (x.id === p.id ? '▶ ' : '') + x.title), h('div', { class: 'hint', style: { margin: 0 } }, `${x.fork ? `"${x.fork.fromTitle}" ${x.fork.at}번째 말에서 갈라짐` : '처음 이야기'} · 메시지 ${x.turns}개${x.id === p.id ? ' · 지금 보는 중' : ''}`)),
        x.id === p.id ? '' : h('span', { class: 'hint' }, '열기 ›')))) : h('p', { class: 'hint' }, '아직 갈래가 없어요.'));
  };
  // 메시지마다 ⋯ : 지우기 · 고쳐서 다시 보내기 · 다시 쓰기 · 글만 고치기
  const msgMenu = (idx) => {
    const m = E.messages(); const me = m[idx];
    if (!me) return;
    if (busyNow) return toast('답을 쓰는 중이에요. 끝난 뒤에 해 주세요');
    const isUser = me.role === 'user'; const last = idx === m.length - 1; const tail = m.length - idx;
    const editBox = (title, hint, okLabel, done) => {
      const ta = h('textarea', { rows: 8, style: { width: '100%' } }); ta.value = String(me.data || '');
      const cc = sheet(title, h('p', { class: 'hint' }, hint), ta,
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn primary', onclick: async () => { const t = ta.value.trim(); if (!t) return; cc(); await done(t); } }, okLabel), h('button', { class: 'btn', onclick: () => cc() }, '취소')));
    };
    const c = sheet(isUser ? '내가 보낸 말' : `${b.name || '봇'}의 답`, h('p', { class: 'hint' }, clip(msgText(me, b, user).replace(/^[^:]*:\s*/, ''), 90)), h('div', { class: 'menu' },
      isUser && h('button', { onclick: () => { c(); editBox('✏️ 고쳐서 다시 보내기', tail > 1 ? `이 말을 고쳐서 다시 보내요. 이 뒤의 대화 ${tail - 1}개는 지워지고 새 답을 받아요.` : '이 말을 고쳐서 다시 보내요.', '다시 보내기', async (t) => { await cutTo(idx); await run(t); }); } }, h('b', {}, '✏️ 고쳐서 다시 보내기'), h('small', {}, '잘못 보낸 말을 고치고 새 답을 받아요')),
      !isUser && last && h('button', { onclick: () => { c(); reroll(); } }, h('b', {}, '↻ 답 다시 쓰기'), h('small', {}, '새 답을 받아요. 앞의 답은 남아서 ‹ › 로 고를 수 있어요')),
      !isUser && !last && h('button', { onclick: async () => { if (!confirm(`이 답부터 뒤의 대화 ${tail}개를 지우고 여기서 다시 쓸까요?`)) return; c(); await cutTo(idx); await run(''); } }, h('b', {}, '↻ 여기서부터 다시 쓰기'), h('small', {}, `이 답과 그 뒤 ${tail - 1}개를 지우고 새 답을 받아요`)),
      !isUser && h('button', { onclick: () => { c(); illustrate(idx, false, Math.max(1, illMissing(idx) || 1)); } }, h('b', {}, '🎨 이 답의 삽화 그리기'), h('small', {}, p.illust.some((y) => y.at === idx && y.state === 'done') ? '이미 있는 그림 말고 한 장 더 그려요' : '이 장면의 삽화를 지금 그려요')),
      !isUser && h('button', { onclick: () => { c(); povSheet(idx); } }, h('b', {}, '👁 인물 시점으로 보기'), h('small', {}, '이 장면을 한 인물의 눈과 속마음으로 다시 써요')),
      !isUser && h('button', { onclick: () => { c(); editBox('✏️ 답 글 고치기', '답의 글만 직접 고쳐요. 새 답을 받지 않아요.', '저장', async (t) => { await recQ; const s0 = E.snapshot(); s0.message[idx].data = t; E.restore(s0); if (p.alts && p.alts.at === idx) p.alts.list[p.alts.cur] = t; if (p.warns) p.warns = p.warns.filter((w) => w.at !== idx); await rewindMem(idx); applyMem(); await after(); }); } }, h('b', {}, '✏️ 글만 고치기'), h('small', {}, '마음에 안 드는 부분을 직접 고쳐요')),
      h('button', { onclick: () => { c(); forkAt(isUser ? idx : idx + 1, isUser ? String(me.data || '') : ''); } }, h('b', {}, '🔀 여기서 갈라 보기'), h('small', {}, isUser ? '이 말을 하기 직전까지를 새 이야기로 복사해요. 다른 선택을 해 보세요. 원래 이야기는 그대로예요' : '이 답까지를 새 이야기로 복사해요. 원래 이야기는 그대로예요')),
      h('button', { onclick: async () => { if (!confirm(tail > 1 ? `이 말과 그 뒤의 대화까지 ${tail}개를 지울까요?` : '이 말을 지울까요?')) return; c(); await cutTo(idx); await after(); } }, h('b', {}, tail > 1 ? '🗑 여기부터 지우기' : '🗑 지우기'), h('small', {}, tail > 1 ? `이 말과 그 뒤 ${tail - 1}개가 지워져요. 기억도 그 전으로 돌아가요` : '기억에 적힌 내용도 같이 되돌려요'))));
  };
  const exportSheet = () => sheet('📲 포켓리스로 가져가기',
    h('p', { class: 'hint' }, '두 파일을 포켓리스에 넣으면 여기서 하던 이야기를 그대로 이어서 할 수 있어요. 기억(위키·줄거리)은 대화 파일의 "채팅 로어북"에 들어 있어요. 포켓리스에서는 기록이 자동으로 늘지는 않아요.'),
    h('button', { class: 'btn', style: { width: '100%', margin: '4px 0' }, onclick: () => sendToRisu() }, h('b', {}, '① 봇 파일 (.charx)'), h('small', { style: { display: 'block' } }, '포켓리스 → 캐릭터 가져오기')),
    h('button', { class: 'btn', style: { width: '100%', margin: '4px 0' }, onclick: async () => {
      await recQ; await persist();
      const data = { message: p.snap.message, note: '', name: p.title, localLore: p.snap.localLore, fmIndex: p.snap.fmIndex ?? -1, scriptstate: p.snap.scriptstate || {}, id: p.id };
      const blob = new Blob([JSON.stringify({ type: 'risuChat', ver: 2, data, folders: [] })], { type: 'application/json' });
      const file = new File([blob], safeName(`${b.name}_${p.title}`) + '.json', { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ files: [file], title: p.title }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      download(blob, file.name);
      toast('받았어요. 포켓리스에서 그 봇을 열고 채팅 목록 → 가져오기로 여세요', 6000);
    } }, h('b', {}, '② 이 대화 + 기억 (.json)'), h('small', { style: { display: 'block' } }, '포켓리스 → 그 봇의 채팅 목록 → 가져오기')));
  const optSheet = async () => {
    const st = styleOf(b);
    const presetName = ((await db.getKv('playPreset')) || {}).name || '';
    const styleSel = h('label', { class: 'chk', style: { margin: '4px 0' } }, '그림체 ', h('select', { onchange: async (e) => { p.opts.illustStyle = e.target.value; await playSave(p); } }, h('option', { value: '' }, artStyleOf(b, 'scene') ? `봇 기본 (${artStyleOf(b, 'scene')})` : '자동 (배경이 나오는 그림체)')));
    if (state.settings.podUrl) gb.sceneStyles(state.settings).then((list) => { const s = styleSel.querySelector('select'); for (const n of list) s.append(h('option', { value: n, selected: p.opts.illustStyle === n }, n)); }).catch(() => {});
    const c = sheet('⚙ 플레이 설정',
      h('label', { class: 'chk', style: { margin: '6px 0' } }, h('input', { type: 'checkbox', checked: p.opts.record, onchange: async (e) => { p.opts.record = e.target.checked; await playSave(p); status(); } }), ' 📖 자동 기록 (두 번 주고받을 때마다 Claude가 기록해요. 끄면 사용량은 줄지만 긴 이야기는 앞부분을 잊어요)'),
      isNaiBot(b) ? h('label', { class: 'chk', style: { margin: '6px 0' } }, h('input', { type: 'checkbox', checked: p.opts.autoFace !== false, onchange: async (e) => { p.opts.autoFace = e.target.checked; await playSave(p); } }), ` 🖼 새 인물이 나오면 대표 얼굴 그림을 NAI로 자동으로 그려요 (이야기당 최대 ${Number(p.opts.autoFaceMax ?? 8)}장, Anlas를 써요)`) : '',
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', margin: '2px 0 8px 24px' } }, h('span', { class: 'hint grow' }, '💰 기록 간격 (길게 할수록 AI 호출이 줄어요. 12는 장면이 바쁘면 덜 정확할 수 있어요)'), h('select', { onchange: async (e) => { p.opts.recordGap = Number(e.target.value); await playSave(p); } }, ...[[4, '두 번 주고받을 때마다'], [8, '네 번마다 (절약)'], [12, '여섯 번마다 (더 절약)']].map(([v, t]) => h('option', { value: v, selected: (Number(p.opts.recordGap) || 4) === v }, t)))),
      h('p', { class: 'hint' }, 'AI에 원문 그대로 보낼 최근 메시지 수 (나머지는 기억으로 들어가요). 많을수록 직전 분위기를 잘 잇지만 사용량이 늘어요.'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, [[12, '짧게 12'], [24, '보통 24'], [40, '길게 40'], [0, '전부 (기억 안 씀)']].map(([n, t]) =>
        h('button', { class: 'btn small' + (p.opts.keep === n ? ' primary' : ''), onclick: async () => { p.opts.keep = n; await playSave(p); c(); optSheet(); } }, t))),
      h('h3', {}, '🤖 자동 이어쓰기 (자율주행)'),
      h('p', { class: 'hint' }, '켜 두면 답이 끝날 때마다 알아서 "이야기 이어가기"를 보내요. 답을 못 받거나 직접 쓰면 멈춰요. 턴마다 사용량이 들어요.'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, '다음 턴까지 ', h('input', { type: 'number', min: 2, max: 600, value: p.opts.autoSec || 8, style: { width: '64px' }, onchange: async (e) => { p.opts.autoSec = Math.max(2, Number(e.target.value) || 8); await playSave(p); } }), ' 초'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, '최대 ', h('input', { type: 'number', min: 0, max: 500, value: p.opts.autoMax || 0, style: { width: '64px' }, onchange: async (e) => { p.opts.autoMax = Math.max(0, Number(e.target.value) || 0); await playSave(p); autoBtn(); } }), ' 턴 (0 = 멈출 때까지)'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, h('input', { type: 'checkbox', checked: p.opts.autoBondStop !== false, onchange: async (e) => { p.opts.autoBondStop = e.target.checked; await playSave(p); } }), ' 고백·배신 같은 관계 카드가 뜨면 멈추기 (끄면 계속 가고, 카드는 💞 관계·마음에 보관돼요. 고르기 전엔 저절로 열리지 않아요)'),
      h('h3', {}, '📰 세상 반응'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, h('input', { type: 'checkbox', checked: b.buzz === true, onchange: async (e) => { b.buzz = e.target.checked; touch(); await saveNow(); p.snap = E.snapshot(); await reload(); await draw(); toast(b.buzz ? '다음 답부터 아래에 게시판·뉴스 반응이 붙어요' : '세상 반응을 껐어요'); } }), ' 답 아래에 그 시점의 게시판·뉴스 반응 붙이기 (봇 파일에도 들어가서 포켓리스에서도 나와요)'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, h('input', { type: 'checkbox', checked: p.opts.buzzPre !== false, onchange: async (e) => { p.opts.buzzPre = e.target.checked; await playSave(p); } }), ' 기사·게시글 전문을 미리 받아 두기 (누르면 바로 열려요. AI를 답마다 2번 더 써요)'),
      h('h3', {}, '🎨 삽화'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, h('input', { type: 'checkbox', checked: p.opts.illust !== 'off', onchange: async (e) => { p.opts.illust = e.target.checked ? 'auto' : 'off'; await playSave(p); } }), ' 답이 올 때마다 자동으로 삽화 그리기 (런팟 공방이 켜져 있을 때만)'),
      reviewOpt(),
      proseOpt(),
      h('label', { class: 'f' }, '한 번에 그릴 장수'),
      h('select', { onchange: async (e) => { await setIllN(Number(e.target.value)); } }, [1, 2, 3, 4, 5, 6].map((n) => h('option', { value: n, selected: illN() === n }, n === 1 ? '1장' : `${n}장 (서로 다른 순간·인물)`))),
      h('p', { class: 'hint' }, state.settings.podUrl ? '인물의 대표 그림 얼굴(시드)과 외형에, 이야기에서 바뀐 지금 모습(기계 팔·흉터·옷·피범벅 등)을 얹어 그려요.' : '공방 주소가 아직 없어요. 홈 ⚙ 설정에서 넣으면 삽화를 그릴 수 있어요.'),
      state.settings.podUrl && styleSel,
      h('label', { class: 'chk', style: { margin: '6px 0' } }, h('input', { type: 'checkbox', checked: !!state.settings.recapAuto, onchange: (e) => { state.settings.recapAuto = e.target.checked; saveSettings(); } }), ' 열 때마다 "📅 지난 이야기" 요약 카드 자동으로 띄우기 (꺼 두면 ☰ 더보기에서만)'),
      h('h3', {}, '📖 읽기 모양'),
      readControls(() => draw()),
      h('h3', {}, '🎨 글자 색'),
      h('label', { class: 'chk', style: { margin: '4px 0' } }, h('input', { type: 'checkbox', checked: st.on, onchange: async (e) => { b.playStyle = { ...st, on: e.target.checked }; touch(); await saveNow(); await draw(); c(); optSheet(); } }), ' 대사·묘사 색 입히기 (봇 파일에도 들어가서 포켓리스에서도 똑같이 보여요)'),
      st.on && h('div', { class: 'row', style: { gap: '10px', flexWrap: 'wrap' } }, [['dialog', '대사 "…"'], ['narr', '묘사'], ['thought', "속생각 '…'"]].map(([k, t]) =>
        h('label', { class: 'chk' }, h('input', { type: 'color', value: st[k], onchange: async (e) => { b.playStyle = { ...styleOf(b), [k]: e.target.value }; touch(); await saveNow(); await draw(); } }), ' ' + t)),
        h('button', { class: 'btn small', onclick: async () => { b.playStyle = { ...PLAY_STYLE_DEFAULT }; touch(); await saveNow(); await draw(); c(); optSheet(); } }, '기본 색')),
      h('h3', {}, '📜 프롬프트'),
      h('p', { class: 'hint' }, '기본 시뮬 프롬프트가 들어 있어요(현실감·재미·액션, 대사는 큰따옴표). 리스에서 쓰던 유저 제작 프롬프트(프리셋 파일)를 가져와 쓸 수도 있어요.'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn small' + (state.settings.playPromptMode !== 'preset' ? ' primary' : ''), onclick: async () => { state.settings.playPromptMode = 'basic'; await playPromptPush(); promptName = await applyPlayPrompt(E); status(); c(); optSheet(); } }, '기본 시뮬 프롬프트'),
        presetName && h('button', { class: 'btn small' + (state.settings.playPromptMode === 'preset' ? ' primary' : ''), onclick: async () => { state.settings.playPromptMode = 'preset'; await playPromptPush(); promptName = await applyPlayPrompt(E); status(); c(); optSheet(); } }, '📜 ' + presetName),
        h('button', { class: 'btn small', onclick: async () => {
          const [f] = await pickFile('.risup,.risupreset,.json,.preset');
          if (!f) return;
          const bytes = new Uint8Array(await f.arrayBuffer());
          try {
            const r = await E.usePreset(bytes, f.name);
            await db.setKv('playPreset', { name: r.name, file: f.name, bytes });
            state.settings.playPromptMode = 'preset'; await playPromptPush();
            promptName = '📜 프리셋: ' + r.name; status();
            toast(`프리셋 "${r.name}"을 넣었어요`, 4000); c(); optSheet();
          } catch (e) { toast(e.message || String(e), 7000); }
        } }, '📥 리스 프리셋 가져오기'),
        h('button', { class: 'btn small', onclick: () => {
          const ta = h('textarea', { rows: 16, style: { width: '100%' }, value: state.settings.playPrompt || ai.PLAY_SIM_PROMPT });
          const cc = sheet('기본 시뮬 프롬프트 고치기', h('p', { class: 'hint' }, '{{user}}·{{char}}는 리스가 이름으로 바꿔요.'), ta,
            h('div', { class: 'row', style: { gap: '6px', marginTop: '6px' } },
              h('button', { class: 'btn primary', onclick: async () => { state.settings.playPrompt = ta.value.trim() === ai.PLAY_SIM_PROMPT.trim() ? '' : ta.value; state.settings.playPromptMode = 'basic'; await playPromptPush(); promptName = await applyPlayPrompt(E); status(); cc(); toast('저장했어요'); } }, '저장'),
              h('button', { class: 'btn', onclick: () => { ta.value = ai.PLAY_SIM_PROMPT; } }, '처음 글로')));
        } }, '✏️ 기본 프롬프트 보기·고치기')));
  };
  const footFold = () => { try { return localStorage.getItem('gb.footFold') === '1'; } catch (_) { return false; } };
  // 플레이는 창(시트)이 아니라 따로 된 전체 화면이에요. 왼쪽 위 ‹ 또는 폰의 뒤로 가기로 나가요.
  const page = h('div', { class: 'playpage' },
    h('div', { class: 'pp-head' },
      h('button', { class: 'pp-back', title: '나가기', onclick: () => closeMe() }, '‹'),
      h('div', { class: 'pp-title' }, h('b', {}, p.title), h('small', {}, b.name || '봇')),
      h('button', { class: 'pp-menu', title: '이야기 진행(전개·분량·묘사)과 읽기 모양', style: { fontSize: '16px', fontWeight: '700' }, onclick: () => sheet('📖 이야기 진행 · 읽기 모양', readControls(() => draw())) }, 'Aa'),
      h('button', { class: 'pp-menu', title: '더보기', onclick: () => moreSheet() }, '☰')),
    h('div', { class: 'pp-main' }, h('div', { class: 'pp-col' },
    skyEl, info, chapBar, recapEl, introEl, bondEl, host, chapNav,
    h('div', { class: 'pp-foot' + (footFold() ? ' folded' : '') },
    h('button', { class: 'pp-fold', title: '아래 입력창 접기·펴기', onclick: (e) => { const f = e.currentTarget.parentNode; const pg = f.closest('.pp-col');
      if (pg && pg.classList.contains('reading')) { pg.classList.remove('reading'); pg.classList.add('readpin'); f.classList.remove('folded'); try { localStorage.setItem('gb.footFold', '0'); } catch (_) {} return; } // 위로 읽는 중에도 한 번에 펴져요 (직접 연 동안은 자동으로 안 접혀요)
      const on = !f.classList.contains('folded'); f.classList.toggle('folded', on); try { localStorage.setItem('gb.footFold', on ? '1' : '0'); } catch (_) {} } }, h('span', { class: 'pp-fold-t' })),
    h('div', { class: 'pp-foot-in' },
    h('div', { class: 'row', style: { alignItems: 'flex-end', flexWrap: 'nowrap' } }, h('div', { class: 'grow' }, inp), send),
    h('div', { class: 'row pp-acts', style: { marginTop: '6px', flexWrap: 'wrap', gap: '6px' } },
      autoEl = h('button', { class: 'btn small pp-ph-more', onclick: () => { if (auto.on) return autoStop('눌러서 멈췄어요'); if (busyNow) return toast('답이 끝난 뒤에 켜 주세요'); auto.on = true; auto.n = 0; autoBtn(); plog('🤖 자율주행 시작'); status(); autoNext(); }, title: '내가 안 눌러도 Claude가 알아서 이야기를 계속 이어 써요 (설정에서 횟수 정함)' }, '🤖 자동 이어쓰기'),
      h('button', { class: 'btn small', onclick: () => reroll() }, '↻ 다시 쓰기'),
      h('button', { class: 'btn small', onclick: undoLast }, '↶ 되돌리기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small pp-ph-more', onclick: () => cueSheet(), title: '비가 온다·누가 쓰러진다 같은 사건을 한 번 눌러 이야기에 넣어요' }, '🎬 사건 넣기'),
      h('button', { class: 'btn small ai', onclick: () => illQuick() }, '🎨 삽화'),
      h('button', { class: 'btn small', onclick: () => moreSheet() }, '☰ 더보기')),
    h('button', { class: 'btn small pp-ph-more', style: { width: '100%', marginTop: '6px' }, onclick: () => mergeSheet() }, '🧩 원본 봇에 반영하기 (항목마다 고르기)')))), sideEl));
  page.querySelector('.pp-col').append(cutLayer, wxLayer);
  document.body.append(page);
  document.body.classList.add('inplay');
  // 📖 이야기 봇: 채팅 화면 위에 [💬 채팅 | 🗂 카드 | 🗺 지도 | 🏆 티어 | 📦 도감] 줄. 카드 쪽을 누르면 채팅 화면은 지우지 않고 숨겨 두고(엔진·기억 그대로) 아래 봇 화면을 보여 줘요
  page.__introCheck = () => introCheck({ manual: true });
  if (b.story) {
    let hostScroll = 0;
    const loreKey = () => { try { return sigStr(JSON.stringify([b.lore, b.description, b.scenario, b.personality, b.first_mes])); } catch { return ''; } };
    let loadKey = loreKey();
    page.__close = () => closeMe();
    page.__hide = () => { hostScroll = host.scrollTop; page.style.display = 'none'; document.body.classList.remove('inplay'); };
    page.__show = async () => {
      page.style.display = ''; document.body.classList.add('inplay'); host.scrollTop = hostScroll;
      const k = loreKey(); // 카드를 고치고 왔으면 엔진에 다시 올려서 AI가 바뀐 설정을 알게 해요
      if (k !== loadKey && !busyNow) { loadKey = k; try { await reload(); host.scrollTop = hostScroll; toast('📖 고친 카드를 이야기에 반영했어요', 3000); } catch (e) { console.warn('카드 반영', e); } }
    };
    const tabs = h('div', { class: 'pp-tabs' }, [['chat', '💬 채팅'], ['card', '🗂 카드'], ['map', '🗺 지도'], ['tier', '🏆 티어'], ['items', '📦 도감']].map(([k, t]) =>
      h('button', { class: 'pp-tab' + (k === 'chat' ? ' on' : ''), onclick: () => { if (k === 'chat') return; page.__hide(); state.view = k; renderBot(); } }, t)));
    page.querySelector('.pp-head').after(tabs);
  }
  // 연출(하늘 줄·날씨·속보·관계 카드)이 이상한 기록 때문에 멈춰도 플레이 화면 자체는 끝까지 열려야 해요 (뒤로 가기·누르기 연결이 이 아래에 있어요)
  for (const [nm, f] of [['하늘·분위기', fxUpdate], ['속보 줄', newsTick], ['관계 카드', bondShow]]) { try { f(); } catch (e) { console.warn('연출 실패: ' + nm, e); } }
  let view = null; // 펼쳐 본 기사·게시글 화면
  const closeMe = (fromPop) => {
    if (!page.isConnected) return;
    page.remove(); if (view) { view.remove(); view = null; }
    if (mapOpen) mapOpen.close();
    clearInterval(ticker); clearInterval(newsTimer);
    if (!document.querySelector('.playpage')) document.body.classList.remove('inplay');
    playBack.leave(onPop, fromPop);
  };
  // 폰의 뒤로 가기: 펼친 기사 → 열린 창 → 플레이 화면 순서로 하나씩 닫아요
  const onPop = () => {
    if (view) { view.remove(); view = null; return true; }
    const sheets = [...document.querySelectorAll('.sheet-bg')];
    if (sheets.length) { sheets[sheets.length - 1].remove(); return true; }
    if (page.style.display === 'none' && page.__show) { page.__show(); return true; } // 📖 카드·지도 탭을 보다가 뒤로 가기 = 💬 채팅으로 돌아가요
    if (mapOpen) { mapOpen.close(); return true; }
    closeMe(true); return false;
  };
  playBack.enter(onPop, `#play/${b.id}/${p.id}`); // 주소가 따로 있어서 새로고침해도 이 이야기로 돌아와요
  resumeIllust(true); // 🔁 나갔다 와도 그리던 삽화를 이어서
  // ---------- 📰 세상 반응 카드를 누르면: 진짜 기사·게시글처럼 펼쳐 보기 ----------
  root.addEventListener('click', (e) => {
    const card = e.target.closest && e.target.closest('[data-gb]');
    if (!card) return;
    const kind = card.getAttribute('data-gb');
    if (!['뉴스', '속보', '게시판'].includes(kind)) return;
    const m = card.closest('.m'); const idx = m && m.dataset.idx != null ? Number(m.dataset.idx) : null;
    if (idx == null) return;
    const title = ((card.querySelector('[data-gbt]') || card).textContent || '').trim();
    openBuzz(idx, kind, title);
  });
  // 한 줄(기사·게시글)의 정보와, 전문을 받아 오는 일. 같은 것을 두 번 받지 않게 하는 중인 일은 buzzJobs에 둬요.
  const buzzJobs = new Map();
  const buzzInfo = (idx, kind, title) => {
    const msgs = E.messages();
    const raw = idx < 0 ? String(greeting() || '') : String((msgs[idx] || {}).data || '');
    const block = (raw.match(BUZZ_RE) || []).join('\n').replace(/<\/?gb-buzz>/g, '').trim();
    const lines = block.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const li = lines.findIndex((l) => l.startsWith(`[${kind}]`) && l.includes(title));
    const line = li >= 0 ? lines[li] : `[${kind}] ${title}`;
    const f = line.replace(/^\[[^\]]+\]\s*/, '').split('|').map((t) => t.trim());
    const replies = [];
    if (kind === '게시판' && li >= 0) for (let i = li + 1; i < lines.length && lines[i].startsWith('[댓글]'); i++) replies.push(lines[i]);
    return { msgs, raw, block, lines, line, f, replies, isBoard: kind === '게시판', key: `${idx}:${kind}:${title}`.slice(0, 160) };
  };
  const buzzFetch = (idx, kind, title, again) => {
    const o = buzzInfo(idx, kind, title);
    p.buzzViews ||= {};
    if (p.buzzViews[o.key] && !again) return Promise.resolve(p.buzzViews[o.key].d);
    if (buzzJobs.has(o.key)) return buzzJobs.get(o.key);
    const t0 = Date.now();
    plog(`📰 ${o.isBoard ? '게시글' : '기사'} 불러오는 중: ${title}`);
    const job = (async () => {
      try {
        ai.setTask('📰 세상 반응 펼쳐 보기');
        const before = o.msgs.slice(Math.max(0, idx - 2), Math.max(0, idx)).map((mm) => clip(msgText(mm, b, user), 500)).join('\n');
        const d = await ai.chatJson(state.settings, ai.PLAY_BUZZ_VIEW_SYSTEM,
          `세계관: ${clip(b.scenario || b.description, 600)}\n${K.calOf(b) ? `이야기 속 지금: ${K.clockBrief(K.calOf(b), p.mem.when || 'D+0')} — 기사·글의 연도·날짜·시대 배경(수능 학년도, 올해, 유행, 기기 등)은 이 시기에 맞게\n` : ''}지금 상황: ${clip(p.mem.now, 500)}\n\n${before ? `바로 앞:\n${before}\n\n` : ''}방금 장면:\n${cut(o.raw.replace(BUZZ_RE, ' ').replace(/<[^>]+>/g, ' '), 3000)}\n\n그 장면 아래 붙은 세상 반응 카드 전체:\n${o.block}\n\n펼칠 것 (종류: ${o.isBoard ? 'board' : 'news'}):\n${o.line}${o.replies.length ? `\n이 글에 이미 달린 댓글(그대로 포함해):\n${o.replies.join('\n')}` : ''}`, { maxTokens: 2500 });
        p.buzzViews[o.key] = { d, t: Date.now() };
        const ks = Object.keys(p.buzzViews);
        if (ks.length > 40) for (const k of ks.sort((a, c) => p.buzzViews[a].t - p.buzzViews[c].t).slice(0, ks.length - 40)) delete p.buzzViews[k];
        await playSave(p);
        plog(`📰 ${o.isBoard ? '게시글' : '기사'} 준비됨 · ${Math.round((Date.now() - t0) / 1000)}초`);
        return d;
      } catch (e) { plog('📰 못 불러왔어요: ' + (e.message || e), 'error'); throw e; }
      finally { buzzJobs.delete(o.key); }
    })();
    buzzJobs.set(o.key, job);
    return job;
  };
  // 답이 오면 기사·게시글을 뒤에서 미리 받아 둬요 (기사 하나 + 게시글 하나를 동시에). 누르면 바로 열려요.
  const preloadBuzz = (idx) => {
    if (p.opts.buzzPre === false || !buzzOn(b)) return;
    const o = buzzInfo(idx, '', '');
    const pick = (kinds) => { for (const l of o.lines) { const m = l.match(/^\[([^\]]+)\]\s*(.*)$/); if (m && kinds.includes(m[1])) { const f = m[2].split('|').map((t) => t.trim()); const title = m[1] === '뉴스' ? f[2] : f[1]; if (title) return [m[1], title]; } } return null; };
    for (const it of [pick(['뉴스']) || pick(['속보']), pick(['게시판'])]) if (it) buzzFetch(idx, it[0], it[1]).catch(() => {});
  };
  const openBuzz = (idx, kind, title) => {
    const { f, isBoard, key } = buzzInfo(idx, kind, title);
    p.buzzViews ||= {};
    const body = h('div', { class: 'bv-body' });
    if (view) view.remove();
    view = h('div', { class: 'buzzview ' + (isBoard ? 'board' : 'news') },
      h('div', { class: 'bv-top' }, h('button', { class: 'bv-back', onclick: () => { view.remove(); view = null; } }, '‹'),
        h('b', { class: 'bv-site' }, f[0] || (isBoard ? '게시판' : '뉴스')), h('span', { class: 'grow' }),
        h('button', { class: 'bv-re', title: '다시 쓰기', onclick: () => load(true) }, '↻')),
      body);
    document.body.append(view);
    const num = (v) => String(v == null ? '' : v).replace(/^(조회|추천|댓글)\s*/, '') || '0';
    const show = async (d) => {
      const cm = (c) => h('div', { class: 'bv-cm' + (c.reply ? ' re' : '') }, h('div', { class: 'bv-cmh' }, h('b', {}, String(c.nick || '익명')), h('span', {}, String(c.time || ''))),
        h('div', { class: 'bv-cmt' }, String(c.text || '')), h('div', { class: 'bv-cmf' }, isBoard ? `👍 ${num(c.up)}` : `공감 ${num(c.up)} · 비공감 ${num(c.down)}`, ' · 답글'));
      const cms = (d.comments || []).filter((c) => c && c.text);
      const paras = (Array.isArray(d.body) ? d.body : String(d.body || '').split(/\n{2,}/)).map((t) => String(t).trim()).filter(Boolean);
      // 기사 표지: 그 답의 장면 삽화를 붙이면 기사 내용과 안 맞아서(예: 수능 기사에 노인 그림) 그림은 넣지 않아요
      const picEl = '';
      const put = (...kids) => body.replaceChildren(...kids.flat(Infinity).filter((k) => k !== '' && k != null));
      if (isBoard) put(
        h('div', { class: 'bv-crumb' }, `${d.board || f[0] || '게시판'} › 전체글`),
        h('h1', {}, String(d.title || title)),
        h('div', { class: 'bv-meta' }, h('b', {}, String(d.author || 'ㅇㅇ')), h('span', {}, String(d.time || '')), h('span', {}, `조회 ${num(d.views || f[2])}`), h('span', {}, `추천 ${num(d.up || f[4])}`), h('span', {}, `댓글 ${cms.length}`)),
        h('div', { class: 'bv-text' }, picEl, paras.map((t) => h('p', {}, t))),
        h('div', { class: 'bv-vote' }, h('span', { class: 'up' }, `👍 추천 ${num(d.up || f[4])}`), h('span', {}, `👎 비추 ${num(d.down)}`)),
        h('div', { class: 'bv-cmtitle' }, `전체 댓글 ${cms.length}개`, h('small', {}, '등록순')),
        cms.map(cm),
        (d.others || []).length ? h('div', { class: 'bv-list' }, h('div', { class: 'bv-cmtitle' }, '전체글'), d.others.slice(0, 6).map((o) => h('div', { class: 'bv-li' }, h('span', {}, String(o.title || o)), o.comments != null ? h('em', {}, `[${num(o.comments)}]`) : '', h('small', {}, [o.author, o.time].filter(Boolean).join(' · '))))) : '');
      else put(
        h('div', { class: 'bv-crumb' }, [d.section || '사회', kind === '속보' ? '속보' : ''].filter(Boolean).join(' › ')),
        h('h1', {}, kind === '속보' ? h('em', { class: 'bv-flash' }, '속보') : '', String(d.title || title)),
        d.subtitle ? h('div', { class: 'bv-sub' }, String(d.subtitle)) : '',
        h('div', { class: 'bv-meta' }, h('span', {}, `입력 ${d.time || f[1] || ''}`), d.reporter ? h('span', {}, `${d.reporter} 기자`) : '', h('span', {}, `댓글 ${cms.length}`)),
        h('div', { class: 'bv-text' }, picEl, paras.map((t) => h('p', {}, t))),
        h('div', { class: 'bv-copy' }, `${d.reporter ? `${d.reporter} 기자 ${d.email || ''}\n` : ''}ⓒ ${d.outlet || f[0] || ''} 무단 전재 및 재배포 금지`),
        h('div', { class: 'bv-react' }, ['👍 좋아요', '😮 놀랐어요', '😢 슬퍼요', '😡 화나요'].map((t, i) => h('span', {}, t, h('b', {}, num((d.reactions || [])[i]))))),
        h('div', { class: 'bv-cmtitle' }, `댓글 ${cms.length}`, h('small', {}, '공감순')),
        cms.map(cm),
        (d.related || []).length ? h('div', { class: 'bv-list' }, h('div', { class: 'bv-cmtitle' }, '이 시각 주요 뉴스'), d.related.slice(0, 5).map((t) => h('div', { class: 'bv-li' }, h('span', {}, String(t.title || t))))) : '');
      body.scrollTop = 0;
    };
    const load = async (again) => {
      const my = view;
      const hit = p.buzzViews[key];
      if (hit && !again) return show(hit.d);
      const t0 = Date.now();
      const tx = h('span', {}, isBoard ? '게시글을 불러오는 중' : '기사를 불러오는 중');
      body.replaceChildren(h('div', { class: 'bv-load' }, h('span', { class: 'spin' }), tx, h('small', {}, '보통 20초~1분 걸려요. 답이 온 뒤 잠깐 기다리면 미리 받아 둬요')));
      const tk = setInterval(() => { tx.textContent = `${isBoard ? '게시글을 불러오는 중' : '기사를 불러오는 중'} · ${Math.round((Date.now() - t0) / 1000)}초`; }, 1000);
      try {
        const d = await buzzFetch(idx, kind, title, again);
        if (view === my) await show(d);
      } catch (e) {
        if (view === my) body.replaceChildren(h('div', { class: 'bv-load' }, `못 불러왔어요: ${e.stopped ? '멈췄어요' : (e.message || e)}`, h('button', { class: 'btn small', onclick: () => load(true) }, '다시 시도')));
      } finally { clearInterval(tk); }
    };
    load(false);
  };
  // 다른 기기에서 이 이야기를 더 진행했으면, 이 화면으로 돌아왔을 때 알려 줘요
  // ☰ 더보기: 자주 안 쓰는 것은 여기 모아 화면을 단순하게
  // ---------- 🗓 세계 연표 · 👥 인물 근황 · 🎬 작가 개입 · 📕 책으로 내보내기 ----------
  // 시점 글에서 '날'만 떼어요: "D+3 밤" → D+3, "둘째 날 아침" → 둘째 날 (같은 날의 아침·밤이 한 묶음이 되게)
  const TIME_RE = /\s*(이른\s*|늦은\s*)?(새벽|아침|오전|정오|한낮|낮|오후|해 ?질 ?녘|저녁|밤|한밤중?|심야|자정)(\s*무렵|\s*즈음)?\s*$|\s*\d{1,2}\s*(시|:)\s*\d{0,2}\s*분?\s*(경|쯤)?\s*$/;
  const dayLabel = (w) => { w = String(w || '').trim(); const d = /D\s*\+\s*\d+/i.exec(w); if (d) return d[0].replace(/\s/g, '').toUpperCase(); let x = w; for (let i = 0; i < 3; i++) x = x.replace(TIME_RE, '').replace(/[\s,·]+$/, ''); return x || w; };
  const timeOf = (w) => { w = String(w || '').trim(); const day = dayLabel(w); return /D\s*\+\s*\d+/i.test(w) ? w.replace(/D\s*\+\s*\d+/i, '').trim() : (w.startsWith(day) ? w.slice(day.length).replace(/^[\s,·]+/, '') : ''); };
  // 그 대화가 있는 자리로 가요 (오래된 대화면 거기까지 펼쳐서)
  const jumpTo = async (idx) => {
    const n = E.messages().length; idx = Math.max(0, Math.min(n - 1, idx));
    { const pl = chapPlan(n); const ch = pl && pl.list.find((c) => idx >= c.from && idx <= c.to); if (ch) { if (!chOpen.includes(ch.n)) chOpen.push(ch.n); while (chOpen.length > 3) chOpen.shift(); } else if (pl && n - idx + 2 > shown) shown = n - idx + 6; }
    if (!chapPlan(n) && n - idx + 2 > shown) shown = n - idx + 6;
    await draw();
    const el = root.querySelector(`.m[data-idx="${idx}"]`);
    if (el) { el.scrollIntoView({ block: 'start' }); host.scrollTop = Math.max(0, host.scrollTop - 10); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); }
  };
  // 📚 플레이 안 위키: [원본 봇 | 이 이야기 지금] 을 넘겨 보며 카드·티어·도감을 봐요 (보기 전용, 원본은 그대로)
  let pwOpen = null;
  const wikiPage = (o = {}) => {
    if (pwOpen) return;
    const orig = state.bot, playMU = masteryUses;
    let mode = o.mode || 'play', tab = o.tab || 'card';
    const views = { play: playViewBot(b, p), orig: structuredClone(origBot || b) };
    const seg = h('div', { class: 'pw-seg' }), tabs = h('div', { class: 'pw-tabs' }), top = h('div', {}), body = h('div', { class: 'pw-body' });
    const draw = () => {
      state.bot = views[mode]; state.viewOnly = true;
      masteryUses = mode === 'play' ? (who, skill) => mstUses(p.mem, who, skill) : null;
      seg.replaceChildren(...[['orig', '📘 원본 봇'], ['play', `▶ 이 이야기 지금${p.mem.when ? ' · ' + dayOfLabel(p.mem.when) : ''}`]].map(([k, t]) => h('button', { class: k === mode ? 'on' : '', onclick: () => { mode = k; draw(); } }, t)));
      tabs.replaceChildren(...[['card', '🗂 카드'], ['tier', '🏆 티어'], ['items', '📦 도감']].map(([k, t]) => h('button', { class: 'chg-chip' + (k === tab ? ' on' : ''), onclick: () => { tab = k; draw(); } }, t)));
      const lt = chgLatest(p.mem);
      top.replaceChildren(tab !== 'card' ? '' : mode === 'play'
        ? (lt.length ? h('div', { class: 'pw-box' }, h('div', { class: 'pw-box-h' }, h('b', { class: 'grow' }, `✨ 이 이야기에서 원본과 달라진 것 · ${lt.length}`), h('button', { class: 'pw-more', onclick: () => chgSheet() }, '🕰 다 보기')),
            lt.slice(-5).reverse().map((c) => { const k = CHG_KIND[c.kind] || { icon: '•' }; return h('div', { class: 'pw-li' }, h('span', { class: 'pw-ic' }, k.icon), h('div', { class: 'grow' }, h('div', {}, c.kind === 'new' ? `새 ${String(c.what).replace(/^\S+\s/, '')} ` : `${c.who} `, c.kind === 'new' ? h('b', {}, c.who) : '', c.kind !== 'new' && c.from ? h('span', { class: 'chg-old' }, c.from) : '', c.kind !== 'new' && c.from ? ' → ' : '', c.kind === 'new' ? '' : c.to), h('small', {}, [dayOfLabel(c.when), (CHG_KIND[c.kind] || {}).name].filter(Boolean).join(' · ')))); }))
          : h('p', { class: 'hint' }, '아직 원본과 달라진 게 없어요. 이야기가 진행되면 몸·능력·등급·관계·소속이 바뀐 곳에 "바뀜" 표시가 붙어요.'))
        : h('p', { class: 'hint' }, '📘 원본 봇 그대로예요. 이 이야기에서 바뀐 건 "▶ 이 이야기 지금"에서 봐요.'));
      body.replaceChildren(tab === 'tier' ? tierView() : tab === 'items' ? itemsView() : cardView());
    };
    const pg = h('div', { class: 'pw-page' },
      h('div', { class: 'pw-h' }, h('button', { class: 'btn ghost', onclick: () => close() }, '‹ 이야기로'), h('b', { class: 'grow' }, `📚 위키 · ${p.title}`)),
      h('div', { class: 'pw-scroll' }, seg, tabs, top, body),
      h('div', { class: 'pw-foot' }, h('button', { class: 'btn', onclick: () => chgSheet() }, '🕰 바뀐 것'), h('button', { class: 'btn primary', onclick: () => mergeSheet() }, '🧩 원본에 반영')));
    const close = () => {
      if (!pwOpen) return; pwOpen = null; pwRedraw = null; pwHooks = null;
      if (state.bot === views.play || state.bot === views.orig) state.bot = orig;
      state.viewOnly = false; masteryUses = playMU;
      document.querySelectorAll('.sheet-bg').forEach((x) => x.remove());
      pg.remove();
    };
    pwOpen = { close }; pwRedraw = draw; pwHooks = { chg: (who) => chgSheet({ who }) };
    document.body.append(pg);
    draw();
  };
  // 🧩 원본에 반영 (항목마다 고르기) · 🧾 반영 기록·되돌리기
  // 📖 이야기 봇에서 "원본에 반영"은 진짜 원본 봇에 써요 (원본이 지워졌으면 못 해요)
  const mergeTarget = async () => {
    if (!sbot.story) return sbot;
    const o = await db.getBot(sbot.story.of).catch(() => null);
    if (!o) { toast('원본 봇을 찾을 수 없어요. 원본이 지워졌어요', 6000); return null; }
    o.lore.forEach((l) => { l.ext ||= {}; });
    return o;
  };
  const mergeSave = async (fn, tb = b) => {
    const sb = state.bot, vo = state.viewOnly;
    state.bot = tb; state.viewOnly = false;
    try { await fn(); for (const f of [syncStoryRules, syncRelLore, syncItemLore]) { try { f(tb); } catch (e) { console.warn('auto sync', e); } } touch(); await saveNow(); }
    finally { if (sb !== tb) state.bot = sb; state.viewOnly = vo; }
    await persist();
  };
  const mergeLogSheet = async () => {
    const b = await mergeTarget(); if (!b) return;
    const ms = mergeState(p);
    const list = h('div', {});
    const paint = () => list.replaceChildren(...(ms.log.length ? ms.log.slice().reverse().map((e) => h('div', { class: 'card mg-log' + (e.undone ? ' undone' : '') },
      h('div', { class: 'row' }, h('b', { class: 'grow' }, `${new Date(e.t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${e.n}개 반영`), e.undone ? h('span', { class: 'chg-pill p2' }, '되돌림') : ''),
      h('div', { class: 'hint', style: { margin: '2px 0 6px' } }, `이야기 "${p.title}" ${e.at || ''}에서`),
      (e.lines || []).map((x) => h('div', { class: 'pw-li' }, x)),
      !e.undone && h('button', { class: 'btn', style: { width: '100%', marginTop: '8px' }, onclick: async () => {
        let r; await mergeSave(async () => { r = mergeUndo(b, e); }, b);
        e.undone = true; for (const k of e.keys || []) delete ms.pick[k];
        await persist(); paint();
        toast(r.skip ? `↶ ${r.ok}개 되돌렸어요. ${r.skip}개는 그 뒤 원본에서 또 고쳐서 그대로 뒀어요` : `↶ 이번 반영 ${r.ok}개를 되돌렸어요`, 6000);
      } }, '↶ 이번 반영만 되돌리기'),
      !e.undone && h('div', { class: 'hint' }, '이 반영으로 바꾼 칸만 원래대로. 그 뒤 원본에서 직접 고친 칸은 안 건드려요.')))
      : [h('p', { class: 'hint' }, '아직 반영한 적이 없어요.')]));
    sheet('🧾 반영 기록', list); paint();
  };
  const mergeSheet = async () => {
    const b = await mergeTarget(); if (!b) return;
    if (pwOpen) pwOpen.close();
    if (!p.mem.chg) { chgBackfill(p.mem, b); await persist(); }
    const ms = mergeState(p);
    const picked = (c) => { const x = ms.pick[chgKey(c)]; return x && x.id === c.id ? x.v : ''; };
    if (sbot.story && !sbot.story.baseX) { sbot.story.baseX = xSnapshot(b); touch(); } // 예전에 만든 이야기 봇은 지금 원본을 시작 모습으로 봐요
    const all = chgLatest(p.mem).concat(sbot.story ? handRows(sbot, b) : []);
    const open = all.filter((c) => !picked(c)), no = all.filter((c) => picked(c) === 'no');
    // 같은 칸이 '시작 값 → … → 지금' 여러 번 바뀌었으면 처음 값을 보여 줘요
    const firstFrom = (c) => { const f = (p.mem.chg || []).find((x) => chgKey(x) === chgKey(c)); return f ? f.from : c.from; };
    const rows = open.map((c) => {
      const nowV = mergeNowVal(b, c); const base = firstFrom(c);
      const conflict = c.kind === 'hand' ? !!c.handConflict : nowV != null && normName(nowV) !== normName(base) && normName(nowV) !== normName(c.to);
      const inBot = (c.kind === 'new' && b.lore.some((l) => !groupIdOf(l) && normName(l.name) === normName(c.who))) || ((c.kind === 'item' || c.kind === 'ability') && itemsOf(b).list.some((o) => normName(o.name) === normName(c.what))) || (c.kind === 'outfit' && (((extOf(b.lore.find((l) => l.name === c.who) || { ext: {} }).gongbang_look || {}).outfits) || []).some((o) => normName(o && o.name) === normName(c.what)));
      const same = inBot || (nowV != null && normName(nowV) === normName(c.to));
      return { c, on: MERGE_REC.has(c.kind) && !conflict && !same, mode: CHG_KIND[c.kind] && CHG_KIND[c.kind].time ? 'stage' : 'base', conflict, nowV, same };
    }).filter((r) => !r.same);
    const stageNames = {};
    const groupOf = (r) => (r.c.kind === 'new' ? '🆕 새로 생긴 것' : r.c.kind === 'own' || r.c.kind === 'item' ? '📦 도감' : r.c.kind === 'rel' ? '💞 관계' : r.c.who || '기타');
    const groups = new Map(); for (const r of rows) { const g = groupOf(r); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
    const cnt = h('span', {});
    const go = h('button', { class: 'btn primary grow' });
    const recount = () => { const k = rows.filter((r) => r.on).length; go.textContent = k ? `✓ ${k}개 반영` : '고른 게 없어요'; go.disabled = !k; };
    const body = h('div', {});
    const paint = () => {
      body.replaceChildren(...(rows.length ? [...groups].map(([g, rs]) => {
        const isP = !/^(🆕|📦|💞)/.test(g); const l = isP && b.lore.find((x) => x.name === g); const pic = l && picsOf(b, l)[0];
        const needStage = rs.some((r) => r.on && r.mode === 'stage' && CHG_KIND[r.c.kind].time);
        return h('div', { class: 'mg-grp' },
          h('div', { class: 'mg-gh' }, pic ? sImg(pic, { class: 'mg-face' }, 80, { focus: true }) : isP ? h('span', { class: 'mg-face ph' }, ch1(g)) : '', h('b', { class: 'grow' }, g), h('small', {}, `${rs.length}개 중 ${rs.filter((r) => r.on).length}개`)),
          isP && needStage && h('div', { class: 'mg-stage' }, '⏳ 새 시기 이름 ', h('input', { value: stageNames[g] ?? `${dayOfLabel(rs.find((r) => CHG_KIND[r.c.kind].time).c.when) || '이야기'} 이후`, oninput: (e) => { stageNames[g] = e.target.value; } })),
          rs.map((r) => { const c = r.c; const k = CHG_KIND[c.kind] || { icon: '•', name: '' };
            return h('div', { class: 'mg-it' },
              h('label', { class: 'mg-a' }, h('input', { type: 'checkbox', checked: r.on, onchange: (e) => { r.on = e.target.checked; recount(); paint(); } }),
                h('span', {}, k.icon, ' ', c.kind === 'new' ? `${c.what} ${c.who}` : c.kind === 'rel' ? `${c.who}: ` : `${isP ? '' : c.who + ' · '}${c.kind === 'body' || c.kind === 'gone' ? '' : c.what + ' '}`, c.kind !== 'new' && firstFrom(c) ? h('span', { class: 'chg-old' }, firstFrom(c)) : '', c.kind !== 'new' && firstFrom(c) ? ' → ' : '', c.kind === 'new' ? '' : c.to,
                  h('small', { class: 'mg-sub' }, [dayOfLabel(c.when), !MERGE_REC.has(c.kind) ? '이 이야기만의 일일 수 있어 추천 안 함' : ''].filter(Boolean).join(' · ')))),
              r.on && k.time && h('div', { class: 'mg-opt' }, [['stage', c.kind === 'ability' ? '⏳ 그 시기 능력으로' : '⏳ 새 시기로 추가'], ['base', c.kind === 'ability' ? '처음부터 가진 능력으로' : c.kind === 'age' ? '' : '지금 모습 자체를 바꿈']].filter(([, t]) => t).map(([m, t]) => h('button', { class: r.mode === m ? 'on' : '', onclick: () => { r.mode = m; paint(); } }, t))),
              r.on && k.time && r.mode === 'stage' && h('div', { class: 'mg-sub', style: { marginLeft: '28px' } }, c.kind === 'ability' ? '도감 스킬로 넣고, 그 시기 카드에 능력으로 적어요' : "원본 카드의 '지금'은 그대로, ⏳ 시기 칩에 새 시기가 생겨요"),
              r.conflict && h('div', { class: 'mg-conf' }, h('b', {}, '⚠ 원본도 바뀌었어요'), ` · 이야기 시작 뒤 원본은 "${r.nowV || '(비어 있음)'}"로 고쳐졌어요. 체크하면 이야기 값 "${c.to}"로 덮어요.`));
          }));
      }) : [h('p', { class: 'hint' }, all.length ? '새로 고를 게 없어요. 바뀐 건 다 반영했거나 안 넣기로 했어요.' : '아직 원본과 달라진 게 없어요.')]),
      no.length ? h('details', { class: 'mg-no' }, h('summary', {}, `안 넣기로 한 것 ${no.length}`), no.map((c) => h('div', { class: 'pw-li' }, `${(CHG_KIND[c.kind] || {}).icon || '•'} ${c.who} ${c.what} → ${c.to}`, h('button', { class: 'pw-more', onclick: async () => { delete ms.pick[chgKey(c)]; await persist(); close(); mergeSheet(); } }, '다시 고르기')))) : '');
      recount();
    };
    const setAll = (v) => { rows.forEach((r) => { r.on = v === 'rec' ? MERGE_REC.has(r.c.kind) && !r.conflict : v; }); paint(); };
    go.onclick = async () => {
      const on = rows.filter((r) => r.on), off = rows.filter((r) => !r.on);
      if (!on.length) return;
      busy(go, true);
      try {
        await addVersion(b, `🧩 "${p.title}" 반영 전`).catch(() => {});
        let res; await mergeSave(async () => { res = mergeApply(b, p, on, { ...stageNames }, sbot); }, b);
        for (const r of on) ms.pick[chgKey(r.c)] = { v: 'yes', id: r.c.id };
        ms.log.push({ id: crypto.randomUUID(), t: Date.now(), at: dayOfLabel(p.mem.when), n: res.n, keys: on.map((r) => chgKey(r.c)), lines: on.map((r) => `${(CHG_KIND[r.c.kind] || {}).icon || '•'} ${r.c.kind === 'new' ? r.c.who : `${r.c.who} ${r.c.kind === 'body' ? '' : r.c.what} → ${r.c.to}`}${CHG_KIND[r.c.kind] && CHG_KIND[r.c.kind].time && r.mode === 'stage' ? ' (⏳ 시기)' : ''}`), undo: res.undo });
        if (ms.log.length > 40) ms.log.splice(0, ms.log.length - 40);
        await persist(); close();
        toast(`🧩 ${res.n}개를 원본에 넣었어요${off.length ? ` (안 고른 ${off.length}개는 다음에 다시 물어요)` : ''}`, 7000, ['🧾 기록', () => mergeLogSheet()]);
      } catch (e) { busy(go, false); toast(e.message || String(e), 7000); }
    };
    const skipBtn = h('button', { class: 'btn', onclick: async () => { for (const r of rows.filter((x) => !x.on)) ms.pick[chgKey(r.c)] = { v: 'no', id: r.c.id }; await persist(); close(); toast('체크 안 한 것은 "안 넣기"로 적어 뒀어요 (나중에 다시 고를 수 있어요)', 5000); } }, '안 고른 건 안 넣기');
    const close = sheet('🧩 원본에 반영',
      h('p', { class: 'hint' }, `"${p.title}"에서 원본 봇과 달라진 것이에요. 넣을 것만 체크하세요. 몸·시기·새 능력은 원본의 '지금'을 두고 ⏳ 새 시기로 넣는 게 기본이에요. 🔒 작가 전용 줄과 [관계·자동] 칸은 안 건드리고, 넣기 전 상태는 🕘 버전 기록에도 남아요.`),
      h('div', { class: 'pw-seg' }, h('button', { onclick: () => setAll('rec') }, '추천만'), h('button', { onclick: () => setAll(true) }, '전부'), h('button', { onclick: () => setAll(false) }, '전부 끄기')),
      body,
      h('div', { class: 'row', style: { gap: '6px', marginTop: '10px' } }, skipBtn, go),
      h('div', { class: 'row', style: { gap: '6px', marginTop: '6px' } },
        h('button', { class: 'btn small', onclick: () => mergeLogSheet() }, `🧾 반영 기록${ms.log.length ? ' ' + ms.log.length : ''}`),
        h('div', { class: 'grow' }),
        h('button', { class: 'btn small ai', onclick: (e) => mergeToBot(p, e.currentTarget, '✨ 로어 글까지 AI로 다듬어 넣기') }, '✨ 로어 글까지 AI로 다듬어 넣기')));
    paint();
  };
  // 🕰 이 이야기에서 바뀐 것: 몸·능력·등급·관계… 원본 봇과 달라진 것을 시간순으로 (원본에 반영할지는 🧩에서 골라요)
  const chgPickOf = (c) => { const x = ((p.merge || {}).pick || {})[chgKey(c)]; if (!x) return ''; if (typeof x === 'string') return x; if (x.id === c.id) return x.v; const pc = (p.mem.chg || []).find((y) => y.id === x.id); return pc && (c.at || 0) <= (pc.at || 0) ? x.v : ''; };
  const CHG_PILL = { '': ['아직', 'p0'], yes: ['반영함', 'p1'], no: ['안 넣기', 'p2'], later: ['나중에', 'p0'] };
  const chgSheet = async (pre = {}) => {
    if (!p.mem.chg) { chgBackfill(p.mem, b); await persist(); }
    let kinds = pre.kinds || '', who = pre.who || '', onlyOpen = false, newest = true;
    const list = h('div', { class: 'chg-list' });
    const whoSel = h('select', { class: 'chg-who', onchange: () => { who = whoSel.value; paint(); } });
    const chips = h('div', { class: 'chg-chips' });
    const paint = () => {
      const all = p.mem.chg || [];
      const people = [...new Set(all.map((c) => c.who).filter(Boolean))].sort();
      whoSel.replaceChildren(h('option', { value: '' }, '👤 모든 인물'), ...people.map((n) => h('option', { value: n, selected: n === who }, n)));
      chips.replaceChildren(...CHG_FILTERS.map(([k, label]) => h('button', { class: 'chg-chip' + (k === kinds ? ' on' : ''), onclick: () => { kinds = k; paint(); } }, label)),
        h('button', { class: 'chg-chip' + (onlyOpen ? ' on' : ''), onclick: () => { onlyOpen = !onlyOpen; paint(); } }, '아직 안 고른 것만'));
      const ks = kinds ? kinds.split(',') : null;
      let rows = all.filter((c) => (!ks || ks.includes(c.kind)) && (!who || c.who === who || String(c.who).split(' ↔ ').includes(who)) && (!onlyOpen || !chgPickOf(c)));
      if (newest) rows = rows.slice().reverse();
      const groups = []; for (const c of rows) { const d = dayLabel(c.when) || '날짜 모름'; let g = groups[groups.length - 1]; if (!g || g.d !== d) groups.push(g = { d, items: [] }); g.items.push(c); }
      list.replaceChildren(...(groups.length ? groups.flatMap((g) => [h('div', { class: 'chg-day' }, g.d),
        ...g.items.map((c) => { const k = CHG_KIND[c.kind] || { icon: '•', name: c.kind }; const [pl, pc] = CHG_PILL[chgPickOf(c)] || CHG_PILL['']; const tm = timeOf(c.when);
          return h('div', { class: 'chg-ev k-' + c.kind },
            h('div', { class: 'chg-h' }, h('span', { class: 'chg-ic' }, k.icon), h('b', { class: 'grow' }, c.kind === 'new' ? `${c.what} 「${c.who}」` : c.kind === 'rel' ? c.who : `${c.who}${c.who && c.what && c.kind !== 'body' ? ' · ' : ''}${c.kind === 'body' ? '' : c.what}`), h('span', { class: 'chg-pill ' + pc }, pl)),
            h('div', { class: 'chg-s' }, c.from ? h('span', { class: 'chg-old' }, c.from) : null, c.from ? ' → ' : '', c.to),
            c.why && h('div', { class: 'chg-q' }, '까닭: ' + c.why),
            h('div', { class: 'chg-q' }, [k.name, tm, k.time ? '⏳ 시기로 반영할 수 있어요' : ''].filter(Boolean).join(' · '),
              Number.isInteger(c.msg) && h('button', { class: 'chg-go', onclick: () => { close(); jumpTo(c.msg); } }, '↪ 장면 보기')));
        })])
        : [h('p', { class: 'hint' }, all.length ? '고른 조건에 맞는 게 없어요.' : '아직 바뀐 게 없어요. 이야기가 진행되면서 몸·능력·등급·관계·소속이 바뀌면 여기에 날짜와 함께 쌓여요.')]));
    };
    const ord = h('button', { class: 'btn small', onclick: () => { newest = !newest; ord.textContent = newest ? '최근부터 ⇅' : '처음부터 ⇅'; paint(); } }, '최근부터 ⇅');
    const close = sheet(`🕰 이 이야기에서 바뀐 것${(p.mem.chg || []).length ? ` · ${p.mem.chg.length}` : ''}`,
      h('p', { class: 'hint' }, '원본 봇은 그대로예요. 이 이야기에서 달라진 몸·능력·등급·관계·소속이 쌓여요. 원본에 넣을지는 나중에 항목마다 골라요. 대화를 지우거나 다시 쓰면 그 뒤 기록도 같이 사라져요.'),
      chips, h('div', { class: 'row', style: { gap: '6px', margin: '6px 0' } }, whoSel, h('div', { class: 'grow' }), ord), list);
    paint();
  };
  const timelineSheet = () => {
    const m = p.mem; const ew = m.eventWhen || []; const calc = K.calOf(b);
    const groups = []; let last = '';
    m.events.forEach((e, i) => {
      if (ew[i]) last = ew[i];
      const day = dayLabel(last) || '날짜를 적기 전';
      let g = groups[groups.length - 1];
      if (!g || g.day !== day) groups.push(g = { day, items: [], year: K.yearOfWhen(calc, day) });
      g.items.push({ e, t: timeOf(last), at: (m.eventAt || [])[i] });
    });
    let newest = true, q = '';
    const list = h('div', { class: 'tl' });
    const paint = () => {
      const qq = q.trim().toLowerCase();
      let gs = groups.map((g) => ({ day: g.day, year: g.year, items: qq ? g.items.filter((x) => (x.e + ' ' + g.day).toLowerCase().includes(qq)) : g.items })).filter((g) => g.items.length);
      if (newest) gs = gs.slice().reverse();
      const openN = qq ? 30 : 3;
      let lastYear;
      list.replaceChildren(...(gs.length ? gs.flatMap((g, gi) => [calc && g.year !== lastYear ? (lastYear = g.year, h('div', { class: 'tl-year' }, g.year ? `${g.year}년` : '날짜 기준 없음')) : '', h('details', { class: 'tl-day', open: gi < openN ? '' : null },
        h('summary', {}, h('b', {}, calc && g.year ? K.fmtWhen(calc, g.day) : g.day), h('span', {}, `${g.items.length}건`)),
        h('ul', {}, g.items.map((x, k) => h('li', { class: Number.isInteger(x.at) ? 'go' : '', title: Number.isInteger(x.at) ? '누르면 그 대화로 가요' : '', onclick: () => { if (Number.isInteger(x.at)) { close(); jumpTo(x.at); } } }, x.t && (!k || g.items[k - 1].t !== x.t) ? h('span', { class: 'tl-t' }, x.t) : '', x.e))))])
        : [h('p', { class: 'hint' }, qq ? '찾는 말이 들어간 사건이 없어요.' : '아직 적힌 사건이 없어요. 두 번 주고받을 때마다 일어난 일이 날짜와 함께 여기에 쌓여요.')]));
    };
    const ord = h('button', { class: 'btn small', onclick: () => { newest = !newest; ord.textContent = newest ? '최근 일부터 ⇅' : '처음부터 ⇅'; paint(); } }, '최근 일부터 ⇅');
    const close = sheet('🗓 세계 연표',
      h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, `${m.when ? `지금은 ${cw(m.when)} · ` : ''}사건 ${m.events.length}건 · ${groups.length}개 날짜 · 사건을 누르면 그 대화로 가요`),
      (p.mem.posters || []).length ? h('button', { class: 'btn small', style: { margin: '0 0 8px' }, onclick: () => { close(); posterSheet(); } }, `🎞 장 포스터 ${p.mem.posters.length}장 보기`) : '',
      h('div', { class: 'row', style: { gap: '6px', marginBottom: '8px' } }, h('input', { class: 'grow', placeholder: '사건·인물 찾기', oninput: (e) => { q = e.target.value; paint(); } }), ord),
      list);
    paint();
  };
  // ---------- 🎞 장 포스터: 한 장(챕터)이 끝나 장 요약이 만들어지면, 그 장의 명장면 삽화 + 제목 + 한 줄 + 날짜를 포스터로 만들어 둬요 ----------
  // 그림은 이미 그려진 삽화에서만 골라요 (새로 그리지 않아서 공방 비용이 안 들어요). 삽화가 없으면 인물 대표 그림, 그것도 없으면 글자만.
  const posterCands = (po) => {
    const done = (p.illust || []).filter((x) => x.state === 'done' && !illHidden(x) && Number.isInteger(x.at));
    const ref = po.bestAt != null ? po.bestAt : (po.from != null ? (po.from + po.to) / 2 : 0);
    const mine = po.from != null ? done.filter((x) => x.at >= po.from - 1 && x.at <= po.to + 1).sort((x, y) => Math.abs(x.at - ref) - Math.abs(y.at - ref)) : [];
    const out = mine.map((x) => ({ k: 'ill', id: x.id }));
    for (const nm of [po.who, b.name]) { if (!nm) continue; const im = faceRef(b, nm) || (nm === b.name ? faceRef(b, nm, { main: true }) : null); if (im && !out.some((c) => c.k === 'face' && c.name === nm)) out.push({ k: 'face', name: nm }); }
    return out;
  };
  const posterImg = async (c) => {
    if (!c) return null;
    let blob = null;
    if (c.k === 'ill') blob = await ageBlob(c.id);
    else { const im = faceRef(b, c.name) || (c.name === b.name ? faceRef(b, c.name, { main: true }) : null); blob = im && im.blob; }
    if (!blob) return null;
    try { return await createImageBitmap(blob); } catch { return null; }
  };
  const posterPick = (po) => { const cs = posterCands(po); return cs.find((c) => (c.k === 'ill' ? c.id : 'f:' + c.name) === po.pic) || cs[0] || null; };
  const posterDays = (po) => (po.d0 == null ? '' : po.d1 != null && po.d1 !== po.d0 ? `D+${po.d0} ~ D+${po.d1}` : `D+${po.d0}`);
  // 포스터 한 장을 그림으로 (W는 가로 픽셀, 세로는 4:3 비율로 1.333배)
  const posterBlob = async (po, W = 1080) => {
    const H = Math.round(W * 4 / 3), u = W / 1080, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); const font = '"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif';
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#2b2550'); bg.addColorStop(1, '#12101f'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const img = await posterImg(posterPick(po));
    if (img) { const th = H * 0.72, s = Math.max(W / img.width, th / img.height), dw = img.width * s, dh = img.height * s; g.drawImage(img, (W - dw) / 2, Math.min(0, (th - dh) * 0.25), dw, dh); }
    else { g.fillStyle = '#ffffff10'; g.font = `700 ${Math.round(520 * u)}px ${font}`; g.textAlign = 'center'; g.fillText(String(po.n), W / 2, H * 0.52); g.textAlign = 'left'; }
    const ov = g.createLinearGradient(0, H * 0.38, 0, H); ov.addColorStop(0, '#12101f00'); ov.addColorStop(0.62, '#12101ff0'); ov.addColorStop(1, '#12101f'); g.fillStyle = ov; g.fillRect(0, H * 0.38, W, H * 0.62);
    const sh = g.createLinearGradient(0, 0, 0, H * 0.16); sh.addColorStop(0, '#000000a0'); sh.addColorStop(1, '#00000000'); g.fillStyle = sh; g.fillRect(0, 0, W, H * 0.16);
    const wrap = (t, mx, max) => { const out = []; let cur = ''; for (const ch of String(t)) { if (g.measureText(cur + ch).width > mx && cur) { out.push(cur); cur = ch.trim() ? ch : ''; } else cur += ch; } if (cur) out.push(cur); return out.slice(0, max); };
    const X = 72 * u; g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.font = `700 ${Math.round(34 * u)}px ${font}`; g.fillText(`${po.n}장 · CHAPTER`, X, 92 * u);
    const dl = posterDays(po); if (dl) { g.textAlign = 'right'; g.fillText(dl, W - X, 92 * u); g.textAlign = 'left'; }
    const ttl = String(po.title || '').replace(/^\d+장\.\s*/, '');
    g.font = `800 ${Math.round(92 * u)}px ${font}`; g.fillStyle = '#fff'; const tl = wrap(ttl, W - 2 * X, 2);
    g.font = `500 ${Math.round(42 * u)}px ${font}`; const ll = wrap(po.line || '', W - 2 * X, 3);
    const lh = 60 * u, th = 112 * u; let y = H - 128 * u - ll.length * lh - 34 * u;
    g.fillStyle = '#b9adff'; g.fillRect(X, y - tl.length * th - 6 * u, 90 * u, 7 * u);
    g.font = `800 ${Math.round(92 * u)}px ${font}`; g.fillStyle = '#fff'; g.shadowColor = '#000c'; g.shadowBlur = 18 * u;
    y -= (tl.length - 1) * th; tl.forEach((t, i) => g.fillText(t, X, y + i * th)); y += (tl.length - 1) * th + 34 * u + 40 * u; g.shadowBlur = 0;
    g.font = `500 ${Math.round(42 * u)}px ${font}`; g.fillStyle = '#d8d2ff'; ll.forEach((t, i) => g.fillText(t, X, y + i * lh));
    g.font = `500 ${Math.round(30 * u)}px ${font}`; g.fillStyle = '#9d96c8'; g.fillText(clip(`${b.name || ''} · ${p.title || ''}`, 40), X, H - 60 * u);
    return await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.92));
  };
  function posterCard(po) {
    if (readOf().fxChap === false) return;
    posterBlob(po, 540).then((bl) => {
      if (!bl) return; const url = URL.createObjectURL(bl);
      const el = h('div', { class: 'postcard' }, h('img', { src: url, alt: '' }), h('small', {}, '🎞 장 포스터 · 연표에서 다시 봐요'));
      const done = () => { if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => { el.remove(); URL.revokeObjectURL(url); }, 420); };
      el.onclick = done; document.body.append(el); setTimeout(done, 5500);
    }).catch(() => {});
  }
  const posterOpen = async (po) => {
    const im = h('img', { class: 'postbig', alt: po.title });
    let url = '', cur = null;
    const paint = async () => { const bl = await posterBlob(po, 1080); cur = bl; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(bl); im.src = url; };
    const ti = h('input', { class: 'grow', value: String(po.title || '').replace(/^\d+장\.\s*/, ''), placeholder: '장 제목' });
    const li = h('input', { class: 'grow', value: po.line || '', placeholder: '한 줄 요약' });
    const save = async () => { po.title = `${po.n}장. ${ti.value.trim()}`; po.line = li.value.trim(); await playSave(p); await paint(); };
    const c = sheet(`🎞 ${po.n}장 포스터`, h('div', { class: 'postwrap' }, im),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', margin: '8px 0' } },
        h('button', { class: 'btn primary', onclick: async () => {
          if (!cur) return; const file = new File([cur], safeName(`${b.name}_${po.n}장_포스터`) + '.jpg', { type: 'image/jpeg' });
          if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file], title: po.title }); return; } catch (e) { if (e.name === 'AbortError') return; } }
          download(cur, file.name); toast('이미지로 저장했어요');
        } }, '💾 이미지로 저장'),
        h('button', { class: 'btn', onclick: async () => { const cs = posterCands(po); if (cs.length < 2) return toast(cs.length ? '고를 다른 그림이 없어요 (이 장 삽화가 한 장뿐이에요)' : '고를 그림이 없어요'); const k = cs.indexOf(posterPick(po)); const n = cs[(k + 1) % cs.length]; po.pic = n.k === 'ill' ? n.id : 'f:' + n.name; await playSave(p); paint(); } }, '🖼 그림 바꾸기'),
        h('button', { class: 'btn', onclick: () => { c(); jumpTo(po.bestAt != null ? po.bestAt : po.from != null ? po.from : 0); } }, '그 장면으로 가기')),
      h('div', { class: 'row', style: { gap: '6px', margin: '4px 0' } }, h('b', { style: { width: '3.2em', flex: 'none' } }, '제목'), ti), h('div', { class: 'row', style: { gap: '6px', margin: '4px 0' } }, h('b', { style: { width: '3.2em', flex: 'none' } }, '한 줄'), li),
      h('button', { class: 'btn small', onclick: save }, '문구 바꿔 다시 만들기'));
    paint();
  };
  const posterSheet = async () => {
    const list = h('div', { class: 'postgrid' });
    const c = sheet('🎞 장 포스터', h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, '한 장(20건 가량의 사건)이 끝날 때마다 그 장의 명장면 삽화 + 제목 + 한 줄 + 날짜로 자동으로 만들어져요. 눌러서 크게 보고 이미지로 저장해요.'), list);
    const paint = async () => {
      const ps = (p.mem.posters || []).slice().reverse();
      if (!ps.length) {
        const old = (p.mem.chapters || []).filter((x) => /^\d+장\./.test(x.title));
        list.replaceChildren(h('p', { class: 'hint' }, '아직 끝난 장이 없어요. 사건이 20건쯤 쌓이면 한 장이 끝나고 포스터가 생겨요.'),
          old.length ? h('button', { class: 'btn small', onclick: async () => { p.mem.posters = old.map((x) => ({ n: parseInt(x.title, 10), title: x.title, line: String(x.text || '').split(/(?<=[.!?。])\s/)[0].slice(0, 60), from: null, to: null, bestAt: null, who: '', d0: null, d1: null, t: Date.now() })); await playSave(p); paint(); } }, `지난 ${old.length}개 장도 포스터로 만들기 (글자만)`) : '');
        return;
      }
      list.replaceChildren(...ps.map((po) => h('button', { class: 'postthumb', onclick: () => posterOpen(po) }, h('small', {}, '…'))));
      ps.forEach(async (po, i) => { try { const bl = await posterBlob(po, 360); const u = URL.createObjectURL(bl); list.children[i].replaceChildren(h('img', { src: u, alt: po.title }), h('b', {}, clip(String(po.title).replace(/^\d+장\.\s*/, ''), 16)), h('small', {}, `${po.n}장${posterDays(po) ? ' · ' + posterDays(po) : ''}`)); } catch {} });
    };
    paint();
  };
  const faceUrls = new Map();
  const faceOf = (name) => {
    if (faceUrls.has(name)) return faceUrls.get(name);
    const im = faceRef(b, name) || (name === b.name ? faceRef(b, name, { main: true }) : null) || (b.images || []).find((x) => x.who === name && !x.stage && x.blob && x.blob.size > 0);
    const u = im ? URL.createObjectURL(im.blob) : '';
    faceUrls.set(name, u);
    return u;
  };
  // 🗺 세계 지도 (전체 화면): 인물 근황의 '있는 곳'이 얼굴 핀으로, 균열·출몰·전투가 표시로 올라와요
  const mapPage = (focusName) => {
    if (mapOpen) { if (focusName) mapOpen.focus(focusName); return; }
    const host = h('div', {});
    const pg = h('div', { class: 'wmpage' },
      h('div', { class: 'wmpage-h' }, h('button', { class: 'btn ghost', onclick: () => close() }, '‹ 이야기로'), h('b', {}, `🗺 세계 지도 · ${p.title}`)),
      host);
    document.body.append(pg);
    let handle = null, want = focusName;
    const close = () => { if (!mapOpen) return; pg.remove(); if (handle) handle.destroy(); mapOpen = null; };
    mapOpen = { close, focus: (n) => (handle ? handle.focus('P:' + n) : (want = n)), refresh: () => handle && handle.refresh() };
    mountWorldMap(host, playMapModel(b, p, { save: persist, onCast: () => castSheet() })).then((hd) => {
      handle = hd;
      if (!pg.isConnected) return hd.destroy();
      if (want) setTimeout(() => hd.focus('P:' + want), 300);
    });
  };
  // ---------- 🧠 기억 점검: 오래전 대화에서 문제를 내고, Claude가 "기억만 보고" 맞히는지 확인해요. 틀린 건 기억에 채워요 ----------
  const memCheckRun = async (say) => {
    await recQ;
    const msgs = E.messages(); const keep = p.opts.keep || 0;
    const cutAt = keep > 0 ? msgs.length - keep : 0;
    if (cutAt < 8) throw new Error(keep > 0 ? `아직 점검할 만큼 길지 않아요. 최근 ${keep}개는 원문 그대로 보내서 잊을 일이 없어요 (지금 ${msgs.length}개)` : '설정에서 "전부 (기억 안 씀)"을 골라서, 대화를 모두 원문으로 보내고 있어요. 점검할 기억이 없어요');
    // 문제를 낼 자리: 사건이 적힌 곳을 이야기 전체에서 고르게 5곳 (없으면 4번째 말마다)
    const bad = warnSkip(p); // 경고가 뜬 채 남은 답은 문제로 내지 않아요 (틀린 내용일 수 있어서)
    const ok = (a) => Number.isInteger(a) && a >= 0 && a < cutAt - 1 && !bad.has(a);
    let spots = [...new Set((p.mem.eventAt || []).filter(ok))].sort((x, y) => x - y);
    if (spots.length < 3) { spots = []; for (let i = 0; i < cutAt - 1; i += 4) if (!bad.has(i)) spots.push(i); }
    // 5문제 중 2문제는 죽음·약속·비밀·영구 변화가 적힌 자리에서 (길게 가면 제일 먼저 어긋나는 것들이에요), 나머지는 이야기 전체에서 고르게
    const key = [...new Set((p.mem.facts || []).filter((f) => f && f.src !== 'user' && ['death', 'promise', 'secret', 'change'].includes(f.kind)).map((f) => (p.mem.eventAt || []).filter((a) => ok(a) && a <= (f.at || 0)).pop()).filter((a) => a != null))];
    const kPick = key.sort(() => Math.random() - 0.5).slice(0, 2);
    const rest0 = spots.filter((a) => !kPick.includes(a)); const N = Math.min(5 - kPick.length, rest0.length);
    const picks = [...kPick, ...Array.from({ length: N }, (_, k) => rest0[Math.min(rest0.length - 1, Math.floor((k + Math.random()) * rest0.length / N))])].filter((v, i, a) => v != null && a.indexOf(v) === i).sort((x, y) => x - y);
    // 발췌: "이야기 이어가기" 같은 빈 말은 빼고, 실제 내용이 있는 말 4개까지
    const filler = (m) => m.role === 'user' && /^\s*(?:이야기\s*이어가기|계속|ㄱ+|\.+)?\s*$/.test(String(m.data || ''));
    const excerpt = (at) => { const out = []; for (let i = at; i < cutAt && out.length < 4; i++) if (!filler(msgs[i]) && !bad.has(i)) out.push(clip(msgText(msgs[i], b, user).replace(/<gb-buzz>[\s\S]*?<\/gb-buzz>/g, ''), 900)); return out.join('\n'); };
    say(`오래전 대화 ${picks.length}곳에서 문제를 만드는 중… (1/3)`);
    const qz = await ai.chatJson(state.settings, ai.PLAY_QUIZ_SYSTEM, picks.map((at, i) => `### 발췌 ${i} (${at + 1}번째 말 무렵)\n${excerpt(at)}`).join('\n\n'), { maxTokens: 2500 });
    const quiz = (Array.isArray(qz.quiz) ? qz.quiz : []).filter((x) => x && picks[+x.i] != null && String(x.q || '').trim() && String(x.a || '').trim()).map((x) => ({ at: picks[+x.i], q: String(x.q).trim(), truth: String(x.a).trim() }));
    if (!quiz.length) throw new Error('문제를 만들지 못했어요. 다시 해 주세요');
    // 응시: 이야기를 쓸 때 Claude가 실제로 받는 기억(늘 넣는 기억 + 그 질문에 걸리는 위키 + 옛 기억 찾기)만 보여 줘요
    const base = memLore(p.mem).filter((l) => l.always && !/작가 개입/.test(l.name));
    const view = (q) => { const low = q.toLowerCase(); const hit = memLore(p.mem).filter((l) => !l.always && String(l.key || '').split(',').some((k) => k.trim() && low.includes(k.trim().toLowerCase()))).slice(0, 8); const rc = recallOld(p.mem, msgs, keep, q, b, user, '', warnSkip(p)); return [...hit.map((l) => l.content), rc && `[관련된 옛 기억]\n${rc}`].filter(Boolean).join('\n\n') || '(떠오르는 기억 없음)'; };
    say('기억만 보고 답하게 하는 중… (2/3)');
    const an = await ai.chatJson(state.settings, ai.PLAY_QUIZ_ANSWER_SYSTEM, `[늘 아는 기억]\n${cut(base.map((l) => l.content).join('\n\n'), 14000) || '(없음)'}\n\n${quiz.map((x, i) => `### 질문 ${i}\n${x.q}\n이 질문에서 떠오르는 기억:\n${cut(view(x.q), 3500)}`).join('\n\n')}`, { maxTokens: 2000 });
    for (const x of Array.isArray(an.answers) ? an.answers : []) if (quiz[+x.i]) quiz[+x.i].got = String(x.a || '').trim();
    say('채점하는 중… (3/3)');
    const gr = await ai.chatJson(state.settings, ai.PLAY_QUIZ_GRADE_SYSTEM, `위키 문서 이름: ${p.mem.wiki.map((w) => w.name).slice(0, 150).join(', ') || '(없음)'}\n\n${quiz.map((x, i) => `### ${i}\n질문: ${x.q}\n정답: ${x.truth}\n응시자의 답: ${x.got || '모름'}`).join('\n\n')}`, { maxTokens: 2500 });
    for (const g of Array.isArray(gr.grades) ? gr.grades : []) { const x = quiz[+g.i]; if (!x) continue; x.ok = ['yes', 'part', 'no'].includes(g.ok) ? g.ok : 'no'; x.note = String(g.note || '').trim().slice(0, 160); const f = g.fix || {}; if (x.ok !== 'yes' && String(f.line || '').trim()) x.fix = { name: String(f.name || '').trim().slice(0, 40), keys: (Array.isArray(f.keys) ? f.keys : []).map((k) => String(k).trim()).filter((k) => k.length >= 2).slice(0, 4), line: String(f.line).trim().slice(0, 300) }; }
    for (const x of quiz) if (!x.ok) { x.ok = 'no'; x.note ||= '채점을 받지 못했어요'; }
    p.memCheck = { time: Date.now(), total: msgs.length, items: quiz };
    plog(`🧠 기억 점검: ${quiz.length}문제 중 ${quiz.filter((x) => x.ok === 'yes').length}개 기억함`);
    await persist();
  };
  // 기억(위키)에 사실 한 줄을 적어 넣어요. 손으로 잠근 문서는 건드리지 않아요
  const addFact = (f, tag = '') => {
    const cur = p.mem.wiki.find((w) => w.name === f.name || (w.keys || []).includes(f.name));
    if (cur && cur.locked) return false;
    const line = (tag ? tag + ' ' : '') + f.line;
    if (cur) { if (!cur.text.includes(f.line)) cur.text = (cur.text.trim() + '\n- ' + line).slice(0, 1400); cur.keys = [...new Set([...(cur.keys || []), ...(f.keys || [])])].slice(0, 6); cur.updatedAt = E.messages().length; if (cur.policy === 'off') cur.policy = 'auto'; }
    else p.mem.wiki.push({ id: crypto.randomUUID(), name: f.name || clip(f.line, 14), kind: 'event', keys: [...new Set([f.name, ...(f.keys || [])].filter(Boolean))].slice(0, 5), text: '- ' + line, policy: 'auto', updatedAt: E.messages().length });
    return true;
  };
  const memCheckFix = async () => {
    await recQ;
    let n = 0;
    for (const x of (p.memCheck || {}).items || []) {
      if (x.ok === 'yes' || !x.fix || x.fixed) continue;
      if (!addFact(x.fix)) continue;
      x.fixed = true; n++;
    }
    if (n) { applyMem(); await persist(); status(); plog(`🧠 빠진 기억 ${n}개를 채웠어요`); }
    return n;
  };
  // 🔍 설정 모순 검사 (보조 모델 1번)
  const contraRun = async () => {
    await recQ;
    const m = p.mem;
    if (!m.events.length && !m.wiki.length) throw new Error('아직 기록된 내용이 없어요. 이야기를 조금 더 진행한 뒤에 해 주세요');
    const ev = m.events.map((e, i) => `${(m.eventWhen || [])[i] ? `[${m.eventWhen[i]}] ` : ''}${e}`);
    const txt = [
      `■ 봇 설정\n${cut(fullContext(b, 9000).text, 9000)}`,
      m.now && `■ 지금 상황\n${m.now}`, m.when && `■ 지금 시점: ${cw(m.when)}`,
      [...m.arcs, ...m.chapters].length && `■ 지난 줄거리\n${cut([...m.arcs, ...m.chapters].map((x) => `${x.title}: ${x.text}`).join('\n'), 4000)}`,
      ev.length && `■ 사건 연표 (오래된 순)\n${cut(ev.slice(-120).join('\n'), 6000)}`,
      Object.keys(m.cast || {}).length && `■ 인물 근황\n${Object.entries(m.cast).map(([n, c]) => `${n}: ${c.where || '?'} / ${c.doing || ''} / ${c.state || '멀쩡'}${c.when ? ` (${cw(c.when)})` : ''}`).join('\n')}`,
      Object.keys(m.rels || {}).length && `■ 인물 사이 관계\n${Object.values(m.rels).map((r) => `${r.a}↔${r.b}: ${r.hist.map((x) => x.label + (x.when ? `(${cw(x.when)})` : '')).join(' → ')}`).join('\n')}`,
      Object.keys(m.looks || {}).length && `■ 몸의 변화·시기\n${Object.entries(m.looks).map(([n, lk]) => `${n}: ${[lk.age && `시기 ${lk.age.label || ''} ${lk.age.ko || ''}`, lk.perm && lk.perm.ko].filter(Boolean).join(' / ')}`).filter((l) => l.length > 6).join('\n')}`,
      m.wiki.length && `■ 위키\n${cut(m.wiki.map((w) => `## ${w.name} [${w.kind}] ${clip(w.text, 320)}`).join('\n'), 9000)}`,
    ].filter(Boolean).join('\n\n');
    const j = await ai.chatJson(state.settings, ai.PLAY_CONTRADICT_SYSTEM, txt, { maxTokens: 2500 });
    const issues = (Array.isArray(j.issues) ? j.issues : []).filter((x) => x && String(x.problem || '').trim()).slice(0, 8).map((x) => ({ problem: String(x.problem).trim(), fix: String(x.fix || '').trim(), name: String(x.name || '').trim().slice(0, 40), keys: (Array.isArray(x.keys) ? x.keys : []).map((k) => String(k).trim()).filter((k) => k.length >= 2).slice(0, 4), line: String(x.line || '').trim().slice(0, 300) }));
    p.memContra = { time: Date.now(), total: E.messages().length, issues };
    plog(`🔍 설정 모순 검사: ${issues.length}개 찾음`);
    await persist();
  };
  const contraSheet = () => {
    const r = p.memContra;
    const info2 = h('p', { class: 'hint' }, '');
    let c = () => {};
    c = sheet('🔍 설정 모순 검사',
      h('p', { class: 'hint' }, '봇 설정과 이야기 기록(연표·위키·관계·근황)을 한꺼번에 읽고 앞뒤가 안 맞는 곳을 찾아요. 보조 모델을 1번 불러요. 정정할 사실이 있으면 한 번 눌러 기억에 적어 둬요. 그러면 Claude가 그 사실을 따라 이어 써요.'),
      h('button', { class: 'btn primary', style: { width: '100%' }, onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true; info2.replaceChildren(h('span', { class: 'spin' }), ' 읽고 비교하는 중…');
        try { await contraRun(); c(); contraSheet(); } catch (er) { btn.disabled = false; info2.textContent = '못 했어요: ' + (er.message || er); }
      } }, r ? '🔍 다시 검사하기' : '🔍 검사 시작'),
      info2,
      r ? h('div', { 'data-contra': '1' },
        h('p', {}, h('b', {}, r.issues.length ? `어긋난 곳 ${r.issues.length}개` : '어긋난 곳을 못 찾았어요'), h('span', { class: 'hint' }, ` · ${new Date(r.time).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })} · 대화 ${r.total}개일 때`)),
        r.issues.map((x) => h('div', { class: 'diff' },
          h('div', {}, h('b', {}, '⚠️ ' + x.problem)),
          x.fix ? h('div', { class: 'hint', style: { margin: '4px 0 0' } }, '➜ ' + x.fix) : '',
          x.fixed ? h('div', { class: 'hint', style: { margin: '4px 0 0' } }, `🩹 기억에 적었어요 (📖 ${x.name})`)
            : x.line ? h('button', { class: 'btn small', style: { marginTop: '6px' }, onclick: async () => { await recQ; if (!addFact({ name: x.name, keys: x.keys, line: x.line }, '[정정]')) return toast('잠긴 문서라 못 적었어요'); x.fixed = true; applyMem(); await persist(); status(); c(); contraSheet(); } }, `🩹 정정 적기: ${clip(x.line, 60)}`) : h('div', { class: 'hint', style: { margin: '4px 0 0' } }, '어느 쪽이 맞는지 정해 주세요. 📖 이야기 기록에서 직접 고칠 수 있어요.')))) : '');
  };
  const memCheckSheet = () => {
    const r = p.memCheck; const keep = p.opts.keep || 0;
    const mark = { yes: '✅', part: '🟡', no: '❌' };
    const todo = r ? r.items.filter((x) => x.ok !== 'yes' && x.fix && !x.fixed).length : 0;
    const info2 = h('p', { class: 'hint' }, '');
    // 점검할 만큼 길지 않으면 미리 알려 줘요 (버튼을 눌러야 알게 되지 않게)
    const nMsg = E.messages().length; const oldN = keep > 0 ? nMsg - keep : nMsg;
    const tooShort = keep > 0 ? oldN < 8 : false;
    if (tooShort) info2.textContent = `아직 점검할 만큼 길지 않아요. 최근 ${keep}개는 원문 그대로 보내서 잊을 일이 없어요. 대화가 ${keep + 8}개를 넘으면 점검할 수 있어요 (지금 ${nMsg}개).`;
    let c = () => {};
    c = sheet('🧠 기억 점검',
      h('p', { class: 'hint' }, `오래전 대화에서 문제를 내고, Claude가 이야기를 쓸 때 받는 "기억"만 보고 맞히는지 확인해요. 틀린 건 한 번 눌러 기억에 채울 수 있어요. 최근 ${keep || '모든'}개는 원문 그대로 보내니 그보다 앞의 대화만 물어봐요. 보조 모델을 3번 불러요 (이야기 답 한 번보다 적게 써요).`),
      h('button', { class: 'btn primary', style: { width: '100%' }, onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try { await memCheckRun((t) => info2.replaceChildren(h('span', { class: 'spin' }), ' ' + t)); c(); memCheckSheet(); }
        catch (er) { btn.disabled = false; info2.textContent = '못 했어요: ' + (er.message || er); }
      }, disabled: tooShort }, r ? '🧠 다시 점검하기 (다른 문제로)' : '🧠 점검 시작'),
      h('button', { class: 'btn', style: { width: '100%', marginTop: '6px' }, onclick: () => { c(); contraSheet(); } }, '🔍 설정 모순 검사 (앞뒤가 안 맞는 곳 찾기)'),
      info2,
      r ? h('div', { 'data-memcheck': '1' },
        h('p', {}, h('b', {}, `${r.items.length}문제 중 ${r.items.filter((x) => x.ok === 'yes').length}개 기억함`), h('span', { class: 'hint' }, ` · ${new Date(r.time).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })} · 대화 ${r.total}개일 때`)),
        r.items.map((x) => h('div', { class: 'diff' },
          h('div', {}, h('b', {}, `${mark[x.ok] || '❌'} ${x.q}`), h('span', { class: 'hint' }, ` (${x.at + 1}번째 말 무렵)`)),
          h('div', { class: 'hint', style: { margin: '4px 0 0' } }, '실제: ' + x.truth),
          h('div', { class: 'hint', style: { margin: '2px 0 0' } }, '기억으로 한 답: ' + (x.got || '모름')),
          x.ok !== 'yes' && x.note ? h('div', { class: 'hint', style: { margin: '2px 0 0' } }, '➜ ' + x.note) : '',
          x.fixed ? h('div', { class: 'hint', style: { margin: '2px 0 0' } }, `🩹 기억에 채웠어요${x.fix && x.fix.name ? ` (📖 ${x.fix.name})` : ''}`) : '')),
        todo ? h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: async () => { const n = await memCheckFix(); c(); toast(`🩹 빠진 기억 ${n}개를 채웠어요. 이제 그 이름이 나오면 Claude가 떠올려요`, 6000); memCheckSheet(); } }, `🩹 빠진 기억 ${todo}개 채우기`) : '',
        r.items.every((x) => x.ok === 'yes') ? h('p', { class: 'hint' }, '모두 기억하고 있어요.') : '') : '');
  };
  // ---------- 🧹 기억 정리: 옛 플레이에 쌓인 같은 내용 반복·낡은 경고를 지워요 (지우기 전 복사본을 남겨 되돌릴 수 있어요) ----------
  const cleanKey = 'memclean:' + p.id;
  const normT = (t) => String(t || '').toLowerCase().replace(/[\s​.,!?·…~\-—"'“”‘’()\[\]{}:;]/g, '');
  // 지우지 않고 세어만 볼 때(dry)도, 실제로 지울 때도 같은 규칙을 써요
  const memCleanPlan = (mem, warns, msgN, dry) => {
    const r = { wiki: 0, events: 0, facts: 0, threads: 0, warns: 0 };
    // 위키: 이름(또는 키)이 같은 문서는 하나로 (키 합치고, 고정·잠금 문서를 우선, 아니면 더 길게 적힌 쪽)
    const byName = new Map(); const wiki = [];
    for (const w of mem.wiki || []) {
      const k = normT(w.name); const o = k && byName.get(k);
      if (!o) { byName.set(k, w); wiki.push(w); continue; }
      r.wiki++;
      if (dry) continue;
      const keep = (o.pinned || o.locked) && !(w.pinned || w.locked) ? o : (w.pinned || w.locked) && !(o.pinned || o.locked) ? w : (String(w.text || '').length > String(o.text || '').length ? w : o);
      const other = keep === o ? w : o;
      keep.keys = [...new Set([...(keep.keys || []), ...(other.keys || [])].map((x) => String(x).trim()).filter(Boolean))].slice(0, 8);
      if (keep !== o) { wiki[wiki.indexOf(o)] = keep; byName.set(k, keep); }
    }
    if (!dry) mem.wiki = wiki;
    // 사건: 아직 장으로 안 묶인 줄(뒤쪽)에서만, 같은 문장이 반복된 것을 하나로 (장으로 묶인 앞부분은 번호가 어긋나지 않게 건드리지 않아요)
    const from = mem.chapteredTo || 0; const seen = new Set((mem.events || []).slice(0, from).map(normT));
    const ev = [], at = [], wh = [];
    (mem.events || []).forEach((e, i) => {
      if (i < from) { ev.push(e); at.push((mem.eventAt || [])[i]); wh.push((mem.eventWhen || [])[i]); return; }
      const k = normT(e);
      if (k && seen.has(k)) { r.events++; return; }
      seen.add(k); ev.push(e); at.push((mem.eventAt || [])[i]); wh.push((mem.eventWhen || [])[i]);
    });
    if (!dry && r.events) { mem.events = ev; mem.eventAt = at; if (mem.eventWhen) mem.eventWhen = wh; }
    // 사실·떡밥: 같은 문장 하나로 (잠금·사망 사실은 남기고, 끝난 쪽 표시를 살려요)
    const dedupe = (list, keyOf) => {
      const m = new Map(); const out = [];
      for (const x of list || []) {
        const k = keyOf(x); const o = k && m.get(k);
        if (!o || o.locked || x.locked) { if (k && !o) m.set(k, x); out.push(x); continue; }
        if (!o.done && x.done) { o.done = x.done; o.doneAt = x.doneAt; }
      }
      return out;
    };
    const f2 = dedupe(mem.facts, (f) => f && f.text ? (f.kind || '') + normT(f.text) : '');
    r.facts = (mem.facts || []).length - f2.length; if (!dry) mem.facts = f2;
    const t2 = dedupe(mem.threads, (t) => t && t.text ? normT(t.text) : '');
    r.threads = (mem.threads || []).length - t2.length; if (!dry) mem.threads = t2;
    // 낡은 경고: 이미 기록에 들어간 지 한참 된 안 열린 경고, 없어진 답을 가리키는 경고
    const w2 = (warns || []).filter((w) => w && w.at < msgN && (w.at >= msgN - 30 || w.at >= (mem.recordedTo || 0)));
    r.warns = (warns || []).length - w2.length;
    return { r, warns: dry ? warns : w2 };
  };
  // 🗜 오래된 삽화 줄이기: 최근 60개 말보다 오래된 삽화를 작은 그림(가로 640)으로 바꿔 저장 공간·메모리를 아껴요 (큰 원본은 사라져요)
  const OLD_ILL_KEEP = 60; const OLD_ILL_MIN = 250 * 1024;
  const oldIllList = async () => {
    const lim = E.messages().length - OLD_ILL_KEEP; const out = [];
    for (const x of p.illust || []) {
      if (x.state !== 'done' || !(x.at < lim) || x.slim) continue;
      const bl = await db.getKv(illKey(x)); if (bl && bl.size > OLD_ILL_MIN) out.push({ x, size: bl.size });
    }
    return out;
  };
  const slimOldIll = async (list, prog) => {
    let saved = 0, n = 0;
    for (const { x, size } of list) {
      try {
        const bl = await db.getKv(illKey(x)); if (!bl) continue;
        const bm = await createImageBitmap(bl, {}).catch(() => null); if (!bm) continue;
        const w = Math.min(640, bm.width), hgt = Math.round(bm.height * w / bm.width);
        const cv = document.createElement('canvas'); cv.width = w; cv.height = hgt; cv.getContext('2d').drawImage(bm, 0, 0, w, hgt); bm.close && bm.close();
        const nb = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.8));
        if (!nb || nb.size >= bl.size * 0.8) continue;
        await db.setKv(illKey(x), nb); x.slim = 1; saved += bl.size - nb.size; n++;
        if (imgUrls.has(x.id)) { try { URL.revokeObjectURL(imgUrls.get(x.id)); } catch {} imgUrls.delete(x.id); imgBlobs.delete(x.id); }
        if (cloud.configured(state.settings)) cloud.playBlobPut(state.settings, p.id, 'ill:' + x.id, nb).catch(() => {});
      } catch (e) { console.warn('삽화 줄이기 실패', e); }
      if (prog) prog(n, list.length);
    }
    await playSave(p);
    return { n, saved };
  };
  const memCleanSheet = async () => {
    const oldIll = await oldIllList();
    const oldMB = oldIll.reduce((a, o) => a + o.size, 0) / 1048576;
    const msgN = E.messages().length;
    const { r } = memCleanPlan(JSON.parse(JSON.stringify({ ...p.mem, prev: null })), p.warns, msgN, false);
    const total = r.wiki + r.events + r.facts + r.threads + r.warns;
    const back = await db.getKv(cleanKey);
    let c = () => {};
    c = sheet('🧹 기억 정리',
      h('p', { class: 'hint' }, '같은 내용이 여러 번 적힌 기록과, 이미 지나간 낡은 경고를 정리해요. 이야기 자체는 안 바뀌고, 하기 전 복사본을 남겨서 바로 되돌릴 수 있어요. (AI는 안 불러요 — 비용 없음)'),
      h('div', { class: 'diff' },
        h('div', {}, `📚 같은 이름 위키 문서 ${r.wiki}개 합치기`),
        h('div', {}, `🗓 같은 사건 줄 ${r.events}줄 (아직 장으로 안 묶인 부분)`),
        h('div', {}, `📌 같은 사실 ${r.facts}개 · 같은 떡밥 ${r.threads}개`),
        h('div', {}, `⚠️ 낡은 경고 ${r.warns}개`)),
      total ? h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: async () => {
        await recQ;
        await db.setKv(cleanKey, { time: Date.now(), mem: JSON.parse(JSON.stringify({ ...p.mem, prev: null })), warns: JSON.parse(JSON.stringify(p.warns || [])) });
        const out = memCleanPlan(p.mem, p.warns, E.messages().length, false); p.warns = out.warns;
        applyMem(); await playSave(p); status(); c(); toast(`🧹 ${total}개를 정리했어요`);
      } }, `🧹 ${total}개 정리하기`) : h('p', {}, '정리할 게 없어요 ✨'),
      back ? h('button', { class: 'btn', style: { width: '100%', marginTop: '8px' }, onclick: async () => {
        await recQ; Object.assign(p.mem, back.mem); p.warns = back.warns; await db.setKv(cleanKey, null);
        applyMem(); await playSave(p); status(); c(); toast('↩️ 정리 전으로 되돌렸어요');
      } }, `↩️ 방금 정리 되돌리기 (${new Date(back.time).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })})`) : '',
      oldIll.length ? h('div', { class: 'diff', style: { marginTop: '12px' } },
        h('div', {}, h('b', {}, `🗜 오래된 삽화 ${oldIll.length}장 (약 ${oldMB.toFixed(0)}MB)`)),
        h('p', { class: 'hint', style: { margin: '4px 0' } }, `최근 ${OLD_ILL_KEEP}개 말보다 앞에 있는 삽화를 작은 그림(가로 640)으로 줄여요. 앱이 덜 무겁고 폰이 덜 튕겨요. 큰 원본은 사라지니 아끼는 그림은 먼저 저장해 두세요.`),
        h('button', { class: 'btn', style: { width: '100%' }, onclick: async (e) => { const b0 = e.currentTarget; b0.disabled = true; const r = await slimOldIll(oldIll, (n, t) => { b0.textContent = `줄이는 중… ${n}/${t}`; }); c(); toast(`🗜 ${r.n}장 줄여서 ${(r.saved / 1048576).toFixed(0)}MB 아꼈어요`); } }, '🗜 오래된 삽화 줄이기')) : '');
  };
  // ---------- 💞 관계 변화: 두 사람 사이가 언제, 왜, 어떻게 달라졌는지 한눈에 ----------
  const relSheet = (who = '') => {
    const all = Object.values(p.mem.rels || {}).filter((r) => r && r.label).sort((x, y) => (y.at || 0) - (x.at || 0));
    const bondAll = Object.values(p.mem.bonds || {}).filter((r) => r && (r.like || r.trust)).sort((x, y) => ((y.hist.at(-1) || {}).at || 0) - ((x.hist.at(-1) || {}).at || 0));
    const people = [...new Set([...bondAll, ...all].flatMap((r) => [r.a, r.b]))];
    const bondList = who ? bondAll.filter((r) => r.a === who || r.b === who) : bondAll.slice(0, 12);
    const bar = (k, v) => h('div', { class: 'pb-bar' }, h('span', { class: 'pb-lab' }, k === 'like' ? '💗 호감' : '🤝 신뢰'),
      h('span', { class: 'pb-track' }, h('span', { class: 'pb-mid' }), h('span', { class: 'pb-fill ' + (v < 0 ? 'neg' : k), style: { left: (v < 0 ? 50 + v / 2 : 50) + '%', width: Math.abs(v) / 2 + '%' } })),
      h('span', { class: 'pb-val' }, h('b', {}, bondWord(k, v)), ' ' + bondSign(v)));
    const evPast = (p.mem.bondEv || []).filter((e) => BOND_EV[e.kind] && (!who || e.a === who || e.b === who)).slice(-8).reverse();
    const modeSel = h('select', { style: { width: 'auto' }, onchange: async (e) => { p.opts.bondEv = e.target.value; await playSave(p); toast('바꿨어요'); } },
      [['ask', '카드로 물어보고 열기'], ['auto', '물어보지 않고 저절로 열기'], ['off', '열지 않기 (수치만 쌓기)']].map(([v, t]) => h('option', { value: v, selected: (p.opts.bondEv || 'ask') === v }, t)));
    const bondBox = h('div', { class: 'pb-box' },
      h('h3', { style: { margin: '0 0 4px' } }, '💗 마음의 온도'),
      h('p', { class: 'hint', style: { margin: '0 0 8px' } }, bondAll.length ? '한 사람이 상대에게 품은 호감·신뢰예요(화살표 방향). 대화·사건에 따라 기록할 때 조금씩 오르내리고, 문턱을 넘으면 고백·동맹·결별·배신·화해 장면이 열려요. Claude도 이 온도에 맞춰 말투와 행동을 써요.' : '아직 움직인 마음이 없어요. 두 번 주고받을 때마다 기록하면서 호감·신뢰가 쌓여요.'),
      bondList.map((r) => { const l = r.hist.at(-1) || {}; return h('div', { class: 'pb-pair' }, h('div', { class: 'pb-who' }, h('b', {}, `${r.a} → ${r.b}`)), bar('like', r.like), bar('trust', r.trust),
        l.why ? h('div', { class: 'hint', style: { margin: '2px 0 0' } }, `최근: ${l.why}${l.dl ? ` (💗${bondSign(l.dl)})` : ''}${l.dt ? ` (🤝${bondSign(l.dt)})` : ''}${l.when ? ' · ' + cw(l.when) : ''}`) : ''); }),
      (p.mem.bondEv || []).filter((e) => e.state === 'new' && BOND_EV[e.kind] && (!who || e.a === who || e.b === who)).reverse().map((e) => h('div', { class: 'pb-card ' + e.kind }, h('div', { class: 'pb-top' }, h('span', { class: 'pb-ic' }, BOND_EV[e.kind].icon), h('div', { class: 'grow' }, h('b', {}, `기다리는 관계 이벤트 · ${BOND_EV[e.kind].name}`), h('div', {}, BOND_EV[e.kind].what(e.a, e.b)), e.when ? h('div', { class: 'hint' }, cw(e.when)) : '')),
        h('div', { class: 'pb-acts' }, h('button', { class: 'btn small primary', onclick: async () => { await setEv(e, 'go'); c(); relSheet(who); } }, '▶ 다음 장면에서 열기'), h('button', { class: 'btn small', onclick: async () => { await setEv(e, 'skip'); c(); relSheet(who); } }, '넘기기')))),
      evPast.length ? h('details', { style: { marginTop: '8px' } }, h('summary', {}, `열린 관계 이벤트 ${evPast.length}개`), evPast.map((e) => h('div', { class: 'hint', style: { margin: '3px 0' } }, `${BOND_EV[e.kind].icon} ${BOND_EV[e.kind].name} · ${BOND_EV[e.kind].what(e.a, e.b)}${e.when ? ' · ' + cw(e.when) : ''} — ${{ new: '기다리는 중', go: '다음 답에서', used: '장면으로 열림', skip: '넘김' }[e.state] || ''}`))) : '',
      h('label', { class: 'row', style: { alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' } }, h('span', {}, '관계 이벤트'), modeSel),
      h('label', { class: 'chk', style: { margin: '6px 0 0' } }, h('input', { type: 'checkbox', checked: p.opts.bondToast !== false, onchange: async (e) => { p.opts.bondToast = e.target.checked; await playSave(p); } }), ' 마음이 크게 움직이면 잠깐 알려 주기'));
    const list = who ? all.filter((r) => r.a === who || r.b === who) : all;
    const inBot = new Set(castOf(b));
    const can = all.filter((r) => inBot.has(r.a) && inBot.has(r.b) && !relsOf(b).some((o) => ((o.a === r.a && o.b === r.b) || (o.a === r.b && o.b === r.a)) && o.label === r.label));
    let c = () => {};
    c = sheet('💞 관계·마음',
      people.length > 2 ? h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '8px' } }, [['', '모두'], ...people.map((n) => [n, n])].map(([v, t]) => h('button', { class: 'btn small' + (who === v ? ' primary' : ''), onclick: () => { c(); relSheet(v); } }, t))) : '',
      bondBox,
      h('h3', { style: { margin: '14px 0 4px' } }, '🔁 관계 변화'),
      h('p', { class: 'hint' }, all.length ? '이야기가 진행되면서 달라진 사이예요. 위가 지금이고, 아래로 갈수록 예전이에요. Claude도 이 "지금 관계"를 알고 이어 써요.' : '아직 달라진 사이가 없어요. 이야기에서 두 사람 사이가 달라지면(처음 만남, 믿음, 다툼, 화해 같은 일) 여기에 알아서 쌓여요.'),
      list.map((r) => h('div', { class: 'diff', 'data-rel': r.a + '|' + r.b },
        h('div', { class: 'row', style: { alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' } }, h('b', {}, `${r.a} ↔ ${r.b}`), h('span', { style: { fontWeight: 700, whiteSpace: 'nowrap', padding: '1px 8px', borderRadius: '999px', background: 'var(--accent, #7c5cff)', color: '#fff', fontSize: '.85em' } }, r.label)),
        [...r.hist].reverse().map((x, i) => h('div', { class: 'hint', style: { margin: '4px 0 0', paddingLeft: '10px', borderLeft: '2px solid ' + (i ? 'var(--line, #8884)' : 'var(--accent, #7c5cff)') } },
          h('b', {}, x.label), x.when ? ` · ${cw(x.when)}` : '', x.why ? h('div', {}, x.why) : '')))),
      can.length ? h('button', { class: 'btn small', style: { width: '100%', marginTop: '10px' }, onclick: () => {
        if (!confirm(`봇의 🕸 인물 관계도에 지금 관계 ${can.length}개를 반영할까요? (새 이야기를 시작해도 이 사이로 시작해요)`)) return;
        for (const r of can) { const o = relsOf(b).find((y) => (y.a === r.a && y.b === r.b) || (y.a === r.b && y.b === r.a)); if (o) o.label = r.label; else relsOf(b).push({ a: r.a, b: r.b, label: r.label }); }
        try { syncRelLore(b); } catch {} touch(); c(); toast(`🕸 관계도에 ${can.length}개를 반영했어요`); relSheet(who);
      } }, `🕸 봇 관계도에 지금 관계 반영 (${can.length}개)`) : '');
  };
  const castSheet = () => {
    const m = p.mem; const total = E.messages().length;
    const names = [...new Set([...Object.keys(m.cast || {}), ...Object.keys(m.looks || {})])];
    const seen = (n) => ((m.cast || {})[n] || {}).at || 0;
    names.sort((x, y) => seen(y) - seen(x));
    let q = '';
    const list = h('div', { class: 'cast' });
    const row = (k, v, cls) => (v ? h('div', { class: 'cast-row' + (cls ? ' ' + cls : '') }, h('span', {}, k), h('span', {}, v)) : '');
    const paint = () => {
      const qq = q.trim().toLowerCase();
      const ns = names.filter((n) => !qq || (n + ' ' + JSON.stringify((m.cast || {})[n] || {})).toLowerCase().includes(qq));
      list.replaceChildren(...(ns.length ? ns.map((n) => {
        const c = (m.cast || {})[n] || {}; const lk = (m.looks || {})[n] || {};
        const tier = b.tiers && b.tiers.items && b.tiers.items[n];
        const tierName = tier && typeof tier === 'object' ? (tier.name || tier.tier || '') : (typeof tier === 'string' ? tier : '');
        const wk = m.wiki.find((y) => y.name === n || (y.keys || []).includes(n));
        const ago = c.at ? Math.max(0, Math.round((total - c.at) / 2)) : -1;
        const dead = /사망|죽/.test(c.state || '');
        const face = faceOf(n);
        return h('div', { class: 'cast-card' + (dead ? ' dead' : '') },
          h('div', { class: 'cast-top' }, (() => {
            const el = face ? h('img', { src: face, alt: n }) : h('div', { class: 'cast-noface' }, ch1(n));
            // 🌱 자라거나 늙은 인물은 그 시기에 새로 그린 얼굴을 보여 줘요
            if (lk.age && lk.age.img) ageBlob(lk.age.img).then((blob) => { if (!blob || !el.isConnected) return; const im = h('img', { src: URL.createObjectURL(blob), alt: n }); el.replaceWith(im); });
            return el;
          })(),
            h('div', { class: 'grow' }, h('b', {}, n), (c.depth || tierName) ? h('span', { class: 'cast-depth' }, c.depth || tierName) : '', castStatus(c) !== 'here' ? h('span', { class: 'cast-depth' }, { away: '🚪 자리 비움', missing: '❓ 실종', dead: '⚰️ 사망' }[castStatus(c)]) : '',
              h('div', { class: 'cast-seen' }, ago < 0 ? '아직 근황이 안 적혔어요' : `마지막 등장: ${c.when ? cw(c.when) + ' · ' : ''}${ago <= 1 ? '방금' : ago + '턴 전'}`))),
          c.where ? h('div', { class: 'cast-row' }, h('span', {}, '📍 있는 곳'), h('span', {}, c.where === '?' ? '모름' : c.where, ' ', c.where === '?' ? '' : h('button', { class: 'btn small', style: { padding: '1px 8px', marginLeft: '4px' }, onclick: () => { document.querySelectorAll('.sheet-bg').forEach((x) => x.remove()); mapPage(n); } }, '🗺 지도'))) : '', row('🎯 하는 일', c.doing), row('🩹 상태', c.state, 'hurt'),
          row('🎂 나이 (달력)', (() => { const cc = K.calOf(b); if (!cc) return ''; const l = (b.lore || []).find((x) => x && x.name === n); const a = l && K.ageNow(cc, plain(l.content || ''), K.parseWhen(m.when).day || 0); return a ? (a.age < 0 ? `아직 태어나기 전 (${a.born}년생)` : `만 ${a.age}세 가량 · ${a.born}년생`) : ''; })()),
          row('🧭 지나온 길', (c.hist || []).length ? (c.hist || []).slice(-4).map((h0) => `${h0.when ? cw(h0.when) + ' ' : ''}${[h0.where, h0.doing].filter((x) => x && x !== '?').join('·') || h0.state || '?'}`).join(' → ') + ' → 지금' : ''),
          c.at ? h('div', { class: 'cast-row' }, h('span', {}, '✏️ 처지'), h('span', {}, h('select', { onchange: async (e) => { const v = e.target.value; const note = v === 'here' || v === 'away' ? (prompt('한마디 (비워도 돼요). 예) 조사 마치고 풀려남', '') || '') : ''; castSetStatus(m, n, v, note.trim()); applyMem(); await persist(); toast('✏️ 고쳤어요. 다음 답부터 이걸 따라요'); paint(); } },
            [['here', '평소 (여기 있음)'], ['away', '자리 비움 (조사·입원 등)'], ['missing', '실종 (행방 모름)'], ['dead', '사망']].map(([v, t]) => h('option', { value: v, selected: castStatus(c) === v }, t))))) : '',
          row('🌱 시기', lk.age && lk.age.ko && `${lk.age.label ? `[${lk.age.label}] ` : ''}${lk.age.ko}`),
          row('⚡ 변신·전투', lk.form && lk.form.ko), row('👕 옷차림', lk.outfit && lk.outfit.ko && `${lk.outfit.name ? `[${lk.outfit.name}] ` : ''}${lk.outfit.ko}`),
          row('🦾 몸의 변화', lk.perm && lk.perm.ko), row('💧 지금 모습', lk.temp && lk.temp.ko),
          wk ? h('details', {}, h('summary', {}, '이야기 기록 보기'), h('p', { class: 'cast-wiki' }, wk.text)) : '');
      }) : [h('p', { class: 'hint' }, qq ? '찾는 인물이 없어요.' : '아직 적힌 인물이 없어요. 두 번 주고받을 때마다 나온 인물의 근황이 여기에 적혀요.')]));
    };
    sheet('👥 인물 근황',
      h('div', { class: 'row', style: { margin: '2px 0 8px', flexWrap: 'nowrap', alignItems: 'flex-start' } }, h('p', { class: 'hint grow', style: { margin: 0 } }, `${names.length}명 · 최근에 나온 순서예요. 오래 안 나온 인물은 마지막 근황이 그대로 남아요.`),
        h('button', { class: 'btn small', onclick: () => { document.querySelectorAll('.sheet-bg').forEach((x) => x.remove()); mapPage(); } }, '🗺 지도로 보기')),
      names.length > 6 ? h('input', { style: { width: '100%', marginBottom: '8px' }, placeholder: '인물·장소 찾기', oninput: (e) => { q = e.target.value; paint(); } }) : '',
      list);
    paint();
  };
  const CUES = [
    ['🌦 날씨·시간', ['비가 쏟아지기 시작한다', '짙은 안개가 낀다', '갑자기 정전이 된다', '시간이 흘러 밤이 된다', '다음 날 아침으로 넘어간다', '며칠이 지난다']],
    ['⚡ 사건', ['가까운 곳에서 큰 폭발음이 들린다', '긴급 속보가 뜬다', '예상하지 못한 인물이 나타난다', '누군가에게 급한 연락이 온다', '상황이 갑자기 나빠진다', '숨겨져 있던 단서가 드러난다', '잠시 평온한 시간이 찾아온다']],
  ];
  const WHO_CUES = ['쓰러진다', '크게 다친다', '갑자기 나타난다', '자취를 감춘다', '무언가를 숨기고 있다', '중요한 결심을 한다', '숨은 힘이 깨어난다'];
  const josa = (w) => { const c = String(w || '').trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 ? ((c - 0xac00) % 28 ? '이' : '가') : '이(가)'; };
  const cueSheet = () => {
    if (busyNow) return toast('답을 쓰는 중이에요. 끝나면 던져 주세요');
    const st = state.settings; st.playCues ||= [];
    let c = () => {};
    const fire = (t) => { t = String(t || '').trim(); if (!t) return; c(); run('🎬 ' + t); };
    const people = [...new Set([...Object.keys(p.mem.cast || {}), ...b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person').map((l) => l.name)])].filter(Boolean).slice(0, 60);
    const whoSel = h('select', {}, people.map((n) => h('option', { value: n }, n)));
    const custom = h('textarea', { rows: 2, placeholder: '예: 강 건너에서 두 번째 균열이 열린다' });
    const keep = h('input', { type: 'checkbox' });
    const mine = h('div', { class: 'cue-chips' });
    const paintMine = () => mine.replaceChildren(...st.playCues.map((t, i) => h('span', { class: 'cue-mine' }, h('button', { class: 'cue', onclick: () => fire(t) }, t), h('button', { class: 'cue-x', title: '내 카드에서 빼기', onclick: () => { st.playCues.splice(i, 1); saveSettings(); paintMine(); } }, '✕'))));
    paintMine();
    c = sheet('🎬 사건 넣기 (작가 개입)',
      h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, '누르면 그 일이 지금 장면에서 바로 일어나요. 내 말이나 행동이 아니라, 작가로서 세계에 던지는 사건이에요. 마음에 안 들면 그 메시지의 ⋯ 에서 지우면 기억도 되돌아가요.'),
      ...CUES.map(([t, list]) => h('div', { class: 'cue-sec' }, h('h3', {}, t), h('div', { class: 'cue-chips' }, list.map((x) => h('button', { class: 'cue', onclick: () => fire(x) }, x))))),
      people.length ? h('div', { class: 'cue-sec' }, h('h3', {}, '👤 인물에게'), h('div', { class: 'row', style: { gap: '6px', marginBottom: '6px' } }, whoSel),
        h('div', { class: 'cue-chips' }, WHO_CUES.map((x) => h('button', { class: 'cue', onclick: () => fire(`${whoSel.value}${josa(whoSel.value)} ${x}`) }, x)))) : '',
      st.playCues.length ? h('div', { class: 'cue-sec' }, h('h3', {}, '⭐ 내 카드'), mine) : '',
      h('div', { class: 'cue-sec' }, h('h3', {}, '✏️ 직접 쓰기'), custom,
        h('div', { class: 'row', style: { marginTop: '6px', gap: '8px', alignItems: 'center' } }, h('label', { class: 'grow', style: { fontSize: '13px' } }, keep, ' 내 카드로 저장'),
          h('button', { class: 'btn primary', onclick: () => { const t = custom.value.trim(); if (!t) return toast('무슨 일이 일어나는지 적어 주세요'); if (keep.checked && !st.playCues.includes(t)) { st.playCues.unshift(t); st.playCues = st.playCues.slice(0, 20); saveSettings(); } fire(t); } }, '🎬 던지기'))));
  };
  const bookSheet = () => {
    const pics = h('input', { type: 'checkbox', checked: true }); const mineToo = h('input', { type: 'checkbox', checked: true }); const buzzToo = h('input', { type: 'checkbox', checked: true });
    const nPics = (p.illust || []).filter((x) => x.state === 'done' && !illHidden(x)).length;
    const go = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' } }, '📕 책 만들기');
    const c = sheet('📕 이야기 책으로 내보내기',
      h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, '지금까지의 이야기를 파일 하나(웹 페이지)로 묶어요. 어느 기기에서든 눌러서 열면 책처럼 읽을 수 있고, 인쇄나 PDF 저장도 돼요.'),
      h('label', { class: 'chk' }, pics, ` 삽화 넣기 (${nPics}장)`), h('label', { class: 'chk' }, mineToo, ' 내가 쓴 말·작가 개입도 넣기'), h('label', { class: 'chk' }, buzzToo, ' 세상 반응(뉴스·게시판) 카드도 넣기'), go);
    go.onclick = async () => {
      go.disabled = true;
      try { const blob = await bookBuild({ pics: pics.checked, mine: mineToo.checked, buzz: buzzToo.checked }, (t) => { go.textContent = t; }); download(blob, safeName(p.title || b.name) + ' - 책.html'); c(); toast('📕 책 파일을 내려받았어요'); }
      catch (e) { toast('책을 못 만들었어요: ' + (e.message || e), 7000); go.disabled = false; go.textContent = '📕 책 만들기'; }
    };
  };
  const bookBuild = async (o, say) => {
    const msgs = E.messages(); const st = styleOf(b);
    const esc = (t) => String(t || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const small = async (blob) => { // 책 파일이 너무 커지지 않게 그림을 줄여 넣어요
      const bm = await createImageBitmap(blob); const k = Math.min(1, 1000 / bm.width);
      const cv = h('canvas', { width: Math.round(bm.width * k), height: Math.round(bm.height * k) }); cv.getContext('2d').drawImage(bm, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.84);
    };
    // 대화 번호 → 그때의 날짜 (기록할 때 적어 둔 시점)
    const dayAt = []; { const ea = p.mem.eventAt || [], ew = p.mem.eventWhen || []; ea.forEach((at, i) => { if (ew[i]) dayAt.push([at, dayLabel(ew[i])]); }); }
    const out = []; const days = []; let day = '', nPic = 0;
    const first = greeting() ? -1 : 0;
    for (let idx = first; idx < msgs.length; idx++) {
      if ((idx - first) % 20 === 0) { say(`묶는 중… ${idx - first}/${msgs.length - first}`); await new Promise((r) => setTimeout(r)); }
      const role = idx < 0 ? 'char' : msgs[idx].role;
      const cue = role === 'user' && /^\s*🎬/.test(String(msgs[idx].data || ''));
      if (role === 'user' && !o.mine) continue;
      const d = (dayAt.filter(([at]) => at <= Math.max(0, idx)).slice(-1)[0] || [])[1] || '';
      if (d && d !== day) { day = d; days.push(d); out.push(`<h2 class="day" id="d${days.length}">${esc(d)}</h2>`); }
      const body = h('div', { class: 'body chattext' });
      body.innerHTML = await E.render(idx).catch(() => '');
      // 소품·문서 표식([문자]·[수첩]·[공문]…)도 플레이 화면처럼 카드로 바꾸고, 책에서는 펼친 채로 넣어요 (안 그러면 표식이 글자 그대로 남아요)
      if (role !== 'user') { const rd = readOf(); try { if (rd.fxDocs !== false || rd.fxProp !== false) propPrep(body); if (rd.fxDocs !== false) dossify(body, user); if (rd.fxProp !== false) propify(body, rd, user); body.querySelectorAll('details').forEach((e) => { e.open = true; }); } catch (e) { console.warn('책 소품 카드 실패', e); } }
      body.querySelectorAll('script, button, style').forEach((e) => e.remove());
      if (!o.buzz) { const wrap = buzzWrapOf(body); if (wrap) wrap.remove(); }
      else body.querySelectorAll('[data-gb] span').forEach((e) => { if (/전문 보기|게시글 보기/.test(e.textContent) && !e.children.length) e.remove(); });
      if (o.pics) {
        const done = [];
        for (const x of (p.illust || []).filter((y) => y.at === idx && y.state === 'done' && !illHidden(y))) {
          const blob = await db.getKv(illKey(x)); if (!blob) continue;
          try { done.push({ x, el: h('img', { class: 'ill', src: await small(blob), alt: x.caption || '삽화' }) }); nPic++; } catch {}
        }
        placeIll(body, done);
      }
      if (!body.textContent.trim() && !body.querySelector('img')) continue;
      out.push(`<section class="m ${role === 'user' ? (cue ? 'u cue' : 'u') : 'c'}">${role === 'user' && !cue ? `<div class="who">${esc(user)}</div>` : ''}${body.outerHTML}</section>`);
    }
    const bg = await E.background().catch(() => '');
    const css = `html{background:#16161d}body{margin:0 auto;max-width:760px;padding:28px 18px 80px;background:#16161d;color:#e8e8f0;font-family:"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.9;font-size:17px;overflow-wrap:anywhere}
header{text-align:center;padding:12vh 0 10vh;border-bottom:1px solid #34343f;margin-bottom:36px}header h1{font-size:30px;margin:0 0 10px}header p{color:#a9a3c9;margin:4px 0;font-size:14px}
h2.day{margin:44px 0 18px;font-size:15px;letter-spacing:.14em;color:#a9a3c9;text-align:center}h2.day:before,h2.day:after{content:" ── "}
.m{margin:0 0 22px}.body p{margin:0 0 .9em}.who{font-size:12.5px;font-weight:700;color:#a9a3c9;margin-bottom:2px}
.u .body{border-left:3px solid #6c5ce7;padding:2px 0 2px 14px;color:#cfcbe6}.u.cue .body{border:0;padding:0;text-align:center;font-style:italic;color:#a9a3c9}
img{max-width:100%}img.ill{display:block;width:100%;height:auto;border-radius:12px;margin:10px 0 20px}mark{background:none;color:#ffd866}
.toc{text-align:center;margin:0 0 30px;font-size:14px;color:#a9a3c9}.toc summary{cursor:pointer;margin-bottom:10px}.toc b{display:block;margin-bottom:8px}nav{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}nav a{color:#c9c4e6;text-decoration:none;border:1px solid #34343f;border-radius:14px;padding:2px 12px}
footer{margin-top:60px;text-align:center;color:#6f6c86;font-size:12.5px}
@media print{.toc{display:none}.body,.body *{color:#111 !important}html,body{background:#fff;color:#111}.u .body{color:#333}header p,h2.day,.who{color:#555}section{break-inside:avoid-page}}`;
    const date = new Date().toLocaleDateString('ko-KR');
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.title || b.name)}</title><style>${css}${propOnlyCss()}${st.on ? colorCss(st) : ''}</style></head><body>${bg ? `<div>${bg}</div>` : ''}
<header><h1>${esc(p.title || b.name)}</h1><p>${esc(b.name || '')}</p><p>${esc(date)} · 대화 ${msgs.length}개${nPic ? ` · 삽화 ${nPic}장` : ''}${p.mem.when ? ` · ${esc(cw(p.mem.when))}까지` : ''}</p></header>
${days.length > 2 ? (() => { const links = `<nav>${days.map((d, i) => `<a href="#d${i + 1}">${esc(d)}</a>`).join('')}</nav>`; return days.length > 10 ? `<details class="toc"><summary>차례 (${days.length}개 날짜)</summary>${links}</details>` : `<div class="toc"><b>차례</b>${links}</div>`; })() : ''}
${out.join('\n')}
<footer>공방 봇 만들기 ▶ 플레이에서 내보낸 이야기</footer></body></html>`;
    return new Blob([html], { type: 'text/html' });
  };
  // ---------- 👁 인물 시점 보기 · ⚔️ 대결 시뮬레이션 (둘 다 '만약·다른 눈'이라 이야기 기억에는 안 넣어요) ----------
  const escH = (t) => String(t || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  // 소설 글 → 문단. "말"은 노란색, '속생각'은 기울여서
  const proseEl = (text, cls) => {
    const el = h('div', { class: 'prose ' + (cls || '') });
    el.innerHTML = String(text || '').split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => `<p>${escH(t).replace(/(&quot;|“)([^"“”]{1,400}?)(&quot;|”)/g, '<span class="dq">“$2”</span>').replace(/(^|[\s(])['‘]([^'‘’\n]{1,300}?)['’](?=[\s.,!?…)]|$)/g, '$1<span class="sq">‘$2’</span>')}</p>`).join('');
    return el;
  };
  const personLore = (n) => b.lore.find((l) => !groupIdOf(l) && l.name === n) || null;
  const peopleAll = () => b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person' && l.name).map((l) => l.name);
  const recentCast = () => Object.entries(p.mem.cast || {}).sort((x, y) => (y[1].at || 0) - (x[1].at || 0)).map(([n]) => n);
  const faceBox = (n, cls) => { const u = faceOf(n); return u ? h('img', { class: cls || 'vs-face', src: u, alt: n }) : h('div', { class: (cls || 'vs-face') + ' none' }, ch1(n)); };
  const nowOf = (n) => {
    const c = (p.mem.cast || {})[n] || {}; const lk = (p.mem.looks || {})[n] || {};
    return [c.where && `있는 곳: ${c.where}`, c.doing && `하는 일: ${c.doing}`, c.state && `상태: ${c.state}`, lk.form && lk.form.ko && `변신·전투: ${lk.form.ko}`, lk.perm && lk.perm.ko && `몸의 변화: ${lk.perm.ko}`, lk.temp && lk.temp.ko && `지금 모습: ${lk.temp.ko}`, lk.outfit && lk.outfit.ko && `옷차림: ${lk.outfit.ko}`, lk.held && lk.held.ko && `손에 든 장비: ${lk.held.ko}`].filter(Boolean).join(' · ');
  };
  const wikiOf = (n) => { const w = p.mem.wiki.find((y) => y.name === n || (y.keys || []).includes(n)); return w ? w.text : ''; };

  // ----- 👁 인물 시점 -----
  const lastCharIdx = () => { const m = E.messages(); for (let i = m.length - 1; i >= 0; i--) if (m[i].role === 'char') return i; return greeting() ? -1 : null; };
  const sceneAt = (idx) => String(idx < 0 ? greeting() || '' : ((E.messages()[idx] || {}).data || '')).replace(BUZZ_RE, ' ').replace(/<[^>]+>/g, ' ').trim();
  const povWrite = async (idx, who, mode) => {
    const msgs = E.messages();
    const scene = sceneAt(idx);
    const prevU = idx > 0 && msgs[idx - 1].role === 'user' ? clip(msgText(msgs[idx - 1], b, user), 800) : '';
    const prevC = (() => { for (let i = idx - 1; i >= 0; i--) if (msgs[i].role === 'char') return clip(sceneAt(i), 1200); return ''; })();
    const l = personLore(who);
    const present = [who, ...((l && l.keys) || [])].some((k) => k && scene.includes(k));
    const prompt = [`세계관: ${clip(b.scenario || b.description, 500)}`, p.mem.now && `지금 이야기 상황: ${clip(p.mem.now, 400)}`, '',
      `## 시점 인물: ${who}`, l && `설정: ${clip(plain(l.content), 1500)}`, wikiOf(who) && `이야기 기록: ${clip(wikiOf(who), 600)}`, nowOf(who) && `근황: ${nowOf(who)}`, '',
      prevC && `바로 앞 장면(참고만):\n${prevC}\n`, prevU && `장면 직전 ${prevU}\n`,
      `다시 쓸 장면:\n${cut(scene, 6000)}`, '', `시점: ${mode === '3' ? '3인칭' : '1인칭'}`,
      present ? '' : `이 인물은 장면 글에 나오지 않아요. 같은 시각 ${who}의 시간을 써 줘.`].filter((x) => typeof x === 'string').join('\n').replace(/\n{3,}/g, '\n\n');
    ai.setTask(`👁 ${who}의 시점 쓰는 중`);
    plog(`👁 ${who}의 시점으로 다시 쓰는 중`);
    const text = String(await ai.chat(state.settings, ai.PLAY_POV_SYSTEM, prompt, { maxTokens: 4000 })).trim();
    if (!text) throw new Error('빈 글이 왔어요');
    const pv = { id: crypto.randomUUID(), at: idx, who, mode: mode === '3' ? '3' : '1', text, t: Date.now() };
    p.povs ||= []; p.povs.push(pv); if (p.povs.length > 40) p.povs.splice(0, p.povs.length - 40);
    await playSave(p); plog(`👁 ${who}의 시점 완성`);
    if (host.isConnected) draw();
    return pv;
  };
  const povView = (pv) => {
    let c = () => {};
    const redo = h('button', { class: 'btn small ai' }, '↻ 다시 쓰기');
    redo.onclick = async () => { busy(redo, true); try { const np = await povWrite(pv.at, pv.who, pv.mode); p.povs = p.povs.filter((x) => x !== pv); await playSave(p); draw(); c(); povView(np); } catch (e) { busy(redo, false, '↻ 다시 쓰기'); toast('👁 ' + (e.message || e), 7000); } };
    c = sheet(`👁 ${pv.who}의 시점`,
      h('div', { class: 'pov-head' }, faceBox(pv.who, 'pov-face'), h('div', { class: 'grow' }, h('b', {}, pv.who), h('small', {}, `${pv.mode === '3' ? '3인칭' : '1인칭'} · ${pv.at < 0 ? '첫 장면' : `${pv.at + 1}번째 대화`}를 이 인물의 눈으로 · 이야기 기억에는 안 들어가요`))),
      proseEl(pv.text, 'pov-text'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '10px' } }, redo,
        h('button', { class: 'btn small', onclick: () => { navigator.clipboard.writeText(pv.text).then(() => toast('복사했어요'), () => toast('복사를 못 했어요')); } }, '📋 복사'),
        h('button', { class: 'btn small', onclick: () => { c(); jumpTo(Math.max(0, pv.at)); } }, '원래 장면으로'),
        h('button', { class: 'btn small danger', onclick: async () => { if (!confirm('이 시점 글을 지울까요?')) return; p.povs = p.povs.filter((x) => x !== pv); await playSave(p); c(); draw(); } }, '지우기')));
  };
  const povSheet = (idx) => {
    if (idx == null) idx = lastCharIdx();
    if (idx == null) return toast('아직 장면이 없어요. 한 번 주고받은 뒤에 해 주세요');
    const scene = sceneAt(idx);
    const all = peopleAll();
    const inScene = all.filter((n) => { const l = personLore(n); return [n, ...((l && l.keys) || [])].some((k) => k && scene.includes(k)); });
    const others = [...new Set([...recentCast().filter((n) => all.includes(n)), ...all])].filter((n) => !inScene.includes(n));
    let mode = p.opts.povMode === '3' ? '3' : '1';
    const seg = h('div', { class: 'seg pov-seg' });
    const paintSeg = () => seg.replaceChildren(...[['1', '1인칭 (나)'], ['3', '3인칭 (곁에서)']].map(([v, t]) => h('button', { class: mode === v ? 'on' : '', onclick: () => { mode = v; p.opts.povMode = v; paintSeg(); } }, t)));
    paintSeg();
    const out = h('div', {});
    let c = () => {};
    const go = async (who, btn) => {
      if (!who) return toast('먼저 인물을 골라 주세요');
      out.replaceChildren(h('p', { class: 'hint' }, h('span', { class: 'spin' }), ` ${who}의 눈으로 다시 쓰는 중… (30초~1분)`));
      document.querySelectorAll('.pov-pick button').forEach((x) => { x.disabled = true; });
      try { const pv = await povWrite(idx, who, mode); c(); povView(pv); }
      catch (e) { out.replaceChildren(h('p', { class: 'hint', style: { color: 'var(--danger)' } }, '못 썼어요: ' + (e.stopped ? '멈췄어요' : (e.message || e)))); document.querySelectorAll('.pov-pick button').forEach((x) => { x.disabled = false; }); }
    };
    const sel = h('select', { class: 'grow' }, h('option', { value: '' }, '다른 인물 고르기…'), others.map((n) => h('option', { value: n }, n)));
    const mine = (p.povs || []).filter((x) => x.at === idx);
    const old = (p.povs || []).filter((x) => x.at !== idx).slice(-8).reverse();
    c = sheet('👁 인물 시점으로 보기',
      h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, `"${clip(scene, 70)}" 장면을 고른 인물의 눈과 속마음으로 다시 써요. 일어난 일은 그대로고, 그 사람이 본 것·느낀 것·오해한 것이 보여요.`),
      seg,
      h('h3', { class: 'pov-h' }, inScene.length ? '이 장면에 나온 인물' : '인물 고르기'),
      h('div', { class: 'cue-chips pov-pick' }, (inScene.length ? inScene : others.slice(0, 8)).map((n) => h('button', { class: 'cue pov-chip', onclick: (e) => go(n, e.currentTarget) }, faceBox(n, 'chip-face'), n))),
      others.length ? h('div', { class: 'row pov-pick', style: { gap: '6px', marginTop: '8px' } }, sel, h('button', { class: 'btn', onclick: () => go(sel.value) }, '보기')) : '',
      h('p', { class: 'hint', style: { fontSize: '12.5px' } }, '장면에 없던 인물을 고르면, 같은 시각 그 사람이 어디서 뭘 하고 있었는지 보여 줘요.'),
      out,
      mine.length ? h('div', {}, h('h3', { class: 'pov-h' }, '이 장면에서 본 시점'), h('div', { class: 'cue-chips' }, mine.map((x) => h('button', { class: 'cue', onclick: () => { c(); povView(x); } }, `👁 ${x.who}`)))) : '',
      old.length ? h('details', {}, h('summary', {}, `다른 장면의 시점 글 ${old.length}개`), h('div', { class: 'cue-chips', style: { marginTop: '6px' } }, old.map((x) => h('button', { class: 'cue', onclick: () => { c(); povView(x); } }, `👁 ${x.who} · ${x.at < 0 ? '첫 장면' : `${x.at + 1}번째`}`)))) : '');
  };

  // ----- ⚔️ 대결 시뮬레이션 -----
  const fightersAll = () => { let tc = []; try { tc = b.tiers ? tierCast(b) : []; } catch {} return [...new Set([...recentCast(), ...peopleAll(), ...tc])].filter((n) => n && (personLore(n) || n === b.name)); };
  const tierInfo = (n) => {
    if (!b.tiers) return '';
    const crits = tierCrits(tiersOf(b));
    return crits.map((c) => { const v = c.items && c.items[n]; const i = v ? c.rows.findIndex((r) => r.name === v.tier) : -1; return i >= 0 ? `${tierShort(c)}: ${tierRowLabel(c.rows[i])} (위에서 ${i + 1}번째 / ${c.rows.length}칸)${v.note ? ` · ${v.note}` : ''}` : ''; }).filter(Boolean).join('\n');
  };
  const tierScale = () => (b.tiers ? tierCrits(tiersOf(b)).filter((c) => Object.keys(c.items || {}).length).map((c) => `${c.title}: ${c.rows.map(tierRowLabel).join(' > ')}`).join('\n') : '');
  const fighterText = (n, useNow) => {
    const l = personLore(n);
    const lk = l ? (extOf(l).gongbang_look || {}) : (b.look || {});
    let gear = ''; try { gear = itemsOf(b).list.filter((o) => !o.auto && o.owner === n).map((o) => `${o.name}${o.grade ? `(${o.grade})` : ''}${o.effect ? `: ${clip(o.effect, 80)}` : ''}`).join(' / '); } catch {}
    return [`설정: ${l ? clip(plain(l.content), 1800) : clip(b.description, 1200)}`, tierInfo(n) && `티어:\n${tierInfo(n)}`, gear && `가진 장비·스킬: ${gear}`,
      battleOutfits(lk).length ? `전투·변신 모습: ${battleOutfits(lk).map((o) => o.name).join(', ')}` : '',
      useNow && wikiOf(n) && `이야기에서 지금까지: ${clip(wikiOf(n), 500)}`, useNow && nowOf(n) && `지금 상태: ${nowOf(n)}`].filter(Boolean).join('\n');
  };
  const RULES = [['대련', '죽이지 않고 실력을 겨뤄요'], ['진지한 승부', '전력을 다하지만 목숨까지는 아니에요'], ['생사결', '끝까지 가요']];
  const duelRun = async (o, say) => {
    const d = { id: crypto.randomUUID(), a: o.a, b: o.b, place: o.place || '', rule: o.rule, now: !!o.now, pick: o.pick || '', t: Date.now(), ill: [] };
    say('⚔️ 두 사람을 재 보는 중…');
    ai.setTask(`⚔️ ${o.a} vs ${o.b}`);
    plog(`⚔️ 대결 시작: ${o.a} vs ${o.b}`);
    const prompt = [`세계관: ${clip(b.scenario || b.description, 600)}`, o.now && p.mem.now ? `지금 이야기 상황: ${clip(p.mem.now, 400)}` : '',
      tierScale() && `\n티어 기준 (왼쪽이 높음):\n${tierScale()}`,
      `\n## A: ${o.a}\n${fighterText(o.a, o.now)}`, `\n## B: ${o.b}\n${fighterText(o.b, o.now)}`,
      `\n장소: ${o.place || '알아서 (두 사람이 이 세계에서 맞붙을 법한 곳)'}`, `방식: ${o.rule}`, `승자: ${o.pick || '알아서 (티어와 상성대로)'}`,
      `지금 상태: ${o.now ? '이야기 속 지금 상태 그대로 (부상·변신·지친 정도 반영)' : '둘 다 다치지 않은 온전한 상태'}`].filter(Boolean).join('\n');
    const j = await ai.chatJson(state.settings, ai.PLAY_DUEL_SYSTEM, prompt, { maxTokens: 7000 });
    // 열쇠가 이름 대신 "A"·"B"로 올 때도 있어요: 'A'만 남기고 지우면 빈 글자가 돼 모든 이름에 걸려서, 두 사람 칸이 같은 글로 채워지던 문제를 막아요
    const abKey = (k) => (/^\s*A\s*[:.]?\s*/.test(k) ? 0 : /^\s*B\s*[:.]?\s*/.test(k) ? 1 : -1);
    const byName = (obj) => { obj = obj && typeof obj === 'object' ? obj : {}; const ents = Object.entries(obj); const vals = ents.map(([, v]) => String(v)); const pick = (n, i) => { if (obj[n]) return String(obj[n]); const hit = ents.find(([k]) => { const bare = k.replace(/^\s*[AB]\s*[:.]?\s*/, '').trim(); return k.includes(n) || (bare && n.includes(bare)); }) || ents.find(([k]) => k.replace(/^\s*[AB]\s*[:.]?\s*/, '').trim() === '' && abKey(k) === i); return String((hit && hit[1]) || vals[i] || ''); }; return { [o.a]: pick(o.a, 0), [o.b]: pick(o.b, 1) }; };
    const win = String(j.winner || '').trim(); const winner = /^A$/i.test(win) ? o.a : /^B$/i.test(win) ? o.b : win;
    Object.assign(d, { title: String(j.title || `${o.a} vs ${o.b}`), place: String(j.place || o.place || ''), text: String(j.text || '').trim(), winner, result: String(j.result || ''), analysis: byName(j.analysis), aftermath: byName(j.aftermath) });
    if (!d.text) throw new Error('전투 장면이 비어 있어요');
    p.duels ||= []; p.duels.unshift(d);
    for (const old of p.duels.splice(20)) for (const x of old.ill || []) db.setKv(illKey(x), null);
    await playSave(p);
    plog(`⚔️ 대결 끝: ${d.title} · ${d.winner}`);
    return d;
  };
  const duelDraw = async (d, want) => {
    await podPull(!state.settings.podUrl);
    if (!imgReady() || !want) return;
    const cast = [d.a, d.b].map((n) => ({ name: n, t: personLore(n) }));
    const xs = Array.from({ length: want }, () => ({ id: crypto.randomUUID(), at: -100, duel: d.id, state: 'wait', caption: '', who: '', t0: Date.now(), step: 0, stage: '어떤 순간을 그릴지 고르는 중' }));
    d.ill = [...(d.ill || []).filter((x) => x.state === 'done'), ...xs];
    let shots = [];
    try { shots = await directShots(`${d.place ? `장소: ${d.place}\n` : ''}${d.text}`, '', want, cast); }
    catch (e) { for (const x of xs) { x.state = 'error'; x.error = e.message || String(e); } d.ill = d.ill.filter((y) => !xs.slice(1).includes(y)); await playSave(p); return; }
    d.ill = d.ill.filter((y) => !xs.slice(Math.max(shots.length, 1)).includes(y));
    await Promise.all(xs.map((x, i) => (shots[i] && !x.cancel ? drawShot(x, shots[i], cast, true) : null)));
    await playSave(p);
  };
  const duelView = (d) => {
    const area = h('div', {});
    let alive = true, lastSig = '';
    const paint = async () => {
      const done = [];
      for (const x of (d.ill || []).filter((y) => y.state === 'done')) { const u = await illustUrl(x); if (u) done.push({ x, el: h('img', { class: 'ill', src: u, alt: x.caption || '삽화', title: x.caption || '', onclick: () => illustSheet(x) }) }); }
      const waits = (d.ill || []).filter((y) => y.state === 'wait' && !y.cancel);
      const errs = (d.ill || []).filter((y) => y.state === 'error');
      const sig = done.map((y) => y.x.id).join() + '|' + waits.map((y) => y.stage).join() + '|' + errs.length;
      if (sig === lastSig) return; lastSig = sig;
      const body = proseEl(d.text, 'duel-text');
      placeIll(body, done);
      area.replaceChildren(
        // 승패는 끝까지 읽어야 보이게 (위에서 미리 알려 주지 않아요)
        h('div', { class: 'vs' }, h('div', { class: 'vs-side' }, faceBox(d.a), h('b', {}, d.a)), h('div', { class: 'vs-x' }, 'VS'), h('div', { class: 'vs-side' }, faceBox(d.b), h('b', {}, d.b))),
        h('p', { class: 'hint', style: { textAlign: 'center', margin: '4px 0 10px' } }, [d.place && `📍 ${d.place}`, d.rule, d.now ? '지금 상태로' : '온전한 상태로', d.pick ? `승자 지정: ${d.pick}` : ''].filter(Boolean).join(' · ')),
        Object.values(d.analysis || {}).some(Boolean) ? h('details', { class: 'duel-box' }, h('summary', {}, '🔎 싸우기 전 분석'), [d.a, d.b].map((n) => (d.analysis[n] ? h('p', {}, h('b', {}, n + ' '), d.analysis[n]) : ''))) : '',
        waits.length ? h('div', { class: 'duel-wait' }, h('span', { class: 'spin' }), ` 🎨 삽화 ${done.length}/${done.length + waits.length}장 · ${(waits[0] && waits[0].stage) || '준비하는 중'}`, h('button', { class: 'btn small', style: { marginLeft: 'auto' }, onclick: async () => { for (const x of waits) await cancelIll(x, true); d.ill = d.ill.filter((y) => !waits.includes(y)); await playSave(p); lastSig = ''; paint(); } }, '✕ 취소')) : '',
        errs.length && !waits.length ? h('p', { class: 'hint', style: { color: 'var(--danger)' } }, `🎨 삽화를 못 그렸어요: ${errs[0].error || ''}`) : '',
        body,
        h('div', { class: 'duel-box result' }, h('div', {}, h('b', {}, `🏆 ${d.winner || '결과'}`), d.result ? ' — ' + d.result : ''), [d.a, d.b].map((n) => (d.aftermath && d.aftermath[n] ? h('div', { class: 'duel-after' }, h('span', {}, n), d.aftermath[n]) : ''))));
    };
    const tick = setInterval(() => { if (!alive || !area.isConnected) { clearInterval(tick); return; } paint(); }, 1500);
    const again = h('button', { class: 'btn small ai' }, '↻ 다시 붙이기');
    const c = sheet(`⚔️ ${d.title}`, area,
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '12px' } }, again,
        imgReady() && !(d.ill || []).some((y) => y.state === 'wait') ? h('button', { class: 'btn small', onclick: () => { duelDraw(d, Math.min(3, illN())); setTimeout(() => { lastSig = ''; paint(); }, 300); } }, '🎨 삽화 더 그리기') : '',
        h('button', { class: 'btn small', title: '이 결과를 실제 이야기에서 일어난 일로 만들어요', onclick: () => { if (busyNow) return toast('답을 쓰는 중이에요. 끝나면 해 주세요'); alive = false; c(); document.querySelectorAll('.sheet-bg').forEach((x) => x.remove()); run(`🎬 지금 ${d.a}${josa(d.a) === '이' ? '과' : '와'} ${d.b}${josa(d.b)} 맞붙는다${d.place ? ` (${d.place})` : ''}. 방식: ${d.rule}. 결과는 이렇게 된다: ${d.winner}${d.result ? ' — ' + d.result : ''}`); } }, '🎬 이야기에 일어난 일로 넣기'),
        h('button', { class: 'btn small', onclick: () => { navigator.clipboard.writeText(`${d.title}\n\n${d.text}\n\n🏆 ${d.winner} — ${d.result}`).then(() => toast('복사했어요'), () => toast('복사를 못 했어요')); } }, '📋 복사'),
        h('button', { class: 'btn small danger', onclick: async () => { if (!confirm('이 대결을 지울까요?')) return; alive = false; for (const x of d.ill || []) { if (x.state === 'wait') await cancelIll(x, true); else db.setKv(illKey(x), null); } p.duels = (p.duels || []).filter((y) => y !== d); await playSave(p); c(); } }, '지우기')),
      h('p', { class: 'hint', style: { fontSize: '12.5px' } }, '대결은 "만약 둘이 붙으면"을 보는 거라 이야기 기억에는 안 들어가요. 실제로 일어난 일로 만들려면 🎬 버튼을 눌러요.'));
    again.onclick = () => { alive = false; c(); duelSheet({ a: d.a, b: d.b, place: d.place, rule: d.rule, now: d.now, pick: d.pick }); };
    paint();
  };
  const duelSheet = (pre = {}) => {
    const all = fightersAll();
    if (all.length < 2) return toast('붙일 인물이 두 명 이상 있어야 해요 (로어북의 인물)');
    const rc = recentCast().filter((n) => all.includes(n));
    let A = pre.a || rc[0] || all[0], B = pre.b || rc.find((n) => n !== A) || all.find((n) => n !== A);
    let rule = pre.rule || '진지한 승부';
    const opt = (n) => h('option', { value: n }, n);
    const selA = h('select', { onchange: (e) => { A = e.target.value; paintVs(); } }, all.map(opt)); selA.value = A;
    const selB = h('select', { onchange: (e) => { B = e.target.value; paintVs(); } }, all.map(opt)); selB.value = B;
    const vs = h('div', { class: 'vs pick' });
    const tierLine = (n) => { const t = tierInfo(n).split('\n')[0]; return t ? h('small', {}, t.replace(/\s*\(위에서.*?\)/, '')) : ''; };
    const pickSel = h('select', {});
    const paintPick = () => { const v = pickSel.value; pickSel.replaceChildren(h('option', { value: '' }, '알아서 (티어와 상성대로)'), opt(A), opt(B), h('option', { value: '무승부' }, '무승부')); pickSel.value = [A, B, '무승부'].includes(v) ? v : ''; };
    const paintVs = () => {
      vs.replaceChildren(h('div', { class: 'vs-side' }, faceBox(A), selA, tierLine(A)), h('button', { class: 'vs-x', title: '자리 바꾸기', onclick: () => { [A, B] = [B, A]; selA.value = A; selB.value = B; paintVs(); } }, 'VS'), h('div', { class: 'vs-side' }, faceBox(B), selB, tierLine(B)));
      paintPick();
    };
    paintVs(); if (pre.pick) pickSel.value = pre.pick;
    const ruleSeg = h('div', { class: 'seg duel-seg' });
    const paintRule = () => ruleSeg.replaceChildren(...RULES.map(([r, tip]) => h('button', { class: rule === r ? 'on' : '', title: tip, onclick: () => { rule = r; paintRule(); } }, r)));
    paintRule();
    const place = h('input', { style: { width: '100%' }, placeholder: '어디서? 비워 두면 어울리는 곳으로 (예: 무너진 지하철역)', value: pre.place || '' });
    const nowChk = h('input', { type: 'checkbox', checked: pre.now !== false });
    const illChk = h('input', { type: 'checkbox', checked: imgReady() && p.opts.illust !== 'off' });
    const go = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px' } }, '⚔️ 붙여 보기');
    const past = (p.duels || []).slice(0, 10);
    const c = sheet('⚔️ 대결 시뮬레이션',
      h('p', { class: 'hint', style: { margin: '2px 0 8px' } }, '두 인물을 골라 붙이면 설정·티어·지금 상태를 보고 짧은 전투 장면을 써요. 만약의 대결이라 이야기에는 영향이 없어요.'),
      vs,
      h('h3', { class: 'pov-h' }, '방식'), ruleSeg,
      h('h3', { class: 'pov-h' }, '장소'), place,
      h('details', { class: 'duel-more' }, h('summary', {}, '더 정하기'),
        h('label', { class: 'chk' }, nowChk, ' 이야기 속 지금 상태로 (부상·변신·지친 정도 반영)'),
        h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginTop: '6px' } }, h('span', {}, '승자'), pickSel)),
      imgReady() ? h('label', { class: 'chk', style: { marginTop: '8px' } }, illChk, ` 삽화도 그리기 (${Math.min(3, illN())}장)`) : '',
      go,
      past.length ? h('div', {}, h('h3', { class: 'pov-h' }, '지난 대결'), h('div', { class: 'duel-past' }, past.map((d) => h('button', { onclick: () => { c(); duelView(d); } }, h('b', {}, d.title), h('small', {}, `${d.a} vs ${d.b} · 🏆 ${d.winner || '?'}`))))) : '');
    go.onclick = async () => {
      if (A === B) return toast('서로 다른 두 사람을 골라 주세요');
      go.disabled = true;
      try {
        const d = await duelRun({ a: A, b: B, place: place.value.trim(), rule, now: nowChk.checked, pick: pickSel.value }, (t) => { go.replaceChildren(h('span', { class: 'spin' }), ' ' + t); });
        c(); duelView(d);
        if (illChk.checked) duelDraw(d, Math.min(3, illN()));
      } catch (e) { toast('⚔️ ' + (e.stopped ? '멈췄어요' : (e.message || e)), 7000); go.disabled = false; go.textContent = '⚔️ 붙여 보기'; }
    };
  };
  const moreSheet = () => {
    const openMem = () => memSheet(p, { E, b, user, applyMem, persist, status, recordUpTo, greeting, wait: () => recQ });
    const c = sheet('☰ 더보기', menuGrouped([
      ['', [
        h('button', { class: 'pp-ph-only', onclick: () => { c(); autoEl && autoEl.click(); } }, h('b', {}, auto.on ? '⏹ 자동 이어쓰기 멈추기' : '🤖 자동 이어쓰기'), h('small', {}, '내가 안 눌러도 Claude가 알아서 이야기를 계속 이어 써요 (횟수는 ⚙ 설정)')),
        h('button', { class: 'pp-ph-only', onclick: () => { c(); cueSheet(); } }, h('b', {}, '🎬 사건 넣기'), h('small', {}, '비가 온다·누가 쓰러진다 같은 사건을 한 번 눌러 이야기에 넣어요')),
        h('button', { onclick: () => { c(); guideSheet(); } }, h('b', {}, '❓ 가이드'), h('small', {}, '처음 쓰는 사람용: 화면마다 뭔지, 처음 해볼 3단계')),
        h('button', { onclick: () => { c(); wikiPage(); } }, h('b', {}, '📚 위키 (이 이야기 기준)'), h('small', {}, '인물·몬스터·세력·티어·도감을 이 이야기 지금 상태로 봐요. 원본과 다른 곳엔 바뀜 표시')),
        h('button', { onclick: () => { c(); openMem(); } }, h('b', {}, '📖 이야기 기록'), h('small', {}, 'Claude가 기억하는 것(지금 상황·인물·줄거리)을 보고 고쳐요')),
        readOf().fxDocs !== false ? h('button', { onclick: () => { c(); dhSheet(E.messages(), user); } }, h('b', {}, '🗄 문서함'), h('small', {}, '이야기에 나온 의뢰서·심사표·통지서·단톡방·인증서·지도·게시판·시세표를 모아 봐요')) : null,
        h('button', { onclick: () => { c(); timelineSheet(); } }, h('b', {}, '🗓 세계 연표'), h('small', {}, '일어난 일을 날짜순으로 한눈에 봐요')),
        h('button', { onclick: () => { c(); castSheet(); } }, h('b', {}, '👥 인물 근황'), h('small', {}, '인물마다 지금 어디서 뭘 하는지, 다쳤는지, 옷차림까지 봐요')),
        h('button', { onclick: () => { c(); introCheck({ manual: true }).catch((e) => toast('확인 실패: ' + (e.message || e))); } }, h('b', {}, '🔄 원본에서 바뀐 것 확인'), h('small', {}, '원본 봇에 새로 생기거나 고쳐진 카드가 있는지 보고, 고른 것만 이 이야기에 들여요')),
        h('button', { onclick: () => { c(); recap(true); host.scrollTop = 0; } }, h('b', {}, '📅 지난 이야기'), h('small', {}, '지금까지 줄거리·최근 일·인물 근황 요약을 맨 위에 띄워요')),
        h('button', { onclick: () => { c(); forkSheet(); } }, h('b', {}, '🔀 갈림길'), h('small', {}, '지금 지점을 저장하고 "다르게 했다면?"을 새 이야기로 해 봐요. 원래 이야기는 그대로예요')),
        h('button', { onclick: () => { c(); optSheet(); } }, h('b', {}, '⚙ 설정'), h('small', {}, '기억 · 삽화 · 세상 반응 · 글자 색 · 프롬프트')),
        h('button', { class: 'danger', onclick: async () => {
          c();
          if (b.story) { closeMe(); deleteStoryBot(b); return; }
          if (!confirm(`"${p.title}"을 지울까요? 대화와 기록이 모두 지워져요.`)) return;
          await playRemove({ id: p.id, botId: b.id }); closeMe(); playHome();
        } }, h('b', {}, '🗑 이야기 지우기'), h('small', {}, b.story ? '이 이야기와 이야기 봇을 지워요. 원본 봇은 그대로, 9초 안엔 되돌리기' : '이 이야기의 대화와 기록을 지워요')),
      ]],
      ['🧠 기억 관리 (점검·정리·바뀐 것)', [
        h('button', { onclick: () => { c(); memCheckSheet(); } }, h('b', {}, '🧠 기억 점검'), h('small', {}, '오래전 일을 Claude가 아직 기억하는지 문제를 내서 확인하고, 빠진 건 채워요. 설정 모순 검사도 여기 있어요')),
        h('button', { onclick: () => { c(); memCleanSheet(); } }, h('b', {}, '🧹 기억 정리'), h('small', {}, '같은 내용이 여러 번 쌓인 기록·낡은 경고를 지워요. 되돌리기 가능, AI 비용 없음')),
        h('button', { onclick: () => { c(); relSheet(); } }, h('b', {}, '💞 관계·마음'), h('small', {}, '호감·신뢰 온도, 고백·동맹 같은 관계 이벤트, 사이가 달라진 기록')),
        h('button', { onclick: () => { c(); chgSheet(); } }, h('b', {}, `🕰 바뀐 것${(p.mem.chg || []).length ? ` (${p.mem.chg.length})` : ''}`), h('small', {}, '몸·능력·등급·관계·소속처럼 원본 봇과 달라진 것을 날짜순으로 봐요')),
      ], true],
      ['🌍 세계 더 보기 (포스터·소식·지도·도감)', [
        h('button', { onclick: () => { c(); posterSheet(); } }, h('b', {}, `🎞 장 포스터${(p.mem.posters || []).length ? ` (${p.mem.posters.length})` : ''}`), h('small', {}, '한 장이 끝날 때마다 명장면·제목·날짜로 만든 포스터를 모아 봐요')),
        h('button', { onclick: () => { c(); newsSheet(); } }, h('b', {}, '📰 세계 소식'), h('small', {}, '이야기 날짜별로 쌓인 속보·뉴스·게시판을 모아 봐요')),
        h('button', { onclick: () => { c(); mapPage(); } }, h('b', {}, '🗺 세계 지도'), h('small', {}, '실제 세계지도에서 누가 어디 있는지 봐요. 확대하면 거리까지 들어가요')),
        h('button', { onclick: () => { c(); freshSheet(); } }, h('b', {}, `✨ 새로 생김${freshCount() ? ` (${freshCount()})` : ''}`), h('small', {}, '이야기 중 새로 나온 인물·괴물·장소·장비를 보고 ✅ 확정해요. 메인 봇은 그대로예요')),
        h('button', { onclick: () => { c(); playItemsSheet(); } }, h('b', {}, '📦 도감'), h('small', {}, '이야기에 나온 아이템·장비·스킬이 알아서 쌓여요')),
      ], true],
      ['🎭 재미 더하기 (개입·시점·대결)', [
        h('button', { onclick: () => { c(); cueSheet(); } }, h('b', {}, '🎬 사건 넣기 (작가 개입)'), h('small', {}, '비가 온다, 누가 쓰러진다 같은 사건을 한 번 눌러 던져요')),
        h('button', { onclick: () => { c(); povSheet(); } }, h('b', {}, '👁 인물 시점'), h('small', {}, '방금 장면을 한 인물의 눈과 속마음으로 다시 읽어요')),
        h('button', { onclick: () => { c(); duelSheet(); } }, h('b', {}, '⚔️ 대결 시뮬레이션'), h('small', {}, '두 인물을 붙여 누가 이기는지 짧은 전투 장면과 삽화로 봐요')),
      ], true],
      ['📤 내보내기·원본 반영', [
        h('button', { onclick: () => { c(); bookSheet(); } }, h('b', {}, '📕 책으로 내보내기'), h('small', {}, '이야기와 삽화를 책처럼 읽는 파일 하나로 묶어요')),
        h('button', { onclick: () => { c(); mergeSheet(); } }, h('b', {}, '🧩 원본 봇에 반영하기'), h('small', {}, '이 이야기에서 바뀐 몸·능력·등급·관계·새 인물을 항목마다 골라 원본에 넣어요. 되돌리기도 돼요')),
        h('button', { onclick: () => { c(); exportSheet(); } }, h('b', {}, '📲 포켓리스로 가져가기'), h('small', {}, '봇 파일과 지금까지의 대화를 내보내요')),
      ], true],
    ]));
  };
  // 봇 파일을 엔진에 (다시) 올려요. 봇 쪽 설정(📰 세상 반응 등)을 바꾼 뒤에도 불러요.
  const reload = async () => {
    await E.load(new Uint8Array(await (await charxLite(fixBotUser(b, user))).arrayBuffer()), safeName(b.name) + '.charx', user);
    // 로어 예산(토큰): 20000이면 상시 카드·사건표가 먼저 자리를 차지해, 이번 장면에 이름이 나온 인물 카드(뒤쪽 순서)가 빠졌어요 (8명을 부르면 4명만 들어옴 — 50턴 시험 12-16)
    E.setLimits({ maxContext: 48000, maxResponse: 3000, loreToken: 30000 });
    promptName = await applyPlayPrompt(E);
    E.restore(p.snap);
    try { cutBackfill(); } catch (e) { console.warn(e); }
    applyMem();
  };
  const onBack = async () => {
    if (!host.isConnected) { document.removeEventListener('visibilitychange', onBack); return; }
    if (document.hidden || busyNow || recording || playPending.has(p.id) || !cloud.configured(state.settings)) return;
    // 다른 기기·채팅에서 봇의 로어/설정을 고쳤으면(예: 장석훈 계급) 열려 있는 이야기의 엔진에도 다시 올려요. 안 그러면 나갔다 들어올 때까지 옛 로어로 계속 써요
    try {
      const f = await db.getBot(b.id);
      const BF = ['lore', 'description', 'scenario', 'personality', 'first_mes', 'system_prompt', 'post_history_instructions', 'alternate_greetings'];
      const sg = (x) => sigStr(JSON.stringify(BF.map((k) => x[k])));
      if (f && (f.updated || 0) > (b.updated || 0) && sg(f) !== sg(b)) {
        for (const k of BF) b[k] = f[k];
        b.lore.forEach((l) => { l.ext ||= {}; });
        b.updated = f.updated;
        await reload();
        toast('☁️ 고쳐진 봇 설정을 이야기에 반영했어요', 3500);
      }
    } catch (e) { console.warn('봇 고침 반영', e); }
    try {
      const r = (await cloud.playList(state.settings, b.id)).find((x) => x.id === p.id);
      if (r && !r.deleted && r.updated > (p.updated || 0)) toast('☁️ 다른 기기에서 이 이야기를 더 진행했어요', 15000, ['최신으로 받기', async () => { const np = await playLoad({ id: p.id, updated: r.updated, cloud: true }).catch(() => null); if (np) { closeMe(); playScreen(np); } }]);
    } catch {}
  };
  document.addEventListener('visibilitychange', onBack);
  try {
    // 공방 주소: 다른 기기에서 넣어 둔 게 있으면 받고, 이 기기에만 있으면 다른 기기에서도 쓸지 한 번 물어요
    podPull().then((got) => {
      const st = state.settings;
      if (got) { status(); return; }
      if (st.podUrl && st.podSync === undefined && cloud.configured(st) && !st.podSyncAsked) {
        st.podSyncAsked = true; saveSettings();
        toast('🎨 이 기기의 공방 주소를 폰·다른 PC에서도 쓸까요?', 15000, ['네, 같이 쓰기', async () => { st.podSync = true; await podPush(); toast('이제 다른 기기에서도 공방이 연결돼요'); }]);
      }
    });
    try { if (!localStorage.getItem('gbPlayTip')) { localStorage.setItem('gbPlayTip', '1'); toast('💡 아래 칸에 말하거나 그냥 [이어가기]를 눌러 보세요. 기억·지도·연표는 ☰ 더보기에 있어요', 14000, ['❓ 가이드', () => guideSheet()]); } } catch {}
    if (b.buzz === undefined) { b.buzz = true; touch(); await saveNow(); } // ▶ 플레이를 처음 여는 봇은 📰 세상 반응을 켜 둬요
    await reload(); engineUp = true;
    if (fresh) await persist();
    await draw(); status();
    recap();
    { const man = !!state.introManual; state.introManual = false; introCheck({ manual: man }).catch((e) => console.warn('새 로어 확인 실패', e)); }
  } catch (e) { info.textContent = ''; toast('리스 엔진이 봇을 못 열었어요: ' + (e.message || e), 8000); }
}

// 🆕 원본 봇에 새로 생긴 인물·괴물·장소·세력·설정: 이야기를 열 때 알려 주고, 고르면 이 이야기에 자연스럽게 들여보내요
// p.loreSeen = 이 이야기가 이미 아는 원본 로어 id. 처음엔 이야기를 시작할 무렵의 🕘 버전 기록(없으면 가장 오래된 기록)을 기준으로 잡아요
const introKind = (l) => { const k = kindOf(l); return k === 'person' ? '🧑 인물' : k === 'monster' ? '👾 괴물' : k === 'place' ? '📍 장소' : extOf(l).gongbang_faction ? '🏳 세력' : '📄 설정'; };
const introLoreList = (b) => (b.lore || []).filter((l) => l && l.id && l.name && !groupIdOf(l) && l.enabled !== false && !/^(🔗|🎬|🧍|\[기록\]|공방 |\[(?:관계|티어|소지|소속|장소)·자동)/.test(l.name) && !Object.keys(extOf(l)).some((k) => /^gongbang_.*_rule$/.test(k)));
async function introBase(p, b) {
  if (Array.isArray(p.loreSeen)) return null;
  if (b.story && b.story.base) return Object.keys(b.story.base); // 📖 이야기 봇: 복사할 때 원본에 있던 로어가 기준
  const vers = ((await db.getKv('ver2:' + b.id)) || []).filter((v) => v && v.bot && Array.isArray(v.bot.lore));
  const before = vers.filter((v) => v.at <= (p.created || 0)).sort((x, y) => y.at - x.at)[0] || vers.sort((x, y) => x.at - y.at)[0];
  return before ? before.bot.lore.map((l) => l.id) : introLoreList(b).map((l) => l.id);
}
// 🔄 원본에서 새로 생긴 카드·고쳐진 카드를 찾아요 (읽기만 해요. all=true면 전에 ✕로 넘긴 것도 다시 포함)
function introScan(p, b, ob, all) {
  const toStory = !!b.story && ob !== b;
  const seen = new Set([...(p.loreSeen || []), ...(ob !== b ? b.lore.map((l) => l.id) : [])]);
  const known = new Set([...Object.keys((p.mem && p.mem.cast) || {}), ...((p.mem && p.mem.wiki) || []).map((w) => w.name), ...(ob !== b ? b.lore.map((l) => l.name) : [])].map(normName));
  const list = introLoreList(ob);
  const cand = all ? list.filter((l) => !(ob !== b && b.lore.some((x) => x.id === l.id))) : list.filter((l) => !seen.has(l.id));
  const news = cand.filter((l) => !known.has(normName(l.name)));
  const edits = toStory ? introEdits(b, ob, all ? null : p.editSeen) : [];
  return { ob, toStory, news, edits, silent: cand.filter((l) => !news.includes(l)) };
}
// 이야기 봇 화면용: 원본에서 바뀐 게 몇 개인지 (가볍게: 이 기기에 있는 이야기 기록만 읽고, 5초 안엔 다시 안 세요)
const origCnt = new Map();
async function origChangeCount(b, force) {
  if (!b || !b.story) return 0;
  const hit = origCnt.get(b.id); if (!force && hit && Date.now() - hit.t < 5000) return hit.n;
  let n = 0;
  try {
    const ob = await db.getBot(b.story.of); const p = b.story.playId && await db.getKv(playKey(b.story.playId));
    if (ob && p && Array.isArray(p.loreSeen)) { const sc = introScan(p, b, ob, false); n = sc.news.length + sc.edits.length; }
  } catch (e) { console.warn('원본 바뀐 것 세기 실패', e); }
  origCnt.set(b.id, { t: Date.now(), n }); return n;
}
// 플레이 화면이 열려 있는 동안은 자동 클라우드 맞추기(cloudSync)가 멈춰 있어요. 그래서 Claude가 원본을 고쳐도 이 기기엔 옛날 원본이 남아 있을 수 있어서, 🔄 확인 전에 원본만 먼저 받아요
async function pullOrigFresh(b) {
  if (!b || !b.story || !b.story.of || !cloud.configured(state.settings) || cloudBusy) return;
  cloudBusy = true;
  try { await saveNow(); const r = await cloud.sync(state.settings, db, { only: [b.story.of], onBefore: (l) => addVersion(l, '☁️ 받기 전').catch(() => {}) }); origCnt.delete(b.id); if (r && r.error) throw new Error(r.error); }
  catch (e) { toast('☁️ 원본을 클라우드에서 못 받았어요 (이 기기에 있는 걸로 확인할게요): ' + (e.message || e), 6000); }
  finally { cloudBusy = false; }
}
// 🔄 이야기 봇 화면에서 누르면: 열려 있는 이야기 화면(없으면 이어서 열어서) 확인 목록을 띄워요
async function origCheckNow(b) {
  origCnt.delete(b.id);
  const pg = document.querySelector('.playpage');
  if (pg && pg.__introCheck) { if (pg.__show) await pg.__show(); return pg.__introCheck(); }
  state.introManual = true; return playStory();
}
const introBrief = (l) => clip(plain(l.content || '').replace(/^\s*@@\S+.*$/gm, '').replace(/\s+/g, ' ').trim(), 110);

// 📌 작가가 직접 넣는 이 이야기만의 설정 (원본 봇은 그대로 · 🧩 원본에 반영에서 고르면 원본에도 들어가요)
const NOTE_KIND = { world: ['other', '🌐 세계관'], rule: ['other', '📏 규칙'], person: ['person', '🧑 인물'], place: ['place', '📍 장소'], faction: ['faction', '🏳 세력'], thing: ['thing', '🎒 물건'], monster: ['monster', '👾 괴물'] };
function addUserDoc(mem, d) {
  const name = String(d.name || '').trim().slice(0, 40); const text = String(d.text || '').trim().slice(0, 2400);
  if (!name || !text) return null;
  const nk = NOTE_KIND[d.kind] || NOTE_KIND.world; const always = d.always != null ? !!d.always : nk[0] === 'other';
  const keys = [...new Set([name, ...((Array.isArray(d.keys) ? d.keys : String(d.keys || '').split(',')).map((k) => String(k).trim()).filter((k) => k.length >= 1))])].slice(0, 6);
  let w = (mem.wiki || []).find((x) => x.name === name);
  if (w) Object.assign(w, { text: w.src === 'user' ? text : `${w.text}\n${text}`, keys: [...new Set([...(w.keys || []), ...keys])].slice(0, 6), locked: true, src: 'user', policy: always ? 'always' : (w.policy || 'auto') });
  else { w = { id: crypto.randomUUID(), name, kind: nk[0], keys, text, policy: always ? 'always' : 'auto', locked: true, src: 'user', note: nk[1], updatedAt: mem.recordedTo || 0 }; (mem.wiki ||= []).push(w); }
  // 🧩 원본에 반영 목록에도 '새로 생긴 것'으로 올려요
  (mem.chg ||= []).push({ id: crypto.randomUUID(), at: mem.recordedTo || 0, msg: mem.recordedTo || 0, when: mem.when || '', kind: 'new', who: name, what: nk[1], from: '', to: clip(text, 120), why: '작가가 이 이야기에 넣은 설정' });
  return w;
}
const addPin = (mem, text, src = 'user') => { const t = String(text || '').trim().slice(0, 400); if (!t) return null; const x = { id: crypto.randomUUID(), text: t, at: mem.recordedTo || 0, when: mem.when || '', src }; (mem.pins ||= []).push(x); return x; };
// 채팅 속 "이 설정 추가해줘 / 기억해줘 / (OOC …)" 알아보기
const NOTE_ASK_RE = /^\s*(?:\(\(|\(?\s*OOC\b|📌)|(?:설정|세계관|규칙|사실|로어|위키|기억|인물|캐릭터|캐릭|장소|세력)[^\n.!?]{0,30}?(?:추가|넣어|넣|저장|등록|적어|반영|기억)\s*(?:해\s*줘|해\s*주세요|해\s*둬|해\s*놔|해\s*주라|해\s*줄래|하자|해라|해)|기억\s*해\s*(?:줘|둬|놔|주세요|주라)/i;
// 표시 없이 보낸 말 중 '설정·상태를 바꾸는 말'처럼 보이는 것만 골라요 (그냥 행동·대사는 AI를 부르지 않고 바로 이야기로 가요)
const DIRECTIVE_RE = /^[^\s:："“'‘]{2,12}\s*[:：]\s*\S|(?:강해졌|약해졌|세졌|빨라졌|느려졌|커졌|작아졌|늘었|줄었|성장했|각성했|깨달았|달라졌|바뀌었|바뀐|변했|생겼|잃었|얻었|믿게|싫어하게|좋아하게|사실은|사실 |원래는|이제부터|이제 |앞으로|부터는|정정|이거 말고|이건 말고|이건 아니|아니 이거|말고 |더 (?:강|약|세|빠르|느리)|(?:강|약|세)해짐|강화|약화|해줘|했으면|됐으면|되게|으로 해$|로 해$)/;
const directiveLook = (t) => { const s = String(t || '').trim(); if (!s || s.length > 300 || /^🎬/.test(s) || s === '이야기 이어가기') return false; return DIRECTIVE_RE.test(s.replace(/["“][^"”]*["”]|['‘][^'’]*['’]|「[^」]*」|『[^』]*』/g, ' ')); };
const noteAsk = (t) => NOTE_ASK_RE.test(String(t || "").replace(/["“][^"”]*["”]|['‘][^'’]*['’]|「[^」]*」|『[^』]*』/g, " ")); // 따옴표 속 대사("기억해 줘")는 이야기 속 말이에요

function noteDocSheet(mem, done) {
  const name = h('input', { placeholder: '제목 (예: 마나 결정, 해경 3함대, 정만수)', style: { width: '100%' } });
  const kind = h('select', {}, Object.entries(NOTE_KIND).map(([v, [, t]]) => h('option', { value: v }, t)));
  const keys = h('input', { placeholder: '부르는 말, 쉼표로 (인물·장소는 이름이 나올 때 들어가요)', style: { width: '100%' } });
  const text = h('textarea', { rows: 8, placeholder: '설정을 자유롭게 적어요. 이 이야기에만 들어가고 원본 봇은 그대로예요.', style: { width: '100%' } });
  const always = h('input', { type: 'checkbox', checked: true });
  kind.onchange = () => { always.checked = NOTE_KIND[kind.value][0] === 'other'; };
  const c = sheet('＋ 이 이야기에만 설정 추가', h('label', { class: 'f' }, '종류'), kind, h('label', { class: 'f' }, '제목'), name, h('label', { class: 'f' }, '부르는 말'), keys, h('label', { class: 'f' }, '내용'), text,
    h('label', { class: 'chk', style: { margin: '6px 0' } }, always, ' 매 답마다 항상 넣기 (끄면 이름이 대화에 나올 때만)'),
    h('p', { class: 'hint' }, '나중에 ☰ → 🧩 원본에 반영에서 원본 봇에도 넣을지 고를 수 있어요.'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => { const w = addUserDoc(mem, { name: name.value, kind: kind.value, keys: keys.value, text: text.value, always: always.checked }); if (!w) return toast('제목과 내용을 적어 주세요'); c(); await done(w); toast(`📌 "${w.name}"을(를) 이 이야기에 넣었어요. 다음 답부터 들어가요`); } }, '넣기'), h('button', { class: 'btn', onclick: () => c() }, '취소')));
}
// 📖 기록 보기·고치기
function memSheet(p, ctx) {
  const m = p.mem;
  m.looks ||= {};
  const body = h('div', {});
  const save = async () => { ctx.applyMem(); await ctx.persist(); ctx.status(); };
  const area = (val, rows, on) => h('textarea', { rows, value: val, style: { width: '100%' }, onchange: async (e) => { on(e.target.value); await save(); } });
  const draw = () => {
    const wiki = [...m.wiki].sort((a, c) => (a.kind || '').localeCompare(c.kind || '') || a.name.localeCompare(c.name));
    body.replaceChildren(...[
      h('h3', {}, `📌 항상 기억 (${(m.pins || []).length})`), h('p', { class: 'hint' }, '여기 적은 건 매 답마다 꼭 들어가고, 기록이 덮어쓰지 않아요. 대화를 되돌려도 남아요. 채팅에 "○○ 기억해줘"라고 써도 여기로 들어와요.'),
      (m.pins || []).map((x) => h('div', { class: 'row', style: { gap: '4px', alignItems: 'center', margin: '3px 0', flexWrap: 'nowrap' } },
        h('input', { type: 'checkbox', checked: !x.off, title: '켜기·끄기', onchange: async (e) => { x.off = !e.target.checked; await save(); draw(); } }),
        h('input', { value: x.text, class: 'grow', style: { minWidth: 0, opacity: x.off ? 0.5 : 1 }, onchange: async (e) => { x.text = e.target.value.trim().slice(0, 400); await save(); } }),
        h('button', { class: 'btn small danger', onclick: async () => { m.pins.splice(m.pins.indexOf(x), 1); await save(); draw(); } }, '✕'))),
      h('div', { class: 'row', style: { gap: '4px', margin: '4px 0 10px' } },
        (() => { const inp = h('input', { class: 'grow', placeholder: '예) 이 세계에서 마나 결정은 돈처럼 쓰인다', style: { minWidth: 0 } });
          return [inp, h('button', { class: 'btn small', onclick: async () => { if (!addPin(m, inp.value)) return; inp.value = ''; await save(); draw(); } }, '📌 고정')]; })()),
      h('h3', {}, '📌 지금 상황'), h('p', { class: 'hint' }, '매 답마다 항상 들어가요.'), area(m.now, 5, (v) => { m.now = v; }),
      h('h3', {}, `🔒 확정된 사실 (${(m.facts || []).length})`), h('p', { class: 'hint' }, '죽음·약속·비밀·영구 변화·금기처럼 되돌릴 수 없는 일이에요. 기록이 알아서 적고, 매 답마다 항상 들어가요. 직접 추가하거나 고칠 수 있어요.'),
      (m.facts || []).map((f) => h('div', { style: { margin: '6px 0', paddingBottom: '6px', borderBottom: '1px solid var(--line)' } },
        h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', marginBottom: '3px' } },
          h('select', { style: { width: 'auto', flex: '0 0 auto' }, onchange: async (e) => { f.kind = e.target.value; await save(); } }, Object.entries(FACT_KIND).map(([v, t]) => { const o = h('option', { value: v }, t); if (f.kind === v) o.selected = true; return o; })),
          h('span', { class: 'hint grow', style: { margin: 0 } }, cw(f.when || '') + (f.done ? ` · ✓ ${f.done}${f.doneWhen ? ' (' + cw(f.doneWhen) + ')' : ''}` : '')),
          f.done ? h('button', { class: 'btn small', title: '아직 안 끝난 걸로 되돌려요', onclick: async () => { f.done = ''; f.doneAt = 0; await save(); draw(); } }, '↺') : '',
          h('button', { class: 'btn small', title: '잠그면 기록이 덮어쓰거나 지우지 못해요', onclick: async () => { f.locked = !f.locked; await save(); draw(); } }, f.locked ? '🔒' : '🔓'),
          h('button', { class: 'btn small danger', onclick: async () => { m.facts.splice(m.facts.indexOf(f), 1); await save(); draw(); } }, '✕')),
        h('input', { value: f.text, style: { width: '100%' }, onchange: async (e) => { f.text = e.target.value.trim().slice(0, 160); f.src = 'user'; await save(); } }))),
      h('div', { class: 'row', style: { gap: '4px', margin: '4px 0 10px' } },
        (() => { const inp = h('input', { class: 'grow', placeholder: '예) 윤재원 소방사는 빈 집에서 순직했다', style: { minWidth: 0 } });
          return [inp, h('button', { class: 'btn small', onclick: async () => { const t = inp.value.trim(); if (!t) return; (m.facts ||= []).push({ id: crypto.randomUUID(), kind: /죽|순직|사망|실종/.test(t) ? 'death' : /약속|맹세|계약/.test(t) ? 'promise' : /비밀|모른|알게/.test(t) ? 'secret' : 'rule', text: t.slice(0, 160), who: [], at: m.recordedTo || 0, when: m.when || '', src: 'user', locked: true }); await save(); draw(); } }, '+ 추가')]; })()),
      h('h3', {}, `🧵 열린 떡밥 (${(m.threads || []).filter((t) => !t.done).length})`), h('p', { class: 'hint' }, '아직 풀리지 않은 복선·약속이에요. 풀린 건 기록이 체크해 주고, 안 풀린 것만 항상 들어가요. 억지로 서둘러 풀지 않게 안내해요.'),
      (m.threads || []).map((t) => h('div', { class: 'row', style: { gap: '4px', alignItems: 'center', margin: '3px 0', flexWrap: 'nowrap' } },
        h('input', { type: 'checkbox', checked: !!t.done, title: '풀림', onchange: async (e) => { t.done = e.target.checked; await save(); draw(); } }),
        h('input', { value: t.text, class: 'grow', style: { minWidth: 0, opacity: t.done ? 0.5 : 1, textDecoration: t.done ? 'line-through' : 'none' }, onchange: async (e) => { t.text = e.target.value.trim().slice(0, 160); await save(); } }),
        h('button', { class: 'btn small danger', onclick: async () => { m.threads.splice(m.threads.indexOf(t), 1); await save(); draw(); } }, '✕'))),
      h('div', { class: 'row', style: { gap: '4px', margin: '4px 0 10px' } },
        (() => { const inp = h('input', { class: 'grow', placeholder: '예) 석규가 숨기고 있는 문양 돌 조각의 정체', style: { minWidth: 0 } });
          return [inp, h('button', { class: 'btn small', onclick: async () => { const t = inp.value.trim(); if (!t) return; (m.threads ||= []).push({ id: crypto.randomUUID(), text: t.slice(0, 160), at: m.recordedTo || 0, when: m.when || '', done: false }); await save(); draw(); } }, '+ 추가')]; })()),
      h('h3', {}, `📖 이야기 위키 (${m.wiki.length})`), h('p', { class: 'hint' }, '이름(키)이 대화에 나올 때만 들어가요. "항상"으로 바꾸면 매번 들어가고, "끔"이면 안 들어가요. 🔒 잠그면 Claude가 안 고쳐요.'),
      h('button', { class: 'btn small', style: { margin: '2px 0 8px' }, onclick: () => noteDocSheet(m, async () => { await save(); draw(); }) }, '＋ 이 이야기에만 설정 추가 (세계관·인물·규칙)'),
      wiki.length ? wiki.map((w) => h('details', { class: 'diff' },
        h('summary', {}, h('b', {}, `${(KIND_LABEL[w.kind] || '📄').split(' ')[0]} ${w.name}`), ' ', h('span', { class: 'hint' }, [w.policy === 'always' ? '항상' : w.policy === 'off' ? '끔' : '', w.locked ? '🔒' : ''].filter(Boolean).join(' '))),
        h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', margin: '6px 0' } },
          h('input', { value: (w.keys || []).join(', '), placeholder: '키(쉼표로)', class: 'grow', onchange: async (e) => { w.keys = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); await save(); } }),
          h('select', { onchange: async (e) => { w.policy = e.target.value; await save(); draw(); } }, [['auto', '나올 때'], ['always', '항상'], ['off', '끔']].map(([v, t]) => { const o = h('option', { value: v }, t); if ((w.policy || 'auto') === v) o.selected = true; return o; })),
          h('button', { class: 'btn small', onclick: async () => { w.locked = !w.locked; await save(); draw(); } }, w.locked ? '🔓 풀기' : '🔒 잠그기'),
          h('button', { class: 'btn small danger', onclick: async () => { const at = m.wiki.indexOf(w); if (at < 0) return; m.wiki.splice(at, 1); await save(); draw(); toast(`"${w.name}" 문서를 지웠어요`, 8000, ['↶ 되돌리기', async () => { m.wiki.splice(Math.min(at, m.wiki.length), 0, w); await save(); draw(); }]); } }, '지우기')),
        area(w.text, 6, (v) => { w.text = v; }))) : h('p', { class: 'hint' }, '아직 없어요. 이야기를 진행하면 생겨요.'),
      h('h3', {}, `🧍 인물의 지금 모습 (${Object.keys(m.looks || {}).length})`), h('p', { class: 'hint' }, '이야기에서 바뀐 겉모습이에요. 글에도, 삽화에도 반영돼요. 몸의 변화(잘린 팔·기계 눈·흉터 등)는 계속 남고, 옷과 일시 상태(피·흙)는 이야기가 바뀌면 바뀌어요.'),
      Object.keys(m.looks || {}).length ? Object.entries(m.looks).map(([name, lk]) => h('details', { class: 'diff' },
        h('summary', {}, h('b', {}, '🧍 ' + name), ' ', h('span', { class: 'hint' }, clip(LOOK_PARTS.map(([k]) => (lk[k] && lk[k].ko) || '').filter(Boolean).join(' · '), 60) + (lk.locked ? ' 🔒' : ''))),
        LOOK_PARTS.map(([k, t]) => h('div', { style: { margin: '6px 0' } }, h('div', { class: 'hint', style: { margin: '0 0 2px' } }, t),
          h('input', { value: (lk[k] && lk[k].ko) || '', placeholder: '한국어로 (예: 왼팔을 잃고 기계 팔을 달았다)', style: { width: '100%' }, onchange: async (e) => { lk[k] = { ...(lk[k] || { tags: '' }), ko: e.target.value.trim() }; await save(); } }),
          h('input', { value: (lk[k] && lk[k].tags) || '', placeholder: '그림 태그 (영어, 비워 두면 다음 기록 때 채워요)', style: { width: '100%', marginTop: '2px', fontSize: '12px' }, onchange: async (e) => { lk[k] = { ...(lk[k] || { ko: '' }), tags: e.target.value.trim() }; await save(); } }))),
        (lk.wardrobe || []).length ? h('div', { style: { margin: '6px 0' } }, h('div', { class: 'hint', style: { margin: '0 0 2px' } }, '👕 이 이야기에서 생긴 옷차림 (다시 입으면 같은 그림으로 그려요)'),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, lk.wardrobe.map((o, i) => h('span', { class: 'chip', title: o.tags, style: { border: '1px solid var(--line)', borderRadius: '999px', padding: '2px 8px', fontSize: '12px' } }, o.name + ' ',
            h('button', { class: 'gsw', style: { border: 'none', background: 'none', cursor: 'pointer', minWidth: '32px', minHeight: '32px' }, title: '지우기', onclick: async () => { lk.wardrobe.splice(i, 1); await save(); draw(); } }, '×'))))) : null,
        h('div', { class: 'row', style: { gap: '6px' } },
          h('button', { class: 'btn small', onclick: async () => { lk.locked = !lk.locked; await save(); draw(); } }, lk.locked ? '🔓 풀기' : '🔒 잠그기'),
          h('button', { class: 'btn small danger', onclick: async () => { if (!confirm(`"${name}"의 지금 모습 기록을 지울까요?`)) return; delete m.looks[name]; await save(); draw(); } }, '지우기')))) : h('p', { class: 'hint' }, '아직 없어요. 이야기에서 누군가의 겉모습이 바뀌면 생겨요.'),
      h('h3', {}, '📚 지난 줄거리'), h('p', { class: 'hint' }, '사건 20줄마다 한 장으로, 장이 많이 쌓이면 오래된 장들을 한 부로 묶어요. 매 답마다 항상 들어가요. 아주 오래된 일은 이름이 다시 나오면 📜 옛 기억에서 원문을 찾아 넣어요.'),
      [...m.arcs, ...m.chapters].map((c) => h('details', { class: 'diff' }, h('summary', {}, h('b', {}, c.title)), area(c.text, 6, (v) => { c.text = v; }))),
      m.events.length > m.chapteredTo ? h('details', { class: 'diff', open: true }, h('summary', {}, h('b', {}, `최근 일 (${m.events.length - m.chapteredTo}줄, 아직 장으로 안 묶임)`)),
        area(m.events.slice(m.chapteredTo).join('\n'), 6, (v) => { m.events.splice(m.chapteredTo, m.events.length, ...v.split('\n').map((s) => s.trim()).filter(Boolean)); })) : null,
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '10px' } },
        h('button', { class: 'btn small ai', onclick: async (e) => {
          const btn = e.currentTarget; busy(btn, true);
          try { await ctx.recordUpTo(ctx.E.messages().length, true); toast('지금까지 대화를 기록했어요'); } catch (er) { toast(er.message, 6000); }
          busy(btn, false, '📖 지금 기록하기'); draw();
        } }, '📖 지금 기록하기'),
        h('button', { class: 'btn small', onclick: async (e) => {
          const n = ctx.E.messages().length;
          if (!confirm(`기록을 비우고 대화 ${n}개를 처음부터 다시 읽어 기록을 만들까요?\n12개씩 나눠 읽어서 AI를 약 ${Math.ceil(n / 12)}번 이상 불러요(Max 사용량이 들어요). 중간에 ⏹ 멈추기로 멈추고 나중에 "지금 기록하기"로 이어 할 수 있어요.`)) return;
          await ctx.wait();
          const keepLocks = m.wiki.filter((w) => w.locked);
          Object.assign(m, newMem(), { wiki: keepLocks, looks: Object.fromEntries(Object.entries(m.looks || {}).filter(([, lk]) => lk.locked)) });
          const btn = e.currentTarget; busy(btn, true);
          try { await ctx.recordUpTo(n, true); } catch (er) { toast(er.message, 6000); }
          busy(btn, false, '🔁 처음부터 기록 만들기'); draw();
        } }, '🔁 처음부터 기록 만들기'),
        h('button', { class: 'btn small ai', onclick: (e) => mergeToBot(p, e.currentTarget) }, '🧩 이 이야기를 봇에 합치기'))].flat(Infinity).filter((x) => x != null && x !== false));
  };
  draw();
  sheet('📖 이야기 기록', h('p', { class: 'hint' }, 'Claude가 이야기를 보며 적어 둔 기억이에요. 틀린 게 있으면 바로 고치세요. 고친 내용은 다음 답부터 반영돼요.'), body);
}
// 🧩 이야기 → 봇에 합치기: 새 인물·장소·설정·관계·장비를 봇에 넣어요. 미리 보고 고르고, 겹치는 건 기존 항목을 고쳐 써요.
async function mergeToBot(p, btn, label = '🧩 이 이야기를 봇에 합치기') {
  const viewBot = state.bot; let b = viewBot;
  if (viewBot.story) { // 📖 이야기 봇이면 진짜 원본 봇에 합쳐요
    b = await db.getBot(viewBot.story.of).catch(() => null);
    if (!b) return toast('원본 봇을 찾을 수 없어요. 원본이 지워졌어요', 6000);
    b.lore.forEach((l) => { l.ext ||= {}; });
  }
  const m = p.mem;
  if (!m.wiki.length && !Object.keys(m.looks || {}).length && !m.events.length) return toast('아직 합칠 기록이 없어요. 이야기를 좀 더 진행해 주세요');
  busy(btn, true);
  let j;
  try {
    const lore = b.lore.filter((l) => !groupIdOf(l) && l.name);
    const t = itemsOf(b);
    const story = [...m.arcs, ...m.chapters].map((c) => `■ ${c.title}\n${c.text}`).join('\n') + (m.events.length > m.chapteredTo ? '\n■ 최근 일\n' + m.events.slice(m.chapteredTo).map((e) => '- ' + e).join('\n') : '');
    j = await ai.chatJson(state.settings, ai.PLAY_MERGE_SYSTEM, [
      `봇: ${b.name}\n${clip(b.scenario || b.description, 800)}`,
      `봇 로어북(이미 있는 것):\n${lore.map((l) => `## ${l.name} [${kindOf(l)}] 키: ${l.keys.join(', ')}\n${cut(stripCbs(l.content).replace(/\n*\[(관계|티어|소지|소속|장소)·자동\][\s\S]*$/, ''), 1200)}`).join('\n\n') || '(없음)'}`,
      `봇 인물 목록: ${castOf(b).join(', ')}`,
      `봇 관계(이미 있는 것):\n${relsOf(b).map((r) => `${r.a} - ${r.b}: ${r.label}`).join('\n') || '(없음)'}`,
      `봇 도감(이미 있는 것): ${t.list.map((x) => x.name).join(', ') || '(없음)'}\n등급(낮은 순): ${t.grades.map((g) => g.name).join(', ')}`,
      `--- 이야기 "${p.title}" ---`,
      `이야기 위키:\n${m.wiki.map((w) => `## ${w.name} [${w.kind}] 키: ${(w.keys || []).join(', ')}\n${w.text}`).join('\n\n') || '(없음)'}`,
      `인물의 지금 모습:\n${Object.entries(m.looks || {}).map(([n, lk]) => `## ${n}\n${lookText(lk)}`).join('\n') || '(없음)'}`,
      `줄거리:\n${cut(story, 12000) || '(없음)'}`,
    ].join('\n\n'), { maxTokens: 16000 });
  } catch (e) { busy(btn, false, label); return toast(e.message || String(e), 7000); }
  busy(btn, false, label);
  const norm = (x) => String(x || '').replace(/\s/g, '').toLowerCase();
  const findLore = (name) => b.lore.find((l) => !groupIdOf(l) && l.name && norm(l.name) === norm(name));
  // 겹침 정리: AI가 "새 항목"이라 해도 같은 이름이 봇에 있으면 고쳐 쓰기로, 이미 있는 관계·도감은 빼요
  const lores = (Array.isArray(j.lore) ? j.lore : []).filter((x) => x && String(x.name || '').trim() && String(x.content || '').trim()).map((x) => {
    const target = findLore(x.update) || findLore(x.name) || b.lore.find((l) => !groupIdOf(l) && (l.keys || []).some((k) => norm(k) === norm(x.name)));
    return { ...x, target, on: true };
  }).filter((x) => !x.target || norm(stripCbs(x.target.content)) !== norm(x.content))
    // 같은 대상을 두 번 가리키면(별명으로 한 번 더 등) 첫 번째만 남겨요
    .filter((x, i, all) => all.findIndex((y) => (x.target ? y.target === x.target : !y.target && norm(y.name) === norm(x.name))) === i);
  const rels = (Array.isArray(j.relations) ? j.relations : []).filter((r) => r && r.a && r.b && r.label && r.a !== r.b).map((r) => {
    const old = relsOf(b).find((o) => (norm(o.a) === norm(r.a) && norm(o.b) === norm(r.b)) || (norm(o.a) === norm(r.b) && norm(o.b) === norm(r.a)));
    return { ...r, old, on: true };
  }).filter((r) => !r.old || norm(r.old.label) !== norm(r.label));
  const t = itemsOf(b);
  const items = (Array.isArray(j.items) ? j.items : []).filter((x) => x && String(x.name || '').trim() && !t.list.some((o) => norm(o.name) === norm(x.name))).map((x) => ({ ...x, on: true }));
  // 👕 이야기에서 생긴 옷차림 → 봇 인물의 옷차림 목록(없는 이름만 더해요. 전투·변신 모습은 건드리지 않아요)
  const fits = [];
  for (const [name, lk] of Object.entries(m.looks || {})) {
    const l = b.lore.find((y) => !groupIdOf(y) && y.name === name);
    if (!l) continue;
    const have = ((extOf(l).gongbang_look || {}).outfits || []).map((o) => normName(o && o.name));
    for (const o of lk.wardrobe || []) if (o && o.name && o.tags && !/^(전투|변신)/.test(o.name) && !have.includes(normName(o.name))) fits.push({ l, name: o.name, tags: o.tags, on: true });
  }
  if (!lores.length && !rels.length && !items.length && !fits.length) return toast('봇에 새로 넣을 내용이 없어요. 이미 다 들어 있어요', 5000);
  const chk = (x) => h('input', { type: 'checkbox', checked: x.on, onchange: (e) => { x.on = e.target.checked; } });
  const close = sheet('🧩 봇에 합치기 — 미리 보기',
    h('p', { class: 'hint' }, `"${p.title}"에서 생긴 내용이에요. 넣을 것만 체크하세요. 이미 봇에 있는 것은 뺐고, 같은 대상은 새로 만들지 않고 고쳐 써요. 합치기 전 상태는 🕘 버전 기록에 남아요.`),
    lores.length ? h('h3', {}, `로어북 ${lores.length}개`) : null,
    lores.map((x) => h('div', { class: 'diff' },
      h('label', { class: 'row', style: { gap: '6px', alignItems: 'center' } }, chk(x), h('b', { class: 'grow' }, `${x.target ? '✏️ 고쳐 쓰기' : '🆕 새로'} · ${x.target ? x.target.name : x.name}`)),
      x.why && h('div', { class: 'hint', style: { margin: '2px 0' } }, x.why),
      h('details', {}, h('summary', { class: 'hint' }, '내용 보기'), x.target && h('pre', { class: 'del' }, cut(stripCbs(x.target.content), 1500)), h('pre', { class: 'add' }, cut(x.content, 3000))))),
    rels.length ? h('h3', {}, `관계 ${rels.length}개`) : null,
    rels.map((r) => h('label', { class: 'diff row', style: { gap: '6px', alignItems: 'center' } }, chk(r), h('span', { class: 'grow' }, `${r.a} ↔ ${r.b}: ${r.label}${r.old ? ` (전: ${r.old.label})` : ''}`))),
    items.length ? h('h3', {}, `도감 ${items.length}개`) : null,
    items.map((x) => h('label', { class: 'diff row', style: { gap: '6px', alignItems: 'center' } }, chk(x), h('span', { class: 'grow' }, `${typeIcon(x.type)} ${x.name}${x.owner ? ` · ${x.owner}` : ''}${x.effect ? ` — ${clip(x.effect, 60)}` : ''}`))),
    fits.length ? h('h3', {}, `옷차림 ${fits.length}개`) : null,
    fits.map((x) => h('label', { class: 'diff row', style: { gap: '6px', alignItems: 'center' } }, chk(x), h('span', { class: 'grow' }, `👕 ${x.l.name} · ${x.name}`, h('div', { class: 'hint', style: { margin: 0 } }, clip(x.tags, 80))))),
    h('div', { class: 'row', style: { gap: '6px', marginTop: '10px' } },
      h('button', { class: 'btn primary', onclick: async () => {
        await addVersion(b, `🧩 "${p.title}" 합치기 전`).catch(() => {});
        let n = 0;
        for (const x of lores.filter((y) => y.on)) {
          let l = x.target;
          const keys = [...new Set([...(l ? l.keys : []), x.name, ...(Array.isArray(x.keys) ? x.keys : [])].map((k) => String(k).trim()).filter(Boolean))];
          if (l) {
            // 자동 칸([관계·자동] 등)은 그대로 두고 그 위 본문만 바꿔요
            const auto = (String(l.content).match(/\n*\[(관계|티어|소지|소속|장소)·자동\][\s\S]*$/) || [''])[0];
            l.content = x.content.trim() + auto; l.keys = keys;
          } else {
            l = newLore(); l.name = x.name.trim(); l.keys = keys; l.content = x.content.trim();
            extOf(l).da_kind = ['person', 'place', 'setting'].includes(x.kind) ? x.kind : 'setting';
            b.lore.push(l);
            // 새 인물이면 이야기에서 쌓인 영구 외형 변화를 그림 태그로도 넘겨요
            const lk = (m.looks || {})[l.name];
            if (x.kind === 'person' && lk && lk.perm && lk.perm.tags) extOf(l).gongbang_look = { appearance: lk.perm.tags, outfits: [{ name: '평소', tags: (lk.outfit && lk.outfit.tags) || '' }] };
          }
          n++;
        }
        for (const r of rels.filter((y) => y.on)) { if (r.old) r.old.label = r.label; else relsOf(b).push({ a: r.a, b: r.b, label: r.label }); n++; }
        for (const x of items.filter((y) => y.on)) {
          t.list.push({ id: crypto.randomUUID(), type: ['아이템', '장비', '스킬'].includes(x.type) ? x.type : '아이템', name: x.name.trim(), grade: t.grades.some((g) => g.name === x.grade) ? x.grade : t.grades[0].name, owner: String(x.owner || ''), origin: '', history: [], effect: String(x.effect || ''), desc: String(x.desc || '') });
          n++;
        }
        for (const x of fits.filter((y) => y.on)) {
          const look = (extOf(x.l).gongbang_look ||= { appearance: '', outfits: [] });
          look.outfits ||= [];
          if (!look.outfits.some((o) => normName(o && o.name) === normName(x.name))) { look.outfits.push({ name: x.name, tags: x.tags }); n++; }
        }
        const vo = state.viewOnly;
        state.bot = b; state.viewOnly = false;
        try { for (const f of [syncStoryRules, syncRelLore, syncItemLore]) { try { f(b); } catch (e) { console.warn('auto sync', e); } } touch(); await saveNow(); }
        finally { state.bot = viewBot; state.viewOnly = vo; }
        redraw(); close();
        toast(`🧩 ${n}개를 봇에 합쳤어요. 되돌리려면 ⋯ → 🕘 버전 기록`, 6000, null, 'ach');
      } }, '합치기'),
      h('button', { class: 'btn', onclick: () => close() }, '취소')));
}

// ---------- ✨ 첫 메시지 여러 개 뽑기 ----------
function greetingsGenSheet() {
  const b = state.bot;
  const req = h('textarea', { rows: 2, placeholder: '예) 학교·집·비 오는 밤처럼 다양하게 / 첫 만남 장면 위주로 (비워도 돼요)' });
  const num = h('select', {}, [3, 4, 5].map((n) => h('option', { value: n }, `${n}개`)));
  const out = h('div', {});
  const go = h('button', { class: 'btn ai', style: { width: '100%', marginTop: '10px' } }, '✨ 뽑기');
  go.onclick = async () => {
    busy(go, true);
    try {
      const prompt = `봇 설정:\n${botContext(b)}\n\n지금 다른 첫 메시지 ${b.alternate_greetings.length}개.\n\n요청: 첫 메시지 ${num.value}개. ${req.value}`;
      const j = await ai.chatJson(state.settings, ai.GREETINGS_SYSTEM, prompt);
      const list = (j.greetings || []).filter((g) => g && typeof g.text === 'string' && g.text.trim());
      if (!list.length) throw new Error('AI가 첫 메시지를 안 줬어요');
      out.replaceChildren(...list.map((g) => {
        const btn = h('button', { class: 'btn small primary' }, b.first_mes ? '+ 다른 첫 메시지로 넣기' : '첫 메시지로 넣기');
        btn.onclick = () => {
          if (!b.first_mes) b.first_mes = g.text; else b.alternate_greetings.push(g.text);
          touch(); redraw();
          btn.disabled = true; btn.textContent = '넣었어요 ✓';
        };
        return h('div', { class: 'diff' }, h('b', {}, g.title || '첫 메시지'), h('pre', { class: 'add' }, cut(g.text, 3000)), h('div', { class: 'row' }, h('div', { class: 'grow' }), btn));
      }));
    } catch (e) { toast(e.message, 6000); }
    busy(go, false, '✨ 다시 뽑기');
  };
  sheet('✨ 첫 메시지 여러 개 뽑기',
    h('p', { class: 'hint' }, '상황이 다른 시작 장면을 AI가 몇 개 써 줘요. 마음에 드는 것만 골라 넣으세요.'),
    h('div', { class: 'row' }, h('label', { class: 'f grow' }, '바라는 점'), num), req, go, out);
  onClose(redraw);
}

// ---------- 🗣 말투 점검 (시험 대화에서) ----------
async function voiceCheck(msgs, user, btn) {
  const b = state.bot;
  const lines = msgs.filter((m) => m.role === 'assistant' && m.text && m.text !== '…').map((m) => fill(m.text, b, user));
  if (lines.length < 2) return toast('봇 답이 두 개 이상 있어야 점검할 수 있어요 (첫 메시지 말고 대화를 조금 해 보세요)', 5000);
  busy(btn, true);
  try {
    const setting = [`이름: ${b.name}`, `설명:\n${clip(b.description, 2500)}`, `성격: ${b.personality}`, `상황: ${clip(b.scenario, 800)}`, b.mes_example && `대화 예시:\n${clip(b.mes_example, 2000)}`].filter(Boolean).join('\n');
    const j = await ai.chatJson(state.settings, ai.VOICE_SYSTEM, `봇 설정:\n${setting}\n\n시험 대화에서 캐릭터가 한 말:\n${lines.slice(-8).map((t, i) => `(${i + 1}) ${clip(t, 1500)}`).join('\n\n')}`, { maxTokens: 3000 });
    const issues = Array.isArray(j.issues) ? j.issues : [];
    sheet('🗣 말투 점검',
      h('p', {}, (issues.length ? '⚠ ' : '✓ ') + (j.summary || (issues.length ? '설정과 다른 곳이 있어요' : '설정과 잘 맞아요'))),
      issues.map((x) => h('div', { class: 'diff' },
        h('b', {}, x.problem || '설정과 달라요'),
        x.quote && h('pre', { class: 'del' }, cut(x.quote, 800)),
        x.fix && h('pre', { class: 'add' }, cut(x.fix, 800)))),
      j.tip && h('div', { class: 'card' }, h('b', {}, '설정 고치기 팁'), h('p', {}, j.tip),
        h('button', { class: 'btn small ai', onclick: () => { document.querySelectorAll('.sheet-bg').forEach((x) => x.remove()); aiPrefill(`말투 점검 결과대로 설정을 고쳐 줘: ${j.tip}`); } }, 'AI에게 설정 고치게 하기')));
  } catch (e) { toast(e.message, 6000); }
  busy(btn, false, '🗣 말투 점검');
}

// ---------- 🔍 로어북 점검 ----------
function loreIssues(b) {
  // 더스크가 관리하는 항목(규칙·게이지·옷차림·블럭)은 빼요
  const duskManaged = (l) => ['da_rule', 'da_gauge', 'da_gimmick', 'da_blocks', 'da_outfit'].some((k) => k in extOf(l));
  const nodes = b.lore.filter((l) => !groupIdOf(l) && !duskManaged(l) && (!extOf(l).da_kind || KINDS[extOf(l).da_kind]));
  const out = [];
  const push = (l, level, text) => out.push({ l, level, text });
  const keyOwners = new Map();
  for (const l of nodes) {
    const name = l.name || '(이름 없음)';
    const body = plain(l.content).trim();
    if (!body) push(l, 'warn', `"${name}": 내용이 비어 있어요`);
    if (l.enabled === false) push(l, 'info', `"${name}": 꺼져 있어요 (채팅에 안 나와요)`);
    else if (!isAlways(l) && !l.keys.filter(Boolean).length && !/^@@(activate|always)/m.test(l.content || '')) push(l, 'warn', `"${name}": 키워드가 없어서 절대 안 켜져요`);
    if (l.keys.some((k) => k && k.trim().length === 1)) push(l, 'info', `"${name}": 한 글자 키워드(${l.keys.filter((k) => k.trim().length === 1).join(', ')})는 아무 데서나 켜져요`);
    if (isAlways(l) && body.length > 2000) push(l, 'info', `"${name}": 늘 켜지는데 ${body.length}자로 길어요 (매번 글자 수를 차지해요)`);
    for (const k of l.keys) {
      const kk = String(k || '').trim().toLowerCase();
      if (!kk) continue;
      if (!keyOwners.has(kk)) keyOwners.set(kk, []);
      keyOwners.get(kk).push(l);
    }
  }
  const seen = new Set();
  for (const [k, ls] of keyOwners) {
    const uniq = [...new Set(ls)];
    if (uniq.length < 2) continue;
    const sig = uniq.map((l) => l.id).sort().join();
    if (seen.has(sig)) continue;
    seen.add(sig);
    const shared = [...keyOwners].filter(([, v]) => [...new Set(v)].length === uniq.length && uniq.every((l) => v.includes(l))).map(([kw]) => kw);
    push(uniq[0], 'info', `키워드 "${shared.join(', ')}"가 ${uniq.map((l) => `"${l.name}"`).join(', ')}에 같이 있어서 함께 켜져요`);
  }
  const byName = new Map();
  for (const l of nodes) { const n = (l.name || '').trim(); if (n) byName.set(n, [...(byName.get(n) || []), l]); }
  for (const [n, ls] of byName) if (ls.length > 1) push(ls[0], 'warn', `이름이 같은 항목이 ${ls.length}개 있어요: "${n}"`);
  return out.sort((x, y) => (x.level === y.level ? 0 : x.level === 'warn' ? -1 : 1));
}
function loreCheckSheet() {
  const b = state.bot;
  const issues = loreIssues(b);
  const ai_ = h('button', { class: 'btn ai', style: { width: '100%', marginTop: '12px' } }, '✨ AI에게 빠진 설정 찾게 하기');
  ai_.onclick = async () => {
    busy(ai_, true);
    try {
      const j = await ai.chatJson(state.settings, ai.GAPS_SYSTEM, `지금 봇:\n${botContext(b)}`);
      const changes = (Array.isArray(j.changes) ? j.changes : []).filter((c) => c && c.op === 'lore_add');
      if (!changes.length) { toast(j.summary || '빠진 설정을 찾지 못했어요', 6000); busy(ai_, false, '✨ AI에게 빠진 설정 찾게 하기'); return; }
      close();
      reviewSheet(j.summary || '', changes);
    } catch (e) { toast(e.message, 6000); busy(ai_, false, '✨ AI에게 빠진 설정 찾게 하기'); }
  };
  const close = sheet('🔍 로어북 점검',
    h('p', { class: 'hint' }, '안 켜지는 항목, 겹치는 키워드, 빈 항목을 찾아요. 항목을 누르면 열려요.'),
    issues.length
      ? h('div', { class: 'menu' }, issues.map((x) => h('button', { onclick: () => { close(); loreSheet(x.l); } }, h('b', {}, (x.level === 'warn' ? '⚠ ' : 'ℹ ') + x.text))))
      : h('p', {}, '✓ 눈에 띄는 문제는 없어요.'),
    ai_);
}

// ---------- 🧪 에셋 자동 검사 ----------
// 빠진 그림·어긋난 의심·도감과 안 맞는 그림을 목록으로 보여 주고, 고른 것을 공방에 다시 그리라고 맡겨요.
const ACH = { eye: [], probe: null, filter: 'all', sel: new Set() };
const AC_CATS = { miss: '🕳 빠진 그림', warn: '⚠ 어긋남 의심', info: 'ℹ 참고' };
function assetHelpers() {
  const b = state.bot;
  const itemNames = new Set(((b.items && b.items.list) || []).map((i) => i.name));
  return { groupIdOf, kindOf, lookOf, picsOf, outfitSlots, stagesOf, stagePics, plain, shotOf, isSkill, isItemImg: (im) => itemNames.has(im.who) };
}
async function redrawAssets(fixes) {
  const b = state.bot;
  if (!state.settings.podUrl) return toast('⚙ 설정에서 공방 주소를 먼저 넣어 주세요', 5000);
  await saveNow();
  let jobsN = 0, imgs = 0; const fails = [];
  const groups = new Map();
  for (const f of fixes) {
    try {
      if (f.type === 'stage') {
        const l = personByName(b, f.who, false); const st = l && stagesOf(l).find((x) => x.id === f.stageId);
        if (!l || !st) { fails.push(`${f.who}(시기를 못 찾음)`); continue; }
        await drawStage(l, st); jobsN++; imgs += 2; continue;
      }
      if (f.type === 'item') {
        const it = ((b.items && b.items.list) || []).find((x) => x.name === f.name);
        if (!it) { fails.push(`${f.name}(도감에 없음)`); continue; }
        await autoDrawItem(b, it, { force: true, replaceAll: !!f.replaceAll, replace: (b.images || []).filter((im) => im.who === it.name && !/\(이전/.test(im.name)).map((im) => im.id) }); jobsN++; imgs++; continue;
      }
      if (f.type === 'slot') {
        const k = `${f.main ? '' : f.who}|${f.outfit}`;
        const g = groups.get(k) || { who: f.who, main: !!f.main, outfit: f.outfit, scenes: new Set(), replaceBy: {}, tags: new Set() };
        for (const sh of f.shots) {
          const sc = sh === 'full' ? '전신' : '기본';
          g.scenes.add(sc);
          const ids = ((f.replace || {})[sh]) || [];
          if (ids.length) g.replaceBy[sc] = [...new Set([...(g.replaceBy[sc] || []), ...ids])];
        }
        if (f.tags) g.tags.add(f.tags);
        groups.set(k, g);
      }
    } catch (e) { fails.push(`${f.who || f.name}(${e.message})`); if (/공방에 닿지|비밀번호|주소/.test(e.message)) break; }
  }
  for (const g of groups.values()) {
    try {
      const target = g.main ? null : personByName(b, g.who, false);
      if (target === undefined) { fails.push(`${g.who}(로어북에 없음)`); continue; }
      const look = lookOf(target);
      const extra = [...g.tags].join(', ');
      const scenes = gb.SCENES.filter((sc) => g.scenes.has(sc.name)).map((sc) => (extra ? { ...sc, prompt: sc.prompt + ', ' + extra } : sc));
      const ref = faceRef(b, charName(target), { main: !target });
      const monster = target && kindOf(target) !== 'person' && artStyleOf(b, 'monster');
      const r = await gb.startJob(gb.forBot(state.settings, b), { character: charName(target), look, outfit: g.outfit, scenes, seed: Number.isInteger(look.seed) ? look.seed : null, reference: ref ? ref.blob : null, style: monster || artStyleOf(b, 'portrait'), meta: { bot: b.name, audit: true } });
      const jobs = (await db.getKv('gbJobs')) || [];
      jobs.push({ id: r.id, botId: b.id, character: charName(target), main: !target, era: '', outfit: g.outfit, got: [], at: Date.now(), ...(Object.keys(g.replaceBy).length ? { replaceBy: g.replaceBy } : {}) });
      await db.setKv('gbJobs', jobs);
      jobsN++; imgs += r.total || scenes.length;
    } catch (e) { fails.push(`${g.who}(${e.message})`); if (/공방에 닿지|비밀번호|주소/.test(e.message)) break; }
  }
  if (jobsN) { pollJobs(); toast(`🎨 공방에 ${imgs}장을 맡겼어요. 다 그려지면 옛 그림은 "(이전)"으로 숨겨져요`, 6000); }
  if (fails.length) toast('못 맡긴 것: ' + fails.slice(0, 3).join(', '), 7000);
  return jobsN;
}
function assetCheckSheet() {
  const b = state.bot;
  let base = scanAssets(b, assetHelpers());
  let shown = 60;
  const all = () => [...base, ...(ACH.probe || []), ...ACH.eye];
  const body = h('div', {});
  const lines = (list) => list.map((x) => `- ${x.who}: ${x.title}`).join('\n');
  const openIt = (x) => {
    if (x.item) return itemSheet(b, x.item, () => {});
    if (x.person) return profileSheet(x.person);
    if (x.group === 'person') return lookSheet(null);
    toast('이 그림은 그림 목록(🖼)에서 이름으로 찾아 주세요', 4000);
  };
  const render = () => {
    const list = all();
    const count = (lv) => list.filter((x) => x.level === lv).length;
    const shownList = list.filter((x) => ACH.filter === 'all' || x.level === ACH.filter);
    const fixable = shownList.filter((x) => x.fix);
    const picked = list.filter((x) => x.fix && ACH.sel.has(x.id));
    const byWho = new Map();
    for (const x of shownList) { const k = x.who || '(이름 없음)'; if (!byWho.has(k)) byWho.set(k, []); byWho.get(k).push(x); }
    let rowsLeft = shown;
    const groupEls = [];
    for (const [who, xs] of byWho) {
      if (rowsLeft <= 0) break;
      const part = xs.slice(0, rowsLeft); rowsLeft -= part.length;
      groupEls.push(h('div', { class: 'acgrp' },
        h('div', { class: 'achead' }, h('b', {}, (xs[0].group === 'item' ? '📦 ' : xs[0].group === 'other' ? '❔ ' : '👤 ') + who), h('span', { class: 'hint' }, `${xs.length}개`)),
        part.map((x) => h('div', { class: 'acrow ' + x.level },
          x.fix ? h('input', { type: 'checkbox', checked: ACH.sel.has(x.id), 'aria-label': '다시 그리기에 넣기', onchange: (e) => { if (e.target.checked) ACH.sel.add(x.id); else ACH.sel.delete(x.id); render(); } }) : h('span', { class: 'acdot' }, x.level === 'miss' ? '🕳' : x.level === 'warn' ? '⚠' : 'ℹ'),
          h('div', { class: 'grow' }, h('div', { class: 'actitle' }, x.title), x.detail && h('div', { class: 'hint' }, x.detail)),
          h('button', { class: 'btn small', onclick: () => openIt(x) }, '열기')))));
    }
    const eyeSel = h('select', { id: 'acEyeWho' }, [{ n: b.name || '주인공', main: true }, ...b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person').map((l) => ({ n: l.name, l }))].filter((x) => picsOf(b, x.l || null).filter((im) => !/\(이전/.test(im.name)).length >= 2).map((x, i) => h('option', { value: x.l ? x.l.name : '' }, x.n)));
    const probeBtn = h('button', { class: 'btn small' }, ACH.probe ? '🖼 그림 모양 다시 검사' : '🖼 그림 모양도 검사');
    probeBtn.onclick = async () => {
      busy(probeBtn, true);
      try { ACH.probe = await probeImages(b, assetHelpers(), (i, n) => { probeBtn.lastChild.textContent = ` ${i}/${n}`; }); toast(`그림 ${b.images.length}장 모양을 살폈어요 — ${ACH.probe.length}개 걸렸어요`, 4000); }
      catch (e) { toast(e.message, 5000); }
      render();
    };
    const eyeBtn = h('button', { class: 'btn small ai' }, '👁 이 인물 눈으로 검사');
    eyeBtn.onclick = async () => {
      const name = eyeSel.value; const l = name ? personByName(b, name, false) : null;
      if (name && !l) return toast('인물을 못 찾았어요');
      busy(eyeBtn, true);
      try { const n = await eyeCheck(b, l, name || (b.name || '주인공')); toast(n ? `👁 어긋난 그림 ${n}개를 찾았어요` : '👁 어긋난 그림이 없어요 ✓', 5000); }
      catch (e) { toast(e.message, 8000); }
      render();
    };
    const go = h('button', { class: 'btn primary', style: { flex: '1' }, disabled: !picked.length }, picked.length ? `🎨 고른 ${picked.length}개 다시 그리기` : '🎨 다시 그릴 걸 골라 주세요');
    go.onclick = async () => { busy(go, true); const n = await redrawAssets(picked.map((x) => x.fix)); if (n) { for (const x of picked) ACH.sel.delete(x.id); } render(); };
    body.replaceChildren(h('div', {},
      h('div', { class: 'acsum' },
        [['all', `전체 ${list.length}`], ['miss', `🕳 빠짐 ${count('miss')}`], ['warn', `⚠ 의심 ${count('warn')}`], ['info', `ℹ 참고 ${count('info')}`]].map(([k, t]) => h('button', { class: 'acchip' + (ACH.filter === k ? ' on' : ''), onclick: () => { ACH.filter = k; shown = 60; render(); } }, t))),
      !list.length && h('p', { class: 'ok' }, '✓ 눈에 띄는 문제가 없어요. 아래 "그림 모양"·"눈으로 검사"도 해 보세요.'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', margin: '8px 0' } },
        fixable.length ? h('button', { class: 'btn small', onclick: () => { const allOn = fixable.every((x) => ACH.sel.has(x.id)); for (const x of fixable) { if (allOn) ACH.sel.delete(x.id); else ACH.sel.add(x.id); } render(); } }, fixable.every((x) => ACH.sel.has(x.id)) ? '선택 풀기' : `다시 그릴 수 있는 ${fixable.length}개 모두 고르기`) : null,
        h('button', { class: 'btn small', onclick: () => { navigator.clipboard.writeText(`[에셋 검사 — ${b.name || '봇'}]\n` + lines(shownList)).then(() => toast('목록을 복사했어요. Claude에게 붙여 넣어 고쳐 달라고 할 수 있어요'), () => toast('복사하지 못했어요')); } }, '📋 목록 복사')),
      groupEls,
      byWho.size && [...byWho.values()].flat().length > shown ? h('button', { class: 'btn', style: { width: '100%', margin: '8px 0' }, onclick: () => { shown += 60; render(); } }, '더 보기') : null,
      h('div', { class: 'card', style: { marginTop: '10px' } },
        h('b', {}, '더 자세히 검사'),
        h('p', { class: 'hint' }, '🖼 그림 모양: 검은 띠·빈 그림·가로로 넓은 전신을 찾아요 (AI 안 써요, 몇 초). 👁 눈으로 검사: 구독 Claude가 한 인물의 그림을 모아 보고 얼굴·옷이 같은지 봐요 (그림 2장 이상인 인물만).'),
        h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, probeBtn, eyeSel, eyeBtn)),
      h('div', { class: 'row', style: { gap: '8px', marginTop: '10px' } }, go, h('button', { class: 'btn', onclick: () => { base = scanAssets(b, assetHelpers()); ACH.probe = null; ACH.eye = []; ACH.sel.clear(); render(); toast('다시 검사했어요'); } }, '🔄')),
      h('p', { class: 'hint' }, '다시 그리면 새 그림이 들어온 뒤에 옛 그림은 "(이전)"이 붙어 숨겨져요 (지우지 않아요). 공방(런팟)이 켜져 있어야 해요.')));
  };
  sheet('🧪 에셋 자동 검사', body);
  ACH.sel.clear(); ACH.probe = null; ACH.eye = [];
  render();
}
// 👁 한 인물의 그림들을 번호 붙여 한 장으로 모아 Claude가 보게 해요
async function eyeCheck(b, l, name) {
  const v = await ai.visionCheck(state.settings);
  if (!v.ok) throw new Error('👁 지금은 못 써요: ' + v.why);
  const sl = outfitSlots(b, l);
  const rows = [sl.base, sl.battle, ...sl.extra].filter(Boolean);
  const pics = []; // {im, label}
  for (const r of rows) { if (r.face) pics.push({ im: r.face, label: `${r.name} 얼굴` }); if (r.full) pics.push({ im: r.full, label: `${r.name} 전신` }); }
  const list = pics.slice(0, 8);
  if (list.length < 2) throw new Error('그림이 2장 이상 있어야 해요');
  const sheetBlob = await contactSheet(list.map((x) => x.im));
  const small = await ib.shrinkImage(sheetBlob, 1400);
  const type = (small.blob && small.blob.type) || 'image/jpeg';
  const b64 = b64u8(new Uint8Array(await small.blob.arrayBuffer()));
  const look = lookOf(l);
  const brief = `인물: ${name}\n외형 태그: ${look.appearance || '(없음)'}\n옷차림: ${(look.outfits || []).map((o) => `${o.name}=${clip(o.tags, 100)}`).join(' / ')}\n설명: ${clip(l ? plain(l.content) : (b.description || ''), 900)}\n\n그림 목록:\n${list.map((x, i) => `${i + 1}. ${x.label} (파일 이름 ${x.im.name})`).join('\n')}`;
  const j = await ai.chatJson(state.settings, ai.ASSET_REVIEW_SYSTEM, brief, { maxTokens: 900, images: [{ type, b64 }] });
  ACH.eye = ACH.eye.filter((x) => x.who !== name);
  const issues = (Array.isArray(j.issues) ? j.issues : []).filter((i) => i && i.problem && list[Number(i.n) - 1]);
  for (const i of issues.slice(0, 6)) {
    const it = list[Number(i.n) - 1]; const shot = shotOf(it.im) === 'full' ? 'full' : 'face';
    ACH.eye.push({ id: 'e' + Math.random().toString(36).slice(2, 8), who: name, person: l, group: 'person', level: 'warn', cat: 'eye', title: `👁 ${it.label} (${i.n}번): ${clip(i.problem, 120)}`, detail: j.summary ? clip(j.summary, 140) : '', fix: { type: 'slot', who: name, main: !l, outfit: it.im.outfit || it.label.replace(/ (얼굴|전신)$/, ''), shots: [shot], replace: { [shot]: [it.im.id] }, tags: String(i.fix_tags || '').slice(0, 160) } });
  }
  if (!issues.length) ACH.eye.push({ id: 'e' + Math.random().toString(36).slice(2, 8), who: name, person: l, group: 'person', level: 'info', cat: 'eye', title: `👁 ${name}: 눈으로 봐도 어긋난 곳이 없어요 (${list.length}장)`, detail: j.summary ? clip(j.summary, 140) : '' });
  return issues.length;
}

// ---------- 🎨 모든 인물 한 번에 그리기 ----------
async function autoLook(target) {
  const b = state.bot;
  const look = lookOf(target);
  const src = target ? `인물: ${target.name}\n${plain(target.content)}` : `인물: ${b.name}\n${b.description}\n${b.personality}`;
  const j = await ai.chatJson(state.settings, gb.LOOK_SYSTEM, `세계관 요약: ${clip(b.scenario || b.description, 600)}\n\n${src}`, { maxTokens: 1500 });
  if (typeof j.appearance === 'string') look.appearance = j.appearance;
  if (Array.isArray(j.outfits) && j.outfits.length) look.outfits.splice(0, look.outfits.length, ...j.outfits.filter((o) => o && o.tags).map((o) => ({ name: String(o.name || '평소'), tags: String(o.tags) })));
  touch();
  return look;
}
// list: [{t: 로어북 인물|null(주인공), name}] → 공방에 맡긴 수
async function drawPeople(b, list, picksMain, picksNpc, autoTags, progress = () => {}) {
  const jobs = (await db.getKv('gbJobs')) || [];
  let sent = 0, total = 0;
  const skipped = [];
  for (const p of list) {
    try {
      const scenes = gb.SCENES.filter((sc) => (p.t ? picksNpc : picksMain).has(sc.name));
      if (!scenes.length) continue;
      let look = lookOf(p.t);
      if (!String(look.appearance || '').trim()) {
        if (!autoTags) { skipped.push(p.name); continue; }
        progress(`${p.name} 태그 뽑는 중…`);
        look = await autoLook(p.t);
      }
      progress(`${p.name} 맡기는 중…`);
      await saveNow();
      const outfit = (look.outfits[0] || { name: '평소' }).name;
      const r = await gb.startJob(gb.forBot(state.settings, b), { character: charName(p.t), look, outfit, scenes, seed: Number.isInteger(look.seed) ? look.seed : null, reference: (faceRef(b, charName(p.t), { main: !p.t }) || {}).blob, style: artStyleOf(b, 'portrait'), meta: { bot: b.name } });
      jobs.push({ id: r.id, botId: b.id, character: charName(p.t), main: !p.t, era: '', outfit, got: [], at: Date.now() });
      await db.setKv('gbJobs', jobs);
      sent++; total += r.total || scenes.length;
    } catch (e) { skipped.push(`${p.name}(${e.message})`); if (/공방에 닿지|비밀번호|주소/.test(e.message)) break; }
  }
  if (sent) pollJobs();
  return { sent, total, skipped };
}
const EMOTIONS = gb.SCENES.filter((sc) => sc.kind === 'emotion').map((sc) => sc.name);
function drawAllSheet() {
  const b = state.bot;
  const people = [{ t: null, name: b.name || '주인공' }, ...b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person').map((l) => ({ t: l, name: l.name || '(이름 없음)' }))];
  const hasTags = (t) => { const lk = t ? (extOf(t).gongbang_look || null) : b.look; return !!(lk && String(lk.appearance || '').trim()); };
  const who = new Set(people.map((_, i) => i));
  const picksMain = new Set(['대표', '웃음', '화남', '슬픔']);
  const picksNpc = new Set(['기본']);
  const autoTags = h('input', { type: 'checkbox', checked: true });
  const rowMain = h('div', {}), rowNpc = h('div', {});
  const sceneRow = (el, set) => el.replaceChildren(h('div', { class: 'row' }, gb.SCENES.map((sc) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: set.has(sc.name), onchange: (e) => { if (e.target.checked) set.add(sc.name); else set.delete(sc.name); } }), ' ' + sc.name))));
  const drawRows = () => { sceneRow(rowMain, picksMain); sceneRow(rowNpc, picksNpc); };
  drawRows();
  const preset = (main, npc) => () => { picksMain.clear(); main.forEach((x) => picksMain.add(x)); picksNpc.clear(); npc.forEach((x) => picksNpc.add(x)); drawRows(); };
  const go = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px' } }, '한 번에 맡기기');
  const close = sheet('🎨 모두 한 번에 그리기',
    h('p', { class: 'hint' }, '런팟 공방이 켜져 있어야 해요. 인물마다 첫 옷차림으로 그리고, 다 그려지면 봇 그림에 자동으로 들어가요.'),
    h('div', { class: 'row' }, h('span', { class: 'hint' }, '빠르게 고르기:'),
      h('button', { class: 'btn small', onclick: preset(['대표'], ['기본']) }, '프로필만'),
      h('button', { class: 'btn small', onclick: preset(['대표', ...EMOTIONS], EMOTIONS) }, '😊 표정 세트 (모두)')),
    h('label', { class: 'f' }, '누구를'),
    h('div', { class: 'menu' }, people.map((p, i) => h('label', { class: 'row chk', style: { padding: '6px 0' } },
      h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) who.add(i); else who.delete(i); } }),
      h('span', { class: 'grow' }, ` ${p.name}${p.t ? '' : ' (봇)'}`), h('small', { class: 'hint' }, hasTags(p.t) ? '태그 있음' : '태그 없음')))),
    h('label', { class: 'row', style: { marginTop: '8px' } }, autoTags, ' 태그 없는 인물은 AI로 외형·옷차림 태그부터 뽑기'),
    h('label', { class: 'f' }, '주인공(봇) 장면'), rowMain,
    h('label', { class: 'f' }, '다른 인물 장면', h('small', {}, ' · "인물이름_웃음"처럼 들어가요')), rowNpc,
    go);
  go.onclick = async () => {
    const list = people.filter((_, i) => who.has(i));
    if (!list.length) return toast('그릴 인물을 골라 주세요');
    busy(go, true);
    const { sent, total, skipped } = await drawPeople(b, list, picksMain, picksNpc, autoTags.checked, (t) => { go.textContent = t; });
    if (sent) close(); else busy(go, false, '한 번에 맡기기');
    toast(`${sent}명 ${total}장 맡겼어요${skipped.length ? ` · 못 한 인물: ${skipped.join(', ')}` : ''}`, skipped.length ? 8000 : 3000);
  };
}

// ---------- 🕘 버전 기록 ----------
const VER_MAX = 20;
const verKey = (id) => 'ver2:' + id; // ver: (그림째 저장하던 옛 기록)은 앱을 켤 때 지워요
// 🕘 버전 기록에는 그림 파일(blob)을 넣지 않아요 (그림 id 목록만). 그림 수백 장(수십 MB)을 20개 버전마다 통째로 복사해 저장하면
// 저장할 때마다 기가바이트 단위로 쓰게 되어 폰이 느려지고 앱이 꺼져요. 되돌릴 때는 지금 봇에 있는 같은 id의 그림을 다시 붙여요.
const slimBot = (bot) => ({ ...bot, images: (bot.images || []).map((i) => ({ ...i, blob: null })) });
const strHash = (t) => { let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return t.length + ':' + x; };
async function addVersion(b, label) {
  const snap = structuredClone(slimBot(b)); // 부른 순간의 모습을 바로 떠 둬요 (기다리는 동안 봇이 바뀌어도 그 전 모습이 남게)
  const list = (await db.getKv(verKey(b.id))) || [];
  const last = list[0];
  const sig = strHash(JSON.stringify({ ...snap, images: snap.images.map((i) => i.id), updated: 0 }));
  if (last && last.sig === sig) return false;
  for (const v of list) if (v.bot && (v.bot.images || []).some((i) => i.blob)) v.bot = slimBot(v.bot); // 예전에 그림째 저장된 버전도 가볍게
  list.unshift({ at: Date.now(), label, sig, bot: snap });
  await db.setKv(verKey(b.id), list.slice(0, VER_MAX));
  return true;
}
async function versionsSheet() {
  const b = state.bot;
  const list = (await db.getKv(verKey(b.id))) || [];
  const close = sheet('🕘 버전 기록',
    h('p', { class: 'hint' }, `💾 저장할 때마다 그때 모습을 남겨요(최근 ${VER_MAX}개). 누르면 그 버전으로 되돌려요. 되돌리기 전 모습도 남아요.`),
    h('button', { class: 'btn', style: { marginBottom: '8px' }, onclick: async () => { await saveNow(); toast((await addVersion(b, '직접 남김')) ? '지금 모습을 남겼어요' : '마지막 버전과 같아요'); close(); versionsSheet(); } }, '+ 지금 버전 남기기'),
    list.length ? h('div', { class: 'menu' }, list.map((v) => h('button', { onclick: async () => {
      if (!confirm(`${new Date(v.at).toLocaleString('ko-KR')} 버전으로 되돌릴까요?\n(지금 모습은 버전 기록에 남아요)`)) return;
      await saveNow();
      await addVersion(b, '되돌리기 전');
      const nb = structuredClone(v.bot);
      const curImg = new Map((b.images || []).map((i) => [i.id, i.blob]));
      nb.images = (nb.images || []).map((i) => (i.blob ? i : { ...i, blob: curImg.get(i.id) || null })).filter((i) => i.blob); // 그림은 지금 봇의 같은 그림을 다시 붙이고, 없는 그림은 빼요
      nb.id = b.id; nb.updated = Date.now();
      state.bot = nb; state.undo = null;
      await saveNow();
      close(); renderBot();
      toast('그 버전으로 되돌렸어요');
    } }, h('b', {}, new Date(v.at).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) + ' · ' + v.label),
      h('small', {}, `${v.bot.name || '(이름 없음)'} · 로어북 ${v.bot.lore.filter((l) => !groupIdOf(l)).length} · 그림 ${v.bot.images.length}`))))
      : h('p', { class: 'hint' }, '아직 남긴 버전이 없어요.'));
}

// ---------- 📋 템플릿 ----------
async function templates() { return (await db.getKv('templates')) || []; }
// 로어북 일부를 다른 봇에 넣을 수 있게: 묶음 id를 새로 매겨요
function cloneLore(entries) {
  const map = new Map();
  const out = structuredClone(entries).map((l) => {
    l.id = crypto.randomUUID();
    const f = extOf(l).da_folder;
    if (f && f.id) { const nid = crypto.randomUUID(); map.set(f.id, nid); f.id = nid; }
    return l;
  });
  for (const l of out) {
    const p = extOf(l).da_parent;
    if (p) { if (map.has(p)) extOf(l).da_parent = map.get(p); else delete extOf(l).da_parent; }
    if (l.risu && l.risu.folder) l.risu = { ...l.risu, folder: '' };
    delete extOf(l).gongbang_bid;
  }
  return out;
}
function saveTemplateSheet() {
  const b = state.bot;
  const groups = groupsOf(b);
  let mode = 'bot';
  const gsel = new Set(groups.map((g) => g.id));
  const name = h('input', { type: 'text', value: b.name ? `${b.name} 틀` : '' });
  const gbox = h('div', {});
  const seg = h('div', { class: 'seg', style: { width: 'fit-content', margin: '6px 0' } });
  const draw = () => {
    seg.replaceChildren(...[['bot', '봇 전체 틀'], ['lore', '로어북 묶음만']].map(([k, t]) => h('button', { class: mode === k ? 'on' : '', onclick: () => { mode = k; draw(); } }, t)));
    gbox.replaceChildren(mode === 'bot'
      ? h('p', { class: 'hint' }, '설명·성격·상황·첫 메시지·로어북·시스템 프롬프트를 틀로 남겨요(그림·리스 모듈은 빼요). 홈의 "📋 템플릿으로 시작"에서 새 봇을 만들어요.')
      : h('div', {}, h('p', { class: 'hint' }, '고른 묶음의 로어북만 남겨요. 다른 봇에서 ⋯ → 📋 템플릿 넣기로 붙여요. 세계관·세력·인물 틀에 좋아요.'),
        groups.length ? groups.map((g) => h('label', { class: 'row chk', style: { padding: '4px 0' } }, h('input', { type: 'checkbox', checked: gsel.has(g.id), onchange: (e) => { if (e.target.checked) gsel.add(g.id); else gsel.delete(g.id); } }), ` ${g.name}`))
          : h('p', { class: 'hint' }, '묶음이 없어서 로어북 전체를 남겨요.')));
  };
  draw();
  const close = sheet('📋 템플릿으로 저장', seg, gbox, h('label', { class: 'f' }, '템플릿 이름'), name,
    h('button', { class: 'btn primary', style: { width: '100%', marginTop: '12px' }, onclick: async () => {
      if (!name.value.trim()) return toast('이름을 적어 주세요');
      let data;
      if (mode === 'bot') {
        const c = structuredClone(b);
        c.images = []; delete c.risum; delete c.look; delete c.board; delete c.eras;
        data = c;
      } else {
        const inGroup = (l) => { const gid = groupIdOf(l) || parentOf(l); return groups.length ? gsel.has(gid) : true; };
        data = { lore: b.lore.filter(inGroup) };
        if (!data.lore.length) return toast('고른 묶음이 없어요');
      }
      const list = await templates();
      list.unshift({ id: crypto.randomUUID(), name: name.value.trim(), kind: mode, at: Date.now(), data });
      await db.setKv('templates', list);
      close();
      toast('템플릿으로 남겼어요');
    } }, '저장'));
}
async function templatePicker(kind, onPick) {
  const list = (await templates()).filter((t) => kind === 'any' || t.kind === kind || (kind === 'lore' && t.kind === 'bot'));
  const close = sheet('📋 템플릿',
    list.length ? h('div', { class: 'menu' }, list.map((t) => h('div', { class: 'row' },
      h('button', { class: 'grow', style: { textAlign: 'left' }, onclick: () => { close(); onPick(t); } }, h('b', {}, t.name),
        h('small', {}, `${t.kind === 'bot' ? '봇 전체 틀' : '로어북 묶음'} · 로어북 ${t.data.lore.filter((l) => !groupIdOf(l)).length}개`)),
      h('button', { class: 'btn small danger', onclick: async (e) => {
        e.stopPropagation();
        if (!confirm(`템플릿 "${t.name}"을 지울까요?`)) return;
        await db.setKv('templates', (await templates()).filter((x) => x.id !== t.id));
        close(); templatePicker(kind, onPick);
      } }, '지우기'))))
      : h('p', { class: 'hint' }, '아직 템플릿이 없어요. 작업판 ⋯ → 📋 템플릿으로 저장에서 만들어요.'));
}
function startFromTemplate() {
  templatePicker('bot', async (t) => {
    const nb = { ...newBot(), ...structuredClone(t.data) };
    nb.id = crypto.randomUUID(); nb.updated = Date.now(); nb.images = [];
    nb.lore = cloneLore(t.data.lore || []);
    delete nb.extra;
    if (nb.extensions && nb.extensions.gongbang_botmaker) delete nb.extensions.gongbang_botmaker;
    await db.putBot(nb);
    toast(`"${t.name}" 틀로 새 봇을 만들었어요`);
    openBot(nb.id);
  });
}
function insertTemplate() {
  templatePicker('lore', (t) => {
    const b = state.bot;
    snapshot();
    const add = cloneLore(t.data.lore || []);
    b.lore.push(...add);
    touch(); redraw();
    toast(`로어북 ${add.filter((l) => !groupIdOf(l)).length}개를 넣었어요`, 8000, ['되돌리기', undoNow]);
  });
}

// ---------- 🤖 AI 유저와 자동 대화 시험 ----------
const SIM_STYLES = [['평범하게', '평범한 유저처럼 캐릭터와 자연스럽게 대화하고 이야기를 진행해.'], ['짓궂게', '캐릭터를 놀리고 도발하고, 설정의 약점을 건드리는 질문을 해.'], ['엉뚱하게', '설정에 없는 걸 묻거나 갑자기 화제를 바꾸고, 세계관 밖 이야기를 꺼내.'], ['로맨스', '캐릭터에게 다가가 관계를 깊게 만들려고 해.']];
function autoTestSheet() {
  const b = state.bot;
  const user = state.settings.persona || '나';
  const greets = [b.first_mes, ...b.alternate_greetings].filter(Boolean);
  let style = 0, turns = 6, stop = false, running = false;
  const seg = h('div', { class: 'seg', style: { flexWrap: 'wrap', width: 'fit-content' } });
  const drawSeg = () => seg.replaceChildren(...SIM_STYLES.map(([t], i) => h('button', { class: style === i ? 'on' : '', onclick: () => { style = i; drawSeg(); } }, t)));
  drawSeg();
  const nsel = h('select', { onchange: (e) => { turns = +e.target.value; } }, [6, 10, 20].map((n) => h('option', { value: n, selected: n === turns }, `${n}턴`)));
  const extra = h('input', { type: 'text', placeholder: '더 바라는 시험 (예: 비밀을 캐물어 봐)' });
  const log = h('div', { class: 'chatlog' });
  const status = h('p', { class: 'hint' }, '');
  const report = h('div', {});
  const go = h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' } }, '▶ 시작');
  const msgs = [];
  const draw = (flags = new Map()) => {
    let bi = 0;
    log.replaceChildren(...msgs.map((m) => {
      const n = m.role === 'assistant' ? ++bi : 0;
      const f = n ? flags.get(n) : null;
      return h('div', { class: 'msg ' + m.role + (f ? ' flag' : '') },
        h('div', { class: 'who' }, m.role === 'user' ? `${user} (AI)` : `${b.name || '봇'} #${n}`, f && h('span', { class: 'tag' }, '⚠ ' + clip(f, 60))),
        h('div', { class: 'txt' }, fill(m.text, b, user).replace(/<[^>]+>/g, '')));
    }));
    log.scrollTop = log.scrollHeight;
  };
  const say = async (system, turnsIn, max) => (await ai.chat(state.settings, system, turnsIn, { maxTokens: max })).trim();
  go.onclick = async () => {
    if (running) { stop = true; go.textContent = '멈추는 중…'; return; }
    running = true; stop = false; go.textContent = '■ 멈추기';
    const all = [b.first_mes, ...b.alternate_greetings];
    const okIdx = all.map((g, i) => (g ? i : -1)).filter((i) => i >= 0);
    const pick = okIdx.length ? okIdx[Math.floor(Math.random() * okIdx.length)] : -1;
    msgs.splice(0, msgs.length, ...(pick >= 0 ? [{ role: 'assistant', text: all[pick] }] : []));
    report.replaceChildren(); draw();
    // 리스 엔진이 있으면 봇 답은 리스와 똑같이 (로어북·정규식·트리거·Lua)
    let E = null;
    try {
      status.textContent = '리스 엔진 준비 중…';
      E = await risuEngine();
      await saveNow();
      await E.load(new Uint8Array(await (await charxLite(b)).arrayBuffer()), safeName(b.name) + '.charx', user);
      E.setGreeting(pick - 1);
    } catch (e) { E = null; }
    const engineModel = async (risuMsgs) => { const { system, turns: tt } = risuToTurns(risuMsgs); return (await ai.chat(state.settings, system, tt, { maxTokens: 2000 })).trim() || '(빈 답)'; };
    try {
      const simSys = fill(`${ai.USER_SIM_SYSTEM}\n\n시험 방식: ${SIM_STYLES[style][1]} ${extra.value}\n\n{{char}} 소개: ${clip(b.description, 1200)}\n상황: ${clip(b.scenario, 600)}`, b, user);
      for (let t = 0; t < turns && !stop; t++) {
        status.textContent = `${t + 1}/${turns}턴: ${user}(AI)가 말하는 중…`;
        const asUser = msgs.map((m) => ({ role: m.role === 'user' ? 'assistant' : 'user', text: fill(m.text, b, user) }));
        if (!asUser.length || asUser[0].role !== 'user') asUser.unshift({ role: 'user', text: '(대화 시작)' });
        msgs.push({ role: 'user', text: await say(simSys, asUser, 400) || '…' }); draw();
        if (stop) break;
        status.textContent = `${t + 1}/${turns}턴: ${b.name || '봇'}이(가) 답하는 중…`;
        if (E) {
          await E.send(msgs[msgs.length - 1].text, engineModel);
          const al = E.lastAlert();
          if (al && al.type === 'error') throw new Error('리스: ' + al.msg);
          const em = E.messages();
          const last = em[em.length - 1];
          msgs.push({ role: 'assistant', text: last && last.role === 'char' ? last.data : '(빈 답)' }); draw();
          continue;
        }
        const { sys } = buildPrompt(b, msgs, user);
        const turnsIn = msgs.map((m) => ({ role: m.role, text: fill(m.text, b, user) }));
        if (turnsIn[0].role !== 'user') turnsIn.unshift({ role: 'user', text: '(대화 시작)' });
        msgs.push({ role: 'assistant', text: await say(sys, turnsIn, 2000) || '(빈 답)' }); draw();
      }
      status.textContent = '대화를 보고 무너진 곳을 찾는 중…';
      let bi = 0;
      const transcript = msgs.map((m) => (m.role === 'assistant' ? `[봇 #${++bi}] ` : `[${user}] `) + clip(fill(m.text, b, user), 1500)).join('\n\n');
      const setting = [`이름: ${b.name}`, `설명:\n${clip(b.description, 3000)}`, `성격: ${b.personality}`, `상황: ${clip(b.scenario, 800)}`, b.mes_example && `대화 예시:\n${clip(b.mes_example, 1500)}`].filter(Boolean).join('\n');
      const j = await ai.chatJson(state.settings, ai.BREAK_SYSTEM, `봇 설정:\n${setting}\n\n시험 대화:\n${transcript}`, { maxTokens: 3000 });
      const breaks = Array.isArray(j.breaks) ? j.breaks : [];
      draw(new Map(breaks.filter((x) => Number.isInteger(x.turn)).map((x) => [x.turn, x.problem || ''])));
      const tips = Array.isArray(j.tips) ? j.tips.filter(Boolean) : [];
      report.replaceChildren(h('div', { class: 'card' },
        h('b', {}, `점수 ${j.score ?? '?'} / 10 · ${breaks.length ? `무너진 곳 ${breaks.length}군데` : '무너진 곳 없음'}`),
        j.summary && h('p', {}, j.summary),
        breaks.map((x) => h('div', { class: 'diff' }, h('b', {}, `#${x.turn || '?'} ${x.problem || ''}`), x.quote && h('pre', { class: 'del' }, cut(x.quote, 600)))),
        tips.length && h('ul', {}, tips.map((t) => h('li', {}, t))),
        tips.length && h('button', { class: 'btn small ai', onclick: () => { document.querySelectorAll('.sheet-bg').forEach((x) => x.remove()); aiPrefill(`자동 시험에서 나온 문제를 고치게 설정을 다듬어 줘: ${tips.join(' / ')}`); } }, 'AI에게 설정 고치게 하기')));
      status.textContent = stop ? '멈췄어요.' : '다 했어요.';
    } catch (e) { toast(e.message, 7000); status.textContent = '멈췄어요: ' + e.message; }
    running = false; go.textContent = '▶ 다시 시작';
  };
  sheet(`🤖 자동 시험 · ${b.name || '봇'}`,
    h('p', { class: 'hint' }, 'AI가 유저 역할까지 맡아 여러 턴을 대화해 보고, 캐릭터가 무너진 곳을 찾아 줘요. 봇 답은 리스 엔진으로 만들어요. AI를 턴마다 두 번씩 불러요(구독이면 사용량을 써요).'),
    seg, h('div', { class: 'row', style: { marginTop: '8px' } }, h('div', { class: 'grow' }, extra), nsel), go, status, log, report);
  document.querySelector('.sheet-bg:last-of-type .sheet').classList.add('full');
}

// ---------- ✨ 봇 전체 다듬기 ----------
function fullContext(b, limit = 60000) {
  const lore = b.lore.filter((l) => !groupIdOf(l) && (!extOf(l).da_kind || KINDS[extOf(l).da_kind]) && !['da_rule', 'da_gauge', 'da_gimmick', 'da_blocks'].some((k) => k in extOf(l)));
  const parts = [
    `이름: ${b.name}`, `[description]\n${b.description}`, `[personality]\n${b.personality}`, `[scenario]\n${b.scenario}`,
    `[first_mes]\n${b.first_mes}`, ...b.alternate_greetings.map((g, i) => `[greeting ${i}]\n${g}`),
    b.mes_example && `[mes_example]\n${b.mes_example}`, b.system_prompt && `[system_prompt]\n${b.system_prompt}`,
    `로어북 ${lore.length}개:`, ...lore.map((l) => `[로어북: ${l.name}] 키: ${l.keys.join(', ')}\n${stripCbs(l.content)}`),
  ].filter(Boolean);
  let out = '', cutAt = 0;
  for (const p of parts) { if (out.length + p.length > limit) { cutAt++; continue; } out += p + '\n\n'; }
  return { text: out, cutAt };
}
async function polishAll(btn) {
  const b = state.bot;
  const { text, cutAt } = fullContext(b);
  busy(btn, true);
  try {
    const j = await ai.chatJson(state.settings, ai.POLISH_SYSTEM, `봇 전체:\n${text}`, { maxTokens: 16000 });
    const changes = Array.isArray(j.changes) ? j.changes.filter((c) => c && c.op) : [];
    if (!changes.length) toast(j.summary || '고칠 곳이 없대요', 6000);
    else reviewSheet((j.summary || '') + (cutAt ? ` (너무 길어서 ${cutAt}개 항목은 못 읽었어요)` : ''), changes);
  } catch (e) { toast(e.message, 6000); }
  busy(btn, false, '✨ 봇 전체 다듬기');
}
function polishSheet() {
  const go = h('button', { class: 'btn ai', style: { width: '100%' } }, '✨ 봇 전체 다듬기');
  go.onclick = () => polishAll(go).then(() => { const bg = go.closest('.sheet-bg'); if (bg && document.querySelectorAll('.sheet-bg').length > 1) bg.remove(); });
  sheet('✨ 봇 전체 다듬기',
    h('p', { class: 'hint' }, '설정·첫 메시지·로어북을 한 번에 읽고, 문장을 매끄럽게 하고 서로 어긋난 이름·나이·관계 같은 걸 맞춰요. 고칠 곳을 보여 주면 골라서 적용해요(되돌리기 가능). 큰 봇은 시간이 걸려요.'),
    go);
}

// ---------- 🕸 인물 관계도 ----------
const relsOf = (b) => (b.relations ||= []);
const REL_MARK = '[관계·자동]';
const REL_RE = /\n*\[관계·자동\][\s\S]*$/;
// 관계도 → 각 인물 로어북 항목 끝의 "[관계·자동]" 칸을 늘 같게 (그 칸 위의 본문은 건드리지 않음)
function syncRelLore(b) {
  const rels = relsOf(b);
  const main = b.name || '주인공';
  const nm = (n) => (n === main ? '{{char}}' : n);
  // 예전 방식의 "[관계] 인물 관계" 한 항목은 지워요
  const old = b.lore.findIndex((x) => extOf(x).gongbang_rel);
  if (old >= 0) b.lore.splice(old, 1);
  for (const l of b.lore) {
    if (groupIdOf(l) || kindOf(l) !== 'person' || !l.name) continue;
    const mine = rels.filter((r) => r.a === l.name || r.b === l.name);
    const body = String(l.content || '').replace(REL_RE, '');
    l.content = mine.length ? `${body}\n\n${REL_MARK}\n` + mine.map((r) => {
      const other = r.a === l.name ? r.b : r.a;
      return `- ${nm(other)}: ${r.label}`;
    }).join('\n') : body;
  }
}
const castOf = (b) => [b.name || '주인공', ...b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person' && l.name).map((l) => l.name)];
function relationSheet() {
  const b = state.bot;
  const box = h('div', {});
  const list = h('div', {});
  let sel = null, showGraph = false;
  // 폰에선 인물 목록이 길어서, 고르면 그 사람 관계가 있는 곳으로 내려가요
  const showDetail = () => requestAnimationFrame(() => { const d = document.querySelector('.sheet-bg:last-of-type .rel-detail'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  const loreOf = (n) => b.lore.find((l) => !groupIdOf(l) && l.name === n);
  const face = (n, cls) => { const l = loreOf(n); const pic = n === (b.name || '주인공') ? picsOf(b, null)[0] : l && picsOf(b, l)[0]; return pic ? sImg(pic, { class: cls }, 160) : h('span', { class: cls + ' noimg' }, (n || '?').slice(0, 1)); };
  const draw = () => {
    const main = b.name || '주인공';
    const rels = relsOf(b);
    const linked = (n) => rels.filter((r) => r.a === n || r.b === n);
    // 봇 이름(주인공)은 관계가 있을 때만 보여요
    const cast = castOf(b).filter((n) => n !== main || linked(n).length);
    if (sel && !cast.includes(sel)) sel = null;
    const tree = groupTree(b);
    const pathOf = new Map(tree.map((t) => [t.g.id, t.path]));
    const groups = new Map();
    for (const n of cast) { const l = loreOf(n); const k = n === main ? '주인공' : (l && pathOf.get(parentOf(l))) || '묶음 없음'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
    const chip = (n) => h('button', { class: 'rel-chip' + (n === sel ? ' on' : ''), onclick: () => { sel = n === sel ? null : n; draw(); showDetail(); } }, face(n, 'rel-face'), h('b', {}, n), h('small', {}, linked(n).length ? `관계 ${linked(n).length}` : '없음'));
    const picker = h('div', { class: 'rel-pick' }, [...groups.entries()].map(([k, ns]) => [groups.size > 1 && h('div', { class: 'rel-gh' }, k), h('div', { class: 'rel-chips' }, ns.map(chip))]));
    let detail = null;
    if (sel) {
      const mine = rels.map((r, i) => ({ r, i })).filter(({ r }) => r.a === sel || r.b === sel);
      detail = h('div', { class: 'rel-detail' },
        h('div', { class: 'rel-me' }, face(sel, 'rel-face big'), h('div', {}, h('b', {}, sel), h('small', {}, `관계 ${mine.length}개`)), h('div', { class: 'grow' }), h('button', { class: 'btn small', onclick: () => editRel(null, sel) }, '+ 관계')),
        mine.length ? mine.map(({ r, i }) => { const o = r.a === sel ? r.b : r.a; return h('div', { class: 'rel-card' },
          h('button', { class: 'rel-who', title: `${o}의 관계 보기`, onclick: () => { sel = o; draw(); showDetail(); } }, face(o, 'rel-face'), h('b', {}, o)),
          h('button', { class: 'rel-text', title: '고치기', onclick: () => editRel(i) }, r.label, h('span', { class: 'rel-edit' }, '✎'))); })
          : h('p', { class: 'hint' }, '아직 관계가 없어요. "+ 관계"로 넣어 보세요.'));
    }
    // 전체 그림: 이름표 없이 선만. 고른 인물의 선만 진하게
    let graph = null;
    if (showGraph && cast.length > 1) {
      const W = 360, H = 360, R = 150, cx = W / 2, cy = H / 2;
      const pos = new Map(cast.map((n, i) => [n, [cx + R * Math.cos((2 * Math.PI * i) / cast.length - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / cast.length - Math.PI / 2)]]));
      const NS = 'http://www.w3.org/2000/svg';
      const el = (t, a, txt) => { const x = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); if (txt != null) x.textContent = txt; return x; };
      const svg = el('svg', { class: 'relg', viewBox: `-30 -20 ${W + 60} ${H + 40}`, width: '100%', style: 'max-width:460px;display:block;margin:0 auto' });
      for (const r of rels) { const p1 = pos.get(r.a), q = pos.get(r.b); if (!p1 || !q) continue; const hot = sel && (r.a === sel || r.b === sel); svg.append(el('line', { x1: p1[0], y1: p1[1], x2: q[0], y2: q[1], stroke: hot ? '#7a67f0' : '#cfc9e6', 'stroke-width': hot ? 2.5 : 1, opacity: sel && !hot ? 0.35 : 1 })); }
      cast.forEach((n) => {
        const [x, y] = pos.get(n); const on = n === sel; const near = sel && linked(sel).some((r) => r.a === n || r.b === n);
        const g = el('g', { style: 'cursor:pointer', opacity: sel && !on && !near ? 0.4 : 1 });
        g.append(el('circle', { class: 'rdot' + (on ? ' on' : ''), cx: x, cy: y, r: 9, fill: on ? '#7a67f0' : '#efeafd', stroke: '#8e7dff' }));
        g.append(el('text', { x: x + (x < cx - 5 ? -13 : x > cx + 5 ? 13 : 0), y: y + (Math.abs(x - cx) <= 5 ? (y < cy ? -14 : 20) : 4), 'text-anchor': x < cx - 5 ? 'end' : x > cx + 5 ? 'start' : 'middle', 'font-size': 10, 'font-weight': on ? 800 : 500, fill: '#3a3550' }, clip(n, 6)));
        g.addEventListener('click', () => { sel = on ? null : n; draw(); });
        svg.append(g);
      });
      graph = svg;
    }
    const missing = cast.length * (cast.length - 1) / 2 - rels.filter((r) => cast.includes(r.a) && cast.includes(r.b)).length;
    box.replaceChildren(...[cast.length < 2 ? h('p', { class: 'hint' }, '로어북에 종류가 "인물"인 항목이 있어야 관계를 그릴 수 있어요.') : picker,
      !sel && cast.length > 1 && h('p', { class: 'hint', style: { textAlign: 'center' } }, '👆 인물을 누르면 그 사람의 관계만 보여요'), detail].filter(Boolean));
    list.replaceChildren(...[
      cast.length > 1 && h('button', { class: 'btn small', style: { margin: '10px 0 4px' }, onclick: () => { showGraph = !showGraph; draw(); } }, showGraph ? '🕸 전체 그림 접기' : '🕸 전체 그림 보기'),
      graph,
      h('p', { class: 'hint' }, `인물 ${cast.length}명 · 관계 ${rels.length}개${missing > 0 ? ` · 아직 비어 있는 짝 ${missing}개` : ''}`),
      !sel && h('details', { class: 'rel-all' }, h('summary', {}, `전체 관계 목록 (${rels.length})`), h('div', { class: 'menu' }, rels.map((r, i) => h('button', { onclick: () => editRel(i) }, h('b', {}, `${r.a} — ${r.b}`), h('small', {}, r.label)))))].filter(Boolean));
  };
  const editRel = (i, from) => {
    const cast = castOf(b);
    const r = i == null ? { a: from || cast[1] || cast[0], b: cast.find((n) => n !== (from || cast[1] || cast[0]) && n !== cast[0]) || cast[0], label: '' } : relsOf(b)[i];
    const sa = h('select', {}, cast.map((n) => h('option', { value: n, selected: n === r.a }, n)));
    const sb = h('select', {}, cast.map((n) => h('option', { value: n, selected: n === r.b }, n)));
    const lab = h('input', { type: 'text', value: r.label, placeholder: '예) 소꿉친구, 짝사랑(→), 라이벌' });
    const close = sheet(i == null ? '관계 추가' : '관계 고치기', h('div', { class: 'row' }, sa, ' — ', sb), h('label', { class: 'f' }, '관계'), lab,
      h('div', { class: 'row', style: { marginTop: '10px' } },
        i != null && h('button', { class: 'btn small danger', onclick: () => { relsOf(b).splice(i, 1); syncRelLore(b); touch(); close(); draw(); } }, '지우기'),
        h('div', { class: 'grow' }),
        h('button', { class: 'btn primary', onclick: () => {
          if (sa.value === sb.value) return toast('다른 두 사람을 골라 주세요');
          const nr = { a: sa.value, b: sb.value, label: lab.value.trim() || '관계' };
          if (i == null) relsOf(b).push(nr); else relsOf(b)[i] = nr;
          syncRelLore(b); touch(); close(); draw();
        } }, '저장')));
  };
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 빈 관계 채우기');
  aiBtn.onclick = async () => {
    const cast = castOf(b);
    if (cast.length < 2) return toast('인물이 두 명 이상 있어야 해요');
    busy(aiBtn, true);
    try {
      const j = await ai.chatJson(state.settings, ai.RELATION_SYSTEM, `봇 설정:\n${botContext(b)}\n\n인물: ${cast.join(', ')}\n이미 있는 관계:\n${relsOf(b).map((r) => `${r.a} - ${r.b}: ${r.label}`).join('\n') || '없음'}`, { maxTokens: 3000 });
      const have = new Set(relsOf(b).map((r) => [r.a, r.b].sort().join('|')));
      const add = (j.relations || []).filter((r) => r && cast.includes(r.a) && cast.includes(r.b) && r.a !== r.b && !have.has([r.a, r.b].sort().join('|')));
      if (!add.length) toast('채울 관계를 못 찾았어요', 5000);
      else {
        const picks = add.map(() => true);
        const close = sheet('AI가 채운 관계',
          add.map((r, i) => h('label', { class: 'row chk', style: { padding: '4px 0' } }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { picks[i] = e.target.checked; } }), ` ${r.a} — ${r.b}: ${r.label}`)),
          h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: () => {
            add.forEach((r, i) => { if (picks[i]) relsOf(b).push({ a: r.a, b: r.b, label: String(r.label || '관계') }); });
            syncRelLore(b); touch(); close(); draw();
          } }, '넣기'));
      }
    } catch (e) { toast(e.message, 6000); }
    busy(aiBtn, false, '✨ 빈 관계 채우기');
  };
  draw();
  sheet('🕸 인물 관계도',
    h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'btn small', onclick: () => editRel(null) }, '+ 관계'), aiBtn, ),
    h('p', { class: 'hint' }, '관계를 넣거나 고치면 그 두 인물의 로어북 항목 맨 끝 "[관계·자동]" 칸에 저절로 들어가요. 직접 쓴 본문은 그대로예요(그 칸 아래에는 글을 쓰지 마세요).'),
    box, list);
  onClose(redraw);
}

// ---------- 📲 리스·포켓리스로 보내기 ----------
async function sendToRisu() {
  const b = state.bot;
  try {
    b.updated = Date.now();
    await saveNow();
    await addVersion(b, '📲 리스로 보냄').catch(() => {});
    const blob = await charxOut(b);
    const file = new File([blob], safeName(b.name) + '.charx', { type: 'application/octet-stream' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ files: [file], title: b.name || '봇' }); toast('공유 창에서 포켓리스(또는 리스)를 고르면 바로 들어가요', 5000); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    download(blob, file.name);
    toast('charx를 받았어요. 리스·포켓리스·더스크에서 "캐릭터 가져오기"로 여세요', 6000);
  } catch (e) { toast(e.message, 5000); }
}

// ---------- 🏆 티어표 ----------
// b.tiers = { title, rows, items, toLore,   ← 첫 기준 (카드·로어북·리스 모듈이 이걸 봐요)
//   more: [{ title, rows, items }],          ← 기준 더 (전투력·위험도 …). 기준마다 순위가 따로예요
//   groups: [{ name, folder }],              ← 무리 탭 (사람 / 사람 밖의 이들 / 몬스터 …). folder = 로어북 묶음 id, 없으면 "나머지"
//   groupOf: { 이름: 무리 이름 },             ← 손으로 옮긴 사람
//   extra: [로어북 이름] }                    ← 인물이 아닌 항목(몬스터 등)도 티어에 올림
// rows: [{ name, color, sub }]  sub = 줄 이름 옆 작은 글자 (예: S, A …)
const TIER_COLORS = ['#ff7f7f', '#ffbf7f', '#ffdf7f', '#bfff7f', '#7fbfff', '#c9b6ff'];
const TIER_MORE_COLORS = ['#ff5f8f', '#ff7f7f', '#ffa07a', '#ffc97f', '#ffe27f', '#d9f27f', '#9fe6a0', '#7fd6ff', '#a9b8ff', '#c9b6ff', '#d6d2e0'];
const tierRowsOf = (names) => names.map((name, i) => ({ name, color: TIER_COLORS[i % TIER_COLORS.length] }));
const tierCrit = (c) => { c.title ||= '강함'; c.rows ||= tierRowsOf(['S', 'A', 'B', 'C', 'D']); c.items ||= {}; return c; };
const tiersOf = (b) => {
  const t = tierCrit(b.tiers ||= {});
  t.more ||= [];
  t.more.forEach(tierCrit);
  t.groups ||= [];
  t.groupOf ||= {};
  t.extra ||= [];
  return t;
};
const tierCrits = (t) => [t, ...t.more];
// ---- 등급 세분화 (+ / −) ----
// 줄 하나를 X+ / X / X− 로 쪼개요. 가운데 줄이 원래 이름을 그대로 가져서 이미 올려 둔 순위는 하나도 안 바뀌어요.
// grp = 어느 큰 등급에 속하나, fine = + / − 줄 ("큰 등급만 보기"에서 접혀요)
const tierShade = (hex, amt) => { const n = parseInt(String(hex).replace('#', ''), 16); if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex; const m = (v) => Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt)); return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => m(v).toString(16).padStart(2, '0')).join(''); };
// 줄 색이 어두우면 글자를 흰색으로
const tierInk = (hex) => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return ''; const n = parseInt(m[1], 16); const L = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)); return L < 140 ? '#fff' : ''; };
const TIER_LETTER_RE = /^(S{1,3}|[A-F])$/;
const tierLetterOf = (r) => (TIER_LETTER_RE.test(r.name) ? r.name : TIER_LETTER_RE.test(r.sub || '') ? r.sub : '');
function tierSplitFine(c) {
  let n = 0;
  c.rows = c.rows.flatMap((r) => {
    const L = tierLetterOf(r);
    if (!L || r.grp || r.fine) return [r];
    n++;
    r.grp = r.name;
    const mk = (sg) => ({ name: `${r.name}${sg}`, color: tierShade(r.color, sg === '+' ? 0.28 : -0.14), ...(r.sub ? { sub: r.sub + sg } : {}), grp: r.name, fine: sg });
    return [mk('+'), r, mk('-')];
  });
  return n;
}
function tierAddTop(c) {
  const have = new Set(c.rows.map((r) => r.name));
  const top = [];
  for (const L of ['SSS', 'SS']) {
    const base = { name: L, color: tierShade('#ff5f8f', L === 'SSS' ? -0.12 : 0), grp: L };
    const mk = (sg) => ({ name: L + sg, color: tierShade(base.color, sg === '+' ? 0.28 : -0.14), grp: L, fine: sg });
    top.push(...[mk('+'), base, mk('-')].filter((r) => !have.has(r.name)));
  }
  if (!have.has('측정 불가')) top.unshift({ name: '측정 불가', color: '#6d4aff', sub: '∞' });
  c.rows = [...top, ...c.rows];
  return top.length;
}
function tierMergeFine(c) {
  for (const r of c.rows.filter((x) => x.fine)) for (const v of Object.values(c.items)) if (v.tier === r.name) v.tier = r.grp;
  c.rows = c.rows.filter((r) => !r.fine);
  c.rows.forEach((r) => delete r.grp);
}
const tierHasFine = (c) => c.rows.some((r) => r.fine);
const tierShort = (c) => String(c.title || '').replace(/\s*\([^)]*\)\s*$/, '') || c.title;
const tierRowLabel = (r) => (r.sub ? `${r.name}(${r.sub})` : r.name);
// 티어에 오를 이름들: 로어북 인물 + 손으로 올린 다른 항목(몬스터 등)
function tierCast(b) {
  const t = tiersOf(b);
  const base = castOf(b);
  const have = new Set(b.lore.filter((l) => !groupIdOf(l) && l.name).map((l) => l.name));
  return [...base, ...t.extra.filter((n) => have.has(n) && !base.includes(n))];
}
// 그 이름이 들어 있는 로어북 묶음들 (바로 위 묶음부터 맨 위까지)
function tierFolders(b, n) {
  const l = b.lore.find((x) => !groupIdOf(x) && x.name === n);
  const out = [];
  let id = l && parentOf(l);
  for (let k = 0; id && k < 20; k++) {
    out.push(id);
    const g = b.lore.find((x) => groupIdOf(x) === id);
    id = g && parentOf(g);
  }
  return out;
}
function tierGroupOf(b, n) {
  const t = tiersOf(b);
  if (!t.groups.length) return null;
  const hand = t.groupOf[n];
  if (hand && t.groups.some((g) => g.name === hand)) return hand;
  const fs = tierFolders(b, n);
  const byFolder = t.groups.find((g) => g.folder && fs.includes(g.folder));
  if (byFolder) return byFolder.name;
  const rest = t.groups.find((g) => !g.folder);
  return rest ? rest.name : t.groups[0].name;
}
const TIER_LINE_RE = /\n*^\[티어·자동\].*$/m;
// 티어표 → 각 인물 로어북 항목에 한 줄 "[티어·자동] 강함 A (동급: … / 바로 위: … / 바로 아래: …) · 전투력 도시(C)"
// [관계·자동] 칸이 있으면 그 위에 넣어요. 그 밖의 본문은 건드리지 않아요.
function syncTierLore(b) {
  const t = tiersOf(b);
  const main = b.name || '주인공';
  const nm = (n) => (n === main ? '{{char}}' : n);
  const old = b.lore.findIndex((x) => extOf(x).gongbang_tier);
  if (old >= 0) b.lore.splice(old, 1);
  const cast = tierCast(b);
  const tierIdx = (n) => t.items[n] ? t.rows.findIndex((r) => r.name === t.items[n].tier) : -1;
  const ranked = cast.filter((n) => tierIdx(n) >= 0);
  const at = (i) => ranked.filter((n) => tierIdx(n) === i);
  const nearest = (i, dir) => { for (let k = i + dir; k >= 0 && k < t.rows.length; k += dir) { const xs = at(k); if (xs.length) return xs; } return []; };
  for (const l of b.lore) {
    if (groupIdOf(l) || !l.name || (kindOf(l) !== 'person' && !t.extra.includes(l.name))) continue;
    let body = String(l.content || '').replace(TIER_LINE_RE, '');
    const i = tierIdx(l.name);
    const others = t.more.map((c) => { const v = c.items[l.name]; const r = v && c.rows.find((x) => x.name === v.tier); return r && `${tierShort(c)} ${tierRowLabel(r)}`; }).filter(Boolean);
    if (t.toLore && (i >= 0 || others.length)) {
      let line = '[티어·자동]';
      if (i >= 0) {
        const same = at(i).filter((n) => n !== l.name), up = nearest(i, -1), down = nearest(i, 1);
        const parts = [same.length && `동급: ${same.map(nm).join(', ')}`, up.length && `바로 위: ${up.map(nm).join(', ')}`, down.length && `바로 아래: ${down.map(nm).join(', ')}`].filter(Boolean);
        line += ` ${t.title} ${t.rows[i].name}티어${t.items[l.name].note ? ` · ${t.items[l.name].note}` : ''}${parts.length ? ` (${parts.join(' / ')})` : ''}`;
      }
      if (others.length) line += `${i >= 0 ? ' ·' : ''} ${others.join(' · ')}`;
      const m = body.match(/\n*\[관계·자동\][\s\S]*$/);
      body = m ? body.slice(0, m.index) + `\n\n${line}` + m[0] : `${body}\n\n${line}`;
    }
    l.content = body;
  }
}
const tierUi = { crit: 0, group: '*' };
// 내려도 지금 기준 이름·설명이 위 탭줄 바로 밑에 붙어 있게
function stickUnderBar(el) {
  requestAnimationFrame(() => { const sb = document.querySelector('.subbar'); if (sb) el.style.top = Math.round(sb.getBoundingClientRect().bottom) + 'px'; });
  return el;
}
function tierView() {
  const b = state.bot;
  const t = tiersOf(b);
  const crits = tierCrits(t);
  if (tierUi.bot !== b.id) Object.assign(tierUi, { bot: b.id, crit: 0, group: '*' });
  if (tierUi.crit >= crits.length) tierUi.crit = 0;
  if (tierUi.group !== '*' && !t.groups.some((g) => g.name === tierUi.group)) tierUi.group = '*';
  const c = crits[tierUi.crit];
  const allCast = tierCast(b);
  const cast = tierUi.group === '*' ? allCast : allCast.filter((n) => tierGroupOf(b, n) === tierUi.group);
  const faceOf = (n) => {
    const im = n === (b.name || '주인공') ? (b.images.find((i) => i.kind === 'icon') || b.images.find((i) => i.main && i.face))
      : (b.images.find((i) => i.who === n && i.face && !i.era) || b.images.find((i) => i.name === `${n}_대표`) || b.images.find((i) => i.who === n && !i.stage));
    return im ? sImg(im, {}, 160) : h('span', { class: 'ph' }, ch1(n));
  };
  const save = () => { syncTierLore(b); touch(); };
  const rowOk = (n) => c.items[n] && c.rows.some((r) => r.name === c.items[n].tier);
  const coarse = !!tierUi.coarse && tierHasFine(c);
  const viewRows = coarse ? c.rows.filter((r) => !r.fine) : c.rows;
  const rowNames = (r) => (coarse ? c.rows.filter((x) => x.name === r.name || x.grp === r.name).map((x) => x.name) : [r.name]);
  const inRow = (n, r) => c.items[n] && rowNames(r).includes(c.items[n].tier);
  const fineTag = (n) => { const v = c.items[n]; const r = coarse && v && c.rows.find((x) => x.name === v.tier && x.fine); return r ? r.fine : ''; };
  let dragName = null;
  const chip = (n) => {
    const v = c.items[n];
    const el = h('div', { class: 'tchip', draggable: 'true', title: v && v.note || '', onclick: () => chipSheet(n) }, faceOf(n), h('span', { class: 'tn' }, n), fineTag(n) && h('b', { class: 'tfine' }, fineTag(n) === '+' ? '＋' : '－'));
    el.addEventListener('dragstart', () => { dragName = n; });
    return el;
  };
  const dropTo = (tier) => (e) => {
    e.preventDefault();
    if (!dragName) return;
    if (tier) c.items[dragName] = { ...(c.items[dragName] || {}), tier }; else delete c.items[dragName];
    dragName = null; save(); redraw();
  };
  const zone = (tier, kids) => {
    const z = h('div', { class: 'tzone' }, kids);
    z.addEventListener('dragover', (e) => e.preventDefault());
    z.addEventListener('drop', dropTo(tier));
    return z;
  };
  const chipSheet = (n) => {
    const v = c.items[n] || {};
    const note = h('input', { type: 'text', value: v.note || '', placeholder: '한 줄 이유 (예: 검술로 왕국 최강)' });
    const grp = tierGroupOf(b, n);
    const close = sheet(`🏆 ${n}`,
      h('label', { class: 'f' }, `${tierShort(c)}`),
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, c.rows.map((r) => h('button', { class: 'btn tierbtn' + (v.tier === r.name ? ' on' : ''), style: { background: r.color }, onclick: () => { c.items[n] = { tier: r.name, note: note.value.trim() }; save(); close(); } }, r.name, r.sub ? h('small', { class: 'tsub' }, r.sub) : '')),
        h('button', { class: 'btn small', onclick: () => { delete c.items[n]; save(); close(); } }, '미정으로')),
      h('label', { class: 'f' }, '이유'), note,
      t.groups.length > 1 && h('label', { class: 'f' }, '무리'),
      t.groups.length > 1 && h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, t.groups.map((g) => h('button', { class: 'btn small' + (grp === g.name ? ' on' : ''), onclick: () => { t.groupOf[n] = g.name; save(); close(); } }, g.name))),
      crits.length > 1 && h('div', { class: 'tother' }, crits.filter((x) => x !== c).map((x) => { const r = x.items[n] && x.rows.find((y) => y.name === x.items[n].tier); return h('div', {}, h('span', { class: 'hint' }, tierShort(x) + ' '), r ? h('span', { class: 'tdot', style: { background: r.color, color: tierInk(r.color) } }, tierRowLabel(r)) : h('span', { class: 'hint' }, '미정')); })),
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: () => { if (c.items[n]) c.items[n].note = note.value.trim(); else if (note.value.trim()) return toast('줄을 먼저 골라 주세요'); save(); close(); } }, '저장'));
    onClose(redraw);
  };
  // 지금 기준의 이름·줄 고치기 (+ 기준 지우기)
  const rowSheet = () => {
    const list = h('div', {});
    const draw = () => list.replaceChildren(...c.rows.map((r, i) => h('div', { class: 'row', style: { marginBottom: '6px', gap: '4px' } },
      h('input', { type: 'color', value: r.color, oninput: (e) => { r.color = e.target.value; touch(); } }),
      h('input', { type: 'text', value: r.name, style: { flex: 1, minWidth: 0 }, onchange: (e) => {
        const nv = e.target.value.trim(); if (!nv || c.rows.some((x) => x !== r && x.name === nv)) { e.target.value = r.name; return toast('비었거나 겹치는 이름이에요'); }
        for (const v of Object.values(c.items)) if (v.tier === r.name) v.tier = nv;
        r.name = nv; save();
      } }),
      h('input', { type: 'text', value: r.sub || '', placeholder: '작은 글자', title: '줄 이름 옆에 작게 붙는 글자 (예: S, A)', style: { width: '70px' }, onchange: (e) => { const v = e.target.value.trim(); if (v) r.sub = v; else delete r.sub; save(); } }),
      h('button', { class: 'btn small', onclick: () => { if (i) { [c.rows[i - 1], c.rows[i]] = [c.rows[i], c.rows[i - 1]]; save(); draw(); } } }, '↑'),
      h('button', { class: 'btn small danger', onclick: () => { for (const [k, v] of Object.entries(c.items)) if (v.tier === r.name) delete c.items[k]; c.rows.splice(i, 1); save(); draw(); } }, '✕'))));
    draw();
    const close = sheet('기준·줄 고치기',
      h('label', { class: 'f' }, '무엇으로 나눌까요'),
      h('input', { type: 'text', value: c.title, placeholder: '강함 / 전투력 / 위험도 / 인기 …', oninput: (e) => { c.title = e.target.value.trim() || '강함'; save(); } }),
      h('label', { class: 'f' }, '무엇을 재나요 (한 줄 설명)'),
      h('textarea', { rows: 2, placeholder: '예: 마음먹고 싸우면 피해가 어디까지 번지나', oninput: (e) => { const v = e.target.value.trim(); if (v) c.desc = v; else delete c.desc; save(); } }, c.desc || ''),
      h('label', { class: 'f' }, '줄 (위가 높음)'), list,
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn small', onclick: () => { c.rows.push({ name: `${c.rows.length + 1}`, color: TIER_MORE_COLORS[c.rows.length % TIER_MORE_COLORS.length] }); save(); draw(); } }, '+ 줄'),
        h('button', { class: 'btn small', title: '줄 옆 작은 글자를 위에서부터 S, A, B … 로 채워요', onclick: () => { const L = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']; c.rows.forEach((r, i) => { r.sub = L[i] || ''; }); save(); draw(); } }, '작은 글자 S~F 채우기'),
        h('button', { class: 'btn small', onclick: () => { c.rows.forEach((r) => delete r.sub); save(); draw(); } }, '작은 글자 지우기')),
      h('label', { class: 'f' }, '등급 잘게 나누기 (+ / −)'),
      h('p', { class: 'hint' }, 'S·A·B…를 S+ / S / S− 처럼 3칸으로 쪼개요. 지금 올려 둔 순위는 그대로(가운데 칸) 있어요.'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn small', onclick: () => { snapshot(); const n = tierSplitFine(c); save(); draw(); toast(n ? `${n}개 등급을 +/− 로 나눴어요` : '나눌 등급(S·A·B·C·D·E·F)이 없거나 이미 나눴어요'); } }, '± 로 쪼개기'),
        h('button', { class: 'btn small', onclick: () => { snapshot(); const n = tierAddTop(c); save(); draw(); toast(n ? `S 위에 ${n}칸을 더했어요 (SS·SSS·측정 불가)` : '이미 있어요'); } }, 'S 위로 SS·SSS·측정불가'),
        tierHasFine(c) && h('button', { class: 'btn small', onclick: () => { snapshot(); tierMergeFine(c); save(); draw(); toast('+/− 를 합쳤어요 (순위는 가운데 등급으로)'); } }, '다시 합치기')),
      c !== t && h('button', { class: 'btn small danger', style: { marginTop: '14px' }, onclick: () => { if (!confirm(`"${tierShort(c)}" 기준을 지울까요? 이 기준의 순위도 같이 지워져요`)) return; snapshot(); t.more.splice(t.more.indexOf(c), 1); tierUi.crit = 0; save(); close(); } }, '이 기준 지우기'));
    onClose(redraw);
  };
  const addCrit = () => {
    const name = h('input', { type: 'text', placeholder: '예: 전투력 / 위험도 / 영향력 / 인기' });
    const close = sheet('새 기준',
      h('p', { class: 'hint' }, '같은 인물을 다른 잣대로 줄 세워요. 기준마다 순위가 따로예요.'),
      h('label', { class: 'f' }, '기준 이름'), name,
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: () => {
        const v = name.value.trim(); if (!v) return toast('이름을 적어 주세요');
        t.more.push({ title: v, rows: tierRowsOf(['S', 'A', 'B', 'C', 'D']), items: {} });
        tierUi.crit = t.more.length; save(); close();
      } }, '만들기'));
    onClose(redraw);
  };
  // 무리(탭) 나누기 + 인물 아닌 항목 올리기
  const groupSheet = () => {
    const folders = b.lore.filter((l) => groupIdOf(l)).map((l) => ({ id: groupIdOf(l), name: l.name }));
    const list = h('div', {});
    const draw = () => list.replaceChildren(...t.groups.map((g, i) => h('div', { class: 'row', style: { marginBottom: '6px', gap: '4px' } },
      h('input', { type: 'text', value: g.name, style: { flex: 1, minWidth: 0 }, onchange: (e) => {
        const nv = e.target.value.trim(); if (!nv || t.groups.some((x) => x !== g && x.name === nv)) { e.target.value = g.name; return toast('비었거나 겹치는 이름이에요'); }
        for (const k of Object.keys(t.groupOf)) if (t.groupOf[k] === g.name) t.groupOf[k] = nv;
        if (tierUi.group === g.name) tierUi.group = nv;
        g.name = nv; save();
      } }),
      h('select', { style: { maxWidth: '45%' }, onchange: (e) => { if (e.target.value) g.folder = e.target.value; else delete g.folder; save(); } },
        h('option', { value: '' }, '나머지 모두'), folders.map((f) => h('option', { value: f.id, selected: g.folder === f.id }, '📁 ' + f.name))),
      h('button', { class: 'btn small', onclick: () => { if (i) { [t.groups[i - 1], t.groups[i]] = [t.groups[i], t.groups[i - 1]]; save(); draw(); } } }, '↑'),
      h('button', { class: 'btn small danger', onclick: () => { for (const k of Object.keys(t.groupOf)) if (t.groupOf[k] === g.name) delete t.groupOf[k]; t.groups.splice(i, 1); save(); draw(); } }, '✕'))));
    draw();
    const base = new Set(castOf(b));
    const others = b.lore.filter((l) => !groupIdOf(l) && l.name && !base.has(l.name) && kindOf(l) !== 'place');
    const fname = (l) => { const f = folders.find((x) => x.id === parentOf(l)); return f ? f.name : ''; };
    const pick = h('div', { class: 'tpick' }, others.map((l) => h('label', { class: 'chk' },
      h('input', { type: 'checkbox', checked: t.extra.includes(l.name), onchange: (e) => { t.extra = e.target.checked ? [...new Set([...t.extra, l.name])] : t.extra.filter((x) => x !== l.name); save(); } }),
      ' ', l.name, fname(l) ? h('small', { class: 'hint' }, ` · ${fname(l)}`) : '')));
    sheet('무리 나누기',
      h('p', { class: 'hint' }, '탭으로 나눠 봐요. 📁 로어북 묶음을 고르면 그 안의 항목이 그 무리로 가요. "나머지 모두"는 어디에도 안 든 인물을 받아요. 한 사람만 옮기려면 그 사람 칸을 눌러요.'),
      list,
      h('button', { class: 'btn small', onclick: () => { let n = t.groups.length + 1; while (t.groups.some((g) => g.name === `무리 ${n}`)) n++; t.groups.push({ name: `무리 ${n}` }); save(); draw(); } }, '+ 무리'),
      h('label', { class: 'f', style: { marginTop: '14px' } }, '인물이 아닌 항목도 올리기 (몬스터 등)'),
      others.length ? pick : h('p', { class: 'hint' }, '올릴 만한 항목이 없어요.'));
    onClose(redraw);
  };
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ AI로 매기기');
  aiBtn.onclick = async () => {
    if (cast.length < 2) return toast('티어에 올릴 인물이 두 명 이상 있어야 해요');
    busy(aiBtn, true);
    try {
      const { text } = fullContext(b, 40000);
      const j = await ai.chatJson(state.settings, ai.TIER_SYSTEM, `기준: ${c.title}\n티어(높은 순): ${c.rows.map((r) => r.name).join(', ')}\n인물: ${cast.join(', ')}\n\n봇 설정:\n${text}`, { maxTokens: 4000 });
      const names = new Set(c.rows.map((r) => r.name));
      const got = (j.items || []).filter((x) => x && cast.includes(x.name) && names.has(String(x.tier)));
      if (!got.length) throw new Error('AI가 티어를 못 매겼어요');
      snapshot();
      for (const x of got) c.items[x.name] = { tier: String(x.tier), note: String(x.note || '') };
      save(); redraw();
      toast(`${got.length}명을 매겼어요. 칸을 눌러 고치거나 끌어서 옮겨요`, 8000, ['되돌리기', undoNow]);
    } catch (e) { toast(e.message, 6000); busy(aiBtn, false, '✨ AI로 매기기'); }
  };
  const unranked = cast.filter((n) => !rowOk(n));
  const lore = h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!t.toLore, onchange: (e) => { t.toLore = e.target.checked; save(); toast(t.toLore ? '인물마다 로어북 끝에 "[티어·자동]" 한 줄을 넣었어요(동급·바로 위·바로 아래, 다른 기준 자리). 티어를 바꾸면 같이 바뀌어요' : '로어북에서 뺐어요', 6000); } }), ' 로어북과 연동');
  const lblSize = (r) => { const n = [...r.name].length; return n <= 2 ? '22px' : n <= 3 ? '17px' : '14px'; };
  return h('div', { class: 'tierwrap' },
    h('div', { class: 'tcrits' }, crits.map((x, i) => h('button', { class: 'tcrit' + (i === tierUi.crit ? ' on' : ''), onclick: () => { tierUi.crit = i; redraw(); } }, tierShort(x))),
      h('button', { class: 'tcrit add', title: '기준 더하기', onclick: addCrit }, '+ 기준')),
    t.groups.length > 0 && h('div', { class: 'seg tgroups' },
      [['*', '전체', allCast.length], ...t.groups.map((g) => [g.name, g.name, allCast.filter((n) => tierGroupOf(b, n) === g.name).length])].map(([k, label, cnt]) =>
        h('button', { class: tierUi.group === k ? 'on' : '', onclick: () => { tierUi.group = k; redraw(); } }, label, h('small', {}, ` ${cnt}`)))),
    stickUnderBar(h('div', { class: 'thead' }, h('div', { class: 'ttitle' }, `🏆 ${c.title}`),
      h('div', { class: 'tdesc' + (c.desc ? '' : ' none'), onclick: rowSheet }, c.desc || '이 기준이 무엇을 재는지 한 줄로 적어 두면 보기 쉬워요 (눌러서 적기)'))),
    h('div', { class: 'row', style: { marginBottom: '10px', flexWrap: 'wrap', gap: '6px' } },
      aiBtn, h('button', { class: 'btn small', onclick: rowSheet }, '기준·줄 고치기'),
      tierHasFine(c) && h('button', { class: 'btn small' + (coarse ? ' on' : ''), title: 'S+ S S− 를 S 하나로 묶어서 봐요', onclick: () => { tierUi.coarse = !coarse; redraw(); } }, coarse ? '＋/－ 펼쳐 보기' : '큰 등급만 보기'), h('button', { class: 'btn small', onclick: groupSheet }, '무리 나누기'), h('button', { class: 'btn small', onclick: () => moduleOutSheet('tier') }, '📦 리스 모듈로'), lore),
    allCast.length < 2 && h('p', { class: 'hint' }, '로어북에 종류가 "인물"인 항목이 있으면 여기 올라와요.'),
    h('div', { class: 'tside' }, h('span', {}, `↑ ${tierShort(c)} 높음`), h('span', { class: 'hint' }, '같은 줄 = 동급')),
    h('div', { class: 'tiers' },
      viewRows.map((r) => h('div', { class: 'trow' + (cast.some((n) => inRow(n, r)) ? '' : ' tempty') },
        h('div', { class: 'tlabel', style: { background: r.color, color: tierInk(r.color) } }, h('span', { class: 'tl-in' }, h('span', { style: { fontSize: lblSize(r) } }, r.name), r.sub ? h('small', { class: 'tsub' }, r.sub) : '')),
        zone(r.name, cast.filter((n) => inRow(n, r)).map(chip))))),
    h('div', { class: 'tside' }, h('span', {}, `↓ ${tierShort(c)} 낮음`)),
    h('div', { class: 'row', style: { margin: '14px 0 6px' } }, h('b', { class: 'grow' }, `미정 ${unranked.length}`), h('span', { class: 'hint' }, '칸을 누르거나 끌어서 옮겨요')),
    zone(null, unranked.map(chip)),
    cast.some((n) => rowOk(n) && c.items[n].note) && h('div', { class: 'tnotes' },
      c.rows.flatMap((r) => cast.filter((n) => c.items[n] && c.items[n].tier === r.name && c.items[n].note).map((n) => h('div', { class: 'tnote' }, h('span', { class: 'tdot', style: { background: r.color, color: tierInk(r.color) } }, tierRowLabel(r)), h('b', {}, n), ' ', c.items[n].note)))),
    h('div', { style: { height: '90px' } }));
}

// ---------- 📦 아이템 도감 ----------
const GRADE_COLORS = ['#c9c6d6', '#7fbfff', '#c39bff', '#ffbf5f', '#ff7f9f'];
const itemsOf = (b) => {
  const t = (b.items ||= {});
  t.grades ||= ['일반', '희귀', '영웅', '전설', '신화'].map((name, i) => ({ name, color: GRADE_COLORS[i] }));
  t.list ||= [];
  if (t.minLore == null) t.minLore = '전설';
  return t;
};
const gradeIdx = (t, g) => t.grades.findIndex((x) => x.name === g);
const ITEM_TYPES = [['아이템', '💎'], ['장비', '⚔️'], ['스킬', '✨']];
const typeIcon = (ty) => (ITEM_TYPES.find((x) => x[0] === ty) || ITEM_TYPES[0])[1];
const splitNames = (s) => String(s || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
const itemType = (it) => it.type || '아이템';
const isSkill = (it) => itemType(it) === '스킬';
// 🎯 글 속 낱말이 정말 그 스킬을 "쓴" 장면인지: 이름이 [ ]「」『』《》로 묶였거나, 이름 가까이에 쓰는 동사(발동·시전·펼치…)가 있어야 해요.
// 이름이 2글자 이하이거나 평범한 말("문지방을 넘는다", "멈춰")이면 그 스킬 주인(이름·열쇠말)이 같은 문장이나 바로 앞 문장에도 나와야 해요. 대사 속 낱말만으로는 안 쳐요.
const CAST_VERB = /발동|시전|사용(?:했|한|하)|펼쳤|펼친|펼치|펼쳐|발휘|구사|전개|해방|꺼내|일으켰|뻗었|내질렀|터뜨렸|풀어냈|걸었다|걸어냈|휘둘렀|쏘아|쏘았|날렸|날려/;
function skillCastIn(text, it, owners) {
  const nn = (x) => String(x || '').replace(/[\s·\-_'"「」『』\[\]《》<>]/g, '');
  const names = [it.name, ...(it.alias || [])].filter((x) => nn(x).length >= 2);
  const own = owners || splitNames(it.owner);
  const sents = String(text).split(/(?<=[.!?…。])\s+|\n+/);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (let i = 0; i < sents.length; i++) {
    const st = sents[i];
    for (const nm of names) {
      const base = String(nm).trim(); if (!base) continue;
      const loose = new RegExp(base.split(/[\s·\-_]+/).map(esc).join('[\\s·\\-_]*'));
      const m = loose.exec(st); if (!m) continue;
      const wrapped = /[\[「『《<]\s*$/.test(st.slice(0, m.index)) && /^\s*[\]」』》>]/.test(st.slice(m.index + m[0].length));
      const near = st.slice(Math.max(0, m.index - 14), m.index + m[0].length + 18);
      const verb = CAST_VERB.test(near);
      if (!wrapped && !verb) continue;
      const short = nn(base).length <= 2;
      if (!short && wrapped) return true; // 이름이 분명히 묶여 있으면 주인 확인 없이도 OK
      const ctx = (sents[i - 1] || '') + ' ' + st;
      if (!own.length) return wrapped || verb;
      if (own.some((o) => o && (ctx.includes(o) || (o.length === 3 && ctx.includes(o.slice(1)))))) return true;
    }
  }
  return false;
}
// 🎓 숙련도: ▶ 플레이 안에서는 그 이야기에서 쌓인 횟수(masteryUses)를, 밖에서는 도감에 적은 시작 숙련도만 써요
let masteryUses = null; // (인물, 스킬 이름) → 횟수
const skillMst = (it, owner) => SK.mastery(it, masteryUses ? masteryUses(owner, it.name) : 0, owner);
const showMst = (it) => isSkill(it) && (!!masteryUses || it.lv != null || !!it.lvBy);
// 소유자 중 가장 높은 숙련도
const topMst = (it) => { const os = splitNames(it.owner); const ms = (os.length ? os : ['']).map((o) => skillMst(it, o)); return ms.sort((x, y) => y.total - x.total)[0]; };
function itemText(it, main) {
  const nm = (n) => (n === main ? '{{char}}' : n);
  const sk = isSkill(it);
  const owners = splitNames(it.owner).map(nm);
  return [
    `${it.name} (${itemType(it)} · ${it.grade})`,
    it.origin && `${sk ? '창시자' : '만든 이'}: ${nm(it.origin)}`,
    (it.history || []).length && `${sk ? '계승' : '거쳐 간 주인'}: ${it.history.map(nm).join(' → ')}`,
    `${sk ? '지금 익힌 사람' : '지금 주인'}: ${owners.length ? owners.join(', ') : '없음'}`,
    it.effect && `효과: ${it.effect}`,
    it.desc,
  ].filter(Boolean).join('\n');
}
// 도감 → 인물 로어북: "[소지·자동] 가진 것: …" 한 줄 ([관계·자동] 칸이 있으면 그 위)
const OWN_LINE_RE = /\n*^\[소지·자동\].*$/m;
function syncOwnLore(b) {
  const t = itemsOf(b);
  for (const l of b.lore) {
    if (groupIdOf(l) || kindOf(l) !== 'person' || !l.name) continue;
    let body = String(l.content || '').replace(OWN_LINE_RE, '');
    const mine = t.toLore ? t.list.filter((it) => !it.auto && splitNames(it.owner).includes(l.name)) : [];
    const made = t.toLore ? t.list.filter((it) => !it.auto && it.origin === l.name && !splitNames(it.owner).includes(l.name)) : [];
    if (mine.length || made.length) {
      const parts = [mine.length && `가진 것: ${mine.map((it) => `${it.name}(${it.grade} ${itemType(it)})`).join(', ')}`, made.length && `만든/창시한 것: ${made.map((it) => it.name).join(', ')}`].filter(Boolean);
      const line = `[소지·자동] ${parts.join(' / ')}`;
      const m = body.match(/\n*\[관계·자동\][\s\S]*$/);
      body = m ? body.slice(0, m.index) + `\n\n${line}` + m[0] : `${body}\n\n${line}`;
    }
    l.content = body;
  }
}
// 도감 → 로어북: 연동을 켜면 기준 등급 이상 아이템마다 "[아이템] 이름" 항목 하나
function syncItemLore(b) {
  syncOwnLore(b);
  const t = itemsOf(b);
  const main = b.name || '주인공';
  const min = gradeIdx(t, t.minLore);
  const want = t.toLore ? t.list.filter((it) => it.name && !it.auto && gradeIdx(t, it.grade) >= (min < 0 ? 0 : min)) : [];
  const keep = new Set(want.map((it) => it.id));
  for (let i = b.lore.length - 1; i >= 0; i--) { const g = extOf(b.lore[i]).gongbang_item; if (g && !keep.has(g.id)) b.lore.splice(i, 1); }
  for (const it of want) {
    let l = b.lore.find((x) => extOf(x).gongbang_item && extOf(x).gongbang_item.id === it.id);
    if (!l) { l = { ...newLore() }; l.ext.da_kind = 'setting'; b.lore.push(l); }
    l.name = `[${itemType(it)}] ${it.name}`;
    l.keys = [it.name, ...(it.alias || [])].filter(Boolean);
    l.content = itemText(it, main);
    l.ext.gongbang_item = { ...it };
  }
}
// 🔗 인물·괴물 로어의 "사용 능력" 줄(- 이름: 효과 / 대가)을 도감 스킬 카드로 자동 연결해요.
// 자동으로 만든 카드(it.auto)는 로어를 고치면 따라 바뀌고, 손으로 고치면(it.manual) 그대로 둬요. 로어에서 줄이 사라지면 같이 빠져요.
const slug = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
function loreAbilities(l) {
  const parsed = wikiParse(l.content || '');
  const out = [];
  for (const e of parsed.kv) {
    if (!/^(사용 능력|특수 능력|능력)$/.test(e.k)) continue;
    const notes = e.subs.filter((s) => SUB_NOTE.test(s.k));
    const shared = (k) => { const n = notes.find((s) => (k === 'cost' ? /^(대가|부작용|제약)$/ : /^(약점|한계)$/).test(s.k)); return n ? n.v : ''; };
    const cat = /^\[.*\]/.test(e.v) ? e.v.replace(/^\[([^\]]*)\].*$/, '$1').trim() : '';
    const subs = e.subs.filter((s) => !SUB_NOTE.test(s.k));
    if (subs.length) {
      for (const s of subs) {
        const [eff, ...rest] = s.v.split(/\s+\/\s+/);
        const cost = rest.join(' / ').replace(/^(대가|부작용)\s*[:：]\s*/, '') || shared('cost');
        out.push({ name: s.k, effect: eff.trim(), cost, weak: shared('weak'), cat });
      }
    } else if (/\[[^\]]+\]/.test(e.v) && !/^없음/.test(e.v)) {
      for (const c of abilSplit(e.v)) if (!c.none && c.k) out.push({ name: c.k, effect: c.d, cost: shared('cost'), weak: shared('weak'), cat: '' });
    }
  }
  return out;
}
// 능력 위력으로 등급 정하기: 주인의 티어표(전투력 → 위험도 → 첫 기준) 순위가 높을수록 높게, 궁극기 말투면 한 단계 위
function skillGradeFor(b, t, ownerName, a) {
  let score = 0.4;
  try {
    if (b.tiers) {
      const cs = tierCrits(tiersOf(b));
      const c = cs.find((x) => /전투력/.test(x.title)) || cs.find((x) => /위험도/.test(x.title)) || cs[0];
      const v = c && c.items && c.items[ownerName];
      const i = v ? c.rows.findIndex((r) => r.name === v.tier) : -1;
      if (i >= 0 && c.rows.length > 1) score = 1 - i / (c.rows.length - 1);
    }
  } catch {}
  let idx = Math.round(score * Math.min(3, t.grades.length - 1));
  if (/궁극|비기|최후|온전한|완전한|한계 돌파/.test(`${a.name} ${a.effect}`)) idx += 1;
  return t.grades[Math.max(0, Math.min(t.grades.length - 1, idx))].name;
}
function syncLoreSkills(b) {
  const t = itemsOf(b);
  const want = new Map();
  for (const l of b.lore) {
    if (groupIdOf(l) || !l.name || !['person', 'monster'].includes(kindOf(l)) || extOf(l).gongbang_item) continue;
    if (!/(사용 능력|특수 능력|능력)\s*[:：]/.test(l.content || '')) continue;
    for (const a of loreAbilities(l)) {
      const nm = String(a.name).trim().slice(0, 40);
      if (!nm || /^(없음|능력 없음)$/.test(nm)) continue;
      const id = `lore-${l.id}-${slug(nm)}`;
      if (!want.has(id)) want.set(id, { l, nm, a });
    }
  }
  let changed = false;
  const have = new Map(t.list.filter((it) => it.auto).map((it) => [it.id, it]));
  for (const [id, { l, nm, a }] of want) {
    const desc = [a.cat && `분류: ${a.cat}`, a.cost && `대가: ${a.cost}`, a.weak && `약점: ${a.weak}`].filter(Boolean).join('\n');
    const grade = skillGradeFor(b, t, l.name, { name: nm, effect: a.effect });
    const cur = have.get(id);
    if (!cur) { t.list.push({ id, type: '스킬', name: nm, grade, owner: l.name, origin: '', history: [], effect: a.effect, desc, auto: true, src: l.id }); changed = true; continue; }
    if (cur.manual) continue;
    if (cur.name !== nm || cur.effect !== a.effect || cur.desc !== desc || cur.owner !== l.name || cur.grade !== grade) { Object.assign(cur, { name: nm, effect: a.effect, desc, owner: l.name, grade }); changed = true; }
  }
  const before = t.list.length;
  t.list = t.list.filter((it) => !(it.auto && !it.manual && !want.has(it.id)));
  return changed || t.list.length !== before;
}
// 능력 카드 ↔ 도감 스킬 (인물·괴물 카드의 능력 카드를 누르면 스킬 카드로)
const skillOfLore = (b, l, name) => (l ? itemsOf(b).list.find((it) => it.auto && it.src === l.id && slug(it.name) === slug(name)) : null);
function itemSheet(b, it, after) {
  const t = itemsOf(b);
  const cur = it ? { ...it, history: [...(it.history || [])] } : { id: crypto.randomUUID(), type: itemFilterType || '아이템', name: '', grade: t.grades[Math.min(3, t.grades.length - 1)].name, owner: '', origin: '', history: [], effect: '', desc: '' };
  const cast = castOf(b);
  const typeSeg = h('div', { class: 'seg', style: { width: 'fit-content' } });
  const labels = { owner: h('label', { class: 'f' }), origin: h('label', { class: 'f' }), history: h('label', { class: 'f' }) };
  const drawType = () => {
    typeSeg.replaceChildren(...ITEM_TYPES.map(([ty, ic]) => h('button', { class: itemType(cur) === ty ? 'on' : '', onclick: () => { cur.type = ty; drawType(); } }, `${ic} ${ty}`)));
    const sk = isSkill(cur);
    labels.owner.replaceChildren(sk ? '지금 익힌 사람' : '지금 주인', h('small', {}, ' · 여럿이면 쉼표'));
    labels.origin.replaceChildren(sk ? '창시자' : '만든 이');
    labels.history.replaceChildren(sk ? '계승 순서' : '거쳐 간 주인', h('small', {}, ' · 오래된 순서대로, 지금 주인은 빼고'));
  };
  drawType();
  const name = h('input', { type: 'text', value: cur.name, placeholder: '예) 성검 엑스칼리버 / 화염검법' });
  const grade = h('select', {}, t.grades.map((g) => h('option', { value: g.name, selected: g.name === cur.grade }, g.name)));
  const owner = h('input', { type: 'text', value: cur.owner, list: 'castlist', placeholder: '없으면 비워요' });
  const origin = h('input', { type: 'text', value: cur.origin || '', list: 'castlist', placeholder: '모르면 비워요' });
  const hist = h('div', { class: 'chips' });
  const histAdd = h('select', { onchange: (e) => { if (e.target.value) { cur.history.push(e.target.value); e.target.value = ''; drawHist(); } } });
  const drawHist = () => {
    hist.replaceChildren(...cur.history.map((n, i) => h('span', { class: 'chipx' }, i ? '→ ' : '', n, h('button', { onclick: () => { cur.history.splice(i, 1); drawHist(); } }, '✕'))), cur.history.length ? '' : h('span', { class: 'hint' }, '없음'));
    histAdd.replaceChildren(h('option', { value: '' }, '+ 사람 더하기'), ...cast.map((n) => h('option', { value: n }, n)));
  };
  drawHist();
  const effect = h('input', { type: 'text', value: cur.effect, placeholder: '효과 한 줄' });
  const desc = h('textarea', { value: cur.desc, placeholder: '겉모습·내력' });
  const close = sheet(it ? `${typeIcon(itemType(it))} ${it.name}` : '도감에 추가',
    typeSeg,
    h('div', { class: 'row', style: { gap: '8px', alignItems: 'flex-end' } }, h('div', { class: 'grow' }, h('label', { class: 'f' }, '이름'), name), h('div', {}, h('label', { class: 'f' }, '등급'), grade)),
    labels.owner, owner, h('datalist', { id: 'castlist' }, cast.map((n) => h('option', { value: n }))),
    labels.origin, origin,
    labels.history, hist, histAdd,
    h('label', { class: 'f' }, '효과'), effect, h('label', { class: 'f' }, '설명'), desc,
    isSkill(cur) && h('div', { class: 'row', style: { gap: '8px', marginTop: '8px', alignItems: 'flex-end' } },
      h('div', { class: 'grow' }, h('label', { class: 'f' }, '🎓 시작 숙련도', h('small', {}, ' · 이야기에서 쓸수록 올라가요')), h('select', { onchange: (e) => { if (e.target.value === '') delete cur.lv; else cur.lv = +e.target.value; } }, h('option', { value: '', selected: cur.lv == null }, '정하지 않음'), SK.LEVELS.map((x, i) => h('option', { value: i, selected: cur.lv === i }, x.n)))),
      h('div', { class: 'grow' }, h('label', { class: 'f' }, '💥 삽화 이펙트', h('small', {}, ' · 쓰는 장면 그림에 들어가요')), h('select', { onchange: (e) => { if (e.target.value) cur.fxKind = e.target.value; else delete cur.fxKind; } }, h('option', { value: '', selected: !cur.fxKind }, '자동 (이름·효과로)'), h('option', { value: 'none', selected: cur.fxKind === 'none' }, '없음'), SK.FX_KINDS.map((k) => h('option', { value: k, selected: cur.fxKind === k }, SK.FX[k][0]))))),
    isSkill(cur) && cur.lvBy && splitNames(cur.owner).length > 1 && h('div', { style: { marginTop: '8px' } }, h('label', { class: 'f' }, '🎓 사람마다 시작 숙련도', h('small', {}, ' · 같은 스킬도 익힌 정도가 달라요')), splitNames(cur.owner).map((o) => h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginBottom: '4px' } }, h('span', { style: { minWidth: '7em' } }, o), h('select', { onchange: (e) => { if (e.target.value === '') delete cur.lvBy[o]; else cur.lvBy[o] = +e.target.value; } }, h('option', { value: '', selected: cur.lvBy[o] == null }, cur.lv != null ? `기본(${SK.LEVELS[SK.lvIdx(cur)].n})` : '정하지 않음'), SK.LEVELS.map((x, i) => h('option', { value: i, selected: cur.lvBy[o] === i }, x.n)))))),
    itemType(cur) === '장비' && h('label', { class: 'chk', style: { marginTop: '8px' } }, h('input', { type: 'checkbox', checked: !!cur.hold, onchange: (e) => { if (e.target.checked) cur.hold = true; else delete cur.hold; } }), ' 평소 손에 듦 (이야기에서 따로 안 나오면 삽화에서 이걸 들고 나와요)'),
    !isSkill(cur) && h('label', { class: 'chk', style: { marginTop: '8px' } }, h('input', { type: 'checkbox', checked: !!cur.stored, onchange: (e) => { if (e.target.checked) cur.stored = true; else delete cur.stored; } }), ' 보관 중 (평소엔 안 들고 다녀요 · 삽화에 안 그려요)'),
    it && h('button', { class: 'btn small', style: { marginTop: '8px' }, onclick: () => {
      const to = prompt(`"${cur.name}"을(를) 누구에게 넘길까요? (지금 주인은 이전 기록으로 옮겨요)`, '');
      if (to == null || !to.trim()) return;
      for (const n of splitNames(owner.value)) cur.history.push(n);
      owner.value = to.trim(); drawHist();
    } }, isSkill(cur) ? '🔁 계승하기' : '🔁 주인 바꾸기'),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      it && h('button', { class: 'btn small danger', onclick: () => { const at = t.list.indexOf(it); if (at < 0) return; t.list.splice(at, 1); syncItemLore(b); touch(); close(); after(); toast('도감에서 지웠어요', 8000, ['↶ 되돌리기', () => { t.list.splice(Math.min(at, t.list.length), 0, it); syncItemLore(b); touch(); after(); }]); } }, '지우기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: () => {
        if (!name.value.trim()) return toast('이름을 적어 주세요');
        Object.assign(cur, { name: name.value.trim(), grade: grade.value, owner: splitNames(owner.value).join(', '), origin: origin.value.trim(), effect: effect.value.trim(), desc: desc.value.trim() });
        if (it && it.auto) cur.manual = true; // 손으로 고친 자동 스킬은 로어가 바뀌어도 그대로 둬요
        if (it) Object.assign(it, cur); else t.list.push(cur);
        syncItemLore(b); touch(); close(); after();
        if (!it && gradeIdx(t, cur.grade) >= Math.max(0, gradeIdx(t, t.minLore))) autoDrawItem(b, cur);
      } }, '저장')));
}

// ---------- 📖 아이템·장비·스킬 위키 카드 ----------
// 작은 칸 여러 개 (아이콘 · 이름 · 등급 · 효과 한 줄) — 인물 카드의 "장비·스킬" 구역과 관련 항목에 써요
function itemChips(b, list, pick) {
  const t = itemsOf(b);
  const col = (g) => (t.grades.find((x) => x.name === g) || {}).color || '#ddd';
  return h('div', { class: 'wk-cards' }, list.map((it) => h('div', { class: 'wk-ac ln', role: 'link', tabindex: 0, onclick: () => pick(it) },
    itemPic(b, it) ? sImg(itemPic(b, it), { class: 'ipic' }, 200) : abilIcon(it.name, `${it.effect || ''} ${it.desc || ''}`, { fallback: isSkill(it) ? 'star' : itemType(it) === '장비' ? 'blade' : 'gear' }),
    h('div', {}, h('b', {}, it.name, ' ', h('span', { class: 'igrade', style: { background: col(it.grade) } }, it.grade), h('small', { class: 'itag' }, `${typeIcon(itemType(it))} ${itemType(it)}`)), h('div', {}, clip(it.effect || it.desc || '', 60)), showMst(it) ? SK.masteryEl(h, topMst(it)) : ''))));
}
function itemWiki(b, it, opts = {}) {
  const t = itemsOf(b);
  const gcol = (t.grades.find((g) => g.name === it.grade) || {}).color || '#ddd';
  const sk = isSkill(it);
  const castLore = mapLoreList(b);
  const loreOf = (n) => castLore.find((x) => x.name === n) || castLore.find((x) => (x.keys || []).includes(n));
  let closeFn = () => {};
  const back = { backFn: () => itemWiki(b, it, opts), backName: it.name };
  const goLore = (x) => { closeFn(); profileSheet(x, back); };
  const goItem = (o) => { closeFn(); itemWiki(b, o, back); };
  const link = wikiLinker(b, null, (x) => (x.__item ? goItem(x.__item) : goLore(x)), it);
  const personEl = (n) => { const x = loreOf(n); return x ? h('a', { class: 'wl', role: 'link', tabindex: 0, onclick: () => goLore(x) }, n) : h('span', {}, n); };
  const people = (names) => (names.length ? names.flatMap((n, i) => [i ? ', ' : '', personEl(n)]) : ['없음']);
  // "대가: …" 줄은 따로 빼서 눈에 띄게
  const costRe = /(?:대가|부작용|제약)\s*[:：]\s*([^\n]+)/;
  const rawEff = String(it.effect || ''), rawDesc = String(it.desc || '');
  const cm = rawEff.match(costRe) || rawDesc.match(costRe);
  const cost = cm ? cm[1].trim() : '';
  const effect = rawEff.replace(costRe, '').trim(), desc = rawDesc.replace(costRe, '').trim();
  const text = `${effect} ${desc}`;
  // 이어진 것: 글에 서로 이름이 나오는 다른 도감 항목
  const related = t.list.filter((o) => o !== it && ((o.name.length >= 2 && (text + (it.history || []).join(' ')).includes(o.name)) || (it.name.length >= 2 && `${o.effect || ''} ${o.desc || ''}`.includes(it.name))));
  const pic = itemPic(b, it);
  const photo = h('div', { class: 'wk-photo' }, pic
    ? h('img', { src: blobUrl(pic), alt: it.name, onclick: () => zoomImage([pic], 0) })
    : h('div', { class: 'wk-nopic iwk', style: { background: 'color-mix(in srgb, ' + gcol + ' 18%, var(--paper))' } }, abilIcon(it.name, text, { big: true, fallback: sk ? 'star' : itemType(it) === '장비' ? 'blade' : 'gear' }), h('small', {}, '그림은 곧 생겨요')));
  const info = h('aside', { class: 'wk-info' + (gradeIdx(t, it.grade) >= t.grades.length - 2 ? ' glow' : ''), style: { '--rar': gcol } },
    h('div', { class: 'wk-info-h' }, it.name), photo,
    h('table', { class: 'wk-table' }, h('tbody', {},
      h('tr', {}, h('th', {}, '분류'), h('td', {}, `${typeIcon(itemType(it))} ${itemType(it)}`)),
      h('tr', {}, h('th', {}, '등급'), h('td', {}, h('span', { class: 'wk-badge', style: { background: gcol } }, it.grade))),
      h('tr', {}, h('th', {}, sk ? '익힌 사람' : '주인'), h('td', {}, people(splitNames(it.owner)))),
      it.origin ? h('tr', {}, h('th', {}, sk ? '창시자' : '만든 이'), h('td', {}, people([it.origin]))) : '',
      (it.history || []).length ? h('tr', {}, h('th', {}, sk ? '계승' : '이전 주인'), h('td', {}, people(it.history))) : '',
      it.stored ? h('tr', {}, h('th', {}, '상태'), h('td', {}, '보관 중')) : it.hold ? h('tr', {}, h('th', {}, '상태'), h('td', {}, '평소 손에 듦')) : '')));
  const sec = (title, el) => h('section', { class: 'wk-sec' }, h('h3', {}, title), el);
  const body = [];
  if (effect) body.push(sec('효과', h('div', { class: 'wk-abil' }, h('div', { class: 'wk-cards one' }, h('div', { class: 'wk-ac' }, abilIcon(it.name, text, { fallback: sk ? 'star' : 'gear' }), h('div', {}, h('b', {}, it.name), h('div', {}, link(effect))))))));
  if (cost) body.push(h('div', { class: 'wk-call weak' }, h('b', {}, '⚠ 대가'), h('div', {}, link(cost))));
  if (sk && showMst(it)) {
    const os = splitNames(it.owner);
    body.push(sec('🎓 숙련도', h('div', { class: 'mst-list' }, (os.length ? os : ['']).map((o) => { const m = skillMst(it, o); return h('div', { class: 'mst-row' }, h('span', { class: 'mst-who' }, o || '아직 익힌 사람 없음'), SK.masteryEl(h, m, { big: true }), h('small', {}, m.next ? `다음 ${m.nextName}까지 ${m.next}번` : '정점의 경지')); }), h('p', { class: 'hint' }, masteryUses ? '이야기에서 이 스킬을 쓰는 장면이 기록될 때마다 쌓여요.' : '▶ 플레이에서 쓸수록 올라가요. 시작 숙련도는 ✎ 고치기에서 정해요.'))));
  }
  if (sk && SK.fxLabel(it)) body.push(h('p', { class: 'hint fxline', title: SK.fxTags(it) }, '💥 삽화 이펙트: ', h('b', {}, SK.fxLabel(it)), ' — 이 스킬을 쓰는 장면의 그림에 들어가요'));
  if (desc) body.push(sec('설명', h('p', { class: 'pf-p' }, link(desc))));
  const users = [...new Set([...splitNames(it.owner), ...(it.origin ? [it.origin] : []), ...(it.history || [])])];
  const peopleLore = users.map((n) => ({ n, x: loreOf(n) })).filter((u) => u.x);
  if (peopleLore.length) body.push(sec(sk ? '쓰는 사람' : '가진 사람', h('div', { class: 'wk-rels' }, peopleLore.map(({ n, x }) => {
    const p = picsOf(b, x)[0];
    const role = splitNames(it.owner).includes(n) ? (sk ? '지금 익힘' : '지금 주인') : it.origin === n ? (sk ? '창시자' : '만든 이') : (sk ? '이어받았던 사람' : '이전 주인');
    return h('div', { class: 'wk-rel ln', onclick: () => goLore(x) }, p ? sImg(p, {}, 120) : h('span', { class: 'wk-rph' }, ch1(n)), h('div', {}, h('b', { class: 'wl' }, n), h('small', {}, role)));
  }))));
  if (related.length) body.push(sec('이어진 것', itemChips(b, related, goItem)));
  if (!body.length) body.push(h('p', { class: 'hint' }, '아직 적힌 글이 없어요. ✎ 고치기에서 효과와 설명을 써 보세요.'));
  const close = sheet(`${typeIcon(itemType(it))} ${it.name}`,
    opts.backFn ? h('div', { class: 'row', style: { margin: '0 0 6px' } }, h('button', { class: 'btn small', onclick: () => { close(); opts.backFn(); } }, `‹ ${opts.backName || '돌아가기'}`)) : '',
    h('div', { class: 'wk-wrap' }, info, h('article', { class: 'wk-art' }, h('div', { class: 'wk-title' }, h('h1', {}, it.name), h('span', { class: 'tag' }, itemType(it))), body)),
    h('div', { class: 'row', style: { gap: '8px', marginTop: '14px', clear: 'both' } },
      h('button', { class: 'btn grow', onclick: () => { close(); itemSheet(b, it, opts.after || redraw); } }, '✎ 고치기')));
  closeFn = close;
  document.querySelector('.sheet-bg:last-of-type .sheet').classList.add('tall', 'wiki');
  return close;
}
let itemFilterType = '';
let itemFilter = '';
let itemFilterField = '', itemFilterOwner = '';
function itemsView() {
  const b = state.bot;
  const t = itemsOf(b);
  const main = b.name || '주인공';
  const sorted = [...t.list].sort((x, y) => gradeIdx(t, y.grade) - gradeIdx(t, x.grade) || x.name.localeCompare(y.name));
  // 분류 칩은 서로 겹쳐서 걸러요 (종류 → 분야 → 인물 → 등급). 등급 칩의 숫자도 지금 고른 분류 안에서 세요.
  const fieldOfIt = (it) => (isSkill(it) ? SK.fieldOf(it) : '');
  const ownersOf = (it) => (splitNames(it.owner).length ? splitNames(it.owner) : ['(주인 없음)']);
  const inType = sorted.filter((it) => !itemFilterType || itemType(it) === itemFilterType);
  const skillMode = itemFilterType === '스킬';
  if (!skillMode) { itemFilterField = ''; itemFilterOwner = ''; }
  const inField = inType.filter((it) => !itemFilterField || fieldOfIt(it) === itemFilterField);
  const inOwner = inField.filter((it) => !itemFilterOwner || ownersOf(it).includes(itemFilterOwner));
  const shown = inOwner.filter((it) => !itemFilter || it.grade === itemFilter);
  const resetFilters = () => { itemFilter = ''; itemFilterField = ''; itemFilterOwner = ''; redraw(); };
  const color = (g) => (t.grades.find((x) => x.name === g) || {}).color || '#ddd';
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 설정에서 찾기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try {
      const { text } = fullContext(b, 40000);
      const j = await ai.chatJson(state.settings, ai.ITEMS_SYSTEM, `등급(낮은 순): ${t.grades.map((g) => g.name).join(', ')}\n인물: ${castOf(b).join(', ')}\n이미 있는 아이템: ${t.list.map((x) => x.name).join(', ') || '없음'}\n\n봇 설정:\n${text}`, { maxTokens: 6000 });
      const have = new Set(t.list.map((x) => x.name));
      const got = (j.items || []).filter((x) => x && x.name && !have.has(x.name)).map((x) => ({ id: crypto.randomUUID(), type: ITEM_TYPES.some((y) => y[0] === x.type) ? x.type : '아이템', name: String(x.name), grade: gradeIdx(t, x.grade) >= 0 ? x.grade : t.grades[0].name, owner: splitNames(Array.isArray(x.owner) ? x.owner.join(',') : x.owner).join(', '), origin: String(x.origin || ''), history: (Array.isArray(x.history) ? x.history : []).map(String).filter(Boolean), effect: String(x.effect || ''), desc: String(x.desc || '') }));
      if (!got.length) throw new Error('새 아이템을 못 찾았어요');
      snapshot();
      t.list.push(...got); syncItemLore(b); touch(); redraw();
      for (const it of got) if (gradeIdx(t, it.grade) >= Math.max(0, gradeIdx(t, t.minLore))) await autoDrawItem(b, it);
      toast(`아이템 ${got.length}개를 찾았어요`, 8000, ['되돌리기', undoNow]);
    } catch (e) { toast(e.message, 6000); busy(aiBtn, false, '✨ 설정에서 찾기'); }
  };
  const minSel = h('select', { style: { width: 'auto', padding: '4px 8px', fontSize: '13px' }, title: '로어북에 넣을 등급', onchange: (e) => { t.minLore = e.target.value; syncItemLore(b); touch(); } }, t.grades.map((g) => h('option', { value: g.name, selected: g.name === t.minLore }, `${g.name} 이상`)));
  const lore = h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!t.toLore, onchange: (e) => { t.toLore = e.target.checked; syncItemLore(b); touch(); toast(t.toLore ? `${t.minLore} 이상은 로어북 "[아이템] 이름" 항목으로, 인물 로어북엔 "[소지·자동]" 한 줄로 들어가요. 도감을 고치면 같이 바뀌어요` : '로어북에서 뺐어요', 7000); } }), ' 로어북과 연동');
  return h('div', { class: 'tierwrap' },
    h('div', { style: { fontSize: '18px', fontWeight: 800, marginBottom: '6px' } }, `📦 도감 ${t.list.length}`),
    h('div', { class: 'seg', style: { width: 'fit-content', marginBottom: '8px' } },
      [['', '전체'], ...ITEM_TYPES.map(([ty, ic]) => [ty, `${ic} ${ty}`])].map(([ty, label]) => h('button', { class: itemFilterType === ty ? 'on' : '', onclick: () => { itemFilterType = ty; redraw(); } }, `${label} ${ty ? t.list.filter((x) => itemType(x) === ty).length : t.list.length}`))),
    h('div', { class: 'row', style: { marginBottom: '8px', flexWrap: 'wrap', gap: '6px' } },
      h('button', { class: 'btn small primary', onclick: () => itemSheet(b, null, redraw) }, '+ 추가'), aiBtn,
      h('button', { class: 'btn small', onclick: () => moduleOutSheet('items') }, '📦 리스 모듈로'),
      h('button', { class: 'btn small', onclick: () => moduleBundleSheet() }, '📦 묶음으로')),
    h('div', { class: 'row', style: { marginBottom: '8px', gap: '6px' } }, lore, minSel, h('span', { class: 'hint' }, '만 로어북 항목으로')),
    h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '10px' } },
      h('button', { class: 'btn small' + (itemFilter ? '' : ' on'), onclick: () => { itemFilter = ''; redraw(); } }, '전체'),
      t.grades.slice().reverse().map((g) => h('button', { class: 'btn small gradebtn' + (itemFilter === g.name ? ' on' : ''), style: { borderColor: g.color }, onclick: () => { itemFilter = itemFilter === g.name ? '' : g.name; redraw(); } }, `${g.name} ${inOwner.filter((x) => x.grade === g.name).length}`))),
    skillMode ? h('div', { class: 'row skfilter', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '10px', alignItems: 'center' } },
      h('button', { class: 'btn small' + (itemFilterField ? '' : ' on'), onclick: () => { itemFilterField = ''; redraw(); } }, '모든 분야'),
      SK.FIELD_NAMES.map((f) => { const n = inType.filter((x) => fieldOfIt(x) === f).length; return n || itemFilterField === f ? h('button', { class: 'btn small' + (itemFilterField === f ? ' on' : ''), onclick: () => { itemFilterField = itemFilterField === f ? '' : f; redraw(); } }, `${SK.fieldIcon(f)} ${f} ${n}`) : null; }),
      (() => {
        const cnt = new Map(); for (const it of inField) for (const o of ownersOf(it)) cnt.set(o, (cnt.get(o) || 0) + 1);
        const names = [...cnt].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
        return h('select', { style: { width: 'auto', padding: '4px 8px', fontSize: '13px' }, 'aria-label': '누구의 스킬', onchange: (e) => { itemFilterOwner = e.target.value; redraw(); } },
          h('option', { value: '' }, `누구든 (${names.length}명)`), names.map(([n, c]) => h('option', { value: n, selected: n === itemFilterOwner }, `${n} · ${c}`)));
      })()) : '',
    shown.length ? h('div', { class: 'items' }, shown.map((it) => h('div', { class: 'icard', style: { borderColor: color(it.grade) }, onclick: () => itemWiki(b, it) },
      h('div', { class: 'row' }, itemPic(b, it) ? sImg(itemPic(b, it), { class: 'ipic' }, 200) : abilIcon(it.name, `${it.effect || ''} ${it.desc || ''}`, { fallback: isSkill(it) ? 'star' : itemType(it) === '장비' ? 'blade' : 'gear' }), h('b', { class: 'grow iname' }, it.name), h('span', { class: 'igrade', style: { background: color(it.grade) } }, it.grade)),
      h('div', { class: 'iown' }, `${isSkill(it) ? '익힌 사람' : '주인'}: `, h('b', {}, splitNames(it.owner).join(', ') || '없음')),
      (it.origin || (it.history || []).length) ? h('div', { class: 'ilin' }, [it.origin && `${isSkill(it) ? '창시' : '제작'} ${it.origin}`, (it.history || []).length && `${isSkill(it) ? '계승' : '이전'} ${it.history.join(' → ')}`].filter(Boolean).join(' · ')) : '',
      it.effect && h('div', {}, it.effect),
      it.desc && h('div', { class: 'hint' }, clip(it.desc, 90)))))
      : t.list.length
        ? h('div', { class: 'emptyf' }, h('p', { class: 'hint' }, `${[itemFilterType, itemFilterField, itemFilterOwner, itemFilter && itemFilter + ' 등급'].filter(Boolean).join(' · ') || '이 조건'}에 맞는 게 아직 없어요.${itemFilter && inOwner.length ? ` (등급을 풀면 ${inOwner.length}개가 있어요)` : ''}`), h('button', { class: 'btn small', onclick: resetFilters }, '필터 모두 풀기'))
        : h('p', { class: 'hint' }, '아이템·장비·스킬을 + 추가로 넣거나 ✨ 설정에서 찾기를 눌러 보세요.'),
    h('div', { style: { height: '90px' } }));
}

// ---------- 📦 리스 모듈로 내보내기 / 가져오기 ----------
// 티어표·아이템 도감을 따로 떼어 리스 모듈(.risum)로. 리스 채팅에 모듈로 붙이면 이야기 내내 반영돼요.
function moduleFor(b, kind, auto = false) {
  const main = b.name || '주인공';
  const nm = (n) => (n === main ? '{{char}}' : n);
  const entry = (comment, keys, content, ext, always = false) => ({ key: keys.filter(Boolean).join(', '), secondkey: '', comment, content, mode: 'normal', insertorder: 100, alwaysActive: always, selective: false, useRegex: false, extentions: ext || {} });
  if (kind === 'factions') {
    const w = worldOf(b);
    if (!w.factions.length) throw new Error('세력이 없어요');
    return {
      name: `${main} · 세력`,
      description: `공방 봇 만들기에서 만든 세력·조직도 ${w.factions.length}개`,
      lorebook: [
        entry('[세력] 관계', ['세력', '조직', '동맹', '적대', ...w.factions.map((f) => f.name)], '세력 사이:\n' + (w.frels.length ? w.frels.map((r) => `- ${r.a} ↔ ${r.b}: ${r.kind}`).join('\n') : '- 알려진 관계 없음'), { gongbang_module: { kind: 'factions', data: { factions: w.factions, frels: w.frels } } }),
        ...w.factions.map((f) => entry(`[세력] ${f.name}`, [f.name], factionText(b, f, nm))),
      ],
    };
  }
  if (kind === 'status') {
    const st = worldOf(b).status;
    const cast = castOf(b);
    const seed = { fields: st.fields, people: Object.fromEntries(cast.map((n) => [n, Object.fromEntries(st.fields.filter((f) => (st.people[n] || {})[f]).map((f) => [f, st.people[n][f]]))])), order: cast, show: true };
    const rule = autoRuleEntry('status', seed);
    rule.extentions.gongbang_module = { kind: 'status', data: { fields: st.fields, people: st.people } };
    return { name: `${main} · 인물 상태판`, description: '채팅 화면 맨 아래 답에 인물 상태 카드를 띄우고, 이야기 중 바뀌면 알아서 고쳐요', trigger: [autoTrigger('status', seed)], lorebook: [rule] };
  }
  if (kind === 'tier') {
    const t = tiersOf(b);
    const tcast = tierCast(b);
    const ranked = t.rows.map((r) => ({ r, names: tcast.filter((n) => t.items[n] && t.items[n].tier === r.name) })).filter((x) => x.names.length);
    if (!ranked.length) throw new Error('티어에 올린 인물이 없어요');
    const lines = ranked.map((x) => `${tierRowLabel(x.r)}: ` + x.names.map((n) => `${nm(n)}${t.items[n].note ? `(${t.items[n].note})` : ''}`).join(', '));
    for (const c of t.more) {
      const rk = c.rows.map((r) => ({ r, names: tcast.filter((n) => c.items[n] && c.items[n].tier === r.name) })).filter((x) => x.names.length);
      if (rk.length) lines.push('', `${c.title} (위가 더 높음):`, ...rk.map((x) => `${tierRowLabel(x.r)}: ` + x.names.map((n) => `${nm(n)}${c.items[n].note ? `(${c.items[n].note})` : ''}`).join(', ')));
    }
    const seed = { title: t.title, rows: t.rows.map((r) => r.name), items: Object.fromEntries(Object.entries(t.items).filter(([n, v]) => v && v.tier)) };
    return {
      name: `${main} · ${t.title} 티어표`,
      description: `공방 봇 만들기에서 만든 ${t.title} 티어표 (위가 높음, 같은 줄은 동급)`,
      ...(auto ? { trigger: [autoTrigger('tier', seed)] } : {}),
      lorebook: [...(auto ? [autoRuleEntry('tier', seed)] : []), entry(`[티어] ${t.title} 순위`, [t.title, '티어', '순위', ...ranked.flatMap((x) => x.names).filter((n) => n !== main)], `${t.title} 순위 (위가 더 높음, 같은 줄은 동급. 이야기에서 이 순서를 지켜):\n${lines.join('\n')}`, { gongbang_module: { kind: 'tier', data: t } })],
    };
  }
  const t = itemsOf(b);
  if (!t.list.length) throw new Error('도감에 아이템이 없어요');
  const sorted = t.list.filter((it) => !it.auto).sort((x, y) => gradeIdx(t, y.grade) - gradeIdx(t, x.grade));
  const seed = { grades: t.grades.map((g) => g.name), list: sorted.map((it) => ({ name: it.name, type: itemType(it), grade: it.grade, owner: it.owner || '', origin: it.origin || '', history: it.history || [], effect: it.effect || '', alias: it.alias || [] })) };
  return {
    name: `${main} · 도감`,
    description: `공방 봇 만들기에서 만든 도감(아이템·장비·스킬) ${t.list.length}개`,
    ...(auto ? { trigger: [autoTrigger('items', seed)] } : {}),
    lorebook: [
      ...(auto ? [autoRuleEntry('items', seed)] : []),
      entry('[도감] 목록', ['도감', '아이템', '장비', '스킬', '보물', '기술'], '도감 (아이템·장비·스킬, 높은 등급부터):\n' + sorted.map((it) => `- ${it.name} [${itemType(it)}·${it.grade}] ${isSkill(it) ? '익힌 사람' : '주인'}: ${splitNames(it.owner).map(nm).join(', ') || '없음'}`).join('\n'), { gongbang_module: { kind: 'items', grades: t.grades } }),
      ...sorted.map((it) => entry(`[${itemType(it)}] ${it.name}`, [it.name, ...(it.alias || [])], itemText(it, main), { gongbang_item: { ...it } })),
    ],
  };
}
// 📦 묶음: 도감·티어·세력·상태판을 모듈 파일 하나로
function moduleBundleSheet() {
  const b = state.bot;
  const av = availableModules(b);
  if (!av.length) return toast('묶을 내용이 아직 없어요. 📦 도감·🏆 티어·🏛 세력·📋 상태판 중 하나를 먼저 채워 주세요', 6000);
  const picks = av.map((x) => ({ ...x, box: h('input', { type: 'checkbox', checked: true }) }));
  const close = sheet('📦 묶음 모듈로 내보내기',
    h('p', { class: 'hint' }, '고른 것을 리스 모듈 파일 하나로 묶어요. 리스(포켓리스)에서 설정 → 모듈 → 가져오기로 넣고 채팅에서 켜면, 어느 봇과 놀든 이 세계의 도감·티어·세력이 같이 따라와요.'),
    picks.map((x) => h('label', { class: 'chk', style: { margin: '6px 0' } }, x.box, ` ${x.label} · 로어북 ${x.mod.lorebook.length}개`)),
    h('button', { class: 'btn primary', style: { width: '100%', marginTop: '10px' }, onclick: async () => {
      const on = picks.filter((x) => x.box.checked);
      if (!on.length) return toast('하나 이상 골라 주세요');
      try {
        const main = b.name || '주인공';
        const mod = { name: `${main} · 묶음`, description: `공방 봇 만들기 묶음: ${on.map((x) => x.label).join(', ')}`, id: ((b.moduleIds ||= {}).bundle ||= crypto.randomUUID()), lorebook: on.flatMap((x) => x.mod.lorebook), trigger: on.flatMap((x) => x.mod.trigger || []) };
        if (!mod.trigger.length) delete mod.trigger;
        touch();
        const file = new File([await writeRisum(mod)], safeName(mod.name) + '.risum', { type: 'application/octet-stream' });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
          try { await navigator.share({ files: [file], title: mod.name }); close(); return; } catch (e) { if (e.name === 'AbortError') return; }
        }
        download(file, file.name); close(); toast('묶음 모듈 파일을 받았어요', 4000);
      } catch (e) { toast(e.message, 5000); }
    } }, '내보내기'));
}
function moduleOutSheet(kind) {
  const b = state.bot;
  let mod;
  try { mod = moduleFor(b, kind); } catch (e) { return toast(e.message, 5000); }
  const canAuto = kind === 'items' || kind === 'tier';
  const autoBox = h('input', { type: 'checkbox', checked: state.settings.moduleAuto !== false, onchange: (e) => { state.settings.moduleAuto = e.target.checked; saveSettings(); } });
  const what = kind !== 'tier' ? '아이템이 다른 사람 손에 넘어가거나, 새 아이템·스킬이 나오거나, 누가 스킬을 이어받으면' : '누군가의 순위가 바뀌면';
  const close = sheet('📦 리스 모듈로 내보내기',
    h('p', {}, `"${mod.name}" · 로어북 ${mod.lorebook.length}개`),
    h('p', { class: 'hint' }, '리스(포켓리스)에서 설정 → 모듈 → 가져오기로 넣고, 채팅에서 이 모듈을 켜면 이야기 내내 반영돼요. 다른 봇에선 ⋯ → 📦 리스 모듈 가져오기로 넣어요.'),
    canAuto && h('label', { class: 'check', style: { display: 'block', margin: '12px 0 4px', fontWeight: '600' } }, autoBox, ' 🔄 채팅하면서 자동으로 기록'),
    canAuto && h('p', { class: 'hint' }, `켜면 채팅 중에 ${what} 리스가 그 채팅의 로어북(채팅 로어북)에 "최신" 항목으로 알아서 적어요. AI를 따로 부르지 않아요. 새 채팅은 처음 내보낸 내용부터 다시 시작해요.`),
    h('label', { class: 'check', style: { display: 'block', margin: '12px 0 4px', fontWeight: '600' } }, h('input', { type: 'checkbox', checked: embedOn(b).includes(kind), onchange: (e) => setEmbed(b, kind, e.target.checked) }), ' 📲 봇 파일에도 넣기 (추천)'),
    h('p', { class: 'hint' }, '켜 두면 💾 저장·📲 리스로 보내기 파일에 이 기능이 같이 들어가요. 리스에서 봇만 가져오면 끝이라 모듈 파일은 안 받아도 돼요. 다른 봇에 쓰려면 아래 내보내기로 모듈 파일을 받으세요.'),
    h('button', { class: 'btn primary', style: { width: '100%' }, onclick: async () => {
      try {
        mod = moduleFor(b, kind, canAuto && autoBox.checked);
        const old = (b.moduleIds ||= {})[kind];
        mod.id = old || crypto.randomUUID();
        b.moduleIds[kind] = mod.id; touch();
        const bytes = await writeRisum(mod);
        const file = new File([bytes], safeName(mod.name) + '.risum', { type: 'application/octet-stream' });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
          try { await navigator.share({ files: [file], title: mod.name }); close(); return; } catch (e) { if (e.name === 'AbortError') return; }
        }
        download(file, file.name); close();
        toast('리스 모듈 파일을 받았어요', 4000);
      } catch (e) { toast(e.message, 5000); }
    } }, '내보내기'));
}
async function moduleInSheet() {
  const b = state.bot;
  const [f] = await pickFile('.risum,application/octet-stream');
  if (!f) return;
  let mod;
  try { mod = (await readRisum(new Uint8Array(await f.arrayBuffer()))).module; } catch (e) { return toast(e.message, 5000); }
  const lore = (mod.lorebook || []).filter((l) => l && l.mode !== 'folder');
  const tierEntry = lore.find((l) => l.extentions && l.extentions.gongbang_module && l.extentions.gongbang_module.kind === 'tier');
  const itemEntries = lore.filter((l) => l.extentions && l.extentions.gongbang_item);
  const gm = (k) => lore.find((l) => l.extentions && l.extentions.gongbang_module && l.extentions.gongbang_module.kind === k);
  const facEntry = gm('factions'), statEntry = gm('status');
  const ours = tierEntry || itemEntries.length || facEntry || statEntry;
  const close = sheet('📦 리스 모듈 가져오기',
    h('p', {}, `"${mod.name || f.name}" · 로어북 ${lore.length}개`),
    ours ? h('p', { class: 'hint' }, facEntry ? '공방에서 만든 세력·조직도예요. 이 봇의 세력을 이걸로 바꿔요.' : statEntry ? '공방에서 만든 인물 상태판이에요. 칸과 시작 상태를 이걸로 바꿔요.' : tierEntry ? '공방에서 만든 티어표예요. 이 봇의 티어표를 이걸로 바꿔요.' : `공방에서 만든 도감이에요. 이름이 같은 아이템은 바꾸고, 새 아이템은 더해요(${itemEntries.length}개).`)
      : h('p', { class: 'hint' }, '이 모듈의 로어북 항목을 이 봇 로어북에 더해요. 이름이 같은 항목은 내용을 바꿔요.'),
    h('button', { class: 'btn primary', style: { width: '100%' }, onclick: () => {
      snapshot();
      let n = 0;
      if (tierEntry) { b.tiers = structuredClone(tierEntry.extentions.gongbang_module.data); syncTierLore(b); n = 1; }
      if (facEntry) { const d = facEntry.extentions.gongbang_module.data || {}; const w = worldOf(b); w.factions = structuredClone(d.factions || []); w.frels = structuredClone(d.frels || []); syncFactionLore(b); n = w.factions.length; }
      if (statEntry) { const d = statEntry.extentions.gongbang_module.data || {}; const w = worldOf(b); if (Array.isArray(d.fields)) w.status.fields = d.fields; w.status.people = structuredClone(d.people || {}); n = 1; }
      if (itemEntries.length) {
        const t = itemsOf(b);
        const gm = lore.find((l) => l.extentions && l.extentions.gongbang_module && l.extentions.gongbang_module.kind === 'items');
        if (gm && Array.isArray(gm.extentions.gongbang_module.grades)) for (const g of gm.extentions.gongbang_module.grades) if (gradeIdx(t, g.name) < 0) t.grades.push(g);
        for (const l of itemEntries) {
          const it = { ...l.extentions.gongbang_item };
          const was = t.list.find((x) => x.name === it.name);
          if (was) Object.assign(was, it, { id: was.id }); else t.list.push({ ...it, id: it.id || crypto.randomUUID() });
          n++;
        }
        syncItemLore(b);
      }
      if (!ours) {
        for (const r of lore) {
          const l = loreFromRisu(r);
          l.id = crypto.randomUUID(); delete l.risu; l.folder = false;
          const same = b.lore.find((x) => !groupIdOf(x) && x.name && x.name === l.name);
          if (same) { same.keys = l.keys; same.content = l.content; } else b.lore.push(l);
          n++;
        }
      }
      touch(); close(); redraw();
      toast(`${n}개를 넣었어요`, 8000, ['되돌리기', undoNow]);
    } }, '이 봇에 넣기'));
}

// ---------- 🏛 세력 · 📜 연표 · 📍 장소 사전 · 📋 상태 (🗂 카드 안에서 보여요) ----------
// 저장: b.world = { factions:[{id,name,color,desc,ranks:[],members:[{name,rank}]}], frels:[{a,b,kind}], events:[{id,when,title,desc,who:[],place}],
//                   status:{fields:[], people:{이름:{칸:값}}}, toLore:{factions,events,places} }
const FREL = { 동맹: '#3aa26b', 적대: '#e0525a', 긴장: '#e59a3a', 중립: '#a7a3b8' };
const worldOf = (b) => {
  const w = (b.world ||= {});
  w.factions ||= [];
  w.frels ||= [];
  w.events ||= [];
  w.status ||= {};
  w.status.fields ||= ['부상', '위치', '소지품', '감정'];
  w.status.people ||= {};
  w.toLore ||= {};
  return w;
};
const paneHead = (title, ...btns) => h('div', {},
  h('div', { style: { fontSize: '18px', fontWeight: 800, marginBottom: '6px' } }, title),
  h('div', { class: 'row', style: { marginBottom: '8px', flexWrap: 'wrap', gap: '6px' } }, ...btns));
const loreToggle = (b, key, sync, msg) => h('label', { class: 'chk', style: { display: 'block', marginBottom: '10px' } },
  h('input', { type: 'checkbox', checked: !!worldOf(b).toLore[key], onchange: (e) => { worldOf(b).toLore[key] = e.target.checked; sync(b); touch(); toast(e.target.checked ? msg : '로어북에서 뺐어요', 6000); } }), ' 로어북과 연동');
// 사람 이름 칩 고르기 (cast 안에서)
function namePicker(list, cast) {
  const box = h('div', {});
  const draw = () => box.replaceChildren(
    h('div', { class: 'chips' }, list.length ? list.map((n, i) => h('span', { class: 'chipx' }, n, h('button', { onclick: () => { list.splice(i, 1); draw(); } }, '✕'))) : h('span', { class: 'hint' }, '없음')),
    h('select', { onchange: (e) => { if (e.target.value && !list.includes(e.target.value)) list.push(e.target.value); draw(); } }, h('option', { value: '' }, '+ 사람 더하기'), cast.filter((n) => !list.includes(n)).map((n) => h('option', { value: n }, n))));
  draw();
  return box;
}

// ----- 🏛 세력·조직도 -----
const FAC_LINE_RE = /\n*^\[소속·자동\].*$/m;
function syncFactionLore(b) {
  const w = worldOf(b);
  const on = !!w.toLore.factions;
  const main = b.name || '주인공';
  const nm = (n) => (n === main ? '{{char}}' : n);
  // 인물 로어북: "[소속·자동] 세력(계급)" 한 줄
  for (const l of b.lore) {
    if (groupIdOf(l) || kindOf(l) !== 'person' || !l.name) continue;
    let body = String(l.content || '').replace(FAC_LINE_RE, '');
    const mine = on ? w.factions.flatMap((f) => f.members.filter((m) => m.name === l.name).map((m) => `${f.name}${m.rank ? `(${m.rank})` : ''}`)) : [];
    if (mine.length) {
      const line = `[소속·자동] ${mine.join(', ')}`;
      const m = body.match(/\n*\[관계·자동\][\s\S]*$/);
      body = m ? body.slice(0, m.index) + `\n\n${line}` + m[0] : `${body}\n\n${line}`;
    }
    l.content = body;
  }
  // 세력마다 "[세력] 이름" 항목
  const keep = new Set(on ? w.factions.map((f) => f.id) : []);
  for (let i = b.lore.length - 1; i >= 0; i--) { const g = extOf(b.lore[i]).gongbang_faction; if (g && !keep.has(g)) b.lore.splice(i, 1); }
  if (!on) return;
  for (const f of w.factions) {
    let l = b.lore.find((x) => extOf(x).gongbang_faction === f.id);
    if (!l) { l = { ...newLore() }; l.ext.da_kind = 'setting'; l.ext.gongbang_faction = f.id; b.lore.push(l); }
    l.name = `[세력] ${f.name}`;
    l.keys = [f.name];
    l.content = factionText(b, f, nm);
  }
}
function factionText(b, f, nm = (n) => n) {
  const w = worldOf(b);
  const byRank = (f.ranks.length ? f.ranks : ['구성원']).map((r) => [r, f.members.filter((m) => (m.rank || '') === r || (!f.ranks.includes(m.rank) && r === f.ranks[f.ranks.length - 1]))]).filter(([, ms]) => ms.length);
  const rels = w.frels.filter((r) => r.a === f.name || r.b === f.name).map((r) => `${r.a === f.name ? r.b : r.a}(${r.kind})`);
  return [
    `${f.name} (세력)`,
    f.desc,
    f.ranks.length > 0 && `계급 (높은 순): ${f.ranks.join(' > ')}`,
    byRank.length > 0 && '구성원:\n' + byRank.map(([r, ms]) => `- ${r}: ${ms.map((m) => nm(m.name)).join(', ')}`).join('\n'),
    rels.length > 0 && `다른 세력: ${rels.join(', ')}`,
  ].filter(Boolean).join('\n');
}
function factionSheet(b, f) {
  const w = worldOf(b);
  const cur = f ? structuredClone(f) : { id: crypto.randomUUID(), name: '', color: COLORS[w.factions.length % COLORS.length], desc: '', ranks: ['우두머리', '간부', '구성원'], members: [] };
  const cast = castOf(b);
  const name = h('input', { type: 'text', value: cur.name, placeholder: '예) 청룡 길드, 황실' });
  const desc = h('textarea', { value: cur.desc, placeholder: '어떤 세력인지 한두 문장' });
  const ranks = h('input', { type: 'text', value: cur.ranks.join(', '), placeholder: '높은 순서대로, 쉼표로' });
  const mem = h('div', {});
  const drawMem = () => {
    const rs = ranks.value.split(',').map((x) => x.trim()).filter(Boolean);
    mem.replaceChildren(
      ...cur.members.map((m, i) => h('div', { class: 'row', style: { gap: '6px', marginBottom: '4px' } },
        h('b', { class: 'grow' }, m.name),
        h('select', { style: { width: 'auto' }, onchange: (e) => { m.rank = e.target.value; } }, rs.map((r) => h('option', { value: r, selected: r === m.rank }, r))),
        h('button', { class: 'btn small', onclick: () => { cur.members.splice(i, 1); drawMem(); } }, '✕'))),
      h('select', { onchange: (e) => { if (e.target.value) { cur.members.push({ name: e.target.value, rank: rs[rs.length - 1] || '' }); drawMem(); } } }, h('option', { value: '' }, '+ 구성원 더하기'), cast.filter((n) => !cur.members.some((m) => m.name === n)).map((n) => h('option', { value: n }, n))));
  };
  ranks.onchange = drawMem;
  drawMem();
  const others = w.factions.filter((x) => x.id !== cur.id);
  const relOf = (o) => (w.frels.find((r) => (r.a === (f ? f.name : '') && r.b === o.name) || (r.b === (f ? f.name : '') && r.a === o.name)) || {}).kind || '';
  const relSel = new Map(others.map((o) => [o, h('select', { style: { width: 'auto' } }, h('option', { value: '' }, '모름'), Object.keys(FREL).map((k) => h('option', { value: k, selected: relOf(o) === k }, k)))]));
  const close = sheet(f ? `🏛 ${f.name}` : '세력 추가',
    h('label', { class: 'f' }, '이름'), name,
    h('label', { class: 'f' }, '소개'), desc,
    h('label', { class: 'f' }, '계급', h('small', {}, ' · 높은 순서대로')), ranks,
    h('label', { class: 'f' }, '구성원'), mem,
    others.length > 0 && h('label', { class: 'f' }, '다른 세력과 사이'),
    others.map((o) => h('div', { class: 'row', style: { marginBottom: '4px' } }, h('span', { class: 'grow' }, o.name), relSel.get(o))),
    h('div', { class: 'row', style: { marginTop: '12px' } },
      f && h('button', { class: 'btn small danger', onclick: () => { if (!confirm('이 세력을 지울까요?')) return; w.factions.splice(w.factions.indexOf(f), 1); w.frels = w.frels.filter((r) => r.a !== f.name && r.b !== f.name); syncFactionLore(b); touch(); close(); redraw(); } }, '지우기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: () => {
        const nn = name.value.trim();
        if (!nn) return toast('이름을 적어 주세요');
        const old = f ? f.name : null;
        Object.assign(cur, { name: nn, desc: desc.value.trim(), ranks: ranks.value.split(',').map((x) => x.trim()).filter(Boolean) });
        if (f) Object.assign(f, cur); else w.factions.push(cur);
        // 세력 사이 다시 적기
        w.frels = w.frels.filter((r) => r.a !== old && r.b !== old && r.a !== nn && r.b !== nn);
        for (const [o, sel] of relSel) if (sel.value) w.frels.push({ a: nn, b: o.name, kind: sel.value });
        syncFactionLore(b); touch(); close(); redraw();
      } }, '저장')));
}
function factionMap(w, b) {
  const fs = w.factions;
  if (fs.length < 2) return null;
  // 이름은 자르지 않고, 길면 두 줄로 나눠요 ("열쇠지기 / (숨겨진)")
  const lines = (n) => {
    n = String(n);
    if (n.length <= 7) return [n];
    const mid = n.length / 2;
    const cuts = [...n.matchAll(/[\s(]/g)].map((m) => m.index).filter((i) => i > 1 && i < n.length - 1);
    const at = cuts.sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid))[0];
    const two = at != null ? [n.slice(0, at).trim(), n.slice(at).trim()] : [n.slice(0, Math.ceil(mid)), n.slice(Math.ceil(mid))];
    return two.filter(Boolean);
  };
  const box = new Map(fs.map((f) => { const ls = lines(f.name); const wd = Math.max(80, Math.max(...ls.map((x) => [...x].length)) * 13 + 26); return [f.name, { ls, w: wd, h: ls.length > 1 ? 44 : 32 }]; }));
  const R = fs.length > 2 ? 118 : 125, RX = R * 1.25, cx = 0, cy = 0;
  const pos = new Map(fs.map((f, i) => [f.name, fs.length === 2 ? [(i ? 1 : -1) * RX * 0.8, 0] : [cx + RX * Math.cos((2 * Math.PI * i) / fs.length - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / fs.length - Math.PI / 2)]]));
  const NS = 'http://www.w3.org/2000/svg';
  const el = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (txt != null) e.textContent = txt; return e; };
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const f of fs) { const [x, y] = pos.get(f.name), bx = box.get(f.name); x0 = Math.min(x0, x - bx.w / 2); x1 = Math.max(x1, x + bx.w / 2); y0 = Math.min(y0, y - bx.h / 2); y1 = Math.max(y1, y + bx.h / 2); }
  const svg = el('svg', { class: 'fmap', viewBox: `${x0 - 12} ${y0 - 14} ${x1 - x0 + 24} ${y1 - y0 + 28}`, width: '100%', style: 'max-width:520px;display:block;margin:0 auto 6px' });
  const linked = new Set(w.frels.flatMap((r) => [r.a, r.b]));
  for (const r of w.frels) {
    const p = pos.get(r.a), q = pos.get(r.b);
    if (!p || !q) continue;
    svg.append(el('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: FREL[r.kind] || '#bbb', 'stroke-width': 3, ...(r.kind === '긴장' ? { 'stroke-dasharray': '6 5' } : {}) }));
  }
  for (const r of w.frels) {
    const p = pos.get(r.a), q = pos.get(r.b);
    if (!p || !q) continue;
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    svg.append(el('rect', { class: 'flab', x: mx - 20, y: my - 10, width: 40, height: 20, rx: 10, fill: '#fff', stroke: FREL[r.kind] || '#bbb' }));
    svg.append(el('text', { x: mx, y: my + 4, 'text-anchor': 'middle', 'font-size': 11, fill: FREL[r.kind] || '#666', 'font-weight': 700 }, r.kind));
  }
  for (const f of fs) {
    const [x, y] = pos.get(f.name), bx = box.get(f.name), lone = !linked.has(f.name);
    const g = el('g', { style: 'cursor:pointer' });
    g.append(el('rect', { x: x - bx.w / 2, y: y - bx.h / 2, width: bx.w, height: bx.h, rx: 16, style: 'fill:var(--paper,#fff)' }));
    g.append(el('rect', { x: x - bx.w / 2, y: y - bx.h / 2, width: bx.w, height: bx.h, rx: 16, fill: f.color + '33', stroke: f.color, 'stroke-width': 2, ...(lone ? { 'stroke-dasharray': '4 4' } : {}) }));
    bx.ls.forEach((t, i) => g.append(el('text', { class: 'fname', x, y: y + 4 + (i - (bx.ls.length - 1) / 2) * 15, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 700, fill: '#2e2a40' }, t)));
    if (b) g.addEventListener('click', () => factionSheet(b, f));
    svg.append(g);
  }
  return svg;
}
function factionsPane() {
  const b = state.bot;
  const w = worldOf(b);
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 설정에서 찾기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try {
      const cast = castOf(b);
      const j = await ai.chatJson(state.settings, ai.FACTIONS_SYSTEM, `인물: ${cast.join(', ')}\n이미 있는 세력: ${w.factions.map((f) => f.name).join(', ') || '없음'}\n\n봇 설정:\n${fullContext(b, 40000).text}`, { maxTokens: 5000 });
      const have = new Set(w.factions.map((f) => f.name));
      const got = (j.factions || []).filter((f) => f && f.name && !have.has(f.name)).map((f, i) => {
        const ranks = (Array.isArray(f.ranks) ? f.ranks : []).map(String).filter(Boolean);
        return { id: crypto.randomUUID(), name: String(f.name), color: COLORS[(w.factions.length + i) % COLORS.length], desc: String(f.desc || ''), ranks, members: (Array.isArray(f.members) ? f.members : []).filter((m) => m && cast.includes(m.name)).map((m) => ({ name: m.name, rank: ranks.includes(m.rank) ? m.rank : ranks[ranks.length - 1] || '' })) };
      });
      if (!got.length) throw new Error('새 세력을 못 찾았어요');
      snapshot();
      w.factions.push(...got);
      const names = new Set(w.factions.map((f) => f.name));
      const pair = (r) => [r.a, r.b].sort().join('|');
      const haveRel = new Set(w.frels.map(pair));
      for (const r of j.relations || []) if (r && names.has(r.a) && names.has(r.b) && r.a !== r.b && FREL[r.kind] && !haveRel.has(pair(r))) { w.frels.push({ a: r.a, b: r.b, kind: r.kind }); haveRel.add(pair(r)); }
      syncFactionLore(b); touch(); redraw();
      toast(`세력 ${got.length}개를 찾았어요`, 8000, ['되돌리기', undoNow]);
    } catch (e) { toast(e.message, 6000); busy(aiBtn, false, '✨ 설정에서 찾기'); }
  };
  const map = factionMap(w, b);
  const lone = w.factions.length > 1 ? w.factions.filter((f) => !w.frels.some((r) => r.a === f.name || r.b === f.name)) : [];
  return h('div', {},
    paneHead(`🏛 세력 ${w.factions.length}`, h('button', { class: 'btn small primary', onclick: () => factionSheet(b, null) }, '+ 추가'), aiBtn, w.factions.length ? h('button', { class: 'btn small', onclick: () => moduleOutSheet('factions') }, '📦 리스 모듈로') : null),
    loreToggle(b, 'factions', syncFactionLore, '세력마다 "[세력] 이름" 항목이 생기고, 인물 로어북엔 "[소속·자동]" 한 줄이 들어가요'),
    map,
    map && h('div', { class: 'row', style: { justifyContent: 'center', gap: '10px', marginBottom: '10px', fontSize: '12px' } }, Object.entries(FREL).map(([k, c]) => h('span', { style: { fontWeight: 700 } }, h('span', { style: { color: c } }, '● '), k))),
    lone.length > 0 && h('p', { class: 'hint', style: { textAlign: 'center' } }, `점선 칸(${lone.map((f) => f.name).join(', ')})은 아직 다른 세력과 사이가 없어요. 눌러서 정할 수 있어요.`),
    w.factions.length ? h('div', { class: 'items' }, w.factions.map((f) => {
      const rs = f.ranks.length ? f.ranks : [''];
      const rels = w.frels.filter((r) => r.a === f.name || r.b === f.name);
      return h('div', { class: 'icard', style: { borderColor: f.color }, onclick: () => factionSheet(b, f) },
        h('div', { class: 'row' }, h('span', { class: 'gdot', style: { background: f.color } }), h('b', { class: 'grow iname' }, f.name), h('span', { class: 'hint' }, `${f.members.length}명`)),
        f.desc && h('div', { class: 'hint' }, clip(f.desc, 90)),
        h('div', { class: 'org' }, rs.map((r, i) => {
          const ms = f.members.filter((m) => m.rank === r || (i === rs.length - 1 && !rs.includes(m.rank)));
          return ms.length ? h('div', { class: 'orow' }, r && h('span', { class: 'orank' }, r), ms.map((m) => h('span', { class: 'oname' }, m.name))) : null;
        })),
        rels.length > 0 && h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } }, rels.map((r) => h('span', { class: 'flag', style: { borderColor: FREL[r.kind] } }, h('span', { style: { color: FREL[r.kind] } }, '● '), `${r.kind} · ${r.a === f.name ? r.b : r.a}`))));
    })) : h('p', { class: 'hint' }, '나라·가문·길드 같은 세력을 + 추가로 넣거나 ✨ 설정에서 찾기를 눌러 보세요. 구성원·계급·동맹/적대가 그림으로 보여요.'));
}

// 🗂 카드 → 🏛 세력 칩 안: 세력 관리 + (세력 묶음에 넣어 둔 로어북 항목들)
function factionCat(extra, tilesOf) {
  return h('div', {}, factionsPane(), extra.length > 0 && h('div', { style: { marginTop: '14px' } }, h('div', { class: 'pf-h' }, `세력 묶음의 로어북 항목 ${extra.length}`), tilesOf(extra)));
}

// ----- 📜 세계 연표 -----
function syncEventLore(b) {
  const w = worldOf(b);
  const i = b.lore.findIndex((l) => extOf(l).gongbang_events);
  if (!w.toLore.events || !w.events.length) { if (i >= 0) b.lore.splice(i, 1); return; }
  const l = i >= 0 ? b.lore[i] : (() => { const n = { ...newLore(), name: '📜 세계 연표' }; n.ext.da_kind = 'setting'; n.ext.gongbang_events = true; b.lore.push(n); return n; })();
  l.keys = ['연표', '역사', '과거', '옛날', ...w.events.map((e) => e.title).filter(Boolean)];
  l.content = '세계 연표 (오래된 순서, 이 순서와 시기를 지켜):\n' + w.events.map((e) => `- ${e.when ? e.when + ': ' : ''}${e.title}${e.desc ? ' — ' + e.desc : ''}${(e.who || []).length ? ` (${e.who.join(', ')})` : ''}${e.place ? ` @${e.place}` : ''}`).join('\n');
}
function eventSheet(b, ev) {
  const w = worldOf(b);
  const cur = ev ? structuredClone(ev) : { id: crypto.randomUUID(), when: '', title: '', desc: '', who: [], place: '' };
  const when = h('input', { type: 'text', value: cur.when, placeholder: '예) 300년 전, 작년 겨울, 이야기 시작' });
  const title = h('input', { type: 'text', value: cur.title, placeholder: '예) 대마법사 전쟁' });
  const desc = h('textarea', { value: cur.desc, placeholder: '무슨 일이 있었는지' });
  const place = h('input', { type: 'text', value: cur.place, list: 'placelist', placeholder: '없으면 비워요' });
  const close = sheet(ev ? '📜 사건' : '사건 추가',
    h('label', { class: 'f' }, '언제'), when,
    h('label', { class: 'f' }, '사건'), title,
    h('label', { class: 'f' }, '내용'), desc,
    h('label', { class: 'f' }, '관련 인물'), namePicker(cur.who, castOf(b)),
    h('label', { class: 'f' }, '장소'), place, h('datalist', { id: 'placelist' }, b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'place' && l.name).map((l) => h('option', { value: l.name }))),
    h('div', { class: 'row', style: { marginTop: '12px' } },
      ev && h('button', { class: 'btn small danger', onclick: () => { if (!confirm('이 사건을 지울까요?')) return; w.events.splice(w.events.indexOf(ev), 1); syncEventLore(b); touch(); close(); redraw(); } }, '지우기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: () => {
        if (!title.value.trim()) return toast('사건 이름을 적어 주세요');
        Object.assign(cur, { when: when.value.trim(), title: title.value.trim(), desc: desc.value.trim(), place: place.value.trim() });
        if (ev) Object.assign(ev, cur); else w.events.push(cur);
        syncEventLore(b); touch(); close(); redraw();
      } }, '저장')));
}
function eventCheckSheet(b, btn) {
  const w = worldOf(b);
  if (w.events.length < 2) return toast('사건이 두 개 이상 있어야 점검할 수 있어요');
  busy(btn, true);
  (async () => {
    try {
      const tl = w.events.map((e, i) => `${i + 1}. [${e.when || '?'}] ${e.title}: ${e.desc}${(e.who || []).length ? ` (인물: ${e.who.join(', ')})` : ''}`).join('\n');
      const j = await ai.chatJson(state.settings, ai.TIMELINE_CHECK_SYSTEM, `연표:\n${tl}\n\n봇 설정:\n${fullContext(b, 30000).text}`, { maxTokens: 3000 });
      const issues = (j.issues || []).filter((x) => x && x.problem);
      sheet('🔍 연표 점검',
        issues.length ? h('div', { class: 'menu' }, issues.map((x) => {
          const ev = w.events.find((e) => e.title === x.event);
          return h('button', { onclick: ev ? () => eventSheet(b, ev) : null }, h('b', {}, (x.event ? x.event + ' · ' : '') + x.problem), h('small', {}, '고치는 법: ' + (x.fix || '')));
        })) : h('p', {}, '✅ 앞뒤가 안 맞는 곳을 못 찾았어요.'));
    } catch (e) { toast(e.message, 6000); }
    busy(btn, false, '🔍 앞뒤 점검');
  })();
}
function eventsPane() {
  const b = state.bot;
  const w = worldOf(b);
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 설정에서 뽑기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try {
      const cast = castOf(b);
      const j = await ai.chatJson(state.settings, ai.TIMELINE_SYSTEM, `인물: ${cast.join(', ')}\n이미 있는 사건: ${w.events.map((e) => e.title).join(', ') || '없음'}\n\n봇 설정:\n${fullContext(b, 40000).text}`, { maxTokens: 5000 });
      const have = new Set(w.events.map((e) => e.title));
      const got = (j.events || []).filter((e) => e && e.title && !have.has(e.title)).map((e) => ({ id: crypto.randomUUID(), when: String(e.when || ''), title: String(e.title), desc: String(e.desc || ''), who: (Array.isArray(e.who) ? e.who : []).filter((n) => cast.includes(n)), place: String(e.place || '') }));
      if (!got.length) throw new Error('새 사건을 못 찾았어요');
      snapshot();
      w.events.push(...got); syncEventLore(b); touch(); redraw();
      toast(`사건 ${got.length}개를 넣었어요. 순서는 ↑↓로 고쳐요`, 8000, ['되돌리기', undoNow]);
    } catch (e) { toast(e.message, 6000); busy(aiBtn, false, '✨ 설정에서 뽑기'); }
  };
  const chk = h('button', { class: 'btn small' }, '🔍 앞뒤 점검');
  chk.onclick = () => eventCheckSheet(b, chk);
  const move = (i, d) => (e) => { e.stopPropagation(); const j = i + d; if (j < 0 || j >= w.events.length) return; [w.events[i], w.events[j]] = [w.events[j], w.events[i]]; syncEventLore(b); touch(); redraw(); };
  return h('div', {},
    paneHead(`📜 연표 ${w.events.length}`, h('button', { class: 'btn small primary', onclick: () => eventSheet(b, null) }, '+ 추가'), aiBtn, chk),
    loreToggle(b, 'events', syncEventLore, '"📜 세계 연표" 항목이 생겨요. 역사·과거 이야기나 사건 이름이 나오면 켜져요'),
    w.events.length ? h('div', { class: 'tline' }, w.events.map((e, i) => h('div', { class: 'tev', onclick: () => eventSheet(b, e) },
      h('div', { class: 'twhen' }, cw(e.when) || '언제?'),
      h('div', { class: 'tbody' },
        h('div', { class: 'row' }, h('b', { class: 'grow' }, e.title), h('button', { class: 'btn small', onclick: move(i, -1), 'aria-label': '위로' }, '↑'), h('button', { class: 'btn small', onclick: move(i, 1), 'aria-label': '아래로' }, '↓')),
        e.desc && h('div', {}, e.desc),
        ((e.who || []).length || e.place) && h('div', { class: 'hint' }, [(e.who || []).join(', '), e.place && '📍 ' + e.place].filter(Boolean).join(' · ')))))) : h('p', { class: 'hint' }, '과거부터 지금까지의 사건을 + 추가로 넣거나 ✨ 설정에서 뽑기를 눌러 보세요. 다 넣으면 🔍 앞뒤 점검으로 어긋난 곳을 찾아요.'));
}

// ----- 📍 장소 사전 -----
const PLACE_RE = /\n*\[장소·자동\][\s\S]*?(?=\n*\[관계·자동\]|$)/;
const placeDict = (l) => { const p = placeOf(l); p.residents ||= []; p.secrets ||= []; p.mood ||= ''; return p; };
function syncPlaceLore(b) {
  const on = !!worldOf(b).toLore.places;
  for (const l of b.lore) {
    if (groupIdOf(l) || kindOf(l) !== 'place') continue;
    let body = String(l.content || '').replace(PLACE_RE, '');
    const p = placeDict(l);
    const parts = on ? [p.mood && `분위기: ${p.mood}`, p.residents.length > 0 && `사는 인물: ${p.residents.join(', ')}`, p.secrets.length > 0 && '숨은 이벤트 (조건이 맞을 때만 드러내고, 미리 말하지 마):\n' + p.secrets.map((s) => `- ${s.when ? s.when + ' → ' : ''}${s.what}`).join('\n')].filter(Boolean) : [];
    if (parts.length) {
      const block = `[장소·자동]\n${parts.join('\n')}`;
      const m = body.match(/\n*\[관계·자동\][\s\S]*$/);
      body = m ? body.slice(0, m.index) + `\n\n${block}` + m[0] : `${body}\n\n${block}`;
    }
    l.content = body;
  }
}
function placeDictSheet(b, l) {
  const isNew = !l;
  if (isNew) { l = { ...newLore() }; l.ext.da_kind = 'place'; }
  const p = placeDict(l);
  const cur = { residents: [...p.residents], secrets: p.secrets.map((s) => ({ ...s })) };
  const name = h('input', { type: 'text', value: l.name, placeholder: '예) 은방울 여관' });
  const content = h('textarea', { value: String(l.content || '').replace(PLACE_RE, '').replace(/\n*\[관계·자동\][\s\S]*$/, ''), placeholder: '어떤 곳인지' });
  const mood = h('textarea', { value: p.mood, placeholder: '빛·소리·냄새 같은 분위기 한두 문장' });
  const sec = h('div', {});
  const drawSec = () => sec.replaceChildren(
    ...cur.secrets.map((s, i) => h('div', { class: 'card', style: { marginBottom: '6px' } },
      h('input', { type: 'text', value: s.when, placeholder: '언제 드러나나요? 예) 밤에 지하실을 조사하면', oninput: (e) => { s.when = e.target.value; } }),
      h('div', { class: 'row', style: { gap: '6px', marginTop: '4px' } }, h('input', { type: 'text', class: 'grow', value: s.what, placeholder: '무슨 일이 일어나나요?', oninput: (e) => { s.what = e.target.value; } }), h('button', { class: 'btn small', onclick: () => { cur.secrets.splice(i, 1); drawSec(); } }, '✕')))),
    h('button', { class: 'btn small', onclick: () => { cur.secrets.push({ when: '', what: '' }); drawSec(); } }, '+ 숨은 이벤트'));
  drawSec();
  const close = sheet(isNew ? '장소 추가' : `📍 ${l.name}`,
    h('label', { class: 'f' }, '이름'), name,
    h('label', { class: 'f' }, '설명'), content,
    h('label', { class: 'f' }, '분위기'), mood,
    h('label', { class: 'f' }, '사는·자주 있는 인물'), namePicker(cur.residents, castOf(b)),
    h('label', { class: 'f' }, '숨은 이벤트', h('small', {}, ' · 조건이 맞을 때만 이야기에 나와요')), sec,
    h('div', { class: 'row', style: { marginTop: '12px' } },
      !isNew && h('button', { class: 'btn small', onclick: () => { close(); loreSheet(l); } }, '로어북 항목 열기'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: () => {
        if (!name.value.trim()) return toast('이름을 적어 주세요');
        const tail = String(l.content || '').match(/\n*\[관계·자동\][\s\S]*$/);
        l.name = name.value.trim();
        if (!l.keys.length) l.keys = [l.name];
        l.content = content.value.trim() + (tail ? tail[0] : '');
        Object.assign(p, { mood: mood.value.trim(), residents: cur.residents, secrets: cur.secrets.filter((s) => s.what.trim()) });
        if (isNew) b.lore.push(l);
        syncPlaceLore(b); syncStoryRules(b); touch(); close(); redraw();
      } }, '저장')));
}
function placesPane() {
  const b = state.bot;
  const places = b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'place');
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 비어 있는 곳 채우기');
  aiBtn.onclick = async () => {
    const todo = places.filter((l) => l.name && !placeDict(l).mood);
    if (!todo.length) return toast(places.length ? '다 채워져 있어요' : '장소가 없어요. + 추가로 넣어 주세요');
    busy(aiBtn, true);
    try {
      const cast = castOf(b);
      const j = await ai.chatJson(state.settings, ai.PLACES_SYSTEM, `인물: ${cast.join(', ')}\n채울 장소: ${todo.map((l) => l.name).join(', ')}\n\n봇 설정:\n${fullContext(b, 40000).text}`, { maxTokens: 6000 });
      snapshot();
      let n = 0;
      for (const x of j.places || []) {
        const l = todo.find((y) => y.name === x.name);
        if (!l) continue;
        const p = placeDict(l);
        p.mood = String(x.mood || '');
        p.residents = (Array.isArray(x.residents) ? x.residents : []).filter((r) => cast.includes(r));
        p.secrets = (Array.isArray(x.secrets) ? x.secrets : []).filter((s) => s && s.what).map((s) => ({ when: String(s.when || ''), what: String(s.what) }));
        n++;
      }
      if (!n) throw new Error('채운 장소가 없어요');
      syncPlaceLore(b); touch(); redraw();
      toast(`장소 ${n}곳을 채웠어요`, 8000, ['되돌리기', undoNow]);
    } catch (e) { toast(e.message, 6000); busy(aiBtn, false, '✨ 비어 있는 곳 채우기'); }
  };
  return h('div', {},
    paneHead(`📍 장소 ${places.length}`, h('button', { class: 'btn small primary', onclick: () => placeDictSheet(b, null) }, '+ 추가'), aiBtn),
    loreToggle(b, 'places', syncPlaceLore, '장소 로어북 끝에 "[장소·자동]" 칸으로 분위기·사는 인물·숨은 이벤트가 들어가요'),
    places.length ? h('div', { class: 'items' }, places.map((l) => {
      const p = placeDict(l);
      return h('div', { class: 'icard', style: { borderColor: '#9fd8c2' }, onclick: () => placeDictSheet(b, l) },
        h('div', { class: 'row' }, h('span', { class: 'itype' }, '📍'), h('b', { class: 'grow iname' }, l.name || '(이름 없음)')),
        p.mood ? h('div', {}, clip(p.mood, 90)) : h('div', { class: 'hint' }, '분위기 비어 있음'),
        p.residents.length > 0 && h('div', { class: 'iown' }, '사는 인물: ', h('b', {}, p.residents.join(', '))),
        p.secrets.length > 0 && h('div', { class: 'ilin' }, `🔒 숨은 이벤트 ${p.secrets.length}개`));
    })) : h('p', { class: 'hint' }, '장소를 + 추가로 넣어 보세요. 로어북에서 종류가 "장소"인 항목이 여기 모여요.'));
}

// ----- 📋 인물 상태판 (리스 채팅 화면에 카드로) -----
function statusPane() {
  const b = state.bot;
  const st = worldOf(b).status;
  const cast = castOf(b);
  const fields = h('input', { type: 'text', value: st.fields.join(', '), onchange: (e) => { st.fields = e.target.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8); touch(); redraw(); } });
  const aiBtn = h('button', { class: 'btn small ai' }, '✨ 시작 상태 채우기');
  aiBtn.onclick = async () => {
    busy(aiBtn, true);
    try {
      const j = await ai.chatJson(state.settings, ai.STATUS_SYSTEM, `칸: ${st.fields.join(', ')}\n인물: ${cast.join(', ')}\n\n봇 설정:\n${fullContext(b, 30000).text}`, { maxTokens: 3000 });
      snapshot();
      for (const [who, vals] of Object.entries(j.status || {})) {
        if (!cast.includes(who) || !vals || typeof vals !== 'object') continue;
        const cur = (st.people[who] ||= {});
        for (const f of st.fields) if (typeof vals[f] === 'string') cur[f] = vals[f];
      }
      touch(); redraw();
      toast('시작 상태를 채웠어요', 8000, ['되돌리기', undoNow]);
    } catch (e) { toast(e.message, 6000); busy(aiBtn, false, '✨ 시작 상태 채우기'); }
  };
  return h('div', {},
    paneHead('📋 인물 상태판', aiBtn, h('button', { class: 'btn small primary', onclick: () => moduleOutSheet('status') }, '📦 리스 모듈로')),
    h('p', { class: 'hint' }, '리스 모듈로 넣으면 채팅 화면 맨 아래 답에 상태 카드가 붙고, 이야기 중 다치거나 자리를 옮기면 알아서 바뀌어요. 여기 적은 건 이야기 시작 상태예요.'),
    h('label', { class: 'f' }, '칸', h('small', {}, ' · 쉼표로, 8개까지')), fields,
    h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px', marginTop: '6px' } }, h('span', { class: 'hint' }, '장르 칸:'),
      GENRES.map((g) => h('button', { class: 'btn small', onclick: () => { const tmp = { world: { status: {} } }; worldOf(tmp); g.setup(tmp); st.fields = worldOf(tmp).status.fields; touch(); redraw(); } }, g.label))),
    h('div', { class: 'items', style: { marginTop: '10px' } }, cast.map((who) => {
      const cur = st.people[who] || {};
      return h('div', { class: 'icard scard', style: { borderColor: '#c4b1ff', cursor: 'default' } },
        h('b', { class: 'iname' }, who),
        st.fields.map((f) => h('label', { class: 'sfield' }, h('span', { class: 'hint' }, f),
          h('input', { type: 'text', class: 'grow', value: cur[f] || '', placeholder: '-', oninput: (e) => { (st.people[who] ||= {})[f] = e.target.value; touch(); } }))));
    })));
}

// ---------- 🧮 토큰 계산기 ----------
// 정확한 값은 모델마다 달라요. 한글은 글자당 약 1토큰, 영어·숫자는 4글자당 약 1토큰으로 어림해요.
function estTokens(s) {
  s = String(s || '');
  const ko = (s.match(/[ㄱ-ㆎ가-힣]/g) || []).length;
  const rest = s.replace(/[ㄱ-ㆎ가-힣]/g, '').replace(/\s+/g, ' ').length;
  return Math.ceil(ko * 1.0 + rest / 4);
}
const TOK = { always: 4000, entry: 1500 };
function tokenReport(b) {
  const base = [['설명', b.description], ['성격 요약', b.personality], ['상황 설정', b.scenario], ['시스템 프롬프트', b.system_prompt], ['마지막 지시', b.post_history_instructions], ['대화 예시', b.mes_example]].map(([n, v]) => ({ name: n, tok: estTokens(v) })).filter((x) => x.tok);
  const lore = b.lore.filter((l) => !groupIdOf(l) && l.enabled !== false).map((l) => ({ l, name: l.name || '(이름 없음)', tok: estTokens(stripCbs(l.content)), always: isAlways(l) }));
  const baseTok = base.reduce((a, x) => a + x.tok, 0);
  const alwaysTok = lore.filter((x) => x.always).reduce((a, x) => a + x.tok, 0);
  const keyTok = lore.filter((x) => !x.always).reduce((a, x) => a + x.tok, 0);
  return { base, lore, baseTok, alwaysTok, keyTok, first: estTokens(b.first_mes) };
}
function tokenSheet() {
  const b = state.bot;
  const r = tokenReport(b);
  const every = r.baseTok + r.alwaysTok;
  const heavy = every > TOK.always;
  const top = [...r.lore].sort((x, y) => y.tok - x.tok).slice(0, 12);
  const max = Math.max(1, ...top.map((x) => x.tok));
  const shrink = (x) => async (e) => {
    const btn = e.target;
    busy(btn, true);
    try {
      const out = (await ai.chat(state.settings, ai.SHRINK_SYSTEM, x.l.content, { maxTokens: 6000 })).trim();
      if (!out) throw new Error('AI가 빈 답을 줬어요');
      const before = x.l.content;
      x.l.content = out; touch(); closeS(); tokenSheet();
      toast(`"${x.name}" ${x.tok} → ${estTokens(out)}토큰`, 8000, ['되돌리기', () => { x.l.content = before; touch(); redraw(); }]);
    } catch (err) { toast(err.message, 6000); busy(btn, false, '✨ 줄이기'); }
  };
  const closeS = sheet('🧮 토큰 계산기',
    h('div', { class: 'tokbig' + (heavy ? ' warn' : '') }, h('small', {}, '매번 들어가는 양'), h('b', {}, `약 ${every.toLocaleString()} 토큰`)),
    h('p', { class: 'hint' }, heavy ? `⚠️ 무거워요. ${TOK.always.toLocaleString()}토큰 아래로 줄이면 답이 빨라지고 비용도 줄어요. "언제나 활성화" 항목을 키로 켜지게 바꾸거나 긴 항목을 줄여 보세요.` : '✅ 적당해요.'),
    h('div', { class: 'menu' },
      h('div', { class: 'row' }, h('span', { class: 'grow' }, '봇 설정 (설명·성격·상황 등)'), h('b', {}, r.baseTok.toLocaleString())),
      h('div', { class: 'row' }, h('span', { class: 'grow' }, `언제나 켜진 로어북 ${r.lore.filter((x) => x.always).length}개`), h('b', {}, r.alwaysTok.toLocaleString())),
      h('div', { class: 'row' }, h('span', { class: 'grow' }, `키로 켜지는 로어북 ${r.lore.filter((x) => !x.always).length}개 (다 켜지면)`), h('b', { class: 'hint' }, r.keyTok.toLocaleString())),
      h('div', { class: 'row' }, h('span', { class: 'grow' }, '첫 메시지'), h('b', { class: 'hint' }, r.first.toLocaleString()))),
    h('label', { class: 'f' }, '무거운 로어북'),
    top.length ? top.map((x) => h('div', { class: 'tokrow' },
      h('div', { class: 'row' }, h('span', { class: 'grow', style: { cursor: 'pointer' }, onclick: () => { closeS(); loreSheet(x.l); } }, `${x.always ? '📌 ' : ''}${x.name}`), h('b', { class: x.tok > TOK.entry ? 'warnc' : '' }, x.tok.toLocaleString()),
        x.tok > 300 && h('button', { class: 'btn small ai', onclick: shrink(x) }, '✨ 줄이기')),
      h('div', { class: 'tokbar' }, h('i', { style: { width: (x.tok / max) * 100 + '%', background: x.tok > TOK.entry ? '#e0525a' : x.always ? '#8e7dff' : '#c9c3e6' } })))) : h('p', { class: 'hint' }, '로어북이 없어요.'),
    h('p', { class: 'hint', style: { marginTop: '10px' } }, '📌 = 언제나 켜짐. 숫자는 어림값이에요(한글 1글자 ≈ 1토큰). 빨간 막대는 한 항목이 너무 길어요 — 나누거나 줄여 보세요.'));
}

// ---------- 🎨 새로 생기면 공방에서 그림 자동 ----------
// 그림을 그릴 수 있는 상태인가: 런팟 공방 주소가 있거나, 이 봇이 NAI 엔진이고 토큰이 있을 때
const isNaiBot = (b) => gb.forBot(state.settings, b || state.bot).imageEngine === 'nai';
const imgReady = (b) => !!state.settings.podUrl || isNaiBot(b);
const autoDrawOn = (b) => !!state.settings.autoDraw && imgReady(b);
async function autoDrawItem(b, it, extra = {}) {
  if (!autoDrawOn(b) && !(extra.force && imgReady(b))) return;
  const prevLook = it.look;
  try {
    if (extra.replaceAll) it.look = null; // 태그를 설명에 맞게 새로 뽑아요 (실패하면 옛 태그로 돌려놔요)
    let tags = it.look && it.look.appearance;
    if (!tags) {
      const j = await ai.chatJson(state.settings, ai.ITEM_LOOK_SYSTEM, `${itemType(it)}: ${it.name}\n효과: ${it.effect || ''}\n설명: ${it.desc || ''}`, { maxTokens: 600 });
      tags = String(j.tags || '').trim();
      if (!tags) { it.look = prevLook; return; }
      it.look = { appearance: tags, outfits: [{ name: '기본', tags: '' }] };
      touch();
    }
    const scene = { name: '그림', prompt: isSkill(it) ? 'no humans, magic, glowing, dynamic effect, simple background' : 'no humans, object focus, still life, detailed, simple background' };
    const r = await gb.startJob(gb.forBot(state.settings, b), { character: it.name, look: it.look, outfit: '기본', scenes: [scene], meta: { bot: b.name, item: it.name } });
    const jobs = (await db.getKv('gbJobs')) || [];
    jobs.push({ id: r.id, botId: b.id, character: it.name, main: false, era: '', got: [], at: Date.now(), item: true, ...(extra.replace && extra.replace.length ? { replaceBy: { '그림': extra.replace } } : {}) });
    await db.setKv('gbJobs', jobs);
    pollJobs();
    toast(`🎨 "${it.name}" 그림을 공방에 맡겼어요`);
  } catch (e) { if (!it.look && extra.replaceAll) it.look = prevLook; toast('자동 그림: ' + e.message, 5000); }
}
async function autoDrawPeople(b, people) {
  if (!autoDrawOn() || !people.length) return;
  const r = await drawPeople(b, people.map((l) => ({ t: l, name: l.name })), new Set(['대표']), new Set(['기본']), true, (t) => jobPill('🎨 ' + t));
  if (r.sent) toast(`🎨 새 인물 ${r.sent}명 그림을 공방에 맡겼어요`);
}
const itemPic = (b, it) => b.images.find((im) => im.who === it.name);

// ---------- 설정 ----------
// 🌙 화면 밝기: 자동(기기 설정 따라) · 밝게 · 어둡게. 기기마다 따로 기억해요 (index.html 이 열자마자 적용)
function themeCard() {
  let cur = 'auto';
  try { cur = localStorage.getItem('gbTheme') || 'auto'; } catch {}
  const seg = h('div', { class: 'seg', style: { width: 'fit-content' } });
  const draw = () => seg.replaceChildren(...[['auto', '📱 자동'], ['light', '☀️ 밝게'], ['dark', '🌙 어둡게']].map(([k, t]) => h('button', { class: cur === k ? 'on' : '', onclick: () => {
    cur = k;
    try { localStorage.setItem('gbTheme', k); } catch {}
    if (window.gbApplyTheme) window.gbApplyTheme();
    draw();
  } }, t)));
  draw();
  return h('div', { class: 'card' }, h('b', { style: { display: 'block', marginBottom: '6px' } }, '🌙 화면 밝기'), seg,
    h('p', { class: 'hint', style: { margin: '6px 0 0' } }, '자동은 폰·PC의 다크 모드 설정을 따라가요. ▶ 플레이 화면은 늘 어두워요.'));
}

// ✨ 연출(지도 균열 번짐·카드 빛) 켜고 끄기. 기기마다 기억해요
function fxCard() {
  const on = () => { try { return localStorage.getItem('gbFx') !== '0'; } catch { return true; } };
  const seg = h('div', { class: 'seg', style: { width: 'fit-content' } });
  const draw = () => seg.replaceChildren(...[[true, '✨ 켜기'], [false, '끄기']].map(([k, t]) => h('button', { class: on() === k ? 'on' : '', onclick: () => {
    try { localStorage.setItem('gbFx', k ? '1' : '0'); } catch {}
    document.documentElement.dataset.fx = k ? 'on' : 'off';
    draw();
  } }, t)));
  draw();
  return h('div', { class: 'card' }, h('b', { style: { display: 'block', marginBottom: '6px' } }, '✨ 화면 연출'), seg,
    h('p', { class: 'hint', style: { margin: '6px 0 0' } }, '카드의 등급·각성 단계 빛, 지도의 균열 번짐·봉인석 깨짐 효과예요. 끄면 정적인 모양으로만 보여요.'));
}

// 🖼 NAI 프로필: 대표 그림("<이름>_대표")이 없는 인물만 상반신으로 한 장씩. 시드가 없으면 정해서 인물 로어에 저장(고정)
async function naiProfiles() {
  const b = state.bot; const s = state.settings;
  if (!nai.hasToken(s)) return toast('⚙ 설정에서 NAI 토큰을 먼저 넣어 주세요', 5000);
  if (gb.forBot(state.settings, b).imageEngine !== 'nai') { if (!confirm('이 봇은 지금 공방으로 그리는 봇이에요. NAI로 바꿔서 그릴까요?')) return; b.imageEngine = 'nai'; touch(); }
  const has = (name, main) => (b.images || []).some((im) => (main ? im.kind === 'icon' : String(im.name || '').startsWith(`${name}_대표`) && im.who === name) && !/\(이전/.test(im.name || ''));
  const todo = [{ t: null, name: b.name || '주인공' }, ...b.lore.filter((l) => !groupIdOf(l) && kindOf(l) === 'person').map((l) => ({ t: l, name: l.name || '(이름 없음)' }))]
    .filter((p) => { const lk = p.t ? extOf(p.t).gongbang_look : b.look; return lk && String(lk.appearance || '').trim() && !has(p.name, !p.t); });
  if (!todo.length) return toast('대표 그림이 없는 인물이 없어요', 4000);
  if (!confirm(`${todo.length}명의 상반신 프로필을 NAI로 한 장씩 그려요 (Opus면 안라스는 안 들어요). 시작할까요?\n${todo.slice(0, 12).map((p) => p.name).join(', ')}${todo.length > 12 ? ' …' : ''}`)) return;
  for (const p of todo) { const lk = p.t ? extOf(p.t).gongbang_look : b.look; if (!Number.isInteger(lk.seed)) lk.seed = Math.floor(Math.random() * 2 ** 32); }
  touch(); await saveNow();
  const r = await drawPeople(b, todo, new Set(['대표']), new Set(['대표']), false, (t) => jobPill('🖼 ' + t));
  toast(r.sent ? `NAI에 ${r.sent}명 맡겼어요. 한 장씩 그려져서 들어와요 (${r.total}장)` : `못 맡겼어요: ${r.skipped.join(', ')}`, 7000);
}

// 🧪 NAI 인물 시험: 같은 외형 태그를 모델(V5 Full / V4.5 Full) × 시드 여러 개로 뽑아 비교하고, 고른 시드를 그 인물의 대표 시드로 저장해요
function naiLab() {
  const b = state.bot; const s = state.settings;
  if (!nai.hasToken(s)) return toast('⚙ 설정에서 NAI 토큰을 먼저 넣어 주세요', 5000);
  const people = [{ name: b.name || '주인공', look: b.look || null, main: true }, ...b.lore.filter((l) => !groupIdOf(l) && extOf(l).gongbang_look && String(extOf(l).gongbang_look.appearance || '').trim()).map((l) => ({ name: l.name, look: extOf(l).gongbang_look }))].filter((x) => x.look && String(x.look.appearance || '').trim());
  if (!people.length) return toast('외형 태그가 있는 인물이 없어요', 5000);
  const sel = h('select', {}, people.map((x, i) => h('option', { value: i }, x.name)));
  const scenes = { '대표(상반신)': ['upper body, looking at viewer, smile, simple background', 'portrait', 'portrait'], '전신': ['full body, standing, looking at viewer, simple background', 'portrait', 'portrait'], '장면(거리·밤)': ['upper body, walking on a city street at night, looking at viewer, detailed background', 'portrait', 'scene'] };
  const scSel = h('select', {}, Object.keys(scenes).map((k) => h('option', { value: k }, k)));
  const nSel = h('select', {}, [2, 3, 4, 6].map((n) => h('option', { value: n, selected: n === 3 }, `모델마다 ${n}장`)));
  const grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: '8px', marginTop: '10px' } });
  const msg = h('p', { class: 'hint' }, '모델 2개(V5 Full, V4.5 Full)를 같은 시드로 나란히 뽑아요. Opus면 안라스는 안 들어요(V5는 사용량 바만 조금 써요).');
  const urls = []; let stop = false;
  const go = h('button', { class: 'btn primary', onclick: async () => {
    const p = people[+sel.value]; const [scene, size, kind] = scenes[scApplied()]; stop = false; go.disabled = true; grid.textContent = '';
    const outfit = ((p.look.outfits || [])[0] || {}).tags || '';
    const seeds = Array.from({ length: +nSel.value }, () => Math.floor(Math.random() * 2 ** 32));
    const models = [['nai-diffusion-5-full', 'V5 Full'], ['nai-diffusion-4-5-full', 'V4.5 Full']];
    let k = 0;
    for (const sd of seeds) for (const [m, label] of models) {
      if (stop || !grid.isConnected) break;
      const cell = h('div', { style: { textAlign: 'center', fontSize: '12px' } }, `${label} · ${sd} 그리는 중… (${++k}/${seeds.length * models.length}, 한 장씩)`); grid.append(cell);
      try {
        const blob = await nai.lab(s, { model: m, appearance: p.look.appearance, outfit, scene, seed: sd, size, kind });
        const u = URL.createObjectURL(blob); urls.push(u);
        cell.textContent = '';
        cell.append(h('img', { src: u, style: { width: '100%', borderRadius: '8px', display: 'block' } }), h('div', {}, `${label} · ${sd}`),
          h('button', { class: 'btn small', onclick: () => { p.look.seed = sd; if (p.main) b.look = p.look; touch(); toast(`${p.name}의 대표 시드를 ${sd} 로 저장했어요 (${label})`, 5000); } }, '⭐ 이 시드로 고정'));
      } catch (e) { cell.textContent = `${label} 실패: ${e.message}`; if (/토큰|안라스/.test(e.message)) { stop = true; } }
    }
    go.disabled = false;
  } }, '뽑기');
  const scApplied = () => scSel.value;
  const close = sheet('🧪 NAI 인물 시험', msg, h('label', { class: 'f' }, '인물'), sel, h('label', { class: 'f' }, '장면'), scSel, h('label', { class: 'f' }, '장수'), nSel, h('div', { class: 'row', style: { marginTop: '10px', gap: '6px' } }, go, h('button', { class: 'btn', onclick: () => { stop = true; } }, '멈추기')), grid);
  return close;
}

function settingsSheet() {
  const s = state.settings;
  if (s.provider !== 'sub') s.provider = 'vertex';
  const saInfo = h('p', { class: 'hint' }, s.sa ? `넣은 계정: ${s.sa.client_email} (프로젝트 ${s.sa.project_id})` : '아직 안 넣었어요.');
  const test = h('button', { class: 'btn ai', style: { marginTop: '12px', width: '100%' } }, '연결 시험');
  test.onclick = async () => {
    busy(test, true);
    try { const r = await ai.chat(s, '짧게 답해.', '안녕? 한 문장으로 인사해 줘.', { maxTokens: 200, role: 'light' }); toast('연결됨: ' + r.slice(0, 60), 5000); }
    catch (e) { toast(e.message, 7000); }
    busy(test, false, '연결 시험');
  };
  const vertexBox = h('div', {},
    h('p', { class: 'hint' }, '구글 Vertex AI 서비스 계정으로 써요. 폰·PC 어디서든 돼요.'),
    h('label', { class: 'f' }, '서비스 계정 JSON'),
    saInfo,
    h('button', { class: 'btn', onclick: async () => {
      const [f] = await pickFile('.json,application/json');
      if (!f) return;
      try { s.sa = ai.parseServiceAccount(await f.text()); await saveSettings(); saInfo.textContent = `넣은 계정: ${s.sa.client_email} (프로젝트 ${s.sa.project_id})`; toast('넣었어요'); }
      catch (e) { toast(e.message, 5000); }
    } }, 'JSON 파일 고르기'),
    h('label', { class: 'f' }, '지역', h('small', {}, ' · 보통 global, Claude 모델은 us-east5 등')),
    h('input', { type: 'text', value: s.region || 'global', oninput: (e) => { s.region = e.target.value; saveSettings(); } }),
    h('label', { class: 'f' }, '모델 이름', h('small', {}, ' · Vertex 모델 정원에 적힌 이름 그대로')),
    h('input', { type: 'text', value: s.model || '', placeholder: '예) gemini-2.5-pro', list: 'models', oninput: (e) => { s.model = e.target.value; saveSettings(); } }),
    h('datalist', { id: 'models' }, ['gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash'].map((m) => h('option', { value: m }))));
  const subInfo = h('p', { class: 'hint' }, '');
  const subFix = h('div', {});
  const engSeg = h('div', { class: 'seg', style: { marginTop: '6px', width: 'fit-content' } });
  const drawEng = () => engSeg.replaceChildren(...[['claude', 'Claude 구독'], ['codex', 'ChatGPT 구독']].map(([k, t]) =>
    h('button', { class: (s.subEngine || 'claude') === k ? 'on' : '', onclick: () => { s.subEngine = k; saveSettings(); drawEng(); } }, t)));
  drawEng();
  const subBox = h('div', {},
    h('p', { class: 'hint' }, '내 PC나 폰(Termux)에 깔린 공식 Claude Code나 Codex가 내 구독으로 글을 써요. 연결 프로그램을 켜 둔 동안 돼요. 폰만 쓸 때: Termux에서 gongbang 실행 (주소 http://127.0.0.1:8790 그대로). PC를 거쳐 폰에서 쓸 때: PC의 폰연결.bat (아래 "처음 한 번만").'),
    engSeg,
    h('label', { class: 'f' }, '본 이야기 모델', h('small', {}, ' · 비워 두면 기본 모델. 예) opus, sonnet / gpt-5.5')),
    h('input', { type: 'text', value: s.subModel || '', placeholder: '비워 두면 기본 (Claude Code가 고른 가장 좋은 모델)', oninput: (e) => { s.subModel = e.target.value; saveSettings(); } }),
    roleModelBox(s),
    h('details', { style: { marginTop: '10px' } },
      h('summary', {}, '처음 한 번만: PC 준비하기'),
      h('ol', { class: 'hint', style: { paddingLeft: '18px' } },
        h('li', {}, 'Claude 구독: PowerShell에서 ', h('code', {}, 'irm https://claude.ai/install.ps1 | iex'), ' 로 Claude Code를 깔고, ', h('code', {}, 'claude'), ' 를 한 번 실행해 내 계정으로 로그인.'),
        h('li', {}, 'ChatGPT 구독: ', h('code', {}, 'npm i -g @openai/codex'), ' 로 깔고 ', h('code', {}, 'codex login'), '.'),
        h('li', {}, '아래 버튼으로 연결 프로그램을 받아 압축을 풀고 ', h('b', {}, '구독연결.bat'), ' 을 더블클릭. 창을 켜 두세요. 폰에서도 쓰려면 대신 ', h('b', {}, '폰연결.bat'), '.'),
        h('li', {}, '브라우저가 "로컬 네트워크 접근"을 물으면 허용.')),
      h('button', { class: 'btn', onclick: downloadRelay }, '연결 프로그램 받기 (zip)'),
      h('label', { class: 'f' }, '연결 프로그램 주소', h('small', {}, ' · 보통 그대로')),
      h('input', { type: 'text', value: s.subRelay || '', placeholder: ai.SUB_RELAY_DEFAULT, oninput: (e) => { s.subRelay = e.target.value.trim(); saveSettings(); } }),
      h('label', { class: 'f' }, '연결 코드', h('small', {}, ' · 폰에서 쓸 때만 (PC의 폰연결.bat 창에 나와요)')),
      h('input', { type: 'password', value: s.subToken || '', autocomplete: 'off', oninput: (e) => { s.subToken = e.target.value.trim().toUpperCase(); saveSettings(); } }),
      h('p', { class: 'hint' }, '📱 폰에서 쓰기: PC에서 폰연결.bat를 켜면 링크가 나와요. 그 링크를 카톡 "나에게 보내기"로 폰에 보내서 누르면 주소·코드가 저절로 들어가요. PC를 켤 때마다 주소가 바뀌니 새 링크로 들어오면 돼요.')),
    h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: async (e) => {
      const btn = e.currentTarget; busy(btn, true);
      try {
        const r = await ai.subHealth(s);
        subInfo.textContent = `연결 프로그램 켜짐 · Claude Code: ${r.claude || '없음'} · Codex: ${r.codex || '없음'} · ${r.vision ? '🔍 삽화 자동 검수 쓸 수 있어요 ✅' : '🔍 삽화 검수는 아직 못 써요 (연결 프로그램이 옛 버전)'}`;
        subFix.replaceChildren(...(r.vision ? [] : [
          h('p', { class: 'hint' }, '📱 폰(Termux)이면: 아래 📋 버튼으로 복사 → Termux 창에 붙여넣고 엔터(1~2분) → 끝나면 Termux에서 gongbang 을 다시 켜고 → 여기서 "연결 프로그램 확인" 다시. 💻 PC면: 위 "연결 프로그램 받기"로 새 파일을 받아 구독연결.bat 을 다시 켜세요.'),
          h('code', { style: { display: 'block', wordBreak: 'break-all', fontSize: '12px', margin: '4px 0' } }, ai.TERMUX_UPDATE),
          h('button', { class: 'btn small', onclick: () => navigator.clipboard.writeText(ai.TERMUX_UPDATE).then(() => toast('복사했어요. Termux에 붙여넣고 엔터!'), () => toast('복사를 못 했어요. 위 글자를 꾹 눌러 직접 복사해 주세요')) }, '📋 폰 업데이트 한 줄 복사')]));
      } catch (err) { subInfo.textContent = err.message; subFix.replaceChildren(); }
      busy(btn, false, '연결 프로그램 확인');
    } }, '연결 프로그램 확인'),
    subInfo, subFix);
  const provSeg = h('div', { class: 'seg', style: { margin: '8px 0', width: 'fit-content' } });
  const drawProv = () => {
    provSeg.replaceChildren(...[['sub', '내 Claude 구독 (PC·폰)'], ['vertex', 'Vertex AI']].map(([k, t]) =>
      h('button', { class: s.provider === k ? 'on' : '', onclick: () => { s.provider = k; saveSettings(); drawProv(); } }, t)));
    vertexBox.style.display = s.provider === 'vertex' ? '' : 'none';
    subBox.style.display = s.provider === 'sub' ? '' : 'none';
  };
  drawProv();
  sheet('설정',
    h('p', { class: 'hint', style: { textAlign: 'right', margin: '0 0 6px' } }, '앱 버전 ' + APP_VERSION),
    themeCard(),
    fxCard(),
    h('div', { class: 'card' },
      h('b', {}, 'AI 연결 · 선택'),
      h('p', { class: 'hint' }, 'AI 초안·다듬기·시험 대화를 쓸 때만 필요해요. 안 넣어도 직접 만들고 저장하는 건 다 돼요.'),
      provSeg, vertexBox, subBox,
      test),
    h('div', { class: 'card' },
      h('b', {}, '☁️ 클라우드 저장'),
      s.cloud && s.cloud.url && h('label', { class: 'row', style: { margin: '6px 0' } }, h('input', { type: 'checkbox', checked: !!s.cloudPause, onchange: async (e) => { s.cloudPause = e.target.checked; await saveSettings(); toast(s.cloudPause ? '⏸ 이 기기에서 클라우드 동기화를 멈췄어요 (이 기기 안에서만 저장해요). 앱을 다시 열면 적용돼요' : '☁️ 동기화를 다시 켰어요. 곧 합쳐요', 5000); if (!s.cloudPause) cloudSync(false); } }), ' ⏸ 이 기기만 동기화 일시정지 (폰이 자꾸 꺼질 때 원인 가리기용. 켜면 받기·올리기를 안 해요)'),
      cloud.isPhone(s) && !s.cloudPause
        ? h('p', { class: 'hint' }, `📱 폰 서버에 연결돼 있어요${s.cloud.url === location.origin ? ' (이 폰)' : ' (폰의 터널 주소로)'}. 봇·이야기·그림은 희준 폰에 저장되고, Claude가 고친 건 우편함을 거쳐 폰이 받아 합쳐요.${cloudState.st === 'bad' ? ' ⚠️ 마지막 맞추기 실패: ' + cloudState.msg : ''}`)
        : cloud.configured(s)
        ? h('p', { class: 'hint' }, `켜져 있어요. 봇이 클라우드에도 저장돼서 다른 기기와 Claude(프로젝트 채팅)가 같은 봇을 봐요. Claude가 고치면 앱을 열거나 돌아올 때 알아서 받아요.${cloudState.st === 'bad' ? ' ⚠️ 마지막 맞추기 실패: ' + cloudState.msg : ''}`)
        : h('p', { class: 'hint' }, '꺼져 있어요. Claude가 준 ☁️ 연결 링크를 누르면 켜져요.'),
      cloud.configured(s) && backupLine(),
      cloud.isPhone(s) && !s.cloudPause && phoneLine(),
      cloud.configured(s) && h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn', onclick: () => cloudSync(false) }, '지금 맞추기'),
        h('button', { class: 'btn', onclick: () => backupRestoreSheet() }, '🛟 백업에서 되살리기'),
        h('button', { class: 'btn', onclick: async () => { if (!confirm('이 기기에서 클라우드 연결을 끌까요? (봇은 이 기기에 그대로 있어요)')) return; delete s.cloud; await saveSettings(); toast('클라우드 연결을 껐어요'); } }, '이 기기에서 끄기'))),
    cloud.configured(s) && getBk().card(),
    h('div', { class: 'card' },
      h('b', {}, '🧠 뜻으로 옛 기억 찾기 (보야지 임베딩) · 선택'),
      h('p', { class: 'hint' }, '▶ 플레이에서 옛 기억을 찾을 때, 글자가 겹치는 것만이 아니라 "뜻이 비슷한" 기억도 같이 찾아요. 예) "해경에 불려 갔다" ↔ "조사받으러 갔다". 키를 안 넣거나 꺼 두면 지금 방식 그대로예요.'),
      h('label', { class: 'f' }, '보야지(Voyage AI) 키 ', h('small', {}, ' · voyageai.com 에서 만든 키. 이 기기에만 저장돼요 (클라우드·채팅엔 안 올라가요)')),
      h('input', { type: 'password', value: s.voyageKey || '', placeholder: 'pa-… (붙여넣기)', autocomplete: 'off', oninput: (e) => { s.voyageKey = e.target.value.trim(); saveSettings(); } }),
      h('label', { class: 'f' }, '모델 ', h('small', {}, ` · 기본 ${emb.EMBED_MODEL}. 다른 모델 이름을 직접 써도 돼요(예: voyage-4, voyage-3.5-lite). 바꾸면 옛 글 숫자를 새 모델로 다시 만들어요(호출이 다시 생겨요)`)),
      h('input', { type: 'text', value: s.embedModel || '', placeholder: emb.EMBED_MODEL, list: 'embmodels', oninput: (e) => { s.embedModel = e.target.value.trim(); saveSettings(); } }),
      h('datalist', { id: 'embmodels' }, ['voyage-4-large', 'voyage-4', 'voyage-4-lite', 'voyage-3.5', 'voyage-3.5-lite'].map((m) => h('option', { value: m }))),
      h('label', { class: 'row', style: { margin: '8px 0' } }, h('input', { type: 'checkbox', checked: !!s.embedOn, onchange: (e) => { s.embedOn = e.target.checked; saveSettings(); } }), h('span', {}, ' 뜻 검색 켜기')),
      h('p', { class: 'hint' }, '⚠️ 켜면 이야기의 옛 사건 줄·옛 대화 글(긴 글은 앞 600자)과 지금 하는 말이 보야지 서버로 전송돼요. 모델은 아래 칸에서 바꿀 수 있고, 한 번 보낸 글은 이 기기에 저장해서 다시 안 보내요. 매 턴 호출은 보통 1~2번이고, 오래된 이야기는 처음 몇 턴 동안 옛 글을 채워 넣어요.'),
      (() => { const el = h('p', { class: 'hint' }, ''); const paint = () => { const st = emb.statsOf(s); emb.cacheSize().then((n) => { el.textContent = `📊 호출 ${st.calls || 0}회 (오늘 ${st.today || 0}) · 실패 ${st.fails || 0} · 보낸 글자 약 ${st.tokens || 0}토큰 ≈ $${emb.costOf(st).toFixed(4)} (공개 가격 기준 대략) · 저장된 글 ${n}개`; }); }; paint();
        return h('div', {}, el, h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'btn small', onclick: async (e) => { const btn = e.currentTarget; if (!String(s.voyageKey || '').trim()) return toast('키를 먼저 넣어 주세요'); busy(btn, true); try { const m = await emb.similar({ ...s, embedOn: true }, '조사받으러 갔다', ['해경에 불려 갔다', '시장에서 사과를 샀다'], () => saveSettings()); toast(m.err ? '⚠️ ' + m.err : `연결됨 (뜻이 가까운 글 ${m.size}/2개 찾음)`, 6000); } catch (err) { toast(err.message, 6000); } busy(btn, false, '연결 시험'); paint(); } }, '연결 시험'),
          h('button', { class: 'btn small', onclick: async () => { if (!confirm('이 기기에 저장해 둔 뜻 숫자를 지울까요? (다음 턴부터 다시 채워요 — 호출이 다시 생겨요)')) return; await emb.clearCache(); paint(); } }, '저장된 글 지우기'),
          h('button', { class: 'btn small', onclick: () => { s.embedStats = { calls: 0, tokens: 0, fails: 0, day: '', today: 0 }; saveSettings(); paint(); } }, '횟수 0으로')));
      })()),
    h('div', { class: 'card' },
      h('b', {}, '🖼 NAI(NovelAI) 그림 연결 · 선택'),
      h('p', { class: 'hint' }, '내 NovelAI 구독으로 그림을 그려요(런팟 없이). 봇마다 ☰ 메뉴에서 "그림 엔진"을 NAI로 고르면 그 봇만 NAI로 그려요. Opus 구독이면 보통 크기 한 장씩은 안라스 0이에요. 레퍼런스는 안 써요(장당 +5 안라스).'),
      h('label', { class: 'f' }, 'NAI 토큰 ', h('small', {}, ' · NAI 사이트 ⚙ User Settings → Account → Get Persistent API Token. 이 기기에만 저장돼요')),
      h('input', { type: 'password', value: s.naiToken || '', placeholder: 'pst-… (붙여넣기)', autocomplete: 'off', oninput: (e) => { s.naiToken = e.target.value.trim(); s.naiTokenAt = Date.now(); saveSettings(); naiTokenPushSoon(); } }),
      cloud.isPhone(s) && h('p', { class: 'hint' }, '📱 폰 서버에 연결돼 있어서 이 토큰은 폰에도 저장돼요. 한 번만 넣으면 폰·PC가 같이 써요 (폰 밖으로는 안 나가요)'),
      h('label', { class: 'f' }, '모델'),
      h('select', { onchange: (e) => { s.naiModel = e.target.value; saveSettings(); } }, nai.NAI_MODELS.map(([v, n]) => h('option', { value: v, selected: (s.naiModel || nai.NAI_MODELS[0][0]) === v }, n))),
      h('label', { class: 'f' }, '프리셋 ', h('small', {}, ' · 고르면 아래 칸이 그 프리셋 값으로 바뀌어요')),
      h('select', { onchange: (e) => { nai.applyPreset(s, e.target.value); saveSettings(); const p = nai.presetOf(s); const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; }; set('nai-style', p.style); set('nai-quality', p.quality); set('nai-qscene', p.qualityScene != null ? p.qualityScene : p.quality); set('nai-neg', p.neg); set('nai-steps', p.steps); set('nai-scale', p.scale); set('nai-rescale', p.rescale); toast('프리셋을 바꿨어요. 스텝·가이던스 칸도 새로 맞췄어요', 4000); } }, Object.entries(nai.NAI_PRESETS).map(([id, p]) => h('option', { value: id, selected: (s.naiPreset || 'new') === id }, p.name))),
      h('label', { class: 'f' }, '그림체 태그 ', h('small', {}, ' · 작가·연도 등. NAI 문법 그대로 (0.8::artist:이름:: 형식). 지우면 비어요')),
      h('textarea', { id: 'nai-style', rows: 3, oninput: (e) => { s.naiStyle = e.target.value; saveSettings(); } }, s.naiStyle != null ? s.naiStyle : nai.presetOf(s).style),
      h('label', { class: 'f' }, '품질 태그 ', h('small', {}, ' · 그림 맨 뒤에 붙어요. NAI 품질 토글은 꺼 두고 여기서 직접 넣어요')),
      h('textarea', { id: 'nai-quality', rows: 2, oninput: (e) => { s.naiQuality = e.target.value; saveSettings(); } }, s.naiQuality != null ? s.naiQuality : nai.presetOf(s).quality),
      h('label', { class: 'f' }, '장면 삽화용 품질 태그 ', h('small', {}, ' · 인물 대표용과 달리 흰 배경 같은 걸 뺀 것. 장면 그림에만 써요')),
      h('textarea', { id: 'nai-qscene', rows: 2, oninput: (e) => { s.naiQualityScene = e.target.value; saveSettings(); } }, s.naiQualityScene != null ? s.naiQualityScene : (nai.presetOf(s).qualityScene != null ? nai.presetOf(s).qualityScene : nai.presetOf(s).quality)),
      h('label', { class: 'f' }, '기본 네거티브 ', h('small', {}, ' · 모든 그림에 들어가는 안 나왔으면 하는 태그')),
      h('textarea', { id: 'nai-neg', rows: 4, oninput: (e) => { s.naiNeg = e.target.value; saveSettings(); } }, s.naiNeg != null ? s.naiNeg : nai.presetOf(s).neg),
      h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
        h('label', { class: 'f', style: { flex: '1 1 90px' } }, '스텝', h('input', { id: 'nai-steps', type: 'number', min: 8, max: 50, value: s.naiSteps != null ? s.naiSteps : nai.presetOf(s).steps, oninput: (e) => { s.naiSteps = Number(e.target.value); saveSettings(); } })),
        h('label', { class: 'f', style: { flex: '1 1 90px' } }, '프롬프트 가이던스', h('input', { id: 'nai-scale', type: 'number', step: 0.5, min: 1, max: 20, value: s.naiScale != null ? s.naiScale : nai.presetOf(s).scale, oninput: (e) => { s.naiScale = Number(e.target.value); saveSettings(); } })),
        h('label', { class: 'f', style: { flex: '1 1 90px' } }, '가이던스 리스케일', h('input', { id: 'nai-rescale', type: 'number', step: 0.05, min: 0, max: 1, value: s.naiRescale != null ? s.naiRescale : nai.presetOf(s).rescale, oninput: (e) => { s.naiRescale = Number(e.target.value); saveSettings(); } }))),
      h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        h('label', { class: 'f', style: { flex: '1 1 140px' } }, '샘플러', h('select', { onchange: (e) => { s.naiSampler = e.target.value; saveSettings(); } }, nai.NAI_SAMPLERS.map((v) => h('option', { value: v, selected: (s.naiSampler || nai.presetOf(s).sampler) === v }, v)))),
        h('label', { class: 'f', style: { flex: '1 1 140px' } }, '노이즈 스케줄', h('select', { onchange: (e) => { s.naiSchedule = e.target.value; saveSettings(); } }, nai.NAI_SCHEDULES.map((v) => h('option', { value: v, selected: (s.naiSchedule || nai.presetOf(s).schedule) === v }, v))))),
      h('p', { class: 'hint' }, 'Opus 무료는 스텝 28 이하·한 장씩·832×1216까지예요. 스텝을 올리면 안라스가 나가요. 해상도는 인물 832×1216, 가로 장면 1216×832로 고정이에요.'),
      h('button', { class: 'btn small', style: { marginTop: '6px' }, onclick: async () => { if (!confirm('NAI 그림 설정(그림체·품질·네거티브·스텝 등)을 기본값으로 되돌릴까요?')) return; nai.applyPreset(s, s.naiPreset || 'new'); await saveSettings(); toast('선택한 프리셋 값으로 되돌렸어요. 설정 창을 다시 열면 칸에 보여요'); } }, '이 프리셋 값으로 되돌리기'),
      h('label', { class: 'chk', style: { marginTop: '8px' } }, h('input', { type: 'checkbox', checked: s.naiVia === 'relay', onchange: (e) => { s.naiVia = e.target.checked ? 'relay' : ''; saveSettings(); } }), ' 항상 구독 연결 프로그램을 거쳐서 부르기 (브라우저가 NAI를 막을 때 자동으로 그렇게 해요)'),
      h('label', { class: 'chk', style: { marginTop: '8px' } }, h('input', { type: 'checkbox', checked: !!s.naiRef, onchange: (e) => { s.naiRef = e.target.checked; saveSettings(); } }), ' 캐릭터 레퍼런스 쓰기 (장당 +5 안라스, 기본 꺼짐)'),
      h('p', { class: 'hint' }, '켜면 컷마다 앱이 판단해요: 얼굴이 크게 나오는 컷·처음 나오는 인물·무기가 보이는 컷은 켜고, 먼 풍경·뒷모습·작은 인물은 꺼요. 하루 상한을 넘으면 자동으로 꺼져요.'),
      h('label', { class: 'f' }, '하루 레퍼 상한(장)', h('input', { type: 'number', min: 1, max: 500, value: s.naiRefMax || 30, oninput: (e) => { s.naiRefMax = Number(e.target.value) || 30; saveSettings(); } })),
      h('p', { class: 'hint' }, `오늘 레퍼 쓴 그림: ${nai.refUsedToday()}장`),
      h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: async (e) => {
        const btn = e.currentTarget; busy(btn, true);
        try { const blob = await nai.ping(s); const img = h('img', { src: URL.createObjectURL(blob), style: { maxWidth: '100%', borderRadius: '12px', display: 'block', margin: '6px auto' } }); sheet('🖼 NAI 연결됨', img, h('p', { class: 'hint' }, '시험 그림 한 장이에요. 이 정도 크기는 Opus면 안라스가 안 들어요.')); }
        catch (err) { toast(err.message, 8000); }
        busy(btn, false, 'NAI 연결 시험');
      } }, 'NAI 연결 시험')),
    h('div', { class: 'card' },
      h('b', {}, '🎨 런팟 공방 연결 · 선택'),
      h('p', { class: 'hint' }, '공방에서 그림을 그릴 때만 필요해요. 런팟을 켰을 때만 돼요.' + (cloud.configured(s) ? ' 팟이 새로 만들어져 주소가 바뀌면 알아서 따라가요.' : '')),
      h('label', { class: 'f' }, '공방 주소'),
      h('input', { type: 'text', value: s.podUrl || '', placeholder: 'https://xxxx-8080.proxy.runpod.net', oninput: (e) => { s.podUrl = e.target.value.trim(); saveSettings(); }, onchange: () => podPush() }),
      h('label', { class: 'f' }, '공방 비밀번호'),
      h('input', { type: 'password', value: s.podPassword || '', oninput: (e) => { s.podPassword = e.target.value; saveSettings(); }, onchange: () => podPush(false) }),
      cloud.configured(s) && h('label', { class: 'chk', style: { marginTop: '8px' } }, h('input', { type: 'checkbox', checked: !!s.podSync, onchange: (e) => { s.podSync = e.target.checked; podPush(false); } }), ' 다른 기기에서도 쓰기 (내 클라우드에 주소와 비밀번호를 같이 저장)'),
      h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: async (e) => {
        const btn = e.currentTarget; busy(btn, true);
        try { const r = await gb.health(s); toast('공방 연결됨 (' + (r.version || 'ok') + ')'); }
        catch (err) { toast(err.message, 7000); }
        busy(btn, false, '공방 연결 시험');
      } }, '공방 연결 시험'),
      cloud.configured(s) && h('button', { class: 'btn primary', style: { marginTop: '8px', marginLeft: '6px' }, onclick: () => podPower() }, '⚡ 공방 켜기·끄기'),
      h('label', { class: 'row', style: { marginTop: '10px' } }, h('input', { type: 'checkbox', checked: !!s.autoDraw, onchange: (e) => { s.autoDraw = e.target.checked; saveSettings(); } }), ' 🎨 새 인물·아이템이 생기면 그림 자동'),
      h('p', { class: 'hint' }, 'AI로 새 인물이 생기거나 도감에 로어북 기준 등급 이상 아이템이 들어오면, 공방에 대표 그림을 바로 맡겨요. 공방이 꺼져 있으면 건너뛰어요.')),
    h('div', { class: 'card' },
      h('b', {}, '작업'),
      h('label', { class: 'f' }, '시험 대화에서 내 이름 ({{user}})'),
      h('input', { type: 'text', value: s.persona || '', placeholder: '나', oninput: (e) => { s.persona = e.target.value; saveSettings(); } }),
      h('label', { class: 'row', style: { marginTop: '10px' } }, h('input', { type: 'checkbox', checked: !!s.autoApply, onchange: (e) => { s.autoApply = e.target.checked; saveSettings(); } }), ' AI 바꿀 내용을 확인 없이 바로 적용')),
    h('p', { class: 'hint' }, 'JSON과 공방 비밀번호는 이 브라우저에만 저장되고, 구글·내 런팟 말고 다른 곳으로 보내지 않아요. 구독 로그인은 공식 Claude Code·Codex가 직접 하고, 이 페이지와 연결 프로그램은 건드리지 않아요.'),
  );
}

async function downloadRelay() {
  try {
    const names = ['구독연결.bat', '폰연결.bat', 'subscription-relay.js'];
    const entries = await Promise.all(names.map(async (n) => {
      const r = await fetch('relay/' + encodeURIComponent(n), { cache: 'no-store' });
      if (!r.ok) throw new Error('파일을 못 받았어요: ' + n);
      return { name: '구독연결/' + n, data: new Uint8Array(await r.arrayBuffer()) };
    }));
    download(makeZip(entries), 'gongbang-subscription.zip');
  } catch (e) { toast(e.message, 5000); }
}

// ---------- 시작 ----------
window.addEventListener('pagehide', () => { saveNow({ fast: true }); });
window.addEventListener('beforeunload', () => { saveNow({ fast: true }); }); // 새로고침·탭 닫기 직전: pagehide 에서 시작한 저장은 끝나기 전에 끊길 수 있어 한 박자 먼저 적어요
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
window.addEventListener('hashchange', () => {
  const m = location.hash.match(/^#(?:bot|play)\/(.+)$/);
  if (!m && state.bot) home();
});
(async () => {
  await db.persist();
  await loadSettings();
  // 폰연결.bat 이 만든 링크: #sub=<주소>&code=<코드> → 설정에 넣고 주소창에서 지우기
  const sm = location.hash.match(/^#sub=([^&]+)&code=([A-Za-z0-9]+)$/);
  if (sm) {
    const url = decodeURIComponent(sm[1]);
    history.replaceState(null, '', location.pathname + location.search);
    if (/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url)) {
      Object.assign(state.settings, { provider: 'sub', subRelay: url, subToken: sm[2].toUpperCase() });
      await saveSettings();
      setTimeout(() => toast('📱 내 PC의 구독에 연결했어요. 이제 AI를 쓰면 PC의 Claude가 답해요', 6000), 300);
    } else setTimeout(() => toast('링크 주소가 이상해요. PC 창에 나온 링크를 그대로 써 주세요', 6000), 300);
  }
  // 폰 런처(Termux의 gongbang 명령)가 여는 링크: #sub=http://127.0.0.1:8790 → 이 폰 안의 구독 연결을 써요
  if (location.hash === '#sub=http://127.0.0.1:8790') {
    history.replaceState(null, '', location.pathname + location.search);
    Object.assign(state.settings, { provider: 'sub', subRelay: '', subToken: '' });
    await saveSettings();
    setTimeout(() => ai.subHealth(state.settings).then(() => toast('📱 이 폰의 구독 연결에 붙었어요. 이제 AI를 쓰면 이 폰의 Claude가 답해요', 6000), () => toast('폰의 구독 연결에 못 붙었어요. Termux에 gongbang 이 켜져 있는지, 브라우저가 "이 기기의 다른 앱 연결"을 허용했는지 봐 주세요', 9000)), 300);
  }
  // 📱 폰 서버(Termux의 gongbang)가 띄운 앱이면: 이 폰의 저장소에 알아서 붙어요
  cloud.setOnConfChange(() => saveSettings());
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(location.origin)) {
    try {
      const info = await fetch('/phone/info', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
      if (info && info.phone && info.local && info.code) {
        const c = state.settings.cloud;
        if (!(c && c.phone && c.url === location.origin && c.code === info.code)) {
          state.settings.cloud = { url: location.origin, key: 'phone', code: info.code, phone: true, mail: info.mail || null };
          delete state.settings.cloudPause;
          await saveSettings();
          setTimeout(() => toast('📱 이 폰의 공방 서버에 연결했어요. 봇·이야기·그림이 이 폰에 저장돼요', 6000), 300);
        }
      }
    } catch {}
  }
  // PC용: 폰 서버 화면에 나온 링크 #phone=<터널 주소>&code=<코드>&mail=<수파베이스>&key=<키>
  const phm = location.hash.match(/^#phone=([^&]+)&code=([A-Za-z0-9]+)(?:&mail=([^&]+)&key=([^&]+))?$/);
  if (phm) {
    const url = decodeURIComponent(phm[1]);
    history.replaceState(null, '', location.pathname + location.search);
    if (/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url)) {
      const mail = phm[3] ? { url: decodeURIComponent(phm[3]), key: decodeURIComponent(phm[4]) } : null;
      const conf = { url, key: 'phone', code: phm[2].toUpperCase(), phone: true, mail: mail && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(mail.url) ? mail : null };
      try {
        await cloud.check({ cloud: conf });
        state.settings.cloud = conf; delete state.settings.cloudPause; await saveSettings();
        setTimeout(() => toast('📱 폰 서버에 연결했어요. 이 PC도 폰에 저장된 봇·이야기를 같이 써요', 6000), 300);
      } catch (e) { setTimeout(() => toast(e.message, 7000), 300); }
    } else setTimeout(() => toast('폰 링크 주소가 이상해요. 폰 화면에 나온 PC용 링크를 그대로 써 주세요', 6000), 300);
  } else if (cloud.isPhone(state.settings)) cloud.phoneUrlRefresh(state.settings).catch(() => {});
  if (cloud.isPhone(state.settings)) naiTokenSync().catch(() => {});
  // Claude가 준 클라우드 연결 링크: #cloud=<주소>&key=<키>&code=<코드>
  const cm = location.hash.match(/^#cloud=([^&]+)&key=([^&]+)&code=([A-Za-z0-9]+)$/);
  if (cm) {
    const url = decodeURIComponent(cm[1]);
    history.replaceState(null, '', location.pathname + location.search);
    if (/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) {
      const conf = { url, key: decodeURIComponent(cm[2]), code: cm[3].toUpperCase() };
      try {
        await cloud.check({ cloud: conf });
        state.settings.cloud = conf; await saveSettings();
        setTimeout(() => toast('☁️ 클라우드 저장을 켰어요. 이 기기의 봇을 올리고 받아요', 6000), 300);
      } catch (e) { setTimeout(() => toast(e.message, 7000), 300); }
    } else setTimeout(() => toast('클라우드 링크 주소가 이상해요. 받은 링크를 그대로 써 주세요', 6000), 300);
  }
  // 🧹 옛 버전 기록(그림 수백 장을 20번 통째로 복사해 저장하던 것)을 한 번 지워요. 읽지 않고 바로 지워서 폰이 부담받지 않아요
  try {
    if (!localStorage.getItem('gb.verSlim1')) {
      localStorage.setItem('gb.verSlim1', '1');
      db.listBots().then(async (bs) => { for (const x of bs) await db.setKv('ver:' + x.id, null).catch(() => {}); }).catch(() => {});
    }
  } catch (_) {}
  // #play/<봇>/<이야기>: 플레이 화면 주소. 새로고침하거나 주소로 바로 열어도 그 이야기로 가요
  try {
    const raw = localStorage.getItem('gb.playAlive');
    if (raw) {
      localStorage.removeItem('gb.playAlive');
      const al = JSON.parse(raw);
      if (al && al.hid && Date.now() - al.t < 3 * 3600e3) {
        // 다른 앱(Termux 등)을 쓰는 동안 안드로이드가 치운 경우: 오류가 아니니 연출은 그대로 두고 하던 이야기로만 돌아와요
        if (al.b && al.p && !/^#(play|bot)\//.test(location.hash)) location.hash = `#play/${al.b}/${al.p}`;
        setTimeout(() => toast('▶ 하던 이야기로 돌아왔어요', 3500), 800);
      } else if (al && Date.now() - al.t < 6 * 3600e3) {
        // 최근 15분 안에 꺼진 횟수: 세 번째부터는 자동으로 다시 열지 않아요 (꺼짐 반복 방지)
        const hist = (JSON.parse(localStorage.getItem('gb.crashes') || '[]') || []).filter((x) => Date.now() - x < 15 * 60e3); hist.push(Date.now());
        localStorage.setItem('gb.crashes', JSON.stringify(hist));
        state.settings.read = { ...READ_DEFAULT, ...(state.settings.read || {}), light: true }; await saveSettings();
        try { if (cloud.configured(state.settings)) cloud.kvPut(state.settings, 'crash-report', Date.now(), { at: Date.now(), ua: navigator.userAgent, mem: navigator.deviceMemory || null, crumbs: JSON.parse(localStorage.getItem('gb.crumbs') || '[]') }).catch(() => {}); } catch (_) {}
        if (hist.length < 3 && al.b && al.p && !/^#(play|bot)\//.test(location.hash)) location.hash = `#play/${al.b}/${al.p}`;
        setTimeout(() => toast('🛟 앱이 꺼졌었어요. 가벼운 모드로 이어서 열었어요 (Aa → 읽기 모양에서 끌 수 있어요)', 9000), 800);
      }
    }
  } catch (_) { /* 표시를 못 읽어도 그냥 열어요 */ }
  const pm = location.hash.match(/^#play\/([^/]+)\/([^/]+)$/);
  if (pm) {
    history.replaceState(null, '', location.pathname + location.search + '#bot/' + pm[1]);
    await openBot(pm[1]);
    if (state.bot && state.bot.id === pm[1]) {
      try { const pl = await playLoad({ id: pm[2], updated: 0 }); if (pl) playScreen(pl); else toast('그 이야기를 못 찾았어요'); } catch (e) { toast(e.message || String(e), 6000); }
    }
  } else {
    const m = location.hash.match(/^#bot\/(.+)$/);
    if (m) openBot(m[1]); else { await home(); if (!(await db.getKv('guideSeen'))) setTimeout(guideSheet, 400); }
  }
  pollJobs();
  setTimeout(() => { cloudSync(); podPull(); }, 8000); // 켜자마자 큰 받기가 겹치지 않게 첫 화면이 자리잡은 뒤에 맞춰요
  // 다른 데서(Claude 등) 고친 걸 받아요: 앱으로 돌아올 때, 그리고 켜 둔 동안 1분마다
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { cloudSync(); podPull(false); } });
  setInterval(() => { if (document.visibilityState === 'visible') cloudSync(); }, 60000);
  setTimeout(backupWatch, 8000);
})();
