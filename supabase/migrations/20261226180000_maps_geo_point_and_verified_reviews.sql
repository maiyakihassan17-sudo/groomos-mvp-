-- GroomOS Migration: PostGIS geo_point synchronization & verified studio review guardrails
-- Ensures salon coordinates stay indexed as PostGIS geography points and reviews prevent duplicates.

CREATE EXTENSION IF NOT EXISTS postgis;

ALTER TABLE IF EXISTS public.salon_partners
  ADD COLUMN IF NOT EXISTS geo_point geography(Point, 4326);

CREATE OR REPLACE FUNCTION public.sync_salon_partner_geo_point()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lat IS NOT NULL AND NEW.lng IS NOT NULL
     AND NEW.lat BETWEEN -90 AND 90
     AND NEW.lng BETWEEN -180 AND 180
     AND NOT (ABS(NEW.lat) < 0.0001 AND ABS(NEW.lng) < 0.0001) THEN
    NEW.geo_point := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326)::geography;
  ELSE
    NEW.geo_point := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_salon_partner_geo_point ON public.salon_partners;
CREATE TRIGGER trg_sync_salon_partner_geo_point
  BEFORE INSERT OR UPDATE OF lat, lng ON public.salon_partners
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_salon_partner_geo_point();

CREATE INDEX IF NOT EXISTS idx_salon_partners_geo_point
  ON public.salon_partners USING GIST (geo_point);

-- Verified studio reviews table with booking/gift linkage and duplicate protection
CREATE TABLE IF NOT EXISTS public.studio_reviews (
  id text PRIMARY KEY,
  salon_id text NOT NULL,
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name text NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 60),
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  style_tag text NOT NULL DEFAULT 'Studio Visit',
  comment text NOT NULL CHECK (char_length(comment) BETWEEN 4 AND 320),
  before_note text,
  after_note text,
  verified_booking boolean NOT NULL DEFAULT false,
  verified_via text CHECK (verified_via IN ('booking', 'gift')),
  booking_id text,
  gift_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One verified review per booking or claimed gift slot
CREATE UNIQUE INDEX IF NOT EXISTS uq_studio_reviews_booking_id
  ON public.studio_reviews (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_studio_reviews_gift_id
  ON public.studio_reviews (gift_id)
  WHERE gift_id IS NOT NULL;

ALTER TABLE public.studio_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS studio_reviews_public_read ON public.studio_reviews;
CREATE POLICY studio_reviews_public_read
  ON public.studio_reviews FOR SELECT
  USING (true);

DROP POLICY IF EXISTS studio_reviews_verified_insert ON public.studio_reviews;
CREATE POLICY studio_reviews_verified_insert
  ON public.studio_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND verified_booking = true
    AND (booking_id IS NOT NULL OR gift_id IS NOT NULL)
  );
