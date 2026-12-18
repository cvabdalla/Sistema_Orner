import { generateInitialPlants } from '../data/initialSolarData';
import { SolarPlant } from '../types/solar';
import { computePlantTodayPr } from '../utils/solarPerformance';

export function getPreviewPlants(): SolarPlant[] {
  return generateInitialPlants();
}

export function refreshPreviewTelemetry(plants: SolarPlant[]): SolarPlant[] {
  const nowIso = new Date().toISOString();
  return plants.map((plant) => {
    if (plant.status === 'offline') {
      return plant;
    }
    const deltaFactor = 0.96 + Math.random() * 0.08;
    const nextPower = Number(
      Math.min(
        plant.installedKwp * 0.95,
        Math.max(0.2, plant.currentPowerKw * deltaFactor)
      ).toFixed(2)
    );
    const incrementKwh = Number((nextPower * 0.08).toFixed(1));
    const nextToday = Number((plant.todayEnergyKwh + incrementKwh).toFixed(1));
    const nextPr = computePlantTodayPr({
      status: plant.status,
      installedKwp: plant.installedKwp,
      todayEnergyKwh: nextToday,
      currentPowerKw: nextPower,
      monthEnergyKwh: Math.round(plant.monthEnergyKwh + incrementKwh),
      expectedFullDayKwh: plant.expectedTodayKwh,
      lastSyncAt: nowIso,
    });

    return {
      ...plant,
      currentPowerKw: nextPower,
      todayEnergyKwh: nextToday,
      monthEnergyKwh: Math.round(plant.monthEnergyKwh + incrementKwh),
      performanceRatio: nextPr,
      lastSyncAt: nowIso,
    };
  });
}

export function buildPlantsCsv(plants: SolarPlant[]): string {
  const headers = [
    'client_name',
    'plant_name',
    'city',
    'state',
    'platform',
    'inverter_model',
    'serial_number',
    'datalogger_id',
    'installed_kwp',
    'current_power_kw',
    'today_energy_kwh',
    'month_energy_kwh',
    'performance_ratio',
    'status',
    'fault_code',
    'fault_message',
    'last_sync_at',
  ];

  const escape = (value: string | number | undefined) => {
    const str = value === undefined || value === null ? '' : String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = plants.map((p) =>
    [
      p.clientName,
      p.plantName,
      p.city,
      p.state,
      p.brand,
      p.inverterModel,
      p.serialNumber,
      p.dataloggerId,
      p.installedKwp,
      p.currentPowerKw,
      p.todayEnergyKwh,
      p.monthEnergyKwh,
      p.performanceRatio >= 0 ? p.performanceRatio : '',
      p.status,
      p.faultCode ?? '',
      p.faultMessage ?? '',
      p.lastSyncAt,
    ]
      .map(escape)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
