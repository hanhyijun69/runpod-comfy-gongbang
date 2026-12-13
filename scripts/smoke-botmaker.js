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
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
});
