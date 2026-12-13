-- ====================================================================
-- ODIN TRADING SYSTEM — SUPABASE POSTGRESQL SCHEMA MIGRATION
-- Includes 3NF relational tables, Row Level Security (RLS) policies,
-- foreign keys, triggers for automated profile creation, and indexes.
-- ====================================================================

-- 1. PROFILES (Extends Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'trader',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. TRADING ACCOUNTS (Supports multiple accounts: Personal, Funded/Prop, etc.)
CREATE TABLE IF NOT EXISTS public.trading_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_name TEXT NOT NULL,
  broker TEXT,
  initial_balance NUMERIC(15, 2) NOT NULL DEFAULT 50000.00,
  current_balance NUMERIC(15, 2) NOT NULL DEFAULT 50000.00,
  currency TEXT NOT NULL DEFAULT 'USD',
  default_risk_pct NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. STRATEGIES (Playbooks & ICT/SMC Rulesets)
CREATE TABLE IF NOT EXISTS public.strategies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  min_risk_reward NUMERIC(4, 2) DEFAULT 2.0,
  max_daily_losses INTEGER DEFAULT 3,
  max_daily_trades INTEGER DEFAULT 5,
  rules_checklist JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 4. BACKTEST RESULTS (Stores simulations & AI evaluations)
CREATE TABLE IF NOT EXISTS public.backtest_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  strategy_title TEXT NOT NULL,
  strategy_prompt TEXT NOT NULL,
  selected_markets TEXT[] NOT NULL,
  selected_timeframe TEXT NOT NULL,
  narrative_feedback TEXT NOT NULL,
  edge_assessment JSONB NOT NULL,
  projected_stats JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. TRADES (Core execution logs with high precision decimal arithmetic)
CREATE TABLE IF NOT EXISTS public.trades (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID REFERENCES public.trading_accounts(id) ON DELETE CASCADE,
  strategy_id UUID REFERENCES public.strategies(id) ON DELETE SET NULL,
  backtest_result_id UUID REFERENCES public.backtest_results(id) ON DELETE SET NULL,
  
  -- Setup categorization
  pair TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('BUY', 'SELL')),
  date DATE NOT NULL,
  time_utc TEXT NOT NULL,
  session TEXT NOT NULL CHECK (session IN (
    'London Kill Zone', 'New York Kill Zone', 'Asian Session', 'London Close', 'Out of Kill Zone'
  )),
  htf_bias TEXT NOT NULL CHECK (htf_bias IN ('Bullish', 'Bearish')),
  zone TEXT NOT NULL CHECK (zone IN ('Discount', 'Premium')),
  poi_type TEXT NOT NULL CHECK (poi_type IN (
    'Order Block', 'FVG', 'IFVG', 'Flip Zone / Breaker', 'Supply / Demand Zone'
  )),
  
  -- Timeframes
  timeframe_ltf TEXT NOT NULL CHECK (timeframe_ltf IN ('1m', '5m')),
  timeframe_mtf TEXT NOT NULL CHECK (timeframe_mtf IN ('15m', '1h')),
  timeframe_htf TEXT NOT NULL DEFAULT '4h',
  
  -- Price levels
  entry_price NUMERIC(15, 5) NOT NULL,
  stop_loss_price NUMERIC(15, 5) NOT NULL,
  take_profit_price NUMERIC(15, 5) NOT NULL,
  exit_price NUMERIC(15, 5),
  
  -- Risk & Outcome
  risk_percentage NUMERIC(5, 2) NOT NULL DEFAULT 1.0,
  risk_amount_usd NUMERIC(15, 2) NOT NULL,
  projected_rr NUMERIC(6, 2) NOT NULL,
  realized_r NUMERIC(6, 2),
  pnl_usd NUMERIC(15, 2),
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'WIN', 'LOSS', 'BREAKEVEN')),
  
  -- Rules adherence
  confluence_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  rule_compliance_score INTEGER NOT NULL DEFAULT 0 CHECK (rule_compliance_score BETWEEN 0 AND 10),
  is_backtest BOOLEAN NOT NULL DEFAULT false,
  
  -- Media & Qualitative reflection
  screenshots JSONB DEFAULT '[]'::jsonb,
  mindset TEXT DEFAULT 'Calm & Objective',
  notes TEXT,
  lessons_learned TEXT,
  tags TEXT[] DEFAULT '{}',
  
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 6. JOURNAL ENTRIES (Daily session reflections & notes)
CREATE TABLE IF NOT EXISTS public.journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID REFERENCES public.trading_accounts(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  session_notes TEXT,
  emotional_rating INTEGER CHECK (emotional_rating BETWEEN 1 AND 10),
  rule_adherence_notes TEXT,
  daily_net_r NUMERIC(6, 2) DEFAULT 0.00,
  daily_pnl_usd NUMERIC(15, 2) DEFAULT 0.00,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 7. PERFORMANCE METRICS (Cached deterministic quantitative snapshots)
CREATE TABLE IF NOT EXISTS public.performance_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.trading_accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  calculated_at TIMESTAMPTZ DEFAULT now(),
  total_trades INTEGER NOT NULL,
  win_count INTEGER NOT NULL,
  loss_count INTEGER NOT NULL,
  be_count INTEGER NOT NULL,
  open_count INTEGER NOT NULL,
  win_rate NUMERIC(5, 2) NOT NULL,
  net_r NUMERIC(8, 2) NOT NULL,
  net_pnl_usd NUMERIC(15, 2) NOT NULL,
  profit_factor NUMERIC(6, 2) NOT NULL,
  expectancy_r NUMERIC(6, 2) NOT NULL,
  max_drawdown_r NUMERIC(6, 2) NOT NULL,
  max_drawdown_percent NUMERIC(5, 2) NOT NULL,
  rule_compliance_rate NUMERIC(5, 2) NOT NULL
);

-- 8. AI REVIEWS (Model-generated post-trade reviews)
CREATE TABLE IF NOT EXISTS public.ai_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id TEXT NOT NULL REFERENCES public.trades(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  critique_text TEXT NOT NULL,
  rule_violations TEXT[] DEFAULT '{}',
  recommendations TEXT[] DEFAULT '{}',
  model_used TEXT NOT NULL DEFAULT 'gemini-3.8-flash',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. USER SETTINGS
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  custom_pairs TEXT[] DEFAULT ARRAY['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD', 'XAU/USD', 'XAG/USD'],
  default_account_id UUID REFERENCES public.trading_accounts(id) ON DELETE SET NULL,
  theme TEXT DEFAULT 'dark_infinity',
  news_blackout_alerts BOOLEAN DEFAULT true,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ====================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Ensures users can only view, insert, update, or delete their own data
-- ====================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backtest_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.performance_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
CREATE POLICY "Users can view their own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update their own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- Trading Accounts Policies
CREATE POLICY "Users can view their own accounts" ON public.trading_accounts
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own accounts" ON public.trading_accounts
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own accounts" ON public.trading_accounts
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own accounts" ON public.trading_accounts
  FOR DELETE USING (auth.uid() = user_id);

-- Strategies Policies
CREATE POLICY "Users can view their own strategies" ON public.strategies
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own strategies" ON public.strategies
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own strategies" ON public.strategies
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own strategies" ON public.strategies
  FOR DELETE USING (auth.uid() = user_id);

-- Backtest Results Policies
CREATE POLICY "Users can view their own backtests" ON public.backtest_results
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own backtests" ON public.backtest_results
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own backtests" ON public.backtest_results
  FOR DELETE USING (auth.uid() = user_id);

-- Trades Policies
CREATE POLICY "Users can view their own trades" ON public.trades
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own trades" ON public.trades
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own trades" ON public.trades
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own trades" ON public.trades
  FOR DELETE USING (auth.uid() = user_id);

-- Journal Entries Policies
CREATE POLICY "Users can view their own journal entries" ON public.journal_entries
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own journal entries" ON public.journal_entries
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own journal entries" ON public.journal_entries
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own journal entries" ON public.journal_entries
  FOR DELETE USING (auth.uid() = user_id);

-- Performance Metrics Policies
CREATE POLICY "Users can view their own metrics" ON public.performance_metrics
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert/update their own metrics" ON public.performance_metrics
  FOR ALL USING (auth.uid() = user_id);

-- AI Reviews Policies
CREATE POLICY "Users can view their own AI reviews" ON public.ai_reviews
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own AI reviews" ON public.ai_reviews
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- User Settings Policies
CREATE POLICY "Users can view their own settings" ON public.user_settings
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert/update their own settings" ON public.user_settings
  FOR ALL USING (auth.uid() = user_id);

-- ====================================================================
-- AUTOMATED PROFILE & DEFAULT ACCOUNT TRIGGER ON SIGNUP
-- ====================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  -- Insert profile
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (new.id, new.email, COALESCE(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)));

  -- Insert default trading account ($50,000)
  INSERT INTO public.trading_accounts (user_id, account_name, initial_balance, current_balance, default_risk_pct)
  VALUES (new.id, 'Primary Trading Account', 50000.00, 50000.00, 1.00);

  -- Insert user settings
  INSERT INTO public.user_settings (user_id)
  VALUES (new.id);

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if exists and recreate
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Performance indexes for rapid filtering
CREATE INDEX IF NOT EXISTS idx_trades_user_account ON public.trades(user_id, account_id);
CREATE INDEX IF NOT EXISTS idx_trades_date ON public.trades(date DESC);
CREATE INDEX IF NOT EXISTS idx_trades_pair ON public.trades(pair);
CREATE INDEX IF NOT EXISTS idx_trades_status ON public.trades(status);
