/**
 * The clock, date and weather block at the top of the sidebar, with Clawd
 * reacting to the tasks. Owns one element and updates it in place, so the
 * clock can tick without re-rendering anything else.
 */
import type { Language, Tip, Weather } from '../types';
import { formatPanelDate, t } from '../lib/i18n';
import type { ClawdMood } from '../lib/mood';
import { formatClock } from '../lib/time';
import { formatTemperature, weatherLook } from '../lib/weather';
import { Clawd } from './clawd';
import { el, mount } from './dom';
import { icon, type IconName } from './icons';

export type WeatherStatus = 'off' | 'loading' | 'ok' | 'error';

export interface PanelData {
  visible: boolean;
  language: Language;
  weather?: Weather;
  weatherStatus: WeatherStatus;
  /** Every task, for Clawd's mood; `undefined` before the first load. */
  tips?: readonly Tip[];
}

export const CLOCK_TICK_MS = 1000;

/** Our icon for a WMO weather code. */
export function weatherIcon(code: number, isDay: boolean): IconName {
  if (code <= 1) return isDay ? 'sun' : 'moon';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  if (code >= 51) return 'rain';
  return 'cloud';
}

export class Panel {
  readonly element: HTMLElement;
  private readonly hm = el('span', { className: 'panel-hm num' });
  private readonly date = el('span', { className: 'panel-date' });
  private readonly glyph = el('span', { className: 'panel-glyph', 'aria-hidden': 'true' });
  private readonly temp = el('span', { className: 'panel-temp num' });
  private readonly range = el('span', { className: 'panel-range num' });
  private readonly detail = el('span', { className: 'panel-weather-detail' });
  private readonly clawd = new Clawd();
  private language: Language = 'en';
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.element = el(
      'section',
      { className: 'panel', 'aria-label': t('panelLabel') },
      el('div', { className: 'panel-time' }, this.hm, this.date),
      this.clawd.element,
      el('div', { className: 'panel-weather' }, el('span', { className: 'panel-now' }, this.range, this.glyph, this.temp), this.detail),
    );
    this.tick();
  }

  /** Start the clock. Idempotent. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), CLOCK_TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private tick(now = new Date()): void {
    const hm = formatClock(now);
    if (this.hm.textContent !== hm) this.hm.textContent = hm;
    const date = formatPanelDate(now, this.language);
    if (this.date.textContent !== date) this.date.textContent = date;
    this.clawd.update(now);
  }

  /** Hold Clawd in one mood (dev screenshots); `undefined` releases him. */
  forceClawd(mood: ClawdMood | undefined): void {
    this.clawd.force(mood);
  }

  update(data: PanelData): void {
    this.language = data.language;
    this.element.setAttribute('aria-label', t('panelLabel', data.language));
    this.element.hidden = !data.visible;
    this.element.dataset.weather = data.weatherStatus;
    this.tick();
    this.clawd.setTips(data.tips, new Date());
    const w = data.weather;
    if (data.weatherStatus === 'ok' && w) {
      const look = weatherLook(w.code, w.is_day);
      mount(this.glyph, icon(weatherIcon(w.code, w.is_day), 20));
      this.temp.textContent = formatTemperature(w.temperature_c);
      // The day's range sits beside the temperature; the detail line keeps place and sky, short enough not to be cut.
      const range = w.high_c !== undefined && w.low_c !== undefined ? `${t('high')} ${formatTemperature(w.high_c)} ${t('low')} ${formatTemperature(w.low_c)}` : '';
      this.range.textContent = range;
      this.detail.textContent = `${w.location} · ${look[data.language]}`;
      this.element.title = `${w.location}: ${look[data.language]}, ${formatTemperature(w.temperature_c)}${range ? ` (${range})` : ''}`;
      return;
    }
    mount(this.glyph);
    this.temp.textContent = '';
    this.range.textContent = '';
    this.detail.textContent = data.weatherStatus === 'loading' ? t('weatherLoading') : data.weatherStatus === 'error' ? t('weatherUnavailable') : t('weatherOff');
    this.element.title = this.detail.textContent;
  }
}
