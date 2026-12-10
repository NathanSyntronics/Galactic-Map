import { formatNumber } from './i18n';
export type Lang = 'en' | 'de';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type MissingStyle = 'dim' | 'hide' | 'normal';
export type JumpColor = 'stars' | 'uniform' | 'length';

export interface Settings {
  lang: Lang;
  /** Radius of the visibility sphere around the view centre, in light years. */
  radius: number;
  /** The radius follows the zoom: camera distance / AUTO_RADIUS_RATIO. */
  autoRadius: boolean;
  labels: boolean;
  /** Maximum number of labels on screen. */
  labelCount: number;
  /** Also label stars that only have catalogue designations. */
  labelDesignations: boolean;
  showBrownDwarfs: boolean;
  showWhiteDwarfs: boolean;
  /** Hide stars whose relative distance uncertainty exceeds this (percent); >= 100 disables the filter. */
  maxDistErr: number;
  /** Named stars are shown whatever their distance uncertainty (Betelgeuse, 12.5 %). */
  namedAlways: boolean;
  starSize: number;
  brightness: number;
  saturation: number;
  grid: boolean;
  dropLines: boolean;
  /** Galaxies (docs/GALAXIES.md). */
  galaxies: boolean;
  /** The Milky Way drawn as a model when zoomed out. */
  milkyWay: boolean;
  /** Planets and their orbits (docs/PLANETS.md). */
  planets: boolean;
  /** How fast the planets move: days per second (0: real time, the positions of now). */
  planetSpeed: number;
  /** The spacecraft leaving the Solar System (docs/PROBES.md). */
  probes: boolean;
  /** The habitable zones of the planetary systems drawn. */
  habitableZones: boolean;
  /** A thin rim around the stars with known planets: blue, green with a potentially habitable one. */
  planetMarks: boolean;
  /** The moons of unknown radius (most of the giant planets' small outer moons). */
  unknownMoons: boolean;
  quality: Quality;
  /** Attribute that sets the star colours ('' natural temperature colour). */
  colorBy: string;
  /** Attribute that sets the symbol sizes ('' luminosity, 'uniform'). */
  sizeBy: string;
  /** Stars without a value for colorBy / sizeBy. */
  missingStyle: MissingStyle;
  legend: boolean;
  /** Jump network (docs/JUMP_NETWORK.md). */
  jumps: boolean;
  /** Longest link in light years. */
  jumpRange: number;
  /** Links wanted by faint stars (log L <= -4.5), Sun-like stars and bright stars (log L >= 1.5). */
  jumpFaint: number;
  jumpSun: number;
  jumpBright: number;
  /** Numeric attribute that sets the number of links ('' luminosity). */
  jumpBy: string;
  /** Hub preference: 0 pure distance, higher values serve big stars first. */
  jumpHub: number;
  /** Add the shortest links that join otherwise separate groups. */
  jumpConnect: boolean;
  /** Where jumpConnect looks for a detour first: within this many jump ranges of a pair (steps of 0.5). */
  jumpConnectArea: number;
  jumpColor: JumpColor;
  jumpOpacity: number;
  /** Route costs (network/route JumpCost): exponential k^(d − 1) instead of polynomial d^k. */
  jumpCostExp: boolean;
  /** k of the jump cost: 1 is the length (polynomial) or one per jump (exponential). */
  jumpCostK: number;
  /** Route flyby: seconds per star. */
  flybyStep: number;
  /** The factions (docs/FACTIONS.md) drawn for the year on the clock. */
  factions: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'en',
  radius: 20,
  autoRadius: true,
  labels: true,
  labelCount: 30,
  labelDesignations: true,
  showBrownDwarfs: true,
  showWhiteDwarfs: true,
  maxDistErr: 5,
  namedAlways: true,
  starSize: 4,
  brightness: 1,
  saturation: 1.6,
  grid: true,
  dropLines: true,
  galaxies: true,
  milkyWay: true,
  planets: true,
  planetSpeed: 30,
  probes: true,
  habitableZones: true,
  planetMarks: false,
  unknownMoons: false,
  quality: 'medium',
  colorBy: '',
  sizeBy: '',
  missingStyle: 'dim',
  legend: false,
  jumps: true,
  jumpRange: 9,
  jumpFaint: 2,
  jumpSun: 6,
  jumpBright: 12,
  jumpBy: '',
  jumpHub: 1,
  jumpConnect: true,
  jumpConnectArea: 3,
  jumpColor: 'length',
  jumpOpacity: 0.5,
  jumpCostExp: false,
  jumpCostK: 1,
  flybyStep: 2.5,
  factions: false,
};

/**
 * Planet motion, the stops of its sliders: days per second, from real time (0, the positions of
 * now) to ten years per second.
 */
export const PLANET_SPEEDS: readonly number[] = [0, 1 / 24, 1, 7, 30, 365, 3652.5, 36525, 365250, 3652500, 36525000];
export const PLANET_SPEED_KEYS = [
  'speedReal',
  'speedHour',
  'speedDay',
  'speedWeek',
  'speedMonth',
  'speedYear',
  'speedDecade',
  'speedCentury',
  'speedMillennium',
  'speed10k',
  'speed100k',
] as const;

/** Days per second of a planet speed: 0 is real time, one second per second (from any date). */
export function daysPerSecond(speed: number): number {
  return speed === 0 ? 1 / 86_400 : speed;
}

/** The stop of a planet speed (the nearest one for a value that is none). */
export function planetSpeedStop(speed: number): number {
  let best = 0;
  for (let k = 1; k < PLANET_SPEEDS.length; k++) {
    if (Math.abs(Math.log1p(PLANET_SPEEDS[k]) - Math.log1p(speed)) < Math.abs(Math.log1p(PLANET_SPEEDS[best]) - Math.log1p(speed))) best = k;
  }
  return best;
}

/** Allowed values of the settings with a fixed set of choices. */
const CHOICES: Partial<Record<keyof Settings, readonly unknown[]>> = {
  lang: ['en', 'de'],
  quality: ['low', 'medium', 'high', 'ultra'],
  missingStyle: ['dim', 'hide', 'normal'],
  jumpColor: ['stars', 'uniform', 'length'],
  planetSpeed: PLANET_SPEEDS,
  flybyStep: [0.5, 1, 2.5, 5],
};

/** Range of numeric settings whose controls are sliders with fixed ends. */
const RANGES: Partial<Record<keyof Settings, [number, number]>> = {
  starSize: [0.2, 12],
  jumpRange: [2, 25],
  jumpFaint: [0, 20],
  jumpSun: [0, 20],
  jumpBright: [0, 20],
  jumpHub: [0, 2],
  jumpConnectArea: [1, 6],
  jumpOpacity: [0.05, 1],
  jumpCostK: [0.5, 5],
};

export const QUALITY_BUDGET: Record<Quality, number> = {
  low: 250_000,
  medium: 600_000,
  high: 1_500_000,
  ultra: 4_000_000,
};

/** Down to about 19,000 km (0.00013 AU): the orbits of the innermost moons (Phobos). */
export const RADIUS_MIN = 2e-9;
/** Up to the most distant galaxies (Cosmicflows-4 reaches about 1.5 billion ly). */
export const RADIUS_MAX = 2_000_000_000;

/** Camera distance per light year of radius in the default view (44 ly for 20 ly). */
export const AUTO_RADIUS_RATIO = 2.2;
/** While the radius follows the zoom, it changes once it is off by more than this fraction. */
export const AUTO_RADIUS_STEP = 0.01;

/** Visible radius for a camera distance (radius follows zoom), to three significant digits. */
export function radiusForDistance(distance: number): number {
  const r = Math.min(Math.max(distance / AUTO_RADIUS_RATIO, RADIUS_MIN), RADIUS_MAX);
  return Number(r.toPrecision(3));
}

/** Below this visible radius (ly) the stars are drawn smaller, see starCloseScale. */
export const STAR_CLOSE_RADIUS = 2;

/**
 * Factor of the stars' symbol size at a visible radius: 1 from 2 ly on; below, the symbols shrink a
 * little faster than the view (radius^1.15), so that close pairs (Alpha Centauri A and B, 23 AU
 * apart) separate and planetary orbits stay visible around their star. At 0.001 ly the Sun's
 * symbol is about 20 px across.
 */
export function starCloseScale(radius: number): number {
  return radius >= STAR_CLOSE_RADIUS ? 1 : Math.pow(radius / STAR_CLOSE_RADIUS, 1.15);
}

/** Up to this visible radius the stars are drawn at full brightness (see starDimming). */
export const STAR_DIM_RADIUS = 12_000;

/**
 * Brightness factor of the stars for a visible radius: 1 up to STAR_DIM_RADIUS, then falling
 * steeply (radius^-2.5). The known stars fill a few thousand light years around the Sun; zoomed
 * out further they crowd into fewer and fewer pixels and would outshine the Milky Way and the
 * galaxies.
 */
export function starDimming(radius: number): number {
  return radius <= STAR_DIM_RADIUS ? 1 : Math.pow(STAR_DIM_RADIUS / radius, 2.5);
}

/** Below this brightness factor (a radius of about 57,000 ly) the stars are not drawn at all. */
export const STAR_HIDE_DIMMING = 0.02;

/**
 * The stars are not loaded nor drawn at this visible radius: they have faded out (only the Sun's
 * label stays, see starLabelMode).
 */
export function starsHidden(radius: number): boolean {
  return starDimming(radius) < STAR_HIDE_DIMMING;
}

/**
 * Share of the detail level's star budget loaded at a visible radius: fading stars need fewer of
 * them (√ of the brightness factor, at least a quarter); the stars drawn are brightened by its
 * inverse, so that the faint haze looks the same while far fewer stars are loaded and drawn.
 */
export function starDetail(radius: number): number {
  return Math.max(Math.sqrt(starDimming(radius)), 0.25);
}

/** Which stars are labelled at a visible radius: all, only the Sun (from 50,000 ly), none (from 500,000 ly). */
export function starLabelMode(radius: number): 'all' | 'sun' | 'none' {
  return radius > 500_000 ? 'none' : radius > 50_000 ? 'sun' : 'all';
}

/** Camera distance that shows a radius (radius follows zoom). */
export function distanceForRadius(radius: number): number {
  return radius * AUTO_RADIUS_RATIO;
}

/** The radius for a new camera distance, or null while it is within AUTO_RADIUS_STEP of the current one. */
export function followZoom(radius: number, distance: number): number | null {
  const r = radiusForDistance(distance);
  return Math.abs(r - radius) > AUTO_RADIUS_STEP * radius ? r : null;
}

export const STAR_SIZE_MIN = 0.2;
export const STAR_SIZE_MAX = 12;
const STAR_SIZE_SPAN = Math.log(STAR_SIZE_MAX / STAR_SIZE_MIN);

/** Position (0..1) of a star size on its logarithmic slider. */
export function starSizeToSlider(size: number): number {
  const v = Math.log(size / STAR_SIZE_MIN) / STAR_SIZE_SPAN;
  return Math.min(Math.max(v, 0), 1);
}

/** Star size at a slider position, rounded as displayed: 0.01 below 2×, 0.1 from 2× up. */
export function sliderToStarSize(v: number): number {
  const size = STAR_SIZE_MIN * Math.exp(Math.min(Math.max(v, 0), 1) * STAR_SIZE_SPAN);
  const d = size < 2 ? 100 : 10;
  return Math.min(Math.max(Math.round(size * d) / d, STAR_SIZE_MIN), STAR_SIZE_MAX);
}

/** Display text of a star size ("0.85×", "1.00×", "8.0×"; decimal comma in German). */
export function starSizeText(size: number): string {
  return `${formatNumber(size, size < 2 ? 2 : 1)}×`;
}

const STORAGE_KEY = 'galactic-map:settings:v1';
/** Settings are written this long after the last change (the radius changes while zooming). */
export const SAVE_DELAY_MS = 400;
/** Marker of the stored format that holds only the values that differ from the defaults. */
const STORED_FORMAT = 2;
/**
 * Defaults of the first version, which stored the complete settings: values equal to these were
 * almost certainly never changed by the user, so they give way to the current defaults.
 */
const LEGACY_DEFAULTS: Partial<Settings> = { radius: 50, labelCount: 60 };

type Listener = (s: Settings, changed: (keyof Settings)[]) => void;

/** Defaults of this device: phones and narrow windows start with less detail and fewer labels. */
export function deviceDefaults(narrow: boolean): Settings {
  return narrow ? { ...DEFAULT_SETTINGS, quality: 'low', labelCount: 25 } : { ...DEFAULT_SETTINGS };
}

export class SettingsStore {
  /** Defaults of this device; only values that differ from them are stored. */
  readonly defaults: Settings;
  private state: Settings;
  private listeners: Listener[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Keys changed in this tab since the last write: only these are written. */
  private readonly dirty = new Set<keyof Settings>();

  constructor() {
    this.defaults = deviceDefaults(!!window.matchMedia?.('(max-width: 700px)').matches);
    this.state = { ...this.defaults, ...loadStored() };
    // a pending change is written before the page goes away
    window.addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush();
    });
  }

  get(): Readonly<Settings> {
    return this.state;
  }

  set(patch: Partial<Settings>): void {
    const changed = (Object.keys(patch) as (keyof Settings)[]).filter((k) => patch[k] !== this.state[k]);
    if (changed.length === 0) return;
    this.state = { ...this.state, ...patch };
    for (const k of changed) this.dirty.add(k);
    this.scheduleSave();
    for (const l of this.listeners) l(this.state, changed);
  }

  /** Written once the changes pause, not on every step of a zoom. */
  private scheduleSave(): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  /**
   * Writes a pending change now: only the keys changed in this tab, on top of what is stored, so
   * that a zoom in an older tab keeps the settings another tab changed in the meantime.
   */
  flush(): void {
    if (this.saveTimer === null) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const keys = [...this.dirty];
    this.dirty.clear();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mergeStored(readStoredDiff(), this.state, keys, this.defaults)));
    } catch {
      // storage unavailable (private mode etc.) – settings simply are not persisted
    }
  }

  /**
   * Back to the defaults (the language stays). Every setting counts as changed, so listeners also
   * redo what depends on a value that happened to be the default already (e.g. the camera distance).
   */
  reset(): void {
    const keys = (Object.keys(this.defaults) as (keyof Settings)[]).filter((k) => k !== 'lang');
    this.state = { ...this.defaults, lang: this.state.lang };
    for (const k of keys) this.dirty.add(k);
    this.scheduleSave();
    for (const l of this.listeners) l(this.state, keys);
  }

  subscribe(l: Listener): void {
    this.listeners.push(l);
  }
}

/** Only the values that differ from the defaults are stored, so changed defaults reach every user. */
export function storedForm(s: Settings, defaults: Settings = DEFAULT_SETTINGS): Record<string, unknown> {
  const out: Record<string, unknown> = { v: STORED_FORMAT };
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (s[k] !== defaults[k]) out[k] = s[k];
  }
  return out;
}

/** The stored values with `keys` taken from `state` (dropped where they equal the defaults); other keys stay as stored. */
export function mergeStored(stored: Partial<Settings>, state: Settings, keys: (keyof Settings)[], defaults: Settings): Record<string, unknown> {
  const out: Record<string, unknown> = { v: STORED_FORMAT, ...stored };
  for (const k of keys) {
    if (state[k] === defaults[k]) delete out[k];
    else out[k] = state[k];
  }
  return out;
}

/** Settings from their stored form (current or first version). */
export function parseStored(raw: string | null): Partial<Settings> {
  if (!raw) return {};
  const parsed = JSON.parse(raw) as Partial<Settings> & { v?: number };
  const legacy = parsed.v === undefined;
  const out: Partial<Settings> = {};
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (!(k in parsed) || typeof parsed[k] !== typeof DEFAULT_SETTINGS[k]) continue;
    if (legacy && k in LEGACY_DEFAULTS && parsed[k] === LEGACY_DEFAULTS[k]) continue;
    const choices = CHOICES[k];
    if (choices && !choices.includes(parsed[k])) continue;
    let v = parsed[k];
    const range = RANGES[k];
    if (range && typeof v === 'number') {
      if (!Number.isFinite(v)) continue;
      v = Math.min(Math.max(v, range[0]), range[1]);
    }
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** The stored values as a diff (the first format, which held every setting, reduced to what differs from the defaults). */
function readStoredDiff(): Partial<Settings> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const stored = parseStored(raw);
    if (raw && (JSON.parse(raw) as { v?: number }).v === undefined) {
      for (const k of Object.keys(stored) as (keyof Settings)[]) if (stored[k] === DEFAULT_SETTINGS[k]) delete stored[k];
    }
    return stored;
  } catch {
    return {};
  }
}

function loadStored(): Partial<Settings> {
  try {
    return parseStored(localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
}
