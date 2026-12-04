// Smoke test: Vitest radi i ES moduli iz src/core se učitavaju
import { describe, it, expect } from 'vitest';
import { APP_NAME } from '../../src/core/app.js';

describe('smoke', () => {
  it('učitava modul iz src/core', () => {
    expect(APP_NAME).toBe('Moje radno vreme');
  });
});
