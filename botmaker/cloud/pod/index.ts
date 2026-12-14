// 🎨 공방(런팟) 켜기·끄기 + 자동 교체 (수파베이스 Edge Function `gongbang-pod`).
// 앱(폰·PC)에서 "공방 켜기"를 누르면 여기로 와요. 런팟 API 키는 이 함수만 읽는 표(botmaker_runpod)에 있어요.
//
// 켜기 순서:
//   1) 같은 저장공간(네트워크 볼륨)을 쓰는 팟이 이미 켜져 있으면 그 주소만 알려 줘요.
//   2) 지금 팟(gongbangUrl 이 가리키는 팟)을 켜 봐요. 자리가 없으면 예전에 쓰던 팟들(최근 것부터)도 켜 봐요.
//   3) 다 안 되면 같은 저장공간으로 새 팟을 만들어요(4090 → RTX PRO 4500 순, 시간당 상한 있음).
//   4) 켜진 팟 주소를 gongbangUrl 에 적어요 → 앱·다른 기기가 알아서 따라가요.
// 요청: POST { k: <연결 코드>, action: 'status' | 'start' | 'stop' | 'setKey', key?: <런팟 API 키> }
//
// 주의: 팟 안의 settings_server 를 죽이면 start.sh 가 팟을 지워요. 이 함수는 팟 안을 건드리지 않아요.

export const CONF = {
  volumeId: '4vg9v9t22e',
  namePrefix: 'comfy-gongbang',
  // 새로 만들 때 차례로 시도할 GPU (희준님이 PRO 4500 도 괜찮다고 했어요)
  gpus: ['NVIDIA GeForce RTX 4090', 'NVIDIA RTX PRO 4500 Blackwell'],
  maxCost: 1.0, // 시간당 이 값($)보다 비싸면 만들지 않아요
  tryOld: 3, // 예전 팟을 몇 개까지 켜 볼지
  // 팟이 하나도 안 남았을 때 쓸 기본 모양
  fallback: {
    image: 'runpod/pytorch:2.2.0-cu1281-torch291-ubuntu2404',
    cloud: 'SECURE',
    disk: 30,
    ports: ['8080/http', '28202/http', '22/tcp'],
    entrypoint: ['bash', '-c'],
    cmd: ['R=/workspace/runpod-comfy-gongbang; if [ -d $R/.git ]; then git -C $R pull --ff-only || true; else git clone https://github.com/hanhyijun69/runpod-comfy-gongbang $R || exit 1; fi; exec bash $R/start.sh'],
    env: { IDLE_STOP_MINUTES: '30', PROXY_PORT: '8080' },
  },
};
const PASSWORD_SECRET = '{{ RUNPOD_SECRET_gongbang_password }}';
const LIVE = ['RUNNING', 'STARTING', 'PROVISIONING', 'CREATED', 'RESTARTING'];

export const podUrl = (id) => `https://${id}-8080.proxy.runpod.net`;
export const podIdOf = (url) => (String(url || '').match(/https?:\/\/([a-z0-9]+)-8080\.proxy\.runpod\.net/i) || [])[1] || '';
const onVolume = (p, vol) => ((p.mounts && p.mounts.network) || []).some((m) => m.volumeId === vol) || p.networkVolumeId === vol;
const numOf = (name, prefix) => { if (name === prefix) return 1; const m = String(name || '').match(new RegExp('^' + prefix + '-(\\d+)$')); return m ? +m[1] : 0; };
const brief = (p) => ({ id: p.id, name: p.name, status: p.status, gpu: (p.gpu && (p.gpu.displayName || p.gpu.id)) || '', cost: p.cost ?? null, createdAt: p.createdAt || '' });

// 새 팟 만들 몸통: 가장 최근 팟의 모양을 그대로 따라 해요 (dataCenterId 는 넣지 않아요: 볼륨이 데이터센터를 정해요)
export function createBody(tpl, gpuId, name, conf = CONF) {
  const f = conf.fallback;
  const env = { ...f.env, ...((tpl && tpl.env) || {}) };
  env.IDLE_STOP_MINUTES = f.env.IDLE_STOP_MINUTES; // 옛 팟 값(20 등)을 따라 하지 않고 항상 기본값(30분)
  env.GONGBANG_PASSWORD = PASSWORD_SECRET; // 옛 팟엔 비밀번호가 그대로 적혀 있기도 해요 → 늘 런팟 비밀(secret)로
  delete env.PUBLIC_KEY;
  return {
    name,
    image: (tpl && tpl.image) || f.image,
    cloud: 'SECURE',
    gpu: { id: gpuId, count: 1, minCudaVersion: '12.8' },
    disk: (tpl && tpl.disk) || f.disk,
    ports: (tpl && tpl.ports && tpl.ports.length ? tpl.ports : f.ports),
    mounts: { network: [{ volumeId: conf.volumeId, path: '/workspace' }] },
    entrypoint: (tpl && tpl.entrypoint && tpl.entrypoint.length ? tpl.entrypoint : f.entrypoint),
    cmd: (tpl && tpl.cmd && tpl.cmd.length ? tpl.cmd : f.cmd),
    env,
    startSsh: true,
  };
}

export function makeHandler(env, fetchImpl = fetch, conf = CONF) {
  const base = env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1';
  const H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
  const rest = async (path, opt = {}) => {
    const r = await fetchImpl(base + path, { ...opt, headers: { ...H, ...(opt.headers || {}) } });
    const t = await r.text();
    if (!r.ok) throw new Error('DB 오류 ' + r.status + ': ' + t.slice(0, 200));
    return t ? JSON.parse(t) : null;
  };
  const goodCode = async (k) => {
    if (!k || k.length < 16) return false;
    const rows = await rest('/botmaker_secret?select=code&id=eq.1');
    return !!(rows && rows[0] && k === rows[0].code);
  };
  const row = async () => ((await rest('/botmaker_runpod?select=api_key,lock_at&id=eq.1')) || [])[0] || null;

  const RP = 'https://api.runpod.io/v2';
  const rp = async (key, method, path, body) => {
    let r;
    try {
      r = await fetchImpl(RP + path, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { return { ok: false, status: 0, data: null, msg: '런팟에 연결하지 못했어요' }; }
    const t = await r.text();
    let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = null; }
    const msg = (data && (data.detail || data.message || data.error || data.title)) || t.slice(0, 300);
    return { ok: r.ok, status: r.status, data, msg: String(msg || '') };
  };
  const listPods = async (key) => {
    const r = await rp(key, 'GET', '/pods?limit=100');
    if (r.status === 401 || r.status === 403) throw new Error('런팟 API 키가 맞지 않아요. 앱에서 키를 다시 넣어 주세요');
    if (!r.ok) throw new Error('런팟 팟 목록을 못 읽었어요 (' + r.status + '): ' + r.msg);
    const all = Array.isArray(r.data) ? r.data : (r.data && (r.data.pods || r.data.data)) || [];
    return all.filter((p) => onVolume(p, conf.volumeId) && p.status !== 'TERMINATED')
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  };
  const currentId = async () => {
    const rows = await rest('/botmaker_kv?select=data&key=eq.gongbangUrl');
    return podIdOf(rows && rows[0] && rows[0].data && rows[0].data.url);
  };
  const setUrl = async (id) => rest('/rpc/bm_gongbang_url_set', { method: 'POST', body: JSON.stringify({ p_url: podUrl(id) }) });
  const remember = async (patch) => rest('/botmaker_runpod?id=eq.1', { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => null);

  // 두 번 눌러서 팟이 두 개 생기지 않게: 2분짜리 잠금
  const lock = async () => {
    const cut = new Date(Date.now() - 120000).toISOString();
    const got = await rest(`/botmaker_runpod?id=eq.1&or=(lock_at.is.null,lock_at.lt.${encodeURIComponent(cut)})`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ lock_at: new Date().toISOString() }) });
    return !!(got && got.length);
  };
  const unlock = () => rest('/botmaker_runpod?id=eq.1', { method: 'PATCH', body: JSON.stringify({ lock_at: null }) }).catch(() => null);

  const actions = {
    async setKey(key, body) {
      const k = String(body.key || '').trim();
      if (k.length < 20) throw new Error('런팟 API 키가 너무 짧아요. rpa_ 로 시작하는 키를 통째로 넣어 주세요');
      const r = await rp(k, 'GET', '/pods');
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? '런팟이 이 키를 받아 주지 않아요. 키를 다시 확인해 주세요 (권한: 전체 또는 Pod 읽기·쓰기)' : '키 확인 실패 (' + r.status + '): ' + r.msg);
      await rest('/botmaker_runpod', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id: 1, api_key: k }) });
      return { ok: true, message: '런팟 키를 저장했어요' };
    },

    async status(key) {
      const pods = await listPods(key);
      const cur = await currentId();
      const live = pods.find((p) => LIVE.includes(p.status));
      return { ok: true, hasKey: true, current: cur, url: cur ? podUrl(cur) : '', running: live ? brief(live) : null, pods: pods.map(brief) };
    },

    async start(key) {
      if (!(await lock())) return { ok: false, busy: true, message: '다른 기기에서 지금 켜는 중이에요. 1~2분 뒤에 다시 확인해 주세요' };
      const tried = [];
      try {
        const pods = await listPods(key);
        const cur = await currentId();
        const live = pods.find((p) => LIVE.includes(p.status));
        if (live) {
          if (live.id !== cur) await setUrl(live.id);
          return { ok: true, state: 'already', pod: brief(live), url: podUrl(live.id), replaced: live.id !== cur, message: '이미 켜져 있어요' };
        }
        // 지금 팟 먼저, 그다음 최근 팟들
        const order = [...pods.filter((p) => p.id === cur), ...pods.filter((p) => p.id !== cur)].slice(0, Math.max(1, conf.tryOld));
        for (const p of order) {
          if (p.actions && !p.actions.includes('start')) continue;
          const r = await rp(key, 'POST', `/pods/${p.id}/action`, { action: 'start' });
          if (r.ok) {
            if (p.id !== cur) await setUrl(p.id);
            await remember({ last: { at: new Date().toISOString(), how: 'start', pod: p.id } });
            return { ok: true, state: 'started', pod: brief(r.data || p), url: podUrl(p.id), replaced: p.id !== cur, tried, message: p.id === cur ? '공방을 켰어요' : `지금 팟은 자리가 없어서 예전 팟(${p.name})을 켰어요` };
          }
          tried.push({ id: p.id, name: p.name, why: r.msg.slice(0, 160) });
        }
        // 새로 만들기
        const tpl = pods[0] || null;
        const n = Math.max(0, ...pods.map((p) => numOf(p.name, conf.namePrefix))) + 1;
        const name = `${conf.namePrefix}-${n}`;
        for (const gpu of conf.gpus) {
          const body = createBody(tpl, gpu, name, conf);
          const r = await rp(key, 'POST', '/pods', body);
          if (r.ok && r.data && r.data.id) {
            const p = r.data;
            if (p.cost != null && +p.cost > conf.maxCost) { // 상한보다 비싸게 잡혔으면 바로 지워요
              await rp(key, 'DELETE', `/pods/${p.id}`);
              tried.push({ gpu, why: `시간당 $${p.cost} 라서 취소` });
              continue;
            }
            await setUrl(p.id);
            await remember({ last: { at: new Date().toISOString(), how: 'create', pod: p.id, gpu } });
            return { ok: true, state: 'created', pod: brief(p), url: podUrl(p.id), replaced: true, tried, message: `빈 자리가 없어서 새 팟(${name}, ${gpu.replace('NVIDIA ', '').replace('GeForce ', '')}, 시간당 $${p.cost ?? '?'})을 만들었어요. 처음 켜질 땐 15~20분쯤 걸려요` };
          }
          tried.push({ gpu, why: r.msg.slice(0, 160) });
        }
        return { ok: false, state: 'nogpu', tried, message: '지금은 쓸 수 있는 GPU 가 하나도 없어요. 10~30분 뒤에 다시 눌러 주세요' };
      } finally { await unlock(); }
    },

    async stop(key) {
      const pods = await listPods(key);
      const live = pods.filter((p) => LIVE.includes(p.status));
      if (!live.length) return { ok: true, state: 'off', message: '이미 꺼져 있어요' };
      const out = [];
      for (const p of live) { const r = await rp(key, 'POST', `/pods/${p.id}/action`, { action: 'stop' }); out.push({ id: p.id, ok: r.ok, why: r.ok ? '' : r.msg.slice(0, 160) }); }
      const bad = out.filter((x) => !x.ok);
      return { ok: !bad.length, state: bad.length ? 'partial' : 'stopped', result: out, message: bad.length ? '끄지 못한 팟이 있어요: ' + bad.map((x) => x.why).join(' / ') : '공방을 껐어요 (저장공간 요금만 나가요)' };
    },
  };

  return async (req) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST 만 돼요' }, 405);
    let body; try { body = await req.json(); } catch { return json({ error: '요청 모양이 이상해요' }, 400); }
    try {
      if (!(await goodCode(body && body.k))) return json({ error: '클라우드 코드가 틀렸어요' }, 401);
      const act = actions[body.action];
      if (!act) return json({ error: '모르는 동작: ' + body.action }, 400);
      if (body.action === 'setKey') return json(await act(null, body));
      const r = await row();
      if (!r || !r.api_key) return json({ ok: false, hasKey: false, needKey: true, message: '런팟 API 키를 한 번 넣어 주세요' });
      return json(await act(r.api_key, body));
    } catch (e) {
      return json({ ok: false, error: String((e && e.message) || e) }, 500);
    }
  };
}

// @ts-ignore Deno 에서만
if (typeof Deno !== 'undefined') {
  // @ts-ignore
  Deno.serve(makeHandler({ SUPABASE_URL: Deno.env.get('SUPABASE_URL'), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') }));
}
