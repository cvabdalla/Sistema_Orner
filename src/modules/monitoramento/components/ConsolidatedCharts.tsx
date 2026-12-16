import { useMemo, useState } from 'react';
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
  BRAND_CATALOG,
  BRAND_ORDER,
  SolarBrand,
  SolarPlant,
} from '../types/solar';
import { formatInt, formatNumber } from '../utils/formatters';
import { BrandLogo } from './BrandLogo';

type TimeRange = 'today' | 'week' | 'month';
type SeriesMode = 'consolidated' | 'byBrand';

interface ConsolidatedChartsProps {
  plants: SolarPlant[];
  onSelectBrand: (brand: SolarBrand) => void;
}

interface TooltipPayloadItem {
  name: string;
  value: number;
  color: string;
  dataKey: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  unit: string;
}

function ChartTooltip({ active, payload, label, unit }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2.5 shadow-sm text-xs">
      <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5 font-mono tabular-nums">
        {label}
      </p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={entry.dataKey}
            className="flex items-center justify-between gap-5"
          >
            <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              {entry.dataKey in BRAND_CATALOG ? (
                <BrandLogo brand={entry.dataKey as SolarBrand} size="xs" />
              ) : (
                <span
                  className="w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
              )}
              {entry.name}
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatNumber(entry.value, unit === 'kW' ? 1 : 0)} {unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ConsolidatedCharts({
  plants,
  onSelectBrand,
}: ConsolidatedChartsProps) {
  const [range, setRange] = useState<TimeRange>('today');
  const [mode, setMode] = useState<SeriesMode>('byBrand');

  const activeBrands = useMemo(() => {
    const present = BRAND_ORDER.filter((b) =>
      plants.some((p) => p.brand === b)
    );
    return present.length > 0 ? present : BRAND_ORDER;
  }, [plants]);

  const hourlyData = useMemo(() => {
    if (plants.length === 0) return [];
    const baseHours = plants[0].hourlyCurve.map((h) => h.hour);
    return baseHours.map((hour, idx) => {
      const row: Record<string, string | number> = {
        label: hour,
        total: 0,
        expected: 0,
        growatt: 0,
        foxess: 0,
        deye: 0,
        apsystems: 0,
        goodwe: 0,
      };
      for (const plant of plants) {
        const pt = plant.hourlyCurve[idx];
        if (!pt) continue;
        row.total = Number(((row.total as number) + pt.kw).toFixed(2));
        row.expected = Number(((row.expected as number) + pt.expectedKw).toFixed(2));
        row[plant.brand] = Number(
          ((row[plant.brand] as number) + pt.kw).toFixed(2)
        );
      }
      return row;
    });
  }, [plants]);

  const weeklyData = useMemo(() => {
    if (plants.length === 0) return [];
    const baseDays = plants[0].dailyHistory.map((d) => d.label);
    return baseDays.map((label, idx) => {
      const row: Record<string, string | number> = {
        label,
        total: 0,
        expected: 0,
        growatt: 0,
        foxess: 0,
        deye: 0,
        apsystems: 0,
        goodwe: 0,
      };
      for (const plant of plants) {
        const pt = plant.dailyHistory[idx];
        if (!pt) continue;
        row.total = Number(((row.total as number) + pt.kwh).toFixed(1));
        row.expected = Number(((row.expected as number) + pt.expectedKwh).toFixed(1));
        row[plant.brand] = Number(
          ((row[plant.brand] as number) + pt.kwh).toFixed(1)
        );
      }
      return row;
    });
  }, [plants]);

  const monthlyData = useMemo(() => {
    if (plants.length === 0) return [];
    const baseMonths = plants[0].monthlyHistory.map((m) => m.month);
    return baseMonths.map((month, idx) => {
      const row: Record<string, string | number> = {
        label: month,
        total: 0,
        expected: 0,
        growatt: 0,
        foxess: 0,
        deye: 0,
        apsystems: 0,
        goodwe: 0,
      };
      for (const plant of plants) {
        const pt = plant.monthlyHistory[idx];
        if (!pt) continue;
        row.total = Math.round((row.total as number) + pt.kwh);
        row.expected = Math.round((row.expected as number) + pt.expectedKwh);
        row[plant.brand] = Math.round((row[plant.brand] as number) + pt.kwh);
      }
      return row;
    });
  }, [plants]);

  const brandContribution = useMemo(() => {
    const totalToday = plants.reduce((sum, p) => sum + p.todayEnergyKwh, 0);
    return activeBrands.map((brand) => {
      const list = plants.filter((p) => p.brand === brand);
      const todayKwh = list.reduce((sum, p) => sum + p.todayEnergyKwh, 0);
      const currentKw = list.reduce((sum, p) => sum + p.currentPowerKw, 0);
      const kwp = list.reduce((sum, p) => sum + p.installedKwp, 0);
      const share = totalToday > 0 ? Math.round((todayKwh / totalToday) * 100) : 0;
      return {
        brand,
        meta: BRAND_CATALOG[brand],
        count: list.length,
        todayKwh,
        currentKw,
        kwp,
        share,
      };
    });
  }, [plants, activeBrands]);

  const activeData =
    range === 'today' ? hourlyData : range === 'week' ? weeklyData : monthlyData;
  const unit = range === 'today' ? 'kW' : 'kWh';

  const brandNamesList = activeBrands
    .map((b) => BRAND_CATALOG[b].name)
    .join(', ');

  return (
    <section
      aria-label="Gráficos consolidados de geração"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 px-6 py-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Geração Consolidada da Frota
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Soma em tempo real de {brandNamesList}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Modo de visualização do gráfico"
            className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setMode('byBrand')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'byBrand'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Por Sistema
            </button>
            <button
              type="button"
              onClick={() => setMode('consolidated')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'consolidated'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Total vs Esperado
            </button>
          </div>

          <div
            role="group"
            aria-label="Período do gráfico"
            className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setRange('today')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                range === 'today'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Hoje (kW)
            </button>
            <button
              type="button"
              onClick={() => setRange('week')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                range === 'week'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              7 Dias
            </button>
            <button
              type="button"
              onClick={() => setRange('month')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                range === 'month'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              6 Meses
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12">
        {/* Main Chart Area */}
        <div className="xl:col-span-8 p-6">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-4 text-xs text-slate-600 dark:text-slate-400">
            {mode === 'byBrand' ? (
              activeBrands.map((b) => (
                <span key={b} className="inline-flex items-center gap-1.5">
                  <BrandLogo brand={b} size="xs" />
                  <span
                    className="w-2 h-2 rounded-[2px] shrink-0"
                    style={{ backgroundColor: BRAND_CATALOG[b].chartColor }}
                    aria-hidden="true"
                  />
                  <span>{BRAND_CATALOG[b].name}</span>
                </span>
              ))
            ) : (
              <>
                <span className="inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-500" />
                  Geração Real ({unit})
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-slate-400 dark:bg-slate-500" />
                  Previsão Esperada ({unit})
                </span>
              </>
            )}
          </div>

          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {range === 'today' ? (
                <AreaChart
                  data={activeData}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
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
                    tickFormatter={(v) => `${v}`}
                  />
                  <Tooltip content={<ChartTooltip unit={unit} />} />
                  {mode === 'byBrand' ? (
                    activeBrands.map((b) => (
                      <Area
                        key={b}
                        type="monotone"
                        dataKey={b}
                        name={BRAND_CATALOG[b].name}
                        stackId="fleet"
                        stroke={BRAND_CATALOG[b].chartColor}
                        fill={BRAND_CATALOG[b].chartColor}
                        fillOpacity={0.22}
                        strokeWidth={2}
                      />
                    ))
                  ) : (
                    <>
                      <Area
                        type="monotone"
                        dataKey="expected"
                        name="Esperado"
                        stroke="#94A3B8"
                        fill="#94A3B8"
                        fillOpacity={0.08}
                        strokeDasharray="4 4"
                        strokeWidth={1.75}
                      />
                      <Area
                        type="monotone"
                        dataKey="total"
                        name="Real Consolidado"
                        stroke="#D97706"
                        fill="#D97706"
                        fillOpacity={0.18}
                        strokeWidth={2.25}
                      />
                    </>
                  )}
                </AreaChart>
              ) : (
                <BarChart
                  data={activeData}
                  margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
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
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`
                    }
                  />
                  <Tooltip content={<ChartTooltip unit={unit} />} />
                  {mode === 'byBrand' ? (
                    activeBrands.map((b) => (
                      <Bar
                        key={b}
                        dataKey={b}
                        name={BRAND_CATALOG[b].name}
                        stackId="energy"
                        fill={BRAND_CATALOG[b].chartColor}
                        radius={[2, 2, 0, 0]}
                      />
                    ))
                  ) : (
                    <>
                      <Bar
                        dataKey="expected"
                        name="Esperado"
                        fill="#CBD5E1"
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="total"
                        name="Real Consolidado"
                        fill="#D97706"
                        radius={[3, 3, 0, 0]}
                      />
                    </>
                  )}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right Side: Share by Manufacturer */}
        <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Participação por Sistema (Hoje)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Clique em um fabricante para ver seus clientes
            </p>

            <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800/80">
              {brandContribution.map((item) => (
                <button
                  key={item.brand}
                  type="button"
                  onClick={() => onSelectBrand(item.brand)}
                  className="w-full py-3.5 first:pt-0 last:pb-0 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md"
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                      <BrandLogo brand={item.brand} size="sm" />
                      {item.meta.name}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        · {item.count} {item.count === 1 ? 'usina' : 'usinas'}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatInt(item.todayKwh)} kWh
                    </span>
                  </div>

                  <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(4, item.share)}%`,
                        backgroundColor: item.meta.chartColor,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>
                      Agora: {formatNumber(item.currentKw, 1)} kW /{' '}
                      {formatNumber(item.kwp, 1)} kWp
                    </span>
                    <span>{item.share}% da geração</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Capacidade total instalada</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatNumber(
                plants.reduce((s, p) => s + p.installedKwp, 0),
                1
              )}{' '}
              kWp
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
