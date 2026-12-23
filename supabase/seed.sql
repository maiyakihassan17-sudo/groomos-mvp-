-- ============================================================================
-- GroomOS Abuja Pilot Seed Data (Supabase / PostgreSQL)
-- Seeds the 6 Abuja partner studios, chairs, and services in exact integer kobo.
-- Note: requires at least one auth.users row (or create a seed owner first).
-- Safe to re-run (uses deterministic UUIDs + ON CONFLICT DO NOTHING).
-- ============================================================================

do $$
declare
  v_owner_id uuid;
begin
  select id into v_owner_id from auth.users order by created_at asc limit 1;
  if v_owner_id is null then
    raise notice 'No auth.users row found; create a Supabase user first, then re-run seed.sql.';
    return;
  end if;

  insert into public.profiles (id, role, full_name, display_handle, phone_e164, email, onboarding_completed_at)
  values (v_owner_id, 'admin', 'GroomOS Pilot Ops', 'groomos_ops', '+2348091234567', 'ops@groomos.ng', now())
  on conflict (id) do nothing;

  -- 6 Verified Abuja Studios
  insert into public.salon_partners (
    id, owner_id, studio_name, contact_phone_e164, whatsapp_phone_e164,
    category, city, district, address_landmark, lat, lng,
    opening_hours, payout_status, verification_status, is_active
  ) values
    (
      '11111111-1111-4111-8111-000000000001', v_owner_id, 'Haus of Fade VIP',
      '+2348031000001', '+2348031000001', 'men', 'Abuja', 'Wuse II',
      '42 Aminu Kano Crescent, Wuse II, Abuja', 9.0765, 7.4759,
      '{"mon":{"open":"09:00","close":"21:00","closed":false},"sat":{"open":"09:00","close":"21:00","closed":false}}'::jsonb,
      'active', 'verified', true
    ),
    (
      '11111111-1111-4111-8111-000000000002', v_owner_id, 'Crown & Blade Barbershop',
      '+2348031000002', '+2348031000002', 'men', 'Abuja', 'Wuse II',
      '18 Ademola Adetokunbo Crescent, Wuse II, Abuja', 9.0721, 7.4812,
      '{"mon":{"open":"09:00","close":"20:00","closed":false},"sat":{"open":"09:00","close":"21:00","closed":false}}'::jsonb,
      'active', 'verified', true
    ),
    (
      '11111111-1111-4111-8111-000000000003', v_owner_id, 'Velvet Hairline Studio',
      '+2348031000003', '+2348031000003', 'women', 'Abuja', 'Utako',
      '9 Ekukinam Street, Utako District, Abuja', 9.0672, 7.4465,
      '{"mon":{"open":"09:00","close":"20:00","closed":false},"sat":{"open":"09:00","close":"20:00","closed":false}}'::jsonb,
      'active', 'verified', true
    ),
    (
      '11111111-1111-4111-8111-000000000004', v_owner_id, 'Zainab Luxe Braids',
      '+2348031000004', '+2348031000004', 'women', 'Abuja', 'Maitama',
      '27 Gana Street, Maitama, Abuja', 9.0882, 7.4934,
      '{"mon":{"open":"08:30","close":"20:00","closed":false},"sat":{"open":"08:30","close":"20:30","closed":false}}'::jsonb,
      'active', 'verified', true
    ),
    (
      '11111111-1111-4111-8111-000000000005', v_owner_id, 'Bella Natural & Silk Press',
      '+2348031000005', '+2348031000005', 'women', 'Abuja', 'Garki',
      '14 Samuel Ladoke Akintola Blvd, Garki II, Abuja', 9.0398, 7.4864,
      '{"mon":{"open":"09:00","close":"19:30","closed":false},"sat":{"open":"09:00","close":"20:00","closed":false}}'::jsonb,
      'active', 'verified', true
    ),
    (
      '11111111-1111-4111-8111-000000000006', v_owner_id, 'The Sharp Room',
      '+2348031000006', '+2348031000006', 'men', 'Abuja', 'Gwarinpa',
      '3rd Avenue, Setraco Gate, Gwarinpa, Abuja', 9.1082, 7.4021,
      '{"mon":{"open":"09:00","close":"21:00","closed":false},"sat":{"open":"09:00","close":"21:00","closed":false}}'::jsonb,
      'active', 'verified', true
    )
  on conflict (id) do nothing;

  -- Active Chairs
  insert into public.chairs (id, salon_id, label, stylist_name, is_active, sort_order) values
    ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Chair 1', 'Tunde', true, 0),
    ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000001', 'Chair 2', 'Emeka Jr', true, 1),
    ('22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000002', 'Chair 1', 'Emeka', true, 0),
    ('22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000003', 'Chair 1', 'Zainab', true, 0),
    ('22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-000000000004', 'Chair 1', 'Amina', true, 0),
    ('22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000005', 'Chair 1', 'Sade', true, 0),
    ('22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', 'Chair 1', 'Chinedu', true, 0)
  on conflict (id) do nothing;

  -- Active Services (price_kobo integer, deposit_bps basis points)
  insert into public.services (
    id, salon_id, chair_id, name, category, style_tags, duration_minutes, price_kobo, deposit_bps, walk_in_allowed, sort_order
  ) values
    ('33333333-3333-4333-8333-000000000001', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', 'Low Taper Fade + Sponge Curls', 'Men''s Cut', array['low-taper-fade','sponge-curls','men'], 35, 400000, 3750, true, 0),
    ('33333333-3333-4333-8333-000000000002', '11111111-1111-4111-8111-000000000001', '22222222-2222-4222-8222-000000000001', 'High Skin Fade + Full Beard Sculpt', 'Men''s Cut', array['high-skin-fade','beard-sculpt','men'], 45, 650000, 3846, true, 1),
    ('33333333-3333-4333-8333-000000000003', '11111111-1111-4111-8111-000000000001', null, 'Neat Dreadlock Retwist', 'Locs & Natural', array['dreadlock-retwist','locs','men'], 75, 1200000, 3333, false, 2),
    ('33333333-3333-4333-8333-000000000004', '11111111-1111-4111-8111-000000000002', '22222222-2222-4222-8222-000000000003', 'High Skin Fade + Full Beard Sculpt', 'Men''s Cut', array['high-skin-fade','beard-sculpt','men'], 45, 650000, 3846, true, 0),
    ('33333333-3333-4333-8333-000000000005', '11111111-1111-4111-8111-000000000003', '22222222-2222-4222-8222-000000000004', '13x4 Bone Straight Bob Wig Install', 'Wig Install', array['bone-straight-bob','hd-lace','women'], 90, 2500000, 3200, false, 0),
    ('33333333-3333-4333-8333-000000000006', '11111111-1111-4111-8111-000000000003', '22222222-2222-4222-8222-000000000004', 'Sleek All-Back Cornrows', 'Braids', array['all-back-cornrows','women'], 60, 1000000, 3500, true, 1),
    ('33333333-3333-4333-8333-000000000007', '11111111-1111-4111-8111-000000000004', '22222222-2222-4222-8222-000000000005', 'Waist-Length Boho Knotless', 'Braids', array['boho-knotless','waist-length','women'], 210, 3500000, 2857, false, 0),
    ('33333333-3333-4333-8333-000000000008', '11111111-1111-4111-8111-000000000005', '22222222-2222-4222-8222-000000000006', 'Steam Hydration Silk Press', 'Styling', array['silk-press','hydration','women'], 95, 2200000, 3182, false, 0),
    ('33333333-3333-4333-8333-000000000009', '11111111-1111-4111-8111-000000000006', '22222222-2222-4222-8222-000000000007', 'Neat Dreadlock Retwist', 'Locs & Natural', array['dreadlock-retwist','locs','men'], 75, 1200000, 3333, false, 0)
  on conflict (id) do nothing;
end $$;
