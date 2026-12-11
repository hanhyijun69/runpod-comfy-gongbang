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
let ready = false;
function freshDb() {
  setDatabase({} as any);
  const db = getDatabase();
  Object.assign(db, {
    aiModel: 'reverse_proxy', subModel: 'reverse_proxy', forceReplaceUrl: MODEL_URL, proxyKey: 'x', proxyRequestModel: 'custom', customProxyRequestModel: 'gongbang',
    useStreaming: false, usePlainFetch: true, maxContext: 32000, maxResponse: 2000, characters: [], modules: [], enabledModules: [], username: '나',
  });
  ready = true;
}
const char = () => DBState.db.characters[DBState.db.characters.length - 1] as any;
const chat = () => { const c = char(); return c.chats[c.chatPage]; };
const cond = (idx: number) => ({ firstmsg: idx < 0, chatRole: idx < 0 ? 'char' : chat().message[idx]?.role ?? null });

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
export function messages() { return chat().message.map((m: any) => ({ role: m.role, data: m.data })); }
export function firstMessageRaw() { const c = char(); const i = chat().fmIndex ?? -1; return i < 0 ? c.firstMessage : c.alternateGreetings[i]; }
export async function render(idx: number) {
  const c = char();
  const raw = idx < 0 ? firstMessageRaw() : chat().message[idx]?.data ?? '';
  return ParseMarkdown(raw, c, 'normal', idx, cond(idx) as any);
}
// 사용자가 말하고 → 리스가 요청 글을 만들고 → model(messages) 로 답을 받아 → 리스가 답을 처리
export async function send(text: string, model: (msgs: any[]) => Promise<string>) {
  const c = chat();
  if (text) c.message.push({ role: 'user', data: text, time: Date.now() });
  (globalThis as any).__gbModel = model;
  proc.doingChat.set(false);
  const ok = await proc.sendChat(-1, {});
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
export const engine = { popLast, lastAlert, background, addModules, load, setGreeting, reset, messages, render, send, preview, vars, localLore, parse, firstMessageRaw, ready: () => ready };
(globalThis as any).risuEngine = engine;
