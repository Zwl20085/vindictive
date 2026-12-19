/**
 * Sample tasks for the browser mock: enough that every view has content
 * (overdue, today, several upcoming days, no date, pinned, done on different
 * days, checklists, long and Chinese titles, many tags, each stage).
 * `?empty=1` on the dev URL starts with none (first-run and empty states).
 */
import type { Settings, Tip } from '../types';
import { toFrontmatterTime } from '../lib/time';
import { seedCount, seedTips } from './seed';
import { historyTips } from './sample-history';

/** `?lang=zh&theme=light&density=compact&notice=1&empty=1` pick the mock's settings, for screenshots. */
const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

export const SAMPLE_SETTINGS: Settings = {
  folder: 'C:\\Users\\you\\OneDrive\\Vindictive',
  hotkey: 'Ctrl+Shift+Space',
  board_hotkey: 'Ctrl+Alt+Shift+Space',
  dock: 'right',
  always_on_top: false,
  always_on_bottom: false,
  autostart: false,
  notify_new_tips: true,
  theme: query.get('theme') === 'light' ? 'light' : 'dark',
  columns: 4,
  language: query.get('lang') === 'zh' ? 'zh' : 'en',
  weather_location: query.get('weather') ?? 'Tokyo',
  show_panel: query.get('panel') !== '0',
  editor_command: 'code',
  fit_height: false,
  window_opacity: 100,
  auto_update_check: true,
  highlight_words: ['Reviewer 2', 'ORCID'],
  window_mode: 'app',
  window_notice: query.get('notice') === '1',
  density: query.get('density') === 'compact' ? 'compact' : 'comfortable',
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Day `offset` from today, at `time` (`HH:MM`) or as a bare date (end of day). */
function due(now: Date, offset: number, time?: string): Pick<Tip, 'due' | 'due_at'> {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return time ? { due: `${date} ${time}`, due_at: `${date}T${time}:00` } : { due: date, due_at: `${date}T23:59:00` };
}

function doneAt(now: Date, daysAgo: number, hour: number): string {
  return toFrontmatterTime(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, 15));
}

function task(id: string, title: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}

function openTasks(now: Date): Tip[] {
  return [
    task('reply-reviewer-2', 'Reply to Reviewer 2 about the thermal model', { priority: 'high', ...due(now, -1, '17:00'), tags: ['tie', 'revision'], body: 'Be polite. Attach the updated Fig. 4.\n\n- [x] Re-run the 12 kHz case\n- [ ] Update Fig. 4\n- [ ] Draft the reply' }),
    task('venue-catering', 'Confirm catering with the workshop venue', { ...due(now, -3), tags: ['workshop'], location: 'Main hall' }),
    task('iemdc-abstract', 'Submit the IEMDC 2027 abstract', { kind: 'deadline', priority: 'high', ...due(now, 0, '18:00'), remind: ['-2h'], remind_at: [], pinned: true, stage: 'doing', tags: ['iemdc', 'paper'], highlight: ['EDAS', '250 words'], links: ['https://www.iemdc.org/'], body: 'Submit through the **EDAS** portal.\n\n## Checklist\n\n- [x] 250 words\n- [x] Pick the session\n- [ ] Compare with the 12-slot baseline\n- [ ] Ask co-authors for ORCID' }),
    task('dyno-coolant', 'Check dyno coolant level before the 8 kW run', { priority: 'high', ...due(now, 0, '14:30'), location: 'Lab 302, bench 4', tags: ['lab'], body: 'Top up with the 50/50 glycol mix. Log the level in the bench notebook.' }),
    task('group-meeting', 'Group meeting', { kind: 'event', ...due(now, 0, '16:00'), repeat: 'weekly on mon at 16:00', location: 'Room 4.12', tags: ['group'], body: 'Bring the loss-map slides.' }),
    task('tie-revision', 'Upload TIE revision and response letter', { kind: 'deadline', ...due(now, 1, '10:00'), stage: 'blocked', tags: ['tie', 'revision'], highlight: ['12 kHz'], images: ['figures/coil-thermal.png', 'figures/ac-loss-sweep.svg'], links: ['https://mc.manuscriptcentral.com/tie'], body: 'Waiting for the co-author sign-off. Reviewer 2 wants the thermal model validated at 12 kHz.' }),
    task('thermocouples', 'Order 10 type-K thermocouples', { priority: 'low', ...due(now, 2), links: ['https://www.omega.com/'], tags: ['lab', 'purchase'], body: '1 mm sheath, 2 m leads.' }),
    task('winding-derivation', '推导六层扁线绕组的绕组系数', { kind: 'note', ...due(now, 3), tags: ['theory', '理论'], body: '- [ ] 重新推导 q = 2 的槽星形图\n- [ ] 与有限元结果交叉验证' }),
    task('monthly-update', 'Send the monthly project update to the sponsor', { ...due(now, 5, '09:30'), repeat: 'monthly on 1', tags: ['sponsor'] }),
    task('thesis-chapter', 'Rewrite chapter 3 of the thesis so the loss model, the thermal network and the test bench results read as one argument instead of three separate studies', { kind: 'deadline', ...due(now, 9), stage: 'doing', tags: ['thesis', 'writing', 'loss-model', 'thermal', 'bench'] }),
    task('visa-renewal', '续签签证材料准备', { kind: 'deadline', priority: 'high', ...due(now, 20), tags: ['admin'], body: '- [ ] 在读证明\n- [ ] 银行流水\n- [ ] 照片' }),
    task('hairpin-paper', 'Read the hairpin AC-loss paper', { kind: 'reading', arxiv: '2401.12345', paper: { title: 'AC Loss Modelling of Hairpin Windings at High Switching Frequency', authors: ['A. Example', 'B. Author'], year: 2024, venue: 'arXiv', url: 'https://arxiv.org/abs/2401.12345' }, tags: ['reading'], body: 'Check whether their proximity-effect factor matches ours in section IV.' }),
    task('lab-induction', 'Book the lab safety induction for the new student', { pinned: true, tags: ['lab', 'admin'] }),
    task('scope-probes', 'Find the spare oscilloscope probes', { priority: 'low' }),
    task('ideas-rotor', '转子冷却的新思路', { kind: 'note', tags: ['ideas'], body: '空心轴 + 油冷？先查文献。' }),
  ];
}

function doneTasks(now: Date): Tip[] {
  return [
    task('calibrate-scope', 'Calibrate the oscilloscope probes', { status: 'done', done_at: doneAt(now, 0, 9), body: 'Done with the 1 kHz reference.' }),
    task('poster-print', 'Print the conference poster', { status: 'done', done_at: doneAt(now, 1, 15), tags: ['iemdc'] }),
    task('budget-sheet', '提交第三季度经费表', { status: 'done', stage: 'doing', done_at: doneAt(now, 3, 11), tags: ['admin'] }),
    task('mesh-study', 'Mesh convergence study for the slot model', { status: 'done', done_at: doneAt(now, 10, 18), tags: ['fem'] }),
  ];
}

/** Realistic researcher sample data for browser development. */
export function sampleTips(now: Date): Tip[] {
  if (query.get('empty') === '1') return [];
  // Dev only (`?seed=1000`), for profiling; the production bundle drops this branch and seed.ts.
  const seeded = import.meta.env.DEV && typeof location !== 'undefined' ? seedCount(location.search) : undefined;
  const base = [...openTasks(now), ...doneTasks(now), ...historyTips(now)];
  return seeded ? [...base, ...seedTips(seeded, now)] : base;
}
