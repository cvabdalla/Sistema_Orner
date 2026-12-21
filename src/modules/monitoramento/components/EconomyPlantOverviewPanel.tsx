import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  BarChart3,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Coins,
  Download,
  Droplets,
  FileText,
  Info,
  Leaf,
  Loader2,
  Network,
  Percent,
  RefreshCw,
  Sun,
  TrendingUp,
  Trees,
  Unplug,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import defaultPlantHouseImg from '../../../assets/images/solar_plant_house_1797857382159.jpg';
import {
  HistoryPeriod,
  PlantHistoryResponse,
  PlantLiveMetrics,
  fetchPlantArchitectureApi,
  fetchPlantHistoryApi,
} from '../services/connectorApi';
import {
  EconomyReportProfile,
  MONTH_NAMES_SHORT,
  formatMonthKeyNumeric,
  isMonthIncluded,
} from '../services/economyReportService';
import {
  AneelTariffSnapshot,
  findDistributorTariff,
  getDistributorRenewalAlert,
} from '../services/aneelTariffService';
import {
  CityWeatherForecast,
  WeatherConditionKind,
  fetchCityWeatherForecast,
} from '../services/weatherService';
import { BRAND_CATALOG, SolarPlant } from '../types/solar';
import {
  computePlantEconomySummary,
  formatPlantLocation,
} from '../utils/plantEconomyMetrics';
import { BrandLogo } from './BrandLogo';

export type OverviewChartTab = 'day' | 'month' | 'year' | 'total' | 'period';

interface EconomyPlantOverviewPanelProps {
  plant: SolarPlant;
  profile: EconomyReportProfile;
  aneelSnapshot?: AneelTariffSnapshot | null;
  onOpenReportsTab: (preset?: 'monthly' | 'annual' | 'custom') => void;
  onSyncAnnualPointsToReport: (year: number, points: Array<{ label: string; value: number }>) => void;
  onUpdateDefaultTariff: (tariff: number) => void;
  onHydratePlantLiveMetrics?: (plantId: string, metrics: PlantLiveMetrics) => void;
}

const fmtNum = (val: number, decimals = 2) =>
  (val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);

function getBrazilTodayIso(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getBrazilCurrentHour(): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const raw = Number(parts.find((p) => p.type === 'hour')?.value);
    if (Number.isFinite(raw)) return raw === 24 ? 0 : raw;
  } catch {
    // ignore
  }
  return new Date().getHours();
}

function extractHourFromLabel(label: string): number | null {
  const m = label.trim().match(/^(\d{1,2})(?:[:hH]|$)/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  return Number.isFinite(h) && h >= 0 && h <= 23 ? h : null;
}

function shiftDateIso(iso: string, tab: OverviewChartTab, delta: number): string {
  const [yStr, mStr, dStr] = iso.split('-');
  const y = parseInt(yStr, 10) || new Date().getFullYear();
  const m = (parseInt(mStr, 10) || 1) - 1;
  const d = parseInt(dStr, 10) || 1;
  const dt = new Date(y, m, d);
  if (tab === 'day') {
    dt.setDate(dt.getDate() + delta);
  } else if (tab === 'month') {
    dt.setMonth(dt.getMonth() + delta);
  } else if (tab === 'year') {
    dt.setFullYear(dt.getFullYear() + delta);
  }
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function formatDateNavLabel(iso: string, tab: OverviewChartTab): string {
  const [y, m, d] = iso.split('-');
  if (tab === 'day') return `${d}/${m}/${y}`;
  if (tab === 'month') {
    const mIdx = Math.max(0, Math.min(11, (parseInt(m, 10) || 1) - 1));
    return `${MONTH_NAMES_SHORT[mIdx].toUpperCase()}/${y}`;
  }
  if (tab === 'year') return y;
  return 'Histórico';
}

function WeatherGlyph({ kind }: { kind: WeatherConditionKind }) {
  switch (kind) {
    case 'sun':
      return <Sun className="w-7 h-7 text-amber-500" />;
    case 'partly_cloudy':
      return <CloudSun className="w-7 h-7 text-amber-500" />;
    case 'cloudy':
      return <Cloud className="w-7 h-7 text-slate-400" />;
    case 'rain':
      return <CloudRain className="w-7 h-7 text-sky-500" />;
    case 'storm':
      return <CloudLightning className="w-7 h-7 text-indigo-500" />;
  }
}

/**
 * Circular fill gauge matching GDASH's orange wave/liquid power gauge.
 */
function PowerCircularGauge({ percentage }: { percentage: number }) {
  const clamped = Math.max(0, Math.min(100, percentage));
  // Liquid level inside 120x120 circle (r = 54, center = 60)
  const fillY = 114 - (clamped / 100) * 108;

  return (
    <div className="relative w-32 h-32 shrink-0 select-none">
      <svg viewBox="0 0 120 120" className="w-full h-full" role="img" aria-label={`Potência atual em ${fmtNum(percentage, 2)}%`}>
        <defs>
          <clipPath id="orner-power-gauge-clip">
            <circle cx="60" cy="60" r="52" />
          </clipPath>
          <linearGradient id="orner-power-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>

        {/* Outer ring */}
        <circle
          cx="60"
          cy="60"
          r="55"
          fill="none"
          stroke="#F97316"
          strokeWidth="2.5"
          opacity="0.85"
        />

        {/* Inner light base */}
        <circle
          cx="60"
          cy="60"
          r="52"
          className="fill-slate-50 dark:fill-slate-800/80"
        />

        {/* Clipped wave fill */}
        <g clipPath="url(#orner-power-gauge-clip)">
          {clamped > 0 && (
            <path
              d={`M 0 ${fillY} Q 30 ${fillY - 6} 60 ${fillY} T 120 ${fillY} L 120 120 L 0 120 Z`}
              fill="url(#orner-power-fill)"
            />
          )}
        </g>
      </svg>

      {/* Center percentage label */}
      <div className="absolute inset-0 flex items-center justify-center">
        <span
          className={`text-lg font-extrabold tabular-nums tracking-tight ${
            clamped >= 52
              ? 'text-white drop-shadow-xs'
              : 'text-slate-900 dark:text-white'
          }`}
        >
          {fmtNum(percentage, 2)}%
        </span>
      </div>
    </div>
  );
}

export const EconomyPlantOverviewPanel: React.FC<EconomyPlantOverviewPanelProps> = ({
  plant,
  profile,
  aneelSnapshot = null,
  onOpenReportsTab,
  onSyncAnnualPointsToReport,
  onUpdateDefaultTariff,
  onHydratePlantLiveMetrics,
}) => {
  const [chartTab, setChartTab] = useState<OverviewChartTab>('day');
  const [refDate, setRefDate] = useState<string>(() => getBrazilTodayIso());
  const [periodFrom, setPeriodFrom] = useState<string>(() => {
    const months = [...profile.months].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    return months[0]?.monthKey ?? getBrazilTodayIso().slice(0, 7);
  });
  const [periodTo, setPeriodTo] = useState<string>(() => profile.referenceMonth);

  const [historyData, setHistoryData] = useState<PlantHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Separate annual cache so "Produção do ano" & "PR Anual" populate automatically
  const [annualData, setAnnualData] = useState<PlantHistoryResponse | null>(null);
  const [annualLoading, setAnnualLoading] = useState(false);

  // Live architecture metrics (real microinverter power kW + lifetime total MWh)
  const [liveMetrics, setLiveMetrics] = useState<PlantLiveMetrics | null>(null);
  const [liveMetricsLoading, setLiveMetricsLoading] = useState(false);

  // Weather forecast state
  const [weather, setWeather] = useState<CityWeatherForecast | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);

  // Inline quick tariff edit
  const [editingTariff, setEditingTariff] = useState(false);
  const [tariffDraft, setTariffDraft] = useState(String(profile.defaultTariff || 0.86));

  useEffect(() => {
    setTariffDraft(String(profile.defaultTariff || 0.86));
  }, [profile.defaultTariff]);

  const externalPlantId = plant.externalClientId || plant.id;

  // Fetch live architecture telemetry (real-time inverter/microinverter power + lifetime MWh)
  useEffect(() => {
    const controller = new AbortController();
    setLiveMetrics(null);
    setLiveMetricsLoading(true);
    fetchPlantArchitectureApi({
      brand: plant.brand,
      externalPlantId,
      serialNumber: plant.serialNumber,
      dataloggerId: plant.dataloggerId,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted && res.ok && res.liveMetrics) {
          setLiveMetrics(res.liveMetrics);
          onHydratePlantLiveMetrics?.(plant.id, res.liveMetrics);
        }
      })
      .catch(() => {
        // non-blocking fallback to portfolio cached metrics
      })
      .finally(() => {
        if (!controller.signal.aborted) setLiveMetricsLoading(false);
      });
    return () => controller.abort();
  }, [
    plant.id,
    plant.brand,
    externalPlantId,
    plant.serialNumber,
    plant.dataloggerId,
    onHydratePlantLiveMetrics,
  ]);

  // Fetch current year totals automatically when plant changes
  useEffect(() => {
    const controller = new AbortController();
    const curYear = getBrazilTodayIso().slice(0, 4);
    setAnnualData(null);
    setAnnualLoading(true);
    fetchPlantHistoryApi({
      brand: plant.brand,
      externalPlantId,
      serialNumber: plant.serialNumber,
      dataloggerId: plant.dataloggerId,
      period: 'year',
      date: `${curYear}-01-01`,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted && res.ok) {
          setAnnualData(res);
        }
      })
      .catch(() => {
        // silently ignore; UI falls back to saved profile or '—'
      })
      .finally(() => {
        if (!controller.signal.aborted) setAnnualLoading(false);
      });
    return () => controller.abort();
  }, [plant.id, plant.brand, externalPlantId, plant.serialNumber, plant.dataloggerId]);

  // Fetch weather forecast for plant city
  useEffect(() => {
    const controller = new AbortController();
    setWeather(null);
    if (!plant.city || plant.city === '—') return;
    setWeatherLoading(true);
    fetchCityWeatherForecast(plant.city, plant.state, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setWeather(res);
      })
      .finally(() => {
        if (!controller.signal.aborted) setWeatherLoading(false);
      });
    return () => controller.abort();
  }, [plant.city, plant.state]);

  // Fetch active chart history when tab is day / month / year
  const loadChartHistory = useCallback(
    async (signal?: AbortSignal) => {
      if (chartTab === 'total' || chartTab === 'period') {
        setHistoryData(null);
        setHistoryError(null);
        setHistoryLoading(false);
        return;
      }
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const res = await fetchPlantHistoryApi({
          brand: plant.brand,
          externalPlantId,
          serialNumber: plant.serialNumber,
          dataloggerId: plant.dataloggerId,
          period: chartTab as HistoryPeriod,
          date: refDate,
          signal,
        });
        if (signal?.aborted) return;
        setHistoryData(res);
        if (!res.ok) {
          setHistoryError(
            res.message || 'O portal não retornou leituras para este período.',
          );
        }
      } catch (err) {
        if (signal?.aborted) return;
        setHistoryError(
          err instanceof Error ? err.message : 'Erro ao consultar dados no portal.',
        );
      } finally {
        if (!signal?.aborted) setHistoryLoading(false);
      }
    },
    [
      chartTab,
      refDate,
      plant.brand,
      externalPlantId,
      plant.serialNumber,
      plant.dataloggerId,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadChartHistory(controller.signal);
    return () => controller.abort();
  }, [loadChartHistory]);

  const annualKwhTotal = useMemo(() => {
    if (annualData?.ok && annualData.totalKwh > 0) return annualData.totalKwh;
    if (annualData?.ok && annualData.points.length > 0) {
      const sum = annualData.points.reduce((s, p) => s + (Number(p.value) || 0), 0);
      return sum > 0 ? sum : null;
    }
    return null;
  }, [annualData]);

  const effectivePlant = useMemo<SolarPlant>(() => {
    if (!liveMetrics) return plant;
    return {
      ...plant,
      currentPowerKw:
        typeof liveMetrics.currentPowerKw === 'number'
          ? liveMetrics.currentPowerKw
          : plant.currentPowerKw,
      todayEnergyKwh:
        typeof liveMetrics.todayEnergyKwh === 'number' && liveMetrics.todayEnergyKwh > 0
          ? liveMetrics.todayEnergyKwh
          : plant.todayEnergyKwh,
      monthEnergyKwh:
        typeof liveMetrics.monthEnergyKwh === 'number' && liveMetrics.monthEnergyKwh > 0
          ? liveMetrics.monthEnergyKwh
          : plant.monthEnergyKwh,
      totalEnergyMwh:
        typeof liveMetrics.totalEnergyMwh === 'number' && liveMetrics.totalEnergyMwh > 0
          ? liveMetrics.totalEnergyMwh
          : plant.totalEnergyMwh,
    };
  }, [plant, liveMetrics]);

  const matchedDistributor = useMemo(
    () =>
      findDistributorTariff(
        aneelSnapshot,
        profile.distributorCode,
        effectivePlant.city,
        effectivePlant.state,
      ),
    [aneelSnapshot, profile.distributorCode, effectivePlant.city, effectivePlant.state],
  );

  const renewalAlert = useMemo(
    () => getDistributorRenewalAlert(matchedDistributor),
    [matchedDistributor],
  );

  const summary = useMemo(
    () =>
      computePlantEconomySummary(
        effectivePlant,
        profile,
        annualKwhTotal,
        matchedDistributor?.grossTariffBrlPerKwh ?? null,
      ),
    [effectivePlant, profile, annualKwhTotal, matchedDistributor],
  );

  useEffect(() => {
    setTariffDraft(String(summary.tariffBrl));
  }, [summary.tariffBrl]);

  // Build chart series depending on selected tab
  const chartSeries = useMemo(() => {
    if (chartTab === 'total') {
      // Aggregate saved profile months by year, plus live current year if available
      const byYear = new Map<string, number>();
      for (const m of profile.months) {
        if (!isMonthIncluded(m) || m.generationKwh <= 0) continue;
        const y = m.monthKey.slice(0, 4);
        byYear.set(y, (byYear.get(y) ?? 0) + m.generationKwh);
      }
      const curYear = getBrazilTodayIso().slice(0, 4);
      if (annualKwhTotal && annualKwhTotal > 0) {
        byYear.set(curYear, Math.max(byYear.get(curYear) ?? 0, annualKwhTotal));
      }
      const entries = Array.from(byYear.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([label, value]) => ({
          label,
          value: Number((value / 1000).toFixed(2)),
        }));
      if (entries.length === 0 && effectivePlant.totalEnergyMwh > 0) {
        return [{ label: 'Acumulado', value: Number(effectivePlant.totalEnergyMwh.toFixed(2)) }];
      }
      return entries;
    }

    if (chartTab === 'period') {
      return [...profile.months]
        .filter(
          (m) =>
            m.monthKey >= periodFrom &&
            m.monthKey <= periodTo &&
            (m.generationKwh > 0 || isMonthIncluded(m)),
        )
        .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
        .map((m) => ({
          label: formatMonthKeyNumeric(m.monthKey),
          value: Number((m.generationKwh || 0).toFixed(2)),
        }));
    }

    if (historyData?.ok && Array.isArray(historyData.points)) {
      const mapped = historyData.points.map((pt) => ({
        label: pt.label,
        value: Number((Number(pt.value) || 0).toFixed(3)),
      }));

      // Trim trailing future 0-values when viewing today's hourly curve so it doesn't crash vertically
      if (chartTab === 'day' && refDate === getBrazilTodayIso() && mapped.length > 2) {
        const curHour = getBrazilCurrentHour();
        let lastKeepIdx = -1;
        for (let i = 0; i < mapped.length; i += 1) {
          const h = extractHourFromLabel(mapped[i].label);
          if (mapped[i].value > 0 || (h !== null && h <= curHour)) {
            lastKeepIdx = i;
          }
        }
        if (lastKeepIdx >= 0 && lastKeepIdx < mapped.length - 1) {
          return mapped.slice(0, lastKeepIdx + 1);
        }
      }
      return mapped;
    }
    return [];
  }, [
    chartTab,
    refDate,
    historyData,
    profile.months,
    annualKwhTotal,
    effectivePlant.totalEnergyMwh,
    periodFrom,
    periodTo,
  ]);

  const chartUnit =
    chartTab === 'total'
      ? 'MWh'
      : chartTab === 'period'
      ? 'kWh'
      : historyData?.unit || (chartTab === 'day' ? 'kW' : 'kWh');

  const handleExportChartCsv = () => {
    if (chartSeries.length === 0) return;
    const header = `Periodo;Valor (${chartUnit})`;
    const rows = chartSeries.map((pt) => `${pt.label};${pt.value}`);
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `geracao-${(effectivePlant.plantName || effectivePlant.clientName || 'usina').replace(/\s+/g, '-').toLowerCase()}-${chartTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const displayName = effectivePlant.plantName || effectivePlant.clientName || 'Usina Solar';
  const locationLine = formatPlantLocation(effectivePlant.city, effectivePlant.state);

  const statusBadge =
    summary.category === 'normal' ? (
      <div className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
        <span className="w-6 h-6 rounded-full bg-emerald-500/15 flex items-center justify-center">
          <CheckCircle2 className="w-4 h-4" />
        </span>
        <span>Normal</span>
      </div>
    ) : summary.category === 'alarm' ? (
      <div className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-bold text-sm">
        <span className="w-6 h-6 rounded-full bg-red-500/15 flex items-center justify-center">
          <AlertOctagon className="w-4 h-4" />
        </span>
        <span>Alarme</span>
      </div>
    ) : summary.category === 'offline' ? (
      <div className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-bold text-sm">
        <span className="w-6 h-6 rounded-full bg-slate-500/15 flex items-center justify-center">
          <WifiOff className="w-4 h-4" />
        </span>
        <span>Offline</span>
      </div>
    ) : (
      <div className="inline-flex items-center gap-1.5 text-orange-600 dark:text-orange-400 font-bold text-sm">
        <span className="w-6 h-6 rounded-full bg-orange-500/15 flex items-center justify-center">
          <Unplug className="w-4 h-4" />
        </span>
        <span>Sem Comunicação</span>
      </div>
    );

  return (
    <div className="space-y-4">
      {/* TOP 3-CARD ROW: Plant Identity + Live Power Gauge + Production Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Card 1: Plant Identity (GDASH-inspired photo + city + portal + status) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex gap-3.5 items-stretch overflow-hidden">
          <div className="w-24 xl:w-28 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 shrink-0 self-stretch">
            <img
              src={defaultPlantHouseImg}
              alt={`Foto da usina ${displayName}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover min-h-[124px]"
            />
          </div>
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                {displayName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {locationLine ? `${locationLine} - Brasil` : 'Brasil'}
              </p>
              <div className="flex items-center gap-1.5 mt-2">
                <BrandLogo brand={effectivePlant.brand} size="sm" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                  {BRAND_CATALOG[effectivePlant.brand]?.name ?? effectivePlant.brand}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              {statusBadge}
              <button
                type="button"
                onClick={() => onOpenReportsTab('monthly')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                Gerar PDF
              </button>
            </div>
          </div>
        </div>

        {/* Card 2: Live Power Gauge (Circular Orange Gauge + Atual / Pico) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-around gap-4">
          <PowerCircularGauge percentage={summary.powerPct} />

          <div className="flex-1 min-w-0 space-y-3 text-center sm:text-left">
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Potência atual:
              </span>
              <span className="block text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {fmtNum(effectivePlant.currentPowerKw, 3)} kW
              </span>
            </div>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Potência de pico:
              </span>
              <span className="block text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {effectivePlant.installedKwp > 0 ? `${fmtNum(effectivePlant.installedKwp, 2)} kWp` : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: Production Summary (Dia / Mês / Ano / Total) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between divide-y divide-slate-100 dark:divide-slate-800">
          <div className="pb-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Sun className="w-4 h-4 text-orange-500 shrink-0" />
              Produção do dia:
            </span>
            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {fmtNum(effectivePlant.todayEnergyKwh, 3)} kWh
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Calendar className="w-4 h-4 text-orange-500 shrink-0" />
              Produção do mês:
            </span>
            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {fmtNum(effectivePlant.monthEnergyKwh, 3)} kWh
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <BarChart3 className="w-4 h-4 text-orange-500 shrink-0" />
              Produção do ano:
            </span>
            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {annualLoading && summary.yearGenerationMwh === null ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
              ) : summary.yearGenerationMwh !== null ? (
                `${fmtNum(summary.yearGenerationMwh, 4)} MWh`
              ) : (
                '—'
              )}
            </span>
          </div>

          <div className="pt-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Network className="w-4 h-4 text-orange-500 shrink-0" />
              Produção total:
            </span>
            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {liveMetricsLoading && effectivePlant.totalEnergyMwh <= 0 ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
              ) : effectivePlant.totalEnergyMwh > 0 ? (
                `${fmtNum(effectivePlant.totalEnergyMwh, 4)} MWh`
              ) : (
                '—'
              )}
            </span>
          </div>
        </div>
      </div>

      {/* MIDDLE ROW: Energy Balance Chart (8 cols) + Performance Ratio (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Interactive Generation Chart */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Balanço Energético
              </h3>
            </div>

            {/* Period Tabs */}
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 overflow-x-auto max-w-full">
              {(
                [
                  { id: 'day', label: 'Dia' },
                  { id: 'month', label: 'Mês' },
                  { id: 'year', label: 'Ano' },
                  { id: 'total', label: 'Total' },
                  { id: 'period', label: 'Período' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChartTab(tab.id)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    chartTab === tab.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Date Navigator / Custom Range + Export */}
            <div className="flex items-center gap-1.5">
              {(chartTab === 'day' || chartTab === 'month' || chartTab === 'year') && (
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setRefDate((d) => shiftDateIso(d, chartTab, -1))}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    aria-label="Período anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                    {formatDateNavLabel(refDate, chartTab)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRefDate((d) => shiftDateIso(d, chartTab, 1))}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    aria-label="Próximo período"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {chartTab === 'period' && (
                <div className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="month"
                    value={periodFrom}
                    onChange={(e) => setPeriodFrom(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 text-xs tabular-nums"
                  />
                  <span className="text-slate-400">a</span>
                  <input
                    type="month"
                    value={periodTo}
                    onChange={(e) => setPeriodTo(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 text-xs tabular-nums"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleExportChartCsv}
                disabled={chartSeries.length === 0}
                title="Baixar dados do gráfico em CSV"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              {(chartTab === 'day' || chartTab === 'month' || chartTab === 'year') && (
                <button
                  type="button"
                  onClick={() => void loadChartHistory()}
                  disabled={historyLoading}
                  title="Recarregar dados do portal"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          {/* Chart Canvas */}
          <div className="h-[250px] w-full">
            {historyLoading ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
                <span className="text-xs font-medium">
                  Consultando histórico real em {BRAND_CATALOG[plant.brand]?.name ?? plant.brand}...
                </span>
              </div>
            ) : chartSeries.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {historyError ||
                    (chartTab === 'period'
                      ? 'Nenhum mês com geração preenchida neste intervalo.'
                      : 'Sem leituras retornadas pelo portal para esta data.')}
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-md">
                  {chartTab === 'period'
                    ? 'Abra a aba Relatórios & PDF para importar as faturas em PDF ou puxar o ano da API.'
                    : 'Você pode navegar para outra data ou alternar para Mês / Ano acima.'}
                </p>
              </div>
            ) : chartTab === 'day' ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartSeries}
                  margin={{ top: 10, right: 12, left: 4, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="ornerDayArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F97316" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#F97316" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={22}
                  />
                  <YAxis
                    width={58}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    unit={` ${chartUnit}`}
                  />
                  <Tooltip
                    formatter={(val: number) => [`${fmtNum(val, 2)} ${chartUnit}`, 'Geração']}
                    contentStyle={{
                      borderRadius: '0.75rem',
                      borderColor: '#E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#EA580C"
                    strokeWidth={2}
                    fill="url(#ornerDayArea)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartSeries}
                  margin={{ top: 10, right: 12, left: -10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    formatter={(val: number) => [`${fmtNum(val, 2)} ${chartUnit}`, 'Produção']}
                    contentStyle={{
                      borderRadius: '0.75rem',
                      borderColor: '#E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="value"
                    fill="#F97316"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Footer helper inside chart card */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {historyData?.ok && historyData.totalKwh > 0 && (chartTab === 'day' || chartTab === 'month' || chartTab === 'year')
                ? `Total no período: ${fmtNum(historyData.totalKwh, 2)} kWh`
                : chartTab === 'period'
                ? `${chartSeries.length} mês(es) exibidos no período`
                : `Fonte: ${BRAND_CATALOG[plant.brand]?.portal ?? plant.portalName}`}
            </span>

            {annualData?.ok && annualData.points.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const y = parseInt(getBrazilTodayIso().slice(0, 4), 10) || new Date().getFullYear();
                  onSyncAnnualPointsToReport(y, annualData.points);
                }}
                className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
              >
                Importar geração de {getBrazilTodayIso().slice(0, 4)} para o Relatório →
              </button>
            )}
          </div>
        </div>

        {/* Performance Ratio Card (4 cols) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0">
                <Percent className="w-4 h-4" />
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Performance Ratio
              </h3>
            </div>
            <span
              title="Relação entre geração real e expectativa sazonal calibrada para a potência instalada (kWp)."
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-help"
            >
              <Info className="w-4 h-4" />
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 my-auto py-8 text-center">
            <div className="flex flex-col items-center justify-center gap-2">
              <CalendarDays className="w-7 h-7 text-orange-500" />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Mensal
              </span>
              <span className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {summary.prMonthlyPct !== null ? `${fmtNum(summary.prMonthlyPct, 2)}%` : '—'}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center gap-2 border-l border-slate-100 dark:border-slate-800">
              <BarChart3 className="w-7 h-7 text-orange-500" />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Anual
              </span>
              <span className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {annualLoading && summary.prAnnualPct === null ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                ) : summary.prAnnualPct !== null ? (
                  `${fmtNum(summary.prAnnualPct, 2)}%`
                ) : (
                  '—'
                )}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="truncate">
              Base: {effectivePlant.installedKwp > 0 ? `${fmtNum(effectivePlant.installedKwp, 2)} kWp` : '—'}
              {summary.matchedLocationLabel ? ` · ${summary.matchedLocationLabel}` : ''}
            </span>
            <button
              type="button"
              onClick={() => onOpenReportsTab('annual')}
              className="font-semibold text-orange-600 dark:text-orange-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Comparativo anual →
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM 3-CARD ROW: Previsão do Tempo + Economia + Benefícios Ambientais */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Card 1: Previsão (Weather Forecast via Open-Meteo) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0">
                <Sun className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                  Previsão
                </h3>
                {weather?.cityLabel && (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {weather.cityLabel}
                  </span>
                )}
              </div>
            </div>
          </div>

          {weatherLoading ? (
            <div className="grid grid-cols-3 gap-2 py-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : weather && weather.days.length > 0 ? (
            <div className="grid grid-cols-3 gap-2 text-center py-2">
              {weather.days.map((day, idx) => (
                <div
                  key={day.dateIso}
                  className="flex flex-col items-center justify-between gap-1.5 px-1.5 py-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-800/50"
                >
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {day.dayLabel}
                  </span>
                  <WeatherGlyph kind={day.kind} />
                  <div className="tabular-nums text-xs font-bold text-slate-900 dark:text-white">
                    {idx === 0 ? `${day.tempMax}°C` : `${day.tempMax}° | ${day.tempMin}°`}
                  </div>
                  {day.rainProbPct !== null ? (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      <Droplets className="w-3 h-3 text-sky-500" />
                      {day.rainProbPct}%
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight line-clamp-1">
                      {day.conditionLabel}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Previsão indisponível para esta localização.
            </div>
          )}
        </div>

        {/* Card 2: Economia (Hoje / Este mês / Total) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0">
                <Coins className="w-4 h-4" />
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Economia
              </h3>
            </div>

            {editingTariff ? (
              <div className="inline-flex items-center gap-1">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tariffDraft}
                  onChange={(e) => setTariffDraft(e.target.value)}
                  className="w-16 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold tabular-nums text-right"
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFloat(tariffDraft);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      onUpdateDefaultTariff(parsed);
                    }
                    setEditingTariff(false);
                  }}
                  className="px-2 py-0.5 rounded bg-orange-600 text-white text-[11px] font-semibold cursor-pointer"
                >
                  OK
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingTariff(true)}
                title="Clique para ajustar a tarifa base (R$/kWh) ou gerencie a distribuidora ANEEL na aba Informações"
                className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 tabular-nums cursor-pointer text-right"
              >
                Tarifa: {fmtCurrency(summary.tariffBrl)}/kWh
                <span className="block text-[10px] text-sky-600 dark:text-sky-400 font-semibold">
                  {profile.tariffSource === 'manual'
                    ? 'Manual'
                    : profile.tariffSource === 'bill'
                    ? 'Fatura PDF'
                    : matchedDistributor
                    ? `ANEEL · ${matchedDistributor.displayName}`
                    : 'Estimada'}
                </span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 my-auto">
            <div className="py-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Sun className="w-4 h-4 text-orange-500 shrink-0" />
                Hoje
              </span>
              <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {fmtCurrency(summary.economyTodayBrl)}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Calendar className="w-4 h-4 text-orange-500 shrink-0" />
                Este mês
              </span>
              <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {fmtCurrency(summary.economyMonthBrl)}
              </span>
            </div>

            <div className="pt-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Coins className="w-4 h-4 text-emerald-600 shrink-0" />
                Total acumulado
              </span>
              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {fmtCurrency(summary.economyTotalBrl)}
              </span>
            </div>
          </div>
          {renewalAlert && (
            <p className="text-[10px] text-amber-700 dark:text-amber-400 pt-2 border-t border-slate-100 dark:border-slate-800">
              {renewalAlert.message}
            </p>
          )}
        </div>

        {/* Card 3: Benefícios Ambientais */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0">
              <Leaf className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Benefícios Ambientais
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-4 my-auto py-3 text-center">
            <div className="flex flex-col items-center gap-1.5">
              <span className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Cloud className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight">
                Emissão de CO₂ Evitada
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                {fmtNum(summary.co2TonsAvoided, 2)} tCO₂e
              </span>
            </div>

            <div className="flex flex-col items-center gap-1.5 border-l border-slate-100 dark:border-slate-800 pl-2">
              <span className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Trees className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight">
                Árvores Equivalentes Plantadas
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                {fmtNum(summary.treesEquivalent, 2)}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center tabular-nums">
            {effectivePlant.totalEnergyMwh > 0
              ? `Baseado na produção total de ${fmtNum(effectivePlant.totalEnergyMwh, 4)} MWh`
              : summary.yearGenerationMwh && summary.yearGenerationMwh > 0
              ? `Baseado na produção do ano (${fmtNum(summary.yearGenerationMwh, 4)} MWh)`
              : 'Aguardando leitura acumulada do portal'}
          </p>
        </div>
      </div>
    </div>
  );
};
