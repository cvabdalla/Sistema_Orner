import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Cpu,
  Hash,
  MapPin,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Zap,
} from 'lucide-react';
import {
  AneelTariffSnapshot,
  findDistributorTariff,
  getDistributorRenewalAlert,
  resolveDistributorForLocation,
} from '../services/aneelTariffService';
import {
  EconomyReportProfile,
  SolarGdRegime,
} from '../services/economyReportService';
import { BRAND_CATALOG, SolarPlant } from '../types/solar';
import {
  computePlantEconomySummary,
  formatPlantLocation,
} from '../utils/plantEconomyMetrics';
import { BrandLogo } from './BrandLogo';

interface EconomyPlantInfoPanelProps {
  plant: SolarPlant;
  profile: EconomyReportProfile;
  aneelSnapshot?: AneelTariffSnapshot | null;
  syncingAneel?: boolean;
  onSyncAneel?: () => void;
  onUpdateProfile: (
    updater: (prev: EconomyReportProfile) => EconomyReportProfile,
  ) => void;
  onPullYearFromApi: () => void;
  pullingApi: boolean;
}

const fmtNum = (val: number, decimals = 2) =>
  (val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const fmtCurrency = (val: number, decimals = 2) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val || 0);

function formatIsoDateBr(iso?: string): string {
  if (!iso || iso.length < 10) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export const EconomyPlantInfoPanel: React.FC<EconomyPlantInfoPanelProps> = ({
  plant,
  profile,
  aneelSnapshot = null,
  syncingAneel = false,
  onSyncAneel,
  onUpdateProfile,
  onPullYearFromApi,
  pullingApi,
}) => {
  const autoDistributorCode = resolveDistributorForLocation(
    plant.city,
    plant.state,
  );
  const selectedDistributorCode =
    profile.distributorCode || autoDistributorCode;
  const matchedDistributor = findDistributorTariff(
    aneelSnapshot,
    selectedDistributorCode,
    plant.city,
    plant.state,
  );
  const renewalAlert = getDistributorRenewalAlert(matchedDistributor);

  const summary = computePlantEconomySummary(
    plant,
    profile,
    null,
    matchedDistributor?.grossTariffBrlPerKwh ?? null,
  );
  const brandMeta = BRAND_CATALOG[plant.brand];

  const isAutoAneel =
    profile.tariffSource !== 'manual' && profile.tariffSource !== 'bill';
  const activeGdRegime: SolarGdRegime = profile.gdRegime ?? 'gd2';

  const techRows: Array<{ label: string; value: string; icon: React.ReactNode }> = [
    {
      label: 'Nome da Usina',
      value: plant.plantName || plant.clientName || '—',
      icon: <Zap className="w-4 h-4 text-orange-500" />,
    },
    {
      label: 'Cliente / Titular',
      value: plant.clientName || profile.clientName || '—',
      icon: <CheckCircle2 className="w-4 h-4 text-slate-400" />,
    },
    {
      label: 'Localização',
      value: formatPlantLocation(plant.city, plant.state) || 'Não informada',
      icon: <MapPin className="w-4 h-4 text-slate-400" />,
    },
    {
      label: 'Portal / Fabricante',
      value: `${brandMeta?.name ?? plant.brand} (${brandMeta?.portal ?? plant.portalName})`,
      icon: <BrandLogo brand={plant.brand} size="xs" />,
    },
    {
      label: 'Modelo do Inversor',
      value: plant.inverterModel || '—',
      icon: <Cpu className="w-4 h-4 text-slate-400" />,
    },
    {
      label: 'Número de Série',
      value: plant.serialNumber || '—',
      icon: <Hash className="w-4 h-4 text-slate-400" />,
    },
    {
      label: 'Datalogger / ECU',
      value: plant.dataloggerId || '—',
      icon: <Radio className="w-4 h-4 text-slate-400" />,
    },
    {
      label: 'Última Sincronização',
      value: plant.lastSyncAt
        ? new Date(plant.lastSyncAt).toLocaleString('pt-BR')
        : '—',
      icon: <RefreshCw className="w-4 h-4 text-slate-400" />,
    },
  ];

  const handleSelectDistributor = (newCode: string) => {
    const found = findDistributorTariff(aneelSnapshot, newCode);
    onUpdateProfile((p) => {
      const nextTariff =
        p.tariffSource !== 'manual' && p.tariffSource !== 'bill' && found
          ? found.grossTariffBrlPerKwh
          : p.defaultTariff;
      return {
        ...p,
        distributorCode: newCode,
        tariffSource: p.tariffSource ?? 'aneel',
        defaultTariff: nextTariff,
        months:
          p.tariffSource !== 'manual' && p.tariffSource !== 'bill' && found
            ? p.months.map((m) =>
                m.sourceFileName ? m : { ...m, tariff: found.grossTariffBrlPerKwh },
              )
            : p.months,
      };
    });
  };

  const handleSwitchToAutoAneel = () => {
    const aneelTariff = matchedDistributor?.grossTariffBrlPerKwh;
    onUpdateProfile((p) => ({
      ...p,
      distributorCode: selectedDistributorCode,
      tariffSource: 'aneel',
      defaultTariff: aneelTariff && aneelTariff > 0 ? aneelTariff : p.defaultTariff,
      months:
        aneelTariff && aneelTariff > 0
          ? p.months.map((m) =>
              m.sourceFileName ? m : { ...m, tariff: aneelTariff },
            )
          : p.months,
    }));
  };

  return (
    <div className="space-y-4">
      {/* Alarm / Fault Notice if present */}
      {(plant.status !== 'online' || plant.faultMessage || plant.faultCode) && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
              Status atual: {summary.statusLabel}
              {plant.faultCode ? ` · Código ${plant.faultCode}` : ''}
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
              {plant.faultMessage ||
                'Esta usina reportou indisponibilidade ou alerta na última sincronização do portal.'}
            </p>
          </div>
        </div>
      )}

      {/* Technical Specification Sheet */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Ficha Técnica &amp; Integração
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dados sincronizados diretamente do portal {brandMeta?.portal ?? plant.portalName}.
            </p>
          </div>
          <button
            type="button"
            onClick={onPullYearFromApi}
            disabled={pullingApi}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:bg-orange-600 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${pullingApi ? 'animate-spin' : ''}`} />
            {pullingApi ? 'Importando histórico...' : 'Sincronizar Histórico Anual'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {techRows.map((row) => (
            <div
              key={row.label}
              className="flex items-start gap-3 p-3 rounded-lg bg-slate-50/70 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800"
            >
              <div className="mt-0.5 shrink-0">{row.icon}</div>
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {row.label}
                </span>
                <span className="block text-xs font-bold text-slate-900 dark:text-white mt-0.5 break-words">
                  {row.value}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Financial, ANEEL Tariff & 2027 Regulatory Parameters */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-orange-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Tarifa ANEEL, Distribuidora e Regras 2027
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Atualização automática pela base oficial da ANEEL com preparo para Fio B (75%) e CBS em 2027.
              </p>
            </div>
          </div>

          {onSyncAneel && (
            <button
              type="button"
              onClick={onSyncAneel}
              disabled={syncingAneel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200/80 dark:border-sky-800/60 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingAneel ? 'animate-spin' : ''}`} />
              {syncingAneel ? 'Atualizando ANEEL...' : 'Atualizar Tarifas ANEEL'}
            </button>
          )}
        </div>

        {/* Row 1: Display Name, kWp, Distributor */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nome exibido no Relatório
            </label>
            <input
              type="text"
              value={profile.clientName}
              onChange={(e) =>
                onUpdateProfile((p) => ({ ...p, clientName: e.target.value }))
              }
              placeholder={plant.plantName || plant.clientName}
              className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Potência Instalada (kWp)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={profile.installedKwp}
              onChange={(e) =>
                onUpdateProfile((p) => ({
                  ...p,
                  installedKwp: Math.max(0, parseFloat(e.target.value) || 0),
                }))
              }
              className="w-full px-3 py-2 rounded-lg text-xs font-semibold tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
            <span className="block text-[11px] text-slate-400 mt-1 tabular-nums">
              Portal informa: {fmtNum(plant.installedKwp, 2)} kWp
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Distribuidora (ANEEL)
            </label>
            <select
              value={selectedDistributorCode}
              onChange={(e) => handleSelectDistributor(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            >
              {(aneelSnapshot?.distributors || []).length > 0 ? (
                aneelSnapshot!.distributors.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.displayName} ({d.uf}) — {fmtCurrency(d.grossTariffBrlPerKwh)}/kWh
                  </option>
                ))
              ) : (
                <option value={selectedDistributorCode}>
                  {selectedDistributorCode} (sincronizando...)
                </option>
              )}
            </select>
            <span className="block text-[11px] text-slate-400 mt-1">
              Sugerida por {formatPlantLocation(plant.city, plant.state) || 'UF'}:{' '}
              <strong className="text-slate-600 dark:text-slate-300">
                {autoDistributorCode}
              </strong>
            </span>
          </div>
        </div>

        {/* Row 2: Tariff Source Mode + Tariff Value + GD Regime */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Modo de Atualização da Tarifa
            </span>
            <div className="inline-flex w-full rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={handleSwitchToAutoAneel}
                className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  isAutoAneel
                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Automática ANEEL
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile((p) => ({
                    ...p,
                    tariffSource: 'manual',
                    defaultTariff: summary.tariffBrl,
                  }))
                }
                className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  !isAutoAneel
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {profile.tariffSource === 'bill' ? 'Fatura PDF' : 'Manual'}
              </button>
            </div>
            <span className="block text-[11px] text-slate-400 mt-1">
              {isAutoAneel
                ? 'Atualiza sozinha quando a ANEEL homologa reajustes.'
                : profile.tariffSource === 'bill'
                ? 'Extraída da última fatura em PDF enviada.'
                : 'Valor fixado manualmente (não é sobrescrito pela ANEEL).'}
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Tarifa Aplicada (R$/kWh)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={isAutoAneel ? summary.tariffBrl : profile.defaultTariff}
              onChange={(e) => {
                const parsed = Math.max(0, parseFloat(e.target.value) || 0);
                onUpdateProfile((p) => ({
                  ...p,
                  tariffSource: 'manual',
                  defaultTariff: parsed,
                }));
              }}
              className="w-full px-3 py-2 rounded-lg text-xs font-semibold tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
            <span className="block text-[11px] text-slate-400 mt-1 tabular-nums">
              {matchedDistributor
                ? `ANEEL (${matchedDistributor.displayName}): ${fmtCurrency(matchedDistributor.grossTariffBrlPerKwh)}/kWh`
                : 'Tarifa usada na Visão Geral e no Relatório PDF'}
            </span>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Enquadramento Lei 14.300 (GD)
            </span>
            <div className="inline-flex w-full rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile((p) => ({ ...p, gdRegime: 'gd2' }))
                }
                className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  activeGdRegime === 'gd2'
                    ? 'bg-white dark:bg-slate-700 text-orange-600 dark:text-orange-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                GD II (Fio B)
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile((p) => ({ ...p, gdRegime: 'gd1' }))
                }
                className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  activeGdRegime === 'gd1'
                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                GD I (Isento 2045)
              </button>
            </div>
            <span className="block text-[11px] text-slate-400 mt-1">
              {activeGdRegime === 'gd1'
                ? 'Direito adquirido (protocolo até 07/01/2023): isento de Fio B até 2045.'
                : 'Fio B sobe de 60% (2026) para 75% em 01/01/2027 sobre energia compensada.'}
            </span>
          </div>
        </div>

        {/* Live ANEEL Official Composition Card */}
        {matchedDistributor && (
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Composição Oficial ANEEL — {matchedDistributor.displayName} ({matchedDistributor.uf})
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Vigência: {formatIsoDateBr(matchedDistributor.validFrom)} a{' '}
                {formatIsoDateBr(matchedDistributor.validUntil)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="bg-white dark:bg-slate-900 rounded-md border border-slate-200/70 dark:border-slate-700 px-3 py-2">
                <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  TUSD + TE (líquida)
                </span>
                <span className="block font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {fmtCurrency(matchedDistributor.netTariffBrlPerKwh, 4)}/kWh
                </span>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-md border border-slate-200/70 dark:border-slate-700 px-3 py-2">
                <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Tributos ({matchedDistributor.icmsPct}% ICMS + {matchedDistributor.federalTaxLabel})
                </span>
                <span className="block font-bold text-sky-700 dark:text-sky-400 tabular-nums mt-0.5">
                  {fmtCurrency(matchedDistributor.grossTariffBrlPerKwh)}/kWh final
                </span>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-md border border-slate-200/70 dark:border-slate-700 px-3 py-2">
                <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Fio B Lei 14.300 ({activeGdRegime === 'gd1' ? 'GD I' : 'GD II'})
                </span>
                <span className="block font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {activeGdRegime === 'gd1'
                    ? 'Isento (0%)'
                    : `${matchedDistributor.fioBActivePct}% · ~${fmtCurrency(matchedDistributor.fioBImpactBrlPerKwh, 3)}/kWh`}
                </span>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-md border border-slate-200/70 dark:border-slate-700 px-3 py-2">
                <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Resolução ANEEL
                </span>
                <span className="block font-semibold text-slate-700 dark:text-slate-300 truncate mt-0.5" title={matchedDistributor.resolution}>
                  {matchedDistributor.resolution}
                </span>
              </div>
            </div>

            {renewalAlert && (
              <div className="flex items-start gap-2 pt-1 text-xs text-amber-800 dark:text-amber-300">
                <CalendarClock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{renewalAlert.message}</span>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
