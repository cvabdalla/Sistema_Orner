import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  OrcamentoVariant,
  Page,
  SavedOrcamento,
  UnifiedPricingBridge,
  UnifiedPricingControlHandle,
  UnifiedPricingSnapshot,
  User,
} from '../types';
import { dataService } from '../services/dataService';
import { createSafeStage1DataProvider } from '../services/solarV2Stage1Provider';
import NovoOrcamentoPage from './NovoOrcamentoPage';
import {
  NovoOrcamentoModulo,
  formatBRL,
  type ActiveTab,
  type NovoOrcamentoModuloControlHandle,
  type OrnerOrcamento,
  type OrnerUser,
  type QuoteFormState,
  type SolarCalculationResult,
} from '../src/modules/novo-orcamento';

interface OrcamentoSolarV2PageProps {
  currentUser: User;
  setCurrentPage: (page: Page) => void;
  orcamentoToEdit?: SavedOrcamento | null;
  clearEditingOrcamento?: () => void;
  isReadOnly?: boolean;
}

interface UnifiedOrcamentoExtras {
  unifiedPricingVariants?: OrcamentoVariant[];
  unifiedActiveVariantId?: string;
  unifiedSolarByVariant?: Record<string, QuoteFormState>;
  unifiedValidatedVariants?: Record<string, boolean>;
}

type UnifiedSavedOrcamento = OrnerOrcamento & UnifiedOrcamentoExtras;

function cloneSolarState(state: QuoteFormState): QuoteFormState {
  try {
    return JSON.parse(JSON.stringify(state)) as QuoteFormState;
  } catch {
    return { ...state };
  }
}

function extractSolarV2InitialData(orcamento?: SavedOrcamento | null): {
  initialSolarBudget: Partial<OrnerOrcamento> | undefined;
  solarByVariant: Record<string, QuoteFormState>;
  validatedVariants: Record<string, boolean>;
  activeVariantId: string;
} {
  if (!orcamento) {
    return {
      initialSolarBudget: undefined,
      solarByVariant: {},
      validatedVariants: {},
      activeVariantId: '1',
    };
  }

  const variants = Array.isArray(orcamento.variants) ? orcamento.variants : [];
  const meta = orcamento.formState?.solarV2 || {};
  const principalVariant =
    variants.find((v) => v.id === meta.activeVariantId) ||
    variants.find((v) => v.isPrincipal) ||
    variants[0];
  const activeVariantId = principalVariant?.id || meta.activeVariantId || '1';

  const solarByVariant: Record<string, QuoteFormState> = {};
  const validatedVariants: Record<string, boolean> = {};

  variants.forEach((v) => {
    const embeddedSolar = v.formState?.solarV2FormState as QuoteFormState | undefined;
    if (embeddedSolar) {
      solarByVariant[v.id] = cloneSolarState(embeddedSolar);
    }
    if (typeof v.formState?.solarV2Validated === 'boolean') {
      validatedVariants[v.id] = v.formState.solarV2Validated;
    } else if (Number(v.calculated?.precoVendaFinal || 0) > 0) {
      validatedVariants[v.id] = true;
    }
  });

  const activeSolar =
    solarByVariant[activeVariantId] ||
    (orcamento.formState?.solarV2FormState as QuoteFormState | undefined);

  const initialSolarBudget: Partial<OrnerOrcamento> | undefined = activeSolar
    ? {
        id: String(orcamento.id),
        code: orcamento.code || activeSolar.code || meta.quoteCode || `ORC-${orcamento.id}`,
        status: orcamento.status,
        formState: cloneSolarState(activeSolar),
      }
    : undefined;

  return {
    initialSolarBudget,
    solarByVariant,
    validatedVariants,
    activeVariantId,
  };
}

const OrcamentoSolarV2Page: React.FC<OrcamentoSolarV2PageProps> = ({
  currentUser,
  setCurrentPage,
  orcamentoToEdit = null,
  clearEditingOrcamento,
  isReadOnly: isReadOnlyProp = false,
}) => {
  const isReadOnly = Boolean(
    isReadOnlyProp ||
      orcamentoToEdit?.status === 'Aprovado' ||
      orcamentoToEdit?.status === 'Finalizado',
  );

  const initialHydration = useMemo(
    () => extractSolarV2InitialData(orcamentoToEdit),
    [orcamentoToEdit],
  );

  const pricingControlRef = useRef<UnifiedPricingControlHandle | null>(null);
  const solarControlRef = useRef<NovoOrcamentoModuloControlHandle | null>(null);
  const persistedOrcamentoIdRef = useRef<number | null>(
    orcamentoToEdit ? Number(orcamentoToEdit.id) : null,
  );

  // Mapa de estado solar (dimensionamento + equipamentos + financeiro) por opção (variant.id)
  const solarByVariantRef = useRef<Record<string, QuoteFormState>>({
    ...initialHydration.solarByVariant,
  });
  const prevVariantIdRef = useRef<string>(initialHydration.activeVariantId || '1');

  // Guardas para sincronização bidirecional sem loop
  const lastClientFromPricingRef = useRef<string>(
    String(
      initialHydration.initialSolarBudget?.formState?.client?.name ||
        orcamentoToEdit?.formState?.nomeCliente ||
        '',
    ),
  );
  const lastClientFromSolarRef = useRef<string>(
    String(
      initialHydration.initialSolarBudget?.formState?.client?.name ||
        orcamentoToEdit?.formState?.nomeCliente ||
        '',
    ),
  );
  const lastSyncedModuleCountRef = useRef<number | null>(null);
  const isSwitchingVariantRef = useRef<boolean>(false);

  const [pricingSnapshot, setPricingSnapshot] = useState<UnifiedPricingSnapshot>(() => {
    if (orcamentoToEdit?.variants && orcamentoToEdit.variants.length > 0) {
      const targetId = initialHydration.activeVariantId || orcamentoToEdit.variants[0].id;
      const target =
        orcamentoToEdit.variants.find((v) => v.id === targetId) ||
        orcamentoToEdit.variants[0];
      return {
        variants: orcamentoToEdit.variants,
        activeVariantId: target.id,
        activeFormState: target.formState || {},
        activeCalculated: target.calculated || {},
      };
    }
    return {
      variants: [
        {
          id: '1',
          name: 'Opção 1',
          isPrincipal: true,
          formState: {},
          calculated: {},
        },
      ],
      activeVariantId: '1',
      activeFormState: {},
      activeCalculated: {},
    };
  });

  // Controla se a formação de preço já foi validada em cada opção (só exibe Valor Financeiro após validação)
  const [validatedVariants, setValidatedVariants] = useState<Record<string, boolean>>(
    () => ({ ...initialHydration.validatedVariants }),
  );

  useEffect(() => {
    persistedOrcamentoIdRef.current = orcamentoToEdit ? Number(orcamentoToEdit.id) : null;
    solarByVariantRef.current = { ...initialHydration.solarByVariant };
    prevVariantIdRef.current = initialHydration.activeVariantId || '1';
    setValidatedVariants({ ...initialHydration.validatedVariants });
  }, [orcamentoToEdit, initialHydration]);

  // Controles de renomear / excluir opção diretamente na barra superior
  const [renamingVariantId, setRenamingVariantId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [confirmDeleteVariantId, setConfirmDeleteVariantId] = useState<string | null>(null);
  const [optionFeedback, setOptionFeedback] = useState<string | null>(null);

  const moduleUser: OrnerUser = useMemo(
    () => ({
      id: String(currentUser.id),
      name: currentUser.name,
      profileId: currentUser.profileId,
      phone: currentUser.whatsapp || '',
      email: currentUser.email,
    }),
    [currentUser.id, currentUser.name, currentUser.profileId, currentUser.whatsapp, currentUser.email],
  );

  const safeDataProvider = useMemo(
    () => createSafeStage1DataProvider(String(currentUser.id)),
    [currentUser.id],
  );

  const showBriefFeedback = useCallback((msg: string) => {
    setOptionFeedback(msg);
    window.setTimeout(() => {
      setOptionFeedback((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Preço final calculado na etapa Formação de preço
  const activePricingFinalPrice = useMemo(() => {
    const calc = pricingSnapshot.activeCalculated || {};
    const withDiscount = Number(calc.valorFinalSistema || 0);
    const baseSale = Number(calc.precoVendaFinal || 0);
    const chosen = withDiscount > 0 ? withDiscount : baseSale;
    return chosen > 0 ? chosen : undefined;
  }, [pricingSnapshot.activeCalculated]);

  const isActivePricingValidated = Boolean(validatedVariants[pricingSnapshot.activeVariantId]);

  const activeVariant = useMemo(() => {
    return (
      pricingSnapshot.variants.find((v) => v.id === pricingSnapshot.activeVariantId) ||
      pricingSnapshot.variants[0]
    );
  }, [pricingSnapshot.variants, pricingSnapshot.activeVariantId]);

  const pricingClientName = String(pricingSnapshot.activeFormState?.nomeCliente || '');

  const handleValidateActivePricing = useCallback(
    (advanceToFinancial = false) => {
      const activeId = pricingSnapshot.activeVariantId || '1';
      setValidatedVariants((prev) => ({ ...prev, [activeId]: true }));
      if (advanceToFinancial) {
        solarControlRef.current?.setActiveTab('financeiro');
      }
    },
    [pricingSnapshot.activeVariantId],
  );

  // Callback recebido da aba Formação de preço
  const handlePricingStateChange = useCallback((snapshot: UnifiedPricingSnapshot) => {
    setPricingSnapshot(snapshot);
    prevVariantIdRef.current = snapshot.activeVariantId;
    const nextName = String(snapshot.activeFormState?.nomeCliente || '');
    if (nextName.trim()) {
      if (nextName !== lastClientFromPricingRef.current) {
        lastClientFromPricingRef.current = nextName;
        lastClientFromSolarRef.current = nextName;
      }
    } else {
      const solarName = (solarByVariantRef.current[snapshot.activeVariantId]?.client?.name || '').trim();
      if (solarName && pricingControlRef.current) {
        lastClientFromPricingRef.current = solarName;
        lastClientFromSolarRef.current = solarName;
        pricingControlRef.current.patchActiveFormState({ nomeCliente: solarName });
      }
    }
  }, []);

  // Callback recebido das abas solares
  const handleSolarStateChange = useCallback(
    ({
      formState: solarFs,
      result: solarResult,
    }: {
      formState: QuoteFormState;
      result: SolarCalculationResult;
      activeTab: ActiveTab;
    }) => {
      if (isReadOnly) return;

      const currentVariantId = prevVariantIdRef.current || '1';
      solarByVariantRef.current[currentVariantId] = cloneSolarState(solarFs);

      if (isSwitchingVariantRef.current) return;

      const patch: Record<string, any> = {};

      const solarClientName = (solarFs.client?.name || '').trim();
      if (
        solarClientName &&
        pricingControlRef.current &&
        solarClientName !== lastClientFromSolarRef.current &&
        solarClientName !== lastClientFromPricingRef.current.trim()
      ) {
        lastClientFromSolarRef.current = solarClientName;
        lastClientFromPricingRef.current = solarClientName;
        patch.nomeCliente = solarClientName;
      }

      const moduleCount = Number(solarResult?.moduleCount || 0);
      if (
        moduleCount > 0 &&
        lastSyncedModuleCountRef.current !== null &&
        moduleCount !== lastSyncedModuleCountRef.current
      ) {
        patch.terceiroInstalacaoQtd = moduleCount;
      }
      if (moduleCount > 0) {
        lastSyncedModuleCountRef.current = moduleCount;
      }

      if (Object.keys(patch).length > 0) {
        pricingControlRef.current?.patchActiveFormState(patch);
      }
    },
    [isReadOnly],
  );

  const handleSelectVariant = useCallback((nextId: string) => {
    const currentId = prevVariantIdRef.current;
    if (nextId === currentId) return;

    setRenamingVariantId(null);
    setConfirmDeleteVariantId(null);

    const currentSolar = solarControlRef.current?.getFormState();
    if (currentSolar && currentId) {
      solarByVariantRef.current[currentId] = cloneSolarState(currentSolar);
    }

    isSwitchingVariantRef.current = true;
    prevVariantIdRef.current = nextId;
    pricingControlRef.current?.selectVariant(nextId);

    const targetSolar = solarByVariantRef.current[nextId];
    if (targetSolar) {
      solarControlRef.current?.setFormState(cloneSolarState(targetSolar));
    } else if (currentSolar) {
      const cloned = cloneSolarState(currentSolar);
      solarByVariantRef.current[nextId] = cloned;
      solarControlRef.current?.setFormState(cloned);
    }

    window.setTimeout(() => {
      isSwitchingVariantRef.current = false;
    }, 80);
  }, []);

  const handleAddVariant = useCallback(() => {
    if (isReadOnly) return;
    setRenamingVariantId(null);
    setConfirmDeleteVariantId(null);

    const currentId = prevVariantIdRef.current;
    const currentSolar = solarControlRef.current?.getFormState();
    if (currentSolar && currentId) {
      solarByVariantRef.current[currentId] = cloneSolarState(currentSolar);
    }

    isSwitchingVariantRef.current = true;
    const newId = pricingControlRef.current?.addVariant();
    if (newId) {
      prevVariantIdRef.current = newId;
      setValidatedVariants((prev) => ({
        ...prev,
        [newId]: Boolean(prev[currentId]),
      }));
      if (currentSolar) {
        const cloned = cloneSolarState(currentSolar);
        solarByVariantRef.current[newId] = cloned;
        solarControlRef.current?.setFormState(cloned);
      }
    }

    window.setTimeout(() => {
      isSwitchingVariantRef.current = false;
    }, 80);
  }, [isReadOnly]);

  const handleSetPrincipal = useCallback(
    (id: string) => {
      if (isReadOnly) return;
      setConfirmDeleteVariantId(null);
      pricingControlRef.current?.setPrincipal(id);
    },
    [isReadOnly],
  );

  const handleStartRename = useCallback(
    (variant: OrcamentoVariant) => {
      if (isReadOnly) return;
      setConfirmDeleteVariantId(null);
      setRenamingVariantId(variant.id);
      setRenameDraft(variant.name);
    },
    [isReadOnly],
  );

  const handleConfirmRename = useCallback(() => {
    if (!renamingVariantId) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingVariantId(null);
      return;
    }
    const snap = pricingControlRef.current?.getSnapshot();
    if (snap) {
      const updated = snap.variants.map((v) =>
        v.id === renamingVariantId ? { ...v, name: trimmed } : v,
      );
      pricingControlRef.current?.loadVariants(updated, snap.activeVariantId);
    }
    setRenamingVariantId(null);
  }, [renamingVariantId, renameDraft]);

  const handleDeleteVariant = useCallback(
    (id: string) => {
      if (isReadOnly) return;
      const snap = pricingControlRef.current?.getSnapshot();
      if (!snap) return;
      if (snap.variants.length <= 1) {
        showBriefFeedback('É necessário manter pelo menos uma opção.');
        setConfirmDeleteVariantId(null);
        return;
      }

      const remaining = snap.variants.filter((v) => v.id !== id);
      if (!remaining.some((v) => v.isPrincipal) && remaining[0]) {
        remaining[0] = { ...remaining[0], isPrincipal: true };
      }
      const nextActiveId =
        snap.activeVariantId === id ? remaining[0].id : snap.activeVariantId;

      delete solarByVariantRef.current[id];
      setValidatedVariants((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      isSwitchingVariantRef.current = true;
      prevVariantIdRef.current = nextActiveId;
      pricingControlRef.current?.loadVariants(remaining, nextActiveId);

      const targetSolar = solarByVariantRef.current[nextActiveId];
      if (targetSolar) {
        solarControlRef.current?.setFormState(cloneSolarState(targetSolar));
      }

      setConfirmDeleteVariantId(null);
      window.setTimeout(() => {
        isSwitchingVariantRef.current = false;
      }, 80);
    },
    [isReadOnly, showBriefFeedback],
  );

  const handleBeforeSave = useCallback(
    (payload: OrnerOrcamento): OrnerOrcamento => {
      const snap = pricingControlRef.current?.getSnapshot();
      const currentSolar = solarControlRef.current?.getFormState();
      const activeId = snap?.activeVariantId || prevVariantIdRef.current || '1';
      if (currentSolar) {
        solarByVariantRef.current[activeId] = cloneSolarState(currentSolar);
      }

      const enriched: UnifiedSavedOrcamento = {
        ...payload,
        unifiedPricingVariants: snap?.variants || [],
        unifiedActiveVariantId: activeId,
        unifiedSolarByVariant: { ...solarByVariantRef.current },
        unifiedValidatedVariants: { ...validatedVariants },
      };
      return enriched;
    },
    [validatedVariants],
  );

  // Persiste na coleção oficial 'orcamentos' para criar/atualizar o card na Lista de Orçamentos
  const handlePersistToListaOrcamentos = useCallback(
    async (savedPayload: OrnerOrcamento) => {
      const snap = pricingControlRef.current?.getSnapshot();
      const currentSolar =
        solarControlRef.current?.getFormState() || savedPayload.formState;
      const currentResult =
        solarControlRef.current?.getResult() || savedPayload.calculated;
      const activeId = snap?.activeVariantId || prevVariantIdRef.current || '1';
      const todayIso = new Date().toISOString().split('T')[0];

      if (currentSolar) {
        solarByVariantRef.current[activeId] = cloneSolarState(currentSolar);
      }

      const baseVariants: OrcamentoVariant[] =
        snap?.variants && snap.variants.length > 0
          ? snap.variants
          : [
              {
                id: '1',
                name: 'Opção 1',
                isPrincipal: true,
                formState: {},
                calculated: {},
              },
            ];

      const enrichedVariants: OrcamentoVariant[] = baseVariants.map((variant) => {
        const solarForVariant =
          solarByVariantRef.current[variant.id] || currentSolar;
        const client = solarForVariant.client;
        const resolvedName =
          client.name?.trim() || String(variant.formState?.nomeCliente || '').trim();
        const existingPlacas =
          Number(variant.calculated?.placasQtd || 0) ||
          Number(variant.formState?.terceiroInstalacaoQtd || 0);
        const resolvedPlacas =
          variant.id === activeId && currentResult?.moduleCount > 0
            ? currentResult.moduleCount
            : existingPlacas || currentResult?.moduleCount || 0;

        const mergedFormState = {
          ...(variant.formState || {}),
          dataOrcamento: variant.formState?.dataOrcamento || todayIso,
          nomeCliente: resolvedName,
          telefoneTitular: client.phone || variant.formState?.telefoneTitular || '',
          cep: client.cep || variant.formState?.cep || '',
          enderecoCompleto: client.address || variant.formState?.enderecoCompleto || '',
          numero: client.addressNumber || variant.formState?.numero || '',
          bairro: client.neighborhood || variant.formState?.bairro || '',
          complemento: client.complement || variant.formState?.complemento || '',
          cidade: client.city || variant.formState?.cidade || '',
          uf: client.uf || variant.formState?.uf || '',
          cpfCnpj: client.document || variant.formState?.cpfCnpj || '',
          email: client.email || variant.formState?.email || '',
          unidadeConsumidora:
            client.consumerUnit || variant.formState?.unidadeConsumidora || '',
          terceiroInstalacaoQtd:
            Number(variant.formState?.terceiroInstalacaoQtd || 0) || resolvedPlacas,
          solarV2FormState: cloneSolarState(solarForVariant),
          solarV2Validated: Boolean(validatedVariants[variant.id]),
        };

        const mergedCalculated = {
          ...(variant.calculated || {}),
          placasQtd: resolvedPlacas,
        };

        return {
          ...variant,
          formState: mergedFormState,
          calculated: mergedCalculated,
        };
      });

      const principalVariant =
        enrichedVariants.find((v) => v.isPrincipal) || enrichedVariants[0];

      const numericId =
        persistedOrcamentoIdRef.current ||
        (orcamentoToEdit ? Number(orcamentoToEdit.id) : Date.now());
      persistedOrcamentoIdRef.current = numericId;

      const rawClientId = currentSolar.client.clientId;
      const trimmedClientId = rawClientId ? String(rawClientId).trim() : '';
      const linkedClientId =
        trimmedClientId && !trimmedClientId.startsWith('orc-client-')
          ? trimmedClientId
          : undefined;

      const principalCalc = principalVariant.calculated || {};
      const principalSolar =
        solarByVariantRef.current[principalVariant.id] || currentSolar;
      const resolvedPlacasPrincipal =
        Number(principalCalc.placasQtd || 0) ||
        Number(principalVariant.formState?.terceiroInstalacaoQtd || 0) ||
        Number(currentResult?.moduleCount || 0);
      const resolvedKwpPrincipal =
        principalVariant.id === activeId
          ? Number(currentResult?.installedPowerKwp || 0)
          : Number(
              principalSolar?.targetPowerKwp ||
                currentResult?.installedPowerKwp ||
                0,
            );
      const resolvedValorFinal =
        Number(principalCalc.valorFinalSistema || 0) ||
        Number(principalCalc.precoVendaFinal || 0);
      const isPrincipalValidated = Boolean(
        principalVariant.formState?.solarV2Validated,
      );

      const budgetToSave: SavedOrcamento = {
        ...(orcamentoToEdit || {}),
        id: numericId,
        owner_id: orcamentoToEdit ? orcamentoToEdit.owner_id : currentUser.id,
        owner_name: orcamentoToEdit?.owner_name || currentUser.name,
        code: currentSolar.code || orcamentoToEdit?.code,
        version: 2,
        savedAt: new Date().toISOString(),
        status: orcamentoToEdit?.status || 'Em Aberto',
        variants: enrichedVariants,
        formState: {
          ...principalVariant.formState,
          ...(linkedClientId ? { clienteExistenteId: linkedClientId } : {}),
          solarV2: {
            version: 2,
            activeVariantId: activeId,
            quoteCode: currentSolar.code,
          },
        },
        calculated: principalVariant.calculated,
        potencia_kwp: Number(resolvedKwpPrincipal.toFixed(2)),
        placas_qtd: resolvedPlacasPrincipal,
        valor_venda_final: resolvedValorFinal,
        preco_validado: isPrincipalValidated,
        ...(linkedClientId
          ? {
              client_id: linkedClientId,
              clienteExistenteId: linkedClientId,
            }
          : {}),
      };

      await dataService.save('orcamentos', budgetToSave);
      clearEditingOrcamento?.();
      setCurrentPage('ORCAMENTO');
    },
    [
      clearEditingOrcamento,
      currentUser.id,
      currentUser.name,
      orcamentoToEdit,
      setCurrentPage,
      validatedVariants,
    ],
  );

  const handleSelectSavedQuote = useCallback((quote: OrnerOrcamento) => {
    const unified = quote as UnifiedSavedOrcamento;
    isSwitchingVariantRef.current = true;
    setRenamingVariantId(null);
    setConfirmDeleteVariantId(null);

    if (unified.unifiedPricingVariants && unified.unifiedPricingVariants.length > 0) {
      const targetId =
        unified.unifiedActiveVariantId ||
        unified.unifiedPricingVariants.find((v) => v.isPrincipal)?.id ||
        unified.unifiedPricingVariants[0].id;
      prevVariantIdRef.current = targetId;
      pricingControlRef.current?.loadVariants(unified.unifiedPricingVariants, targetId);

      if (unified.unifiedValidatedVariants) {
        setValidatedVariants({ ...unified.unifiedValidatedVariants });
      } else {
        const allValidated: Record<string, boolean> = {};
        unified.unifiedPricingVariants.forEach((v) => {
          allValidated[v.id] = true;
        });
        setValidatedVariants(allValidated);
      }

      if (unified.unifiedSolarByVariant) {
        solarByVariantRef.current = { ...unified.unifiedSolarByVariant };
      } else {
        solarByVariantRef.current = { [targetId]: cloneSolarState(quote.formState) };
      }

      const activeSolar = solarByVariantRef.current[targetId];
      if (activeSolar) {
        solarControlRef.current?.setFormState(cloneSolarState(activeSolar));
      }
    } else {
      prevVariantIdRef.current = '1';
      pricingControlRef.current?.resetVariants();
      setValidatedVariants({});
      solarByVariantRef.current = { '1': cloneSolarState(quote.formState) };
      window.setTimeout(() => {
        pricingControlRef.current?.patchActiveFormState({
          nomeCliente: quote.formState?.client?.name || '',
          terceiroInstalacaoQtd: quote.calculated?.moduleCount || 0,
        });
      }, 40);
    }

    window.setTimeout(() => {
      isSwitchingVariantRef.current = false;
    }, 100);
  }, []);

  const handleCreateNewQuote = useCallback(() => {
    isSwitchingVariantRef.current = true;
    persistedOrcamentoIdRef.current = null;
    setRenamingVariantId(null);
    setConfirmDeleteVariantId(null);
    prevVariantIdRef.current = '1';
    solarByVariantRef.current = {};
    setValidatedVariants({});
    lastClientFromPricingRef.current = '';
    lastClientFromSolarRef.current = '';
    lastSyncedModuleCountRef.current = null;
    pricingControlRef.current?.resetVariants();
    window.setTimeout(() => {
      isSwitchingVariantRef.current = false;
    }, 80);
  }, []);

  const handleCustomPricingSave = useCallback(async () => {
    const activeId = pricingSnapshot.activeVariantId || '1';
    setValidatedVariants((prev) => ({ ...prev, [activeId]: true }));
    if (solarControlRef.current) {
      await solarControlRef.current.triggerSave();
    }
  }, [pricingSnapshot.activeVariantId]);

  const unifiedBridge: UnifiedPricingBridge = useMemo(
    () => ({
      hideVariantBar: true,
      controlRef: pricingControlRef,
      onStateChange: handlePricingStateChange,
      onCustomSave: handleCustomPricingSave,
    }),
    [handlePricingStateChange, handleCustomPricingSave],
  );

  // Barra superior de Opções desenhada para a barra escura de comando (compacta e de alto contraste)
  const topOptionsBar = (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
      {isReadOnly && (
        <button
          type="button"
          onClick={() => {
            clearEditingOrcamento?.();
            setCurrentPage('ORCAMENTO');
          }}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-200 hover:text-white pr-2.5 mr-1 border-r border-slate-700 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Voltar para lista
        </button>
      )}
      <span className="text-[11px] font-medium text-slate-400 mr-0.5 whitespace-nowrap">
        Opções
      </span>

      {pricingSnapshot.variants.map((variant) => {
        const isActive = variant.id === pricingSnapshot.activeVariantId;
        const isRenamingThis = renamingVariantId === variant.id;
        const isConfirmingDelete = confirmDeleteVariantId === variant.id;

        if (isRenamingThis) {
          return (
            <div
              key={variant.id}
              className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-indigo-400 bg-slate-800"
            >
              <input
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmRename();
                  if (e.key === 'Escape') setRenamingVariantId(null);
                }}
                autoFocus
                className="w-28 sm:w-36 text-xs font-medium text-white bg-transparent outline-none"
                placeholder="Nome da opção"
              />
              <button
                type="button"
                onClick={handleConfirmRename}
                className="p-0.5 rounded text-emerald-400 hover:bg-slate-700"
                title="Salvar nome"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRenamingVariantId(null)}
                className="p-0.5 rounded text-slate-400 hover:bg-slate-700"
                title="Cancelar"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        }

        return (
          <div
            key={variant.id}
            onClick={() => handleSelectVariant(variant.id)}
            className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-md cursor-pointer transition-colors border text-xs whitespace-nowrap ${
              isActive
                ? 'bg-white text-slate-900 border-white font-semibold shadow-sm'
                : 'bg-slate-800/90 hover:bg-slate-700 text-slate-300 border-slate-700 font-medium'
            }`}
          >
            {variant.isPrincipal && (
              <Star
                className={`w-3 h-3 fill-current shrink-0 ${
                  isActive ? 'text-amber-500' : 'text-amber-400'
                }`}
              />
            )}
            <span>{variant.name}</span>

            {!isReadOnly && isActive && !isConfirmingDelete && (
              <div
                className="flex items-center ml-1 pl-1.5 border-l border-slate-200 gap-0.5 text-slate-500"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => handleStartRename(variant)}
                  className="p-0.5 hover:bg-slate-100 hover:text-slate-900 rounded transition-colors"
                  title="Renomear opção"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                {!variant.isPrincipal && (
                  <button
                    type="button"
                    onClick={() => handleSetPrincipal(variant.id)}
                    className="p-0.5 hover:bg-slate-100 hover:text-emerald-600 rounded transition-colors"
                    title="Definir como principal"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmDeleteVariantId(variant.id)}
                  className="p-0.5 hover:bg-red-50 hover:text-red-600 rounded transition-colors"
                  title="Excluir opção"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )}

            {!isReadOnly && isActive && isConfirmingDelete && (
              <div
                className="flex items-center ml-1 pl-1.5 border-l border-slate-200 gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => handleDeleteVariant(variant.id)}
                  className="px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-700 text-[10px] font-semibold text-white"
                >
                  Excluir
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteVariantId(null)}
                  className="p-0.5 text-slate-500 hover:bg-slate-100 rounded"
                  title="Cancelar"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        );
      })}

      {!isReadOnly && (
        <button
          type="button"
          onClick={handleAddVariant}
          className="inline-flex items-center gap-1 px-2 py-1 bg-slate-800/80 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
          title="Nova opção de orçamento"
        >
          <Plus className="w-3.5 h-3.5" />
          Nova opção
        </button>
      )}

      {isActivePricingValidated &&
        typeof activePricingFinalPrice === 'number' &&
        activePricingFinalPrice > 0 && (
          <span className="hidden xl:inline-flex items-center gap-1.5 ml-1 pl-2.5 border-l border-slate-700 text-xs text-slate-300 whitespace-nowrap tabular-nums">
            <span className="text-slate-400">Valor validado</span>
            <strong className="text-emerald-400 font-semibold">
              {formatBRL(activePricingFinalPrice)}
            </strong>
          </span>
        )}

      {optionFeedback && (
        <span className="text-[11px] text-amber-300 font-medium ml-1 whitespace-nowrap">
          {optionFeedback}
        </span>
      )}
    </div>
  );

  const renderPricingTab = useCallback(
    () => (
      <div className="space-y-3">
        {/* Faixa de validação da Formação de preço para liberar o Valor Financeiro nas demais abas */}
        {isReadOnly ? (
          <div className="no-print rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <Eye className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>
                Formação de preço ({activeVariant?.name}) em modo consulta
                {typeof activePricingFinalPrice === 'number' && activePricingFinalPrice > 0
                  ? ` · Preço final: ${formatBRL(activePricingFinalPrice)}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => solarControlRef.current?.setActiveTab('financeiro')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              Ver Análise financeira
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : !isActivePricingValidated ? (
          <div className="no-print rounded-lg border border-amber-300/80 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5">
            <div className="text-xs text-amber-950 dark:text-amber-100 min-w-0">
              <span className="font-semibold">Validação necessária:</span>{' '}
              ajuste os custos abaixo e valide para liberar o{' '}
              <span className="font-semibold">Valor financeiro</span>, a{' '}
              <span className="font-semibold">Economia estimada</span> e o{' '}
              <span className="font-semibold">Payback</span>.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleValidateActivePricing(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-white dark:bg-slate-800 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hover:bg-amber-100/70 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                Validar preço
              </button>
              <button
                type="button"
                onClick={() => handleValidateActivePricing(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap"
              >
                Validar e ir para Análise financeira
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="no-print rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                Formação de preço validada ({activeVariant?.name}) · Sincronizado com Análise financeira e Proposta
                {typeof activePricingFinalPrice === 'number' && activePricingFinalPrice > 0
                  ? `: ${formatBRL(activePricingFinalPrice)}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => solarControlRef.current?.setActiveTab('financeiro')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline whitespace-nowrap"
            >
              Ver Análise financeira
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <NovoOrcamentoPage
          setCurrentPage={setCurrentPage}
          orcamentoToEdit={orcamentoToEdit}
          clearEditingOrcamento={clearEditingOrcamento || (() => {})}
          currentUser={currentUser}
          isReadOnly={isReadOnly}
          unifiedBridge={unifiedBridge}
        />
      </div>
    ),
    [
      isActivePricingValidated,
      activeVariant?.name,
      activePricingFinalPrice,
      handleValidateActivePricing,
      setCurrentPage,
      orcamentoToEdit,
      clearEditingOrcamento,
      currentUser,
      isReadOnly,
      unifiedBridge,
    ],
  );

  return (
    <div className="space-y-2">
      <NovoOrcamentoModulo
        currentUser={moduleUser}
        dataProvider={safeDataProvider}
        initialBudget={initialHydration.initialSolarBudget}
        externalFinalPrice={
          isReadOnly || isActivePricingValidated ? activePricingFinalPrice : undefined
        }
        pricingValidated={isReadOnly ? Boolean(activePricingFinalPrice) : isActivePricingValidated}
        hideCatalogButton={true}
        isReadOnly={isReadOnly}
        topOptionsBar={topOptionsBar}
        activeVariantName={activeVariant?.name}
        externalClientName={pricingClientName}
        renderPricingTab={renderPricingTab}
        solarControlRef={solarControlRef}
        onSolarStateChange={handleSolarStateChange}
        onBeforeSave={handleBeforeSave}
        onSaved={handlePersistToListaOrcamentos}
        onSelectSavedQuote={handleSelectSavedQuote}
        onCreateNewQuote={handleCreateNewQuote}
        onOpenSavedList={() => {
          clearEditingOrcamento?.();
          setCurrentPage('ORCAMENTO');
        }}
        onCancel={() => {
          clearEditingOrcamento?.();
          setCurrentPage('ORCAMENTO');
        }}
      />
    </div>
  );
};

export default OrcamentoSolarV2Page;
