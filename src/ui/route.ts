/** The route in the URL hash, so a view (and an open task) survives a reload and can be linked: `#upcoming`, `#day/2026-09-22`, `#tag/lab&task=<id>`. */
import { fromDayKey } from '../lib/reldate';
import type { Route } from './store';

const SIMPLE = new Set(['today', 'upcoming', 'inbox', 'pinned', 'completed', 'board', 'calendar', 'tags', 'settings', 'score']);

export interface Location {
  route: Route;
  task?: string;
}

export function parseHash(hash: string): Location {
  const [path = '', ...params] = hash.replace(/^#/, '').split('&');
  const task = params.find((p) => p.startsWith('task='))?.slice(5);
  const decoded = task ? decodeURIComponent(task) : undefined;
  const [view, arg] = path.split('/');
  if (view === 'day' && arg && fromDayKey(arg)) return { route: { view: 'day', date: arg }, task: decoded };
  if (view === 'tag' && arg) return { route: { view: 'tag', tag: decodeURIComponent(arg) }, task: decoded };
  if (view && SIMPLE.has(view)) return { route: { view } as Route, task: decoded };
  return { route: { view: 'today' }, task: decoded };
}

export function toHash(route: Route, task?: string): string {
  const path = route.view === 'day' && 'date' in route ? `day/${route.date}` : route.view === 'tag' && 'tag' in route ? `tag/${encodeURIComponent(route.tag ?? '')}` : route.view;
  return `#${path}${task ? `&task=${encodeURIComponent(task)}` : ''}`;
}
