-- =========================================================================
-- CM CRED — MIGRAÇÃO SEGURA E ADITIVA (ZERO PERDA DE DADOS)
-- 1. Separação Financeira: Operacional vs. Despesas Internas / Empresa
-- 2. Infraestrutura de Notificações Push (Android & iOS Web Push VAPID)
-- =========================================================================

-- =========================================================================
-- PARTE 1: EVOLUÇÃO RETROCOMPATÍVEL DA TABELA public.finance
-- =========================================================================

ALTER TABLE public.finance
  ADD COLUMN IF NOT EXISTS scope TEXT DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS cost_type TEXT,
  ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'PIX',
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- Constraints seguras (adicionadas apenas se ainda não existirem)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'finance_scope_check'
  ) THEN
    ALTER TABLE public.finance
      ADD CONSTRAINT finance_scope_check CHECK (scope IN ('operational', 'internal'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'finance_cost_type_check'
  ) THEN
    ALTER TABLE public.finance
      ADD CONSTRAINT finance_cost_type_check CHECK (cost_type IS NULL OR cost_type IN ('fixed', 'variable'));
  END IF;
END $$;

-- Classificação segura dos registros EXISTENTES sem alterar valores, datas ou status
UPDATE public.finance
SET scope = CASE
  WHEN loan_id IS NOT NULL THEN 'operational'
  ELSE 'internal'
END
WHERE scope IS NULL OR (loan_id IS NOT NULL AND scope <> 'operational');

UPDATE public.finance
SET paid_at = COALESCE(paid_at, created_at)
WHERE status = 'paid' AND paid_at IS NULL;

-- Índices para consultas rápidas nas novas abas separadas
CREATE INDEX IF NOT EXISTS idx_finance_scope_type_status
  ON public.finance (scope, type, status, due_date DESC);

-- =========================================================================
-- PARTE 2: TABELA DE INSCRIÇÕES PUSH (ANDROID, iOS PWA & DESKTOP)
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email TEXT,
  user_role TEXT DEFAULT 'consultant',
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_os TEXT CHECK (device_os IN ('android', 'ios', 'desktop', 'other')) DEFAULT 'other',
  device_label TEXT,
  user_agent TEXT,
  is_active BOOLEAN DEFAULT TRUE NOT NULL,
  preferences JSONB DEFAULT '{
    "new_loan": true,
    "new_lead": true,
    "loan_status": true,
    "finance_due": true,
    "machine_settlement": true
  }'::jsonb NOT NULL,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  last_seen_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
  ON public.push_subscriptions (user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_role_active
  ON public.push_subscriptions (user_role, is_active);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- =========================================================================
-- PARTE 3: LOG DE ENTREGAS PUSH (AUDITORIA PARA ADMINISTRADORES)
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.push_notification_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_url TEXT DEFAULT '/admin',
  recipients_count INTEGER DEFAULT 0,
  delivered_count INTEGER DEFAULT 0,
  failed_count INTEGER DEFAULT 0,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.push_notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated can view push logs" ON public.push_notification_logs;
CREATE POLICY "Authenticated can view push logs"
  ON public.push_notification_logs
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated can insert push logs" ON public.push_notification_logs;
CREATE POLICY "Authenticated can insert push logs"
  ON public.push_notification_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- =========================================================================
-- PARTE 4: INSCRIÇÕES PUSH DE CLIENTES (SITE PÚBLICO / PROMOÇÕES E TAXAS)
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.client_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_os TEXT CHECK (device_os IN ('android', 'ios', 'desktop', 'other')) DEFAULT 'other',
  user_agent TEXT,
  is_active BOOLEAN DEFAULT TRUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_client_push_subscriptions_active
  ON public.client_push_subscriptions (is_active);

ALTER TABLE public.client_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public clients can subscribe push" ON public.client_push_subscriptions;
CREATE POLICY "Public clients can subscribe push"
  ON public.client_push_subscriptions
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Public clients can refresh own push" ON public.client_push_subscriptions;
CREATE POLICY "Public clients can refresh own push"
  ON public.client_push_subscriptions
  FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);
