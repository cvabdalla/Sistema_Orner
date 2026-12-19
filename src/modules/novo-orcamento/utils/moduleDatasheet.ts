import { OrnerStockItem, OrnerSupplier } from '../types';

export const MODULE_TECHNOLOGIES = [
  'N-Type TOPCon',
  'N-Type Bifacial',
  'Monocristalino PERC',
  'HJT Bifacial',
];

export const MAX_DATASHEET_READ_BYTES = 10 * 1024 * 1024; // 10 MB para leitura automática
export const MAX_DATASHEET_EMBED_BYTES = 2.2 * 1024 * 1024; // 2,2 MB para salvar arquivo completo no banco
export const ACCEPTED_DATASHEET_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export interface PendingModuleDatasheet {
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
}

export type DatasheetEquipmentType = 'modulo' | 'string' | 'micro' | 'hibrido' | 'bateria';

export interface ExtractedDatasheetModel {
  key: string;
  model: string;
  power_wp: number;
  technology: string;
  efficiency: number;
  temp_coeff_pmax: number;
  degradation_annual_pct: number;
  area_m2: number;
  weight_kg: number;
  warranty_product_years: number;
  warranty_performance_years: number;
  // Campos técnicos quando o datasheet for de inversor (string, microinversor ou híbrido)
  nominal_power_kw?: number;
  max_dc_power_kw?: number;
  mppt_count?: number;
  inverter_efficiency_pct?: number;
  voltage?: '127V' | '220V' | '380V';
  phase?: 'monofasico' | 'trifasico';
  warranty_years?: number;
  // Campos técnicos quando o datasheet for de bateria (sistema híbrido)
  capacity_kwh?: number;
  battery_voltage_v?: number;
  battery_chemistry?: string;
  dod_pct?: number;
  cycles?: number;
  notes?: string;
  selected: boolean;
  alreadyExists: boolean;
}

export interface DatasheetPreviewItem {
  title: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes?: number;
}

const ENTITY_STOPWORDS = new Set([
  'solar',
  'energy',
  'energia',
  'distribuidora',
  'ltda',
  'sa',
  'inc',
  'co',
  'ltd',
  'group',
  'technology',
  'technologies',
  'tecnologia',
  'power',
  'pv',
  'photovoltaic',
  'green',
  'electric',
  'eletrica',
  'brasil',
  'do',
  'da',
  'de',
]);

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo selecionado.'));
      }
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

export function normalizeTextBasic(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCoreEntityKey(value: string): string {
  const tokens = normalizeTextBasic(value)
    .split(' ')
    .filter((t) => t.length > 0 && !ENTITY_STOPWORDS.has(t));
  if (tokens.length === 0) return normalizeTextBasic(value).replace(/\s+/g, '');
  return tokens.join('');
}

export function matchRegisteredBrand(
  rawBrand: string,
  registeredBrands: string[],
): { value: string; matched: boolean } {
  const cleaned = rawBrand.trim();
  if (!cleaned) return { value: '', matched: false };

  const rawBasic = normalizeTextBasic(cleaned);
  const rawCompact = rawBasic.replace(/\s+/g, '');
  const rawCore = extractCoreEntityKey(cleaned);

  for (const existing of registeredBrands) {
    const exBasic = normalizeTextBasic(existing);
    if (exBasic === rawBasic || exBasic.replace(/\s+/g, '') === rawCompact) {
      return { value: existing, matched: true };
    }
  }

  for (const existing of registeredBrands) {
    const exCore = extractCoreEntityKey(existing);
    if (!exCore || !rawCore) continue;
    if (
      exCore === rawCore ||
      (exCore.length >= 3 && rawCore.includes(exCore)) ||
      (rawCore.length >= 3 && exCore.includes(rawCore))
    ) {
      return { value: existing, matched: true };
    }
  }

  return { value: cleaned, matched: false };
}

export function matchRegisteredSupplier(
  rawDistributor: string | undefined,
  rawBrand: string | undefined,
  suppliers: OrnerSupplier[],
  existingDistributors: string[],
): { name: string; supplierId?: string; matched: boolean } {
  const candidates = [rawDistributor, rawBrand]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  for (const cand of candidates) {
    const candBasic = normalizeTextBasic(cand);
    const candCompact = candBasic.replace(/\s+/g, '');
    const candCore = extractCoreEntityKey(cand);

    for (const sup of suppliers) {
      const supBasic = normalizeTextBasic(sup.name);
      const supCompact = supBasic.replace(/\s+/g, '');
      const supCore = extractCoreEntityKey(sup.name);
      if (
        supBasic === candBasic ||
        supCompact === candCompact ||
        (candCore.length >= 3 &&
          supCore.length >= 3 &&
          (supCore === candCore ||
            supCore.includes(candCore) ||
            candCore.includes(supCore)))
      ) {
        return { name: sup.name, supplierId: sup.id, matched: true };
      }
    }
  }

  if (rawDistributor && rawDistributor.trim()) {
    const matchedDist = matchRegisteredBrand(rawDistributor, existingDistributors);
    return {
      name: matchedDist.value,
      supplierId: undefined,
      matched: matchedDist.matched,
    };
  }

  return { name: '', supplierId: undefined, matched: false };
}

export function findExistingDuplicateModule(
  brand: string,
  model: string,
  powerWp: number,
  existingModules: OrnerStockItem[],
): OrnerStockItem | undefined {
  const normBrand = normalizeTextBasic(brand);
  const coreBrand = extractCoreEntityKey(brand);
  const normModel = normalizeTextBasic(model);
  const roundedPower = Math.round(powerWp);
  if (!normBrand || !normModel || roundedPower < 100) return undefined;

  const stripPowerW = (s: string) => s.replace(/\b(\d{3,4})\s*w\b/g, '$1').trim();
  const targetModel = stripPowerW(normModel);

  return existingModules.find((existing) => {
    const exPower = Math.round(existing.power_wp ?? 0);
    if (exPower !== roundedPower) return false;

    const exBrand = normalizeTextBasic(existing.brand);
    const exCoreBrand = extractCoreEntityKey(existing.brand);
    const brandMatches =
      exBrand === normBrand ||
      (coreBrand.length >= 3 && exCoreBrand.length >= 3 && exCoreBrand === coreBrand);
    if (!brandMatches) return false;

    const exModel = stripPowerW(normalizeTextBasic(existing.model));
    if (!exModel) return false;
    return (
      exModel === targetModel ||
      exModel.includes(targetModel) ||
      targetModel.includes(exModel)
    );
  });
}

export function resolveDatasheetMimeType(file: File): string {
  const rawMime = (file.type || '').split(';')[0].trim().toLowerCase();
  const normalized =
    rawMime === 'image/jpg' || rawMime === 'image/pjpeg'
      ? 'image/jpeg'
      : rawMime === 'image/x-png'
        ? 'image/png'
        : rawMime === 'application/x-pdf' || rawMime === 'application/acrobat'
          ? 'application/pdf'
          : rawMime;

  if (ACCEPTED_DATASHEET_MIME_TYPES.has(normalized)) {
    return normalized;
  }

  const lowerName = (file.name || '').trim().toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';

  return normalized;
}

export async function prepareDatasheetUploadData(
  file: File,
  mimeType: string,
): Promise<{ dataUrl: string; mimeType: string; sizeBytes: number }> {
  const originalDataUrl = await readFileAsDataUrl(file);
  if (
    !mimeType.startsWith('image/') ||
    file.size <= 1.8 * 1024 * 1024 ||
    typeof document === 'undefined'
  ) {
    return {
      dataUrl: originalDataUrl,
      mimeType,
      sizeBytes: file.size,
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao decodificar imagem do datasheet.'));
      el.src = originalDataUrl;
    });

    const maxSide = 2048;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 1) * scale));
    const height = Math.max(1, Math.round((img.height || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl: originalDataUrl, mimeType, sizeBytes: file.size };
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressedUrl = canvas.toDataURL('image/jpeg', 0.86);
    const approxBytes = Math.round((compressedUrl.length * 3) / 4);
    if (approxBytes < file.size) {
      return {
        dataUrl: compressedUrl,
        mimeType: 'image/jpeg',
        sizeBytes: approxBytes,
      };
    }
  } catch {
    // Fallback para arquivo original
  }

  return {
    dataUrl: originalDataUrl,
    mimeType,
    sizeBytes: file.size,
  };
}

export function findExistingDuplicateInverter(
  brand: string,
  model: string,
  nominalPowerKw: number,
  existingInverters: OrnerStockItem[],
): OrnerStockItem | undefined {
  const normBrand = normalizeTextBasic(brand);
  const coreBrand = extractCoreEntityKey(brand);
  const normModel = normalizeTextBasic(model);
  if (!normBrand || !normModel || nominalPowerKw <= 0) return undefined;

  return existingInverters.find((existing) => {
    const exPower = Number(existing.nominal_power_kw ?? 0);
    if (Math.abs(exPower - nominalPowerKw) > 0.15) return false;

    const exBrand = normalizeTextBasic(existing.brand);
    const exCoreBrand = extractCoreEntityKey(existing.brand);
    const brandMatches =
      exBrand === normBrand ||
      (coreBrand.length >= 3 && exCoreBrand.length >= 3 && exCoreBrand === coreBrand);
    if (!brandMatches) return false;

    const exModel = normalizeTextBasic(existing.model);
    if (!exModel) return false;
    return (
      exModel === normModel ||
      exModel.includes(normModel) ||
      normModel.includes(exModel)
    );
  });
}

export function findExistingDuplicateBattery(
  brand: string,
  model: string,
  capacityKwh: number,
  existingBatteries: OrnerStockItem[],
): OrnerStockItem | undefined {
  const normBrand = normalizeTextBasic(brand);
  const coreBrand = extractCoreEntityKey(brand);
  const normModel = normalizeTextBasic(model);
  if (!normBrand || !normModel || capacityKwh <= 0) return undefined;

  return existingBatteries.find((existing) => {
    const exCap = Number(existing.capacity_kwh ?? 0);
    if (Math.abs(exCap - capacityKwh) > 0.25) return false;

    const exBrand = normalizeTextBasic(existing.brand);
    const exCoreBrand = extractCoreEntityKey(existing.brand);
    const brandMatches =
      exBrand === normBrand ||
      (coreBrand.length >= 3 && exCoreBrand.length >= 3 && exCoreBrand === coreBrand);
    if (!brandMatches) return false;

    const exModel = normalizeTextBasic(existing.model);
    if (!exModel) return false;
    return (
      exModel === normModel ||
      exModel.includes(normModel) ||
      normModel.includes(exModel)
    );
  });
}

export interface ParsedDatasheetImportResult {
  brand: string;
  brandMatched: boolean;
  distributor: string;
  supplierId?: string;
  supplierMatched: boolean;
  models: ExtractedDatasheetModel[];
  warningMessage?: string;
}

export function parseDatasheetPayload(
  payload: Record<string, unknown>,
  registeredBrands: string[],
  suppliers: OrnerSupplier[],
  existingDistributors: string[],
  existingModules: OrnerStockItem[],
): ParsedDatasheetImportResult {
  const rawBrandStr = typeof payload.brand === 'string' ? payload.brand.trim() : '';
  const rawDistStr =
    typeof payload.distributor === 'string' ? payload.distributor.trim() : '';

  const brandMatch = matchRegisteredBrand(rawBrandStr, registeredBrands);
  const supplierMatch = matchRegisteredSupplier(
    rawDistStr || undefined,
    rawBrandStr || undefined,
    suppliers,
    existingDistributors,
  );

  const fallbackTech =
    typeof payload.technology === 'string' && payload.technology.trim()
      ? payload.technology.trim()
      : 'N-Type TOPCon';
  const fallbackEff =
    typeof payload.efficiency === 'number' && Number.isFinite(payload.efficiency)
      ? payload.efficiency
      : 22.5;
  const fallbackTemp =
    typeof payload.temp_coeff_pmax === 'number' &&
    Number.isFinite(payload.temp_coeff_pmax)
      ? payload.temp_coeff_pmax
      : -0.29;
  const fallbackDeg =
    typeof payload.degradation_annual_pct === 'number' &&
    Number.isFinite(payload.degradation_annual_pct)
      ? payload.degradation_annual_pct
      : fallbackTech.toLowerCase().includes('n-type')
        ? 0.4
        : 0.55;
  const fallbackArea =
    typeof payload.area_m2 === 'number' && Number.isFinite(payload.area_m2)
      ? payload.area_m2
      : 2.58;
  const fallbackWeight =
    typeof payload.weight_kg === 'number' && Number.isFinite(payload.weight_kg)
      ? payload.weight_kg
      : 32;
  const fallbackWarrProd =
    typeof payload.warranty_product_years === 'number' &&
    Number.isFinite(payload.warranty_product_years)
      ? Math.round(payload.warranty_product_years)
      : 15;
  const fallbackWarrPerf =
    typeof payload.warranty_performance_years === 'number' &&
    Number.isFinite(payload.warranty_performance_years)
      ? Math.round(payload.warranty_performance_years)
      : 30;
  const fallbackNotes =
    typeof payload.notes === 'string' && payload.notes.trim()
      ? payload.notes.trim()
      : undefined;

  const rawModelsArray = Array.isArray(payload.models)
    ? (payload.models as Array<Record<string, unknown>>)
    : [];

  const parsedVariants: ExtractedDatasheetModel[] = rawModelsArray
    .map((m, idx) => {
      const powerWp = Math.round(Number(m.power_wp) || 0);
      const modelName = String(m.model ?? '').trim();
      if (powerWp < 100 || !modelName) return null;

      const techRaw = String(m.technology ?? fallbackTech).trim();
      const matchedTech =
        MODULE_TECHNOLOGIES.find((t) => t.toLowerCase() === techRaw.toLowerCase()) ??
        MODULE_TECHNOLOGIES[0];
      const area =
        typeof m.area_m2 === 'number' && Number.isFinite(m.area_m2)
          ? Number(m.area_m2.toFixed(2))
          : fallbackArea;
      const eff =
        typeof m.efficiency === 'number' && Number.isFinite(m.efficiency)
          ? Number(m.efficiency.toFixed(2))
          : area > 0
            ? Number(((powerWp / (area * 1000)) * 100).toFixed(2))
            : fallbackEff;
      const tempCoeff =
        typeof m.temp_coeff_pmax === 'number' && Number.isFinite(m.temp_coeff_pmax)
          ? m.temp_coeff_pmax > 0
            ? -m.temp_coeff_pmax
            : m.temp_coeff_pmax
          : fallbackTemp;
      const deg =
        typeof m.degradation_annual_pct === 'number' &&
        Number.isFinite(m.degradation_annual_pct)
          ? Number(m.degradation_annual_pct.toFixed(2))
          : fallbackDeg;
      const weight =
        typeof m.weight_kg === 'number' && Number.isFinite(m.weight_kg)
          ? Number(m.weight_kg.toFixed(1))
          : fallbackWeight;
      const warrProd =
        typeof m.warranty_product_years === 'number' &&
        Number.isFinite(m.warranty_product_years)
          ? Math.round(m.warranty_product_years)
          : fallbackWarrProd;
      const warrPerf =
        typeof m.warranty_performance_years === 'number' &&
        Number.isFinite(m.warranty_performance_years)
          ? Math.round(m.warranty_performance_years)
          : fallbackWarrPerf;

      const alreadyExists = Boolean(
        findExistingDuplicateModule(
          brandMatch.value,
          modelName,
          powerWp,
          existingModules,
        ),
      );

      return {
        key: `ds-var-${idx}-${powerWp}`,
        model: modelName,
        power_wp: powerWp,
        technology: matchedTech,
        efficiency: eff,
        temp_coeff_pmax: tempCoeff,
        degradation_annual_pct: deg,
        area_m2: area,
        weight_kg: weight,
        warranty_product_years: warrProd,
        warranty_performance_years: warrPerf,
        notes:
          typeof m.notes === 'string' && m.notes.trim()
            ? m.notes.trim()
            : fallbackNotes,
        selected: !alreadyExists,
        alreadyExists,
      } as ExtractedDatasheetModel;
    })
    .filter((item): item is ExtractedDatasheetModel => item !== null);

  if (parsedVariants.length === 0) {
    const rootModel =
      typeof payload.model === 'string' && payload.model.trim()
        ? payload.model.trim()
        : '';
    const rootPower = Math.round(Number(payload.power_wp) || 585);
    const resolvedRootModel = rootModel || `Módulo ${rootPower}W`;
    const matchedTech =
      MODULE_TECHNOLOGIES.find(
        (t) => t.toLowerCase() === fallbackTech.toLowerCase(),
      ) ?? MODULE_TECHNOLOGIES[0];
    const rootAlreadyExists = Boolean(
      findExistingDuplicateModule(
        brandMatch.value,
        resolvedRootModel,
        rootPower,
        existingModules,
      ),
    );
    parsedVariants.push({
      key: `ds-var-0-${rootPower}`,
      model: resolvedRootModel,
      power_wp: rootPower,
      technology: matchedTech,
      efficiency: fallbackEff,
      temp_coeff_pmax: fallbackTemp,
      degradation_annual_pct: fallbackDeg,
      area_m2: fallbackArea,
      weight_kg: fallbackWeight,
      warranty_product_years: fallbackWarrProd,
      warranty_performance_years: fallbackWarrPerf,
      notes: fallbackNotes,
      selected: !rootAlreadyExists,
      alreadyExists: rootAlreadyExists,
    });
  }

  return {
    brand: brandMatch.value,
    brandMatched: brandMatch.matched,
    distributor: supplierMatch.name,
    supplierId: supplierMatch.supplierId,
    supplierMatched: supplierMatch.matched,
    models: parsedVariants,
  };
}

export function buildStockItemsFromDatasheetModels(params: {
  selectedModels: ExtractedDatasheetModel[];
  brandInput: string;
  distributorInput: string;
  supplierId?: string;
  registeredBrands: string[];
  suppliers: OrnerSupplier[];
  existingDistributors: string[];
  datasheet: PendingModuleDatasheet | null;
}): OrnerStockItem[] {
  const {
    selectedModels,
    brandInput,
    distributorInput,
    supplierId,
    registeredBrands,
    suppliers,
    existingDistributors,
    datasheet,
  } = params;

  const brandMatch = matchRegisteredBrand(brandInput, registeredBrands);
  const finalBrand = brandMatch.value || brandInput.trim();
  const rawDist = distributorInput.trim();
  const supplierMatch = rawDist
    ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributors)
    : { name: '', supplierId, matched: false };
  const finalDistributor = supplierMatch.name || rawDist;
  const finalSupplierId = supplierMatch.supplierId ?? supplierId;

  const baseTs = Date.now();
  const canEmbedOnAll =
    Boolean(datasheet?.dataUrl) &&
    (datasheet?.sizeBytes ?? 0) * selectedModels.length <= MAX_DATASHEET_EMBED_BYTES;

  return selectedModels.map((variant, idx) => {
    const powerWp = Math.max(100, Math.round(variant.power_wp));
    const shouldAttachDataUrl =
      Boolean(datasheet?.dataUrl) && (canEmbedOnAll || idx === 0);

    return {
      id: `mod-custom-${baseTs}-${idx}`,
      category: 'modulo',
      brand: finalBrand,
      model: variant.model.trim() || `Módulo ${powerWp}W`,
      sku: `CUSTOM-${powerWp}W`,
      ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
      quantity: 100,
      unit_cost: Math.round(powerWp * 1.15),
      power_wp: powerWp,
      efficiency: variant.efficiency,
      temp_coeff_pmax:
        variant.temp_coeff_pmax > 0
          ? -variant.temp_coeff_pmax
          : variant.temp_coeff_pmax,
      degradation_annual_pct: variant.degradation_annual_pct,
      area_m2: variant.area_m2,
      weight_kg: variant.weight_kg,
      technology: variant.technology,
      warranty_product_years: variant.warranty_product_years,
      warranty_performance_years: variant.warranty_performance_years,
      distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
      catalog_source: 'custom',
      ...(datasheet
        ? {
            datasheet_name: datasheet.name,
            datasheet_mime: datasheet.mimeType,
            datasheet_size_bytes: datasheet.sizeBytes,
            ...(shouldAttachDataUrl ? { datasheet_data_url: datasheet.dataUrl } : {}),
          }
        : {}),
    };
  });
}

export function resolveModuleDatasheetUrl(
  mod: OrnerStockItem,
  catalog: OrnerStockItem[],
): string | undefined {
  if (mod.datasheet_data_url) return mod.datasheet_data_url;
  if (!mod.datasheet_name) return undefined;
  return catalog.find(
    (other) =>
      other.datasheet_data_url &&
      other.datasheet_name === mod.datasheet_name &&
      other.datasheet_size_bytes === mod.datasheet_size_bytes,
  )?.datasheet_data_url;
}

export interface ParsedEquipmentDatasheetResult extends ParsedDatasheetImportResult {
  equipmentType: DatasheetEquipmentType;
}

function applyModelHintSelection(
  variants: ExtractedDatasheetModel[],
  modelHint?: string,
): ExtractedDatasheetModel[] {
  const cleanHint = normalizeTextBasic(modelHint ?? '');
  if (!cleanHint || variants.length <= 1) return variants;
  const tokens = cleanHint.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return variants;

  const matchedKeys = new Set<string>();
  for (const v of variants) {
    if (v.alreadyExists) continue;
    const hay = normalizeTextBasic(
      `${v.model} ${v.power_wp || ''}w ${v.nominal_power_kw || ''}kw ${v.capacity_kwh || ''}kwh`,
    );
    if (tokens.every((t) => hay.includes(t)) || hay.includes(cleanHint)) {
      matchedKeys.add(v.key);
    }
  }

  if (matchedKeys.size === 0) return variants;
  return variants.map((v) => ({
    ...v,
    selected: !v.alreadyExists && matchedKeys.has(v.key),
  }));
}

export function parseEquipmentDatasheetPayload(
  payload: Record<string, unknown>,
  registeredBrands: string[],
  suppliers: OrnerSupplier[],
  existingDistributors: string[],
  existingModules: OrnerStockItem[],
  existingInverters: OrnerStockItem[],
  modelHint?: string,
  existingBatteries: OrnerStockItem[] = [],
): ParsedEquipmentDatasheetResult {
  const rawType = String(payload.equipmentType ?? 'modulo').toLowerCase();
  const equipmentType: DatasheetEquipmentType =
    rawType === 'string' ||
    rawType === 'micro' ||
    rawType === 'hibrido' ||
    rawType === 'bateria'
      ? rawType
      : 'modulo';

  if (equipmentType === 'modulo') {
    const parsedMod = parseDatasheetPayload(
      payload,
      registeredBrands,
      suppliers,
      existingDistributors,
      existingModules,
    );
    return {
      ...parsedMod,
      equipmentType: 'modulo',
      models: applyModelHintSelection(parsedMod.models, modelHint),
    };
  }

  const rawBrandStr = typeof payload.brand === 'string' ? payload.brand.trim() : '';
  const rawDistStr =
    typeof payload.distributor === 'string' ? payload.distributor.trim() : '';

  const brandMatch = matchRegisteredBrand(rawBrandStr, registeredBrands);
  const supplierMatch = matchRegisteredSupplier(
    rawDistStr || undefined,
    rawBrandStr || undefined,
    suppliers,
    existingDistributors,
  );

  if (equipmentType === 'bateria') {
    const rawBatteries = Array.isArray(payload.batteryModels)
      ? (payload.batteryModels as Array<Record<string, unknown>>)
      : [];

    const parsedBatVariants: ExtractedDatasheetModel[] = rawBatteries
      .map((bat, idx) => {
        const modelName = String(bat.model ?? '').trim();
        const capacityKwh = Number(bat.capacity_kwh) || 0;
        if (!modelName || capacityKwh < 0.5) return null;

        const batteryVoltage =
          Number(bat.battery_voltage_v) >= 12
            ? Number(Number(bat.battery_voltage_v).toFixed(1))
            : 51.2;
        const chemistry =
          typeof bat.battery_chemistry === 'string' && bat.battery_chemistry.trim()
            ? bat.battery_chemistry.trim()
            : 'LiFePO4 (Lítio)';
        const dodPct =
          Number(bat.dod_pct) >= 50 && Number(bat.dod_pct) <= 100
            ? Math.round(Number(bat.dod_pct))
            : 90;
        const cycles =
          Number(bat.cycles) >= 500 ? Math.round(Number(bat.cycles)) : 6000;
        const warrantyYears =
          Number(bat.warranty_years) >= 2 ? Math.round(Number(bat.warranty_years)) : 10;

        const alreadyExists = Boolean(
          findExistingDuplicateBattery(
            brandMatch.value,
            modelName,
            capacityKwh,
            existingBatteries,
          ),
        );

        return {
          key: `ds-bat-${idx}-${capacityKwh}`,
          model: modelName,
          power_wp: 0,
          technology: '',
          efficiency: 0,
          temp_coeff_pmax: 0,
          degradation_annual_pct: 0,
          area_m2: 0,
          weight_kg: 0,
          warranty_product_years: warrantyYears,
          warranty_performance_years: warrantyYears,
          warranty_years: warrantyYears,
          capacity_kwh: Number(capacityKwh.toFixed(2)),
          battery_voltage_v: batteryVoltage,
          battery_chemistry: chemistry,
          dod_pct: dodPct,
          cycles,
          notes:
            typeof bat.notes === 'string' && bat.notes.trim()
              ? bat.notes.trim()
              : undefined,
          selected: !alreadyExists,
          alreadyExists,
        } as ExtractedDatasheetModel;
      })
      .filter((item): item is ExtractedDatasheetModel => item !== null);

    if (parsedBatVariants.length === 0) {
      parsedBatVariants.push({
        key: 'ds-bat-0-5.12',
        model: modelHint?.trim() || '',
        power_wp: 0,
        technology: '',
        efficiency: 0,
        temp_coeff_pmax: 0,
        degradation_annual_pct: 0,
        area_m2: 0,
        weight_kg: 0,
        warranty_product_years: 10,
        warranty_performance_years: 10,
        warranty_years: 10,
        capacity_kwh: 5.12,
        battery_voltage_v: 51.2,
        battery_chemistry: 'LiFePO4 (Lítio)',
        dod_pct: 90,
        cycles: 6000,
        selected: true,
        alreadyExists: false,
      });
    }

    return {
      equipmentType: 'bateria',
      brand: brandMatch.value,
      brandMatched: brandMatch.matched,
      distributor: supplierMatch.name,
      supplierId: supplierMatch.supplierId,
      supplierMatched: supplierMatch.matched,
      models: applyModelHintSelection(parsedBatVariants, modelHint),
    };
  }

  const rawInverters = Array.isArray(payload.inverterModels)
    ? (payload.inverterModels as Array<Record<string, unknown>>)
    : [];

  const parsedVariants: ExtractedDatasheetModel[] = rawInverters
    .map((inv, idx) => {
      const modelName = String(inv.model ?? '').trim();
      const nominalKw = Number(inv.nominal_power_kw) || 0;
      if (!modelName || nominalKw < 0.2) return null;

      const maxDcKw =
        Number(inv.max_dc_power_kw) > 0
          ? Number(Number(inv.max_dc_power_kw).toFixed(2))
          : Number((nominalKw * (equipmentType === 'micro' ? 1.3 : 1.4)).toFixed(2));
      const mpptCount =
        Number(inv.mppt_count) >= 1
          ? Math.round(Number(inv.mppt_count))
          : equipmentType === 'micro'
            ? 4
            : 2;
      const effPct =
        Number(inv.inverter_efficiency_pct) >= 90
          ? Number(Number(inv.inverter_efficiency_pct).toFixed(1))
          : equipmentType === 'micro'
            ? 96.7
            : 98.0;
      const rawV = String(inv.voltage ?? '220V').toUpperCase();
      const voltage: '127V' | '220V' | '380V' = rawV.includes('380')
        ? '380V'
        : rawV.includes('127')
          ? '127V'
          : '220V';
      const rawPhase = String(inv.phase ?? '').toLowerCase();
      const phase: 'monofasico' | 'trifasico' = rawPhase.includes('tri')
        ? 'trifasico'
        : 'monofasico';
      const warrantyYears =
        Number(inv.warranty_years) >= 2
          ? Math.round(Number(inv.warranty_years))
          : equipmentType === 'micro'
            ? 12
            : 10;

      const alreadyExists = Boolean(
        findExistingDuplicateInverter(
          brandMatch.value,
          modelName,
          nominalKw,
          existingInverters,
        ),
      );

      return {
        key: `ds-inv-${idx}-${nominalKw}`,
        model: modelName,
        power_wp: 0,
        technology: '',
        efficiency: effPct,
        temp_coeff_pmax: 0,
        degradation_annual_pct: 0,
        area_m2: 0,
        weight_kg: 0,
        warranty_product_years: warrantyYears,
        warranty_performance_years: warrantyYears,
        nominal_power_kw: Number(nominalKw.toFixed(2)),
        max_dc_power_kw: maxDcKw,
        mppt_count: mpptCount,
        inverter_efficiency_pct: effPct,
        voltage,
        phase,
        warranty_years: warrantyYears,
        notes: typeof inv.notes === 'string' && inv.notes.trim() ? inv.notes.trim() : undefined,
        selected: !alreadyExists,
        alreadyExists,
      } as ExtractedDatasheetModel;
    })
    .filter((item): item is ExtractedDatasheetModel => item !== null);

  if (parsedVariants.length === 0) {
    const fallbackKw = equipmentType === 'micro' ? 2.0 : 5.0;
    parsedVariants.push({
      key: `ds-inv-0-${fallbackKw}`,
      model: modelHint?.trim() || '',
      power_wp: 0,
      technology: '',
      efficiency: equipmentType === 'micro' ? 96.7 : 98.0,
      temp_coeff_pmax: 0,
      degradation_annual_pct: 0,
      area_m2: 0,
      weight_kg: 0,
      warranty_product_years: equipmentType === 'micro' ? 12 : 10,
      warranty_performance_years: equipmentType === 'micro' ? 12 : 10,
      nominal_power_kw: fallbackKw,
      max_dc_power_kw: Number((fallbackKw * (equipmentType === 'micro' ? 1.3 : 1.4)).toFixed(2)),
      mppt_count: equipmentType === 'micro' ? 4 : 2,
      inverter_efficiency_pct: equipmentType === 'micro' ? 96.7 : 98.0,
      voltage: '220V',
      phase: 'monofasico',
      warranty_years: equipmentType === 'micro' ? 12 : 10,
      selected: true,
      alreadyExists: false,
    });
  }

  return {
    equipmentType,
    brand: brandMatch.value,
    brandMatched: brandMatch.matched,
    distributor: supplierMatch.name,
    supplierId: supplierMatch.supplierId,
    supplierMatched: supplierMatch.matched,
    models: applyModelHintSelection(parsedVariants, modelHint),
  };
}

export function buildStockItemsFromEquipmentDatasheet(params: {
  equipmentType: DatasheetEquipmentType;
  selectedModels: ExtractedDatasheetModel[];
  brandInput: string;
  distributorInput: string;
  supplierId?: string;
  registeredBrands: string[];
  suppliers: OrnerSupplier[];
  existingDistributors: string[];
  datasheet: PendingModuleDatasheet | null;
}): OrnerStockItem[] {
  if (params.equipmentType === 'modulo') {
    return buildStockItemsFromDatasheetModels(params);
  }

  const {
    equipmentType,
    selectedModels,
    brandInput,
    distributorInput,
    supplierId,
    registeredBrands,
    suppliers,
    existingDistributors,
    datasheet,
  } = params;

  const brandMatch = matchRegisteredBrand(brandInput, registeredBrands);
  const finalBrand = brandMatch.value || brandInput.trim();
  const rawDist = distributorInput.trim();
  const supplierMatch = rawDist
    ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributors)
    : { name: '', supplierId, matched: false };
  const finalDistributor = supplierMatch.name || rawDist;
  const finalSupplierId = supplierMatch.supplierId ?? supplierId;

  const baseTs = Date.now();
  const canEmbedOnAll =
    Boolean(datasheet?.dataUrl) &&
    (datasheet?.sizeBytes ?? 0) * selectedModels.length <= MAX_DATASHEET_EMBED_BYTES;

  if (equipmentType === 'bateria') {
    return selectedModels.map((variant, idx) => {
      const capacityKwh = Math.max(0.5, Number(variant.capacity_kwh ?? 5.12));
      const shouldAttachDataUrl =
        Boolean(datasheet?.dataUrl) && (canEmbedOnAll || idx === 0);

      return {
        id: `bat-custom-${baseTs}-${idx}`,
        category: 'bateria',
        brand: finalBrand,
        model: variant.model.trim() || `Bateria ${capacityKwh} kWh`,
        sku: `CUSTOM-BAT-${String(capacityKwh).replace('.', 'K')}`,
        ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
        quantity: 10,
        unit_cost: Math.max(2500, Math.round(capacityKwh * 1350)),
        capacity_kwh: Number(capacityKwh.toFixed(2)),
        battery_voltage_v: Number((variant.battery_voltage_v ?? 51.2).toFixed(1)),
        battery_chemistry: variant.battery_chemistry?.trim() || 'LiFePO4 (Lítio)',
        dod_pct: Math.min(100, Math.max(50, Math.round(variant.dod_pct ?? 90))),
        cycles: Math.max(500, Math.round(variant.cycles ?? 6000)),
        warranty_years: Math.max(2, Math.round(variant.warranty_years ?? 10)),
        distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
        catalog_source: 'custom',
        ...(datasheet
          ? {
              datasheet_name: datasheet.name,
              datasheet_mime: datasheet.mimeType,
              datasheet_size_bytes: datasheet.sizeBytes,
              ...(shouldAttachDataUrl ? { datasheet_data_url: datasheet.dataUrl } : {}),
            }
          : {}),
      };
    });
  }

  const inverterTypeLabel: 'String' | 'Microinversor' | 'Híbrido' =
    equipmentType === 'micro'
      ? 'Microinversor'
      : equipmentType === 'hibrido'
        ? 'Híbrido'
        : 'String';

  return selectedModels.map((variant, idx) => {
    const nominalKw = Math.max(0.2, Number(variant.nominal_power_kw ?? 5));
    const maxDcKw = Math.max(
      nominalKw,
      Number(variant.max_dc_power_kw ?? nominalKw * 1.35),
    );
    const shouldAttachDataUrl =
      Boolean(datasheet?.dataUrl) && (canEmbedOnAll || idx === 0);
    const estimatedUnitCost =
      equipmentType === 'micro'
        ? Math.round(nominalKw * 720)
        : equipmentType === 'hibrido'
          ? Math.round(nominalKw * 1350)
          : Math.round(nominalKw * 640);

    return {
      id: `inv-custom-${baseTs}-${idx}`,
      category: 'inversor',
      brand: finalBrand,
      model: variant.model.trim() || `${inverterTypeLabel} ${nominalKw}kW`,
      sku: `CUSTOM-${equipmentType.toUpperCase()}-${String(nominalKw).replace('.', 'K')}`,
      ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
      quantity: 20,
      unit_cost: Math.max(500, estimatedUnitCost),
      inverter_type: inverterTypeLabel,
      nominal_power_kw: Number(nominalKw.toFixed(2)),
      max_dc_power_kw: Number(maxDcKw.toFixed(2)),
      mppt_count: Math.max(1, Math.round(variant.mppt_count ?? (equipmentType === 'micro' ? 4 : 2))),
      inverter_efficiency_pct: Number(
        (variant.inverter_efficiency_pct ?? (equipmentType === 'micro' ? 96.7 : 98.0)).toFixed(1),
      ),
      voltage: variant.voltage ?? '220V',
      phase: variant.phase ?? (nominalKw >= 12 ? 'trifasico' : 'monofasico'),
      warranty_years: Math.max(2, Math.round(variant.warranty_years ?? (equipmentType === 'micro' ? 12 : 10))),
      distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
      catalog_source: 'custom',
      ...(datasheet
        ? {
            datasheet_name: datasheet.name,
            datasheet_mime: datasheet.mimeType,
            datasheet_size_bytes: datasheet.sizeBytes,
            ...(shouldAttachDataUrl ? { datasheet_data_url: datasheet.dataUrl } : {}),
          }
        : {}),
    };
  });
}

export function selectBestMatchingVariantForTarget(
  variants: ExtractedDatasheetModel[],
  targetItem: OrnerStockItem,
  equipmentType: DatasheetEquipmentType,
): ExtractedDatasheetModel[] {
  if (variants.length === 0) return [];

  const targetModelNorm = normalizeTextBasic(targetItem.model || '');
  const targetTokens = targetModelNorm.split(' ').filter((t) => t.length >= 2);
  const targetPowerWp = Math.round(targetItem.power_wp ?? 0);
  const targetKw = Number(targetItem.nominal_power_kw ?? 0);
  const targetKwh = Number(targetItem.capacity_kwh ?? 0);

  let bestIndex = 0;
  let bestScore = -Infinity;

  variants.forEach((variant, idx) => {
    let score = 0;
    const varModelNorm = normalizeTextBasic(variant.model || '');

    if (equipmentType === 'modulo') {
      const diffWp = Math.abs(Math.round(variant.power_wp) - targetPowerWp);
      if (targetPowerWp > 0) {
        if (diffWp === 0) score += 100;
        else if (diffWp <= 10) score += 60 - diffWp;
        else score -= Math.min(50, diffWp / 5);
      }
    } else if (equipmentType === 'bateria') {
      const diffKwh = Math.abs(Number(variant.capacity_kwh ?? 0) - targetKwh);
      if (targetKwh > 0) {
        if (diffKwh <= 0.1) score += 100;
        else if (diffKwh <= 1.0) score += 60 - diffKwh * 35;
        else score -= Math.min(50, diffKwh * 5);
      }
    } else {
      const diffKw = Math.abs(Number(variant.nominal_power_kw ?? 0) - targetKw);
      if (targetKw > 0) {
        if (diffKw <= 0.05) score += 100;
        else if (diffKw <= 0.5) score += 60 - diffKw * 40;
        else score -= Math.min(50, diffKw * 5);
      }
    }

    if (varModelNorm && targetModelNorm) {
      if (varModelNorm === targetModelNorm) score += 40;
      else if (
        varModelNorm.includes(targetModelNorm) ||
        targetModelNorm.includes(varModelNorm)
      ) {
        score += 25;
      } else {
        for (const token of targetTokens) {
          if (varModelNorm.includes(token)) score += 6;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIndex = idx;
    }
  });

  return variants.map((variant, idx) => ({
    ...variant,
    alreadyExists: false,
    selected: idx === bestIndex,
  }));
}

export function buildUpdatedStockItemFromDatasheet(params: {
  targetItem: OrnerStockItem;
  equipmentType: DatasheetEquipmentType;
  variant: ExtractedDatasheetModel;
  brandInput: string;
  distributorInput: string;
  supplierId?: string;
  registeredBrands: string[];
  suppliers: OrnerSupplier[];
  existingDistributors: string[];
  datasheet: PendingModuleDatasheet | null;
}): OrnerStockItem {
  const {
    targetItem,
    equipmentType,
    variant,
    brandInput,
    distributorInput,
    supplierId,
    registeredBrands,
    suppliers,
    existingDistributors,
    datasheet,
  } = params;

  const brandMatch = matchRegisteredBrand(brandInput, registeredBrands);
  const finalBrand = brandMatch.value || brandInput.trim() || targetItem.brand;
  const rawDist = distributorInput.trim();
  const supplierMatch = rawDist
    ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributors)
    : { name: '', supplierId, matched: false };
  const finalDistributor = supplierMatch.name || rawDist;
  const finalSupplierId = supplierMatch.supplierId ?? supplierId ?? targetItem.supplier_id;

  const existingDists = (targetItem.distributors ?? []).filter(
    (d) => d && d !== 'Cadastro manual',
  );
  const mergedDistributors = finalDistributor
    ? Array.from(new Set([finalDistributor, ...existingDists]))
    : existingDists.length > 0
      ? existingDists
      : targetItem.distributors ?? ['Cadastro manual'];

  const datasheetPatch = datasheet
    ? {
        datasheet_name: datasheet.name,
        datasheet_mime: datasheet.mimeType,
        datasheet_size_bytes: datasheet.sizeBytes,
        ...(datasheet.dataUrl ? { datasheet_data_url: datasheet.dataUrl } : {}),
      }
    : {};

  if (equipmentType === 'modulo') {
    const powerWp = Math.max(100, Math.round(variant.power_wp || targetItem.power_wp || 585));
    return {
      ...targetItem,
      category: 'modulo',
      brand: finalBrand,
      model: variant.model.trim() || targetItem.model,
      ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
      power_wp: powerWp,
      efficiency: variant.efficiency,
      temp_coeff_pmax:
        variant.temp_coeff_pmax > 0 ? -variant.temp_coeff_pmax : variant.temp_coeff_pmax,
      degradation_annual_pct: variant.degradation_annual_pct,
      area_m2: variant.area_m2,
      weight_kg: variant.weight_kg,
      technology: variant.technology,
      warranty_product_years: variant.warranty_product_years,
      warranty_performance_years: variant.warranty_performance_years,
      distributors: mergedDistributors,
      synced_at: new Date().toISOString(),
      ...datasheetPatch,
    };
  }

  if (equipmentType === 'bateria') {
    const capacityKwh = Math.max(
      0.5,
      Number(variant.capacity_kwh ?? targetItem.capacity_kwh ?? 5.12),
    );
    return {
      ...targetItem,
      category: 'bateria',
      brand: finalBrand,
      model: variant.model.trim() || targetItem.model,
      ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
      capacity_kwh: Number(capacityKwh.toFixed(2)),
      battery_voltage_v: Number(
        (variant.battery_voltage_v ?? targetItem.battery_voltage_v ?? 51.2).toFixed(1),
      ),
      battery_chemistry:
        variant.battery_chemistry?.trim() ||
        targetItem.battery_chemistry ||
        'LiFePO4 (Lítio)',
      dod_pct: Math.min(
        100,
        Math.max(50, Math.round(variant.dod_pct ?? targetItem.dod_pct ?? 90)),
      ),
      cycles: Math.max(500, Math.round(variant.cycles ?? targetItem.cycles ?? 6000)),
      warranty_years: Math.max(
        2,
        Math.round(variant.warranty_years ?? targetItem.warranty_years ?? 10),
      ),
      distributors: mergedDistributors,
      synced_at: new Date().toISOString(),
      ...datasheetPatch,
    };
  }

  const inverterTypeLabel: 'String' | 'Microinversor' | 'Híbrido' =
    equipmentType === 'micro'
      ? 'Microinversor'
      : equipmentType === 'hibrido'
        ? 'Híbrido'
        : 'String';
  const nominalKw = Math.max(
    0.2,
    Number(variant.nominal_power_kw ?? targetItem.nominal_power_kw ?? 5),
  );
  const maxDcKw = Math.max(
    nominalKw,
    Number(variant.max_dc_power_kw ?? targetItem.max_dc_power_kw ?? nominalKw * 1.35),
  );

  return {
    ...targetItem,
    category: 'inversor',
    brand: finalBrand,
    model: variant.model.trim() || targetItem.model,
    ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
    inverter_type: inverterTypeLabel,
    nominal_power_kw: Number(nominalKw.toFixed(2)),
    max_dc_power_kw: Number(maxDcKw.toFixed(2)),
    mppt_count: Math.max(
      1,
      Math.round(
        variant.mppt_count ?? targetItem.mppt_count ?? (equipmentType === 'micro' ? 4 : 2),
      ),
    ),
    inverter_efficiency_pct: Number(
      (
        variant.inverter_efficiency_pct ??
        targetItem.inverter_efficiency_pct ??
        (equipmentType === 'micro' ? 96.7 : 98.0)
      ).toFixed(1),
    ),
    voltage: variant.voltage ?? targetItem.voltage ?? '220V',
    phase: variant.phase ?? targetItem.phase ?? (nominalKw >= 12 ? 'trifasico' : 'monofasico'),
    warranty_years: Math.max(
      2,
      Math.round(
        variant.warranty_years ??
          targetItem.warranty_years ??
          (equipmentType === 'micro' ? 12 : 10),
      ),
    ),
    distributors: mergedDistributors,
    synced_at: new Date().toISOString(),
    ...datasheetPatch,
  };
}

