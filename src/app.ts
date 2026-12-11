import { BufferAttribute, Color, MathUtils, Matrix4, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { Navigation } from './controls/navigation';
import { medianJump, tourStart } from './controls/tour';
import { LABELLED_RADIUS, PRECISE_PX, SPRITE_CORE, labelledWins, pickScore } from './controls/pick';
import { TapDetector } from './controls/tap';
import { AttributeStore, valueLabel, type ChangeKind } from './data/attributes';
import { Flag, designationOf, gaiaDr4Of, setVelocityScale, spectralClassOf, type NodeData } from './data/format';
import { hitSet, scanStars, sphereNodes, starMatcher, starsCsv, type FilterCriteria, type FilterHit } from './data/filter';
import { DEFAULT_VELOCITY_SCALE, moveTo, starCoord, starPosition, yearsSinceEpoch, type MovingPoint } from './data/motion';
import { decodeCsv } from './data/csv';
import { NO_LOOKUP, csvNeedsLookup, exportCsv, importCsvAsync, type ImportReport, type StarResolver } from './data/importer';
import { ECLIPTIC_NORTH, galacticToWorld, worldToGalactic } from './data/galactic';
import { hasLinkState, linkParams, readLink, type LinkEnd, type LinkStar, type LinkState } from './data/link';
import {
  HttpError,
  NodeLoader,
  Octree,
  isPermanentError,
  nodeKeyOf,
  retryDelay,
  selectWithMargin,
  type FetchRows,
  type Manifest,
  type OctreeNode,
  type SubManifest,
} from './data/octree';
import { formatLy, formatNumber, getLang, jumpStatsText, localName, setLang, t, type MessageKey } from './i18n';
import { VERSION } from './version';
import { computeJumpLinksAsync, computeNetworkAsync } from './network/links-async';
import {
  MAX_PAIRS,
  MAX_PLACES,
  attributeCapacity,
  computeNetwork,
  jumpMargin,
  linksOfStar,
  networkServes,
  placeOfStar,
  placeSteps,
  type CapacityRule,
  type JumpNetwork,
  type NetworkOptions,
  type PlaceSource,
} from './network/places';
import { boxIntersectsCapsule, segmentDistance } from './network/capsule';
import type { PlaceLink } from './network/jumps';
import type { JumpCost } from './network/route';
import { ROUTE_STORAGE_KEY, RoutePlanner, parseStoredRoute, type RouteEnd, type RouteResult, type StoredRoute, type Waypoint } from './network/planner';
import { JumpLines } from './render/links';
import { DropLines, Marker, PolarGrid } from './render/overlays';
import { RouteLine, fitDistance, routeBounds } from './render/route';
import {
  IMP_SOFT,
  MARK_FACTION,
  MARK_FILTER,
  MAX_FACTION_COLOURS,
  NO_CUT,
  Starfield,
  apparentMag,
  completenessCut,
  computeStyle,
  isStarVisible,
  spritePx,
  starLogL,
  type RenderedNode,
} from './render/starfield';
import {
  BUILTIN_ATTRIBUTES,
  SIZE_LUMINOSITY,
  SIZE_UNIFORM,
  attributeInfo,
  buildPlan,
  hexToRgb,
  numericScale,
  planetClass,
  planetsOf,
  setHabitableHosts,
  valueGetter,
  type Highlight,
  type StylePlan,
} from './render/style';
import {
  QUALITY_BUDGET,
  RADIUS_MAX,
  RADIUS_MIN,
  PLANET_SPEEDS,
  SettingsStore,
  daysPerSecond,
  planetSpeedStop,
  distanceForRadius,
  followZoom,
  type Settings,
  starDimming,
  starLabelMode,
  starDetail,
  starsHidden,
  starCloseScale,
} from './settings';
import { AttributesDialog } from './ui/attributes-dialog';
import { InfoPanel, displayName, type FactionMembership, type JumpGap, type JumpListing, type StarInfo } from './ui/info';
import { GalaxyCard } from './ui/galaxy-card';
import { PlanetCard } from './ui/planet-card';
import { PlanetLayer } from './render/planets';
import { AU_PER_LY, julianDate, loadPlanets, loadSolarEphemeris, moveHosts, planetName, type PlanetCatalogue, type PlanetHost } from './data/planets';
import { GalaxyFlag, galaxyDesignation, galaxyName, galaxyRank, loadGalaxies, type GalaxyCatalogue } from './data/galaxies';
import { GalaxyLayer, milkyWayOpacity } from './render/galaxies';
import { Legend, formatValue, type LegendFaction } from './ui/legend';
import { LabelLayer, TopK, labelUnder, labelledStarNear, milkyWayLabelPos, namedCandidateLimit, onScreen, starPriority, type LabelCandidate } from './ui/labels';
import { SettingsPanel, type GuideSectionKey } from './ui/panel';
import { FilterBox, type FilterAttribute, type FilterRow } from './ui/filter-box';
import { FactionBox, factionName, type FactionChange, type HomeStar } from './ui/faction-box';
import { COLONY, FactionSim, FactionsSim, type FactionDef, type FactionEvent } from './factions/sim';
import { readDefs, saveDefs } from './factions/world';
import { FactionRegion, REGION_DT, REGION_MAX_PLACES, type Ball } from './factions/region';
import { FactionLines } from './render/faction-lines';
import { RouteBox, type RouteNames } from './ui/route-box';
import { CLOCK_MAX_JD, CLOCK_MIN_JD, PlanetTimeControl, formatClockDate, yearOfJd } from './ui/time-control';
import { ProbeCard } from './ui/probe-card';
import { ProbeLayer } from './render/probes';
import { depthOfClipW, scaleClipSpace } from './render/clip';
import { StarBuffer, crowdFactor, halfFloatSupported, minStarAlpha } from './render/star-buffer';
import { MAX_DISCS, MAX_STAR_RADIUS_LY, StarDiscLayer, starRadiusLy, type StarDisc } from './render/star-discs';
import { loadProbes, probePosition, type ProbeCatalogue } from './data/probes';
import { SearchBox, SearchIndex, hitOf, type SearchHit, type SearchTuple } from './ui/search';

interface DownloadsApi {
  save(request: { filename: string; data: string }): Promise<unknown>;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Node path and star index of a StarInfo key ("path:index"). */
/** From this visible radius on, the view is at galaxy scales: centring on a galaxy keeps the zoom. */
const GALAXY_SCALE_RADIUS = 20_000;
/** What the view follows: a star (its node data and index) or a planet or moon. */
type Anchor = { data: NodeData; i: number } | { planet: number };

/** The view follows a star within this fraction of the visible radius of its centre. */
const ANCHOR_FRACTION = 0.02;
/** A typical star speed relative to the Sun (ly/yr, about 50 km/s): when to recompute the jump network. */
const TYPICAL_SPEED = 1.7e-4;
/** Nearly all stars nearby are slower than this (ly/yr, 100 km/s): the nodes to load for a date. */
const DRIFT_SPEED = 3.4e-4;
/** Below this visible radius (ly) stars may be drawn at their true size (see updateStarDiscs). */
const DISC_RADIUS = 0.05;

const SUN_INDEX = new WeakMap<NodeData, number>();

/** Index of the Sun in a node's data (-1 if it is not there). */
function sunIndex(d: NodeData): number {
  let i = SUN_INDEX.get(d);
  if (i === undefined) {
    i = d.flags.findIndex((f) => (f & Flag.SUN) !== 0);
    SUN_INDEX.set(d, i);
  }
  return i;
}

function parseStarKey(key: string): { path: string; i: number } {
  const k = key.lastIndexOf(':');
  return { path: key.slice(0, k), i: Number(key.slice(k + 1)) };
}

/** Settings that change which stars are shown (and so the jump network). */
const VISIBILITY_KEYS: (keyof Settings)[] = ['showBrownDwarfs', 'showWhiteDwarfs', 'maxDistErr', 'namedAlways', 'colorBy', 'sizeBy', 'missingStyle'];
/** Settings that change the jump network (the radius only when the network no longer serves, see networkServes). */
const JUMP_KEYS: (keyof Settings)[] = ['jumps', 'jumpRange', 'jumpFaint', 'jumpSun', 'jumpBright', 'jumpBy', 'jumpHub', 'jumpConnect', 'jumpConnectArea'];
/** The jump network's link settings (its links and the margin they depend on). */
function linkSettings(s: Settings): { range: number; hub: number; kSun: number; connect: boolean; connectArea: number } {
  return { range: s.jumpRange, hub: s.jumpHub, kSun: s.jumpSun, connect: s.jumpConnect, connectArea: s.jumpConnectArea };
}
/** Settings that change the route (besides hiding stars without a value of the data layers). */
const ROUTE_KEYS: (keyof Settings)[] = [
  'jumpRange',
  'jumpFaint',
  'jumpSun',
  'jumpBright',
  'jumpBy',
  'jumpHub',
  'jumpConnect',
  'jumpConnectArea',
  'showBrownDwarfs',
  'showWhiteDwarfs',
  'maxDistErr',
  'namedAlways',
  'missingStyle',
  'jumpCostExp',
  'jumpCostK',
];
/** The route is computed again this long after the last change of a setting (sliders change continuously). */
const ROUTE_DELAY_MS = 400;
/**
 * Most data the filter loads for its sphere (beyond it: the most luminous stars only): the 300 ly
 * around the Sun take 39 MB (630,000 stars in the nodes that reach into it), 1000 ly 166 MB.
 */
const FILTER_MAX_BYTES = 48e6;
/**
 * Most data loaded for one ball of a faction's region (its places come from all of it): a ball of
 * 104 ly around the Sun takes about 13 MB.
 */
const FACTION_MAX_BYTES = 100e6;
/** Colours of the stars of a faction's region (not needed: placeSteps reads the sizes). */
const NO_COLOURS = new Uint8Array(0);
/** Most candidate pairs of a ball of a faction's region (far more than a ball has with the default range: a limit for very long jumps). */
const FACTION_MAX_PAIRS = 8_000_000;
/** A change of the jump network's settings rebuilds the factions' networks this long after the last one. */
const FACTION_DELAY_MS = 800;
/** The factions' rims and links are drawn again at most this often while their systems change. */
const FACTION_DRAW_MS = 150;
/**
 * Time per frame (ms) the factions' simulation may take: a fast clock (100 years a second) or a jump
 * far ahead is caught up over the next frames, and the map shows the last year simulated meanwhile.
 */
const FACTION_FRAME_MS = 6;

/**
 * One faction's run: its region (balls of the jump network, the first around its home) and its
 * simulation (docs/FACTIONS.md).
 */
interface FactionRun {
  def: FactionDef;
  centre: Vector3;
  /** The home star in the node data. */
  home: { path: string; index: number } | null;
  region: FactionRegion | null;
  /** Its first ball is linked: the simulation can start. */
  linked: boolean;
  /** The ball being added (the first one, or where its search reached the edge), and its nodes. */
  ball: Ball | null;
  nodes: OctreeNode[];
  /** Nodes of the ball loaded so far. */
  loaded: number;
  sim: FactionSim | null;
  /** Events drawn (those up to the year on the clock), and of them colonies and stations. */
  shown: number;
  colonies: number;
  stations: number;
  /** A ball is being added after the first (its search reached the edge; the simulation waits). */
  growing: boolean;
  /** The ball's network is being computed. */
  building: boolean;
  /** Its region has its most places (REGION_MAX_PLACES): it grows no more. */
  full: boolean;
  error: 'noHome' | 'network' | null;
}

/** Units of the built-in attributes in the filter's list. */
const BUILTIN_UNITS: Record<string, string> = { '@teff': 'K', '@lum': 'L☉', '@absmag': 'mag', '@disterr': '%' };
/** Their decimals in the list (temperatures in whole kelvin, uncertainties in steps of 0.5 %). */
const BUILTIN_DIGITS: Record<string, number> = { '@teff': 0, '@absmag': 2, '@disterr': 1 };
/** Stars the filter found that get a label candidate (the nearest to the view centre). */
const FILTER_LABELS = 60;
/** Their name rank at most (as Bayer names): labelled ahead of the other unnamed stars. */
const FILTER_LABEL_RANK = 2;
/** Two taps within this time and 30 px make a double-tap. */
const DOUBLE_TAP_MS = 350;


function readStoredRoute(): StoredRoute | null {
  try {
    return parseStoredRoute(localStorage.getItem(ROUTE_STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveRoute(r: StoredRoute): void {
  try {
    if (r.from || r.to) localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(r));
    else localStorage.removeItem(ROUTE_STORAGE_KEY);
  } catch {
    // storage unavailable: the route is simply not kept
  }
}

export class App {
  private readonly store = new SettingsStore();
  private readonly attrs = new AttributeStore();
  private stylePlan: StylePlan;
  private styleDirty = false;
  private lastStyle = 0;
  private readonly legend: Legend;
  private attrDialog: AttributesDialog | null = null;
  /** The site's own attribute dataset (public/user/attributes.csv), once downloaded. */
  private siteData: string | null = null;
  /** True if the site has a dataset of its own (it may not be downloaded yet). */
  private siteDataAvailable = false;
  private systemPrimaries: Promise<Map<number, string>> | null = null;
  private saveWarned = false;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly nav: Navigation;
  private readonly starfield: Starfield;
  /** The stars' light in a half-float buffer, composited with a soft shoulder (null: drawn directly). */
  private readonly starBuffer: StarBuffer | null;
  private readonly grid = new PolarGrid();
  private readonly dropLines = new DropLines();
  private readonly selMarker = new Marker(0xffc861, 30);
  private readonly jumpLines = new JumpLines();
  private readonly planner: RoutePlanner<OctreeNode>;
  private readonly routeLine = new RouteLine();
  private readonly routeBox: RouteBox;
  private readonly timeControl: PlanetTimeControl;
  /** Nodes the route planner waits for (requested in addition to the view's). */
  private routeNodes: OctreeNode[] = [];
  /** The Filter tab (criteria, list). */
  private readonly filterBox = new FilterBox();
  /**
   * The filter searched or shown: its criteria and centre, the nodes of its sphere (requested in
   * addition to the view's while it loads), then the stars found (gold rims, drawn also in nodes
   * the view does not draw: `filterPaths`).
   */
  private filterRun: {
    token: number;
    criteria: FilterCriteria;
    centre: Vector3;
    nodes: OctreeNode[];
    complete: boolean;
    done: boolean;
    failed: number;
    hits: FilterHit[];
    set: Map<string, Set<number>>;
  } | null = null;
  private filterToken = 0;
  /** Nodes drawn only for the stars the filter found. */
  private filterPaths = new Set<string>();
  /** The factions (docs/FACTIONS.md): their parameters, runs, rims and links. */
  private factionDefs: FactionDef[] = readDefs();
  private readonly factionBox: FactionBox;
  private readonly factionLines = new FactionLines();
  /** Ends of a faction's jump being drawn (drawFactionEvent). */
  private readonly jumpFrom: MovingPoint = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private readonly jumpTo: MovingPoint = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private factionRuns: FactionRun[] = [];
  private factionToken = 0;
  /** The factions' networks are computed one after the other. */
  private factionBuild: Promise<void> = Promise.resolve();
  /** The factions' simulations, run together (null until every network is there). */
  private factionSims: FactionsSim | null = null;
  /** Rim code per star of the factions' systems drawn (see MARK_FACTION). */
  private factionMarks = new Map<string, Uint8Array>();
  /** The selected star's faction as its card shows it (its rim code, '' none). */
  private factionCardKey = '';
  /** Nodes drawn (also) for the factions' systems. */
  private factionPaths = new Set<string>();
  private factionTimer = 0;
  private factionStatusYear = NaN;
  /** When the factions' rims and links were last drawn (at most every FACTION_DRAW_MS while the time runs fast). */
  private lastFactionDraw = 0;
  /** The route drawn: the planner's last result. */
  private route: RouteResult | null = null;
  /**
   * A route is drawn and the visible radius is larger than three jump ranges: only the route is
   * drawn, the jump network is neither drawn nor computed (docs/ROUTES.md).
   */
  private routeOnly = false;
  /** The completeness cut of the frame (see updateImpCut). */
  private impCut = NO_CUT;
  /** Star nodes drawn this frame (none at galaxy scales: the star buffer is skipped). */
  private starNodesDrawn = 0;
  /** The route end a double tap chooses: the other one than the route was begun with (null: the missing one). */
  private routeTapEnd: 'from' | 'to' | null = null;
  /** The jump network needs to be recomputed. */
  private jumpDirty = true;
  /** Generation of the latest network computation; that of the one still in the worker, or 0. */
  private jumpGen = 0;
  private jumpPending = 0;
  /** The radius changed or the selection lost nodes: recomputed only if the network no longer serves. */
  private jumpCheck = false;
  private lastJump = -Infinity;
  /** Duration of the last network computation (ms); recomputations are spaced by a multiple of it. */
  private jumpCost = 0;
  /** Time of the last view change; a slow network computation waits until the view rests. */
  private lastViewChange = -Infinity;
  /** Time of the last radius change (zoom while the radius follows it). */
  private lastRadiusChange = -Infinity;
  /** The level of detail holds all stars of the network region (not cut by the point budget). */
  private jumpRegion = false;
  /**
   * The last network exceeded the limits: the level of detail goes back to the visible sphere
   * until a setting changes, the radius shrinks by 10 % or the view centre moves by more than the radius.
   */
  private jumpBlocked: { kind: 'places' | 'pairs'; centre: Vector3; radius: number } | null = null;
  /** The radius is being set from the zoom (radius follows zoom), not by the user. */
  private followingZoom = false;
  /** Stable number per octree node path (tie-break keys of the network). */
  private readonly labels: LabelLayer;
  private readonly panel: SettingsPanel;
  private readonly info: InfoPanel;
  private readonly searchIndex = new SearchIndex();
  private readonly search: SearchBox;
  private readonly status: HTMLElement;
  private readonly loadingEl: HTMLElement;
  /** Message shown in the loading box (kept so a language switch shows the same message). */
  private loadingKey: MessageKey = 'loading';
  private readonly menuBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly shareBtn: HTMLButtonElement;
  private readonly dialog: HTMLDialogElement;
  private readonly baseUrl: string;

  private manifest: Manifest | null = null;
  private octree: Octree | null = null;
  private loader: NodeLoader | null = null;
  /** The search index load (true: loaded); reset after a failure, so the next use tries again. */
  private searchLoaded: Promise<boolean> | null = null;
  private selected: StarInfo | null = null;
  /** A star to select once its node arrives (from the search, or a shared link: checked by designation). */
  private pendingSelect: (SearchHit & { link?: boolean }) | null = null;
  /** A shared link's selection and route, until the star data is there to apply them. */
  private pendingLink: LinkState | null = null;
  /** While a shared link is being applied, the address keeps it (the hash is not rewritten). */
  private linkApplying = false;
  /** The planet speed control is shown. */
  private timeShown = false;

  private lodDirty = true;
  private lastLod = 0;
  /** The visible sphere the level of detail last chose the nodes for. */
  private lodSphere: { target: Vector3; radius: number } | null = null;
  private candidatesDirty = true;
  private lastCandidates = 0;
  private selectedPaths = new Set<string>();
  private inView = 0;
  /** Of them, those the level of detail draws anyway (not only as a faction's or the filter's): the faint stars' brightness follows their number. */
  private litInView = 0;
  private lastTime = performance.now();
  /**
   * The moment the clock is read for (performance.now() at the start of the frame): everything a
   * frame draws (the stars' motion, the planets, the spacecraft, the view that follows one of them)
   * is for one and the same date, also while the clock races.
   */
  private frameNow = performance.now();
  private hashTimer = 0;
  private lastTap = { time: 0, x: 0, y: 0 };
  /** Galaxies (docs/GALAXIES.md): loaded when the view first reaches galaxy scales or the search is used. */
  private readonly galaxyLayer = new GalaxyLayer();
  private galaxyLoad: Promise<GalaxyCatalogue | null> | null = null;
  private galaxySearchAdded = false;
  private selectedGalaxy: number | null = null;
  private galaxyCard!: GalaxyCard;
  /** Planets (docs/PLANETS.md): loaded when the view comes close to the stars or the search is used. */
  private readonly planetLayer = new PlanetLayer();
  /** Years since the positions' epoch the stars were last moved to (NaN: not yet). */
  private motionDt = NaN;
  /** The star or planet the view is centred on, followed as it moves. */
  private anchor: Anchor | null = null;
  /** The Julian date of motionDt. */
  private motionJd = NaN;
  /** The flight to a followed star or planet ends exactly at it (set by follow). */
  private anchorSnap = false;
  private anchorChecked = 0;
  private anchorFlights = 0;
  /** When the stars' positions on the CPU were last moved (performance.now()). */
  private lastMove = -Infinity;
  /** Years since the epoch the jump network was last computed for. */
  private jumpDt = 0;
  /** Years since the epoch the route was last planned for. */
  private routeDt = NaN;
  /** How far the stars may have drifted at the last node selection (ly). */
  private lodDrift = 0;
  /** The nearest stars at their true size, close up. */
  private readonly starDiscs = new StarDiscLayer();
  private planetLoad: Promise<PlanetCatalogue | null> | null = null;
  /** The spacecraft leaving the Solar System (docs/PROBES.md). */
  private readonly probeLayer = new ProbeLayer();
  private probeLoad: Promise<ProbeCatalogue | null> | null = null;
  private selectedProbe: number | null = null;
  private probeSearchAdded = false;
  private planetSearchAdded = false;
  private selectedPlanet: number | null = null;
  /** A star picked in the search whose node was not loaded: flown to at its rounded position. */
  private searchTarget: { hit: SearchHit; pos: Vector3 } | null = null;
  private planetCard!: PlanetCard;
  private probeCard!: ProbeCard;
  /** The date the planets are drawn for: `jd` at the moment `ms`, advancing `speed` days per second. */
  private readonly planetClock = { jd: julianDate(Date.now()), ms: performance.now(), speed: 0 };
  /** Galaxies inside the visible sphere (status line). */
  private galaxiesInView = 0;
  private readonly viewProj = new Matrix4();

  constructor(private readonly container: HTMLElement) {
    // the star data may live elsewhere (object storage for large datasets, docs/SCALING.md)
    const dataUrl = (import.meta.env.VITE_DATA_URL as string | undefined) || `${import.meta.env.BASE_URL}data/`;
    this.baseUrl = dataUrl.endsWith('/') ? dataUrl : `${dataUrl}/`;
    setLang(this.store.get().lang);
    document.title = t('appTitle');

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(new Color(0x02040b));
    this.renderer.domElement.className = 'gl-canvas';
    container.appendChild(this.renderer.domElement);

    this.camera = new PerspectiveCamera(55, 1, 0.001, 1e6);
    this.nav = new Navigation(this.camera, this.renderer.domElement);
    // the user's attributes arrive from the browser's storage shortly after the start (loadAttributes)
    this.stylePlan = this.planOf(this.store.get());
    this.starfield = new Starfield(
      () => this.store.get(),
      () => this.stylePlan,
    );

    this.starBuffer = halfFloatSupported(this.renderer) ? new StarBuffer(this.starfield.group) : null;
    this.scene.add(
      this.galaxyLayer.milkyWay,
      this.galaxyLayer.group,
      this.planetLayer.group,
      this.starDiscs.group,
      this.probeLayer.group,
      this.grid.group,
      this.dropLines.lines,
      this.jumpLines.group,
      this.factionLines.group,
      this.routeLine.group,
      this.starBuffer ? this.starBuffer.quad : this.starfield.group,
      this.selMarker.points,
    );

    this.labels = new LabelLayer(container);

    // --- UI chrome. The settings panel does not subscribe to the store itself: settingsChanged()
    // switches the language first and then lets the panel re-render.
    const top = el('header', 'topbar');
    const menuBtn = el('button', 'icon-btn menu-btn', '☰');
    menuBtn.setAttribute('aria-label', t('settings'));
    menuBtn.addEventListener('click', () => this.panel.toggle());
    this.menuBtn = menuBtn;
    const title = el('div', 'app-title', t('appTitle'));
    top.append(menuBtn, title);
    container.appendChild(top);
    this.search = new SearchBox(top, this.searchIndex);
    // a link to what is on screen: view, selection, route
    const shareBtn = el('button', 'icon-btn share-btn');
    shareBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
    shareBtn.setAttribute('aria-label', t('shareLink'));
    shareBtn.title = t('shareLink');
    shareBtn.addEventListener('click', () => void this.share());
    this.shareBtn = shareBtn;
    top.appendChild(shareBtn);
    const helpBtn = el('button', 'icon-btn help-btn', '?');
    helpBtn.setAttribute('aria-label', t('help'));
    helpBtn.addEventListener('click', () => this.showHelp());
    this.helpBtn = helpBtn;
    top.appendChild(helpBtn);

    // while it is open, a press anywhere beside the panel only closes it; the wheel still zooms
    this.panel = new SettingsPanel(container, this.store, this.attrs);
    this.panel.onScrimWheel = (e) => this.renderer.domElement.dispatchEvent(new WheelEvent('wheel', e));
    this.panel.onManageAttributes = () => this.showAttributes();
    this.panel.onGoTo = (where) => (where === 'earth' ? this.goToEarth() : where === 'galaxy' ? this.goToGalaxy() : this.goToSun());
    this.panel.onHelp = () => this.showHelp();
    this.panel.onAbout = () => this.showAbout();
    this.panel.onSources = () => this.showSources();
    this.panel.onGuide = (section) => void this.showGuide(section);
    this.panel.setFilterContent(this.filterBox.root);
    this.filterBox.attributes = () => this.filterAttributes();
    this.filterBox.render();
    this.filterBox.onRun = (c) => void this.runFilter(c);
    this.filterBox.onClear = () => this.clearFilter();
    this.filterBox.onPick = (row) => this.pickFilterRow(row);
    this.filterBox.onCsv = (rows, attrName) => void this.exportFilter(rows, attrName);
    this.factionBox = new FactionBox(this.factionDefs, this.store.get().factions);
    this.panel.setFactionContent(this.factionBox.root);
    // (the legend shows the factions' figures: switched on with them)
    this.factionBox.onShown = (v) => this.store.set(v ? { factions: true, legend: true } : { factions: false });
    this.factionBox.selectedStar = () => this.selectedHome();
    this.factionBox.resolveStar = (text) => this.resolveHome(text);
    this.factionBox.onChange = (defs, change) => this.factionsChanged(defs, change);
    this.filterBox.onDim = () => {
      this.stylePlan = this.planOf(this.store.get());
      this.styleDirty = true;
    };

    this.info = new InfoPanel(container, this.attrs);
    this.catchSecondTap(this.info.root);
    this.galaxyCard = new GalaxyCard(container);
    this.catchSecondTap(this.galaxyCard.root);
    this.galaxyCard.onClose = () => this.select(null);
    this.galaxyCard.onFlyTo = (i) => this.flyToGalaxy(i);
    this.planetCard = new PlanetCard(container);
    this.catchSecondTap(this.planetCard.root);
    this.planetCard.onClose = () => this.select(null);
    this.planetCard.onFlyTo = (i) => this.centrePlanet(i);
    this.probeCard = new ProbeCard(container);
    this.catchSecondTap(this.probeCard.root);
    this.probeCard.onClose = () => this.select(null);
    this.probeCard.onFlyTo = (i) => this.flyToProbe(i);
    this.info.onManageAttributes = () => this.showAttributes();
    this.info.onClose = () => this.select(null);
    this.info.onFlyTo = (info) => this.nav.flyTo(info.pos);
    this.info.onShowPlanets = (info) => {
      void this.ensurePlanets().then(() => this.flyToSystem(info.key));
    };
    this.info.jumpsOf = (info) => this.jumpListing(info);
    this.info.factionOf = (info) => this.factionOfStar(info);
    this.info.onJumpGap = (info, gap) => this.jumpGap(info, gap);
    this.info.onRoute = (info, end) => {
      // a route begun with this end: double taps choose the other one (see doubleTapStar)
      const other = end === 'from' ? 'to' : 'from';
      if (!this.planner[other]) this.routeTapEnd = other;
      this.planner.setEnd(end, this.routeEnd(info));
    };

    // bottom left: the route box above the legend
    const stack = el('div', 'bottom-left');
    container.appendChild(stack);
    this.catchSecondTap(stack);
    this.routeBox = new RouteBox(stack);
    this.legend = new Legend(stack);
    // the planets' speed, on top while a planetary system is to be seen
    this.timeControl = new PlanetTimeControl(stack);
    this.timeControl.onChange = (speed) => this.store.set({ planetSpeed: speed });
    this.timeControl.onNow = () => this.setClock(julianDate(Date.now()));
    this.timeControl.onDate = (jd) => this.setClock(jd);
    // a typed year: the same day and time of day in that year
    this.timeControl.onYear = (year) => {
      const jd = this.planetJd();
      this.setClock(jd + (year - yearOfJd(jd)) * 365.25);
    };
    this.timeControl.set(this.store.get().planetSpeed);
    this.legend.onClose = () => this.store.set({ legend: false });
    this.planner = new RoutePlanner<OctreeNode>(
      {
        root: () => this.octree?.root ?? null,
        node: (path) => this.octree?.nodes.get(path),
        reach: async (path) => void (await this.reachNode(path)),
        expand: async (a, b, r) => {
          const oct = this.octree;
          if (oct) await oct.expandWhere((n) => boxIntersectsCapsule(n.box, a, b, r), this.fetchRows);
        },
        want: (nodes) => {
          this.routeNodes = nodes;
          this.lodDirty = true;
        },
        data: (path) => this.loader?.get(path),
        failed: (path) => this.loader?.hasFailed(path) ?? false,
        retry: (path) => this.loader?.retry(path),
        options: () => {
          const s = this.store.get();
          return {
            ...linkSettings(s),
            capacity: this.capacityRule(s),
            cost: { exp: s.jumpCostExp, k: s.jumpCostK },
          };
        },
        style: (data, colors, sizes) => computeStyle(data, this.store.get(), this.stylePlan, colors, sizes),
        fresh: (data) => {
          if (data.vel && Number.isFinite(this.motionDt) && data.movedTo !== this.motionDt) moveTo(data, this.motionDt);
        },
        nodeKey: (path) => this.nodeKey(path),
        // an exact lookup (find() would also take other spellings); a failed index load is reported
        find: async (designation) => {
          if (!(await this.loadSearch())) throw new Error('search index unavailable');
          const e = this.searchIndex.byPrimary(designation);
          return e ? { path: e[2], index: e[3] } : null;
        },
        save: saveRoute,
      },
      readStoredRoute(),
    );
    this.planner.onChange = () => this.routeChanged();
    this.routeBox.onSwap = () => {
      if (this.routeTapEnd) this.routeTapEnd = this.routeTapEnd === 'from' ? 'to' : 'from';
      this.planner.swap();
    };
    this.routeBox.onMode = (mode) => this.planner.setMode(mode);
    this.routeBox.onRemove = () => {
      this.routeTapEnd = null;
      this.planner.clear();
    };
    this.routeBox.onRetry = () => this.planner.retry();
    this.routeBox.onShowAll = () => this.showWholeRoute();
    this.routeBox.onPick = (k) => this.pickWaypoint(k);
    this.routeBox.onFlyby = () => this.toggleFlyby();
    this.routeBox.onFlybyStep = (sec) => {
      this.store.set({ flybyStep: sec });
      this.nav.setTourStep(sec);
    };
    this.routeBox.setFlybyStep(this.store.get().flybyStep);
    this.nav.onTourStep = (k) => {
      const w = this.route?.waypoints[k];
      this.routeBox.setFlyby(w ? { index: k, name: this.routeNames.waypoint(w) } : null);
      this.candidatesDirty = true;
    };
    this.nav.onTourEnd = () => {
      this.routeBox.setFlyby(null);
      this.candidatesDirty = true;
    };
    this.placeAboveCard();

    this.updateLegend();
    this.attrs.subscribe((kind) => this.attributesChanged(kind));
    this.attrs.onSaveError = () => {
      if (this.saveWarned) return;
      this.saveWarned = true;
      this.toast(t('saveFailed'));
    };

    this.status = el('div', 'status');
    container.appendChild(this.status);
    this.loadingEl = el('div', 'loading', t('loading'));
    container.appendChild(this.loadingEl);
    this.dialog = el('dialog', 'dialog');
    container.appendChild(this.dialog);
    this.closeOnBackdrop(this.dialog);

    this.search.onPick = (hit) => this.pickSearch(hit);
    this.search.loadIndex = () => this.loadSearch();

    this.nav.onChange = () => {
      this.lastViewChange = performance.now();
      this.lodDirty = true;
      this.candidatesDirty = true;
      this.scheduleHash();
    };
    this.nav.onShortcut = (key, e) => this.shortcut(key, e);

    this.store.subscribe((s, changed) => this.settingsChanged(s, changed));
    this.setupPointer();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('hashchange', () => this.applyHash());
    this.resize();
    this.applySettings(this.store.get());
    this.applyHash(true);
    this.routeChanged();
  }

  async start(): Promise<void> {
    try {
      this.manifest = await this.fetchManifest();
      setVelocityScale(this.manifest.velocityScale ?? DEFAULT_VELOCITY_SCALE);
    } catch (err) {
      console.error(err);
      this.showLoadError(err instanceof HttpError && err.status === 404 ? 'noData' : 'loadError');
      this.loop();
      return;
    }
    this.octree = new Octree(this.manifest);
    // nodes of a sub-manifest (large datasets): the selection can look below the node now
    this.octree.onAdded = () => {
      this.lodDirty = true;
      this.planner.nodeArrived();
    };
    this.loader = new NodeLoader(this.baseUrl, this.manifest.packs);
    this.loader.onLoaded = (node, data) => this.nodeLoaded(node, data);
    this.loader.onEvicted = (path) => {
      if (this.starfield.get(path)?.points.visible) this.jumpDirty = true;
      this.starfield.remove(path);
    };
    this.loader.onFailed = (node) => this.nodeFailed(node);
    if (this.store.get().factions) this.rebuildFactions();
    this.lodDirty = true;
    if (this.pendingLink) void this.applyLink(this.pendingLink);
    if (this.needsPlanets(this.store.get())) void this.ensurePlanets();
    // a route kept from the last visit
    this.planner.invalidate();
    this.loop();
    void this.loadAttributes();
  }

  // ------------------------------------------------------------------ user attributes

  /**
   * The visitor's own attributes from the browser's storage, or else the site's dataset. For
   * visitors with data of their own, the site's dataset (several MB) is only looked for, and
   * fetched when they go back to it.
   */
  private async loadAttributes(): Promise<void> {
    let stored = null;
    try {
      stored = await this.attrs.readStored();
    } catch (err) {
      console.warn('stored attributes unavailable', err);
    }
    if (stored) {
      this.attrs.load(stored);
      await this.probeSiteData();
    } else if (await this.fetchSiteData()) await this.applySiteData();
  }

  private siteDataUrl(): string {
    return `${import.meta.env.BASE_URL}user/attributes.csv`;
  }

  /** Whether the site has a dataset of its own (without downloading it). */
  private async probeSiteData(): Promise<void> {
    try {
      const res = await fetch(this.siteDataUrl(), { method: 'HEAD' });
      // dev servers answer unknown paths with the app page; hosts without HEAD: look when asked
      this.siteDataAvailable = res.status === 405 || res.status === 501 || (res.ok && !/html/i.test(res.headers.get('content-type') ?? ''));
    } catch (err) {
      console.warn('site attributes unavailable', err);
    }
  }

  /** Downloads the site's dataset; false if it has none. */
  private async fetchSiteData(): Promise<boolean> {
    if (this.siteData) return true;
    try {
      const res = await fetch(this.siteDataUrl());
      if (!res.ok) return false;
      const text = await res.text();
      // dev servers answer unknown paths with the app page
      if (/^\s*</.test(text)) return false;
      this.siteData = text;
      this.siteDataAvailable = true;
      return true;
    } catch (err) {
      console.warn('site attributes unavailable', err);
      return false;
    }
  }

  private async applySiteData(): Promise<void> {
    if (!this.siteData) return;
    const text = this.siteData;
    // a dataset with exact keys (the shipped one) needs neither the search index nor systems.json
    const resolver = csvNeedsLookup(text) ? await this.resolver() : NO_LOOKUP;
    // the site dataset is not saved as the visitor's own data: site updates keep reaching them;
    // imported in steps, so that the map stays smooth while 200,000 values arrive
    await this.attrs.withoutSaving(async () => {
      this.attrs.load({ v: 1, defs: [], values: {} }, false);
      await importCsvAsync(text, this.attrs, resolver);
    });
  }

  /** Name and designation lookup for CSV imports (loads the search index and systems.json). */
  private async resolver(): Promise<StarResolver> {
    await this.loadSearch();
    if (!this.systemPrimaries) {
      this.systemPrimaries = (async () => {
        const m = new Map<number, string>();
        try {
          const res = await fetch(`${this.baseUrl}systems.json`);
          if (res.ok) {
            const sys = (await res.json()) as Record<string, unknown[]>;
            for (const [k, v] of Object.entries(sys)) if (typeof v[6] === 'string') m.set(Number(k), v[6]);
          }
        } catch (err) {
          console.warn('systems.json unavailable', err);
        }
        return m;
      })();
    }
    const primaries = await this.systemPrimaries;
    return {
      star: (key) => {
        const e = this.searchIndex.find(key);
        return e && e[9] ? { designation: e[9], system: e[10] ?? -1 } : null;
      },
      systemPrimary: (sid) => primaries.get(sid) ?? null,
    };
  }

  private attributesChanged(kind: ChangeKind): void {
    const s = this.store.get();
    if (kind === 'labels') {
      // names and value labels in other languages: only the texts change
      this.panel.attributesChanged();
      this.filterBox.render();
      this.updateLegend();
      if (!this.info.editing) this.info.rerender(this.nav.target);
      return;
    }
    if (kind === 'defs') {
      // a deleted (or retyped) attribute no longer colours or sizes the map
      const patch: Partial<Settings> = {};
      if (s.colorBy && !attributeInfo(s.colorBy, this.attrs)) patch.colorBy = '';
      const size = s.sizeBy !== SIZE_LUMINOSITY && s.sizeBy !== SIZE_UNIFORM ? attributeInfo(s.sizeBy, this.attrs) : undefined;
      if (size === null || (size && size.type !== 'number')) patch.sizeBy = SIZE_LUMINOSITY;
      if (s.jumpBy && attributeInfo(s.jumpBy, this.attrs)?.type !== 'number') patch.jumpBy = '';
      if (Object.keys(patch).length) this.store.set(patch);
      this.panel.attributesChanged();
    }
    this.stylePlan = this.planOf(this.store.get());
    this.styleDirty = true;
    this.filterBox.render();
    // capacities by attribute and hidden stars
    this.jumpDirty = true;
    this.planner.styleChanged();
    if (s.jumpBy || s.missingStyle === 'hide') this.planner.invalidate(ROUTE_DELAY_MS);
    if (this.jumpBlocked && s.missingStyle === 'hide') {
      this.jumpBlocked = null;
      this.lodDirty = true;
    }
    this.updateLegend();
    if (!this.info.editing) this.info.rerender(this.nav.target);
  }

  private showAttributes(): void {
    this.attrDialog = new AttributesDialog(this.attrs, {
      importCsv: async (file, replace) => this.importFile(file, replace),
      exportCsv: async () => this.exportFile(),
      hasSiteData: () => this.siteDataAvailable,
      resetToSite: async () => {
        await this.attrs.clearStored();
        if (await this.fetchSiteData()) await this.applySiteData();
      },
      deleteAll: () => {
        this.attrs.load({ v: 1, defs: [], values: {} });
        void this.attrs.saveNow();
      },
    });
    this.panel.toggle(false);
    this.openDialog(t('attributes'), this.attrDialog.body);
  }

  private async importFile(file: File, replace: boolean): Promise<ImportReport> {
    const text = decodeCsv(await file.arrayBuffer());
    const resolver = csvNeedsLookup(text) ? await this.resolver() : NO_LOOKUP;
    return importCsvAsync(text, this.attrs, resolver, replace);
  }

  private async exportFile(): Promise<void> {
    await this.loadSearch();
    const lang = this.store.get().lang;
    const csv = exportCsv(
      this.attrs,
      {
        name: (d) => {
          const e = this.searchIndex.byPrimary(d);
          return e ? localName(e[0], e[1]) : null;
        },
      },
      lang,
    );
    const filename = lang === 'de' ? 'galaktische-karte-attribute.csv' : 'galactic-map-attributes.csv';
    await this.saveFile(filename, csv);
  }

  /** Hands a text file to the user (a download). */
  private async saveFile(filename: string, csv: string): Promise<void> {
    // inside the claude.ai artifact viewer, files are handed over by its downloads capability
    const viewer = (window as { claude?: { use?: (name: string) => Promise<unknown> } }).claude;
    const downloads = viewer?.use ? ((await viewer.use('downloads')) as DownloadsApi | null) : null;
    if (downloads) {
      try {
        await downloads.save({ filename, data: csv });
      } catch (err) {
        if ((err as { code?: string })?.code !== 'declined') throw err;
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  /** A short message at the bottom of the screen. */
  private toast(text: string, ms = 9000): void {
    const box = el('div', 'toast', text);
    box.setAttribute('role', 'alert');
    this.container.appendChild(box);
    setTimeout(() => box.remove(), ms);
  }

  /**
   * Shares a link to what is on screen: the system's share sheet on touch devices, else the link
   * is copied (or, where the clipboard is not available, shown to copy by hand).
   */
  private async share(): Promise<void> {
    this.writeHash();
    const url = location.href;
    const title = this.shareTitle();
    if (typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this.toast(t('linkCopied'), 2500);
    } catch {
      const body = el('div', 'dialog-body');
      body.appendChild(el('p', '', t('linkCopyHint')));
      const input = el('input', 'link-field');
      input.readOnly = true;
      input.value = url;
      body.appendChild(input);
      this.openDialog(t('shareLink'), body);
      input.focus();
      input.select();
    }
  }

  /** What a shared link shows: the selection, else the route, else the map. */
  private shareTitle(): string {
    const app = t('appTitle');
    if (this.selected) return `${displayName(this.selected)} · ${app}`;
    const pc = this.planetLayer.catalogue;
    if (this.selectedPlanet !== null && pc) return `${planetName(pc.planets[this.selectedPlanet], getLang())} · ${app}`;
    const kc = this.probeLayer.catalogue;
    if (this.selectedProbe !== null && kc) return `${kc.probes[this.selectedProbe].name} · ${app}`;
    const gc = this.galaxyLayer.catalogue;
    if (this.selectedGalaxy !== null && gc) return `${galaxyName(gc, this.selectedGalaxy, getLang())} · ${app}`;
    const p = this.planner;
    if (p.from && p.to) return `${this.routeNames.end(p.from)} → ${this.routeNames.end(p.to)} · ${app}`;
    return app;
  }

  /** Loads the manifest, retrying transient failures a few times. */
  private async fetchManifest(): Promise<Manifest> {
    const url = `${this.baseUrl}manifest.json`;
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new HttpError(res.status, url);
        return (await res.json()) as Manifest;
      } catch (err) {
        if (isPermanentError(err) || err instanceof SyntaxError || attempt >= 4) throw err;
        console.warn(`manifest: attempt ${attempt} failed, retrying`, err);
        await new Promise((r) => setTimeout(r, retryDelay(attempt)));
      }
    }
  }

  private showLoadError(key: MessageKey): void {
    this.loadingKey = key;
    this.loadingEl.textContent = t(key);
    this.loadingEl.classList.add('error');
    this.loadingEl.classList.remove('hidden');
  }

  /** The search index is loaded on first use of the search box; resolves to false if it could not be loaded. */
  private loadSearch(): Promise<boolean> {
    if (!this.searchLoaded) {
      const p: Promise<boolean> = this.fetchSearch().then((ok) => {
        // after a failure the next use tries again
        if (!ok && this.searchLoaded === p) this.searchLoaded = null;
        return ok;
      });
      this.searchLoaded = p;
    }
    return this.searchLoaded;
  }

  private async fetchSearch(): Promise<boolean> {
    try {
      // the galaxies' names belong to the index too (loaded alongside; the stars alone if they fail)
      const galaxies = this.ensureGalaxies();
      const planets = this.ensurePlanets();
      const probes = this.ensureProbes();
      const res = await fetch(`${this.baseUrl}search.json`);
      if (!res.ok) throw new HttpError(res.status, res.url);
      this.searchIndex.load((await res.json()) as SearchTuple[]);
      // the new index holds none of them yet; each is added once (here, or as its file arrives)
      this.galaxySearchAdded = this.planetSearchAdded = this.probeSearchAdded = false;
      await galaxies;
      this.addGalaxySearch();
      await planets;
      this.addPlanetSearch();
      await probes;
      this.addProbeSearch();
      this.search.indexLoaded();
      return true;
    } catch (err) {
      console.warn('search index unavailable', err);
      this.search.indexFailed();
      return false;
    }
  }

  // ------------------------------------------------------------------ settings

  private settingsChanged(s: Settings, changed: (keyof Settings)[]): void {
    const has = (...k: (keyof Settings)[]) => k.some((x) => changed.includes(x));
    // switch the language before anything re-renders
    if (has('lang')) setLang(s.lang);
    this.panel.settingsChanged(changed);
    if (has('planetMarks', 'colorBy')) {
      // the rims and the colours by planets need the planet catalogue (potentially habitable ones)
      if (this.needsPlanets(s)) void this.ensurePlanets();
    }
    if (has('planetSpeed')) {
      this.timeControl.set(s.planetSpeed);
      this.scheduleHash();
      // the planet and probe cards show the date drawn
      this.showPlanetCard();
      this.showProbeCard();
    }
    if (has('probes')) this.candidatesDirty = true;
    if (has('lang')) {
      this.timeControl.updateTexts();
      this.search.updateTexts();
      this.info.rerender(this.nav.target);
      this.galaxyCard.rerender(this.nav.target);
      this.showPlanetCard();
      this.showProbeCard();
      this.routeBox.updateTexts();
      this.filterBox.render();
      this.showFilterResult();
      this.factionBox.render();
      this.factionStatusYear = NaN;
      this.refreshChrome();
    }
    if (has('flybyStep')) {
      this.routeBox.setFlybyStep(s.flybyStep);
      this.nav.setTourStep(s.flybyStep);
    }
    if (has('colorBy', 'sizeBy', 'missingStyle')) this.stylePlan = this.planOf(s);
    if (has('showBrownDwarfs', 'showWhiteDwarfs', 'maxDistErr', 'namedAlways', 'saturation', 'colorBy', 'sizeBy', 'missingStyle')) {
      this.styleDirty = true;
    }
    if (has('colorBy', 'sizeBy', 'missingStyle', 'legend', 'lang', 'jumps', 'jumpRange', 'jumpColor')) this.updateLegend();
    if (has('radius', 'quality', 'jumps', 'jumpRange')) this.lodDirty = true;
    if (has('radius')) {
      // radius follows zoom: a radius set by the user (slider, reset, link) moves the camera instead
      if (s.autoRadius && !this.followingZoom) this.nav.setDistance(distanceForRadius(s.radius));
      // like a view change: a slow network computation waits until the radius rests
      this.lastViewChange = this.lastRadiusChange = performance.now();
    }
    // a new range or set of shown stars may fit the network's limits again, and so may a clearly
    // smaller radius (not every step of a zoom: each try loads the region and computes in vain)
    const blocked = this.jumpBlocked;
    if (blocked && (has('jumps', 'jumpRange', ...VISIBILITY_KEYS) || (has('radius') && s.radius < 0.9 * blocked.radius))) {
      this.jumpBlocked = null;
      this.lodDirty = true;
    }
    if (has(...JUMP_KEYS, ...VISIBILITY_KEYS)) this.jumpDirty = true;
    // the factions grow in a network of the stars shown: computed again once the settings rest
    if (has('factions')) {
      this.factionBox.setShown(s.factions);
      this.rebuildFactions();
    } else if (s.factions && has('jumpCostExp', 'jumpCostK')) {
      this.resimulateFactions();
    } else if (s.factions && has('jumpRange', 'jumpFaint', 'jumpSun', 'jumpBright', 'jumpBy', 'jumpHub', 'jumpConnect', 'jumpConnectArea', ...VISIBILITY_KEYS)) {
      window.clearTimeout(this.factionTimer);
      this.factionTimer = window.setTimeout(() => this.rebuildFactions(), FACTION_DELAY_MS);
    }
    else if (has('radius')) this.jumpCheck = true;
    // the route: the shown stars and the network settings (data layers hide stars only with 'hide')
    if (has(...VISIBILITY_KEYS)) this.planner.styleChanged();
    if (has(...ROUTE_KEYS) || (s.missingStyle === 'hide' && has('colorBy', 'sizeBy'))) this.planner.invalidate(ROUTE_DELAY_MS);
    if (has('jumpColor')) this.jumpLines.setMode(s.jumpColor);
    if (has('jumps') && !s.jumps) {
      // (a computation still in the worker is dropped)
      this.jumpGen++;
      this.jumpPending = 0;
      this.jumpLines.clear();
      this.info.updateJumps();
      this.updateJumpStatus();
    }
    this.candidatesDirty = true;
    this.applySettings(s);
    this.scheduleHash();
  }

  private applySettings(s: Settings): void {
    const u = this.starfield.material.uniforms;
    u.uRadius.value = s.radius;
    // close up (below 2 ly) the star symbols shrink, so that close pairs and planetary orbits show
    u.uSizeMul.value = s.starSize * starCloseScale(s.radius);
    // zoomed out to galaxy scales the stars fade (they would outshine the Milky Way)
    u.uBrightness.value = (s.brightness * starDimming(s.radius)) / starDetail(s.radius);
    this.grid.visible = s.grid;
    this.dropLines.lines.visible = s.dropLines && s.labels;
    this.jumpLines.visible = s.jumps && !this.routeOnly;
  }

  private refreshChrome(): void {
    const title = this.container.querySelector('.app-title');
    if (title) title.textContent = t('appTitle');
    this.menuBtn.setAttribute('aria-label', t('settings'));
    this.helpBtn.setAttribute('aria-label', t('help'));
    this.shareBtn.setAttribute('aria-label', t('shareLink'));
    this.shareBtn.title = t('shareLink');
    this.loadingEl.textContent = t(this.loadingKey);
    document.title = t('appTitle');
    this.updateStatus();
    this.updateJumpStatus();
  }

  private updateLegend(): void {
    const s = this.store.get();
    const tooMany = s.jumps && !this.routeOnly && !!this.jumpLines.network?.overflow;
    this.legend.update(s, this.attrs, tooMany, { shown: this.routeLine.shown, only: this.routeOnly });
  }

  // ------------------------------------------------------------------ data

  private nodeLoaded(node: OctreeNode, data: NodeData): void {
    // its stars where they are at the date drawn
    if (data.vel && Number.isFinite(this.motionDt)) moveTo(data, this.motionDt);
    const r = this.starfield.add(node, data);
    r.markedOnly = !this.selectedPaths.has(node.path) && (this.filterPaths.has(node.path) || this.factionPaths.has(node.path));
    r.points.visible = this.selectedPaths.has(node.path) || r.markedOnly;
    // its faintest star is known now: the selection's order of refinement may change
    if (r.points.visible && node.childMask !== 0) this.lodDirty = true;
    this.candidatesDirty = true;
    if (r.points.visible) this.jumpDirty = true;
    if (node.path === 'r') {
      this.loadingKey = 'loading';
      this.loadingEl.classList.remove('error');
      this.loadingEl.classList.add('hidden');
    }
    if (this.pendingSelect && this.pendingSelect.path === node.path) {
      const pending = this.pendingSelect;
      // a shared link's star: in a rebuilt star data its node and index may hold another one
      if (pending.link && (pending.index >= data.count || designationOf(data, pending.index) !== pending.designation)) {
        this.pendingSelect = null;
        void this.selectByDesignation(pending.designation ?? '');
        this.planner.nodeArrived();
        return;
      }
      const info = this.starInfo(data, pending.index);
      this.select(info);
      // the flight went to the search index's rounded position: on to the exact one, unless the
      // view has been moved since
      const t = this.searchTarget;
      // (far from the positions' epoch the star has moved from where the search index has it)
      if (t && t.hit === pending) this.nav.retarget(t.pos, info.pos, 0.002 + DRIFT_SPEED * Math.abs(this.motionDt || 0));
      this.searchTarget = null;
    }
    this.planner.nodeArrived();
    this.filterProgress();
    this.factionProgress();
  }

  /** A node could not be loaded even after retries. */
  private nodeFailed(node: OctreeNode): void {
    this.candidatesDirty = true; // status line
    if (node.path === 'r') this.showLoadError('loadError');
    if (this.pendingSelect?.path === node.path) this.pendingSelect = null;
    this.planner.nodeArrived();
    this.filterProgress();
    this.factionProgress();
  }

  private updateLod(): void {
    if (!this.octree || !this.loader) return;
    const s = this.store.get();
    const budget = QUALITY_BUDGET[s.quality];
    // zoomed out to galaxy scales the faded stars need fewer of them, and none once they are gone
    const hidden = starsHidden(s.radius);
    const viewBudget = Math.round(budget * starDetail(s.radius));
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    const pxPerUnit = h / (2 * Math.tan(MathUtils.degToRad(this.camera.fov) / 2));
    const blocked = this.jumpBlocked;
    if (blocked && blocked.centre.distanceTo(this.nav.target) > s.radius) this.jumpBlocked = null;
    // the jump network also needs the stars just outside the visible sphere (faded out by the
    // shader), but only when all of them fit the budget: it never takes stars from the sphere
    const margin = s.jumps && !this.routeOnly && !this.jumpBlocked ? jumpMargin(linkSettings(s)) : 0;
    // far from the epoch the stars in view may come from farther away: the nodes they started in
    const drift = this.lodDrift = DRIFT_SPEED * Math.abs(Number.isFinite(this.motionDt) ? this.motionDt : 0);
    const { nodes: selected, wide } = hidden
      ? { nodes: [] as OctreeNode[], wide: false }
      : selectWithMargin(
          this.octree,
          {
            cameraPos: this.camera.position, target: this.nav.target, radius: s.radius + drift, budget: viewBudget, pixelsPerUnitAtUnitDistance: pxPerUnit,
            // refined in the order of the completeness cut (render/starfield completenessCut)
            minImpOf: (n) => this.starfield.get(n.path)?.minImp,
          },
          margin,
        );
    const before = this.selectedPaths;
    this.selectedPaths = new Set(selected.map((n) => n.path));
    this.lodSphere = { target: this.nav.target.clone(), radius: s.radius + drift };
    // a view far from the stars (galaxy scales) waits for none of them
    if (!selected.length && this.loadingKey === 'loading') this.loadingEl.classList.add('hidden');
    const added = [...this.selectedPaths].some((p) => !before.has(p));
    if (added || [...before].some((p) => !this.selectedPaths.has(p))) {
      // new nodes change the network; nodes dropped by a zoom in only when it no longer serves
      if (added) this.jumpDirty = true;
      else this.jumpCheck = true;
      // labels and the status line (also when no node has to be loaded for the change)
      this.candidatesDirty = true;
    }
    if (wide !== this.jumpRegion) this.jumpDirty = true;
    this.jumpRegion = wide;
    // keep loading the node of a star picked in the search even if the LOD does not choose it,
    // and the nodes of a route's corridor (after the view's)
    const extra: OctreeNode[] = [];
    // descendants of selected nodes that are listed in sub-manifests not loaded yet
    for (const n of selected) if (Octree.hasUnloaded(n)) this.loadSub(n);
    const pending = this.pendingSelect ? this.octree.nodes.get(this.pendingSelect.path) : undefined;
    if (this.pendingSelect && !pending) void this.reachNode(this.pendingSelect.path);
    if (pending && !this.selectedPaths.has(pending.path)) extra.push(pending);
    for (const n of this.routeNodes) if (!this.selectedPaths.has(n.path) && n !== pending) extra.push(n);
    // the filter's sphere while it loads, then the nodes of the stars it found
    const fr = this.filterRun;
    if (fr) for (const n of fr.nodes) if (!this.selectedPaths.has(n.path) && n !== pending && (!fr.done || fr.set.has(n.path))) extra.push(n);
    // the balls of the factions' regions while they are added, and the nodes of their systems
    const factionNodes = new Set<OctreeNode>();
    for (const run of this.factionRuns) {
      for (const n of run.nodes) if (!this.selectedPaths.has(n.path) && (run.region?.sourceIndex(n.path) ?? -1) < 0) factionNodes.add(n);
    }
    for (const path of this.factionPaths) {
      const n = this.octree.nodes.get(path);
      if (n && !this.selectedPaths.has(path)) factionNodes.add(n);
    }
    if (factionNodes.size) {
      for (const n of extra) factionNodes.delete(n);
      extra.push(...factionNodes);
    }
    // the root node holds the Sun, whose label stays while the stars are hidden (not drawn)
    if (hidden && starLabelMode(s.radius) === 'sun' && !extra.includes(this.octree.root)) extra.push(this.octree.root);
    this.loader.request(extra.length ? [...selected, ...extra] : selected, budget * 2);
    this.starfield.setVisible(this.selectedPaths, this.factionPaths.size ? new Set([...this.filterPaths, ...this.factionPaths]) : this.filterPaths);
  }

  // ------------------------------------------------------------------ labels & stats

  // ------------------------------------------------------------------ galaxies

  /** Loads the galaxies once (null if they are unavailable). */
  private ensureGalaxies(): Promise<GalaxyCatalogue | null> {
    if (!this.galaxyLoad) {
      this.galaxyLoad = loadGalaxies(this.baseUrl).then(
        (cat) => {
          this.galaxyLayer.setCatalogue(cat);
          this.candidatesDirty = true;
          this.addGalaxySearch();
          return cat;
        },
        (err: unknown) => {
          console.warn('galaxies unavailable', err);
          return null;
        },
      );
    }
    return this.galaxyLoad;
  }

  /** The galaxies' names and designations in the search index (path 'g', index = galaxy). */
  private addGalaxySearch(): void {
    const cat = this.galaxyLayer.catalogue;
    if (!cat || this.galaxySearchAdded || !this.searchIndex.size) return;
    this.galaxySearchAdded = true;
    const tuples: SearchTuple[] = [];
    for (let i = 0; i < cat.count; i++) {
      const n = cat.names.get(i);
      const p = cat.pos;
      // galactic coordinates as in search.json (world (x, y, z) = galactic (x, z, -y))
      const g: [number, number, number] = [p[3 * i], -p[3 * i + 2], p[3 * i + 1]];
      const designation = galaxyDesignation(cat, i);
      const alt = n ? [...n.alt] : [];
      if (n && designation !== n.en && !alt.includes(designation)) alt.unshift(designation);
      tuples.push([n?.en ?? designation, n?.de ?? null, 'g', i, g[0], g[1], g[2], galaxyRank(cat, i), alt.length ? alt : null, designation, -1]);
    }
    this.searchIndex.add(tuples);
  }

  /** Per frame: loads the galaxies when the view reaches galaxy scales, and draws them. */
  private updateGalaxies(s: Settings, scale: number): void {
    // (the Milky Way model's label needs the catalogue as soon as the model shows)
    if ((s.galaxies && s.radius > 20_000) || (s.milkyWay && milkyWayOpacity(s.radius) > 0.1)) void this.ensureGalaxies();
    this.galaxyLayer.update(this.nav.target, s.radius, scale, this.renderer.getPixelRatio(), s.galaxies, s.milkyWay ? milkyWayOpacity(s.radius) : 0, this.galaxiesInView);
  }

  /** Label candidates of the named galaxies in the visible sphere (and the Milky Way at its centre). */
  private galaxyCandidates(cands: LabelCandidate[]): void {
    const cat = this.galaxyLayer.catalogue;
    this.galaxiesInView = 0;
    const s = this.store.get();
    if (!cat) return;
    const vp = this.viewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const p = cat.pos;
    const lang = getLang();
    // the Milky Way: labelled whenever its model is drawn (like the Sun), at its centre, or, with
    // the centre off screen, as far towards it from the view centre as the screen reaches
    const mw = this.galaxyLayer.milkyWayIndex;
    const mwPos = mw >= 0 && this.galaxyLayer.milkyWayShown > 0.15 ? milkyWayLabelPos(vp, this.nav.target, this.galaxyLayer.position(mw)) : null;
    if (mwPos) {
      cands.push({
        key: `g:${mw}`,
        pos: mwPos,
        text: galaxyName(cat, mw, lang),
        rank: 0,
        logL: cat.logL[mw] || 10,
        galaxy: mw,
        priority: true,
        home: true,
      });
    }
    if (!s.galaxies) return;
    const target = this.nav.target;
    const cam = this.camera.position;
    const r2 = s.radius * s.radius;
    const top = new TopK<number>(namedCandidateLimit(s.labelCount));
    for (let i = 0; i < cat.count; i++) {
      const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
      const dx = x - target.x, dy = y - target.y, dz = z - target.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const model = (cat.flags[i] & GalaxyFlag.MODEL) !== 0;
      if (model) continue;
      this.galaxiesInView++;
      const rank = galaxyRank(cat, i);
      if (rank >= 99 && i !== this.selectedGalaxy) continue;
      if (!onScreen(vp, x, y, z)) continue;
      const dist = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      top.push(starPriority(cat.logL[i] || 8, dist, Math.min(rank, 6), undefined), i);
    }
    for (const i of top.items()) {
      cands.push({
        key: `g:${i}`,
        pos: new Vector3(p[3 * i], p[3 * i + 1], p[3 * i + 2]),
        text: galaxyName(cat, i, lang),
        rank: Math.min(galaxyRank(cat, i), 6),
        logL: cat.logL[i] || 8,
        galaxy: i,
      });
    }
    if (this.selectedGalaxy !== null && !cands.some((c) => c.key === `g:${this.selectedGalaxy}`)) {
      const i = this.selectedGalaxy;
      cands.push({ key: `g:${i}`, pos: new Vector3(p[3 * i], p[3 * i + 1], p[3 * i + 2]), text: galaxyName(cat, i, lang), rank: 0, logL: 0, galaxy: i });
    }
  }

  /** The galaxy whose label is under the pointer, if any. */
  private galaxyLabelAt(clientX: number, clientY: number, touch: boolean): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const hit = labelUnder(this.labels.hits, clientX - rect.left, clientY - rect.top, touch ? 6 : 2);
    return hit && hit.c.galaxy !== undefined ? hit.c.galaxy : null;
  }

  /**
   * The galaxy under the pointer: whose ellipse on screen (as drawn) contains it, the smallest of
   * several; else the nearest within radiusPx. The Milky Way model counts while it is shown.
   */
  private pickGalaxy(clientX: number, clientY: number, radiusPx: number): number | null {
    const cat = this.galaxyLayer.catalogue;
    const s = this.store.get();
    if (!cat || !s.galaxies) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const m = new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const pxPerUnit = h / (2 * Math.tan(MathUtils.degToRad(this.camera.fov) / 2));
    const target = this.nav.target;
    const r2 = s.radius * s.radius;
    const mwShown = s.milkyWay && milkyWayOpacity(s.radius) > 0.3;
    // a galaxy whose drawn ellipse holds the pointer wins (the smallest of several); else the
    // nearest within the pointer's reach (small, point-like galaxies)
    let best: number | null = null;
    let bestScore = Infinity;
    const p = cat.pos;
    for (let i = 0; i < cat.count; i++) {
      const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
      const dx = x - target.x, dy = y - target.y, dz = z - target.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      if (cat.flags[i] & GalaxyFlag.MODEL && !mwShown) continue;
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 0) continue;
      const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * w;
      const sy = (1 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5 + 0.5)) * h;
      // as drawn: larger than the galaxy at large scales (its size on screen at its view depth)
      const size = ((cat.diam[i] / 2) * this.galaxyLayer.displayScale(i) / depthOfClipW(this.camera, cw)) * pxPerUnit;
      const d = Math.hypot(sx - mx, sy - my);
      if (d > Math.max(size, radiusPx)) continue;
      const score = d <= size ? -1e9 + size : d;
      if (score < bestScore) {
        best = i;
        bestScore = score;
      }
    }
    return best;
  }

  private selectGalaxy(i: number | null): void {
    const cat = this.galaxyLayer.catalogue;
    this.select(null);
    if (!cat || i === null) return;
    this.selectedGalaxy = i;
    const pos = this.galaxyLayer.position(i);
    this.labels.selectedKey = `g:${i}`;
    this.selMarker.show(pos, this.renderer.getPixelRatio());
    this.galaxyCard.show(cat, i, this.nav.target);
    this.candidatesDirty = true;
    this.scheduleHash();
  }

  /**
   * Centres the view on a galaxy. At galaxy scales (a visible radius of 20,000 ly and more) like a
   * star: zoom and direction stay. From the stars' scales it flies out to a distance that shows
   * all of it, seen from the Sun's side (as it looks on the sky); the Milky Way model from above,
   * a little towards the Sun.
   */
  private flyToGalaxy(i: number): void {
    const cat = this.galaxyLayer.catalogue;
    if (!cat) return;
    if (this.store.get().radius >= GALAXY_SCALE_RADIUS) {
      this.nav.flyTo(this.galaxyLayer.position(i));
      return;
    }
    const model = (cat.flags[i] & GalaxyFlag.MODEL) !== 0;
    const dist = model ? 160_000 : Math.max(cat.diam[i] * 1.6, 5_000);
    const pos = this.galaxyLayer.position(i);
    const dir = model ? new Vector3(-0.45, 0.88, 0.15) : pos.clone().negate();
    this.nav.flyTo(pos, dist, 1.6, dir);
  }

  // ------------------------------------------------------------------ planets

  /**
   * Per frame, close up: the stars in the visible sphere whose real disc looks at least half as large
   * as their symbol's bright core are drawn at their true size (fading in up to the core's size).
   */
  private updateStarDiscs(s: Settings, scale: number): void {
    const discs: (StarDisc & { px: number })[] = [];
    if (s.radius < DISC_RADIUS && !starsHidden(s.radius)) {
      const u = this.starfield.material.uniforms;
      const minPx = u.uMinPx.value as number;
      const maxPx = u.uMaxPx.value as number;
      const sizeMul = s.starSize * starCloseScale(s.radius);
      const target = this.nav.target;
      const cam = this.camera.position;
      const v = new Vector3();
      for (const rn of this.starfield.visibleNodes()) {
        if (rn.node.box.distanceToPoint(target) > s.radius + MAX_STAR_RADIUS_LY + rn.data.vmax * Math.abs(rn.data.movedTo)) continue;
        const d = rn.data;
        for (let i = 0; i < d.count; i++) {
          if (rn.sizes[i] <= 0) continue;
          this.starAt(d, i, v);
          const radius = starRadiusLy(d, i);
          // in the visible sphere as long as any of it is (Betelgeuse is several AU across)
          const fromTarget = Math.max(v.distanceTo(target) - radius, 0);
          if (fromTarget > s.radius) continue;
          const depth = Math.max(v.distanceTo(cam), 1e-12);
          const px = (2 * radius * scale) / depth;
          const core = SPRITE_CORE * spritePx(rn.sizes[i], sizeMul, scale, depth, minPx, maxPx);
          const ratio = px / Math.max(core, 1e-6);
          if (ratio < 0.5) continue;
          const fade = 1 - MathUtils.smoothstep(fromTarget, s.radius * 0.85, s.radius);
          const c = rn.colors;
          discs.push({ pos: v.clone(), radius, color: [c[3 * i] / 255, c[3 * i + 1] / 255, c[3 * i + 2] / 255], alpha: MathUtils.smoothstep(ratio, 0.5, 1) * fade, px });
        }
      }
      discs.sort((a, b) => b.px - a.px);
    }
    this.starDiscs.update(discs.slice(0, MAX_DISCS), this.camera);
  }

  /** Whether the settings need the planet catalogue at any scale (rims, colours by planets). */
  private needsPlanets(s: Settings): boolean {
    return s.planetMarks || s.colorBy === '@planets';
  }

  /** Loads the planets once (null if they are unavailable). */
  private ensurePlanets(): Promise<PlanetCatalogue | null> {
    if (!this.planetLoad) {
      this.planetLoad = loadPlanets(this.baseUrl).then(
        (cat) => {
          this.planetLayer.setCatalogue(cat);
          // DE440 for the Solar System (its secular elements serve until it is there, or if it fails)
          void loadSolarEphemeris(cat, this.baseUrl).catch((err: unknown) => console.warn('DE440 unavailable', err));
          // the stars with a potentially habitable planet: green rims and colours
          setHabitableHosts(cat.hosts.filter((h) => h.habitable).map((h) => h.key));
          this.styleDirty = true;
          this.candidatesDirty = true;
          this.addPlanetSearch();
          this.addProbeSearch();
          this.info.rerender(this.nav.target);
          return cat;
        },
        (err: unknown) => {
          console.warn('planets unavailable', err);
          return null;
        },
      );
    }
    return this.planetLoad;
  }

  /** The planets' names in the search index (path 'p', index = planet; the position: their star's). */
  private addPlanetSearch(): void {
    const cat = this.planetLayer.catalogue;
    if (!cat || this.planetSearchAdded || !this.searchIndex.size) return;
    this.planetSearchAdded = true;
    const tuples: SearchTuple[] = cat.planets.map((p, i) => {
      const host = cat.hosts[p.host];
      const h = host.pos;
      // also found by the star's name on the map: the archive's KOI-351 b is Kepler-90 b
      const star = this.searchIndex.at(host.path, host.index);
      const alt = star && star[0] !== host.name && p.name.startsWith(host.name) ? [star[0] + p.name.slice(host.name.length)] : null;
      return [p.name, p.nameDe, 'p', i, h.x, -h.z, h.y, 0, alt, p.name, -1];
    });
    this.searchIndex.add(tuples);
  }

  /** Loads the spacecraft (once). */
  private ensureProbes(): Promise<ProbeCatalogue | null> {
    if (!this.probeLoad) {
      this.probeLoad = loadProbes(this.baseUrl).then(
        (cat) => {
          this.probeLayer.setCatalogue(cat);
          this.candidatesDirty = true;
          this.addProbeSearch();
          return cat;
        },
        (err: unknown) => {
          console.warn('probes unavailable', err);
          return null;
        },
      );
    }
    return this.probeLoad;
  }

  /** The spacecraft in the search (at their positions of now). */
  private addProbeSearch(): void {
    const cat = this.probeLayer.catalogue;
    if (!cat || this.probeSearchAdded || !this.searchIndex.size) return;
    this.probeSearchAdded = true;
    const now = julianDate(Date.now());
    this.searchIndex.add(
      cat.probes.map((p, i): SearchTuple => {
        const w = probePosition(p, now) ?? new Vector3();
        return [p.name, null, 'k', i, w.x, -w.z, w.y, 0, null, p.name, -1];
      }),
    );
  }

  private selectProbe(i: number | null): void {
    const cat = this.probeLayer.catalogue;
    this.select(null);
    if (!cat || i === null) return;
    this.selectedProbe = i;
    this.labels.selectedKey = `k:${i}`;
    this.showProbeCard();
    this.candidatesDirty = true;
    this.scheduleHash();
  }

  private showProbeCard(): void {
    const cat = this.probeLayer.catalogue;
    const i = this.selectedProbe;
    if (!cat || i === null) {
      this.probeCard.show(null, null);
      return;
    }
    const jd = this.planetJd();
    this.probeCard.show(cat, i, jd, this.clockText(jd));
  }

  /** Flies to a spacecraft, far enough out to see the Sun and its path too (the direction stays). */
  private flyToProbe(i: number): void {
    const cat = this.probeLayer.catalogue;
    const pos = cat ? probePosition(cat.probes[i], this.planetJd()) : null;
    if (!pos) return;
    this.nav.flyTo(pos.clone(), distanceForRadius(1.3 * pos.length()));
  }

  /** Labels of the spacecraft drawn. */
  private probeCandidates(cands: LabelCandidate[]): void {
    const cat = this.probeLayer.catalogue;
    if (!cat) return;
    for (const d of this.probeLayer.drawn) {
      if (d.alpha < 0.5 && d.index !== this.selectedProbe) continue;
      cands.push({ key: `k:${d.index}`, pos: d.pos, text: cat.probes[d.index].name, rank: 0, logL: 3, probe: d.index, priority: true });
    }
  }

  /** The spacecraft under the pointer: its label, else its symbol (within a few pixels). */
  private pickProbe(clientX: number, clientY: number, touch: boolean): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const label = labelUnder(this.labels.hits, mx, my, touch ? 6 : 2);
    if (label && label.c.probe !== undefined) return label.c.probe;
    const v = new Vector3();
    let best: number | null = null;
    let bestD = Infinity;
    for (const d of this.probeLayer.drawn) {
      if (d.alpha < 0.3) continue;
      v.copy(d.pos).project(this.camera);
      if (v.z > 1) continue;
      const dist = Math.hypot((v.x * 0.5 + 0.5) * rect.width - mx, (1 - (v.y * 0.5 + 0.5)) * rect.height - my);
      if (dist <= (touch ? 18 : 10) && dist < bestD) {
        best = d.index;
        bestD = dist;
      }
    }
    return best;
  }

  /**
   * The date the planets and spacecraft are drawn for (Julian): from the date set (now when the
   * map opens), advancing at the chosen speed (real time: one second per second).
   */
  private planetJd(): number {
    const c = this.planetClock;
    const now = this.frameNow;
    const speed = this.store.get().planetSpeed;
    let current = c.jd + ((now - c.ms) / 1000) * daysPerSecond(c.speed);
    // the clock stops at the ends of its range (two million years either way)
    if (current > CLOCK_MAX_JD || current < CLOCK_MIN_JD) {
      current = Math.min(Math.max(current, CLOCK_MIN_JD), CLOCK_MAX_JD);
      c.jd = current;
      c.ms = now;
    }
    if (speed !== c.speed) {
      c.jd = current;
      c.ms = now;
      c.speed = speed;
    }
    return current;
  }

  /**
   * Per frame: the stars to the date drawn (years since the positions' epoch). The shader moves
   * them on the GPU; their positions on the CPU (labels, picking, the jump network) follow once
   * they are off by a fraction of a pixel, the planet hosts and the label anchors in double
   * precision. The view follows the star it is centred on.
   */
  private updateMotion(s: Settings): void {
    const jd = this.planetJd();
    const dt = yearsSinceEpoch(jd);
    this.starfield.setTime(dt);
    this.factionLines.setTime(dt);
    const prev = this.motionDt;
    const prevJd = this.motionJd;
    if (dt === prev) return;
    this.motionDt = dt;
    this.motionJd = jd;
    // a new flight: the star at its destination (where the star is right now) is followed
    if (this.nav.flights !== this.anchorFlights) {
      this.anchorFlights = this.nav.flights;
      this.anchor = null;
      this.findAnchor(s, Number.isFinite(prev) ? prev : dt, true);
    }
    const a = this.anchor;
    if (a && this.anchorSnap) {
      // a flight to it just started: its destination exactly where it is now
      this.anchorSnap = false;
      const now = this.anchorPosition(a, jd, dt, new Vector3());
      if (now) this.nav.translate(now.sub(this.nav.destination));
    } else if (a && Number.isFinite(prev) && !this.nav.touring) {
      const before = this.anchorPosition(a, prevJd, prev, new Vector3());
      // the user moved away from it: the view stays
      if (!before || before.distanceTo(this.nav.destination) > this.anchorReach(s, before)) this.anchor = null;
      else this.nav.translate(this.anchorPosition(a, jd, dt, new Vector3())!.sub(before));
    }
    // (a few times a second at most: the GPU moves the stars smoothly, the labels follow below)
    const tol = Math.max(s.radius * 2e-4, 1e-10);
    let moved = false;
    const t = performance.now();
    if (t - this.lastMove > 140) {
      for (const rn of this.starfield.all()) {
        const d = rn.data;
        if (d.vel && d.vmax * Math.abs(dt - d.movedTo) > tol) {
          moveTo(d, dt);
          moved = true;
        }
      }
      if (moved) this.lastMove = t;
    }
    const cat = this.planetLayer.catalogue;
    if (cat) moveHosts(cat, dt);
    // the labels follow at once (the candidates are rebuilt a few times a second)
    for (const c of this.labels.candidates) {
      if (c.ref && !c.route && !c.pinned) starPosition(c.ref.data, c.ref.index, dt, c.pos);
    }
    const sel = this.selected;
    if (sel) {
      const { path, i } = parseStarKey(sel.key);
      const d = this.loader?.get(path);
      if (d && i < d.count) {
        starPosition(d, i, dt, sel.pos);
        this.selMarker.show(sel.pos, this.renderer.getPixelRatio());
      }
    }
    // a route is planned again once its stars have moved by a few percent of the jump range (while
    // the clock races, once it slows down: each new call restarts the delay)
    if (!Number.isFinite(this.routeDt)) this.routeDt = dt;
    if ((this.planner.from || this.planner.to) && Math.abs(dt - this.routeDt) * TYPICAL_SPEED > 0.05 * s.jumpRange) {
      this.routeDt = dt;
      this.planner.invalidate(400);
    }
    // the nodes to load: farther out the farther the stars may have come
    if (Math.abs(DRIFT_SPEED * Math.abs(dt) - this.lodDrift) > 0.1 * s.radius) this.lodDirty = true;
    if (moved) {
      this.candidatesDirty = true;
      // the jump network is computed again once the stars have moved by a few percent of the view
      if (s.jumps && Math.abs(dt - this.jumpDt) * TYPICAL_SPEED > 0.03 * s.radius) {
        this.jumpDt = dt;
        this.jumpDirty = true;
      }
    }
    this.findAnchor(s, dt);
  }

  /** Whether star i lies (mostly) below the completeness cut, seen from the camera at (-ex, -ey, -ez). */
  private belowCut(rn: RenderedNode, i: number, ex: number, ey: number, ez: number, cut: number): boolean {
    // (the stars a filter or a faction has are always drawn)
    return rn.marks[i] < MARK_FILTER && this.underCut(rn, i, ex, ey, ez, cut);
  }

  /** Whether a star is below the completeness cut, whatever its marks. */
  private underCut(rn: RenderedNode, i: number, ex: number, ey: number, ez: number, cut: number): boolean {
    const d2 = ex * ex + ey * ey + ez * ez;
    return rn.imp[i] - Math.log10(Math.max(d2, 1e-24)) < cut - IMP_SOFT / 2;
  }

  /**
   * Per frame: the completeness cut (see completenessCut) for the shader and the CPU side (labels,
   * picking, the count of stars in view).
   */
  private updateImpCut(s: Settings): void {
    const target = this.nav.target;
    const cam = this.camera.position;
    const r = s.radius;
    const drawn = new Set<string>();
    const nodes = this.starfield.visibleNodes();
    this.starNodesDrawn = nodes.length;
    for (const rn of nodes) drawn.add(rn.node.path);
    // the nodes the level of detail chose count as drawn while they load (they are coming), unless
    // they were given up
    const coming = (p: string) => drawn.has(p) || (this.selectedPaths.has(p) && !this.loader?.hasFailed(p));
    // the visible sphere as the level of detail last saw it, too: while zooming out, nodes whose
    // children it has not been asked to choose yet (up to 120 ms) are not left unrefined either
    const lod = this.lodSphere;
    const inSphere = (n: OctreeNode) => n.box.distanceToPoint(target) <= r && (!lod || n.box.distanceToPoint(lod.target) <= lod.radius);
    const refining = (n: OctreeNode) => this.selectedPaths.has(n.path) && (this.subRetryAt.get(n.path) ?? 0) <= performance.now();
    const cut = completenessCut(nodes, coming, inSphere, cam, cam.distanceTo(target) - r, refining);
    this.impCut = cut;
    this.starfield.material.uniforms.uImpCut.value = cut;
  }

  /** Years since the epoch of the date drawn (as the shader has it). */
  private get drawDt(): number {
    return Number.isFinite(this.motionDt) ? this.motionDt : 0;
  }

  /** Where star i of a node is drawn now, in double precision (labels, picking, true-size discs). */
  private starAt(d: NodeData, i: number, out = new Vector3()): Vector3 {
    return starPosition(d, i, this.drawDt, out);
  }

  /** Where a followed star or planet is at a date (dt: years since the epoch); null if gone. */
  private anchorPosition(a: Anchor, jd: number, dt: number, out: Vector3): Vector3 | null {
    if ('planet' in a) return this.planetLayer.catalogue ? this.planetLayer.positionAt(a.planet, jd, dt, out) : null;
    return starPosition(a.data, a.i, dt, out);
  }

  /** How close to the view centre (or a flight's destination) a star is followed. */
  private anchorReach(s: Settings, pos: Vector3): number {
    // (the float32 positions' rounding far from the Sun)
    return Math.max(s.radius * ANCHOR_FRACTION, pos.length() * 3e-7, 1e-12);
  }

  /** The star the view is centred on (within a few percent of the radius), to follow as it moves. */
  private findAnchor(s: Settings, dt: number, now = false): void {
    const t = performance.now();
    if (!now && (this.anchor || t - this.anchorChecked < 250)) return;
    this.anchorChecked = t;
    const target = this.nav.destination;
    const r = this.anchorReach(s, target);
    let best: Anchor | null = null;
    let bestD = r;
    const v = new Vector3();
    // a planet or moon at the centre, or (below) a star: the nearest
    for (const d of this.planetLayer.drawn) {
      const dist = d.pos.distanceTo(target);
      if (dist < bestD) {
        bestD = dist;
        best = { planet: d.index };
      }
    }
    for (const rn of this.starfield.visibleNodes()) {
      const d = rn.data;
      if (!d.vel || rn.node.box.distanceToPoint(target) > r + d.vmax * Math.abs(dt) + 1e-9) continue;
      for (let i = 0; i < d.count; i++) {
        if (rn.sizes[i] <= 0) continue;
        const dist = starPosition(d, i, dt, v).distanceTo(target);
        if (dist < bestD) {
          bestD = dist;
          best = { data: d, i };
        }
      }
    }
    this.anchor = best;
  }

  /** Sets the clock to a date (Julian); it runs on from there at the chosen speed. */
  private setClock(jd: number): void {
    const c = this.planetClock;
    c.jd = Math.min(Math.max(jd, CLOCK_MIN_JD), CLOCK_MAX_JD);
    c.ms = performance.now();
    c.speed = this.store.get().planetSpeed;
    this.candidatesDirty = true;
    // the address bar's link carries the new date
    this.scheduleHash();
  }

  /** Whether the clock shows the present (within half a minute). */
  private clockAtNow(jd: number): boolean {
    return Math.abs(jd - julianDate(Date.now())) * 86_400 < 30;
  }

  /** The date drawn as the cards write it (with the time of day while the clock runs slowly). */
  private clockText(jd: number): string {
    return formatClockDate(jd, this.store.get().planetSpeed <= 1 / 24);
  }

  /** Per frame: loads the planets when the view comes close to the stars, and draws them. */
  private updatePlanets(s: Settings, scale: number): void {
    if (s.planets && s.radius < 2) void this.ensurePlanets();
    this.planetLayer.showZones = s.habitableZones;
    this.planetLayer.showUnknownMoons = s.unknownMoons;
    this.planetLayer.selected = this.selectedPlanet;
    this.planetLayer.update(this.nav.target, s.radius, this.camera, scale, this.renderer.getPixelRatio(), this.planetJd(), s.planets);
    if (s.probes && s.radius < 2) void this.ensureProbes();
    const jd = this.planetJd();
    this.probeLayer.update(this.nav.target, s.radius, this.camera, scale, this.renderer.getPixelRatio(), jd, s.probes);
    if (this.selectedProbe !== null) {
      this.selMarker.show(this.probeLayer.position(this.selectedProbe), this.renderer.getPixelRatio());
      this.probeCard.update(jd, this.clockText(jd));
    }
    if (this.selectedPlanet !== null) this.planetCard.setDate(this.clockText(jd), jd);
    // the clock whenever the stars (which move with it), planets or spacecraft can be seen: not at
    // galaxy scales (planets and spacecraft as large as for their labels; with some hysteresis)
    const drawn = this.planetLayer.drawn;
    const probes = this.probeLayer.drawn;
    const stars = !starsHidden(s.radius);
    const shown = this.timeShown
      ? stars || (s.planets && drawn.some((d) => d.alpha >= 0.3 && d.orbitPx >= 10)) || probes.some((d) => d.alpha >= 0.3)
      : stars || (s.planets && drawn.some((d) => d.alpha >= 0.5 && d.orbitPx >= 16)) || probes.some((d) => d.alpha >= 0.5);
    if (shown !== this.timeShown) {
      this.timeShown = shown;
      this.timeControl.show(shown);
    }
    this.timeControl.update(jd, this.clockAtNow(jd), s.planetSpeed);
    // the selection marker follows a moving planet
    if (this.selectedPlanet !== null) this.selMarker.show(this.planetLayer.livePosition(this.selectedPlanet), this.renderer.getPixelRatio());
  }

  /** Labels of the planets drawn, once their orbits are large enough on screen. */
  private planetCandidates(cands: LabelCandidate[]): void {
    const cat = this.planetLayer.catalogue;
    if (!cat) return;
    const lang = getLang();
    for (const d of this.planetLayer.drawn) {
      if ((d.orbitPx < 16 || d.alpha < 0.5) && d.index !== this.selectedPlanet) continue;
      const p = cat.planets[d.index];
      // moons after the planets, the larger first
      const logL = p.parent !== null ? 1 + Math.log10(Math.max(p.radius * 6371, 1)) / 2 : 3;
      cands.push({ key: `p:${d.index}`, pos: d.pos, text: planetName(p, lang), rank: 0, logL, planet: d.index });
    }
  }

  /** The planet under the pointer: its label, else its symbol (or within a few pixels of it). */
  private pickPlanet(clientX: number, clientY: number, touch: boolean): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const label = labelUnder(this.labels.hits, mx, my, touch ? 6 : 2);
    if (label) return label.c.planet ?? null;
    let best: number | null = null;
    let bestD = Infinity;
    const v = new Vector3();
    for (const d of this.planetLayer.drawn) {
      if (d.alpha < 0.3) continue;
      v.copy(d.pos).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * rect.width;
      const sy = (1 - (v.y * 0.5 + 0.5)) * rect.height;
      const dist = Math.hypot(sx - mx, sy - my);
      if (dist <= d.px + (touch ? 14 : 8) && dist < bestD) {
        best = d.index;
        bestD = dist;
      }
    }
    return best;
  }

  private selectPlanet(i: number | null): void {
    const cat = this.planetLayer.catalogue;
    this.select(null);
    if (!cat || i === null) return;
    this.selectedPlanet = i;
    this.labels.selectedKey = `p:${i}`;
    this.showPlanetCard();
    this.candidatesDirty = true;
    this.scheduleHash();
  }

  private showPlanetCard(): void {
    const cat = this.planetLayer.catalogue;
    const i = this.selectedPlanet;
    if (!cat || i === null) {
      this.planetCard.show(null, null);
      return;
    }
    const jd = this.planetJd();
    this.planetCard.show(cat, i, this.hostName(cat.hosts[cat.planets[i].host]), this.clockText(jd), jd);
  }

  /** A host star's name on the map (its archive name while its node is not loaded). */
  private hostName(h: PlanetHost): string {
    const data = this.loader?.get(h.path);
    if (data && data.flags[h.index] & Flag.SUN) return t('theSun');
    const n = data?.names.get(h.index);
    return n ? localName(n.en, n.de) : h.name === 'Sun' ? t('theSun') : h.name;
  }

  /** Flies to a planet's star, close enough to show its orbit (the camera's direction stays). */
  private flyToPlanet(i: number): void {
    const cat = this.planetLayer.catalogue;
    if (!cat) return;
    const p = cat.planets[i];
    // a moon: to its planet, close enough for its orbit; the view follows the planet
    if (p.parent !== null) {
      this.nav.flyTo(this.planetLayer.position(p.parent, this.planetJd()), distanceForRadius((1.6 * p.a * (1 + p.e)) / AU_PER_LY));
      this.follow({ planet: p.parent });
      return;
    }
    this.nav.flyTo(cat.hosts[p.host].pos, distanceForRadius((1.6 * p.a * (1 + p.e)) / AU_PER_LY));
  }

  /** Centres the view on a planet or moon (where it is now) and follows it. */
  private centrePlanet(i: number): void {
    if (!this.planetLayer.catalogue) return;
    this.nav.flyTo(this.planetLayer.position(i, this.planetJd()));
    this.follow({ planet: i });
  }

  /** Follows a star or planet from the flight just started (it may move fast on the way). */
  private follow(a: Anchor): void {
    this.anchor = a;
    this.anchorFlights = this.nav.flights;
    this.anchorSnap = true;
  }

  /** Flies to a star with planets, close enough to show all their orbits. */
  private flyToSystem(key: string): void {
    const cat = this.planetLayer.catalogue;
    const h = cat?.byStar.get(key);
    if (!cat || h === undefined) return;
    const host = cat.hosts[h];
    this.nav.flyTo(host.pos, distanceForRadius(1.3 * host.reach));
  }

  private rebuildCandidates(): void {
    const s = this.store.get();
    const target = this.nav.target;
    const camPos = this.camera.position;
    const r2 = s.radius * s.radius;
    const cands: LabelCandidate[] = [];
    let inView = 0;
    let lit = 0;
    // the best named stars and unnamed stars by label priority, among those on screen (a large
    // view holds tens of thousands of named stars; candidates are rebuilt after each view change)
    const named = new TopK<{ d: NodeData; i: number; size: number }>(namedCandidateLimit(s.labelCount));
    // zoomed out to galaxy scales: only the Sun is labelled, then no star at all
    const labelMode = starLabelMode(s.radius);
    const unnamed = new TopK<{ d: NodeData; i: number; size: number }>(s.labelDesignations && labelMode === 'all' ? Math.min(s.labelCount, 200) : 0);
    const vp = this.viewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;

    const tx = target.x;
    const ty = target.y;
    const tz = target.z;
    const cx = camPos.x;
    const cy = camPos.y;
    const cz = camPos.z;
    const dt = this.drawDt;
    // close up, a star drawn at its true size keeps its label while any of it is in the sphere
    const closeUp = s.radius < DISC_RADIUS;
    const reach = closeUp ? MAX_STAR_RADIUS_LY : 0;
    const cut = this.impCut;
    for (const rn of starsHidden(s.radius) ? [] : this.drawnNodes()) {
      const d = rn.data;
      // quick reject: node entirely outside the sphere
      if (rn.node.box.distanceToPoint(target) > s.radius + reach + rn.data.vmax * Math.abs(rn.data.movedTo)) continue;
      for (let i = 0; i < d.count; i++) {
        const x = starCoord(d, 3 * i, dt);
        const y = starCoord(d, 3 * i + 1, dt);
        const z = starCoord(d, 3 * i + 2, dt);
        const dx = x - tx;
        const dy = y - ty;
        const dz = z - tz;
        const dd = dx * dx + dy * dy + dz * dz;
        if (dd > r2 && !(closeUp && Math.sqrt(dd) - starRadiusLy(d, i) <= s.radius)) continue;
        if (rn.sizes[i] <= 0 || (rn.markedOnly && rn.marks[i] < MARK_FILTER)) continue;
        const under = cut > NO_CUT && this.underCut(rn, i, x - cx, y - cy, z - cz, cut);
        if (under && rn.marks[i] < MARK_FILTER) continue;
        inView++;
        // (a faction's or the filter's star below the cut is a marker: it does not make the view crowded)
        if (!under) lit++;
        if (labelMode === 'none') continue;
        const sun = (d.flags[i] & Flag.SUN) !== 0;
        if (labelMode === 'sun' && !sun) continue;
        const name = d.names.get(i);
        if (!name && !sun && unnamed.k === 0) continue;
        if (!sun && !onScreen(vp, x, y, z)) continue;
        const ex = x - cx;
        const ey = y - cy;
        const ez = z - cz;
        const dist = Math.sqrt(ex * ex + ey * ey + ez * ez);
        const top = name || sun ? named : unnamed;
        const score = name || sun ? starPriority(starLogL(d, i), dist, sun ? 0 : name!.rank, apparentMag(d, i), sun) : starPriority(starLogL(d, i), dist, 99, undefined);
        if (score > top.threshold) top.push(score, { d, i, size: rn.sizes[i] });
      }
    }
    // stars hidden (galaxy scales): the Sun keeps its label, from the root node (not drawn)
    if (labelMode === 'sun' && named.items().length === 0) {
      const root = this.octree ? this.loader?.get(this.octree.root.path) : undefined;
      const i = root ? sunIndex(root) : -1;
      if (root && i >= 0) named.push(Infinity, { d: root, i, size: 0 });
    }
    // close up, labels keep clear of the stars drawn at their true size
    const close = s.radius < DISC_RADIUS;
    for (const { d, i, size } of named.items()) {
      const name = d.names.get(i);
      const sun = (d.flags[i] & Flag.SUN) !== 0;
      const sys = d.systems.get(i);
      const sysInfo = sys !== undefined ? d.systemInfo.get(sys) : undefined;
      cands.push({
        key: `${d.path}:${i}`,
        ref: { data: d, index: i },
        pos: this.starAt(d, i),
        text: sun ? t('theSun') : localName(name!.en, name!.de),
        rank: sun ? 0 : name!.rank,
        logL: starLogL(d, i),
        sun,
        sys,
        sysName: sysInfo?.nameEn ? localName(sysInfo.nameEn, sysInfo.nameDe) : undefined,
        appMag: apparentMag(d, i),
        size,
        trueRadius: close ? starRadiusLy(d, i) : undefined,
      });
    }
    for (const { d, i, size } of unnamed.items()) {
      cands.push({
        key: `${d.path}:${i}`,
        ref: { data: d, index: i },
        pos: this.starAt(d, i),
        text: designationOf(d, i),
        rank: 99,
        logL: starLogL(d, i),
        size,
        trueRadius: close ? starRadiusLy(d, i) : undefined,
      });
    }
    this.routeCandidates(cands);
    this.filterCandidates(cands);
    this.galaxyCandidates(cands);
    this.planetCandidates(cands);
    this.probeCandidates(cands);
    // Keep the selected star labelled even if it is outside the candidate set.
    if (this.selected && !cands.some((c) => c.key === this.selected!.key)) {
      cands.push({
        key: this.selected.key,
        pos: this.selected.pos,
        text: displayName(this.selected),
        rank: 0,
        logL: 0,
        sys: this.selected.system?.id,
      });
    }
    this.labels.candidates = cands;
    this.inView = inView;
    this.litInView = lit;
    // only the view-dependent values: rebuilding the card here would swallow clicks on its buttons
    if (this.selected) this.info.updateView(this.nav.target);
    if (this.selectedGalaxy !== null) this.galaxyCard.updateView(this.nav.target);
  }

  /**
   * Route labels: every waypoint is a candidate, also outside the visible sphere (the route is
   * drawn there too), ahead of all other stars (see labelScore); start and destination are always
   * labelled.
   */
  private routeCandidates(cands: LabelCandidate[]): void {
    const ends = [this.planner.from, this.planner.to].filter((e): e is RouteEnd => !!e);
    if (!this.route && !ends.length) return;
    const byKey = new Map(cands.map((c) => [c.key, c]));
    const at = this.nav.tourIndex;
    for (const [k, w] of (this.route?.waypoints ?? []).entries()) {
      const key = `${w.data.path}:${w.index}`;
      const c = byKey.get(key) ?? this.candidateOf(w.data, w.index);
      c.route = true;
      // the star a flyby is at is always labelled
      if (k === at) c.pinned = true;
      if (!byKey.has(key)) {
        byKey.set(key, c);
        cands.push(c);
      }
    }
    for (const e of ends) {
      const key = `${e.path}:${e.index}`;
      const c = byKey.get(key);
      if (c) {
        c.pinned = true;
        continue;
      }
      const data = this.loader?.get(e.path);
      const pinned: LabelCandidate = {
        key,
        ref: data && e.index < data.count ? { data, index: e.index } : undefined,
        pos: new Vector3(e.pos.x, e.pos.y, e.pos.z),
        text: this.routeNames.end(e),
        rank: 0,
        logL: 0,
        pinned: true,
      };
      byKey.set(key, pinned);
      cands.push(pinned);
    }
  }

  /** Label candidate of star i of a node. */
  private candidateOf(d: NodeData, i: number): LabelCandidate {
    const name = d.names.get(i);
    const sun = (d.flags[i] & Flag.SUN) !== 0;
    const sys = d.systems.get(i);
    const sysInfo = sys !== undefined ? d.systemInfo.get(sys) : undefined;
    return {
      key: `${d.path}:${i}`,
      ref: { data: d, index: i },
      pos: this.starAt(d, i),
      text: this.starName(d, i),
      rank: sun ? 0 : (name?.rank ?? 99),
      logL: starLogL(d, i),
      sun,
      sys,
      sysName: sysInfo?.nameEn ? localName(sysInfo.nameEn, sysInfo.nameDe) : undefined,
      appMag: apparentMag(d, i),
      size: this.starfield.get(d.path)?.sizes[i],
      // close up, the label keeps clear of a disc drawn at its true size
      trueRadius: this.store.get().radius < DISC_RADIUS ? starRadiusLy(d, i) : undefined,
    };
  }

  private updateStatus(): void {
    if (!this.loader) return;
    const loaded = this.starfield.visiblePointCount();
    const g = this.galaxiesInView;
    const galaxies = g === 1 ? t('statsGalaxiesOne') : t('statsGalaxies', { n: formatNumber(g) });
    // at galaxy scales without stars: the galaxies alone
    let text = loaded === 0 && g > 0 ? galaxies : t('stats', { loaded: formatNumber(loaded), visible: formatNumber(this.inView) });
    if (loaded > 0 && g > 0) text += ` · ${galaxies}`;
    const pending = this.loader.pendingCount;
    if (pending > 0) text += ` · ${pending === 1 ? t('statsLoadingOne') : t('statsLoading', { pending: formatNumber(pending) })}`;
    this.status.textContent = text;
  }

  // ------------------------------------------------------------------ picking & selection

  private setupPointer(): void {
    const dom = this.renderer.domElement;
    // a tap is a single pointer that went down and up without moving; pinches never count.
    // Times are those of the input events (e.timeStamp), not of their handling: the page can be
    // busy for a moment after a tap (card, labels), which must not break a double-tap.
    const taps = new TapDetector(6, 600);
    // a double-tap: the second press starts within DOUBLE_TAP_MS of the first tap's release, near it
    let secondTap = false;
    dom.addEventListener('pointerdown', (e) => {
      taps.down(e.pointerId, e.clientX, e.clientY, e.timeStamp, e.isPrimary);
      if (e.isPrimary) {
        secondTap =
          e.timeStamp - this.lastTap.time < DOUBLE_TAP_MS &&
          Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 30;
      }
    });
    dom.addEventListener('pointercancel', (e) => taps.cancel(e.pointerId));
    dom.addEventListener('pointerup', (e) => {
      if (!taps.up(e.pointerId, e.clientX, e.clientY, e.timeStamp)) return;
      // (while the settings panel is open, its scrim catches every press beside it)
      const touch = e.pointerType === 'touch';
      // a galaxy's label, a planet (label or symbol), then the stars, then the galaxies themselves
      const galaxyLabel = this.galaxyLabelAt(e.clientX, e.clientY, touch);
      const probe = galaxyLabel === null ? this.pickProbe(e.clientX, e.clientY, touch) : null;
      const planet = galaxyLabel === null && probe === null ? this.pickPlanet(e.clientX, e.clientY, touch) : null;
      const hit = galaxyLabel === null && planet === null && probe === null ? this.pickAt(e.clientX, e.clientY, touch ? 22 : 14) : null;
      const galaxy = galaxyLabel ?? (hit || planet !== null || probe !== null ? null : this.pickGalaxy(e.clientX, e.clientY, touch ? 22 : 12));
      const isDouble = secondTap;
      secondTap = false;
      // after a double-tap the next tap starts a new pair
      this.lastTap = isDouble ? { time: 0, x: 0, y: 0 } : { time: e.timeStamp, x: e.clientX, y: e.clientY };
      if (probe !== null) {
        this.selectProbe(probe);
        if (isDouble) this.nav.flyTo(this.probeLayer.position(probe).clone());
      } else if (planet !== null) {
        this.selectPlanet(planet);
        if (isDouble) {
          this.nav.flyTo(this.planetLayer.livePosition(planet).clone());
          this.follow({ planet });
        }
      } else if (hit) {
        this.select(hit);
        if (isDouble) this.doubleTapStar(hit);
      } else if (galaxy !== null) {
        this.selectGalaxy(galaxy);
        if (isDouble) this.flyToGalaxy(galaxy);
      } else if (!isDouble) {
        this.select(null);
      }
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /**
   * The card (and on phones the route box above it) opens right over the tapped star: the second
   * tap of a double-tap then lands on it. Such a press (by its input time, close to the first tap)
   * is caught there and flies to the selected star, like a double-tap on the map.
   */
  private catchSecondTap(el: HTMLElement): void {
    let caught: number | null = null;
    let swallowClick = false;
    const isSecondTap = (e: PointerEvent) =>
      e.isPrimary &&
      (!!this.selected || this.selectedGalaxy !== null || this.selectedPlanet !== null || this.selectedProbe !== null) &&
      e.timeStamp - this.lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 30;
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (!isSecondTap(e)) return;
        caught = e.pointerId;
        e.preventDefault();
        e.stopPropagation();
      },
      { capture: true },
    );
    el.addEventListener(
      'pointerup',
      (e) => {
        if (caught !== e.pointerId) return;
        caught = null;
        swallowClick = true;
        e.preventDefault();
        e.stopPropagation();
        this.lastTap = { time: 0, x: 0, y: 0 };
        if (this.selected) this.doubleTapStar(this.selected);
        else if (this.selectedGalaxy !== null) this.flyToGalaxy(this.selectedGalaxy);
        else if (this.selectedPlanet !== null) {
          this.nav.flyTo(this.planetLayer.livePosition(this.selectedPlanet).clone());
          this.follow({ planet: this.selectedPlanet });
        }
        else if (this.selectedProbe !== null) this.nav.flyTo(this.probeLayer.position(this.selectedProbe).clone());
      },
      { capture: true },
    );
    el.addEventListener('pointercancel', () => (caught = null), { capture: true });
    el.addEventListener(
      'click',
      (e) => {
        if (!swallowClick) return;
        swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      { capture: true },
    );
  }

  private pickAt(clientX: number, clientY: number, radiusPx: number): StarInfo | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const vp = new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const m = vp.elements;
    const s = this.store.get();
    const target = this.nav.target;
    const cam = this.camera.position;
    const r2 = s.radius * s.radius;
    // sprite sizes as the shader draws them (large star sizes make discs much wider than the pick radius)
    const u = this.starfield.material.uniforms;
    const pr = this.renderer.getPixelRatio();
    const scale = u.uScale.value as number;
    const minPx = u.uMinPx.value as number;
    const maxPx = u.uMaxPx.value as number;
    let best: { d: number; dist: number; data: NodeData; i: number; preferred: boolean } | null = null;
    // stars that stand out (coloured by the data layer rather than grey, or rimmed for their planets) win
    const layer = (!!this.stylePlan.color || !!this.stylePlan.size) && s.missingStyle === 'dim';
    const prefer = (rn: RenderedNode, i: number) => (layer && !rn.missing[i]) || (s.planetMarks && rn.marks[i] > 0) || rn.marks[i] >= MARK_FILTER;
    // stars within the pick radius (a crowded view lets labelled stars win)
    let nearby = 0;
    const dt = this.drawDt;
    for (const rn of this.drawnNodes()) {
      const d = rn.data;
      if (rn.node.box.distanceToPoint(target) > s.radius + rn.data.vmax * Math.abs(rn.data.movedTo)) continue;
      for (let i = 0; i < d.count; i++) {
        if (rn.sizes[i] <= 0 || (rn.markedOnly && rn.marks[i] < MARK_FILTER)) continue;
        const x = starCoord(d, 3 * i, dt);
        const y = starCoord(d, 3 * i + 1, dt);
        const z = starCoord(d, 3 * i + 2, dt);
        const ddx = x - target.x;
        const ddy = y - target.y;
        const ddz = z - target.z;
        if (ddx * ddx + ddy * ddy + ddz * ddz > r2) continue;
        // (a star left out by the completeness cut is not drawn: not picked either)
        if (this.impCut > NO_CUT && this.belowCut(rn, i, x - cam.x, y - cam.y, z - cam.z, this.impCut)) continue;
        const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (cw <= 0) continue;
        const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw + 1) * 0.5 * w;
        const sy = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw) * 0.5 * h;
        const dist = Math.hypot(sx - mx, sy - my);
        // the view depth (clip w is scaled, see render/clip.ts)
        const depth = depthOfClipW(this.camera, cw);
        // close up, a star drawn at its true size is hit anywhere on its disc
        const disc = s.radius < DISC_RADIUS ? (starRadiusLy(d, i) * scale) / (depth * pr) : 0;
        if (dist > radiusPx && dist > (SPRITE_CORE * maxPx) / (2 * pr) && dist > disc) continue;
        let core = (SPRITE_CORE * spritePx(rn.sizes[i], s.starSize * starCloseScale(s.radius), scale, depth, minPx, maxPx)) / (2 * pr);
        core = Math.max(core, disc);
        if (dist <= radiusPx) nearby++;
        const preferred = prefer(rn, i);
        const score = pickScore({ dist, core, named: d.names.has(i), logL: starLogL(d, i), preferred }, radiusPx);
        if (score !== null && (!best || score < best.d)) best = { d: score, dist, data: d, i, preferred };
      }
    }
    const usual = best ? this.starInfo(best.data, best.i) : null;
    // Labelled stars first: a click on a name picks its star; in crowded views the labelled star
    // near the pointer is what the user aims at, even where fainter stars lie closer.
    const touch = radiusPx > 16;
    const near = labelledStarNear(this.labels.hits, mx, my, LABELLED_RADIUS[touch ? 'touch' : 'mouse']);
    // a star that stands out keeps the pick against a labelled one that does not (except on its name)
    const ref = near?.hit.c.ref;
    const rnNear = ref ? this.starfield.get(ref.data.path) : undefined;
    const nearPreferred = !!(ref && rnNear && prefer(rnNear, ref.index));
    // right on a labelled star's dot: that star, even under another star's name
    if (near && near.dist <= PRECISE_PX[touch ? 'touch' : 'mouse'] && (nearPreferred || !best?.preferred)) return this.labelStar(near.hit.c) ?? usual;
    const onText = labelUnder(this.labels.hits, mx, my, touch ? 6 : 2);
    if (onText) return this.labelStar(onText.c) ?? usual;
    if (
      near &&
      near.hit.c.key !== usual?.key &&
      !(best?.preferred && !nearPreferred) &&
      labelledWins(near.dist, best && { dist: best.dist, disc: best.d <= -1e6 }, touch, nearby)
    ) {
      return this.labelStar(near.hit.c) ?? usual;
    }
    return usual;
  }

  /** The star of a label, if its data is at hand. */
  private labelStar(c: LabelCandidate): StarInfo | null {
    if (this.selected && c.key === this.selected.key) return this.selected;
    return c.ref ? this.starInfo(c.ref.data, c.ref.index) : null;
  }

  private starInfo(d: NodeData, i: number): StarInfo {
    const name = d.names.get(i);
    const sysId = d.systems.get(i);
    const sys = sysId !== undefined ? d.systemInfo.get(sysId) : undefined;
    return {
      key: `${d.path}:${i}`,
      nameEn: name?.en ?? null,
      nameDe: name?.de ?? null,
      designation: designationOf(d, i),
      alt: name?.alt ?? [],
      pos: this.starAt(d, i),
      vel: d.vel ? new Vector3(d.vel[3 * i], d.vel[3 * i + 1], d.vel[3 * i + 2]) : null,
      absMag: d.absMag[i],
      logL: d.logL[i],
      teff: d.teff[i],
      flags: d.flags[i],
      gaiaDr4: gaiaDr4Of(d, i),
      distErr: d.distErr[i],
      spec: d.spec[i],
      specType: d.spectralTypes.get(i) ?? null,
      planets: planetsOf(d, i),
      systemPrimary: sys?.primary ?? null,
      system:
        sysId !== undefined && sys
          ? { id: sysId, nameEn: sys.nameEn ?? designationOf(d, i), nameDe: sys.nameDe, members: sys.members }
          : null,
    };
  }

  /** Any selection change (by the user or a completed search pick) ends a pending search pick. */
  private select(info: StarInfo | null): void {
    this.pendingSelect = null;
    this.selected = info;
    if (this.selectedGalaxy !== null) {
      this.selectedGalaxy = null;
      this.galaxyCard.show(null, null, this.nav.target);
    }
    if (this.selectedPlanet !== null) {
      this.selectedPlanet = null;
      this.planetCard.show(null, null);
    }
    if (this.selectedProbe !== null) {
      this.selectedProbe = null;
      this.probeCard.show(null, null);
    }
    this.labels.selectedKey = info?.key ?? null;
    this.selMarker.show(info?.pos ?? null, this.renderer.getPixelRatio());
    this.info.show(info, this.nav.target);
    this.highlightJumps();
    this.candidatesDirty = true;
    this.scheduleHash();
  }

  // ------------------------------------------------------------------ jump network

  /** How many links a place wants: by luminosity or by the position on an attribute's scale. */
  private capacityRule(s: Settings): CapacityRule {
    const info = s.jumpBy ? attributeInfo(s.jumpBy, this.attrs) : null;
    const get = info?.type === 'number' ? valueGetter(s.jumpBy, this.attrs) : null;
    if (get) return attributeCapacity(get, numericScale(s.jumpBy, this.attrs), s.jumpFaint, s.jumpBright);
    return { by: 'luminosity', faint: s.jumpFaint, sun: s.jumpSun, bright: s.jumpBright };
  }

  /**
   * Computes the network from the shown stars around the view centre: the places here, the links
   * in a worker (the map goes on meanwhile and shows the last network until the new one is there;
   * a newer computation, or the network switched off, drops the result).
   */
  private recomputeJumps(): void {
    this.jumpDirty = false;
    const s = this.store.get();
    const t0 = performance.now();
    const gen = ++this.jumpGen;
    const centre = this.nav.target;
    const region = s.radius + jumpMargin(linkSettings(s));
    const opt: NetworkOptions = {
      centre: { x: centre.x, y: centre.y, z: centre.z },
      radius: region,
      capacity: this.capacityRule(s),
      nodeKey: (path) => this.nodeKey(path),
      maxPlaces: MAX_PLACES,
      ...linkSettings(s),
      maxCandidates: MAX_PAIRS,
    };
    if (!this.jumpRegion) {
      // without all stars of the region the links would depend on the camera: not computed
      this.showJumps(gen, { ...computeNetwork([], opt), overflow: this.jumpBlocked?.kind ?? 'detail' }, t0, performance.now() - t0, s.radius);
      return;
    }
    const sources = this.starfield.visibleNodes().filter((rn) => rn.node.box.distanceToPoint(centre) <= region + rn.data.vmax * Math.abs(rn.data.movedTo));
    this.jumpPending = gen;
    const net = computeNetworkAsync(sources, opt);
    // (the main thread's share: grouping the places, before the worker takes over)
    const main = performance.now() - t0;
    net.then(
      (n) => this.showJumps(gen, n, t0, main, s.radius),
      (err) => {
        console.error('jump network failed', err);
        if (gen === this.jumpGen) this.jumpPending = 0;
      },
    );
  }

  /** A computed network is shown, unless a newer computation started or the network is off. */
  private showJumps(gen: number, net: JumpNetwork, t0: number, main: number, radius: number): void {
    if (gen !== this.jumpGen) return;
    this.jumpPending = 0;
    const s = this.store.get();
    if (!s.jumps) return;
    if (net.overflow === 'places' || net.overflow === 'pairs') {
      // the region's extra stars are of no use: the level of detail goes back to the sphere
      this.jumpBlocked = { kind: net.overflow, centre: new Vector3(net.centre.x, net.centre.y, net.centre.z), radius };
      this.lodDirty = true;
    }
    const wasOverflow = !!this.jumpLines.network?.overflow;
    // all links of the region: the shader fades them out at the edge of the visible sphere, so
    // the view can move by up to three jump ranges before links go missing
    const t1 = performance.now();
    this.jumpLines.set(net, s.jumpColor);
    this.highlightJumps();
    this.lastJump = performance.now();
    // the main thread's time (grouping, drawing), which a moving view waits for when it is long
    this.jumpCost = main + (this.lastJump - t1);
    if (import.meta.env.DEV) {
      const { places, links, overflow } = net;
      console.debug(`jumps: ${places.count} places, ${links.candidates} pairs, ${links.count} links, ${overflow ?? 'ok'}, ${(this.lastJump - t0).toFixed(1)} ms (main thread ${this.jumpCost.toFixed(1)} ms)`);
    }
    if (wasOverflow !== !!net.overflow) this.updateLegend();
    this.updateJumpStatus();
    this.info.updateJumps();
  }


  private highlightJumps(): void {
    const net = this.jumpLines.network;
    if (!net || !this.selected) return this.jumpLines.highlight(-1);
    const { path, i } = parseStarKey(this.selected.key);
    this.jumpLines.highlight(placeOfStar(net.places, path, i));
  }

  private updateJumpStatus(): void {
    const s = this.store.get();
    const net = this.jumpLines.network;
    if (s.jumps && this.routeOnly) return this.panel.setJumpStatus(t('jumpRouteOnly', { r: formatLy(3 * s.jumpRange) }));
    if (!s.jumps || !net) return this.panel.setJumpStatus('');
    if (net.overflow === 'places') return this.panel.setJumpStatus(t('jumpTooMany', { n: formatNumber(MAX_PLACES) }), true);
    if (net.overflow === 'pairs') return this.panel.setJumpStatus(t('jumpTooManyPairs'), true);
    if (net.overflow === 'detail') return this.panel.setJumpStatus(t('jumpIncomplete'), true);
    // counted inside the visible sphere
    const { places, links } = net;
    const p = places.positions;
    const { x: cx, y: cy, z: cz } = net.centre;
    const r2 = s.radius * s.radius;
    const inside = new Uint8Array(places.count);
    let nPlaces = 0;
    for (let k = 0; k < places.count; k++) {
      const dx = p[3 * k] - cx;
      const dy = p[3 * k + 1] - cy;
      const dz = p[3 * k + 2] - cz;
      if (dx * dx + dy * dy + dz * dz <= r2) {
        inside[k] = 1;
        nPlaces++;
      }
    }
    let nLinks = 0;
    for (let k = 0; k < links.count; k++) if (inside[links.a[k]] || inside[links.b[k]]) nLinks++;
    this.panel.setJumpStatus(jumpStatsText(nLinks, nPlaces));
  }

  /** Display name of star i of a node. */
  private starName(d: NodeData, i: number): string {
    if (d.flags[i] & Flag.SUN) return t('theSun');
    const name = d.names.get(i);
    return name ? localName(name.en, name.de) : designationOf(d, i);
  }

  /** The info card's list of the links of a star's place. */
  /**
   * The jump links of a star for its card: from the view's network, else (zoomed out with a route
   * shown) from the route's corridor; otherwise why there are none to list.
   */
  private jumpListing(info: StarInfo): JumpListing | JumpGap | null {
    const s = this.store.get();
    if (!s.jumps) return { gap: 'off' };
    const { path, i } = parseStarKey(info.key);
    const net = this.jumpLines.network;
    if (net && !this.routeOnly && !net.overflow) {
      const found = linksOfStar(net, path, i);
      if (found) return this.listingOf(net, found, info, path, i);
    }
    // a star near the route: its links in the corridor's network are those of the full network
    const c = this.planner.corridor;
    if (c && c.net.range === s.jumpRange && segmentDistance(info.pos, c.from, c.to) <= c.width) {
      const found = linksOfStar(c.net, path, i);
      if (found) return this.listingOf(c.net, found, info, path, i);
    }
    return { gap: 'zoom' };
  }

  private listingOf(net: JumpNetwork, found: { place: number; links: PlaceLink[] }, info: StarInfo, path: string, i: number): JumpListing {
    const { places } = net;
    const rep = places.sources[places.repSource[found.place]].data;
    const repIndex = places.repIndex[found.place];
    let via: string | null = null;
    if (rep.path !== path || repIndex !== i) {
      // the system's name, or the star a close neighbour without a system id was merged with
      const sameSystem = !!info.system && rep.systems.get(repIndex) === info.system.id;
      via = sameSystem ? localName(info.system!.nameEn, info.system!.nameDe) : this.starName(rep, repIndex);
    }
    return {
      via,
      range: net.range,
      links: found.links.map((l) => {
        const d = places.sources[places.repSource[l.partner]].data;
        const k = places.repIndex[l.partner];
        return { name: this.starName(d, k), distance: l.length, kind: l.kind, pick: () => this.pickJump(d, k) };
      }),
    };
  }

  /** The button on a card without jump links: switches the network on, or zooms in to the star. */
  private jumpGap(info: StarInfo, gap: JumpGap['gap']): void {
    const s = this.store.get();
    if (gap === 'off') {
      this.store.set({ jumps: true });
      return;
    }
    // close enough for the network (a route alone is drawn beyond three jump ranges)
    const r = Math.min(20, 2.5 * s.jumpRange);
    if (!s.autoRadius && s.radius > r) this.store.set({ radius: r });
    this.nav.flyTo(info.pos, Math.min(this.nav.distance, distanceForRadius(r)));
  }

  /** A star picked in the info card's jump list: select it and centre the view on it. */
  private pickJump(d: NodeData, i: number): void {
    const info = this.starInfo(d, i);
    this.select(info);
    this.nav.flyTo(info.pos);
  }

  private pickSearch(hit: SearchHit): void {
    if (hit.path === 'g') {
      this.selectGalaxy(hit.index);
      this.flyToGalaxy(hit.index);
      return;
    }
    if (hit.path === 'p') {
      this.selectPlanet(hit.index);
      this.flyToPlanet(hit.index);
      return;
    }
    if (hit.path === 'k') {
      this.selectProbe(hit.index);
      this.flyToProbe(hit.index);
      return;
    }
    const s = this.store.get();
    // a fixed radius: close enough to see the sphere; radius follows zoom: the zoom stays
    const dist = MathUtils.clamp(this.nav.distance, distanceForRadius(RADIUS_MIN), s.autoRadius ? Infinity : Math.max(s.radius * 1.8, 10));
    const data = this.loader?.get(hit.path);
    // the index's positions are rounded to 0.001 ly: the node's exact one where it is loaded
    // (close up, a few AU across, the rounded one would miss the star)
    const info = data ? this.starInfo(data, hit.index) : null;
    this.nav.flyTo(info?.pos ?? hit.pos, dist);
    this.searchTarget = info ? null : { hit, pos: hit.pos.clone() };
    if (info) {
      this.select(info);
    } else if (this.loader && !this.loader.hasFailed(hit.path)) {
      this.pendingSelect = hit;
      // make sure the node gets loaded even if the LOD would not choose it yet (in a large
      // dataset its row may first have to come from a sub-manifest)
      void this.reachNode(hit.path).then((node) => {
        if (node && this.loader && this.pendingSelect === hit) this.loader.request([...this.lodSelectedNodes(), node], QUALITY_BUDGET[s.quality] * 2);
      });
    }
  }

  /** Stable key of a node for the jump network's tie-breaks (see nodeKeyOf). */
  private nodeKey(path: string): number {
    const n = this.octree?.nodes.get(path);
    return n ? nodeKeyOf(n) : 0;
  }

  /** Rows of a sub-manifest (m/<path>.json). */
  private fetchRows: FetchRows = async (file) => {
    const url = `${this.baseUrl}${file}`;
    const res = await fetch(url);
    if (!res.ok) throw new HttpError(res.status, url);
    return ((await res.json()) as SubManifest).nodes;
  };

  /** Sub-manifests that failed, by node path: not asked for again before this time. */
  private readonly subRetryAt = new Map<string, number>();

  /** Loads a node's sub-manifest (after a failure, again after a pause). */
  private loadSub(node: OctreeNode): void {
    if (!this.octree) return;
    if ((this.subRetryAt.get(node.path) ?? 0) > performance.now()) return;
    this.octree.loadSub(node, this.fetchRows).catch((err: unknown) => {
      console.warn('sub-manifest unavailable', node.sub, err);
      this.subRetryAt.set(node.path, performance.now() + 10_000);
    });
  }

  /** Makes sure the node of a path is known (loading sub-manifests on the way). */
  private async reachNode(path: string): Promise<OctreeNode | undefined> {
    if (!this.octree) return undefined;
    try {
      return await this.octree.reach(path, this.fetchRows);
    } catch (err) {
      console.warn('node unavailable', path, err);
      return undefined;
    }
  }

  private lodSelectedNodes(): OctreeNode[] {
    const out: OctreeNode[] = [];
    for (const p of this.selectedPaths) {
      const n = this.octree?.nodes.get(p);
      if (n) out.push(n);
    }
    return out;
  }

  // ------------------------------------------------------------------ filter

  /** The style plan of the settings, with the stars the filter found. */
  private planOf(s: Settings): StylePlan {
    return {
      ...buildPlan(s, this.attrs),
      highlight: this.filterHighlight(),
      factionMark: this.factionMarks.size ? (node, i) => this.factionMarks.get(node.path)?.[i] ?? 0 : null,
    };
  }

  private filterHighlight(): Highlight | null {
    const run = this.filterRun;
    if (!run?.done || !run.hits.length) return null;
    const set = run.set;
    return { has: (node, i) => set.get(node.path)?.has(i) === true, dim: this.filterBox.dim };
  }

  /** The nodes drawn: the view's, and those drawn only for the stars the filter found. */
  private drawnNodes(): RenderedNode[] {
    const marked = this.filterPaths.size || this.factionPaths.size ? this.starfield.markedNodes() : [];
    return marked.length ? [...this.starfield.visibleNodes(), ...marked] : this.starfield.visibleNodes();
  }

  /** The attributes the filter offers: the built-in ones and the user's (numbers and texts). */
  private filterAttributes(): FilterAttribute[] {
    const out: FilterAttribute[] = [];
    for (const b of BUILTIN_ATTRIBUTES) {
      // (spectral classes and planets have their own criteria)
      if (b.id === '@spec' || b.id === '@planets') continue;
      out.push({ id: b.id, name: t(b.label), type: b.type, categories: b.categories, unit: BUILTIN_UNITS[b.id] });
    }
    for (const d of this.attrs.defs) {
      if (d.type === 'color') continue;
      const info = attributeInfo(d.id, this.attrs);
      if (!info) continue;
      const categories = d.type === 'text' ? [...new Set([...this.attrs.values(d.id).entries()].map(([, v]) => String(v)))].sort((a, b) => a.localeCompare(b)) : undefined;
      out.push({ id: d.id, name: info.name, type: d.type, categories: categories && categories.length <= 60 ? categories : undefined });
    }
    return out;
  }

  /**
   * Searches the stars within the filter's radius: the sub-manifests of the sphere, then its
   * nodes (coarse to fine, up to FILTER_MAX_BYTES), then the scan (filterProgress).
   */
  private async runFilter(c: FilterCriteria): Promise<void> {
    const oct = this.octree;
    if (!oct || !this.loader) return;
    const token = ++this.filterToken;
    // the Sun is the origin of the world frame
    const centre = c.centre === 'sun' ? new Vector3() : this.nav.target.clone();
    this.filterRun = { token, criteria: c, centre, nodes: [], complete: true, done: false, failed: 0, hits: [], set: new Map() };
    this.filterPaths = new Set();
    this.stylePlan = this.planOf(this.store.get());
    this.styleDirty = true;
    this.candidatesDirty = true;
    this.filterBox.setState({ kind: 'expanding' });
    // potentially habitable planets are known from the planet catalogue
    if (c.planets === 'habitable') await this.ensurePlanets();
    // the sub-manifests of the sphere, as far as its nodes fit the budget
    for (let k = 0; k < 64; k++) {
      const todo = sphereNodes(oct.root, centre, c.radius, FILTER_MAX_BYTES).nodes.filter((n) => Octree.hasUnloaded(n));
      if (!todo.length) break;
      try {
        await Promise.all(todo.map((n) => oct.loadSub(n, this.fetchRows)));
      } catch (err) {
        console.warn('filter: sub-manifest unavailable', err);
        break;
      }
      if (this.filterRun?.token !== token) return;
    }
    const run = this.filterRun;
    if (run?.token !== token) return;
    const { nodes, complete } = sphereNodes(oct.root, centre, c.radius, FILTER_MAX_BYTES);
    run.nodes = nodes;
    run.complete = complete;
    this.lodDirty = true;
    this.filterProgress();
  }

  /** Progress of the filter's loading; once every node is there (or given up), the scan. */
  private filterProgress(): void {
    const run = this.filterRun;
    const loader = this.loader;
    if (!run || run.done || !run.nodes.length || !loader) return;
    let loaded = 0;
    let failed = 0;
    for (const n of run.nodes) {
      if (loader.get(n.path)) loaded++;
      else if (loader.hasFailed(n.path)) failed++;
    }
    if (loaded + failed < run.nodes.length) {
      this.filterBox.setState({ kind: 'loading', loaded, total: run.nodes.length });
      return;
    }
    const c = run.criteria;
    const s = this.store.get();
    const value = c.attr ? (valueGetter(c.attr.id, this.attrs) ?? undefined) : undefined;
    const match = starMatcher(c, { planetClass, value });
    const datas: NodeData[] = [];
    for (const n of run.nodes) {
      const d = loader.get(n.path);
      if (d) datas.push(d);
    }
    // only stars the settings show (brown and white dwarfs, distance uncertainty)
    run.hits = scanStars(datas, run.centre, c.radius, (d, i) => isStarVisible(d, i, s) && match(d, i), (d, i, out) => this.starAt(d, i, out), new Vector3());
    run.set = hitSet(run.hits);
    run.failed = failed;
    run.done = true;
    this.filterPaths = new Set(run.set.keys());
    this.stylePlan = this.planOf(s);
    this.styleDirty = true;
    this.lodDirty = true;
    this.candidatesDirty = true;
    this.showFilterResult();
  }

  /** The list of the stars found (again after a language change). */
  private showFilterResult(): void {
    const run = this.filterRun;
    if (!run?.done) return;
    const attr = run.criteria.attr ? this.filterAttributes().find((a) => a.id === run.criteria.attr!.id) : undefined;
    this.filterBox.setState({ kind: 'done', rows: this.filterRows(run.hits, attr), complete: run.complete, failed: run.failed, attrName: attr?.name ?? null });
  }

  /** The list's rows; with an attribute, each star's value of it (shown, sortable, exported). */
  private filterRows(hits: FilterHit[], attr?: FilterAttribute): FilterRow[] {
    const rows: FilterRow[] = [];
    const get = attr ? valueGetter(attr.id, this.attrs) : null;
    const def = attr ? this.attrs.def(attr.id) : undefined;
    const lang = this.store.get().lang;
    for (const h of hits) {
      const d = this.loader?.get(h.path);
      if (!d || h.index >= d.count) continue;
      const name = this.starName(d, h.index);
      const desig = designationOf(d, h.index);
      const row: FilterRow = {
        path: h.path,
        index: h.index,
        name,
        designation: desig !== name ? desig : null,
        dist: h.dist,
        spec: d.spectralTypes.get(h.index) ?? spectralClassOf(d.spec[h.index]),
        specCode: d.spec[h.index],
        planets: planetsOf(d, h.index),
      };
      const v = get?.(d, h.index);
      if (v !== undefined) {
        row.valueKey = v;
        const digits = attr ? BUILTIN_DIGITS[attr.id] : undefined;
        const text = typeof v === 'number' ? (digits !== undefined ? formatNumber(v, digits) : formatValue(v)) : def ? valueLabel(def, v, lang) : v;
        row.value = attr?.unit ? `${text} ${attr.unit}` : text;
      }
      rows.push(row);
    }
    return rows;
  }

  /** Removes the filter's marks (a new search shows them again). */
  private clearFilter(): void {
    this.filterToken++;
    this.filterRun = null;
    this.filterPaths = new Set();
    this.stylePlan = this.planOf(this.store.get());
    this.styleDirty = true;
    this.lodDirty = true;
    this.candidatesDirty = true;
  }

  /** A star of the list: selected, and the view flies to it (on a phone the panel closes). */
  private pickFilterRow(row: FilterRow): void {
    const d = this.loader?.get(row.path);
    const pos = d ? this.starAt(d, row.index) : this.filterRun?.centre.clone() ?? new Vector3();
    this.pickSearch({ nameEn: row.name, nameDe: null, path: row.path, index: row.index, pos, rank: 0, matched: row.name, designation: row.designation ?? row.name });
    if (window.matchMedia?.('(max-width: 700px)').matches) this.panel.toggle(false);
  }

  /** Labels for the stars found in view, ahead of the other unnamed stars. */
  private filterCandidates(cands: LabelCandidate[]): void {
    const run = this.filterRun;
    if (!run?.done || !run.hits.length || starsHidden(this.store.get().radius)) return;
    const target = this.nav.target;
    const r = this.store.get().radius;
    const byKey = new Map(cands.map((c) => [c.key, c]));
    const near: { d: NodeData; i: number; dist: number }[] = [];
    for (const h of run.hits) {
      const d = this.loader?.get(h.path);
      if (!d || h.index >= d.count) continue;
      const dist = this.starAt(d, h.index).distanceTo(target);
      if (dist <= r) near.push({ d, i: h.index, dist });
    }
    near.sort((a, b) => a.dist - b.dist);
    for (const { d, i } of near.slice(0, FILTER_LABELS)) {
      const key = `${d.path}:${i}`;
      const c = byKey.get(key) ?? this.candidateOf(d, i);
      c.rank = Math.min(c.rank, FILTER_LABEL_RANK);
      if (!byKey.has(key)) {
        byKey.set(key, c);
        cands.push(c);
      }
    }
  }

  /** The list as CSV, in the order shown, with the filter attribute's values. */
  private async exportFilter(rows: FilterRow[], attrName: string | null): Promise<void> {
    const lang = this.store.get().lang;
    const cell = (v: number | string | undefined) =>
      v === undefined ? '' : typeof v === 'number' ? (lang === 'de' ? String(v).replace('.', ',') : String(v)) : v;
    const csv = starsCsv(
      rows.map((r) => ({ designation: r.designation ?? r.name, name: r.designation ? r.name : '', dist: r.dist, spec: r.spec, planets: r.planets })),
      [t('filterCsvDesignation'), t('filterCsvName'), t('filterCsvDistance'), t('filterCsvSpectral'), t('filterCsvPlanets')],
      lang,
      attrName ? { header: attrName, value: (k) => cell(rows[k].valueKey) } : undefined,
    );
    await this.saveFile(t('filterCsvFile'), csv);
  }

  // ------------------------------------------------------------------ factions

  /** The factions' parameters changed in the panel. */
  private factionsChanged(defs: FactionDef[], change: FactionChange): void {
    this.factionDefs = defs;
    saveDefs(defs);
    if (change === 'world') this.rebuildFactions();
    else if (change === 'look' && this.factionRuns.length === Math.min(defs.length, MAX_FACTION_COLOURS)) {
      // a new name or colour: the same simulations, drawn again (a grown region would be made anew),
      // and the card of a selected star of theirs
      this.factionRuns.forEach((run, k) => (run.def = defs[k]));
      this.applyFactionColours();
      this.factionCardKey = '';
      this.showFactions(true);
      this.factionStatusYear = NaN;
    } else this.resimulateFactions();
  }

  /** The jump costs set for the jump network (the factions use them too). */
  private routeCost(s: Settings): JumpCost {
    return { exp: s.jumpCostExp, k: s.jumpCostK };
  }

  /** New simulations on the same networks (income, costs, targets, names, colours). */
  private resimulateFactions(): void {
    // (a deleted or added faction changes the runs; a region grown beyond its first ball was shaped by
    // the old simulation: both are made anew, so that the same parameters always give the same history)
    const grown = this.factionRuns.some((r) => r.growing || (r.region?.balls.length ?? 0) > 1);
    if (grown || this.factionRuns.length !== Math.min(this.factionDefs.length, MAX_FACTION_COLOURS)) {
      this.rebuildFactions();
      return;
    }
    this.factionRuns.forEach((run, k) => {
      run.def = this.factionDefs[k];
      run.region?.retarget(run.def);
    });
    this.startFactionSims();
  }

  /**
   * Once every faction's network is there (or failed): their simulations, run together (a system
   * belongs to one faction at most).
   */
  private startFactionSims(): void {
    this.factionSims = null;
    for (const run of this.factionRuns) run.sim = null;
    if (this.factionRuns.some((r) => !r.linked && !r.error)) return;
    const cost = this.routeCost(this.store.get());
    const sims: FactionSim[] = [];
    for (const run of this.factionRuns) {
      if (!run.region || !run.linked || !run.home) continue;
      const place = run.region.placeOfStar(run.home.path, run.home.index);
      if (place < 0) {
        run.error = 'noHome';
        continue;
      }
      run.sim = new FactionSim(run.region.graph, place, run.def, cost);
      sims.push(run.sim);
    }
    this.factionSims = sims.length ? new FactionsSim(sims) : null;
    this.applyFactionColours();
    this.showFactions(true);
    this.factionStatusYear = NaN;
  }

  private applyFactionColours(): void {
    const colours = this.starfield.material.uniforms.uFactionColors.value as Color[];
    this.factionDefs.slice(0, MAX_FACTION_COLOURS).forEach((d, k) => colours[k].set(d.color));
  }

  /**
   * The factions' regions loaded again and their networks computed: at the start, and after a
   * change of a region, of the factions, of the jump network's settings or of the stars shown.
   */
  private rebuildFactions(): void {
    window.clearTimeout(this.factionTimer);
    const token = ++this.factionToken;
    this.factionRuns = [];
    this.factionSims = null;
    this.clearFactionState();
    this.factionStatusYear = NaN;
    this.updateLegend();
    if (!this.store.get().factions || !this.octree) {
      this.lodDirty = true;
      return;
    }
    this.applyFactionColours();
    for (const def of this.factionDefs.slice(0, MAX_FACTION_COLOURS)) {
      const run: FactionRun = {
        def,
        centre: new Vector3(),
        home: null,
        region: null,
        linked: false,
        ball: null,
        nodes: [],
        loaded: 0,
        sim: null,
        shown: 0,
        colonies: 0,
        stations: 0,
        growing: false,
        building: false,
        full: false,
        error: null,
      };
      this.factionRuns.push(run);
      void this.prepareFaction(run, token);
    }
  }

  /** A star by its designation: the Sun in the root node, a named star by the search index, any other where it was. */
  private async locateStar(designation: string, hint?: FactionDef['homeHint']): Promise<{ path: string; index: number; pos: Vector3 } | null> {
    if (designation === 'Sun' && this.octree) {
      const root = this.loader?.get(this.octree.root.path) ?? (await this.waitForNode(this.octree.root.path));
      const i = root ? sunIndex(root) : -1;
      if (root && i >= 0) return { path: root.path, index: i, pos: new Vector3() };
    }
    // where it was when the faction was made (the node of an unnamed star); its position at the
    // regions' date, like the search index's (REGION_DT: the positions' epoch)
    if (hint) {
      const node = await this.reachNode(hint.path);
      const d = node ? (this.loader?.get(node.path) ?? (await this.waitForNode(node.path))) : null;
      if (d) for (let i = 0; i < d.count; i++) if (designationOf(d, i) === designation) return { path: d.path, index: i, pos: starPosition(d, i, REGION_DT, new Vector3()) };
    }
    if (!(await this.loadSearch())) return null;
    const tuple = this.searchIndex.find(designation);
    if (!tuple) return null;
    const hit = hitOf(tuple);
    return { path: hit.path, index: hit.index, pos: hit.pos.clone() };
  }

  /** A node's data once it is loaded (it is requested meanwhile); null if it fails. */
  private async waitForNode(path: string): Promise<NodeData | null> {
    for (let k = 0; k < 600; k++) {
      const d = this.loader?.get(path);
      if (d) return d;
      if (this.loader?.hasFailed(path)) return null;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  }

  /** The star selected on the map as a faction's home. */
  private selectedHome(): HomeStar | null {
    const info = this.selected;
    if (!info) return null;
    const [path] = info.key.split(':');
    return { designation: info.designation, name: displayName(info), path, x: info.pos.x, y: info.pos.y, z: info.pos.z };
  }

  /** A star by name or designation as a faction's home (named stars). */
  private async resolveHome(text: string): Promise<HomeStar | null> {
    if (!(await this.loadSearch())) return null;
    const tuple = this.searchIndex.find(text);
    if (!tuple) return null;
    const hit = hitOf(tuple);
    return { designation: hit.designation ?? text, name: localName(hit.nameEn, hit.nameDe), path: hit.path, x: hit.pos.x, y: hit.pos.y, z: hit.pos.z };
  }

  private async prepareFaction(run: FactionRun, token: number): Promise<void> {
    const oct = this.octree;
    if (!oct) return;
    const def = run.def;
    const home = await this.locateStar(def.home, def.homeHint);
    if (token !== this.factionToken) return;
    if (!home) {
      run.error = 'noHome';
      this.factionStatusYear = NaN;
      this.startFactionSims();
      return;
    }
    run.home = { path: home.path, index: home.index };
    run.centre.copy(home.pos);
    run.region = new FactionRegion(linkSettings(this.store.get()), run.def, (path) => this.nodeKey(path));
    run.ball = run.region.firstBall(run.centre);
    await this.loadFactionBall(run, token);
  }

  /** The nodes of the ball a faction's region gets (run.ball) requested; its network follows once they are loaded (factionProgress). */
  private async loadFactionBall(run: FactionRun, token: number): Promise<void> {
    const oct = this.octree;
    const ball = run.ball;
    if (!oct || !run.home || !ball) return;
    const centre = new Vector3(ball.x, ball.y, ball.z);
    // the ball's sub-manifests and nodes, coarse to fine, up to FACTION_MAX_BYTES
    for (let k = 0; k < 64; k++) {
      const todo = sphereNodes(oct.root, centre, ball.r, FACTION_MAX_BYTES).nodes.filter((n) => Octree.hasUnloaded(n));
      if (!todo.length) break;
      try {
        await Promise.all(todo.map((n) => oct.loadSub(n, this.fetchRows)));
      } catch (err) {
        console.warn('faction: sub-manifest unavailable', err);
        break;
      }
      if (token !== this.factionToken) return;
    }
    const nodes = sphereNodes(oct.root, centre, ball.r, FACTION_MAX_BYTES).nodes;
    if (!run.linked) {
      // (and the home star's own node, wherever the budget ends)
      const own = await this.reachNode(run.home.path);
      if (token !== this.factionToken) return;
      if (own && !nodes.includes(own)) nodes.push(own);
    }
    run.nodes = nodes;
    run.loaded = 0;
    this.lodDirty = true;
    this.factionProgress();
  }

  /**
   * Faction i's search reached the edge of its region (FactionsSim.growing): a ball is added beyond
   * the place it reached (its nodes loaded, its places linked, the simulation goes on in the larger
   * region), or, with the most places, the region stays as it is. The simulation waits meanwhile.
   */
  private growFaction(i: number): void {
    const all = this.factionSims;
    const sim = all?.sims[i];
    const run = this.factionRuns.find((r) => r.sim === sim);
    if (!all || !sim || !run?.region || run.growing) return;
    const region = run.region;
    if (region.count >= REGION_MAX_PLACES || sim.edge < 0) {
      this.stopGrowing(run, region.count >= REGION_MAX_PLACES);
      return;
    }
    run.growing = true;
    run.ball = region.growthBall(sim.edge);
    run.nodes = [];
    run.loaded = 0;
    this.factionStatusYear = NaN;
    void this.loadFactionBall(run, this.factionToken);
  }

  /**
   * A faction's region grows no more (it has its most places, or a ball could not be added): its
   * simulation goes on in it as it is, its outer places searched like the others. `recheck`: a
   * ball failed after its places were added (new places, older ones with new stars), so every
   * place is checked once for the other factions' systems.
   */
  private stopGrowing(run: FactionRun, full: boolean, recheck = false): void {
    const all = this.factionSims;
    const sim = run.sim;
    run.growing = false;
    run.full = full;
    run.region?.finish();
    if (all && sim) all.stopGrowing(all.sims.indexOf(sim), recheck);
    this.factionStatusYear = NaN;
  }

  /** A ball that could not be added (an error): the faction goes on without it, or has no network. */
  private factionBallFailed(run: FactionRun, token: number): void {
    if (token !== this.factionToken) return;
    run.building = false;
    run.ball = null;
    run.nodes = [];
    if (run.linked) {
      this.stopGrowing(run, false, true);
      return;
    }
    run.error = 'network';
    this.startFactionSims();
  }

  /** Once a faction's ball is loaded: its places and links (one ball after the other, of all factions). */
  private factionProgress(): void {
    const loader = this.loader;
    if (!loader) return;
    for (const run of this.factionRuns) {
      const region = run.region;
      if (!region || !run.ball || run.error || run.building || !run.nodes.length) continue;
      let loaded = 0;
      let failed = 0;
      for (const n of run.nodes) {
        if (region.sourceIndex(n.path) >= 0 || loader.get(n.path)) loaded++;
        else if (loader.hasFailed(n.path)) failed++;
      }
      if (loaded !== run.loaded) {
        run.loaded = loaded;
        this.factionStatusYear = NaN;
      }
      if (loaded + failed < run.nodes.length) continue;
      // one ball after the other (each takes a few frames' time in one piece)
      const token = this.factionToken;
      run.building = true;
      this.factionBuild = this.factionBuild
        .then(() => this.addFactionBall(run, token))
        .catch((err) => {
          console.error('faction network failed', err);
          // (never failing itself: the next ball's build would be skipped)
          try {
            this.factionBallFailed(run, token);
          } catch (e) {
            console.error('faction network failed', e);
          }
        });
    }
  }

  /**
   * A ball of a faction's region: the stars shown in its nodes (styled as for the jump network on
   * the map, each node once), their places, and the links around it, computed in a worker; the work
   * is spread over frames. Then the simulations start (the first ball, once every faction's is
   * there) or the faction's goes on in the larger region.
   */
  private async addFactionBall(run: FactionRun, token: number): Promise<void> {
    const region = run.region;
    const ball = run.ball;
    if (token !== this.factionToken || !region || !ball) return;
    const s = this.store.get();
    const plan = buildPlan(s, this.attrs);
    const rule = this.capacityRule(s);
    let slice = performance.now();
    const pause = async (): Promise<boolean> => {
      await new Promise((r) => requestAnimationFrame(r));
      slice = performance.now();
      return token === this.factionToken;
    };
    const sources: PlaceSource[] = [];
    for (const n of run.nodes) {
      const k = region.sourceIndex(n.path);
      if (k >= 0) {
        sources.push(region.sources[k]);
        continue;
      }
      const data = this.loader?.get(n.path);
      if (!data) continue;
      const sizes = new Float32Array(data.count);
      computeStyle(data, s, plan, new Uint8Array(3 * data.count), sizes);
      const src: PlaceSource = { data, sizes, colors: NO_COLOURS };
      region.addSource(src);
      sources.push(src);
      if (performance.now() - slice > FACTION_FRAME_MS && !(await pause())) return;
    }
    const steps = placeSteps(sources, { centre: ball, radius: ball.r, include: region.include(ball), dt: REGION_DT, capacity: rule, nodeKey: (path) => this.nodeKey(path) });
    let step = steps.next();
    while (!step.done) {
      if (performance.now() - slice > FACTION_FRAME_MS && !(await pause())) return;
      step = steps.next();
    }
    if (performance.now() - slice > FACTION_FRAME_MS && !(await pause())) return;
    const patch = region.addPlaces(ball, step.value, rule);
    const links = await computeJumpLinksAsync(patch.input, { ...linkSettings(s), maxCandidates: FACTION_MAX_PAIRS });
    if (token !== this.factionToken) return;
    run.building = false;
    run.ball = null;
    run.nodes = [];
    this.factionStatusYear = NaN;
    if (links.overflow) {
      // too many candidate pairs (very long jumps): no network, or the region grows no more (the
      // ball's new places stay without links, its stars that joined older places stay theirs)
      if (run.linked) {
        this.stopGrowing(run, true, true);
        return;
      }
      run.error = 'network';
      this.startFactionSims();
      return;
    }
    region.addLinks(patch, links);
    if (!run.linked) {
      run.linked = true;
      this.startFactionSims();
      return;
    }
    run.growing = false;
    const all = this.factionSims;
    const sim = run.sim;
    if (!all || !sim) return;
    sim.extend();
    all.grown(all.sims.indexOf(sim), patch.from, patch.joined);
    // (the ball takes the place its search reached deep inside: were it still outer, the search would
    // ask for a ball there again and again)
    if (region.outer[sim.edge]) this.stopGrowing(run, false);
  }

  /** Per frame: the factions simulated up to the year on the clock, drawn when their systems change. */
  private updateFactions(s: Settings): void {
    this.factionLines.visible = s.factions;
    if (!s.factions || !this.factionRuns.length) return;
    const all = this.factionSims;
    const clock = yearOfJd(this.planetJd());
    if (all && clock > all.year) all.advanceTo(clock, performance.now() + FACTION_FRAME_MS);
    if (all && all.growing !== null) this.growFaction(all.growing);
    // the year drawn: the clock's, or the last one simulated while the simulation catches up
    const year = this.factionYear();
    let changed = false;
    for (const run of this.factionRuns) if (run.sim && run.sim.countAt(year) !== run.shown) changed = true;
    const now = performance.now();
    if (changed && now - this.lastFactionDraw >= FACTION_DRAW_MS) {
      this.lastFactionDraw = now;
      this.showFactions(false);
    }
    if (changed || year !== this.factionStatusYear) {
      this.factionStatusYear = year;
      this.factionStatus(year);
    }
    this.factionLines.update(this.nav.target, s.radius);
  }

  /** The year the factions are drawn for: the clock's, at most the last one simulated. */
  private factionYear(): number {
    const clock = yearOfJd(this.planetJd());
    const all = this.factionSims;
    return all ? Math.min(clock, Math.max(all.year, Math.min(...this.factionRuns.map((r) => r.def.startYear)) - 1)) : clock;
  }

  /**
   * The rims and links of the factions' systems up to the year drawn (see factionYear). Going
   * forward only the new systems are added (their rims set directly in the nodes); going back, or
   * `force`, draws everything again.
   */
  private showFactions(force: boolean): void {
    const year = this.factionYear();
    const forward = !force && this.factionRuns.every((r) => !r.sim || r.sim.countAt(year) >= r.shown);
    if (!forward) {
      this.redrawFactions(year);
      return;
    }
    const touched = new Set<string>();
    let added = false;
    this.factionRuns.forEach((run, f) => {
      const { sim, region } = run;
      if (!sim || !region) return;
      const count = sim.countAt(year);
      const rgb = hexToRgb(run.def.color);
      for (let e = run.shown; e < count; e++) {
        this.drawFactionEvent(run, f, sim.events[e], touched, rgb);
        added = true;
      }
      run.shown = count;
    });
    if (!added) return;
    const fresh = [...touched].some((p) => !this.factionPaths.has(p));
    for (const p of touched) this.factionPaths.add(p);
    if (this.factionMarks.size && this.stylePlan.factionMark == null) this.stylePlan = this.planOf(this.store.get());
    // the rims straight into the drawn nodes (the filter's gold rim stays)
    for (const path of touched) {
      const rn = this.starfield.get(path);
      const m = this.factionMarks.get(path);
      if (!rn || !m) continue;
      for (let i = 0; i < m.length && i < rn.marks.length; i++) if (m[i] && rn.marks[i] !== MARK_FILTER) rn.marks[i] = m[i];
      (rn.points.geometry.getAttribute('aMark') as BufferAttribute).needsUpdate = true;
    }
    this.factionLines.flush();
    if (fresh) this.lodDirty = true;
    this.candidatesDirty = true;
    this.factionCardCheck();
  }

  /** One event: its stars' rims and faction, and the jump that reached it (in the faction's colour, RGB). */
  private drawFactionEvent(run: FactionRun, f: number, ev: FactionEvent, touched: Set<string>, rgb: readonly number[]): void {
    const region = run.region!;
    const colony = ev.kind === COLONY;
    if (colony) run.colonies++;
    else run.stations++;
    const code = MARK_FACTION + 2 * f + (colony ? 0 : 1);
    if (ev.place < 0) return;
    region.forEachMember(ev.place, (src, i) => {
      const path = src.data.path;
      let a = this.factionMarks.get(path);
      if (!a) {
        a = new Uint8Array(src.data.count);
        this.factionMarks.set(path, a);
      }
      a[i] = code;
      touched.add(path);
    });
    if (ev.from >= 0) {
      // between its stars, moving with them (the region has them at its own date, REGION_DT)
      this.factionLines.add(region.starMotion(ev.from, this.jumpFrom), region.starMotion(ev.place, this.jumpTo), rgb, !colony);
    }
  }

  private factionOrigin(): { x: number; y: number; z: number } {
    return this.factionRuns.find((r) => r.sim)?.centre ?? { x: 0, y: 0, z: 0 };
  }

  /** Everything drawn again for a year (going back in time, new simulations). */
  private redrawFactions(year: number): void {
    const before = this.factionMarks;
    this.factionMarks = new Map();
    this.factionLines.clear(this.factionOrigin());
    const touched = new Set<string>();
    this.factionRuns.forEach((run, f) => {
      run.shown = 0;
      run.colonies = 0;
      run.stations = 0;
      const { sim, region } = run;
      if (!sim || !region) return;
      const count = sim.countAt(year);
      const rgb = hexToRgb(run.def.color);
      for (let e = 0; e < count; e++) this.drawFactionEvent(run, f, sim.events[e], touched, rgb);
      run.shown = count;
    });
    this.factionPaths = new Set(this.factionMarks.keys());
    this.stylePlan = this.planOf(this.store.get());
    // only the nodes whose rims change
    const marks = this.factionMarks;
    const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) => !!a && !!b && a.length === b.length && a.every((v, k) => v === b[k]);
    for (const path of new Set([...before.keys(), ...marks.keys()])) {
      if (!same(before.get(path), marks.get(path))) this.starfield.restyleNode(path);
    }
    this.factionLines.flush();
    this.lodDirty = true;
    this.candidatesDirty = true;
    this.factionCardCheck();
  }

  /** The selected star's card again when its faction changed. */
  private factionCardCheck(): void {
    const sel = this.selected;
    const code = sel ? this.factionCode(sel.key) : 0;
    const key = code ? String(code) : '';
    if (sel && key !== this.factionCardKey && !this.info.editing) this.info.rerender(this.nav.target);
    this.factionCardKey = key;
  }

  /** No faction drawn (switched off, or before new networks). */
  private clearFactionState(): void {
    const before = this.factionMarks;
    this.factionMarks = new Map();
    this.factionPaths = new Set();
    this.stylePlan = this.planOf(this.store.get());
    for (const path of before.keys()) this.starfield.restyleNode(path);
    this.factionLines.clear({ x: 0, y: 0, z: 0 });
    this.factionLines.flush();
    this.legend.setFactions(null);
    this.factionCardCheck();
  }

  /** The faction of a star (for its card): its name and colour, colony or station, since when. */
  private factionOfStar(info: StarInfo): FactionMembership | null {
    const code = this.factionCode(info.key);
    const run = code ? this.factionRuns[(code - MARK_FACTION) >> 1] : undefined;
    if (!run?.sim || !run.region) return null;
    // since when: the event of its place among those drawn
    const at = info.key.lastIndexOf(':');
    const place = run.region.placeOfStar(info.key.slice(0, at), Number(info.key.slice(at + 1)));
    const ev = place < 0 ? undefined : run.sim.events.slice(0, run.shown).find((e) => e.place === place);
    if (!ev) return null;
    return { name: factionName(run.def), color: run.def.color, colony: ev.kind === COLONY, since: ev.year };
  }

  /** The rim code (MARK_FACTION …) of a star drawn as a faction's ("path:index"), 0 for none. */
  private factionCode(key: string): number {
    const at = key.lastIndexOf(':');
    if (at <= 0) return 0;
    const code = this.factionMarks.get(key.slice(0, at))?.[Number(key.slice(at + 1))] ?? 0;
    return code >= MARK_FACTION ? code : 0;
  }

  /** Each faction's state line in the panel, and the legend's rows. */
  private factionStatus(year: number): void {
    const rows: LegendFaction[] = [];
    for (const run of this.factionRuns) {
      const d = run.def;
      const say = (text: string, warn = false) => this.factionBox.setStatus(d.id, text, warn);
      const colonies = run.colonies === 1 ? t('factionColoniesOne') : t('factionColonies', { n: formatNumber(run.colonies) });
      const stations = run.stations === 1 ? t('factionStationsOne') : t('factionStations', { n: formatNumber(run.stations) });
      const credits = run.sim ? formatNumber(run.sim.creditsAt(year), 1) : '0';
      // the year's income first (how fast it grows), then the pool
      const income = run.sim ? formatNumber(run.sim.incomeAt(year), 1) : '0';
      rows.push({
        name: factionName(d),
        color: d.color,
        lines: run.sim ? [t('factionLegendState', { colonies, stations }), t('factionLegendCredits', { income, credits })] : ['…'],
      });
      if (run.error === 'noHome') {
        say(t('factionNoHome', { home: d.homeName ?? d.home }), true);
      } else if (run.error === 'network') {
        say(t('factionTooLarge'), true);
      } else if (run.sim?.homeTaken) {
        say(t('factionHomeTaken'), true);
      } else if (!run.sim) {
        say(t('factionComputing', { loaded: run.loaded, total: run.nodes.length || '…' }));
      } else if (year < d.startYear) {
        say(t('factionBefore', { year: d.startYear }));
      } else {
        const sim = run.sim;
        let text = t('factionState', { year, colonies, stations, credits, income: formatNumber(sim.incomeAt(year), 1) });
        const done = run.shown === sim.events.length;
        if (sim.capped && done) text += ` · ${t('factionCapped')}`;
        else if (sim.exhausted && done) text += ` · ${t('factionExhausted')}`;
        else if (run.growing && run.ball) {
          // (how far from home the new ball reaches)
          const b = run.ball;
          const reach = Math.hypot(b.x - run.centre.x, b.y - run.centre.y, b.z - run.centre.z) + b.r;
          text += ` · ${t('factionGrowing', { radius: formatNumber(Math.round(reach)), loaded: run.loaded, total: run.nodes.length || '…' })}`;
        }
        // (the simulation is behind the clock: a fast clock or a jump ahead)
        else if (this.factionSims && yearOfJd(this.planetJd()) > this.factionSims.year + 1) text += ` · ${t('factionCatchingUp')}`;
        if (run.full) text += ` · ${t('factionRegionFull')}`;
        say(text);
      }
    }
    this.legend.setFactions(this.store.get().factions && rows.length ? rows : null);
  }

  // ------------------------------------------------------------------ route

  /** A star of the info card as a route end. */
  /**
   * A double tap on a star: with a route begun, the star becomes the end the route was not begun
   * with (begun with "To here": every double tap chooses a new start; with "From here": a new
   * destination); otherwise, or on one of its ends, the view flies to it.
   */
  private doubleTapStar(info: StarInfo): void {
    const { from, to } = this.planner;
    const is = (e: RouteEnd | null) => !!e && `${e.path}:${e.index}` === info.key;
    let end = this.routeTapEnd;
    // the end the route was begun with is gone: the missing one (a start: the destination)
    if (end && !(end === 'from' ? to : from)) end = null;
    end ??= from ? 'to' : to ? 'from' : null;
    if (end && !is(from) && !is(to)) this.planner.setEnd(end, this.routeEnd(info));
    else this.nav.flyTo(info.pos);
  }

  private routeEnd(info: StarInfo): RouteEnd {
    const { path, i } = parseStarKey(info.key);
    return {
      designation: info.designation,
      nameEn: info.nameEn,
      nameDe: info.nameDe,
      sun: (info.flags & Flag.SUN) !== 0,
      path,
      index: i,
      pos: { x: info.pos.x, y: info.pos.y, z: info.pos.z },
    };
  }

  /** Names in the route box: the chosen stars; waypoints by their system's name when it has one. */
  private readonly routeNames: RouteNames = {
    end: (e) => (e.sun ? t('theSun') : e.nameEn ? localName(e.nameEn, e.nameDe) : e.designation),
    waypoint: (w: Waypoint) => {
      const sys = w.data.systems.get(w.index);
      const info = sys !== undefined ? w.data.systemInfo.get(sys) : undefined;
      return info?.nameEn ? localName(info.nameEn, info.nameDe) : this.starName(w.data, w.index);
    },
  };

  /**
   * Phones: while a card (star, planet, spacecraft, galaxy) is open, the clock and the route box
   * (and legend) would sit under it, so the bottom-left stack moves to the top of the screen
   * (CSS: .card-open, --card-h).
   */
  private placeAboveCard(): void {
    const phone = window.matchMedia?.('(max-width: 700px)');
    const cards = [this.info.root, this.planetCard.root, this.probeCard.root, this.galaxyCard.root];
    const place = () => {
      const card = cards.find((c) => !c.classList.contains('hidden'));
      const open = !!phone?.matches && !!card;
      this.container.classList.toggle('card-open', open);
      if (card && open) this.container.style.setProperty('--card-h', `${card.offsetHeight}px`);
    };
    // a card's size changes with its content and when it is shown or hidden
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(place);
      for (const c of cards) ro.observe(c);
    }
    phone?.addEventListener?.('change', place);
    place();
  }

  /** The planner's ends, status or route changed. */
  private routeChanged(): void {
    const p = this.planner;
    if (p.route !== this.route) {
      // a flyby follows the route it started on
      this.nav.stopTour();
      this.route = p.route;
      // planned for the date drawn
      if (Number.isFinite(this.motionDt)) this.routeDt = this.motionDt;
      // a partial route: the destination it did not reach gets its own marker
      this.routeLine.set(this.route ? this.route.waypoints.map((w) => w.pos) : null, this.route?.found ?? true, p.to?.pos ?? null);
      this.updateLegend();
      // the card's jump links may come from the route's corridor
      this.info.updateJumps();
    }
    if (!p.from && !p.to) this.routeTapEnd = null;
    // start and destination labels
    this.candidatesDirty = true;
    this.scheduleHash();
    this.routeBox.update({ from: p.from, to: p.to, mode: p.mode, status: p.status, route: p.route }, this.routeNames);
  }

  /**
   * Centres the view on the route and zooms out until it fits (the camera only): into the part of
   * the screen below the top bar and, on phones, above the route box.
   */
  private showWholeRoute(): void {
    // the route, and the chosen stars (a partial route does not reach the destination)
    const pts = [...(this.route?.waypoints.map((w) => w.pos) ?? []), ...[this.planner.from, this.planner.to].filter((e) => !!e).map((e) => e!.pos)];
    const ext = routeBounds(pts);
    if (!ext) return;
    const view = this.renderer.domElement.getBoundingClientRect();
    const h = view.height || 1;
    let top = 0;
    let bottom = h;
    const bar = this.container.querySelector('.topbar')?.getBoundingClientRect();
    if (bar) top = MathUtils.clamp(bar.bottom - view.top, 0, h / 3);
    const stack = this.container.querySelector('.bottom-left')?.getBoundingClientRect();
    if (stack && stack.height > 0 && stack.width > view.width / 2) bottom = MathUtils.clamp(stack.top - view.top, h / 2, h);
    const free = bottom - top;
    const half = MathUtils.degToRad(this.camera.fov / 2);
    const freeHalf = Math.atan((Math.tan(half) * free) / h);
    const d = MathUtils.clamp(fitDistance(ext.radius, MathUtils.radToDeg(2 * freeHalf), view.width / free), 3, 150_000);
    // the route's centre in the middle of the free part: the view centre moves along the screen's up direction
    const up = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const shift = ((h / 2 - (top + bottom) / 2) / (h / 2)) * d * Math.tan(half);
    this.nav.flyTo(ext.centre.clone().addScaledVector(up, -shift), d);
  }

  /**
   * The flyby button: flies along the route, from the waypoint the view is at (if it is close to
   * the route) or from the start, a few typical jumps behind the view centre; or stops the flyby.
   */
  private toggleFlyby(): void {
    if (this.nav.touring) {
      this.nav.stopTour();
      return;
    }
    const r = this.route;
    if (!r || r.waypoints.length < 2) return;
    const pts = r.waypoints.map((w) => new Vector3(w.pos.x, w.pos.y, w.pos.z));
    const jump = Math.max(medianJump(r.waypoints.map((w) => w.jump)), 0.5);
    const from = tourStart(pts, this.nav.target, this.nav.distance, jump);
    const dist = from > 0 ? MathUtils.clamp(this.nav.distance, 1.5 * jump, 8 * jump) : 3 * jump;
    // on a phone the star card covers half of the view (and the route box's buttons)
    if (window.matchMedia?.('(max-width: 700px)').matches) this.select(null);
    this.nav.startTour(pts, this.store.get().flybyStep, dist, from);
  }

  /** A waypoint picked in the route box: select it and centre the view on it. */
  private pickWaypoint(k: number): void {
    const w = this.route?.waypoints[k];
    if (!w) return;
    const info = this.starInfo(w.data, w.index);
    this.select(info);
    const s = this.store.get();
    // radius following the zoom: close enough to see the jump network around it
    const dist = s.autoRadius
      ? Math.min(this.nav.distance, distanceForRadius(Math.min(20, 3 * s.jumpRange)))
      : MathUtils.clamp(this.nav.distance, 3, Math.max(s.radius * 1.8, 10));
    this.nav.flyTo(info.pos, dist);
  }

  /** Switches between the jump network and the route alone (zoomed out). */
  private setRouteOnly(only: boolean): void {
    this.routeOnly = only;
    const s = this.store.get();
    this.jumpLines.visible = s.jumps && !only;
    // the network region is loaded (or no longer) and the network computed for the current view
    this.lodDirty = true;
    if (!only) this.jumpDirty = true;
    this.updateLegend();
    this.updateJumpStatus();
    this.info.updateJumps();
  }

  /** Flies to a point with a visible radius (set at once when it does not follow the zoom). */
  private goTo(point: Vector3, radius: number, direction?: Vector3): void {
    if (!this.store.get().autoRadius) this.store.set({ radius });
    this.nav.flyTo(point, distanceForRadius(radius), 1.2, direction);
  }

  /** The Sun's neighbourhood: 10 light years around the Sun, from above the ecliptic. */
  private goToSun(): void {
    this.goTo(new Vector3(0, 0, 0), 10, ECLIPTIC_NORTH);
  }

  /** The Milky Way from above (from the galactic north), 100,000 light years around its centre. */
  private goToGalaxy(): void {
    // the camera a little to the Sun's side: the Sun lies below the centre on the screen
    const centre = this.galaxyLayer.galacticCentre.clone();
    const towardsSun = centre.clone().negate().setY(0).normalize();
    this.goTo(centre, 100_000, new Vector3(0, 1, 0).addScaledVector(towardsSun, 0.25));
  }

  /** The inner Solar System: 2 AU around the Sun, from above the ecliptic (the orbits as circles). */
  private goToEarth(): void {
    this.goTo(new Vector3(0, 0, 0), 2 / AU_PER_LY, ECLIPTIC_NORTH);
  }

  /** Radius follows zoom: the radius tracks the camera distance in steps of about 1 %. */
  private radiusFollowsZoom(): void {
    const s = this.store.get();
    if (!s.autoRadius) return;
    const r = followZoom(s.radius, this.nav.distance);
    if (r === null) return;
    this.followingZoom = true;
    try {
      this.store.set({ radius: r });
    } finally {
      this.followingZoom = false;
    }
  }

  private shortcut(key: string, e: KeyboardEvent): void {
    switch (key) {
      case 'h':
      case 'H':
      case 'Home':
        this.goToSun();
        break;
      case 'l':
      case 'L':
        this.store.set({ labels: !this.store.get().labels });
        break;
      case 'g':
      case 'G':
        this.store.set({ grid: !this.store.get().grid });
        break;
      case 'j':
      case 'J':
        this.store.set({ jumps: !this.store.get().jumps });
        break;
      case '/':
        e.preventDefault();
        this.search.focus();
        break;
      case 'Escape':
        if (this.dialog.open) this.dialog.close();
        else if (this.panel.isOpen) this.panel.toggle(false);
        else this.select(null);
        break;
      default:
        return;
    }
  }

  // ------------------------------------------------------------------ dialogs

  /**
   * A click on the backdrop of a modal dialog (outside its box) closes it. Only a press that also
   * started outside counts, so a text selection or a drag from inside the box never closes it.
   */
  private closeOnBackdrop(dialog: HTMLDialogElement): void {
    const outside = (e: MouseEvent) => {
      if (e.target !== dialog) return false;
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener('click', (e) => {
      if (pressedOutside && outside(e)) dialog.close();
      pressedOutside = false;
    });
  }

  private openDialog(title: string, body: HTMLElement): void {
    this.dialog.replaceChildren();
    const head = el('div', 'dialog-head');
    head.appendChild(el('h2', '', title));
    const close = el('button', 'icon-btn', '×');
    close.setAttribute('aria-label', t('close'));
    close.addEventListener('click', () => this.dialog.close());
    head.appendChild(close);
    this.dialog.append(head, body);
    this.dialog.showModal();
  }

  private showHelp(): void {
    const body = el('div', 'dialog-body');
    body.innerHTML = t('helpText');
    this.openDialog(t('help'), body);
  }

  private showAbout(): void {
    const body = el('div', 'dialog-body');
    body.innerHTML = t('aboutText');
    this.openDialog(t('about'), body);
  }

  /** "Where the data come from": its sections (ui/data-guide, loaded when first opened), one at a time. */
  private async showGuide(section: GuideSectionKey): Promise<void> {
    const guide = await import('./ui/data-guide');
    const lang = getLang();
    const body = el('div', 'dialog-body');
    const nav = el('nav', 'guide-nav filter-chips');
    const text = el('div', 'guide-text');
    body.append(nav, text);
    this.openDialog(guide.guideTitle(section, lang), body);
    const title = this.dialog.querySelector('.dialog-head h2');
    const show = (s: GuideSectionKey) => {
      text.innerHTML = guide.guideHtml(s, lang);
      if (title) title.textContent = guide.guideTitle(s, lang);
      for (const b of nav.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('active', b.dataset.section === s);
      this.dialog.scrollTop = 0;
    };
    for (const s of guide.GUIDE_SECTIONS) {
      const b = el('button', 'btn chip', guide.guideTitle(s, lang));
      b.dataset.section = s;
      b.addEventListener('click', () => show(s));
      nav.appendChild(b);
    }
    show(section);
  }

  /** The sources of the stars, planets, spacecraft and galaxies, with their citations and licences. */
  private showSources(): void {
    const body = el('div', 'dialog-body');
    body.appendChild(el('p', '', t('sourcesIntro')));
    const list = (sources: { title: string; citation?: string; license?: string; url?: string; used?: number }[]) => {
      const ul = el('ul', 'sources');
      for (const src of sources) {
        const li = el('li');
        li.appendChild(el('b', '', src.title));
        if (src.used !== undefined) li.appendChild(document.createTextNode(` — ${formatNumber(src.used)}`));
        if (src.citation) li.appendChild(el('div', 'cite', src.citation));
        if (src.license) li.appendChild(el('div', 'cite', src.license));
        if (src.url && /^https?:\/\//.test(src.url)) {
          const a = el('a', '', src.url);
          a.href = src.url;
          a.target = '_blank';
          a.rel = 'noopener';
          li.appendChild(a);
        }
        ul.appendChild(li);
      }
      return ul;
    };
    // the planets and galaxies have their own files, loaded here if the view has not needed them yet
    const section = (title: MessageKey, sources: Promise<{ title: string }[] | null> | { title: string }[]) => {
      body.appendChild(el('h3', '', t(title)));
      if (Array.isArray(sources)) {
        body.appendChild(list(sources));
        return;
      }
      const wait = el('p', 'hint', t('sourcesLoading'));
      body.appendChild(wait);
      void sources.then((s) => wait.replaceWith(s ? list(s) : el('p', 'hint', t('sourcesUnavailable'))));
    };
    section('sourcesStars', this.manifest?.sources ?? []);
    section('sourcesPlanets', this.ensurePlanets().then((c) => c?.sources ?? null));
    section('sourcesProbes', this.ensureProbes().then((c) => c?.sources ?? null));
    section('sourcesGalaxies', this.ensureGalaxies().then((c) => c?.sources ?? null));
    body.appendChild(el('p', 'cite', t('licenceNote')));
    const foot = el('p', 'cite', t('versionN', { v: VERSION }));
    if (this.manifest) foot.textContent += ` · ${formatNumber(this.manifest.starCount)} ${t('stars')} · ${this.manifest.generated}`;
    body.appendChild(foot);
    this.openDialog(t('sourcesLicences'), body);
  }

  // ------------------------------------------------------------------ URL state

  private scheduleHash(): void {
    window.clearTimeout(this.hashTimer);
    this.hashTimer = window.setTimeout(() => this.writeHash(), 400);
  }

  /** The address: the view, the selection and the route (a link to share; README "Shared links"). */
  private writeHash(): void {
    window.clearTimeout(this.hashTimer);
    if (this.linkApplying) return;
    const [tx, ty, tz] = worldToGalactic(this.nav.target);
    const off = this.camera.position.clone().sub(this.nav.target);
    const [ox, oy, oz] = worldToGalactic(off);
    // the centre to a billionth of a light year (planetary orbits), the rest to a few digits
    const c = (x: number) => Number(x.toPrecision(13));
    const f = (x: number) => Number(x.toPrecision(6));
    const hash = `#c=${c(tx)},${c(ty)},${c(tz)}&o=${f(ox)},${f(oy)},${f(oz)}&r=${f(this.store.get().radius)}${linkParams(this.linkState())}`;
    try {
      if (location.hash !== hash) history.replaceState(null, '', hash);
    } catch {
      // some embedding contexts do not allow history changes
    }
  }

  /** The selection and the route as a link carries them. */
  private linkState(): LinkState {
    const out: LinkState = {};
    const p = this.pendingSelect;
    if (this.selected) {
      const { path, i } = parseStarKey(this.selected.key);
      out.star = { designation: this.selected.designation, path, index: i };
    } else if (p?.link && p.designation) {
      out.star = { designation: p.designation, path: p.path, index: p.index };
    } else if (this.selectedPlanet !== null && this.planetLayer.catalogue) {
      out.planet = this.planetLayer.catalogue.planets[this.selectedPlanet].name;
    } else if (this.selectedProbe !== null && this.probeLayer.catalogue) {
      out.probe = this.probeLayer.catalogue.probes[this.selectedProbe].key;
    } else if (this.selectedGalaxy !== null && this.galaxyLayer.catalogue) {
      out.galaxy = { designation: galaxyDesignation(this.galaxyLayer.catalogue, this.selectedGalaxy), index: this.selectedGalaxy };
    }
    const end = (e: RouteEnd | null): LinkEnd | null =>
      e ? { designation: e.designation, path: e.path, index: e.index, pos: worldToGalactic(new Vector3(e.pos.x, e.pos.y, e.pos.z)) } : null;
    if (this.planner.from || this.planner.to) out.route = { from: end(this.planner.from), to: end(this.planner.to), mode: this.planner.mode };
    // the planets' date and speed, unless the clock shows now
    const jd = this.planetJd();
    if (!this.clockAtNow(jd)) out.clock = { jd, speed: this.store.get().planetSpeed };
    return out;
  }

  /** Applies a shared link's selection and route (the view is set already). */
  private async applyLink(link: LinkState): Promise<void> {
    this.pendingLink = null;
    try {
      const tasks: Promise<unknown>[] = [];
      if (link.star) this.selectLinkedStar(link.star);
      else if (link.planet) {
        const name = link.planet;
        tasks.push(
          this.ensurePlanets().then((cat) => {
            const i = cat ? cat.planets.findIndex((p) => p.name === name) : -1;
            if (i >= 0) this.selectPlanet(i);
          }),
        );
      } else if (link.probe) {
        const key = link.probe;
        tasks.push(
          this.ensureProbes().then((cat) => {
            const i = cat ? cat.probes.findIndex((p) => p.key === key) : -1;
            if (i >= 0) this.selectProbe(i);
          }),
        );
      } else if (link.galaxy) {
        const g = link.galaxy;
        tasks.push(
          this.ensureGalaxies().then((cat) => {
            if (!cat) return;
            let i = g.index >= 0 && g.index < cat.count && galaxyDesignation(cat, g.index) === g.designation ? g.index : -1;
            for (let k = 0; i < 0 && k < cat.count; k++) if (galaxyDesignation(cat, k) === g.designation) i = k;
            if (i >= 0) this.selectGalaxy(i);
          }),
        );
      }
      if (link.route) tasks.push(this.applyLinkedRoute(link.route));
      // the address keeps the link while it is applied (at most 20 s)
      await Promise.race([Promise.allSettled(tasks), new Promise((r) => setTimeout(r, 20_000))]);
    } finally {
      this.linkApplying = false;
      this.scheduleHash();
    }
  }

  /** A shared link's star: its node and index if they still hold it, else by its designation. */
  private selectLinkedStar(star: LinkStar): void {
    const data = this.loader?.get(star.path);
    if (data) {
      if (star.index < data.count && designationOf(data, star.index) === star.designation) this.select(this.starInfo(data, star.index));
      else void this.selectByDesignation(star.designation);
      return;
    }
    if (!this.loader) return;
    const pos = new Vector3();
    this.pendingSelect = { nameEn: star.designation, nameDe: null, path: star.path, index: star.index, pos, rank: 0, matched: star.designation, designation: star.designation, link: true };
    void this.reachNode(star.path).then((node) => {
      if (!node) void this.selectByDesignation(star.designation);
      else this.lodDirty = true;
    });
  }

  /** Selects a named star by its designation (the search index), without moving the view. */
  private async selectByDesignation(designation: string): Promise<void> {
    if (!designation || !(await this.loadSearch())) return;
    const tuple = this.searchIndex.find(designation);
    if (!tuple) return;
    const hit = hitOf(tuple);
    const data = this.loader?.get(hit.path);
    if (data) this.select(this.starInfo(data, hit.index));
    else {
      this.pendingSelect = hit;
      void this.reachNode(hit.path).then(() => (this.lodDirty = true));
    }
  }

  /** A shared link's route: both ends (named from the search index) and the mode. */
  private async applyLinkedRoute(r: NonNullable<LinkState['route']>): Promise<void> {
    const named = await this.loadSearch();
    const end = (e: LinkEnd | null): RouteEnd | null => {
      if (!e) return null;
      const tuple = named ? this.searchIndex.find(e.designation) : null;
      const pos = galacticToWorld(e.pos[0], e.pos[1], e.pos[2]);
      return {
        designation: e.designation,
        nameEn: tuple ? tuple[0] : null,
        nameDe: tuple ? (tuple[1] ?? null) : null,
        // the Sun is at the origin
        sun: pos.length() < 1e-6,
        path: e.path,
        index: e.index,
        pos: { x: pos.x, y: pos.y, z: pos.z },
      };
    };
    this.planner.setRoute(end(r.from), end(r.to), r.mode);
  }

  private applyHash(initial = false): void {
    const params = new URLSearchParams(location.hash.slice(1));
    const parse = (k: string) => {
      const v = params.get(k)?.split(',').map(Number);
      return v && v.length === 3 && v.every(Number.isFinite) ? v : null;
    };
    const c = parse('c');
    const o = parse('o');
    const r = Number(params.get('r'));
    if (Number.isFinite(r) && r >= RADIUS_MIN && r <= RADIUS_MAX) this.store.set({ radius: r });
    const link = readLink(params);
    if (link.clock) {
      // the planets' date (and speed) of the link
      const sp = link.clock.speed;
      if (sp !== undefined) this.store.set({ planetSpeed: PLANET_SPEEDS[planetSpeedStop(sp)] });
      this.setClock(link.clock.jd);
    }
    if (hasLinkState(link)) {
      this.linkApplying = true;
      this.pendingLink = link;
      if (this.loader) void this.applyLink(link);
    }
    if (c && o) {
      this.nav.setView(galacticToWorld(c[0], c[1], c[2]), galacticToWorld(o[0], o[1], o[2]));
    } else if (initial) {
      const R = this.store.get().radius;
      const d = MathUtils.clamp(distanceForRadius(R), distanceForRadius(RADIUS_MIN), 5_000_000_000);
      const el2 = MathUtils.degToRad(28);
      // camera behind the Sun, looking towards the Galactic Centre (+X), slightly from above
      this.nav.setView(new Vector3(0, 0, 0), new Vector3(-Math.cos(el2) * d, Math.sin(el2) * d, d * 0.12));
    }
  }

  // ------------------------------------------------------------------ frame loop

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.labels.resize(w, h, Math.min(window.devicePixelRatio, 2));
    this.routeLine.setResolution(w, h);
    this.lodDirty = true;
    this.candidatesDirty = true;
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    this.frameNow = now;
    this.nav.update(dt);
    this.radiusFollowsZoom();
    this.updateMotion(this.store.get());

    const s = this.store.get();
    const dist = this.nav.distance;
    this.camera.near = Math.max(dist * 1e-4, 1e-13);
    this.camera.far = dist + s.radius * 4 + 1000;
    // the route is drawn whole, however far it reaches
    const ext = this.routeLine.extent;
    if (ext) this.camera.far = Math.max(this.camera.far, this.camera.position.distanceTo(ext.centre) + ext.radius + 100);
    this.camera.updateProjectionMatrix();
    scaleClipSpace(this.camera, dist);
    // labels and picking need this frame's camera matrix
    this.camera.updateMatrixWorld();
    this.updateImpCut(s);

    const u = this.starfield.material.uniforms;
    this.starfield.setTarget(this.nav.target);
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    u.uScale.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(MathUtils.degToRad(this.camera.fov) / 2));
    u.uPixelRatio.value = this.renderer.getPixelRatio();
    // the more stars are in view, the fainter the faintest ones, so dense regions do not saturate;
    // in the half-float buffer even tiny shares add up: beyond 100,000 stars the floor falls with
    // the count (their light together about constant)
    u.uMinAlpha.value = minStarAlpha(this.litInView, !!this.starBuffer);
    u.uCrowd.value = crowdFactor(this.litInView, !!this.starBuffer);
    u.uMinPx.value = 2.6 * this.renderer.getPixelRatio();
    u.uMarks.value = s.planetMarks ? 1 : 0;
    this.updateGalaxies(s, u.uScale.value);
    this.updatePlanets(s, u.uScale.value);
    this.updateStarDiscs(s, u.uScale.value);
    // larger star sizes raise the cap too (gently), so that the brightest stars keep growing
    u.uMaxPx.value = 64 * this.renderer.getPixelRatio() * MathUtils.clamp(Math.sqrt(s.starSize), 1, 3);

    if (this.styleDirty && now - this.lastStyle > 150) {
      this.styleDirty = false;
      this.lastStyle = now;
      this.starfield.restyle();
      this.jumpLines.recolor();
      this.candidatesDirty = true;
    }
    if (this.lodDirty && now - this.lastLod > 120) {
      this.lodDirty = false;
      this.lastLod = now;
      this.updateLod();
    }
    const routeOnly = this.routeLine.shown && s.radius > 3 * s.jumpRange;
    if (routeOnly !== this.routeOnly) this.setRouteOnly(routeOnly);
    if (s.jumps && !this.routeOnly && this.octree) {
      const net = this.jumpLines.network;
      const c = this.nav.target;
      // a zoom in keeps a network whose region still holds the view's (no computation)
      if (this.jumpCheck) {
        this.jumpCheck = false;
        if (!this.jumpRegion || !networkServes(net, c, s.radius)) this.jumpDirty = true;
      }
      const moved = net ? Math.hypot(c.x - net.centre.x, c.y - net.centre.y, c.z - net.centre.z) : 0;
      if (moved > 0.05 * s.radius) this.jumpDirty = true;
      // a slow computation waits until the view rests, so that moving stays smooth, or until the
      // drawn links (the region minus one range) no longer cover the visible sphere
      const slack = Math.min(0.3 * s.radius, jumpMargin(linkSettings(s)) - s.jumpRange);
      // while the radius changes (a zoom) and the drawn links still cover the sphere, any
      // computation waits until it rests: zooming in never needs one, zooming out only beyond them
      const covered = !!net && moved + s.radius <= net.region - s.jumpRange;
      const zooming = covered && now - this.lastRadiusChange < 300;
      const ready = !zooming && (this.jumpCost < 50 || now - this.lastViewChange > 300 || moved > slack);
      // after a pending restyle (shown stars), and spaced so that it takes at most ~20 % of the time
      if (this.jumpDirty && ready && !this.jumpPending && !this.styleDirty && now - this.lastJump >= Math.max(250, 4 * this.jumpCost)) this.recomputeJumps();
      // like the faint stars: the more stars in view, the fainter the lines, so dense regions stay readable
      const density = MathUtils.clamp(Math.sqrt(1500 / Math.max(this.litInView, 1)), 0.2, 1);
      this.jumpLines.update(c, s.radius, s.jumpOpacity * density);
    }
    this.updateFactions(s);
    if (this.candidatesDirty && now - this.lastCandidates > 200) {
      this.candidatesDirty = false;
      this.lastCandidates = now;
      this.rebuildCandidates();
      this.updateStatus();
    }

    this.routeLine.update(u.uScale.value, this.renderer.getPixelRatio());
    this.grid.update(this.nav.target, s.radius, (ly, unitOf) => formatLy(ly, unitOf), s.lang, t('galacticCentre'));

    this.labels.draw({
      camera: this.camera,
      target: this.nav.target,
      radius: s.radius,
      maxLabels: s.labelCount,
      enabled: s.labels,
      grid: s.grid ? this.grid.labels : null,
      gridHighlight: 'rgba(255, 200, 120, 0.85)',
      // labels keep clear of large sprites
      sprite: { scale: (u.uSizeMul.value * u.uScale.value) / u.uPixelRatio.value, max: u.uMaxPx.value / u.uPixelRatio.value, real: u.uScale.value / u.uPixelRatio.value },
    });
    if (s.dropLines && s.labels) this.dropLines.set(this.labels.labelledPositions, this.nav.target);
    this.dropLines.lines.visible = s.dropLines && s.labels && s.grid;

    if (this.starBuffer) {
      this.starBuffer.quad.visible = this.starNodesDrawn > 0;
      if (this.starNodesDrawn > 0) this.starBuffer.render(this.renderer, this.camera);
    }
    this.renderer.render(this.scene, this.camera);
  };
}
