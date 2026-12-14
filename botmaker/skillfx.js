// 스킬 숙련도 · 이펙트 태그 (도감 스킬 카드 / ▶ 플레이 / 삽화 연출이 같이 써요)
import { abilKind } from './abilicons.js';

// 능력 모양(아이콘 종류) → 삽화에 반영할 이펙트 (ko: 화면에 보이는 모양, tags: 그림 AI 태그)
// 이펙트는 몸·무기 둘레에 덧붙는 효과일 뿐, 장면의 중심 대상·구도를 바꾸지 않아요.
export const FX = {
  fire: ['불꽃', 'fire, flames, embers, glowing heat'],
  water: ['물결', 'water, water splash, flowing water'],
  ice: ['얼음', 'ice, frost, ice shards, cold mist'],
  wind: ['바람', 'wind, wind swirl, flowing air, debris in wind'],
  thunder: ['번개', 'lightning, electricity, sparks, electric arcs'],
  earth: ['바위', 'rock, flying debris, dust, ground cracks'],
  light: ['빛', 'glowing light, light rays, lens flare, sparkles'],
  shadow: ['그림자', 'dark aura, shadow tendrils, black mist'],
  sound: ['소리 파동', 'sound waves, shockwave, ripple in air, concentric rings'],
  song: ['음표 빛', 'musical notes, sparkling notes, flowing light ribbons'],
  time: ['시간 문양', 'glowing clock, clockwork circle, afterimage, time distortion'],
  gate: ['틈·문', 'glowing rift, dimensional crack, portal, distorted space'],
  fist: ['타격 충격', 'impact shockwave, speed lines, impact flash'],
  blade: ['검기 궤적', 'slash trail, sword trail, crescent slash, sharp light streak'],
  spear: ['관통 궤적', 'piercing streak, thrust trail, speed lines'],
  shield: ['방어막', 'translucent barrier, energy shield, glowing hexagon barrier'],
  wing: ['날개 깃', 'wings of light, flying feathers, wind lift'],
  eye: ['빛나는 눈', 'glowing eyes, eye trail, intense gaze'],
  heal: ['치유 빛', 'soft green glow, healing light, floating sparkles'],
  poison: ['독 기운', 'purple miasma, poison mist, toxic bubbles'],
  blood: ['붉은 기운', 'red aura, blood droplets, blood mist'],
  mind: ['정신 파문', 'psychic aura, distortion ripples, glowing temples'],
  sleep: ['몽환 안개', 'dreamy mist, floating sleepy bubbles, soft haze'],
  summon: ['마법진', 'magic circle, glowing runes, summoning circle'],
  chain: ['사슬 빛', 'glowing chains, binding chains, sealing sigils'],
  weight: ['중력 압박', 'gravity distortion, crushing pressure ripples, cracked ground'],
  plant: ['덩굴', 'vines, leaves, blooming flowers, roots'],
  gear: ['기계 빛', 'mechanical parts, glowing circuits, steam, sparks'],
  claw: ['발톱 궤적', 'claw marks, claw slash trails, beast aura'],
  skull: ['죽음 기운', 'ghostly wisps, pale spirit flames, dark aura'],
  book: ['글자 빛', 'floating glowing text, runes, magic book glow'],
  clone: ['분신 잔상', 'afterimage, multiple translucent copies, mirror shards'],
  morph: ['변신 빛', 'transformation glow, swirling energy around body'],
  mark: ['표식', 'glowing mark, crosshair sigil, glowing brand'],
  dash: ['질주 잔상', 'speed lines, motion blur, afterimage, dust trail'],
};
export const FX_KINDS = Object.keys(FX);

// 이 스킬의 이펙트 모양 (직접 고른 것 → 이름·설명으로 자동). 없으면 null
export function fxKind(it) {
  if (it.fxKind === 'none') return null;
  if (it.fxKind && FX[it.fxKind]) return it.fxKind;
  const k = abilKind(it.name, `${it.effect || ''} ${it.desc || ''}`, '');
  return FX[k] ? k : null;
}
export function fxTags(it) {
  if (it.fxTags && String(it.fxTags).trim()) return String(it.fxTags).trim();
  const k = fxKind(it);
  return k ? FX[k][1] : '';
}
export const fxLabel = (it) => { const k = fxKind(it); return k ? FX[k][0] : ''; };

// ---------- 숙련도 ----------
// uses = 이 인물이 이 스킬을 쓰는 장면이 기록된 횟수 (한 번에 최대 3)
export const LEVELS = [
  { n: '초급', at: 0, adj: 'faint, small, weak' },
  { n: '중급', at: 6, adj: '' },
  { n: '상급', at: 16, adj: 'bright, strong' },
  { n: '숙련', at: 32, adj: 'intense, large, refined' },
  { n: '달인', at: 60, adj: 'dramatic, huge, powerful' },
  { n: '정점', at: 100, adj: 'overwhelming, massive, radiant, perfect control' },
];
// 도감에 적어 둔 시작 숙련도. 여럿이 함께 익힌 스킬(기본기 등)은 lvBy {이름: 단계}로 사람마다 따로 정해요
const nmKey = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
export function lvIdx(it, owner) {
  let v = it && it.lv;
  if (owner != null && it && it.lvBy && typeof it.lvBy === 'object') { const k = Object.keys(it.lvBy).find((n) => nmKey(n) === nmKey(owner)); if (k != null) v = it.lvBy[k]; }
  return Math.min(LEVELS.length - 1, Math.max(0, Number(v) || 0));
}
// 시작 숙련도 + 이야기에서 쌓은 횟수 → 지금 단계
export function mastery(it, uses = 0, owner) {
  const total = LEVELS[lvIdx(it, owner)].at + Math.max(0, uses | 0);
  let i = 0;
  while (i + 1 < LEVELS.length && total >= LEVELS[i + 1].at) i++;
  const cur = LEVELS[i], nx = LEVELS[i + 1];
  return { i, name: cur.n, adj: cur.adj, total, next: nx ? nx.at - total : 0, nextName: nx ? nx.n : '', pct: nx ? Math.round(((total - cur.at) / (nx.at - cur.at)) * 100) : 100 };
}
export const masteryKey = (owner, skill) => `${String(owner || '').replace(/\s+/g, '').toLowerCase()}|${String(skill || '').replace(/\s+/g, '').toLowerCase()}`;
// 숙련도 배지 + 막대 (작은 칸용·카드용)
export function masteryEl(h, m, opts = {}) {
  const wrap = h('span', { class: 'mst lv' + m.i + (opts.big ? ' big' : ''), title: m.next ? `다음 ${m.nextName}까지 ${m.next}번 더` : '더 오를 곳이 없는 정점의 경지' },
    h('b', {}, m.name), h('i', { class: 'mbar' }, h('s', { style: { width: Math.max(6, m.pct) + '%' } })));
  return wrap;
}

// 삽화 연출에 줄 한 줄: "스킬명 → 이펙트(숙련) 태그"
export function fxLine(it, uses) {
  const t = fxTags(it);
  if (!t) return '';
  const m = mastery(it, uses);
  return `${it.name} → ${t}${m.adj ? ', ' + m.adj : ''} (숙련 ${m.name})`;
}

// ---------- 분야 (도감 스킬을 묶어 보는 칸) ----------
export const FIELDS = [
  ['전투', '⚔️', ['fire', 'water', 'ice', 'wind', 'thunder', 'earth', 'fist', 'blade', 'spear', 'claw', 'blood', 'poison', 'shadow', 'sound']],
  ['방어·보조', '🛡', ['shield', 'chain', 'weight', 'wing', 'dash', 'light', 'gear', 'mark']],
  ['감지·정신', '👁', ['eye', 'mind', 'sleep', 'time', 'book', 'song']],
  ['회복·생명', '💗', ['heal', 'plant']],
  ['소환·변신', '🌀', ['summon', 'gate', 'morph', 'clone', 'skull']],
];
export function fieldOf(it) {
  const k = abilKind(it.name, `${it.effect || ''} ${it.desc || ''}`, 'star');
  const f = FIELDS.find((x) => x[2].includes(k));
  if (f) return f[0];
  return /일격|공격|타격|강타|때리|파괴|폭발|쏘|쏜다|죽인|해친|찌르|찢|부수|싸우/.test(`${it.name} ${it.effect || ''}`) ? '전투' : '기타';
}
export const FIELD_NAMES = [...FIELDS.map((f) => f[0]), '기타'];
export const fieldIcon = (n) => (FIELDS.find((f) => f[0] === n) || [0, '✦'])[1];
