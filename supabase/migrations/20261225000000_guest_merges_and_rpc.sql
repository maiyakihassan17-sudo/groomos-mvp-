-- ============================================================================
-- GroomOS Guest Onboarding Merge Migration (Supabase / PostgreSQL 15+)
-- Covers: public.guest_merges, profiles.location_consent_at, and hardened
--         public.merge_guest_onboarding(...) RPC
-- Idempotent: safe to re-run in Supabase SQL Editor or via `supabase db push`
-- ============================================================================

-- Keep profiles compatible with consent timestamp recorded at registration
alter table public.profiles
  add column if not exists location_consent_at timestamptz;

-- ----------------------------------------------------------------------------
-- 1. Guest Merge Ledger (prevents replay & duplicate draft salon creation)
-- ----------------------------------------------------------------------------
create table if not exists public.guest_merges (
  guest_id uuid primary key,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  salon_id uuid references public.salon_partners(id) on delete set null,
  merged_at timestamptz not null default now()
);

create index if not exists idx_guest_merges_target_user
  on public.guest_merges (target_user_id);

alter table public.guest_merges enable row level security;

drop policy if exists guest_merges_owner_select on public.guest_merges;
create policy guest_merges_owner_select on public.guest_merges
  for select
  using (target_user_id = auth.uid());

drop policy if exists guest_merges_service_all on public.guest_merges;
create policy guest_merges_service_all on public.guest_merges
  for all
  using (public.is_privileged_caller())
  with check (public.is_privileged_caller());

-- ----------------------------------------------------------------------------
-- 2. Idempotent Guest -> Authenticated Account Merge RPC
-- ----------------------------------------------------------------------------
create or replace function public.merge_guest_onboarding(
  p_guest_id uuid,
  p_role_intent public.user_role default 'customer',
  p_full_name text default null,
  p_phone_e164 text default null,
  p_email text default null,
  p_city text default 'Abuja',
  p_district text default null,
  p_hair_context public.hair_context default 'unisex',
  p_budget_tier public.budget_tier default 'mid',
  p_touchup_interval_days integer default null,
  p_location_consent boolean default false,
  p_draft_salon jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_merge uuid;
  v_existing_role public.user_role;
  v_safe_role public.user_role;
  v_phone text := nullif(trim(p_phone_e164), '');
  v_email text := nullif(lower(trim(p_email)), '');
  v_handle text;
  v_salon_id uuid := null;
  v_chair_id uuid := null;
  v_has_verified_salon boolean := false;
  v_kept_existing_role boolean := false;
  v_kept_existing_salon boolean := false;
  v_svc jsonb;
  v_sort int := 0;
  v_district text := coalesce(nullif(trim(p_district), ''), 'Wuse II');
  v_city text := coalesce(nullif(trim(p_city), ''), 'Abuja');
  v_touchup integer := case
    when p_touchup_interval_days between 7 and 90 then p_touchup_interval_days
    else null
  end;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED' using errcode = '28000';
  end if;

  if p_guest_id is null then
    raise exception 'GUEST_ID_REQUIRED' using errcode = '22023';
  end if;

  -- Check if guest_id was already merged (and block cross-account replay)
  select gm.target_user_id, gm.salon_id
    into v_existing_merge, v_salon_id
  from public.guest_merges gm
  where gm.guest_id = p_guest_id;

  if v_existing_merge is not null then
    if v_existing_merge <> v_uid then
      raise exception 'GUEST_ID_OWNED_BY_OTHER_ACCOUNT' using errcode = '42501';
    end if;
    return jsonb_build_object(
      'status', 'already_merged',
      'user_id', v_uid,
      'salon_id', v_salon_id
    );
  end if;

  -- Ensure existing roles (e.g. salon_owner, admin) are never downgraded on collision
  select role into v_existing_role from public.profiles where id = v_uid;
  v_safe_role := case
    when p_role_intent = 'admin' then 'customer'::public.user_role
    else p_role_intent
  end;

  if v_existing_role is not null and v_existing_role <> v_safe_role then
    v_kept_existing_role := true;
  end if;

  if v_phone is null and v_email is null then
    select nullif(trim(u.phone), ''), nullif(lower(trim(u.email)), '')
      into v_phone, v_email
    from auth.users u
    where u.id = v_uid;
  end if;

  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    v_phone := null;
  end if;

  if v_phone is null and v_email is null then
    v_email := 'member-' || substr(replace(v_uid::text, '-', ''), 1, 10) || '@guest.groomos.local';
  end if;

  v_handle := 'grm_' || substr(replace(v_uid::text, '-', ''), 1, 8);

  insert into public.profiles (
    id, role, full_name, display_handle, phone_e164, email, location_consent_at
  )
  values (
    v_uid,
    v_safe_role,
    left(coalesce(nullif(trim(p_full_name), ''), 'GroomOS Member'), 80),
    v_handle,
    v_phone,
    v_email,
    case when p_location_consent then now() else null end
  )
  on conflict (id) do update set
    full_name = coalesce(nullif(trim(profiles.full_name), ''), excluded.full_name),
    phone_e164 = coalesce(profiles.phone_e164, excluded.phone_e164),
    email = coalesce(profiles.email, excluded.email),
    location_consent_at = coalesce(profiles.location_consent_at, excluded.location_consent_at),
    updated_at = now();

  -- Atomically claim guest_id BEFORE inserting salon_partners so concurrent retries
  -- cannot create duplicate salon drafts for the same guest session.
  insert into public.guest_merges (guest_id, target_user_id)
  values (p_guest_id, v_uid)
  on conflict (guest_id) do nothing
  returning target_user_id into v_existing_merge;

  if v_existing_merge is null then
    select gm.target_user_id, gm.salon_id
      into v_existing_merge, v_salon_id
    from public.guest_merges gm
    where gm.guest_id = p_guest_id;

    if v_existing_merge <> v_uid then
      raise exception 'GUEST_ID_OWNED_BY_OTHER_ACCOUNT' using errcode = '42501';
    end if;

    return jsonb_build_object(
      'status', 'already_merged',
      'user_id', v_uid,
      'salon_id', v_salon_id
    );
  end if;

  -- Attach only missing customer preferences on account collision
  insert into public.customer_preferences (
    profile_id, hair_context, budget_tier, city, district, touchup_interval_days, location_consent, location_consent_at
  )
  values (
    v_uid,
    p_hair_context,
    p_budget_tier,
    v_city,
    v_district,
    v_touchup,
    coalesce(p_location_consent, false),
    case when p_location_consent then now() else null end
  )
  on conflict (profile_id) do update set
    district = coalesce(nullif(trim(customer_preferences.district), ''), excluded.district),
    touchup_interval_days = coalesce(customer_preferences.touchup_interval_days, excluded.touchup_interval_days),
    location_consent = coalesce(customer_preferences.location_consent, false) or excluded.location_consent,
    location_consent_at = coalesce(customer_preferences.location_consent_at, excluded.location_consent_at),
    updated_at = now();

  -- Only create a draft salon if caller requested salon_owner and has no verified studio
  if p_role_intent = 'salon_owner'
     and p_draft_salon is not null
     and char_length(trim(coalesce(p_draft_salon->>'studio_name', p_draft_salon->>'business_name', ''))) >= 2 then

    select exists(
      select 1 from public.salon_partners sp
      where sp.owner_id = v_uid and sp.verification_status = 'verified'
    ) into v_has_verified_salon;

    if v_has_verified_salon then
      v_kept_existing_salon := true;
    else
      insert into public.salon_partners (
        owner_id,
        studio_name,
        contact_phone_e164,
        whatsapp_phone_e164,
        category,
        city,
        district,
        address_landmark,
        lat,
        lng,
        verification_status,
        is_active
      )
      values (
        v_uid,
        left(trim(coalesce(p_draft_salon->>'studio_name', p_draft_salon->>'business_name')), 100),
        case
          when coalesce(p_draft_salon->>'contact_phone_e164', v_phone, '') ~ '^\+[1-9][0-9]{7,14}$'
            then coalesce(p_draft_salon->>'contact_phone_e164', v_phone)
          else '+2348000000000'
        end,
        case
          when coalesce(p_draft_salon->>'whatsapp_e164', p_draft_salon->>'whatsapp_phone_e164', v_phone, '') ~ '^\+[1-9][0-9]{7,14}$'
            then coalesce(p_draft_salon->>'whatsapp_e164', p_draft_salon->>'whatsapp_phone_e164', v_phone)
          else '+2348000000000'
        end,
        coalesce((nullif(p_draft_salon->>'category', ''))::public.hair_context, p_hair_context),
        coalesce(nullif(trim(p_draft_salon->>'city'), ''), v_city),
        coalesce(nullif(trim(p_draft_salon->>'district'), ''), v_district),
        left(coalesce(nullif(trim(coalesce(p_draft_salon->>'address_landmark', p_draft_salon->>'address_line', '')), ''), 'Address pending'), 180),
        case
          when (p_draft_salon->>'lat')::double precision between -90 and 90
               and not ((p_draft_salon->>'lat')::double precision = 0 and coalesce((p_draft_salon->>'lng')::double precision, 0) = 0)
            then (p_draft_salon->>'lat')::double precision
          else 9.0765
        end,
        case
          when (p_draft_salon->>'lng')::double precision between -180 and 180
               and not (coalesce((p_draft_salon->>'lat')::double precision, 0) = 0 and (p_draft_salon->>'lng')::double precision = 0)
            then (p_draft_salon->>'lng')::double precision
          else 7.4759
        end,
        'draft'::public.verification_status,
        false
      )
      returning id into v_salon_id;

      insert into public.chairs (salon_id, label, stylist_name, is_active, sort_order)
      values (v_salon_id, 'Chair 1', 'Lead Stylist', true, 0)
      returning id into v_chair_id;

      if jsonb_typeof(p_draft_salon->'services') = 'array' then
        for v_svc in select * from jsonb_array_elements(p_draft_salon->'services')
        loop
          if char_length(trim(coalesce(v_svc->>'name', ''))) >= 2 then
            insert into public.services (
              salon_id, chair_id, name, category, duration_minutes, price_kobo, deposit_bps, is_active, sort_order
            )
            values (
              v_salon_id,
              v_chair_id,
              left(trim(v_svc->>'name'), 80),
              left(coalesce(nullif(trim(v_svc->>'category'), ''), 'general'), 40),
              greatest(10, least(480, coalesce((v_svc->>'duration_minutes')::int, 45))),
              greatest(0::bigint, coalesce((v_svc->>'price_kobo')::bigint, 0::bigint)),
              greatest(0, least(10000, coalesce((v_svc->>'deposit_bps')::int, 3000))),
              coalesce((v_svc->>'is_active')::boolean, true),
              v_sort
            )
            on conflict (salon_id, lower(trim(name))) do nothing;
            v_sort := v_sort + 1;
          end if;
        end loop;
      end if;

      update public.guest_merges
      set salon_id = v_salon_id
      where guest_id = p_guest_id and target_user_id = v_uid;
    end if;
  end if;

  return jsonb_build_object(
    'status', 'merged',
    'user_id', v_uid,
    'salon_id', v_salon_id,
    'kept_existing_role', v_kept_existing_role,
    'kept_existing_salon', v_kept_existing_salon
  );
end;
$$;

revoke all on function public.merge_guest_onboarding(
  uuid, public.user_role, text, text, text, text, text, public.hair_context, public.budget_tier, integer, boolean, jsonb
) from public, anon;

grant execute on function public.merge_guest_onboarding(
  uuid, public.user_role, text, text, text, text, text, public.hair_context, public.budget_tier, integer, boolean, jsonb
) to authenticated, service_role;
