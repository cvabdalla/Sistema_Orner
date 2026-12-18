import { GoogleGenAI } from '@google/genai';

export type EquipmentDatasheetCategory =
  | 'modulo'
  | 'string'
  | 'micro'
  | 'hibrido'
  | 'bateria';

export interface ModuleDatasheetAnalyzeInput {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
}

export interface EquipmentDatasheetAnalyzeInput {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  categoryHint?: 'auto' | EquipmentDatasheetCategory;
  modelHint?: string;
}

export interface NormalizedModuleVariant {
  brand: string;
  model: string;
  power_wp: number;
  technology: string;
  efficiency?: number;
  temp_coeff_pmax?: number;
  degradation_annual_pct?: number;
  area_m2?: number;
  weight_kg?: number;
  warranty_product_years?: number;
  warranty_performance_years?: number;
  notes?: string;
}

export interface NormalizedInverterDatasheetVariant {
  brand: string;
  model: string;
  inverter_type: 'String' | 'Microinversor' | 'Híbrido';
  nominal_power_kw: number;
  max_dc_power_kw: number;
  mppt_count: number;
  inverter_efficiency_pct: number;
  voltage: '127V' | '220V' | '380V';
  phase: 'monofasico' | 'bifasico' | 'trifasico';
  warranty_years: number;
  notes?: string;
}

export interface NormalizedBatteryDatasheetVariant {
  brand: string;
  model: string;
  capacity_kwh: number;
  battery_voltage_v: number;
  battery_chemistry:
    | 'LiFePO4 (Lítio)'
    | 'LiFePO4 Alta Tensão (HV)'
    | 'Íons de Lítio (NMC)'
    | 'Estacionária Chumbo-Ácido / AGM';
  dod_pct: number;
  cycles: number;
  warranty_years: number;
  notes?: string;
}

export interface DatasheetAnalyzeResult<T> {
  ok: boolean;
  statusCode: number;
  data?: T;
  error?: string;
}

interface RawExtractedModuleVariant {
  model?: string;
  power_wp?: number;
  efficiency?: number;
  technology?: string;
  temp_coeff_pmax?: number;
  degradation_annual_pct?: number;
  area_m2?: number;
  length_mm?: number;
  width_mm?: number;
  weight_kg?: number;
  warranty_product_years?: number;
  warranty_performance_years?: number;
  notes?: string;
}

interface RawExtractedModuleDatasheet extends RawExtractedModuleVariant {
  isSolarModuleDatasheet?: boolean;
  brand?: string;
  distributor?: string;
  available_powers_wp?: number[];
  models?: RawExtractedModuleVariant[];
}

const ALLOWED_DATASHEET_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_DATASHEET_BYTES = 10 * 1024 * 1024; // 10 MB

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no ambiente do servidor.',
    );
  }
  if (/[^\x21-\x7E]/.test(apiKey) || apiKey.includes('...')) {
    throw new Error(
      'A variável GEMINI_API_KEY configurada no servidor contém o rótulo mascarado ou caracteres inválidos em vez da chave real (que começa com "AIza..."). Copie a chave completa em aistudio.google.com/apikey e atualize a variável na Vercel.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeDatasheetMimeType(
  rawMime?: string,
  fileName?: string,
  rawBase64?: string,
): string {
  const mapAlias = (value: string): string => {
    const clean = value.split(';')[0].trim().toLowerCase();
    if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
    if (clean === 'image/x-png') return 'image/png';
    if (clean === 'application/x-pdf' || clean === 'application/acrobat') {
      return 'application/pdf';
    }
    return clean;
  };

  const direct = mapAlias(String(rawMime ?? ''));
  if (ALLOWED_DATASHEET_MIME_TYPES.has(direct)) return direct;

  if (rawBase64 && rawBase64.startsWith('data:')) {
    const header = rawBase64.slice(5, rawBase64.indexOf(','));
    const fromDataUrl = mapAlias(header);
    if (ALLOWED_DATASHEET_MIME_TYPES.has(fromDataUrl)) return fromDataUrl;
  }

  const lowerName = String(fileName ?? '').trim().toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';

  const cleanB64 = rawBase64?.includes(',')
    ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
    : String(rawBase64 ?? '').trim();
  if (cleanB64.startsWith('JVBERi0')) return 'application/pdf';
  if (cleanB64.startsWith('/9j/')) return 'image/jpeg';
  if (cleanB64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (cleanB64.startsWith('UklGR')) return 'image/webp';

  return direct;
}

function toSafePositive(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Não foi possível interpretar os dados extraídos do datasheet.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<
    string,
    unknown
  >;
}

function normalizeModuleTechnology(raw?: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('hjt') || s.includes('heterojunction')) return 'HJT Bifacial';
  if (s.includes('topcon')) return 'N-Type TOPCon';
  if (s.includes('n-type') && s.includes('bifac')) return 'N-Type Bifacial';
  if (s.includes('n-type')) return 'N-Type TOPCon';
  if (s.includes('perc')) return 'Monocristalino PERC';
  if (s.includes('bifac')) return 'N-Type Bifacial';
  return 'N-Type TOPCon';
}

function computeNormalizedModuleVariant(
  item: RawExtractedModuleVariant,
  defaults: {
    brand: string;
    modelBase: string;
    technology: string;
    tempCoeff?: number;
    degradation?: number;
    areaM2?: number;
    weightKg?: number;
    warrantyProd?: number;
    warrantyPerf?: number;
    notes?: string;
  },
): NormalizedModuleVariant | null {
  const rawPower = toSafePositive(item.power_wp);
  if (rawPower < 100 || rawPower > 1000) return null;
  const powerWp = Math.round(rawPower);

  const rawModel = String(item.model ?? '').trim().slice(0, 120);
  const model =
    rawModel ||
    (defaults.modelBase
      ? defaults.modelBase.includes(String(powerWp))
        ? defaults.modelBase
        : `${defaults.modelBase} ${powerWp}W`
      : `Módulo ${powerWp}W`);

  const rawEff = toSafePositive(item.efficiency);
  const efficiency =
    rawEff >= 14 && rawEff <= 29 ? Number(rawEff.toFixed(2)) : undefined;

  const rawTemp = Number(item.temp_coeff_pmax);
  let tempCoeff = defaults.tempCoeff;
  if (Number.isFinite(rawTemp) && rawTemp !== 0) {
    const neg = rawTemp > 0 ? -Math.abs(rawTemp) : rawTemp;
    if (neg >= -0.6 && neg <= -0.15) {
      tempCoeff = Number(neg.toFixed(2));
    }
  }

  const rawDeg = toSafePositive(item.degradation_annual_pct);
  const degradationAnnualPct =
    rawDeg >= 0.2 && rawDeg <= 1.0
      ? Number(rawDeg.toFixed(2))
      : defaults.degradation;

  const lengthMm = toSafePositive(item.length_mm);
  const widthMm = toSafePositive(item.width_mm);
  const computedArea =
    lengthMm >= 800 && lengthMm <= 3000 && widthMm >= 500 && widthMm <= 2000
      ? Number(((lengthMm * widthMm) / 1_000_000).toFixed(2))
      : 0;
  const rawArea = toSafePositive(item.area_m2);
  const areaM2 =
    computedArea >= 1.0 && computedArea <= 4.5
      ? computedArea
      : rawArea >= 1.0 && rawArea <= 4.5
        ? Number(rawArea.toFixed(2))
        : defaults.areaM2;

  const rawWeight = toSafePositive(item.weight_kg);
  const weightKg =
    rawWeight >= 8 && rawWeight <= 60
      ? Number(rawWeight.toFixed(1))
      : defaults.weightKg;

  const rawProdWarr = toSafePositive(item.warranty_product_years);
  const warrantyProductYears =
    rawProdWarr >= 5 && rawProdWarr <= 30
      ? Math.round(rawProdWarr)
      : defaults.warrantyProd;

  const rawPerfWarr = toSafePositive(item.warranty_performance_years);
  const warrantyPerformanceYears =
    rawPerfWarr >= 15 && rawPerfWarr <= 40
      ? Math.round(rawPerfWarr)
      : defaults.warrantyPerf;

  const technology = item.technology
    ? normalizeModuleTechnology(item.technology)
    : defaults.technology;

  const notes =
    String(item.notes ?? '').trim().slice(0, 140) || defaults.notes;

  return {
    brand: defaults.brand,
    model,
    power_wp: powerWp,
    technology,
    efficiency,
    temp_coeff_pmax: tempCoeff,
    degradation_annual_pct: degradationAnnualPct,
    area_m2: areaM2,
    weight_kg: weightKg,
    warranty_product_years: warrantyProductYears,
    warranty_performance_years: warrantyPerformanceYears,
    notes,
  };
}

function normalizeEquipmentCategory(
  raw: unknown,
  hint?: string,
): EquipmentDatasheetCategory {
  const s = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (s.includes('bater') || s.includes('battery') || s.includes('bess') || s.includes('ess') || s.includes('lifepo')) {
    return 'bateria';
  }
  if (s.includes('micro') || s.includes('mlpe')) return 'micro';
  if (s.includes('hibrid') || s.includes('hybrid')) return 'hibrido';
  if (s.includes('string') || s.includes('inversor') || s.includes('inverter')) {
    return 'string';
  }
  if (s.includes('modul') || s.includes('placa') || s.includes('panel')) {
    return 'modulo';
  }
  if (
    hint === 'modulo' ||
    hint === 'string' ||
    hint === 'micro' ||
    hint === 'hibrido' ||
    hint === 'bateria'
  ) {
    return hint;
  }
  return 'string';
}

function normalizeDatasheetVoltage(raw: unknown): '127V' | '220V' | '380V' {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s.includes('380') || s.includes('400')) return '380V';
  if (s.includes('127') || s.includes('110') || s.includes('120')) return '127V';
  return '220V';
}

function normalizeDatasheetPhase(
  raw: unknown,
  nominalPowerKw: number,
  voltage: '127V' | '220V' | '380V',
): 'monofasico' | 'bifasico' | 'trifasico' {
  const s = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (s.includes('tri') || s.includes('3f') || s.includes('three')) return 'trifasico';
  if (s.includes('bi') || s.includes('2f') || s.includes('split')) return 'bifasico';
  if (s.includes('mono') || s.includes('1f') || s.includes('single')) return 'monofasico';
  if (voltage === '380V' || nominalPowerKw >= 12) return 'trifasico';
  return 'monofasico';
}

function normalizeBatteryChemistry(
  raw: unknown,
  voltageV: number,
): NormalizedBatteryDatasheetVariant['battery_chemistry'] {
  const s = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (
    s.includes('chumbo') ||
    s.includes('lead') ||
    s.includes('agm') ||
    s.includes('gel') ||
    s.includes('estacionar')
  ) {
    return 'Estacionária Chumbo-Ácido / AGM';
  }
  if (s.includes('nmc') || s.includes('nca')) {
    return 'Íons de Lítio (NMC)';
  }
  if (
    s.includes('alta tensao') ||
    s.includes('high voltage') ||
    /\bhv\b/.test(s) ||
    voltageV >= 100
  ) {
    return 'LiFePO4 Alta Tensão (HV)';
  }
  return 'LiFePO4 (Lítio)';
}

async function runGeminiDatasheetExtraction(
  mimeType: string,
  cleanBase64: string,
  prompt: string,
  schema: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const ai = createGeminiClient();
  const mediaBlock =
    mimeType === 'application/pdf'
      ? { type: 'document' as const, mime_type: 'application/pdf', data: cleanBase64 }
      : { type: 'image' as const, mime_type: mimeType, data: cleanBase64 };

  const candidateModels: Array<{ model: string; thinkingLow: boolean }> = [
    { model: 'gemini-4-hydrogen', thinkingLow: true },
    { model: 'gemini-3.5-flash-lite', thinkingLow: false },
    { model: 'gemini-helium', thinkingLow: false },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < candidateModels.length; i += 1) {
    const candidate = candidateModels[i];
    try {
      const interaction = await ai.interactions.create({
        model: candidate.model,
        input: [mediaBlock, { type: 'text', text: prompt }],
        store: false,
        ...(candidate.thinkingLow
          ? { generation_config: { thinking_level: 'low' as const } }
          : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });
      const rawText = interaction.output_text?.trim() ?? '';
      if (!rawText) {
        throw new Error('Nenhuma resposta obtida na leitura do datasheet.');
      }
      return extractJsonObject(rawText);
    } catch (err) {
      lastErr = err;
      const msgUpper = err instanceof Error ? err.message.toUpperCase() : '';
      const isFatalAuth =
        msgUpper.includes('GEMINI_API_KEY') ||
        msgUpper.includes('RÓTULO MASCARADO') ||
        msgUpper.includes('CARACTERES INVÁLIDOS') ||
        msgUpper.includes('PERMISSION_DENIED') ||
        msgUpper.includes('API_KEY_INVALID') ||
        msgUpper.includes('403');
      if (isFatalAuth || i === candidateModels.length - 1) {
        throw err;
      }
    }
  }

  throw lastErr ?? new Error('Nenhuma resposta obtida na leitura do datasheet.');
}

function mapDatasheetError<T>(err: unknown, logTag: string): DatasheetAnalyzeResult<T> {
  const rawMsg =
    err instanceof Error
      ? err.message
      : 'Erro inesperado ao ler o datasheet do equipamento.';
  const upper = rawMsg.toUpperCase();

  if (upper.includes('RÓTULO MASCARADO') || upper.includes('CARACTERES INVÁLIDOS')) {
    console.warn(`[${logTag}] GEMINI_API_KEY inválida/mascarada.`);
    return { ok: false, statusCode: 500, error: rawMsg };
  }
  if (upper.includes('GEMINI_API_KEY')) {
    console.warn(`[${logTag}] GEMINI_API_KEY não configurada.`);
    return {
      ok: false,
      statusCode: 500,
      error:
        'A chave GEMINI_API_KEY não está configurada no servidor. Verifique as variáveis de ambiente e tente novamente.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return {
      ok: false,
      statusCode: 429,
      error:
        'Limite de cota da API atingido no momento (429). O datasheet foi anexado e você pode preencher os campos manualmente ou tentar novamente em instantes.',
    };
  }
  if (
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('HIGH DEMAND')
  ) {
    return {
      ok: false,
      statusCode: 503,
      error:
        'Serviço de leitura automática com alta demanda temporária. Tente novamente em instantes ou preencha os campos manualmente.',
    };
  }
  if (
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('403')
  ) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Chave de API sem permissão ou inválida. Verifique a configuração de GEMINI_API_KEY no servidor.',
    };
  }
  console.error(`[${logTag}]`, rawMsg);
  return {
    ok: false,
    statusCode: 500,
    error: `Não foi possível extrair os dados automaticamente agora (${rawMsg.slice(0, 140)}). O datasheet segue anexado para preenchimento manual.`,
  };
}

export async function analyzeModuleDatasheet(
  input: ModuleDatasheetAnalyzeInput,
): Promise<DatasheetAnalyzeResult<Record<string, unknown>>> {
  try {
    const fileName = String(input.fileName ?? 'datasheet-modulo')
      .trim()
      .slice(0, 140);
    const rawBase64 = String(input.base64Data ?? '').trim();
    const mimeType = normalizeDatasheetMimeType(
      input.mimeType,
      fileName,
      rawBase64,
    );

    if (!ALLOWED_DATASHEET_MIME_TYPES.has(mimeType)) {
      return {
        ok: false,
        statusCode: 400,
        error:
          'Formato de arquivo não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      };
    }

    const cleanBase64 = rawBase64.includes(',')
      ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
      : rawBase64;
    if (!cleanBase64) {
      return { ok: false, statusCode: 400, error: 'Conteúdo do arquivo vazio.' };
    }

    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > MAX_DATASHEET_BYTES) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      };
    }

    const prompt = `Você é um engenheiro fotovoltaico especialista em leitura de datasheets técnicos de módulos fotovoltaicos (placas solares).

Analise o documento enviado (PDF ou imagem de datasheet de módulo solar) e extraia com máxima precisão as especificações técnicas em STC (Standard Test Conditions).

MUITO IMPORTANTE: Datasheets de fabricantes frequentemente trazem uma tabela com VÁRIOS modelos/potências no mesmo arquivo (ex.: 575W, 580W, 585W, 590W, 595W ou códigos diferentes como JKM575N-72HL4-BDV, JKM580N-72HL4-BDV, etc.). Você DEVE listar CADA modelo/potência individualmente no array "models", com a respectiva eficiência STC (%) e especificações exatas de cada coluna!

Instruções:
1. Defina "isSolarModuleDatasheet": true somente se o arquivo for de fato um datasheet/ficha técnica ou etiqueta de módulo fotovoltaico (placa solar); caso contrário false.
2. "brand": nome limpo do fabricante (ex.: "Jinko Solar", "Canadian Solar", "LONGi", "Trina Solar", "JA Solar", "DMEGC", "Risen Energy", "Astronergy", "Era Solar", "BYD", "WEG").
3. "distributor": se o documento mencionar algum distribuidor/fornecedor brasileiro (ex.: "Aldo Solar", "BelEnergy", "WEG Solar", "Edeltec", "Fotus", "Fortlev Solar", "Solfácil"), informe aqui; caso contrário "".
4. "models": array contendo TODOS os modelos/variações de potência presentes na tabela STC do datasheet (do menor para o maior Wp). Para CADA item de "models":
   - "model": nome/código comercial individual daquela placa incluindo sua potência (ex.: "Tiger Neo N-Type 575W (JKM575N-72HL4-BDV)" ou "Hi-MO 7 600W"). Se houver código único por coluna na tabela, use-o claramente.
   - "power_wp": potência nominal STC (Pmax) em Wp daquela coluna (ex.: 575).
   - "efficiency": eficiência STC (%) exata daquela coluna (ex.: 22.26).
   - "technology": tecnologia celular ("N-Type TOPCon", "N-Type Bifacial", "Monocristalino PERC" ou "HJT Bifacial").
   - "temp_coeff_pmax": coeficiente de temperatura de Pmax (%/°C), SEMPRE negativo (ex.: -0.29).
   - "degradation_annual_pct": degradação anual linear em %/ano (ex.: 0.40 ou 0.55).
   - "length_mm", "width_mm" e "area_m2": dimensões externas em mm e área em m² (ex.: 2278 × 1134 mm = 2.58 m²).
   - "weight_kg": peso em kg (ex.: 32.0).
   - "warranty_product_years": anos de garantia de produto (ex.: 12 ou 15).
   - "warranty_performance_years": anos de garantia linear de geração (ex.: 25 ou 30).
   - "notes": breve resumo técnico em português (até 90 caracteres).
5. Preencha também os campos principais na raiz com os dados do modelo mais representativo.
6. Use 0 para valores numéricos ausentes e "" para textos ausentes.`;

    const schema = {
      type: 'object',
      properties: {
        isSolarModuleDatasheet: { type: 'boolean' },
        brand: { type: 'string' },
        distributor: { type: 'string' },
        model: { type: 'string' },
        power_wp: { type: 'number' },
        available_powers_wp: { type: 'array', items: { type: 'number' } },
        technology: { type: 'string' },
        efficiency: { type: 'number' },
        temp_coeff_pmax: { type: 'number' },
        degradation_annual_pct: { type: 'number' },
        area_m2: { type: 'number' },
        length_mm: { type: 'number' },
        width_mm: { type: 'number' },
        weight_kg: { type: 'number' },
        warranty_product_years: { type: 'number' },
        warranty_performance_years: { type: 'number' },
        notes: { type: 'string' },
        models: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              model: { type: 'string' },
              power_wp: { type: 'number' },
              efficiency: { type: 'number' },
              technology: { type: 'string' },
              temp_coeff_pmax: { type: 'number' },
              degradation_annual_pct: { type: 'number' },
              area_m2: { type: 'number' },
              length_mm: { type: 'number' },
              width_mm: { type: 'number' },
              weight_kg: { type: 'number' },
              warranty_product_years: { type: 'number' },
              warranty_performance_years: { type: 'number' },
              notes: { type: 'string' },
            },
            required: ['model', 'power_wp'],
          },
        },
      },
      required: ['isSolarModuleDatasheet', 'brand', 'model', 'power_wp', 'models'],
    };

    const extracted = (await runGeminiDatasheetExtraction(
      mimeType,
      cleanBase64,
      prompt,
      schema,
    )) as unknown as RawExtractedModuleDatasheet;

    const brand = String(extracted.brand ?? '').trim().slice(0, 80);
    const distributor =
      String(extracted.distributor ?? '').trim().slice(0, 80) || undefined;
    const rootModel = String(extracted.model ?? '').trim().slice(0, 120);
    const rawPower = toSafePositive(extracted.power_wp);

    if (
      extracted.isSolarModuleDatasheet === false &&
      !brand &&
      !rootModel &&
      rawPower === 0 &&
      (!Array.isArray(extracted.models) || extracted.models.length === 0)
    ) {
      return {
        ok: false,
        statusCode: 422,
        error:
          'O arquivo enviado não foi reconhecido como um datasheet de módulo fotovoltaico. O arquivo pode continuar anexado para preenchimento manual.',
      };
    }

    const rawTemp = Number(extracted.temp_coeff_pmax);
    let rootTempCoeff: number | undefined;
    if (Number.isFinite(rawTemp) && rawTemp !== 0) {
      const neg = rawTemp > 0 ? -Math.abs(rawTemp) : rawTemp;
      if (neg >= -0.6 && neg <= -0.15) rootTempCoeff = Number(neg.toFixed(2));
    }

    const rawDeg = toSafePositive(extracted.degradation_annual_pct);
    const rootDegradation =
      rawDeg >= 0.2 && rawDeg <= 1.0 ? Number(rawDeg.toFixed(2)) : undefined;

    const lengthMm = toSafePositive(extracted.length_mm);
    const widthMm = toSafePositive(extracted.width_mm);
    const computedArea =
      lengthMm >= 800 && lengthMm <= 3000 && widthMm >= 500 && widthMm <= 2000
        ? Number(((lengthMm * widthMm) / 1_000_000).toFixed(2))
        : 0;
    const rawArea = toSafePositive(extracted.area_m2);
    const rootAreaM2 =
      computedArea >= 1.0 && computedArea <= 4.5
        ? computedArea
        : rawArea >= 1.0 && rawArea <= 4.5
          ? Number(rawArea.toFixed(2))
          : undefined;

    const rawWeight = toSafePositive(extracted.weight_kg);
    const rootWeightKg =
      rawWeight >= 8 && rawWeight <= 60 ? Number(rawWeight.toFixed(1)) : undefined;

    const rawProdWarr = toSafePositive(extracted.warranty_product_years);
    const rootWarrantyProd =
      rawProdWarr >= 5 && rawProdWarr <= 30 ? Math.round(rawProdWarr) : undefined;

    const rawPerfWarr = toSafePositive(extracted.warranty_performance_years);
    const rootWarrantyPerf =
      rawPerfWarr >= 15 && rawPerfWarr <= 40 ? Math.round(rawPerfWarr) : undefined;

    const rootTechnology = normalizeModuleTechnology(extracted.technology);
    const rootNotes = String(extracted.notes ?? '').trim().slice(0, 140) || undefined;

    const variantDefaults = {
      brand,
      modelBase: rootModel,
      technology: rootTechnology,
      tempCoeff: rootTempCoeff,
      degradation: rootDegradation,
      areaM2: rootAreaM2,
      weightKg: rootWeightKg,
      warrantyProd: rootWarrantyProd,
      warrantyPerf: rootWarrantyPerf,
      notes: rootNotes,
    };

    const variantsMap = new Map<string, NormalizedModuleVariant>();
    if (Array.isArray(extracted.models)) {
      for (const rawVariant of extracted.models) {
        if (!rawVariant || typeof rawVariant !== 'object') continue;
        const normalized = computeNormalizedModuleVariant(
          rawVariant,
          variantDefaults,
        );
        if (!normalized) continue;
        const dedupeKey = `${normalized.model.toLowerCase()}__${normalized.power_wp}`;
        if (!variantsMap.has(dedupeKey)) {
          variantsMap.set(dedupeKey, normalized);
        }
      }
    }

    if (variantsMap.size <= 1 && Array.isArray(extracted.available_powers_wp)) {
      const powers = Array.from(
        new Set(
          extracted.available_powers_wp
            .map((n) => Math.round(Number(n)))
            .filter((n) => Number.isFinite(n) && n >= 100 && n <= 1000),
        ),
      ).sort((a, b) => a - b);

      if (powers.length > 1) {
        for (const wp of powers) {
          const derivedEff =
            rootAreaM2 && rootAreaM2 > 0
              ? Number(((wp / (rootAreaM2 * 1000)) * 100).toFixed(2))
              : undefined;
          const cleanBase = rootModel.replace(/\b\d{3,4}\s*Wp?\b/gi, '').trim();
          const modelLabel = cleanBase ? `${cleanBase} ${wp}W` : `Módulo ${wp}W`;
          const variant = computeNormalizedModuleVariant(
            { model: modelLabel, power_wp: wp, efficiency: derivedEff },
            variantDefaults,
          );
          if (variant) {
            const key = `${variant.model.toLowerCase()}__${variant.power_wp}`;
            if (!variantsMap.has(key)) variantsMap.set(key, variant);
          }
        }
      }
    }

    if (variantsMap.size === 0) {
      const fallbackVariant = computeNormalizedModuleVariant(
        extracted,
        variantDefaults,
      );
      if (fallbackVariant) {
        variantsMap.set(
          `${fallbackVariant.model.toLowerCase()}__${fallbackVariant.power_wp}`,
          fallbackVariant,
        );
      }
    }

    const models = Array.from(variantsMap.values()).sort(
      (a, b) => a.power_wp - b.power_wp,
    );
    const primary = models[models.length - 1];
    const availablePowers = Array.from(new Set(models.map((m) => m.power_wp))).sort(
      (a, b) => a - b,
    );

    return {
      ok: true,
      statusCode: 200,
      data: {
        fileName,
        brand: brand || undefined,
        distributor,
        model: primary?.model ?? (rootModel || undefined),
        power_wp:
          primary?.power_wp ??
          (rawPower >= 100 && rawPower <= 1000 ? Math.round(rawPower) : undefined),
        available_powers_wp:
          availablePowers.length > 1 ? availablePowers : undefined,
        technology: primary?.technology ?? rootTechnology,
        efficiency:
          primary?.efficiency ??
          (toSafePositive(extracted.efficiency) >= 14
            ? Number(toSafePositive(extracted.efficiency).toFixed(2))
            : undefined),
        temp_coeff_pmax: primary?.temp_coeff_pmax ?? rootTempCoeff,
        degradation_annual_pct:
          primary?.degradation_annual_pct ?? rootDegradation,
        area_m2: primary?.area_m2 ?? rootAreaM2,
        weight_kg: primary?.weight_kg ?? rootWeightKg,
        warranty_product_years:
          primary?.warranty_product_years ?? rootWarrantyProd,
        warranty_performance_years:
          primary?.warranty_performance_years ?? rootWarrantyPerf,
        notes: primary?.notes ?? rootNotes,
        models,
      },
    };
  } catch (err) {
    return mapDatasheetError(err, 'solar-module/analyze-datasheet');
  }
}

export async function analyzeEquipmentDatasheet(
  input: EquipmentDatasheetAnalyzeInput,
): Promise<DatasheetAnalyzeResult<Record<string, unknown>>> {
  try {
    const fileName = String(input.fileName ?? 'datasheet-equipamento')
      .trim()
      .slice(0, 140);
    const rawBase64 = String(input.base64Data ?? '').trim();
    const mimeType = normalizeDatasheetMimeType(
      input.mimeType,
      fileName,
      rawBase64,
    );
    const categoryHint = input.categoryHint ?? 'auto';
    const modelHint = String(input.modelHint ?? '').trim().slice(0, 120);

    if (!ALLOWED_DATASHEET_MIME_TYPES.has(mimeType)) {
      return {
        ok: false,
        statusCode: 400,
        error:
          'Formato de arquivo não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      };
    }

    const cleanBase64 = rawBase64.includes(',')
      ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
      : rawBase64;
    if (!cleanBase64) {
      return { ok: false, statusCode: 400, error: 'Conteúdo do arquivo vazio.' };
    }

    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > MAX_DATASHEET_BYTES) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      };
    }

    const hintBlock = [
      categoryHint !== 'auto'
        ? `Dica de categoria informada pelo usuário: "${categoryHint}" (use como referência, mas corrija se o documento claramente for outra categoria — por exemplo, se o usuário estiver cadastrando um sistema híbrido e anexar um datasheet de bateria, classifique como "bateria").`
        : '',
      modelHint
        ? `O usuário mencionou o modelo/termo "${modelHint}", mas você DEVE extrair TODOS os modelos/colunas presentes na tabela técnica do datasheet para que ele possa selecionar quais deseja importar.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const prompt = `Você é um engenheiro fotovoltaico especialista em leitura de datasheets técnicos de equipamentos solares:
- Módulos fotovoltaicos (placas solares) → equipmentType = "modulo"
- Inversores string on-grid → equipmentType = "string"
- Microinversores (MLPE) → equipmentType = "micro"
- Inversores híbridos (com suporte a bateria / armazenamento) → equipmentType = "hibrido"
- Baterias solares / bancos de armazenamento de energia (LFP, LiFePO4, HV, NMC, BESS, estacionárias) → equipmentType = "bateria"

${hintBlock}

Analise o documento enviado (PDF ou imagem de datasheet) e extraia com máxima precisão TODOS os modelos/variações presentes na tabela técnica.

MUITO IMPORTANTE:
- Datasheets de inversores/microinversores/híbridos costumam trazer VÁRIOS modelos em colunas (ex.: MIN 3000TL-X, MIN 4000TL-X, MIN 5000TL-X, MIN 6000TL-X; SUN-5K-SG03LP1, SUN-6K-SG03LP1, SUN-8K-SG01LP1; SUN-M160G4, SUN-M180G4, SUN-M200G4, SUN-M225G4). Liste CADA modelo individualmente no array "inverter_models".
- Datasheets de baterias solares costumam trazer VÁRIOS modelos/capacidades (ex.: SE-G5.1 Pro-B 5.12 kWh, RW-M6.1 6.14 kWh, BOS-G 15.36 kWh / 20.48 kWh / 25.6 kWh, US3000C / US5000). Liste CADA modelo/capacidade individualmente no array "battery_models".
- Se um mesmo documento trouxer tanto inversor híbrido quanto baterias (catálogo combinado), preencha AMBOS os arrays ("inverter_models" e "battery_models")!
- Datasheets de módulos trazem várias potências em colunas (575W, 580W, 585W...). Liste CADA potência individualmente em "module_models".

Regras de preenchimento:
1. "isSolarEquipmentDatasheet": true somente se o documento for de fato uma ficha técnica / datasheet / etiqueta de módulo solar, inversor string, microinversor, inversor híbrido ou bateria solar; caso contrário false.
2. "equipmentType": exatamente um entre "modulo", "string", "micro", "hibrido" ou "bateria".
3. "brand": nome limpo do fabricante (ex.: "Growatt", "Deye", "Sungrow", "Hoymiles", "GoodWe", "Solis", "WEG", "Fronius", "APsystems", "Dyness", "Pylontech", "BYD", "Intelbras", "Huawei", "Jinko Solar", "LONGi", "Canadian Solar").
4. "distributor": se mencionar distribuidor brasileiro (ex.: "Aldo Solar", "BelEnergy", "WEG Solar", "Edeltec", "Fotus", "Fortlev Solar", "Solfácil"), informe; senão "".
5. Para "module_models" (ordenado por power_wp crescente):
   - model, power_wp (Wp), efficiency (%), technology, temp_coeff_pmax (negativo), degradation_annual_pct, length_mm, width_mm, area_m2, weight_kg, warranty_product_years, warranty_performance_years, notes.
6. Para "inverter_models" (ordenado por nominal_power_kw crescente):
   - model (código comercial exato da coluna, ex.: "SUN-6K-SG03LP1-EU" ou "HMS-2000W-4T"),
   - inverter_subtype: "String", "Microinversor" ou "Híbrido",
   - nominal_power_kw (potência nominal CA de saída em kW — se estiver em W como 2250W ou 6000W, converta para kW: 2.25 ou 6.0!),
   - max_dc_power_kw (potência máxima recomendada de entrada CC/FV em kW — em microinversores de 4 entradas de 650W, some as entradas: ex. 2.60 kW),
   - mppt_count (número de MPPTs em inversores string/híbridos; em microinversores, informe sempre a quantidade TOTAL de placas/entradas FV suportadas pelo microinversor — ex.: 4 para microinversores 4-em-1),
   - inverter_efficiency_pct (eficiência máxima %, ex.: 98.4 ou 96.7),
   - voltage ("127V", "220V" ou "380V"),
   - phase ("monofasico", "bifasico" ou "trifasico"),
   - warranty_years (anos de garantia),
   - notes (resumo curto em português).
7. Para "battery_models" (ordenado por capacity_kwh crescente):
   - model (código comercial exato da coluna, ex.: "SE-G5.1 Pro-B", "US5000", "Battery-Box Premium HVS 10.2"),
   - capacity_kwh (capacidade nominal total de energia em kWh — ATENÇÃO: se estiver em Wh como 5120 Wh, converta para 5.12 kWh! Se informar apenas tensão e Ah, calcule V × Ah / 1000),
   - battery_voltage_v (tensão nominal em Volts, ex.: 51.2, 48, 204.8, 384),
   - battery_chemistry ("LiFePO4 (Lítio)", "LiFePO4 Alta Tensão (HV)", "Íons de Lítio (NMC)" ou "Estacionária Chumbo-Ácido / AGM"),
   - dod_pct (profundidade de descarga útil DoD em %, ex.: 90 ou 95),
   - cycles (ciclos de vida útil, ex.: 6000 ou 8000),
   - warranty_years (anos de garantia, ex.: 10),
   - notes (resumo curto em português, ex.: "51,2V · 100Ah · IP20 · 6000 ciclos").
8. Use 0 para números ausentes e "" para textos ausentes.`;

    const jsonSchema = {
      type: 'object',
      properties: {
        isSolarEquipmentDatasheet: { type: 'boolean' },
        equipmentType: {
          type: 'string',
          enum: ['modulo', 'string', 'micro', 'hibrido', 'bateria'],
        },
        brand: { type: 'string' },
        distributor: { type: 'string' },
        module_models: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              model: { type: 'string' },
              power_wp: { type: 'number' },
              efficiency: { type: 'number' },
              technology: { type: 'string' },
              temp_coeff_pmax: { type: 'number' },
              degradation_annual_pct: { type: 'number' },
              length_mm: { type: 'number' },
              width_mm: { type: 'number' },
              area_m2: { type: 'number' },
              weight_kg: { type: 'number' },
              warranty_product_years: { type: 'number' },
              warranty_performance_years: { type: 'number' },
              notes: { type: 'string' },
            },
            required: ['model', 'power_wp'],
          },
        },
        inverter_models: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              model: { type: 'string' },
              inverter_subtype: { type: 'string' },
              nominal_power_kw: { type: 'number' },
              max_dc_power_kw: { type: 'number' },
              mppt_count: { type: 'number' },
              inverter_efficiency_pct: { type: 'number' },
              voltage: { type: 'string' },
              phase: { type: 'string' },
              warranty_years: { type: 'number' },
              notes: { type: 'string' },
            },
            required: ['model', 'nominal_power_kw'],
          },
        },
        battery_models: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              model: { type: 'string' },
              capacity_kwh: { type: 'number' },
              battery_voltage_v: { type: 'number' },
              battery_chemistry: { type: 'string' },
              dod_pct: { type: 'number' },
              cycles: { type: 'number' },
              warranty_years: { type: 'number' },
              notes: { type: 'string' },
            },
            required: ['model', 'capacity_kwh'],
          },
        },
      },
      required: ['isSolarEquipmentDatasheet', 'equipmentType', 'brand'],
    };

    const extracted = await runGeminiDatasheetExtraction(
      mimeType,
      cleanBase64,
      prompt,
      jsonSchema,
    );

    const brand = String(extracted.brand ?? '').trim().slice(0, 80);
    const distributor =
      String(extracted.distributor ?? '').trim().slice(0, 80) || undefined;
    const rawModuleModels = Array.isArray(extracted.module_models)
      ? (extracted.module_models as Array<RawExtractedModuleVariant>)
      : [];
    const rawInverterModels = Array.isArray(extracted.inverter_models)
      ? (extracted.inverter_models as Array<Record<string, unknown>>)
      : [];
    const rawBatteryModels = Array.isArray(extracted.battery_models)
      ? (extracted.battery_models as Array<Record<string, unknown>>)
      : [];

    let equipmentType = normalizeEquipmentCategory(
      extracted.equipmentType,
      categoryHint,
    );

    if (
      equipmentType === 'modulo' &&
      rawModuleModels.length === 0 &&
      rawBatteryModels.length > 0 &&
      rawInverterModels.length === 0
    ) {
      equipmentType = 'bateria';
    } else if (
      equipmentType === 'modulo' &&
      rawModuleModels.length === 0 &&
      rawInverterModels.length > 0
    ) {
      equipmentType =
        categoryHint === 'string' ||
        categoryHint === 'micro' ||
        categoryHint === 'hibrido'
          ? categoryHint
          : 'string';
    } else if (
      equipmentType !== 'bateria' &&
      rawBatteryModels.length > 0 &&
      rawInverterModels.length === 0 &&
      rawModuleModels.length === 0
    ) {
      equipmentType = 'bateria';
    } else if (
      equipmentType === 'bateria' &&
      rawBatteryModels.length === 0 &&
      rawInverterModels.length > 0
    ) {
      equipmentType =
        categoryHint === 'micro' || categoryHint === 'string'
          ? categoryHint
          : 'hibrido';
    } else if (
      equipmentType !== 'modulo' &&
      rawInverterModels.length === 0 &&
      rawBatteryModels.length === 0 &&
      rawModuleModels.length > 0
    ) {
      equipmentType = 'modulo';
    }

    if (
      extracted.isSolarEquipmentDatasheet === false &&
      !brand &&
      rawModuleModels.length === 0 &&
      rawInverterModels.length === 0 &&
      rawBatteryModels.length === 0
    ) {
      return {
        ok: false,
        statusCode: 422,
        error:
          'O arquivo enviado não foi reconhecido como datasheet de equipamento fotovoltaico (módulo, inversor, microinversor, híbrido ou bateria).',
      };
    }

    // Normaliza módulos (se houver)
    const moduleMap = new Map<string, NormalizedModuleVariant>();
    for (const rawItem of rawModuleModels) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const normalized = computeNormalizedModuleVariant(rawItem, {
        brand,
        modelBase: '',
        technology: 'N-Type TOPCon',
      });
      if (!normalized) continue;
      const key = `${normalized.model.toLowerCase()}__${normalized.power_wp}`;
      if (!moduleMap.has(key)) moduleMap.set(key, normalized);
    }
    const models = Array.from(moduleMap.values()).sort(
      (a, b) => a.power_wp - b.power_wp,
    );

    // Normaliza inversores (se houver)
    const defaultInverterTypeLabel: 'String' | 'Microinversor' | 'Híbrido' =
      equipmentType === 'micro'
        ? 'Microinversor'
        : equipmentType === 'hibrido'
          ? 'Híbrido'
          : 'String';

    const invMap = new Map<string, NormalizedInverterDatasheetVariant>();
    for (const rawItem of rawInverterModels) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const modelName = String(rawItem.model ?? '').trim().slice(0, 120);
      let nominalKw = toSafePositive(rawItem.nominal_power_kw);
      if (nominalKw > 250) {
        nominalKw = Number((nominalKw / 1000).toFixed(2));
      } else {
        nominalKw = Number(nominalKw.toFixed(2));
      }
      if (!modelName || nominalKw < 0.2 || nominalKw > 250) continue;

      const subtypeRaw = String(rawItem.inverter_subtype ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const itemInverterType: 'String' | 'Microinversor' | 'Híbrido' =
        subtypeRaw.includes('micro')
          ? 'Microinversor'
          : subtypeRaw.includes('hibrid') || subtypeRaw.includes('hybrid')
            ? 'Híbrido'
            : subtypeRaw.includes('string')
              ? 'String'
              : defaultInverterTypeLabel;
      const isMicroItem = itemInverterType === 'Microinversor';

      let maxDcKw = toSafePositive(rawItem.max_dc_power_kw);
      if (maxDcKw > 400) {
        maxDcKw = Number((maxDcKw / 1000).toFixed(2));
      } else {
        maxDcKw = Number(maxDcKw.toFixed(2));
      }
      if (maxDcKw < nominalKw * 0.8 || maxDcKw > nominalKw * 2.5) {
        maxDcKw = Number((nominalKw * (isMicroItem ? 1.3 : 1.4)).toFixed(2));
      }

      const rawMppt = Math.round(toSafePositive(rawItem.mppt_count));
      let mpptCount =
        rawMppt >= 1 && rawMppt <= 24
          ? rawMppt
          : isMicroItem
            ? nominalKw >= 1.5
              ? 4
              : 2
            : nominalKw >= 15
              ? 3
              : 2;
      if (isMicroItem && nominalKw >= 1.5 && mpptCount <= 2) {
        mpptCount = 4;
      }

      const rawEff = toSafePositive(rawItem.inverter_efficiency_pct);
      const effPct =
        rawEff >= 90 && rawEff <= 99.8
          ? Number(rawEff.toFixed(1))
          : isMicroItem
            ? 96.7
            : itemInverterType === 'Híbrido'
              ? 97.6
              : 98.0;

      const voltage = normalizeDatasheetVoltage(rawItem.voltage);
      const phase = normalizeDatasheetPhase(rawItem.phase, nominalKw, voltage);
      const rawWarr = Math.round(toSafePositive(rawItem.warranty_years));
      const warrantyYears =
        rawWarr >= 2 && rawWarr <= 25
          ? rawWarr
          : isMicroItem
            ? 12
            : itemInverterType === 'Híbrido'
              ? 5
              : 10;
      const notes =
        String(rawItem.notes ?? '').trim().slice(0, 140) || undefined;

      const key = `${modelName.toLowerCase()}__${nominalKw}`;
      if (!invMap.has(key)) {
        invMap.set(key, {
          brand,
          model: modelName,
          inverter_type: itemInverterType,
          nominal_power_kw: nominalKw,
          max_dc_power_kw: maxDcKw,
          mppt_count: mpptCount,
          inverter_efficiency_pct: effPct,
          voltage,
          phase,
          warranty_years: warrantyYears,
          notes,
        });
      }
    }
    const inverterModels = Array.from(invMap.values()).sort(
      (a, b) => a.nominal_power_kw - b.nominal_power_kw,
    );

    // Normaliza baterias (se houver)
    const batMap = new Map<string, NormalizedBatteryDatasheetVariant>();
    for (const rawItem of rawBatteryModels) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const modelName = String(rawItem.model ?? '').trim().slice(0, 120);
      let capacityKwh = toSafePositive(rawItem.capacity_kwh);
      if (capacityKwh > 250) {
        capacityKwh = Number((capacityKwh / 1000).toFixed(2));
      } else {
        capacityKwh = Number(capacityKwh.toFixed(2));
      }
      if (!modelName || capacityKwh < 0.3 || capacityKwh > 250) continue;

      const rawVolt = toSafePositive(rawItem.battery_voltage_v);
      const batteryVoltageV =
        rawVolt >= 10 && rawVolt <= 1200 ? Number(rawVolt.toFixed(1)) : 51.2;

      const chemistry = normalizeBatteryChemistry(
        rawItem.battery_chemistry,
        batteryVoltageV,
      );
      const isLeadAcid = chemistry.includes('Estacionária');

      const rawDod = toSafePositive(rawItem.dod_pct);
      const dodPct =
        rawDod >= 40 && rawDod <= 100
          ? Math.round(rawDod)
          : isLeadAcid
            ? 50
            : 90;

      const rawCycles = Math.round(toSafePositive(rawItem.cycles));
      const cycles =
        rawCycles >= 300 && rawCycles <= 20000
          ? rawCycles
          : isLeadAcid
            ? 1000
            : 6000;

      const rawWarr = Math.round(toSafePositive(rawItem.warranty_years));
      const warrantyYears =
        rawWarr >= 1 && rawWarr <= 20 ? rawWarr : isLeadAcid ? 2 : 10;

      const notes =
        String(rawItem.notes ?? '').trim().slice(0, 140) || undefined;

      const key = `${modelName.toLowerCase()}__${capacityKwh}`;
      if (!batMap.has(key)) {
        batMap.set(key, {
          brand,
          model: modelName,
          capacity_kwh: capacityKwh,
          battery_voltage_v: batteryVoltageV,
          battery_chemistry: chemistry,
          dod_pct: dodPct,
          cycles,
          warranty_years: warrantyYears,
          notes,
        });
      }
    }
    const batteryModels = Array.from(batMap.values()).sort(
      (a, b) => a.capacity_kwh - b.capacity_kwh,
    );

    return {
      ok: true,
      statusCode: 200,
      data: {
        fileName,
        equipmentType,
        brand: brand || undefined,
        distributor,
        ...(models.length > 0 ? { models } : {}),
        ...(inverterModels.length > 0 ? { inverterModels } : {}),
        ...(batteryModels.length > 0 ? { batteryModels } : {}),
      },
    };
  } catch (err) {
    return mapDatasheetError(err, 'solar-equipment/analyze-datasheet');
  }
}
