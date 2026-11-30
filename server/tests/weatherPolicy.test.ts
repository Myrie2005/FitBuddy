import { describe, expect, it } from 'vitest';
import { decideWeather } from '../src/core/weatherPolicy.js';

const defaults = { minTempC: 0, maxTempC: 35 };
const COLD = 'WEATHER_TOO_COLD';
const HOT = 'WEATHER_TOO_HOT';

describe('decideWeather', () => {
  it.each([0, -0, 0.01, 1, 20, 34.99, 35])('allows %d°C', (t) => {
    expect(decideWeather(t, defaults)).toEqual({ allowed: true });
  });

  it.each([-0.01, -1, -40, -273.15])('rejects %d°C as too cold', (t) => {
    expect(decideWeather(t, defaults)).toMatchObject({ allowed: false, code: COLD });
  });

  it.each([35.01, 36, 50, 100])('rejects %d°C as too hot', (t) => {
    expect(decideWeather(t, defaults)).toMatchObject({ allowed: false, code: HOT });
  });

  it('allows when there is no data', () => {
    expect(decideWeather(null, defaults)).toEqual({ allowed: true });
  });

  it.each([
    [-10.01, COLD],
    [-10, null],
    [-7, null],
    [-5, null],
    [-4.99, HOT],
  ])('negative limits -10..-5: %d°C → %s', (t, code) => {
    const decision = decideWeather(t, { minTempC: -10, maxTempC: -5 });
    expect(decision.allowed ? null : decision.code).toBe(code);
  });

  it.each([
    [19.99, COLD],
    [20, null],
    [20.01, HOT],
  ])('equal limits 20..20: %d°C → %s', (t, code) => {
    const decision = decideWeather(t, { minTempC: 20, maxTempC: 20 });
    expect(decision.allowed ? null : decision.code).toBe(code);
  });

  it.each([
    [-3.5, 'Workout rejected: too cold. Expected temperature is -3.5°C, the minimum is 0°C'],
    [41.2, 'Workout rejected: too hot. Expected temperature is 41.2°C, the maximum is 35°C'],
  ])('message for %d°C has the reason, temperature and limit', (t, message) => {
    expect(decideWeather(t, defaults)).toMatchObject({ message });
  });
});
