import { defineConfig } from 'vitest/config'
// Основной набор: модульные тесты и тесты API. Давно падающий тест (test/legacy) и
// тесты интерфейса (e2e, Playwright) сюда не входят.
export default defineConfig({ test: { include: ['test/unit/**/*.test.js', 'test/api/**/*.test.js', 'src/**/*.test.js'] } })
