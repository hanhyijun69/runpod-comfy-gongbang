// 🗺 세계 지도 — 실제 지구의 땅 모양 위에, 우리 앱 색으로 칠한 지도를 깔고
// 인물 얼굴 핀 · 균열/관문 · 출몰 · 전투 · 장소를 올려요. 멀리서 보면 핀이 묶이고, 확대하면 거리까지 들어가요.
// 지도 그림: MapLibre GL(BSD-3, vendor/maplibre) + OpenFreeMap 벡터 타일(OpenStreetMap 자료, 무료·키 없음).
// 이 파일은 화면만 맡아요. 무엇을 올릴지(items)와 저장은 app.js가 정해서 넘겨줘요.

const OFM = 'https://tiles.openfreemap.org';
const VENDOR = new URL('./vendor/maplibre/', import.meta.url).href;

let mlP = null;
function loadML() {
  if (!mlP) {
    mlP = (async () => {
      if (!document.querySelector('link[data-maplibre]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = VENDOR + 'maplibre-gl.css'; l.dataset.maplibre = '1';
        document.head.append(l);
      }
      const ml = await import(VENDOR + 'maplibre-gl.js');
      ml.setWorkerUrl(VENDOR + 'maplibre-gl-worker.js');
      return ml;
    })().catch((e) => { mlP = null; throw e; });
  }
  return mlP;
}

// ---------- 색 (앱의 밝은·어두운 화면에 맞춘 차분한 색) ----------
const PAL = {
  light: {
    land: '#f8f6fc', sea: '#d8d2f2', seaLine: '#c9c1ec', park: '#e5eedf', wood: '#dfe9d6', ice: '#ffffff', sand: '#f3ecdc', urban: '#f0edf6',
    building: '#e8e4f1', buildingLine: '#ddd7ea', road: '#ffffff', roadCase: '#e0dbee', major: '#fff1e6', majorCase: '#f0d3bd', motor: '#ffe3cf', motorCase: '#eab894',
    rail: '#c8c1dc', border: '#a99cd6', border2: '#cfc6ea', label: '#4f4966', label2: '#8a84a3', halo: '#f8f6fc', water: '#7467b5', relief: 0.28,
  },
  dark: {
    land: '#1e1b2a', sea: '#121022', seaLine: '#1b1832', park: '#1f2724', wood: '#1d2522', ice: '#2a2740', sand: '#25212c', urban: '#221f2f',
    building: '#2a2639', buildingLine: '#332e45', road: '#2f2a42', roadCase: '#252136', major: '#45372f', majorCase: '#33292a', motor: '#5a4232', motorCase: '#3a2c27',
    rail: '#3b3552', border: '#6c61a8', border2: '#3f3966', label: '#cfc8ec', label2: '#8d86ad', halo: '#121022', water: '#7d73c8', relief: 0.16,
  },
};
const NAME = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
const F_REG = ['Noto Sans Regular'], F_BOLD = ['Noto Sans Bold'], F_IT = ['Noto Sans Italic'];

function mapStyle(theme) {
  const c = PAL[theme] || PAL.light;
  const zw = (pairs) => ['interpolate', ['exponential', 1.5], ['zoom'], ...pairs];
  const road = (id, classes, minzoom, color, casing, w) => [
    { id: id + '-case', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom, filter: ['match', ['get', 'class'], classes, true, false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': casing, 'line-width': zw(w.map((v, i) => (i % 2 ? v * 1.6 + 0.6 : v))) } },
    { id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom, filter: ['match', ['get', 'class'], classes, true, false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': zw(w) } },
  ];
  const label = (id, filter, minzoom, maxzoom, size, color, font = F_REG, extra = {}) => ({
    id, type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom, maxzoom, filter,
    layout: { 'text-field': NAME, 'text-font': font, 'text-size': size, 'text-max-width': 7, 'text-padding': 4, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99], ...extra },
    paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.6, 'text-halo-blur': 0.4 },
  });
  return {
    version: 8,
    glyphs: OFM + '/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: OFM + '/planet', attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' },
      relief: { type: 'raster', tiles: [OFM + '/natural_earth/ne2sr/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 6 },
      fbland: { type: 'geojson', data: VENDOR + 'land-110m.json' },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.land } },
      // 타일을 못 받을 때(오프라인 등) 대신 보이는 대략의 땅 모양
      { id: 'fb-land', type: 'fill', source: 'fbland', paint: { 'fill-color': c.land } },
      { id: 'relief', type: 'raster', source: 'relief', maxzoom: 8, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 0, c.relief, 5, c.relief * 0.8, 7.5, 0], 'raster-saturation': -1, 'raster-contrast': theme === 'dark' ? 0.1 : 0, ...(theme === 'dark' ? { 'raster-brightness-max': 0.32 } : { 'raster-brightness-min': 0.55 }) } },
      { id: 'landcover-ice', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': c.ice, 'fill-opacity': 0.8 } },
      { id: 'landcover-wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', minzoom: 5, filter: ['match', ['get', 'class'], ['wood', 'forest'], true, false], paint: { 'fill-color': c.wood, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0, 8, 0.7] } },
      { id: 'landcover-sand', type: 'fill', source: 'omt', 'source-layer': 'landcover', minzoom: 8, filter: ['==', ['get', 'class'], 'sand'], paint: { 'fill-color': c.sand } },
      { id: 'landuse-urban', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 9, filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'retail'], true, false], paint: { 'fill-color': c.urban, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0, 11, 0.8] } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 7, paint: { 'fill-color': c.park, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 10, 0.9] } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.sea, 'fill-outline-color': c.seaLine } },
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 8, filter: ['match', ['get', 'class'], ['river', 'canal'], true, false], paint: { 'line-color': c.sea, 'line-width': zw([8, 0.6, 16, 5]) } },
      { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 1] } },
      { id: 'border-state', type: 'line', source: 'omt', 'source-layer': 'boundary', minzoom: 4, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.border2, 'line-width': zw([4, 0.5, 10, 1.2]), 'line-dasharray': [1, 2] } },
      { id: 'border-country', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], layout: { 'line-join': 'round' }, paint: { 'line-color': c.border, 'line-width': zw([1, 0.6, 6, 1.4, 12, 2.2]), 'line-dasharray': [3, 2] } },
      ...road('road-minor', ['minor', 'service', 'tertiary'], 12, c.road, c.roadCase, [12, 0.5, 16, 7, 19, 24]),
      ...road('road-major', ['primary', 'secondary'], 7, c.major, c.majorCase, [7, 0.4, 12, 2, 16, 10, 19, 30]),
      ...road('road-motor', ['motorway', 'trunk'], 5, c.motor, c.motorCase, [5, 0.4, 10, 1.6, 14, 5, 18, 22]),
      { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11, filter: ['match', ['get', 'class'], ['rail', 'transit'], true, false], paint: { 'line-color': c.rail, 'line-width': zw([11, 0.6, 16, 2]), 'line-dasharray': [2, 2] } },
      { id: 'water-name', type: 'symbol', source: 'omt', 'source-layer': 'water_name', filter: ['match', ['get', 'class'], ['ocean', 'sea', 'lake', 'bay', 'strait'], true, false],
        layout: { 'text-field': NAME, 'text-font': F_IT, 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 6, 13, 12, 14], 'text-letter-spacing': 0.15, 'text-max-width': 8 },
        paint: { 'text-color': c.water, 'text-halo-color': c.sea, 'text-halo-width': 1.2 } },
      { id: 'road-name', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13.5,
        layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': F_REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10, 18, 13], 'text-padding': 8 },
        paint: { 'text-color': c.label2, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      { id: 'poi', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 15.5, filter: ['<=', ['coalesce', ['get', 'rank'], 99], 14],
        layout: { 'text-field': NAME, 'text-font': F_REG, 'text-size': 11, 'text-max-width': 7, 'text-padding': 6 },
        paint: { 'text-color': c.label2, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      label('place-small', ['match', ['get', 'class'], ['suburb', 'quarter', 'neighbourhood', 'hamlet'], true, false], 12, 24, ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 14], c.label2),
      label('place-village', ['==', ['get', 'class'], 'village'], 10.5, 24, ['interpolate', ['linear'], ['zoom'], 11, 11, 16, 15], c.label2),
      label('place-town', ['==', ['get', 'class'], 'town'], 7.5, 24, ['interpolate', ['linear'], ['zoom'], 8, 11, 14, 16], c.label),
      label('place-state', ['==', ['get', 'class'], 'state'], 4.5, 8, ['interpolate', ['linear'], ['zoom'], 5, 10, 8, 13], c.label2, F_REG, { 'text-letter-spacing': 0.08 }),
      label('place-city', ['==', ['get', 'class'], 'city'], 3.5, 24, ['interpolate', ['linear'], ['zoom'], 4, ['match', ['coalesce', ['get', 'rank'], 9], [1, 2, 3], 12, 10.5], 10, 16, 14, 20], c.label, F_BOLD),
      label('place-country', ['==', ['get', 'class'], 'country'], 1.2, 7.5, ['interpolate', ['linear'], ['zoom'], 2, 11, 5, 15, 7, 17], c.label, F_BOLD, { 'text-letter-spacing': 0.12, 'text-max-width': 6 }),
    ],
  };
}

// ---------- 장소 이름 → 좌표 ----------
export const geoKey = (s) => String(s || '').replace(/[\s·,()]+/g, ' ').trim().toLowerCase();
const ok = (g) => g && Number.isFinite(+g.lat) && Number.isFinite(+g.lng) && Math.abs(+g.lat) <= 85 && Math.abs(+g.lng) <= 180;
export const hasGeo = ok;

export const GEO_PLACES_SYSTEM = `너는 이야기 속 장소를 실제 지구 지도 위 좌표로 옮기는 지도 담당이야. 장소마다 실제 위치(위도·경도)를 정해.
- 실제 있는 곳(도시·동네·역·건물·산·강)은 실제 좌표로 정확히.
- 이야기에서 지어낸 곳이라도 실제 도시·나라 안에 있으면(예: "강남 균열 앞 지휘소", "부산 헌터 협회 지부") 그 도시 안 그럴듯한 실제 지점에 놓아. 이야기 설정과 앞뒤 문맥(같이 주어진 다른 장소·인물)을 근거로.
- 실제 지구가 아닌 세계(판타지 대륙, 다른 행성, 이세계)라서 놓을 수 없는 곳은 "real": false.
- "zoom": 위치를 얼마나 정확히 아는지. 3=나라만, 6=지방, 10=도시, 13=동네, 16=건물·거리.
- "q": 실제 지도에서 검색할 정식 지명(가능하면 현지어 또는 영어, 예: "강남역, 서울", "Shibuya Station, Tokyo"). 지어낸 곳이면 놓은 실제 지점의 지명.
- "label": 지도에 붙일 짧은 한국어 이름(10자 안쪽).
JSON만 답해: {"world":"earth|fictional","places":[{"i":0,"real":true,"lat":37.4979,"lng":127.0276,"zoom":16,"q":"강남역, 서울","label":"강남역"}]}`;

export const GEO_LORE_SYSTEM = `너는 롤플레이 봇 세계관을 실제 지구 지도 위에 펼치는 지도 담당이야. 로어북 항목마다 지도에 놓을 수 있으면 실제 위치(위도·경도)와 종류를 정해.
- kind: "person"(인물: 주로 머무는 곳·거점·소속 본부), "place"(장소·건물·도시), "portal"(균열·게이트·던전·관문·봉인처럼 다른 곳으로 이어지거나 괴물이 나오는 구멍), "danger"(몬스터·괴물·적이 사는 곳이나 처음 나타난 곳), "faction"(세력·조직의 본부), "event"(큰 사건이 일어난 곳).
- 실제 있는 곳은 실제 좌표로 정확히. 지어낸 곳이라도 실제 도시·나라 안에 있으면 그 안 그럴듯한 실제 지점에.
- 위치를 알 수 없거나(설정·규칙·물건), 실제 지구가 아닌 세계면 "real": false.
- "zoom": 3=나라만, 6=지방, 10=도시, 13=동네, 16=건물·거리. "q": 실제 지도에서 검색할 정식 지명. "where": 한국어로 어디인지 한 줄(20자 안쪽).
JSON만 답해: {"world":"earth|fictional","items":[{"i":0,"real":true,"kind":"place","lat":0,"lng":0,"zoom":10,"q":"","where":""}]}`;

// AI가 준 좌표를 OpenStreetMap 검색으로 한 번 더 다듬어요(거리·건물 수준일 때만, 1초에 한 번, 결과는 기기에 저장)
const OSM_KEY = 'gbGeoOSM';
let osmCache = null, osmLast = 0;
function osmMem() { if (!osmCache) { try { osmCache = JSON.parse(localStorage.getItem(OSM_KEY) || '{}'); } catch { osmCache = {}; } } return osmCache; }
function km(a, b) { const R = 6371, d = Math.PI / 180, x = (b.lng - a.lng) * d * Math.cos(((a.lat + b.lat) / 2) * d), y = (b.lat - a.lat) * d; return Math.sqrt(x * x + y * y) * R; }
export async function osmRefine(g) {
  if (!ok(g) || !g.q || (g.zoom || 0) < 13 || g.src === 'manual') return g;
  const mem = osmMem();
  let hit = mem[g.q];
  if (hit === undefined) {
    const wait = 1100 - (Date.now() - osmLast);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    osmLast = Date.now();
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=ko&q=${encodeURIComponent(g.q)}`, { headers: { Accept: 'application/json' } });
      const j = r.ok ? await r.json() : [];
      hit = !r.ok ? undefined : j && j[0] ? { lat: +j[0].lat, lng: +j[0].lon } : null;
    } catch { hit = undefined; }
    if (hit !== undefined) mem[g.q] = hit;
    try { const ks = Object.keys(mem); if (ks.length > 600) ks.slice(0, ks.length - 600).forEach((k) => delete mem[k]); localStorage.setItem(OSM_KEY, JSON.stringify(mem)); } catch {}
  }
  if (hit && ok(hit) && km(g, hit) < 30) return { ...g, lat: hit.lat, lng: hit.lng, src: 'osm' };
  return g;
}

// ---------- 지도 화면 ----------
export const KINDS = {
  person: { label: '인물', icon: '👤', order: 0 },
  portal: { label: '균열·관문', icon: '🌀', order: 1 },
  danger: { label: '출몰', icon: '👹', order: 2 },
  battle: { label: '전투', icon: '⚔️', order: 3 },
  event: { label: '사건', icon: '⚡', order: 4 },
  place: { label: '장소', icon: '📍', order: 5 },
  faction: { label: '세력', icon: '🏛', order: 6 },
};
const kindOf = (it) => (KINDS[it.kind] ? it.kind : 'place');

function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false && c !== '') e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const hue = (s) => { let x = 0; for (const ch of String(s)) x = (x * 31 + ch.codePointAt(0)) % 360; return x; };
const themeNow = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/**
 * mountWorldMap(host, model) — host 안에 지도를 그려요.
 * model = {
 *   items(): [{id, kind, name, sub?, img?, state?('hurt'|'dead'), geo?:{lat,lng,zoom}, where?, lines?:[[k,v]], trail?:[{lat,lng,where,when}], actions?:[{label, fn, primary?}], dim?}]
 *   when?: () => '이야기 속 시점'
 *   pending?: () => 아직 좌표를 못 찾은 곳 수,  resolve?: async (onNote) => 찾기(좌표를 채움)
 *   setPin?: async (item, {lat,lng}) => 직접 고친 위치 저장
 *   empty?: () => 아무것도 없을 때 문구,  fictional?: () => true면 '실제 지구가 아닌 세계' 안내
 *   head?: 지도 위 왼쪽 위에 넣을 요소(예: 보기 고르기)
 * }
 * 돌려주는 것: { refresh(), focus(id), destroy() }
 */
export async function mountWorldMap(host, model) {
  host.classList.add('wm');
  host.replaceChildren(el('div', { class: 'wm-loading' }, el('span', { class: 'spin' }), ' 지도 여는 중…'));
  let ml;
  try { ml = await loadML(); } catch (e) {
    host.replaceChildren(el('div', { class: 'wm-empty' }, el('b', {}, '지도를 열지 못했어요'), el('p', {}, '인터넷 연결을 확인하고 다시 열어 주세요. (' + (e.message || e) + ')')));
    return { refresh() {}, focus() {}, destroy() {} };
  }
  const box = el('div', { class: 'wm-map' });
  const filt = new Set(JSON.parse(localStorage.getItem('gbWmOff') || '[]'));
  let theme = themeNow();
  const map = new ml.Map({
    container: box, style: mapStyle(theme), center: [127.5, 30], zoom: 1.6, minZoom: 0.6, maxZoom: 19,
    attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: true, fadeDuration: 150,
  });
  map.touchZoomRotate.disableRotation();
  host.wmMap = map;
  map.keyboard.disableRotation && map.keyboard.disableRotation();
  // 타일을 못 받으면(오프라인·막힘) 바다색을 깔고 대략의 땅 모양을 보여 줘요
  let fellBack = false;
  const fallBack = () => { if (fellBack) return; fellBack = true; try { map.setPaintProperty('bg', 'background-color', PAL[theme].sea); } catch {} };
  map.on('error', (e) => {
    const sid = e && (e.sourceId || (e.source && e.source.id));
    const msg = String((e && e.error && e.error.message) || '') + ' ' + String((e && e.error && e.error.url) || '');
    if (sid === 'omt' || /openfreemap|planet/.test(msg)) fallBack();
  });
  // 나중에라도 타일이 들어오면 원래 색으로
  map.on('sourcedata', (e) => { if (fellBack && e.sourceId === 'omt' && e.tile) { fellBack = false; try { map.setPaintProperty('bg', 'background-color', PAL[theme].land); } catch {} } });

  // --- 위에 겹치는 화면 조각들 ---
  const search = el('input', { type: 'search', class: 'wm-search', placeholder: '인물·장소 찾기' });
  const results = el('div', { class: 'wm-results', hidden: true });
  const chips = el('div', { class: 'wm-chips' });
  const note = el('div', { class: 'wm-note', hidden: true });
  const whenChip = el('div', { class: 'wm-when', hidden: true });
  const card = el('div', { class: 'wm-card', hidden: true });
  const pickBar = el('div', { class: 'wm-pick', hidden: true });
  const emptyBox = el('div', { class: 'wm-empty', hidden: true });
  const topBar = el('div', { class: 'wm-top' }, model.head || '', el('div', { class: 'wm-sbox' }, search, results), chips, note);
  const ctrl = el('div', { class: 'wm-ctrl' },
    el('button', { title: '확대', 'aria-label': '확대', onclick: () => map.zoomIn() }, '+'),
    el('button', { title: '축소', 'aria-label': '축소', onclick: () => map.zoomOut() }, '−'),
    el('button', { title: '모두 보기', 'aria-label': '모두 보기', onclick: () => fitAll(true) }, '⤢'),
    el('button', { title: '목록', 'aria-label': '목록', onclick: () => openList() }, '☰'));
  host.replaceChildren(box,
    topBar,
    whenChip, ctrl, emptyBox, pickBar, card);

  // --- 자료 ---
  let items = [];
  const markers = new Map(); // key → {marker, el}
  let selId = null, picking = null;
  const placed = () => items.filter((it) => hasGeo(it.geo) && !filt.has(kindOf(it)));
  const load = () => { items = (model.items() || []).filter((it) => it && it.id); };

  const faceEl = (it, cls = 'wm-face') => {
    const k = kindOf(it);
    if (it.img) return el('div', { class: cls }, el('img', { src: it.img, alt: '', draggable: 'false' }));
    if (k === 'person') return el('div', { class: cls + ' noimg', style: { background: `hsl(${hue(it.name)} 45% 62%)` } }, String(it.name || '?').slice(0, 1));
    return el('div', { class: cls + ' ico' }, KINDS[k].icon);
  };
  const pinEl = (it) => {
    const k = kindOf(it);
    const e = el('div', { class: `wm-pin k-${k}${it.state ? ' s-' + it.state : ''}${it.dim ? ' dim' : ''}${selId === it.id ? ' sel' : ''}${it.geo && it.geo.zoom && it.geo.zoom <= 6 ? ' rough' : ''}`, title: it.name },
      k === 'portal' ? el('span', { class: 'wm-pulse' }) : '',
      faceEl(it),
      it.state === 'hurt' ? el('span', { class: 'wm-badge' }, '🩹') : it.state === 'dead' ? el('span', { class: 'wm-badge' }, '✝') : '',
      el('span', { class: 'wm-name' }, it.name));
    e.addEventListener('click', (ev) => { ev.stopPropagation(); select(it.id, true); });
    return e;
  };
  const clusterEl = (group) => {
    const ppl = group.filter((it) => kindOf(it) === 'person');
    const show = [...ppl, ...group.filter((it) => kindOf(it) !== 'person')].slice(0, 3);
    const e = el('div', { class: 'wm-cluster' + (ppl.length ? '' : ' things') },
      el('div', { class: 'wm-stack' }, show.map((it) => faceEl(it, 'wm-face sm'))),
      el('span', { class: 'wm-count' }, ppl.length === group.length ? `${group.length}명` : `${group.length}`));
    e.title = group.map((it) => it.name).join(', ');
    e.addEventListener('click', (ev) => { ev.stopPropagation(); openCluster(group); });
    return e;
  };

  // 화면에서 가까운 핀끼리 묶어요(멀리서 보면 한 덩어리, 확대하면 풀려요)
  let raf = 0;
  const layout = () => {
    raf = 0;
    const all = placed().sort((a, b) => KINDS[kindOf(a)].order - KINDS[kindOf(b)].order);
    const list = all.filter((it) => it.id !== selId); // 고른 핀은 묶지 않고 늘 따로 보여요
    const R = 46;
    const pts = list.map((it) => ({ it, p: map.project([+it.geo.lng, +it.geo.lat]) }));
    const used = new Set(), groups = [];
    for (let i = 0; i < pts.length; i++) {
      if (used.has(i)) continue;
      used.add(i);
      const g = [pts[i]];
      for (let j = i + 1; j < pts.length; j++) {
        if (used.has(j)) continue;
        if (Math.abs(pts[j].p.x - pts[i].p.x) < R && Math.abs(pts[j].p.y - pts[i].p.y) < R) { used.add(j); g.push(pts[j]); }
      }
      groups.push(g);
    }
    const chosen = all.find((it) => it.id === selId);
    if (chosen) groups.push([{ it: chosen }]);
    const want = new Map();
    for (const g of groups) {
      const its = g.map((x) => x.it);
      const key = its.length === 1 ? 'i:' + its[0].id + (selId === its[0].id ? ':s' : '') : 'c:' + its.map((x) => x.id).sort().join('|');
      const lng = its.reduce((s, x) => s + +x.geo.lng, 0) / its.length, lat = its.reduce((s, x) => s + +x.geo.lat, 0) / its.length;
      want.set(key, { its, lng: its.length === 1 ? +its[0].geo.lng : lng, lat: its.length === 1 ? +its[0].geo.lat : lat });
    }
    for (const [k, m] of markers) if (!want.has(k)) { m.marker.remove(); markers.delete(k); }
    for (const [k, w] of want) {
      const cur = markers.get(k);
      if (cur) { cur.marker.setLngLat([w.lng, w.lat]); continue; }
      const e = w.its.length === 1 ? pinEl(w.its[0]) : clusterEl(w.its);
      const marker = new ml.Marker({ element: e, anchor: 'center' }).setLngLat([w.lng, w.lat]).addTo(map);
      if (w.its.length === 1 && selId === w.its[0].id) e.style.zIndex = 5;
      markers.set(k, { marker, el: e });
    }
  };
  const relayout = () => { if (!raf) raf = requestAnimationFrame(layout); };
  map.on('move', relayout);
  map.on('resize', relayout);

  // 처음엔 핀이 가장 많이 모인 곳(반경 2500km)을 보여 줘요. ⤢ 는 전부
  const homeList = () => {
    const list = placed();
    if (list.length < 3) return list;
    let best = list, bestN = 0;
    for (const a of list) { const near = list.filter((b) => km({ lat: +a.geo.lat, lng: +a.geo.lng }, { lat: +b.geo.lat, lng: +b.geo.lng }) < 2500); if (near.length > bestN) { bestN = near.length; best = near; } }
    return bestN >= Math.max(2, list.length * 0.4) ? best : list;
  };
  const fitAll = (animate, home) => {
    const list = home ? homeList() : placed();
    if (!list.length) { map.jumpTo({ center: [127.5, 30], zoom: 1.6 }); return; }
    if (list.length === 1) { const g = list[0].geo; map[animate ? 'flyTo' : 'jumpTo']({ center: [+g.lng, +g.lat], zoom: Math.min(13, g.zoom || 10) }); return; }
    const b = new ml.LngLatBounds();
    for (const it of list) b.extend([+it.geo.lng, +it.geo.lat]);
    map.fitBounds(b, { padding: padding(), maxZoom: 13, animate: !!animate, duration: animate ? 900 : 0 });
  };
  const padding = () => {
    const w = host.clientWidth || innerWidth;
    const wide = w >= 900;
    const top = (topBar.offsetHeight || 100) + 46;
    const intab = host.classList.contains('wm-intab');
    return { top, bottom: (intab ? 120 : 70), left: 64, right: (wide && !card.hidden ? 400 : 64) };
  };

  // --- 고르기 · 카드 ---
  const drawTrail = (it) => {
    const has = it && Array.isArray(it.trail) && it.trail.filter(hasGeo).length >= 2;
    const data = { type: 'FeatureCollection', features: has ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: it.trail.filter(hasGeo).map((t) => [+t.lng, +t.lat]) } }, ...it.trail.filter(hasGeo).map((t, i, a) => ({ type: 'Feature', properties: { last: i === a.length - 1 ? 1 : 0 }, geometry: { type: 'Point', coordinates: [+t.lng, +t.lat] } }))] : [] };
    const src = map.getSource('trail');
    if (src) src.setData(data);
    else if (map.isStyleLoaded()) {
      map.addSource('trail', { type: 'geojson', data });
      map.addLayer({ id: 'trail-line', type: 'line', source: 'trail', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7b61ff', 'line-width': 3, 'line-opacity': 0.85, 'line-dasharray': [1, 1.6] } });
      map.addLayer({ id: 'trail-dot', type: 'circle', source: 'trail', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-stroke-color': '#7b61ff', 'circle-stroke-width': 2.5 } });
    }
    return has;
  };
  let trailOn = null;
  const select = (id, fly) => {
    selId = id;
    const it = items.find((x) => x.id === id);
    if (trailOn && trailOn !== id) { trailOn = null; drawTrail(null); }
    for (const [, m] of markers) m.marker.remove();
    markers.clear();
    layout();
    if (!it) { card.hidden = true; return; }
    showCard(it);
    if (fly && hasGeo(it.geo)) {
      const z = Math.max(map.getZoom(), Math.min(15, Math.max(9, it.geo.zoom || 10)));
      map.flyTo({ center: [+it.geo.lng, +it.geo.lat], zoom: z, padding: cardPad(), duration: 800 });
    }
  };
  const cardPad = () => { const t = (topBar.offsetHeight || 100) + 30; return (host.clientWidth || innerWidth) >= 900 ? { right: 390, top: t, bottom: 40, left: 40 } : { bottom: Math.min((card.offsetHeight || 300) + 24, (host.clientHeight || innerHeight) * 0.6), top: t, left: 30, right: 30 }; };
  const closeCard = () => { card.hidden = true; selId = null; if (trailOn) { trailOn = null; drawTrail(null); } for (const [, m] of markers) m.marker.remove(); markers.clear(); layout(); };
  const showCard = (it) => {
    const k = kindOf(it);
    const trailN = Array.isArray(it.trail) ? it.trail.filter(hasGeo).length : 0;
    const acts = [...(it.actions || [])];
    if (trailN >= 2) acts.unshift({ label: trailOn === it.id ? '🧭 지나온 길 숨기기' : `🧭 지나온 길 (${trailN}곳)`, fn: () => { trailOn = trailOn === it.id ? null : it.id; const on = drawTrail(trailOn ? it : null); if (on) { const b = new ml.LngLatBounds(); it.trail.filter(hasGeo).forEach((t) => b.extend([+t.lng, +t.lat])); map.fitBounds(b, { padding: { ...cardPad(), top: 120 }, maxZoom: 13, duration: 800 }); } showCard(it); } });
    if (model.setPin) acts.push({ label: hasGeo(it.geo) ? '📍 위치 고치기' : '📍 지도에 놓기', fn: () => startPick(it) });
    card.replaceChildren(
      el('button', { class: 'wm-x', 'aria-label': '닫기', onclick: closeCard }, '✕'),
      el('div', { class: 'wm-card-top' }, faceEl(it, 'wm-face lg'),
        el('div', { class: 'wm-card-t' }, el('b', {}, it.name), el('span', { class: 'wm-kind k-' + k }, KINDS[k].icon + ' ' + (it.sub || KINDS[k].label)),
          it.where ? el('div', { class: 'wm-where' }, '📍 ' + it.where + (hasGeo(it.geo) ? '' : ' · 지도 위치 모름')) : '')),
      (it.lines || []).filter(([, v]) => v).length ? el('div', { class: 'wm-lines' }, (it.lines || []).filter(([, v]) => v).map(([kk, v]) => el('div', { class: 'wm-line' }, el('span', {}, kk), el('span', {}, v)))) : '',
      acts.length ? el('div', { class: 'wm-acts' }, acts.map((a) => el('button', { class: 'btn small' + (a.primary ? ' primary' : ''), onclick: () => a.fn(it) }, a.label))) : '');
    card.hidden = false;
    card.scrollTop = 0;
  };
  const openCluster = (group) => {
    const b = new ml.LngLatBounds();
    for (const it of group) b.extend([+it.geo.lng, +it.geo.lat]);
    const spanKm = km({ lat: b.getSouth(), lng: b.getWest() }, { lat: b.getNorth(), lng: b.getEast() });
    if (spanKm > 0.08 && map.getZoom() < 17.5) { map.fitBounds(b, { padding: padding(), maxZoom: 17.5, duration: 700 }); return; }
    // 같은 곳에 여럿이 있으면 목록으로 보여 줘요
    listCard(`📍 ${group[0].where || '같은 곳'} · ${group.length}`, group);
  };
  const row = (it) => el('button', { class: 'wm-row', onclick: () => select(it.id, true) }, faceEl(it, 'wm-face sm'),
    el('span', { class: 'wm-row-t' }, el('b', {}, it.name), el('small', {}, [it.sub, it.where || (hasGeo(it.geo) ? '' : '위치 모름')].filter(Boolean).join(' · '))),
    hasGeo(it.geo) ? '' : el('span', { class: 'wm-tag' }, '지도 밖'));
  const listCard = (title, list) => {
    selId = null;
    card.replaceChildren(el('button', { class: 'wm-x', 'aria-label': '닫기', onclick: closeCard }, '✕'), el('div', { class: 'wm-list-h' }, title), el('div', { class: 'wm-list' }, list.map(row)));
    card.hidden = false; card.scrollTop = 0;
  };
  const openList = () => {
    const by = Object.keys(KINDS).map((k) => [k, items.filter((it) => kindOf(it) === k)]).filter(([, l]) => l.length);
    selId = null;
    card.replaceChildren(el('button', { class: 'wm-x', 'aria-label': '닫기', onclick: closeCard }, '✕'), el('div', { class: 'wm-list-h' }, `☰ 목록 · ${items.length}`),
      !items.length ? el('p', { class: 'wm-dim' }, '아직 지도에 올릴 것이 없어요.') : '',
      ...by.map(([k, l]) => el('div', { class: 'wm-list' }, el('div', { class: 'wm-list-sub' }, `${KINDS[k].icon} ${KINDS[k].label} ${l.length}`), l.map(row))));
    card.hidden = false; card.scrollTop = 0;
  };

  // --- 직접 놓기 ---
  const startPick = (it) => {
    picking = it;
    card.hidden = true;
    pickBar.replaceChildren(el('span', {}, `지도를 눌러 "${it.name}"의 위치를 정해 주세요`), el('button', { class: 'btn small', onclick: stopPick }, '취소'));
    pickBar.hidden = false;
    host.classList.add('picking');
  };
  const stopPick = () => { picking = null; pickBar.hidden = true; host.classList.remove('picking'); };
  map.on('click', async (e) => {
    if (picking) {
      const it = picking; stopPick();
      const g = { lat: +e.lngLat.lat.toFixed(6), lng: +e.lngLat.lng.toFixed(6), zoom: Math.round(map.getZoom()), src: 'manual' };
      try { await model.setPin(it, g); } catch (err) { flash('저장하지 못했어요: ' + (err.message || err)); }
      refresh();
      select(it.id, false);
      flash(`"${it.name}" 위치를 옮겼어요`);
      return;
    }
    if (!card.hidden && (host.clientWidth || innerWidth) < 900) closeCard();
    results.hidden = true;
  });
  let flashT;
  const flash = (t) => { note.textContent = t; note.hidden = false; note.classList.remove('busy'); clearTimeout(flashT); flashT = setTimeout(() => { note.hidden = true; }, 2600); };

  // --- 거르기 칩 · 찾기 ---
  const drawChips = () => {
    const have = Object.keys(KINDS).filter((k) => items.some((it) => kindOf(it) === k));
    chips.replaceChildren(...have.map((k) => {
      const n = items.filter((it) => kindOf(it) === k).length;
      return el('button', { class: 'wm-chip' + (filt.has(k) ? ' off' : ''), onclick: () => { filt.has(k) ? filt.delete(k) : filt.add(k); localStorage.setItem('gbWmOff', JSON.stringify([...filt])); drawChips(); for (const [, m] of markers) m.marker.remove(); markers.clear(); layout(); } }, `${KINDS[k].icon} ${KINDS[k].label} ${n}`);
    }));
    chips.hidden = have.length < 2;
  };
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (!q) { results.hidden = true; return; }
    const hit = items.filter((it) => [it.name, it.where, it.sub].join(' ').toLowerCase().includes(q)).slice(0, 8);
    results.replaceChildren(...(hit.length ? hit.map((it) => { const r = row(it); r.addEventListener('click', () => { results.hidden = true; search.blur(); }); return r; }) : [el('div', { class: 'wm-dim', style: { padding: '10px 12px' } }, '찾는 것이 없어요')]));
    results.hidden = false;
  });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = results.querySelector('.wm-row'); if (f) f.click(); } if (e.key === 'Escape') { search.value = ''; results.hidden = true; } });

  // --- 빈 화면 · 시점 · 위치 찾기 ---
  const drawMeta = () => {
    const w = model.when ? model.when() : '';
    whenChip.textContent = w ? '🗓 ' + w : '';
    whenChip.hidden = !w;
    const pend = model.pending ? model.pending() : 0;
    const fic = model.fictional && model.fictional();
    const nPlaced = items.filter((it) => hasGeo(it.geo)).length;
    if (!nPlaced && !pend && !resolving) {
      emptyBox.replaceChildren(el('b', {}, fic ? '이 세계는 실제 지구가 아니에요' : '아직 지도에 놓을 것이 없어요'),
        el('p', {}, fic ? '봇의 장소들이 실제 지구에 없는 곳이라 지도에 놓지 못했어요. 지구 위의 곳이 있으면 목록(☰)에서 직접 놓을 수 있어요.' : (model.empty ? model.empty() : '이야기가 진행되면 인물이 있는 곳이 여기에 핀으로 나타나요.')),
        items.length && model.setPin ? el('button', { class: 'btn small', onclick: openList }, '☰ 목록에서 직접 놓기') : '');
      emptyBox.hidden = false;
    } else emptyBox.hidden = true;
  };
  let resolving = false;
  const runResolve = async () => {
    if (resolving || !model.resolve || !(model.pending && model.pending())) return;
    resolving = true;
    note.replaceChildren(el('span', { class: 'spin' }), ` 📍 지도 위치 찾는 중… (${model.pending()}곳)`);
    note.classList.add('busy'); note.hidden = false;
    drawMeta();
    try {
      let first = true;
      await model.resolve((t) => { note.replaceChildren(el('span', { class: 'spin' }), ' ' + t); }, () => { const had = items.filter((it) => hasGeo(it.geo)).length; refresh(); if (first && !had && items.some((it) => hasGeo(it.geo))) fitAll(true, true); first = false; });
      resolving = false;
      const before = items.filter((it) => hasGeo(it.geo)).length;
      refresh();
      const after = items.filter((it) => hasGeo(it.geo)).length;
      if (!before && after && first) fitAll(true, true);
      flash(after > before ? `📍 ${after - before}곳을 지도에 놓았어요` : '📍 위치를 다 찾았어요');
    } catch (e) {
      resolving = false;
      note.classList.remove('busy');
      note.replaceChildren(`📍 위치를 찾지 못했어요: ${e.message || e} `, el('button', { class: 'btn small', onclick: () => { note.hidden = true; runResolve(); } }, '다시'));
      drawMeta();
    }
  };

  function refresh() {
    load();
    drawChips();
    drawMeta();
    for (const [, m] of markers) m.marker.remove();
    markers.clear();
    if (map.loaded() || map.isStyleLoaded()) layout();
    if (selId) { const it = items.find((x) => x.id === selId); if (it && !card.hidden) showCard(it); }
  }

  // 밝은·어두운 화면이 바뀌면 지도 색도 바꿔요
  const themeObs = new MutationObserver(() => {
    const t = themeNow();
    if (t === theme) return;
    theme = t;
    map.setStyle(mapStyle(theme));
    map.once('style.load', () => { if (fellBack) map.setPaintProperty('bg', 'background-color', PAL[theme].sea); if (trailOn) drawTrail(items.find((x) => x.id === trailOn)); });
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  load();
  drawChips();
  drawMeta();
  await new Promise((r) => { if (map.loaded()) r(); else { map.once('load', r); setTimeout(r, 6000); } });
  map.resize();
  host.querySelectorAll('.maplibregl-compact-show').forEach((x) => x.classList.remove('maplibregl-compact-show')); // 출처는 ⓘ 를 눌러서 보게 접어 둬요
  fitAll(false, true);
  layout();
  runResolve();

  return {
    map,
    refresh,
    focus(id) { const it = items.find((x) => x.id === id); if (it) select(id, true); },
    resolve: runResolve,
    destroy() { themeObs.disconnect(); try { map.remove(); } catch {} host.replaceChildren(); },
  };
}
