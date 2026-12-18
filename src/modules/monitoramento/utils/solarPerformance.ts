import { PlantStatus } from '../types/solar';

/**
 * Curva sazonal média brasileira de produtividade (kWh/kWp/mês) — consistente com
 * o Relatório de Economia (média anual ~126,6 kWh/kWp/mês ≈ 4,16 kWh/kWp/dia).
 */
export const BRAZIL_SEASONAL_KWH_PER_KWP = [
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
] as const;

/**
 * Perfil horário típico de geração solar no Brasil (06:00–18:00 BRT).
 * Os pesos são normalizados para que a integral do dia seja exatamente 1,0.
 */
export const SOLAR_PROFILE_HOURS: ReadonlyArray<{
  hour: string;
  startHour: number;
  factor: number;
}> = [
  { hour: '06:00', startHour: 6, factor: 0.06 },
  { hour: '07:00', startHour: 7, factor: 0.19 },
  { hour: '08:00', startHour: 8, factor: 0.38 },
  { hour: '09:00', startHour: 9, factor: 0.58 },
  { hour: '10:00', startHour: 10, factor: 0.76 },
  { hour: '11:00', startHour: 11, factor: 0.89 },
  { hour: '12:00', startHour: 12, factor: 0.96 },
  { hour: '13:00', startHour: 13, factor: 0.94 },
  { hour: '14:00', startHour: 14, factor: 0.84 },
  { hour: '15:00', startHour: 15, factor: 0.68 },
  { hour: '16:00', startHour: 16, factor: 0.45 },
  { hour: '17:00', startHour: 17, factor: 0.21 },
  { hour: '18:00', startHour: 18, factor: 0.05 },
];

export const SOLAR_PROFILE_WEIGHT_SUM = SOLAR_PROFILE_HOURS.reduce(
  (sum, slot) => sum + slot.factor,
  0
);

function getBrazilDateParts(date: Date): {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const num = (t: Intl.DateTimeFormatPartTypes, fallback: number) => {
      const raw = Number(parts.find((p) => p.type === t)?.value);
      return Number.isFinite(raw) ? raw : fallback;
    };
    const rawHour = num('hour', date.getHours());
    return {
      year: num('year', date.getFullYear()),
      month: num('month', date.getMonth() + 1),
      day: num('day', date.getDate()),
      hour: rawHour === 24 ? 0 : rawHour,
      minute: num('minute', date.getMinutes()),
    };
  } catch {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
    };
  }
}

function resolveYearMonth(dateOrIso?: Date | string): {
  year: number;
  month: number;
} {
  if (typeof dateOrIso === 'string') {
    const m = /^(\d{4})-(\d{2})/.exec(dateOrIso.trim());
    if (m) {
      return { year: Number(m[1]), month: Number(m[2]) };
    }
    const parsed = new Date(dateOrIso);
    if (!Number.isNaN(parsed.getTime())) {
      const p = getBrazilDateParts(parsed);
      return { year: p.year, month: p.month };
    }
  }
  const ref = dateOrIso instanceof Date ? dateOrIso : new Date();
  const p = getBrazilDateParts(ref);
  return { year: p.year, month: p.month };
}

/**
 * Retorna a geração diária esperada (dia completo) em kWh para uma usina,
 * considerando a sazonalidade do mês no Brasil.
 * Ex.: Dezembro = 145 kWh/kWp/mês ÷ 31 dias ≈ 4,68 kWh/kWp/dia.
 */
export function getExpectedDailyKwh(
  installedKwp: number,
  dateOrIso?: Date | string
): number {
  const safeKwp = Math.max(0, Number(installedKwp) || 0);
  if (safeKwp <= 0) return 0;
  const { year, month } = resolveYearMonth(dateOrIso);
  const idx = Math.max(0, Math.min(11, month - 1));
  const daysInMonth = new Date(year, idx + 1, 0).getDate() || 30;
  const dailyKwhPerKwp = BRAZIL_SEASONAL_KWH_PER_KWP[idx] / daysInMonth;
  return Number((safeKwp * dailyKwhPerKwp).toFixed(1));
}

/**
 * Fração acumulada da geração solar esperada até o horário informado (horário de Brasília).
 * Retorna 0 antes das 06:00, sobe suavemente ao longo do dia conforme a curva solar
 * (ex.: ~50% por volta de 12:30, ~66% às 13:50) e atinge 1,0 a partir das 19:00.
 */
export function getBrazilSolarDayFraction(now: Date = new Date()): number {
  const { hour, minute } = getBrazilDateParts(now);
  const decimalHour = hour + minute / 60;

  if (decimalHour <= 6) return 0;
  if (decimalHour >= 19) return 1;

  let accumulated = 0;
  for (const slot of SOLAR_PROFILE_HOURS) {
    if (decimalHour >= slot.startHour + 1) {
      accumulated += slot.factor;
    } else if (decimalHour > slot.startHour) {
      accumulated += slot.factor * (decimalHour - slot.startHour);
      break;
    } else {
      break;
    }
  }

  return Math.max(0, Math.min(1, accumulated / SOLAR_PROFILE_WEIGHT_SUM));
}

/**
 * Calcula qual referência de horário usar para o dia de hoje:
 * se a leitura (`lastSyncAt`) foi feita hoje no horário de Brasília, usa o horário da leitura
 * para não distorcer o desempenho enquanto os dados estão em cache.
 */
export function resolveTodayReferenceDate(lastSyncAt?: string): Date {
  const now = new Date();
  if (!lastSyncAt) return now;
  const parsed = new Date(lastSyncAt);
  if (Number.isNaN(parsed.getTime())) return now;
  const nowBr = getBrazilDateParts(now);
  const syncBr = getBrazilDateParts(parsed);
  if (
    syncBr.year === nowBr.year &&
    syncBr.month === nowBr.month &&
    syncBr.day === nowBr.day &&
    parsed.getTime() <= now.getTime() + 5 * 60_000
  ) {
    return parsed;
  }
  return now;
}

/**
 * Geração esperada acumulada desde o nascer do sol até o horário de referência.
 */
export function getExpectedTodaySoFarKwh(
  expectedFullDayKwh: number,
  referenceDate: Date = new Date()
): number {
  const safeFull = Math.max(0, Number(expectedFullDayKwh) || 0);
  if (safeFull <= 0) return 0;
  const fraction = getBrazilSolarDayFraction(referenceDate);
  return Number((safeFull * fraction).toFixed(1));
}

/**
 * Calcula a porcentagem de desempenho (real ÷ esperado × 100), sem teto artificial em 99%
 * e sem piso artificial em 30%.
 */
export function computePerformanceRatioPct(
  actualKwh: number,
  expectedKwh: number
): number {
  if (expectedKwh <= 0.05) return 0;
  const raw = Math.round((Math.max(0, actualKwh) / expectedKwh) * 100);
  return Math.max(0, Math.min(160, raw));
}

/**
 * Calcula o Desempenho % de hoje de uma usina comparando a geração acumulada
 * com o esperado proporcional até o horário atual/da leitura.
 *
 * Retorna `-1` quando ainda não há base de medição válida (ex.: antes das 07:30
 * ou portal em resumo sem leitura diária carregada), exibido como "—".
 */
export function computePlantTodayPr(params: {
  status: PlantStatus;
  installedKwp: number;
  todayEnergyKwh: number;
  currentPowerKw: number;
  monthEnergyKwh: number;
  expectedFullDayKwh: number;
  lastSyncAt?: string;
}): number {
  if (params.status === 'offline') return 0;
  if (params.installedKwp <= 0 || params.expectedFullDayKwh <= 0) return -1;

  const refDate = resolveTodayReferenceDate(params.lastSyncAt);
  const solarFraction = getBrazilSolarDayFraction(refDate);

  // Antes do sol ganhar altura (~07:30 BRT), evita alarme falso por divisão por valor mínimo
  if (solarFraction < 0.04) {
    return params.todayEnergyKwh > 0
      ? computePerformanceRatioPct(
          params.todayEnergyKwh,
          Math.max(0.2, params.expectedFullDayKwh * 0.04)
        )
      : -1;
  }

  // Portais cuja lista resumida não traz geração diária até abrir a usina (ex.: APsystems EMA)
  if (
    params.status === 'online' &&
    params.todayEnergyKwh <= 0 &&
    params.currentPowerKw <= 0 &&
    params.monthEnergyKwh <= 0
  ) {
    return -1;
  }

  const expectedSoFar = getExpectedTodaySoFarKwh(
    params.expectedFullDayKwh,
    refDate
  );
  if (expectedSoFar <= 0.1) return -1;

  return computePerformanceRatioPct(params.todayEnergyKwh, expectedSoFar);
}
