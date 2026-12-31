-- Apply this consolidated migration; signup migration is safe to rerun.
-- Iron Odyssey registration only. Does not touch Ironkin Games or Bingo data.
begin;

create table if not exists public.iron_odyssey_settings (
  id integer primary key check (id = 1),
  signup_open boolean not null default true
);
insert into public.iron_odyssey_settings (id, signup_open)
values (1, true) on conflict (id) do nothing;

create table if not exists public.iron_odyssey_signups (
  discord_id text primary key check (discord_id ~ '^[0-9]{15,22}$'),
  discord_name text not null,
  rsn text not null check (char_length(rsn) between 1 and 12),
  rsn_key text generated always as (lower(regexp_replace(trim(rsn), '[ _-]+', ' ', 'g'))) stored unique,
  timezone text not null check (char_length(timezone) between 1 and 64),
  captain_interest boolean not null default false,
  signed_up_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.iron_odyssey_settings enable row level security;
alter table public.iron_odyssey_signups enable row level security;
revoke all on public.iron_odyssey_settings, public.iron_odyssey_signups from public, anon, authenticated;
grant select, insert, update, delete on public.iron_odyssey_settings, public.iron_odyssey_signups to service_role;

-- Shared lock makes signup/withdraw atomic with staff closing registration.
-- Independent rows + unique indexes prevent lost concurrent signups and duplicate RSNs.
create or replace function public.iron_odyssey_change_signup(
  p_discord_id text, p_action text, p_discord_name text default '',
  p_rsn text default '', p_timezone text default '', p_captain_interest boolean default false
) returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare registration_open boolean;
begin
  select signup_open into registration_open from public.iron_odyssey_settings where id = 1 for share;
  if registration_open is distinct from true then
    raise exception using errcode = 'P0001', message = 'IRON_ODYSSEY_CLOSED';
  end if;
  if p_action = 'withdraw' then
    delete from public.iron_odyssey_signups where discord_id = p_discord_id;
  elsif p_action = 'register' then
    insert into public.iron_odyssey_signups
      (discord_id, discord_name, rsn, timezone, captain_interest)
    values (p_discord_id, p_discord_name, p_rsn, p_timezone, p_captain_interest)
    on conflict (discord_id) do update set
      discord_name = excluded.discord_name, rsn = excluded.rsn,
      timezone = excluded.timezone, captain_interest = excluded.captain_interest,
      updated_at = now();
  else
    raise exception using errcode = '22023', message = 'Invalid action';
  end if;
end;
$$;
revoke all on function public.iron_odyssey_change_signup(text,text,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.iron_odyssey_change_signup(text,text,text,text,text,boolean) to service_role;
commit;

begin;
create table if not exists public.iron_odyssey_game (
 id integer primary key check(id=1), version bigint not null default 0,
 state jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now()
);
insert into public.iron_odyssey_game(id) values(1) on conflict do nothing;
create table if not exists public.iron_odyssey_actions (
 id uuid primary key, version bigint unique not null, actor text not null,
 action text not null, detail jsonb not null, message text not null default '',
 created_at timestamptz not null default now(),
 announced_at timestamptz, claimed_at timestamptz, attempts integer not null default 0,
 discord_message_id text, last_error text
);
create table if not exists public.iron_odyssey_proof_images (
 id uuid primary key references public.iron_odyssey_actions(id), image_base64 text not null
 check(char_length(image_base64) between 12 and 4200000), created_at timestamptz not null default now()
);
alter table public.iron_odyssey_game enable row level security;
alter table public.iron_odyssey_actions enable row level security;
alter table public.iron_odyssey_proof_images enable row level security;
revoke all on public.iron_odyssey_game,public.iron_odyssey_actions,public.iron_odyssey_proof_images from public,anon,authenticated;
grant select,insert,update,delete on public.iron_odyssey_game,public.iron_odyssey_actions,public.iron_odyssey_proof_images to service_role;

-- Signup admission and game start use the same lock ordering (settings -> game).
create or replace function public.iron_odyssey_prevent_reopen() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if new.signup_open and exists(select 1 from public.iron_odyssey_game where id=1 and state->>'status' in ('active','final','complete')) then
   raise exception using errcode='P0001',message='IRON_ODYSSEY_GAME_STARTED';
 end if;
 return new;
end;
$$;
drop trigger if exists iron_odyssey_prevent_reopen on public.iron_odyssey_settings;
create trigger iron_odyssey_prevent_reopen before update on public.iron_odyssey_settings
for each row execute function public.iron_odyssey_prevent_reopen();

-- Atomic version compare, state commit, immutable action receipt, and optional evidence.
-- Ordinary actions must be reviewed after a stale version. Evidence-only retries are
-- bound to a challenge instance and repeat the full membership/deadline checks.
create or replace function public.iron_odyssey_commit(
 p_version bigint,p_id uuid,p_actor text,p_action text,p_state jsonb,p_detail jsonb,p_message text,
 p_image text default null
) returns bigint language plpgsql security invoker set search_path=public,pg_temp as $$
declare old_version bigint; old_actor text; prior_version bigint; open_now boolean;
begin
 select signup_open into open_now from public.iron_odyssey_settings where id=1 for share;
 select version into old_version from public.iron_odyssey_game where id=1 for update;
 select actor,version into old_actor,prior_version from public.iron_odyssey_actions where id=p_id;
 if found then
   if old_actor<>p_actor then raise exception using errcode='P0001',message='ODYSSEY_ID_CONFLICT'; end if;
   return prior_version;
 end if;
 if old_version is distinct from p_version then raise exception using errcode='P0001',message='ODYSSEY_STALE'; end if;
 if p_action='start' and (
   jsonb_array_length(p_state->'roster') <> (select count(*) from public.iron_odyssey_signups signup where not exists (select 1 from jsonb_array_elements(coalesce(p_state->'excluded','[]'::jsonb)) x where x->>'discordId'=signup.discord_id))
   or exists (
     select 1 from public.iron_odyssey_signups signup
     where not exists (select 1 from jsonb_array_elements(coalesce(p_state->'excluded','[]'::jsonb)) x where x->>'discordId'=signup.discord_id) and not exists (
       select 1 from jsonb_array_elements(p_state->'roster') player
       where player->>'discordId'=signup.discord_id and player->>'rsn'=signup.rsn
         and player->>'timezone'=signup.timezone
         and (player->>'captainInterest')::boolean=signup.captain_interest
     )
   )
 ) then raise exception using errcode='P0001',message='ODYSSEY_ROSTER_CHANGED'; end if;
 if p_state->>'status' in ('active','final','complete') and open_now is distinct from false then
   raise exception using errcode='P0001',message='ODYSSEY_CLOSE_SIGNUP';
 end if;
 update public.iron_odyssey_game set state=p_state,version=old_version+1,updated_at=now() where id=1;
 insert into public.iron_odyssey_actions(id,version,actor,action,detail,message)
 values(p_id,old_version+1,p_actor,p_action,p_detail,coalesce(p_message,''));
 if p_image is not null then
   insert into public.iron_odyssey_proof_images(id,image_base64) values(p_id,p_image);
 end if;
 return old_version+1;
end;
$$;
revoke all on function public.iron_odyssey_commit(bigint,uuid,text,text,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.iron_odyssey_commit(bigint,uuid,text,text,jsonb,jsonb,text,text) to service_role;
create index if not exists iron_odyssey_announcements_idx on public.iron_odyssey_actions(version) where announced_at is null and message<>'';
commit;

-- Staff rehearsal: physically separate state, receipts and images. The live bot
-- announcement poll never reads these tables. Reset cannot touch live rows.
begin;
create table if not exists public.iron_odyssey_test_game (
 id integer primary key check(id=1), version bigint not null default 0,
 state jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now()
);
insert into public.iron_odyssey_test_game(id) values(1) on conflict do nothing;
create table if not exists public.iron_odyssey_test_actions (
 id uuid primary key, version bigint unique not null, actor text not null,
 action text not null, detail jsonb not null, message text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.iron_odyssey_test_proof_images (
 id uuid primary key references public.iron_odyssey_test_actions(id) on delete cascade,
 image_base64 text not null check(char_length(image_base64) between 12 and 4200000),
 created_at timestamptz not null default now()
);
alter table public.iron_odyssey_test_game enable row level security;
alter table public.iron_odyssey_test_actions enable row level security;
alter table public.iron_odyssey_test_proof_images enable row level security;
revoke all on public.iron_odyssey_test_game,public.iron_odyssey_test_actions,public.iron_odyssey_test_proof_images from public,anon,authenticated;
grant select,insert,update,delete on public.iron_odyssey_test_game,public.iron_odyssey_test_actions,public.iron_odyssey_test_proof_images to service_role;
create or replace function public.iron_odyssey_test_commit(
 p_version bigint,p_id uuid,p_actor text,p_action text,p_state jsonb,p_detail jsonb,p_message text,
 p_image text default null
) returns bigint language plpgsql security invoker set search_path=public,pg_temp as $$
declare old_version bigint; old_actor text; prior_version bigint;
begin
 select version into old_version from public.iron_odyssey_test_game where id=1 for update;
 select actor,version into old_actor,prior_version from public.iron_odyssey_test_actions where id=p_id;
 if found then
   if old_actor<>p_actor then raise exception using errcode='P0001',message='ODYSSEY_ID_CONFLICT'; end if;
   return prior_version;
 end if;
 if old_version is distinct from p_version then raise exception using errcode='P0001',message='ODYSSEY_STALE'; end if;
 if p_action='reset-test' then
   delete from public.iron_odyssey_test_actions; -- cascades ONLY to test proof images
 end if;
 update public.iron_odyssey_test_game set state=p_state,version=old_version+1,updated_at=now() where id=1;
 insert into public.iron_odyssey_test_actions(id,version,actor,action,detail,message)
 values(p_id,old_version+1,p_actor,p_action,p_detail,coalesce(p_message,''));
 if p_image is not null then
   insert into public.iron_odyssey_test_proof_images(id,image_base64) values(p_id,p_image);
 end if;
 return old_version+1;
end;
$$;
revoke all on function public.iron_odyssey_test_commit(bigint,uuid,text,text,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.iron_odyssey_test_commit(bigint,uuid,text,text,jsonb,jsonb,text,text) to service_role;
commit;

-- Dedicated live Discord resource mapping and delivery receipts. Never used by
-- sandbox operations; no existing guild roles or channels are adopted by name.
begin;
create table if not exists public.iron_odyssey_discord_state (
 key text primary key, value jsonb not null, updated_at timestamptz not null default now()
);
create table if not exists public.iron_odyssey_discord_deliveries (
 key text primary key, claimed_at timestamptz not null default now(),
 delivered_at timestamptz, discord_message_id text
);
alter table public.iron_odyssey_discord_state enable row level security;
alter table public.iron_odyssey_discord_deliveries enable row level security;
revoke all on public.iron_odyssey_discord_state,public.iron_odyssey_discord_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.iron_odyssey_discord_state,public.iron_odyssey_discord_deliveries to service_role;
commit;
