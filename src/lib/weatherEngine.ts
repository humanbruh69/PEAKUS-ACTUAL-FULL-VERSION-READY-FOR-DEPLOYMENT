export interface WeatherLocation {
  name: string;
  nativeName?: string;
  country?: string;
  lat: number;
  lon: number;
}

export const DEFAULT_WEATHER_CITY: WeatherLocation = {
  name: 'Tehran',
  nativeName: 'تهران',
  country: 'Iran',
  lat: 35.6892,
  lon: 51.389,
};

export const POPULAR_STUDY_CITIES: readonly WeatherLocation[] = [
  DEFAULT_WEATHER_CITY,
  { name: 'Tokyo', nativeName: '東京', country: 'Japan', lat: 35.6762, lon: 139.6503 },
  { name: 'London', nativeName: 'London', country: 'UK', lat: 51.5074, lon: -0.1278 },
  { name: 'New York', nativeName: 'New York', country: 'USA', lat: 40.7128, lon: -74.006 },
  { name: 'Paris', nativeName: 'Paris', country: 'France', lat: 48.8566, lon: 2.3522 },
  { name: 'Seoul', nativeName: '서울', country: 'South Korea', lat: 37.5665, lon: 126.978 },
  { name: 'Chennai', nativeName: 'சென்னை', country: 'India', lat: 13.0827, lon: 80.2707 },
  { name: 'Toronto', nativeName: 'Toronto', country: 'Canada', lat: 43.6532, lon: -79.3832 },
  { name: 'Berlin', nativeName: 'Berlin', country: 'Germany', lat: 52.52, lon: 13.405 },
  { name: 'Sydney', nativeName: 'Sydney', country: 'Australia', lat: -33.8688, lon: 151.2093 },
] as const;

export interface WeatherConditionInfo {
  desc: string;
  bg: string;
  iconColor: string;
  type: 'sunny' | 'night' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm';
}

export function getWeatherConditionInfo(code: number, isDay: number): WeatherConditionInfo {
  const isDayBool = isDay === 1;
  const codes: Record<number, WeatherConditionInfo> = {
    0: {
      desc: 'Clear sky',
      bg: isDayBool ? 'from-sky-400 to-blue-600' : 'from-slate-800 to-slate-950',
      iconColor: isDayBool ? 'text-yellow-400' : 'text-blue-200',
      type: isDayBool ? 'sunny' : 'night',
    },
    1: {
      desc: 'Mainly clear',
      bg: isDayBool ? 'from-sky-400 to-blue-600' : 'from-slate-800 to-slate-950',
      iconColor: isDayBool ? 'text-yellow-400' : 'text-blue-200',
      type: isDayBool ? 'sunny' : 'night',
    },
    2: {
      desc: 'Partly cloudy',
      bg: isDayBool ? 'from-blue-300 to-gray-500' : 'from-slate-700 to-slate-900',
      iconColor: 'text-gray-300',
      type: 'cloudy',
    },
    3: {
      desc: 'Overcast',
      bg: 'from-gray-500 to-gray-700',
      iconColor: 'text-gray-400',
      type: 'cloudy',
    },
    45: {
      desc: 'Fog',
      bg: 'from-gray-400 to-gray-600',
      iconColor: 'text-gray-300',
      type: 'fog',
    },
    48: {
      desc: 'Depositing rime fog',
      bg: 'from-gray-400 to-gray-600',
      iconColor: 'text-gray-300',
      type: 'fog',
    },
    51: {
      desc: 'Light drizzle',
      bg: 'from-slate-500 to-slate-700',
      iconColor: 'text-blue-300',
      type: 'rain',
    },
    53: {
      desc: 'Moderate drizzle',
      bg: 'from-slate-500 to-slate-700',
      iconColor: 'text-blue-300',
      type: 'rain',
    },
    55: {
      desc: 'Dense drizzle',
      bg: 'from-slate-500 to-slate-700',
      iconColor: 'text-blue-300',
      type: 'rain',
    },
    61: {
      desc: 'Slight rain',
      bg: 'from-slate-600 to-slate-800',
      iconColor: 'text-blue-400',
      type: 'rain',
    },
    63: {
      desc: 'Moderate rain',
      bg: 'from-slate-600 to-slate-800',
      iconColor: 'text-blue-400',
      type: 'rain',
    },
    65: {
      desc: 'Heavy rain',
      bg: 'from-slate-600 to-slate-800',
      iconColor: 'text-blue-400',
      type: 'rain',
    },
    71: {
      desc: 'Slight snow',
      bg: 'from-indigo-300 to-slate-500',
      iconColor: 'text-white',
      type: 'snow',
    },
    73: {
      desc: 'Moderate snow',
      bg: 'from-indigo-300 to-slate-500',
      iconColor: 'text-white',
      type: 'snow',
    },
    75: {
      desc: 'Heavy snow',
      bg: 'from-indigo-300 to-slate-500',
      iconColor: 'text-white',
      type: 'snow',
    },
    77: {
      desc: 'Snow grains',
      bg: 'from-indigo-300 to-slate-500',
      iconColor: 'text-white',
      type: 'snow',
    },
    80: {
      desc: 'Slight rain showers',
      bg: 'from-slate-600 to-slate-800',
      iconColor: 'text-blue-400',
      type: 'rain',
    },
    81: {
      desc: 'Moderate rain showers',
      bg: 'from-slate-600 to-slate-800',
      iconColor: 'text-blue-400',
      type: 'rain',
    },
    82: {
      desc: 'Violent rain showers',
      bg: 'from-slate-600 to-slate-800',
      iconColor: 'text-blue-400',
      type: 'rain',
    },
    85: {
      desc: 'Slight snow showers',
      bg: 'from-indigo-300 to-slate-500',
      iconColor: 'text-white',
      type: 'snow',
    },
    86: {
      desc: 'Heavy snow showers',
      bg: 'from-indigo-300 to-slate-500',
      iconColor: 'text-white',
      type: 'snow',
    },
    95: {
      desc: 'Thunderstorm',
      bg: 'from-purple-800 to-slate-900',
      iconColor: 'text-yellow-400',
      type: 'storm',
    },
    96: {
      desc: 'Thunderstorm with hail',
      bg: 'from-purple-800 to-slate-900',
      iconColor: 'text-yellow-400',
      type: 'storm',
    },
    99: {
      desc: 'Heavy thunderstorm',
      bg: 'from-purple-800 to-slate-900',
      iconColor: 'text-yellow-400',
      type: 'storm',
    },
  };

  return (
    codes[code] || {
      desc: 'Unknown',
      bg: 'from-slate-800 to-slate-900',
      iconColor: 'text-gray-300',
      type: 'cloudy',
    }
  );
}

export function formatWindDir(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

export function celsiusToFahrenheit(c: number): number {
  return (c * 9) / 5 + 32;
}

export function formatTemperature(c: number, unit: 'C' | 'F' = 'C'): string {
  const val = unit === 'F' ? celsiusToFahrenheit(c) : c;
  return `${Math.round(val)}°`;
}

export function parseGeocodingResults(raw: any): WeatherLocation[] {
  if (!raw || !Array.isArray(raw.results)) return [];
  return raw.results.slice(0, 6).map((item: any) => ({
    name: item.name || 'Unknown',
    nativeName: item.country ? `${item.name}, ${item.country}` : item.name,
    country: item.country || '',
    lat: Number(item.latitude),
    lon: Number(item.longitude),
  }));
}

export interface WeatherSummary {
  location: WeatherLocation;
  temperature: number; // in Celsius
  apparentTemperature?: number;
  weatherCode: number;
  isDay: number;
  conditionDesc: string;
  tempUnit: 'C' | 'F';
  updatedAt: number;
}

export const WEATHER_SUMMARY_STORAGE_KEY = 'peakus.weather.summary.v1';
export const WEATHER_LOCATION_STORAGE_KEY = 'peakus.weather.location.v1';
export const WEATHER_UNIT_STORAGE_KEY = 'peakus.weather.unit.v1';

export function getStoredWeatherLocation(): WeatherLocation {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(WEATHER_LOCATION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') {
          return parsed;
        }
      }
    }
  } catch {}
  return DEFAULT_WEATHER_CITY;
}

export function getStoredTempUnit(): 'C' | 'F' {
  try {
    if (typeof localStorage !== 'undefined') {
      const u = localStorage.getItem(WEATHER_UNIT_STORAGE_KEY);
      if (u === 'F' || u === 'C') return u;
    }
  } catch {}
  return 'C';
}

export function buildFallbackWeatherSummary(
  loc: WeatherLocation = DEFAULT_WEATHER_CITY,
  unit: 'C' | 'F' = 'C'
): WeatherSummary {
  const cond = getWeatherConditionInfo(0, 1);
  return {
    location: loc,
    temperature: 24,
    apparentTemperature: 25,
    weatherCode: 0,
    isDay: 1,
    conditionDesc: cond.desc,
    tempUnit: unit,
    updatedAt: Date.now(),
  };
}

export function getStoredWeatherSummary(): WeatherSummary {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(WEATHER_SUMMARY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.location && typeof parsed.temperature === 'number') {
          return parsed;
        }
      }
    }
  } catch {}
  return buildFallbackWeatherSummary(getStoredWeatherLocation(), getStoredTempUnit());
}

export function saveStoredWeatherSummary(summary: WeatherSummary): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEATHER_SUMMARY_STORAGE_KEY, JSON.stringify(summary));
    }
  } catch {}
}

export async function fetchWeatherSummary(
  loc: WeatherLocation = getStoredWeatherLocation(),
  unit: 'C' | 'F' = getStoredTempUnit()
): Promise<WeatherSummary> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,apparent_temperature,is_day,weather_code&timezone=auto`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data?.current) {
        const wCode = data.current.weather_code ?? 0;
        const isDay = data.current.is_day ?? 1;
        const cond = getWeatherConditionInfo(wCode, isDay);
        const summary: WeatherSummary = {
          location: loc,
          temperature: data.current.temperature_2m ?? 24,
          apparentTemperature: data.current.apparent_temperature ?? 24,
          weatherCode: wCode,
          isDay: isDay,
          conditionDesc: cond.desc,
          tempUnit: unit,
          updatedAt: Date.now(),
        };
        saveStoredWeatherSummary(summary);
        return summary;
      }
    }
  } catch {}
  return getStoredWeatherSummary();
}

// Open-Meteo returns both fields in the selected city's local ISO time.
export function nextForecastIndex(hours: string[], currentTime?: string): number {
  if (!currentTime) return 0;
  const index = hours.findIndex(hour => hour > currentTime);
  return index < 0 ? hours.length : index;
}

export function forecastWeekday(date: string, locale?: string): string {
  return new Date(date).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
}
