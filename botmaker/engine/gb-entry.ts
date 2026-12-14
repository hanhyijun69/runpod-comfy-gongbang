// 공방 봇 만들기 ↔ 리스 엔진 (RisuAI 원본 코드를 화면 없이 묶어 브라우저에서 돌림)
import './gb-fetch';
import { Buffer } from 'buffer';
(globalThis as any).Buffer ??= Buffer;
import { DBState, selectedCharID } from 'src/ts/stores.svelte';
import { setDatabase, getDatabase } from 'src/ts/storage/database.svelte';
import { ParseMarkdown, risuChatParser } from 'src/ts/parser/parser.svelte';
import * as proc from 'src/ts/process/index.svelte';
import { importCharacterProcess } from 'src/ts/characterCards';
import { alertStore } from 'src/ts/stores.svelte';
import { get } from 'svelte/store';
import { moduleBackgroundEmbedding } from 'src/ts/stores.svelte';

import { MODEL_URL } from './gb-fetch';
import { importPreset, changeToPreset } from 'src/ts/storage/database.svelte';
const MODEL_FIELDS = () => ({ aiModel: 'reverse_proxy', subModel: 'reverse_proxy', forceReplaceUrl: MODEL_URL, proxyKey: 'x', proxyRequestModel: 'custom', customProxyRequestModel: 'gongbang', useStreaming: false, usePlainFetch: true });
let ready = false;
function freshDb() {
  setDatabase({} as any);
  const db = getDatabase();
  Object.assign(db, {
    ...MODEL_FIELDS(), maxContext: 32000, maxResponse: 2000, characters: [], modules: [], enabledModules: [], username: '나',
  });
  ready = true;
}
const char = () => DBState.db.characters[DBState.db.characters.length - 1] as any;
const chat = () => { const c = char(); return c.chats[c.chatPage]; };
// send() 동안 앞 대화를 잠깐 떼어 두는데, 그 사이에 화면이 다시 그려지면(삽화 완성 등) 글이 비거나 어긋나 보여요 → 떼어 둔 것까지 합쳐서 보여줘요
let detached: any[] = [];
let detachedFm: number | null = null;
const allMsgs = () => detached.length ? detached.concat(chat().message) : chat().message;
const cond = (idx: number) => ({ firstmsg: idx < 0, chatRole: idx < 0 ? 'char' : allMsgs()[idx]?.role ?? null });

export async function load(bytes: Uint8Array, name = 'bot.charx', userName = '나') {
  freshDb();
  getDatabase().username = userName;
  const r = await importCharacterProcess({ name, data: bytes });
  const db = getDatabase();
  if (!db.characters.length) throw new Error('리스 엔진이 봇을 못 읽었어요');
  // charx 안 모듈은 봇에 붙은 모듈로 들어가요 → 켜 두기
  selectedCharID.set(db.characters.length - 1);
  for (const ch of char().chats || []) ch.fmIndex ??= -1;
  return { index: r, name: char().name, modules: (db.modules || []).length };
}
export function setGreeting(i: number) { chat().fmIndex = i; }
export function reset() { const c = chat(); c.message = []; c.scriptstate = {}; c.localLore = []; }
export function popLast() { chat().message.pop(); }
export function messages() { return allMsgs().map((m: any) => ({ role: m.role, data: m.data })); }
export function firstMessageRaw() { const c = char(); const i = detachedFm ?? chat().fmIndex ?? -1; return i < 0 ? c.firstMessage : c.alternateGreetings[i]; }
export async function render(idx: number) {
  const c = char();
  const raw = idx < 0 ? firstMessageRaw() : allMsgs()[idx]?.data ?? '';
  return ParseMarkdown(raw, c, 'normal', idx, cond(idx) as any);
}
// 사용자가 말하고 → 리스가 요청 글을 만들고 → model(messages) 로 답을 받아 → 리스가 답을 처리
// keep: 최근 메시지 몇 개만 원문으로 보내기(▶ 플레이 장기 기억). 앞부분은 보낼 때만 잠깐 떼었다가 다시 붙여요.
export async function send(text: string, model: (msgs: any[]) => Promise<string>, keep = 0, bridge = '') {
  const c = chat();
  if (text) c.message.push({ role: 'user', data: text, time: Date.now() });
  (globalThis as any).__gbModel = model;
  proc.doingChat.set(false);
  let head: any[] = [];
  const ch = char();
  const fm = c.fmIndex ?? -1;
  if (keep > 0 && c.message.length > keep) {
    head = c.message.slice(0, c.message.length - keep);
    detached = head; detachedFm = c.fmIndex ?? -1;
    c.message = c.message.slice(-keep);
    // 첫 메시지 자리에 '앞 이야기는 기록 참고' 안내를 잠깐 넣어요
    ch.alternateGreetings = [...(ch.alternateGreetings || []), bridge || '(앞 이야기는 지난 줄거리·이야기 위키에 정리되어 있다. 아래는 최근 장면이다.)'];
    c.fmIndex = ch.alternateGreetings.length - 1;
  }
  let ok;
  try { ok = await proc.sendChat(-1, {}); }
  finally {
    detached = []; detachedFm = null;
    if (head.length) {
      const cc = chat();
      cc.message = head.concat(cc.message);
      ch.alternateGreetings = ch.alternateGreetings.slice(0, -1);
      cc.fmIndex = fm;
    }
  }
  if (!ok && (globalThis as any).__gbLastError) { const e = (globalThis as any).__gbLastError; (globalThis as any).__gbLastError = null; throw e; }
  return messages();
}
// 모델을 부르지 않고 리스가 실제로 만드는 요청 글
export async function preview() {
  proc.doingChat.set(false);
  try { await proc.sendChat(-1, { preview: true }); } finally { proc.doingChat.set(false); }
  return JSON.parse(JSON.stringify(proc.previewFormated || []));
}
export function vars() { return JSON.parse(JSON.stringify(chat().scriptstate || {})); }
export function localLore() { return JSON.parse(JSON.stringify(chat().localLore || [])); }
export function parse(text: string) { return risuChatParser(text, { chara: char() }); }

// ▶ 플레이: 대화 저장·이어하기, 이야기 기록(채팅 로어북), 긴 대화용 설정
export function snapshot() {
  const c = chat();
  return JSON.parse(JSON.stringify({ message: c.message || [], scriptstate: c.scriptstate || {}, localLore: c.localLore || [], fmIndex: c.fmIndex ?? -1 }));
}
export function restore(s: any) {
  const c = chat();
  c.message = JSON.parse(JSON.stringify(s?.message || []));
  c.scriptstate = JSON.parse(JSON.stringify(s?.scriptstate || {}));
  c.localLore = JSON.parse(JSON.stringify(s?.localLore || []));
  c.fmIndex = s?.fmIndex ?? -1;
}
// 앱이 쓰는 기록 항목(comment가 tag로 시작)만 갈아 끼우고, 봇 트리거가 만든 채팅 로어북은 그대로 둬요
export function setAppLore(tag: string, entries: any[]) {
  const c = chat();
  const keep = (c.localLore || []).filter((l: any) => !String(l.comment || '').startsWith(tag));
  c.localLore = keep.concat(entries.map((e: any, i: number) => ({
    key: e.key || '', secondkey: '', insertorder: e.order ?? 100, comment: tag + (e.name || String(i)), content: e.content || '',
    mode: 'normal', alwaysActive: !!e.always, selective: false, useRegex: false, extentions: { risu_case_sensitive: false },
  })));
}
export function setLimits(o: { maxContext?: number; maxResponse?: number; loreToken?: number; loreDepth?: number }) {
  const db = getDatabase();
  if (o.maxContext) db.maxContext = o.maxContext;
  if (o.maxResponse) db.maxResponse = o.maxResponse;
  if (o.loreToken) db.loreBookToken = o.loreToken;
  if (o.loreDepth) db.loreBookDepth = o.loreDepth;
  const c = char();
  if (c && o.loreToken) c.loreSettings = { ...(c.loreSettings || {}), tokenBudget: Math.max(o.loreToken, c.loreSettings?.tokenBudget || 0) };
}

// 프롬프트: 기본 시뮬 프롬프트(메인 프롬프트) 또는 리스 프리셋(.risup/.risupreset/.json)을 리스 방식 그대로
export function setMainPrompt(main: string, jailbreak = '') {
  const db = getDatabase();
  db.mainPrompt = main;
  db.jailbreak = jailbreak;
  db.jailbreakToggle = !!jailbreak;
  db.promptTemplate = undefined;
}
export async function usePreset(bytes: Uint8Array, name: string) {
  const db = getDatabase();
  const before = (db.botPresets || []).length;
  await importPreset({ name, data: bytes });
  const after = (db.botPresets || []).length;
  if (after <= before) throw new Error('리스 프리셋으로 못 읽었어요 (.risup·.risupreset·.json)');
  const keep = { maxContext: db.maxContext, loreBookToken: db.loreBookToken };
  changeToPreset(after - 1, false);
  Object.assign(db, MODEL_FIELDS());
  // 기억(위키·줄거리)을 쓰니 너무 크게는 안 보내요
  db.maxContext = Math.min(Math.max(db.maxContext || 0, keep.maxContext || 32000), 64000);
  db.loreBookToken = Math.max(db.loreBookToken || 0, keep.loreBookToken || 0);
  return { name: db.botPresets[after - 1]?.name || name, template: Array.isArray(db.promptTemplate) ? db.promptTemplate.length : 0 };
}

// 알림창 대신 콘솔로
// 리스 화면처럼: 봇(과 모듈)의 배경 HTML·CSS
export async function background() {
  const c = char();
  const src = (c.backgroundHTML || '') + '\n' + (get(moduleBackgroundEmbedding) || '');
  if (!src.trim()) return '';
  return ParseMarkdown(risuChatParser(src, { chara: c }), c, 'back');
}
// 따로 만든 리스 모듈(.risum JSON)을 이 시험에 함께 켜기
export function addModules(mods: any[]) {
  const db = getDatabase();
  for (const m of mods) {
    if (!m || !m.id) continue;
    db.modules = (db.modules || []).filter((x: any) => x.id !== m.id).concat([m]);
    if (!db.enabledModules.includes(m.id)) db.enabledModules.push(m.id);
  }
}
export function lastAlert() { return JSON.parse(JSON.stringify(get(alertStore) || null)); }
export const engine = { setMainPrompt, usePreset, snapshot, restore, setAppLore, setLimits, popLast, lastAlert, background, addModules, load, setGreeting, reset, messages, render, send, preview, vars, localLore, parse, firstMessageRaw, ready: () => ready };
(globalThis as any).risuEngine = engine;
