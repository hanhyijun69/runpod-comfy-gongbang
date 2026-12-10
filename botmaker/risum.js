// 리스 모듈 파일(module.risum) 읽고 쓰기.
// 모양: [111][0][본문 길이 u32le][rpack(JSON)] 다음에 에셋 덩어리들 [1][길이][데이터]… 끝 [0]
// 리스·더스크는 charx 안에 module.risum이 있으면 거기 로어북을 쓰고 card.json 로어북은 무시해요.
// 그래서 여기서 고친 로어북을 module.risum 안에도 다시 써 넣어요.
let maps = null;
async function rpack() {
  if (!maps) {
    const buf = new Uint8Array(await (await fetch(new URL('./vendor/rpack_map.bin', import.meta.url))).arrayBuffer());
    maps = { enc: buf.slice(0, 256), dec: buf.slice(256, 512) };
  }
  return maps;
}
const map = (bytes, t) => { const out = new Uint8Array(bytes.length); for (let i = 0; i < bytes.length; i++) out[i] = t[bytes[i]]; return out; };

export async function readRisum(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 6 || u8[0] !== 111 || u8[1] !== 0) throw new Error('리스 모듈 파일이 아니에요');
  const len = new DataView(u8.buffer, u8.byteOffset).getUint32(2, true);
  const { dec } = await rpack();
  const main = JSON.parse(new TextDecoder().decode(map(u8.subarray(6, 6 + len), dec)));
  if (main.type !== 'risuModule') throw new Error('리스 모듈 파일이 아니에요');
  return { module: main.module, tail: u8.slice(6 + len) }; // tail = 에셋 덩어리 + 끝 표시, 그대로 돌려줘요
}

export async function writeRisum(module, tail) {
  const { enc } = await rpack();
  const main = map(new TextEncoder().encode(JSON.stringify({ module, type: 'risuModule' }, null, 2)), enc);
  const head = new Uint8Array(6);
  head[0] = 111;
  new DataView(head.buffer).setUint32(2, main.length, true);
  const end = tail && tail.length ? tail : new Uint8Array([0]);
  const out = new Uint8Array(6 + main.length + end.length);
  out.set(head, 0); out.set(main, 6); out.set(end, 6 + main.length);
  return out;
}

// 리스 내부 로어북 ↔ 우리 로어북
export function loreFromRisu(l) {
  return {
    id: crypto.randomUUID(),
    name: l.comment || '',
    keys: String(l.key || '').split(',').map((s) => s.trim()).filter(Boolean),
    content: l.content || '',
    enabled: l.enabled !== false,
    constant: !!l.alwaysActive,
    order: Number(l.insertorder) || 0,
    folder: l.mode === 'folder',
    ext: { ...(l.extentions || {}) },
    risu: l,
  };
}
export function loreToRisu(l) {
  const out = {
    ...(l.risu || { secondkey: '', mode: 'normal', selective: false, useRegex: false, extentions: {} }),
    key: l.keys.join(', '),
    comment: l.name,
    content: l.content,
    alwaysActive: !!l.constant,
    insertorder: Number(l.order) || 0,
  };
  if (l.ext && (Object.keys(l.ext).length || (l.risu && l.risu.extentions))) out.extentions = l.ext;
  // 원래 enabled 칸이 없던 항목은 그대로 두어 바뀐 게 없으면 똑같이 나가게 해요
  if (l.enabled === false || (l.risu && 'enabled' in l.risu)) out.enabled = l.enabled !== false;
  else delete out.enabled;
  return out;
}
