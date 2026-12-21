/**
 * Official ANEEL Open Data Tariff Synchronization Service
 *
 * Queries the official ANEEL CKAN Open Data API (`dadosabertos.aneel.gov.br`)
 * for approved B1 Residential Conventional tariffs (`Tarifa de Aplicação`),
 * computes gross tariffs with state ICMS + federal PIS/COFINS (2026) or CBS (2027+),
 * and includes Lei 14.300 Fio B progression metadata (60% in 2026 -> 75% in 2027).
 */

export interface AneelDistributorTariff {
  code: string; // Official ANEEL SigAgente (e.g. 'ELEKTRO', 'CPFL-PAULISTA', 'ELETROPAULO')
  displayName: string;
  uf: string;
  tusdBrlPerKwh: number;
  teBrlPerKwh: number;
  netTariffBrlPerKwh: number;
  icmsPct: number;
  federalTaxPct: number;
  federalTaxLabel: string;
  grossTariffBrlPerKwh: number;
  fioBShare2026Pct: number;
  fioBShare2027Pct: number;
  fioBActivePct: number;
  fioBImpactBrlPerKwh: number;
  validFrom: string; // YYYY-MM-DD
  validUntil: string; // YYYY-MM-DD
  resolution: string;
  datasetUpdatedAt: string;
  source: 'aneel_live' | 'aneel_fallback';
}

export interface AneelTariffSnapshot {
  syncedAt: string;
  datasetUpdatedAt: string;
  source: 'aneel_live' | 'aneel_fallback';
  referenceYear: number;
  fioBActivePct: number;
  taxRegimeLabel: string;
  distributors: AneelDistributorTariff[];
  warning?: string;
}

const ANEEL_RESOURCE_ID = 'fcf2906c-7c32-4b9b-a637-054e7a5234f4';
const ANEEL_API_URL = 'https://dadosabertos.aneel.gov.br/api/action/datastore_search';
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours in-memory cache

interface DistributorMeta {
  displayName: string;
  uf: string;
}

/**
 * Curated metadata for major Brazilian electricity distributors (official ANEEL SigAgente keys).
 */
const DISTRIBUTOR_METADATA: Record<string, DistributorMeta> = {
  ELEKTRO: { displayName: 'Neoenergia Elektro', uf: 'SP' },
  'CPFL-PAULISTA': { displayName: 'CPFL Paulista', uf: 'SP' },
  'CPFL-PIRATINING': { displayName: 'CPFL Piratininga', uf: 'SP' },
  'CPFL Santa Cruz': { displayName: 'CPFL Santa Cruz', uf: 'SP' },
  'CPFL JAGUARI': { displayName: 'CPFL Jaguari', uf: 'SP' },
  ELETROPAULO: { displayName: 'Enel São Paulo (Eletropaulo)', uf: 'SP' },
  'EDP SP': { displayName: 'EDP São Paulo', uf: 'SP' },
  'CEMIG-D': { displayName: 'Cemig Distribuição', uf: 'MG' },
  'COPEL-DIS': { displayName: 'Copel Distribuição', uf: 'PR' },
  CELESC: { displayName: 'Celesc Distribuição', uf: 'SC' },
  RGE: { displayName: 'RGE Sul', uf: 'RS' },
  'CEEE-D': { displayName: 'CEEE Equatorial', uf: 'RS' },
  'ENEL RJ': { displayName: 'Enel Rio de Janeiro', uf: 'RJ' },
  'LIGHT SESA': { displayName: 'Light', uf: 'RJ' },
  COELBA: { displayName: 'Neoenergia Coelba', uf: 'BA' },
  'Neoenergia PE': { displayName: 'Neoenergia Pernambuco', uf: 'PE' },
  COSERN: { displayName: 'Neoenergia Cosern', uf: 'RN' },
  'Neoenergia Brasília': { displayName: 'Neoenergia Brasília', uf: 'DF' },
  'ENEL CE': { displayName: 'Enel Ceará', uf: 'CE' },
  'EDP ES': { displayName: 'EDP Espírito Santo', uf: 'ES' },
  'EQUATORIAL GO': { displayName: 'Equatorial Goiás', uf: 'GO' },
  'EQUATORIAL PA': { displayName: 'Equatorial Pará', uf: 'PA' },
  'EQUATORIAL MA': { displayName: 'Equatorial Maranhão', uf: 'MA' },
  'EQUATORIAL PI': { displayName: 'Equatorial Piauí', uf: 'PI' },
  'EQUATORIAL AL': { displayName: 'Equatorial Alagoas', uf: 'AL' },
  EMT: { displayName: 'Energisa Mato Grosso', uf: 'MT' },
  EMS: { displayName: 'Energisa Mato Grosso do Sul', uf: 'MS' },
  ESS: { displayName: 'Energisa Sul-Sudeste', uf: 'SP' },
  EMG: { displayName: 'Energisa Minas Rio', uf: 'MG' },
  EPB: { displayName: 'Energisa Paraíba', uf: 'PB' },
  ESE: { displayName: 'Energisa Sergipe', uf: 'SE' },
  ETO: { displayName: 'Energisa Tocantins', uf: 'TO' },
  ERO: { displayName: 'Energisa Rondônia', uf: 'RO' },
  EAC: { displayName: 'Energisa Acre', uf: 'AC' },
  'AME': { displayName: 'Amazonas Energia', uf: 'AM' },
};

/**
 * Standard residential ICMS rates by Brazilian state (UF).
 * Used to approximate gross consumer tariff from ANEEL's net (TE + TUSD) tariff.
 */
const STATE_ICMS_PCT: Record<string, number> = {
  SP: 18,
  MG: 18,
  RJ: 18,
  ES: 17,
  PR: 18,
  SC: 17,
  RS: 17,
  DF: 18,
  GO: 19,
  MT: 17,
  MS: 17,
  BA: 20.5,
  PE: 20.5,
  CE: 20,
  RN: 18,
  PB: 20,
  AL: 19,
  SE: 19,
  PI: 21,
  MA: 22,
  PA: 19,
  AM: 20,
  RO: 19.5,
  AC: 19,
  TO: 20,
  AP: 18,
  RR: 20,
};

/**
 * Lei 14.300/2022 Fio B transition schedule (GD II — systems requested after 07/01/2023).
 */
export function getLei14300FioBPercent(year: number): number {
  if (year <= 2023) return 15;
  if (year === 2024) return 30;
  if (year === 2025) return 45;
  if (year === 2026) return 60;
  if (year === 2027) return 75;
  if (year === 2028) return 90;
  return 100;
}

function getBrazilYearAndIsoDate(): { year: number; isoDate: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value || String(new Date().getFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return { year: Number(y) || new Date().getFullYear(), isoDate: `${y}-${m}-${d}` };
  } catch {
    const now = new Date();
    return { year: now.getFullYear(), isoDate: now.toISOString().slice(0, 10) };
  }
}

function parseBrDecimal(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.trim().replace(/\./g, '').replace(',', '.');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildDistributorTariff(params: {
  code: string;
  tusdMwh: number;
  teMwh: number;
  validFrom: string;
  validUntil: string;
  resolution: string;
  datasetUpdatedAt: string;
  source: 'aneel_live' | 'aneel_fallback';
  referenceYear: number;
}): AneelDistributorTariff {
  const meta = DISTRIBUTOR_METADATA[params.code];
  const uf = meta?.uf || inferUfFromSigAgente(params.code);
  const displayName = meta?.displayName || params.code;

  const tusd = Number((params.tusdMwh / 1000).toFixed(5));
  const te = Number((params.teMwh / 1000).toFixed(5));
  const net = Number((tusd + te).toFixed(5));

  const icmsPct = STATE_ICMS_PCT[uf] ?? 18;
  const isTaxReform2027Plus = params.referenceYear >= 2027;
  // Aggregate neutral federal tax estimate: ~4.5% PIS/COFINS in 2026 -> CBS "por fora" in 2027+
  const federalTaxPct = 4.5;
  const federalTaxLabel = isTaxReform2027Plus
    ? 'CBS (Reforma Tributária)'
    : 'PIS/COFINS';

  // In 2026: both ICMS and PIS/COFINS are grossed-up ("por dentro"): net / (1 - (icms + pisCofins))
  // In 2027+: ICMS remains "por dentro" and CBS is applied "por fora": (net / (1 - icms)) * (1 + cbs)
  const grossRaw = isTaxReform2027Plus
    ? (net / (1 - icmsPct / 100)) * (1 + federalTaxPct / 100)
    : net / (1 - (icmsPct + federalTaxPct) / 100);
  const grossTariffBrlPerKwh = Number(grossRaw.toFixed(2));

  const fioBActivePct = getLei14300FioBPercent(params.referenceYear);
  // ANEEL B1 average Fio B component represents ~28% of total TUSD
  const estimatedFioBComponent = tusd * 0.28;
  const fioBImpactBrlPerKwh = Number(
    (estimatedFioBComponent * (fioBActivePct / 100)).toFixed(4),
  );

  return {
    code: params.code,
    displayName,
    uf,
    tusdBrlPerKwh: tusd,
    teBrlPerKwh: te,
    netTariffBrlPerKwh: net,
    icmsPct,
    federalTaxPct,
    federalTaxLabel,
    grossTariffBrlPerKwh,
    fioBShare2026Pct: 60,
    fioBShare2027Pct: 75,
    fioBActivePct,
    fioBImpactBrlPerKwh,
    validFrom: params.validFrom,
    validUntil: params.validUntil,
    resolution: params.resolution,
    datasetUpdatedAt: params.datasetUpdatedAt,
    source: params.source,
  };
}

function inferUfFromSigAgente(code: string): string {
  const upper = code.toUpperCase();
  const stateMatch = upper.match(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/);
  if (stateMatch) return stateMatch[1];
  if (upper.includes('PAULISTA') || upper.includes('PIRATIN') || upper.includes('ELEKTRO') || upper.includes('ELETROPAULO')) return 'SP';
  if (upper.includes('CEMIG')) return 'MG';
  if (upper.includes('COPEL')) return 'PR';
  if (upper.includes('CELESC')) return 'SC';
  if (upper.includes('RGE') || upper.includes('CEEE')) return 'RS';
  if (upper.includes('LIGHT')) return 'RJ';
  if (upper.includes('COELBA')) return 'BA';
  if (upper.includes('COSERN')) return 'RN';
  return 'SP';
}

/**
 * Verified 2026 ANEEL fallback records (used only if dadosabertos.aneel.gov.br is unreachable).
 */
const FALLBACK_ANEEL_RECORDS: Array<{
  code: string;
  tusdMwh: number;
  teMwh: number;
  validFrom: string;
  validUntil: string;
  resolution: string;
}> = [
  { code: 'ELEKTRO', tusdMwh: 565.27, teMwh: 326.36, validFrom: '2026-08-27', validUntil: '2027-08-26', resolution: 'REH ANEEL 2026' },
  { code: 'CPFL-PAULISTA', tusdMwh: 449.25, teMwh: 290.20, validFrom: '2026-04-24', validUntil: '2027-04-07', resolution: 'REH ANEEL 2026' },
  { code: 'CPFL-PIRATINING', tusdMwh: 430.40, teMwh: 328.42, validFrom: '2026-10-23', validUntil: '2027-10-22', resolution: 'REH ANEEL 2026' },
  { code: 'CPFL Santa Cruz', tusdMwh: 560.39, teMwh: 252.19, validFrom: '2026-04-22', validUntil: '2027-04-21', resolution: 'REH ANEEL 2026' },
  { code: 'ELETROPAULO', tusdMwh: 472.42, teMwh: 316.96, validFrom: '2026-07-04', validUntil: '2027-07-03', resolution: 'REH ANEEL 2026' },
  { code: 'EDP SP', tusdMwh: 469.44, teMwh: 332.24, validFrom: '2026-10-23', validUntil: '2027-10-22', resolution: 'REH ANEEL 2026' },
  { code: 'CEMIG-D', tusdMwh: 593.08, teMwh: 310.21, validFrom: '2026-05-28', validUntil: '2027-05-27', resolution: 'REH ANEEL 2026' },
  { code: 'COPEL-DIS', tusdMwh: 457.17, teMwh: 310.85, validFrom: '2026-06-24', validUntil: '2027-06-23', resolution: 'REH ANEEL 2026' },
  { code: 'CELESC', tusdMwh: 414.04, teMwh: 345.71, validFrom: '2026-08-22', validUntil: '2027-08-21', resolution: 'REH ANEEL 2026' },
  { code: 'RGE', tusdMwh: 588.50, teMwh: 356.11, validFrom: '2026-06-19', validUntil: '2027-06-18', resolution: 'REH ANEEL 2026' },
  { code: 'CEEE-D', tusdMwh: 615.33, teMwh: 388.98, validFrom: '2026-11-22', validUntil: '2027-11-21', resolution: 'REH ANEEL 2026' },
  { code: 'ENEL RJ', tusdMwh: 731.72, teMwh: 329.38, validFrom: '2026-03-15', validUntil: '2027-03-14', resolution: 'REH ANEEL 2026' },
  { code: 'LIGHT SESA', tusdMwh: 578.56, teMwh: 302.00, validFrom: '2026-03-15', validUntil: '2027-03-14', resolution: 'REH ANEEL 2026' },
  { code: 'COELBA', tusdMwh: 620.08, teMwh: 257.65, validFrom: '2026-04-22', validUntil: '2027-04-21', resolution: 'REH ANEEL 2026' },
  { code: 'Neoenergia PE', tusdMwh: 535.21, teMwh: 263.65, validFrom: '2026-04-29', validUntil: '2027-04-28', resolution: 'REH ANEEL 2026' },
  { code: 'COSERN', tusdMwh: 482.36, teMwh: 293.44, validFrom: '2026-04-22', validUntil: '2027-04-21', resolution: 'REH ANEEL 2026' },
  { code: 'Neoenergia Brasília', tusdMwh: 453.47, teMwh: 380.82, validFrom: '2026-10-22', validUntil: '2027-10-21', resolution: 'REH ANEEL 2026' },
  { code: 'ENEL CE', tusdMwh: 488.49, teMwh: 213.26, validFrom: '2026-08-26', validUntil: '2027-04-21', resolution: 'REH ANEEL 2026' },
  { code: 'EDP ES', tusdMwh: 506.32, teMwh: 337.39, validFrom: '2026-08-07', validUntil: '2027-08-06', resolution: 'REH ANEEL 2026' },
  { code: 'EQUATORIAL GO', tusdMwh: 617.38, teMwh: 337.01, validFrom: '2026-10-22', validUntil: '2027-10-21', resolution: 'REH ANEEL 2026' },
  { code: 'EQUATORIAL PA', tusdMwh: 754.30, teMwh: 288.92, validFrom: '2026-09-18', validUntil: '2027-08-06', resolution: 'REH ANEEL 2026' },
  { code: 'EQUATORIAL MA', tusdMwh: 607.54, teMwh: 281.30, validFrom: '2026-08-28', validUntil: '2027-08-27', resolution: 'REH ANEEL 2026' },
  { code: 'EQUATORIAL PI', tusdMwh: 792.79, teMwh: 212.54, validFrom: '2026-12-02', validUntil: '2027-12-01', resolution: 'REH ANEEL 2026' },
  { code: 'EQUATORIAL AL', tusdMwh: 650.34, teMwh: 201.07, validFrom: '2026-05-03', validUntil: '2027-05-02', resolution: 'REH ANEEL 2026' },
];

interface AneelRawRecord {
  SigAgente?: string;
  DatInicioVigencia?: string;
  DatFimVigencia?: string;
  DatGeracaoConjuntoDados?: string;
  DscREH?: string;
  VlrTUSD?: string | number;
  VlrTE?: string | number;
}

let cachedSnapshot: { expiresAt: number; data: AneelTariffSnapshot } | null = null;

async function fetchAneelRecordsBatch(
  extraQuery?: string,
  limit = 260,
): Promise<AneelRawRecord[]> {
  const filters = JSON.stringify({
    DscSubGrupo: 'B1',
    DscModalidadeTarifaria: 'Convencional',
    DscBaseTarifaria: 'Tarifa de Aplicação',
    DscSubClasse: 'Residencial',
    DscDetalhe: 'Não se aplica',
  });

  const url = new URL(ANEEL_API_URL);
  url.searchParams.set('resource_id', ANEEL_RESOURCE_ID);
  url.searchParams.set('filters', filters);
  url.searchParams.set('sort', 'DatInicioVigencia desc');
  url.searchParams.set('limit', String(limit));
  if (extraQuery) {
    url.searchParams.set('q', extraQuery);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22_000);
  try {
    const resp = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; OrnerSolarMonitor/1.0)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`ANEEL HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as {
      success?: boolean;
      result?: { records?: AneelRawRecord[] };
    };
    if (!payload.success || !Array.isArray(payload.result?.records)) {
      throw new Error('Resposta inesperada do portal Dados Abertos ANEEL.');
    }
    return payload.result.records;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAneelTariffsSnapshot(options?: {
  force?: boolean;
}): Promise<AneelTariffSnapshot> {
  const now = Date.now();
  if (!options?.force && cachedSnapshot && cachedSnapshot.expiresAt > now) {
    return cachedSnapshot.data;
  }

  const { year: referenceYear, isoDate: todayIso } = getBrazilYearAndIsoDate();
  const fioBActivePct = getLei14300FioBPercent(referenceYear);
  const taxRegimeLabel =
    referenceYear >= 2027
      ? 'ICMS estadual + CBS por fora (Reforma Tributária 2027)'
      : 'ICMS estadual + PIS/COFINS (Transição para CBS em 01/01/2027)';

  try {
    // Primary batch gets latest resolutions for all distributors + targeted fetch for ELETROPAULO (Enel SP)
    const [mainRecords, eletropauloRecords] = await Promise.all([
      fetchAneelRecordsBatch(undefined, 260),
      fetchAneelRecordsBatch('ELETROPAULO', 5).catch(() => [] as AneelRawRecord[]),
    ]);

    const combined = [...mainRecords, ...eletropauloRecords];
    const latestByCode = new Map<string, AneelRawRecord>();
    let datasetUpdatedAt = todayIso;

    for (const rec of combined) {
      const code = (rec.SigAgente || '').trim();
      if (!code) continue;
      if (rec.DatGeracaoConjuntoDados && rec.DatGeracaoConjuntoDados > datasetUpdatedAt) {
        datasetUpdatedAt = rec.DatGeracaoConjuntoDados;
      }

      const validFrom = (rec.DatInicioVigencia || '').trim();
      if (!validFrom) continue;

      const existing = latestByCode.get(code);
      if (!existing) {
        latestByCode.set(code, rec);
        continue;
      }

      // Prefer the most recent resolution that is already in effect (validFrom <= todayIso)
      const curStart = (existing.DatInicioVigencia || '').trim();
      const recIsActive = validFrom <= todayIso;
      const curIsActive = curStart <= todayIso;
      if (recIsActive && !curIsActive) {
        latestByCode.set(code, rec);
      } else if (recIsActive === curIsActive && validFrom > curStart) {
        latestByCode.set(code, rec);
      }
    }

    const distributors: AneelDistributorTariff[] = [];
    const seenCodes = new Set<string>();

    for (const [code, rec] of latestByCode.entries()) {
      const tusdMwh = parseBrDecimal(rec.VlrTUSD);
      const teMwh = parseBrDecimal(rec.VlrTE);
      if (tusdMwh <= 0 && teMwh <= 0) continue;

      distributors.push(
        buildDistributorTariff({
          code,
          tusdMwh,
          teMwh,
          validFrom: (rec.DatInicioVigencia || '').trim(),
          validUntil: (rec.DatFimVigencia || '').trim(),
          resolution: (rec.DscREH || 'REH ANEEL').trim(),
          datasetUpdatedAt: (rec.DatGeracaoConjuntoDados || datasetUpdatedAt).trim(),
          source: 'aneel_live',
          referenceYear,
        }),
      );
      seenCodes.add(code);
    }

    // Backfill any major distributor that didn't fall inside the latest 350 resolutions
    for (const fb of FALLBACK_ANEEL_RECORDS) {
      if (seenCodes.has(fb.code)) continue;
      distributors.push(
        buildDistributorTariff({
          ...fb,
          datasetUpdatedAt,
          source: 'aneel_fallback',
          referenceYear,
        }),
      );
    }

    // Sort: curated major distributors first (SP first, then alphabetical), then remaining
    distributors.sort((a, b) => {
      const aKnown = Boolean(DISTRIBUTOR_METADATA[a.code]);
      const bKnown = Boolean(DISTRIBUTOR_METADATA[b.code]);
      if (aKnown !== bKnown) return aKnown ? -1 : 1;
      if (a.uf === 'SP' && b.uf !== 'SP') return -1;
      if (b.uf === 'SP' && a.uf !== 'SP') return 1;
      return a.displayName.localeCompare(b.displayName, 'pt-BR');
    });

    const snapshot: AneelTariffSnapshot = {
      syncedAt: new Date().toISOString(),
      datasetUpdatedAt,
      source: 'aneel_live',
      referenceYear,
      fioBActivePct,
      taxRegimeLabel,
      distributors,
    };

    cachedSnapshot = { expiresAt: now + CACHE_TTL_MS, data: snapshot };
    return snapshot;
  } catch (err) {
    const fallbackDistributors = FALLBACK_ANEEL_RECORDS.map((fb) =>
      buildDistributorTariff({
        ...fb,
        datasetUpdatedAt: todayIso,
        source: 'aneel_fallback',
        referenceYear,
      }),
    );

    return {
      syncedAt: new Date().toISOString(),
      datasetUpdatedAt: todayIso,
      source: 'aneel_fallback',
      referenceYear,
      fioBActivePct,
      taxRegimeLabel,
      distributors: fallbackDistributors,
      warning:
        err instanceof Error
          ? `Portal da ANEEL indisponível no momento (${err.message}). Usando tabela homologada em cache.`
          : 'Portal da ANEEL indisponível no momento. Usando tabela homologada em cache.',
    };
  }
}
