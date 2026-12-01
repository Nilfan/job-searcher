import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Tests import renderer modules, which use the renderer path aliases.
export default defineConfig({
  resolve: {
    alias: {
      '@contract': resolve('src/shared'),
      '@': resolve('src/renderer/src')
    }
  }
})
