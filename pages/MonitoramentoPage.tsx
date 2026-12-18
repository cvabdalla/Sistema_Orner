import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Layers,
  LayoutDashboard,
  Plug,
  RefreshCw,
  Users,
} from 'lucide-react';
import { AlertsView } from '../src/modules/monitoramento/components/AlertsView';
import { ApiConnectorsView } from '../src/modules/monitoramento/components/ApiConnectorsView';
import { BrandLogo } from '../src/modules/monitoramento/components/BrandLogo';
import { ClientsDirectoryView } from '../src/modules/monitoramento/components/ClientsDirectoryView';
import { OverviewView } from '../src/modules/monitoramento/components/OverviewView';
import { PlantDetailDrawer } from '../src/modules/monitoramento/components/PlantDetailDrawer';
import { SystemsByBrandView } from '../src/modules/monitoramento/components/SystemsByBrandView';
import {
  ConnectorSyncResponse,
  PlantLiveMetrics,
} from '../src/modules/monitoramento/services/connectorApi';
import { buildPlantsCsv } from '../src/modules/monitoramento/services/solarRepository';
import {
  ApSystemsDailySnapshot,
  FailedConnectorNotice,
  MONITORING_CACHE_UPDATED_EVENT,
  hydrateApSystemsIntoLocalCache,
  isApSystemsDirectLoginActive,
  isApSystemsSnapshotFromToday,
  isCacheFresh,
  readCachedRealPortfolio,
  readLocalApSystemsSnapshot,
  syncPortfolioSmart,
} from '../src/modules/monitoramento/services/monitoringCache';
import {
  ActiveView,
  BRAND_CATALOG,
  BRAND_ORDER,
  SolarBrand,
  SolarPlant,
} from '../src/modules/monitoramento/types/solar';
import { computePlantTodayPr } from '../src/modules/monitoramento/utils/solarPerformance';

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const MONITORAMENTO_AUTO_SYNC_TTL_MS = 5 * 60_000; // 5 min auto-refresh cooldown (APsystems protegido em 1x/dia)

interface MonitoramentoPageProps {
  isAdmin?: boolean;
}

function formatApSystemsDailyTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

const MonitoramentoPage: React.FC<MonitoramentoPageProps> = ({
  isAdmin = false,
}) => {
  const initialCache = useMemo(() => readCachedRealPortfolio(), []);
  const [plants, setPlants] = useState<SolarPlant[]>(
    () => initialCache?.plants ?? [],
  );
  const [liveBrands, setLiveBrands] = useState<SolarBrand[]>(
    () => initialCache?.liveBrands ?? [],
  );
  const [failedConnectors, setFailedConnectors] = useState<FailedConnectorNotice[]>(
    () => initialCache?.failedConnectors ?? [],
  );
  const [apSystemsSnapshot, setApSystemsSnapshot] =
    useState<ApSystemsDailySnapshot | null>(() => readLocalApSystemsSnapshot());
  const [hasSyncedOnce, setHasSyncedOnce] = useState<boolean>(
    () => Boolean(initialCache && initialCache.plants.length > 0),
  );
  const [syncing, setSyncing] = useState<boolean>(
    () => !isCacheFresh(initialCache, MONITORAMENTO_AUTO_SYNC_TTL_MS),
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [apSystemsDirectLogin, setApSystemsDirectLogin] = useState<boolean | null>(
    null,
  );
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [selectedBrand, setSelectedBrand] = useState<SolarBrand | 'all'>('all');
  const [selectedPlantId, setSelectedPlantId] = useState<string | null>(null);

  useEffect(() => {
    void isApSystemsDirectLoginActive().then(setApSystemsDirectLogin);
  }, []);

  const applyCacheToState = useCallback(() => {
    const cached = readCachedRealPortfolio();
    if (cached) {
      setLiveBrands(cached.liveBrands);
      setPlants(cached.plants);
      setFailedConnectors(cached.failedConnectors ?? []);
      if (cached.plants.length > 0) {
        setHasSyncedOnce(true);
      }
    }
    const localAp = readLocalApSystemsSnapshot();
    if (localAp) {
      setApSystemsSnapshot(localAp);
    }
  }, []);

  const syncAll = useCallback(async (): Promise<ConnectorSyncResponse | null> => {
    setSyncing(true);
    setSyncError(null);
    try {
      const { portfolio, response, apSystemsSnapshot: nextAp } =
        await syncPortfolioSmart({ isAdmin });
      setLiveBrands(portfolio.liveBrands);
      setPlants(portfolio.plants);
      setFailedConnectors(portfolio.failedConnectors ?? []);
      if (nextAp) {
        setApSystemsSnapshot(nextAp);
      }
      return response;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível comunicar com o servidor de monitoramento (/api/connectors/sync).';
      setSyncError(msg);
      return null;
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
    if (!isCacheFresh(initialCache, MONITORAMENTO_AUTO_SYNC_TTL_MS)) {
      void syncAll();
    } else {
      void hydrateApSystemsIntoLocalCache().then((snap) => {
        if (snap) setApSystemsSnapshot(snap);
        applyCacheToState();
      });
    }
  }, [initialCache, syncAll, applyCacheToState]);

  const selectedPlant = useMemo(
    () => plants.find((p) => p.id === selectedPlantId) ?? null,
    [plants, selectedPlantId],
  );

  const handleHydratePlantMetrics = useCallback(
    (plantId: string, metrics: PlantLiveMetrics) => {
      setPlants((prev) =>
        prev.map((p) => {
          if (p.id !== plantId) return p;
          const nextCurrent =
            typeof metrics.currentPowerKw === 'number' && metrics.currentPowerKw > 0
              ? metrics.currentPowerKw
              : p.currentPowerKw;
          const nextToday =
            typeof metrics.todayEnergyKwh === 'number' && metrics.todayEnergyKwh > 0
              ? metrics.todayEnergyKwh
              : p.todayEnergyKwh;
          const nextMonth =
            typeof metrics.monthEnergyKwh === 'number' && metrics.monthEnergyKwh > 0
              ? metrics.monthEnergyKwh
              : p.monthEnergyKwh;
          const nextTotal =
            typeof metrics.totalEnergyMwh === 'number' && metrics.totalEnergyMwh > 0
              ? metrics.totalEnergyMwh
              : p.totalEnergyMwh;
          if (
            nextCurrent === p.currentPowerKw &&
            nextToday === p.todayEnergyKwh &&
            nextMonth === p.monthEnergyKwh &&
            nextTotal === p.totalEnergyMwh
          ) {
            return p;
          }
          const pr = computePlantTodayPr({
            status: p.status,
            installedKwp: p.installedKwp,
            todayEnergyKwh: nextToday,
            currentPowerKw: nextCurrent,
            monthEnergyKwh: nextMonth,
            expectedFullDayKwh: p.expectedTodayKwh,
            lastSyncAt: p.lastSyncAt,
          });
          return {
            ...p,
            currentPowerKw: nextCurrent,
            todayEnergyKwh: nextToday,
            monthEnergyKwh: nextMonth,
            totalEnergyMwh: nextTotal,
            performanceRatio: pr,
          };
        }),
      );
    },
    [],
  );

  const problemCount = useMemo(
    () => plants.filter((p) => p.status !== 'online').length,
    [plants],
  );

  const activeBrands = useMemo(() => {
    return BRAND_ORDER.filter(
      (b) => liveBrands.includes(b) || plants.some((p) => p.brand === b),
    );
  }, [liveBrands, plants]);

  const handleExportCsv = () => {
    const csv = buildPlantsCsv(plants);
    downloadBlob('solarsync_consulta_usinas.csv', csv, 'text/csv;charset=utf-8');
  };

  const navigate = (view: ActiveView) => {
    setActiveView(view);
    if (view !== 'systems') {
      setSelectedBrand('all');
    }
  };

  const openBrandView = (brand: SolarBrand) => {
    setSelectedBrand(brand);
    setActiveView('systems');
  };

  const navItems: Array<{
    id: ActiveView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    {
      id: 'alerts',
      label: 'Alertas e Falhas',
      icon: AlertTriangle,
      count: problemCount,
    },
    {
      id: 'systems',
      label: 'Sistemas por Marca',
      icon: Layers,
      count: plants.length,
    },
    { id: 'clients', label: 'Carteira de Clientes', icon: Users },
    { id: 'connectors', label: 'Integrações', icon: Plug },
  ];

  const breadcrumbLabel = useMemo(() => {
    if (activeView === 'overview') return 'Visão Geral';
    if (activeView === 'alerts') return 'Alertas e Falhas';
    if (activeView === 'clients') return 'Carteira de Clientes';
    if (activeView === 'connectors') return 'Integrações';
    if (selectedBrand === 'all') return 'Todos os Sistemas';
    return `${BRAND_CATALOG[selectedBrand].name} (${BRAND_CATALOG[selectedBrand].portal})`;
  }, [activeView, selectedBrand]);

  return (
    <div className="max-w-[1480px] mx-auto space-y-5 text-slate-900 dark:text-slate-100">
      {/* Cabeçalho e Navegação Interna do Módulo de Monitoramento */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                Monitoramento SolarSync
              </span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200 truncate">
                {activeView === 'systems' && selectedBrand !== 'all' && (
                  <BrandLogo brand={selectedBrand} size="xs" />
                )}
                <span className="truncate">{breadcrumbLabel}</span>
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5 tracking-tight">
              Monitoramento de Usinas
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {apSystemsDirectLogin === false && (
              <div
                title="Para economizar créditos da API APsystems OpenAPI Lv0, a consulta roda automaticamente no máximo 1x por dia na primeira abertura do sistema por um Administrador. Configure Usuário e Senha em Integrações para liberar acesso direto sem limite."
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="whitespace-nowrap">
                  APsystems 1x/dia:{' '}
                  <strong className="font-semibold text-slate-800 dark:text-slate-100">
                    {isApSystemsSnapshotFromToday(apSystemsSnapshot)
                      ? `hoje às ${formatApSystemsDailyTime(apSystemsSnapshot?.syncedAt) || 'atualizado'}`
                      : apSystemsSnapshot?.syncedAt
                        ? 'usando leitura anterior'
                        : 'aguardando 1º acesso admin'}
                  </strong>
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={syncAll}
              disabled={syncing}
              title={
                apSystemsDirectLogin === false
                  ? 'Atualiza Growatt, FoxESS, Deye, Intelbras e GoodWe agora (APsystems OpenAPI permanece protegido em 1x/dia)'
                  : 'Atualiza todas as plataformas conectadas agora (incluindo APsystems EMA)'
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 shadow-xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncing ? 'Consultando...' : 'Consultar Portais'}</span>
            </button>
          </div>
        </div>

        {/* Abas principais */}
        <div className="px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/40">
          <nav
            aria-label="Seções do monitoramento"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 dark:bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span
                      className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded-md ${
                        item.id === 'alerts' && item.count > 0 && !isActive
                          ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-semibold'
                          : isActive
                            ? 'bg-white/15 text-white'
                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Atalhos diretos por fabricante */}
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {activeBrands.map((brand) => {
              const meta = BRAND_CATALOG[brand];
              const list = plants.filter((p) => p.brand === brand);
              const offline = list.filter((p) => p.status === 'offline').length;
              const isSelected =
                activeView === 'systems' && selectedBrand === brand;
              return (
                <button
                  key={brand}
                  type="button"
                  onClick={() => openBrandView(brand)}
                  title={`${meta.name} (${meta.portal})`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-white dark:bg-slate-800 border-amber-500 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                      : 'bg-white/70 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <BrandLogo brand={brand} size="xs" />
                  <span>{meta.name}</span>
                  <span className="tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                    {offline > 0 ? (
                      <span className="text-red-600 dark:text-red-400 font-semibold">
                        {offline} off ·{' '}
                      </span>
                    ) : null}
                    {list.length}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Aviso diagnóstico caso a chamada à API do servidor falhe */}
      {syncError && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">
              <strong>Falha na consulta dos portais:</strong> {syncError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('connectors')}
            className="font-semibold text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Verificar APIs dos Portais →
          </button>
        </div>
      )}

      {/* Aviso diagnóstico caso algum portal específico tenha falhado (ex: limite de cota APsystems cód. 2005) */}
      {!syncError && failedConnectors.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              {failedConnectors.map((fc) => (
                <p key={fc.brand} className="leading-snug">
                  <strong>{BRAND_CATALOG[fc.brand]?.name ?? fc.brand}:</strong>{' '}
                  {fc.message}
                </p>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('connectors')}
            className="font-semibold text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver APIs dos Portais →
          </button>
        </div>
      )}

      {/* Área principal da visualização ativa */}
      <div>
        {activeView === 'connectors' ? (
          <ApiConnectorsView
            onRunFullSync={syncAll}
            syncing={syncing}
            plants={plants}
            failedConnectors={failedConnectors}
            onOpenBrandPlants={openBrandView}
          />
        ) : plants.length === 0 && (syncing || !hasSyncedOnce) ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 sm:p-14 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-center">
              <RefreshCw className="w-5 h-5 text-amber-600 dark:text-amber-400 animate-spin" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                Consultando portais dos fabricantes...
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Buscando a geração e o status em tempo real das suas usinas conectadas (Growatt, FoxESS, Deye, APsystems e GoodWe).
              </p>
            </div>
          </div>
        ) : plants.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 sm:p-14 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
              <Plug className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                Nenhuma usina sincronizada no momento
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Verifique se as credenciais dos portais estão ativas em APIs dos Portais ou clique em Consultar Portais para tentar novamente.
              </p>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <button
                type="button"
                onClick={syncAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={() => navigate('connectors')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                Abrir APIs dos Portais
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeView === 'overview' && (
              <OverviewView
                plants={plants}
                liveBrands={liveBrands}
                onSelectBrand={openBrandView}
                onSelectPlant={(plant) => setSelectedPlantId(plant.id)}
                onOpenAlerts={() => navigate('alerts')}
                onOpenClients={() => navigate('clients')}
              />
            )}
            {activeView === 'alerts' && (
              <AlertsView
                plants={plants}
                onSelectPlant={(plant) => setSelectedPlantId(plant.id)}
              />
            )}
            {activeView === 'systems' && (
              <SystemsByBrandView
                plants={plants}
                liveBrands={liveBrands}
                selectedBrand={selectedBrand}
                onSelectBrand={setSelectedBrand}
                onSelectPlant={(plant) => setSelectedPlantId(plant.id)}
              />
            )}
            {activeView === 'clients' && (
              <ClientsDirectoryView
                plants={plants}
                onSelectPlant={(plant) => setSelectedPlantId(plant.id)}
                onExportCsv={handleExportCsv}
              />
            )}
          </>
        )}
      </div>

      {/* Gaveta de inspeção detalhada da usina */}
      <PlantDetailDrawer
        plant={selectedPlant}
        isLiveApi={
          selectedPlant ? liveBrands.includes(selectedPlant.brand) : false
        }
        onClose={() => setSelectedPlantId(null)}
        onHydratePlantMetrics={handleHydratePlantMetrics}
      />
    </div>
  );
};

export default MonitoramentoPage;
