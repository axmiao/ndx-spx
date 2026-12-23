import { defineConfig } from 'windicss/helpers'

export default defineConfig({
  theme: {
    extend: {
      colors: {
        navy: {
          bg: 'rgba(var(--surface-rgb), 1)',
          card: 'rgba(var(--card-rgb), 1)'
        },
        gold: 'rgba(var(--ink-rgb), 1)'
      }
    }
  }
})