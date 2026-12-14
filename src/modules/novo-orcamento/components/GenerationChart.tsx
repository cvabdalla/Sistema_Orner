import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MonthlySimulationPoint } from '../types';
import { formatNumber } from '../utils/solarEngine';

interface GenerationChartProps {
  data: MonthlySimulationPoint[];
  height?: number;
  forceLight?: boolean;
}

export function GenerationChart({
  data,
  height = 260,
  forceLight = false,
}: GenerationChartProps) {
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
          barGap={2}
          barCategoryGap="22%"
        >
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke={forceLight ? '#e2e8f0' : 'rgba(148, 163, 184, 0.25)'}
          />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            axisLine={{ stroke: 'rgba(148, 163, 184, 0.3)' }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(val: number) => `${formatNumber(val, 0)}`}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
            content={({ active, payload, label }) => {
              if (!active || !payload || payload.length === 0) return null;
              const point = payload[0].payload as MonthlySimulationPoint;
              return (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2.5 shadow-sm text-xs">
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                    {label} · HSP {formatNumber(point.hsp, 2)} kWh/m²/dia
                  </p>
                  <div className="space-y-1 tabular-nums">
                    <div className="flex items-center justify-between gap-4">
                      <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-sans">
                        <span className="w-2 h-2 rounded-xs bg-orange-600 inline-block" />
                        Geração estimada
                      </span>
                      <span className="font-semibold text-orange-700 dark:text-orange-400">
                        {formatNumber(point.generationKwh, 0)} kWh
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-sans">
                        <span className="w-2 h-2 rounded-xs bg-slate-500 dark:bg-slate-400 inline-block" />
                        Consumo mensal
                      </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatNumber(point.consumptionKwh, 0)} kWh
                      </span>
                    </div>
                    <div className="pt-1 mt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                      <span className="text-slate-600 dark:text-slate-400 font-sans">
                        Saldo mensal
                      </span>
                      <span
                        className={`font-semibold ${
                          point.balanceKwh >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {point.balanceKwh >= 0 ? '+' : ''}
                        {formatNumber(point.balanceKwh, 0)} kWh
                      </span>
                    </div>
                  </div>
                </div>
              );
            }}
          />
          <Bar
            dataKey="generationKwh"
            name="Geração estimada (kWh)"
            fill="#ea580c"
            radius={[3, 3, 0, 0]}
            maxBarSize={18}
          />
          <Bar
            dataKey="consumptionKwh"
            name="Consumo mensal (kWh)"
            fill={forceLight ? '#334155' : '#64748b'}
            radius={[3, 3, 0, 0]}
            maxBarSize={18}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
