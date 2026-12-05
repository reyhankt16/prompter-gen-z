import { describe, expect, it, vi } from 'vitest';
import {
  TeleprompterScroller,
  computeSpeedPxPerSec,
  remapOffsetOnResize
} from '../scroller';

describe('scroller', () => {
  it('scales pixel velocity monotonically with speed level and font size', () => {
    const slow = computeSpeedPxPerSec(1, 40);
    const fast = computeSpeedPxPerSec(10, 40);
    const largeFont = computeSpeedPxPerSec(5, 80);
    const smallFont = computeSpeedPxPerSec(5, 40);

    expect(fast).toBeGreaterThan(slow);
    expect(largeFont).toBeCloseTo(smallFont * 2, 5);
  });

  it('preserves reading progress ratio across resize', () => {
    expect(remapOffsetOnResize(250, 500, 1000)).toBe(500);
    expect(remapOffsetOnResize(100, 500, 0)).toBe(0);
    expect(remapOffsetOnResize(999, 500, 300)).toBe(300);
  });

  it('advances smoothly by delta time and stops at end of script', () => {
    const onOffsetChange = vi.fn();
    const onReachEnd = vi.fn();

    const scroller = new TeleprompterScroller({ onOffsetChange, onReachEnd });
    scroller.setConfig(5, 40);
    scroller.setMaxOffset(100);
    scroller.play();

    scroller.advance(50);
    expect(scroller.getOffset()).toBeGreaterThan(0);
    expect(scroller.isPlaying()).toBe(true);
    expect(onReachEnd).not.toHaveBeenCalled();

    // Advance enough steps to hit maxOffset.
    for (let i = 0; i < 40; i++) {
      scroller.advance(100);
    }

    expect(scroller.getOffset()).toBe(100);
    expect(scroller.isPlaying()).toBe(false);
    expect(onReachEnd).toHaveBeenCalledTimes(1);
  });

  it('clamps single frame delta time to prevent tab-switch jumps', () => {
    const scroller = new TeleprompterScroller({
      onOffsetChange: vi.fn(),
      onReachEnd: vi.fn()
    });
    scroller.setConfig(4, 40);
    scroller.setMaxOffset(5000);
    scroller.play();

    scroller.advance(10000);
    const afterClamped = scroller.getOffset();

    scroller.reset();
    scroller.play();
    scroller.advance(100);
    expect(afterClamped).toBeCloseTo(scroller.getOffset(), 5);
  });
});
