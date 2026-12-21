import React from 'react';
import {
  ComputedReportMetrics,
  EconomyReportProfile,
  getAccountsForMonth,
} from '../services/economyReportService';

interface EconomyReportSheetProps {
  profile: EconomyReportProfile;
  metrics: ComputedReportMetrics;
  companyLogo?: string | null;
  reportSubtitle?: string;
  reportFooterLabel?: string;
}

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);

const fmtNum = (val: number, decimals = 1) =>
  (val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const fmtInt = (val: number) =>
  Math.round(val || 0).toLocaleString('pt-BR');

export const EconomyReportSheet: React.FC<EconomyReportSheetProps> = ({
  profile,
  metrics,
  companyLogo,
  reportSubtitle,
  reportFooterLabel,
}) => {
  const {
    referenceMonthLabel,
    currentMonth,
    yearlyBars,
    yearTotalEconomyBrl,
    yearTotalGenerationMwh,
    historyRows,
    historyTotalGenerationKwh,
    historyAveragePerformancePct,
    historyTotalEconomyBrl,
    environmental,
    accountsSummary,
  } = metrics;

  // --- SVG Yearly Chart Geometry ---
  const maxYearVal = Math.max(
    1,
    ...yearlyBars.map((b) => Math.max(b.generationKwh, b.estimatedKwh)),
  );
  const useMwhAxis = maxYearVal >= 3000;
  const rawStep = maxYearVal / 4;
  const niceStep = useMwhAxis
    ? Math.max(1000, Math.ceil(rawStep / 1000) * 1000)
    : Math.max(100, Math.ceil(rawStep / 100) * 100);
  const yAxisMax = niceStep * 4;
  const yTicks = [0, 1, 2, 3, 4].map((i) => i * niceStep);

  const chartW = 740;
  const chartH = 220;
  const padLeft = 44;
  const padRight = 14;
  const padTop = 24;
  const padBottom = 28;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const slotW = plotW / 12;
  const barW = Math.min(34, slotW * 0.64);

  const getY = (val: number) =>
    padTop + plotH - Math.min(1, Math.max(0, val / yAxisMax)) * plotH;

  const estimatePolylinePoints = yearlyBars
    .map((b, idx) => {
      const cx = padLeft + idx * slotW + slotW / 2;
      const cy = getY(b.estimatedKwh);
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  // --- History Mini-Bars Geometry ---
  const maxHistoryVal = Math.max(
    1,
    ...historyRows.map((r) => Math.max(r.generationKwh, r.estimatedKwh)),
  );
  const rowH = 27;
  const miniBarW = 146;
  const miniSvgH = Math.max(rowH, historyRows.length * rowH);
  const miniEstimatePoints = historyRows
    .map((r, idx) => {
      const x = Math.min(
        miniBarW - 4,
        Math.max(4, (r.estimatedKwh / maxHistoryVal) * (miniBarW - 8)),
      );
      const y = idx * rowH + rowH / 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const activeAccounts = getAccountsForMonth(profile);
  const showAccounts =
    profile.showAccountsBreakdownInPdf && activeAccounts.length > 0;

  return (
    <div
      id="economy-report-print-root"
      className="w-full max-w-[820px] mx-auto bg-white text-slate-900 rounded-2xl shadow-xl border border-slate-200/80 overflow-hidden print:shadow-none print:border-0 print:rounded-none print:max-w-none print:w-full"
    >
      {/* Main Report Content */}
      <div className="px-7 sm:px-9 pt-7 pb-6 space-y-5">
        {/* 1. Header */}
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight leading-tight">
              {referenceMonthLabel}
            </h1>
            <p className="text-base font-bold text-slate-600 mt-0.5 truncate">
              {profile.clientName || 'Cliente Orner Energia Solar'}
            </p>
            {reportSubtitle && (
              <p className="text-[11px] font-semibold text-orange-600 mt-0.5">
                {reportSubtitle}
              </p>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-2.5">
            {companyLogo ? (
              <img
                src={companyLogo}
                alt="Orner Energia Solar"
                className="h-11 max-w-[165px] object-contain"
              />
            ) : (
              <div className="flex items-center gap-2">
                <svg viewBox="0 0 40 40" className="w-9 h-9 shrink-0" fill="none">
                  <circle cx="20" cy="20" r="10" fill="#F59E0B" />
                  <path
                    d="M20 3v5M20 32v5M3 20h5M32 20h5M8 8l3.5 3.5M28.5 28.5L32 32M32 8l-3.5 3.5M11.5 28.5L8 32"
                    stroke="#F97316"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="leading-none">
                  <span className="block text-xl font-black tracking-tight text-slate-700">
                    ORNER
                  </span>
                  <span className="block text-[9px] font-extrabold tracking-[0.14em] text-amber-600 mt-0.5">
                    ENERGIA SOLAR
                  </span>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* 2. Hero Savings Banner + Generation & Performance Cards */}
        <div className="grid grid-cols-12 gap-3.5 items-stretch">
          {/* Yellow Highlight Card */}
          <div className="col-span-12 sm:col-span-8 relative rounded-2xl bg-gradient-to-br from-[#FEF08A] via-[#FDE047] to-[#FACC15] px-6 py-4 flex flex-col justify-between overflow-hidden shadow-xs">
            <p className="text-[13px] font-semibold text-slate-800">
              Parabéns! Neste mês você economizou
            </p>
            <div className="my-2 text-center sm:text-left">
              <span className="text-3xl sm:text-[34px] font-black tabular-nums text-slate-950 tracking-tight leading-none">
                {fmtCurrency(currentMonth.economyBrl)}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-slate-700 tabular-nums">
              Cálculo usando {fmtCurrency(currentMonth.tariff)} de tarifa.
            </p>

            {/* Vector Banknote Stack Accent */}
            <svg
              viewBox="0 0 92 64"
              className="w-20 h-14 absolute right-3 bottom-1.5 opacity-95 pointer-events-none"
              fill="none"
            >
              <g transform="rotate(-12 46 32)">
                <rect x="8" y="20" width="66" height="32" rx="5" fill="#15803D" />
                <rect x="14" y="13" width="66" height="32" rx="5" fill="#22C55E" stroke="#166534" strokeWidth="1.5" />
                <rect x="20" y="18" width="54" height="22" rx="3" fill="#86EFAC" />
                <circle cx="47" cy="29" r="7" fill="#16A34A" />
                <rect x="40" y="13" width="14" height="32" fill="#FDE047" fillOpacity="0.9" />
              </g>
            </svg>
          </div>

          {/* Right Stacked Metric Cards */}
          <div className="col-span-12 sm:col-span-4 flex sm:flex-col gap-3">
            <div className="flex-1 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 flex flex-col items-center justify-center text-center shadow-2xs">
              <span className="text-xs font-semibold text-slate-500">
                Geração
              </span>
              <span className="text-lg font-black tabular-nums text-slate-900 mt-0.5 leading-tight">
                {fmtNum(currentMonth.generationKwh, 2)} kWh
              </span>
            </div>

            <div className="flex-1 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 flex flex-col items-center justify-center text-center shadow-2xs">
              <span className="text-xs font-semibold text-slate-500">
                Desemp.
              </span>
              <span className="text-lg font-black tabular-nums text-slate-900 mt-0.5 leading-tight">
                {fmtNum(currentMonth.performancePct, 1)} %
              </span>
            </div>
          </div>
        </div>

        {/* 3. Annual Production vs Estimate Chart (Pure Vector SVG) */}
        <div className="pt-1">
          <div className="w-full">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-auto block"
              role="img"
              aria-label="Gráfico anual de produção versus estimativa"
            >
              {/* Unit label */}
              <text
                x={padLeft - 6}
                y={13}
                textAnchor="end"
                fill="#64748B"
                fontSize="10.5"
                fontWeight="700"
              >
                {useMwhAxis ? 'MWh' : 'kWh'}
              </text>

              {/* Horizontal Grid Lines & Y-Axis Labels */}
              {yTicks.map((tick) => {
                const y = getY(tick);
                const label = useMwhAxis
                  ? fmtNum(tick / 1000, tick % 1000 === 0 ? 0 : 1)
                  : fmtInt(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartW - padRight}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10.5"
                      fontWeight="600"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {/* Dashed Estimate Line */}
              <polyline
                fill="none"
                stroke="#6366F1"
                strokeWidth="1.8"
                strokeDasharray="4 4"
                points={estimatePolylinePoints}
              />

              {/* Orange Production Bars */}
              {yearlyBars.map((bar, idx) => {
                const cx = padLeft + idx * slotW + slotW / 2;
                const x = cx - barW / 2;
                const y = getY(bar.generationKwh);
                const h = Math.max(0, padTop + plotH - y);
                const isRefMonth = bar.monthNum === metrics.referenceMonthNum;

                return (
                  <g key={bar.label}>
                    {bar.generationKwh > 0 && (
                      <>
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx="5"
                          fill={isRefMonth ? '#EA580C' : '#FF6B00'}
                        />
                        <text
                          x={cx}
                          y={Math.max(padTop - 4, y - 5)}
                          textAnchor="middle"
                          fill="#0F172A"
                          fontSize="9.5"
                          fontWeight="800"
                        >
                          {fmtNum(bar.generationKwh, 1)}
                        </text>
                      </>
                    )}
                    <text
                      x={cx}
                      y={chartH - 8}
                      textAnchor="middle"
                      fill={isRefMonth ? '#0F172A' : '#64748B'}
                      fontSize="10.5"
                      fontWeight={isRefMonth ? '800' : '600'}
                    >
                      {bar.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Chart Legend */}
            <div className="flex items-center justify-center gap-5 text-[11px] font-semibold text-slate-600 mt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#FF6B00]" />
                Produção
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#6366F1]" />
                Estimativa
              </span>
            </div>
          </div>
        </div>

        {/* 4. Accumulated Savings & Environmental Impact */}
        <div className="grid grid-cols-12 gap-3.5 items-stretch print-break-inside-avoid">
          {/* Accumulated Savings */}
          <div
            className={`${
              profile.showEnvironmentalImpact ? 'col-span-12 sm:col-span-5' : 'col-span-12'
            } rounded-2xl border border-slate-200/80 bg-white px-5 py-4 flex flex-col justify-between shadow-2xs`}
          >
            <div>
              <p className="text-xs font-semibold text-slate-600">
                Ao todo em {metrics.referenceYear}, você economizou:
              </p>
              <p className="text-xl font-black tabular-nums text-slate-900 mt-1 text-center sm:text-left">
                {fmtCurrency(yearTotalEconomyBrl)}
              </p>
            </div>

            <div className="mt-3">
              <p className="text-xs font-semibold text-slate-600">
                Com uma produção de:
              </p>
              <p className="text-lg font-black tabular-nums text-slate-900 mt-0.5 text-center sm:text-left">
                {fmtNum(yearTotalGenerationMwh, 2)} MWh
              </p>
            </div>

            <p className="text-[10.5px] font-medium text-slate-500 mt-2.5 tabular-nums">
              Cálculo usando {fmtCurrency(profile.defaultTariff)} de tarifa base.
            </p>
          </div>

          {/* Environmental Impact */}
          {profile.showEnvironmentalImpact && (
            <div className="col-span-12 sm:col-span-7 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 flex flex-col justify-between shadow-2xs">
              <p className="text-sm font-bold text-slate-800 mb-3">
                Sua produção de energia equivale a
              </p>

              <div className="grid grid-cols-3 gap-3 text-center items-start">
                {/* Trees */}
                <div className="flex flex-col items-center">
                  <svg viewBox="0 0 48 48" className="w-11 h-11 mb-1.5" fill="none">
                    <rect x="21.5" y="30" width="5" height="12" rx="1.5" fill="#78350F" />
                    <circle cx="24" cy="19" r="11" fill="#16A34A" />
                    <circle cx="17" cy="24" r="7.5" fill="#15803D" />
                    <circle cx="31" cy="24" r="7.5" fill="#22C55E" />
                  </svg>
                  <p className="text-[11px] font-bold text-slate-700 leading-snug tabular-nums">
                    <span className="font-black text-slate-900">
                      {fmtNum(environmental.treesPlanted, 1)}
                    </span>{' '}
                    árvores plantadas.
                  </p>
                </div>

                {/* CO2 Cloud */}
                <div className="flex flex-col items-center">
                  <svg viewBox="0 0 48 48" className="w-11 h-11 mb-1.5" fill="none">
                    <path
                      d="M14 34h21a8 8 0 001.2-15.9A10.5 10.5 0 0016 14.5 9 9 0 0014 34z"
                      fill="#334155"
                    />
                    <text
                      x="24"
                      y="27"
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="9.5"
                      fontWeight="900"
                    >
                      CO2
                    </text>
                  </svg>
                  <p className="text-[11px] font-bold text-slate-700 leading-snug tabular-nums">
                    <span className="font-black text-slate-900">
                      {fmtNum(environmental.co2TonsAvoided, 1)}
                    </span>{' '}
                    toneladas de CO2 evitadas.
                  </p>
                </div>

                {/* Car km */}
                <div className="flex flex-col items-center">
                  <svg viewBox="0 0 48 48" className="w-11 h-11 mb-1.5" fill="none">
                    <circle cx="24" cy="24" r="17" fill="#F1F5F9" />
                    <path
                      d="M12 26l2.5-6.5A3 3 0 0117.3 17.5h13.4a3 3 0 012.8 2l2.5 6.5v5a1.5 1.5 0 01-1.5 1.5h-2a1.5 1.5 0 01-1.5-1.5v-1H17v1a1.5 1.5 0 01-1.5 1.5h-2A1.5 1.5 0 0112 31v-5z"
                      fill="#DC2626"
                    />
                    <path
                      d="M16.5 23l1.5-3.8h12l1.5 3.8h-15z"
                      fill="#E2E8F0"
                    />
                    <circle cx="17" cy="27" r="1.8" fill="#FEF08A" />
                    <circle cx="31" cy="27" r="1.8" fill="#FEF08A" />
                  </svg>
                  <p className="text-[11px] font-bold text-slate-700 leading-snug tabular-nums">
                    <span className="font-black text-slate-900">
                      {fmtInt(environmental.carKmEquivalent)} Km
                    </span>{' '}
                    percorridos por um carro.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 5. Previous Months Table ("Meses anteriores") */}
        <div className="pt-1 print-break-inside-avoid">
          <div className="grid grid-cols-12 items-end pb-1.5 border-b border-slate-200 text-xs font-bold text-slate-700">
            <div className="col-span-5 text-sm font-extrabold text-slate-900">
              Meses anteriores
            </div>
            <div className="col-span-3 text-center">Geração</div>
            <div className="col-span-2 text-center">Desemp.</div>
            <div className="col-span-2 text-right pr-2">Economia</div>
          </div>

          {historyRows.length === 0 ? (
            <div className="py-5 text-center text-xs font-semibold text-slate-400">
              Nenhum mês selecionado para análise. Marque os meses desejados na aba de dados.
            </div>
          ) : (
          <div className="grid grid-cols-12">
            {/* Left Mini Visual Bars + Estimate Trend Curve */}
            <div className="col-span-5 flex items-stretch">
              <div className="w-[62px] shrink-0">
                {historyRows.map((row) => (
                  <div
                    key={row.monthKey}
                    style={{ height: `${rowH}px` }}
                    className="flex items-center text-[11px] font-semibold tabular-nums text-slate-500"
                  >
                    {row.labelShort}
                  </div>
                ))}
              </div>
              <div className="flex-1 overflow-hidden">
                <svg
                  viewBox={`0 0 ${miniBarW} ${miniSvgH}`}
                  className="w-full h-full block"
                  preserveAspectRatio="none"
                >
                  {historyRows.map((row, idx) => {
                    const barLength = Math.max(
                      row.generationKwh > 0 ? 4 : 0,
                      (row.generationKwh / maxHistoryVal) * (miniBarW - 10),
                    );
                    const y = idx * rowH + 6;
                    return (
                      <rect
                        key={row.monthKey}
                        x="0"
                        y={y}
                        width={barLength}
                        height={rowH - 12}
                        rx="3.5"
                        fill="#FF6B00"
                      />
                    );
                  })}
                  {historyRows.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#6366F1"
                      strokeWidth="1.8"
                      points={miniEstimatePoints}
                    />
                  )}
                </svg>
              </div>
            </div>

            {/* Right Numeric Columns */}
            <div className="col-span-7 divide-y divide-slate-100">
              {historyRows.map((row) => (
                <div
                  key={row.monthKey}
                  style={{ height: `${rowH}px` }}
                  className="grid grid-cols-7 items-center text-[11.5px] font-semibold tabular-nums text-slate-700"
                >
                  <div className="col-span-3 text-center">
                    {fmtNum(row.generationKwh, 2)} kWh
                  </div>
                  <div className="col-span-2 text-center">
                    {row.estimatedKwh > 0
                      ? `${fmtNum(row.performancePct, 1)}%`
                      : '—'}
                  </div>
                  <div className="col-span-2 text-right pr-2 font-bold text-slate-800">
                    {fmtCurrency(row.economyBrl)}
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Summary Footer Box */}
          <div className="mt-2.5 grid grid-cols-12">
            <div className="hidden sm:block sm:col-span-4" />
            <div className="col-span-12 sm:col-span-8 rounded-xl border border-slate-200/90 bg-slate-50/70 px-4 py-2.5 grid grid-cols-3 text-center gap-2">
              <div>
                <p className="text-[11px] font-extrabold text-[#EA580C]">
                  Soma de geração
                </p>
                <p className="text-xs font-black tabular-nums text-slate-900 mt-0.5">
                  {fmtNum(historyTotalGenerationKwh, 1)} kWh
                </p>
              </div>
              <div className="border-x border-slate-200/80 px-1">
                <p className="text-[11px] font-extrabold text-[#EA580C]">
                  Desempenho médio
                </p>
                <p className="text-xs font-black tabular-nums text-slate-900 mt-0.5">
                  {fmtNum(historyAveragePerformancePct, 1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] font-extrabold text-[#EA580C]">
                  Soma de economia
                </p>
                <p className="text-xs font-black tabular-nums text-slate-900 mt-0.5">
                  {fmtCurrency(historyTotalEconomyBrl)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 6. Optional Shared UCs / Multiple Accounts Breakdown */}
        {showAccounts && (
          <div className="pt-2 print-break-inside-avoid">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                Contas de Energia & Compartilhamento de Saldo (UCs)
              </h2>
              <span className="text-[10.5px] font-bold text-slate-500 tabular-nums">
                {accountsSummary.count}{' '}
                {accountsSummary.count === 1 ? 'unidade' : 'unidades'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="text-left px-3 py-2">Unidade / UC</th>
                    <th className="text-center px-2 py-2">Tipo</th>
                    <th className="text-right px-2 py-2">Consumo</th>
                    <th className="text-right px-2 py-2">Compensado</th>
                    <th className="text-right px-2 py-2">Saldo Créd.</th>
                    <th className="text-right px-2 py-2">Fatura Paga</th>
                    <th className="text-right px-3 py-2">Economia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeAccounts.map((acc) => {
                    const tariff = acc.tariff || profile.defaultTariff || 0;
                    const ucEconomy = (acc.compensatedKwh || 0) * tariff;
                    return (
                      <tr key={acc.id} className="text-slate-700">
                        <td className="px-3 py-2">
                          <span className="font-bold text-slate-900 block leading-tight">
                            {acc.name || 'Conta de Energia'}
                          </span>
                          {acc.ucNumber && (
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              UC {acc.ucNumber}
                              {acc.sharePct > 0 ? ` · ${acc.sharePct}%` : ''}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[9.5px] font-extrabold ${
                              acc.role === 'geradora'
                                ? 'bg-orange-50 text-orange-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {acc.role === 'geradora' ? 'Geradora' : 'Beneficiária'}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {fmtNum(acc.consumedKwh, 0)} kWh
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-bold text-emerald-700">
                          {fmtNum(acc.compensatedKwh, 0)} kWh
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                          {fmtNum(acc.creditBalanceKwh, 0)} kWh
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {fmtCurrency(acc.billPaidBrl)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-black text-slate-900">
                          {fmtCurrency(ucEconomy)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-orange-50/60 border-t border-orange-200/70 font-black text-slate-900">
                    <td className="px-3 py-2" colSpan={2}>
                      Total Consolidado
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {fmtNum(accountsSummary.totalConsumedKwh, 0)} kWh
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-emerald-700">
                      {fmtNum(accountsSummary.totalCompensatedKwh, 0)} kWh
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {fmtNum(accountsSummary.totalCreditBalanceKwh, 0)} kWh
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {fmtCurrency(accountsSummary.totalBillPaidBrl)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#EA580C]">
                      {fmtCurrency(accountsSummary.totalEconomyBrl)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Optional Notes */}
        {profile.notes && profile.notes.trim() && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-4 py-2.5 text-[11px] text-slate-600 leading-relaxed print-break-inside-avoid">
            <strong className="text-slate-800">Observações:</strong>{' '}
            {profile.notes}
          </div>
        )}
      </div>

      {/* 7. Closing Sustainability Footer */}
      <footer className="relative bg-gradient-to-r from-white via-lime-50/60 to-lime-100/80 border-t border-slate-100 px-7 sm:px-9 py-4 flex items-center justify-between gap-4 print-break-inside-avoid">
        <div className="flex items-center gap-3.5 min-w-0">
          {/* Seal Badge */}
          <svg viewBox="0 0 56 56" className="w-12 h-12 shrink-0" fill="none">
            <path d="M18 39l-4 13 10-5 4 5V39" fill="#0EA5E9" />
            <path d="M38 39l4 13-10-5-4 5V39" fill="#0284C7" />
            <circle cx="28" cy="24" r="18" fill="#A3E635" />
            <circle cx="28" cy="24" r="13.5" fill="#15803D" />
            <rect x="20" y="18" width="16" height="11" rx="1.5" fill="#E0F2FE" />
            <path d="M25.5 18v11M30.5 18v11M20 23.5h16" stroke="#0284C7" strokeWidth="1.2" />
          </svg>
          <div>
            <p className="text-sm font-black text-slate-900">
              Passe essa ideia adiante!
            </p>
            <p className="text-xs font-medium text-slate-600 leading-snug max-w-md mt-0.5">
              Ao gerar sua própria energia, você economiza e contribui para um
              planeta mais sustentável!
            </p>
          </div>
        </div>

        {/* Solar Panel Vector Art */}
        <svg
          viewBox="0 0 120 68"
          className="w-28 h-16 shrink-0 hidden sm:block"
          fill="none"
        >
          <path d="M22 52L46 16h54L76 52H22z" fill="#475569" stroke="#CBD5E1" strokeWidth="2.5" />
          <path d="M34 34h54M40 25h54M28 43h54M60 16L36 52M78 16L54 52" stroke="#94A3B8" strokeWidth="1.2" />
          <rect x="44" y="52" width="4" height="12" fill="#64748B" />
          <rect x="68" y="52" width="4" height="12" fill="#64748B" />
        </svg>
      </footer>

      {/* Brand Bar */}
      <div className="bg-slate-900 text-white px-7 py-2 flex items-center justify-between text-[10px] font-bold tracking-wide">
        <span className="text-amber-400">ORNER ENERGIA SOLAR</span>
        <span className="text-slate-400">
          {reportFooterLabel || 'Relatório Mensal de Geração e Economia'}
        </span>
      </div>
    </div>
  );
};

export default EconomyReportSheet;
