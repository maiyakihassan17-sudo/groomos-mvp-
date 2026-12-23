-- ============================================================================
-- GroomOS Production RPC Migration (Supabase / PostgreSQL 15+)
-- Covers: nearby_salons PostGIS discovery, atomic lock_booking_slot RPC,
--         and transition_booking_status state machine RPC with strict grants
-- ============================================================================

-- 1. PostGIS Nearby Salons Discovery RPC
drop function if exists public.nearby_salons(double precision, double precision, integer, text);
drop function if exists public.nearby_salons(double precision, double precision, integer, text, public.hair_context);

create or replace function public.nearby_salons(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 15000,
  p_style_tag text default null,
  p_category public.hair_context default null
)
returns table (
  id uuid,
  studio_name text,
  district text,
  city text,
  address_landmark text,
  category public.hair_context,
  distance_meters double precision,
  min_price_kobo bigint,
  active_chair_count bigint,
  active_service_count bigint,
  matching_tags text[]
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with origin as (
    select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography as geog
  )
  select
    sp.id,
    sp.studio_name,
    sp.district,
    sp.city,
    sp.address_landmark,
    sp.category,
    st_distance(sp.geo_point, origin.geog) as distance_meters,
    min(s.price_kobo) as min_price_kobo,
    count(distinct c.id) filter (where c.is_active) as active_chair_count,
    count(distinct s.id) filter (where s.is_active) as active_service_count,
    coalesce(
      array(
        select distinct tag
        from public.services s2, unnest(s2.style_tags) as tag
        where s2.salon_id = sp.id and s2.is_active = true
        order by tag
      ),
      '{}'::text[]
    ) as matching_tags
  from public.salon_partners sp
  cross join origin
  left join public.services s on s.salon_id = sp.id and s.is_active = true
  left join public.chairs c on c.salon_id = sp.id and c.is_active = true
  where sp.verification_status = 'verified'
    and sp.is_active = true
    and not (p_lat = 0 and p_lng = 0)
    and st_dwithin(sp.geo_point, origin.geog, greatest(500, least(p_radius_meters, 50000)))
    and (p_category is null or sp.category = p_category or sp.category = 'unisex')
    and (
      p_style_tag is null
      or trim(p_style_tag) = ''
      or exists (
        select 1 from public.services sm
        where sm.salon_id = sp.id
          and sm.is_active = true
          and lower(trim(p_style_tag)) = any(sm.style_tags)
      )
    )
  group by sp.id, sp.studio_name, sp.district, sp.city, sp.address_landmark, sp.category, sp.geo_point, origin.geog
  order by distance_meters asc;
$$;

revoke all on function public.nearby_salons(double precision, double precision, integer, text, public.hair_context) from public;
grant execute on function public.nearby_salons(double precision, double precision, integer, text, public.hair_context) to anon, authenticated;

-- 2. Atomic Chair Slot-Locking Booking RPC
-- Derives authoritative end_at, quoted_price_kobo, and deposit_kobo from services.
-- Returns existing booking on matching (customer_id, idempotency_key).
-- Maps exclusion constraint violation (23P01) to a deterministic SLOT_UNAVAILABLE error.
create or replace function public.lock_booking_slot(
  p_salon_id uuid,
  p_chair_id uuid,
  p_service_id uuid,
  p_start_at timestamptz,
  p_customer_name text,
  p_idempotency_key text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_srv record;
  v_existing public.bookings;
  v_created public.bookings;
  v_queue_code text;
  v_payment_ref text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  -- Idempotency replay check for same authenticated customer
  if p_idempotency_key is not null and trim(p_idempotency_key) <> '' then
    select * into v_existing
      from public.bookings
     where customer_id = v_uid
       and idempotency_key = trim(p_idempotency_key)
     limit 1;
    if found then
      return v_existing;
    end if;
  end if;

  -- Ensure salon is verified & active
  if not exists (
    select 1 from public.salon_partners sp
     where sp.id = p_salon_id
       and sp.verification_status = 'verified'
       and sp.is_active = true
  ) then
    raise exception 'SALON_UNAVAILABLE' using errcode = '23514';
  end if;

  -- Ensure chair belongs to salon and is active
  if not exists (
    select 1 from public.chairs c
     where c.id = p_chair_id
       and c.salon_id = p_salon_id
       and c.is_active = true
  ) then
    raise exception 'INVALID_CHAIR' using errcode = '23514';
  end if;

  -- Load authoritative service terms
  select duration_minutes, price_kobo, deposit_kobo
    into v_srv
    from public.services s
   where s.id = p_service_id
     and s.salon_id = p_salon_id
     and s.is_active = true;
  if not found then
    raise exception 'INVALID_SERVICE' using errcode = '23514';
  end if;

  v_queue_code := 'GRM-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));
  v_payment_ref := 'MNF-' || extract(epoch from now())::bigint::text || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 6));

  begin
    insert into public.bookings (
      queue_code,
      customer_id,
      customer_name,
      salon_id,
      chair_id,
      service_id,
      start_at,
      end_at,
      quoted_price_kobo,
      deposit_kobo,
      payment_reference,
      payment_verified,
      idempotency_key,
      status
    )
    values (
      v_queue_code,
      v_uid,
      trim(p_customer_name),
      p_salon_id,
      p_chair_id,
      p_service_id,
      p_start_at,
      p_start_at + make_interval(mins => v_srv.duration_minutes),
      v_srv.price_kobo,
      v_srv.deposit_kobo,
      v_payment_ref,
      false,
      nullif(trim(coalesce(p_idempotency_key, '')), ''),
      'pending_payment'
    )
    returning * into v_created;
  exception
    when exclusion_violation then
      raise exception 'SLOT_UNAVAILABLE: Selected chair is already held or booked during this window'
        using errcode = '23P01';
    when unique_violation then
      if p_idempotency_key is not null and trim(p_idempotency_key) <> '' then
        select * into v_existing
          from public.bookings
         where customer_id = v_uid
           and idempotency_key = trim(p_idempotency_key)
         limit 1;
        if found then
          return v_existing;
        end if;
      end if;
      raise;
  end;

  return v_created;
end;
$$;

revoke all on function public.lock_booking_slot(uuid, uuid, uuid, timestamptz, text, text) from public;
grant execute on function public.lock_booking_slot(uuid, uuid, uuid, timestamptz, text, text) to authenticated;

-- 3. State-Machine-Safe Booking Status Transition RPC
create or replace function public.transition_booking_status(
  p_booking_id uuid,
  p_next_status public.booking_status
)
returns table (
  booking_id uuid,
  status public.booking_status,
  chair_released boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.bookings;
  v_is_customer boolean := false;
  v_is_owner boolean := false;
begin
  if v_uid is null and not public.is_privileged_caller() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'BOOKING_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not public.is_privileged_caller() then
    v_is_customer := (v_booking.customer_id = v_uid);
    v_is_owner := exists (
      select 1 from public.salon_partners sp
       where sp.id = v_booking.salon_id and sp.owner_id = v_uid
    );
    if not v_is_customer and not v_is_owner then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if v_is_customer and not v_is_owner and p_next_status <> 'cancelled' then
      raise exception 'CUSTOMERS_CAN_ONLY_CANCEL' using errcode = '42501';
    end if;
    if p_next_status = 'confirmed' then
      raise exception 'CONFIRM_REQUIRES_VERIFIED_WEBHOOK' using errcode = '42501';
    end if;
  end if;

  update public.bookings
     set status = p_next_status,
         updated_at = now()
   where id = p_booking_id
   returning * into v_booking;

  return query
    select
      v_booking.id,
      v_booking.status,
      (v_booking.status in ('cancelled', 'no_show', 'completed'));
end;
$$;

revoke all on function public.transition_booking_status(uuid, public.booking_status) from public;
grant execute on function public.transition_booking_status(uuid, public.booking_status) to authenticated;
