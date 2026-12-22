import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CashflowYearPoint, QuoteFormState, SolarCalculationResult } from '../types';
import { formatBRL, formatNumber } from '../utils/solarEngine';

interface FinancialAnalysisViewProps {
  formState: QuoteFormState;
  result: SolarCalculationResult;
  readOnly?: boolean;
  onChange: (updater: (prev: QuoteFormState) => QuoteFormState) => void;
}

const FINANCING_TERMS = [36, 48, 60, 72, 84];

export function FinancialAnalysisView({
  formState,
  result,
  readOnly = false,
  onChange,
}: FinancialAnalysisViewProps) {
  const updateFinancial = <K extends keyof QuoteFormState['financial']>(
    key: K,
    value: QuoteFormState['financial'][K],
  ) => {
    if (readOnly) return;
    onChange((prev) => ({
      ...prev,
      financial: {
        ...prev.financial,
        [key]: value,
      },
    }));
  };

  const inputBase =
    'w-full h-8 px-2.5 text-xs tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:border-orange-600 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 disabled:text-slate-600 dark:disabled:text-slate-300';

  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        {/* Premissas Regulatórias e Financiamento */}
        <fieldset
          disabled={readOnly}
          className="lg:col-span-4 min-w-0 border-0 p-0 m-0"
        >
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Premissas tarifárias e Lei 14.300
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Parâmetros de compensação GD II e simulação de crédito
            </p>
          </div>

          <div className="p-3.5 space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={formState.financial.applyLei14300}
                onChange={(e) => updateFinancial('applyLei14300', e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600"
              />
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Aplicar regra de transição Lei 14.300 (GD II)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formState.financial.applyLei14300
                    ? `Escadinha automática do Fio B: ${
                        (result.referenceStartYear ?? 2026) <= 2026
                          ? '2026 (60%) → 2027 (75%) → 2028 (90%) → 2029+ (100%)'
                          : (result.referenceStartYear ?? 2026) === 2027
                            ? '2027 (75%) → 2028 (90%) → 2029+ (100%)'
                            : (result.referenceStartYear ?? 2026) === 2028
                              ? '2028 (90%) → 2029+ (100%)'
                              : '100% do Fio B vigente'
                      }`
                    : 'Desativado — simulação sem cobrança de Fio B (GD I / isenção)'}
                </div>
              </div>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="fin-fiob"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Parcela Fio B (%)
                </label>
                <input
                  id="fin-fiob"
                  type="number"
                  min="0"
                  max="50"
                  step="1"
                  value={formState.financial.fioBPct}
                  onChange={(e) =>
                    updateFinancial('fioBPct', Math.max(0, Number(e.target.value) || 0))
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label
                  htmlFor="fin-sim"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Simultaneidade (%)
                </label>
                <input
                  id="fin-sim"
                  type="number"
                  min="5"
                  max="90"
                  step="5"
                  value={formState.financial.simultaneityPct}
                  onChange={(e) =>
                    updateFinancial(
                      'simultaneityPct',
                      Math.min(90, Math.max(5, Number(e.target.value) || 30)),
                    )
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label
                  htmlFor="fin-cip"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Iluminação CIP (R$)
                </label>
                <input
                  id="fin-cip"
                  type="number"
                  min="0"
                  step="5"
                  value={formState.financial.cipMonthly}
                  onChange={(e) =>
                    updateFinancial('cipMonthly', Math.max(0, Number(e.target.value) || 0))
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label
                  htmlFor="fin-inf"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Inflação energia (% a.a.)
                </label>
                <input
                  id="fin-inf"
                  type="number"
                  min="0"
                  max="20"
                  step="0.5"
                  value={formState.financial.energyInflationPct}
                  onChange={(e) =>
                    updateFinancial(
                      'energyInflationPct',
                      Math.max(0, Number(e.target.value) || 0),
                    )
                  }
                  className={inputBase}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Perfil do payback:
              </span>
              <div className="flex items-center gap-1">
                {[
                  { label: 'Simples (0%)', value: 0 },
                  { label: 'Conservador (4%)', value: 4 },
                  { label: 'Histórico (7,5%)', value: 7.5 },
                ].map((preset) => {
                  const isActive =
                    Math.abs(formState.financial.energyInflationPct - preset.value) < 0.05;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => updateFinancial('energyInflationPct', preset.value)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                        isActive
                          ? 'bg-orange-50 dark:bg-orange-950/50 border-orange-300 dark:border-orange-700 text-orange-700 dark:text-orange-300'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Simulador de Financiamento */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Simulador de financiamento
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Tabela Price
                </span>
              </div>

              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
                {FINANCING_TERMS.map((term) => {
                  const active = formState.financial.financingMonths === term;
                  return (
                    <button
                      key={term}
                      type="button"
                      onClick={() => updateFinancial('financingMonths', term)}
                      className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                        active
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {term}x
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="fin-rate"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Taxa de juros mensal (% a.m.)
                </label>
                <input
                  id="fin-rate"
                  type="number"
                  min="0"
                  max="5"
                  step="0.05"
                  value={formState.financial.financingRateMonthlyPct}
                  onChange={(e) =>
                    updateFinancial(
                      'financingRateMonthlyPct',
                      Math.max(0, Number(e.target.value) || 0),
                    )
                  }
                  className={inputBase}
                />
              </div>

              <div className="pt-2 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Parcela estimada ({formState.financial.financingMonths}x)
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatBRL(result.financingInstallment, 2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Economia média mensal (ano 1)
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatBRL(result.monthlySavingsAvg, 2)}
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">
                    Fatura média sem vs. com solar
                  </span>
                  <span className="tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBRL(result.avgBillWithoutSolar, 0)} →{' '}
                    {formatBRL(result.avgBillWithSolar, 0)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
        </fieldset>

        {/* Gráfico Fluxo de Caixa 25 Anos */}
        <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Fluxo de caixa acumulado (25 anos)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Lucro líquido acumulado de{' '}
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatBRL(result.netProfit25Years, 0)}
                </span>{' '}
                · ROI de {formatNumber(result.roi25YearsPct, 0)}% · Degradação{' '}
                {formState.financial.annualDegradationPct}%/ano
              </p>
            </div>
            <div className="text-right text-xs tabular-nums text-slate-600 dark:text-slate-400">
              Retorno no ano {Math.min(25, Math.ceil(result.paybackTotalYears))}
            </div>
          </div>

          <div className="p-3.5">
            <div style={{ width: '100%', height: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={result.cashflow25Years}
                  margin={{ top: 10, right: 12, left: 6, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="cashflowFillOrner" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="rgba(148, 163, 184, 0.25)"
                  />
                  <XAxis
                    dataKey="year"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    tickFormatter={(y: number) => `Ano ${y}`}
                    interval={2}
                    axisLine={{ stroke: 'rgba(148, 163, 184, 0.3)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) =>
                      v === 0
                        ? 'R$ 0'
                        : `${v > 0 ? '' : '-'}R$ ${formatNumber(Math.abs(v) / 1000, 0)}k`
                    }
                  />
                  <ReferenceLine
                    y={0}
                    stroke="#64748b"
                    strokeDasharray="4 4"
                    strokeWidth={1.2}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0].payload as CashflowYearPoint;
                      return (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2.5 shadow-sm text-xs">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                            Ano {pt.year}
                            {pt.calendarYear ? ` (${pt.calendarYear})` : ''} · Tarifa{' '}
                            {formatBRL(pt.tariff, 2)}/kWh
                          </p>
                          <div className="space-y-1 tabular-nums">
                            {formState.financial.applyLei14300 &&
                              typeof pt.fioBTransitionPct === 'number' && (
                                <div className="flex justify-between gap-4">
                                  <span className="font-sans text-slate-600 dark:text-slate-400">
                                    Escadinha Fio B
                                  </span>
                                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                                    {pt.fioBTransitionPct}%
                                  </span>
                                </div>
                              )}
                            <div className="flex justify-between gap-4">
                              <span className="font-sans text-slate-600 dark:text-slate-400">
                                Geração anual
                              </span>
                              <span className="text-slate-900 dark:text-slate-100">
                                {formatNumber(pt.generationKwh, 0)} kWh
                              </span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="font-sans text-slate-600 dark:text-slate-400">
                                Economia no ano
                              </span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                {formatBRL(pt.annualSavingsR, 0)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
                              <span className="font-sans text-slate-600 dark:text-slate-400">
                                Saldo líquido
                              </span>
                              <span
                                className={`font-semibold ${
                                  pt.netCashflowR >= 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {formatBRL(pt.netCashflowR, 0)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="netCashflowR"
                    name="Saldo acumulado"
                    stroke="#059669"
                    strokeWidth={2}
                    fill="url(#cashflowFillOrner)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      </div>

      {/* Tabela Mensal Detalhada */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Simulação energética e tarifária mês a mês (ano 1)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Balanço mensal considerando sazonalidade solar local, custo de disponibilidade e Lei 14.300
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Mês</th>
                <th className="py-2.5 px-3 text-right">HSP (kWh/m²)</th>
                <th className="py-2.5 px-3 text-right">Geração (kWh)</th>
                <th className="py-2.5 px-3 text-right">Consumo (kWh)</th>
                <th className="py-2.5 px-3 text-right">Saldo (kWh)</th>
                <th className="py-2.5 px-3 text-right">Conta sem solar</th>
                <th className="py-2.5 px-3 text-right">Conta com solar</th>
                <th className="py-2.5 px-5 text-right">Economia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm tabular-nums">
              {result.monthlyData.map((row) => (
                <tr key={row.month} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-5 font-sans font-medium text-slate-900 dark:text-slate-100">
                    {row.month}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-400">
                    {formatNumber(row.hsp, 2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-medium text-orange-700 dark:text-orange-400">
                    {formatNumber(row.generationKwh, 0)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                    {formatNumber(row.consumptionKwh, 0)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right ${
                      row.balanceKwh >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {row.balanceKwh >= 0 ? '+' : ''}
                    {formatNumber(row.balanceKwh, 0)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-400">
                    {formatBRL(row.billWithoutSolar, 2)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                    {formatBRL(row.billWithSolar, 2)}
                  </td>
                  <td className="py-2.5 px-5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatBRL(row.savingsR, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs sm:text-sm font-semibold tabular-nums">
                <td className="py-3 px-5 font-sans text-slate-900 dark:text-slate-100">
                  Total anual
                </td>
                <td className="py-3 px-3 text-right text-slate-600 dark:text-slate-400">
                  {formatNumber(result.annualHsp, 2)}
                </td>
                <td className="py-3 px-3 text-right text-orange-700 dark:text-orange-400">
                  {formatNumber(result.estimatedAnnualGenKwh, 0)}
                </td>
                <td className="py-3 px-3 text-right text-slate-800 dark:text-slate-200">
                  {formatNumber(result.effectiveAvgConsumptionKwh * 12, 0)}
                </td>
                <td className="py-3 px-3 text-right text-slate-800 dark:text-slate-200">
                  {result.estimatedAnnualGenKwh - result.effectiveAvgConsumptionKwh * 12 >= 0
                    ? '+'
                    : ''}
                  {formatNumber(
                    result.estimatedAnnualGenKwh - result.effectiveAvgConsumptionKwh * 12,
                    0,
                  )}
                </td>
                <td className="py-3 px-3 text-right text-slate-700 dark:text-slate-300">
                  {formatBRL(result.avgBillWithoutSolar * 12, 2)}
                </td>
                <td className="py-3 px-3 text-right text-slate-800 dark:text-slate-200">
                  {formatBRL(result.avgBillWithSolar * 12, 2)}
                </td>
                <td className="py-3 px-5 text-right text-emerald-700 dark:text-emerald-400">
                  {formatBRL(result.firstYearSavings, 2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
