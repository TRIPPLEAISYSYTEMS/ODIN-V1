-- Additive TradingView feature tables for ODIN (Strict RLS enforced per user_id)

CREATE TABLE IF NOT EXISTS public.chart_layouts (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grid_mode TEXT NOT NULL DEFAULT '4',
  sync_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  panes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.chart_layouts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "chart_layouts_select_own"
  ON public.chart_layouts FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "chart_layouts_insert_own"
  ON public.chart_layouts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "chart_layouts_update_own"
  ON public.chart_layouts FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "chart_layouts_delete_own"
  ON public.chart_layouts FOR DELETE
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.custom_scripts (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  formula TEXT NOT NULL,
  is_sub_pane BOOLEAN NOT NULL DEFAULT true,
  color TEXT NOT NULL DEFAULT '#22d3ee',
  default_period INTEGER NOT NULL DEFAULT 14,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.custom_scripts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "custom_scripts_select_own"
  ON public.custom_scripts FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "custom_scripts_insert_own"
  ON public.custom_scripts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "custom_scripts_update_own"
  ON public.custom_scripts FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "custom_scripts_delete_own"
  ON public.custom_scripts FOR DELETE
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.paper_trading_state (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance NUMERIC NOT NULL DEFAULT 100000,
  realized_pnl NUMERIC NOT NULL DEFAULT 0,
  orders JSONB NOT NULL DEFAULT '[]'::jsonb,
  positions JSONB NOT NULL DEFAULT '[]'::jsonb,
  closed_positions JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.paper_trading_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "paper_trading_state_select_own"
  ON public.paper_trading_state FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "paper_trading_state_insert_own"
  ON public.paper_trading_state FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "paper_trading_state_update_own"
  ON public.paper_trading_state FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "paper_trading_state_delete_own"
  ON public.paper_trading_state FOR DELETE
  USING (auth.uid() = user_id);
