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
