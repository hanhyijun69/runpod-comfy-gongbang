// AI 연결: Vertex AI (서비스 계정 JSON) — 브라우저 안에서 바로 불러요.
// 서비스 계정 JSON은 이 폰 브라우저에만 저장돼요.

let tokenCache = { key: '', token: '', exp: 0 };

function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pemToDer(pem) {
  const b = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(b);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export function parseServiceAccount(text) {
  const sa = JSON.parse(text);
  if (!sa.private_key || !sa.client_email || !sa.project_id) throw new Error('서비스 계정 JSON이 아니에요 (private_key, client_email, project_id 필요)');
  return { client_email: sa.client_email, private_key: sa.private_key, project_id: sa.project_id, token_uri: sa.token_uri || 'https://oauth2.googleapis.com/token' };
}

export async function vertexToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.key === sa.client_email && tokenCache.exp - 60 > now) return tokenCache.token;
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64url(enc.encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: sa.token_uri,
    iat: now,
    exp: now + 3600,
  })));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(header + '.' + claim)));
  const jwt = header + '.' + claim + '.' + b64url(sig);
  const res = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error('구글 로그인 실패: ' + (j.error_description || j.error || res.status));
  tokenCache = { key: sa.client_email, token: j.access_token, exp: now + (j.expires_in || 3600) };
  return j.access_token;
}

function vertexBase(sa, region) {
  const host = region === 'global' ? 'aiplatform.googleapis.com' : `${region}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${sa.project_id}/locations/${region}`;
}

// system: 문자열, user: 문자열 또는 [{role:'user'|'assistant', text}] → 답 문자열
export async function chat(settings, system, user, { maxTokens = 8000 } = {}) {
  const p = settings.provider || 'vertex';
  if (p === 'vertex') return vertexChat(settings, system, user, maxTokens);
  if (p === 'sub') return subChat(settings, system, user);
  throw new Error('AI 연결을 먼저 설정해 주세요');
}

// ---------- 내 구독 (내 PC의 연결 프로그램이 공식 Claude Code·Codex를 실행) ----------
export const SUB_RELAY_DEFAULT = 'http://127.0.0.1:8790';
function relayBase(settings) {
  return (settings.subRelay || SUB_RELAY_DEFAULT).trim().replace(/\/+$/, '');
}
const RELAY_DOWN = '내 PC의 구독 연결 프로그램(구독연결.bat)이 켜져 있지 않거나, 브라우저가 연결을 막았어요. 연결 프로그램을 켠 그 PC에서만 돼요.';
export async function subHealth(settings) {
  let res;
  try { res = await fetch(relayBase(settings) + '/health'); }
  catch { throw new Error(RELAY_DOWN); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.app !== 'gongbang-sub-relay') throw new Error(j.error || '구독 연결 프로그램이 아니에요');
  return j;
}
async function subChat(settings, system, user) {
  const engine = settings.subEngine === 'codex' ? 'codex' : 'claude';
  const messages = Array.isArray(user) ? user : [{ role: 'user', text: user }];
  let res;
  try {
    res = await fetch(relayBase(settings) + '/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine, model: (settings.subModel || '').trim(), system, messages }),
    });
  } catch { throw new Error(RELAY_DOWN); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || '구독 연결 오류 ' + res.status);
  return j.text || '';
}

async function vertexChat(settings, system, user, maxTokens) {
  const turns = Array.isArray(user) ? user : [{ role: 'user', text: user }];
  if (!settings.sa) throw new Error('설정에서 Vertex AI 서비스 계정 JSON을 넣어 주세요');
  const sa = settings.sa;
  const region = (settings.region || 'global').trim();
  const model = (settings.model || '').trim();
  if (!model) throw new Error('설정에서 모델 이름을 적어 주세요');
  const token = await vertexToken(sa);
  const isClaude = model.startsWith('claude');
  let url, body;
  if (isClaude) {
    url = `${vertexBase(sa, region)}/publishers/anthropic/models/${model}:rawPredict`;
    body = {
      anthropic_version: 'vertex-2023-10-16',
      max_tokens: maxTokens,
      system,
      messages: turns.map((t) => ({ role: t.role === 'assistant' ? 'assistant' : 'user', content: t.text })),
    };
  } else {
    url = `${vertexBase(sa, region)}/publishers/google/models/${model}:generateContent`;
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.text }] })),
      generationConfig: { maxOutputTokens: maxTokens, temperature: 0.9 },
      safetySettings: ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT']
        .map((category) => ({ category, threshold: 'BLOCK_NONE' })),
    };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (j.error && (j.error.message || j.error.status)) || (Array.isArray(j) && j[0] && j[0].error && j[0].error.message) || res.status;
    throw new Error('Vertex AI 오류: ' + msg);
  }
  if (isClaude) return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  const cand = (j.candidates || [])[0];
  if (!cand) throw new Error('AI가 답을 안 줬어요' + (j.promptFeedback ? ' (' + (j.promptFeedback.blockReason || '') + ')' : ''));
  return ((cand.content && cand.content.parts) || []).filter((x) => !x.thought).map((x) => x.text || '').join('');
}

// AI 답에서 JSON 꺼내기
export function extractJson(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fence ? fence[1] : text;
  const a = src.indexOf('{');
  const b = src.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('AI 답에서 봇 정보를 못 찾았어요');
  return JSON.parse(src.slice(a, b + 1));
}

export const DRAFT_SYSTEM = `너는 RisuAI 캐릭터 봇 제작을 돕는 작가야. 사용자의 요청으로 봇 초안을 만들어.
반드시 아래 JSON 하나만 답해. 설명 문장, 마크다운 금지.
{
 "name": "봇 이름",
 "description": "캐릭터 설명. 외모, 성격, 말투, 배경, 관계를 자세히. {{char}}, {{user}} 표기 사용.",
 "personality": "성격 요약 한두 줄",
 "scenario": "상황 설정",
 "first_mes": "첫 메시지. 소설체 지문과 대사, 3~6문단.",
 "alternate_greetings": ["다른 시작 상황 첫 메시지"],
 "lore": [{"name": "항목 이름", "keys": ["불러올 낱말"], "content": "내용", "constant": false}]
}
로어북은 인물, 장소, 세계관 설정 등 4~10개. 한국어로 써.`;

export const LORE_SYSTEM = `너는 RisuAI 봇의 로어북 항목을 쓰는 작가야. 봇 설정과 요청을 보고 새 로어북 항목을 만들어.
반드시 JSON 하나만 답해: {"lore": [{"name": "항목 이름", "keys": ["불러올 낱말"], "content": "내용", "constant": false}]}
기존 항목과 겹치지 않게. 한국어로 써.`;

export const REWRITE_SYSTEM = `너는 RisuAI 봇 글을 다듬는 작가야. 사용자의 요청대로 주어진 글을 고쳐서, 고친 글만 답해. 설명이나 따옴표 없이 본문만.`;

export const EDIT_SYSTEM = `너는 RisuAI 봇 제작 도구 안의 조수야. 사용자가 말로 시키면 봇을 어떻게 고칠지 바꿀 내용 목록을 만들어.
반드시 JSON 하나만 답해. 설명 문장·마크다운 금지.
{
 "summary": "무엇을 바꾸는지 한 줄",
 "changes": [
  {"op": "set", "field": "name|description|personality|scenario|first_mes|mes_example|system_prompt|post_history_instructions|creator_notes", "value": "새 글 전체"},
  {"op": "greeting_add", "value": "다른 첫 메시지"},
  {"op": "lore_add", "name": "항목 이름", "kind": "person|setting|place|system", "group": "묶음 이름(없으면 빈칸)", "keys": ["불러올 낱말"], "content": "내용", "constant": false},
  {"op": "lore_edit", "target": "고칠 기존 항목 이름", "name": "새 이름(안 바꾸면 생략)", "keys": ["..."], "content": "새 내용 전체(안 바꾸면 생략)", "constant": false, "group": "옮길 묶음(안 옮기면 생략)"},
  {"op": "lore_delete", "target": "지울 항목 이름"},
  {"op": "group_add", "name": "묶음 이름", "kind": "group|aff|region|setting"}
 ]
}
- 꼭 필요한 것만 바꿔. 기존 글을 고칠 땐 고친 전체 글을 value/content에 넣어.
- 인물 로어북은 kind person, 장소는 place. 묶음(그룹)은 세계관·소속·지역처럼 항목을 모으는 상자야.
- {{char}}, {{user}} 표기를 그대로 써. 한국어로 써.`;

export const DRAFT_V2_HINT = `로어북 항목마다 "kind"(person|setting|place|system)와 "group"(묶음 이름)도 넣어.`;

export const GREETINGS_SYSTEM = `너는 RisuAI 롤플레이 봇의 첫 메시지(시작 장면)를 쓰는 작가야. 봇 설정을 보고 서로 다른 상황에서 시작하는 첫 메시지를 여러 개 만들어.
- 장소·시간·관계·분위기가 겹치지 않게 다양하게.
- {{char}}의 행동·대사와 주변 묘사만 쓰고, {{user}}의 대사나 행동은 쓰지 마. 이름 대신 {{char}}, {{user}}를 써도 돼.
- 기존 첫 메시지와 같은 문체·길이를 따라.
JSON으로만 답해: {"greetings":[{"title":"짧은 상황 이름","text":"첫 메시지 본문"}]}`;

export const VOICE_SYSTEM = `너는 롤플레이 봇의 말투 검수자야. 봇 설정(성격·말투·대화 예시)과 시험 대화에서 캐릭터가 한 말을 비교해서, 설정과 어긋난 말투·성격·호칭·설정 오류를 짚어.
- 사소한 문체 취향은 빼고, 설정과 분명히 다른 것만.
- 문제가 없으면 issues를 빈 배열로.
- fix 에는 그 부분을 설정에 맞게 고친 문장을 써.
- tip 에는 봇 설정(성격·대화 예시 등)을 어떻게 고치면 이런 일이 줄어드는지 한두 문장.
JSON으로만 답해: {"ok":true|false,"summary":"한 줄 총평","issues":[{"quote":"문제 된 말 그대로","problem":"무엇이 설정과 다른지","fix":"고친 문장"}],"tip":"..."}`;

export const GAPS_SYSTEM = `너는 RisuAI 봇의 로어북 검수자야. 봇 설정과 로어북 목록을 보고, 이야기에 자주 나올 텐데 로어북에 빠진 설정(인물·장소·세력·규칙·용어 등)을 찾아서 새 항목으로 채워.
- 이미 있는 항목과 겹치지 않게.
- 키워드는 채팅에 실제로 나올 말로 2~4개.
- 꼭 필요한 것만 최대 6개.
JSON으로만 답해: {"summary":"무엇이 빠졌는지 한두 문장","changes":[{"op":"lore_add","name":"...","keys":["..."],"content":"...","kind":"person|setting|place|system","group":"묶음 이름(있으면)"}]}`;
