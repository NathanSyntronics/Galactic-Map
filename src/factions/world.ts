// The stored factions (docs/FACTIONS.md): their parameters, read field by field, and new ones.
// (The region a faction grows in is in region.ts, its simulation in sim.ts.)
import { CLASS_KEYS } from '../data/filter';
import { SOLAR_EMPIRE, type FactionDef } from './sim';

/** (Version 1.19 stored other parameters: those are not read.) */
const STORE_KEY = 'galactic-map:factions:v2';
/** Most colonies a faction may be given. */
export const MAX_COLONIES = 1_000_000;
/** At most this many factions (the star shader has as many rim colours). */
export const MAX_FACTIONS = 8;
/** Colours of new factions, in turn (the Solar Empire's first). */
export const FACTION_COLORS = ['#40e0d0', '#ff6b6b', '#ffd84d', '#b58cff', '#7ed957', '#ff9f43', '#4e9bff', '#ff7ac6'];

/** A stored faction, checked field by field (anything missing or malformed: the Solar Empire's). */
export function readDef(v: unknown, base: FactionDef = SOLAR_EMPIRE): FactionDef {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<FactionDef>;
  const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(Math.max(x, lo), hi) : d);
  const str = (x: unknown, d: string) => (typeof x === 'string' && x.trim() ? x.trim() : d);
  const hint = o.homeHint;
  const out: FactionDef = {
    id: str(o.id, base.id),
    name: { en: str(o.name?.en, base.name.en), de: str(o.name?.de, base.name.de) },
    color: typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : base.color,
    home: str(o.home, base.home),
    startYear: Math.round(num(o.startYear, -100_000, 100_000, base.startYear)),
    incomeStep: num(o.incomeStep, 0.001, 1e6, base.incomeStep),
    maxIncome: num(o.maxIncome, 0, 1e9, base.maxIncome),
    targets: Array.isArray(o.targets) ? CLASS_KEYS.filter((k) => o.targets!.includes(k)) : [...base.targets],
    singleOnly: typeof o.singleOnly === 'boolean' ? o.singleOnly : base.singleOnly,
    maxColonies: Math.round(num(o.maxColonies, 1, MAX_COLONIES, base.maxColonies)),
  };
  if (typeof o.homeName === 'string' && o.homeName) out.homeName = o.homeName;
  if (hint && typeof hint === 'object' && typeof hint.path === 'string' && [hint.x, hint.y, hint.z].every((c) => typeof c === 'number' && Number.isFinite(c))) {
    out.homeHint = { path: hint.path, x: hint.x, y: hint.y, z: hint.z };
  }
  return out;
}

export function readDefs(): FactionDef[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const v = JSON.parse(raw) as unknown;
      if (Array.isArray(v)) {
        const defs = v.slice(0, MAX_FACTIONS).map((d) => readDef(d));
        // ids are unique (a malformed one takes a fresh id)
        const seen = new Set<string>();
        defs.forEach((d, k) => {
          if (seen.has(d.id)) d.id = `f${k}-${Date.now()}`;
          seen.add(d.id);
        });
        return defs;
      }
    }
  } catch {
    // storage unavailable or malformed: the default
  }
  return [{ ...SOLAR_EMPIRE, targets: [...SOLAR_EMPIRE.targets] }];
}

export function saveDefs(defs: FactionDef[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(defs));
  } catch {
    // storage unavailable: the factions are not kept
  }
}

/** A new faction with the Solar Empire's parameters, its own name, home and the next free colour. */
export function newFaction(name: string, home: { designation: string; name: string; path: string; x: number; y: number; z: number }, existing: FactionDef[]): FactionDef {
  const used = new Set(existing.map((d) => d.color.toLowerCase()));
  const color = FACTION_COLORS.find((c) => !used.has(c)) ?? FACTION_COLORS[existing.length % FACTION_COLORS.length];
  return {
    ...SOLAR_EMPIRE,
    targets: [...SOLAR_EMPIRE.targets],
    id: `f${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: { en: name, de: name },
    color,
    home: home.designation,
    homeName: home.name,
    homeHint: { path: home.path, x: home.x, y: home.y, z: home.z },
  };
}
