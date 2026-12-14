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
