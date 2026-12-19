import {
  AlertTriangle,
  Check,
  FileUp,
  Layers,
  Loader2,
  Paperclip,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  CatalogSyncRequestOptions,
  CatalogSyncScope,
  CatalogSyncSpecificCategory,
} from '../types';
import {
  ACCEPTED_DATASHEET_MIME_TYPES,
  MAX_DATASHEET_READ_BYTES,
  formatFileSize,
} from '../utils/moduleDatasheet';

interface ScopeCounts {
  modules: number;
  inverters: number;
  micros: number;
  batteries?: number;
  distributors: number;
}

interface CatalogSyncScopeModalProps {
  open: boolean;
  dirty: boolean;
  selectedCounts: ScopeCounts;
  allCounts: ScopeCounts;
  analyzingDatasheet?: boolean;
  datasheetError?: string | null;
  onConfirm: (options: CatalogSyncRequestOptions) => void;
  onConfirmDatasheet?: (params: {
    file: File;
    category: CatalogSyncSpecificCategory;
    modelHint: string;
  }) => Promise<void> | void;
  onClose: () => void;
}

export function CatalogSyncScopeModal({
  open,
  dirty,
  selectedCounts,
  allCounts,
  analyzingDatasheet = false,
  datasheetError = null,
  onConfirm,
  onConfirmDatasheet,
  onClose,
}: CatalogSyncScopeModalProps) {
  const hasSelectedBrands =
    selectedCounts.modules + selectedCounts.inverters + selectedCounts.micros > 0;
  const [scope, setScope] = useState<CatalogSyncScope>(
    hasSelectedBrands ? 'selected' : 'all',
  );
  const [specificQuery, setSpecificQuery] = useState('');
  const [specificCategory, setSpecificCategory] =
    useState<CatalogSyncSpecificCategory>('auto');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [localFileError, setLocalFileError] = useState<string | null>(null);
  const specificInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setScope(hasSelectedBrands ? 'selected' : 'all');
    setSpecificQuery('');
    setSpecificCategory('auto');
    setAttachedFile(null);
    setLocalFileError(null);
  }, [open, hasSelectedBrands]);

  useEffect(() => {
    if (open && scope === 'specific') {
      window.setTimeout(() => specificInputRef.current?.focus(), 40);
    }
  }, [open, scope]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !analyzingDatasheet) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, analyzingDatasheet, onClose]);

  if (!open) return null;

  const trimmedQuery = specificQuery.trim();
  const hasDatasheet = Boolean(attachedFile && onConfirmDatasheet);
  const canSubmit =
    !analyzingDatasheet &&
    (scope !== 'specific' || hasDatasheet || trimmedQuery.length >= 2);
  const activeDatasheetError = localFileError || datasheetError;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const rawMime = (file.type || '').toLowerCase();
    const inferredMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : rawMime ||
          (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');

    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setLocalFileError(
        'Formato não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      );
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setLocalFileError(
        'Arquivo excede o limite de 10 MB para leitura automática do datasheet.',
      );
      return;
    }

    setLocalFileError(null);
    setAttachedFile(file);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (scope === 'specific') {
      if (attachedFile && onConfirmDatasheet) {
        void onConfirmDatasheet({
          file: attachedFile,
          category: specificCategory,
          modelHint: trimmedQuery,
        });
        return;
      }
      onConfirm({
        scope: 'specific',
        specificQuery: trimmedQuery,
        specificCategory,
      });
      return;
    }
    onConfirm({ scope });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-sync-scope-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !analyzingDatasheet) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div>
            <h3
              id="catalog-sync-scope-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Como deseja atualizar o catálogo?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {dirty
                ? 'Suas alterações de marcas serão salvas antes da atualização.'
                : 'Escolha atualizar as marcas padrão, toda a base ou buscar um modelo específico.'}
            </p>
          </div>
          <button
            type="button"
            disabled={analyzingDatasheet}
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40 rounded-md transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto">
          {/* Opção 1: Somente marcas selecionadas */}
          <button
            type="button"
            disabled={!hasSelectedBrands || analyzingDatasheet}
            onClick={() => setScope('selected')}
            className={`w-full text-left p-3.5 rounded-lg border transition-colors flex items-start gap-3 disabled:opacity-50 disabled:cursor-not-allowed ${
              scope === 'selected'
                ? 'border-orange-600 dark:border-orange-500 bg-orange-50/60 dark:bg-orange-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <span
              className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                scope === 'selected'
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            >
              {scope === 'selected' && <Check className="w-2.5 h-2.5" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400" />
                  Somente marcas selecionadas
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Mais rápido
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Busca e atualiza apenas as marcas marcadas como padrão, descartando qualquer
                fabricante fora da sua seleção.
              </p>
              <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400 mt-1.5">
                {hasSelectedBrands
                  ? `${selectedCounts.modules} placas · ${selectedCounts.inverters} inversores · ${selectedCounts.micros} microinversores${typeof selectedCounts.batteries === 'number' ? ` · ${selectedCounts.batteries} baterias` : ''} · ${selectedCounts.distributors} distribuidores`
                  : 'Nenhuma marca selecionada no momento.'}
              </p>
            </div>
          </button>

          {/* Opção 2: Todas as marcas do catálogo */}
          <button
            type="button"
            disabled={analyzingDatasheet}
            onClick={() => setScope('all')}
            className={`w-full text-left p-3.5 rounded-lg border transition-colors flex items-start gap-3 disabled:opacity-50 disabled:cursor-not-allowed ${
              scope === 'all'
                ? 'border-orange-600 dark:border-orange-500 bg-orange-50/60 dark:bg-orange-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <span
              className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                scope === 'all'
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            >
              {scope === 'all' && <Check className="w-2.5 h-2.5" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400" />
                  Todas as marcas do catálogo
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Base completa
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Atualiza tanto as marcas padrão quanto as demais listadas na tela e salva tudo no
                banco. No orçamento continuam aparecendo apenas as marcas marcadas.
              </p>
              <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400 mt-1.5">
                {allCounts.modules} placas · {allCounts.inverters} inversores ·{' '}
                {allCounts.micros} microinversores
                {typeof allCounts.batteries === 'number'
                  ? ` · ${allCounts.batteries} baterias`
                  : ''}{' '}
                · {allCounts.distributors} distribuidores
              </p>
            </div>
          </button>

          {/* Opção 3: Buscar modelo específico */}
          <div
            className={`rounded-lg border transition-colors ${
              scope === 'specific'
                ? 'border-orange-600 dark:border-orange-500 bg-orange-50/60 dark:bg-orange-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <button
              type="button"
              disabled={analyzingDatasheet}
              onClick={() => setScope('specific')}
              className="w-full text-left p-3.5 flex items-start gap-3 disabled:cursor-not-allowed"
            >
              <span
                className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                  scope === 'specific'
                    ? 'border-orange-600 bg-orange-600 text-white'
                    : 'border-slate-300 dark:border-slate-600'
                }`}
              >
                {scope === 'specific' && <Check className="w-2.5 h-2.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400" />
                    Buscar modelo específico
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Sob demanda
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Pesquisa a ficha técnica pelo nome digitado ou lê direto do datasheet anexado
                  para você selecionar quais modelos salvar.
                </p>
              </div>
            </button>

            {scope === 'specific' && (
              <div className="px-3.5 pb-3.5 pt-1 pl-10 space-y-2.5">
                <div>
                  <label
                    htmlFor="catalog-specific-query"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Marca e/ou modelo do equipamento
                    {hasDatasheet && (
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        {' '}
                        (opcional com datasheet)
                      </span>
                    )}
                  </label>
                  <input
                    ref={specificInputRef}
                    id="catalog-specific-query"
                    type="text"
                    disabled={analyzingDatasheet}
                    value={specificQuery}
                    onChange={(e) => setSpecificQuery(e.target.value)}
                    placeholder="Ex.: Jinko Tiger Neo 610W, Growatt MIN 6000TL-X, Hoymiles HMS-2000"
                    maxLength={120}
                    className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-orange-600 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="catalog-specific-category"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Categoria do equipamento
                  </label>
                  <select
                    id="catalog-specific-category"
                    disabled={analyzingDatasheet}
                    value={specificCategory}
                    onChange={(e) =>
                      setSpecificCategory(e.target.value as CatalogSyncSpecificCategory)
                    }
                    className="w-full h-9 px-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-600 disabled:opacity-60"
                  >
                    <option value="auto">Detectar automaticamente</option>
                    <option value="modulo">Placa fotovoltaica (módulo)</option>
                    <option value="string">Inversor string</option>
                    <option value="micro">Microinversor (MLPE)</option>
                    <option value="hibrido">Inversor híbrido</option>
                    <option value="bateria">Bateria (sistema híbrido)</option>
                  </select>
                </div>

                {onConfirmDatasheet && (
                  <div className="pt-0.5">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        Datasheet do equipamento (opcional)
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        PDF, JPG, PNG ou WEBP · até 10 MB
                      </span>
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    {attachedFile ? (
                      <div className="p-2.5 rounded-md border border-orange-300 dark:border-orange-800/70 bg-white dark:bg-slate-950 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <Paperclip className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {attachedFile.name}
                            </p>
                            <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {formatFileSize(attachedFile.size)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={analyzingDatasheet}
                            onClick={() => fileInputRef.current?.click()}
                            className="px-2 py-1 text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/50 rounded transition-colors disabled:opacity-50"
                          >
                            Trocar
                          </button>
                          <button
                            type="button"
                            disabled={analyzingDatasheet}
                            onClick={() => {
                              setAttachedFile(null);
                              setLocalFileError(null);
                            }}
                            aria-label="Remover datasheet anexado"
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded transition-colors disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={analyzingDatasheet}
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-orange-800 dark:text-orange-300 bg-white dark:bg-slate-950 border border-dashed border-orange-400 dark:border-orange-700 hover:bg-orange-50/70 dark:hover:bg-orange-950/40 rounded-md transition-colors disabled:opacity-50"
                      >
                        <FileUp className="w-3.5 h-3.5 shrink-0" />
                        Anexar datasheet (PDF ou imagem)
                      </button>
                    )}

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                      Se o datasheet tiver mais de um modelo ou potência, abriremos a lista para
                      você selecionar quais deseja salvar no catálogo.
                    </p>
                  </div>
                )}

                {activeDatasheetError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/90 dark:bg-red-950/40 flex items-start gap-2 text-[11px] text-red-900 dark:text-red-200"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{activeDatasheetError}</span>
                  </div>
                )}

                {!hasDatasheet && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Se a marca encontrada ainda não estiver marcada acima, o modelo fica salvo no
                    banco e pode ser habilitado para os orçamentos quando quiser.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={analyzingDatasheet}
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 rounded-md transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
          >
            {scope === 'specific' && hasDatasheet ? (
              analyzingDatasheet ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileUp className="w-3.5 h-3.5" />
              )
            ) : scope === 'specific' ? (
              <Search className="w-3.5 h-3.5" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {scope === 'specific' && hasDatasheet
              ? analyzingDatasheet
                ? 'Lendo datasheet...'
                : 'Ler datasheet e selecionar'
              : scope === 'specific'
                ? 'Buscar e salvar modelo'
                : scope === 'all'
                  ? 'Atualizar todas as marcas'
                  : 'Atualizar selecionadas'}
          </button>
        </div>
      </form>
    </div>
  );
}

