import { dataService } from '../../../../services/dataService';

export interface AneelDistributorTariff {
  code: string;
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
  validFrom: string;
  validUntil: string;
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

export interface Regulatory2027AlertInfo {
  phase: 'upcoming' | 'imminent' | 'active';
  milestoneKey: string;
  daysUntil2027: number;
  headline: string;
  summary: string;
  fioBFromPct: number;
  fioBToPct: number;
  taxChangeSummary: string;
  effectiveDateLabel: string;
  isUrgent: boolean;
}

export interface DistributorRenewalAlert {
  distributorName: string;
  validUntil: string;
  daysRemaining: number;
  expired: boolean;
  message: string;
}

export const ANEEL_TARIFFS_LOCAL_KEY = 'orner_aneel_tariffs_v1';
export const ANEEL_TARIFFS_CLOUD_CONFIG_ID = 'monitoramento_aneel_tariffs_v1';
export const ALERT_2027_DISMISSED_KEY = 'orner_tariff_2027_alert_dismissed_v1';

const AUTO_REFRESH_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function normalizeText(value?: string | null): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function normalizeUf(state?: string | null): string {
  const clean = normalizeText(state);
  if (!clean) return '';
  if (clean.length === 2) return clean.toUpperCase();
  const map: Record<string, string> = {
    'sao paulo': 'SP',
    'minas gerais': 'MG',
    'rio de janeiro': 'RJ',
    'espirito santo': 'ES',
    parana: 'PR',
    'santa catarina': 'SC',
    'rio grande do sul': 'RS',
    'distrito federal': 'DF',
    goias: 'GO',
    'mato grosso': 'MT',
    'mato grosso do sul': 'MS',
    bahia: 'BA',
    pernambuco: 'PE',
    ceara: 'CE',
    'rio grande do norte': 'RN',
    paraiba: 'PB',
    alagoas: 'AL',
    sergipe: 'SE',
    piaui: 'PI',
    maranhao: 'MA',
    para: 'PA',
    amazonas: 'AM',
    rondonia: 'RO',
    acre: 'AC',
    tocantins: 'TO',
  };
  return map[clean] || '';
}

/**
 * Exact city-to-distributor mapping for SP & key metropolitan areas where multiple
 * utilities operate within the same state.
 */
const CITY_DISTRIBUTOR_MAP: Record<string, string> = {
  // Neoenergia Elektro (SP)
  'artur nogueira': 'ELEKTRO',
  limeira: 'ELEKTRO',
  'rio claro': 'ELEKTRO',
  araras: 'ELEKTRO',
  leme: 'ELEKTRO',
  'mogi guacu': 'ELEKTRO',
  'mogi mirim': 'ELEKTRO',
  atibaia: 'ELEKTRO',
  'braganca paulista': 'ELEKTRO',
  itapira: 'ELEKTRO',
  'cordeiropolis': 'ELEKTRO',
  'engenheiro coelho': 'ELEKTRO',
  conchal: 'ELEKTRO',
  'santa gertrudes': 'ELEKTRO',
  itapetininga: 'ELEKTRO',
  tatui: 'ELEKTRO',
  guaruja: 'ELEKTRO',
  bertioga: 'ELEKTRO',
  itanhaem: 'ELEKTRO',
  mongagua: 'ELEKTRO',
  peruibe: 'ELEKTRO',
  registro: 'ELEKTRO',
  ubatuba: 'ELEKTRO',
  ilhaabela: 'ELEKTRO',
  ilhabela: 'ELEKTRO',
  'campos do jordao': 'ELEKTRO',
  votuporanga: 'ELEKTRO',
  fernandopolis: 'ELEKTRO',
  jales: 'ELEKTRO',
  andradina: 'ELEKTRO',
  dracena: 'ELEKTRO',
  'tres lagoas': 'ELEKTRO',

  // CPFL Paulista (SP)
  campinas: 'CPFL-PAULISTA',
  paulinia: 'CPFL-PAULISTA',
  sumare: 'CPFL-PAULISTA',
  hortolandia: 'CPFL-PAULISTA',
  americana: 'CPFL-PAULISTA',
  'santa barbara d oeste': 'CPFL-PAULISTA',
  'santa barbara doeste': 'CPFL-PAULISTA',
  'nova odessa': 'CPFL-PAULISTA',
  cosmopolis: 'CPFL-PAULISTA',
  valinhos: 'CPFL-PAULISTA',
  vinhedo: 'CPFL-PAULISTA',
  louveira: 'CPFL-PAULISTA',
  jaguariuna: 'CPFL-PAULISTA',
  pedreira: 'CPFL-PAULISTA',
  holambra: 'CPFL-PAULISTA',
  amparo: 'CPFL-PAULISTA',
  itatiba: 'CPFL-PAULISTA',
  piracicaba: 'CPFL-PAULISTA',
  'ribeirao preto': 'CPFL-PAULISTA',
  bauru: 'CPFL-PAULISTA',
  marilia: 'CPFL-PAULISTA',
  'sao jose do rio preto': 'CPFL-PAULISTA',
  franca: 'CPFL-PAULISTA',
  araraquara: 'CPFL-PAULISTA',
  'sao carlos': 'CPFL-PAULISTA',
  jau: 'CPFL-PAULISTA',
  botucatu: 'CPFL-PAULISTA',
  aracatuba: 'CPFL-PAULISTA',
  pirassununga: 'CPFL-PAULISTA',
  barretos: 'CPFL-PAULISTA',
  bebedouro: 'CPFL-PAULISTA',
  jaboticabal: 'CPFL-PAULISTA',
  matão: 'CPFL-PAULISTA',
  matao: 'CPFL-PAULISTA',
  sertãozinho: 'CPFL-PAULISTA',
  sertaozinho: 'CPFL-PAULISTA',

  // CPFL Piratininga (SP)
  sorocaba: 'CPFL-PIRATINING',
  jundiai: 'CPFL-PIRATINING',
  indaiatuba: 'CPFL-PIRATINING',
  salto: 'CPFL-PIRATINING',
  itu: 'CPFL-PIRATINING',
  'varzea paulista': 'CPFL-PIRATINING',
  'campo limpo paulista': 'CPFL-PIRATINING',
  cabreuva: 'CPFL-PIRATINING',
  votorantim: 'CPFL-PIRATINING',
  santos: 'CPFL-PIRATINING',
  'sao vicente': 'CPFL-PIRATINING',
  cubatao: 'CPFL-PIRATINING',
  'praia grande': 'CPFL-PIRATINING',

  // Enel SP (Eletropaulo)
  'sao paulo': 'ELETROPAULO',
  osasco: 'ELETROPAULO',
  barueri: 'ELETROPAULO',
  'santana de parnaiba': 'ELETROPAULO',
  carapicuiba: 'ELETROPAULO',
  cotia: 'ELETROPAULO',
  'taboao da serra': 'ELETROPAULO',
  'embu das artes': 'ELETROPAULO',
  'santo andre': 'ELETROPAULO',
  'sao bernardo do campo': 'ELETROPAULO',
  'sao caetano do sul': 'ELETROPAULO',
  diadema: 'ELETROPAULO',
  maua: 'ELETROPAULO',
  'ribeirao pires': 'ELETROPAULO',
  itapecerica: 'ELETROPAULO',
  cajamar: 'ELETROPAULO',
  jandira: 'ELETROPAULO',
  itapevi: 'ELETROPAULO',

  // EDP SP
  guarulhos: 'EDP SP',
  'sao jose dos campos': 'EDP SP',
  taubate: 'EDP SP',
  jacarei: 'EDP SP',
  'mogi das cruzes': 'EDP SP',
  suzano: 'EDP SP',
  poa: 'EDP SP',
  itaquaquecetuba: 'EDP SP',
  'ferraz de vasconcelos': 'EDP SP',
  guaratingueta: 'EDP SP',
  pindamonhangaba: 'EDP SP',
  cacapava: 'EDP SP',
  lorena: 'EDP SP',
  cruzeiro: 'EDP SP',
  caraguatatuba: 'EDP SP',
  'sao sebastiao': 'EDP SP',

  // RJ split
  'rio de janeiro': 'LIGHT SESA',
  'nova iguacu': 'LIGHT SESA',
  'duque de caxias': 'LIGHT SESA',
  'volta redonda': 'LIGHT SESA',
  niteroi: 'ENEL RJ',
  'sao goncalo': 'ENEL RJ',
  petropolis: 'ENEL RJ',
  macae: 'ENEL RJ',
  'campos dos goytacazes': 'ENEL RJ',
  'cabo frio': 'ENEL RJ',

  // RS split
  'porto alegre': 'CEEE-D',
  pelotas: 'CEEE-D',
  'rio grande': 'CEEE-D',
  'caxias do sul': 'RGE',
  canoas: 'RGE',
  'novo hamburgo': 'RGE',
  'santa maria': 'RGE',
  'passo fundo': 'RGE',
};

const STATE_DEFAULT_DISTRIBUTOR: Record<string, string> = {
  SP: 'CPFL-PAULISTA',
  MG: 'CEMIG-D',
  PR: 'COPEL-DIS',
  SC: 'CELESC',
  RS: 'RGE',
  RJ: 'ENEL RJ',
  BA: 'COELBA',
  PE: 'Neoenergia PE',
  RN: 'COSERN',
  DF: 'Neoenergia Brasília',
  CE: 'ENEL CE',
  ES: 'EDP ES',
  GO: 'EQUATORIAL GO',
  PA: 'EQUATORIAL PA',
  MA: 'EQUATORIAL MA',
  PI: 'EQUATORIAL PI',
  AL: 'EQUATORIAL AL',
  MT: 'EMT',
  MS: 'EMS',
  PB: 'EPB',
  SE: 'ESE',
  TO: 'ETO',
  RO: 'ERO',
  AC: 'EAC',
  AM: 'AME',
};

export function resolveDistributorForLocation(
  city?: string | null,
  state?: string | null,
): string {
  const cityKey = normalizeText(city);
  if (cityKey) {
    if (CITY_DISTRIBUTOR_MAP[cityKey]) {
      return CITY_DISTRIBUTOR_MAP[cityKey];
    }
    for (const [key, code] of Object.entries(CITY_DISTRIBUTOR_MAP)) {
      if (cityKey.includes(key) || key.includes(cityKey)) {
        return code;
      }
    }
  }
  const uf = normalizeUf(state);
  if (uf && STATE_DEFAULT_DISTRIBUTOR[uf]) {
    return STATE_DEFAULT_DISTRIBUTOR[uf];
  }
  return 'CPFL-PAULISTA';
}

export function loadCachedAneelSnapshot(): AneelTariffSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ANEEL_TARIFFS_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AneelTariffSnapshot;
    if (!parsed || !Array.isArray(parsed.distributors) || parsed.distributors.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedAneelSnapshot(snapshot: AneelTariffSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ANEEL_TARIFFS_LOCAL_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota issues
  }
}

export async function loadAneelSnapshotFromCloud(): Promise<AneelTariffSnapshot | null> {
  const local = loadCachedAneelSnapshot();
  try {
    const configs = await dataService.getAll<{ id: string; value?: string }>(
      'system_configs',
      undefined,
      true,
    );
    const entry = configs.find((c) => c.id === ANEEL_TARIFFS_CLOUD_CONFIG_ID);
    if (!entry?.value) return local;
    const remote = JSON.parse(entry.value) as AneelTariffSnapshot;
    if (!remote || !Array.isArray(remote.distributors) || remote.distributors.length === 0) {
      return local;
    }
    if (!local || (remote.syncedAt || '') >= (local.syncedAt || '')) {
      saveCachedAneelSnapshot(remote);
      return remote;
    }
    return local;
  } catch {
    return local;
  }
}

export async function saveAneelSnapshotToCloud(
  snapshot: AneelTariffSnapshot,
): Promise<void> {
  saveCachedAneelSnapshot(snapshot);
  try {
    await dataService.save('system_configs', {
      id: ANEEL_TARIFFS_CLOUD_CONFIG_ID,
      value: JSON.stringify(snapshot),
    });
  } catch {
    // non-fatal, local cache already saved
  }
}

export function isAneelSnapshotStale(snapshot: AneelTariffSnapshot | null): boolean {
  if (!snapshot || !snapshot.syncedAt) return true;
  if (snapshot.source !== 'aneel_live') return true;
  const ageMs = Date.now() - new Date(snapshot.syncedAt).getTime();
  if (!Number.isFinite(ageMs) || ageMs > AUTO_REFRESH_AGE_MS) return true;

  // Also refresh automatically when calendar year crosses into 2027+
  const currentYear = new Date().getFullYear();
  if (snapshot.referenceYear !== currentYear) return true;

  return false;
}

export async function syncAneelTariffsFromServer(options?: {
  force?: boolean;
}): Promise<AneelTariffSnapshot> {
  const query = options?.force ? '?force=1' : '';
  const resp = await fetch(`/api/monitoramento/aneel-tariffs${query}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const payload = (await resp.json()) as {
    ok?: boolean;
    snapshot?: AneelTariffSnapshot;
    error?: string;
  };
  if (!resp.ok || !payload.ok || !payload.snapshot) {
    throw new Error(
      payload.error || 'Não foi possível sincronizar as tarifas oficiais da ANEEL.',
    );
  }
  await saveAneelSnapshotToCloud(payload.snapshot);
  return payload.snapshot;
}

export function findDistributorTariff(
  snapshot: AneelTariffSnapshot | null,
  code?: string | null,
  city?: string | null,
  state?: string | null,
): AneelDistributorTariff | null {
  if (!snapshot || snapshot.distributors.length === 0) return null;
  const targetCode = (code || '').trim() || resolveDistributorForLocation(city, state);
  const exact = snapshot.distributors.find(
    (d) => d.code.toLowerCase() === targetCode.toLowerCase(),
  );
  if (exact) return exact;

  const uf = normalizeUf(state);
  if (uf) {
    const byUf = snapshot.distributors.find((d) => d.uf === uf);
    if (byUf) return byUf;
  }
  return snapshot.distributors[0] ?? null;
}

/**
 * Evaluates the 2027 Brazilian solar & tax tariff transition alert status:
 * - Lei 14.300/2022: Fio B increases from 60% (2026) to 75% on 01/01/2027 (GD II).
 * - Reforma Tributária (EC 132/2023 + LC 214/2025): PIS/COFINS replaced by CBS "por fora" on 01/01/2027.
 */
export function getRegulatory2027AlertStatus(
  nowDate: Date = new Date(),
): Regulatory2027AlertInfo {
  const transitionStart = new Date('2027-01-01T00:00:00-03:00');
  const diffMs = transitionStart.getTime() - nowDate.getTime();
  const daysUntil2027 = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (daysUntil2027 <= 0) {
    return {
      phase: 'active',
      milestoneKey: '2027_active',
      daysUntil2027: 0,
      headline: 'Novas regras tarifárias de 2027 em vigor (Fio B 75% + CBS)',
      summary:
        'A partir de janeiro de 2027, sistemas GD II passam a pagar 75% do Fio B sobre a energia injetada/compensada e a CBS substitui PIS/COFINS na conta de luz.',
      fioBFromPct: 60,
      fioBToPct: 75,
      taxChangeSummary:
        'Extinção de PIS/COFINS com entrada da CBS calculada "por fora" (ICMS segue até 2029).',
      effectiveDateLabel: 'Vigente desde 01/01/2027',
      isUrgent: true,
    };
  }

  if (daysUntil2027 <= 30) {
    return {
      phase: 'imminent',
      milestoneKey: '2027_imminent_30d',
      daysUntil2027,
      headline: `Faltam ${daysUntil2027} ${daysUntil2027 === 1 ? 'dia' : 'dias'} para as mudanças tarifárias de 2027`,
      summary:
        'Em 01/01/2027 o Fio B (Lei 14.300 — GD II) sobe de 60% para 75% sobre a energia compensada e a CBS substitui PIS/COFINS na fatura. Revise o regime GD das usinas e mantenha a sincronização ANEEL ativa.',
      fioBFromPct: 60,
      fioBToPct: 75,
      taxChangeSummary:
        'Reforma Tributária: PIS/COFINS substituído pela CBS "por fora" a partir de 01/01/2027.',
      effectiveDateLabel: 'Início em 01/01/2027',
      isUrgent: true,
    };
  }

  return {
    phase: 'upcoming',
    milestoneKey: '2027_upcoming',
    daysUntil2027,
    headline: `Preparação para mudanças tarifárias de 2027 (${daysUntil2027} dias)`,
    summary:
      'Em 01/01/2027 o escalonamento do Fio B (GD II) passa de 60% para 75% e entra a CBS no lugar de PIS/COFINS.',
    fioBFromPct: 60,
    fioBToPct: 75,
    taxChangeSummary:
      'Reforma Tributária: PIS/COFINS substituído pela CBS "por fora" em 2027.',
    effectiveDateLabel: 'Início em 01/01/2027',
    isUrgent: false,
  };
}

export function getDistributorRenewalAlert(
  distributor: AneelDistributorTariff | null,
  nowDate: Date = new Date(),
): DistributorRenewalAlert | null {
  if (!distributor || !distributor.validUntil) return null;
  const end = new Date(`${distributor.validUntil}T23:59:59-03:00`);
  if (Number.isNaN(end.getTime())) return null;
  const daysRemaining = Math.ceil(
    (end.getTime() - nowDate.getTime()) / (1000 * 60 * 60 * 24),
  );
  if (daysRemaining > 35) return null;

  if (daysRemaining <= 0) {
    return {
      distributorName: distributor.displayName,
      validUntil: distributor.validUntil,
      daysRemaining: 0,
      expired: true,
      message: `Vigência tarifária da ${distributor.displayName} encerrada em ${distributor.validUntil.split('-').reverse().join('/')}. Atualize as tarifas ANEEL para puxar a nova resolução.`,
    };
  }

  return {
    distributorName: distributor.displayName,
    validUntil: distributor.validUntil,
    daysRemaining,
    expired: false,
    message: `Reajuste anual da ${distributor.displayName} previsto em ${daysRemaining} ${daysRemaining === 1 ? 'dia' : 'dias'} (vigência atual até ${distributor.validUntil.split('-').reverse().join('/')}).`,
  };
}

export function isAlert2027Dismissed(milestoneKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ALERT_2027_DISMISSED_KEY) === milestoneKey;
  } catch {
    return false;
  }
}

export function dismissAlert2027(milestoneKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ALERT_2027_DISMISSED_KEY, milestoneKey);
  } catch {
    // ignore
  }
}
