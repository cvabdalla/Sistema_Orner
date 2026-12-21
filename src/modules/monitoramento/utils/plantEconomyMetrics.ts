import { SolarPlant } from '../types/solar';
import {
  EconomyReportProfile,
  isMonthIncluded,
} from '../services/economyReportService';
import {
  BRAZIL_SEASONAL_KWH_PER_KWP,
  getBrazilSolarDayFraction,
  getExpectedTodaySoFarKwh,
  resolveTodayReferenceDate,
} from './solarPerformance';
import { BRAZIL_CITIES, DAYS_IN_MONTH } from '../../novo-orcamento/data/solarReference';
import type { CitySolarData } from '../../novo-orcamento/types';

export type PlantOperationalCategory =
  | 'normal'
  | 'offline'
  | 'alarm'
  | 'no_comm';

export interface PlantEconomyComputedSummary {
  category: PlantOperationalCategory;
  statusLabel: string;
  statusDurationLabel: string | null;
  delta1dPct: number | null;
  delta30dPct: number | null;
  delta12mPct: number | null;
  prMonthlyPct: number | null;
  prAnnualPct: number | null;
  powerPct: number;
  tariffBrl: number;
  economyTodayBrl: number;
  economyMonthBrl: number;
  economyTotalBrl: number;
  yearGenerationMwh: number | null;
  co2TonsAvoided: number;
  treesEquivalent: number;
  hasSavedReport: boolean;
  matchedLocationLabel: string | null;
  regionalHspAnnual: number | null;
}

const BRAZIL_STATE_NAME_TO_UF: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

const VALID_UFS = new Set(Object.values(BRAZIL_STATE_NAME_TO_UF));

function stripDiacritics(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function phoneticCityKey(raw: string): string {
  return stripDiacritics(raw)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bth/g, 't')
    .replace(/th/g, 't')
    .replace(/ph/g, 'f')
    .replace(/y/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBrazilStateUf(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '—') return '';
  const upper = trimmed.toUpperCase();
  if (VALID_UFS.has(upper)) return upper;
  const cleaned = stripDiacritics(trimmed).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (BRAZIL_STATE_NAME_TO_UF[cleaned]) {
    return BRAZIL_STATE_NAME_TO_UF[cleaned];
  }
  return upper;
}

export function formatPlantLocation(city?: string, state?: string): string {
  const matched = resolveCitySolarReference(city, state);
  const cleanCity = matched?.city || (city && city !== '—' ? city.trim() : '');
  const cleanUf = normalizeBrazilStateUf(state) || matched?.state || '';
  return [cleanCity, cleanUf].filter(Boolean).join(' - ');
}

// Nominal system efficiency factor for converting CRESESB plane-of-array HSP into
// expected AC energy (aligned with IEC 61724 / GDASH PR benchmark ~76% baseline).
const REGIONAL_SYSTEM_EFFICIENCY = 0.76;

// Precomputed state-level average HSP fallback for Brazilian cities not individually listed
const STATE_AVERAGE_HSP: Record<
  string,
  { hspAnnual: number; hspMonthly: number[]; defaultTariff: number }
> = (() => {
  const buckets = new Map<string, CitySolarData[]>();
  for (const c of BRAZIL_CITIES) {
    const list = buckets.get(c.state) ?? [];
    list.push(c);
    buckets.set(c.state, list);
  }
  const out: Record<
    string,
    { hspAnnual: number; hspMonthly: number[]; defaultTariff: number }
  > = {};
  for (const [uf, list] of buckets.entries()) {
    const hspMonthly = Array.from({ length: 12 }, (_, m) =>
      Number(
        (list.reduce((s, c) => s + (c.hspMonthly[m] ?? c.hspAnnual), 0) / list.length).toFixed(2),
      ),
    );
    const hspAnnual = Number(
      (list.reduce((s, c) => s + c.hspAnnual, 0) / list.length).toFixed(2),
    );
    const defaultTariff = Number(
      (list.reduce((s, c) => s + c.defaultTariff, 0) / list.length).toFixed(2),
    );
    out[uf] = { hspAnnual, hspMonthly, defaultTariff };
  }
  return out;
})();

export function resolveCitySolarReference(
  city?: string,
  state?: string,
): CitySolarData | null {
  const cleanCity = (city || '').trim();
  const uf = normalizeBrazilStateUf(state);

  if (cleanCity && cleanCity !== '—') {
    const cityNorm = stripDiacritics(cleanCity);
    const cityPhonetic = phoneticCityKey(cleanCity);

    // 1. Exact city + UF match
    if (uf) {
      const exactWithUf = BRAZIL_CITIES.find(
        (c) => c.state === uf && stripDiacritics(c.city) === cityNorm,
      );
      if (exactWithUf) return exactWithUf;
    }

    // 2. Phonetic city + UF match (e.g. "Arthur Nogueira" -> "Artur Nogueira")
    if (uf) {
      const phoneticWithUf = BRAZIL_CITIES.find(
        (c) => c.state === uf && phoneticCityKey(c.city) === cityPhonetic,
      );
      if (phoneticWithUf) return phoneticWithUf;
    }

    // 3. Exact or phonetic city match ignoring UF
    const anyCity = BRAZIL_CITIES.find(
      (c) =>
        stripDiacritics(c.city) === cityNorm ||
        phoneticCityKey(c.city) === cityPhonetic,
    );
    if (anyCity) return anyCity;
  }

  return null;
}

export function getRegionalMonthlyExpectedKwhPerKwp(
  month1To12: number,
  city?: string,
  state?: string,
): { kwhPerKwp: number; hspDay: number; matchedLabel: string | null } {
  const idx = Math.max(0, Math.min(11, month1To12 - 1));
  const days = DAYS_IN_MONTH[idx] ?? 30;

  const cityRef = resolveCitySolarReference(city, state);
  if (cityRef) {
    const hspDay = cityRef.hspMonthly[idx] ?? cityRef.hspAnnual;
    return {
      kwhPerKwp: hspDay * days * REGIONAL_SYSTEM_EFFICIENCY,
      hspDay,
      matchedLabel: `${cityRef.city} - ${cityRef.state}`,
    };
  }

  const uf = normalizeBrazilStateUf(state);
  if (uf && STATE_AVERAGE_HSP[uf]) {
    const st = STATE_AVERAGE_HSP[uf];
    const hspDay = st.hspMonthly[idx] ?? st.hspAnnual;
    return {
      kwhPerKwp: hspDay * days * REGIONAL_SYSTEM_EFFICIENCY,
      hspDay,
      matchedLabel: `Média ${uf}`,
    };
  }

  const nationalKwh = BRAZIL_SEASONAL_KWH_PER_KWP[idx];
  return {
    kwhPerKwp: nationalKwh,
    hspDay: nationalKwh / (days * REGIONAL_SYSTEM_EFFICIENCY),
    matchedLabel: null,
  };
}

export function getRegionalDefaultTariff(city?: string, state?: string): number {
  const cityRef = resolveCitySolarReference(city, state);
  if (cityRef && cityRef.defaultTariff > 0) return cityRef.defaultTariff;
  const uf = normalizeBrazilStateUf(state);
  if (uf && STATE_AVERAGE_HSP[uf]?.defaultTariff) {
    return STATE_AVERAGE_HSP[uf].defaultTariff;
  }
  return 0.86;
}

function getBrazilCalendarToday(): { year: number; month: number; day: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    return {
      year: Number(parts.find((p) => p.type === 'year')?.value) || new Date().getFullYear(),
      month: Number(parts.find((p) => p.type === 'month')?.value) || new Date().getMonth() + 1,
      day: Number(parts.find((p) => p.type === 'day')?.value) || new Date().getDate(),
    };
  } catch {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  }
}

export function formatRelativeTimePt(isoDate?: string): string | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return null;
  const diffMs = Math.max(0, Date.now() - parsed);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 2) return 'agora';
  if (diffMin < 60) return `${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return diffHours === 1 ? 'há 1 hora' : `cerca de ${diffHours}h`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return diffDays === 1 ? 'há 1 dia' : `há ${diffDays} dias`;
}

export function classifyPlantCategory(plant: SolarPlant): PlantOperationalCategory {
  if (plant.status === 'warning') return 'alarm';
  if (plant.status === 'offline') {
    const syncMs = Date.parse(plant.lastSyncAt || '');
    const staleOver24h = !Number.isNaN(syncMs) && Date.now() - syncMs > 24 * 60 * 60 * 1000;
    const completelyZero =
      plant.currentPowerKw <= 0 &&
      plant.todayEnergyKwh <= 0 &&
      plant.monthEnergyKwh <= 0;
    if (staleOver24h || completelyZero) return 'no_comm';
    return 'offline';
  }
  return 'normal';
}

export function getPlantStatusMeta(category: PlantOperationalCategory): {
  label: string;
} {
  switch (category) {
    case 'normal':
      return { label: 'Normal' };
    case 'alarm':
      return { label: 'Alarme' };
    case 'offline':
      return { label: 'Offline' };
    case 'no_comm':
      return { label: 'Sem Comunicação' };
  }
}

function clampDelta(val: number): number {
  return Math.max(-99.9, Math.min(199.9, Number(val.toFixed(2))));
}

function clampPr(val: number): number {
  return Math.max(0, Math.min(140, Number(val.toFixed(2))));
}

export function computePlantEconomySummary(
  plant: SolarPlant,
  linkedProfile?: EconomyReportProfile | null,
  annualKwhOverride?: number | null,
  resolvedAneelTariffBrl?: number | null,
): PlantEconomyComputedSummary {
  const category = classifyPlantCategory(plant);
  const { label: statusLabel } = getPlantStatusMeta(category);
  const statusDurationLabel =
    category === 'normal' ? null : formatRelativeTimePt(plant.lastSyncAt);

  const installedKwp = Math.max(
    0,
    Number(plant.installedKwp) || Number(linkedProfile?.installedKwp) || 0,
  );

  const cityRef = resolveCitySolarReference(plant.city, plant.state);
  const regionalTariff = getRegionalDefaultTariff(plant.city, plant.state);
  const hasAneelTariff =
    typeof resolvedAneelTariffBrl === 'number' &&
    Number.isFinite(resolvedAneelTariffBrl) &&
    resolvedAneelTariffBrl > 0;

  let tariffBrl = regionalTariff;
  if (
    linkedProfile &&
    (linkedProfile.tariffSource === 'manual' ||
      linkedProfile.tariffSource === 'bill') &&
    linkedProfile.defaultTariff > 0
  ) {
    tariffBrl = linkedProfile.defaultTariff;
  } else if (linkedProfile?.tariffSource === 'aneel' && hasAneelTariff) {
    tariffBrl = resolvedAneelTariffBrl!;
  } else if (
    linkedProfile &&
    linkedProfile.defaultTariff > 0 &&
    Math.abs(linkedProfile.defaultTariff - regionalTariff) >= 0.005
  ) {
    // Preserve legacy manually-edited tariffs on pre-existing profiles
    tariffBrl = linkedProfile.defaultTariff;
  } else if (hasAneelTariff) {
    tariffBrl = resolvedAneelTariffBrl!;
  } else if (linkedProfile && linkedProfile.defaultTariff > 0) {
    tariffBrl = linkedProfile.defaultTariff;
  }

  const { year: curYear, month: curMonth, day: curDay } = getBrazilCalendarToday();
  const daysInCurMonth = new Date(curYear, curMonth, 0).getDate() || 30;
  const refDate = resolveTodayReferenceDate(plant.lastSyncAt);
  const todaySolarFrac = getBrazilSolarDayFraction(refDate);

  // Elapsed days in current month up to the current Brazil solar hour
  const elapsedDaysInMonth = Math.max(
    0.25,
    Math.min(daysInCurMonth, curDay - 1 + todaySolarFrac),
  );
  const elapsedDaysFraction = elapsedDaysInMonth / daysInCurMonth;

  const curMonthRegional = getRegionalMonthlyExpectedKwhPerKwp(
    curMonth,
    plant.city,
    plant.state,
  );

  // 1D Delta (%) using regional CRESESB daily expected generation
  let delta1dPct: number | null = null;
  if (installedKwp > 0 && plant.performanceRatio >= 0) {
    const expectedFullDay =
      installedKwp * (curMonthRegional.kwhPerKwp / daysInCurMonth);
    const expectedSoFar = getExpectedTodaySoFarKwh(expectedFullDay, refDate);
    if (expectedSoFar > 0.25 && (plant.todayEnergyKwh > 0 || category !== 'no_comm')) {
      delta1dPct = clampDelta(
        ((plant.todayEnergyKwh - expectedSoFar) / expectedSoFar) * 100,
      );
    }
  }

  // 30D Delta (%) & PR Mensal (%) — aligned with CRESESB regional expectation (no double efficiency penalty)
  const expectedFullMonthKwh =
    installedKwp > 0 ? installedKwp * curMonthRegional.kwhPerKwp : 0;
  const expectedMonthToDateKwh = expectedFullMonthKwh * elapsedDaysFraction;

  let delta30dPct: number | null = null;
  let prMonthlyPct: number | null = null;

  if (plant.monthEnergyKwh > 0 && expectedMonthToDateKwh > 1) {
    const ratio = (plant.monthEnergyKwh / expectedMonthToDateKwh) * 100;
    prMonthlyPct = clampPr(ratio);
    delta30dPct = clampDelta(ratio - 100);
  } else if (linkedProfile) {
    const filledMonths = linkedProfile.months
      .filter((m) => isMonthIncluded(m) && m.generationKwh > 0 && m.estimatedKwh > 0)
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    const latest = filledMonths[filledMonths.length - 1];
    if (latest) {
      const ratio = (latest.generationKwh / latest.estimatedKwh) * 100;
      prMonthlyPct = clampPr(ratio);
      delta30dPct = clampDelta(ratio - 100);
    }
  }

  // 12M Delta (%) & PR Anual (%) & Year Generation (MWh) using regional CRESESB seasonal curve
  let delta12mPct: number | null = null;
  let prAnnualPct: number | null = null;
  let yearGenerationMwh: number | null = null;

  if (typeof annualKwhOverride === 'number' && annualKwhOverride > 0) {
    yearGenerationMwh = Number((annualKwhOverride / 1000).toFixed(4));
    if (installedKwp > 0) {
      let expectedYtdKwh = 0;
      for (let m = 1; m <= curMonth; m += 1) {
        const reg = getRegionalMonthlyExpectedKwhPerKwp(m, plant.city, plant.state);
        const fullM = installedKwp * reg.kwhPerKwp;
        expectedYtdKwh += m === curMonth ? fullM * elapsedDaysFraction : fullM;
      }
      if (expectedYtdKwh > 1) {
        const ratio = (annualKwhOverride / expectedYtdKwh) * 100;
        prAnnualPct = clampPr(ratio);
        delta12mPct = clampDelta(ratio - 100);
      }
    }
  } else if (linkedProfile) {
    const includedFilled = linkedProfile.months.filter(
      (m) => isMonthIncluded(m) && m.generationKwh > 0,
    );
    const currentYearFilled = includedFilled.filter((m) =>
      m.monthKey.startsWith(`${curYear}-`),
    );
    if (currentYearFilled.length > 0) {
      const ytdKwh = currentYearFilled.reduce((s, m) => s + m.generationKwh, 0);
      yearGenerationMwh = Number((ytdKwh / 1000).toFixed(4));
    }
    const last12 = includedFilled.slice(-12);
    const sumGen = last12.reduce((s, m) => s + m.generationKwh, 0);
    const sumEst = last12.reduce((s, m) => s + m.estimatedKwh, 0);
    if (sumGen > 0 && sumEst > 0) {
      const ratio = (sumGen / sumEst) * 100;
      prAnnualPct = clampPr(ratio);
      delta12mPct = clampDelta(ratio - 100);
    }
  }

  // Instant power gauge percentage
  const powerPct =
    installedKwp > 0
      ? Math.max(
          0,
          Math.min(120, Number(((plant.currentPowerKw / installedKwp) * 100).toFixed(2))),
        )
      : 0;

  // Economy (BRL)
  const economyTodayBrl = Math.max(0, plant.todayEnergyKwh) * tariffBrl;
  const economyMonthBrl = Math.max(0, plant.monthEnergyKwh) * tariffBrl;
  const effectiveTotalMwh =
    plant.totalEnergyMwh > 0
      ? plant.totalEnergyMwh
      : yearGenerationMwh && yearGenerationMwh > 0
      ? yearGenerationMwh
      : 0;
  const economyTotalBrl = effectiveTotalMwh * 1000 * tariffBrl;

  // Environmental benefits (Brazil MCTI SIN grid emission factor: 0.0458 tCO2e/MWh & 0.7623 trees/MWh)
  const co2TonsAvoided = Number((effectiveTotalMwh * 0.0458).toFixed(2));
  const treesEquivalent = Number((effectiveTotalMwh * 0.7623).toFixed(2));

  return {
    category,
    statusLabel,
    statusDurationLabel,
    delta1dPct,
    delta30dPct,
    delta12mPct,
    prMonthlyPct,
    prAnnualPct,
    powerPct,
    tariffBrl,
    economyTodayBrl,
    economyMonthBrl,
    economyTotalBrl,
    yearGenerationMwh,
    co2TonsAvoided,
    treesEquivalent,
    hasSavedReport: Boolean(linkedProfile),
    matchedLocationLabel: curMonthRegional.matchedLabel,
    regionalHspAnnual: cityRef?.hspAnnual ?? null,
  };
}
