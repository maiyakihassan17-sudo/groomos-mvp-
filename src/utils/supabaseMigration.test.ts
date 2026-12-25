import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const coreMigrationPath = path.join(
  root,
  'supabase/migrations/20261223000000_groomos_onboarding_and_catalog.sql'
);
const rpcMigrationPath = path.join(
  root,
  'supabase/migrations/20261223010000_nearby_salons_and_slot_lock_rpc.sql'
);
const seedPath = path.join(root, 'supabase/seed.sql');

const coreSql = fs.readFileSync(coreMigrationPath, 'utf8');
const rpcSql = fs.readFileSync(rpcMigrationPath, 'utf8');
const seedSql = fs.readFileSync(seedPath, 'utf8');

/**
 * Strips SQL comments (-- line and /* block *\/) and single-quoted string
 * literals (handling '' escapes) so structural paren/syntax checks stay exact.
 */
function stripSqlCommentsAndStrings(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    // Line comment
    if (sql[i] === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Single-quoted string literal (handles '' escapes)
    if (sql[i] === "'") {
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      out += "''";
      continue;
    }
    out += sql[i++];
  }
  return out;
}

function assertBalancedSql(name: string, sql: string) {
  const dollarMatches = sql.match(/\$\$/g) ?? [];
  assert.equal(
    dollarMatches.length % 2,
    0,
    `${name}: expected even number of $$ delimiters, found ${dollarMatches.length}`
  );

  const stripped = stripSqlCommentsAndStrings(sql);
  let depth = 0;
  for (let i = 0; i < stripped.length; i++) {
    if (stripped[i] === '(') depth++;
    if (stripped[i] === ')') depth--;
    assert.ok(depth >= 0, `${name}: unmatched closing parenthesis near char ${i}`);
  }
  assert.equal(depth, 0, `${name}: unbalanced parentheses (final depth ${depth})`);
}

describe('Supabase & PostgreSQL DDL migrations', () => {
  it('have balanced dollar-quotes and parentheses across all SQL files', () => {
    assertBalancedSql('core migration', coreSql);
    assertBalancedSql('rpc migration', rpcSql);
    assertBalancedSql('seed.sql', seedSql);
  });

  it('enables required extensions and defines all core tables with RLS', () => {
    for (const ext of ['pgcrypto', 'postgis', 'btree_gist']) {
      assert.match(coreSql, new RegExp(`create extension if not exists ${ext};`, 'i'));
    }

    const tables = [
      'profiles',
      'customer_preferences',
      'salon_partners',
      'chairs',
      'services',
      'bookings',
      'webhook_events',
    ];
    for (const table of tables) {
      assert.match(
        coreSql,
        new RegExp(`create table if not exists public\\.${table}\\b`, 'i'),
        `Missing table public.${table}`
      );
      assert.match(
        coreSql,
        new RegExp(`alter table public\\.${table} enable row level security;`, 'i'),
        `RLS not enabled on public.${table}`
      );
    }
  });

  it('defines PostGIS geography columns, GiST spatial indexes, and slot-locking exclusion constraints', () => {
    const geoColumns = coreSql.match(/geo_point geography\(point, 4326\)/gi) ?? [];
    assert.equal(geoColumns.length, 2, 'Expected PostGIS geography(point, 4326) on customer_preferences and salon_partners');

    assert.match(coreSql, /idx_customer_prefs_geo[\s\S]*?using gist \(geo_point\)/i);
    assert.match(coreSql, /idx_salon_partners_geo[\s\S]*?using gist \(geo_point\)/i);

    assert.match(coreSql, /constraint services_chair_same_salon_fk foreign key \(chair_id, salon_id\)/i);
    assert.match(coreSql, /constraint bookings_chair_same_salon_fk foreign key \(chair_id, salon_id\)/i);
    assert.match(coreSql, /constraint bookings_service_same_salon_fk foreign key \(service_id, salon_id\)/i);

    assert.match(coreSql, /slot_range tstzrange generated always as \(tstzrange\(start_at, end_at, '\[\)'\)\) stored/i);
    assert.match(
      coreSql,
      /constraint bookings_no_chair_overlap exclude using gist \(\s*chair_id with =,\s*slot_range with &&\s*\) where \(status in \('pending_payment', 'confirmed', 'seated'\)\)/i
    );
    assert.match(coreSql, /create unique index if not exists idx_bookings_customer_idempotency_uniq/i);
    assert.match(coreSql, /create index if not exists idx_bookings_chair_slot_gist/i);
  });

  it('guards every RLS policy idempotently with drop policy if exists', () => {
    const policyRegex = /create policy (\w+) on (public\.\w+)/gi;
    const matches = [...coreSql.matchAll(policyRegex)];
    assert.ok(matches.length >= 14, `Expected at least 14 RLS policies, got ${matches.length}`);

    for (const m of matches) {
      const policyName = m[1];
      const tableName = m[2];
      const dropPattern = new RegExp(`drop policy if exists ${policyName} on ${tableName};`, 'i');
      assert.match(
        coreSql.slice(0, m.index),
        dropPattern,
        `Policy ${policyName} on ${tableName} missing preceding drop policy if exists`
      );
    }
    assert.match(coreSql, /create policy webhook_events_deny_all on public\.webhook_events/i);
  });

  it('uses safe privileged-caller checks inside SECURITY DEFINER triggers and RPCs', () => {
    assert.match(coreSql, /create or replace function public\.is_privileged_caller\(\)/i);
    assert.doesNotMatch(
      coreSql,
      /if current_user not in \('postgres', 'service_role'\)/i,
      'Avoid current_user check inside SECURITY DEFINER triggers'
    );
    assert.doesNotMatch(
      rpcSql,
      /current_user not in \('postgres', 'service_role'\)/i,
      'Avoid current_user check inside SECURITY DEFINER RPCs'
    );

    for (const trigger of [
      'trg_profiles_role_guard',
      'trg_customer_prefs_consent',
      'trg_prevent_partner_self_verify',
      'trg_bookings_integrity_state',
    ]) {
      assert.match(coreSql, new RegExp(`create trigger ${trigger}\\b`, 'i'));
    }

    // RPC definitions and explicit grants
    assert.match(rpcSql, /create or replace function public\.nearby_salons\(/i);
    assert.match(rpcSql, /grant execute on function public\.nearby_salons\(.*?\) to anon, authenticated;/i);

    assert.match(rpcSql, /create or replace function public\.lock_booking_slot\(/i);
    assert.match(rpcSql, /when exclusion_violation then/i);
    assert.match(rpcSql, /when unique_violation then/i);
    assert.match(rpcSql, /revoke all on function public\.lock_booking_slot\(.*?\) from public;/i);
    assert.match(rpcSql, /grant execute on function public\.lock_booking_slot\(.*?\) to authenticated;/i);

    assert.match(rpcSql, /create or replace function public\.transition_booking_status\(/i);
    assert.match(rpcSql, /revoke all on function public\.transition_booking_status\(.*?\) from public;/i);
    assert.match(rpcSql, /grant execute on function public\.transition_booking_status\(.*?\) to authenticated;/i);
  });

  it('seeds all 6 Abuja studios, 7 chairs, and 9 cross-tenant-valid services', () => {
    const salonRows = [...seedSql.matchAll(/'(11111111-1111-4111-8111-\d{12})', v_owner_id,/g)];
    assert.equal(salonRows.length, 6, 'Expected 6 Abuja pilot studios in seed.sql');

    const chairRows = [
      ...seedSql.matchAll(/'(22222222-2222-4222-8222-\d{12})', '(11111111-1111-4111-8111-\d{12})'/g),
    ];
    assert.equal(chairRows.length, 7, 'Expected 7 chairs in seed.sql');

    const chairToSalon = new Map(chairRows.map((m) => [m[1], m[2]]));
    const serviceRows = [
      ...seedSql.matchAll(
        /'(33333333-3333-4333-8333-\d{12})', '(11111111-1111-4111-8111-\d{12})', (null|'(22222222-2222-4222-8222-\d{12})')/g
      ),
    ];
    assert.equal(serviceRows.length, 9, 'Expected 9 services in seed.sql');

    for (const [, serviceId, salonId, rawChair] of serviceRows) {
      if (rawChair !== 'null') {
        const chairId = rawChair.slice(1, -1);
        assert.equal(
          chairToSalon.get(chairId),
          salonId,
          `Service ${serviceId} references chair ${chairId} from a different salon`
        );
      }
    }
  });

  it('defines hardened guest_merges table and merge_guest_onboarding RPC aligned with core schema', () => {
    const mergeMigrationPath = path.join(
      root,
      'supabase/migrations/20261225000000_guest_merges_and_rpc.sql'
    );
    const mergeSql = fs.readFileSync(mergeMigrationPath, 'utf8');
    assertBalancedSql('guest merge migration', mergeSql);

    assert.match(mergeSql, /alter table public\.profiles[\s\S]*?add column if not exists location_consent_at timestamptz/i);
    assert.match(mergeSql, /create table if not exists public\.guest_merges\b/i);
    assert.match(mergeSql, /alter table public\.guest_merges enable row level security;/i);
    assert.match(mergeSql, /drop policy if exists guest_merges_owner_select on public\.guest_merges;/i);
    assert.match(mergeSql, /drop policy if exists guest_merges_service_all on public\.guest_merges;/i);
    assert.match(mergeSql, /create or replace function public\.merge_guest_onboarding\(/i);
    assert.match(mergeSql, /security definer/i);
    assert.match(mergeSql, /GUEST_ID_OWNED_BY_OTHER_ACCOUNT/i);
    assert.match(mergeSql, /revoke all on function public\.merge_guest_onboarding\([\s\S]*?\) from public, anon;/i);
    assert.match(mergeSql, /grant execute on function public\.merge_guest_onboarding\([\s\S]*?\) to authenticated, service_role;/i);

    // Ensure atomic claim happens BEFORE salon_partners insert
    const claimIdx = mergeSql.search(/insert into public\.guest_merges/i);
    const salonIdx = mergeSql.search(/insert into public\.salon_partners/i);
    assert.ok(claimIdx > 0 && salonIdx > claimIdx, 'guest_merges claim must execute before salon_partners insert');

    // Aligns with real schema columns (studio_name, address_landmark, lat/lng) instead of stale aliases
    assert.match(mergeSql, /studio_name,\s*contact_phone_e164,\s*whatsapp_phone_e164/i);
    assert.match(mergeSql, /address_landmark,\s*lat,\s*lng/i);
    assert.doesNotMatch(mergeSql, /insert into public\.salon_partners[\s\S]{0,400}geo_point/i);
  });
});
