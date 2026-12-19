import { describe, expect, it } from 'vitest';
import { resetMock } from '../mock/backend';
import { $, bootApp, installAppHarness, press } from '../test/app-harness';

installAppHarness();

describe('Enter and Space on controls inside rows and the detail panel', () => {
  it('Enter on a button in a row is left to the button: the row does not open', async () => {
    resetMock();
    const app = await bootApp('#today');
    const pin = $<HTMLButtonElement>('.list .row .row-strip .strip-btn');
    pin.focus();
    const enter = press('Enter', {}, pin);
    expect(enter.defaultPrevented).toBe(false);
    expect(app.store.get().selected).toBeUndefined();
    const space = press(' ', {}, pin);
    expect(space.defaultPrevented).toBe(false);
  });

  it('Enter on the row itself still opens it', async () => {
    resetMock();
    const app = await bootApp('#today');
    const row = $<HTMLElement>('.list .row');
    row.focus();
    expect(press('Enter', {}, row).defaultPrevented).toBe(true);
    expect(app.store.get().selected).toBe(row.dataset.id);
  });

  it('Enter on a detail-panel button, link or summary is not swallowed by the open shortcut', async () => {
    resetMock();
    await bootApp('#today&task=iemdc-abstract');
    for (const selector of ['.detail-head .ctl', '.detail .prop[data-priority]', '.detail .links .link', '.detail .more-summary']) {
      const node = $<HTMLElement>(selector);
      node.focus();
      expect(press('Enter', {}, node).defaultPrevented, selector).toBe(false);
    }
  });
});
