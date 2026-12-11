import { attrName, type AttributeStore, type PaletteId } from '../data/attributes';
import { parseNumber } from '../data/csv';
import { formatLy, getLang, t, formatNumber, numberText, type MessageKey } from '../i18n';
import { VERSION } from '../version';
import {
  BUILTIN_ATTRIBUTES,
  COLOR_TEMPERATURE,
  SIZE_LUMINOSITY,
  SIZE_UNIFORM,
  attributeInfo,
  builtin,
} from '../render/style';
import {
  PLANET_SPEED_KEYS,
  PLANET_SPEEDS,
  RADIUS_MAX,
  RADIUS_MIN,
  planetSpeedStop,
  sliderToStarSize,
  starSizeText,
  starSizeToSlider,
  type JumpColor,
  type MissingStyle,
  type Quality,
  type Settings,
  type SettingsStore,
} from '../settings';
import { formatValue } from './legend';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const radiusToSlider = (r: number) => Math.log(r / RADIUS_MIN) / Math.log(RADIUS_MAX / RADIUS_MIN);
const sliderToRadius = (v: number) => {
  const r = RADIUS_MIN * Math.pow(RADIUS_MAX / RADIUS_MIN, v);
  // round to 2 significant digits for a tidy display
  const p = Math.pow(10, Math.floor(Math.log10(r)) - 1);
  return Math.round(r / p) * p;
};

/** The tabs of the settings panel. */
export type PanelTab = 'view' | 'stars' | 'space' | 'layers' | 'filter' | 'info';
const PANEL_TABS: readonly PanelTab[] = ['view', 'stars', 'space', 'layers', 'filter', 'info'];
const TAB_KEY = 'galactic-map:panel-tab';

/** The tab last open (this browser), or the first. */
function readTab(): PanelTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    // the data and jump tabs of version 1.01 are one now
    if (v === 'data' || v === 'jumps') return 'layers';
    return PANEL_TABS.includes(v as PanelTab) ? (v as PanelTab) : 'view';
  } catch {
    return 'view';
  }
}

function writeTab(tab: PanelTab): void {
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    // storage unavailable: the panel opens on the first tab next time
  }
}

/** The sections of "Where the data come from" (their texts: ui/data-guide, loaded when opened). */
export type GuideSectionKey = 'principles' | 'stars' | 'planets' | 'galaxies' | 'probes';
const GUIDE_BUTTONS: [GuideSectionKey, MessageKey][] = [
  ['principles', 'guidePrinciples'],
  ['stars', 'guideStars'],
  ['planets', 'guidePlanets'],
  ['galaxies', 'guideGalaxies'],
  ['probes', 'guideProbes'],
];

/** Settings side panel with tabs. Rebuilt on language change. */
export class SettingsPanel {
  /** The tab shown. */
  private tab: PanelTab = readTab();
  readonly root: HTMLElement;
  private body: HTMLElement;
  /** One of the three views of the View tab: the Earth, the Sun's neighbourhood, the Galaxy from above. */
  onGoTo: (where: 'earth' | 'sun' | 'galaxy') => void = () => {};
  onHelp: () => void = () => {};
  onAbout: () => void = () => {};
  onSources: () => void = () => {};
  /** A section of "Where the data come from" (ui/data-guide). */
  onGuide: (section: GuideSectionKey) => void = () => {};
  onManageAttributes: () => void = () => {};
  /** The data layer controls; rebuilt when the chosen attributes or the attribute list change. */
  private readonly layers = el('div', 'layers');
  /** The Filter tab's content (ui/filter-box), owned by the app. */
  private filterContent: HTMLElement | null = null;
  /** The factions' section of the Layers tab (ui/faction-box), owned by the app. */
  private factionContent: HTMLElement | null = null;
  /** The jump network controls; rebuilt when the network is switched or its attribute changes. */
  private readonly jumpBox = el('div', 'jumps');
  /** Link count or the reason why there is no network (kept across rebuilds). */
  private readonly jumpStatus = el('p', 'hint jump-status');
  /**
   * Transparent layer over the map and the other controls while the panel is open: a press
   * anywhere outside the panel only closes it (no star pick, no rotation). It stays until that
   * press has ended, so that its release and click land nowhere either.
   */
  private readonly scrim = el('div', 'panel-scrim');
  /** Pointers of the press that closed the panel, still down. */
  private readonly held = new Set<number>();
  private releaseTimer = 0;
  /** A wheel turned over the scrim (the app zooms the map with it). */
  onScrimWheel: (e: WheelEvent) => void = () => {};

  constructor(
    parent: HTMLElement,
    private readonly store: SettingsStore,
    private readonly attrs: AttributeStore,
  ) {
    this.root = el('aside', 'panel');
    this.root.id = 'settings-panel';
    this.body = el('div', 'panel-body');
    this.root.appendChild(this.body);
    this.scrim.setAttribute('aria-hidden', 'true');
    parent.append(this.scrim, this.root);
    this.setupScrim();
    this.render();
  }

  private setupScrim(): void {
    const s = this.scrim;
    s.addEventListener('pointerdown', (e) => {
      // a new gesture: forget pointers whose release was never seen
      if (e.isPrimary) this.held.clear();
      this.held.add(e.pointerId);
      window.clearTimeout(this.releaseTimer);
      try {
        s.setPointerCapture(e.pointerId);
      } catch {
        // the pointer is already gone
      }
      this.toggle(false);
    });
    const up = (e: PointerEvent) => {
      if (!this.held.delete(e.pointerId) || this.held.size) return;
      // the click of a tap follows the release; a drag has none
      window.clearTimeout(this.releaseTimer);
      this.releaseTimer = window.setTimeout(() => this.releaseScrim(), 400);
    };
    s.addEventListener('pointerup', up);
    s.addEventListener('pointercancel', up);
    s.addEventListener('lostpointercapture', up);
    s.addEventListener('click', () => {
      if (!this.held.size) this.releaseScrim();
    });
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    s.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.onScrimWheel(e);
      },
      { passive: false },
    );
  }

  private releaseScrim(): void {
    window.clearTimeout(this.releaseTimer);
    this.held.clear();
    if (!this.isOpen) this.scrim.classList.remove('active');
  }

  /**
   * Called by the app after a settings change, once the new language is active (the panel does
   * not subscribe to the store itself, so it never renders before the language has switched).
   */
  settingsChanged(changed: (keyof Settings)[]): void {
    if (changed.includes('lang')) this.render();
    else {
      this.sync();
      if (changed.some((k) => k === 'colorBy' || k === 'sizeBy' || k === 'jumps')) this.renderLayers();
      if (changed.some((k) => k === 'jumps' || k === 'jumpBy' || k === 'jumpConnect' || k === 'colorBy' || k === 'sizeBy')) this.renderJumps();
    }
  }

  /** The attribute list changed (added, renamed, deleted). */
  attributesChanged(): void {
    this.renderLayers();
    this.renderJumps();
  }

  /** The factions' section of the Layers tab. */
  setFactionContent(content: HTMLElement): void {
    this.factionContent = content;
    document.getElementById('panel-factions')?.replaceChildren(content);
  }

  /** The content of the Filter tab. */
  setFilterContent(content: HTMLElement): void {
    this.filterContent = content;
    document.getElementById('panel-page-filter')?.replaceChildren(content);
  }

  /** Status line of the jump network; `warn` marks a reason why it is not shown. */
  setJumpStatus(text: string, warn = false): void {
    if (this.jumpStatus.textContent !== text) this.jumpStatus.textContent = text;
    this.jumpStatus.classList.toggle('warn', warn);
    this.jumpStatus.hidden = !text;
  }

  toggle(open?: boolean): void {
    const isOpen = open ?? !this.root.classList.contains('open');
    this.root.classList.toggle('open', isOpen);
    if (isOpen) {
      this.held.clear();
      window.clearTimeout(this.releaseTimer);
      this.scrim.classList.add('active');
    } else if (!this.held.size) {
      // closed by its own button or a key: no press to wait for
      this.releaseScrim();
    }
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  private syncers: (() => void)[] = [];

  private sync(): void {
    for (const s of this.syncers) s();
    for (const s of this.layerSyncers) s();
    for (const s of this.jumpSyncers) s();
  }

  private focusables(): HTMLElement[] {
    return [...this.body.querySelectorAll<HTMLElement>('input, select, button')];
  }

  private render(): void {
    // a re-render (language switch) keeps keyboard focus on the same control
    const active = document.activeElement;
    const focusIndex = active instanceof HTMLElement ? this.focusables().indexOf(active) : -1;
    this.body.replaceChildren();
    this.syncers = [];
    const s = () => this.store.get();
    const b = this.body;

    const header = el('div', 'panel-header');
    header.appendChild(el('h2', '', t('settings')));
    const close = el('button', 'icon-btn', '×');
    close.setAttribute('aria-label', t('close'));
    close.addEventListener('click', () => this.toggle(false));
    header.appendChild(close);
    b.appendChild(header);

    // tabs: one page at a time
    const TABS: [PanelTab, MessageKey][] = [
      ['view', 'tabView'],
      ['stars', 'tabStars'],
      ['space', 'tabSpace'],
      ['layers', 'tabLayers'],
      ['filter', 'tabFilter'],
      ['info', 'tabInfo'],
    ];
    const bar = el('div', 'panel-tabs');
    bar.setAttribute('role', 'tablist');
    b.appendChild(bar);
    const pages = new Map<PanelTab, HTMLElement>();
    const buttons = new Map<PanelTab, HTMLButtonElement>();
    const show = (tab: PanelTab, focus = false) => {
      this.tab = tab;
      writeTab(tab);
      for (const [k, p] of pages) p.hidden = k !== tab;
      for (const [k, btn] of buttons) {
        btn.setAttribute('aria-selected', String(k === tab));
        btn.tabIndex = k === tab ? 0 : -1;
        btn.classList.toggle('active', k === tab);
      }
      if (focus) buttons.get(tab)?.focus();
      this.root.scrollTop = 0;
    };
    for (const [tab, key] of TABS) {
      const btn = el('button', 'panel-tab', t(key));
      btn.type = 'button';
      btn.id = `panel-tab-${tab}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', `panel-page-${tab}`);
      btn.addEventListener('click', () => show(tab));
      // arrow keys move between the tabs
      btn.addEventListener('keydown', (e) => {
        const k = TABS.findIndex(([x]) => x === tab);
        const next = e.key === 'ArrowRight' ? k + 1 : e.key === 'ArrowLeft' ? k - 1 : -2;
        if (next === -2) return;
        e.preventDefault();
        show(TABS[(next + TABS.length) % TABS.length][0], true);
      });
      buttons.set(tab, btn);
      bar.appendChild(btn);
    }
    const page = (tab: PanelTab) => {
      const p = el('div', 'panel-page');
      p.id = `panel-page-${tab}`;
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', `panel-tab-${tab}`);
      pages.set(tab, p);
      return p;
    };

    // --- View: the visible sphere, labels, grid, detail, language
    const view = page('view');
    view.appendChild(el('h3', '', t('viewRadius')));
    const radiusRow = this.slider(
      'radius',
      0,
      1,
      0.001,
      () => radiusToSlider(s().radius),
      (v) => this.store.set({ radius: sliderToRadius(v) }),
      // close to a star in AU or kilometres
      () => (s().radius < 0.05 ? formatLy(s().radius) : `${formatNumber(s().radius, s().radius < 10 ? 1 : 0)} ${t('ly')}`),
    );
    view.appendChild(radiusRow);
    view.appendChild(this.checkbox('autoRadius', () => s().autoRadius, (v) => this.store.set({ autoRadius: v })));
    view.appendChild(el('p', 'hint', t('radiusHint')));
    view.appendChild(el('h3', '', t('goToSection')));
    const goRow = el('div', 'go-row');
    for (const [where, label, hint] of [
      ['earth', `⊕ ${t('goEarth')}`, t('goEarthHint')],
      ['sun', `☉ ${t('goSun')}`, t('goSunHint')],
      ['galaxy', `✺ ${t('goGalaxy')}`, t('goGalaxyHint')],
    ] as const) {
      const b = el('button', 'btn', label);
      b.title = hint;
      b.addEventListener('click', () => {
        this.onGoTo(where);
        // on a phone the panel covers the map: it closes to show the flight
        if (window.matchMedia?.('(max-width: 700px)').matches) this.toggle(false);
      });
      goRow.appendChild(b);
    }
    view.appendChild(goRow);
    view.appendChild(el('p', 'hint', t('goHint')));

    // --- Stars: which are shown, how they look
    const stars = page('stars');
    stars.appendChild(el('h3', '', t('starsShown')));
    stars.appendChild(this.checkbox('brownDwarfs', () => s().showBrownDwarfs, (v) => this.store.set({ showBrownDwarfs: v })));
    stars.appendChild(this.checkbox('whiteDwarfs', () => s().showWhiteDwarfs, (v) => this.store.set({ showWhiteDwarfs: v })));
    stars.appendChild(
      this.slider(
        'maxDistErr',
        1,
        100,
        1,
        () => s().maxDistErr,
        (v) => this.store.set({ maxDistErr: v }),
        () => (s().maxDistErr >= 100 ? t('noLimit') : `${s().maxDistErr} %`),
      ),
    );
    stars.appendChild(this.checkbox('namedAlways', () => s().namedAlways, (v) => this.store.set({ namedAlways: v })));

    // --- Layers over the map: data layers and the jump network
    const layers = page('layers');
    layers.appendChild(el('h3', '', t('dataLayers')));
    layers.appendChild(this.layers);
    this.renderLayers();
    layers.appendChild(el('h3', '', t('jumpSection')));
    layers.appendChild(this.jumpBox);
    this.renderJumps();
    const factions = el('div', 'faction-slot');
    factions.id = 'panel-factions';
    if (this.factionContent) factions.appendChild(this.factionContent);
    layers.appendChild(factions);

    // --- Filter: the stars that meet criteria, as a list and on the map
    const filter = page('filter');
    if (this.filterContent) filter.appendChild(this.filterContent);

    // --- Labels (view)
    view.appendChild(el('h3', '', t('labelsSection')));
    view.appendChild(this.checkbox('labels', () => s().labels, (v) => this.store.set({ labels: v })));
    view.appendChild(
      this.slider('labelCount', 5, 300, 1, () => s().labelCount, (v) => this.store.set({ labelCount: v }), () => String(s().labelCount)),
    );
    view.appendChild(
      this.checkbox('labelDesignations', () => s().labelDesignations, (v) => this.store.set({ labelDesignations: v })),
    );

    // --- Star appearance
    stars.appendChild(el('h3', '', t('starsLook')));
    stars.appendChild(
      // logarithmic, so that small sizes stay as easy to set as large ones
      this.slider(
        'starSize',
        0,
        1,
        0.001,
        () => starSizeToSlider(s().starSize),
        (v) => this.store.set({ starSize: sliderToStarSize(v) }),
        () => starSizeText(s().starSize),
      ),
    );
    stars.appendChild(
      this.slider('brightness', 0.2, 3, 0.05, () => s().brightness, (v) => this.store.set({ brightness: v }), () => `${formatNumber(s().brightness, 2)}×`),
    );
    stars.appendChild(
      this.slider('saturation', 0, 3, 0.05, () => s().saturation, (v) => this.store.set({ saturation: v }), () => `${formatNumber(s().saturation, 2)}×`),
    );
    // --- Grid (view)
    view.appendChild(el('h3', '', t('gridSection')));
    view.appendChild(this.checkbox('grid', () => s().grid, (v) => this.store.set({ grid: v })));
    view.appendChild(this.checkbox('dropLines', () => s().dropLines, (v) => this.store.set({ dropLines: v })));
    // --- Space: planets, galaxies, the Milky Way
    const space = page('space');
    space.appendChild(el('h3', '', t('planets')));
    space.appendChild(this.checkbox('planets', () => s().planets, (v) => this.store.set({ planets: v })));
    space.appendChild(
      // stops from real time to ten years per second (also on the map, close to a planetary system)
      this.slider(
        'planetSpeed',
        0,
        PLANET_SPEEDS.length - 1,
        1,
        () => planetSpeedStop(s().planetSpeed),
        (v) => this.store.set({ planetSpeed: PLANET_SPEEDS[v] }),
        () => t(PLANET_SPEED_KEYS[planetSpeedStop(s().planetSpeed)]),
      ),
    );
    space.appendChild(this.checkbox('probesSetting', () => s().probes, (v) => this.store.set({ probes: v })));
    space.appendChild(this.checkbox('habitableZones', () => s().habitableZones, (v) => this.store.set({ habitableZones: v })));
    space.appendChild(this.checkbox('planetMarks', () => s().planetMarks, (v) => this.store.set({ planetMarks: v })));
    space.appendChild(this.checkbox('unknownMoons', () => s().unknownMoons, (v) => this.store.set({ unknownMoons: v })));
    space.appendChild(el('h3', '', t('galaxiesSection')));
    space.appendChild(this.checkbox('galaxies', () => s().galaxies, (v) => this.store.set({ galaxies: v })));
    space.appendChild(this.checkbox('milkyWay', () => s().milkyWay, (v) => this.store.set({ milkyWay: v })));
    // --- Detail (stars: how many may be loaded)
    stars.appendChild(el('h3', '', t('detailSection')));
    // a slider with four stops, like the other settings
    const QUALITIES: [Quality, MessageKey][] = [
      ['low', 'qualityLow'],
      ['medium', 'qualityMedium'],
      ['high', 'qualityHigh'],
      ['ultra', 'qualityUltra'],
    ];
    const qualityStop = () => Math.max(0, QUALITIES.findIndex(([q]) => q === s().quality));
    stars.appendChild(
      this.slider(
        'quality',
        0,
        QUALITIES.length - 1,
        1,
        qualityStop,
        (v) => this.store.set({ quality: QUALITIES[v][0] }),
        () => t(QUALITIES[qualityStop()][1]),
      ),
    );
    stars.appendChild(el('p', 'hint', t('qualityHint')));
    // --- Info: the version, the controls, about the map, where the data come from, sources, reset
    const info = page('info');
    info.appendChild(el('h3', '', t('appTitle')));
    info.appendChild(el('p', 'panel-version', t('versionN', { v: VERSION })));
    const infoButtons = el('div', 'panel-footer');
    const help = el('button', 'btn', t('help'));
    help.addEventListener('click', () => this.onHelp());
    const about = el('button', 'btn', t('about'));
    about.addEventListener('click', () => this.onAbout());
    const sources = el('button', 'btn', t('sourcesLicences'));
    sources.addEventListener('click', () => this.onSources());
    infoButtons.append(help, about, sources);
    info.appendChild(infoButtons);
    info.appendChild(el('h3', '', t('dataOrigin')));
    info.appendChild(el('p', 'hint', t('dataOriginHint')));
    const guide = el('div', 'panel-footer');
    for (const [key, label] of GUIDE_BUTTONS) {
      const b = el('button', 'btn', t(label));
      b.addEventListener('click', () => this.onGuide(key));
      guide.appendChild(b);
    }
    info.appendChild(guide);
    info.appendChild(el('h3', '', t('settings')));
    info.appendChild(
      this.select<'en' | 'de'>(
        'language',
        [
          ['en', 'English' as MessageKey],
          ['de', 'Deutsch' as MessageKey],
        ],
        () => s().lang,
        (v) => this.store.set({ lang: v }),
        true,
      ),
    );
    const reset = el('button', 'btn subtle', t('resetSettings'));
    reset.addEventListener('click', () => this.store.reset());
    info.appendChild(reset);

    for (const [tab] of TABS) b.appendChild(pages.get(tab)!);
    show(this.tab);
    if (focusIndex >= 0) this.focusables()[focusIndex]?.focus();
  }

  private layerSyncers: (() => void)[] = [];

  private renderLayers(): void {
    const box = this.layers;
    const active = document.activeElement;
    const all = () => [...box.querySelectorAll<HTMLElement>('input, select, button')];
    const focusIndex = active instanceof HTMLElement ? all().indexOf(active) : -1;
    box.replaceChildren();
    // the control helpers register their syncers in this.syncers: collect the layer ones apart
    const panelSyncers = this.syncers;
    this.syncers = [];
    const s = this.store.get();
    const defs = this.attrs.defs;

    // colour
    const colorOpts: Option[] = [[COLOR_TEMPERATURE, t('colorTemperature')]];
    const colorGroups: OptGroup[] = [
      [t('builtinGroup'), BUILTIN_ATTRIBUTES.filter((a) => a.id !== '@teff').map((a) => [a.id, t(a.label)] as Option)],
      [t('userGroup'), defs.map((d) => [d.id, attrName(d, getLang())] as Option)],
    ];
    box.appendChild(
      this.dynSelect(t('colorBy'), colorOpts, colorGroups, () => this.store.get().colorBy, (v) => this.store.set({ colorBy: v })),
    );
    const color = s.colorBy ? attributeInfo(s.colorBy, this.attrs) : null;
    // the planets colour by kind: no scale to set
    if (color?.type === 'number' && !builtin(color.id)?.classes) box.appendChild(this.scaleControls(color.id));

    // size
    const sizeOpts: Option[] = [
      [SIZE_LUMINOSITY, t('sizeLuminosity')],
      [SIZE_UNIFORM, t('sizeUniform')],
    ];
    const sizeGroups: OptGroup[] = [
      [t('builtinGroup'), BUILTIN_ATTRIBUTES.filter((a) => a.type === 'number' && a.id !== '@lum').map((a) => [a.id, t(a.label)] as Option)],
      [t('userGroup'), defs.filter((d) => d.type === 'number').map((d) => [d.id, attrName(d, getLang())] as Option)],
    ];
    box.appendChild(
      this.dynSelect(t('sizeBy'), sizeOpts, sizeGroups, () => this.store.get().sizeBy, (v) => this.store.set({ sizeBy: v })),
    );
    const size = s.sizeBy && s.sizeBy !== SIZE_UNIFORM ? attributeInfo(s.sizeBy, this.attrs) : null;
    if (size?.type === 'number' && size.id !== color?.id) box.appendChild(this.scaleControls(size.id, false));

    if (color || size) {
      box.appendChild(
        this.select<MissingStyle>(
          'missingStyle',
          [
            ['dim', 'missingDim'],
            ['hide', 'missingHide'],
            ['normal', 'missingNormal'],
          ],
          () => this.store.get().missingStyle,
          (v) => this.store.set({ missingStyle: v }),
        ),
      );
    }
    if (color || size || s.jumps) {
      box.appendChild(this.checkbox('showLegend', () => this.store.get().legend, (v) => this.store.set({ legend: v })));
    }
    const manage = el('button', 'btn', t('manageAttributes'));
    manage.addEventListener('click', () => this.onManageAttributes());
    box.appendChild(manage);
    this.layerSyncers = this.syncers;
    this.syncers = panelSyncers;
    if (focusIndex >= 0) all()[focusIndex]?.focus();
  }

  private jumpSyncers: (() => void)[] = [];

  private renderJumps(): void {
    const box = this.jumpBox;
    const active = document.activeElement;
    const all = () => [...box.querySelectorAll<HTMLElement>('input, select, button')];
    const focusIndex = active instanceof HTMLElement ? all().indexOf(active) : -1;
    box.replaceChildren();
    const panelSyncers = this.syncers;
    this.syncers = [];
    const s = () => this.store.get();
    const set = (patch: Partial<Settings>) => this.store.set(patch);

    box.appendChild(this.checkbox('jumps', () => s().jumps, (v) => set({ jumps: v })));
    if (s().jumps) {
      box.appendChild(el('p', 'hint', t('jumpIntro')));
      const ly = (v: number) => `${formatNumber(v, Number.isInteger(v) ? 0 : 1)} ${t('ly')}`;
      box.appendChild(this.slider('jumpRange', 2, 25, 0.5, () => s().jumpRange, (v) => set({ jumpRange: v }), () => ly(s().jumpRange)));

      const defs = this.attrs.defs;
      const groups: OptGroup[] = [
        [t('builtinGroup'), BUILTIN_ATTRIBUTES.filter((a) => a.type === 'number' && a.id !== '@lum').map((a) => [a.id, t(a.label)] as Option)],
        [t('userGroup'), defs.filter((d) => d.type === 'number').map((d) => [d.id, attrName(d, getLang())] as Option)],
      ];
      box.appendChild(this.dynSelect(t('jumpBy'), [['', t('sizeLuminosity')]], groups, () => s().jumpBy, (v) => set({ jumpBy: v })));
      const by = s().jumpBy ? attributeInfo(s().jumpBy, this.attrs) : null;
      const byAttr = by?.type === 'number';
      if (byAttr) {
        // the scale controls are already in the data layers when the map is coloured or sized by it
        const shown = [s().colorBy, s().sizeBy].some((id) => id === by.id);
        // without 'reverse': a higher value always gives more links
        if (!shown) box.appendChild(this.scaleControls(by.id, false, false));
      }
      const count = (v: number) => String(v);
      box.appendChild(
        this.slider(byAttr ? 'jumpLow' : 'jumpFaint', 0, 20, 1, () => s().jumpFaint, (v) => set({ jumpFaint: v }), () => count(s().jumpFaint)),
      );
      if (!byAttr) {
        box.appendChild(this.slider('jumpSun', 0, 20, 1, () => s().jumpSun, (v) => set({ jumpSun: v }), () => count(s().jumpSun)));
      }
      box.appendChild(
        this.slider(byAttr ? 'jumpHigh' : 'jumpBright', 0, 20, 1, () => s().jumpBright, (v) => set({ jumpBright: v }), () => count(s().jumpBright)),
      );
      box.appendChild(el('p', 'hint', t(byAttr ? 'jumpAttrHint' : 'jumpCapacityHint')));
      box.appendChild(this.slider('jumpHub', 0, 2, 0.1, () => s().jumpHub, (v) => set({ jumpHub: v }), () => formatNumber(s().jumpHub, 1)));
      box.appendChild(el('p', 'hint', t('jumpHubHint')));
      box.appendChild(this.checkbox('jumpConnect', () => s().jumpConnect, (v) => set({ jumpConnect: v })));
      box.appendChild(el('p', 'hint', t('jumpConnectHint')));
      if (s().jumpConnect) {
        const ranges = (v: number) => (v === 1 ? t('jumpRangesOne') : t('jumpRanges', { n: formatNumber(v, Number.isInteger(v) ? 0 : 1) }));
        box.appendChild(
          this.slider('jumpConnectArea', 1, 6, 0.5, () => s().jumpConnectArea, (v) => set({ jumpConnectArea: v }), () => ranges(s().jumpConnectArea)),
        );
        box.appendChild(el('p', 'hint', t('jumpConnectAreaHint')));
      }
      // how a jump's length counts in routes: d^k, or k^(d − 1)
      box.appendChild(
        this.slider('jumpCostK', 0.5, 5, 0.1, () => s().jumpCostK, (v) => set({ jumpCostK: v }), () => formatNumber(s().jumpCostK, 1)),
      );
      box.appendChild(this.checkbox('jumpCostExp', () => s().jumpCostExp, (v) => set({ jumpCostExp: v })));
      box.appendChild(el('p', 'hint', t('jumpCostHint')));
      box.appendChild(
        this.select<JumpColor>(
          'jumpColor',
          [
            ['stars', 'jumpColorStars'],
            ['uniform', 'jumpColorUniform'],
            ['length', 'jumpColorLength'],
          ],
          () => s().jumpColor,
          (v) => set({ jumpColor: v }),
        ),
      );
      box.appendChild(
        this.slider('jumpOpacity', 0.05, 1, 0.05, () => s().jumpOpacity, (v) => set({ jumpOpacity: v }), () => `${Math.round(s().jumpOpacity * 100)} %`),
      );
      box.appendChild(this.jumpStatus);
    }
    this.jumpSyncers = this.syncers;
    this.syncers = panelSyncers;
    if (focusIndex >= 0) all()[focusIndex]?.focus();
  }

  /** Palette, range, log and reverse of a numeric attribute. */
  private scaleControls(id: string, withPalette = true, withReverse = true): HTMLElement {
    const wrap = el('div', 'scale-controls');
    const sc = this.attrs.scale(id);
    const defaults = builtin(id)?.scale ?? {};
    if (withPalette) {
      const sel = el('select');
      const palettes: [PaletteId, MessageKey][] = [
        ['turbo', 'paletteTurbo'],
        ['plasma', 'palettePlasma'],
        ['viridis', 'paletteViridis'],
        ['blueRed', 'paletteBlueRed'],
      ];
      for (const [v, k] of palettes) {
        const o = el('option', '', t(k));
        o.value = v;
        sel.appendChild(o);
      }
      sel.value = sc.palette ?? defaults.palette ?? 'turbo';
      sel.setAttribute('aria-label', t('palette'));
      sel.addEventListener('change', () => this.attrs.setScale(id, { palette: sel.value as PaletteId }));
      const row = el('label', 'row select');
      row.append(el('span', '', t('palette')), sel);
      wrap.appendChild(row);
    }
    const range = el('div', 'row range');
    const num = (key: 'min' | 'max', label: MessageKey) => {
      const input = el('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.size = 7;
      const v = sc[key];
      input.value = v === undefined ? '' : numberText(v);
      const auto = defaults[key];
      input.placeholder = auto === undefined ? t('scaleAuto') : formatValue(auto);
      input.setAttribute('aria-label', t(label));
      input.addEventListener('change', () => {
        const raw = input.value.trim();
        const n = raw ? parseNumber(raw, true) : null;
        input.classList.toggle('invalid', !!raw && n === null);
        if (raw && n === null) return;
        this.attrs.setScale(id, { [key]: n ?? undefined });
      });
      range.append(el('span', '', t(label)), input);
    };
    num('min', 'scaleFrom');
    num('max', 'scaleTo');
    wrap.appendChild(range);
    const flags = el('div', 'row flags');
    const flag = (key: 'log' | 'reverse', label: MessageKey) => {
      const l = el('label', 'check');
      const input = el('input');
      input.type = 'checkbox';
      input.checked = sc[key] ?? defaults[key] ?? false;
      input.addEventListener('change', () => this.attrs.setScale(id, { [key]: input.checked }));
      l.append(input, el('span', '', t(label)));
      flags.appendChild(l);
    };
    flag('log', 'logScale');
    if (withReverse) flag('reverse', 'reverseScale');
    wrap.appendChild(flags);
    return wrap;
  }

  /** A select with plain options plus option groups (empty groups are left out). */
  private dynSelect(label: string, options: Option[], groups: OptGroup[], get: () => string, set: (v: string) => void): HTMLElement {
    const wrap = el('label', 'row select stacked');
    wrap.appendChild(el('span', '', label));
    const sel = el('select');
    const add = (parent: HTMLElement, [v, text]: Option) => {
      const o = el('option', '', text);
      o.value = v;
      parent.appendChild(o);
    };
    for (const o of options) add(sel, o);
    for (const [name, opts] of groups) {
      if (!opts.length) continue;
      const g = el('optgroup');
      g.label = name;
      for (const o of opts) add(g, o);
      sel.appendChild(g);
    }
    sel.value = get();
    if (sel.value !== get()) sel.selectedIndex = 0;
    sel.addEventListener('change', () => set(sel.value));
    wrap.appendChild(sel);
    return wrap;
  }

  private checkbox(key: MessageKey, get: () => boolean, set: (v: boolean) => void): HTMLElement {
    const label = el('label', 'row check');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = get();
    input.addEventListener('change', () => set(input.checked));
    label.append(input, el('span', '', t(key)));
    this.syncers.push(() => (input.checked = get()));
    return label;
  }

  private slider(
    key: MessageKey,
    min: number,
    max: number,
    step: number,
    get: () => number,
    set: (v: number) => void,
    display: () => string,
  ): HTMLElement {
    const wrap = el('label', 'row slider');
    const head = el('div', 'slider-head');
    const value = el('span', 'value', display());
    head.append(el('span', '', t(key)), value);
    const input = el('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(get());
    // the thumb is not moved under the user's hand (a value can also change from elsewhere, like
    // the radius while it follows the zoom)
    let busy = false;
    let dragging = false;
    input.addEventListener('pointerdown', () => {
      dragging = true;
      const up = () => {
        dragging = false;
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    // released (also when the pointerup went elsewhere)
    input.addEventListener('change', () => (dragging = false));
    input.addEventListener('input', () => {
      busy = true;
      try {
        set(Number(input.value));
      } finally {
        busy = false;
      }
      value.textContent = display();
    });
    wrap.append(head, input);
    this.syncers.push(() => {
      if (!busy && !dragging) input.value = String(get());
      const text = display();
      if (value.textContent !== text) value.textContent = text;
    });
    return wrap;
  }

  private select<T extends string>(
    key: MessageKey,
    options: [T, MessageKey][],
    get: () => T,
    set: (v: T) => void,
    literalLabels = false,
  ): HTMLElement {
    const wrap = el('label', 'row select');
    wrap.appendChild(el('span', '', t(key)));
    const sel = el('select');
    for (const [v, labelKey] of options) {
      const o = el('option', '', literalLabels ? labelKey : t(labelKey));
      o.value = v;
      sel.appendChild(o);
    }
    sel.value = get();
    sel.addEventListener('change', () => set(sel.value as T));
    wrap.appendChild(sel);
    this.syncers.push(() => (sel.value = get()));
    return wrap;
  }
}

type Option = [string, string];
type OptGroup = [string, Option[]];

export type { Settings };
