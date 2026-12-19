/**
 * The Score tab: a weekly review of how the tasks went against their
 * deadlines. This week's done / on time / late / still overdue against last
 * week, the tick calendar of twelve weeks, the on-time streak, the oldest
 * overdue task and the busiest tags. Every figure is ink in display numerals;
 * a hue appears only where it says something about time (late and overdue in
 * the overdue hue, on time in success). Definitions live in `lib/score.ts`.
 */
import { t, tf, weekSpan, type StringKey } from '../lib/i18n';
import { addDays } from '../lib/reldate';
import { completions, oldestOverdue, onTimeStreak, weekCompare, type WeekTally } from '../lib/score';
import { tagScores, type TagScore } from '../lib/score-grid';
import { formatSpan } from '../lib/time';
import { weekStart } from '../lib/week';
import type { BoardState } from '../types';
import { el } from './dom';
import { emptyState } from './empty';
import { renderScoreCalendar } from './score-calendar';
import type { RowHost } from './row-actions';
import type { Route } from './store';

export interface ScoreOptions {
  board: BoardState;
  host: RowHost;
  day?: string;
  onDay: (day: string | undefined) => void;
  go: (route: Route) => void;
  focusCapture: () => void;
}

/** Ticks a tag row or the streak strip draws before the rest become "+n". */
export const SCORE_TICKS = 10;
/** Days the streak strip shows. */
const STREAK_STRIP = 14;

const STATS: ReadonlyArray<readonly [keyof WeekTally, StringKey]> = [
  ['done', 'scoreDone'],
  ['onTime', 'scoreOnTime'],
  ['late', 'scoreLate'],
  ['overdue', 'scoreOverdue'],
];

/** "↑2", "↓1" or "±0", and the same said in words. */
export function deltaText(current: number, previous: number): { mark: string; spoken: string } {
  const d = current - previous;
  if (d > 0) return { mark: `↑${d}`, spoken: tf('scoreUp', { n: d }) };
  if (d < 0) return { mark: `↓${-d}`, spoken: tf('scoreDown', { n: -d }) };
  return { mark: '±0', spoken: t('scoreSame') };
}

function stat(key: keyof WeekTally, label: StringKey, current: number, previous: number): HTMLElement {
  const { mark, spoken } = deltaText(current, previous);
  const last = tf('scoreLastWeek', { n: previous });
  const node = el(
    'li',
    { className: 'score-stat', 'aria-label': `${t(label)}: ${current}. ${spoken} (${last}).` },
    el('span', { className: 'score-stat-num display', 'aria-hidden': 'true', text: String(current) }),
    el('span', { className: 'score-stat-label eyebrow', 'aria-hidden': 'true', text: t(label) }),
    el('span', { className: 'score-stat-delta num', 'aria-hidden': 'true' }, el('span', { className: 'score-delta display', text: mark }), ` · ${last}`),
  );
  node.dataset.stat = key;
  if (current > 0) node.dataset.lit = 'true';
  return node;
}

function weekLine(o: ScoreOptions): HTMLElement {
  const { current, previous } = weekCompare(o.board.tips, o.host.now);
  const first = weekStart(o.host.now);
  const title = `${t('scoreWeek')} · ${weekSpan(first, addDays(first, 6))}`;
  return el(
    'section',
    { className: 'score-section score-week', 'aria-label': title },
    el('header', { className: 'score-section-head' }, el('h2', { className: 'eyebrow', text: title })),
    el('ul', { className: 'score-stats', role: 'list' }, ...STATS.map(([key, label]) => stat(key, label, current[key], previous[key]))),
  );
}

function ticks(count: number, className: string, cap = SCORE_TICKS): HTMLElement[] {
  const shown = Array.from({ length: Math.min(count, cap) }, () => el('span', { className }));
  return count > cap ? [...shown, el('span', { className: 'score-more display', text: `+${count - cap}` })] : shown;
}

function streakBlock(o: ScoreOptions): HTMLElement {
  const days = onTimeStreak(o.board.tips, o.host.now);
  const strip = Array.from({ length: STREAK_STRIP }, (_, i) => el('span', { className: `tick ${STREAK_STRIP - i <= days ? 'is-filled' : 'is-hollow'}` }));
  return el(
    'section',
    { className: 'score-section score-streak', 'aria-label': `${t('scoreStreak')}: ${days} ${t(days === 1 ? 'scoreStreakDay' : 'scoreStreakDays')}` },
    el('h2', { className: 'eyebrow', text: t('scoreStreak') }),
    el('p', { className: 'score-big', 'aria-hidden': 'true' }, el('span', { className: 'score-big-num display', text: String(days) }), el('span', { className: 'score-big-unit display', text: t(days === 1 ? 'scoreStreakDay' : 'scoreStreakDays') })),
    el('div', { className: 'score-strip', 'aria-hidden': 'true' }, ...strip),
    el('p', { className: 'score-note', text: t(days ? 'scoreStreakNote' : 'scoreStreakZero') }),
  );
}

function oldestBlock(o: ScoreOptions): HTMLElement {
  const oldest = oldestOverdue(o.board.tips, o.host.now);
  const head = el('h2', { className: 'eyebrow', text: t('scoreOldest') });
  if (!oldest) return el('section', { className: 'score-section score-oldest' }, head, el('p', { className: 'score-note', text: t('scoreOldestNone') }));
  const late = tf('scoreOldestLate', { span: formatSpan(oldest.lateMs, o.host.lang) });
  const open = el('button', { type: 'button', className: 'score-oldest-task', title: oldest.tip.title, 'aria-label': `${oldest.tip.title}, ${late}` }, el('span', { className: 'score-oldest-title', text: oldest.tip.title }), el('span', { className: 'score-oldest-late display', text: late }));
  open.addEventListener('click', () => o.host.open(oldest.tip.id));
  return el('section', { className: 'score-section score-oldest' }, head, open);
}

function tagRow(row: TagScore, go: (route: Route) => void): HTMLElement {
  const calm = row.open - row.overdue;
  const button = el(
    'button',
    { type: 'button', className: 'score-tag', 'aria-label': tf('scoreTagRow', { tag: row.tag, done: row.done, open: row.open, overdue: row.overdue }) },
    el('span', { className: 'score-tag-name', text: `#${row.tag}` }),
    el('span', { className: 'score-tag-ticks', 'aria-hidden': 'true' }, ...ticks(row.done, 'tick is-filled')),
    el('span', { className: 'score-tag-ticks', 'aria-hidden': 'true' }, ...ticks(row.overdue, 'tick is-hollow score-tick-overdue'), ...ticks(calm, 'tick is-hollow', Math.max(0, SCORE_TICKS - Math.min(row.overdue, SCORE_TICKS)))),
    el('span', { className: 'score-tag-count num', 'aria-hidden': 'true', text: `${row.done} · ${row.open}` }),
  );
  button.addEventListener('click', () => go({ view: 'tag', tag: row.tag }));
  return el('li', {}, button);
}

function tagBlock(o: ScoreOptions): HTMLElement {
  const rows = tagScores(o.board.tips, o.host.now);
  const head = el(
    'header',
    { className: 'score-section-head' },
    el('h2', { className: 'eyebrow', text: t('scoreByTag') }),
    el('span', { className: 'score-tag-key', 'aria-hidden': 'true' }, el('span', { className: 'score-tag-key-item' }, el('span', { className: 'tick is-filled' }), t('scoreTagDone')), el('span', { className: 'score-tag-key-item' }, el('span', { className: 'tick is-hollow' }), t('scoreTagOpen'))),
  );
  const body = rows.length ? el('ul', { className: 'score-tags', role: 'list', 'aria-label': t('scoreByTagSub') }, ...rows.map((r) => tagRow(r, o.go))) : el('p', { className: 'score-note', text: t('scoreTagsNone') });
  return el('section', { className: 'score-section score-bytag', 'aria-label': t('scoreByTag') }, head, el('p', { className: 'score-note', text: t('scoreByTagSub') }), body);
}

export function renderScore(o: ScoreOptions): HTMLElement[] {
  const tips = o.board.tips;
  if (!completions(tips).length && !oldestOverdue(tips, o.host.now)) {
    return [emptyState({ icon: 'score', title: t('scoreEmpty'), body: t('scoreEmptyBody'), action: { label: t('actionAddTask'), run: o.focusCapture } })];
  }
  return [
    el(
      'div',
      { className: 'score' },
      weekLine(o),
      el('div', { className: 'score-middle' }, renderScoreCalendar(o), el('div', { className: 'score-side' }, streakBlock(o), oldestBlock(o))),
      tagBlock(o),
    ),
  ];
}
