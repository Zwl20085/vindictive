/**
 * Next up, as a countdown: a flat hairline panel whose left block is the time
 * left (or past) in big display numerals, filled with the urgency hue. Beside
 * it: the title, first line of notes, meta, and the next step (first unticked
 * checklist item, tickable in place) with checklist progress as ticks.
 */
import { checklistProgress, firstLine, nextStep } from '../lib/checklist';
import { countdown } from '../lib/countdown';
import { spanUnits, t, tf } from '../lib/i18n';
import { progressSegments } from '../lib/progress';
import { parseNaive } from '../lib/time';
import { toneOf, urgencyOfNaive } from '../lib/urgency';
import type { Language, Tip } from '../types';
import { el } from './dom';
import { icon } from './icons';
import { dueText, extraIcons, kindIcon, priorityText, stagePill, tagList } from './meta';
import { completeWithMotion, type RowHost } from './row-actions';
import { withKey } from './shortcuts';

const CARD_TAGS = 3;

/** Checklist progress in the tick grammar: one square per item, or a bar past eight. */
export function progressTicks(done: number, total: number): HTMLElement | null {
  const shape = progressSegments(done, total);
  if (shape.kind === 'none') return null;
  if (shape.kind === 'bar') {
    const bar = el('span', { className: 'progress-bar', 'aria-hidden': 'true' }, el('span', { className: 'progress-bar-fill' }));
    bar.style.setProperty('--ratio', String(shape.ratio));
    return bar;
  }
  return el('span', { className: 'progress-ticks', 'aria-hidden': 'true' }, ...shape.filled.map((on) => el('span', { className: `tick ${on ? 'is-filled' : 'is-hollow'}` })));
}

function countdownBlock(tip: Tip, now: Date, lang: Language): HTMLElement {
  const left = countdown(parseNaive(tip.due_at), now);
  const block = el('div', { className: 'countdown' });
  block.dataset.urgency = urgencyOfNaive(tip.due_at, now);
  if (!left) {
    block.append(el('span', { className: 'countdown-value display', text: '–' }), el('span', { className: 'countdown-word', text: t('noDate') }));
    return block;
  }
  block.append(
    el('span', { className: 'countdown-figure' }, el('span', { className: 'countdown-value display', text: String(left.value) }), el('span', { className: 'countdown-unit display', text: spanUnits(lang)[left.unit] })),
    el('span', { className: 'countdown-word', text: t(left.late ? 'cdLate' : 'cdLeft') }),
  );
  return block;
}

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
  const progress = total ? el('span', { className: 'nextup-progress' }, progressTicks(done, total), el('span', { className: 'num', text: tf('nComplete', { done, total }) })) : null;
  return el(
    'div',
    { className: 'nextup-step' },
    el('div', { className: 'nextup-step-main' }, el('span', { className: 'eyebrow', text: t('nextStep') }), body),
    el('div', { className: 'nextup-step-side' }, progress, more),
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
  const meta = el('div', { className: 'nextup-meta' }, priorityText(tip), dueText(tip, host.now, host.lang), stagePill(tip), kindIcon(tip), extraIcons(tip, host.lang), tagList(tip.tags, CARD_TAGS), tip.pinned ? el('span', { className: 'pinned-mark' }, icon('pin'), t('pinned')) : null);
  card.append(
    countdownBlock(tip, host.now, host.lang),
    el('div', { className: 'nextup-body' }, el('div', { className: 'nextup-top' }, ring, el('div', { className: 'nextup-head' }, title, note ? el('p', { className: 'nextup-note', text: note }) : null, meta)), stepBlock(tip, host)),
  );
  return el('section', { className: 'nextup', 'aria-label': t('nextUp') }, el('h2', { className: 'block-label eyebrow', text: t('nextUp') }), card);
}
