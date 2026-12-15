import type { Instalador, LavagemClient, SavedOrcamento, Supplier } from '../types';
import { dataService } from './dataService';
import type {
  OrnerClient,
  OrnerCollection,
  OrnerDataProvider,
  OrnerInstalador,
  OrnerOrcamento,
  OrnerStockItem,
  OrnerSupplier,
  OrnerSystemConfig,
} from '../src/modules/novo-orcamento';
import {
  FALLBACK_BATTERIES,
  FALLBACK_HYBRID_INVERTERS,
  FALLBACK_INVERTERS,
  FALLBACK_MODULES,
} from '../src/modules/novo-orcamento/data/solarReference';

const LEGACY_LOCAL_PREFIX = 'orner_solar_v2_stage1_';
const SOLAR_CATALOG_TABLE = 'solar_catalog_items';

const DEFAULT_SOLAR_DISTRIBUTORS: OrnerSupplier[] = [
  { id: 'sup-aldo', name: 'Aldo Solar', phone: '(44) 3261-2000', lead_time_days: 5 },
  { id: 'sup-fotus', name: 'Fotus Distribuidora', phone: '(27) 3025-8800', lead_time_days: 7 },
  { id: 'sup-weg', name: 'WEG Solar', phone: '(47) 3276-4000', lead_time_days: 6 },
  { id: 'sup-edeltec', name: 'Edeltec Solar', phone: '(19) 3500-4400', lead_time_days: 4 },
];

const DEFAULT_SEED_STOCK: OrnerStockItem[] = [
  ...FALLBACK_MODULES,
  ...FALLBACK_INVERTERS,
  ...FALLBACK_HYBRID_INVERTERS,
  ...FALLBACK_BATTERIES,
];

const VALID_CLIENT_SEGMENTS = new Set(['Residencial', 'Comercial', 'Industrial', 'Rural']);

function readLegacyLocalList<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LEGACY_LOCAL_PREFIX}${key}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toNullableNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function mapRealClientToOrnerClient(c: LavagemClient): OrnerClient {
  const seg =
    typeof c.segment === 'string' && VALID_CLIENT_SEGMENTS.has(c.segment)
      ? (c.segment as OrnerClient['segment'])
      : undefined;

  return {
    id: String(c.id),
    name: c.name || '',
    phone: c.phone || '',
    cep: c.cep || '',
    address: c.address || '',
    address_number: c.address_number || '',
    neighborhood: c.neighborhood || '',
    complement: c.complement || '',
    city: c.city || '',
    uf: c.uf || '',
    plates_count: Number(c.plates_count || 0),
    document: c.document || '',
    email: c.email || '',
    consumer_unit: c.consumer_unit || '',
    segment: seg,
  };
}

function mapOrnerClientPartialToDb(partial: Partial<OrnerClient>): Partial<LavagemClient> {
  const mapped: Partial<LavagemClient> = {};
  if (partial.name !== undefined) mapped.name = partial.name;
  if (partial.phone !== undefined) mapped.phone = partial.phone;
  if (partial.cep !== undefined) mapped.cep = partial.cep;
  if (partial.address !== undefined) mapped.address = partial.address;
  if (partial.address_number !== undefined) mapped.address_number = partial.address_number;
  if (partial.neighborhood !== undefined) mapped.neighborhood = partial.neighborhood;
  if (partial.complement !== undefined) mapped.complement = partial.complement;
  if (partial.city !== undefined) mapped.city = partial.city;
  if (partial.uf !== undefined) mapped.uf = partial.uf;
  if (partial.plates_count !== undefined) mapped.plates_count = Number(partial.plates_count || 0);
  if (partial.document !== undefined) mapped.document = partial.document;
  if (partial.email !== undefined) mapped.email = partial.email;
  if (partial.consumer_unit !== undefined) mapped.consumer_unit = partial.consumer_unit;
  if (partial.segment !== undefined) mapped.segment = partial.segment;
  return mapped;
}

const QUOTE_CLIENT_ID_PREFIX = 'orc-client-';

function normalizeClientLookupName(name?: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function cleanDocumentDigits(doc?: string): string {
  return String(doc || '').replace(/\D/g, '');
}

function extractClientFromOrcamento(orc: SavedOrcamento): {
  linkedIds: string[];
  client: OrnerClient;
} | null {
  const fs = (orc?.formState || {}) as Record<string, any>;
  const variants = Array.isArray(orc?.variants) ? orc.variants : [];
  const principalVariant =
    variants.find((v) => v?.isPrincipal) || variants[0] || undefined;
  const vfs = (principalVariant?.formState || {}) as Record<string, any>;
  const solarClient =
    (fs.solarV2FormState?.client as Record<string, any> | undefined) ||
    (vfs.solarV2FormState?.client as Record<string, any> | undefined) ||
    {};

  const name = String(
    solarClient.name || fs.nomeCliente || vfs.nomeCliente || '',
  ).trim();
  if (!name) return null;

  const rawSegment = solarClient.segment || fs.segmento;
  const seg =
    typeof rawSegment === 'string' && VALID_CLIENT_SEGMENTS.has(rawSegment)
      ? (rawSegment as OrnerClient['segment'])
      : undefined;

  const linkedIds = [
    orc.client_id,
    orc.clienteExistenteId,
    fs.clienteExistenteId,
    solarClient.clientId,
  ]
    .map((v) => (v !== undefined && v !== null ? String(v).trim() : ''))
    .filter((v) => v.length > 0 && !v.startsWith(QUOTE_CLIENT_ID_PREFIX));

  const platesCount =
    Number(orc.placas_qtd || 0) ||
    Number(orc.calculated?.placasQtd || 0) ||
    Number(principalVariant?.calculated?.placasQtd || 0) ||
    Number(fs.terceiroInstalacaoQtd || 0) ||
    Number(vfs.terceiroInstalacaoQtd || 0) ||
    0;

  return {
    linkedIds,
    client: {
      id: `${QUOTE_CLIENT_ID_PREFIX}${String(orc.id)}`,
      name,
      phone: String(
        solarClient.phone || fs.telefoneTitular || vfs.telefoneTitular || '',
      ).trim(),
      cep: String(solarClient.cep || fs.cep || vfs.cep || '').trim(),
      address: String(
        solarClient.address || fs.enderecoCompleto || vfs.enderecoCompleto || '',
      ).trim(),
      address_number: String(
        solarClient.addressNumber || fs.numero || vfs.numero || '',
      ).trim(),
      neighborhood: String(
        solarClient.neighborhood || fs.bairro || vfs.bairro || '',
      ).trim(),
      complement: String(
        solarClient.complement || fs.complemento || vfs.complemento || '',
      ).trim(),
      city: String(solarClient.city || fs.cidade || vfs.cidade || '').trim(),
      uf: String(solarClient.uf || fs.uf || vfs.uf || '')
        .trim()
        .toUpperCase(),
      plates_count: platesCount,
      document: String(
        solarClient.document || fs.cpfCnpj || vfs.cpfCnpj || '',
      ).trim(),
      email: String(solarClient.email || fs.email || vfs.email || '').trim(),
      consumer_unit: String(
        solarClient.consumerUnit ||
          fs.unidadeConsumidora ||
          vfs.unidadeConsumidora ||
          '',
      ).trim(),
      segment: seg,
    },
  };
}

function mergeMissingClientFields(
  target: OrnerClient,
  source: OrnerClient,
): OrnerClient {
  return {
    ...target,
    phone: target.phone || source.phone,
    cep: target.cep || source.cep,
    address: target.address || source.address,
    address_number: target.address_number || source.address_number,
    neighborhood: target.neighborhood || source.neighborhood,
    complement: target.complement || source.complement,
    city: target.city || source.city,
    uf: target.uf || source.uf,
    plates_count: target.plates_count || source.plates_count,
    document: target.document || source.document,
    email: target.email || source.email,
    consumer_unit: target.consumer_unit || source.consumer_unit,
    segment: target.segment || source.segment,
  };
}

function mapRealInstalador(i: Instalador): OrnerInstalador {
  return {
    id: String(i.id),
    nome: i.nome || '',
    cep: i.cep || '',
    endereco: i.endereco || '',
    cidade: i.cidade || '',
    uf: i.uf || '',
    valor_km: Number(i.valor_km || 0),
    ativo: Boolean(i.ativo),
  };
}

function mapRealSupplier(s: Supplier): OrnerSupplier {
  return {
    id: String(s.id),
    name: s.name || '',
    cnpj: s.cnpj || undefined,
    phone: s.phone || undefined,
    email: s.email || undefined,
    lead_time_days: toNullableNumber(s.lead_time_days),
  };
}

function mapDbCatalogRowToOrnerStock(row: any): OrnerStockItem {
  return {
    id: String(row.id),
    category: row.category || 'modulo',
    name: row.name || undefined,
    brand: row.brand || '',
    model: row.model || '',
    sku: row.sku || undefined,
    supplier_id: row.supplier_id || undefined,
    quantity: Number(row.quantity ?? 0),
    unit_cost: Number(row.unit_cost ?? 0),
    power_wp: toNullableNumber(row.power_wp),
    efficiency: toNullableNumber(row.efficiency),
    temp_coeff_pmax: toNullableNumber(row.temp_coeff_pmax),
    degradation_annual_pct: toNullableNumber(row.degradation_annual_pct),
    area_m2: toNullableNumber(row.area_m2),
    weight_kg: toNullableNumber(row.weight_kg),
    technology: row.technology || undefined,
    warranty_product_years: toNullableNumber(row.warranty_product_years),
    warranty_performance_years: toNullableNumber(row.warranty_performance_years),
    inverter_type: row.inverter_type || undefined,
    nominal_power_kw: toNullableNumber(row.nominal_power_kw),
    max_dc_power_kw: toNullableNumber(row.max_dc_power_kw),
    mppt_count: toNullableNumber(row.mppt_count),
    inverter_efficiency_pct: toNullableNumber(row.inverter_efficiency_pct),
    voltage: row.voltage || undefined,
    phase: row.phase || undefined,
    warranty_years: toNullableNumber(row.warranty_years),
    capacity_kwh: toNullableNumber(row.capacity_kwh),
    battery_voltage_v: toNullableNumber(row.battery_voltage_v),
    battery_chemistry: row.battery_chemistry || undefined,
    dod_pct: toNullableNumber(row.dod_pct),
    cycles: toNullableNumber(row.cycles),
    distributors: Array.isArray(row.distributors) ? row.distributors : undefined,
    catalog_source: row.catalog_source || 'local',
    synced_at: row.synced_at || undefined,
    datasheet_name: row.datasheet_name || undefined,
    datasheet_mime: row.datasheet_mime || undefined,
    datasheet_size_bytes: toNullableNumber(row.datasheet_size_bytes),
    datasheet_data_url: row.datasheet_data_url || undefined,
  };
}

function mapOrnerStockToDbRow(
  item: Partial<OrnerStockItem>,
  userId: string,
  isFullSave: boolean,
): Record<string, any> {
  const row: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (isFullSave) {
    row.id = String(item.id ?? `cat-${Date.now()}`);
    row.owner_id = userId;
    row.category = item.category || 'modulo';
    row.brand = item.brand || '';
    row.model = item.model || '';
    row.quantity = Number(item.quantity ?? 0);
    row.unit_cost = Number(item.unit_cost ?? 0);
    row.active = true;
  } else {
    if (item.category !== undefined) row.category = item.category;
    if (item.brand !== undefined) row.brand = item.brand;
    if (item.model !== undefined) row.model = item.model;
    if (item.quantity !== undefined) row.quantity = Number(item.quantity ?? 0);
    if (item.unit_cost !== undefined) row.unit_cost = Number(item.unit_cost ?? 0);
  }

  if (item.name !== undefined) row.name = item.name;
  if (item.sku !== undefined) row.sku = item.sku;
  if (item.supplier_id !== undefined) row.supplier_id = item.supplier_id;
  if (item.power_wp !== undefined) row.power_wp = toNullableNumber(item.power_wp) ?? null;
  if (item.efficiency !== undefined) row.efficiency = toNullableNumber(item.efficiency) ?? null;
  if (item.temp_coeff_pmax !== undefined)
    row.temp_coeff_pmax = toNullableNumber(item.temp_coeff_pmax) ?? null;
  if (item.degradation_annual_pct !== undefined)
    row.degradation_annual_pct = toNullableNumber(item.degradation_annual_pct) ?? null;
  if (item.area_m2 !== undefined) row.area_m2 = toNullableNumber(item.area_m2) ?? null;
  if (item.weight_kg !== undefined) row.weight_kg = toNullableNumber(item.weight_kg) ?? null;
  if (item.technology !== undefined) row.technology = item.technology;
  if (item.warranty_product_years !== undefined)
    row.warranty_product_years = toNullableNumber(item.warranty_product_years) ?? null;
  if (item.warranty_performance_years !== undefined)
    row.warranty_performance_years = toNullableNumber(item.warranty_performance_years) ?? null;
  if (item.inverter_type !== undefined) row.inverter_type = item.inverter_type;
  if (item.nominal_power_kw !== undefined)
    row.nominal_power_kw = toNullableNumber(item.nominal_power_kw) ?? null;
  if (item.max_dc_power_kw !== undefined)
    row.max_dc_power_kw = toNullableNumber(item.max_dc_power_kw) ?? null;
  if (item.mppt_count !== undefined) row.mppt_count = toNullableNumber(item.mppt_count) ?? null;
  if (item.inverter_efficiency_pct !== undefined)
    row.inverter_efficiency_pct = toNullableNumber(item.inverter_efficiency_pct) ?? null;
  if (item.voltage !== undefined) row.voltage = item.voltage;
  if (item.phase !== undefined) row.phase = item.phase;
  if (item.warranty_years !== undefined)
    row.warranty_years = toNullableNumber(item.warranty_years) ?? null;
  if (item.capacity_kwh !== undefined)
    row.capacity_kwh = toNullableNumber(item.capacity_kwh) ?? null;
  if (item.battery_voltage_v !== undefined)
    row.battery_voltage_v = toNullableNumber(item.battery_voltage_v) ?? null;
  if (item.battery_chemistry !== undefined) row.battery_chemistry = item.battery_chemistry;
  if (item.dod_pct !== undefined) row.dod_pct = toNullableNumber(item.dod_pct) ?? null;
  if (item.cycles !== undefined) row.cycles = toNullableNumber(item.cycles) ?? null;
  if (item.distributors !== undefined)
    row.distributors = Array.isArray(item.distributors) ? item.distributors : [];
  if (item.catalog_source !== undefined) row.catalog_source = item.catalog_source;
  if (item.synced_at !== undefined) row.synced_at = item.synced_at || null;
  if (item.datasheet_name !== undefined) row.datasheet_name = item.datasheet_name;
  if (item.datasheet_mime !== undefined) row.datasheet_mime = item.datasheet_mime;
  if (item.datasheet_size_bytes !== undefined)
    row.datasheet_size_bytes = toNullableNumber(item.datasheet_size_bytes) ?? null;
  if (item.datasheet_data_url !== undefined) row.datasheet_data_url = item.datasheet_data_url;

  return row;
}

function normalizeConfigKey(rawKey?: string, rawId?: string): string {
  const base = String(rawKey || rawId || '').trim();
  return base.replace(/^cfg-/, '');
}

function mapSavedOrcamentoToLightweightOrner(o: SavedOrcamento): OrnerOrcamento | null {
  const rawCode =
    o.code ||
    o.formState?.solarV2?.quoteCode ||
    o.formState?.solarV2FormState?.code ||
    '';
  const isStructuredCode = /^ORC-\d{4}-\d{1,6}$/i.test(rawCode.trim());
  if (!isStructuredCode) return null;

  return {
    id: String(o.id),
    code: rawCode.trim(),
    owner_id: String(o.owner_id || ''),
    owner_name: o.owner_name,
    savedAt: o.savedAt,
    status: o.status,
    client_id: o.client_id || o.clienteExistenteId,
    formState: o.formState?.solarV2FormState || o.formState,
    calculated: o.calculated,
    custos_estimados: o.custos_estimados as any,
  };
}

/**
 * Provedor conectado ao Supabase para Orçamento Solar V2 e Configurações > Catálogo Solar:
 * - Catálogo técnico ('stock_items' do módulo) → tabela dedicada `solar_catalog_items` (sem poluir o estoque físico).
 * - Clientes ('lavagem_clients') → tabela `lavagem_clients` com os novos campos (CPF/CNPJ, e-mail, bairro, UC, segmento).
 * - Configurações e marcas preferenciais ('system_configs') → tabela `system_configs`.
 * - Fornecedores ('suppliers') e Instaladores ('instaladores') → tabelas reais do Supabase.
 * - Orçamentos ('orcamentos') → leitura real para geração sequencial de código; a gravação oficial ocorre
 *   em `OrcamentoSolarV2Page.handlePersistToListaOrcamentos` para evitar duplicidade de registro.
 */
export function createSolarV2SupabaseProvider(userId: string): OrnerDataProvider {
  const getSolarCatalog = async (): Promise<OrnerStockItem[]> => {
    try {
      const remoteRows = await dataService.getAll<any>(SOLAR_CATALOG_TABLE, undefined, true);
      const activeRemote = (remoteRows || [])
        .filter((row) => row && row.active !== false && row.brand && row.model)
        .map(mapDbCatalogRowToOrnerStock);

      if (activeRemote.length > 0) {
        return activeRemote;
      }

      // Primeira carga com tabela vazia: migra catálogo local (se existir) ou semeia o catálogo inicial no Supabase
      const legacyLocal = readLegacyLocalList<OrnerStockItem>('stock_items');
      const initialSeed = legacyLocal.length > 0 ? legacyLocal : DEFAULT_SEED_STOCK;
      const rowsToSeed = initialSeed.map((item) => mapOrnerStockToDbRow(item, userId, true));
      try {
        await dataService.saveAll<any>(SOLAR_CATALOG_TABLE, rowsToSeed as any);
      } catch (seedErr) {
        console.warn('[Catálogo Solar] Seed inicial em solar_catalog_items falhou, usando fallback:', seedErr);
      }
      return initialSeed;
    } catch (e) {
      console.warn('[Catálogo Solar] Erro ao ler solar_catalog_items, usando catálogo padrão:', e);
      return DEFAULT_SEED_STOCK;
    }
  };

  const getClients = async (): Promise<OrnerClient[]> => {
    const [rawClients, rawQuotes] = await Promise.all([
      dataService
        .getAll<LavagemClient>('lavagem_clients', userId, true)
        .catch((e) => {
          console.warn('[Orçamento Solar V2] Erro ao ler lavagem_clients:', e);
          return [] as LavagemClient[];
        }),
      dataService
        .getAll<SavedOrcamento>('orcamentos', userId, true)
        .catch((e) => {
          console.warn('[Orçamento Solar V2] Erro ao ler orcamentos para base de clientes:', e);
          return [] as SavedOrcamento[];
        }),
    ]);

    const unified: OrnerClient[] = [];
    const indexById = new Map<string, number>();
    const indexByDoc = new Map<string, number>();
    const indexByName = new Map<string, number>();

    const registerClient = (c: OrnerClient) => {
      const idx = unified.length;
      unified.push(c);
      indexById.set(String(c.id), idx);
      const docDigits = cleanDocumentDigits(c.document);
      if (docDigits.length === 11 || docDigits.length === 14) {
        indexByDoc.set(docDigits, idx);
      }
      const normName = normalizeClientLookupName(c.name);
      if (normName && !indexByName.has(normName)) {
        indexByName.set(normName, idx);
      }
    };

    (rawClients || [])
      .filter((c) => !c.is_archived && c.name)
      .map(mapRealClientToOrnerClient)
      .forEach(registerClient);

    const sortedQuotes = [...(rawQuotes || [])].sort((a, b) => {
      const timeA = a?.savedAt ? new Date(a.savedAt).getTime() : Number(a?.id || 0);
      const timeB = b?.savedAt ? new Date(b.savedAt).getTime() : Number(b?.id || 0);
      return timeB - timeA;
    });

    sortedQuotes.forEach((orc) => {
      const extracted = extractClientFromOrcamento(orc);
      if (!extracted) return;

      const { linkedIds, client } = extracted;
      let existingIdx: number | undefined;

      for (const lid of linkedIds) {
        if (indexById.has(lid)) {
          existingIdx = indexById.get(lid);
          break;
        }
      }

      if (existingIdx === undefined) {
        const docDigits = cleanDocumentDigits(client.document);
        if ((docDigits.length === 11 || docDigits.length === 14) && indexByDoc.has(docDigits)) {
          existingIdx = indexByDoc.get(docDigits);
        }
      }

      if (existingIdx === undefined) {
        const normName = normalizeClientLookupName(client.name);
        if (normName && indexByName.has(normName)) {
          existingIdx = indexByName.get(normName);
        }
      }

      if (existingIdx !== undefined) {
        unified[existingIdx] = mergeMissingClientFields(unified[existingIdx], client);
      } else {
        registerClient(client);
      }
    });

    return unified.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };

  const getSuppliers = async (): Promise<OrnerSupplier[]> => {
    let realSuppliers: OrnerSupplier[] = [];
    try {
      const raw = await dataService.getAll<Supplier>('suppliers', undefined, true);
      realSuppliers = (raw || [])
        .filter((s) => s.name && s.active !== false)
        .map(mapRealSupplier);
    } catch (e) {
      console.warn('[Orçamento Solar V2] Erro ao ler suppliers:', e);
    }

    const byName = new Map<string, OrnerSupplier>();
    DEFAULT_SOLAR_DISTRIBUTORS.forEach((s) => byName.set(s.name.toLowerCase(), s));
    realSuppliers.forEach((s) => byName.set(s.name.toLowerCase(), s));
    return Array.from(byName.values());
  };

  const getConfigs = async (): Promise<OrnerSystemConfig[]> => {
    const merged = new Map<string, OrnerSystemConfig>();

    merged.set('empresa_nome', {
      id: 'empresa_nome',
      key: 'empresa_nome',
      value: 'Orner Energia Solar',
    });

    try {
      const realConfigs = await dataService.getAll<any>('system_configs', undefined, true);
      (realConfigs || []).forEach((cfg: any) => {
        const key = normalizeConfigKey(cfg.key, cfg.id);
        if (!key) return;
        const parsedValue =
          key === 'catalogo_auto_sync'
            ? cfg.value === true || cfg.value === 'true'
            : cfg.value;
        merged.set(key, {
          id: String(cfg.id || key),
          key,
          value: parsedValue,
          label: cfg.label || undefined,
        });
        if (key === 'km_value_budget' || (key === 'km_value' && !merged.has('valor_km_padrao'))) {
          const parsedKm = Number(cfg.value);
          if (!Number.isNaN(parsedKm) && parsedKm > 0) {
            merged.set('valor_km_padrao', {
              id: 'valor_km_padrao',
              key: 'valor_km_padrao',
              value: parsedKm,
            });
          }
        }
      });
    } catch (e) {
      console.warn('[Orçamento Solar V2] Erro ao ler system_configs:', e);
    }

    return Array.from(merged.values());
  };

  return {
    async getAll<T = any>(collection: OrnerCollection): Promise<T[]> {
      switch (collection) {
        case 'lavagem_clients':
          return (await getClients()) as T[];
        case 'instaladores': {
          try {
            const raw = await dataService.getAll<Instalador>('instaladores', undefined, true);
            return (raw || []).filter((i) => i.ativo).map(mapRealInstalador) as T[];
          } catch {
            return [] as T[];
          }
        }
        case 'suppliers':
          return (await getSuppliers()) as T[];
        case 'system_configs':
          return (await getConfigs()) as T[];
        case 'stock_items':
          return (await getSolarCatalog()) as T[];
        case 'orcamentos': {
          try {
            const raw = await dataService.getPartial<SavedOrcamento>(
              'orcamentos',
              'id, owner_id, owner_name, savedAt, status, code, version, client_id, clienteExistenteId',
              userId,
              true,
            );
            return (raw || [])
              .map(mapSavedOrcamentoToLightweightOrner)
              .filter((item): item is OrnerOrcamento => item !== null) as T[];
          } catch {
            return [] as T[];
          }
        }
        default:
          return [] as T[];
      }
    },

    async getById<T = any>(collection: OrnerCollection, id: string): Promise<T | null> {
      const items = await this.getAll<any>(collection);
      return (items.find((item) => String(item.id) === String(id)) as T) ?? null;
    },

    async save<T = any>(collection: OrnerCollection, item: T): Promise<T> {
      switch (collection) {
        case 'stock_items': {
          const stockItem = item as unknown as OrnerStockItem;
          const dbRow = mapOrnerStockToDbRow(stockItem, userId, true);
          const saved = await dataService.save<any>(SOLAR_CATALOG_TABLE, dbRow as any);
          return mapDbCatalogRowToOrnerStock(saved) as unknown as T;
        }
        case 'lavagem_clients': {
          const client = item as unknown as OrnerClient;
          const newRecord: LavagemClient = {
            id: String(client.id || `cli-${Date.now()}`),
            owner_id: userId,
            name: (client.name || '').trim(),
            phone: client.phone || '',
            cep: client.cep || '',
            address: client.address || '',
            address_number: client.address_number || '',
            neighborhood: client.neighborhood || '',
            complement: client.complement || '',
            city: client.city || '',
            uf: client.uf || '',
            plates_count: Number(client.plates_count || 0),
            document: client.document || '',
            email: client.email || '',
            consumer_unit: client.consumer_unit || '',
            segment: client.segment || 'Residencial',
          };
          const saved = await dataService.save<LavagemClient>('lavagem_clients', newRecord);
          return mapRealClientToOrnerClient(saved) as unknown as T;
        }
        case 'system_configs': {
          const cfg = item as unknown as OrnerSystemConfig;
          const key = normalizeConfigKey(cfg.key, cfg.id);
          const dbRow = {
            id: key,
            key,
            value:
              typeof cfg.value === 'string' ? cfg.value : String(cfg.value ?? ''),
            label: cfg.label || undefined,
            updated_at: new Date().toISOString(),
          };
          await dataService.save<any>('system_configs', dbRow as any);
          return {
            id: key,
            key,
            value: cfg.value,
            label: cfg.label,
          } as unknown as T;
        }
        case 'orcamentos':
          // A gravação oficial em `orcamentos` é executada por OrcamentoSolarV2Page.handlePersistToListaOrcamentos
          // com ID numérico compatível com o schema da tabela e todas as variantes unificadas.
          return item;
        default:
          return item;
      }
    },

    async update<T = any>(
      collection: OrnerCollection,
      id: string,
      partial: Partial<T>,
    ): Promise<T | null> {
      switch (collection) {
        case 'stock_items': {
          const patch = mapOrnerStockToDbRow(
            { ...(partial as unknown as Partial<OrnerStockItem>), id },
            userId,
            false,
          );
          await dataService.update<any>(SOLAR_CATALOG_TABLE, id, patch);
          const refreshed = await dataService.getById<any>(SOLAR_CATALOG_TABLE, id);
          return refreshed
            ? (mapDbCatalogRowToOrnerStock(refreshed) as unknown as T)
            : ({ ...(partial as any), id } as T);
        }
        case 'lavagem_clients': {
          if (String(id).startsWith(QUOTE_CLIENT_ID_PREFIX)) {
            const clientPartial = partial as unknown as Partial<OrnerClient>;
            const createdRecord: OrnerClient = {
              id: `cli-${Date.now()}`,
              name: (clientPartial.name || '').trim(),
              phone: clientPartial.phone || '',
              cep: clientPartial.cep || '',
              address: clientPartial.address || '',
              address_number: clientPartial.address_number || '',
              neighborhood: clientPartial.neighborhood || '',
              complement: clientPartial.complement || '',
              city: clientPartial.city || '',
              uf: clientPartial.uf || '',
              plates_count: Number(clientPartial.plates_count || 0),
              document: clientPartial.document || '',
              email: clientPartial.email || '',
              consumer_unit: clientPartial.consumer_unit || '',
              segment: clientPartial.segment || 'Residencial',
            };
            return (await this.save<OrnerClient>('lavagem_clients', createdRecord)) as unknown as T;
          }
          const mappedPartial = mapOrnerClientPartialToDb(
            partial as unknown as Partial<OrnerClient>,
          );
          await dataService.update<LavagemClient>('lavagem_clients', id, mappedPartial);
          const refreshed = await dataService.getById<LavagemClient>('lavagem_clients', id);
          return refreshed
            ? (mapRealClientToOrnerClient(refreshed) as unknown as T)
            : ({ ...(partial as any), id } as T);
        }
        case 'system_configs': {
          const cfgPartial = partial as unknown as Partial<OrnerSystemConfig>;
          const key = normalizeConfigKey(cfgPartial.key, id);
          const dbRow = {
            id: key,
            key,
            value:
              typeof cfgPartial.value === 'string'
                ? cfgPartial.value
                : String(cfgPartial.value ?? ''),
            label: cfgPartial.label || undefined,
            updated_at: new Date().toISOString(),
          };
          await dataService.save<any>('system_configs', dbRow as any);
          return {
            id: key,
            key,
            value: cfgPartial.value ?? '',
            label: cfgPartial.label,
          } as unknown as T;
        }
        case 'orcamentos':
          return { ...(partial as any), id } as T;
        default:
          return { ...(partial as any), id } as T;
      }
    },

    async delete(collection: OrnerCollection, id: string): Promise<boolean> {
      switch (collection) {
        case 'stock_items':
          return dataService.delete(SOLAR_CATALOG_TABLE, id);
        case 'lavagem_clients':
          return dataService.delete('lavagem_clients', id);
        case 'system_configs':
          return dataService.delete('system_configs', id);
        case 'orcamentos':
          return dataService.delete('orcamentos', id);
        default:
          return false;
      }
    },
  };
}

/** Alias mantido para compatibilidade com importações existentes */
export const createSafeStage1DataProvider = createSolarV2SupabaseProvider;
