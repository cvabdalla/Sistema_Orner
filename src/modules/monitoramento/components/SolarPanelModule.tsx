import React from 'react';
import { ModuleChannelInfo } from '../services/connectorApi';
import { formatInt, formatNumber } from '../utils/formatters';

interface SolarPanelModuleProps {
  channel: ModuleChannelInfo;
}

/**
 * Stylized monocrystalline solar panel tile with real cell grid geometry,
 * anodized frame bezel, and high-contrast status coloring.
 */
export const SolarPanelModule: React.FC<SolarPanelModuleProps> = ({ channel }) => {
  const isOffline = channel.status === 'offline';
  const isWarning = channel.status === 'warning';

  const shortInputTag = (() => {
    if (!channel.sublabel) return '';
    const m = channel.sublabel.match(/(CH\d+|PV\d+)/i);
    return m ? m[1].toUpperCase() : '';
  })();

  const isSeriesPair = Boolean(
    channel.sublabel && /s[ée]rie/i.test(channel.sublabel)
  );

  const frameClasses = isOffline
    ? 'border-red-400/80 dark:border-red-700/80 bg-slate-800'
    : isWarning
      ? 'border-amber-400/90 dark:border-amber-600/80 bg-amber-950'
      : 'border-slate-300 dark:border-slate-600 bg-slate-900';

  const cellGradientClass = isOffline
    ? 'from-slate-800 via-slate-900 to-zinc-900'
    : isWarning
      ? 'from-amber-900 via-amber-950 to-stone-950'
      : 'from-[#0E2A4F] via-[#133869] to-[#0B203D]';

  const gridLineStroke = isOffline
    ? 'rgba(248, 113, 113, 0.20)'
    : isWarning
      ? 'rgba(251, 191, 36, 0.24)'
      : 'rgba(147, 197, 253, 0.24)';

  const busbarStroke = isOffline
    ? 'rgba(255, 255, 255, 0.08)'
    : isWarning
      ? 'rgba(254, 243, 199, 0.14)'
      : 'rgba(219, 234, 254, 0.16)';

  const topStripClass = isOffline
    ? 'bg-red-500'
    : isWarning
      ? 'bg-amber-400'
      : 'bg-emerald-400';

  const statusLabel = isOffline
    ? 'Parada'
    : isWarning
      ? 'Baixa'
      : 'Funcionando';

  const statusTextClass = isOffline
    ? 'text-red-300'
    : isWarning
      ? 'text-amber-200'
      : 'text-emerald-300';

  const subMetricTextClass = isOffline
    ? 'text-slate-300'
    : isWarning
      ? 'text-amber-100/90'
      : 'text-sky-100/90';

  return (
    <div className="flex flex-col items-stretch group">
      {/* Anodized aluminum solar panel frame */}
      <div
        className={`relative rounded-md border-2 overflow-hidden shadow-xs transition-transform duration-150 group-hover:-translate-y-0.5 ${frameClasses}`}
      >
        {/* Top operational status edge */}
        <div className={`h-1 w-full ${topStripClass}`} />

        {/* Photovoltaic monocrystalline silicon cell surface */}
        <div
          className={`relative px-2.5 py-2.5 bg-gradient-to-br ${cellGradientClass}`}
        >
          {/* SVG solar cell matrix (3x4 monocrystalline grid + silver busbars + chamfer dots) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 120 96"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            {/* Vertical cell dividers (3 columns) */}
            <line x1="40" y1="0" x2="40" y2="96" stroke={gridLineStroke} strokeWidth="1" />
            <line x1="80" y1="0" x2="80" y2="96" stroke={gridLineStroke} strokeWidth="1" />

            {/* Horizontal cell dividers (4 rows) */}
            <line x1="0" y1="24" x2="120" y2="24" stroke={gridLineStroke} strokeWidth="1" />
            <line x1="0" y1="48" x2="120" y2="48" stroke={gridLineStroke} strokeWidth="1" />
            <line x1="0" y1="72" x2="120" y2="72" stroke={gridLineStroke} strokeWidth="1" />

            {/* Fine vertical silver busbars inside cells */}
            <line x1="13" y1="0" x2="13" y2="96" stroke={busbarStroke} strokeWidth="0.6" />
            <line x1="27" y1="0" x2="27" y2="96" stroke={busbarStroke} strokeWidth="0.6" />
            <line x1="53" y1="0" x2="53" y2="96" stroke={busbarStroke} strokeWidth="0.6" />
            <line x1="67" y1="0" x2="67" y2="96" stroke={busbarStroke} strokeWidth="0.6" />
            <line x1="93" y1="0" x2="93" y2="96" stroke={busbarStroke} strokeWidth="0.6" />
            <line x1="107" y1="0" x2="107" y2="96" stroke={busbarStroke} strokeWidth="0.6" />

            {/* Classic monocrystalline cell corner diamonds */}
            {[40, 80].map((cx) =>
              [24, 48, 72].map((cy) => (
                <polygon
                  key={`${cx}-${cy}`}
                  points={`${cx},${cy - 2.4} ${cx + 2.4},${cy} ${cx},${cy + 2.4} ${cx - 2.4},${cy}`}
                  fill={gridLineStroke}
                />
              ))
            )}
          </svg>

          {/* Tempered solar glass diagonal sheen + legibility scrim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/12 via-transparent to-black/30"
          />

          {/* Foreground telemetry content */}
          <div className="relative z-10 flex flex-col justify-between min-h-[72px]">
            <div className="flex items-center justify-between gap-1 text-[10px] leading-none">
              <span className="font-semibold text-white/75 tracking-tight">
                {shortInputTag || 'PV'}
              </span>
              <span className={`font-semibold whitespace-nowrap ${statusTextClass}`}>
                {statusLabel}
              </span>
            </div>

            {channel.todayKwh !== undefined ? (
              <div className="mt-2.5 text-center tabular-nums">
                <p className="text-[15px] font-bold text-white leading-tight drop-shadow-xs">
                  {formatNumber(channel.todayKwh, 2)}{' '}
                  <span className="text-[11px] font-semibold text-white/85">kWh</span>
                </p>
                <p className={`text-[11px] mt-0.5 leading-tight ${subMetricTextClass}`}>
                  {channel.powerW !== undefined
                    ? `${formatInt(channel.powerW)} W agora`
                    : 'Hoje'}
                </p>
              </div>
            ) : (
              <div className="mt-2.5 text-center tabular-nums">
                <p className="text-[15px] font-bold text-white leading-tight drop-shadow-xs">
                  {channel.powerW !== undefined
                    ? `${formatInt(channel.powerW)}`
                    : '—'}{' '}
                  {channel.powerW !== undefined && (
                    <span className="text-[11px] font-semibold text-white/85">W</span>
                  )}
                </p>
                <p className={`text-[10px] mt-0.5 leading-tight ${subMetricTextClass}`}>
                  {channel.voltageV !== undefined
                    ? `${formatNumber(channel.voltageV, 1)} V`
                    : '—'}{' '}
                  ·{' '}
                  {channel.currentA !== undefined
                    ? `${formatNumber(channel.currentA, 1)} A`
                    : '—'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clean caption underneath the panel (zero truncation) */}
      <div className="mt-1.5 text-center leading-tight">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          {channel.channel}
        </p>
        {isSeriesPair && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            Par em série
          </p>
        )}
      </div>
    </div>
  );
};
