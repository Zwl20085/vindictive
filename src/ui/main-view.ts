/**
 * The main column for a route: the fixed heading and the scrolling content,
 * plus the default the capture bar adds in that view.
 */
import type { BoardScope, Column } from '../lib/board';
import type { BoardFilter } from '../lib/filter';
import { daySummary } from '../lib/day-summary';
import { t } from '../lib/i18n';
import { dayKey, fromDayKey } from '../lib/reldate';
import type { BoardState } from '../types';
import { renderBoardView } from './board-view';
import type { CaptureDefault } from './capture-bar';
import { renderCalendar, type CalendarOptions } from './calendar-view';
import { emptyState, loadingState } from './empty';
import type { ListHeader } from './list-header';
import { renderHead, renderListBody, viewHeading } from './list-view';
import type { RowHost } from './row-actions';
import { renderScore, type ScoreOptions } from './score-view';
import { isListRoute, type Route } from './store';
import { summaryLine } from './summary-line';
import { renderTags } from './tags-view';

export interface MainViewOptions {
  route: Route;
  board?: BoardState;
  loadError?: string;
  filter: BoardFilter;
  host: RowHost;
  header: ListHeader;
  welcome: boolean;
  go: (route: Route) => void;
  focusCapture: () => void;
  retryLoad: () => void;
  setFilter: (filter: BoardFilter) => void;
  dismissWelcome: () => void;
  onOrder: (id: string, order: number) => void;
  onReschedule: (ids: readonly string[], due: string) => void;
  /** Board: the scope switch and moves between columns. */
  boardScope: BoardScope;
  onScope: (scope: BoardScope) => void;
  onMove: (id: string, to: Column) => void;
  /** Calendar: what the calendar view needs besides the board and the row host. */
  calendar: Omit<CalendarOptions, 'board' | 'host'>;
  /** Score: the listed day and how to change it. */
  score: Pick<ScoreOptions, 'day' | 'onDay'>;
}

export interface MainView {
  head: HTMLElement;
  body: HTMLElement[];
}

export function captureDefault(route: Route, now: Date): CaptureDefault | undefined {
  if (route.view === 'today') return { kind: 'due', token: '@today', value: dayKey(now) };
  if (route.view === 'day' && 'date' in route && route.date && fromDayKey(route.date)) return { kind: 'due', token: `@${route.date}`, value: route.date };
  if (route.view === 'tag' && 'tag' in route && route.tag && !/\s/.test(route.tag)) return { kind: 'tag', token: `#${route.tag}`, value: route.tag };
  return undefined;
}

const PAGE_HEADS = {
  board: ['viewBoard', 'subBoard'],
  calendar: ['viewCalendar', 'subCalendar'],
  tags: ['viewTags', 'subTags'],
  score: ['viewScore', 'subScore'],
  settings: ['settings', 'settingsSub'],
} as const;

/** Heading and content for everything but Settings (which the app keeps mounted while open). */
export function renderMain(o: MainViewOptions): MainView {
  const route = o.route;
  const list = isListRoute(route);
  const heading = list ? viewHeading(route, o.host.now) : { title: t(PAGE_HEADS[route.view][0]), subtitle: t(PAGE_HEADS[route.view][1]) };
  const head = renderHead(heading.title, route.view === 'today' && o.board ? summaryLine(daySummary(o.board, o.host.now)) : heading.subtitle);
  if (!o.board) {
    const body = o.loadError ? emptyState({ icon: 'alert', title: t('errLoad'), body: o.loadError, action: { label: t('tryAgain'), run: o.retryLoad }, tone: 'error' }) : loadingState();
    return { head, body: [body] };
  }
  if (list) {
    const body = renderListBody({
      state: o.board,
      query: route,
      host: o.host,
      header: o.header,
      filter: o.filter,
      welcome: o.welcome,
      onDismissWelcome: o.dismissWelcome,
      focusCapture: o.focusCapture,
      go: o.go,
      clearFilter: () => o.setFilter({ text: '' }),
      onOrder: o.onOrder,
      onReschedule: o.onReschedule,
    });
    return { head, body };
  }
  if (route.view === 'board') {
    return { head, body: renderBoardView({ board: o.board, scope: o.boardScope, filter: o.filter, host: o.host, header: o.header, onScope: o.onScope, onMove: o.onMove, onOrder: o.onOrder }) };
  }
  if (route.view === 'calendar') return { head, body: renderCalendar({ ...o.calendar, board: o.board, host: o.host }) };
  if (route.view === 'score') return { head, body: renderScore({ ...o.score, board: o.board, host: o.host, go: o.go, focusCapture: o.focusCapture }) };
  if (route.view === 'tags') return { head, body: [renderTags(o.board, (tag) => o.go({ view: 'tag', tag }), o.focusCapture)] };
  return { head, body: [] };
}
