import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { 
  UserPlus, Search, Edit2, Trash2, Users, Copy, Check, Sparkles, 
  MapPin, Home, Loader2, Navigation, Building2, X, CheckCircle, ShieldCheck,
  Phone, Mail, QrCode, LayoutGrid, List, CreditCard, MessageCircle
} from 'lucide-react';
import { useAuth } from './AuthContext';
import type { Customer } from './types';
import { validatePixKey, PixValidationResult } from '../lib/pixValidator';
import { useRealtimeSync } from '../lib/useRealtimeSync';
import { RealtimeStatusBadge } from './RealtimeStatusBadge';
import { loadCachedData, saveCachedData, withQueryTimeout } from '../lib/dataCache';
import { liveSyncBus } from '../lib/liveSyncBus';

const CACHE_KEY_PEOPLE = 'cmcred_cache_customers';

const PeopleManager: React.FC = () => {
  const { addNotification, logAudit, showConfirm, isSuperAdmin, canDeleteRecords, currentUser } = useAuth();
  const [people, setPeople] = useState<Customer[]>(() => loadCachedData<Customer[]>(CACHE_KEY_PEOPLE, []) || []);
  const [loading, setLoading] = useState<boolean>(() => !(loadCachedData<Customer[]>(CACHE_KEY_PEOPLE)?.length));
  const peopleRef = useRef<Customer[]>(people);
  useEffect(() => {
    peopleRef.current = people;
  }, [people]);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>(() => (typeof window !== 'undefined' && window.innerWidth < 900 ? 'cards' : 'table'));
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pixValidation, setPixValidation] = useState<PixValidationResult | null>(null);
  const [copiedPixId, setCopiedPixId] = useState<string | null>(null);

  // Responsividade adaptativa
  const [isMobile, setIsMobile] = useState<boolean>(typeof window !== 'undefined' ? window.innerWidth < 900 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // CEP Lookup States
  const [cepLoading, setCepLoading] = useState(false);
  const [cepStatus, setCepStatus] = useState<{ message: string; isError?: boolean } | null>(null);
  const addressNumberRef = useRef<HTMLInputElement>(null);

  const initialPerson: Partial<Customer> = {
    name: '', 
    cpf: '', 
    phone: '', 
    email: '', 
    pix_key: '', 
    notes: '', 
    status: 'active', 
    person_type: 'customer',
    cep: '',
    address: '',
    address_number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: ''
  };
  
  const [formData, setFormData] = useState<Partial<Customer>>(initialPerson);

  const fetchPeople = useCallback(async (isSilent = false) => {
    // Se já temos registros em tela, nunca trava com tela de loading
    if (!isSilent && peopleRef.current.length === 0) {
      setLoading(true);
    }
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 1800);

    try {
      const { data, error } = await withQueryTimeout(
        supabase
          .from('customers')
          .select('*')
          .order('created_at', { ascending: false }),
        15000
      );

      if (error) {
        console.warn('Erro ao buscar clientes:', error);
      } else if (data && data.length > 0) {
        setPeople(data);
        saveCachedData(CACHE_KEY_PEOPLE, data);
      }
    } catch (err) {
      console.warn('Erro ao buscar pessoas:', err);
    } finally {
      clearTimeout(safetyTimer);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPeople();
    const safety = setTimeout(() => setLoading(false), 1500);
    return () => clearTimeout(safety);
  }, [fetchPeople]);

  // Hook de Sincronização em Tempo Real com Auto-Heal (sem F5 e sem perda de dados)
  const { syncStatus, lastSyncTime, forceSync } = useRealtimeSync({
    table: 'customers',
    onDataChange: fetchPeople,
    heartbeatIntervalMs: 45000,
  });

  const formatCep = (value: string) => {
    const raw = value.replace(/\D/g, '').slice(0, 8);
    if (raw.length > 5) {
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    }
    return raw;
  };

  const formatCpf = (value: string) => {
    const raw = value.replace(/\D/g, '').slice(0, 11);
    if (raw.length <= 3) return raw;
    if (raw.length <= 6) return `${raw.slice(0, 3)}.${raw.slice(3)}`;
    if (raw.length <= 9) return `${raw.slice(0, 3)}.${raw.slice(3, 6)}.${raw.slice(6)}`;
    return `${raw.slice(0, 3)}.${raw.slice(3, 6)}.${raw.slice(6, 9)}-${raw.slice(9, 11)}`;
  };

  const formatPhone = (value: string) => {
    const raw = value.replace(/\D/g, '').slice(0, 11);
    if (raw.length <= 2) return raw ? `(${raw}` : '';
    if (raw.length <= 7) return `(${raw.slice(0, 2)}) ${raw.slice(2)}`;
    return `(${raw.slice(0, 2)}) ${raw.slice(2, 7)}-${raw.slice(7)}`;
  };

  const handleCepLookup = async (cepInput: string) => {
    const cleanCep = (cepInput || '').replace(/\D/g, '');
    if (!cleanCep || cleanCep === '00000000') {
      setCepStatus(null);
      return;
    }

    if (cleanCep.length !== 8) {
      if (cleanCep.length > 0) {
        setCepStatus({ message: 'Digite 8 dígitos para consultar ou preencha o endereço manualmente (opcional).', isError: false });
      }
      return;
    }

    setCepLoading(true);
    setCepStatus({ message: 'Buscando endereço via CEP...' });

    try {
      let found = false;

      // 1. ViaCEP primário
      try {
        const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
        if (res.ok) {
          const data = await res.json();
          if (!data.erro) {
            setFormData(prev => ({
              ...prev,
              cep: formatCep(cleanCep),
              address: data.logradouro || prev.address || '',
              neighborhood: data.bairro || prev.neighborhood || '',
              city: data.localidade || prev.city || '',
              state: data.uf || prev.state || '',
              complement: prev.complement || data.complemento || ''
            }));
            setCepStatus({ message: `✓ Endereço localizado: ${data.localidade || ''} - ${data.uf || ''}` });
            found = true;
            setTimeout(() => addressNumberRef.current?.focus(), 150);
          }
        }
      } catch (err) {
        console.warn('ViaCEP indisponível, tentando BrasilAPI...');
      }

      // 2. BrasilAPI fallback
      if (!found) {
        try {
          const bRes = await fetch(`https://brasilapi.com.br/api/cep/v1/${cleanCep}`);
          if (bRes.ok) {
            const bData = await bRes.json();
            setFormData(prev => ({
              ...prev,
              cep: formatCep(cleanCep),
              address: bData.street || prev.address || '',
              neighborhood: bData.neighborhood || prev.neighborhood || '',
              city: bData.city || prev.city || '',
              state: bData.state || prev.state || '',
              complement: prev.complement || ''
            }));
            setCepStatus({ message: `✓ Endereço localizado: ${bData.city || ''} - ${bData.state || ''}` });
            found = true;
            setTimeout(() => addressNumberRef.current?.focus(), 150);
          }
        } catch (be) {
          console.warn('BrasilAPI indisponível');
        }
      }

      if (!found) {
        setCepStatus({ message: 'CEP não localizado nos Correios. O preenchimento do endereço é opcional.', isError: false });
      }
    } catch (err) {
      setCepStatus({ message: 'Não foi possível consultar o CEP. Você pode preencher manualmente se desejar.', isError: false });
    } finally {
      setCepLoading(false);
    }
  };

  const handlePixChange = (value: string) => {
    setFormData(prev => ({ ...prev, pix_key: value }));
    if (value.trim()) {
      setPixValidation(validatePixKey(value));
    } else {
      setPixValidation(null);
    }
  };

  const handleSave = async () => {
    // Validação de nome
    if (!formData.name?.trim()) {
      addNotification('O nome do portador é obrigatório.', 'alerta');
      return;
    }

    // Validação de CPF para clientes
    if (formData.person_type === 'customer' && !formData.cpf?.trim()) {
      addNotification('O CPF é obrigatório para o cadastro de cliente.', 'alerta');
      return;
    }

    // Validação da Chave PIX para clientes
    if (formData.person_type === 'customer') {
      const rawPix = (formData.pix_key || '').trim();
      if (!rawPix) {
        addNotification('A Chave PIX é obrigatória para o cadastro do cliente.', 'alerta');
        return;
      }
    }

    // Sanitização e tratamento do CEP (opcional)
    const rawCep = (formData.cep || '').replace(/\D/g, '');
    const cleanCepVal = !rawCep || rawCep === '00000000' ? null : (formData.cep?.trim() || null);

    // Sanitização e tratamento de Chave PIX
    let cleanPix = formData.pix_key?.trim() || null;
    if (cleanPix) {
      const check = validatePixKey(cleanPix);
      if (check.isValid && check.formatted) {
        cleanPix = check.formatted;
      }
    }

    const payload = {
      name: formData.name?.trim(),
      cpf: formData.cpf?.trim() || null,
      phone: formData.phone?.trim() || null,
      email: formData.email?.trim() || null,
      pix_key: cleanPix,
      notes: formData.notes?.trim() || null,
      status: formData.status || 'active',
      person_type: formData.person_type || 'customer',
      cep: cleanCepVal,
      address: formData.address?.trim() || null,
      address_number: formData.address_number?.trim() || null,
      complement: formData.complement?.trim() || null,
      neighborhood: formData.neighborhood?.trim() || null,
      city: formData.city?.trim() || null,
      state: formData.state?.trim() || null
    };

    if (editingId) {
      let error: any = null;
      try {
        const queryPromise = supabase.from('customers').update(payload).eq('id', editingId);
        const timeoutPromise = new Promise<any>((_, reject) =>
          setTimeout(() => reject(new Error('Timeout na atualização do cliente')), 5000)
        );
        const res: any = await Promise.race([queryPromise, timeoutPromise]);
        error = res?.error;
      } catch (err) {
        error = err;
      }

      if (error && supabaseAdmin) {
        console.warn('Fallback com supabaseAdmin no update de cliente:', error.message);
        try {
          const adminRes = await supabaseAdmin
            .from('customers')
            .update(payload)
            .eq('id', editingId);
          error = adminRes.error;
        } catch (adminErr) {
          console.error('Falha no fallback supabaseAdmin update cliente:', adminErr);
        }
      }
        
      if (!error) {
        await logAudit('edição', `Perfil de ${payload.name} atualizado (Chave PIX: ${payload.pix_key || 'N/A'}, CEP: ${payload.cep || 'Nenhum'}).`);
        addNotification(`${payload.name} atualizado com sucesso!`, 'sucesso');
        fetchPeople();
        handleClose();
      } else {
        const msg = error.message?.includes('unique constraint') || error.message?.includes('customers_cpf_key')
          ? 'Este CPF já está cadastrado em outro cliente.'
          : (error.message || 'Erro desconhecido');
        addNotification('Erro ao atualizar: ' + msg, 'alerta');
      }
    } else {
      let error: any = null;
      try {
        const queryPromise = supabase.from('customers').insert([payload]);
        const timeoutPromise = new Promise<any>((_, reject) =>
          setTimeout(() => reject(new Error('Timeout no cadastro do cliente')), 5000)
        );
        const res: any = await Promise.race([queryPromise, timeoutPromise]);
        error = res?.error;
      } catch (err) {
        error = err;
      }

      if (error && supabaseAdmin) {
        console.warn('Fallback com supabaseAdmin no cadastro de cliente:', error.message);
        try {
          const adminRes = await supabaseAdmin
            .from('customers')
            .insert([payload]);
          error = adminRes.error;
        } catch (adminErr) {
          console.error('Falha no fallback supabaseAdmin cadastro cliente:', adminErr);
        }
      }

      if (!error) {
        await logAudit('criação', `Novo cadastro criado: ${payload.name} (Chave PIX: ${payload.pix_key || 'N/A'}, CEP: ${payload.cep || 'Nenhum'}).`);
        addNotification(`${payload.name} cadastrado com sucesso!`, 'sucesso');

        // Notificação instantânea para o Administrador e equipe conectada
        liveSyncBus.broadcast('CUSTOMER_CREATED', {
          name: payload.name,
          cpf: payload.cpf,
          phone: payload.phone
        }, {
          id: currentUser?.id,
          name: currentUser?.nome || currentUser?.email || 'Consultor',
          role: currentUser?.perfil
        });

        fetchPeople();
        handleClose();
      } else {
        const msg = error.message.includes('unique constraint') || error.message.includes('customers_cpf_key')
          ? 'Este CPF já está cadastrado em outro cliente.'
          : error.message;
        addNotification('Erro ao cadastrar: ' + msg, 'alerta');
      }
    }
  };

  const handleDelete = async (id: string) => {
    if (!isSuperAdmin && !canDeleteRecords) {
      addNotification('Permissão negada: apenas administradores possuem privilégio para excluir cadastros de clientes.', 'alerta');
      return;
    }
    const confirmed = await showConfirm('Tem certeza que deseja excluir este cadastro? Esta ação não pode ser desfeita.');
    if (!confirmed) return;
    
    const personName = people.find(p => p.id === id)?.name || 'Desconhecido';
    let { error } = await supabase.from('customers').delete().eq('id', id);

    if (error && supabaseAdmin) {
      const adminRes = await supabaseAdmin.from('customers').delete().eq('id', id);
      error = adminRes.error;
    }

    if (!error) {
      await logAudit('exclusão', `Cadastro de ${personName} removido do sistema.`);
      addNotification('Cadastro excluído com sucesso.', 'sucesso');
      fetchPeople();
    } else {
      addNotification('Erro ao excluir: ' + error.message, 'alerta');
    }
  };

  const handleEdit = (person: Customer) => {
    setEditingId(person.id);
    setFormData({
      ...initialPerson,
      ...person,
      cep: person.cep || '',
      address: person.address || '',
      address_number: person.address_number || '',
      complement: person.complement || '',
      neighborhood: person.neighborhood || '',
      city: person.city || '',
      state: person.state || ''
    });
    setCepStatus(person.city ? { message: `✓ Endereço cadastrado: ${person.city} - ${person.state || ''}` } : null);
    if (person.pix_key) {
      setPixValidation(validatePixKey(person.pix_key));
    } else {
      setPixValidation(null);
    }
    setShowForm(true);
  };

  const handleClose = () => {
    setShowForm(false);
    setEditingId(null);
    setFormData(initialPerson);
    setPixValidation(null);
    setCepStatus(null);
  };

  const copyToClipboard = (text: string, id: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedPixId(id);
    addNotification(`Chave PIX copiada: ${text}`, 'sucesso');
    setTimeout(() => setCopiedPixId(null), 2500);
  };

  const inputStyle: React.CSSProperties = {
    background: '#ffffff',
    border: '1.5px solid #e2e8f0',
    borderRadius: '12px', padding: '0.8rem 1rem',
    color: '#1e293b', fontSize: '0.9rem', outline: 'none',
    width: '100%', boxSizing: 'border-box',
    boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
    transition: 'all 0.2s'
  };

  const typeLabels: Record<string, string> = {
    customer: 'Cliente',
    employee: 'Funcionário',
    admin: 'Administrador'
  };

  const typeColors: Record<string, string> = {
    customer: '#059669',
    employee: '#2563eb',
    admin: '#d97706'
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digitsQ = search.replace(/\D/g, '');
    return people.filter(c => {
      const matchSearch = !q || (
        c.name?.toLowerCase().includes(q) || 
        c.cpf?.includes(search) ||
        (digitsQ.length >= 3 && (c.cpf?.replace(/\D/g, '').includes(digitsQ) || c.phone?.replace(/\D/g, '').includes(digitsQ))) ||
        c.pix_key?.toLowerCase().includes(q) ||
        c.phone?.includes(search) ||
        c.email?.toLowerCase().includes(q) ||
        c.city?.toLowerCase().includes(q) ||
        c.neighborhood?.toLowerCase().includes(q) ||
        c.address?.toLowerCase().includes(q) ||
        c.cep?.includes(search)
      );
      const matchType = typeFilter === 'all' || (c.person_type || 'customer') === typeFilter;
      const matchStatus = statusFilter === 'all' || (c.status || 'active') === statusFilter;
      return matchSearch && matchType && matchStatus;
    });
  }, [people, search, typeFilter, statusFilter]);

  const stats = useMemo(() => {
    const total = people.length;
    const active = people.filter(p => (p.status || 'active') === 'active').length;
    const withPix = people.filter(p => Boolean(p.pix_key && p.pix_key.trim())).length;
    return { total, active, withPix };
  }, [people]);

  const getInitials = (name?: string | null) => {
    if (!name) return 'CL';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  };

  const getWhatsAppUrl = (phone?: string | null) => {
    const digits = (phone || '').replace(/\D/g, '');
    if (digits.length < 10) return null;
    const full = digits.startsWith('55') ? digits : `55${digits}`;
    return `https://wa.me/${full}`;
  };

  const renderAddressBlock = (p: Customer) => {
    const streetLine = p.address
      ? `${p.address}${p.address_number ? `, nº ${p.address_number}` : ''}${p.complement ? ` (${p.complement})` : ''}`
      : '';
    const cityLine = [p.neighborhood, p.city, p.state].filter(Boolean).join(' • ');

    if (!streetLine && !cityLine && !p.cep) {
      return <span style={{ color: '#94a3b8', fontSize: '0.78rem', fontStyle: 'italic' }}>Endereço não informado</span>;
    }

    return (
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
        <MapPin size={14} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
        <div style={{ minWidth: 0 }}>
          <div style={{ color: '#0f172a', fontSize: '0.82rem', fontWeight: 700, lineHeight: 1.3 }}>
            {streetLine || cityLine || `CEP ${p.cep}`}
          </div>
          {streetLine && (cityLine || p.cep) && (
            <div style={{ color: '#64748b', fontSize: '0.74rem', marginTop: '2px', lineHeight: 1.3 }}>
              {cityLine}
              {p.cep && <span style={{ marginLeft: cityLine ? '6px' : 0, color: '#94a3b8', fontFamily: 'monospace' }}>CEP {p.cep}</span>}
            </div>
          )}
          {!streetLine && cityLine && p.cep && (
            <div style={{ color: '#94a3b8', fontSize: '0.72rem', marginTop: '1px', fontFamily: 'monospace' }}>
              CEP {p.cep}
            </div>
          )}
        </div>
      </div>
    );
  };

  const effectiveViewMode = isMobile ? 'cards' : viewMode;

  return (
    <div style={{ padding: isMobile ? '1rem' : '1.75rem 2rem', maxWidth: '1500px', margin: '0 auto', boxSizing: 'border-box' }}>
      {/* Hero Header Moderno (Dark Obsidian & Gold) */}
      <div style={{
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 65%, #111827 100%)',
        borderRadius: '22px',
        padding: isMobile ? '1.25rem' : '1.6rem 2rem',
        marginBottom: '1.35rem',
        border: '1px solid rgba(217, 119, 6, 0.25)',
        boxShadow: '0 14px 30px -10px rgba(15, 23, 42, 0.28)',
        color: '#ffffff'
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
            <div style={{
              width: isMobile ? '44px' : '50px',
              height: isMobile ? '44px' : '50px',
              borderRadius: '15px',
              background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 18px -4px rgba(217, 119, 6, 0.45)',
              flexShrink: 0
            }}>
              <Users size={isMobile ? 22 : 25} color="#ffffff" />
            </div>
            <div>
              <h2 style={{ color: '#ffffff', fontSize: isMobile ? '1.2rem' : '1.5rem', margin: 0, fontWeight: 900, letterSpacing: '-0.02em' }}>
                Base de Clientes & Portadores
              </h2>
              <p style={{ color: '#94a3b8', margin: '0.2rem 0 0', fontWeight: 500, fontSize: isMobile ? '0.78rem' : '0.86rem' }}>
                Visualização rápida de portadores, contatos, endereço e Chave PIX para repasses.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
            <RealtimeStatusBadge status={syncStatus} lastSyncTime={lastSyncTime} onRefresh={forceSync} />
            <button 
              className="action-button"
              onClick={() => {
                setFormData(initialPerson);
                setPixValidation(null);
                setCepStatus(null);
                setEditingId(null);
                setShowForm(true);
              }}
              style={{ 
                background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                color: '#fff',
                border: 'none', 
                padding: '0.78rem 1.45rem',
                borderRadius: '13px',
                fontWeight: 800,
                fontSize: '0.9rem',
                cursor: 'pointer',
                boxShadow: '0 10px 20px -4px rgba(217,119,6,0.45)', 
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                whiteSpace: 'nowrap',
                flex: isMobile ? 1 : 'none',
                justifyContent: 'center'
              }}
            >
              <UserPlus size={18} /> Cadastrar Cliente
            </button>
          </div>
        </div>

        {/* Faixa de KPIs Compactos */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '0.75rem',
          marginTop: '1.25rem',
          paddingTop: '1.1rem',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)'
        }}>
          <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: '12px', padding: '0.65rem 0.9rem', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Total na Base</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#ffffff', marginTop: '2px' }}>{stats.total}</div>
          </div>
          <div style={{ background: 'rgba(16,185,129,0.08)', borderRadius: '12px', padding: '0.65rem 0.9rem', border: '1px solid rgba(16,185,129,0.2)' }}>
            <div style={{ fontSize: '0.7rem', color: '#6ee7b7', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Clientes Ativos</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#34d399', marginTop: '2px' }}>{stats.active}</div>
          </div>
          <div style={{ background: 'rgba(245,158,11,0.09)', borderRadius: '12px', padding: '0.65rem 0.9rem', border: '1px solid rgba(245,158,11,0.22)' }}>
            <div style={{ fontSize: '0.7rem', color: '#fcd34d', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Com Chave PIX</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#fbbf24', marginTop: '2px' }}>{stats.withPix}</div>
          </div>
          <div style={{ background: 'rgba(59,130,246,0.09)', borderRadius: '12px', padding: '0.65rem 0.9rem', border: '1px solid rgba(59,130,246,0.2)' }}>
            <div style={{ fontSize: '0.7rem', color: '#93c5fd', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Exibindo Agora</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#60a5fa', marginTop: '2px' }}>{filtered.length}</div>
          </div>
        </div>
      </div>

      {/* Barra Unificada de Busca, Filtros e Alternância de Visualização */}
      <div style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '18px',
        padding: '0.9rem 1rem',
        marginBottom: '1.25rem',
        boxShadow: '0 4px 12px -4px rgba(15, 23, 42, 0.04)',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '0.75rem'
      }}>
        <div style={{ position: 'relative', flex: '1 1 280px' }}>
          <span style={{ position: 'absolute', left: '0.95rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', display: 'flex' }}>
            <Search size={17} />
          </span>
          <input 
            placeholder="Buscar por nome, CPF, telefone, chave PIX, endereço ou cidade..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              ...inputStyle,
              padding: '0.7rem 2.4rem 0.7rem 2.6rem',
              background: '#f8fafc',
              borderColor: search ? '#d97706' : '#e2e8f0',
              fontSize: '0.88rem',
              fontWeight: 600
            }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              title="Limpar busca"
              style={{
                position: 'absolute',
                right: '0.65rem',
                top: '50%',
                transform: 'translateY(-50%)',
                background: '#e2e8f0',
                border: 'none',
                borderRadius: '50%',
                width: '22px',
                height: '22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: '#475569'
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>

        <select 
          value={typeFilter} 
          onChange={e => setTypeFilter(e.target.value)}
          style={{ ...inputStyle, width: isMobile ? 'calc(50% - 0.375rem)' : '175px', padding: '0.7rem 0.85rem', fontSize: '0.84rem', fontWeight: 700, background: '#f8fafc' }}
        >
          <option value="all">Todos os Perfis</option>
          <option value="customer">Apenas Clientes</option>
          <option value="employee">Apenas Funcionários</option>
          <option value="admin">Apenas Admins</option>
        </select>

        <select 
          value={statusFilter} 
          onChange={e => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
          style={{ ...inputStyle, width: isMobile ? 'calc(50% - 0.375rem)' : '145px', padding: '0.7rem 0.85rem', fontSize: '0.84rem', fontWeight: 700, background: '#f8fafc' }}
        >
          <option value="all">Todos Status</option>
          <option value="active">Somente Ativos</option>
          <option value="inactive">Somente Inativos</option>
        </select>

        {!isMobile && (
          <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '0.25rem', borderRadius: '11px', gap: '0.2rem', border: '1px solid #e2e8f0' }}>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Visualização em Lista"
              style={{
                padding: '0.45rem 0.75rem',
                borderRadius: '8px',
                border: 'none',
                background: viewMode === 'table' ? '#ffffff' : 'transparent',
                color: viewMode === 'table' ? '#d97706' : '#64748b',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                boxShadow: viewMode === 'table' ? '0 2px 6px rgba(15,23,42,0.08)' : 'none'
              }}
            >
              <List size={15} /> Lista
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              title="Visualização em Cards"
              style={{
                padding: '0.45rem 0.75rem',
                borderRadius: '8px',
                border: 'none',
                background: viewMode === 'cards' ? '#ffffff' : 'transparent',
                color: viewMode === 'cards' ? '#d97706' : '#64748b',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                boxShadow: viewMode === 'cards' ? '0 2px 6px rgba(15,23,42,0.08)' : 'none'
              }}
            >
              <LayoutGrid size={15} /> Cards
            </button>
          </div>
        )}
      </div>

      {/* Área Principal da Lista de Clientes */}
      {loading && people.length === 0 ? (
        <div style={{ background: '#ffffff', borderRadius: '22px', border: '1px solid #e2e8f0', padding: '4rem', textAlign: 'center', color: '#64748b', fontWeight: 600, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
          <Loader2 size={32} color="#d97706" style={{ animation: 'spin 1s linear infinite' }} />
          <span>Sincronizando cadastros com o servidor...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ background: '#ffffff', borderRadius: '22px', border: '1px solid #e2e8f0', padding: '4rem 1.5rem', textAlign: 'center', color: '#64748b' }}>
          <Users size={38} color="#cbd5e1" style={{ marginBottom: '0.75rem' }} />
          <div style={{ fontWeight: 800, fontSize: '1rem', color: '#334155' }}>Nenhum cliente encontrado</div>
          <div style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>Tente ajustar o termo de busca ou os filtros acima.</div>
        </div>
      ) : effectiveViewMode === 'cards' ? (
        /* VISUALIZAÇÃO EM CARDS (Automática no Mobile e Opcional no Desktop) */
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '1rem' }}>
          {filtered.map(p => {
            const pType = p.person_type || 'customer';
            const isActive = (p.status || 'active') === 'active';
            const waUrl = getWhatsAppUrl(p.phone);
            return (
              <div
                key={p.id}
                style={{
                  background: '#ffffff',
                  borderRadius: '18px',
                  border: '1.5px solid #e2e8f0',
                  padding: '1.15rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.9rem',
                  boxShadow: '0 4px 12px -4px rgba(15,23,42,0.05)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
              >
                {/* Topo do Card: Avatar + Nome + Status */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '13px',
                      background: `linear-gradient(135deg, ${typeColors[pType]}20 0%, ${typeColors[pType]}10 100%)`,
                      border: `1.5px solid ${typeColors[pType]}35`,
                      color: typeColors[pType],
                      fontWeight: 900,
                      fontSize: '0.88rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      {getInitials(p.name)}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.95rem', lineHeight: 1.25, wordBreak: 'break-word' }}>
                        {p.name}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                        <span style={{ background: `${typeColors[pType]}14`, color: typeColors[pType], padding: '2px 7px', borderRadius: '6px', fontSize: '0.67rem', fontWeight: 800, textTransform: 'uppercase' }}>
                          {typeLabels[pType]}
                        </span>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          fontSize: '0.7rem',
                          fontWeight: 800,
                          color: isActive ? '#059669' : '#dc2626',
                          background: isActive ? '#ecfdf5' : '#fef2f2',
                          padding: '2px 7px',
                          borderRadius: '6px'
                        }}>
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: isActive ? '#10b981' : '#ef4444' }} />
                          {isActive ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bloco de Dados: CPF, Telefone, E-mail e Endereço */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: '#f8fafc', borderRadius: '12px', padding: '0.8rem 0.9rem', border: '1px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#334155', fontSize: '0.82rem', fontWeight: 700, fontFamily: 'monospace' }}>
                      <CreditCard size={13} color="#64748b" /> {p.cpf || 'CPF não informado'}
                    </span>
                    {p.phone && (
                      waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: '#059669', fontSize: '0.8rem', fontWeight: 700, textDecoration: 'none' }}
                          title="Abrir no WhatsApp"
                        >
                          <MessageCircle size={13} /> {p.phone}
                        </a>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: '#475569', fontSize: '0.8rem', fontWeight: 600 }}>
                          <Phone size={13} /> {p.phone}
                        </span>
                      )
                    )}
                  </div>
                  {p.email && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#64748b', fontSize: '0.76rem', fontWeight: 500 }}>
                      <Mail size={12} /> {p.email}
                    </div>
                  )}
                  <div style={{ paddingTop: '0.35rem', borderTop: '1px dashed #e2e8f0' }}>
                    {renderAddressBlock(p)}
                  </div>
                </div>

                {/* Chave PIX em Destaque */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', background: p.pix_key ? '#f0fdf4' : '#fef2f2', border: `1px solid ${p.pix_key ? '#bbf7d0' : '#fecaca'}`, borderRadius: '11px', padding: '0.55rem 0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                    <QrCode size={15} color={p.pix_key ? '#15803d' : '#dc2626'} style={{ flexShrink: 0 }} />
                    <span style={{
                      fontFamily: 'monospace',
                      fontWeight: 800,
                      fontSize: '0.8rem',
                      color: p.pix_key ? '#14532d' : '#b91c1c',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}>
                      {p.pix_key || 'Chave PIX Pendente'}
                    </span>
                  </div>
                  {p.pix_key && (
                    <button
                      type="button"
                      onClick={() => copyToClipboard(p.pix_key || '', p.id)}
                      style={{
                        background: copiedPixId === p.id ? '#15803d' : '#ffffff',
                        color: copiedPixId === p.id ? '#ffffff' : '#15803d',
                        border: '1px solid #86efac',
                        borderRadius: '8px',
                        padding: '0.3rem 0.6rem',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        flexShrink: 0
                      }}
                    >
                      {copiedPixId === p.id ? <><Check size={12} /> Copiado</> : <><Copy size={12} /> Copiar</>}
                    </button>
                  )}
                </div>

                {/* Ações do Card */}
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: 'auto' }}>
                  <button
                    type="button"
                    onClick={() => handleEdit(p)}
                    style={{
                      flex: 1,
                      background: '#f8fafc',
                      border: '1.5px solid #cbd5e1',
                      color: '#0f172a',
                      padding: '0.55rem 0.8rem',
                      borderRadius: '10px',
                      fontSize: '0.8rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <Edit2 size={14} color="#d97706" /> Editar Cadastro
                  </button>
                  {(isSuperAdmin || canDeleteRecords) && (
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id)}
                      title="Excluir cadastro"
                      style={{
                        background: '#fff5f5',
                        border: '1.5px solid #fecaca',
                        color: '#dc2626',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VISUALIZAÇÃO EM LISTA COMPACTA (SEM CORTAR COLUNAS NA HORIZONTAL) */
        <div style={{ background: '#ffffff', borderRadius: '20px', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 8px 20px -8px rgba(15,23,42,0.06)' }}>
          <div style={{ overflowX: 'auto', maxHeight: '68vh', overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}>
              <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
                <tr style={{ background: '#f8fafc', boxShadow: 'inset 0 -1px 0 #e2e8f0' }}>
                  {[
                    { label: 'Portador / Cliente', align: 'left' as const },
                    { label: 'CPF & Contato', align: 'left' as const },
                    { label: 'Localização', align: 'left' as const },
                    { label: 'Chave PIX (Repasse)', align: 'left' as const },
                    { label: 'Ações', align: 'right' as const }
                  ].map(col => (
                    <th
                      key={col.label}
                      style={{
                        padding: '0.9rem 1rem',
                        color: '#475569',
                        textAlign: col.align,
                        fontSize: '0.7rem',
                        textTransform: 'uppercase',
                        fontWeight: 800,
                        letterSpacing: '0.5px',
                        whiteSpace: 'nowrap',
                        background: '#f8fafc'
                      }}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(p => {
                  const pType = p.person_type || 'customer';
                  const isActive = (p.status || 'active') === 'active';
                  const waUrl = getWhatsAppUrl(p.phone);
                  const isHovered = hoveredRowId === p.id;
                  return (
                    <tr
                      key={p.id}
                      onMouseEnter={() => setHoveredRowId(p.id)}
                      onMouseLeave={() => setHoveredRowId(null)}
                      style={{
                        background: isHovered ? '#fffbeb' : '#ffffff',
                        transition: 'background 0.15s'
                      }}
                    >
                      {/* Coluna 1: Avatar + Nome + Tipo + Status */}
                      <td style={{ padding: '0.9rem 1rem', borderBottom: '1px solid #f1f5f9', minWidth: '220px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <div style={{
                            width: '38px',
                            height: '38px',
                            borderRadius: '11px',
                            background: `linear-gradient(135deg, ${typeColors[pType]}20 0%, ${typeColors[pType]}10 100%)`,
                            border: `1.5px solid ${typeColors[pType]}35`,
                            color: typeColors[pType],
                            fontWeight: 900,
                            fontSize: '0.8rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0
                          }}>
                            {getInitials(p.name)}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.9rem', lineHeight: 1.25 }}>
                              {p.name}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                              <span style={{
                                background: `${typeColors[pType]}14`,
                                color: typeColors[pType],
                                padding: '1px 6px',
                                borderRadius: '6px',
                                fontSize: '0.66rem',
                                fontWeight: 800,
                                textTransform: 'uppercase'
                              }}>
                                {typeLabels[pType]}
                              </span>
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                color: isActive ? '#059669' : '#dc2626'
                              }}>
                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: isActive ? '#10b981' : '#ef4444' }} />
                                {isActive ? 'Ativo' : 'Inativo'}
                              </span>
                              {p.email && (
                                <span style={{ color: '#64748b', fontSize: '0.73rem', fontWeight: 500 }}>
                                  • {p.email}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Coluna 2: CPF & Telefone/WhatsApp */}
                      <td style={{ padding: '0.9rem 1rem', borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap' }}>
                        <div style={{ color: '#0f172a', fontWeight: 700, fontSize: '0.84rem', fontFamily: 'monospace' }}>
                          {p.cpf || <span style={{ color: '#94a3b8', fontFamily: 'inherit', fontWeight: 500 }}>CPF não informado</span>}
                        </div>
                        <div style={{ marginTop: '0.2rem' }}>
                          {p.phone ? (
                            waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: '#059669', fontSize: '0.78rem', fontWeight: 700, textDecoration: 'none' }}
                                title="Abrir conversa no WhatsApp"
                              >
                                <MessageCircle size={13} /> {p.phone}
                              </a>
                            ) : (
                              <span style={{ color: '#64748b', fontSize: '0.78rem', fontWeight: 600 }}>{p.phone}</span>
                            )
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: '0.76rem' }}>Sem telefone</span>
                          )}
                        </div>
                      </td>

                      {/* Coluna 3: Localização (sem ícone órfão) */}
                      <td style={{ padding: '0.9rem 1rem', borderBottom: '1px solid #f1f5f9', maxWidth: '260px' }}>
                        {renderAddressBlock(p)}
                      </td>

                      {/* Coluna 4: Chave PIX com cópia rápida */}
                      <td style={{ padding: '0.9rem 1rem', borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap' }}>
                        {p.pix_key ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '0.3rem 0.5rem 0.3rem 0.65rem', borderRadius: '9px' }}>
                            <QrCode size={13} color="#15803d" />
                            <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#14532d', fontSize: '0.79rem', maxWidth: '175px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {p.pix_key}
                            </span>
                            <button
                              type="button"
                              title="Copiar Chave PIX"
                              onClick={() => copyToClipboard(p.pix_key || '', p.id)}
                              style={{
                                background: copiedPixId === p.id ? '#15803d' : '#ffffff',
                                border: '1px solid #86efac',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                color: copiedPixId === p.id ? '#ffffff' : '#15803d',
                                padding: '0.2rem 0.4rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.2rem',
                                fontSize: '0.68rem',
                                fontWeight: 800
                              }}
                            >
                              {copiedPixId === p.id ? <><Check size={12} /> OK</> : <Copy size={12} />}
                            </button>
                          </div>
                        ) : (
                          <span style={{ color: '#dc2626', fontSize: '0.74rem', fontWeight: 800, background: '#fef2f2', border: '1px solid #fecaca', padding: '3px 8px', borderRadius: '7px' }}>
                            Pendente
                          </span>
                        )}
                      </td>

                      {/* Coluna 5: Ações sempre visíveis */}
                      <td style={{ padding: '0.9rem 1rem', borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
                          <button 
                            type="button"
                            onClick={() => handleEdit(p)}
                            title="Editar cadastro"
                            style={{
                              background: '#f8fafc',
                              border: '1px solid #cbd5e1',
                              color: '#0f172a',
                              padding: '0.42rem 0.72rem',
                              borderRadius: '9px',
                              cursor: 'pointer',
                              fontSize: '0.76rem',
                              fontWeight: 800,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              transition: 'all 0.15s'
                            }}
                          >
                            <Edit2 size={13} color="#d97706" /> Editar
                          </button>
                          {(isSuperAdmin || canDeleteRecords) && (
                            <button 
                              type="button"
                              onClick={() => handleDelete(p.id)}
                              title="Excluir cadastro"
                              style={{
                                background: '#fff5f5',
                                border: '1px solid #fecaca',
                                color: '#dc2626',
                                padding: '0.45rem',
                                borderRadius: '9px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'all 0.15s'
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL RESPONSIVO: DESKTOP HORIZONTAL (2 COLUNAS) & MOBILE NATIVO */}
      {showForm && (
        <div style={{ 
          position: 'fixed', 
          inset: 0, 
          background: 'rgba(15,23,42,0.65)', 
          backdropFilter: 'blur(10px)', 
          display: 'flex', 
          alignItems: isMobile ? 'flex-start' : 'center', 
          justifyContent: 'center', 
          zIndex: 100, 
          padding: isMobile ? 0 : '1.5rem',
          overflowY: 'auto'
        }}>
          <div style={{ 
            background: '#ffffff', 
            borderRadius: isMobile ? '0px' : '28px', 
            width: isMobile ? '100vw' : '96vw', 
            maxWidth: isMobile ? '100vw' : '1100px', 
            minHeight: isMobile ? '100vh' : 'auto',
            maxHeight: isMobile ? 'none' : '90vh', 
            boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', 
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            border: isMobile ? 'none' : '1px solid #f1f5f9'
          }}>
            {/* Header Fixo / Sticky do Modal */}
            <div style={{ 
              padding: isMobile ? '1.25rem 1.5rem' : '1.5rem 2.25rem', 
              borderBottom: '1px solid #f1f5f9', 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center',
              background: '#ffffff',
              flexShrink: 0
            }}>
              <div>
                <h2 style={{ color: '#0f172a', margin: 0, fontWeight: 900, fontSize: isMobile ? '1.35rem' : '1.7rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  {editingId ? '📝 Editar Cadastro de Cliente' : '👤 Novo Cadastro de Cliente'}
                </h2>
                <p style={{ margin: '0.25rem 0 0', color: '#64748b', fontSize: '0.85rem', fontWeight: 600 }}>
                  Preencha os dados do cliente e a chave PIX para repasse. O endereço e o CEP são totalmente opcionais.
                </p>
              </div>
              <button 
                type="button" 
                onClick={handleClose} 
                style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', color: '#64748b', cursor: 'pointer', padding: '0.6rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>
            
            {/* Corpo do Formulário com Scroll Suave */}
            <div style={{ 
              padding: isMobile ? '1.25rem' : '1.75rem 2.25rem', 
              overflowY: 'auto', 
              flex: 1 
            }}>
              <div style={{ 
                display: 'grid', 
                gridTemplateColumns: isMobile ? '1fr' : '1.1fr 1fr', 
                gap: isMobile ? '1.5rem' : '2rem',
                alignItems: 'start'
              }}>
                {/* ============================================================ */}
                {/* COLUNA ESQUERDA: DADOS PESSOAIS, CONTATO & CHAVE PIX        */}
                {/* ============================================================ */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  
                  {/* Bloco 1: Perfil & Status */}
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ color: '#475569', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Tipo de Perfil
                      </label>
                      <select style={inputStyle} value={formData.person_type} onChange={e => setFormData({...formData, person_type: e.target.value as any})}>
                        <option value="customer">Cliente Final</option>
                        <option value="employee">Funcionário / Agente</option>
                        <option value="admin">Administrador Associado</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ color: '#475569', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Status no Sistema
                      </label>
                      <select style={inputStyle} value={formData.status} onChange={e => setFormData({...formData, status: e.target.value as any})}>
                        <option value="active">● Ativo (Liberar)</option>
                        <option value="inactive">○ Inativo (Bloquear)</option>
                      </select>
                    </div>
                  </div>

                  {/* Nome Completo */}
                  <div>
                    <label style={{ color: '#0f172a', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                      Nome Completo do Portador <span style={{ color: '#dc2626' }}>*</span>
                    </label>
                    <input 
                      placeholder="Nome completo do cliente" 
                      style={inputStyle} 
                      value={formData.name || ''} 
                      onChange={e => setFormData({...formData, name: e.target.value})} 
                    />
                  </div>

                  {/* CPF & Telefone Lado a Lado */}
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ color: '#0f172a', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        CPF (Apenas números) <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <input 
                        placeholder="000.000.000-00" 
                        maxLength={14}
                        style={inputStyle} 
                        value={formData.cpf || ''} 
                        onChange={e => setFormData({...formData, cpf: formatCpf(e.target.value)})} 
                      />
                    </div>

                    <div>
                      <label style={{ color: '#0f172a', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Telefone / WhatsApp <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <input 
                        placeholder="(00) 00000-0000" 
                        maxLength={15}
                        style={inputStyle} 
                        value={formData.phone || ''} 
                        onChange={e => setFormData({...formData, phone: formatPhone(e.target.value)})} 
                      />
                    </div>
                  </div>

                  {/* E-mail */}
                  <div>
                    <label style={{ color: '#475569', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                      E-mail (Opcional)
                    </label>
                    <input 
                      placeholder="cliente@email.com" 
                      type="email"
                      style={inputStyle} 
                      value={formData.email || ''} 
                      onChange={e => setFormData({...formData, email: e.target.value})} 
                    />
                  </div>

                  {/* CAMPO DE CHAVE PIX OBRIGATÓRIA COM VALIDAÇÃO EM TEMPO REAL */}
                  <div style={{ background: '#f8fafc', padding: '1.25rem', borderRadius: '18px', border: '1.5px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <label style={{ color: '#0f172a', fontSize: '0.8rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        CHAVE PIX PARA REPASSE <span style={{ color: '#dc2626' }}>* (Obrigatório)</span>
                      </label>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        {formData.cpf && (
                          <button
                            type="button"
                            onClick={() => handlePixChange(formData.cpf || '')}
                            style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.7rem', padding: '3px 8px', color: '#0284c7', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Copiar CPF
                          </button>
                        )}
                        {formData.phone && (
                          <button
                            type="button"
                            onClick={() => handlePixChange(formData.phone || '')}
                            style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.7rem', padding: '3px 8px', color: '#059669', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Copiar Telefone
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ position: 'relative' }}>
                      <input
                        placeholder="Digite a Chave Pix (CPF, Celular, E-mail ou Aleatória)"
                        style={{
                          ...inputStyle,
                          borderColor: pixValidation ? (pixValidation.isValid ? '#10b981' : '#ef4444') : '#cbd5e1',
                          borderWidth: pixValidation ? '2px' : '1.5px',
                          background: pixValidation ? (pixValidation.isValid ? '#f0fdf4' : '#fef2f2') : '#ffffff'
                        }}
                        value={formData.pix_key || ''}
                        onChange={e => handlePixChange(e.target.value)}
                      />
                      {pixValidation && (
                        <span style={{
                          position: 'absolute',
                          right: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          fontSize: '0.75rem',
                          fontWeight: 800,
                          color: pixValidation.isValid ? '#059669' : '#dc2626',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.3rem'
                        }}>
                          {pixValidation.isValid ? (
                            <>✓ {pixValidation.label}</>
                          ) : (
                            <>✕ Inválido</>
                          )}
                        </span>
                      )}
                    </div>

                    {pixValidation && !pixValidation.isValid && pixValidation.error && (
                      <p style={{ margin: '0.4rem 0 0', color: '#dc2626', fontSize: '0.75rem', fontWeight: 600 }}>
                        {pixValidation.error}
                      </p>
                    )}
                    {pixValidation && pixValidation.isValid && (
                      <p style={{ margin: '0.4rem 0 0', color: '#059669', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Sparkles size={13} /> Chave reconhecida: <strong>{pixValidation.label}</strong>
                      </p>
                    )}
                  </div>

                  {/* Observações */}
                  <div>
                    <label style={{ color: '#475569', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                      Memorial / Observações
                    </label>
                    <textarea 
                      placeholder="Observações complementares sobre este cliente..." 
                      style={{ ...inputStyle, minHeight: '70px', resize: 'none' }} 
                      value={formData.notes || ''} 
                      onChange={e => setFormData({...formData, notes: e.target.value})} 
                    />
                  </div>
                </div>

                {/* ============================================================ */}
                {/* COLUNA DIREITA: ENDEREÇO COMPLETO COM INTEGRAÇÃO DE CEP    */}
                {/* ============================================================ */}
                <div style={{ 
                  background: '#fffdfa', 
                  padding: isMobile ? '1.25rem' : '1.75rem', 
                  borderRadius: '24px', 
                  border: '1.5px solid #fde68a', 
                  boxShadow: '0 4px 20px -4px rgba(217,119,6,0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1.1rem'
                }}>
                  {/* Cabeçalho da Seção de Endereço */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #fef3c7', paddingBottom: '0.75rem' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#92400e', fontWeight: 900, fontSize: '0.95rem' }}>
                        <MapPin size={20} color="#d97706" /> ENDEREÇO DO CLIENTE (OPCIONAL)
                      </div>
                      <span style={{ fontSize: '0.75rem', color: '#b45309', fontWeight: 600 }}>
                        O preenchimento do endereço e CEP não é obrigatório.
                      </span>
                    </div>
                    <span style={{ background: '#fef3c7', color: '#92400e', fontSize: '0.7rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px' }}>
                      Opcional
                    </span>
                  </div>

                  {/* Campo CEP com Botão Buscar e Limpar */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                      <label style={{ color: '#78350f', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        CEP <span style={{ color: '#94a3b8', fontWeight: 600, fontSize: '0.7rem' }}>(Opcional)</span>
                      </label>
                      {cepLoading && (
                        <span style={{ fontSize: '0.75rem', color: '#b45309', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700 }}>
                          <Loader2 size={13} className="animate-spin" /> Consultando...
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <input 
                        placeholder="00000-000 (Opcional)"
                        maxLength={9}
                        style={{ ...inputStyle, flex: 1, fontWeight: 700, letterSpacing: '0.5px' }} 
                        value={formData.cep || ''} 
                        onChange={e => {
                          const formatted = formatCep(e.target.value);
                          setFormData({ ...formData, cep: formatted });
                          if (formatted.replace(/\D/g, '').length === 8 && formatted.replace(/\D/g, '') !== '00000000') {
                            handleCepLookup(formatted);
                          }
                        }}
                        onBlur={() => {
                          if (formData.cep && formData.cep.replace(/\D/g, '') !== '00000000') {
                            handleCepLookup(formData.cep);
                          }
                        }}
                      />
                      {formData.cep && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormData(prev => ({ ...prev, cep: '' }));
                            setCepStatus(null);
                          }}
                          title="Remover CEP"
                          style={{
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            borderRadius: '12px',
                            padding: '0 0.8rem',
                            color: '#64748b',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Limpar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => formData.cep && handleCepLookup(formData.cep)}
                        disabled={cepLoading || !formData.cep || formData.cep.replace(/\D/g, '') === '00000000'}
                        style={{ 
                          background: '#d97706', 
                          color: '#fff', 
                          border: 'none', 
                          borderRadius: '12px', 
                          padding: '0 1.25rem', 
                          fontWeight: 800, 
                          fontSize: '0.8rem',
                          cursor: (cepLoading || !formData.cep || formData.cep.replace(/\D/g, '') === '00000000') ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          whiteSpace: 'nowrap',
                          boxShadow: '0 2px 6px rgba(217,119,6,0.25)',
                          opacity: (cepLoading || !formData.cep || formData.cep.replace(/\D/g, '') === '00000000') ? 0.6 : 1
                        }}
                      >
                        {cepLoading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                        Buscar CEP
                      </button>
                    </div>

                    {cepStatus && (
                      <p style={{ 
                        margin: '0.4rem 0 0', 
                        fontSize: '0.75rem', 
                        fontWeight: 700, 
                        color: cepStatus.isError ? '#dc2626' : '#059669',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}>
                        {cepStatus.message}
                      </p>
                    )}
                  </div>

                  {/* Logradouro / Rua */}
                  <div>
                    <label style={{ color: '#78350f', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                      Logradouro / Rua / Avenida
                    </label>
                    <input 
                      placeholder="Ex: Rua das Flores" 
                      style={inputStyle} 
                      value={formData.address || ''} 
                      onChange={e => setFormData({ ...formData, address: e.target.value })} 
                    />
                  </div>

                  {/* Número da Casa & Complemento */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div>
                      <label style={{ color: '#78350f', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Número da Casa
                      </label>
                      <input 
                        ref={addressNumberRef}
                        placeholder="Ex: 123 ou S/N" 
                        style={inputStyle} 
                        value={formData.address_number || ''} 
                        onChange={e => setFormData({ ...formData, address_number: e.target.value })} 
                      />
                    </div>

                    <div>
                      <label style={{ color: '#78350f', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Complemento
                      </label>
                      <input 
                        placeholder="Ex: Apto 42, Bloco B" 
                        style={inputStyle} 
                        value={formData.complement || ''} 
                        onChange={e => setFormData({ ...formData, complement: e.target.value })} 
                      />
                    </div>
                  </div>

                  {/* Bairro & Cidade */}
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.1fr 1.2fr', gap: '0.75rem' }}>
                    <div>
                      <label style={{ color: '#78350f', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Bairro
                      </label>
                      <input 
                        placeholder="Ex: Centro" 
                        style={inputStyle} 
                        value={formData.neighborhood || ''} 
                        onChange={e => setFormData({ ...formData, neighborhood: e.target.value })} 
                      />
                    </div>

                    <div>
                      <label style={{ color: '#78350f', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                        Cidade
                      </label>
                      <input 
                        placeholder="Ex: São Paulo" 
                        style={inputStyle} 
                        value={formData.city || ''} 
                        onChange={e => setFormData({ ...formData, city: e.target.value })} 
                      />
                    </div>
                  </div>

                  {/* Estado (UF) */}
                  <div>
                    <label style={{ color: '#78350f', fontSize: '0.75rem', marginBottom: '0.35rem', display: 'block', fontWeight: 800, textTransform: 'uppercase' }}>
                      Estado (UF)
                    </label>
                    <input 
                      placeholder="Ex: SP, RJ, SE..." 
                      maxLength={2}
                      style={{ ...inputStyle, textTransform: 'uppercase', fontWeight: 700 }} 
                      value={formData.state || ''} 
                      onChange={e => setFormData({ ...formData, state: e.target.value.toUpperCase() })} 
                    />
                  </div>

                  {/* Resumo Dinâmico da Localização */}
                  {(formData.city || formData.address) && (
                    <div style={{ background: '#fef3c7', padding: '0.75rem 1rem', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                      <CheckCircle size={16} color="#d97706" style={{ flexShrink: 0 }} />
                      <div style={{ color: '#92400e', fontSize: '0.8rem', fontWeight: 700, lineHeight: 1.3 }}>
                        {formData.address ? `${formData.address}${formData.address_number ? `, nº ${formData.address_number}` : ''}` : ''}
                        {formData.neighborhood ? ` - ${formData.neighborhood}` : ''}
                        {formData.city ? ` (${formData.city} / ${formData.state || 'UF'})` : ''}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer Fixo com Botões de Ação */}
            <div style={{ 
              padding: isMobile ? '1rem 1.25rem' : '1.25rem 2.25rem', 
              borderTop: '1px solid #f1f5f9', 
              display: 'flex', 
              justifyContent: 'flex-end', 
              alignItems: 'center', 
              gap: '1rem',
              background: '#f8fafc',
              flexShrink: 0
            }}>
              <button 
                type="button"
                onClick={handleClose} 
                style={{ 
                  background: '#ffffff', 
                  border: '1.5px solid #cbd5e1', 
                  color: '#64748b', 
                  padding: '0.85rem 1.75rem', 
                  borderRadius: '14px', 
                  cursor: 'pointer', 
                  fontWeight: 700,
                  fontSize: '0.9rem',
                  flex: isMobile ? 1 : 'none'
                }}
              >
                Descartar
              </button>
              <button 
                type="button"
                onClick={handleSave} 
                style={{ 
                  background: '#d97706', 
                  color: '#fff', 
                  border: 'none', 
                  padding: '0.85rem 2.25rem', 
                  borderRadius: '14px', 
                  fontWeight: 800, 
                  fontSize: '0.95rem',
                  cursor: 'pointer', 
                  boxShadow: '0 4px 14px rgba(217,119,6,0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  flex: isMobile ? 1.5 : 'none'
                }}
              >
                <Check size={18} />
                {editingId ? 'Salvar Alterações' : 'Confirmar Cadastro'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PeopleManager;
