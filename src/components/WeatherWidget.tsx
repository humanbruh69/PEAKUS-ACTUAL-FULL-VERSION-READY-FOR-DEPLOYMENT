import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Sun,
  Moon,
  Cloud,
  CloudRain,
  CloudLightning,
  CloudSnow,
  CloudFog,
  Wind,
  Droplets,
  Thermometer,
  Eye,
  Sunrise,
  Sunset,
  Gauge,
  Activity,
  X,
  RefreshCw,
  Calendar,
  Clock,
  Droplet,
  MapPin,
  Search,
  Navigation,
  ChevronDown,
} from 'lucide-react';
import {
  DEFAULT_WEATHER_CITY,
  POPULAR_STUDY_CITIES,
  formatWindDir,
  formatTemperature,
  getWeatherConditionInfo,
  parseGeocodingResults,
  getStoredWeatherLocation,
  getStoredTempUnit,
  saveStoredWeatherSummary,
  WEATHER_LOCATION_STORAGE_KEY,
  WEATHER_UNIT_STORAGE_KEY,
  type WeatherLocation,
  type WeatherSummary,
} from '../lib/weatherEngine';
import type { ClockStyle } from '../types';
import { getClockFontInlineStyle } from '../lib/clockDisplay';

interface WeatherWidgetProps {
  open: boolean;
  isFocused?: boolean;
  isWide?: boolean;
  onClose?: () => void;
  onToast?: (msg: string, type?: '' | 'err') => void;
  onWeatherSummaryChange?: (summary: WeatherSummary) => void;
  nowMode?: boolean;
  clockStyle?: ClockStyle;
}

interface HourlyItem {
  time: string;
  temp: number;
  code: number;
  isDay: number;
  rainProb: number;
}

interface DailyItem {
  date: string;
  max: number;
  min: number;
  code: number;
  rainProb: number;
}

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({
  open,
  isFocused = true,
  isWide = false,
  onToast,
  onWeatherSummaryChange,
  nowMode = false,
  clockStyle = 'bold',
}) => {

  const [loading, setLoading] = useState<boolean>(false);
  const [data, setData] = useState<any>(null);
  const [aqi, setAqi] = useState<any>(null);
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>(getStoredTempUnit);
  const [location, setLocation] = useState<WeatherLocation>(getStoredWeatherLocation);

  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<WeatherLocation[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Dismiss city search drawer on Escape when focused
  useEffect(() => {
    if (!open || !isFocused || !searchOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [open, isFocused, searchOpen]);

  // Persist location & unit
  useEffect(() => {
    try {
      localStorage.setItem(WEATHER_LOCATION_STORAGE_KEY, JSON.stringify(location));
    } catch {}
  }, [location]);

  useEffect(() => {
    try {
      localStorage.setItem(WEATHER_UNIT_STORAGE_KEY, tempUnit);
    } catch {}
  }, [tempUnit]);

  // Fetch weather data
  const fetchWeather = useCallback(
    async (loc: WeatherLocation = location) => {
      setLoading(true);
      try {
        let weatherData = null;
        let aqiData = null;

        try {
          const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,weather_code,pressure_msl,visibility,wind_speed_10m,wind_direction_10m,uv_index,is_day,freezing_level_height,snowfall&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,daylight_duration,uv_index_max,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant&timezone=auto`;
          const weatherRes = await fetch(weatherUrl);
          if (weatherRes.ok) {
            weatherData = await weatherRes.json();
          }
        } catch (e) {
          console.error('Failed to fetch weather forecast:', e);
        }

        try {
          const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${loc.lat}&longitude=${loc.lon}&current=european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&timezone=auto`;
          const aqiRes = await fetch(aqiUrl);
          if (aqiRes.ok) {
            aqiData = await aqiRes.json();
          }
        } catch (e) {
          console.error('Failed to fetch air quality:', e);
        }

        if (weatherData) {
          setData(weatherData);

          // Update summary for home screen
          if (weatherData.current) {
            const wCode = weatherData.current.weather_code ?? 0;
            const isDay = weatherData.current.is_day ?? 1;
            const cond = getWeatherConditionInfo(wCode, isDay);
            const summary: WeatherSummary = {
              location: loc,
              temperature: weatherData.current.temperature_2m ?? 24,
              apparentTemperature: weatherData.current.apparent_temperature ?? 24,
              weatherCode: wCode,
              isDay: isDay,
              conditionDesc: cond.desc,
              tempUnit: tempUnit,
              updatedAt: Date.now(),
            };
            saveStoredWeatherSummary(summary);
            onWeatherSummaryChange?.(summary);
          }
        } else {
          // Fallback static weather data for location
          const now = new Date();
          const datesHourly = Array.from({ length: 48 }, (_, i) => {
            const d = new Date(now);
            d.setHours(d.getHours() + i);
            return d.toISOString();
          });
          const datesDaily = Array.from({ length: 7 }, (_, i) => {
            const d = new Date(now);
            d.setDate(d.getDate() + i);
            return d.toISOString().split('T')[0];
          });

          setData({
            current: {
              temperature_2m: 24.5,
              relative_humidity_2m: 35,
              apparent_temperature: 25.0,
              is_day: 1,
              precipitation: 0.0,
              weather_code: 0,
              cloud_cover: 15,
              pressure_msl: 1013,
              wind_speed_10m: 11.2,
              wind_direction_10m: 130,
            },
            hourly: {
              time: datesHourly,
              temperature_2m: Array.from(
                { length: 48 },
                (_, i) => 22 + 8 * Math.sin(((i - 8) / 24) * 2 * Math.PI)
              ),
              relative_humidity_2m: Array.from(
                { length: 48 },
                (_, i) => 40 - 15 * Math.sin(((i - 8) / 24) * 2 * Math.PI)
              ),
              weather_code: Array.from({ length: 48 }, () => 0),
              is_day: Array.from({ length: 48 }, (_, i) => {
                const hr = (now.getHours() + i) % 24;
                return hr >= 6 && hr <= 19 ? 1 : 0;
              }),
              precipitation_probability: Array.from({ length: 48 }, () => 0),
              uv_index: Array.from({ length: 48 }, () => 4),
              visibility: Array.from({ length: 48 }, () => 10000),
              dew_point_2m: Array.from({ length: 48 }, () => 12),
            },
            daily: {
              time: datesDaily,
              weather_code: Array.from({ length: 7 }, () => 0),
              temperature_2m_max: Array.from({ length: 7 }, () => 28),
              temperature_2m_min: Array.from({ length: 7 }, () => 18),
              precipitation_probability_max: Array.from({ length: 7 }, () => 0),
              uv_index_max: Array.from({ length: 7 }, () => 6),
              sunrise: Array.from({ length: 7 }, () =>
                new Date(now.setHours(6, 12, 0)).toISOString()
              ),
              sunset: Array.from({ length: 7 }, () =>
                new Date(now.setHours(18, 48, 0)).toISOString()
              ),
            },
          });
        }

        if (aqiData) {
          setAqi(aqiData);
        } else {
          setAqi({
            current: {
              european_aqi: 42,
              pm10: 22.4,
              pm2_5: 12.1,
              carbon_monoxide: 140,
              nitrogen_dioxide: 18.2,
              sulphur_dioxide: 4.5,
              ozone: 38.6,
            },
          });
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    },
    [location, tempUnit, onWeatherSummaryChange]
  );

  useEffect(() => {
    if (open) {
      fetchWeather(location);
    }
  }, [open, location, fetchWeather]);

  const handleSearchCity = async (q: string) => {
    setSearchQuery(q);
    if (!q.trim() || q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          q.trim()
        )}&count=6&language=en&format=json`
      );
      if (res.ok) {
        const json = await res.json();
        setSearchResults(parseGeocodingResults(json));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectCity = (city: WeatherLocation) => {
    setLocation(city);
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults([]);
    fetchWeather(city);
    onToast?.(`Weather location updated to ${city.name}`);
  };

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      onToast?.('Geolocation is not supported by your browser', 'err');
      return;
    }
    setIsSearching(true);
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const { latitude, longitude } = pos.coords;
        let detectedName = 'Local Weather';
        let detectedCountry = '';
        try {
          const revRes = await fetch(
            `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`
          );
          if (revRes.ok) {
            const rev = await revRes.json();
            detectedName = rev.city || rev.locality || rev.principalSubdivision || 'Local Weather';
            detectedCountry = rev.countryName || '';
          }
        } catch {}

        const newLoc: WeatherLocation = {
          name: detectedName,
          nativeName: detectedCountry ? `${detectedName}, ${detectedCountry}` : detectedName,
          country: detectedCountry,
          lat: latitude,
          lon: longitude,
        };
        handleSelectCity(newLoc);
        setIsSearching(false);
      },
      err => {
        setIsSearching(false);
        onToast?.(err.message || 'GPS location permission denied', 'err');
      },
      { timeout: 8000 }
    );
  };

  const toggleTempUnit = () => {
    const next = tempUnit === 'C' ? 'F' : 'C';
    setTempUnit(next);
    if (data?.current) {
      const wCode = data.current.weather_code ?? 0;
      const isDay = data.current.is_day ?? 1;
      const cond = getWeatherConditionInfo(wCode, isDay);
      const summary: WeatherSummary = {
        location,
        temperature: data.current.temperature_2m ?? 24,
        apparentTemperature: data.current.apparent_temperature ?? 24,
        weatherCode: wCode,
        isDay: isDay,
        conditionDesc: cond.desc,
        tempUnit: next,
        updatedAt: Date.now(),
      };
      saveStoredWeatherSummary(summary);
      onWeatherSummaryChange?.(summary);
    }
  };

  const current = data?.current;
  const condition = current ? getWeatherConditionInfo(current.weather_code, current.is_day) : null;

  let currentHourIdx = 0;
  if (data?.hourly?.time) {
    const nowTs = new Date();
    const foundIdx = data.hourly.time.findIndex((t: string) => new Date(t) > nowTs);
    currentHourIdx = foundIdx === -1 ? 0 : foundIdx;
  }

  const hourlyData: HourlyItem[] = data?.hourly?.time
    ? data.hourly.time
        .slice(currentHourIdx, currentHourIdx + 24)
        .map((timeStr: string, i: number): HourlyItem => {
          const idx = currentHourIdx + i;
          return {
            time: nowMode
              ? 'NOW'
              : new Date(timeStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            temp: data.hourly.temperature_2m?.[idx] ?? 20,
            code: data.hourly.weather_code?.[idx] ?? 0,
            isDay: data.hourly.is_day?.[idx] ?? 1,
            rainProb: data.hourly.precipitation_probability?.[idx] ?? 0,
          };
        })
    : [];

  const dailyData: DailyItem[] = data?.daily?.time
    ? data.daily.time.map((timeStr: string, i: number): DailyItem => ({
        date: new Date(timeStr).toLocaleDateString([], { weekday: 'short' }),
        max: data.daily.temperature_2m_max?.[i] ?? 25,
        min: data.daily.temperature_2m_min?.[i] ?? 15,
        code: data.daily.weather_code?.[i] ?? 0,
        rainProb: data.daily.precipitation_probability_max?.[i] ?? 0,
      }))
    : [];

  const resolveWeatherIcon = (code: number, isDay: number) => {
    const isDayBool = isDay === 1;
    if (code === 0 || code === 1) return isDayBool ? Sun : Moon;
    if (code === 2 || code === 3) return Cloud;
    if (code === 45 || code === 48) return CloudFog;
    if (code >= 51 && code <= 67) return CloudRain;
    if (code >= 71 && code <= 77) return CloudSnow;
    if (code >= 80 && code <= 82) return CloudRain;
    if (code >= 85 && code <= 86) return CloudSnow;
    if (code >= 95) return CloudLightning;
    return Cloud;
  };

  const CurrentIcon = current ? resolveWeatherIcon(current.weather_code, current.is_day) : Cloud;

  if (!open) return null;

  return (
    <div
      ref={cardRef}
      className="weather-window-inner relative w-full h-full overflow-hidden flex flex-col text-white"
    >
      {/* Dynamic Atmospheric Gradient Background */}
      <div
        className={`absolute inset-0 bg-gradient-to-br ${
          condition ? condition.bg : 'from-slate-800 to-slate-950'
        } opacity-95 transition-colors duration-700 z-0`}
      />

      {/* High-Fidelity Meteorological Particles Layer */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        {condition?.type === 'snow' && (
          <div className="absolute inset-0">
            <div className="weather-snowflake w-2 h-2 left-[12%] [animation-delay:0s]" />
            <div className="weather-snowflake w-1.5 h-1.5 left-[34%] [animation-delay:0.8s]" />
            <div className="weather-snowflake w-2.5 h-2.5 left-[58%] [animation-delay:1.6s]" />
            <div className="weather-snowflake w-1.5 h-1.5 left-[82%] [animation-delay:2.4s]" />
            <div className="weather-snowflake w-2 h-2 left-[95%] [animation-delay:1.2s]" />
          </div>
        )}
        {condition?.type === 'rain' && (
          <div className="absolute inset-0">
            <div className="weather-rain-streak h-12 left-[15%] [animation-delay:0s]" />
            <div className="weather-rain-streak h-16 left-[38%] [animation-delay:0.35s]" />
            <div className="weather-rain-streak h-10 left-[62%] [animation-delay:0.7s]" />
            <div className="weather-rain-streak h-14 left-[85%] [animation-delay:0.2s]" />
          </div>
        )}
        {condition?.type === 'storm' && (
          <>
            <div className="weather-storm-flash" />
            <div className="weather-rain-streak h-14 left-[20%] [animation-delay:0s]" />
            <div className="weather-rain-streak h-18 left-[50%] [animation-delay:0.3s]" />
            <div className="weather-rain-streak h-12 left-[80%] [animation-delay:0.6s]" />
          </>
        )}
        {condition?.type === 'night' && (
          <div className="absolute inset-0">
            <div className="weather-star w-1.5 h-1.5 top-[15%] left-[20%] [animation-delay:0s]" />
            <div className="weather-star w-2 h-2 top-[28%] right-[22%] [animation-delay:0.9s]" />
            <div className="weather-star w-1 h-1 top-[55%] left-[32%] [animation-delay:1.8s]" />
            <div className="weather-star w-1.5 h-1.5 top-[70%] right-[35%] [animation-delay:1.2s]" />
            <div className="absolute -top-16 -right-16 w-56 h-56 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
          </div>
        )}
        {condition?.type === 'sunny' && (
          <div className="weather-sun-glow -top-24 -right-24 w-80 h-80" />
        )}
      </div>

      {/* Location & Unit Control Strip */}
      <div className="relative z-20 h-12 px-4 flex items-center justify-between border-b border-white/10 backdrop-blur-md bg-white/5 shrink-0">
        <button
          type="button"
          onClick={() => {
            setSearchOpen(prev => !prev);
            setTimeout(() => searchInputRef.current?.focus(), 80);
          }}
          className="group flex items-center gap-2 py-1 px-2.5 -ml-1 rounded-xl hover:bg-white/15 transition-all text-white max-w-[220px] sm:max-w-[280px] truncate"
          title="Search another city worldwide"
        >
          <MapPin className="w-3.5 h-3.5 text-sky-300 shrink-0 group-hover:scale-110 transition-transform" />
          <div className="flex items-baseline gap-1.5 truncate">
            <span className="font-bold text-xs sm:text-sm tracking-tight truncate">
              {location.name}
            </span>
            {location.country && (
              <span className="text-[11px] text-white/55 truncate hidden sm:inline">
                {location.country}
              </span>
            )}
          </div>
          <ChevronDown className="w-3 h-3 text-white/50 group-hover:text-white/90 transition-colors shrink-0" />
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTempUnit}
            className="px-2.5 py-1 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/20 active:scale-95 transition-all text-white border border-white/15 shadow-sm"
            title={`Switch to °${tempUnit === 'C' ? 'F' : 'C'}`}
          >
            °{tempUnit}
          </button>

          <button
            type="button"
            onClick={() => fetchWeather(location)}
            className="p-1.5 hover:bg-white/20 active:scale-95 rounded-lg transition-all text-white/80 hover:text-white"
            title="Refresh live forecast"
            aria-label="Refresh forecast"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

        {/* Floating City Search Modal Drawer */}
        <AnimatePresence>
          {searchOpen && (
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.98 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="absolute inset-x-3 top-16 z-50 p-4 rounded-2xl bg-slate-950/95 border border-white/20 shadow-2xl backdrop-blur-2xl flex flex-col gap-3"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-1 border-b border-white/10">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/70">
                  Select Location
                </span>
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="p-1 hover:bg-white/10 rounded-lg text-white/60 hover:text-white transition-colors"
                  title="Close search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2 p-2.5 bg-white/10 border border-white/15 rounded-xl">
                <Search className="w-4 h-4 text-white/60" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={e => handleSearchCity(e.target.value)}
                  placeholder="Search any city worldwide (e.g. Tokyo, London)..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-white/40 outline-none"
                />
                {isSearching && <RefreshCw className="w-3.5 h-3.5 text-white/60 animate-spin" />}
              </div>

              {/* GPS Detect Button */}
              <button
                type="button"
                onClick={handleDetectGPS}
                className="flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/30 text-sky-200 text-xs font-semibold transition-all shadow-sm active:scale-98"
              >
                <Navigation className="w-3.5 h-3.5" />
                Use Current Location (GPS)
              </button>

              {/* City List */}
              <div className="max-h-52 overflow-y-auto custom-scrollbar flex flex-col gap-1 pr-1">
                <div className="text-[10px] uppercase font-bold text-white/40 px-2 py-1">
                  {searchResults.length > 0 ? 'Search Results' : 'Popular Study Cities'}
                </div>
                {(searchResults.length > 0 ? searchResults : POPULAR_STUDY_CITIES).map(
                  (city, idx) => (
                    <button
                      key={`${city.name}-${city.lat}-${idx}`}
                      type="button"
                      onClick={() => handleSelectCity(city)}
                      className="flex items-center justify-between p-2 rounded-xl hover:bg-white/15 text-left transition-colors"
                    >
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold text-white">{city.name}</span>
                        {city.nativeName && city.nativeName !== city.name && (
                          <span className="text-[10px] text-white/60">{city.nativeName}</span>
                        )}
                      </div>
                      <span className="text-[11px] text-white/50">{city.country}</span>
                    </button>
                  )
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable Content Body */}
        {loading && !data ? (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <RefreshCw className="w-8 h-8 text-sky-300 animate-spin" />
            <span className="text-sm font-medium text-white/70">
              Connecting to climate satellite...
            </span>
          </div>
        ) : (
          <div className="relative z-10 flex-1 overflow-y-auto custom-scrollbar p-5 sm:p-6 space-y-5">
            {/* Big Temperature Hero Section */}
            <div className="flex flex-col items-center pt-2 pb-2 text-center select-none">
              <div className="flex items-center justify-center gap-4 mb-2">
                <motion.div
                  key={`${current?.weather_code}-${current?.is_day}`}
                  initial={false}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 220, damping: 18 }}
                >
                  <CurrentIcon
                    className={`w-20 h-20 sm:w-24 sm:h-24 ${
                      condition ? condition.iconColor : 'text-yellow-300'
                    } drop-shadow-[0_0_22px_rgba(255,255,255,0.4)]`}
                  />
                </motion.div>
                <div className="flex flex-col items-start">
                  <motion.div
                    key={`${current?.temperature_2m}-${tempUnit}`}
                    initial={false}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    className="text-[4.5rem] sm:text-[5.5rem] font-extrabold leading-none tracking-tighter drop-shadow-xl font-mono"
                  >
                    {current ? formatTemperature(current.temperature_2m, tempUnit) : '24°'}
                  </motion.div>
                </div>
              </div>

              <div className="text-lg sm:text-xl font-bold mb-0.5 drop-shadow-md">
                {condition?.desc || 'Clear sky'}
              </div>
              <div className="text-white/80 text-xs sm:text-sm font-medium">
                Feels like{' '}
                {current ? formatTemperature(current.apparent_temperature, tempUnit) : '25°'}
              </div>
            </div>

            {/* 3 Essential Stats */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3 flex flex-col items-center justify-center text-center border border-white/10 hover:bg-white/15 transition-all hover:scale-[1.02]">
                <Wind className="w-5 h-5 mb-1.5 text-white/70" />
                <div className="text-[11px] text-white/70 mb-0.5">Wind</div>
                <div className="font-semibold text-xs sm:text-sm whitespace-nowrap">
                  {current?.wind_speed_10m ?? 12} km/h
                </div>
                <div className="text-[9.5px] text-white/50">
                  {formatWindDir(current?.wind_direction_10m ?? 0)}
                </div>
              </div>
              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3 flex flex-col items-center justify-center text-center border border-white/10 hover:bg-white/15 transition-all hover:scale-[1.02]">
                <Droplets className="w-5 h-5 mb-1.5 text-white/70" />
                <div className="text-[11px] text-white/70 mb-0.5">Humidity</div>
                <div className="font-semibold text-xs sm:text-sm whitespace-nowrap">
                  {current?.relative_humidity_2m ?? 35}%
                </div>
              </div>
              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3 flex flex-col items-center justify-center text-center border border-white/10 hover:bg-white/15 transition-all hover:scale-[1.02]">
                <Cloud className="w-5 h-5 mb-1.5 text-white/70" />
                <div className="text-[11px] text-white/70 mb-0.5">Cloud Cover</div>
                <div className="font-semibold text-xs sm:text-sm whitespace-nowrap">
                  {current?.cloud_cover ?? 10}%
                </div>
              </div>
            </div>

            {/* 24-Hour Forecast Horizontal Strip */}
            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/10">
              <div className="flex items-center gap-2 mb-3 text-white/80">
                <Clock className="w-3.5 h-3.5 text-sky-300" />
                <span className="font-semibold text-xs uppercase tracking-wider">Next 24 Hours</span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1.5 custom-scrollbar snap-x">
                {hourlyData.map((hour: HourlyItem, i: number) => {
                  const HIcon = resolveWeatherIcon(hour.code, hour.isDay);
                  const hCond = getWeatherConditionInfo(hour.code, hour.isDay);
                  return (
                    <motion.div
                      key={i}
                      whileHover={{ scale: 1.05, y: -2 }}
                      transition={{ duration: 0.15 }}
                      className="flex flex-col items-center justify-between min-w-[64px] bg-black/25 rounded-xl p-2.5 snap-center border border-white/5 shrink-0 hover:bg-black/35 transition-colors"
                    >
                      <div className="text-[10.5px] font-medium mb-1.5 opacity-80 whitespace-nowrap">
                        {hour.time}
                      </div>
                      <HIcon className={`w-6 h-6 mb-1.5 ${hCond.iconColor}`} />
                      <div className="text-sm font-bold mb-1 font-mono whitespace-nowrap">
                        {formatTemperature(hour.temp, tempUnit)}
                      </div>
                      <div className="flex items-center gap-0.5 text-[9.5px] text-sky-300 whitespace-nowrap">
                        <Droplet className="w-2.5 h-2.5" />
                        {hour.rainProb}%
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* Dual Column Layout (Wide/Maximized) or Single Column */}
            <div className={`grid ${isWide ? 'grid-cols-2 gap-5' : 'grid-cols-1 gap-5'}`}>
              {/* 7-Day Forecast */}
              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/10 h-fit">
                <div className="flex items-center gap-2 mb-3 text-white/80">
                  <Calendar className="w-3.5 h-3.5 text-yellow-300" />
                  <span className="font-semibold text-xs uppercase tracking-wider">
                    7-Day Forecast
                  </span>
                </div>
                <div className="space-y-2">
                  {dailyData.map((day: DailyItem, i: number) => {
                    const DIcon = resolveWeatherIcon(day.code, 1);
                    const dCond = getWeatherConditionInfo(day.code, 1);
                    return (
                      <div
                        key={i}
                        className="flex items-center justify-between p-2 rounded-xl hover:bg-white/10 transition-colors text-xs"
                      >
                        <div className="w-14 font-semibold whitespace-nowrap">
                          {i === 0 ? 'Today' : day.date}
                        </div>
                        <div className="flex items-center gap-2 w-16">
                          <DIcon className={`w-5 h-5 ${dCond.iconColor}`} />
                          {day.rainProb > 0 ? (
                            <div className="flex items-center gap-0.5 text-[10px] text-sky-300 whitespace-nowrap">
                              <Droplet className="w-2.5 h-2.5" />
                              {day.rainProb}%
                            </div>
                          ) : (
                            <span className="text-[10px] opacity-40">-</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 font-mono whitespace-nowrap">
                          <span className="text-white/60">
                            {formatTemperature(day.min, tempUnit)}
                          </span>
                          <div className="w-12 h-1.5 bg-white/15 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-sky-400 to-amber-400 rounded-full"
                              style={{ width: `${Math.min(100, Math.max(25, day.max * 2))}%` }}
                            />
                          </div>
                          <span className="font-bold">{formatTemperature(day.max, tempUnit)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Climate Details & Quality Metrics */}
              <div className="grid grid-cols-2 gap-2.5 h-fit">
                {/* UV Index */}
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 hover:bg-white/15 transition-all">
                  <div className="flex items-center gap-1.5 mb-1.5 text-white/70 text-[10.5px] uppercase tracking-wider">
                    <Sun className="w-3.5 h-3.5 text-amber-300" /> UV Index
                  </div>
                  <div className="text-xl font-bold font-mono">
                    {data?.daily?.uv_index_max?.[0] ? Math.round(data.daily.uv_index_max[0]) : 4}
                  </div>
                  <div className="text-[10px] text-white/60">
                    {(data?.daily?.uv_index_max?.[0] ?? 4) > 7
                      ? 'Very High - Protect eyes'
                      : (data?.daily?.uv_index_max?.[0] ?? 4) > 5
                      ? 'Moderate'
                      : 'Low / Safe'}
                  </div>
                </div>

                {/* Visibility */}
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 hover:bg-white/15 transition-all">
                  <div className="flex items-center gap-1.5 mb-1.5 text-white/70 text-[10.5px] uppercase tracking-wider">
                    <Eye className="w-3.5 h-3.5 text-emerald-300" /> Visibility
                  </div>
                  <div className="text-xl font-bold font-mono">
                    {data?.hourly?.visibility?.[currentHourIdx]
                      ? (data.hourly.visibility[currentHourIdx] / 1000).toFixed(1)
                      : 10}{' '}
                    km
                  </div>
                  <div className="text-[10px] text-white/60">
                    {(data?.hourly?.visibility?.[currentHourIdx] ?? 10000) > 9000
                      ? 'Clear horizon'
                      : 'Hazy conditions'}
                  </div>
                </div>

                {/* Air Pressure */}
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 hover:bg-white/15 transition-all">
                  <div className="flex items-center gap-1.5 mb-1.5 text-white/70 text-[10.5px] uppercase tracking-wider">
                    <Gauge className="w-3.5 h-3.5 text-blue-300" /> Pressure
                  </div>
                  <div className="text-xl font-bold font-mono">
                    {current?.pressure_msl ? Math.round(current.pressure_msl) : 1013} hPa
                  </div>
                  <div className="text-[10px] text-white/60">Standard barometric</div>
                </div>

                {/* Dew Point */}
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 hover:bg-white/15 transition-all">
                  <div className="flex items-center gap-1.5 mb-1.5 text-white/70 text-[10.5px] uppercase tracking-wider">
                    <Thermometer className="w-3.5 h-3.5 text-teal-300" /> Dew Point
                  </div>
                  <div className="text-xl font-bold font-mono">
                    {data?.hourly?.dew_point_2m?.[currentHourIdx]
                      ? formatTemperature(data.hourly.dew_point_2m[currentHourIdx], tempUnit)
                      : '12°'}
                  </div>
                  <div className="text-[10px] text-white/60">Humidity factor</div>
                </div>

                {/* Sunrise & Sunset */}
                <div className="col-span-2 bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 flex justify-between items-center relative overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-r from-yellow-500/10 to-orange-500/10 pointer-events-none" />
                  <div className="relative z-10">
                    <div className="flex items-center gap-1.5 mb-1 text-white/70 text-[10.5px] uppercase tracking-wider">
                      <Sunrise className="w-3.5 h-3.5 text-yellow-300" /> Sunrise
                    </div>
                    <div
                      className="text-base font-bold font-mono"
                      style={nowMode ? getClockFontInlineStyle(clockStyle) : undefined}
                    >
                      {nowMode
                        ? 'NOW'
                        : data?.daily?.sunrise?.[0]
                        ? new Date(data.daily.sunrise[0]).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '06:15'}
                    </div>
                  </div>
                  <div className="h-8 w-[1px] bg-white/20 relative z-10" />
                  <div className="text-right relative z-10">
                    <div className="flex items-center justify-end gap-1.5 mb-1 text-white/70 text-[10.5px] uppercase tracking-wider">
                      Sunset <Sunset className="w-3.5 h-3.5 text-orange-300" />
                    </div>
                    <div
                      className="text-base font-bold font-mono"
                      style={nowMode ? getClockFontInlineStyle(clockStyle) : undefined}
                    >
                      {nowMode
                        ? 'NOW'
                        : data?.daily?.sunset?.[0]
                        ? new Date(data.daily.sunset[0]).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '18:45'}
                    </div>
                  </div>
                </div>

                {/* European Air Quality Index */}
                {aqi && (
                  <div className="col-span-2 bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10">
                    <div className="flex items-center justify-between mb-2.5">
                      <div className="flex items-center gap-1.5 text-white/70 text-[10.5px] uppercase tracking-wider">
                        <Activity className="w-3.5 h-3.5 text-emerald-400" /> Air Quality
                      </div>
                      <div
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          (aqi.current?.european_aqi ?? 40) < 50
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : (aqi.current?.european_aqi ?? 40) < 100
                            ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        AQI {aqi.current?.european_aqi ?? 42}
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                      <div className="bg-black/20 rounded-lg py-1.5">
                        <div className="text-white/50 text-[9px] uppercase mb-0.5">PM2.5</div>
                        <div className="font-semibold font-mono">{aqi.current?.pm2_5 ?? 12}</div>
                      </div>
                      <div className="bg-black/20 rounded-lg py-1.5">
                        <div className="text-white/50 text-[9px] uppercase mb-0.5">PM10</div>
                        <div className="font-semibold font-mono">{aqi.current?.pm10 ?? 22}</div>
                      </div>
                      <div className="bg-black/20 rounded-lg py-1.5">
                        <div className="text-white/50 text-[9px] uppercase mb-0.5">O₃</div>
                        <div className="font-semibold font-mono">{aqi.current?.ozone ?? 38}</div>
                      </div>
                      <div className="bg-black/20 rounded-lg py-1.5">
                        <div className="text-white/50 text-[9px] uppercase mb-0.5">NO₂</div>
                        <div className="font-semibold font-mono">
                          {aqi.current?.nitrogen_dioxide ?? 18}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
    </div>
  );
};
