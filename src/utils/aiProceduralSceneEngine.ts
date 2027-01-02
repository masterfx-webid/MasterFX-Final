/**
 * Procedural 8-Layer Non-Chart Scene Engine for MasterFX AI Chart Canvas.
 *
 * When the user asks the AI to draw anything unrelated to trading charts
 * (e.g. Rumah Joglo, mountains, sunset lake, forest, temple, city skyline,
 * beach, vehicle, fantasy landscape, logo, etc.), this engine renders a crisp,
 * zoom/pan-aware procedural artwork right onto the chart's 2D Canvas implementing
 * all 8 classic computer-graphics layers in pure TypeScript (zero photos / external assets):
 *
 *  1. Procedural Geometry   – parametric fBm terrain ridges, curved Nusantara/Joglo roofs,
 *                             domes, pitched roofs, columns, arches, foliage canopies, water banks.
 *  2. Shadow Mapping        – directional sun shadow projection skewed from sun elevation/azimuth
 *                             plus soft contact ambient occlusion (AO) under bases & eaves.
 *  3. Procedural Texture    – tileable offscreen pixel-computed textures (wood, terracotta, stone,
 *                             brick, plaster, grass, water, bark, mountain rock, clouds).
 *  4. Normal Mapping        – finite-difference / Sobel height-field normals dotted against sun light
 *                             vector L + Blinn-Phong specular glint + hemisphere ambient fill.
 *  5. Weathering            – seeded noise-masked moss near damp bases/roofs, vertical rain/grime
 *                             streaks, mottled color variation, and worn ridge highlights.
 *  6. Instancing            – deterministic Mulberry32 stamping of hundreds/thousands of grass
 *                             blades, roof tile scallops, trees/pines/palms, rocks, flowers, birds,
 *                             stars, windows, lanterns, and drifting particles.
 *  7. Atmospheric Fog       – exponential squared aerial perspective fading distant ridges & props
 *                             toward horizon haze with drifting horizontal mist ribbons.
 *  8. Color Grading         – filmic LUT split-toning (warm highlights / cool shadows), S-curve
 *                             contrast, saturation balance, sun bloom + god-rays, vignette & subtle grain.
 */

export const PROCEDURAL_SCENE_TOOL_ID = 'ai_procedural_scene';

export type ProceduralMaterialKind =
  | 'wood'
  | 'terracotta'
  | 'stone'
  | 'brick'
  | 'plaster'
  | 'grass'
  | 'water'
  | 'bark'
  | 'rock'
  | 'foliage'
  | 'sand'
  | 'snow'
  | 'metal'
  | 'gold'
  | 'skin'
  | 'hair'
  | 'fabric'
  | 'silk'
  | 'glass'
  | 'flat';

export type ProceduralMood =
  | 'golden_hour'
  | 'daylight'
  | 'misty_morning'
  | 'sunset'
  | 'night'
  | 'vintage_film';

export type ProceduralInstanceKind =
  | 'grass'
  | 'trees'
  | 'pines'
  | 'palms'
  | 'bushes'
  | 'flowers'
  | 'rocks'
  | 'birds'
  | 'stars'
  | 'clouds'
  | 'particles'
  | 'lanterns';

export type ProceduralElementKind =
  | 'joglo'
  | 'house'
  | 'temple'
  | 'pagoda'
  | 'tower'
  | 'bridge'
  | 'boat'
  | 'rect'
  | 'polygon'
  | 'circle'
  | 'ellipse'
  | 'arch'
  | 'tree'
  | 'pine'
  | 'palm'
  | 'path';

export interface ProceduralSceneElement {
  kind: ProceduralElementKind;
  /** Normalized horizontal center/start [0..1] */
  x: number;
  /** Normalized vertical baseline [0..1] where 0 = bottom, 1 = top */
  y: number;
  /** Normalized width [0..1] */
  w?: number;
  /** Normalized height [0..1] */
  h?: number;
  /** Depth [0..1]: 0 = crisp foreground, 1 = far hazy horizon */
  depth?: number;
  material?: ProceduralMaterialKind;
  secondaryMaterial?: ProceduralMaterialKind;
  color?: string;
  secondaryColor?: string;
  weathering?: number; // 0..1
  normalStrength?: number; // 0..2.5
  castShadow?: boolean;
  label?: string;
  points?: Array<{ x: number; y: number }>;
  seed?: number;
  litWindows?: boolean;
}

export interface ProceduralTerrainRidge {
  /** Base height [0..1] */
  height: number;
  /** Noise amplitude [0..0.45] */
  amp: number;
  /** Noise frequency */
  freq: number;
  /** Depth [0..1] (higher = farther, more fog) */
  depth: number;
  color?: string;
  material?: ProceduralMaterialKind;
  snowLine?: number; // 0..1 relative to ridge peak
  ridgeStyle?: 'mountain' | 'hill' | 'dune' | 'cliff' | 'water_bank';
  seed?: number;
}

export interface ProceduralInstanceGroup {
  kind: ProceduralInstanceKind;
  count: number;
  /** Normalized horizontal range [0..1] */
  xMin?: number;
  xMax?: number;
  /** Normalized vertical baseline range [0..1] */
  yMin?: number;
  yMax?: number;
  depth?: number;
  scale?: number;
  color?: string;
  seed?: number;
}

export interface ProceduralSunSpec {
  /** Normalized horizontal position [0..1] */
  x: number;
  /** Normalized vertical position [0..1] */
  y: number;
  /** Sun elevation radians [0.12..1.3] controlling shadow length */
  elevation: number;
  /** Light color hex */
  color: string;
  /** Shadow intensity [0..0.75] */
  shadowStrength: number;
  /** Show sun/moon disc and glow */
  visible: boolean;
  /** Soft light shafts */
  godRays: boolean;
}

export interface ProceduralFogSpec {
  density: number; // 0..1.4
  color: string;
  ribbons: number; // 0..4 horizontal mist bands
}

export interface ProceduralGradeSpec {
  mood: ProceduralMood;
  contrast: number; // 0.85..1.35
  saturation: number; // 0.6..1.35
  warmth: number; // -0.25..0.35
  vignette: number; // 0..0.65
  bloom: number; // 0..0.65
  grain: number; // 0..0.08
}

export type ProceduralShapeKind =
  | 'polygon'
  | 'path'
  | 'curve'
  | 'rect'
  | 'round_rect'
  | 'ellipse'
  | 'circle'
  | 'arc'
  | 'line';

/**
 * General-purpose declarative shape rendered with all 8 procedural CGI layers.
 * Uses intuitive TOP-DOWN normalized coordinates: x=0 left..1 right, y=0 top..1 bottom.
 */
export interface ProceduralShapeSpec {
  kind: ProceduralShapeKind;
  color?: string;
  secondaryColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  fill?: boolean;
  material?: ProceduralMaterialKind;
  points?: Array<{ x: number; y: number }>;
  smooth?: boolean;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rx?: number;
  ry?: number;
  r?: number;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  rotation?: number; // degrees
  opacity?: number;
  depth?: number; // 0 = hero foreground, 1 = hazy background
  shadow?: boolean;
  weathering?: number; // 0..1
  normalStrength?: number; // 0..1.8
  label?: string;
}

export interface ProceduralSceneSpec {
  title: string;
  seed: number;
  mode?: 'landscape' | 'artwork';
  mood: ProceduralMood;
  skyTop: string;
  skyHorizon: string;
  groundColor: string;
  waterLevel?: number; // optional normalized height [0..0.45]
  sun: ProceduralSunSpec;
  fog: ProceduralFogSpec;
  grade: ProceduralGradeSpec;
  weathering: number; // global 0..1
  normalStrength: number; // global 0..2.2
  ridges: ProceduralTerrainRidge[];
  elements: ProceduralSceneElement[];
  shapes?: ProceduralShapeSpec[];
  instances: ProceduralInstanceGroup[];
  showPipelineBadge?: boolean;
}

// ---------- Deterministic PRNG & Value Noise ----------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function valueNoise2D(x: number, y: number, seed: number, periodX = 0, periodY = 0): number {
  let x0 = Math.floor(x);
  let y0 = Math.floor(y);
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  if (periodX > 0) {
    x0 = ((x0 % periodX) + periodX) % periodX;
    x1 = ((x1 % periodX) + periodX) % periodX;
  }
  if (periodY > 0) {
    y0 = ((y0 % periodY) + periodY) % periodY;
    y1 = ((y1 % periodY) + periodY) % periodY;
  }
  const v00 = hash2D(x0, y0, seed);
  const v10 = hash2D(x1, y0, seed);
  const v01 = hash2D(x0, y1, seed);
  const v11 = hash2D(x1, y1, seed);
  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

function fbm2D(x: number, y: number, seed: number, octaves = 4, tileable = false, basePeriod = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const p = tileable ? Math.max(2, Math.round(basePeriod * freq)) : 0;
    sum += valueNoise2D(x * freq, y * freq, seed + i * 97, p, p) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

function fbm1D(x: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, i * 17.3, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return norm > 0 ? sum / norm : 0;
}

// ---------- Color Helpers ----------

type RGB = [number, number, number];

function parseHexColor(hex: string | undefined, fallback: RGB = [128, 128, 128]): RGB {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6,8}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [
    Math.round(lerp(a[0], b[0], k)),
    Math.round(lerp(a[1], b[1], k)),
    Math.round(lerp(a[2], b[2], k)),
  ];
}

function rgbCss(rgb: RGB, alpha = 1): string {
  if (alpha >= 0.999) return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(alpha, 0, 1).toFixed(3)})`;
}

function blendWithFog(hexOrRgb: string | RGB, fogRgb: RGB, depth: number, fogDensity: number): RGB {
  const base = Array.isArray(hexOrRgb) ? hexOrRgb : parseHexColor(hexOrRgb);
  const f = 1 - Math.exp(-Math.pow(clamp(depth, 0, 1) * clamp(fogDensity, 0, 1.8), 1.55));
  return mixRgb(base, fogRgb, f);
}

// ---------- Mood Presets ----------

function getMoodDefaults(mood: ProceduralMood): {
  skyTop: string;
  skyHorizon: string;
  groundColor: string;
  fogColor: string;
  fogDensity: number;
  sun: ProceduralSunSpec;
  grade: ProceduralGradeSpec;
} {
  switch (mood) {
    case 'sunset':
      return {
        skyTop: '#2b224c',
        skyHorizon: '#f59e62',
        groundColor: '#3f5232',
        fogColor: '#e8a87c',
        fogDensity: 0.78,
        sun: { x: 0.76, y: 0.56, elevation: 0.34, color: '#ffcf86', shadowStrength: 0.56, visible: true, godRays: true },
        grade: { mood, contrast: 1.14, saturation: 1.18, warmth: 0.16, vignette: 0.34, bloom: 0.42, grain: 0.028 },
      };
    case 'misty_morning':
      return {
        skyTop: '#7fa4c4',
        skyHorizon: '#e9e4d8',
        groundColor: '#4c6642',
        fogColor: '#dfe4df',
        fogDensity: 0.96,
        sun: { x: 0.28, y: 0.72, elevation: 0.52, color: '#fff3d6', shadowStrength: 0.38, visible: true, godRays: true },
        grade: { mood, contrast: 1.04, saturation: 0.92, warmth: 0.05, vignette: 0.24, bloom: 0.36, grain: 0.022 },
      };
    case 'night':
      return {
        skyTop: '#0d152b',
        skyHorizon: '#243a5e',
        groundColor: '#1d2d29',
        fogColor: '#253958',
        fogDensity: 0.82,
        sun: { x: 0.78, y: 0.8, elevation: 0.65, color: '#d8e6ff', shadowStrength: 0.42, visible: true, godRays: false },
        grade: { mood, contrast: 1.16, saturation: 0.95, warmth: -0.14, vignette: 0.42, bloom: 0.32, grain: 0.032 },
      };
    case 'daylight':
      return {
        skyTop: '#3e80c8',
        skyHorizon: '#dceefa',
        groundColor: '#4f7339',
        fogColor: '#cde2f2',
        fogDensity: 0.62,
        sun: { x: 0.24, y: 0.84, elevation: 0.78, color: '#fff8e1', shadowStrength: 0.46, visible: true, godRays: false },
        grade: { mood, contrast: 1.08, saturation: 1.08, warmth: 0.03, vignette: 0.18, bloom: 0.22, grain: 0.016 },
      };
    case 'vintage_film':
      return {
        skyTop: '#6b7e91',
        skyHorizon: '#ebd7b5',
        groundColor: '#5c6642',
        fogColor: '#dfd1b8',
        fogDensity: 0.72,
        sun: { x: 0.22, y: 0.74, elevation: 0.46, color: '#ffe5b0', shadowStrength: 0.48, visible: true, godRays: true },
        grade: { mood, contrast: 1.06, saturation: 0.86, warmth: 0.12, vignette: 0.38, bloom: 0.28, grain: 0.042 },
      };
    case 'golden_hour':
    default:
      return {
        skyTop: '#4c79a9',
        skyHorizon: '#f4c890',
        groundColor: '#4a6835',
        fogColor: '#ecd0aa',
        fogDensity: 0.74,
        sun: { x: 0.79, y: 0.68, elevation: 0.42, color: '#ffe0a1', shadowStrength: 0.5, visible: true, godRays: true },
        grade: { mood: 'golden_hour', contrast: 1.11, saturation: 1.12, warmth: 0.12, vignette: 0.28, bloom: 0.38, grain: 0.022 },
      };
  }
}

// ---------- Material Base Colors & Procedural Height/Normal/Weathering Maps ----------

const MATERIAL_BASE_COLORS: Record<ProceduralMaterialKind, { main: RGB; alt: RGB; bump: number; spec: number; shine: number }> = {
  wood:       { main: [110, 68, 40],  alt: [68, 40, 22],   bump: 2.2, spec: 0.14, shine: 18 },
  terracotta: { main: [152, 68, 42],  alt: [96, 39, 24],   bump: 3.1, spec: 0.18, shine: 24 },
  stone:      { main: [132, 128, 120],alt: [86, 82, 76],   bump: 2.8, spec: 0.16, shine: 16 },
  brick:      { main: [148, 76, 54],  alt: [96, 52, 38],   bump: 2.9, spec: 0.12, shine: 14 },
  plaster:    { main: [216, 206, 186],alt: [176, 166, 146],bump: 1.5, spec: 0.08, shine: 12 },
  grass:      { main: [78, 118, 52],  alt: [48, 82, 32],   bump: 1.9, spec: 0.08, shine: 10 },
  water:      { main: [46, 108, 138], alt: [24, 64, 92],   bump: 2.4, spec: 0.62, shine: 42 },
  bark:       { main: [82, 58, 40],   alt: [48, 32, 22],   bump: 3.2, spec: 0.06, shine: 8 },
  rock:       { main: [108, 104, 98], alt: [66, 62, 58],   bump: 3.4, spec: 0.14, shine: 14 },
  foliage:    { main: [56, 104, 44],  alt: [30, 62, 24],   bump: 2.5, spec: 0.12, shine: 14 },
  sand:       { main: [212, 188, 142],alt: [168, 142, 100],bump: 1.3, spec: 0.1,  shine: 12 },
  snow:       { main: [236, 240, 246],alt: [194, 206, 224],bump: 1.2, spec: 0.34, shine: 28 },
  metal:      { main: [130, 138, 148],alt: [72, 78, 88],   bump: 1.6, spec: 0.65, shine: 46 },
  gold:       { main: [214, 168, 66], alt: [136, 94, 24],  bump: 1.8, spec: 0.72, shine: 52 },
  skin:       { main: [232, 182, 144],alt: [192, 138, 102],bump: 0.65,spec: 0.22, shine: 20 },
  hair:       { main: [218, 178, 88], alt: [162, 118, 42], bump: 1.9, spec: 0.42, shine: 28 },
  fabric:     { main: [34, 48, 76],   alt: [20, 30, 50],   bump: 1.35,spec: 0.08, shine: 12 },
  silk:       { main: [188, 32, 38],  alt: [122, 14, 20],  bump: 0.85,spec: 0.48, shine: 32 },
  glass:      { main: [182, 218, 244],alt: [120, 168, 208],bump: 0.4, spec: 0.82, shine: 60 },
  flat:       { main: [148, 163, 184],alt: [110, 126, 148],bump: 0.25,spec: 0.14, shine: 18 },
};

const materialTileCache = new Map<string, HTMLCanvasElement>();

/**
 * Generates a tileable procedural texture + Sobel normal-mapped lighting + weathering mottling
 * strictly computed from math/noise (zero image assets!).
 */
function getNormalLitMaterialTile(
  material: ProceduralMaterialKind,
  baseHex: string | undefined,
  sunVec: { x: number; y: number; z: number },
  sunColorHex: string,
  weathering: number,
  normalStrength: number,
  seed: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const sunBucket = `${Math.round(sunVec.x * 10)}_${Math.round(sunVec.y * 10)}`;
  const key = `${material}|${baseHex || ''}|${sunBucket}|${sunColorHex}|${Math.round(weathering * 10)}|${Math.round(normalStrength * 10)}|${seed & 255}`;
  const hit = materialTileCache.get(key);
  if (hit) return hit;

  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const spec = MATERIAL_BASE_COLORS[material] || MATERIAL_BASE_COLORS.stone;
  const mainRgb = baseHex ? parseHexColor(baseHex, spec.main) : spec.main;
  const altRgb = baseHex
    ? [Math.max(0, Math.round(mainRgb[0] * 0.58)), Math.max(0, Math.round(mainRgb[1] * 0.58)), Math.max(0, Math.round(mainRgb[2] * 0.58))] as RGB
    : spec.alt;
  const sunRgb = parseHexColor(sunColorHex, [255, 232, 185]);

  // Step 1: Procedural height field H(x,y) & albedo variation A(x,y)
  const heightField = new Float32Array(size * size);
  const albedoR = new Float32Array(size * size);
  const albedoG = new Float32Array(size * size);
  const albedoB = new Float32Array(size * size);

  const wAmt = clamp(weathering, 0, 1);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const nLow = fbm2D(u * 4, v * 4, seed, 3, true, 4);
      const nMid = fbm2D(u * 8, v * 8, seed + 41, 3, true, 8);
      const nHi = valueNoise2D(u * 24, v * 24, seed + 83, 24, 24);
      let h = nMid;
      let t = nLow;

      if (material === 'terracotta') {
        const rows = 8;
        const cols = 6;
        const ry = v * rows;
        const rIdx = Math.floor(ry);
        const rf = ry - rIdx;
        const rx = u * cols + (rIdx % 2 === 0 ? 0 : 0.5);
        const cf = rx - Math.floor(rx);
        const tileArch = Math.sin(cf * Math.PI);
        const overlap = rf > 0.86 ? (1 - rf) / 0.14 : 1;
        const tileNoise = hash2D(((Math.floor(rx) % cols) + cols) % cols, rIdx, seed + 19);
        h = clamp(tileArch * 0.65 * overlap + rf * 0.25 + nHi * 0.12, 0, 1);
        t = clamp(0.15 + tileNoise * 0.65 + (1 - overlap) * 0.3, 0, 1);
      } else if (material === 'wood' || material === 'bark') {
        const plankRows = material === 'wood' ? 5 : 1;
        const plankF = (v * plankRows) % 1;
        const seam = material === 'wood' && (plankF < 0.05 || plankF > 0.96) ? 0.15 : 1;
        const warp = Math.sin((u * Math.PI * 2) * (material === 'wood' ? 1 : 3) + nLow * 6.2);
        const grain = 0.5 + 0.5 * Math.sin(v * (material === 'wood' ? 38 : 16) + warp * 2.1 + nMid * 4);
        h = clamp((grain * 0.55 + nHi * 0.25) * seam, 0, 1);
        t = clamp(grain * 0.5 + nLow * 0.35 + (1 - seam) * 0.45, 0, 1);
      } else if (material === 'stone' || material === 'brick') {
        const rows = material === 'brick' ? 8 : 5;
        const cols = material === 'brick' ? 4 : 3;
        const ry = v * rows;
        const rIdx = Math.floor(ry);
        const rf = ry - rIdx;
        const rx = u * cols + (rIdx % 2 === 0 ? 0 : 0.5);
        const cf = rx - Math.floor(rx);
        const mortar = rf < 0.1 || cf < 0.07 ? 0.12 : 1;
        const blockTone = hash2D(((Math.floor(rx) % cols) + cols) % cols, rIdx, seed + 53);
        h = clamp((nMid * 0.5 + nHi * 0.28 + 0.22) * mortar, 0, 1);
        t = clamp(blockTone * 0.55 + nLow * 0.25 + (1 - mortar) * 0.4, 0, 1);
      } else if (material === 'water') {
        const w1 = Math.sin(u * Math.PI * 4 + v * Math.PI * 2 + nLow * 3);
        const w2 = Math.cos(u * Math.PI * 6 - v * Math.PI * 8 + nMid * 2.5);
        h = clamp(0.5 + 0.28 * w1 + 0.18 * w2 + 0.08 * (nHi - 0.5), 0, 1);
        t = clamp(0.35 + 0.35 * (w1 * 0.5 + 0.5) + 0.25 * nLow, 0, 1);
      } else if (material === 'grass' || material === 'foliage') {
        const blades = valueNoise2D(u * 28, v * 12, seed + 29, 28, 12);
        h = clamp(blades * 0.55 + nMid * 0.3 + nHi * 0.15, 0, 1);
        t = clamp(nLow * 0.55 + blades * 0.45, 0, 1);
      } else if (material === 'rock') {
        const strata = 0.5 + 0.5 * Math.sin(v * 20 + nLow * 5.4);
        h = clamp(strata * 0.45 + nMid * 0.4 + nHi * 0.15, 0, 1);
        t = clamp(strata * 0.4 + nLow * 0.5, 0, 1);
      } else if (material === 'plaster' || material === 'sand' || material === 'snow') {
        h = clamp(0.5 + (nMid - 0.5) * 0.5 + (nHi - 0.5) * 0.32, 0, 1);
        t = clamp(nLow * 0.65 + nHi * 0.25, 0, 1);
      } else if (material === 'skin') {
        const pores = valueNoise2D(u * 30, v * 30, seed + 61, 30, 30);
        h = clamp(0.5 + (nMid - 0.5) * 0.22 + (pores - 0.5) * 0.18, 0, 1);
        t = clamp(0.32 + (nLow - 0.5) * 0.3 + (pores - 0.5) * 0.12, 0, 1);
      } else if (material === 'hair') {
        const strands = Math.sin(u * Math.PI * 14 + nLow * 3.8 + v * 4.5);
        const fine = valueNoise2D(u * 38, v * 10, seed + 97, 38, 10);
        h = clamp(0.5 + strands * 0.28 + (fine - 0.5) * 0.26, 0, 1);
        t = clamp(0.45 + strands * 0.25 + (nMid - 0.5) * 0.3, 0, 1);
      } else if (material === 'fabric') {
        const weave = ((Math.floor(u * 32) + Math.floor(v * 32)) % 2 === 0 ? 0.12 : -0.12);
        const twill = Math.sin((u + v) * Math.PI * 24) * 0.08;
        h = clamp(0.5 + weave + twill + (nHi - 0.5) * 0.18, 0, 1);
        t = clamp(0.35 + (nLow - 0.5) * 0.24 + twill * 0.8, 0, 1);
      } else if (material === 'silk') {
        const sheen = Math.sin(v * Math.PI * 10 + nLow * 2.8) * 0.24;
        h = clamp(0.5 + sheen + (nHi - 0.5) * 0.08, 0, 1);
        t = clamp(0.4 + sheen * 0.9 + (nMid - 0.5) * 0.2, 0, 1);
      } else if (material === 'glass' || material === 'flat') {
        h = clamp(0.5 + (nLow - 0.5) * 0.1, 0, 1);
        t = clamp(0.25 + (nLow - 0.5) * 0.22, 0, 1);
      } else {
        // metal / gold brushed lines
        const brush = valueNoise2D(u * 4, v * 36, seed + 71, 4, 36);
        h = clamp(brush * 0.4 + nMid * 0.35 + 0.25, 0, 1);
        t = clamp(brush * 0.35 + nLow * 0.4, 0, 1);
      }

      heightField[idx] = h;
      let r = lerp(mainRgb[0], altRgb[0], t);
      let g = lerp(mainRgb[1], altRgb[1], t);
      let b = lerp(mainRgb[2], altRgb[2], t);

      // Step 2: Procedural Weathering (moss/grime for exterior materials; gentle tonal variation only for skin/hair/fabric/silk/glass)
      const isOrganicOrGarment =
        material === 'skin' ||
        material === 'hair' ||
        material === 'fabric' ||
        material === 'silk' ||
        material === 'glass' ||
        material === 'flat';
      if (wAmt > 0.02 && material !== 'water' && material !== 'snow' && material !== 'gold') {
        const mottleScale = isOrganicOrGarment ? 0.1 : 0.28;
        const mottle = (nLow - 0.5) * mottleScale * wAmt;
        r *= 1 + mottle;
        g *= 1 + mottle * 0.92;
        b *= 1 + mottle * 0.88;

        if (!isOrganicOrGarment) {
          // Vertical rain/damp streaks (architecture & terrain only)
          const streak = valueNoise2D(u * 14, v * 2.5, seed + 173, 14, 3);
          if (streak > 0.64) {
            const sFactor = ((streak - 0.64) / 0.36) * 0.32 * wAmt;
            r *= 1 - sFactor * 0.85;
            g *= 1 - sFactor * 0.72;
            b *= 1 - sFactor * 0.82;
          }

          // Moss & lichen patches (heavier on stone, terracotta, brick, bark, rock)
          if (material === 'stone' || material === 'terracotta' || material === 'brick' || material === 'bark' || material === 'rock' || material === 'wood') {
            const mossNoise = fbm2D(u * 5, v * 5, seed + 257, 3, true, 5);
            if (mossNoise > 0.58) {
              const mK = clamp(((mossNoise - 0.58) / 0.28) * 0.55 * wAmt, 0, 0.58);
              r = lerp(r, 64, mK);
              g = lerp(g, 96, mK);
              b = lerp(b, 42, mK);
            }
          }
        }
      }

      albedoR[idx] = clamp(r, 0, 255);
      albedoG[idx] = clamp(g, 0, 255);
      albedoB[idx] = clamp(b, 0, 255);
    }
  }

  // Step 3: Sobel normal mapping + Lambert diffuse + Blinn-Phong specular
  const img = ctx.createImageData(size, size);
  const out = img.data;
  const bumpScale = spec.bump * clamp(normalStrength, 0, 2.5);
  const lLen = Math.hypot(sunVec.x, sunVec.y, sunVec.z) || 1;
  const lx = sunVec.x / lLen;
  const ly = sunVec.y / lLen;
  const lz = sunVec.z / lLen;
  // Half-vector between L and view vector V=(0,0,1)
  const hxRaw = lx;
  const hyRaw = ly;
  const hzRaw = lz + 1;
  const hLen = Math.hypot(hxRaw, hyRaw, hzRaw) || 1;
  const hx = hxRaw / hLen;
  const hy = hyRaw / hLen;
  const hz = hzRaw / hLen;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = heightField[ym * size + xm];
      const tc = heightField[ym * size + x];
      const tr = heightField[ym * size + xp];
      const ml = heightField[y * size + xm];
      const mr = heightField[y * size + xp];
      const bl = heightField[yp * size + xm];
      const bc = heightField[yp * size + x];
      const br = heightField[yp * size + xp];

      const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * bumpScale * 0.25;
      const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * bumpScale * 0.25;
      const invN = 1 / Math.hypot(-gx, -gy, 1);
      const nx = -gx * invN;
      const ny = -gy * invN;
      const nz = invN;

      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
      const specTerm = Math.pow(ndoth, spec.shine) * spec.spec * (0.45 + 0.55 * clamp(normalStrength, 0, 2));
      const hemiAmbient = 0.44 + 0.14 * (-ny * 0.5 + 0.5);
      const idx = y * size + x;
      const o = idx * 4;

      const shadeR = hemiAmbient + ndotl * 0.62 * (sunRgb[0] / 255);
      const shadeG = hemiAmbient + ndotl * 0.62 * (sunRgb[1] / 255);
      const shadeB = hemiAmbient + ndotl * 0.62 * (sunRgb[2] / 255);

      out[o] = clamp(Math.round(albedoR[idx] * shadeR + specTerm * sunRgb[0]), 0, 255);
      out[o + 1] = clamp(Math.round(albedoG[idx] * shadeG + specTerm * sunRgb[1]), 0, 255);
      out[o + 2] = clamp(Math.round(albedoB[idx] * shadeB + specTerm * sunRgb[2]), 0, 255);
      out[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  if (materialTileCache.size > 48) {
    const firstKey = materialTileCache.keys().next().value;
    if (firstKey) materialTileCache.delete(firstKey);
  }
  materialTileCache.set(key, canvas);
  return canvas;
}

// ---------- Filmic Color Grading LUT ----------

function buildGradingLut(
  contrast: number,
  warmth: number,
  channel: 'r' | 'g' | 'b'
): Uint8Array {
  const lut = new Uint8Array(256);
  const c = clamp(contrast, 0.8, 1.4);
  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    // Filmic S-curve contrast around mid-gray
    const s = v * v * (3 - 2 * v);
    v = lerp(v, s, clamp((c - 0.92) * 1.4, 0, 0.72));
    v = (v - 0.5) * c + 0.5;
    // Split toning: warm golden highlights, cool cyan/slate shadows
    const hiMask = clamp((v - 0.45) * 1.8, 0, 1);
    const shMask = clamp((0.55 - v) * 1.8, 0, 1);
    if (channel === 'r') {
      v += warmth * 0.14 * hiMask - warmth * 0.08 * shMask;
    } else if (channel === 'g') {
      v += warmth * 0.05 * hiMask;
    } else {
      v -= warmth * 0.12 * hiMask - warmth * 0.12 * shMask;
    }
    lut[i] = clamp(Math.round(v * 255), 0, 255);
  }
  return lut;
}

// ---------- Subject Detection & Auto-Compiler for Non-Chart Scenes ----------

const LANDSCAPE_ARCHITECTURE_SUBJECT_RE =
  /\b(joglo|rumah|pendopo|gunung|bukit|pemandangan|lanskap|landscape|desa|sawah|pohon|hutan|pinus|kelapa|pantai|laut|ombak|danau|sungai|air\s*terjun|kota|gedung|menara|kastil|istana|candi|pura|masjid|gereja|pagoda|jembatan|perahu|kapal|taman|kebun|kafe|warung|kincir|mercusuar|piramida|gurun|salju|kutub|igloo|pemandangan\s+alam|tugu|monas)\b/i;

const NON_CHART_CREATIVE_SUBJECT_RE =
  /\b(joglo|rumah|pendopo|gunung|bukit|pemandangan|lanskap|landscape|desa|sawah|pohon|hutan|pinus|kelapa|pantai|laut|ombak|danau|sungai|air\s*terjun|matahari|senja|sunset|sunrise|fajar|malam|bulan|bintang|awan|pelangi|langit|kota|gedung|menara|kastil|istana|candi|pura|masjid|gereja|pagoda|jembatan|perahu|kapal|mobil|kereta|pesawat|motor|sepeda|kucing|anjing|burung|ikan|kuda|naga|bunga|taman|kebun|kafe|warung|kincir|mercusuar|piramida|gurun|salju|kutub|igloo|logo|ikon|icon|ilustrasi|sketsa|lukis\w*|potret|portrait|wajah|karakter|anime|kartun|robot|tokoh|orang|manusia|pahlawan|presiden|trump|biden|obama|jokowi|prabowo|messi|ronaldo|batman|spiderman|naruto|goku|pikachu|doraemon|pemandangan\s+alam|tugu|monas)\b/i;

export function isLandscapeArchitectureSubject(text: string | undefined | null): boolean {
  if (!text || typeof text !== 'string') return false;
  return LANDSCAPE_ARCHITECTURE_SUBJECT_RE.test(text);
}

export function isNonChartCreativeSubject(text: string | undefined | null): boolean {
  if (!text || typeof text !== 'string') return false;
  return NON_CHART_CREATIVE_SUBJECT_RE.test(text);
}

function detectMoodFromText(text: string): ProceduralMood {
  const s = (text || '').toLowerCase();
  if (/\b(malam|night|bulan|bintang|gelap|dusk|midnight|lampu\s+kota)\b/.test(s)) return 'night';
  if (/\b(senja|sunset|sore|magrib|jingga|oranye\s+langit)\b/.test(s)) return 'sunset';
  if (/\b(pagi\s+berkabut|kabut|mist|fog|embun|dingin|pegunungan)\b/.test(s)) return 'misty_morning';
  if (/\b(siang|cerah|day|terang|pantai|tropis)\b/.test(s)) return 'daylight';
  if (/\b(vintage|klasik|retro|jadul|lawas|film)\b/.test(s)) return 'vintage_film';
  return 'golden_hour';
}

export function buildProceduralSceneFromPrompt(
  promptText: string,
  overrideTitle?: string
): ProceduralSceneSpec {
  const lower = (promptText || '').toLowerCase();
  const mood = detectMoodFromText(lower);
  const md = getMoodDefaults(mood);
  const seed = hashString(promptText || 'masterfx_scene');

  const hasJoglo = /\b(joglo|pendopo|jawa|limasan|rumah\s+adat)\b/.test(lower);
  const hasHouse = !hasJoglo && /\b(rumah|villa|gubuk|kabin|pondok|kafe|warung|home|house)\b/.test(lower);
  const hasTemple = /\b(candi|pura|kuil|temple|keraton|istana)\b/.test(lower);
  const hasPagoda = /\b(pagoda|jepang|torii)\b/.test(lower);
  const hasCity = /\b(kota|gedung|skyline|pencakar|apartemen|tower|menara|monas|tugu)\b/.test(lower);
  const hasBeach = /\b(pantai|laut|ombak|kelapa|pulau|beach|ocean|sea)\b/.test(lower);
  const hasWater = hasBeach || /\b(danau|sungai|kolam|air\s*terjun|sawah|lake|river|water)\b/.test(lower);
  const hasMountain = /\b(gunung|pegunungan|bukit|lembah|merapi|semeru|bromo|mountain|hill)\b/.test(lower);
  const hasForest = /\b(hutan|pinus|cemara|rimba|forest|pine)\b/.test(lower);
  const hasBridge = /\b(jembatan|bridge)\b/.test(lower);
  const hasBoat = /\b(perahu|kapal|sampan|boat|ship)\b/.test(lower);
  const hasDesert = /\b(gurun|padang\s+pasir|piramida|desert|pyramid)\b/.test(lower);
  const isNight = mood === 'night';

  const title = (overrideTitle || '').trim() ||
    (hasJoglo ? 'Rumah Joglo' : hasTemple ? 'Candi Nusantara' : hasPagoda ? 'Pagoda' : hasCity ? 'Cakrawala Kota' : hasBeach ? 'Pantai Tropis' : hasMountain ? 'Lanskap Pegunungan' : hasHouse ? 'Rumah & Taman' : hasDesert ? 'Gurun Senja' : 'Pemandangan Alam');

  const ridges: ProceduralTerrainRidge[] = [];
  const elements: ProceduralSceneElement[] = [];
  const instances: ProceduralInstanceGroup[] = [];

  if (hasDesert) {
    ridges.push(
      { height: 0.44, amp: 0.14, freq: 2.1, depth: 0.85, color: '#d4a36a', material: 'sand', ridgeStyle: 'dune', seed: seed + 11 },
      { height: 0.34, amp: 0.12, freq: 2.8, depth: 0.52, color: '#c48f54', material: 'sand', ridgeStyle: 'dune', seed: seed + 23 },
      { height: 0.24, amp: 0.06, freq: 3.6, depth: 0.18, color: '#b57f44', material: 'sand', ridgeStyle: 'dune', seed: seed + 37 }
    );
    elements.push(
      { kind: 'temple', x: 0.36, y: 0.34, w: 0.28, h: 0.3, depth: 0.45, material: 'stone', color: '#c9a66b', weathering: 0.55, castShadow: true },
      { kind: 'temple', x: 0.62, y: 0.32, w: 0.2, h: 0.21, depth: 0.52, material: 'stone', color: '#bfa069', weathering: 0.6, castShadow: true }
    );
    instances.push(
      { kind: 'rocks', count: 55, xMin: 0.02, xMax: 0.98, yMin: 0.04, yMax: 0.26, depth: 0.12, scale: 0.9, seed: seed + 51 },
      { kind: 'birds', count: 8, xMin: 0.1, xMax: 0.85, yMin: 0.65, yMax: 0.9, depth: 0.72, scale: 0.9, seed: seed + 61 }
    );
  } else {
    // Terrain ridges (far -> near) for rich aerial perspective
    ridges.push({
      height: hasMountain ? 0.62 : 0.48,
      amp: hasMountain ? 0.24 : hasBeach ? 0.08 : 0.15,
      freq: hasMountain ? 2.4 : 1.9,
      depth: 0.88,
      color: isNight ? '#1e2f4f' : '#4a6274',
      material: 'rock',
      snowLine: hasMountain ? 0.76 : 1.2,
      ridgeStyle: hasMountain ? 'mountain' : 'hill',
      seed: seed + 13,
    });
    if (!hasBeach) {
      ridges.push({
        height: hasMountain ? 0.46 : 0.38,
        amp: hasMountain ? 0.16 : 0.11,
        freq: 3.1,
        depth: 0.62,
        color: isNight ? '#1f3638' : '#3d5d46',
        material: 'foliage',
        ridgeStyle: hasMountain ? 'mountain' : 'hill',
        seed: seed + 29,
      });
    }
    ridges.push({
      height: hasWater ? 0.22 : 0.26,
      amp: 0.055,
      freq: 2.6,
      depth: 0.22,
      color: hasBeach ? '#d8bd8a' : md.groundColor,
      material: hasBeach ? 'sand' : 'grass',
      ridgeStyle: hasWater ? 'water_bank' : 'hill',
      seed: seed + 47,
    });
  }

  // Hero architecture / focal structure
  if (hasJoglo) {
    elements.push(
      { kind: 'path', x: 0.5, y: 0.22, w: 0.14, h: 0.22, depth: 0.12, material: 'stone', color: '#a89a84', weathering: 0.65 },
      { kind: 'joglo', x: 0.5, y: 0.25, w: 0.46, h: 0.44, depth: 0.16, material: 'terracotta', secondaryMaterial: 'wood', color: '#9c4228', secondaryColor: '#5c361e', weathering: 0.62, castShadow: true, litWindows: isNight || mood === 'sunset' || mood === 'golden_hour' }
    );
    instances.push(
      { kind: 'trees', count: 6, xMin: 0.04, xMax: 0.23, yMin: 0.21, yMax: 0.28, depth: 0.24, scale: 1.05, seed: seed + 71 },
      { kind: 'trees', count: 6, xMin: 0.77, xMax: 0.96, yMin: 0.21, yMax: 0.28, depth: 0.22, scale: 1.0, seed: seed + 79 },
      { kind: 'palms', count: 3, xMin: 0.07, xMax: 0.92, yMin: 0.23, yMax: 0.3, depth: 0.36, scale: 0.9, seed: seed + 89 }
    );
  } else if (hasTemple) {
    elements.push(
      { kind: 'temple', x: 0.5, y: 0.25, w: 0.34, h: 0.48, depth: 0.18, material: 'stone', color: '#78726a', weathering: 0.78, castShadow: true, litWindows: isNight }
    );
    instances.push(
      { kind: 'trees', count: 10, xMin: 0.03, xMax: 0.3, yMin: 0.21, yMax: 0.32, depth: 0.28, scale: 0.95, seed: seed + 71 },
      { kind: 'trees', count: 10, xMin: 0.7, xMax: 0.97, yMin: 0.21, yMax: 0.32, depth: 0.28, scale: 0.95, seed: seed + 83 }
    );
  } else if (hasPagoda) {
    elements.push(
      { kind: 'pagoda', x: 0.52, y: 0.26, w: 0.26, h: 0.52, depth: 0.2, material: 'terracotta', secondaryMaterial: 'wood', color: '#8f2d26', secondaryColor: '#3f281c', weathering: 0.48, castShadow: true, litWindows: true }
    );
    instances.push(
      { kind: 'pines', count: 12, xMin: 0.04, xMax: 0.34, yMin: 0.22, yMax: 0.34, depth: 0.32, scale: 0.95, seed: seed + 73 },
      { kind: 'pines', count: 12, xMin: 0.68, xMax: 0.96, yMin: 0.22, yMax: 0.34, depth: 0.3, scale: 0.95, seed: seed + 85 }
    );
  } else if (hasCity) {
    const cityRng = mulberry32(seed + 111);
    for (let i = 0; i < 11; i++) {
      const bx = 0.08 + i * 0.084 + (cityRng() - 0.5) * 0.025;
      const bh = 0.16 + cityRng() * 0.38;
      const bw = 0.055 + cityRng() * 0.032;
      const bd = 0.22 + (1 - Math.abs(i - 5) / 6) * 0.24;
      elements.push({
        kind: i % 4 === 0 ? 'tower' : 'rect',
        x: bx,
        y: 0.24,
        w: bw,
        h: bh,
        depth: bd,
        material: i % 2 === 0 ? 'metal' : 'stone',
        color: isNight ? '#263248' : i % 2 === 0 ? '#5c6b7c' : '#737982',
        weathering: 0.35,
        castShadow: true,
        litWindows: true,
        seed: seed + 200 + i * 17,
      });
    }
  } else if (hasHouse) {
    elements.push(
      { kind: 'path', x: 0.5, y: 0.22, w: 0.12, h: 0.2, depth: 0.1, material: 'stone', color: '#a89f8d', weathering: 0.55 },
      { kind: 'house', x: 0.5, y: 0.25, w: 0.34, h: 0.34, depth: 0.16, material: 'terracotta', secondaryMaterial: 'plaster', color: '#b45334', secondaryColor: '#e3d6be', weathering: 0.52, castShadow: true, litWindows: isNight || mood === 'sunset' || mood === 'golden_hour' }
    );
    instances.push(
      { kind: 'trees', count: 5, xMin: 0.05, xMax: 0.28, yMin: 0.22, yMax: 0.3, depth: 0.26, scale: 1.0, seed: seed + 71 },
      { kind: 'trees', count: 5, xMin: 0.72, xMax: 0.95, yMin: 0.22, yMax: 0.3, depth: 0.24, scale: 1.0, seed: seed + 79 }
    );
  } else if (hasForest) {
    instances.push(
      { kind: 'pines', count: 28, xMin: 0.02, xMax: 0.98, yMin: 0.26, yMax: 0.42, depth: 0.48, scale: 0.78, seed: seed + 101 },
      { kind: 'pines', count: 16, xMin: 0.02, xMax: 0.98, yMin: 0.18, yMax: 0.3, depth: 0.2, scale: 1.15, seed: seed + 107 }
    );
  } else if (hasBeach) {
    instances.push(
      { kind: 'palms', count: 5, xMin: 0.05, xMax: 0.3, yMin: 0.2, yMax: 0.32, depth: 0.2, scale: 1.25, seed: seed + 109 },
      { kind: 'palms', count: 4, xMin: 0.74, xMax: 0.96, yMin: 0.2, yMax: 0.3, depth: 0.24, scale: 1.1, seed: seed + 113 }
    );
  } else if (!hasDesert) {
    // Classic lush mountain landscape
    instances.push(
      { kind: 'pines', count: 22, xMin: 0.03, xMax: 0.97, yMin: 0.27, yMax: 0.38, depth: 0.46, scale: 0.75, seed: seed + 127 },
      { kind: 'trees', count: 8, xMin: 0.03, xMax: 0.25, yMin: 0.19, yMax: 0.28, depth: 0.2, scale: 1.0, seed: seed + 131 },
      { kind: 'trees', count: 8, xMin: 0.75, xMax: 0.97, yMin: 0.19, yMax: 0.28, depth: 0.2, scale: 1.0, seed: seed + 137 }
    );
  }

  if (hasBridge) {
    elements.push({
      kind: 'bridge', x: 0.5, y: 0.23, w: 0.44, h: 0.12, depth: 0.24, material: 'stone', color: '#8f877b', weathering: 0.65, castShadow: true,
    });
  }
  if (hasBoat || hasBeach) {
    elements.push({
      kind: 'boat', x: hasBeach ? 0.64 : 0.34, y: 0.17, w: 0.13, h: 0.11, depth: 0.34, material: 'wood', color: '#6b4226', weathering: 0.45,
    });
  }

  // Dense foreground instancing (grass, bushes, rocks, wildflowers, birds, clouds, stars, particles)
  if (!hasDesert && !hasCity) {
    instances.push(
      { kind: 'bushes', count: 18, xMin: 0.01, xMax: 0.99, yMin: 0.16, yMax: 0.27, depth: 0.14, scale: 0.95, seed: seed + 149 },
      { kind: 'grass', count: 1100, xMin: 0, xMax: 1, yMin: 0.0, yMax: 0.24, depth: 0.06, scale: 1.0, seed: seed + 157 },
      { kind: 'flowers', count: 110, xMin: 0.02, xMax: 0.98, yMin: 0.02, yMax: 0.2, depth: 0.05, scale: 1.0, seed: seed + 163 },
      { kind: 'rocks', count: 65, xMin: 0.01, xMax: 0.99, yMin: 0.02, yMax: 0.23, depth: 0.08, scale: 0.85, seed: seed + 167 }
    );
  }
  if (isNight) {
    instances.push(
      { kind: 'stars', count: 240, xMin: 0, xMax: 1, yMin: 0.48, yMax: 0.99, depth: 0.95, scale: 1.0, seed: seed + 179 },
      { kind: 'particles', count: 55, xMin: 0.04, xMax: 0.96, yMin: 0.08, yMax: 0.48, depth: 0.12, color: '#ffe58f', scale: 1.1, seed: seed + 181 }
    );
  } else {
    instances.push(
      { kind: 'clouds', count: 7, xMin: 0.06, xMax: 0.94, yMin: 0.64, yMax: 0.92, depth: 0.88, scale: 1.0, seed: seed + 191 },
      { kind: 'birds', count: 11, xMin: 0.08, xMax: 0.9, yMin: 0.56, yMax: 0.88, depth: 0.66, scale: 0.9, seed: seed + 193 },
      { kind: 'particles', count: 48, xMin: 0.02, xMax: 0.98, yMin: 0.1, yMax: 0.72, depth: 0.18, color: md.sun.color, scale: 0.85, seed: seed + 197 }
    );
  }

  return {
    title,
    seed,
    mood,
    skyTop: md.skyTop,
    skyHorizon: md.skyHorizon,
    groundColor: hasDesert ? '#b57f44' : md.groundColor,
    waterLevel: hasWater ? (hasBeach ? 0.28 : 0.21) : undefined,
    sun: md.sun,
    fog: {
      density: md.fogDensity,
      color: md.fogColor,
      ribbons: hasMountain ? 3 : 2,
    },
    grade: md.grade,
    weathering: hasTemple || hasJoglo ? 0.64 : 0.48,
    normalStrength: 1.25,
    ridges,
    elements,
    instances,
    showPipelineBadge: true,
  };
}

export function normalizeProceduralSceneSpec(
  raw: Record<string, any> | undefined | null,
  fallbackPrompt = ''
): ProceduralSceneSpec {
  const base = buildProceduralSceneFromPrompt(
    String(raw?.prompt || raw?.subject || raw?.title || fallbackPrompt || 'Pemandangan Alam'),
    typeof raw?.title === 'string' ? raw.title : undefined
  );
  if (!raw || typeof raw !== 'object') return base;

  const rawMood = typeof raw.mood === 'string' ? raw.mood.trim().toLowerCase() : '';
  const validMood: ProceduralMood =
    rawMood === 'golden_hour' ||
    rawMood === 'daylight' ||
    rawMood === 'misty_morning' ||
    rawMood === 'sunset' ||
    rawMood === 'night' ||
    rawMood === 'vintage_film'
      ? rawMood
      : base.mood;
  const md = getMoodDefaults(validMood);

  const sunObj = raw.sun && typeof raw.sun === 'object' ? raw.sun : {};
  const fogObj = raw.fog && typeof raw.fog === 'object' ? raw.fog : {};
  const gradeObj = raw.grade && typeof raw.grade === 'object' ? raw.grade : {};

  const num = (v: unknown, fb: number, lo: number, hi: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fb;

  const validMaterials = new Set<string>(Object.keys(MATERIAL_BASE_COLORS));
  const parseMat = (v: unknown, fb?: ProceduralMaterialKind): ProceduralMaterialKind | undefined => {
    if (typeof v !== 'string') return fb;
    const key = v.trim().toLowerCase();
    if (validMaterials.has(key)) return key as ProceduralMaterialKind;
    return fb;
  };
  const validShapeKinds = new Set<string>([
    'polygon',
    'path',
    'curve',
    'rect',
    'round_rect',
    'ellipse',
    'circle',
    'arc',
    'line',
  ]);
  const shapes: ProceduralShapeSpec[] | undefined =
    Array.isArray(raw.shapes) && raw.shapes.length > 0
      ? raw.shapes.slice(0, 120).map((sh: any) => {
          const rawKind = typeof sh?.kind === 'string' ? sh.kind.trim().toLowerCase() : '';
          const mappedKind =
            rawKind === 'polyline'
              ? 'path'
              : rawKind === 'rounded_rect' || rawKind === 'roundrect'
                ? 'round_rect'
                : rawKind === 'rectangle' || rawKind === 'box'
                  ? 'rect'
                  : rawKind === 'triangle'
                    ? 'polygon'
                    : validShapeKinds.has(rawKind)
                      ? rawKind
                      : Array.isArray(sh?.points) && sh.points.length >= 3
                        ? 'polygon'
                        : 'rect';
          const pts = Array.isArray(sh?.points)
            ? sh.points
                .filter((p: any) => p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y))
                .slice(0, 64)
                .map((p: any) => ({ x: clamp(p.x, -0.25, 1.25), y: clamp(p.y, -0.25, 1.25) }))
            : undefined;
          return {
            kind: mappedKind as ProceduralShapeKind,
            color: typeof sh?.color === 'string' ? sh.color : typeof sh?.fillColor === 'string' ? sh.fillColor : undefined,
            secondaryColor: typeof sh?.secondaryColor === 'string' ? sh.secondaryColor : undefined,
            strokeColor: typeof sh?.strokeColor === 'string' ? sh.strokeColor : undefined,
            strokeWidth: typeof sh?.strokeWidth === 'number' ? clamp(sh.strokeWidth, 0.25, 18) : undefined,
            fill: typeof sh?.fill === 'boolean' ? sh.fill : mappedKind !== 'line' && mappedKind !== 'arc',
            material: parseMat(sh?.material, 'flat'),
            points: pts,
            smooth: Boolean(sh?.smooth),
            x: typeof sh?.x === 'number' ? clamp(sh.x, -0.25, 1.25) : undefined,
            y: typeof sh?.y === 'number' ? clamp(sh.y, -0.25, 1.25) : undefined,
            w: typeof sh?.w === 'number' ? clamp(sh.w, 0.004, 1.5) : undefined,
            h: typeof sh?.h === 'number' ? clamp(sh.h, 0.004, 1.5) : undefined,
            rx: typeof sh?.rx === 'number' ? clamp(sh.rx, 0.002, 0.85) : undefined,
            ry: typeof sh?.ry === 'number' ? clamp(sh.ry, 0.002, 0.85) : undefined,
            r: typeof sh?.r === 'number' ? clamp(sh.r, 0.002, 0.85) : undefined,
            radius: typeof sh?.radius === 'number' ? clamp(sh.radius, 0, 0.4) : undefined,
            startAngle: typeof sh?.startAngle === 'number' ? sh.startAngle : undefined,
            endAngle: typeof sh?.endAngle === 'number' ? sh.endAngle : undefined,
            rotation: typeof sh?.rotation === 'number' ? sh.rotation : undefined,
            opacity: typeof sh?.opacity === 'number' ? clamp(sh.opacity, 0.04, 1) : 1,
            depth: typeof sh?.depth === 'number' ? clamp(sh.depth, 0, 1) : 0.12,
            shadow: sh?.shadow !== false,
            weathering: typeof sh?.weathering === 'number' ? clamp(sh.weathering, 0, 1) : undefined,
            normalStrength: typeof sh?.normalStrength === 'number' ? clamp(sh.normalStrength, 0, 2) : undefined,
            label: typeof sh?.label === 'string' ? sh.label.trim().slice(0, 48) : undefined,
          };
        })
      : undefined;

  const hasExplicitRidges = Array.isArray(raw.ridges) && raw.ridges.length > 0;
  const hasExplicitElements = Array.isArray(raw.elements) && raw.elements.length > 0;
  const subjectHint = String(raw.title || raw.subject || raw.prompt || fallbackPrompt || '');
  const isArtworkMode =
    raw.mode === 'artwork' ||
    (Boolean(shapes && shapes.length > 0) && !hasExplicitRidges) ||
    (!hasExplicitRidges && Boolean(subjectHint.trim()) && !isLandscapeArchitectureSubject(subjectHint));

  const ridges: ProceduralTerrainRidge[] = hasExplicitRidges
    ? raw.ridges.slice(0, 6).map((r: any, i: number) => ({
        height: num(r?.height, 0.5 - i * 0.08, 0.08, 0.88),
        amp: num(r?.amp, 0.14, 0.01, 0.42),
        freq: num(r?.freq, 2.5 + i * 0.6, 0.8, 8),
        depth: num(r?.depth, clamp(0.85 - i * 0.24, 0.08, 0.96), 0, 1),
        color: typeof r?.color === 'string' ? r.color : undefined,
        material: parseMat(r?.material),
        snowLine: typeof r?.snowLine === 'number' ? r.snowLine : undefined,
        ridgeStyle: typeof r?.ridgeStyle === 'string' ? r.ridgeStyle : 'mountain',
        seed: typeof r?.seed === 'number' ? r.seed : base.seed + 17 * (i + 1),
      }))
    : isArtworkMode
      ? []
      : base.ridges;

  const validElementKinds = new Set<string>([
    'joglo', 'house', 'temple', 'pagoda', 'tower', 'bridge', 'boat',
    'rect', 'polygon', 'circle', 'ellipse', 'arch', 'tree', 'pine', 'palm', 'path',
  ]);
  const elements: ProceduralSceneElement[] = hasExplicitElements
    ? raw.elements
        .slice(0, 48)
        .filter((el: any) => !isArtworkMode || validElementKinds.has(String(el?.kind || '').toLowerCase()))
        .map((el: any, i: number) => ({
          kind: (typeof el?.kind === 'string' && validElementKinds.has(el.kind.toLowerCase())
            ? el.kind.toLowerCase()
            : 'rect') as ProceduralElementKind,
          x: num(el?.x, 0.5, -0.1, 1.1),
          y: num(el?.y, 0.25, 0, 1),
          w: num(el?.w, 0.2, 0.02, 1.1),
          h: num(el?.h, 0.25, 0.02, 0.95),
          depth: num(el?.depth, 0.2, 0, 1),
          material: parseMat(el?.material),
          secondaryMaterial: parseMat(el?.secondaryMaterial),
          color: typeof el?.color === 'string' ? el.color : undefined,
          secondaryColor: typeof el?.secondaryColor === 'string' ? el.secondaryColor : undefined,
          weathering: typeof el?.weathering === 'number' ? clamp(el.weathering, 0, 1) : undefined,
          normalStrength: typeof el?.normalStrength === 'number' ? clamp(el.normalStrength, 0, 2.5) : undefined,
          castShadow: el?.castShadow !== false,
          label: typeof el?.label === 'string' ? el.label.trim().slice(0, 48) : undefined,
          points: Array.isArray(el?.points)
            ? el.points
                .filter((p: any) => p && typeof p.x === 'number' && typeof p.y === 'number')
                .slice(0, 40)
                .map((p: any) => ({ x: clamp(p.x, -0.1, 1.1), y: clamp(p.y, -0.1, 1.1) }))
            : undefined,
          seed: typeof el?.seed === 'number' ? el.seed : base.seed + 31 * (i + 1),
          litWindows: typeof el?.litWindows === 'boolean' ? el.litWindows : undefined,
        }))
    : isArtworkMode
      ? []
      : base.elements;

  const hasExplicitInstances = Array.isArray(raw.instances) && raw.instances.length > 0;
  const instances: ProceduralInstanceGroup[] = hasExplicitInstances
    ? raw.instances
        .slice(0, 16)
        .filter((ig: any) => {
          if (!isArtworkMode) return true;
          const k = String(ig?.kind || '').toLowerCase();
          return k === 'stars' || k === 'particles' || k === 'clouds' || k === 'birds' || k === 'flowers';
        })
        .map((ig: any, i: number) => ({
          kind: (typeof ig?.kind === 'string' ? ig.kind.toLowerCase() : 'particles') as ProceduralInstanceKind,
          count: Math.round(num(ig?.count, isArtworkMode ? 48 : 80, 1, 1800)),
          xMin: num(ig?.xMin, 0, 0, 1),
          xMax: num(ig?.xMax, 1, 0, 1),
          yMin: num(ig?.yMin, 0, 0, 1),
          yMax: num(ig?.yMax, isArtworkMode ? 1 : 0.3, 0, 1),
          depth: num(ig?.depth, 0.15, 0, 1),
          scale: num(ig?.scale, 1, 0.3, 2.6),
          color: typeof ig?.color === 'string' ? ig.color : undefined,
          seed: typeof ig?.seed === 'number' ? ig.seed : base.seed + 43 * (i + 1),
        }))
    : isArtworkMode
      ? [{ kind: 'particles', count: 54, xMin: 0, xMax: 1, yMin: 0, yMax: 1, depth: 0.55, scale: 0.85, color: '#fff4d6', seed: base.seed + 71 }]
      : base.instances;

  const resolvedWaterLevel =
    isArtworkMode
      ? undefined
      : typeof raw.waterLevel === 'number' && raw.waterLevel > 0
        ? clamp(raw.waterLevel, 0.05, 0.45)
        : base.waterLevel;

  return {
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 60) : base.title,
    seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? Math.round(raw.seed) : base.seed,
    mode: isArtworkMode ? 'artwork' : 'landscape',
    mood: validMood,
    skyTop: typeof raw.skyTop === 'string' ? raw.skyTop : isArtworkMode ? '#1b2b44' : md.skyTop,
    skyHorizon: typeof raw.skyHorizon === 'string' ? raw.skyHorizon : isArtworkMode ? '#334d70' : md.skyHorizon,
    groundColor: typeof raw.groundColor === 'string' ? raw.groundColor : base.groundColor,
    waterLevel: resolvedWaterLevel,
    sun: {
      x: num(sunObj.x, isArtworkMode ? 0.28 : md.sun.x, 0.04, 0.96),
      y: num(sunObj.y, isArtworkMode ? 0.82 : md.sun.y, 0.1, 0.96),
      elevation: num(sunObj.elevation, isArtworkMode ? 0.68 : md.sun.elevation, 0.16, 1.25),
      color: typeof sunObj.color === 'string' ? sunObj.color : md.sun.color,
      shadowStrength: num(sunObj.shadowStrength, isArtworkMode ? 0.34 : md.sun.shadowStrength, 0, 0.72),
      visible: typeof sunObj.visible === 'boolean' ? sunObj.visible : isArtworkMode ? false : md.sun.visible,
      godRays: typeof sunObj.godRays === 'boolean' ? sunObj.godRays : isArtworkMode ? false : md.sun.godRays,
    },
    fog: {
      density: num(fogObj.density, isArtworkMode ? 0.26 : md.fogDensity, 0, 1.4),
      color: typeof fogObj.color === 'string' ? fogObj.color : isArtworkMode ? '#cbd5e1' : md.fogColor,
      ribbons: Math.round(num(fogObj.ribbons, isArtworkMode ? 0 : base.fog.ribbons, 0, 4)),
    },
    grade: {
      mood: validMood,
      contrast: num(gradeObj.contrast, md.grade.contrast, 0.85, 1.35),
      saturation: num(gradeObj.saturation, md.grade.saturation, 0.6, 1.35),
      warmth: num(gradeObj.warmth, isArtworkMode ? 0.06 : md.grade.warmth, -0.25, 0.35),
      vignette: num(gradeObj.vignette, isArtworkMode ? 0.26 : md.grade.vignette, 0, 0.65),
      bloom: num(gradeObj.bloom, isArtworkMode ? 0.18 : md.grade.bloom, 0, 0.65),
      grain: num(gradeObj.grain, isArtworkMode ? 0.018 : md.grade.grain, 0, 0.07),
    },
    weathering: num(raw.weathering, isArtworkMode ? 0.22 : base.weathering, 0, 1),
    normalStrength: num(raw.normalStrength, isArtworkMode ? 0.65 : base.normalStrength, 0, 2.2),
    ridges,
    elements,
    shapes,
    instances,
    showPipelineBadge: raw.showPipelineBadge !== false,
  };
}

// ---------- Offscreen Render Helpers ----------

function fillWithMaterial(
  ctx: CanvasRenderingContext2D,
  material: ProceduralMaterialKind,
  baseHex: string | undefined,
  sunVec: { x: number; y: number; z: number },
  sunColorHex: string,
  weathering: number,
  normalStrength: number,
  seed: number,
  fogRgb: RGB,
  depth: number,
  fogDensity: number,
  scale = 1
) {
  const tile = getNormalLitMaterialTile(material, baseHex, sunVec, sunColorHex, weathering, normalStrength, seed);
  if (tile) {
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) {
      if (typeof pattern.setTransform === 'function' && scale !== 1) {
        try {
          pattern.setTransform(new DOMMatrix().scale(scale, scale));
        } catch {
          // ignore
        }
      }
      ctx.fillStyle = pattern;
      ctx.fill();
    } else {
      ctx.fillStyle = rgbCss(blendWithFog(baseHex || MATERIAL_BASE_COLORS[material].main, fogRgb, depth, fogDensity));
      ctx.fill();
    }
  } else {
    ctx.fillStyle = rgbCss(blendWithFog(baseHex || MATERIAL_BASE_COLORS[material].main, fogRgb, depth, fogDensity));
    ctx.fill();
  }

  // Apply aerial perspective fog tint directly over the textured silhouette
  const fogFactor = 1 - Math.exp(-Math.pow(clamp(depth, 0, 1) * clamp(fogDensity, 0, 1.8), 1.55));
  if (fogFactor > 0.02) {
    ctx.fillStyle = rgbCss(fogRgb, clamp(fogFactor * 0.92, 0, 0.9));
    ctx.fill();
  }
}

function drawWeatheringOverlayOnBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  weathering: number,
  seed: number
) {
  if (weathering <= 0.04 || w < 6 || h < 6) return;
  const rng = mulberry32(seed + 409);

  // Base rising damp / moss gradient
  const damp = ctx.createLinearGradient(0, y + h, 0, y + h * 0.45);
  damp.addColorStop(0, `rgba(42, 66, 30, ${(0.34 * weathering).toFixed(3)})`);
  damp.addColorStop(1, 'rgba(42, 66, 30, 0)');
  ctx.fillStyle = damp;
  ctx.fillRect(x, y + h * 0.45, w, h * 0.55);

  // Vertical rain/grime runoff streaks
  const streakCount = Math.min(18, Math.max(3, Math.round(w / 10)));
  for (let i = 0; i < streakCount; i++) {
    const sx = x + rng() * w;
    const sw = 1 + rng() * 3.5;
    const sh = h * (0.25 + rng() * 0.65);
    const sg = ctx.createLinearGradient(0, y, 0, y + sh);
    sg.addColorStop(0, `rgba(28, 22, 16, ${(0.22 * weathering * (0.5 + rng() * 0.5)).toFixed(3)})`);
    sg.addColorStop(1, 'rgba(28, 22, 16, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx, y, sw, sh);
  }

  // Moss patches near crevices/base
  const mossCount = Math.min(14, Math.max(2, Math.round((w * h) / 420)));
  for (let i = 0; i < mossCount; i++) {
    const mx = x + rng() * w;
    const my = y + h * (0.62 + rng() * 0.36);
    const mr = 2 + rng() * Math.min(w, h) * 0.14;
    ctx.fillStyle = `rgba(${56 + Math.round(rng() * 26)}, ${88 + Math.round(rng() * 32)}, ${34 + Math.round(rng() * 18)}, ${(0.26 * weathering).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(mx, my, mr * 1.4, mr * 0.65, (rng() - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function traceCurvedJogloRoof(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number
) {
  const half = w / 2;
  const eaveDrop = h * 0.14;
  // Lower sweeping Nusantara eaves (*penanggap*)
  const midY = baseY - h * 0.42;
  const neckW = w * 0.44;
  const peakY = baseY - h;
  const ridgeW = w * 0.16;

  ctx.beginPath();
  ctx.moveTo(cx - half * 1.06, baseY + eaveDrop);
  ctx.quadraticCurveTo(cx - half * 0.68, baseY - h * 0.08, cx - neckW * 0.52, midY);
  // Steep *brunjung* pyramid crown
  ctx.quadraticCurveTo(cx - neckW * 0.28, midY - h * 0.34, cx - ridgeW / 2, peakY);
  ctx.lineTo(cx + ridgeW / 2, peakY);
  ctx.quadraticCurveTo(cx + neckW * 0.28, midY - h * 0.34, cx + neckW * 0.52, midY);
  ctx.quadraticCurveTo(cx + half * 0.68, baseY - h * 0.08, cx + half * 1.06, baseY + eaveDrop);
  ctx.quadraticCurveTo(cx, baseY + eaveDrop * 0.25, cx - half * 1.06, baseY + eaveDrop);
  ctx.closePath();
}

function drawShadowPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number,
  sun: ProceduralSunSpec
) {
  if (sun.shadowStrength <= 0.02) return;
  const dirX = sun.x < 0.5 ? 1 : -1;
  const lengthScale = clamp(1 / Math.tan(clamp(sun.elevation, 0.22, 1.2)), 0.35, 2.2);
  const castLen = Math.min(w * 2.2, h * 0.58 * lengthScale);
  const skew = dirX * castLen;
  const grad = ctx.createLinearGradient(cx, baseY, cx + skew, baseY + castLen * 0.26);
  grad.addColorStop(0, `rgba(12, 18, 28, ${(sun.shadowStrength * 0.85).toFixed(3)})`);
  grad.addColorStop(0.65, `rgba(12, 18, 28, ${(sun.shadowStrength * 0.36).toFixed(3)})`);
  grad.addColorStop(1, 'rgba(12, 18, 28, 0)');
  ctx.save();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.48, baseY + 2);
  ctx.lineTo(cx + w * 0.48, baseY + 2);
  ctx.lineTo(cx + w * 0.52 + skew, baseY + castLen * 0.22 + 6);
  ctx.lineTo(cx - w * 0.42 + skew * 0.85, baseY + castLen * 0.26 + 4);
  ctx.closePath();
  ctx.fill();

  // Contact Ambient Occlusion (AO) right under structure footprint
  const ao = ctx.createRadialGradient(cx, baseY + 2, w * 0.08, cx, baseY + 2, w * 0.62);
  ao.addColorStop(0, `rgba(8, 12, 18, ${(sun.shadowStrength * 0.72).toFixed(3)})`);
  ao.addColorStop(1, 'rgba(8, 12, 18, 0)');
  ctx.fillStyle = ao;
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 2, w * 0.58, Math.max(4, h * 0.06), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTreeOrPine(
  ctx: CanvasRenderingContext2D,
  kind: 'trees' | 'pines' | 'palms',
  x: number,
  y: number,
  size: number,
  sun: ProceduralSunSpec,
  fogRgb: RGB,
  depth: number,
  fogDensity: number,
  rng: () => number,
  showShadow: boolean
) {
  if (showShadow) {
    drawShadowPolygon(ctx, x, y, size * 0.55, size * 0.9, sun);
  }
  const trunkCol = rgbCss(blendWithFog('#4f3726', fogRgb, depth, fogDensity));
  const foliageDark = blendWithFog(kind === 'pines' ? '#244530' : '#2d5727', fogRgb, depth, fogDensity);
  const foliageLight = blendWithFog(kind === 'pines' ? '#3d6f49' : '#588c3a', fogRgb, depth, fogDensity);
  const sunDir = sun.x < 0.5 ? -1 : 1;

  if (kind === 'pines') {
    ctx.fillStyle = trunkCol;
    ctx.fillRect(x - size * 0.055, y - size * 0.3, size * 0.11, size * 0.32);
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const ty = y - size * (0.24 + t * 0.19);
      const tw = size * (0.48 - t * 0.095);
      const th = size * (0.34 - t * 0.03);
      ctx.beginPath();
      ctx.moveTo(x, ty - th);
      ctx.lineTo(x + tw, ty);
      ctx.lineTo(x - tw, ty);
      ctx.closePath();
      const g = ctx.createLinearGradient(x + sunDir * tw * 0.7, ty, x - sunDir * tw * 0.7, ty);
      g.addColorStop(0, rgbCss(foliageLight));
      g.addColorStop(1, rgbCss(foliageDark));
      ctx.fillStyle = g;
      ctx.fill();
    }
    return;
  }

  if (kind === 'palms') {
    const lean = (rng() - 0.5) * size * 0.42;
    const topX = x + lean;
    const topY = y - size * 1.15;
    ctx.strokeStyle = trunkCol;
    ctx.lineWidth = Math.max(2, size * 0.085);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * 0.2, y - size * 0.55, topX, topY);
    ctx.stroke();

    const fronds = 7;
    for (let f = 0; f < fronds; f++) {
      const ang = -Math.PI * 0.95 + (f / (fronds - 1)) * Math.PI * 1.15 + (rng() - 0.5) * 0.18;
      const len = size * (0.42 + rng() * 0.22);
      const ex = topX + Math.cos(ang) * len;
      const ey = topY + Math.sin(ang) * len * 0.5 + len * 0.28;
      ctx.strokeStyle = rgbCss(f % 2 === 0 ? foliageLight : foliageDark);
      ctx.lineWidth = Math.max(1.5, size * 0.065);
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo((topX + ex) / 2, topY - len * 0.18, ex, ey);
      ctx.stroke();
    }
    return;
  }

  // Broadleaf instanced canopy cluster
  const h = size * (0.85 + rng() * 0.35);
  ctx.fillStyle = trunkCol;
  ctx.fillRect(x - size * 0.065, y - h * 0.46, size * 0.13, h * 0.48);
  const clusters = 5;
  for (let c = 0; c < clusters; c++) {
    const ox = (rng() - 0.5) * size * 0.52;
    const oy = -h * (0.45 + rng() * 0.32);
    const r = size * (0.22 + rng() * 0.14);
    const g = ctx.createRadialGradient(x + ox + sunDir * r * 0.35, y + oy - r * 0.25, r * 0.1, x + ox, y + oy, r);
    g.addColorStop(0, rgbCss(foliageLight));
    g.addColorStop(1, rgbCss(foliageDark));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderElement(
  ctx: CanvasRenderingContext2D,
  el: ProceduralSceneElement,
  W: number,
  H: number,
  scene: ProceduralSceneSpec,
  sunVec: { x: number; y: number; z: number },
  fogRgb: RGB,
  stageProgress: { geometry: number; texture: number; weathering: number; shadow: number }
) {
  const cx = el.x * W;
  const baseY = (1 - el.y) * H;
  const w = (el.w ?? 0.22) * W;
  const h = (el.h ?? 0.26) * H;
  const depth = clamp(el.depth ?? 0.18, 0, 1);
  const wAmt = (el.weathering ?? scene.weathering) * stageProgress.weathering;
  const nStr = (el.normalStrength ?? scene.normalStrength) * stageProgress.texture;
  const mat = el.material || 'stone';
  const secMat = el.secondaryMaterial || 'wood';
  const seed = el.seed ?? scene.seed;
  const sunDir = scene.sun.x < 0.5 ? -1 : 1;

  if (el.castShadow && stageProgress.shadow > 0.02 && el.kind !== 'path') {
    ctx.save();
    ctx.globalAlpha = stageProgress.shadow;
    drawShadowPolygon(ctx, cx, baseY, w, h, scene.sun);
    ctx.restore();
  }

  ctx.save();

  if (el.kind === 'path') {
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.42, baseY);
    ctx.lineTo(cx + w * 0.42, baseY);
    ctx.lineTo(cx + w * 0.95, H + 4);
    ctx.lineTo(cx - w * 0.95, H + 4);
    ctx.closePath();
    fillWithMaterial(ctx, mat, el.color, sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.85);
    drawWeatheringOverlayOnBox(ctx, cx - w * 0.7, baseY, w * 1.4, H - baseY, wAmt * 0.8, seed);
    ctx.restore();
    return;
  }

  if (el.kind === 'joglo') {
    const plinthH = h * 0.12;
    const wallH = h * 0.34;
    const roofH = h * 0.62;
    const wallY = baseY - plinthH - wallH;
    const bodyW = w * 0.74;

    // Stone stepped plinth (*batur*)
    ctx.beginPath();
    ctx.rect(cx - bodyW * 0.6, baseY - plinthH, bodyW * 1.2, plinthH);
    fillWithMaterial(ctx, 'stone', '#8f877b', sunVec, scene.sun.color, wAmt * 1.15, nStr, seed + 1, fogRgb, depth, scene.fog.density, 0.75);
    drawWeatheringOverlayOnBox(ctx, cx - bodyW * 0.6, baseY - plinthH, bodyW * 1.2, plinthH, wAmt, seed + 3);

    // Inner teakwood wall (*gebyok*)
    ctx.beginPath();
    ctx.rect(cx - bodyW * 0.5, wallY, bodyW, wallH);
    fillWithMaterial(ctx, secMat, el.secondaryColor || '#5c361e', sunVec, scene.sun.color, wAmt * 0.85, nStr, seed + 5, fogRgb, depth, scene.fog.density, 0.65);

    // Carved Javanese double doors & warm lantern glow
    const doorW = bodyW * 0.22;
    const doorH = wallH * 0.76;
    ctx.fillStyle = el.litWindows ? '#d98a38' : '#2e1b10';
    ctx.fillRect(cx - doorW / 2, baseY - plinthH - doorH, doorW, doorH);
    ctx.strokeStyle = rgbCss(blendWithFog('#b58b4c', fogRgb, depth, scene.fog.density));
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - doorW / 2, baseY - plinthH - doorH, doorW, doorH);

    // Flanking warm windows
    for (const side of [-1, 1]) {
      const wx = cx + side * bodyW * 0.31;
      const ww = bodyW * 0.14;
      const wh = wallH * 0.48;
      ctx.fillStyle = el.litWindows ? '#f5b963' : '#24170f';
      ctx.fillRect(wx - ww / 2, wallY + wallH * 0.2, ww, wh);
      if (el.litWindows) {
        const wg = ctx.createRadialGradient(wx, wallY + wallH * 0.44, 2, wx, wallY + wallH * 0.44, ww * 1.6);
        wg.addColorStop(0, 'rgba(255, 200, 110, 0.38)');
        wg.addColorStop(1, 'rgba(255, 200, 110, 0)');
        ctx.fillStyle = wg;
        ctx.fillRect(wx - ww * 1.6, wallY - ww * 0.8, ww * 3.2, wh + ww * 2);
      }
      ctx.strokeStyle = rgbCss(blendWithFog('#7c4a26', fogRgb, depth, scene.fog.density));
      ctx.strokeRect(wx - ww / 2, wallY + wallH * 0.2, ww, wh);
    }

    // 4 Saka Guru outer carved wooden columns
    for (const frac of [-0.52, -0.18, 0.18, 0.52]) {
      const px = cx + bodyW * frac;
      const pw = Math.max(3, bodyW * 0.032);
      ctx.fillStyle = rgbCss(blendWithFog('#472814', fogRgb, depth, scene.fog.density));
      ctx.fillRect(px - pw / 2, wallY - 2, pw, wallH + 2);
      ctx.fillStyle = rgbCss(blendWithFog('#c4984f', fogRgb, depth, scene.fog.density));
      ctx.fillRect(px - pw * 0.85, baseY - plinthH - 4, pw * 1.7, 4);
    }

    // Eave shadow cast downward onto upper wall
    if (stageProgress.shadow > 0.02) {
      const es = ctx.createLinearGradient(0, wallY, 0, wallY + wallH * 0.42);
      es.addColorStop(0, `rgba(12, 8, 6, ${(0.58 * stageProgress.shadow).toFixed(3)})`);
      es.addColorStop(1, 'rgba(12, 8, 6, 0)');
      ctx.fillStyle = es;
      ctx.fillRect(cx - bodyW * 0.5, wallY, bodyW, wallH * 0.42);
    }

    // Iconic curved Joglo terracotta roof with normal-mapped shingles & weathering
    traceCurvedJogloRoof(ctx, cx, wallY + 4, w, roofH);
    fillWithMaterial(ctx, mat, el.color || '#9c4228', sunVec, scene.sun.color, wAmt, nStr, seed + 11, fogRgb, depth, scene.fog.density, 0.65);

    // Directional roof self-shading across sun vs shade slope
    const rg = ctx.createLinearGradient(cx + sunDir * w * 0.5, wallY - roofH * 0.4, cx - sunDir * w * 0.5, wallY - roofH * 0.4);
    rg.addColorStop(0, 'rgba(255, 224, 175, 0.14)');
    rg.addColorStop(0.5, 'rgba(0,0,0,0)');
    rg.addColorStop(1, 'rgba(16, 12, 22, 0.34)');
    traceCurvedJogloRoof(ctx, cx, wallY + 4, w, roofH);
    ctx.fillStyle = rg;
    ctx.fill();

    // Instanced individual ridge tiles (*wuwungan*) & golden *mustaka* crown
    const ridgeY = wallY + 4 - roofH;
    const ridgeHalf = w * 0.08;
    ctx.strokeStyle = rgbCss(blendWithFog('#c79248', fogRgb, depth, scene.fog.density));
    ctx.lineWidth = Math.max(2, w * 0.014);
    ctx.beginPath();
    ctx.moveTo(cx - ridgeHalf, ridgeY);
    ctx.lineTo(cx + ridgeHalf, ridgeY);
    ctx.stroke();

    // Instanced eaves tile scallops
    const scallopCount = Math.min(34, Math.max(12, Math.round(w / 9)));
    ctx.fillStyle = rgbCss(blendWithFog('#6d2b19', fogRgb, depth, scene.fog.density));
    for (let i = 0; i < scallopCount; i++) {
      const f = i / (scallopCount - 1);
      const sx = cx - w * 0.52 + f * w * 1.04;
      const sag = Math.sin(f * Math.PI) * roofH * -0.05;
      ctx.beginPath();
      ctx.arc(sx, wallY + 4 + roofH * 0.13 + sag, Math.max(1.5, w * 0.012), 0, Math.PI);
      ctx.fill();
    }

    ctx.restore();
    return;
  }

  if (el.kind === 'temple') {
    const tiers = 5;
    for (let t = 0; t < tiers; t++) {
      const frac = t / tiers;
      const tw = w * (1 - frac * 0.7);
      const th = (h / tiers) * 1.08;
      const ty = baseY - frac * h * 0.88 - th;
      ctx.beginPath();
      ctx.rect(cx - tw / 2, ty, tw, th);
      fillWithMaterial(ctx, mat, el.color || '#756f67', sunVec, scene.sun.color, wAmt * 1.2, nStr, seed + t * 13, fogRgb, depth, scene.fog.density, 0.72);
      drawWeatheringOverlayOnBox(ctx, cx - tw / 2, ty, tw, th, wAmt, seed + t * 19);
      // Cornice shadow band
      ctx.fillStyle = 'rgba(10, 12, 16, 0.35)';
      ctx.fillRect(cx - tw * 0.53, ty, tw * 1.06, Math.max(2, th * 0.14));
      ctx.fillStyle = rgbCss(blendWithFog('#8f887d', fogRgb, depth, scene.fog.density));
      ctx.fillRect(cx - tw * 0.53, ty - 2, tw * 1.06, Math.max(2, th * 0.08));
    }
    ctx.restore();
    return;
  }

  if (el.kind === 'pagoda') {
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const frac = t / tiers;
      const tw = w * (0.95 - frac * 0.42);
      const th = h * 0.15;
      const ty = baseY - frac * h * 0.76 - th;
      ctx.beginPath();
      ctx.rect(cx - tw * 0.36, ty, tw * 0.72, th);
      fillWithMaterial(ctx, secMat, el.secondaryColor || '#3c2519', sunVec, scene.sun.color, wAmt, nStr, seed + t * 7, fogRgb, depth, scene.fog.density, 0.7);
      if (el.litWindows) {
        ctx.fillStyle = 'rgba(255, 198, 108, 0.78)';
        ctx.fillRect(cx - tw * 0.16, ty + th * 0.25, tw * 0.32, th * 0.55);
      }
      // Upturned eaves
      ctx.beginPath();
      ctx.moveTo(cx - tw * 0.62, ty + 4);
      ctx.quadraticCurveTo(cx - tw * 0.42, ty - th * 0.12, cx - tw * 0.28, ty - th * 0.45);
      ctx.lineTo(cx + tw * 0.28, ty - th * 0.45);
      ctx.quadraticCurveTo(cx + tw * 0.42, ty - th * 0.12, cx + tw * 0.62, ty + 4);
      ctx.closePath();
      fillWithMaterial(ctx, mat, el.color || '#8f2d26', sunVec, scene.sun.color, wAmt, nStr, seed + t * 17, fogRgb, depth, scene.fog.density, 0.65);
    }
    ctx.restore();
    return;
  }

  if (el.kind === 'house') {
    const wallH = h * 0.52;
    const roofH = h * 0.54;
    const wallY = baseY - wallH;
    ctx.beginPath();
    ctx.rect(cx - w * 0.44, wallY, w * 0.88, wallH);
    fillWithMaterial(ctx, secMat, el.secondaryColor || '#e2d5be', sunVec, scene.sun.color, wAmt, nStr, seed + 2, fogRgb, depth, scene.fog.density, 0.75);
    drawWeatheringOverlayOnBox(ctx, cx - w * 0.44, wallY, w * 0.88, wallH, wAmt * 0.9, seed + 4);

    // Door & glowing windows
    ctx.fillStyle = rgbCss(blendWithFog('#5b3822', fogRgb, depth, scene.fog.density));
    ctx.fillRect(cx - w * 0.08, baseY - wallH * 0.64, w * 0.16, wallH * 0.64);
    for (const s of [-1, 1]) {
      const wx = cx + s * w * 0.26;
      const ww = w * 0.14;
      const wh = wallH * 0.36;
      ctx.fillStyle = el.litWindows ? '#f5b963' : '#35495e';
      ctx.fillRect(wx - ww / 2, wallY + wallH * 0.24, ww, wh);
      ctx.strokeStyle = '#5c4028';
      ctx.strokeRect(wx - ww / 2, wallY + wallH * 0.24, ww, wh);
    }

    // Gable pitched roof
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.56, wallY + 4);
    ctx.lineTo(cx, wallY - roofH);
    ctx.lineTo(cx + w * 0.56, wallY + 4);
    ctx.closePath();
    fillWithMaterial(ctx, mat, el.color || '#b45334', sunVec, scene.sun.color, wAmt, nStr, seed + 11, fogRgb, depth, scene.fog.density, 0.65);
    ctx.restore();
    return;
  }

  if (el.kind === 'bridge') {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, baseY + h * 0.35);
    ctx.lineTo(cx - w / 2, baseY - h * 0.1);
    ctx.quadraticCurveTo(cx, baseY - h * 0.95, cx + w / 2, baseY - h * 0.1);
    ctx.lineTo(cx + w / 2, baseY + h * 0.35);
    ctx.lineTo(cx + w * 0.26, baseY + h * 0.35);
    ctx.arc(cx, baseY + h * 0.35, w * 0.26, 0, Math.PI, true);
    ctx.closePath();
    fillWithMaterial(ctx, mat, el.color || '#8f877b', sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.72);
    ctx.restore();
    return;
  }

  if (el.kind === 'boat') {
    // Wooden hull
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.52, baseY - h * 0.18);
    ctx.lineTo(cx + w * 0.52, baseY - h * 0.18);
    ctx.quadraticCurveTo(cx + w * 0.38, baseY + h * 0.24, cx + w * 0.22, baseY + h * 0.22);
    ctx.lineTo(cx - w * 0.26, baseY + h * 0.22);
    ctx.quadraticCurveTo(cx - w * 0.44, baseY + h * 0.2, cx - w * 0.52, baseY - h * 0.18);
    ctx.closePath();
    fillWithMaterial(ctx, 'wood', el.color || '#6b4226', sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.7);
    // Mast & sail
    ctx.strokeStyle = rgbCss(blendWithFog('#4a2e1a', fogRgb, depth, scene.fog.density));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.04, baseY - h * 0.18);
    ctx.lineTo(cx - w * 0.04, baseY - h * 1.15);
    ctx.stroke();
    ctx.fillStyle = rgbCss(blendWithFog('#f2e6cf', fogRgb, depth, scene.fog.density));
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.02, baseY - h * 1.1);
    ctx.quadraticCurveTo(cx + w * 0.34, baseY - h * 0.65, cx + w * 0.24, baseY - h * 0.24);
    ctx.lineTo(cx - w * 0.02, baseY - h * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  if (el.kind === 'tower') {
    ctx.beginPath();
    ctx.rect(cx - w / 2, baseY - h, w, h);
    fillWithMaterial(ctx, mat, el.color, sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.75);
    // Spire
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.22, baseY - h);
    ctx.lineTo(cx, baseY - h * 1.24);
    ctx.lineTo(cx + w * 0.22, baseY - h);
    ctx.closePath();
    fillWithMaterial(ctx, 'metal', '#94a3b8', sunVec, scene.sun.color, wAmt * 0.5, nStr, seed + 5, fogRgb, depth, scene.fog.density, 0.7);
    if (el.litWindows) {
      const rng = mulberry32(seed + 19);
      const cols = Math.max(2, Math.floor(w / 10));
      const rows = Math.max(3, Math.floor(h / 12));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rng() > 0.56) {
            ctx.fillStyle = `rgba(255, 224, 140, ${(0.55 + rng() * 0.35).toFixed(2)})`;
            ctx.fillRect(
              cx - w * 0.38 + (c / cols) * w * 0.76,
              baseY - h * 0.92 + (r / rows) * h * 0.84,
              Math.max(2, (w * 0.5) / cols),
              Math.max(2, (h * 0.48) / rows)
            );
          }
        }
      }
    }
    ctx.restore();
    return;
  }

  if (el.kind === 'tree' || el.kind === 'pine' || el.kind === 'palm') {
    const k = el.kind === 'pine' ? 'pines' : el.kind === 'palm' ? 'palms' : 'trees';
    drawTreeOrPine(ctx, k, cx, baseY, h, scene.sun, fogRgb, depth, scene.fog.density, mulberry32(seed), false);
    ctx.restore();
    return;
  }

  if (el.kind === 'circle' || el.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(cx, baseY - h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    fillWithMaterial(ctx, mat, el.color, sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.8);
    ctx.restore();
    return;
  }

  if (el.kind === 'polygon' && Array.isArray(el.points) && el.points.length >= 3) {
    ctx.beginPath();
    el.points.forEach((p, idx) => {
      const px = p.x * W;
      const py = (1 - p.y) * H;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    fillWithMaterial(ctx, mat, el.color, sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.8);
    ctx.restore();
    return;
  }

  if (el.kind === 'arch') {
    ctx.beginPath();
    ctx.rect(cx - w / 2, baseY - h, w, h);
    fillWithMaterial(ctx, mat, el.color, sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.75);
    ctx.fillStyle = rgbCss(fogRgb, 0.85);
    ctx.beginPath();
    ctx.arc(cx, baseY - h * 0.4, w * 0.28, Math.PI, 0, false);
    ctx.lineTo(cx + w * 0.28, baseY + 1);
    ctx.lineTo(cx - w * 0.28, baseY + 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  // Default: textured, weathered, optionally lit building/rect
  ctx.beginPath();
  ctx.rect(cx - w / 2, baseY - h, w, h);
  fillWithMaterial(ctx, mat, el.color, sunVec, scene.sun.color, wAmt, nStr, seed, fogRgb, depth, scene.fog.density, 0.8);
  drawWeatheringOverlayOnBox(ctx, cx - w / 2, baseY - h, w, h, wAmt * 0.8, seed + 5);
  if (el.litWindows && h > 24 && w > 14) {
    const rng = mulberry32(seed + 13);
    const cols = Math.max(2, Math.floor(w / 9));
    const rows = Math.max(2, Math.floor(h / 11));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rng() > 0.58) {
          ctx.fillStyle = `rgba(255, 224, 140, ${(0.45 + rng() * 0.42).toFixed(2)})`;
          ctx.fillRect(
            cx - w * 0.38 + (c / cols) * w * 0.76,
            baseY - h * 0.9 + (r / rows) * h * 0.8,
            Math.max(2, (w * 0.45) / cols),
            Math.max(2, (h * 0.42) / rows)
          );
        }
      }
    }
  }
  ctx.restore();
}

// ---------- Main 8-Layer Renderer (cached offscreen canvas!) ----------

const sceneRenderCache = new Map<string, HTMLCanvasElement>();

function buildSceneCacheKey(scene: ProceduralSceneSpec, W: number, H: number, progressBucket: number): string {
  return `${scene.seed}|${scene.mode || 'landscape'}|${scene.shapes?.length || 0}|${scene.elements.length}|${scene.title}|${scene.mood}|${Math.round(W / 8)}x${Math.round(H / 8)}|p${progressBucket}`;
}

/**
 * Renders arbitrary user-requested artwork / portrait / character / object shapes
 * using intuitive top-down coordinates (x: 0 left..1 right, y: 0 top..1 bottom)
 * through all 8 mathematical CGI layers (zero forced mountains, grass, or water!).
 */
function traceArtworkShapePath(
  ctx: CanvasRenderingContext2D,
  sh: ProceduralShapeSpec,
  W: number,
  H: number
): boolean {
  const minDim = Math.min(W, H);
  ctx.beginPath();
  if (sh.kind === 'circle') {
    const cx = (sh.x ?? 0.5) * W;
    const cy = (sh.y ?? 0.5) * H;
    const rad = Math.max(2, (sh.r ?? sh.rx ?? 0.12) * minDim);
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    return true;
  }
  if (sh.kind === 'ellipse') {
    const cx = (sh.x ?? 0.5) * W;
    const cy = (sh.y ?? 0.5) * H;
    const rx = Math.max(2, (sh.rx ?? (sh.w ?? 0.2) * 0.5) * W);
    const ry = Math.max(2, (sh.ry ?? (sh.h ?? 0.2) * 0.5) * H);
    ctx.ellipse(cx, cy, rx, ry, ((sh.rotation ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
    return true;
  }
  if (sh.kind === 'arc') {
    const cx = (sh.x ?? 0.5) * W;
    const cy = (sh.y ?? 0.5) * H;
    const rad = Math.max(2, (sh.r ?? sh.rx ?? 0.1) * minDim);
    const sA = ((sh.startAngle ?? 0) * Math.PI) / 180;
    const eA = ((sh.endAngle ?? 180) * Math.PI) / 180;
    ctx.arc(cx, cy, rad, sA, eA);
    return true;
  }
  if (sh.kind === 'rect' || sh.kind === 'round_rect') {
    const rx = (sh.x ?? 0.25) * W;
    const ry = (sh.y ?? 0.25) * H;
    const rw = Math.max(2, (sh.w ?? 0.2) * W);
    const rh = Math.max(2, (sh.h ?? 0.2) * H);
    const rad = sh.kind === 'round_rect' ? Math.max(0, (sh.radius ?? 0.03) * minDim) : 0;
    if (rad > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(rx, ry, rw, rh, rad);
    } else {
      ctx.rect(rx, ry, rw, rh);
    }
    return true;
  }
  if (sh.kind === 'line') {
    if (Array.isArray(sh.points) && sh.points.length >= 2) {
      ctx.moveTo(sh.points[0].x * W, sh.points[0].y * H);
      for (let i = 1; i < sh.points.length; i++) {
        ctx.lineTo(sh.points[i].x * W, sh.points[i].y * H);
      }
      return true;
    }
    const x1 = (sh.x ?? 0.2) * W;
    const y1 = (sh.y ?? 0.5) * H;
    const x2 = x1 + (sh.w ?? 0.3) * W;
    const y2 = y1 + (sh.h ?? 0) * H;
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    return true;
  }
  if (Array.isArray(sh.points) && sh.points.length >= 2) {
    const pts = sh.points.map((p) => ({ x: p.x * W, y: p.y * H }));
    ctx.moveTo(pts[0].x, pts[0].y);
    if (sh.smooth && pts.length >= 3) {
      if (sh.kind === 'polygon') {
        const last = pts[pts.length - 1];
        ctx.moveTo((last.x + pts[0].x) / 2, (last.y + pts[0].y) / 2);
        for (let i = 0; i < pts.length; i++) {
          const next = pts[(i + 1) % pts.length];
          const mx = (pts[i].x + next.x) / 2;
          const my = (pts[i].y + next.y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        ctx.closePath();
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) / 2;
          const my = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        const tail = pts[pts.length - 1];
        ctx.lineTo(tail.x, tail.y);
      }
    } else {
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      if (sh.kind === 'polygon') ctx.closePath();
    }
    return true;
  }
  return false;
}

function renderArtworkShapes8Layers(
  ctx: CanvasRenderingContext2D,
  scene: ProceduralSceneSpec,
  W: number,
  H: number,
  sunVec: { x: number; y: number; z: number },
  fogRgb: RGB,
  stages: {
    geometry: number;
    texture: number;
    weathering: number;
    instancing: number;
    shadow: number;
    fog: number;
    grade: number;
  }
): void {
  const effFogDensity = scene.fog.density * stages.fog;
  const sunX = scene.sun.x * W;
  const sunY = (1 - scene.sun.y) * H;
  const shadowDx = (0.5 - scene.sun.x) * 18 * (0.45 + 0.55 * (1 - Math.sin(scene.sun.elevation)));
  const shadowDy = Math.max(2, (1 - (1 - scene.sun.y)) * 12);

  // Layer 1: Studio / atmospheric backdrop gradient + soft key-light glow
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, scene.skyTop);
  bg.addColorStop(1, scene.skyHorizon);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const keyHalo = ctx.createRadialGradient(sunX, sunY, 8, W * 0.5, H * 0.45, Math.max(W, H) * 0.72);
  keyHalo.addColorStop(0, rgbCss(parseHexColor(scene.sun.color), 0.24));
  keyHalo.addColorStop(0.55, rgbCss(parseHexColor(scene.sun.color), 0.06));
  keyHalo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = keyHalo;
  ctx.fillRect(0, 0, W, H);

  // Layer 6 (background instancing): subtle bokeh / stars / particles (never grass!)
  if (stages.instancing > 0.05) {
    for (const group of scene.instances) {
      const irng = mulberry32(group.seed ?? scene.seed + 19);
      const count = Math.round(group.count * stages.instancing);
      if (group.kind === 'stars') {
        for (let i = 0; i < count; i++) {
          const sx = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
          const sy = lerp(group.yMin ?? 0, group.yMax ?? 0.65, irng()) * H;
          const sr = (0.7 + irng() * 1.8) * (group.scale ?? 1);
          ctx.fillStyle = `rgba(255, 250, 232, ${(0.25 + irng() * 0.65).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (group.kind === 'particles') {
        const pCol = parseHexColor(group.color || scene.sun.color);
        for (let i = 0; i < count; i++) {
          const px = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
          const py = lerp(group.yMin ?? 0, group.yMax ?? 1, irng()) * H;
          const pr = (1.8 + irng() * 5.2) * (group.scale ?? 1);
          ctx.fillStyle = rgbCss(pCol, 0.08 + irng() * 0.14);
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (group.kind === 'clouds') {
        for (let i = 0; i < count; i++) {
          const cx = lerp(group.xMin ?? 0.05, group.xMax ?? 0.95, irng()) * W;
          const cy = lerp(group.yMin ?? 0.06, group.yMax ?? 0.36, irng()) * H;
          const cw = W * (0.1 + irng() * 0.12) * (group.scale ?? 1);
          const ch = cw * 0.28;
          ctx.fillStyle = rgbCss(fogRgb, 0.24 + irng() * 0.2);
          ctx.beginPath();
          ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (group.kind === 'birds') {
        ctx.strokeStyle = rgbCss(blendWithFog('#1c2430', fogRgb, group.depth ?? 0.4, effFogDensity), 0.72);
        for (let i = 0; i < count; i++) {
          const bx = lerp(group.xMin ?? 0.08, group.xMax ?? 0.92, irng()) * W;
          const by = lerp(group.yMin ?? 0.08, group.yMax ?? 0.35, irng()) * H;
          const bs = (4 + irng() * 5) * (group.scale ?? 1);
          ctx.lineWidth = Math.max(1, bs * 0.16);
          ctx.beginPath();
          ctx.moveTo(bx - bs, by + bs * 0.15);
          ctx.quadraticCurveTo(bx - bs * 0.35, by - bs * 0.45, bx, by);
          ctx.quadraticCurveTo(bx + bs * 0.35, by - bs * 0.45, bx + bs, by + bs * 0.15);
          ctx.stroke();
        }
      }
    }
  }

  // Layers 1-5 & 7: Ordered declarative shapes with shadow mapping, procedural textures, Sobel normal lighting, subtle weathering & depth fog
  const shapes = scene.shapes || [];
  const revealCount = Math.max(1, Math.ceil(shapes.length * stages.geometry));
  for (let i = 0; i < Math.min(shapes.length, revealCount); i++) {
    const sh = shapes[i];
    const isStrokeOnly =
      sh.kind === 'line' || sh.kind === 'arc' || sh.fill === false || (sh.kind === 'curve' && !sh.color);
    const mat: ProceduralMaterialKind = sh.material || 'flat';
    const baseColor = sh.color || '#cbd5e1';
    const depth = clamp(sh.depth ?? 0.1, 0, 1);
    const wAmt = (sh.weathering ?? scene.weathering) * stages.weathering;
    const nStr = (sh.normalStrength ?? scene.normalStrength) * stages.texture;
    const alpha = clamp(sh.opacity ?? 1, 0.04, 1);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Layer 2: Directional drop shadow from key light
    if (!isStrokeOnly && sh.shadow !== false && stages.shadow > 0.08 && depth < 0.72) {
      ctx.shadowColor = `rgba(10, 14, 24, ${(scene.sun.shadowStrength * 0.58 * stages.shadow).toFixed(3)})`;
      ctx.shadowBlur = Math.max(2, (6 + (1 - depth) * 10) * stages.shadow);
      ctx.shadowOffsetX = shadowDx * stages.shadow;
      ctx.shadowOffsetY = shadowDy * stages.shadow;
    }

    const needRotate =
      typeof sh.rotation === 'number' &&
      Math.abs(sh.rotation) > 0.2 &&
      sh.kind !== 'ellipse';
    if (needRotate) {
      const cx = (sh.x ?? 0.5) * W + ((sh.w ?? 0) * W) * (sh.kind === 'rect' || sh.kind === 'round_rect' ? 0.5 : 0);
      const cy = (sh.y ?? 0.5) * H + ((sh.h ?? 0) * H) * (sh.kind === 'rect' || sh.kind === 'round_rect' ? 0.5 : 0);
      ctx.translate(cx, cy);
      ctx.rotate((sh.rotation! * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }

    const traced = traceArtworkShapePath(ctx, sh, W, H);
    if (!traced) {
      ctx.restore();
      continue;
    }

    if (!isStrokeOnly) {
      if (stages.texture > 0.08 && mat !== 'flat') {
        fillWithMaterial(
          ctx,
          mat,
          baseColor,
          sunVec,
          scene.sun.color,
          wAmt,
          nStr,
          scene.seed + i * 29,
          fogRgb,
          depth * 0.6,
          effFogDensity,
          0.95
        );
      } else {
        ctx.fillStyle = rgbCss(blendWithFog(baseColor, fogRgb, depth * 0.6, effFogDensity));
        ctx.fill();
      }

      // Layer 4: Subtle sculpted directional shading overlay so portraits/objects have crisp 3D volume
      if (stages.texture > 0.14 && depth < 0.78) {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.save();
        ctx.clip();
        const shadeGrad = ctx.createLinearGradient(
          sunX > W * 0.5 ? W : 0,
          0,
          sunX > W * 0.5 ? 0 : W,
          H
        );
        shadeGrad.addColorStop(0, rgbCss(parseHexColor(scene.sun.color), 0.12 * stages.texture));
        shadeGrad.addColorStop(0.5, 'rgba(0,0,0,0)');
        shadeGrad.addColorStop(1, `rgba(12, 16, 28, ${(0.18 * stages.texture).toFixed(3)})`);
        ctx.fillStyle = shadeGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }

    if (sh.strokeColor || isStrokeOnly) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = rgbCss(
        blendWithFog(sh.strokeColor || baseColor, fogRgb, depth * 0.5, effFogDensity)
      );
      ctx.lineWidth = Math.max(0.8, (sh.strokeWidth ?? 1.8) * (W / 420));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    if (sh.label && stages.geometry > 0.75) {
      const lx = (sh.x ?? (sh.points?.[0]?.x ?? 0.5)) * W;
      const ly = (sh.y ?? (sh.points?.[0]?.y ?? 0.92)) * H;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.fillStyle = sh.strokeColor || '#f8fafc';
      ctx.font = `700 ${Math.max(10, Math.round(W * 0.028))}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sh.label, lx, ly);
    }

    ctx.restore();
  }
}

export function getProceduralPipelineStageLabel(progress: number): string {
  if (progress < 0.14) return '1/8 Procedural Geometry';
  if (progress < 0.28) return '2/8 Procedural Texture';
  if (progress < 0.42) return '3/8 Normal Mapping';
  if (progress < 0.56) return '4/8 Weathering';
  if (progress < 0.70) return '5/8 Instancing';
  if (progress < 0.82) return '6/8 Shadow Mapping';
  if (progress < 0.92) return '7/8 Atmospheric Fog';
  return '8/8 Color Grading';
}

export function renderProceduralSceneToCanvas(
  targetCtx: CanvasRenderingContext2D,
  scene: ProceduralSceneSpec,
  x: number,
  y: number,
  width: number,
  height: number,
  progress = 1,
  dpr = 1
): void {
  if (width < 24 || height < 24) return;
  const clampedP = clamp(progress, 0, 1);
  const scaleDpr = Math.min(1.5, Math.max(1, dpr));
  // Cap internal pixel budget for buttery mobile 60fps
  const W = Math.max(120, Math.min(920, Math.round(width * scaleDpr)));
  const H = Math.max(90, Math.min(620, Math.round(height * scaleDpr)));
  const progressBucket = clampedP >= 0.99 ? 100 : Math.floor(clampedP * 20) * 5;
  const cacheKey = buildSceneCacheKey(scene, W, H, progressBucket);

  let off = sceneRenderCache.get(cacheKey);
  if (!off && typeof document !== 'undefined') {
    off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const ctx = off.getContext('2d');
    if (ctx) {
      const stages = {
        geometry: clamp(clampedP / 0.22, 0.25, 1),
        texture: clamp((clampedP - 0.1) / 0.25, 0, 1),
        weathering: clamp((clampedP - 0.32) / 0.25, 0, 1),
        instancing: clamp((clampedP - 0.45) / 0.26, 0, 1),
        shadow: clamp((clampedP - 0.56) / 0.22, 0, 1),
        fog: clamp((clampedP - 0.68) / 0.2, 0, 1),
        grade: clamp((clampedP - 0.78) / 0.22, 0, 1),
      };

      const fogRgb = parseHexColor(scene.fog.color, [225, 208, 180]);
      const sunVec = {
        x: (scene.sun.x - 0.5) * 1.6,
        y: -(scene.sun.y - 0.35) * 1.3,
        z: 0.72 + Math.sin(scene.sun.elevation) * 0.45,
      };
      const effFogDensity = scene.fog.density * stages.fog;
      const sunX = scene.sun.x * W;
      const sunY = (1 - scene.sun.y) * H;

      if (scene.mode === 'artwork' || (Array.isArray(scene.shapes) && scene.shapes.length > 0 && scene.ridges.length === 0)) {
        renderArtworkShapes8Layers(ctx, scene, W, H, sunVec, fogRgb, stages);
      } else {

      // === LAYER 1: Sky gradient, procedural stars/clouds & Sun disc ===
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.85);
      skyGrad.addColorStop(0, scene.skyTop);
      skyGrad.addColorStop(1, scene.skyHorizon);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H);

      // Night stars (instancing)
      const starGroup = scene.instances.find((g) => g.kind === 'stars');
      if (starGroup && stages.instancing > 0.05) {
        const srng = mulberry32(starGroup.seed ?? scene.seed + 19);
        const sCount = Math.round(starGroup.count * stages.instancing);
        for (let i = 0; i < sCount; i++) {
          const sx = srng() * W;
          const sy = (1 - lerp(starGroup.yMin ?? 0.5, starGroup.yMax ?? 0.99, srng())) * H;
          const sr = 0.5 + srng() * 1.5;
          ctx.fillStyle = `rgba(240, 246, 255, ${(0.25 + srng() * 0.75).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Sun / moon glow + disc
      if (scene.sun.visible) {
        const halo = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, Math.max(W, H) * 0.34);
        halo.addColorStop(0, scene.sun.color);
        halo.addColorStop(0.14, rgbCss(parseHexColor(scene.sun.color), 0.55));
        halo.addColorStop(0.45, rgbCss(parseHexColor(scene.sun.color), 0.14));
        halo.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, W, H);

        ctx.fillStyle = scene.mood === 'night' ? '#eef4ff' : '#fff7df';
        ctx.beginPath();
        ctx.arc(sunX, sunY, Math.max(8, Math.min(W, H) * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }

      // Procedural fBm clouds (instancing)
      const cloudGroup = scene.instances.find((g) => g.kind === 'clouds');
      if (cloudGroup && stages.instancing > 0.05) {
        const crng = mulberry32(cloudGroup.seed ?? scene.seed + 191);
        const cCount = Math.round(cloudGroup.count * stages.instancing);
        for (let i = 0; i < cCount; i++) {
          const cx = lerp(cloudGroup.xMin ?? 0.06, cloudGroup.xMax ?? 0.94, crng()) * W;
          const cy = (1 - lerp(cloudGroup.yMin ?? 0.65, cloudGroup.yMax ?? 0.9, crng())) * H;
          const cw = W * (0.11 + crng() * 0.12) * (cloudGroup.scale ?? 1);
          const ch = cw * (0.22 + crng() * 0.1);
          for (let p = 0; p < 5; p++) {
            const px = cx + (p - 2) * cw * 0.24 + (crng() - 0.5) * cw * 0.08;
            const py = cy + (crng() - 0.5) * ch * 0.3;
            const pr = ch * (0.65 + (p === 2 ? 0.45 : crng() * 0.25));
            const cg = ctx.createRadialGradient(px, py - pr * 0.2, 2, px, py, pr);
            cg.addColorStop(0, rgbCss(mixRgb(parseHexColor('#ffffff'), parseHexColor(scene.skyHorizon), 0.28), 0.72));
            cg.addColorStop(1, rgbCss(fogRgb, 0));
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.ellipse(px, py, pr * 1.45, pr * 0.78, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // === LAYER 2 & 3 & 4 & 7: Procedural Terrain Ridges + Normal-mapped Texture + Atmospheric Fog Ribbons ===
      const sortedRidges = [...scene.ridges].sort((a, b) => b.depth - a.depth);
      sortedRidges.forEach((ridge, rIdx) => {
        const samples = 88;
        ctx.beginPath();
        ctx.moveTo(0, H + 2);
        let peakY = H;
        for (let i = 0; i <= samples; i++) {
          const u = i / samples;
          const n = fbm1D(u * ridge.freq + rIdx * 3.1, ridge.seed ?? scene.seed + rIdx * 31, 5);
          const shaped =
            ridge.ridgeStyle === 'mountain'
              ? Math.pow(n, 1.35) * (0.65 + 0.35 * Math.sin(u * Math.PI))
              : ridge.ridgeStyle === 'dune'
                ? Math.abs(Math.sin(u * Math.PI * ridge.freq + rIdx)) * 0.55 + n * 0.45
                : n;
          const py = (1 - (ridge.height - (1 - shaped) * ridge.amp)) * H;
          if (py < peakY) peakY = py;
          ctx.lineTo(u * W, py);
        }
        ctx.lineTo(W, H + 2);
        ctx.closePath();

        if (stages.texture > 0.08) {
          fillWithMaterial(
            ctx,
            ridge.material || (ridge.depth > 0.55 ? 'rock' : 'grass'),
            ridge.color,
            sunVec,
            scene.sun.color,
            scene.weathering * stages.weathering * (1 - ridge.depth * 0.5),
            scene.normalStrength * stages.texture * (1 - ridge.depth * 0.45),
            (ridge.seed ?? scene.seed) + rIdx * 11,
            fogRgb,
            ridge.depth,
            effFogDensity,
            1.1
          );
        } else {
          ctx.fillStyle = rgbCss(blendWithFog(ridge.color || '#4a6274', fogRgb, ridge.depth, effFogDensity));
          ctx.fill();
        }

        // Optional snow caps on high ridges
        if (ridge.snowLine !== undefined && ridge.snowLine < 1.0 && stages.texture > 0.15) {
          const snowCutY = peakY + H * ridge.amp * (1 - ridge.snowLine);
          ctx.save();
          ctx.clip();
          const sg = ctx.createLinearGradient(0, peakY, 0, snowCutY + 12);
          sg.addColorStop(0, rgbCss(blendWithFog('#eef3f8', fogRgb, ridge.depth * 0.8, effFogDensity), 0.88));
          sg.addColorStop(1, 'rgba(238,243,248,0)');
          ctx.fillStyle = sg;
          ctx.fillRect(0, peakY, W, snowCutY - peakY + 14);
          ctx.restore();
        }

        // Horizontal atmospheric mist ribbon drifting in front of distant ridges
        if (stages.fog > 0.08 && rIdx < scene.fog.ribbons) {
          const mistY = (1 - ridge.height * 0.68) * H;
          const mistH = H * 0.18;
          const mg = ctx.createLinearGradient(0, mistY - mistH, 0, mistY + mistH * 0.6);
          mg.addColorStop(0, rgbCss(fogRgb, 0));
          mg.addColorStop(0.55, rgbCss(fogRgb, clamp(0.42 * effFogDensity * (1 - rIdx * 0.16), 0, 0.58)));
          mg.addColorStop(1, rgbCss(fogRgb, 0));
          ctx.fillStyle = mg;
          ctx.fillRect(0, mistY - mistH, W, mistH * 1.6);
        }
      });

      // === Optional Water Surface with Procedural Normal-mapped Ripples & Sun Reflections ===
      if (typeof scene.waterLevel === 'number') {
        const wy = (1 - scene.waterLevel) * H;
        ctx.beginPath();
        ctx.rect(0, wy, W, H - wy);
        fillWithMaterial(
          ctx,
          'water',
          scene.mood === 'night' ? '#1c3a58' : '#357496',
          sunVec,
          scene.sun.color,
          0,
          scene.normalStrength * 1.15 * stages.texture,
          scene.seed + 503,
          fogRgb,
          0.32,
          effFogDensity * 0.5,
          0.75
        );

        // Specular sun shimmer trail across water
        const srng = mulberry32(scene.seed + 509);
        const shimmerCount = Math.round(42 * Math.max(0.2, stages.grade));
        for (let i = 0; i < shimmerCount; i++) {
          const t = i / shimmerCount;
          const ry = wy + t * (H - wy) * 0.92;
          const rw = (W * 0.04 + t * W * 0.24) * (0.55 + srng() * 0.65);
          const rx = sunX + (srng() - 0.5) * rw * 0.6;
          ctx.fillStyle = rgbCss(parseHexColor(scene.sun.color), clamp(0.55 * (1 - t * 0.65), 0.1, 0.6));
          ctx.fillRect(rx - rw * 0.35, ry, rw * 0.7, Math.max(1, 1.8 * (0.6 + t)));
        }
      }

      // === Foreground Base Ground Plane ===
      const baseGroundY = (1 - (typeof scene.waterLevel === 'number' ? Math.max(0.08, scene.waterLevel * 0.45) : 0.2)) * H;
      if (typeof scene.waterLevel !== 'number') {
        ctx.beginPath();
        ctx.rect(0, baseGroundY, W, H - baseGroundY + 2);
        fillWithMaterial(
          ctx,
          scene.groundColor === '#b57f44' ? 'sand' : 'grass',
          scene.groundColor,
          sunVec,
          scene.sun.color,
          scene.weathering * 0.6 * stages.weathering,
          scene.normalStrength * 0.95 * stages.texture,
          scene.seed + 307,
          fogRgb,
          0.08,
          effFogDensity,
          0.8
        );
      }

      // === LAYER 5 & 6: Depth-sorted Trees, Architecture Elements & Shadows ===
      const backgroundInstances = scene.instances.filter(
        (g) => g.kind === 'trees' || g.kind === 'pines' || g.kind === 'palms'
      );
      if (stages.instancing > 0.05) {
        const sortedBgInst = [...backgroundInstances].sort((a, b) => (b.depth ?? 0.3) - (a.depth ?? 0.3));
        for (const group of sortedBgInst) {
          const irng = mulberry32(group.seed ?? scene.seed + 71);
          const count = Math.max(1, Math.round(group.count * stages.instancing));
          const kind = group.kind as 'trees' | 'pines' | 'palms';
          for (let i = 0; i < count; i++) {
            const ix = lerp(group.xMin ?? 0.04, group.xMax ?? 0.96, irng()) * W;
            const iyNorm = lerp(group.yMin ?? 0.2, group.yMax ?? 0.32, irng());
            const iy = (1 - iyNorm) * H;
            const isz = H * (0.095 + irng() * 0.085) * (group.scale ?? 1) * (1 - (group.depth ?? 0.25) * 0.42);
            drawTreeOrPine(
              ctx,
              kind,
              ix,
              iy,
              isz,
              scene.sun,
              fogRgb,
              group.depth ?? 0.25,
              effFogDensity,
              irng,
              stages.shadow > 0.2 && (group.depth ?? 0.25) < 0.35
            );
          }
        }
      }

      // Hero & secondary elements sorted back -> front
      const sortedElements = [...scene.elements].sort((a, b) => (b.depth ?? 0.2) - (a.depth ?? 0.2));
      for (const el of sortedElements) {
        renderElement(ctx, el, W, H, scene, sunVec, fogRgb, stages);
      }

      // Dense Foreground Instancing (bushes, rocks, grass blades, wildflowers, birds, particles)
      if (stages.instancing > 0.05) {
        for (const group of scene.instances) {
          if (group.kind === 'stars' || group.kind === 'clouds' || group.kind === 'trees' || group.kind === 'pines' || group.kind === 'palms') continue;
          const irng = mulberry32(group.seed ?? scene.seed + 157);
          const count = Math.round(group.count * stages.instancing);
          const d = group.depth ?? 0.08;

          if (group.kind === 'bushes') {
            for (let i = 0; i < count; i++) {
              const bx = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
              const by = (1 - lerp(group.yMin ?? 0.16, group.yMax ?? 0.26, irng())) * H;
              const br = H * (0.025 + irng() * 0.03) * (group.scale ?? 1);
              ctx.fillStyle = rgbCss(blendWithFog(i % 2 === 0 ? '#315d2b' : '#437735', fogRgb, d, effFogDensity));
              ctx.beginPath();
              ctx.ellipse(bx, by, br * 1.45, br * 0.85, 0, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (group.kind === 'rocks') {
            for (let i = 0; i < count; i++) {
              const rx = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
              const ry = (1 - lerp(group.yMin ?? 0.02, group.yMax ?? 0.22, irng())) * H;
              const rr = (2.2 + irng() * 5.2) * (group.scale ?? 1);
              ctx.fillStyle = rgbCss(blendWithFog(i % 3 === 0 ? '#78736c' : '#58544e', fogRgb, d, effFogDensity));
              ctx.beginPath();
              ctx.ellipse(rx, ry, rr * 1.3, rr * 0.72, (irng() - 0.5) * 0.5, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (group.kind === 'grass') {
            ctx.lineCap = 'round';
            for (let i = 0; i < count; i++) {
              const gx = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
              const gyNorm = lerp(group.yMin ?? 0, group.yMax ?? 0.22, irng());
              const gy = (1 - gyNorm) * H;
              const gh = (5 + (1 - gyNorm * 2.5) * 10 + irng() * 8) * (group.scale ?? 1);
              const lean = (irng() - 0.48) * gh * 0.55;
              const colPick = i % 3 === 0 ? '#6fa146' : i % 3 === 1 ? '#477630' : '#365a24';
              ctx.strokeStyle = rgbCss(blendWithFog(colPick, fogRgb, gyNorm * 0.5, effFogDensity), 0.72);
              ctx.lineWidth = Math.max(0.75, 1.4 - gyNorm * 2.2);
              ctx.beginPath();
              ctx.moveTo(gx, gy);
              ctx.quadraticCurveTo(gx + lean * 0.4, gy - gh * 0.55, gx + lean, gy - gh);
              ctx.stroke();
            }
          } else if (group.kind === 'flowers') {
            const palette = ['#fde68a', '#fca5a5', '#f9fafb', '#fdba74', '#e9d5ff'];
            for (let i = 0; i < count; i++) {
              const fx = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
              const fy = (1 - lerp(group.yMin ?? 0.02, group.yMax ?? 0.2, irng())) * H;
              const fr = (1.3 + irng() * 2.2) * (group.scale ?? 1);
              ctx.fillStyle = palette[i % palette.length];
              ctx.beginPath();
              ctx.arc(fx, fy, fr, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (group.kind === 'birds') {
            ctx.strokeStyle = rgbCss(blendWithFog('#1c2430', fogRgb, d, effFogDensity), 0.8);
            for (let i = 0; i < count; i++) {
              const bx = lerp(group.xMin ?? 0.1, group.xMax ?? 0.9, irng()) * W;
              const by = (1 - lerp(group.yMin ?? 0.58, group.yMax ?? 0.88, irng())) * H;
              const bs = (4 + irng() * 6) * (group.scale ?? 1);
              ctx.lineWidth = Math.max(1, bs * 0.16);
              ctx.beginPath();
              ctx.moveTo(bx - bs, by + bs * 0.15);
              ctx.quadraticCurveTo(bx - bs * 0.35, by - bs * 0.45, bx, by);
              ctx.quadraticCurveTo(bx + bs * 0.35, by - bs * 0.45, bx + bs, by + bs * 0.15);
              ctx.stroke();
            }
          } else if (group.kind === 'particles') {
            const pCol = parseHexColor(group.color || scene.sun.color);
            for (let i = 0; i < count; i++) {
              const px = lerp(group.xMin ?? 0, group.xMax ?? 1, irng()) * W;
              const py = (1 - lerp(group.yMin ?? 0.1, group.yMax ?? 0.72, irng())) * H;
              const pr = (0.9 + irng() * 2.1) * (group.scale ?? 1);
              ctx.fillStyle = rgbCss(pCol, 0.28 + irng() * 0.45);
              ctx.beginPath();
              ctx.arc(px, py, pr, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      } // end landscape vs artwork branch

      // === LAYER 8: God-rays, Sun Bloom, Filmic LUT Color Grading, Vignette & Grain ===
      if (stages.grade > 0.05) {
        if (scene.sun.godRays && scene.sun.visible) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = stages.grade * scene.grade.bloom * 0.55;
          for (let r = 0; r < 6; r++) {
            const baseAng = (scene.sun.x > 0.5 ? Math.PI * 0.68 : Math.PI * 0.12) + r * 0.12;
            const len = Math.max(W, H) * 0.95;
            const spread = 0.045;
            const rg = ctx.createLinearGradient(sunX, sunY, sunX + Math.cos(baseAng) * len, sunY + Math.sin(baseAng) * len);
            rg.addColorStop(0, rgbCss(parseHexColor(scene.sun.color), 0.5));
            rg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.moveTo(sunX, sunY);
            ctx.lineTo(sunX + Math.cos(baseAng - spread) * len, sunY + Math.sin(baseAng - spread) * len);
            ctx.lineTo(sunX + Math.cos(baseAng + spread) * len, sunY + Math.sin(baseAng + spread) * len);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }

        // Fast 256-entry filmic S-curve + split-toning + saturation + micro-grain pass
        try {
          const img = ctx.getImageData(0, 0, W, H);
          const data = img.data;
          const lutR = buildGradingLut(lerp(1, scene.grade.contrast, stages.grade), scene.grade.warmth * stages.grade, 'r');
          const lutG = buildGradingLut(lerp(1, scene.grade.contrast, stages.grade), scene.grade.warmth * stages.grade, 'g');
          const lutB = buildGradingLut(lerp(1, scene.grade.contrast, stages.grade), scene.grade.warmth * stages.grade, 'b');
          const sat = lerp(1, scene.grade.saturation, stages.grade);
          const grainAmp = scene.grade.grain * 255 * stages.grade;
          const grng = mulberry32(scene.seed + 991);

          for (let i = 0; i < data.length; i += 4) {
            let r = lutR[data[i]];
            let g = lutG[data[i + 1]];
            let b = lutB[data[i + 2]];
            if (Math.abs(sat - 1) > 0.02) {
              const lum = r * 0.299 + g * 0.587 + b * 0.114;
              r = lum + (r - lum) * sat;
              g = lum + (g - lum) * sat;
              b = lum + (b - lum) * sat;
            }
            if (grainAmp > 0.5) {
              const gn = (grng() - 0.5) * grainAmp;
              r += gn;
              g += gn;
              b += gn;
            }
            data[i] = clamp(Math.round(r), 0, 255);
            data[i + 1] = clamp(Math.round(g), 0, 255);
            data[i + 2] = clamp(Math.round(b), 0, 255);
          }
          ctx.putImageData(img, 0, 0);
        } catch {
          // ignore if canvas readback blocked
        }

        // Camera lens vignette
        if (scene.grade.vignette > 0.02) {
          const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.28, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.56);
          vg.addColorStop(0, 'rgba(0,0,0,0)');
          vg.addColorStop(1, `rgba(10, 12, 18, ${(scene.grade.vignette * stages.grade).toFixed(3)})`);
          ctx.fillStyle = vg;
          ctx.fillRect(0, 0, W, H);
        }
      }
    }

    if (sceneRenderCache.size > 16) {
      const oldest = sceneRenderCache.keys().next().value;
      if (oldest) sceneRenderCache.delete(oldest);
    }
    sceneRenderCache.set(cacheKey, off);
  }

  // Blit cached procedural render cleanly inside rounded chart frame
  targetCtx.save();
  const radius = Math.min(12, width * 0.04, height * 0.04);
  targetCtx.beginPath();
  if (typeof targetCtx.roundRect === 'function') {
    targetCtx.roundRect(x, y, width, height, radius);
  } else {
    targetCtx.rect(x, y, width, height);
  }
  targetCtx.clip();
  if (off) {
    targetCtx.drawImage(off, x, y, width, height);
  }

  // Subtle title plate & pipeline progress label strictly while animating
  if (clampedP < 0.99 && scene.showPipelineBadge !== false) {
    const stageTxt = getProceduralPipelineStageLabel(clampedP);
    targetCtx.font = '700 10px "Plus Jakarta Sans", sans-serif';
    const tw = targetCtx.measureText(stageTxt).width + 16;
    targetCtx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    if (typeof targetCtx.roundRect === 'function') {
      targetCtx.beginPath();
      targetCtx.roundRect(x + 10, y + 10, tw, 22, 6);
      targetCtx.fill();
    } else {
      targetCtx.fillRect(x + 10, y + 10, tw, 22);
    }
    targetCtx.fillStyle = '#fde68a';
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText(stageTxt, x + 18, y + 21);
  }
  targetCtx.restore();

  // Crisp subtle hairline border framing the artwork cleanly against chart candles
  targetCtx.save();
  targetCtx.strokeStyle = 'rgba(255,255,255,0.22)';
  targetCtx.lineWidth = 1;
  targetCtx.beginPath();
  if (typeof targetCtx.roundRect === 'function') {
    targetCtx.roundRect(x, y, width, height, radius);
  } else {
    targetCtx.rect(x, y, width, height);
  }
  targetCtx.stroke();
  targetCtx.restore();
}
