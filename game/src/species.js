// The fish that live in the lake. Each species carries its own palette for
// the painted body, a size range, how hard it fights on the line, and how
// the day's luck tilts toward it as the light changes.

export const SPECIES = [
  {
    id: 'perch', name: 'Ember Perch', rarity: 'Common',
    body: '#c96f3b', belly: '#f2c48d', fin: '#8f4520', stripe: '#7a3a1c',
    minKg: 0.2, maxKg: 1.1, basePoints: 60, strength: 0.55, speed: 0.8,
    weight: 34, blurb: 'Bold at first light, gone by breakfast.',
  },
  {
    id: 'trout', name: 'Mist Trout', rarity: 'Common',
    body: '#7d9b8a', belly: '#e8ecd9', fin: '#4e6b5c', stripe: '#c98a9b',
    minKg: 0.4, maxKg: 2.2, basePoints: 110, strength: 0.85, speed: 1.1,
    weight: 26, blurb: 'Runs for the deep channel when hooked.',
  },
  {
    id: 'bream', name: 'Amber Bream', rarity: 'Uncommon',
    body: '#b98a3e', belly: '#eed9a4', fin: '#7d5a24', stripe: '#8a6528',
    minKg: 0.8, maxKg: 3.4, basePoints: 170, strength: 1.0, speed: 0.7,
    weight: 16, blurb: 'Slow, heavy, and stubborn as a wet log.',
  },
  {
    id: 'koi', name: 'Paper Koi', rarity: 'Rare',
    body: '#e8e2d4', belly: '#ffffff', fin: '#d96f4e', stripe: '#c94f36',
    minKg: 0.9, maxKg: 4.2, basePoints: 320, strength: 1.25, speed: 1.3,
    weight: 9, blurb: 'Somebody’s pond escapee, thriving anyway.',
  },
  {
    id: 'pike', name: 'Reed Pike', rarity: 'Rare',
    body: '#5d7350', belly: '#d9ddba', fin: '#3c4c33', stripe: '#e3e6c8',
    minKg: 1.6, maxKg: 6.5, basePoints: 460, strength: 1.6, speed: 1.5,
    weight: 6, blurb: 'An ambush with fins. Mind the teeth.',
  },
  {
    id: 'golden', name: 'Sunscale', rarity: 'Legendary',
    body: '#e9b93c', belly: '#fff3c4', fin: '#c98a1e', stripe: '#fff8dc',
    minKg: 1.2, maxKg: 5.0, basePoints: 1000, strength: 1.9, speed: 1.7,
    weight: 2, blurb: 'The one the dock stories are about.',
  },
];

export const RARITY_COLORS = {
  Common: '#b9c8c2',
  Uncommon: '#9fd08a',
  Rare: '#7ec3e8',
  Legendary: '#ffd95e',
};

// Pick the fish that takes the bait. `luck` (0..1) grows as casts are spent
// and combos build, quietly shifting weight toward the rare end of the list.
export function rollSpecies(rng, luck) {
  const pairs = SPECIES.map((s, i) => {
    const boost = 1 + luck * i * 0.55;
    return [s, s.weight * boost];
  });
  return rng.weighted(pairs);
}

// Roll an individual: weight skews small, points scale with size.
export function rollCatch(rng, species) {
  const t = Math.pow(rng.next(), 1.6);
  const kg = species.minKg + (species.maxKg - species.minKg) * t;
  const points = Math.round(species.basePoints * (0.7 + kg / species.maxKg));
  return { species, kg, points, sizeT: t };
}
