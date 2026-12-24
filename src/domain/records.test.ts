import { describe, expect, it } from 'vitest';
import { expForElapsedSeconds } from './records';

describe('中途收功的经验折算', () => {
  it('每 6 秒 1 点，不足 6 秒不计', () => {
    expect(expForElapsedSeconds(0)).toBe(0);
    expect(expForElapsedSeconds(5)).toBe(0);
    expect(expForElapsedSeconds(6)).toBe(1);
    expect(expForElapsedSeconds(11)).toBe(1);
    expect(expForElapsedSeconds(12)).toBe(2);
    expect(expForElapsedSeconds(17)).toBe(2);
    expect(expForElapsedSeconds(59)).toBe(9);
    expect(expForElapsedSeconds(60)).toBe(10);
    expect(expForElapsedSeconds(3600)).toBe(600);
  });

  it('小数秒向下取整，不会四舍五入多给', () => {
    expect(expForElapsedSeconds(11.9)).toBe(1);
    expect(expForElapsedSeconds(-3)).toBe(0);
  });
});
