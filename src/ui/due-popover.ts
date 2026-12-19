/**
 * The due popover: Today, Tomorrow, This weekend, Next week, No date, then a
 * date and an optional time. Every choice applies at once and closes it.
 */
import { choiceDate, DUE_CHOICES, quickDue, timeOf, type DueChoice } from '../lib/due-choices';
import { dueOf } from '../lib/edit';
import { monthDay, t, weekday, type StringKey } from '../lib/i18n';
import type { Tip } from '../types';
import { el, isComposing } from './dom';
import { icon, type IconName } from './icons';
import { closeMenu, openBelow } from './menu';

const CHOICE: Readonly<Record<DueChoice, [StringKey, IconName]>> = {
  today: ['today', 'today'],
  tomorrow: ['tomorrow', 'sun'],
  weekend: ['thisWeekend', 'calendar'],
  nextweek: ['nextWeek', 'upcoming'],
  none: ['noDate', 'close'],
};

function choiceButton(choice: DueChoice, now: Date, onPick: () => void): HTMLButtonElement {
  const [label, name] = CHOICE[choice];
  const day = choiceDate(choice, now);
  const button = el(
    'button',
    { type: 'button', className: 'pop-choice', role: 'menuitem', tabindex: '-1' },
    icon(name),
    el('span', { className: 'pop-choice-label', text: t(label) }),
    day ? el('span', { className: 'pop-choice-hint num', text: `${weekday(day)} ${monthDay(day)}` }) : null,
  );
  button.addEventListener('click', onPick);
  return button;
}

/** Open the due popover for `tip` under `anchor`; `onSet` receives the new form due (`null` = no date). */
export function openDuePopover(tip: Tip, anchor: HTMLElement, now: Date, onSet: (due: string | null) => void): HTMLElement {
  const current = dueOf(tip);
  const apply = (due: string | null): void => {
    closeMenu();
    if (due !== current) onSet(due);
  };
  const choices = DUE_CHOICES.map((c) => choiceButton(c, now, () => apply(quickDue(c, now, current))));
  const date = el('input', { type: 'date', className: 'field num', value: current?.slice(0, 10) ?? '', 'aria-label': t('date') });
  const time = el('input', { type: 'time', className: 'field num', value: timeOf(current) ?? '', 'aria-label': t('time') });
  const fromFields = (): void => {
    if (!date.value) return;
    apply(time.value ? `${date.value} ${time.value}` : date.value);
  };
  date.addEventListener('change', fromFields);
  time.addEventListener('change', fromFields);
  for (const input of [date, time]) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !isComposing(e)) fromFields();
    });
  }
  const pop = el(
    'div',
    { className: 'popover due-popover', role: 'dialog', 'aria-label': t('editDate') },
    el('div', { className: 'pop-choices', role: 'menu' }, ...choices),
    el('div', { className: 'pop-fields' }, el('label', { className: 'pop-field' }, el('span', { text: t('date') }), date), el('label', { className: 'pop-field' }, el('span', { text: t('time') }), time)),
  );
  pop.addEventListener('keydown', (e) => {
    const items = choices as HTMLElement[];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0 || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  });
  return openBelow(pop, anchor);
}
