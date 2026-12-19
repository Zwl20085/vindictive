/**
 * Test helper (not shipped): `vi.waitFor` with a generous timeout. Its 1 s
 * default is the last source of flaky failures under coverage on a busy
 * machine; every app-level wait goes through here instead.
 */
import { vi } from 'vitest';

/** How long an app-level wait may take before it fails (well under the 15 s test timeout). */
export const WAIT_MS = 8_000;
const INTERVAL_MS = 20;

export function waitFor<T>(check: () => T | Promise<T>): Promise<T> {
  return vi.waitFor(check, { timeout: WAIT_MS, interval: INTERVAL_MS });
}
