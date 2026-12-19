/**
 * Ten weeks of finished tasks for the browser mock, so the Score view has a
 * history to show: a steady weekday rhythm, quieter weekends, a few late
 * finishes and a few without a due date. Deterministic: the same `now` gives
 * the same tasks.
 */
import { toFrontmatterTime } from '../lib/time';
import type { Tip } from '../types';

/** Days of history before today. */
export const HISTORY_DAYS = 70;

/** Finishes per day, cycled; a prime length so weeks do not repeat exactly. */
const RHYTHM = [2, 1, 3, 0, 2, 4, 1, 2, 0, 3, 1, 2, 5] as const;
const TITLES = [
  ['Re-run the 12 kHz loss case', 'lab'],
  ['Review the slot-model mesh', 'fem'],
  ['Answer the sponsor about the test plan', 'sponsor'],
  ['Proofread section II of the TIE paper', 'paper'],
  ['Book the dyno for next week', 'lab'],
  ['Update the thermal network parameters', 'thesis'],
  ['File the travel reimbursement', 'admin'],
  ['Read the PWM-loss survey', 'reading'],
  ['整理绕组测试数据', 'lab'],
  ['Send the meeting notes to the group', 'group'],
  ['Fix the plotting script for Fig. 6', 'paper'],
] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');
const dateOnly = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** How a finish relates to its due: on time (due that day or later), late (due days before), or no due. */
function dueFor(done: Date, n: number): Pick<Tip, 'due' | 'due_at'> {
  if (n % 6 === 5) return {};
  const offset = n % 13 === 4 ? -2 : n % 4;
  const due = new Date(done.getFullYear(), done.getMonth(), done.getDate() + offset);
  return { due: dateOnly(due), due_at: `${dateOnly(due)}T23:59:00` };
}

function finished(n: number, done: Date): Tip {
  const [title, tag] = TITLES[n % TITLES.length] as readonly [string, string];
  const created = new Date(done.getFullYear(), done.getMonth(), done.getDate() - 3 - (n % 5), 9, 0);
  return {
    id: `history-${n}`,
    path: `history-${n}.md`,
    title,
    kind: 'task',
    priority: 'normal',
    status: 'done',
    stage: 'todo',
    remind_at: [],
    body: '',
    tags: [tag],
    created: toFrontmatterTime(created),
    done_at: toFrontmatterTime(done),
    ...dueFor(done, n),
  };
}

/** Finished tasks from `HISTORY_DAYS` days ago up to yesterday. */
export function historyTips(now: Date): Tip[] {
  const tips: Tip[] = [];
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const count = weekend ? Math.min(1, RHYTHM[back % RHYTHM.length] as number) : (RHYTHM[back % RHYTHM.length] as number);
    for (let i = 0; i < count; i += 1) tips.push(finished(tips.length, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9 + i * 2, 30)));
  }
  return tips;
}
