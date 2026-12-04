// Harus sinkron dengan backend/core/severity.py
export const SEVERITY_CLASSES = [
  { id: 1, key: 'high_regrowth', label: 'Pertumbuhan Kembali Tinggi', short: 'Tumbuh Tinggi', range: '< -0.250', color: '#1a9850' },
  { id: 2, key: 'low_regrowth', label: 'Pertumbuhan Kembali Rendah', short: 'Tumbuh Rendah', range: '-0.250 – -0.100', color: '#91cf60' },
  { id: 3, key: 'unburned', label: 'Tidak Terbakar', short: 'Tidak Terbakar', range: '-0.100 – 0.100', color: '#d9ef8b' },
  { id: 4, key: 'low', label: 'Keparahan Rendah', short: 'Rendah', range: '0.100 – 0.270', color: '#fee08b' },
  { id: 5, key: 'moderate_low', label: 'Keparahan Sedang-Rendah', short: 'Sedang-Rendah', range: '0.270 – 0.440', color: '#fdae61' },
  { id: 6, key: 'moderate_high', label: 'Keparahan Sedang-Tinggi', short: 'Sedang-Tinggi', range: '0.440 – 0.660', color: '#f46d43' },
  { id: 7, key: 'high', label: 'Keparahan Tinggi', short: 'Tinggi', range: '≥ 0.660', color: '#a50026' },
];

export const SEVERITY_LABEL_BY_KEY = Object.fromEntries(SEVERITY_CLASSES.map((c) => [c.key, c.label]));
export const SEVERITY_SHORT_BY_KEY = Object.fromEntries(SEVERITY_CLASSES.map((c) => [c.key, c.short]));

export const DNBR_GRADIENT = ['#1a9850', '#91cf60', '#d9ef8b', '#ffffbf', '#fee08b', '#fdae61', '#f46d43', '#d73027', '#a50026'];

export const INDONESIA_CENTER = [-2.5, 118];
export const INDONESIA_BOUNDS = [
  [-11.5, 94.0],
  [6.5, 141.5],
];

// Preset lokasi kejadian Karhutla Indonesia untuk eksplorasi cepat
export const FIRE_PRESETS = [
  {
    id: 'oki-2019',
    label: 'Ogan Komering Ilir, Sumsel (2019)',
    name: 'Karhutla OKI, Sumatera Selatan (2019)',
    min_lat: '-3.50',
    min_lon: '105.20',
    max_lat: '-3.20',
    max_lon: '105.60',
    pre_fire_start: '2019-06-01',
    pre_fire_end: '2019-07-31',
    post_fire_start: '2019-10-15',
    post_fire_end: '2019-11-30',
  },
  {
    id: 'sebangau-2019',
    label: 'Sebangau / Palangkaraya, Kalteng (2019)',
    name: 'Karhutla Sebangau, Kalimantan Tengah (2019)',
    min_lat: '-2.55',
    min_lon: '113.80',
    max_lat: '-2.20',
    max_lon: '114.20',
    pre_fire_start: '2019-05-15',
    pre_fire_end: '2019-07-15',
    post_fire_start: '2019-10-15',
    post_fire_end: '2019-12-01',
  },
  {
    id: 'riau-2019',
    label: 'Pelalawan / Gambut Riau (2019)',
    name: 'Karhutla Gambut Pelalawan, Riau (2019)',
    min_lat: '0.15',
    min_lon: '101.95',
    max_lat: '0.45',
    max_lon: '102.30',
    pre_fire_start: '2019-05-01',
    pre_fire_end: '2019-06-30',
    post_fire_start: '2019-10-01',
    post_fire_end: '2019-11-30',
  },
  {
    id: 'bromo-2023',
    label: 'Savana Gunung Bromo, Jatim (2023)',
    name: 'Kebakaran Savana Bromo, Jawa Timur (2023)',
    min_lat: '-8.02',
    min_lon: '112.90',
    max_lat: '-7.88',
    max_lon: '113.05',
    pre_fire_start: '2023-07-15',
    pre_fire_end: '2023-08-31',
    post_fire_start: '2023-09-20',
    post_fire_end: '2023-10-25',
  },
  {
    id: 'rawaaopa-2019',
    label: 'TN Rawa Aopa Watumohai, Sultra (2019)',
    name: 'Karhutla Rawa Aopa, Sulawesi Tenggara (2019)',
    min_lat: '-4.60',
    min_lon: '121.90',
    max_lat: '-4.35',
    max_lon: '122.20',
    pre_fire_start: '2019-06-01',
    pre_fire_end: '2019-07-31',
    post_fire_start: '2019-10-15',
    post_fire_end: '2019-11-30',
  },
];

// Contoh default: Karhutla Ogan Komering Ilir, Sumatera Selatan (2019)
export const DEFAULT_FORM = {
  name: FIRE_PRESETS[0].name,
  min_lat: FIRE_PRESETS[0].min_lat,
  min_lon: FIRE_PRESETS[0].min_lon,
  max_lat: FIRE_PRESETS[0].max_lat,
  max_lon: FIRE_PRESETS[0].max_lon,
  pre_fire_start: FIRE_PRESETS[0].pre_fire_start,
  pre_fire_end: FIRE_PRESETS[0].pre_fire_end,
  post_fire_start: FIRE_PRESETS[0].post_fire_start,
  post_fire_end: FIRE_PRESETS[0].post_fire_end,
  max_cloud_percentage: '60',
  demo_mode: false,
};

export const formatHa = (v) =>
  `${Number(v ?? 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })} ha`;
