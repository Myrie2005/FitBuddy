import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { config } from '../src/config/all.js';
import * as socket from '../src/core/socket.js';
import { api, createUser, inHours, prisma, resetDb, validWorkout, type TestUser } from './helpers.js';
import { current, forecast, json, mockWeatherApi, text, type Handler } from './weatherMock.js';

let trainer: TestUser;
let warn: ReturnType<typeof vi.spyOn>;
let emit: ReturnType<typeof vi.spyOn>;
let weather: ReturnType<typeof mockWeatherApi>;

beforeEach(async () => {
  await resetDb();
  trainer = await createUser({ isTrainer: true });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  emit = vi.spyOn(socket, 'emit');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(weather.unexpected).toEqual([]);
});

const near = { lat: 31.78, lng: 35.2, startTime: inHours(1) };
const post = (overrides: Record<string, unknown> = {}, user = trainer) =>
  api().post('/api/workouts').set(user.auth).send(validWorkout({ ...near, ...overrides }));

async function expectSaved(res: { status: number; body: { id: string } }) {
  expect(res.status).toBe(201);
  const saved = await prisma.workout.findMany({ include: { registrations: true } });
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ id: res.body.id, creatorId: trainer.id });
  expect(saved[0]!.registrations.map((r) => r.userId)).toEqual([trainer.id]);
  return saved[0]!;
}

async function expectNothingSaved() {
  expect(await prisma.workout.count()).toBe(0);
  expect(await prisma.registration.count()).toBe(0);
  expect(emit).not.toHaveBeenCalled();
}

describe('temperature limits', () => {
  it.each([0, 0.01, 20, 34.99, 35])('%d°C → 201, saved, no warning', async (t) => {
    weather = mockWeatherApi({ weather: () => current(t) });
    const saved = await expectSaved(await post());
    expect(saved).toMatchObject({ title: 'ריצת ערב', lat: 31.78, lng: 35.2, maxParticipants: 5 });
    expect(saved.startTime.toISOString()).toBe(near.startTime);
    expect(warn).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('workout:created', expect.objectContaining({ id: saved.id }));
  });

  it.each([
    [-0.01, 'WEATHER_TOO_COLD', 'Workout rejected: too cold. Expected temperature is -0.01°C, the minimum is 0°C'],
    [-15, 'WEATHER_TOO_COLD', 'Workout rejected: too cold. Expected temperature is -15°C, the minimum is 0°C'],
    [35.01, 'WEATHER_TOO_HOT', 'Workout rejected: too hot. Expected temperature is 35.01°C, the maximum is 35°C'],
    [44, 'WEATHER_TOO_HOT', 'Workout rejected: too hot. Expected temperature is 44°C, the maximum is 35°C'],
  ])('%d°C → 422, nothing saved or broadcast', async (t, code, error) => {
    weather = mockWeatherApi({ weather: () => current(t) });
    const res = await post();
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error, code });
    await expectNothingSaved();
  });

  it('uses the forecast for a later workout', async () => {
    const startTime = inHours(48);
    weather = mockWeatherApi({ forecast: () => forecast([new Date(startTime), 39]) });
    const res = await post({ startTime });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('WEATHER_TOO_HOT');
    await expectNothingSaved();
  });

  it('understands a start time with a UTC offset', async () => {
    const instant = new Date(Math.ceil(Date.now() / 1000) * 1000 + 48 * 3600_000);
    const startTime = new Date(instant.getTime() + 3 * 3600_000).toISOString().replace('Z', '+03:00');
    weather = mockWeatherApi({ forecast: () => forecast([instant, 20]) });
    const saved = await expectSaved(await post({ startTime }));
    expect(saved.startTime).toEqual(instant);
    expect(warn).not.toHaveBeenCalled();
  });

  it('geocodes the location when there are no coordinates', async () => {
    weather = mockWeatherApi({ geo: () => json([{ lat: 31.7, lon: 35.2 }]), weather: () => current(-2) });
    const res = await post({ lat: undefined, lng: undefined });
    expect(res.status).toBe(422);
    await expectNothingSaved();
  });

  it('a rejected workout can be created once the weather allows it', async () => {
    let temp = 40;
    weather = mockWeatherApi({ weather: () => current(temp) });
    expect((await post()).status).toBe(422);
    temp = 30;
    await expectSaved(await post());
  });

  it.each([
    [-5, 201],
    [-5.01, 422],
    [10, 201],
    [10.01, 422],
  ])('uses the configured limits (-5..10): %d°C → %d', async (t, status) => {
    const original = { ...config.weather };
    onTestFinished(() => void Object.assign(config.weather, original));
    Object.assign(config.weather, { minTempC: -5, maxTempC: 10 });
    weather = mockWeatherApi({ weather: () => current(t) });
    expect((await post()).status).toBe(status);
    expect(await prisma.workout.count()).toBe(status === 201 ? 1 : 0);
  });

  it('applies to admins too', async () => {
    weather = mockWeatherApi({ weather: () => current(40) });
    const admin = await createUser({ role: 'ADMIN' });
    expect((await post({}, admin)).status).toBe(422);
    await expectNothingSaved();
  });
});

describe('no weather data → 201, saved, one warning', () => {
  const replies: [string, Handler, string][] = [
    ['401', () => json({ cod: 401 }, 401), 'HTTP 401'],
    ['404', () => json({ cod: '404' }, 404), 'HTTP 404'],
    ['429', () => json({}, 429), 'HTTP 429'],
    ['500', () => text('oops', 500), 'HTTP 500'],
    ['network error', () => new TypeError('fetch failed'), 'network error'],
    ['timeout', () => 'hang', 'timed out'],
    ['empty body', () => text(''), 'invalid JSON'],
    ['malformed JSON', () => text('{"main":'), 'invalid JSON'],
    ['missing main', () => json({}), 'unexpected response'],
    ['missing temp', () => json({ main: {} }), 'unexpected response'],
    ['an out-of-range temp sent as a string', () => current('99'), 'unexpected response'],
  ];

  const expectWarning = (reason: string) => {
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[weather\]/));
    expect(warn.mock.calls[0]![0]).toContain(reason);
    expect(warn.mock.calls[0]![0]).not.toContain('test-weather-key');
  };

  it.each(replies)('%s', async (_name, handler, reason) => {
    weather = mockWeatherApi({ weather: handler });
    await expectSaved(await post());
    expectWarning(reason);
  });

  it('unknown location', async () => {
    weather = mockWeatherApi({ geo: () => json([]) });
    await expectSaved(await post({ lat: undefined, lng: undefined, location: 'xyzzy' }));
    expectWarning('unknown location');
  });

  it('forecast that does not reach the start time', async () => {
    weather = mockWeatherApi({ forecast: () => forecast([new Date(inHours(24)), 50]) });
    await expectSaved(await post({ startTime: inHours(48) }));
    expectWarning('no forecast entry close to the start time');
  });

  it('start beyond the 5-day range, without calling the API', async () => {
    weather = mockWeatherApi({});
    await expectSaved(await post({ startTime: inHours(121) }));
    expectWarning('outside the forecast range');
    expect(weather.calls).toEqual([]);
  });
});

describe('requests that fail for other reasons never call the weather API', () => {
  beforeEach(() => {
    weather = mockWeatherApi({});
  });
  afterEach(async () => {
    expect(weather.calls).toEqual([]);
    await expectNothingSaved();
  });

  it.each([
    ['in the past', () => inHours(-1)],
    ['right now', () => new Date().toISOString()],
    ['not a date', () => 'tomorrow-ish'],
  ])('start time %s → 400', async (_name, startTime) => {
    const res = await post({ startTime: startTime() });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it.each([
    ['empty location', { location: '' }],
    ['lat out of range', { lat: 91 }],
    ['lng out of range', { lng: -181 }],
  ])('%s → 400', async (_name, overrides) => {
    expect((await post(overrides)).status).toBe(400);
  });

  it('no token → 401', async () => {
    expect((await api().post('/api/workouts').send(validWorkout(near))).status).toBe(401);
  });

  it('not a trainer → 403', async () => {
    expect((await post({}, await createUser())).status).toBe(403);
  });
});
