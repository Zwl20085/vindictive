/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const page = (name: string): string => fileURLToPath(new URL(name, import.meta.url));

const DEV_PORT = 1420;
// Pure logic in src/lib must stay well covered. The DOM layer in src/ui is
// mostly exercised by hand in the running app, so its floor is a ratchet set
// about five points below the measured value (91% lines in 0.8.0): raise it
// as ui tests are added, never lower it.
const LIB_LINES_THRESHOLD = 80;
const UI_LINES_THRESHOLD = 86;
// The app-shell tests in src/ui drive the whole DOM through jsdom; the
// slowest takes about 2.3 s on an idle 16-thread Windows machine. With
// coverage on and every file in parallel, a busy machine (a cargo build next
// to it) pushed them past vitest's 5 s default. 15 s keeps a real hang
// failing while leaving room for that load.
const TEST_TIMEOUT_MS = 15_000;

export default defineConfig({
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  server: {
    port: DEV_PORT,
    strictPort: true,
    // Cargo output and agent worktrees under the repo churn constantly and crash the watcher on Windows.
    watch: { ignored: ['**/src-tauri/**', '**/.claude/**'] },
  },
  build: {
    outDir: 'dist',
    target: 'es2021',
    rollupOptions: {
      input: {
        main: page('index.html'),
        capture: page('capture.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    testTimeout: TEST_TIMEOUT_MS,
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts', 'src/ui/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      thresholds: {
        'src/lib/**/*.ts': { lines: LIB_LINES_THRESHOLD },
        'src/ui/**/*.ts': { lines: UI_LINES_THRESHOLD },
      },
    },
  },
});
