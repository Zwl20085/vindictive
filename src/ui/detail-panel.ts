/**
 * The right-hand detail panel: every field is edited in place and saves
 * itself (text after a pause, pickers at once). Board updates patch the panel
 * in place: the head is built once, the property chips are morphed, notes and
 * the content blocks are rebuilt only when what they show changed, and More
 * stays mounted for as long as the task is open. So typing is never
 * interrupted and focus survives pickers and board updates.
 */
import { Autosave } from '../lib/autosave';
import { wordsFor } from '../lib/highlight';
import { t, tf } from '../lib/i18n';
import { relativePhrase } from '../lib/reldate';
import { formatDateTime, locale } from '../lib/i18n';
import { parseNaive } from '../lib/time';
import { toneOf } from '../lib/urgency';
import type { Settings, Tip, TipEdit } from '../types';
import type { Controller } from './controller';
import { figuresBlock, linksBlock, paperBlock, renderNotes, warningsBlock } from './detail-content';
import { renderMore, updateMore } from './detail-more';
import { renderProps } from './detail-props';
import { afterLayout, el, morph, mount } from './dom';
import { icon } from './icons';
import type { VersionedResolver } from './images';
import { showMenuAt } from './menu';
import { completeWithMotion, rowMenuItems, type RowHost } from './row-actions';
import { withKey } from './shortcuts';

/** Pause after the last keystroke before text is saved. */
export const TEXT_SAVE_MS = 600;

export interface DetailHost {
  actions: Controller;
  rowHost: () => RowHost;
  settings: () => Settings;
  knownTags: () => string[];
  resolveImage: VersionedResolver;
  close: () => void;
}

export class DetailPanel {
  readonly element = el('aside', { className: 'detail', role: 'complementary', tabindex: '-1' });
  private tip: Tip | undefined;
  private readonly title = el('textarea', { className: 'detail-title', rows: '1', spellcheck: 'false' });
  private readonly notes = el('div', { className: 'detail-notes' });
  private readonly props = el('div', { className: 'detail-props-slot' });
  private readonly blocks = el('div', { className: 'detail-blocks' });
  private readonly head = el('div', { className: 'detail-head' });
  private readonly headBox = el('button', { type: 'button', className: 'tickbox', role: 'checkbox' }, icon('check'));
  private readonly headLabel = el('span', { className: 'detail-label' });
  private readonly headMore = el('button', { type: 'button', className: 'ctl', 'aria-haspopup': 'menu' }, icon('more'));
  private readonly headClose = el('button', { type: 'button', className: 'ctl' }, icon('close'));
  private readonly content = el('div', { className: 'detail-content' });
  private readonly moreSlot = el('div', { className: 'detail-more-slot' });
  private readonly foot = el('p', { className: 'detail-foot' });
  private more: HTMLDetailsElement | undefined;
  private editingNotes = false;
  /** What the notes view and the content blocks were last built from; unchanged means no rebuild. */
  private shownNotes = '';
  private shownContent = '';
  /** One saver per task shown, so a save still pending for the previous task goes to that task. */
  private autosave = this.saverFor('');

  constructor(private readonly host: DetailHost) {
    this.title.addEventListener('input', () => {
      this.fitTitle();
      this.autosave.push({ title: this.title.value.replace(/\s*\n\s*/g, ' ') });
    });
    this.title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.title.blur();
      } else if (e.key === 'Escape' && this.tip && this.title.value !== this.tip.title) {
        e.stopPropagation();
        this.autosave.cancel();
        this.title.value = this.tip.title;
        this.title.blur();
      }
    });
    this.title.addEventListener('blur', () => void this.autosave.flush());
    this.wireHead();
    this.blocks.append(this.content, this.moreSlot);
    const scroll = el('div', { className: 'detail-scroll' }, this.title, this.props, this.notes, this.blocks, this.foot);
    this.element.append(this.head, scroll);
  }

  get id(): string | undefined {
    return this.tip?.id;
  }

  /** Show `tip` (a different one is a fresh open; the same one refreshes in place). */
  show(tip: Tip): void {
    if (this.tip?.id !== tip.id) {
      void this.autosave.flush();
      this.autosave = this.saverFor(tip.id);
      this.editingNotes = false;
      this.tip = tip;
      this.title.value = tip.title;
      this.more = renderMore(tip, (patch, immediate) => this.patch(patch, immediate));
      mount(this.moreSlot, this.more);
      mount(this.props);
      this.shownNotes = this.shownContent = '';
      this.renderAll(tip, true);
      return;
    }
    this.tip = tip;
    this.renderAll(tip, false);
  }

  /** Save anything pending (closing, switching tasks). */
  flush(): Promise<void> {
    return this.autosave.flush();
  }

  focusTitle(): void {
    this.title.focus();
    this.title.select();
  }

  private saverFor(id: string): Autosave<Partial<TipEdit>> {
    return new Autosave<Partial<TipEdit>>({
      delay: TEXT_SAVE_MS,
      merge: (a, b) => ({ ...a, ...b }),
      save: async (patch) => {
        if (id) await this.host.actions.edit(id, patch);
      },
    });
  }

  private patch(patch: Partial<TipEdit>, immediate: boolean): void {
    this.autosave.push(patch);
    if (immediate) void this.autosave.flush();
  }

  private renderAll(tip: Tip, fresh: boolean): void {
    this.element.setAttribute('aria-label', `${t('details')}: ${tip.title}`);
    this.element.dataset.id = tip.id;
    if (document.activeElement !== this.title && !this.autosave.pending && this.title.value !== tip.title) this.title.value = tip.title;
    this.title.setAttribute('aria-label', t('titleLabel'));
    this.renderHead(tip);
    const props = renderProps(tip, this.propsHost());
    if (this.props.firstElementChild) morph(this.props.firstElementChild, props);
    else mount(this.props, props);
    if (!this.editingNotes) this.renderNotesView(tip);
    this.renderContent(tip);
    if (!fresh && this.more) updateMore(this.more, tip);
    const created = parseNaive(tip.created?.replace(' ', 'T'));
    this.foot.textContent = created ? tf('created', { when: relativePhrase(created, new Date(), locale(), false) }) : '';
    this.foot.title = created ? formatDateTime(created) : '';
    afterLayout(() => this.fitTitle());
  }

  /** Warnings, paper, figures and links: rebuilt only when one of them changed (not on every new stamp). */
  private renderContent(tip: Tip): void {
    const key = JSON.stringify([locale(), tip.warnings, tip.paper, tip.arxiv, tip.doi, tip.images, tip.links]);
    if (key === this.shownContent) return;
    this.shownContent = key;
    const resolve = (src: string): Promise<string> => this.host.resolveImage(src, tip.sha);
    const onOpenLink = (url: string): void => this.host.actions.openLink(url);
    mount(this.content, warningsBlock(tip), paperBlock(tip, onOpenLink), figuresBlock(tip, resolve), linksBlock(tip, onOpenLink));
  }

  private wireHead(): void {
    this.headBox.addEventListener('click', () => this.tip && completeWithMotion(null, this.tip, this.host.rowHost()));
    this.headMore.addEventListener('click', () => {
      if (!this.tip) return;
      const items = rowMenuItems(this.tip, this.host.rowHost(), this.headMore).filter((item) => !('label' in item) || item.label !== t('open'));
      showMenuAt(this.headMore, items, t('moreActions'));
    });
    this.headClose.addEventListener('click', () => this.host.close());
    this.head.append(this.headBox, this.headLabel, this.headMore, this.headClose);
  }

  /** The head's buttons are the same nodes for the panel's whole life; only their state and words change. */
  private renderHead(tip: Tip): void {
    const done = tip.status === 'done';
    const label = done ? t('reopen') : t('markDone');
    Object.entries({ 'aria-checked': String(done), 'aria-label': label, title: withKey(label, 'complete') }).forEach(([k, v]) => this.headBox.setAttribute(k, v));
    this.headBox.dataset.tone = toneOf(tip, this.host.rowHost().now);
    this.headLabel.textContent = done ? t('viewCompleted') : t('details');
    Object.entries({ 'aria-label': t('moreActions'), title: t('moreActions') }).forEach(([k, v]) => this.headMore.setAttribute(k, v));
    Object.entries({ 'aria-label': t('close'), title: withKey(t('close'), 'back') }).forEach(([k, v]) => this.headClose.setAttribute(k, v));
  }

  private propsHost() {
    const id = (): string => this.tip?.id ?? '';
    const host = this.host.rowHost();
    return {
      current: () => this.tip as Tip,
      now: () => host.now,
      lang: () => host.lang,
      datePicker: host.datePicker,
      setPriority: (priority: Tip['priority']) => this.patch({ priority }, true),
      setStage: (stage: Tip['stage']) => void this.host.actions.setStage(id(), stage),
      setPinned: (pinned: boolean) => void this.host.actions.pin(id(), pinned),
      setTags: (tags: string[]) => this.patch({ tags }, true),
      knownTags: this.host.knownTags,
    };
  }

  private renderNotesView(tip: Tip): void {
    const words = wordsFor(tip.highlight, this.host.settings().highlight_words);
    const key = JSON.stringify([locale(), tip.body, words]);
    if (key === this.shownNotes) return;
    this.shownNotes = key;
    const hadFocus = this.notes.contains(document.activeElement);
    const resolve = (src: string): Promise<string> => this.host.resolveImage(src, tip.sha);
    const view = tip.body.trim()
      ? renderNotes(tip, words, resolve, (n, done) => void this.host.actions.check(tip.id, n, done), (url) => this.host.actions.openLink(url))
      : el('p', { className: 'notes-empty', text: t('addNotes') });
    const box = el('div', { className: 'notes-view', role: 'button', tabindex: '0', 'aria-label': t('notes'), title: t('notes') }, view);
    const edit = (): void => this.editNotes();
    box.addEventListener('click', (e) => {
      if ((e.target as Element).closest('input, a, img, button')) return;
      edit();
    });
    box.addEventListener('keydown', (e) => {
      if (e.target === box && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        edit();
      }
    });
    mount(this.notes, el('h3', { className: 'eyebrow', text: t('notes') }), box);
    if (hadFocus) box.focus();
  }

  private editNotes(): void {
    if (!this.tip) return;
    this.editingNotes = true;
    const area = el('textarea', { className: 'notes-edit field', spellcheck: 'false', 'aria-label': t('notes'), placeholder: t('addNotes') });
    area.value = this.tip.body;
    const fit = (): void => {
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight + 2}px`;
    };
    area.addEventListener('input', () => {
      fit();
      this.autosave.push({ body: area.value });
    });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        area.blur();
      }
    });
    area.addEventListener('blur', () => {
      this.editingNotes = false;
      void this.autosave.flush();
      this.shownNotes = '';
      if (this.tip) this.renderNotesView({ ...this.tip, body: area.value });
    });
    mount(this.notes, el('h3', { className: 'eyebrow', text: t('notes') }), area);
    area.focus();
    afterLayout(fit);
  }

  private fitTitle(): void {
    this.title.style.height = 'auto';
    this.title.style.height = `${this.title.scrollHeight}px`;
  }
}
