import { useMemo, useState } from 'react';
import {
  BRAND_CATALOG,
  BRAND_ORDER,
  SolarBrand,
  SolarPlant,
} from '../types/solar';
import {
  formatNumber,
  formatRelativeTime,
  formatShortDateTime,
} from '../utils/formatters';
import { BrandLabel, StatusIndicator } from './StatusIndicator';

interface AlertsViewProps {
  plants: SolarPlant[];
  onSelectPlant: (plant: SolarPlant) => void;
}

export function AlertsView({ plants, onSelectPlant }: AlertsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'offline' | 'warning'>(
    'all'
  );
  const [brandFilter, setBrandFilter] = useState<SolarBrand | 'all'>('all');

  const activeBrands = useMemo(
    () => BRAND_ORDER.filter((b) => plants.some((p) => p.brand === b)),
    [plants]
  );

  const problemPlants = useMemo(
    () => plants.filter((p) => p.status !== 'online'),
    [plants]
  );

  const offlineCount = problemPlants.filter((p) => p.status === 'offline').length;
  const warningCount = problemPlants.filter((p) => p.status === 'warning').length;
  const affectedKwp = problemPlants.reduce((sum, p) => sum + p.installedKwp, 0);

  const filtered = useMemo(() => {
    return problemPlants
      .filter((p) => {
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'offline' && b.status !== 'offline') return -1;
        if (a.status !== 'offline' && b.status === 'offline') return 1;
        return b.installedKwp - a.installedKwp;
      });
  }, [problemPlants, statusFilter, brandFilter]);

  return (
    <div className="space-y-6">
      {/* Compact Summary Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sistemas Offline (Parados)
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1">
            {offlineCount}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sistemas em Alerta (Baixa Geração)
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {warningCount}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Potência Total Impactada
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {formatNumber(affectedKwp, 1)}{' '}
            <span className="text-xs font-normal text-slate-500">kWp</span>
          </p>
        </div>
      </div>

      {/* Live Faults Consultation List */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div
            role="group"
            aria-label="Filtrar tipo de problema"
            className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg w-fit"
          >
            {(
              [
                { id: 'all', label: `Todos (${problemPlants.length})` },
                { id: 'offline', label: `Offline (${offlineCount})` },
                { id: 'warning', label: `Alerta (${warningCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrar problemas por sistema"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value as SolarBrand | 'all')}
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          >
            <option value="all">Todos os Sistemas</option>
            {activeBrands.map((b) => (
              <option key={b} value={b}>
                {BRAND_CATALOG[b].name}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhum sistema com problema encontrado neste filtro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/30">
                  <th className="py-2.5 px-6">Cliente / Usina</th>
                  <th className="py-2.5 px-4">Sistema</th>
                  <th className="py-2.5 px-4">Situação</th>
                  <th className="py-2.5 px-4">Diagnóstico Reportado</th>
                  <th className="py-2.5 px-4 text-right">Potência</th>
                  <th className="py-2.5 px-6 text-right">Última Comunicação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filtered.map((plant) => (
                  <tr
                    key={plant.id}
                    onClick={() => onSelectPlant(plant)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {plant.clientName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {plant.plantName} · {plant.city}/{plant.state}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <BrandLabel brand={plant.brand} />
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusIndicator status={plant.status} />
                    </td>
                    <td className="py-3.5 px-4 max-w-md">
                      <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                        {plant.faultCode ?? 'VERIFICAR'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700 mx-1.5">
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {plant.faultMessage ?? 'Falha reportada pelo inversor'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                      {formatNumber(plant.currentPowerKw, 1)} /{' '}
                      {formatNumber(plant.installedKwp, 1)} kWp
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="text-slate-800 dark:text-slate-200">
                        {formatRelativeTime(plant.lastSyncAt)}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {formatShortDateTime(plant.lastSyncAt)}
                      </span>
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
