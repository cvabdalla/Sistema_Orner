import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Grid2x2,
  KeyRound,
  LineChart,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  INTEGRATIONS_CATALOG,
  LIVE_CREDENTIAL_GUIDES,
  PortalCatalogEntry,
} from '../data/integrationsCatalog';
import {
  ConnectorStatusItem,
  ConnectorSyncResponse,
  ConnectorTestResponse,
  deletePortalCredentialApi,
  fetchConnectorStatuses,
  savePortalCredentialApi,
  testBrandConnector,
} from '../services/connectorApi';
import { FailedConnectorNotice } from '../services/monitoringCache';
import { SolarBrand, SolarPlant } from '../types/solar';
import { formatShortDateTime } from '../utils/formatters';
import { BrandLogo } from './BrandLogo';

type FilterTab = 'all' | 'active' | 'inactive' | 'idle';
type SortMode = 'popular' | 'alpha';

interface ApiConnectorsViewProps {
  onRunFullSync: () => Promise<ConnectorSyncResponse | null>;
  syncing: boolean;
  plants?: SolarPlant[];
  failedConnectors?: FailedConnectorNotice[];
  onOpenBrandPlants?: (brand: SolarBrand) => void;
}

function getFeatureIcon(
  key: 'sync' | 'realtime' | 'alerts' | 'inverters' | 'reports'
) {
  switch (key) {
    case 'sync':
      return Grid2x2;
    case 'realtime':
      return LineChart;
    case 'alerts':
      return AlertTriangle;
    case 'inverters':
      return Zap;
    case 'reports':
      return BarChart3;
  }
}

export function ApiConnectorsView({
  onRunFullSync,
  syncing,
  plants = [],
  failedConnectors = [],
  onOpenBrandPlants,
}: ApiConnectorsViewProps) {
  const [connectors, setConnectors] = useState<ConnectorStatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [testingBrand, setTestingBrand] = useState<SolarBrand | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<SolarBrand, ConnectorTestResponse>>
  >({});
  const [lastSyncSummary, setLastSyncSummary] =
    useState<ConnectorSyncResponse | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [sortMode, setSortMode] = useState<SortMode>('popular');
  const [selectedPortal, setSelectedPortal] =
    useState<PortalCatalogEntry | null>(null);
  const [showSetupDrawer, setShowSetupDrawer] = useState(false);
  const [selectedMethodTab, setSelectedMethodTab] = useState<
    'direct_login' | 'openapi'
  >('direct_login');
  const [copiedVar, setCopiedVar] = useState<string | null>(null);

  // Real-time per-brand sync progress tracking (eliminates ambiguous "stuck" states)
  type BrandSyncPhase = 'running' | 'done' | 'error';
  interface BrandSyncProgressItem {
    phase: BrandSyncPhase;
    startedAt: number;
    finishedAt?: number;
    plantCount?: number;
    message?: string;
  }
  const [brandSyncProgress, setBrandSyncProgress] = useState<
    Partial<Record<SolarBrand, BrandSyncProgressItem>>
  >({});
  const [progressBannerVisible, setProgressBannerVisible] = useState(false);
  const [globalSyncRunning, setGlobalSyncRunning] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // GDASH-style "Editar / Adicionar credencial" modal state
  const [editingPortal, setEditingPortal] = useState<PortalCatalogEntry | null>(
    null
  );
  const [credUsername, setCredUsername] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [savingCred, setSavingCred] = useState(false);
  const [removingCred, setRemovingCred] = useState(false);
  const [credFeedback, setCredFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const hasAnyBrandRunning = useMemo(
    () =>
      globalSyncRunning ||
      syncing ||
      Object.values(brandSyncProgress).some((item) => item?.phase === 'running'),
    [brandSyncProgress, globalSyncRunning, syncing]
  );

  useEffect(() => {
    if (!hasAnyBrandRunning) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [hasAnyBrandRunning]);

  const formatElapsed = (startedAt: number, finishedAt?: number): string => {
    const end = finishedAt ?? nowTick;
    const secs = Math.max(0, Math.floor((end - startedAt) / 1000));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  };

  const getRunningStageLabel = (startedAt: number): string => {
    const secs = Math.max(0, Math.floor((nowTick - startedAt) / 1000));
    if (secs < 2) return 'Autenticando no portal...';
    if (secs < 7) return 'Importando lista de usinas...';
    if (secs < 18) return 'Consolidando geração...';
    return 'Aguardando resposta do portal...';
  };

  const loadStatuses = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchConnectorStatuses();
      setConnectors(data.connectors);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar o servidor de integrações.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatuses();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingPortal) {
          setEditingPortal(null);
        } else {
          setSelectedPortal(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingPortal]);

  const connectorByBrand = useMemo(() => {
    const map = new Map<SolarBrand, ConnectorStatusItem>();
    for (const c of connectors) {
      map.set(c.brand, c);
    }
    return map;
  }, [connectors]);

  const plantCountByBrand = useMemo(() => {
    const counts: Partial<Record<SolarBrand, number>> = {};
    for (const p of plants) {
      counts[p.brand] = (counts[p.brand] ?? 0) + 1;
    }
    return counts;
  }, [plants]);

  const failedByBrand = useMemo(() => {
    const map = new Map<SolarBrand, string>();
    for (const fc of failedConnectors) {
      map.set(fc.brand, fc.message);
    }
    for (const [brand, res] of Object.entries(testResults)) {
      const b = brand as SolarBrand;
      if (res && res.configured && !res.ok) {
        map.set(b, res.message);
      } else if (res && res.ok) {
        map.delete(b);
      }
    }
    return map;
  }, [failedConnectors, testResults]);

  const runTrackedBrandSync = async (
    brand: SolarBrand
  ): Promise<ConnectorTestResponse> => {
    const startedAt = Date.now();
    setProgressBannerVisible(true);
    setBrandSyncProgress((prev) => ({
      ...prev,
      [brand]: { phase: 'running', startedAt },
    }));

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45_000);

    try {
      const res = await testBrandConnector(brand, controller.signal);
      const finishedAt = Date.now();
      setTestResults((prev) => ({ ...prev, [brand]: res }));
      setBrandSyncProgress((prev) => ({
        ...prev,
        [brand]: {
          phase: res.ok ? 'done' : 'error',
          startedAt,
          finishedAt,
          plantCount: res.plantCount,
          message: res.message,
        },
      }));
      return res;
    } catch (err) {
      const finishedAt = Date.now();
      const isTimeout =
        err instanceof DOMException && err.name === 'AbortError';
      const errMsg = isTimeout
        ? 'Tempo limite de 45s excedido ao consultar o portal. Tente novamente.'
        : err instanceof Error
          ? err.message
          : 'Erro ao sincronizar integração.';
      const fallbackRes: ConnectorTestResponse = {
        ok: false,
        brand,
        configured: true,
        plantCount: 0,
        syncedAt: new Date(finishedAt).toISOString(),
        message: errMsg,
      };
      setTestResults((prev) => ({ ...prev, [brand]: fallbackRes }));
      setBrandSyncProgress((prev) => ({
        ...prev,
        [brand]: {
          phase: 'error',
          startedAt,
          finishedAt,
          plantCount: 0,
          message: errMsg,
        },
      }));
      return fallbackRes;
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const handleTestBrand = async (
    brand: SolarBrand,
    options?: { alsoFullSync?: boolean }
  ) => {
    setTestingBrand(brand);
    try {
      const res = await runTrackedBrandSync(brand);
      if (res.ok && options?.alsoFullSync) {
        const synced = await onRunFullSync();
        if (synced) setLastSyncSummary(synced);
      }
    } finally {
      setTestingBrand(null);
    }
  };

  const handleFullSyncClick = async () => {
    const activeBrands = connectors
      .filter((c) => c.configured)
      .map((c) => c.brand);

    setProgressBannerVisible(true);
    setGlobalSyncRunning(true);

    try {
      if (activeBrands.length > 0) {
        const initial: Partial<Record<SolarBrand, BrandSyncProgressItem>> = {};
        const now = Date.now();
        for (const b of activeBrands) {
          initial[b] = { phase: 'running', startedAt: now };
        }
        setBrandSyncProgress(initial);

        // Run all active portals in parallel while reporting live per-brand progress
        await Promise.all(activeBrands.map((b) => runTrackedBrandSync(b)));
      }

      const result = await onRunFullSync();
      if (result) {
        setLastSyncSummary(result);
      }
      await loadStatuses();
    } finally {
      setGlobalSyncRunning(false);
    }
  };

  const copyEnvName = async (envName: string) => {
    try {
      await navigator.clipboard.writeText(envName);
      setCopiedVar(envName);
      setTimeout(() => setCopiedVar(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const getPortalRuntimeState = (entry: PortalCatalogEntry) => {
    if (!entry.liveBrand) {
      return {
        isLiveSupported: false,
        configured: false,
        hasError: false,
        errorMessage: '',
        plantCount: 0,
        statusGroup: 'inactive' as 'active' | 'inactive' | 'idle',
        connector: undefined as ConnectorStatusItem | undefined,
        testRes: undefined as ConnectorTestResponse | undefined,
      };
    }

    const connector = connectorByBrand.get(entry.liveBrand);
    const configured = Boolean(connector?.configured);
    const testRes = testResults[entry.liveBrand];
    const errorMessage = failedByBrand.get(entry.liveBrand) || '';
    const hasError = configured && Boolean(errorMessage);
    const livePlantCount =
      testRes && testRes.ok
        ? testRes.plantCount
        : plantCountByBrand[entry.liveBrand] ?? 0;

    let statusGroup: 'active' | 'inactive' | 'idle' = 'inactive';
    if (configured) {
      statusGroup = livePlantCount > 0 || !hasError ? 'active' : 'idle';
      if (configured && livePlantCount === 0 && !hasError && plants.length > 0) {
        statusGroup = 'idle';
      }
    }

    return {
      isLiveSupported: true,
      configured,
      hasError,
      errorMessage,
      plantCount: livePlantCount,
      statusGroup,
      connector,
      testRes,
    };
  };

  const credentialAlertEntries = useMemo(() => {
    return INTEGRATIONS_CATALOG.filter((entry) => {
      if (!entry.liveBrand) return false;
      const st = getPortalRuntimeState(entry);
      return st.hasError;
    });
  }, [connectors, failedByBrand, testResults, plants]);

  const filteredPortals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = INTEGRATIONS_CATALOG.filter((entry) => {
      if (q) {
        const hay = `${entry.name} ${entry.wordmark} ${entry.portalUrl} ${entry.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (filterTab === 'all') return true;
      const st = getPortalRuntimeState(entry);
      if (filterTab === 'active') return st.configured;
      if (filterTab === 'inactive') return !st.configured;
      if (filterTab === 'idle') return st.configured && st.plantCount === 0;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'alpha') {
        return a.name.localeCompare(b.name, 'pt-BR');
      }
      const stA = getPortalRuntimeState(a);
      const stB = getPortalRuntimeState(b);
      if (stA.configured !== stB.configured) {
        return stA.configured ? -1 : 1;
      }
      return a.popularityRank - b.popularityRank;
    });
  }, [searchTerm, filterTab, sortMode, connectors, failedByBrand, testResults, plants]);

  const configuredCount = connectors.filter((c) => c.configured).length;
  const activePortalState = selectedPortal
    ? getPortalRuntimeState(selectedPortal)
    : null;
  const activeGuide = selectedPortal?.liveBrand
    ? LIVE_CREDENTIAL_GUIDES[selectedPortal.liveBrand]
    : null;

  const openPortalModal = (entry: PortalCatalogEntry, expandSetup = false) => {
    setSelectedPortal(entry);
    setShowSetupDrawer(expandSetup);
    const conn = entry.liveBrand
      ? connectorByBrand.get(entry.liveBrand)
      : undefined;
    if (conn?.availableAuthModes?.includes('direct_login')) {
      setSelectedMethodTab(
        conn.authMode === 'openapi' && expandSetup ? 'openapi' : 'direct_login'
      );
    } else {
      setSelectedMethodTab('openapi');
    }
  };

  const openCredentialEditor = (entry: PortalCatalogEntry) => {
    const conn = entry.liveBrand
      ? connectorByBrand.get(entry.liveBrand)
      : undefined;
    setCredUsername(conn?.credentialUsername || '');
    setCredPassword('');
    setShowPassword(false);
    setCredFeedback(null);
    setEditingPortal(entry);
  };

  const handleSaveCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPortal?.liveBrand) return;
    const brand = editingPortal.liveBrand;
    const existingConn = connectorByBrand.get(brand);
    const hasSavedVaultPassword = existingConn?.credentialSource === 'vault';

    if (!credUsername.trim()) {
      setCredFeedback({
        ok: false,
        text: 'Informe o nome de usuário ou e-mail do portal.',
      });
      return;
    }
    if (!credPassword && !hasSavedVaultPassword) {
      setCredFeedback({
        ok: false,
        text: 'Informe a senha de acesso do portal.',
      });
      return;
    }

    setSavingCred(true);
    setCredFeedback(null);
    try {
      const res = await savePortalCredentialApi({
        brand,
        username: credUsername.trim(),
        password: credPassword,
      });

      await loadStatuses();

      if (res.ok) {
        const plantCount = res.plantCount ?? 0;
        setTestResults((prev) => ({
          ...prev,
          [brand]: {
            ok: true,
            brand,
            configured: true,
            plantCount,
            syncedAt: res.syncedAt || new Date().toISOString(),
            message:
              res.message ||
              `Credencial validada com sucesso (${plantCount} usina(s)).`,
          },
        }));
        setCredPassword('');
        setEditingPortal(null);
        const synced = await onRunFullSync();
        if (synced) setLastSyncSummary(synced);
      } else {
        const errText =
          res.error ||
          res.message ||
          'Não foi possível autenticar com os dados informados.';
        if (res.saved) {
          setTestResults((prev) => ({
            ...prev,
            [brand]: {
              ok: false,
              brand,
              configured: true,
              plantCount: 0,
              syncedAt: res.syncedAt || new Date().toISOString(),
              message: errText,
            },
          }));
        }
        setCredFeedback({ ok: false, text: errText });
      }
    } catch (err) {
      setCredFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Erro ao salvar credencial no servidor.',
      });
    } finally {
      setSavingCred(false);
    }
  };

  const handleRemoveCredential = async () => {
    if (!editingPortal?.liveBrand) return;
    const brand = editingPortal.liveBrand;
    setRemovingCred(true);
    setCredFeedback(null);
    try {
      const res = await deletePortalCredentialApi(brand);
      if (res.ok) {
        setTestResults((prev) => {
          const next = { ...prev };
          delete next[brand];
          return next;
        });
        await loadStatuses();
        setEditingPortal(null);
      } else {
        setCredFeedback({
          ok: false,
          text: res.error || 'Não foi possível remover a credencial.',
        });
      }
    } finally {
      setRemovingCred(false);
    }
  };

  const editingConnector = editingPortal?.liveBrand
    ? connectorByBrand.get(editingPortal.liveBrand)
    : undefined;

  return (
    <div className="space-y-5">
      {/* GDASH-style Header & Controls Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Monitoramento Solar
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Integre suas usinas e monitore a produção de energia em um único painel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="relative flex-1 sm:flex-none sm:w-56">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar integração..."
                aria-label="Pesquisar integração"
                className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
              />
            </div>

            {/* Segmented Filter Tabs */}
            <div
              role="group"
              aria-label="Filtrar integrações"
              className="inline-flex items-center gap-1"
            >
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'active', label: 'Ativas' },
                  { id: 'inactive', label: 'Inativas' },
                  { id: 'idle', label: 'Ociosas' },
                ] as Array<{ id: FilterTab; label: string }>
              ).map((tab) => {
                const isActive = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Sort Toggle */}
            <button
              type="button"
              onClick={() =>
                setSortMode((prev) => (prev === 'popular' ? 'alpha' : 'popular'))
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>{sortMode === 'popular' ? 'Mais populares' : 'Ordem A–Z'}</span>
            </button>

            {/* Global Sync CTA */}
            <button
              type="button"
              onClick={handleFullSyncClick}
              disabled={syncing || globalSyncRunning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-orange-600 hover:bg-slate-800 dark:hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing || globalSyncRunning ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {syncing || globalSyncRunning
                  ? 'Sincronizando...'
                  : 'Sincronizar todas'}
              </span>
            </button>
          </div>
        </div>

        {/* Quiet Metadata Strip (Zero-Pill Discipline) */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
              <ShieldCheck
                className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {configuredCount}
                </strong>{' '}
                integrações ativas no servidor
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {plants.length}
              </strong>{' '}
              usinas monitoradas
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Credenciais criptografadas e protegidas no servidor
            </span>
          </div>

          <button
            type="button"
            onClick={loadStatuses}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-orange-600 dark:hover:text-orange-400 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Atualizar status</span>
          </button>
        </div>

        {/* Live Sync Progress Bar Panel */}
        {progressBannerVisible &&
          Object.keys(brandSyncProgress).length > 0 &&
          (() => {
            const entries = Object.entries(brandSyncProgress) as Array<
              [SolarBrand, BrandSyncProgressItem]
            >;
            const total = entries.length;
            const completed = entries.filter(
              ([, st]) => st.phase !== 'running'
            ).length;
            const errors = entries.filter(
              ([, st]) => st.phase === 'error'
            ).length;
            const running = total - completed;
            const earliestStart = Math.min(
              ...entries.map(([, st]) => st.startedAt)
            );
            const latestEnd =
              running === 0
                ? Math.max(
                    ...entries.map(([, st]) => st.finishedAt ?? st.startedAt)
                  )
                : undefined;
            // Smooth visual progress: gives immediate movement while running and 100% when finished
            const rawPct =
              total > 0 ? Math.round((completed / total) * 100) : 0;
            const elapsedSec = Math.max(
              0,
              Math.floor(((latestEnd ?? nowTick) - earliestStart) / 1000)
            );
            const displayPct =
              running === 0
                ? 100
                : Math.min(92, Math.max(12, rawPct + Math.min(18, elapsedSec * 3)));

            return (
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                    {running > 0 ? (
                      <Loader2
                        className="w-4 h-4 text-orange-600 animate-spin shrink-0"
                        aria-hidden="true"
                      />
                    ) : errors > 0 ? (
                      <AlertTriangle
                        className="w-4 h-4 text-amber-600 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-600 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {running > 0
                        ? `Sincronizando portais: ${completed} de ${total} concluídos`
                        : errors > 0
                          ? `Atualização finalizada com ${errors} alerta(s) (${completed - errors}/${total} conectados)`
                          : `Atualização concluída (${total} de ${total} portais sincronizados)`}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>{displayPct}%</span>
                    <span>·</span>
                    <span>Tempo: {formatElapsed(earliestStart, latestEnd)}</span>
                    {running === 0 && (
                      <button
                        type="button"
                        onClick={() => setProgressBannerVisible(false)}
                        aria-label="Fechar barra de progresso"
                        className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Bar Track */}
                <div
                  role="progressbar"
                  aria-valuenow={displayPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      running > 0
                        ? 'bg-orange-500'
                        : errors > 0
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${displayPct}%` }}
                  />
                </div>

                {/* Per-Platform Live Step Statuses */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {entries.map(([brand, item]) => (
                    <div
                      key={brand}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 shrink-0">
                        <BrandLogo brand={brand} size="xs" />
                        <span className="capitalize">
                          {brand === 'deye'
                            ? 'Solarman / Deye'
                            : brand === 'apsystems'
                              ? 'APsystems'
                              : brand === 'intelbras'
                                ? 'Intelbras'
                                : brand}
                        </span>
                      </span>
                      <span
                        className={`truncate text-right font-mono tabular-nums text-[11px] ${
                          item.phase === 'running'
                            ? 'text-orange-600 dark:text-orange-400'
                            : item.phase === 'done'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                        title={item.message || ''}
                      >
                        {item.phase === 'running'
                          ? `${getRunningStageLabel(item.startedAt)} ${formatElapsed(item.startedAt)}`
                          : item.phase === 'done'
                            ? `${item.plantCount ?? 0} usinas (${formatElapsed(item.startedAt, item.finishedAt)})`
                            : item.message || 'Falha ao sincronizar'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

        {!progressBannerVisible && lastSyncSummary && (
          <div className="mt-3.5 pt-3.5 border-t border-slate-100 dark:border-slate-800 text-xs">
            <p className="font-medium text-slate-700 dark:text-slate-200 mb-2">
              Última sincronização ({formatShortDateTime(lastSyncSummary.syncedAt)}):
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {lastSyncSummary.results.map((r) => (
                <div
                  key={r.brand}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/50"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <BrandLogo brand={r.brand} size="xs" />
                    <span className="capitalize">{r.brand}</span>
                  </span>
                  <span
                    className={`truncate text-right ${
                      r.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                    title={r.message}
                  >
                    {r.ok ? `${r.plantCount} usinas` : r.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* GDASH-style Credential Error Banner (only when a real error exists) */}
      {credentialAlertEntries.length > 0 && (
        <section
          role="alert"
          className="bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-900/70 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
        >
          <div className="flex items-start gap-3.5">
            <AlertTriangle
              className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
                Atenção: problemas detectados nas credenciais
              </h3>
              <p className="text-xs text-red-700/90 dark:text-red-300/90 leading-relaxed">
                Algumas integrações de Monitoramento Solar apresentaram erro na última consulta.
                Clique no portal abaixo para revisar a credencial:
              </p>
              <div className="pt-1 flex flex-wrap gap-x-4 gap-y-1">
                {credentialAlertEntries.map((entry) => {
                  const st = getPortalRuntimeState(entry);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => openPortalModal(entry, true)}
                      className="text-xs font-semibold text-red-700 dark:text-red-300 underline underline-offset-2 hover:text-red-900 dark:hover:text-red-200 cursor-pointer text-left"
                    >
                      {entry.name}: {st.errorMessage}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {loadError && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-4 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      {/* GDASH-style 6-Column Portal Cards Grid */}
      <section aria-label="Catálogo de integrações de monitoramento solar">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="h-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
              />
            ))}
          </div>
        ) : filteredPortals.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Nenhuma integração encontrada para &ldquo;{searchTerm}&rdquo;
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Limpe a pesquisa ou troque o filtro para visualizar todos os portais.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setFilterTab('all');
              }}
              className="mt-3 px-3.5 py-2 text-xs font-medium text-white bg-orange-600 hover:bg-orange-500 rounded-lg cursor-pointer"
            >
              Mostrar todas as integrações
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
            {filteredPortals.map((entry) => {
              const st = getPortalRuntimeState(entry);
              const progressItem = entry.liveBrand
                ? brandSyncProgress[entry.liveBrand]
                : undefined;
              const isCardSyncing =
                (Boolean(entry.liveBrand) && testingBrand === entry.liveBrand) ||
                progressItem?.phase === 'running';
              const cardElapsedSec = progressItem
                ? Math.max(0, Math.floor((nowTick - progressItem.startedAt) / 1000))
                : 0;
              const cardProgressPct = Math.min(92, 18 + cardElapsedSec * 7);

              return (
                <div
                  key={entry.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openPortalModal(entry, false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openPortalModal(entry, false);
                    }
                  }}
                  className={`group bg-white dark:bg-slate-900 rounded-xl border transition-all duration-150 flex flex-col justify-between overflow-hidden cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                    st.hasError
                      ? 'border-red-400 dark:border-red-700 hover:border-red-500'
                      : st.configured
                        ? 'border-slate-200 dark:border-slate-700 hover:border-orange-400 dark:hover:border-orange-500 shadow-2xs'
                        : 'border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {/* Top Logo Band (matches GDASH top card band) */}
                  <div className="h-14 px-3.5 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {entry.liveBrand ? (
                        <>
                          <BrandLogo brand={entry.liveBrand} size="sm" />
                          <span
                            className="text-xs font-extrabold tracking-tight truncate"
                            style={{ color: entry.brandColor }}
                          >
                            {entry.wordmark}
                          </span>
                        </>
                      ) : (
                        <div className="flex items-baseline gap-1 min-w-0">
                          <span
                            className="text-sm font-extrabold tracking-tight truncate"
                            style={{ color: entry.brandColor }}
                          >
                            {entry.wordmark}
                          </span>
                          {entry.wordmarkAccent && (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                              {entry.wordmarkAccent}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Right status + Eye icon (matches GDASH screenshot #1) */}
                    {st.configured && entry.liveBrand && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isCardSyncing ? (
                          <Loader2
                            className="w-4 h-4 text-orange-500 animate-spin"
                            aria-label="Sincronizando agora"
                          />
                        ) : st.hasError ? (
                          <AlertTriangle
                            className="w-4 h-4 text-red-500"
                            aria-label="Erro nas credenciais"
                          />
                        ) : (
                          <CheckCircle2
                            className="w-4 h-4 text-emerald-500"
                            aria-label="Credencial ativa"
                          />
                        )}
                        {onOpenBrandPlants && (
                          <button
                            type="button"
                            title={`Ver usinas ${entry.name}`}
                            aria-label={`Ver usinas ${entry.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenBrandPlants(entry.liveBrand!);
                            }}
                            className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Body */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors">
                      {entry.name}
                    </h3>

                    {st.configured && entry.liveBrand ? (
                      <div className="space-y-2 pt-1">
                        {isCardSyncing && progressItem && (
                          <div className="space-y-1">
                            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-orange-500 transition-all duration-500"
                                style={{ width: `${cardProgressPct}%` }}
                              />
                            </div>
                            <p className="text-[10px] font-mono tabular-nums text-orange-600 dark:text-orange-400 truncate">
                              Atualizando... {formatElapsed(progressItem.startedAt)}
                            </p>
                          </div>
                        )}

                        <div className="flex items-end justify-between gap-2">
                          <div className="min-w-0">
                            <p className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 dark:text-orange-400">
                              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Integrado</span>
                            </p>
                            <p
                              className={`text-[11px] truncate mt-0.5 font-mono tabular-nums ${
                                st.hasError
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {isCardSyncing
                                ? 'Consultando portal...'
                                : st.hasError
                                  ? 'Falha na conexão'
                                  : st.plantCount > 0
                                    ? `${st.plantCount} usina${st.plantCount === 1 ? '' : 's'}`
                                    : st.testRes?.ok || progressItem?.phase === 'done'
                                      ? '0 usinas na conta'
                                      : 'Pronto p/ sincronizar'}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={isCardSyncing}
                            title={`Sincronizar ${entry.name} agora`}
                            aria-label={`Sincronizar ${entry.name} agora`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleTestBrand(entry.liveBrand!, {
                                alsoFullSync: true,
                              });
                            }}
                            className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-orange-50 dark:hover:bg-orange-950/50 hover:border-orange-300 dark:hover:border-orange-700 hover:text-orange-600 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isCardSyncing ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {entry.description}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* GDASH-style Integration Detail Modal */}
      {selectedPortal && activePortalState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="integration-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          onClick={() => setSelectedPortal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header (matches screenshot #7) */}
            <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                  {selectedPortal.liveBrand ? (
                    <BrandLogo brand={selectedPortal.liveBrand} size="lg" />
                  ) : (
                    <span
                      className="text-xs font-extrabold tracking-tight text-center px-1.5"
                      style={{ color: selectedPortal.brandColor }}
                    >
                      {selectedPortal.wordmark}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <h3
                    id="integration-modal-title"
                    className="text-lg font-bold text-slate-900 dark:text-slate-100"
                  >
                    {selectedPortal.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1">
                    <span>Traga suas usinas da</span>
                    <a
                      href={selectedPortal.portalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-orange-600 dark:text-orange-400 hover:underline"
                    >
                      <span>{selectedPortal.name}</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                    <span>para o sistema!</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedPortal(null)}
                aria-label="Fechar detalhes da integração"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Gerenciar credenciais (matches screenshot #7) */}
              <div className="space-y-4">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Gerenciar credenciais
                </h4>

                {selectedPortal.liveBrand && activePortalState.connector ? (
                  <>
                    {/* Method Chooser when portal supports BOTH direct login and server API */}
                    {(activePortalState.connector.availableAuthModes?.length ?? 0) >
                      1 && (
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Escolha como deseja conectar:
                        </p>
                        <div
                          role="tablist"
                          aria-label="Método de conexão"
                          className="inline-flex flex-wrap items-center gap-2"
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={selectedMethodTab === 'direct_login'}
                            onClick={() => {
                              setSelectedMethodTab('direct_login');
                              setShowSetupDrawer(false);
                            }}
                            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              selectedMethodTab === 'direct_login'
                                ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                            }`}
                          >
                            Usuário e Senha do portal
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={selectedMethodTab === 'openapi'}
                            onClick={() => {
                              setSelectedMethodTab('openapi');
                              setShowSetupDrawer(true);
                            }}
                            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              selectedMethodTab === 'openapi'
                                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 shadow-2xs'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                            }`}
                          >
                            Chave / Token de API no servidor
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Active / Pending Credential Card (matches GDASH screenshot #7) */}
                    <div
                      className={`rounded-xl border p-4 max-w-md ${
                        activePortalState.hasError
                          ? 'border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/20'
                          : activePortalState.configured
                            ? 'border-emerald-400/90 dark:border-emerald-700 bg-emerald-50/30 dark:bg-emerald-950/20'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {activePortalState.hasError ? (
                            <AlertTriangle
                              className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0"
                              aria-hidden="true"
                            />
                          ) : activePortalState.configured ? (
                            <CheckCircle2
                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <KeyRound
                              className="w-4 h-4 text-slate-400 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {activePortalState.connector.accountLabel ||
                              (activePortalState.configured
                                ? 'Credencial ativa no servidor'
                                : 'Nenhuma credencial cadastrada')}
                          </span>
                          {activePortalState.connector.credentialUsername && (
                            <button
                              type="button"
                              title="Copiar nome de usuário"
                              aria-label="Copiar nome de usuário"
                              onClick={() =>
                                copyEnvName(
                                  activePortalState.connector!
                                    .credentialUsername!
                                )
                              }
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
                            >
                              {copiedVar ===
                              activePortalState.connector.credentialUsername ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {activePortalState.connector.supportsCredentialForm &&
                          selectedMethodTab === 'direct_login' ? (
                            <button
                              type="button"
                              title="Editar credencial"
                              aria-label="Editar credencial"
                              onClick={() =>
                                openCredentialEditor(selectedPortal)
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-orange-600 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {activePortalState.connector.authMode ===
                              'direct_login'
                                ? 'Login direto'
                                : 'API servidor'}
                            </span>
                          )}
                        </div>
                      </div>

                      <p
                        className={`text-xs mt-1.5 ${
                          activePortalState.hasError
                            ? 'text-red-700 dark:text-red-300'
                            : activePortalState.configured
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {activePortalState.hasError
                          ? activePortalState.errorMessage
                          : activePortalState.configured
                            ? activePortalState.connector.authMode === 'openapi' &&
                              selectedPortal.liveBrand === 'apsystems'
                              ? 'Conectado via API no servidor · use Usuário e Senha para remover o limite mensal'
                              : 'Credencial funcionando normalmente'
                            : activePortalState.connector.supportsCredentialForm
                              ? 'Clique em Adicionar credencial e informe seu usuário e senha do portal'
                              : 'Configure a chave de servidor para ativar esta integração'}
                      </p>

                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        Usinas vinculadas:{' '}
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {activePortalState.plantCount}
                        </strong>
                      </p>

                      {activePortalState.testRes && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                          Última verificação: {activePortalState.testRes.message}
                        </p>
                      )}
                    </div>

                    {/* Inline Modal Sync Progress Bar when testing this brand */}
                    {brandSyncProgress[selectedPortal.liveBrand]?.phase ===
                      'running' && (
                      <div className="rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/60 dark:bg-orange-950/25 p-3.5 space-y-2 max-w-md">
                        <div className="flex items-center justify-between text-xs font-medium text-orange-800 dark:text-orange-200">
                          <span className="inline-flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>
                              {getRunningStageLabel(
                                brandSyncProgress[selectedPortal.liveBrand]!
                                  .startedAt
                              )}
                            </span>
                          </span>
                          <span className="font-mono tabular-nums">
                            {formatElapsed(
                              brandSyncProgress[selectedPortal.liveBrand]!
                                .startedAt
                            )}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-orange-200/70 dark:bg-orange-900/50 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-orange-600 transition-all duration-500"
                            style={{
                              width: `${Math.min(
                                92,
                                20 +
                                  Math.max(
                                    0,
                                    Math.floor(
                                      (nowTick -
                                        brandSyncProgress[
                                          selectedPortal.liveBrand
                                        ]!.startedAt) /
                                        1000
                                    )
                                  ) *
                                    6
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Action Buttons Row (matches GDASH screenshot #7) */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            testingBrand === selectedPortal.liveBrand ||
                            brandSyncProgress[selectedPortal.liveBrand]
                              ?.phase === 'running'
                          }
                          onClick={() =>
                            void handleTestBrand(selectedPortal.liveBrand!, {
                              alsoFullSync: true,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${
                              testingBrand === selectedPortal.liveBrand ||
                              brandSyncProgress[selectedPortal.liveBrand]
                                ?.phase === 'running'
                                ? 'animate-spin'
                                : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {testingBrand === selectedPortal.liveBrand ||
                            brandSyncProgress[selectedPortal.liveBrand]
                              ?.phase === 'running'
                              ? 'Sincronizando...'
                              : 'Sincronizar usinas'}
                          </span>
                        </button>

                        {onOpenBrandPlants && activePortalState.plantCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const b = selectedPortal.liveBrand!;
                              setSelectedPortal(null);
                              onOpenBrandPlants(b);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ver usinas ({activePortalState.plantCount})</span>
                          </button>
                        )}
                      </div>

                      {activePortalState.connector.supportsCredentialForm &&
                      selectedMethodTab === 'direct_login' ? (
                        <button
                          type="button"
                          onClick={() => openCredentialEditor(selectedPortal)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {activePortalState.connector.credentialUsername ? (
                            <>
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Editar credencial</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Adicionar credencial</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowSetupDrawer((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {showSetupDrawer
                              ? 'Ocultar configuração de API'
                              : 'Ver variáveis de API no servidor'}
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Server Secrets Reference Drawer (shown when user picks OpenAPI tab or for API-only portals like FoxESS) */}
                    {(selectedMethodTab === 'openapi' ||
                      !activePortalState.connector.supportsCredentialForm) &&
                      showSetupDrawer &&
                      activeGuide && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              Credenciais seguras no servidor (Settings → Secrets)
                            </h5>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {activeGuide.authSummary}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={loadStatuses}
                            className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                            <span>Reverificar Secrets</span>
                          </button>
                        </div>

                        {/* Copyable Env Variable List */}
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Variáveis principais (clique para copiar o nome exato):
                          </p>
                          {(activePortalState.connector.requiredEnvVars ?? []).map(
                            (envVar) => {
                              const isMissing =
                                activePortalState.connector?.missingEnvVars.includes(
                                  envVar
                                );
                              return (
                                <div
                                  key={envVar}
                                  className="flex items-center justify-between gap-2 text-xs font-mono"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-slate-900 dark:text-slate-100 font-semibold">
                                      {envVar}
                                    </span>
                                    <span
                                      className={`text-[11px] font-sans ${
                                        isMissing
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-emerald-600 dark:text-emerald-400'
                                      }`}
                                    >
                                      ({isMissing ? 'pendente' : 'ativo'})
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => copyEnvName(envVar)}
                                    className="inline-flex items-center gap-1 text-[11px] font-sans font-medium text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                                  >
                                    {copiedVar === envVar ? (
                                      <>
                                        <Check className="w-3 h-3" />
                                        <span>Copiado</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copiar</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              );
                            }
                          )}

                          {(activePortalState.connector.optionalEnvVars ?? [])
                            .length > 0 && (
                            <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                              <p className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                                Alternativas / opcionais:
                              </p>
                              <div className="flex flex-wrap gap-x-4 gap-y-1">
                                {(
                                  activePortalState.connector.optionalEnvVars ??
                                  []
                                ).map((v) => (
                                  <button
                                    key={v}
                                    type="button"
                                    onClick={() => copyEnvName(v)}
                                    className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-600 dark:text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer"
                                  >
                                    <span>{v}</span>
                                    {copiedVar === v ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                          {activeGuide.steps.map((step, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0 w-5">
                                0{idx + 1}.
                              </span>
                              <span className="leading-relaxed">{step}</span>
                            </li>
                          ))}
                        </ol>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                          {activeGuide.tip}
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Portal mapeado no catálogo ({selectedPortal.credentialType})
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Conector pronto para ativação sob demanda no backend quando você possuir usinas {selectedPortal.name}.
                        </p>
                      </div>
                      <a
                        href={selectedPortal.portalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                      >
                        <span>Abrir {selectedPortal.portalUrl}</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Recursos (matches screenshot #7) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Recursos
                  </h4>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedPortal.features.map((feat) => {
                    const Icon = getFeatureIcon(feat.key);
                    return (
                      <div
                        key={feat.key}
                        className="px-4 py-3 flex items-center gap-3.5 bg-white dark:bg-slate-900"
                      >
                        <div className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {feat.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {feat.subtitle}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GDASH-style "Editar / Adicionar credencial" Sub-Modal */}
      {editingPortal && editingPortal.liveBrand && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-credential-modal-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
          onClick={() => {
            if (!savingCred && !removingCred) setEditingPortal(null);
          }}
        >
          <div
            className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-xl p-6 sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top-right Close Button (exact GDASH layout) */}
            <button
              type="button"
              disabled={savingCred || removingCred}
              onClick={() => setEditingPortal(null)}
              aria-label="Fechar modal de credencial"
              className="absolute top-4 right-4 w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            {/* Centered Title & Portal Link */}
            <div className="text-center mb-6">
              <h3
                id="edit-credential-modal-title"
                className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                {editingConnector?.credentialUsername
                  ? 'Editar credencial'
                  : 'Adicionar credencial'}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 flex items-center justify-center flex-wrap gap-1">
                <span>
                  {editingConnector?.credentialUsername
                    ? 'Atualize os dados de autenticação do portal'
                    : 'Informe os dados de acesso do portal'}
                </span>
                <a
                  href={editingPortal.portalHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-orange-600 dark:text-orange-400 underline underline-offset-4 hover:text-orange-500"
                >
                  <span>{editingPortal.name}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
                <span>.</span>
              </p>
            </div>

            {/* Inner Form Card (matches GDASH screenshot #8) */}
            <form
              onSubmit={handleSaveCredential}
              className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/60 p-5 sm:p-6 space-y-5"
            >
              <div>
                <label
                  htmlFor="portal-cred-username"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-2"
                >
                  {editingPortal.liveBrand === 'goodwe'
                    ? 'E-mail / Conta'
                    : editingPortal.liveBrand === 'deye' ||
                        editingPortal.liveBrand === 'intelbras' ||
                        editingPortal.liveBrand === 'growatt'
                      ? 'Nome de Usuário ou E-mail'
                      : 'Nome de Usuário'}
                </label>
                <div className="relative">
                  <input
                    id="portal-cred-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    placeholder={
                      editingPortal.liveBrand === 'goodwe'
                        ? 'conta@empresa.com.br'
                        : 'Digite seu usuário do portal'
                    }
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                  />
                  {credUsername && (
                    <button
                      type="button"
                      onClick={() => copyEnvName(credUsername)}
                      title="Copiar usuário"
                      aria-label="Copiar usuário"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {copiedVar === credUsername ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="portal-cred-password"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-2"
                >
                  Senha
                </label>
                <div className="relative">
                  <input
                    id="portal-cred-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required={editingConnector?.credentialSource !== 'vault'}
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {editingConnector?.credentialSource === 'vault' && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    Senha criptografada no servidor. Deixe em branco para manter a senha atual ou digite uma nova.
                  </p>
                )}
              </div>

              {credFeedback && (
                <div
                  role="alert"
                  className={`rounded-lg px-3.5 py-2.5 text-xs leading-relaxed border ${
                    credFeedback.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                  }`}
                >
                  {credFeedback.text}
                </div>
              )}

              {/* Footer Buttons (exact GDASH right-aligned Cancelar + orange Salvar alterações) */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <div>
                  {editingConnector?.credentialSource === 'vault' && (
                    <button
                      type="button"
                      disabled={savingCred || removingCred}
                      onClick={handleRemoveCredential}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {removingCred ? 'Removendo...' : 'Remover credencial'}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    disabled={savingCred || removingCred}
                    onClick={() => setEditingPortal(null)}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingCred || removingCred}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-500 rounded-lg shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {savingCred && (
                      <Loader2
                        className="w-4 h-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {savingCred
                        ? 'Validando no portal...'
                        : 'Salvar alterações'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
