import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { registerMonitoringRoutes } from './server/monitoramento/routes.ts';
import { analyzeSolarBill } from './server/solarBillAnalyzer.ts';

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

interface ModuleDatasheetAnalyzePayload {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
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

interface NormalizedModuleVariant {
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

function normalizeModuleTechnology(raw?: unknown): string {
  const s = String(raw ?? '').trim();
  const lower = s.toLowerCase();
  if (lower.includes('hjt') || lower.includes('heterojunction')) return 'HJT Bifacial';
  if (lower.includes('topcon')) return 'N-Type TOPCon';
  if (lower.includes('n-type') && lower.includes('bifac')) return 'N-Type Bifacial';
  if (lower.includes('n-type')) return 'N-Type TOPCon';
  if (lower.includes('perc')) return 'Monocristalino PERC';
  if (lower.includes('bifac')) return 'N-Type Bifacial';
  return 'N-Type TOPCon';
}

function computeNormalizedVariant(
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

async function handleModuleDatasheetAnalyze(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as ModuleDatasheetAnalyzePayload;
    const fileName = String(body.fileName ?? 'datasheet-modulo').trim().slice(0, 140);
    const rawMime = String(body.mimeType ?? '').trim().toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    if (!ALLOWED_BILL_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        error:
          'Formato de arquivo não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      });
      return;
    }

    const rawBase64 = String(body.base64Data ?? '').trim();
    const cleanBase64 = rawBase64.includes(',')
      ? rawBase64.slice(rawBase64.indexOf(',') + 1)
      : rawBase64;

    if (!cleanBase64) {
      res.status(400).json({ error: 'Conteúdo do arquivo vazio.' });
      return;
    }

    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > 10 * 1024 * 1024) {
      res.status(400).json({
        error: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      });
      return;
    }

    const ai = getGeminiClient();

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
   - "notes": breve resumo técnico em português (até 90 caracteres, ex.: "2278 × 1134 × 30 mm · 144 células bifacial").
5. Preencha também os campos principais na raiz ("model", "power_wp", "efficiency", "technology", "temp_coeff_pmax", "degradation_annual_pct", "length_mm", "width_mm", "area_m2", "weight_kg", "warranty_product_years", "warranty_performance_years", "notes") com os dados do modelo principal/mais representativo.
6. Use 0 para valores numéricos ausentes e "" para textos ausentes.`;

    const modelVariantSchema = {
      type: Type.OBJECT,
      properties: {
        model: { type: Type.STRING },
        power_wp: { type: Type.NUMBER },
        efficiency: { type: Type.NUMBER },
        technology: { type: Type.STRING },
        temp_coeff_pmax: { type: Type.NUMBER },
        degradation_annual_pct: { type: Type.NUMBER },
        area_m2: { type: Type.NUMBER },
        length_mm: { type: Type.NUMBER },
        width_mm: { type: Type.NUMBER },
        weight_kg: { type: Type.NUMBER },
        warranty_product_years: { type: Type.NUMBER },
        warranty_performance_years: { type: Type.NUMBER },
        notes: { type: Type.STRING },
      },
      required: ['model', 'power_wp'],
    };

    const datasheetSchema = {
      type: Type.OBJECT,
      properties: {
        isSolarModuleDatasheet: { type: Type.BOOLEAN },
        brand: { type: Type.STRING },
        distributor: { type: Type.STRING },
        model: { type: Type.STRING },
        power_wp: { type: Type.NUMBER },
        available_powers_wp: {
          type: Type.ARRAY,
          items: { type: Type.NUMBER },
        },
        technology: { type: Type.STRING },
        efficiency: { type: Type.NUMBER },
        temp_coeff_pmax: { type: Type.NUMBER },
        degradation_annual_pct: { type: Type.NUMBER },
        area_m2: { type: Type.NUMBER },
        length_mm: { type: Type.NUMBER },
        width_mm: { type: Type.NUMBER },
        weight_kg: { type: Type.NUMBER },
        warranty_product_years: { type: Type.NUMBER },
        warranty_performance_years: { type: Type.NUMBER },
        notes: { type: Type.STRING },
        models: {
          type: Type.ARRAY,
          items: modelVariantSchema,
        },
      },
      required: ['isSolarModuleDatasheet', 'brand', 'model', 'power_wp', 'models'],
    };

    const contents = {
      parts: [
        {
          inlineData: {
            mimeType,
            data: cleanBase64,
          },
        },
        { text: prompt },
      ],
    };

    const candidateModels: Array<{ model: string; useThinking: boolean }> = [
      { model: 'gemini-4-hydrogen', useThinking: true },
      { model: 'gemini-3.5-flash-lite', useThinking: false },
    ];

    let response;
    let lastErr: unknown = null;
    for (let i = 0; i < candidateModels.length; i++) {
      const candidate = candidateModels[i];
      try {
        response = await ai.models.generateContent({
          model: candidate.model,
          contents,
          config: candidate.useThinking
            ? {
                responseMimeType: 'application/json',
                responseSchema: datasheetSchema,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }
            : {
                responseMimeType: 'application/json',
                responseSchema: datasheetSchema,
              },
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const msgUpper = err instanceof Error ? err.message.toUpperCase() : '';
        const isRetryable =
          msgUpper.includes('RESOURCE_EXHAUSTED') ||
          msgUpper.includes('429') ||
          msgUpper.includes('QUOTA') ||
          msgUpper.includes('503') ||
          msgUpper.includes('UNAVAILABLE') ||
          msgUpper.includes('OVERLOADED') ||
          msgUpper.includes('HIGH DEMAND') ||
          msgUpper.includes('404') ||
          msgUpper.includes('NOT_FOUND');
        if (!isRetryable || i === candidateModels.length - 1) {
          throw err;
        }
      }
    }

    if (!response) {
      throw lastErr ?? new Error('Nenhuma resposta obtida na leitura do datasheet.');
    }

    const rawText = response.text ?? '';
    const extracted = extractJsonObject(rawText) as unknown as RawExtractedModuleDatasheet;

    const brand = String(extracted.brand ?? '').trim().slice(0, 80);
    const distributor = String(extracted.distributor ?? '').trim().slice(0, 80) || undefined;
    const rootModel = String(extracted.model ?? '').trim().slice(0, 120);
    const rawPower = toSafePositive(extracted.power_wp);

    if (
      extracted.isSolarModuleDatasheet === false &&
      !brand &&
      !rootModel &&
      rawPower === 0 &&
      (!Array.isArray(extracted.models) || extracted.models.length === 0)
    ) {
      res.status(422).json({
        error:
          'O arquivo enviado não foi reconhecido como um datasheet de módulo fotovoltaico. O arquivo pode continuar anexado para preenchimento manual.',
      });
      return;
    }

    const rawTemp = Number(extracted.temp_coeff_pmax);
    let rootTempCoeff: number | undefined;
    if (Number.isFinite(rawTemp) && rawTemp !== 0) {
      const neg = rawTemp > 0 ? -Math.abs(rawTemp) : rawTemp;
      if (neg >= -0.6 && neg <= -0.15) {
        rootTempCoeff = Number(neg.toFixed(2));
      }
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
        const normalized = computeNormalizedVariant(rawVariant, variantDefaults);
        if (!normalized) continue;
        const dedupeKey = `${normalized.model.toLowerCase()}__${normalized.power_wp}`;
        if (!variantsMap.has(dedupeKey)) {
          variantsMap.set(dedupeKey, normalized);
        }
      }
    }

    // Fallback se a IA retornou apenas available_powers_wp sem popular models[]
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
          const variant = computeNormalizedVariant(
            {
              model: modelLabel,
              power_wp: wp,
              efficiency: derivedEff,
            },
            variantDefaults,
          );
          if (variant) {
            const key = `${variant.model.toLowerCase()}__${variant.power_wp}`;
            if (!variantsMap.has(key)) variantsMap.set(key, variant);
          }
        }
      }
    }

    // Garante ao menos 1 modelo se houver dados na raiz
    if (variantsMap.size === 0) {
      const fallbackVariant = computeNormalizedVariant(extracted, variantDefaults);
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

    res.json({
      fileName,
      brand: brand || undefined,
      distributor,
      model: primary?.model ?? (rootModel || undefined),
      power_wp: primary?.power_wp ?? (rawPower >= 100 && rawPower <= 1000 ? Math.round(rawPower) : undefined),
      available_powers_wp: availablePowers.length > 1 ? availablePowers : undefined,
      technology: primary?.technology ?? rootTechnology,
      efficiency: primary?.efficiency ?? (toSafePositive(extracted.efficiency) >= 14 ? Number(toSafePositive(extracted.efficiency).toFixed(2)) : undefined),
      temp_coeff_pmax: primary?.temp_coeff_pmax ?? rootTempCoeff,
      degradation_annual_pct: primary?.degradation_annual_pct ?? rootDegradation,
      area_m2: primary?.area_m2 ?? rootAreaM2,
      weight_kg: primary?.weight_kg ?? rootWeightKg,
      warranty_product_years: primary?.warranty_product_years ?? rootWarrantyProd,
      warranty_performance_years: primary?.warranty_performance_years ?? rootWarrantyPerf,
      notes: primary?.notes ?? rootNotes,
      models,
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro inesperado ao ler o datasheet do módulo.';
    const upper = rawMsg.toUpperCase();
    if (upper.includes('GEMINI_API_KEY')) {
      console.warn('[solar-module/analyze-datasheet] GEMINI_API_KEY não configurada no ambiente.');
      res.status(500).json({
        error:
          'A chave GEMINI_API_KEY não está configurada no servidor. Selecione ou adicione a chave em Settings > Secrets para leitura automática de datasheet.',
      });
      return;
    }
    if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
      console.warn('[solar-module/analyze-datasheet] Cota da API Gemini atingida (429).');
      res.status(429).json({
        error:
          'Limite de cota da API atingido no momento (429). O datasheet foi anexado e você pode preencher os campos manualmente.',
      });
      return;
    }
    if (
      upper.includes('503') ||
      upper.includes('UNAVAILABLE') ||
      upper.includes('OVERLOADED') ||
      upper.includes('HIGH DEMAND')
    ) {
      console.warn('[solar-module/analyze-datasheet] Modelo temporariamente sobrecarregado (503).');
      res.status(429).json({
        error:
          'Serviço de leitura automática com alta demanda temporária. O datasheet foi anexado e você pode preencher os campos manualmente.',
      });
      return;
    }
    if (
      upper.includes('PERMISSION_DENIED') ||
      upper.includes('API_KEY_INVALID') ||
      upper.includes('403')
    ) {
      console.warn('[solar-module/analyze-datasheet] Chave Gemini sem permissão ou inválida (403).');
      res.status(403).json({
        error:
          'Chave de API sem permissão ou inválida. Verifique a configuração em Settings > Secrets.',
      });
      return;
    }
    console.error('[solar-module/analyze-datasheet]', rawMsg);
    res.status(500).json({
      error: `Não foi possível extrair os dados automaticamente agora (${rawMsg.slice(0, 140)}). O datasheet segue anexado para preenchimento manual.`,
    });
  }
}

interface EquipmentDatasheetAnalyzePayload {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  categoryHint?: 'auto' | 'modulo' | 'string' | 'micro' | 'hibrido';
  modelHint?: string;
}

type EquipmentDatasheetCategory = 'modulo' | 'string' | 'micro' | 'hibrido';

interface NormalizedInverterDatasheetVariant {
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

function normalizeEquipmentCategory(
  raw: unknown,
  hint?: string,
): EquipmentDatasheetCategory {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s.includes('micro') || s.includes('mlpe')) return 'micro';
  if (s.includes('hibrid') || s.includes('híbrid') || s.includes('hybrid')) return 'hibrido';
  if (s.includes('string') || s.includes('inversor') || s.includes('inverter')) return 'string';
  if (s.includes('modul') || s.includes('módul') || s.includes('placa') || s.includes('panel')) {
    return 'modulo';
  }
  if (hint === 'modulo' || hint === 'string' || hint === 'micro' || hint === 'hibrido') {
    return hint;
  }
  return 'modulo';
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

async function handleEquipmentDatasheetAnalyze(
  req: express.Request,
  res: express.Response,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as EquipmentDatasheetAnalyzePayload;
    const fileName = String(body.fileName ?? 'datasheet-equipamento').trim().slice(0, 140);
    const rawMime = String(body.mimeType ?? '').trim().toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const categoryHint = body.categoryHint ?? 'auto';
    const modelHint = String(body.modelHint ?? '').trim().slice(0, 120);

    if (!ALLOWED_BILL_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        error:
          'Formato de arquivo não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      });
      return;
    }

    const rawBase64 = String(body.base64Data ?? '').trim();
    const cleanBase64 = rawBase64.includes(',')
      ? rawBase64.slice(rawBase64.indexOf(',') + 1)
      : rawBase64;

    if (!cleanBase64) {
      res.status(400).json({ error: 'Conteúdo do arquivo vazio.' });
      return;
    }

    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > 10 * 1024 * 1024) {
      res.status(400).json({
        error: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      });
      return;
    }

    const ai = getGeminiClient();

    const hintBlock = [
      categoryHint !== 'auto'
        ? `Dica de categoria informada pelo usuário: "${categoryHint}" (use como referência, mas corrija se o documento claramente for outra categoria).`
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
- Inversores híbridos (com suporte a bateria) → equipmentType = "hibrido"

${hintBlock}

Analise o documento enviado (PDF ou imagem de datasheet) e extraia com máxima precisão TODOS os modelos/variações presentes na tabela técnica.

MUITO IMPORTANTE:
- Datasheets de módulos costumam trazer várias potências em colunas (ex.: 575W, 580W, 585W, 590W ou 640W, 645W, 650W). Liste CADA potência/modelo individualmente no array "module_models".
- Datasheets de inversores/microinversores costumam trazer vários modelos em colunas (ex.: MIN 3000TL-X, MIN 4000TL-X, MIN 5000TL-X, MIN 6000TL-X ou SUN-M160G4, SUN-M180G4, SUN-M200G4, SUN-M225G4). Liste CADA modelo individualmente no array "inverter_models".

Regras de preenchimento:
1. "isSolarEquipmentDatasheet": true somente se o documento for de fato uma ficha técnica / datasheet / etiqueta de módulo solar, inversor string, microinversor ou inversor híbrido; caso contrário false.
2. "equipmentType": exatamente um entre "modulo", "string", "micro" ou "hibrido".
3. "brand": nome limpo do fabricante (ex.: "Jinko Solar", "LONGi", "Canadian Solar", "Trina Solar", "Growatt", "Deye", "Sungrow", "Hoymiles", "GoodWe", "Solis", "WEG", "Fronius", "APsystems").
4. "distributor": se mencionar distribuidor brasileiro (ex.: "Aldo Solar", "BelEnergy", "WEG Solar", "Edeltec", "Fotus", "Fortlev Solar", "Solfácil"), informe; senão "".
5. Se equipmentType == "modulo", preencha "module_models" (ordenado por power_wp crescente) com TODOS os modelos encontrados:
   - model (ex.: "Hi-MO X6 650W (LR7-72HVH-650M)"), power_wp (número em Wp), efficiency (% STC), technology ("N-Type TOPCon" | "N-Type Bifacial" | "Monocristalino PERC" | "HJT Bifacial"), temp_coeff_pmax (sempre negativo, ex.: -0.29), degradation_annual_pct (ex.: 0.40), length_mm, width_mm, area_m2, weight_kg, warranty_product_years, warranty_performance_years, notes (resumo curto em português).
6. Se equipmentType for "string", "micro" ou "hibrido", preencha "inverter_models" (ordenado por nominal_power_kw crescente) com TODOS os modelos encontrados:
   - model (código comercial exato da coluna, ex.: "SUN-M225G4-EU-Q0" ou "MIN 6000TL-X"),
   - nominal_power_kw (potência nominal CA de saída em kW — ATENÇÃO: se no datasheet estiver em Watts como 2250 W ou 6000 W, converta para kW: 2.25 ou 6.0!),
   - max_dc_power_kw (potência máxima recomendada de entrada CC/FV em kW — se estiver em W, converta para kW; em microinversores de 4 entradas de 650W, some as entradas: ex. 2.60 kW),
   - mppt_count (número de MPPTs em inversores string/híbridos; em microinversores, informe sempre a quantidade TOTAL de placas/entradas FV suportadas pelo microinversor — ex.: 4 para microinversores 4-em-1 de 1600W a 2500W como Deye SUN-M160/M180/M200/M225/S225G4 ou Hoymiles HMS-2000-4T, mesmo que o datasheet cite "2 MPPTs x 2 strings"),
   - inverter_efficiency_pct (eficiência máxima % do inversor, ex.: 98.4 ou 96.5),
   - voltage ("127V", "220V" ou "380V"),
   - phase ("monofasico", "bifasico" ou "trifasico"),
   - warranty_years (anos de garantia, ex.: 10, 12 ou 15),
   - notes (resumo curto em português, ex.: "4 MPPTs · 220V · IP67").
7. Use 0 para números ausentes e "" para textos ausentes.`;

    const jsonSchema = {
      type: 'object',
      properties: {
        isSolarEquipmentDatasheet: { type: 'boolean' },
        equipmentType: {
          type: 'string',
          enum: ['modulo', 'string', 'micro', 'hibrido'],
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
      },
      required: ['isSolarEquipmentDatasheet', 'equipmentType', 'brand'],
    };

    const mediaBlock =
      mimeType === 'application/pdf'
        ? { type: 'document' as const, mime_type: mimeType, data: cleanBase64 }
        : { type: 'image' as const, mime_type: mimeType, data: cleanBase64 };

    const candidateModels: Array<{ model: string; thinking?: 'low' }> = [
      { model: 'gemini-4-hydrogen', thinking: 'low' },
      { model: 'gemini-3.5-flash-lite' },
    ];

    let outputText = '';
    let lastErr: unknown = null;
    for (let i = 0; i < candidateModels.length; i++) {
      const candidate = candidateModels[i];
      try {
        const interaction = await ai.interactions.create({
          model: candidate.model,
          input: [mediaBlock, { type: 'text', text: prompt }],
          store: false,
          ...(candidate.thinking
            ? { generation_config: { thinking_level: candidate.thinking } }
            : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: jsonSchema,
          },
        });
        outputText = interaction.output_text ?? '';
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const msgUpper = err instanceof Error ? err.message.toUpperCase() : '';
        const isRetryable =
          msgUpper.includes('RESOURCE_EXHAUSTED') ||
          msgUpper.includes('429') ||
          msgUpper.includes('QUOTA') ||
          msgUpper.includes('503') ||
          msgUpper.includes('UNAVAILABLE') ||
          msgUpper.includes('OVERLOADED') ||
          msgUpper.includes('HIGH DEMAND') ||
          msgUpper.includes('404') ||
          msgUpper.includes('NOT_FOUND');
        if (!isRetryable || i === candidateModels.length - 1) {
          throw err;
        }
      }
    }

    if (!outputText) {
      throw lastErr ?? new Error('Nenhuma resposta obtida na leitura do datasheet.');
    }

    const extracted = extractJsonObject(outputText) as Record<string, unknown>;
    const brand = String(extracted.brand ?? '').trim().slice(0, 80);
    const distributor = String(extracted.distributor ?? '').trim().slice(0, 80) || undefined;
    const rawModuleModels = Array.isArray(extracted.module_models)
      ? (extracted.module_models as Array<RawModuleVariantInput>)
      : [];
    const rawInverterModels = Array.isArray(extracted.inverter_models)
      ? (extracted.inverter_models as Array<Record<string, unknown>>)
      : [];

    let equipmentType = normalizeEquipmentCategory(extracted.equipmentType, categoryHint);
    if (equipmentType === 'modulo' && rawModuleModels.length === 0 && rawInverterModels.length > 0) {
      equipmentType = categoryHint !== 'auto' && categoryHint !== 'modulo' ? categoryHint : 'string';
    } else if (
      equipmentType !== 'modulo' &&
      rawInverterModels.length === 0 &&
      rawModuleModels.length > 0
    ) {
      equipmentType = 'modulo';
    }

    if (
      extracted.isSolarEquipmentDatasheet === false &&
      !brand &&
      rawModuleModels.length === 0 &&
      rawInverterModels.length === 0
    ) {
      res.status(422).json({
        error:
          'O arquivo enviado não foi reconhecido como datasheet de equipamento fotovoltaico (módulo ou inversor).',
      });
      return;
    }

    if (equipmentType === 'modulo') {
      const variantsMap = new Map<string, NormalizedModuleVariant>();
      const defaults = {
        brand,
        modelBase: '',
        technology: 'N-Type TOPCon',
      };
      for (const rawItem of rawModuleModels) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const normalized = computeNormalizedVariant(rawItem, defaults);
        if (!normalized) continue;
        const key = `${normalized.model.toLowerCase()}__${normalized.power_wp}`;
        if (!variantsMap.has(key)) {
          variantsMap.set(key, normalized);
        }
      }

      const models = Array.from(variantsMap.values()).sort((a, b) => a.power_wp - b.power_wp);
      res.json({
        fileName,
        equipmentType: 'modulo',
        brand: brand || undefined,
        distributor,
        models,
      });
      return;
    }

    const inverterTypeLabel: 'String' | 'Microinversor' | 'Híbrido' =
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
      // Corrige caso o modelo tenha retornado potência em Watts em vez de kW (ex.: 2250 -> 2.25)
      if (nominalKw > 250) {
        nominalKw = Number((nominalKw / 1000).toFixed(2));
      } else {
        nominalKw = Number(nominalKw.toFixed(2));
      }
      if (!modelName || nominalKw < 0.2 || nominalKw > 250) continue;

      let maxDcKw = toSafePositive(rawItem.max_dc_power_kw);
      if (maxDcKw > 400) {
        maxDcKw = Number((maxDcKw / 1000).toFixed(2));
      } else {
        maxDcKw = Number(maxDcKw.toFixed(2));
      }
      if (maxDcKw < nominalKw * 0.8 || maxDcKw > nominalKw * 2.5) {
        maxDcKw = Number((nominalKw * (equipmentType === 'micro' ? 1.3 : 1.4)).toFixed(2));
      }

      const rawMppt = Math.round(toSafePositive(rawItem.mppt_count));
      let mpptCount =
        rawMppt >= 1 && rawMppt <= 24
          ? rawMppt
          : equipmentType === 'micro'
            ? nominalKw >= 1.5
              ? 4
              : 2
            : nominalKw >= 15
              ? 3
              : 2;
      if (equipmentType === 'micro' && nominalKw >= 1.5 && mpptCount <= 2) {
        mpptCount = 4;
      }

      const rawEff = toSafePositive(rawItem.inverter_efficiency_pct);
      const effPct =
        rawEff >= 90 && rawEff <= 99.8
          ? Number(rawEff.toFixed(1))
          : equipmentType === 'micro'
            ? 96.7
            : 98.0;

      const voltage = normalizeDatasheetVoltage(rawItem.voltage);
      const phase = normalizeDatasheetPhase(rawItem.phase, nominalKw, voltage);
      const rawWarr = Math.round(toSafePositive(rawItem.warranty_years));
      const warrantyYears =
        rawWarr >= 2 && rawWarr <= 25
          ? rawWarr
          : equipmentType === 'micro'
            ? 12
            : 10;
      const notes = String(rawItem.notes ?? '').trim().slice(0, 140) || undefined;

      const key = `${modelName.toLowerCase()}__${nominalKw}`;
      if (!invMap.has(key)) {
        invMap.set(key, {
          brand,
          model: modelName,
          inverter_type: inverterTypeLabel,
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

    res.json({
      fileName,
      equipmentType,
      brand: brand || undefined,
      distributor,
      inverterModels,
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro inesperado ao ler o datasheet do equipamento.';
    const upper = rawMsg.toUpperCase();
    if (upper.includes('GEMINI_API_KEY')) {
      console.warn('[solar-equipment/analyze-datasheet] GEMINI_API_KEY não configurada.');
      res.status(500).json({
        error:
          'A chave GEMINI_API_KEY não está configurada no servidor. Verifique em Settings > Secrets.',
      });
      return;
    }
    if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
      res.status(429).json({
        error:
          'Limite de cota da API atingido no momento (429). Tente novamente em instantes ou preencha manualmente.',
      });
      return;
    }
    if (
      upper.includes('503') ||
      upper.includes('UNAVAILABLE') ||
      upper.includes('OVERLOADED') ||
      upper.includes('HIGH DEMAND')
    ) {
      res.status(429).json({
        error:
          'Serviço de leitura automática com alta demanda temporária. Tente novamente em instantes.',
      });
      return;
    }
    if (
      upper.includes('PERMISSION_DENIED') ||
      upper.includes('API_KEY_INVALID') ||
      upper.includes('403')
    ) {
      res.status(403).json({
        error:
          'Chave de API sem permissão ou inválida. Verifique a configuração em Settings > Secrets.',
      });
      return;
    }
    console.error('[solar-equipment/analyze-datasheet]', rawMsg);
    res.status(500).json({
      error: `Não foi possível extrair os dados automaticamente agora (${rawMsg.slice(0, 140)}).`,
    });
  }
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
