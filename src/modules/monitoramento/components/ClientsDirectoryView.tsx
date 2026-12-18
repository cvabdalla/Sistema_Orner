import { ArrowUpDown, Download, Info, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  BRAND_CATALOG,
  BRAND_ORDER,
  PlantStatus,
  SolarBrand,
  SolarPlant,
} from '../types/solar';
import {
  formatInt,
  formatNumber,
  formatShortDateTime,
} from '../utils/formatters';
import { BrandLabel, StatusIndicator } from './StatusIndicator';

type SortKey =
  | 'clientName'
  | 'installedKwp'
  | 'currentPowerKw'
  | 'todayEnergyKwh'
  | 'performanceRatio';

interface ClientsDirectoryViewProps {
  plants: SolarPlant[];
  onSelectPlant: (plant: SolarPlant) => void;
  onExportCsv: () => void;
}

export function ClientsDirectoryView({
  plants,
  onSelectPlant,
  onExportCsv,
}: ClientsDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState<SolarBrand | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<
    PlantStatus | 'all' | 'problem'
  >('all');
  const [sortKey, setSortKey] = useState<SortKey>('clientName');
  const [sortAsc, setSortAsc] = useState(true);

  const activeBrands = useMemo(
    () => BRAND_ORDER.filter((b) => plants.some((p) => p.brand === b)),
    [plants]
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'clientName');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plants
      .filter((p) => {
        if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
        if (statusFilter === 'problem' && p.status === 'online') return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'problem' &&
          p.status !== statusFilter
        ) {
          return false;
        }
        if (q) {
          const hay =
            `${p.clientName} ${p.plantName} ${p.city} ${p.state} ${p.serialNumber} ${p.dataloggerId} ${p.inverterModel}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortKey === 'clientName') {
          diff = a.clientName.localeCompare(b.clientName, 'pt-BR');
        } else {
          diff = a[sortKey] - b[sortKey];
        }
        return sortAsc ? diff : -diff;
      });
  }, [plants, search, brandFilter, statusFilter, sortKey, sortAsc]);

  const totals = useMemo(() => {
    return {
      kwp: filtered.reduce((s, p) => s + p.installedKwp, 0),
      kw: filtered.reduce((s, p) => s + p.currentPowerKw, 0),
      todayKwh: filtered.reduce((s, p) => s + p.todayEnergyKwh, 0),
      monthKwh: filtered.reduce((s, p) => s + p.monthEnergyKwh, 0),
    };
  }, [filtered]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por cliente, cidade, inversor ou serial..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
            />
          </div>

          <select
            aria-label="Filtrar por fabricante"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value as SolarBrand | 'all')}
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          >
            <option value="all">Todos os Sistemas</option>
            {activeBrands.map((b) => (
              <option key={b} value={b}>
                {BRAND_CATALOG[b].name} ({BRAND_CATALOG[b].portal})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por situação"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as PlantStatus | 'all' | 'problem')
            }
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          >
            <option value="all">Todas as Situações</option>
            <option value="problem">Com Problema (Offline + Alerta)</option>
            <option value="offline">Somente Offline</option>
            <option value="warning">Somente Alerta</option>
            <option value="online">Somente Operando</option>
          </select>
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Exportar CSV</span>
        </button>
      </div>

      {/* Main Consultation Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Exibindo{' '}
            <strong className="tabular-nums text-slate-900 dark:text-slate-100">
              {filtered.length}
            </strong>{' '}
            de{' '}
            <strong className="tabular-nums text-slate-900 dark:text-slate-100">
              {plants.length}
            </strong>{' '}
            usinas consultadas
          </span>
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span>Total filtro: {formatNumber(totals.kwp, 1)} kWp</span>
            <span>Agora: {formatNumber(totals.kw, 1)} kW</span>
            <span>Hoje: {formatInt(totals.todayKwh)} kWh</span>
            <span>Mês: {formatInt(totals.monthKwh)} kWh</span>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Nenhuma usina corresponde aos filtros aplicados
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Ajuste a busca ou os filtros de situação e fabricante acima.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/30">
                  <th className="py-2.5 px-6">
                    <button
                      type="button"
                      onClick={() => toggleSort('clientName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      <span>Cliente / Cidade</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4">Sistema</th>
                  <th className="py-2.5 px-4">Situação</th>
                  <th className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('installedKwp')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      <span>kWp</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('currentPowerKw')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      <span>Agora (kW)</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('todayEnergyKwh')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      <span>Hoje (kWh)</span>
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('performanceRatio')}
                      title="Desempenho até o horário da leitura: compara a geração de hoje com o esperado proporcional para o mês e a potência instalada (kWp)."
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      <span>Desempenho %</span>
                      <Info className="w-3 h-3 text-slate-400" aria-hidden="true" />
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-2.5 px-6 text-right">Última Leitura</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filtered.map((plant) => (
                  <tr
                    key={plant.id}
                    onClick={() => onSelectPlant(plant)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-6">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {plant.clientName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {plant.city}/{plant.state} · {plant.inverterModel}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <BrandLabel brand={plant.brand} />
                    </td>
                    <td className="py-3 px-4">
                      <StatusIndicator status={plant.status} />
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatNumber(plant.installedKwp, 1)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatNumber(plant.currentPowerKw, 1)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatNumber(plant.todayEnergyKwh, 1)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                      {plant.performanceRatio < 0 ? (
                        <span
                          className="text-slate-400 dark:text-slate-500 cursor-help"
                          title="Clique na usina para carregar a geração detalhada de hoje."
                        >
                          —
                        </span>
                      ) : (
                        <span
                          className={
                            plant.performanceRatio >= 85
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : plant.performanceRatio >= 60
                                ? 'text-amber-700 dark:text-amber-400 font-medium'
                                : 'text-red-700 dark:text-red-400 font-semibold'
                          }
                        >
                          {plant.performanceRatio}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-6 text-right tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatShortDateTime(plant.lastSyncAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
