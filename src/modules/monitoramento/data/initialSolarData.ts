import {
  DailyPoint,
  HourlyPoint,
  MonthlyPoint,
  PlantStatus,
  SolarAlert,
  SolarBrand,
  SolarPlant,
} from '../types/solar';

const SOLAR_PROFILE_HOURS = [
  { hour: '06:00', factor: 0.06 },
  { hour: '07:00', factor: 0.19 },
  { hour: '08:00', factor: 0.38 },
  { hour: '09:00', factor: 0.58 },
  { hour: '10:00', factor: 0.76 },
  { hour: '11:00', factor: 0.89 },
  { hour: '12:00', factor: 0.96 },
  { hour: '13:00', factor: 0.94 },
  { hour: '14:00', factor: 0.84 },
  { hour: '15:00', factor: 0.68 },
  { hour: '16:00', factor: 0.45 },
  { hour: '17:00', factor: 0.21 },
  { hour: '18:00', factor: 0.05 },
];

const LAST_7_DAYS = [
  { date: '2026-12-08', label: '08/12', weather: 0.94 },
  { date: '2026-12-09', label: '09/12', weather: 0.88 },
  { date: '2026-12-10', label: '10/12', weather: 0.72 },
  { date: '2026-12-11', label: '11/12', weather: 0.97 },
  { date: '2026-12-12', label: '12/12', weather: 0.91 },
  { date: '2026-12-13', label: '13/12', weather: 0.85 },
  { date: '2026-12-14', label: 'Hoje', weather: 0.93 },
];

const LAST_6_MONTHS = [
  { month: 'Jul', season: 0.82 },
  { month: 'Ago', season: 0.91 },
  { month: 'Set', season: 0.96 },
  { month: 'Out', season: 1.02 },
  { month: 'Nov', season: 1.08 },
  { month: 'Dez', season: 1.05 },
];

export function buildCurvesForPlant(
  installedKwp: number,
  status: PlantStatus,
  efficiencyFactor: number,
  seedOffset: number
): {
  hourlyCurve: HourlyPoint[];
  dailyHistory: DailyPoint[];
  monthlyHistory: MonthlyPoint[];
  currentPowerKw: number;
  todayEnergyKwh: number;
  expectedTodayKwh: number;
  monthEnergyKwh: number;
} {
  const hourlyCurve: HourlyPoint[] = SOLAR_PROFILE_HOURS.map((slot, idx) => {
    const jitter = 1 + Math.sin(seedOffset + idx * 1.3) * 0.04;
    const expectedKw = Number((installedKwp * slot.factor * 0.86).toFixed(2));
    let actualMultiplier = efficiencyFactor * jitter;

    if (status === 'offline') {
      // Stopped communicating after 09:00
      actualMultiplier = idx <= 3 ? efficiencyFactor * 0.85 : 0;
    } else if (status === 'warning') {
      actualMultiplier = efficiencyFactor * 0.54 * jitter;
    }

    const kw = Number(Math.max(0, expectedKw * actualMultiplier).toFixed(2));
    return { hour: slot.hour, kw, expectedKw };
  });

  const expectedTodayKwh = Number(
    hourlyCurve.reduce((acc, p) => acc + p.expectedKw, 0).toFixed(1)
  );
  const todayEnergyKwh = Number(
    hourlyCurve.reduce((acc, p) => acc + p.kw, 0).toFixed(1)
  );

  // Peak noon reading represents current active snapshot
  const currentSlot = hourlyCurve[6];
  const currentPowerKw =
    status === 'offline' ? 0 : Number(currentSlot.kw.toFixed(2));

  const dailyHistory: DailyPoint[] = LAST_7_DAYS.map((day, idx) => {
    const expectedKwh = Number(
      (installedKwp * 4.75 * day.weather).toFixed(1)
    );
    let kwh = Number(
      (expectedKwh * efficiencyFactor * (1 + Math.cos(seedOffset + idx) * 0.03)).toFixed(1)
    );
    if (idx === LAST_7_DAYS.length - 1) {
      kwh = todayEnergyKwh;
    } else if (status === 'offline' && idx === LAST_7_DAYS.length - 2) {
      kwh = Number((expectedKwh * 0.42).toFixed(1));
    } else if (status === 'warning' && idx >= LAST_7_DAYS.length - 3) {
      kwh = Number((expectedKwh * 0.56).toFixed(1));
    }
    return { date: day.date, label: day.label, kwh, expectedKwh };
  });

  const monthlyHistory: MonthlyPoint[] = LAST_6_MONTHS.map((m, idx) => {
    const expectedKwh = Math.round(installedKwp * 134 * m.season);
    const factor =
      idx === LAST_6_MONTHS.length - 1
        ? status === 'offline'
          ? 0.68
          : status === 'warning'
            ? 0.76
            : efficiencyFactor
        : efficiencyFactor;
    const kwh = Math.round(expectedKwh * factor);
    return { month: m.month, kwh, expectedKwh };
  });

  const monthEnergyKwh = monthlyHistory[monthlyHistory.length - 1].kwh;

  return {
    hourlyCurve,
    dailyHistory,
    monthlyHistory,
    currentPowerKw,
    todayEnergyKwh,
    expectedTodayKwh,
    monthEnergyKwh,
  };
}

interface RawPlantSeed {
  id: string;
  externalClientId: string;
  clientName: string;
  clientPhone: string;
  plantName: string;
  city: string;
  state: string;
  brand: SolarBrand;
  portalName: string;
  inverterModel: string;
  serialNumber: string;
  dataloggerId: string;
  installedKwp: number;
  totalEnergyMwh: number;
  status: PlantStatus;
  efficiency: number;
  faultCode?: string;
  faultMessage?: string;
  minutesAgo: number;
  notes?: string;
}

const RAW_SEEDS: RawPlantSeed[] = [
  // GROWATT (4 clientes)
  {
    id: 'plt-grw-01',
    externalClientId: 'CLI-1042',
    clientName: 'Supermercado Serra Azul',
    clientPhone: '(19) 99812-4410',
    plantName: 'Unidade Centro — Telhado Metálico',
    city: 'Campinas',
    state: 'SP',
    brand: 'growatt',
    portalName: 'ShineServer BR',
    inverterModel: 'Growatt MAX 75KTL3-X LV',
    serialNumber: 'GRW8841920A1',
    dataloggerId: 'SHINE-WIFIX-9921',
    installedKwp: 82.5,
    totalEnergyMwh: 148.4,
    status: 'online',
    efficiency: 0.96,
    minutesAgo: 2,
    notes: 'Limpeza semestral realizada em Out/2026.',
  },
  {
    id: 'plt-grw-02',
    externalClientId: 'CLI-1058',
    clientName: 'Fazenda Santa Clara',
    clientPhone: '(34) 99104-8821',
    plantName: 'Usina Solo — Galpão Maquinário',
    city: 'Uberlândia',
    state: 'MG',
    brand: 'growatt',
    portalName: 'ShineServer BR',
    inverterModel: 'Growatt MID 33KTL3-X',
    serialNumber: 'GRW7730115C4',
    dataloggerId: 'SHINE-4G-4402',
    installedKwp: 38.4,
    totalEnergyMwh: 64.9,
    status: 'offline',
    efficiency: 0.92,
    faultCode: 'ERR-401',
    faultMessage: 'Datalogger ShineLink-4G sem comunicação há 5h 18min',
    minutesAgo: 318,
    notes: 'Verificar sinal 4G da torre rural ou disjuntor CA geral.',
  },
  {
    id: 'plt-grw-03',
    externalClientId: 'CLI-1071',
    clientName: 'Clínica Vida Plena',
    clientPhone: '(11) 98445-1903',
    plantName: 'Cobertura Clínica Principal',
    city: 'Jundiaí',
    state: 'SP',
    brand: 'growatt',
    portalName: 'ShineServer BR',
    inverterModel: 'Growatt MIN 6000TL-X',
    serialNumber: 'GRW5512908B2',
    dataloggerId: 'SHINE-WIFIX-7120',
    installedKwp: 7.8,
    totalEnergyMwh: 19.2,
    status: 'online',
    efficiency: 0.94,
    minutesAgo: 3,
  },
  {
    id: 'plt-grw-04',
    externalClientId: 'CLI-1093',
    clientName: 'Metalúrgica Horizonte',
    clientPhone: '(15) 99721-3340',
    plantName: 'Galpão Industrial B',
    city: 'Sorocaba',
    state: 'SP',
    brand: 'growatt',
    portalName: 'ShineServer BR',
    inverterModel: 'Growatt MAC 50KTL3-X LV',
    serialNumber: 'GRW9012445K8',
    dataloggerId: 'SHINE-LAN-3019',
    installedKwp: 56.0,
    totalEnergyMwh: 92.1,
    status: 'warning',
    efficiency: 0.91,
    faultCode: 'WARN-204',
    faultMessage: 'String MPPT 3 com geração 42% abaixo do esperado',
    minutesAgo: 4,
    notes: 'Suspeita de sombreamento ou conector MC4 oxidado no arranjo sul.',
  },

  // FOXESS (4 clientes)
  {
    id: 'plt-fox-01',
    externalClientId: 'CLI-2011',
    clientName: 'Distribuidora Cerrado Forte',
    clientPhone: '(62) 99633-7021',
    plantName: 'CD Logístico BR-153',
    city: 'Goiânia',
    state: 'GO',
    brand: 'foxess',
    portalName: 'FoxCloud 2.0',
    inverterModel: 'FoxESS T25-G3 Trifásico',
    serialNumber: 'FOX6031209941',
    dataloggerId: 'FOX-WIFI-8834',
    installedKwp: 31.2,
    totalEnergyMwh: 51.6,
    status: 'online',
    efficiency: 0.97,
    minutesAgo: 1,
  },
  {
    id: 'plt-fox-02',
    externalClientId: 'CLI-2024',
    clientName: 'Padaria e Confeitaria Pão Real',
    clientPhone: '(41) 99218-6612',
    plantName: 'Matriz Água Verde',
    city: 'Curitiba',
    state: 'PR',
    brand: 'foxess',
    portalName: 'FoxCloud 2.0',
    inverterModel: 'FoxESS F6000',
    serialNumber: 'FOX4410982230',
    dataloggerId: 'FOX-WIFI-4102',
    installedKwp: 8.6,
    totalEnergyMwh: 14.8,
    status: 'offline',
    efficiency: 0.93,
    faultCode: 'GRID-OVP',
    faultMessage: 'Sobretensão na rede CA (> 253V) — Inversor em proteção',
    minutesAgo: 142,
    notes: 'Concessionária acionada pelo cliente para ajuste de tap no transformador.',
  },
  {
    id: 'plt-fox-03',
    externalClientId: 'CLI-2039',
    clientName: 'Residência Carlos Eduardo Mendes',
    clientPhone: '(19) 99180-5590',
    plantName: 'Condomínio Swiss Park',
    city: 'Campinas',
    state: 'SP',
    brand: 'foxess',
    portalName: 'FoxCloud 2.0',
    inverterModel: 'FoxESS H1-6.0-E Híbrido + Bateria ECS',
    serialNumber: 'FOX8801944210',
    dataloggerId: 'FOX-LAN-1198',
    installedKwp: 9.2,
    totalEnergyMwh: 16.5,
    status: 'online',
    efficiency: 0.95,
    minutesAgo: 2,
  },
  {
    id: 'plt-fox-04',
    externalClientId: 'CLI-2055',
    clientName: 'Auto Center Bragança',
    clientPhone: '(11) 99402-7731',
    plantName: 'Oficina Principal',
    city: 'Bragança Paulista',
    state: 'SP',
    brand: 'foxess',
    portalName: 'FoxCloud 2.0',
    inverterModel: 'FoxESS T15-G3',
    serialNumber: 'FOX7129043318',
    dataloggerId: 'FOX-WIFI-6021',
    installedKwp: 18.5,
    totalEnergyMwh: 31.4,
    status: 'online',
    efficiency: 0.94,
    minutesAgo: 3,
  },

  // DEYE (4 clientes)
  {
    id: 'plt-dey-01',
    externalClientId: 'CLI-3008',
    clientName: 'Hotel Pousada das Águas',
    clientPhone: '(47) 99912-8830',
    plantName: 'Bloco Central + Área Piscina',
    city: 'Balneário Camboriú',
    state: 'SC',
    brand: 'deye',
    portalName: 'DeyeCloud',
    inverterModel: 'Deye SUN-12K-SG04LP3 Híbrido',
    serialNumber: 'DEY2409184421',
    dataloggerId: 'LSW3-DEYE-7741',
    installedKwp: 16.2,
    totalEnergyMwh: 29.8,
    status: 'online',
    efficiency: 0.96,
    minutesAgo: 2,
  },
  {
    id: 'plt-dey-02',
    externalClientId: 'CLI-3019',
    clientName: 'Agropecuária Rio Verde',
    clientPhone: '(64) 99210-4455',
    plantName: 'Silo e Armazém Norte',
    city: 'Rio Verde',
    state: 'GO',
    brand: 'deye',
    portalName: 'DeyeCloud',
    inverterModel: 'Deye SUN-50K-G04',
    serialNumber: 'DEY2410339812',
    dataloggerId: 'LSE3-DEYE-8820',
    installedKwp: 62.0,
    totalEnergyMwh: 112.7,
    status: 'warning',
    efficiency: 0.92,
    faultCode: 'TEMP-HIGH',
    faultMessage: 'Derating térmico ativo (74°C) — ventilação obstruída',
    minutesAgo: 5,
    notes: 'Agendar limpeza das ventoinhas e filtros laterais do inversor.',
  },
  {
    id: 'plt-dey-03',
    externalClientId: 'CLI-3031',
    clientName: 'Residência Patrícia & Marcos Lima',
    clientPhone: '(31) 98771-2094',
    plantName: 'Casa Nova Lima',
    city: 'Nova Lima',
    state: 'MG',
    brand: 'deye',
    portalName: 'DeyeCloud',
    inverterModel: 'Deye SUN-M200G4-EU-Q0 (4x Micro)',
    serialNumber: 'DEY2408771904',
    dataloggerId: 'DEYE-INT-WIFI-09',
    installedKwp: 8.8,
    totalEnergyMwh: 15.1,
    status: 'online',
    efficiency: 0.95,
    minutesAgo: 1,
  },
  {
    id: 'plt-dey-04',
    externalClientId: 'CLI-3044',
    clientName: 'Academia Corpo Ativo',
    clientPhone: '(71) 99124-6680',
    plantName: 'Unidade Pituba',
    city: 'Salvador',
    state: 'BA',
    brand: 'deye',
    portalName: 'DeyeCloud',
    inverterModel: 'Deye SUN-25K-G05',
    serialNumber: 'DEY2411552091',
    dataloggerId: 'LSW3-DEYE-3302',
    installedKwp: 28.4,
    totalEnergyMwh: 47.3,
    status: 'online',
    efficiency: 0.97,
    minutesAgo: 2,
  },

  // APSYSTEMS (4 clientes)
  {
    id: 'plt-aps-01',
    externalClientId: 'CLI-4005',
    clientName: 'Condomínio Residencial Ipê Amarelo',
    clientPhone: '(19) 99744-1208',
    plantName: 'Área Comum — Microinversores QT2',
    city: 'Indaiatuba',
    state: 'SP',
    brand: 'apsystems',
    portalName: 'EMA Manager',
    inverterModel: 'APsystems QT2-2000 (12x Micro)',
    serialNumber: 'APS-804000918211',
    dataloggerId: 'ECU-C-2162004918',
    installedKwp: 26.4,
    totalEnergyMwh: 44.2,
    status: 'online',
    efficiency: 0.96,
    minutesAgo: 4,
  },
  {
    id: 'plt-aps-02',
    externalClientId: 'CLI-4018',
    clientName: 'Restaurante Sabor da Fazenda',
    clientPhone: '(11) 99612-8874',
    plantName: 'Telhado Colonial — DS3D',
    city: 'Atibaia',
    state: 'SP',
    brand: 'apsystems',
    portalName: 'EMA Manager',
    inverterModel: 'APsystems DS3D (6x Micro)',
    serialNumber: 'APS-703000441920',
    dataloggerId: 'ECU-R-2160008172',
    installedKwp: 13.2,
    totalEnergyMwh: 22.9,
    status: 'offline',
    efficiency: 0.94,
    faultCode: 'ECU-OFF',
    faultMessage: 'ECU-R offline há 11h 40min — roteador do cliente trocado',
    minutesAgo: 700,
    notes: 'Reconfigurar Wi-Fi da ECU-R via app EMA Manager no local.',
  },
  {
    id: 'plt-aps-03',
    externalClientId: 'CLI-4027',
    clientName: 'Escritório Contábil Almeida & Sócios',
    clientPhone: '(41) 99801-3349',
    plantName: 'Sede Batel',
    city: 'Curitiba',
    state: 'PR',
    brand: 'apsystems',
    portalName: 'EMA Manager',
    inverterModel: 'APsystems DS3D (4x Micro)',
    serialNumber: 'APS-703000819044',
    dataloggerId: 'ECU-B-2160003341',
    installedKwp: 8.8,
    totalEnergyMwh: 13.7,
    status: 'warning',
    efficiency: 0.91,
    faultCode: 'CH-DEGRADED',
    faultMessage: 'Microinversor #3 canal B sem geração (possível módulo desconectado)',
    minutesAgo: 6,
  },
  {
    id: 'plt-aps-04',
    externalClientId: 'CLI-4039',
    clientName: 'Farmácia Saúde Integral',
    clientPhone: '(16) 99315-9940',
    plantName: 'Loja Avenida Independência',
    city: 'Ribeirão Preto',
    state: 'SP',
    brand: 'apsystems',
    portalName: 'EMA Manager',
    inverterModel: 'APsystems QT2-2000 (7x Micro)',
    serialNumber: 'APS-804000552109',
    dataloggerId: 'ECU-R-2162001190',
    installedKwp: 15.4,
    totalEnergyMwh: 28.6,
    status: 'online',
    efficiency: 0.98,
    minutesAgo: 3,
  },
  // GOODWE SEMS+
  {
    id: 'plt-gdw-01',
    externalClientId: 'CLI-5011',
    clientName: 'Residência Carlos Eduardo',
    clientPhone: '(19) 99741-2280',
    plantName: 'Casa Condomínio Swiss Park',
    city: 'Campinas',
    state: 'SP',
    brand: 'goodwe',
    portalName: 'SEMS Portal',
    inverterModel: 'GoodWe GW6000-DNS-G3',
    serialNumber: 'GW6000DNS24090018',
    dataloggerId: 'WIFI-GDW-88412',
    installedKwp: 7.8,
    totalEnergyMwh: 11.4,
    status: 'online',
    efficiency: 0.97,
    minutesAgo: 4,
  },
  {
    id: 'plt-gdw-02',
    externalClientId: 'CLI-5024',
    clientName: 'Supermercado Primavera',
    clientPhone: '(19) 99612-8830',
    plantName: 'Unidade Centro',
    city: 'Mogi Mirim',
    state: 'SP',
    brand: 'goodwe',
    portalName: 'SEMS Portal',
    inverterModel: 'GoodWe GW25K-MT',
    serialNumber: 'GW25KMT24050112',
    dataloggerId: 'LAN-GDW-91024',
    installedKwp: 31.2,
    totalEnergyMwh: 54.8,
    status: 'online',
    efficiency: 0.95,
    minutesAgo: 5,
  },
  {
    id: 'plt-gdw-03',
    externalClientId: 'CLI-5037',
    clientName: 'Oficina Mecânica Progresso',
    clientPhone: '(19) 99450-1922',
    plantName: 'Galpão Industrial',
    city: 'Indaiatuba',
    state: 'SP',
    brand: 'goodwe',
    portalName: 'SEMS Portal',
    inverterModel: 'GoodWe GW10K-DT',
    serialNumber: 'GW10KDT23110477',
    dataloggerId: 'WIFI-GDW-77305',
    installedKwp: 12.6,
    totalEnergyMwh: 22.1,
    status: 'warning',
    efficiency: 0.89,
    faultCode: 'GRID-VOLT',
    faultMessage: 'Sobretensão pontual na rede CA reportada no GoodWe SEMS+',
    minutesAgo: 9,
  },
];

export function generateInitialPlants(): SolarPlant[] {
  const now = Date.now();
  return RAW_SEEDS.map((seed, index) => {
    const curves = buildCurvesForPlant(
      seed.installedKwp,
      seed.status,
      seed.efficiency,
      index * 1.7 + 0.5
    );
    const pr =
      curves.expectedTodayKwh > 0
        ? Math.min(
            99,
            Math.round((curves.todayEnergyKwh / curves.expectedTodayKwh) * 100)
          )
        : 0;

    return {
      id: seed.id,
      externalClientId: seed.externalClientId,
      clientName: seed.clientName,
      clientPhone: seed.clientPhone,
      plantName: seed.plantName,
      city: seed.city,
      state: seed.state,
      brand: seed.brand,
      portalName: seed.portalName,
      inverterModel: seed.inverterModel,
      serialNumber: seed.serialNumber,
      dataloggerId: seed.dataloggerId,
      installedKwp: seed.installedKwp,
      currentPowerKw: curves.currentPowerKw,
      todayEnergyKwh: curves.todayEnergyKwh,
      expectedTodayKwh: curves.expectedTodayKwh,
      monthEnergyKwh: curves.monthEnergyKwh,
      totalEnergyMwh: seed.totalEnergyMwh,
      performanceRatio: seed.status === 'offline' ? pr : Math.max(42, pr),
      status: seed.status,
      faultCode: seed.faultCode,
      faultMessage: seed.faultMessage,
      lastSyncAt: new Date(now - seed.minutesAgo * 60_000).toISOString(),
      hourlyCurve: curves.hourlyCurve,
      dailyHistory: curves.dailyHistory,
      monthlyHistory: curves.monthlyHistory,
      notes: seed.notes,
    };
  });
}

export function generateInitialAlerts(plants: SolarPlant[]): SolarAlert[] {
  const alerts: SolarAlert[] = [];
  for (const plant of plants) {
    if (plant.status === 'offline' || plant.status === 'warning') {
      alerts.push({
        id: `alt-${plant.id}`,
        plantId: plant.id,
        clientName: plant.clientName,
        plantName: plant.plantName,
        brand: plant.brand,
        severity: plant.status === 'offline' ? 'critical' : 'warning',
        code: plant.faultCode ?? (plant.status === 'offline' ? 'COMM-LOST' : 'LOW-PR'),
        title:
          plant.status === 'offline'
            ? 'Sistema Offline / Sem Geração'
            : 'Queda de Desempenho / Alerta Operacional',
        description:
          plant.faultMessage ??
          'Anomalia detectada na última sincronização do portal.',
        occurredAt: plant.lastSyncAt,
        resolved: false,
        technicianNote: plant.notes,
      });
    }
  }
  // One recently resolved historical incident for realistic context
  alerts.push({
    id: 'alt-resolved-01',
    plantId: 'plt-grw-01',
    clientName: 'Supermercado Serra Azul',
    plantName: 'Unidade Centro — Telhado Metálico',
    brand: 'growatt',
    severity: 'info',
    code: 'WIFI-RECONN',
    title: 'Oscilação temporária do ShineWiFi-X',
    description:
      'Conexão restabelecida automaticamente após reinicialização do roteador local.',
    occurredAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
    resolved: true,
    resolvedAt: new Date(Date.now() - 25.5 * 3600_000).toISOString(),
    technicianNote: 'Monitorado por 24h sem novas quedas.',
  });

  return alerts;
}
