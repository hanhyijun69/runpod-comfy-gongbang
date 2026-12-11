// 리스 안 자동 반영: 모듈에 넣는 규칙 로어북 + Lua 트리거
// AI가 변화가 생긴 답변 끝에 숨은 꼬리표(<gb-item>…</gb-item> / <gb-tier>…</gb-tier>)를 붙이면,
// 트리거가 그 꼬리표를 읽어 채팅 안 상태를 고치고, 채팅 로어북에 "최신" 항목을 써 넣고, 꼬리표는 지워요.
// AI를 따로 부르지 않아요 (lowLevelAccess 필요 없음).

const TAGS = { items: 'gb-item', tier: 'gb-tier', status: 'gb-status' };

function luaLong(s) {
  let eq = '==';
  while (s.includes(']' + eq + ']')) eq += '=';
  return `[${eq}[${s}]${eq}]`;
}

// 규칙 로어북 (항상 켜짐)
export function autoRuleEntry(kind, seed) {
  const tag = TAGS[kind];
  let content;
  if (kind === 'items') {
    const types = '아이템|장비|스킬';
    const grades = (seed.grades || []).join('|');
    content = [
      '[도감 자동 기록]',
      '이야기에서 아이템·장비·스킬에 변화가 생긴 답변에만, 답변 맨 끝에 아래 꼬리표를 한 번 붙여. 변화가 없으면 붙이지 마. 꼬리표는 화면에 보이지 않으니 본문에서 말하지 마. 필요한 칸만 써.',
      `<${tag}>{"give":[{"item":"이름","to":"새 주인"}],"lose":[{"item":"이름"}],"new":[{"name":"이름","type":"${types}","grade":"${grades}","owner":"주인 또는 익힌 사람","origin":"만든 이 또는 창시자","effect":"효과 한 줄"}],"learn":[{"skill":"스킬 이름","who":"새로 익힌 사람"}]}</${tag}>`,
      '- give: 물건이 다른 사람 손에 넘어감 (빼앗김·선물·상속 포함)',
      '- lose: 물건이 부서지거나 잃어버려 주인이 없어짐',
      '- new: 처음 나온 아이템·장비·스킬',
      '- learn: 누군가 스킬을 새로 익히거나 이어받음',
    ].join('\n');
  } else if (kind === 'status') {
    const f = seed.fields || [];
    content = [
      '[인물 상태 자동 기록]',
      `이야기에서 인물의 ${f.join('·')}이(가) 바뀐 답변에만, 답변 맨 끝에 아래 꼬리표를 한 번 붙여. 바뀐 인물·바뀐 칸만 써. 바뀐 게 없으면 붙이지 마. 꼬리표는 화면에 보이지 않으니 본문에서 말하지 마.`,
      `<${tag}>{"인물 이름":{${f.map((x) => `"${x}":"짧게"`).join(',')}}}</${tag}>`,
      '각 칸은 열 글자 안팎으로 짧게. 다 나았거나 없어졌으면 빈 칸("")으로.',
    ].join('\n');
  } else {
    content = [
      '[티어 자동 기록]',
      `이야기에서 누군가의 ${seed.title || '강함'} 순위가 확실히 바뀐 답변에만, 답변 맨 끝에 아래 꼬리표를 한 번 붙여. 바뀌지 않았으면 붙이지 마. 꼬리표는 화면에 보이지 않으니 본문에서 말하지 마.`,
      `<${tag}>{"set":[{"who":"이름","tier":"${(seed.rows || []).join('|')}","note":"짧은 이유"}]}</${tag}>`,
      '처음 나온 인물도 넣을 수 있어. 위 줄일수록 강해.',
    ].join('\n');
  }
  return {
    key: '', secondkey: '', comment: { items: '[도감] 자동 기록 규칙', tier: '[티어] 자동 기록 규칙', status: '[상태] 자동 기록 규칙' }[kind],
    content, mode: 'normal', insertorder: 900, alwaysActive: true, selective: false, useRegex: false,
    extentions: { gongbang_rule: kind },
  };
}

// 모듈 trigger 배열에 넣을 항목
export function autoTrigger(kind, seed) {
  return {
    comment: { items: '공방 도감 자동 반영', tier: '공방 티어 자동 반영', status: '공방 인물 상태판' }[kind],
    type: 'output',
    conditions: [],
    effect: [{ type: 'triggerlua', code: luaCode(kind, seed) }],
    lowLevelAccess: false,
  };
}

export function luaCode(kind, seed) {
  const tag = TAGS[kind];
  const pat = tag.replace(/-/g, '%-');
  const common = `
local SEED = ${luaLong(JSON.stringify(seed))}
local SKEY = 'gongbang_${kind}'

local function str(v) if v == nil or v == json.null then return '' end return tostring(v) end
local function trim(s) return (str(s):gsub('^%s+', ''):gsub('%s+$', '')) end

local function loadState(id)
  local ok, s = pcall(getState, id, SKEY)
  if ok and type(s) == 'table' and s.v then return s end
  local s2 = json.decode(SEED)
  s2.v = 1
  return s2
end

local function stripTags(text)
  text = text:gsub('%s*<${pat}>.-</${pat}>', '')
  return text
end

listenEdit('editDisplay', function(id, value, meta)
  if type(value) ~= 'string' then return value end
  local v = stripTags(value)
  v = v:gsub('%s*<${pat}>.*$', '')
  if extraDisplay then
    local ok, r = pcall(extraDisplay, id, v, meta)
    if ok and type(r) == 'string' then v = r end
  end
  return v
end)

function onOutput(id)
  local msg = getChat(id, -1)
  if not msg or msg.role ~= 'char' then return end
  local text = str(msg.data)
  local found = {}
  for body in text:gmatch('<${pat}>(.-)</${pat}>') do found[#found + 1] = body end
  if #found == 0 then return end
  setChat(id, -1, stripTags(text))
  local s = loadState(id)
  local changed = false
  for _, body in ipairs(found) do
    body = body:gsub('^%s*\`\`\`%a*', ''):gsub('\`\`\`%s*$', '')
    local ok, op = pcall(json.decode, body)
    if ok and type(op) == 'table' then
      local ok2, c = pcall(apply, s, op)
      if ok2 and c then changed = true end
      if not ok2 then log('공방 자동 반영 오류: ' .. tostring(c)) end
    end
  end
  if changed then
    setState(id, SKEY, s)
    writeLore(id, s)
  end
end
`;
  if (kind === 'items') return common + `
local function names(s)
  local out = {}
  for n in (str(s) .. ','):gmatch('([^,，、]*)[,，、]') do
    n = trim(n)
    if n ~= '' then out[#out + 1] = n end
  end
  return out
end
local function has(list, n) for _, x in ipairs(list) do if x == n then return true end end return false end
local function find(s, name)
  name = trim(name)
  for _, it in ipairs(s.list) do
    if it.name == name then return it end
    if type(it.alias) == 'table' and has(it.alias, name) then return it end
  end
end
local function isSkill(it) return str(it.type) == '스킬' end
local function gradeIdx(s, g) for i, x in ipairs(s.grades) do if x == g then return i end end return 0 end

function apply(s, op)
  local c = false
  s.touched = s.touched or {}
  local function touch(it) if not has(s.touched, it.name) then s.touched[#s.touched + 1] = it.name end c = true end
  for _, g in ipairs(type(op.give) == 'table' and op.give or {}) do
    local it = find(s, g.item)
    local to = trim(g.to)
    if it and to ~= '' and str(it.owner) ~= to then
      local prev = str(it.owner)
      it.history = type(it.history) == 'table' and it.history or {}
      if prev ~= '' and it.history[#it.history] ~= prev then it.history[#it.history + 1] = prev end
      it.owner = to
      touch(it)
    end
  end
  for _, g in ipairs(type(op.lose) == 'table' and op.lose or {}) do
    local it = find(s, g.item)
    if it and str(it.owner) ~= '' then
      it.history = type(it.history) == 'table' and it.history or {}
      if it.history[#it.history] ~= str(it.owner) then it.history[#it.history + 1] = str(it.owner) end
      it.owner = ''
      touch(it)
    end
  end
  for _, n in ipairs(type(op.new) == 'table' and op.new or {}) do
    local name = trim(n.name)
    if name ~= '' then
      local it = find(s, name)
      if not it then
        it = { name = name, history = {} }
        s.list[#s.list + 1] = it
      end
      local ty = trim(n.type)
      if ty == '아이템' or ty == '장비' or ty == '스킬' then it.type = ty end
      if gradeIdx(s, trim(n.grade)) > 0 then it.grade = trim(n.grade) end
      it.grade = it.grade or s.grades[1]
      if trim(n.owner) ~= '' then it.owner = trim(n.owner) end
      if trim(n.origin) ~= '' then it.origin = trim(n.origin) end
      if trim(n.effect) ~= '' then it.effect = trim(n.effect) end
      touch(it)
    end
  end
  for _, l in ipairs(type(op.learn) == 'table' and op.learn or {}) do
    local it = find(s, l.skill)
    local who = trim(l.who)
    if not it and trim(l.skill) ~= '' then
      it = { name = trim(l.skill), type = '스킬', grade = s.grades[1], history = {} }
      s.list[#s.list + 1] = it
    end
    if it and who ~= '' then
      local cur = names(it.owner)
      if not has(cur, who) then
        cur[#cur + 1] = who
        it.owner = table.concat(cur, ', ')
        touch(it)
      end
    end
  end
  return c
end

local function itemText(it)
  local sk = isSkill(it)
  local lines = { it.name .. ' (' .. (str(it.type) ~= '' and it.type or '아이템') .. ' · ' .. str(it.grade) .. ')' }
  if str(it.origin) ~= '' then lines[#lines + 1] = (sk and '창시자: ' or '만든 이: ') .. it.origin end
  if type(it.history) == 'table' and #it.history > 0 then lines[#lines + 1] = (sk and '계승: ' or '거쳐 간 주인: ') .. table.concat(it.history, ' → ') end
  lines[#lines + 1] = (sk and '지금 익힌 사람: ' or '지금 주인: ') .. (str(it.owner) ~= '' and it.owner or '없음')
  if str(it.effect) ~= '' then lines[#lines + 1] = '효과: ' .. it.effect end
  if str(it.desc) ~= '' then lines[#lines + 1] = it.desc end
  return table.concat(lines, '\\n')
end

function writeLore(id, s)
  local sorted = {}
  for _, it in ipairs(s.list) do sorted[#sorted + 1] = it end
  table.sort(sorted, function(a, b)
    local ga, gb = gradeIdx(s, a.grade), gradeIdx(s, b.grade)
    if ga ~= gb then return ga > gb end
    return str(a.name) < str(b.name)
  end)
  local lines = { '도감 최신 (이야기 진행으로 바뀐 내용, 다른 도감 기록보다 이걸 따라):' }
  for _, it in ipairs(sorted) do
    lines[#lines + 1] = '- ' .. it.name .. ' [' .. (str(it.type) ~= '' and it.type or '아이템') .. '·' .. str(it.grade) .. '] ' .. (isSkill(it) and '익힌 사람' or '주인') .. ': ' .. (str(it.owner) ~= '' and it.owner or '없음')
  end
  upsertLocalLoreBook(id, '[도감·최신] 목록', table.concat(lines, '\\n'), { alwaysActive = true, insertOrder = 950, key = '' })
  for _, name in ipairs(s.touched or {}) do
    local it = find(s, name)
    if it then
      upsertLocalLoreBook(id, '[도감·최신] ' .. it.name, '(최신) ' .. itemText(it), { alwaysActive = false, insertOrder = 950, key = it.name })
    end
  end
end
`;
  if (kind === 'status') return common + `
local function has(list, n) for _, x in ipairs(list) do if x == n then return true end end return false end

function apply(s, op)
  local c = false
  s.people = type(s.people) == 'table' and s.people or {}
  s.order = type(s.order) == 'table' and s.order or {}
  for who, vals in pairs(op) do
    who = trim(who)
    if who ~= '' and type(vals) == 'table' then
      local cur = s.people[who]
      if type(cur) ~= 'table' then cur = {} end
      for k, v in pairs(vals) do
        k = trim(k)
        if has(s.fields, k) then
          v = trim(v)
          if str(cur[k]) ~= v then cur[k] = v c = true end
        end
      end
      s.people[who] = cur
      if not has(s.order, who) then s.order[#s.order + 1] = who end
    end
  end
  return c
end

local function rows(s)
  local out = {}
  for _, who in ipairs(s.order or {}) do
    local p = (s.people or {})[who]
    if type(p) == 'table' then
      local parts = {}
      for _, f in ipairs(s.fields) do
        if str(p[f]) ~= '' then parts[#parts + 1] = { f, str(p[f]) } end
      end
      if #parts > 0 then out[#out + 1] = { who, parts } end
    end
  end
  return out
end

function writeLore(id, s)
  local lines = { '인물 상태 최신 (이야기 진행으로 바뀐 내용, 이걸 따라):' }
  for _, r in ipairs(rows(s)) do
    local p = {}
    for _, x in ipairs(r[2]) do p[#p + 1] = x[1] .. ' ' .. x[2] end
    lines[#lines + 1] = '- ' .. r[1] .. ': ' .. table.concat(p, ' / ')
  end
  upsertLocalLoreBook(id, '[상태·최신] 인물 상태', table.concat(lines, '\\n'), { alwaysActive = true, insertOrder = 950, key = '' })
end

local function esc(x) return (str(x):gsub('&', '&amp;'):gsub('<', '&lt;'):gsub('>', '&gt;')) end
function extraDisplay(id, v, meta)
  if type(meta) ~= 'table' or meta.index == nil then return v end
  if tonumber(meta.index) ~= getChatLength(id) - 1 then return v end
  local s = loadState(id)
  if s.show == false then return v end
  local rs = rows(s)
  if #rs == 0 then return v end
  local html = { '<div style="margin-top:12px;border:1px solid rgba(142,125,255,.45);border-radius:12px;padding:8px 12px;font-size:.88em;line-height:1.6;background:rgba(142,125,255,.08)"><div style="font-weight:700;margin-bottom:2px">📋 인물 상태</div>' }
  for _, r in ipairs(rs) do
    local p = {}
    for _, x in ipairs(r[2]) do p[#p + 1] = '<span style="opacity:.7">' .. esc(x[1]) .. '</span> ' .. esc(x[2]) end
    html[#html + 1] = '<div><b>' .. esc(r[1]) .. '</b> · ' .. table.concat(p, ' · ') .. '</div>'
  end
  html[#html + 1] = '</div>'
  return v .. '\\n\\n' .. table.concat(html, '')
end
`;
  return common + `
local function rowIdx(s, r) for i, x in ipairs(s.rows) do if x == r then return i end end return 0 end

function apply(s, op)
  local c = false
  s.items = type(s.items) == 'table' and s.items or {}
  for _, x in ipairs(type(op.set) == 'table' and op.set or {}) do
    local who, tier = trim(x.who), trim(x.tier)
    if who ~= '' and rowIdx(s, tier) > 0 then
      local cur = s.items[who]
      if type(cur) ~= 'table' then cur = {} end
      if cur.tier ~= tier or (trim(x.note) ~= '' and cur.note ~= trim(x.note)) then
        cur.tier = tier
        if trim(x.note) ~= '' then cur.note = trim(x.note) end
        s.items[who] = cur
        c = true
      end
    end
  end
  return c
end

function writeLore(id, s)
  local lines = { s.title .. ' 순위 최신 (이야기 진행으로 바뀐 내용, 위가 더 높음, 같은 줄은 동급. 다른 티어 기록보다 이걸 따라):' }
  local who = {}
  for n, _ in pairs(s.items) do who[#who + 1] = n end
  table.sort(who)
  for _, r in ipairs(s.rows) do
    local row = {}
    for _, n in ipairs(who) do
      local it = s.items[n]
      if it.tier == r then row[#row + 1] = n .. (str(it.note) ~= '' and ('(' .. it.note .. ')') or '') end
    end
    if #row > 0 then lines[#lines + 1] = r .. ': ' .. table.concat(row, ', ') end
  end
  upsertLocalLoreBook(id, '[티어·최신] ' .. s.title .. ' 순위', table.concat(lines, '\\n'), { alwaysActive = true, insertOrder = 950, key = '' })
end
`;
}
