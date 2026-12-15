import { describe, expect, it } from 'vitest';
import { compileConfig, shouldBlockComment, shouldBlockVideo } from '../src/shared/filter-engine';
import { DEFAULT_CONFIG, type YBlockConfig } from '../src/shared/types';

function makeConfig(overrides: Partial<YBlockConfig> = {}): YBlockConfig {
  return {
    ...DEFAULT_CONFIG,
    ...overrides,
    filterRules: {
      ...DEFAULT_CONFIG.filterRules,
      ...(overrides.filterRules ?? {}),
    },
    ui: {
      ...DEFAULT_CONFIG.ui,
      ...(overrides.ui ?? {}),
    },
    hoverShortcut: {
      ...DEFAULT_CONFIG.hoverShortcut,
      ...(overrides.hoverShortcut ?? {}),
    },
  };
}

describe('filter-engine', () => {
  it('blocks videos by videoId, channelId, @handle, and channelName', () => {
    const filter = compileConfig(
      makeConfig({
        filterRules: {
          ...DEFAULT_CONFIG.filterRules,
          videoIds: ['vid123'],
          channelIds: ['UCabc', '@SpamHandle'],
          channelNames: ['Bad Channel'],
        },
      }),
    );

    expect(shouldBlockVideo(filter, { videoId: 'vid123' })).toBe(true);
    expect(shouldBlockVideo(filter, { channelId: 'UCabc' })).toBe(true);
    expect(shouldBlockVideo(filter, { channelId: '@spamhandle' })).toBe(true);
    expect(shouldBlockVideo(filter, { channelName: 'bad channel' })).toBe(true);
    expect(shouldBlockVideo(filter, { videoId: 'ok999', channelName: 'Good Channel' })).toBe(false);
  });

  it('supports regex rules without global-flag statefulness bugs', () => {
    const filter = compileConfig(
      makeConfig({
        filterRules: {
          ...DEFAULT_CONFIG.filterRules,
          titles: ['/clickbait/gi'],
        },
      }),
    );

    expect(shouldBlockVideo(filter, { title: 'Total Clickbait!' })).toBe(true);
    expect(shouldBlockVideo(filter, { title: 'Another Clickbait Video' })).toBe(true);
    expect(shouldBlockVideo(filter, { title: 'Normal Title' })).toBe(false);
  });

  it('blocks Shorts, Movies, Mixes, and watched videos based on UI toggles', () => {
    const filter = compileConfig(
      makeConfig({
        ui: {
          ...DEFAULT_CONFIG.ui,
          hideShorts: true,
          hideMovies: true,
          hideMixes: true,
          hideWatched: true,
          watchedThreshold: 85,
        },
      }),
    );

    expect(shouldBlockVideo(filter, { isShort: true })).toBe(true);
    expect(shouldBlockVideo(filter, { isMovie: true })).toBe(true);
    expect(shouldBlockVideo(filter, { isMix: true })).toBe(true);
    expect(shouldBlockVideo(filter, { percentWatched: 90 })).toBe(true);
    expect(shouldBlockVideo(filter, { percentWatched: 50 })).toBe(false);
  });

  it('blocks comments by author name, channel ID, or keyword', () => {
    const filter = compileConfig(
      makeConfig({
        filterRules: {
          ...DEFAULT_CONFIG.filterRules,
          channelIds: ['UCbot'],
          commentUsers: ['CryptoBot'],
          commentKeywords: ['/free\\s+money/i'],
        },
      }),
    );

    expect(shouldBlockComment(filter, { authorChannelId: 'UCbot' })).toBe(true);
    expect(shouldBlockComment(filter, { authorName: 'cryptobot' })).toBe(true);
    expect(shouldBlockComment(filter, { text: 'Click for FREE MONEY now' })).toBe(true);
    expect(shouldBlockComment(filter, { authorName: 'RealUser', text: 'Great video!' })).toBe(false);
  });

  it('does not block anything when disabled', () => {
    const filter = compileConfig(
      makeConfig({
        enabled: false,
        filterRules: {
          ...DEFAULT_CONFIG.filterRules,
          videoIds: ['vid123'],
        },
        ui: {
          ...DEFAULT_CONFIG.ui,
          hideShorts: true,
        },
      }),
    );

    expect(shouldBlockVideo(filter, { videoId: 'vid123', isShort: true })).toBe(false);
  });
});
