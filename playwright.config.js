import { defineConfig } from '@playwright/test'
const port = Number(process.env.PORT ?? 4173)
// SDAI_BASE_URL (или BASE_URL) задан — тесты идут по уже поднятому адресу (например, по стенду);
// не задан — Playwright сам поднимает приложение командой webServer.
const external = process.env.SDAI_BASE_URL ?? process.env.BASE_URL
export default defineConfig({
  testDir: './e2e',
  use: { baseURL: external ?? `http://127.0.0.1:${port}` },
  webServer: external ? undefined : {
    command: 'node src/server.js',
    env: { PORT: String(port) },
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: true,
  },
})
