// 공방 봇 만들기 MCP 연결 (수파베이스 Edge Function).
// Claude 앱의 "커스텀 커넥터"로 넣으면, 일반 Claude 대화에서도 봇을 읽고 고칠 수 있어요.
// 주소 끝의 ?k=<연결 코드> 가 botmaker_secret 의 코드와 같아야 해요. 관리자 키는 함수 안에만 있어요.
const NAME = 'gongbang-botmaker';
const VERSION = '1.0.0';

const TEXT_FIELDS = ['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'system_prompt', 'post_history_instructions', 'creator_notes'];

const TOOLS = [
  { name: 'list_bots', description: '봇 만들기 앱에 저장된 봇 목록(이름, id, 마지막 수정 시각, 누가 고쳤는지).', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_bot', description: '봇 하나의 내용. 글 칸(설명·성격·상황·첫 메시지 등), 로어북, 관계, 티어, 도감, 세계(세력·연표·상태판)를 JSON으로 돌려줘요. 그림 파일은 이름만.', inputSchema: { type: 'object', properties: { bot_id: { type: 'string' }, parts: { type: 'array', items: { type: 'string' }, description: '일부만 볼 때: text, lore, relations, tiers, items, world, greetings 중에서. 비우면 전부.' } }, required: ['bot_id'] } },
  { name: 'update_text', description: `봇의 글 칸을 바꿔요. 칸: ${TEXT_FIELDS.join(', ')}. 바꿀 칸만 넣어요.`, inputSchema: { type: 'object', properties: { bot_id: { type: 'string' }, fields: { type: 'object', additionalProperties: { type: 'string' } } }, required: ['bot_id', 'fields'] } },
  { name: 'set_greetings', description: '추가 첫 메시지(alternate_greetings) 목록을 통째로 바꿔요.', inputSchema: { type: 'object', properties: { bot_id: { type: 'string' }, greetings: { type: 'array', items: { type: 'string' } } }, required: ['bot_id', 'greetings'] } },
  { name: 'upsert_lore', description: '로어북 항목을 더하거나 고쳐요. lore_id 나 같은 name 이 있으면 고치고, 없으면 새로 만들어요. kind: person(인물)·place(장소)·setting(설정) 등. [관계·자동] 같은 자동 칸은 쓰지 마세요(앱이 맞춰요).', inputSchema: { type: 'object', properties: { bot_id: { type: 'string' }, lore_id: { type: 'string' }, name: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } }, content: { type: 'string' }, kind: { type: 'string' }, enabled: { type: 'boolean' }, constant: { type: 'boolean', description: '항상 켜짐' } }, required: ['bot_id'] } },
  { name: 'delete_lore', description: '로어북 항목을 지워요(lore_id 또는 name).', inputSchema: { type: 'object', properties: { bot_id: { type: 'string' }, lore_id: { type: 'string' }, name: { type: 'string' } }, required: ['bot_id'] } },
  { name: 'set_part', description: '관계(relations: [{a,b,label}]), 티어(tiers), 도감(items), 세계(world) 같은 묶음을 통째로 바꿔요. 먼저 get_bot 으로 지금 모양을 보고, 같은 모양으로 넣어요.', inputSchema: { type: 'object', properties: { bot_id: { type: 'string' }, part: { type: 'string', enum: ['relations', 'tiers', 'items', 'world', 'look', 'eras'] }, value: {} }, required: ['bot_id', 'part', 'value'] } },
  { name: 'create_bot', description: '새 봇을 만들어요(글 칸만, 로어북은 upsert_lore 로).', inputSchema: { type: 'object', properties: { fields: { type: 'object', additionalProperties: { type: 'string' } } }, required: ['fields'] } },
];

export function makeHandler(env, fetchImpl = fetch) {
  const base = env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1';
  const H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
  const rest = async (path, opt = {}) => {
    const r = await fetchImpl(base + path, { ...opt, headers: { ...H, ...(opt.headers || {}) } });
    const t = await r.text();
    if (!r.ok) throw new Error('DB 오류 ' + r.status + ': ' + t.slice(0, 200));
    return t ? JSON.parse(t) : null;
  };
  let codeCache = null;
  const goodCode = async (k) => {
    if (!k || k.length < 16) return false;
    if (!codeCache) { const rows = await rest('/botmaker_secret?select=code&id=eq.1'); codeCache = rows && rows[0] && rows[0].code; }
    return k === codeCache;
  };
  // 📱 폰 서버 모드(기본. 옛 방식은 함수 비밀값 GB_PHONE=0): 봇 본체는 희준 폰에 있어요. 읽기는 거울(botmaker_mirror), 쓰기는 우편함(mail_bot)으로.
  // 폰이 1분 안에 가져가 합치고, 잘 들어가면 편지를 지워요. (botmaker/phone/README.md)
  const PHONE = env.GB_PHONE === '1';
  const TABLE = PHONE ? 'botmaker_mirror' : 'botmaker_bots';
  const getRow = async (id) => {
    const rows = await rest(`/${TABLE}?select=id,name,updated,edited_by,deleted,data&id=eq.` + encodeURIComponent(id));
    const row = rows && rows[0];
    if (!row || row.deleted) throw new Error('그런 봇이 없어요: ' + id);
    return row;
  };
  const save = async (id, data, base) => {
    if (PHONE) {
      await rest('/rpc/mail_bot', { method: 'POST', body: JSON.stringify({ p_bot: id, p_data: data, p_base: base ?? null, p_by: 'claude-mcp' }) });
      return base;
    }
    data.updated = Date.now();
    await rest('/botmaker_bots?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ data, name: data.name || '', updated: data.updated, edited_by: 'claude' }) });
    return data.updated;
  };
  const kindOf = (l) => (l.ext && (l.ext.da_kind || (l.ext.da_place ? 'place' : ''))) || '';
  const view = (d, parts) => {
    const want = (p) => !parts || !parts.length || parts.includes(p);
    const out = { id: d.id, name: d.name };
    if (want('text')) for (const k of TEXT_FIELDS) out[k] = d[k] || '';
    if (want('greetings')) out.alternate_greetings = d.alternate_greetings || [];
    if (want('lore')) out.lore = (d.lore || []).map((l) => ({ lore_id: l.id, name: l.name, kind: kindOf(l), keys: l.keys, enabled: l.enabled !== false, constant: !!l.constant, content: l.content, ...(l.ext && l.ext.group ? { group: true } : {}) }));
    for (const p of ['relations', 'tiers', 'items', 'world', 'look', 'eras']) if (want(p) && d[p] !== undefined) out[p] = d[p];
    if (!parts || !parts.length) out.images = (d.images || []).map((im) => ({ name: im.name, kind: im.kind, who: im.who }));
    return out;
  };

  const tools = {
    async list_bots() {
      const rows = await rest(`/${TABLE}?select=id,name,updated,edited_by&deleted=is.false&order=updated.desc`);
      return rows.map((r) => ({ bot_id: r.id, name: r.name, updated: new Date(Number(r.updated)).toISOString(), edited_by: r.edited_by }));
    },
    async get_bot({ bot_id, parts }) { return view((await getRow(bot_id)).data, parts); },
    async update_text({ bot_id, fields }) {
      const row = await getRow(bot_id);
      const bad = Object.keys(fields || {}).filter((k) => !TEXT_FIELDS.includes(k));
      if (bad.length) throw new Error('바꿀 수 없는 칸: ' + bad.join(', '));
      Object.assign(row.data, fields);
      await save(bot_id, row.data, row.updated);
      return { ok: true, changed: Object.keys(fields) };
    },
    async set_greetings({ bot_id, greetings }) {
      const row = await getRow(bot_id);
      row.data.alternate_greetings = (greetings || []).filter((x) => typeof x === 'string');
      await save(bot_id, row.data, row.updated);
      return { ok: true, count: row.data.alternate_greetings.length };
    },
    async upsert_lore({ bot_id, lore_id, name, keys, content, kind, enabled, constant }) {
      const row = await getRow(bot_id);
      const lore = (row.data.lore ||= []);
      let l = lore.find((x) => (lore_id && x.id === lore_id) || (!lore_id && name && x.name === name));
      const isNew = !l;
      if (!l) {
        if (!name) throw new Error('새 항목엔 name 이 필요해요');
        l = { id: crypto.randomUUID(), name, keys: [], content: '', enabled: true, constant: false, order: 100, ext: {} };
        lore.push(l);
      }
      l.ext ||= {};
      if (name !== undefined) l.name = name;
      if (keys !== undefined) l.keys = keys.map(String).filter(Boolean);
      if (content !== undefined) l.content = content;
      if (enabled !== undefined) l.enabled = !!enabled;
      if (constant !== undefined) l.constant = !!constant;
      if (kind) l.ext.da_kind = kind;
      await save(bot_id, row.data, row.updated);
      return { ok: true, created: isNew, lore_id: l.id };
    },
    async delete_lore({ bot_id, lore_id, name }) {
      const row = await getRow(bot_id);
      const lore = row.data.lore || [];
      const i = lore.findIndex((x) => (lore_id && x.id === lore_id) || (!lore_id && name && x.name === name));
      if (i < 0) throw new Error('그런 로어북 항목이 없어요');
      const [gone] = lore.splice(i, 1);
      await save(bot_id, row.data, row.updated);
      return { ok: true, deleted: gone.name };
    },
    async set_part({ bot_id, part, value }) {
      if (!['relations', 'tiers', 'items', 'world', 'look', 'eras'].includes(part)) throw new Error('바꿀 수 없는 묶음: ' + part);
      const row = await getRow(bot_id);
      row.data[part] = value;
      await save(bot_id, row.data, row.updated);
      return { ok: true, part };
    },
    async create_bot({ fields }) {
      const id = crypto.randomUUID();
      const now = Date.now();
      const data = { id, updated: now, name: '', description: '', personality: '', scenario: '', first_mes: '', alternate_greetings: [], mes_example: '', system_prompt: '', post_history_instructions: '', creator_notes: '', tags: [], lore: [], images: [], extra: {} };
      for (const [k, v] of Object.entries(fields || {})) if (TEXT_FIELDS.includes(k)) data[k] = String(v);
      if (PHONE) await save(id, data, null);
      else await rest('/botmaker_bots', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, name: data.name, updated: now, edited_by: 'claude', deleted: false, data }) });
      return { ok: true, bot_id: id };
    },
  };

  const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  const one = async (m) => {
    if (!m || m.jsonrpc !== '2.0') return fail(m && m.id, -32600, 'bad request');
    const isNote = m.id === undefined || m.id === null;
    if (m.method === 'initialize') return reply(m.id, { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: NAME, version: VERSION }, instructions: PHONE ? '공방 봇 만들기 앱의 봇을 읽고 고쳐요. 봇 본체는 희준 폰에 있고, 여기서는 봇 글 거울을 읽고 고친 걸 우편함에 넣어요. 폰이 1분 안에(꺼져 있으면 켜질 때) 받아 합쳐요. 같은 칸을 희준도 고쳤으면 희준 것이 남아요. 먼저 list_bots 로 봇을 고르고 get_bot 으로 지금 내용을 본 뒤 고쳐요.' : '공방 봇 만들기 앱의 봇을 읽고 고쳐요. 고치면 앱을 열거나 앱으로 돌아갈 때 반영돼요(덮기 전 버전은 앱의 🕘 버전 기록에 남음). 먼저 list_bots 로 봇을 고르고 get_bot 으로 지금 내용을 본 뒤 고쳐요.' });
    if (isNote) return null;
    if (m.method === 'ping') return reply(m.id, {});
    if (m.method === 'tools/list') return reply(m.id, { tools: TOOLS });
    if (m.method === 'tools/call') {
      const { name, arguments: args } = m.params || {};
      const f = tools[name];
      if (!f) return fail(m.id, -32602, 'unknown tool ' + name);
      try {
        const out = await f(args || {});
        return reply(m.id, { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] });
      } catch (e) {
        return reply(m.id, { content: [{ type: 'text', text: String(e && e.message || e) }], isError: true });
      }
    }
    return fail(m.id, -32601, 'method not found');
  };

  return async (req) => {
    const url = new URL(req.url);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS, DELETE' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const k = url.searchParams.get('k') || (url.pathname.match(/\/k\/([A-Za-z0-9]+)/) || [])[1] || '';
    if (!(await goodCode(k))) return new Response(JSON.stringify({ error: 'bad code' }), { status: 401, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'GET') return new Response('method not allowed', { status: 405, headers: { ...cors, Allow: 'POST' } });
    if (req.method === 'DELETE') return new Response(null, { status: 204, headers: cors });
    let body;
    try { body = await req.json(); } catch { return new Response(JSON.stringify(fail(null, -32700, 'parse error')), { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } }); }
    const out = Array.isArray(body) ? (await Promise.all(body.map(one))).filter(Boolean) : await one(body);
    if (!out || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202, headers: cors });
    return new Response(JSON.stringify(out), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
  };
}

// @ts-ignore Deno 에서만
if (typeof Deno !== 'undefined') {
  // @ts-ignore
  const handler = makeHandler({ SUPABASE_URL: Deno.env.get('SUPABASE_URL'), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), GB_PHONE: Deno.env.get('GB_PHONE') ?? '1' });
  // @ts-ignore
  Deno.serve(handler);
}
