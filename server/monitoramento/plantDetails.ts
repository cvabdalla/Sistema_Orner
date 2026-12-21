import crypto from 'node:crypto';
import { getResolvedPortalLogin } from './credentialStore.ts';
import {
  APSYSTEMS_BASE_URL,
  DEYE_REGIONAL_HOSTS,
  FOXESS_BASE_URL,
  GROWATT_BASE_URL,
  SOLARMAN_BASE_URL,
  buildApSystemsHeaders,
  buildFoxEssHeaders,
  fetchApSystemsPortal,
  fetchJsonWithTimeout,
  getEnv,
  getGoodWeSemsPlusSession,
  getSolarmanLogin,
  obtainDeyeToken,
  obtainSolarmanWebSession,
  safeNumber,
  safeString,
} from './connectors.ts';
import type { ServerPlantStatus, ServerSolarBrand } from './connectors.ts';

export type HistoryPeriod = 'day' | 'week' | 'month' | 'year';

export interface HistoryDataPoint {
  label: string;
  value: number;
  sublabel?: string;
}

export interface PlantHistoryResult {
  ok: boolean;
  brand: ServerSolarBrand;
  period: HistoryPeriod;
  unit: 'kWh' | 'kW';
  totalKwh: number;
  peakValue: number;
  points: HistoryDataPoint[];
  source: string;
  dateLabel: string;
  fetchedAt: string;
  message?: string;
}

export interface ModuleChannelInfo {
  channel: string;
  sublabel?: string;
  powerW?: number;
  voltageV?: number;
  currentA?: number;
  todayKwh?: number;
  status: ServerPlantStatus;
}

function detectMicroinverterByModelOrVoltage(
  brand: ServerSolarBrand,
  model: string,
  activeVoltages: number[]
): boolean {
  if (brand === 'apsystems') return true;
  const m = model.toUpperCase();
  if (brand === 'foxess' && /\b(Q1|M1)[-_]?\d{3,4}|MICRO/.test(m)) return true;
  if (brand === 'growatt' && /NEO\s*\d{3,4}M|MICRO/.test(m)) return true;
  if (brand === 'deye' && /SUN-?M\d|SUN\d{3,4}G[34]|MICRO/.test(m)) return true;
  if (brand === 'goodwe' && /\bMIS\b|MICRO/.test(m)) return true;
  // Physical DC voltage signature: a single solar panel operates at ~18–62V DC,
  // whereas a multi-panel string operates at >= 80V DC.
  if (
    activeVoltages.length > 0 &&
    activeVoltages.every((v) => v >= 12 && v <= 65)
  ) {
    return true;
  }
  return false;
}

interface RawPvInput {
  index: number;
  voltageV?: number;
  currentA?: number;
  powerW?: number;
  dailyKwh?: number;
  totalKwh?: number;
}

/**
 * Excludes physically unconnected PV inputs (empty slots on a microinverter or unused MPPT inputs
 * on a string inverter) so they are never falsely shown as stopped ("Parada") panels in alert.
 */
function filterUnconnectedPvInputs<T extends RawPvInput>(
  inputs: T[],
  opts: { isOffline: boolean; layoutPorts?: Set<number> }
): T[] {
  if (inputs.length <= 1) return inputs;

  // 1. Official physical layout from vendor portal: trust 100% (keeps dead installed panels visible!)
  if (opts.layoutPorts && opts.layoutPorts.size > 0) {
    const fromLayout = inputs.filter((c) => opts.layoutPorts!.has(c.index));
    if (fromLayout.length > 0) return fromLayout;
  }

  const isStrictlyZero = (c: T) =>
    (c.voltageV ?? 0) <= 1 &&
    (c.currentA ?? 0) <= 0.05 &&
    (c.powerW ?? 0) <= 0 &&
    (c.dailyKwh ?? 0) <= 0;

  // 2. Per-channel lifetime energy: ports that have NEVER generated (> 0) and currently read 0V/0A/0W
  //    while sibling ports have lifetime energy > 0 are physically unconnected.
  if (inputs.some((c) => (c.totalKwh ?? 0) > 0)) {
    const connected = inputs.filter(
      (c) => (c.totalKwh ?? 0) > 0 || !isStrictlyZero(c)
    );
    if (connected.length > 0) return connected;
  }

  // 3. Online device with actively generating sibling port(s): an input reading strictly
  //    0.0V / 0.0A / 0W / 0 kWh in daylight is an empty/unused port.
  const hasActiveSibling =
    !opts.isOffline &&
    inputs.some((c) => (c.powerW ?? 0) >= 20 || (c.voltageV ?? 0) >= 15);
  if (hasActiveSibling) {
    const connected = inputs.filter((c) => !isStrictlyZero(c));
    if (connected.length > 0) return connected;
  }

  return inputs;
}

function evaluateChannelHealthAcrossPlant(
  devices: DeviceArchitectureNode[],
  offlineDeviceIds: Set<string>
): void {
  const activePowers: number[] = [];
  for (const dev of devices) {
    if (offlineDeviceIds.has(dev.id)) continue;
    for (const ch of dev.channels) {
      if (typeof ch.powerW === 'number' && ch.powerW >= 20) {
        activePowers.push(ch.powerW);
      }
    }
  }
  activePowers.sort((a, b) => a - b);
  const medianW =
    activePowers.length > 0
      ? activePowers[Math.floor(activePowers.length / 2)]
      : 0;

  for (const dev of devices) {
    const devIsOffline = offlineDeviceIds.has(dev.id);
    for (const ch of dev.channels) {
      const p = ch.powerW ?? 0;
      const v = ch.voltageV ?? 0;
      if (devIsOffline) {
        ch.status = 'offline';
      } else if (medianW >= 40 && p === 0 && v < 15) {
        ch.status = 'offline';
      } else if (medianW >= 40 && p < medianW * 0.4) {
        ch.status = 'warning';
      } else if (v > 10 || p > 0) {
        ch.status = 'online';
      } else if (medianW === 0) {
        // Nighttime / low-irradiance standby when inverter is online
        ch.status = 'online';
      } else {
        ch.status = 'offline';
      }
    }

    if (devIsOffline) {
      dev.status = 'offline';
    } else if (dev.channels.length > 0) {
      const allOff = dev.channels.every((c) => c.status === 'offline');
      const anyProblem = dev.channels.some(
        (c) => c.status === 'offline' || c.status === 'warning'
      );
      dev.status = allOff ? 'offline' : anyProblem ? 'warning' : 'online';
    }
  }
}

export interface DeviceArchitectureNode {
  id: string;
  name: string;
  model: string;
  role: 'microinverter' | 'inverter' | 'ecu';
  parentId?: string;
  status: ServerPlantStatus;
  channels: ModuleChannelInfo[];
}

export interface PlantLiveMetrics {
  currentPowerKw?: number;
  todayEnergyKwh?: number;
  monthEnergyKwh?: number;
  totalEnergyMwh?: number;
}

export interface PlantArchitectureResult {
  ok: boolean;
  brand: ServerSolarBrand;
  architectureType: 'microinverter' | 'string_mppt';
  summaryText: string;
  note?: string;
  devices: DeviceArchitectureNode[];
  liveMetrics?: PlantLiveMetrics;
  fetchedAt: string;
  message?: string;
}

export interface PlantQueryTarget {
  brand: ServerSolarBrand;
  externalPlantId: string;
  serialNumber?: string;
  dataloggerId?: string;
  date?: string;
}

const MONTH_ABBR = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];
const MONTH_NAMES = [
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
const WEEKDAY_ABBR = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const historyCache = new Map<
  string,
  { expiresAt: number; result: PlantHistoryResult }
>();
const architectureCache = new Map<
  string,
  { expiresAt: number; result: PlantArchitectureResult }
>();

const CACHE_TTL_BY_BRAND: Record<ServerSolarBrand, number> = {
  apsystems: 120 * 60_000, // Fallback 2h cache ONLY when using OpenAPI Lv0 (1,000 calls/month quota)
  growatt: 6 * 60_000, // Respect 5-minute Growatt OpenAPI rate limit
  foxess: 3 * 60_000,
  goodwe: 3 * 60_000,
  deye: 3 * 60_000,
  intelbras: 3 * 60_000,
};

async function getEffectiveCacheTtlMs(brand: ServerSolarBrand): Promise<number> {
  if (brand === 'apsystems') {
    const directLogin = await getResolvedPortalLogin('apsystems');
    if (directLogin?.username && directLogin?.password) {
      return 3 * 60_000; // Direct EMA login has no API credit quota — match 3 min refresh
    }
  }
  return CACHE_TTL_BY_BRAND[brand];
}

function getBrazilDateParts(dateInput?: string): {
  year: number;
  month: number;
  day: number;
  isoDate: string;
  yearMonth: string;
  yearStr: string;
  brDate: string;
} {
  if (dateInput && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, d] = dateInput.split('-').map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (
      check.getUTCFullYear() === y &&
      check.getUTCMonth() === m - 1 &&
      check.getUTCDate() === d
    ) {
      const mm = String(m).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      return {
        year: y,
        month: m,
        day: d,
        isoDate: `${y}-${mm}-${dd}`,
        yearMonth: `${y}-${mm}`,
        yearStr: String(y),
        brDate: `${dd}/${mm}/${y}`,
      };
    }
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '2026');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');

  return {
    year,
    month,
    day,
    isoDate: `${year}-${mm}-${dd}`,
    yearMonth: `${year}-${mm}`,
    yearStr: String(year),
    brDate: `${dd}/${mm}/${year}`,
  };
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatWeekdayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = WEEKDAY_ABBR[dt.getUTCDay()];
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return `${wd} ${dd}/${mm}`;
}

function stripBrandPrefix(brand: ServerSolarBrand, externalPlantId: string): string {
  const prefix = `${brand}-`;
  return externalPlantId.startsWith(prefix)
    ? externalPlantId.slice(prefix.length)
    : externalPlantId;
}

function round2(n: number): number {
  return Number(Math.max(0, n).toFixed(2));
}

function summarizePoints(
  points: HistoryDataPoint[],
  unit: 'kWh' | 'kW',
  overrideTotalKwh?: number
): { totalKwh: number; peakValue: number } {
  const values = points.map((p) => p.value);
  const peakValue = values.length > 0 ? round2(Math.max(...values)) : 0;
  const computedTotal =
    overrideTotalKwh !== undefined
      ? round2(overrideTotalKwh)
      : round2(values.reduce((acc, v) => acc + v, 0));
  return {
    totalKwh: unit === 'kWh' ? computedTotal : round2(overrideTotalKwh ?? computedTotal),
    peakValue,
  };
}

// ===========================================================================
// 1. APSYSTEMS — DIRECT EMA PORTAL (ZERO CREDITS) + OPENAPI V2 FALLBACK
// ===========================================================================

interface ApSystemsViewOption {
  vid: string;
  iid: string;
  viewType: string;
  ecuId: string;
}

interface ApSystemsCachedViewMeta {
  expiresAt: number;
  views: ApSystemsViewOption[];
  deviceModels: Map<string, { model: string; ecuId: string }>;
}

const apSystemsViewMetaCache = new Map<string, ApSystemsCachedViewMeta>();
const APSYSTEMS_VIEW_META_TTL_MS = 6 * 60 * 60 * 1000;
const apSystemsLifetimeCache = new Map<
  string,
  { expiresAt: number; lifetimeKwh: number }
>();
const APSYSTEMS_LIFETIME_TTL_MS = 30 * 60 * 1000;
let apSystemsSessionSelectChain: Promise<void> = Promise.resolve();

function serializeApSystemsSelect<T>(task: () => Promise<T>): Promise<T> {
  const next = apSystemsSessionSelectChain.then(task, task);
  apSystemsSessionSelectChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function postApSystemsEmaForm(
  path: string,
  params: Record<string, string>
): Promise<{ ok: boolean; status: number; text: string; json: unknown }> {
  const resp = await fetchApSystemsPortal(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: new URLSearchParams(params).toString(),
  });
  let json: unknown = null;
  if (resp.ok && resp.text) {
    try {
      json = JSON.parse(resp.text);
    } catch {
      json = null;
    }
  }
  return { ok: resp.ok, status: resp.status, text: resp.text, json };
}

function apSystemsChinaEpochToIso(tsMs: number): string {
  // APsystems EMA timestamps represent midnight UTC+8 (China Standard Time)
  const d = new Date(tsMs + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function explainApSystemsOpenApiCode(code: number, httpStatus: number): string {
  if (code === 2005) {
    return 'Limite mensal de créditos da APsystems OpenAPI atingido (código 2005). Use o login direto por Usuário e Senha em Monitoramento → Integrações para consultar sem limite de créditos.';
  }
  return `APsystems retornou código ${code} (HTTP ${httpStatus})`;
}

async function queryApSystemsWebDailyMap(
  sid: string,
  startIso: string,
  endIso: string
): Promise<{ map: Map<string, number>; totalKwh: number }> {
  const resp = await postApSystemsEmaForm(
    '/ema/ajax/getReportApiAjax/getDailyEnergyInPeriodForUserAjax',
    {
      start: startIso.replace(/-/g, ''),
      end: endIso.replace(/-/g, ''),
      selectedValue: '1',
      systemId: sid,
      userId: sid,
    }
  );
  if (!resp.ok || !resp.json || typeof resp.json !== 'object') {
    throw new Error(
      `Portal APsystems EMA indisponível para histórico diário (HTTP ${resp.status}).`
    );
  }

  const root = resp.json as Record<string, unknown>;
  const payload =
    (root[sid] && typeof root[sid] === 'object'
      ? (root[sid] as Record<string, unknown>)
      : (Object.values(root).find(
          (v) => v && typeof v === 'object' && Array.isArray((v as Record<string, unknown>).energy)
        ) as Record<string, unknown> | undefined)) ?? {};

  const times = Array.isArray(payload.time) ? payload.time : [];
  const energies = Array.isArray(payload.energy) ? payload.energy : [];
  const map = new Map<string, number>();

  let computedSum = 0;
  for (let i = 0; i < Math.min(times.length, energies.length); i += 1) {
    const ts = Number(times[i]);
    const val = Number(safeNumber(energies[i], 0).toFixed(3));
    if (Number.isFinite(ts) && ts > 0) {
      map.set(apSystemsChinaEpochToIso(ts), val);
      computedSum += val;
    }
  }

  const reportedTotal = safeNumber(payload.total, 0);
  const totalKwh = Number(
    (reportedTotal > 0 ? reportedTotal : computedSum).toFixed(3)
  );

  return {
    map,
    totalKwh,
  };
}

function extractApSystemsEnergyTotalFromPayload(
  raw: unknown,
  sid: string
): number {
  if (!raw || typeof raw !== 'object') return 0;
  const root = raw as Record<string, unknown>;
  const direct = safeNumber(
    root.total ?? root.lifetime ?? root.allEnergy ?? root.totalEnergy,
    0
  );
  if (direct > 0) return direct;

  const nested =
    (root[sid] && typeof root[sid] === 'object'
      ? (root[sid] as Record<string, unknown>)
      : (Object.values(root).find(
          (v) => v && typeof v === 'object'
        ) as Record<string, unknown> | undefined)) ?? null;

  if (nested) {
    const nestedDirect = safeNumber(
      nested.total ?? nested.lifetime ?? nested.allEnergy ?? nested.totalEnergy,
      0
    );
    if (nestedDirect > 0) return nestedDirect;
    if (Array.isArray(nested.energy)) {
      const sum = nested.energy.reduce(
        (acc: number, v: unknown) => acc + Math.max(0, safeNumber(v, 0)),
        0
      );
      if (sum > 0) return sum;
    }
  }

  if (Array.isArray(root.energy)) {
    const sum = root.energy.reduce(
      (acc: number, v: unknown) => acc + Math.max(0, safeNumber(v, 0)),
      0
    );
    if (sum > 0) return sum;
  }

  if (Array.isArray(root.list)) {
    const sum = root.list.reduce(
      (acc: number, v: unknown) => acc + Math.max(0, safeNumber(v, 0)),
      0
    );
    if (sum > 0) return sum;
  }

  return 0;
}

async function fetchApSystemsWebLifetimeKwh(
  sid: string,
  todayIso: string,
  curYear: number
): Promise<number> {
  const cached = apSystemsLifetimeCache.get(sid);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.lifetimeKwh;
  }

  // 1. Try EMA yearly/lifetime summary AJAX endpoints first (fast single request)
  const fastEndpoints = [
    '/ema/ajax/getReportApiAjax/getYearlyEnergyForUserAjax',
    '/ema/ajax/getReportApiAjax/getUserYearlyEnergyAjax',
  ];
  for (const endpoint of fastEndpoints) {
    try {
      const resp = await postApSystemsEmaForm(endpoint, {
        selectedValue: '1',
        systemId: sid,
        userId: sid,
      });
      if (resp.ok && resp.json) {
        const val = extractApSystemsEnergyTotalFromPayload(resp.json, sid);
        if (val > 0) {
          const rounded = Number(val.toFixed(3));
          apSystemsLifetimeCache.set(sid, {
            expiresAt: Date.now() + APSYSTEMS_LIFETIME_TTL_MS,
            lifetimeKwh: rounded,
          });
          return rounded;
        }
      }
    } catch {
      // Try next strategy
    }
  }

  // 2. Query multi-year daily map (single request if EMA supports wide range)
  try {
    const wide = await queryApSystemsWebDailyMap(sid, '2014-01-01', todayIso);
    let earliestYear = curYear;
    for (const iso of wide.map.keys()) {
      const y = parseInt(iso.slice(0, 4), 10);
      if (Number.isFinite(y) && y < earliestYear) earliestYear = y;
    }
    if (wide.totalKwh > 0 && earliestYear < curYear) {
      apSystemsLifetimeCache.set(sid, {
        expiresAt: Date.now() + APSYSTEMS_LIFETIME_TTL_MS,
        lifetimeKwh: wide.totalKwh,
      });
      return wide.totalKwh;
    }
  } catch {
    // Fall through to year-by-year aggregation
  }

  // 3. Guaranteed fallback: aggregate year-by-year backwards until empty
  let grandTotal = 0;
  const maxYearsBack = 12;
  const BATCH = 4;
  for (let offset = 0; offset < maxYearsBack; offset += BATCH) {
    const years: number[] = [];
    for (let i = 0; i < BATCH && offset + i < maxYearsBack; i += 1) {
      years.push(curYear - (offset + i));
    }
    const batchResults = await Promise.all(
      years.map((y) => {
        const startIso = `${y}-01-01`;
        const endIso = y === curYear ? todayIso : `${y}-12-31`;
        return queryApSystemsWebDailyMap(sid, startIso, endIso)
          .then((r) => r.totalKwh)
          .catch(() => 0);
      })
    );
    let batchSum = 0;
    for (const v of batchResults) {
      grandTotal += v;
      batchSum += v;
    }
    if (batchSum <= 0 && offset > 0) {
      break;
    }
    if (batchSum <= 0 && offset === 0) {
      break;
    }
  }

  const rounded = Number(grandTotal.toFixed(3));
  if (rounded > 0) {
    apSystemsLifetimeCache.set(sid, {
      expiresAt: Date.now() + APSYSTEMS_LIFETIME_TTL_MS,
      lifetimeKwh: rounded,
    });
  }
  return rounded;
}

async function fetchApSystemsWebHistory(
  sid: string,
  period: HistoryPeriod,
  dateInput: string | undefined,
  fetchedAt: string
): Promise<PlantHistoryResult> {
  const dp = getBrazilDateParts(dateInput);
  const source = 'Portal APsystems EMA (Login direto)';

  try {
    if (period === 'day') {
      const resp = await postApSystemsEmaForm(
        '/ema/ajax/getReportApiAjax/getUserHourlyEnergyInDayAjax',
        {
          selectedValue: '1',
          queryDate: dp.isoDate.replace(/-/g, ''),
          systemId: sid,
          userId: sid,
        }
      );
      if (!resp.ok || !resp.json || typeof resp.json !== 'object') {
        throw new Error(
          `Portal APsystems EMA indisponível para curva horária (HTTP ${resp.status}).`
        );
      }
      const list = Array.isArray((resp.json as Record<string, unknown>).list)
        ? ((resp.json as Record<string, unknown>).list as unknown[])
        : [];
      const hourly = Array.from({ length: 24 }, (_, h) =>
        round2(safeNumber(list[h], 0))
      );
      const points: HistoryDataPoint[] = hourly
        .map((val, hour) => ({
          label: `${String(hour).padStart(2, '0')}h`,
          value: val,
          sublabel: `${dp.brDate} · ${String(hour).padStart(2, '0')}:00`,
        }))
        .filter((_, hour) => hour >= 5 && hour <= 20);

      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'apsystems',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source,
        dateLabel: `Dia ${dp.brDate}`,
        fetchedAt,
      };
    }

    if (period === 'week') {
      const startIso = shiftIsoDate(dp.isoDate, -6);
      const { map } = await queryApSystemsWebDailyMap(sid, startIso, dp.isoDate);
      const points: HistoryDataPoint[] = [];
      for (let i = -6; i <= 0; i += 1) {
        const dIso = shiftIsoDate(dp.isoDate, i);
        points.push({
          label: formatWeekdayLabel(dIso),
          value: map.get(dIso) ?? 0,
          sublabel: dIso.split('-').reverse().join('/'),
        });
      }
      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'apsystems',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source,
        dateLabel: `Últimos 7 dias (até ${dp.brDate})`,
        fetchedAt,
      };
    }

    if (period === 'month') {
      const lastDay = daysInMonth(dp.year, dp.month);
      const startIso = `${dp.yearMonth}-01`;
      const endIso = `${dp.yearMonth}-${String(lastDay).padStart(2, '0')}`;
      const { map } = await queryApSystemsWebDailyMap(sid, startIso, endIso);
      const points: HistoryDataPoint[] = [];
      for (let d = 1; d <= lastDay; d += 1) {
        const dayStr = String(d).padStart(2, '0');
        const iso = `${dp.yearMonth}-${dayStr}`;
        points.push({
          label: dayStr,
          value: map.get(iso) ?? 0,
          sublabel: `${dayStr}/${String(dp.month).padStart(2, '0')}/${dp.year}`,
        });
      }
      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'apsystems',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source,
        dateLabel: `${MONTH_NAMES[dp.month - 1]} ${dp.year}`,
        fetchedAt,
      };
    }

    // period === 'year' — stateless aggregation of daily generation over the requested year
    const startIso = `${dp.yearStr}-01-01`;
    const endIso = `${dp.yearStr}-12-31`;
    const { map } = await queryApSystemsWebDailyMap(sid, startIso, endIso);
    const monthlyTotals = Array.from({ length: 12 }, () => 0);
    for (const [iso, val] of map.entries()) {
      if (!iso.startsWith(`${dp.yearStr}-`)) continue;
      const mIdx = Number(iso.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        monthlyTotals[mIdx] = round2(monthlyTotals[mIdx] + val);
      }
    }
    const points: HistoryDataPoint[] = MONTH_ABBR.map((abbr, idx) => ({
      label: abbr,
      value: monthlyTotals[idx] ?? 0,
      sublabel: `${MONTH_NAMES[idx]} ${dp.year}`,
    }));
    const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
    return {
      ok: true,
      brand: 'apsystems',
      period,
      unit: 'kWh',
      totalKwh,
      peakValue,
      points,
      source,
      dateLabel: `Ano ${dp.year}`,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'apsystems',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source,
      dateLabel: dp.brDate,
      fetchedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar histórico no portal APsystems EMA.',
    };
  }
}

async function fetchApSystemsHistory(
  sid: string,
  period: HistoryPeriod,
  dateInput: string | undefined,
  fetchedAt: string
): Promise<PlantHistoryResult> {
  // Prefer direct EMA portal login (zero OpenAPI credits!) whenever configured
  const directLogin = await getResolvedPortalLogin('apsystems');
  if (directLogin?.username && directLogin?.password) {
    return fetchApSystemsWebHistory(sid, period, dateInput, fetchedAt);
  }

  const appId = getEnv('APSYSTEMS_APP_ID');
  const appSecret = getEnv('APSYSTEMS_APP_SECRET');
  if (!appId || !appSecret) {
    return {
      ok: false,
      brand: 'apsystems',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'APsystems OpenAPI v2',
      dateLabel: '',
      fetchedAt,
      message: 'APsystems não configurada no servidor.',
    };
  }

  const dp = getBrazilDateParts(dateInput);

  const queryEnergy = async (level: 'hourly' | 'daily' | 'monthly', range: string) => {
    const url = `${APSYSTEMS_BASE_URL}/installer/api/v2/systems/energy/${encodeURIComponent(
      sid
    )}?energy_level=${level}&date_range=${encodeURIComponent(range)}`;
    const resp = await fetchJsonWithTimeout(url, {
      method: 'GET',
      headers: buildApSystemsHeaders(sid, 'GET', appId, appSecret),
    });
    const code = safeNumber(resp.data.code, -1);
    if (resp.status >= 400 || code !== 0) {
      throw new Error(explainApSystemsOpenApiCode(code, resp.status));
    }
    return Array.isArray(resp.data.data)
      ? (resp.data.data as unknown[]).map((v) => round2(safeNumber(v, 0)))
      : [];
  };

  try {
    if (period === 'day') {
      const hourly = await queryEnergy('hourly', dp.isoDate);
      const points: HistoryDataPoint[] = hourly
        .map((val, hour) => ({
          label: `${String(hour).padStart(2, '0')}h`,
          value: val,
          sublabel: `${dp.brDate} · ${String(hour).padStart(2, '0')}:00`,
        }))
        .filter((_, hour) => hour >= 5 && hour <= 20);

      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'apsystems',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source: 'APsystems OpenAPI v2',
        dateLabel: `Dia ${dp.brDate}`,
        fetchedAt,
      };
    }

    if (period === 'week') {
      const startIso = shiftIsoDate(dp.isoDate, -6);
      const startMonth = startIso.slice(0, 7);
      const endMonth = dp.yearMonth;

      const dayValueMap = new Map<string, number>();
      const currMonthArr = await queryEnergy('daily', endMonth);
      currMonthArr.forEach((val, idx) => {
        const dayIso = `${endMonth}-${String(idx + 1).padStart(2, '0')}`;
        dayValueMap.set(dayIso, val);
      });

      if (startMonth !== endMonth) {
        const prevMonthArr = await queryEnergy('daily', startMonth).catch(() => []);
        prevMonthArr.forEach((val, idx) => {
          const dayIso = `${startMonth}-${String(idx + 1).padStart(2, '0')}`;
          dayValueMap.set(dayIso, val);
        });
      }

      const points: HistoryDataPoint[] = [];
      for (let i = -6; i <= 0; i += 1) {
        const dIso = shiftIsoDate(dp.isoDate, i);
        points.push({
          label: formatWeekdayLabel(dIso),
          value: dayValueMap.get(dIso) ?? 0,
          sublabel: dIso.split('-').reverse().join('/'),
        });
      }

      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'apsystems',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source: 'APsystems OpenAPI v2',
        dateLabel: `Últimos 7 dias (até ${dp.brDate})`,
        fetchedAt,
      };
    }

    if (period === 'month') {
      const daily = await queryEnergy('daily', dp.yearMonth);
      const points: HistoryDataPoint[] = daily.map((val, idx) => ({
        label: String(idx + 1).padStart(2, '0'),
        value: val,
        sublabel: `${String(idx + 1).padStart(2, '0')}/${String(dp.month).padStart(2, '0')}/${dp.year}`,
      }));
      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'apsystems',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source: 'APsystems OpenAPI v2',
        dateLabel: `${MONTH_NAMES[dp.month - 1]} ${dp.year}`,
        fetchedAt,
      };
    }

    // period === 'year'
    const monthly = await queryEnergy('monthly', dp.yearStr);
    const points: HistoryDataPoint[] = MONTH_ABBR.map((abbr, idx) => ({
      label: abbr,
      value: monthly[idx] ?? 0,
      sublabel: `${MONTH_NAMES[idx]} ${dp.year}`,
    }));
    const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
    return {
      ok: true,
      brand: 'apsystems',
      period,
      unit: 'kWh',
      totalKwh,
      peakValue,
      points,
      source: 'APsystems OpenAPI v2',
      dateLabel: `Ano ${dp.year}`,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'apsystems',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'APsystems OpenAPI v2',
      dateLabel: dp.brDate,
      fetchedAt,
      message: err instanceof Error ? err.message : 'Erro ao consultar histórico APsystems.',
    };
  }
}

function parseHtmlAttr(tag: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  return (m?.[1] ?? m?.[2] ?? '').trim();
}

async function resolveApSystemsViewMeta(
  sid: string,
  ecuIdHint?: string
): Promise<ApSystemsCachedViewMeta> {
  const cached = apSystemsViewMetaCache.get(sid);
  if (cached && Date.now() < cached.expiresAt) {
    return cached;
  }

  return serializeApSystemsSelect(async () => {
    const again = apSystemsViewMetaCache.get(sid);
    if (again && Date.now() < again.expiresAt) {
      return again;
    }

    const selectUrl = `/ema/security/optmainmenu/intoViewSingleCustomerBelowInstaller.action?userId=${encodeURIComponent(
      sid
    )}&ecuId=${encodeURIComponent(ecuIdHint || '')}&Ecuremark=1&viewDirectFlag=&viewPartnerFlag=&clickFlag=3`;
    await fetchApSystemsPortal(selectUrl, { method: 'GET' });

    const modPage = await fetchApSystemsPortal(
      '/ema/security/optsecondmenu/intoViewOptModule.action',
      { method: 'GET' }
    );

    const views: ApSystemsViewOption[] = [];
    const selectMatch = modPage.text.match(
      /<select[^>]*id=["']viewname["'][^>]*>([\s\S]*?)<\/select>/i
    );
    if (selectMatch) {
      const optionRegex = /<option\b[^>]*>/gi;
      let optMatch: RegExpExecArray | null;
      while ((optMatch = optionRegex.exec(selectMatch[1])) !== null) {
        const tag = optMatch[0];
        const vid = parseHtmlAttr(tag, 'value');
        if (!vid) continue;
        views.push({
          vid,
          iid: parseHtmlAttr(tag, 'iid'),
          viewType: parseHtmlAttr(tag, 'viewType') || '0',
          ecuId:
            parseHtmlAttr(tag, 'en') ||
            parseHtmlAttr(tag, 'ecuIdList').split(',')[0] ||
            ecuIdHint ||
            'ECU',
        });
      }
    }

    const deviceModels = new Map<string, { model: string; ecuId: string }>();
    const dcMatch =
      modPage.text.match(/id=["']dcSubTypeList["'][^>]*value='([^']*)'/i) ||
      modPage.text.match(/id=["']dcSubTypeList["'][^>]*value="([^"]*)"/i);
    if (dcMatch?.[1]) {
      try {
        const parsed = JSON.parse(dcMatch[1].replace(/&quot;/g, '"'));
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const deviceNo = safeString(rec.deviceNo);
            const dcSubName = safeString(rec.dcSubName, 'Microinversor');
            const ecuDevId = safeString(rec.ecuDevId, ecuIdHint || 'ECU');
            if (deviceNo) {
              deviceModels.set(deviceNo, { model: dcSubName, ecuId: ecuDevId });
            }
          }
        }
      } catch {
        // Ignore malformed dcSubTypeList JSON
      }
    }

    const meta: ApSystemsCachedViewMeta = {
      expiresAt: Date.now() + APSYSTEMS_VIEW_META_TTL_MS,
      views,
      deviceModels,
    };
    if (views.length > 0 || deviceModels.size > 0) {
      apSystemsViewMetaCache.set(sid, meta);
    }
    return meta;
  });
}

function inferApSystemsModelFromTypeCode(typeCode: string): string {
  switch (typeCode) {
    case '15':
    case '14':
      return 'DS3D';
    case '13':
    case '12':
      return 'DS3';
    case '16':
    case '17':
      return 'QT2';
    case '18':
      return 'QT2D';
    case '05':
    case '06':
      return 'QS1';
    case '04':
      return 'YC600';
    case '03':
      return 'YC1000';
    default:
      return 'Microinversor';
  }
}

async function fetchApSystemsWebArchitecture(
  sid: string,
  ecuIdHint: string | undefined,
  fetchedAt: string
): Promise<PlantArchitectureResult> {
  const dp = getBrazilDateParts();
  const todayYmd = dp.isoDate.replace(/-/g, '');
  const yesterdayIso = shiftIsoDate(dp.isoDate, -1);
  const yesterdayYmd = yesterdayIso.replace(/-/g, '');
  const monthStartIso = `${dp.yearMonth}-01`;
  const monthEndIso = `${dp.yearMonth}-${String(daysInMonth(dp.year, dp.month)).padStart(2, '0')}`;

  try {
    const [meta, monthSummary, summaryLifetime] = await Promise.all([
      resolveApSystemsViewMeta(sid, ecuIdHint),
      queryApSystemsWebDailyMap(sid, monthStartIso, monthEndIso).catch(() => ({
        map: new Map<string, number>(),
        totalKwh: 0,
      })),
      fetchApSystemsWebLifetimeKwh(sid, dp.isoDate, dp.year).catch(() => 0),
    ]);

    const energyByUidChannel = new Map<string, number>();
    const powerByUidChannel = new Map<string, number>();
    const layoutChannelsByUid = new Map<string, Set<string>>();
    const ecuInverterMap = new Map<
      string,
      Map<string, { uid: string; type: string }>
    >();

    const registerInverter = (ecuId: string, uid: string, model: string) => {
      const normalizedEcu = ecuId || ecuIdHint || 'ECU';
      let map = ecuInverterMap.get(normalizedEcu);
      if (!map) {
        map = new Map();
        ecuInverterMap.set(normalizedEcu, map);
      }
      if (!map.has(uid)) {
        map.set(uid, { uid, type: model });
      }
    };

    // Pre-register every device from dcSubTypeList so we never miss a microinverter
    for (const [uid, info] of meta.deviceModels.entries()) {
      registerInverter(info.ecuId, uid, info.model);
    }

    await Promise.all(
      meta.views.slice(0, 4).map(async (view) => {
        const viewPath =
          view.viewType === '0'
            ? '/ema/ajax/getViewAjax/getViewByViewIdAndSystemIdAjax'
            : '/ema/ajax/getViewAjax/getViewByViewIdAndSystemIdAutoAjax';

        const [viewResp, powerResp, energyResp] = await Promise.all([
          postApSystemsEmaForm(viewPath, {
            vid: view.vid,
            sid,
            iid: view.iid,
          }),
          postApSystemsEmaForm('/ema/ajax/getViewAjax/getViewPowerByViewAjax', {
            sid,
            vid: view.vid,
            iid: view.iid,
            date: todayYmd,
          }),
          postApSystemsEmaForm('/ema/ajax/getViewAjax/getViewEnergyByViewAjax', {
            sid,
            vid: view.vid,
            iid: view.iid,
            start: yesterdayYmd,
            end: todayYmd,
          }),
        ]);

        const iiiToUidChannel = new Map<string, { uid: string; ch: string }>();
        if (viewResp.ok && viewResp.text) {
          const rawLayout = viewResp.text.split('appendModule')[0].trim();
          const recordLen = 155;
          const count = Math.floor(rawLayout.length / recordLen);
          for (let i = 0; i < count; i += 1) {
            const rec = rawLayout.slice(i * recordLen, (i + 1) * recordLen);
            const uid = rec.slice(0, 12).trim();
            const ch = rec.slice(12, 13).trim() || '1';
            const typeCode = rec.slice(13, 15).trim();
            const iii = rec.slice(15, 47).trim();
            if (!uid || !iii) continue;
            iiiToUidChannel.set(iii, { uid, ch });
            const chSet = layoutChannelsByUid.get(uid) ?? new Set<string>();
            chSet.add(ch);
            layoutChannelsByUid.set(uid, chSet);
            const known = meta.deviceModels.get(uid);
            registerInverter(
              known?.ecuId || view.ecuId || ecuIdHint || 'ECU',
              uid,
              known?.model || inferApSystemsModelFromTypeCode(typeCode)
            );
          }
        }

        // Parse per-channel latest power (W)
        if (powerResp.ok && powerResp.json && typeof powerResp.json === 'object') {
          const detail = safeString((powerResp.json as Record<string, unknown>).detail);
          if (detail) {
            for (const segment of detail.split('&')) {
              const slashIdx = segment.indexOf('/');
              if (slashIdx <= 0) continue;
              const iii = segment.slice(0, slashIdx).trim();
              const mapped = iiiToUidChannel.get(iii);
              if (!mapped) continue;
              const series = segment.slice(slashIdx + 1).split(',');
              let latestW: number | undefined;
              for (let i = series.length - 1; i >= 0; i -= 1) {
                const rawVal = series[i].trim();
                if (!rawVal) continue;
                const num = Number(rawVal);
                if (Number.isFinite(num)) {
                  latestW = Math.round(num);
                  break;
                }
              }
              if (latestW !== undefined) {
                powerByUidChannel.set(`${mapped.uid}::${mapped.ch}`, latestW);
              }
            }
          }
        }

        // Parse per-channel daily energy (kWh) for today
        if (energyResp.ok && energyResp.json && typeof energyResp.json === 'object') {
          const payload = energyResp.json as Record<string, unknown>;
          const detail = safeString(payload.detail);
          const timeStr = safeString(payload.time);
          const timeList = timeStr ? timeStr.split(',').map((t) => Number(t.trim())) : [];
          let todayIdx = -1;
          for (let i = 0; i < timeList.length; i += 1) {
            if (Number.isFinite(timeList[i]) && apSystemsChinaEpochToIso(timeList[i]) === dp.isoDate) {
              todayIdx = i;
              break;
            }
          }

          if (detail) {
            for (const segment of detail.split('&')) {
              const slashIdx = segment.indexOf('/');
              if (slashIdx <= 0) continue;
              const iii = segment.slice(0, slashIdx).trim();
              const mapped = iiiToUidChannel.get(iii);
              if (!mapped) continue;
              const vals = segment.slice(slashIdx + 1).split(',');
              const chosenRaw =
                todayIdx >= 0 && todayIdx < vals.length
                  ? vals[todayIdx]
                  : vals[vals.length - 1];
              const kwh = round2(safeNumber(chosenRaw, 0));
              energyByUidChannel.set(`${mapped.uid}::${mapped.ch}`, kwh);
            }
          }
        }
      })
    );

    const ecuEntries: Record<string, unknown>[] = Array.from(
      ecuInverterMap.entries()
    ).map(([eid, invMap]) => ({
      eid,
      inverter: Array.from(invMap.values()),
    }));

    if (ecuEntries.length === 0) {
      return {
        ok: false,
        brand: 'apsystems',
        architectureType: 'microinverter',
        summaryText: '',
        devices: [],
        fetchedAt,
        message:
          'Nenhum microinversor encontrado na visualização de módulos desta usina no portal APsystems EMA.',
      };
    }

    const summaryToday = monthSummary.map.get(dp.isoDate) ?? 0;
    const summaryMonth = monthSummary.totalKwh;

    return buildApSystemsArchitectureResult({
      ecuEntries,
      energyByUidChannel,
      powerByUidChannel,
      layoutChannelsByUid,
      summaryToday,
      summaryMonth,
      summaryLifetime,
      sourceLabel: 'portal APsystems EMA (login direto · sem limite de créditos)',
      fetchedAt,
    });
  } catch (err) {
    return {
      ok: false,
      brand: 'apsystems',
      architectureType: 'microinverter',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar microinversores no portal APsystems EMA.',
    };
  }
}

async function fetchApSystemsArchitecture(
  sid: string,
  ecuIdHint: string | undefined,
  fetchedAt: string
): Promise<PlantArchitectureResult> {
  // Prefer direct EMA portal login (zero OpenAPI credits!) whenever configured
  const directLogin = await getResolvedPortalLogin('apsystems');
  if (directLogin?.username && directLogin?.password) {
    return fetchApSystemsWebArchitecture(sid, ecuIdHint, fetchedAt);
  }

  const appId = getEnv('APSYSTEMS_APP_ID');
  const appSecret = getEnv('APSYSTEMS_APP_SECRET');
  if (!appId || !appSecret) {
    return {
      ok: false,
      brand: 'apsystems',
      architectureType: 'microinverter',
      summaryText: '',
      devices: [],
      fetchedAt,
      message: 'APsystems não configurada no servidor.',
    };
  }

  const dp = getBrazilDateParts();

  try {
    const [invResp, summaryResp] = await Promise.all([
      fetchJsonWithTimeout(
        `${APSYSTEMS_BASE_URL}/installer/api/v2/systems/inverters/${encodeURIComponent(sid)}`,
        {
          method: 'GET',
          headers: buildApSystemsHeaders(sid, 'GET', appId, appSecret),
        }
      ),
      fetchJsonWithTimeout(
        `${APSYSTEMS_BASE_URL}/installer/api/v2/systems/summary/${encodeURIComponent(sid)}`,
        {
          method: 'GET',
          headers: buildApSystemsHeaders(sid, 'GET', appId, appSecret),
        }
      ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
    ]);

    const code = safeNumber(invResp.data.code, -1);
    if (invResp.status >= 400 || code !== 0) {
      return {
        ok: false,
        brand: 'apsystems',
        architectureType: 'microinverter',
        summaryText: '',
        devices: [],
        fetchedAt,
        message:
          code === 2005
            ? 'Limite mensal de créditos da APsystems OpenAPI atingido (código 2005). Ative o login direto por Usuário e Senha em Monitoramento → Integrações para listar os microinversores sem limite.'
            : `APsystems OpenAPI retornou código ${code} ao listar microinversores.`,
      };
    }

    const ecuEntries = Array.isArray(invResp.data.data)
      ? (invResp.data.data as Record<string, unknown>[])
      : [];

    // Per ECU (max 4 ECUs to protect quota), fetch batch per-channel energy & latest power in 1-2 calls
    const energyByUidChannel = new Map<string, number>();
    const powerByUidChannel = new Map<string, number>();

    await Promise.all(
      ecuEntries.slice(0, 4).map(async (ecu) => {
        const rawEid = safeString(ecu.eid);
        if (!rawEid) return;
        const queryEid = rawEid.includes('-') ? rawEid.split('-').pop() || rawEid : rawEid;

        const [energyResp, powerResp] = await Promise.all([
          fetchJsonWithTimeout(
            `${APSYSTEMS_BASE_URL}/installer/api/v2/systems/${encodeURIComponent(
              sid
            )}/devices/inverter/batch/energy/${encodeURIComponent(
              queryEid
            )}?energy_level=energy&date_range=${encodeURIComponent(dp.isoDate)}`,
            {
              method: 'GET',
              headers: buildApSystemsHeaders(queryEid, 'GET', appId, appSecret),
            }
          ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
          fetchJsonWithTimeout(
            `${APSYSTEMS_BASE_URL}/installer/api/v2/systems/${encodeURIComponent(
              sid
            )}/devices/inverter/batch/energy/${encodeURIComponent(
              queryEid
            )}?energy_level=power&date_range=${encodeURIComponent(dp.isoDate)}`,
            {
              method: 'GET',
              headers: buildApSystemsHeaders(queryEid, 'GET', appId, appSecret),
            }
          ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
        ]);

        if (
          energyResp.status < 400 &&
          safeNumber(energyResp.data.code, -1) === 0 &&
          energyResp.data.data &&
          typeof energyResp.data.data === 'object'
        ) {
          const payload = energyResp.data.data as Record<string, unknown>;
          const list = Array.isArray(payload.energy) ? payload.energy : [];
          for (const entry of list) {
            const str = safeString(entry);
            // Format: "701000001234-1-1.24"
            const parts = str.split('-');
            if (parts.length >= 3) {
              const kwh = safeNumber(parts.pop(), 0);
              const ch = parts.pop() || '1';
              const uid = parts.join('-');
              energyByUidChannel.set(`${uid}::${ch}`, round2(kwh));
            }
          }
        }

        if (
          powerResp.status < 400 &&
          safeNumber(powerResp.data.code, -1) === 0 &&
          powerResp.data.data &&
          typeof powerResp.data.data === 'object'
        ) {
          const payload = powerResp.data.data as Record<string, unknown>;
          const powerMap =
            payload.power && typeof payload.power === 'object'
              ? (payload.power as Record<string, unknown>)
              : {};
          for (const [uidCh, series] of Object.entries(powerMap)) {
            const parts = uidCh.split('-');
            if (parts.length < 2 || !Array.isArray(series)) continue;
            const ch = parts.pop() || '1';
            const uid = parts.join('-');
            // Find the latest non-empty reading
            let latestW = 0;
            for (let i = series.length - 1; i >= 0; i -= 1) {
              const v = Number(series[i]);
              if (Number.isFinite(v)) {
                latestW = Math.round(v);
                break;
              }
            }
            powerByUidChannel.set(`${uid}::${ch}`, latestW);
          }
        }
      })
    );

    const summaryData =
      summaryResp.status < 400 &&
      safeNumber(summaryResp.data.code, -1) === 0 &&
      summaryResp.data.data &&
      typeof summaryResp.data.data === 'object'
        ? (summaryResp.data.data as Record<string, unknown>)
        : {};

    return buildApSystemsArchitectureResult({
      ecuEntries,
      energyByUidChannel,
      powerByUidChannel,
      summaryToday: safeNumber(summaryData.today, 0),
      summaryMonth: safeNumber(summaryData.month, 0),
      summaryLifetime: safeNumber(summaryData.lifetime, 0),
      sourceLabel: 'APsystems OpenAPI v2',
      fetchedAt,
    });
  } catch (err) {
    return {
      ok: false,
      brand: 'apsystems',
      architectureType: 'microinverter',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar microinversores na APsystems.',
    };
  }
}

function buildApSystemsArchitectureResult(input: {
  ecuEntries: Record<string, unknown>[];
  energyByUidChannel: Map<string, number>;
  powerByUidChannel: Map<string, number>;
  layoutChannelsByUid?: Map<string, Set<string>>;
  summaryToday: number;
  summaryMonth: number;
  summaryLifetime: number;
  sourceLabel: string;
  fetchedAt: string;
}): PlantArchitectureResult {
  const {
    ecuEntries,
    energyByUidChannel,
    powerByUidChannel,
    layoutChannelsByUid,
    summaryToday,
    summaryMonth,
    summaryLifetime,
    sourceLabel,
    fetchedAt,
  } = input;

  const inferApSystemsTopology = (
    model: string
  ): { channels: number; panelsPerChannel: number } => {
    const m = model.toUpperCase();
    // DS3D connects 2 panels in series per MPPT channel (2 channels x 2 = 4 panels)
    if (m.includes('DS3D')) return { channels: 2, panelsPerChannel: 2 };
    // QT2D connects 2 panels in series per MPPT channel (4 channels x 2 = 8 panels)
    if (m.includes('QT2D')) return { channels: 4, panelsPerChannel: 2 };
    if (m.includes('QT2') || m.includes('QS1') || m.includes('YC1000')) {
      return { channels: 4, panelsPerChannel: 1 };
    }
    if (
      m.includes('DS3') ||
      m.includes('YC600') ||
      m.includes('YC500') ||
      m.includes('EZ1')
    ) {
      return { channels: 2, panelsPerChannel: 1 };
    }
    return { channels: 2, panelsPerChannel: 1 };
  };

  const devices: DeviceArchitectureNode[] = [];
  const perPanelEnergies: number[] = [];
  const perPanelPowers: number[] = [];
  const uidHasTelemetry = new Set<string>();
  let totalPanels = 0;
  let hasSeriesPairedPanels = false;

  // First pass: build expanded panel entries (normalized to per-panel energy/power)
  for (const ecu of ecuEntries) {
    const eid = safeString(ecu.eid, 'ECU');
    const inverters = Array.isArray(ecu.inverter)
      ? (ecu.inverter as Record<string, unknown>[])
      : [];

    for (const inv of inverters) {
      const uid = safeString(inv.uid);
      if (!uid) continue;
      const model = safeString(inv.type, 'Microinversor');
      const topology = inferApSystemsTopology(model);
      if (topology.panelsPerChannel > 1) {
        hasSeriesPairedPanels = true;
      }

      // Collect physically installed channels:
      // 1. Prefer exact channels present in EMA's official module layout (never invent empty ports!)
      // 2. Otherwise (OpenAPI v2), use the channels returned by batch telemetry; only pad 1..N when empty.
      const discoveredChannels = new Set<string>();
      for (const key of energyByUidChannel.keys()) {
        if (key.startsWith(`${uid}::`)) {
          discoveredChannels.add(key.split('::')[1]);
          uidHasTelemetry.add(uid);
        }
      }
      for (const key of powerByUidChannel.keys()) {
        if (key.startsWith(`${uid}::`)) {
          discoveredChannels.add(key.split('::')[1]);
          uidHasTelemetry.add(uid);
        }
      }

      const layoutChs = layoutChannelsByUid?.get(uid);
      let activeChannelSet: Set<string>;
      if (layoutChs && layoutChs.size > 0) {
        activeChannelSet = new Set(layoutChs);
      } else if (discoveredChannels.size > 0) {
        // OpenAPI v2: only keep channels reported by the API, and if sibling channels are generating,
        // avoid creating phantom unused ports that never appeared in telemetry.
        activeChannelSet = new Set(discoveredChannels);
      } else {
        activeChannelSet = new Set<string>();
        for (let c = 1; c <= topology.channels; c += 1) {
          activeChannelSet.add(String(c));
        }
      }

      const sortedChannelNums = Array.from(activeChannelSet).sort(
        (a, b) => Number(a) - Number(b)
      );

      const channels: ModuleChannelInfo[] = [];
      let panelIdx = 1;
      for (const ch of sortedChannelNums) {
        const rawKwh = energyByUidChannel.get(`${uid}::${ch}`) ?? 0;
        const rawPowerW = powerByUidChannel.get(`${uid}::${ch}`);
        const splitCount = topology.panelsPerChannel;
        const panelKwh = round2(rawKwh / splitCount);
        const panelPowerW =
          rawPowerW !== undefined ? Math.round(rawPowerW / splitCount) : undefined;

        for (let s = 0; s < splitCount; s += 1) {
          if (panelKwh > 0.05) perPanelEnergies.push(panelKwh);
          if (panelPowerW !== undefined && panelPowerW > 20) {
            perPanelPowers.push(panelPowerW);
          }
          channels.push({
            channel: `Placa ${panelIdx}`,
            sublabel:
              splitCount > 1 ? `CH${ch} · par em série` : `Canal CH${ch}`,
            todayKwh: panelKwh,
            powerW: panelPowerW,
            status: 'online',
          });
          panelIdx += 1;
        }
      }

      totalPanels += channels.length;
      devices.push({
        id: uid,
        name: `Microinversor ${model}`,
        model,
        role: 'microinverter',
        parentId: eid,
        status: 'online',
        channels,
      });
    }
  }

  // Second pass: evaluate panel health using per-panel medians (comparable across DS3D & QS1A)
  perPanelEnergies.sort((a, b) => a - b);
  perPanelPowers.sort((a, b) => a - b);
  const medianKwh =
    perPanelEnergies.length > 0
      ? perPanelEnergies[Math.floor(perPanelEnergies.length / 2)]
      : 0;
  const medianPowerW =
    perPanelPowers.length > 0
      ? perPanelPowers[Math.floor(perPanelPowers.length / 2)]
      : 0;

  for (const dev of devices) {
    const hasTelemetry = uidHasTelemetry.has(dev.id);
    for (const ch of dev.channels) {
      const kwh = ch.todayKwh ?? 0;
      const pW = ch.powerW ?? 0;
      if (!hasTelemetry) {
        ch.status = 'offline';
      } else if (
        (medianKwh > 0.15 || medianPowerW > 30) &&
        kwh === 0 &&
        pW === 0
      ) {
        ch.status = 'offline';
      } else if (
        medianKwh > 0.15 &&
        kwh < medianKwh * 0.45 &&
        (medianPowerW <= 30 || pW < medianPowerW * 0.45)
      ) {
        ch.status = 'warning';
      } else {
        ch.status = 'online';
      }
    }

    const hasOffline = dev.channels.some((c) => c.status === 'offline');
    const allOffline =
      dev.channels.length > 0 &&
      dev.channels.every((c) => c.status === 'offline');
    const hasWarning = dev.channels.some((c) => c.status === 'warning');
    dev.status = allOffline
      ? 'offline'
      : hasOffline || hasWarning
        ? 'warning'
        : 'online';
  }

  let totalPowerW = 0;
  let sumPanelTodayKwh = 0;
  for (const dev of devices) {
    for (const ch of dev.channels) {
      if (typeof ch.powerW === 'number' && ch.powerW > 0) {
        totalPowerW += ch.powerW;
      }
      if (typeof ch.todayKwh === 'number' && ch.todayKwh > 0) {
        sumPanelTodayKwh += ch.todayKwh;
      }
    }
  }

  const liveMetrics: PlantLiveMetrics = {
    currentPowerKw: Number((totalPowerW / 1000).toFixed(3)),
    todayEnergyKwh: Number(
      (summaryToday > 0 ? summaryToday : sumPanelTodayKwh).toFixed(3)
    ),
    monthEnergyKwh:
      summaryMonth > 0 ? Number(summaryMonth.toFixed(3)) : undefined,
    totalEnergyMwh:
      summaryLifetime > 0
        ? Number((summaryLifetime / 1000).toFixed(4))
        : undefined,
  };

  return {
    ok: true,
    brand: 'apsystems',
    architectureType: 'microinverter',
    summaryText: `${ecuEntries.length} ECU · ${devices.length} microinversor(es) · ${totalPanels} placa(s) monitorada(s)`,
    note: hasSeriesPairedPanels
      ? `Telemetria real por placa via ${sourceLabel}. Nos modelos DS3D/QT2D, cada canal MPPT opera com 2 placas em série (valores divididos igualmente como no portal EMA).`
      : `Telemetria real por placa via ${sourceLabel}.`,
    devices,
    liveMetrics,
    fetchedAt,
  };
}

// ===========================================================================
// 2. FOXESS CLOUD OPENAPI — HISTORY & MPPT STRINGS
// ===========================================================================
async function resolveFoxEssDeviceSns(
  stationId: string,
  fallbackSn?: string
): Promise<Array<{ deviceSN: string; model: string; status: number }>> {
  const apiKey = getEnv('FOXESS_API_KEY');
  if (!apiKey) return [];

  const devicePath = '/op/v0/device/list';
  try {
    const resp = await fetchJsonWithTimeout(`${FOXESS_BASE_URL}${devicePath}`, {
      method: 'POST',
      headers: buildFoxEssHeaders(devicePath, apiKey),
      body: JSON.stringify({ currentPage: 1, pageSize: 100 }),
    });
    const result = (resp.data.result as Record<string, unknown>) ?? {};
    const list =
      resp.status < 400 &&
      safeNumber(resp.data.errno, -1) === 0 &&
      Array.isArray(result.data)
        ? (result.data as Record<string, unknown>[])
        : [];
    const matched = list
      .filter((d) => safeString(d.stationID) === stationId)
      .map((d) => ({
        deviceSN: safeString(d.deviceSN),
        model: safeString(d.deviceType || d.productType, 'Inversor FoxESS'),
        status: safeNumber(d.status, 1),
      }))
      .filter((d) => Boolean(d.deviceSN));

    if (matched.length > 0) return matched;
  } catch {
    // Fallback below
  }

  return fallbackSn
    ? [{ deviceSN: fallbackSn, model: 'Inversor FoxESS', status: 1 }]
    : [];
}

async function fetchFoxEssHistory(
  stationId: string,
  fallbackSn: string | undefined,
  period: HistoryPeriod,
  dateInput: string | undefined,
  fetchedAt: string
): Promise<PlantHistoryResult> {
  const apiKey = getEnv('FOXESS_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      brand: 'foxess',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'FoxESS OpenAPI',
      dateLabel: '',
      fetchedAt,
      message: 'FoxESS não configurada no servidor.',
    };
  }

  const dp = getBrazilDateParts(dateInput);
  const devices = await resolveFoxEssDeviceSns(stationId, fallbackSn);
  if (devices.length === 0) {
    return {
      ok: false,
      brand: 'foxess',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'FoxESS OpenAPI',
      dateLabel: dp.brDate,
      fetchedAt,
      message: 'Nenhum inversor FoxESS encontrado para esta usina.',
    };
  }

  const queryReport = async (
    sn: string,
    dimension: 'month' | 'year',
    year: number,
    month?: number
  ): Promise<number[]> => {
    const reportPath = '/op/v0/device/report/query';
    const body: Record<string, unknown> = {
      sn,
      year,
      dimension,
      variables: ['generation'],
    };
    if (dimension === 'month' && month) {
      body.month = month;
    }
    const resp = await fetchJsonWithTimeout(`${FOXESS_BASE_URL}${reportPath}`, {
      method: 'POST',
      headers: buildFoxEssHeaders(reportPath, apiKey),
      body: JSON.stringify(body),
    });
    if (resp.status >= 400 || safeNumber(resp.data.errno, -1) !== 0) {
      throw new Error(
        `FoxESS retornou erro ${safeString(resp.data.msg, String(resp.data.errno))}`
      );
    }
    const arr = Array.isArray(resp.data.result)
      ? (resp.data.result as Record<string, unknown>[])
      : [];
    const genEntry =
      arr.find((r) => safeString(r.variable) === 'generation') ?? arr[0];
    const values = Array.isArray(genEntry?.values) ? genEntry.values : [];
    return values.map((v) => round2(safeNumber(v, 0)));
  };

  try {
    if (period === 'day') {
      const historyPath = '/op/v0/device/history/query';
      const begin = Date.parse(`${dp.isoDate}T00:00:00-03:00`);
      const end = Date.parse(`${dp.isoDate}T23:59:59-03:00`);

      const hourlySums = new Map<number, { sum: number; count: number }>();

      await Promise.all(
        devices.slice(0, 4).map(async (dev) => {
          const resp = await fetchJsonWithTimeout(
            `${FOXESS_BASE_URL}${historyPath}`,
            {
              method: 'POST',
              headers: buildFoxEssHeaders(historyPath, apiKey),
              body: JSON.stringify({
                sn: dev.deviceSN,
                variables: ['generationPower', 'pvPower'],
                begin,
                end,
              }),
            }
          );
          if (resp.status >= 400 || safeNumber(resp.data.errno, -1) !== 0) {
            return;
          }
          const resultArr = Array.isArray(resp.data.result)
            ? (resp.data.result as Record<string, unknown>[])
            : [];
          const datas = Array.isArray(resultArr[0]?.datas)
            ? (resultArr[0].datas as Record<string, unknown>[])
            : [];
          const series =
            datas.find((d) => safeString(d.variable) === 'generationPower') ??
            datas.find((d) => safeString(d.variable) === 'pvPower') ??
            datas[0];
          const unit = safeString(series?.unit).toLowerCase();
          const pts = Array.isArray(series?.data)
            ? (series.data as Record<string, unknown>[])
            : [];

          // Bucket each inverter by hour in America/Sao_Paulo
          const devHour = new Map<number, { sum: number; count: number }>();
          for (const pt of pts) {
            const rawTime = safeString(pt.time);
            const rawVal = safeNumber(pt.value, 0);
            const kw = unit === 'w' ? rawVal / 1000 : rawVal;
            const parsed = Date.parse(rawTime.replace(' ', 'T'));
            let hour = -1;
            if (Number.isFinite(parsed)) {
              const hrStr = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'America/Sao_Paulo',
                hour: '2-digit',
                hour12: false,
              }).format(new Date(parsed));
              hour = Number(hrStr);
            } else {
              const m = rawTime.match(/\b(\d{2}):\d{2}/);
              if (m) hour = Number(m[1]);
            }
            if (hour >= 0 && hour <= 23) {
              const prev = devHour.get(hour) ?? { sum: 0, count: 0 };
              prev.sum += kw;
              prev.count += 1;
              devHour.set(hour, prev);
            }
          }

          for (const [h, bucket] of devHour.entries()) {
            const avgKw = bucket.count > 0 ? bucket.sum / bucket.count : 0;
            const agg = hourlySums.get(h) ?? { sum: 0, count: 0 };
            agg.sum += avgKw;
            agg.count += 1;
            hourlySums.set(h, agg);
          }
        })
      );

      // Also fetch exact daily kWh total for this day from month report
      let exactTodayKwh: number | undefined;
      try {
        const monthTotals = await Promise.all(
          devices
            .slice(0, 4)
            .map((d) => queryReport(d.deviceSN, 'month', dp.year, dp.month))
        );
        exactTodayKwh = round2(
          monthTotals.reduce((sum, arr) => sum + (arr[dp.day - 1] ?? 0), 0)
        );
      } catch {
        // Fallback to integral of hourly average kW
      }

      const points: HistoryDataPoint[] = [];
      for (let h = 5; h <= 20; h += 1) {
        const val = round2(hourlySums.get(h)?.sum ?? 0);
        points.push({
          label: `${String(h).padStart(2, '0')}h`,
          value: val,
          sublabel: `${dp.brDate} · ${String(h).padStart(2, '0')}:00`,
        });
      }

      const { totalKwh, peakValue } = summarizePoints(points, 'kW', exactTodayKwh);
      return {
        ok: true,
        brand: 'foxess',
        period,
        unit: 'kW',
        totalKwh,
        peakValue,
        points,
        source: 'FoxESS OpenAPI',
        dateLabel: `Dia ${dp.brDate}`,
        fetchedAt,
      };
    }

    if (period === 'week') {
      const startIso = shiftIsoDate(dp.isoDate, -6);
      const startParts = getBrazilDateParts(startIso);
      const dayTotals = new Map<string, number>();

      const addMonth = async (y: number, m: number) => {
        const perDev = await Promise.all(
          devices.slice(0, 4).map((d) => queryReport(d.deviceSN, 'month', y, m))
        );
        const maxLen = Math.max(0, ...perDev.map((a) => a.length));
        const ym = `${y}-${String(m).padStart(2, '0')}`;
        for (let i = 0; i < maxLen; i += 1) {
          const sum = perDev.reduce((acc, a) => acc + (a[i] ?? 0), 0);
          dayTotals.set(`${ym}-${String(i + 1).padStart(2, '0')}`, round2(sum));
        }
      };

      await addMonth(dp.year, dp.month);
      if (startParts.yearMonth !== dp.yearMonth) {
        await addMonth(startParts.year, startParts.month).catch(() => undefined);
      }

      const points: HistoryDataPoint[] = [];
      for (let i = -6; i <= 0; i += 1) {
        const dIso = shiftIsoDate(dp.isoDate, i);
        points.push({
          label: formatWeekdayLabel(dIso),
          value: dayTotals.get(dIso) ?? 0,
          sublabel: dIso.split('-').reverse().join('/'),
        });
      }

      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'foxess',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source: 'FoxESS OpenAPI',
        dateLabel: `Últimos 7 dias (até ${dp.brDate})`,
        fetchedAt,
      };
    }

    if (period === 'month') {
      const perDev = await Promise.all(
        devices
          .slice(0, 4)
          .map((d) => queryReport(d.deviceSN, 'month', dp.year, dp.month))
      );
      const maxLen = Math.max(0, ...perDev.map((a) => a.length));
      const points: HistoryDataPoint[] = [];
      for (let i = 0; i < maxLen; i += 1) {
        const sum = round2(perDev.reduce((acc, a) => acc + (a[i] ?? 0), 0));
        points.push({
          label: String(i + 1).padStart(2, '0'),
          value: sum,
          sublabel: `${String(i + 1).padStart(2, '0')}/${String(dp.month).padStart(2, '0')}/${dp.year}`,
        });
      }

      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'foxess',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source: 'FoxESS OpenAPI',
        dateLabel: `${MONTH_NAMES[dp.month - 1]} ${dp.year}`,
        fetchedAt,
      };
    }

    // period === 'year'
    const perDev = await Promise.all(
      devices.slice(0, 4).map((d) => queryReport(d.deviceSN, 'year', dp.year))
    );
    const points: HistoryDataPoint[] = MONTH_ABBR.map((abbr, idx) => ({
      label: abbr,
      value: round2(perDev.reduce((acc, a) => acc + (a[idx] ?? 0), 0)),
      sublabel: `${MONTH_NAMES[idx]} ${dp.year}`,
    }));
    const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
    return {
      ok: true,
      brand: 'foxess',
      period,
      unit: 'kWh',
      totalKwh,
      peakValue,
      points,
      source: 'FoxESS OpenAPI',
      dateLabel: `Ano ${dp.year}`,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'foxess',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'FoxESS OpenAPI',
      dateLabel: dp.brDate,
      fetchedAt,
      message: err instanceof Error ? err.message : 'Erro ao consultar histórico FoxESS.',
    };
  }
}

async function fetchFoxEssArchitecture(
  stationId: string,
  fallbackSn: string | undefined,
  fetchedAt: string
): Promise<PlantArchitectureResult> {
  const apiKey = getEnv('FOXESS_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      brand: 'foxess',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message: 'FoxESS não configurada no servidor.',
    };
  }

  const invs = await resolveFoxEssDeviceSns(stationId, fallbackSn);
  if (invs.length === 0) {
    return {
      ok: false,
      brand: 'foxess',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message: 'Nenhum inversor FoxESS vinculado a esta usina.',
    };
  }

  const realPath = '/op/v1/device/real/query';
  const genPath = '/op/v0/device/generation';
  try {
    const targetInvs = invs.slice(0, 10);
    const [resp, ...genResps] = await Promise.all([
      fetchJsonWithTimeout(`${FOXESS_BASE_URL}${realPath}`, {
        method: 'POST',
        headers: buildFoxEssHeaders(realPath, apiKey),
        body: JSON.stringify({
          sns: targetInvs.map((d) => d.deviceSN),
        }),
      }),
      ...targetInvs.slice(0, 4).map((d) =>
        fetchJsonWithTimeout(
          `${FOXESS_BASE_URL}${genPath}?sn=${encodeURIComponent(d.deviceSN)}`,
          {
            method: 'GET',
            headers: buildFoxEssHeaders(genPath, apiKey),
          }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }))
      ),
    ]);

    const entries =
      resp.status < 400 &&
      safeNumber(resp.data.errno, -1) === 0 &&
      Array.isArray(resp.data.result)
        ? (resp.data.result as Record<string, unknown>[])
        : [];

    const bySn = new Map<string, Record<string, unknown>[]>();
    for (const entry of entries) {
      const sn = safeString(entry.deviceSN);
      if (sn && Array.isArray(entry.datas)) {
        bySn.set(sn, entry.datas as Record<string, unknown>[]);
      }
    }

    let totalChannels = 0;
    let microCount = 0;
    const offlineDeviceIds = new Set<string>();

    const devices: DeviceArchitectureNode[] = invs.map((inv) => {
      const datas = bySn.get(inv.deviceSN) ?? [];
      const vars = new Map<string, { val: number; unit: string }>();
      for (const d of datas) {
        const name = safeString(d.variable);
        if (name) {
          vars.set(name, {
            val: safeNumber(d.value, 0),
            unit: safeString(d.unit).toLowerCase(),
          });
        }
      }

      const rawInputs: Array<{
        index: number;
        voltageV?: number;
        currentA?: number;
        powerW?: number;
      }> = [];
      const activeVoltages: number[] = [];

      for (let i = 1; i <= 6; i += 1) {
        const vEntry = vars.get(`pv${i}Volt`);
        const cEntry = vars.get(`pv${i}Current`);
        const pEntry = vars.get(`pv${i}Power`);
        if (!vEntry && !cEntry && !pEntry) continue;

        const voltageV = vEntry ? round2(vEntry.val) : undefined;
        const currentA = cEntry ? round2(cEntry.val) : undefined;
        let powerW: number | undefined;
        if (pEntry) {
          powerW = Math.round(pEntry.unit === 'kw' ? pEntry.val * 1000 : pEntry.val);
        } else if (voltageV !== undefined && currentA !== undefined) {
          powerW = Math.round(voltageV * currentA);
        }
        if (voltageV !== undefined && voltageV > 5) {
          activeVoltages.push(voltageV);
        }
        rawInputs.push({ index: i, voltageV, currentA, powerW });
      }

      const isMicro = detectMicroinverterByModelOrVoltage(
        'foxess',
        inv.model,
        activeVoltages
      );
      if (isMicro) microCount += 1;

      const devStatus: ServerPlantStatus =
        inv.status === 1 ? 'online' : inv.status === 2 ? 'warning' : 'offline';
      const isOffline = devStatus === 'offline';

      const connectedInputs = filterUnconnectedPvInputs(rawInputs, { isOffline });
      const channels: ModuleChannelInfo[] = connectedInputs.map((inp) => ({
        channel: isMicro ? `Placa ${inp.index}` : `String MPPT ${inp.index}`,
        sublabel: `Entrada PV${inp.index}`,
        voltageV: inp.voltageV ?? 0,
        currentA: inp.currentA ?? 0,
        powerW: inp.powerW ?? 0,
        status: 'online',
      }));

      totalChannels += channels.length;
      if (isOffline) {
        offlineDeviceIds.add(inv.deviceSN);
      }

      return {
        id: inv.deviceSN,
        name: isMicro ? `Microinversor ${inv.model}` : inv.model,
        model: inv.model,
        role: isMicro ? 'microinverter' : 'inverter',
        status: devStatus,
        channels,
      };
    });

    evaluateChannelHealthAcrossPlant(devices, offlineDeviceIds);

    let totalCurrentKw = 0;
    for (const dev of devices) {
      const datas = bySn.get(dev.id) ?? [];
      let genKw = 0;
      let pvKw = 0;
      for (const d of datas) {
        const name = safeString(d.variable);
        const val = safeNumber(d.value, 0);
        const unit = safeString(d.unit).toLowerCase();
        const kw = unit === 'w' ? val / 1000 : val;
        if (name === 'generationPower') genKw = kw;
        else if (name === 'pvPower') pvKw = kw;
      }
      const mpptKw =
        dev.channels.reduce((acc, ch) => acc + (ch.powerW ?? 0), 0) / 1000;
      totalCurrentKw += genKw > 0 ? genKw : pvKw > 0 ? pvKw : mpptKw;
    }

    let genToday = 0;
    let genMonth = 0;
    let genCumul = 0;
    for (const g of genResps) {
      if (
        g.status < 400 &&
        safeNumber(g.data.errno, -1) === 0 &&
        g.data.result &&
        typeof g.data.result === 'object'
      ) {
        const res = g.data.result as Record<string, unknown>;
        genToday += safeNumber(res.today, 0);
        genMonth += safeNumber(res.month, 0);
        genCumul += safeNumber(res.cumulative, 0);
      }
    }

    const liveMetrics: PlantLiveMetrics = {
      currentPowerKw: round2(totalCurrentKw),
      todayEnergyKwh: genToday > 0 ? Number(genToday.toFixed(1)) : undefined,
      monthEnergyKwh: genMonth > 0 ? Math.round(genMonth) : undefined,
      totalEnergyMwh: genCumul > 0 ? round2(genCumul / 1000) : undefined,
    };

    const isMicroPlant = microCount > 0 && microCount >= devices.length / 2;

    return {
      ok: true,
      brand: 'foxess',
      architectureType: isMicroPlant ? 'microinverter' : 'string_mppt',
      summaryText: isMicroPlant
        ? `${devices.length} microinversor(es) FoxESS · ${totalChannels} placa(s) monitorada(s)`
        : `${devices.length} inversor(es) string · ${totalChannels} entrada(s) MPPT lida(s)`,
      note: isMicroPlant
        ? 'Telemetria real por placa via FoxESS OpenAPI (leitura individual de potência, tensão e corrente em cada entrada PV).'
        : 'Inversores string FoxESS monitoram por entrada MPPT (PV1, PV2...). Como as placas ficam em série na mesma string, a medição individual por placa só existe em microinversores ou otimizadores.',
      devices,
      liveMetrics,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'foxess',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        err instanceof Error ? err.message : 'Erro ao consultar strings MPPT FoxESS.',
    };
  }
}

// ===========================================================================
// 3. GROWATT OPENAPI V1 — HISTORY & MPPT STRINGS
// ===========================================================================
async function fetchGrowattHistory(
  plantId: string,
  period: HistoryPeriod,
  dateInput: string | undefined,
  fetchedAt: string
): Promise<PlantHistoryResult> {
  const token = getEnv('GROWATT_API_TOKEN');
  if (!token) {
    return {
      ok: false,
      brand: 'growatt',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'Growatt OpenAPI v1',
      dateLabel: '',
      fetchedAt,
      message: 'Growatt não configurada no servidor.',
    };
  }

  const dp = getBrazilDateParts(dateInput);
  const headers = { token, Accept: 'application/json' };

  try {
    if (period === 'day') {
      const resp = await fetchJsonWithTimeout(
        `${GROWATT_BASE_URL}/v1/plant/power?plant_id=${encodeURIComponent(
          plantId
        )}&date=${encodeURIComponent(dp.isoDate)}`,
        { method: 'GET', headers }
      );
      const errCode = safeNumber(resp.data.error_code, -1);
      if (resp.status >= 400 || errCode !== 0) {
        const msg = safeString(resp.data.error_msg, `HTTP ${resp.status}`);
        throw new Error(
          msg.toLowerCase().includes('frequently')
            ? 'Growatt limita 1 consulta a cada 5 minutos. Aguarde e tente novamente.'
            : `Growatt OpenAPI retornou erro: ${msg}`
        );
      }

      const payload = (resp.data.data as Record<string, unknown>) ?? {};
      const powers = Array.isArray(payload.powers)
        ? (payload.powers as Record<string, unknown>[])
        : [];

      const byHour = new Map<number, { sum: number; count: number }>();
      for (const p of powers) {
        const timeStr = safeString(p.time);
        const match = timeStr.match(/\b(\d{2}):\d{2}/);
        if (!match) continue;
        const hr = Number(match[1]);
        const rawW = safeNumber(p.power, 0);
        const kw = rawW > 50 ? rawW / 1000 : rawW;
        const prev = byHour.get(hr) ?? { sum: 0, count: 0 };
        prev.sum += kw;
        prev.count += 1;
        byHour.set(hr, prev);
      }

      const points: HistoryDataPoint[] = [];
      for (let h = 5; h <= 20; h += 1) {
        const b = byHour.get(h);
        const val = b && b.count > 0 ? round2(b.sum / b.count) : 0;
        points.push({
          label: `${String(h).padStart(2, '0')}h`,
          value: val,
          sublabel: `${dp.brDate} · ${String(h).padStart(2, '0')}:00`,
        });
      }

      const { totalKwh, peakValue } = summarizePoints(points, 'kW');
      return {
        ok: true,
        brand: 'growatt',
        period,
        unit: 'kW',
        totalKwh,
        peakValue,
        points,
        source: 'Growatt OpenAPI v1',
        dateLabel: `Dia ${dp.brDate}`,
        fetchedAt,
      };
    }

    const byKey = new Map<string, number>();

    if (period === 'month') {
      // Growatt OpenAPI v1 limits time_unit=day to <= 7 days per call; split month into 7-day chunks
      const daysInMonth = new Date(Date.UTC(dp.year, dp.month, 0)).getUTCDate();
      const todayParts = getBrazilDateParts();
      const maxDay =
        dp.year === todayParts.year && dp.month === todayParts.month
          ? Math.min(daysInMonth, todayParts.day)
          : daysInMonth;

      const ranges: Array<{ start: string; end: string }> = [];
      for (let d = 1; d <= maxDay; d += 7) {
        const endD = Math.min(d + 6, maxDay);
        ranges.push({
          start: `${dp.yearMonth}-${String(d).padStart(2, '0')}`,
          end: `${dp.yearMonth}-${String(endD).padStart(2, '0')}`,
        });
      }

      const chunkResults = await Promise.all(
        ranges.map((r) =>
          fetchJsonWithTimeout(
            `${GROWATT_BASE_URL}/v1/plant/energy?plant_id=${encodeURIComponent(
              plantId
            )}&start_date=${encodeURIComponent(r.start)}&end_date=${encodeURIComponent(
              r.end
            )}&time_unit=day&page=1&perpage=20`,
            { method: 'GET', headers }
          )
        )
      );

      let hadSuccess = false;
      let firstError = '';
      for (const resp of chunkResults) {
        const errCode = safeNumber(resp.data.error_code, -1);
        if (resp.status >= 400 || errCode !== 0) {
          if (!firstError) {
            firstError = safeString(resp.data.error_msg, `HTTP ${resp.status}`);
          }
          continue;
        }
        hadSuccess = true;
        const payload = (resp.data.data as Record<string, unknown>) ?? {};
        const energys = Array.isArray(payload.energys)
          ? (payload.energys as Record<string, unknown>[])
          : [];
        for (const item of energys) {
          const key = safeString(item.date);
          if (key) {
            byKey.set(key, round2(safeNumber(item.energy, 0)));
          }
        }
      }

      if (!hadSuccess && firstError) {
        throw new Error(
          firstError.toLowerCase().includes('frequently')
            ? 'Growatt limita 1 consulta a cada 5 minutos. Aguarde e tente novamente.'
            : `Growatt OpenAPI retornou erro: ${firstError}`
        );
      }
    } else {
      const startDate =
        period === 'week'
          ? shiftIsoDate(dp.isoDate, -6)
          : `${dp.yearStr}-01-01`;
      const endDate =
        period === 'year' ? `${dp.yearStr}-12-31` : dp.isoDate;
      const timeUnit = period === 'year' ? 'month' : 'day';

      const resp = await fetchJsonWithTimeout(
        `${GROWATT_BASE_URL}/v1/plant/energy?plant_id=${encodeURIComponent(
          plantId
        )}&start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(
          endDate
        )}&time_unit=${timeUnit}&page=1&perpage=50`,
        { method: 'GET', headers }
      );
      const errCode = safeNumber(resp.data.error_code, -1);
      if (resp.status >= 400 || errCode !== 0) {
        const msg = safeString(resp.data.error_msg, `HTTP ${resp.status}`);
        throw new Error(
          msg.toLowerCase().includes('frequently')
            ? 'Growatt limita 1 consulta a cada 5 minutos. Aguarde e tente novamente.'
            : `Growatt OpenAPI retornou erro: ${msg}`
        );
      }

      const payload = (resp.data.data as Record<string, unknown>) ?? {};
      const energys = Array.isArray(payload.energys)
        ? (payload.energys as Record<string, unknown>[])
        : [];

      for (const item of energys) {
        const key = safeString(item.date);
        if (key) {
          byKey.set(key, round2(safeNumber(item.energy, 0)));
        }
      }
    }

    let points: HistoryDataPoint[] = [];
    let dateLabel = '';

    if (period === 'week') {
      for (let i = -6; i <= 0; i += 1) {
        const dIso = shiftIsoDate(dp.isoDate, i);
        points.push({
          label: formatWeekdayLabel(dIso),
          value: byKey.get(dIso) ?? 0,
          sublabel: dIso.split('-').reverse().join('/'),
        });
      }
      dateLabel = `Últimos 7 dias (até ${dp.brDate})`;
    } else if (period === 'month') {
      const daysInMonth = new Date(Date.UTC(dp.year, dp.month, 0)).getUTCDate();
      for (let d = 1; d <= daysInMonth; d += 1) {
        const dd = String(d).padStart(2, '0');
        const dIso = `${dp.yearMonth}-${dd}`;
        points.push({
          label: dd,
          value: byKey.get(dIso) ?? 0,
          sublabel: `${dd}/${String(dp.month).padStart(2, '0')}/${dp.year}`,
        });
      }
      dateLabel = `${MONTH_NAMES[dp.month - 1]} ${dp.year}`;
    } else {
      points = MONTH_ABBR.map((abbr, idx) => {
        const ym = `${dp.yearStr}-${String(idx + 1).padStart(2, '0')}`;
        return {
          label: abbr,
          value: byKey.get(ym) ?? byKey.get(`${ym}-01`) ?? 0,
          sublabel: `${MONTH_NAMES[idx]} ${dp.year}`,
        };
      });
      dateLabel = `Ano ${dp.year}`;
    }

    const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
    return {
      ok: true,
      brand: 'growatt',
      period,
      unit: 'kWh',
      totalKwh,
      peakValue,
      points,
      source: 'Growatt OpenAPI v1',
      dateLabel,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'growatt',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'Growatt OpenAPI v1',
      dateLabel: dp.brDate,
      fetchedAt,
      message: err instanceof Error ? err.message : 'Erro ao consultar histórico Growatt.',
    };
  }
}

async function fetchGrowattArchitecture(
  plantId: string,
  fetchedAt: string
): Promise<PlantArchitectureResult> {
  const token = getEnv('GROWATT_API_TOKEN');
  if (!token) {
    return {
      ok: false,
      brand: 'growatt',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message: 'Growatt não configurada no servidor.',
    };
  }

  const headers = { token, Accept: 'application/json' };
  try {
    const listResp = await fetchJsonWithTimeout(
      `${GROWATT_BASE_URL}/v1/device/list?plant_id=${encodeURIComponent(
        plantId
      )}&page=1&perpage=20`,
      { method: 'GET', headers }
    );
    const errCode = safeNumber(listResp.data.error_code, -1);
    if (listResp.status >= 400 || errCode !== 0) {
      const msg = safeString(listResp.data.error_msg, `HTTP ${listResp.status}`);
      return {
        ok: false,
        brand: 'growatt',
        architectureType: 'string_mppt',
        summaryText: '',
        devices: [],
        fetchedAt,
        message: msg.toLowerCase().includes('frequently')
          ? 'Growatt limita 1 consulta a cada 5 minutos. Aguarde e tente novamente.'
          : `Growatt retornou erro ao listar inversores: ${msg}`,
      };
    }

    const payload = (listResp.data.data as Record<string, unknown>) ?? {};
    const rawDevs = Array.isArray(payload.devices)
      ? (payload.devices as Record<string, unknown>[])
      : [];

    let totalChannels = 0;
    let microCount = 0;
    const offlineDeviceIds = new Set<string>();

    const devices: DeviceArchitectureNode[] = await Promise.all(
      rawDevs.slice(0, 8).map(async (dev) => {
        const sn = safeString(dev.device_sn, 'GRW');
        const devType = safeNumber(dev.type, 1);
        const rawStatus = safeNumber(dev.status, 1);
        const model = safeString(dev.model, `Inversor Growatt (tipo ${devType})`);

        // Growatt OpenAPI v1 uses POST form-urlencoded for TLX/MIN/MAX/MIX last_data and GET for legacy inverter
        const attempts: Array<() => Promise<{ status: number; data: Record<string, unknown> }>> = [
          () =>
            fetchJsonWithTimeout(
              `${GROWATT_BASE_URL}/v1/device/min/min_last_data`,
              {
                method: 'POST',
                headers: {
                  ...headers,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: `tlx_sn=${encodeURIComponent(sn)}`,
              }
            ),
          () =>
            fetchJsonWithTimeout(
              `${GROWATT_BASE_URL}/v1/device/tlx/tlx_last_data`,
              {
                method: 'POST',
                headers: {
                  ...headers,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: `tlx_sn=${encodeURIComponent(sn)}`,
              }
            ),
          () =>
            fetchJsonWithTimeout(
              `${GROWATT_BASE_URL}/v1/device/max/max_last_data`,
              {
                method: 'POST',
                headers: {
                  ...headers,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: `max_sn=${encodeURIComponent(sn)}`,
              }
            ),
          () =>
            fetchJsonWithTimeout(
              `${GROWATT_BASE_URL}/v1/device/inverter/last_new_data?device_sn=${encodeURIComponent(
                sn
              )}`,
              { method: 'GET', headers }
            ),
          () =>
            fetchJsonWithTimeout(
              `${GROWATT_BASE_URL}/v1/device/mix/mix_last_data`,
              {
                method: 'POST',
                headers: {
                  ...headers,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: `mix_sn=${encodeURIComponent(sn)}`,
              }
            ),
        ];

        let lastData: Record<string, unknown> = {};
        for (const runAttempt of attempts) {
          const r = await runAttempt().catch(() => ({
            status: 500,
            data: {} as Record<string, unknown>,
          }));
          if (
            r.status < 400 &&
            safeNumber(r.data.error_code, -1) === 0 &&
            r.data.data &&
            typeof r.data.data === 'object'
          ) {
            const candidate = r.data.data as Record<string, unknown>;
            if (
              candidate.vpv1 !== undefined ||
              candidate.ppv1 !== undefined ||
              candidate.ipv1 !== undefined ||
              candidate.pac !== undefined
            ) {
              lastData = candidate;
              break;
            }
          }
        }

        const rawInputs: Array<{
          index: number;
          voltageV?: number;
          currentA?: number;
          powerW?: number;
        }> = [];
        const activeVoltages: number[] = [];

        for (let i = 1; i <= 6; i += 1) {
          const hasV = lastData[`vpv${i}`] !== undefined && lastData[`vpv${i}`] !== null;
          const hasC = lastData[`ipv${i}`] !== undefined && lastData[`ipv${i}`] !== null;
          const hasP = lastData[`ppv${i}`] !== undefined && lastData[`ppv${i}`] !== null;
          if (!hasV && !hasC && !hasP) continue;

          const voltageV = hasV ? round2(safeNumber(lastData[`vpv${i}`], 0)) : undefined;
          const currentA = hasC ? round2(safeNumber(lastData[`ipv${i}`], 0)) : undefined;
          const powerW = hasP
            ? Math.round(safeNumber(lastData[`ppv${i}`], 0))
            : voltageV !== undefined && currentA !== undefined
              ? Math.round(voltageV * currentA)
              : undefined;

          if (voltageV !== undefined && voltageV > 5) {
            activeVoltages.push(voltageV);
          }
          rawInputs.push({ index: i, voltageV, currentA, powerW });
        }

        const isMicro = detectMicroinverterByModelOrVoltage(
          'growatt',
          model,
          activeVoltages
        );
        if (isMicro) microCount += 1;

        const devStatus: ServerPlantStatus =
          rawStatus === 1
            ? 'online'
            : rawStatus === 2 || rawStatus === 3
              ? 'warning'
              : 'offline';
        const isOffline = devStatus === 'offline';

        const connectedInputs = filterUnconnectedPvInputs(rawInputs, { isOffline });
        const channels: ModuleChannelInfo[] = connectedInputs.map((inp) => ({
          channel: isMicro ? `Placa ${inp.index}` : `String MPPT ${inp.index}`,
          sublabel: `Entrada PV${inp.index}`,
          voltageV: inp.voltageV ?? 0,
          currentA: inp.currentA ?? 0,
          powerW: inp.powerW ?? 0,
          status: 'online',
        }));

        totalChannels += channels.length;
        if (isOffline) {
          offlineDeviceIds.add(sn);
        }

        return {
          id: sn,
          name: isMicro ? `Microinversor Growatt ${sn}` : `Growatt ${sn}`,
          model,
          role: isMicro ? 'microinverter' : 'inverter',
          parentId: safeString(dev.datalogger_sn) || undefined,
          status: devStatus,
          channels,
        };
      })
    );

    evaluateChannelHealthAcrossPlant(devices, offlineDeviceIds);

    let sumGrowattW = 0;
    for (const dev of devices) {
      for (const ch of dev.channels) {
        if (typeof ch.powerW === 'number' && ch.powerW > 0) {
          sumGrowattW += ch.powerW;
        }
      }
    }

    const liveMetrics: PlantLiveMetrics | undefined =
      sumGrowattW > 0
        ? { currentPowerKw: round2(sumGrowattW / 1000) }
        : undefined;

    const isMicroPlant = microCount > 0 && microCount >= devices.length / 2;

    return {
      ok: true,
      brand: 'growatt',
      architectureType: isMicroPlant ? 'microinverter' : 'string_mppt',
      summaryText: isMicroPlant
        ? `${devices.length} microinversor(es) Growatt · ${totalChannels} placa(s) monitorada(s)`
        : `${devices.length} inversor(es) string · ${totalChannels} entrada(s) MPPT lida(s)`,
      note: isMicroPlant
        ? 'Telemetria real por placa via Growatt OpenAPI v1 (microinversores com leitura individual por entrada PV).'
        : 'Inversores string Growatt monitoram por entrada MPPT (PV1–PV4). Como as placas ficam ligadas em série na string, a medição individual por placa só existe em microinversores ou otimizadores.',
      devices,
      liveMetrics,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'growatt',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar strings MPPT na Growatt.',
    };
  }
}

// ===========================================================================
// 4. GOODWE SEMS+ — HISTORY & MPPT STRINGS
// ===========================================================================
async function fetchGoodWeHistory(
  stationId: string,
  period: HistoryPeriod,
  dateInput: string | undefined,
  fetchedAt: string
): Promise<PlantHistoryResult> {
  const sessionRes = await getGoodWeSemsPlusSession();
  const dp = getBrazilDateParts(dateInput);

  if (!sessionRes.ok) {
    return {
      ok: false,
      brand: 'goodwe',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'GoodWe SEMS+',
      dateLabel: dp.brDate,
      fetchedAt,
      message:
        'error' in sessionRes
          ? sessionRes.error
          : 'Não foi possível autenticar no GoodWe SEMS+.',
    };
  }

  const { gatewayHost, authTokenHeader, buildXSignature } = sessionRes.session;
  const semsPlantApi = `${gatewayHost}/web/sems/sems-plant/api`;
  const semsWebHost = `${gatewayHost}/web/sems/semsportal`;

  const callSems = async (
    url: string,
    body: Record<string, unknown>
  ): Promise<{ status: number; data: Record<string, unknown> }> => {
    return fetchJsonWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        token: authTokenHeader,
        'X-Signature': buildXSignature(),
      },
      body: JSON.stringify(body),
    }).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));
  };

  const extractSeriesPairs = (
    raw: Record<string, unknown>
  ): Array<{ x: string; y: number }> => {
    const d =
      raw.data && typeof raw.data === 'object'
        ? (raw.data as Record<string, unknown>)
        : raw;

    // Shape A: { lines: [{ key, xy: [{ x, y }] }] }
    const lines = Array.isArray(d.lines)
      ? (d.lines as Record<string, unknown>[])
      : [];
    const pvLine =
      lines.find(
        (l) =>
          Array.isArray(l.xy) &&
          (l.xy as unknown[]).length > 0 &&
          /pv|gen|prod|power|solar|pac|eday|e_day/i.test(
            safeString(l.key || l.label || l.name)
          )
      ) ??
      lines.find((l) => Array.isArray(l.xy) && (l.xy as unknown[]).length > 0);
    if (Array.isArray(pvLine?.xy) && (pvLine.xy as unknown[]).length > 0) {
      return (pvLine.xy as Record<string, unknown>[]).map((pt) => ({
        x: safeString(pt.x || pt.time || pt.date),
        y: safeNumber(pt.y ?? pt.value ?? pt.power ?? pt.energy, 0),
      }));
    }

    // Shape B: SEMS+ { xAxis/timeList/dates: string[], pv/generation/power/energy/list: number[] }
    const xAxis = Array.isArray(d.xAxis)
      ? d.xAxis
      : Array.isArray(d.timeList)
        ? d.timeList
        : Array.isArray(d.dates)
          ? d.dates
          : Array.isArray(d.times)
            ? d.times
            : null;
    if (xAxis && xAxis.length > 0) {
      const ySeries =
        (Array.isArray(d.pv) && d.pv) ||
        (Array.isArray(d.pvList) && d.pvList) ||
        (Array.isArray(d.generation) && d.generation) ||
        (Array.isArray(d.power) && d.power) ||
        (Array.isArray(d.energy) && d.energy) ||
        (Array.isArray(d.eDay) && d.eDay) ||
        (Array.isArray(d.values) && d.values) ||
        null;
      if (ySeries && ySeries.length > 0) {
        return xAxis.map((x, idx) => ({
          x: safeString(x),
          y: safeNumber(ySeries[idx], 0),
        }));
      }
    }

    // Shape C: Array of objects in data / list / records / statistics / chartData
    const listCandidates = [
      raw.data,
      d.list,
      d.records,
      d.statistics,
      d.chartData,
      d.powerList,
      d.energyList,
      d.dataList,
    ];
    for (const candidate of listCandidates) {
      if (Array.isArray(candidate) && candidate.length > 0) {
        const mapped = (candidate as Record<string, unknown>[])
          .map((item) => ({
            x: safeString(
              item.x ||
                item.date ||
                item.time ||
                item.timeStr ||
                item.dateStr ||
                item.label
            ),
            y: safeNumber(
              item.pv ??
                item.generation ??
                item.eDay ??
                item.energy ??
                item.power ??
                item.pac ??
                item.y ??
                item.value,
              0
            ),
          }))
          .filter((p) => p.x.length > 0);
        if (mapped.length > 0) return mapped;
      }
    }

    return [];
  };

  try {
    if (period === 'day') {
      const candidates: Array<{ url: string; body: Record<string, unknown> }> = [
        {
          url: `${semsPlantApi}/stations/statistics`,
          body: {
            stationId,
            date: dp.isoDate,
            type: 1,
            dateType: 'DAY',
            range: 1,
          },
        },
        {
          url: `${semsPlantApi}/stations/statistics`,
          body: {
            stationId,
            date: dp.isoDate,
            dateType: 1,
          },
        },
        {
          url: `${semsWebHost}/api/v2/Charts/GetChartByPlant`,
          body: {
            id: stationId,
            date: dp.isoDate,
            range: 1,
            chartIndexId: '7',
            isDetailFull: false,
          },
        },
        {
          url: `${semsWebHost}/api/v2/Charts/GetChartByPlant`,
          body: {
            id: stationId,
            date: dp.isoDate,
            range: 1,
            chartIndexId: '1',
            isDetailFull: false,
          },
        },
      ];

      for (const c of candidates) {
        const resp = await callSems(c.url, c.body);
        const code = safeString(resp.data.code);
        if (resp.status >= 400 || (code !== '00000' && code !== '0' && code !== '200')) {
          continue;
        }
        const pairs = extractSeriesPairs(resp.data);
        if (pairs.length > 0) {
          const byHour = new Map<number, { sum: number; count: number }>();
          for (const item of pairs) {
            const m = item.x.match(/(\d{1,2}):\d{2}/);
            const hr = m ? Number(m[1]) : Number(item.x);
            if (!Number.isFinite(hr) || hr < 0 || hr > 23) continue;
            const kw = item.y > 100 ? item.y / 1000 : item.y;
            const prev = byHour.get(hr) ?? { sum: 0, count: 0 };
            prev.sum += kw;
            prev.count += 1;
            byHour.set(hr, prev);
          }

          if (byHour.size > 0) {
            const points: HistoryDataPoint[] = [];
            for (let h = 5; h <= 20; h += 1) {
              const b = byHour.get(h);
              points.push({
                label: `${String(h).padStart(2, '0')}h`,
                value: b && b.count > 0 ? round2(b.sum / b.count) : 0,
                sublabel: `${dp.brDate} · ${String(h).padStart(2, '0')}:00`,
              });
            }
            const { totalKwh, peakValue } = summarizePoints(points, 'kW');
            return {
              ok: true,
              brand: 'goodwe',
              period,
              unit: 'kW',
              totalKwh,
              peakValue,
              points,
              source: 'GoodWe SEMS+',
              dateLabel: `Dia ${dp.brDate}`,
              fetchedAt,
            };
          }
        }
      }
    } else {
      const range = period === 'year' ? 3 : 2;
      const dateStr = period === 'year' ? dp.yearStr : dp.yearMonth;
      const dateTypeText = period === 'year' ? 'YEAR' : 'MONTH';

      const candidates: Array<{ url: string; body: Record<string, unknown> }> = [
        {
          url: `${semsPlantApi}/stations/statistics`,
          body: {
            stationId,
            date: dateStr,
            type: range,
            dateType: dateTypeText,
            range,
          },
        },
        {
          url: `${semsPlantApi}/stations/statistics`,
          body: {
            stationId,
            date: dp.isoDate,
            dateType: range,
          },
        },
        {
          url: `${semsWebHost}/api/v2/Charts/GetChartByPlant`,
          body: {
            id: stationId,
            date: dp.isoDate,
            range,
            chartIndexId: '7',
            isDetailFull: false,
          },
        },
        {
          url: `${semsWebHost}/api/v2/Charts/GetChartByPlant`,
          body: {
            id: stationId,
            date: dp.isoDate,
            range,
            chartIndexId: '3',
            isDetailFull: false,
          },
        },
      ];

      for (const c of candidates) {
        const resp = await callSems(c.url, c.body);
        const code = safeString(resp.data.code);
        if (resp.status >= 400 || (code !== '00000' && code !== '0' && code !== '200')) {
          continue;
        }
        const pairs = extractSeriesPairs(resp.data);
        if (pairs.length > 0) {
          const valMap = new Map<string, number>();
          for (const pt of pairs) {
            const x = pt.x;
            const y = round2(pt.y);
            if (x) {
              valMap.set(x, y);
              const slash = x.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
              if (slash) {
                valMap.set(`${slash[3]}-${slash[1]}-${slash[2]}`, y);
                valMap.set(`${slash[3]}-${slash[2]}-${slash[1]}`, y);
              }
              const ymSlash = x.match(/^(\d{2})\/(\d{4})$/);
              if (ymSlash) {
                valMap.set(`${ymSlash[2]}-${ymSlash[1]}`, y);
              }
            }
          }

          let points: HistoryDataPoint[] = [];
          let dateLabel = '';
          if (period === 'week') {
            for (let i = -6; i <= 0; i += 1) {
              const dIso = shiftIsoDate(dp.isoDate, i);
              const dayNum = String(Number(dIso.slice(-2)));
              const dd = dIso.slice(-2);
              points.push({
                label: formatWeekdayLabel(dIso),
                value: valMap.get(dIso) ?? valMap.get(dd) ?? valMap.get(dayNum) ?? 0,
                sublabel: dIso.split('-').reverse().join('/'),
              });
            }
            dateLabel = `Últimos 7 dias (até ${dp.brDate})`;
          } else if (period === 'month') {
            const daysInMonth = new Date(Date.UTC(dp.year, dp.month, 0)).getUTCDate();
            for (let day = 1; day <= daysInMonth; day += 1) {
              const dd = String(day).padStart(2, '0');
              const dIso = `${dp.yearMonth}-${dd}`;
              points.push({
                label: dd,
                value: valMap.get(dIso) ?? valMap.get(dd) ?? valMap.get(String(day)) ?? 0,
                sublabel: `${dd}/${String(dp.month).padStart(2, '0')}/${dp.year}`,
              });
            }
            dateLabel = `${MONTH_NAMES[dp.month - 1]} ${dp.year}`;
          } else {
            points = MONTH_ABBR.map((abbr, idx) => {
              const mNum = String(idx + 1);
              const mm = mNum.padStart(2, '0');
              const ym = `${dp.yearStr}-${mm}`;
              return {
                label: abbr,
                value: valMap.get(ym) ?? valMap.get(mm) ?? valMap.get(mNum) ?? 0,
                sublabel: `${MONTH_NAMES[idx]} ${dp.year}`,
              };
            });
            dateLabel = `Ano ${dp.year}`;
          }

          const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
          return {
            ok: true,
            brand: 'goodwe',
            period,
            unit: 'kWh',
            totalKwh,
            peakValue,
            points,
            source: 'GoodWe SEMS+',
            dateLabel,
            fetchedAt,
          };
        }
      }
    }

    return {
      ok: false,
      brand: 'goodwe',
      period,
      unit: period === 'day' ? 'kW' : 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'GoodWe SEMS+',
      dateLabel: dp.brDate,
      fetchedAt,
      message:
        'A GoodWe SEMS+ não retornou série histórica detalhada para este período nesta usina.',
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'goodwe',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'GoodWe SEMS+',
      dateLabel: dp.brDate,
      fetchedAt,
      message:
        err instanceof Error ? err.message : 'Erro ao consultar histórico GoodWe SEMS+.',
    };
  }
}

async function fetchGoodWeArchitecture(
  stationId: string,
  fetchedAt: string
): Promise<PlantArchitectureResult> {
  const sessionRes = await getGoodWeSemsPlusSession();
  if (!sessionRes.ok) {
    return {
      ok: false,
      brand: 'goodwe',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        'error' in sessionRes
          ? sessionRes.error
          : 'Não foi possível autenticar no GoodWe SEMS+.',
    };
  }

  const { gatewayHost, authTokenHeader, buildXSignature } = sessionRes.session;
  const semsPlantApi = `${gatewayHost}/web/sems/sems-plant/api`;
  const semsWebHost = `${gatewayHost}/web/sems/semsportal`;

  const makeHeaders = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    token: authTokenHeader,
    'X-Signature': buildXSignature(),
  });

  try {
    // 1. Query SEMS+ device list endpoints + direct US/global SEMS monitor detail in parallel
    const [
      semsPageResp,
      semsDevicesPageResp,
      semsByTypeResp,
      v3UsResp,
      v2DetailResp,
      v3DetailResp,
    ] = await Promise.all([
      fetchJsonWithTimeout(`${semsPlantApi}/web/device/station/page`, {
        method: 'POST',
        headers: makeHeaders(),
        body: JSON.stringify({
          stationId,
          current: 1,
          size: 20,
          pageNum: 1,
          pageSize: 20,
        }),
      }).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
      fetchJsonWithTimeout(`${semsPlantApi}/devices/page`, {
        method: 'POST',
        headers: makeHeaders(),
        body: JSON.stringify({
          stationId,
          current: 1,
          size: 20,
        }),
      }).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
      fetchJsonWithTimeout(
        `${semsPlantApi}/web/device/station/getDevicesByType?stationId=${encodeURIComponent(
          stationId
        )}`,
        { method: 'GET', headers: makeHeaders() }
      ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
      fetchJsonWithTimeout(
        `https://us.semsportal.com/api/v3/PowerStation/GetMonitorDetailByPowerstationId`,
        {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify({ powerStationId: stationId }),
        }
      ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
      fetchJsonWithTimeout(
        `${semsWebHost}/api/v2/PowerStation/GetMonitorDetailByPowerstationId`,
        {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify({ powerStationId: stationId }),
        }
      ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
      fetchJsonWithTimeout(
        `${semsWebHost}/api/v3/PowerStation/GetMonitorDetailByPowerstationId`,
        {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify({ powerStationId: stationId }),
        }
      ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
    ]);

    const extractInverters = (
      resp: { data: Record<string, unknown> }
    ): Record<string, unknown>[] => {
      const d =
        resp.data.data && typeof resp.data.data === 'object'
          ? (resp.data.data as Record<string, unknown>)
          : {};
      if (Array.isArray(d.inverter) && d.inverter.length > 0) {
        return d.inverter as Record<string, unknown>[];
      }
      return [];
    };

    const legacyInverters =
      extractInverters(v3UsResp).length > 0
        ? extractInverters(v3UsResp)
        : extractInverters(v2DetailResp).length > 0
          ? extractInverters(v2DetailResp)
          : extractInverters(v3DetailResp);

    if (legacyInverters.length > 0) {
      let totalStrings = 0;
      let microCount = 0;
      const offlineIds = new Set<string>();

      const devices: DeviceArchitectureNode[] = legacyInverters.map((inv, idx) => {
        const sn = safeString(inv.sn || inv.inverterSn, `GW-${idx + 1}`);
        const model = safeString(
          inv.name || inv.model_type || inv.model,
          'Inversor GoodWe'
        );
        const statusNum = safeNumber(inv.status, 1);
        const dObj =
          inv.d && typeof inv.d === 'object'
            ? (inv.d as Record<string, unknown>)
            : {};
        const dict =
          inv.dict && typeof inv.dict === 'object'
            ? (inv.dict as Record<string, unknown>)
            : {};
        const left = Array.isArray(dict.left)
          ? (dict.left as Record<string, unknown>[])
          : [];

        const rawInputs: Array<{
          index: number;
          voltageV?: number;
          currentA?: number;
          powerW?: number;
        }> = [];
        const activeVoltages: number[] = [];

        for (let i = 1; i <= 4; i += 1) {
          let voltageV: number | undefined;
          let currentA: number | undefined;
          const rawV = dObj[`vpv${i}`];
          const rawI = dObj[`ipv${i}`];
          if (rawV !== undefined || rawI !== undefined) {
            voltageV = round2(safeNumber(rawV, 0));
            currentA = round2(safeNumber(rawI, 0));
          } else {
            const pvEntry = left.find((e) =>
              new RegExp(`^pv${i}\\b`, 'i').test(safeString(e.key || e.title))
            );
            if (pvEntry) {
              const valStr = safeString(pvEntry.value);
              const vMatch = valStr.match(/([\d.]+)\s*V/i);
              const aMatch = valStr.match(/([\d.]+)\s*A/i);
              voltageV = vMatch ? round2(Number(vMatch[1])) : undefined;
              currentA = aMatch ? round2(Number(aMatch[1])) : undefined;
            }
          }

          if (voltageV === undefined && currentA === undefined) continue;
          const powerW =
            voltageV !== undefined && currentA !== undefined
              ? Math.round(voltageV * currentA)
              : undefined;
          if (voltageV !== undefined && voltageV > 5) {
            activeVoltages.push(voltageV);
          }
          rawInputs.push({ index: i, voltageV, currentA, powerW });
        }

        const isMicro = detectMicroinverterByModelOrVoltage(
          'goodwe',
          model,
          activeVoltages
        );
        if (isMicro) microCount += 1;

        const connectedInputs = filterUnconnectedPvInputs(rawInputs, {
          isOffline: statusNum === -1,
        });
        const channels: ModuleChannelInfo[] = connectedInputs.map((inp) => ({
          channel: isMicro ? `Placa ${inp.index}` : `String MPPT ${inp.index}`,
          sublabel: `Entrada PV${inp.index}`,
          voltageV: inp.voltageV,
          currentA: inp.currentA,
          powerW: inp.powerW,
          status: 'online' as ServerPlantStatus,
        }));

        totalStrings += channels.length;
        if (statusNum === -1) offlineIds.add(sn);

        return {
          id: sn,
          name: model,
          model,
          role: isMicro ? 'microinverter' : 'inverter',
          status:
            statusNum === 1 ? 'online' : statusNum === -1 ? 'offline' : 'warning',
          channels,
        };
      });

      evaluateChannelHealthAcrossPlant(devices, offlineIds);
      const isMicroPlant = microCount > 0 && microCount >= devices.length / 2;

      return {
        ok: true,
        brand: 'goodwe',
        architectureType: isMicroPlant ? 'microinverter' : 'string_mppt',
        summaryText: isMicroPlant
          ? `${devices.length} microinversor(es) GoodWe · ${totalStrings} placa(s) monitorada(s)`
          : `${devices.length} inversor(es) GoodWe · ${totalStrings} entrada(s) MPPT`,
        note: isMicroPlant
          ? 'Telemetria real por placa via GoodWe SEMS+.'
          : 'Inversores string GoodWe monitoram por entrada MPPT (PV1–PV4), sem medição individual placa a placa.',
        devices,
        fetchedAt,
      };
    }

    // 2. Parse SEMS+ native device list (/web/device/station/page, /devices/page, or getDevicesByType)
    const extractSemsList = (
      resp: { data: Record<string, unknown> }
    ): Record<string, unknown>[] => {
      const d =
        resp.data.data && typeof resp.data.data === 'object'
          ? (resp.data.data as Record<string, unknown>)
          : {};
      if (Array.isArray(d.dataList) && d.dataList.length > 0) {
        return d.dataList as Record<string, unknown>[];
      }
      if (Array.isArray(d.records) && d.records.length > 0) {
        return d.records as Record<string, unknown>[];
      }
      if (Array.isArray(d.list) && d.list.length > 0) {
        return d.list as Record<string, unknown>[];
      }
      if (Array.isArray(resp.data.data) && resp.data.data.length > 0) {
        return resp.data.data as Record<string, unknown>[];
      }
      return [];
    };

    const semsDevsAll =
      extractSemsList(semsPageResp).length > 0
        ? extractSemsList(semsPageResp)
        : extractSemsList(semsDevicesPageResp).length > 0
          ? extractSemsList(semsDevicesPageResp)
          : extractSemsList(semsByTypeResp);

    const nonBatteryDevs = semsDevsAll.filter((d) => {
      const label = safeString(
        d.deviceName || d.name || d.deviceType || d.model
      );
      return !/battery|bateria|rack|meter|medidor|wifi|dongle|logger/i.test(label);
    });
    const semsDevs = nonBatteryDevs.length > 0 ? nonBatteryDevs : semsDevsAll;

    if (semsDevs.length > 0) {
      let totalStrings = 0;
      const offlineIds = new Set<string>();

      // Try fetching real-time MPPT details per inverter SN from SEMS+ / SEMS v3
      const invPointResp = await fetchJsonWithTimeout(
        `https://us.semsportal.com/api/v3/PowerStation/GetInverterAllPoint`,
        {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify({ powerStationId: stationId }),
        }
      ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));

      const invPointData =
        invPointResp.data.data && typeof invPointResp.data.data === 'object'
          ? (invPointResp.data.data as Record<string, unknown>)
          : {};
      const invPointList = Array.isArray(invPointData.inverterPoints)
        ? (invPointData.inverterPoints as Record<string, unknown>[])
        : Array.isArray(invPointResp.data.data)
          ? (invPointResp.data.data as Record<string, unknown>[])
          : [];

      const devices: DeviceArchitectureNode[] = await Promise.all(
        semsDevs.slice(0, 6).map(async (dev, idx) => {
          const sn = safeString(dev.sn || dev.deviceSn || dev.id, `GW-${idx + 1}`);
          const model = safeString(
            dev.deviceModel || dev.model || dev.deviceName || dev.name,
            'Inversor GoodWe'
          );
          const displayName = safeString(
            dev.deviceName || dev.name || model,
            'Inversor GoodWe'
          );

          // Try SEMS+ device realtime data endpoint for this SN
          const [rtResp1, rtResp2] = await Promise.all([
            fetchJsonWithTimeout(`${semsPlantApi}/devices/realTimeData`, {
              method: 'POST',
              headers: makeHeaders(),
              body: JSON.stringify({ sn, stationId }),
            }).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
            fetchJsonWithTimeout(
              `${semsPlantApi}/devices/detail?sn=${encodeURIComponent(sn)}&stationId=${encodeURIComponent(stationId)}`,
              { method: 'GET', headers: makeHeaders() }
            ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
          ]);

          const rtObj1 =
            rtResp1.data.data && typeof rtResp1.data.data === 'object'
              ? (rtResp1.data.data as Record<string, unknown>)
              : {};
          const rtObj2 =
            rtResp2.data.data && typeof rtResp2.data.data === 'object'
              ? (rtResp2.data.data as Record<string, unknown>)
              : {};
          const pointMatch =
            invPointList.find((p) => safeString(p.sn) === sn) ?? {};

          const merged: Record<string, unknown> = {
            ...dev,
            ...pointMatch,
            ...rtObj2,
            ...rtObj1,
          };

          const statusRaw = safeString(
            merged.status ??
              merged.onlineStatus ??
              merged.runStatus ??
              merged.connectStatus ??
              '1'
          ).toLowerCase();
          const isOffline =
            statusRaw === '-1' ||
            statusRaw === '0' ||
            statusRaw === 'offline' ||
            statusRaw === 'off' ||
            statusRaw === 'disconnected';
          const isFault =
            statusRaw === 'fault' ||
            statusRaw === 'alarm' ||
            statusRaw === 'error';
          const isOnline = !isOffline && !isFault;

          const rawInputs: RawPvInput[] = [];
          for (let i = 1; i <= 4; i += 1) {
            const v =
              merged[`vpv${i}`] ??
              merged[`pv${i}Voltage`] ??
              merged[`vPv${i}`] ??
              merged[`pv${i}_v`];
            const a =
              merged[`ipv${i}`] ??
              merged[`pv${i}Current`] ??
              merged[`iPv${i}`] ??
              merged[`pv${i}_i`];
            const p =
              merged[`ppv${i}`] ??
              merged[`pv${i}Power`] ??
              merged[`pPv${i}`] ??
              merged[`pv${i}_p`];
            if (v === undefined && a === undefined && p === undefined) continue;
            const voltageV = v !== undefined ? round2(safeNumber(v, 0)) : undefined;
            const currentA = a !== undefined ? round2(safeNumber(a, 0)) : undefined;
            const powerW =
              p !== undefined
                ? Math.round(safeNumber(p, 0))
                : voltageV !== undefined && currentA !== undefined
                  ? Math.round(voltageV * currentA)
                  : undefined;
            rawInputs.push({ index: i, voltageV, currentA, powerW });
          }

          const connectedInputs = filterUnconnectedPvInputs(rawInputs, { isOffline });
          const channels: ModuleChannelInfo[] = connectedInputs.map((inp) => ({
            channel: `String MPPT ${inp.index}`,
            sublabel: `Entrada PV${inp.index}`,
            voltageV: inp.voltageV,
            currentA: inp.currentA,
            powerW: inp.powerW,
            status: 'online',
          }));

          totalStrings += channels.length;
          if (isOffline) offlineIds.add(sn);

          return {
            id: sn,
            name: displayName,
            model,
            role: 'inverter' as const,
            status: isOnline ? 'online' : isOffline ? 'offline' : 'warning',
            channels,
          };
        })
      );

      evaluateChannelHealthAcrossPlant(devices, offlineIds);

      return {
        ok: true,
        brand: 'goodwe',
        architectureType: 'string_mppt',
        summaryText:
          totalStrings > 0
            ? `${devices.length} inversor(es) GoodWe · ${totalStrings} entrada(s) MPPT`
            : `${devices.length} inversor(es) GoodWe monitorado(s)`,
        note:
          totalStrings > 0
            ? 'Inversores string GoodWe monitoram por entrada MPPT (PV1–PV4), sem leitura placa a placa.'
            : 'Inversor string GoodWe identificado via SEMS+. Como inversores string não possuem medição individual placa a placa (apenas no inversor ou por string MPPT quando liberada pela API SEMS+), o status acima reflete a operação do inversor.',
        devices,
        fetchedAt,
      };
    }

    return {
      ok: false,
      brand: 'goodwe',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        'Inversor string GoodWe (SEMS+): este equipamento não possui leitura individual placa a placa e a API SEMS+ não expôs canais MPPT detalhados para esta usina.',
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'goodwe',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar entradas MPPT na GoodWe SEMS+.',
    };
  }
}

// ===========================================================================
// 5. DEYE (SOLARMAN BUSINESS / DEYECLOUD) — HISTORY & MPPT STRINGS
// ===========================================================================
async function fetchDeyeHistory(
  stationId: string,
  period: HistoryPeriod,
  dateInput: string | undefined,
  fetchedAt: string
): Promise<PlantHistoryResult> {
  const dp = getBrazilDateParts(dateInput);
  const slmAppId = getEnv('SOLARMAN_APP_ID');
  const slmSecret = getEnv('SOLARMAN_APP_SECRET');
  const slmResolved = await getResolvedPortalLogin('deye');
  const slmEmail = slmResolved?.username || getSolarmanLogin();
  const slmPass = slmResolved?.password || getEnv('SOLARMAN_PASSWORD');

  try {
    if (slmAppId && slmSecret && slmEmail && slmPass) {
      const passwordHash = crypto
        .createHash('sha256')
        .update(slmPass, 'utf8')
        .digest('hex')
        .toLowerCase();
      const tokenBody: Record<string, unknown> = {
        appSecret: slmSecret,
        password: passwordHash,
      };
      if (slmEmail.includes('@')) tokenBody.email = slmEmail;
      else tokenBody.username = slmEmail;

      const tokenResp = await fetchJsonWithTimeout(
        `${SOLARMAN_BASE_URL}/account/v1.0/token?appId=${encodeURIComponent(
          slmAppId
        )}&language=en`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(tokenBody),
        }
      );
      const accessToken = safeString(
        tokenResp.data.access_token || tokenResp.data.accessToken
      );
      if (!accessToken) {
        throw new Error('Falha ao autenticar no SOLARMAN Business.');
      }

      const timeType = period === 'day' ? 1 : period === 'year' ? 3 : 2;
      const startTime =
        period === 'day'
          ? dp.isoDate
          : period === 'week'
            ? shiftIsoDate(dp.isoDate, -6)
            : period === 'month'
              ? `${dp.yearMonth}-01`
              : `${dp.yearStr}-01`;
      const endTime =
        period === 'year' ? `${dp.yearStr}-12` : dp.isoDate;

      const histResp = await fetchJsonWithTimeout(
        `${SOLARMAN_BASE_URL}/station/v1.0/history?appId=${encodeURIComponent(
          slmAppId
        )}&language=en`,
        {
          method: 'POST',
          headers: {
            Authorization: `bearer ${accessToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            stationId: Number.isFinite(Number(stationId))
              ? Number(stationId)
              : stationId,
            timeType,
            startTime,
            endTime,
          }),
        }
      );
      const list = Array.isArray(histResp.data.stationDataItems)
        ? (histResp.data.stationDataItems as Record<string, unknown>[])
        : [];
      const points: HistoryDataPoint[] = list.map((it) => {
        const val =
          period === 'day'
            ? round2(safeNumber(it.generationPower, 0) / 1000)
            : round2(safeNumber(it.generationValue, 0));
        const label =
          period === 'day'
            ? `${String(safeNumber(it.hour, 0)).padStart(2, '0')}h`
            : period === 'year'
              ? MONTH_ABBR[Math.max(0, safeNumber(it.month, 1) - 1)] ?? ''
              : `${String(safeNumber(it.day, 1)).padStart(2, '0')}/${String(
                  safeNumber(it.month, dp.month)
                ).padStart(2, '0')}`;
        return { label, value: val };
      });
      const unit = period === 'day' ? 'kW' : 'kWh';
      const { totalKwh, peakValue } = summarizePoints(points, unit);
      return {
        ok: true,
        brand: 'deye',
        period,
        unit,
        totalKwh,
        peakValue,
        points,
        source: 'SOLARMAN Business',
        dateLabel: dp.brDate,
        fetchedAt,
      };
    }

    if (slmEmail && slmPass) {
      const auth = await obtainSolarmanWebSession();
      if (!auth.session) {
        throw new Error(auth.error || 'Falha ao autenticar no portal SOLARMAN.');
      }
      const { host, accessToken, portalLabel } = auth.session;
      const webHeaders = {
        Authorization: `bearer ${accessToken}`,
        Accept: 'application/json',
        Origin: host,
        Referer: `${host}/`,
      };

      const extractSolarmanArray = (data: Record<string, unknown>): Record<string, unknown>[] => {
        if (Array.isArray(data)) return data as unknown as Record<string, unknown>[];
        for (const key of ['records', 'data', 'stationDataItems', 'list', 'items']) {
          if (Array.isArray(data[key])) return data[key] as Record<string, unknown>[];
        }
        if (data.data && typeof data.data === 'object') {
          const nested = data.data as Record<string, unknown>;
          for (const key of ['records', 'list', 'items', 'stationDataItems']) {
            if (Array.isArray(nested[key])) return nested[key] as Record<string, unknown>[];
          }
        }
        return [];
      };

      const fetchMonthStats = async (y: number, m: number): Promise<Record<string, unknown>[]> => {
        const resp = await fetchJsonWithTimeout(
          `${host}/maintain-s/history/power/${encodeURIComponent(stationId)}/stats/month?year=${y}&month=${m}`,
          { method: 'GET', headers: webHeaders }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));
        return extractSolarmanArray(resp.data);
      };

      if (period === 'day') {
        const [recResp, monthList] = await Promise.all([
          fetchJsonWithTimeout(
            `${host}/maintain-s/history/power/${encodeURIComponent(stationId)}/record?year=${dp.year}&month=${dp.month}&day=${dp.day}`,
            { method: 'GET', headers: webHeaders }
          ),
          fetchMonthStats(dp.year, dp.month),
        ]);

        const rawList = extractSolarmanArray(recResp.data);
        const parsedRecords: Array<{ sortMs: number; label: string; valueKw: number }> = [];

        for (let idx = 0; idx < rawList.length; idx++) {
          const it = rawList[idx];
          const rawPower = safeNumber(
            it.generationPower ?? it.power ?? it.pvPower ?? it.outputPower,
            NaN
          );
          if (!Number.isFinite(rawPower)) continue;
          // SOLARMAN Business returns generationPower in Watts (e.g. 5310 W = 5.31 kW)
          const valueKw = round2(rawPower / 1000);

          let sortMs = idx * 300_000;
          let label = '';

          const rawTs = safeNumber(it.dateTime ?? it.collectionTime ?? it.timeStamp ?? it.ts, NaN);
          if (Number.isFinite(rawTs) && rawTs > 1_000_000_000) {
            const ms = rawTs > 1e12 ? rawTs : rawTs * 1000;
            sortMs = ms;
            const d = new Date(ms);
            const parts = new Intl.DateTimeFormat('pt-BR', {
              timeZone: 'America/Sao_Paulo',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }).formatToParts(d);
            const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
            const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
            label = `${hh}:${mm}`;
          } else if (it.hour !== undefined) {
            const hh = safeNumber(it.hour, 0);
            const mm = safeNumber(it.minute, 0);
            sortMs = (hh * 60 + mm) * 60_000;
            label = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
          } else {
            const strTime = safeString(it.dateTime || it.time || it.collectTime);
            const mTime = strTime.match(/(\d{1,2}):(\d{2})/);
            if (mTime) {
              const hh = Number(mTime[1]);
              const mm = Number(mTime[2]);
              sortMs = (hh * 60 + mm) * 60_000;
              label = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
            } else {
              label = `${String(idx).padStart(2, '0')}h`;
            }
          }

          parsedRecords.push({ sortMs, label, valueKw });
        }

        parsedRecords.sort((a, b) => a.sortMs - b.sortMs);

        // Downsample very dense 5-minute curves (> 72 points) to ~15-min intervals while keeping peaks
        let finalRecords = parsedRecords;
        if (parsedRecords.length > 72) {
          const step = Math.ceil(parsedRecords.length / 48);
          finalRecords = parsedRecords.filter(
            (_, i) => i % step === 0 || i === parsedRecords.length - 1
          );
        }

        const points: HistoryDataPoint[] = finalRecords.map((r) => ({
          label: r.label,
          value: r.valueKw,
        }));

        // Prefer exact daily kWh from stats/month for this day; fallback to trapezoidal integration
        const dayStat = monthList.find(
          (it) => safeNumber(it.day, -1) === dp.day && safeNumber(it.month, dp.month) === dp.month
        );
        let dayKwh = dayStat
          ? safeNumber(
              dayStat.generationValue ?? dayStat.generation ?? dayStat.energy ?? dayStat.value,
              NaN
            )
          : NaN;

        if (!Number.isFinite(dayKwh) && parsedRecords.length >= 2) {
          let kwh = 0;
          for (let i = 1; i < parsedRecords.length; i++) {
            const dtHours = Math.max(
              0,
              Math.min(1, (parsedRecords[i].sortMs - parsedRecords[i - 1].sortMs) / 3_600_000)
            );
            kwh += ((parsedRecords[i].valueKw + parsedRecords[i - 1].valueKw) / 2) * dtHours;
          }
          dayKwh = kwh;
        }

        const { totalKwh, peakValue } = summarizePoints(
          points,
          'kW',
          Number.isFinite(dayKwh) ? dayKwh : 0
        );

        return {
          ok: true,
          brand: 'deye',
          period,
          unit: 'kW',
          totalKwh,
          peakValue,
          points,
          source: portalLabel,
          dateLabel: dp.brDate,
          fetchedAt,
        };
      }

      if (period === 'week') {
        const startIso = shiftIsoDate(dp.isoDate, -6);
        const [startY, startM] = startIso.split('-').map(Number);
        const needPrevMonth = startY !== dp.year || startM !== dp.month;

        const [curMonthList, prevMonthList] = await Promise.all([
          fetchMonthStats(dp.year, dp.month),
          needPrevMonth ? fetchMonthStats(startY, startM) : Promise.resolve([]),
        ]);

        const byIso = new Map<string, number>();
        const ingest = (items: Record<string, unknown>[], fallbackY: number, fallbackM: number) => {
          for (const it of items) {
            const y = safeNumber(it.year, fallbackY);
            const m = safeNumber(it.month, fallbackM);
            const d = safeNumber(it.day, 0);
            if (d < 1 || d > 31) continue;
            const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const val = round2(
              safeNumber(it.generationValue ?? it.generation ?? it.energy ?? it.value, 0)
            );
            byIso.set(iso, val);
          }
        };
        ingest(prevMonthList, startY, startM);
        ingest(curMonthList, dp.year, dp.month);

        const points: HistoryDataPoint[] = [];
        for (let i = -6; i <= 0; i++) {
          const dIso = shiftIsoDate(dp.isoDate, i);
          points.push({
            label: formatWeekdayLabel(dIso),
            value: byIso.get(dIso) ?? 0,
          });
        }

        const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
        return {
          ok: true,
          brand: 'deye',
          period,
          unit: 'kWh',
          totalKwh,
          peakValue,
          points,
          source: portalLabel,
          dateLabel: dp.brDate,
          fetchedAt,
        };
      }

      if (period === 'month') {
        const rawList = await fetchMonthStats(dp.year, dp.month);
        const sorted = rawList
          .map((it) => ({
            day: safeNumber(it.day, 0),
            month: safeNumber(it.month, dp.month),
            value: round2(
              safeNumber(it.generationValue ?? it.generation ?? it.energy ?? it.value, 0)
            ),
          }))
          .filter((r) => r.day >= 1 && r.day <= 31)
          .sort((a, b) => a.day - b.day);

        const points: HistoryDataPoint[] = sorted.map((r) => ({
          label: `${String(r.day).padStart(2, '0')}/${String(r.month).padStart(2, '0')}`,
          value: r.value,
        }));
        const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
        return {
          ok: true,
          brand: 'deye',
          period,
          unit: 'kWh',
          totalKwh,
          peakValue,
          points,
          source: portalLabel,
          dateLabel: dp.brDate,
          fetchedAt,
        };
      }

      // period === 'year'
      const yearResp = await fetchJsonWithTimeout(
        `${host}/maintain-s/history/power/${encodeURIComponent(stationId)}/stats/year?year=${dp.year}`,
        { method: 'GET', headers: webHeaders }
      );
      const rawYearList = extractSolarmanArray(yearResp.data);
      const sortedYear = rawYearList
        .map((it) => ({
          month: safeNumber(it.month, 0),
          value: round2(
            safeNumber(it.generationValue ?? it.generation ?? it.energy ?? it.value, 0)
          ),
        }))
        .filter((r) => r.month >= 1 && r.month <= 12)
        .sort((a, b) => a.month - b.month);

      const points: HistoryDataPoint[] = sortedYear.map((r) => ({
        label: MONTH_ABBR[r.month - 1] ?? String(r.month),
        value: r.value,
      }));
      const { totalKwh, peakValue } = summarizePoints(points, 'kWh');
      return {
        ok: true,
        brand: 'deye',
        period,
        unit: 'kWh',
        totalKwh,
        peakValue,
        points,
        source: portalLabel,
        dateLabel: dp.brDate,
        fetchedAt,
      };
    }

    const deyeAppId = getEnv('DEYE_APP_ID');
    const deyeSecret = getEnv('DEYE_APP_SECRET');
    if (deyeAppId && deyeSecret) {
      const regionKey = (getEnv('DEYE_REGION') || 'us1').toLowerCase();
      const baseUrl = DEYE_REGIONAL_HOSTS[regionKey] ?? DEYE_REGIONAL_HOSTS.us1;
      const auth = await obtainDeyeToken(baseUrl, deyeAppId, deyeSecret);
      if (!auth.token) {
        throw new Error(auth.error || 'Token DeyeCloud indisponível.');
      }

      const granularity = period === 'day' ? 1 : period === 'year' ? 3 : 2;
      const startAt =
        period === 'day'
          ? dp.isoDate
          : period === 'week'
            ? shiftIsoDate(dp.isoDate, -6)
            : period === 'month'
              ? `${dp.yearMonth}-01`
              : `${dp.yearStr}-01`;
      const endAt = period === 'year' ? `${dp.yearStr}-12` : dp.isoDate;

      const histResp = await fetchJsonWithTimeout(`${baseUrl}/v1.0/station/history`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          stationId: Number.isFinite(Number(stationId))
            ? Number(stationId)
            : stationId,
          granularity,
          startAt,
          endAt,
        }),
      });
      const list = Array.isArray(histResp.data.stationDataItems)
        ? (histResp.data.stationDataItems as Record<string, unknown>[])
        : [];
      const points: HistoryDataPoint[] = list.map((it) => ({
        label: safeString(it.time || it.dateTime, '-'),
        value:
          period === 'day'
            ? round2(safeNumber(it.generationPower, 0) / 1000)
            : round2(safeNumber(it.generationValue, 0)),
      }));
      const unit = period === 'day' ? 'kW' : 'kWh';
      const { totalKwh, peakValue } = summarizePoints(points, unit);
      return {
        ok: true,
        brand: 'deye',
        period,
        unit,
        totalKwh,
        peakValue,
        points,
        source: `DeyeCloud (${regionKey})`,
        dateLabel: dp.brDate,
        fetchedAt,
      };
    }

    return {
      ok: false,
      brand: 'deye',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'Deye / SOLARMAN',
      dateLabel: dp.brDate,
      fetchedAt,
      message: 'Configure SOLARMAN Business ou DeyeCloud nos Secrets para consultar histórico real.',
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'deye',
      period,
      unit: 'kWh',
      totalKwh: 0,
      peakValue: 0,
      points: [],
      source: 'Deye / SOLARMAN',
      dateLabel: dp.brDate,
      fetchedAt,
      message: err instanceof Error ? err.message : 'Erro ao consultar histórico Deye.',
    };
  }
}

async function fetchDeyeArchitecture(
  stationId: string,
  fetchedAt: string
): Promise<PlantArchitectureResult> {
  const slmAppId = getEnv('SOLARMAN_APP_ID');
  const slmSecret = getEnv('SOLARMAN_APP_SECRET');
  const slmResolved = await getResolvedPortalLogin('deye');
  const slmEmail = slmResolved?.username || getSolarmanLogin();
  const slmPass = slmResolved?.password || getEnv('SOLARMAN_PASSWORD');

  const parseDeyeDataList = (
    items: Record<string, unknown>[]
  ): Array<{
    index: number;
    voltageV?: number;
    currentA?: number;
    powerW?: number;
    dailyKwh?: number;
    totalKwh?: number;
  }> => {
    const byIdx = new Map<
      number,
      {
        voltageV?: number;
        currentA?: number;
        powerW?: number;
        dailyKwh?: number;
        totalKwh?: number;
      }
    >();
    for (const item of items) {
      const key = safeString(item.key || item.fieldKey || item.name).toUpperCase();
      const name = safeString(item.name || item.title).toUpperCase();
      const unit = safeString(item.unit).toLowerCase();
      const rawVal = safeNumber(item.value, NaN);
      if (!Number.isFinite(rawVal)) continue;

      const assign = (
        idx: number,
        field: 'voltageV' | 'currentA' | 'powerW' | 'dailyKwh' | 'totalKwh',
        v: number
      ) => {
        if (idx < 1 || idx > 8) return;
        const entry = byIdx.get(idx) ?? {};
        if (field === 'powerW') {
          entry.powerW = Math.round(unit === 'kw' ? v * 1000 : v);
        } else {
          entry[field] = round2(v);
        }
        byIdx.set(idx, entry);
      };

      // Match SOLARMAN key codes (DV1, DC1, DP1, E_P_D1, PV1_V, PV1_I, PV1_P) and readable names
      const combined = `${key} ${name}`;
      const pvNumMatch = combined.match(/(?:PV|MPPT|DC\s*INPUT|STRING|CHANNEL)\s*(\d+)/);

      const vMatch =
        key.match(/^(?:DC[_\s]*VOLTAGE[_\s]*PV|PV)(\d+)(?:[_\s]*V(?:OLT)?)?$/) ||
        key.match(/^DV(\d+)$/) ||
        key.match(/^V_?PV(\d+)$/);
      const cMatch =
        key.match(/^(?:DC[_\s]*CURRENT[_\s]*PV|PV)(\d+)(?:[_\s]*(?:I|CURR|A))$/) ||
        key.match(/^DC(\d+)$/) ||
        key.match(/^I_?PV(\d+)$/);
      const pMatch =
        key.match(/^(?:DC[_\s]*POWER[_\s]*PV|PV)(\d+)(?:[_\s]*P(?:OW)?)$/) ||
        key.match(/^DP(\d+)$/) ||
        key.match(/^P_?PV(\d+)$/);
      const eDayMatch =
        key.match(/^E[_\s]*(?:PV|DAY|DAILY)[_\s]*(\d+)$/) ||
        key.match(/^DE(\d+)$/);
      const eTotalMatch =
        key.match(/^(?:ET|TE|E_TOTAL)[_\s]*(?:PV)?[_\s]*(\d+)$/);

      const isTotalEnergy = /TOTAL|CUMULAT|LIFETIME|ACCUM/.test(combined);
      const isDailyEnergy = /DAILY|TODAY/.test(combined);

      if (pvNumMatch && (combined.includes('VOLT') || unit === 'v')) {
        assign(Number(pvNumMatch[1]), 'voltageV', rawVal);
      } else if (pvNumMatch && (combined.includes('CURR') || unit === 'a')) {
        assign(Number(pvNumMatch[1]), 'currentA', rawVal);
      } else if (pvNumMatch && (combined.includes('POW') || unit === 'w' || unit === 'kw')) {
        assign(Number(pvNumMatch[1]), 'powerW', rawVal);
      } else if (pvNumMatch && isTotalEnergy && (unit === 'kwh' || unit === 'mwh' || combined.includes('PROD') || combined.includes('GEN') || combined.includes('ENERG'))) {
        assign(Number(pvNumMatch[1]), 'totalKwh', unit === 'mwh' ? rawVal * 1000 : rawVal);
      } else if (pvNumMatch && (isDailyEnergy || (!isTotalEnergy && unit === 'kwh'))) {
        assign(Number(pvNumMatch[1]), 'dailyKwh', rawVal);
      } else if (vMatch) {
        assign(Number(vMatch[1]), 'voltageV', rawVal);
      } else if (cMatch) {
        assign(Number(cMatch[1]), 'currentA', rawVal);
      } else if (pMatch) {
        assign(Number(pMatch[1]), 'powerW', rawVal);
      } else if (eTotalMatch) {
        assign(Number(eTotalMatch[1]), 'totalKwh', rawVal);
      } else if (eDayMatch) {
        assign(Number(eDayMatch[1]), 'dailyKwh', rawVal);
      }
    }

    return Array.from(byIdx.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([index, d]) => ({
        index,
        voltageV: d.voltageV,
        currentA: d.currentA,
        powerW:
          d.powerW ??
          (d.voltageV !== undefined && d.currentA !== undefined
            ? Math.round(d.voltageV * d.currentA)
            : undefined),
        dailyKwh: d.dailyKwh,
        totalKwh: d.totalKwh,
      }));
  };

  try {
    if (slmAppId && slmSecret && slmEmail && slmPass) {
      const passwordHash = crypto
        .createHash('sha256')
        .update(slmPass, 'utf8')
        .digest('hex')
        .toLowerCase();
      const tokenBody: Record<string, unknown> = {
        appSecret: slmSecret,
        password: passwordHash,
      };
      if (slmEmail.includes('@')) tokenBody.email = slmEmail;
      else tokenBody.username = slmEmail;

      const tokenResp = await fetchJsonWithTimeout(
        `${SOLARMAN_BASE_URL}/account/v1.0/token?appId=${encodeURIComponent(
          slmAppId
        )}&language=en`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(tokenBody),
        }
      );
      const accessToken = safeString(
        tokenResp.data.access_token || tokenResp.data.accessToken
      );
      if (!accessToken) {
        throw new Error('Falha ao autenticar no SOLARMAN Business.');
      }

      const devResp = await fetchJsonWithTimeout(
        `${SOLARMAN_BASE_URL}/station/v1.0/device?appId=${encodeURIComponent(
          slmAppId
        )}&language=en`,
        {
          method: 'POST',
          headers: {
            Authorization: `bearer ${accessToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            stationId: Number.isFinite(Number(stationId))
              ? Number(stationId)
              : stationId,
            page: 1,
            size: 30,
          }),
        }
      );

      const rawDevs = Array.isArray(devResp.data.deviceListItems)
        ? (devResp.data.deviceListItems as Record<string, unknown>[])
        : [];
      const inverters = rawDevs.filter((d) =>
        /INVERTER|MICRO/i.test(safeString(d.deviceType, 'INVERTER'))
      );

      let totalChannels = 0;
      let microCount = 0;
      const offlineIds = new Set<string>();

      const devices: DeviceArchitectureNode[] = await Promise.all(
        inverters.slice(0, 12).map(async (dev) => {
          const sn = safeString(dev.deviceSn || dev.sn, 'DEYE');
          const model = safeString(dev.deviceType || dev.model, 'Inversor Deye');
          const statusNum = safeNumber(dev.connectStatus, 1);

          const curResp = await fetchJsonWithTimeout(
            `${SOLARMAN_BASE_URL}/device/v1.0/currentData?appId=${encodeURIComponent(
              slmAppId
            )}&language=en`,
            {
              method: 'POST',
              headers: {
                Authorization: `bearer ${accessToken}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              body: JSON.stringify({ deviceSn: sn }),
            }
          ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));

          const dataList = Array.isArray(curResp.data.dataList)
            ? (curResp.data.dataList as Record<string, unknown>[])
            : [];
          const parsed = filterUnconnectedPvInputs(parseDeyeDataList(dataList), {
            isOffline: statusNum === 0,
          });
          const activeVoltages = parsed
            .map((p) => p.voltageV ?? 0)
            .filter((v) => v > 5);
          const isMicro = detectMicroinverterByModelOrVoltage(
            'deye',
            model,
            activeVoltages
          );
          if (isMicro) microCount += 1;

          const channels: ModuleChannelInfo[] = parsed.map((p) => ({
            channel: isMicro ? `Placa ${p.index}` : `String MPPT ${p.index}`,
            sublabel: `Entrada PV${p.index}`,
            voltageV: p.voltageV,
            currentA: p.currentA,
            powerW: p.powerW,
            status: 'online',
          }));

          totalChannels += channels.length;
          if (statusNum === 0) offlineIds.add(sn);

          return {
            id: sn,
            name: isMicro ? `Microinversor Deye ${sn}` : `Deye ${sn}`,
            model,
            role: isMicro ? 'microinverter' : 'inverter',
            status: statusNum === 1 ? 'online' : statusNum === 0 ? 'offline' : 'warning',
            channels,
          };
        })
      );

      evaluateChannelHealthAcrossPlant(devices, offlineIds);
      const isMicroPlant = microCount > 0 && microCount >= devices.length / 2;

      return {
        ok: true,
        brand: 'deye',
        architectureType: isMicroPlant ? 'microinverter' : 'string_mppt',
        summaryText: isMicroPlant
          ? `${devices.length} microinversor(es) Deye · ${totalChannels} placa(s) monitorada(s)`
          : `${devices.length} inversor(es) Deye · ${totalChannels} entrada(s) MPPT`,
        note: isMicroPlant
          ? 'Telemetria real por placa via SOLARMAN Business (microinversores Deye).'
          : 'Inversores string/híbridos Deye monitoram por entrada MPPT (PV1–PV4), sem leitura placa a placa.',
        devices,
        fetchedAt,
      };
    }

    if (slmEmail && slmPass) {
      const auth = await obtainSolarmanWebSession();
      if (!auth.session) {
        throw new Error(auth.error || 'Falha ao autenticar no portal SOLARMAN.');
      }
      const { host, accessToken, portalLabel } = auth.session;
      const webHeaders = {
        Authorization: `bearer ${accessToken}`,
        Accept: 'application/json',
        Origin: host,
        Referer: `${host}/`,
      };

      const extractList = (data: Record<string, unknown>): Record<string, unknown>[] => {
        if (Array.isArray(data)) return data as unknown as Record<string, unknown>[];
        for (const key of ['data', 'records', 'deviceListItems', 'list', 'items']) {
          if (Array.isArray(data[key])) return data[key] as Record<string, unknown>[];
        }
        if (data.data && typeof data.data === 'object') {
          const nested = data.data as Record<string, unknown>;
          for (const key of ['records', 'list', 'items', 'deviceListItems']) {
            if (Array.isArray(nested[key])) return nested[key] as Record<string, unknown>[];
          }
        }
        return [];
      };

      const [invResp, microResp, modResp, layoutResp] = await Promise.all([
        fetchJsonWithTimeout(
          `${host}/maintain-s/operating/station/${encodeURIComponent(stationId)}/inverter?page=1&size=50`,
          { method: 'GET', headers: webHeaders }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
        fetchJsonWithTimeout(
          `${host}/maintain-s/operating/station/${encodeURIComponent(stationId)}/microInverter?page=1&size=50`,
          { method: 'GET', headers: webHeaders }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
        fetchJsonWithTimeout(
          `${host}/maintain-s/operating/station/${encodeURIComponent(stationId)}/module?page=1&size=100`,
          { method: 'GET', headers: webHeaders }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
        fetchJsonWithTimeout(
          `${host}/maintain-s/layout/${encodeURIComponent(stationId)}/layoutItem?systemId=${encodeURIComponent(stationId)}`,
          { method: 'GET', headers: webHeaders }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
      ]);

      // Build optional physical layout map: deviceSn -> Set of installed PV channel numbers (1..8)
      const layoutPortsBySn = new Map<string, Set<number>>();
      const ingestLayout = (node: unknown, depth: number) => {
        if (!node || depth > 5) return;
        if (Array.isArray(node)) {
          node.forEach((item) => ingestLayout(item, depth + 1));
          return;
        }
        if (typeof node === 'object') {
          const rec = node as Record<string, unknown>;
          const snVal = safeString(
            rec.deviceSn || rec.parentDeviceSn || rec.inverterSn || rec.sn
          ).toUpperCase();
          const portRaw =
            rec.pvIndex ??
            rec.pvNo ??
            rec.channelNo ??
            rec.channel ??
            rec.port ??
            rec.subIndex ??
            rec.inputIndex;
          const portNum = safeNumber(
            typeof portRaw === 'string' ? portRaw.replace(/[^\d]/g, '') : portRaw,
            NaN
          );
          if (snVal && Number.isFinite(portNum) && portNum >= 1 && portNum <= 8) {
            const set = layoutPortsBySn.get(snVal) ?? new Set<number>();
            set.add(Math.round(portNum));
            layoutPortsBySn.set(snVal, set);
          }
          for (const k of ['data', 'items', 'layoutItems', 'layoutItemList', 'children', 'modules', 'components', 'list', 'records']) {
            if (rec[k]) ingestLayout(rec[k], depth + 1);
          }
        }
      };
      ingestLayout(layoutResp.data, 0);

      type RawDeyeDev = Record<string, unknown> & { __fromMicro?: boolean };
      const rawInverters: RawDeyeDev[] = [
        ...extractList(invResp.data).map((d) => ({ ...d, __fromMicro: false })),
        ...extractList(microResp.data).map((d) => ({ ...d, __fromMicro: true })),
      ];
      const rawModules = extractList(modResp.data);

      // Fallback to operating system tree if station inverter/microInverter returned empty
      if (rawInverters.length === 0) {
        const treeResp = await fetchJsonWithTimeout(
          `${host}/maintain-s/operating/system/${encodeURIComponent(stationId)}/tree`,
          { method: 'GET', headers: webHeaders }
        ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));

        const walkTree = (node: unknown) => {
          if (!node) return;
          if (Array.isArray(node)) {
            node.forEach(walkTree);
            return;
          }
          if (typeof node === 'object') {
            const rec = node as Record<string, unknown>;
            const dt = safeString(rec.deviceType || rec.type).toUpperCase();
            if (
              (rec.deviceSn || rec.sn || rec.deviceId) &&
              /INVERTER|MICRO/i.test(dt)
            ) {
              rawInverters.push({
                ...rec,
                __fromMicro: /MICRO/i.test(dt),
              });
            }
            for (const childKey of ['children', 'subDeviceList', 'deviceList', 'list', 'data']) {
              if (rec[childKey]) walkTree(rec[childKey]);
            }
          }
        };
        walkTree(treeResp.data);
      }

      // Deduplicate by deviceId or deviceSn
      const seenKey = new Set<string>();
      const uniqueDevs: RawDeyeDev[] = [];
      for (const d of rawInverters) {
        const k = safeString(d.deviceId || d.id || d.deviceSn || d.sn);
        if (!k || seenKey.has(k)) continue;
        seenKey.add(k);
        uniqueDevs.push(d);
      }

      let totalChannels = 0;
      let microCount = 0;
      const offlineIds = new Set<string>();

      const collectSolarmanTelemetry = (payload: unknown): Record<string, unknown>[] => {
        const items: Record<string, unknown>[] = [];
        const walk = (node: unknown, depth: number) => {
          if (!node || depth > 5) return;
          if (Array.isArray(node)) {
            for (const entry of node) {
              if (entry && typeof entry === 'object') {
                const rec = entry as Record<string, unknown>;
                if (
                  (rec.key !== undefined || rec.fieldKey !== undefined || rec.name !== undefined) &&
                  rec.value !== undefined &&
                  !Array.isArray(rec.fieldList)
                ) {
                  items.push(rec);
                } else {
                  walk(rec, depth + 1);
                }
              }
            }
            return;
          }
          if (typeof node === 'object') {
            const rec = node as Record<string, unknown>;
            for (const k of [
              'paramCategoryList',
              'fieldList',
              'dataList',
              'realTimeDataList',
              'realtimeDataList',
              'data',
              'list',
            ]) {
              if (rec[k]) walk(rec[k], depth + 1);
            }
          }
        };
        walk(payload, 0);
        return items;
      };

      const stationIdNumeric = Number.isFinite(Number(stationId))
        ? Number(stationId)
        : stationId;

      const devices: DeviceArchitectureNode[] = await Promise.all(
        uniqueDevs.slice(0, 16).map(async (dev, idx) => {
          const devIdRaw = dev.deviceId ?? dev.id;
          const devIdNum = safeNumber(devIdRaw, NaN);
          const sn = safeString(dev.deviceSn || dev.sn || devIdRaw, `DEYE-${idx + 1}`);
          let model = safeString(
            dev.productName || dev.productModel || dev.model || dev.deviceName || dev.deviceType,
            dev.__fromMicro ? 'Microinversor Deye' : 'Inversor Deye'
          );
          const statusVal = safeString(
            dev.connectStatus ?? dev.deviceStatus ?? dev.status ?? '1'
          ).toUpperCase();
          const isOffline =
            statusVal === '0' || statusVal === 'OFFLINE' || statusVal === 'DISCONNECTED';

          // Fetch real-time PV1..PVn telemetry via official SOLARMAN Business device detail endpoints
          let dataList: Record<string, unknown>[] = collectSolarmanTelemetry(dev);
          let detailPowerW = safeNumber(
            dev.generationPower ?? dev.power ?? dev.outputPower,
            NaN
          );
          let detailDailyKwh = safeNumber(
            dev.generationValue ?? dev.dailyProduction ?? dev.todayGeneration,
            NaN
          );

          if (dataList.length === 0 && Number.isFinite(devIdNum)) {
            const detailBody = {
              deviceId: devIdNum,
              siteId: stationIdNumeric,
              language: 'en',
              needRealTimeDataFlag: true,
              terminalCode: 'SOLARMAN3_MERCHANT',
            };
            const detailResp = await fetchJsonWithTimeout(
              `${host}/device-s/device/detail`,
              {
                method: 'POST',
                headers: {
                  ...webHeaders,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(detailBody),
              }
            ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));

            const detailObj =
              detailResp.data && typeof detailResp.data === 'object'
                ? detailResp.data
                : ({} as Record<string, unknown>);
            const realModel = safeString(
              detailObj.productName || detailObj.model || detailObj.deviceModel || detailObj.name
            );
            if (realModel && realModel !== sn && !/^MICRO_INVERTER$|^INVERTER$/i.test(realModel)) {
              model = realModel;
            }
            dataList = collectSolarmanTelemetry(detailObj);

            if (dataList.length === 0) {
              const v5Resp = await fetchJsonWithTimeout(
                `${host}/device-s/device/v5/detail`,
                {
                  method: 'POST',
                  headers: {
                    ...webHeaders,
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify(detailBody),
                }
              ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));
              dataList = collectSolarmanTelemetry(v5Resp.data);
            }

            if (dataList.length === 0) {
              const origResp = await fetchJsonWithTimeout(
                `${host}/device-s/device/originalData?deviceId=${encodeURIComponent(String(devIdNum))}`,
                { method: 'GET', headers: webHeaders }
              ).catch(() => ({ status: 500, data: {} as Record<string, unknown> }));
              dataList = collectSolarmanTelemetry(origResp.data);
            }
          }

          // Also extract total power & daily production from telemetry list if not present on dev summary
          for (const item of dataList) {
            const k = safeString(item.key || item.name).toUpperCase();
            const u = safeString(item.unit).toLowerCase();
            const v = safeNumber(item.value, NaN);
            if (!Number.isFinite(v)) continue;
            if (
              !Number.isFinite(detailPowerW) &&
              /(?:TOTAL\s*DC\s*INPUT\s*POWER|TOTAL\s*ACTIVE\s*OUTPUT\s*POWER|OUTPUT\s*POWER|GENERATION\s*POWER|AC\s*POWER|AP1)/.test(k)
            ) {
              detailPowerW = u === 'kw' ? v * 1000 : v;
            }
            if (
              !Number.isFinite(detailDailyKwh) &&
              /(?:DAILY\s*PRODUCTION|TODAY\s*GENERATION|DAILY\s*GENERATION|E_DAY)/.test(k) &&
              !/PV\s*\d/.test(k)
            ) {
              detailDailyKwh = v;
            }
          }

          const rawParsed = parseDeyeDataList(dataList);
          const parsed = filterUnconnectedPvInputs(rawParsed, {
            isOffline,
            layoutPorts: layoutPortsBySn.get(sn.toUpperCase()),
          });
          const activeVoltages = parsed
            .map((p) => p.voltageV ?? 0)
            .filter((v) => v > 5);
          const isMicro =
            Boolean(dev.__fromMicro) ||
            /MICRO/i.test(safeString(dev.deviceType)) ||
            detectMicroinverterByModelOrVoltage('deye', model, activeVoltages);
          if (isMicro) microCount += 1;

          const channels: ModuleChannelInfo[] = parsed.map((p) => ({
            channel: isMicro ? `Placa ${p.index}` : `String MPPT ${p.index}`,
            sublabel: `Entrada PV${p.index}`,
            voltageV: p.voltageV,
            currentA: p.currentA,
            powerW: p.powerW,
            todayKwh: p.dailyKwh,
            status: 'online',
          }));

          // Fallback: if no per-PV channels were exposed, show device total output card
          if (channels.length === 0 && Number.isFinite(detailPowerW)) {
            channels.push({
              channel: isMicro ? 'Saída Microinversor' : 'Entrada Fotovoltaica Total',
              sublabel: `SN ${sn}`,
              powerW: Math.round(detailPowerW),
              todayKwh: Number.isFinite(detailDailyKwh) ? round2(detailDailyKwh) : undefined,
              status: isOffline ? 'offline' : 'online',
            });
          }

          totalChannels += channels.length;
          if (isOffline) offlineIds.add(sn);

          return {
            id: sn,
            name: isMicro ? `Microinversor Deye ${sn}` : `Deye ${sn}`,
            model,
            role: isMicro ? 'microinverter' : 'inverter',
            status: isOffline
              ? 'offline'
              : statusVal === '1' || statusVal === 'NORMAL' || statusVal === 'ONLINE'
                ? 'online'
                : 'warning',
            channels,
          };
        })
      );

      // Include explicit PV modules from /module endpoint if returned and not already covered
      if (rawModules.length > 0 && devices.length === 0) {
        const modChannels: ModuleChannelInfo[] = rawModules.slice(0, 64).map((m, i) => {
          const pW = safeNumber(m.generationPower ?? m.power ?? m.dcPower, NaN);
          const vV = safeNumber(m.voltage ?? m.dcVoltage, NaN);
          const cA = safeNumber(m.current ?? m.dcCurrent, NaN);
          const eDay = safeNumber(m.generationValue ?? m.dailyEnergy, NaN);
          const st = safeString(m.connectStatus ?? m.status ?? '1').toUpperCase();
          return {
            channel: safeString(m.deviceName || m.name, `Placa ${i + 1}`),
            sublabel: safeString(m.deviceSn || m.sn, `Módulo ${i + 1}`),
            voltageV: Number.isFinite(vV) ? round2(vV) : undefined,
            currentA: Number.isFinite(cA) ? round2(cA) : undefined,
            powerW: Number.isFinite(pW) ? Math.round(pW) : undefined,
            todayKwh: Number.isFinite(eDay) ? round2(eDay) : undefined,
            status: st === '0' || st === 'OFFLINE' ? 'offline' : 'online',
          };
        });
        totalChannels += modChannels.length;
        microCount += 1;
        devices.push({
          id: `modules-${stationId}`,
          name: `Módulos Monitorados (${modChannels.length})`,
          model: 'Monitoramento por Placa SOLARMAN',
          role: 'microinverter',
          status: 'online',
          channels: modChannels,
        });
      }

      evaluateChannelHealthAcrossPlant(devices, offlineIds);
      const isMicroPlant = microCount > 0 && microCount >= devices.length / 2;

      return {
        ok: true,
        brand: 'deye',
        architectureType: isMicroPlant ? 'microinverter' : 'string_mppt',
        summaryText:
          devices.length > 0
            ? isMicroPlant
              ? `${devices.length} microinversor(es) Deye · ${totalChannels} placa(s) monitorada(s)`
              : `${devices.length} inversor(es) Deye · ${totalChannels} entrada(s) MPPT`
            : `Usina conectada via ${portalLabel}`,
        note: isMicroPlant
          ? `Telemetria real por placa via ${portalLabel} (microinversores Deye).`
          : `Telemetria real por entrada MPPT (PV1–PV4) via ${portalLabel}.`,
        devices,
        fetchedAt,
      };
    }

    const deyeAppId = getEnv('DEYE_APP_ID');
    const deyeSecret = getEnv('DEYE_APP_SECRET');
    if (deyeAppId && deyeSecret) {
      const regionKey = (getEnv('DEYE_REGION') || 'us1').toLowerCase();
      const baseUrl = DEYE_REGIONAL_HOSTS[regionKey] ?? DEYE_REGIONAL_HOSTS.us1;
      const auth = await obtainDeyeToken(baseUrl, deyeAppId, deyeSecret);
      if (!auth.token) {
        throw new Error(auth.error || 'Token DeyeCloud indisponível.');
      }

      const devResp = await fetchJsonWithTimeout(`${baseUrl}/v1.0/station/device`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          stationIds: [
            Number.isFinite(Number(stationId)) ? Number(stationId) : stationId,
          ],
          page: 1,
          size: 30,
        }),
      });

      const rawDevs = Array.isArray(devResp.data.deviceListItems)
        ? (devResp.data.deviceListItems as Record<string, unknown>[])
        : [];
      const inverters = rawDevs.filter((d) =>
        /INVERTER|MICRO/i.test(safeString(d.deviceType, 'INVERTER'))
      );

      const sns = inverters
        .slice(0, 10)
        .map((d) => safeString(d.deviceSn || d.sn))
        .filter(Boolean);

      const latestResp =
        sns.length > 0
          ? await fetchJsonWithTimeout(`${baseUrl}/v1.0/device/latest`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${auth.token}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              body: JSON.stringify({ deviceList: sns }),
            }).catch(() => ({ status: 500, data: {} as Record<string, unknown> }))
          : { status: 200, data: {} as Record<string, unknown> };

      const latestItems = Array.isArray(latestResp.data.deviceDataList)
        ? (latestResp.data.deviceDataList as Record<string, unknown>[])
        : [];
      const dataBySn = new Map<string, Record<string, unknown>[]>();
      for (const item of latestItems) {
        const sn = safeString(item.deviceSn);
        if (sn && Array.isArray(item.dataList)) {
          dataBySn.set(sn, item.dataList as Record<string, unknown>[]);
        }
      }

      let totalChannels = 0;
      let microCount = 0;
      const offlineIds = new Set<string>();

      const devices: DeviceArchitectureNode[] = inverters.slice(0, 10).map((dev) => {
        const sn = safeString(dev.deviceSn || dev.sn, 'DEYE');
        const model = safeString(dev.productId || dev.deviceType, 'Inversor Deye');
        const statusNum = safeNumber(dev.connectStatus, 1);
        const parsed = filterUnconnectedPvInputs(
          parseDeyeDataList(dataBySn.get(sn) ?? []),
          { isOffline: statusNum === 0 }
        );
        const activeVoltages = parsed
          .map((p) => p.voltageV ?? 0)
          .filter((v) => v > 5);
        const isMicro = detectMicroinverterByModelOrVoltage(
          'deye',
          model,
          activeVoltages
        );
        if (isMicro) microCount += 1;

        const channels: ModuleChannelInfo[] = parsed.map((p) => ({
          channel: isMicro ? `Placa ${p.index}` : `String MPPT ${p.index}`,
          sublabel: `Entrada PV${p.index}`,
          voltageV: p.voltageV,
          currentA: p.currentA,
          powerW: p.powerW,
          status: 'online',
        }));

        totalChannels += channels.length;
        if (statusNum === 0) offlineIds.add(sn);

        return {
          id: sn,
          name: isMicro ? `Microinversor Deye ${sn}` : `Deye ${sn}`,
          model,
          role: isMicro ? 'microinverter' : 'inverter',
          status: statusNum === 1 ? 'online' : statusNum === 0 ? 'offline' : 'warning',
          channels,
        };
      });

      evaluateChannelHealthAcrossPlant(devices, offlineIds);
      const isMicroPlant = microCount > 0 && microCount >= devices.length / 2;

      return {
        ok: true,
        brand: 'deye',
        architectureType: isMicroPlant ? 'microinverter' : 'string_mppt',
        summaryText: isMicroPlant
          ? `${devices.length} microinversor(es) Deye · ${totalChannels} placa(s) monitorada(s)`
          : `${devices.length} inversor(es) Deye · ${totalChannels} entrada(s) MPPT`,
        note: isMicroPlant
          ? 'Telemetria real por placa via DeyeCloud (microinversores Deye).'
          : 'Inversores string/híbridos Deye monitoram por entrada MPPT (PV1–PV4), sem leitura placa a placa.',
        devices,
        fetchedAt,
      };
    }

    return {
      ok: false,
      brand: 'deye',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        'Conecte as credenciais da DeyeCloud ou SOLARMAN Business nos Secrets para consultar placas/MPPTs reais.',
    };
  } catch (err) {
    return {
      ok: false,
      brand: 'deye',
      architectureType: 'string_mppt',
      summaryText: '',
      devices: [],
      fetchedAt,
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar dispositivos na Deye / SOLARMAN.',
    };
  }
}

// ===========================================================================
// PUBLIC ENTRY POINTS WITH PER-PLANT CACHING
// ===========================================================================
export async function fetchPlantHistory(
  target: PlantQueryTarget,
  period: HistoryPeriod
): Promise<PlantHistoryResult> {
  const dp = getBrazilDateParts(target.date);
  const rawId = stripBrandPrefix(target.brand, target.externalPlantId);
  const cacheKey = `${target.brand}::${rawId}::${period}::${dp.isoDate}`;

  const cached = historyCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.result;
  }

  const fetchedAt = new Date().toISOString();
  let result: PlantHistoryResult;

  switch (target.brand) {
    case 'apsystems':
      result = await fetchApSystemsHistory(rawId, period, target.date, fetchedAt);
      break;
    case 'foxess':
      result = await fetchFoxEssHistory(
        rawId,
        target.serialNumber,
        period,
        target.date,
        fetchedAt
      );
      break;
    case 'growatt':
      result = await fetchGrowattHistory(rawId, period, target.date, fetchedAt);
      break;
    case 'goodwe':
      result = await fetchGoodWeHistory(rawId, period, target.date, fetchedAt);
      break;
    case 'deye':
      result = await fetchDeyeHistory(rawId, period, target.date, fetchedAt);
      break;
    case 'intelbras':
      result = {
        ok: false,
        brand: 'intelbras',
        period,
        unit: period === 'day' ? 'kW' : 'kWh',
        totalKwh: 0,
        peakValue: 0,
        points: [],
        source: 'Portal Intelbras Solar',
        dateLabel: target.date || getBrazilDateParts().isoDate,
        fetchedAt,
        message:
          'Geração resumida disponível no cartão da usina; histórico detalhado por curva do portal Intelbras em sincronização.',
      };
      break;
  }

  if (result.ok) {
    const ttlMs = await getEffectiveCacheTtlMs(target.brand);
    historyCache.set(cacheKey, {
      expiresAt: Date.now() + ttlMs,
      result,
    });
  }

  return result;
}

export async function fetchPlantArchitecture(
  target: PlantQueryTarget
): Promise<PlantArchitectureResult> {
  const rawId = stripBrandPrefix(target.brand, target.externalPlantId);
  const cacheKey = `${target.brand}::${rawId}`;

  const cached = architectureCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.result;
  }

  const fetchedAt = new Date().toISOString();
  let result: PlantArchitectureResult;

  switch (target.brand) {
    case 'apsystems':
      result = await fetchApSystemsArchitecture(
        rawId,
        target.dataloggerId || target.serialNumber,
        fetchedAt
      );
      break;
    case 'foxess':
      result = await fetchFoxEssArchitecture(rawId, target.serialNumber, fetchedAt);
      break;
    case 'growatt':
      result = await fetchGrowattArchitecture(rawId, fetchedAt);
      break;
    case 'goodwe':
      result = await fetchGoodWeArchitecture(rawId, fetchedAt);
      break;
    case 'deye':
      result = await fetchDeyeArchitecture(rawId, fetchedAt);
      break;
    case 'intelbras':
      result = {
        ok: false,
        brand: 'intelbras',
        architectureType: 'string_mppt',
        summaryText: 'Inversor Intelbras Solar',
        devices: [],
        fetchedAt,
        message:
          'Leitura de canais MPPT detalhados indisponível para esta sessão Intelbras Solar.',
      };
      break;
  }

  if (result.ok) {
    const ttlMs = await getEffectiveCacheTtlMs(target.brand);
    architectureCache.set(cacheKey, {
      expiresAt: Date.now() + ttlMs,
      result,
    });
  }

  return result;
}
