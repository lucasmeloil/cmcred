import React, { useEffect, useState } from 'react';
import { Download, Smartphone, Share, PlusSquare, X, CheckCircle2, BellRing, Bell } from 'lucide-react';
import { enableClientPushNotifications } from '../lib/pushNotifications';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'cmcred_pwa_install_dismissed_at';

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true
  );
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => isRunningStandalone());
  const [isIOS] = useState<boolean>(() => isIOSDevice());

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const triggerInstall = async (): Promise<'accepted' | 'dismissed' | 'ios_guide' | 'unsupported'> => {
    // Respeita a rota atual: na rota principal (/) instala o site; na rota /admin instala o Painel Admin
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return choice.outcome;
    }
    if (isIOS && !isStandalone) {
      return 'ios_guide';
    }
    return 'unsupported';
  };

  return {
    canInstallNative: Boolean(deferredPrompt),
    isIOS,
    isStandalone,
    canShowInstall: !isStandalone && (Boolean(deferredPrompt) || isIOS),
    triggerInstall,
  };
}

interface InstallAppButtonProps {
  compact?: boolean;
}

export const InstallAppButton: React.FC<InstallAppButtonProps> = ({ compact = false }) => {
  const { canShowInstall, isStandalone, triggerInstall } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = useState(false);

  if (isStandalone || !canShowInstall) return null;

  const handleClick = async () => {
    const result = await triggerInstall();
    if (result === 'ios_guide') {
      setShowIOSModal(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Instalar App CM CRED na tela inicial do celular"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
          background: 'linear-gradient(135deg, #0a0b0e 0%, #1c212c 100%)',
          color: '#facc15',
          border: '1px solid rgba(250, 204, 21, 0.45)',
          borderRadius: '12px',
          padding: compact ? '0.55rem 0.75rem' : '0.6rem 1rem',
          fontSize: '0.8rem',
          fontWeight: 800,
          cursor: 'pointer',
          boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
          whiteSpace: 'nowrap'
        }}
      >
        <Download size={15} />
        {!compact && <span>Instalar App</span>}
      </button>

      {showIOSModal && <IOSInstallGuideModal onClose={() => setShowIOSModal(false)} />}
    </>
  );
};

export const IOSInstallGuideModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div style={{
    position: 'fixed', inset: 0, background: 'rgba(10,11,14,0.75)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    zIndex: 100000, padding: '1rem', backdropFilter: 'blur(6px)'
  }}>
    <div style={{
      background: '#ffffff', borderRadius: '26px', padding: '1.75rem',
      width: '100%', maxWidth: '430px', boxShadow: '0 25px 50px rgba(0,0,0,0.35)'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <img src="/icons/apple-touch-icon-180.png?v=2" alt="CM Cred" style={{ width: '48px', height: '48px', borderRadius: '12px', boxShadow: '0 4px 12px rgba(0,0,0,0.25)' }} />
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0f172a' }}>Instalar CM CRED no iPhone</h3>
            <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>App nativo na Tela de Início (iOS)</span>
          </div>
        </div>
        <button type="button" onClick={onClose} style={{ background: '#f1f5f9', border: 'none', borderRadius: '10px', padding: '0.4rem', cursor: 'pointer', color: '#64748b' }}>
          <X size={18} />
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'flex-start', background: '#f8fafc', padding: '0.9rem', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Share size={17} />
          </div>
          <div style={{ fontSize: '0.85rem', color: '#1e293b', lineHeight: 1.45 }}>
            <strong>1. Toque em Compartilhar</strong> na barra inferior do Safari (ícone de quadrado com seta para cima).
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'flex-start', background: '#f8fafc', padding: '0.9rem', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: '#fffbeb', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <PlusSquare size={17} />
          </div>
          <div style={{ fontSize: '0.85rem', color: '#1e293b', lineHeight: 1.45 }}>
            <strong>2. Toque em "Adicionar à Tela de Início"</strong> e confirme clicando em <strong>Adicionar</strong>.
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', background: '#ecfdf5', padding: '0.85rem', borderRadius: '14px', border: '1px solid #a7f3d0' }}>
          <BellRing size={18} color="#059669" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600, lineHeight: 1.4 }}>
            Após abrir o app pelo ícone da Tela de Início, ative o sino de notificações para receber alertas profissionais na <strong>tela bloqueada do iPhone</strong>!
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        style={{
          width: '100%', background: '#0f172a', color: '#ffffff', border: 'none',
          padding: '0.85rem', borderRadius: '14px', fontWeight: 800, cursor: 'pointer', fontSize: '0.9rem'
        }}
      >
        Entendi
      </button>
    </div>
  </div>
);

export const InstallAppBanner: React.FC = () => {
  const { canShowInstall, isIOS, isStandalone, triggerInstall } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      const ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
      // Mostra novamente após 3 dias se o usuário fechou antes
      return ts > 0 && Date.now() - ts < 3 * 24 * 60 * 60 * 1000;
    } catch {
      return false;
    }
  });
  const [showIOSModal, setShowIOSModal] = useState(false);

  if (isStandalone || !canShowInstall || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
  };

  const handleInstall = async () => {
    const res = await triggerInstall();
    if (res === 'ios_guide') {
      setShowIOSModal(true);
    } else if (res === 'accepted') {
      setDismissed(true);
    }
  };

  return (
    <>
      <div style={{
        margin: '0.75rem 1.5rem 0',
        background: 'linear-gradient(135deg, #0a0b0e 0%, #161922 100%)',
        border: '1px solid rgba(212, 175, 55, 0.45)',
        borderRadius: '18px',
        padding: '0.9rem 1.25rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.85rem',
        boxShadow: '0 10px 25px -5px rgba(0,0,0,0.18)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <img src="/icons/icon-192.png?v=2" alt="App CM Cred" style={{ width: '44px', height: '44px', borderRadius: '12px', border: '1px solid rgba(250,204,21,0.35)', boxShadow: '0 4px 12px rgba(0,0,0,0.3)' }} />
          <div>
            <div style={{ color: '#facc15', fontSize: '0.88rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Smartphone size={15} /> Instale o App CM CRED no seu {isIOS ? 'iPhone' : 'Celular'}
            </div>
            <div style={{ color: '#cbd5e1', fontSize: '0.76rem', fontWeight: 600 }}>
              Acesso em tela cheia pela tela inicial + notificações profissionais mesmo com o telefone bloqueado.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={handleInstall}
            style={{
              background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
              color: '#0a0b0e',
              border: 'none',
              borderRadius: '10px',
              padding: '0.55rem 1rem',
              fontSize: '0.8rem',
              fontWeight: 900,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem'
            }}
          >
            {isIOS ? <CheckCircle2 size={15} /> : <Download size={15} />}
            {isIOS ? 'Ver Como Instalar' : 'Instalar Agora'}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Fechar aviso"
            style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: '8px', color: '#94a3b8', padding: '0.45rem', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {showIOSModal && <IOSInstallGuideModal onClose={() => setShowIOSModal(false)} />}
    </>
  );
};

export const IOSInstallGuideHost: React.FC = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener('cmcred:open-ios-install', handler);
    return () => window.removeEventListener('cmcred:open-ios-install', handler);
  }, []);

  if (!open) return null;
  return <IOSInstallGuideModal onClose={() => setOpen(false)} />;
};

/**
 * Dock público (Clientes na rota principal):
 * Reúne o botão "Instalar App" + "Ativar Notificações" para receber novidades/taxas da CM CRED
 */
export const ClientAppInstallAndNotifyDock: React.FC = () => {
  const { canShowInstall, isStandalone, triggerInstall } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [busyNotify, setBusyNotify] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'default';
    return Notification.permission;
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  // Mantém o botão "Ativar Notificações" sempre visível no mobile (inclusive iPhone Safari antes de instalar) até ser concedido
  const canShowNotify = notifPermission !== 'granted';
  const showInstallBtn = !isStandalone && canShowInstall;

  if (!showInstallBtn && !canShowNotify && !feedback) return null;

  const handleInstallClick = async () => {
    const res = await triggerInstall();
    if (res === 'ios_guide') {
      setShowIOSModal(true);
    }
  };

  const handleEnableClientNotifs = async () => {
    setBusyNotify(true);
    try {
      const res = await enableClientPushNotifications();
      if (res.mode === 'ios_install_required') {
        setShowIOSModal(true);
      } else {
        setFeedback(res.message);
        if (typeof window !== 'undefined' && 'Notification' in window) {
          setNotifPermission(Notification.permission);
        }
        window.setTimeout(() => setFeedback(null), 5000);
      }
    } finally {
      setBusyNotify(false);
    }
  };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
        {feedback && (
          <div style={{
            background: '#0a0b0e',
            color: '#facc15',
            border: '1px solid rgba(250, 204, 21, 0.45)',
            borderRadius: '12px',
            padding: '0.55rem 0.85rem',
            fontSize: '0.75rem',
            fontWeight: 700,
            maxWidth: '280px',
            boxShadow: '0 10px 24px rgba(0,0,0,0.4)'
          }}>
            {feedback}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {showInstallBtn && (
            <button
              type="button"
              onClick={handleInstallClick}
              title="Instalar App CM Cred na tela inicial do celular"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: 'linear-gradient(135deg, #0a0b0e 0%, #1c212c 100%)',
                color: '#facc15',
                border: '1px solid rgba(250, 204, 21, 0.5)',
                borderRadius: '12px',
                padding: '0.62rem 1rem',
                fontSize: '0.8rem',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
                whiteSpace: 'nowrap'
              }}
            >
              <Download size={15} />
              <span>Instalar App</span>
            </button>
          )}

          {canShowNotify && (
            <button
              type="button"
              onClick={handleEnableClientNotifs}
              disabled={busyNotify}
              title="Ativar notificações da CM CRED no seu celular"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                color: '#0a0b0e',
                border: '1px solid rgba(254, 240, 138, 0.7)',
                borderRadius: '12px',
                padding: '0.62rem 1rem',
                fontSize: '0.8rem',
                fontWeight: 900,
                cursor: busyNotify ? 'not-allowed' : 'pointer',
                boxShadow: '0 6px 18px rgba(217,119,6,0.35)',
                whiteSpace: 'nowrap'
              }}
            >
              <Bell size={15} />
              <span>{busyNotify ? 'Ativando...' : 'Ativar Notificações'}</span>
            </button>
          )}
        </div>
      </div>

      {showIOSModal && <IOSInstallGuideModal onClose={() => setShowIOSModal(false)} />}
    </>
  );
};
