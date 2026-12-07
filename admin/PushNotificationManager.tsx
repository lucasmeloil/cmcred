import React, { useEffect, useState, useCallback } from 'react';
import { BellRing, BellOff, Smartphone, CheckCircle2, AlertTriangle, Send, X, ShieldCheck } from 'lucide-react';
import { useAuth } from './AuthContext';
import {
  DEFAULT_PUSH_PREFERENCES,
  disableDevicePushNotifications,
  enableDevicePushNotifications,
  getPushEnvironmentStatus,
  showProfessionalLocalNotification,
  updateDevicePushPreferences,
  type PushEnvironmentStatus,
  type PushPreferences,
} from '../lib/pushNotifications';
import { IOSInstallGuideModal } from './InstallAppPrompt';

const PREFS_STORAGE_KEY = 'cmcred_push_prefs';

interface PushSettingsModalProps {
  onClose: () => void;
}

export const PushSettingsModal: React.FC<PushSettingsModalProps> = ({ onClose }) => {
  const { currentUser, addNotification } = useAuth();
  const [envStatus, setEnvStatus] = useState<PushEnvironmentStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [testingCountdown, setTestingCountdown] = useState<number | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [prefs, setPrefs] = useState<PushPreferences>(() => {
    try {
      const saved = localStorage.getItem(PREFS_STORAGE_KEY);
      if (saved) return { ...DEFAULT_PUSH_PREFERENCES, ...JSON.parse(saved) };
    } catch {}
    return DEFAULT_PUSH_PREFERENCES;
  });

  const refreshStatus = useCallback(async () => {
    const status = await getPushEnvironmentStatus();
    setEnvStatus(status);
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handleEnable = async () => {
    if (!currentUser?.id) return;
    setBusy(true);
    try {
      const res = await enableDevicePushNotifications({
        userId: currentUser.id,
        userEmail: currentUser.email,
        userRole: currentUser.perfil,
        preferences: prefs,
      });

      if (res.mode === 'ios_install_required') {
        setShowIOSGuide(true);
      } else {
        addNotification(res.message, res.success ? 'sucesso' : 'alerta');
      }
      await refreshStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      await disableDevicePushNotifications();
      addNotification('Notificações push desativadas neste dispositivo.', 'info');
      await refreshStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePref = async (key: keyof PushPreferences) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try { localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next)); } catch {}
    await updateDevicePushPreferences(next);
  };

  const handleTestNotification = () => {
    if (testingCountdown !== null) return;
    setTestingCountdown(5);
    addNotification('Bloqueie a tela do celular agora! Notificação de teste será enviada em 5 segundos.', 'info');

    let left = 5;
    const interval = window.setInterval(async () => {
      left -= 1;
      if (left > 0) {
        setTestingCountdown(left);
      } else {
        window.clearInterval(interval);
        setTestingCountdown(null);
        const ok = await showProfessionalLocalNotification({
          title: 'CM CRED • Alerta Profissional Ativo',
          body: 'Suas notificações de operações, contas a pagar e recebíveis estão funcionando na tela bloqueada!',
          url: '/admin#financeiro',
          tag: 'cmcred-test-lockscreen',
        });
        if (!ok) {
          addNotification('Ative as notificações primeiro para receber o teste.', 'alerta');
        }
      }
    }, 1000);
  };

  const isEnabled = envStatus?.permission === 'granted' && (envStatus?.isSubscribed || !envStatus?.hasVapidKey);

  return (
    <>
      <div style={{
        position: 'fixed', inset: 0, background: 'rgba(10,11,14,0.72)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 99999, padding: '1rem', backdropFilter: 'blur(6px)'
      }}>
        <div style={{
          background: '#ffffff', borderRadius: '26px', padding: '1.75rem',
          width: '100%', maxWidth: '470px', maxHeight: '92vh', overflowY: 'auto',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#fffbeb', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <BellRing size={22} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a' }}>Notificações no Celular</h3>
                <span style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Alertas profissionais na tela bloqueada (Android & iOS)</span>
              </div>
            </div>
            <button type="button" onClick={onClose} style={{ background: '#f1f5f9', border: 'none', borderRadius: '10px', padding: '0.45rem', cursor: 'pointer', color: '#64748b' }}>
              <X size={18} />
            </button>
          </div>

          {/* Card de Status Atual */}
          <div style={{
            padding: '1rem',
            borderRadius: '16px',
            marginBottom: '1.25rem',
            background: envStatus?.needsIOSInstall ? '#fffbeb' : isEnabled ? '#ecfdf5' : '#f8fafc',
            border: `1.5px solid ${envStatus?.needsIOSInstall ? '#fde68a' : isEnabled ? '#a7f3d0' : '#e2e8f0'}`,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.75rem'
          }}>
            {envStatus?.needsIOSInstall ? (
              <Smartphone size={22} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
            ) : isEnabled ? (
              <CheckCircle2 size={22} color="#059669" style={{ flexShrink: 0, marginTop: '2px' }} />
            ) : (
              <AlertTriangle size={22} color="#64748b" style={{ flexShrink: 0, marginTop: '2px' }} />
            )}
            <div style={{ fontSize: '0.82rem', color: '#1e293b', lineHeight: 1.45 }}>
              {envStatus?.needsIOSInstall ? (
                <>
                  <strong style={{ display: 'block', color: '#b45309' }}>iPhone detectado: Instale na Tela de Início primeiro</strong>
                  A Apple exige adicionar o app à Tela de Início pelo Safari antes de liberar alertas na tela bloqueada.
                </>
              ) : isEnabled ? (
                <>
                  <strong style={{ display: 'block', color: '#047857' }}>Alertas Ativados neste Dispositivo</strong>
                  {envStatus?.isSubscribed
                    ? 'Inscrição Web Push segura registrada. Alertas chegarão mesmo com o telefone bloqueado.'
                    : 'Notificações habilitadas neste aparelho.'}
                </>
              ) : envStatus?.permission === 'denied' ? (
                <>
                  <strong style={{ display: 'block', color: '#dc2626' }}>Notificações bloqueadas no navegador</strong>
                  Libere a permissão de notificações nas configurações do navegador ou do celular para receber alertas.
                </>
              ) : (
                <>
                  <strong style={{ display: 'block', color: '#0f172a' }}>Notificações ainda não ativadas</strong>
                  Ative para receber alertas em tempo real de empréstimos, leads e vencimentos financeiros na tela bloqueada.
                </>
              )}
            </div>
          </div>

          {/* Botão Principal de Ativação / Desativação */}
          <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            {!isEnabled ? (
              <button
                type="button"
                onClick={handleEnable}
                disabled={busy}
                style={{
                  flex: 1,
                  background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
                  color: '#ffffff',
                  border: 'none',
                  padding: '0.85rem 1.1rem',
                  borderRadius: '14px',
                  fontWeight: 900,
                  fontSize: '0.88rem',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  boxShadow: '0 8px 16px rgba(217,119,6,0.25)'
                }}
              >
                <BellRing size={17} /> {busy ? 'Ativando...' : envStatus?.needsIOSInstall ? 'Ver Como Instalar no iPhone' : 'Ativar Notificações Agora'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleTestNotification}
                  disabled={testingCountdown !== null}
                  style={{
                    flex: 1,
                    background: '#0f172a',
                    color: '#facc15',
                    border: 'none',
                    padding: '0.8rem 1rem',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem'
                  }}
                >
                  <Send size={15} />
                  {testingCountdown !== null ? `Enviando em ${testingCountdown}s (bloqueie a tela)...` : 'Testar na Tela Bloqueada (5s)'}
                </button>
                <button
                  type="button"
                  onClick={handleDisable}
                  disabled={busy}
                  style={{
                    background: '#fef2f2',
                    color: '#dc2626',
                    border: '1px solid #fecaca',
                    padding: '0.8rem 0.9rem',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  <BellOff size={15} /> Desativar
                </button>
              </>
            )}
          </div>

          {/* Preferências de Alertas */}
          <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '1rem' }}>
            <div style={{ fontSize: '0.73rem', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <ShieldCheck size={14} color="#d97706" /> Tipos de Alertas Corporativos
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {([
                { key: 'new_loan', title: 'Novos Empréstimos / Operações', desc: 'Aviso imediato quando uma operação é registrada' },
                { key: 'new_lead', title: 'Novos Leads do Simulador', desc: 'Aviso instantâneo de clientes solicitando crédito' },
                { key: 'loan_status', title: 'Alterações de Status de Contratos', desc: 'Aprovação, conclusão ou recusa de contratos' },
                { key: 'finance_due', title: 'Contas a Pagar & Despesas Internas', desc: 'Resumo matinal de contas vencendo hoje ou atrasadas' },
                { key: 'machine_settlement', title: 'Liquidação de Maquininhas', desc: 'Aviso quando há lote líquido previsto para cair no banco' },
              ] as Array<{ key: keyof PushPreferences; title: string; desc: string }>).map(item => (
                <label
                  key={item.key}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem',
                    padding: '0.7rem 0.85rem', background: '#f8fafc', borderRadius: '12px', border: '1px solid #f1f5f9', cursor: 'pointer'
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.83rem', fontWeight: 800, color: '#0f172a' }}>{item.title}</div>
                    <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 500 }}>{item.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs[item.key]}
                    onChange={() => handleTogglePref(item.key)}
                    style={{ width: '18px', height: '18px', accentColor: '#d97706', flexShrink: 0 }}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {showIOSGuide && <IOSInstallGuideModal onClose={() => setShowIOSGuide(false)} />}
    </>
  );
};
