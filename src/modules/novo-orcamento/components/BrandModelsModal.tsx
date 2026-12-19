import { Check, FileText, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { OrnerStockItem } from '../types';
import { DatasheetPreviewItem, resolveModuleDatasheetUrl } from '../utils/moduleDatasheet';
import { formatBRL, formatNumber } from '../utils/solarEngine';

export type BrandInspectScope =
  | 'modulos'
  | 'string'
  | 'micro'
  | 'baterias'
  | 'distribuidor';

export interface BrandInspectTarget {
  name: string;
  scope: BrandInspectScope;
  isSelected: boolean;
  modules: OrnerStockItem[];
  stringInverters: OrnerStockItem[];
  microInverters: OrnerStockItem[];
  hybridInverters: OrnerStockItem[];
  batteries: OrnerStockItem[];
}

export type ModalCategoryTab = 'string' | 'micro' | 'hibrido' | 'modulos' | 'baterias';

function resolveInitialModalTab(
  target: BrandInspectTarget,
  preferredTab?: ModalCategoryTab,
): ModalCategoryTab {
  if (target.scope === 'modulos') {
    return 'modulos';
  }
  if (target.scope === 'baterias') {
    return 'baterias';
  }
  if (target.scope === 'micro') {
    return 'micro';
  }
  if (target.scope === 'string') {
    if (target.stringInverters.length > 0) return 'string';
    if (target.hybridInverters.length > 0) return 'hibrido';
    return 'string';
  }
  if (preferredTab) {
    return preferredTab;
  }
  if (target.stringInverters.length > 0) return 'string';
  if (target.microInverters.length > 0) return 'micro';
  if (target.hybridInverters.length > 0) return 'hibrido';
  if (target.modules.length > 0) return 'modulos';
  if (target.batteries.length > 0) return 'baterias';
  return 'string';
}

interface BrandModelsModalProps {
  target: BrandInspectTarget | null;
  preferredTab?: ModalCategoryTab;
  allModulesCatalog: OrnerStockItem[];
  allInvertersCatalog?: OrnerStockItem[];
  allBatteriesCatalog?: OrnerStockItem[];
  syncing: boolean;
  onToggleSelected: () => void;
  onSyncNow: () => Promise<void>;
  onPreviewDatasheet: (item: DatasheetPreviewItem) => void;
  onNavigateDimensioning?: () => void;
  onClose: () => void;
}

export function BrandModelsModal({
  target,
  preferredTab,
  allModulesCatalog,
  allInvertersCatalog = [],
  allBatteriesCatalog = [],
  syncing,
  onToggleSelected,
  onSyncNow,
  onPreviewDatasheet,
  onClose,
}: BrandModelsModalProps) {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<ModalCategoryTab>(() =>
    target ? resolveInitialModalTab(target, preferredTab) : 'string',
  );

  const targetIdentity = target ? `${target.scope}::${target.name}` : null;

  useEffect(() => {
    if (!target) return;
    setSearch('');
    setActiveTab(resolveInitialModalTab(target, preferredTab));
    // Apenas reinicia busca e aba ao trocar de fabricante/escopo ou aba preferida
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIdentity, preferredTab]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [target, onClose]);

  const tabs = useMemo((): Array<{ id: ModalCategoryTab; label: string; count: number }> => {
    if (!target) return [];
    if (target.scope === 'modulos') {
      return [{ id: 'modulos', label: 'Placas', count: target.modules.length }];
    }
    if (target.scope === 'baterias') {
      return [{ id: 'baterias', label: 'Baterias', count: target.batteries.length }];
    }
    if (target.scope === 'micro') {
      return [
        { id: 'micro', label: 'Microinversores', count: target.microInverters.length },
        { id: 'string', label: 'Inversores string', count: target.stringInverters.length },
        { id: 'hibrido', label: 'Inversores híbridos', count: target.hybridInverters.length },
      ];
    }
    if (target.scope === 'string') {
      return [
        { id: 'string', label: 'Inversores string', count: target.stringInverters.length },
        { id: 'hibrido', label: 'Inversores híbridos', count: target.hybridInverters.length },
        { id: 'micro', label: 'Microinversores', count: target.microInverters.length },
      ];
    }
    return [
      { id: 'string', label: 'Inversores string', count: target.stringInverters.length },
      { id: 'micro', label: 'Microinversores', count: target.microInverters.length },
      { id: 'hibrido', label: 'Inversores híbridos', count: target.hybridInverters.length },
      { id: 'modulos', label: 'Placas', count: target.modules.length },
      { id: 'baterias', label: 'Baterias', count: target.batteries.length },
    ];
  }, [target]);

  const currentItems = useMemo(() => {
    if (!target) return [];
    const base =
      activeTab === 'modulos'
        ? target.modules
        : activeTab === 'string'
          ? target.stringInverters
          : activeTab === 'micro'
            ? target.microInverters
            : activeTab === 'hibrido'
              ? target.hybridInverters
              : target.batteries;

    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((item) => {
      const haystack = [
        item.brand,
        item.model,
        item.sku,
        item.technology,
        item.battery_chemistry,
        item.voltage,
        item.phase,
        item.power_wp ? `${item.power_wp}w` : '',
        item.nominal_power_kw ? `${item.nominal_power_kw}kw` : '',
        item.capacity_kwh ? `${item.capacity_kwh}kwh` : '',
        item.battery_voltage_v ? `${item.battery_voltage_v}v` : '',
        ...(item.distributors ?? []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [target, activeTab, search]);

  if (!target) return null;

  const totalStringAndHybrid =
    target.stringInverters.length + target.hybridInverters.length;
  const totalInverters = totalStringAndHybrid + target.microInverters.length;
  const totalAll = totalInverters + target.modules.length + target.batteries.length;

  const scopeLabel =
    target.scope === 'distribuidor'
      ? 'Fornecedor / Distribuidor'
      : target.scope === 'modulos'
        ? 'Fabricante de placas'
        : target.scope === 'baterias'
          ? 'Fabricante de baterias'
          : target.scope === 'micro'
            ? 'Fabricante de microinversores'
            : 'Fabricante de inversores';

  const summaryParts: string[] = [
    scopeLabel,
    target.isSelected ? 'Habilitada no catálogo' : 'Não habilitada no catálogo',
  ];
  if (target.scope === 'modulos') {
    summaryParts.push(
      target.modules.length === 1
        ? '1 placa cadastrada'
        : `${target.modules.length} placas cadastradas`,
    );
  } else if (target.scope === 'baterias') {
    summaryParts.push(
      target.batteries.length === 1
        ? '1 bateria cadastrada'
        : `${target.batteries.length} baterias cadastradas`,
    );
  } else if (target.scope === 'micro') {
    summaryParts.push(
      target.microInverters.length === 1
        ? '1 microinversor cadastrado'
        : `${target.microInverters.length} microinversores cadastrados`,
    );
  } else if (target.scope === 'string') {
    summaryParts.push(
      totalStringAndHybrid === 1
        ? '1 inversor cadastrado'
        : `${totalStringAndHybrid} inversores cadastrados`,
    );
  } else {
    summaryParts.push(
      totalAll === 1
        ? '1 equipamento cadastrado'
        : `${totalAll} equipamentos cadastrados`,
    );
  }

  const emptyCategoryMessage =
    activeTab === 'micro'
      ? `Nenhum microinversor cadastrado para ${target.name}.`
      : activeTab === 'string'
        ? `Nenhum inversor string cadastrado para ${target.name}.`
        : activeTab === 'hibrido'
          ? `Nenhum inversor híbrido cadastrado para ${target.name}.`
          : activeTab === 'modulos'
            ? `Nenhuma placa cadastrada para ${target.name}.`
            : `Nenhuma bateria cadastrada para ${target.name}.`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Modelos cadastrados de ${target.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
      >
        {/* Cabeçalho */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              Modelos cadastrados — {target.name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {summaryParts.join(' · ')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleSelected}
              className={`h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                target.isSelected
                  ? 'border-orange-600/40 dark:border-orange-500/50 bg-orange-50/70 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 hover:bg-orange-100/70 dark:hover:bg-orange-950/70'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {target.isSelected && <Check className="w-3.5 h-3.5" />}
              {target.isSelected ? 'Habilitada' : 'Habilitar marca'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar lista de modelos"
              className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filtros e abas */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          {tabs.length > 1 ? (
            <div className="inline-flex flex-wrap p-1 bg-slate-200/80 dark:bg-slate-800 rounded-md gap-1">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap tabular-nums ${
                    activeTab === tab.id
                      ? 'bg-orange-700 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/70 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
              {tabs[0]?.label} ({tabs[0]?.count ?? 0})
            </span>
          )}

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por modelo, potência ou rede..."
              className="w-full h-8 pl-8 pr-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-orange-600"
            />
          </div>
        </div>

        {/* Lista de modelos */}
        <div className="flex-1 overflow-auto">
          {currentItems.length === 0 ? (
            <div className="py-12 px-6 text-center max-w-md mx-auto">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {search.trim()
                  ? 'Nenhum modelo encontrado para o filtro informado.'
                  : emptyCategoryMessage}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                {search.trim()
                  ? 'Limpe a busca ou alterne entre as abas acima para consultar outras linhas.'
                  : 'Você pode atualizar o catálogo automático para buscar modelos homologados dos distribuidores.'}
              </p>
              {!search.trim() && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void onSyncNow()}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                  >
                    {syncing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {syncing ? 'Atualizando catálogo...' : 'Atualizar catálogo agora'}
                  </button>
                </div>
              )}
            </div>
          ) : activeTab === 'modulos' ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-5">Marca e modelo</th>
                  <th className="py-2.5 px-3 text-right">Potência</th>
                  <th className="py-2.5 px-3 text-right">Eficiência</th>
                  <th className="py-2.5 px-3 text-right">Coef. Pmax</th>
                  <th className="py-2.5 px-3">Distribuidores BR</th>
                  <th className="py-2.5 px-5 text-right">Custo ref.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {currentItems.map((mod) => {
                  const resolvedUrl = resolveModuleDatasheetUrl(mod, allModulesCatalog);
                  return (
                    <tr
                      key={mod.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {mod.brand} {mod.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>
                            {mod.technology ?? 'Monocristalino'} · {mod.area_m2 ?? 2.58} m² ·{' '}
                            {mod.warranty_performance_years ?? 30}a perf.
                          </span>
                          {mod.datasheet_name && resolvedUrl && (
                            <>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewDatasheet({
                                    title: `${mod.brand} ${mod.model}`,
                                    fileName: mod.datasheet_name ?? 'datasheet.pdf',
                                    mimeType: mod.datasheet_mime ?? 'application/pdf',
                                    dataUrl: resolvedUrl,
                                    sizeBytes: mod.datasheet_size_bytes,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                              >
                                <FileText className="w-3 h-3" />
                                Datasheet
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {mod.power_wp ?? 585} Wp
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatNumber(mod.efficiency ?? 22.4, 2)}%
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatNumber(mod.temp_coeff_pmax ?? -0.3, 2)}%/°C
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                        {mod.distributors && mod.distributors.length > 0
                          ? mod.distributors.join(', ')
                          : 'Estoque local'}
                      </td>
                      <td className="py-3 px-5 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(mod.unit_cost, 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : activeTab === 'baterias' ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-5">Marca e modelo</th>
                  <th className="py-2.5 px-3 text-right">Capacidade</th>
                  <th className="py-2.5 px-3 text-right">Tensão</th>
                  <th className="py-2.5 px-3 text-right">DoD / Ciclos</th>
                  <th className="py-2.5 px-3">Distribuidores BR</th>
                  <th className="py-2.5 px-5 text-right">Custo ref.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {currentItems.map((bat) => {
                  const resolvedUrl = resolveModuleDatasheetUrl(
                    bat,
                    allBatteriesCatalog.length > 0 ? allBatteriesCatalog : target.batteries,
                  );
                  return (
                    <tr
                      key={bat.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {bat.brand} {bat.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>
                            {bat.battery_chemistry ?? 'LiFePO4'} · Garantia{' '}
                            {bat.warranty_years ?? 10} anos
                          </span>
                          {bat.datasheet_name && resolvedUrl && (
                            <>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewDatasheet({
                                    title: `${bat.brand} ${bat.model}`,
                                    fileName: bat.datasheet_name ?? 'datasheet.pdf',
                                    mimeType: bat.datasheet_mime ?? 'application/pdf',
                                    dataUrl: resolvedUrl,
                                    sizeBytes: bat.datasheet_size_bytes,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                              >
                                <FileText className="w-3 h-3" />
                                Datasheet
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatNumber(bat.capacity_kwh ?? 5.12, 2)} kWh
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {bat.battery_voltage_v ?? 51.2} V
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {bat.dod_pct ?? 90}% · {formatNumber(bat.cycles ?? 6000, 0)} ciclos
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                        {bat.distributors && bat.distributors.length > 0
                          ? bat.distributors.join(', ')
                          : 'Estoque local'}
                      </td>
                      <td className="py-3 px-5 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(bat.unit_cost, 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-5">Marca e modelo</th>
                  <th className="py-2.5 px-3 text-right">Potência CA</th>
                  <th className="py-2.5 px-3 text-right">Eficiência</th>
                  <th className="py-2.5 px-3 text-right">
                    {activeTab === 'micro' ? 'Entradas' : 'MPPTs'}
                  </th>
                  <th className="py-2.5 px-3">Rede / Tensão</th>
                  <th className="py-2.5 px-3">Distribuidores BR</th>
                  <th className="py-2.5 px-5 text-right">Custo ref.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {currentItems.map((inv) => {
                  const resolvedUrl = resolveModuleDatasheetUrl(
                    inv,
                    allInvertersCatalog.length > 0 ? allInvertersCatalog : currentItems,
                  );
                  return (
                    <tr
                      key={inv.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {inv.brand} {inv.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>
                            Máx. CC{' '}
                            {formatNumber(
                              inv.max_dc_power_kw ?? (inv.nominal_power_kw ?? 5) * 1.4,
                              2,
                            )}{' '}
                            kW · Garantia{' '}
                            {inv.warranty_years ?? (activeTab === 'hibrido' ? 5 : 10)} anos
                            {inv.sku ? ` · SKU ${inv.sku}` : ''}
                          </span>
                          {inv.datasheet_name && resolvedUrl && (
                            <>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewDatasheet({
                                    title: `${inv.brand} ${inv.model}`,
                                    fileName: inv.datasheet_name ?? 'datasheet.pdf',
                                    mimeType: inv.datasheet_mime ?? 'application/pdf',
                                    dataUrl: resolvedUrl,
                                    sizeBytes: inv.datasheet_size_bytes,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                              >
                                <FileText className="w-3 h-3" />
                                Datasheet
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatNumber(inv.nominal_power_kw ?? 5, 2)} kW
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatNumber(
                        inv.inverter_efficiency_pct ??
                          (activeTab === 'micro'
                            ? 96.7
                            : activeTab === 'hibrido'
                              ? 97.6
                              : 98.0),
                        2,
                      )}
                      %
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {inv.mppt_count ?? (activeTab === 'micro' ? 4 : 2)}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {inv.phase === 'trifasico' ? 'Trifásico' : 'Monofásico'} ·{' '}
                      {inv.voltage ?? '220V'}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                      {inv.distributors && inv.distributors.length > 0
                        ? inv.distributors.join(', ')
                        : 'Estoque local'}
                    </td>
                      <td className="py-3 px-5 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(inv.unit_cost, 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Exibindo {currentItems.length}{' '}
            {currentItems.length === 1 ? 'modelo' : 'modelos'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
