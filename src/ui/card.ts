/**
 * The board card: the task row's parts stacked for a narrow column. Tickbox,
 * title on up to two lines, one meta line (priority, due, steps, extras) and
 * the tags, with the same click, right-click, drag and keys as a row.
 */
import type { Tip } from '../types';
import { el } from './dom';
import { checklistText, dueText, extraIcons, kindIcon, priorityText, tagList } from './meta';
import type { RowHost } from './row-actions';
import { taskTickbox, wireTaskGestures } from './task-item';

/** Tags a card shows before the rest collapse to "+n". */
export const CARD_TAGS = 2;

export function renderCard(tip: Tip, host: RowHost): HTMLElement {
  const card = el('li', { className: 'task-card', tabindex: '0', 'aria-label': tip.title });
  wireTaskGestures(card, tip, host);
  const meta = [priorityText(tip), dueText(tip, host.now, host.lang), checklistText(tip), kindIcon(tip), extraIcons(tip, host.lang)].filter((n): n is HTMLElement => !!n);
  const tags = tagList(tip.tags, CARD_TAGS);
  card.append(
    taskTickbox(tip, host, card),
    el(
      'div',
      { className: 'card-main' },
      el('span', { className: 'card-title', text: tip.title, title: tip.title }),
      meta.length ? el('div', { className: 'card-meta' }, ...meta) : null,
      tags ? el('div', { className: 'card-tags' }, tags) : null,
    ),
  );
  return card;
}

