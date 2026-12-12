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
  primary key (bot_id, key)
);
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
  insert into botmaker_blobs (bot_id, key, type, size, b64) values (p_id, p_key, p_type, p_size, p_b64)
  on conflict (bot_id, key) do update set type = excluded.type, size = excluded.size, b64 = excluded.b64;
end $$;

-- 안 쓰는 그림 정리(앱이 지금 가진 키만 남겨요)
create or replace function public.bm_blob_keep(p_code text, p_id text, p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bm_ok(p_code) then raise exception 'bad code'; end if;
  delete from botmaker_blobs where bot_id = p_id and not (key = any(p_keys));
end $$;

revoke all on function public.bm_ok(text) from public, anon, authenticated;
grant execute on function public.bm_list(text), public.bm_get(text, text), public.bm_put(text, text, text, bigint, jsonb),
  public.bm_delete(text, text, bigint), public.bm_blob_get(text, text, text), public.bm_blob_put(text, text, text, text, bigint, text),
  public.bm_blob_keep(text, text, text[]) to anon;
