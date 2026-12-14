// 배포 전 점검: 만들어진 앱을 실제로 열어 첫 화면이 그려지는지(폰 폭, 밝게·어둡게) 확인해요.
// 사용: node scripts/smoke-botmaker.js botmaker   (playwright 필요)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(process.argv[2] || 'botmaker');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(0, async () => {
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  let bad = 0;
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  for (const scheme of ['light', 'dark']) for (const first of [true, false]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, colorScheme: scheme, isMobile: true });
    if (!first) await ctx.addInitScript(() => { try { localStorage.setItem('gbSeen', '1'); } catch (e) {} });
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && /\.(js|css)(\?|$)/.test(r.url())) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
    await p.goto(url, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
    const n = await p.evaluate(() => (document.getElementById('app') || { children: [] }).children.length);
    const txt = await p.evaluate(() => document.body.innerText);
    const ok = n > 0 && /봇 만들기/.test(txt) && !/앱이 아직 못 켜졌어요/.test(txt) && !errs.length;
    console.log((ok ? 'OK  ' : 'FAIL'), scheme, first ? '첫 실행' : '재방문', errs.join(' | ').slice(0, 300));
    if (!ok) bad++;
    await ctx.close();
  }
  // ----- 큰 봇 점검: 인물 60명·그림 121장(실제 크기 832×1216)짜리 봇으로 카드·위키·탭·관계도·플레이·AI 답(연출)까지 열어 봐요 -----
  // 오늘 같은 사고(그림이 많아지자 위키·플레이에서 앱이 꺼짐, 연출 코드가 답을 그리다 멈춤)를 올리기 전에 잡으려는 거예요.
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, colorScheme: scheme, isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); const errs = []; const step = [];
    p.on('pageerror', (e) => errs.push(e.message + ' @ ' + String(e.stack || '').split('\n')[1]));
    p.on('dialog', (d) => d.dismiss().catch(() => {}));
    // 가짜 구독 연결: 본 이야기 요청에는 전투·대사·편지·문자·속보가 섞인 답을, 나머지(기록 등)에는 빈 JSON 을 줘요
    const STORY = '[시기: D+0 23:10] [장소: 폐공장]\n\n비가 쏟아졌다. 가람1이 검을 뽑았다. 칼날이 번쩍였다. 쾅! 벽이 무너졌다. 가람2가 주먹을 내질렀다. 피가 튀었다.\n"물러서!" 가람1이 외쳤다.\n"싫어." 가람2가 낮게 속삭였다.\n(…무섭다.)\n\n[문자]\n가람3: 어디야?\n나: 공장.\n[/끝]\n\n[편지]\n가람1에게. 오늘 밤은 돌아오지 마라. 문은 잠가 두겠다. 가람2 올림\n[/끝]\n\n[기사]\n폐공장 붕괴 | 오늘 밤 폐공장 벽이 무너졌다.\n\n가람4가 처음으로 모습을 드러냈다. 가람4의 눈이 금빛으로 빛나며 각성했다.';
    await ctx.route('http://127.0.0.1:9/**', async (route) => {
      const rq = route.request(); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-private-network': 'true' };
      if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (rq.method() === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ app: 'gongbang-sub-relay', vision: false, engines: ['claude'] }) });
      let body = {}; try { body = JSON.parse(rq.postData() || '{}'); } catch (e) {}
      const side = /기록 담당|JSON/.test(String(body.system || '').slice(0, 400)) && !/롤플레이를 이어|이야기를 이어/.test(String(body.system || '').slice(0, 200));
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ text: side ? '{}' : STORY }) });
    });
    const click = (t, sel = 'button') => p.evaluate(([t, sel]) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.offsetParent && x.textContent.includes(t)).pop(); if (e) e.click(); return !!e; }, [t, sel]);
    const must = async (name, ok) => { step.push((ok ? '✓' : '✗') + name); if (!ok) errs.push('단계 실패: ' + name); };
    const closeSheets = () => p.evaluate(() => { for (let i = 0; i < 5; i++) { const bg = [...document.querySelectorAll('.sheet-bg')].pop(); if (!bg) break; const c = [...bg.querySelectorAll('button')].find((x) => x.textContent.trim() === '닫기'); if (c) c.click(); else bg.remove(); } });
    try {
      await p.goto(url + 'icon.svg');
      const id = await p.evaluate(async (N) => {
        const C = await import('./card.js'), D = await import('./db.js');
        const mk = async (w, hh, i) => { const c = new OffscreenCanvas(w, hh), x = c.getContext('2d'); x.fillStyle = `hsl(${(i * 47) % 360} 60% 55%)`; x.fillRect(0, 0, w, hh); for (let k = 0; k < 40; k++) { x.fillStyle = `hsla(${(k * 31 + i * 7) % 360} 70% 50% / .5)`; x.fillRect((k * 97 + i * 13) % w, (k * 211) % hh, 120, 120); } return c.convertToBlob({ type: 'image/webp', quality: 0.8 }); };
        const bot = C.newBot(); bot.name = '점검용 큰 봇'; bot.description = '점검용'; bot.first_mes = '[시기: D+0 09:00] [장소: 광장]\n\n아침이다. "안녕." 가람1이 말했다.';
        bot.relations = []; let n = 0;
        for (let i = 1; i <= N; i++) {
          const l = C.newLore(); l.name = '가람' + i; l.keys = ['가람' + i]; l.content = `이름: 가람${i}\n나이: ${20 + (i % 30)}\n점검용 인물 ${i}. 조용하고 단단한 사람.`;
          l.ext ||= {}; l.ext.da_kind = i % 11 === 0 ? 'place' : 'person';
          l.ext.gongbang_look = { appearance: '1girl, black hair', outfits: [{ name: '평소', tags: 'white shirt' }, { name: '전투', tags: 'armor' }] };
          bot.lore.push(l);
          for (const [nm, shot] of [['대표', 'face'], ['전신', 'full']]) bot.images.push({ id: crypto.randomUUID(), kind: 'other', name: `${l.name}_${nm}`, ext: 'webp', who: l.name, main: false, era: '', shot, blob: await mk(832, 1216, n++) });
          if (i > 1) bot.relations.push({ a: '가람' + (i - 1), b: l.name, label: '동료' });
        }
        bot.images.push({ id: crypto.randomUUID(), kind: 'icon', name: '대표', ext: 'webp', blob: await mk(832, 1216, n++) });
        bot.updated = Date.now();
        await D.putBot(bot);
        await D.setKv('settings', { provider: 'sub', subRelay: 'http://127.0.0.1:9' }); await D.setKv('guideSeen', 1);
        localStorage.setItem('gbSeen', '1');
        return bot.id;
      }, 60);
      await p.goto('about:blank'); await p.goto(url + '#bot/' + id); await p.waitForSelector('.ptile', { timeout: 15000 });
      await p.evaluate(() => { const a = document.getElementById('aipanel'); if (a) a.style.display = 'none'; });
      await p.waitForTimeout(1500);
      await must('카드 목록(인물 타일)', (await p.evaluate(() => document.querySelectorAll('.ptile').length)) >= 40);
      await must('목록 그림이 작게 줄여져 뜸', await p.evaluate(() => { const im = document.querySelector('.ptile img'); return !!im && im.naturalWidth > 1 && im.naturalWidth <= 700; }));
      await must('프로필 칸 그림이 3:4 상반신 창으로 뜸', await p.evaluate(() => { const ims = [...document.querySelectorAll('.ptile img')].filter((i) => i.naturalWidth > 1); return ims.length >= 10 && ims.every((i) => { const r = i.naturalHeight / i.naturalWidth; return r > 1.2 && r < 1.45; }); }));
      await p.click('.ptile'); await p.waitForTimeout(900);
      await must('인물 위키 열림', await p.evaluate(() => !!document.querySelector('.sheet.wiki') && /가람/.test(document.querySelector('.sheet.wiki').textContent)));
      await closeSheets();
      for (const t of ['🗺 지도', '🏆 티어', '📦 도감', '🗂 카드']) { await must(t + ' 탭', await click(t)); await p.waitForTimeout(900); }
      await click('⋯'); await p.waitForTimeout(400);
      for (const t of ['인물 관계도', '버전 기록', '로어북 점검', '에셋 자동 검사', '토큰 계산기']) {
        if (!(await p.evaluate(() => document.querySelectorAll('.sheet-bg').length))) { await click('⋯'); await p.waitForTimeout(400); }
        await must('⋯ ' + t, await click(t, '.sheet-bg button')); await p.waitForTimeout(700); await closeSheets(); await p.waitForTimeout(200);
      }
      // 💾 버전 남기기: 버전 기록에는 그림 파일을 넣지 않아요 (그림째 넣으면 저장할 때마다 수백 MB를 다시 써요)
      await click('⋯'); await p.waitForTimeout(400); await click('버전 기록', '.sheet-bg button'); await p.waitForTimeout(500); await click('지금 버전 남기기'); await p.waitForTimeout(2000);
      await must('버전 기록에 그림 파일이 안 들어감', await p.evaluate(async (id) => { const D = await import('./db.js'); const l = (await D.getKv('ver2:' + id)) || []; return l.length === 1 && l[0].bot.images.length === 121 && l[0].bot.images.every((im) => !(im.blob instanceof Blob)); }, id));
      await closeSheets();
      // ▶ 플레이: 새 이야기 → 한 번 보내기 → 답이 그려지고(연출 포함) 오류가 없어야 해요
      await click('▶ 플레이'); await p.waitForTimeout(1200); await click('+ 새 이야기');
      await p.waitForSelector('.playpage', { timeout: 30000 }); await p.waitForTimeout(2500);
      await must('플레이 첫 장면', await p.evaluate(() => /아침이다/.test(document.querySelector('.playpage .chatlog').shadowRoot.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('.playpage button')].find((x) => x.offsetParent && x.classList.contains('primary')).click());
      await p.waitForFunction(() => /비가 쏟아졌다/.test(((document.querySelector('.playpage .chatlog') || {}).shadowRoot || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(3500);
      await must('AI 답이 화면에 그려짐', await p.evaluate(() => /비가 쏟아졌다/.test(document.querySelector('.playpage .chatlog').shadowRoot.textContent)));
      await must('소품 카드(문자·편지·기사)', (await p.evaluate(() => document.querySelector('.playpage .chatlog').shadowRoot.querySelectorAll('details.prop').length)) >= 2);
      for (const t of ['☰ 더보기']) { await click(t); await p.waitForTimeout(500); }
      for (const t of ['이야기 기록', '세계 연표', '장 포스터', '인물 근황', '관계·마음', '세계 소식', '도감', '지난 이야기']) {
        if (!(await p.evaluate(() => document.querySelectorAll('.sheet-bg').length))) { await click('☰ 더보기'); await p.waitForTimeout(400); }
        await must('☰ ' + t, await click(t, '.sheet-bg button')); await p.waitForTimeout(600); await closeSheets(); await p.waitForTimeout(200);
      }
      // 🪶 글 사이 삽화는 줄인 그림(가로 720 이하)으로 읽고, 눌러서 크게 볼 때만 원본(832)을 읽어요
      await p.evaluate(async () => {
        const D = await import('./db.js'); const ks = await new Promise((r) => { const q = indexedDB.open('gongbang-botmaker'); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').getAllKeys(); g.onsuccess = () => r(g.result); }; });
        const key = ks.filter((k) => /^play:/.test(k))[0]; const pl = await D.getKv(key); pl.illust = [];
        for (let i = 0; i < 4; i++) { const c = new OffscreenCanvas(832, 1216), x = c.getContext('2d'); x.fillStyle = `hsl(${i * 80} 60% 50%)`; x.fillRect(0, 0, 832, 1216); const blob = await c.convertToBlob({ type: 'image/webp', quality: 0.8 }); pl.illust.push({ id: 'smk' + i, at: 1, state: 'done', caption: '점검 ' + i, who: '가람1' }); await D.setKv('playimg:smk' + i, blob); }
        await D.setKv(key, pl);
      });
      // 새로고침해도 그 이야기로 돌아오고, 멀쩡히 닫았다 연 것이니 연출이 꺼지면 안 돼요
      await p.reload(); await p.waitForSelector('.playpage', { timeout: 30000 }); await p.waitForTimeout(2500);
      await p.evaluate(async () => { const h = document.querySelector('.playpage .chatlog'); const im = h.shadowRoot.querySelector('img.ill'); if (im) im.scrollIntoView(); });
      await p.waitForTimeout(1500);
      await must('글 사이 삽화가 줄여져 뜸', await p.evaluate(() => { const ims = [...document.querySelector('.playpage .chatlog').shadowRoot.querySelectorAll('img.ill')]; return ims.length === 4 && ims.some((i) => i.naturalWidth > 1 && i.naturalWidth <= 720); }));
      await must('새로고침 뒤 이야기 다시 열림', await p.evaluate(() => /비가 쏟아졌다/.test(document.querySelector('.playpage .chatlog').shadowRoot.textContent)));
      await must('새로고침을 꺼짐으로 잘못 보지 않음 (가벼운 모드가 저절로 안 켜짐)', await p.evaluate(async () => { const D = await import('./db.js'); const s = (await D.getKv('settings')) || {}; return !(s.read && (s.read.fx === false || s.read.light)); }));
    } catch (e) { errs.push('점검 중 멈춤: ' + String(e && e.message || e).slice(0, 300)); }
    const ok = !errs.length;
    console.log((ok ? 'OK  ' : 'FAIL'), scheme, '큰 봇', ok ? step.length + '단계' : step.filter((x) => x[0] === '✗').join(' ') + ' | ' + errs.join(' | ').slice(0, 900));
    if (!ok) bad++;
    await ctx.close();
  }
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
});
