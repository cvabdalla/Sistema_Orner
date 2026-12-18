import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { registerMonitoringRoutes } from './server/monitoramento/routes.ts';
import { analyzeSolarBill } from './server/solarBillAnalyzer.ts';
import {
  analyzeEquipmentDatasheet,
  analyzeModuleDatasheet,
  type EquipmentDatasheetCategory,
} from './server/solarDatasheetAnalyzer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface CatalogSyncPayload {
  moduleBrands?: string[];
  stringInverterBrands?: string[];
  microInverterBrands?: string[];
  hybridInverterBrands?: string[];
  distributors?: string[];
  specificQuery?: string;
  specificCategory?: 'auto' | 'modulo' | 'string' | 'micro' | 'hibrido';
  force?: boolean;
}

interface SyncedModuleSpec {
  brand: string;
  model: string;
  power_wp: number;
  efficiency: number;
  temp_coeff_pmax: number;
  degradation_annual_pct: number;
  area_m2: number;
  weight_kg: number;
  technology: string;
  warranty_product_years: number;
  warranty_performance_years: number;
  unit_cost_brl: number;
  distributors: string[];
}

interface SyncedInverterSpec {
  brand: string;
  model: string;
  inverter_type: 'String' | 'Microinversor' | 'Híbrido';
  nominal_power_kw: number;
  max_dc_power_kw: number;
  mppt_count: number;
  inverter_efficiency_pct: number;
  voltage: '127V' | '220V' | '380V';
  phase: 'monofasico' | 'trifasico';
  warranty_years: number;
  unit_cost_brl: number;
  distributors: string[];
}

interface GroundingSource {
  title: string;
  uri: string;
}

interface CatalogSyncResponse {
  syncedAt: string;
  modules: SyncedModuleSpec[];
  stringInverters: SyncedInverterSpec[];
  microInverters: SyncedInverterSpec[];
  hybridInverters: SyncedInverterSpec[];
  sources: GroundingSource[];
  cached?: boolean;
}

const syncCache = new Map<string, { expiresAt: number; data: CatalogSyncResponse }>();
const CACHE_TTL_MS = 1000 * 60 * 10; // 10 minutos

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no ambiente do servidor.',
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

function sanitizeStringArray(input: unknown, maxItems = 12): string[] {
  if (!Array.isArray(input)) return [];
  const cleaned = input
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0 && item.length <= 60);
  return Array.from(new Set(cleaned)).slice(0, maxItems);
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Resposta de sincronização não retornou JSON válido.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<
    string,
    unknown
  >;
}

function normalizeVoltage(raw: unknown): '127V' | '220V' | '380V' {
  const s = String(raw ?? '220V').trim();
  if (s.includes('380')) return '380V';
  if (s.includes('127')) return '127V';
  return '220V';
}

function normalizePhase(raw: unknown, nominalKw: number, isMicro: boolean): 'monofasico' | 'trifasico' {
  if (isMicro) return 'monofasico';
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('tri')) return 'trifasico';
  if (s.includes('mono') || s.includes('bi')) return 'monofasico';
  return nominalKw >= 12 ? 'trifasico' : 'monofasico';
}

function normalizeModules(rawList: unknown): SyncedModuleSpec[] {
  if (!Array.isArray(rawList)) return [];
  const out: SyncedModuleSpec[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const brand = String(rec.brand ?? '').trim();
    const model = String(rec.model ?? '').trim();
    if (!brand || !model) continue;

    const powerWp = Math.round(clampNumber(rec.power_wp, 300, 900, 585));
    const efficiency = Number(clampNumber(rec.efficiency, 18.0, 26.5, 22.4).toFixed(2));
    let tempCoeff = Number(clampNumber(rec.temp_coeff_pmax, -0.5, -0.2, -0.3));
    if (tempCoeff > 0) tempCoeff = -Math.abs(tempCoeff);
    const degradation = Number(
      clampNumber(rec.degradation_annual_pct, 0.25, 0.8, 0.4).toFixed(2),
    );

    out.push({
      brand,
      model,
      power_wp: powerWp,
      efficiency,
      temp_coeff_pmax: Number(tempCoeff.toFixed(2)),
      degradation_annual_pct: degradation,
      area_m2: Number(clampNumber(rec.area_m2, 1.5, 3.6, 2.58).toFixed(2)),
      weight_kg: Number(clampNumber(rec.weight_kg, 16, 45, 31.0).toFixed(1)),
      technology: String(rec.technology ?? 'N-Type TOPCon').trim().slice(0, 50),
      warranty_product_years: Math.round(
        clampNumber(rec.warranty_product_years, 10, 25, 12),
      ),
      warranty_performance_years: Math.round(
        clampNumber(rec.warranty_performance_years, 25, 35, 30),
      ),
      unit_cost_brl: Math.round(
        clampNumber(rec.unit_cost_brl, 300, 2500, Math.round(powerWp * 1.1)),
      ),
      distributors: sanitizeStringArray(rec.distributors, 6),
    });
  }
  return out;
}

function normalizeInverters(
  rawList: unknown,
  type: 'String' | 'Microinversor' | 'Híbrido',
): SyncedInverterSpec[] {
  if (!Array.isArray(rawList)) return [];
  const isMicro = type === 'Microinversor';
  const isHybrid = type === 'Híbrido';
  const out: SyncedInverterSpec[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const brand = String(rec.brand ?? '').trim();
    const model = String(rec.model ?? '').trim();
    if (!brand || !model) continue;

    const nominalKw = Number(
      clampNumber(
        rec.nominal_power_kw,
        isMicro ? 0.5 : isHybrid ? 3.0 : 1.5,
        isMicro ? 5.0 : isHybrid ? 50 : 125,
        isMicro ? 2.0 : 5.0,
      ).toFixed(2),
    );
    const maxDcKw = Number(
      clampNumber(
        rec.max_dc_power_kw,
        nominalKw,
        nominalKw * 1.8,
        Number((nominalKw * (isMicro ? 1.35 : isHybrid ? 1.35 : 1.5)).toFixed(2)),
      ).toFixed(2),
    );
    const mpptCount = Math.round(
      clampNumber(rec.mppt_count, 1, 12, isMicro ? 4 : nominalKw >= 15 ? 3 : 2),
    );
    const efficiencyPct = Number(
      clampNumber(
        rec.inverter_efficiency_pct,
        92.0,
        99.2,
        isMicro ? 96.7 : isHybrid ? 97.6 : 98.1,
      ).toFixed(2),
    );
    const voltage = normalizeVoltage(rec.voltage);
    const phase = normalizePhase(rec.phase, nominalKw, isMicro);

    out.push({
      brand,
      model,
      inverter_type: type,
      nominal_power_kw: nominalKw,
      max_dc_power_kw: maxDcKw,
      mppt_count: mpptCount,
      inverter_efficiency_pct: efficiencyPct,
      voltage,
      phase,
      warranty_years: Math.round(
        clampNumber(rec.warranty_years, 5, 25, isMicro ? 12 : isHybrid ? 5 : 10),
      ),
      unit_cost_brl: Math.round(
        clampNumber(
          rec.unit_cost_brl,
          500,
          65000,
          isMicro
            ? Math.round(nominalKw * 920)
            : isHybrid
              ? Math.round(nominalKw * 1550)
              : Math.round(nominalKw * 780),
        ),
      ),
      distributors: sanitizeStringArray(rec.distributors, 6),
    });
  }
  return out;
}

function normalizeBrandKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bsolar\b|\benergy\b|\bpower\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function matchesRequestedBrands(itemBrand: string, requestedBrands: string[]): boolean {
  if (requestedBrands.length === 0) return false;
  const target = normalizeBrandKey(itemBrand);
  if (!target) return false;
  return requestedBrands.some((allowed) => {
    const normAllowed = normalizeBrandKey(allowed);
    if (!normAllowed) return false;
    return (
      target === normAllowed ||
      target.includes(normAllowed) ||
      normAllowed.includes(target)
    );
  });
}

async function handleCatalogSync(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as CatalogSyncPayload;
    const moduleBrands = sanitizeStringArray(body.moduleBrands, 24);
    const stringInverterBrands = sanitizeStringArray(body.stringInverterBrands, 24);
    const microInverterBrands = sanitizeStringArray(body.microInverterBrands, 16);
    const hybridInverterBrands = sanitizeStringArray(body.hybridInverterBrands, 24);
    const distributors = sanitizeStringArray(body.distributors, 24);
    const specificQuery =
      typeof body.specificQuery === 'string'
        ? body.specificQuery.trim().slice(0, 120)
        : '';
    const allowedCategories = new Set(['auto', 'modulo', 'string', 'micro', 'hibrido']);
    const specificCategory: 'auto' | 'modulo' | 'string' | 'micro' | 'hibrido' =
      typeof body.specificCategory === 'string' &&
      allowedCategories.has(body.specificCategory)
        ? (body.specificCategory as 'auto' | 'modulo' | 'string' | 'micro' | 'hibrido')
        : 'auto';
    const isSpecificLookup = specificQuery.length > 0;
    const force = Boolean(body.force);

    if (isSpecificLookup && specificQuery.length < 2) {
      res.status(400).json({
        error: 'Informe pelo menos 2 caracteres da marca ou modelo que deseja buscar.',
      });
      return;
    }

    if (
      !isSpecificLookup &&
      moduleBrands.length === 0 &&
      stringInverterBrands.length === 0 &&
      microInverterBrands.length === 0 &&
      hybridInverterBrands.length === 0
    ) {
      res.status(400).json({
        error:
          'Selecione ao menos uma marca de módulo, inversor string, microinversor ou inversor híbrido para atualizar o catálogo.',
      });
      return;
    }

    const cacheKey = isSpecificLookup
      ? JSON.stringify({
          q: specificQuery.toLowerCase(),
          c: specificCategory,
          d: [...distributors].sort(),
        })
      : JSON.stringify({
          m: [...moduleBrands].sort(),
          s: [...stringInverterBrands].sort(),
          u: [...microInverterBrands].sort(),
          h: [...hybridInverterBrands].sort(),
          d: [...distributors].sort(),
        });

    const cachedEntry = syncCache.get(cacheKey);
    if (!force && cachedEntry && cachedEntry.expiresAt > Date.now()) {
      res.json({ ...cachedEntry.data, cached: true });
      return;
    }

    const ai = getGeminiClient();

    const distributorsContext =
      distributors.length > 0
        ? distributors.join(', ')
        : 'Aldo Solar, BelEnergy, Fortlev Solar, Edeltec, Solfácil, Sices, Sou Energy, Ecori';

    const specificCategoryInstruction =
      specificCategory === 'modulo'
        ? 'O equipamento procurado é uma PLACA FOTOVOLTAICA (preencha apenas "modules" e retorne [] nos demais arrays).'
        : specificCategory === 'string'
          ? 'O equipamento procurado é um INVERSOR STRING ON-GRID (preencha apenas "stringInverters" e retorne [] nos demais arrays).'
          : specificCategory === 'micro'
            ? 'O equipamento procurado é um MICROINVERSOR MLPE (preencha apenas "microInverters" e retorne [] nos demais arrays).'
            : specificCategory === 'hibrido'
              ? 'O equipamento procurado é um INVERSOR HÍBRIDO com bateria (preencha apenas "hybridInverters" e retorne [] nos demais arrays).'
              : 'Identifique automaticamente se o equipamento procurado é módulo fotovoltaico, inversor string, microinversor ou inversor híbrido e preencha apenas o array correspondente (deixe os outros arrays vazios []).';

    const prompt = isSpecificLookup
      ? `Você é um engenheiro fotovoltaico brasileiro especialista em datasheets e catálogos de distribuidores solares no Brasil (${distributorsContext}).
Pesquise no mercado solar brasileiro atual e no datasheet oficial o equipamento específico solicitado abaixo:

- Modelo / busca solicitada: "${specificQuery}"
- Categoria: ${specificCategoryInstruction}

Regras importantes:
1. Retorne SOMENTE o equipamento correspondente à busca "${specificQuery}".
2. Se o usuário informou um modelo exato com potência (ex.: "Jinko Tiger Neo 610W" ou "Growatt MIN 5000TL-X"), retorne 1 registro exato para esse modelo. Se informou apenas uma família/série sem potência específica (ex.: "Canadian HiKu7" ou "Hoymiles HMS"), retorne de 1 a 3 variantes principais comercializadas no Brasil dessa série.
3. NÃO adicione outros modelos ou marcas que não correspondam à busca "${specificQuery}".
4. Use especificações técnicas reais do datasheet oficial (eficiência %, coeficiente de temperatura Pmax em %/°C negativo como -0.29, degradação anual em %, eficiência europeia/CEC do inversor %, MPPTs, tensão CA 127V/220V/380V, garantia, distribuidores no Brasil que comercializam e custo médio estimado ao integrador em R$).
5. Retorne EXCLUSIVAMENTE um objeto JSON válido (sem comentários, sem texto antes ou depois) no formato exato:`
      : `Você é um engenheiro fotovoltaico brasileiro especialista nos catálogos atuais de distribuidores solares no Brasil (${distributorsContext}).
Pesquise no mercado solar brasileiro atual e datasheets oficiais os modelos comercializados atualmente no Brasil com registro INMETRO para as marcas abaixo:

- Marcas de módulos fotovoltaicos (placas): ${moduleBrands.length > 0 ? moduleBrands.join(', ') : 'Nenhuma solicitada'}
- Marcas de inversores string on-grid: ${stringInverterBrands.length > 0 ? stringInverterBrands.join(', ') : 'Nenhuma solicitada'}
- Marcas de microinversores (MLPE): ${microInverterBrands.length > 0 ? microInverterBrands.join(', ') : 'Nenhuma solicitada'}
- Marcas de inversores híbridos (com bateria): ${hybridInverterBrands.length > 0 ? hybridInverterBrands.join(', ') : 'Nenhuma solicitada'}

Regras importantes:
1. Para cada marca de módulo solicitada, inclua ${moduleBrands.length > 8 ? '1 modelo principal atual' : '1 a 2 modelos reais atuais'} vendido no Brasil (ex.: 550W a 710W N-Type TOPCon / Bifacial / PERC).
2. Para cada marca de inversor string solicitada, inclua ${stringInverterBrands.length > 8 ? '1 a 2 potências principais' : '2 a 3 potências reais'} vendidas no Brasil cobrindo faixas diferentes (ex.: residencial 3 a 6 kW 220V monofásico, intermediário 8 a 10 kW 220V, e comercial 15 a 25 kW trifásico 220V ou 380V).
3. Para cada marca de microinversor solicitada, inclua 1 a 2 modelos reais vendidos no Brasil (ex.: 2 entradas 1000W-1200W e 4 entradas 1800W-2250W).
4. Para cada marca de inversor híbrido solicitada, inclua ${hybridInverterBrands.length > 8 ? '1 modelo principal' : '1 a 2 modelos reais'} vendido no Brasil compatível com baterias de lítio (ex.: 5 kW a 8 kW 220V monofásico/bifásico e 10 kW a 12 kW trifásico 220V/380V).
5. Retorne APENAS marcas que foram solicitadas nas listas acima. Se uma categoria indicar "Nenhuma solicitada", retorne o array vazio [].
6. Use especificações técnicas reais dos datasheets (eficiência %, coeficiente de temperatura Pmax em %/°C negativo como -0.29, degradação anual em %, eficiência europeia/CEC do inversor %, MPPTs, tensão CA 127V/220V/380V, garantia e custo médio estimado ao integrador em R$).
7. Retorne EXCLUSIVAMENTE um objeto JSON válido (sem comentários, sem texto antes ou depois) no formato exato:`;

    const fullPrompt = `${prompt}

{
  "modules": [
    {
      "brand": "Jinko Solar",
      "model": "Tiger Neo N-Type 585W",
      "power_wp": 585,
      "efficiency": 22.65,
      "temp_coeff_pmax": -0.29,
      "degradation_annual_pct": 0.40,
      "area_m2": 2.58,
      "weight_kg": 31.5,
      "technology": "N-Type TOPCon Bifacial",
      "warranty_product_years": 12,
      "warranty_performance_years": 30,
      "unit_cost_brl": 640,
      "distributors": ["Aldo Solar", "BelEnergy"]
    }
  ],
  "stringInverters": [
    {
      "brand": "Growatt",
      "model": "MIN 5000TL-X",
      "nominal_power_kw": 5.0,
      "max_dc_power_kw": 7.0,
      "mppt_count": 2,
      "inverter_efficiency_pct": 98.4,
      "voltage": "220V",
      "phase": "monofasico",
      "warranty_years": 10,
      "unit_cost_brl": 3850,
      "distributors": ["Aldo Solar", "Fortlev Solar"]
    }
  ],
  "microInverters": [
    {
      "brand": "Hoymiles",
      "model": "HMS-2000-4T",
      "nominal_power_kw": 2.0,
      "max_dc_power_kw": 2.68,
      "mppt_count": 4,
      "inverter_efficiency_pct": 96.7,
      "voltage": "220V",
      "phase": "monofasico",
      "warranty_years": 12,
      "unit_cost_brl": 1890,
      "distributors": ["Edeltec", "BelEnergy"]
    }
  ],
  "hybridInverters": [
    {
      "brand": "Deye",
      "model": "SUN-8K-SG01LP1-US (Híbrido 48V)",
      "nominal_power_kw": 8.0,
      "max_dc_power_kw": 10.4,
      "mppt_count": 2,
      "inverter_efficiency_pct": 97.6,
      "voltage": "220V",
      "phase": "monofasico",
      "warranty_years": 5,
      "unit_cost_brl": 11900,
      "distributors": ["BelEnergy", "Aldo Solar"]
    }
  ]
}`;

    const isRetryableError = (err: unknown): boolean => {
      const msg = err instanceof Error ? err.message.toUpperCase() : String(err ?? '').toUpperCase();
      return (
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('429') ||
        msg.includes('QUOTA') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('OVERLOADED') ||
        msg.includes('HIGH DEMAND') ||
        msg.includes('404') ||
        msg.includes('NOT_FOUND')
      );
    };

    const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const catalogAttempts: Array<{
      model: string;
      withSearch: boolean;
      delayBeforeMs: number;
    }> = [
      { model: 'gemini-4-hydrogen', withSearch: true, delayBeforeMs: 0 },
      { model: 'gemini-3.5-flash-lite', withSearch: false, delayBeforeMs: 800 },
      { model: 'gemini-3.5-flash-lite', withSearch: false, delayBeforeMs: 1800 },
    ];

    let response;
    let lastErr: unknown = null;
    for (let i = 0; i < catalogAttempts.length; i++) {
      const attempt = catalogAttempts[i];
      if (attempt.delayBeforeMs > 0) {
        await waitMs(attempt.delayBeforeMs);
      }
      try {
        response = await ai.models.generateContent({
          model: attempt.model,
          contents: fullPrompt,
          config: attempt.withSearch
            ? {
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }
            : {
                responseMimeType: 'application/json',
              },
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (!isRetryableError(err) || i === catalogAttempts.length - 1) {
          throw err;
        }
      }
    }

    if (!response) {
      throw lastErr ?? new Error('Nenhuma resposta obtida na sincronização do catálogo.');
    }

    const rawText = response.text ?? '';
    const parsed = extractJsonObject(rawText);

    const rawModules = normalizeModules(parsed.modules);
    const rawStringInverters = normalizeInverters(parsed.stringInverters, 'String');
    const rawMicroInverters = normalizeInverters(parsed.microInverters, 'Microinversor');
    const rawHybridInverters = normalizeInverters(parsed.hybridInverters, 'Híbrido');

    const modules = isSpecificLookup
      ? specificCategory === 'auto' || specificCategory === 'modulo'
        ? rawModules.slice(0, 4)
        : []
      : rawModules.filter((m) => matchesRequestedBrands(m.brand, moduleBrands));
    const stringInverters = isSpecificLookup
      ? specificCategory === 'auto' || specificCategory === 'string'
        ? rawStringInverters.slice(0, 4)
        : []
      : rawStringInverters.filter((i) => matchesRequestedBrands(i.brand, stringInverterBrands));
    const microInverters = isSpecificLookup
      ? specificCategory === 'auto' || specificCategory === 'micro'
        ? rawMicroInverters.slice(0, 4)
        : []
      : rawMicroInverters.filter((i) => matchesRequestedBrands(i.brand, microInverterBrands));
    const hybridInverters = isSpecificLookup
      ? specificCategory === 'auto' || specificCategory === 'hibrido'
        ? rawHybridInverters.slice(0, 4)
        : []
      : rawHybridInverters.filter((i) => matchesRequestedBrands(i.brand, hybridInverterBrands));

    if (
      isSpecificLookup &&
      modules.length +
        stringInverters.length +
        microInverters.length +
        hybridInverters.length ===
        0
    ) {
      res.status(404).json({
        error: `Não encontramos especificações confiáveis para "${specificQuery}". Tente informar a marca e o código exato do modelo (ex.: "Jinko Tiger Neo 610W" ou "Growatt MIN 5000TL-X").`,
      });
      return;
    }

    const rawChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sourcesMap = new Map<string, GroundingSource>();
    for (const chunk of rawChunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri) {
        sourcesMap.set(web.uri, {
          title: web.title || web.uri,
          uri: web.uri,
        });
      }
    }

    const result: CatalogSyncResponse = {
      syncedAt: new Date().toISOString(),
      modules,
      stringInverters,
      microInverters,
      hybridInverters,
      sources: Array.from(sourcesMap.values()).slice(0, 8),
    };

    syncCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: result,
    });

    res.json(result);
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro inesperado ao sincronizar catálogo solar.';

    const upper = rawMsg.toUpperCase();
    if (upper.includes('GEMINI_API_KEY')) {
      console.warn('[solar-catalog/sync] GEMINI_API_KEY não configurada no ambiente.');
      res.status(500).json({
        error:
          'A chave GEMINI_API_KEY não está configurada no servidor. Selecione ou adicione a chave em Settings > Secrets para ativar a sincronização automática.',
      });
      return;
    }
    if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
      console.warn('[solar-catalog/sync] Cota da API Gemini atingida (429).');
      res.status(429).json({
        error:
          'Limite de cota da API Gemini atingido (429). Selecione uma chave com faturamento ativo em Settings > Secrets para busca automática, ou tente novamente mais tarde.',
      });
      return;
    }
    if (
      upper.includes('503') ||
      upper.includes('UNAVAILABLE') ||
      upper.includes('OVERLOADED') ||
      upper.includes('HIGH DEMAND')
    ) {
      console.warn('[solar-catalog/sync] Serviço Gemini temporariamente sobrecarregado (503).');
      res.status(503).json({
        error:
          'O serviço de atualização automática está com pico temporário de demanda (503). Aguarde alguns segundos e clique em "Atualizar catálogo agora" novamente.',
      });
      return;
    }
    if (
      upper.includes('PERMISSION_DENIED') ||
      upper.includes('API_KEY_INVALID') ||
      upper.includes('403')
    ) {
      console.warn('[solar-catalog/sync] Chave Gemini sem permissão ou inválida (403).');
      res.status(403).json({
        error:
          'Chave de API sem permissão ou inválida. Verifique a configuração em Settings > Secrets.',
      });
      return;
    }
    console.error('[solar-catalog/sync]', rawMsg);
    res.status(500).json({
      error: `Não foi possível atualizar o catálogo nos distribuidores agora (${rawMsg.slice(0, 180)}).`,
    });
  }
}

async function handleBillAnalyze(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  const body = (req.body ?? {}) as {
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
  };
  const result = await analyzeSolarBill({
    fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
    mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
    base64Data:
      typeof body.base64Data === 'string' ? body.base64Data : undefined,
  });
  res.setHeader('Cache-Control', 'no-store');
  if (result.ok && result.data) {
    res.status(result.statusCode).json(result.data);
    return;
  }
  res.status(result.statusCode).json({
    error:
      result.error || 'Não foi possível analisar a conta de energia enviada.',
  });
}

async function handleModuleDatasheetAnalyze(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  const body = (req.body ?? {}) as {
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
  };
  const result = await analyzeModuleDatasheet({
    fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
    mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
    base64Data:
      typeof body.base64Data === 'string' ? body.base64Data : undefined,
  });
  res.setHeader('Cache-Control', 'no-store');
  if (result.ok && result.data) {
    res.status(result.statusCode).json(result.data);
    return;
  }
  res.status(result.statusCode).json({
    error: result.error || 'Não foi possível ler o datasheet do módulo.',
  });
}

async function handleEquipmentDatasheetAnalyze(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  const body = (req.body ?? {}) as {
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
    categoryHint?: 'auto' | EquipmentDatasheetCategory;
    modelHint?: string;
  };
  const result = await analyzeEquipmentDatasheet({
    fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
    mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
    base64Data:
      typeof body.base64Data === 'string' ? body.base64Data : undefined,
    categoryHint: body.categoryHint,
    modelHint: typeof body.modelHint === 'string' ? body.modelHint : undefined,
  });
  res.setHeader('Cache-Control', 'no-store');
  if (result.ok && result.data) {
    res.status(result.statusCode).json(result.data);
    return;
  }
  res.status(result.statusCode).json({
    error: result.error || 'Não foi possível ler o datasheet do equipamento.',
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/solar-bill/analyze', express.json({ limit: '20mb' }));
  app.use('/api/solar-module/analyze-datasheet', express.json({ limit: '20mb' }));
  app.use('/api/solar-equipment/analyze-datasheet', express.json({ limit: '20mb' }));
  app.use('/api/monitoramento/extract-bill', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/solar-catalog/sync', handleCatalogSync);
  app.post('/api/solar-bill/analyze', handleBillAnalyze);
  app.post('/api/solar-module/analyze-datasheet', handleModuleDatasheetAnalyze);
  app.post('/api/solar-equipment/analyze-datasheet', handleEquipmentDatasheetAnalyze);

  registerMonitoringRoutes(app);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, geminiConfigured: Boolean(getGeminiApiKey()) });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  app.use(
    (
      err: { status?: number; type?: string; message?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (!req.path.startsWith('/api')) {
        next(err);
        return;
      }
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({
          error:
            'O arquivo enviado excede o tamanho máximo aceito pelo servidor. Tente comprimir o PDF ou enviar uma imagem de menor resolução.',
        });
        return;
      }
      res.status(err?.status && err.status >= 400 ? err.status : 500).json({
        error: err?.message || 'Erro interno ao processar a solicitação na API.',
      });
    },
  );

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build não encontrado.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor Orner Solar rodando na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro ao iniciar servidor:', err);
  process.exit(1);
});
