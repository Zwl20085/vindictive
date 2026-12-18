/**
 * "More": the rarely used fields of a task (repeat, reminders, links,
 * figures, colour, type, place, highlight), edited in place and autosaved.
 */
import { splitLines, splitPhrases } from '../lib/edit';
import { kindLabel, t, type StringKey } from '../lib/i18n';
import type { Kind, Tip, TipEdit } from '../types';
import { el } from './dom';
import { icon } from './icons';

/** `immediate`: a picker (save now); otherwise text (save after a pause). */
export type PatchFn = (patch: Partial<TipEdit>, immediate: boolean) => void;

const KINDS: readonly Kind[] = ['task', 'deadline', 'event', 'reading', 'note'];
const REPEAT_SUGGESTIONS: readonly string[] = ['daily', 'weekdays', 'weekly on mon', 'monthly on 1', 'yearly on 03-15'];

type FieldName = 'repeat' | 'remind' | 'links' | 'images' | 'location' | 'highlight';

const TEXT_FIELDS: readonly { name: FieldName; label: StringKey; multiline?: boolean; hint?: StringKey }[] = [
  { name: 'repeat', label: 'repeat' },
  { name: 'remind', label: 'reminders', hint: 'remindersHint' },
  { name: 'location', label: 'location' },
  { name: 'links', label: 'links', multiline: true, hint: 'oneLine' },
  { name: 'images', label: 'figures', multiline: true, hint: 'oneLine' },
  { name: 'highlight', label: 'highlight' },
];

/** The text a field shows for `tip`. */
function valueOf(tip: Tip, name: FieldName): string {
  switch (name) {
    case 'repeat':
      return tip.repeat ?? '';
    case 'location':
      return tip.location ?? '';
    case 'remind':
      return (tip.remind ?? []).join(', ');
    case 'highlight':
      return (tip.highlight ?? []).join(', ');
    case 'links':
      return (tip.links ?? []).join('\n');
    case 'images':
      return (tip.images ?? []).join('\n');
  }
}

/** The form patch for a field's text. */
export function patchFor(name: FieldName, text: string): Partial<TipEdit> {
  switch (name) {
    case 'repeat':
      return { repeat: text.trim() || null };
    case 'location':
      return { location: text.trim() || null };
    case 'remind':
      return { remind: splitPhrases(text) };
    case 'highlight':
      return { highlight: splitPhrases(text) };
    case 'links':
      return { links: splitLines(text) };
    case 'images':
      return { images: splitLines(text) };
  }
}

function textField(tip: Tip, spec: (typeof TEXT_FIELDS)[number], onPatch: PatchFn): HTMLElement {
  const id = `more-${spec.name}`;
  const input = spec.multiline ? el('textarea', { className: 'field', rows: '2', id, spellcheck: 'false' }) : el('input', { type: 'text', className: 'field', id, spellcheck: 'false', autocomplete: 'off' });
  input.value = valueOf(tip, spec.name);
  input.dataset.field = spec.name;
  if (spec.name === 'repeat') input.setAttribute('list', 'repeat-suggestions');
  input.addEventListener('input', () => onPatch(patchFor(spec.name, input.value), false));
  input.addEventListener('change', () => onPatch(patchFor(spec.name, input.value), true));
  return el('div', { className: 'more-row' }, el('label', { className: 'more-label', for: id, text: t(spec.label) }), el('div', { className: 'more-control' }, input, spec.hint ? el('span', { className: 'more-hint', text: t(spec.hint) }) : null));
}

function typeField(tip: Tip, onPatch: PatchFn): HTMLElement {
  const select = el('select', { className: 'field', id: 'more-kind' });
  for (const kind of KINDS) select.append(el('option', { value: kind, selected: kind === tip.kind, text: kindLabel(kind) }));
  select.dataset.field = 'kind';
  select.addEventListener('change', () => onPatch({ kind: select.value as Kind }, true));
  return el('div', { className: 'more-row' }, el('label', { className: 'more-label', for: 'more-kind', text: t('type') }), el('div', { className: 'more-control' }, select));
}

function colourField(tip: Tip, onPatch: PatchFn): HTMLElement {
  const picker = el('input', { type: 'color', className: 'swatch', id: 'more-color', value: /^#[0-9a-f]{6}$/i.test(tip.color ?? '') ? (tip.color as string) : '#6aa0ec' });
  picker.dataset.field = 'color';
  const auto = el('button', { type: 'button', className: 'ctl ctl-outline', 'aria-pressed': String(!tip.color), text: t('autoColour') });
  picker.addEventListener('change', () => onPatch({ color: picker.value }, true));
  auto.addEventListener('click', () => onPatch({ color: null }, true));
  return el('div', { className: 'more-row' }, el('label', { className: 'more-label', for: 'more-color', text: t('colour') }), el('div', { className: 'more-control more-inline' }, picker, auto));
}

export function renderMore(tip: Tip, onPatch: PatchFn): HTMLDetailsElement {
  const list = el('datalist', { id: 'repeat-suggestions' }, ...REPEAT_SUGGESTIONS.map((r) => el('option', { value: r })));
  return el(
    'details',
    { className: 'more' },
    el('summary', { className: 'more-summary' }, icon('chevronRight'), t('more')),
    el('div', { className: 'more-body' }, typeField(tip, onPatch), ...TEXT_FIELDS.map((f) => textField(tip, f, onPatch)), colourField(tip, onPatch), list),
  );
}

/** Refresh the fields that do not have focus from a newer `tip`. */
export function updateMore(details: HTMLElement, tip: Tip): void {
  details.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-field]').forEach((field) => {
    if (field === document.activeElement) return;
    const name = field.dataset.field as FieldName | 'kind' | 'color';
    if (name === 'kind') field.value = tip.kind;
    else if (name === 'color') field.value = /^#[0-9a-f]{6}$/i.test(tip.color ?? '') ? (tip.color as string) : field.value;
    else field.value = valueOf(tip, name);
  });
  details.querySelector('.more-inline .ctl')?.setAttribute('aria-pressed', String(!tip.color));
}
