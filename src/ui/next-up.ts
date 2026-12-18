/**
 * The Next-up card on top of a list: what to do now, its first line of notes,
 * the meta, and the next step (first unticked checklist item) tickable in place.
 */
import { checklistProgress, firstLine, nextStep } from '../lib/checklist';
import { t, tf } from '../lib/i18n';
import { toneOf } from '../lib/urgency';
import type { Tip } from '../types';
import { el } from './dom';
import { icon } from './icons';
import { dueText, extraIcons, kindIcon, priorityText, stagePill, tagList } from './meta';
import { completeWithMotion, type RowHost } from './row-actions';
import { withKey } from './shortcuts';

const CARD_TAGS = 3;

function stepBlock(tip: Tip, host: RowHost): HTMLElement {
  const step = nextStep(tip.body);
  const { done, total } = checklistProgress(tip.body);
  const more = el('button', { type: 'button', className: 'ctl nextup-more' }, t('moreDetails'), icon('chevronRight'));
  more.addEventListener('click', () => host.open(tip.id));
  let body: HTMLElement;
  if (step) {
    const box = el('input', { type: 'checkbox', className: 'check' });
    box.addEventListener('change', () => {
      box.disabled = true;
      void host.actions.check(tip.id, step.n, true);
    });
    body = el('label', { className: 'nextup-step-item' }, box, el('span', { text: step.text }));
  } else {
    body = el('p', { className: 'nextup-step-empty', text: t('noNextStep') });
  }
  return el(
    'div',
    { className: 'nextup-step' },
    el('div', { className: 'nextup-step-main' }, el('span', { className: 'eyebrow', text: t('nextStep') }), body),
    el('div', { className: 'nextup-step-side' }, total ? el('span', { className: 'num nextup-progress', text: tf('nComplete', { done, total }) }) : null, more),
  );
}

export function renderNextUp(tip: Tip, host: RowHost): HTMLElement {
  const tone = toneOf(tip, host.now);
  const card = el('article', { className: 'nextup-card', 'aria-label': tip.title });
  card.dataset.tone = tone;
  card.dataset.id = tip.id;
  const ring = el('button', { type: 'button', className: 'ring ring-lg', role: 'checkbox', 'aria-checked': 'false', 'aria-label': t('markDone'), title: withKey(t('markDone'), 'complete') }, icon('check', 20));
  ring.dataset.tone = tone;
  ring.addEventListener('click', () => completeWithMotion(card, tip, host));
  const title = el('button', { type: 'button', className: 'nextup-title', text: tip.title, title: tip.title });
  title.addEventListener('click', () => host.open(tip.id));
  const note = firstLine(tip.body);
  card.append(
    el(
      'div',
      { className: 'nextup-top' },
      ring,
      el(
        'div',
        { className: 'nextup-head' },
        title,
        note ? el('p', { className: 'nextup-note', text: note }) : null,
        el('div', { className: 'nextup-meta' }, priorityText(tip), dueText(tip, host.now, host.lang), stagePill(tip), kindIcon(tip), extraIcons(tip, host.lang), tagList(tip.tags, CARD_TAGS), tip.pinned ? el('span', { className: 'pinned-mark' }, icon('pin'), t('pinned')) : null),
      ),
    ),
    stepBlock(tip, host),
  );
  return el('section', { className: 'nextup', 'aria-label': t('nextUp') }, el('h2', { className: 'block-label', text: t('nextUp') }), card);
}
