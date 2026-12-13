-- Phase 3: Server-Side Encrypted Secrets Vault
-- Only the server (using SUPABASE_SERVICE_ROLE_KEY) reads/writes ciphertext/iv/auth_tag.
-- Authenticated browser clients may only inspect non-secret metadata via user_secrets_public.

CREATE TABLE IF NOT EXISTS public.user_secrets (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ai', 'marketdata', 'calendar', 'webhook', 'supabase_override')),
  ciphertext BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  last4 TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);

-- Revoke all direct table privileges from anon and authenticated roles; service_role manages secrets.
REVOKE ALL ON public.user_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_secrets TO service_role;

ALTER TABLE public.user_secrets ENABLE ROW LEVEL SECURITY;

-- Restrictive RLS policy: authenticated users can never select or mutate raw ciphertext directly.
CREATE POLICY "Users cannot read raw secret ciphertext directly" ON public.user_secrets
  FOR DELETE TO authenticated USING (false AND auth.uid() = user_id);

-- Public non-secret metadata view scoped strictly to the authenticated caller.
CREATE OR REPLACE VIEW public.user_secrets_public
  WITH (security_barrier = true)
AS
  SELECT user_id, kind, last4, meta, updated_at
  FROM public.user_secrets
  WHERE user_id = auth.uid();

REVOKE ALL ON public.user_secrets_public FROM PUBLIC, anon;
GRANT SELECT ON public.user_secrets_public TO authenticated, service_role;

-- Scrub any plaintext apiKey previously synced into user_settings.ai_config
UPDATE public.user_settings
SET ai_config = ai_config - 'apiKey'
WHERE ai_config ? 'apiKey';
