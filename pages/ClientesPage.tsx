import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { LavagemClient, Page, SavedOrcamento, User } from '../types';
import { dataService } from '../services/dataService';
import Modal from '../components/Modal';

interface ClientesPageProps {
  currentUser: User;
  setCurrentPage: (page: Page) => void;
  onEditOrcamento: (orcamento: SavedOrcamento) => void;
  onConsultOrcamento: (orcamento: SavedOrcamento) => void;
  hasGlobalView?: boolean;
}

type ClientSource = 'registered' | 'quote_only';
type SourceFilter = 'all' | 'registered' | 'quote_only';
type SegmentOption = 'Residencial' | 'Comercial' | 'Industrial' | 'Rural';

interface UnifiedClientRow {
  key: string;
  source: ClientSource;
  registeredId?: string;
  rawClient?: LavagemClient;
  name: string;
  phone: string;
  email: string;
  document: string;
  cep: string;
  address: string;
  address_number: string;
  neighborhood: string;
  complement: string;
  city: string;
  uf: string;
  consumer_unit: string;
  segment: SegmentOption;
  plates_count: number;
  observations: string;
  quotes: SavedOrcamento[];
  totalQuotedValue: number;
  latestQuoteDate?: string;
}

interface ClientFormState {
  name: string;
  segment: SegmentOption;
  document: string;
  phone: string;
  email: string;
  consumer_unit: string;
  cep: string;
  address: string;
  address_number: string;
  neighborhood: string;
  complement: string;
  city: string;
  uf: string;
  plates_count: string;
  observations: string;
}

const VALID_SEGMENTS: SegmentOption[] = [
  'Residencial',
  'Comercial',
  'Industrial',
  'Rural',
];

const EMPTY_FORM: ClientFormState = {
  name: '',
  segment: 'Residencial',
  document: '',
  phone: '',
  email: '',
  consumer_unit: '',
  cep: '',
  address: '',
  address_number: '',
  neighborhood: '',
  complement: '',
  city: '',
  uf: '',
  plates_count: '',
  observations: '',
};

function normalizeText(value?: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function onlyDigits(value?: string): string {
  return String(value || '').replace(/\D/g, '');
}

function formatPhone(raw?: string): string {
  const digits = onlyDigits(raw).slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function formatCpfCnpj(raw?: string): string {
  const digits = onlyDigits(raw).slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
}

function formatCep(raw?: string): string {
  const digits = onlyDigits(raw).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(val || 0));
}

function formatDateBr(iso?: string): string {
  if (!iso) return '—';
  const clean = String(iso).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('pt-BR');
}

function resolveSegment(raw?: string): SegmentOption {
  if (raw && (VALID_SEGMENTS as string[]).includes(raw)) {
    return raw as SegmentOption;
  }
  return 'Residencial';
}

function getQuotePrice(orc: SavedOrcamento): number {
  const variants = Array.isArray(orc.variants) ? orc.variants : [];
  const principal = variants.find((v) => v?.isPrincipal) || variants[0];
  const calc = principal?.calculated || orc.calculated || {};
  return (
    Number(orc.valor_venda_final || 0) ||
    Number(calc.valorFinalSistema || 0) ||
    Number(calc.precoVendaFinal || 0) ||
    0
  );
}

function getQuotePlates(orc: SavedOrcamento): number {
  const variants = Array.isArray(orc.variants) ? orc.variants : [];
  const principal = variants.find((v) => v?.isPrincipal) || variants[0];
  const fs = (orc.formState || {}) as Record<string, any>;
  const vfs = (principal?.formState || {}) as Record<string, any>;
  return (
    Number(orc.placas_qtd || 0) ||
    Number(principal?.calculated?.placasQtd || 0) ||
    Number(orc.calculated?.placasQtd || 0) ||
    Number(fs.terceiroInstalacaoQtd || 0) ||
    Number(vfs.terceiroInstalacaoQtd || 0) ||
    0
  );
}

function getQuoteDate(orc: SavedOrcamento): string {
  const fs = (orc.formState || {}) as Record<string, any>;
  const variants = Array.isArray(orc.variants) ? orc.variants : [];
  const principal = variants.find((v) => v?.isPrincipal) || variants[0];
  return (
    String(fs.dataOrcamento || principal?.formState?.dataOrcamento || '') ||
    (orc.savedAt ? String(orc.savedAt).split('T')[0] : '')
  );
}

function extractClientFromQuote(orc: SavedOrcamento) {
  const fs = (orc?.formState || {}) as Record<string, any>;
  const variants = Array.isArray(orc?.variants) ? orc.variants : [];
  const principal = variants.find((v) => v?.isPrincipal) || variants[0];
  const vfs = (principal?.formState || {}) as Record<string, any>;
  const solarClient =
    (fs.solarV2FormState?.client as Record<string, any> | undefined) ||
    (vfs.solarV2FormState?.client as Record<string, any> | undefined) ||
    {};

  const name = String(
    solarClient.name || fs.nomeCliente || vfs.nomeCliente || '',
  ).trim();
  if (!name) return null;

  const linkedIds = [
    orc.client_id,
    orc.clienteExistenteId,
    fs.clienteExistenteId,
    solarClient.clientId,
  ]
    .map((v) => (v !== undefined && v !== null ? String(v).trim() : ''))
    .filter((v) => v.length > 0 && !v.startsWith('orc-client-'));

  return {
    linkedIds,
    name,
    phone: String(
      solarClient.phone || fs.telefoneTitular || vfs.telefoneTitular || '',
    ).trim(),
    email: String(solarClient.email || fs.email || vfs.email || '').trim(),
    document: String(
      solarClient.document || fs.cpfCnpj || vfs.cpfCnpj || '',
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
    consumer_unit: String(
      solarClient.consumerUnit ||
        fs.unidadeConsumidora ||
        vfs.unidadeConsumidora ||
        '',
    ).trim(),
    segment: resolveSegment(solarClient.segment || fs.segmento),
    plates_count: getQuotePlates(orc),
  };
}

const ClientesPage: React.FC<ClientesPageProps> = ({
  currentUser,
  onEditOrcamento,
  onConsultOrcamento,
  hasGlobalView = false,
}) => {
  const [rawClients, setRawClients] = useState<LavagemClient[]>([]);
  const [rawQuotes, setRawQuotes] = useState<SavedOrcamento[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [segmentFilter, setSegmentFilter] = useState<string>('all');
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Modal de cadastro / edição
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<UnifiedClientRow | null>(null);
  const [form, setForm] = useState<ClientFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [cepLoading, setCepLoading] = useState(false);
  const lastFetchedCepRef = useRef('');

  // Modal de orçamentos vinculados
  const [quotesModalRow, setQuotesModalRow] =
    useState<UnifiedClientRow | null>(null);

  // Modal de arquivamento
  const [archiveTarget, setArchiveTarget] = useState<UnifiedClientRow | null>(
    null,
  );
  const [archiving, setArchiving] = useState(false);

  const isAdmin =
    String(currentUser.profileId) === '001' ||
    currentUser.email.toLowerCase() === 'cvabdalla@gmail.com' ||
    hasGlobalView;

  const showToast = useCallback(
    (type: 'success' | 'error', message: string) => {
      setToast({ type, message });
      window.setTimeout(() => {
        setToast((curr) => (curr?.message === message ? null : curr));
      }, 3600);
    },
    [],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [clientsData, quotesData] = await Promise.all([
        dataService.getAll<LavagemClient>('lavagem_clients', currentUser.id, true),
        dataService.getAll<SavedOrcamento>('orcamentos', currentUser.id, isAdmin),
      ]);
      setRawClients(clientsData || []);
      setRawQuotes(quotesData || []);
    } catch (err) {
      console.error('Erro ao carregar clientes:', err);
      showToast('error', 'Não foi possível carregar a lista de clientes.');
    } finally {
      setLoading(false);
    }
  }, [currentUser.id, isAdmin, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unifiedClients = useMemo<UnifiedClientRow[]>(() => {
    const list: UnifiedClientRow[] = [];
    const byId = new Map<string, number>();
    const byDoc = new Map<string, number>();
    const byName = new Map<string, number>();

    const register = (row: UnifiedClientRow) => {
      const idx = list.length;
      list.push(row);
      if (row.registeredId) {
        byId.set(row.registeredId, idx);
      }
      const docDigits = onlyDigits(row.document);
      if (docDigits.length === 11 || docDigits.length === 14) {
        byDoc.set(docDigits, idx);
      }
      const normName = normalizeText(row.name);
      if (normName && !byName.has(normName)) {
        byName.set(normName, idx);
      }
    };

    (rawClients || [])
      .filter((c) => !c.is_archived && (c.name || '').trim())
      .forEach((c) => {
        register({
          key: `reg-${c.id}`,
          source: 'registered',
          registeredId: String(c.id),
          rawClient: c,
          name: c.name.trim(),
          phone: c.phone || '',
          email: c.email || '',
          document: c.document || '',
          cep: c.cep || '',
          address: c.address || '',
          address_number: c.address_number || '',
          neighborhood: c.neighborhood || '',
          complement: c.complement || '',
          city: c.city || '',
          uf: (c.uf || '').toUpperCase(),
          consumer_unit: c.consumer_unit || '',
          segment: resolveSegment(c.segment),
          plates_count: Number(c.plates_count || 0),
          observations: c.observations || '',
          quotes: [],
          totalQuotedValue: 0,
        });
      });

    const sortedQuotes = [...(rawQuotes || [])].sort((a, b) => {
      const timeA = a?.savedAt ? new Date(a.savedAt).getTime() : Number(a?.id || 0);
      const timeB = b?.savedAt ? new Date(b.savedAt).getTime() : Number(b?.id || 0);
      return timeB - timeA;
    });

    sortedQuotes.forEach((orc) => {
      const extracted = extractClientFromQuote(orc);
      if (!extracted) return;

      let matchIdx: number | undefined;
      for (const lid of extracted.linkedIds) {
        if (byId.has(lid)) {
          matchIdx = byId.get(lid);
          break;
        }
      }
      if (matchIdx === undefined) {
        const docDigits = onlyDigits(extracted.document);
        if ((docDigits.length === 11 || docDigits.length === 14) && byDoc.has(docDigits)) {
          matchIdx = byDoc.get(docDigits);
        }
      }
      if (matchIdx === undefined) {
        const normName = normalizeText(extracted.name);
        if (normName && byName.has(normName)) {
          matchIdx = byName.get(normName);
        }
      }

      const qPrice = getQuotePrice(orc);
      const qDate = getQuoteDate(orc);

      if (matchIdx !== undefined) {
        const target = list[matchIdx];
        target.quotes.push(orc);
        target.totalQuotedValue += qPrice;
        if (!target.latestQuoteDate && qDate) {
          target.latestQuoteDate = qDate;
        }
        // Preenche campos vazios sem sobrescrever cadastro oficial
        if (!target.phone && extracted.phone) target.phone = extracted.phone;
        if (!target.email && extracted.email) target.email = extracted.email;
        if (!target.document && extracted.document) target.document = extracted.document;
        if (!target.cep && extracted.cep) target.cep = extracted.cep;
        if (!target.address && extracted.address) target.address = extracted.address;
        if (!target.address_number && extracted.address_number) {
          target.address_number = extracted.address_number;
        }
        if (!target.neighborhood && extracted.neighborhood) {
          target.neighborhood = extracted.neighborhood;
        }
        if (!target.complement && extracted.complement) {
          target.complement = extracted.complement;
        }
        if (!target.city && extracted.city) target.city = extracted.city;
        if (!target.uf && extracted.uf) target.uf = extracted.uf;
        if (!target.consumer_unit && extracted.consumer_unit) {
          target.consumer_unit = extracted.consumer_unit;
        }
        if (!target.plates_count && extracted.plates_count) {
          target.plates_count = extracted.plates_count;
        }
      } else {
        register({
          key: `quote-${orc.id}`,
          source: 'quote_only',
          name: extracted.name,
          phone: extracted.phone,
          email: extracted.email,
          document: extracted.document,
          cep: extracted.cep,
          address: extracted.address,
          address_number: extracted.address_number,
          neighborhood: extracted.neighborhood,
          complement: extracted.complement,
          city: extracted.city,
          uf: extracted.uf,
          consumer_unit: extracted.consumer_unit,
          segment: extracted.segment,
          plates_count: extracted.plates_count,
          observations: '',
          quotes: [orc],
          totalQuotedValue: qPrice,
          latestQuoteDate: qDate || undefined,
        });
      }
    });

    return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [rawClients, rawQuotes]);

  const counts = useMemo(() => {
    const registered = unifiedClients.filter(
      (c) => c.source === 'registered',
    ).length;
    const quoteOnly = unifiedClients.filter(
      (c) => c.source === 'quote_only',
    ).length;
    const totalQuotes = unifiedClients.reduce(
      (sum, c) => sum + c.quotes.length,
      0,
    );
    return {
      total: unifiedClients.length,
      registered,
      quoteOnly,
      totalQuotes,
    };
  }, [unifiedClients]);

  const filteredClients = useMemo(() => {
    const term = normalizeText(searchTerm);
    const digitsTerm = onlyDigits(searchTerm);

    return unifiedClients.filter((c) => {
      if (sourceFilter !== 'all' && c.source !== sourceFilter) return false;
      if (segmentFilter !== 'all' && c.segment !== segmentFilter) return false;
      if (!term) return true;

      const haystack = normalizeText(
        [
          c.name,
          c.city,
          c.uf,
          c.email,
          c.address,
          c.neighborhood,
          c.consumer_unit,
          c.segment,
        ].join(' '),
      );
      if (haystack.includes(term)) return true;

      if (digitsTerm.length >= 2) {
        const numericHaystack = [
          onlyDigits(c.phone),
          onlyDigits(c.document),
          onlyDigits(c.cep),
          onlyDigits(c.consumer_unit),
        ].join(' ');
        if (numericHaystack.includes(digitsTerm)) return true;
      }

      return false;
    });
  }, [unifiedClients, searchTerm, sourceFilter, segmentFilter]);

  const handleLookupCep = useCallback(async (rawCep: string) => {
    const digits = onlyDigits(rawCep);
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = await response.json();
      if (!data?.erro) {
        lastFetchedCepRef.current = digits;
        setForm((prev) => ({
          ...prev,
          cep: formatCep(digits),
          address: data.logradouro || prev.address,
          neighborhood: data.bairro || prev.neighborhood,
          complement: data.complemento || prev.complement,
          city: data.localidade || prev.city,
          uf: (data.uf || prev.uf || '').toUpperCase(),
        }));
      }
    } catch {
      // mantém preenchimento manual
    } finally {
      setCepLoading(false);
    }
  }, []);

  const openNewModal = () => {
    setEditingRow(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    lastFetchedCepRef.current = '';
    setIsFormOpen(true);
  };

  const openEditModal = (row: UnifiedClientRow) => {
    setEditingRow(row);
    setForm({
      name: row.name,
      segment: row.segment,
      document: formatCpfCnpj(row.document),
      phone: formatPhone(row.phone),
      email: row.email,
      consumer_unit: row.consumer_unit,
      cep: formatCep(row.cep),
      address: row.address,
      address_number: row.address_number,
      neighborhood: row.neighborhood,
      complement: row.complement,
      city: row.city,
      uf: row.uf,
      plates_count: row.plates_count > 0 ? String(row.plates_count) : '',
      observations: row.observations,
    });
    setFormError(null);
    lastFetchedCepRef.current = onlyDigits(row.cep);
    setIsFormOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError('Informe o nome completo do cliente.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const parsedPlates = Math.max(0, parseInt(form.plates_count || '0', 10) || 0);
      const isUpdatingExisting = Boolean(
        editingRow?.source === 'registered' && editingRow.rawClient,
      );

      const recordToSave: LavagemClient = isUpdatingExisting
        ? {
            ...editingRow!.rawClient!,
            name: trimmedName,
            segment: form.segment,
            document: form.document.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
            consumer_unit: form.consumer_unit.trim(),
            cep: form.cep.trim(),
            address: form.address.trim(),
            address_number: form.address_number.trim(),
            neighborhood: form.neighborhood.trim(),
            complement: form.complement.trim(),
            city: form.city.trim(),
            uf: form.uf.trim().toUpperCase().slice(0, 2),
            plates_count: parsedPlates,
            observations: form.observations.trim(),
          }
        : {
            id: `cli-${Date.now()}`,
            owner_id: currentUser.id,
            name: trimmedName,
            segment: form.segment,
            document: form.document.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
            consumer_unit: form.consumer_unit.trim(),
            cep: form.cep.trim(),
            address: form.address.trim(),
            address_number: form.address_number.trim(),
            neighborhood: form.neighborhood.trim(),
            complement: form.complement.trim(),
            city: form.city.trim(),
            uf: form.uf.trim().toUpperCase().slice(0, 2),
            plates_count: parsedPlates,
            observations: form.observations.trim(),
          };

      await dataService.save<LavagemClient>('lavagem_clients', recordToSave);
      await loadData();
      setIsFormOpen(false);
      setEditingRow(null);
      showToast(
        'success',
        isUpdatingExisting
          ? `Cadastro de ${trimmedName} atualizado com sucesso.`
          : `${trimmedName} salvo na base oficial de clientes.`,
      );
    } catch (err) {
      console.error('Erro ao salvar cliente:', err);
      setFormError('Não foi possível salvar os dados do cliente. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget?.rawClient) return;
    setArchiving(true);
    try {
      const archived: LavagemClient = {
        ...archiveTarget.rawClient,
        is_archived: true,
        archived_at: new Date().toISOString(),
        archived_reason: 'Arquivado pelo módulo Comercial > Clientes',
      };
      await dataService.save<LavagemClient>('lavagem_clients', archived);
      await loadData();
      showToast('success', `${archiveTarget.name} foi arquivado.`);
      setArchiveTarget(null);
    } catch (err) {
      console.error('Erro ao arquivar cliente:', err);
      showToast('error', 'Não foi possível arquivar este cliente.');
    } finally {
      setArchiving(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-colors';

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="flex items-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          <span>Carregando carteira de clientes...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs font-semibold opacity-75 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Resumo compacto */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Total na carteira
          </p>
          <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {counts.total}
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Cadastrados na base
          </p>
          <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
            {counts.registered}
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Somente em orçamentos
          </p>
          <p className="text-xl font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 tabular-nums">
            {counts.quoteOnly}
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Orçamentos vinculados
          </p>
          <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {counts.totalQuotes}
          </p>
        </div>
      </div>

      {/* Painel principal */}
      <div className="bg-white dark:bg-gray-800 border border-slate-200/80 dark:border-gray-700 rounded-xl overflow-hidden">
        {/* Cabeçalho + Ação primária */}
        <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Carteira de Clientes
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Consulte, cadastre e mantenha atualizados os dados de clientes cadastrados e orçados.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>

        {/* Barra de filtros */}
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/30 flex flex-col lg:flex-row lg:items-center gap-2.5">
          {/* Filtro segmentado por origem */}
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-gray-900/70 shrink-0 self-start">
            {(
              [
                { id: 'all', label: `Todos (${counts.total})` },
                { id: 'registered', label: `Cadastrados (${counts.registered})` },
                { id: 'quote_only', label: `Orçamentos (${counts.quoteOnly})` },
              ] as { id: SourceFilter; label: string }[]
            ).map((tab) => {
              const active = sourceFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSourceFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors tabular-nums ${
                    active
                      ? 'bg-white dark:bg-gray-800 text-slate-900 dark:text-white shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Busca rápida */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nome, telefone, cidade, CPF/CNPJ, e-mail ou UC..."
              className="w-full pl-9 pr-8 py-2 text-xs rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filtro por segmento */}
          <select
            value={segmentFilter}
            onChange={(e) => setSegmentFilter(e.target.value)}
            aria-label="Filtrar por segmento"
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-500 shrink-0"
          >
            <option value="all">Todos os segmentos</option>
            {VALID_SEGMENTS.map((seg) => (
              <option key={seg} value={seg}>
                {seg}
              </option>
            ))}
          </select>
        </div>

        {/* Lista vazia */}
        {filteredClients.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2.5">
            <Users className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              Nenhum cliente encontrado
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {searchTerm || sourceFilter !== 'all' || segmentFilter !== 'all'
                ? 'Tente ajustar os filtros ou limpar o termo de busca.'
                : 'Cadastre seu primeiro cliente ou crie um orçamento para começar a montar a carteira.'}
            </p>
            {(searchTerm || sourceFilter !== 'all' || segmentFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSourceFilter('all');
                  setSegmentFilter('all');
                }}
                className="mt-1 inline-flex items-center px-3 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Tabela desktop de alta densidade */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-gray-700 bg-slate-50/40 dark:bg-gray-900/20 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Cliente</th>
                    <th className="py-2.5 px-3">Contato</th>
                    <th className="py-2.5 px-3">Localização</th>
                    <th className="py-2.5 px-3 text-right">Histórico</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-gray-700/70">
                  {filteredClients.map((row) => (
                    <tr
                      key={row.key}
                      className="hover:bg-slate-50/80 dark:hover:bg-gray-700/30 transition-colors"
                    >
                      <td className="py-2.5 px-4 align-top">
                        <div className="font-semibold text-xs text-slate-900 dark:text-white leading-snug">
                          {row.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span
                            className={
                              row.source === 'registered'
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-indigo-600 dark:text-indigo-400 font-medium'
                            }
                          >
                            {row.source === 'registered'
                              ? 'Cadastrado'
                              : 'Somente orçamento'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{row.segment}</span>
                          {row.document && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {formatCpfCnpj(row.document)}
                              </span>
                            </>
                          )}
                          {row.consumer_unit && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                UC {row.consumer_unit}
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top text-xs text-slate-700 dark:text-slate-300">
                        <div className="tabular-nums">
                          {row.phone ? formatPhone(row.phone) : '—'}
                        </div>
                        {row.email && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {row.email}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top text-xs text-slate-700 dark:text-slate-300">
                        <div>
                          {row.city
                            ? `${row.city}${row.uf ? `/${row.uf}` : ''}`
                            : '—'}
                        </div>
                        {(row.address || row.neighborhood) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                            {[
                              row.address,
                              row.address_number,
                              row.neighborhood,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top text-right tabular-nums">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {row.quotes.length}{' '}
                          {row.quotes.length === 1 ? 'orçamento' : 'orçamentos'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.plates_count > 0
                            ? `${row.plates_count} ${row.plates_count === 1 ? 'placa' : 'placas'}`
                            : row.totalQuotedValue > 0
                              ? formatCurrency(row.totalQuotedValue)
                              : '—'}
                        </div>
                      </td>

                      <td className="py-2.5 px-4 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {row.quotes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setQuotesModalRow(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors whitespace-nowrap"
                              title="Ver orçamentos vinculados"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Orçamentos
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {row.source === 'registered'
                              ? 'Editar'
                              : 'Completar cadastro'}
                          </button>
                          {row.source === 'registered' && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(row)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                              title="Arquivar cliente"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cards mobile */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-gray-700">
              {filteredClients.map((row) => (
                <div key={row.key} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {row.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        <span
                          className={
                            row.source === 'registered'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-indigo-600 dark:text-indigo-400 font-medium'
                          }
                        >
                          {row.source === 'registered'
                            ? 'Cadastrado'
                            : 'Somente orçamento'}
                        </span>
                        {' · '}
                        {row.segment}
                        {row.quotes.length > 0
                          ? ` · ${row.quotes.length} ${row.quotes.length === 1 ? 'orçamento' : 'orçamentos'}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    {row.phone && (
                      <div className="flex items-center gap-1.5 tabular-nums">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{formatPhone(row.phone)}</span>
                      </div>
                    )}
                    {row.email && (
                      <div className="flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{row.email}</span>
                      </div>
                    )}
                    {(row.city || row.address) && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {[row.address, row.address_number, row.city, row.uf]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(row)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      {row.source === 'registered'
                        ? 'Editar dados'
                        : 'Completar cadastro'}
                    </button>
                    {row.quotes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setQuotesModalRow(row)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-gray-700"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Orçamentos ({row.quotes.length})
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-gray-700 bg-slate-50/50 dark:bg-gray-900/20 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between tabular-nums">
              <span>
                Exibindo {filteredClients.length} de {unifiedClients.length}{' '}
                {unifiedClients.length === 1 ? 'cliente' : 'clientes'}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Modal de Cadastro / Edição de Cliente */}
      {isFormOpen && (
        <Modal
          title={
            editingRow
              ? editingRow.source === 'registered'
                ? 'Editar Cliente'
                : 'Completar Cadastro do Cliente'
              : 'Novo Cliente'
          }
          onClose={() => !saving && setIsFormOpen(false)}
          maxWidth="max-w-2xl"
        >
          <form onSubmit={handleSaveClient} className="space-y-4">
            {editingRow?.source === 'quote_only' && (
              <div className="rounded-lg border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-3.5 py-2.5 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
                <UserCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  Estes dados vieram de um orçamento salvo. Ao salvar, este cliente
                  passará a fazer parte da base oficial cadastrada.
                </span>
              </div>
            )}

            {formError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            {/* Grupo 1: Identificação e Contato */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-700 pb-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Dados cadastrais e contato</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nome completo / Razão social *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ex.: Luiz Fernando da Silva"
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Segmento
                  </label>
                  <select
                    value={form.segment}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        segment: resolveSegment(e.target.value),
                      })
                    }
                    className={inputClass}
                  >
                    {VALID_SEGMENTS.map((seg) => (
                      <option key={seg} value={seg}>
                        {seg}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    CPF / CNPJ
                  </label>
                  <input
                    type="text"
                    value={form.document}
                    onChange={(e) =>
                      setForm({ ...form, document: formatCpfCnpj(e.target.value) })
                    }
                    placeholder="000.000.000-00"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: formatPhone(e.target.value) })
                    }
                    placeholder="(19) 99999-9999"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Unidade Consumidora (UC)
                  </label>
                  <input
                    type="text"
                    value={form.consumer_unit}
                    onChange={(e) =>
                      setForm({ ...form, consumer_unit: e.target.value })
                    }
                    placeholder="Nº da UC"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>

                <div className="sm:col-span-8">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="cliente@email.com"
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Qtd. de placas
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.plates_count}
                    onChange={(e) =>
                      setForm({ ...form, plates_count: e.target.value })
                    }
                    placeholder="0"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              </div>
            </div>

            {/* Grupo 2: Endereço */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-700 pb-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                <span>Endereço</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    CEP
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={form.cep}
                      onChange={(e) => {
                        const formatted = formatCep(e.target.value);
                        setForm({ ...form, cep: formatted });
                        const digits = onlyDigits(formatted);
                        if (
                          digits.length === 8 &&
                          digits !== lastFetchedCepRef.current
                        ) {
                          void handleLookupCep(digits);
                        }
                      }}
                      placeholder="00000-000"
                      className={`${inputClass} tabular-nums`}
                    />
                    <button
                      type="button"
                      disabled={cepLoading || onlyDigits(form.cep).length !== 8}
                      onClick={() => void handleLookupCep(form.cep)}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 shrink-0"
                      title="Consultar endereço pelo CEP"
                    >
                      {cepLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-6">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Endereço (Rua / Av.)
                  </label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) =>
                      setForm({ ...form, address: e.target.value })
                    }
                    placeholder="Rua, Avenida..."
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Número
                  </label>
                  <input
                    type="text"
                    value={form.address_number}
                    onChange={(e) =>
                      setForm({ ...form, address_number: e.target.value })
                    }
                    placeholder="Nº"
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Bairro
                  </label>
                  <input
                    type="text"
                    value={form.neighborhood}
                    onChange={(e) =>
                      setForm({ ...form, neighborhood: e.target.value })
                    }
                    placeholder="Bairro"
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Complemento
                  </label>
                  <input
                    type="text"
                    value={form.complement}
                    onChange={(e) =>
                      setForm({ ...form, complement: e.target.value })
                    }
                    placeholder="Apto, bloco..."
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Cidade
                  </label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Cidade"
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    UF
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    value={form.uf}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        uf: e.target.value.toUpperCase().slice(0, 2),
                      })
                    }
                    placeholder="SP"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Observações
                </label>
                <textarea
                  rows={2}
                  value={form.observations}
                  onChange={(e) =>
                    setForm({ ...form, observations: e.target.value })
                  }
                  placeholder="Informações adicionais, referência de acesso, preferências de contato..."
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-700">
              <button
                type="button"
                disabled={saving}
                onClick={() => setIsFormOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition-colors"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {saving ? 'Salvando...' : 'Salvar cliente'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal de Orçamentos Vinculados */}
      {quotesModalRow && (
        <Modal
          title={`Orçamentos · ${quotesModalRow.name}`}
          onClose={() => setQuotesModalRow(null)}
          maxWidth="max-w-xl"
        >
          <div className="space-y-2.5">
            {quotesModalRow.quotes.map((orc) => {
              const price = getQuotePrice(orc);
              const plates = getQuotePlates(orc);
              const date = getQuoteDate(orc);
              const status = orc.status || 'Em Aberto';
              const isReadOnly = status === 'Aprovado' || status === 'Finalizado';

              return (
                <div
                  key={String(orc.id)}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2 tabular-nums">
                      <span>{orc.code || `#${orc.id}`}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-indigo-600 dark:text-indigo-400">
                        {status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {formatDateBr(date)}
                      {plates > 0 ? ` · ${plates} módulos` : ''}
                      {price > 0 ? ` · ${formatCurrency(price)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuotesModalRow(null);
                      if (isReadOnly) {
                        onConsultOrcamento(orc);
                      } else {
                        onEditOrcamento(orc);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {isReadOnly ? 'Consultar' : 'Abrir orçamento'}
                  </button>
                </div>
              );
            })}
          </div>
        </Modal>
      )}

      {/* Modal de confirmação de arquivamento */}
      {archiveTarget && (
        <Modal
          title="Arquivar Cliente"
          onClose={() => !archiving && setArchiveTarget(null)}
          maxWidth="max-w-sm"
        >
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Deseja arquivar o cadastro de{' '}
              <strong className="text-slate-900 dark:text-white">
                {archiveTarget.name}
              </strong>
              ? Ele deixará de aparecer na busca de clientes ativos, mas os
              orçamentos e históricos existentes serão preservados.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={archiving}
                onClick={() => setArchiveTarget(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={archiving}
                onClick={() => void handleConfirmArchive()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60"
              >
                {archiving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Arquivar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default ClientesPage;
