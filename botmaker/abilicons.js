// 능력·스킬·장비 이름과 내용에 맞는 모양 아이콘 (앱 안 SVG 세트: 그림 서버 비용 없음)
// abilIcon(이름, 설명) → 아이콘 칸(span.aico). 어떤 모양인지 못 정하면 ✦ 별 모양.
const P = {
  fire: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
  water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  ice: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8"/>',
  thunder: '<path d="M13 2L5 14h6l-1 8 8-12h-6l1-8z"/>',
  earth: '<path d="M2 20l6-10 4 6 3-4 7 8zM8 10l-1.5-2.5"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  shadow: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sound: '<path d="M4 10v4h3l5 4V6L7 10H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  song: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gate: '<path d="M12 3c4 0 6 4 6 9s-2 9-6 9-6-4-6-9 2-9 6-9z"/><path d="M12 8c1.5 0 2.5 1.7 2.5 4s-1 4-2.5 4-2.5-1.7-2.5-4 1-4 2.5-4z"/>',
  fist: '<path d="M7 11V7.5a1.5 1.5 0 0 1 3 0V6a1.5 1.5 0 0 1 3 0v1a1.5 1.5 0 0 1 3 0v1a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/>',
  blade: '<path d="M14.5 4L20 3l-1 5.5L9 18.5 5.5 15zM5 15l-2 2 1.5 1.5L3 20l1 1 1.5-1.5L7 21l2-2"/>',
  spear: '<path d="M4 20L17 7M13 4h7v7z"/>',
  shield: '<path d="M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z"/>',
  wing: '<path d="M3 18c0-8 6-13 14-13-1 3-2 4-4 5 3 0 5-1 7-2-1 6-5 11-12 11-2 0-4-.5-5-1zM8 15c3-1 6-3 8-6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  heal: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
  poison: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8"/>',
  blood: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M9 14.5a3 3 0 0 0 3 3"/>',
  mind: '<path d="M12 3a6 6 0 0 0-6 6c0 2 1 3 1 5h10c0-2 1-3 1-5a6 6 0 0 0-6-6zM9 18h6M10 21h4"/>',
  sleep: '<path d="M5 6h6l-6 8h6M14 11h5l-5 6h5"/>',
  summon: '<path d="M12 4l7 12H5zM12 20L5 8h14z"/>',
  chain: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  weight: '<path d="M12 4v16M5 20h14M5 8h14M5 8l-2 6a3 3 0 0 0 4 0zM19 8l-2 6a3 3 0 0 0 4 0z"/>',
  plant: '<path d="M5 19C5 10 10 5 20 4c0 10-5 15-14 15zM5 19l8-8"/>',
  gear: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  claw: '<path d="M6 4l3 16M11 3l3 17M16 4l3 14"/>',
  skull: '<path d="M12 3a8 8 0 0 0-5 14v3h10v-3A8 8 0 0 0 12 3zM9 11h.01M15 11h.01M10 20v-2M14 20v-2"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 5v16M8 7h7"/>',
  clone: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>',
  morph: '<path d="M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5.5 5.5 0 0 0-10 3M20 12a8 8 0 0 1-14 5l-2 2v-6h6l-2 2a5.5 5.5 0 0 0 10-3"/>',
  mark: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
  dash: '<path d="M3 8h8M3 12h12M3 16h8M15 7l5 5-5 5"/>',
  star: '<path d="M12 3l2.7 6 6.3.7-4.7 4.3 1.4 6.3L12 17l-5.7 3.3 1.4-6.3L3 9.7 9.3 9z"/>',
};
// 모양마다 색 (어두운 화면에서도 보이는 중간 밝기)
const C = { fire: '#e8590c', water: '#1c7ed6', ice: '#3bc9db', wind: '#20c997', thunder: '#f59f00', earth: '#a0743c', light: '#f2b705', shadow: '#7048e8', sound: '#d6336c', song: '#e64980', time: '#5c7cfa', gate: '#9c36b5', fist: '#e03131', blade: '#868e96', spear: '#748ffc', shield: '#2f9e44', wing: '#74c0fc', eye: '#ae3ec9', heal: '#f06595', poison: '#82c91e', blood: '#c92a2a', mind: '#fab005', sleep: '#845ef7', summon: '#7950f2', chain: '#adb5bd', weight: '#868e96', plant: '#40c057', gear: '#868e96', claw: '#d9480f', skull: '#adb5bd', book: '#be4bdb', clone: '#7048e8', morph: '#12b886', mark: '#fa5252', dash: '#339af0', star: '#9775fa' };
// [모양, 단어들] — 위에 있는 것이 먼저 맞아요 (분신 > 그림자 처럼 자세한 것을 위로).
// 한 글자 단어는 "이름"에서만, 두 글자 이상은 설명까지 봐요 (눈치·검사 같은 오해 줄이기).
const RULES = [
  ['clone', ['분신', '복제', '거울', '반사']],
  ['morph', ['변신', '변이', '탈바꿈', '변형']],
  ['mark', ['표식', '낙인', '각인', '조준']],
  ['song', ['노래', '선율', '합창', '연주', '음악', '악기', '가락']],
  ['sound', ['소리', '음파', '굉음', '울음', '포효', '비명', '고함', '진동', '울림']],
  ['thunder', ['번개', '전기', '벼락', '전류', '전격', '뇌', '雷']],
  ['fire', ['불꽃', '화염', '불', '태우', '폭발', '용암', '열기']],
  ['ice', ['얼음', '냉기', '서리', '눈보라', '빙', '동결']],
  ['water', ['물숨', '파도', '해일', '바다', '물', '수압', '호흡']],
  ['wind', ['바람', '돌풍', '폭풍', '회오리', '질풍']],
  ['earth', ['바위', '대지', '지진', '흙', '암석', '땅']],
  ['light', ['섬광', '성스', '정화', '태양', '빛', '광휘', '햇']],
  ['shadow', ['그림자', '어둠', '그늘', '암흑', '검은', '밤']],
  ['time', ['시간', '되감', '시계', '정지', '가속', '예언', '예지']],
  ['gate', ['차원', '전이', '포탈', '공간', '순간이동', '균열', '틈', '문']],
  ['wing', ['날개', '비행', '날아', '깃털', '하늘']],
  ['eye', ['시선', '투시', '감지', '관찰', '눈', '보는', '응시']],
  ['shield', ['방패', '방어', '결계', '버팀', '보호', '수호', '막']],
  ['fist', ['주먹', '맨손', '타격', '격투', '무투', '발차기', '권']],
  ['blade', ['칼날', '칼', '검', '참격', '절단', '도끼', '낫', '베기', '베']],
  ['spear', ['창', '화살', '사격', '투척', '저격', '총', '활']],
  ['heal', ['치유', '회복', '재생', '치료', '생명']],
  ['poison', ['독', '부식', '산성', '감염', '약물']],
  ['blood', ['출혈', '핏', '피바다', '혈액', '흡혈']],
  ['mind', ['정신', '환영', '환각', '세뇌', '공포', '최면', '독심', '마음', '지능']],
  ['sleep', ['꿈', '수면', '몽', '잠']],
  ['summon', ['소환', '부르', '계약', '마법진', '술식', '주술']],
  ['chain', ['고리', '봉인', '사슬', '속박', '결박', '구속', '묶']],
  ['weight', ['무게', '중력', '저울', '무거', '압력']],
  ['plant', ['식물', '나무', '덩굴', '뿌리', '숲', '꽃', '씨앗']],
  ['gear', ['기계', '로봇', '금속', '의수', '장치', '톱니', '철']],
  ['claw', ['발톱', '이빨', '야수', '짐승', '송곳니', '촉수', '갑각']],
  ['skull', ['죽음', '사자', '시체', '망령', '유령', '죽은', '뼈']],
  ['book', ['기억', '기록', '지식', '책', '읽']],
  ['dash', ['속도', '질주', '돌진', '도약', '회피', '신속']],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMPILED = RULES.map(([k, ws]) => ({ k, name: new RegExp(ws.map(esc).join('|')), desc: ws.filter((w) => w.length >= 2).length ? new RegExp(ws.filter((w) => w.length >= 2).map(esc).join('|')) : null }));
// 어떤 모양일지 정해요: ① 이름에서 먼저, ② 없으면 설명에서
export function abilKind(name, desc = '', fallback = 'star') {
  const n = String(name || ''), d = String(desc || '');
  for (const r of COMPILED) if (r.name.test(n)) return r.k;
  for (const r of COMPILED) if (r.desc && r.desc.test(d)) return r.k;
  return fallback;
}
export const ICON_KINDS = Object.keys(P);
export function abilIconSvg(kind, size = 22) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[kind] || P.star}</svg>`;
}
export function abilIcon(name, desc = '', opts = {}) {
  const kind = opts.kind || abilKind(name, desc, opts.fallback);
  const el = document.createElement('span');
  el.className = 'aico' + (opts.big ? ' big' : '');
  el.dataset.kind = kind;
  el.style.setProperty('--ac', C[kind] || C.star);
  el.innerHTML = abilIconSvg(kind, opts.big ? 40 : 22);
  return el;
}
