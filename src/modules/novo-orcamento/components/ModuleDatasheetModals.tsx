import {
  AlertTriangle,
  Ban,
  Check,
  Download,
  Eye,
  Loader2,
  Paperclip,
  RefreshCw,
  X,
} from 'lucide-react';
import { OrnerStockItem } from '../types';
import {
  DatasheetEquipmentType,
  DatasheetPreviewItem,
  ExtractedDatasheetModel,
  MODULE_TECHNOLOGIES,
  PendingModuleDatasheet,
  findExistingDuplicateBattery,
  findExistingDuplicateInverter,
  findExistingDuplicateModule,
  formatFileSize,
} from '../utils/moduleDatasheet';
import { formatNumber } from '../utils/solarEngine';

interface DatasheetModelsSelectModalProps {
  open: boolean;
  datasheet: PendingModuleDatasheet | null;
  equipmentType?: DatasheetEquipmentType;
  onChangeEquipmentType?: (val: DatasheetEquipmentType) => void;
  updatingTarget?: OrnerStockItem | null;
  brand: string;
  brandMatched: boolean;
  distributor: string;
  supplierMatched: boolean;
  registeredBrands: string[];
  existingDistributors: string[];
  existingModules: OrnerStockItem[];
  existingInverters?: OrnerStockItem[];
  existingBatteries?: OrnerStockItem[];
  models: ExtractedDatasheetModel[];
  warningMessage?: string | null;
  saving: boolean;
  onChangeBrand: (val: string) => void;
  onChangeDistributor: (val: string) => void;
  onChangeModels: (
    updater: (prev: ExtractedDatasheetModel[]) => ExtractedDatasheetModel[],
  ) => void;
  onPreviewDatasheet?: (item: DatasheetPreviewItem) => void;
  onSaveSelected: () => Promise<void>;
  onClose: () => void;
}

const EQUIPMENT_TYPE_LABELS: Record<
  DatasheetEquipmentType,
  { singular: string; plural: string; badge: string }
> = {
  modulo: { singular: 'placa', plural: 'placas', badge: 'Placa fotovoltaica' },
  string: { singular: 'inversor', plural: 'inversores', badge: 'Inversor string' },
  micro: {
    singular: 'microinversor',
    plural: 'microinversores',
    badge: 'Microinversor (MLPE)',
  },
  hibrido: {
    singular: 'inversor híbrido',
    plural: 'inversores híbridos',
    badge: 'Inversor híbrido',
  },
  bateria: {
    singular: 'bateria',
    plural: 'baterias',
    badge: 'Bateria (híbrido)',
  },
};

export function DatasheetModelsSelectModal({
  open,
  datasheet,
  equipmentType = 'modulo',
  onChangeEquipmentType,
  updatingTarget = null,
  brand,
  brandMatched,
  distributor,
  supplierMatched,
  registeredBrands,
  existingDistributors,
  existingModules,
  existingInverters = [],
  existingBatteries = [],
  models,
  warningMessage,
  saving,
  onChangeBrand,
  onChangeDistributor,
  onChangeModels,
  onPreviewDatasheet,
  onSaveSelected,
  onClose,
}: DatasheetModelsSelectModalProps) {
  if (!open || models.length === 0) return null;

  const isUpdateMode = Boolean(updatingTarget);
  const isModule = equipmentType === 'modulo';
  const isBattery = equipmentType === 'bateria';
  const labels = EQUIPMENT_TYPE_LABELS[equipmentType];

  const duplicateByKey = new Map<string, OrnerStockItem | undefined>();
  if (!isUpdateMode) {
    for (const variant of models) {
      duplicateByKey.set(
        variant.key,
        isModule
          ? findExistingDuplicateModule(brand, variant.model, variant.power_wp, existingModules)
          : isBattery
            ? findExistingDuplicateBattery(
                brand,
                variant.model,
                variant.capacity_kwh ?? 0,
                existingBatteries,
              )
            : findExistingDuplicateInverter(
                brand,
                variant.model,
                variant.nominal_power_kw ?? 0,
                existingInverters,
              ),
      );
    }
  }

  const duplicateCount = isUpdateMode
    ? 0
    : models.filter((m) => Boolean(duplicateByKey.get(m.key))).length;
  const availableCount = models.length - duplicateCount;
  const selectedCount = isUpdateMode
    ? models.some((m) => m.selected)
      ? 1
      : 0
    : models.filter((m) => m.selected && !duplicateByKey.get(m.key)).length;
  const allAlreadyRegistered = !isUpdateMode && availableCount === 0;

  const toggleVariantSelection = (variantKey: string, checked?: boolean) => {
    if (isUpdateMode) {
      onChangeModels((prev) =>
        prev.map((m) => ({ ...m, selected: m.key === variantKey })),
      );
      return;
    }
    onChangeModels((prev) =>
      prev.map((m) =>
        m.key === variantKey
          ? { ...m, selected: checked !== undefined ? checked : !m.selected }
          : m,
      ),
    );
  };

  const inputBase =
    'w-full h-9 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:border-orange-600';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Importar modelos de ${labels.singular} do datasheet`}
      onClick={() => !saving && onClose()}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isUpdateMode && updatingTarget
                ? `Atualizar "${updatingTarget.brand} ${updatingTarget.model}" com datasheet`
                : models.length > 1
                  ? `Selecionar modelos (${labels.badge}) do datasheet`
                  : `Confirmar cadastro (${labels.badge}) do datasheet`}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {datasheet && (
                <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                  <Paperclip className="w-3 h-3 text-orange-600 dark:text-orange-400" />
                  {datasheet.name} ({formatFileSize(datasheet.sizeBytes)})
                </span>
              )}
              {datasheet?.dataUrl && onPreviewDatasheet && (
                <button
                  type="button"
                  onClick={() =>
                    onPreviewDatasheet({
                      title: brand.trim() || `Datasheet (${labels.badge})`,
                      fileName: datasheet.name,
                      mimeType: datasheet.mimeType,
                      dataUrl: datasheet.dataUrl!,
                      sizeBytes: datasheet.sizeBytes,
                    })
                  }
                  className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-400 font-medium hover:underline"
                >
                  <Eye className="w-3 h-3" />
                  Visualizar
                </button>
              )}
              <span>·</span>
              <span>
                {models.length === 1
                  ? '1 opção identificada'
                  : `${models.length} opções encontradas no datasheet`}
              </span>
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar seleção de modelos"
            className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isUpdateMode && updatingTarget && (
          <div className="mx-5 mt-3 px-3 py-2.5 rounded-md border border-orange-200 dark:border-orange-900/60 bg-orange-50/75 dark:bg-orange-950/30 text-xs text-orange-950 dark:text-orange-200 flex items-start gap-2">
            <RefreshCw className="w-4 h-4 shrink-0 mt-0.5 text-orange-700 dark:text-orange-400" />
            <span>
              Atualizando o registro existente{' '}
              <strong>
                {updatingTarget.brand} {updatingTarget.model}
              </strong>{' '}
              (
              {isModule
                ? `${updatingTarget.power_wp ?? 0} Wp`
                : isBattery
                  ? `${formatNumber(updatingTarget.capacity_kwh ?? 0, 2)} kWh`
                  : `${formatNumber(updatingTarget.nominal_power_kw ?? 0, 2)} kW CA`}
              ). Selecione qual opção do datasheet aplicar — o cadastro atual será atualizado sem
              criar duplicidade.
            </span>
          </div>
        )}

        {warningMessage && (
          <div className="mx-5 mt-3 px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <span>{warningMessage}</span>
          </div>
        )}

        {allAlreadyRegistered && (
          <div className="mx-5 mt-3 px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <span>
              {models.length === 1
                ? 'Este equipamento já está cadastrado no banco de dados. A importação está bloqueada para evitar duplicação.'
                : 'Todos os modelos encontrados neste datasheet já estão cadastrados no banco de dados. A importação está bloqueada para evitar duplicação.'}
            </span>
          </div>
        )}

        <div
          className={`px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 grid grid-cols-1 gap-3 ${
            onChangeEquipmentType && !isUpdateMode ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
          }`}
        >
          {onChangeEquipmentType && !isUpdateMode && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tipo de equipamento
              </label>
              <select
                value={equipmentType}
                onChange={(e) =>
                  onChangeEquipmentType(e.target.value as DatasheetEquipmentType)
                }
                className={inputBase}
              >
                <option value="modulo">Placa fotovoltaica (módulo)</option>
                <option value="string">Inversor string</option>
                <option value="micro">Microinversor (MLPE)</option>
                <option value="hibrido">Inversor híbrido</option>
                <option value="bateria">Bateria (sistema híbrido)</option>
              </select>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Fabricante *
              </label>
              {brandMatched && (
                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                  Descrição puxada do cadastro
                </span>
              )}
            </div>
            <input
              type="text"
              list="catalog-registered-brands-list"
              value={brand}
              onChange={(e) => onChangeBrand(e.target.value)}
              placeholder={
                isModule
                  ? 'Ex.: Jinko Solar, Canadian Solar, LONGi'
                  : isBattery
                    ? 'Ex.: Deye, Dyness, Pylontech, BYD'
                    : 'Ex.: Growatt, Deye, Hoymiles, Sungrow'
              }
              className={inputBase}
            />
            <datalist id="catalog-registered-brands-list">
              {registeredBrands.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Fornecedor / Distribuidor (opcional)
              </label>
              {supplierMatched && (
                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                  Fornecedor cadastrado no sistema
                </span>
              )}
            </div>
            <input
              type="text"
              list="catalog-registered-suppliers-list"
              value={distributor}
              onChange={(e) => onChangeDistributor(e.target.value)}
              placeholder="Ex.: Aldo Solar, BelEnergy, WEG Solar"
              className={inputBase}
            />
            <datalist id="catalog-registered-suppliers-list">
              {existingDistributors.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>
        </div>

        {models.length > 1 && !isUpdateMode && (
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 dark:text-slate-400 tabular-nums">
              <strong className="text-slate-900 dark:text-slate-100">{selectedCount}</strong>{' '}
              de {availableCount}{' '}
              {availableCount === 1
                ? `${labels.singular} disponível selecionado`
                : `${labels.plural} disponíveis selecionados`}
              {duplicateCount > 0 && (
                <>
                  {' · '}
                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                    {duplicateCount}{' '}
                    {duplicateCount === 1
                      ? 'já cadastrado (bloqueado)'
                      : 'já cadastrados (bloqueados)'}
                  </span>
                </>
              )}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={availableCount === 0}
                onClick={() =>
                  onChangeModels((prev) =>
                    prev.map((m) => ({
                      ...m,
                      selected: !duplicateByKey.get(m.key),
                    })),
                  )
                }
                className="font-medium text-orange-700 dark:text-orange-400 hover:underline disabled:opacity-40 disabled:no-underline"
              >
                {duplicateCount > 0 ? 'Selecionar novos' : 'Selecionar todos'}
              </button>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={() =>
                  onChangeModels((prev) => prev.map((m) => ({ ...m, selected: false })))
                }
                className="font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40"
              >
                Limpar seleção
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto">
          {isModule ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 w-10 text-center">
                    {isUpdateMode ? 'Usar' : 'Importar'}
                  </th>
                  <th className="py-2.5 px-3">Modelo da placa</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">Potência (Wp)</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">Eficiência (%)</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Tecnologia</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">
                    Coef. / Área / Peso
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {models.map((variant) => {
                  const duplicateMatch = duplicateByKey.get(variant.key);
                  const isDuplicate = Boolean(duplicateMatch);
                  const isChecked = variant.selected && !isDuplicate;

                  return (
                    <tr
                      key={variant.key}
                      onClick={() => {
                        if (isDuplicate) return;
                        toggleVariantSelection(variant.key);
                      }}
                      className={`transition-colors ${
                        isDuplicate
                          ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                          : isChecked
                            ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                      }`}
                    >
                      <td
                        className="py-3 px-4 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type={isUpdateMode ? 'radio' : 'checkbox'}
                          name={isUpdateMode ? 'datasheet-update-variant' : undefined}
                          checked={isChecked}
                          disabled={isDuplicate}
                          onChange={(e) => {
                            if (isDuplicate) return;
                            toggleVariantSelection(variant.key, e.target.checked);
                          }}
                          aria-label={
                            isDuplicate
                              ? `${variant.model} já cadastrada no banco`
                              : `Selecionar ${variant.model}`
                          }
                          title={
                            isDuplicate
                              ? 'Placa já cadastrada no banco de dados'
                              : isUpdateMode
                                ? 'Usar esta opção para atualizar a linha'
                                : 'Selecionar para importar'
                          }
                          className={`w-4 h-4 ${isUpdateMode ? 'rounded-full' : 'rounded'} border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45`}
                        />
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={variant.model}
                          onChange={(e) =>
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, model: e.target.value } : m,
                              ),
                            )
                          }
                          className={`w-full h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                            isDuplicate
                              ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                              : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                          }`}
                        />
                        {isDuplicate && duplicateMatch && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <Ban className="w-3 h-3 shrink-0" />
                            Já cadastrada ({duplicateMatch.brand} {duplicateMatch.model}) —
                            importação bloqueada
                          </span>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={100}
                          max={1000}
                          step={5}
                          value={variant.power_wp}
                          onChange={(e) => {
                            const val = Math.max(100, Math.round(Number(e.target.value) || 0));
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, power_wp: val } : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={14}
                          max={29}
                          step={0.1}
                          value={variant.efficiency}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 22.5;
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, efficiency: val } : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={variant.technology}
                          onChange={(e) =>
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key
                                  ? { ...m, technology: e.target.value }
                                  : m,
                              ),
                            )
                          }
                          className="h-8 px-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        >
                          {MODULE_TECHNOLOGIES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatNumber(variant.temp_coeff_pmax, 2)}%/°C ·{' '}
                        {formatNumber(variant.area_m2, 2)} m² ·{' '}
                        {formatNumber(variant.weight_kg, 1)} kg
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : isBattery ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 w-10 text-center">
                    {isUpdateMode ? 'Usar' : 'Importar'}
                  </th>
                  <th className="py-2.5 px-3">Modelo da bateria</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                    Capacidade (kWh)
                  </th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Tensão (V)</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Química</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">DoD (%)</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Ciclos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {models.map((variant) => {
                  const duplicateMatch = duplicateByKey.get(variant.key);
                  const isDuplicate = Boolean(duplicateMatch);
                  const isChecked = variant.selected && !isDuplicate;

                  return (
                    <tr
                      key={variant.key}
                      onClick={() => {
                        if (isDuplicate) return;
                        toggleVariantSelection(variant.key);
                      }}
                      className={`transition-colors ${
                        isDuplicate
                          ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                          : isChecked
                            ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                      }`}
                    >
                      <td
                        className="py-3 px-4 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type={isUpdateMode ? 'radio' : 'checkbox'}
                          name={isUpdateMode ? 'datasheet-update-variant' : undefined}
                          checked={isChecked}
                          disabled={isDuplicate}
                          onChange={(e) => {
                            if (isDuplicate) return;
                            toggleVariantSelection(variant.key, e.target.checked);
                          }}
                          aria-label={
                            isDuplicate
                              ? `${variant.model} já cadastrada no banco`
                              : `Selecionar ${variant.model}`
                          }
                          className={`w-4 h-4 ${isUpdateMode ? 'rounded-full' : 'rounded'} border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45`}
                        />
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={variant.model}
                          onChange={(e) =>
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, model: e.target.value } : m,
                              ),
                            )
                          }
                          className={`w-full min-w-[160px] h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                            isDuplicate
                              ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                              : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                          }`}
                        />
                        {isDuplicate && duplicateMatch && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <Ban className="w-3 h-3 shrink-0" />
                            Já cadastrada ({duplicateMatch.brand} {duplicateMatch.model}) —
                            importação bloqueada
                          </span>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={0.5}
                          max={200}
                          step={0.01}
                          value={variant.capacity_kwh ?? 5.12}
                          onChange={(e) => {
                            const val = Math.max(0.5, Number(e.target.value) || 0.5);
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, capacity_kwh: val } : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={12}
                          max={1000}
                          step={0.1}
                          value={variant.battery_voltage_v ?? 51.2}
                          onChange={(e) => {
                            const val = Math.max(12, Number(e.target.value) || 51.2);
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key
                                  ? { ...m, battery_voltage_v: val }
                                  : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td className="py-2.5 px-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={variant.battery_chemistry ?? 'LiFePO4 (Lítio)'}
                          onChange={(e) =>
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key
                                  ? { ...m, battery_chemistry: e.target.value }
                                  : m,
                              ),
                            )
                          }
                          className="w-32 h-8 px-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={50}
                          max={100}
                          step={1}
                          value={variant.dod_pct ?? 90}
                          onChange={(e) => {
                            const val = Math.min(
                              100,
                              Math.max(50, Math.round(Number(e.target.value) || 90)),
                            );
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, dod_pct: val } : m,
                              ),
                            );
                          }}
                          className="w-16 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={500}
                          max={20000}
                          step={100}
                          value={variant.cycles ?? 6000}
                          onChange={(e) => {
                            const val = Math.max(
                              500,
                              Math.round(Number(e.target.value) || 6000),
                            );
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, cycles: val } : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 w-10 text-center">
                    {isUpdateMode ? 'Usar' : 'Importar'}
                  </th>
                  <th className="py-2.5 px-3">Modelo</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Pot. CA (kW)</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Máx. CC (kW)</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                    {equipmentType === 'micro' ? 'Entradas' : 'MPPTs'}
                  </th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Eficiência (%)</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Tensão / Fase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {models.map((variant) => {
                  const duplicateMatch = duplicateByKey.get(variant.key);
                  const isDuplicate = Boolean(duplicateMatch);
                  const isChecked = variant.selected && !isDuplicate;

                  return (
                    <tr
                      key={variant.key}
                      onClick={() => {
                        if (isDuplicate) return;
                        toggleVariantSelection(variant.key);
                      }}
                      className={`transition-colors ${
                        isDuplicate
                          ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                          : isChecked
                            ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                      }`}
                    >
                      <td
                        className="py-3 px-4 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type={isUpdateMode ? 'radio' : 'checkbox'}
                          name={isUpdateMode ? 'datasheet-update-variant' : undefined}
                          checked={isChecked}
                          disabled={isDuplicate}
                          onChange={(e) => {
                            if (isDuplicate) return;
                            toggleVariantSelection(variant.key, e.target.checked);
                          }}
                          aria-label={
                            isDuplicate
                              ? `${variant.model} já cadastrado no banco`
                              : `Selecionar ${variant.model}`
                          }
                          className={`w-4 h-4 ${isUpdateMode ? 'rounded-full' : 'rounded'} border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45`}
                        />
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={variant.model}
                          onChange={(e) =>
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, model: e.target.value } : m,
                              ),
                            )
                          }
                          className={`w-full min-w-[160px] h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                            isDuplicate
                              ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                              : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                          }`}
                        />
                        {isDuplicate && duplicateMatch && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <Ban className="w-3 h-3 shrink-0" />
                            Já cadastrado ({duplicateMatch.brand} {duplicateMatch.model}) —
                            importação bloqueada
                          </span>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={0.2}
                          max={250}
                          step={0.05}
                          value={variant.nominal_power_kw ?? 5}
                          onChange={(e) => {
                            const val = Math.max(0.2, Number(e.target.value) || 0.2);
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, nominal_power_kw: val } : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs font-semibold tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={0.2}
                          max={400}
                          step={0.05}
                          value={variant.max_dc_power_kw ?? 6.5}
                          onChange={(e) => {
                            const val = Math.max(0.2, Number(e.target.value) || 0.2);
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, max_dc_power_kw: val } : m,
                              ),
                            );
                          }}
                          className="w-20 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={1}
                          max={24}
                          step={1}
                          value={variant.mppt_count ?? 2}
                          onChange={(e) => {
                            const val = Math.max(1, Math.round(Number(e.target.value) || 1));
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key ? { ...m, mppt_count: val } : m,
                              ),
                            );
                          }}
                          className="w-14 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={90}
                          max={99.8}
                          step={0.1}
                          value={variant.inverter_efficiency_pct ?? 98}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 98;
                            onChangeModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key
                                  ? { ...m, inverter_efficiency_pct: val }
                                  : m,
                              ),
                            );
                          }}
                          className="w-16 h-8 px-2 text-center text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                        />
                      </td>
                      <td
                        className="py-2.5 px-2.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <select
                            value={variant.voltage ?? '220V'}
                            onChange={(e) =>
                              onChangeModels((prev) =>
                                prev.map((m) =>
                                  m.key === variant.key
                                    ? {
                                        ...m,
                                        voltage: e.target.value as '127V' | '220V' | '380V',
                                      }
                                    : m,
                                ),
                              )
                            }
                            className="h-8 px-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                          >
                            <option value="127V">127V</option>
                            <option value="220V">220V</option>
                            <option value="380V">380V</option>
                          </select>
                          <select
                            value={variant.phase ?? 'monofasico'}
                            onChange={(e) =>
                              onChangeModels((prev) =>
                                prev.map((m) =>
                                  m.key === variant.key
                                    ? {
                                        ...m,
                                        phase: e.target.value as
                                          | 'monofasico'
                                          | 'trifasico',
                                      }
                                    : m,
                                ),
                              )
                            }
                            className="h-8 px-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded focus:outline-none focus:border-orange-600"
                          >
                            <option value="monofasico">Mono</option>
                            <option value="trifasico">Tri</option>
                          </select>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {allAlreadyRegistered ? 'Fechar' : 'Cancelar'}
          </button>

          <button
            type="button"
            disabled={saving || selectedCount === 0 || !brand.trim()}
            onClick={() => void onSaveSelected()}
            className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md transition-colors"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : allAlreadyRegistered ? (
              <Ban className="w-3.5 h-3.5" />
            ) : isUpdateMode ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            {saving
              ? isUpdateMode
                ? 'Atualizando no banco...'
                : 'Salvando no banco...'
              : allAlreadyRegistered
                ? models.length === 1
                  ? 'Equipamento já cadastrado'
                  : 'Todos os modelos já cadastrados'
                : isUpdateMode
                  ? `Atualizar ${labels.singular} no banco`
                  : selectedCount === 1
                    ? `Cadastrar 1 ${labels.singular} no banco`
                    : `Cadastrar ${selectedCount} ${labels.plural} no banco`}
          </button>
        </div>
      </div>
    </div>
  );
}

interface DatasheetPreviewModalProps {
  item: DatasheetPreviewItem | null;
  onClose: () => void;
}

export function DatasheetPreviewModal({ item, onClose }: DatasheetPreviewModalProps) {
  if (!item) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Datasheet de ${item.title}`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {item.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {item.fileName}
              {item.sizeBytes ? ` · ${formatFileSize(item.sizeBytes)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={item.dataUrl}
              download={item.fileName}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar visualização do datasheet"
              className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-[65vh] bg-slate-100 dark:bg-slate-950 overflow-auto flex items-center justify-center p-2">
          {item.mimeType === 'application/pdf' ? (
            <iframe
              src={item.dataUrl}
              title={item.fileName}
              className="w-full h-[72vh] rounded border border-slate-200 dark:border-slate-800 bg-white"
            />
          ) : (
            <img
              src={item.dataUrl}
              alt={item.fileName}
              className="max-w-full max-h-[72vh] object-contain rounded"
            />
          )}
        </div>
      </div>
    </div>
  );
}
