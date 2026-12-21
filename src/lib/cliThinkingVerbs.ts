/**
 * Whimsical Claude Code-style spinner verbs used during AI model thinking/reasoning phases.
 */

export const THINKING_VERBS_BY_CATEGORY = {
  thinkingAndBuilding: [
    'Cogitating',
    'Contemplating',
    'Deliberating',
    'Pondering',
    'Ruminating',
    'Musing',
    'Inferring',
    'Deciphering',
    'Crystallizing',
    'Synthesizing',
    'Architecting',
    'Bootstrapping',
    'Clauding',
  ],
  chaoticAndWhimsical: [
    'Hullaballooing',
    'Flibbertigibbeting',
    'Razzmatazzing',
    'Shenaniganing',
    'Whatchamacalliting',
    'Discombobulating',
    'Boondoggling',
    'Tomfoolering',
    'Topsy-turvying',
    'Wibbling',
    'Bloviating',
  ],
  kitchenMotionAndMisc: [
    'Sautéing',
    'Simmering',
    'Caramelizing',
    'Whisking',
    'Tempering',
    'Spelunking',
    'Skedaddling',
    'Sock-hopping',
    'Shimmying',
    'Wrangling',
    'Unfurling',
    'Zesting',
    'Zigzagging',
  ],
} as const;

export const ALL_THINKING_VERBS: readonly string[] = [
  ...THINKING_VERBS_BY_CATEGORY.thinkingAndBuilding,
  ...THINKING_VERBS_BY_CATEGORY.chaoticAndWhimsical,
  ...THINKING_VERBS_BY_CATEGORY.kitchenMotionAndMisc,
];

export function getRandomThinkingVerb(exclude?: string): string {
  const pool = exclude ? ALL_THINKING_VERBS.filter(v => v !== exclude) : ALL_THINKING_VERBS;
  if (pool.length === 0) return 'Cogitating';
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}
