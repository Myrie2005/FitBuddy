import { getTestDatabaseUrl } from './testDb.js';

// Must run before the server code is imported: src/config/all.ts reads DATABASE_URL when it loads.
process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.JWT_SECRET ??= 'test-secret';

// Fixed weather settings, so a developer's .env can't change the results
process.env.OPENWEATHER_API_KEY = 'test-weather-key';
process.env.WEATHER_MIN_TEMP_C = '0';
process.env.WEATHER_MAX_TEMP_C = '35';
process.env.WEATHER_TIMEOUT_MS = '3000';

// No real network calls: tests that need a response mock fetch themselves.
globalThis.fetch = async () => {
  throw new Error('Network access is disabled in tests');
};
