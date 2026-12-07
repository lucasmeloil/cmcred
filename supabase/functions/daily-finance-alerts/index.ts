// Supabase Edge Function: daily-finance-alerts
// Executada diariamente às 08:00 (Horário de Brasília) via Supabase Cron / pg_cron
// Envia resumo executivo de Despesas Internas vencendo hoje, contas atrasadas e Contas a Receber.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function formatBRL(val: number): string {
  return (Number(val) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getBrasiliaDateYMD(): string {
  const now = new Date();
  const brTime = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return brTime.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const todayYMD = getBrasiliaDateYMD();

    const { data: pendingEntries, error } = await supabase
      .from('finance')
      .select('id, description, amount, due_date, type, status, scope, loan_id, category')
      .neq('status', 'paid');

    if (error) throw error;

    const entries = pendingEntries || [];

    const resolveScope = (item: any) => {
      if (item.scope === 'operational' || item.scope === 'internal') return item.scope;
      return item.loan_id ? 'operational' : 'internal';
    };

    const internalExpensesDueToday = entries.filter(
      (e: any) => e.type === 'payable' && resolveScope(e) === 'internal' && String(e.due_date || '').slice(0, 10) === todayYMD
    );
    const internalExpensesOverdue = entries.filter(
      (e: any) => e.type === 'payable' && resolveScope(e) === 'internal' && String(e.due_date || '').slice(0, 10) < todayYMD
    );
    const receivablesToday = entries.filter(
      (e: any) => e.type === 'receivable' && String(e.due_date || '').slice(0, 10) <= todayYMD
    );

    const sum = (list: any[]) => Number(list.reduce((acc, i) => acc + (Number(i.amount) || 0), 0).toFixed(2));
    const notificationsToSend: Array<{ eventType: string; title: string; body: string; url: string; tag: string }> = [];

    if (internalExpensesDueToday.length > 0 || receivablesToday.length > 0) {
      const parts: string[] = [];
      if (internalExpensesDueToday.length > 0) {
        parts.push(`${internalExpensesDueToday.length} despesa(s) interna(s) hoje (R$ ${formatBRL(sum(internalExpensesDueToday))})`);
      }
      if (receivablesToday.length > 0) {
        parts.push(`${receivablesToday.length} conta(s) a receber (R$ ${formatBRL(sum(receivablesToday))})`);
      }

      notificationsToSend.push({
        eventType: 'finance_due',
        title: 'CM CRED • Agenda Financeira do Dia',
        body: parts.join(' • ') + '. Toque para conferir.',
        url: '/admin#financeiro',
        tag: `daily-finance-${todayYMD}`,
      });
    }

    if (internalExpensesOverdue.length > 0) {
      notificationsToSend.push({
        eventType: 'finance_due',
        title: 'CM CRED • Alerta de Despesas em Atraso',
        body: `Existem ${internalExpensesOverdue.length} despesa(s) interna(s) vencida(s) somando R$ ${formatBRL(sum(internalExpensesOverdue))}.`,
        url: '/admin#financeiro',
        tag: `overdue-finance-${todayYMD}`,
      });
    }

    const results = [];
    for (const notif of notificationsToSend) {
      const res = await fetch(`${supabaseUrl}/functions/v1/send-push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify({
          ...notif,
          targetRoles: ['admin', 'manager'],
          requireInteraction: true,
        }),
      });
      results.push(await res.json());
    }

    return new Response(
      JSON.stringify({
        ok: true,
        date: todayYMD,
        dispatched: notificationsToSend.length,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Erro ao executar alertas financeiros diários.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
