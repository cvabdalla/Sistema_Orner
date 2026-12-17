import { dataService } from '../../../../services/dataService';
import { SolarBrand } from '../types/solar';

export type AccountRole = 'geradora' | 'beneficiaria';

export interface EconomyMonthEntry {
  monthKey: string; // YYYY-MM
  generationKwh: number;
  estimatedKwh: number;
  tariff: number;
  economyOverride?: number | null;
  included?: boolean;
  sourceFileName?: string;
}

export interface ClientUtilityAccount {
  id: string;
  name: string;
  ucNumber: string;
  role: AccountRole;
  sharePct: number;
  tariff: number;
  consumedKwh: number;
  compensatedKwh: number;
  billPaidBrl: number;
  creditBalanceKwh: number;
  sourceFileName?: string;
}

export interface EconomyReportProfile {
  id: string;
  clientName: string;
  linkedClientId?: string;
  linkedPlantId?: string;
  linkedBrand?: SolarBrand;
  installedKwp: number;
  defaultTariff: number;
  referenceMonth: string; // YYYY-MM
  showAccountsBreakdownInPdf: boolean;
  showEnvironmentalImpact: boolean;
  notes?: string;
  months: EconomyMonthEntry[];
  accounts: ClientUtilityAccount[];
  accountsByMonth?: Record<string, ClientUtilityAccount[]>;
  updatedAt: string;
}

export interface ExtractedEconomyBill {
  fileName: string;
  utilityName: string;
  clientName: string;
  consumerUnit: string;
  referenceMonth: string | null; // YYYY-MM
  accountRole: AccountRole;
  injectedKwh: number;
  consumedKwh: number;
  compensatedKwh: number;
  creditBalanceKwh: number;
  billPaidBrl: number;
  effectiveTariffBrlPerKwh: number;
  sharePct: number;
  summary: string;
}

export interface ComputedMonthRow {
  monthKey: string;
  labelShort: string; // e.g. "08/2025"
  monthShortName: string; // e.g. "ago"
  generationKwh: number;
  estimatedKwh: number;
  tariff: number;
  performancePct: number;
  economyBrl: number;
}

export interface ComputedReportMetrics {
  referenceMonthLabel: string; // e.g. "Agosto 2025"
  referenceYear: number;
  referenceMonthNum: number;
  includedMonthsCount: number;
  currentMonth: ComputedMonthRow;
  yearlyBars: Array<{
    monthNum: number;
    label: string; // jan..dez
    generationKwh: number;
    estimatedKwh: number;
    hasData: boolean;
  }>;
  yearTotalEconomyBrl: number;
  yearTotalGenerationMwh: number;
  yearTotalGenerationKwh: number;
  historyRows: ComputedMonthRow[];
  historyTotalGenerationKwh: number;
  historyAveragePerformancePct: number;
  historyTotalEconomyBrl: number;
  environmental: {
    treesPlanted: number;
    co2TonsAvoided: number;
    carKmEquivalent: number;
  };
  accountsSummary: {
    count: number;
    totalConsumedKwh: number;
    totalCompensatedKwh: number;
    totalBillPaidBrl: number;
    totalCreditBalanceKwh: number;
    totalEconomyBrl: number;
  };
}

export const ECONOMY_REPORTS_STORAGE_KEY = 'orner_economy_reports_v1';
export const ECONOMY_REPORTS_CLOUD_CONFIG_ID = 'monitoramento_economy_reports_v1';

export const MONTH_NAMES_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const MONTH_NAMES_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

// Realistic seasonal irradiation curve for Brazil (average ~125 kWh/kWp/month)
const BRAZIL_SEASONAL_KWH_PER_KWP = [
  142, // Jan
  134, // Fev
  132, // Mar
  120, // Abr
  110, // Mai
  102, // Jun
  108, // Jul
  122, // Ago
  128, // Set
  136, // Out
  140, // Nov
  145, // Dez
];

export function isMonthIncluded(entry: EconomyMonthEntry): boolean {
  if (typeof entry.included === 'boolean') return entry.included;
  return (Number(entry.generationKwh) || 0) > 0;
}

export function estimateMonthlyKwhForKwp(
  installedKwp: number,
  monthNum1To12: number,
): number {
  const safeKwp = Math.max(0, Number(installedKwp) || 0);
  const idx = Math.max(0, Math.min(11, monthNum1To12 - 1));
  return Number((safeKwp * BRAZIL_SEASONAL_KWH_PER_KWP[idx]).toFixed(1));
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = parseInt(yStr, 10) || new Date().getFullYear();
  const m = (parseInt(mStr, 10) || 1) - 1;
  const d = new Date(y, m + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthKeyFull(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = Math.max(0, Math.min(11, (parseInt(mStr, 10) || 1) - 1));
  return `${MONTH_NAMES_FULL[mIdx]} ${yStr}`;
}

export function formatMonthKeyNumeric(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  return `${mStr}/${yStr}`;
}

export function getAccountsForMonth(
  profile: EconomyReportProfile,
  monthKey?: string,
): ClientUtilityAccount[] {
  const targetKey = monthKey || profile.referenceMonth;
  if (
    profile.accountsByMonth &&
    Array.isArray(profile.accountsByMonth[targetKey])
  ) {
    return profile.accountsByMonth[targetKey];
  }
  return Array.isArray(profile.accounts) ? profile.accounts : [];
}

export function setAccountsForMonth(
  profile: EconomyReportProfile,
  nextAccounts: ClientUtilityAccount[],
  monthKey?: string,
): EconomyReportProfile {
  const targetKey = monthKey || profile.referenceMonth;
  const isCurrentRef = targetKey === profile.referenceMonth;
  return {
    ...profile,
    accounts: isCurrentRef ? nextAccounts : profile.accounts,
    accountsByMonth: {
      ...(profile.accountsByMonth ?? {}),
      [targetKey]: nextAccounts,
    },
  };
}

/**
 * Advances a saved client report to the next month while keeping all previous months
 * and snapshotting the previous month's UCs so past reports remain intact.
 */
export function advanceProfileToNextMonth(
  profile: EconomyReportProfile,
): EconomyReportProfile {
  const currentRef = profile.referenceMonth || getCurrentMonthKey();
  const nextRef = shiftMonthKey(currentRef, 1);
  const nextMonthNum = parseInt(nextRef.split('-')[1], 10) || 1;

  const hasNextMonth = profile.months.some((m) => m.monthKey === nextRef);
  const updatedMonths = hasNextMonth
    ? profile.months
    : [
        ...profile.months,
        {
          monthKey: nextRef,
          generationKwh: 0,
          estimatedKwh: estimateMonthlyKwhForKwp(
            profile.installedKwp,
            nextMonthNum,
          ),
          tariff: profile.defaultTariff,
          economyOverride: null,
          included: false,
        },
      ].sort((a, b) => a.monthKey.localeCompare(b.monthKey));

  const currentAccounts = getAccountsForMonth(profile, currentRef);
  const existingNextAccounts = profile.accountsByMonth?.[nextRef];
  const carriedAccounts: ClientUtilityAccount[] =
    existingNextAccounts ??
    currentAccounts.map((acc) => ({
      ...acc,
      consumedKwh: 0,
      compensatedKwh: 0,
      billPaidBrl: 0,
      sourceFileName: undefined,
    }));

  return {
    ...profile,
    referenceMonth: nextRef,
    months: updatedMonths,
    accounts: carriedAccounts,
    accountsByMonth: {
      ...(profile.accountsByMonth ?? {}),
      [currentRef]: currentAccounts,
      [nextRef]: carriedAccounts,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function buildRolling12Months(
  referenceMonth: string,
  installedKwp: number,
  defaultTariff: number,
  existingMonths: EconomyMonthEntry[] = [],
): EconomyMonthEntry[] {
  const existingMap = new Map(existingMonths.map((m) => [m.monthKey, m]));
  const result: EconomyMonthEntry[] = [];
  for (let offset = -11; offset <= 0; offset += 1) {
    const key = shiftMonthKey(referenceMonth, offset);
    const prev = existingMap.get(key);
    const monthNum = parseInt(key.split('-')[1], 10) || 1;
    if (prev) {
      result.push(prev);
    } else {
      result.push({
        monthKey: key,
        generationKwh: 0,
        estimatedKwh: estimateMonthlyKwhForKwp(installedKwp, monthNum),
        tariff: defaultTariff,
        economyOverride: null,
        included: false,
      });
    }
  }
  return result;
}

export function createNewProfile(
  overrides: Partial<EconomyReportProfile> = {},
): EconomyReportProfile {
  const referenceMonth = overrides.referenceMonth || getCurrentMonthKey();
  const installedKwp = overrides.installedKwp ?? 10;
  const defaultTariff = overrides.defaultTariff ?? 0.86;
  const id =
    overrides.id ||
    `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const accounts = overrides.accounts ?? [];

  return {
    id,
    clientName: overrides.clientName ?? '',
    linkedClientId: overrides.linkedClientId,
    linkedPlantId: overrides.linkedPlantId,
    linkedBrand: overrides.linkedBrand,
    installedKwp,
    defaultTariff,
    referenceMonth,
    showAccountsBreakdownInPdf: overrides.showAccountsBreakdownInPdf ?? true,
    showEnvironmentalImpact: overrides.showEnvironmentalImpact ?? true,
    notes: overrides.notes ?? '',
    months:
      overrides.months && overrides.months.length > 0
        ? overrides.months
        : buildRolling12Months(referenceMonth, installedKwp, defaultTariff),
    accounts,
    accountsByMonth:
      overrides.accountsByMonth ??
      (accounts.length > 0 ? { [referenceMonth]: accounts } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res);
    };
    reader.onerror = () =>
      reject(new Error(`Falha ao ler o arquivo "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export async function extractEconomyBillFromPdf(
  file: File,
): Promise<ExtractedEconomyBill> {
  const base64Data = await fileToBase64(file);
  const mimeType =
    file.type ||
    (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

  const response = await fetch('/api/monitoramento/extract-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType,
      base64Data,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    bill?: ExtractedEconomyBill;
    error?: string;
  };

  if (!response.ok || !data.ok || !data.bill) {
    throw new Error(
      data.error ||
        `Não foi possível ler os dados do arquivo "${file.name}".`,
    );
  }

  return data.bill;
}

function normalizeUcKey(uc: string): string {
  return uc.replace(/[^a-zA-Z0-9]/g, '').replace(/^0+/, '').toLowerCase();
}

/**
 * Merges a parsed utility bill PDF into the client's report profile:
 * - Upserts the month entry and marks it `included: true`
 * - Upserts the UC in `accountsByMonth[monthKey]`
 * - Auto-fills client name and tariff when appropriate
 */
export function applyExtractedBillToProfile(
  profile: EconomyReportProfile,
  bill: ExtractedEconomyBill,
  forcedMonthKey?: string,
): { profile: EconomyReportProfile; appliedMonthKey: string } {
  const targetMonthKey =
    forcedMonthKey || bill.referenceMonth || profile.referenceMonth || getCurrentMonthKey();
  const targetMonthNum = parseInt(targetMonthKey.split('-')[1], 10) || 1;
  const resolvedTariff =
    bill.effectiveTariffBrlPerKwh > 0
      ? bill.effectiveTariffBrlPerKwh
      : profile.defaultTariff;

  // 1. Update or insert UC inside targetMonthKey
  const existingMonthAccounts = getAccountsForMonth(profile, targetMonthKey);
  const targetUcNorm = normalizeUcKey(bill.consumerUnit);

  let matchedIndex = -1;
  if (targetUcNorm) {
    matchedIndex = existingMonthAccounts.findIndex(
      (a) => normalizeUcKey(a.ucNumber) === targetUcNorm,
    );
  }
  if (
    matchedIndex === -1 &&
    existingMonthAccounts.length === 1 &&
    !existingMonthAccounts[0].ucNumber.trim() &&
    existingMonthAccounts[0].consumedKwh === 0 &&
    existingMonthAccounts[0].compensatedKwh === 0
  ) {
    matchedIndex = 0;
  }

  const defaultUcName =
    bill.accountRole === 'geradora'
      ? bill.utilityName
        ? `Geradora (${bill.utilityName})`
        : 'Unidade Geradora (Matriz)'
      : bill.consumerUnit
      ? `UC ${bill.consumerUnit}`
      : `Beneficiária ${existingMonthAccounts.length + 1}`;

  let nextMonthAccounts: ClientUtilityAccount[];
  if (matchedIndex >= 0) {
    const prevUc = existingMonthAccounts[matchedIndex];
    nextMonthAccounts = existingMonthAccounts.map((acc, i) =>
      i === matchedIndex
        ? {
            ...prevUc,
            name: prevUc.name.trim() ? prevUc.name : defaultUcName,
            ucNumber: bill.consumerUnit || prevUc.ucNumber,
            role: bill.accountRole,
            sharePct: bill.sharePct > 0 ? bill.sharePct : prevUc.sharePct,
            tariff: resolvedTariff,
            consumedKwh:
              bill.consumedKwh > 0 ? bill.consumedKwh : prevUc.consumedKwh,
            compensatedKwh:
              bill.compensatedKwh > 0
                ? bill.compensatedKwh
                : prevUc.compensatedKwh,
            billPaidBrl:
              bill.billPaidBrl > 0 ? bill.billPaidBrl : prevUc.billPaidBrl,
            creditBalanceKwh:
              bill.creditBalanceKwh > 0
                ? bill.creditBalanceKwh
                : prevUc.creditBalanceKwh,
            sourceFileName: bill.fileName,
          }
        : acc,
    );
  } else {
    const newUc: ClientUtilityAccount = {
      id: `uc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: defaultUcName,
      ucNumber: bill.consumerUnit,
      role: bill.accountRole,
      sharePct:
        bill.sharePct > 0
          ? bill.sharePct
          : bill.accountRole === 'geradora' && existingMonthAccounts.length === 0
          ? 100
          : 0,
      tariff: resolvedTariff,
      consumedKwh: bill.consumedKwh,
      compensatedKwh: bill.compensatedKwh,
      billPaidBrl: bill.billPaidBrl,
      creditBalanceKwh: bill.creditBalanceKwh,
      sourceFileName: bill.fileName,
    };
    nextMonthAccounts = [...existingMonthAccounts, newUc];
  }

  // 2. Upsert month row and mark included: true
  const totalCompensatedInMonth = nextMonthAccounts.reduce(
    (sum, u) => sum + (Number(u.compensatedKwh) || 0),
    0,
  );
  const existingMonthIdx = profile.months.findIndex(
    (m) => m.monthKey === targetMonthKey,
  );

  const computeNextGeneration = (prevGen: number): number => {
    if (bill.accountRole === 'geradora' && bill.injectedKwh > 0) {
      return bill.injectedKwh;
    }
    if (prevGen > 0 && bill.injectedKwh === 0) {
      // Keep existing geradora/inverter generation if this PDF is only a beneficiary bill
      return prevGen;
    }
    if (bill.injectedKwh > 0) return bill.injectedKwh;
    if (totalCompensatedInMonth > 0) return Number(totalCompensatedInMonth.toFixed(2));
    return prevGen;
  };

  let nextMonths: EconomyMonthEntry[];
  if (existingMonthIdx >= 0) {
    nextMonths = profile.months.map((m, idx) =>
      idx === existingMonthIdx
        ? {
            ...m,
            generationKwh: computeNextGeneration(m.generationKwh),
            tariff:
              bill.effectiveTariffBrlPerKwh > 0
                ? bill.effectiveTariffBrlPerKwh
                : m.tariff,
            economyOverride: null,
            included: true,
            sourceFileName: bill.fileName,
          }
        : m,
    );
  } else {
    const entry: EconomyMonthEntry = {
      monthKey: targetMonthKey,
      generationKwh: computeNextGeneration(0),
      estimatedKwh: estimateMonthlyKwhForKwp(
        profile.installedKwp,
        targetMonthNum,
      ),
      tariff: resolvedTariff,
      economyOverride: null,
      included: true,
      sourceFileName: bill.fileName,
    };
    nextMonths = [...profile.months, entry].sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey),
    );
  }

  // Decide whether to switch referenceMonth to the uploaded bill's month
  const currentRefEntry = profile.months.find(
    (m) => m.monthKey === profile.referenceMonth,
  );
  const shouldUpdateRef =
    !forcedMonthKey &&
    (targetMonthKey >= profile.referenceMonth ||
      !currentRefEntry ||
      currentRefEntry.generationKwh === 0);

  const nextReferenceMonth = shouldUpdateRef
    ? targetMonthKey
    : profile.referenceMonth;

  const updatedAccountsByMonth = {
    ...(profile.accountsByMonth ?? {}),
    [targetMonthKey]: nextMonthAccounts,
  };

  const nextProfile: EconomyReportProfile = {
    ...profile,
    clientName: profile.clientName.trim()
      ? profile.clientName
      : bill.clientName || profile.clientName,
    defaultTariff:
      bill.effectiveTariffBrlPerKwh > 0 && profile.defaultTariff === 0.86
        ? bill.effectiveTariffBrlPerKwh
        : profile.defaultTariff,
    referenceMonth: nextReferenceMonth,
    showAccountsBreakdownInPdf: true,
    months: nextMonths,
    accounts: updatedAccountsByMonth[nextReferenceMonth] ?? nextMonthAccounts,
    accountsByMonth: updatedAccountsByMonth,
    updatedAt: new Date().toISOString(),
  };

  return { profile: nextProfile, appliedMonthKey: targetMonthKey };
}

export function loadEconomyProfiles(): EconomyReportProfile[] {
  try {
    const raw = window.localStorage.getItem(ECONOMY_REPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as EconomyReportProfile[];
  } catch {
    return [];
  }
}

export function saveEconomyProfiles(profiles: EconomyReportProfile[]): void {
  try {
    window.localStorage.setItem(
      ECONOMY_REPORTS_STORAGE_KEY,
      JSON.stringify(profiles),
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Loads saved economy report profiles from Supabase (`system_configs`) and merges
 * with any newer local profiles so records stay synced across devices.
 */
export async function loadEconomyProfilesFromCloud(): Promise<EconomyReportProfile[]> {
  const localProfiles = loadEconomyProfiles();
  try {
    const configs = await dataService.getAll<{ id: string; value?: string }>(
      'system_configs',
      undefined,
      true,
    );
    const entry = configs.find((c) => c.id === ECONOMY_REPORTS_CLOUD_CONFIG_ID);
    if (!entry || !entry.value) {
      return localProfiles;
    }
    const remoteParsed = JSON.parse(entry.value);
    if (!Array.isArray(remoteParsed)) {
      return localProfiles;
    }
    const remoteProfiles = remoteParsed as EconomyReportProfile[];
    const mergedMap = new Map<string, EconomyReportProfile>();
    for (const rp of remoteProfiles) {
      if (rp && rp.id) mergedMap.set(rp.id, rp);
    }
    for (const lp of localProfiles) {
      if (!lp || !lp.id) continue;
      const existing = mergedMap.get(lp.id);
      if (!existing || (lp.updatedAt || '') > (existing.updatedAt || '')) {
        mergedMap.set(lp.id, lp);
      }
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || ''),
    );
    saveEconomyProfiles(merged);
    return merged;
  } catch (err) {
    console.warn('Falha ao carregar relatórios de economia da nuvem:', err);
    return localProfiles;
  }
}

export async function saveEconomyProfilesToCloud(
  profiles: EconomyReportProfile[],
): Promise<boolean> {
  saveEconomyProfiles(profiles);
  try {
    await dataService.save('system_configs', {
      id: ECONOMY_REPORTS_CLOUD_CONFIG_ID,
      value: JSON.stringify(profiles),
    });
    return true;
  } catch (err) {
    console.warn('Falha ao sincronizar relatórios de economia na nuvem:', err);
    return false;
  }
}

export function computeReportMetrics(
  profile: EconomyReportProfile,
): ComputedReportMetrics {
  const refKey = profile.referenceMonth || getCurrentMonthKey();
  const [refYearStr, refMonthStr] = refKey.split('-');
  const referenceYear = parseInt(refYearStr, 10) || new Date().getFullYear();
  const referenceMonthNum = parseInt(refMonthStr, 10) || 1;

  const sortedAllMonths = [...profile.months].sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey),
  );
  // Only user-checked months participate in charts, totals, and "Meses anteriores"
  const includedMonths = sortedAllMonths.filter(isMonthIncluded);

  const toComputedRow = (entry: EconomyMonthEntry): ComputedMonthRow => {
    const mNum = parseInt(entry.monthKey.split('-')[1], 10) || 1;
    const gen = Math.max(0, Number(entry.generationKwh) || 0);
    const est = Math.max(0, Number(entry.estimatedKwh) || 0);
    const tariff = Math.max(0, Number(entry.tariff) || profile.defaultTariff || 0);
    const performancePct = est > 0 ? (gen / est) * 100 : 0;
    const economyBrl =
      typeof entry.economyOverride === 'number' && !Number.isNaN(entry.economyOverride)
        ? entry.economyOverride
        : gen * tariff;

    return {
      monthKey: entry.monthKey,
      labelShort: formatMonthKeyNumeric(entry.monthKey),
      monthShortName: MONTH_NAMES_SHORT[Math.max(0, Math.min(11, mNum - 1))],
      generationKwh: gen,
      estimatedKwh: est,
      tariff,
      performancePct,
      economyBrl,
    };
  };

  const includedMap = new Map<string, ComputedMonthRow>();
  for (const entry of includedMonths) {
    includedMap.set(entry.monthKey, toComputedRow(entry));
  }

  const allMap = new Map<string, ComputedMonthRow>();
  for (const entry of sortedAllMonths) {
    allMap.set(entry.monthKey, toComputedRow(entry));
  }

  const currentMonth: ComputedMonthRow =
    includedMap.get(refKey) ??
    allMap.get(refKey) ?? {
      monthKey: refKey,
      labelShort: formatMonthKeyNumeric(refKey),
      monthShortName:
        MONTH_NAMES_SHORT[Math.max(0, Math.min(11, referenceMonthNum - 1))],
      generationKwh: 0,
      estimatedKwh: estimateMonthlyKwhForKwp(
        profile.installedKwp,
        referenceMonthNum,
      ),
      tariff: profile.defaultTariff,
      performancePct: 0,
      economyBrl: 0,
    };

  // Yearly Jan..Dez bars: show generation ONLY for checked/included months
  const yearlyBars = MONTH_NAMES_SHORT.map((label, idx) => {
    const monthNum = idx + 1;
    const key = `${referenceYear}-${String(monthNum).padStart(2, '0')}`;
    const foundIncluded = includedMap.get(key);
    const foundAny = allMap.get(key);
    const estFallback = estimateMonthlyKwhForKwp(profile.installedKwp, monthNum);
    return {
      monthNum,
      label,
      generationKwh: foundIncluded ? foundIncluded.generationKwh : 0,
      estimatedKwh:
        foundIncluded && foundIncluded.estimatedKwh > 0
          ? foundIncluded.estimatedKwh
          : foundAny && foundAny.estimatedKwh > 0
          ? foundAny.estimatedKwh
          : estFallback,
      hasData: Boolean(foundIncluded && foundIncluded.generationKwh > 0),
    };
  });

  // Year-to-date accumulated up to referenceMonth (ONLY checked months)
  const yearEntries = includedMonths
    .filter((m) => m.monthKey.startsWith(`${referenceYear}-`) && m.monthKey <= refKey)
    .map(toComputedRow);

  const yearTotalGenerationKwh = yearEntries.reduce(
    (sum, r) => sum + r.generationKwh,
    0,
  );
  const yearTotalEconomyBrl = yearEntries.reduce(
    (sum, r) => sum + r.economyBrl,
    0,
  );
  const yearTotalGenerationMwh = yearTotalGenerationKwh / 1000;

  // Previous months table: up to 12 most recent CHECKED months <= referenceMonth
  const eligibleHistory = includedMonths
    .filter((m) => m.monthKey <= refKey)
    .map(toComputedRow);
  const historyRows = eligibleHistory.slice(-12);

  const historyTotalGenerationKwh = historyRows.reduce(
    (sum, r) => sum + r.generationKwh,
    0,
  );
  const historyTotalEconomyBrl = historyRows.reduce(
    (sum, r) => sum + r.economyBrl,
    0,
  );
  const rowsWithEstimate = historyRows.filter(
    (r) => r.estimatedKwh > 0 && r.generationKwh > 0,
  );
  const historyAveragePerformancePct =
    rowsWithEstimate.length > 0
      ? rowsWithEstimate.reduce((sum, r) => sum + r.performancePct, 0) /
        rowsWithEstimate.length
      : 0;

  // Environmental impact calibrated to MCTI Brazil grid emission factor & GDash ratios
  const impactMwh =
    yearTotalGenerationMwh > 0
      ? yearTotalGenerationMwh
      : historyTotalGenerationKwh / 1000;

  const environmental = {
    treesPlanted: impactMwh * 1.3025,
    co2TonsAvoided: impactMwh * 0.0787,
    carKmEquivalent: impactMwh * 318.73,
  };

  // Multi-UC shared accounts summary for active referenceMonth
  const accounts = getAccountsForMonth(profile, refKey);
  const accountsSummary = accounts.reduce(
    (acc, item) => {
      const consumed = Math.max(0, Number(item.consumedKwh) || 0);
      const compensated = Math.max(0, Number(item.compensatedKwh) || 0);
      const paid = Math.max(0, Number(item.billPaidBrl) || 0);
      const credits = Math.max(0, Number(item.creditBalanceKwh) || 0);
      const tariff = Math.max(0, Number(item.tariff) || profile.defaultTariff || 0);
      acc.count += 1;
      acc.totalConsumedKwh += consumed;
      acc.totalCompensatedKwh += compensated;
      acc.totalBillPaidBrl += paid;
      acc.totalCreditBalanceKwh += credits;
      acc.totalEconomyBrl += compensated * tariff;
      return acc;
    },
    {
      count: 0,
      totalConsumedKwh: 0,
      totalCompensatedKwh: 0,
      totalBillPaidBrl: 0,
      totalCreditBalanceKwh: 0,
      totalEconomyBrl: 0,
    },
  );

  return {
    referenceMonthLabel: formatMonthKeyFull(refKey),
    referenceYear,
    referenceMonthNum,
    includedMonthsCount: includedMonths.length,
    currentMonth,
    yearlyBars,
    yearTotalEconomyBrl,
    yearTotalGenerationMwh,
    yearTotalGenerationKwh,
    historyRows,
    historyTotalGenerationKwh,
    historyAveragePerformancePct,
    historyTotalEconomyBrl,
    environmental,
    accountsSummary,
  };
}
