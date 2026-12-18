/** The Tags tab: every tag with its count of open tasks; a click opens the filtered list. */
import { countTasks, t } from '../lib/i18n';
import { tagCounts } from '../lib/views';
import type { BoardState } from '../types';
import { el } from './dom';
import { emptyState } from './empty';
import { icon } from './icons';

export function renderTags(state: BoardState, onTag: (tag: string) => void, focusCapture: () => void): HTMLElement {
  const tags = tagCounts(state);
  if (!tags.length) return emptyState({ icon: 'tag', title: t('emptyTags'), body: t('emptyTagsBody'), action: { label: t('actionAddTask'), run: focusCapture } });
  return el(
    'ul',
    { className: 'tag-grid', role: 'list' },
    ...tags.map(({ tag, count }) => {
      const button = el('button', { type: 'button', className: 'tag-card' }, icon('tag'), el('span', { className: 'tag-card-name', text: tag }), el('span', { className: 'tag-card-count num', text: countTasks(count) }));
      button.addEventListener('click', () => onTag(tag));
      return el('li', {}, button);
    }),
  );
}
