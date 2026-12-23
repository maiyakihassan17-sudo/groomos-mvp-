-- ============================================================================
-- GroomOS Production Core Schema Migration (Supabase / PostgreSQL 15+)
-- Covers: profiles, customer_preferences, salon_partners, chairs, services,
--         bookings, webhook_events, PostGIS geography, RLS, and GiST slot locking
-- Idempotent: safe to re-run in Supabase SQL Editor or via `supabase db push`
-- ============================================================================

create extension if not exists pgcrypto;
create extension if not exists postgis;
create extension if not exists btree_gist;

-- ----------------------------------------------------------------------------
-- 1. Domain Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('customer', 'salon_owner', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.verification_status as enum ('draft', 'pending_review', 'verified', 'suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payout_status as enum ('payout_pending', 'active', 'hold');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.hair_context as enum ('men', 'women', 'unisex');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.budget_tier as enum ('value', 'mid', 'premium');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.booking_status as enum (
    'pending_payment',
    'confirmed',
    'seated',
    'completed',
    'cancelled',
    'no_show'
  );
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 2. Shared Utility Trigger Functions
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Check caller privileges safely even inside SECURITY DEFINER functions.
-- Under Supabase PostgREST, current_user becomes the function owner (postgres),
-- while request.jwt.claim.role / request.jwt.claims / role preserve the caller role.
create or replace function public.is_privileged_caller()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), ''),
    nullif(nullif(current_setting('role', true), ''), 'none'),
    session_user
  ) in ('postgres', 'supabase_admin', 'service_role');
$$;

-- ----------------------------------------------------------------------------
-- 3. Profiles (linked 1:1 to auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'customer',
  full_name text not null check (char_length(trim(full_name)) between 2 and 80),
  display_handle text not null unique check (display_handle ~ '^[a-z0-9_]{3,24}$'),
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (email is null or char_length(trim(email)) between 5 and 254),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500),
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_contact_required check (phone_e164 is not null or email is not null)
);

create index if not exists idx_profiles_role on public.profiles (role);

-- Prevent authenticated users from escalating their own role to admin
create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_privileged_caller() then
    if tg_op = 'INSERT' and new.role = 'admin' then
      raise exception 'Cannot self-assign admin role' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      if not exists (
        select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
      ) and new.role = 'admin' then
        raise exception 'Cannot escalate profile role to admin' using errcode = '42501';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_role_guard on public.profiles;
create trigger trg_profiles_role_guard
before insert or update on public.profiles
for each row execute function public.prevent_profile_role_escalation();

-- ----------------------------------------------------------------------------
-- 4. Customer Preferences (consent-gated PostGIS location)
-- ----------------------------------------------------------------------------
create table if not exists public.customer_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  hair_context public.hair_context not null default 'women',
  hair_texture text check (hair_texture is null or char_length(hair_texture) <= 40),
  budget_tier public.budget_tier not null default 'mid',
  touchup_interval_days integer check (touchup_interval_days is null or touchup_interval_days between 7 and 90),
  touchup_reminders_enabled boolean not null default true,
  city text not null default 'Abuja' check (char_length(trim(city)) between 2 and 60),
  district text not null check (char_length(trim(district)) between 2 and 60),
  location_consent boolean not null default false,
  location_consent_at timestamptz,
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  geo_point geography(point, 4326) generated always as (
    case
      when location_consent = true and lat is not null and lng is not null and not (lat = 0 and lng = 0)
        then st_setsrid(st_makepoint(lng, lat), 4326)::geography
      else null
    end
  ) stored,
  updated_at timestamptz not null default now(),
  constraint customer_prefs_coords_pair check ((lat is null) = (lng is null)),
  constraint customer_prefs_nonzero_coords check (lat is null or not (lat = 0 and lng = 0)),
  constraint customer_prefs_consent_required check (location_consent = true or (lat is null and lng is null))
);

create index if not exists idx_customer_prefs_geo on public.customer_preferences using gist (geo_point) where geo_point is not null;
create index if not exists idx_customer_prefs_district on public.customer_preferences (district);

create or replace function public.stamp_customer_location_consent()
returns trigger
language plpgsql
as $$
begin
  if new.location_consent = true and (tg_op = 'INSERT' or old.location_consent is distinct from true) then
    new.location_consent_at := coalesce(new.location_consent_at, now());
  elsif new.location_consent = false then
    new.location_consent_at := null;
    new.lat := null;
    new.lng := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_customer_prefs_consent on public.customer_preferences;
create trigger trg_customer_prefs_consent
before insert or update on public.customer_preferences
for each row execute function public.stamp_customer_location_consent();

-- ----------------------------------------------------------------------------
-- 5. Salon Partners (PostGIS point + GiST spatial index + anti-self-verify)
-- ----------------------------------------------------------------------------
create table if not exists public.salon_partners (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  studio_name text not null check (char_length(trim(studio_name)) between 2 and 100),
  cac_note text check (cac_note is null or char_length(cac_note) <= 80),
  contact_phone_e164 text not null check (contact_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  whatsapp_phone_e164 text not null check (whatsapp_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  category public.hair_context not null default 'unisex',
  city text not null default 'Abuja' check (char_length(trim(city)) between 2 and 60),
  district text not null check (char_length(trim(district)) between 2 and 60),
  address_landmark text not null check (char_length(trim(address_landmark)) between 4 and 180),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  geo_point geography(point, 4326) generated always as (
    st_setsrid(st_makepoint(lng, lat), 4326)::geography
  ) stored,
  opening_hours jsonb not null default '{}'::jsonb check (jsonb_typeof(opening_hours) = 'object'),
  cancellation_policy text not null default 'Free reschedule up to 4 hours before slot. Deposits are non-refundable for no-shows.',
  payout_bank_name text check (payout_bank_name is null or char_length(payout_bank_name) <= 60),
  payout_account_last4 text check (payout_account_last4 is null or payout_account_last4 ~ '^[0-9]{4}$'),
  payout_status public.payout_status not null default 'payout_pending',
  verification_status public.verification_status not null default 'draft',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint salon_partners_nonzero_coords check (not (lat = 0 and lng = 0))
);

create index if not exists idx_salon_partners_geo on public.salon_partners using gist (geo_point);
create index if not exists idx_salon_partners_public on public.salon_partners (verification_status, is_active, district, category);
create index if not exists idx_salon_partners_owner on public.salon_partners (owner_id);

-- Enforce: owners cannot self-approve verified/suspended status or submit empty pending_review studios
create or replace function public.prevent_partner_self_verify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_role public.user_role;
  active_chairs integer;
  active_services integer;
begin
  if not public.is_privileged_caller() then
    select role into caller_role from public.profiles where id = auth.uid();

    if new.verification_status in ('verified', 'suspended')
       and (tg_op = 'INSERT' or old.verification_status is distinct from new.verification_status)
       and coalesce(caller_role, 'customer') <> 'admin' then
      raise exception 'Owners cannot self-approve or suspend salon verification status' using errcode = '42501';
    end if;

    if tg_op = 'UPDATE' and new.payout_status is distinct from old.payout_status
       and coalesce(caller_role, 'customer') <> 'admin' then
      raise exception 'Payout status can only be changed by GroomOS settlement operations' using errcode = '42501';
    end if;
  end if;

  if new.verification_status = 'pending_review'
     and (tg_op = 'INSERT' or old.verification_status is distinct from 'pending_review') then
    select count(*) into active_chairs
      from public.chairs c where c.salon_id = new.id and c.is_active = true;
    select count(*) into active_services
      from public.services s where s.salon_id = new.id and s.is_active = true;

    if active_chairs < 1 then
      raise exception 'Add at least 1 active chair before submitting studio for review' using errcode = '23514';
    end if;
    if active_services < 1 then
      raise exception 'Add at least 1 active service before submitting studio for review' using errcode = '23514';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_prevent_partner_self_verify on public.salon_partners;
create trigger trg_prevent_partner_self_verify
before insert or update on public.salon_partners
for each row execute function public.prevent_partner_self_verify();

-- ----------------------------------------------------------------------------
-- 6. Chairs / Stations (composite unique key guarantees same-salon bookings)
-- ----------------------------------------------------------------------------
create table if not exists public.chairs (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salon_partners(id) on delete cascade,
  label text not null check (char_length(trim(label)) between 1 and 50),
  stylist_name text check (stylist_name is null or char_length(stylist_name) <= 60),
  is_active boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chairs_id_salon_unique unique (id, salon_id)
);

create unique index if not exists idx_chairs_salon_label_uniq on public.chairs (salon_id, lower(trim(label)));
create index if not exists idx_chairs_salon_active on public.chairs (salon_id, is_active, sort_order);

drop trigger if exists trg_chairs_updated_at on public.chairs;
create trigger trg_chairs_updated_at
before update on public.chairs
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Services Catalog (authoritative integer kobo + generated deposit_kobo)
-- ----------------------------------------------------------------------------
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salon_partners(id) on delete cascade,
  chair_id uuid,
  name text not null check (char_length(trim(name)) between 2 and 80),
  category text not null check (char_length(trim(category)) between 2 and 40),
  style_tags text[] not null default '{}'::text[]
    check (array_length(style_tags, 1) is null or array_length(style_tags, 1) <= 8),
  duration_minutes integer not null check (duration_minutes between 10 and 480),
  price_kobo bigint not null check (price_kobo >= 0),
  deposit_bps integer not null default 3000 check (deposit_bps between 0 and 10000),
  deposit_kobo bigint generated always as (
    round((price_kobo::numeric * deposit_bps::numeric) / 10000)::bigint
  ) stored,
  walk_in_allowed boolean not null default true,
  aftercare_note text check (aftercare_note is null or char_length(aftercare_note) <= 200),
  is_active boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint services_id_salon_unique unique (id, salon_id),
  constraint services_chair_same_salon_fk foreign key (chair_id, salon_id)
    references public.chairs(id, salon_id) on delete set null (chair_id)
);

create index if not exists idx_services_salon_active on public.services (salon_id, is_active, sort_order);
create index if not exists idx_services_tags_gin on public.services using gin (style_tags);
create unique index if not exists idx_services_salon_name_uniq on public.services (salon_id, lower(trim(name)));

drop trigger if exists trg_services_updated_at on public.services;
create trigger trg_services_updated_at
before update on public.services
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Bookings (composite FKs + tstzrange GiST exclusion constraint slot lock)
-- ----------------------------------------------------------------------------
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  queue_code text not null unique check (char_length(trim(queue_code)) between 4 and 24),
  customer_id uuid references public.profiles(id) on delete set null,
  customer_name text not null check (char_length(trim(customer_name)) between 1 and 80),
  salon_id uuid not null references public.salon_partners(id) on delete restrict,
  chair_id uuid not null,
  service_id uuid not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  slot_range tstzrange generated always as (tstzrange(start_at, end_at, '[)')) stored,
  quoted_price_kobo bigint not null check (quoted_price_kobo >= 0),
  deposit_kobo bigint not null check (deposit_kobo >= 0 and deposit_kobo <= quoted_price_kobo),
  payment_reference text not null unique check (char_length(trim(payment_reference)) >= 6),
  payment_verified boolean not null default false,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 128),
  status public.booking_status not null default 'pending_payment',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Cross-tenant integrity: chair and service MUST belong to salon_id
  constraint bookings_chair_same_salon_fk foreign key (chair_id, salon_id)
    references public.chairs(id, salon_id) on delete restrict,
  constraint bookings_service_same_salon_fk foreign key (service_id, salon_id)
    references public.services(id, salon_id) on delete restrict,

  -- Time integrity
  constraint bookings_valid_time check (end_at > start_at),

  -- Database-level chair slot locking: rejects overlapping active bookings with SQLSTATE 23P01
  constraint bookings_no_chair_overlap exclude using gist (
    chair_id with =,
    slot_range with &&
  ) where (status in ('pending_payment', 'confirmed', 'seated'))
);

-- Horizontal-scale idempotency guarantee per authenticated customer
create unique index if not exists idx_bookings_customer_idempotency_uniq
  on public.bookings (customer_id, idempotency_key)
  where customer_id is not null and idempotency_key is not null;

create index if not exists idx_bookings_salon_status_start on public.bookings (salon_id, status, start_at);
create index if not exists idx_bookings_customer_start on public.bookings (customer_id, start_at desc);
create index if not exists idx_bookings_chair_slot_gist on public.bookings using gist (chair_id, slot_range)
  where status in ('pending_payment', 'confirmed', 'seated');

-- Authoritative booking pricing, duration, payment_verified lock, & state machine trigger
create or replace function public.enforce_booking_integrity_and_state()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  srv record;
  allowed boolean := false;
begin
  if tg_op = 'INSERT' then
    select duration_minutes, price_kobo, deposit_kobo, is_active
      into srv
      from public.services
     where id = new.service_id and salon_id = new.salon_id;

    if not found or not srv.is_active then
      raise exception 'Selected service is unavailable for this salon' using errcode = '23514';
    end if;

    -- Always derive authoritative end_at, quoted_price_kobo, and deposit_kobo from services
    new.end_at := new.start_at + make_interval(mins => srv.duration_minutes);
    if not public.is_privileged_caller() then
      new.quoted_price_kobo := srv.price_kobo;
      new.deposit_kobo := srv.deposit_kobo;
      new.payment_verified := false;
      new.status := 'pending_payment';
    end if;
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: enforce payment_verified & state machine transitions
  if not public.is_privileged_caller() then
    if new.payment_verified is distinct from old.payment_verified then
      raise exception 'Only verified payment webhooks can mark payment_verified' using errcode = '42501';
    end if;
    if new.quoted_price_kobo is distinct from old.quoted_price_kobo
       or new.deposit_kobo is distinct from old.deposit_kobo
       or new.chair_id is distinct from old.chair_id
       or new.service_id is distinct from old.service_id
       or new.salon_id is distinct from old.salon_id
       or new.start_at is distinct from old.start_at
       or new.end_at is distinct from old.end_at then
      raise exception 'Locked booking terms cannot be modified directly' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    allowed := case old.status
      when 'pending_payment' then new.status in ('confirmed', 'cancelled', 'no_show')
      when 'confirmed'       then new.status in ('seated', 'completed', 'cancelled', 'no_show')
      when 'seated'          then new.status in ('completed', 'cancelled', 'no_show')
      else false -- completed, cancelled, no_show are terminal states
    end;
    if not allowed then
      raise exception 'Invalid booking transition from % to %', old.status, new.status using errcode = '23514';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_bookings_integrity_state on public.bookings;
create trigger trg_bookings_integrity_state
before insert or update on public.bookings
for each row execute function public.enforce_booking_integrity_and_state();

-- ----------------------------------------------------------------------------
-- 9. Webhook Replay Deduplication Ledger (service_role only)
-- ----------------------------------------------------------------------------
create table if not exists public.webhook_events (
  event_id text primary key,
  provider text not null,
  payment_reference text,
  payload_hash text not null,
  processed_at timestamptz not null default now()
);

create index if not exists idx_webhook_events_payment_ref on public.webhook_events (payment_reference);

-- ----------------------------------------------------------------------------
-- 10. Row Level Security (RLS) Policies — Idempotent
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.customer_preferences enable row level security;
alter table public.salon_partners enable row level security;
alter table public.chairs enable row level security;
alter table public.services enable row level security;
alter table public.bookings enable row level security;
alter table public.webhook_events enable row level security;

-- profiles
drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles
  for select to authenticated
  using (auth.uid() = id);

drop policy if exists profiles_self_insert on public.profiles;
create policy profiles_self_insert on public.profiles
  for insert to authenticated
  with check (auth.uid() = id and role in ('customer', 'salon_owner'));

drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id and role in ('customer', 'salon_owner'));

-- customer_preferences
drop policy if exists prefs_self_all on public.customer_preferences;
create policy prefs_self_all on public.customer_preferences
  for all to authenticated
  using (auth.uid() = profile_id)
  with check (auth.uid() = profile_id);

-- salon_partners (public sees ONLY verified + active; owners manage own drafts/pending_review)
drop policy if exists partners_public_read on public.salon_partners;
create policy partners_public_read on public.salon_partners
  for select to anon, authenticated
  using (
    (verification_status = 'verified' and is_active = true)
    or owner_id = auth.uid()
  );

drop policy if exists partners_owner_insert on public.salon_partners;
create policy partners_owner_insert on public.salon_partners
  for insert to authenticated
  with check (owner_id = auth.uid() and verification_status in ('draft', 'pending_review'));

drop policy if exists partners_owner_update on public.salon_partners;
create policy partners_owner_update on public.salon_partners
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and verification_status in ('draft', 'pending_review'));

drop policy if exists partners_owner_delete_draft on public.salon_partners;
create policy partners_owner_delete_draft on public.salon_partners
  for delete to authenticated
  using (owner_id = auth.uid() and verification_status = 'draft');

-- chairs
drop policy if exists chairs_read on public.chairs;
create policy chairs_read on public.chairs
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.salon_partners sp
      where sp.id = salon_id
        and ((sp.verification_status = 'verified' and sp.is_active = true and public.chairs.is_active = true)
             or sp.owner_id = auth.uid())
    )
  );

drop policy if exists chairs_owner_write on public.chairs;
create policy chairs_owner_write on public.chairs
  for all to authenticated
  using (
    exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
  )
  with check (
    exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
  );

-- services
drop policy if exists services_read on public.services;
create policy services_read on public.services
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.salon_partners sp
      where sp.id = salon_id
        and ((sp.verification_status = 'verified' and sp.is_active = true and public.services.is_active = true)
             or sp.owner_id = auth.uid())
    )
  );

drop policy if exists services_owner_write on public.services;
create policy services_owner_write on public.services
  for all to authenticated
  using (
    exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
  )
  with check (
    exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
  );

-- bookings
drop policy if exists bookings_participant_read on public.bookings;
create policy bookings_participant_read on public.bookings
  for select to authenticated
  using (
    customer_id = auth.uid()
    or exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
  );

drop policy if exists bookings_customer_insert on public.bookings;
create policy bookings_customer_insert on public.bookings
  for insert to authenticated
  with check (
    customer_id = auth.uid()
    and status = 'pending_payment'
    and payment_verified = false
    and exists (
      select 1 from public.salon_partners sp
      where sp.id = salon_id and sp.verification_status = 'verified' and sp.is_active = true
    )
  );

drop policy if exists bookings_customer_cancel on public.bookings;
create policy bookings_customer_cancel on public.bookings
  for update to authenticated
  using (customer_id = auth.uid() and status in ('pending_payment', 'confirmed'))
  with check (customer_id = auth.uid() and status = 'cancelled');

drop policy if exists bookings_owner_update on public.bookings;
create policy bookings_owner_update on public.bookings
  for update to authenticated
  using (
    exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
  )
  with check (
    exists (select 1 from public.salon_partners sp where sp.id = salon_id and sp.owner_id = auth.uid())
    and status in ('seated', 'completed', 'cancelled', 'no_show')
  );

-- webhook_events (locked against all client roles; service_role bypasses RLS)
drop policy if exists webhook_events_deny_all on public.webhook_events;
create policy webhook_events_deny_all on public.webhook_events
  for all to anon, authenticated
  using (false)
  with check (false);
