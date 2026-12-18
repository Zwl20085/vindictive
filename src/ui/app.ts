/**
 * The app shell: sidebar, top nav, main column (heading, list, capture bar)
 * and the detail panel, driven by one immutable store. Rendering details live
 * in the view modules; this class wires state, backend and keys together.
 */
import { call, isTauri, onBoardUpdated } from '../api';
import { NO_FILTER } from '../lib/filter';
import { setLocale, t } from '../lib/i18n';
import { navCounts } from '../lib/day-summary';
import { devClawdMood } from '../lib/mood';
import { tagCounts, viewTips } from '../lib/views';
import type { BoardState, Settings, Tip } from '../types';
import { CaptureBar } from './capture-bar';
import { isCheatSheetOpen, openCheatSheet } from './cheatsheet';
import { Controller } from './controller';
import { DetailPanel } from './detail-panel';
import { el, mount } from './dom';
import { dueForDrop } from './drag';
import { openDuePopover } from './due-popover';
import { errorLine, showError } from './errors';
import { cachedResolver, pruneImageCache } from './images';
import { keyHandlers } from './keys';
import { isLightboxOpen } from './lightbox';
import { ListHeader } from './list-header';
import { commandActions, noticeActions, settingsActions, type AppContext } from './app-actions';
import { paletteEntries } from './commands';
import { isPaletteOpen, openPalette } from './palette';
import { captureDefault, renderMain, type MainViewOptions } from './main-view';
import { closeMenuIfOrphaned, isMenuOpen } from './menu';
import { brand } from './brand';
import { renderNav } from './nav';
import { renderNotices } from './notices';
import { Panel } from './panel';
import { parseHash, toHash } from './route';
import type { RowHost } from './row-actions';
import { baseTheme, renderSettings } from './settings';
import { dispatchKey } from './shortcuts';
import { renderSidebar } from './sidebar';
import { isListRoute, sameRoute, Store, type Route, type UiState } from './store';
import { toastRegion } from './toast';
import { WELCOME_KEY } from './empty';
import { isManualOrder } from '../lib/views';
import { columnOf, neighbourColumn, orderNear } from '../lib/board';
import { monthKeyOf, monthOfDay } from '../lib/month';
import { dayKey } from '../lib/reldate';
import { TASK_SELECTOR } from './task-item';

export const STARTUP_ATTEMPTS = 20;
export const STARTUP_RETRY_MS = 150;
/** Re-render relative dates this often. */
export const TICK_MS = 30_000;
export const WEATHER_MS = 20 * 60_000;
/** Below this width the layout is one column (shell.css uses the same breakpoint). */
export const NARROW_QUERY = '(max-width: 599.98px)';

export class App {
  readonly store = new Store();
  private readonly controller = new Controller({ board: () => this.store.get().board, apply: (b) => this.applyBoard(b), shows: (tip) => this.shows(tip) });
  private readonly panel = new Panel();
  private readonly header = new ListHeader({ onFilter: (filter) => this.store.set({ filter }) });
  private readonly capture = new CaptureBar((text) => this.controller.create(text));
  private readonly resolveImage = cachedResolver((path) => call('fetch_image', { path }));
  private readonly detail = new DetailPanel({
    actions: this.controller,
    rowHost: () => this.rowHost(),
    settings: () => this.store.get().board?.settings as Settings,
    knownTags: () => (this.store.get().board ? tagCounts(this.store.get().board as BoardState).map((x) => x.tag) : []),
    resolveImage: this.resolveImage,
    close: () => this.closeDetail(),
  });
  private readonly el = {
    app: el('div', { className: 'app' }),
    brand: el('div', { className: 'brand-cell', 'data-tauri-drag-region': '' }),
    nav: el('div', { className: 'nav-slot', 'data-tauri-drag-region': '' }),
    sidebar: el('aside', { className: 'sidebar' }),
    scrim: el('div', { className: 'scrim' }),
    banners: el('div', { className: 'banners' }),
    head: el('div', { className: 'head-slot' }),
    scroll: el('div', { className: 'view-scroll' }),
    captureSlot: el('div', { className: 'capture-slot' }),
    detailSlot: el('div', { className: 'detail-slot' }),
  };
  private settingsKey = '';
  /** Focus the calendar's day after the next render (a key moved to another month). */
  private calendarFocus = false;
  private weatherFor = '';

  constructor(private readonly root: HTMLElement) {}

  async start(): Promise<void> {
    const e = this.el;
    e.captureSlot.append(this.capture.element);
    e.detailSlot.append(this.detail.element);
    e.app.append(e.brand, e.nav, e.sidebar, el('main', { className: 'main' }, e.banners, e.head, e.scroll, e.captureSlot), e.detailSlot, e.scrim);
    mount(this.root, e.app, toastRegion());
    e.scrim.addEventListener('click', () => (this.store.get().selected && !this.wide() ? this.closeDetail() : this.store.set({ sidebarOpen: false })));
    this.panel.start();
    if (!isTauri()) this.panel.forceClawd(devClawdMood());
    const { route, task } = parseHash(window.location.hash);
    this.store.set({ route, selected: task });
    this.store.subscribe((state, previous) => this.render(state, previous));
    document.addEventListener('keydown', (event) => this.onKey(event));
    window.addEventListener('hashchange', () => this.fromHash());
    // The calendar swaps its grid for an agenda in narrow windows.
    window.matchMedia?.(NARROW_QUERY).addEventListener?.('change', () => this.renderMainColumn(this.store.get()));
    await onBoardUpdated((board) => this.applyBoard(board)).catch((error) => showError(t('errLoad'), error));
    await this.loadInitialState();
    setInterval(() => this.renderMainColumn(this.store.get()), TICK_MS);
    setInterval(() => void this.loadWeather(true), WEATHER_MS);
  }

  openSettings(): void {
    this.go({ view: 'settings' });
  }

  private wide(): boolean {
    return window.matchMedia?.('(min-width: 1280px)').matches ?? true;
  }

  private fromHash(): void {
    const { route, task } = parseHash(window.location.hash);
    const state = this.store.get();
    if (!sameRoute(route, state.route) || task !== state.selected) this.store.set({ route, selected: task, filter: sameRoute(route, state.route) ? state.filter : NO_FILTER });
  }

  go(route: Route): void {
    const state = this.store.get();
    this.store.set({ route, filter: sameRoute(route, state.route) ? state.filter : NO_FILTER, sidebarOpen: false });
  }

  applyBoard(board: BoardState): void {
    const root = document.documentElement;
    root.dataset.theme = baseTheme(board.settings.theme);
    root.dataset.density = board.settings.density;
    // Desktop widget mode keeps the see-through background setting; the app window is opaque.
    root.dataset.mode = board.settings.window_mode;
    root.style.setProperty('--alpha', String(Math.min(100, Math.max(20, board.settings.window_opacity || 100)) / 100));
    setLocale(board.settings.language);
    const selected = this.store.get().selected;
    const gone = selected !== undefined && !board.tips.some((tip) => tip.id === selected);
    this.store.set({ board, sync: board.sync_error ? 'error' : 'ok', loadError: undefined, ...(gone ? { selected: undefined } : {}) });
    pruneImageCache(new Set(board.tips.map((tip) => tip.sha).filter((sha): sha is string => !!sha)));
    void this.loadWeather(false);
  }

  private async loadInitialState(): Promise<void> {
    for (let attempt = 1; attempt <= STARTUP_ATTEMPTS; attempt++) {
      try {
        this.applyBoard(await call('get_state'));
        return;
      } catch (error) {
        if (this.store.get().board) return;
        if (attempt === STARTUP_ATTEMPTS) {
          this.store.set({ sync: 'error', loadError: error instanceof Error ? error.message.replace(/^[a-z_]+: /, '') : String(error) });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, STARTUP_RETRY_MS));
      }
    }
  }

  private async loadWeather(force: boolean): Promise<void> {
    const place = this.store.get().board?.settings.weather_location.trim() ?? '';
    if (!place) {
      this.weatherFor = '';
      if (this.store.get().weatherStatus !== 'off') this.store.set({ weather: undefined, weatherStatus: 'off' });
      return;
    }
    if (!force && place === this.weatherFor) return;
    this.weatherFor = place;
    if (!this.store.get().weather) this.store.set({ weatherStatus: 'loading' });
    try {
      const weather = await call('fetch_weather');
      if (this.weatherFor !== place) return;
      this.store.set(weather ? { weather, weatherStatus: 'ok' } : { weather: undefined, weatherStatus: 'off' });
    } catch {
      this.store.set({ weatherStatus: 'error' });
    }
  }

  /** Whether the current view lists `tip`. */
  private shows(tip: Tip): boolean {
    const { route, board } = this.store.get();
    return !!board && isListRoute(route) && viewTips({ ...board, tips: [tip] }, route, new Date()).length > 0;
  }

  rowHost(): RowHost {
    const state = this.store.get();
    return {
      actions: this.controller,
      now: new Date(),
      lang: state.board?.settings.language ?? 'en',
      selected: state.selected,
      open: (id, rename) => this.openDetail(id, rename),
      datePicker: (tip, anchor) => void openDuePopover(tip, anchor, new Date(), (due) => void this.controller.setDue(tip.id, due)),
      reorderable: isListRoute(state.route) && isManualOrder(state.route.view),
    };
  }

  private openDetail(id: string, rename = false): void {
    this.store.set({ selected: id });
    if (rename) this.detail.focusTitle();
    else this.detail.element.focus({ preventScroll: true });
  }

  private closeDetail(): void {
    const id = this.store.get().selected;
    void this.detail.flush();
    this.store.set({ selected: undefined });
    if (id) this.row(id)?.focus();
  }

  private row(id: string): HTMLElement | null {
    return Array.from(this.el.scroll.querySelectorAll<HTMLElement>(TASK_SELECTOR)).find((r) => r.dataset.id === id) ?? null;
  }

  private render(state: UiState, previous: UiState): void {
    const langChanged = state.board?.settings.language !== previous.board?.settings.language;
    const e = this.el;
    e.app.dataset.sidebar = state.sidebarOpen ? 'open' : 'closed';
    e.app.dataset.detail = state.selected ? 'open' : 'closed';
    if (state.route !== previous.route || state.selected !== previous.selected) {
      const hash = toHash(state.route, state.selected);
      if (window.location.hash !== hash) history.replaceState(null, '', hash);
    }
    if (langChanged || !e.brand.firstChild) mount(e.brand, brand());
    if (langChanged || state.route !== previous.route || state.sidebarOpen !== previous.sidebarOpen || !e.nav.firstChild) {
      mount(e.nav, renderNav(state.route, state.sidebarOpen, { go: (r) => this.go(r), toggleSidebar: () => this.store.set({ sidebarOpen: !this.store.get().sidebarOpen }), openPalette: () => this.openPalette() }));
    }
    this.panel.update({ visible: state.board?.settings.show_panel ?? true, language: state.board?.settings.language ?? 'en', weather: state.weather, weatherStatus: state.weatherStatus, tips: state.board?.tips });
    if (state.board !== previous.board || state.weekOffset !== previous.weekOffset || state.route !== previous.route || langChanged) this.renderSidebar(state);
    if (state.board !== previous.board || langChanged) mount(e.banners, errorLine(), ...renderNotices(state.board, noticeActions(this.appContext())));
    const mainChanged = state.board !== previous.board || state.route !== previous.route || state.filter !== previous.filter || state.selected !== previous.selected || state.loadError !== previous.loadError || state.boardScope !== previous.boardScope || state.calMonth !== previous.calMonth || state.calDay !== previous.calDay;
    if (mainChanged) this.renderMainColumn(state, state.route !== previous.route);
    this.renderDetail(state);
    if (langChanged) this.capture.relabel();
    closeMenuIfOrphaned();
  }

  private renderSidebar(state: UiState): void {
    const activeDay = state.route.view === 'day' && 'date' in state.route ? state.route.date : undefined;
    const now = new Date();
    mount(
      this.el.sidebar,
      ...renderSidebar(this.panel, {
        state: state.board,
        now,
        weekOffset: state.weekOffset,
        route: state.route,
        counts: state.board ? navCounts(state.board, now) : undefined,
        activeDay,
        go: (r) => this.go(r),
        onWeek: (weekOffset) => this.store.set({ weekOffset }),
        onDay: (date) => this.go({ view: 'day', date }),
        onDropDay: (id, key) => this.dropOnDay(id, key),
      }),
    );
    this.el.sidebar.setAttribute('aria-label', t('sideLabel'));
  }

  private renderMainColumn(state: UiState, routeChanged = false): void {
    const e = this.el;
    const focusedRow = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>(TASK_SELECTOR)?.dataset.id;
    e.scroll.dataset.view = state.route.view;
    this.capture.element.hidden = state.route.view === 'settings';
    this.capture.setDefault(captureDefault(state.route, new Date()));
    if (state.route.view === 'settings') return this.renderSettingsPage(state);
    this.settingsKey = '';
    const scrollTop = e.scroll.scrollTop;
    const view = renderMain(this.mainOptions(state));
    const searching = document.activeElement === this.header.element.querySelector('input');
    mount(e.head, view.head);
    mount(e.scroll, ...view.body);
    e.scroll.scrollTop = routeChanged ? 0 : scrollTop;
    if (searching) this.header.focusSearch();
    if (focusedRow) this.row(focusedRow)?.focus({ preventScroll: true });
  }

  private mainOptions(state: UiState): MainViewOptions {
    return {
      route: state.route,
      board: state.board,
      loadError: state.loadError,
      filter: state.filter,
      host: this.rowHost(),
      header: this.header,
      welcome: !!state.board && state.board.tips.length === 0 && state.route.view === 'today' && localStorage.getItem(WELCOME_KEY) !== '1',
      go: (r) => this.go(r),
      focusCapture: () => this.capture.focus(),
      retryLoad: () => void this.loadInitialState(),
      setFilter: (filter) => this.store.set({ filter }),
      dismissWelcome: () => (localStorage.setItem(WELCOME_KEY, '1'), this.renderMainColumn(this.store.get())),
      onOrder: (id, order) => void this.controller.setOrder(id, order),
      onReschedule: (ids, due) => void this.controller.rescheduleAll(ids, due),
      boardScope: state.boardScope,
      onScope: (boardScope) => this.store.set({ boardScope }),
      onMove: (id, to) => void this.controller.moveToColumn(id, to),
      calendar: this.calendarOptions(state),
    };
  }

  private calendarOptions(state: UiState): MainViewOptions['calendar'] {
    const now = new Date();
    const month = state.calMonth ?? monthKeyOf(now);
    const fallback = monthKeyOf(now) === month ? dayKey(now) : `${month}-01`;
    const focus = this.calendarFocus;
    this.calendarFocus = false;
    return {
      month,
      focusDay: state.calDay && monthOfDay(state.calDay) === month ? state.calDay : fallback,
      focus,
      agenda: window.matchMedia?.(NARROW_QUERY).matches ?? false,
      onMonth: (calMonth, calDay, focusIt) => {
        this.calendarFocus = focusIt;
        this.store.set({ calMonth, calDay });
      },
      onOpenDay: (date) => this.go({ view: 'day', date }),
      onDrop: (id, key) => this.dropOnDay(id, key),
    };
  }

  private dropOnDay(id: string, key: string): void {
    const tip = this.store.get().board?.tips.find((x) => x.id === id);
    if (tip) void this.controller.setDue(id, dueForDrop(tip, key));
  }

  private renderSettingsPage(state: UiState): void {
    const board = state.board;
    const key = `settings:${board?.settings.language ?? ''}:${board ? 'ok' : 'none'}`;
    if (this.settingsKey === key) return;
    this.settingsKey = key;
    const view = renderMain({ ...this.mainOptions(state), welcome: false });
    mount(this.el.head, view.head);
    if (!board) return mount(this.el.scroll, ...view.body);
    mount(this.el.scroll, renderSettings(board.settings, settingsActions(this.appContext())));
    this.el.scroll.scrollTop = 0;
  }

  private renderDetail(state: UiState): void {
    const tip = state.selected ? state.board?.tips.find((x) => x.id === state.selected) : undefined;
    this.el.detailSlot.hidden = !tip;
    if (tip) this.detail.show(tip);
  }

  private appContext(): AppContext {
    return {
      board: () => this.store.get().board,
      apply: (b) => this.applyBoard(b),
      controller: this.controller,
      watchBoard: (cb) => this.store.subscribe((state, previous) => (state.board !== previous.board ? cb() : undefined)),
    };
  }

  private onKey(event: KeyboardEvent): void {
    if (isLightboxOpen() || isCheatSheetOpen() || isMenuOpen() || isPaletteOpen()) return;
    const target = event.target as HTMLElement | null;
    const typing = !!target?.closest?.('input, textarea, select, [contenteditable="true"]');
    const rowId = target?.closest?.<HTMLElement>(TASK_SELECTOR)?.dataset.id ?? (this.el.detailSlot.contains(target) ? this.store.get().selected : undefined);
    dispatchKey(event, rowId, keyHandlers({
      tip: (id) => this.store.get().board?.tips.find((x) => x.id === id),
      rowHost: () => this.rowHost(),
      row: (id) => this.row(id),
      rows: () => Array.from(this.el.scroll.querySelectorAll<HTMLElement>(TASK_SELECTOR)),
      go: (r) => this.go(r),
      focusCapture: () => this.capture.focus(),
      focusSearch: () => (isListRoute(this.store.get().route) ? (this.header.focusSearch(), true) : false),
      openHelp: () => openCheatSheet(this.root, this.store.get().board?.settings),
      undo: () => void this.controller.undo(),
      moveColumn: (id, step) => this.moveColumn(id, step),
      reorder: (id, step) => this.reorder(id, step),
      openPalette: () => this.openPalette(),
      back: () => this.back(typing, target),
    }), typing);
  }

  private moveColumn(id: string, step: 1 | -1): boolean {
    const tip = this.store.get().board?.tips.find((x) => x.id === id);
    const to = tip ? neighbourColumn(columnOf(tip), step) : undefined;
    if (!tip || !to) return false;
    void this.controller.moveToColumn(id, to);
    return true;
  }

  /** Alt+Up/Down: swap places with the neighbouring card or row where manual order applies. */
  private reorder(id: string, step: 1 | -1): boolean {
    const { board, route } = this.store.get();
    if (!board || !(route.view === 'board' || (isListRoute(route) && isManualOrder(route.view)))) return false;
    const item = this.row(id);
    const target = ((step < 0 ? item?.previousElementSibling : item?.nextElementSibling) as HTMLElement | null | undefined)?.dataset?.id;
    const order = target ? orderNear(board, id, target, step < 0 ? 'before' : 'after', new Date()) : undefined;
    if (order !== undefined) void this.controller.setOrder(id, order);
    return true;
  }

  private openPalette(): void {
    const settings = this.store.get().board?.settings;
    const hooks = { focusCapture: () => this.capture.focus(), openHelp: () => void openCheatSheet(this.root, settings), openSettings: () => this.openSettings() };
    const entries = paletteEntries({ board: () => this.store.get().board, now: new Date(), lang: settings?.language ?? 'en', actions: commandActions(this.appContext(), hooks), go: (r) => this.go(r), openTask: (id) => this.openDetail(id) });
    openPalette(this.root, entries);
  }

  private back(typing: boolean, target: HTMLElement | null): boolean {
    const state = this.store.get();
    if (typing) {
      target?.blur();
      return true;
    }
    if (state.selected) return (this.closeDetail(), true);
    if (state.filter.text || state.filter.kind || state.filter.tag) return (this.store.set({ filter: NO_FILTER }), true);
    if (state.sidebarOpen) return (this.store.set({ sidebarOpen: false }), true);
    return false;
  }
}
