import { afterEach, describe, expect, it, vi } from 'vitest';
import { getWeather, type WeatherOptions, type WeatherQuery } from '../src/core/weather.js';
import { current, forecast, json, mockWeatherApi, text, type Handler } from './weatherMock.js';

const NOW = new Date('2026-06-01T12:00:00Z');
const KEY = 'secret-key';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const after = (ms: number) => new Date(NOW.getTime() + ms);

const lookup = (query: Partial<WeatherQuery> = {}, options: Partial<WeatherOptions> = {}) =>
  getWeather(
    { location: 'Tel Aviv', lat: 32.1, lng: 34.8, startTime: after(HOUR), ...query },
    { apiKey: KEY, timeoutMs: 1000, now: NOW, ...options },
  );

let api: ReturnType<typeof mockWeatherApi>;
afterEach(() => {
  vi.unstubAllGlobals();
  expect(api.unexpected).toEqual([]);
});

describe('request', () => {
  it('sends coordinates, metric units and the key', async () => {
    api = mockWeatherApi({ weather: () => current(21.5) });
    expect(await lookup()).toEqual({ ok: true, tempC: 21.5, source: 'current' });
    expect(Object.fromEntries(api.calls[0]!.searchParams)).toEqual({
      lat: '32.1',
      lon: '34.8',
      units: 'metric',
      appid: KEY,
    });
  });

  it('accepts coordinates 0,0', async () => {
    api = mockWeatherApi({ weather: () => current(25) });
    expect(await lookup({ lat: 0, lng: 0 })).toMatchObject({ ok: true });
    expect(api.paths()).toEqual(['/data/2.5/weather']);
  });

  it.each([0, -0.5, -40, 55.5])('returns %d°C unchanged', async (t) => {
    api = mockWeatherApi({ weather: () => current(t) });
    expect(await lookup()).toMatchObject({ ok: true, tempC: t });
  });

  it('without an API key makes no request', async () => {
    api = mockWeatherApi({});
    expect(await lookup({}, { apiKey: '' })).toEqual({ ok: false, reason: 'OPENWEATHER_API_KEY is not set' });
    expect(api.calls).toEqual([]);
  });
});

describe('choosing current weather or forecast', () => {
  it.each([
    ['now', 0, '/data/2.5/weather'],
    ['1 ms from now', 1, '/data/2.5/weather'],
    ['just under 90 minutes', 90 * MINUTE - 1, '/data/2.5/weather'],
    ['exactly 90 minutes', 90 * MINUTE, '/data/2.5/weather'],
    ['just over 90 minutes', 90 * MINUTE + 1, '/data/2.5/forecast'],
    ['one day', DAY, '/data/2.5/forecast'],
    ['just under 5 days', 5 * DAY - 1, '/data/2.5/forecast'],
    ['exactly 5 days', 5 * DAY, '/data/2.5/forecast'],
  ])('%s', async (_name, ms, path) => {
    api = mockWeatherApi({ weather: () => current(20), forecast: () => forecast([after(ms), 20]) });
    expect(await lookup({ startTime: after(ms) })).toMatchObject({ ok: true });
    expect(api.paths()).toEqual([path]);
  });

  it.each([
    ['1 ms ago', after(-1), 'start time is in the past'],
    ['a year ago', after(-365 * DAY), 'start time is in the past'],
    ['5 days + 1 ms', after(5 * DAY + 1), 'start time is outside the forecast range'],
    ['a year ahead', after(365 * DAY), 'start time is outside the forecast range'],
    ['an invalid date', new Date(NaN), 'invalid start time'],
  ])('%s: no data, no request', async (_name, startTime, reason) => {
    api = mockWeatherApi({});
    expect(await lookup({ startTime })).toEqual({ ok: false, reason });
    expect(api.calls).toEqual([]);
  });
});

describe('choosing the forecast entry', () => {
  const start = after(DAY);
  const at = (ms: number) => new Date(start.getTime() + ms);

  it('uses the nearest entry, whatever the order', async () => {
    api = mockWeatherApi({
      forecast: () => forecast([at(3 * HOUR), 40], [at(-2 * HOUR), -5], [at(HOUR), 22]),
    });
    expect(await lookup({ startTime: start })).toEqual({ ok: true, tempC: 22, source: 'forecast' });
  });

  it('on a tie uses the first entry', async () => {
    api = mockWeatherApi({ forecast: () => forecast([at(-90 * MINUTE), 10], [at(90 * MINUTE), 30]) });
    expect(await lookup({ startTime: start })).toMatchObject({ tempC: 10 });
  });

  it.each([
    [-90 * MINUTE, true],
    [-90 * MINUTE - 1000, false],
    [90 * MINUTE, true],
    [90 * MINUTE + 1000, false],
  ])('entry %d ms from the start → has data: %s', async (ms, ok) => {
    api = mockWeatherApi({ forecast: () => forecast([at(ms), 20]) });
    expect((await lookup({ startTime: start })).ok).toBe(ok);
  });

  it.each([
    ['inside', 118.5 * HOUR, true],
    ['past the end of', 118.5 * HOUR + 1, false],
  ])('a start just %s what the last entry covers', async (_name, ms, ok) => {
    const entries = Array.from({ length: 39 }, (_, i): [Date, number] => [after((i + 1) * 3 * HOUR), 20]);
    api = mockWeatherApi({ forecast: () => forecast(...entries) }); // last entry: 117 hours ahead
    expect((await lookup({ startTime: after(ms) })).ok).toBe(ok);
  });
});

describe('timezones and DST', () => {
  it.each([
    ['UTC', '2026-06-02T12:00:00Z'],
    ['Israel', '2026-06-02T15:00:00+03:00'],
    ['New York', '2026-06-02T08:00:00-04:00'],
    ['Nepal (45-minute offset)', '2026-06-02T17:45:00+05:45'],
    ['next calendar day in Kiribati', '2026-06-03T02:00:00+14:00'],
  ])('the same instant written in %s time gets the same entry', async (_name, iso) => {
    api = mockWeatherApi({
      forecast: () =>
        forecast(
          [new Date('2026-06-02T09:00:00Z'), 1],
          [new Date('2026-06-02T12:00:00Z'), 2],
          [new Date('2026-06-02T15:00:00Z'), 3],
        ),
    });
    expect(await lookup({ startTime: new Date(iso) })).toMatchObject({ tempC: 2 });
  });

  // Israel 2026: clocks go forward 27 March 02:00→03:00 and back 25 October 02:00→01:00
  it.each([
    ['spring: 01:30 → 03:30 is only 1 real hour', '2026-03-27T01:30:00+02:00', '2026-03-27T03:30:00+03:00', 'current'],
    ['autumn: 01:30 → 01:30 is 1 real hour', '2026-10-25T01:30:00+03:00', '2026-10-25T01:30:00+02:00', 'current'],
    ['autumn: 01:30 → 02:30 is 2 real hours', '2026-10-25T01:30:00+03:00', '2026-10-25T02:30:00+02:00', 'forecast'],
  ])('%s', async (_name, now, start, source) => {
    const startTime = new Date(start);
    api = mockWeatherApi({ weather: () => current(20), forecast: () => forecast([startTime, 20]) });
    expect(await lookup({ startTime }, { now: new Date(now) })).toMatchObject({ source });
  });

  it.each([
    ['autumn: 5 calendar days are 121 hours', '2026-10-22T12:00:00+03:00', '2026-10-27T12:00:00+02:00', false],
    ['spring: 5 calendar days are 119 hours', '2026-03-24T12:00:00+02:00', '2026-03-29T12:00:00+03:00', true],
  ])('forecast range, %s', async (_name, now, start, ok) => {
    const startTime = new Date(start);
    api = mockWeatherApi({ forecast: () => forecast([startTime, 20]) });
    expect((await lookup({ startTime }, { now: new Date(now) })).ok).toBe(ok);
  });
});

/** Every way an API reply can be unusable, for any endpoint. */
const badReplies: [string, Handler, RegExp][] = [
  ...[204, 301, 400, 401, 403, 404, 429, 500, 502, 503].map((status): [string, Handler, RegExp] => [
    `HTTP ${status}`,
    () => (status === 204 ? new Response(null, { status }) : json({ cod: status, message: 'x' }, status)),
    new RegExp(`HTTP ${status}$`),
  ]),
  ['network error', () => new TypeError(`fetch failed: appid=${KEY}`), /network error$/],
  ['timeout waiting for headers', () => 'hang', /timed out$/],
  ['timeout reading the body', () => 'hang-body', /timed out$/],
  ['empty body', () => text(''), /invalid JSON$/],
  ['truncated JSON', () => text('{"main":{"temp":2'), /invalid JSON$/],
  ['HTML', () => text('<html></html>'), /invalid JSON$/],
  ['null', () => json(null), /unexpected response$/],
  ['a string', () => json('hi'), /unexpected response$/],
  ['an object without the expected fields', () => json({}), /unexpected response$/],
];

describe.each(['weather', 'forecast', 'geo'] as const)('bad %s replies give no data', (endpoint) => {
  it.each(badReplies)('%s', async (_name, handler, reason) => {
    api = mockWeatherApi({ [endpoint]: handler });
    const result = await lookup(
      {
        startTime: after(endpoint === 'forecast' ? DAY : HOUR),
        ...(endpoint === 'geo' && { lat: undefined, lng: undefined }),
      },
      { timeoutMs: 30 },
    );
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(reason) });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});

const badTemps: [string, unknown][] = [
  ['missing', undefined],
  ['null', null],
  ['a numeric string', '20'],
  ['a boolean', true],
  ['an object', {}],
];

describe('bad temp field gives no data', () => {
  it.each(badTemps)('current weather: temp is %s', async (_name, temp) => {
    api = mockWeatherApi({ weather: () => current(temp) });
    expect((await lookup()).ok).toBe(false);
  });

  it.each(badTemps)('forecast: temp is %s', async (_name, temp) => {
    api = mockWeatherApi({ forecast: () => forecast([after(DAY), temp]) });
    expect((await lookup({ startTime: after(DAY) })).ok).toBe(false);
  });

  it('current weather: temp overflows to Infinity', async () => {
    api = mockWeatherApi({ weather: () => text('{"main":{"temp":1e999}}') });
    expect((await lookup()).ok).toBe(false);
  });

  it.each([
    ['main is missing', {}],
    ['main is null', { main: null }],
    ['main is an array', { main: [] }],
  ])('current weather: %s', async (_name, body) => {
    api = mockWeatherApi({ weather: () => json(body) });
    expect((await lookup()).ok).toBe(false);
  });

  it.each([
    ['list is empty', { list: [] }],
    ['list is null', { list: null }],
    ['an entry is null', { list: [null] }],
    ['dt is missing', { list: [{ main: { temp: 20 } }] }],
    ['dt is a string', { list: [{ dt: '1', main: { temp: 20 } }] }],
  ])('forecast: %s', async (_name, body) => {
    api = mockWeatherApi({ forecast: () => json(body) });
    expect((await lookup({ startTime: after(DAY) })).ok).toBe(false);
  });
});

describe('geocoding', () => {
  const place = [{ lat: 31.78, lon: 35.2 }];
  const find = (location: string, extra: Partial<WeatherQuery> = {}) =>
    lookup({ location, lat: undefined, lng: undefined, ...extra });
  const queries = () => api.calls.filter((u) => u.pathname.startsWith('/geo')).map((u) => u.searchParams.get('q'));

  it('uses the coordinates found for the location', async () => {
    api = mockWeatherApi({ geo: () => json(place), weather: () => current(20) });
    expect(await find('ירושלים')).toMatchObject({ ok: true });
    expect(queries()).toEqual(['ירושלים']);
    expect(api.calls[1]!.searchParams.get('lat')).toBe('31.78');
    expect(api.calls[1]!.searchParams.get('lon')).toBe('35.2');
  });

  it('falls back to the last part of the address', async () => {
    api = mockWeatherApi({
      geo: (u) => json(u.searchParams.get('q') === 'ירושלים' ? place : []),
      weather: () => current(20),
    });
    expect(await find('גן סאקר, ירושלים')).toMatchObject({ ok: true });
    expect(queries()).toEqual(['גן סאקר, ירושלים', 'ירושלים']);
  });

  it.each([
    ['one part', 'Nowhere', ['Nowhere']],
    ['several parts', 'a, b, c', ['a, b, c', 'c']],
    ['a trailing comma', 'Nowhere,', ['Nowhere,']],
  ])('unknown location with %s', async (_name, location, expected) => {
    api = mockWeatherApi({ geo: () => json([]) });
    expect(await find(location)).toEqual({ ok: false, reason: 'unknown location' });
    expect(queries()).toEqual(expected);
  });

  it('encodes special characters so they cannot add parameters', async () => {
    api = mockWeatherApi({ geo: () => json([]) });
    await find('x&appid=evil#?');
    expect(api.calls[0]!.searchParams.getAll('appid')).toEqual([KEY]);
    expect(queries()).toEqual(['x&appid=evil#?']);
  });

  it.each([
    ['lat only', { lat: 31 }],
    ['lng only', { lng: 35 }],
  ])('geocodes when there is %s', async (_name, coords) => {
    api = mockWeatherApi({ geo: () => json(place), weather: () => current(20) });
    expect(await find('ירושלים', coords)).toMatchObject({ ok: true });
    expect(queries()).toHaveLength(1);
  });

  it.each([
    ['missing lon', [{ lat: 1 }]],
    ['a string lat', [{ lat: '1', lon: 2 }]],
    ['lat out of range', [{ lat: 91, lon: 2 }]],
    ['lon out of range', [{ lat: 1, lon: 181 }]],
  ])('no data when the place has %s', async (_name, body) => {
    api = mockWeatherApi({ geo: () => json(body) });
    expect(await find('ירושלים')).toEqual({ ok: false, reason: '/geo/1.0/direct returned an unexpected response' });
  });

  it('shares one time limit with the weather request', async () => {
    api = mockWeatherApi({ geo: () => json(place), weather: () => 'hang' });
    const started = Date.now();
    expect(await lookup({ lat: undefined, lng: undefined }, { timeoutMs: 50 })).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/timed out$/),
    });
    expect(Date.now() - started).toBeLessThan(500);
  });
});

it('never throws, even when its own call setup fails', async () => {
  api = mockWeatherApi({});
  expect(await lookup({}, { timeoutMs: -1 })).toEqual({ ok: false, reason: 'unexpected error' });
});
