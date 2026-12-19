import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  FileUp,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  MapPin,
  Paperclip,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { ChangeEvent, KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  BRAZIL_CITIES,
  BRAZIL_UFS,
  BRAZIL_UTILITIES,
  GRID_VOLTAGE_OPTIONS,
  MONTH_LABELS,
  ORIENTATIONS,
  ROOF_TYPES,
  SHADING_OPTIONS,
  getDefaultGridVoltageForPhase,
  resolveCitySolarData,
} from '../data/solarReference';
import {
  EnergyBillAuditResult,
  GridVoltageOptionId,
  OrientationId,
  OrnerClient,
  QuoteAttachment,
  QuoteAttachmentCategory,
  QuoteFormState,
  RoofTypeId,
  ShadingLevel,
  SizingMode,
  SolarCalculationResult,
} from '../types';
import { formatBRL, formatNumber } from '../utils/solarEngine';

const ATTACHMENT_CATEGORIES: { id: QuoteAttachmentCategory; label: string }[] = [
  { id: 'conta_energia', label: 'Conta de energia' },
  { id: 'foto_local', label: 'Foto do telhado / padrão' },
  { id: 'documento', label: 'Documento do cliente' },
  { id: 'outro', label: 'Outro anexo' },
];

const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB por arquivo

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentCategoryLabel(category: QuoteAttachmentCategory): string {
  return ATTACHMENT_CATEGORIES.find((c) => c.id === category)?.label ?? 'Anexo';
}

interface DimensioningViewProps {
  formState: QuoteFormState;
  result: SolarCalculationResult;
  clients: OrnerClient[];
  billImportEndpoint?: string;
  readOnly?: boolean;
  canAdvanceToEquipment?: boolean;
  missingClientGateFields?: string[];
  onChange: (updater: (prev: QuoteFormState) => QuoteFormState) => void;
  onSaveClient: () => Promise<void>;
  onNavigateTab: (tab: 'equipamentos' | 'catalogo' | 'financeiro' | 'proposta') => void;
}

const SIZING_MODES: { id: SizingMode; label: string }[] = [
  { id: 'consumption', label: 'Consumo (kWh)' },
  { id: 'bill', label: 'Conta (R$)' },
  { id: 'power', label: 'Potência (kWp)' },
  { id: 'modules', label: 'Módulos (un)' },
];

const MAX_BILL_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_BILL_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const IMAGE_COMPRESSION_THRESHOLD_BYTES = 1.8 * 1024 * 1024; // 1.8 MB

function resolveBillMimeType(file: File): string {
  const rawType = (file.type || '').split(';')[0].trim().toLowerCase();
  const normalizedType =
    rawType === 'image/jpg' || rawType === 'image/pjpeg'
      ? 'image/jpeg'
      : rawType === 'image/x-png'
        ? 'image/png'
        : rawType === 'application/x-pdf' || rawType === 'application/acrobat'
          ? 'application/pdf'
          : rawType;

  if (ALLOWED_BILL_MIME_TYPES.has(normalizedType)) {
    return normalizedType;
  }

  const lower = file.name.trim().toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler o arquivo selecionado.'));
      }
    };
    reader.onerror = () =>
      reject(new Error('Erro ao ler o arquivo da conta de energia.'));
    reader.readAsDataURL(file);
  });
}

async function prepareBillUploadData(
  file: File,
  mimeType: string,
): Promise<{ dataUrl: string; uploadMimeType: string }> {
  const originalDataUrl = await readFileAsDataUrl(file);
  if (
    !mimeType.startsWith('image/') ||
    file.size <= IMAGE_COMPRESSION_THRESHOLD_BYTES
  ) {
    return { dataUrl: originalDataUrl, uploadMimeType: mimeType };
  }

  try {
    const compressedDataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 2048;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(originalDataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.onerror = () => reject(new Error('Falha ao otimizar imagem.'));
      img.src = originalDataUrl;
    });

    if (compressedDataUrl.length < originalDataUrl.length) {
      return { dataUrl: compressedDataUrl, uploadMimeType: 'image/jpeg' };
    }
  } catch {
    // Segue com a imagem original caso o canvas não consiga comprimir
  }

  return { dataUrl: originalDataUrl, uploadMimeType: mimeType };
}

function formatCepMask(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

function formatPhoneMask(value: string): string {
  const rawDigits = value.replace(/\D/g, '');
  const normalized =
    rawDigits.length >= 12 && rawDigits.length <= 13 && rawDigits.startsWith('55')
      ? rawDigits.slice(2)
      : rawDigits;
  const digits = normalized.slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function toTitleCaseWords(raw?: string): string {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .toLocaleLowerCase('pt-BR')
    .replace(
      /(^|[\s\-/'(])([\p{L}])/gu,
      (_match, sep: string, ch: string) =>
        `${sep}${ch.toLocaleUpperCase('pt-BR')}`,
    );
}

type ClientMissingFieldKey =
  | 'name'
  | 'phone'
  | 'cep'
  | 'city'
  | 'uf'
  | 'address'
  | 'addressNumber'
  | 'neighborhood'
  | 'document'
  | 'consumerUnit'
  | 'email';

type MissingClientFieldsMap = Partial<Record<ClientMissingFieldKey, string>>;

function evaluateClientFieldIssue(
  field: ClientMissingFieldKey,
  client: QuoteFormState['client'],
): string | null {
  switch (field) {
    case 'name': {
      const val = (client.name ?? '').trim();
      if (!val) return 'Não consta na conta';
      if (val.length < 3) return 'Nome incompleto na conta';
      return null;
    }
    case 'phone': {
      const digits = (client.phone ?? '').replace(/\D/g, '');
      if (!digits) return 'Não consta na conta';
      if (digits.length < 10) return 'Telefone incompleto';
      return null;
    }
    case 'cep': {
      const digits = (client.cep ?? '').replace(/\D/g, '');
      if (!digits) return 'Não consta na conta';
      if (digits.length !== 8) return 'CEP incompleto';
      return null;
    }
    case 'city': {
      const val = (client.city ?? '').trim();
      if (!val) return 'Não consta na conta';
      return null;
    }
    case 'uf': {
      const val = (client.uf ?? '').trim().toUpperCase();
      if (!val) return 'Não consta na conta';
      if (val.length !== 2) return 'UF incompleta';
      return null;
    }
    case 'address': {
      const val = (client.address ?? '').trim();
      if (!val) return 'Não consta na conta';
      if (val.length < 3) return 'Endereço incompleto';
      return null;
    }
    case 'addressNumber': {
      const val = (client.addressNumber ?? '').trim();
      if (!val) return 'Não consta na conta';
      return null;
    }
    case 'neighborhood': {
      const val = (client.neighborhood ?? '').trim();
      if (!val) return 'Não consta na conta';
      return null;
    }
    case 'document': {
      const raw = (client.document ?? '').trim();
      if (!raw) return 'Não consta na conta';
      if (/[*xX]/.test(raw)) return 'Mascarado na conta — completar';
      const digits = raw.replace(/\D/g, '');
      if (digits.length !== 11 && digits.length !== 14) {
        return 'CPF/CNPJ incompleto';
      }
      return null;
    }
    case 'consumerUnit': {
      const val = (client.consumerUnit ?? '').trim();
      if (!val) return 'Não consta na conta';
      return null;
    }
    case 'email': {
      const val = (client.email ?? '').trim();
      if (!val) return 'Não consta na conta';
      if (!val.includes('@') || !val.includes('.')) return 'E-mail incompleto';
      return null;
    }
  }
}

const CLIENT_CHECKED_FIELDS: ClientMissingFieldKey[] = [
  'name',
  'phone',
  'cep',
  'city',
  'uf',
  'address',
  'addressNumber',
  'neighborhood',
  'document',
  'consumerUnit',
  'email',
];

function computeMissingClientFields(
  client: QuoteFormState['client'],
): MissingClientFieldsMap {
  const issues: MissingClientFieldsMap = {};
  for (const field of CLIENT_CHECKED_FIELDS) {
    const issue = evaluateClientFieldIssue(field, client);
    if (issue) {
      issues[field] = issue;
    }
  }
  return issues;
}

export function DimensioningView({
  formState,
  result,
  clients,
  billImportEndpoint = '/api/solar-bill/analyze',
  readOnly = false,
  canAdvanceToEquipment = true,
  missingClientGateFields = [],
  onChange,
  onSaveClient,
  onNavigateTab,
}: DimensioningViewProps) {
  const [clientMode, setClientMode] = useState<'existing' | 'new'>(() =>
    formState.client.clientId ? 'existing' : 'new',
  );
  const [clientSearch, setClientSearch] = useState('');
  const [debouncedClientSearch, setDebouncedClientSearch] = useState('');
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const [isChangingRegisteredClient, setIsChangingRegisteredClient] = useState(false);
  const [highlightedClientIdx, setHighlightedClientIdx] = useState(0);
  const clientComboRef = useRef<HTMLDivElement | null>(null);
  const clientSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [savingClient, setSavingClient] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [cepNotice, setCepNotice] = useState<{
    type: 'ok' | 'warn';
    text: string;
  } | null>(null);
  const [editingUtility, setEditingUtility] = useState(false);
  const [customUtilityMode, setCustomUtilityMode] = useState(false);
  const [utilityDraft, setUtilityDraft] = useState('');
  const [attachmentCategory, setAttachmentCategory] =
    useState<QuoteAttachmentCategory>('conta_energia');
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<QuoteAttachment | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const billFileInputRef = useRef<HTMLInputElement | null>(null);
  const [billImporting, setBillImporting] = useState(false);
  const [billImportError, setBillImportError] = useState<string | null>(null);
  const [showAllAuditChecks, setShowAllAuditChecks] = useState(false);
  const [missingClientFields, setMissingClientFields] = useState<MissingClientFieldsMap>({});
  const [clientBillFilledNotice, setClientBillFilledNotice] = useState(false);

  const syncMissingFieldOnEdit = (
    field: ClientMissingFieldKey,
    nextClient: QuoteFormState['client'],
  ) => {
    setMissingClientFields((prev) => {
      if (!prev[field]) return prev;
      const issue = evaluateClientFieldIssue(field, nextClient);
      if (!issue) {
        const copy = { ...prev };
        delete copy[field];
        return copy;
      }
      return { ...prev, [field]: issue };
    });
  };

  const solarMatch = resolveCitySolarData(formState.client.city, formState.client.uf);
  const selectedCity =
    (formState.client.city?.trim() || formState.client.uf?.trim()
      ? solarMatch?.cityData
      : undefined) ??
    BRAZIL_CITIES.find((c) => c.id === formState.cityId) ??
    BRAZIL_CITIES[0];
  const activeUtility = formState.customUtility?.trim() || selectedCity.utility;
  const activeUf = (formState.client.uf || selectedCity.state || 'SP').toUpperCase();
  const stateUtilities = BRAZIL_UTILITIES.filter((u) => u.states.includes(activeUf));
  const otherUtilities = BRAZIL_UTILITIES.filter((u) => !u.states.includes(activeUf));
  const matchedUtilityOption = BRAZIL_UTILITIES.find(
    (u) => u.name.toLowerCase() === activeUtility.toLowerCase(),
  );
  const selectedModule = result.selectedModule;
  const isMicro = (formState.inverterTopology ?? 'string') === 'microinversor';
  const activeShading =
    SHADING_OPTIONS.find((s) => s.id === (formState.shadingLevel ?? 'nenhum')) ??
    SHADING_OPTIONS[0];
  const activeGridVoltageId: GridVoltageOptionId =
    formState.gridVoltage ?? getDefaultGridVoltageForPhase(formState.connectionPhase);
  const selectedGridOption =
    GRID_VOLTAGE_OPTIONS.find((opt) => opt.id === activeGridVoltageId) ??
    GRID_VOLTAGE_OPTIONS[2];

  useEffect(() => {
    const trimmed = clientSearch.trim();
    if (!trimmed) {
      setDebouncedClientSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedClientSearch(trimmed);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [clientSearch]);

  useEffect(() => {
    if (!clientDropdownOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        clientComboRef.current &&
        !clientComboRef.current.contains(event.target as Node)
      ) {
        setClientDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [clientDropdownOpen]);

  const MAX_VISIBLE_CLIENT_RESULTS = 8;

  const selectedRegisteredClient = useMemo(
    () =>
      formState.client.clientId
        ? clients.find((c) => String(c.id) === String(formState.client.clientId)) ?? null
        : null,
    [clients, formState.client.clientId],
  );

  const clientSearchMatches = useMemo(() => {
    const raw = debouncedClientSearch.trim();
    if (raw.length < 2) {
      return { items: [] as OrnerClient[], total: 0 };
    }
    const normalize = (v: string) =>
      v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const qNorm = normalize(raw);
    const qDigits = raw.replace(/\D/g, '');

    const scored: { client: OrnerClient; score: number }[] = [];
    for (const c of clients) {
      const nameNorm = normalize(c.name || '');
      const cityNorm = normalize(`${c.city || ''} ${c.uf || ''}`);
      const phoneNorm = normalize(c.phone || '');
      const phoneDigits = (c.phone || '').replace(/\D/g, '');
      const docNorm = normalize(c.document || '');
      const docDigits = (c.document || '').replace(/\D/g, '');

      let score = 0;
      if (nameNorm.startsWith(qNorm)) {
        score = 4;
      } else if (nameNorm.includes(qNorm)) {
        score = 3;
      } else if (
        (qDigits.length >= 2 && (phoneDigits.includes(qDigits) || docDigits.includes(qDigits))) ||
        phoneNorm.includes(qNorm) ||
        docNorm.includes(qNorm)
      ) {
        score = 2;
      } else if (cityNorm.includes(qNorm)) {
        score = 1;
      }

      if (score > 0) {
        scored.push({ client: c, score });
      }
    }

    scored.sort(
      (a, b) =>
        b.score - a.score || (a.client.name || '').localeCompare(b.client.name || '', 'pt-BR'),
    );

    return {
      items: scored.slice(0, MAX_VISIBLE_CLIENT_RESULTS).map((s) => s.client),
      total: scored.length,
    };
  }, [clients, debouncedClientSearch]);

  useEffect(() => {
    setHighlightedClientIdx(0);
  }, [debouncedClientSearch, clientSearchMatches.items.length]);

  const renderHighlightedText = (text: string, query: string) => {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2 || !text) return text;
    const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'ig');
    const parts = text.split(regex);
    if (parts.length <= 1) return text;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark
          key={idx}
          className="bg-indigo-100 dark:bg-indigo-900/60 text-indigo-950 dark:text-indigo-100 rounded-xs px-0.5 font-semibold"
        >
          {part}
        </mark>
      ) : (
        <span key={idx}>{part}</span>
      ),
    );
  };

  const applyLocationSolarMatch = (
    nextCityName: string,
    nextUf: string,
    extraClientFields?: Partial<QuoteFormState['client']>,
  ) => {
    const match = resolveCitySolarData(nextCityName, nextUf);
    setEditingUtility(false);
    onChange((prev) => ({
      ...prev,
      cityId: match ? match.cityData.id : prev.cityId,
      customUtility: undefined,
      customHsp: match ? match.cityData.hspAnnual : prev.customHsp,
      financial: {
        ...prev.financial,
        tariffRPerKwh: match
          ? match.cityData.defaultTariff
          : prev.financial.tariffRPerKwh,
      },
      client: {
        ...prev.client,
        ...extraClientFields,
        city: nextCityName,
        uf: nextUf,
      },
    }));
    return match;
  };

  const handleLookupCep = async (rawCep?: string) => {
    const digits = (rawCep ?? formState.client.cep).replace(/\D/g, '');
    if (digits.length !== 8) {
      setCepNotice({
        type: 'warn',
        text: 'Informe os 8 dígitos do CEP para buscar o endereço.',
      });
      return;
    }

    setCepLoading(true);
    setCepNotice(null);
    try {
      const resp = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      if (!resp.ok) throw new Error('Falha na consulta do CEP');
      const data = (await resp.json()) as {
        erro?: boolean;
        logradouro?: string;
        complemento?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };

      if (data.erro) {
        setCepNotice({
          type: 'warn',
          text: 'CEP não encontrado. Preencha cidade e UF manualmente.',
        });
        return;
      }

      const cityFound = data.localidade ?? '';
      const ufFound = (data.uf ?? '').toUpperCase();
      const updatedClientForCheck: QuoteFormState['client'] = {
        ...formState.client,
        cep: formatCepMask(digits),
        address: data.logradouro || formState.client.address,
        neighborhood: data.bairro || formState.client.neighborhood || '',
        complement: data.complemento || formState.client.complement,
        city: cityFound,
        uf: ufFound,
      };
      const match = applyLocationSolarMatch(cityFound, ufFound, {
        cep: updatedClientForCheck.cep,
        address: updatedClientForCheck.address,
        neighborhood: updatedClientForCheck.neighborhood,
        complement: updatedClientForCheck.complement,
      });

      setMissingClientFields((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        const copy = { ...prev };
        (['cep', 'city', 'uf', 'address', 'neighborhood'] as ClientMissingFieldKey[]).forEach(
          (field) => {
            if (copy[field] && !evaluateClientFieldIssue(field, updatedClientForCheck)) {
              delete copy[field];
            }
          },
        );
        return copy;
      });

      if (match) {
        setCepNotice({
          type: 'ok',
          text: `Identificado ${cityFound}/${ufFound} · Tarifa ${formatBRL(match.cityData.defaultTariff, 2)}/kWh (${match.cityData.utility})`,
        });
      } else {
        setCepNotice({
          type: 'ok',
          text: `Endereço preenchido para ${cityFound}/${ufFound}.`,
        });
      }
    } catch {
      setCepNotice({
        type: 'warn',
        text: 'Não foi possível consultar o CEP agora. Preencha cidade e UF manualmente.',
      });
    } finally {
      setCepLoading(false);
    }
  };

  const handleCepInputChange = (raw: string) => {
    const formatted = formatCepMask(raw);
    onChange((prev) => ({
      ...prev,
      client: { ...prev.client, cep: formatted },
    }));
    setCepNotice(null);
    if (formatted.replace(/\D/g, '').length === 8) {
      void handleLookupCep(formatted);
    }
  };

  const handleSelectRegisteredClient = (clientId: string) => {
    const found = clients.find((c) => String(c.id) === String(clientId));
    if (!found) return;
    setClientMode('existing');
    setClientSearch('');
    setDebouncedClientSearch('');
    setClientDropdownOpen(false);
    setIsChangingRegisteredClient(false);
    setCepNotice(null);
    setMissingClientFields({});
    setClientBillFilledNotice(false);
    applyLocationSolarMatch(found.city || '', found.uf || '', {
      clientId: String(found.id),
      name: found.name,
      phone: formatPhoneMask(found.phone || ''),
      cep: found.cep || '',
      address: found.address || '',
      addressNumber: found.address_number || '',
      neighborhood: found.neighborhood || '',
      complement: found.complement || '',
      document: found.document || '',
      email: found.email || '',
      consumerUnit: found.consumer_unit || '',
      segment: found.segment || formState.client.segment,
    });
  };

  const handleClientSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const items = clientSearchMatches.items;
    if (e.key === 'Escape') {
      setClientDropdownOpen(false);
      return;
    }
    if (!clientDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setClientDropdownOpen(true);
      return;
    }
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedClientIdx((prev) => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedClientIdx((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === 'Enter' && clientDropdownOpen) {
      e.preventDefault();
      const target = items[highlightedClientIdx] ?? items[0];
      if (target) handleSelectRegisteredClient(String(target.id));
    }
  };

  const handleStartNewClient = () => {
    setClientMode('new');
    setClientSearch('');
    setDebouncedClientSearch('');
    setClientDropdownOpen(false);
    setIsChangingRegisteredClient(false);
    setCepNotice(null);
    setMissingClientFields({});
    setClientBillFilledNotice(false);
    onChange((prev) => ({
      ...prev,
      client: {
        ...prev.client,
        clientId: undefined,
        name: '',
        phone: '',
        document: '',
        email: '',
        cep: '',
        address: '',
        addressNumber: '',
        neighborhood: '',
        complement: '',
        consumerUnit: '',
      },
    }));
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachmentError(null);

    const fileArray = Array.from(files);
    const oversized = fileArray.filter((f) => f.size > MAX_ATTACHMENT_BYTES);
    if (oversized.length > 0) {
      setAttachmentError(
        `Arquivo acima do limite de 4 MB: ${oversized.map((f) => f.name).join(', ')}.`,
      );
    }

    const validFiles = fileArray.filter((f) => f.size <= MAX_ATTACHMENT_BYTES);
    validFiles.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const resultUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!resultUrl) return;
        const nextItem: QuoteAttachment = {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          category: attachmentCategory,
          uploadedAt: new Date().toISOString(),
          dataUrl: resultUrl,
        };
        onChange((prev) => ({
          ...prev,
          attachments: [...(prev.attachments ?? []), nextItem],
        }));
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFilesSelected(e.target.files);
    e.target.value = '';
  };

  const handleRemoveAttachment = (attachmentId: string) => {
    onChange((prev) => ({
      ...prev,
      attachments: (prev.attachments ?? []).filter((a) => a.id !== attachmentId),
    }));
    if (previewAttachment?.id === attachmentId) {
      setPreviewAttachment(null);
    }
  };

  const handleBillFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBillImportError(null);
    const mimeType = resolveBillMimeType(file);
    if (!ALLOWED_BILL_MIME_TYPES.has(mimeType)) {
      setBillImportError(
        'Envie a conta de energia em formato PDF ou imagem (JPG, PNG ou WEBP).',
      );
      return;
    }

    if (file.size > MAX_BILL_UPLOAD_BYTES) {
      setBillImportError(
        `O arquivo "${file.name}" ultrapassa o limite de 10 MB para leitura automática.`,
      );
      return;
    }

    setBillImporting(true);
    try {
      const { dataUrl, uploadMimeType } = await prepareBillUploadData(
        file,
        mimeType,
      );
      const response = await fetch(billImportEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: uploadMimeType,
          base64Data: dataUrl,
        }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      let payload: Partial<EnergyBillAuditResult> & { error?: string } = {};
      if (contentType.includes('application/json')) {
        payload = (await response.json().catch(() => ({}))) as Partial<EnergyBillAuditResult> & {
          error?: string;
        };
      }

      if (!response.ok) {
        if (response.status === 413) {
          throw new Error(
            payload.error ||
              'O arquivo enviado é grande demais para o servidor. Reduza o tamanho do PDF ou envie uma foto mais leve.',
          );
        }
        throw new Error(
          payload.error ||
            `Não foi possível processar a conta de energia enviada (erro HTTP ${response.status}).`,
        );
      }

      if (!contentType.includes('application/json')) {
        const rawText = await response.text().catch(() => '');
        if (/starting server/i.test(rawText)) {
          throw new Error(
            'O servidor está reiniciando no momento. Aguarde alguns segundos e tente importar a conta novamente.',
          );
        }
        throw new Error(
          'O servidor de leitura de contas não respondeu no formato esperado. Recarregue a página (F5) e tente importar novamente.',
        );
      }

      if (
        !payload ||
        (payload.status !== 'ok' && payload.status !== 'alerta') ||
        !Array.isArray(payload.checks)
      ) {
        throw new Error(
          payload.error ||
            'O serviço de leitura de contas retornou uma resposta incompleta. Atualize a página e tente importar novamente.',
        );
      }

      const audit: EnergyBillAuditResult = {
        ...payload,
        status: payload.status,
        summary: payload.summary || '',
        recommendation: payload.recommendation || '',
        fileName: payload.fileName || file.name,
        analyzedAt: payload.analyzedAt || new Date().toISOString(),
        monthsDetectedCount: Number(payload.monthsDetectedCount) || 0,
        billingType: payload.billingType || 'desconhecido',
        checks: Array.isArray(payload.checks) ? payload.checks : [],
      };
      setShowAllAuditChecks(audit.status === 'alerta');

      const matchedUtility = audit.utilityName
        ? BRAZIL_UTILITIES.find((u) => {
            const target = audit.utilityName!.toLowerCase();
            const candidate = u.name.toLowerCase();
            return (
              candidate === target ||
              candidate.includes(target) ||
              target.includes(candidate)
            );
          })
        : undefined;

      // Se a conta trouxe CEP válido (8 dígitos) mas faltou rua/bairro/cidade/UF, tenta completar via ViaCEP com timeout curto
      const extractedCepDigits = (audit.clientCep ?? '').replace(/\D/g, '');
      let viaCepData: {
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
        complemento?: string;
      } | null = null;
      if (
        extractedCepDigits.length === 8 &&
        (!audit.clientAddress ||
          !audit.clientNeighborhood ||
          !audit.clientCity ||
          !audit.clientUf)
      ) {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 4000);
        try {
          const cepResp = await fetch(
            `https://viacep.com.br/ws/${extractedCepDigits}/json/`,
            { signal: controller.signal },
          );
          if (cepResp.ok) {
            const cepJson = (await cepResp.json()) as {
              erro?: boolean;
              logradouro?: string;
              bairro?: string;
              localidade?: string;
              uf?: string;
              complemento?: string;
            };
            if (!cepJson.erro) {
              viaCepData = cepJson;
            }
          }
        } catch {
          // Segue sem bloquear a importação
        } finally {
          window.clearTimeout(timeoutId);
        }
      }

      const isNewClientMode = clientMode === 'new';
      const billClientName = toTitleCaseWords(audit.clientName);
      const billClientEmail = (audit.clientEmail ?? '').trim().toLocaleLowerCase('pt-BR');

      const buildNextClientSnapshot = (
        baseClient: QuoteFormState['client'],
      ): QuoteFormState['client'] => {
        const safeBase = {
          name: baseClient.name ?? '',
          document: baseClient.document ?? '',
          phone: baseClient.phone ?? '',
          email: baseClient.email ?? '',
          cep: baseClient.cep ?? '',
          address: baseClient.address ?? '',
          addressNumber: baseClient.addressNumber ?? '',
          neighborhood: baseClient.neighborhood ?? '',
          complement: baseClient.complement ?? '',
          city: baseClient.city ?? '',
          uf: baseClient.uf ?? '',
          consumerUnit: baseClient.consumerUnit ?? '',
        };

        const resolvedClientCity =
          toTitleCaseWords(audit.clientCity || viaCepData?.localidade) ||
          (isNewClientMode ? '' : safeBase.city);
        const resolvedClientUf = (
          audit.clientUf ||
          viaCepData?.uf ||
          (isNewClientMode ? '' : safeBase.uf)
        ).toUpperCase();
        const resolvedClientCep =
          extractedCepDigits.length === 8
            ? formatCepMask(extractedCepDigits)
            : audit.clientCep || (isNewClientMode ? '' : safeBase.cep);
        const resolvedClientAddress =
          toTitleCaseWords(audit.clientAddress || viaCepData?.logradouro) ||
          (isNewClientMode ? '' : safeBase.address);
        const resolvedClientNumber =
          audit.clientAddressNumber || (isNewClientMode ? '' : safeBase.addressNumber);
        const resolvedClientNeighborhood =
          toTitleCaseWords(audit.clientNeighborhood || viaCepData?.bairro) ||
          (isNewClientMode ? '' : safeBase.neighborhood);
        const resolvedClientComplement =
          toTitleCaseWords(audit.clientComplement || viaCepData?.complemento) ||
          (isNewClientMode ? '' : safeBase.complement);

        if (isNewClientMode) {
          return {
            ...baseClient,
            clientId: undefined,
            name: billClientName,
            document: audit.clientDocument || '',
            phone: formatPhoneMask(audit.clientPhone || ''),
            email: billClientEmail,
            cep: resolvedClientCep,
            address: resolvedClientAddress,
            addressNumber: resolvedClientNumber,
            neighborhood: resolvedClientNeighborhood,
            complement: resolvedClientComplement,
            city: resolvedClientCity,
            uf: resolvedClientUf,
            consumerUnit: audit.consumerUnit || '',
            segment: audit.segment ?? baseClient.segment,
          };
        }

        return {
          ...baseClient,
          name: safeBase.name.trim() ? safeBase.name : billClientName || safeBase.name,
          document: safeBase.document.trim()
            ? safeBase.document
            : audit.clientDocument || safeBase.document,
          phone: safeBase.phone.trim()
            ? formatPhoneMask(safeBase.phone)
            : formatPhoneMask(audit.clientPhone || safeBase.phone),
          email: safeBase.email.trim()
            ? safeBase.email
            : billClientEmail || safeBase.email,
          cep: safeBase.cep.trim() ? safeBase.cep : resolvedClientCep,
          address: safeBase.address.trim() ? safeBase.address : resolvedClientAddress,
          addressNumber: safeBase.addressNumber.trim()
            ? safeBase.addressNumber
            : resolvedClientNumber,
          neighborhood: safeBase.neighborhood.trim()
            ? safeBase.neighborhood
            : resolvedClientNeighborhood,
          complement: safeBase.complement.trim()
            ? safeBase.complement
            : resolvedClientComplement,
          city: safeBase.city.trim() ? safeBase.city : resolvedClientCity,
          uf: safeBase.uf.trim() ? safeBase.uf : resolvedClientUf,
          consumerUnit: audit.consumerUnit || safeBase.consumerUnit,
          segment: audit.segment ?? baseClient.segment,
        };
      };

      const previewClientSnapshot = buildNextClientSnapshot(formState.client);

      onChange((prev) => {
        const nextClientSnapshot = buildNextClientSnapshot(prev.client);
        const citySolarMatch =
          nextClientSnapshot.city || nextClientSnapshot.uf
            ? resolveCitySolarData(nextClientSnapshot.city, nextClientSnapshot.uf)
            : null;

        const hasHistory =
          Array.isArray(audit.monthlyHistoryKwh) && audit.monthsDetectedCount >= 3;
        const nextHistory = hasHistory
          ? audit.monthlyHistoryKwh!
          : prev.monthlyHistoryKwh;
        const nextAvgKwh =
          audit.avgConsumptionKwh && audit.avgConsumptionKwh > 0
            ? Math.round(audit.avgConsumptionKwh)
            : prev.avgConsumptionKwh;
        const nextPhase = audit.connectionPhase ?? prev.connectionPhase;
        const nextGridVoltage = audit.connectionPhase
          ? getDefaultGridVoltageForPhase(audit.connectionPhase)
          : prev.gridVoltage;

        // Salva automaticamente o arquivo da conta em Anexos (se dentro do limite de 4 MB e ainda não anexado)
        const existingAttachments = prev.attachments ?? [];
        const alreadyAttached = existingAttachments.some(
          (a) => a.name === file.name && a.sizeBytes === file.size,
        );
        const nextAttachments =
          !alreadyAttached && file.size <= MAX_ATTACHMENT_BYTES
            ? [
                ...existingAttachments,
                {
                  id: `att-bill-${Date.now()}`,
                  name: file.name,
                  mimeType: uploadMimeType,
                  sizeBytes: file.size,
                  category: 'conta_energia' as QuoteAttachmentCategory,
                  uploadedAt: new Date().toISOString(),
                  dataUrl,
                },
              ]
            : existingAttachments;

        return {
          ...prev,
          cityId: citySolarMatch ? citySolarMatch.cityData.id : prev.cityId,
          customHsp: citySolarMatch ? citySolarMatch.cityData.hspAnnual : prev.customHsp,
          sizingMode: 'consumption',
          useMonthlyHistory: hasHistory,
          monthlyHistoryKwh: nextHistory,
          avgConsumptionKwh: nextAvgKwh,
          monthlyBillR:
            audit.totalAmountBrl && audit.totalAmountBrl > 0
              ? Math.round(audit.totalAmountBrl)
              : prev.monthlyBillR,
          connectionPhase: nextPhase,
          gridVoltage: nextGridVoltage,
          customUtility: matchedUtility?.name ?? audit.utilityName ?? prev.customUtility,
          financial: {
            ...prev.financial,
            tariffRPerKwh:
              audit.effectiveTariffBrlPerKwh &&
              audit.effectiveTariffBrlPerKwh >= 0.35 &&
              audit.effectiveTariffBrlPerKwh <= 2.8
                ? audit.effectiveTariffBrlPerKwh
                : citySolarMatch
                  ? citySolarMatch.cityData.defaultTariff
                  : prev.financial.tariffRPerKwh,
            cipMonthly:
              typeof audit.cipBrl === 'number' && audit.cipBrl > 0
                ? Number(audit.cipBrl.toFixed(2))
                : prev.financial.cipMonthly,
            fioBPct: matchedUtility?.fioBPct ?? prev.financial.fioBPct,
          },
          client: nextClientSnapshot,
          attachments: nextAttachments,
          billAudit: audit,
        };
      });

      if (isNewClientMode) {
        setMissingClientFields(computeMissingClientFields(previewClientSnapshot));
        setClientBillFilledNotice(true);
      }
    } catch (err) {
      setBillImportError(
        err instanceof Error
          ? err.message
          : 'Erro ao importar a conta de energia.',
      );
    } finally {
      setBillImporting(false);
    }
  };

  const handleMonthHistoryChange = (monthIdx: number, rawVal: string) => {
    const parsed = Math.max(0, Number(rawVal) || 0);
    onChange((prev) => {
      const nextHistory = [
        ...prev.monthlyHistoryKwh,
      ] as QuoteFormState['monthlyHistoryKwh'];
      nextHistory[monthIdx] = parsed;
      const avg = Math.round(nextHistory.reduce((a, b) => a + b, 0) / 12);
      return {
        ...prev,
        monthlyHistoryKwh: nextHistory,
        avgConsumptionKwh: avg,
      };
    });
  };

  const handleReplicateAverageAcrossYear = () => {
    const baseVal = Math.max(50, Math.round(formState.avgConsumptionKwh || 500));
    onChange((prev) => ({
      ...prev,
      monthlyHistoryKwh: [
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
        baseVal,
      ],
    }));
  };

  const handleSaveClientClick = async () => {
    setSavingClient(true);
    try {
      await onSaveClient();
      setClientMode('existing');
    } finally {
      setSavingClient(false);
    }
  };

  const annualHistoryTotal = formState.monthlyHistoryKwh.reduce((a, b) => a + b, 0);

  const inputBase =
    'w-full h-8 px-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600 dark:focus:border-orange-500';

  const inputMissingBase =
    'w-full h-8 px-2.5 text-xs bg-red-50/50 dark:bg-red-950/20 border-2 border-red-400 dark:border-red-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-red-400/80 focus:outline-none focus:ring-2 focus:ring-red-500/25 focus:border-red-500';

  const getClientInputClass = (field: ClientMissingFieldKey, extra = '') =>
    `${missingClientFields[field] ? inputMissingBase : inputBase}${extra ? ` ${extra}` : ''}`;

  const getClientLabelClass = (field: ClientMissingFieldKey) =>
    `block text-[11px] font-medium mb-0.5 ${
      missingClientFields[field]
        ? 'text-red-700 dark:text-red-400'
        : 'text-slate-700 dark:text-slate-300'
    }`;

  const missingClientCount = Object.keys(missingClientFields).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
      {/* Coluna Esquerda: Cliente/Endereço e Consumo */}
      <fieldset
        disabled={readOnly}
        className="lg:col-span-7 space-y-3.5 min-w-0 border-0 p-0 m-0"
      >
        {/* Bloco 1: Dados do Cliente, Endereço e Identificação Automática de Cidade/Tarifa */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Dados do cliente e endereço
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {readOnly
                  ? 'Dados do cliente, endereço, cidade, HSP e tarifa definidos neste orçamento'
                  : 'Cadastre um novo cliente ou selecione um cliente cadastrado; o endereço identifica cidade, HSP e tarifa'}
              </p>
            </div>

            {/* Alternância clara: Cadastrar novo vs Puxar do BD */}
            {!readOnly && (
              <div
                role="group"
                aria-label="Modo de seleção do cliente"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <button
                  type="button"
                  aria-pressed={clientMode === 'new'}
                  onClick={handleStartNewClient}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-all whitespace-nowrap shrink-0 ${
                    clientMode === 'new'
                      ? 'bg-indigo-600 text-white font-semibold shadow-sm ring-1 ring-indigo-600'
                      : 'text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-700/70'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Novo cliente
                </button>
                <button
                  type="button"
                  aria-pressed={clientMode === 'existing'}
                  onClick={() => {
                    setClientMode('existing');
                    if (!selectedRegisteredClient) {
                      setIsChangingRegisteredClient(true);
                      window.setTimeout(() => clientSearchInputRef.current?.focus(), 0);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-all whitespace-nowrap shrink-0 ${
                    clientMode === 'existing'
                      ? 'bg-indigo-600 text-white font-semibold shadow-sm ring-1 ring-indigo-600'
                      : 'text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-700/70'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Cliente cadastrado ({clients.length})
                </button>
              </div>
            )}
          </div>

          <div className="p-3.5 space-y-2.5">
            {/* Busca dinâmica unificada na base de clientes (renderiza sob demanda no máx. 8 resultados) */}
            {!readOnly && clientMode === 'existing' && (
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                {selectedRegisteredClient && !isChangingRegisteredClient ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/30 px-3.5 py-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="mt-0.5 w-6 h-6 rounded-full bg-indigo-600 text-white inline-flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {selectedRegisteredClient.name}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                          {selectedRegisteredClient.city && (
                            <span>
                              {selectedRegisteredClient.city}
                              {selectedRegisteredClient.uf ? `/${selectedRegisteredClient.uf}` : ''}
                            </span>
                          )}
                          {selectedRegisteredClient.phone && (
                            <>
                              {selectedRegisteredClient.city && <span aria-hidden="true">·</span>}
                              <span>{formatPhoneMask(selectedRegisteredClient.phone)}</span>
                            </>
                          )}
                          {selectedRegisteredClient.plates_count > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-indigo-700 dark:text-indigo-300">
                                {selectedRegisteredClient.plates_count}{' '}
                                {selectedRegisteredClient.plates_count === 1
                                  ? 'placa instalada'
                                  : 'placas instaladas'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsChangingRegisteredClient(true);
                        setClientSearch('');
                        setDebouncedClientSearch('');
                        setClientDropdownOpen(true);
                        window.setTimeout(() => clientSearchInputRef.current?.focus(), 0);
                      }}
                      className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Search className="w-3.5 h-3.5" />
                      Trocar cliente
                    </button>
                  </div>
                ) : (
                  <div ref={clientComboRef} className="relative">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="search-client-input"
                        className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                      >
                        Buscar cliente cadastrado
                      </label>
                      {selectedRegisteredClient && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsChangingRegisteredClient(false);
                            setClientDropdownOpen(false);
                            setClientSearch('');
                            setDebouncedClientSearch('');
                          }}
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                          Manter {selectedRegisteredClient.name}
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={clientSearchInputRef}
                        id="search-client-input"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={clientDropdownOpen}
                        aria-controls="registered-clients-listbox"
                        autoComplete="off"
                        value={clientSearch}
                        onFocus={() => setClientDropdownOpen(true)}
                        onChange={(e) => {
                          setClientSearch(e.target.value);
                          setClientDropdownOpen(true);
                        }}
                        onKeyDown={handleClientSearchKeyDown}
                        placeholder="Digite nome, telefone, cidade ou CPF/CNPJ (mín. 2 caracteres)..."
                        className={`${inputBase} h-10 pl-9 pr-9`}
                      />
                      {clientSearch && (
                        <button
                          type="button"
                          aria-label="Limpar busca de cliente"
                          onClick={() => {
                            setClientSearch('');
                            setDebouncedClientSearch('');
                            clientSearchInputRef.current?.focus();
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {clientDropdownOpen && (
                      <div
                        id="registered-clients-listbox"
                        role="listbox"
                        aria-label="Resultados de clientes cadastrados"
                        className="absolute left-0 right-0 mt-1.5 z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg overflow-hidden"
                      >
                        {clientSearch.trim().length < 2 ? (
                          <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                            <span>
                              Digite pelo menos <strong>2 caracteres</strong> para buscar por nome,
                              telefone, cidade ou CPF/CNPJ.
                            </span>
                            <span className="text-[11px] tabular-nums shrink-0 text-slate-400">
                              {clients.length} na base
                            </span>
                          </div>
                        ) : debouncedClientSearch.trim().length < 2 ? (
                          <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                            <span>Buscando na base de clientes...</span>
                          </div>
                        ) : clientSearchMatches.items.length === 0 ? (
                          <div className="px-3.5 py-4 text-center space-y-1.5">
                            <p className="text-xs text-slate-600 dark:text-slate-300">
                              Nenhum cliente encontrado para{' '}
                              <strong>“{debouncedClientSearch}”</strong>.
                            </p>
                            <button
                              type="button"
                              onClick={handleStartNewClient}
                              className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
                            >
                              Cadastrar como novo cliente
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                              {clientSearchMatches.items.map((c, idx) => {
                                const isActive = idx === highlightedClientIdx;
                                const isCurrent =
                                  String(c.id) === String(formState.client.clientId ?? '');
                                return (
                                  <button
                                    key={String(c.id)}
                                    type="button"
                                    role="option"
                                    aria-selected={isCurrent}
                                    onMouseEnter={() => setHighlightedClientIdx(idx)}
                                    onClick={() => handleSelectRegisteredClient(String(c.id))}
                                    className={`w-full px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-3 ${
                                      isActive
                                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                        {renderHighlightedText(c.name, debouncedClientSearch)}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                                        <span>
                                          {renderHighlightedText(
                                            c.city ? `${c.city}${c.uf ? `/${c.uf}` : ''}` : 'Cidade não informada',
                                            debouncedClientSearch,
                                          )}
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span>
                                          {c.phone
                                            ? renderHighlightedText(
                                                formatPhoneMask(c.phone),
                                                debouncedClientSearch,
                                              )
                                            : 'Sem telefone'}
                                        </span>
                                        {c.plates_count > 0 && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="text-slate-700 dark:text-slate-300 font-medium">
                                              {c.plates_count}{' '}
                                              {c.plates_count === 1 ? 'placa' : 'placas'}
                                            </span>
                                          </>
                                        )}
                                        {String(c.id).startsWith('orc-client-') && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                                              Orçamento
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                    {isCurrent && (
                                      <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 shrink-0">
                                        <Check className="w-3.5 h-3.5" />
                                        Atual
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>
                                {clientSearchMatches.total > MAX_VISIBLE_CLIENT_RESULTS
                                  ? `Mostrando ${MAX_VISIBLE_CLIENT_RESULTS} de ${clientSearchMatches.total} encontrados — digite mais para refinar`
                                  : `${clientSearchMatches.total} ${clientSearchMatches.total === 1 ? 'cliente encontrado' : 'clientes encontrados'}`}
                              </span>
                              <span className="hidden sm:inline text-[10px] text-slate-400">
                                Use ↑↓ e Enter
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Atalho para puxar dados da conta de energia no cadastro de novo cliente */}
            {!readOnly && clientMode === 'new' && (
              <div className="pb-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 dark:border-orange-900/60 bg-orange-50/60 dark:bg-orange-950/20 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Preenchimento rápido pela conta de energia
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      Importa nome, endereço, CPF/CNPJ, UC e consumo da fatura; campos ausentes ou incompletos ficam destacados em vermelho
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={billImporting}
                    onClick={() => billFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {billImporting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Lendo conta...
                      </>
                    ) : (
                      <>
                        <FileUp className="w-3.5 h-3.5" />
                        Puxar dados da conta
                      </>
                    )}
                  </button>
                </div>

                {billImportError && (
                  <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-xs text-red-800 dark:text-red-300">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      <span>{billImportError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBillImportError(null)}
                      aria-label="Fechar aviso"
                      className="text-red-500 hover:text-red-700 p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {clientBillFilledNotice && missingClientCount > 0 && (
                  <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/75 dark:bg-red-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-red-800 dark:text-red-300">
                      <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                      <span>
                        Dados importados da conta. Preencha manualmente{' '}
                        <strong>
                          {missingClientCount}{' '}
                          {missingClientCount === 1
                            ? 'campo destacado em vermelho'
                            : 'campos destacados em vermelho'}
                        </strong>
                        .
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMissingClientFields({})}
                      className="text-[11px] font-medium text-red-700 dark:text-red-400 hover:underline whitespace-nowrap"
                    >
                      Limpar destaques
                    </button>
                  </div>
                )}

                {clientBillFilledNotice && missingClientCount === 0 && (
                  <div className="rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/75 dark:bg-emerald-950/25 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Todos os dados cadastrais do cliente foram preenchidos com sucesso.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setClientBillFilledNotice(false)}
                      aria-label="Fechar aviso"
                      className="text-emerald-600 hover:text-emerald-800 p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Dados cadastrais principais sempre visíveis */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-7">
                <label
                  htmlFor="client-name"
                  className={getClientLabelClass('name')}
                >
                  Nome completo ou razão social
                </label>
                <input
                  id="client-name"
                  type="text"
                  value={formState.client.name}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, name: nextVal },
                    }));
                    syncMissingFieldOnEdit('name', {
                      ...formState.client,
                      name: nextVal,
                    });
                  }}
                  placeholder="Ex.: Carlos Eduardo Silveira"
                  className={getClientInputClass('name')}
                />
                {missingClientFields.name && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.name} — preencher manualmente
                  </p>
                )}
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="client-phone"
                  className={getClientLabelClass('phone')}
                >
                  Telefone / WhatsApp
                </label>
                <input
                  id="client-phone"
                  type="tel"
                  inputMode="tel"
                  maxLength={15}
                  value={formatPhoneMask(formState.client.phone)}
                  onChange={(e) => {
                    const nextVal = formatPhoneMask(e.target.value);
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, phone: nextVal },
                    }));
                    syncMissingFieldOnEdit('phone', {
                      ...formState.client,
                      phone: nextVal,
                    });
                  }}
                  placeholder="(19) 99999-0000"
                  className={getClientInputClass('phone', 'tabular-nums')}
                />
                {missingClientFields.phone && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.phone} — preencher manualmente
                  </p>
                )}
              </div>

              {/* Endereço + CEP (dispara identificação automática de cidade e tarifa) */}
              <div className="sm:col-span-4">
                <label
                  htmlFor="client-cep"
                  className={getClientLabelClass('cep')}
                >
                  CEP da instalação
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="client-cep"
                    type="text"
                    value={formState.client.cep}
                    onChange={(e) => {
                      const formatted = formatCepMask(e.target.value);
                      handleCepInputChange(e.target.value);
                      syncMissingFieldOnEdit('cep', {
                        ...formState.client,
                        cep: formatted,
                      });
                    }}
                    placeholder="00000-000"
                    className={getClientInputClass('cep', 'tabular-nums')}
                  />
                  <button
                    type="button"
                    disabled={cepLoading}
                    onClick={() => void handleLookupCep()}
                    title="Buscar endereço pelo CEP"
                    className="h-8 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                  >
                    {cepLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    Buscar
                  </button>
                </div>
                {missingClientFields.cep && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.cep} — preencher manualmente
                  </p>
                )}
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="client-city"
                  className={getClientLabelClass('city')}
                >
                  Cidade
                </label>
                <input
                  id="client-city"
                  type="text"
                  list="brazil-cities-list"
                  value={formState.client.city}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    applyLocationSolarMatch(nextVal, formState.client.uf);
                    syncMissingFieldOnEdit('city', {
                      ...formState.client,
                      city: nextVal,
                    });
                  }}
                  placeholder="Ex.: Campinas"
                  className={getClientInputClass('city')}
                />
                <datalist id="brazil-cities-list">
                  {BRAZIL_CITIES.map((c) => (
                    <option key={c.id} value={c.city} />
                  ))}
                </datalist>
                {missingClientFields.city && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.city} — preencher manualmente
                  </p>
                )}
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="client-uf"
                  className={getClientLabelClass('uf')}
                >
                  UF
                </label>
                <select
                  id="client-uf"
                  value={formState.client.uf}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    applyLocationSolarMatch(formState.client.city, nextVal);
                    syncMissingFieldOnEdit('uf', {
                      ...formState.client,
                      uf: nextVal,
                    });
                  }}
                  className={getClientInputClass('uf')}
                >
                  <option value="">UF</option>
                  {BRAZIL_UFS.map((uf) => (
                    <option key={uf} value={uf}>
                      {uf}
                    </option>
                  ))}
                </select>
                {missingClientFields.uf && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.uf}
                  </p>
                )}
              </div>

              <div className="sm:col-span-9">
                <label
                  htmlFor="client-address"
                  className={getClientLabelClass('address')}
                >
                  Endereço (rua / avenida)
                </label>
                <input
                  id="client-address"
                  type="text"
                  value={formState.client.address}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, address: nextVal },
                    }));
                    syncMissingFieldOnEdit('address', {
                      ...formState.client,
                      address: nextVal,
                    });
                  }}
                  placeholder="Rua das Paineiras"
                  className={getClientInputClass('address')}
                />
                {missingClientFields.address && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.address} — preencher manualmente
                  </p>
                )}
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="client-number"
                  className={getClientLabelClass('addressNumber')}
                >
                  Número
                </label>
                <input
                  id="client-number"
                  type="text"
                  value={formState.client.addressNumber}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, addressNumber: nextVal },
                    }));
                    syncMissingFieldOnEdit('addressNumber', {
                      ...formState.client,
                      addressNumber: nextVal,
                    });
                  }}
                  placeholder="418"
                  className={getClientInputClass('addressNumber')}
                />
                {missingClientFields.addressNumber && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.addressNumber}
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="client-neighborhood"
                  className={getClientLabelClass('neighborhood')}
                >
                  Bairro
                </label>
                <input
                  id="client-neighborhood"
                  type="text"
                  value={formState.client.neighborhood ?? ''}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, neighborhood: nextVal },
                    }));
                    syncMissingFieldOnEdit('neighborhood', {
                      ...formState.client,
                      neighborhood: nextVal,
                    });
                  }}
                  placeholder="Cambuí"
                  className={getClientInputClass('neighborhood')}
                />
                {missingClientFields.neighborhood && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.neighborhood} — preencher manualmente
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="client-comp"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                >
                  Complemento
                </label>
                <input
                  id="client-comp"
                  type="text"
                  value={formState.client.complement}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, complement: e.target.value },
                    }))
                  }
                  placeholder="Apto, bloco, casa, referência..."
                  className={inputBase}
                />
              </div>

              {/* Documentos / UC opcionais */}
              <div className="sm:col-span-4">
                <label
                  htmlFor="client-doc"
                  className={getClientLabelClass('document')}
                >
                  CPF ou CNPJ
                </label>
                <input
                  id="client-doc"
                  type="text"
                  value={formState.client.document}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, document: nextVal },
                    }));
                    syncMissingFieldOnEdit('document', {
                      ...formState.client,
                      document: nextVal,
                    });
                  }}
                  placeholder="Opcional"
                  className={getClientInputClass('document')}
                />
                {missingClientFields.document && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.document}
                  </p>
                )}
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="client-uc"
                  className={getClientLabelClass('consumerUnit')}
                >
                  Unidade consumidora (UC)
                </label>
                <input
                  id="client-uc"
                  type="text"
                  value={formState.client.consumerUnit}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, consumerUnit: nextVal },
                    }));
                    syncMissingFieldOnEdit('consumerUnit', {
                      ...formState.client,
                      consumerUnit: nextVal,
                    });
                  }}
                  placeholder="Opcional"
                  className={getClientInputClass('consumerUnit')}
                />
                {missingClientFields.consumerUnit && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.consumerUnit}
                  </p>
                )}
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="client-email"
                  className={getClientLabelClass('email')}
                >
                  E-mail
                </label>
                <input
                  id="client-email"
                  type="email"
                  value={formState.client.email}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      client: { ...prev.client, email: nextVal },
                    }));
                    syncMissingFieldOnEdit('email', {
                      ...formState.client,
                      email: nextVal,
                    });
                  }}
                  placeholder="Opcional"
                  className={getClientInputClass('email')}
                />
                {missingClientFields.email && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {missingClientFields.email} — preencher manualmente
                  </p>
                )}
              </div>
            </div>

            {cepNotice && (
              <p
                className={`text-xs ${
                  cepNotice.type === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {cepNotice.text}
              </p>
            )}

            {/* Faixa de Dados Solares e Tarifa Identificados Automaticamente pelo Endereço */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <MapPin className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400 shrink-0" />
                  <span className="font-medium">
                    Base solar identificada:{' '}
                    {selectedCity.city}/{selectedCity.state} · {activeUtility}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomUtilityMode(!matchedUtilityOption);
                      setUtilityDraft(activeUtility);
                      setEditingUtility((prev) => !prev);
                    }}
                    title="Alterar concessionária"
                    aria-label="Alterar concessionária"
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-orange-700 dark:hover:text-orange-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {solarMatch?.matchType === 'state_fallback' && formState.client.city && (
                    <span className="text-slate-500 dark:text-slate-400">
                      (ref. estadual para {formState.client.city})
                    </span>
                  )}
                </div>
                <span className="tabular-nums text-slate-600 dark:text-slate-400">
                  HSP {formatNumber(result.annualHsp, 2)} kWh/m²/dia
                </span>
              </div>

              {editingUtility && (
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/70 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="utility-select"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
                    >
                      Concessionária:
                    </label>
                    <select
                      id="utility-select"
                      value={customUtilityMode ? '__custom__' : (matchedUtilityOption?.id ?? '__custom__')}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          setCustomUtilityMode(true);
                          setUtilityDraft(activeUtility);
                          return;
                        }
                        const picked = BRAZIL_UTILITIES.find((u) => u.id === val);
                        if (picked) {
                          setCustomUtilityMode(false);
                          onChange((prev) => ({
                            ...prev,
                            customUtility: picked.name,
                            financial: {
                              ...prev.financial,
                              tariffRPerKwh: picked.tariffRPerKwh,
                              fioBPct: picked.fioBPct,
                            },
                          }));
                          setEditingUtility(false);
                        }
                      }}
                      className="flex-1 min-w-[220px] h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
                    >
                      {stateUtilities.length > 0 && (
                        <optgroup label={`Concessionárias em ${activeUf}`}>
                          {stateUtilities.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} — {formatBRL(u.tariffRPerKwh, 2)}/kWh
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Outras concessionárias do Brasil">
                        {otherUtilities.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.states.join('/')}) — {formatBRL(u.tariffRPerKwh, 2)}/kWh
                          </option>
                        ))}
                      </optgroup>
                      <option value="__custom__">Outra concessionária / cooperativa...</option>
                    </select>

                    {formState.customUtility && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomUtilityMode(false);
                          onChange((prev) => ({
                            ...prev,
                            customUtility: undefined,
                            financial: {
                              ...prev.financial,
                              tariffRPerKwh: selectedCity.defaultTariff,
                            },
                          }));
                          setEditingUtility(false);
                        }}
                        className="h-8 px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        Restaurar padrão
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setEditingUtility(false)}
                      aria-label="Fechar seleção de concessionária"
                      className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {customUtilityMode && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                      <input
                        id="custom-utility-input"
                        type="text"
                        value={utilityDraft}
                        onChange={(e) => setUtilityDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const trimmed = utilityDraft.trim();
                            onChange((prev) => ({
                              ...prev,
                              customUtility: trimmed || undefined,
                            }));
                            setEditingUtility(false);
                          } else if (e.key === 'Escape') {
                            setEditingUtility(false);
                          }
                        }}
                        placeholder="Digite o nome da concessionária ou cooperativa"
                        className="flex-1 min-w-[200px] h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const trimmed = utilityDraft.trim();
                          onChange((prev) => ({
                            ...prev,
                            customUtility: trimmed || undefined,
                          }));
                          setEditingUtility(false);
                        }}
                        className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 rounded transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Aplicar
                      </button>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ao selecionar uma concessionária da lista, a tarifa de referência (R$/kWh) e o Fio B são atualizados automaticamente.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="tariff-input"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Tarifa identificada (R$/kWh)
                  </label>
                  <input
                    id="tariff-input"
                    type="number"
                    step="0.01"
                    min="0.20"
                    max="3.00"
                    value={formState.financial.tariffRPerKwh}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        financial: {
                          ...prev.financial,
                          tariffRPerKwh: Math.max(0.1, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className={`${inputBase} tabular-nums`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="segment-select"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Classe consumidora
                  </label>
                  <select
                    id="segment-select"
                    value={formState.client.segment}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        client: {
                          ...prev.client,
                          segment: e.target.value as QuoteFormState['client']['segment'],
                        },
                      }))
                    }
                    className={inputBase}
                  >
                    <option value="Residencial">Residencial (B1)</option>
                    <option value="Comercial">Comercial (B3)</option>
                    <option value="Rural">Rural (B2)</option>
                    <option value="Industrial">Industrial ou comércio médio</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="custom-hsp"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      HSP manual
                    </label>
                    <label className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formState.useCustomHsp}
                        onChange={(e) =>
                          onChange((prev) => ({
                            ...prev,
                            useCustomHsp: e.target.checked,
                            customHsp: prev.customHsp || selectedCity.hspAnnual,
                          }))
                        }
                        className="rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600"
                      />
                      Ajustar
                    </label>
                  </div>
                  <input
                    id="custom-hsp"
                    type="number"
                    step="0.05"
                    min="2.5"
                    max="7.5"
                    disabled={!formState.useCustomHsp}
                    value={formState.useCustomHsp ? formState.customHsp : selectedCity.hspAnnual}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        customHsp: Math.max(2.0, Number(e.target.value) || 4.5),
                      }))
                    }
                    className={`${inputBase} tabular-nums disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500`}
                  />
                </div>
              </div>

              {!readOnly && (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {formState.client.clientId &&
                    !String(formState.client.clientId).startsWith('orc-client-')
                      ? 'Cliente vinculado ao cadastro (lavagem_clients).'
                      : formState.client.clientId
                        ? 'Dados carregados de orçamento anterior.'
                        : 'Preencha nome e endereço para salvar este cliente no cadastro.'}
                  </span>
                  <button
                    type="button"
                    disabled={savingClient || !formState.client.name.trim()}
                    onClick={handleSaveClientClick}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {savingClient
                      ? 'Salvando cliente...'
                      : formState.client.clientId &&
                          !String(formState.client.clientId).startsWith('orc-client-')
                        ? 'Atualizar cadastro do cliente'
                        : 'Cadastrar cliente no sistema'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Bloco 2: Consumo em kWh (Média Geral OU Mês a Mês 12 Meses) e Dimensionamento */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  2. Consumo de energia e dimensionamento
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Informe a média mensal, o histórico de 12 meses ou importe a conta para preenchimento e auditoria
                </p>
              </div>

              <div className="shrink-0">
                <input
                  ref={billFileInputRef}
                  type="file"
                  accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleBillFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={billImporting}
                  onClick={() => billFileInputRef.current?.click()}
                  title="Enviar conta de energia (PDF ou imagem) para importar consumo e validar faturamento"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                >
                  {billImporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Analisando conta...
                    </>
                  ) : (
                    <>
                      <FileUp className="w-3.5 h-3.5" />
                      Importar conta
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="inline-flex flex-wrap p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
              {SIZING_MODES.map((mode) => {
                const active = formState.sizingMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onChange((prev) => ({ ...prev, sizingMode: mode.id }))}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Erro na importação da conta */}
            {billImportError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 px-4 py-3 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-red-800 dark:text-red-300">
                    <p className="font-semibold">Não foi possível importar a conta</p>
                    <p className="mt-0.5">{billImportError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBillImportError(null)}
                  aria-label="Fechar aviso"
                  className="text-red-500 hover:text-red-700 dark:text-red-400 p-1 rounded shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Resultado da importação e validação de faturamento da conta */}
            {formState.billAudit &&
              (formState.billAudit.status === 'ok' ||
                formState.billAudit.status === 'alerta') &&
              (() => {
                const audit = formState.billAudit;
                const isOk = audit.status === 'ok';
                const checksList = Array.isArray(audit.checks) ? audit.checks : [];
                const alertChecks = checksList.filter((c) => c.status === 'alerta');
                const otherChecks = checksList.filter((c) => c.status !== 'alerta');
                const metaParts = [
                  audit.utilityName,
                  audit.referenceMonth ? `Ref. ${audit.referenceMonth}` : null,
                  audit.consumerUnit ? `UC ${audit.consumerUnit}` : null,
                  audit.fileName,
                ].filter(Boolean);

              return (
                <div
                  className={`rounded-lg border p-4 space-y-3 ${
                    isOk
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25'
                      : 'border-amber-300 dark:border-amber-800/80 bg-amber-50/85 dark:bg-amber-950/30'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {isOk ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-semibold ${
                              isOk
                                ? 'text-emerald-900 dark:text-emerald-200'
                                : 'text-amber-950 dark:text-amber-200'
                            }`}
                          >
                            {isOk
                              ? 'OK — Faturamento correto'
                              : 'Alerta de faturamento — recomenda-se analisar outras contas'}
                          </span>
                        </div>
                        {metaParts.length > 0 && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                            {metaParts.join(' · ')}
                          </p>
                        )}
                        <p
                          className={`text-xs mt-1 ${
                            isOk
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          {audit.recommendation}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={billImporting}
                        onClick={() => billFileInputRef.current?.click()}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                          isOk
                            ? 'border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-emerald-950/60'
                            : 'border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-950/60'
                        }`}
                      >
                        Importar outra conta
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChange((prev) => ({ ...prev, billAudit: null }))
                        }
                        title="Ocultar relatório de validação"
                        aria-label="Ocultar relatório de validação"
                        className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Resumo dos dados importados */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70 text-xs tabular-nums">
                    <div className="bg-white/80 dark:bg-slate-900/70 rounded px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Consumo importado
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {audit.avgConsumptionKwh
                          ? `${formatNumber(audit.avgConsumptionKwh, 0)} kWh/mês`
                          : '—'}
                      </div>
                    </div>
                    <div className="bg-white/80 dark:bg-slate-900/70 rounded px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Histórico lido
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {audit.monthsDetectedCount > 0
                          ? `${audit.monthsDetectedCount} de 12 meses`
                          : audit.currentMonthKwh
                            ? 'Mês atual'
                            : '—'}
                      </div>
                    </div>
                    <div className="bg-white/80 dark:bg-slate-900/70 rounded px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Valor da fatura
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {audit.totalAmountBrl ? formatBRL(audit.totalAmountBrl, 2) : '—'}
                      </div>
                    </div>
                    <div className="bg-white/80 dark:bg-slate-900/70 rounded px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Tarifa efetiva
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {audit.effectiveTariffBrlPerKwh
                          ? `${formatBRL(audit.effectiveTariffBrlPerKwh, 2)}/kWh`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {/* Pontos de alerta sempre visíveis quando houver divergência */}
                  {alertChecks.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {alertChecks.map((chk) => (
                        <div
                          key={chk.id}
                          className="flex items-start gap-2 text-xs bg-white/90 dark:bg-slate-900/80 border border-amber-200 dark:border-amber-800/70 rounded-md px-3 py-2"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="font-semibold text-amber-950 dark:text-amber-200">
                              {chk.label}:{' '}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              {chk.detail}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Demais conferências (colapsáveis para manter o card limpo) */}
                  {otherChecks.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowAllAuditChecks((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                      >
                        {showAllAuditChecks ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            Ocultar conferências validadas ({otherChecks.length})
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            Ver conferências validadas ({otherChecks.length})
                          </>
                        )}
                      </button>

                      {showAllAuditChecks && (
                        <div className="mt-2 space-y-1.5">
                          {otherChecks.map((chk) => (
                            <div
                              key={chk.id}
                              className="flex items-start gap-2 text-xs bg-white/75 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 rounded-md px-3 py-1.5"
                            >
                              {chk.status === 'ok' ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              ) : (
                                <Info className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {chk.label}:{' '}
                                </span>
                                <span className="text-slate-600 dark:text-slate-400">
                                  {chk.detail}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
            {formState.sizingMode === 'consumption' && (
              <div className="space-y-4">
                {/* Alternância direta: Média mensal geral vs Consumo mês a mês (12 meses) */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({ ...prev, useMonthlyHistory: false }))
                      }
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                        !formState.useMonthlyHistory
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Média mensal geral
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({ ...prev, useMonthlyHistory: true }))
                      }
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                        formState.useMonthlyHistory
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Consumo mês a mês (12 meses)
                    </button>
                  </div>

                  {formState.useMonthlyHistory && (
                    <button
                      type="button"
                      onClick={handleReplicateAverageAcrossYear}
                      className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 whitespace-nowrap"
                    >
                      Replicar média em todos os meses
                    </button>
                  )}
                </div>

                {!formState.useMonthlyHistory ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="avg-consumption"
                        className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                      >
                        Consumo médio mensal (kWh/mês)
                      </label>
                      <input
                        id="avg-consumption"
                        type="number"
                        min="0"
                        max="100000"
                        step="10"
                        placeholder="Ex.: 750"
                        value={formState.avgConsumptionKwh > 0 ? formState.avgConsumptionKwh : ''}
                        onChange={(e) =>
                          onChange((prev) => ({
                            ...prev,
                            avgConsumptionKwh: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full h-11 px-3.5 text-base font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600"
                      />
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                        Equivalente a {formatNumber(formState.avgConsumptionKwh * 12, 0)} kWh/ano
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="oversize-pct"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Meta de geração e sobredimensionamento
                        </label>
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                          {formState.oversizeTargetPct}%
                        </span>
                      </div>
                      <input
                        id="oversize-pct"
                        type="range"
                        min="80"
                        max="150"
                        step="5"
                        value={formState.oversizeTargetPct}
                        onChange={(e) =>
                          onChange((prev) => ({
                            ...prev,
                            oversizeTargetPct: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-orange-700 mt-2.5"
                      />
                      <div className="relative h-4 text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums select-none">
                        <span className="absolute left-0">80%</span>
                        <span
                          className={`absolute left-[28.6%] -translate-x-1/2 whitespace-nowrap ${
                            formState.oversizeTargetPct === 100
                              ? 'font-semibold text-orange-700 dark:text-orange-400'
                              : ''
                          }`}
                        >
                          100% (padrão)
                        </span>
                        <span className="absolute left-[71.4%] -translate-x-1/2">130%</span>
                        <span className="absolute right-0">150%</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        Meta de geração:{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {formatNumber(
                            Math.round(
                              result.effectiveAvgConsumptionKwh *
                                (formState.oversizeTargetPct / 100),
                            ),
                            0,
                          )}{' '}
                          kWh/mês
                        </strong>
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                      {MONTH_LABELS.map((month, idx) => (
                        <div key={month}>
                          <label
                            htmlFor={`month-kwh-${idx}`}
                            className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                          >
                            {month} (kWh)
                          </label>
                          <input
                            id={`month-kwh-${idx}`}
                            type="number"
                            min="0"
                            step="10"
                            placeholder="0"
                            value={
                              formState.monthlyHistoryKwh[idx] > 0
                                ? formState.monthlyHistoryKwh[idx]
                                : ''
                            }
                            onChange={(e) => handleMonthHistoryChange(idx, e.target.value)}
                            className="w-full h-9 px-2 text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:border-orange-600"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <div className="flex flex-wrap items-center gap-4 tabular-nums">
                        <span className="text-slate-600 dark:text-slate-400">
                          Média mensal:{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {formatNumber(result.effectiveAvgConsumptionKwh, 0)} kWh/mês
                          </strong>
                        </span>
                        <span className="text-slate-600 dark:text-slate-400">
                          Total anual:{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {formatNumber(annualHistoryTotal, 0)} kWh/ano
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <label
                          htmlFor="oversize-hist"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
                        >
                          Sobredimensionamento ({formState.oversizeTargetPct}%)
                        </label>
                        <input
                          id="oversize-hist"
                          type="range"
                          min="80"
                          max="150"
                          step="5"
                          value={formState.oversizeTargetPct}
                          onChange={(e) =>
                            onChange((prev) => ({
                              ...prev,
                              oversizeTargetPct: Number(e.target.value),
                            }))
                          }
                          className="w-28 accent-orange-700"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {formState.sizingMode === 'bill' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="monthly-bill"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Valor médio da conta de luz (R$/mês)
                  </label>
                  <input
                    id="monthly-bill"
                    type="number"
                    min="0"
                    step="10"
                    placeholder="Ex.: 720"
                    value={formState.monthlyBillR > 0 ? formState.monthlyBillR : ''}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        monthlyBillR: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full h-11 px-3.5 text-base font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal rounded-md focus:outline-none focus:border-orange-600"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                    Consumo estimado: {formatNumber(result.effectiveAvgConsumptionKwh, 0)} kWh/mês
                    (descontando CIP de {formatBRL(formState.financial.cipMonthly, 2)})
                  </p>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="oversize-bill"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Sobredimensionamento
                    </label>
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      {formState.oversizeTargetPct}%
                    </span>
                  </div>
                  <input
                    id="oversize-bill"
                    type="range"
                    min="80"
                    max="150"
                    step="5"
                    value={formState.oversizeTargetPct}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        oversizeTargetPct: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-orange-700 mt-2.5"
                  />
                  <div className="relative h-4 text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums select-none">
                    <span className="absolute left-0">80%</span>
                    <span
                      className={`absolute left-[28.6%] -translate-x-1/2 whitespace-nowrap ${
                        formState.oversizeTargetPct === 100
                          ? 'font-semibold text-orange-700 dark:text-orange-400'
                          : ''
                      }`}
                    >
                      100% (padrão)
                    </span>
                    <span className="absolute left-[71.4%] -translate-x-1/2">130%</span>
                    <span className="absolute right-0">150%</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    Meta de geração:{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {formatNumber(
                        Math.round(
                          result.effectiveAvgConsumptionKwh *
                            (formState.oversizeTargetPct / 100),
                        ),
                        0,
                      )}{' '}
                      kWh/mês
                    </strong>
                  </p>
                </div>
              </div>
            )}

            {formState.sizingMode === 'power' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="target-kwp"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Potência desejada do sistema (kWp)
                  </label>
                  <input
                    id="target-kwp"
                    type="number"
                    min="0"
                    max="500"
                    step="0.5"
                    placeholder="Ex.: 6.4"
                    value={formState.targetPowerKwp > 0 ? formState.targetPowerKwp : ''}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        targetPowerKwp: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full h-11 px-3.5 text-base font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal rounded-md focus:outline-none focus:border-orange-600"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                    Potência ajustada para módulos inteiros:{' '}
                    {formatNumber(result.installedPowerKwp, 2)} kWp ({result.moduleCount} módulos)
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="ref-consumption-p"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Consumo de referência (kWh/mês)
                  </label>
                  <input
                    id="ref-consumption-p"
                    type="number"
                    min="0"
                    step="10"
                    placeholder="Ex.: 750"
                    value={formState.avgConsumptionKwh > 0 ? formState.avgConsumptionKwh : ''}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        avgConsumptionKwh: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className={`${inputBase} h-11 tabular-nums`}
                  />
                </div>
              </div>
            )}

            {formState.sizingMode === 'modules' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="manual-modules"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Quantidade manual de módulos ({selectedModule.power_wp ?? 585} Wp)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          manualModuleCount: Math.max(0, prev.manualModuleCount - 1),
                        }))
                      }
                      aria-label="Diminuir módulos"
                      className="h-11 w-11 flex items-center justify-center border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-base"
                    >
                      -
                    </button>
                    <input
                      id="manual-modules"
                      type="number"
                      min="0"
                      max="1000"
                      placeholder="0"
                      value={formState.manualModuleCount > 0 ? formState.manualModuleCount : ''}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          manualModuleCount: Math.max(0, Math.round(Number(e.target.value) || 0)),
                        }))
                      }
                      className="flex-1 h-11 px-3.5 text-center text-base font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal rounded-md focus:outline-none focus:border-orange-600"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          manualModuleCount: prev.manualModuleCount + 1,
                        }))
                      }
                      aria-label="Aumentar módulos"
                      className="h-11 w-11 flex items-center justify-center border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-base"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="ref-consumption-m"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Consumo de referência (kWh/mês)
                  </label>
                  <input
                    id="ref-consumption-m"
                    type="number"
                    min="0"
                    step="10"
                    placeholder="Ex.: 750"
                    value={formState.avgConsumptionKwh > 0 ? formState.avgConsumptionKwh : ''}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        avgConsumptionKwh: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className={`${inputBase} h-11 tabular-nums`}
                  />
                </div>
              </div>
            )}

            {/* Padrão de Entrada: Fase e Tensão da Rede */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-7">
                  <label
                    htmlFor="grid-voltage-select"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                  >
                    Fase e tensão da rede <span className="text-red-600 dark:text-red-400">*</span>
                  </label>
                  <select
                    id="grid-voltage-select"
                    value={selectedGridOption.id}
                    onChange={(e) => {
                      const nextId = e.target.value as GridVoltageOptionId;
                      const opt = GRID_VOLTAGE_OPTIONS.find((item) => item.id === nextId);
                      if (!opt) return;
                      onChange((prev) => ({
                        ...prev,
                        gridVoltage: opt.id,
                        connectionPhase: opt.phase,
                      }));
                    }}
                    className={inputBase}
                  >
                    {GRID_VOLTAGE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-5 flex flex-col justify-center sm:h-8 text-xs text-slate-600 dark:text-slate-400">
                  <div className="flex items-center justify-between sm:justify-start sm:gap-2">
                    <span>Custo de disponibilidade:</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      mín. {selectedGridOption.minKwh} kWh
                    </span>
                  </div>
                  <div className="flex items-center justify-between sm:justify-start sm:gap-2 mt-0.5">
                    <span>Tensão CA do inversor:</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                      {selectedGridOption.preferredInverterVoltage}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </fieldset>

      {/* Coluna Direita: Condições do Telhado (PR) + Gráfico Mensal */}
      <div className="lg:col-span-5 space-y-3.5">
        {/* Bloco 3: Condições do Telhado e PR */}
        <fieldset disabled={readOnly} className="min-w-0 border-0 p-0 m-0">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                3. Condições do telhado e eficiência (PR)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                PR efetivo{' '}
                <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  {formatNumber(result.effectivePr * 100, 1)}%
                </span>{' '}
                · Produtividade{' '}
                <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  {formatNumber(result.specificYieldMonthly, 1)} kWh/kWp/mês
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  orientation: 'norte',
                  roofTiltDeg: undefined,
                  shadingLevel: 'nenhum',
                  performanceRatioPct: 78.5,
                  performanceRatioCustomized: false,
                }))
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Padrão técnico
            </button>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="roof-type"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                >
                  Tipo de telhado ou estrutura
                </label>
                <select
                  id="roof-type"
                  value={formState.roofType}
                  onChange={(e) =>
                    onChange((prev) => ({ ...prev, roofType: e.target.value as RoofTypeId }))
                  }
                  className={inputBase}
                >
                  {ROOF_TYPES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="orientation-select"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                >
                  Orientação azimutal dos módulos
                </label>
                <select
                  id="orientation-select"
                  value={formState.orientation}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      orientation: e.target.value as OrientationId,
                    }))
                  }
                  className={inputBase}
                >
                  {ORIENTATIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label} ({o.azimuthRange} · {Math.round(o.yieldFactor * 100)}%)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Inclinação do telhado (°) e Sombreamento */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="roof-tilt-deg"
                    className="text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Inclinação do telhado (°)
                  </label>
                  {formState.roofTiltDeg !== undefined &&
                    result.appliedTiltDeg !== result.idealTiltDeg && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange((prev) => ({ ...prev, roofTiltDeg: undefined }))
                        }
                        className="text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap"
                      >
                        Usar ideal ({result.idealTiltDeg}°)
                      </button>
                    )}
                </div>
                <div className="relative">
                  <input
                    id="roof-tilt-deg"
                    type="number"
                    min="0"
                    max="60"
                    step="1"
                    value={result.appliedTiltDeg}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        onChange((prev) => ({ ...prev, roofTiltDeg: 0 }));
                        return;
                      }
                      const clamped = Math.min(60, Math.max(0, Number(raw) || 0));
                      onChange((prev) => ({ ...prev, roofTiltDeg: clamped }));
                    }}
                    className={`${inputBase} pr-8 tabular-nums`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                    °
                  </span>
                </div>
                <p
                  className={`text-[11px] mt-1.5 tabular-nums ${
                    result.appliedTiltDeg < 10
                      ? 'text-amber-700 dark:text-amber-400'
                      : result.appliedTiltDeg === result.idealTiltDeg
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {result.appliedTiltDeg === result.idealTiltDeg
                    ? `Ideal para ${selectedCity.city} (${result.idealTiltDeg}°) · 100%`
                    : result.appliedTiltDeg < 10
                      ? `Impacto ${formatNumber((result.tiltYieldFactor - 1) * 100, 1)}% (perda extra por sujidade < 10°; ideal: ${result.idealTiltDeg}°)`
                      : `Impacto ${formatNumber((result.tiltYieldFactor - 1) * 100, 1)}% · Ideal local: ${result.idealTiltDeg}°`}
                </p>
              </div>

              <div>
                <label
                  htmlFor="shading-select"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
                >
                  Sombreamento
                </label>
                <select
                  id="shading-select"
                  value={activeShading.id}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      shadingLevel: e.target.value as ShadingLevel,
                    }))
                  }
                  className={inputBase}
                >
                  {SHADING_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.lossPct === 0
                        ? `${opt.label} (sem perda)`
                        : `${opt.label} (-${opt.lossPct}%)`}
                    </option>
                  ))}
                </select>
                <p
                  className={`text-[11px] mt-1.5 ${
                    activeShading.id === 'alto' || activeShading.id === 'medio'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {activeShading.description}
                </p>
              </div>
            </div>

            {/* Desempenho base (PR %) e Fator de Geração */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="pr-base-pct"
                    className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Desempenho base do sistema (PR)
                  </label>
                  {Math.abs(formState.performanceRatioPct - 78.5) > 0.05 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          performanceRatioPct: 78.5,
                          performanceRatioCustomized: false,
                        }))
                      }
                      className="text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap"
                    >
                      Usar 78,5%
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="pr-base-pct"
                    type="number"
                    min="55"
                    max="95"
                    step="0.5"
                    value={formState.performanceRatioPct}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') return;
                      const parsed = Number(raw);
                      if (!Number.isFinite(parsed)) return;
                      onChange((prev) => ({
                        ...prev,
                        performanceRatioPct: Math.min(100, Math.max(0, parsed)),
                        performanceRatioCustomized: true,
                      }));
                    }}
                    onBlur={() => {
                      onChange((prev) => {
                        const clamped = Math.min(
                          95,
                          Math.max(55, prev.performanceRatioPct || 78.5),
                        );
                        return {
                          ...prev,
                          performanceRatioPct: clamped,
                          performanceRatioCustomized: Math.abs(clamped - 78.5) > 0.001,
                        };
                      });
                    }}
                    className={`${inputBase} pr-8 tabular-nums`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                    %
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Padrão técnico: 78,5% (já inclui perdas térmicas, cabos e inversor).
                </p>
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-3 py-2 flex flex-col justify-center">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Fator de geração resultante
                </span>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatNumber(result.specificYieldMonthly, 2)}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    kWh/kWp/mês
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  PR efetivo: {formatNumber(result.effectivePr * 100, 1)}% ·{' '}
                  {formatNumber(result.specificYieldAnnual, 0)} kWh/kWp/ano
                </span>
              </div>
            </div>

            {(activeShading.id === 'medio' || activeShading.id === 'alto') && !isMicro && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-md px-3 py-2">
                Com sombreamento {activeShading.label.toLowerCase()}, considere selecionar{' '}
                <strong>Microinversor</strong> na aba Equipamentos para minimizar perdas nos módulos sombreados.
              </p>
            )}
          </div>
        </section>

        {/* Resumo do Dimensionamento Estimado */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Resumo prévio do dimensionamento
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                O gráfico de geração mensal e a seleção do kit ficam na aba Equipamentos
              </p>
            </div>
            <button
              type="button"
              disabled={!canAdvanceToEquipment}
              onClick={() => {
                if (canAdvanceToEquipment) onNavigateTab('equipamentos');
              }}
              title={
                !canAdvanceToEquipment
                  ? `Preencha os dados do cliente (${missingClientGateFields.join(', ')}) para liberar Equipamentos`
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                canAdvanceToEquipment
                  ? 'text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300'
                  : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
              }`}
            >
              {!canAdvanceToEquipment && <Lock className="w-3 h-3" />}
              {canAdvanceToEquipment
                ? 'Ver equipamentos e gráfico'
                : 'Preencha o cliente para avançar'}
            </button>
          </div>
          <div className="p-3.5 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Consumo médio considerado</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                {formatNumber(result.effectiveAvgConsumptionKwh, 0)} kWh/mês
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Potência ideal calculada</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                {formatNumber(result.requiredPowerKwp, 2)} kWp
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Potência do kit ({result.moduleCount} módulos)</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatNumber(result.installedPowerKwp, 2)} kWp
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Geração média estimada</span>
              <span className="font-semibold text-orange-700 dark:text-orange-400 tabular-nums">
                {formatNumber(result.estimatedMonthlyGenKwh, 0)} kWh/mês
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Cobertura anual do consumo</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatNumber(result.coveragePct, 0)}%
              </span>
            </div>
            <div className="flex justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Fator de geração (produtividade)</span>
              <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                {formatNumber(result.specificYieldMonthly, 2)} kWh/kWp/mês ({formatNumber(result.specificYieldAnnual, 0)}/ano)
              </span>
            </div>
          </div>
        </section>
        </fieldset>

        {/* Bloco 4: Anexos (conta de energia, fotos) e Observações internas */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                4. Anexos e observações
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {readOnly
                  ? 'Documentos anexados e observações internas registradas no orçamento'
                  : 'Anexe a conta de energia, fotos do local e registre anotações internas do atendimento'}
              </p>
            </div>
            {(formState.attachments?.length ?? 0) > 0 && (
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                {formState.attachments?.length}{' '}
                {formState.attachments?.length === 1 ? 'arquivo' : 'arquivos'}
              </span>
            )}
          </div>

          <div className="p-3.5 space-y-2.5">
            {/* Upload de arquivos */}
            <div className="space-y-2.5">
              {!readOnly && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Tipo do anexo"
                      value={attachmentCategory}
                      onChange={(e) =>
                        setAttachmentCategory(e.target.value as QuoteAttachmentCategory)
                      }
                      className="flex-1 min-w-[165px] h-9 px-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-600"
                    >
                      {ATTACHMENT_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,image/*"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Anexar arquivo
                    </button>
                  </div>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleFilesSelected(e.dataTransfer.files);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className="cursor-pointer border border-dashed border-slate-300 dark:border-slate-700 hover:border-orange-500 dark:hover:border-orange-500 bg-slate-50/70 dark:bg-slate-950/60 rounded-md px-3.5 py-3 text-center transition-colors"
                  >
                    <p className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      Arraste PDF ou fotos aqui, ou clique para selecionar (até 4 MB por arquivo)
                    </p>
                  </div>

                  {attachmentError && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {attachmentError}
                    </p>
                  )}
                </>
              )}

              {readOnly && (formState.attachments?.length ?? 0) === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nenhum anexo registrado neste orçamento.
                </p>
              )}

              {(formState.attachments?.length ?? 0) > 0 && (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                  {(formState.attachments ?? []).map((att) => {
                    const isImage = att.mimeType.startsWith('image/');
                    return (
                      <li
                        key={att.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2.5 bg-white dark:bg-slate-950/60"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isImage ? (
                            <ImageIcon className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                          ) : (
                            <FileText className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {att.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {getAttachmentCategoryLabel(att.category)} ·{' '}
                              {formatFileSize(att.sizeBytes)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewAttachment(att)}
                            title="Visualizar anexo"
                            aria-label={`Visualizar ${att.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <a
                            href={att.dataUrl}
                            download={att.name}
                            title="Baixar anexo"
                            aria-label={`Baixar ${att.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => handleRemoveAttachment(att.id)}
                              title="Remover anexo"
                              aria-label={`Remover ${att.name}`}
                              className="p-1.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Observações internas */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <label
                htmlFor="internal-notes"
                className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-0.5"
              >
                Observações internas (uso da equipe)
              </label>
              <textarea
                id="internal-notes"
                rows={3}
                disabled={readOnly}
                value={formState.internalNotes ?? ''}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, internalNotes: e.target.value }))
                }
                placeholder={
                  readOnly
                    ? 'Nenhuma observação interna registrada.'
                    : 'Ex.: cliente planeja instalar ar-condicionado no verão, acesso ao telhado pelo fundo, padrão antigo precisa vistoria...'
                }
                className="w-full p-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 disabled:text-slate-600 dark:disabled:text-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600 dark:focus:border-orange-500"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Fica salvo no orçamento para consulta interna e não aparece na proposta enviada ao cliente.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Modal leve para pré-visualizar anexo sem abrir nova janela */}
      {previewAttachment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Visualização do anexo ${previewAttachment.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewAttachment(null);
          }}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {previewAttachment.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {getAttachmentCategoryLabel(previewAttachment.category)} ·{' '}
                  {formatFileSize(previewAttachment.sizeBytes)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewAttachment.dataUrl}
                  download={previewAttachment.name}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Baixar
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  aria-label="Fechar pré-visualização"
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center min-h-[360px]">
              {previewAttachment.mimeType.startsWith('image/') ? (
                <img
                  src={previewAttachment.dataUrl}
                  alt={previewAttachment.name}
                  className="max-w-full max-h-[72vh] object-contain rounded"
                />
              ) : previewAttachment.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewAttachment.dataUrl}
                  title={previewAttachment.name}
                  className="w-full h-[72vh] rounded border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : (
                <div className="text-center space-y-3 py-10">
                  <FileText className="w-10 h-10 text-slate-400 mx-auto" />
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Pré-visualização não disponível para este tipo de arquivo.
                  </p>
                  <a
                    href={previewAttachment.dataUrl}
                    download={previewAttachment.name}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 rounded-md"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar arquivo
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
