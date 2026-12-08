import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { configDefaults } from 'vitest/config'

// https://vite.dev/config/
const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1]

export default defineConfig({
  base: process.env.GITHUB_ACTIONS && repoName ? `/${repoName}/` : '/',
  plugins: [react()],
  server: {
    port: 3000,
  },
  test: {
    exclude: [...configDefaults.exclude, "tests/f033-visual-test.spec.ts"],
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    css: true,
  },
})
