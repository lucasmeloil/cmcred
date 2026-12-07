/**
 * pushNotifications.ts — CM CRED
 * Gerenciamento completo de Service Worker, Web Push (VAPID) para Android & iOS PWA
 * e disparo de notificações profissionais na tela bloqueada.
 */

import { supabase } from './supabase';

export interface PushPreferences {
  new_loan: boolean;
  new_lead: boolean;
  loan_status: boolean;
  finance_due: boolean;
  machine_settlement: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  new_loan: true,
  new_lead: true,
  loan_status: true,
  finance_due: true,
  machine_settlement: true,
};

export interface PushEnvironmentStatus {
  supported: boolean;
  isStandalone: boolean;
  isIOS: boolean;
  needsIOSInstall: boolean;
  permission: NotificationPermission | 'unsupported';
  hasVapidKey: boolean;
  isSubscribed: boolean;
}

function getVapidPublicKey(): string {
  return (
    (import.meta as any).env?.VITE_VAPID_PUBLIC_KEY ||
    (typeof process !== 'undefined' ? (process.env as any)?.VITE_VAPID_PUBLIC_KEY : '') ||
    ''
  ).trim();
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectDeviceOS(): 'android' | 'ios' | 'desktop' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  if (/Android/i.test(ua)) return 'android';
  if (/Windows|Macintosh|Linux/i.test(ua)) return 'desktop';
  return 'other';
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true
  );
}

/**
 * Registra o Service Worker corporativo (/sw.js) de forma segura e silenciosa
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch (err) {
    console.warn('[CM CRED PWA] Falha ao registrar Service Worker:', err);
    return null;
  }
}

/**
 * Inspeciona o status atual do ambiente Push no dispositivo
 */
export async function getPushEnvironmentStatus(): Promise<PushEnvironmentStatus> {
  const os = detectDeviceOS();
  const isIOS = os === 'ios';
  const isStandalone = isStandaloneMode();
  const needsIOSInstall = isIOS && !isStandalone;
  const hasVapidKey = Boolean(getVapidPublicKey());

  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'Notification' in window;

  if (!supported) {
    return {
      supported: false,
      isStandalone,
      isIOS,
      needsIOSInstall,
      permission: 'unsupported',
      hasVapidKey,
      isSubscribed: false,
    };
  }

  let isSubscribed = false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg && 'pushManager' in reg) {
      const sub = await reg.pushManager.getSubscription();
      isSubscribed = Boolean(sub);
    }
  } catch {}

  return {
    supported: true,
    isStandalone,
    isIOS,
    needsIOSInstall,
    permission: Notification.permission,
    hasVapidKey,
    isSubscribed,
  };
}

/**
 * Ativa notificações no dispositivo e grava a inscrição criptografada no Supabase
 */
export async function enableDevicePushNotifications(params: {
  userId: string;
  userEmail?: string;
  userRole?: string;
  preferences?: PushPreferences;
}): Promise<{ success: boolean; mode: 'webpush' | 'local_sw' | 'blocked' | 'ios_install_required'; message: string }> {
  const os = detectDeviceOS();
  if (os === 'ios' && !isStandaloneMode()) {
    return {
      success: false,
      mode: 'ios_install_required',
      message: 'No iPhone/iPad, instale primeiro o app CM CRED na Tela de Início (Compartilhar → Adicionar à Tela de Início) e abra pelo ícone para ativar notificações na tela bloqueada.',
    };
  }

  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return {
      success: false,
      mode: 'blocked',
      message: 'Este navegador não suporta notificações push.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      success: false,
      mode: 'blocked',
      message: 'Permissão de notificação bloqueada no navegador. Libere nas configurações do aparelho/site.',
    };
  }

  const reg = (await navigator.serviceWorker.getRegistration('/')) || (await registerServiceWorker());
  if (!reg) {
    return {
      success: false,
      mode: 'blocked',
      message: 'Service Worker indisponível neste ambiente.',
    };
  }

  const vapidPublicKey = getVapidPublicKey();
  if (!vapidPublicKey || !('pushManager' in reg)) {
    return {
      success: true,
      mode: 'local_sw',
      message: 'Notificações locais ativadas! Configure VITE_VAPID_PUBLIC_KEY e as Edge Functions no Supabase para push em segundo plano com o app fechado.',
    };
  }

  try {
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const subJson = subscription.toJSON();
    const p256dh = subJson.keys?.p256dh || '';
    const auth = subJson.keys?.auth || '';

    if (!subJson.endpoint || !p256dh || !auth) {
      throw new Error('Chaves de criptografia Web Push indisponíveis no dispositivo.');
    }

    const deviceLabel =
      os === 'ios' ? 'iPhone / iPad (PWA)' : os === 'android' ? 'Android (App CM CRED)' : 'Computador';

    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: params.userId,
        user_email: params.userEmail || null,
        user_role: params.userRole || 'consultant',
        endpoint: subJson.endpoint,
        p256dh,
        auth,
        device_os: os,
        device_label: deviceLabel,
        user_agent: navigator.userAgent.slice(0, 240),
        is_active: true,
        preferences: params.preferences || DEFAULT_PUSH_PREFERENCES,
        updated_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' }
    );

    if (error) {
      console.warn('[CM CRED Push] Aviso ao salvar inscrição no Supabase:', error.message);
      return {
        success: true,
        mode: 'local_sw',
        message: 'Permissão concedida no aparelho. Execute a migração SQL no Supabase para persistir a inscrição push.',
      };
    }

    return {
      success: true,
      mode: 'webpush',
      message: 'Notificações Push ativadas! Você receberá alertas CM CRED mesmo com a tela bloqueada.',
    };
  } catch (err: any) {
    console.error('[CM CRED Push] Erro ao inscrever dispositivo:', err);
    return {
      success: false,
      mode: 'blocked',
      message: err?.message || 'Não foi possível concluir a inscrição push.',
    };
  }
}

/**
 * Desativa notificações push neste dispositivo
 */
export async function disableDevicePushNotifications(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg || !('pushManager' in reg)) return;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      await supabase.from('push_subscriptions').update({ is_active: false }).eq('endpoint', endpoint);
    }
  } catch (err) {
    console.warn('[CM CRED Push] Erro ao desativar push:', err);
  }
}

/**
 * Atualiza preferências de alertas deste dispositivo no Supabase
 */
export async function updateDevicePushPreferences(preferences: PushPreferences): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg && 'pushManager' in reg ? await reg.pushManager.getSubscription() : null;
    if (!sub) return;
    await supabase
      .from('push_subscriptions')
      .update({ preferences, updated_at: new Date().toISOString() })
      .eq('endpoint', sub.endpoint);
  } catch (err) {
    console.warn('[CM CRED Push] Erro ao atualizar preferências:', err);
  }
}

/**
 * Exibe uma notificação corporativa via Service Worker (funciona na tela bloqueada!)
 */
export async function showProfessionalLocalNotification(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return false;
    }
    const reg = (await navigator.serviceWorker.getRegistration('/')) || (await registerServiceWorker());
    if (reg && 'showNotification' in reg) {
      await reg.showNotification(payload.title, {
        body: payload.body,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: payload.tag || 'cmcred-test',
        vibrate: [180, 70, 180],
        data: { url: payload.url || '/admin#financeiro' },
      } as NotificationOptions);
      return true;
    }
    new Notification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192.png',
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Ativa notificações push para CLIENTES no site público (sem exigir login)
 * Exibe imediatamente a notificação oficial da CM CRED e registra inscrição Web Push quando VAPID estiver ativo.
 */
export async function enableClientPushNotifications(): Promise<{
  success: boolean;
  mode: 'webpush' | 'local_sw' | 'blocked' | 'ios_install_required';
  message: string;
}> {
  const os = detectDeviceOS();
  if (os === 'ios' && !isStandaloneMode()) {
    return {
      success: false,
      mode: 'ios_install_required',
      message:
        'No iPhone/iPad, toque em Compartilhar → Adicionar à Tela de Início primeiro e abra pelo ícone CM Cred para ativar as notificações.',
    };
  }

  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return {
      success: false,
      mode: 'blocked',
      message: 'Este navegador não suporta notificações push.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      success: false,
      mode: 'blocked',
      message: 'Permissão de notificação bloqueada no navegador. Libere nas configurações do aparelho.',
    };
  }

  const reg = (await navigator.serviceWorker.getRegistration('/')) || (await registerServiceWorker());
  const vapidPublicKey = getVapidPublicKey();

  let registeredWebPush = false;
  if (reg && vapidPublicKey && 'pushManager' in reg) {
    try {
      let subscription = await reg.pushManager.getSubscription();
      if (!subscription) {
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }
      const subJson = subscription.toJSON();
      const p256dh = subJson.keys?.p256dh || '';
      const auth = subJson.keys?.auth || '';
      if (subJson.endpoint && p256dh && auth) {
        const { error } = await supabase.from('client_push_subscriptions').upsert(
          {
            endpoint: subJson.endpoint,
            p256dh,
            auth,
            device_os: os,
            user_agent: navigator.userAgent.slice(0, 240),
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'endpoint' }
        );
        if (!error) registeredWebPush = true;
      }
    } catch (err) {
      console.warn('[CM CRED Client Push] Fallback local:', err);
    }
  }

  await showProfessionalLocalNotification({
    title: 'CM CRED • Notificações Ativadas',
    body: 'Venha fazer seu empréstimo com a CM CRED, a melhor de Lagarto e região!',
    url: '/',
    tag: 'cmcred-client-welcome',
  });

  return {
    success: true,
    mode: registeredWebPush ? 'webpush' : 'local_sw',
    message: 'Notificações ativadas! Você receberá avisos especiais da CM CRED.',
  };
}

/**
 * Dispara notificação promocional / atualização de taxas para todos os CLIENTES inscritos
 */
export async function sendClientPromoPush(payload?: {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}): Promise<void> {
  try {
    await supabase.functions.invoke('send-push', {
      body: {
        audience: 'clients',
        eventType: 'client_rates_update',
        title: payload?.title || 'CM CRED • Novas Taxas Disponíveis!',
        body: payload?.body || 'Venha fazer seu empréstimo com a CM CRED, a melhor de Lagarto e região!',
        url: payload?.url || '/',
        tag: payload?.tag || 'cmcred-client-rates',
      },
    });
  } catch {
    // Silencioso no cliente para não interromper o salvamento das taxas
  }
}

/**
 * Dispara push em segundo plano via Edge Function do Supabase (para celulares bloqueados da equipe)
 */
export async function sendBackgroundPushAlert(payload: {
  eventType: keyof PushPreferences;
  title: string;
  body: string;
  url?: string;
  targetRoles?: string[];
  targetUserIds?: string[];
  tag?: string;
}): Promise<void> {
  try {
    await supabase.functions.invoke('send-push', {
      body: payload,
    });
  } catch {
    // Silencioso no cliente: se a Edge Function ainda não foi publicada, não atrapalha o fluxo operacional
  }
}
