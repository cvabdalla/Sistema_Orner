import {
  Check,
  ClipboardCheck,
  Compass,
  Eye,
  Monitor,
  Pencil,
  Printer,
  RotateCcw,
  Sun,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  BRAZIL_CITIES,
  DEFAULT_PAYMENT_CONDITIONS,
  DEFAULT_PROPOSAL_EXCLUSIONS,
} from '../data/solarReference';
import {
  MonthlySimulationPoint,
  OrnerClient,
  QuoteFormState,
  SolarCalculationResult,
} from '../types';
import { formatBRL, formatNumber } from '../utils/solarEngine';

const COVER_IMAGE_PATH = '/assets/aistudio/image_c17435bb.png';
const SCOPE_TIMELINE_IMAGE_PATH = '/assets/aistudio/image_78af2d5a.png';

function formatPhoneMask(value: string): string {
  const rawDigits = value.replace(/\D/g, '');
  const normalized =
    rawDigits.length >= 12 && rawDigits.length <= 13 && rawDigits.startsWith('55')
      ? rawDigits.slice(2)
      : rawDigits;
  const digits = normalized.slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

const PT_MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

function OrnerSunMark({
  className = 'w-14 h-14',
  watermark = false,
  gradientId = 'ornerSunGrad',
}: {
  className?: string;
  watermark?: boolean;
  gradientId?: string;
}) {
  const angles = [0, 72, 144, 216, 288];
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {!watermark && (
        <defs>
          <radialGradient id={gradientId} cx="42%" cy="38%" r="65%">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="58%" stopColor="#F9A825" />
            <stop offset="100%" stopColor="#F57C00" />
          </radialGradient>
        </defs>
      )}
      {angles.map((angle) => (
        <path
          key={angle}
          d="M 62 49 C 68 35, 76 19, 82 10 A 52 52 0 0 1 111 47 C 98 48, 80 51, 66 56 Z"
          fill={watermark ? '#FDE9CC' : `url(#${gradientId})`}
          transform={`rotate(${angle} 60 60)`}
        />
      ))}
    </svg>
  );
}

function OrnerBrandLockup({
  companyName,
  variant = 'hero',
}: {
  companyName: string;
  variant?: 'hero' | 'signature';
}) {
  const cleanName = companyName.trim() || 'Orner Energia Solar';
  const isOrnerDefault = cleanName.toLowerCase().startsWith('orner');
  const mainTitle = isOrnerDefault ? 'ORNER' : cleanName.toUpperCase();
  const subTitle = isOrnerDefault
    ? cleanName
        .slice(5)
        .replace(/\bltda\.?\b/gi, '')
        .trim()
        .toUpperCase() || 'ENERGIA SOLAR'
    : 'ENERGIA SOLAR';

  if (variant === 'signature') {
    return (
      <div className="inline-flex items-center gap-2.5 mt-2">
        <OrnerSunMark className="w-10 h-10 shrink-0" gradientId="ornerSunSig" />
        <div className="text-left leading-none">
          <div className="text-xl font-extrabold tracking-wide text-slate-700">
            {mainTitle}
          </div>
          <div className="text-[9px] font-bold tracking-[0.14em] text-slate-500 mt-0.5">
            {subTitle}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-3.5">
      <OrnerSunMark className="w-16 h-16 shrink-0 drop-shadow-sm" gradientId="ornerSunHero" />
      <div className="text-left leading-none text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]">
        <div className="text-[36px] font-extrabold tracking-[0.06em]">{mainTitle}</div>
        <div className="text-[13px] font-semibold tracking-[0.16em] text-white/95 mt-1">
          {subTitle}
        </div>
      </div>
    </div>
  );
}

function SectionRibbon({ title, wide = false }: { title: string; wide?: boolean }) {
  return (
    <div className="relative inline-block -ml-10 sm:-ml-12 mb-7 select-none">
      {/* Sombra pêssego deslocada para replicar a faixa inclinada do modelo */}
      <svg
        viewBox={wide ? '0 0 560 56' : '0 0 300 56'}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <polygon
          points={wide ? '0,8 558,8 544,56 0,56' : '0,8 298,8 284,56 0,56'}
          fill="#FDE3C2"
        />
        <polygon
          points={wide ? '0,0 548,0 534,48 0,48' : '0,0 288,0 274,48 0,48'}
          fill="#F5820D"
        />
      </svg>
      <div
        className={`relative z-10 py-2.5 pl-10 sm:pl-12 text-white font-extrabold tracking-wide uppercase text-lg sm:text-[21px] leading-tight ${
          wide ? 'pr-12 sm:pr-14' : 'pr-12 sm:pr-16'
        }`}
      >
        {title}
      </div>
    </div>
  );
}

function ProposalMonthlySvgChart({ data }: { data: MonthlySimulationPoint[] }) {
  const width = 490;
  const height = 278;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 50;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    100,
    ...data.map((d) => Math.max(d.consumptionKwh, d.generationKwh)),
  );
  const scaleMax = maxVal * 1.12;
  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.min(11, groupW * 0.29);
  const barGap = 2.5;
  const baselineY = padTop + plotH;

  return (
    <div className="w-full">
      <h4 className="text-center text-sm font-semibold text-slate-700 mb-1">
        Consumo x Geração (kWh/mês)
      </h4>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block"
        role="img"
        aria-label="Gráfico mensal de consumo versus geração estimada em kWh"
      >
        <defs>
          <pattern
            id="ornerConsumoStripes"
            width="4"
            height="3"
            patternUnits="userSpaceOnUse"
          >
            <rect width="4" height="3" fill="#EE7B24" />
            <rect y="0" width="4" height="1" fill="#F8AD6B" opacity="0.55" />
          </pattern>
        </defs>

        {/* Linha de base */}
        <line
          x1={padLeft}
          y1={baselineY}
          x2={width - padRight}
          y2={baselineY}
          stroke="#CBD5E1"
          strokeWidth="1"
        />

        {data.map((point, idx) => {
          const centerX = padLeft + idx * groupW + groupW / 2;
          const consX = centerX - barW - barGap / 2;
          const genX = centerX + barGap / 2;

          const consH = Math.max(2, (point.consumptionKwh / scaleMax) * plotH);
          const genH = Math.max(2, (point.generationKwh / scaleMax) * plotH);

          const consY = baselineY - consH;
          const genY = baselineY - genH;

          const consLabel = Math.round(point.consumptionKwh).toLocaleString('pt-BR');
          const genLabel = Math.round(point.generationKwh).toLocaleString('pt-BR');

          return (
            <g key={point.month}>
              {/* Barra Consumo Mensal */}
              <rect
                x={consX}
                y={consY}
                width={barW}
                height={consH}
                fill="url(#ornerConsumoStripes)"
                rx="0.5"
              />
              {/* Valor rotacionado Consumo */}
              <text
                x={consX + barW / 2 + 2.5}
                y={consY - 5}
                fontSize="8.5"
                fill="#334155"
                fontWeight="500"
                transform={`rotate(-90 ${consX + barW / 2 + 2.5} ${consY - 5})`}
              >
                {consLabel}
              </text>

              {/* Barra Geração Mensal */}
              <rect
                x={genX}
                y={genY}
                width={barW}
                height={genH}
                fill="#F7CC33"
                rx="0.5"
              />
              {/* Valor rotacionado Geração */}
              <text
                x={genX + barW / 2 + 2.5}
                y={genY - 5}
                fontSize="8.5"
                fill="#334155"
                fontWeight="500"
                transform={`rotate(-90 ${genX + barW / 2 + 2.5} ${genY - 5})`}
              >
                {genLabel}
              </text>

              {/* Rótulo do mês */}
              <text
                x={centerX}
                y={baselineY + 15}
                textAnchor="middle"
                fontSize="9.5"
                fill="#475569"
              >
                {point.month}
              </text>
            </g>
          );
        })}

        {/* Legenda inferior centralizada */}
        <g transform={`translate(${width / 2 - 102}, ${height - 14})`}>
          <rect x="0" y="0" width="9" height="9" fill="#EE7B24" rx="1" />
          <text x="13" y="8" fontSize="9.5" fill="#475569">
            Consumo Mensal
          </text>

          <rect x="108" y="0" width="9" height="9" fill="#F7CC33" rx="1" />
          <text x="121" y="8" fontSize="9.5" fill="#475569">
            Geração Mensal
          </text>
        </g>
      </svg>
    </div>
  );
}

const SCOPE_STEPS = [
  {
    number: '1',
    title: 'Projeto',
    position: 'top' as const,
    text: 'Seu projeto será desenvolvido por nosso time de engenheiros e atenderá todas as exigências normativas.',
    icon: Compass,
  },
  {
    number: '2',
    title: 'Logística',
    position: 'bottom' as const,
    text: 'Cuidaremos para que seu equipamento seja entregue com segurança no local da instalação.',
    icon: Truck,
  },
  {
    number: '3',
    title: 'Instalação',
    position: 'top' as const,
    text: 'Agendaremos a instalação para um momento conveniente à sua rotina.',
    icon: Wrench,
  },
  {
    number: '4',
    title: 'Homologação',
    position: 'bottom' as const,
    text: 'Cuidaremos de todo o processo burocrático para a homologação de seu sistema fotovoltaico junto à concessionária.',
    icon: ClipboardCheck,
  },
  {
    number: '5',
    title: 'Monitoramento',
    position: 'top' as const,
    text: 'Acompanhamos a geração de energia do seu sistema frequentemente para identificar possíveis falhas e evitar prejuízos.',
    icon: Monitor,
  },
  {
    number: '6',
    title: 'Manutenção',
    position: 'bottom' as const,
    text: 'Conheça nossos planos de manutenção e limpeza para manter a eficiência de geração de energia de seu sistema.',
    icon: Sun,
  },
];

interface ProposalDocumentProps {
  formState: QuoteFormState;
  result: SolarCalculationResult;
  clients?: OrnerClient[];
  onChange?: (updater: (prev: QuoteFormState) => QuoteFormState) => void;
  onNavigateClient?: () => void;
  readOnly?: boolean;
}

export function ProposalDocument({
  formState,
  result,
  clients,
  onChange,
  onNavigateClient,
  readOnly = false,
}: ProposalDocumentProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [scopeImgFailed, setScopeImgFailed] = useState(false);

  const city = BRAZIL_CITIES.find((c) => c.id === formState.cityId) ?? BRAZIL_CITIES[0];
  const moduleSpec = result.selectedModule;
  const inverterSpec = result.selectedInverter;
  const batterySpec = result.selectedBattery;

  const createdDate = new Date(formState.createdAt);
  const safeDate = Number.isNaN(createdDate.getTime()) ? new Date() : createdDate;
  const formatDate = (d: Date) =>
    d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const longDate = `${safeDate.getDate()} de ${PT_MONTHS[safeDate.getMonth()]} de ${safeDate.getFullYear()}`;

  const paybackLabel =
    result.paybackTotalYears >= 25
      ? '> 25 anos'
      : result.paybackMonthsRemainder === 0
        ? `${result.paybackYears} anos`
        : `${result.paybackYears} anos e ${result.paybackMonthsRemainder} meses`;

  const matchedRegisteredClient = formState.client.clientId
    ? clients?.find((c) => String(c.id) === String(formState.client.clientId))
    : undefined;
  const resolvedClientName =
    (formState.client.name ?? '').trim() || (matchedRegisteredClient?.name ?? '').trim();
  const displayCity =
    (formState.client.city ?? '').trim() ||
    (matchedRegisteredClient?.city ?? '').trim() ||
    city.city;
  const clientNameUpper = resolvedClientName.toUpperCase();
  const companyDisplay = (formState.companyName ?? '').trim() || 'Orner Energia Solar';
  const sellerPhone = (formState.sellerPhone ?? '').trim();
  const sellerEmail = (formState.sellerEmail ?? '').trim();

  const modulePowerWp = moduleSpec.power_wp ?? 585;
  const moduleModelLabel = /\b\d{3,4}\s*w(?:p)?\b/i.test(moduleSpec.model)
    ? moduleSpec.model
    : `${moduleSpec.model} ${modulePowerWp} Wp`;

  const exclusionsText =
    formState.exclusionsText !== undefined
      ? formState.exclusionsText
      : DEFAULT_PROPOSAL_EXCLUSIONS;

  const paymentItems = (formState.paymentConditions ?? DEFAULT_PAYMENT_CONDITIONS)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const sheetBaseClass =
    'proposal-page relative bg-white text-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm rounded-md overflow-hidden w-full max-w-[794px] min-h-[1100px] mx-auto flex flex-col print:border-0 print:shadow-none print:rounded-none print:max-w-none print:mx-0';

  return (
    <div className="space-y-6 print:space-y-0">
      {/* ==================== PÁGINA 1 — CAPA ==================== */}
      <article className={sheetBaseClass}>
        {/* Cabeçalho oficial da capa (já com logo Orner, foto solar ao pôr do sol e onda laranja) */}
        <div className="relative w-full bg-white overflow-hidden shrink-0">
          {!imgFailed ? (
            <img
              src={COVER_IMAGE_PATH}
              alt="Orner Energia Solar — Capa da proposta comercial"
              onError={() => setImgFailed(true)}
              className="w-full h-auto block select-none"
            />
          ) : (
            <div className="relative h-[340px] bg-gradient-to-br from-slate-900 via-amber-950 to-orange-800 overflow-hidden">
              <div className="absolute top-8 left-8 z-10">
                <OrnerBrandLockup companyName={companyDisplay} variant="hero" />
              </div>
              <svg
                viewBox="0 0 800 96"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="absolute bottom-0 left-0 w-full h-[88px] block"
              >
                <path
                  d="M0,48 C155,-14 345,-6 505,40 C625,75 725,68 800,32 L800,96 L0,96 Z"
                  fill="#F5820D"
                />
                <path
                  d="M0,62 C160,2 345,10 505,54 C625,86 725,78 800,44 L800,96 L0,96 Z"
                  fill="#FBB762"
                />
                <path
                  d="M0,74 C162,16 345,24 505,66 C625,96 725,88 800,56 L800,96 L0,96 Z"
                  fill="#FFFFFF"
                />
              </svg>
            </div>
          )}
        </div>

        {/* Corpo branco da capa com marca d'água solar à esquerda */}
        <div className="relative flex-1 px-10 sm:px-14 pt-14 pb-10 flex flex-col justify-between overflow-hidden">
          {/* Marca d'água suave do símbolo solar no canto inferior esquerdo */}
          <div className="pointer-events-none select-none absolute -left-32 -bottom-28 opacity-75">
            <OrnerSunMark className="w-[560px] h-[560px]" watermark />
          </div>

          {/* Bloco principal de título à direita */}
          <div className="relative z-10 mt-6 ml-auto text-right max-w-[490px] w-full">
            <h1 className="text-[54px] sm:text-[64px] font-extrabold leading-[0.94] tracking-tight text-[#F5820D] drop-shadow-[0_3px_4px_rgba(0,0,0,0.12)]">
              PROPOSTA
            </h1>
            <p className="text-[42px] sm:text-[52px] font-extrabold leading-[1.02] tracking-tight text-[#F9D35C] drop-shadow-[0_2px_3px_rgba(0,0,0,0.12)]">
              COMERCIAL
            </p>
            <div className="h-[3px] w-full bg-[#E87722] my-3" />
            <p className="text-[20px] sm:text-[23px] font-extrabold tracking-tight text-slate-900 uppercase">
              SISTEMA FOTOVOLTAICO
            </p>
          </div>

          {/* Identificação do cliente e validade à direita */}
          <div className="relative z-10 ml-auto text-right my-10">
            {resolvedClientName ? (
              <p className="text-2xl sm:text-[26px] font-semibold text-[#F5820D] uppercase tracking-tight">
                {clientNameUpper}
              </p>
            ) : !readOnly && onNavigateClient ? (
              <button
                type="button"
                onClick={onNavigateClient}
                className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-dashed border-amber-400 bg-amber-50/80 text-xs font-medium text-amber-800 hover:bg-amber-100 transition-colors"
              >
                Nenhum cliente selecionado — informar na aba Cliente e dimensionamento
              </button>
            ) : null}
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {formatDate(safeDate)}
            </p>
            <p className="text-base text-slate-500 mt-0.5 tabular-nums">
              Proposta válida por {formState.validUntilDays} dias
            </p>
          </div>

          {/* Rodapé centralizado do consultor */}
          <div className="relative z-10 text-center pt-4 space-y-1">
            <p className="text-base font-medium text-slate-700">
              {formState.sellerName || 'Consultor técnico'}
            </p>
            {sellerPhone && (
              <p className="inline-flex items-center justify-center gap-2 text-sm text-slate-700 tabular-nums">
                <svg
                  viewBox="0 0 24 24"
                  className="w-4 h-4 shrink-0"
                  aria-hidden="true"
                >
                  <rect width="24" height="24" rx="5" fill="#25D366" />
                  <path
                    d="M12 5.2a6.6 6.6 0 0 0-5.7 9.9L5.5 18.8l3.8-1a6.6 6.6 0 1 0 2.7-12.6zm3.7 9.3c-.2.5-1 .9-1.4 1-.4.1-.9.1-1.4-.1-.3-.1-.8-.3-1.3-.5-2.3-1-3.8-3.3-3.9-3.5-.1-.2-.9-1.2-.9-2.3 0-1.1.6-1.6.8-1.9.2-.2.5-.3.7-.3h.5c.2 0 .4.1.5.4.2.5.7 1.7.7 1.8.1.1.1.3 0 .4-.1.2-.2.3-.3.4-.1.1-.3.3-.4.4-.1.1-.2.3-.1.5.1.2.6 1 1.3 1.6.9.8 1.6 1 1.9 1.1.2.1.4.1.5-.1.1-.2.6-.7.7-.9.2-.2.3-.2.5-.1.2.1 1.4.7 1.6.8.2.1.4.2.5.3.1.2.1.7-.1 1.2z"
                    fill="#FFFFFF"
                  />
                </svg>
                <span>{sellerPhone}</span>
              </p>
            )}
            {sellerEmail && (
              <p className="flex items-center justify-center gap-2 text-sm text-slate-700">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="1.7"
                  className="w-4 h-4 shrink-0"
                  aria-hidden="true"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="M3 7l9 6 9-6" />
                </svg>
                <span>{sellerEmail}</span>
              </p>
            )}
            {!sellerPhone && !sellerEmail && !readOnly && (
              <p className="no-print text-[11px] text-slate-400">
                Preencha o WhatsApp e e-mail do consultor na barra acima para exibir aqui.
              </p>
            )}
          </div>
        </div>
      </article>

      {/* ==================== PÁGINA 2 — SEU PROJETO ==================== */}
      <article className={`${sheetBaseClass} px-10 sm:px-12 py-12 justify-between`}>
        <div>
          <SectionRibbon title="SEU PROJETO" />

          {/* Especificação do sistema fotovoltaico */}
          <section className="mt-2">
            <h2 className="text-[19px] font-bold text-[#E8821A] uppercase tracking-tight mb-6">
              ESPECIFICAÇÃO DO SISTEMA FOTOVOLTAICO
            </h2>

            <div className="max-w-[560px] mx-auto">
              <div className="grid grid-cols-12 mb-2 text-center text-base font-bold text-[#E8821A]">
                <div className="col-span-7">Descrição</div>
                <div className="col-span-5">Quantidade</div>
              </div>

              <div className="space-y-3">
                {/* Módulos */}
                <div className="grid grid-cols-12 rounded-full border-[1.5px] border-[#F5820D] overflow-hidden bg-white">
                  <div className="col-span-7 bg-[#F5820D] text-white px-5 py-3 flex flex-col items-center justify-center text-center leading-snug">
                    <span className="text-sm font-bold uppercase">
                      {moduleSpec.brand}
                    </span>
                    <span className="text-sm font-semibold">{moduleModelLabel}</span>
                  </div>
                  <div className="col-span-5 bg-white text-[#E8821A] text-lg font-bold tabular-nums flex items-center justify-center">
                    {result.moduleCount}
                  </div>
                </div>

                {/* Inversor / Microinversor / Híbrido */}
                <div className="grid grid-cols-12 rounded-full border-[1.5px] border-[#F5820D] overflow-hidden bg-white">
                  <div className="col-span-7 bg-[#F5820D] text-white px-5 py-3 flex flex-col items-center justify-center text-center leading-snug">
                    <span className="text-sm font-bold uppercase">
                      {inverterSpec.brand}
                    </span>
                    <span className="text-sm font-semibold">{inverterSpec.model}</span>
                  </div>
                  <div className="col-span-5 bg-white text-[#E8821A] text-lg font-bold tabular-nums flex items-center justify-center">
                    {result.inverterQty}
                  </div>
                </div>

                {/* Bateria (somente quando sistema híbrido) */}
                {result.isHybrid && batterySpec && (
                  <div className="grid grid-cols-12 rounded-full border-[1.5px] border-[#F5820D] overflow-hidden bg-white">
                    <div className="col-span-7 bg-[#F5820D] text-white px-5 py-3 flex flex-col items-center justify-center text-center leading-snug">
                      <span className="text-sm font-bold uppercase">
                        {batterySpec.brand} (BATERIA)
                      </span>
                      <span className="text-sm font-semibold">{batterySpec.model}</span>
                    </div>
                    <div className="col-span-5 bg-white text-[#E8821A] text-lg font-bold tabular-nums flex items-center justify-center">
                      {result.batteryQty}
                    </div>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-600 mt-3 leading-relaxed">
                ² Os equipamentos, marcas de placas e inversores podem ser alterados de acordo com a
                disponibilidade do fornecedor.
              </p>
            </div>
          </section>

          {/* Estimativa de produção */}
          <section className="mt-10">
            <h2 className="text-[19px] font-bold text-[#E8821A] uppercase tracking-tight mb-6">
              ESTIMATIVA DE PRODUÇÃO DO SISTEMA FOTOVOLTAICO
            </h2>

            <div className="grid grid-cols-12 gap-5 items-start">
              {/* Coluna esquerda: 6 indicadores empilhados */}
              <div className="col-span-12 sm:col-span-4 space-y-4">
                <div>
                  <p className="text-xs font-bold text-slate-900">Potência Instalada</p>
                  <p className="mt-0.5 tabular-nums">
                    <span className="text-lg font-extrabold text-[#F5820D]">
                      {formatNumber(result.installedPowerKwp, 2)}
                    </span>{' '}
                    <span className="text-xs text-slate-600">kWp</span>
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-900">Área mínima necessária</p>
                  <p className="mt-0.5 tabular-nums">
                    <span className="text-lg font-extrabold text-[#F5820D]">
                      {formatNumber(result.totalAreaM2, 0)}
                    </span>{' '}
                    <span className="text-xs text-slate-600">m²</span>
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-900">Quantidade de painéis</p>
                  <p className="mt-0.5 tabular-nums">
                    <span className="text-lg font-extrabold text-[#F5820D]">
                      {result.moduleCount}
                    </span>{' '}
                    <span className="text-xs text-slate-600">
                      módulos de {modulePowerWp}W
                    </span>
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-900">Produção mensal</p>
                  <p className="mt-0.5 tabular-nums">
                    <span className="text-lg font-extrabold text-[#F5820D]">
                      {formatNumber(result.estimatedMonthlyGenKwh, 0)}
                    </span>{' '}
                    <span className="text-xs text-slate-600">kWh/mês</span>
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-900">Tempo de payback</p>
                  <p className="mt-0.5 text-base font-extrabold text-[#F5820D] tabular-nums">
                    {paybackLabel}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-900">Economia anual</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#F5820D] tabular-nums">
                    {formatBRL(result.firstYearSavings, 2)}
                  </p>
                </div>

                {result.isHybrid && batterySpec && (
                  <div>
                    <p className="text-xs font-bold text-slate-900">Armazenamento (backup)</p>
                    <p className="mt-0.5 tabular-nums">
                      <span className="text-base font-extrabold text-[#F5820D]">
                        {formatNumber(result.batteryTotalKwh, 2)} kWh
                      </span>{' '}
                      <span className="text-xs text-slate-600">
                        (~{formatNumber(result.estimatedAutonomyHours, 1)}h)
                      </span>
                    </p>
                  </div>
                )}
              </div>

              {/* Coluna direita: gráfico Consumo x Geração em SVG puro */}
              <div className="col-span-12 sm:col-span-8">
                <ProposalMonthlySvgChart data={result.monthlyData} />
              </div>
            </div>
          </section>
        </div>

        <p className="text-[10.5px] text-slate-600 leading-relaxed pt-6">
          ¹ A produção de eletricidade é uma estimativa baseada em um banco de dados de Energia
          Solar (INPE), com médias históricas de irradiação no plano inclinado com ângulo igual a
          latitude do local. A atual performance pode variar.
        </p>
      </article>

      {/* ==================== PÁGINA 3 — ESCOPO E IMPLANTAÇÃO + EXCLUSÕES ==================== */}
      <article className={`${sheetBaseClass} px-10 sm:px-12 py-12`}>
        <SectionRibbon title="ESCOPO E IMPLANTAÇÃO DO PROJETO" wide />

        <div className="space-y-2 text-[13.5px] text-slate-700 leading-relaxed mt-1">
          <p>
            A <strong className="font-bold text-slate-900">{companyDisplay}</strong> irá fornecer
            um sistema TURN KEY com todos os componentes do sistema incluindo materiais,
            equipamentos e mão de obra de instalação. Todo o trabalho irá cumprir com o requisito
            previsto por todas as leis aplicáveis, normas, instruções e recomendações do fabricante
            e requisitos de segurança.
          </p>
          <p>Realizamos as seguintes tarefas no projeto:</p>
        </div>

        {/* Linha do tempo horizontal de 6 etapas (arte completa oficial) */}
        <section className="my-8 -mx-4 sm:-mx-6">
          {!scopeImgFailed ? (
            <img
              src={SCOPE_TIMELINE_IMAGE_PATH}
              alt="Etapas de implantação do projeto: 1 Projeto, 2 Logística, 3 Instalação, 4 Homologação, 5 Monitoramento e 6 Manutenção"
              onError={() => setScopeImgFailed(true)}
              className="w-full h-auto block select-none"
            />
          ) : (
            <div className="px-4 sm:px-6">
              {/* Linha superior: textos ímpares + ícones pares */}
              <div className="grid grid-cols-6 gap-2 items-end mb-2.5 min-h-[78px]">
                {SCOPE_STEPS.map((step) => {
                  const Icon = step.icon;
                  if (step.position === 'top') {
                    return (
                      <div
                        key={step.number}
                        className="text-[9.5px] leading-snug text-slate-700 px-1"
                      >
                        {step.text}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={step.number}
                      className="flex justify-center items-end pb-1"
                    >
                      <div className="w-11 h-11 rounded-lg bg-orange-50 border border-orange-200 flex items-center justify-center text-[#E8821A]">
                        <Icon className="w-5 h-5" />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Barra laranja contínua com números grandes 1..6 */}
              <div className="grid grid-cols-6 bg-gradient-to-r from-[#F5820D] via-[#F7941D] to-[#F5820D] rounded-xs text-white py-2.5 px-1">
                {SCOPE_STEPS.map((step) => (
                  <div
                    key={step.number}
                    className="flex items-center justify-center gap-1 px-1"
                  >
                    <span className="text-2xl font-extrabold leading-none tabular-nums">
                      {step.number}
                    </span>
                    <span className="text-[11px] font-bold leading-tight">
                      {step.title}
                    </span>
                  </div>
                ))}
              </div>

              {/* Linha inferior: ícones ímpares + textos pares */}
              <div className="grid grid-cols-6 gap-2 items-start mt-2.5 min-h-[78px]">
                {SCOPE_STEPS.map((step) => {
                  const Icon = step.icon;
                  if (step.position === 'bottom') {
                    return (
                      <div
                        key={step.number}
                        className="text-[9.5px] leading-snug text-slate-700 px-1"
                      >
                        {step.text}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={step.number}
                      className="flex justify-center items-start pt-1"
                    >
                      <div className="w-11 h-11 rounded-lg bg-orange-50 border border-orange-200 flex items-center justify-center text-[#E8821A]">
                        <Icon className="w-5 h-5" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Exclusões */}
        <section className="mt-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-[20px] font-bold text-[#E8821A] uppercase tracking-tight">
              EXCLUSÕES
            </h2>
            {!readOnly && onChange && exclusionsText !== DEFAULT_PROPOSAL_EXCLUSIONS && (
              <button
                type="button"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    exclusionsText: DEFAULT_PROPOSAL_EXCLUSIONS,
                  }))
                }
                className="no-print inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-orange-700"
              >
                <RotateCcw className="w-3 h-3" />
                Restaurar texto padrão
              </button>
            )}
          </div>

          {readOnly || !onChange ? (
            <p className="text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-line">
              {exclusionsText}
            </p>
          ) : (
            <>
              <textarea
                rows={5}
                value={exclusionsText}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, exclusionsText: e.target.value }))
                }
                className="no-print w-full p-3 text-[13.5px] text-slate-700 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:outline-none focus:border-[#F5820D]"
              />
              <p className="hidden print:block text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-line">
                {exclusionsText}
              </p>
            </>
          )}
        </section>
      </article>

      {/* ==================== PÁGINA 4 — INVESTIMENTO E ASSINATURAS ==================== */}
      <article className={`${sheetBaseClass} px-10 sm:px-12 py-12`}>
        <SectionRibbon title="INVESTIMENTO" />

        {/* Cápsula do Valor da Proposta */}
        <div className="mt-8 grid grid-cols-12 rounded-full border-[1.5px] border-[#F5820D] overflow-hidden bg-white">
          <div className="col-span-12 sm:col-span-4 bg-[#F5820D] text-white font-bold text-lg sm:text-xl py-4 px-5 flex items-center justify-center text-center">
            Valor da Proposta
          </div>
          <div className="col-span-6 sm:col-span-4 bg-white py-3 px-4 flex flex-col items-center justify-center text-center">
            <span className="text-xs font-bold text-slate-700">Potência</span>
            <span className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              {formatNumber(result.installedPowerKwp, 2)} kWp
            </span>
          </div>
          <div className="col-span-6 sm:col-span-4 bg-white py-3 px-5 flex items-center justify-center text-center">
            <span className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">
              {formatBRL(result.finalPrice, 2)}
            </span>
          </div>
        </div>

        {/* Validade, pagamento à vista e ressalva de visita técnica */}
        <div className="mt-3 px-3 sm:px-6 space-y-1">
          <p className="text-xs text-slate-700 tabular-nums">
            Os termos desta proposta expiram em {formState.validUntilDays} dias. A partir de{' '}
            {formatDate(safeDate)}.
          </p>
          <p className="text-sm italic font-medium text-slate-700">
            Valor para pagamento à vista
          </p>
          <p className="text-[11px] text-slate-600 leading-relaxed pt-3">
            O valor da proposta inicial pode sofrer alteração após a visita técnica, devido a
            possíveis adequações de projeto para maior performance dos equipamentos e/ou
            disponibilidade de equipamentos nos fornecedores.
          </p>
        </div>

        {/* Condições de pagamento */}
        <section className="mt-10">
          <h2 className="text-[20px] font-bold text-[#E8821A] uppercase tracking-tight mb-3">
            CONDIÇÕES DE PAGAMENTO
          </h2>

          <p className="text-[13.5px] text-slate-700 mb-3">
            O pagamento também poderá ser realizado nas seguintes condições com valores a negociar:
          </p>

          <ul className="list-disc pl-7 space-y-1.5 text-[13.5px] text-slate-700">
            {paymentItems.map((item, idx) => (
              <li key={`${item}-${idx}`}>{item}</li>
            ))}
          </ul>
        </section>

        {/* Cidade e data por extenso */}
        <p className="text-sm text-slate-700 mt-16">
          {displayCity}, {longDate}
        </p>

        {/* Assinaturas */}
        <div className="mt-16 grid grid-cols-2 gap-12 items-start">
          <div className="text-center">
            <div className="border-t border-dashed border-slate-500 pt-2">
              {resolvedClientName ? (
                <>
                  <p className="text-xs font-semibold text-slate-800 uppercase">
                    {clientNameUpper}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wide mt-0.5">
                    Assinatura do cliente
                  </p>
                </>
              ) : (
                <p className="text-xs font-medium text-slate-600 uppercase">
                  Assinatura do cliente
                </p>
              )}
            </div>
          </div>

          <div className="text-center">
            <div className="border-t border-dashed border-slate-500 pt-2">
              <p className="text-xs font-medium text-slate-700">
                {formState.sellerName || 'Consultor comercial'}
              </p>
              <OrnerBrandLockup companyName={companyDisplay} variant="signature" />
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}

interface ProposalPreviewModalProps {
  open: boolean;
  formState: QuoteFormState;
  result: SolarCalculationResult;
  clients?: OrnerClient[];
  onClose: () => void;
  onEditInTab?: () => void;
}

export function ProposalPreviewModal({
  open,
  formState,
  result,
  clients = [],
  onClose,
  onEditInTab,
}: ProposalPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const matchedClient = formState.client.clientId
    ? clients.find((c) => String(c.id) === String(formState.client.clientId))
    : undefined;
  const modalClientName =
    formState.client.name?.trim() || matchedClient?.name?.trim() || '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visualização da proposta comercial"
      className="no-print fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex flex-col"
    >
      <div className="bg-slate-900 border-b border-slate-800 px-4 sm:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0 flex items-center gap-2.5 text-sm text-white">
          <Eye className="w-4 h-4 text-orange-400 shrink-0" />
          <span className="font-semibold truncate">
            Proposta comercial · {formState.code}
          </span>
          <span className="text-slate-400 text-xs truncate hidden sm:inline">
            {modalClientName || 'Projeto personalizado'} · 4 páginas
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onEditInTab && (
            <button
              type="button"
              onClick={onEditInTab}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors whitespace-nowrap"
            >
              Editar dados da proposta
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir ou salvar PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar visualização da proposta"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Fechar</span>
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto p-4 sm:p-8"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <ProposalDocument
          formState={formState}
          result={result}
          clients={clients}
          readOnly
        />
      </div>
    </div>
  );
}

interface ProposalPreviewViewProps {
  formState: QuoteFormState;
  result: SolarCalculationResult;
  clients?: OrnerClient[];
  readOnly?: boolean;
  onChange: (updater: (prev: QuoteFormState) => QuoteFormState) => void;
  onOpenPreview?: () => void;
  onNavigateClient?: () => void;
}

export function ProposalPreviewView({
  formState,
  result,
  clients = [],
  readOnly = false,
  onChange,
  onOpenPreview,
  onNavigateClient,
}: ProposalPreviewViewProps) {
  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const sellerInputRef = useRef<HTMLInputElement>(null);

  const currentPaymentConditions =
    formState.paymentConditions ?? DEFAULT_PAYMENT_CONDITIONS;

  const toggleEditHeader = () => {
    setIsEditingHeader((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => {
          sellerInputRef.current?.focus();
        });
      }
      return next;
    });
  };

  const handleHeaderKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      setIsEditingHeader(false);
    }
  };

  const headerInputClass = isEditingHeader
    ? 'bg-white dark:bg-slate-950 border-indigo-400 dark:border-indigo-500 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500'
    : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-not-allowed';

  const handleAppendFinancingLine = () => {
    const financingLine = `Financiamento Bancário (${formState.financial.financingMonths}× estimadas de ${formatBRL(result.financingInstallment, 2)})`;
    onChange((prev) => {
      const lines = (prev.paymentConditions ?? DEFAULT_PAYMENT_CONDITIONS)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const filtered = lines.filter(
        (l) => !l.toLowerCase().startsWith('financiamento bancário'),
      );
      return {
        ...prev,
        paymentConditions: [...filtered, financingLine].join('\n'),
      };
    });
  };

  return (
    <div className="space-y-6">
      {/* Barra de configuração da proposta */}
      <section className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 lg:p-4 space-y-3.5">
        <div className="flex flex-wrap lg:flex-nowrap items-end gap-2">
          <div className="flex-1 min-w-[125px]">
            <label
              htmlFor="prop-seller"
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap"
            >
              Consultor comercial
            </label>
            <input
              ref={sellerInputRef}
              id="prop-seller"
              type="text"
              disabled={!isEditingHeader}
              value={formState.sellerName}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, sellerName: e.target.value }))
              }
              onKeyDown={handleHeaderKeyDown}
              className={`w-full h-8 px-2.5 text-xs border rounded-md transition-colors ${headerInputClass}`}
            />
          </div>

          <div className="w-full sm:w-[136px] shrink-0">
            <label
              htmlFor="prop-seller-phone"
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap"
            >
              WhatsApp do consultor
            </label>
            <input
              id="prop-seller-phone"
              type="tel"
              inputMode="tel"
              maxLength={15}
              disabled={!isEditingHeader}
              placeholder="(19) 99700-5008"
              value={formatPhoneMask(formState.sellerPhone ?? '')}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  sellerPhone: formatPhoneMask(e.target.value),
                }))
              }
              onKeyDown={handleHeaderKeyDown}
              className={`w-full h-8 px-2.5 text-xs tabular-nums border rounded-md transition-colors ${headerInputClass}`}
            />
          </div>

          <div className="flex-[1.3] min-w-[165px]">
            <label
              htmlFor="prop-seller-email"
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap"
            >
              E-mail do consultor
            </label>
            <input
              id="prop-seller-email"
              type="email"
              disabled={!isEditingHeader}
              placeholder="consultor@orner.com.br"
              value={formState.sellerEmail ?? ''}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, sellerEmail: e.target.value }))
              }
              onKeyDown={handleHeaderKeyDown}
              className={`w-full h-8 px-2.5 text-xs border rounded-md transition-colors ${headerInputClass}`}
            />
          </div>

          <div className="w-[82px] shrink-0">
            <label
              htmlFor="prop-validity"
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap"
            >
              Validade (dias)
            </label>
            <input
              id="prop-validity"
              type="number"
              min="1"
              max="60"
              disabled={!isEditingHeader}
              value={formState.validUntilDays}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  validUntilDays: Math.max(1, Math.round(Number(e.target.value) || 5)),
                }))
              }
              onKeyDown={handleHeaderKeyDown}
              className={`w-full h-8 px-2.5 text-xs tabular-nums border rounded-md transition-colors ${headerInputClass}`}
            />
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={toggleEditHeader}
              title={
                isEditingHeader
                  ? 'Concluir edição dos dados do consultor e validade'
                  : 'Editar dados do consultor e validade'
              }
              aria-label={
                isEditingHeader
                  ? 'Concluir edição dos dados do consultor e validade'
                  : 'Editar dados do consultor e validade'
              }
              className={`inline-flex items-center justify-center h-8 w-8 shrink-0 rounded-md border transition-colors ${
                isEditingHeader
                  ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                  : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isEditingHeader ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Pencil className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenPreview && (
              <button
                type="button"
                onClick={onOpenPreview}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                Visualizar proposta
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir ou salvar PDF
            </button>
          </div>
        </div>

        {/* Linha inferior: condições de pagamento exibidas na Página 4 */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="prop-payment-conditions"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Condições de pagamento a negociar (página 4 — uma opção por linha)
            </label>
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAppendFinancingLine}
                  className="text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:underline"
                >
                  + Incluir parcela simulada ({formState.financial.financingMonths}× de{' '}
                  {formatBRL(result.financingInstallment, 2)})
                </button>
                {currentPaymentConditions !== DEFAULT_PAYMENT_CONDITIONS && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange((prev) => ({
                        ...prev,
                        paymentConditions: DEFAULT_PAYMENT_CONDITIONS,
                      }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restaurar padrão
                  </button>
                )}
              </div>
            )}
          </div>
          <textarea
            id="prop-payment-conditions"
            rows={3}
            disabled={readOnly}
            value={currentPaymentConditions}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, paymentConditions: e.target.value }))
            }
            className="w-full p-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 disabled:text-slate-600 dark:disabled:text-slate-300 rounded-md"
          />
        </div>
      </section>

      {/* Folhas A4 da Proposta (4 páginas no padrão Orner Energia Solar) */}
      <ProposalDocument
        formState={formState}
        result={result}
        clients={clients}
        readOnly={readOnly}
        onChange={readOnly ? undefined : onChange}
        onNavigateClient={readOnly ? undefined : onNavigateClient}
      />
    </div>
  );
}
