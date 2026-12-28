-- GroomOS 24-Hour "Ask Friends" Style Polls & Privacy-Safe Votes
-- Stores SHA-256 hashed share tokens and HMAC-SHA256 voter hashes (no voter PII).

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'poll_status' and n.nspname = 'public'
  ) then
    create type public.poll_status as enum ('active', 'closed', 'expired');
  end if;
end $$;

create table if not exists public.style_polls (
  id uuid primary key default gen_random_uuid(),
  share_token_hash text not null unique,
  creator_profile_id uuid references public.profiles(id) on delete set null,
  guest_id uuid,
  grooming_lane text not null check (grooming_lane in ('masculine', 'feminine', 'unisex')),
  primary_shape text not null check (primary_shape in ('oval','round','square','diamond','heart','oblong')),
  secondary_shape text check (secondary_shape in ('oval','round','square','diamond','heart','oblong')),
  city text not null default 'Abuja',
  /** Snapshot of the 3 cards: slot_1 (Target), slot_2 (Bonus 1), slot_3 (Bonus 2) */
  options_json jsonb not null,
  /** Optional privacy-safe preview URL (EXIF-stripped/blurred or style-spec card; never raw unconsented camera dump) */
  preview_image_path text,
  include_portrait_preview boolean not null default false,
  status public.poll_status not null default 'active',
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists idx_style_polls_expires_active
  on public.style_polls (expires_at)
  where status = 'active';

create table if not exists public.style_poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.style_polls(id) on delete cascade,
  option_slot smallint not null check (option_slot in (1, 2, 3)),
  /** HMAC-SHA256(pepper, voter_cookie_or_user_id) so repeat voters can switch without exposing PII */
  voter_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (poll_id, voter_hash)
);

create index if not exists idx_style_poll_votes_poll_id
  on public.style_poll_votes (poll_id);

alter table public.style_polls enable row level security;
alter table public.style_poll_votes enable row level security;

-- Poll owners can read/manage their own polls; public reads go through server routes/RPCs
drop policy if exists poll_owner_select on public.style_polls;
create policy poll_owner_select on public.style_polls
  for select
  using (creator_profile_id = auth.uid());

drop policy if exists poll_owner_update on public.style_polls;
create policy poll_owner_update on public.style_polls
  for update
  using (creator_profile_id = auth.uid())
  with check (creator_profile_id = auth.uid());

drop policy if exists style_poll_votes_deny_direct on public.style_poll_votes;
create policy style_poll_votes_deny_direct on public.style_poll_votes
  for all
  using (false)
  with check (false);

/**
 * Cast or switch a privacy-safe vote on an active, unexpired 24h style poll.
 * Enforces auto-expiry atomically using row-level FOR UPDATE lock.
 */
create or replace function public.cast_style_poll_vote(
  p_share_token_hash text,
  p_option_slot smallint,
  p_voter_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_poll public.style_polls%rowtype;
  v_counts jsonb;
  v_total bigint;
begin
  if p_option_slot not in (1, 2, 3) then
    raise exception 'INVALID_OPTION_SLOT';
  end if;

  select *
  into v_poll
  from public.style_polls
  where share_token_hash = p_share_token_hash
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'POLL_NOT_FOUND');
  end if;

  if v_poll.status = 'active' and v_poll.expires_at <= now() then
    update public.style_polls
    set status = 'expired', closed_at = coalesce(closed_at, now())
    where id = v_poll.id;
    return jsonb_build_object('ok', false, 'code', 'POLL_EXPIRED', 'status', 'expired');
  end if;

  if v_poll.status <> 'active' then
    return jsonb_build_object('ok', false, 'code', 'POLL_CLOSED', 'status', v_poll.status::text);
  end if;

  insert into public.style_poll_votes (poll_id, option_slot, voter_hash, updated_at)
  values (v_poll.id, p_option_slot, p_voter_hash, now())
  on conflict (poll_id, voter_hash)
  do update set
    option_slot = excluded.option_slot,
    updated_at = now();

  select
    jsonb_build_object(
      '1', count(*) filter (where option_slot = 1),
      '2', count(*) filter (where option_slot = 2),
      '3', count(*) filter (where option_slot = 3)
    ),
    count(*)
  into v_counts, v_total
  from public.style_poll_votes
  where poll_id = v_poll.id;

  return jsonb_build_object(
    'ok', true,
    'poll_id', v_poll.id,
    'status', 'active',
    'my_vote_slot', p_option_slot,
    'vote_counts', v_counts,
    'total_votes', v_total
  );
end;
$$;

revoke all on function public.cast_style_poll_vote(text, smallint, text) from public, anon, authenticated;
grant execute on function public.cast_style_poll_vote(text, smallint, text) to service_role;

/**
 * Fetch poll summary & live vote counts by SHA-256 share token hash with auto-expiry.
 */
create or replace function public.get_style_poll_summary(
  p_share_token_hash text,
  p_voter_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_poll public.style_polls%rowtype;
  v_counts jsonb;
  v_total bigint;
  v_my_slot smallint;
begin
  select *
  into v_poll
  from public.style_polls
  where share_token_hash = p_share_token_hash;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'POLL_NOT_FOUND');
  end if;

  if v_poll.status = 'active' and v_poll.expires_at <= now() then
    update public.style_polls
    set status = 'expired', closed_at = coalesce(closed_at, now())
    where id = v_poll.id
      and status = 'active';
    v_poll.status := 'expired';
  end if;

  select
    jsonb_build_object(
      '1', count(*) filter (where option_slot = 1),
      '2', count(*) filter (where option_slot = 2),
      '3', count(*) filter (where option_slot = 3)
    ),
    count(*)
  into v_counts, v_total
  from public.style_poll_votes
  where poll_id = v_poll.id;

  if p_voter_hash is not null then
    select option_slot
    into v_my_slot
    from public.style_poll_votes
    where poll_id = v_poll.id and voter_hash = p_voter_hash;
  end if;

  return jsonb_build_object(
    'ok', true,
    'poll_id', v_poll.id,
    'grooming_lane', v_poll.grooming_lane,
    'primary_shape', v_poll.primary_shape,
    'secondary_shape', v_poll.secondary_shape,
    'city', v_poll.city,
    'options', v_poll.options_json,
    'include_portrait_preview', v_poll.include_portrait_preview,
    'status', v_poll.status::text,
    'expires_at', v_poll.expires_at,
    'created_at', v_poll.created_at,
    'closed_at', v_poll.closed_at,
    'vote_counts', v_counts,
    'total_votes', v_total,
    'my_vote_slot', v_my_slot
  );
end;
$$;

revoke all on function public.get_style_poll_summary(text, text) from public, anon, authenticated;
grant execute on function public.get_style_poll_summary(text, text) to service_role;
