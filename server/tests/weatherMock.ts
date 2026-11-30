import { vi } from 'vitest';

type Reply = Response | Error | 'hang' | 'hang-body';
export type Handler = (url: URL) => Reply;

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
export const text = (body: string, status = 200) => new Response(body, { status });
export const current = (temp: unknown) => json({ main: { temp } });
/** Forecast entries as [time, temperature] pairs. */
export const forecast = (...entries: [Date, unknown][]) =>
  json({ list: entries.map(([at, temp]) => ({ dt: at.getTime() / 1000, main: { temp } })) });

/** Replaces fetch. Any call to a host other than OpenWeatherMap, or to an unmocked path, fails the test. */
export function mockWeatherApi(routes: { weather?: Handler; forecast?: Handler; geo?: Handler }) {
  const calls: URL[] = [];
  const unexpected: string[] = [];
  const handlers: Record<string, Handler | undefined> = {
    '/data/2.5/weather': routes.weather,
    '/data/2.5/forecast': routes.forecast,
    '/geo/1.0/direct': routes.geo,
  };

  vi.stubGlobal('fetch', (input: string, init: { signal: AbortSignal }) => {
    const url = new URL(input);
    calls.push(url);
    const handler = url.origin === 'https://api.openweathermap.org' ? handlers[url.pathname] : undefined;
    if (!handler) {
      unexpected.push(url.origin + url.pathname);
      return Promise.reject(new Error('unmocked request'));
    }
    const reply = handler(url);
    const aborted = () =>
      new Promise<never>((_, reject) => {
        if (init.signal.aborted) reject(init.signal.reason);
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      });
    if (reply === 'hang') return aborted();
    if (reply === 'hang-body') return Promise.resolve({ status: 200, text: aborted });
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  });

  return { calls, unexpected, paths: () => calls.map((u) => u.pathname) };
}
