// Supabase Edge Function: send-push
// Dispara notificações Web Push (RFC 8291 / VAPID) para celulares Android e iOS (PWA) mesmo com tela bloqueada.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface PushRequestPayload {
  audience?: 'staff' | 'clients';
  eventType?: 'new_loan' | 'new_lead' | 'loan_status' | 'finance_due' | 'machine_settlement' | 'client_rates_update';
  title: string;
  body: string;
  url?: string;
  tag?: string;
  targetRoles?: string[];
  targetUserIds?: string[];
  requireInteraction?: boolean;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contato@cmcred.com.br';

    if (!vapidPublicKey || !vapidPrivateKey) {
      return new Response(
        JSON.stringify({ error: 'VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY não configuradas nos Secrets do Supabase.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const payload: PushRequestPayload = await req.json();
    if (!payload.title || !payload.body) {
      return new Response(
        JSON.stringify({ error: 'Campos title e body são obrigatórios.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const isClientAudience = payload.audience === 'clients';
    const tableName = isClientAudience ? 'client_push_subscriptions' : 'push_subscriptions';

    let query = supabase
      .from(tableName)
      .select('*')
      .eq('is_active', true);

    if (!isClientAudience) {
      if (payload.targetUserIds && payload.targetUserIds.length > 0) {
        query = query.in('user_id', payload.targetUserIds);
      } else if (payload.targetRoles && payload.targetRoles.length > 0) {
        query = query.in('user_role', payload.targetRoles);
      }
    }

    const { data: subscriptions, error: fetchError } = await query;
    if (fetchError) throw fetchError;

    const eventKey = payload.eventType;
    const eligible = isClientAudience
      ? (subscriptions || [])
      : (subscriptions || []).filter((sub: any) => {
          if (!eventKey) return true;
          if (!sub.preferences || typeof sub.preferences !== 'object') return true;
          return sub.preferences[eventKey] !== false;
        });

    const notificationJson = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || (isClientAudience ? '/' : '/admin'),
      tag: payload.tag || `cmcred-${eventKey || 'alert'}`,
      eventType: eventKey || 'general',
      requireInteraction: Boolean(payload.requireInteraction),
      icon: '/icons/icon-192.png?v=2',
      badge: '/icons/badge-96.png?v=2',
    });

    let deliveredCount = 0;
    let failedCount = 0;
    const expiredIds: string[] = [];

    await Promise.allSettled(
      eligible.map(async (sub: any) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            notificationJson,
            { TTL: 60 * 60 * 12 } // 12 horas de entrega garantida caso o celular esteja sem sinal
          );
          deliveredCount += 1;
        } catch (err: any) {
          failedCount += 1;
          const statusCode = err?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            expiredIds.push(sub.id);
          }
        }
      })
    );

    if (expiredIds.length > 0) {
      await supabase
        .from(tableName)
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .in('id', expiredIds);
    }

    await supabase.from('push_notification_logs').insert({
      event_type: eventKey || 'general',
      title: payload.title,
      body: payload.body,
      target_url: payload.url || '/admin',
      recipients_count: eligible.length,
      delivered_count: deliveredCount,
      failed_count: failedCount,
    });

    return new Response(
      JSON.stringify({
        ok: true,
        recipients: eligible.length,
        delivered: deliveredCount,
        failed: failedCount,
        cleanedExpired: expiredIds.length,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Erro interno ao enviar push.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
