import {
  AlertTriangle,
  Calendar,
  Cpu,
  LayoutGrid,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
import {
  HistoryPeriod,
  PlantArchitectureResponse,
  PlantHistoryResponse,
  PlantLiveMetrics,
  fetchPlantArchitectureApi,
  fetchPlantHistoryApi,
} from '../services/connectorApi';
import { BRAND_CATALOG, SolarPlant } from '../types/solar';
import {
  formatInt,
  formatNumber,
  formatShortDateTime,
} from '../utils/formatters';
import {
  computePerformanceRatioPct,
  getBrazilSolarDayFraction,
  getExpectedDailyKwh,
  getExpectedTodaySoFarKwh,
  resolveTodayReferenceDate,
} from '../utils/solarPerformance';
import { BrandLogo } from './BrandLogo';
import { SolarPanelModule } from './SolarPanelModule';
import { BrandLabel, StatusIndicator } from './StatusIndicator';

interface PlantDetailDrawerProps {
  plant: SolarPlant | null;
  isLiveApi: boolean;
  onClose: () => void;
  onHydratePlantMetrics?: (plantId: string, metrics: PlantLiveMetrics) => void;
}

const PERIOD_OPTIONS: Array<{ id: HistoryPeriod; label: string }> = [
  { id: 'day', label: 'Dia' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mês' },
  { id: 'year', label: 'Ano' },
];

const MONTH_ABBR_PT = [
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

export function PlantDetailDrawer({
  plant,
  isLiveApi,
  onClose,
  onHydratePlantMetrics,
}: PlantDetailDrawerProps) {
  const [period, setPeriod] = useState<HistoryPeriod>('day');
  const [refDate, setRefDate] = useState<string>(() => getBrazilTodayIso());

  const [historyData, setHistoryData] = useState<PlantHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [archData, setArchData] = useState<PlantArchitectureResponse | null>(null);
  const [archLoading, setArchLoading] = useState(false);
  const [archError, setArchError] = useState<string | null>(null);
  const [archRefreshTick, setArchRefreshTick] = useState(0);

  const plantId = plant?.id ?? null;
  const plantBrand = plant?.brand ?? null;
  const externalPlantId = plant ? plant.externalClientId || plant.id : null;
  const plantSerial = plant?.serialNumber;
  const plantDatalogger = plant?.dataloggerId;

  // Reset filters when opening a different plant
  useEffect(() => {
    if (!plantId) return;
    setPeriod('day');
    setRefDate(getBrazilTodayIso());
    setHistoryData(null);
    setHistoryError(null);
    setArchData(null);
    setArchError(null);
  }, [plantId]);

  // Close on Escape
  useEffect(() => {
    if (!plantId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [plantId, onClose]);

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      if (!plantId || !plantBrand || !externalPlantId || !isLiveApi) return;
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const res = await fetchPlantHistoryApi({
          brand: plantBrand,
          externalPlantId,
          serialNumber: plantSerial,
          dataloggerId: plantDatalogger,
          period,
          date: refDate,
          signal,
        });
        if (signal?.aborted) return;
        setHistoryData(res);
        if (!res.ok) {
          setHistoryError(
            res.message || 'Não foi possível carregar o histórico real deste período.'
          );
        } else if (onHydratePlantMetrics && res.totalKwh > 0) {
          const todayIso = getBrazilTodayIso();
          if (period === 'day' && refDate === todayIso) {
            onHydratePlantMetrics(plantId, { todayEnergyKwh: res.totalKwh });
          } else if (period === 'month' && refDate.slice(0, 7) === todayIso.slice(0, 7)) {
            onHydratePlantMetrics(plantId, { monthEnergyKwh: Math.round(res.totalKwh) });
          }
        }
      } catch (err) {
        if (signal?.aborted) return;
        setHistoryError(
          err instanceof Error ? err.message : 'Erro ao consultar histórico.'
        );
      } finally {
        if (!signal?.aborted) {
          setHistoryLoading(false);
        }
      }
    },
    [
      plantId,
      plantBrand,
      externalPlantId,
      plantSerial,
      plantDatalogger,
      isLiveApi,
      period,
      refDate,
      onHydratePlantMetrics,
    ]
  );

  // Fetch period history on demand when plant/period/refDate changes
  useEffect(() => {
    if (!plantId || !isLiveApi) return;
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [plantId, isLiveApi, loadHistory]);

  // Fetch microinverters / MPPT strings on demand when drawer opens
  useEffect(() => {
    if (!plantId || !plantBrand || !externalPlantId || !isLiveApi) return;
    const controller = new AbortController();
    setArchLoading(true);
    setArchError(null);

    fetchPlantArchitectureApi({
      brand: plantBrand,
      externalPlantId,
      serialNumber: plantSerial,
      dataloggerId: plantDatalogger,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setArchData(res);
        if (res.ok && res.liveMetrics && onHydratePlantMetrics) {
          onHydratePlantMetrics(plantId, res.liveMetrics);
        }
        if (!res.ok) {
          setArchError(
            res.message || 'Detalhamento de módulos/MPPT indisponível nesta usina.'
          );
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setArchError(
          err instanceof Error
            ? err.message
            : 'Erro ao consultar módulos/MPPT do fabricante.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setArchLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    plantId,
    plantBrand,
    externalPlantId,
    plantSerial,
    plantDatalogger,
    isLiveApi,
    archRefreshTick,
    onHydratePlantMetrics,
  ]);

  if (!plant) return null;

  const brandMeta = BRAND_CATALOG[plant.brand];

  const todayIso = getBrazilTodayIso();
  const liveM = archData?.ok ? archData.liveMetrics : undefined;
  const displayCurrentPowerKw =
    typeof liveM?.currentPowerKw === 'number' && liveM.currentPowerKw > 0
      ? liveM.currentPowerKw
      : plant.currentPowerKw;
  const displayTodayKwh =
    typeof liveM?.todayEnergyKwh === 'number' && liveM.todayEnergyKwh > 0
      ? liveM.todayEnergyKwh
      : isLiveApi &&
          historyData?.ok &&
          period === 'day' &&
          refDate === todayIso &&
          historyData.totalKwh > 0
        ? historyData.totalKwh
        : plant.todayEnergyKwh;
  const displayMonthKwh =
    typeof liveM?.monthEnergyKwh === 'number' && liveM.monthEnergyKwh > 0
      ? liveM.monthEnergyKwh
      : isLiveApi &&
          historyData?.ok &&
          period === 'month' &&
          refDate.slice(0, 7) === todayIso.slice(0, 7) &&
          historyData.totalKwh > 0
        ? Math.round(historyData.totalKwh)
        : plant.monthEnergyKwh;
  const displayTotalMwh =
    typeof liveM?.totalEnergyMwh === 'number' && liveM.totalEnergyMwh > 0
      ? liveM.totalEnergyMwh
      : plant.totalEnergyMwh;

  // Build fallback series when brand is not live yet (preview mode)
  const previewPoints =
    period === 'day'
      ? plant.hourlyCurve.map((p) => ({
          label: p.hour,
          value: p.kw,
          sublabel: `Prévia · ${p.hour}`,
        }))
      : period === 'week'
        ? plant.dailyHistory.slice(-7).map((p) => ({
            label: p.label,
            value: p.kwh,
            sublabel: p.date,
          }))
        : period === 'month'
          ? plant.dailyHistory.map((p) => ({
              label: p.label,
              value: p.kwh,
              sublabel: p.date,
            }))
          : plant.monthlyHistory.map((p) => ({
              label: p.month,
              value: p.kwh,
              sublabel: p.month,
            }));

  const chartPoints =
    isLiveApi && historyData?.ok ? historyData.points : !isLiveApi ? previewPoints : [];
  const chartUnit =
    isLiveApi && historyData?.ok
      ? historyData.unit
      : period === 'day'
        ? 'kW'
        : 'kWh';
  const periodTotalKwh =
    isLiveApi && historyData?.ok
      ? historyData.totalKwh
      : previewPoints.reduce((acc, p) => acc + p.value, 0);
  const periodPeak =
    isLiveApi && historyData?.ok
      ? historyData.peakValue
      : previewPoints.length > 0
        ? Math.max(...previewPoints.map((p) => p.value))
        : 0;

  const isTodaySelected = refDate === todayIso;
  const isSameMonthSelected = refDate.slice(0, 7) === todayIso.slice(0, 7);
  const [refY = '2026', refM = '01', refD = '01'] = refDate.split('-');
  const shortBrDate = `${refD}/${refM}`;
  const monthAbbrYear = `${MONTH_ABBR_PT[Math.max(0, Number(refM) - 1)] ?? refM}/${refY}`;

  // Dynamic KPI cards that match the active date & period filter
  const isHistoricalLoading = historyLoading && !(period === 'day' && isTodaySelected);
  const expectedForSelectedMonthDay =
    getExpectedDailyKwh(plant.installedKwp, refDate) || plant.expectedTodayKwh;
  const hasExpectedDaily = expectedForSelectedMonthDay > 0.1;
  const todayRefDate = resolveTodayReferenceDate(plant.lastSyncAt);
  const todaySolarFraction = getBrazilSolarDayFraction(todayRefDate);
  const expectedTodaySoFar = getExpectedTodaySoFarKwh(
    expectedForSelectedMonthDay,
    todayRefDate
  );

  interface KpiCardSpec {
    label: string;
    value: string;
    subtext: string;
  }

  let kpiCards: [KpiCardSpec, KpiCardSpec, KpiCardSpec];
  let prSummaryText: string;

  if (period === 'day' && isTodaySelected) {
    const todayPr =
      plant.status === 'offline'
        ? 0
        : expectedTodaySoFar > 0.2
          ? computePerformanceRatioPct(displayTodayKwh, expectedTodaySoFar)
          : plant.performanceRatio;
    const isDayComplete = todaySolarFraction >= 0.99;
    kpiCards = [
      {
        label: 'Potência Agora',
        value: `${formatNumber(displayCurrentPowerKw, 2)} kW`,
        subtext: `de ${formatNumber(plant.installedKwp, 2)} kWp`,
      },
      {
        label: 'Geração Hoje',
        value: `${formatNumber(displayTodayKwh, 1)} kWh`,
        subtext: isDayComplete
          ? `Esperado no dia: ${formatNumber(expectedForSelectedMonthDay, 1)} kWh`
          : `Esperado até agora: ${formatNumber(expectedTodaySoFar, 1)} kWh (dia: ${formatNumber(expectedForSelectedMonthDay, 1)})`,
      },
      {
        label: 'Mês Atual / Total',
        value: `${formatInt(displayMonthKwh)} kWh`,
        subtext: `${formatNumber(displayTotalMwh, 2)} MWh acum.`,
      },
    ];
    prSummaryText =
      todayPr >= 0
        ? `Desempenho hoje: ${todayPr}% · Leitura: ${formatShortDateTime(plant.lastSyncAt)}`
        : `Leitura: ${formatShortDateTime(plant.lastSyncAt)}`;
  } else if (period === 'day') {
    const dayPr = hasExpectedDaily
      ? computePerformanceRatioPct(periodTotalKwh, expectedForSelectedMonthDay)
      : plant.performanceRatio;
    kpiCards = [
      {
        label: `Pico em ${shortBrDate}`,
        value: isHistoricalLoading
          ? '...'
          : `${formatNumber(periodPeak, 2)} ${chartUnit}`,
        subtext: `de ${formatNumber(plant.installedKwp, 2)} kWp`,
      },
      {
        label: `Geração em ${shortBrDate}`,
        value: isHistoricalLoading ? '...' : `${formatNumber(periodTotalKwh, 1)} kWh`,
        subtext: `Esperado no dia: ${formatNumber(expectedForSelectedMonthDay, 1)} kWh`,
      },
      {
        label: 'Acumulado Total',
        value: `${formatNumber(displayTotalMwh, 2)} MWh`,
        subtext: `Mês atual: ${formatInt(displayMonthKwh)} kWh`,
      },
    ];
    prSummaryText = isHistoricalLoading
      ? `Consultando ${shortBrDate}...`
      : `Desempenho em ${shortBrDate}: ${Math.max(0, dayPr)}% · Leitura: ${formatShortDateTime(plant.lastSyncAt)}`;
  } else if (period === 'week') {
    const dayCount = Math.max(1, chartPoints.length || 7);
    const effectiveDays = isTodaySelected
      ? Math.max(1, dayCount - 1 + todaySolarFraction)
      : dayCount;
    const avgPerDay = periodTotalKwh / effectiveDays;
    const weekPr = hasExpectedDaily
      ? computePerformanceRatioPct(avgPerDay, expectedForSelectedMonthDay)
      : plant.performanceRatio;
    kpiCards = [
      {
        label: 'Melhor Dia (7d)',
        value: isHistoricalLoading ? '...' : `${formatNumber(periodPeak, 1)} kWh`,
        subtext: isHistoricalLoading
          ? 'Calculando média...'
          : `Média: ${formatNumber(avgPerDay, 1)} kWh/dia`,
      },
      {
        label: 'Geração (7 dias)',
        value: isHistoricalLoading ? '...' : `${formatNumber(periodTotalKwh, 1)} kWh`,
        subtext: `até ${shortBrDate}`,
      },
      {
        label: 'Acumulado Total',
        value: `${formatNumber(displayTotalMwh, 2)} MWh`,
        subtext: `Mês atual: ${formatInt(displayMonthKwh)} kWh`,
      },
    ];
    prSummaryText = isHistoricalLoading
      ? 'Consultando semana...'
      : `Desempenho médio (7d): ${Math.max(0, weekPr)}% · Leitura: ${formatShortDateTime(plant.lastSyncAt)}`;
  } else if (period === 'month') {
    const elapsedDays = isSameMonthSelected
      ? Math.max(
          0.25,
          Math.max(0, Number(todayIso.slice(8, 10)) - 1) + todaySolarFraction
        )
      : Math.max(1, chartPoints.length || 30);
    const avgPerDay = periodTotalKwh / elapsedDays;
    const expectedMonthSoFar = expectedForSelectedMonthDay * elapsedDays;
    const monthPr = hasExpectedDaily
      ? computePerformanceRatioPct(periodTotalKwh, expectedMonthSoFar)
      : plant.performanceRatio;
    kpiCards = [
      {
        label: `Melhor Dia (${monthAbbrYear})`,
        value: isHistoricalLoading ? '...' : `${formatNumber(periodPeak, 1)} kWh`,
        subtext: isHistoricalLoading
          ? 'Calculando média...'
          : `Média: ${formatNumber(avgPerDay, 1)} kWh/dia`,
      },
      {
        label: `Geração (${monthAbbrYear})`,
        value: isHistoricalLoading
          ? '...'
          : `${formatInt(Math.round(periodTotalKwh))} kWh`,
        subtext: `Esperado: ~${formatInt(Math.round(expectedMonthSoFar))} kWh`,
      },
      {
        label: 'Acumulado Total',
        value: `${formatNumber(displayTotalMwh, 2)} MWh`,
        subtext: `Agora: ${formatNumber(displayCurrentPowerKw, 2)} kW`,
      },
    ];
    prSummaryText = isHistoricalLoading
      ? `Consultando ${monthAbbrYear}...`
      : `Desempenho em ${monthAbbrYear}: ${Math.max(0, monthPr)}% · Leitura: ${formatShortDateTime(plant.lastSyncAt)}`;
  } else {
    const activeMonths = chartPoints.filter((p) => p.value > 0).length || 1;
    const avgPerMonth = periodTotalKwh / activeMonths;
    kpiCards = [
      {
        label: `Melhor Mês (${refY})`,
        value: isHistoricalLoading
          ? '...'
          : `${formatInt(Math.round(periodPeak))} kWh`,
        subtext: isHistoricalLoading
          ? 'Calculando média...'
          : `Média: ${formatInt(Math.round(avgPerMonth))} kWh/mês`,
      },
      {
        label: `Geração em ${refY}`,
        value: isHistoricalLoading
          ? '...'
          : periodTotalKwh >= 1000
            ? `${formatNumber(periodTotalKwh / 1000, 2)} MWh`
            : `${formatInt(Math.round(periodTotalKwh))} kWh`,
        subtext: isHistoricalLoading
          ? `Ano ${refY}`
          : `${formatInt(Math.round(periodTotalKwh))} kWh no ano`,
      },
      {
        label: 'Acumulado Total',
        value: `${formatNumber(displayTotalMwh, 2)} MWh`,
        subtext: `Agora: ${formatNumber(displayCurrentPowerKw, 2)} kW`,
      },
    ];
    prSummaryText = isHistoricalLoading
      ? `Consultando ${refY}...`
      : `Média: ${formatInt(Math.round(avgPerMonth))} kWh/mês · Leitura: ${formatShortDateTime(plant.lastSyncAt)}`;
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Consulta da usina ${plant.clientName}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <BrandLabel brand={plant.brand} showPortal size="md" />
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <StatusIndicator status={plant.status} />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1.5 truncate">
              {plant.clientName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {plant.plantName} · {plant.city}/{plant.state}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar consulta"
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6 flex-1">
          {/* Fault Callout when Offline or Warning */}
          {plant.status !== 'online' && (
            <div
              className={`rounded-lg border p-4 text-xs ${
                plant.status === 'offline'
                  ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
                  : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {plant.status === 'offline' ? (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                )}
                <div className="space-y-1">
                  <p className="font-semibold">
                    {plant.status === 'offline'
                      ? 'Sistema Offline / Sem Comunicação'
                      : 'Alerta de Desempenho Detectado'}
                    {plant.faultCode ? ` · ${plant.faultCode}` : ''}
                  </p>
                  <p className="leading-relaxed">
                    {plant.faultMessage ||
                      'Verifique o inversor ou o datalogger no portal do fabricante.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Dynamic Metrics Strip (tracks selected date & period) */}
          <div className="grid grid-cols-3 border border-slate-200 dark:border-slate-800 rounded-lg divide-x divide-slate-200 dark:divide-slate-800">
            {kpiCards.map((card, idx) => (
              <div key={idx} className="p-3.5 min-w-0">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {card.label}
                </p>
                <p
                  className={`text-base font-bold tabular-nums mt-0.5 transition-opacity ${
                    isHistoricalLoading
                      ? 'text-slate-400 dark:text-slate-500'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {card.value}
                </p>
                <p className="text-[11px] tabular-nums text-slate-400 truncate">
                  {card.subtext}
                </p>
              </div>
            ))}
          </div>

          {/* Real Generation History Filter (Dia · Semana · Mês · Ano) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Histórico de Geração ({isLiveApi ? 'API Oficial' : 'Prévia'})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {historyData?.ok
                    ? `${historyData.dateLabel} · ${historyData.source}`
                    : `Referência ${refDate.split('-').reverse().join('/')}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(!isTodaySelected || period !== 'day') && (
                  <button
                    type="button"
                    onClick={() => {
                      setRefDate(todayIso);
                      setPeriod('day');
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 border border-amber-200/80 dark:border-amber-800/70 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Hoje
                  </button>
                )}

                {/* Reference Date Picker */}
                <label className="relative inline-flex items-center">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                  <input
                    type="date"
                    value={refDate}
                    max={todayIso}
                    onChange={(e) => {
                      if (e.target.value) setRefDate(e.target.value);
                    }}
                    aria-label="Data de referência"
                    className="pl-7 pr-2 py-1 text-xs tabular-nums bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </label>

                {/* Period Segmented Switch */}
                <div
                  className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg"
                  role="tablist"
                  aria-label="Período de geração"
                >
                  {PERIOD_OPTIONS.map((opt) => {
                    const active = period === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setPeriod(opt.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Period Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
              <div className="flex items-center gap-4 tabular-nums">
                <span>
                  Total no período:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatNumber(periodTotalKwh, 1)} kWh
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Pico:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatNumber(periodPeak, 2)} {chartUnit}
                  </strong>
                </span>
              </div>
              <span
                className="text-[11px] tabular-nums cursor-help"
                title="Taxa de desempenho (Performance Ratio): compara a geração do período com o esperado para a potência instalada (kWp)."
              >
                {prSummaryText}
              </span>
            </div>

            {/* Chart Box */}
            <div className="h-[220px] w-full border border-slate-200 dark:border-slate-800 rounded-lg p-3 relative">
              {historyLoading ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                  <span>Consultando geração real no portal {brandMeta.name}...</span>
                </div>
              ) : historyError ? (
                <div className="h-full flex flex-col items-center justify-center gap-2.5 text-center px-4">
                  <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md">
                    {historyError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadHistory()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Tentar novamente
                  </button>
                </div>
              ) : chartPoints.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  Sem leituras registradas para o período selecionado.
                </div>
              ) : period === 'day' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartPoints}
                    margin={{ top: 6, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#94A3B8"
                      strokeOpacity={0.2}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value) => [
                        `${formatNumber(Number(value ?? 0), 2)} ${chartUnit}`,
                        chartUnit === 'kW' ? 'Potência média' : 'Geração na hora',
                      ]}
                      labelFormatter={(_label, payload) => {
                        const sub = payload?.[0]?.payload?.sublabel;
                        return sub || String(_label);
                      }}
                      contentStyle={{
                        borderRadius: 8,
                        border: '1px solid #E2E8F0',
                        fontSize: 12,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={brandMeta.chartColor}
                      fill={brandMeta.chartColor}
                      fillOpacity={0.2}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartPoints}
                    margin={{ top: 6, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#94A3B8"
                      strokeOpacity={0.2}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                      interval={period === 'month' ? 2 : 0}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value) => [
                        `${formatNumber(Number(value ?? 0), 2)} kWh`,
                        'Geração',
                      ]}
                      labelFormatter={(_label, payload) => {
                        const sub = payload?.[0]?.payload?.sublabel;
                        return sub || String(_label);
                      }}
                      contentStyle={{
                        borderRadius: 8,
                        border: '1px solid #E2E8F0',
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="value"
                      fill={brandMeta.chartColor}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          {/* Module / Microinverter & MPPT String Architecture Section */}
          <section className="space-y-3">
            {(() => {
              const isMicroArch =
                archData?.ok
                  ? archData.architectureType === 'microinverter'
                  : plant.brand === 'apsystems' ||
                    /\b(Q1|M1)[-_]?\d{3,4}|NEO\s*\d{3,4}M|SUN-?M\d|MICRO/i.test(
                      plant.inverterModel
                    );

              const allChannels =
                archData?.devices.flatMap((d) => d.channels) ?? [];
              const okCount = allChannels.filter(
                (c) => c.status === 'online'
              ).length;
              const warnCount = allChannels.filter(
                (c) => c.status === 'warning'
              ).length;
              const offCount = allChannels.filter(
                (c) => c.status === 'offline'
              ).length;
              const unitNoun = isMicroArch ? 'placas' : 'entradas MPPT';

              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isMicroArch ? (
                        <LayoutGrid className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      ) : (
                        <Cpu className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      )}
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {isMicroArch
                            ? 'Monitoramento por Placa (Microinversores)'
                            : 'Inversores e Entradas MPPT (Strings)'}
                        </h3>
                        {archData?.ok && archData.summaryText && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {archData.summaryText}
                          </p>
                        )}
                      </div>
                    </div>
                    {isLiveApi && (
                      <button
                        type="button"
                        onClick={() => setArchRefreshTick((t) => t + 1)}
                        disabled={archLoading}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${archLoading ? 'animate-spin' : ''}`}
                        />
                        Atualizar
                      </button>
                    )}
                  </div>

                  {archData?.ok && allChannels.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        {okCount} de {allChannels.length} {unitNoun} funcionando
                      </span>
                      {warnCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                          {warnCount} com baixa geração
                        </span>
                      )}
                      {offCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-red-700 dark:text-red-400 tabular-nums">
                          <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                          {offCount} parada{offCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  )}

                  {!isLiveApi ? (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs text-slate-500 dark:text-slate-400">
                      Conecte a chave API oficial da {brandMeta.name} na aba Conectores API
                      para inspecionar placas ou entradas MPPT reais desta usina.
                    </div>
                  ) : archLoading ? (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                      <span>
                        Lendo {isMicroArch ? 'placas e microinversores' : 'entradas MPPT'} no portal {brandMeta.name}...
                      </span>
                    </div>
                  ) : archError ? (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs text-slate-600 dark:text-slate-300">
                      {archError}
                    </div>
                  ) : archData && archData.devices.length > 0 ? (
                    <div className="space-y-3">
                      {archData.devices.map((dev) => {
                        const devIsMicro = dev.role === 'microinverter';
                        return (
                          <div
                            key={dev.id}
                            className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {dev.name}
                                </span>
                                <span className="text-slate-400 mx-1.5">·</span>
                                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                                  SN {dev.id}
                                </span>
                                {dev.parentId && (
                                  <>
                                    <span className="text-slate-400 mx-1.5">·</span>
                                    <span className="tabular-nums text-slate-500 dark:text-slate-400">
                                      ECU {dev.parentId}
                                    </span>
                                  </>
                                )}
                              </div>
                              <StatusIndicator status={dev.status} />
                            </div>

                            {dev.channels.length > 0 ? (
                              devIsMicro ? (
                                (() => {
                                  const isAllSeriesPairs =
                                    dev.channels.length >= 2 &&
                                    dev.channels.length % 2 === 0 &&
                                    dev.channels.every((c) =>
                                      Boolean(c.sublabel && /s[ée]rie/i.test(c.sublabel))
                                    );

                                  if (isAllSeriesPairs) {
                                    const pairs: Array<
                                      [typeof dev.channels[number], typeof dev.channels[number]]
                                    > = [];
                                    for (let p = 0; p < dev.channels.length; p += 2) {
                                      pairs.push([dev.channels[p], dev.channels[p + 1]]);
                                    }
                                    return (
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {pairs.map(([first, second], pIdx) => (
                                          <div
                                            key={`${dev.id}-pair-${pIdx}`}
                                            className="flex items-start"
                                          >
                                            <div className="flex-1 min-w-0">
                                              <SolarPanelModule channel={first} />
                                            </div>
                                            {/* Series junction bridge connecting the 2 panels on the same MPPT channel */}
                                            <div
                                              aria-hidden="true"
                                              className="flex items-center self-center -mt-7 px-0.5 shrink-0"
                                              title="Placas conectadas em série no mesmo canal MPPT"
                                            >
                                              <span className="w-2.5 h-1 rounded-full bg-slate-400 dark:bg-slate-500" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                              <SolarPanelModule channel={second} />
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    );
                                  }

                                  return (
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                      {dev.channels.map((ch, idx) => (
                                        <SolarPanelModule
                                          key={`${dev.id}-${ch.channel}-${idx}`}
                                          channel={ch}
                                        />
                                      ))}
                                    </div>
                                  );
                                })()
                              ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                  {dev.channels.map((ch, idx) => {
                                    const toneClasses =
                                      ch.status === 'offline'
                                        ? 'border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20'
                                        : ch.status === 'warning'
                                          ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20'
                                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40';
                                    const statusLabel =
                                      ch.status === 'offline'
                                        ? 'Parada'
                                        : ch.status === 'warning'
                                          ? 'Baixa'
                                          : 'Funcionando';
                                    const statusColor =
                                      ch.status === 'offline'
                                        ? 'text-red-600 dark:text-red-400'
                                        : ch.status === 'warning'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-emerald-600 dark:text-emerald-400';

                                    return (
                                      <div
                                        key={`${dev.id}-${ch.channel}-${idx}`}
                                        className={`rounded-md border p-2.5 text-xs ${toneClasses}`}
                                      >
                                        <div className="flex items-start justify-between gap-1">
                                          <div className="min-w-0">
                                            <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                              {ch.channel}
                                            </p>
                                            {ch.sublabel && (
                                              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                {ch.sublabel}
                                              </p>
                                            )}
                                          </div>
                                          <span
                                            className={`text-[10px] font-semibold shrink-0 ${statusColor}`}
                                          >
                                            {statusLabel}
                                          </span>
                                        </div>

                                        <div className="mt-2 space-y-0.5 tabular-nums">
                                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                            {ch.powerW !== undefined
                                              ? `${formatInt(ch.powerW)} W`
                                              : '—'}
                                          </p>
                                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            {ch.voltageV !== undefined
                                              ? `${formatNumber(ch.voltageV, 1)} V`
                                              : '—'}{' '}
                                            ·{' '}
                                            {ch.currentA !== undefined
                                              ? `${formatNumber(ch.currentA, 1)} A`
                                              : '—'}
                                          </p>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )
                            ) : (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Nenhuma leitura de canal/string retornada no momento.
                              </p>
                            )}
                          </div>
                        );
                      })}

                      {archData.note && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {archData.note}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs text-slate-500 dark:text-slate-400">
                      Nenhum microinversor ou entrada MPPT retornado pelo portal no momento.
                    </div>
                  )}
                </>
              );
            })()}
          </section>

          {/* Read-only Technical Specs */}
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Identificação no Portal de Monitoramento
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-xs border-t border-slate-200 dark:border-slate-800 pt-3.5">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Sistema / Portal</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 inline-flex items-center gap-1.5">
                  <BrandLogo brand={plant.brand} size="xs" />
                  <span>
                    {brandMeta.name} ({brandMeta.portal})
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Origem dos Dados</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  {isLiveApi ? 'API Oficial em Tempo Real' : 'Prévia (aguardando chave API)'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Equipamento</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  {plant.inverterModel}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Número de Série</dt>
                <dd className="tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {plant.serialNumber}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Datalogger / ECU</dt>
                <dd className="tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {plant.dataloggerId || 'Integrado'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Última Leitura</dt>
                <dd className="tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatShortDateTime(plant.lastSyncAt)}
                </dd>
              </div>
              {plant.clientPhone && (
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">Contato</dt>
                  <dd className="tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {plant.clientPhone}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
