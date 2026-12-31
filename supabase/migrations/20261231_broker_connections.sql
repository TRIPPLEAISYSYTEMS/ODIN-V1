-- Additive, backward-compatible migration for native Broker & MetaTrader (MT4/MT5) connections
-- Supports LIVE, PROP_FIRM, and DEMO accounts with encrypted credential storage,
-- real account snapshots, and idempotent EA command queuing.

CREATE TABLE IF NOT EXISTS public.broker_connections (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  label TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('OANDA', 'MT5_EA', 'MT4_EA', 'METAAPI', 'CUSTOM_REST')),
  account_mode TEXT NOT NULL CHECK (account_mode IN ('LIVE', 'PROP_FIRM', 'DEMO')),
  broker_name TEXT NOT NULL,
  broker_account_id TEXT NOT NULL DEFAULT '',
  server_name TEXT,
  oanda_environment TEXT CHECK (oanda_environment IN ('practice', 'live')),
  meta_api_region TEXT,
  custom_base_url TEXT,
  execution_enabled BOOLEAN NOT NULL DEFAULT false,
  auto_sync_enabled BOOLEAN NOT NULL DEFAULT true,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'DISCONNECTED' CHECK (status IN ('CONNECTED', 'AWAITING_EA', 'DISCONNECTED', 'ERROR')),
  last_error TEXT,
  credential_ciphertext BYTEA,
  credential_iv BYTEA,
  credential_auth_tag BYTEA,
  credential_last4 TEXT NOT NULL DEFAULT '',
  bridge_token_hash TEXT,
  bridge_token_last4 TEXT,
  last_heartbeat_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_broker_connections_user_account
  ON public.broker_connections (user_id, account_id);

-- Only service_role may read/write encrypted credential columns directly.
REVOKE ALL ON public.broker_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.broker_connections TO service_role;

ALTER TABLE public.broker_connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "No direct authenticated access to broker credential envelopes" ON public.broker_connections
  FOR ALL TO authenticated USING (false AND auth.uid() = user_id) WITH CHECK (false AND auth.uid() = user_id);

-- Safe non-secret metadata view scoped strictly to the authenticated caller.
CREATE OR REPLACE VIEW public.broker_connections_public
  WITH (security_barrier = true)
AS
  SELECT
    id, user_id, account_id, label, platform, account_mode, broker_name,
    broker_account_id, server_name, oanda_environment, meta_api_region,
    custom_base_url, execution_enabled, auto_sync_enabled, currency,
    status, last_error, credential_last4, bridge_token_last4,
    last_heartbeat_at, last_sync_at, created_at, updated_at
  FROM public.broker_connections
  WHERE user_id = auth.uid();

REVOKE ALL ON public.broker_connections_public FROM PUBLIC, anon;
GRANT SELECT ON public.broker_connections_public TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.broker_account_snapshots (
  connection_id TEXT PRIMARY KEY REFERENCES public.broker_connections(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  balance NUMERIC NOT NULL,
  equity NUMERIC NOT NULL,
  margin NUMERIC,
  free_margin NUMERIC,
  currency TEXT NOT NULL DEFAULT 'USD',
  leverage NUMERIC,
  open_positions JSONB NOT NULL DEFAULT '[]'::jsonb,
  recent_deals JSONB NOT NULL DEFAULT '[]'::jsonb,
  server_time_utc TIMESTAMPTZ,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL
);

ALTER TABLE public.broker_account_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own broker snapshots" ON public.broker_account_snapshots
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

GRANT SELECT ON public.broker_account_snapshots TO authenticated;
GRANT ALL ON public.broker_account_snapshots TO service_role;

CREATE TABLE IF NOT EXISTS public.broker_bridge_commands (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES public.broker_connections(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  client_order_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('OPEN', 'CLOSE', 'MODIFY', 'CANCEL')),
  symbol TEXT NOT NULL,
  side TEXT CHECK (side IN ('BUY', 'SELL')),
  order_type TEXT CHECK (order_type IN ('MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT', 'OTHER')),
  quantity NUMERIC,
  unit TEXT CHECK (unit IN ('LOTS', 'CONTRACTS', 'BASE_UNITS')),
  requested_price NUMERIC,
  stop_loss NUMERIC,
  take_profit NUMERIC,
  ticket_id TEXT,
  comment TEXT,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'DISPATCHED', 'EXECUTED', 'REJECTED', 'CANCELLED', 'EXPIRED')),
  broker_order_id TEXT,
  broker_execution_id TEXT,
  fill_price NUMERIC,
  filled_quantity NUMERIC,
  commission NUMERIC,
  swap NUMERIC,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  dispatched_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, client_order_id)
);

CREATE INDEX IF NOT EXISTS idx_broker_bridge_commands_conn_status
  ON public.broker_bridge_commands (connection_id, status, created_at);

ALTER TABLE public.broker_bridge_commands ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own broker bridge commands" ON public.broker_bridge_commands
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

GRANT SELECT ON public.broker_bridge_commands TO authenticated;
GRANT ALL ON public.broker_bridge_commands TO service_role;
