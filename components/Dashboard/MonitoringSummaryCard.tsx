import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Plug,
  RefreshCw,
  Sun,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BrandLogo } from '../../src/modules/monitoramento/components/BrandLogo';
import {
  convertExternalPlantsToPortfolio,
  syncServerConnectors,
} from '../../src/modules/monitoramento/services/connectorApi';
import {
  readCachedRealPortfolio,
  writeCachedRealPortfolio,
} from '../../src/modules/monitoramento/services/monitoringCache';
import {
  BRAND_CATALOG,
  BRAND_ORDER,
  SolarBrand,
  SolarPlant,
} from '../../src/modules/monitoramento/types/solar';
import type { Page } from '../../types';

interface MonitoringSummaryCardProps {
  onNavigate?: (page: Page) => void;
}

const STATUS_COLORS = {
  online: '#16A34A',
  warning: '#D97706',
  offline: '#DC2626',
};

const formatNumber = (value: number, decimals = 1) =>
  value.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const formatSyncTime = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const MonitoringSummaryCard: React.FC<MonitoringSummaryCardProps> = ({
  onNavigate,
}) => {
  const initialCache = useMemo(() => readCachedRealPortfolio(), []);
  const [plants, setPlants] = useState<SolarPlant[]>(
    () => initialCache?.plants ?? [],
  );
  const [liveBrands, setLiveBrands] = useState<SolarBrand[]>(
    () => initialCache?.liveBrands ?? [],
  );
  const [syncedAt, setSyncedAt] = useState<string>(
    () => initialCache?.syncedAt ?? '',
  );
  const [hasSyncedOnce, setHasSyncedOnce] = useState<boolean>(
    () => Boolean(initialCache && initialCache.plants.length > 0),
  );
  const [syncing, setSyncing] = useState<boolean>(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const response = await syncServerConnectors();
      const realPlants = convertExternalPlantsToPortfolio(response.plants);
      setLiveBrands(response.liveBrands);
      setPlants(realPlants);
      setSyncedAt(response.syncedAt);
      if (response.liveBrands.length > 0 && realPlants.length > 0) {
        writeCachedRealPortfolio({
          plants: realPlants,
          liveBrands: response.liveBrands,
          syncedAt: response.syncedAt,
        });
      }
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar os portais de monitoramento.',
      );
    } finally {
      setSyncing(false);
      setHasSyncedOnce(true);
    }
  }, []);

  useEffect(() => {
    void syncNow();
  }, [syncNow]);

  const summary = useMemo(() => {
    const total = plants.length;
    const online = plants.filter((p) => p.status === 'online').length;
    const warning = plants.filter((p) => p.status === 'warning').length;
    const offline = plants.filter((p) => p.status === 'offline').length;
    const issues = offline + warning;
    const onlinePct = total > 0 ? Math.round((online / total) * 100) : 0;

    const currentKw = plants.reduce((acc, p) => acc + (p.currentPowerKw || 0), 0);
    const installedKwp = plants.reduce(
      (acc, p) => acc + (p.installedKwp || 0),
      0,
    );
    const powerLoadPct =
      installedKwp > 0
        ? Math.min(100, Math.round((currentKw / installedKwp) * 100))
        : 0;

    const todayKwh = plants.reduce((acc, p) => acc + (p.todayEnergyKwh || 0), 0);
    const expectedTodayKwh = plants.reduce(
      (acc, p) => acc + (p.expectedTodayKwh || 0),
      0,
    );
    const expectedPct =
      expectedTodayKwh > 0
        ? Math.min(100, Math.round((todayKwh / expectedTodayKwh) * 100))
        : 0;
    const expectedRawPct =
      expectedTodayKwh > 0
        ? Math.round((todayKwh / expectedTodayKwh) * 100)
        : 0;

    const statusPieData = [
      { name: 'Online', value: online, color: STATUS_COLORS.online },
      { name: 'Alerta', value: warning, color: STATUS_COLORS.warning },
      { name: 'Offline', value: offline, color: STATUS_COLORS.offline },
    ].filter((d) => d.value > 0);

    const brandChartData = BRAND_ORDER.map((brand) => {
      const brandPlants = plants.filter((p) => p.brand === brand);
      return {
        brand,
        name: BRAND_CATALOG[brand].name,
        total: brandPlants.length,
        online: brandPlants.filter((p) => p.status === 'online').length,
        warning: brandPlants.filter((p) => p.status === 'warning').length,
        offline: brandPlants.filter((p) => p.status === 'offline').length,
        isLive: liveBrands.includes(brand),
      };
    })
      .filter((b) => b.total > 0)
      .sort((a, b) => b.total - a.total);

    const priorityIssues = plants
      .filter((p) => p.status === 'offline' || p.status === 'warning')
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'offline' ? -1 : 1;
        return (b.installedKwp || 0) - (a.installedKwp || 0);
      });

    return {
      total,
      online,
      warning,
      offline,
      issues,
      onlinePct,
      currentKw,
      installedKwp,
      powerLoadPct,
      todayKwh,
      expectedTodayKwh,
      expectedPct,
      expectedRawPct,
      statusPieData,
      brandChartData,
      priorityIssues,
    };
  }, [plants, liveBrands]);

  const openMonitoring = () => {
    if (onNavigate) onNavigate('MONITORAMENTO');
  };

  const formattedTime = formatSyncTime(syncedAt);

  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 shadow-sm flex flex-col justify-between overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700/70 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-black text-gray-900 dark:text-white tracking-tight">
              Usinas Monitoradas
            </h3>
            {formattedTime && (
              <span className="text-[10px] font-semibold tabular-nums text-gray-400 dark:text-gray-500">
                {syncing ? '· atualizando...' : `· ${formattedTime}`}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void syncNow()}
            disabled={syncing}
            title="Atualizar leitura dos portais"
            className="inline-flex items-center justify-center p-1.5 rounded-lg text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/60 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200/80 dark:border-gray-600/60 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          </button>
          {onNavigate && (
            <button
              type="button"
              onClick={openMonitoring}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/50 border border-orange-200/80 dark:border-orange-800/60 transition-colors whitespace-nowrap"
            >
              Monitoramento
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        {!hasSyncedOnce && plants.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
            <div className="h-44 rounded-xl bg-gray-100 dark:bg-gray-700/40 animate-pulse" />
            <div className="h-44 rounded-xl bg-gray-100 dark:bg-gray-700/40 animate-pulse" />
          </div>
        ) : plants.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl border border-dashed border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/20">
            <Plug className="w-6 h-6 text-gray-400 mb-2" />
            <p className="text-sm font-bold text-gray-800 dark:text-gray-100">
              {syncError
                ? 'Sem conexão com os portais agora'
                : 'Nenhuma usina sincronizada'}
            </p>
            <div className="flex items-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => void syncNow()}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-gray-900 dark:bg-white text-white dark:text-gray-900"
              >
                Tentar novamente
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={openMonitoring}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700"
                >
                  Abrir Monitoramento
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Main Visual Row: Donut Status + Stacked Bar by Brand */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Left: Fleet Health Donut */}
              <div className="md:col-span-5 flex items-center gap-4">
                <div className="relative w-[132px] h-[132px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={summary.statusPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={43}
                        outerRadius={60}
                        paddingAngle={summary.statusPieData.length > 1 ? 3 : 0}
                        stroke="none"
                        isAnimationActive={false}
                      >
                        {summary.statusPieData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'rgba(15, 23, 42, 0.94)',
                          border: 'none',
                          borderRadius: '0.5rem',
                          color: '#fff',
                          fontSize: '12px',
                          padding: '6px 10px',
                        }}
                        itemStyle={{ color: '#fff', fontWeight: 700 }}
                        formatter={(value: number, name: string) => [
                          `${value} usinas`,
                          name,
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-black tabular-nums text-gray-900 dark:text-white leading-none">
                      {summary.onlinePct}%
                    </span>
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      online
                    </span>
                  </div>
                </div>

                {/* Compact Color Legend */}
                <div className="flex flex-col gap-2 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 shrink-0" />
                      Online
                    </span>
                    <span className="text-sm font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                      {summary.online}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 shrink-0" />
                      Alerta
                    </span>
                    <span className="text-sm font-black tabular-nums text-amber-600 dark:text-amber-400">
                      {summary.warning}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-red-600 shrink-0" />
                      Offline
                    </span>
                    <span className="text-sm font-black tabular-nums text-red-600 dark:text-red-400">
                      {summary.offline}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-gray-100 dark:border-gray-700/70 flex items-center justify-between text-[11px] font-bold text-gray-400 dark:text-gray-500">
                    <span>Total</span>
                    <span className="tabular-nums text-gray-800 dark:text-gray-200">
                      {summary.total}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Stacked Horizontal Bar Chart by Brand */}
              <div className="md:col-span-7 md:border-l md:border-gray-100 md:dark:border-gray-700/70 md:pl-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                    Distribuição por fabricante
                  </span>
                  <div className="flex items-center gap-1.5">
                    {summary.brandChartData.map((b) => (
                      <BrandLogo key={b.brand} brand={b.brand} size="xs" />
                    ))}
                  </div>
                </div>
                <div
                  className="w-full"
                  style={{
                    height: Math.max(128, summary.brandChartData.length * 30),
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={summary.brandChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 12, left: 0, bottom: 0 }}
                      barSize={14}
                    >
                      <XAxis type="number" hide allowDecimals={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={76}
                        axisLine={false}
                        tickLine={false}
                        tick={{
                          fill: '#64748b',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                        contentStyle={{
                          backgroundColor: 'rgba(15, 23, 42, 0.94)',
                          border: 'none',
                          borderRadius: '0.5rem',
                          color: '#fff',
                          fontSize: '12px',
                          padding: '6px 10px',
                        }}
                      />
                      <Bar
                        dataKey="online"
                        name="Online"
                        stackId="a"
                        fill={STATUS_COLORS.online}
                        radius={[4, 0, 0, 4]}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="warning"
                        name="Alerta"
                        stackId="a"
                        fill={STATUS_COLORS.warning}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="offline"
                        name="Offline"
                        stackId="a"
                        fill={STATUS_COLORS.offline}
                        radius={[0, 4, 4, 0]}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Visual Power & Daily Generation Progress Gauges */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="px-3.5 py-2.5 rounded-xl bg-gray-50/80 dark:bg-gray-900/30 border border-gray-200/70 dark:border-gray-700/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-500 dark:text-gray-400">
                    <Zap className="w-3.5 h-3.5 text-emerald-500" />
                    Potência Agora
                  </span>
                  <span className="text-sm font-black tabular-nums text-gray-900 dark:text-white">
                    {formatNumber(summary.currentKw, 1)}{' '}
                    <span className="text-[11px] font-bold text-gray-400">
                      / {formatNumber(summary.installedKwp, 0)} kWp
                    </span>
                  </span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${Math.max(summary.currentKw > 0 ? 3 : 0, summary.powerLoadPct)}%` }}
                  />
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-xl bg-gray-50/80 dark:bg-gray-900/30 border border-gray-200/70 dark:border-gray-700/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-500 dark:text-gray-400">
                    <Sun className="w-3.5 h-3.5 text-orange-500" />
                    Geração Hoje
                  </span>
                  <span className="text-sm font-black tabular-nums text-gray-900 dark:text-white">
                    {formatNumber(summary.todayKwh, 0)} kWh{' '}
                    {summary.expectedTodayKwh > 0 && (
                      <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400">
                        ({summary.expectedRawPct}%)
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-orange-500 transition-all duration-500"
                    style={{ width: `${Math.max(summary.todayKwh > 0 ? 3 : 0, summary.expectedPct)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Compact 1-Line Alert Bar (visual, non-verbose) */}
            {summary.priorityIssues.length > 0 ? (
              <button
                type="button"
                onClick={openMonitoring}
                className="w-full px-3.5 py-2.5 rounded-xl border border-red-200/70 dark:border-red-900/50 bg-red-50/60 dark:bg-red-950/20 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  {summary.offline > 0 ? (
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  )}
                  <span className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate">
                    {summary.priorityIssues
                      .slice(0, 3)
                      .map((p) => p.plantName || p.clientName)
                      .join(' · ')}
                    {summary.priorityIssues.length > 3
                      ? ` +${summary.priorityIssues.length - 3}`
                      : ''}
                  </span>
                </div>
                <span className="text-[11px] font-black text-red-600 dark:text-red-400 shrink-0 whitespace-nowrap">
                  Ver alertas →
                </span>
              </button>
            ) : (
              <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200/70 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  100% das usinas operando normalmente
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export default MonitoringSummaryCard;
