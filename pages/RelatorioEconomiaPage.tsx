import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  CheckSquare,
  Cloud,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderOpen,
  Link2,
  Loader2,
  Pencil,
  Plus,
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
import { EconomyReportSheet } from '../src/modules/monitoramento/components/EconomyReportSheet';
import { fetchPlantHistoryApi } from '../src/modules/monitoramento/services/connectorApi';
import {
  AccountRole,
  ClientUtilityAccount,
  EconomyMonthEntry,
  EconomyReportProfile,
  ExtractedEconomyBill,
  MONTH_NAMES_SHORT,
  advanceProfileToNextMonth,
  applyExtractedBillToProfile,
  buildRolling12Months,
  computeReportMetrics,
  createNewProfile,
  estimateMonthlyKwhForKwp,
  extractEconomyBillFromPdf,
  formatMonthKeyNumeric,
  getAccountsForMonth,
  isMonthIncluded,
  loadEconomyProfiles,
  loadEconomyProfilesFromCloud,
  saveEconomyProfiles,
  saveEconomyProfilesToCloud,
  setAccountsForMonth,
  shiftMonthKey,
} from '../src/modules/monitoramento/services/economyReportService';
import { readCachedRealPortfolio } from '../src/modules/monitoramento/services/monitoringCache';
import { BRAND_CATALOG, SolarPlant } from '../src/modules/monitoramento/types/solar';
import type { LavagemClient, SavedOrcamento } from '../types';

interface RelatorioEconomiaPageProps {
  companyLogo?: string | null;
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

const RelatorioEconomiaPage: React.FC<RelatorioEconomiaPageProps> = ({
  companyLogo,
}) => {
  // Saved reports portfolio (stored in localStorage + Supabase cloud)
  const [savedProfiles, setSavedProfiles] = useState<EconomyReportProfile[]>(() =>
    loadEconomyProfiles().filter(hasMeaningfulProfileData),
  );

  // Always start on a clean blank report when opening the page
  const [activeProfile, setActiveProfile] = useState<EconomyReportProfile>(() =>
    createNewProfile({ clientName: '' }),
  );
  const activeProfileRef = useRef<EconomyReportProfile>(activeProfile);
  activeProfileRef.current = activeProfile;

  // Search & picker state for opening previously saved reports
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

  const monitoredPlants: SolarPlant[] = useMemo(() => {
    const cached = readCachedRealPortfolio();
    return cached?.plants ?? [];
  }, []);

  const [viewMode, setViewMode] = useState<'editor' | 'preview'>('editor');
  const [pullingApi, setPullingApi] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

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

  const updateActiveProfile = (
    updater: (prev: EconomyReportProfile) => EconomyReportProfile,
  ) => {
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
  };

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
        let appliedKey = forcedMonthKey || bill.referenceMonth || activeProfile.referenceMonth;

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
    showToast(
      'success',
      'Formulário limpo pronto para um novo relatório.',
    );
  };

  const handleOpenSavedProfile = (prof: EconomyReportProfile) => {
    activeProfileRef.current = prof;
    setActiveProfile(prof);
    setImportLogs([]);
    setShowSavedPicker(false);
    setSearchSavedQuery('');
    setViewMode('editor');
    showToast(
      'success',
      `Relatório de ${prof.clientName.trim() || 'cliente'} aberto para consulta ou atualização.`,
    );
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
    const fresh = createNewProfile({ clientName: '' });
    activeProfileRef.current = fresh;
    setActiveProfile(fresh);
    setImportLogs([]);
    showToast(
      'success',
      isEditingSaved
        ? 'Relatório excluído. Tela limpa para iniciar outro.'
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
    const plant = monitoredPlants.find(
      (pl) => pl.id === activeProfile.linkedPlantId,
    );
    if (!plant) {
      showToast('error', 'Selecione primeiro uma usina monitorada.');
      return;
    }

    setPullingApi(true);
    try {
      const refYear = metrics.referenceYear;
      const res = await fetchPlantHistoryApi({
        brand: plant.brand,
        externalPlantId: plant.id,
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
        // Auto-check row when user enters generation > 0 on a previously empty row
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

    if (activeAccounts.length > 0) {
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
      monitoredPlants.find((pl) => pl.id === activeProfile.linkedPlantId) ??
      null,
    [monitoredPlants, activeProfile.linkedPlantId],
  );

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

      {/* Top Toolbar (Hidden when printing) */}
      <div className="print:hidden bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-bold text-orange-600 dark:text-orange-400">
              <span>Monitoramento</span>
              <span className="text-gray-300 dark:text-gray-600">/</span>
              <span>Relatório de Economia</span>
              <span className="ml-1 inline-flex items-center gap-1 text-[10px] font-semibold text-gray-400 dark:text-gray-500">
                <Cloud className="w-3 h-3" />
                {cloudStatus === 'saving'
                  ? 'Salvando na nuvem...'
                  : cloudStatus === 'loading'
                  ? 'Sincronizando...'
                  : cloudStatus === 'saved'
                  ? 'Salvo na nuvem'
                  : 'Salvo localmente'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white tracking-tight mt-0.5 flex flex-wrap items-center gap-2">
              <span>Relatório de Economia</span>
              {isEditingSaved ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border border-orange-200/80 dark:border-orange-800/60">
                  Editando: {activeProfile.clientName.trim() || 'Relatório salvo'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-gray-100 dark:bg-gray-700/70 text-gray-600 dark:text-gray-300">
                  Novo relatório
                </span>
              )}
            </h1>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-gray-100 dark:bg-gray-900 p-0.5 border border-gray-200/70 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setViewMode('editor')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  viewMode === 'editor'
                    ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-white'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                Dados & Contas
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  viewMode === 'preview'
                    ? 'bg-white dark:bg-gray-700 text-orange-600 dark:text-orange-400 shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Prévia / PDF
              </button>
            </div>

            <button
              type="button"
              onClick={() => bulkPdfInputRef.current?.click()}
              disabled={uploadingBills.active}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition-colors shadow-xs whitespace-nowrap"
            >
              {uploadingBills.active ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileUp className="w-3.5 h-3.5" />
              )}
              {uploadingBills.active
                ? `Lendo ${uploadingBills.current}/${uploadingBills.total}...`
                : 'Subir Conta (PDF)'}
            </button>

            <button
              type="button"
              onClick={handleAdvanceToNextMonth}
              title="Avança para o mês seguinte mantendo todo o histórico e UCs salvas"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-700/80 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-600 transition-colors whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Próximo Mês
            </button>

            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/60 transition-colors whitespace-nowrap"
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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white bg-orange-600 hover:bg-orange-700 transition-colors shadow-sm whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar PDF
            </button>
          </div>
        </div>

        {/* Search Saved Reports + Clean New Report Controls */}
        <div className="pt-3 border-t border-gray-100 dark:border-gray-700/70 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {/* Search Input to Open Any Saved Report */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchSavedQuery}
                onFocus={() => setShowSavedPicker(true)}
                onChange={(e) => {
                  setSearchSavedQuery(e.target.value);
                  setShowSavedPicker(true);
                }}
                placeholder={
                  savedProfiles.length > 0
                    ? `Procurar relatório já feito (${savedProfiles.length} salvos) por cliente, UC ou mês...`
                    : 'Nenhum relatório salvo ainda — comece preenchendo ou subindo um PDF'
                }
                className="w-full pl-8 pr-8 py-2 rounded-xl text-xs font-semibold bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
              {searchSavedQuery && (
                <button
                  type="button"
                  onClick={() => setSearchSavedQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSavedPicker((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  showSavedPicker
                    ? 'text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 border-orange-300 dark:border-orange-700'
                    : 'text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-700/60 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-600'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {showSavedPicker
                  ? 'Ocultar Salvos'
                  : `Abrir Salvos (${savedProfiles.length})`}
              </button>

              <button
                type="button"
                onClick={handleStartCleanReport}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/50 border border-orange-200/80 dark:border-orange-800/60 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Novo em Branco
              </button>

              {isEditingSaved && (
                <>
                  <button
                    type="button"
                    onClick={handleDuplicateClient}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-700/60 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-600 transition-colors"
                  >
                    <Copy className="w-3 h-3" />
                    Duplicar
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteClient}
                    title="Excluir relatório salvo atual"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Expandable Saved Reports Search Results */}
          {showSavedPicker && (
            <div className="rounded-xl bg-gray-50/80 dark:bg-gray-900/50 border border-gray-200/80 dark:border-gray-700/80 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                  {filteredSavedProfiles.length === 0
                    ? 'Nenhum relatório encontrado para esta busca.'
                    : `Selecione um relatório salvo para abrir (${filteredSavedProfiles.length}):`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowSavedPicker(false)}
                  className="text-[10.5px] font-bold text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 inline-flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  Fechar
                </button>
              </div>

              {filteredSavedProfiles.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto custom-scrollbar pr-0.5">
                  {filteredSavedProfiles.map((prof) => {
                    const isSelected = prof.id === activeProfile.id;
                    const activeMonthsCount = prof.months.filter(isMonthIncluded).length;
                    const ucCount = getAccountsForMonth(prof).length;

                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => handleOpenSavedProfile(prof)}
                        className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-orange-50/80 dark:bg-orange-950/40 border-orange-400 dark:border-orange-500 shadow-xs'
                            : 'bg-white dark:bg-gray-800 border-gray-200/80 dark:border-gray-700/70 hover:border-orange-300 dark:hover:border-orange-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-gray-900 dark:text-white truncate">
                            {prof.clientName.trim() || 'Cliente sem nome'}
                          </span>
                          {prof.linkedBrand && (
                            <BrandLogo brand={prof.linkedBrand} size="xs" />
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] font-semibold text-gray-500 dark:text-gray-400 mt-1 tabular-nums">
                          <span className="text-orange-600 dark:text-orange-400 font-bold">
                            {formatMonthKeyNumeric(prof.referenceMonth)}
                          </span>
                          <span>·</span>
                          <span>{activeMonthsCount}m ativos</span>
                          {ucCount > 0 && (
                            <>
                              <span>·</span>
                              <span>
                                {ucCount} UC{ucCount > 1 ? 's' : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Feedback Toast */}
        {feedback && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
            }`}
          >
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* TAB 1: EDITOR FORM */}
      {viewMode === 'editor' && (
        <div className="print:hidden space-y-5">
          {/* Live KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 px-4 py-3">
              <span className="text-[10.5px] font-bold text-gray-400 block">
                Economia ({metrics.referenceMonthLabel})
              </span>
              <span className="text-lg font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                {fmtCurrency(metrics.currentMonth.economyBrl)}
              </span>
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 px-4 py-3">
              <span className="text-[10.5px] font-bold text-gray-400 block">
                Geração / Desempenho
              </span>
              <span className="text-lg font-black tabular-nums text-gray-900 dark:text-white">
                {fmtNum(metrics.currentMonth.generationKwh, 1)} kWh{' '}
                <span className="text-xs font-bold text-orange-600 dark:text-orange-400">
                  ({fmtNum(metrics.currentMonth.performancePct, 1)}%)
                </span>
              </span>
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 px-4 py-3">
              <span className="text-[10.5px] font-bold text-gray-400 block">
                Acumulado {metrics.referenceYear} ({metrics.historyRows.length}m)
              </span>
              <span className="text-lg font-black tabular-nums text-gray-900 dark:text-white">
                {fmtCurrency(metrics.yearTotalEconomyBrl)}
              </span>
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 px-4 py-3">
              <span className="text-[10.5px] font-bold text-gray-400 block">
                Usina Vinculada
              </span>
              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                {linkedPlantObj ? (
                  <>
                    <BrandLogo brand={linkedPlantObj.brand} size="xs" />
                    <span className="text-sm font-black text-gray-900 dark:text-white truncate">
                      {linkedPlantObj.plantName || linkedPlantObj.clientName}
                    </span>
                  </>
                ) : (
                  <span className="text-sm font-bold text-gray-400">
                    Manual / PDF (sem vínculo)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Section 0: Direct Utility Bill PDF Dropzone */}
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
            className={`rounded-2xl border-2 border-dashed p-5 transition-all ${
              isDraggingPdf
                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                : 'border-indigo-200 dark:border-indigo-800/70 bg-gradient-to-r from-indigo-50/50 via-white to-orange-50/40 dark:from-indigo-950/20 dark:via-gray-800 dark:to-gray-800'
            }`}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  {uploadingBills.active ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <FileUp className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-gray-900 dark:text-white">
                    Subir Conta(s) de Energia em PDF
                  </h2>
                  <p className="text-xs font-medium text-gray-600 dark:text-gray-300 mt-0.5 leading-relaxed">
                    {uploadingBills.active ? (
                      <span className="text-indigo-700 dark:text-indigo-300 font-bold">
                        Lendo fatura {uploadingBills.current} de{' '}
                        {uploadingBills.total}: {uploadingBills.currentFileName}...
                      </span>
                    ) : (
                      <>
                        Arraste ou selecione <strong>1 ou vários PDFs</strong>{' '}
                        (vários meses ou várias UCs do mesmo cliente). O sistema
                        extrai automaticamente mês, UC, geração/injetada,
                        compensada, tarifa, saldo de créditos e já marca o mês na
                        análise.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => bulkPdfInputRef.current?.click()}
                disabled={uploadingBills.active}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition-colors shadow-sm whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" />
                {uploadingBills.active
                  ? 'Extraindo dados...'
                  : 'Selecionar PDF(s)'}
              </button>
            </div>

            {/* Extracted Bills Summary Log */}
            {importLogs.length > 0 && (
              <div className="mt-4 pt-3 border-t border-indigo-200/60 dark:border-indigo-800/50 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-gray-700 dark:text-gray-300">
                    Contas importadas nesta sessão ({importLogs.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setImportLogs([])}
                    className="inline-flex items-center gap-1 text-[10.5px] font-bold text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    <X className="w-3 h-3" />
                    Limpar aviso
                  </button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {importLogs.map((log) => (
                    <div
                      key={log.id}
                      className={`rounded-xl px-3 py-2 text-[11px] border flex items-start justify-between gap-2 ${
                        log.ok
                          ? 'bg-white/90 dark:bg-gray-900/70 border-emerald-200/80 dark:border-emerald-800/50'
                          : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-bold text-gray-900 dark:text-white">
                          <FileText
                            className={`w-3.5 h-3.5 shrink-0 ${
                              log.ok ? 'text-emerald-600' : 'text-red-500'
                            }`}
                          />
                          <span className="truncate">{log.fileName}</span>
                          {log.ok && log.monthKey && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-black tabular-nums">
                              {formatMonthKeyNumeric(log.monthKey)}
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">
                          {log.ok && log.bill
                            ? log.bill.summary
                            : log.error}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Section 1: Link Client + Monitored Plant */}
          <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-orange-500" />
                1. Vínculo Cliente & Usina Monitorada
              </h2>
              <button
                type="button"
                onClick={handleAutoEstimateMonths}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/60 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Gerar Estimativa Mensal ({fmtNum(activeProfile.installedKwp, 1)} kWp)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Select Registered Client from Orner */}
              <div className="sm:col-span-2">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
                  <Users className="w-3.5 h-3.5 text-gray-400" />
                  Vincular a um Cliente cadastrado (opcional)
                </label>
                <select
                  value={activeProfile.linkedClientId ?? ''}
                  onChange={(e) => handleSelectDirectoryClient(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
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

              {/* Editable Display Name on PDF */}
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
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
                  className="w-full px-3 py-2 rounded-xl text-sm font-semibold bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              {/* Link Monitored Plant */}
              <div className="sm:col-span-2">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
                  <Zap className="w-3.5 h-3.5 text-orange-500" />
                  Usina Monitorada vinculada
                </label>
                <div className="flex gap-2">
                  <select
                    value={activeProfile.linkedPlantId ?? ''}
                    onChange={(e) => handleSelectMonitoredPlant(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs font-semibold bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  >
                    <option value="">
                      {monitoredPlants.length > 0
                        ? '— Sem vínculo com portal (manual/PDF) —'
                        : '— Abra "Minhas Usinas" para listar usinas —'}
                    </option>
                    {monitoredPlants.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        [{BRAND_CATALOG[pl.brand]?.name ?? pl.brand}]{' '}
                        {pl.plantName || pl.clientName} (
                        {fmtNum(pl.installedKwp, 1)} kWp)
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => void handlePullGenerationFromApi()}
                    disabled={!activeProfile.linkedPlantId || pullingApi}
                    title="Importar geração mensal desta usina direto da API do fabricante"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-gray-900 dark:bg-orange-600 hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${pullingApi ? 'animate-spin' : ''}`}
                    />
                    {pullingApi
                      ? 'Buscando...'
                      : `Puxar ${metrics.referenceYear}`}
                  </button>
                </div>
              </div>

              {/* Reference Month */}
              <div>
                <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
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
                  className="w-full px-3 py-2 rounded-xl text-sm font-semibold tabular-nums bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              {/* Power & Default Tariff */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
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
                        installedKwp: Math.max(
                          0,
                          parseFloat(e.target.value) || 0,
                        ),
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-xl text-sm font-semibold tabular-nums bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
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
                          defaultTariff: Math.max(
                            0,
                            parseFloat(e.target.value) || 0,
                          ),
                        }))
                      }
                      className="w-full px-2 py-2 rounded-xl text-sm font-semibold tabular-nums bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    />
                    <button
                      type="button"
                      onClick={handleApplyDefaultTariffToAll}
                      title="Aplicar tarifa padrão a todos os meses"
                      className="px-2 py-2 rounded-xl text-[10px] font-bold bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 transition-colors"
                    >
                      OK
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Monthly Bills / 12-Month History Table WITH SELECTION CHECKBOXES */}
          <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-orange-500" />
                    2. Histórico Mensal Salvo
                  </h2>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 tabular-nums">
                    {includedCount} de {activeProfile.months.length} na análise
                  </span>
                </div>
                <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 mt-0.5">
                  Marque a caixa ao lado dos meses que devem entrar no gráfico e
                  no PDF. Meses desmarcados ficam salvos, mas não poluem a
                  análise.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectOnlyFilledMonths}
                  title="Marca automaticamente apenas meses com geração maior que zero"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/80 dark:border-emerald-800/60 transition-colors"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Só Preenchidos
                </button>
                <button
                  type="button"
                  onClick={handleFill12Months}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Preencher 12 Meses
                </button>
                <button
                  type="button"
                  onClick={handleAddMonth}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Mês Anterior
                </button>
                <button
                  type="button"
                  onClick={handleAdvanceToNextMonth}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold text-white bg-orange-600 hover:bg-orange-700 transition-colors"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Próximo Mês
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-gray-200/80 dark:border-gray-700/80">
              <table className="w-full text-xs border-collapse min-w-[760px]">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-900/60 border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 font-bold">
                    <th className="w-11 px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allMonthsSelected}
                        onChange={(e) => handleToggleAllMonths(e.target.checked)}
                        title={
                          allMonthsSelected
                            ? 'Desmarcar todos os meses'
                            : 'Selecionar todos os meses'
                        }
                        className="w-4 h-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer align-middle"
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
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60">
                  {activeProfile.months.map((m, idx) => {
                    const isChecked = isMonthIncluded(m);
                    const isRef = m.monthKey === activeProfile.referenceMonth;
                    const perf =
                      m.estimatedKwh > 0
                        ? (m.generationKwh / m.estimatedKwh) * 100
                        : 0;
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
                            ? 'opacity-50 bg-gray-50/40 dark:bg-gray-900/20'
                            : isRef
                            ? 'bg-orange-50/50 dark:bg-orange-950/20'
                            : 'hover:bg-gray-50/60 dark:hover:bg-gray-700/30'
                        }`}
                      >
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) =>
                              handleUpdateMonth(idx, {
                                included: e.target.checked,
                              })
                            }
                            title={
                              isChecked
                                ? 'Incluído no relatório (desmarque para ocultar da análise)'
                                : 'Excluído do relatório (marque para incluir na análise)'
                            }
                            className="w-4 h-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer align-middle"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="month"
                              value={m.monthKey}
                              onChange={(e) =>
                                handleUpdateMonth(idx, {
                                  monthKey: e.target.value,
                                })
                              }
                              className="px-2 py-1 rounded-lg text-xs font-bold tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white"
                            />
                            {isRef ? (
                              <span className="text-[9.5px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900/60 dark:text-orange-300">
                                Atual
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
                                title="Definir este mês como referência do relatório"
                                className="text-[10px] font-semibold text-gray-400 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
                              >
                                ver
                              </button>
                            )}
                            {m.sourceFileName && (
                              <span
                                title={`Importado de: ${m.sourceFileName}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[9.5px] font-bold"
                              >
                                <FileText className="w-2.5 h-2.5" />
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
                            className="w-28 text-right px-2 py-1 rounded-lg text-xs font-bold tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white"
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
                            className="w-28 text-right px-2 py-1 rounded-lg text-xs font-semibold tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"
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
                                tariff: Math.max(
                                  0,
                                  parseFloat(e.target.value) || 0,
                                ),
                                economyOverride: null,
                              })
                            }
                            className="w-20 text-right px-2 py-1 rounded-lg text-xs font-semibold tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"
                          />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                              m.generationKwh === 0
                                ? 'bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500'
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
                        <td className="px-3 py-2 text-right font-black tabular-nums text-gray-900 dark:text-white">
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
                              className="p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors"
                            >
                              <FileUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveMonth(idx)}
                              title="Remover mês"
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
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
                  <tr className="bg-gray-50 dark:bg-gray-900/60 border-t border-gray-200 dark:border-gray-700 font-black text-gray-900 dark:text-white">
                    <td className="px-3 py-2.5" colSpan={2}>
                      Totais ({metrics.historyRows.length}{' '}
                      {metrics.historyRows.length === 1
                        ? 'mês selecionado'
                        : 'meses selecionados'}{' '}
                      na análise)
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

          {/* Section 3: Shared UCs / Multiple Accounts (Per-Month Snapshot) */}
          <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-orange-500" />
                  3. Contas / UCs Compartilhadas — {metrics.referenceMonthLabel}
                </h2>
                <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 mt-0.5">
                  Suba os PDFs das contas (geradora e beneficiárias) para
                  preencher automaticamente, ou ajuste manualmente abaixo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={activeProfile.showAccountsBreakdownInPdf}
                    onChange={(e) =>
                      updateActiveProfile((p) => ({
                        ...p,
                        showAccountsBreakdownInPdf: e.target.checked,
                      }))
                    }
                    className="rounded border-gray-300 text-orange-600 focus:ring-orange-500"
                  />
                  Mostrar no PDF
                </label>
                <button
                  type="button"
                  onClick={() => triggerRowPdfUpload(activeProfile.referenceMonth)}
                  disabled={uploadingBills.active}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/60 transition-colors"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Importar PDF de UC
                </button>
                <button
                  type="button"
                  onClick={handleAddAccount}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold text-white bg-orange-600 hover:bg-orange-700 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Manual
                </button>
              </div>
            </div>

            {activeAccounts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/20 py-6 px-4 text-center">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  Nenhuma UC cadastrada para{' '}
                  <strong className="text-gray-800 dark:text-gray-200">
                    {metrics.referenceMonthLabel}
                  </strong>
                  . Clique em{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">
                    Importar PDF de UC
                  </strong>{' '}
                  para subir a conta de energia automaticamente.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-200/80 dark:border-gray-700/80">
                <table className="w-full text-xs border-collapse min-w-[880px]">
                  <thead>
                    <tr className="bg-gray-50 dark:bg-gray-900/60 border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 font-bold">
                      <th className="text-left px-3 py-2.5">Unidade / Apelido</th>
                      <th className="text-left px-2 py-2.5">Nº da UC</th>
                      <th className="text-center px-2 py-2.5">Tipo</th>
                      <th className="text-right px-2 py-2.5">Rateio %</th>
                      <th className="text-right px-2 py-2.5">Tarifa R$</th>
                      <th className="text-right px-2 py-2.5">Consumo kWh</th>
                      <th className="text-right px-2 py-2.5">Compens. kWh</th>
                      <th className="text-right px-2 py-2.5">Saldo Créd. kWh</th>
                      <th className="text-right px-2 py-2.5">Fatura Paga R$</th>
                      <th className="text-right px-3 py-2.5">Economia R$</th>
                      <th className="w-9 px-2 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60">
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
                                handleUpdateAccount(acc.id, {
                                  name: e.target.value,
                                })
                              }
                              placeholder="Ex.: Filial Centro"
                              className="w-40 px-2 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white"
                            />
                            {acc.sourceFileName && (
                              <span className="block text-[9.5px] text-indigo-600 dark:text-indigo-400 truncate max-w-[160px] mt-0.5">
                                PDF: {acc.sourceFileName}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              value={acc.ucNumber}
                              onChange={(e) =>
                                handleUpdateAccount(acc.id, {
                                  ucNumber: e.target.value,
                                })
                              }
                              placeholder="00012345"
                              className="w-24 px-2 py-1 rounded-lg text-xs font-mono bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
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
                              className="px-2 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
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
                                  sharePct: Math.max(
                                    0,
                                    parseFloat(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-16 text-right px-2 py-1 rounded-lg text-xs tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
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
                                  tariff: Math.max(
                                    0,
                                    parseFloat(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-16 text-right px-2 py-1 rounded-lg text-xs tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
                            />
                          </td>
                          <td className="px-2 py-2 text-right">
                            <input
                              type="number"
                              min="0"
                              value={acc.consumedKwh}
                              onChange={(e) =>
                                handleUpdateAccount(acc.id, {
                                  consumedKwh: Math.max(
                                    0,
                                    parseFloat(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-20 text-right px-2 py-1 rounded-lg text-xs tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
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
                              className="w-20 text-right px-2 py-1 rounded-lg text-xs font-bold tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-emerald-700 dark:text-emerald-400"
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
                              className="w-20 text-right px-2 py-1 rounded-lg text-xs tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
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
                                  billPaidBrl: Math.max(
                                    0,
                                    parseFloat(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-20 text-right px-2 py-1 rounded-lg text-xs tabular-nums bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-black tabular-nums text-gray-900 dark:text-white">
                            {fmtCurrency(ucEcon)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveAccount(acc.id)}
                              title="Remover conta"
                              className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-orange-50/60 dark:bg-orange-950/20 border-t border-orange-200/70 dark:border-orange-900/40 font-black text-gray-900 dark:text-white">
                      <td className="px-3 py-2.5" colSpan={5}>
                        Total Consolidado ({metrics.accountsSummary.count}{' '}
                        {metrics.accountsSummary.count === 1
                          ? 'conta'
                          : 'contas'}
                        )
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {fmtNum(metrics.accountsSummary.totalConsumedKwh, 0)} kWh
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                        {fmtNum(metrics.accountsSummary.totalCompensatedKwh, 0)}{' '}
                        kWh
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {fmtNum(
                          metrics.accountsSummary.totalCreditBalanceKwh,
                          0,
                        )}{' '}
                        kWh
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

          {/* Section 4: Options & Notes */}
          <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200/80 dark:border-gray-700/80 p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={activeProfile.showEnvironmentalImpact}
                  onChange={(e) =>
                    updateActiveProfile((p) => ({
                      ...p,
                      showEnvironmentalImpact: e.target.checked,
                    }))
                  }
                  className="rounded border-gray-300 text-orange-600 focus:ring-orange-500"
                />
                Exibir equivalência ambiental (árvores plantadas, CO₂ evitado e km percorridos)
              </label>

              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white bg-gray-900 dark:bg-orange-600 hover:opacity-90 transition-opacity"
              >
                <Eye className="w-3.5 h-3.5" />
                Visualizar Relatório Pronto →
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">
                Observações adicionais para o cliente (opcional)
              </label>
              <textarea
                rows={2}
                value={activeProfile.notes ?? ''}
                onChange={(e) =>
                  updateActiveProfile((p) => ({ ...p, notes: e.target.value }))
                }
                placeholder="Ex.: Sistema operando dentro da média esperada para o período. Recomendamos limpeza preventiva no próximo trimestre."
                className="w-full px-3 py-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
          </section>
        </div>
      )}

      {/* TAB 2 / PRINTABLE REPORT SHEET */}
      <div className={viewMode === 'preview' ? 'block pb-8' : 'hidden print:block'}>
        <div className="print:hidden mb-4 flex items-center justify-between max-w-[820px] mx-auto">
          <button
            type="button"
            onClick={() => setViewMode('editor')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            ← Voltar para Edição
          </button>
          <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
            Dica: ao clicar em Baixar PDF, escolha &quot;Salvar como PDF&quot; com gráficos de fundo ativados.
          </span>
        </div>

        <EconomyReportSheet
          profile={activeProfile}
          metrics={metrics}
          companyLogo={companyLogo}
        />
      </div>
    </div>
  );
};

export default RelatorioEconomiaPage;
