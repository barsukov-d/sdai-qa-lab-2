import { defineConfig } from 'vitest/config'
// Набор «с наследством»: основной набор плюс давно падающий тест, который никто не чинит.
export default defineConfig({ test: { include: ['test/**/*.test.js'] } })
