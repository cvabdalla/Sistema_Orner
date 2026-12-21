import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderOpen,
  Info,
  Link2,
  Loader2,
  Pencil,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { dataService } from '../services/dataService';
import { BrandLogo } from '../src/modules/monitoramento/components/BrandLogo';
import { EconomyPlantInfoPanel } from '../src/modules/monitoramento/components/EconomyPlantInfoPanel';
import { EconomyPlantOverviewPanel } from '../src/modules/monitoramento/components/EconomyPlantOverviewPanel';
import { EconomyPlantsListView } from '../src/modules/monitoramento/components/EconomyPlantsListView';
import { EconomyReportModernSheet } from '../src/modules/monitoramento/components/EconomyReportModernSheet';
import { EconomyReportSheet } from '../src/modules/monitoramento/components/EconomyReportSheet';
import {
  PlantLiveMetrics,
  fetchPlantHistoryApi,
} from '../src/modules/monitoramento/services/connectorApi';
import { getRegionalDefaultTariff } from '../src/modules/monitoramento/utils/plantEconomyMetrics';
import {
  AccountRole,
  ClientUtilityAccount,
  EconomyMonthEntry,
  EconomyReportProfile,
  ExtractedEconomyBill,
  MONTH_NAMES_SHORT,
  ReportVisualStyle,
  advanceProfileToNextMonth,
  applyExtractedBillToProfile,
  buildRolling12Months,
  computeReportMetrics,
  createNewProfile,
  distributeCreditsBySharePct,
  estimateMonthlyKwhForKwp,
  extractEconomyBillFromPdf,
  formatMonthKeyNumeric,
  getAccountsForMonth,
  getCurrentMonthKey,
  isMonthIncluded,
  loadEconomyProfiles,
  loadEconomyProfilesFromCloud,
  saveEconomyProfiles,
  saveEconomyProfilesToCloud,
  setAccountsForMonth,
  shiftMonthKey,
} from '../src/modules/monitoramento/services/economyReportService';
import {
  AneelTariffSnapshot,
  dismissAlert2027,
  findDistributorTariff,
  getRegulatory2027AlertStatus,
  isAlert2027Dismissed,
  isAneelSnapshotStale,
  loadAneelSnapshotFromCloud,
  loadCachedAneelSnapshot,
  resolveDistributorForLocation,
  syncAneelTariffsFromServer,
} from '../src/modules/monitoramento/services/aneelTariffService';
import {
  MONITORING_CACHE_UPDATED_EVENT,
  hydrateApSystemsIntoLocalCache,
  readCachedRealPortfolio,
  syncPortfolioSmart,
} from '../src/modules/monitoramento/services/monitoringCache';
import { BRAND_CATALOG, SolarPlant } from '../src/modules/monitoramento/types/solar';
import type { LavagemClient, SavedOrcamento } from '../types';

interface RelatorioEconomiaPageProps {
  companyLogo?: string | null;
  isAdmin?: boolean;
}

interface DirectoryClientOption {
  id: string;
  name: string;
  subtitle?: string;
}

interface ImportedBillLogItem {
  id: string;
  fileName: string;
  ok: boolean;
  monthKey?: string;
  bill?: ExtractedEconomyBill;
  error?: string;
}

type ScreenMode = 'list' | 'plant' | 'standalone';
type PlantSidebarTab = 'overview' | 'reports' | 'bills' | 'info';
type ReportPeriodPreset = 'monthly' | 'annual' | 'custom';

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);

const fmtNum = (val: number, decimals = 1) =>
  (val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

function mapHistoryLabelToMonthNumber(label: string): number | null {
  const clean = label.trim().toLowerCase().replace('.', '');
  const isoMatch = clean.match(/^\d{4}-(\d{1,2})$/);
  if (isoMatch) {
    const m = parseInt(isoMatch[1], 10);
    return m >= 1 && m <= 12 ? m : null;
  }
  const brMatch = clean.match(/^(\d{1,2})\/\d{2,4}$/);
  if (brMatch) {
    const m = parseInt(brMatch[1], 10);
    return m >= 1 && m <= 12 ? m : null;
  }
  const pureNum = parseInt(clean, 10);
  if (
    !Number.isNaN(pureNum) &&
    String(pureNum) === clean &&
    pureNum >= 1 &&
    pureNum <= 12
  ) {
    return pureNum;
  }
  const ptIdx = MONTH_NAMES_SHORT.findIndex((m) => clean.startsWith(m));
  if (ptIdx >= 0) return ptIdx + 1;
  const enMonths = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec',
  ];
  const enIdx = enMonths.findIndex((m) => clean.startsWith(m));
  if (enIdx >= 0) return enIdx + 1;
  return null;
}

function hasMeaningfulProfileData(p: EconomyReportProfile): boolean {
  if (p.clientName.trim().length > 0) return true;
  if (p.linkedClientId || p.linkedPlantId) return true;
  if (p.notes && p.notes.trim().length > 0) return true;
  if (
    p.months.some(
      (m) => (Number(m.generationKwh) || 0) > 0 || Boolean(m.sourceFileName),
    )
  ) {
    return true;
  }
  if (Array.isArray(p.accounts) && p.accounts.length > 0) return true;
  if (
    p.accountsByMonth &&
    Object.values(p.accountsByMonth).some(
      (list) => Array.isArray(list) && list.length > 0,
    )
  ) {
    return true;
  }
  return false;
}

function buildProfileForPlant(plant: SolarPlant): EconomyReportProfile {
  const refMonth = getCurrentMonthKey();
  const kwp = plant.installedKwp > 0 ? plant.installedKwp : 10;
  const base = createNewProfile({
    clientName: plant.plantName || plant.clientName || '',
    linkedPlantId: plant.id,
    linkedBrand: plant.brand,
    installedKwp: kwp,
    referenceMonth: refMonth,
    defaultTariff: getRegionalDefaultTariff(plant.city, plant.state),
  });

  if (plant.monthEnergyKwh > 0) {
    base.months = base.months.map((m) =>
      m.monthKey === refMonth
        ? {
            ...m,
            generationKwh: Number(plant.monthEnergyKwh.toFixed(2)),
            included: true,
          }
        : m,
    );
  }
  return base;
}

const RelatorioEconomiaPage: React.FC<RelatorioEconomiaPageProps> = ({
  companyLogo,
  isAdmin = false,
}) => {
  // Top-level navigation: GDASH-style plant list -> plant workspace OR standalone report
  const [screenMode, setScreenMode] = useState<ScreenMode>('list');
  const [selectedPlantId, setSelectedPlantId] = useState<string | null>(null);
  const [plantSidebarTab, setPlantSidebarTab] = useState<PlantSidebarTab>('overview');

  // Report generation options (period presets & content focus)
  const [reportPreset, setReportPreset] = useState<ReportPeriodPreset>('monthly');
  const [customRangeStart, setCustomRangeStart] = useState<string>(() =>
    shiftMonthKey(getCurrentMonthKey(), -5),
  );
  const [customRangeEnd, setCustomRangeEnd] = useState<string>(() => getCurrentMonthKey());

  // Live / cached monitored plants state
  const [monitoredPlants, setMonitoredPlants] = useState<SolarPlant[]>(() => {
    const cached = readCachedRealPortfolio();
    return cached?.plants ?? [];
  });
  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(() => {
    const cached = readCachedRealPortfolio();
    return cached?.syncedAt || undefined;
  });
  const [syncingPlants, setSyncingPlants] = useState(false);

  // Saved reports portfolio (stored in localStorage + Supabase cloud)
  const [savedProfiles, setSavedProfiles] = useState<EconomyReportProfile[]>(() =>
    loadEconomyProfiles().filter(hasMeaningfulProfileData),
  );

  const [activeProfile, setActiveProfile] = useState<EconomyReportProfile>(() =>
    createNewProfile({ clientName: '' }),
  );
  const activeProfileRef = useRef<EconomyReportProfile>(activeProfile);
  activeProfileRef.current = activeProfile;

  // Search & picker state for opening previously saved reports (standalone view)
  const [searchSavedQuery, setSearchSavedQuery] = useState('');
  const [showSavedPicker, setShowSavedPicker] = useState(false);

  const [directoryClients, setDirectoryClients] = useState<
    DirectoryClientOption[]
  >([]);
  const [cloudStatus, setCloudStatus] = useState<
    'idle' | 'loading' | 'saving' | 'saved' | 'local'
  >('loading');
  const hasLoadedCloudRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // PDF upload state
  const bulkPdfInputRef = useRef<HTMLInputElement | null>(null);
  const rowPdfInputRef = useRef<HTMLInputElement | null>(null);
  const rowPdfTargetMonthRef = useRef<string | undefined>(undefined);
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [uploadingBills, setUploadingBills] = useState<{
    active: boolean;
    current: number;
    total: number;
    currentFileName: string;
  }>({ active: false, current: 0, total: 0, currentFileName: '' });
  const [importLogs, setImportLogs] = useState<ImportedBillLogItem[]>([]);

  const [viewMode, setViewMode] = useState<'editor' | 'preview'>('editor');
  const [pullingApi, setPullingApi] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }, []);

  const [aneelSnapshot, setAneelSnapshot] = useState<AneelTariffSnapshot | null>(
    () => loadCachedAneelSnapshot(),
  );
  const [syncingAneel, setSyncingAneel] = useState(false);
  const alert2027 = useMemo(() => getRegulatory2027AlertStatus(), []);
  const [alert2027Dismissed, setAlert2027Dismissed] = useState<boolean>(() =>
    isAlert2027Dismissed(getRegulatory2027AlertStatus().milestoneKey),
  );
  const [alert2027Expanded, setAlert2027Expanded] = useState(false);

  const handleSyncAneelTariffs = useCallback(
    async (silent = false) => {
      setSyncingAneel(true);
      try {
        const snapshot = await syncAneelTariffsFromServer({ force: !silent });
        setAneelSnapshot(snapshot);
        if (!silent) {
          showToast(
            'success',
            snapshot.source === 'aneel_live'
              ? `Tarifas ANEEL atualizadas (${snapshot.distributors.length} distribuidoras · base ${snapshot.datasetUpdatedAt.split('-').reverse().join('/')}).`
              : snapshot.warning || 'Tarifas carregadas da base homologada em cache.',
          );
        }
      } catch (err) {
        if (!silent) {
          showToast(
            'error',
            err instanceof Error
              ? err.message
              : 'Não foi possível sincronizar as tarifas da ANEEL agora.',
          );
        }
      } finally {
        setSyncingAneel(false);
      }
    },
    [showToast],
  );

  // Automatic background ANEEL tariff synchronization (cloud cache -> live API if stale or year changed)
  useEffect(() => {
    let active = true;
    const hydrateAneel = async () => {
      const cloud = await loadAneelSnapshotFromCloud();
      if (!active) return;
      if (cloud) {
        setAneelSnapshot(cloud);
      }
      if (isAneelSnapshotStale(cloud)) {
        try {
          setSyncingAneel(true);
          const fresh = await syncAneelTariffsFromServer({ force: false });
          if (active) setAneelSnapshot(fresh);
        } catch {
          // non-blocking fallback to cached/regional tariffs
        } finally {
          if (active) setSyncingAneel(false);
        }
      }
    };
    void hydrateAneel();
    return () => {
      active = false;
    };
  }, []);

  const refreshCacheState = useCallback(() => {
    const cached = readCachedRealPortfolio();
    if (cached) {
      setMonitoredPlants(cached.plants);
      setLastSyncedAt(cached.syncedAt || undefined);
    }
  }, []);

  const handleRefreshPlants = useCallback(async () => {
    setSyncingPlants(true);
    try {
      await hydrateApSystemsIntoLocalCache();
      const { portfolio } = await syncPortfolioSmart({ isAdmin });
      if (portfolio.plants.length > 0) {
        setMonitoredPlants(portfolio.plants);
        setLastSyncedAt(portfolio.syncedAt || undefined);
        showToast(
          'success',
          `${portfolio.plants.length} usina(s) sincronizada(s) com os portais.`,
        );
      } else {
        refreshCacheState();
        showToast(
          'error',
          'Nenhuma usina retornada pelos portais configurados no momento.',
        );
      }
    } catch (err) {
      refreshCacheState();
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar as usinas agora.',
      );
    } finally {
      setSyncingPlants(false);
    }
  }, [isAdmin, refreshCacheState, showToast]);

  // Listen to global cache updates + hydrate APsystems snapshot & auto-sync if empty
  useEffect(() => {
    let active = true;
    const onCacheUpdated = () => {
      if (active) refreshCacheState();
    };
    window.addEventListener(MONITORING_CACHE_UPDATED_EVENT, onCacheUpdated);

    const hydratePlants = async () => {
      await hydrateApSystemsIntoLocalCache();
      if (!active) return;
      const cached = readCachedRealPortfolio();
      if (cached && cached.plants.length > 0) {
        setMonitoredPlants(cached.plants);
        setLastSyncedAt(cached.syncedAt || undefined);
        return;
      }
      // If cache is empty, run smart sync automatically so the GDASH table populates immediately
      setSyncingPlants(true);
      try {
        const { portfolio } = await syncPortfolioSmart({ isAdmin });
        if (active && portfolio.plants.length > 0) {
          setMonitoredPlants(portfolio.plants);
          setLastSyncedAt(portfolio.syncedAt || undefined);
        }
      } catch {
        // leave empty state with retry button
      } finally {
        if (active) setSyncingPlants(false);
      }
    };

    void hydratePlants();
    return () => {
      active = false;
      window.removeEventListener(MONITORING_CACHE_UPDATED_EVENT, onCacheUpdated);
    };
  }, [isAdmin, refreshCacheState]);

  // Load saved profiles from Supabase cloud + registered system clients
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      setCloudStatus('loading');
      try {
        const [cloudProfiles, washClients, orcamentos] = await Promise.all([
          loadEconomyProfilesFromCloud(),
          dataService
            .getAll<LavagemClient>('lavagem_clients', undefined, true)
            .catch(() => [] as LavagemClient[]),
          dataService
            .getAll<SavedOrcamento>('orcamentos', undefined, true)
            .catch(() => [] as SavedOrcamento[]),
        ]);

        if (!active) return;

        const cleanCloudProfiles = cloudProfiles.filter(
          hasMeaningfulProfileData,
        );
        if (cleanCloudProfiles.length > 0) {
          setSavedProfiles(cleanCloudProfiles);
        }

        const clientMap = new Map<string, DirectoryClientOption>();
        for (const c of washClients || []) {
          const name = (c.name || '').trim();
          if (!name) continue;
          const key = name.toLowerCase();
          clientMap.set(key, {
            id: `client-${c.id}`,
            name,
            subtitle: [c.city, c.phone].filter(Boolean).join(' · '),
          });
        }
        for (const orc of orcamentos || []) {
          const principal =
            orc.variants?.find((v) => v.isPrincipal) || orc.variants?.[0];
          const rawName = (
            principal?.formState?.nomeCliente ||
            orc.formState?.nomeCliente ||
            ''
          ).trim();
          if (!rawName) continue;
          const key = rawName.toLowerCase();
          if (!clientMap.has(key)) {
            clientMap.set(key, {
              id: `orc-${orc.id}`,
              name: rawName,
              subtitle:
                principal?.formState?.cidade ||
                orc.formState?.cidade ||
                'Orçamento',
            });
          }
        }
        const sortedClients = Array.from(clientMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name, 'pt-BR'),
        );
        setDirectoryClients(sortedClients);
        setCloudStatus('saved');
      } catch {
        if (active) setCloudStatus('local');
      } finally {
        hasLoadedCloudRef.current = true;
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const isEditingSaved = useMemo(
    () => savedProfiles.some((p) => p.id === activeProfile.id),
    [savedProfiles, activeProfile.id],
  );

  // Instant local save + debounced Supabase cloud sync (only real saved profiles)
  useEffect(() => {
    saveEconomyProfiles(savedProfiles);
    if (!hasLoadedCloudRef.current) return;

    setCloudStatus('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void saveEconomyProfilesToCloud(savedProfiles).then((ok) => {
        setCloudStatus(ok ? 'saved' : 'local');
      });
    }, 900);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [savedProfiles]);

  const selectedPlant = useMemo(
    () =>
      selectedPlantId
        ? monitoredPlants.find((p) => p.id === selectedPlantId) ?? null
        : null,
    [monitoredPlants, selectedPlantId],
  );

  const metrics = useMemo(
    () => computeReportMetrics(activeProfile),
    [activeProfile],
  );

  const activeAccounts = useMemo(
    () => getAccountsForMonth(activeProfile),
    [activeProfile],
  );

  const includedCount = useMemo(
    () => activeProfile.months.filter(isMonthIncluded).length,
    [activeProfile.months],
  );
  const allMonthsSelected =
    activeProfile.months.length > 0 &&
    includedCount === activeProfile.months.length;

  const filteredSavedProfiles = useMemo(() => {
    const q = searchSavedQuery.trim().toLowerCase();
    if (!q) return savedProfiles;
    return savedProfiles.filter((prof) => {
      const nameMatch = prof.clientName.toLowerCase().includes(q);
      const refMatch = formatMonthKeyNumeric(prof.referenceMonth).includes(q);
      const brandMatch = (prof.linkedBrand || '').toLowerCase().includes(q);
      const ucMatch = getAccountsForMonth(prof).some(
        (uc) =>
          uc.ucNumber.toLowerCase().includes(q) ||
          uc.name.toLowerCase().includes(q),
      );
      return nameMatch || refMatch || brandMatch || ucMatch;
    });
  }, [savedProfiles, searchSavedQuery]);

  const updateActiveProfile = useCallback(
    (updater: (prev: EconomyReportProfile) => EconomyReportProfile) => {
      const next: EconomyReportProfile = {
        ...updater(activeProfileRef.current),
        updatedAt: new Date().toISOString(),
      };
      activeProfileRef.current = next;
      setActiveProfile(next);

      if (hasMeaningfulProfileData(next)) {
        setSavedProfiles((prevList) => {
          const exists = prevList.some((p) => p.id === next.id);
          if (exists) {
            return prevList.map((p) => (p.id === next.id ? next : p));
          }
          return [next, ...prevList];
        });
      }
    },
    [],
  );

  // When ANEEL tariffs finish loading or refresh, update currently open plant if in automatic mode
  useEffect(() => {
    if (!selectedPlant || !aneelSnapshot) return;
    const cur = activeProfileRef.current;
    if (cur.tariffSource === 'manual' || cur.tariffSource === 'bill') return;

    const regionalFallback = getRegionalDefaultTariff(
      selectedPlant.city,
      selectedPlant.state,
    );
    const isAutoEligible =
      cur.tariffSource === 'aneel' ||
      (!cur.tariffSource &&
        Math.abs((cur.defaultTariff || 0) - regionalFallback) < 0.005);
    if (!isAutoEligible) return;

    const distCode =
      cur.distributorCode ||
      resolveDistributorForLocation(selectedPlant.city, selectedPlant.state);
    const matched = findDistributorTariff(
      aneelSnapshot,
      distCode,
      selectedPlant.city,
      selectedPlant.state,
    );
    if (!matched || matched.grossTariffBrlPerKwh <= 0) return;
    if (
      cur.distributorCode === distCode &&
      cur.tariffSource === 'aneel' &&
      Math.abs((cur.defaultTariff || 0) - matched.grossTariffBrlPerKwh) < 0.001
    ) {
      return;
    }

    updateActiveProfile((p) => ({
      ...p,
      distributorCode: distCode,
      tariffSource: 'aneel',
      defaultTariff: matched.grossTariffBrlPerKwh,
      months: p.months.map((m) =>
        m.sourceFileName ? m : { ...m, tariff: matched.grossTariffBrlPerKwh },
      ),
    }));
  }, [selectedPlant, aneelSnapshot, updateActiveProfile]);

  // --- Plant Selection & Navigation ---
  const handleSelectPlantFromList = useCallback(
    (plant: SolarPlant, initialTab: 'overview' | 'reports' = 'overview') => {
      setSelectedPlantId(plant.id);
      setScreenMode('plant');
      setPlantSidebarTab(initialTab);
      setViewMode('editor');
      setReportPreset('monthly');
      setImportLogs([]);

      // Load existing saved profile linked to this plant, or build a pre-filled one
      const existing = savedProfiles.find((p) => p.linkedPlantId === plant.id);
      const nextProf = existing ? { ...existing } : buildProfileForPlant(plant);

      // Sync latest kWp or current-month generation if empty
      if (existing && plant.installedKwp > 0 && existing.installedKwp <= 0) {
        nextProf.installedKwp = plant.installedKwp;
      }

      // Apply automatic ANEEL distributor & tariff when not manually locked or extracted from PDF bill
      const detectedDistCode =
        nextProf.distributorCode ||
        resolveDistributorForLocation(plant.city, plant.state);
      nextProf.distributorCode = detectedDistCode;

      const matchedDist = findDistributorTariff(
        aneelSnapshot,
        detectedDistCode,
        plant.city,
        plant.state,
      );
      const regionalFallback = getRegionalDefaultTariff(plant.city, plant.state);
      const isAutoEligible =
        nextProf.tariffSource === 'aneel' ||
        (!nextProf.tariffSource &&
          Math.abs((nextProf.defaultTariff || 0) - regionalFallback) < 0.005);

      if (isAutoEligible && matchedDist && matchedDist.grossTariffBrlPerKwh > 0) {
        nextProf.tariffSource = 'aneel';
        nextProf.defaultTariff = matchedDist.grossTariffBrlPerKwh;
        nextProf.months = nextProf.months.map((m) =>
          m.sourceFileName ? m : { ...m, tariff: matchedDist.grossTariffBrlPerKwh },
        );
      }

      activeProfileRef.current = nextProf;
      setActiveProfile(nextProf);

      const sorted = [...nextProf.months].sort((a, b) =>
        a.monthKey.localeCompare(b.monthKey),
      );
      if (sorted.length > 0) {
        setCustomRangeStart(sorted[0].monthKey);
        setCustomRangeEnd(nextProf.referenceMonth || sorted[sorted.length - 1].monthKey);
      }
    },
    [savedProfiles, aneelSnapshot],
  );

  const handleHydratePlantLiveMetrics = useCallback(
    (plantId: string, live: PlantLiveMetrics) => {
      setMonitoredPlants((prev) =>
        prev.map((pl) => {
          if (pl.id !== plantId) return pl;
          return {
            ...pl,
            currentPowerKw:
              typeof live.currentPowerKw === 'number'
                ? live.currentPowerKw
                : pl.currentPowerKw,
            todayEnergyKwh:
              typeof live.todayEnergyKwh === 'number' && live.todayEnergyKwh > 0
                ? live.todayEnergyKwh
                : pl.todayEnergyKwh,
            monthEnergyKwh:
              typeof live.monthEnergyKwh === 'number' && live.monthEnergyKwh > 0
                ? live.monthEnergyKwh
                : pl.monthEnergyKwh,
            totalEnergyMwh:
              typeof live.totalEnergyMwh === 'number' && live.totalEnergyMwh > 0
                ? live.totalEnergyMwh
                : pl.totalEnergyMwh,
          };
        }),
      );
    },
    [],
  );

  const handleBackToPlantsList = () => {
    setScreenMode('list');
    setSelectedPlantId(null);
    setViewMode('editor');
    setShowSavedPicker(false);
  };

  const handleStartStandaloneReport = () => {
    const fresh = createNewProfile({ clientName: '' });
    activeProfileRef.current = fresh;
    setActiveProfile(fresh);
    setSelectedPlantId(null);
    setImportLogs([]);
    setShowSavedPicker(false);
    setViewMode('editor');
    setReportPreset('monthly');
    setScreenMode('standalone');
  };

  const handleOpenSavedProfile = (prof: EconomyReportProfile) => {
    const matchedPlant = prof.linkedPlantId
      ? monitoredPlants.find((pl) => pl.id === prof.linkedPlantId)
      : undefined;

    activeProfileRef.current = prof;
    setActiveProfile(prof);
    setImportLogs([]);
    setShowSavedPicker(false);
    setSearchSavedQuery('');
    setViewMode('editor');

    if (matchedPlant) {
      setSelectedPlantId(matchedPlant.id);
      setScreenMode('plant');
      setPlantSidebarTab('reports');
    } else {
      setSelectedPlantId(null);
      setScreenMode('standalone');
    }
    showToast(
      'success',
      `Relatório de ${prof.clientName.trim() || 'cliente'} aberto para consulta ou atualização.`,
    );
  };

  // --- Report Period & Content Presets ---
  const applyReportPreset = (preset: ReportPeriodPreset) => {
    setReportPreset(preset);
    if (preset === 'monthly') {
      updateActiveProfile((p) => ({
        ...p,
        months: p.months.map((m) => ({
          ...m,
          included:
            m.monthKey <= p.referenceMonth && (Number(m.generationKwh) || 0) > 0,
        })),
      }));
      showToast(
        'success',
        `Modo Mensal ativado (referência ${formatMonthKeyNumeric(
          activeProfileRef.current.referenceMonth,
        )}).`,
      );
    } else if (preset === 'annual') {
      const refYear =
        activeProfileRef.current.referenceMonth.slice(0, 4) ||
        String(new Date().getFullYear());
      updateActiveProfile((p) => {
        const rolling = buildRolling12Months(
          `${refYear}-12`,
          p.installedKwp,
          p.defaultTariff,
          p.months,
        );
        return {
          ...p,
          months: rolling.map((m) => ({
            ...m,
            included: (Number(m.generationKwh) || 0) > 0,
          })),
        };
      });
      showToast(
        'success',
        `Comparativo Anual (${refYear}) aplicado aos meses com geração.`,
      );
    }
  };

  const handleApplyCustomRange = () => {
    const start = customRangeStart <= customRangeEnd ? customRangeStart : customRangeEnd;
    const end = customRangeStart <= customRangeEnd ? customRangeEnd : customRangeStart;
    if (!start || !end) return;

    updateActiveProfile((p) => {
      // Ensure every month between start and end exists
      const existingMap = new Map(p.months.map((m) => [m.monthKey, { ...m }]));
      let cursor = start;
      let guard = 0;
      while (cursor <= end && guard < 24) {
        if (!existingMap.has(cursor)) {
          const mNum = parseInt(cursor.split('-')[1], 10) || 1;
          existingMap.set(cursor, {
            monthKey: cursor,
            generationKwh: 0,
            estimatedKwh: estimateMonthlyKwhForKwp(p.installedKwp, mNum),
            tariff: p.defaultTariff,
            economyOverride: null,
            included: true,
          });
        }
        cursor = shiftMonthKey(cursor, 1);
        guard += 1;
      }

      const nextMonths = Array.from(existingMap.values())
        .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
        .map((m) => ({
          ...m,
          included: m.monthKey >= start && m.monthKey <= end,
        }));

      return {
        ...p,
        referenceMonth: end,
        months: nextMonths,
      };
    });

    showToast(
      'success',
      `Período personalizado aplicado: ${formatMonthKeyNumeric(start)} até ${formatMonthKeyNumeric(end)}.`,
    );
  };

  const handleSyncAnnualPointsFromOverview = useCallback(
    (year: number, points: Array<{ label: string; value: number }>) => {
      const apiByKey = new Map<string, number>();
      for (const pt of points) {
        const mNum = mapHistoryLabelToMonthNumber(pt.label);
        if (!mNum) continue;
        const key = `${year}-${String(mNum).padStart(2, '0')}`;
        const val = Number(pt.value) || 0;
        if (val > 0) apiByKey.set(key, Number(val.toFixed(2)));
      }
      if (apiByKey.size === 0) {
        showToast('error', 'Nenhuma leitura mensal positiva encontrada neste ano.');
        return;
      }
      updateActiveProfile((p) => {
        const existingMap = new Map(p.months.map((m) => [m.monthKey, { ...m }]));
        let latestKey = p.referenceMonth;
        for (const [key, genVal] of apiByKey.entries()) {
          if (key > latestKey) latestKey = key;
          const mNum = parseInt(key.split('-')[1], 10) || 1;
          const prev = existingMap.get(key);
          if (prev) {
            existingMap.set(key, {
              ...prev,
              generationKwh: genVal,
              included: true,
            });
          } else {
            existingMap.set(key, {
              monthKey: key,
              generationKwh: genVal,
              estimatedKwh: estimateMonthlyKwhForKwp(p.installedKwp, mNum),
              tariff: p.defaultTariff,
              economyOverride: null,
              included: true,
            });
          }
        }
        return {
          ...p,
          referenceMonth: latestKey,
          months: Array.from(existingMap.values()).sort((a, b) =>
            a.monthKey.localeCompare(b.monthKey),
          ),
        };
      });
      setPlantSidebarTab('reports');
      showToast(
        'success',
        `Geração de ${apiByKey.size} mês(es) de ${year} importada para o relatório!`,
      );
    },
    [showToast, updateActiveProfile],
  );

  // --- PDF Bill Upload & Automatic Extraction ---
  const handleProcessBillFiles = async (
    fileList: FileList | File[] | null,
    forcedMonthKey?: string,
  ) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      return (
        f.type === 'application/pdf' ||
        f.type.startsWith('image/') ||
        lower.endsWith('.pdf') ||
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp')
      );
    });

    if (files.length === 0) {
      showToast(
        'error',
        'Envie arquivos em PDF ou imagem (JPG, PNG, WEBP) das contas de energia.',
      );
      return;
    }

    setUploadingBills({
      active: true,
      current: 0,
      total: files.length,
      currentFileName: files[0].name,
    });

    let successCount = 0;
    const batchLogs: ImportedBillLogItem[] = [];

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      setUploadingBills({
        active: true,
        current: i + 1,
        total: files.length,
        currentFileName: file.name,
      });

      try {
        const bill = await extractEconomyBillFromPdf(file);
        let appliedKey =
          forcedMonthKey || bill.referenceMonth || activeProfile.referenceMonth;

        updateActiveProfile((prev) => {
          const result = applyExtractedBillToProfile(prev, bill, forcedMonthKey);
          appliedKey = result.appliedMonthKey;
          return result.profile;
        });

        successCount += 1;
        batchLogs.push({
          id: `imp-${Date.now()}-${i}`,
          fileName: file.name,
          ok: true,
          monthKey: appliedKey,
          bill,
        });
      } catch (err) {
        batchLogs.push({
          id: `imp-${Date.now()}-${i}`,
          fileName: file.name,
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Não foi possível ler os dados desta conta.',
        });
      }
    }

    setImportLogs((prev) => [...batchLogs, ...prev].slice(0, 12));
    setUploadingBills({
      active: false,
      current: 0,
      total: 0,
      currentFileName: '',
    });

    if (successCount === files.length) {
      showToast(
        'success',
        successCount === 1
          ? 'Conta em PDF lida com sucesso! Mês marcado na análise e UC atualizada.'
          : `${successCount} contas em PDF lidas com sucesso! Meses marcados automaticamente na análise.`,
      );
    } else if (successCount > 0) {
      showToast(
        'error',
        `${successCount} de ${files.length} conta(s) importadas. Confira o resumo abaixo para ver os detalhes.`,
      );
    } else {
      showToast(
        'error',
        batchLogs[0]?.error || 'Não foi possível ler as contas enviadas.',
      );
    }
  };

  const triggerRowPdfUpload = (monthKey: string) => {
    rowPdfTargetMonthRef.current = monthKey;
    rowPdfInputRef.current?.click();
  };

  const handleStartCleanReport = () => {
    const fresh = createNewProfile({ clientName: '' });
    activeProfileRef.current = fresh;
    setActiveProfile(fresh);
    setImportLogs([]);
    setShowSavedPicker(false);
    setViewMode('editor');
    showToast('success', 'Formulário limpo pronto para um novo relatório.');
  };

  const handleAdvanceToNextMonth = () => {
    const updated = advanceProfileToNextMonth(activeProfile);
    updateActiveProfile(() => updated);
    showToast(
      'success',
      `Mês ${formatMonthKeyNumeric(
        updated.referenceMonth,
      )} adicionado! Agora basta subir o PDF da nova conta ou puxar da usina.`,
    );
  };

  const handleDuplicateClient = () => {
    const clone = createNewProfile({
      ...activeProfile,
      id: undefined,
      clientName: `${activeProfile.clientName || 'Cliente'} (Cópia)`,
      months: activeProfile.months.map((m) => ({ ...m })),
      accounts: activeAccounts.map((a) => ({
        ...a,
        id: `uc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      })),
    });
    activeProfileRef.current = clone;
    setActiveProfile(clone);
    setSavedProfiles((prev) => [clone, ...prev]);
    showToast('success', 'Relatório duplicado com sucesso.');
  };

  const handleDeleteClient = () => {
    if (isEditingSaved) {
      setSavedProfiles((prev) => prev.filter((p) => p.id !== activeProfile.id));
    }
    if (selectedPlant) {
      const reset = buildProfileForPlant(selectedPlant);
      activeProfileRef.current = reset;
      setActiveProfile(reset);
    } else {
      const fresh = createNewProfile({ clientName: '' });
      activeProfileRef.current = fresh;
      setActiveProfile(fresh);
    }
    setImportLogs([]);
    showToast(
      'success',
      isEditingSaved
        ? 'Relatório salvo excluído.'
        : 'Formulário limpo.',
    );
  };

  const handleSelectDirectoryClient = (clientId: string) => {
    if (!clientId) {
      updateActiveProfile((p) => ({ ...p, linkedClientId: undefined }));
      return;
    }
    const found = directoryClients.find((c) => c.id === clientId);
    if (!found) return;
    updateActiveProfile((p) => ({
      ...p,
      linkedClientId: found.id,
      clientName: found.name,
    }));
  };

  const handleSelectMonitoredPlant = (plantId: string) => {
    if (!plantId) {
      updateActiveProfile((p) => ({
        ...p,
        linkedPlantId: undefined,
        linkedBrand: undefined,
      }));
      return;
    }
    const found = monitoredPlants.find((pl) => pl.id === plantId);
    if (!found) return;
    updateActiveProfile((p) => ({
      ...p,
      linkedPlantId: found.id,
      linkedBrand: found.brand,
      clientName: p.clientName.trim()
        ? p.clientName
        : found.plantName || found.clientName,
      installedKwp:
        found.installedKwp > 0 ? found.installedKwp : p.installedKwp,
    }));
  };

  const handlePullGenerationFromApi = async () => {
    const plant =
      selectedPlant ??
      monitoredPlants.find((pl) => pl.id === activeProfile.linkedPlantId);
    if (!plant) {
      showToast('error', 'Selecione primeiro uma usina monitorada.');
      return;
    }

    setPullingApi(true);
    try {
      const refYear = metrics.referenceYear;
      const res = await fetchPlantHistoryApi({
        brand: plant.brand,
        externalPlantId: plant.externalClientId || plant.id,
        serialNumber: plant.serialNumber,
        dataloggerId: plant.dataloggerId,
        period: 'year',
        date: `${refYear}-01-01`,
      });

      if (!res.ok || !Array.isArray(res.points) || res.points.length === 0) {
        showToast(
          'error',
          res.message ||
            'O portal não retornou histórico mensal para este ano. Você pode subir os PDFs das contas ou preencher manualmente.',
        );
        return;
      }

      const apiByKey = new Map<string, number>();
      for (const pt of res.points) {
        const mNum = mapHistoryLabelToMonthNumber(pt.label);
        if (!mNum) continue;
        const key = `${refYear}-${String(mNum).padStart(2, '0')}`;
        const val = Number(pt.value) || 0;
        if (val > 0) apiByKey.set(key, Number(val.toFixed(2)));
      }

      if (apiByKey.size === 0) {
        showToast(
          'error',
          'Nenhuma leitura mensal positiva foi retornada pela API para este ano.',
        );
        return;
      }

      updateActiveProfile((p) => {
        const existingMap = new Map(p.months.map((m) => [m.monthKey, { ...m }]));
        for (const [key, genVal] of apiByKey.entries()) {
          const mNum = parseInt(key.split('-')[1], 10) || 1;
          const prev = existingMap.get(key);
          if (prev) {
            existingMap.set(key, {
              ...prev,
              generationKwh: genVal,
              included: true,
            });
          } else {
            existingMap.set(key, {
              monthKey: key,
              generationKwh: genVal,
              estimatedKwh: estimateMonthlyKwhForKwp(p.installedKwp, mNum),
              tariff: p.defaultTariff,
              economyOverride: null,
              included: true,
            });
          }
        }
        const sorted = Array.from(existingMap.values()).sort((a, b) =>
          a.monthKey.localeCompare(b.monthKey),
        );
        return { ...p, months: sorted };
      });

      showToast(
        'success',
        `Geração de ${apiByKey.size} mês(es) importada de ${
          BRAND_CATALOG[plant.brand]?.name ?? plant.brand
        } e marcada na análise!`,
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Erro ao consultar o histórico da usina.',
      );
    } finally {
      setPullingApi(false);
    }
  };

  const handleAutoEstimateMonths = () => {
    updateActiveProfile((p) => ({
      ...p,
      months: p.months.map((m) => {
        const mNum = parseInt(m.monthKey.split('-')[1], 10) || 1;
        return {
          ...m,
          estimatedKwh: estimateMonthlyKwhForKwp(p.installedKwp, mNum),
        };
      }),
    }));
    showToast(
      'success',
      `Estimativa sazonal recalculada para ${fmtNum(
        activeProfile.installedKwp,
        1,
      )} kWp.`,
    );
  };

  const handleApplyDefaultTariffToAll = () => {
    updateActiveProfile((p) => ({
      ...p,
      months: p.months.map((m) => ({
        ...m,
        tariff: p.defaultTariff,
        economyOverride: null,
      })),
    }));
    showToast(
      'success',
      `Tarifa ${fmtCurrency(
        activeProfile.defaultTariff,
      )} aplicada a todos os meses.`,
    );
  };

  const handleFill12Months = () => {
    updateActiveProfile((p) => ({
      ...p,
      months: buildRolling12Months(
        p.referenceMonth,
        p.installedKwp,
        p.defaultTariff,
        p.months,
      ),
    }));
    showToast(
      'success',
      'Grade ajustada para 12 meses. Meses vazios ficam desmarcados para não poluir a análise.',
    );
  };

  const handleToggleAllMonths = (checked: boolean) => {
    updateActiveProfile((p) => ({
      ...p,
      months: p.months.map((m) => ({ ...m, included: checked })),
    }));
  };

  const handleSelectOnlyFilledMonths = () => {
    updateActiveProfile((p) => ({
      ...p,
      months: p.months.map((m) => ({
        ...m,
        included: (Number(m.generationKwh) || 0) > 0,
      })),
    }));
    showToast(
      'success',
      'Somente os meses com geração preenchida foram marcados para a análise.',
    );
  };

  const handleAddMonth = () => {
    updateActiveProfile((p) => {
      const sorted = [...p.months].sort((a, b) =>
        a.monthKey.localeCompare(b.monthKey),
      );
      const nextKey =
        sorted.length > 0
          ? shiftMonthKey(sorted[0].monthKey, -1)
          : p.referenceMonth;
      const mNum = parseInt(nextKey.split('-')[1], 10) || 1;
      const entry: EconomyMonthEntry = {
        monthKey: nextKey,
        generationKwh: 0,
        estimatedKwh: estimateMonthlyKwhForKwp(p.installedKwp, mNum),
        tariff: p.defaultTariff,
        economyOverride: null,
        included: false,
      };
      return {
        ...p,
        months: [entry, ...p.months].sort((a, b) =>
          a.monthKey.localeCompare(b.monthKey),
        ),
      };
    });
  };

  const handleUpdateMonth = (
    index: number,
    patch: Partial<EconomyMonthEntry>,
  ) => {
    updateActiveProfile((p) => {
      const next = p.months.map((m, i) => {
        if (i !== index) return m;
        const merged = { ...m, ...patch };
        if (
          typeof patch.generationKwh === 'number' &&
          patch.generationKwh > 0 &&
          m.generationKwh === 0 &&
          typeof patch.included === 'undefined'
        ) {
          merged.included = true;
        }
        return merged;
      });
      return { ...p, months: next };
    });
  };

  const handleRemoveMonth = (index: number) => {
    updateActiveProfile((p) => ({
      ...p,
      months: p.months.filter((_, i) => i !== index),
    }));
  };

  const handleAddAccount = () => {
    const isFirst = activeAccounts.length === 0;
    const newAcc: ClientUtilityAccount = {
      id: `uc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: isFirst
        ? 'Unidade Geradora (Matriz)'
        : `Conta Beneficiária ${activeAccounts.length}`,
      ucNumber: '',
      role: isFirst ? 'geradora' : 'beneficiaria',
      sharePct: isFirst ? 100 : 0,
      tariff: activeProfile.defaultTariff,
      injectedKwh: 0,
      consumedKwh: 0,
      compensatedKwh: 0,
      billPaidBrl: 0,
      creditBalanceKwh: 0,
    };
    updateActiveProfile((p) => ({
      ...setAccountsForMonth(p, [...activeAccounts, newAcc]),
      showAccountsBreakdownInPdf: true,
    }));
  };

  const handleUpdateAccount = (
    id: string,
    patch: Partial<ClientUtilityAccount>,
  ) => {
    const next = activeAccounts.map((a) =>
      a.id === id ? { ...a, ...patch } : a,
    );
    updateActiveProfile((p) => setAccountsForMonth(p, next));
  };

  const handleRemoveAccount = (id: string) => {
    const next = activeAccounts.filter((a) => a.id !== id);
    updateActiveProfile((p) => setAccountsForMonth(p, next));
  };

  const handleDistributeCreditsBySharePct = () => {
    if (activeAccounts.length === 0) return;
    const totalPct = activeAccounts.reduce(
      (sum, acc) => sum + (acc.sharePct || 0),
      0,
    );
    if (totalPct <= 0) {
      showToast(
        'error',
        'Informe o % de rateio nas UCs antes de distribuir os créditos.',
      );
      return;
    }
    const poolKwh =
      metrics.energyFlow.injectedKwh > 0
        ? metrics.energyFlow.injectedKwh
        : metrics.currentMonth.generationKwh;
    if (poolKwh <= 0) {
      showToast(
        'error',
        'Informe a energia injetada ou a geração do mês antes de distribuir.',
      );
      return;
    }
    const distributed = distributeCreditsBySharePct(activeAccounts, poolKwh);
    updateActiveProfile((p) => ({
      ...setAccountsForMonth(p, distributed),
      showAccountsBreakdownInPdf: true,
    }));
    showToast(
      'success',
      `Créditos (${fmtNum(poolKwh, 1)} kWh) distribuídos entre ${distributed.length} UCs pelo rateio (%).`,
    );
  };

  const handleUpdateCurrentBillingPeriod = (value: string) => {
    updateActiveProfile((p) => ({
      ...p,
      months: p.months.map((m) =>
        m.monthKey === p.referenceMonth ? { ...m, billingPeriod: value } : m,
      ),
    }));
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleCopyWhatsApp = async () => {
    const lines = [
      `*Relatório Solar — ${metrics.referenceMonthLabel}*`,
      `Cliente: *${activeProfile.clientName || 'Cliente Orner'}*`,
      ``,
      `Economia no mês: *${fmtCurrency(metrics.currentMonth.economyBrl)}*`,
      `Geração no mês: *${fmtNum(metrics.currentMonth.generationKwh, 1)} kWh*`,
      `Desempenho: *${fmtNum(metrics.currentMonth.performancePct, 1)}%*`,
      ``,
      `Acumulado em ${metrics.referenceYear}:`,
      `• Economia total: *${fmtCurrency(metrics.yearTotalEconomyBrl)}*`,
      `• Produção total: *${fmtNum(metrics.yearTotalGenerationMwh, 2)} MWh*`,
    ];

    if (activeProfile.showAccountsBreakdownInPdf && activeAccounts.length > 0) {
      lines.push(
        ``,
        `Contas / UCs compartilhadas (${metrics.accountsSummary.count}):`,
        `• Energia compensada: ${fmtNum(
          metrics.accountsSummary.totalCompensatedKwh,
          0,
        )} kWh`,
        `• Saldo de créditos: ${fmtNum(
          metrics.accountsSummary.totalCreditBalanceKwh,
          0,
        )} kWh`,
      );
    }

    lines.push(``, `_Orner Energia Solar_`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWhatsApp(true);
      window.setTimeout(() => setCopiedWhatsApp(false), 2500);
    } catch {
      showToast('error', 'Não foi possível copiar para a área de transferência.');
    }
  };

  const linkedPlantObj = useMemo(
    () =>
      selectedPlant ??
      monitoredPlants.find((pl) => pl.id === activeProfile.linkedPlantId) ??
      null,
    [selectedPlant, monitoredPlants, activeProfile.linkedPlantId],
  );

  const reportSubtitle = useMemo(() => {
    if (reportPreset === 'custom') {
      return `Período personalizado: ${formatMonthKeyNumeric(customRangeStart)} a ${formatMonthKeyNumeric(customRangeEnd)}`;
    }
    if (reportPreset === 'annual') {
      return `Comparativo Anual · ${metrics.referenceYear}`;
    }
    return undefined;
  }, [reportPreset, customRangeStart, customRangeEnd, metrics.referenceYear]);

  const reportFooterLabel = useMemo(() => {
    if (!activeProfile.showAccountsBreakdownInPdf) {
      return 'Relatório de Geração e Economia Estimada (Sem Faturas)';
    }
    if (reportPreset === 'annual') {
      return `Relatório Anual de Geração e Economia — ${metrics.referenceYear}`;
    }
    if (reportPreset === 'custom') {
      return `Relatório de Economia (${formatMonthKeyNumeric(customRangeStart)} – ${formatMonthKeyNumeric(customRangeEnd)})`;
    }
    return 'Relatório Mensal de Geração e Economia';
  }, [
    activeProfile.showAccountsBreakdownInPdf,
    reportPreset,
    metrics.referenceYear,
    customRangeStart,
    customRangeEnd,
  ]);

  // --- Shared Reusable Sub-blocks (Bill Dropzone, UCs Table, Report Options Bar) ---
  const renderBillDropzone = () => (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingPdf(true);
      }}
      onDragLeave={() => setIsDraggingPdf(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingPdf(false);
        void handleProcessBillFiles(e.dataTransfer.files);
      }}
      className={`rounded-xl border-2 border-dashed p-4 sm:p-5 transition-all ${
        isDraggingPdf
          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
          : 'border-indigo-200 dark:border-indigo-800/70 bg-gradient-to-r from-indigo-50/50 via-white to-orange-50/40 dark:from-indigo-950/20 dark:via-slate-900 dark:to-slate-900'
      }`}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            {uploadingBills.active ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <FileUp className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Subir Conta(s) de Energia em PDF
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {uploadingBills.active ? (
                <span className="text-indigo-700 dark:text-indigo-300 font-semibold">
                  Lendo fatura {uploadingBills.current} de {uploadingBills.total}:{' '}
                  {uploadingBills.currentFileName}...
                </span>
              ) : (
                <>
                  Arraste ou selecione <strong>1 ou vários PDFs</strong> (vários meses ou várias UCs). O sistema extrai automaticamente mês, UC, geração/injetada, compensada, tarifa e saldo de créditos.
                </>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => bulkPdfInputRef.current?.click()}
          disabled={uploadingBills.active}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          {uploadingBills.active ? 'Extraindo dados...' : 'Selecionar PDF(s)'}
        </button>
      </div>

      {importLogs.length > 0 && (
        <div className="mt-4 pt-3 border-t border-indigo-200/60 dark:border-indigo-800/50 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Contas importadas nesta sessão ({importLogs.length})
            </span>
            <button
              type="button"
              onClick={() => setImportLogs([])}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
              Limpar aviso
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {importLogs.map((log) => (
              <div
                key={log.id}
                className={`rounded-lg px-3 py-2 text-[11px] border flex items-start justify-between gap-2 ${
                  log.ok
                    ? 'bg-white/90 dark:bg-slate-900/70 border-emerald-200/80 dark:border-emerald-800/50'
                    : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800/60'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                    <FileText
                      className={`w-3.5 h-3.5 shrink-0 ${
                        log.ok ? 'text-emerald-600' : 'text-red-500'
                      }`}
                    />
                    <span className="truncate">{log.fileName}</span>
                    {log.ok && log.monthKey && (
                      <span className="shrink-0 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold tabular-nums">
                        · {formatMonthKeyNumeric(log.monthKey)}
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {log.ok && log.bill ? log.bill.summary : log.error}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );

  const renderSharedAccountsSection = () => {
    const currentMonthBillingPeriod =
      activeProfile.months.find((m) => m.monthKey === activeProfile.referenceMonth)
        ?.billingPeriod || '';
    const totalSharePct = activeAccounts.reduce(
      (sum, acc) => sum + (acc.sharePct || 0),
      0,
    );
    const totalInjectedAccountsKwh = activeAccounts.reduce(
      (sum, acc) => sum + (acc.injectedKwh || 0),
      0,
    );

    return (
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-orange-500" />
              Contas / UCs Compartilhadas — {metrics.referenceMonthLabel}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Suba os PDFs das contas (geradora e beneficiárias) de uma vez, ou cadastre as UCs manualmente com o % de rateio.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none mr-1">
              <input
                type="checkbox"
                checked={activeProfile.showAccountsBreakdownInPdf}
                onChange={(e) =>
                  updateActiveProfile((p) => ({
                    ...p,
                    showAccountsBreakdownInPdf: e.target.checked,
                  }))
                }
                className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
              />
              Mostrar no PDF
            </label>
            {activeAccounts.length >= 2 && (
              <button
                type="button"
                onClick={handleDistributeCreditsBySharePct}
                title="Distribui a energia injetada (ou gerada) entre as UCs conforme o % de rateio informado"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200/80 dark:border-sky-800/60 transition-colors cursor-pointer"
              >
                <Percent className="w-3.5 h-3.5" />
                Distribuir pelo Rateio
              </button>
            )}
            <button
              type="button"
              onClick={() => triggerRowPdfUpload(activeProfile.referenceMonth)}
              disabled={uploadingBills.active}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/60 transition-colors cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              Importar PDF de UC
            </button>
            <button
              type="button"
              onClick={handleAddAccount}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar Manual
            </button>
          </div>
        </div>

        {/* Billing period input (used in the header of the new Production Report PDF) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold whitespace-nowrap">
              Período da fatura (opcional):
            </span>
            <input
              type="text"
              value={currentMonthBillingPeriod}
              onChange={(e) => handleUpdateCurrentBillingPeriod(e.target.value)}
              placeholder="Ex.: 14/04/2026 até 13/05/2026"
              className="w-60 px-2.5 py-1 rounded-md text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </label>
          {activeAccounts.length >= 2 && (
            <span
              className={`text-[11px] font-semibold tabular-nums ${
                Math.abs(totalSharePct - 100) <= 0.5
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              Soma do rateio: {fmtNum(totalSharePct, 0)}%
            </span>
          )}
        </div>

        {activeAccounts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/20 py-6 px-4 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nenhuma UC cadastrada para{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {metrics.referenceMonthLabel}
              </strong>
              . Sem fatura anexada, o PDF gera automaticamente no modo{' '}
              <strong className="text-sky-700 dark:text-sky-400">
                Estimativa de Economia
              </strong>
              . Para incluir Fluxo de Energia e Rateio entre UCs, clique em{' '}
              <strong className="text-indigo-600 dark:text-indigo-400">
                Importar PDF de UC
              </strong>{' '}
              ou adicione manualmente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs border-collapse min-w-[960px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                  <th className="text-left px-3 py-2.5">Unidade / Apelido</th>
                  <th className="text-left px-2 py-2.5">Nº da UC</th>
                  <th className="text-center px-2 py-2.5">Tipo</th>
                  <th className="text-right px-2 py-2.5">Rateio %</th>
                  <th className="text-right px-2 py-2.5">Tarifa R$</th>
                  <th className="text-right px-2 py-2.5">Injetado kWh</th>
                  <th className="text-right px-2 py-2.5">Consumo kWh</th>
                  <th className="text-right px-2 py-2.5">Compens. kWh</th>
                  <th className="text-right px-2 py-2.5">Saldo Créd. kWh</th>
                  <th className="text-right px-2 py-2.5">Fatura Paga R$</th>
                  <th className="text-right px-3 py-2.5">Economia R$</th>
                  <th className="w-9 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeAccounts.map((acc) => {
                  const ucEcon =
                    (acc.compensatedKwh || 0) *
                    (acc.tariff || activeProfile.defaultTariff || 0);
                  return (
                    <tr key={acc.id}>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={acc.name}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, { name: e.target.value })
                          }
                          placeholder="Ex.: Filial Centro"
                          className="w-40 px-2 py-1 rounded-md text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                        {acc.sourceFileName && (
                          <span className="block text-[10px] text-indigo-600 dark:text-indigo-400 truncate max-w-[160px] mt-0.5">
                            PDF: {acc.sourceFileName}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={acc.ucNumber}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, { ucNumber: e.target.value })
                          }
                          placeholder="00012345"
                          className="w-24 px-2 py-1 rounded-md text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <select
                          value={acc.role}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              role: e.target.value as AccountRole,
                            })
                          }
                          className="px-2 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        >
                          <option value="geradora">Geradora</option>
                          <option value="beneficiaria">Beneficiária</option>
                        </select>
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={acc.sharePct}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              sharePct: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-16 text-right px-2 py-1 rounded-md text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={acc.tariff}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              tariff: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-16 text-right px-2 py-1 rounded-md text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        {acc.role === 'geradora' ? (
                          <input
                            type="number"
                            min="0"
                            value={acc.injectedKwh ?? 0}
                            onChange={(e) =>
                              handleUpdateAccount(acc.id, {
                                injectedKwh: Math.max(
                                  0,
                                  parseFloat(e.target.value) || 0,
                                ),
                              })
                            }
                            className="w-20 text-right px-2 py-1 rounded-md text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-400 font-semibold"
                          />
                        ) : (
                          <span className="text-slate-300 dark:text-slate-600 px-2">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          value={acc.consumedKwh}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              consumedKwh: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-20 text-right px-2 py-1 rounded-md text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          value={acc.compensatedKwh}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              compensatedKwh: Math.max(
                                0,
                                parseFloat(e.target.value) || 0,
                              ),
                            })
                          }
                          className="w-20 text-right px-2 py-1 rounded-md text-xs font-bold tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          value={acc.creditBalanceKwh}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              creditBalanceKwh: Math.max(
                                0,
                                parseFloat(e.target.value) || 0,
                              ),
                            })
                          }
                          className="w-20 text-right px-2 py-1 rounded-md text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={acc.billPaidBrl}
                          onChange={(e) =>
                            handleUpdateAccount(acc.id, {
                              billPaidBrl: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-20 text-right px-2 py-1 rounded-md text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                        {fmtCurrency(ucEcon)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveAccount(acc.id)}
                          title="Remover conta"
                          className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-orange-50/60 dark:bg-orange-950/20 border-t border-orange-200/70 dark:border-orange-900/40 font-bold text-slate-900 dark:text-white">
                  <td className="px-3 py-2.5" colSpan={5}>
                    Total Consolidado ({metrics.accountsSummary.count}{' '}
                    {metrics.accountsSummary.count === 1 ? 'conta' : 'contas'})
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-sky-700 dark:text-sky-400">
                    {fmtNum(totalInjectedAccountsKwh, 0)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {fmtNum(metrics.accountsSummary.totalConsumedKwh, 0)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtNum(metrics.accountsSummary.totalCompensatedKwh, 0)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {fmtNum(metrics.accountsSummary.totalCreditBalanceKwh, 0)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {fmtCurrency(metrics.accountsSummary.totalBillPaidBrl)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-orange-600 dark:text-orange-400">
                    {fmtCurrency(metrics.accountsSummary.totalEconomyBrl)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    );
  };

  const renderReportOptionsBar = () => {
    const activeReportStyle: ReportVisualStyle =
      activeProfile.reportStyle === 'classic' ? 'classic' : 'modern';

    return (
    <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Left: Report Period Preset Selector + Layout Style + Content Focus */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Período:
          </span>
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
            {(
              [
                { id: 'monthly', label: 'Mensal' },
                { id: 'annual', label: 'Comparativo Anual' },
                { id: 'custom', label: 'Personalizado' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyReportPreset(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  reportPreset === opt.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Visual Layout Switch: Novo Modelo vs Clássico */}
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() =>
                updateActiveProfile((p) => ({
                  ...p,
                  reportStyle: 'modern',
                }))
              }
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeReportStyle === 'modern'
                  ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Novo Modelo
            </button>
            <button
              type="button"
              onClick={() =>
                updateActiveProfile((p) => ({
                  ...p,
                  reportStyle: 'classic',
                }))
              }
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeReportStyle === 'classic'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Clássico
            </button>
          </div>

          {/* Content Focus Switch: Com Faturas vs Só Geração */}
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() =>
                updateActiveProfile((p) => ({
                  ...p,
                  showAccountsBreakdownInPdf: true,
                }))
              }
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeProfile.showAccountsBreakdownInPdf
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Com Faturas &amp; UCs
            </button>
            <button
              type="button"
              onClick={() =>
                updateActiveProfile((p) => ({
                  ...p,
                  showAccountsBreakdownInPdf: false,
                }))
              }
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                !activeProfile.showAccountsBreakdownInPdf
                  ? 'bg-white dark:bg-slate-700 text-orange-600 dark:text-orange-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Só Geração
            </button>
          </div>
        </div>

        {/* Right: Editor / Preview Switch + Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('editor')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'editor'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              Dados &amp; Contas
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'preview'
                  ? 'bg-white dark:bg-slate-700 text-orange-600 dark:text-orange-400 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Prévia / PDF
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyWhatsApp()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/60 transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedWhatsApp ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Copiado!
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                WhatsApp
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar PDF
          </button>
        </div>
      </div>

      {/* Custom Date Range Picker Row */}
      {reportPreset === 'custom' && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5 text-xs">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Intervalo do relatório:
          </span>
          <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            De
            <input
              type="month"
              value={customRangeStart}
              onChange={(e) => setCustomRangeStart(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-semibold tabular-nums"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            Até
            <input
              type="month"
              value={customRangeEnd}
              onChange={(e) => setCustomRangeEnd(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-semibold tabular-nums"
            />
          </label>
          <button
            type="button"
            onClick={handleApplyCustomRange}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:bg-orange-600 hover:opacity-90 transition-opacity cursor-pointer"
          >
            Aplicar Período
          </button>
        </div>
      )}
    </section>
    );
  };

  const renderReportEditorContent = () => (
    <div className="space-y-5">
      {/* Live KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Economia ({metrics.referenceMonthLabel})
          </span>
          <span className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {fmtCurrency(metrics.currentMonth.economyBrl)}
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Geração / Desempenho
          </span>
          <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {fmtNum(metrics.currentMonth.generationKwh, 1)} kWh{' '}
            <span className="text-xs font-semibold text-orange-600 dark:text-orange-400">
              ({fmtNum(metrics.currentMonth.performancePct, 1)}%)
            </span>
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Acumulado {metrics.referenceYear} ({metrics.historyRows.length}m)
          </span>
          <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {fmtCurrency(metrics.yearTotalEconomyBrl)}
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Usina Vinculada
          </span>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            {linkedPlantObj ? (
              <>
                <BrandLogo brand={linkedPlantObj.brand} size="xs" />
                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {linkedPlantObj.plantName || linkedPlantObj.clientName}
                </span>
              </>
            ) : (
              <span className="text-sm font-semibold text-slate-400">
                Manual / PDF (sem vínculo)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* PDF Bill Upload Dropzone */}
      {renderBillDropzone()}

      {/* Section 1: Link Client + Monitored Plant + Parameters */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Link2 className="w-4 h-4 text-orange-500" />
            1. Dados do Cliente, Usina e Tarifa
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {linkedPlantObj && (
              <button
                type="button"
                onClick={() => void handlePullGenerationFromApi()}
                disabled={pullingApi}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:bg-orange-600 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pullingApi ? 'animate-spin' : ''}`} />
                {pullingApi ? 'Buscando...' : `Puxar ${metrics.referenceYear} da API`}
              </button>
            )}
            <button
              type="button"
              onClick={handleAutoEstimateMonths}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/60 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Recalcular Estimativa ({fmtNum(activeProfile.installedKwp, 1)} kWp)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {screenMode === 'standalone' && (
            <div className="sm:col-span-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                Vincular a um Cliente cadastrado (opcional)
              </label>
              <select
                value={activeProfile.linkedClientId ?? ''}
                onChange={(e) => handleSelectDirectoryClient(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              >
                <option value="">
                  — Selecionar da lista de Clientes ({directoryClients.length}) —
                </option>
                {directoryClients.map((cli) => (
                  <option key={cli.id} value={cli.id}>
                    {cli.name}
                    {cli.subtitle ? ` (${cli.subtitle})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nome exibido no Relatório
            </label>
            <input
              type="text"
              value={activeProfile.clientName}
              onChange={(e) =>
                updateActiveProfile((p) => ({
                  ...p,
                  clientName: e.target.value,
                }))
              }
              placeholder="Ex.: Ação Persianas Distribuidora"
              className="w-full px-3 py-2 rounded-lg text-sm font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          {screenMode === 'standalone' && (
            <div className="sm:col-span-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                <Zap className="w-3.5 h-3.5 text-orange-500" />
                Usina Monitorada vinculada (opcional)
              </label>
              <select
                value={activeProfile.linkedPlantId ?? ''}
                onChange={(e) => handleSelectMonitoredPlant(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              >
                <option value="">— Sem vínculo com portal (manual/PDF) —</option>
                {monitoredPlants.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    [{BRAND_CATALOG[pl.brand]?.name ?? pl.brand}]{' '}
                    {pl.plantName || pl.clientName} ({fmtNum(pl.installedKwp, 1)} kWp)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Mês de Referência
            </label>
            <input
              type="month"
              value={activeProfile.referenceMonth}
              onChange={(e) => {
                const nextRef = e.target.value;
                if (!nextRef) return;
                updateActiveProfile((p) => ({
                  ...p,
                  referenceMonth: nextRef,
                }));
              }}
              className="w-full px-3 py-2 rounded-lg text-sm font-semibold tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Potência (kWp)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={activeProfile.installedKwp}
                onChange={(e) =>
                  updateActiveProfile((p) => ({
                    ...p,
                    installedKwp: Math.max(0, parseFloat(e.target.value) || 0),
                  }))
                }
                className="w-full px-2.5 py-2 rounded-lg text-sm font-semibold tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Tarifa (R$)
              </label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={activeProfile.defaultTariff}
                  onChange={(e) =>
                    updateActiveProfile((p) => ({
                      ...p,
                      defaultTariff: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-2 py-2 rounded-lg text-sm font-semibold tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
                <button
                  type="button"
                  onClick={handleApplyDefaultTariffToAll}
                  title="Aplicar tarifa padrão a todos os meses"
                  className="px-2 py-2 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Monthly History Table WITH SELECTION CHECKBOXES */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-orange-500" />
                2. Histórico Mensal Salvo
              </h2>
              <span className="text-xs font-semibold text-orange-600 dark:text-orange-400 tabular-nums">
                · {includedCount} de {activeProfile.months.length} meses selecionados
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Marque a caixa ao lado dos meses que devem entrar no gráfico e no PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectOnlyFilledMonths}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/80 dark:border-emerald-800/60 transition-colors cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Só Preenchidos
            </button>
            <button
              type="button"
              onClick={handleFill12Months}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              12 Meses
            </button>
            <button
              type="button"
              onClick={handleAddMonth}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Mês Anterior
            </button>
            <button
              type="button"
              onClick={handleAdvanceToNextMonth}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Próximo Mês
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                <th className="w-11 px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={allMonthsSelected}
                    onChange={(e) => handleToggleAllMonths(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer align-middle"
                  />
                </th>
                <th className="text-left px-3 py-2.5">Mês / Ano</th>
                <th className="text-right px-3 py-2.5">Geração (kWh)</th>
                <th className="text-right px-3 py-2.5">Estimativa (kWh)</th>
                <th className="text-right px-3 py-2.5">Tarifa (R$/kWh)</th>
                <th className="text-center px-3 py-2.5">Desempenho</th>
                <th className="text-right px-3 py-2.5">Economia (R$)</th>
                <th className="w-20 px-2 py-2.5 text-center">PDF / Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeProfile.months.map((m, idx) => {
                const isChecked = isMonthIncluded(m);
                const isRef = m.monthKey === activeProfile.referenceMonth;
                const perf =
                  m.estimatedKwh > 0 ? (m.generationKwh / m.estimatedKwh) * 100 : 0;
                const computedEcon =
                  typeof m.economyOverride === 'number'
                    ? m.economyOverride
                    : (m.generationKwh || 0) *
                      (m.tariff || activeProfile.defaultTariff || 0);

                return (
                  <tr
                    key={`${m.monthKey}-${idx}`}
                    className={`transition-opacity ${
                      !isChecked
                        ? 'opacity-50 bg-slate-50/40 dark:bg-slate-950/20'
                        : isRef
                        ? 'bg-orange-50/50 dark:bg-orange-950/20'
                        : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) =>
                          handleUpdateMonth(idx, { included: e.target.checked })
                        }
                        className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer align-middle"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="month"
                          value={m.monthKey}
                          onChange={(e) =>
                            handleUpdateMonth(idx, { monthKey: e.target.value })
                          }
                          className="px-2 py-1 rounded-md text-xs font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                        {isRef ? (
                          <span className="text-[10px] font-bold text-orange-600 dark:text-orange-400">
                            Referência
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveProfile((p) => ({
                                ...p,
                                referenceMonth: m.monthKey,
                              }))
                            }
                            className="text-[11px] font-medium text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 transition-colors cursor-pointer"
                          >
                            usar
                          </button>
                        )}
                        {m.sourceFileName && (
                          <span
                            title={`Importado de: ${m.sourceFileName}`}
                            className="inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 text-[10px] font-semibold"
                          >
                            <FileText className="w-3 h-3" />
                            PDF
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={m.generationKwh}
                        onChange={(e) =>
                          handleUpdateMonth(idx, {
                            generationKwh: Math.max(
                              0,
                              parseFloat(e.target.value) || 0,
                            ),
                            economyOverride: null,
                          })
                        }
                        className="w-28 text-right px-2 py-1 rounded-md text-xs font-bold tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={m.estimatedKwh}
                        onChange={(e) =>
                          handleUpdateMonth(idx, {
                            estimatedKwh: Math.max(
                              0,
                              parseFloat(e.target.value) || 0,
                            ),
                          })
                        }
                        className="w-28 text-right px-2 py-1 rounded-md text-xs font-medium tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={m.tariff}
                        onChange={(e) =>
                          handleUpdateMonth(idx, {
                            tariff: Math.max(0, parseFloat(e.target.value) || 0),
                            economyOverride: null,
                          })
                        }
                        className="w-20 text-right px-2 py-1 rounded-md text-xs font-medium tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                          m.generationKwh === 0
                            ? 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                            : perf >= 95
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                            : perf >= 75
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400'
                            : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400'
                        }`}
                      >
                        {m.estimatedKwh > 0 && m.generationKwh > 0
                          ? `${fmtNum(perf, 1)}%`
                          : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                      {fmtCurrency(computedEcon)}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => triggerRowPdfUpload(m.monthKey)}
                          disabled={uploadingBills.active}
                          title={`Subir conta em PDF para ${formatMonthKeyNumeric(
                            m.monthKey,
                          )}`}
                          className="p-1.5 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                        >
                          <FileUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMonth(idx)}
                          title="Remover mês"
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-white">
                <td className="px-3 py-2.5" colSpan={2}>
                  Totais ({metrics.historyRows.length}{' '}
                  {metrics.historyRows.length === 1
                    ? 'mês selecionado'
                    : 'meses selecionados'}
                  )
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {fmtNum(metrics.historyTotalGenerationKwh, 1)} kWh
                </td>
                <td className="px-3 py-2.5" />
                <td className="px-3 py-2.5" />
                <td className="px-3 py-2.5 text-center tabular-nums text-orange-600 dark:text-orange-400">
                  {fmtNum(metrics.historyAveragePerformancePct, 1)}%
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                  {fmtCurrency(metrics.historyTotalEconomyBrl)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Section 3: Shared UCs (when enabled) */}
      {activeProfile.showAccountsBreakdownInPdf && renderSharedAccountsSection()}

      {/* Section 4: Options & Notes */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={activeProfile.showEnvironmentalImpact}
              onChange={(e) =>
                updateActiveProfile((p) => ({
                  ...p,
                  showEnvironmentalImpact: e.target.checked,
                }))
              }
              className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
            />
            Exibir equivalência ambiental (árvores plantadas, CO₂ evitado e km percorridos)
          </label>

          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:bg-orange-600 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Visualizar Relatório Pronto →
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
            Observações adicionais para o cliente (opcional)
          </label>
          <textarea
            rows={2}
            value={activeProfile.notes ?? ''}
            onChange={(e) =>
              updateActiveProfile((p) => ({ ...p, notes: e.target.value }))
            }
            placeholder="Ex.: Sistema operando dentro da média esperada para o período. Recomendamos limpeza preventiva no próximo trimestre."
            className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          />
        </div>
      </section>
    </div>
  );

  const isShowingPreviewOnScreen =
    (screenMode === 'plant' && plantSidebarTab === 'reports' && viewMode === 'preview') ||
    (screenMode === 'standalone' && viewMode === 'preview');

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Hidden File Inputs for Bulk & Row-Specific Bill PDF Upload */}
      <input
        ref={bulkPdfInputRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleProcessBillFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={rowPdfInputRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const targetMonth = rowPdfTargetMonthRef.current;
          void handleProcessBillFiles(e.target.files, targetMonth);
          e.target.value = '';
        }}
      />

      {/* Global Feedback Toast */}
      {feedback && (
        <div
          className={`print:hidden px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
              : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2027 Regulatory Transition Alert + ANEEL Tariff Routine Bar */}
      {!isShowingPreviewOnScreen && (
        <div className="print:hidden">
          {!alert2027Dismissed ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                    <AlertTriangle className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100">
                        {alert2027.headline}
                      </h3>
                      <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        · {alert2027.effectiveDateLabel}
                      </span>
                    </div>
                    <p className="text-xs text-amber-900/85 dark:text-amber-200/85 mt-0.5">
                      {alert2027.summary}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAlert2027Expanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white/80 dark:bg-slate-900/60 border border-amber-200 dark:border-amber-800 hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer"
                  >
                    {alert2027Expanded ? (
                      <>
                        Ocultar detalhes
                        <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Ver mudanças 2027
                        <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSyncAneelTariffs(false)}
                    disabled={syncingAneel}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:bg-orange-600 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${syncingAneel ? 'animate-spin' : ''}`}
                    />
                    {syncingAneel ? 'Sincronizando ANEEL...' : 'Atualizar Tarifas ANEEL'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      dismissAlert2027(alert2027.milestoneKey);
                      setAlert2027Dismissed(true);
                    }}
                    title="Dispensar este lembrete"
                    className="p-1.5 rounded-lg text-amber-700/80 dark:text-amber-300/80 hover:text-amber-950 dark:hover:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors cursor-pointer"
                    aria-label="Dispensar alerta de 2027"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {alert2027Expanded && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-amber-200/70 dark:border-amber-800/60 text-xs">
                  <div className="rounded-lg bg-white/85 dark:bg-slate-900/70 border border-amber-200/60 dark:border-amber-800/50 p-3">
                    <p className="font-bold text-slate-900 dark:text-white">
                      1. Lei 14.300 — Fio B sobe para 75%
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      Para usinas <strong>GD II</strong> (protocolo após 07/01/2023), a cobrança do Fio B sobre a energia injetada e compensada passa de <strong>60% (2026)</strong> para <strong>75% em 01/01/2027</strong>. O autoconsumo simultâneo continua isento e usinas <strong>GD I</strong> seguem isentas até 2045.
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/85 dark:bg-slate-900/70 border border-amber-200/60 dark:border-amber-800/50 p-3">
                    <p className="font-bold text-slate-900 dark:text-white">
                      2. Reforma Tributária — Entrada da CBS
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      Em <strong>01/01/2027</strong>, PIS e COFINS deixam de existir na fatura de energia e dão lugar à <strong>CBS</strong> calculada &quot;por fora&quot;. O ICMS estadual segue normalmente até 2029. O cálculo automático já adapta a fórmula tributária na virada do ano.
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/85 dark:bg-slate-900/70 border border-amber-200/60 dark:border-amber-800/50 p-3">
                    <p className="font-bold text-slate-900 dark:text-white">
                      3. Rotina Automática ANEEL
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      As tarifas base são sincronizadas com a base oficial de Dados Abertos da ANEEL.{' '}
                      {aneelSnapshot
                        ? `Última atualização: ${new Date(aneelSnapshot.syncedAt).toLocaleDateString('pt-BR')} (${aneelSnapshot.distributors.length} distribuidoras).`
                        : 'Clique em Atualizar Tarifas ANEEL para carregar.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Tarifas ANEEL automáticas
                </span>
                <span className="text-slate-400">·</span>
                <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  {aneelSnapshot
                    ? `${aneelSnapshot.distributors.length} distribuidoras · base ${aneelSnapshot.datasetUpdatedAt.split('-').reverse().join('/')}`
                    : 'Sincronizando...'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAlert2027Dismissed(false);
                    setAlert2027Expanded(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Alerta Mudanças 2027
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncAneelTariffs(false)}
                  disabled={syncingAneel}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200/80 dark:border-sky-800/60 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingAneel ? 'animate-spin' : ''}`} />
                  {syncingAneel ? 'Atualizando...' : 'Atualizar ANEEL'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* LEVEL 1: GDASH-STYLE PLANTS LIST VIEW                                 */}
      {/* ===================================================================== */}
      {screenMode === 'list' && (
        <div className="print:hidden">
          <EconomyPlantsListView
            plants={monitoredPlants}
            savedProfiles={savedProfiles}
            syncing={syncingPlants}
            lastSyncedAt={lastSyncedAt}
            onRefreshPlants={() => void handleRefreshPlants()}
            onSelectPlant={handleSelectPlantFromList}
            onStartStandaloneReport={handleStartStandaloneReport}
            onOpenSavedProfile={handleOpenSavedProfile}
          />
        </div>
      )}

      {/* ===================================================================== */}
      {/* LEVEL 2A: SELECTED PLANT WORKSPACE (GDASH SIDEBAR + DETAIL PANELS)    */}
      {/* ===================================================================== */}
      {screenMode === 'plant' && selectedPlant && (
        <div className="print:hidden space-y-4">
          {/* Top Breadcrumb Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleBackToPlantsList}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar para Usinas
              </button>

              <div className="min-w-0 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
                <span className="hidden sm:inline">Usinas</span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-bold text-slate-900 dark:text-white truncate">
                  {selectedPlant.plantName || selectedPlant.clientName}
                </span>
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <span aria-hidden="true">·</span>
                  <Cloud className="w-3 h-3" />
                  {cloudStatus === 'saving'
                    ? 'Salvando...'
                    : cloudStatus === 'saved'
                    ? 'Salvo na nuvem'
                    : 'Local'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPlantSidebarTab('reports');
                  setViewMode('preview');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                Prévia PDF
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar PDF
              </button>
            </div>
          </div>

          {/* 2-Column GDASH Workspace: Left Plant Sidebar + Main Panel */}
          <div className="flex flex-col lg:flex-row gap-4 items-start">
            {/* Left Sidebar Navigation */}
            <aside className="w-full lg:w-56 shrink-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 lg:sticky lg:top-4">
              <div className="px-2.5 py-2 mb-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
                <BrandLogo brand={selectedPlant.brand} size="sm" />
                <div className="min-w-0">
                  <span className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
                    Minha usina
                  </span>
                  <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                    {selectedPlant.plantName || selectedPlant.clientName}
                  </span>
                </div>
              </div>

              <nav
                aria-label="Menu da usina selecionada"
                className="flex lg:flex-col gap-1 overflow-x-auto"
              >
                {(
                  [
                    {
                      id: 'overview',
                      label: 'Visão Geral',
                      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
                    },
                    {
                      id: 'reports',
                      label: 'Relatórios & PDF',
                      icon: <FileText className="w-4 h-4 shrink-0" />,
                    },
                    {
                      id: 'bills',
                      label: `Faturas & UCs${activeAccounts.length > 0 ? ` (${activeAccounts.length})` : ''}`,
                      icon: <Receipt className="w-4 h-4 shrink-0" />,
                    },
                    {
                      id: 'info',
                      label: 'Informações',
                      icon: <Info className="w-4 h-4 shrink-0" />,
                    },
                  ] as const
                ).map((item) => {
                  const isActive = plantSidebarTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPlantSidebarTab(item.id);
                        if (item.id === 'reports') setViewMode('editor');
                      }}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-orange-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>

            {/* Right Main Panel */}
            <div className="flex-1 min-w-0 w-full space-y-4">
              {plantSidebarTab === 'overview' && (
                <EconomyPlantOverviewPanel
                  plant={selectedPlant}
                  profile={activeProfile}
                  aneelSnapshot={aneelSnapshot}
                  onOpenReportsTab={(preset) => {
                    setPlantSidebarTab('reports');
                    setViewMode('editor');
                    if (preset) applyReportPreset(preset);
                  }}
                  onSyncAnnualPointsToReport={handleSyncAnnualPointsFromOverview}
                  onUpdateDefaultTariff={(tariff) =>
                    updateActiveProfile((p) => ({
                      ...p,
                      defaultTariff: tariff,
                      tariffSource: 'manual',
                    }))
                  }
                  onHydratePlantLiveMetrics={handleHydratePlantLiveMetrics}
                />
              )}

              {plantSidebarTab === 'reports' && (
                <div className="space-y-4">
                  {renderReportOptionsBar()}
                  {viewMode === 'editor' && renderReportEditorContent()}
                </div>
              )}

              {plantSidebarTab === 'bills' && (
                <div className="space-y-4">
                  {renderBillDropzone()}
                  {renderSharedAccountsSection()}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setPlantSidebarTab('reports');
                        setViewMode('preview');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Ver Contas no Relatório PDF →
                    </button>
                  </div>
                </div>
              )}

              {plantSidebarTab === 'info' && (
                <EconomyPlantInfoPanel
                  plant={selectedPlant}
                  profile={activeProfile}
                  aneelSnapshot={aneelSnapshot}
                  syncingAneel={syncingAneel}
                  onSyncAneel={() => void handleSyncAneelTariffs(false)}
                  onUpdateProfile={updateActiveProfile}
                  onPullYearFromApi={() => void handlePullGenerationFromApi()}
                  pullingApi={pullingApi}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* LEVEL 2B: STANDALONE REPORT WORKSPACE (CLIENTS WITHOUT PORTAL)        */}
      {/* ===================================================================== */}
      {screenMode === 'standalone' && (
        <div className="print:hidden space-y-4">
          {/* Top Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={handleBackToPlantsList}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Voltar para Usinas
                </button>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                    {isEditingSaved
                      ? activeProfile.clientName.trim() || 'Relatório Salvo'
                      : 'Novo Relatório Avulso'}
                  </h1>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Relatório sem usina obrigatória · ideal para clientes com PDF de faturas
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSavedPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Salvos ({savedProfiles.length})
                </button>
                <button
                  type="button"
                  onClick={handleStartCleanReport}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/50 border border-orange-200/80 dark:border-orange-800/60 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Limpar
                </button>
                {isEditingSaved && (
                  <>
                    <button
                      type="button"
                      onClick={handleDuplicateClient}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Duplicar
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteClient}
                      title="Excluir relatório salvo atual"
                      className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {showSavedPicker && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="relative max-w-md">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchSavedQuery}
                    onChange={(e) => setSearchSavedQuery(e.target.value)}
                    placeholder="Filtrar relatórios salvos por cliente, UC ou mês..."
                    className="w-full pl-8 pr-8 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto">
                  {filteredSavedProfiles.map((prof) => (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => handleOpenSavedProfile(prof)}
                      className="text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-orange-400 bg-slate-50/70 dark:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                        {prof.clientName.trim() || 'Cliente sem nome'}
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {formatMonthKeyNumeric(prof.referenceMonth)} ·{' '}
                        {prof.months.filter(isMonthIncluded).length}m ativos
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {renderReportOptionsBar()}
          {viewMode === 'editor' && renderReportEditorContent()}
        </div>
      )}

      {/* ===================================================================== */}
      {/* PRINTABLE / PREVIEW REPORT SHEET (A4)                                 */}
      {/* ===================================================================== */}
      <div className={isShowingPreviewOnScreen ? 'block pb-8' : 'hidden print:block'}>
        <div className="print:hidden mb-4 flex flex-wrap items-center justify-between gap-2 max-w-[820px] mx-auto">
          <button
            type="button"
            onClick={() => setViewMode('editor')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            ← Voltar para Edição
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Dica: ao clicar em Baixar PDF, escolha &quot;Salvar como PDF&quot; com gráficos de fundo ativados.
          </span>
        </div>

        {(activeProfile.reportStyle ?? 'modern') === 'modern' ? (
          <EconomyReportModernSheet
            profile={activeProfile}
            metrics={metrics}
            companyLogo={companyLogo}
            reportSubtitle={reportSubtitle}
            reportFooterLabel={reportFooterLabel}
          />
        ) : (
          <EconomyReportSheet
            profile={activeProfile}
            metrics={metrics}
            companyLogo={companyLogo}
            reportSubtitle={reportSubtitle}
            reportFooterLabel={reportFooterLabel}
          />
        )}
      </div>
    </div>
  );
};

export default RelatorioEconomiaPage;
