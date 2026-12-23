-- ============================================================
-- MIGRATION: Lock down what signed-in users can write
--
-- The row policies decide WHICH rows a user may write, but nothing limited
-- WHICH COLUMNS. A player could call the database directly and set their own
-- points_earned, is_admin or subscription_tier.
--
-- Safe to run more than once.
-- ============================================================

BEGIN;

-- ── Users: only the profile fields people are meant to edit ──
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.users FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, nickname, favorite_club) ON public.users TO authenticated;
GRANT UPDATE (id, nickname, favorite_club) ON public.users TO authenticated;

-- ── Predictions: the scoreline, never the points ──
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.predictions FROM PUBLIC, anon, authenticated;
GRANT INSERT (user_id, fixture_id, predicted_home_score, predicted_away_score, updated_at)
  ON public.predictions TO authenticated;
GRANT UPDATE (user_id, fixture_id, predicted_home_score, predicted_away_score, updated_at)
  ON public.predictions TO authenticated;

-- ── Tables only the server writes to ──
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
  ON public.fixtures, public.gameweeks, public.gameweek_standings
  FROM PUBLIC, anon, authenticated;

-- ── Real scorelines only ──
-- Scoring skips negative scores because -1/-1 marks a missed match. A player
-- entering -1/-1 themselves would dodge the missed-match tiebreaker penalty.
-- RESTRICTIVE means this applies on top of every other policy.
DROP POLICY IF EXISTS "Predicted scores must be real scorelines (insert)" ON public.predictions;
CREATE POLICY "Predicted scores must be real scorelines (insert)" ON public.predictions
AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (predicted_home_score BETWEEN 0 AND 99 AND predicted_away_score BETWEEN 0 AND 99);

DROP POLICY IF EXISTS "Predicted scores must be real scorelines (update)" ON public.predictions;
CREATE POLICY "Predicted scores must be real scorelines (update)" ON public.predictions
AS RESTRICTIVE FOR UPDATE TO authenticated
USING (true)
WITH CHECK (predicted_home_score BETWEEN 0 AND 99 AND predicted_away_score BETWEEN 0 AND 99);

-- ── Functions that run with full database rights ──
-- Anyone on the internet could rewrite the stored standings with this one.
REVOKE EXECUTE ON FUNCTION public.snapshot_gameweek_standings(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.snapshot_gameweek_standings(INTEGER) TO service_role;

ALTER FUNCTION public.snapshot_gameweek_standings(INTEGER) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_leaderboard(TEXT, INTEGER) SET search_path = public, pg_temp;
ALTER FUNCTION public.calculate_user_points() SET search_path = public, pg_temp;

-- delete_user was created in the dashboard and is not in these migrations.
DO $$
BEGIN
  IF to_regprocedure('public.delete_user()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.delete_user() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.delete_user() TO authenticated;
  END IF;
END $$;

COMMIT;
