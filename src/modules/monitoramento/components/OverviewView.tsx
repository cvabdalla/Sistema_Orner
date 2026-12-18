import { ArrowRight, ChevronRight } from 'lucide-react';
import {
  BRAND_CATALOG,
  BRAND_ORDER,
  SolarBrand,
  SolarPlant,
} from '../types/solar';
import {
  formatInt,
  formatNumber,
  formatShortDateTime,
} from '../utils/formatters';
import {
  computePerformanceRatioPct,
  getExpectedTodaySoFarKwh,
  resolveTodayReferenceDate,
} from '../utils/solarPerformance';
import { BrandLogo } from './BrandLogo';
import { ConsolidatedCharts } from './ConsolidatedCharts';
import { BrandLabel, StatusIndicator } from './StatusIndicator';

interface OverviewViewProps {
  plants: SolarPlant[];
  liveBrands: SolarBrand[];
  onSelectBrand: (brand: SolarBrand) => void;
  onSelectPlant: (plant: SolarPlant) => void;
  onOpenAlerts: () => void;
  onOpenClients: () => void;
}

export function OverviewView({
  plants,
  liveBrands,
  onSelectBrand,
  onSelectPlant,
  onOpenAlerts,
  onOpenClients,
}: OverviewViewProps) {
  const totalInstalledKwp = plants.reduce((sum, p) => sum + p.installedKwp, 0);
  const totalCurrentKw = plants.reduce((sum, p) => sum + p.currentPowerKw, 0);
  const totalTodayKwh = plants.reduce((sum, p) => sum + p.todayEnergyKwh, 0);
  const totalExpectedSoFarKwh = plants.reduce((sum, p) => {
    // Skip online plants whose summary list didn't include today's kWh yet
    if (p.performanceRatio < 0) return sum;
    return (
      sum +
      getExpectedTodaySoFarKwh(
        p.expectedTodayKwh,
        resolveTodayReferenceDate(p.lastSyncAt)
      )
    );
  }, 0);
  const onlineCount = plants.filter((p) => p.status === 'online').length;
  const warningCount = plants.filter((p) => p.status === 'warning').length;
  const offlineCount = plants.filter((p) => p.status === 'offline').length;
  const availabilityPct =
    plants.length > 0 ? Math.round((onlineCount / plants.length) * 100) : 0;
  const todayPerfPct =
    totalExpectedSoFarKwh > 0.5
      ? computePerformanceRatioPct(totalTodayKwh, totalExpectedSoFarKwh)
      : 0;

  const activeBrands = BRAND_ORDER.filter(
    (b) => liveBrands.includes(b) || plants.some((p) => p.brand === b)
  );

  const attentionPlants = plants
    .filter((p) => p.status !== 'online')
    .sort((a, b) => {
      if (a.status === 'offline' && b.status !== 'offline') return -1;
      if (a.status !== 'offline' && b.status === 'offline') return 1;
      return b.installedKwp - a.installedKwp;
    });

  return (
    <div className="space-y-6">
      {/* 4-Column Health & Generation KPI Strip (Online vs Problem First) */}
      <section
        aria-label="Indicadores de operação em tempo real"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Usinas Online Agora
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {onlineCount}/{plants.length}
            </span>
            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
              ({availabilityPct}%)
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Operando normalmente nos {activeBrands.length}{' '}
            {activeBrands.length === 1 ? 'portal' : 'portais'}
          </p>
        </div>

        <div className="p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Com Problema Agora
            </p>
            <div className="mt-2 flex items-baseline gap-3">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  offlineCount > 0
                    ? 'text-red-700 dark:text-red-400'
                    : warningCount > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {offlineCount + warningCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {offlineCount} offline · {warningCount} alerta
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAlerts}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline w-fit cursor-pointer"
          >
            <span>Abrir lista de problemas</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Potência Instantânea Total
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatNumber(totalCurrentKw, 1)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              kW
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Base monitorada: {formatNumber(totalInstalledKwp, 1)} kWp
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Geração Consolidada Hoje
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatInt(totalTodayKwh)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              kWh
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {totalExpectedSoFarKwh > 0.5
              ? `${todayPerfPct}% do esperado até agora (${formatInt(totalExpectedSoFarKwh)} kWh)`
              : 'Aguardando geração solar do dia'}
          </p>
        </div>
      </section>

      {/* Priority Section: Immediate Attention (Offline & Warning Systems First!) */}
      <section
        aria-label="Sistemas offline ou com problema agora"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Sistemas com Problema Agora
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {attentionPlants.length === 0
                ? 'Todas as usinas consultadas estão online e gerando normalmente.'
                : `${offlineCount} offline e ${warningCount} em alerta identificados na última consulta`}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAlerts}
            className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver tela completa de problemas
          </button>
        </div>

        {attentionPlants.length === 0 ? (
          <div className="p-8 text-center text-sm text-emerald-700 dark:text-emerald-400 font-medium">
            Nenhuma usina offline ou em alerta no momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/30">
                  <th className="py-2.5 px-6">Cliente / Usina</th>
                  <th className="py-2.5 px-4">Sistema</th>
                  <th className="py-2.5 px-4">Situação</th>
                  <th className="py-2.5 px-4">Motivo / Código</th>
                  <th className="py-2.5 px-4 text-right">Potência</th>
                  <th className="py-2.5 px-6 text-right">Última Leitura</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {attentionPlants.map((plant) => (
                  <tr
                    key={plant.id}
                    onClick={() => onSelectPlant(plant)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-6">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {plant.clientName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {plant.plantName} · {plant.city}/{plant.state}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <BrandLabel brand={plant.brand} />
                    </td>
                    <td className="py-3 px-4">
                      <StatusIndicator status={plant.status} />
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        {plant.faultCode ?? 'VERIFICAR'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700 mx-1.5">
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {plant.faultMessage ?? 'Anomalia reportada pelo inversor'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatNumber(plant.currentPowerKw, 1)} /{' '}
                      {formatNumber(plant.installedKwp, 1)} kWp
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

      {/* Manufacturer Summary Grid (Separated by System) */}
      <section aria-label="Resumo operacional separado por fabricante">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Situação por Sistema de Monitoramento
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Clique em qualquer fabricante para listar apenas os clientes daquele portal
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenClients}
            className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Consulta geral</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {activeBrands.map((brand) => {
            const meta = BRAND_CATALOG[brand];
            const brandPlants = plants.filter((p) => p.brand === brand);
            const bOnline = brandPlants.filter((p) => p.status === 'online').length;
            const bWarn = brandPlants.filter((p) => p.status === 'warning').length;
            const bOff = brandPlants.filter((p) => p.status === 'offline').length;
            const bKw = brandPlants.reduce((s, p) => s + p.currentPowerKw, 0);
            const bKwh = brandPlants.reduce((s, p) => s + p.todayEnergyKwh, 0);
            const isLive = liveBrands.includes(brand);

            return (
              <button
                key={brand}
                type="button"
                onClick={() => onSelectBrand(brand)}
                className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-5 transition-colors group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <BrandLogo brand={brand} size="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {meta.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {meta.portal} · {isLive ? 'API ativa' : 'Prévia'}
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors shrink-0 mt-1"
                    aria-hidden="true"
                  />
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Potência Atual
                    </p>
                    <p className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatNumber(bKw, 1)} kW
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Geração Hoje
                    </p>
                    <p className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatInt(bKwh)} kWh
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {bOnline} online
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span
                    className={
                      bWarn > 0
                        ? 'text-amber-700 dark:text-amber-400 font-medium'
                        : 'text-slate-400 dark:text-slate-500'
                    }
                  >
                    {bWarn} alerta
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span
                    className={
                      bOff > 0
                        ? 'text-red-700 dark:text-red-400 font-semibold'
                        : 'text-slate-400 dark:text-slate-500'
                    }
                  >
                    {bOff} offline
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Consolidated Charts */}
      <ConsolidatedCharts plants={plants} onSelectBrand={onSelectBrand} />
    </div>
  );
}
