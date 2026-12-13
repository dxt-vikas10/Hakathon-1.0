/**
 * Initial Delhi NCR schematic station seeds matching swapnexus-motion/src/services/network.ts.
 */
export const SEED_STATIONS = [
  { id: 'S01', name: 'Connaught Place', zone: 'Central', x: 51, y: 43, charged: 22, capacity: 40, demand: 15, queue: 3, online: true },
  { id: 'S02', name: 'Karol Bagh', zone: 'West', x: 32, y: 28, charged: 8, capacity: 32, demand: 16, queue: 7, online: true },
  { id: 'S03', name: 'Dwarka', zone: 'West', x: 13, y: 69, charged: 31, capacity: 40, demand: 13, queue: 2, online: true },
  { id: 'S04', name: 'Saket', zone: 'South', x: 53, y: 80, charged: 19, capacity: 36, demand: 14, queue: 4, online: true },
  { id: 'S05', name: 'Laxmi Nagar', zone: 'East', x: 75, y: 34, charged: 6, capacity: 30, demand: 18, queue: 9, online: true },
  { id: 'S06', name: 'Noida Sector 18', zone: 'East', x: 84, y: 70, charged: 25, capacity: 40, demand: 12, queue: 2, online: true },
  { id: 'S07', name: 'Rohini', zone: 'North', x: 18, y: 12, charged: 26, capacity: 36, demand: 10, queue: 1, online: true },
  { id: 'S08', name: 'Shahdara', zone: 'North', x: 87, y: 12, charged: 15, capacity: 32, demand: 12, queue: 3, online: true },
  { id: 'S09', name: 'AIIMS', zone: 'South', x: 39, y: 62, charged: 12, capacity: 32, demand: 14, queue: 5, online: true },
  { id: 'S10', name: 'Mayur Vihar', zone: 'East', x: 69, y: 56, charged: 21, capacity: 36, demand: 11, queue: 2, online: true }
];

/**
 * Schematic link pairs referencing indices in SEED_STATIONS, matching App.tsx.
 */
export const NETWORK_LINKS = [
  ['S01', 'S02'],
  ['S01', 'S05'],
  ['S01', 'S09'],
  ['S02', 'S03'],
  ['S02', 'S07'],
  ['S03', 'S09'],
  ['S04', 'S09'],
  ['S04', 'S10'],
  ['S05', 'S08'],
  ['S05', 'S10'],
  ['S06', 'S10'],
  ['S07', 'S08']
];
