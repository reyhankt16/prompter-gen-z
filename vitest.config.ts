import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        url: 'https://localhost/'
      }
    },
    include: ['src/__tests__/**/*.test.ts']
  }
});
