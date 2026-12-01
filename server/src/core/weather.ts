/**
 * OpenWeatherMap client. Never throws: any problem becomes `{ ok: false, reason }`.
 * Reasons never contain the request URL, because it includes the API key.
 */
import { z } from 'zod';
import { config } from '../config/all.js';

const BASE_URL = 'https://api.openweathermap.org';
const MINUTE = 60_000;
/** The free forecast covers 5 days, in 3-hour steps. */
const FORECAST_RANGE_MS = 5 * 24 * 60 * MINUTE;
/** A forecast entry speaks for the 1.5 hours on either side of it. */
const FORECAST_HALF_STEP_MS = 90 * MINUTE;
/** Up to this long before the start, the current weather is used. */
const CURRENT_WEATHER_LEAD_MS = 90 * MINUTE;

export interface WeatherQuery {
  location: string;
  lat?: number;
  lng?: number;
  startTime: Date;
}

export interface WeatherOptions {
  apiKey: string;
  timeoutMs: number;
  now: Date;
}

export type WeatherResult =
  | { ok: true; tempC: number; source: 'current' | 'forecast' }
  | { ok: false; reason: string };

/** An expected "no data" outcome. Its message is safe to log. */
class NoWeatherData extends Error {}

const reading = { main: z.object({ temp: z.number() }) };
const currentSchema = z.object(reading);
const forecastSchema = z.object({ list: z.array(z.object({ dt: z.number(), ...reading })).min(1) });
const geoSchema = z.array(
  z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
);

export async function getWeather(
  query: WeatherQuery,
  options: Partial<WeatherOptions> = {},
): Promise<WeatherResult> {
  const { apiKey, timeoutMs, now }: WeatherOptions = {
    apiKey: config.weather.apiKey,
    timeoutMs: config.weather.timeoutMs,
    now: new Date(),
    ...options,
  };

  try {
    if (!apiKey) throw new NoWeatherData('OPENWEATHER_API_KEY is not set');

    // Compare instants, not local clock times, so timezones and DST don't matter.
    const leadMs = query.startTime.getTime() - now.getTime();
    if (!Number.isFinite(leadMs)) throw new NoWeatherData('invalid start time');
    if (leadMs < 0) throw new NoWeatherData('start time is in the past');
    if (leadMs > FORECAST_RANGE_MS) throw new NoWeatherData('start time is outside the forecast range');

    // One deadline for the whole lookup (geocoding + weather, headers + body).
    const signal = AbortSignal.timeout(timeoutMs);
    const get = <T>(path: string, params: Record<string, string>, schema: z.ZodType<T>) =>
      request(path, { ...params, appid: apiKey }, schema, signal);

    const params = { ...(await resolveCoordinates(query, get)), units: 'metric' };

    if (leadMs <= CURRENT_WEATHER_LEAD_MS) {
      const { main } = await get('/data/2.5/weather', params, currentSchema);
      return { ok: true, tempC: main.temp, source: 'current' };
    }

    const { list } = await get('/data/2.5/forecast', params, forecastSchema);
    const distance = (entry: { dt: number }) => Math.abs(entry.dt * 1000 - query.startTime.getTime());
    const nearest = list.reduce((best, entry) => (distance(entry) < distance(best) ? entry : best));
    if (distance(nearest) > FORECAST_HALF_STEP_MS) {
      throw new NoWeatherData('no forecast entry close to the start time');
    }
    return { ok: true, tempC: nearest.main.temp, source: 'forecast' };
  } catch (err) {
    return { ok: false, reason: err instanceof NoWeatherData ? err.message : 'unexpected error' };
  }
}

type Get = <T>(path: string, params: Record<string, string>, schema: z.ZodType<T>) => Promise<T>;

async function resolveCoordinates(query: WeatherQuery, get: Get) {
  if (query.lat !== undefined && query.lng !== undefined) {
    return { lat: String(query.lat), lon: String(query.lng) };
  }

  // The geocoder knows cities, not venues: for "גן סאקר, ירושלים" fall back to the last part.
  const city = query.location.split(',').at(-1)!.trim();
  for (const q of new Set([query.location.trim(), city])) {
    if (!q) continue;
    const [place] = await get('/geo/1.0/direct', { q, limit: '1' }, geoSchema);
    if (place) return { lat: String(place.lat), lon: String(place.lon) };
  }
  throw new NoWeatherData('unknown location');
}

async function request<T>(
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
  signal: AbortSignal,
): Promise<T> {
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${BASE_URL}${path}?${new URLSearchParams(params)}`, { signal });
    status = res.status;
    text = await res.text();
  } catch {
    throw new NoWeatherData(signal.aborted ? `${path} timed out` : `${path} network error`);
  }
  if (status !== 200) throw new NoWeatherData(`${path} returned HTTP ${status}`);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new NoWeatherData(`${path} returned invalid JSON`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new NoWeatherData(`${path} returned an unexpected response`);
  return parsed.data;
}
