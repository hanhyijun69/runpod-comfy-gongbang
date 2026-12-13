// 🧪 에셋 자동 검사: 봇의 그림·도감을 훑어서 빠진 그림, 어긋난 것 같은 그림을 목록으로 만들어요.
// AI를 안 쓰는 규칙 검사(scanAssets)와, 그림 크기·검은 띠를 보는 검사(probeImages)는 공짜라서 늘 돌려도 돼요.
// 눈으로 보는 검수(contactSheet)는 구독 AI(Claude)가 해요 — 앱 쪽(app.js)에서 불러요.

const EMOTION_RE = /^(기본|웃음|화남|슬픔|놀람|부끄러움)$|_(기본|웃음|화남|슬픔|놀람|부끄러움)(\s|$)/;
const old = (im) => /\(이전/.test(im.name || '');

// 그림 이름 → 어떤 물건인지 (이름에 이 낱말이 있으면 그림 태그에 이 영어 낱말 중 하나는 있어야 해요)
const GEAR = [
  [/검|칼|도\b|단검|대검|세이버|카타나/, /sword|blade|katana|dagger|knife|saber|sabre|rapier|scimitar|machete/i, '검·칼'],
  [/창|랜스/, /spear|lance|polearm|halberd|glaive|trident/i, '창'],
  [/활|석궁/, /\bbow\b|crossbow|arrow/i, '활'],
  [/도끼/, /\baxe\b|hatchet|battleaxe/i, '도끼'],
  [/권총|소총|총\b/, /gun|rifle|pistol|revolver|shotgun|firearm/i, '총'],
  [/방패/, /shield/i, '방패'],
  [/반지/, /\bring\b/i, '반지'],
  [/목걸이|펜던트/, /necklace|pendant|amulet|locket/i, '목걸이'],
  [/갑옷|아머|흉갑/, /armor|armour|breastplate|plate/i, '갑옷'],
  [/장갑|건틀릿/, /gauntlet|glove/i, '장갑'],
  [/지팡이|스태프|완드/, /staff|wand|rod|cane/i, '지팡이'],
  [/가면|마스크/, /mask/i, '가면'],
  [/망토|외투|코트/, /cloak|cape|coat|mantle/i, '망토·코트'],
  [/\b책\b|서적|마도서|일기/, /book|tome|grimoire|diary|journal/i, '책'],
  [/열쇠|키\b/, /\bkey\b/i, '열쇠'],
  [/약병|물약|포션|약\b/, /potion|vial|bottle|flask/i, '약병'],
];
const HAIR = [
  [/흑발|검은\s*머리|검은색\s*머리|까만\s*머리/, /black hair/i, '검은'],
  [/백발|흰\s*머리|하얀\s*머리/, /white hair/i, '흰'],
  [/은발|은색\s*머리|은빛\s*머리|회색\s*머리|잿빛\s*머리/, /silver hair|grey hair|gray hair|ash/i, '은·회색'],
  [/금발|금색\s*머리|노란\s*머리/, /blonde|yellow hair|golden hair/i, '금'],
  [/갈색\s*머리|갈발|밤색\s*머리/, /brown hair/i, '갈색'],
  [/적발|붉은\s*머리|빨간\s*머리|붉은색\s*머리/, /red hair/i, '붉은'],
  [/청발|파란\s*머리|푸른\s*머리/, /blue hair/i, '푸른'],
  [/보라색?\s*머리|자발/, /purple hair|violet hair/i, '보라'],
  [/분홍\s*머리|핑크\s*머리/, /pink hair/i, '분홍'],
  [/초록\s*머리|녹발/, /green hair/i, '초록'],
];
const HAIR_ANY = /(black|white|silver|grey|gray|blonde|brown|red|blue|purple|violet|pink|green|orange|aqua|golden|yellow)\s+hair/i;

export function scanAssets(b, H) {
  const out = [];
  let n = 0;
  const add = (o) => out.push({ id: 'a' + n++, level: 'info', ...o });
  const imgs = (b.images || []).filter((im) => im.blob && im.blob.size > 0);
  const lore = (b.lore || []).filter((l) => !H.groupIdOf(l));
  const items = (b.items && b.items.list) || [];
  const known = new Set([b.name, ...lore.map((l) => l.name), ...items.map((i) => i.name)].filter(Boolean));

  // ---- 사람(주인공 + 로어북 인물) ----
  const people = [{ t: null, name: b.name || '주인공' }, ...lore.filter((l) => H.kindOf(l) === 'person').map((l) => ({ t: l, name: l.name || '(이름 없음)' }))];
  for (const p of people) {
    const look = H.lookOf(p.t);
    const appearance = String(look.appearance || '').trim();
    const isMonster = /\bno humans\b/i.test(appearance);
    const pics = H.picsOf(b, p.t).filter((im) => !old(im));
    const base = { who: p.name, person: p.t, group: 'person' };
    if (!appearance) add({ ...base, level: 'info', cat: 'tag', title: '외형 태그가 비어 있어요', detail: '그림 AI가 얼굴·머리를 알 수 없어서 그릴 때마다 달라져요. 🎨 그리기에서 "AI로 태그 뽑기"를 눌러 보세요.' });
    if (!pics.length) {
      add({ ...base, level: 'miss', cat: 'miss', title: '그림이 하나도 없어요', detail: p.t ? '프로필에 얼굴·전신이 모두 비어요.' : '대표 그림이 없어요.', fix: { type: 'slot', who: p.name, main: !p.t, outfit: ((look.outfits || [])[0] || { name: '평소' }).name, shots: isMonster ? ['full'] : ['face', 'full'] } });
    } else {
      const sl = H.outfitSlots(b, p.t);
      const rows = [sl.base, sl.battle, ...sl.extra].filter(Boolean);
      const defined = new Set((look.outfits || []).map((o) => o.name));
      for (const r of rows) {
        const hasDef = defined.has(r.name);
        const anyPic = r.face || r.full || r.more.length;
        const need = [];
        if (!r.face && !(isMonster && r.full)) need.push('face');
        if (!r.full) need.push('full');
        if (r === sl.base || r === sl.battle) {
          if (need.length) add({ ...base, level: 'miss', cat: 'miss', outfit: r.name, title: `${r.name}: ${need.map((s) => (s === 'face' ? '얼굴' : '전신')).join('·')} 그림이 비었어요`, detail: '', fix: { type: 'slot', who: p.name, main: !p.t, outfit: r.name, shots: need } });
        } else if (hasDef && !anyPic) {
          add({ ...base, level: 'info', cat: 'miss', outfit: r.name, title: `옷차림 "${r.name}"에 그림이 없어요`, detail: '옷차림 목록에는 있는데 그림이 없어요.', fix: { type: 'slot', who: p.name, main: !p.t, outfit: r.name, shots: isMonster ? ['full'] : ['face', 'full'] } });
        } else if (!hasDef && anyPic) {
          add({ ...base, level: 'warn', cat: 'name', outfit: r.name, title: `그림의 옷 이름 "${r.name}"이 옷차림 목록에 없어요`, detail: '옷차림 이름이 바뀌었거나 그림 이름이 잘못 붙은 것 같아요. 그림은 "그 밖의 복장"에 따로 모여요.' });
        }
        // 같은 칸에 얼굴/전신이 여러 장
        const dup = r.more.filter((im) => !im.kind || im.kind !== 'emotion').filter((im) => !EMOTION_RE.test(im.name || '') && !/대표/.test(im.name || '') && ['face', 'full'].includes(H.shotOf(im)) && im.shot !== 'scene');
        if (dup.length) add({ ...base, level: 'info', cat: 'dup', outfit: r.name, title: `${r.name}: 얼굴·전신 그림이 ${dup.length}장 더 있어요`, detail: '칸에는 첫 그림만 보여요. 쓰지 않는 건 지워도 돼요.' });
      }
    }
    // 이름과 모양이 안 맞는 그림
    for (const im of pics) {
      const sh = im.shot === 'body' ? 'full' : im.shot;
      if (sh === 'face' && /전신/.test(im.name || '')) add({ ...base, level: 'warn', cat: 'name', img: im.id, title: `"${im.name}": 이름은 전신인데 얼굴 그림으로 되어 있어요`, detail: '', fix: { type: 'slot', who: p.name, main: !p.t, outfit: im.outfit || ((look.outfits || [])[0] || { name: '평소' }).name, shots: ['full'], replace: { full: [im.id] } } });
      if (sh === 'full' && /얼굴/.test(im.name || '') && !/전신/.test(im.name || '')) add({ ...base, level: 'warn', cat: 'name', img: im.id, title: `"${im.name}": 이름은 얼굴인데 전신 그림으로 되어 있어요`, detail: '' });
    }
    // 시기별 칸
    if (p.t) for (const st of H.stagesOf(p.t)) {
      if (!st || !st.label) continue;
      const sp = H.stagePics(b, p.t, st);
      const need = [!sp.face && '얼굴', !sp.full && '전신'].filter(Boolean);
      if (need.length) add({ ...base, level: 'miss', cat: 'miss', stage: st.label, title: `⏳ ${st.label}: ${need.join('·')} 그림이 비었어요${st.secret ? ' (작가 전용 시기)' : ''}`, detail: st.tags ? '' : '시기 외형 태그가 없어서 그릴 수 없어요. 시기 고치기에서 채워 주세요.', fix: st.tags ? { type: 'stage', who: p.name, stageId: st.id } : null });
    }
    // 글에는 머리색이 있는데 태그가 다른 색
    if (p.t && appearance) {
      const text = H.plain(p.t.content || '').split('\n').filter((ln) => /머리|발\b|머릿결/.test(ln) && !/^\s*(\[|과거|어릴|어린|노년|앞으로)/.test(ln)).join('\n');
      const hit = HAIR.find(([re]) => re.test(text));
      const tagHair = appearance.match(HAIR_ANY);
      if (hit && tagHair && !hit[1].test(appearance)) add({ ...base, level: 'warn', cat: 'rule', title: `머리색 의심: 글에는 "${hit[2]}" 머리, 그림 태그는 "${tagHair[0]}"`, detail: '나이 든 모습 등 일부러 다른 거라면 괜찮아요. 아니면 외형 태그를 고치고 다시 그리세요.' });
    }
  }

  // ---- 도감(아이템·장비) ----
  const owners = new Set(people.map((p) => p.name));
  for (const it of items) {
    if (!it || !it.name) continue;
    const pics = imgs.filter((im) => im.who === it.name && !old(im));
    const base = { who: it.name, group: 'item', item: it };
    const gearish = !H.isSkill(it);
    if (gearish && !pics.length) add({ ...base, level: 'miss', cat: 'miss', title: `${it.type === '장비' ? '장비' : '아이템'} 그림이 없어요`, detail: '', fix: { type: 'item', name: it.name } });
    if (pics.length > 1) add({ ...base, level: 'info', cat: 'dup', title: `그림이 ${pics.length}장이에요`, detail: '도감 카드에는 첫 장만 보여요.' });
    const tags = String((it.look && it.look.appearance) || '');
    if (gearish && tags) {
      const nm = it.name;
      for (const [kor, eng, label] of GEAR) {
        if (kor.test(nm) && !eng.test(tags)) { add({ ...base, level: 'warn', cat: 'rule', title: `이름은 "${label}" 같은데 그림 태그에는 없어요`, detail: `그림 태그: ${tags.slice(0, 90)}${tags.length > 90 ? '…' : ''} — 태그를 고치고 다시 그리면 이름과 맞아요.`, fix: { type: 'item', name: it.name, replaceAll: true } }); break; }
      }
    }
    if (gearish && !tags && pics.length) add({ ...base, level: 'info', cat: 'tag', title: '그림 태그가 없어요', detail: '다시 그릴 때 AI가 설명을 보고 새로 정해요.' });
    for (const o of String(it.owner || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean)) if (!owners.has(o)) add({ ...base, level: 'info', cat: 'name', title: `주인 "${o}"이 인물 목록에 없어요`, detail: '이름이 바뀌었거나 아직 인물이 안 만들어졌어요.' });
  }

  // ---- 어디에도 안 붙은 그림 ----
  const orphan = new Map();
  for (const im of imgs) {
    if (!im.who || im.main) continue;
    const names = String(im.who).split(/\s*,\s*/);
    if (names.every((x) => known.has(x))) continue;
    if (/^(잔형|몬스터)_/.test(im.who)) continue;
    const k = im.who;
    if (!orphan.has(k)) orphan.set(k, []);
    orphan.get(k).push(im);
  }
  for (const [who, list] of orphan) add({ who, group: 'other', level: 'warn', cat: 'name', title: `"${who}" 그림 ${list.length}장은 붙을 곳이 없어요`, detail: '로어북·도감에 이 이름이 없어요. 이름이 바뀌었으면 그림의 "누구" 이름을 맞추거나 지우세요.' });

  const rank = { miss: 0, warn: 1, info: 2 };
  return out.sort((x, y) => rank[x.level] - rank[y.level]);
}

// ---- 그림 크기·검은 띠 검사 (그림을 줄여서 살펴봐요. 몇백 장도 몇 초) ----
export async function probeImages(b, H, progress = () => {}) {
  const list = (b.images || []).filter((im) => im.blob && im.blob.size > 0 && !old(im));
  const res = [];
  let i = 0;
  for (const im of list) {
    i++;
    if (i % 12 === 0) { progress(i, list.length); await new Promise((r) => setTimeout(r, 0)); }
    let bmp;
    try { bmp = await createImageBitmap(im.blob); } catch { res.push({ im, bad: true }); continue; }
    const w = bmp.width, hh = bmp.height;
    const cw = 48, ch = Math.max(8, Math.round(48 * hh / w));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0, cw, ch);
    if (bmp.close) bmp.close();
    const d = cx.getImageData(0, 0, cw, ch).data;
    const rowDark = (y) => { let dark = 0; for (let x = 0; x < cw; x++) { const k = (y * cw + x) * 4; if (d[k] + d[k + 1] + d[k + 2] < 36) dark++; } return dark / cw > 0.96; };
    let top = 0; while (top < ch && rowDark(top)) top++;
    let bot = 0; while (bot < ch && rowDark(ch - 1 - bot)) bot++;
    let flat = 0, mean = 0; const px = cw * ch;
    for (let k = 0; k < d.length; k += 4) mean += d[k] + d[k + 1] + d[k + 2];
    mean /= px * 3;
    let v = 0; for (let k = 0; k < d.length; k += 4) { const m = (d[k] + d[k + 1] + d[k + 2]) / 3 - mean; v += m * m; }
    flat = Math.sqrt(v / px);
    res.push({ im, w, h: hh, bars: Math.max(top, bot) / ch > 0.07, blank: flat < 5 });
  }
  const out = [];
  for (const r of res) {
    const im = r.im;
    const who = im.who || (b.name || '주인공');
    const base = { who, group: 'probe', img: im.id, level: 'warn', cat: 'shape' };
    const fix = (im.who && !im.main) ? { type: 'slot', who: im.who, main: false, outfit: im.outfit || '평소', shots: [H.shotOf(im) === 'full' ? 'full' : 'face'], replace: { [H.shotOf(im) === 'full' ? 'full' : 'face']: [im.id] } } : null;
    if (r.bad) out.push({ ...base, id: 'p' + out.length, title: `"${im.name}": 그림 파일이 열리지 않아요`, detail: '', fix });
    else if (r.blank) out.push({ ...base, id: 'p' + out.length, title: `"${im.name}": 거의 빈 그림이에요`, detail: '', fix });
    else if (r.bars) out.push({ ...base, id: 'p' + out.length, title: `"${im.name}": 위·아래에 검은 띠가 있어요`, detail: '잘라 내거나 다시 그리면 돼요.', fix });
    else if (H.shotOf(im) === 'full' && im.shot !== 'scene' && !/스킬|장면|_그림/.test(im.name) && !H.isItemImg(im) && r.w > r.h * 1.15) out.push({ ...base, id: 'p' + out.length, title: `"${im.name}": 전신 그림인데 가로로 넓어요`, detail: '장면 그림이 전신 칸에 들어갔을 수 있어요.', fix });
    else if (Math.min(r.w, r.h) < 300 && !/아이콘/.test(im.name)) out.push({ ...base, id: 'p' + out.length, level: 'info', title: `"${im.name}": 그림이 작아요 (${r.w}×${r.h})`, detail: '', fix: null });
  }
  return out;
}

// 눈으로 검사용: 한 사람의 그림을 번호 붙여 한 장으로 모아요 (최대 8장)
export async function contactSheet(list, cell = 384) {
  const n = list.length, cols = n <= 4 ? n : 4, rows = Math.ceil(n / cols);
  const c = document.createElement('canvas'); c.width = cols * cell; c.height = rows * Math.round(cell * 1.25);
  const cx = c.getContext('2d');
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
  const ch = Math.round(cell * 1.25);
  for (let i = 0; i < n; i++) {
    const bmp = await createImageBitmap(list[i].blob);
    const k = Math.min(cell / bmp.width, ch / bmp.height);
    const w = bmp.width * k, hh = bmp.height * k;
    const x = (i % cols) * cell, y = Math.floor(i / cols) * ch;
    cx.drawImage(bmp, x + (cell - w) / 2, y + (ch - hh) / 2, w, hh);
    if (bmp.close) bmp.close();
    cx.fillStyle = 'rgba(0,0,0,.75)'; cx.fillRect(x, y, 40, 34);
    cx.fillStyle = '#fff'; cx.font = 'bold 24px sans-serif'; cx.fillText(String(i + 1), x + 11, y + 26);
    cx.strokeStyle = '#999'; cx.strokeRect(x + .5, y + .5, cell - 1, ch - 1);
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  return blob;
}
