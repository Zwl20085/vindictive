/**
 * Dev only: `?seed=1000` on the dev URL fills the mock with that many
 * generated tasks, for profiling. Only reached behind `import.meta.env.DEV`,
 * so the production bundle drops it.
 */
import type { Kind, Priority, Stage, Tip } from '../types';
import { toFrontmatterTime } from '../lib/time';

export const SEED_MAX = 5000;
const KINDS: readonly Kind[] = ['task', 'task', 'task', 'deadline', 'event', 'note', 'reading'];
const PRIORITIES: readonly Priority[] = ['normal', 'normal', 'normal', 'high', 'low'];
const STAGES: readonly Stage[] = ['todo', 'todo', 'todo', 'doing', 'blocked'];
const TAGS = ['lab', 'paper', 'admin', 'thesis', 'reading', 'group', '理论', 'purchase'];
const WORDS = ['Check', 'Draft', 'Review', 'Order', 'Plan', 'Send', 'Fix', '整理', 'Read', 'Book'];
const THINGS = ['the loss map', 'coolant level', 'the abstract', 'probe cables', 'slides', '实验数据', 'the budget', 'Fig. 4', 'the rotor model'];

const pad2 = (n: number): string => String(n).padStart(2, '0');

function dueFields(now: Date, offset: number, hour: number | undefined): Pick<Tip, 'due' | 'due_at'> {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  if (hour === undefined) return { due: date, due_at: `${date}T23:59:00` };
  const time = `${pad2(hour)}:00`;
  return { due: `${date} ${time}`, due_at: `${date}T${time}:00` };
}

/** Task `i` of a seeded set: a fixed pattern, so the same day gives the same tasks. */
function seedTip(i: number, now: Date): Tip {
  const id = `seed-${String(i).padStart(4, '0')}`;
  const dated = i % 5 !== 0;
  const offset = (i % 41) - 8;
  const done = i % 9 === 0;
  const base: Tip = {
    id,
    path: `${id}.md`,
    title: `${WORDS[i % WORDS.length]} ${THINGS[i % THINGS.length]} #${i}`,
    kind: KINDS[i % KINDS.length] as Kind,
    priority: PRIORITIES[i % PRIORITIES.length] as Priority,
    status: done ? 'done' : 'open',
    stage: STAGES[i % STAGES.length] as Stage,
    remind_at: [],
    body: i % 4 === 0 ? `Notes for ${i}.\n\n- [x] first\n- [ ] second\n- [ ] third` : '',
    tags: [TAGS[i % TAGS.length] as string, ...(i % 3 === 0 ? [TAGS[(i + 3) % TAGS.length] as string] : [])],
    ...(dated ? dueFields(now, offset, i % 2 ? 9 + (i % 9) : undefined) : {}),
    ...(i % 17 === 0 ? { pinned: true } : {}),
  };
  if (!done) return base;
  return { ...base, done_at: toFrontmatterTime(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (i % 12), 9 + (i % 8), 15)) };
}

export function seedTips(count: number, now: Date): Tip[] {
  return Array.from({ length: count }, (_, i) => seedTip(i + 1, now));
}

/** `?seed=N` from a query string, or undefined when absent or not a positive number. */
export function seedCount(search: string): number | undefined {
  const n = Number(new URLSearchParams(search).get('seed'));
  if (!Number.isInteger(n) || n <= 0) return undefined;
  return Math.min(n, SEED_MAX);
}
