import { BRAND_CATALOG, SolarBrand } from '../types/solar';

export type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg';

interface BrandLogoProps {
  brand: SolarBrand;
  size?: BrandLogoSize;
  className?: string;
}

const SIZE_CLASSES: Record<BrandLogoSize, { box: string; svg: string }> = {
  xs: {
    box: 'w-4 h-4 rounded-[4px] p-[2px]',
    svg: 'w-full h-full',
  },
  sm: {
    box: 'w-5 h-5 rounded-[5px] p-[2.5px]',
    svg: 'w-full h-full',
  },
  md: {
    box: 'w-7 h-7 rounded-lg p-[4px]',
    svg: 'w-full h-full',
  },
  lg: {
    box: 'w-9 h-9 rounded-lg p-[5px]',
    svg: 'w-full h-full',
  },
};

const TINT_CLASSES: Record<SolarBrand, string> = {
  growatt:
    'bg-white dark:bg-slate-900 border-emerald-200/80 dark:border-emerald-800/70',
  foxess:
    'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700',
  deye: 'bg-white dark:bg-slate-900 border-sky-200/80 dark:border-sky-800/70',
  apsystems:
    'bg-white dark:bg-slate-900 border-orange-200/80 dark:border-orange-800/70',
  goodwe:
    'bg-white dark:bg-slate-900 border-red-200/80 dark:border-red-800/70',
  intelbras:
    'bg-white dark:bg-slate-900 border-emerald-200/80 dark:border-emerald-800/70',
};

function BrandSymbolSvg({ brand, className }: { brand: SolarBrand; className: string }) {
  switch (brand) {
    case 'growatt':
      return (
        <img
          src="/assets/monitoramento/growatt.png"
          alt="Logo Growatt"
          referrerPolicy="no-referrer"
          className={`${className} object-contain scale-110`}
        />
      );

    case 'foxess':
      return (
        <img
          src="/assets/monitoramento/foxess.png"
          alt="Logo FoxESS"
          referrerPolicy="no-referrer"
          className={`${className} object-contain rounded-[2px]`}
        />
      );

    case 'deye':
      return (
        <img
          src="/assets/monitoramento/deye.png"
          alt="Logo Deye"
          referrerPolicy="no-referrer"
          className={`${className} object-contain scale-110`}
        />
      );

    case 'apsystems':
      return (
        <img
          src="/assets/monitoramento/apsystems.png"
          alt="Logo APsystems"
          referrerPolicy="no-referrer"
          className={`${className} object-contain`}
        />
      );

    case 'goodwe':
      return (
        <img
          src="/assets/monitoramento/goodwe.png"
          alt="Logo GoodWe"
          referrerPolicy="no-referrer"
          className={`${className} object-contain`}
        />
      );

    case 'intelbras':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <rect width="24" height="24" rx="5" fill="#00A335" />
          <circle cx="12" cy="7.2" r="2" fill="#FFFFFF" />
          <rect x="10.4" y="10.6" width="3.2" height="7.6" rx="1.2" fill="#FFFFFF" />
        </svg>
      );
  }
}

export function BrandLogo({ brand, size = 'sm', className = '' }: BrandLogoProps) {
  const dims = SIZE_CLASSES[size];
  const tint = TINT_CLASSES[brand];
  const label = BRAND_CATALOG[brand].name;

  return (
    <span
      role="img"
      aria-label={`Logo ${label}`}
      className={`inline-flex items-center justify-center overflow-hidden border shrink-0 select-none ${dims.box} ${tint} ${className}`}
    >
      <BrandSymbolSvg brand={brand} className={dims.svg} />
    </span>
  );
}
