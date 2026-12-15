import { describe, expect, it } from 'vitest';
import {
  distanceToRect,
  extractChannelIdFromHref,
  extractVideoIdFromHref,
  isPointInRect,
} from '../src/content/dom-helpers';

describe('dom-helpers', () => {
  it('extracts video IDs from watch and shorts URLs', () => {
    expect(extractVideoIdFromHref('/watch?v=70QWf607Aig&pp=ygUEEg%3D%3D')).toBe('70QWf607Aig');
    expect(extractVideoIdFromHref('https://www.youtube.com/shorts/abcDEF12345?feature=share')).toBe(
      'abcDEF12345',
    );
    expect(extractVideoIdFromHref('/@xQcOW')).toBeUndefined();
    expect(extractVideoIdFromHref(null)).toBeUndefined();
  });

  it('extracts channel IDs and handles from YouTube URLs', () => {
    expect(extractChannelIdFromHref('/@xQcOW')).toBe('@xQcOW');
    expect(extractChannelIdFromHref('/@xQcOW/videos')).toBe('@xQcOW');
    expect(extractChannelIdFromHref('/@%C3%94ngK%C3%ADnhTV')).toBe('@ÔngKínhTV');
    expect(extractChannelIdFromHref('/channel/UC1234567890abcdef')).toBe('UC1234567890abcdef');
    expect(extractChannelIdFromHref('/c/MyCustomSlug/featured')).toBe('/c/MyCustomSlug');
    expect(extractChannelIdFromHref('/user/LegacyUser')).toBe('/user/LegacyUser');
    expect(extractChannelIdFromHref('/watch?v=70QWf607Aig')).toBeUndefined();
  });

  it('evaluates rect hit testing and distances accurately', () => {
    const rect = { left: 100, top: 200, right: 400, bottom: 450, width: 300, height: 250 };
    expect(isPointInRect(250, 300, rect)).toBe(true);
    expect(isPointInRect(90, 200, rect, 0)).toBe(false);
    expect(isPointInRect(90, 200, rect, 14)).toBe(true);
    expect(isPointInRect(80, 200, rect, 14)).toBe(false);

    const zeroRect = { left: 100, top: 200, right: 100, bottom: 200, width: 0, height: 0 };
    expect(isPointInRect(100, 200, zeroRect, 14)).toBe(false);

    expect(distanceToRect(250, 300, rect)).toBe(0);
    expect(distanceToRect(97, 196, rect)).toBe(5);
  });
});
