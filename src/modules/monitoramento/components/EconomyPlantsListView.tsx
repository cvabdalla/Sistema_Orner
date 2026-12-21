import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileText,
  Filter,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Unplug,
  WifiOff,
  X,
} from 'lucide-react';
import defaultPlantHouseImg from '../../../assets/images/solar_plant_house_1797857382159.jpg';
import {
  BRAND_CATALOG,
  BRAND_ORDER,
  SolarBrand,
  SolarPlant,
} from '../types/solar';
import {
  EconomyReportProfile,
  formatMonthKeyNumeric,
  getAccountsForMonth,
  isMonthIncluded,
} from '../services/economyReportService';
import {
  PlantOperationalCategory,
  computePlantEconomySummary,
  formatPlantLocation,
} from '../utils/plantEconomyMetrics';
import { BrandLogo } from './BrandLogo';

interface EconomyPlantsListViewProps {
  plants: SolarPlant[];
  savedProfiles: EconomyReportProfile[];
  syncing: boolean;
  lastSyncedAt?: string;
  onRefreshPlants: () => void;
  onSelectPlant: (plant: SolarPlant, initialTab?: 'overview' | 'reports') => void;
  onStartStandaloneReport: () => void;
  onOpenSavedProfile: (profile: EconomyReportProfile) => void;
}

type StatusFilter = 'all' | PlantOperationalCategory;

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

function DeltaIndicator({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <span className="text-xs font-medium text-slate-400 dark:text-slate-500 tabular-nums">
        —
      </span>
    );
  }
  const positive = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums whitespace-nowrap ${
        positive
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
          : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400'
      }`}
    >
      {positive ? (
        <ArrowUpRight className="w-3 h-3 shrink-0" />
      ) : (
        <ArrowDownRight className="w-3 h-3 shrink-0" />
      )}
      {fmtNum(Math.abs(value), 2)}%
    </span>
  );
}

function PrCell({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
        —
      </span>
    );
  }
  return (
    <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-800 dark:text-slate-200 tabular-nums">
      {fmtNum(value, 2)}%
    </span>
  );
}

function PlantStatusBadge({
  category,
  label,
  duration,
}: {
  category: PlantOperationalCategory;
  label: string;
  duration: string | null;
}) {
  const iconNode =
    category === 'normal' ? (
      <span className="w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
        <CheckCircle2 className="w-4 h-4" />
      </span>
    ) : category === 'alarm' ? (
      <span className="w-6 h-6 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
        <AlertOctagon className="w-4 h-4" />
      </span>
    ) : category === 'offline' ? (
      <span className="w-6 h-6 rounded-full bg-slate-500/15 text-slate-600 dark:text-slate-400 flex items-center justify-center shrink-0">
        <WifiOff className="w-3.5 h-3.5" />
      </span>
    ) : (
      <span className="w-6 h-6 rounded-full bg-orange-500/15 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
        <Unplug className="w-3.5 h-3.5" />
      </span>
    );

  return (
    <div className="flex flex-col items-center justify-center text-center leading-tight">
      <div className="inline-flex items-center gap-1.5">
        {iconNode}
        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
          {label}
        </span>
      </div>
      {duration && (
        <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums whitespace-nowrap">
          {duration}
        </span>
      )}
    </div>
  );
}

export const EconomyPlantsListView: React.FC<EconomyPlantsListViewProps> = ({
  plants,
  savedProfiles,
  syncing,
  lastSyncedAt,
  onRefreshPlants,
  onSelectPlant,
  onStartStandaloneReport,
  onOpenSavedProfile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [brandFilter, setBrandFilter] = useState<'all' | SolarBrand>('all');
  const [layoutMode, setLayoutMode] = useState<'table' | 'grid'>('table');
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);

  const profileByPlantId = useMemo(() => {
    const map = new Map<string, EconomyReportProfile>();
    for (const prof of savedProfiles) {
      if (prof.linkedPlantId && !map.has(prof.linkedPlantId)) {
        map.set(prof.linkedPlantId, prof);
      }
    }
    return map;
  }, [savedProfiles]);

  const enrichedRows = useMemo(() => {
    return plants
      .map((plant) => {
        const linkedProfile = profileByPlantId.get(plant.id) ?? null;
        const summary = computePlantEconomySummary(plant, linkedProfile);
        return { plant, linkedProfile, summary };
      })
      .sort((a, b) => {
        const nameA = (a.plant.plantName || a.plant.clientName || '').toLowerCase();
        const nameB = (b.plant.plantName || b.plant.clientName || '').toLowerCase();
        return nameA.localeCompare(nameB, 'pt-BR');
      });
  }, [plants, profileByPlantId]);

  const counts = useMemo(() => {
    let normal = 0;
    let offline = 0;
    let alarm = 0;
    let noComm = 0;
    for (const row of enrichedRows) {
      if (row.summary.category === 'normal') normal += 1;
      else if (row.summary.category === 'offline') offline += 1;
      else if (row.summary.category === 'alarm') alarm += 1;
      else noComm += 1;
    }
    return {
      total: enrichedRows.length,
      normal,
      offline,
      alarm,
      noComm,
    };
  }, [enrichedRows]);

  const availableBrands = useMemo(() => {
    const present = new Set(plants.map((p) => p.brand));
    return BRAND_ORDER.filter((b) => present.has(b));
  }, [plants]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRows.filter(({ plant, summary }) => {
      if (statusFilter !== 'all' && summary.category !== statusFilter) {
        return false;
      }
      if (brandFilter !== 'all' && plant.brand !== brandFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        plant.plantName,
        plant.clientName,
        plant.city,
        plant.state,
        plant.portalName,
        BRAND_CATALOG[plant.brand]?.name ?? '',
        plant.inverterModel,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [enrichedRows, statusFilter, brandFilter, searchQuery]);

  const standaloneSavedProfiles = useMemo(() => {
    const plantIdSet = new Set(plants.map((p) => p.id));
    return savedProfiles.filter(
      (p) => !p.linkedPlantId || !plantIdSet.has(p.linkedPlantId),
    );
  }, [savedProfiles, plants]);

  const handleExportCsv = () => {
    const header = [
      'Usina',
      'Cidade',
      'UF',
      'Potencia (kWp)',
      'Geracao Hoje (kWh)',
      'Geracao Mes (kWh)',
      'Geracao Total (MWh)',
      '1D (%)',
      '30D (%)',
      'PR Mensal (%)',
      'Status',
      'Portal',
    ];
    const lines = filteredRows.map(({ plant, summary }) =>
      [
        `"${(plant.plantName || plant.clientName || '').replace(/"/g, '""')}"`,
        `"${(plant.city || '').replace(/"/g, '""')}"`,
        `"${plant.state || ''}"`,
        plant.installedKwp.toFixed(2),
        plant.todayEnergyKwh.toFixed(2),
        plant.monthEnergyKwh.toFixed(2),
        plant.totalEnergyMwh.toFixed(3),
        summary.delta1dPct !== null ? summary.delta1dPct.toFixed(2) : '',
        summary.delta30dPct !== null ? summary.delta30dPct.toFixed(2) : '',
        summary.prMonthlyPct !== null ? summary.prMonthlyPct.toFixed(2) : '',
        summary.statusLabel,
        BRAND_CATALOG[plant.brand]?.name ?? plant.brand,
      ].join(';'),
    );
    const csv = ['\uFEFF' + header.join(';'), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `usinas-relatorio-economia-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summaryCards: Array<{
    id: StatusFilter;
    label: string;
    count: number;
    icon: React.ReactNode;
    accentRing: string;
  }> = [
    {
      id: 'normal',
      label: 'Normal',
      count: counts.normal,
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
      accentRing: 'border-emerald-500 ring-2 ring-emerald-500/20',
    },
    {
      id: 'offline',
      label: 'Offline',
      count: counts.offline,
      icon: <WifiOff className="w-4 h-4 text-slate-500 dark:text-slate-400" />,
      accentRing: 'border-slate-500 ring-2 ring-slate-500/20',
    },
    {
      id: 'alarm',
      label: 'Alarme',
      count: counts.alarm,
      icon: <AlertOctagon className="w-4 h-4 text-red-600 dark:text-red-400" />,
      accentRing: 'border-red-500 ring-2 ring-red-500/20',
    },
    {
      id: 'no_comm',
      label: 'Sem Comunicação',
      count: counts.noComm,
      icon: <Unplug className="w-4 h-4 text-orange-600 dark:text-orange-400" />,
      accentRing: 'border-orange-500 ring-2 ring-orange-500/20',
    },
  ];

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Contextual Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Monitoramento</span>
            <span aria-hidden="true">/</span>
            <span className="text-orange-600 dark:text-orange-400 font-semibold">
              Relatório de Economia · Usinas
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight mt-0.5">
            Usinas &amp; Relatórios de Economia
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Selecione uma usina para abrir a visão geral detalhada, gráficos de geração e gerar relatórios em PDF.
            {lastSyncedAt && (
              <span className="ml-1.5 tabular-nums">
                · Última sincronização:{' '}
                {new Date(lastSyncedAt).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefreshPlants}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Sincronizando...' : 'Atualizar Usinas'}
          </button>

          <button
            type="button"
            onClick={() => setShowSavedDrawer((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              showSavedDrawer
                ? 'bg-orange-50 text-orange-700 border-orange-300 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-700'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Salvos ({savedProfiles.length})
          </button>

          <button
            type="button"
            onClick={onStartStandaloneReport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors shadow-xs whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Relatório Avulso
          </button>
        </div>
      </div>

      {/* Saved Reports Quick Drawer */}
      {showSavedDrawer && (
        <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Relatórios Salvos ({savedProfiles.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Abra rapidamente qualquer relatório já criado ou atualizado na nuvem.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSavedDrawer(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Fechar lista de relatórios salvos"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {savedProfiles.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              Nenhum relatório salvo ainda. Clique em uma usina abaixo ou em &quot;Relatório Avulso&quot; para gerar o primeiro.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {savedProfiles.map((prof) => {
                const activeMonths = prof.months.filter(isMonthIncluded).length;
                const ucCount = getAccountsForMonth(prof).length;
                const matchedPlant = prof.linkedPlantId
                  ? plants.find((pl) => pl.id === prof.linkedPlantId)
                  : undefined;

                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => {
                      if (matchedPlant) {
                        onSelectPlant(matchedPlant, 'reports');
                      } else {
                        onOpenSavedProfile(prof);
                      }
                    }}
                    className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-orange-400 dark:hover:border-orange-500 bg-slate-50/60 dark:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {prof.clientName.trim() || 'Cliente sem nome'}
                      </span>
                      {prof.linkedBrand && <BrandLogo brand={prof.linkedBrand} size="xs" />}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      <span className="font-semibold text-orange-600 dark:text-orange-400">
                        {formatMonthKeyNumeric(prof.referenceMonth)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeMonths}m na análise</span>
                      {ucCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{ucCount} UC{ucCount > 1 ? 's' : ''}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* GDASH-Style Status Summary Cards */}
      <section
        aria-label="Resumo operacional das usinas"
        className="grid grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left bg-white dark:bg-slate-900 rounded-xl border p-4 transition-all cursor-pointer ${
            statusFilter === 'all'
              ? 'border-orange-500 ring-2 ring-orange-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-orange-50 dark:bg-orange-950/50 flex items-center justify-center shrink-0">
              <Sun className="w-4 h-4 text-orange-600 dark:text-orange-400" />
            </div>
            <div className="min-w-0">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                Todas as Usinas
              </span>
              <span className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {counts.total}
              </span>
            </div>
          </div>
        </button>

        {summaryCards.map((card) => {
          const isActive = statusFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setStatusFilter(isActive ? 'all' : card.id)}
              className={`text-left bg-white dark:bg-slate-900 rounded-xl border p-4 transition-all cursor-pointer ${
                isActive
                  ? card.accentRing
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-slate-100/80 dark:bg-slate-800 flex items-center justify-center shrink-0">
                  {card.icon}
                </div>
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                    {card.label}
                  </span>
                  <div className="flex items-baseline gap-1 mt-0.5 tabular-nums">
                    <span className="text-xl font-bold text-slate-900 dark:text-white">
                      {card.count}
                    </span>
                    <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                      / {counts.total}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Main Plant Directory Card */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Search, Brand Filter & Layout Controls */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-2.5 max-w-2xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Busque suas usinas por nome, cidade ou portal..."
                className="w-full pl-9 pr-8 py-2 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="relative inline-flex items-center">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value as 'all' | SolarBrand)}
                aria-label="Filtrar por portal"
                className="pl-8 pr-7 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 cursor-pointer"
              >
                <option value="all">Todos os portais ({availableBrands.length})</option>
                {availableBrands.map((b) => (
                  <option key={b} value={b}>
                    {BRAND_CATALOG[b].name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {filteredRows.length} de {counts.total} usinas
            </span>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRows.length === 0}
              title="Exportar lista filtrada em CSV"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>

            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setLayoutMode('table')}
                aria-label="Visualização em tabela"
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  layoutMode === 'table'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('grid')}
                aria-label="Visualização em grade"
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  layoutMode === 'grid'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Empty / Loading States */}
        {syncing && plants.length === 0 ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center mx-auto">
              <Sun className="w-6 h-6" />
            </div>
            <div className="max-w-md mx-auto">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {plants.length === 0
                  ? 'Nenhuma usina sincronizada encontrada'
                  : 'Nenhuma usina corresponde aos filtros selecionados'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {plants.length === 0
                  ? 'Clique em "Atualizar Usinas" para buscar suas usinas dos portais conectados ou inicie um Relatório Avulso.'
                  : 'Limpe os filtros ou ajuste a busca para visualizar todas as usinas.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              {plants.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                    setBrandFilter('all');
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Limpar filtros
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onRefreshPlants}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Atualizar Usinas
                  </button>
                  <button
                    type="button"
                    onClick={onStartStandaloneReport}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Relatório Avulso
                  </button>
                </>
              )}
            </div>
          </div>
        ) : layoutMode === 'table' ? (
          /* GDASH-STYLE TABLE VIEW */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1040px]">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-4 pr-3">Usina</th>
                  <th className="py-3 px-3">Localização</th>
                  <th className="py-3 px-3 text-right">Potência</th>
                  <th className="py-3 px-2.5 text-center" title="Variação da geração de hoje frente ao esperado até o momento">
                    1D
                  </th>
                  <th className="py-3 px-2.5 text-center" title="Variação da geração acumulada no mês frente ao esperado">
                    30D
                  </th>
                  <th className="py-3 px-2.5 text-center" title="Variação da geração nos últimos 12 meses salvos">
                    12M
                  </th>
                  <th className="py-3 px-2.5 text-center">PR Mensal</th>
                  <th className="py-3 px-2.5 text-center">PR Anual</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-3">Portal</th>
                  <th className="py-3 pl-2 pr-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredRows.map(({ plant, linkedProfile, summary }) => {
                  const displayName = plant.plantName || plant.clientName || 'Usina Solar';
                  const locationText = formatPlantLocation(plant.city, plant.state);

                  return (
                    <tr
                      key={plant.id}
                      onClick={() => onSelectPlant(plant, 'overview')}
                      className="group hover:bg-orange-50/40 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 pl-4 pr-3">
                        <div className="flex items-center gap-3 min-w-0 max-w-[260px]">
                          <div className="w-11 h-9 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shrink-0">
                            <img
                              src={defaultPlantHouseImg}
                              alt={`Usina ${displayName}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-xs font-bold text-slate-900 dark:text-white truncate group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors">
                              {displayName}
                            </span>
                            <span className="block text-[11px] text-slate-400 dark:text-slate-500 truncate tabular-nums">
                              Hoje: {fmtNum(plant.todayEnergyKwh, 1)} kWh
                              {linkedProfile && (
                                <>
                                  {' · '}
                                  <span className="text-orange-600 dark:text-orange-400 font-medium">
                                    Relatório {formatMonthKeyNumeric(linkedProfile.referenceMonth)}
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <span className="text-xs text-slate-600 dark:text-slate-300 truncate block max-w-[150px]">
                          {locationText || '—'}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {plant.installedKwp > 0 ? `${fmtNum(plant.installedKwp, 2)} kWp` : '—'}
                        </span>
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <DeltaIndicator value={summary.delta1dPct} />
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <DeltaIndicator value={summary.delta30dPct} />
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <DeltaIndicator value={summary.delta12mPct} />
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <PrCell value={summary.prMonthlyPct} />
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <PrCell value={summary.prAnnualPct} />
                      </td>

                      <td className="py-2.5 px-3">
                        <PlantStatusBadge
                          category={summary.category}
                          label={summary.statusLabel}
                          duration={summary.statusDurationLabel}
                        />
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <BrandLogo brand={plant.brand} size="sm" />
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            {BRAND_CATALOG[plant.brand]?.name ?? plant.brand}
                          </span>
                        </div>
                      </td>

                      <td
                        className="py-2.5 pl-2 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectPlant(plant, 'overview')}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Detalhes
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPlant(plant, 'reports')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            Relatório
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* GRID CARDS VIEW */
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredRows.map(({ plant, summary }) => {
              const displayName = plant.plantName || plant.clientName || 'Usina Solar';
              const locationText = formatPlantLocation(plant.city, plant.state);

              return (
                <div
                  key={plant.id}
                  onClick={() => onSelectPlant(plant, 'overview')}
                  className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-orange-400 dark:hover:border-orange-500 overflow-hidden transition-all cursor-pointer flex flex-col"
                >
                  <div className="relative h-32 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <img
                      src={defaultPlantHouseImg}
                      alt={`Usina ${displayName}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
                    <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between gap-2 text-white">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold truncate">{displayName}</h3>
                        <p className="text-[11px] text-slate-200 flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {locationText || 'Localização não informada'}
                        </p>
                      </div>
                      <BrandLogo brand={plant.brand} size="sm" />
                    </div>
                  </div>

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="grid grid-cols-3 gap-2 text-center border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div>
                        <span className="block text-[10px] text-slate-400">Potência</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          {fmtNum(plant.installedKwp, 2)} kWp
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-400">Mês</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          {fmtNum(plant.monthEnergyKwh, 0)} kWh
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-400">Economia Mês</span>
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {fmtCurrency(summary.economyMonthBrl)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <PlantStatusBadge
                        category={summary.category}
                        label={summary.statusLabel}
                        duration={summary.statusDurationLabel}
                      />
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectPlant(plant, 'reports')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Relatório
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Standalone / Non-Monitored Saved Reports (if any) */}
      {standaloneSavedProfiles.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Relatórios Avulsos Salvos ({standaloneSavedProfiles.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clientes sem usina vinculada ao monitoramento cujos relatórios foram gerados por PDF ou preenchimento manual.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {standaloneSavedProfiles.map((prof) => {
              const activeMonths = prof.months.filter(isMonthIncluded).length;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => onOpenSavedProfile(prof)}
                  className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-orange-400 dark:hover:border-orange-500 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                      {prof.clientName.trim() || 'Cliente sem nome'}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Ref. {formatMonthKeyNumeric(prof.referenceMonth)} · {fmtNum(prof.installedKwp, 1)} kWp · {activeMonths}m
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-orange-600 dark:text-orange-400 shrink-0">
                    Abrir →
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
