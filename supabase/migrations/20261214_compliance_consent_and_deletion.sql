-- ====================================================================
-- ODIN TRADING SYSTEM — COMPLIANCE, CONSENT & DATA DELETION MIGRATION
-- Adds explicit opt-in consent & minimum-age flags on public.profiles
-- without collecting unnecessary sensitive personal data.
-- ====================================================================

ALTER TABLE IF EXISTS public.profiles
  ADD COLUMN IF NOT EXISTS age_confirmed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS age_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marketing_opt_in BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_updated_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS unsubscribed_at TIMESTAMPTZ;

-- Allow authenticated users to delete their own profile row if triggered via client/self-service
DROP POLICY IF EXISTS "Users can delete their own profile" ON public.profiles;
CREATE POLICY "Users can delete their own profile" ON public.profiles
  FOR DELETE USING (auth.uid() = id);

-- Update handle_new_user() trigger so sign-up metadata maps consent flags cleanly
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  resolved_name TEXT;
  resolved_avatar TEXT;
  resolved_email TEXT;
  resolved_age_confirmed BOOLEAN;
  resolved_marketing_opt_in BOOLEAN;
BEGIN
  resolved_email := COALESCE(new.email, new.raw_user_meta_data->>'email', '');
  resolved_name := COALESCE(
    NULLIF(trim(new.raw_user_meta_data->>'display_name'), ''),
    NULLIF(trim(new.raw_user_meta_data->>'full_name'), ''),
    NULLIF(trim(new.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(resolved_email, '@', 1), ''),
    'Trader'
  );
  resolved_avatar := COALESCE(
    NULLIF(trim(new.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(trim(new.raw_user_meta_data->>'picture'), '')
  );
  resolved_age_confirmed := COALESCE((new.raw_user_meta_data->>'age_confirmed')::boolean, false);
  resolved_marketing_opt_in := COALESCE((new.raw_user_meta_data->>'marketing_opt_in')::boolean, false);

  INSERT INTO public.profiles (
    id,
    email,
    display_name,
    avatar_url,
    age_confirmed,
    age_confirmed_at,
    marketing_opt_in,
    consent_updated_at
  )
  VALUES (
    new.id,
    resolved_email,
    resolved_name,
    resolved_avatar,
    resolved_age_confirmed,
    CASE WHEN resolved_age_confirmed THEN now() ELSE NULL END,
    resolved_marketing_opt_in,
    now()
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        display_name = COALESCE(NULLIF(public.profiles.display_name, ''), EXCLUDED.display_name),
        avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url),
        age_confirmed = public.profiles.age_confirmed OR EXCLUDED.age_confirmed,
        updated_at = now();

  INSERT INTO public.trading_accounts (user_id, account_name, initial_balance, current_balance, default_risk_pct)
  VALUES (new.id, 'Primary Trading Account', 50000.00, 50000.00, 1.00)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (new.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
