import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  AlertSeverity,
  BRAND_CATALOG,
  PlantStatus,
  SolarBrand,
} from '../types/solar';
import { BrandLogo, BrandLogoSize } from './BrandLogo';

interface StatusIndicatorProps {
  status: PlantStatus;
  compact?: boolean;
}

export function StatusIndicator({ status, compact = false }: StatusIndicatorProps) {
  if (status === 'online') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Online' : 'Operando'}</span>
      </span>
    );
  }

  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Alerta</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap shrink-0">
      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Offline</span>
    </span>
  );
}

interface SeverityLabelProps {
  severity: AlertSeverity;
}

export function SeverityLabel({ severity }: SeverityLabelProps) {
  if (severity === 'critical') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 whitespace-nowrap shrink-0">
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Crítico</span>
      </span>
    );
  }

  if (severity === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Atenção</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
      <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Informativo</span>
    </span>
  );
}

interface BrandLabelProps {
  brand: SolarBrand;
  showPortal?: boolean;
  size?: BrandLogoSize;
}

export function BrandLabel({
  brand,
  showPortal = false,
  size = 'sm',
}: BrandLabelProps) {
  const meta = BRAND_CATALOG[brand];
  const isLarge = size === 'md' || size === 'lg';
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0">
      <BrandLogo brand={brand} size={size} />
      <span
        className={`${
          isLarge ? 'text-sm' : 'text-xs'
        } font-semibold text-slate-900 dark:text-slate-100`}
      >
        {meta.name}
      </span>
      {showPortal && (
        <>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {meta.portal}
          </span>
        </>
      )}
    </span>
  );
}
