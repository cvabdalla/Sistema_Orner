import {
  BRAZIL_CITIES,
  DAYS_IN_MONTH,
  FALLBACK_BATTERIES,
  FALLBACK_HYBRID_INVERTERS,
  FALLBACK_INVERTERS,
  FALLBACK_MODULES,
  GRID_VOLTAGE_OPTIONS,
  MONTH_LABELS,
  ORIENTATIONS,
  ROOF_TYPES,
  SHADING_OPTIONS,
  calculateTiltYieldFactor,
  getDefaultGridVoltageForPhase,
  getIdealRoofTiltDeg,
  resolveCitySolarData,
} from '../data/solarReference';
import {
  CashflowYearPoint,
  ConnectionPhase,
  FdiStatus,
  GridVoltageOptionId,
  InverterTopology,
  MonthlySimulationPoint,
  OrnerCustosEstimados,
  OrnerInstalador,
  OrnerOrcamento,
  OrnerStockItem,
  OrnerUser,
  QuoteFormState,
  SolarCalculationResult,
} from '../types';

export function getAvailabilityKwh(phase: ConnectionPhase): number {
  switch (phase) {
    case 'monofasico':
      return 30;
    case 'bifasico':
      return 50;
    case 'trifasico':
      return 100;
  }
}

/**
 * Escadinha oficial de transição do Fio B (Lei 14.300/2022 — GD II):
 * 2023: 15% | 2024: 30% | 2025: 45% | 2026: 60% | 2027: 75% | 2028: 90% | 2029+: 100%
 */
export function getLei14300FioBTransitionRatio(calendarYear: number): number {
  if (calendarYear <= 2023) return 0.15;
  if (calendarYear === 2024) return 0.3;
  if (calendarYear === 2025) return 0.45;
  if (calendarYear === 2026) return 0.6;
  if (calendarYear === 2027) return 0.75;
  if (calendarYear === 2028) return 0.9;
  return 1.0;
}

function resolveQuoteStartCalendarYear(createdAt?: string): number {
  const parsed = createdAt ? new Date(createdAt) : null;
  if (parsed && !Number.isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    if (year >= 2023 && year <= 2100) return year;
  }
  try {
    const yearStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
    }).format(new Date());
    const brYear = Number(yearStr);
    if (Number.isFinite(brYear) && brYear >= 2023) return brYear;
  } catch {
    // Fallback below
  }
  return new Date().getFullYear();
}

export function getPhaseLabel(
  phase: ConnectionPhase,
  gridVoltage?: GridVoltageOptionId,
): string {
  const opt =
    GRID_VOLTAGE_OPTIONS.find((o) => o.id === gridVoltage) ??
    GRID_VOLTAGE_OPTIONS.find((o) => o.id === getDefaultGridVoltageForPhase(phase));
  if (opt) {
    return `${opt.label} (mín. ${opt.minKwh} kWh)`;
  }
  switch (phase) {
    case 'monofasico':
      return 'Monofásico (30 kWh)';
    case 'bifasico':
      return 'Bifásico (50 kWh)';
    case 'trifasico':
      return 'Trifásico (100 kWh)';
  }
}

export function getInvertersByTopology(
  invertersCatalog: OrnerStockItem[],
  topology: InverterTopology,
): OrnerStockItem[] {
  const safeCatalog = invertersCatalog.length > 0 ? invertersCatalog : FALLBACK_INVERTERS;
  if (topology === 'microinversor') {
    const filtered = safeCatalog.filter((inv) => inv.inverter_type === 'Microinversor');
    return filtered.length > 0
      ? filtered
      : FALLBACK_INVERTERS.filter((i) => i.inverter_type === 'Microinversor');
  }
  if (topology === 'hibrido') {
    const filtered = safeCatalog.filter((inv) => inv.inverter_type === 'Híbrido');
    return filtered.length > 0 ? filtered : FALLBACK_HYBRID_INVERTERS;
  }
  const filtered = safeCatalog.filter(
    (inv) => inv.inverter_type !== 'Microinversor' && inv.inverter_type !== 'Híbrido',
  );
  return filtered.length > 0
    ? filtered
    : FALLBACK_INVERTERS.filter(
        (i) => i.inverter_type !== 'Microinversor' && i.inverter_type !== 'Híbrido',
      );
}

/**
 * Retorna a quantidade efetiva de entradas de módulos (placas) de um microinversor.
 * Microinversores com potência nominal >= 1,5 kW CA (ex.: 1600W a 2500W, como Deye SUN-S225G4 / M200 / M225)
 * operam com 4 entradas de placas, mesmo quando cadastrados com 2 MPPTs.
 */
export function getEffectiveMicroInputs(inv: OrnerStockItem): number {
  const raw = Math.max(1, Math.round(inv.mppt_count ?? 4));
  if (
    inv.inverter_type === 'Microinversor' &&
    (inv.nominal_power_kw ?? 0) >= 1.5 &&
    raw <= 2
  ) {
    return 4;
  }
  return raw;
}

export function selectOptimalInverter(
  installedPowerKwp: number,
  moduleCount: number,
  modulePowerWp: number,
  connectionPhase: ConnectionPhase,
  topology: InverterTopology,
  invertersCatalog: OrnerStockItem[],
  preferredVoltage: '127V' | '220V' | '380V' = '220V',
): { inverter: OrnerStockItem; qty: number } {
  const basePool = getInvertersByTopology(invertersCatalog, topology);

  if (topology === 'microinversor') {
    const sorted = [...basePool].sort(
      (a, b) =>
        getEffectiveMicroInputs(b) - getEffectiveMicroInputs(a) ||
        (a.nominal_power_kw ?? 2) - (b.nominal_power_kw ?? 2),
    );

    const bestMicro =
      sorted.find((inv) => {
        const channels = getEffectiveMicroInputs(inv);
        const maxDcPerChannelW =
          ((inv.max_dc_power_kw ?? (inv.nominal_power_kw ?? 2) * 1.35) * 1000) / channels;
        if (moduleCount <= 2 && channels === 2) return modulePowerWp <= maxDcPerChannelW;
        return modulePowerWp <= maxDcPerChannelW;
      }) ?? sorted[0];

    const channels = getEffectiveMicroInputs(bestMicro);
    const qty = Math.max(1, Math.ceil(moduleCount / channels));
    return { inverter: bestMicro, qty };
  }

  const wantsThreePhase =
    installedPowerKwp > 12.5 ||
    (connectionPhase === 'trifasico' && installedPowerKwp >= 11);

  let preferredPool = wantsThreePhase
    ? basePool.filter((i) => i.phase === 'trifasico')
    : basePool;

  // Priorizar tensão compatível com a rede (ex.: 220V para Trifásico 127/220V, 380V para 220/380V)
  const voltageMatched = preferredPool.filter((i) => i.voltage === preferredVoltage);
  if (voltageMatched.length > 0) {
    preferredPool = voltageMatched;
  }

  const pool = preferredPool.length > 0 ? preferredPool : basePool;

  let bestSingle: { inverter: OrnerStockItem; score: number } | null = null;
  for (const inv of pool) {
    const nominal = inv.nominal_power_kw ?? 5;
    const maxDc = inv.max_dc_power_kw ?? nominal * 1.4;
    const fdi = installedPowerKwp / nominal;
    if (installedPowerKwp <= maxDc && fdi >= 0.72 && fdi <= 1.48) {
      const score = Math.abs(fdi - 1.22);
      if (!bestSingle || score < bestSingle.score) {
        bestSingle = { inverter: inv, score };
      }
    }
  }
  if (bestSingle) {
    return { inverter: bestSingle.inverter, qty: 1 };
  }

  const sortedByPower = [...pool].sort(
    (a, b) => (a.nominal_power_kw ?? 5) - (b.nominal_power_kw ?? 5),
  );
  if (installedPowerKwp < (sortedByPower[0].nominal_power_kw ?? 5) * 0.72) {
    return { inverter: sortedByPower[0], qty: 1 };
  }

  const largest = sortedByPower[sortedByPower.length - 1];
  const largestKw = largest.nominal_power_kw ?? 5;
  const qty = Math.max(1, Math.ceil(installedPowerKwp / (largestKw * 1.25)));
  return { inverter: largest, qty };
}

function calculateIrr(initialInvestment: number, cashflows: number[]): number {
  if (initialInvestment <= 0) return 0;
  const totalInflow = cashflows.reduce((acc, v) => acc + v, 0);
  if (totalInflow <= initialInvestment) return 0;

  let low = 0.001;
  let high = 2.0;
  for (let i = 0; i < 45; i++) {
    const mid = (low + high) / 2;
    let npv = -initialInvestment;
    for (let t = 0; t < cashflows.length; t++) {
      npv += cashflows[t] / Math.pow(1 + mid, t + 1);
    }
    if (npv > 0) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return ((low + high) / 2) * 100;
}

export function calculateSolarQuote(
  formState: QuoteFormState,
  modulesCatalog: OrnerStockItem[],
  invertersCatalog: OrnerStockItem[],
  selectedInstaller?: OrnerInstalador | null,
  defaultValorKm = 2.4,
  externalFinalPriceOverride?: number,
  batteriesCatalog: OrnerStockItem[] = [],
): SolarCalculationResult {
  const safeModules = modulesCatalog.length > 0 ? modulesCatalog : FALLBACK_MODULES;
  const safeInverters = invertersCatalog.length > 0 ? invertersCatalog : FALLBACK_INVERTERS;
  const safeBatteries =
    batteriesCatalog.length > 0 ? batteriesCatalog : FALLBACK_BATTERIES;

  const resolvedClientCity =
    formState.client?.city?.trim() || formState.client?.uf?.trim()
      ? resolveCitySolarData(formState.client?.city, formState.client?.uf)?.cityData
      : undefined;
  const city =
    resolvedClientCity ??
    BRAZIL_CITIES.find((c) => c.id === formState.cityId) ??
    BRAZIL_CITIES[0];
  const roof = ROOF_TYPES.find((r) => r.id === formState.roofType) ?? ROOF_TYPES[0];
  const orientation =
    ORIENTATIONS.find((o) => o.id === formState.orientation) ?? ORIENTATIONS[0];
  const selectedModule =
    safeModules.find((m) => m.id === formState.moduleId) ?? safeModules[0];

  const modulePowerWp = selectedModule.power_wp ?? 585;
  const moduleAreaM2 = selectedModule.area_m2 ?? 2.58;
  const moduleWeightKg = selectedModule.weight_kg ?? 31.0;

  // 1. Irradiação (HSP)
  const annualHsp = formState.useCustomHsp
    ? Math.max(2.0, formState.customHsp)
    : city.hspAnnual;
  const hspScaleRatio = annualHsp / city.hspAnnual;
  const monthlyHsp = city.hspMonthly.map((val) => val * hspScaleRatio);

  // 2. Especificações técnicas do módulo e topologia (sem bônus empilhados sobre o PR configurado)
  const inverterTopology: InverterTopology = formState.inverterTopology ?? 'string';
  const topologyYieldFactor = 1.0;
  const techLower = (selectedModule.technology ?? '').toLowerCase();
  const inferredTempCoeff =
    techLower.includes('hjt')
      ? -0.26
      : techLower.includes('n-type') || techLower.includes('topcon') || techLower.includes('bc')
        ? -0.29
        : -0.35;
  const moduleTempCoeffPmax =
    typeof selectedModule.temp_coeff_pmax === 'number' && selectedModule.temp_coeff_pmax < 0
      ? selectedModule.temp_coeff_pmax
      : inferredTempCoeff;
  const moduleThermalFactor = 1.0;

  const idealTiltDeg = getIdealRoofTiltDeg(city.id);
  const appliedTiltDeg =
    typeof formState.roofTiltDeg === 'number' && Number.isFinite(formState.roofTiltDeg)
      ? Math.min(60, Math.max(0, formState.roofTiltDeg))
      : idealTiltDeg;
  const tiltYieldFactor = calculateTiltYieldFactor(appliedTiltDeg, idealTiltDeg);

  const shadingOption =
    SHADING_OPTIONS.find((s) => s.id === (formState.shadingLevel ?? 'nenhum')) ??
    SHADING_OPTIONS[0];
  const shadingLevel = shadingOption.id;
  const shadingYieldFactor = shadingOption.yieldFactor;

  const basePr = Math.min(0.95, Math.max(0.55, formState.performanceRatioPct / 100));
  const preliminaryPr = Math.min(
    0.95,
    basePr * orientation.yieldFactor * tiltYieldFactor * shadingYieldFactor,
  );

  const preliminarySpecificYieldAnnual = monthlyHsp.reduce(
    (sum, hsp, idx) => sum + hsp * DAYS_IN_MONTH[idx] * preliminaryPr,
    0,
  );
  const preliminarySpecificYieldMonthly = preliminarySpecificYieldAnnual / 12;

  // 3. Consumo e disponibilidade
  const availabilityCostKwh = getAvailabilityKwh(formState.connectionPhase);
  const tariff = Math.max(0.1, formState.financial.tariffRPerKwh);

  let effectiveAvgConsumptionKwh: number;
  let monthlyConsumptions: number[];

  const hasMonthlyHistoryValues =
    formState.useMonthlyHistory &&
    Array.isArray(formState.monthlyHistoryKwh) &&
    formState.monthlyHistoryKwh.length === 12 &&
    formState.monthlyHistoryKwh.some((v) => v > 0);

  if (formState.sizingMode !== 'bill' && hasMonthlyHistoryValues) {
    monthlyConsumptions = formState.monthlyHistoryKwh.map((v) => Math.max(0, v));
    effectiveAvgConsumptionKwh =
      monthlyConsumptions.reduce((acc, v) => acc + v, 0) / 12;
  } else if (formState.sizingMode === 'bill') {
    if (formState.monthlyBillR <= 0) {
      effectiveAvgConsumptionKwh = 0;
    } else {
      const netBill = Math.max(0, formState.monthlyBillR - formState.financial.cipMonthly);
      effectiveAvgConsumptionKwh = Math.max(availabilityCostKwh, netBill / tariff);
    }
    monthlyConsumptions = Array(12).fill(effectiveAvgConsumptionKwh);
  } else {
    effectiveAvgConsumptionKwh = Math.max(0, formState.avgConsumptionKwh);
    monthlyConsumptions = Array(12).fill(effectiveAvgConsumptionKwh);
  }

  const compensableConsumptionKwh = Math.max(
    0,
    effectiveAvgConsumptionKwh - availabilityCostKwh,
  );
  const safeOversizePct =
    typeof formState.oversizeTargetPct === 'number' &&
    Number.isFinite(formState.oversizeTargetPct) &&
    formState.oversizeTargetPct >= 50
      ? formState.oversizeTargetPct
      : 100;
  const oversizeFactor = Math.max(0.5, safeOversizePct / 100);

  // 4. Potência Necessária (kWp) e Módulos
  let requiredPowerKwp: number;
  let moduleCount: number;

  if (formState.sizingMode === 'power') {
    if (formState.targetPowerKwp <= 0) {
      requiredPowerKwp = 0;
      moduleCount = 0;
    } else {
      requiredPowerKwp = Math.max(0.5, formState.targetPowerKwp);
      moduleCount = Math.max(1, Math.ceil((requiredPowerKwp * 1000) / modulePowerWp));
    }
  } else if (formState.sizingMode === 'modules') {
    if (formState.manualModuleCount <= 0) {
      moduleCount = 0;
      requiredPowerKwp = 0;
    } else {
      moduleCount = Math.max(1, Math.round(formState.manualModuleCount));
      requiredPowerKwp = (moduleCount * modulePowerWp) / 1000;
    }
  } else {
    if (effectiveAvgConsumptionKwh <= 0) {
      requiredPowerKwp = 0;
      moduleCount = 0;
    } else {
      const targetMonthlyGenKwh = Math.max(100, effectiveAvgConsumptionKwh * oversizeFactor);
      requiredPowerKwp =
        preliminarySpecificYieldMonthly > 0
          ? targetMonthlyGenKwh / preliminarySpecificYieldMonthly
          : 0;
      moduleCount = Math.max(1, Math.ceil((requiredPowerKwp * 1000) / modulePowerWp));
    }
  }

  const installedPowerKwp = (moduleCount * modulePowerWp) / 1000;

  // 5. Inversor e FDI (respeitando topologia e fase/tensão da rede)
  const gridOption =
    GRID_VOLTAGE_OPTIONS.find((o) => o.id === formState.gridVoltage) ??
    GRID_VOLTAGE_OPTIONS.find(
      (o) => o.id === getDefaultGridVoltageForPhase(formState.connectionPhase),
    ) ??
    GRID_VOLTAGE_OPTIONS[2];

  const topologyPool = getInvertersByTopology(safeInverters, inverterTopology);
  let selectedInverter: OrnerStockItem;
  let inverterQty: number;

  if (moduleCount === 0) {
    selectedInverter =
      topologyPool.find((inv) => inv.id === formState.inverterId) ?? topologyPool[0];
    inverterQty = 0;
  } else if (formState.autoSelectInverter) {
    const matched = selectOptimalInverter(
      installedPowerKwp,
      moduleCount,
      modulePowerWp,
      gridOption.phase,
      inverterTopology,
      safeInverters,
      gridOption.preferredInverterVoltage,
    );
    selectedInverter = matched.inverter;
    inverterQty = matched.qty;
  } else {
    selectedInverter =
      topologyPool.find((inv) => inv.id === formState.inverterId) ?? topologyPool[0];
    inverterQty = Math.max(1, Math.round(formState.inverterQty));
  }

  let gridCompatibilityWarning: string | undefined;
  const invVoltage = selectedInverter.voltage ?? '220V';
  if (gridOption.id === 'mono_127' && invVoltage !== '127V') {
    gridCompatibilityWarning =
      'Rede Monofásico 127V: equipamento 220V requer autotransformador elevador ou inversor 127V.';
  } else if (gridOption.id === 'tri_127_220' && invVoltage === '380V') {
    gridCompatibilityWarning =
      'Rede Trifásico 127/220V: inversor 380V exige transformador elevador ou troca para modelo 220V.';
  } else if (
    (gridOption.id === 'bi_277_480' || gridOption.id === 'tri_277_480') &&
    invVoltage !== '480V'
  ) {
    gridCompatibilityWarning = `Rede ${gridOption.label}: verificar transformador de acoplamento para inversor ${invVoltage}.`;
  } else if (
    selectedInverter.phase === 'trifasico' &&
    gridOption.phase !== 'trifasico'
  ) {
    gridCompatibilityWarning = `Inversor trifásico selecionado para padrão ${gridOption.label} — requer adequação de entrada.`;
  }

  const inverterNominalKw = selectedInverter.nominal_power_kw ?? 5;
  const inverterTotalAcKw = inverterNominalKw * inverterQty;
  const fdiRatioPct =
    inverterTotalAcKw > 0 ? (installedPowerKwp / inverterTotalAcKw) * 100 : 0;

  let fdiStatus: FdiStatus = 'ideal';
  let fdiMessage = 'Relação CC/CA otimizada para máxima eficiência';

  if (fdiRatioPct < 80) {
    fdiStatus = 'subdimensionado';
    fdiMessage = 'Inversor superdimensionado para o arranjo CC (< 80%)';
  } else if (fdiRatioPct <= 135) {
    fdiStatus = 'ideal';
    fdiMessage = 'Relação CC/CA otimizada para máxima eficiência';
  } else if (fdiRatioPct <= 150) {
    fdiStatus = 'atencao';
    fdiMessage = 'Sobrecarga CC moderada — possível clipping nos picos solares';
  } else {
    fdiStatus = 'sobrecarga';
    fdiMessage = 'Acima do limite recomendado (> 150%) — selecione inversor maior';
  }

  // 5b. Eficiência nominal do inversor (exibida na ficha técnica; perdas do inversor já estão contempladas no PR base)
  const inverterEfficiencyPct =
    typeof selectedInverter.inverter_efficiency_pct === 'number' &&
    selectedInverter.inverter_efficiency_pct >= 90
      ? selectedInverter.inverter_efficiency_pct
      : inverterTopology === 'microinversor'
        ? 96.7
        : 98.0;
  const inverterEfficiencyFactor = 1.0;
  const effectivePr = preliminaryPr;
  const specificYieldAnnual = monthlyHsp.reduce(
    (sum, hsp, idx) => sum + hsp * DAYS_IN_MONTH[idx] * effectivePr,
    0,
  );
  const specificYieldMonthly = specificYieldAnnual / 12;

  // 5c. Banco de baterias (quando sistema híbrido)
  const isHybrid = inverterTopology === 'hibrido';
  const selectedBattery = isHybrid
    ? (safeBatteries.find((b) => b.id === formState.batteryId) ?? safeBatteries[0])
    : undefined;
  const batteryQty = isHybrid ? Math.max(1, Math.round(formState.batteryQty ?? 2)) : 0;
  const batteryUnitKwh = selectedBattery?.capacity_kwh ?? 5.12;
  const batteryDod = (selectedBattery?.dod_pct ?? 90) / 100;
  const batteryTotalKwh = isHybrid ? batteryQty * batteryUnitKwh : 0;
  const batteryUsableKwh = isHybrid ? batteryTotalKwh * batteryDod : 0;
  const backupLoadKw = Math.max(0.2, formState.backupEssentialLoadKw ?? 1.5);
  const estimatedAutonomyHours = isHybrid ? batteryUsableKwh / backupLoadKw : 0;
  const batteryCost =
    isHybrid && selectedBattery ? batteryQty * selectedBattery.unit_cost : 0;

  // 6. Simulação Mensal (12 meses + escadinha oficial Lei 14.300)
  // Em sistemas híbridos com bateria, parte da energia gerada de dia é armazenada para consumo noturno,
  // elevando o autoconsumo (simultaneidade) e reduzindo a cobrança de Fio B na rede.
  const referenceStartYear = resolveQuoteStartCalendarYear(formState.createdAt);
  const baseFioBFraction = Math.max(0, formState.financial.fioBPct) / 100;
  const firstYearTransitionRatio = formState.financial.applyLei14300
    ? getLei14300FioBTransitionRatio(referenceStartYear)
    : 0;
  const firstYearFioBTransitionPct = Math.round(firstYearTransitionRatio * 100);

  const baseSimultaneityPct = Math.min(90, Math.max(5, formState.financial.simultaneityPct));
  const avgDailyConsumptionKwh = Math.max(1, effectiveAvgConsumptionKwh / 30);
  const batterySimultaneityBoostPct = isHybrid
    ? Math.min(55, (batteryUsableKwh / avgDailyConsumptionKwh) * 65)
    : 0;
  const effectiveSimultaneityPct = Math.min(
    90,
    baseSimultaneityPct + batterySimultaneityBoostPct,
  );
  const simultaneity = effectiveSimultaneityPct / 100;
  const cip = Math.max(0, formState.financial.cipMonthly);

  const baseMonthlyProfiles = MONTH_LABELS.map((month, idx) => {
    const days = DAYS_IN_MONTH[idx];
    const hsp = monthlyHsp[idx];
    const generationKwh = installedPowerKwp * hsp * days * effectivePr;
    const consumptionKwh = monthlyConsumptions[idx];
    return { month, days, hsp, generationKwh, consumptionKwh };
  });

  // Simulação com banco de créditos anual ANEEL (regime permanente em 2 passos cíclicos):
  // excedentes de meses com sobra compensam déficits de meses de maior consumo dentro do ciclo anual.
  const simulateYearBilling = (
    yearTariff: number,
    degradationFactor: number,
    fioBTransitionRatio: number,
  ): { monthlyPoints: MonthlySimulationPoint[]; totalSavingsR: number } => {
    const fioBShareForYear = baseFioBFraction * fioBTransitionRatio;
    const rawYearMonths = baseMonthlyProfiles.map((profile) => {
      const generationKwh = profile.generationKwh * degradationFactor;
      const consumptionKwh = profile.consumptionKwh;
      const instantConsumedKwh = Math.min(consumptionKwh, generationKwh * simultaneity);
      const gridConsumedKwh = Math.max(0, consumptionKwh - instantConsumedKwh);
      const injectedKwh = Math.max(0, generationKwh - instantConsumedKwh);
      return {
        ...profile,
        generationKwh,
        gridConsumedKwh,
        injectedKwh,
      };
    });

    let carryOverCreditBankKwh = 0;
    for (const item of rawYearMonths) {
      if (item.consumptionKwh <= 0 && item.generationKwh <= 0) continue;
      const directCompensated = Math.min(item.gridConsumedKwh, item.injectedKwh);
      const monthlySurplus = Math.max(0, item.injectedKwh - directCompensated);
      const monthlyDeficit = Math.max(0, item.gridConsumedKwh - directCompensated);
      const usedFromBank = Math.min(monthlyDeficit, carryOverCreditBankKwh);
      carryOverCreditBankKwh = carryOverCreditBankKwh - usedFromBank + monthlySurplus;
    }

    let creditBankKwh = carryOverCreditBankKwh;
    let totalSavingsR = 0;

    const monthlyPoints: MonthlySimulationPoint[] = rawYearMonths.map((item) => {
      const { month, days, hsp, generationKwh, consumptionKwh, gridConsumedKwh, injectedKwh } = item;
      const balanceKwh = generationKwh - consumptionKwh;

      if (consumptionKwh <= 0 && generationKwh <= 0) {
        return {
          month,
          days,
          hsp: Number(hsp.toFixed(2)),
          generationKwh: 0,
          consumptionKwh: 0,
          balanceKwh: 0,
          billWithoutSolar: 0,
          billWithSolar: 0,
          savingsR: 0,
        };
      }

      const billWithoutSolar = Math.max(consumptionKwh, availabilityCostKwh) * yearTariff + cip;

      const directCompensatedKwh = Math.min(gridConsumedKwh, injectedKwh);
      const monthlySurplusKwh = Math.max(0, injectedKwh - directCompensatedKwh);
      const monthlyDeficitKwh = Math.max(0, gridConsumedKwh - directCompensatedKwh);

      const bankCompensatedKwh = Math.min(monthlyDeficitKwh, creditBankKwh);
      creditBankKwh = creditBankKwh - bankCompensatedKwh + monthlySurplusKwh;

      const compensatedKwh = directCompensatedKwh + bankCompensatedKwh;
      const remainingGridKwh = Math.max(0, gridConsumedKwh - compensatedKwh);

      const energyChargeWithSolar =
        remainingGridKwh * yearTariff + compensatedKwh * (yearTariff * fioBShareForYear);
      const minAvailabilityCharge = availabilityCostKwh * yearTariff;
      const billWithSolar = Math.max(energyChargeWithSolar, minAvailabilityCharge) + cip;

      const savingsR = Math.max(0, billWithoutSolar - billWithSolar);
      totalSavingsR += savingsR;

      return {
        month,
        days,
        hsp: Number(hsp.toFixed(2)),
        generationKwh: Math.round(generationKwh),
        consumptionKwh: Math.round(consumptionKwh),
        balanceKwh: Math.round(balanceKwh),
        billWithoutSolar: Number(billWithoutSolar.toFixed(2)),
        billWithSolar: Number(billWithSolar.toFixed(2)),
        savingsR: Number(savingsR.toFixed(2)),
      };
    });

    return { monthlyPoints, totalSavingsR };
  };

  const yearOneSimulation = simulateYearBilling(tariff, 1, firstYearTransitionRatio);
  const monthlyData = yearOneSimulation.monthlyPoints;

  const estimatedAnnualGenKwh = monthlyData.reduce((s, m) => s + m.generationKwh, 0);
  const estimatedMonthlyGenKwh = estimatedAnnualGenKwh / 12;
  const totalAnnualConsumptionKwh = monthlyData.reduce((s, m) => s + m.consumptionKwh, 0);
  const coveragePct =
    totalAnnualConsumptionKwh > 0
      ? (estimatedAnnualGenKwh / totalAnnualConsumptionKwh) * 100
      : 0;

  // 7. Área e Peso
  const totalAreaM2 = moduleCount * moduleAreaM2 * 1.12;
  const totalWeightKg = moduleCount * (moduleWeightKg + 3.8);
  const weightPerM2 = totalAreaM2 > 0 ? totalWeightKg / totalAreaM2 : 0;

  // 8. Custos, Deslocamento do Instalador e Formação de Preço
  const modulesCost = moduleCount * selectedModule.unit_cost;
  const inverterCost = inverterQty * selectedInverter.unit_cost;
  const structureCost = moduleCount * roof.structureCostPerModule;
  // Microinversor dispensa String Box CC e longos cabos CC (usa cabo tronco CA ~72% do BOS padrão)
  const bosTopologyFactor = inverterTopology === 'microinversor' ? 0.72 : 1.0;
  const bosCost = installedPowerKwp * formState.pricing.bosPerKwp * bosTopologyFactor;
  const kitTotalCost =
    modulesCost + inverterCost + batteryCost + structureCost + bosCost;

  const installationCost = installedPowerKwp * formState.pricing.installationPerKwp;
  const engineeringCost = moduleCount > 0 ? formState.pricing.engineeringCost : 0;

  const valorKmAplicado =
    selectedInstaller && selectedInstaller.valor_km > 0
      ? selectedInstaller.valor_km
      : defaultValorKm;
  // Deslocamento ida e volta (2x distância em km) × valor do km do instalador
  const displacementCost =
    moduleCount > 0 ? Math.max(0, formState.pricing.distanceKm) * 2 * valorKmAplicado : 0;
  const extraFreightCost =
    moduleCount > 0 ? Math.max(0, formState.pricing.extraFreightCost) : 0;
  const freightTotalCost = displacementCost + extraFreightCost;

  const directCostTotal = kitTotalCost + installationCost + engineeringCost + freightTotalCost;

  const totalDeductionPct = Math.min(
    75,
    Math.max(
      0,
      formState.pricing.commissionPct + formState.pricing.taxPct + formState.pricing.marginPct,
    ),
  );
  const divisor = Math.max(0.25, 1 - totalDeductionPct / 100);
  const subtotalBeforeDiscount = directCostTotal / divisor;

  const discountValue =
    subtotalBeforeDiscount * (Math.min(30, Math.max(0, formState.pricing.discountPct)) / 100);
  const estimatedFinalPrice = Math.max(directCostTotal, subtotalBeforeDiscount - discountValue);

  const resolvedExternalPrice =
    typeof externalFinalPriceOverride === 'number' && externalFinalPriceOverride > 0
      ? externalFinalPriceOverride
      : typeof formState.externalFinalPrice === 'number' && formState.externalFinalPrice > 0
        ? formState.externalFinalPrice
        : null;
  const usingExternalPrice = resolvedExternalPrice !== null;
  const finalPrice = usingExternalPrice ? resolvedExternalPrice : estimatedFinalPrice;

  const commissionValue = finalPrice * (formState.pricing.commissionPct / 100);
  const taxValue = finalPrice * (formState.pricing.taxPct / 100);
  const marginValue = Math.max(0, finalPrice - directCostTotal - commissionValue - taxValue);
  const pricePerWp = installedPowerKwp > 0 ? finalPrice / (installedPowerKwp * 1000) : 0;

  // 9. Fluxo de Caixa 25 Anos, Payback e TIR
  const avgBillWithoutSolar =
    monthlyData.reduce((s, m) => s + m.billWithoutSolar, 0) / 12;
  const avgBillWithSolar = monthlyData.reduce((s, m) => s + m.billWithSolar, 0) / 12;
  const firstYearSavings = monthlyData.reduce((s, m) => s + m.savingsR, 0);
  const monthlySavingsAvg = firstYearSavings / 12;

  const inflationRate = formState.financial.energyInflationPct / 100;
  const degradationRate = formState.financial.annualDegradationPct / 100;

  const cashflow25Years: CashflowYearPoint[] = [];
  const annualInflows: number[] = [];
  let cumulativeSavings = 0;
  let paybackExactYears = 25;
  let paybackFound = false;

  for (let year = 1; year <= 25; year++) {
    const calendarYear = referenceStartYear + (year - 1);
    const degradationFactor = Math.pow(1 - degradationRate, year - 1);
    const tariffFactor = Math.pow(1 + inflationRate, year - 1);
    const yearGen = estimatedAnnualGenKwh * degradationFactor;
    const yearTariff = tariff * tariffFactor;
    const yearFioBRatio = formState.financial.applyLei14300
      ? getLei14300FioBTransitionRatio(calendarYear)
      : 0;
    const yearFioBTransitionPct = Math.round(yearFioBRatio * 100);
    const inverterMaintenance = year === 13 ? inverterCost * 0.5 : 0;
    const grossYearSavings =
      year === 1
        ? firstYearSavings
        : simulateYearBilling(yearTariff, degradationFactor, yearFioBRatio).totalSavingsR;
    const netYearSavings = grossYearSavings - inverterMaintenance;

    const prevNet = cumulativeSavings - finalPrice;
    cumulativeSavings += netYearSavings;
    const currentNet = cumulativeSavings - finalPrice;

    if (!paybackFound && currentNet >= 0 && netYearSavings > 0) {
      const fractionOfYear = Math.abs(prevNet) / netYearSavings;
      paybackExactYears = year - 1 + Math.min(1, Math.max(0, fractionOfYear));
      paybackFound = true;
    }

    annualInflows.push(netYearSavings);
    cashflow25Years.push({
      year,
      calendarYear,
      fioBTransitionPct: yearFioBTransitionPct,
      generationKwh: Math.round(yearGen),
      tariff: Number(yearTariff.toFixed(2)),
      annualSavingsR: Math.round(netYearSavings),
      cumulativeSavingsR: Math.round(cumulativeSavings),
      netCashflowR: Math.round(currentNet),
    });
  }

  const paybackYears = Math.floor(paybackExactYears);
  const paybackMonthsRemainder = Math.round((paybackExactYears - paybackYears) * 12);
  const normalizedPaybackYears =
    paybackMonthsRemainder === 12 ? paybackYears + 1 : paybackYears;
  const normalizedPaybackMonths =
    paybackMonthsRemainder === 12 ? 0 : paybackMonthsRemainder;

  const savings25Years = cumulativeSavings;
  const netProfit25Years = cumulativeSavings - finalPrice;
  const roi25YearsPct = finalPrice > 0 ? (netProfit25Years / finalPrice) * 100 : 0;
  const irrAnnualPct = calculateIrr(finalPrice, annualInflows);

  const monthlyRate = formState.financial.financingRateMonthlyPct / 100;
  const nMonths = Math.max(12, formState.financial.financingMonths);
  const financingInstallment =
    monthlyRate > 0
      ? (finalPrice * (monthlyRate * Math.pow(1 + monthlyRate, nMonths))) /
        (Math.pow(1 + monthlyRate, nMonths) - 1)
      : finalPrice / nMonths;

  const co2AvoidedTonsYear = (estimatedAnnualGenKwh * 0.42) / 1000;
  const co2Avoided25Years = co2AvoidedTonsYear * 25;
  const treesEquivalent = Math.round(co2Avoided25Years * 7.2);

  return {
    effectiveAvgConsumptionKwh,
    availabilityCostKwh,
    compensableConsumptionKwh,
    annualHsp,
    effectivePr,
    idealTiltDeg,
    appliedTiltDeg,
    tiltYieldFactor,
    shadingLevel,
    shadingYieldFactor,
    topologyYieldFactor,
    moduleThermalFactor,
    inverterEfficiencyFactor,
    moduleTempCoeffPmax,
    inverterEfficiencyPct,
    inverterTopology,
    specificYieldAnnual,
    specificYieldMonthly,
    requiredPowerKwp,
    moduleCount,
    installedPowerKwp,
    estimatedMonthlyGenKwh,
    estimatedAnnualGenKwh,
    coveragePct,
    selectedModule,
    selectedInverter,
    inverterQty,
    inverterTotalAcKw,
    isHybrid,
    selectedBattery,
    batteryQty,
    batteryTotalKwh,
    batteryUsableKwh,
    estimatedAutonomyHours,
    batteryCost,
    effectiveSimultaneityPct,
    fdiRatioPct,
    fdiStatus,
    fdiMessage,
    gridCompatibilityWarning,
    totalAreaM2,
    totalWeightKg,
    weightPerM2,
    modulesCost,
    inverterCost,
    structureCost,
    bosCost,
    kitTotalCost,
    installationCost,
    engineeringCost,
    displacementCost,
    valorKmAplicado,
    extraFreightCost,
    freightTotalCost,
    directCostTotal,
    commissionValue,
    taxValue,
    marginValue,
    subtotalBeforeDiscount,
    discountValue,
    finalPrice,
    usingExternalPrice,
    pricePerWp,
    avgBillWithoutSolar,
    avgBillWithSolar,
    monthlySavingsAvg,
    firstYearSavings,
    savings25Years,
    netProfit25Years,
    paybackYears: normalizedPaybackYears,
    paybackMonthsRemainder: normalizedPaybackMonths,
    paybackTotalYears: paybackExactYears,
    referenceStartYear,
    firstYearFioBTransitionPct,
    irrAnnualPct,
    roi25YearsPct,
    financingInstallment,
    co2AvoidedTonsYear,
    co2Avoided25Years,
    treesEquivalent,
    monthlyData,
    cashflow25Years,
  };
}

export function buildCustosEstimados(
  result: SolarCalculationResult,
): OrnerCustosEstimados {
  return {
    modulos: Number(result.modulesCost.toFixed(2)),
    inversores: Number(result.inverterCost.toFixed(2)),
    estrutura: Number(result.structureCost.toFixed(2)),
    bos: Number(result.bosCost.toFixed(2)),
    instalacao: Number(result.installationCost.toFixed(2)),
    engenharia: Number(result.engineeringCost.toFixed(2)),
    deslocamento_instalador: Number(result.displacementCost.toFixed(2)),
    frete_extra: Number(result.extraFreightCost.toFixed(2)),
    custo_direto_total: Number(result.directCostTotal.toFixed(2)),
    comissao: Number(result.commissionValue.toFixed(2)),
    impostos: Number(result.taxValue.toFixed(2)),
    margem_liquida: Number(result.marginValue.toFixed(2)),
    valor_venda_final: Number(result.finalPrice.toFixed(2)),
  };
}

export function buildOrnerOrcamento(
  formState: QuoteFormState,
  result: SolarCalculationResult,
  currentUser: OrnerUser,
): OrnerOrcamento {
  return {
    id: formState.id,
    code: formState.code,
    owner_id: currentUser.id,
    owner_name: currentUser.name,
    savedAt: new Date().toISOString(),
    status: formState.status,
    client_id: formState.client.clientId,
    formState,
    calculated: result,
    custos_estimados: buildCustosEstimados(result),
  };
}

export function formatBRL(value: number, decimals = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
