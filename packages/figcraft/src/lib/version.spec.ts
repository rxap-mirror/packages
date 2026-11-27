import { CONFIG_VERSION } from './version';

describe('CONFIG_VERSION', () => {
  it('is a positive integer', () => {
    expect(Number.isInteger(CONFIG_VERSION)).toBe(true);
    expect(CONFIG_VERSION).toBeGreaterThan(0);
  });
});
