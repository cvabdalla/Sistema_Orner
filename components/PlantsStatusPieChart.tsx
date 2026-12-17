import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Plug,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { BrandLogo } from '../src/modules/monitoramento/components/BrandLogo';
import {
  FailedConnectorNotice,
  MONITORING_CACHE_UPDATED_EVENT,
  hydrateApSystemsIntoLocalCache,
  isCacheFresh,
  readCachedRealPortfolio,
  syncPortfolioSmart,
} from '../src/modules/monitoramento/services/monitoringCache';
import {
  BRAND_CATALOG,
  SolarBrand,
  SolarPlant,
} from '../src/modules/monitoramento/types/solar';
import type { Page } from '../types';

interface PlantsStatusPieChartProps {
  onNavigate?: (page: Page) => void;
  isAdmin?: boolean;
}

type ModalFilter = 'issues' | 'offline' | 'warning' | 'online';

const COLORS = {
  online: '#10b981',
  warning: '#f59e0b',
  offline: '#ef4444',
};

const RADIAN = Math.PI / 180;

interface PieLabelProps {
  cx?: number;
  cy?: number;
  midAngle?: number;
  innerRadius?: number;
  outerRadius?: number;
  percent?: number;
}

const renderSliceLabel = ({
  cx = 0,
  cy = 0,
  midAngle = 0,
  innerRadius = 0,
  outerRadius = 0,
  percent = 0,
}: PieLabelProps) => {
  if (percent < 0.06) return null;
  const radius = innerRadius + (outerRadius - innerRadius) * 0.56;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);

  return (
    <text
      x={x}
      y={y}
      fill="#ffffff"
      textAnchor="middle"
      dominantBaseline="central"
      className="text-[11px] font-black pointer-events-none select-none"
    >
      {`${Math.round(percent * 100)}%`}
    </text>
  );
};

const formatSyncTime = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatKw = (value: number) =>
  value.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

const DASHBOARD_AUTO_SYNC_TTL_MS = 15 * 60_000; // 15 min cooldown on Dashboard mount to protect API quotas

const PlantsStatusPieChart: React.FC<PlantsStatusPieChartProps> = ({
  onNavigate,
  isAdmin = false,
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
  const [failedConnectors, setFailedConnectors] = useState<FailedConnectorNotice[]>(
    () => initialCache?.failedConnectors ?? [],
  );
  const [hasSyncedOnce, setHasSyncedOnce] = useState<boolean>(
    () => Boolean(initialCache && initialCache.plants.length > 0),
  );
  const [syncing, setSyncing] = useState<boolean>(
    () => !isCacheFresh(initialCache, DASHBOARD_AUTO_SYNC_TTL_MS),
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  // Modal state for quick drill-down into Offline / Alerta / Online plants
  const [modalFilter, setModalFilter] = useState<ModalFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const applyCacheToState = useCallback(() => {
    const cached = readCachedRealPortfolio();
    if (!cached) return;
    setLiveBrands(cached.liveBrands);
    setPlants(cached.plants);
    setSyncedAt(cached.syncedAt);
    setFailedConnectors(cached.failedConnectors ?? []);
    if (cached.plants.length > 0) {
      setHasSyncedOnce(true);
    }
  }, []);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const { portfolio } = await syncPortfolioSmart({ isAdmin });
      setLiveBrands(portfolio.liveBrands);
      setPlants(portfolio.plants);
      setSyncedAt(portfolio.syncedAt);
      setFailedConnectors(portfolio.failedConnectors ?? []);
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
  }, [isAdmin]);

  useEffect(() => {
    const handleCacheUpdate = () => applyCacheToState();
    window.addEventListener(MONITORING_CACHE_UPDATED_EVENT, handleCacheUpdate);
    return () =>
      window.removeEventListener(MONITORING_CACHE_UPDATED_EVENT, handleCacheUpdate);
  }, [applyCacheToState]);

  useEffect(() => {
    if (!isCacheFresh(initialCache, DASHBOARD_AUTO_SYNC_TTL_MS)) {
      void syncNow();
    } else {
      void hydrateApSystemsIntoLocalCache().then(() => applyCacheToState());
    }
  }, [initialCache, syncNow, applyCacheToState]);

  useEffect(() => {
    if (!modalFilter) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModalFilter(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalFilter]);

  const stats = useMemo(() => {
    const total = plants.length;
    const online = plants.filter((p) => p.status === 'online').length;
    const warning = plants.filter((p) => p.status === 'warning').length;
    const offline = plants.filter((p) => p.status === 'offline').length;
    const issues = offline + warning;

    const currentKw = plants.reduce((acc, p) => acc + (p.currentPowerKw || 0), 0);
    const todayKwh = plants.reduce((acc, p) => acc + (p.todayEnergyKwh || 0), 0);

    const chartData = [
      { key: 'online' as const, name: 'Online', value: online, color: COLORS.online },
      { key: 'warning' as const, name: 'Alerta', value: warning, color: COLORS.warning },
      { key: 'offline' as const, name: 'Offline', value: offline, color: COLORS.offline },
    ].filter((item) => item.value > 0);

    return {
      total,
      online,
      warning,
      offline,
      issues,
      currentKw,
      todayKwh,
      chartData,
    };
  }, [plants]);

  const openModal = (filter: ModalFilter) => {
    if (stats.total === 0) return;
    setSearchQuery('');
    setModalFilter(filter);
  };

  const filteredModalPlants = useMemo(() => {
    if (!modalFilter) return [];
    const byStatus = plants.filter((plant) => {
      if (modalFilter === 'issues') {
        return plant.status === 'offline' || plant.status === 'warning';
      }
      return plant.status === modalFilter;
    });

    const normalized = searchQuery.trim().toLowerCase();
    const matched = normalized
      ? byStatus.filter((p) => {
          const brandName = BRAND_CATALOG[p.brand]?.name ?? p.brand;
          return (
            (p.plantName || '').toLowerCase().includes(normalized) ||
            (p.clientName || '').toLowerCase().includes(normalized) ||
            brandName.toLowerCase().includes(normalized) ||
            (p.city || '').toLowerCase().includes(normalized) ||
            (p.faultMessage || '').toLowerCase().includes(normalized) ||
            (p.faultCode || '').toLowerCase().includes(normalized)
          );
        })
      : byStatus;

    return [...matched].sort((a, b) => {
      const rank = { offline: 0, warning: 1, online: 2 };
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return (b.installedKwp || 0) - (a.installedKwp || 0);
    });
  }, [plants, modalFilter, searchQuery]);

  const modalTitle =
    modalFilter === 'offline'
      ? 'Usinas Offline'
      : modalFilter === 'warning'
      ? 'Usinas em Alerta'
      : modalFilter === 'online'
      ? 'Usinas Online'
      : 'Usinas com Problema';

  const formattedTime = formatSyncTime(syncedAt);

  return (
    <>
      <div className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-lg border border-gray-100 dark:border-gray-700/50 min-h-[420px] h-full flex flex-col justify-between">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-black text-gray-950 dark:text-white tracking-tight">
              Status das Usinas
            </h3>
            <p className="text-xs font-semibold text-gray-400 mt-1 truncate">
              {stats.total > 0
                ? `${stats.total} usinas em ${Math.max(1, liveBrands.length)} ${
                    liveBrands.length === 1 ? 'portal' : 'portais'
                  }${formattedTime ? ` · ${formattedTime}` : ''}`
                : syncing
                ? 'Consultando portais reais...'
                : 'Monitoramento em tempo real'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={syncing}
              title="Atualizar status das usinas"
              className="p-2 rounded-xl text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/60 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200/80 dark:border-gray-600/50 transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
              />
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('MONITORAMENTO')}
                title="Abrir tela de Monitoramento"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/50 border border-orange-200/80 dark:border-orange-800/50 transition-colors whitespace-nowrap"
              >
                Ver
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Pie Chart Area */}
        <div className="flex-1 flex flex-col items-center justify-center my-2 min-h-[210px]">
          {!hasSyncedOnce && plants.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3">
              <div className="w-44 h-44 rounded-full bg-gray-100 dark:bg-gray-700/50 animate-pulse" />
              <span className="text-xs font-semibold text-gray-400">
                Carregando usinas monitoradas...
              </span>
            </div>
          ) : stats.total === 0 ? (
            <div className="flex flex-col items-center justify-center text-center px-4">
              <Plug className="w-7 h-7 text-gray-400 mb-2" />
              <p className="text-sm font-bold text-gray-700 dark:text-gray-200">
                {syncError
                  ? 'Erro ao consultar portais'
                  : 'Nenhuma usina encontrada'}
              </p>
              <button
                type="button"
                onClick={() => void syncNow()}
                className="mt-3 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
              >
                Tentar novamente
              </button>
            </div>
          ) : (
            <div className="w-full h-[225px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stats.chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={92}
                    paddingAngle={stats.chartData.length > 1 ? 2 : 0}
                    labelLine={false}
                    label={renderSliceLabel}
                    stroke="rgba(255,255,255,0.85)"
                    strokeWidth={2}
                    onClick={(entry) => {
                      const key = entry?.key as ModalFilter | undefined;
                      if (key) openModal(key);
                    }}
                  >
                    {stats.chartData.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={entry.color}
                        className="cursor-pointer outline-none"
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(17, 24, 39, 0.95)',
                      borderColor: '#374151',
                      color: '#ffffff',
                      borderRadius: '0.75rem',
                      padding: '10px 12px',
                      fontSize: '12px',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.3)',
                    }}
                    itemStyle={{ color: '#ffffff', fontWeight: 700 }}
                    formatter={(value: number, name: string) => {
                      const pct =
                        stats.total > 0
                          ? Math.round((value / stats.total) * 100)
                          : 0;
                      return [`${value} usinas (${pct}%) · clique p/ listar`, name];
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Bottom Legend (Clickable Status Cards) & Quick Power Readout */}
        <div className="pt-3 border-t border-gray-100 dark:border-gray-700/60 space-y-2.5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <button
              type="button"
              onClick={() => openModal('online')}
              disabled={stats.online === 0}
              title="Clique para listar usinas online"
              className="px-2 py-1.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 hover:ring-1 hover:ring-emerald-300 dark:hover:ring-emerald-700 transition-all cursor-pointer disabled:cursor-default disabled:opacity-60"
            >
              <div className="flex items-center justify-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                  Online
                </span>
              </div>
              <p className="text-base font-black tabular-nums text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
                {stats.online}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openModal('warning')}
              disabled={stats.warning === 0}
              title="Clique para listar usinas em alerta"
              className="px-2 py-1.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 hover:ring-1 hover:ring-amber-300 dark:hover:ring-amber-700 transition-all cursor-pointer disabled:cursor-default disabled:opacity-60"
            >
              <div className="flex items-center justify-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                  Alerta
                </span>
              </div>
              <p className="text-base font-black tabular-nums text-amber-600 dark:text-amber-400 leading-tight mt-0.5">
                {stats.warning}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openModal('offline')}
              disabled={stats.offline === 0}
              title="Clique para listar usinas offline"
              className="px-2 py-1.5 rounded-xl bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100/80 dark:hover:bg-red-900/40 hover:ring-1 hover:ring-red-300 dark:hover:ring-red-700 transition-all cursor-pointer disabled:cursor-default disabled:opacity-60"
            >
              <div className="flex items-center justify-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500" />
                <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                  Offline
                </span>
              </div>
              <p className="text-base font-black tabular-nums text-red-600 dark:text-red-400 leading-tight mt-0.5">
                {stats.offline}
              </p>
            </button>
          </div>

          {stats.total > 0 && (
            <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-gray-500 dark:text-gray-400 px-1">
              <span>
                Potência:{' '}
                <strong className="text-gray-800 dark:text-gray-200">
                  {formatKw(stats.currentKw)} kW
                </strong>
              </span>
              <span>
                Hoje:{' '}
                <strong className="text-gray-800 dark:text-gray-200">
                  {stats.todayKwh.toLocaleString('pt-BR', {
                    maximumFractionDigits: 0,
                  })}{' '}
                  kWh
                </strong>
              </span>
            </div>
          )}

          {failedConnectors.length > 0 && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 flex items-center gap-1.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate" title={failedConnectors.map((f) => `${BRAND_CATALOG[f.brand]?.name ?? f.brand}: ${f.message}`).join(' | ')}>
                {failedConnectors
                  .map((f) => `${BRAND_CATALOG[f.brand]?.name ?? f.brand}: limite/falha na API`)
                  .join(' · ')}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Quick Drill-Down Modal */}
      {modalFilter && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setModalFilter(null)}
        >
          <div
            className="bg-white dark:bg-gray-800 w-full max-w-3xl max-h-[85vh] rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h4 className="text-lg font-black text-gray-900 dark:text-white tracking-tight">
                    {modalTitle}
                  </h4>
                  <span
                    className={`text-xs font-black tabular-nums px-2 py-0.5 rounded-md ${
                      modalFilter === 'offline'
                        ? 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                        : modalFilter === 'warning'
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                        : modalFilter === 'online'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-orange-50 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
                    }`}
                  >
                    {filteredModalPlants.length}
                  </span>
                </div>
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mt-0.5">
                  Resumo rápido das usinas monitoradas · para histórico e gráficos detalhados, acesse Monitoramento
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalFilter(null)}
                aria-label="Fechar janela"
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter Tabs + Search */}
            <div className="px-5 py-3 border-b border-gray-100 dark:border-gray-700/70 bg-gray-50/70 dark:bg-gray-900/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setModalFilter('issues')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                    modalFilter === 'issues'
                      ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900'
                      : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
                  }`}
                >
                  Todos problemas ({stats.issues})
                </button>
                <button
                  type="button"
                  onClick={() => setModalFilter('offline')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                    modalFilter === 'offline'
                      ? 'bg-red-600 text-white'
                      : 'bg-white dark:bg-gray-800 text-red-600 dark:text-red-400 border border-gray-200 dark:border-gray-700 hover:bg-red-50 dark:hover:bg-red-950/30'
                  }`}
                >
                  Offline ({stats.offline})
                </button>
                <button
                  type="button"
                  onClick={() => setModalFilter('warning')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                    modalFilter === 'warning'
                      ? 'bg-amber-500 text-white'
                      : 'bg-white dark:bg-gray-800 text-amber-600 dark:text-amber-400 border border-gray-200 dark:border-gray-700 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                  }`}
                >
                  Alerta ({stats.warning})
                </button>
                <button
                  type="button"
                  onClick={() => setModalFilter('online')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                    modalFilter === 'online'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white dark:bg-gray-800 text-emerald-600 dark:text-emerald-400 border border-gray-200 dark:border-gray-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                  }`}
                >
                  Online ({stats.online})
                </button>
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar usina ou marca..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400"
                />
              </div>
            </div>

            {/* Plants List */}
            <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700/70">
              {filteredModalPlants.length === 0 ? (
                <div className="py-12 px-6 text-center">
                  <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto mb-2" />
                  <p className="text-sm font-bold text-gray-700 dark:text-gray-200">
                    Nenhuma usina encontrada nesse filtro
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Tente alternar o status acima ou limpar o campo de busca.
                  </p>
                </div>
              ) : (
                filteredModalPlants.map((plant) => {
                  const isOffline = plant.status === 'offline';
                  const isWarning = plant.status === 'warning';
                  const brandName = BRAND_CATALOG[plant.brand]?.name ?? plant.brand;

                  return (
                    <div
                      key={plant.id}
                      className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/80 dark:hover:bg-gray-700/30 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <BrandLogo brand={plant.brand} size="sm" className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-gray-900 dark:text-white truncate">
                              {plant.plantName || plant.clientName}
                            </span>
                            <span className="text-[11px] font-semibold text-gray-400 dark:text-gray-500">
                              {brandName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                                isOffline
                                  ? 'text-red-600 dark:text-red-400'
                                  : isWarning
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {isOffline ? (
                                <XCircle className="w-3.5 h-3.5" />
                              ) : isWarning ? (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              {isOffline ? 'Offline' : isWarning ? 'Alerta' : 'Online'}
                            </span>
                          </div>

                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-1">
                            {isOffline || isWarning ? (
                              <>
                                {plant.faultCode && (
                                  <span className="font-mono font-bold text-gray-700 dark:text-gray-300 mr-1.5">
                                    {plant.faultCode}
                                  </span>
                                )}
                                {plant.faultMessage ||
                                  (isOffline
                                    ? 'Sem comunicação recente no portal'
                                    : 'Geração abaixo do esperado ou alerta ativo')}
                              </>
                            ) : (
                              <>
                                {[plant.city, plant.state]
                                  .filter(Boolean)
                                  .join('/')}
                                {plant.inverterModel
                                  ? ` · ${plant.inverterModel}`
                                  : ''}
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 shrink-0 pl-8 sm:pl-0">
                        <span className="text-xs font-bold tabular-nums text-gray-800 dark:text-gray-200">
                          {formatKw(plant.currentPowerKw)} /{' '}
                          {formatKw(plant.installedKwp)} kWp
                        </span>
                        <span className="text-[11px] font-medium tabular-nums text-gray-400 dark:text-gray-500">
                          Hoje:{' '}
                          {plant.todayEnergyKwh.toLocaleString('pt-BR', {
                            maximumFractionDigits: 1,
                          })}{' '}
                          kWh
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-gray-100 dark:border-gray-700/80 bg-gray-50/70 dark:bg-gray-900/30 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold tabular-nums text-gray-500 dark:text-gray-400">
                Exibindo {filteredModalPlants.length} de {stats.total} usinas
                {formattedTime ? ` · leitura às ${formattedTime}` : ''}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalFilter(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                  Fechar
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalFilter(null);
                      onNavigate('MONITORAMENTO');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 transition-colors shadow-sm"
                  >
                    Abrir Monitoramento completo
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default PlantsStatusPieChart;
