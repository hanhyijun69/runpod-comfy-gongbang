// 📅 이야기 속 달력: "D+3 밤" 같은 시점을 "2015년 3월 15일(일) 밤" 처럼 실제 달력 날짜로 바꿔요.
// 봇 설정 b.calendar = { on, year, month, day, hour, minute } 가 D+0 의 날짜·시각이에요. (AI 호출 없음)
// D+n 은 "시작한 날로부터 n번째 달력 날" 이에요 (시각이 몇 시든 다음 날 0시가 되면 D+1).
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export const TOD = [ // 시간대 말 → 대표 시각 (시각이 안 적혔을 때 순서 비교용)
  ['한밤중', 1], ['한밤', 0], ['자정', 0], ['심야', 1], ['새벽', 4], ['이른 아침', 6], ['아침', 7], ['오전', 10], ['정오', 12], ['한낮', 13], ['낮', 13],
  ['오후', 15], ['해질녘', 18], ['해 질 녘', 18], ['저녁', 19], ['밤', 22],
];
export const DEFAULT_CAL = { on: false, year: 2015, month: 3, day: 12, hour: 4, minute: 47 };

export function calOf(b) {
  const c = b && b.calendar;
  if (!c || !c.on) return null;
  const n = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
  return { year: n(c.year, 2015), month: Math.min(12, Math.max(1, n(c.month, 1))), day: Math.min(31, Math.max(1, n(c.day, 1))), hour: Math.min(23, Math.max(0, n(c.hour, 0))), minute: Math.min(59, Math.max(0, n(c.minute, 0))) };
}

// "D+3 밤 20:10" / "D+0 04:47" / "D+12 오후 3시 반" → { day, h, m, tod }
export function parseWhen(w) {
  const x = String(w || '');
  const d = x.match(/D\s*\+\s*(\d+)/i);
  const out = { day: d ? +d[1] : null, h: null, m: null, tod: '' };
  let t = x.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (t) { out.h = +t[1]; out.m = +t[2]; }
  else if ((t = x.match(/(오전|오후|밤|새벽|저녁|아침)?\s*(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분|(반))?/)) && t[2] && +t[2] <= 24) {
    let hh = +t[2]; const ap = t[1] || '';
    if ((ap === '오후' || ap === '저녁' || ap === '밤') && hh < 12) hh += 12;
    if ((ap === '오전' || ap === '새벽' || ap === '아침') && hh === 12) hh = 0;
    out.h = hh % 24; out.m = t[4] ? 30 : t[3] ? +t[3] : 0;
  }
  const word = TOD.find(([k]) => x.replace(/\s/g, '').includes(k.replace(/\s/g, '')));
  if (word) out.tod = word[0];
  if (out.h == null && word) out.h = word[1];
  return out;
}
// 비교용 분 단위 값 (시각을 모르면 시간대 말, 그것도 없으면 낮 12시)
export function whenMin(w) {
  const p = parseWhen(w); if (p.day == null) return null;
  return p.day * 1440 + (p.h == null ? 12 : p.h) * 60 + (p.m || 0);
}

const dateOf = (c, day) => new Date(Date.UTC(c.year, c.month - 1, c.day + day));
export const ymdOf = (c, day) => { const d = dateOf(c, day); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: WD[d.getUTCDay()] }; };
export const seasonOf = (mo) => (mo >= 3 && mo <= 5 ? '봄' : mo >= 6 && mo <= 8 ? '여름' : mo >= 9 && mo <= 11 ? '가을' : '겨울');
export const clock = (h, m) => `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시${m ? ` ${m}분` : ''}`;

// 날짜만: "2015년 3월 15일(일)"
export function fmtDay(c, day) { const x = ymdOf(c, day); return `${x.y}년 ${x.mo}월 ${x.d}일(${x.wd})`; }
// 시점 한 줄을 달력 날짜로. 이미 4자리 연도가 있거나 D+n 이 없으면 그대로 돌려줘요.
// opts.short: "2015.3.15(일) 밤" 처럼 짧게 · opts.keepD: 뒤에 "· D+3" 을 붙임(기본 true)
export function fmtWhen(c, w, opts = {}) {
  const s = String(w || '').trim();
  if (!c || !s || /\b(1[0-9]{3}|2[0-9]{3})\s*년/.test(s)) return s;
  const p = parseWhen(s); if (p.day == null) return s;
  const x = ymdOf(c, p.day);
  const hasClock = /\d{1,2}\s*(:|시)/.test(s);
  const time = hasClock && p.h != null ? clock(p.h, p.m) : p.tod;
  const keepD = opts.keepD !== false;
  const base = opts.short ? `${x.y}.${x.mo}.${x.d}(${x.wd})` : `${x.y}년 ${x.mo}월 ${x.d}일(${x.wd})`;
  return `${base}${time ? ' ' + time : ''}${keepD ? ` · D+${p.day}` : ''}`;
}
export const yearOfWhen = (c, w) => { const p = parseWhen(w); return c && p.day != null ? ymdOf(c, p.day).y : null; };
// D+n 이 적힌 글 속의 모든 "D+n" 뒤에 (달력 날짜) 를 덧붙여요. 원문의 D+n 은 지우지 않아요.
export function annotate(c, text) {
  if (!c) return text;
  return String(text || '').replace(/D\s*\+\s*(\d+)(?!\d|\s*\()/gi, (m, n) => { const x = ymdOf(c, +n); return `${m}(${x.y}.${x.mo}.${x.d})`; });
}

// 인물 나이: 설정 글에서 "나이: 28" 또는 "1987년생" 을 찾아, 이야기 시작 날짜 기준으로 지금 나이를 계산해요.
export function ageAtStart(text) {
  const t = String(text || '');
  let m = t.match(/(\d{4})\s*년\s*생/); if (m) return { born: +m[1] };
  m = t.match(/나이\s*[:：]?\s*(?:만\s*)?(\d{1,3})\s*(?:세|살)?/); if (m && +m[1] > 0 && +m[1] < 130) return { age: +m[1] };
  m = t.match(/(?:^|[\s,(\[·])(\d{1,3})\s*(?:세|살)(?![\w가-힣])/); if (m && +m[1] > 0 && +m[1] < 130) return { age: +m[1] };
  return null;
}
// 지금 나이 (만 나이 근처): 생년이 있으면 연도 차이, 없으면 시작 나이 + 지난 날 수/365
export function ageNow(c, text, day) {
  const a = ageAtStart(text); if (!c || !a) return null;
  const cur = ymdOf(c, day || 0).y;
  if (a.born) return { age: cur - a.born, born: a.born, start: c.year - a.born };
  const years = Math.floor((day || 0) / 365.25);
  return { age: a.age + years, born: c.year - a.age, start: a.age };
}
// 프롬프트용: 지금 이야기 시각 설명 한 덩어리
export function clockBrief(c, when) {
  if (!c) return '';
  const p = parseWhen(when); if (p.day == null) return '';
  const x = ymdOf(c, p.day);
  const t = p.h != null ? clock(p.h, p.m) : p.tod || '';
  const dark = p.h != null && (p.h >= 20 || p.h < 5) ? '해가 진 어두운 시간' : p.h != null && p.h >= 5 && p.h < 7 ? '동틀 무렵' : p.h != null && p.h >= 17 && p.h < 20 ? '해 질 무렵' : p.h != null ? '해가 떠 있는 시간' : '';
  return `${x.y}년 ${x.mo}월 ${x.d}일 ${x.wd}요일 ${t} (${seasonOf(x.mo)}, ${dark || '시각 미정'}, D+${p.day})`;
}
