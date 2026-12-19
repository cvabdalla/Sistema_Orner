import {
  BrandCatalogPreferences,
  CitySolarData,
  ConnectionPhase,
  GridVoltageOptionId,
  OrientationOption,
  OrnerStockItem,
  OrnerSystemConfig,
  OrnerUser,
  QuoteFormState,
  RoofTypeOption,
  ShadingLevel,
} from '../types';

export interface GridVoltageOption {
  id: GridVoltageOptionId;
  label: string;
  phase: ConnectionPhase;
  minKwh: number;
  preferredInverterVoltage: '127V' | '220V' | '380V';
}

export const GRID_VOLTAGE_OPTIONS: GridVoltageOption[] = [
  {
    id: 'mono_127',
    label: 'Monofásico 127V',
    phase: 'monofasico',
    minKwh: 30,
    preferredInverterVoltage: '127V',
  },
  {
    id: 'mono_220',
    label: 'Monofásico 220V',
    phase: 'monofasico',
    minKwh: 30,
    preferredInverterVoltage: '220V',
  },
  {
    id: 'bi_127_220',
    label: 'Bifásico 127/220V',
    phase: 'bifasico',
    minKwh: 50,
    preferredInverterVoltage: '220V',
  },
  {
    id: 'bi_220_380',
    label: 'Bifásico 220/380V',
    phase: 'bifasico',
    minKwh: 50,
    preferredInverterVoltage: '220V',
  },
  {
    id: 'bi_277_480',
    label: 'Bifásico 277/480V',
    phase: 'bifasico',
    minKwh: 50,
    preferredInverterVoltage: '380V',
  },
  {
    id: 'tri_127_220',
    label: 'Trifásico 127/220V',
    phase: 'trifasico',
    minKwh: 100,
    preferredInverterVoltage: '220V',
  },
  {
    id: 'tri_220_380',
    label: 'Trifásico 220/380V',
    phase: 'trifasico',
    minKwh: 100,
    preferredInverterVoltage: '380V',
  },
  {
    id: 'tri_277_480',
    label: 'Trifásico 277/480V',
    phase: 'trifasico',
    minKwh: 100,
    preferredInverterVoltage: '380V',
  },
];

export function getDefaultGridVoltageForPhase(phase: ConnectionPhase): GridVoltageOptionId {
  switch (phase) {
    case 'monofasico':
      return 'mono_220';
    case 'bifasico':
      return 'bi_127_220';
    case 'trifasico':
      return 'tri_127_220';
  }
}

export const MONTH_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export interface BrazilUtilityOption {
  id: string;
  name: string;
  states: string[];
  tariffRPerKwh: number;
  fioBPct: number;
}

export const BRAZIL_UTILITIES: BrazilUtilityOption[] = [
  // Sudeste
  { id: 'cpfl-paulista', name: 'CPFL Paulista', states: ['SP'], tariffRPerKwh: 0.92, fioBPct: 28 },
  { id: 'cpfl-piratininga', name: 'CPFL Piratininga', states: ['SP'], tariffRPerKwh: 0.90, fioBPct: 28 },
  { id: 'cpfl-santa-cruz', name: 'CPFL Santa Cruz', states: ['SP', 'PR', 'MG'], tariffRPerKwh: 0.88, fioBPct: 28 },
  { id: 'enel-sp', name: 'Enel SP', states: ['SP'], tariffRPerKwh: 0.89, fioBPct: 28 },
  { id: 'edp-sp', name: 'EDP SP', states: ['SP'], tariffRPerKwh: 0.87, fioBPct: 27 },
  { id: 'neoenergia-elektro', name: 'Neoenergia Elektro', states: ['SP', 'MS'], tariffRPerKwh: 0.94, fioBPct: 29 },
  { id: 'energisa-sul-sudeste', name: 'Energisa Sul-Sudeste', states: ['SP', 'PR', 'MG'], tariffRPerKwh: 0.91, fioBPct: 28 },
  { id: 'cemig', name: 'CEMIG', states: ['MG'], tariffRPerKwh: 0.98, fioBPct: 29 },
  { id: 'energisa-minas-rio', name: 'Energisa Minas Rio', states: ['MG', 'RJ'], tariffRPerKwh: 1.03, fioBPct: 30 },
  { id: 'light', name: 'Light', states: ['RJ'], tariffRPerKwh: 1.07, fioBPct: 31 },
  { id: 'enel-rj', name: 'Enel RJ', states: ['RJ'], tariffRPerKwh: 1.09, fioBPct: 31 },
  { id: 'edp-es', name: 'EDP ES', states: ['ES'], tariffRPerKwh: 0.93, fioBPct: 28 },
  // Sul
  { id: 'copel', name: 'Copel', states: ['PR'], tariffRPerKwh: 0.86, fioBPct: 27 },
  { id: 'celesc', name: 'Celesc', states: ['SC'], tariffRPerKwh: 0.84, fioBPct: 27 },
  { id: 'rge-sul', name: 'RGE Sul (CPFL)', states: ['RS'], tariffRPerKwh: 0.92, fioBPct: 28 },
  { id: 'ceee-equatorial', name: 'CEEE Equatorial', states: ['RS'], tariffRPerKwh: 0.94, fioBPct: 29 },
  // Centro-Oeste
  { id: 'neoenergia-brasilia', name: 'Neoenergia Brasília', states: ['DF'], tariffRPerKwh: 0.91, fioBPct: 28 },
  { id: 'equatorial-goias', name: 'Equatorial Goiás', states: ['GO'], tariffRPerKwh: 0.96, fioBPct: 29 },
  { id: 'energisa-mt', name: 'Energisa Mato Grosso', states: ['MT'], tariffRPerKwh: 1.05, fioBPct: 30 },
  { id: 'energisa-ms', name: 'Energisa Mato Grosso do Sul', states: ['MS'], tariffRPerKwh: 1.02, fioBPct: 30 },
  // Nordeste
  { id: 'neoenergia-coelba', name: 'Neoenergia Coelba', states: ['BA'], tariffRPerKwh: 1.02, fioBPct: 30 },
  { id: 'neoenergia-pernambuco', name: 'Neoenergia Pernambuco', states: ['PE'], tariffRPerKwh: 0.97, fioBPct: 29 },
  { id: 'enel-ce', name: 'Enel CE', states: ['CE'], tariffRPerKwh: 0.99, fioBPct: 29 },
  { id: 'neoenergia-cosern', name: 'Neoenergia Cosern', states: ['RN'], tariffRPerKwh: 0.95, fioBPct: 28 },
  { id: 'energisa-pb', name: 'Energisa Paraíba', states: ['PB'], tariffRPerKwh: 0.94, fioBPct: 28 },
  { id: 'energisa-se', name: 'Energisa Sergipe', states: ['SE'], tariffRPerKwh: 0.93, fioBPct: 28 },
  { id: 'equatorial-al', name: 'Equatorial Alagoas', states: ['AL'], tariffRPerKwh: 1.01, fioBPct: 30 },
  { id: 'equatorial-pi', name: 'Equatorial Piauí', states: ['PI'], tariffRPerKwh: 1.04, fioBPct: 30 },
  { id: 'equatorial-ma', name: 'Equatorial Maranhão', states: ['MA'], tariffRPerKwh: 0.98, fioBPct: 29 },
  // Norte
  { id: 'equatorial-pa', name: 'Equatorial Pará', states: ['PA'], tariffRPerKwh: 1.12, fioBPct: 31 },
  { id: 'amazonas-energia', name: 'Amazonas Energia', states: ['AM'], tariffRPerKwh: 1.08, fioBPct: 30 },
  { id: 'energisa-to', name: 'Energisa Tocantins', states: ['TO'], tariffRPerKwh: 0.99, fioBPct: 29 },
  { id: 'energisa-ro', name: 'Energisa Rondônia', states: ['RO'], tariffRPerKwh: 0.97, fioBPct: 29 },
  { id: 'energisa-ac', name: 'Energisa Acre', states: ['AC'], tariffRPerKwh: 0.99, fioBPct: 29 },
  { id: 'equatorial-ap', name: 'Equatorial Amapá', states: ['AP'], tariffRPerKwh: 1.02, fioBPct: 30 },
  { id: 'roraima-energia', name: 'Roraima Energia', states: ['RR'], tariffRPerKwh: 0.94, fioBPct: 28 },
];

/**
 * Atlas Brasileiro de Energia Solar (INPE / CRESESB) — HSP médio (kWh/m²/dia).
 */
export const BRAZIL_CITIES: CitySolarData[] = [
  {
    id: 'sp-sao-paulo',
    city: 'São Paulo',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Enel SP',
    defaultTariff: 0.89,
    hspAnnual: 4.58,
    hspMonthly: [5.05, 5.18, 4.78, 4.46, 3.92, 3.74, 3.89, 4.45, 4.51, 4.79, 5.08, 5.14],
  },
  {
    id: 'sp-campinas',
    city: 'Campinas',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.91,
    hspAnnual: 5.04,
    hspMonthly: [5.42, 5.56, 5.21, 4.92, 4.38, 4.19, 4.42, 5.02, 5.09, 5.34, 5.48, 5.49],
  },
  {
    id: 'sp-paulinia',
    city: 'Paulínia',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.06,
    hspMonthly: [5.44, 5.58, 5.23, 4.94, 4.40, 4.21, 4.44, 5.04, 5.11, 5.36, 5.50, 5.51],
  },
  {
    id: 'sp-sumare',
    city: 'Sumaré',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.05,
    hspMonthly: [5.43, 5.57, 5.22, 4.93, 4.39, 4.20, 4.43, 5.03, 5.10, 5.35, 5.49, 5.50],
  },
  {
    id: 'sp-hortolandia',
    city: 'Hortolândia',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.04,
    hspMonthly: [5.42, 5.56, 5.21, 4.92, 4.38, 4.19, 4.42, 5.02, 5.09, 5.34, 5.48, 5.49],
  },
  {
    id: 'sp-valinhos',
    city: 'Valinhos',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.02,
    hspMonthly: [5.40, 5.54, 5.19, 4.90, 4.36, 4.17, 4.40, 5.00, 5.07, 5.32, 5.46, 5.47],
  },
  {
    id: 'sp-vinhedo',
    city: 'Vinhedo',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.01,
    hspMonthly: [5.39, 5.53, 5.18, 4.89, 4.35, 4.16, 4.39, 4.99, 5.06, 5.31, 5.45, 5.46],
  },
  {
    id: 'sp-indaiatuba',
    city: 'Indaiatuba',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Piratininga',
    defaultTariff: 0.90,
    hspAnnual: 5.01,
    hspMonthly: [5.39, 5.53, 5.18, 4.89, 4.35, 4.16, 4.39, 4.99, 5.06, 5.31, 5.45, 5.46],
  },
  {
    id: 'sp-americana',
    city: 'Americana',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.08,
    hspMonthly: [5.46, 5.60, 5.25, 4.96, 4.42, 4.22, 4.46, 5.06, 5.13, 5.38, 5.52, 5.53],
  },
  {
    id: 'sp-piracicaba',
    city: 'Piracicaba',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.10,
    hspMonthly: [5.48, 5.62, 5.27, 4.98, 4.43, 4.24, 4.48, 5.08, 5.15, 5.40, 5.55, 5.56],
  },
  {
    id: 'sp-limeira',
    city: 'Limeira',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Neoenergia Elektro',
    defaultTariff: 0.94,
    hspAnnual: 5.10,
    hspMonthly: [5.48, 5.62, 5.27, 4.98, 4.43, 4.24, 4.48, 5.08, 5.15, 5.40, 5.55, 5.56],
  },
  {
    id: 'sp-mogi-mirim',
    city: 'Mogi Mirim',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.05,
    hspMonthly: [5.43, 5.57, 5.22, 4.93, 4.39, 4.20, 4.43, 5.03, 5.10, 5.35, 5.49, 5.50],
  },
  {
    id: 'sp-mogi-guacu',
    city: 'Mogi Guaçu',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.06,
    hspMonthly: [5.44, 5.58, 5.23, 4.94, 4.40, 4.21, 4.44, 5.04, 5.11, 5.36, 5.50, 5.51],
  },
  {
    id: 'sp-itapira',
    city: 'Itapira',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.02,
    hspMonthly: [5.40, 5.54, 5.19, 4.90, 4.36, 4.17, 4.40, 5.00, 5.07, 5.32, 5.46, 5.47],
  },
  {
    id: 'sp-jaguariuna',
    city: 'Jaguariúna',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.04,
    hspMonthly: [5.42, 5.56, 5.21, 4.92, 4.38, 4.19, 4.42, 5.02, 5.09, 5.34, 5.48, 5.49],
  },
  {
    id: 'sp-holambra',
    city: 'Holambra',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.05,
    hspMonthly: [5.43, 5.57, 5.22, 4.93, 4.39, 4.20, 4.43, 5.03, 5.10, 5.35, 5.49, 5.50],
  },
  {
    id: 'sp-artur-nogueira',
    city: 'Artur Nogueira',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Neoenergia Elektro',
    defaultTariff: 0.94,
    hspAnnual: 5.06,
    hspMonthly: [5.44, 5.58, 5.23, 4.94, 4.40, 4.21, 4.44, 5.04, 5.11, 5.36, 5.50, 5.51],
  },
  {
    id: 'sp-cosmopolis',
    city: 'Cosmópolis',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.06,
    hspMonthly: [5.44, 5.58, 5.23, 4.94, 4.40, 4.21, 4.44, 5.04, 5.11, 5.36, 5.50, 5.51],
  },
  {
    id: 'sp-amparo',
    city: 'Amparo',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 4.99,
    hspMonthly: [5.37, 5.51, 5.16, 4.87, 4.33, 4.14, 4.37, 4.97, 5.04, 5.29, 5.43, 5.44],
  },
  {
    id: 'sp-pedreira',
    city: 'Pedreira',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.02,
    hspMonthly: [5.40, 5.54, 5.19, 4.90, 4.36, 4.17, 4.40, 5.00, 5.07, 5.32, 5.46, 5.47],
  },
  {
    id: 'sp-araras',
    city: 'Araras',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Neoenergia Elektro',
    defaultTariff: 0.94,
    hspAnnual: 5.11,
    hspMonthly: [5.49, 5.63, 5.28, 4.99, 4.44, 4.25, 4.49, 5.09, 5.16, 5.41, 5.56, 5.57],
  },
  {
    id: 'sp-rio-claro',
    city: 'Rio Claro',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Neoenergia Elektro',
    defaultTariff: 0.94,
    hspAnnual: 5.12,
    hspMonthly: [5.50, 5.64, 5.29, 5.00, 4.45, 4.26, 4.50, 5.10, 5.17, 5.42, 5.57, 5.58],
  },
  {
    id: 'sp-braganca-paulista',
    city: 'Bragança Paulista',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Energisa Sul-Sudeste',
    defaultTariff: 0.92,
    hspAnnual: 4.93,
    hspMonthly: [5.31, 5.45, 5.10, 4.81, 4.29, 4.10, 4.32, 4.91, 4.98, 5.22, 5.36, 5.37],
  },
  {
    id: 'sp-atibaia',
    city: 'Atibaia',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Neoenergia Elektro',
    defaultTariff: 0.94,
    hspAnnual: 4.90,
    hspMonthly: [5.28, 5.42, 5.07, 4.78, 4.26, 4.07, 4.29, 4.88, 4.95, 5.19, 5.33, 5.34],
  },
  {
    id: 'sp-itu',
    city: 'Itu',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Piratininga',
    defaultTariff: 0.90,
    hspAnnual: 4.99,
    hspMonthly: [5.37, 5.51, 5.16, 4.87, 4.33, 4.14, 4.37, 4.97, 5.04, 5.29, 5.43, 5.44],
  },
  {
    id: 'sp-salto',
    city: 'Salto',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Piratininga',
    defaultTariff: 0.90,
    hspAnnual: 5.00,
    hspMonthly: [5.38, 5.52, 5.17, 4.88, 4.34, 4.15, 4.38, 4.98, 5.05, 5.30, 5.44, 5.45],
  },
  {
    id: 'sp-sao-carlos',
    city: 'São Carlos',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.16,
    hspMonthly: [5.54, 5.68, 5.33, 5.04, 4.49, 4.30, 4.54, 5.14, 5.21, 5.46, 5.61, 5.62],
  },
  {
    id: 'sp-araraquara',
    city: 'Araraquara',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.20,
    hspMonthly: [5.58, 5.72, 5.37, 5.08, 4.53, 4.34, 4.58, 5.18, 5.25, 5.50, 5.65, 5.66],
  },
  {
    id: 'sp-franca',
    city: 'Franca',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.26,
    hspMonthly: [5.62, 5.78, 5.44, 5.14, 4.62, 4.44, 4.68, 5.26, 5.33, 5.56, 5.68, 5.69],
  },
  {
    id: 'sp-marilia',
    city: 'Marília',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.21,
    hspMonthly: [5.59, 5.73, 5.38, 5.09, 4.54, 4.35, 4.59, 5.19, 5.26, 5.51, 5.66, 5.67],
  },
  {
    id: 'sp-presidente-prudente',
    city: 'Presidente Prudente',
    state: 'SP',
    region: 'Sudeste',
    utility: 'Energisa Sul-Sudeste',
    defaultTariff: 0.92,
    hspAnnual: 5.24,
    hspMonthly: [5.62, 5.76, 5.41, 5.12, 4.57, 4.38, 4.62, 5.22, 5.29, 5.54, 5.69, 5.70],
  },
  {
    id: 'sp-jundiai',
    city: 'Jundiaí',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Piratininga',
    defaultTariff: 0.90,
    hspAnnual: 4.92,
    hspMonthly: [5.30, 5.44, 5.09, 4.80, 4.28, 4.09, 4.31, 4.90, 4.97, 5.21, 5.35, 5.36],
  },
  {
    id: 'sp-sorocaba',
    city: 'Sorocaba',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Piratininga',
    defaultTariff: 0.90,
    hspAnnual: 4.98,
    hspMonthly: [5.36, 5.50, 5.15, 4.86, 4.33, 4.14, 4.37, 4.96, 5.03, 5.28, 5.41, 5.42],
  },
  {
    id: 'sp-sao-jose-dos-campos',
    city: 'São José dos Campos',
    state: 'SP',
    region: 'Sudeste',
    utility: 'EDP SP',
    defaultTariff: 0.87,
    hspAnnual: 4.86,
    hspMonthly: [5.24, 5.38, 5.03, 4.74, 4.22, 4.04, 4.26, 4.84, 4.91, 5.15, 5.28, 5.29],
  },
  {
    id: 'sp-bauru',
    city: 'Bauru',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.26,
    hspMonthly: [5.46, 5.61, 5.36, 5.18, 4.68, 4.49, 4.76, 5.38, 5.44, 5.56, 5.58, 5.55],
  },
  {
    id: 'sp-sao-jose-do-rio-preto',
    city: 'São José do Rio Preto',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.92,
    hspAnnual: 5.40,
    hspMonthly: [5.50, 5.67, 5.46, 5.33, 4.88, 4.70, 4.96, 5.60, 5.64, 5.73, 5.70, 5.63],
  },
  {
    id: 'sp-ribeirao-preto',
    city: 'Ribeirão Preto',
    state: 'SP',
    region: 'Sudeste',
    utility: 'CPFL Paulista',
    defaultTariff: 0.91,
    hspAnnual: 5.38,
    hspMonthly: [5.48, 5.65, 5.44, 5.31, 4.86, 4.68, 4.94, 5.58, 5.62, 5.71, 5.68, 5.61],
  },
  {
    id: 'mg-belo-horizonte',
    city: 'Belo Horizonte',
    state: 'MG',
    region: 'Sudeste',
    utility: 'CEMIG',
    defaultTariff: 0.98,
    hspAnnual: 5.28,
    hspMonthly: [5.52, 5.74, 5.36, 5.12, 4.76, 4.58, 4.85, 5.46, 5.54, 5.61, 5.42, 5.40],
  },
  {
    id: 'mg-uberlandia',
    city: 'Uberlândia',
    state: 'MG',
    region: 'Sudeste',
    utility: 'CEMIG',
    defaultTariff: 0.98,
    hspAnnual: 5.48,
    hspMonthly: [5.49, 5.66, 5.51, 5.42, 5.06, 4.91, 5.18, 5.82, 5.89, 5.76, 5.58, 5.48],
  },
  {
    id: 'rj-rio-de-janeiro',
    city: 'Rio de Janeiro',
    state: 'RJ',
    region: 'Sudeste',
    utility: 'Light',
    defaultTariff: 1.04,
    hspAnnual: 4.92,
    hspMonthly: [5.64, 5.78, 5.19, 4.68, 4.18, 3.98, 4.12, 4.69, 4.76, 5.12, 5.48, 5.62],
  },
  {
    id: 'es-vitoria',
    city: 'Vitória',
    state: 'ES',
    region: 'Sudeste',
    utility: 'EDP ES',
    defaultTariff: 0.93,
    hspAnnual: 5.15,
    hspMonthly: [5.86, 6.02, 5.44, 4.92, 4.46, 4.21, 4.35, 4.98, 5.14, 5.38, 5.46, 5.58],
  },
  {
    id: 'pr-curitiba',
    city: 'Curitiba',
    state: 'PR',
    region: 'Sul',
    utility: 'Copel',
    defaultTariff: 0.86,
    hspAnnual: 4.32,
    hspMonthly: [4.95, 4.88, 4.54, 4.06, 3.49, 3.24, 3.51, 4.12, 4.22, 4.68, 5.06, 5.10],
  },
  {
    id: 'sc-florianopolis',
    city: 'Florianópolis',
    state: 'SC',
    region: 'Sul',
    utility: 'Celesc',
    defaultTariff: 0.84,
    hspAnnual: 4.45,
    hspMonthly: [5.32, 5.16, 4.72, 4.12, 3.56, 3.21, 3.42, 4.04, 4.26, 4.82, 5.36, 5.44],
  },
  {
    id: 'rs-porto-alegre',
    city: 'Porto Alegre',
    state: 'RS',
    region: 'Sul',
    utility: 'CEEE Equatorial',
    defaultTariff: 0.92,
    hspAnnual: 4.56,
    hspMonthly: [5.74, 5.38, 4.78, 4.02, 3.28, 2.86, 3.09, 3.82, 4.44, 5.16, 5.96, 6.18],
  },
  {
    id: 'df-brasilia',
    city: 'Brasília',
    state: 'DF',
    region: 'Centro-Oeste',
    utility: 'Neoenergia Brasília',
    defaultTariff: 0.91,
    hspAnnual: 5.56,
    hspMonthly: [5.44, 5.56, 5.48, 5.46, 5.34, 5.26, 5.48, 6.12, 6.08, 5.76, 5.41, 5.32],
  },
  {
    id: 'go-goiania',
    city: 'Goiânia',
    state: 'GO',
    region: 'Centro-Oeste',
    utility: 'Equatorial GO',
    defaultTariff: 0.94,
    hspAnnual: 5.52,
    hspMonthly: [5.42, 5.54, 5.46, 5.44, 5.28, 5.16, 5.42, 6.06, 6.02, 5.72, 5.44, 5.30],
  },
  {
    id: 'mt-cuiaba',
    city: 'Cuiabá',
    state: 'MT',
    region: 'Centro-Oeste',
    utility: 'Energisa MT',
    defaultTariff: 1.01,
    hspAnnual: 5.42,
    hspMonthly: [5.28, 5.32, 5.36, 5.34, 5.08, 4.98, 5.26, 5.84, 5.72, 5.74, 5.64, 5.48],
  },
  {
    id: 'ms-campo-grande',
    city: 'Campo Grande',
    state: 'MS',
    region: 'Centro-Oeste',
    utility: 'Energisa MS',
    defaultTariff: 1.02,
    hspAnnual: 5.34,
    hspMonthly: [5.68, 5.62, 5.46, 5.12, 4.56, 4.38, 4.68, 5.36, 5.52, 5.86, 6.02, 5.86],
  },
  {
    id: 'ba-salvador',
    city: 'Salvador',
    state: 'BA',
    region: 'Nordeste',
    utility: 'Neoenergia Coelba',
    defaultTariff: 0.96,
    hspAnnual: 5.58,
    hspMonthly: [6.18, 6.24, 5.92, 5.24, 4.68, 4.46, 4.66, 5.32, 5.88, 6.18, 6.14, 6.12],
  },
  {
    id: 'ce-fortaleza',
    city: 'Fortaleza',
    state: 'CE',
    region: 'Nordeste',
    utility: 'Enel CE',
    defaultTariff: 0.97,
    hspAnnual: 5.86,
    hspMonthly: [5.68, 5.52, 5.34, 5.22, 5.38, 5.54, 5.86, 6.28, 6.46, 6.52, 6.38, 6.14],
  },
  {
    id: 'pe-recife',
    city: 'Recife',
    state: 'PE',
    region: 'Nordeste',
    utility: 'Neoenergia Pernambuco',
    defaultTariff: 0.95,
    hspAnnual: 5.62,
    hspMonthly: [6.08, 6.02, 5.76, 5.18, 4.74, 4.48, 4.68, 5.38, 6.04, 6.42, 6.44, 6.26],
  },
  {
    id: 'pi-teresina',
    city: 'Teresina',
    state: 'PI',
    region: 'Nordeste',
    utility: 'Equatorial PI',
    defaultTariff: 1.03,
    hspAnnual: 5.98,
    hspMonthly: [5.62, 5.54, 5.48, 5.52, 5.76, 5.98, 6.24, 6.62, 6.68, 6.52, 6.12, 5.72],
  },
  {
    id: 'rn-natal',
    city: 'Natal',
    state: 'RN',
    region: 'Nordeste',
    utility: 'Neoenergia Cosern',
    defaultTariff: 0.94,
    hspAnnual: 5.94,
    hspMonthly: [6.14, 6.08, 5.88, 5.42, 5.16, 4.98, 5.26, 5.96, 6.48, 6.72, 6.68, 6.52],
  },
  {
    id: 'pa-belem',
    city: 'Belém',
    state: 'PA',
    region: 'Norte',
    utility: 'Equatorial PA',
    defaultTariff: 1.12,
    hspAnnual: 5.06,
    hspMonthly: [4.46, 4.38, 4.42, 4.58, 4.96, 5.34, 5.56, 5.78, 5.74, 5.58, 5.22, 4.74],
  },
  {
    id: 'am-manaus',
    city: 'Manaus',
    state: 'AM',
    region: 'Norte',
    utility: 'Amazonas Energia',
    defaultTariff: 1.06,
    hspAnnual: 4.88,
    hspMonthly: [4.48, 4.44, 4.52, 4.58, 4.68, 5.02, 5.26, 5.54, 5.48, 5.24, 4.86, 4.52],
  },
  {
    id: 'to-palmas',
    city: 'Palmas',
    state: 'TO',
    region: 'Norte',
    utility: 'Energisa TO',
    defaultTariff: 1.04,
    hspAnnual: 5.66,
    hspMonthly: [5.18, 5.22, 5.26, 5.48, 5.74, 5.96, 6.16, 6.44, 6.26, 5.84, 5.32, 5.08],
  },
];

export const ROOF_TYPES: RoofTypeOption[] = [
  {
    id: 'ceramico',
    label: 'Telhado cerâmico (colonial)',
    structureCostPerModule: 155,
    tiltLossFactor: 1.0,
    description: 'Ganchos em aço inox AISI 304 + perfis de alumínio anodizado',
  },
  {
    id: 'fibrocimento',
    label: 'Fibrocimento (madeira ou metálica)',
    structureCostPerModule: 140,
    tiltLossFactor: 0.99,
    description: 'Parafusos estruturais com vedação EPDM + perfil de alumínio',
  },
  {
    id: 'metalico',
    label: 'Telhado metálico ou trapezoidal',
    structureCostPerModule: 118,
    tiltLossFactor: 0.985,
    description: 'Mini-trilhos em alumínio 6005-T6 com fixação direta na onda alta',
  },
  {
    id: 'laje',
    label: 'Laje plana (estrutura triângulo)',
    structureCostPerModule: 235,
    tiltLossFactor: 1.01,
    description: 'Triângulos reguláveis em alumínio orientados ao Norte geográfico',
  },
  {
    id: 'solo',
    label: 'Usina em solo (estrutura galvanizada)',
    structureCostPerModule: 340,
    tiltLossFactor: 1.02,
    description: 'Mesas em aço galvanizado a fogo com fundação em microestaca',
  },
];

export const ORIENTATIONS: OrientationOption[] = [
  {
    id: 'norte',
    label: 'Norte (ótimo)',
    azimuthRange: '0° (±15°)',
    yieldFactor: 1.0,
  },
  {
    id: 'nordeste_noroeste',
    label: 'Nordeste / Noroeste',
    azimuthRange: '±45°',
    yieldFactor: 0.96,
  },
  {
    id: 'leste_oeste',
    label: 'Leste / Oeste',
    azimuthRange: '±90°',
    yieldFactor: 0.88,
  },
  {
    id: 'sudeste_sudoeste',
    label: 'Sudeste / Sudoeste',
    azimuthRange: '±135°',
    yieldFactor: 0.8,
  },
  {
    id: 'sul',
    label: 'Sul (desfavorável)',
    azimuthRange: '180°',
    yieldFactor: 0.72,
  },
];

/**
 * Inclinação ideal anual (°) aproximada pela latitude local no Brasil,
 * respeitando o mínimo de 10° para autolimpeza dos módulos pela chuva.
 */
const CITY_IDEAL_TILT_DEG: Record<string, number> = {
  'sp-sao-paulo': 24,
  'sp-campinas': 23,
  'sp-paulinia': 23,
  'sp-sumare': 23,
  'sp-hortolandia': 23,
  'sp-valinhos': 23,
  'sp-vinhedo': 23,
  'sp-indaiatuba': 23,
  'sp-americana': 23,
  'sp-piracicaba': 23,
  'sp-limeira': 23,
  'sp-mogi-mirim': 22,
  'sp-mogi-guacu': 22,
  'sp-itapira': 22,
  'sp-jaguariuna': 23,
  'sp-holambra': 23,
  'sp-artur-nogueira': 23,
  'sp-cosmopolis': 23,
  'sp-amparo': 23,
  'sp-pedreira': 23,
  'sp-araras': 22,
  'sp-rio-claro': 22,
  'sp-braganca-paulista': 23,
  'sp-atibaia': 23,
  'sp-itu': 23,
  'sp-salto': 23,
  'sp-sao-carlos': 22,
  'sp-araraquara': 22,
  'sp-franca': 21,
  'sp-marilia': 22,
  'sp-presidente-prudente': 22,
  'sp-jundiai': 23,
  'sp-sorocaba': 24,
  'sp-sao-jose-dos-campos': 23,
  'sp-bauru': 22,
  'sp-sao-jose-do-rio-preto': 21,
  'sp-ribeirao-preto': 21,
  'mg-belo-horizonte': 20,
  'mg-uberlandia': 19,
  'rj-rio-de-janeiro': 23,
  'es-vitoria': 20,
  'pr-curitiba': 25,
  'sc-florianopolis': 28,
  'rs-porto-alegre': 30,
  'df-brasilia': 16,
  'go-goiania': 17,
  'mt-cuiaba': 16,
  'ms-campo-grande': 20,
  'ba-salvador': 13,
  'ce-fortaleza': 10,
  'pe-recife': 10,
  'pi-teresina': 10,
  'rn-natal': 10,
  'pa-belem': 10,
  'am-manaus': 10,
  'to-palmas': 10,
};

export function getIdealRoofTiltDeg(cityId: string): number {
  return CITY_IDEAL_TILT_DEG[cityId] ?? 20;
}

export function calculateTiltYieldFactor(
  tiltDeg: number,
  idealTiltDeg: number,
): number {
  const clamped = Math.min(60, Math.max(0, tiltDeg));
  const delta = Math.abs(clamped - idealTiltDeg);
  // Curva calibrada para perdas por desvio de inclinação no Brasil (CRESESB/INPE)
  const anglePenalty = Math.min(0.28, 0.00015 * delta * delta);
  // Inclinações abaixo de 10° sofrem perda adicional por acúmulo de sujidade e menor escoamento
  const soilingPenalty = clamped < 10 ? (10 - clamped) * 0.003 : 0;
  return Number(Math.max(0.72, 1 - anglePenalty - soilingPenalty).toFixed(4));
}

export interface ShadingOption {
  id: ShadingLevel;
  label: string;
  lossPct: number;
  yieldFactor: number;
  description: string;
}

/**
 * Perdas universais por sombreamento para dimensionamento fotovoltaico (referência NREL / CRESESB).
 */
export const SHADING_OPTIONS: ShadingOption[] = [
  {
    id: 'nenhum',
    label: 'Nenhum',
    lossPct: 0,
    yieldFactor: 1.0,
    description: 'Telhado livre de obstáculos ao longo do dia (0% de perda).',
  },
  {
    id: 'pouco',
    label: 'Pouco',
    lossPct: 5,
    yieldFactor: 0.95,
    description: 'Sombra leve no início/fim do dia, antena ou chaminé (-5%).',
  },
  {
    id: 'medio',
    label: 'Médio',
    lossPct: 12,
    yieldFactor: 0.88,
    description: 'Sombra parcial por árvore, platibanda ou caixa d’água (-12%).',
  },
  {
    id: 'alto',
    label: 'Alto',
    lossPct: 22,
    yieldFactor: 0.78,
    description: 'Sombreamento frequente por prédios vizinhos ou árvores densas (-22%).',
  },
];

export const FALLBACK_MODULES: OrnerStockItem[] = [
  {
    id: 'mod-jinko-585',
    category: 'modulo',
    brand: 'Jinko Solar',
    model: 'Tiger Neo N-Type 585W',
    sku: 'JKS-585N-72HL4',
    supplier_id: 'sup-aldo',
    quantity: 84,
    unit_cost: 590,
    power_wp: 585,
    efficiency: 22.65,
    area_m2: 2.58,
    weight_kg: 31.0,
    technology: 'Monocristalino N-Type TOPCon Bifacial',
    warranty_product_years: 12,
    warranty_performance_years: 30,
  },
];

export const FALLBACK_INVERTERS: OrnerStockItem[] = [
  {
    id: 'inv-growatt-5k',
    category: 'inversor',
    brand: 'Growatt',
    model: 'MIN 5000TL-X2',
    sku: 'GRW-MIN5K-X2',
    supplier_id: 'sup-aldo',
    quantity: 8,
    unit_cost: 3180,
    inverter_type: 'String',
    nominal_power_kw: 5.0,
    max_dc_power_kw: 7.5,
    mppt_count: 2,
    voltage: '220V',
    phase: 'monofasico',
    warranty_years: 10,
  },
  {
    id: 'inv-hoymiles-2k',
    category: 'inversor',
    brand: 'Hoymiles',
    model: 'HMS-2000W-4T (Micro)',
    sku: 'HOY-HMS2000',
    supplier_id: 'sup-edeltec',
    quantity: 14,
    unit_cost: 1450,
    inverter_type: 'Microinversor',
    nominal_power_kw: 2.0,
    max_dc_power_kw: 2.68,
    mppt_count: 4,
    inverter_efficiency_pct: 96.7,
    voltage: '220V',
    phase: 'monofasico',
    warranty_years: 12,
    distributors: ['BelEnergy', 'Edeltec'],
  },
];

export const FALLBACK_HYBRID_INVERTERS: OrnerStockItem[] = [
  {
    id: 'inv-deye-hib-5k',
    category: 'inversor',
    brand: 'Deye',
    model: 'SUN-5K-SG03LP1-EU (Híbrido 48V)',
    sku: 'DEY-SUN5K-HIB',
    supplier_id: 'sup-aldo',
    quantity: 8,
    unit_cost: 6850,
    inverter_type: 'Híbrido',
    nominal_power_kw: 5.0,
    max_dc_power_kw: 6.5,
    mppt_count: 2,
    inverter_efficiency_pct: 97.6,
    voltage: '220V',
    phase: 'monofasico',
    warranty_years: 5,
    distributors: ['Aldo Solar', 'BelEnergy', 'Fortlev Solar'],
  },
  {
    id: 'inv-deye-hib-8k',
    category: 'inversor',
    brand: 'Deye',
    model: 'SUN-8K-SG01LP1-EU (Híbrido 48V)',
    sku: 'DEY-SUN8K-HIB',
    supplier_id: 'sup-aldo',
    quantity: 6,
    unit_cost: 9600,
    inverter_type: 'Híbrido',
    nominal_power_kw: 8.0,
    max_dc_power_kw: 10.4,
    mppt_count: 2,
    inverter_efficiency_pct: 97.6,
    voltage: '220V',
    phase: 'monofasico',
    warranty_years: 5,
    distributors: ['Aldo Solar', 'BelEnergy'],
  },
  {
    id: 'inv-growatt-hib-5k',
    category: 'inversor',
    brand: 'Growatt',
    model: 'SPH 5000TL BL-UP (Híbrido 48V)',
    sku: 'GRW-SPH5K-HIB',
    supplier_id: 'sup-aldo',
    quantity: 7,
    unit_cost: 6600,
    inverter_type: 'Híbrido',
    nominal_power_kw: 5.0,
    max_dc_power_kw: 7.5,
    mppt_count: 2,
    inverter_efficiency_pct: 97.6,
    voltage: '220V',
    phase: 'monofasico',
    warranty_years: 5,
    distributors: ['Aldo Solar', 'Solfácil'],
  },
  {
    id: 'inv-goodwe-hib-5k',
    category: 'inversor',
    brand: 'GoodWe',
    model: 'GW5000-ES-20 (Híbrido 48V)',
    sku: 'GDW-5000ES-HIB',
    supplier_id: 'sup-edeltec',
    quantity: 5,
    unit_cost: 7100,
    inverter_type: 'Híbrido',
    nominal_power_kw: 5.0,
    max_dc_power_kw: 7.5,
    mppt_count: 2,
    inverter_efficiency_pct: 97.6,
    voltage: '220V',
    phase: 'monofasico',
    warranty_years: 5,
    distributors: ['Edeltec', 'Fortlev Solar'],
  },
  {
    id: 'inv-deye-hib-12k',
    category: 'inversor',
    brand: 'Deye',
    model: 'SUN-12K-SG04LP3-EU (Híbrido Trifásico 48V)',
    sku: 'DEY-SUN12K-HIB',
    supplier_id: 'sup-aldo',
    quantity: 4,
    unit_cost: 14900,
    inverter_type: 'Híbrido',
    nominal_power_kw: 12.0,
    max_dc_power_kw: 15.6,
    mppt_count: 2,
    inverter_efficiency_pct: 97.6,
    voltage: '380V',
    phase: 'trifasico',
    warranty_years: 5,
    distributors: ['Aldo Solar', 'BelEnergy'],
  },
  {
    id: 'inv-sungrow-hib-10k',
    category: 'inversor',
    brand: 'Sungrow',
    model: 'SH10RT (Híbrido Trifásico HV)',
    sku: 'SGR-SH10RT-HIB',
    supplier_id: 'sup-fotus',
    quantity: 4,
    unit_cost: 13800,
    inverter_type: 'Híbrido',
    nominal_power_kw: 10.0,
    max_dc_power_kw: 15.0,
    mppt_count: 2,
    inverter_efficiency_pct: 98.0,
    voltage: '380V',
    phase: 'trifasico',
    warranty_years: 10,
    distributors: ['BelEnergy', 'Fortlev Solar'],
  },
];

export const FALLBACK_BATTERIES: OrnerStockItem[] = [
  {
    id: 'bat-deye-512',
    category: 'bateria',
    brand: 'Deye',
    model: 'SE-G5.1 Pro-B (5,12 kWh)',
    sku: 'DEY-SEG51',
    supplier_id: 'sup-aldo',
    quantity: 12,
    unit_cost: 6900,
    capacity_kwh: 5.12,
    battery_voltage_v: 51.2,
    battery_chemistry: 'LiFePO4 (Lítio)',
    dod_pct: 90,
    cycles: 6000,
    warranty_years: 10,
    distributors: ['Aldo Solar', 'BelEnergy'],
  },
  {
    id: 'bat-deye-614',
    category: 'bateria',
    brand: 'Deye',
    model: 'RW-M6.1 (6,14 kWh)',
    sku: 'DEY-RWM61',
    supplier_id: 'sup-aldo',
    quantity: 8,
    unit_cost: 8400,
    capacity_kwh: 6.14,
    battery_voltage_v: 51.2,
    battery_chemistry: 'LiFePO4 (Lítio)',
    dod_pct: 90,
    cycles: 6000,
    warranty_years: 10,
    distributors: ['Aldo Solar', 'Fortlev Solar'],
  },
  {
    id: 'bat-dyness-512',
    category: 'bateria',
    brand: 'Dyness',
    model: 'DL5.0C (5,12 kWh)',
    sku: 'DYN-DL50C',
    supplier_id: 'sup-edeltec',
    quantity: 10,
    unit_cost: 6500,
    capacity_kwh: 5.12,
    battery_voltage_v: 51.2,
    battery_chemistry: 'LiFePO4 (Lítio)',
    dod_pct: 90,
    cycles: 6000,
    warranty_years: 10,
    distributors: ['BelEnergy', 'Edeltec'],
  },
  {
    id: 'bat-pylontech-480',
    category: 'bateria',
    brand: 'Pylontech',
    model: 'US5000 (4,80 kWh)',
    sku: 'PYL-US5000',
    supplier_id: 'sup-fotus',
    quantity: 9,
    unit_cost: 6700,
    capacity_kwh: 4.8,
    battery_voltage_v: 48,
    battery_chemistry: 'LiFePO4 (Lítio)',
    dod_pct: 95,
    cycles: 6000,
    warranty_years: 10,
    distributors: ['Solfácil', 'Fortlev Solar'],
  },
  {
    id: 'bat-byd-1024',
    category: 'bateria',
    brand: 'BYD',
    model: 'Battery-Box HVS 10.2 (10,24 kWh HV)',
    sku: 'BYD-HVS102',
    supplier_id: 'sup-aldo',
    quantity: 4,
    unit_cost: 21500,
    capacity_kwh: 10.24,
    battery_voltage_v: 409.6,
    battery_chemistry: 'LiFePO4 Alta Tensão (HV)',
    dod_pct: 95,
    cycles: 6000,
    warranty_years: 10,
    distributors: ['Aldo Solar', 'BelEnergy'],
  },
];

export const BRAZIL_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

const REGION_FALLBACK_CITY_BY_UF: Record<string, string> = {
  AC: 'am-manaus',
  AL: 'pe-recife',
  AP: 'pa-belem',
  AM: 'am-manaus',
  BA: 'ba-salvador',
  CE: 'ce-fortaleza',
  DF: 'df-brasilia',
  ES: 'es-vitoria',
  GO: 'go-goiania',
  MA: 'pi-teresina',
  MT: 'mt-cuiaba',
  MS: 'ms-campo-grande',
  MG: 'mg-belo-horizonte',
  PA: 'pa-belem',
  PB: 'rn-natal',
  PR: 'pr-curitiba',
  PE: 'pe-recife',
  PI: 'pi-teresina',
  RJ: 'rj-rio-de-janeiro',
  RN: 'rn-natal',
  RS: 'rs-porto-alegre',
  RO: 'mt-cuiaba',
  RR: 'am-manaus',
  SC: 'sc-florianopolis',
  SP: 'sp-campinas',
  SE: 'ba-salvador',
  TO: 'to-palmas',
};

export interface CitySolarMatch {
  cityData: CitySolarData;
  matchType: 'exact' | 'state_fallback';
}

export function resolveCitySolarData(city?: string, uf?: string): CitySolarMatch | undefined {
  if (!city && !uf) return undefined;
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();

  const targetCity = city ? norm(city) : '';
  const targetUf = uf ? norm(uf).toUpperCase() : '';

  if (targetCity) {
    const exact = BRAZIL_CITIES.find(
      (c) => norm(c.city) === targetCity && (!targetUf || c.state === targetUf),
    );
    if (exact) return { cityData: exact, matchType: 'exact' };

    // Busca parcial (ex.: usuário digitou "Ribeirao" ou "Belo Horiz")
    if (targetCity.length >= 4) {
      const partial = BRAZIL_CITIES.find(
        (c) =>
          (norm(c.city).includes(targetCity) || targetCity.includes(norm(c.city))) &&
          (!targetUf || c.state === targetUf),
      );
      if (partial) return { cityData: partial, matchType: 'exact' };
    }
  }

  if (targetUf) {
    const fallbackId = REGION_FALLBACK_CITY_BY_UF[targetUf];
    const regional = BRAZIL_CITIES.find((c) => c.id === fallbackId);
    if (regional) return { cityData: regional, matchType: 'state_fallback' };

    const byState = BRAZIL_CITIES.find((c) => c.state === targetUf);
    if (byState) return { cityData: byState, matchType: 'state_fallback' };
  }

  return undefined;
}

export function findCityByNameAndUf(city?: string, uf?: string): CitySolarData | undefined {
  return resolveCitySolarData(city, uf)?.cityData;
}

export function getConfigNumber(
  configs: OrnerSystemConfig[],
  key: string,
  fallback: number,
): number {
  const found = configs.find((c) => c.key === key);
  if (!found) return fallback;
  const parsed = Number(found.value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getConfigString(
  configs: OrnerSystemConfig[],
  key: string,
  fallback: string,
): string {
  const found = configs.find((c) => c.key === key);
  return found && typeof found.value === 'string' && found.value.trim()
    ? found.value
    : fallback;
}

export const BR_MODULE_BRANDS: string[] = [
  'Jinko Solar',
  'Canadian Solar',
  'LONGi',
  'Trina Solar',
  'JA Solar',
  'Risen Energy',
  'Astronergy',
  'DAH Solar',
  'Intelbras',
  'WEG',
  'BYD',
  'Era Solar',
];

export const BR_STRING_INVERTER_BRANDS: string[] = [
  'Growatt',
  'Sungrow',
  'Deye',
  'Fronius',
  'Solis',
  'GoodWe',
  'Huawei',
  'WEG',
  'Intelbras',
  'SMA',
  'Sofar',
  'FoxESS',
  'SAJ',
];

export const BR_MICRO_INVERTER_BRANDS: string[] = [
  'Hoymiles',
  'APsystems',
  'Deye',
  'Enphase',
  'TSUN',
  'Intelbras',
];

export const BR_HYBRID_INVERTER_BRANDS: string[] = [
  'Deye',
  'Growatt',
  'GoodWe',
  'Sungrow',
  'Solis',
  'Huawei',
  'Fronius',
  'Livoltek',
  'Sofar',
  'PHB',
  'FoxESS',
  'WEG',
];

export const BR_BATTERY_BRANDS: string[] = [
  'Deye',
  'Dyness',
  'Pylontech',
  'BYD',
  'Growatt',
  'GoodWe',
  'Sungrow',
  'Huawei',
  'WEG',
  'Intelbras',
  'Moura',
  'Unipower',
];

export const BR_SOLAR_DISTRIBUTORS: string[] = [
  'Aldo Solar',
  'BelEnergy',
  'Fortlev Solar',
  'Edeltec',
  'Solfácil',
  'Sices',
  'Sou Energy',
  'Ecori',
  'Intelbras',
  'WEG',
];

export const DEFAULT_BRAND_PREFERENCES: BrandCatalogPreferences = {
  moduleBrands: ['Jinko Solar', 'Canadian Solar', 'LONGi', 'Trina Solar'],
  stringInverterBrands: ['Growatt', 'Sungrow', 'Deye', 'Fronius'],
  microInverterBrands: ['Hoymiles', 'APsystems', 'Deye'],
  hybridInverterBrands: ['Deye', 'Growatt', 'GoodWe', 'Sungrow'],
  batteryBrands: ['Deye', 'Dyness', 'Pylontech', 'BYD'],
  distributors: ['Aldo Solar', 'BelEnergy', 'Fortlev Solar', 'Edeltec', 'Solfácil'],
  autoSyncOnLoad: true,
};

export function normalizeBrandName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bsolar\b|\benergy\b|\bpower\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function matchesBrandList(itemBrand: string, allowedBrands: string[]): boolean {
  if (!allowedBrands || allowedBrands.length === 0) return true;
  const target = normalizeBrandName(itemBrand);
  if (!target) return false;
  return allowedBrands.some((allowed) => {
    const normAllowed = normalizeBrandName(allowed);
    if (!normAllowed) return false;
    return (
      target === normAllowed ||
      target.includes(normAllowed) ||
      normAllowed.includes(target)
    );
  });
}

function parseJsonStringArray(
  configs: OrnerSystemConfig[],
  key: string,
  fallback: string[],
): string[] {
  const found = configs.find((c) => c.key === key);
  if (!found || typeof found.value !== 'string') return fallback;
  try {
    const parsed = JSON.parse(found.value);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function parseBrandPreferencesFromConfigs(
  configs: OrnerSystemConfig[],
): BrandCatalogPreferences {
  const autoSyncConfig = configs.find((c) => c.key === 'catalogo_auto_sync');
  const lastSynced = configs.find((c) => c.key === 'catalogo_ultima_atualizacao');
  return {
    moduleBrands: parseJsonStringArray(
      configs,
      'marcas_modulos',
      DEFAULT_BRAND_PREFERENCES.moduleBrands,
    ),
    stringInverterBrands: parseJsonStringArray(
      configs,
      'marcas_inversores_string',
      DEFAULT_BRAND_PREFERENCES.stringInverterBrands,
    ),
    microInverterBrands: parseJsonStringArray(
      configs,
      'marcas_microinversores',
      DEFAULT_BRAND_PREFERENCES.microInverterBrands,
    ),
    hybridInverterBrands: parseJsonStringArray(
      configs,
      'marcas_inversores_hibridos',
      DEFAULT_BRAND_PREFERENCES.hybridInverterBrands,
    ),
    batteryBrands: parseJsonStringArray(
      configs,
      'marcas_baterias',
      DEFAULT_BRAND_PREFERENCES.batteryBrands ?? ['Deye', 'Dyness', 'Pylontech', 'BYD'],
    ),
    distributors: parseJsonStringArray(
      configs,
      'fornecedores_br_ativos',
      DEFAULT_BRAND_PREFERENCES.distributors,
    ),
    autoSyncOnLoad:
      autoSyncConfig === undefined
        ? DEFAULT_BRAND_PREFERENCES.autoSyncOnLoad
        : autoSyncConfig.value === true || autoSyncConfig.value === 'true',
    lastSyncedAt:
      lastSynced && typeof lastSynced.value === 'string' && lastSynced.value
        ? lastSynced.value
        : undefined,
  };
}

export const DEFAULT_PROPOSAL_EXCLUSIONS =
  'Esta proposta refere-se à aquisição de material do Kit Fotovoltaico, Projeto e Instalação do mesmo. NÃO está coberta nessa proposta custo com obras civis, tais como: Adequação de infraestrutura de rede elétrica interna do imóvel, troca de quadro de distribuição ou do quadro medidor externo da concessionária, poste e infraestrutura no telhado e qualquer obra civil dessa natureza. Salvo quando houver um acordo entre ambas as partes assinado no final do contrato.';

export const DEFAULT_PAYMENT_CONDITIONS = [
  'Boleto Bancário',
  'Cartão de Crédito',
  'Financiamento Bancário',
].join('\n');

export const DEFAULT_PERFORMANCE_RATIO_PCT = 78.5;

export function resolvePerformanceRatioPct(
  rawPr?: number,
  customized?: boolean,
): number {
  if (typeof rawPr !== 'number' || !Number.isFinite(rawPr)) {
    return DEFAULT_PERFORMANCE_RATIO_PCT;
  }
  // Orçamentos antigos salvos antes do PR editável gravavam 80% automaticamente
  if (!customized && Math.abs(rawPr - 80) < 0.001) {
    return DEFAULT_PERFORMANCE_RATIO_PCT;
  }
  return rawPr;
}

export function createInitialFormState(
  currentUser: OrnerUser,
  configs: OrnerSystemConfig[] = [],
  defaultModuleId = 'mod-jinko-585',
  defaultInverterId = 'inv-growatt-5k',
  defaultInstallerId = '',
  nextCode = 'ORC-2026-0142',
): QuoteFormState {
  const now = new Date().toISOString();
  const configuredPr = getConfigNumber(configs, 'pr_padrao', DEFAULT_PERFORMANCE_RATIO_PCT);
  const initialPr =
    Math.abs(configuredPr - 80) < 0.001 ? DEFAULT_PERFORMANCE_RATIO_PCT : configuredPr;
  return {
    id: nextCode.toLowerCase(),
    code: nextCode,
    createdAt: now,
    validUntilDays: getConfigNumber(configs, 'validade_proposta_dias', 5),
    status: 'Em Aberto',
    sellerName: currentUser.name || '',
    sellerPhone:
      currentUser.phone?.trim() || getConfigString(configs, 'consultor_telefone', ''),
    sellerEmail:
      currentUser.email?.trim() || getConfigString(configs, 'consultor_email', ''),
    companyName: getConfigString(configs, 'empresa_nome', 'Orner Energia Solar'),
    client: {
      name: '',
      document: '',
      phone: '',
      email: '',
      cep: '',
      address: '',
      addressNumber: '',
      neighborhood: '',
      complement: '',
      city: '',
      uf: '',
      consumerUnit: '',
      segment: 'Residencial',
    },
    cityId: 'sp-campinas',
    useCustomHsp: false,
    customHsp: 5.04,
    sizingMode: 'consumption',
    avgConsumptionKwh: 0,
    useMonthlyHistory: false,
    monthlyHistoryKwh: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    monthlyBillR: 0,
    targetPowerKwp: 0,
    manualModuleCount: 0,
    oversizeTargetPct: getConfigNumber(configs, 'sobredimensionamento_padrao', 100),
    connectionPhase: 'bifasico',
    gridVoltage: 'bi_127_220',
    roofType: 'ceramico',
    shadingLevel: 'nenhum',
    orientation: 'norte',
    performanceRatioPct: initialPr,
    performanceRatioCustomized: false,
    inverterTopology: 'string',
    moduleId: defaultModuleId,
    autoSelectInverter: true,
    inverterId: defaultInverterId,
    inverterQty: 1,
    batteryId: 'bat-deye-512',
    batteryQty: 2,
    backupTargetHours: 6,
    backupEssentialLoadKw: 1.5,
    pricing: {
      engineeringCost: getConfigNumber(configs, 'engenharia_padrao', 1450),
      installationPerKwp: getConfigNumber(configs, 'instalacao_por_kwp_padrao', 680),
      bosPerKwp: getConfigNumber(configs, 'bos_por_kwp_padrao', 360),
      extraFreightCost: getConfigNumber(configs, 'frete_padrao', 350),
      installerId: defaultInstallerId,
      distanceKm: 35,
      commissionPct: getConfigNumber(configs, 'comissao_padrao', 5),
      taxPct: getConfigNumber(configs, 'imposto_padrao', 6),
      marginPct: getConfigNumber(configs, 'margem_padrao', 22),
      discountPct: 0,
    },
    financial: {
      tariffRPerKwh: 0.91,
      fioBPct: 28,
      simultaneityPct: 30,
      applyLei14300: true,
      cipMonthly: 38,
      energyInflationPct: 7.5,
      annualDegradationPct: 0.55,
      financingRateMonthlyPct: 1.59,
      financingMonths: 60,
    },
    paymentConditions: getConfigString(
      configs,
      'condicoes_pagamento_padrao',
      DEFAULT_PAYMENT_CONDITIONS,
    ),
    exclusionsText: getConfigString(
      configs,
      'exclusoes_proposta_padrao',
      DEFAULT_PROPOSAL_EXCLUSIONS,
    ),
    internalNotes: '',
    attachments: [],
    notes: '',
  };
}
