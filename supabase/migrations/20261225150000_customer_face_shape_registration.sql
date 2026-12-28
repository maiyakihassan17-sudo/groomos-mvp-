-- Additive migration: persist auto-detected face shape, confidence score (0..1), source, and timestamp on customer_preferences.

alter table if exists public.customer_preferences
  add column if not exists face_shape text
    check (face_shape is null or face_shape in ('Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong')),
  add column if not exists face_confidence numeric(4,3)
    check (face_confidence is null or (face_confidence >= 0 and face_confidence <= 1)),
  add column if not exists face_shape_source text
    check (face_shape_source is null or face_shape_source in ('gemini', 'manual')),
  add column if not exists last_scanned_at timestamptz;

comment on column public.customer_preferences.face_confidence is
  'Normalized detection confidence ratio from 0.000 to 1.000; auto-registered when >= 0.800.';
