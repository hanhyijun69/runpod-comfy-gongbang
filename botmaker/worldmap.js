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


// ---------- 🪐 지어낸 세계(다른 차원·행성) 지도 ----------
// 세계 = {id, name, icon, blurb, palette, sea:'ocean'|'void'|'mist', seed, regions:[{name,type,x,y,w?,h?,desc}], rivers:[{name?, path:[[x,y],…]}]}
// 좌표는 0~100 (x 오른쪽, y 아래). 지도 위에서는 경도 ±35°, 위도 ±27.5° 넓이로 펼쳐요.
export const W_AREA = ['continent', 'island', 'sea', 'lake', 'mountains', 'forest', 'crystal', 'desert', 'ice', 'waste'];
export const W_POINT = ['city', 'village', 'tower', 'ruin', 'portal', 'landmark'];
export const wxy2ll = (x, y) => ({ lng: (Math.max(0, Math.min(100, +x)) - 50) * 0.7, lat: (50 - Math.max(0, Math.min(100, +y))) * 0.55 });
export const ll2wxy = (lng, lat) => ({ x: +(lng / 0.7 + 50).toFixed(2), y: +(50 - lat / 0.55).toFixed(2) });
const W_BOUNDS = [[-41, -33], [41, 33]];
// 세계 지도를 처음 볼 때 맞출 범위: 땅(대륙·섬)이 화면에 꽉 차게
function worldFit(w) {
  const land = ((w && w.regions) || []).filter((r) => r.type === 'continent' || r.type === 'island');
  if (!land.length) return [[-37, -29], [37, 29]];
  let x0 = 100, x1 = 0, y0 = 100, y1 = 0;
  for (const r of land) { x0 = Math.min(x0, r.x - (r.w || 5)); x1 = Math.max(x1, r.x + (r.w || 5)); y0 = Math.min(y0, r.y - (r.h || 4)); y1 = Math.max(y1, r.y + (r.h || 4)); }
  const a = wxy2ll(Math.max(0, x0 - 3), Math.min(100, y1 + 3)), b = wxy2ll(Math.min(100, x1 + 3), Math.max(0, y0 - 3));
  return [[a.lng, a.lat], [b.lng, b.lat]];
}
const W_PAL = {
  lavender: { light: { land: '#f8f6fc', sea: '#d8d2f2', shallow: '#e7e2f8', forest: '#dde8d3', crystal: '#e1dafd', desert: '#f2e8d2', ice: '#ffffff', waste: '#e4dce6', mount: '#8f83b8', label: '#4f4966', water: '#6d61b0', river: '#c4bbea', grid: '#c9c0e8', accent: '#7b61ff' },
    dark: { land: '#221e30', sea: '#131126', shallow: '#1a1733', forest: '#1f2a24', crystal: '#2b2550', desert: '#2c2620', ice: '#33304a', waste: '#2a2230', mount: '#8a7fc0', label: '#d4cdf0', water: '#8f86d8', river: '#2b2752', grid: '#2c2850', accent: '#9a86ff' } },
  ember: { light: { land: '#fbf1ea', sea: '#ead6d4', shallow: '#f3e3df', forest: '#e7e2cf', crystal: '#f1dcea', desert: '#f6e3c8', ice: '#fffaf6', waste: '#e8d6d2', mount: '#b0786a', label: '#5a3d3a', water: '#a0605a', river: '#e2c3bd', grid: '#e3c9c3', accent: '#e0714f' },
    dark: { land: '#2a1d1e', sea: '#170e12', shallow: '#21151a', forest: '#262419', crystal: '#33202d', desert: '#33261b', ice: '#3a2e30', waste: '#2f1f22', mount: '#c0806c', label: '#f0d8d0', water: '#d08a78', river: '#3a2228', grid: '#3a2428', accent: '#ff8a62' } },
  verdant: { light: { land: '#f3f8ee', sea: '#cfe2e4', shallow: '#e0eeef', forest: '#d2e6c7', crystal: '#dcefe9', desert: '#efe9d0', ice: '#ffffff', waste: '#e2e2d8', mount: '#6f9a7d', label: '#38503f', water: '#4f8890', river: '#b9d7da', grid: '#c4dad6', accent: '#3fa77a' },
    dark: { land: '#1b2420', sea: '#0e191b', shallow: '#132225', forest: '#1d3326', crystal: '#1b3330', desert: '#2a281d', ice: '#2a3433', waste: '#24261f', mount: '#78b08c', label: '#d3eadb', water: '#6fb3bb', river: '#1d3538', grid: '#1e3030', accent: '#4fd39a' } },
  crystal: { light: { land: '#f4f2ff', sea: '#d3ccf6', shallow: '#e3def9', forest: '#dfe9f6', crystal: '#d7f1f7', desert: '#efe6f2', ice: '#ffffff', waste: '#e4dcee', mount: '#7d77c4', label: '#463f75', water: '#5f56b8', river: '#c0b7ee', grid: '#c8c0ef', accent: '#3fc6e0' },
    dark: { land: '#201c35', sea: '#100d24', shallow: '#18143a', forest: '#1c2440', crystal: '#16344a', desert: '#2a2238', ice: '#302d50', waste: '#261f36', mount: '#8f88e0', label: '#ddd8ff', water: '#8f86e8', river: '#251f55', grid: '#28225a', accent: '#5fe0f5' } },
  abyss: { light: { land: '#e9e5f0', sea: '#3a3352', shallow: '#4a4266', forest: '#dcd8e2', crystal: '#d9d0f0', desert: '#e6e0e0', ice: '#f6f4fa', waste: '#d8d0dc', mount: '#6e6690', label: '#3b3550', water: '#c9c0f0', river: '#8a80b0', grid: '#504870', accent: '#a07bff' },
    dark: { land: '#1d1a26', sea: '#06050a', shallow: '#0e0c16', forest: '#1d2120', crystal: '#251d3a', desert: '#24201f', ice: '#2a2833', waste: '#221a26', mount: '#7a70a8', label: '#cfc8e8', water: '#9a8fd8', river: '#1a1630', grid: '#161226', accent: '#b494ff' } },
  sand: { light: { land: '#fbf5e8', sea: '#d6e0ef', shallow: '#e5ebf4', forest: '#e3e6cf', crystal: '#e6e3f5', desert: '#f3e2bf', ice: '#ffffff', waste: '#ebe1d2', mount: '#b08f6a', label: '#55483a', water: '#5a76a8', river: '#c4d2e8', grid: '#e0d6c4', accent: '#d39a3f' },
    dark: { land: '#29241c', sea: '#0f1420', shallow: '#151c2a', forest: '#262a1d', crystal: '#2a2638', desert: '#3a2f1c', ice: '#333028', waste: '#2e271f', mount: '#c49e72', label: '#f0e4d0', water: '#7f9bd0', river: '#1e2740', grid: '#332c22', accent: '#f0b357' } },
};
export const W_PALETTES = Object.keys(W_PAL);
function rng(seed) { let a = 0; for (const ch of String(seed)) a = (a * 31 + ch.codePointAt(0)) | 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// 울퉁불퉁한 해안선: 타원 + 여러 겹의 물결
function blob(r, cx, cy, w, h, rough = 1) {
  const harm = [];
  for (let k = 2; k <= 11; k++) harm.push([k, (0.22 / k) * (0.6 + r()) * rough, r() * Math.PI * 2]);
  for (let k = 14; k <= 30; k += 3) harm.push([k, 0.018 * rough * (0.5 + r()), r() * Math.PI * 2]);
  const pts = [];
  const N = 120;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    let f = 1; for (const [k, a, p] of harm) f += a * Math.sin(k * t + p);
    f = Math.max(0.45, f);
    const p = wxy2ll(cx + Math.cos(t) * w * f, cy + Math.sin(t) * h * f);
    pts.push([p.lng, p.lat]);
  }
  pts.push(pts[0]);
  return pts;
}
const inEllipse = (r, cx, cy, w, h) => { for (;;) { const a = r() * 2 - 1, b = r() * 2 - 1; if (a * a + b * b <= 0.85) return [cx + a * w, cy + b * h]; } };
const F = (geometry, properties = {}) => ({ type: 'Feature', properties, geometry });
const FC = (features) => ({ type: 'FeatureCollection', features });
const geoCache = new Map();
export function worldGeo(w) {
  const key = w.id + ':' + (w.seed || '') + ':' + JSON.stringify(w.regions || []).length + ':' + JSON.stringify(w.rivers || []).length;
  if (geoCache.has(key)) return geoCache.get(key);
  const r = rng(w.id + ':' + (w.seed || 1));
  const out = { land: [], shallow: [], lake: [], zone: [], marks: [], dots: [], rivers: [], labels: [], points: [], grid: [], stars: [] };
  const regs = (w.regions || []).filter((x) => x && Number.isFinite(+x.x) && Number.isFinite(+x.y));
  const size = (x, d) => Math.max(1.2, Math.min(40, +x || d));
  for (const g of regs.filter((x) => ['continent', 'island'].includes(x.type))) {
    const ww = size(g.w, g.type === 'island' ? 5 : 18), hh = size(g.h, g.type === 'island' ? 4 : 14);
    out.shallow.push(F({ type: 'Polygon', coordinates: [blob(rng(w.id + g.name + 's'), +g.x, +g.y, ww * 1.1 + 1.2, hh * 1.1 + 1.2, 0.8)] }));
    out.land.push(F({ type: 'Polygon', coordinates: [blob(rng(w.id + g.name), +g.x, +g.y, ww, hh, 1)] }));
  }
  for (const g of regs.filter((x) => ['forest', 'crystal', 'desert', 'ice', 'waste', 'mountains'].includes(x.type))) {
    const rr = rng(w.id + g.name + 'z');
    const ww = size(g.w, 7), hh = size(g.h, 5);
    if (g.type !== 'mountains') out.zone.push(F({ type: 'Polygon', coordinates: [blob(rr, +g.x, +g.y, ww, hh, 0.7)] }, { t: g.type }));
    const n = Math.min(90, Math.round((ww * hh) / (g.type === 'mountains' ? 3.2 : 4.5)) + 6);
    for (let i = 0; i < n; i++) {
      const [px, py] = inEllipse(rr, +g.x, +g.y, ww * 0.95, hh * 0.95);
      if (g.type === 'mountains') {
        const s = 0.7 + rr() * 0.8;
        out.marks.push(F({ type: 'LineString', coordinates: [[px - 0.75 * s, py + 0.45 * s], [px - 0.1 * s, py - 0.6 * s], [px + 0.2 * s, py - 0.15 * s], [px + 0.35 * s, py - 0.4 * s], [px + 0.85 * s, py + 0.45 * s]].map(([a, b]) => { const p = wxy2ll(a, b); return [p.lng, p.lat]; }) }, { t: 'mountains' }));
      } else if (g.type === 'waste') {
        const a = rr() * Math.PI, l = 0.6 + rr();
        out.marks.push(F({ type: 'LineString', coordinates: [[px, py], [px + Math.cos(a) * l * 0.5, py + Math.sin(a) * l * 0.5 + 0.2], [px + Math.cos(a) * l, py + Math.sin(a) * l]].map(([a2, b]) => { const p = wxy2ll(a2, b); return [p.lng, p.lat]; }) }, { t: 'waste' }));
      } else { const p = wxy2ll(px, py); out.dots.push(F({ type: 'Point', coordinates: [p.lng, p.lat] }, { t: g.type, s: rr() })); }
    }
  }
  for (const g of regs.filter((x) => ['lake', 'sea'].includes(x.type))) {
    if (g.type === 'lake') out.lake.push(F({ type: 'Polygon', coordinates: [blob(rng(w.id + g.name + 'l'), +g.x, +g.y, size(g.w, 3), size(g.h, 2.4), 0.6)] }));
  }
  for (const rv of w.rivers || []) {
    const path = (rv.path || []).filter((p) => Array.isArray(p) && p.length >= 2);
    if (path.length < 2) continue;
    // 점 사이를 살짝 굽이치게
    const rr = rng(w.id + (rv.name || '') + 'r');
    const pts = [];
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, ay] = path[i], [bx, by] = path[i + 1];
      for (let k = 0; k < 6; k++) { const t = k / 6; const wob = Math.sin(t * Math.PI) * (rr() - 0.5) * 1.6; pts.push([ax + (bx - ax) * t + wob * (by - ay) / 10, ay + (by - ay) * t - wob * (bx - ax) / 10]); }
    }
    pts.push(path[path.length - 1]);
    out.rivers.push(F({ type: 'LineString', coordinates: pts.map(([a, b]) => { const p = wxy2ll(a, b); return [p.lng, p.lat]; }) }, { name: rv.name || '' }));
  }
  for (const g of regs) {
    const p = wxy2ll(g.x, g.y);
    if (W_POINT.includes(g.type)) out.points.push(F({ type: 'Point', coordinates: [p.lng, p.lat] }, { name: g.name, t: g.type, desc: g.desc || '' }));
    else { const q = g.type === 'continent' ? wxy2ll(g.x, g.y - (+g.h || 10) * 0.6) : p; out.labels.push(F({ type: 'Point', coordinates: [q.lng, q.lat] }, { name: g.name, t: g.type, desc: g.desc || '', big: (+g.w || 0) * (+g.h || 0) })); }
  }
  for (let v = 0; v <= 100; v += 10) {
    const a = wxy2ll(v, 0), b = wxy2ll(v, 100), c = wxy2ll(0, v), d = wxy2ll(100, v);
    out.grid.push(F({ type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] }), F({ type: 'LineString', coordinates: [[c.lng, c.lat], [d.lng, d.lat]] }));
  }
  if (w.sea === 'void' || w.sea === 'mist') { const rs = rng(w.id + 'stars'); for (let i = 0; i < 260; i++) { const p = wxy2ll(rs() * 100, rs() * 100); out.stars.push(F({ type: 'Point', coordinates: [p.lng, p.lat] }, { s: rs() })); } }
  const res = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, FC(v)]));
  geoCache.set(key, res);
  return res;
}
export function worldStyle(w, theme) {
  const c = (W_PAL[w.palette] || W_PAL.lavender)[theme === 'dark' ? 'dark' : 'light'];
  const g = worldGeo(w);
  const src = (k) => ({ type: 'geojson', data: g[k] });
  const zone = { forest: c.forest, crystal: c.crystal, desert: c.desert, ice: c.ice, waste: c.waste };
  const T = ['get', 't'];
  const zi = (a, b) => ['interpolate', ['linear'], ['zoom'], 3, a, 8, b];
  return {
    version: 8,
    glyphs: OFM + '/fonts/{fontstack}/{range}.pbf',
    sources: Object.fromEntries(Object.keys(g).map((k) => [k, src(k)])),
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.sea } },
      { id: 'stars', type: 'circle', source: 'stars', paint: { 'circle-radius': ['+', 0.4, ['*', ['get', 's'], 1.3]], 'circle-color': c.water, 'circle-opacity': ['*', ['get', 's'], w.sea === 'mist' ? 0.35 : 0.7], 'circle-blur': 0.4 } },
      { id: 'grid', type: 'line', source: 'grid', paint: { 'line-color': c.grid, 'line-width': 0.7, 'line-dasharray': [2, 4], 'line-opacity': 0.8 } },
      { id: 'shallow', type: 'fill', source: 'shallow', paint: { 'fill-color': c.shallow, 'fill-opacity': w.sea === 'void' ? 0.55 : 1 } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': c.land } },
      { id: 'zone', type: 'fill', source: 'zone', paint: { 'fill-color': ['match', T, 'forest', zone.forest, 'crystal', zone.crystal, 'desert', zone.desert, 'ice', zone.ice, zone.waste], 'fill-opacity': 0.95 } },
      { id: 'lake', type: 'fill', source: 'lake', paint: { 'fill-color': c.sea } },
      { id: 'river', type: 'line', source: 'rivers', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.river, 'line-width': zi(1.2, 5) } },
      { id: 'dots', type: 'circle', source: 'dots', paint: {
        'circle-radius': zi(['+', 1, ['get', 's']], ['+', 3, ['*', 2, ['get', 's']]]),
        'circle-color': ['match', T, 'forest', c.mount, 'crystal', c.accent, 'desert', c.mount, c.label],
        'circle-opacity': ['match', T, 'forest', 0.28, 'crystal', 0.55, 'desert', 0.18, 0.25],
        'circle-stroke-width': ['match', T, 'crystal', 0.8, 0], 'circle-stroke-color': c.land } },
      { id: 'marks', type: 'line', source: 'marks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', T, 'mountains', c.mount, c.label], 'line-width': zi(1, 2.4), 'line-opacity': ['match', T, 'mountains', 0.85, 0.35] } },
      { id: 'pts', type: 'circle', source: 'points', paint: {
        'circle-radius': ['match', T, 'city', 5.5, 'tower', 5, 'portal', 6, 'ruin', 4.5, 4],
        'circle-color': ['match', T, 'portal', c.accent, 'ruin', c.land, c.label],
        'circle-stroke-color': ['match', T, 'portal', c.land, 'ruin', c.label, c.land], 'circle-stroke-width': ['match', T, 'ruin', 1.6, 2] } },
      { id: 'lbl-area', type: 'symbol', source: 'labels', filter: ['match', T, ['continent', 'island'], true, false],
        layout: { 'text-field': ['get', 'name'], 'text-font': F_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 3, ['match', T, 'continent', 15, 11], 7, ['match', T, 'continent', 24, 16]], 'text-letter-spacing': 0.3, 'text-max-width': 14, 'symbol-sort-key': ['-', 0, ['get', 'big']] },
        paint: { 'text-color': c.label, 'text-opacity': 0.75, 'text-halo-color': c.land, 'text-halo-width': 1.6 } },
      { id: 'lbl-water', type: 'symbol', source: 'labels', filter: ['match', T, ['sea', 'lake'], true, false],
        layout: { 'text-field': ['get', 'name'], 'text-font': F_IT, 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 7, 15], 'text-letter-spacing': 0.2, 'text-max-width': 12 },
        paint: { 'text-color': c.water, 'text-halo-color': c.sea, 'text-halo-width': 1.2 } },
      { id: 'lbl-zone', type: 'symbol', source: 'labels', minzoom: 3.6, filter: ['match', T, ['mountains', 'forest', 'crystal', 'desert', 'ice', 'waste'], true, false],
        layout: { 'text-field': ['get', 'name'], 'text-font': F_IT, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10.5, 8, 14], 'text-letter-spacing': 0.12, 'text-max-width': 8 },
        paint: { 'text-color': c.label, 'text-opacity': 0.8, 'text-halo-color': c.land, 'text-halo-width': 1.4 } },
      { id: 'lbl-pts', type: 'symbol', source: 'points',
        layout: { 'text-field': ['get', 'name'], 'text-font': F_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10.5, 8, 14], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 7, 'text-optional': true },
        paint: { 'text-color': c.label, 'text-halo-color': c.land, 'text-halo-width': 1.6 } },
    ],
  };
}

export const WORLD_GEN_SYSTEM = `너는 판타지 지도 제작자야. 롤플레이 봇 설정을 바탕으로, 지구가 아닌 세계(다른 차원·행성·이계) 하나의 지도를 지어. 보는 사람이 "이 세계에 가 보고 싶다"고 느끼게, 설정과 딱 맞게.
- 좌표는 0~100 (x 오른쪽, y 아래쪽). 땅은 가운데 쪽(대략 10~90)에 두고 가장자리는 바다(또는 허공)로 남겨.
- regions: 지역과 장소 목록. type은 다음 중 하나:
  영역(가운데 x,y와 반지름 w,h가 필요): "continent"(대륙, w·h 12~32), "island"(섬, 2~7), "sea"(바다 이름표만), "lake"(호수, 2~5), "mountains"(산맥), "forest"(숲), "crystal"(수정·빛나는 숲 같은 신비한 지대), "desert"(사막·황무지), "ice"(얼음), "waste"(무너진 땅·폐허 지대·저주받은 땅).
  점(x,y만): "city"(도시), "village"(마을), "tower"(탑·성), "ruin"(폐허), "portal"(균열·관문·문), "landmark"(그 밖의 이름난 곳).
- 대륙·섬 2~6개, 지형 영역 6~14개, 점 8~18개. 산맥·숲 같은 영역과 점은 반드시 땅(대륙·섬) 안쪽에 둬. 끝난 세계나 무너진 세계면 폐허·waste를 많이, 살아 있는 세계면 도시·마을을 많이.
- 설정에 나온 장소·도시·탑·관문은 이름 그대로 꼭 넣고, 빈 곳은 설정과 어울리게 새로 지어(한국어 이름, 그 세계 말맛이 나게).
- desc: 장소마다 한 줄(어떤 곳인지, 30자 안쪽).
- rivers: 0~5개. 산맥에서 바다로 흐르게 path [[x,y],…] 3~6점.
- palette: 세계 분위기에 맞는 색 하나 — "lavender"(차분한 보라, 기본), "ember"(불타 버린·붉은), "verdant"(숲·초록·살아 있는), "crystal"(수정·푸른 보라·신비), "abyss"(어둠·허공·끝난 세계), "sand"(사막·황금빛).
- sea: "ocean"(바다), "void"(바다 대신 끝없는 허공·어둠, 별처럼 반짝임), "mist"(안개 바다).
- icon: 그 세계를 나타내는 이모지 하나. blurb: 한 줄 소개(40자 안쪽).
JSON만 답해: {"name":"","icon":"","blurb":"","palette":"lavender","sea":"ocean","regions":[{"name":"","type":"continent","x":50,"y":50,"w":20,"h":15,"desc":""},{"name":"","type":"city","x":48,"y":52,"desc":""}],"rivers":[{"name":"","path":[[40,40],[45,50],[42,62]]}]}`;
// 지어 둔 세계들을 위치 찾기 AI에게 알려 줄 때 쓰는 글
export function worldsBrief(worlds) {
  return (worlds || []).map((w) => `## ${w.name} (지어 둔 세계 지도)\n지역·장소: ${(w.regions || []).map((g) => `${g.name}[${g.type}](${Math.round(g.x)},${Math.round(g.y)})`).join(', ')}`).join('\n');
}
export const GEO_WORLDS_RULE = `
- 지구가 아닌 세계(다른 차원·행성·이계·끝난 세계)에 있는 곳은 "real": false 와 함께 "world": 그 세계 이름을 적어. 그 세계의 지도가 "지어 둔 세계 지도"로 주어졌으면 그 지도 좌표(0~100, x 오른쪽·y 아래)로 "x","y"를 적어. 주어진 지역·장소 이름과 같으면 그 좌표 그대로, 아니면 어울리는 곳(땅 위)에. 그 세계 전체를 설명하는 항목(세계 이름 자체)은 "world"만 적고 x,y는 비워.`;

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
  // 지금 보는 세계: 'earth' 또는 지어낸 세계의 id
  const worldList = () => (model.worlds ? model.worlds() : []) || [];
  const worldById = (id) => worldList().find((w) => w.id === id);
  let cur = (model.initialWorld && model.initialWorld()) || '';
  if (cur && cur !== 'earth' && !worldById(cur)) cur = '';
  if (!cur) { // 처음이면 핀이 가장 많은 세계부터 (지구에 하나라도 있으면 지구)
    const cnt = {};
    for (const it of model.items() || []) if (it && it.geo && Number.isFinite(+it.geo.lat)) { const w = it.geo.world || 'earth'; cnt[w] = (cnt[w] || 0) + 1; }
    cur = cnt.earth ? 'earth' : (Object.entries(cnt).filter(([id]) => worldById(id)).sort((a, b) => b[1] - a[1])[0] || ['earth'])[0];
  }
  const styleFor = () => (cur === 'earth' ? mapStyle(theme) : worldStyle(worldById(cur), theme));
  const map = new ml.Map({
    container: box, style: styleFor(), center: [127.5, 30], zoom: 1.6, minZoom: 0.6, maxZoom: 19,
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
    if (cur === 'earth' && (sid === 'omt' || /planet/.test(msg))) fallBack();
  });
  // 나중에라도 타일이 들어오면 원래 색으로
  map.on('sourcedata', (e) => { if (cur === 'earth' && fellBack && e.sourceId === 'omt' && e.tile) { fellBack = false; try { map.setPaintProperty('bg', 'background-color', PAL[theme].land); } catch {} } });

  // --- 위에 겹치는 화면 조각들 ---
  const search = el('input', { type: 'search', class: 'wm-search', placeholder: '인물·장소 찾기' });
  const results = el('div', { class: 'wm-results', hidden: true });
  const chips = el('div', { class: 'wm-chips' });
  const note = el('div', { class: 'wm-note', hidden: true });
  const whenChip = el('div', { class: 'wm-when', hidden: true });
  const timeBar = el('div', { class: 'wm-time', hidden: true });
  const card = el('div', { class: 'wm-card', hidden: true });
  const pickBar = el('div', { class: 'wm-pick', hidden: true });
  const emptyBox = el('div', { class: 'wm-empty', hidden: true });
  const topBar = el('div', { class: 'wm-top' }, model.head || '', el('div', { class: 'wm-sbox' }, search, results), chips, note);
  const worldPill = el('button', { class: 'wm-world', onclick: () => openWorlds() });
  const ctrl = el('div', { class: 'wm-ctrl' },
    el('button', { title: '확대', 'aria-label': '확대', onclick: () => map.zoomIn() }, '+'),
    el('button', { title: '축소', 'aria-label': '축소', onclick: () => map.zoomOut() }, '−'),
    el('button', { title: '모두 보기', 'aria-label': '모두 보기', onclick: () => fitAll(true) }, '⤢'),
    el('button', { title: '목록', 'aria-label': '목록', onclick: () => openList() }, '☰'));
  host.replaceChildren(box,
    topBar,
    el('div', { class: 'wm-bl' }, timeBar, worldPill, whenChip), ctrl, emptyBox, pickBar, card);

  // --- 자료 ---
  let items = [];
  const markers = new Map(); // key → {marker, el}
  let selId = null, picking = null;
  const worldOfIt = (it) => (it.geo && it.geo.world) || 'earth';
  // 🕰 시간 슬라이더: 날짜(day)가 있는 핀은 그 날이 되어야 나타나고, 균열은 날이 갈수록 번져요. null = 지금(맨 끝)
  let scrub = null;
  const fxOn = () => document.documentElement.dataset.fx !== 'off';
  const dayNow = () => (model.today ? model.today() : null);
  const scrubDay = () => (scrub == null ? dayNow() : scrub);
  const visibleAt = (it) => { const d = scrubDay(); return it.day == null || d == null || it.day <= d; };
  let opening = new Set();
  const placed = () => items.filter((it) => hasGeo(it.geo) && worldOfIt(it) === cur && !filt.has(kindOf(it)) && visibleAt(it));
  const load = () => { items = (model.items() || []).filter((it) => it && it.id); };

  const faceEl = (it, cls = 'wm-face', icon = '') => {
    const k = kindOf(it);
    if (icon) return el('div', { class: cls + ' ico' }, icon);
    if (it.img) return el('div', { class: cls }, el('img', { src: it.img, alt: '', draggable: 'false' }));
    if (k === 'person') return el('div', { class: cls + ' noimg', style: { background: `hsl(${hue(it.name)} 45% 62%)` } }, String(it.name || '?').slice(0, 1));
    return el('div', { class: cls + ' ico' }, KINDS[k].icon);
  };
  const pinEl = (it) => {
    const k = kindOf(it);
    const fx = it.fx && fxOn() ? it.fx : null, dd = scrubDay();
    const age = it.day != null && dd != null ? Math.max(0, dd - it.day) : 0;
    const broken = !!(it.fx && it.fx.seal && it.fx.brokenDay != null && dd != null && dd >= it.fx.brokenDay);
    const e = el('div', { class: `${fx && fx.seal ? 'wm-seal' + (broken ? ' broken' : '') + ' ' : ''}${fx && fx.rift ? 'wm-riftpin ' : ''}${opening.has(it.id) ? 'opening ' : ''}wm-pin k-${k}${it.state ? ' s-' + it.state : ''}${it.dim ? ' dim' : ''}${selId === it.id ? ' sel' : ''}${it.geo && it.geo.zoom && it.geo.zoom <= 6 ? ' rough' : ''}`, title: it.name },
      k === 'portal' ? el('span', { class: 'wm-pulse' }) : '',
      fx && fx.rift ? el('span', { class: 'wm-rift', style: { '--sp': Math.min(150, 64 + age * 9) + 'px' } }) : '',
      faceEl(it, 'wm-face', fx && fx.seal ? (broken ? '💥' : '🪨') : ''),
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
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); // 카드 때문에 남은 여백이 있으면 맞추기가 안 돼요
    if (cur !== 'earth') { map.fitBounds(worldFit(worldById(cur)), { padding: padding(), animate: !!animate, duration: animate ? 900 : 0 }); return; }
    const list = home ? homeList() : placed();
    if (!list.length) { if (cur !== 'earth') map.fitBounds([[-37, -29], [37, 29]], { padding: padding(), animate: false }); else map.jumpTo({ center: [127.5, 30], zoom: 1.6 }); return; }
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
    const pts = it && Array.isArray(it.trail) ? it.trail.filter((t) => hasGeo(t) && (t.world || 'earth') === cur) : [];
    const has = pts.length >= 2;
    const data = { type: 'FeatureCollection', features: has ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map((t) => [+t.lng, +t.lat]) } }, ...pts.map((t, i, a) => ({ type: 'Feature', properties: { last: i === a.length - 1 ? 1 : 0 }, geometry: { type: 'Point', coordinates: [+t.lng, +t.lat] } }))] : [] };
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
      const z = it.geo.world ? Math.max(map.getZoom(), 3.6) : Math.max(map.getZoom(), Math.min(15, Math.max(9, it.geo.zoom || 10)));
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
  const worldTag = (it) => { const id = worldOfIt(it); if (id === cur) return ''; const w = id === 'earth' ? { icon: '🌍', name: '지구' } : worldById(id); return w ? el('span', { class: 'wm-tag' }, `${w.icon || '🗺'} ${w.name}`) : ''; };
  const goTo = (it) => switchWorld(hasGeo(it.geo) ? worldOfIt(it) : cur, () => select(it.id, true));
  const row = (it) => el('button', { class: 'wm-row', onclick: () => goTo(it) }, faceEl(it, 'wm-face sm'),
    el('span', { class: 'wm-row-t' }, el('b', {}, it.name), el('small', {}, [it.sub, it.where || (hasGeo(it.geo) ? '' : '위치 모름')].filter(Boolean).join(' · '))),
    hasGeo(it.geo) ? worldTag(it) : el('span', { class: 'wm-tag' }, it.geo && it.geo.worldHint ? `${it.geo.worldHint} · 지도 없음` : '지도 밖'));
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
      const g = { lat: +e.lngLat.lat.toFixed(6), lng: +e.lngLat.lng.toFixed(6), zoom: Math.round(map.getZoom()), src: 'manual', ...(cur !== 'earth' ? { world: cur, ...ll2wxy(e.lngLat.lng, e.lngLat.lat) } : { world: undefined }) };
      try { await model.setPin(it, g); } catch (err) { flash('저장하지 못했어요: ' + (err.message || err)); }
      refresh();
      select(it.id, false);
      flash(`"${it.name}" 위치를 옮겼어요`);
      return;
    }
    if (cur !== 'earth') {
      const f = map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ['pts', 'lbl-pts', 'lbl-area', 'lbl-zone', 'lbl-water'].filter((id) => map.getLayer(id)) })[0];
      if (f && f.properties && f.properties.name) { regionCard(f.properties); results.hidden = true; return; }
    }
    if (!card.hidden && (host.clientWidth || innerWidth) < 900) closeCard();
    results.hidden = true;
  });
  const R_LABEL = { continent: '대륙', island: '섬', sea: '바다', lake: '호수', mountains: '산맥', forest: '숲', crystal: '신비한 땅', desert: '사막·황무지', ice: '얼음 땅', waste: '무너진 땅', city: '도시', village: '마을', tower: '탑·성', ruin: '폐허', portal: '균열·관문', landmark: '이름난 곳' };
  const regionCard = (pr) => {
    selId = null;
    const w = worldById(cur);
    const here = placed().filter((it) => it.where && (it.where.includes(pr.name) || pr.name.includes(it.where)));
    card.replaceChildren(el('button', { class: 'wm-x', 'aria-label': '닫기', onclick: closeCard }, '✕'),
      el('div', { class: 'wm-card-top' }, el('div', { class: 'wm-face lg ico' }, pr.t === 'portal' ? '🌀' : pr.t === 'city' ? '🏙' : pr.t === 'tower' ? '🗼' : pr.t === 'ruin' ? '🏚' : pr.t === 'village' ? '🏘' : w ? w.icon || '🗺' : '🗺'),
        el('div', { class: 'wm-card-t' }, el('b', {}, pr.name), el('span', { class: 'wm-kind' }, `${w ? (w.icon || '') + ' ' + w.name : ''} · ${R_LABEL[pr.t] || '지역'}`))),
      pr.desc ? el('div', { class: 'wm-lines' }, el('div', { class: 'wm-line one' }, el('span', {}, pr.desc))) : '',
      here.length ? el('div', { class: 'wm-list' }, el('div', { class: 'wm-list-sub' }, `여기 있는 것 ${here.length}`), here.map(row)) : '');
    card.hidden = false; card.scrollTop = 0;
  };
  // 🌍 세계 고르기: 지구 + 지어 둔 세계 + 지도가 아직 없는 세계(지어 주기)
  const drawWorldPill = () => {
    const w = cur === 'earth' ? { icon: '🌍', name: '지구' } : worldById(cur) || { icon: '🗺', name: '?' };
    worldPill.replaceChildren(el('span', {}, w.icon || '🗺'), el('b', {}, w.name), el('span', { class: 'wm-world-s' }, worldList().length || (model.worldHints && model.worldHints().length) ? '⇄' : ''));
    worldPill.hidden = !model.worlds;
  };
  const switchWorld = (id, then) => {
    if (id === cur) { if (then) then(); return; }
    cur = id; fellBack = false;
    for (const [, m] of markers) m.marker.remove(); markers.clear();
    if (trailOn) { trailOn = null; }
    selId = null; card.hidden = true;
    map.setMinZoom(cur === 'earth' ? 0.6 : 1.5); map.setMaxZoom(cur === 'earth' ? 19 : 9.5);
    map.setMaxBounds(cur === 'earth' ? null : [[-70, -48], [70, 48]]);
    map.setStyle(styleFor(), { diff: false });
    map.once('style.load', () => { fitAll(false, placed().length >= 2); layout(); drawChips(); drawMeta(); drawWorldPill(); if (model.onWorld) model.onWorld(cur); if (then) then(); });
    drawWorldPill();
  };
  let worldBusy = false;
  const worldJob = async (label, fn) => {
    if (worldBusy) return;
    worldBusy = true;
    note.replaceChildren(el('span', { class: 'spin' }), ' ' + label); note.classList.add('busy'); note.hidden = false;
    try { const id = await fn((t) => note.replaceChildren(el('span', { class: 'spin' }), ' ' + t)); worldBusy = false; note.classList.remove('busy'); refresh(); setTimeout(runResolve, 400); if (id) { if (id === cur) { map.setStyle(styleFor(), { diff: false }); map.once('style.load', () => { layout(); }); } else switchWorld(id); } flash('🗺 세계 지도를 그렸어요'); }
    catch (e) { worldBusy = false; note.classList.remove('busy'); note.replaceChildren(`🗺 세계 지도를 못 그렸어요: ${e.message || e} `, el('button', { class: 'btn small', onclick: () => { note.hidden = true; } }, '닫기')); }
  };
  const openWorlds = () => {
    if (!model.worlds) return;
    selId = null;
    const ws = worldList();
    const count = (id) => items.filter((it) => hasGeo(it.geo) && worldOfIt(it) === id).length;
    const wrow = (w) => el('button', { class: 'wm-row' + (cur === w.id ? ' on' : ''), onclick: () => { closeCard(); switchWorld(w.id); } },
      el('div', { class: 'wm-face sm ico' }, w.icon || '🗺'),
      el('span', { class: 'wm-row-t' }, el('b', {}, w.name), el('small', {}, [w.blurb, `핀 ${count(w.id)}`].filter(Boolean).join(' · '))),
      cur === w.id ? el('span', { class: 'wm-tag' }, '보는 중') : '');
    const hints = (model.worldHints ? model.worldHints() : []).filter((x) => !ws.some((w) => w.name === x.name));
    const cw = cur !== 'earth' && worldById(cur);
    card.replaceChildren(el('button', { class: 'wm-x', 'aria-label': '닫기', onclick: closeCard }, '✕'), el('div', { class: 'wm-list-h' }, '🗺 세계 고르기'),
      el('div', { class: 'wm-list' }, wrow({ id: 'earth', name: '지구', icon: '🌍', blurb: '실제 세계지도' }), ws.map(wrow)),
      cw && model.worldAct ? el('div', { class: 'wm-acts' },
        el('button', { class: 'btn small', onclick: () => { closeCard(); worldJob(`${cw.name} 지도를 다시 짓는 중…`, (n) => model.worldAct(cw.id, 'regen', n)); } }, `↻ ${cw.name} 다시 짓기`),
        el('button', { class: 'btn small', onclick: async () => { await model.worldAct(cw.id, 'color'); map.setStyle(styleFor(), { diff: false }); map.once('style.load', layout); } }, '🎨 색 바꾸기'),
        el('button', { class: 'btn small danger', onclick: async () => { if (!confirm(`${cw.name} 지도를 지울까요? 그 세계에 놓은 핀도 지도에서 빠져요.`)) return; await model.worldAct(cw.id, 'delete'); closeCard(); refresh(); switchWorld('earth'); } }, '지우기')) : '',
      model.newWorld ? el('div', { class: 'wm-list' }, el('div', { class: 'wm-list-sub' }, '✨ 다른 세계 지도 짓기'),
        hints.map((x) => el('button', { class: 'wm-row', onclick: () => { closeCard(); worldJob(`${x.name} 지도를 짓는 중… (AI가 설정을 읽고 땅·바다·도시를 지어요)`, (n) => model.newWorld(x.name, n)); } },
          el('div', { class: 'wm-face sm ico' }, '✨'), el('span', { class: 'wm-row-t' }, el('b', {}, `${x.name} 지도 짓기`), el('small', {}, x.count ? `이 세계에 있는 것 ${x.count}개가 기다리는 중` : '로어북에 나오는 세계')))),
        el('button', { class: 'wm-row', onclick: () => { const n = prompt('어떤 세계의 지도를 지을까요? (세계 이름)'); if (n && n.trim()) { closeCard(); worldJob(`${n.trim()} 지도를 짓는 중…`, (f) => model.newWorld(n.trim(), f)); } } },
          el('div', { class: 'wm-face sm ico' }, '＋'), el('span', { class: 'wm-row-t' }, el('b', {}, '새 세계 이름으로 짓기'), el('small', {}, '로어북 설정을 읽고 AI가 지도를 지어요')))) : '');
    card.hidden = false; card.scrollTop = 0;
  };
  let flashT;
  const flash = (t) => { note.textContent = t; note.hidden = false; note.classList.remove('busy'); clearTimeout(flashT); flashT = setTimeout(() => { if (!note.classList.contains('busy')) note.hidden = true; }, 2600); };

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
    const nPlaced = items.filter((it) => hasGeo(it.geo) && worldOfIt(it) === cur).length;
    const hints = model.worldHints ? model.worldHints().filter((x) => !worldList().some((w) => w.name === x.name)) : [];
    const elsewhere = items.some((it) => hasGeo(it.geo) && worldOfIt(it) !== cur);
    if (cur === 'earth' && !nPlaced && !pend && !resolving) {
      const worldy = (fic || hints.length || elsewhere) && model.worlds;
      emptyBox.replaceChildren(el('b', {}, fic || worldy ? '이 이야기의 무대는 지구 밖이에요' : '아직 지도에 놓을 것이 없어요'),
        el('p', {}, worldy ? (elsewhere ? '다른 세계 지도에 핀이 있어요. 왼쪽 아래 🌍 버튼으로 세계를 바꿔 보세요.' : 'AI가 로어북 설정을 읽고 그 세계의 지도를 지어 줄 수 있어요.') : fic ? '봇의 장소들이 실제 지구에 없는 곳이라 지도에 놓지 못했어요. 지구 위의 곳이 있으면 목록(☰)에서 직접 놓을 수 있어요.' : (model.empty ? model.empty() : '이야기가 진행되면 인물이 있는 곳이 여기에 핀으로 나타나요.')),
        el('div', { class: 'wm-acts' }, worldy ? el('button', { class: 'btn small primary', onclick: openWorlds }, elsewhere ? '🗺 세계 고르기' : hints.length ? `✨ ${hints[0].name} 지도 짓기…` : '✨ 세계 지도 짓기…') : '',
          items.length && model.setPin ? el('button', { class: 'btn small', onclick: openList }, '☰ 목록에서 직접 놓기') : ''));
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

  let playT = 0;
  const stopPlay = () => { clearInterval(playT); playT = 0; };
  const setScrub = (d, anim) => {
    const prev = new Set(placed().map((x) => x.id));
    scrub = d >= (dayNow() ?? 0) ? null : d;
    const now = placed();
    opening = anim ? new Set(now.filter((x) => !prev.has(x.id)).map((x) => x.id)) : new Set();
    for (const [, m] of markers) m.marker.remove();
    markers.clear();
    layout();
    drawTime();
    if (opening.size) setTimeout(() => { opening = new Set(); }, 1800);
  };
  const drawTime = () => {
    const end = dayNow();
    const days = items.map((x) => x.day).filter((d) => d != null);
    if (end == null || !days.length) { timeBar.hidden = true; return; }
    const lo = Math.min(...days, end), cd = scrubDay();
    timeBar.hidden = false;
    const rng = el('input', { type: 'range', min: lo, max: end, step: 1, value: cd, 'aria-label': '날짜 고르기', oninput: (e) => { stopPlay(); setScrub(+e.target.value, true); } });
    const playing = !!playT;
    timeBar.replaceChildren(
      el('button', { class: 'wm-tplay', title: playing ? '멈추기' : '처음부터 보기', 'aria-label': playing ? '멈추기' : '날짜 흐름 보기', onclick: () => {
        if (playT) { stopPlay(); drawTime(); return; }
        let d = lo; setScrub(d, true);
        playT = setInterval(() => { d++; if (d >= end) { stopPlay(); setScrub(end, true); return; } setScrub(d, true); }, 900);
        drawTime();
      } }, playing ? '⏸' : '▶'),
      rng, el('b', {}, 'D+' + cd + (scrub == null ? ' (지금)' : '')));
  };
  function refresh() {
    load();
    drawTime();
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
    map.setStyle(styleFor(), { diff: false });
    map.once('style.load', () => { if (fellBack) map.setPaintProperty('bg', 'background-color', PAL[theme].sea); if (trailOn) drawTrail(items.find((x) => x.id === trailOn)); });
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  load();
  drawChips();
  drawTime();
  drawMeta();
  drawWorldPill();
  if (cur !== 'earth') { map.setMinZoom(1.5); map.setMaxZoom(9.5); map.setMaxBounds([[-70, -48], [70, 48]]); }
  await new Promise((r) => { if (map.loaded()) r(); else { map.once('load', r); setTimeout(r, 6000); } });
  map.resize();
  host.querySelectorAll('.maplibregl-compact-show').forEach((x) => x.classList.remove('maplibregl-compact-show')); // 출처는 ⓘ 를 눌러서 보게 접어 둬요
  fitAll(false, true);
  layout();
  runResolve();

  return {
    map,
    refresh,
    focus(id) { const it = items.find((x) => x.id === id); if (it) switchWorld(worldOfIt(it), () => select(id, true)); },
    resolve: runResolve,
    destroy() { stopPlay(); themeObs.disconnect(); try { map.remove(); } catch {} host.replaceChildren(); },
  };
}
