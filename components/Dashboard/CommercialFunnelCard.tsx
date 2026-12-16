import React, { useMemo } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Sparkles,
  Wrench,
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
} from 'recharts';
import type {
  LavagemClient,
  LavagemRecord,
  ManutencaoRecord,
  Page,
  SavedOrcamento,
} from '../../types';

interface CommercialFunnelCardProps {
  orcamentos: SavedOrcamento[];
  lavagemClients: LavagemClient[];
  lavagemRecords: LavagemRecord[];
  maintenances: ManutencaoRecord[];
  currentYear: number;
  onNavigate?: (page: Page) => void;
  canAccess: (page: Page) => boolean;
}

const formatCompactCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(val);

const getOrcamentoPrice = (orc: SavedOrcamento): number => {
  if (orc.variants?.length) {
    const p = orc.variants.find((v) => v.isPrincipal) || orc.variants[0];
    return Number(p.calculated?.precoVendaFinal) || 0;
  }
  return Number(orc.calculated?.precoVendaFinal) || 0;
};

export const CommercialFunnelCard: React.FC<CommercialFunnelCardProps> = ({
  orcamentos,
  lavagemClients,
  lavagemRecords,
  maintenances,
  currentYear,
  onNavigate,
  canAccess,
}) => {
  const data = useMemo(() => {
    const isInCurrentYear = (dateStr?: string) => {
      if (!dateStr) return false;
      return parseInt(dateStr.substring(0, 4), 10) === currentYear;
    };

    const openOrcamentos = orcamentos.filter((o) => o.status === 'Em Aberto');
    const openTotalValue = openOrcamentos.reduce(
      (acc, o) => acc + getOrcamentoPrice(o),
      0,
    );

    const ytdOrcs = orcamentos.filter((o) => isInCurrentYear(o.savedAt));
    const ytdApproved = ytdOrcs.filter(
      (o) => o.status === 'Aprovado' || o.status === 'Finalizado',
    ).length;
    const ytdOpen = ytdOrcs.filter((o) => o.status === 'Em Aberto').length;
    const ytdOther = Math.max(0, ytdOrcs.length - ytdApproved - ytdOpen);
    const conversionRate =
      ytdOrcs.length > 0 ? Math.round((ytdApproved / ytdOrcs.length) * 100) : 0;

    const funnelPieData = [
      { name: 'Aprovados', value: ytdApproved, color: '#16A34A' },
      { name: 'Em Aberto', value: ytdOpen, color: '#EA580C' },
      { name: 'Parados/Perdidos', value: ytdOther, color: '#94A3B8' },
    ].filter((d) => d.value > 0);

    // Mini 4-month commercial rhythm bar chart
    const today = new Date();
    const monthlyTrend = [];
    for (let i = 3; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const m = d.getMonth() + 1;
      const y = d.getFullYear();
      const rawMonth = d
        .toLocaleString('pt-BR', { month: 'short' })
        .replace('.', '');
      const label = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);

      const monthOrcs = orcamentos.filter((o) => {
        if (!o.savedAt) return false;
        const parts = o.savedAt.split('-');
        return parseInt(parts[0], 10) === y && parseInt(parts[1], 10) === m;
      });
      const aprovados = monthOrcs.filter(
        (o) => o.status === 'Aprovado' || o.status === 'Finalizado',
      ).length;
      monthlyTrend.push({
        name: label,
        criados: monthOrcs.length,
        aprovados,
      });
    }

    // Post-sales counts
    const nextWeek = new Date();
    nextWeek.setDate(today.getDate() + 7);
    const todayStr = today.toISOString().split('T')[0];
    const nextWeekStr = nextWeek.toISOString().split('T')[0];

    const upcomingWashes = lavagemRecords.filter(
      (r) => r.status === 'scheduled' && r.date >= todayStr && r.date <= nextWeekStr,
    ).length;
    const overdueWashes = lavagemRecords.filter(
      (r) => r.status === 'scheduled' && r.date < todayStr,
    ).length;

    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(today.getFullYear() - 1);
    const oneYearAgoStr = oneYearAgo.toISOString().split('T')[0];

    const washOpportunities = lavagemClients.filter(
      (c) =>
        !c.package_id &&
        c.installation_end_date &&
        c.installation_end_date <= oneYearAgoStr,
    ).length;

    const openMaintenances = maintenances.filter((m) => {
      const st = (m.status || '').trim().toLowerCase();
      return st !== 'finalizado' && st !== 'cancelado' && st !== 'concluído';
    }).length;

    return {
      openCount: openOrcamentos.length,
      openTotalValue,
      ytdTotal: ytdOrcs.length,
      ytdApproved,
      ytdOpen,
      ytdOther,
      conversionRate,
      funnelPieData,
      monthlyTrend,
      upcomingWashes,
      overdueWashes,
      washOpportunities,
      openMaintenances,
    };
  }, [orcamentos, lavagemClients, lavagemRecords, maintenances, currentYear]);

  const navigateIfAllowed = (page: Page) => {
    if (onNavigate && canAccess(page)) {
      onNavigate(page);
    }
  };

  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 shadow-sm flex flex-col justify-between overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700/70 flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2">
          <h3 className="text-base font-black text-gray-900 dark:text-white tracking-tight">
            Funil Comercial & Pós-Venda
          </h3>
          <span className="text-[10px] font-bold tabular-nums text-gray-400 dark:text-gray-500">
            · {currentYear}
          </span>
        </div>
        {onNavigate && canAccess('ORCAMENTO') && (
          <button
            type="button"
            onClick={() => navigateIfAllowed('ORCAMENTO')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-700/60 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200/80 dark:border-gray-600/60 transition-colors whitespace-nowrap shrink-0"
          >
            Orçamentos
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        {/* Top Visual Row: Conversion Donut + Mini 4-Month Bar Chart */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          {/* Conversion Donut */}
          <div className="sm:col-span-6 flex items-center gap-3">
            <div className="relative w-[108px] h-[108px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      data.funnelPieData.length > 0
                        ? data.funnelPieData
                        : [{ name: 'Sem dados', value: 1, color: '#E2E8F0' }]
                    }
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={35}
                    outerRadius={49}
                    paddingAngle={data.funnelPieData.length > 1 ? 3 : 0}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {(data.funnelPieData.length > 0
                      ? data.funnelPieData
                      : [{ name: 'Sem dados', value: 1, color: '#E2E8F0' }]
                    ).map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  {data.funnelPieData.length > 0 && (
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
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-lg font-black tabular-nums text-gray-900 dark:text-white leading-none">
                  {data.conversionRate}%
                </span>
                <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  conversão
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-gray-600 dark:text-gray-300">
                  <span className="w-2 h-2 rounded-sm bg-emerald-600" />
                  Aprov.
                </span>
                <span className="font-black tabular-nums text-gray-900 dark:text-white">
                  {data.ytdApproved}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-gray-600 dark:text-gray-300">
                  <span className="w-2 h-2 rounded-sm bg-orange-500" />
                  Abertos
                </span>
                <span className="font-black tabular-nums text-orange-600 dark:text-orange-400">
                  {data.openCount}
                </span>
              </div>
              <div className="pt-1 border-t border-gray-100 dark:border-gray-700/70">
                <span className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 block">
                  Em negociação
                </span>
                <span className="text-xs font-black tabular-nums text-orange-600 dark:text-orange-400">
                  {formatCompactCurrency(data.openTotalValue)}
                </span>
              </div>
            </div>
          </div>

          {/* 4-Month Proposals Bar Chart */}
          <div className="sm:col-span-6 sm:border-l sm:border-gray-100 sm:dark:border-gray-700/70 sm:pl-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                Orçamentos (4m)
              </span>
              <span className="inline-flex items-center gap-2 text-[9px] font-bold text-gray-400">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-slate-300 dark:bg-slate-600" />
                  Total
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-emerald-500" />
                  Aprov.
                </span>
              </span>
            </div>
            <div className="h-[104px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.monthlyTrend}
                  margin={{ top: 6, right: 2, left: 2, bottom: 0 }}
                  barGap={2}
                >
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 700 }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                    contentStyle={{
                      backgroundColor: 'rgba(15, 23, 42, 0.94)',
                      border: 'none',
                      borderRadius: '0.5rem',
                      color: '#fff',
                      fontSize: '11px',
                      padding: '5px 8px',
                    }}
                  />
                  <Bar
                    dataKey="criados"
                    name="Criados"
                    fill="#CBD5E1"
                    radius={[3, 3, 0, 0]}
                    barSize={10}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="aprovados"
                    name="Aprovados"
                    fill="#16A34A"
                    radius={[3, 3, 0, 0]}
                    barSize={10}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Bottom Visual Tiles: Pós-Venda & Campo */}
        <div className="grid grid-cols-3 gap-2.5">
          {/* Oportunidades +1 ano */}
          <button
            type="button"
            onClick={() => navigateIfAllowed('INSTALACOES_LAVAGEM')}
            disabled={!canAccess('INSTALACOES_LAVAGEM')}
            className="p-3 rounded-xl border border-gray-200/80 dark:border-gray-700/70 bg-gray-50/70 dark:bg-gray-900/30 hover:border-amber-300 dark:hover:border-amber-700 transition-colors text-left flex flex-col justify-between gap-2 disabled:cursor-default"
          >
            <div className="flex items-center justify-between">
              <Sparkles
                className={`w-4 h-4 ${
                  data.washOpportunities > 0
                    ? 'text-amber-500'
                    : 'text-gray-400'
                }`}
              />
              <span className="h-1.5 w-6 rounded-full bg-amber-400/80" />
            </div>
            <div>
              <span
                className={`text-xl font-black tabular-nums leading-none block ${
                  data.washOpportunities > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-gray-700 dark:text-gray-300'
                }`}
              >
                {data.washOpportunities}
              </span>
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mt-1 leading-tight">
                Lavagem +1 ano
              </span>
            </div>
          </button>

          {/* Agenda de Lavagens */}
          <button
            type="button"
            onClick={() => navigateIfAllowed('INSTALACOES_LAVAGEM')}
            disabled={!canAccess('INSTALACOES_LAVAGEM')}
            className="p-3 rounded-xl border border-gray-200/80 dark:border-gray-700/70 bg-gray-50/70 dark:bg-gray-900/30 hover:border-cyan-300 dark:hover:border-cyan-700 transition-colors text-left flex flex-col justify-between gap-2 disabled:cursor-default"
          >
            <div className="flex items-center justify-between">
              <CalendarClock
                className={`w-4 h-4 ${
                  data.overdueWashes > 0
                    ? 'text-red-500'
                    : data.upcomingWashes > 0
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-gray-400'
                }`}
              />
              <span
                className={`h-1.5 w-6 rounded-full ${
                  data.overdueWashes > 0 ? 'bg-red-500' : 'bg-cyan-500/80'
                }`}
              />
            </div>
            <div>
              <span
                className={`text-xl font-black tabular-nums leading-none block ${
                  data.overdueWashes > 0
                    ? 'text-red-600 dark:text-red-400'
                    : data.upcomingWashes > 0
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-gray-700 dark:text-gray-300'
                }`}
              >
                {data.overdueWashes + data.upcomingWashes}
              </span>
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mt-1 leading-tight tabular-nums">
                {data.overdueWashes > 0
                  ? `${data.overdueWashes} atras. · ${data.upcomingWashes} 7d`
                  : 'Lavagens 7d'}
              </span>
            </div>
          </button>

          {/* Manutenções */}
          <button
            type="button"
            onClick={() => navigateIfAllowed('MANUTENCAO')}
            disabled={!canAccess('MANUTENCAO')}
            className="p-3 rounded-xl border border-gray-200/80 dark:border-gray-700/70 bg-gray-50/70 dark:bg-gray-900/30 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors text-left flex flex-col justify-between gap-2 disabled:cursor-default"
          >
            <div className="flex items-center justify-between">
              <Wrench
                className={`w-4 h-4 ${
                  data.openMaintenances > 0
                    ? 'text-indigo-500 dark:text-indigo-400'
                    : 'text-gray-400'
                }`}
              />
              <span className="h-1.5 w-6 rounded-full bg-indigo-500/80" />
            </div>
            <div>
              <span
                className={`text-xl font-black tabular-nums leading-none block ${
                  data.openMaintenances > 0
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-gray-700 dark:text-gray-300'
                }`}
              >
                {data.openMaintenances}
              </span>
              <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mt-1 leading-tight">
                Manutenções
              </span>
            </div>
          </button>
        </div>
      </div>
    </section>
  );
};

export default CommercialFunnelCard;
