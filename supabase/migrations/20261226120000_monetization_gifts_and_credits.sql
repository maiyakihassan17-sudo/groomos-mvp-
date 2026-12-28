-- GroomOS Monetization, Gift/Diaspora Pre-Paid Deposits, AI Credits & Salon SaaS Tiers
-- Additive, idempotent migration aligned with existing core schema and RLS conventions.

-- 1. Attribution & creator referral columns on bookings
alter table public.bookings
  add column if not exists attribution_source text not null default 'marketplace_discovery'
    check (attribution_source in ('direct_link', 'marketplace_discovery')),
  add column if not exists platform_fee_kobo bigint not null default 0 check (platform_fee_kobo >= 0),
  add column if not exists creator_ref text;

-- Ensure webhook_events supports payment reconciliation metadata
alter table public.webhook_events
  add column if not exists event_type text;

-- 2. Gift / Diaspora Pre-Paid Deposit Bookings
create table if not exists public.gift_bookings (
  id uuid primary key default gen_random_uuid(),
  claim_token text not null unique,
  monnify_reference text not null unique,
  salon_id uuid references public.salon_partners(id) on delete set null,
  service_id uuid references public.services(id) on delete set null,
  chair_id uuid references public.chairs(id) on delete set null,
  sender_name text not null,
  recipient_name text not null,
  recipient_phone text,
  gift_note text,
  deposit_kobo bigint not null check (deposit_kobo > 0),
  paid_kobo bigint not null default 0 check (paid_kobo >= 0),
  total_service_kobo bigint not null check (total_service_kobo >= deposit_kobo),
  currency text not null default 'NGN',
  status text not null default 'pending_funding'
    check (status in ('pending_funding', 'funded', 'slot_claimed', 'completed', 'expired', 'refunded')),
  claimed_by uuid references auth.users(id) on delete set null,
  claimed_slot_at timestamptz,
  claimed_booking_id uuid references public.bookings(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_gift_bookings_monnify_ref
  on public.gift_bookings (monnify_reference);
create index if not exists idx_gift_bookings_status
  on public.gift_bookings (status);

alter table public.gift_bookings enable row level security;

drop policy if exists gift_bookings_service_all on public.gift_bookings;
create policy gift_bookings_service_all on public.gift_bookings
  for all using (public.is_privileged_caller())
  with check (public.is_privileged_caller());

drop policy if exists gift_bookings_claimed_select on public.gift_bookings;
create policy gift_bookings_claimed_select on public.gift_bookings
  for select using (auth.uid() = claimed_by);

-- 3. Server-Authoritative AI Lookbook Credit Wallets & Ledger
create table if not exists public.ai_credit_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 2 check (balance >= 0),
  lifetime_granted integer not null default 2 check (lifetime_granted >= 0),
  lifetime_spent integer not null default 0 check (lifetime_spent >= 0),
  updated_at timestamptz not null default now()
);

alter table public.ai_credit_wallets enable row level security;

drop policy if exists ai_credit_wallets_owner_select on public.ai_credit_wallets;
create policy ai_credit_wallets_owner_select on public.ai_credit_wallets
  for select using (auth.uid() = user_id);

drop policy if exists ai_credit_wallets_service_all on public.ai_credit_wallets;
create policy ai_credit_wallets_service_all on public.ai_credit_wallets
  for all using (public.is_privileged_caller())
  with check (public.is_privileged_caller());

create table if not exists public.ai_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta integer not null,
  reason text not null,
  reference text,
  created_at timestamptz not null default now()
);

alter table public.ai_credit_ledger enable row level security;

drop policy if exists ai_credit_ledger_owner_select on public.ai_credit_ledger;
create policy ai_credit_ledger_owner_select on public.ai_credit_ledger
  for select using (auth.uid() = user_id);

drop policy if exists ai_credit_ledger_service_all on public.ai_credit_ledger;
create policy ai_credit_ledger_service_all on public.ai_credit_ledger
  for all using (public.is_privileged_caller())
  with check (public.is_privileged_caller());

-- 4. Whole-Salon SaaS Subscription Tiers (Starter / Growth / Pro)
create table if not exists public.salon_subscriptions (
  salon_id uuid primary key references public.salon_partners(id) on delete cascade,
  tier text not null default 'starter' check (tier in ('starter', 'growth', 'pro')),
  status text not null default 'active' check (status in ('active', 'past_due', 'cancelled')),
  monthly_fee_kobo bigint not null default 0 check (monthly_fee_kobo >= 0),
  ai_menu_imports_remaining integer not null default 2 check (ai_menu_imports_remaining >= 0),
  renews_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.salon_subscriptions enable row level security;

drop policy if exists salon_subscriptions_service_all on public.salon_subscriptions;
create policy salon_subscriptions_service_all on public.salon_subscriptions
  for all using (public.is_privileged_caller())
  with check (public.is_privileged_caller());

-- 5. Atomic Monnify Gift Payment Reconciliation RPC
create or replace function public.reconcile_gift_payment(
  p_payment_reference text,
  p_paid_kobo bigint,
  p_provider_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_gift public.gift_bookings%rowtype;
  v_next_status text;
  v_tolerance_kobo bigint := 100; -- ₦1 tolerance for bank/FX rounding
begin
  select *
    into v_gift
  from public.gift_bookings
  where monnify_reference = p_payment_reference
  for update;

  if not found then
    return jsonb_build_object('applied', false, 'reason', 'NOT_FOUND');
  end if;

  -- Terminal states are immutable
  if v_gift.status in ('completed', 'refunded') then
    return jsonb_build_object(
      'applied', false,
      'reason', 'ALREADY_FINALIZED',
      'status', v_gift.status
    );
  end if;

  if p_provider_status in ('PAID', 'OVERPAID') then
    if p_paid_kobo < (v_gift.deposit_kobo - v_tolerance_kobo) then
      return jsonb_build_object(
        'applied', false,
        'reason', 'UNDERPAID_DEPOSIT',
        'expected_kobo', v_gift.deposit_kobo,
        'received_kobo', p_paid_kobo
      );
    end if;

    v_next_status := case
      when v_gift.claimed_slot_at is not null then 'slot_claimed'
      else 'funded'
    end;

    update public.gift_bookings
       set status = v_next_status,
           paid_kobo = greatest(paid_kobo, p_paid_kobo),
           updated_at = now()
     where id = v_gift.id;

    return jsonb_build_object('applied', true, 'status', v_next_status);
  elsif p_provider_status in ('EXPIRED', 'FAILED') then
    update public.gift_bookings
       set status = case when status = 'slot_claimed' then status else 'expired' end,
           updated_at = now()
     where id = v_gift.id;

    return jsonb_build_object('applied', true, 'status', 'expired');
  elsif p_provider_status in ('REVERSED', 'REFUNDED') then
    update public.gift_bookings
       set status = 'refunded',
           updated_at = now()
     where id = v_gift.id;

    return jsonb_build_object('applied', true, 'status', 'refunded');
  end if;

  return jsonb_build_object('applied', false, 'status', v_gift.status);
end;
$$;

revoke all on function public.reconcile_gift_payment(text, bigint, text) from public, anon, authenticated;
grant execute on function public.reconcile_gift_payment(text, bigint, text) to service_role;
