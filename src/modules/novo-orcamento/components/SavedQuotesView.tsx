import { Copy, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BRAZIL_CITIES } from '../data/solarReference';
import { OrnerBudgetStatus, OrnerOrcamento } from '../types';
import { formatBRL, formatNumber } from '../utils/solarEngine';

interface SavedQuotesViewProps {
  quotes: OrnerOrcamento[];
  activeQuoteId: string;
  onSelectQuote: (quote: OrnerOrcamento) => void;
  onCreateNew: () => void;
  onDuplicateQuote: (quote: OrnerOrcamento) => void;
  onDeleteQuote: (id: string) => void;
  onUpdateStatus: (id: string, status: OrnerBudgetStatus) => void;
}

const ORNER_STATUSES: OrnerBudgetStatus[] = [
  'Em Aberto',
  'Aprovado',
  'Finalizado',
  'Parado',
  'Perdido',
];

const STATUS_FILTERS: ('Todos' | OrnerBudgetStatus)[] = ['Todos', ...ORNER_STATUSES];

export function SavedQuotesView({
  quotes,
  activeQuoteId,
  onSelectQuote,
  onCreateNew,
  onDuplicateQuote,
  onDeleteQuote,
  onUpdateStatus,
}: SavedQuotesViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Todos' | OrnerBudgetStatus>('Todos');

  const filtered = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return quotes.filter((q) => {
      const city = BRAZIL_CITIES.find((c) => c.id === q.formState?.cityId);
      const cityLabel = city ? `${city.city}/${city.state}` : '';
      const clientName = q.formState?.client?.name ?? '';
      const matchesStatus = statusFilter === 'Todos' || q.status === statusFilter;
      const matchesQuery =
        !query ||
        clientName.toLowerCase().includes(query) ||
        (q.code ?? q.id).toLowerCase().includes(query) ||
        cityLabel.toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [quotes, searchTerm, statusFilter]);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Carteira de orçamentos salvos
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {quotes.length}{' '}
            {quotes.length === 1 ? 'orçamento na coleção orcamentos' : 'orçamentos na coleção orcamentos'}
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Novo orçamento
        </button>
      </div>

      {/* Busca e filtro */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por cliente, código ou cidade..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:border-orange-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md overflow-x-auto">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {st}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Nenhum orçamento encontrado
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Ajuste os filtros de busca ou crie um novo orçamento fotovoltaico.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-orange-700 hover:bg-slate-800 dark:hover:bg-orange-800 rounded-md transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Criar novo orçamento
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Proposta e cliente</th>
                <th className="py-2.5 px-3">Cidade</th>
                <th className="py-2.5 px-3 text-right">Potência</th>
                <th className="py-2.5 px-3 text-right">Geração/mês</th>
                <th className="py-2.5 px-3 text-right">Valor total</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.map((quote) => {
                const isCurrent = quote.id === activeQuoteId;
                const city = BRAZIL_CITIES.find((c) => c.id === quote.formState?.cityId);
                const cityLabel = city ? `${city.city}/${city.state}` : '—';
                const kwp = quote.calculated?.installedPowerKwp ?? 0;
                const genMonthly = quote.calculated?.estimatedMonthlyGenKwh ?? 0;
                const total =
                  quote.custos_estimados?.valor_venda_final ??
                  quote.calculated?.finalPrice ??
                  0;

                return (
                  <tr
                    key={quote.id}
                    className={`transition-colors ${
                      isCurrent
                        ? 'bg-orange-50/50 dark:bg-orange-950/25'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onSelectQuote(quote)}
                        className="text-left group"
                      >
                        <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-orange-700 dark:group-hover:text-orange-400 transition-colors">
                          {quote.formState?.client?.name || 'Sem nome'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {quote.code} · {quote.formState?.client?.segment ?? 'Residencial'}
                          {quote.owner_name ? ` · ${quote.owner_name}` : ''}
                          {isCurrent ? ' · Em edição' : ''}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {cityLabel}
                    </td>
                    <td className="py-3 px-3 text-right text-xs sm:text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatNumber(kwp, 2)} kWp
                    </td>
                    <td className="py-3 px-3 text-right text-xs sm:text-sm tabular-nums text-orange-700 dark:text-orange-400 whitespace-nowrap">
                      {formatNumber(genMonthly, 0)} kWh
                    </td>
                    <td className="py-3 px-3 text-right text-xs sm:text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatBRL(total, 2)}
                    </td>
                    <td className="py-3 px-3">
                      <select
                        aria-label={`Status da proposta ${quote.code}`}
                        value={quote.status}
                        onChange={(e) =>
                          onUpdateStatus(quote.id, e.target.value as OrnerBudgetStatus)
                        }
                        className="h-8 px-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 focus:outline-none focus:border-orange-600"
                      >
                        {ORNER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectQuote(quote)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors"
                        >
                          Abrir
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateQuote(quote)}
                          title="Duplicar orçamento"
                          aria-label={`Duplicar ${quote.code}`}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteQuote(quote.id)}
                          title="Excluir orçamento"
                          aria-label={`Excluir ${quote.code}`}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
