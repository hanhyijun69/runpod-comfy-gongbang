-- 봇 만들기 ☁️ 클라우드 저장 (수파베이스). 표는 RLS로 막고, 앱은 코드가 맞을 때만 아래 함수로 읽고 써요.
-- Claude는 관리자(SQL)로 botmaker_bots.data 를 바로 고쳐요. 고친 뒤 updated 를 지금 시각(ms)으로, edited_by 를 'claude' 로.
create table if not exists public.botmaker_secret (id int primary key default 1, code text not null);
create table if not exists public.botmaker_bots (
  id text primary key,
  name text not null default '',
  updated bigint not null default 0,
  edited_by text not null default 'app',
  deleted boolean not null default false,
  data jsonb not null default '{}'::jsonb
);
create table if not exists public.botmaker_blobs (
  bot_id text not null,
  key text not null,
  type text not null default '',
  size bigint not null default 0,
  b64 text not null,
  put_at timestamptz not null default now(),
  primary key (bot_id, key)
);
alter table public.botmaker_blobs add column if not exists put_at timestamptz not null default now();
alter table public.botmaker_secret enable row level security;
alter table public.botmaker_bots enable row level security;
alter table public.botmaker_blobs enable row level security;
revoke all on public.botmaker_secret, public.botmaker_bots, public.botmaker_blobs from anon, authenticated;

create or replace function public.bm_ok(p_code text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from botmaker_secret where code = p_code and length(p_code) >= 16);
$$;

create or replace function public.bm_list(p_code text)
returns table (id text, name text, updated bigint, edited_by text, deleted boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return query select b.id, b.name, b.updated, b.edited_by, b.deleted from botmaker_bots b;
end $$;

create or replace function public.bm_get(p_code text, p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return (select jsonb_build_object('data', b.data, 'updated', b.updated, 'edited_by', b.edited_by,
    'blobs', coalesce((select jsonb_agg(jsonb_build_object('key', x.key, 'size', x.size)) from botmaker_blobs x where x.bot_id = p_id), '[]'::jsonb))
    from botmaker_bots b where b.id = p_id);
end $$;

create or replace function public.bm_put(p_code text, p_id text, p_name text, p_updated bigint, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_bots (id, name, updated, edited_by, deleted, data) values (p_id, p_name, p_updated, 'app', false, p_data)
  on conflict (id) do update set name = excluded.name, updated = excluded.updated, edited_by = 'app', deleted = false, data = excluded.data
  where botmaker_bots.updated <= excluded.updated;
end $$;

create or replace function public.bm_delete(p_code text, p_id text, p_updated bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  update botmaker_bots set deleted = true, updated = p_updated, data = '{}'::jsonb where id = p_id;
  delete from botmaker_blobs where bot_id = p_id;
end $$;

create or replace function public.bm_blob_get(p_code text, p_id text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return (select jsonb_build_object('type', x.type, 'b64', x.b64) from botmaker_blobs x where x.bot_id = p_id and x.key = p_key);
end $$;

create or replace function public.bm_blob_put(p_code text, p_id text, p_key text, p_type text, p_size bigint, p_b64 text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_blobs (bot_id, key, type, size, b64, put_at) values (p_id, p_key, p_type, p_size, p_b64, now())
  on conflict (bot_id, key) do update set type = excluded.type, size = excluded.size, b64 = excluded.b64, put_at = now();
end $$;

-- 안 쓰는 그림 정리(앱이 지금 가진 키만 남겨요). 올라온 지 30분이 안 된 그림은 안 지워요:
-- Claude·다른 기기가 그림을 먼저 올리고 봇 글을 나중에 고치는 사이에 지워지지 않게.
create or replace function public.bm_blob_keep(p_code text, p_id text, p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  delete from botmaker_blobs where bot_id = p_id and not (key = any(p_keys)) and put_at < now() - interval '30 minutes';
end $$;

revoke all on function public.bm_ok(text) from public, anon, authenticated;
grant execute on function public.bm_list(text), public.bm_get(text, text), public.bm_put(text, text, text, bigint, jsonb),
  public.bm_delete(text, text, bigint), public.bm_blob_get(text, text, text), public.bm_blob_put(text, text, text, text, bigint, text),
  public.bm_blob_keep(text, text, text[]) to anon;

-- ▶ 플레이 이야기(대화 + 기억)와 함께 쓰는 설정(프롬프트 등). 어느 기기에서든 같은 이야기를 이어 해요.
create table if not exists public.botmaker_plays (
  id text primary key,
  bot_id text not null,
  title text not null default '',
  turns int not null default 0,
  updated bigint not null default 0,
  deleted boolean not null default false,
  data jsonb not null default '{}'::jsonb
);
create index if not exists botmaker_plays_bot on public.botmaker_plays (bot_id);
create table if not exists public.botmaker_kv (
  key text primary key,
  updated bigint not null default 0,
  data jsonb not null default 'null'::jsonb
);
alter table public.botmaker_plays enable row level security;
alter table public.botmaker_kv enable row level security;
revoke all on public.botmaker_plays, public.botmaker_kv from anon, authenticated;

create or replace function public.bm_play_list(p_code text, p_bot text)
returns table (id text, title text, turns int, updated bigint, deleted boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return query select p.id, p.title, p.turns, p.updated, p.deleted from botmaker_plays p where p.bot_id = p_bot;
end $$;

create or replace function public.bm_play_get(p_code text, p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return (select jsonb_build_object('data', p.data, 'updated', p.updated) from botmaker_plays p where p.id = p_id and not p.deleted);
end $$;

create or replace function public.bm_play_put(p_code text, p_id text, p_bot text, p_title text, p_turns int, p_updated bigint, p_data jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_plays (id, bot_id, title, turns, updated, deleted, data) values (p_id, p_bot, p_title, p_turns, p_updated, false, p_data)
  on conflict (id) do update set bot_id = excluded.bot_id, title = excluded.title, turns = excluded.turns, updated = excluded.updated, data = excluded.data
  where botmaker_plays.updated <= excluded.updated and not botmaker_plays.deleted;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.bm_play_delete(p_code text, p_id text, p_updated bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  update botmaker_plays set deleted = true, updated = p_updated, data = '{}'::jsonb where id = p_id;
end $$;

create or replace function public.bm_kv_get(p_code text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return (select jsonb_build_object('data', k.data, 'updated', k.updated) from botmaker_kv k where k.key = p_key);
end $$;

create or replace function public.bm_kv_put(p_code text, p_key text, p_updated bigint, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  insert into botmaker_kv (key, updated, data) values (p_key, p_updated, p_data)
  on conflict (key) do update set updated = excluded.updated, data = excluded.data where botmaker_kv.updated <= excluded.updated;
end $$;

revoke all on function public.bm_play_list(text, text), public.bm_play_get(text, text), public.bm_play_put(text, text, text, text, int, bigint, jsonb),
  public.bm_play_delete(text, text, bigint), public.bm_kv_get(text, text), public.bm_kv_put(text, text, bigint, jsonb) from public;
grant execute on function public.bm_play_list(text, text), public.bm_play_get(text, text), public.bm_play_put(text, text, text, text, int, bigint, jsonb),
  public.bm_play_delete(text, text, bigint), public.bm_kv_get(text, text), public.bm_kv_put(text, text, bigint, jsonb) to anon;

-- 지금 켜져 있는 공방(런팟) 주소를 적어 두는 곳. 앱이 열릴 때·돌아올 때·그림 그리기 전에 읽어서 알아서 따라가요.
-- 팟을 새로 만들면(Claude 가 SQL 로): select bm_gongbang_url_set('https://<pod id>-8080.proxy.runpod.net');
create or replace function public.bm_gongbang_url_set(p_url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; u text := regexp_replace(trim(p_url), '/+$', '');
begin
  if u !~ '^https?://' then raise exception 'bad url'; end if;
  insert into botmaker_kv (key, updated, data) values ('gongbangUrl', t, jsonb_build_object('url', u))
  on conflict (key) do update set updated = excluded.updated, data = excluded.data;
  -- 주소와 비밀번호를 같이 맡겨 둔 기기가 있으면 그쪽 주소도 바꿔요 (비밀번호는 그대로)
  update botmaker_kv set updated = t, data = jsonb_set(data, '{url}', to_jsonb(u)) where key = 'pod';
  return jsonb_build_object('url', u, 'updated', t);
end $$;
revoke all on function public.bm_gongbang_url_set(text) from public, anon, authenticated;

-- 🎨 공방(런팟) 켜기·자동 교체: 런팟 API 키는 Edge Function `gongbang-pod` 만 읽어요 (앱·anon 은 못 읽음)
create table if not exists public.botmaker_runpod (id int primary key default 1, api_key text, lock_at timestamptz, last jsonb);
alter table public.botmaker_runpod enable row level security;
revoke all on public.botmaker_runpod from anon, authenticated;
insert into public.botmaker_runpod (id) values (1) on conflict do nothing;

-- ▶ 플레이 이야기 증분 저장: 매 턴 이야기 전체 대신 바뀐 곳만 보내요.
-- 서버가 가진 이야기가 이 기기가 마지막으로 올린 그대로일 때만(updated = p_base) 고쳐요. 아니면 false → 앱이 전체를 올려요.
-- p_ops: [{p:[경로], v:값}] 넣기 · [{p, d:1}] 지우기 · [{p, n:새 길이, add:[뒤에 붙일 것]}] 배열 자르고 붙이기
create or replace function public.bm_play_patch(p_code text, p_id text, p_bot text, p_title text, p_turns int, p_base bigint, p_updated bigint, p_ops jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  r record; d jsonb; op jsonb; pth text[]; par jsonb; arr jsonb; k int; last text;
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  if jsonb_typeof(p_ops) <> 'array' then return false; end if;
  select * into r from botmaker_plays where id = p_id for update;
  if not found or r.deleted or r.updated <> p_base or p_updated < r.updated then return false; end if;
  d := r.data;
  for op in select e from jsonb_array_elements(p_ops) e loop
    if jsonb_typeof(op->'p') <> 'array' or jsonb_array_length(op->'p') = 0 then return false; end if;
    select array_agg(x order by i) into pth from jsonb_array_elements_text(op->'p') with ordinality t(x, i);
    if op ? 'n' then
      arr := d #> pth;
      if arr is null or jsonb_typeof(arr) <> 'array' or jsonb_typeof(op->'add') <> 'array' then return false; end if;
      k := (op->>'n')::int - jsonb_array_length(op->'add');
      if k < 0 or k > jsonb_array_length(arr) then return false; end if;
      select coalesce(jsonb_agg(e order by i), '[]'::jsonb) into arr from jsonb_array_elements(arr) with ordinality t(e, i) where i <= k;
      d := jsonb_set(d, pth, arr || (op->'add'), false);
    else
      par := case when cardinality(pth) = 1 then d else d #> pth[1:cardinality(pth) - 1] end;
      last := pth[cardinality(pth)];
      if par is null then return false; end if;
      if jsonb_typeof(par) = 'array' then
        if last !~ '^[0-9]+$' or last::int >= jsonb_array_length(par) or op ? 'd' then return false; end if;
      elsif jsonb_typeof(par) <> 'object' then return false;
      end if;
      if op ? 'd' then d := d #- pth;
      elsif op ? 'v' then d := jsonb_set(d, pth, op->'v', true);
      else return false;
      end if;
    end if;
  end loop;
  update botmaker_plays set bot_id = p_bot, title = p_title, turns = p_turns, updated = p_updated, data = d where id = p_id;
  return true;
end $$;
revoke all on function public.bm_play_patch(text, text, text, text, int, bigint, bigint, jsonb) from public;
grant execute on function public.bm_play_patch(text, text, text, text, int, bigint, bigint, jsonb) to anon;

-- 💾 백업 파일: 한 묶음(봇 id 또는 'play:<이야기 id>')의 파일 목록 (내용 없이 키·종류·크기)
create or replace function public.bm_blob_list(p_code text, p_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', x.key, 'type', x.type, 'size', x.size) order by x.key) from botmaker_blobs x where x.bot_id = p_id), '[]'::jsonb);
end $$;
revoke all on function public.bm_blob_list(text, text) from public;
grant execute on function public.bm_blob_list(text, text) to anon;
