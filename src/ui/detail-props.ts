/**
 * The property chips under the title: due (date popover), priority, stage,
 * pin and tags. Pickers apply at once. The panel patches these in place
 * (`morph`), so each chip carries a `data-key` and its listeners read the
 * task as it is now (`host.current()`), never the one it was built for.
 */
import { formatDateTime, t, type StringKey } from '../lib/i18n';
import { relativeDue } from '../lib/reldate';
import { parseNaive } from '../lib/time';
import { urgencyOfNaive } from '../lib/urgency';
import type { Language, Priority, Stage, Tip } from '../types';
import { el, isComposing } from './dom';
import { icon, type IconName } from './icons';
import { closeMenu, openBelow, showMenuAt } from './menu';
import { STAGE_LABEL } from './meta';
import { withKey, type ShortcutAction } from './shortcuts';

export interface PropsHost {
  /** The task shown now. */
  current: () => Tip;
  now: () => Date;
  lang: () => Language;
  datePicker: (tip: Tip, anchor: HTMLElement) => void;
  setPriority: (priority: Priority) => void;
  setStage: (stage: Stage) => void;
  setPinned: (pinned: boolean) => void;
  setTags: (tags: string[]) => void;
  /** Every tag in use, for suggestions. */
  knownTags: () => string[];
}

function prop(key: string, name: IconName, text: string, label: string, onClick: (button: HTMLButtonElement) => void, action?: ShortcutAction): HTMLButtonElement {
  const button = el('button', { type: 'button', className: 'prop', 'data-key': key, 'aria-label': `${label}: ${text}`, title: action ? withKey(label, action) : label }, icon(name), el('span', { text }));
  button.addEventListener('click', () => onClick(button));
  return button;
}

const PRIORITIES: readonly Priority[] = ['high', 'normal', 'low'];
const STAGES: readonly Stage[] = ['todo', 'doing', 'blocked'];

function dueProp(tip: Tip, host: PropsHost): HTMLElement {
  const text = relativeDue(tip, host.now(), host.lang()) ?? t('addDate');
  const button = prop('due', 'calendar', text, t('dueLabel'), (b) => host.datePicker(host.current(), b), 'date');
  const at = parseNaive(tip.due_at);
  if (at) button.title = `${formatDateTime(at, host.lang())} · ${withKey(t('editDate'), 'date')}`;
  else button.classList.add('prop-empty');
  button.dataset.urgency = urgencyOfNaive(tip.due_at, host.now());
  return button;
}

function tagEditor(anchor: HTMLElement, host: PropsHost): void {
  const input = el('input', { type: 'text', className: 'field', placeholder: t('newTag'), 'aria-label': t('addTag'), autocomplete: 'off' });
  const current = host.current().tags ?? [];
  const add = (tag: string): void => {
    const clean = tag.replace(/^[#＃]+/, '').trim();
    closeMenu();
    if (clean && !current.some((x) => x.toLowerCase() === clean.toLowerCase())) host.setTags([...current, clean]);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !isComposing(e)) add(input.value);
  });
  const suggestions = host
    .knownTags()
    .filter((tag) => !current.some((x) => x.toLowerCase() === tag.toLowerCase()))
    .slice(0, 8)
    .map((tag) => {
      const b = el('button', { type: 'button', className: 'tag tag-button', text: `#${tag}` });
      b.addEventListener('click', () => add(tag));
      return b;
    });
  openBelow(el('div', { className: 'popover tag-popover', role: 'dialog', 'aria-label': t('addTag') }, input, suggestions.length ? el('div', { className: 'tag-suggestions' }, ...suggestions) : null), anchor);
}

function tagChips(tip: Tip, host: PropsHost): HTMLElement[] {
  const tags = tip.tags ?? [];
  const chips = tags.map((tag) => {
    const remove = el('button', { type: 'button', className: 'chip-remove', 'aria-label': `${t('delete')} #${tag}`, title: `${t('delete')} #${tag}` }, icon('close'));
    remove.addEventListener('click', () => host.setTags((host.current().tags ?? []).filter((x) => x !== tag)));
    return el('span', { className: 'chip', 'data-key': `tag:${tag}` }, icon('tag'), el('span', { text: tag }), remove);
  });
  const add = el('button', { type: 'button', className: 'prop prop-empty', 'data-key': 'add-tag', 'aria-label': t('addTag'), title: t('addTag') }, icon('plus'), el('span', { text: t('addTag') }));
  add.addEventListener('click', () => tagEditor(add, host));
  return [...chips, add];
}

export function renderProps(tip: Tip, host: PropsHost): HTMLElement {
  const open = tip.status === 'open';
  const priority = prop('priority', 'flag', t(`prio_${tip.priority}` as StringKey), t('priority'), (b) =>
    showMenuAt(b, PRIORITIES.map((p) => ({ label: t(`prio_${p}` as StringKey), checked: host.current().priority === p, onSelect: () => host.setPriority(p) })), t('priority')),
  );
  priority.dataset.priority = tip.priority;
  const stage = open ? prop('stage', 'stage', t(STAGE_LABEL[tip.stage]), t('stage'), (b) => showMenuAt(b, STAGES.map((s) => ({ label: t(STAGE_LABEL[s]), checked: host.current().stage === s, onSelect: () => host.setStage(s) })), t('stage'))) : null;
  if (stage) stage.dataset.stage = tip.stage;
  const pin = open ? prop('pin', 'pin', tip.pinned ? t('pinned') : t('pin'), t('pin'), () => host.setPinned(!host.current().pinned), 'pin') : null;
  pin?.setAttribute('aria-pressed', String(!!tip.pinned));
  return el('div', { className: 'detail-props' }, dueProp(tip, host), priority, stage, pin, ...tagChips(tip, host));
}
