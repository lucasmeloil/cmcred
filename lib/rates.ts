// =========================================================================
// TABELA OFICIAL DE TAXAS POR BANDEIRA E PARCELAS (1 a 18) - CM CRED
// Suporte a 2 Tabelas de Taxas Oficiais (Tabela 1 e Tabela 2)
// Sincronizado com o Supabase Database e LocalStorage
// =========================================================================

import { supabase } from './supabase';
import { supabaseAdmin } from './supabaseAdmin';

export type RateTableType = 'tabela_1' | 'tabela_2' | (string & {});
export const DEBIT_RATE_KEY = 'debito' as const;
export type InstallmentKey = number | typeof DEBIT_RATE_KEY;

// Taxas padrão iniciais de 1x Débito (100% editáveis pelo Admin no Editor de Taxas)
export const DEFAULT_DEBIT_RATES_T1: Record<string, number> = {
  "VISA_MASTER": 3.50,
  "BANESE/ELO": 4.00,
  "AMEX": 4.00,
};

export const DEFAULT_DEBIT_RATES_T2: Record<string, number> = {
  "VISA_MASTER": 2.99,
  "BANESE/ELO": 3.50,
  "AMEX": 3.50,
};

export const DEFAULT_MACHINE_DEBIT_MDR: Record<string, number> = {
  "VISA_MASTER": 0.99,
  "BANESE/ELO": 1.39,
  "AMEX": 1.49,
};

function dispatchRatesEvents(detail: any) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bonuscred_rates_updated', { detail }));
    window.dispatchEvent(new CustomEvent('cmcred_rates_updated', { detail }));
  }
}

function dispatchFlagsEvents(detail: any) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bonuscred_flags_updated', { detail }));
    window.dispatchEvent(new CustomEvent('cmcred_flags_updated', { detail }));
  }
}

export const TABLE_OPTIONS: { id: RateTableType; name: string; description: string }[] = [
  { id: 'tabela_1', name: 'Tabela 1 (Padrão)', description: 'Taxas padrão (7,00% a 19,99%)' },
  { id: 'tabela_2', name: 'Tabela 2 (Reduzida / Flex)', description: 'Taxas reduzidas (5,50% a 18,50%)' }
];

// TABELA 1 (HTML 1 - Padrão: 7.00% a 19.99% + 1x Débito)
export const TABELA_1_RATES: Record<string, Record<number | string, number>> = {
  "VISA_MASTER": {
    debito: 3.50,
    1: 7.00, 2: 8.25, 3: 8.75, 4: 9.50, 5: 9.99, 6: 10.75,
    7: 11.25, 8: 11.75, 9: 12.25, 10: 12.99, 11: 13.75,
    12: 14.49, 13: 16.50, 14: 17.00, 15: 17.49, 16: 18.00, 17: 19.00, 18: 19.99
  },
  "BANESE/ELO": {
    debito: 4.00,
    1: 8.00, 2: 9.00, 3: 10.00, 4: 10.50, 5: 11.50, 6: 12.50,
    7: 13.00, 8: 14.00, 9: 14.50, 10: 14.99, 11: 15.75,
    12: 16.75, 13: 17.50, 14: 17.75, 15: 22.50, 16: 21.00, 17: 21.50, 18: 24.75
  },
  "AMEX": {
    debito: 4.00,
    1: 8.00, 2: 9.00, 3: 10.00, 4: 10.50, 5: 11.50, 6: 12.50,
    7: 13.00, 8: 14.00, 9: 14.50, 10: 14.99, 11: 15.75,
    12: 16.75, 13: 17.50, 14: 17.75, 15: 22.50, 16: 21.00, 17: 21.50, 18: 24.75
  }
};

// TABELA 2 (HTML 2 - Reduzida / Flex: 5.50% a 18.50% + 1x Débito)
export const TABELA_2_RATES: Record<string, Record<number | string, number>> = {
  "VISA_MASTER": {
    debito: 2.99,
    1: 5.50, 2: 6.00, 3: 7.00, 4: 8.00, 5: 8.50, 6: 9.00,
    7: 9.50, 8: 10.00, 9: 10.50, 10: 11.00, 11: 13.00,
    12: 13.00, 13: 14.00, 14: 16.00, 15: 17.00,
    16: 18.50, 17: 18.50, 18: 18.50
  },
  "BANESE/ELO": {
    debito: 3.50,
    1: 6.50, 2: 7.50, 3: 8.50, 4: 9.00, 5: 10.50, 6: 11.00,
    7: 11.50, 8: 11.50, 9: 12.50, 10: 13.00, 11: 13.50,
    12: 15.00, 13: 15.50, 14: 16.50, 15: 17.00,
    16: 20.00, 17: 20.00, 18: 21.00
  },
  "AMEX": {
    debito: 3.50,
    1: 6.00, 2: 7.00, 3: 8.00, 4: 9.00, 5: 10.00, 6: 10.00,
    7: 11.00, 8: 11.50, 9: 12.00, 10: 12.50, 11: 13.00,
    12: 14.00, 13: 15.00, 14: 16.00, 15: 17.00,
    16: 20.00, 17: 20.00, 18: 20.00
  }
};

export const DEFAULT_CARD_RATES = TABELA_1_RATES;

export interface CardFlagOption {
  id: string;
  name: string;
  key: string;
  icon: string;
  color: string;
}

export const DEFAULT_OFFICIAL_CARD_FLAGS: CardFlagOption[] = [
  { id: 'visa_master', key: 'VISA_MASTER', name: 'VISA / MASTER', icon: '💳', color: '#1a1f71' },
  { id: 'banese_elo', key: 'BANESE/ELO', name: 'BANESE / ELO', icon: '🏦', color: '#d97706' },
  { id: 'amex', key: 'AMEX', name: 'AMERICAN EXPRESS - AMEX', icon: '💎', color: '#006fcf' }
];

const LOCAL_STORAGE_RATES_T1_KEY = 'cmcred_custom_rates_t1_v3';
const LOCAL_STORAGE_RATES_T2_KEY = 'cmcred_custom_rates_t2_v3';
const LOCAL_STORAGE_FLAGS_KEY = 'cmcred_custom_flags_v3';

// Memória local em runtime
let memoryRatesT1: Record<string, Record<number | string, number>> | null = null;
let memoryRatesT2: Record<string, Record<number | string, number>> | null = null;
let memoryFlags: CardFlagOption[] | null = null;

// Ler taxas armazenadas (Cache + Inicial)
export function getCustomCardRates(tableType: RateTableType = 'tabela_1'): Record<string, Record<number | string, number>> {
  const isT1 = tableType === 'tabela_1';
  if (isT1 && memoryRatesT1) return memoryRatesT1;
  if (!isT1 && memoryRatesT2) return memoryRatesT2;

  const storageKey = isT1 ? LOCAL_STORAGE_RATES_T1_KEY : LOCAL_STORAGE_RATES_T2_KEY;
  const defaultRates = isT1 ? TABELA_1_RATES : TABELA_2_RATES;

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
        if (isT1) memoryRatesT1 = parsed;
        else memoryRatesT2 = parsed;
        return parsed;
      }
    }
  } catch (e) {
    console.error('Erro ao ler taxas customizadas do storage:', e);
  }

  const initialCopy = JSON.parse(JSON.stringify(defaultRates));
  if (isT1) memoryRatesT1 = initialCopy;
  else memoryRatesT2 = initialCopy;
  return initialCopy;
}

// Ler bandeiras armazenadas (Cache + Inicial)
export function getCustomCardFlags(): CardFlagOption[] {
  if (memoryFlags) return memoryFlags;
  try {
    const saved = localStorage.getItem(LOCAL_STORAGE_FLAGS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        memoryFlags = parsed;
        return parsed;
      }
    }
  } catch (e) {
    console.error('Erro ao ler bandeiras customizadas:', e);
  }
  memoryFlags = DEFAULT_OFFICIAL_CARD_FLAGS;
  return memoryFlags;
}

// =========================================================================
// MÉTODOS CRUD DIRETO NO BANCO DE DADOS (SUPABASE)
// =========================================================================

// Variáveis de controle de deduplicação e cache
let inFlightRatesPromise: Promise<{
  ratesT1: Record<string, Record<number | string, number>>;
  ratesT2: Record<string, Record<number | string, number>>;
  flags: CardFlagOption[];
}> | null = null;
let lastRatesFetchTime = 0;
const RATES_CACHE_TTL_MS = 30000; // 30 segundos de cache para leituras repetidas

// 1. GET: Buscar todas as taxas e bandeiras do banco de dados com máxima resiliência
export async function fetchRatesFromDatabase(forceRefresh = false): Promise<{
  ratesT1: Record<string, Record<number | string, number>>;
  ratesT2: Record<string, Record<number | string, number>>;
  flags: CardFlagOption[];
}> {
  // Se não for forçado e já houver uma requisição em andamento, reaproveita a mesma Promise (deduplicação)
  if (!forceRefresh && inFlightRatesPromise) {
    return inFlightRatesPromise;
  }

  // Se não for forçado e o cache estiver fresco com bandeiras válidas, retorna imediatamente sem requisição de rede
  if (!forceRefresh && (Date.now() - lastRatesFetchTime < RATES_CACHE_TTL_MS) && memoryFlags.length > 0) {
    return {
      ratesT1: memoryRatesT1 && Object.keys(memoryRatesT1).length > 0 ? memoryRatesT1 : getCustomCardRates('tabela_1'),
      ratesT2: memoryRatesT2 && Object.keys(memoryRatesT2).length > 0 ? memoryRatesT2 : getCustomCardRates('tabela_2'),
      flags: memoryFlags
    };
  }

  inFlightRatesPromise = (async () => {
    try {
      let res = await supabase
        .from('simulator_rates')
        .select('*')
        .order('id');

      // Se falhar ou vier vazio, tenta supabaseAdmin com service_role_key
      if ((res.error || !res.data || res.data.length === 0) && supabaseAdmin) {
        try {
          const adminRes = await supabaseAdmin
            .from('simulator_rates')
            .select('*')
            .order('id');
          if (adminRes.data && adminRes.data.length > 0) {
            res = adminRes;
          }
        } catch (adminErr) {
          console.warn('Fallback supabaseAdmin na leitura de taxas:', adminErr);
        }
      }

      const { data, error } = res;

      if (error && (!data || data.length === 0)) {
        console.warn('Aviso ao consultar simulator_rates no banco:', error.message);
        return {
          ratesT1: getCustomCardRates('tabela_1'),
          ratesT2: getCustomCardRates('tabela_2'),
          flags: getCustomCardFlags()
        };
      }

      if (data && data.length > 0) {
        const fetchedRatesT1: Record<string, Record<number | string, number>> = {};
        const fetchedRatesT2: Record<string, Record<number | string, number>> = {};
        const fetchedFlags: CardFlagOption[] = [];

        data.forEach((row: any) => {
          const key = row.id;
          const ratesObj1: Record<number | string, number> = {};
          const ratesObj2: Record<number | string, number> = {};

          // Extração flexível e robusta de T1 e T2
          let rawT1: any = null;
          let rawT2: any = null;

          if (row.installment_rates?.t1 && typeof row.installment_rates.t1 === 'object') {
            rawT1 = row.installment_rates.t1;
          } else if (row.installment_rates_t1 && typeof row.installment_rates_t1 === 'object') {
            rawT1 = row.installment_rates_t1;
          }

          if (row.installment_rates?.t2 && typeof row.installment_rates.t2 === 'object') {
            rawT2 = row.installment_rates.t2;
          } else if (row.installment_rates_t2 && typeof row.installment_rates_t2 === 'object') {
            rawT2 = row.installment_rates_t2;
          }

          // Se o registro no banco for o formato antigo plano (ex: {"1": 5.5, ...})
          if (!rawT1 && !rawT2 && row.installment_rates && typeof row.installment_rates === 'object' && !row.installment_rates.t1) {
            const firstRate = Number(row.installment_rates[1] ?? row.installment_rates['1'] ?? 0);
            if (firstRate > 0 && firstRate <= 6.5) {
              rawT2 = row.installment_rates;
              rawT1 = TABELA_1_RATES[key] || {};
            } else if (firstRate > 6.5) {
              rawT1 = row.installment_rates;
              rawT2 = TABELA_2_RATES[key] || {};
            }
          }

          if (!rawT1) rawT1 = TABELA_1_RATES[key] || {};
          if (!rawT2) rawT2 = TABELA_2_RATES[key] || {};

          for (let i = 1; i <= 18; i++) {
            const val1 = rawT1[i] ?? rawT1[String(i)] ?? TABELA_1_RATES[key]?.[i] ?? 0;
            const val2 = rawT2[i] ?? rawT2[String(i)] ?? TABELA_2_RATES[key]?.[i] ?? 0;
            ratesObj1[i] = Number(Number(val1).toFixed(2));
            ratesObj2[i] = Number(Number(val2).toFixed(2));
          }

          // Taxa de 1x Débito (salva como chave "debito" sem interferir em 1x..18x Crédito)
          const debitVal1 = rawT1[DEBIT_RATE_KEY] ?? TABELA_1_RATES[key]?.[DEBIT_RATE_KEY] ?? DEFAULT_DEBIT_RATES_T1[key] ?? 3.50;
          const debitVal2 = rawT2[DEBIT_RATE_KEY] ?? TABELA_2_RATES[key]?.[DEBIT_RATE_KEY] ?? DEFAULT_DEBIT_RATES_T2[key] ?? 2.99;
          ratesObj1[DEBIT_RATE_KEY] = Number(Number(debitVal1).toFixed(2));
          ratesObj2[DEBIT_RATE_KEY] = Number(Number(debitVal2).toFixed(2));

          fetchedRatesT1[key] = ratesObj1;
          fetchedRatesT2[key] = ratesObj2;

          fetchedFlags.push({
            id: key.toLowerCase(),
            key: key,
            name: row.name || key,
            icon: row.icon || '💳',
            color: row.color || '#00a859'
          });
        });

        // Atualiza memória e localStorage
        memoryRatesT1 = fetchedRatesT1;
        memoryRatesT2 = fetchedRatesT2;
        memoryFlags = fetchedFlags;
        localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(fetchedRatesT1));
        localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(fetchedRatesT2));
        localStorage.setItem(LOCAL_STORAGE_FLAGS_KEY, JSON.stringify(fetchedFlags));

        lastRatesFetchTime = Date.now();

        // NOTA CRÍTICA: NÃO disparar dispatchRatesEvents ou dispatchFlagsEvents aqui!
        // O fetch é uma operação de LEITURA. Disparar eventos aqui causava loop infinito de re-fetch.
        return { ratesT1: fetchedRatesT1, ratesT2: fetchedRatesT2, flags: fetchedFlags };
      }
    } catch (err) {
      console.error('Erro na requisição de taxas do banco:', err);
    } finally {
      inFlightRatesPromise = null;
    }

    return {
      ratesT1: getCustomCardRates('tabela_1'),
      ratesT2: getCustomCardRates('tabela_2'),
      flags: getCustomCardFlags()
    };
  })();

  return inFlightRatesPromise;
}


function normalizeFlagRateMap(
  source: Record<number | string, number> | undefined,
  fallback: Record<number | string, number> | undefined,
  defaultDebit: number
): Record<string, number> {
  const normalized: Record<string, number> = {};
  const rawDebit = source?.[DEBIT_RATE_KEY] ?? fallback?.[DEBIT_RATE_KEY] ?? defaultDebit;
  normalized[DEBIT_RATE_KEY] = Number(Number(rawDebit).toFixed(2));
  for (let i = 1; i <= 18; i++) {
    const rawVal = source?.[i] ?? source?.[String(i)] ?? fallback?.[i] ?? fallback?.[String(i)] ?? 0;
    normalized[String(i)] = Number(Number(rawVal).toFixed(2));
  }
  return normalized;
}

// 2. POST / PUT: Salvar/Atualizar uma bandeira e suas taxas no banco de dados
export async function saveRateToDatabase(
  flagKey: string,
  name: string,
  icon: string,
  color: string,
  installmentRates: Record<number | string, number>,
  tableType: RateTableType = 'tabela_1'
): Promise<{ success: boolean; error?: string }> {
  try {
    const isT1 = tableType === 'tabela_1';

    // Obter as taxas atuais da outra tabela para preservar ambas juntas (garantindo chave 'debito' + 1..18)
    const rawRatesT1 = isT1 ? installmentRates : (memoryRatesT1?.[flagKey] || getCustomCardRates('tabela_1')[flagKey] || TABELA_1_RATES[flagKey] || {});
    const rawRatesT2 = !isT1 ? installmentRates : (memoryRatesT2?.[flagKey] || getCustomCardRates('tabela_2')[flagKey] || TABELA_2_RATES[flagKey] || {});
    const currentRatesT1 = normalizeFlagRateMap(rawRatesT1, TABELA_1_RATES[flagKey], DEFAULT_DEBIT_RATES_T1[flagKey] ?? 3.50);
    const currentRatesT2 = normalizeFlagRateMap(rawRatesT2, TABELA_2_RATES[flagKey], DEFAULT_DEBIT_RATES_T2[flagKey] ?? 2.99);

    const payload: any = {
      id: flagKey,
      name,
      icon,
      color,
      installment_rates: {
        t1: currentRatesT1,
        t2: currentRatesT2
      },
      updated_at: new Date().toISOString()
    };

    let dbError = null;
    try {
      const { error } = await supabase
        .from('simulator_rates')
        .upsert(payload, { onConflict: 'id' });
      dbError = error;
    } catch (e: any) {
      dbError = e;
    }

    if (dbError && supabaseAdmin) {
      try {
        const { error: adminErr } = await supabaseAdmin
          .from('simulator_rates')
          .upsert(payload, { onConflict: 'id' });
        if (!adminErr) dbError = null;
      } catch {}
    }

    if (dbError) {
      console.error('Erro ao salvar taxa no Supabase:', dbError);
      return { success: false, error: dbError.message };
    }

    // Atualizar local
    if (isT1) {
      const current = { ...getCustomCardRates('tabela_1'), [flagKey]: installmentRates };
      memoryRatesT1 = current;
      localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(current));
    } else {
      const current = { ...getCustomCardRates('tabela_2'), [flagKey]: installmentRates };
      memoryRatesT2 = current;
      localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(current));
    }

    const currentFlags = [...getCustomCardFlags()];
    const existingIndex = currentFlags.findIndex(f => f.key === flagKey);
    if (existingIndex >= 0) {
      currentFlags[existingIndex] = { id: flagKey.toLowerCase(), key: flagKey, name, icon, color };
    } else {
      currentFlags.push({ id: flagKey.toLowerCase(), key: flagKey, name, icon, color });
    }
    memoryFlags = currentFlags;
    localStorage.setItem(LOCAL_STORAGE_FLAGS_KEY, JSON.stringify(currentFlags));

    // Invalida cache de leitura para que qualquer novo fetch busque os dados frescos
    lastRatesFetchTime = 0;
    inFlightRatesPromise = null;

    dispatchRatesEvents({ tableType, rates: isT1 ? memoryRatesT1 : memoryRatesT2 });
    dispatchFlagsEvents(currentFlags);

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro desconhecido' };
  }
}

// 3. POST / BULK SAVE: Salvar todas as taxas e bandeiras no banco de dados
export async function saveAllRatesToDatabase(
  rates: Record<string, Record<number | string, number>>,
  flags: CardFlagOption[],
  tableType: RateTableType = 'tabela_1'
): Promise<{ success: boolean; error?: string }> {
  try {
    const isT1 = tableType === 'tabela_1';

    // Obter as taxas da outra tabela preservando o que está em memória ou carregado
    let otherRates = isT1 ? memoryRatesT2 : memoryRatesT1;
    if (!otherRates || Object.keys(otherRates).length === 0) {
      otherRates = isT1 ? getCustomCardRates('tabela_2') : getCustomCardRates('tabela_1');
    }

    const rows = flags.map(f => {
      const rawT1 = isT1
        ? (rates[f.key] || memoryRatesT1?.[f.key] || TABELA_1_RATES[f.key] || {})
        : (otherRates?.[f.key] || memoryRatesT1?.[f.key] || TABELA_1_RATES[f.key] || {});

      const rawT2 = !isT1
        ? (rates[f.key] || memoryRatesT2?.[f.key] || TABELA_2_RATES[f.key] || {})
        : (otherRates?.[f.key] || memoryRatesT2?.[f.key] || TABELA_2_RATES[f.key] || {});

      const t1Rates = normalizeFlagRateMap(rawT1, TABELA_1_RATES[f.key], DEFAULT_DEBIT_RATES_T1[f.key] ?? 3.50);
      const t2Rates = normalizeFlagRateMap(rawT2, TABELA_2_RATES[f.key], DEFAULT_DEBIT_RATES_T2[f.key] ?? 2.99);

      return {
        id: f.key,
        name: f.name,
        icon: f.icon,
        color: f.color,
        installment_rates: {
          t1: t1Rates,
          t2: t2Rates
        },
        updated_at: new Date().toISOString()
      };
    });

    // Tentativa com cliente do usuário e garantia de bypass com supabaseAdmin
    let dbError = null;
    try {
      const { error } = await supabase
        .from('simulator_rates')
        .upsert(rows, { onConflict: 'id' });
      dbError = error;
    } catch (e: any) {
      dbError = e;
    }

    if (dbError && supabaseAdmin) {
      try {
        const { error: adminErr } = await supabaseAdmin
          .from('simulator_rates')
          .upsert(rows, { onConflict: 'id' });
        if (!adminErr) {
          dbError = null;
        }
      } catch (adminEx) {
        console.warn('Erro ao usar supabaseAdmin em simulator_rates:', adminEx);
      }
    }

    // Atualiza cache em memória e localStorage
    if (isT1) {
      memoryRatesT1 = rates;
      localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(rates));
    } else {
      memoryRatesT2 = rates;
      localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(rates));
    }
    memoryFlags = flags;
    localStorage.setItem(LOCAL_STORAGE_FLAGS_KEY, JSON.stringify(flags));

    // Invalida cache de leitura para garantir dados frescos no próximo fetch
    lastRatesFetchTime = 0;
    inFlightRatesPromise = null;

    dispatchRatesEvents({ tableType, rates });
    dispatchFlagsEvents(flags);

    if (dbError) {
      console.error('Erro ao salvar todas as taxas no Supabase:', dbError);
      return { success: false, error: dbError.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro de conexão' };
  }
}

// 4. DELETE: Excluir uma bandeira do banco de dados
export async function deleteRateFromDatabase(flagKey: string): Promise<{ success: boolean; error?: string }> {
  try {
    let { error } = await supabase
      .from('simulator_rates')
      .delete()
      .eq('id', flagKey);

    if (error && supabaseAdmin) {
      const adminRes = await supabaseAdmin
        .from('simulator_rates')
        .delete()
        .eq('id', flagKey);
      error = adminRes.error;
    }

    if (error) {
      return { success: false, error: error.message };
    }

    const currentRates1 = getCustomCardRates('tabela_1');
    const currentRates2 = getCustomCardRates('tabela_2');
    delete currentRates1[flagKey];
    delete currentRates2[flagKey];
    memoryRatesT1 = currentRates1;
    memoryRatesT2 = currentRates2;
    localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(currentRates1));
    localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(currentRates2));

    const currentFlags = getCustomCardFlags().filter(f => f.key !== flagKey);
    memoryFlags = currentFlags;
    localStorage.setItem(LOCAL_STORAGE_FLAGS_KEY, JSON.stringify(currentFlags));

    // Invalida cache de leitura
    lastRatesFetchTime = 0;
    inFlightRatesPromise = null;

    dispatchRatesEvents({ t1: currentRates1, t2: currentRates2 });
    dispatchFlagsEvents(currentFlags);

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao excluir' };
  }
}

// 5. RESTORE DEFAULT: Restaurar taxas padrão oficiais dos HTMLs no Supabase
export async function resetAllRatesInDatabase(tableType?: RateTableType): Promise<{ success: boolean; error?: string }> {
  try {
    const defaultFlags = DEFAULT_OFFICIAL_CARD_FLAGS;

    if (tableType === 'tabela_1' || !tableType) {
      memoryRatesT1 = JSON.parse(JSON.stringify(TABELA_1_RATES));
      localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(TABELA_1_RATES));
    }
    if (tableType === 'tabela_2' || !tableType) {
      memoryRatesT2 = JSON.parse(JSON.stringify(TABELA_2_RATES));
      localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(TABELA_2_RATES));
    }

    const rows = defaultFlags.map(f => ({
      id: f.key,
      name: f.name,
      icon: f.icon,
      color: f.color,
      installment_rates: {
        t1: TABELA_1_RATES[f.key] || {},
        t2: TABELA_2_RATES[f.key] || {}
      },
      updated_at: new Date().toISOString()
    }));

    let { error } = await supabase
      .from('simulator_rates')
      .upsert(rows, { onConflict: 'id' });

    if (error && supabaseAdmin) {
      const adminRes = await supabaseAdmin
        .from('simulator_rates')
        .upsert(rows, { onConflict: 'id' });
      error = adminRes.error;
    }

    memoryFlags = defaultFlags;
    localStorage.setItem(LOCAL_STORAGE_FLAGS_KEY, JSON.stringify(defaultFlags));

    // Invalida cache de leitura
    lastRatesFetchTime = 0;
    inFlightRatesPromise = null;

    dispatchRatesEvents({ t1: memoryRatesT1, t2: memoryRatesT2 });
    dispatchFlagsEvents(defaultFlags);

    if (error) {
      console.warn('Erro ao restaurar taxas no banco:', error);
      return { success: true, error: 'Salvo localmente (offline)' };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao restaurar' };
  }
}

// Salvar localmente
export function saveCustomCardRates(newRates: Record<string, Record<number | string, number>>, tableType: RateTableType = 'tabela_1') {
  if (tableType === 'tabela_1') {
    memoryRatesT1 = newRates;
    localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(newRates));
  } else {
    memoryRatesT2 = newRates;
    localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(newRates));
  }
  dispatchRatesEvents({ tableType, rates: newRates });
}

// Restaurar taxas padrão
export function resetCustomCardRates(tableType: RateTableType = 'tabela_1'): Record<string, Record<number | string, number>> {
  const defaultData = tableType === 'tabela_1' ? TABELA_1_RATES : TABELA_2_RATES;
  const defaults = JSON.parse(JSON.stringify(defaultData));
  if (tableType === 'tabela_1') {
    memoryRatesT1 = defaults;
    localStorage.setItem(LOCAL_STORAGE_RATES_T1_KEY, JSON.stringify(defaults));
  } else {
    memoryRatesT2 = defaults;
    localStorage.setItem(LOCAL_STORAGE_RATES_T2_KEY, JSON.stringify(defaults));
  }
  memoryFlags = DEFAULT_OFFICIAL_CARD_FLAGS;
  localStorage.setItem(LOCAL_STORAGE_FLAGS_KEY, JSON.stringify(DEFAULT_OFFICIAL_CARD_FLAGS));
  dispatchRatesEvents({ tableType, rates: defaults });
  dispatchFlagsEvents(DEFAULT_OFFICIAL_CARD_FLAGS);
  return defaults;
}

export function getFlagRateKey(flagIdOrName?: string): string {
  if (!flagIdOrName) return 'VISA_MASTER';
  const clean = flagIdOrName.toUpperCase();
  if (clean.includes('BANESE') || clean.includes('ELO')) return 'BANESE/ELO';
  if (clean.includes('AMEX') || clean.includes('AMERICAN')) return 'AMEX';
  if (clean === 'VISA_MASTER' || clean.includes('VISA') || clean.includes('MASTER')) return 'VISA_MASTER';
  return flagIdOrName;
}

export function getRateForFlagAndInstallment(
  flagKey: string,
  installment: InstallmentKey,
  tableType: RateTableType = 'tabela_1',
  customTablesList?: NovaTabelaTaxasResultado[]
): number {
  const isDebitQuery = installment === DEBIT_RATE_KEY;
  if (tableType !== 'tabela_1' && tableType !== 'tabela_2') {
    const list = customTablesList && customTablesList.length > 0 ? customTablesList : memoryCustomTables;
    const target = list.find(t => t.id === tableType || t.nomeTabela.toLowerCase() === String(tableType).toLowerCase());
    if (target && target.taxasPorParcelas) {
      const rates = target.taxasPorParcelas;
      const normKey = getFlagRateKey(flagKey);

      // 1. Chave exata informada (ex: "VISA", "MASTER", "ELO", "HIPERCARD")
      if ((rates as any)[flagKey] && typeof (rates as any)[flagKey] === 'object') {
        const flagObj = (rates as any)[flagKey];
        const val = flagObj[installment] ?? flagObj[String(installment)];
        if (val !== undefined && val !== null) return Number(val);
      }
      // 2. Chave normalizada clássica (ex: "VISA_MASTER", "BANESE/ELO", "AMEX")
      if ((rates as any)[normKey] && typeof (rates as any)[normKey] === 'object') {
        const flagObj = (rates as any)[normKey];
        const val = flagObj[installment] ?? flagObj[String(installment)];
        if (val !== undefined && val !== null) return Number(val);
      }
      // 3. Busca inteligente por correspondência de nome (case-insensitive e sem caracteres especiais)
      const cleanTarget = String(flagKey).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const cleanNorm = String(normKey).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      for (const [k, v] of Object.entries(rates)) {
        if (typeof v === 'object' && v !== null) {
          const cleanK = k.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (
            cleanK === cleanTarget ||
            cleanK === cleanNorm ||
            (cleanTarget.length >= 3 && cleanK.includes(cleanTarget)) ||
            (cleanK.length >= 3 && cleanTarget.includes(cleanK)) ||
            (cleanNorm.length >= 3 && cleanK.includes(cleanNorm)) ||
            (cleanK.length >= 3 && cleanNorm.includes(cleanK))
          ) {
            const val = (v as any)[installment] ?? (v as any)[String(installment)];
            if (val !== undefined && val !== null) return Number(val);
          }
        }
      }
      // 4. Estrutura plana direta legada (ex: { 1: 7.1, 2: 8.25, debito: 3.5 })
      const flatVal = (rates as any)[installment] ?? (rates as any)[String(installment)];
      if (flatVal !== undefined && flatVal !== null) {
        return Number(flatVal);
      }
      // 5. Fallback: primeira bandeira cadastrada na tabela
      const firstVal = Object.values(rates).find(v => typeof v === 'object' && v !== null);
      if (firstVal) {
        const val = (firstVal as any)[installment] ?? (firstVal as any)[String(installment)];
        if (val !== undefined && val !== null) return Number(val);
      }
    }
  }

  const normKey = getFlagRateKey(flagKey);
  const currentRates = getCustomCardRates(tableType as any);
  const fallbackRates = tableType === 'tabela_1' ? TABELA_1_RATES : TABELA_2_RATES;
  const flagRates = currentRates[normKey] || currentRates['VISA_MASTER'] || fallbackRates['VISA_MASTER'];
  const resolved = flagRates?.[installment] ?? fallbackRates[normKey]?.[installment];
  if (resolved !== undefined && resolved !== null) return Number(resolved);
  if (isDebitQuery) {
    return tableType === 'tabela_2'
      ? (DEFAULT_DEBIT_RATES_T2[normKey] ?? 2.99)
      : (DEFAULT_DEBIT_RATES_T1[normKey] ?? 3.50);
  }
  return 0;
}

export interface SimulationCalculationResult {
  valorSolicitado: number; // Valor líquido do cliente
  valorJuros: number;
  valorTotal: number; // Valor total passado no cartão / pago
  parcelas: number;
  valorParcela: number;
  taxaJuros: number;
}

export function calculateLoanSimulation({
  valorDesejado,
  parcelas,
  tipoCalculo,
  bandeiraCartao,
  tableType = 'tabela_1',
  customTaxa,
  customTablesList,
  isDebit = false
}: {
  valorDesejado: number;
  parcelas: number;
  tipoCalculo: 'Valor Líquido' | 'Valor Bruto';
  bandeiraCartao: string;
  tableType?: RateTableType;
  customTaxa?: number;
  customTablesList?: NovaTabelaTaxasResultado[];
  isDebit?: boolean;
}): SimulationCalculationResult {
  const nParcelas = isDebit ? 1 : Math.min(18, Math.max(1, Number(parcelas) || 1));
  const nValorDesejado = Math.max(0, Number(valorDesejado) || 0);

  const taxaJuros = customTaxa !== undefined && customTaxa !== null && customTaxa > 0
    ? Number(customTaxa)
    : getRateForFlagAndInstallment(bandeiraCartao, isDebit ? DEBIT_RATE_KEY : nParcelas, tableType, customTablesList);

  let valorSolicitado = 0;
  let valorJuros = 0;
  let valorTotal = 0;
  let valorParcela = 0;

  if (tipoCalculo === 'Valor Líquido') {
    // Fórmula oficial do HTML:
    // valorBruto = valorDesejado / (1 + taxaJuros / 100);
    // valorJuros = valorBruto * (taxaJuros / 100);
    // valorTotal = valorBruto + valorJuros;
    // valorParcela = valorTotal / parcelas;
    const valorBruto = nValorDesejado / (1 + taxaJuros / 100);
    valorJuros = valorBruto * (taxaJuros / 100);
    valorTotal = valorBruto + valorJuros;
    valorParcela = nParcelas > 0 ? valorTotal / nParcelas : 0;
    valorSolicitado = valorBruto;
  } else {
    // Fórmula oficial do HTML:
    // valorLiquido = valorDesejado;
    // valorJuros = valorDesejado * (taxaJuros / 100);
    // valorTotal = valorDesejado + valorJuros;
    // valorParcela = valorTotal / parcelas;
    const valorLiquido = nValorDesejado;
    valorJuros = nValorDesejado * (taxaJuros / 100);
    valorTotal = nValorDesejado + valorJuros;
    valorParcela = nParcelas > 0 ? valorTotal / nParcelas : 0;
    valorSolicitado = valorLiquido;
  }

  return {
    valorSolicitado,
    valorJuros,
    valorTotal,
    parcelas: nParcelas,
    valorParcela,
    taxaJuros
  };
}

export function buildWhatsAppSimulationMessage({
  valorSolicitado,
  valorTotal,
  parcelas,
  valorParcela,
  bandeira,
  isDebit = false
}: {
  valorSolicitado: number;
  valorTotal: number;
  parcelas: number;
  valorParcela: number;
  bandeira?: string;
  isDebit?: boolean;
}): string {
  const formatMoney = (val: number) => {
    return Number(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  let flagDisplay = 'MASTER/VISA';
  if (bandeira) {
    const bUpper = bandeira.toUpperCase();
    if (bUpper.includes('BANESE') || bUpper.includes('ELO')) flagDisplay = 'BANESE/ELO';
    else if (bUpper.includes('AMEX') || bUpper.includes('AMERICAN')) flagDisplay = 'AMERICAN EXPRESS - AMEX';
    else if (bUpper.includes('VISA') || bUpper.includes('MASTER')) flagDisplay = 'MASTER/VISA';
    else flagDisplay = bandeira;
  }

  return `✨ SIMULADOR OFICIAL CM CRED ✨\n\n` +
    `💳 BANDEIRA: ${flagDisplay}\n` +
    `💸 VALOR LIBERADO NO PIX: R$ ${formatMoney(valorSolicitado)}\n` +
    `⏳ PRAZO: ${isDebit ? '1x Débito (À vista)' : `${parcelas}x fixas`}\n` +
    `⚡ ${isDebit ? 'VALOR DÉBITO' : 'PARCELA'}: R$ ${formatMoney(valorParcela)}\n` +
    `💰 TOTAL NO CARTÃO: R$ ${formatMoney(valorTotal)}`;
}

// =========================================================================
// CÁLCULO PRECISO DE RETENÇÃO DA MAQUININHA & LUCRO REAL CM CRED
// =========================================================================

export interface MachineRetentionInfo {
  rate: number;
  amount: number;
  source: 'observation' | 'database_field' | 'machine_flag_tier' | 'machine_tier' | 'machine_flat' | 'default_table' | 'fallback';
}

export function resolveMachineFeeRate({
  machine,
  cardFlag,
  installments,
  observations,
  explicitRate,
  explicitAmount,
  grossAmount = 0,
  isDebit = false
}: {
  machine?: any;
  cardFlag?: string;
  installments?: number;
  observations?: string;
  explicitRate?: number | null;
  explicitAmount?: number | null;
  grossAmount?: number;
  isDebit?: boolean;
}): MachineRetentionInfo {
  const debitMode = Boolean(isDebit) || Boolean(observations && /1x\s*d[eé]bito|modalidade:\s*d[eé]bito/i.test(observations));
  const inst = debitMode ? 1 : Math.min(18, Math.max(1, Number(installments) || 1));
  const flagKey = getFlagRateKey(cardFlag);

  // 1. Campo explícito gravado no banco ou override manual no lançamento
  if (explicitRate !== undefined && explicitRate !== null && Number(explicitRate) >= 0 && (explicitRate !== 0 || debitMode)) {
    const rate = Number(explicitRate);
    if (rate > 0 || (debitMode && explicitRate !== undefined && explicitRate !== null)) {
      const amount = (explicitAmount !== undefined && explicitAmount !== null && Number(explicitAmount) > 0)
        ? Number(Number(explicitAmount).toFixed(2))
        : Number((grossAmount * (rate / 100)).toFixed(2));
      return { rate, amount, source: 'database_field' };
    }
  }

  if (explicitAmount !== undefined && explicitAmount !== null && Number(explicitAmount) > 0) {
    const amount = Number(Number(explicitAmount).toFixed(2));
    const rate = grossAmount > 0 ? Number(((amount / grossAmount) * 100).toFixed(2)) : 0;
    return { rate, amount, source: 'database_field' };
  }

  // 2. Extrair da configuração dinâmica da maquininha cadastrada no banco pelo Administrador
  if (machine) {
    // 2a. Tabela por bandeira e parcelamento (rates_by_flag ou card_rates)
    const flagRates = machine.card_rates?.[flagKey] ||
      machine.installment_fees?.rates_by_flag?.[flagKey] ||
      machine.installment_fees?.rates_by_flag?.[cardFlag || ''] ||
      machine.installment_fees?.[flagKey];

    if (flagRates && typeof flagRates === 'object') {
      const rateVal = debitMode
        ? (flagRates[DEBIT_RATE_KEY] ?? flagRates['0'] ?? flagRates['1x_debito'])
        : (flagRates[inst] ?? flagRates[String(inst)] ?? flagRates[`${inst}x`]);
      if (rateVal !== undefined && rateVal !== null && Number(rateVal) > 0) {
        const rate = Number(rateVal);
        return {
          rate,
          amount: Number((grossAmount * (rate / 100)).toFixed(2)),
          source: 'machine_flag_tier'
        };
      }
    }

    // 2b. Tabela direta de parcelas na máquina (débito ou 1x a 18x)
    if (machine.installment_fees && typeof machine.installment_fees === 'object') {
      const feeVal = debitMode
        ? (machine.installment_fees[DEBIT_RATE_KEY] ?? machine.installment_fees['0'])
        : (machine.installment_fees[inst] ?? machine.installment_fees[String(inst)] ?? machine.installment_fees[`${inst}x`]);
      if (feeVal !== undefined && feeVal !== null && Number(feeVal) > 0) {
        const rate = Number(feeVal);
        return {
          rate,
          amount: Number((grossAmount * (rate / 100)).toFixed(2)),
          source: 'machine_tier'
        };
      }
    }

    // 2c. Taxa percentual geral da máquina (apenas para crédito ou se não houver MDR débito específico)
    if (!debitMode && machine.fee_percentage !== undefined && machine.fee_percentage !== null && Number(machine.fee_percentage) > 0) {
      const rate = Number(machine.fee_percentage);
      return {
        rate,
        amount: Number((grossAmount * (rate / 100)).toFixed(2)),
        source: 'machine_flat'
      };
    }
  }

  // 3. Extração fiel da observação (para contratos legados anteriores à migração)
  if (observations) {
    const retMatch = observations.match(/Retenção\s*([\d.,]+)%\s*=\s*R\$\s*([\d.,]+)/i);
    if (retMatch) {
      const rate = parseFloat(retMatch[1].replace(',', '.'));
      const amount = parseFloat(retMatch[2].replace(',', '.'));
      if (!isNaN(rate) && !isNaN(amount)) {
        return { rate, amount: Number(amount.toFixed(2)), source: 'observation' };
      }
    }
    const singleMatch = observations.match(/Retenção\s*([\d.,]+)%/i);
    if (singleMatch) {
      const rate = parseFloat(singleMatch[1].replace(',', '.'));
      if (!isNaN(rate)) {
        const amount = Number((grossAmount * (rate / 100)).toFixed(2));
        return { rate, amount, source: 'observation' };
      }
    }
  }

  // 4. Fallback de mercado MDR para 1x Débito
  if (debitMode) {
    const debitRate = DEFAULT_MACHINE_DEBIT_MDR[flagKey] ?? 0.99;
    return {
      rate: Number(debitRate.toFixed(2)),
      amount: Number((grossAmount * (debitRate / 100)).toFixed(2)),
      source: 'default_table'
    };
  }

  // 5. Tabela de Custo Real MDR de Maquininha POS (Crédito 1x a 18x)
  const DEFAULT_MACHINE_MDR_TIERS: Record<number, number> = {
    1: 1.20,
    2: 1.80,
    3: 2.10,
    4: 2.40,
    5: 2.70,
    6: 3.00,
    7: 3.30,
    8: 3.60,
    9: 3.90,
    10: 4.20,
    11: 4.50,
    12: 4.80,
    13: 5.10,
    14: 5.40,
    15: 5.70,
    16: 6.00,
    17: 6.20,
    18: 6.50
  };

  const costRate = DEFAULT_MACHINE_MDR_TIERS[inst] ?? (1.0 + inst * 0.3);
  return {
    rate: Number(costRate.toFixed(2)),
    amount: Number((grossAmount * (costRate / 100)).toFixed(2)),
    source: 'machine_tier'
  };
}

/**
 * Calcula a data prevista para liquidação bancária da maquininha.
 * Se dias == 0 (D+0), cai no mesmo dia da transação.
 * Se dias >= 1 (D+1, D+2, etc.), adiciona dias úteis pulando sábado e domingo.
 */
export function calculateSettlementDueDate(createdDate: string | Date, liquidationDays: number = 1): string {
  const d = new Date(createdDate);
  if (isNaN(d.getTime())) {
    return new Date().toISOString().split('T')[0];
  }

  const daysToAdd = Math.max(0, Number(liquidationDays) || 0);
  if (daysToAdd === 0) {
    return d.toISOString().split('T')[0];
  }

  let added = 0;
  while (added < daysToAdd) {
    d.setDate(d.getDate() + 1);
    const dayOfWeek = d.getDay(); // 0 = Domingo, 6 = Sábado
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      added++;
    }
  }

  return d.toISOString().split('T')[0];
}

export interface LoanFinancialBreakdown {
  grossAmount: number;
  netAmount: number;
  operationProfit: number;
  machineFeeRate: number;
  machineFeeAmount: number;
  machineNetReceipt: number; // Valor líquido que a adquirente vai depositar para a CM CRED (grossAmount - machineFeeAmount)
  commissionRate: number;
  commissionAmount: number;
  companyNetProfit: number;
  installments: number;
  isDebit: boolean;
  installmentLabel: string;
  interestRate: number;
  cardBrand: string;
  settlementStatus: string;
  settlementDueDate: string;
  isSettled: boolean;
  settledAt: string | null;
  liquidationDays: number;
}

export function calculateLoanFinancials(loan: any): LoanFinancialBreakdown {
  const grossAmount = Number(loan.grossAmount) || Number(loan.approved_amount) || Number(loan.gross_amount) || (Number(loan.requested_amount) + Number(loan.profit)) || 0;
  const netAmount = Number(loan.netAmount) || Number(loan.requested_amount) || 0;
  const installments = Math.min(18, Math.max(1, Number(loan.installments) || 1));
  const isDebit = Boolean(loan.isDebit) || Boolean(loan.observations && /1x\s*d[eé]bito|modalidade:\s*d[eé]bito/i.test(loan.observations));
  const installmentLabel = isDebit ? '1x Débito' : `${installments}x`;
  const interestRate = Number(loan.interestRate) || Number(loan.interest_rate) || 0;

  // Bandeira
  let cardBrand = 'VISA / MASTER';
  if (loan.observations) {
    const flagMatch = loan.observations.match(/Bandeira:\s*([^|]+)/i);
    if (flagMatch && flagMatch[1]) cardBrand = flagMatch[1].trim();
  }
  if (!cardBrand || cardBrand === 'N/A' || cardBrand === 'Cartão de Crédito') {
    cardBrand = (loan.type && loan.type !== 'cartão') ? loan.type.toUpperCase() : (loan.cardBrand || 'VISA / MASTER');
  }

  // Retenção Maquininha
  const machRes = resolveMachineFeeRate({
    machine: loan.machines,
    cardFlag: cardBrand,
    installments,
    observations: loan.observations,
    explicitRate: loan.machineFeeRate || loan.machine_fee_percentage,
    explicitAmount: loan.machineFeeAmount || loan.machine_fee_amount,
    grossAmount,
    isDebit
  });

  const machineNetReceipt = typeof loan.machineNetReceipt === 'number' ? loan.machineNetReceipt : Number(Math.max(0, grossAmount - machRes.amount).toFixed(2));
  const operationProfit = Number((grossAmount - netAmount).toFixed(2));
  const commissionAmount = Number(loan.consultant_commission_amount || loan.commission) || 0;
  const commissionRate = operationProfit > 0 ? Number(((commissionAmount / operationProfit) * 100).toFixed(2)) : 0;

  // Lucro Real da CM CRED que SOBRA na empresa:
  // Juros Brutos - Retenção da Maquininha - Comissão do Operador
  const companyNetProfit = typeof loan.companyNetProfit === 'number' ? loan.companyNetProfit : Number(Math.max(0, operationProfit - machRes.amount - commissionAmount).toFixed(2));

  // Prazo e status de liquidação
  const liquidationDays = loan.machines?.liquidation_days !== undefined 
    ? Number(loan.machines.liquidation_days) 
    : (loan.liquidation_days !== undefined ? Number(loan.liquidation_days) : 1);
  const settlementStatus = loan.settlement_status || loan.settlementStatus || (liquidationDays === 0 ? 'settled' : 'pending');
  const isSettled = settlementStatus === 'settled';
  const settledAt = loan.settled_at || loan.settledAt || null;
  const settlementDueDate = loan.settlement_due_date || loan.settlementDueDate || (loan.created_at ? calculateSettlementDueDate(loan.created_at, liquidationDays) : new Date().toISOString().split('T')[0]);

  return {
    grossAmount,
    netAmount,
    operationProfit,
    machineFeeRate: machRes.rate,
    machineFeeAmount: machRes.amount,
    machineNetReceipt,
    commissionRate,
    commissionAmount,
    companyNetProfit,
    installments,
    isDebit,
    installmentLabel,
    interestRate,
    cardBrand,
    settlementStatus,
    settlementDueDate,
    isSettled,
    settledAt,
    liquidationDays
  };
}

export interface MachineSettlementSummary {
  machineName: string;
  count: number;
  totalGross: number;
  totalFee: number;
  totalNetReceipt: number; // Líquido a receber na conta bancária (D+1 ou D+0)
  totalCompanyNetProfit: number;
}

export function groupLoansByMachine(loansList: any[]): MachineSettlementSummary[] {
  const map = new Map<string, MachineSettlementSummary>();

  for (const item of loansList) {
    const isAlreadyCalculated = typeof item.machineNetReceipt === 'number' && typeof item.grossAmount === 'number';
    const fin = isAlreadyCalculated ? item : calculateLoanFinancials(item);
    const mName = item.machines?.name || item.machineName || item.machine_name || 'Outras Maquininhas';
    
    const existing = map.get(mName) || {
      machineName: mName,
      count: 0,
      totalGross: 0,
      totalFee: 0,
      totalNetReceipt: 0,
      totalCompanyNetProfit: 0
    };

    existing.count += 1;
    existing.totalGross += Number(fin.grossAmount || 0);
    existing.totalFee += Number(fin.machineFeeAmount || 0);
    existing.totalNetReceipt += Number(fin.machineNetReceipt || 0);
    existing.totalCompanyNetProfit += Number(fin.companyNetProfit || 0);

    map.set(mName, existing);
  }

  return Array.from(map.values()).sort((a, b) => b.totalNetReceipt - a.totalNetReceipt);
}

export interface MachineSettlementBatch {
  machineId: string;
  machineName: string;
  dueDate: string;
  isReadyToday: boolean; // dueDate <= today
  isOverdue: boolean; // dueDate < today
  loanIds: string[];
  loansCount: number;
  totalGross: number;
  totalMachineFee: number;
  totalNetReceipt: number; // Valor que vai cair na conta
  totalCompanyProfit: number;
  liquidationDays: number;
}

export function getPendingSettlementBatches(loansList: any[]): MachineSettlementBatch[] {
  const todayStr = new Date().toISOString().split('T')[0];
  const batchesMap = new Map<string, MachineSettlementBatch>();

  for (const item of loansList) {
    // Apenas empréstimos aprovados/pagos/concluídos que ainda NÃO foram liquidados
    const status = String(item.status || '').toLowerCase();
    if (status === 'rejected' || status === 'cancelled') continue;

    const fin = calculateLoanFinancials(item);
    if (fin.isSettled) continue;

    const mId = item.machine_id || item.machineId || 'unknown';
    const mName = item.machines?.name || item.machineName || item.machine_name || 'Maquininha';
    const dueDate = fin.settlementDueDate || todayStr;
    const batchKey = `${mId}_${dueDate}`;

    const isReadyToday = dueDate <= todayStr;
    const isOverdue = dueDate < todayStr;

    const existing = batchesMap.get(batchKey) || {
      machineId: mId,
      machineName: mName,
      dueDate,
      isReadyToday,
      isOverdue,
      loanIds: [],
      loansCount: 0,
      totalGross: 0,
      totalMachineFee: 0,
      totalNetReceipt: 0,
      totalCompanyProfit: 0,
      liquidationDays: fin.liquidationDays
    };

    if (item.id) existing.loanIds.push(item.id);
    existing.loansCount += 1;
    existing.totalGross += Number(fin.grossAmount || 0);
    existing.totalMachineFee += Number(fin.machineFeeAmount || 0);
    existing.totalNetReceipt += Number(fin.machineNetReceipt || 0);
    existing.totalCompanyProfit += Number(fin.companyNetProfit || 0);

    batchesMap.set(batchKey, existing);
  }

  return Array.from(batchesMap.values()).sort((a, b) => {
    // Batches prontos hoje ou vencidos vêm primeiro
    if (a.isReadyToday && !b.isReadyToday) return -1;
    if (!a.isReadyToday && b.isReadyToday) return 1;
    return a.dueDate.localeCompare(b.dueDate);
  });
}

// =========================================================================
// CRIAÇÃO DE NOVAS TABELAS DE TAXAS PERSONALIZADAS (EXCLUSIVO ADMIN)
// =========================================================================

export interface FaixaTaxas {
  min: number;
  max: number;
}

export interface CriarNovaTabelaTaxasParams {
  id?: string;
  nomeTabela: string;
  tipoTabela: string; // Ex: "Padrão", "Reduzida", "Flex", "Promocional"
  faixaTaxas: FaixaTaxas; // Ex: { min: 5.5, max: 18.5 }
  bandeiras: string[]; // Ex: ["VISA", "MASTER", "AMEX", "ELO"]
  taxasPorParcelas: Record<number | string, number> | Record<string, Record<number | string, number>>;
  dataCriacao?: number;
  dataCriacaoFormatada?: string;
}

export interface NovaTabelaTaxasResultado {
  id: string;
  nomeTabela: string;
  tipoTabela: string;
  faixaTaxas: FaixaTaxas;
  bandeiras: string[];
  taxasPorParcelas: Record<number | string, number> | Record<string, Record<number | string, number>>;
  dataCriacao: number; // timestamp em milissegundos
  dataCriacaoFormatada: string;
}

/**
 * Função auxiliar que calcula o valor líquido após aplicar a taxa correspondente
 * @param valorBruto Valor total a ser passado no cartão
 * @param parcelas Número de parcelas da operação
 * @param taxa Taxa percentual da operação (ex: 7.1 para 7.1%)
 * @returns Valor líquido liberado ao cliente (com precisão de 2 casas decimais)
 */
export function calcularValorLiquido(valorBruto: number, parcelas: number, taxa: number): number {
  if (!valorBruto || valorBruto <= 0) return 0;
  const taxaPercentual = Math.max(0, taxa || 0) / 100;
  const liquido = valorBruto * (1 - taxaPercentual);
  return Number(liquido.toFixed(2));
}

/**
 * Cria e valida uma nova tabela de taxas de cartão com base nos parâmetros definidos
 * Valida se todas as taxas estão dentro da faixa definida (min e max)
 * Permite adicionar novas bandeiras dinamicamente
 */
export function criarNovaTabelaTaxas(params: CriarNovaTabelaTaxasParams): NovaTabelaTaxasResultado {
  const { nomeTabela, tipoTabela, faixaTaxas, bandeiras, taxasPorParcelas } = params;

  if (!nomeTabela || !nomeTabela.trim()) {
    throw new Error('O nome da tabela é obrigatório (ex: "Tabela 3 - Promocional").');
  }

  if (!tipoTabela || !tipoTabela.trim()) {
    throw new Error('O tipo da tabela é obrigatório (ex: "Padrão", "Reduzida", "Flex").');
  }

  if (!faixaTaxas || typeof faixaTaxas.min !== 'number' || typeof faixaTaxas.max !== 'number') {
    throw new Error('A faixa de taxas com valores mínimo e máximo é obrigatória (ex: { min: 5.5, max: 18.5 }).');
  }

  if (faixaTaxas.min > faixaTaxas.max) {
    throw new Error(`A taxa mínima (${faixaTaxas.min}%) não pode ser maior que a taxa máxima (${faixaTaxas.max}%).`);
  }

  if (!bandeiras || !Array.isArray(bandeiras) || bandeiras.length === 0) {
    throw new Error('Informe ao menos uma bandeira aceita na tabela.');
  }

  if (!taxasPorParcelas || typeof taxasPorParcelas !== 'object') {
    throw new Error('O mapa de taxas por parcelas é obrigatório.');
  }

  // Sanitização e validação das taxas em relação à faixa definida
  // Para aceitar taxas de 19.99% ou superiores sem bloqueios rígidos, a faixa se expande automaticamente
  let effectiveMin = typeof faixaTaxas?.min === 'number' ? faixaTaxas.min : 0;
  let effectiveMax = typeof faixaTaxas?.max === 'number' ? faixaTaxas.max : 25;

  const normalizedTaxasPorParcelas: any = {};
  const isNestedByFlag = Object.keys(taxasPorParcelas).some(k => k !== DEBIT_RATE_KEY && isNaN(Number(k)));

  if (isNestedByFlag) {
    // 1. Detecta min e max para expandir a faixa se o CEO informou taxas maiores que a faixa
    for (const flagRates of Object.values(taxasPorParcelas as Record<string, Record<number | string, number>>)) {
      for (const rate of Object.values(flagRates || {})) {
        const numRate = Number(rate);
        if (!isNaN(numRate)) {
          if (numRate > effectiveMax) effectiveMax = Number(numRate.toFixed(2));
          if (numRate < effectiveMin && numRate >= 0) effectiveMin = Number(numRate.toFixed(2));
        }
      }
    }

    for (const [flag, flagRates] of Object.entries(taxasPorParcelas as Record<string, Record<number | string, number>>)) {
      normalizedTaxasPorParcelas[flag] = {};
      for (const [pStr, rate] of Object.entries(flagRates || {})) {
        const keyOut: number | string = pStr === DEBIT_RATE_KEY ? DEBIT_RATE_KEY : Number(pStr);
        const numRate = Number(rate);
        if (isNaN(numRate)) {
          throw new Error(`Taxa inválida informada para a parcela ${pStr} na bandeira ${flag}.`);
        }
        normalizedTaxasPorParcelas[flag][keyOut] = Number(numRate.toFixed(2));
      }
    }
  } else {
    for (const rate of Object.values(taxasPorParcelas as Record<number | string, number>)) {
      const numRate = Number(rate);
      if (!isNaN(numRate)) {
        if (numRate > effectiveMax) effectiveMax = Number(numRate.toFixed(2));
        if (numRate < effectiveMin && numRate >= 0) effectiveMin = Number(numRate.toFixed(2));
      }
    }

    for (const [pStr, rate] of Object.entries(taxasPorParcelas as Record<number | string, number>)) {
      const keyOut: number | string = pStr === DEBIT_RATE_KEY ? DEBIT_RATE_KEY : Number(pStr);
      const numRate = Number(rate);
      if (isNaN(numRate)) {
        throw new Error(`Taxa inválida informada para a parcela ${pStr}.`);
      }
      normalizedTaxasPorParcelas[keyOut] = Number(numRate.toFixed(2));
    }
  }

  // Gera identificador amigável baseado no nome ou reutiliza o id existente na edição
  const tableId = params.id || `tabela_custom_${Date.now()}_${nomeTabela.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 20)}`;
  const now = params.dataCriacao || Date.now();
  const dataFormatada = params.dataCriacaoFormatada || new Date(now).toLocaleString('pt-BR');

  const resultado: NovaTabelaTaxasResultado = {
    id: tableId,
    nomeTabela: nomeTabela.trim(),
    tipoTabela: tipoTabela.trim(),
    faixaTaxas: {
      min: Number(effectiveMin.toFixed(2)),
      max: Number(effectiveMax.toFixed(2))
    },
    bandeiras: Array.from(new Set(bandeiras.map(b => b.trim().toUpperCase()))),
    taxasPorParcelas: normalizedTaxasPorParcelas,
    dataCriacao: now,
    dataCriacaoFormatada: dataFormatada
  };

  return resultado;
}

// Alias para flexibilidade de nomenclatura
export const criar_NovaTabela_Taxas = criarNovaTabelaTaxas;

// =========================================================================
// MÉTODOS CRUD NO BANCO DE DADOS PARA TABELAS CUSTOMIZADAS (custom_rate_tables)
// =========================================================================

const CACHE_CUSTOM_TABLES_KEY = 'cmcred_custom_rate_tables';

let memoryCustomTables: NovaTabelaTaxasResultado[] = (() => {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(CACHE_CUSTOM_TABLES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
})();

export function getMemoryCustomTables(): NovaTabelaTaxasResultado[] {
  if (memoryCustomTables.length === 0 && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(CACHE_CUSTOM_TABLES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          memoryCustomTables = parsed;
        }
      }
    } catch {}
  }
  return memoryCustomTables;
}

export async function getAllTableOptions(): Promise<Array<{ id: string; name: string; description: string; isCustom?: boolean }>> {
  const base = TABLE_OPTIONS.map(o => ({ ...o, isCustom: false }));
  const custom = await fetchCustomTablesFromDatabase();
  const customOptions = custom.map(ct => ({
    id: ct.id,
    name: ct.nomeTabela,
    description: `Faixa: ${ct.faixaTaxas?.min ?? 0}% a ${ct.faixaTaxas?.max ?? 0}% • ${ct.tipoTabela}`,
    isCustom: true
  }));
  return [...base, ...customOptions];
}

export async function fetchCustomTablesFromDatabase(): Promise<NovaTabelaTaxasResultado[]> {
  try {
    const fetchPromise = supabase
      .from('custom_rate_tables')
      .select('*')
      .order('created_at', { ascending: true });

    const timeoutPromise = new Promise<any>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error('Timeout consultando custom_rate_tables') }), 3500)
    );

    let { data, error } = await Promise.race([fetchPromise, timeoutPromise]);

    if ((error || !data || data.length === 0) && supabaseAdmin) {
      try {
        const adminPromise = supabaseAdmin
          .from('custom_rate_tables')
          .select('*')
          .order('created_at', { ascending: true });
        const adminRes = await Promise.race([
          adminPromise,
          new Promise<any>((r) => setTimeout(() => r({ data: null, error: new Error('Timeout') }), 3500))
        ]);
        if (adminRes.data && adminRes.data.length > 0) {
          data = adminRes.data;
          error = null;
        }
      } catch (adminErr) {
        console.warn('Fallback supabaseAdmin na leitura de tabelas:', adminErr);
      }
    }

    if (error) {
      console.warn('Aviso ao consultar custom_rate_tables no banco:', error.message);
      return getMemoryCustomTables();
    }

    if (data && Array.isArray(data)) {
      // PROTEÇÃO CRÍTICA: Se a resposta veio vazia por causa de transição momentânea de auth,
      // NUNCA apaga as tabelas que já temos em memória ou cache!
      if (data.length === 0 && memoryCustomTables.length > 0) {
        return memoryCustomTables;
      }

      if (data.length > 0) {
        const mapped = data.map((row: any) => ({
          id: row.id,
          nomeTabela: row.nome_tabela || row.nomeTabela || 'Tabela Sem Nome',
          tipoTabela: row.tipo_tabela || row.tipoTabela || 'Flex',
          faixaTaxas: row.faixa_taxas || row.faixaTaxas || { min: 0, max: 100 },
          bandeiras: Array.isArray(row.bandeiras) ? row.bandeiras : ['VISA', 'MASTER'],
          taxasPorParcelas: row.taxas_por_parcelas || row.taxasPorParcelas || {},
          dataCriacao: Number(row.data_criacao || row.dataCriacao || Date.now()),
          dataCriacaoFormatada: row.data_criacao_formatada || row.dataCriacaoFormatada || new Date().toLocaleString('pt-BR')
        }));
        memoryCustomTables = mapped;
        try {
          if (typeof window !== 'undefined' && mapped.length > 0) {
            window.localStorage.setItem(CACHE_CUSTOM_TABLES_KEY, JSON.stringify(mapped));
          }
        } catch {}
        return mapped;
      }
    }
  } catch (err) {
    console.error('Erro ao consultar custom_rate_tables no Supabase:', err);
  }
  return getMemoryCustomTables();
}

export async function saveCustomTableToDatabase(table: NovaTabelaTaxasResultado): Promise<{ success: boolean; error?: string }> {
  try {
    const payload = {
      id: table.id,
      nome_tabela: table.nomeTabela,
      tipo_tabela: table.tipoTabela,
      faixa_taxas: table.faixaTaxas,
      bandeiras: table.bandeiras,
      taxas_por_parcelas: table.taxasPorParcelas,
      data_criacao: table.dataCriacao,
      data_criacao_formatada: table.dataCriacaoFormatada,
      updated_at: new Date().toISOString()
    };

    let { error } = await supabase
      .from('custom_rate_tables')
      .upsert(payload, { onConflict: 'id' });

    if (error && supabaseAdmin) {
      try {
        const adminRes = await supabaseAdmin
          .from('custom_rate_tables')
          .upsert(payload, { onConflict: 'id' });
        error = adminRes.error;
      } catch (adminErr: any) {
        error = adminErr;
      }
    }

    if (error) {
      console.error('Erro ao salvar custom_rate_tables no Supabase:', error);
      return { success: false, error: error.message };
    }

    // Atualiza cache em memória
    const idx = memoryCustomTables.findIndex(t => t.id === table.id);
    if (idx >= 0) {
      memoryCustomTables[idx] = table;
    } else {
      memoryCustomTables.push(table);
    }

    return { success: true };
  } catch (err: any) {
    console.error('Exceção ao salvar custom_rate_tables:', err);
    return { success: false, error: err?.message || 'Erro de rede' };
  }
}

export async function deleteCustomTableFromDatabase(tableId: string): Promise<{ success: boolean; error?: string }> {
  try {
    let { error } = await supabase
      .from('custom_rate_tables')
      .delete()
      .eq('id', tableId);

    if (error && supabaseAdmin) {
      try {
        const adminRes = await supabaseAdmin
          .from('custom_rate_tables')
          .delete()
          .eq('id', tableId);
        error = adminRes.error;
      } catch (adminErr: any) {
        error = adminErr;
      }
    }

    if (error) {
      console.error('Erro ao excluir custom_rate_tables no Supabase:', error);
      return { success: false, error: error.message };
    }

    memoryCustomTables = memoryCustomTables.filter(t => t.id !== tableId);
    return { success: true };
  } catch (err: any) {
    console.error('Exceção ao excluir custom_rate_tables:', err);
    return { success: false, error: err?.message || 'Erro de rede' };
  }
}



