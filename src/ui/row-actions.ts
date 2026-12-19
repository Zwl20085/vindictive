/**
 * The task actions a row offers, shared by the hover strip, the right-click
 * menu and the keys, so every view has the same gestures (principle 9).
 */
import { choiceDate, dueString, timeOf } from '../lib/due-choices';
import { dueOf } from '../lib/edit';
import { t } from '../lib/i18n';
import { dayDiff } from '../lib/reldate';
import { minutesUntilTomorrowMorning, parseNaive } from '../lib/time';
import type { Language, Stage, Tip } from '../types';
import type { Controller } from './controller';
import type { MenuItem } from './menu';
import { reducedMotion } from './motion';
import { keysOf } from './shortcuts';

/** Length of the strike-and-fade before a completed row leaves (`--dur-complete`). */
export const COMPLETE_MS = 240;
const LATER_TODAY_MINUTES = 3 * 60;
const MORNING_HOUR = 9;

export interface RowHost {
  actions: Controller;
  now: Date;
  lang: Language;
  /** Task open in the detail panel. */
  selected?: string;
  /** Open the detail panel; `rename` focuses the title. */
  open: (id: string, rename?: boolean) => void;
  /** The due popover for `tip`, anchored at `anchor`. */
  datePicker: (tip: Tip, anchor: HTMLElement) => void;
  /** Rows can be dragged to reorder (Inbox, Pinned). */
  reorderable: boolean;
}

export function isOverdue(tip: Tip, now: Date): boolean {
  const at = parseNaive(tip.due_at);
  return tip.status === 'open' && !!at && dayDiff(at, now) < 0;
}

/** Minutes until 09:00 next Monday. */
export function minutesUntilNextWeek(now: Date): number {
  const monday = choiceDate('nextweek', now) as Date;
  monday.setHours(MORNING_HOUR, 0, 0, 0);
  return Math.max(1, Math.round((monday.getTime() - now.getTime()) / 60_000));
}

/** Done with the short strike-and-fade first (skipped under reduced motion). */
export function completeWithMotion(row: HTMLElement | null, tip: Tip, host: RowHost): void {
  if (tip.status === 'done') {
    void host.actions.reopen(tip.id);
    return;
  }
  if (!row || reducedMotion()) {
    void host.actions.done(tip.id);
    return;
  }
  // Already striking out: a second press in the same moment is the same Done.
  if (row.classList.contains('is-completing')) return;
  row.classList.add('is-completing');
  setTimeout(() => void host.actions.done(tip.id), COMPLETE_MS);
}

/** Overdue → tomorrow, keeping the time of day. */
export function moveToTomorrow(tip: Tip, host: RowHost): void {
  void host.actions.setDue(tip.id, dueString(choiceDate('tomorrow', host.now), timeOf(dueOf(tip))));
}

export function snoozeItems(tip: Tip, host: RowHost): MenuItem[] {
  const snooze = (minutes: number) => () => void host.actions.snooze(tip.id, minutes);
  return [
    { label: t('snoozeLater'), icon: 'clock', onSelect: snooze(LATER_TODAY_MINUTES) },
    { label: t('snoozeTomorrow'), icon: 'snooze', hint: keysOf('snooze'), onSelect: snooze(minutesUntilTomorrowMorning(host.now)) },
    { label: t('snoozeNextWeek'), icon: 'upcoming', onSelect: snooze(minutesUntilNextWeek(host.now)) },
  ];
}

const STAGES: readonly [Stage, 'stageTodo' | 'stageDoing' | 'stageBlocked'][] = [
  ['todo', 'stageTodo'],
  ['doing', 'stageDoing'],
  ['blocked', 'stageBlocked'],
];

export function stageItems(tip: Tip, host: RowHost): MenuItem[] {
  return STAGES.map(([stage, label]) => ({ label: t(label), checked: tip.stage === stage, onSelect: () => void host.actions.setStage(tip.id, stage) }));
}

/** The right-click menu: the hover strip's actions plus the rarer ones. */
export function rowMenuItems(tip: Tip, host: RowHost, anchor: HTMLElement): MenuItem[] {
  const open = tip.status === 'open';
  const items: MenuItem[] = [
    { label: t('open'), icon: 'arrowRight', hint: keysOf('open'), onSelect: () => host.open(tip.id) },
    { label: open ? t('markDone') : t('reopen'), icon: open ? 'completed' : 'undo', hint: keysOf('complete'), onSelect: () => completeWithMotion(anchor, tip, host) },
  ];
  if (open) {
    items.push(
      { label: tip.pinned ? t('unpin') : t('pin'), icon: 'pin', hint: keysOf('pin'), onSelect: () => void host.actions.pin(tip.id, !tip.pinned) },
      { label: t('editDate'), icon: 'calendar', hint: keysOf('date'), onSelect: () => host.datePicker(tip, anchor) },
    );
    if (isOverdue(tip, host.now)) items.push({ label: t('moveTomorrow'), icon: 'upcoming', onSelect: () => moveToTomorrow(tip, host) });
    items.push({ separator: true }, ...snoozeItems(tip, host), { separator: true }, ...stageItems(tip, host));
  }
  items.push(
    { separator: true },
    { label: t('openInEditor'), icon: 'external', onSelect: () => host.actions.editLocal(tip.id) },
    { label: t('showInFolder'), icon: 'folder', onSelect: () => host.actions.reveal(tip.id) },
    { separator: true },
    { label: t('delete'), icon: 'trash', hint: keysOf('delete'), danger: true, onSelect: () => void host.actions.remove(tip.id) },
  );
  return items;
}
