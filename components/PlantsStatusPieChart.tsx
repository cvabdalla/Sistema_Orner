import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Plug, RefreshCw } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  convertExternalPlantsToPortfolio,
  syncServerConnectors,
} from '../src/modules/monitoramento/services/connectorApi';
import {
  readCachedRealPortfolio,
  writeCachedRealPortfolio,
} from '../src/modules/monitoramento/services/monitoringCache';
import { SolarBrand, SolarPlant } from '../src/modules/monitoramento/types/solar';
import type { Page } from '../types';

interface PlantsStatusPieChartProps {
  onNavigate?: (page: Page) => void;
}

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

const PlantsStatusPieChart: React.FC<PlantsStatusPieChartProps> = ({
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

  const stats = useMemo(() => {
    const total = plants.length;
    const online = plants.filter((p) => p.status === 'online').length;
    const warning = plants.filter((p) => p.status === 'warning').length;
    const offline = plants.filter((p) => p.status === 'offline').length;

    const currentKw = plants.reduce((acc, p) => acc + (p.currentPowerKw || 0), 0);
    const todayKwh = plants.reduce((acc, p) => acc + (p.todayEnergyKwh || 0), 0);

    const chartData = [
      { key: 'online', name: 'Online', value: online, color: COLORS.online },
      { key: 'warning', name: 'Alerta', value: warning, color: COLORS.warning },
      { key: 'offline', name: 'Offline', value: offline, color: COLORS.offline },
    ].filter((item) => item.value > 0);

    return {
      total,
      online,
      warning,
      offline,
      currentKw,
      todayKwh,
      chartData,
    };
  }, [plants]);

  const formattedTime = formatSyncTime(syncedAt);

  return (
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
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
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
                >
                  {stats.chartData.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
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
                    return [`${value} usinas (${pct}%)`, name];
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Bottom Legend & Quick Power Readout */}
      <div className="pt-3 border-t border-gray-100 dark:border-gray-700/60 space-y-2.5">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="px-2 py-1.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">
            <div className="flex items-center justify-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                Online
              </span>
            </div>
            <p className="text-base font-black tabular-nums text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
              {stats.online}
            </p>
          </div>

          <div className="px-2 py-1.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
            <div className="flex items-center justify-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                Alerta
              </span>
            </div>
            <p className="text-base font-black tabular-nums text-amber-600 dark:text-amber-400 leading-tight mt-0.5">
              {stats.warning}
            </p>
          </div>

          <div className="px-2 py-1.5 rounded-xl bg-red-50/70 dark:bg-red-950/30">
            <div className="flex items-center justify-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                Offline
              </span>
            </div>
            <p className="text-base font-black tabular-nums text-red-600 dark:text-red-400 leading-tight mt-0.5">
              {stats.offline}
            </p>
          </div>
        </div>

        {stats.total > 0 && (
          <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-gray-500 dark:text-gray-400 px-1">
            <span>
              Potência:{' '}
              <strong className="text-gray-800 dark:text-gray-200">
                {stats.currentKw.toLocaleString('pt-BR', {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}{' '}
                kW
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
      </div>
    </div>
  );
};

export default PlantsStatusPieChart;
