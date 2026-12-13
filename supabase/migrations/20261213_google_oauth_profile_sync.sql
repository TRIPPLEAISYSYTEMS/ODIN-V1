-- ====================================================================
-- ODIN TRADING SYSTEM — GOOGLE OAUTH & PROFILE SYNC MIGRATION
-- Ensures Google OAuth sign-ups populate display_name and avatar_url,
-- and allows authenticated users to insert/update their own profile row.
-- ====================================================================

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  resolved_name TEXT;
  resolved_avatar TEXT;
  resolved_email TEXT;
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

  INSERT INTO public.profiles (id, email, display_name, avatar_url)
  VALUES (new.id, resolved_email, resolved_name, resolved_avatar)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        display_name = COALESCE(NULLIF(public.profiles.display_name, ''), EXCLUDED.display_name),
        avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url),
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
