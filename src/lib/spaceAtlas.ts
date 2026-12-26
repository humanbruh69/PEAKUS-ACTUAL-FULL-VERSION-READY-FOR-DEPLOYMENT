import type { SpacePreset } from './spacesCatalog';

// WGS84 city centers, projected onto the Natural Earth equirectangular land layer.
export const cities: Record<string, [country: string, latitude: number, longitude: number]> = {
  Amsterdam: ['Netherlands',52.37,4.9], Bangkok: ['Thailand',13.75,100.5],
  Barcelona: ['Spain',41.39,2.17], Berlin: ['Germany',52.52,13.4],
  Chicago: ['USA',41.88,-87.63], Delhi: ['India',28.61,77.21],
  Dubai: ['UAE',25.2,55.27], 'Hong Kong': ['China',22.32,114.17],
  Istanbul: ['Türkiye',41.01,28.97], London: ['UK',51.51,-.13],
  'Los Angeles': ['USA',34.05,-118.24], Madrid: ['Spain',40.42,-3.7],
  Melbourne: ['Australia',-37.81,144.96], Miami: ['USA',25.76,-80.19],
  Mumbai: ['India',19.08,72.88], 'New York': ['USA',40.71,-74],
  Osaka: ['Japan',34.69,135.5], Paris: ['France',48.86,2.35],
  Rome: ['Italy',41.9,12.5], 'San Francisco': ['USA',37.77,-122.42],
  Seoul: ['South Korea',37.57,126.98], Shanghai: ['China',31.23,121.47],
  Singapore: ['Singapore',1.35,103.82], Sydney: ['Australia',-33.87,151.21],
  Taipei: ['Taiwan',25.03,121.56], Tokyo: ['Japan',35.68,139.69],
  Toronto: ['Canada',43.65,-79.38], Vancouver: ['Canada',49.28,-123.12],
  Vienna: ['Austria',48.21,16.37], Zurich: ['Switzerland',47.38,8.54],
};

export const weatherTags = {
  Rain: /rain|storm|thunder|drizzle/i,
  Snow: /snow|blizzard/i,
  Sun: /sunny|sunlight|sunshine/i,
  Fog: /fog|misty/i,
};
export const timeTags = {
  Morning: /morning|dawn|sunrise/i,
  Day: /daytime|afternoon|midday|sunny|daylight/i,
  Evening: /evening|dusk|sunset|twilight|blue hour/i,
  Night: /night|midnight|after dark|moonlight/i,
};
export const emptyFilters = { country: '', city: '', time: '', weather: '' };
export function matchesDestination(scene: SpacePreset, filters: typeof emptyFilters) {
  return (!filters.city || filters.city === scene.city)
    && (!filters.country || (scene.city && cities[scene.city]?.[0] === filters.country))
    && (!filters.weather || weatherTags[filters.weather as keyof typeof weatherTags]?.test(scene.title))
    && (!filters.time || timeTags[filters.time as keyof typeof timeTags]?.test(scene.title));
}

export function readList(key: string): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(data) ? data.filter(item => typeof item === 'string') : [];
  } catch { return []; }
}

export function rememberScene(ids: string[], id: string) {
  return [id, ...ids.filter(item => item !== id)].slice(0, 40);
}
