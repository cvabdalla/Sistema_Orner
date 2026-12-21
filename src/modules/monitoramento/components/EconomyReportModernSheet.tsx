import React from 'react';
import {
  ComputedReportMetrics,
  EconomyReportProfile,
  MONTH_NAMES_FULL,
} from '../services/economyReportService';

interface EconomyReportModernSheetProps {
  profile: EconomyReportProfile;
  metrics: ComputedReportMetrics;
  companyLogo?: string | null;
  reportSubtitle?: string;
  reportFooterLabel?: string;
}

const fmtCurrency = (val: number, decimals = 2) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val || 0);

const fmtCurrencyCompact = (val: number): string => {
  const safe = val || 0;
  if (safe >= 10_000) {
    return `R$ ${(safe / 1000).toLocaleString('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} mil`;
  }
  return fmtCurrency(safe, 2);
};

const fmtNum = (val: number, decimals = 1) =>
  (val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const fmtInt = (val: number) =>
  Math.round(val || 0).toLocaleString('pt-BR');

const PIE_BLUES = [
  '#0C4A6E', // deep navy
  '#0369A1', // strong blue
  '#0284C7', // sky 600
  '#0EA5E9', // sky 500
  '#38BDF8', // sky 400
  '#BAE6FD', // sky 200 ("Outras")
];

/**
 * Generates a smooth cubic-bezier SVG path through points (x, y).
 */
function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function MiniSparklineSvg({
  values,
  gradientId,
}: {
  values: number[];
  gradientId: string;
}) {
  const safeVals = values.length >= 2 ? values : [0, values[0] ?? 0];
  const maxVal = Math.max(1, ...safeVals);
  const w = 180;
  const h = 36;
  const padY = 5;
  const stepX = w / Math.max(1, safeVals.length - 1);

  const pts = safeVals.map((v, i) => ({
    x: i * stepX,
    y: padY + (1 - Math.max(0, v) / maxVal) * (h - padY * 2),
  }));

  const linePath = buildSmoothPath(pts);
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-9 block overflow-visible"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0284C7" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#0284C7" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke="#0284C7"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describePieSlice(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.9) {
    // Full circle path
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
  }
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = sweep <= 180 ? '0' : '1';
  return [
    `M ${cx} ${cy}`,
    `L ${start.x.toFixed(2)} ${start.y.toFixed(2)}`,
    `A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const EconomyReportModernSheet: React.FC<EconomyReportModernSheetProps> = ({
  profile,
  metrics,
  companyLogo,
  reportSubtitle,
  reportFooterLabel,
}) => {
  const {
    referenceMonthLabel,
    referenceYear,
    referenceMonthNum,
    hasBillData,
    billingPeriodLabel,
    currentMonth,
    previousMonth,
    economyDeltaPct,
    generationDeltaPct,
    yearlyBars,
    yearTotalEconomyBrl,
    yearAveragePerformancePct,
    historyRows,
    cumulativeEconomySeries,
    sparklineSeries,
    energyFlow,
    unitBreakdown,
    environmental,
    accountsSummary,
  } = metrics;

  const refMonthLower =
    MONTH_NAMES_FULL[Math.max(0, Math.min(11, referenceMonthNum - 1))]?.toLowerCase() ??
    'mês';

  const prevMonthLower = previousMonth
    ? MONTH_NAMES_FULL[
        Math.max(
          0,
          Math.min(11, (parseInt(previousMonth.monthKey.split('-')[1], 10) || 1) - 1),
        )
      ]?.toLowerCase() ?? previousMonth.monthShortName
    : null;

  // --- 1. Annual Geração x Estimativa Chart Geometry ---
  const maxYearVal = Math.max(
    1,
    ...yearlyBars.map((b) => Math.max(b.generationKwh, b.estimatedKwh)),
  );
  const useMwhAxis = maxYearVal >= 3000;
  const rawStep = maxYearVal / 4;
  const niceStep = useMwhAxis
    ? Math.max(1000, Math.ceil(rawStep / 1000) * 1000)
    : Math.max(50, Math.ceil(rawStep / 50) * 50);
  const yAxisMax = niceStep * 4;
  const yTicks = [0, 1, 2, 3, 4].map((i) => i * niceStep);

  const barChartW = 730;
  const barChartH = 224;
  const barPadLeft = 56;
  const barPadRight = 16;
  const barPadTop = 16;
  const barPadBottom = 28;
  const barPlotW = barChartW - barPadLeft - barPadRight;
  const barPlotH = barChartH - barPadTop - barPadBottom;
  const barSlotW = barPlotW / 12;
  const barW = Math.min(30, barSlotW * 0.56);

  const getBarY = (val: number) =>
    barPadTop + barPlotH - Math.min(1, Math.max(0, val / yAxisMax)) * barPlotH;

  const estimateDots = yearlyBars.map((b, idx) => ({
    x: barPadLeft + idx * barSlotW + barSlotW / 2,
    y: getBarY(b.estimatedKwh),
  }));
  const estimateLinePath = estimateDots
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  // --- 2. Desempenho Wide Trend Curve Geometry ---
  const perfCurveValues =
    sparklineSeries.length >= 2
      ? sparklineSeries.map((s) => s.performancePct)
      : [currentMonth.performancePct * 0.9, currentMonth.performancePct];
  const perfMax = Math.max(115, ...perfCurveValues);
  const perfW = 720;
  const perfH = 56;
  const perfStep = perfW / Math.max(1, perfCurveValues.length - 1);
  const perfPts = perfCurveValues.map((v, idx) => ({
    x: idx * perfStep,
    y: 8 + (1 - Math.max(0, v) / perfMax) * (perfH - 14),
  }));
  const perfLinePath = buildSmoothPath(perfPts);
  const perfAreaPath = `${perfLinePath} L ${perfW} ${perfH} L 0 ${perfH} Z`;

  // --- 3. Multi-UC Credits Pie Chart Geometry ---
  const creditUnitsRaw = unitBreakdown.filter(
    (u) => u.compensatedKwh > 0 || u.sharePct > 0,
  );
  const totalCreditedPool =
    accountsSummary.totalCompensatedKwh > 0
      ? accountsSummary.totalCompensatedKwh
      : energyFlow.injectedKwh;

  interface PieSliceItem {
    id: string;
    label: string;
    kwh: number;
    pct: number;
    color: string;
  }

  const pieSlices: PieSliceItem[] = (() => {
    if (!hasBillData || creditUnitsRaw.length === 0 || totalCreditedPool <= 0) {
      return [];
    }
    const sorted = [...creditUnitsRaw].sort(
      (a, b) => b.compensatedKwh - a.compensatedKwh,
    );
    const topFive = sorted.slice(0, 5);
    const rest = sorted.slice(5);
    const items: PieSliceItem[] = topFive.map((u, idx) => {
      const kwh =
        u.compensatedKwh > 0
          ? u.compensatedKwh
          : (totalCreditedPool * u.sharePct) / 100;
      const pct = totalCreditedPool > 0 ? (kwh / totalCreditedPool) * 100 : 0;
      return {
        id: u.id,
        label: u.ucNumber || u.label,
        kwh,
        pct,
        color: PIE_BLUES[idx % 5],
      };
    });
    if (rest.length > 0) {
      const restKwh = rest.reduce((s, u) => s + u.compensatedKwh, 0);
      const restPct = totalCreditedPool > 0 ? (restKwh / totalCreditedPool) * 100 : 0;
      if (restKwh > 0) {
        items.push({
          id: 'outras',
          label: 'Outras',
          kwh: restKwh,
          pct: restPct,
          color: PIE_BLUES[5],
        });
      }
    }
    return items;
  })();

  let currentPieAngle = 0;
  const renderedPiePaths = pieSlices.map((slice) => {
    const sweep = Math.max(0.5, (slice.pct / 100) * 360);
    const startAngle = currentPieAngle;
    const endAngle = Math.min(360, startAngle + sweep);
    currentPieAngle = endAngle;
    return {
      ...slice,
      d: describePieSlice(90, 90, 82, startAngle, endAngle),
    };
  });

  // --- 4. Cumulative Economy Area Chart Geometry ---
  const cumSeries =
    cumulativeEconomySeries.length > 0
      ? cumulativeEconomySeries
      : [{ monthNum: referenceMonthNum, label: currentMonth.monthShortName, monthEconomyBrl: currentMonth.economyBrl, cumulativeBrl: currentMonth.economyBrl }];
  const maxCumVal = Math.max(100, ...cumSeries.map((c) => c.cumulativeBrl));
  const cumRawStep = maxCumVal / 4;
  const cumNiceStep =
    maxCumVal >= 10_000
      ? Math.max(5000, Math.ceil(cumRawStep / 5000) * 5000)
      : maxCumVal >= 1000
      ? Math.max(500, Math.ceil(cumRawStep / 500) * 500)
      : Math.max(50, Math.ceil(cumRawStep / 50) * 50);
  const cumYAxisMax = cumNiceStep * 4;
  const cumYTicks = [0, 1, 2, 3, 4].map((i) => i * cumNiceStep);

  const cumW = 730;
  const cumH = 190;
  const cumPadLeft = 56;
  const cumPadRight = 22;
  const cumPadTop = 16;
  const cumPadBottom = 26;
  const cumPlotW = cumW - cumPadLeft - cumPadRight;
  const cumPlotH = cumH - cumPadTop - cumPadBottom;
  const cumStepX =
    cumSeries.length > 1 ? cumPlotW / (cumSeries.length - 1) : cumPlotW;

  const cumPts = cumSeries.map((c, idx) => ({
    x: cumPadLeft + (cumSeries.length > 1 ? idx * cumStepX : cumPlotW / 2),
    y: cumPadTop + cumPlotH - Math.min(1, c.cumulativeBrl / cumYAxisMax) * cumPlotH,
    label: c.label,
  }));
  const cumLinePath = buildSmoothPath(cumPts);
  const cumAreaPath =
    cumPts.length >= 2
      ? `${cumLinePath} L ${cumPts[cumPts.length - 1].x.toFixed(1)} ${cumPadTop + cumPlotH} L ${cumPts[0].x.toFixed(1)} ${cumPadTop + cumPlotH} Z`
      : '';

  // --- 5. Stacked Horizontal Bars: Economia por Unidade ---
  interface StackedUnitRow {
    id: string;
    label: string;
    economyBrl: number;
    simultaneousBrl: number;
    billPaidBrl: number;
    totalEconomyBrl: number;
    savingsPct: number;
  }

  const stackedUnitRows: StackedUnitRow[] = (() => {
    if (!hasBillData || unitBreakdown.length === 0) return [];
    const topFive = unitBreakdown.slice(0, 5);
    const rest = unitBreakdown.slice(5);
    const rows: StackedUnitRow[] = topFive.map((u) => ({
      id: u.id,
      label: u.ucNumber || u.label,
      economyBrl: u.economyBrl,
      simultaneousBrl: u.simultaneousEconomyBrl,
      billPaidBrl: u.billPaidBrl,
      totalEconomyBrl: u.totalEconomyBrl,
      savingsPct: u.savingsPct,
    }));
    if (rest.length > 0) {
      const econ = rest.reduce((s, u) => s + u.economyBrl, 0);
      const sim = rest.reduce((s, u) => s + u.simultaneousEconomyBrl, 0);
      const paid = rest.reduce((s, u) => s + u.billPaidBrl, 0);
      const totEcon = econ + sim;
      const denom = totEcon + paid;
      rows.push({
        id: 'outras-units',
        label: 'Outras',
        economyBrl: econ,
        simultaneousBrl: sim,
        billPaidBrl: paid,
        totalEconomyBrl: totEcon,
        savingsPct: denom > 0 ? Math.round((totEcon / denom) * 100) : 0,
      });
    }
    return rows;
  })();

  const maxStackedBarTotal = Math.max(
    1,
    ...stackedUnitRows.map((r) => r.economyBrl + r.simultaneousBrl + r.billPaidBrl),
  );

  const productionDisplayLabel =
    currentMonth.generationKwh >= 1000
      ? `${fmtNum(currentMonth.generationKwh / 1000, 2)} MWh`
      : `${fmtNum(currentMonth.generationKwh, 1)} kWh`;

  const totalUnitsEconomyBrl =
    accountsSummary.totalEconomyBrl + accountsSummary.totalSimultaneousEconomyBrl;

  return (
    <div
      id="economy-report-print-root"
      className="w-full max-w-[820px] mx-auto bg-white text-slate-900 rounded-2xl shadow-xl border border-slate-200/80 overflow-hidden print:shadow-none print:border-0 print:rounded-none print:max-w-none print:w-full"
    >
      <div className="px-7 sm:px-9 pt-7 pb-6 space-y-5">
        {/* =============================================================== */}
        {/* 1. HEADER                                                       */}
        {/* =============================================================== */}
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] font-extrabold text-slate-950 tracking-tight leading-tight">
              {referenceMonthLabel}
            </h1>
            {billingPeriodLabel && (
              <p className="text-[11px] font-medium text-slate-500 mt-0.5 tabular-nums">
                Período da fatura: {billingPeriodLabel}
              </p>
            )}
            <p className="text-[13px] font-semibold text-slate-600 mt-1 truncate">
              {(profile.clientName || 'Cliente Orner Energia Solar').toUpperCase()} -{' '}
              {hasBillData
                ? 'Relatório de produção'
                : 'Relatório de produção (estimativa sem fatura)'}
            </p>
            {reportSubtitle && (
              <p className="text-[11px] font-semibold text-sky-700 mt-0.5">
                {reportSubtitle}
              </p>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-2.5">
            {companyLogo ? (
              <img
                src={companyLogo}
                alt="Orner Energia Solar"
                referrerPolicy="no-referrer"
                className="h-11 max-w-[165px] object-contain"
              />
            ) : (
              <div className="flex items-center gap-2">
                <svg viewBox="0 0 40 40" className="w-9 h-9 shrink-0" fill="none">
                  <circle cx="20" cy="20" r="10" fill="#F59E0B" />
                  <path
                    d="M20 3v5M20 32v5M3 20h5M32 20h5M8 8l3.5 3.5M28.5 28.5L32 32M32 8l-3.5 3.5M11.5 28.5L8 32"
                    stroke="#EA580C"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="leading-none">
                  <span className="block text-xl font-black tracking-tight text-slate-800">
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

        {/* =============================================================== */}
        {/* 2. HERO SAVINGS BANNER (Soft Ice-Blue Card)                     */}
        {/* =============================================================== */}
        <section className="rounded-2xl bg-[#ECF7FF] border border-[#D4ECFE] px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 print-break-inside-avoid">
          <div>
            <p className="text-[13px] font-semibold text-slate-800">
              {hasBillData
                ? 'Parabéns! Neste mês você economizou'
                : 'Estimativa de economia neste mês'}
            </p>
            <p className="text-3xl sm:text-[32px] font-black tabular-nums text-slate-950 tracking-tight leading-none mt-1.5">
              {fmtCurrency(currentMonth.economyBrl)}
            </p>
            {economyDeltaPct !== null && prevMonthLower ? (
              <div className="mt-2.5 flex items-center gap-2 text-[11px] font-semibold tabular-nums">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold ${
                    economyDeltaPct >= 0
                      ? 'bg-emerald-100/90 text-emerald-800'
                      : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {economyDeltaPct >= 0 ? '↗' : '↘'}{' '}
                  {economyDeltaPct >= 0 ? '+' : ''}
                  {fmtNum(economyDeltaPct, 1)}%
                </span>
                <span className="text-slate-600">
                  comparado com {prevMonthLower}
                </span>
              </div>
            ) : (
              <p className="mt-2 text-[11px] font-medium text-slate-500">
                {hasBillData
                  ? 'Economia real consolidada a partir das faturas anexadas'
                  : 'Cálculo estimado com base na geração medida × tarifa de referência'}
              </p>
            )}
          </div>

          <div className="sm:text-right border-t sm:border-t-0 border-sky-200/70 pt-3 sm:pt-0">
            <p className="text-xs font-medium text-slate-600">
              Com uma produção de:
            </p>
            <p className="text-xl font-extrabold tabular-nums text-slate-950 mt-0.5">
              {productionDisplayLabel}
            </p>
            <p className="text-[11px] font-medium text-slate-500 mt-1 tabular-nums">
              Valor da tarifa de referência:{' '}
              <strong className="text-slate-700">
                {fmtCurrency(currentMonth.tariff)}/kWh
              </strong>
            </p>
          </div>
        </section>

        {/* =============================================================== */}
        {/* 3. THREE KPI SPARKLINE CARDS (Bills vs Estimate Mode)           */}
        {/* =============================================================== */}
        <section className="grid grid-cols-3 gap-3.5 print-break-inside-avoid">
          {/* Card 1: Geração */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 flex flex-col justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500">Geração</p>
              <p className="text-xl font-extrabold tabular-nums text-slate-950 mt-1 leading-tight">
                {fmtNum(currentMonth.generationKwh, 1)} kWh
              </p>
              {generationDeltaPct !== null && prevMonthLower && (
                <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold tabular-nums">
                  <span
                    className={`px-1.5 py-0.5 rounded font-bold ${
                      generationDeltaPct >= 0
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {generationDeltaPct >= 0 ? '+' : ''}
                    {fmtNum(generationDeltaPct, 1)}%
                  </span>
                  <span className="text-slate-400">vs. {prevMonthLower}</span>
                </div>
              )}
            </div>
            <MiniSparklineSvg
              values={sparklineSeries.map((s) => s.generationKwh)}
              gradientId="ornerSparkGen"
            />
          </div>

          {hasBillData ? (
            <>
              {/* Card 2: Energia injetada */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Energia injetada
                  </p>
                  <p className="text-xl font-extrabold tabular-nums text-slate-950 mt-1 leading-tight">
                    {fmtInt(energyFlow.injectedKwh)} kWh
                  </p>
                  <p className="text-[10.5px] text-slate-400 mt-1">
                    Créditos enviados à rede
                  </p>
                </div>
                <MiniSparklineSvg
                  values={sparklineSeries.map((s) => s.injectedKwh)}
                  gradientId="ornerSparkInj"
                />
              </div>

              {/* Card 3: Consumo */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">Consumo</p>
                  <p className="text-xl font-extrabold tabular-nums text-slate-950 mt-1 leading-tight">
                    {fmtInt(energyFlow.totalConsumedAllUcsKwh)} kWh
                  </p>
                  <p className="text-[10.5px] text-slate-400 mt-1">
                    {accountsSummary.count === 1
                      ? 'Unidade consumidora'
                      : `Total em ${accountsSummary.count} unidades`}
                  </p>
                </div>
                <MiniSparklineSvg
                  values={sparklineSeries.map((s) => s.consumedKwh)}
                  gradientId="ornerSparkCons"
                />
              </div>
            </>
          ) : (
            <>
              {/* Card 2 (No Bill): Estimativa */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Estimativa do mês
                  </p>
                  <p className="text-xl font-extrabold tabular-nums text-slate-950 mt-1 leading-tight">
                    {fmtNum(currentMonth.estimatedKwh, 1)} kWh
                  </p>
                  <p className="text-[10.5px] text-slate-400 mt-1">
                    Base: {fmtNum(profile.installedKwp, 2)} kWp
                  </p>
                </div>
                <MiniSparklineSvg
                  values={sparklineSeries.map((s) => s.estimatedKwh)}
                  gradientId="ornerSparkEst"
                />
              </div>

              {/* Card 3 (No Bill): Economia no ano */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Acumulado {referenceYear}
                  </p>
                  <p className="text-xl font-extrabold tabular-nums text-slate-950 mt-1 leading-tight">
                    {fmtCurrencyCompact(yearTotalEconomyBrl)}
                  </p>
                  <p className="text-[10.5px] text-slate-400 mt-1">
                    Economia acumulada no ano
                  </p>
                </div>
                <MiniSparklineSvg
                  values={cumSeries.map((c) => c.cumulativeBrl)}
                  gradientId="ornerSparkYr"
                />
              </div>
            </>
          )}
        </section>

        {/* =============================================================== */}
        {/* 4. FLUXO DE ENERGIA (Triangle Energy Flow Diagram - Bill Mode)  */}
        {/* =============================================================== */}
        {hasBillData && (
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 print-break-inside-avoid">
            <h2 className="text-sm font-bold text-slate-950 leading-tight">
              Fluxo de energia
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Caminho da energia entre a geração, a unidade e a rede em{' '}
              {refMonthLower}.
            </p>

            <div className="mt-4">
              <svg
                viewBox="0 0 680 225"
                className="w-full h-auto block"
                role="img"
                aria-label="Diagrama de fluxo de energia entre geração, unidade geradora e rede"
              >
                <defs>
                  <marker
                    id="flowArrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6.5"
                    markerHeight="6.5"
                    orient="auto-start-reverse"
                  >
                    <path
                      d="M 1 1 L 9 5 L 1 9"
                      fill="none"
                      stroke="#64748B"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </marker>
                </defs>

                {/* Top Center Label: Consumo Registrado */}
                <text
                  x="340"
                  y="24"
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="12"
                  fontWeight="500"
                >
                  Consumo Registrado
                </text>
                <text
                  x="340"
                  y="42"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="13.5"
                  fontWeight="800"
                >
                  {fmtNum(energyFlow.generatorRegisteredConsumedKwh, 1)} kWh
                </text>

                {/* Horizontal Arrow: Energia Injetada (Rede) -> Unidade Geradora */}
                <line
                  x1="468"
                  y1="56"
                  x2="212"
                  y2="56"
                  stroke="#64748B"
                  strokeWidth="1.6"
                  markerEnd="url(#flowArrow)"
                />

                {/* Top-Left Node: Unidade Geradora (House Icon) */}
                <g transform="translate(132, 22)">
                  <path
                    d="M4 17 L18 5 L32 17 V31 H4 Z"
                    fill="none"
                    stroke="#475569"
                    strokeWidth="2.1"
                    strokeLinejoin="round"
                  />
                  <rect
                    x="14"
                    y="21"
                    width="8"
                    height="10"
                    fill="none"
                    stroke="#475569"
                    strokeWidth="1.9"
                  />
                </g>
                <text
                  x="150"
                  y="73"
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="12"
                  fontWeight="500"
                >
                  Unidade Geradora
                </text>
                <text
                  x="150"
                  y="91"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="13.5"
                  fontWeight="800"
                >
                  {fmtNum(energyFlow.generatorTotalConsumedKwh, 1)} kWh
                </text>

                {/* Top-Right Node: Energia Injetada (Utility Pole Icon) */}
                <g transform="translate(512, 22)">
                  <line x1="18" y1="6" x2="18" y2="33" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" />
                  <line x1="6" y1="11" x2="30" y2="11" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
                  <line x1="9" y1="11" x2="18" y2="18" stroke="#475569" strokeWidth="1.6" />
                  <line x1="27" y1="11" x2="18" y2="18" stroke="#475569" strokeWidth="1.6" />
                  <circle cx="8" cy="9" r="1.4" fill="#475569" />
                  <circle cx="14" cy="9" r="1.4" fill="#475569" />
                  <circle cx="22" cy="9" r="1.4" fill="#475569" />
                  <circle cx="28" cy="9" r="1.4" fill="#475569" />
                </g>
                <text
                  x="530"
                  y="73"
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="12"
                  fontWeight="500"
                >
                  Energia Injetada
                </text>
                <text
                  x="530"
                  y="91"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="13.5"
                  fontWeight="800"
                >
                  {fmtInt(energyFlow.injectedKwh)} kWh
                </text>

                {/* Diagonal Arrow Left: Geração -> Unidade Geradora */}
                <line
                  x1="305"
                  y1="158"
                  x2="195"
                  y2="106"
                  stroke="#64748B"
                  strokeWidth="1.6"
                  markerEnd="url(#flowArrow)"
                />
                <text
                  x="150"
                  y="156"
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="12"
                  fontWeight="500"
                >
                  Consumo Instantâneo
                </text>
                <text
                  x="150"
                  y="174"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="13.5"
                  fontWeight="800"
                >
                  {fmtNum(energyFlow.instantConsumptionKwh, 1)} kWh
                </text>

                {/* Diagonal Arrow Right: Geração -> Energia Injetada */}
                <line
                  x1="375"
                  y1="158"
                  x2="485"
                  y2="106"
                  stroke="#64748B"
                  strokeWidth="1.6"
                  markerEnd="url(#flowArrow)"
                />

                {/* Bottom Center Node: Geração (Solar Panel + Sun Icon) */}
                <g transform="translate(321, 148)">
                  <circle cx="13" cy="8" r="3" fill="none" stroke="#475569" strokeWidth="1.7" />
                  <path d="M13 1v2M7 4l1.5 1.5M19 4l-1.5 1.5" stroke="#475569" strokeWidth="1.5" strokeLinecap="round" />
                  <path
                    d="M8 29 L13 17 H31 L26 29 Z"
                    fill="none"
                    stroke="#475569"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  <line x1="19.5" y1="17" x2="17" y2="29" stroke="#475569" strokeWidth="1.5" />
                  <line x1="10.5" y1="23" x2="28.5" y2="23" stroke="#475569" strokeWidth="1.5" />
                </g>
                <text
                  x="340"
                  y="197"
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="12"
                  fontWeight="500"
                >
                  Geração
                </text>
                <text
                  x="340"
                  y="215"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="13.5"
                  fontWeight="800"
                >
                  {fmtNum(energyFlow.generationKwh, 1)} kWh
                </text>
              </svg>
            </div>
          </section>
        )}

        {/* =============================================================== */}
        {/* 5. GERAÇÃO × ESTIMATIVA (Annual Blue Bar + Dashed Estimate)     */}
        {/* =============================================================== */}
        <section className="rounded-xl border border-slate-200/90 bg-white p-5 print-break-inside-avoid">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-950 leading-tight">
                Geração × estimativa
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Produção mensal da usina em {referenceYear}, comparada à estimativa
              </p>
            </div>
            {yearAveragePerformancePct > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold tabular-nums">
                Desempenho médio {fmtNum(yearAveragePerformancePct, 0)}%
              </span>
            )}
          </div>

          <div className="mt-4">
            <svg
              viewBox={`0 0 ${barChartW} ${barChartH}`}
              className="w-full h-auto block"
              role="img"
              aria-label="Gráfico mensal de geração versus estimativa"
            >
              {/* Horizontal Grid Lines & Y-axis */}
              {yTicks.map((tick) => {
                const y = getBarY(tick);
                const label =
                  tick === 0
                    ? '0'
                    : useMwhAxis
                    ? `${fmtNum(tick / 1000, tick % 1000 === 0 ? 0 : 1)} MWh`
                    : `${fmtInt(tick)} kWh`;
                return (
                  <g key={tick}>
                    <line
                      x1={barPadLeft}
                      y1={y}
                      x2={barChartW - barPadRight}
                      y2={y}
                      stroke="#F1F5F9"
                      strokeWidth="1.2"
                    />
                    <text
                      x={barPadLeft - 10}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10.5"
                      fontWeight="500"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {/* Monthly Bars */}
              {yearlyBars.map((bar, idx) => {
                const cx = barPadLeft + idx * barSlotW + barSlotW / 2;
                const x = cx - barW / 2;
                const y = getBarY(bar.generationKwh);
                const h = Math.max(0, barPadTop + barPlotH - y);
                const isRefMonth = bar.monthNum === referenceMonthNum;

                return (
                  <g key={bar.label}>
                    {bar.generationKwh > 0 && (
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx="4"
                        fill={isRefMonth ? '#38BDF8' : '#0284C7'}
                      />
                    )}
                    <text
                      x={cx}
                      y={barChartH - 8}
                      textAnchor="middle"
                      fill={isRefMonth ? '#0F172A' : '#64748B'}
                      fontSize="10.5"
                      fontWeight={isRefMonth ? '700' : '500'}
                    >
                      {bar.label}
                    </text>
                  </g>
                );
              })}

              {/* Dashed Estimate Line + Circular Dots */}
              <path
                d={estimateLinePath}
                fill="none"
                stroke="#3B6B8C"
                strokeWidth="1.8"
                strokeDasharray="4 4"
              />
              {estimateDots.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r="3.2"
                  fill="#FFFFFF"
                  stroke="#3B6B8C"
                  strokeWidth="1.8"
                />
              ))}
            </svg>

            <div className="mt-2 flex items-center justify-center gap-5 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0284C7]" />
                Produção
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#38BDF8]" />
                Mês de referência
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-[#3B6B8C]" />
                Estimativa
              </span>
            </div>
          </div>
        </section>

        {/* =============================================================== */}
        {/* 6. DESEMPENHO TREND CARD                                        */}
        {/* =============================================================== */}
        <section className="rounded-xl border border-slate-200/90 bg-white p-5 print-break-inside-avoid">
          <p className="text-xs font-medium text-slate-500">Desempenho</p>
          <p className="text-2xl font-extrabold tabular-nums text-slate-950 mt-1 leading-tight">
            {fmtNum(currentMonth.performancePct, 1)}%
          </p>
          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
              Meta 100%
            </span>
            <span className="text-slate-400">da estimativa</span>
          </div>

          <div className="mt-3">
            <svg
              viewBox={`0 0 ${perfW} ${perfH}`}
              className="w-full h-14 block overflow-visible"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="ornerPerfWideGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0284C7" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0284C7" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <path d={perfAreaPath} fill="url(#ornerPerfWideGrad)" />
              <path
                d={perfLinePath}
                fill="none"
                stroke="#0284C7"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </section>

        {/* =============================================================== */}
        {/* 7. CRÉDITOS DE ENERGIA (Multi-UC Pie Chart — Bill Mode)         */}
        {/* =============================================================== */}
        {pieSlices.length > 0 && (
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 print-break-inside-avoid">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-950 leading-tight">
                  Créditos de energia
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Distribuição da energia creditada entre as unidades em{' '}
                  {refMonthLower}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold tabular-nums">
                Creditado no mês: {fmtInt(totalCreditedPool)} kWh
              </span>
            </div>

            <div className="mt-4 flex justify-center">
              <svg
                viewBox="0 0 180 180"
                className="w-44 h-44"
                role="img"
                aria-label="Distribuição de créditos de energia por unidade"
              >
                {renderedPiePaths.map((sl) => (
                  <path
                    key={sl.id}
                    d={sl.d}
                    fill={sl.color}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                ))}
              </svg>
            </div>

            <div
              className={`mt-5 grid gap-3 ${
                pieSlices.length <= 2
                  ? 'grid-cols-2'
                  : pieSlices.length <= 4
                  ? 'grid-cols-2 sm:grid-cols-4'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
              }`}
            >
              {pieSlices.map((sl) => (
                <div key={sl.id} className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: sl.color }}
                    />
                    <span className="text-[11px] font-medium text-slate-600 truncate">
                      {sl.label}
                    </span>
                  </div>
                  <p className="text-xs font-extrabold text-slate-950 tabular-nums mt-0.5">
                    {fmtNum(sl.kwh, 1)} kWh
                  </p>
                  <p className="text-[10.5px] font-medium text-slate-400 tabular-nums">
                    {fmtNum(sl.pct, 1)}%
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* =============================================================== */}
        {/* 8. SALDO DE CRÉDITOS (Bill Mode)                                */}
        {/* =============================================================== */}
        {hasBillData && (
          <section className="rounded-xl border border-slate-200/90 bg-white px-5 py-4 flex items-center justify-between gap-4 print-break-inside-avoid">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Saldo de créditos
              </p>
              <p className="text-2xl font-extrabold tabular-nums text-slate-950 mt-0.5">
                {fmtInt(accountsSummary.totalCreditBalanceKwh)} kWh
              </p>
            </div>
            <p className="text-xs text-slate-400 text-right max-w-xs">
              Saldo total acumulado disponível para compensação nas próximas faturas
            </p>
          </section>
        )}

        {/* =============================================================== */}
        {/* 9. ECONOMIA ACUMULADA (Cumulative Area Chart)                   */}
        {/* =============================================================== */}
        <section className="rounded-xl border border-slate-200/90 bg-white p-5 print-break-inside-avoid">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-950 leading-tight">
                Economia acumulada
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Soma da economia em {referenceYear}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold tabular-nums">
              {fmtCurrencyCompact(yearTotalEconomyBrl)}
            </span>
          </div>

          <div className="mt-4">
            <svg
              viewBox={`0 0 ${cumW} ${cumH}`}
              className="w-full h-auto block"
              role="img"
              aria-label="Evolução da economia acumulada no ano"
            >
              <defs>
                <linearGradient id="ornerCumAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {cumYTicks.map((tick) => {
                const y =
                  cumPadTop + cumPlotH - (tick / cumYAxisMax) * cumPlotH;
                const lbl =
                  tick === 0
                    ? '0'
                    : tick >= 1000
                    ? `${fmtNum(tick / 1000, tick % 1000 === 0 ? 0 : 1)} mil`
                    : fmtInt(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={cumPadLeft}
                      y1={y}
                      x2={cumW - cumPadRight}
                      y2={y}
                      stroke="#F1F5F9"
                      strokeWidth="1.2"
                    />
                    <text
                      x={cumPadLeft - 10}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10.5"
                      fontWeight="500"
                    >
                      {lbl}
                    </text>
                  </g>
                );
              })}

              {cumAreaPath && (
                <path d={cumAreaPath} fill="url(#ornerCumAreaGrad)" />
              )}
              {cumPts.length >= 2 && (
                <path
                  d={cumLinePath}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              )}
              {cumPts.length > 0 && (
                <circle
                  cx={cumPts[cumPts.length - 1].x}
                  cy={cumPts[cumPts.length - 1].y}
                  r="4"
                  fill="#0284C7"
                  stroke="#FFFFFF"
                  strokeWidth="1.8"
                />
              )}

              {cumPts.map((pt, idx) => (
                <text
                  key={`${pt.label}-${idx}`}
                  x={pt.x}
                  y={cumH - 6}
                  textAnchor="middle"
                  fill={idx === cumPts.length - 1 ? '#0F172A' : '#64748B'}
                  fontSize="10.5"
                  fontWeight={idx === cumPts.length - 1 ? '700' : '500'}
                >
                  {pt.label}
                </text>
              ))}
            </svg>
          </div>
        </section>

        {/* =============================================================== */}
        {/* 10. ECONOMIA POR UNIDADE (Stacked Horizontal Bars — Bill Mode)  */}
        {/* =============================================================== */}
        {stackedUnitRows.length > 0 && (
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 print-break-inside-avoid">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-950 leading-tight">
                  Economia por unidade
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Quanto cada unidade economizou em {refMonthLower} e o que ainda foi pago na conta
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold tabular-nums">
                Total: {fmtCurrency(totalUnitsEconomyBrl, 0)}
              </span>
            </div>

            <div className="mt-4 space-y-2.5">
              {stackedUnitRows.map((row) => {
                const econW = (row.economyBrl / maxStackedBarTotal) * 100;
                const simW = (row.simultaneousBrl / maxStackedBarTotal) * 100;
                const paidW = (row.billPaidBrl / maxStackedBarTotal) * 100;

                return (
                  <div
                    key={row.id}
                    className="grid grid-cols-12 items-center gap-3 text-xs"
                  >
                    <span className="col-span-3 sm:col-span-2 text-[11px] font-medium text-slate-600 truncate">
                      {row.label}
                    </span>

                    <div className="col-span-6 sm:col-span-7 flex items-center gap-0.5 h-3.5">
                      {econW > 0 && (
                        <div
                          className="h-full rounded-sm bg-[#0EA5E9]"
                          style={{ width: `${Math.max(1.5, econW)}%` }}
                        />
                      )}
                      {simW > 0 && (
                        <div
                          className="h-full rounded-sm bg-[#0369A1]"
                          style={{ width: `${Math.max(1, simW)}%` }}
                        />
                      )}
                      {paidW > 0 && (
                        <div
                          className="h-full rounded-sm bg-slate-300"
                          style={{ width: `${Math.max(1.5, paidW)}%` }}
                        />
                      )}
                    </div>

                    <span className="col-span-3 text-right text-[11px] font-bold text-slate-800 tabular-nums whitespace-nowrap">
                      {fmtCurrency(row.totalEconomyBrl, 0)}{' '}
                      <span className="font-medium text-slate-400">
                        · {row.savingsPct}%
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-5 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0EA5E9]" />
                Economia
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0369A1]" />
                Economia simultânea
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300" />
                Conta paga
              </span>
            </div>
          </section>
        )}

        {/* =============================================================== */}
        {/* 11. DETALHAMENTO (UCs table with bills OR Monthly table w/o)    */}
        {/* =============================================================== */}
        {hasBillData && unitBreakdown.length > 0 ? (
          <section className="rounded-xl border border-slate-200/90 bg-white overflow-hidden print-break-inside-avoid">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-950 leading-tight">
                  Produção e rateio por unidade
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Resumo consolidado da geradora e unidades beneficiárias em{' '}
                  {refMonthLower}
                </p>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {accountsSummary.count}{' '}
                {accountsSummary.count === 1 ? 'unidade' : 'unidades'}
              </span>
            </div>

            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-500 font-semibold">
                  <th className="text-left px-4 py-2">Unidade / UC</th>
                  <th className="text-center px-2 py-2">Tipo</th>
                  <th className="text-right px-2 py-2">Consumo</th>
                  <th className="text-right px-2 py-2">Compensado</th>
                  <th className="text-right px-2 py-2">Saldo Créd.</th>
                  <th className="text-right px-2 py-2">Conta Paga</th>
                  <th className="text-right px-4 py-2">Economia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unitBreakdown.map((u) => (
                  <tr key={u.id} className="text-slate-700">
                    <td className="px-4 py-2">
                      <span className="font-bold text-slate-900 block leading-tight">
                        {u.label}
                      </span>
                      {u.ucNumber && u.ucNumber !== u.label && (
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          UC {u.ucNumber}
                          {u.sharePct > 0 ? ` · ${u.sharePct}%` : ''}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <span
                        className={`text-[10px] font-bold ${
                          u.role === 'geradora' ? 'text-sky-700' : 'text-slate-600'
                        }`}
                      >
                        {u.role === 'geradora' ? 'Geradora' : 'Beneficiária'}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {fmtInt(u.consumedKwh)} kWh
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-bold text-sky-700">
                      {fmtNum(u.compensatedKwh, 1)} kWh
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                      {fmtInt(u.creditBalanceKwh)} kWh
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {fmtCurrency(u.billPaidBrl)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-extrabold text-slate-950">
                      {fmtCurrency(u.totalEconomyBrl)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#ECF7FF]/70 border-t border-sky-200/70 font-extrabold text-slate-950">
                  <td className="px-4 py-2.5" colSpan={2}>
                    Total Consolidado
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {fmtInt(accountsSummary.totalConsumedKwh)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-sky-800">
                    {fmtNum(accountsSummary.totalCompensatedKwh, 1)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {fmtInt(accountsSummary.totalCreditBalanceKwh)} kWh
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    {fmtCurrency(accountsSummary.totalBillPaidBrl)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-sky-800">
                    {fmtCurrency(totalUnitsEconomyBrl)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
        ) : (
          historyRows.length > 0 && (
            <section className="rounded-xl border border-slate-200/90 bg-white overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-950 leading-tight">
                    Histórico mensal de geração e economia estimada
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Meses considerados no período analisado
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {historyRows.length} {historyRows.length === 1 ? 'mês' : 'meses'}
                </span>
              </div>

              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-500 font-semibold">
                    <th className="text-left px-4 py-2">Mês</th>
                    <th className="text-right px-3 py-2">Geração</th>
                    <th className="text-right px-3 py-2">Estimativa</th>
                    <th className="text-right px-3 py-2">Desempenho</th>
                    <th className="text-right px-4 py-2">Economia Estimada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyRows.map((row) => (
                    <tr key={row.monthKey} className="text-slate-700">
                      <td className="px-4 py-2 font-bold text-slate-900 tabular-nums">
                        {row.labelShort}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {fmtNum(row.generationKwh, 1)} kWh
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                        {fmtNum(row.estimatedKwh, 1)} kWh
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {row.estimatedKwh > 0 ? `${fmtNum(row.performancePct, 1)}%` : '—'}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums font-bold text-slate-950">
                        {fmtCurrency(row.economyBrl)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )
        )}

        {/* =============================================================== */}
        {/* 12. IMPACTO AMBIENTAL (Optional)                                */}
        {/* =============================================================== */}
        {profile.showEnvironmentalImpact && (
          <section className="rounded-xl border border-slate-200/90 bg-white px-5 py-4 print-break-inside-avoid">
            <p className="text-xs font-bold text-slate-900 mb-3">
              Impacto ambiental equivalente em {referenceYear}
            </p>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="py-1">
                <p className="text-lg font-extrabold text-emerald-700 tabular-nums">
                  {fmtNum(environmental.treesPlanted, 2)}
                </p>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  árvores equivalentes plantadas
                </p>
              </div>
              <div className="py-1 border-x border-slate-100">
                <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                  {fmtNum(environmental.co2TonsAvoided, 2)} tCO₂e
                </p>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  emissões de CO₂ evitadas
                </p>
              </div>
              <div className="py-1">
                <p className="text-lg font-extrabold text-sky-700 tabular-nums">
                  {fmtInt(environmental.carKmEquivalent)} km
                </p>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  evitados por carro a combustão
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Optional Notes */}
        {profile.notes && profile.notes.trim() && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-[11px] text-slate-600 leading-relaxed print-break-inside-avoid">
            <strong className="text-slate-800">Observações:</strong>{' '}
            {profile.notes}
          </div>
        )}
      </div>

      {/* Brand Footer Bar */}
      <footer className="bg-slate-950 text-white px-7 py-2.5 flex items-center justify-between text-[10px] font-semibold tracking-wide">
        <span className="text-amber-400 font-bold">ORNER ENERGIA SOLAR</span>
        <span className="text-slate-400">
          {reportFooterLabel ||
            (hasBillData
              ? 'Relatório de Produção e Rateio de Créditos'
              : 'Relatório de Produção e Economia Estimada')}
        </span>
      </footer>
    </div>
  );
};

export default EconomyReportModernSheet;
