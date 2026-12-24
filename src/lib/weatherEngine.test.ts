import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_WEATHER_CITY,
  POPULAR_STUDY_CITIES,
  celsiusToFahrenheit,
  formatTemperature,
  formatWindDir,
  getWeatherConditionInfo,
  nextForecastIndex,
  forecastWeekday,
  parseGeocodingResults,
  buildFallbackWeatherSummary,
} from './weatherEngine.ts';

test('DEFAULT_WEATHER_CITY points to Tehran with accurate coordinates', () => {
  assert.equal(DEFAULT_WEATHER_CITY.name, 'Tehran');
  assert.equal(DEFAULT_WEATHER_CITY.nativeName, 'تهران');
  assert.equal(DEFAULT_WEATHER_CITY.lat, 35.6892);
  assert.equal(DEFAULT_WEATHER_CITY.lon, 51.389);
  assert.ok(POPULAR_STUDY_CITIES.length >= 8);
});

test('getWeatherConditionInfo correctly maps WMO codes and day/night variations', () => {
  const clearDay = getWeatherConditionInfo(0, 1);
  assert.equal(clearDay.desc, 'Clear sky');
  assert.equal(clearDay.type, 'sunny');

  const clearNight = getWeatherConditionInfo(0, 0);
  assert.equal(clearNight.desc, 'Clear sky');
  assert.equal(clearNight.type, 'night');

  const rain = getWeatherConditionInfo(63, 1);
  assert.equal(rain.desc, 'Moderate rain');
  assert.equal(rain.type, 'rain');

  const thunderstorm = getWeatherConditionInfo(95, 1);
  assert.equal(thunderstorm.desc, 'Thunderstorm');
  assert.equal(thunderstorm.type, 'storm');

  const unknown = getWeatherConditionInfo(9999, 1);
  assert.equal(unknown.desc, 'Unknown');
});

test('formatWindDir maps compass directions accurately', () => {
  assert.equal(formatWindDir(0), 'N');
  assert.equal(formatWindDir(360), 'N');
  assert.equal(formatWindDir(90), 'E');
  assert.equal(formatWindDir(180), 'S');
  assert.equal(formatWindDir(270), 'W');
  assert.equal(formatWindDir(45), 'NE');
  assert.equal(formatWindDir(135), 'SE');
});

test('temperature conversion functions format Celsius and Fahrenheit cleanly', () => {
  assert.equal(celsiusToFahrenheit(0), 32);
  assert.equal(celsiusToFahrenheit(100), 212);
  assert.equal(celsiusToFahrenheit(25), 77);

  assert.equal(formatTemperature(24.4, 'C'), '24°');
  assert.equal(formatTemperature(25, 'F'), '77°');
});

test('parseGeocodingResults parses and sanitizes open-meteo search responses', () => {
  const parsed = parseGeocodingResults({
    results: [
      { name: 'Tokyo', country: 'Japan', latitude: 35.6762, longitude: 139.6503 },
      { name: 'London', country: 'United Kingdom', latitude: 51.5074, longitude: -0.1278 },
    ],
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'Tokyo');
  assert.equal(parsed[0].lat, 35.6762);
  assert.equal(parsed[1].name, 'London');
});

test('buildFallbackWeatherSummary returns clean default payload with accurate city', () => {
  const fallback = buildFallbackWeatherSummary(DEFAULT_WEATHER_CITY, 'C');
  assert.equal(fallback.location.name, 'Tehran');
  assert.equal(fallback.temperature, 24);
  assert.equal(fallback.tempUnit, 'C');
  assert.equal(fallback.conditionDesc, 'Clear sky');
  assert.ok(typeof fallback.updatedAt === 'number');
});

test('next forecast follows city time across midnight without wrapping to old data', () => {
  const hours = ['2026-04-30T23:00', '2026-05-01T00:00'];
  assert.equal(nextForecastIndex(hours, '2026-04-30T23:45'), 1);
  assert.equal(nextForecastIndex(hours, '2026-05-01T00:00'), 2);
  assert.equal(nextForecastIndex(hours), 0);
});

test('forecast calendar dates keep their weekday in every viewer time zone', () => {
  assert.equal(forecastWeekday('2026-05-01', 'en-US'), 'Fri');
});
