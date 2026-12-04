import { defineConfig } from 'vitest/config';

// Unit testovi: samo čista logika (src/core, src/storage), bez browsera
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
  },
});
