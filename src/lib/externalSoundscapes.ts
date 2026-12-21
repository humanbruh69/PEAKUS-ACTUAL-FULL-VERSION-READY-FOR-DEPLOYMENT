export type SoundscapeCategory = 'all' | 'focus' | 'nature' | 'cozy';

export interface ExternalSoundscape {
  id: string;
  peakusName: string;
  description: string;
  originalTitle: string;
  category: Exclude<SoundscapeCategory, 'all'>;
  url: string;
}

export const MYNOISE_CREDIT = {
  provider: 'myNoise.net',
  creator: 'Dr. Ir. Stéphane Pigeon',
  homeUrl: 'https://mynoise.net/',
  note: 'Interactive multi-band generators hosted externally on myNoise.net.',
} as const;

export const EXTERNAL_SOUNDSCAPES: readonly ExternalSoundscape[] = [
  {
    id: 'our-server',
    peakusName: 'Our Server',
    description: 'This is literally where your information are stored and Peakus is running from here',
    originalTitle: 'Data Center',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/dataCenterNoiseGenerator.php',
  },
  {
    id: 'midnight-study-rain',
    peakusName: 'Midnight Study Rain',
    description: 'Sculptable downpour with speech-masking rain spectrum',
    originalTitle: 'Rain Noise Generator',
    category: 'nature',
    url: 'https://mynoise.net/NoiseMachines/rainNoiseGenerator.php',
  },
  {
    id: 'distant-rolling-storm',
    peakusName: 'Distant Rolling Storm',
    description: 'Low rolling thunderclaps layered over heavy rainclouds',
    originalTitle: 'Thunder & Rain',
    category: 'nature',
    url: 'https://mynoise.net/NoiseMachines/thunderNoiseGenerator.php',
  },
  {
    id: 'old-world-library',
    peakusName: 'Old World Library',
    description: 'Hushed wooden reading hall, soft footsteps & turning pages',
    originalTitle: 'Medieval Library',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/customMedievalLibrary.php',
  },
  {
    id: 'gamma-40hz-lock',
    peakusName: '40Hz Gamma Lock',
    description: 'Crisp binaural focus drones calibrated for deep cognition',
    originalTitle: '40Hz Brainwave Generator',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/forty40HzBrainwaveGenerator.php',
  },
  {
    id: 'binaural-deep-dive',
    peakusName: 'Binaural Deep Dive',
    description: 'Pure sine wave harmonics tuned for alpha & theta flow states',
    originalTitle: 'Binaural Brainwaves',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/binauralBrainwaveGenerator.php',
  },
  {
    id: 'spectrum-shield',
    peakusName: 'Spectrum Shield',
    description: '10-band white, pink & brown noise faders for distraction blocking',
    originalTitle: 'White Noise Generator',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/whiteNoiseGenerator.php',
  },
  {
    id: 'night-train-cabin',
    peakusName: 'Night Train Cabin',
    description: 'Steady low-frequency cabin rumble for tunnel-vision studying',
    originalTitle: 'Cabin Noise',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/cabinNoiseGenerator.php',
  },
  {
    id: 'turbo-desk-fan',
    peakusName: 'Turbo Desk Fan',
    description: 'Smooth rhythmic airflow that drowns out noisy roommates',
    originalTitle: 'Fan Noise',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/fanNoiseGenerator.php',
  },
  {
    id: 'analog-chronometer',
    peakusName: 'Analog Chronometer',
    description: 'Crisp mechanical clock ticks to anchor your Pomodoro pace',
    originalTitle: 'Clock Tick-Tock',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/clockTickTockNoiseGenerator.php',
  },
  {
    id: 'deep-ambient-drift',
    peakusName: 'Deep Ambient Drift',
    description: 'Weightless harmonic pads built for long late-night sessions',
    originalTitle: 'Deep Relaxing Ambient',
    category: 'focus',
    url: 'https://mynoise.net/NoiseMachines/deepRelaxingAmbientSoundscapeGenerator.php',
  },
  {
    id: 'dusty-study-vinyl',
    peakusName: 'Dusty Study Vinyl',
    description: 'Warm lo-fi vinyl crackle & nostalgic analog studio static',
    originalTitle: 'Dusty Scratched Vinyl',
    category: 'cozy',
    url: 'https://mynoise.net/NoiseMachines/dustyScratchedVinylNoiseGenerator.php',
  },
  {
    id: 'espresso-corner',
    peakusName: 'Espresso Corner',
    description: 'Warm cafe chatter, ceramic clinks & gentle espresso hum',
    originalTitle: 'Cafe Restaurant',
    category: 'cozy',
    url: 'https://mynoise.net/NoiseMachines/cafeRestaurantNoiseGenerator.php',
  },
  {
    id: 'hearthside-cabin',
    peakusName: 'Hearthside Cabin',
    description: 'Crackling timber hearth & steady late-night cabin warmth',
    originalTitle: 'Fire Noise Ambience',
    category: 'cozy',
    url: 'https://mynoise.net/NoiseMachines/fireNoiseGenerator.php',
  },
  {
    id: 'rain-streaked-glass',
    peakusName: 'Rain-Streaked Glass',
    description: 'Soft pattering raindrops against a quiet study window',
    originalTitle: 'Rain on a Window',
    category: 'nature',
    url: 'https://mynoise.net/NoiseMachines/customRainOnWindow.php',
  },
  {
    id: 'moss-and-canopy',
    peakusName: 'Moss & Canopy',
    description: 'Wind drifting through deep forest leaves & woodland air',
    originalTitle: 'Enchanted Forest',
    category: 'nature',
    url: 'https://mynoise.net/NoiseMachines/enchantedForestSoundscapeGenerator.php',
  },
];

export function filterExternalSoundscapes(
  category: SoundscapeCategory,
  list: readonly ExternalSoundscape[] = EXTERNAL_SOUNDSCAPES
): ExternalSoundscape[] {
  if (category === 'all') return [...list];
  return list.filter(item => item.category === category);
}
