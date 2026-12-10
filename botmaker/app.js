import * as db from './db.js';
import { newBot, newLore, importFile, exportCharx, exportJson, exportPng, mimeOf } from './card.js';
import * as ai from './ai.js';
import * as sync from './sync.js';

// ---------- 작은 도구 ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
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
function toast(msg, ms = 2500) {
  const t = document.getElementById('toast');
  t.textContent = msg;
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
function safeName(s) { return (s || '봇').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60); }
const urls = new Map();
function blobUrl(img) {
  if (!urls.has(img.id)) urls.set(img.id, URL.createObjectURL(img.blob));
  return urls.get(img.id);
}
function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, multiple });
    inp.onchange = () => resolve([...inp.files]);
    inp.click();
  });
}

// ---------- 상태 ----------
const state = { bot: null, tab: 'basic', settings: {}, nav: 0 };
let saveTimer;
function touch() {
  state.bot.updated = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 5000);
}
let syncTimer;
async function runSync({ quiet = true } = {}) {
  if (!sync.enabled(state.settings)) return;
  await saveNow();
  const nav = state.nav;
  try {
    const r = await sync.syncNow(state.settings, state.bot);
    if (state.bot) await db.putBot(state.bot);
    if (nav === state.nav && !state.bot && r && r.pulled) home({ noSync: true });
    if (!quiet) toast(sync.status.msg);
  } catch (e) {
    if (!quiet) toast('동기화 실패: ' + e.message, 6000);
  }
}
function cloudBtn() {
  const b = h('button', { class: 'btn icon cloud', 'aria-label': '동기화', onclick: () => sync.enabled(state.settings) ? runSync({ quiet: false }) : settingsSheet() });
  const paint = (st) => {
    const on = sync.enabled(state.settings);
    b.textContent = !on ? '☁︎ 꺼짐' : st.state === 'busy' ? '☁︎ …' : st.state === 'error' ? '☁︎ ⚠' : '☁︎ ✓';
    b.title = !on ? '기기 간 동기화가 꺼져 있어요' : st.msg || '';
  };
  paint(sync.status);
  const off = sync.onStatus((st) => { if (!b.isConnected) return off(); paint(st); });
  return b;
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (state.bot) await db.putBot(state.bot);
}
async function loadSettings() { state.settings = (await db.getKv('settings')) || { provider: 'vertex', region: 'global', model: '' }; }
async function saveSettings() { await db.setKv('settings', state.settings); }

// ---------- 화면: 홈 ----------
async function home({ noSync = false } = {}) {
  await saveNow();
  state.bot = null;
  state.nav++;
  if (!noSync) setTimeout(runSync, 0);
  location.hash = '';
  const bots = (await db.listBots()).sort((a, b) => b.updated - a.updated);
  $app.replaceChildren(
    h('header', {}, h('h1', {}, '공방 봇 만들기'), cloudBtn(), h('button', { class: 'btn icon', onclick: settingsSheet, 'aria-label': '설정' }, '⚙︎')),
    h('main', { class: 'botlist-root' },
      h('div', { class: 'row', style: 'margin-bottom:12px' },
        h('button', { class: 'btn primary grow', onclick: async () => { const b = newBot(); await db.putBot(b); openBot(b.id); } }, '+ 새 봇'),
        h('button', { class: 'btn ai grow', onclick: () => draftSheet(null) }, '✨ AI로 새 봇'),
        h('button', { class: 'btn grow', onclick: doImport }, '불러오기'),
      ),
      bots.length
        ? h('div', { class: 'list' }, bots.map((b) => {
            const icon = b.images.find((i) => i.kind === 'icon');
            return h('div', { class: 'botcard', onclick: () => openBot(b.id) },
              icon ? h('img', { src: blobUrl(icon), alt: '' }) : h('div', { class: 'ph' }),
              h('div', { class: 'grow' },
                h('div', { class: 't' }, b.name || '(이름 없음)'),
                h('div', { class: 's' }, `로어북 ${b.lore.length}개 · 그림 ${b.images.length}장 · ${new Date(b.updated).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}`)));
          }))
        : h('div', { class: 'empty' }, '아직 봇이 없어요.', h('br'), '새로 만들거나 charx·png·json 봇을 불러오세요.'),
      h('p', { class: 'hint', style: 'margin-top:24px' }, '봇은 이 폰 브라우저 안에만 저장돼요. 다른 기기로 옮기려면 charx로 내보내세요.'),
    ),
  );
}

async function doImport() {
  const files = await pickFile('.charx,.png,.json,.jpg,.jpeg,.webp,application/json,image/png', true);
  let last = null;
  for (const f of files) {
    try {
      const bot = await importFile(f);
      await db.putBot(bot);
      last = bot;
      toast(`${bot.name || f.name} 불러왔어요`);
    } catch (e) {
      toast(`${f.name}: ${e.message}`, 5000);
    }
  }
  if (last && files.length === 1) openBot(last.id);
  else home();
}

// ---------- 화면: 봇 편집 ----------
async function openBot(id) {
  state.nav++;
  const bot = await db.getBot(id);
  if (!bot) return home();
  state.bot = bot;
  location.hash = 'bot/' + id;
  renderBot();
}

const TABS = [['basic', '기본'], ['greet', '인사말'], ['lore', '로어북'], ['img', '그림'], ['more', '더보기'], ['out', '내보내기']];

function renderBot() {
  const b = state.bot;
  const title = h('h1', {}, b.name || '(이름 없음)');
  $app.replaceChildren(
    h('header', {},
      h('button', { class: 'btn icon', onclick: home, 'aria-label': '뒤로' }, '‹'),
      title,
      cloudBtn(),
      h('button', { class: 'btn ai small', onclick: () => draftSheet(b) }, '✨ AI'),
    ),
    h('nav', { class: 'tabs' }, TABS.map(([k, label]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => { state.tab = k; renderBot(); } }, label))),
    h('main', {}, tabBody(state.tab)),
  );
}

function field(label, key, { tall = false, hint = '', single = false } = {}) {
  const b = state.bot;
  const count = h('div', { class: 'count' }, `${(b[key] || '').length}자`);
  const input = single
    ? h('input', { type: 'text', value: b[key] || '', oninput: (e) => { b[key] = e.target.value; touch(); if (key === 'name') document.querySelector('header h1').textContent = b.name || '(이름 없음)'; } })
    : h('textarea', { class: tall ? 'tall' : '', value: b[key] || '', oninput: (e) => { b[key] = e.target.value; count.textContent = `${b[key].length}자`; touch(); } });
  return [
    h('label', { class: 'f' }, label, hint && h('small', {}, ' · ' + hint)),
    input,
    !single && h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => rewriteSheet(label, () => b[key], (v) => { b[key] = v; touch(); renderBot(); }) }, '✨ 다듬기'), h('div', { class: 'grow' }), count),
  ];
}

function tabBody(tab) {
  const b = state.bot;
  if (tab === 'basic') {
    return [
      field('이름', 'name', { single: true }),
      field('설명', 'description', { tall: true, hint: '캐릭터 외모·성격·배경. {{char}}·{{user}} 사용 가능' }),
      field('성격 요약', 'personality'),
      field('상황 설정', 'scenario'),
    ];
  }
  if (tab === 'greet') {
    const list = h('div', {});
    const draw = () => list.replaceChildren(...b.alternate_greetings.map((g, i) => h('div', { class: 'card greet' },
      h('div', { class: 'row' }, h('b', { class: 'grow' }, `다른 인사말 ${i + 1}`), h('button', { class: 'btn small danger', onclick: () => { if (confirm('이 인사말을 지울까요?')) { b.alternate_greetings.splice(i, 1); touch(); draw(); } } }, '지우기')),
      h('textarea', { class: 'tall', value: g, oninput: (e) => { b.alternate_greetings[i] = e.target.value; touch(); } }),
    )));
    draw();
    return [
      field('첫 메시지', 'first_mes', { tall: true }),
      list,
      h('button', { class: 'btn', style: 'margin-top:10px', onclick: () => { b.alternate_greetings.push(''); touch(); draw(); } }, '+ 다른 인사말 추가'),
    ];
  }
  if (tab === 'lore') return loreTab();
  if (tab === 'img') return imgTab();
  if (tab === 'more') {
    return [
      field('대화 예시', 'mes_example', { hint: '<START>로 구분' }),
      field('시스템 프롬프트', 'system_prompt', { hint: '비우면 리스 기본값' }),
      field('탈옥/마지막 지시', 'post_history_instructions'),
      field('제작자 메모', 'creator_notes', { hint: '봇 소개글' }),
      field('제작자', 'creator', { single: true }),
      field('버전', 'character_version', { single: true }),
      h('label', { class: 'f' }, '태그', h('small', {}, ' · 쉼표로 구분')),
      h('input', { type: 'text', value: b.tags.join(', '), oninput: (e) => { b.tags = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); touch(); } }),
      h('div', { style: 'margin-top:30px' },
        h('button', { class: 'btn', onclick: async () => { const c = structuredClone(b); c.id = crypto.randomUUID(); c.name = (b.name || '봇') + ' 사본'; c.updated = Date.now(); c.images = c.images.map((im) => ({ ...im, id: crypto.randomUUID() })); await db.putBot(c); toast('사본을 만들었어요'); } }, '사본 만들기'),
        ' ',
        h('button', { class: 'btn danger', onclick: async () => { if (confirm(`"${b.name || '이 봇'}"을 지울까요? 되돌릴 수 없어요.`)) { clearTimeout(saveTimer); await db.deleteBot(b.id); await sync.markDeleted(b.id); state.bot = null; home(); } } }, '봇 지우기'),
      ),
    ];
  }
  if (tab === 'out') return outTab();
}

// ---------- 로어북 ----------
let openLore = null;
let loreFilter = '';
function loreTab() {
  const b = state.bot;
  const wrap = h('div', {});
  const draw = () => {
    const q = loreFilter.trim().toLowerCase();
    const items = b.lore
      .map((l, i) => [l, i])
      .filter(([l]) => !q || l.name.toLowerCase().includes(q) || l.keys.join(',').toLowerCase().includes(q) || l.content.toLowerCase().includes(q));
    wrap.replaceChildren(...items.map(([l, i]) => loreItem(l, i, draw)));
  };
  draw();
  return [
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: () => { const l = newLore(); b.lore.push(l); openLore = l.id; touch(); draw(); setTimeout(() => wrap.lastChild && wrap.lastChild.scrollIntoView({ behavior: 'smooth' }), 50); } }, '+ 항목 추가'),
      h('button', { class: 'btn ai', onclick: () => loreAiSheet(draw) }, '✨ AI로 항목 만들기'),
    ),
    h('input', { type: 'text', placeholder: '검색', value: loreFilter, style: 'margin-top:10px', oninput: (e) => { loreFilter = e.target.value; draw(); } }),
    h('p', { class: 'hint' }, `${b.lore.length}개 · 대화에 '불러올 낱말'이 나오면 그 항목이 AI에게 전달돼요. '항상'은 늘 전달.`),
    wrap,
  ];
}

function loreItem(l, i, redraw) {
  const b = state.bot;
  const isOpen = openLore === l.id;
  const head = h('div', { class: 'lore-h', onclick: () => { openLore = isOpen ? null : l.id; redraw(); } },
    h('span', { class: 'n' }, l.name || '(이름 없음)'),
    l.folder && h('span', { class: 'tag' }, '폴더'),
    l.constant && h('span', { class: 'tag on' }, '항상'),
    !l.enabled && h('span', { class: 'tag' }, '꺼짐'),
    h('span', {}, isOpen ? '▴' : '▾'),
  );
  const sub = h('div', { class: 'k' }, l.constant ? '' : (l.keys.join(', ') || '낱말 없음'));
  if (!isOpen) return h('div', { class: 'card' + (l.enabled ? '' : ' off') }, head, sub);
  return h('div', { class: 'card' },
    head,
    h('label', { class: 'f' }, '이름'),
    h('input', { type: 'text', value: l.name, oninput: (e) => { l.name = e.target.value; head.querySelector('.n').textContent = l.name || '(이름 없음)'; touch(); } }),
    h('label', { class: 'f' }, '불러올 낱말', h('small', {}, ' · 쉼표로 구분')),
    h('input', { type: 'text', value: l.keys.join(', '), oninput: (e) => { l.keys = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); touch(); } }),
    h('label', { class: 'f' }, '내용'),
    h('textarea', { class: 'tall', value: l.content, oninput: (e) => { l.content = e.target.value; touch(); } }),
    h('div', { class: 'row', style: 'margin-top:8px' },
      h('label', {}, h('input', { type: 'checkbox', checked: l.constant, onchange: (e) => { l.constant = e.target.checked; touch(); } }), ' 항상'),
      h('label', {}, h('input', { type: 'checkbox', checked: l.enabled, onchange: (e) => { l.enabled = e.target.checked; touch(); } }), ' 켜짐'),
      h('label', {}, '순서 ', h('input', { type: 'number', value: l.order, style: 'width:80px', oninput: (e) => { l.order = Number(e.target.value) || 0; touch(); } })),
    ),
    h('div', { class: 'row', style: 'margin-top:10px' },
      h('button', { class: 'btn small', onclick: () => rewriteSheet('로어북: ' + (l.name || ''), () => l.content, (v) => { l.content = v; touch(); redraw(); }) }, '✨ 다듬기'),
      h('button', { class: 'btn small', disabled: i === 0, onclick: () => { [b.lore[i - 1], b.lore[i]] = [b.lore[i], b.lore[i - 1]]; touch(); redraw(); } }, '▲'),
      h('button', { class: 'btn small', disabled: i === b.lore.length - 1, onclick: () => { [b.lore[i + 1], b.lore[i]] = [b.lore[i], b.lore[i + 1]]; touch(); redraw(); } }, '▼'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small danger', onclick: () => { if (confirm('이 항목을 지울까요?')) { b.lore.splice(i, 1); touch(); redraw(); } } }, '지우기'),
    ),
  );
}

// ---------- 그림 ----------
const KIND = { icon: '대표', emotion: '감정', other: '기타' };
function imgTab() {
  const b = state.bot;
  const grid = h('div', { class: 'imgs' });
  const draw = () => grid.replaceChildren(...b.images.map((im, i) => h('div', { class: 'card' },
    h('img', { src: blobUrl(im), alt: im.name, loading: 'lazy' }),
    h('select', { style: 'margin-top:6px', onchange: (e) => {
      if (e.target.value === 'icon') b.images.forEach((o) => { if (o.kind === 'icon') o.kind = 'other'; });
      im.kind = e.target.value; touch(); draw();
    } }, Object.entries(KIND).map(([k, v]) => h('option', { value: k, selected: im.kind === k }, v))),
    h('input', { type: 'text', value: im.name, placeholder: '이름 (예: 웃음)', style: 'margin-top:6px', oninput: (e) => { im.name = e.target.value; touch(); } }),
    h('button', { class: 'btn small danger', style: 'margin-top:6px;width:100%', onclick: () => { if (confirm('이 그림을 지울까요?')) { b.images.splice(i, 1); touch(); draw(); } } }, '지우기'),
  )));
  draw();
  return [
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: async () => {
        const files = await pickFile('image/*', true);
        for (const f of files) {
          const ext = (f.name.split('.').pop() || 'png').toLowerCase();
          const kind = b.images.some((x) => x.kind === 'icon') ? 'emotion' : 'icon';
          b.images.push({ id: crypto.randomUUID(), kind, name: kind === 'icon' ? '대표' : f.name.replace(/\.[^.]+$/, ''), ext, blob: new Blob([await f.arrayBuffer()], { type: f.type || mimeOf(ext) }) });
        }
        touch(); draw();
      } }, '+ 폰에서 그림 넣기'),
      h('button', { class: 'btn', disabled: true, title: '곧 추가돼요' }, '🎨 공방에서 그리기 (준비 중)'),
    ),
    h('p', { class: 'hint' }, '대표 그림은 봇 프로필이에요. 감정 그림은 이름(예: 웃음, 화남)으로 리스 감정 표시에 쓰여요.'),
    grid,
  ];
}

// ---------- 내보내기 ----------
function outTab() {
  const b = state.bot;
  const run = (fn, ext) => async () => {
    try { await saveNow(); download(await fn(b), safeName(b.name) + ext); }
    catch (e) { toast(e.message, 5000); }
  };
  return [
    h('div', { class: 'card' },
      h('b', {}, 'charx (추천)'),
      h('p', { class: 'hint' }, '그림·로어북까지 다 들어가요. 리스·포켓리스·더스크 스튜디오에서 그대로 불러와요.'),
      b.risum && h('p', { class: 'hint' }, '이 봇엔 리스 모듈(정규식·트리거·더스크 규칙)이 들어 있어요. 그것까지 옮기려면 charx로 내보내세요.'),
      h('button', { class: 'btn primary', onclick: run(exportCharx, '.charx') }, 'charx 내려받기')),
    h('div', { class: 'card' },
      h('b', {}, 'PNG 카드'),
      h('p', { class: 'hint' }, '대표 그림 안에 봇 정보를 넣은 파일이에요. 다른 앱과도 잘 맞아요.'),
      h('button', { class: 'btn', onclick: run(exportPng, '.png') }, 'PNG 내려받기')),
    h('div', { class: 'card' },
      h('b', {}, 'JSON'),
      h('p', { class: 'hint' }, '글만 들어가요 (그림 빠짐).'),
      h('button', { class: 'btn', onclick: run(async (x) => exportJson(x), '.json') }, 'JSON 내려받기')),
  ];
}

// ---------- 시트(아래에서 올라오는 창) ----------
function sheet(title, ...body) {
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } });
  const close = () => bg.remove();
  bg.append(h('div', { class: 'sheet' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), h('button', { class: 'btn small', onclick: close }, '닫기')), ...body));
  document.body.append(bg);
  return close;
}

function busy(btn, on, label) {
  btn.disabled = on;
  btn.replaceChildren(...(on ? [h('span', { class: 'spin' }), ' 쓰는 중…'] : [label]));
}

function botContext(b) {
  return `이름: ${b.name}\n설명:\n${b.description}\n성격: ${b.personality}\n상황: ${b.scenario}\n로어북 항목: ${b.lore.map((l) => l.name).join(', ')}`;
}

function draftSheet(existing) {
  const ta = h('textarea', { placeholder: '예) 조선시대 궁궐을 배경으로, 무뚝뚝하지만 다정한 호위무사 남캐. {{user}}는 몰락한 왕족. 로어북에 궁궐 인물들 넣어줘.' });
  const go = h('button', { class: 'btn ai', style: 'margin-top:10px;width:100%' }, '✨ 초안 만들기');
  const note = existing ? h('p', { class: 'hint' }, '지금 봇의 이름·설명·성격·상황·첫 메시지를 새로 쓰고, 로어북 항목은 뒤에 더해요.') : h('p', { class: 'hint' }, '새 봇을 만들어요.');
  const close = sheet(existing ? 'AI로 봇 다시 쓰기' : 'AI로 새 봇', note, ta, go);
  go.onclick = async () => {
    if (!ta.value.trim()) return toast('어떤 봇인지 적어 주세요');
    busy(go, true);
    try {
      const prompt = (existing ? `지금 봇 설정:\n${botContext(existing)}\n\n요청: ` : '') + ta.value;
      const j = ai.extractJson(await ai.chat(state.settings, ai.DRAFT_SYSTEM, prompt));
      const b = existing || newBot();
      for (const k of ['name', 'description', 'personality', 'scenario', 'first_mes']) if (typeof j[k] === 'string' && j[k]) b[k] = j[k];
      if (Array.isArray(j.alternate_greetings)) b.alternate_greetings.push(...j.alternate_greetings.filter((x) => typeof x === 'string' && x));
      addLore(b, j.lore);
      b.updated = Date.now();
      await db.putBot(b);
      close();
      toast('초안을 만들었어요');
      state.tab = 'basic';
      openBot(b.id);
    } catch (e) {
      toast(e.message, 6000);
      busy(go, false, '✨ 초안 만들기');
    }
  };
}

function addLore(b, arr) {
  if (!Array.isArray(arr)) return 0;
  let n = 0;
  for (const x of arr) {
    if (!x || typeof x.content !== 'string') continue;
    b.lore.push({ ...newLore(), name: String(x.name || ''), keys: Array.isArray(x.keys) ? x.keys.map(String) : [], content: x.content, constant: !!x.constant });
    n++;
  }
  return n;
}

function loreAiSheet(redraw) {
  const b = state.bot;
  const ta = h('textarea', { placeholder: '예) 궁궐의 주요 장소 5곳, 또는 {{char}}의 과거 사건' });
  const go = h('button', { class: 'btn ai', style: 'margin-top:10px;width:100%' }, '✨ 항목 만들기');
  const close = sheet('AI로 로어북 항목 만들기', ta, go);
  go.onclick = async () => {
    if (!ta.value.trim()) return toast('무엇을 만들지 적어 주세요');
    busy(go, true);
    try {
      const prompt = `봇 설정:\n${botContext(b)}\n\n요청: ${ta.value}`;
      const j = ai.extractJson(await ai.chat(state.settings, ai.LORE_SYSTEM, prompt));
      const n = addLore(b, j.lore);
      touch();
      close();
      toast(`${n}개 항목을 더했어요`);
      redraw();
    } catch (e) {
      toast(e.message, 6000);
      busy(go, false, '✨ 항목 만들기');
    }
  };
}

function rewriteSheet(label, get, set) {
  const ta = h('textarea', { placeholder: '예) 더 길고 자세하게 / 말투를 반말로 / 문장 다듬기' });
  const go = h('button', { class: 'btn ai', style: 'margin-top:10px;width:100%' }, '✨ 다듬기');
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
      toast('다듬었어요');
      showUndo(() => set(before));
    } catch (e) {
      toast(e.message, 6000);
      busy(go, false, '✨ 다듬기');
    }
  };
}

function showUndo(fn) {
  const t = document.getElementById('toast');
  setTimeout(() => {
    t.replaceChildren('다듬었어요 ', h('button', { class: 'btn small', onclick: () => { fn(); t.hidden = true; } }, '되돌리기'));
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 8000);
  }, 50);
}

// ---------- 설정 ----------
function settingsSheet() {
  const s = state.settings;
  const saInfo = h('p', { class: 'hint' }, s.sa ? `넣은 계정: ${s.sa.client_email} (프로젝트 ${s.sa.project_id})` : '아직 안 넣었어요.');
  const vertexBox = h('div', {},
    h('label', { class: 'f' }, '서비스 계정 JSON'),
    saInfo,
    h('button', { class: 'btn', onclick: async () => {
      const [f] = await pickFile('.json,application/json');
      if (!f) return;
      try { s.sa = ai.parseServiceAccount(await f.text()); await saveSettings(); saInfo.textContent = `넣은 계정: ${s.sa.client_email} (프로젝트 ${s.sa.project_id})`; toast('넣었어요'); }
      catch (e) { toast(e.message, 5000); }
    } }, 'JSON 파일 고르기'),
    h('label', { class: 'f' }, '지역', h('small', {}, ' · 보통 global, 안 되면 us-east5 등')),
    h('input', { type: 'text', value: s.region || 'global', oninput: (e) => { s.region = e.target.value; saveSettings(); } }),
    h('label', { class: 'f' }, '모델 이름', h('small', {}, ' · Vertex 모델 정원에서 쓰는 이름 그대로')),
    h('input', { type: 'text', value: s.model || '', placeholder: '예) gemini-2.5-pro (Claude 모델도 이름 그대로 적으면 돼요)', list: 'models', oninput: (e) => { s.model = e.target.value; saveSettings(); } }),
    h('datalist', { id: 'models' }, ['gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash'].map((m) => h('option', { value: m }))),
  );
  const syncBox = h('div', { class: 'card', style: 'margin-top:18px' },
    h('b', {}, '☁︎ 기기 간 동기화'),
    h('p', { class: 'hint' }, '같은 JSON과 버킷 이름을 폰·집 PC·회사 PC에 넣으면 봇이 자동으로 맞춰져요. 비우면 이 기기에만 저장해요.'),
    h('label', { class: 'f' }, '구글 클라우드 저장소 버킷 이름'),
    h('input', { type: 'text', value: s.bucket || '', placeholder: '예) gongbang-bots-1234', oninput: (e) => { s.bucket = e.target.value.trim(); saveSettings(); } }),
    h('button', { class: 'btn', style: 'margin-top:8px', onclick: async (e) => {
      const btn = e.currentTarget; busy(btn, true);
      try { await sync.testBucket(s); await runSync({ quiet: false }); }
      catch (err) { toast(err.message, 7000); }
      busy(btn, false, '지금 동기화');
    } }, '지금 동기화'),
  );
  const test = h('button', { class: 'btn ai', style: 'margin-top:16px;width:100%' }, '연결 시험');
  test.onclick = async () => {
    busy(test, true);
    try { const r = await ai.chat(s, '짧게 답해.', '안녕? 한 문장으로 인사해 줘.', { maxTokens: 200 }); toast('연결됨: ' + r.slice(0, 60), 5000); }
    catch (e) { toast(e.message, 7000); }
    busy(test, false, '연결 시험');
  };
  s.provider = 'vertex';
  sheet('설정 · AI 연결 (Vertex AI)',
    vertexBox, test, syncBox,
    h('p', { class: 'hint', style: 'margin-top:16px' }, '서비스 계정 JSON은 이 브라우저에만 저장되고, 구글 말고 다른 곳으로 보내지 않아요.'),
  );
}

// ---------- 시작 ----------
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
window.addEventListener('hashchange', () => {
  const m = location.hash.match(/^#bot\/(.+)$/);
  if (!m && state.bot) home();
});
(async () => {
  await db.persist();
  await loadSettings();
  const m = location.hash.match(/^#bot\/(.+)$/);
  if (m) { openBot(m[1]); runSync(); } else home();
  setInterval(() => { if (document.visibilityState === 'visible') runSync(); }, 120000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(); });
})();
