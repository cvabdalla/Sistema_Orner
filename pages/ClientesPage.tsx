import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  DollarSign,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Sun,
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
type SourceFilter = 'all' | 'registered' | 'quote_only' | 'incomplete';
type SortOption = 'name' | 'quotes' | 'value';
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

const AVATAR_TONES = [
  'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
  'bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300',
  'bg-amber-50 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  'bg-violet-50 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300',
  'bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
];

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

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function buildWhatsAppHref(phone?: string): string | null {
  const digits = onlyDigits(phone);
  if (digits.length < 10) return null;
  const full = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  return `https://wa.me/${full}`;
}

function getClientCompleteness(row: UnifiedClientRow) {
  const checks = [
    { key: 'phone', label: 'Telefone', ok: onlyDigits(row.phone).length >= 10 },
    { key: 'document', label: 'CPF/CNPJ', ok: onlyDigits(row.document).length >= 11 },
    { key: 'email', label: 'E-mail', ok: row.email.trim().includes('@') },
    {
      key: 'address',
      label: 'Endereço',
      ok: Boolean(row.city.trim() && (row.address.trim() || row.cep.trim())),
    },
    { key: 'uc', label: 'UC', ok: row.consumer_unit.trim().length > 0 },
  ];
  const completed = checks.filter((c) => c.ok).length;
  const missing = checks.filter((c) => !c.ok).map((c) => c.label);
  const percent = Math.round((completed / checks.length) * 100);
  return { completed, total: checks.length, percent, missing };
}

function getStatusTextClass(status: string): string {
  switch (status) {
    case 'Aprovado':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Finalizado':
      return 'text-violet-700 dark:text-violet-400';
    case 'Perdido':
      return 'text-rose-700 dark:text-rose-400';
    case 'Parado':
      return 'text-orange-700 dark:text-orange-400';
    default:
      return 'text-amber-700 dark:text-amber-400';
  }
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

function rowToForm(row: UnifiedClientRow): ClientFormState {
  return {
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
  const [sortBy, setSortBy] = useState<SortOption>('name');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Modo de edição / criação direto no painel direito
  const [panelMode, setPanelMode] = useState<'view' | 'edit' | 'create'>('view');
  const [editingRow, setEditingRow] = useState<UnifiedClientRow | null>(null);
  const [form, setForm] = useState<ClientFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [cepLoading, setCepLoading] = useState(false);
  const lastFetchedCepRef = useRef('');
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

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
        if (
          (docDigits.length === 11 || docDigits.length === 14) &&
          byDoc.has(docDigits)
        ) {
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
    let registered = 0;
    let quoteOnly = 0;
    let incomplete = 0;
    let totalQuotes = 0;

    for (const c of unifiedClients) {
      if (c.source === 'registered') registered += 1;
      else quoteOnly += 1;
      if (getClientCompleteness(c).missing.length > 0) incomplete += 1;
      totalQuotes += c.quotes.length;
    }

    return {
      total: unifiedClients.length,
      registered,
      quoteOnly,
      incomplete,
      totalQuotes,
    };
  }, [unifiedClients]);

  const filteredClients = useMemo(() => {
    const term = normalizeText(searchTerm);
    const digitsTerm = onlyDigits(searchTerm);

    const matched = unifiedClients.filter((c) => {
      if (sourceFilter === 'registered' && c.source !== 'registered') return false;
      if (sourceFilter === 'quote_only' && c.source !== 'quote_only') return false;
      if (sourceFilter === 'incomplete' && getClientCompleteness(c).missing.length === 0) {
        return false;
      }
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

    return [...matched].sort((a, b) => {
      if (sortBy === 'quotes') {
        if (b.quotes.length !== a.quotes.length) return b.quotes.length - a.quotes.length;
        return a.name.localeCompare(b.name, 'pt-BR');
      }
      if (sortBy === 'value') {
        if (b.totalQuotedValue !== a.totalQuotedValue) {
          return b.totalQuotedValue - a.totalQuotedValue;
        }
        return a.name.localeCompare(b.name, 'pt-BR');
      }
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [unifiedClients, searchTerm, sourceFilter, segmentFilter, sortBy]);

  // Mantém sempre um cliente selecionado no desktop quando há itens filtrados
  useEffect(() => {
    if (panelMode === 'create') return;
    if (filteredClients.length === 0) {
      setSelectedKey(null);
      return;
    }
    const stillVisible =
      selectedKey && filteredClients.some((c) => c.key === selectedKey);
    if (!stillVisible) {
      setSelectedKey(filteredClients[0].key);
      if (panelMode === 'edit') {
        setPanelMode('view');
        setEditingRow(null);
      }
    }
  }, [filteredClients, selectedKey, panelMode]);

  const selectedClient = useMemo(
    () =>
      filteredClients.find((c) => c.key === selectedKey) ||
      unifiedClients.find((c) => c.key === selectedKey) ||
      null,
    [filteredClients, unifiedClients, selectedKey],
  );

  const handleSelectClient = (row: UnifiedClientRow) => {
    setSelectedKey(row.key);
    setPanelMode('view');
    setEditingRow(null);
    setFormError(null);
    setMobileDetailOpen(true);
  };

  const handleStartCreate = () => {
    setEditingRow(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    lastFetchedCepRef.current = '';
    setPanelMode('create');
    setMobileDetailOpen(true);
    window.setTimeout(() => nameInputRef.current?.focus(), 60);
  };

  const handleStartEdit = (row: UnifiedClientRow) => {
    setSelectedKey(row.key);
    setEditingRow(row);
    setForm(rowToForm(row));
    setFormError(null);
    lastFetchedCepRef.current = onlyDigits(row.cep);
    setPanelMode('edit');
    setMobileDetailOpen(true);
    window.setTimeout(() => nameInputRef.current?.focus(), 60);
  };

  const handleCancelForm = () => {
    setFormError(null);
    setEditingRow(null);
    setPanelMode('view');
    if (!selectedClient && filteredClients.length > 0) {
      setSelectedKey(filteredClients[0].key);
    }
  };

  const handleCopyText = async (label: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      window.setTimeout(() => {
        setCopiedField((curr) => (curr === label ? null : curr));
      }, 1800);
    } catch {
      showToast('error', 'Não foi possível copiar para a área de transferência.');
    }
  };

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
        panelMode === 'edit' &&
          editingRow?.source === 'registered' &&
          editingRow.rawClient,
      );

      const newId = isUpdatingExisting
        ? String(editingRow!.rawClient!.id)
        : `cli-${Date.now()}`;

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
            id: newId,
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
      setSelectedKey(`reg-${newId}`);
      setPanelMode('view');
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
      setMobileDetailOpen(false);
    } catch (err) {
      console.error('Erro ao arquivar cliente:', err);
      showToast('error', 'Não foi possível arquivar este cliente.');
    } finally {
      setArchiving(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-colors';

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-6 w-48 rounded-md bg-slate-200/70 dark:bg-gray-800 animate-pulse" />
            <div className="h-3.5 w-72 rounded-md bg-slate-200/50 dark:bg-gray-800/70 animate-pulse" />
          </div>
          <div className="h-9 w-32 rounded-lg bg-slate-200/70 dark:bg-gray-800 animate-pulse" />
        </div>
        <div className="bg-white dark:bg-gray-900 border border-slate-200/80 dark:border-gray-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[560px]">
          <div className="lg:col-span-4 border-r border-slate-200/80 dark:border-gray-800 p-4 space-y-3">
            <div className="h-9 w-full rounded-lg bg-slate-100 dark:bg-gray-800 animate-pulse" />
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-2">
                <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-gray-800 animate-pulse shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-2/3 rounded bg-slate-100 dark:bg-gray-800 animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-slate-100/80 dark:bg-gray-800/60 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
          <div className="hidden lg:flex lg:col-span-8 items-center justify-center p-10">
            <div className="flex items-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Carregando carteira de clientes...</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const completeness = selectedClient ? getClientCompleteness(selectedClient) : null;
  const whatsappHref = selectedClient ? buildWhatsAppHref(selectedClient.phone) : null;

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

      {/* Cabeçalho Executivo Unificado (sem cards soltos) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Carteira de Clientes
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{counts.total} clientes na carteira</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {counts.registered} cadastrados
            </span>
            <span aria-hidden="true">·</span>
            <span>{counts.totalQuotes} orçamentos vinculados</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleStartCreate}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Novo Cliente
        </button>
      </div>

      {/* Barra de Filtros em Quadro Próprio */}
      <div className="bg-white dark:bg-gray-900 border border-slate-200/90 dark:border-gray-800 rounded-2xl shadow-sm px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-gray-800/90 overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'Todos', count: counts.total },
              { id: 'registered', label: 'Cadastrados', count: counts.registered },
              { id: 'quote_only', label: 'Orçamentos', count: counts.quoteOnly },
              { id: 'incomplete', label: 'Com pendências', count: counts.incomplete },
            ] as { id: SourceFilter; label: string; count: number }[]
          ).map((tab) => {
            const active = sourceFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors tabular-nums flex items-center gap-1.5 ${
                  active
                    ? 'bg-white dark:bg-gray-900 text-slate-900 dark:text-white shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[11px] ${
                    active
                      ? 'text-indigo-600 dark:text-indigo-400 font-semibold'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={segmentFilter}
            onChange={(e) => setSegmentFilter(e.target.value)}
            aria-label="Filtrar por segmento"
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-950/60 text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-gray-900 focus:border-indigo-500"
          >
            <option value="all">Todos os segmentos</option>
            {VALID_SEGMENTS.map((seg) => (
              <option key={seg} value={seg}>
                {seg}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Ordenar clientes"
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-950/60 text-slate-700 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-gray-900 focus:border-indigo-500"
          >
            <option value="name">Ordem A–Z</option>
            <option value="quotes">Mais orçamentos</option>
            <option value="value">Maior volume orçado</option>
          </select>
        </div>
      </div>

      {/* Corpo Dividido em Dois Quadros Independentes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:h-[calc(100vh-248px)] lg:min-h-[560px] lg:max-h-[840px]">
        {/* QUADRO ESQUERDO: Lista Escaneável */}
        <aside
          className={`lg:col-span-5 xl:col-span-4 bg-white dark:bg-gray-900 border border-slate-200/90 dark:border-gray-800 rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-0 ${
            mobileDetailOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Busca fixa no topo da lista */}
          <div className="p-3.5 border-b border-slate-200/80 dark:border-gray-800 bg-slate-50/80 dark:bg-gray-950/50">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar nome, cidade, telefone, CPF ou UC..."
                className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-colors shadow-2xs"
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
            <div className="mt-2 px-0.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="font-medium">
                {filteredClients.length}{' '}
                {filteredClients.length === 1 ? 'cliente' : 'clientes'}
              </span>
              {(searchTerm || sourceFilter !== 'all' || segmentFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSourceFilter('all');
                    setSegmentFilter('all');
                  }}
                  className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </div>

          {/* Itens da lista */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">
            {filteredClients.length === 0 ? (
              <div className="px-6 py-16 text-center space-y-2.5">
                <Users className="w-9 h-9 text-slate-300 dark:text-gray-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Nenhum cliente encontrado
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ajuste a busca ou cadastre um novo cliente.
                </p>
              </div>
            ) : (
              filteredClients.map((row) => {
                const isSelected =
                  panelMode !== 'create' && selectedKey === row.key;
                const rowComp = getClientCompleteness(row);
                const locationLabel = row.city
                  ? `${row.city}${row.uf ? `/${row.uf}` : ''}`
                  : '';

                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => handleSelectClient(row)}
                    className={`group w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-3 transition-all border ${
                      isSelected
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/80 shadow-2xs'
                        : 'bg-transparent border-transparent hover:bg-slate-50 dark:hover:bg-gray-800/60 hover:border-slate-200/70 dark:hover:border-gray-700/60'
                    }`}
                  >
                    {/* Avatar de iniciais */}
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 tracking-tight ${getAvatarTone(
                        row.name,
                      )}`}
                    >
                      {getInitials(row.name)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[13px] font-semibold truncate ${
                            isSelected
                              ? 'text-indigo-950 dark:text-white'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {row.name}
                        </span>
                        {row.quotes.length > 0 && (
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                            {row.quotes.length}{' '}
                            {row.quotes.length === 1 ? 'orç.' : 'orçs.'}
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                          <span
                            className={
                              row.source === 'registered'
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-indigo-600 dark:text-indigo-400 font-medium'
                            }
                          >
                            {row.source === 'registered'
                              ? 'Cadastrado'
                              : 'Orçamento'}
                          </span>
                          {locationLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{locationLabel}</span>
                            </>
                          )}
                          {!locationLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{row.segment}</span>
                            </>
                          )}
                        </div>

                        {rowComp.missing.length > 0 && row.source === 'quote_only' ? (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold shrink-0">
                            Completar
                          </span>
                        ) : row.plates_count > 0 ? (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {row.plates_count} pl.
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <ChevronRight
                      className={`w-4 h-4 shrink-0 transition-opacity ${
                        isSelected
                          ? 'text-indigo-600 dark:text-indigo-400 opacity-100'
                          : 'text-slate-300 dark:text-gray-600 opacity-0 group-hover:opacity-100'
                      }`}
                    />
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* QUADRO DIREITO: Ficha 360° ou Formulário Inline */}
        <section
          className={`lg:col-span-7 xl:col-span-8 bg-white dark:bg-gray-900 border border-slate-200/90 dark:border-gray-800 rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-0 ${
            mobileDetailOpen ? 'flex' : 'hidden lg:flex'
          }`}
        >
            {panelMode === 'create' || panelMode === 'edit' ? (
              /* MODO FORMULÁRIO INLINE (Criar ou Editar sem sair da tela) */
              <form
                onSubmit={handleSaveClient}
                className="flex flex-col h-full min-h-0"
              >
                {/* Cabeçalho do Formulário */}
                <div className="px-6 py-4 border-b border-slate-200/80 dark:border-gray-800 bg-slate-50/70 dark:bg-gray-950/50 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={handleCancelForm}
                      className="p-1.5 -ml-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-gray-800 transition-colors"
                      title="Voltar para visualização"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                        {panelMode === 'create'
                          ? 'Novo Cliente'
                          : editingRow?.source === 'quote_only'
                            ? 'Completar Cadastro do Cliente'
                            : 'Editar Cadastro'}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {panelMode === 'create'
                          ? 'Adicione um novo cliente à base comercial.'
                          : editingRow?.name}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleCancelForm}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700 hover:bg-slate-50 dark:hover:bg-gray-800 transition-colors"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap shadow-xs"
                    >
                      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {saving ? 'Salvando...' : 'Salvar cadastro'}
                    </button>
                  </div>
                </div>

                {/* Campos do Formulário */}
                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 bg-slate-50/40 dark:bg-gray-950/20 custom-scrollbar">
                  {editingRow?.source === 'quote_only' && (
                    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2.5">
                      <UserCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                      <span>
                        Estes dados vieram de um orçamento salvo. Ao salvar, o
                        cliente entra para a base oficial cadastrada com todas as
                        informações atualizadas.
                      </span>
                    </div>
                  )}

                  {formError && (
                    <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                      {formError}
                    </div>
                  )}

                  {/* Quadro 1: Identificação e Contato */}
                  <div className="bg-white dark:bg-gray-900 border border-slate-200/80 dark:border-gray-800 rounded-xl p-4 space-y-3.5 shadow-2xs">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white pb-2.5 border-b border-slate-100 dark:border-gray-800">
                      <span className="w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <Building2 className="w-3.5 h-3.5" />
                      </span>
                      <span>Identificação e contato</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                      <div className="sm:col-span-8">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Nome completo / Razão social *
                        </label>
                        <input
                          ref={nameInputRef}
                          type="text"
                          required
                          value={form.name}
                          onChange={(e) =>
                            setForm({ ...form, name: e.target.value })
                          }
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
                          Telefone / WhatsApp
                        </label>
                        <input
                          type="text"
                          value={form.phone}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              phone: formatPhone(e.target.value),
                            })
                          }
                          placeholder="(19) 99999-9999"
                          className={`${inputClass} tabular-nums`}
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          CPF / CNPJ
                        </label>
                        <input
                          type="text"
                          value={form.document}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              document: formatCpfCnpj(e.target.value),
                            })
                          }
                          placeholder="000.000.000-00"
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
                          onChange={(e) =>
                            setForm({ ...form, email: e.target.value })
                          }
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

                  {/* Quadro 2: Endereço */}
                  <div className="bg-white dark:bg-gray-900 border border-slate-200/80 dark:border-gray-800 rounded-xl p-4 space-y-3.5 shadow-2xs">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white pb-2.5 border-b border-slate-100 dark:border-gray-800">
                      <span className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <MapPin className="w-3.5 h-3.5" />
                      </span>
                      <span>Endereço da instalação</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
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
                            disabled={
                              cepLoading || onlyDigits(form.cep).length !== 8
                            }
                            onClick={() => void handleLookupCep(form.cep)}
                            className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-gray-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-gray-800 disabled:opacity-50 shrink-0"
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
                          onChange={(e) =>
                            setForm({ ...form, city: e.target.value })
                          }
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
                        rows={3}
                        value={form.observations}
                        onChange={(e) =>
                          setForm({ ...form, observations: e.target.value })
                        }
                        placeholder="Referências de acesso, preferências de horário, histórico comercial..."
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>
              </form>
            ) : !selectedClient ? (
              /* ESTADO VAZIO DO PAINEL DIREITO */
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-gray-800 flex items-center justify-center text-slate-400">
                  <Users className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Selecione um cliente na lista
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                    Consulte dados completos, atualize informações e acesse os
                    orçamentos vinculados em um só lugar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartCreate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Cadastrar novo cliente
                </button>
              </div>
            ) : (
              /* MODO FICHA 360° DO CLIENTE SELECIONADO */
              <div className="flex flex-col h-full min-h-0">
                {/* Cabeçalho da Ficha com faixa suave de destaque */}
                <div className="px-6 py-5 border-b border-slate-200/80 dark:border-gray-800 bg-gradient-to-r from-slate-50/90 via-white to-indigo-50/40 dark:from-gray-950/80 dark:via-gray-900 dark:to-indigo-950/20 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="lg:hidden inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-3"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Voltar para a lista
                  </button>

                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center text-base font-bold shrink-0 tracking-tight shadow-2xs ring-1 ring-black/5 dark:ring-white/10 ${getAvatarTone(
                          selectedClient.name,
                        )}`}
                      >
                        {getInitials(selectedClient.name)}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-snug truncate">
                          {selectedClient.name}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span
                            className={
                              selectedClient.source === 'registered'
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : 'text-indigo-600 dark:text-indigo-400 font-semibold'
                            }
                          >
                            {selectedClient.source === 'registered'
                              ? 'Cadastrado na base'
                              : 'Somente em orçamentos'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{selectedClient.segment}</span>
                          {selectedClient.city && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {selectedClient.city}
                                {selectedClient.uf ? `/${selectedClient.uf}` : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Ações rápidas do cliente */}
                    <div className="flex items-center gap-2 shrink-0">
                      {whatsappHref && (
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60 text-xs font-semibold transition-colors whitespace-nowrap"
                          title="Abrir conversa no WhatsApp"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(selectedClient)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shadow-xs"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {selectedClient.source === 'registered'
                          ? 'Editar'
                          : 'Completar cadastro'}
                      </button>
                      {selectedClient.source === 'registered' && (
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(selectedClient)}
                          className="p-2 rounded-lg bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50/70 dark:hover:bg-red-950/30 transition-colors"
                          title="Arquivar cliente"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Conteúdo rolável da Ficha 360° com quadros bem destacados */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/60 dark:bg-gray-950/30 custom-scrollbar">
                  {/* Quadro de Completude / Promoção */}
                  {completeness &&
                    (completeness.missing.length > 0 ||
                      selectedClient.source === 'quote_only') && (
                      <div className="rounded-xl bg-white dark:bg-gray-900 border border-indigo-200/70 dark:border-indigo-900/50 px-4 py-3.5 space-y-2.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                              <Sparkles className="w-3.5 h-3.5" />
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {selectedClient.source === 'quote_only'
                                ? 'Cliente vindo de orçamento — pronto para efetivar na base'
                                : `Cadastro ${completeness.percent}% preenchido`}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(selectedClient)}
                            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
                          >
                            Atualizar agora →
                          </button>
                        </div>

                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-gray-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              completeness.percent < 50
                                ? 'bg-amber-500'
                                : completeness.percent < 100
                                  ? 'bg-indigo-600 dark:bg-indigo-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.max(8, completeness.percent)}%` }}
                          />
                        </div>

                        {completeness.missing.length > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Pendente:{' '}
                            <span className="text-slate-800 dark:text-slate-200 font-medium">
                              {completeness.missing.join(', ')}
                            </span>
                          </p>
                        )}
                      </div>
                    )}

                  {/* Quadros de Indicadores Principais */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Orçamentos
                        </p>
                        <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
                          {selectedClient.quotes.length}
                        </p>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </span>
                    </div>

                    <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Volume orçado
                        </p>
                        <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-none truncate">
                          {selectedClient.totalQuotedValue > 0
                            ? formatCurrency(selectedClient.totalQuotedValue)
                            : 'R$ 0,00'}
                        </p>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <DollarSign className="w-4 h-4" />
                      </span>
                    </div>

                    <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Módulos / Placas
                        </p>
                        <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">
                          {selectedClient.plates_count > 0
                            ? `${selectedClient.plates_count} un.`
                            : '—'}
                        </p>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <Sun className="w-4 h-4" />
                      </span>
                    </div>
                  </div>

                  {/* Dois Quadros Destacados: Contato & Endereço */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Quadro: Contato e Identificação */}
                    <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl p-4 shadow-2xs">
                      <div className="flex items-center gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-gray-800">
                        <span className="w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                          <Building2 className="w-3.5 h-3.5" />
                        </span>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                          Contato e identificação
                        </h3>
                      </div>

                      <dl className="divide-y divide-slate-100 dark:divide-gray-800/80 text-xs">
                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
                            <Phone className="w-3.5 h-3.5 text-slate-400" />
                            Telefone
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums flex items-center gap-1.5">
                            {selectedClient.phone ? (
                              <>
                                <span>{formatPhone(selectedClient.phone)}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(
                                      'phone',
                                      formatPhone(selectedClient.phone),
                                    )
                                  }
                                  className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                                  title="Copiar telefone"
                                >
                                  {copiedField === 'phone' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informado
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0">
                            <Mail className="w-3.5 h-3.5 text-slate-400" />
                            E-mail
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100 min-w-0 truncate flex items-center gap-1.5">
                            {selectedClient.email ? (
                              <>
                                <a
                                  href={`mailto:${selectedClient.email}`}
                                  className="truncate hover:text-indigo-600 dark:hover:text-indigo-400"
                                >
                                  {selectedClient.email}
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(
                                      'email',
                                      selectedClient.email,
                                    )
                                  }
                                  className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 shrink-0"
                                  title="Copiar e-mail"
                                >
                                  {copiedField === 'email' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informado
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                            CPF / CNPJ
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            {selectedClient.document ? (
                              formatCpfCnpj(selectedClient.document)
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informado
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                            Unidade Consumidora
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            {selectedClient.consumer_unit ? (
                              selectedClient.consumer_unit
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informada
                              </span>
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {/* Quadro: Endereço da Instalação */}
                    <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl p-4 shadow-2xs">
                      <div className="flex items-center gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-gray-800">
                        <span className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <MapPin className="w-3.5 h-3.5" />
                        </span>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                          Endereço da instalação
                        </h3>
                      </div>

                      <dl className="divide-y divide-slate-100 dark:divide-gray-800/80 text-xs">
                        <div className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                            Logradouro
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100">
                            {selectedClient.address ? (
                              [
                                selectedClient.address,
                                selectedClient.address_number,
                                selectedClient.complement,
                              ]
                                .filter(Boolean)
                                .join(', ')
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informado
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                            Bairro
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100">
                            {selectedClient.neighborhood || (
                              <span className="text-slate-400 italic font-normal">
                                Não informado
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                            Cidade / UF
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100">
                            {selectedClient.city ? (
                              `${selectedClient.city}${
                                selectedClient.uf ? `/${selectedClient.uf}` : ''
                              }`
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informada
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                            CEP
                          </dt>
                          <dd className="text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            {selectedClient.cep ? (
                              formatCep(selectedClient.cep)
                            ) : (
                              <span className="text-slate-400 italic font-normal">
                                Não informado
                              </span>
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>

                  {/* Quadro: Observações */}
                  {selectedClient.observations && (
                    <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl p-4 shadow-2xs space-y-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                        Observações
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {selectedClient.observations}
                      </p>
                    </div>
                  )}

                  {/* Quadro: Histórico de Orçamentos Vinculados */}
                  <div className="bg-white dark:bg-gray-900 border border-slate-200/85 dark:border-gray-800 rounded-xl shadow-2xs overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 dark:border-gray-800 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-gray-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                          <FileText className="w-3.5 h-3.5" />
                        </span>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                          Histórico de orçamentos
                        </h3>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                        {selectedClient.quotes.length}{' '}
                        {selectedClient.quotes.length === 1
                          ? 'registro'
                          : 'registros'}
                      </span>
                    </div>

                    {selectedClient.quotes.length === 0 ? (
                      <p className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                        Nenhum orçamento vinculado a este cliente até o momento.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-gray-800">
                        {selectedClient.quotes.map((orc) => {
                          const price = getQuotePrice(orc);
                          const plates = getQuotePlates(orc);
                          const date = getQuoteDate(orc);
                          const status = orc.status || 'Em Aberto';
                          const isReadOnly =
                            status === 'Aprovado' || status === 'Finalizado';

                          return (
                            <div
                              key={String(orc.id)}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/80 dark:hover:bg-gray-800/40 transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {orc.code || `Orçamento #${orc.id}`}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="text-slate-300 dark:text-gray-700"
                                  >
                                    ·
                                  </span>
                                  <span
                                    className={`font-semibold ${getStatusTextClass(
                                      status,
                                    )}`}
                                  >
                                    {status}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  <span>{formatDateBr(date)}</span>
                                  {plates > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{plates} módulos</span>
                                    </>
                                  )}
                                  {price > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {formatCurrency(price)}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  if (isReadOnly) {
                                    onConsultOrcamento(orc);
                                  } else {
                                    onEditOrcamento(orc);
                                  }
                                }}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors whitespace-nowrap shrink-0"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                {isReadOnly ? 'Consultar' : 'Abrir orçamento'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
      </div>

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
