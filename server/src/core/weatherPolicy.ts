/** The accept/deny rule for workout weather. Pure: no I/O, no clock, no config. */

export interface TemperatureLimits {
  minTempC: number;
  maxTempC: number;
}

export type WeatherDecision =
  | { allowed: true }
  | { allowed: false; code: 'WEATHER_TOO_COLD' | 'WEATHER_TOO_HOT'; message: string };

/** `tempC` is null when there is no weather data, which never blocks a workout. The limits are inclusive. */
export function decideWeather(tempC: number | null, limits: TemperatureLimits): WeatherDecision {
  if (tempC === null) return { allowed: true };
  if (tempC < limits.minTempC) {
    return {
      allowed: false,
      code: 'WEATHER_TOO_COLD',
      message: `Workout rejected: too cold. Expected temperature is ${tempC}°C, the minimum is ${limits.minTempC}°C`,
    };
  }
  if (tempC > limits.maxTempC) {
    return {
      allowed: false,
      code: 'WEATHER_TOO_HOT',
      message: `Workout rejected: too hot. Expected temperature is ${tempC}°C, the maximum is ${limits.maxTempC}°C`,
    };
  }
  return { allowed: true };
}
