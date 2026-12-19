/** Immutable UI state container with subscriptions. */
import type { BoardScope } from '../lib/board';
import { NO_FILTER, type BoardFilter } from '../lib/filter';
import type { ListQuery, ListViewId } from '../lib/views';
import type { BoardState, Weather } from '../types';
import type { WeatherStatus } from './panel';

/** Tabs that are not task lists. */
export type PageId = 'board' | 'calendar' | 'tags' | 'settings' | 'score';
export type Route = ListQuery | { view: PageId };
export type SyncStatus = 'ok' | 'syncing' | 'error' | 'idle';

export interface UiState {
  board?: BoardState;
  route: Route;
  /** Task shown in the detail panel. */
  selected?: string;
  /** Search text and chips of the list header; reset when the view changes. */
  filter: BoardFilter;
  sync: SyncStatus;
  /** The first load failed: the message to show with "Try again". */
  loadError?: string;
  weather?: Weather;
  weatherStatus: WeatherStatus;
  /** Below 900 px the sidebar is a drawer; this opens it. */
  sidebarOpen: boolean;
  /** Week strip offset from the current week. */
  weekOffset: number;
  /** Board: All, Today or This week. */
  boardScope: BoardScope;
  /** Calendar: the month shown (`YYYY-MM`, current month when unset) and the day holding the grid's tab stop. */
  calMonth?: string;
  calDay?: string;
  /** The app window was closed to the tray once this session: say so when it shows again. */
  trayHint?: boolean;
  /** Score: the day whose finished tasks are listed under the tick calendar. */
  scoreDay?: string;
}

export const INITIAL_STATE: UiState = {
  route: { view: 'today' },
  filter: NO_FILTER,
  sync: 'idle',
  weatherStatus: 'off',
  sidebarOpen: false,
  weekOffset: 0,
  boardScope: 'all',
};

const LIST_VIEWS: ReadonlySet<string> = new Set<ListViewId>(['today', 'upcoming', 'inbox', 'pinned', 'completed', 'day', 'tag']);

export function isListRoute(route: Route): route is ListQuery {
  return LIST_VIEWS.has(route.view);
}

/** Same view, same day or tag. */
export function sameRoute(a: Route, b: Route): boolean {
  return a.view === b.view && ('date' in a ? a.date : undefined) === ('date' in b ? b.date : undefined) && ('tag' in a ? a.tag : undefined) === ('tag' in b ? b.tag : undefined);
}

type Subscriber = (state: UiState, previous: UiState) => void;

export class Store {
  private state: UiState;
  private readonly subscribers = new Set<Subscriber>();

  constructor(initial: UiState = INITIAL_STATE) {
    this.state = initial;
  }

  get(): UiState {
    return this.state;
  }

  /** Replace state with a new object; never mutates the old one. */
  set(patch: Partial<UiState>): void {
    const previous = this.state;
    this.state = { ...previous, ...patch };
    this.subscribers.forEach((cb) => cb(this.state, previous));
  }

  subscribe(cb: Subscriber): () => void {
    this.subscribers.add(cb);
    return () => this.subscribers.delete(cb);
  }
}
