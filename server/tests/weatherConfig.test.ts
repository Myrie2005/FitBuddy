import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NAMES = ['OPENWEATHER_API_KEY', 'WEATHER_MIN_TEMP_C', 'WEATHER_MAX_TEMP_C', 'WEATHER_TIMEOUT_MS'];

/** Loads the config from scratch with these variables (the others are empty). */
async function load(env: Record<string, string> = {}) {
  for (const name of NAMES) vi.stubEnv(name, env[name] ?? '');
  return (await import('../src/config/all.js')).config.weather;
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe('weather config', () => {
  it('has defaults', async () => {
    expect(await load()).toEqual({ apiKey: '', minTempC: 0, maxTempC: 35, timeoutMs: 3000 });
  });

  it('reads every variable, including negative and decimal limits', async () => {
    expect(
      await load({
        OPENWEATHER_API_KEY: ' key ',
        WEATHER_MIN_TEMP_C: '-10.5',
        WEATHER_MAX_TEMP_C: '28.5',
        WEATHER_TIMEOUT_MS: '500',
      }),
    ).toEqual({ apiKey: 'key', minTempC: -10.5, maxTempC: 28.5, timeoutMs: 500 });
  });

  it.each([
    ['min is not a number', { WEATHER_MIN_TEMP_C: 'cold' }],
    ['max is not a number', { WEATHER_MAX_TEMP_C: '35C' }],
    ['max is infinite', { WEATHER_MAX_TEMP_C: 'Infinity' }],
    ['min is above max', { WEATHER_MIN_TEMP_C: '20', WEATHER_MAX_TEMP_C: '10' }],
    ['timeout is zero', { WEATHER_TIMEOUT_MS: '0' }],
    ['timeout is negative', { WEATHER_TIMEOUT_MS: '-1' }],
    ['timeout is not whole', { WEATHER_TIMEOUT_MS: '1.5' }],
    ['timeout is too large for a timer', { WEATHER_TIMEOUT_MS: '2147483648' }],
  ])('refuses to start when %s', async (_name, env) => {
    await expect(load(env)).rejects.toThrow(/WEATHER_/);
  });

  it('allows min equal to max', async () => {
    expect(await load({ WEATHER_MIN_TEMP_C: '20', WEATHER_MAX_TEMP_C: '20' })).toMatchObject({ minTempC: 20 });
  });
});
