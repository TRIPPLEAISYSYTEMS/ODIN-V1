-- ====================================================================
-- ODIN TRADING SYSTEM — EXECUTION, FILLS, COSTS & AUDIT MIGRATION
-- Strictly additive, backward-compatible, idempotent.
-- Preserves all existing trade rows intact with NULL (UNKNOWN) execution
-- fields; never infers fills, sizes, costs, or close times from legacy
-- Entry, UpdatedAt, Status, RealizedR, or PnL_USD columns.
-- ====================================================================

-- 1. Additive execution & timestamp separation columns on public.trades
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS signal_created_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS order_submitted_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS broker_acknowledged_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS order_cancelled_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS order_expired_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS record_updated_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS environment TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS broker_platform TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS order_id TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS broker_execution_id TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS execution_provenance TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS order_state TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS origin_label TEXT;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS execution_costs JSONB;

-- 2. Structured broker orders (1:N per trade when split orders exist)
CREATE TABLE IF NOT EXISTS public.execution_orders (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trade_id TEXT NOT NULL,
  broker_execution_id TEXT,
  environment TEXT NOT NULL CHECK (environment IN ('LIVE', 'DEMO', 'BACKTEST')),
  broker_platform TEXT,
  instrument TEXT NOT NULL,
  order_type TEXT NOT NULL CHECK (order_type IN ('MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT', 'OTHER')),
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  requested_entry NUMERIC(20, 8),
  requested_stop NUMERIC(20, 8),
  requested_target NUMERIC(20, 8),
  requested_quantity NUMERIC(20, 8),
  quantity_unit TEXT CHECK (quantity_unit IN ('LOTS', 'CONTRACTS', 'BASE_UNITS')),
  contract_multiplier NUMERIC(20, 8),
  account_currency TEXT DEFAULT 'USD',
  quote_currency TEXT,
  state TEXT NOT NULL CHECK (state IN (
    'UNVERIFIED', 'UNFILLED', 'PARTIALLY_FILLED', 'FILLED',
    'OPEN', 'CLOSED', 'CANCELLED', 'EXPIRED', 'REJECTED', 'AMBIGUOUS'
  )),
  provenance TEXT NOT NULL CHECK (provenance IN (
    'BROKER_CONFIRMED', 'QUOTE_REPLAY', 'SIMULATED', 'UNVERIFIED', 'LEGACY_IMPORT'
  )),
  origin_label TEXT,
  signal_created_at TIMESTAMPTZ,
  order_submitted_at TIMESTAMPTZ,
  broker_acknowledged_at TIMESTAMPTZ,
  order_cancelled_at TIMESTAMPTZ,
  order_expired_at TIMESTAMPTZ,
  record_updated_at TIMESTAMPTZ DEFAULT now(),
  pending_remaining_qty NUMERIC(20, 8),
  broker_confirmed BOOLEAN NOT NULL DEFAULT false,
  conversion_meta JSONB,
  costs JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  state_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.execution_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own execution orders" ON public.execution_orders;
CREATE POLICY "Users can view their own execution orders" ON public.execution_orders
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own execution orders" ON public.execution_orders;
CREATE POLICY "Users can insert their own execution orders" ON public.execution_orders
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own execution orders" ON public.execution_orders;
CREATE POLICY "Users can update their own execution orders" ON public.execution_orders
  FOR UPDATE USING (auth.uid() = user_id);

-- 3. Individual entry and exit fills (supports partial fills & distinct timestamps)
CREATE TABLE IF NOT EXISTS public.execution_fills (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  trade_id TEXT,
  broker_execution_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('ENTRY', 'EXIT')),
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  price NUMERIC(20, 8) NOT NULL,
  quantity NUMERIC(20, 8) NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('LOTS', 'CONTRACTS', 'BASE_UNITS')),
  executed_at TIMESTAMPTZ NOT NULL,
  quote_bid NUMERIC(20, 8),
  quote_ask NUMERIC(20, 8),
  reference_quote JSONB,
  commission JSONB,
  other_fees JSONB,
  financing_swap JSONB,
  provenance TEXT NOT NULL CHECK (provenance IN (
    'BROKER_CONFIRMED', 'QUOTE_REPLAY', 'SIMULATED', 'UNVERIFIED', 'LEGACY_IMPORT'
  )),
  raw_event_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.execution_fills ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own execution fills" ON public.execution_fills;
CREATE POLICY "Users can view their own execution fills" ON public.execution_fills
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own execution fills" ON public.execution_fills;
CREATE POLICY "Users can insert their own execution fills" ON public.execution_fills
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 4. Append-only raw broker events log (SELECT + INSERT only; no UPDATE/DELETE)
CREATE TABLE IF NOT EXISTS public.raw_broker_events (
  event_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL,
  trade_id TEXT,
  order_id TEXT,
  broker_execution_id TEXT,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  event_timestamp TIMESTAMPTZ,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (user_id, dedupe_key)
);

ALTER TABLE public.raw_broker_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own raw broker events" ON public.raw_broker_events;
CREATE POLICY "Users can view their own raw broker events" ON public.raw_broker_events
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own raw broker events" ON public.raw_broker_events;
CREATE POLICY "Users can insert their own raw broker events" ON public.raw_broker_events
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 5. Append-only journal audit trail for corrections (never silently overwrites history)
CREATE TABLE IF NOT EXISTS public.journal_audit_entries (
  audit_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trade_id TEXT NOT NULL,
  action TEXT NOT NULL,
  field TEXT,
  previous_value JSONB,
  new_value JSONB,
  reason TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.journal_audit_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own audit entries" ON public.journal_audit_entries;
CREATE POLICY "Users can view their own audit entries" ON public.journal_audit_entries
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own audit entries" ON public.journal_audit_entries;
CREATE POLICY "Users can insert their own audit entries" ON public.journal_audit_entries
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 6. Configurable Low/Base/High cost assumption profiles by broker & instrument
CREATE TABLE IF NOT EXISTS public.cost_assumption_profiles (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  broker TEXT NOT NULL DEFAULT '*',
  instrument TEXT NOT NULL DEFAULT '*',
  currency TEXT NOT NULL DEFAULT 'USD',
  commission_per_unit JSONB NOT NULL DEFAULT '{"low":0,"base":0,"high":0}'::jsonb,
  spread_pips JSONB NOT NULL DEFAULT '{"low":0,"base":0,"high":0}'::jsonb,
  slippage_pips JSONB NOT NULL DEFAULT '{"low":0,"base":0,"high":0}'::jsonb,
  swap_per_night_per_unit JSONB NOT NULL DEFAULT '{"low":0,"base":0,"high":0}'::jsonb,
  pip_size NUMERIC(15, 8),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.cost_assumption_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own cost profiles" ON public.cost_assumption_profiles;
CREATE POLICY "Users can view their own cost profiles" ON public.cost_assumption_profiles
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own cost profiles" ON public.cost_assumption_profiles;
CREATE POLICY "Users can insert their own cost profiles" ON public.cost_assumption_profiles
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own cost profiles" ON public.cost_assumption_profiles;
CREATE POLICY "Users can update their own cost profiles" ON public.cost_assumption_profiles
  FOR UPDATE USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own cost profiles" ON public.cost_assumption_profiles;
CREATE POLICY "Users can delete their own cost profiles" ON public.cost_assumption_profiles
  FOR DELETE USING (auth.uid() = user_id);

-- 7. Indexes for fast audit, order, and event lookup
CREATE INDEX IF NOT EXISTS idx_execution_orders_trade_id ON public.execution_orders (user_id, trade_id);
CREATE INDEX IF NOT EXISTS idx_execution_fills_order_id ON public.execution_fills (user_id, order_id);
CREATE INDEX IF NOT EXISTS idx_execution_fills_trade_id ON public.execution_fills (user_id, trade_id);
CREATE INDEX IF NOT EXISTS idx_raw_broker_events_trade_id ON public.raw_broker_events (user_id, trade_id);
CREATE INDEX IF NOT EXISTS idx_journal_audit_entries_trade_id ON public.journal_audit_entries (user_id, trade_id);
