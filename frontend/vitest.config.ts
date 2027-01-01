import { playwright } from '@vitest/browser-playwright'
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      projects: [
        { extends: true, test: { name: 'unit', include: ['src/**/*.test.ts'], exclude: ['src/**/*.browser.test.ts'], environment: 'node' } },
        {
          // A real browser, because the code under test relies on Web Locks, IndexedDB and <dialog>.
          extends: true,
          publicDir: 'src/test/public', // MSW's service worker, which must not end up in the build
          test: {
            name: 'browser',
            include: ['src/**/*.browser.test.{ts,tsx}'],
            exclude: [],
            setupFiles: ['src/test/setup.ts'],
            browser: {
              enabled: true,
              headless: true,
              screenshotFailures: false,
              provider: playwright(),
              instances: [{ browser: 'chromium' }],
            },
          },
        },
      ],
    },
  }),
)
