import { ArrowRight } from 'lucide-react';
import { SolarCalculationResult } from '../types';
import { formatBRL, formatNumber } from '../utils/solarEngine';

interface KpiSummaryStripProps {
  result: SolarCalculationResult;
  financingMonths: number;
  pricingValidated?: boolean;
  onNavigatePricing?: () => void;
}

export function KpiSummaryStrip({
  result,
  financingMonths,
  pricingValidated = true,
  onNavigatePricing,
}: KpiSummaryStripProps) {
  const modulePowerWp = result.selectedModule.power_wp ?? 585;
  const paybackText =
    result.paybackTotalYears >= 25
      ? '> 25 anos'
      : result.paybackMonthsRemainder === 0
        ? `${result.paybackYears} anos`
        : `${result.paybackYears}a ${result.paybackMonthsRemainder}m`;

  return (
    <section
      aria-label="Resumo automático do dimensionamento"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xs grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden"
    >
      {/* 1. Potência */}
      <div className="px-3.5 py-2.5 flex flex-col justify-between">
        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Potência do sistema
        </p>
        <div className="mt-0.5 flex items-baseline gap-1.5">
          <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
            {formatNumber(result.installedPowerKwp, 2)}
          </span>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">kWp</span>
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
          {result.moduleCount > 0 ? (
            <>
              {result.moduleCount} placas × {modulePowerWp} Wp · {result.inverterQty}{' '}
              {result.inverterTopology === 'microinversor'
                ? 'micro(s)'
                : result.isHybrid
                  ? 'híbrido'
                  : 'inv.'}
              {result.isHybrid && result.batteryTotalKwh > 0
                ? ` · ${formatNumber(result.batteryTotalKwh, 1)} kWh bat.`
                : ''}
            </>
          ) : (
            'Informe o consumo na etapa 1'
          )}
        </p>
      </div>

      {/* 2. Geração */}
      <div className="px-3.5 py-2.5 flex flex-col justify-between">
        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Geração média estimada
        </p>
        <div className="mt-0.5 flex items-baseline gap-1.5">
          <span className="text-xl font-bold tracking-tight text-orange-700 dark:text-orange-400 tabular-nums">
            {formatNumber(result.estimatedMonthlyGenKwh, 0)}
          </span>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">kWh/mês</span>
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
          {result.moduleCount > 0
            ? `${formatNumber(result.estimatedAnnualGenKwh, 0)} kWh/ano · ${formatNumber(result.coveragePct, 0)}% do consumo`
            : 'Aguardando dados de consumo'}
        </p>
      </div>

      {/* 3. Valor financeiro (somente após validação na etapa Formação de preço) */}
      <div className="px-3.5 py-2.5 flex flex-col justify-between">
        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {pricingValidated
            ? result.usingExternalPrice
              ? 'Valor financeiro (Orner)'
              : 'Valor de referência'
            : 'Valor financeiro'}
        </p>
        {pricingValidated ? (
          <>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-xl font-bold tracking-tight text-indigo-700 dark:text-indigo-400 tabular-nums">
                {formatBRL(result.finalPrice, 2)}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {formatBRL(result.pricePerWp, 2)}/Wp · {financingMonths}x de{' '}
              {formatBRL(result.financingInstallment, 0)}
            </p>
          </>
        ) : (
          <>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                Aguardando formação de preço
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              {onNavigatePricing ? (
                <button
                  type="button"
                  onClick={onNavigatePricing}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                >
                  Validar na etapa 3
                  <ArrowRight className="w-3 h-3" />
                </button>
              ) : (
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Disponível após etapa 3
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* 4. Payback e economia (somente após validação na etapa Formação de preço) */}
      <div className="px-3.5 py-2.5 flex flex-col justify-between">
        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {pricingValidated ? 'Payback e economia' : 'Economia estimada'}
        </p>
        {pricingValidated ? (
          <>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums">
                {paybackText}
              </span>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                TIR {formatNumber(result.irrAnnualPct, 1)}% a.a.
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              Economia {formatBRL(result.monthlySavingsAvg, 0)}/mês · {formatBRL(result.savings25Years, 0)} em 25a
            </p>
          </>
        ) : (
          <>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                Aguardando formação de preço
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Economia, payback e TIR após etapa 3
            </p>
          </>
        )}
      </div>
    </section>
  );
}
