import { CheckCircle2, ExternalLink, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CatalogSyncHistoryEntry, CatalogSyncItemSnapshot } from '../types';
import { formatBRL, formatNumber } from '../utils/solarEngine';

interface CatalogSyncDetailsModalProps {
  entry: CatalogSyncHistoryEntry | null;
  onClose: () => void;
}

type ActionFilter = 'all' | 'added' | 'updated';
type CategoryFilter = 'all' | 'modulo' | 'string' | 'micro' | 'hibrido';

function getItemCategoryKey(item: CatalogSyncItemSnapshot): Exclude<CategoryFilter, 'all'> {
  if (item.category === 'modulo') return 'modulo';
  if (item.inverter_type === 'Microinversor') return 'micro';
  if (item.inverter_type === 'Híbrido') return 'hibrido';
  return 'string';
}

function getItemCategoryLabel(item: CatalogSyncItemSnapshot): string {
  if (item.category === 'modulo') return 'Placa';
  if (item.inverter_type === 'Microinversor') return 'Microinversor';
  if (item.inverter_type === 'Híbrido') return 'Inversor híbrido';
  return 'Inversor string';
}

function formatSyncDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CatalogSyncDetailsModal({
  entry,
  onClose,
}: CatalogSyncDetailsModalProps) {
  const [actionFilter, setActionFilter] = useState<ActionFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!entry) return;
    setActionFilter('all');
    setCategoryFilter('all');
    setSearchQuery('');
  }, [entry?.id]);

  useEffect(() => {
    if (!entry) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [entry, onClose]);

  const filteredItems = useMemo(() => {
    if (!entry) return [];
    const q = searchQuery.trim().toLowerCase();
    return entry.items.filter((item) => {
      if (actionFilter !== 'all' && item.action !== actionFilter) return false;
      if (categoryFilter !== 'all' && getItemCategoryKey(item) !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.brand,
        item.model,
        getItemCategoryLabel(item),
        item.technology ?? '',
        ...(item.distributors ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entry, actionFilter, categoryFilter, searchQuery]);

  if (!entry) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-sync-details-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3
              id="catalog-sync-details-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Detalhes da atualização do catálogo
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="tabular-nums">{formatSyncDateTime(entry.syncedAt)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {entry.scope === 'all'
                  ? 'Todas as marcas'
                  : entry.scope === 'specific'
                    ? `Modelo: ${entry.specificQuery || 'Busca específica'}`
                    : 'Marcas selecionadas'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Salvo automaticamente no banco de dados
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Faixa de resumo */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Novos registros adicionados
            </div>
            <div
              className={`text-lg font-semibold tabular-nums mt-0.5 ${
                entry.addedCount > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              {entry.addedCount > 0 ? `+${entry.addedCount}` : '0'}
            </div>
          </div>
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Modelos existentes atualizados
            </div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {entry.updatedCount}
            </div>
          </div>
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Total sincronizado ({entry.totalCount})
            </div>
            <div className="text-xs tabular-nums text-slate-700 dark:text-slate-300 mt-1.5">
              Placas: <strong>{entry.modulesCount}</strong> · String:{' '}
              <strong>{entry.stringInvertersCount}</strong> · Micro:{' '}
              <strong>{entry.microInvertersCount}</strong> · Híbridos:{' '}
              <strong>{entry.hybridInvertersCount}</strong>
            </div>
          </div>
        </div>

        {/* Filtros */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-md gap-0.5">
            <button
              type="button"
              onClick={() => setActionFilter('all')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap tabular-nums ${
                actionFilter === 'all'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Todos ({entry.items.length})
            </button>
            <button
              type="button"
              onClick={() => setActionFilter('added')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap tabular-nums ${
                actionFilter === 'added'
                  ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Adicionados ({entry.addedCount})
            </button>
            <button
              type="button"
              onClick={() => setActionFilter('updated')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap tabular-nums ${
                actionFilter === 'updated'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Atualizados ({entry.updatedCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
              aria-label="Filtrar por categoria"
              className="h-8 px-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 focus:outline-none focus:border-orange-600"
            >
              <option value="all">Todas as categorias</option>
              <option value="modulo">Placas ({entry.modulesCount})</option>
              <option value="string">Inversores string ({entry.stringInvertersCount})</option>
              <option value="micro">Microinversores ({entry.microInvertersCount})</option>
              <option value="hibrido">
                Inversores híbridos ({entry.hybridInvertersCount})
              </option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar marca, modelo..."
                className="h-8 pl-8 pr-3 w-52 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-orange-600"
              />
            </div>
          </div>
        </div>

        {/* Lista detalhada */}
        <div className="flex-1 overflow-y-auto overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 px-5">Status</th>
                <th className="py-2.5 px-3">Categoria</th>
                <th className="py-2.5 px-3">Marca e modelo</th>
                <th className="py-2.5 px-3">Especificações</th>
                <th className="py-2.5 px-3">Distribuidores BR</th>
                <th className="py-2.5 px-5 text-right">Custo ref.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-10 px-5 text-center text-slate-500 dark:text-slate-400"
                  >
                    {entry.items.length === 0
                      ? 'Nenhum equipamento foi retornado nesta atualização.'
                      : 'Nenhum equipamento corresponde aos filtros aplicados.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isAdded = item.action === 'added';
                  const specsText =
                    item.category === 'modulo'
                      ? `${item.power_wp ?? 585} Wp · ${formatNumber(item.efficiency ?? 22.4, 2)}%`
                      : `${formatNumber(item.nominal_power_kw ?? 5, 2)} kW · ${item.mppt_count ?? 2} ${
                          item.inverter_type === 'Microinversor' ? 'ent.' : 'MPPTs'
                        } · ${formatNumber(item.inverter_efficiency_pct ?? 98, 1)}%`;

                  const secondaryMeta =
                    item.category === 'modulo'
                      ? item.technology ?? 'Monocristalino'
                      : `${item.phase === 'trifasico' ? 'Trifásico' : 'Monofásico'} · ${
                          item.voltage ?? '220V'
                        }`;

                  return (
                    <tr
                      key={`${item.id}-${item.action}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 px-5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border ${
                            isAdded
                              ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {isAdded ? 'Novo' : 'Atualizado'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {getItemCategoryLabel(item)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.brand} {item.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {secondaryMeta}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {specsText}
                      </td>
                      <td
                        className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-[200px] truncate"
                        title={(item.distributors ?? []).join(', ')}
                      >
                        {item.distributors && item.distributors.length > 0
                          ? item.distributors.join(', ')
                          : '—'}
                      </td>
                      <td className="py-2.5 px-5 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {typeof item.unit_cost === 'number' && item.unit_cost > 0
                          ? formatBRL(item.unit_cost, 0)
                          : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
            {entry.sources.length > 0 ? (
              <>
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Fontes:
                </span>
                {entry.sources.slice(0, 4).map((src) => (
                  <a
                    key={src.uri}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-orange-700 dark:hover:text-orange-400 underline underline-offset-2 truncate max-w-[190px]"
                  >
                    <span className="truncate">{src.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </>
            ) : (
              <span>
                Exibindo <strong className="tabular-nums">{filteredItems.length}</strong> de{' '}
                <strong className="tabular-nums">{entry.items.length}</strong> registros
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
