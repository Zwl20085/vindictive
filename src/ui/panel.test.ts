import { describe, expect, it } from 'vitest';
import { Panel } from './panel';

const weather = { location: 'Tokyo', temperature_c: 23.4, high_c: 26.1, low_c: 15.7, humidity: 58, wind_kmh: 14, code: 2, is_day: true, fetched_at: '2026-12-18T10:00:00' };

describe('sidebar weather', () => {
  it('keeps the place and sky on the detail line and the day range beside the temperature, so nothing is cut off', () => {
    const panel = new Panel();
    panel.update({ visible: true, language: 'en', weather, weatherStatus: 'ok', tips: [] });
    const text = (selector: string): string => panel.element.querySelector(selector)?.textContent ?? '';
    expect(text('.panel-weather-detail')).toBe('Tokyo · Partly cloudy');
    expect(text('.panel-range')).toBe('H 26° L 16°');
    expect(panel.element.title).toContain('H 26° L 16°');
    panel.update({ visible: true, language: 'en', weather: undefined, weatherStatus: 'loading', tips: [] });
    expect(text('.panel-range')).toBe('');
  });
});
