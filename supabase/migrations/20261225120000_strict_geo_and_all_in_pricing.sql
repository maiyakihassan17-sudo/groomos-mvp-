-- GroomOS Migration: Strict Geo-Matching, Single-Source All-In Pricing, & WhatsApp Concierge Threads
-- Date: 2026-12-25

-- 1. Transparent all-in pricing columns on public.services (no hidden extras)
alter table public.services
  add column if not exists included_extensions_kobo integer not null default 0 check (included_extensions_kobo >= 0),
  add column if not exists wash_prep_kobo integer not null default 0 check (wash_prep_kobo >= 0),
  add column if not exists packs_required integer not null default 0 check (packs_required between 0 and 16);

-- 2. Single source of truth view joining verified active studios & services
-- Ensures Style Cards and Studio Starting Prices never disagree
create or replace view public.v_verified_catalog_offers as
select
  sp.id as salon_id,
  sp.studio_name,
  sp.city,
  sp.district,
  sp.address_landmark,
  sp.category as salon_category,
  sp.lat,
  sp.lng,
  sp.geo_point,
  s.id as service_id,
  s.name as service_name,
  s.category as service_category,
  s.style_tags,
  s.duration_minutes,
  s.price_kobo as base_price_kobo,
  s.included_extensions_kobo,
  s.wash_prep_kobo,
  s.packs_required,
  (s.price_kobo + s.included_extensions_kobo + s.wash_prep_kobo) as all_in_price_kobo,
  round(((s.price_kobo + s.included_extensions_kobo + s.wash_prep_kobo) * greatest(s.deposit_bps, 2000)) / 10000.0)::integer as deposit_kobo,
  s.deposit_bps,
  s.walk_in_allowed,
  s.aftercare_note
from public.salon_partners sp
join public.services s on s.salon_id = sp.id
where sp.verification_status = 'verified'
  and sp.is_active = true
  and s.is_active = true;

-- 3. Strict PostGIS same-city + max radius matcher (blocks 434 km cross-city leaks)
create or replace function public.match_studios_for_style(
  p_city text,
  p_user_lat double precision,
  p_user_lng double precision,
  p_style_tag text default null,
  p_max_radius_km double precision default 25,
  p_limit integer default 6
)
returns table (
  salon_id uuid,
  studio_name text,
  city text,
  district text,
  service_id uuid,
  service_name text,
  base_price_kobo integer,
  all_in_price_kobo integer,
  deposit_kobo integer,
  duration_minutes integer,
  packs_required integer,
  distance_km double precision,
  is_specialty_match boolean
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with user_pt as (
    select st_setsrid(st_makepoint(p_user_lng, p_user_lat), 4326)::geography as geog
  )
  select
    o.salon_id,
    o.studio_name,
    o.city,
    o.district,
    o.service_id,
    o.service_name,
    o.base_price_kobo,
    o.all_in_price_kobo,
    o.deposit_kobo,
    o.duration_minutes,
    o.packs_required,
    round((st_distance(o.geo_point, u.geog) / 1000.0)::numeric, 1)::double precision as distance_km,
    case
      when nullif(trim(coalesce(p_style_tag, '')), '') is null then false
      when lower(o.service_name) like '%' || lower(trim(p_style_tag)) || '%' then true
      when exists (
        select 1
        from unnest(o.style_tags) as t
        where lower(t) = lower(trim(p_style_tag))
           or lower(t) like '%' || lower(trim(p_style_tag)) || '%'
      ) then true
      else false
    end as is_specialty_match
  from public.v_verified_catalog_offers o
  cross join user_pt u
  where lower(o.city) = lower(trim(p_city))
    and st_dwithin(o.geo_point, u.geog, greatest(1.0, least(p_max_radius_km, 50.0)) * 1000.0)
  order by is_specialty_match desc, distance_km asc, o.all_in_price_kobo asc
  limit greatest(1, least(p_limit, 24));
$$;

grant execute on function public.match_studios_for_style(text, double precision, double precision, text, double precision, integer) to anon, authenticated, service_role;

-- 4. WhatsApp & IG AI Receptionist threads (MVP queue & deposit link tracking)
create table if not exists public.whatsapp_concierge_threads (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salon_partners(id) on delete cascade,
  customer_user_id uuid references auth.users(id) on delete set null,
  channel text not null check (channel in ('whatsapp', 'instagram')) default 'whatsapp',
  external_handle text,
  requested_service_id uuid references public.services(id) on delete set null,
  quoted_all_in_kobo integer check (quoted_all_in_kobo is null or quoted_all_in_kobo >= 0),
  quoted_deposit_kobo integer check (quoted_deposit_kobo is null or quoted_deposit_kobo >= 0),
  payment_link_ref text,
  thread_status text not null check (thread_status in ('quoted', 'awaiting_deposit', 'confirmed', 'rescheduled', 'closed')) default 'quoted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_whatsapp_threads_salon_status
  on public.whatsapp_concierge_threads (salon_id, thread_status, created_at desc);

alter table public.whatsapp_concierge_threads enable row level security;

drop policy if exists "whatsapp_threads_owner_or_customer_select" on public.whatsapp_concierge_threads;
create policy "whatsapp_threads_owner_or_customer_select"
  on public.whatsapp_concierge_threads
  for select
  using (
    auth.uid() = customer_user_id
    or exists (
      select 1 from public.salon_partners sp
      where sp.id = whatsapp_concierge_threads.salon_id
        and sp.owner_id = auth.uid()
    )
  );

drop policy if exists "whatsapp_threads_service_all" on public.whatsapp_concierge_threads;
create policy "whatsapp_threads_service_all"
  on public.whatsapp_concierge_threads
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
