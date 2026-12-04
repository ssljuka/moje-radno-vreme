import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// E2E: samo WebKit (najbliže Safariju na iOS-u), ekran 375 px (REQ-15)
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'webkit-iphone',
      // 'iPhone SE' je 1. generacija (320 px); 3. generacija ima 375×667
      use: { ...devices['iPhone SE (3rd gen)'], browserName: 'webkit' },
    },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory src`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: !process.env.CI,
  },
});
