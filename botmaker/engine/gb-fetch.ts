export const MODEL_URL = 'https://gongbang-engine.invalid/v1/chat/completions';
// 리스가 보내는 모델 요청을 가로채서 앱의 AI(버텍스·구독)로 돌려요
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (async (input: any, init?: any) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
  if (url && url.startsWith(MODEL_URL)) {
    try {
      const body = JSON.parse(init?.body || '{}');
      const out = await (globalThis as any).__gbModel(body.messages || []);
      return new Response(JSON.stringify({ id: 'gb', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: out }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    } catch (e: any) {
      (globalThis as any).__gbLastError = e;
      return new Response(JSON.stringify({ error: { message: String(e?.message || e) } }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
  }
  // 리스가 사이트 뿌리(/lua, /token)나 unpkg에서 받는 파일 → 엔진 폴더에 든 것으로
  if (url) {
    const u = new URL(url, location.href);
    let local: string | null = null;
    if (u.hostname === 'unpkg.com' && /wasmoon/.test(u.pathname)) local = 'glue.wasm';
    else if (u.origin === location.origin && /^\/(lua|token)\//.test(u.pathname)) local = u.pathname.slice(1);
    if (local) return realFetch(new URL('./' + local, import.meta.url).href, init);
  }
  return realFetch(input, init);
}) as any;
