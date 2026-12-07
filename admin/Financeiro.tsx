import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  PieChart, Pie, Cell, AreaChart, Area
} from 'recharts';
import { supabase } from '../lib/supabase';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Printer,
  Calendar,
  Search,
  TrendingUp,
  TrendingDown,
  DollarSign,
  CreditCard,
  FileText,
  Activity,
  Landmark,
  Smartphone,
  Clock,
  CheckCircle2,
  X,
  RotateCcw,
  Check,
  AlertCircle,
  Layers,
  Plus,
  Trash2,
  RefreshCw,
  Building2,
  Wallet,
  ArrowDownCircle,
  ArrowUpCircle,
  Repeat,
  AlertTriangle,
  Pencil
} from 'lucide-react';
import { useAuth } from './AuthContext';
import type { FinanceEntry, LoanRequest } from './types';
import { calculateLoanFinancials } from '../lib/rates';
import { useRealtimeSync } from '../lib/useRealtimeSync';
import { RealtimeStatusBadge } from './RealtimeStatusBadge';
import { MachineSettlementAlertBanner } from './MachineSettlementAlertBanner';
import { loadCachedData, saveCachedData, withQueryTimeout } from '../lib/dataCache';

const CACHE_KEY_FINANCE = 'cmcred_cache_finance_data';
const CACHE_KEY_FINANCE_LOANS = 'cmcred_cache_finance_loans';

const INTERNAL_EXPENSE_CATEGORIES = [
  'Aluguel / Ponto',
  'Energia & Água',
  'Internet & Telefonia',
  'Folha / Salários',
  'Pró-Labore',
  'Marketing / Tráfego Pago',
  'Sistemas / Software',
  'Impostos / Contabilidade',
  'Infraestrutura',
  'Manutenção & Escritório',
  'Operacional',
  'Outros',
];

const INTERNAL_RECEIVABLE_CATEGORIES = [
  'Receita Extra Empresa',
  'Acordo / Negociação',
  'Comissão Parceiro',
  'Reembolso / Estorno',
  'Serviços Administrativos',
  'Outros',
];

const OPERATIONAL_PAYABLE_CATEGORIES = [
  'Repasse PIX Cliente',
  'Comissão Consultor',
  'Estorno Operação',
  'Taxa Adquirente / Banco',
  'Outros Operacionais',
];

const PAYMENT_METHODS = ['PIX', 'Boleto', 'Transferência', 'Cartão Corporativo', 'Dinheiro', 'Maquininha'];
const PIE_COLORS = ['#dc2626', '#d97706', '#2563eb', '#7c3aed', '#059669', '#ec4899', '#0891b2', '#64748b'];

type FinanceTab = 'overview' | 'analytics' | 'receivables' | 'internal_expenses' | 'operational_payables';
type ModalMode = null | 'internal_receivable' | 'internal_expense' | 'operational_payable';

function getTodayYMD(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  } catch {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

function extractYMD(dateStr?: string | null): string {
  if (!dateStr) return '';
  const raw = String(dateStr).trim();
  // Datas puras (YYYY-MM-DD) ou gravadas à meia-noite UTC a partir de input type="date"
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw) || /^\d{4}-\d{2}-\d{2}[T ]00:00:00/.test(raw)) {
    return raw.slice(0, 10);
  }
  // Timestamps completos com horário real: converte para fuso de Brasília (America/Sao_Paulo)
  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(parsed);
    } catch {
      return raw.slice(0, 10);
    }
  }
  return raw.slice(0, 10);
}

function resolveScope(entry: FinanceEntry): 'operational' | 'internal' {
  if (entry.scope === 'operational' || entry.scope === 'internal') return entry.scope;
  if (entry.loan_id) return 'operational';
  const cat = (entry.category || '').toLowerCase();
  if (
    cat.includes('repasse pix') ||
    cat.includes('venda cartão') ||
    cat.includes('comissão consultor') ||
    cat.includes('estorno operação') ||
    cat.includes('taxa adquirente') ||
    cat.includes('outros operacionais')
  ) {
    return 'operational';
  }
  return 'internal';
}

// Paginação segura anti-limite de 1.000 linhas do Supabase/PostgREST
async function fetchAllPaginated<T>(
  buildQuery: (from: number, to: number) => any,
  pageSize = 1000,
  maxPages = 15
): Promise<{ data: T[] | null; error: any }> {
  const allRows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const res = await buildQuery(from, to);
    if (res?.error) {
      return { data: allRows.length > 0 ? allRows : null, error: res.error };
    }
    const batch: T[] = res?.data || [];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return { data: allRows, error: null };
}

function isOverdue(entry: FinanceEntry, todayYMD: string): boolean {
  if (entry.status === 'paid') return false;
  const due = extractYMD(entry.due_date);
  return Boolean(due) && due < todayYMD;
}

function isDueToday(entry: FinanceEntry, todayYMD: string): boolean {
  if (entry.status === 'paid') return false;
  return extractYMD(entry.due_date) === todayYMD;
}

function formatBRL(val: number): string {
  return (Number(val) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDateBR(dateStr?: string | null): string {
  const ymd = extractYMD(dateStr);
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

const Financeiro: React.FC = () => {
  const { addNotification, logAudit, currentUser, authUserEmail } = useAuth();

  const isSuperAdmin =
    authUserEmail?.toLowerCase().startsWith('admin@') ||
    currentUser?.email?.toLowerCase() === 'caique@cmcred.com.br' ||
    currentUser?.perfil === 'admin' ||
    currentUser?.perfil === 'manager';

  const [data, setData] = useState<FinanceEntry[]>(() => loadCachedData<FinanceEntry[]>(CACHE_KEY_FINANCE, []) || []);
  const [loans, setLoans] = useState<LoanRequest[]>(() => loadCachedData<LoanRequest[]>(CACHE_KEY_FINANCE_LOANS, []) || []);
  const [loading, setLoading] = useState<boolean>(() => !(loadCachedData<FinanceEntry[]>(CACHE_KEY_FINANCE)?.length));
  const dataRef = React.useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);
  const [syncing, setSyncing] = useState(false);
  const [replicating, setReplicating] = useState(false);

  // Modais de cadastro / edição manual separados
  const [showModal, setShowModal] = useState<ModalMode>(null);
  const [editingEntry, setEditingEntry] = useState<FinanceEntry | null>(null);
  const [formData, setFormData] = useState({
    description: '',
    amount: '',
    due_date: getTodayYMD(),
    category: 'Aluguel / Ponto',
    status: 'pending' as 'pending' | 'paid',
    cost_type: 'fixed' as 'fixed' | 'variable',
    payment_method: 'PIX',
    is_recurring: false,
    notes: ''
  });

  const openModal = (mode: Exclude<ModalMode, null>) => {
    setEditingEntry(null);
    const defaultCategory =
      mode === 'internal_expense'
        ? INTERNAL_EXPENSE_CATEGORIES[0]
        : mode === 'internal_receivable'
          ? INTERNAL_RECEIVABLE_CATEGORIES[0]
          : OPERATIONAL_PAYABLE_CATEGORIES[1];

    setFormData({
      description: '',
      amount: '',
      due_date: getTodayYMD(),
      category: defaultCategory,
      status: 'pending',
      cost_type: 'fixed',
      payment_method: 'PIX',
      is_recurring: false,
      notes: ''
    });
    setShowModal(mode);
  };

  const openEditModal = (entry: FinanceEntry) => {
    if (!isSuperAdmin || entry.loan_id) return;
    const scope = resolveScope(entry);
    const mode: Exclude<ModalMode, null> =
      entry.type === 'receivable'
        ? 'internal_receivable'
        : scope === 'operational'
          ? 'operational_payable'
          : 'internal_expense';

    setEditingEntry(entry);
    setFormData({
      description: entry.description || '',
      amount: String(Number(entry.amount || 0).toFixed(2)),
      due_date: extractYMD(entry.due_date) || getTodayYMD(),
      category: entry.category || (mode === 'internal_expense' ? INTERNAL_EXPENSE_CATEGORIES[0] : INTERNAL_RECEIVABLE_CATEGORIES[0]),
      status: entry.status === 'paid' ? 'paid' : 'pending',
      cost_type: entry.cost_type === 'variable' ? 'variable' : 'fixed',
      payment_method: entry.payment_method || 'PIX',
      is_recurring: Boolean(entry.is_recurring),
      notes: entry.notes || ''
    });
    setShowModal(mode);
  };

  // Abas separadas: Visão Geral | Métricas Empréstimos | Contas a Receber | Despesas Internas | Contas a Pagar Operacionais
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');

  // Filtros temporais
  const [dateRange, setDateRange] = useState<'day' | 'week' | 'month' | 'year' | 'all' | 'custom'>('month');
  const [customRange, setCustomRange] = useState({ start: '', end: '' });

  // Filtros da aba Métricas dos Empréstimos
  const [analyticsSearch, setAnalyticsSearch] = useState('');
  const [analyticsTypeFilter, setAnalyticsTypeFilter] = useState('all');

  // Filtros da aba Contas a Receber
  const [recSearch, setRecSearch] = useState('');
  const [recScopeFilter, setRecScopeFilter] = useState<'all' | 'operational' | 'internal'>('all');
  const [recStatusFilter, setRecStatusFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');

  // Filtros da aba Despesas Internas da Empresa
  const [expSearch, setExpSearch] = useState('');
  const [expStatusFilter, setExpStatusFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');
  const [expCostTypeFilter, setExpCostTypeFilter] = useState<'all' | 'fixed' | 'variable'>('all');
  const [expCategoryFilter, setExpCategoryFilter] = useState('all');

  // Filtros da aba Contas a Pagar Operacionais
  const [opPaySearch, setOpPaySearch] = useState('');
  const [opPayStatusFilter, setOpPayStatusFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');

  const todayYMD = getTodayYMD();

  // Calcula os limites exatos (início e fim) do período selecionado
  const getPeriodBounds = useCallback((): { startYMD: string | null; endYMD: string | null } => {
    const [ty, tm, td] = todayYMD.split('-').map(Number);
    if (dateRange === 'day') {
      return { startYMD: todayYMD, endYMD: todayYMD };
    }
    if (dateRange === 'week') {
      const start = new Date(ty, tm - 1, td - 6);
      const startYMD = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
      return { startYMD, endYMD: todayYMD };
    }
    if (dateRange === 'month') {
      const lastDay = new Date(ty, tm, 0).getDate();
      const mm = String(tm).padStart(2, '0');
      return { startYMD: `${ty}-${mm}-01`, endYMD: `${ty}-${mm}-${String(lastDay).padStart(2, '0')}` };
    }
    if (dateRange === 'year') {
      return { startYMD: `${ty}-01-01`, endYMD: `${ty}-12-31` };
    }
    if (dateRange === 'custom' && customRange.start && customRange.end) {
      return { startYMD: customRange.start, endYMD: customRange.end };
    }
    return { startYMD: null, endYMD: null };
  }, [dateRange, customRange, todayYMD]);

  // Buscar dados integrados do Supabase com paginação completa (>1.000 linhas) e inclusão permanente de contas vencidas pendentes
  const fetchData = useCallback(async (isSilent = false) => {
    if (!isSilent && dataRef.current.length === 0) {
      setLoading(true);
    }
    const safetyTimer = setTimeout(() => setLoading(false), 3500);

    try {
      const { startYMD, endYMD } = getPeriodBounds();
      const startIso = startYMD ? `${startYMD}T00:00:00-03:00` : null;
      const endIso = endYMD ? `${endYMD}T23:59:59-03:00` : null;

      // 1. Lançamentos do período selecionado (paginado sem limite de 1.000 linhas)
      const periodFinancePromise = fetchAllPaginated<FinanceEntry>((from, to) => {
        let q = supabase.from('finance').select('*').order('due_date', { ascending: false }).range(from, to);
        if (startYMD) q = q.gte('due_date', `${startYMD}T00:00:00`);
        if (endYMD) q = q.lte('due_date', `${endYMD}T23:59:59`);
        return q;
      });

      // 2. Contas PENDENTES anteriores ao período (garante que contas VENCIDAS/ATRASADAS de meses anteriores NUNCA sumam!)
      const overduePendingPromise = startYMD
        ? fetchAllPaginated<FinanceEntry>((from, to) =>
            supabase
              .from('finance')
              .select('*')
              .neq('status', 'paid')
              .lt('due_date', `${startYMD}T00:00:00`)
              .order('due_date', { ascending: true })
              .range(from, to)
          )
        : Promise.resolve({ data: [] as FinanceEntry[], error: null });

      // 3. Empréstimos do período selecionado (paginado sem limite de 1.000 linhas)
      const loansPromise = fetchAllPaginated<any>((from, to) => {
        let q = supabase
          .from('loans')
          .select('*, leads(name), customers(name), banks(name), machines(name, fee_percentage, installment_fees, liquidation_days)')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (startIso) q = q.gte('created_at', startIso);
        if (endIso) q = q.lte('created_at', endIso);
        return q;
      });

      const [financeRes, overdueRes, loansRes] = await withQueryTimeout(
        Promise.all([periodFinancePromise, overduePendingPromise, loansPromise]),
        20000,
        [{ data: null, error: null }, { data: null, error: null }, { data: null, error: null }]
      );

      if (financeRes?.data !== null) {
        const mergedMap = new Map<string, FinanceEntry>();
        (financeRes.data || []).forEach(item => mergedMap.set(item.id, item));
        (overdueRes?.data || []).forEach(item => {
          if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
        });
        const mergedFinance = Array.from(mergedMap.values()).sort((a, b) =>
          extractYMD(b.due_date).localeCompare(extractYMD(a.due_date))
        );

        // Proteção contra falha transitória de JWT: só sobrescreve com vazio se não houve erro na query
        if (mergedFinance.length > 0 || !financeRes.error) {
          setData(mergedFinance);
          if (mergedFinance.length > 0) {
            saveCachedData(CACHE_KEY_FINANCE, mergedFinance);
          }
        }
      }

      if (loansRes?.data !== null) {
        const mappedLoans = (loansRes.data || []).map((l: any) => ({
          ...l,
          lead_name: l.leads?.name || l.customers?.name || 'Cliente Identificado',
          bank_name: l.banks?.name,
          machine_name: l.machines?.name
        }));
        if (mappedLoans.length > 0 || !loansRes.error) {
          setLoans(mappedLoans);
          if (mappedLoans.length > 0) {
            saveCachedData(CACHE_KEY_FINANCE_LOANS, mappedLoans);
          }
        }
      }
    } catch (err: any) {
      console.error('Erro ao buscar dados financeiros:', err);
    } finally {
      clearTimeout(safetyTimer);
      setLoading(false);
    }
  }, [getPeriodBounds]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Sincronização em tempo real com Auto-Heal
  const { syncStatus, lastSyncTime, forceSync } = useRealtimeSync({
    tables: ['finance', 'loans'],
    onDataChange: fetchData,
    heartbeatIntervalMs: 45000,
  });

  // Helper de inserção segura com fallback para colunas básicas (zero quebra caso migração SQL ainda não tenha rodado)
  const insertFinanceSafe = async (rowsFull: any[], rowsCore: any[]) => {
    let { error } = await supabase.from('finance').insert(rowsFull);
    if (error && String(error.message || '').toLowerCase().includes('column')) {
      const retry = await supabase.from('finance').insert(rowsCore);
      error = retry.error;
    }
    if (error && supabaseAdmin) {
      let adminRes = await supabaseAdmin.from('finance').insert(rowsFull);
      if (adminRes.error && String(adminRes.error.message || '').toLowerCase().includes('column')) {
        adminRes = await supabaseAdmin.from('finance').insert(rowsCore);
      }
      error = adminRes.error;
    }
    return error;
  };

  // Sincronizar empréstimos com a tabela financeira (escopo operacional)
  const handleSyncLoansToFinance = async () => {
    try {
      setSyncing(true);
      const existingLoanIds = new Set(data.filter(d => d.loan_id).map(d => d.loan_id));
      const entriesCore: any[] = [];
      const entriesFull: any[] = [];

      for (const loan of loans) {
        if (!existingLoanIds.has(loan.id) && loan.status !== 'rejected') {
          const fin = calculateLoanFinancials(loan);
          const loanDate = (loan.created_at || new Date().toISOString()).split('T')[0];
          const clientName = loan.lead_name || 'Cliente';

          const payCore = {
            loan_id: loan.id,
            description: `Repasse PIX ao Cliente: ${clientName}`,
            amount: fin.netAmount,
            gross_amount: fin.grossAmount,
            due_date: loanDate,
            type: 'payable',
            status: loan.status === 'completed' ? 'paid' : 'pending',
            category: 'Repasse PIX Cliente',
            machine_id: loan.machine_id || null
          };
          const recCore = {
            loan_id: loan.id,
            description: `Entrada Operação Cartão (${fin.installments}x) [${fin.cardBrand}]: ${clientName}`,
            amount: fin.machineNetReceipt,
            gross_amount: fin.grossAmount,
            due_date: fin.settlementDueDate || loanDate,
            type: 'receivable',
            status: fin.isSettled ? 'paid' : 'pending',
            category: 'Venda Cartão de Crédito',
            machine_id: loan.machine_id || null
          };

          entriesCore.push(payCore, recCore);
          entriesFull.push(
            { ...payCore, scope: 'operational', payment_method: 'PIX', paid_at: loan.status === 'completed' ? new Date().toISOString() : null },
            { ...recCore, scope: 'operational', payment_method: 'Maquininha', paid_at: fin.isSettled ? new Date().toISOString() : null }
          );
        }
      }

      if (entriesCore.length > 0) {
        const error = await insertFinanceSafe(entriesFull, entriesCore);
        if (error) throw error;
        addNotification(`Sincronização concluída! ${entriesCore.length} lançamentos operacionais gerados com precisão.`, 'sucesso');
        await logAudit('sincronização_financeira', `Sincronizados ${entriesCore.length} registros de empréstimos no financeiro`);
        fetchData();
      } else {
        addNotification('Todas as operações de empréstimos já estão sincronizadas com o financeiro!', 'info');
      }
    } catch (err: any) {
      console.error('Erro na sincronização:', err);
      addNotification('Erro ao sincronizar com financeiro: ' + err.message, 'alerta');
    } finally {
      setSyncing(false);
    }
  };

  // DAR BAIXA / ESTORNAR BAIXA (Restrito: Consultores não podem estornar)
  const handleToggleStatus = async (entry: FinanceEntry) => {
    if (entry.status === 'paid' && !isSuperAdmin) {
      addNotification('Apenas administradores possuem permissão para estornar baixas (Proteção de Auditoria CM CRED).', 'alerta');
      return;
    }

    const newStatus = entry.status === 'paid' ? 'pending' : 'paid';
    const paidAtValue = newStatus === 'paid' ? new Date().toISOString() : null;
    const actionLabel = newStatus === 'paid' ? 'Baixa registrada' : 'Baixa estornada';

    try {
      let { error } = await supabase
        .from('finance')
        .update({ status: newStatus, paid_at: paidAtValue })
        .eq('id', entry.id);

      if (error && String(error.message || '').toLowerCase().includes('column')) {
        const retry = await supabase.from('finance').update({ status: newStatus }).eq('id', entry.id);
        error = retry.error;
      }

      if (error && supabaseAdmin) {
        let adminRes = await supabaseAdmin
          .from('finance')
          .update({ status: newStatus, paid_at: paidAtValue })
          .eq('id', entry.id);
        if (adminRes.error && String(adminRes.error.message || '').toLowerCase().includes('column')) {
          adminRes = await supabaseAdmin.from('finance').update({ status: newStatus }).eq('id', entry.id);
        }
        error = adminRes.error;
      }

      if (error) throw error;

      setData(prev => prev.map(item => (item.id === entry.id ? { ...item, status: newStatus, paid_at: paidAtValue } : item)));
      addNotification(`${actionLabel} com sucesso: ${entry.description}`, 'sucesso');
      await logAudit('baixa_financeira', `${actionLabel} para R$ ${Number(entry.amount).toFixed(2)} (${entry.description})`);
    } catch (err: any) {
      console.error('Erro ao atualizar status:', err);
      addNotification('Erro ao atualizar baixa: ' + err.message, 'alerta');
    }
  };

  // Excluir Lançamento Manual (Restrito estritamente a administradores)
  const handleDeleteEntry = async (id: string, desc: string) => {
    if (!isSuperAdmin) {
      addNotification('Apenas administradores possuem permissão para excluir registros financeiros.', 'alerta');
      return;
    }
    if (!window.confirm(`Deseja realmente remover o lançamento "${desc}"?`)) return;
    try {
      let { error } = await supabase.from('finance').delete().eq('id', id);
      if (error && supabaseAdmin) {
        const adminRes = await supabaseAdmin.from('finance').delete().eq('id', id);
        error = adminRes.error;
      }
      if (error) throw error;

      setData(prev => prev.filter(d => d.id !== id));
      addNotification('Lançamento removido com sucesso!', 'sucesso');
      await logAudit('exclusão_financeira', `Lançamento removido: ${desc} (ID: ${id})`);
    } catch (err: any) {
      console.error('Erro ao excluir lançamento:', err);
      addNotification('Erro ao excluir lançamento: ' + err.message, 'alerta');
    }
  };

  // Inserir ou Editar Lançamento Manual (Despesa Interna / Conta a Receber Empresa / Conta a Pagar Operacional)
  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showModal) return;
    try {
      const amountVal = Number(parseFloat(formData.amount).toFixed(2));
      if (isNaN(amountVal) || amountVal <= 0) {
        addNotification('Informe um valor numérico válido', 'alerta');
        return;
      }

      const type: 'payable' | 'receivable' = showModal === 'internal_receivable' ? 'receivable' : 'payable';
      const scope: 'internal' | 'operational' = showModal === 'operational_payable' ? 'operational' : 'internal';

      const coreEntry = {
        description: formData.description.trim(),
        amount: amountVal,
        due_date: formData.due_date,
        category: formData.category,
        type,
        status: formData.status
      };

      const fullEntry = {
        ...coreEntry,
        scope,
        cost_type: showModal === 'internal_expense' ? formData.cost_type : null,
        payment_method: formData.payment_method,
        paid_at: formData.status === 'paid' ? (editingEntry?.paid_at || new Date().toISOString()) : null,
        is_recurring: showModal === 'internal_expense' ? formData.is_recurring : false,
        notes: formData.notes.trim() || null
      };

      const labelMap = {
        internal_receivable: 'Conta a Receber da Empresa',
        internal_expense: 'Despesa Interna da Empresa',
        operational_payable: 'Conta a Pagar Operacional'
      };

      if (editingEntry) {
        let { error } = await supabase.from('finance').update(fullEntry).eq('id', editingEntry.id);
        if (error && String(error.message || '').toLowerCase().includes('column')) {
          const retry = await supabase.from('finance').update(coreEntry).eq('id', editingEntry.id);
          error = retry.error;
        }
        if (error && supabaseAdmin) {
          let adminRes = await supabaseAdmin.from('finance').update(fullEntry).eq('id', editingEntry.id);
          if (adminRes.error && String(adminRes.error.message || '').toLowerCase().includes('column')) {
            adminRes = await supabaseAdmin.from('finance').update(coreEntry).eq('id', editingEntry.id);
          }
          error = adminRes.error;
        }
        if (error) throw error;

        addNotification(`${labelMap[showModal]} atualizada com sucesso!`, 'sucesso');
        await logAudit('edição_financeira', `${labelMap[showModal]} editada: ${formData.description} - R$ ${amountVal.toFixed(2)} (${formData.status})`);
      } else {
        const error = await insertFinanceSafe([fullEntry], [coreEntry]);
        if (error) throw error;

        addNotification(`${labelMap[showModal]} registrada com sucesso!`, 'sucesso');
        await logAudit('criação', `${labelMap[showModal]}: ${formData.description} - R$ ${amountVal.toFixed(2)} (${formData.status})`);
      }

      setEditingEntry(null);
      setShowModal(null);
      fetchData();
    } catch (err: any) {
      addNotification('Erro ao salvar lançamento: ' + err.message, 'alerta');
    }
  };

  // Replicar Despesas Internas Recorrentes (Fixas) para o próximo mês com proteção ANTI-DUPLICAÇÃO
  const handleReplicateRecurring = async () => {
    if (!isSuperAdmin) return;
    const allRecurringCandidates = data.filter(
      d => d.type === 'payable' && resolveScope(d) === 'internal' && (d.is_recurring || d.cost_type === 'fixed')
    );

    if (allRecurringCandidates.length === 0) {
      addNotification('Nenhuma despesa interna fixa/recorrente encontrada neste período para replicar.', 'info');
      return;
    }

    // Deduplica por (descrição + categoria), pegando sempre a ocorrência mais recente de cada despesa fixa
    const latestByKey = new Map<string, FinanceEntry>();
    allRecurringCandidates.forEach(item => {
      const key = `${item.description.trim().toLowerCase()}::${(item.category || '').trim().toLowerCase()}`;
      const existing = latestByKey.get(key);
      if (!existing || extractYMD(item.due_date) > extractYMD(existing.due_date)) {
        latestByKey.set(key, item);
      }
    });

    const uniqueTemplates = Array.from(latestByKey.values());

    // Calcula datas destino no mês seguinte e verifica duplicação na base antes de inserir
    const planned = uniqueTemplates.map(item => {
      const baseYMD = extractYMD(item.due_date) || getTodayYMD();
      const [y, m, d] = baseYMD.split('-').map(Number);
      const nextDate = new Date(y, m, Math.min(d || 10, 28));
      const nextDue = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`;
      return { item, nextDue, targetYM: nextDue.slice(0, 7) };
    });

    try {
      setReplicating(true);
      const minTargetDue = planned.map(p => p.targetYM + '-01').sort()[0];
      const { data: existingFuture } = await supabase
        .from('finance')
        .select('description, category, due_date, type')
        .eq('type', 'payable')
        .gte('due_date', `${minTargetDue}T00:00:00`);

      const existingKeys = new Set(
        (existingFuture || []).map((e: any) =>
          `${String(e.description || '').trim().toLowerCase()}::${String(e.category || '').trim().toLowerCase()}::${extractYMD(e.due_date).slice(0, 7)}`
        )
      );

      const toCreate = planned.filter(p => {
        const k = `${p.item.description.trim().toLowerCase()}::${(p.item.category || '').trim().toLowerCase()}::${p.targetYM}`;
        return !existingKeys.has(k);
      });

      const skippedCount = planned.length - toCreate.length;
      if (toCreate.length === 0) {
        addNotification('Todas as despesas fixas já estão lançadas no próximo mês (proteção anti-duplicação).', 'info');
        return;
      }

      const confirmMsg = skippedCount > 0
        ? `Deseja lançar ${toCreate.length} despesa(s) fixa(s) nova(s) para o próximo mês? (${skippedCount} já existente(s) serão ignoradas para evitar duplicidade).`
        : `Deseja lançar ${toCreate.length} despesa(s) fixa(s)/recorrente(s) como PENDENTES para o próximo mês?`;

      if (!window.confirm(confirmMsg)) {
        return;
      }

      const rowsCore: any[] = [];
      const rowsFull: any[] = [];

      toCreate.forEach(({ item, nextDue }) => {
        const core = {
          description: item.description,
          amount: Number(Number(item.amount).toFixed(2)),
          due_date: nextDue,
          category: item.category || 'Operacional',
          type: 'payable',
          status: 'pending'
        };
        rowsCore.push(core);
        rowsFull.push({
          ...core,
          scope: 'internal',
          cost_type: 'fixed',
          payment_method: item.payment_method || 'PIX',
          is_recurring: true,
          notes: item.notes || 'Replicada automaticamente (Despesa Fixa Mensal)'
        });
      });

      const error = await insertFinanceSafe(rowsFull, rowsCore);
      if (error) throw error;

      addNotification(
        `${rowsCore.length} despesa(s) fixa(s) replicada(s) para o próximo mês!${skippedCount > 0 ? ` (${skippedCount} já existiam)` : ''}`,
        'sucesso'
      );
      await logAudit('replicação_despesas_fixas', `Replicadas ${rowsCore.length} despesas internas recorrentes para o próximo mês`);
      fetchData();
    } catch (err: any) {
      addNotification('Erro ao replicar despesas fixas: ' + err.message, 'alerta');
    } finally {
      setReplicating(false);
    }
  };

  // =========================================================================
  // CÁLCULOS ESTATÍSTICOS CONSOLIDADOS (PRECISÃO CENTESIMAL + SEPARAÇÃO TOTAL)
  // =========================================================================
  const stats = useMemo(() => {
    // 1. Métricas Diretas dos Empréstimos Realizados (ignora contratos rejeitados para exatidão contábil)
    let totalPixRepassado = 0;
    let totalBrutoCartao = 0;
    let totalLucroOperacoes = 0;
    let totalRetencaoMaquinas = 0;
    let totalLiquidoMaquinas = 0;
    const validLoans = loans.filter(l => l.status !== 'rejected');
    const totalContratos = validLoans.length;

    const modalidadeStats: Record<string, { count: number; volumePix: number; volumeBruto: number; lucro: number }> = {};
    const machineStats: Record<string, { name: string; count: number; volumeBruto: number; retencao: number; liquidoReceber: number; lucro: number }> = {};
    const installmentStats: Record<string, { count: number; volumeBruto: number }> = {
      '1x a 6x': { count: 0, volumeBruto: 0 },
      '7x a 12x': { count: 0, volumeBruto: 0 },
      '13x a 18x': { count: 0, volumeBruto: 0 }
    };
    const dailyData: Record<string, { sortKey: string; date: string; volumePix: number; lucro: number; volumeBruto: number }> = {};

    validLoans.forEach(l => {
      const fin = calculateLoanFinancials(l);
      totalPixRepassado += fin.netAmount;
      totalBrutoCartao += fin.grossAmount;
      totalLucroOperacoes += fin.companyNetProfit;
      totalRetencaoMaquinas += fin.machineFeeAmount;
      totalLiquidoMaquinas += fin.machineNetReceipt;

      const mod = (l.type || 'Cartão').toUpperCase();
      if (!modalidadeStats[mod]) modalidadeStats[mod] = { count: 0, volumePix: 0, volumeBruto: 0, lucro: 0 };
      modalidadeStats[mod].count += 1;
      modalidadeStats[mod].volumePix += fin.netAmount;
      modalidadeStats[mod].volumeBruto += fin.grossAmount;
      modalidadeStats[mod].lucro += fin.companyNetProfit;

      const mName = l.machine_name || 'Direto / Sem Maquininha';
      if (!machineStats[mName]) machineStats[mName] = { name: mName, count: 0, volumeBruto: 0, retencao: 0, liquidoReceber: 0, lucro: 0 };
      machineStats[mName].count += 1;
      machineStats[mName].volumeBruto += fin.grossAmount;
      machineStats[mName].retencao += fin.machineFeeAmount;
      machineStats[mName].liquidoReceber += fin.machineNetReceipt;
      machineStats[mName].lucro += fin.companyNetProfit;

      const inst = fin.installments;
      if (inst <= 6) {
        installmentStats['1x a 6x'].count += 1;
        installmentStats['1x a 6x'].volumeBruto += fin.grossAmount;
      } else if (inst <= 12) {
        installmentStats['7x a 12x'].count += 1;
        installmentStats['7x a 12x'].volumeBruto += fin.grossAmount;
      } else {
        installmentStats['13x a 18x'].count += 1;
        installmentStats['13x a 18x'].volumeBruto += fin.grossAmount;
      }

      const dt = new Date(l.created_at);
      const sortKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const date = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      if (!dailyData[sortKey]) dailyData[sortKey] = { sortKey, date, volumePix: 0, lucro: 0, volumeBruto: 0 };
      dailyData[sortKey].volumePix += fin.netAmount;
      dailyData[sortKey].lucro += fin.companyNetProfit;
      dailyData[sortKey].volumeBruto += fin.grossAmount;
    });

    const ticketMedio = totalContratos > 0 ? totalPixRepassado / totalContratos : 0;
    const margemMediaLucro = totalBrutoCartao > 0 ? (totalLucroOperacoes / totalBrutoCartao) * 100 : 0;
    const evolutionChart = Object.values(dailyData)
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .map(({ date, volumePix, lucro, volumeBruto }) => ({
        date,
        volumePix: Number(volumePix.toFixed(2)),
        lucro: Number(lucro.toFixed(2)),
        volumeBruto: Number(volumeBruto.toFixed(2))
      }));

    // 2. Separação Rigorosa do Fluxo Financeiro
    const sumAmount = (arr: FinanceEntry[]) => Number(arr.reduce((s, c) => s + (Number(c.amount) || 0), 0).toFixed(2));

    // A) CONTAS A RECEBER (Operações + Empresa)
    const allReceivables = data.filter(d => d.type === 'receivable');
    const opReceivables = allReceivables.filter(d => resolveScope(d) === 'operational');
    const intReceivables = allReceivables.filter(d => resolveScope(d) === 'internal');

    const receberHoje = sumAmount(allReceivables.filter(d => isDueToday(d, todayYMD)));
    const receberVencido = sumAmount(allReceivables.filter(d => isOverdue(d, todayYMD)));
    const receberPendente = sumAmount(allReceivables.filter(d => d.status !== 'paid'));
    const receberBaixado = sumAmount(allReceivables.filter(d => d.status === 'paid'));
    const receberGeral = Number((receberPendente + receberBaixado).toFixed(2));

    const receberOpPendente = sumAmount(opReceivables.filter(d => d.status !== 'paid'));
    const receberIntPendente = sumAmount(intReceivables.filter(d => d.status !== 'paid'));
    const receberIntBaixado = sumAmount(intReceivables.filter(d => d.status === 'paid'));

    // B) DESPESAS INTERNAS DA EMPRESA (Separadas dos repasses PIX!)
    const internalExpenses = data.filter(d => d.type === 'payable' && resolveScope(d) === 'internal');
    const expHoje = sumAmount(internalExpenses.filter(d => isDueToday(d, todayYMD)));
    const expVencido = sumAmount(internalExpenses.filter(d => isOverdue(d, todayYMD)));
    const expPendente = sumAmount(internalExpenses.filter(d => d.status !== 'paid'));
    const expBaixado = sumAmount(internalExpenses.filter(d => d.status === 'paid'));
    const expGeral = Number((expPendente + expBaixado).toFixed(2));
    const expFixas = sumAmount(internalExpenses.filter(d => d.cost_type === 'fixed' || d.is_recurring));
    const expVariaveis = sumAmount(internalExpenses.filter(d => d.cost_type === 'variable' && !d.is_recurring));
    const expSemClassificacao = Number(Math.max(0, expGeral - expFixas - expVariaveis).toFixed(2));

    // Distribuição por categoria exclusivamente das Despesas Internas
    const internalCatMap: Record<string, number> = {};
    internalExpenses.forEach(d => {
      const cat = d.category || 'Outros';
      internalCatMap[cat] = Number(((internalCatMap[cat] || 0) + (Number(d.amount) || 0)).toFixed(2));
    });
    const internalExpenseCategories = Object.entries(internalCatMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    // C) CONTAS A PAGAR OPERACIONAIS (Repasses PIX, Comissões, Estornos)
    const operationalPayables = data.filter(d => d.type === 'payable' && resolveScope(d) === 'operational');
    const opPayHoje = sumAmount(operationalPayables.filter(d => isDueToday(d, todayYMD)));
    const opPayVencido = sumAmount(operationalPayables.filter(d => isOverdue(d, todayYMD)));
    const opPayPendente = sumAmount(operationalPayables.filter(d => d.status !== 'paid'));
    const opPayBaixado = sumAmount(operationalPayables.filter(d => d.status === 'paid'));
    const opPayGeral = Number((opPayPendente + opPayBaixado).toFixed(2));

    // D) Lucro Líquido Real CM CRED no período (Exatidão Centesimal Preservada):
    // Lucro Líquido dos Empréstimos + Receitas Internas Baixadas - Despesas Internas Baixadas
    const saldoLucroReal = Number((totalLucroOperacoes + receberIntBaixado - expBaixado).toFixed(2));

    return {
      totalPixRepassado: Number(totalPixRepassado.toFixed(2)),
      totalBrutoCartao: Number(totalBrutoCartao.toFixed(2)),
      totalLucroOperacoes: Number(totalLucroOperacoes.toFixed(2)),
      totalRetencaoMaquinas: Number(totalRetencaoMaquinas.toFixed(2)),
      totalLiquidoMaquinas: Number(totalLiquidoMaquinas.toFixed(2)),
      totalContratos,
      ticketMedio: Number(ticketMedio.toFixed(2)),
      margemMediaLucro: Number(margemMediaLucro.toFixed(2)),
      modalidadeList: Object.entries(modalidadeStats).map(([name, val]) => ({ name, ...val })),
      machineList: Object.values(machineStats),
      installmentList: Object.entries(installmentStats).map(([name, val]) => ({ name, ...val })),
      evolutionChart,
      // Contas a Receber
      receivablesCount: allReceivables.length,
      receberHoje,
      receberVencido,
      receberPendente,
      receberBaixado,
      receberGeral,
      receberOpPendente,
      receberIntPendente,
      receberIntBaixado,
      // Despesas Internas
      internalExpensesCount: internalExpenses.length,
      expHoje,
      expVencido,
      expPendente,
      expBaixado,
      expGeral,
      expFixas,
      expVariaveis,
      expSemClassificacao,
      internalExpenseCategories,
      // Contas a Pagar Operacionais
      operationalPayablesCount: operationalPayables.length,
      opPayHoje,
      opPayVencido,
      opPayPendente,
      opPayBaixado,
      opPayGeral,
      // DRE
      saldoLucroReal,
      // Listas base
      allReceivables,
      internalExpenses,
      operationalPayables
    };
  }, [loans, data, todayYMD]);

  // =========================================================================
  // LISTAS FILTRADAS POR ABA
  // =========================================================================
  const filteredLoans = useMemo(() => {
    return loans.filter(l => {
      const s = analyticsSearch.toLowerCase();
      const matchText =
        (l.lead_name || '').toLowerCase().includes(s) ||
        (l.machine_name || '').toLowerCase().includes(s) ||
        (l.id || '').toLowerCase().includes(s);
      const matchType = analyticsTypeFilter === 'all' || (l.type || 'cartão').toLowerCase() === analyticsTypeFilter.toLowerCase();
      return matchText && matchType;
    });
  }, [loans, analyticsSearch, analyticsTypeFilter]);

  const filteredReceivables = useMemo(() => {
    return stats.allReceivables.filter(item => {
      const s = recSearch.toLowerCase();
      const matchSearch =
        item.description.toLowerCase().includes(s) ||
        (item.category || '').toLowerCase().includes(s) ||
        (item.notes || '').toLowerCase().includes(s);
      const scope = resolveScope(item);
      const matchScope = recScopeFilter === 'all' || scope === recScopeFilter;
      let matchStatus = true;
      if (recStatusFilter === 'paid') matchStatus = item.status === 'paid';
      else if (recStatusFilter === 'pending') matchStatus = item.status !== 'paid';
      else if (recStatusFilter === 'overdue') matchStatus = isOverdue(item, todayYMD);
      return matchSearch && matchScope && matchStatus;
    });
  }, [stats.allReceivables, recSearch, recScopeFilter, recStatusFilter, todayYMD]);

  const filteredInternalExpenses = useMemo(() => {
    return stats.internalExpenses.filter(item => {
      const s = expSearch.toLowerCase();
      const matchSearch =
        item.description.toLowerCase().includes(s) ||
        (item.category || '').toLowerCase().includes(s) ||
        (item.notes || '').toLowerCase().includes(s);
      let matchStatus = true;
      if (expStatusFilter === 'paid') matchStatus = item.status === 'paid';
      else if (expStatusFilter === 'pending') matchStatus = item.status !== 'paid';
      else if (expStatusFilter === 'overdue') matchStatus = isOverdue(item, todayYMD);
      const matchCostType =
        expCostTypeFilter === 'all' ||
        (expCostTypeFilter === 'fixed' && (item.cost_type === 'fixed' || item.is_recurring)) ||
        (expCostTypeFilter === 'variable' && item.cost_type === 'variable');
      const matchCategory = expCategoryFilter === 'all' || (item.category || 'Outros') === expCategoryFilter;
      return matchSearch && matchStatus && matchCostType && matchCategory;
    });
  }, [stats.internalExpenses, expSearch, expStatusFilter, expCostTypeFilter, expCategoryFilter, todayYMD]);

  const filteredOperationalPayables = useMemo(() => {
    return stats.operationalPayables.filter(item => {
      const s = opPaySearch.toLowerCase();
      const matchSearch =
        item.description.toLowerCase().includes(s) ||
        (item.category || '').toLowerCase().includes(s);
      let matchStatus = true;
      if (opPayStatusFilter === 'paid') matchStatus = item.status === 'paid';
      else if (opPayStatusFilter === 'pending') matchStatus = item.status !== 'paid';
      else if (opPayStatusFilter === 'overdue') matchStatus = isOverdue(item, todayYMD);
      return matchSearch && matchStatus;
    });
  }, [stats.operationalPayables, opPaySearch, opPayStatusFilter, todayYMD]);

  // =========================================================================
  // GERAÇÃO PROFISSIONAL DO RELATÓRIO PDF (SEÇÕES SEPARADAS)
  // =========================================================================
  const generateFinancialPDF = async () => {
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as any;
      const dateStr = new Date().toLocaleDateString('pt-BR');
      const timeStr = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

      doc.setFillColor(217, 119, 6);
      doc.rect(0, 0, 210, 6, 'F');
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 6, 210, 36, 'F');

      try {
        const logoImg = new Image();
        logoImg.crossOrigin = 'anonymous';
        logoImg.src = '/cmcred-logo.png';
        await new Promise((resolve) => {
          logoImg.onload = resolve;
          logoImg.onerror = resolve;
        });
        if (logoImg.complete && logoImg.naturalWidth > 0) {
          doc.addImage(logoImg, 'PNG', 14, 12, 28, 10);
        }
      } catch {}

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('CM CRED', 48, 20);
      doc.setFontSize(8.5);
      doc.setTextColor(217, 119, 6);
      doc.text('SOLUÇÕES FINANCEIRAS & CRÉDITO', 48, 26);
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.setFont('helvetica', 'normal');
      doc.text('RELATÓRIO FINANCEIRO SEPARADO • RECEBÍVEIS, DESPESAS INTERNAS & OPERAÇÕES', 48, 33);

      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text(`EMISSÃO: ${dateStr} às ${timeStr}`, 148, 20);
      doc.text(`PERÍODO: ${dateRange.toUpperCase()}`, 148, 26);

      let y = 48;

      // 1. RESUMO EXECUTIVO & DRE
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10.5);
      doc.setFont('helvetica', 'bold');
      doc.text('1. RESUMO EXECUTIVO & DRE CONSOLIDADO', 14, y);

      autoTable(doc, {
        startY: y + 3,
        body: [
          [
            `Lucro Operacional (Empréstimos):\nR$ ${formatBRL(stats.totalLucroOperacoes)}`,
            `Receitas Internas Baixadas:\n+ R$ ${formatBRL(stats.receberIntBaixado)}`,
            `Despesas Internas Baixadas:\n- R$ ${formatBRL(stats.expBaixado)}`
          ],
          [
            `LUCRO LÍQUIDO REAL CM CRED:\nR$ ${formatBRL(stats.saldoLucroReal)}`,
            `Contas a Receber (Pendente / Total):\nR$ ${formatBRL(stats.receberPendente)} / R$ ${formatBRL(stats.receberGeral)}`,
            `Despesas Internas (Pendente / Total):\nR$ ${formatBRL(stats.expPendente)} / R$ ${formatBRL(stats.expGeral)}`
          ]
        ],
        theme: 'grid',
        styles: { fontSize: 8.2, cellPadding: 3, fontStyle: 'bold', textColor: [15, 23, 42] },
        alternateRowStyles: { fillColor: [248, 250, 252] }
      });

      y = (doc as any).lastAutoTable.finalY + 9;

      // 2. CONTAS A RECEBER (OPERAÇÕES + EMPRESA)
      doc.setFontSize(10.5);
      doc.setFont('helvetica', 'bold');
      doc.text(`2. CONTAS A RECEBER (${stats.allReceivables.length} registros)`, 14, y);

      const recRows = stats.allReceivables.slice(0, 40).map(d => [
        formatDateBR(d.due_date),
        d.description,
        resolveScope(d) === 'operational' ? 'Operação / Máquina' : 'Empresa (Interno)',
        d.category || 'Recebível',
        `R$ ${formatBRL(d.amount)}`,
        d.status === 'paid' ? 'RECEBIDO' : isOverdue(d, todayYMD) ? 'VENCIDO' : 'PENDENTE'
      ]);

      autoTable(doc, {
        startY: y + 3,
        head: [['Vencimento', 'Descrição', 'Origem', 'Categoria', 'Valor', 'Status']],
        body: recRows.length > 0 ? recRows : [['-', 'Nenhuma conta a receber no período', '-', '-', '-', '-']],
        headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.8 },
        styles: { fontSize: 7.3, cellPadding: 2.2 },
        alternateRowStyles: { fillColor: [248, 250, 252] }
      });

      y = (doc as any).lastAutoTable.finalY + 9;
      if (y > 235) { doc.addPage(); y = 20; }

      // 3. DESPESAS INTERNAS DA EMPRESA
      doc.setFontSize(10.5);
      doc.setFont('helvetica', 'bold');
      doc.text(`3. DESPESAS INTERNAS DA EMPRESA (${stats.internalExpenses.length} registros)`, 14, y);

      const expRows = stats.internalExpenses.slice(0, 40).map(d => [
        formatDateBR(d.due_date),
        d.description,
        d.category || 'Operacional',
        d.cost_type === 'fixed' || d.is_recurring ? 'Fixa' : d.cost_type === 'variable' ? 'Variável' : 'Geral',
        `R$ ${formatBRL(d.amount)}`,
        d.status === 'paid' ? 'PAGO' : isOverdue(d, todayYMD) ? 'VENCIDO' : 'PENDENTE'
      ]);

      autoTable(doc, {
        startY: y + 3,
        head: [['Vencimento', 'Descrição', 'Categoria', 'Natureza', 'Valor', 'Status']],
        body: expRows.length > 0 ? expRows : [['-', 'Nenhuma despesa interna registrada no período', '-', '-', '-', '-']],
        headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.8 },
        styles: { fontSize: 7.3, cellPadding: 2.2 },
        alternateRowStyles: { fillColor: [248, 250, 252] }
      });

      y = (doc as any).lastAutoTable.finalY + 9;
      if (y > 235) { doc.addPage(); y = 20; }

      // 4. CONTAS A PAGAR OPERACIONAIS (REPASSES PIX / COMISSÕES)
      doc.setFontSize(10.5);
      doc.setFont('helvetica', 'bold');
      doc.text(`4. CONTAS A PAGAR OPERACIONAIS — REPASSES & COMISSÕES (${stats.operationalPayables.length} registros)`, 14, y);

      const opRows = stats.operationalPayables.slice(0, 40).map(d => [
        formatDateBR(d.due_date),
        d.description,
        d.category || 'Operacional',
        `R$ ${formatBRL(d.amount)}`,
        d.status === 'paid' ? 'PAGO' : isOverdue(d, todayYMD) ? 'VENCIDO' : 'PENDENTE'
      ]);

      autoTable(doc, {
        startY: y + 3,
        head: [['Data / Venc.', 'Descrição', 'Categoria', 'Valor', 'Status']],
        body: opRows.length > 0 ? opRows : [['-', 'Nenhuma saída operacional registrada no período', '-', '-', '-']],
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.8 },
        styles: { fontSize: 7.3, cellPadding: 2.2 },
        alternateRowStyles: { fillColor: [248, 250, 252] }
      });

      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `CM CRED Soluções Financeiras • Documento confidencial • Página ${i} de ${pageCount}`,
          105,
          290,
          { align: 'center' }
        );
      }

      doc.save(`Financeiro_Separado_CMCRED_${dateStr.replace(/\//g, '-')}.pdf`);
      addNotification('Relatório Financeiro Separado exportado em PDF com sucesso!', 'sucesso');
    } catch (pdfErr: any) {
      console.error('Erro ao gerar PDF:', pdfErr);
      addNotification('Erro ao gerar relatório PDF: ' + pdfErr.message, 'alerta');
    }
  };

  // Renderizador reutilizável de badge de status (com alerta automático de VENCIDO)
  const renderStatusBadge = (entry: FinanceEntry) => {
    if (entry.status === 'paid') {
      return (
        <span style={{ background: '#dcfce7', color: '#059669', padding: '4px 10px', borderRadius: '8px', fontSize: '0.73rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <CheckCircle2 size={13} /> {entry.type === 'receivable' ? 'Recebido' : 'Pago'}
        </span>
      );
    }
    if (isOverdue(entry, todayYMD)) {
      return (
        <span style={{ background: '#fee2e2', color: '#dc2626', border: '1px solid #fca5a5', padding: '4px 10px', borderRadius: '8px', fontSize: '0.73rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <AlertTriangle size={13} /> Vencido
        </span>
      );
    }
    if (isDueToday(entry, todayYMD)) {
      return (
        <span style={{ background: '#ffedd5', color: '#c2410c', border: '1px solid #fdba74', padding: '4px 10px', borderRadius: '8px', fontSize: '0.73rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <Clock size={13} /> Vence Hoje
        </span>
      );
    }
    return (
      <span style={{ background: '#fef3c7', color: '#b45309', padding: '4px 10px', borderRadius: '8px', fontSize: '0.73rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
        <Clock size={13} /> Pendente
      </span>
    );
  };

  // Renderizador reutilizável de ações da linha
  const renderRowActions = (entry: FinanceEntry) => (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
      {entry.status !== 'paid' ? (
        <button
          onClick={() => handleToggleStatus(entry)}
          style={{
            background: '#059669',
            color: '#ffffff',
            border: 'none',
            padding: '6px 12px',
            borderRadius: '8px',
            fontWeight: 800,
            fontSize: '0.76rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            boxShadow: '0 2px 6px rgba(5,150,105,0.25)'
          }}
        >
          <Check size={14} /> {entry.type === 'receivable' ? 'Confirmar' : 'Dar Baixa'}
        </button>
      ) : isSuperAdmin ? (
        <button
          onClick={() => handleToggleStatus(entry)}
          title="Desfazer baixa e retornar ao status pendente (Apenas Admin)"
          style={{
            background: '#f1f5f9',
            color: '#64748b',
            border: '1px solid #cbd5e1',
            padding: '5px 10px',
            borderRadius: '8px',
            fontWeight: 700,
            fontSize: '0.74rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <RotateCcw size={12} /> Estornar
        </button>
      ) : (
        <span style={{ fontSize: '0.75rem', color: '#059669', fontWeight: 800 }}>Liquidado</span>
      )}

      {!entry.loan_id && isSuperAdmin && (
        <>
          <button
            onClick={() => openEditModal(entry)}
            title="Editar lançamento manual"
            style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '4px', borderRadius: '6px' }}
          >
            <Pencil size={15} />
          </button>
          <button
            onClick={() => handleDeleteEntry(entry.id, entry.description)}
            title="Excluir lançamento manual"
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px', borderRadius: '6px' }}
          >
            <Trash2 size={15} />
          </button>
        </>
      )}
    </div>
  );

  return (
    <div style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.75rem', minHeight: '100vh', background: '#f8fafc' }}>

      {/* CABEÇALHO PRINCIPAL */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1.25rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, color: '#0f172a', fontSize: '2rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.75rem', letterSpacing: '-0.5px' }}>
              <Landmark size={30} color="#d97706" />
              Controle Financeiro & DRE Separado
            </h1>
            <p style={{ color: '#64748b', fontSize: '0.88rem', marginTop: '0.4rem', fontWeight: 600 }}>
              Gestão separada de Contas a Receber, Despesas Internas da Empresa e Fluxo Operacional de Empréstimos
            </p>
          </div>
          <RealtimeStatusBadge status={syncStatus} lastSyncTime={lastSyncTime} onRefresh={forceSync} />
        </div>

        {/* Filtros Globais de Período */}
        <div style={{ display: 'flex', gap: '0.4rem', background: '#e2e8f0', padding: '0.35rem', borderRadius: '14px', flexWrap: 'wrap' }}>
          {[
            { id: 'day', label: 'Hoje' },
            { id: 'week', label: 'Semana' },
            { id: 'month', label: 'Mês' },
            { id: 'year', label: 'Ano' },
            { id: 'all', label: 'Todo Período' },
            { id: 'custom', label: 'Personalizado' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setDateRange(t.id as any)}
              style={{
                padding: '0.5rem 0.95rem',
                borderRadius: '10px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 800,
                fontSize: '0.82rem',
                transition: 'all 0.2s',
                background: dateRange === t.id ? '#d97706' : 'transparent',
                color: dateRange === t.id ? '#ffffff' : '#475569',
                boxShadow: dateRange === t.id ? '0 4px 10px rgba(217,119,6,0.3)' : 'none'
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {/* Datepicker Personalizado */}
      {dateRange === 'custom' && (
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', background: '#ffffff', padding: '1rem 1.5rem', borderRadius: '16px', border: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Calendar size={16} color="#d97706" /> Período Personalizado:
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>De:</label>
            <input type="date" value={customRange.start} onChange={e => setCustomRange({ ...customRange, start: e.target.value })} style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none', fontWeight: 700 }} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>Até:</label>
            <input type="date" value={customRange.end} onChange={e => setCustomRange({ ...customRange, end: e.target.value })} style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none', fontWeight: 700 }} />
          </div>
          <button onClick={() => fetchData()} style={{ background: '#d97706', color: '#fff', border: 'none', padding: '0.5rem 1.2rem', borderRadius: '8px', fontWeight: 800, cursor: 'pointer' }}>Filtrar</button>
        </div>
      )}

      {/* BANNER DE CONFIRMAÇÃO DE LIQUIDAÇÃO DE MAQUININHAS */}
      <MachineSettlementAlertBanner loans={loans} onSettlementSuccess={() => fetchData()} />

      {/* ABAS SEPARADAS & AÇÕES RÁPIDAS */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.75rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {([
            { id: 'overview', label: 'Visão Geral & DRE', icon: <Landmark size={16} />, badge: null },
            { id: 'receivables', label: 'Contas a Receber', icon: <ArrowDownCircle size={16} />, badge: stats.receivablesCount, color: '#059669' },
            { id: 'internal_expenses', label: 'Despesas Internas', icon: <Building2 size={16} />, badge: stats.internalExpensesCount, color: '#dc2626' },
            { id: 'operational_payables', label: 'A Pagar (Operações)', icon: <ArrowUpCircle size={16} />, badge: stats.operationalPayablesCount, color: '#0284c7' },
            { id: 'analytics', label: 'Métricas Empréstimos', icon: <Activity size={16} />, badge: null },
          ] as Array<{ id: FinanceTab; label: string; icon: React.ReactNode; badge: number | null; color?: string }>).map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  background: isActive ? '#fffbeb' : 'transparent',
                  border: 'none',
                  borderBottom: isActive ? '3px solid #d97706' : '3px solid transparent',
                  borderRadius: '10px 10px 0 0',
                  padding: '0.7rem 0.95rem',
                  fontWeight: isActive ? 900 : 700,
                  color: isActive ? '#b45309' : '#64748b',
                  cursor: 'pointer',
                  fontSize: '0.88rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  transition: 'all 0.15s'
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge !== null && (
                  <span style={{
                    background: isActive ? (tab.color || '#d97706') : '#e2e8f0',
                    color: isActive ? '#ffffff' : '#475569',
                    fontSize: '0.7rem',
                    fontWeight: 900,
                    padding: '2px 7px',
                    borderRadius: '999px'
                  }}>
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Botões de Ação Rápida */}
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          {isSuperAdmin && (
            <button
              onClick={handleSyncLoansToFinance}
              disabled={syncing}
              title="Garante que todas as operações de empréstimo estejam lançadas no fluxo operacional"
              style={{
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                color: '#334155',
                padding: '0.6rem 1rem',
                borderRadius: '12px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.82rem'
              }}
            >
              <RefreshCw size={15} color="#d97706" />
              {syncing ? 'Sincronizando...' : 'Sincronizar Operações'}
            </button>
          )}

          <button
            onClick={generateFinancialPDF}
            style={{
              background: '#0f172a',
              border: 'none',
              color: '#ffffff',
              padding: '0.6rem 1.1rem',
              borderRadius: '12px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.82rem',
              boxShadow: '0 4px 10px rgba(15,23,42,0.2)'
            }}
          >
            <Printer size={15} color="#d97706" /> Exportar PDF
          </button>

          {isSuperAdmin && (
            <>
              <button
                onClick={() => openModal('internal_receivable')}
                style={{
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  color: '#059669',
                  padding: '0.6rem 1rem',
                  borderRadius: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem'
                }}
              >
                <Plus size={15} /> A Receber (Empresa)
              </button>
              <button
                onClick={() => openModal('internal_expense')}
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#dc2626',
                  padding: '0.6rem 1rem',
                  borderRadius: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem'
                }}
              >
                <Plus size={15} /> Despesa Interna
              </button>
            </>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* ABA 1: VISÃO GERAL & DRE SEPARADO                                        */}
      {/* ========================================================================= */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>

          {/* KPIs Principais Separados */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem' }}>

            {/* Lucro Líquido Real CM CRED */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderLeft: '6px solid #d97706', borderRadius: '20px', padding: '1.5rem' }}>
              <div style={{ color: '#64748b', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Lucro Líquido Real CM CRED</span>
                <Landmark size={18} color="#d97706" />
              </div>
              <div style={{ color: stats.saldoLucroReal >= 0 ? '#d97706' : '#dc2626', fontSize: '2rem', fontWeight: 900 }}>
                R$ {formatBRL(stats.saldoLucroReal)}
              </div>
              <div style={{ color: '#64748b', fontSize: '0.73rem', marginTop: '0.4rem', fontWeight: 700, lineHeight: 1.4 }}>
                Operações: R$ {formatBRL(stats.totalLucroOperacoes)}
                {stats.receberIntBaixado > 0 && <> + Rec. Emp.: R$ {formatBRL(stats.receberIntBaixado)}</>}
                {' '}− Desp. Int.: R$ {formatBRL(stats.expBaixado)}
              </div>
            </div>

            {/* Contas a Receber (Separadas) */}
            <div
              onClick={() => setActiveTab('receivables')}
              style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderLeft: '6px solid #059669', borderRadius: '20px', padding: '1.5rem', cursor: 'pointer' }}
            >
              <div style={{ color: '#047857', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Contas a Receber (Total)</span>
                <ArrowDownCircle size={18} color="#059669" />
              </div>
              <div style={{ color: '#059669', fontSize: '1.95rem', fontWeight: 900 }}>
                R$ {formatBRL(stats.receberGeral)}
              </div>
              <div style={{ color: '#64748b', fontSize: '0.74rem', marginTop: '0.4rem', fontWeight: 700 }}>
                Pendente Máq.: R$ {formatBRL(stats.receberOpPendente)} • Empresa: R$ {formatBRL(stats.receberIntPendente)}
              </div>
            </div>

            {/* Despesas Internas da Empresa (Separado!) */}
            <div
              onClick={() => setActiveTab('internal_expenses')}
              style={{ background: '#ffffff', border: '1px solid #fee2e2', borderLeft: '6px solid #dc2626', borderRadius: '20px', padding: '1.5rem', cursor: 'pointer' }}
            >
              <div style={{ color: '#b91c1c', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Despesas Internas da Empresa</span>
                <Building2 size={18} color="#dc2626" />
              </div>
              <div style={{ color: '#dc2626', fontSize: '1.95rem', fontWeight: 900 }}>
                R$ {formatBRL(stats.expGeral)}
              </div>
              <div style={{ color: '#64748b', fontSize: '0.74rem', marginTop: '0.4rem', fontWeight: 700 }}>
                Pago: R$ {formatBRL(stats.expBaixado)} • Pendente: <strong style={{ color: '#dc2626' }}>R$ {formatBRL(stats.expPendente)}</strong>
              </div>
            </div>

            {/* Contas a Pagar Operacionais (PIX / Comissões) */}
            <div
              onClick={() => setActiveTab('operational_payables')}
              style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderLeft: '6px solid #0284c7', borderRadius: '20px', padding: '1.5rem', cursor: 'pointer' }}
            >
              <div style={{ color: '#0369a1', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Saídas Operacionais (PIX/Comissões)</span>
                <Wallet size={18} color="#0284c7" />
              </div>
              <div style={{ color: '#0284c7', fontSize: '1.95rem', fontWeight: 900 }}>
                R$ {formatBRL(stats.opPayGeral)}
              </div>
              <div style={{ color: '#64748b', fontSize: '0.74rem', marginTop: '0.4rem', fontWeight: 700 }}>
                Pago: R$ {formatBRL(stats.opPayBaixado)} • Pendente: R$ {formatBRL(stats.opPayPendente)}
              </div>
            </div>

            {/* Bruto Maquininhas */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderLeft: '6px solid #1e40af', borderRadius: '20px', padding: '1.5rem' }}>
              <div style={{ color: '#64748b', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Bruto nas Maquininhas</span>
                <CreditCard size={18} color="#1e40af" />
              </div>
              <div style={{ color: '#1e40af', fontSize: '1.95rem', fontWeight: 900 }}>
                R$ {formatBRL(stats.totalBrutoCartao)}
              </div>
              <div style={{ color: '#64748b', fontSize: '0.74rem', marginTop: '0.4rem', fontWeight: 600 }}>
                {stats.totalContratos} operações • Retenção MDR: -R$ {formatBRL(stats.totalRetencaoMaquinas)}
              </div>
            </div>

            {/* A Receber das Máquinas Líquido */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderLeft: '6px solid #10b981', borderRadius: '20px', padding: '1.5rem' }}>
              <div style={{ color: '#047857', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Líquido das Maquininhas</span>
                <CheckCircle2 size={18} color="#10b981" />
              </div>
              <div style={{ color: '#059669', fontSize: '1.95rem', fontWeight: 900 }}>
                R$ {formatBRL(stats.totalLiquidoMaquinas)}
              </div>
              <div style={{ color: '#059669', fontSize: '0.74rem', marginTop: '0.4rem', fontWeight: 700 }}>
                Margem Operacional Média: {stats.margemMediaLucro.toFixed(1)}%
              </div>
            </div>
          </div>

          {/* Gráficos Lado a Lado: Evolução Operacional + Raio-X das Despesas Internas */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '1.75rem' }}>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Activity size={20} color="#d97706" />
                  <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.08rem', fontWeight: 900 }}>
                    Evolução: Volume PIX vs Lucro Operacional
                  </h3>
                </div>
              </div>
              <div style={{ height: '300px', width: '100%' }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <AreaChart data={stats.evolutionChart}>
                    <defs>
                      <linearGradient id="colorVolPix" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0284c7" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#0284c7" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorLucroReal" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#d97706" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#d97706" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }} />
                    <Tooltip formatter={(val: number) => [`R$ ${formatBRL(val)}`]} contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontWeight: 800 }} />
                    <Legend iconType="circle" wrapperStyle={{ paddingTop: '10px', fontWeight: 800, fontSize: '0.8rem' }} />
                    <Area type="monotone" dataKey="volumePix" name="Volume PIX" stroke="#0284c7" strokeWidth={3} fill="url(#colorVolPix)" />
                    <Area type="monotone" dataKey="lucro" name="Lucro CM CRED" stroke="#d97706" strokeWidth={3} fill="url(#colorLucroReal)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Raio-X Exclusivo de Despesas Internas */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Building2 size={20} color="#dc2626" />
                  <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.08rem', fontWeight: 900 }}>
                    Despesas Internas por Categoria
                  </h3>
                </div>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#dc2626', background: '#fef2f2', padding: '4px 10px', borderRadius: '999px' }}>
                  R$ {formatBRL(stats.expGeral)}
                </span>
              </div>
              {stats.internalExpenseCategories.length === 0 ? (
                <div style={{ height: '300px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', gap: '0.75rem', textAlign: 'center' }}>
                  <Building2 size={36} style={{ opacity: 0.35 }} />
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Nenhuma despesa interna lançada neste período.</div>
                  {isSuperAdmin && (
                    <button onClick={() => openModal('internal_expense')} style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '0.5rem 1rem', borderRadius: '10px', fontWeight: 800, cursor: 'pointer', fontSize: '0.82rem' }}>
                      + Lançar Primeira Despesa Interna
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ height: '300px', width: '100%' }}>
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <PieChart>
                      <Pie
                        data={stats.internalExpenseCategories}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={62}
                        outerRadius={96}
                        paddingAngle={4}
                      >
                        {stats.internalExpenseCategories.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => [`R$ ${formatBRL(val)}`]} contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontWeight: 800 }} />
                      <Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: '0.76rem', fontWeight: 700 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 2: CONTAS A RECEBER (OPERAÇÕES + EMPRESA)                             */}
      {/* ========================================================================= */}
      {activeTab === 'receivables' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Cards Dedicados de Contas a Receber */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1.1rem' }}>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #fed7aa', borderLeft: '5px solid #ea580c' }}>
              <div style={{ color: '#c2410c', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>A Receber Hoje</div>
              <div style={{ color: '#c2410c', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.receberHoje)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Previstos para cair hoje</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #fecaca', borderLeft: '5px solid #dc2626' }}>
              <div style={{ color: '#dc2626', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Recebíveis em Atraso</div>
              <div style={{ color: '#dc2626', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.receberVencido)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Aguardando conferência</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #bae6fd', borderLeft: '5px solid #0284c7' }}>
              <div style={{ color: '#0284c7', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Total Pendente a Receber</div>
              <div style={{ color: '#0284c7', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.receberPendente)}</div>
              <div style={{ color: '#64748b', fontSize: '0.72rem', fontWeight: 700 }}>Máq: R$ {formatBRL(stats.receberOpPendente)} • Emp: R$ {formatBRL(stats.receberIntPendente)}</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #bbf7d0', borderLeft: '5px solid #059669' }}>
              <div style={{ color: '#059669', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Recebidos / Liquidados</div>
              <div style={{ color: '#059669', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.receberBaixado)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Já creditados no caixa</div>
            </div>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.2rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <ArrowDownCircle size={20} color="#059669" /> Contas a Receber — Operações & Empresa
                </h3>
                <p style={{ margin: '0.2rem 0 0', color: '#64748b', fontSize: '0.83rem', fontWeight: 600 }}>
                  Filtre rapidamente entre recebíveis líquidos das maquininhas e contas a receber internas da empresa
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '10px', gap: '3px' }}>
                  {([
                    { id: 'all', label: 'Todos' },
                    { id: 'operational', label: 'Maquininhas / Cartão' },
                    { id: 'internal', label: 'Empresa (Interno)' },
                  ] as const).map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => setRecScopeFilter(opt.id)}
                      style={{
                        border: 'none',
                        padding: '0.45rem 0.75rem',
                        borderRadius: '8px',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        background: recScopeFilter === opt.id ? '#059669' : 'transparent',
                        color: recScopeFilter === opt.id ? '#ffffff' : '#475569'
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div style={{ position: 'relative', width: '210px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Buscar recebível..."
                    value={recSearch}
                    onChange={e => setRecSearch(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem 0.8rem 0.55rem 2.1rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                  />
                </div>

                <select
                  value={recStatusFilter}
                  onChange={e => setRecStatusFilter(e.target.value as any)}
                  style={{ padding: '0.55rem 0.8rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                >
                  <option value="all">Todos Status</option>
                  <option value="pending">Pendentes</option>
                  <option value="overdue">Vencidos</option>
                  <option value="paid">Recebidos</option>
                </select>
              </div>
            </div>

            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: '520px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 2 }}>
                  <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Vencimento</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Descrição</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Origem</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Categoria</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Valor</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReceivables.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8', fontWeight: 700 }}>
                        Nenhuma conta a receber encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  ) : filteredReceivables.map(d => {
                    const scope = resolveScope(d);
                    return (
                      <tr key={d.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.9rem', color: '#475569', fontWeight: 700, fontSize: '0.84rem' }}>{formatDateBR(d.due_date)}</td>
                        <td style={{ padding: '0.9rem', color: '#0f172a', fontWeight: 800, fontSize: '0.88rem' }}>
                          {d.description}
                          {d.notes && <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 500, marginTop: '2px' }}>{d.notes}</div>}
                        </td>
                        <td style={{ padding: '0.9rem' }}>
                          <span style={{
                            background: scope === 'operational' ? '#eff6ff' : '#ecfdf5',
                            color: scope === 'operational' ? '#1d4ed8' : '#047857',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '0.72rem',
                            fontWeight: 800
                          }}>
                            {scope === 'operational' ? 'Maquininha / Empréstimo' : 'Empresa (Interno)'}
                          </span>
                        </td>
                        <td style={{ padding: '0.9rem', color: '#64748b', fontWeight: 600, fontSize: '0.83rem' }}>{d.category || 'Recebível'}</td>
                        <td style={{ padding: '0.9rem', color: '#059669', fontWeight: 900, fontSize: '0.98rem' }}>R$ {formatBRL(d.amount)}</td>
                        <td style={{ padding: '0.9rem', textAlign: 'center' }}>{renderStatusBadge(d)}</td>
                        <td style={{ padding: '0.9rem', textAlign: 'center' }}>{renderRowActions(d)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 3: DESPESAS INTERNAS DA EMPRESA (SEPARADO DAS OPERAÇÕES)              */}
      {/* ========================================================================= */}
      {activeTab === 'internal_expenses' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Cards Dedicados de Despesas Internas */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1.1rem' }}>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #fed7aa', borderLeft: '5px solid #ea580c' }}>
              <div style={{ color: '#c2410c', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Vence Hoje</div>
              <div style={{ color: '#c2410c', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.expHoje)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Despesas com vencimento hoje</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #fecaca', borderLeft: '5px solid #dc2626' }}>
              <div style={{ color: '#dc2626', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Em Atraso (Vencidas)</div>
              <div style={{ color: '#dc2626', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.expVencido)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Atenção prioritária</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #e2e8f0', borderLeft: '5px solid #7c3aed' }}>
              <div style={{ color: '#6d28d9', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Fixas vs. Variáveis</div>
              <div style={{ color: '#0f172a', fontSize: '1.25rem', fontWeight: 900, marginTop: '0.35rem' }}>
                Fixas: R$ {formatBRL(stats.expFixas)}
              </div>
              <div style={{ color: '#64748b', fontSize: '0.74rem', fontWeight: 700, marginTop: '0.15rem' }}>
                Variáveis: R$ {formatBRL(stats.expVariaveis)}
                {stats.expSemClassificacao > 0 && <> • Geral: R$ {formatBRL(stats.expSemClassificacao)}</>}
              </div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #bbf7d0', borderLeft: '5px solid #059669' }}>
              <div style={{ color: '#059669', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Despesas Pagas (Baixadas)</div>
              <div style={{ color: '#059669', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.expBaixado)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Pendente: R$ {formatBRL(stats.expPendente)}</div>
            </div>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.2rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Building2 size={20} color="#dc2626" /> Despesas Internas & Custos da Empresa
                </h3>
                <p style={{ margin: '0.2rem 0 0', color: '#64748b', fontSize: '0.83rem', fontWeight: 600 }}>
                  Aluguel, energia, internet, equipe, tráfego pago, sistemas e impostos — 100% isolado dos repasses PIX de empréstimos
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {isSuperAdmin && (
                  <button
                    onClick={handleReplicateRecurring}
                    disabled={replicating}
                    title="Gera automaticamente no próximo mês as despesas marcadas como Fixas/Recorrentes"
                    style={{
                      background: '#f5f3ff',
                      border: '1px solid #ddd6fe',
                      color: '#6d28d9',
                      padding: '0.55rem 0.9rem',
                      borderRadius: '10px',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                  >
                    <Repeat size={14} /> {replicating ? 'Replicando...' : 'Replicar Fixas Próx. Mês'}
                  </button>
                )}

                <div style={{ position: 'relative', width: '200px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Buscar despesa..."
                    value={expSearch}
                    onChange={e => setExpSearch(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem 0.8rem 0.55rem 2.1rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                  />
                </div>

                <select
                  value={expCostTypeFilter}
                  onChange={e => setExpCostTypeFilter(e.target.value as any)}
                  style={{ padding: '0.55rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                >
                  <option value="all">Fixas e Variáveis</option>
                  <option value="fixed">Apenas Fixas</option>
                  <option value="variable">Apenas Variáveis</option>
                </select>

                <select
                  value={expCategoryFilter}
                  onChange={e => setExpCategoryFilter(e.target.value)}
                  style={{ padding: '0.55rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                >
                  <option value="all">Todas Categorias</option>
                  {INTERNAL_EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>

                <select
                  value={expStatusFilter}
                  onChange={e => setExpStatusFilter(e.target.value as any)}
                  style={{ padding: '0.55rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                >
                  <option value="all">Todos Status</option>
                  <option value="pending">Pendentes</option>
                  <option value="overdue">Vencidas</option>
                  <option value="paid">Pagas</option>
                </select>
              </div>
            </div>

            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: '520px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 2 }}>
                  <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Vencimento</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Descrição</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Categoria</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Natureza</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Forma Pgto</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Valor</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInternalExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8', fontWeight: 700 }}>
                        Nenhuma despesa interna encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  ) : filteredInternalExpenses.map(d => (
                    <tr key={d.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.9rem', color: '#475569', fontWeight: 700, fontSize: '0.84rem' }}>{formatDateBR(d.due_date)}</td>
                      <td style={{ padding: '0.9rem', color: '#0f172a', fontWeight: 800, fontSize: '0.88rem' }}>
                        {d.description}
                        {d.notes && <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 500, marginTop: '2px' }}>{d.notes}</div>}
                      </td>
                      <td style={{ padding: '0.9rem', color: '#475569', fontWeight: 700, fontSize: '0.82rem' }}>{d.category || 'Operacional'}</td>
                      <td style={{ padding: '0.9rem' }}>
                        <span style={{
                          background: d.cost_type === 'fixed' || d.is_recurring ? '#f5f3ff' : '#f1f5f9',
                          color: d.cost_type === 'fixed' || d.is_recurring ? '#6d28d9' : '#475569',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '0.72rem',
                          fontWeight: 800
                        }}>
                          {d.cost_type === 'fixed' || d.is_recurring ? 'Fixa / Mensal' : d.cost_type === 'variable' ? 'Variável' : 'Geral'}
                        </span>
                      </td>
                      <td style={{ padding: '0.9rem', color: '#64748b', fontWeight: 700, fontSize: '0.8rem' }}>{d.payment_method || 'PIX'}</td>
                      <td style={{ padding: '0.9rem', color: '#dc2626', fontWeight: 900, fontSize: '0.98rem' }}>R$ {formatBRL(d.amount)}</td>
                      <td style={{ padding: '0.9rem', textAlign: 'center' }}>{renderStatusBadge(d)}</td>
                      <td style={{ padding: '0.9rem', textAlign: 'center' }}>{renderRowActions(d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 4: CONTAS A PAGAR OPERACIONAIS (REPASSES PIX / COMISSÕES)             */}
      {/* ========================================================================= */}
      {activeTab === 'operational_payables' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.1rem' }}>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #fecaca', borderLeft: '5px solid #dc2626' }}>
              <div style={{ color: '#dc2626', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Saídas Operacionais Pendentes</div>
              <div style={{ color: '#dc2626', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.opPayPendente)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>Repasses PIX ou comissões a pagar</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #bbf7d0', borderLeft: '5px solid #059669' }}>
              <div style={{ color: '#059669', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Saídas Operacionais Liquidadas</div>
              <div style={{ color: '#059669', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.opPayBaixado)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>PIX repassados e comissões pagas</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.25rem', border: '1px solid #bae6fd', borderLeft: '5px solid #0284c7' }}>
              <div style={{ color: '#0284c7', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>Total Operacional no Período</div>
              <div style={{ color: '#0284c7', fontSize: '1.65rem', fontWeight: 900, marginTop: '0.25rem' }}>R$ {formatBRL(stats.opPayGeral)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.73rem', fontWeight: 600 }}>{stats.operationalPayablesCount} lançamentos operacionais</div>
            </div>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.2rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <ArrowUpCircle size={20} color="#0284c7" /> Contas a Pagar Operacionais (Empréstimos & Comissões)
                </h3>
                <p style={{ margin: '0.2rem 0 0', color: '#64748b', fontSize: '0.83rem', fontWeight: 600 }}>
                  Repasses PIX aos clientes e pagamentos de comissões operacionais — separados das despesas internas da empresa
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {isSuperAdmin && (
                  <button
                    onClick={() => openModal('operational_payable')}
                    style={{
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      color: '#1d4ed8',
                      padding: '0.55rem 0.9rem',
                      borderRadius: '10px',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                  >
                    <Plus size={14} /> Lançar Comissão / Saída Op.
                  </button>
                )}

                <div style={{ position: 'relative', width: '210px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Buscar repasse ou comissão..."
                    value={opPaySearch}
                    onChange={e => setOpPaySearch(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem 0.8rem 0.55rem 2.1rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                  />
                </div>

                <select
                  value={opPayStatusFilter}
                  onChange={e => setOpPayStatusFilter(e.target.value as any)}
                  style={{ padding: '0.55rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: '0.8rem', outline: 'none' }}
                >
                  <option value="all">Todos Status</option>
                  <option value="pending">Pendentes</option>
                  <option value="overdue">Vencidos</option>
                  <option value="paid">Pagos</option>
                </select>
              </div>
            </div>

            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: '520px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 2 }}>
                  <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Data / Venc.</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Descrição</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Categoria</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Valor</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '0.85rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOperationalPayables.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8', fontWeight: 700 }}>
                        Nenhuma saída operacional encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  ) : filteredOperationalPayables.map(d => (
                    <tr key={d.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.9rem', color: '#475569', fontWeight: 700, fontSize: '0.84rem' }}>{formatDateBR(d.due_date)}</td>
                      <td style={{ padding: '0.9rem', color: '#0f172a', fontWeight: 800, fontSize: '0.88rem' }}>{d.description}</td>
                      <td style={{ padding: '0.9rem', color: '#64748b', fontWeight: 700, fontSize: '0.82rem' }}>{d.category || 'Repasse PIX Cliente'}</td>
                      <td style={{ padding: '0.9rem', color: '#0284c7', fontWeight: 900, fontSize: '0.98rem' }}>R$ {formatBRL(d.amount)}</td>
                      <td style={{ padding: '0.9rem', textAlign: 'center' }}>{renderStatusBadge(d)}</td>
                      <td style={{ padding: '0.9rem', textAlign: 'center' }}>{renderRowActions(d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 5: MÉTRICAS AVANÇADAS DOS EMPRÉSTIMOS REALIZADOS                      */}
      {/* ========================================================================= */}
      {activeTab === 'analytics' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1.25rem' }}>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.5rem', border: '1px solid #e2e8f0' }}>
              <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Total de Contratos</div>
              <div style={{ color: '#0f172a', fontSize: '2rem', fontWeight: 900 }}>{stats.totalContratos} <span style={{ fontSize: '1rem', fontWeight: 700, color: '#64748b' }}>operações</span></div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.5rem', border: '1px solid #e2e8f0' }}>
              <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Volume Concedido (PIX)</div>
              <div style={{ color: '#0284c7', fontSize: '1.9rem', fontWeight: 900 }}>R$ {formatBRL(stats.totalPixRepassado)}</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.5rem', border: '1px solid #e2e8f0' }}>
              <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Ticket Médio</div>
              <div style={{ color: '#d97706', fontSize: '1.9rem', fontWeight: 900 }}>R$ {formatBRL(stats.ticketMedio)}</div>
            </div>
            <div style={{ background: '#ffffff', borderRadius: '20px', padding: '1.5rem', border: '1px solid #e2e8f0' }}>
              <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Lucro das Operações</div>
              <div style={{ color: '#059669', fontSize: '1.9rem', fontWeight: 900 }}>R$ {formatBRL(stats.totalLucroOperacoes)}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '2rem' }}>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
              <h3 style={{ margin: '0 0 1.25rem', color: '#0f172a', fontSize: '1.08rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Layers size={20} color="#d97706" /> Volume e Lucro por Modalidade
              </h3>
              <div style={{ height: '290px', width: '100%' }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={stats.modalidadeList}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#0f172a', fontWeight: 800, fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tickFormatter={val => `R$ ${(val / 1000).toFixed(0)}k`} />
                    <Tooltip formatter={(val: number) => [`R$ ${formatBRL(val)}`]} />
                    <Legend wrapperStyle={{ fontWeight: 700 }} />
                    <Bar dataKey="volumePix" name="Volume PIX" fill="#0284c7" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="lucro" name="Lucro CM CRED" fill="#d97706" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
              <h3 style={{ margin: '0 0 1.25rem', color: '#0f172a', fontSize: '1.08rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Smartphone size={20} color="#d97706" /> Desempenho por Maquininha
              </h3>
              <div style={{ height: '290px', width: '100%' }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={stats.machineList} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" tickFormatter={val => `R$ ${(val / 1000).toFixed(0)}k`} />
                    <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#0f172a', fontWeight: 800, fontSize: 11 }} />
                    <Tooltip formatter={(val: number) => [`R$ ${formatBRL(val)}`]} />
                    <Legend wrapperStyle={{ fontWeight: 700 }} />
                    <Bar dataKey="volumeBruto" name="Bruto Cartão" fill="#1e40af" radius={[0, 6, 6, 0]} />
                    <Bar dataKey="lucro" name="Lucro CM CRED" fill="#d97706" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '24px', padding: '1.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
              <h3 style={{ margin: 0, color: '#0f172a', fontSize: '1.2rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CreditCard size={20} color="#d97706" /> Detalhamento dos Empréstimos Realizados
              </h3>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', width: '240px' }}>
                  <Search size={15} style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Buscar por cliente, máquina..."
                    value={analyticsSearch}
                    onChange={e => setAnalyticsSearch(e.target.value)}
                    style={{ width: '100%', padding: '0.6rem 0.9rem 0.6rem 2.2rem', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc', outline: 'none', fontWeight: 700, fontSize: '0.82rem' }}
                  />
                </div>
                <select
                  value={analyticsTypeFilter}
                  onChange={e => setAnalyticsTypeFilter(e.target.value)}
                  style={{ padding: '0.6rem 0.9rem', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 700, fontSize: '0.82rem', outline: 'none' }}
                >
                  <option value="all">Todas Modalidades</option>
                  <option value="cartão">Cartão de Crédito</option>
                  <option value="fgts">FGTS</option>
                  <option value="consignado">Consignado</option>
                  <option value="pessoal">Pessoal</option>
                </select>
              </div>
            </div>

            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: '500px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 2 }}>
                  <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Data</th>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Cliente</th>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Modalidade</th>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Maquininha</th>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Parc.</th>
                    <th style={{ padding: '0.9rem', color: '#0284c7', fontSize: '0.74rem', fontWeight: 900 }}>PIX (Repasse)</th>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800 }}>Bruto Cartão</th>
                    <th style={{ padding: '0.9rem', color: '#047857', fontSize: '0.74rem', fontWeight: 900 }}>Líquido Máq.</th>
                    <th style={{ padding: '0.9rem', color: '#d97706', fontSize: '0.74rem', fontWeight: 900 }}>Lucro CM CRED</th>
                    <th style={{ padding: '0.9rem', color: '#475569', fontSize: '0.74rem', fontWeight: 800, textAlign: 'center' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLoans.length === 0 ? (
                    <tr>
                      <td colSpan={10} style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8', fontWeight: 700 }}>
                        Nenhum empréstimo encontrado para o período selecionado.
                      </td>
                    </tr>
                  ) : filteredLoans.map(l => {
                    const fin = calculateLoanFinancials(l);
                    return (
                      <tr key={l.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.9rem', color: '#64748b', fontSize: '0.82rem', fontWeight: 700 }}>
                          {new Date(l.created_at).toLocaleDateString('pt-BR')}
                        </td>
                        <td style={{ padding: '0.9rem', color: '#0f172a', fontWeight: 800 }}>{l.lead_name}</td>
                        <td style={{ padding: '0.9rem' }}>
                          <span style={{ background: '#eff6ff', color: '#1e40af', padding: '3px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase' }}>{l.type}</span>
                        </td>
                        <td style={{ padding: '0.9rem', color: '#475569', fontSize: '0.82rem', fontWeight: 700 }}>{l.machine_name || '—'}</td>
                        <td style={{ padding: '0.9rem', textAlign: 'center', fontWeight: 800 }}>{fin.installments}x</td>
                        <td style={{ padding: '0.9rem', color: '#0284c7', fontWeight: 900 }}>R$ {formatBRL(fin.netAmount)}</td>
                        <td style={{ padding: '0.9rem', color: '#334155', fontWeight: 700 }}>R$ {formatBRL(fin.grossAmount)}</td>
                        <td style={{ padding: '0.9rem', color: '#047857', fontWeight: 900, background: '#f0fdf4' }}>
                          R$ {formatBRL(fin.machineNetReceipt)}
                          <div style={{ fontSize: '0.68rem', color: '#dc2626', fontWeight: 600 }}>MDR: -R$ {formatBRL(fin.machineFeeAmount)}</div>
                        </td>
                        <td style={{ padding: '0.9rem', color: '#d97706', fontWeight: 900 }}>R$ {formatBRL(fin.companyNetProfit)}</td>
                        <td style={{ padding: '0.9rem', textAlign: 'center' }}>
                          <span style={{ background: '#dcfce7', color: '#059669', padding: '3px 10px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>{l.status}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL DE CADASTRO MANUAL SEPARADO                                         */}
      {/* ========================================================================= */}
      {showModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '1rem', backdropFilter: 'blur(6px)' }}>
          <form onSubmit={handleCreateManual} style={{ background: '#ffffff', borderRadius: '26px', padding: '2rem', width: '100%', maxWidth: '520px', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.28)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h2 style={{ margin: 0, color: '#0f172a', fontSize: '1.3rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {showModal === 'internal_receivable' && <ArrowDownCircle size={22} color="#059669" />}
                {showModal === 'internal_expense' && <Building2 size={22} color="#dc2626" />}
                {showModal === 'operational_payable' && <ArrowUpCircle size={22} color="#0284c7" />}
                {editingEntry
                  ? showModal === 'internal_receivable'
                    ? 'Editar Conta a Receber (Empresa)'
                    : showModal === 'internal_expense'
                      ? 'Editar Despesa Interna da Empresa'
                      : 'Editar Conta a Pagar Operacional'
                  : showModal === 'internal_receivable'
                    ? 'Nova Conta a Receber (Empresa)'
                    : showModal === 'internal_expense'
                      ? 'Nova Despesa Interna da Empresa'
                      : 'Nova Conta a Pagar Operacional'}
              </h2>
              <button type="button" onClick={() => { setEditingEntry(null); setShowModal(null); }} style={{ background: '#f1f5f9', border: 'none', borderRadius: '10px', color: '#64748b', cursor: 'pointer', padding: '0.45rem' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Descrição</label>
                <input
                  required
                  style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, outline: 'none' }}
                  placeholder={
                    showModal === 'internal_expense'
                      ? 'Ex: Aluguel Sala Comercial, Energia, Tráfego Pago...'
                      : showModal === 'internal_receivable'
                        ? 'Ex: Acordo Cliente, Comissão Parceiro, Reembolso...'
                        : 'Ex: Comissão Consultor João, Estorno Operação...'
                  }
                  value={formData.description}
                  onChange={e => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.9rem' }}>
                <div>
                  <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Valor (R$)</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 900, fontSize: '1.1rem', color: showModal === 'internal_receivable' ? '#059669' : '#dc2626', outline: 'none' }}
                    placeholder="0.00"
                    value={formData.amount}
                    onChange={e => setFormData({ ...formData, amount: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Vencimento</label>
                  <input
                    required
                    type="date"
                    style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, outline: 'none' }}
                    value={formData.due_date}
                    onChange={e => setFormData({ ...formData, due_date: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.9rem' }}>
                <div>
                  <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Categoria</label>
                  <select
                    style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, outline: 'none' }}
                    value={formData.category}
                    onChange={e => setFormData({ ...formData, category: e.target.value })}
                  >
                    {(() => {
                      const baseList =
                        showModal === 'internal_expense'
                          ? INTERNAL_EXPENSE_CATEGORIES
                          : showModal === 'internal_receivable'
                            ? INTERNAL_RECEIVABLE_CATEGORIES
                            : OPERATIONAL_PAYABLE_CATEGORIES;
                      const options =
                        formData.category && !baseList.includes(formData.category)
                          ? [formData.category, ...baseList]
                          : baseList;
                      return options.map(cat => <option key={cat} value={cat}>{cat}</option>);
                    })()}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Forma de Pagamento</label>
                  <select
                    style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, outline: 'none' }}
                    value={formData.payment_method}
                    onChange={e => setFormData({ ...formData, payment_method: e.target.value })}
                  >
                    {PAYMENT_METHODS.map(pm => <option key={pm} value={pm}>{pm}</option>)}
                  </select>
                </div>
              </div>

              {showModal === 'internal_expense' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.9rem', alignItems: 'center' }}>
                  <div>
                    <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Natureza do Custo</label>
                    <select
                      style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, outline: 'none' }}
                      value={formData.cost_type}
                      onChange={e => setFormData({ ...formData, cost_type: e.target.value as 'fixed' | 'variable' })}
                    >
                      <option value="fixed">Custo Fixo Mensal</option>
                      <option value="variable">Custo Variável</option>
                    </select>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.1rem', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 800, color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={formData.is_recurring}
                      onChange={e => setFormData({ ...formData, is_recurring: e.target.checked })}
                      style={{ width: '18px', height: '18px', accentColor: '#d97706' }}
                    />
                    Despesa Fixa Recorrente
                  </label>
                </div>
              )}

              <div>
                <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Status Inicial</label>
                <select
                  style={{ width: '100%', padding: '0.8rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 800, outline: 'none' }}
                  value={formData.status}
                  onChange={e => setFormData({ ...formData, status: e.target.value as 'pending' | 'paid' })}
                >
                  <option value="pending">Pendente (A Pagar / A Receber)</option>
                  <option value="paid">Já Baixado (Pago / Recebido)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', color: '#475569', fontSize: '0.73rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.35rem' }}>Observações (Opcional)</label>
                <input
                  style={{ width: '100%', padding: '0.75rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 600, outline: 'none' }}
                  placeholder="Fornecedor, número de boleto, comprovante..."
                  value={formData.notes}
                  onChange={e => setFormData({ ...formData, notes: e.target.value })}
                />
              </div>
            </div>

            <button
              type="submit"
              style={{
                width: '100%',
                background: showModal === 'internal_receivable' ? '#059669' : showModal === 'operational_payable' ? '#0284c7' : '#dc2626',
                color: '#fff',
                border: 'none',
                padding: '1rem',
                borderRadius: '14px',
                cursor: 'pointer',
                fontWeight: 900,
                fontSize: '0.98rem',
                marginTop: '1.25rem',
                boxShadow: '0 10px 20px -3px rgba(0,0,0,0.15)'
              }}
            >
              {editingEntry ? 'Salvar Alterações' : 'Salvar Lançamento'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default Financeiro;
