import { Info, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
import { BrandLogo } from './BrandLogo';
import { BrandLabel, StatusIndicator } from './StatusIndicator';

interface SystemsByBrandViewProps {
  plants: SolarPlant[];
  liveBrands: SolarBrand[];
  selectedBrand: SolarBrand | 'all';
  onSelectBrand: (brand: SolarBrand | 'all') => void;
  onSelectPlant: (plant: SolarPlant) => void;
}

export function SystemsByBrandView({
  plants,
  liveBrands,
  selectedBrand,
  onSelectBrand,
  onSelectPlant,
}: SystemsByBrandViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<PlantStatus | 'all' | 'problem'>(
    'all'
  );

  const activeBrands = useMemo(() => {
    const present = BRAND_ORDER.filter(
      (b) => liveBrands.includes(b) || plants.some((p) => p.brand === b)
    );
    return present.length > 0 ? present : BRAND_ORDER;
  }, [liveBrands, plants]);

  const visibleBrands =
    selectedBrand === 'all' ? activeBrands : [selectedBrand];

  const filteredPlantsByBrand = useMemo(() => {
    const query = search.trim().toLowerCase();
    const map: Record<SolarBrand, SolarPlant[]> = {
      growatt: [],
      foxess: [],
      deye: [],
      apsystems: [],
      intelbras: [],
      goodwe: [],
    };

    for (const plant of plants) {
      if (statusFilter === 'problem' && plant.status === 'online') continue;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'problem' &&
        plant.status !== statusFilter
      ) {
        continue;
      }
      if (query) {
        const hay =
          `${plant.clientName} ${plant.plantName} ${plant.city} ${plant.serialNumber} ${plant.inverterModel}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      map[plant.brand].push(plant);
    }

    for (const brand of BRAND_ORDER) {
      map[brand].sort((a, b) => {
        const order = { offline: 0, warning: 1, online: 2 };
        if (order[a.status] !== order[b.status]) {
          return order[a.status] - order[b.status];
        }
        return a.clientName.localeCompare(b.clientName, 'pt-BR');
      });
    }

    return map;
  }, [plants, search, statusFilter]);

  const focusedBrandCurve = useMemo(() => {
    if (selectedBrand === 'all') return [];
    const list = plants.filter((p) => p.brand === selectedBrand);
    if (list.length === 0) return [];
    return list[0].hourlyCurve.map((slot, idx) => {
      let kw = 0;
      let expectedKw = 0;
      for (const p of list) {
        kw += p.hourlyCurve[idx]?.kw ?? 0;
        expectedKw += p.hourlyCurve[idx]?.expectedKw ?? 0;
      }
      return {
        hour: slot.hour,
        kw: Number(kw.toFixed(2)),
        expectedKw: Number(expectedKw.toFixed(2)),
      };
    });
  }, [plants, selectedBrand]);

  return (
    <div className="space-y-6">
      {/* Filter & Brand Segmented Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div
            role="tablist"
            aria-label="Selecionar sistema de monitoramento"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedBrand === 'all'}
              onClick={() => onSelectBrand('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedBrand === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Todos Separados ({plants.length})
            </button>
            {activeBrands.map((brand) => {
              const count = plants.filter((p) => p.brand === brand).length;
              const isSelected = selectedBrand === brand;
              return (
                <button
                  key={brand}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectBrand(brand)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <BrandLogo brand={brand} size="xs" />
                  <span>{BRAND_CATALOG[brand].name}</span>
                  <span className="tabular-nums text-slate-400 dark:text-slate-500">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 sm:w-64">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, cidade ou serial..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>

            <div
              role="group"
              aria-label="Filtrar por situação"
              className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
            >
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'problem', label: 'Com Problema' },
                  { id: 'online', label: 'Operando' },
                  { id: 'offline', label: 'Offline' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Focused Single-Brand Curve */}
      {selectedBrand !== 'all' && focusedBrandCurve.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <BrandLogo brand={selectedBrand} size="md" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Curva de Potência Hoje — {BRAND_CATALOG[selectedBrand].name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {BRAND_CATALOG[selectedBrand].portal} ·{' '}
                  {BRAND_CATALOG[selectedBrand].architecture}
                </p>
              </div>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {liveBrands.includes(selectedBrand)
                ? 'Leitura em tempo real (API)'
                : 'Dados de prévia (configure a API em Conectores)'}
            </span>
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={focusedBrandCurve}
                margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#94A3B8"
                  strokeOpacity={0.2}
                />
                <XAxis
                  dataKey="hour"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value, name) => [
                    `${formatNumber(Number(value ?? 0), 1)} kW`,
                    name === 'kw' ? 'Real' : 'Esperado',
                  ]}
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #E2E8F0',
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="expectedKw"
                  stroke="#94A3B8"
                  fill="#94A3B8"
                  fillOpacity={0.07}
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <Area
                  type="monotone"
                  dataKey="kw"
                  stroke={BRAND_CATALOG[selectedBrand].chartColor}
                  fill={BRAND_CATALOG[selectedBrand].chartColor}
                  fillOpacity={0.2}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Separated Manufacturer Sections */}
      <div className="space-y-6">
        {visibleBrands.map((brand) => {
          const meta = BRAND_CATALOG[brand];
          const allBrandPlants = plants.filter((p) => p.brand === brand);
          const list = filteredPlantsByBrand[brand];
          const isLive = liveBrands.includes(brand);

          const online = allBrandPlants.filter((p) => p.status === 'online').length;
          const warning = allBrandPlants.filter((p) => p.status === 'warning').length;
          const offline = allBrandPlants.filter((p) => p.status === 'offline').length;
          const totalKwp = allBrandPlants.reduce((s, p) => s + p.installedKwp, 0);
          const totalKw = allBrandPlants.reduce((s, p) => s + p.currentPowerKw, 0);
          const totalKwh = allBrandPlants.reduce((s, p) => s + p.todayEnergyKwh, 0);

          return (
            <section
              key={brand}
              aria-label={`Clientes no sistema ${meta.name}`}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <BrandLabel brand={brand} showPortal size="md" />
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {isLive ? 'Tempo real (API)' : 'Prévia'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    <span>
                      {allBrandPlants.length}{' '}
                      {allBrandPlants.length === 1 ? 'cliente' : 'clientes'}
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {online} operando
                    </span>
                    {warning > 0 && (
                      <span className="text-amber-700 dark:text-amber-400">
                        {warning} alerta
                      </span>
                    )}
                    {offline > 0 && (
                      <span className="text-red-700 dark:text-red-400 font-semibold">
                        {offline} offline
                      </span>
                    )}
                    <span className="text-slate-300 dark:text-slate-700">|</span>
                    <span>
                      Agora: {formatNumber(totalKw, 1)} kW /{' '}
                      {formatNumber(totalKwp, 1)} kWp
                    </span>
                    <span>Hoje: {formatInt(totalKwh)} kWh</span>
                  </div>
                </div>
              </div>

              {list.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum cliente encontrado em {meta.name} com os filtros atuais.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/30">
                        <th className="py-2.5 px-6">Cliente / Local</th>
                        <th className="py-2.5 px-4">Equipamento / Serial</th>
                        <th className="py-2.5 px-4">Situação</th>
                        <th className="py-2.5 px-4 text-right">Potência Atual</th>
                        <th className="py-2.5 px-4 text-right">Hoje (kWh)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">
                          <span
                            className="inline-flex items-center justify-end gap-1 cursor-help"
                            title="Desempenho até o horário da leitura: compara a geração de hoje com o esperado proporcional para o mês e a potência instalada (kWp)."
                          >
                            <span>Desempenho %</span>
                            <Info className="w-3 h-3 text-slate-400" aria-hidden="true" />
                          </span>
                        </th>
                        <th className="py-2.5 px-6 text-right">Última Leitura</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {list.map((plant) => (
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
                              {plant.plantName} · {plant.city}/{plant.state}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="text-slate-800 dark:text-slate-200 font-medium">
                              {plant.inverterModel}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                              SN: {plant.serialNumber}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <StatusIndicator status={plant.status} />
                            {plant.faultMessage && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 max-w-[240px] truncate">
                                {plant.faultMessage}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {formatNumber(plant.currentPowerKw, 1)} kW
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              de {formatNumber(plant.installedKwp, 1)} kWp
                            </span>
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
          );
        })}
      </div>
    </div>
  );
}
