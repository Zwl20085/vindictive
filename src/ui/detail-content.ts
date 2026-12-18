/** Read-only parts of the detail panel: rendered notes with a live checklist, figures, links, paper block, warnings. */
import { checklistItems } from '../lib/checklist';
import { highlightNode } from '../lib/highlight';
import { t } from '../lib/i18n';
import { isRelativeSrc, renderMarkdown, resolveImages, type ImageResolver } from '../lib/markdown';
import type { Tip } from '../types';
import { el } from './dom';
import { icon } from './icons';
import { showLightbox } from './lightbox';

/**
 * Links in rendered Markdown never navigate the webview: http(s) links go to
 * the system browser, anything else is ignored. Middle-click likewise.
 */
export function interceptLinks(node: HTMLElement, onOpenLink: (url: string) => void): void {
  const handle = (event: MouseEvent): void => {
    if (event.type === 'auxclick' && event.button !== 1) return;
    const anchor = (event.target as Element | null)?.closest?.('a[href]');
    if (!anchor || !node.contains(anchor)) return;
    event.preventDefault();
    event.stopPropagation();
    const href = anchor.getAttribute('href')?.trim() ?? '';
    if (/^https?:\/\//i.test(href)) onOpenLink(href);
  };
  node.addEventListener('click', handle);
  node.addEventListener('auxclick', handle);
}

/**
 * Make the rendered task-list boxes clickable, but only when they line up one
 * to one with the items the backend counts, so a click never ticks the wrong line.
 */
export function wireChecklist(node: HTMLElement, markdown: string, onCheck: (n: number, done: boolean) => void): void {
  const boxes = Array.from(node.querySelectorAll<HTMLInputElement>('li > input[type="checkbox"]'));
  const items = checklistItems(markdown);
  if (boxes.length === 0 || boxes.length !== items.length || boxes.some((box, i) => box.checked !== items[i])) return;
  boxes.forEach((box, i) => {
    box.disabled = false;
    box.classList.add('check');
    box.addEventListener('click', (event) => event.stopPropagation());
    box.addEventListener('change', () => {
      box.disabled = true;
      onCheck(i + 1, box.checked);
    });
  });
}

function figureName(src: string): string {
  return (src.split(/[\\/]/).pop() ?? src).replace(/\?.*$/, '');
}

/** Rendered notes; checkboxes tick the file, images open the viewer. */
export function renderNotes(tip: Tip, words: readonly string[], resolve: ImageResolver, onCheck: (n: number, done: boolean) => void, onOpenLink: (url: string) => void): HTMLElement {
  const node = el('div', { className: 'markdown' });
  node.innerHTML = renderMarkdown(tip.body);
  wireChecklist(node, tip.body, onCheck);
  highlightNode(node, { words, auto: true });
  interceptLinks(node, onOpenLink);
  void resolveImages(node, resolve);
  node.querySelectorAll('img').forEach((img) => {
    img.decoding = 'async';
    img.setAttribute('loading', 'lazy');
    img.addEventListener('click', (event) => {
      event.stopPropagation();
      if (img.src) showLightbox(img.src, img.alt || figureName(img.getAttribute('data-original-src') ?? img.src));
    });
  });
  return node;
}

function block(title: string, ...children: (Node | null)[]): HTMLElement {
  return el('section', { className: 'detail-block' }, el('h3', { className: 'eyebrow', text: title }), ...children);
}

export function warningsBlock(tip: Tip): HTMLElement | null {
  const warnings = (tip.warnings ?? []).filter((w) => w.trim());
  if (!warnings.length) return null;
  const node = block(t('warningsHeading'), el('ul', { className: 'detail-warnings' }, ...warnings.map((w) => el('li', { text: w }))));
  node.setAttribute('role', 'note');
  return node;
}

export function paperBlock(tip: Tip, onOpenLink: (url: string) => void): HTMLElement | null {
  const paper = tip.paper;
  const ref = tip.arxiv ? `arXiv:${tip.arxiv}` : tip.doi ? `doi:${tip.doi}` : undefined;
  if (!paper && !ref) return null;
  const url = paper?.url ?? (tip.arxiv ? `https://arxiv.org/abs/${tip.arxiv}` : tip.doi ? `https://doi.org/${tip.doi}` : undefined);
  const link = el('button', { className: 'link', type: 'button' }, icon('external'), ref ?? 'paper');
  if (url) link.addEventListener('click', () => onOpenLink(url));
  const meta = paper ? [paper.authors.join(', '), paper.venue, paper.year].filter(Boolean).join(' · ') : t('paperNotFetched');
  return el('section', { className: 'detail-paper' }, paper ? el('p', { className: 'detail-paper-title', text: paper.title }) : null, el('p', { className: 'detail-paper-meta', text: meta }), link);
}

export function figuresBlock(tip: Tip, resolve: ImageResolver): HTMLElement | null {
  const sources = (tip.images ?? []).map((s) => s.trim()).filter(Boolean);
  if (!sources.length) return null;
  const items = sources.map((src) => {
    const name = figureName(src);
    const img = el('img', { className: 'figure-img', alt: name, draggable: 'false', decoding: 'async', loading: 'lazy' });
    const button = el('button', { className: 'figure', type: 'button', title: name }, img, el('span', { className: 'figure-caption', text: name }));
    (isRelativeSrc(src) ? resolve(src) : Promise.resolve(src))
      .then((url) => {
        img.src = url;
        button.addEventListener('click', () => showLightbox(url, name));
      })
      .catch((error: unknown) => {
        button.classList.add('figure-error');
        button.title = `${name}: ${error instanceof Error ? error.message : String(error)}`;
      });
    return el('li', {}, button);
  });
  return block(t('figures'), el('ul', { className: 'figures' }, ...items));
}

export function linksBlock(tip: Tip, onOpenLink: (url: string) => void): HTMLElement | null {
  if (!tip.links?.length) return null;
  const items = tip.links.map((url) => {
    const button = el('button', { className: 'link', type: 'button', title: url }, icon('external'), url.replace(/^https?:\/\//, ''));
    button.addEventListener('click', () => onOpenLink(url));
    return el('li', {}, button);
  });
  return block(t('links'), el('ul', { className: 'links' }, ...items));
}
