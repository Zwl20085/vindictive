/**
 * The capture bar, fixed under the list. Recognised parts of what is typed
 * show as chips that can be removed (a repeat in words, "Every weekday
 * 09:30"); the view may add a default (Today adds today, a day view that
 * day, a tag view its tag), shown as a chip too, unless the line already
 * sets it (a repeat sets the due date).
 * Enter adds the task and keeps focus for the next one.
 */
import { captureChips, removeChip, type CaptureChip, type ChipKind } from '../lib/capture-hint';
import { dueAtOf } from '../lib/edit';
import { kindLabel, locale, t, tf, type StringKey } from '../lib/i18n';
import { relativeDate } from '../lib/reldate';
import { repeatWords } from '../lib/repeat-words';
import { parseNaive } from '../lib/time';
import type { Kind } from '../types';
import { el, isComposing, mount } from './dom';
import { icon, type IconName } from './icons';
import { keysOf, withKey } from './shortcuts';

/** What the current view adds to a new task unless the chip is removed. */
export interface CaptureDefault {
  kind: ChipKind;
  /** Capture token appended to the text, e.g. `@today` or `#lab`. */
  token: string;
  /** Value as a chip would show it. */
  value: string;
}

const CHIP_ICON: Readonly<Record<ChipKind, IconName>> = { tag: 'tag', priority: 'flag', due: 'calendar', repeat: 'repeat', place: 'location', type: 'note' };

export function chipLabel(kind: ChipKind, value: string, now: Date): string {
  if (kind === 'tag') return `#${value}`;
  if (kind === 'priority') return t(`prio_${value}` as StringKey);
  if (kind === 'type') return kindLabel(value as Kind);
  if (kind === 'due') {
    const at = parseNaive(dueAtOf(value));
    return at ? relativeDate(at, now, locale(), /\d:\d{2}/.test(value)) : value;
  }
  if (kind === 'repeat') return repeatWords(value, locale()) ?? value;
  return value;
}

/** A view default for `kind` is already given by the line (a repeat sets the due date too). */
function lineSets(chips: readonly CaptureChip[], d: CaptureDefault): boolean {
  if (d.kind === 'tag') return chips.some((c) => c.kind === 'tag' && c.value.toLowerCase() === d.value.toLowerCase());
  return chips.some((c) => c.kind === d.kind || (d.kind === 'due' && c.kind === 'repeat'));
}

export class CaptureBar {
  readonly element: HTMLElement;
  readonly input = el('input', { type: 'text', className: 'capture-input', autocomplete: 'off', spellcheck: 'false' });
  private readonly chips = el('div', { className: 'capture-chips', 'aria-live': 'polite' });
  private readonly add = el('button', { type: 'submit', className: 'ctl ctl-primary capture-add' });
  private readonly hint = el('p', { className: 'capture-hint' });
  private defaults: CaptureDefault | undefined;
  /** The default chip was removed for the current text. */
  private defaultOff = false;
  private busy = false;

  constructor(private readonly onSubmit: (text: string) => Promise<boolean>) {
    const form = el('form', { className: 'capture-bar' }, el('span', { className: 'capture-plus' }, icon('plus', 20)), this.input, this.chips, this.add);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.submit();
    });
    this.input.addEventListener('input', () => {
      if (!this.input.value) this.defaultOff = false;
      this.renderChips();
    });
    this.input.addEventListener('keydown', (e) => {
      // Enter that confirms an IME word must not submit the form.
      if (e.key === 'Enter' && isComposing(e)) return e.preventDefault();
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (this.input.value) {
        this.input.value = '';
        this.renderChips();
      } else this.input.blur();
    });
    this.element = el('div', { className: 'capture' }, form, this.hint);
    this.relabel();
  }

  relabel(): void {
    this.input.placeholder = t('captureBarPlaceholder');
    this.input.setAttribute('aria-label', t('addTask'));
    this.input.title = withKey(t('addTask'), 'new');
    this.add.textContent = t('add');
    mount(this.hint, el('kbd', { text: keysOf('new') }), ` ${t('pressN')}`);
    this.renderChips();
  }

  setDefault(defaults: CaptureDefault | undefined): void {
    const same = defaults?.token === this.defaults?.token;
    this.defaults = defaults;
    if (!same) this.defaultOff = false;
    this.renderChips();
  }

  focus(): void {
    this.input.focus();
  }

  /** The text sent to the backend: what was typed plus the view's default, unless removed or overridden. */
  text(): string {
    const typed = this.input.value.trim();
    const d = this.activeDefault(captureChips(typed));
    return d ? `${typed} ${d.token}` : typed;
  }

  private activeDefault(chips: readonly CaptureChip[]): CaptureDefault | undefined {
    const d = this.defaults;
    if (!d || this.defaultOff) return undefined;
    return lineSets(chips, d) ? undefined : d;
  }

  private chip(c: Pick<CaptureChip, 'kind' | 'value'>, onRemove: () => void, isDefault = false): HTMLElement {
    const { kind, value } = c;
    const now = new Date();
    const label = chipLabel(kind, value, now);
    const remove = el('button', { type: 'button', className: 'chip-remove', 'aria-label': tf('removeChip', { label }), title: tf('removeChip', { label }) }, icon('close'));
    remove.addEventListener('click', () => {
      onRemove();
      this.input.focus();
    });
    const chip = el('span', { className: `chip${isDefault ? ' chip-default' : ''}`, title: label }, icon(CHIP_ICON[kind]), el('span', { text: label }), remove);
    chip.dataset.kind = kind;
    if (kind === 'priority') chip.dataset.priority = value;
    return chip;
  }

  /** The first due of a repeat typed without a date: its own chip, dashed and without a remove button (it goes with the repeat). */
  private firstChip(first: string): HTMLElement {
    const now = new Date();
    const label = chipLabel('due', first, now);
    const chip = el('span', { className: 'chip chip-derived', title: tf('repeatFirst', { when: label }) }, icon('calendar'), el('span', { text: label }));
    chip.dataset.kind = 'first';
    return chip;
  }

  private renderChips(): void {
    const chips = captureChips(this.input.value);
    const nodes = chips.flatMap((c) => {
      const chip = this.chip(c, () => {
        this.input.value = removeChip(this.input.value, c);
        this.renderChips();
      });
      return c.first ? [chip, this.firstChip(c.first)] : [chip];
    });
    const d = this.activeDefault(chips);
    if (d) nodes.push(this.chip(d, () => ((this.defaultOff = true), this.renderChips()), true));
    mount(this.chips, ...nodes);
    this.add.disabled = !this.input.value.trim() || this.busy;
  }

  private async submit(): Promise<void> {
    const text = this.text();
    if (!this.input.value.trim() || this.busy) return;
    this.busy = true;
    this.add.disabled = true;
    const ok = await this.onSubmit(text);
    this.busy = false;
    if (ok) {
      this.input.value = '';
      this.defaultOff = false;
    }
    this.renderChips();
    this.input.focus();
  }
}
