import {
  normalizeBrazilStateUf,
  resolveCitySolarReference,
} from '../utils/plantEconomyMetrics';

export type WeatherConditionKind =
  | 'sun'
  | 'partly_cloudy'
  | 'cloudy'
  | 'rain'
  | 'storm';

export interface DailyWeatherForecast {
  dateIso: string;
  dayLabel: string;
  conditionLabel: string;
  kind: WeatherConditionKind;
  tempMin: number;
  tempMax: number;
  rainProbPct: number | null;
}

export interface CityWeatherForecast {
  cityLabel: string;
  days: DailyWeatherForecast[];
  fetchedAt: string;
}

const WEATHER_CACHE_PREFIX = 'orner_weather_v2_';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const memoryCache = new Map<string, { expiresAt: number; data: CityWeatherForecast }>();

function mapWmoCode(code: number): { label: string; kind: WeatherConditionKind } {
  if (code === 0) return { label: 'Céu limpo', kind: 'sun' };
  if (code === 1 || code === 2) return { label: 'Parc. nublado', kind: 'partly_cloudy' };
  if (code === 3 || code === 45 || code === 48) return { label: 'Nublado', kind: 'cloudy' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: 'Chuva', kind: 'rain' };
  }
  if (code >= 95) return { label: 'Tempestade', kind: 'storm' };
  return { label: 'Variável', kind: 'partly_cloudy' };
}

function formatDayLabelPt(dateIso: string, index: number): string {
  if (index === 0) return 'Hoje';
  const [yStr, mStr, dStr] = dateIso.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (y > 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    try {
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      const raw = new Intl.DateTimeFormat('pt-BR', {
        weekday: 'long',
        timeZone: 'UTC',
      }).format(dt);
      const short = raw.replace(/-feira$/i, '').trim();
      if (short) {
        return short.charAt(0).toUpperCase() + short.slice(1);
      }
    } catch {
      // fall through
    }
  }
  return index === 1 ? 'Amanhã' : 'Depois';
}

function buildCacheKey(city: string, stateUf: string): string {
  return `${city.trim().toLowerCase()}|${stateUf.trim().toLowerCase()}`;
}

function readCachedForecast(key: string): CityWeatherForecast | null {
  const mem = memoryCache.get(key);
  if (mem && Date.now() < mem.expiresAt) return mem.data;
  try {
    const raw = window.localStorage.getItem(WEATHER_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt?: number; data?: CityWeatherForecast };
    if (parsed.expiresAt && Date.now() < parsed.expiresAt && parsed.data) {
      memoryCache.set(key, { expiresAt: parsed.expiresAt, data: parsed.data });
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedForecast(key: string, data: CityWeatherForecast): void {
  const entry = { expiresAt: Date.now() + CACHE_TTL_MS, data };
  memoryCache.set(key, entry);
  try {
    window.localStorage.setItem(WEATHER_CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors
  }
}

const BRAZIL_STATE_NAMES: Record<string, string> = {
  AC: 'Acre',
  AL: 'Alagoas',
  AP: 'Amapá',
  AM: 'Amazonas',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MT: 'Mato Grosso',
  MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais',
  PA: 'Pará',
  PB: 'Paraíba',
  PR: 'Paraná',
  PE: 'Pernambuco',
  PI: 'Piauí',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul',
  RO: 'Rondônia',
  RR: 'Roraima',
  SC: 'Santa Catarina',
  SP: 'São Paulo',
  SE: 'Sergipe',
  TO: 'Tocantins',
};

async function geocodeCityOpenMeteo(
  cityName: string,
  stateUf: string,
  signal?: AbortSignal,
) {
  const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
  geoUrl.searchParams.set('name', cityName);
  geoUrl.searchParams.set('count', '6');
  geoUrl.searchParams.set('language', 'pt');
  geoUrl.searchParams.set('format', 'json');

  const geoRes = await fetch(geoUrl.toString(), { signal });
  if (!geoRes.ok) return null;
  const geoJson = (await geoRes.json()) as {
    results?: Array<{
      name: string;
      latitude: number;
      longitude: number;
      country_code?: string;
      admin1?: string;
    }>;
  };

  const candidates = (geoJson.results || []).filter(
    (r) => !r.country_code || r.country_code === 'BR',
  );
  if (candidates.length === 0) return null;

  const fullStateName = stateUf ? BRAZIL_STATE_NAMES[stateUf] : undefined;
  return (
    (fullStateName
      ? candidates.find(
          (c) => (c.admin1 || '').toLowerCase() === fullStateName.toLowerCase(),
        )
      : undefined) ?? candidates[0]
  );
}

export async function fetchCityWeatherForecast(
  city: string,
  state?: string,
  signal?: AbortSignal,
): Promise<CityWeatherForecast | null> {
  const rawCity = (city || '').trim();
  const stateUf = normalizeBrazilStateUf(state);
  if (!rawCity || rawCity === '—' || rawCity.toLowerCase() === 'não informado') {
    return null;
  }

  // Canonicalize spelling variants (e.g. "Arthur Nogueira" -> "Artur Nogueira")
  const cityRef = resolveCitySolarReference(rawCity, stateUf);
  const canonicalCity = cityRef?.city || rawCity;
  const canonicalUf = stateUf || cityRef?.state || '';

  const key = buildCacheKey(canonicalCity, canonicalUf);
  const cached = readCachedForecast(key);
  if (cached) return cached;

  try {
    let matched = await geocodeCityOpenMeteo(canonicalCity, canonicalUf, signal);
    if (!matched && canonicalCity !== rawCity) {
      matched = await geocodeCityOpenMeteo(rawCity, canonicalUf, signal);
    }
    if (!matched) return null;

    const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
    forecastUrl.searchParams.set('latitude', String(matched.latitude));
    forecastUrl.searchParams.set('longitude', String(matched.longitude));
    forecastUrl.searchParams.set(
      'daily',
      'weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    );
    forecastUrl.searchParams.set('timezone', 'America/Sao_Paulo');
    forecastUrl.searchParams.set('forecast_days', '3');

    const weatherRes = await fetch(forecastUrl.toString(), { signal });
    if (!weatherRes.ok) return null;
    const weatherJson = (await weatherRes.json()) as {
      daily?: {
        time?: string[];
        weathercode?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: Array<number | null>;
      };
    };

    const daily = weatherJson.daily;
    if (!daily?.time || daily.time.length === 0) return null;

    const days: DailyWeatherForecast[] = daily.time.slice(0, 3).map((dateIso, i) => {
      const code = daily.weathercode?.[i] ?? 1;
      const mapped = mapWmoCode(code);
      return {
        dateIso,
        dayLabel: formatDayLabelPt(dateIso, i),
        conditionLabel: mapped.label,
        kind: mapped.kind,
        tempMin: Math.round(daily.temperature_2m_min?.[i] ?? 0),
        tempMax: Math.round(daily.temperature_2m_max?.[i] ?? 0),
        rainProbPct:
          typeof daily.precipitation_probability_max?.[i] === 'number'
            ? Math.round(daily.precipitation_probability_max[i] as number)
            : null,
      };
    });

    const result: CityWeatherForecast = {
      cityLabel: canonicalUf ? `${matched.name} - ${canonicalUf}` : matched.name,
      days,
      fetchedAt: new Date().toISOString(),
    };
    writeCachedForecast(key, result);
    return result;
  } catch {
    return null;
  }
}
