-- ====================================================================
-- ODIN TRADING SYSTEM — PHASE 5 SCHEMA ALIGNMENT MIGRATION (ADDITIVE)
-- Re-runnable, idempotent migration (IF NOT EXISTS / DROP ... IF EXISTS).
-- Preserves all existing columns without drops or renames.
-- ====================================================================

-- 1. Drop legacy UUID foreign keys pointing at unsynced or text-keyed app tables
ALTER TABLE IF EXISTS public.trades DROP CONSTRAINT IF EXISTS trades_account_id_fkey;
ALTER TABLE IF EXISTS public.trades DROP CONSTRAINT IF EXISTS trades_strategy_id_fkey;
ALTER TABLE IF EXISTS public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_account_id_fkey;
ALTER TABLE IF EXISTS public.performance_metrics DROP CONSTRAINT IF EXISTS performance_metrics_account_id_fkey;
ALTER TABLE IF EXISTS public.user_settings DROP CONSTRAINT IF EXISTS user_settings_default_account_id_fkey;

-- 2. Align account & strategy ID columns from UUID to TEXT so app IDs ('acc-*', 'strat-*') are valid
ALTER TABLE IF EXISTS public.trades ALTER COLUMN account_id TYPE TEXT USING account_id::text;
ALTER TABLE IF EXISTS public.trades ALTER COLUMN strategy_id TYPE TEXT USING strategy_id::text;
ALTER TABLE IF EXISTS public.journal_entries ALTER COLUMN account_id TYPE TEXT USING account_id::text;
ALTER TABLE IF EXISTS public.performance_metrics ALTER COLUMN account_id TYPE TEXT USING account_id::text;
ALTER TABLE IF EXISTS public.user_settings ALTER COLUMN default_account_id TYPE TEXT USING default_account_id::text;

ALTER TABLE IF EXISTS public.trading_accounts ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.trading_accounts ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE IF EXISTS public.trading_accounts ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

-- 3. Align public.trades CHECK constraints & additive columns
ALTER TABLE IF EXISTS public.trades DROP CONSTRAINT IF EXISTS trades_poi_type_check;
ALTER TABLE IF EXISTS public.trades ADD CONSTRAINT trades_poi_type_check CHECK (
  poi_type IN (
    'Order Block',
    'FVG',
    'IFVG',
    'Flip Zone / Breaker',
    'Supply / Demand Zone',
    'Liquidity Pool'
  )
);

ALTER TABLE IF EXISTS public.trades DROP CONSTRAINT IF EXISTS trades_session_check;
ALTER TABLE IF EXISTS public.trades ADD CONSTRAINT trades_session_check CHECK (
  char_length(trim(session)) > 0
);

ALTER TABLE IF EXISTS public.trades DROP CONSTRAINT IF EXISTS trades_timeframe_ltf_check;
ALTER TABLE IF EXISTS public.trades ADD CONSTRAINT trades_timeframe_ltf_check CHECK (
  timeframe_ltf IN ('1m', '5m', '15m', '30m', '1h', '4h', '1D')
);

ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS custom_rules JSONB DEFAULT '{}'::jsonb;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS gate_overrides JSONB DEFAULT '[]'::jsonb;
ALTER TABLE IF EXISTS public.trades ADD COLUMN IF NOT EXISTS execution_meta JSONB DEFAULT '{}'::jsonb;

-- 4. Align public.trading_accounts additive columns for full multi-account & ledger sync
ALTER TABLE IF EXISTS public.trading_accounts ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'DEMO';
ALTER TABLE IF EXISTS public.trading_accounts ADD COLUMN IF NOT EXISTS strategy_id TEXT;
ALTER TABLE IF EXISTS public.trading_accounts ADD COLUMN IF NOT EXISTS prop_firm_config JSONB;
ALTER TABLE IF EXISTS public.trading_accounts ADD COLUMN IF NOT EXISTS transactions JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 5. Align public.user_settings columns written by settings upsert & Settings UI
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS username TEXT DEFAULT 'TRIPPLE TRADER';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS avatar TEXT DEFAULT '';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS title TEXT DEFAULT 'Institutional Execution Specialist';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS layout_density TEXT DEFAULT 'default';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS glow_bloom BOOLEAN DEFAULT true;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS show_constellations BOOLEAN DEFAULT true;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS active_pairs TEXT[] DEFAULT ARRAY['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD', 'XAU/USD', 'XAG/USD'];
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS session_name TEXT DEFAULT 'London Kill Zone';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS session_start_utc TEXT DEFAULT '06:00';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS session_end_utc TEXT DEFAULT '09:00';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS enable_ny_session BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS ny_session_start_utc TEXT DEFAULT '12:00';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS ny_session_end_utc TEXT DEFAULT '15:00';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS default_risk_percent NUMERIC(5, 2) DEFAULT 1.00;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS max_daily_losses INTEGER DEFAULT 3;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS max_daily_trades INTEGER DEFAULT 5;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS min_confluence_required INTEGER DEFAULT 7;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS primary_timeframe TEXT DEFAULT '15m';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'UTC';
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS rollover_hour_utc INTEGER DEFAULT 0;
ALTER TABLE IF EXISTS public.user_settings ADD COLUMN IF NOT EXISTS ai_config JSONB DEFAULT '{}'::jsonb;

-- 6. Create public.user_instruments with per-user Row Level Security
CREATE TABLE IF NOT EXISTS public.user_instruments (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  display_name TEXT NOT NULL,
  asset_class TEXT NOT NULL CHECK (asset_class IN ('forex', 'metal', 'index', 'crypto', 'commodity', 'other')),
  pip_size NUMERIC(15, 8) NOT NULL,
  decimals INTEGER NOT NULL,
  contract_size NUMERIC(15, 4) NOT NULL,
  quote_currency TEXT NOT NULL,
  default_spread_pips NUMERIC(10, 4) NOT NULL,
  commission_per_lot_usd NUMERIC(10, 4) NOT NULL,
  min_lot NUMERIC(10, 4) NOT NULL,
  max_lot NUMERIC(12, 4) NOT NULL,
  step_lot NUMERIC(10, 4) NOT NULL,
  provider_symbol TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  archived BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);

ALTER TABLE public.user_instruments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own instruments" ON public.user_instruments;
CREATE POLICY "Users can view their own instruments" ON public.user_instruments
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own instruments" ON public.user_instruments;
CREATE POLICY "Users can insert their own instruments" ON public.user_instruments
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own instruments" ON public.user_instruments;
CREATE POLICY "Users can update their own instruments" ON public.user_instruments
  FOR UPDATE USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own instruments" ON public.user_instruments;
CREATE POLICY "Users can delete their own instruments" ON public.user_instruments
  FOR DELETE USING (auth.uid() = user_id);

-- 7. Create public.backtest_runs with per-user Row Level Security
CREATE TABLE IF NOT EXISTS public.backtest_runs (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  strategy_name TEXT NOT NULL,
  symbols TEXT[] NOT NULL DEFAULT '{}',
  date_range JSONB NOT NULL,
  timeframe TEXT NOT NULL,
  sizing_model TEXT NOT NULL,
  sizing_value NUMERIC(15, 6) NOT NULL,
  costs JSONB NOT NULL,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  trades_count INTEGER NOT NULL DEFAULT 0,
  trades JSONB NOT NULL DEFAULT '[]'::jsonb,
  same_bar_ambiguity_count INTEGER NOT NULL DEFAULT 0,
  coverage_override JSONB,
  news_filter JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.backtest_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view their own backtest runs" ON public.backtest_runs;
CREATE POLICY "Users can view their own backtest runs" ON public.backtest_runs
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own backtest runs" ON public.backtest_runs;
CREATE POLICY "Users can insert their own backtest runs" ON public.backtest_runs
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own backtest runs" ON public.backtest_runs;
CREATE POLICY "Users can update their own backtest runs" ON public.backtest_runs
  FOR UPDATE USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete their own backtest runs" ON public.backtest_runs;
CREATE POLICY "Users can delete their own backtest runs" ON public.backtest_runs
  FOR DELETE USING (auth.uid() = user_id);
