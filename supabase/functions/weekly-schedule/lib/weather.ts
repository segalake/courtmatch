// GENERATED from src/lib/weather.ts by scripts/sync-shared.mjs — do not edit.
/**
 * Weather via Open-Meteo (free, no API key). Results are cached per court for an hour.
 * When offline, falls back to "unknown" so matching never blocks on the network.
 */
import type { Court } from './types.ts';

export interface HourWeather {
  time: string; // ISO hour, local
  precipProb: number; // %
  precipMm: number;
  tempC: number;
  windKmh: number;
  code: number; // WMO weather code
}

export type WeatherRisk = 'good' | 'fair' | 'bad' | 'indoor' | 'unknown';

export interface SlotWeather {
  risk: WeatherRisk;
  summary: string;
  hours: HourWeather[];
}

const cache = new Map<string, { at: number; hours: HourWeather[] }>();
const TTL = 60 * 60 * 1000;

export async function fetchForecast(court: Court): Promise<HourWeather[]> {
  const key = court.id;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.hours;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${court.lat}&longitude=${court.lon}` +
    '&hourly=precipitation_probability,precipitation,temperature_2m,wind_speed_10m,weather_code&forecast_days=14&timezone=auto';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather ${res.status}`);
  const j = await res.json();
  const h = j.hourly;
  const hours: HourWeather[] = h.time.map((t: string, i: number) => ({
    time: t,
    precipProb: h.precipitation_probability?.[i] ?? 0,
    precipMm: h.precipitation?.[i] ?? 0,
    tempC: h.temperature_2m?.[i] ?? 15,
    windKmh: h.wind_speed_10m?.[i] ?? 0,
    code: h.weather_code?.[i] ?? 0,
  }));
  cache.set(key, { at: Date.now(), hours });
  return hours;
}

/** Synchronous lookup from cache — used by the matching engine. */
export function cachedHours(courtId: string): HourWeather[] | undefined {
  return cache.get(courtId)?.hours;
}

const localHourKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`;

export function assessHours(hours: HourWeather[]): { risk: WeatherRisk; summary: string } {
  if (!hours.length) return { risk: 'unknown', summary: 'No forecast yet' };
  const maxP = Math.max(...hours.map((x) => x.precipProb));
  const mm = hours.reduce((s, x) => s + x.precipMm, 0);
  const wind = Math.max(...hours.map((x) => x.windKmh));
  const t = hours.reduce((s, x) => s + x.tempC, 0) / hours.length;
  const storm = hours.some((x) => x.code >= 95);
  const snow = hours.some((x) => x.code >= 71 && x.code <= 77);
  const parts = [`${Math.round(t)}°C`, `${maxP}% rain`, `wind ${Math.round(wind)} km/h`];
  if (storm || snow || mm >= 1 || maxP >= 70 || wind >= 40 || t < 3 || t > 36) return { risk: 'bad', summary: (storm ? 'Thunderstorm · ' : snow ? 'Snow · ' : '') + parts.join(' · ') };
  if (maxP >= 35 || wind >= 25 || t < 8 || t > 31) return { risk: 'fair', summary: parts.join(' · ') };
  return { risk: 'good', summary: parts.join(' · ') };
}

export function slotWeather(court: Court | undefined, start: Date, durationMin: number, hours = court ? cachedHours(court.id) : undefined): SlotWeather {
  if (court?.indoor) return { risk: 'indoor', summary: 'Indoor court', hours: [] };
  if (!hours) return { risk: 'unknown', summary: 'Forecast unavailable', hours: [] };
  const keys = new Set<string>();
  for (let m = 0; m < durationMin; m += 60) keys.add(localHourKey(new Date(start.getTime() + m * 60000)));
  const sel = hours.filter((h) => keys.has(h.time));
  if (!sel.length) return { risk: 'unknown', summary: 'Beyond forecast range', hours: [] };
  return { ...assessHours(sel), hours: sel };
}

export const RISK_COLOR: Record<WeatherRisk, string> = {
  good: '#2E7D32', fair: '#F9A825', bad: '#C62828', indoor: '#1565C0', unknown: '#78909C',
};
export const RISK_ICON: Record<WeatherRisk, string> = {
  good: 'sunny', fair: 'partly-sunny', bad: 'rainy', indoor: 'home', unknown: 'help-circle',
};

/** Test helper / offline demo: seed the cache. */
export function primeCache(courtId: string, hours: HourWeather[]) {
  cache.set(courtId, { at: Date.now(), hours });
}
