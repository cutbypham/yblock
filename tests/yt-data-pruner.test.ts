import { describe, expect, it } from 'vitest';
import { pruneYouTubeData } from '../src/content/yt-data-pruner';
import { compileConfig } from '../src/shared/filter-engine';
import { DEFAULT_CONFIG } from '../src/shared/types';

describe('yt-data-pruner', () => {
  it('prunes blocked richItemRenderer videos, Shorts shelves, and comments in-place', () => {
    const filter = compileConfig({
      ...DEFAULT_CONFIG,
      filterRules: {
        ...DEFAULT_CONFIG.filterRules,
        channelIds: ['UCblocked'],
        commentKeywords: ['spamlink'],
      },
      ui: {
        ...DEFAULT_CONFIG.ui,
        hideShorts: true,
      },
    });

    const data = {
      contents: [
        {
          richItemRenderer: {
            content: {
              videoRenderer: {
                videoId: 'v1',
                title: { runs: [{ text: 'Blocked Video' }] },
                ownerText: {
                  runs: [
                    {
                      text: 'Blocked Channel',
                      navigationEndpoint: { browseEndpoint: { browseId: 'UCblocked' } },
                    },
                  ],
                },
              },
            },
          },
        },
        {
          richItemRenderer: {
            content: {
              videoRenderer: {
                videoId: 'v2',
                title: { runs: [{ text: 'Allowed Video' }] },
                ownerText: {
                  runs: [
                    {
                      text: 'Good Channel',
                      navigationEndpoint: { browseEndpoint: { browseId: 'UCgood' } },
                    },
                  ],
                },
              },
            },
          },
        },
        {
          reelShelfRenderer: {
            items: [{ reelItemRenderer: { videoId: 's1' } }],
          },
        },
      ],
      frameworkUpdates: {
        entityBatchUpdate: {
          mutations: [
            {
              payload: {
                commentEntityPayload: {
                  author: { displayName: 'Bot', channelId: 'UCother' },
                  properties: { content: { content: 'Visit spamlink dot com' } },
                },
              },
            },
            {
              payload: {
                commentEntityPayload: {
                  author: { displayName: 'Human', channelId: 'UChuman' },
                  properties: { content: { content: 'Nice tutorial!' } },
                },
              },
            },
          ],
        },
      },
    };

    const removed = pruneYouTubeData(data, filter);
    expect(removed).toBe(3);
    expect(data.contents).toHaveLength(1);
    expect(data.contents[0]?.richItemRenderer?.content.videoRenderer.videoId).toBe('v2');
    expect(data.frameworkUpdates.entityBatchUpdate.mutations).toHaveLength(1);
    expect(
      data.frameworkUpdates.entityBatchUpdate.mutations[0]?.payload.commentEntityPayload.author
        .displayName,
    ).toBe('Human');
  });

  it('prunes videos by @handle canonicalBaseUrl and lockupViewModel channel metadata', () => {
    const filter = compileConfig({
      ...DEFAULT_CONFIG,
      filterRules: {
        ...DEFAULT_CONFIG.filterRules,
        channelIds: ['@xQcOW', 'UClockupBlocked'],
      },
    });

    const data = {
      contents: [
        {
          richItemRenderer: {
            content: {
              videoRenderer: {
                videoId: 'v_xqc',
                title: { runs: [{ text: 'Stream Clip' }] },
                ownerText: {
                  runs: [
                    {
                      text: 'xQc',
                      navigationEndpoint: {
                        browseEndpoint: {
                          browseId: 'UCmDTrq0nNgVnQxJ5h1h2g1Q',
                          canonicalBaseUrl: '/@xQcOW',
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        },
        {
          richItemRenderer: {
            content: {
              lockupViewModel: {
                contentId: 'v_lockup_blocked',
                contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                metadata: {
                  lockupMetadataViewModel: {
                    title: { content: 'Blocked Lockup Video' },
                    image: {
                      decoratedAvatarViewModel: {
                        rendererContext: {
                          commandContext: {
                            onTap: {
                              innertubeCommand: {
                                browseEndpoint: {
                                  browseId: 'UClockupBlocked',
                                  canonicalBaseUrl: '/@LockupBlocked',
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        {
          richItemRenderer: {
            content: {
              lockupViewModel: {
                contentId: 'v_lockup_ok',
                contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                metadata: {
                  lockupMetadataViewModel: {
                    title: { content: 'Allowed Lockup Video' },
                    metadata: {
                      contentMetadataViewModel: {
                        metadataRows: [
                          {
                            metadataParts: [
                              {
                                text: {
                                  content: 'Good Creator',
                                  commandRuns: [
                                    {
                                      onTap: {
                                        innertubeCommand: {
                                          browseEndpoint: {
                                            browseId: 'UCgoodLockup',
                                            canonicalBaseUrl: '/@GoodCreator',
                                          },
                                        },
                                      },
                                    },
                                  ],
                                },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ],
    };

    const removed = pruneYouTubeData(data, filter);
    expect(removed).toBe(2);
    expect(data.contents).toHaveLength(1);
    expect(data.contents[0]?.richItemRenderer?.content.lockupViewModel?.contentId).toBe(
      'v_lockup_ok',
    );
  });

  it('prunes blocked channelRenderer cards from search results', () => {
    const filter = compileConfig({
      ...DEFAULT_CONFIG,
      filterRules: {
        ...DEFAULT_CONFIG.filterRules,
        channelIds: ['@HasanAbi'],
      },
    });

    const data = {
      contents: [
        {
          channelRenderer: {
            channelId: 'UCVFYikepF-avelvuIaQ_lHA',
            title: { simpleText: 'HasanAbi' },
            navigationEndpoint: {
              browseEndpoint: {
                browseId: 'UCVFYikepF-avelvuIaQ_lHA',
                canonicalBaseUrl: '/@HasanAbi',
              },
            },
          },
        },
        {
          channelRenderer: {
            channelId: 'UCgoodChannel',
            title: { simpleText: 'Good Channel' },
            navigationEndpoint: {
              browseEndpoint: {
                browseId: 'UCgoodChannel',
                canonicalBaseUrl: '/@GoodChannel',
              },
            },
          },
        },
      ],
    };

    const removed = pruneYouTubeData(data, filter);
    expect(removed).toBe(1);
    expect(data.contents).toHaveLength(1);
    expect(data.contents[0]?.channelRenderer?.title.simpleText).toBe('Good Channel');
  });

  it('prunes videos on a blocked channel /videos page where cards omit ownerText', () => {
    const filter = compileConfig({
      ...DEFAULT_CONFIG,
      filterRules: {
        ...DEFAULT_CONFIG.filterRules,
        channelIds: ['@HasanAbi'],
      },
    });

    const data = {
      metadata: {
        channelMetadataRenderer: {
          externalId: 'UCVFYikepF-avelvuIaQ_lHA',
          title: 'HasanAbi',
          vanityChannelUrl: 'http://www.youtube.com/@HasanAbi',
        },
      },
      contents: [
        {
          richItemRenderer: {
            content: {
              videoRenderer: {
                videoId: 'ch_vid_1',
                title: { runs: [{ text: 'Channel Video 1' }] },
              },
            },
          },
        },
        {
          richItemRenderer: {
            content: {
              videoRenderer: {
                videoId: 'ch_vid_2',
                title: { runs: [{ text: 'Channel Video 2' }] },
              },
            },
          },
        },
      ],
    };

    const removed = pruneYouTubeData(data, filter);
    expect(removed).toBe(2);
    expect(data.contents).toHaveLength(0);
  });

  it('prunes blocked endScreenVideoRenderer and endScreenPlaylistRenderer items', () => {
    const filter = compileConfig({
      ...DEFAULT_CONFIG,
      filterRules: {
        ...DEFAULT_CONFIG.filterRules,
        channelIds: ['@JoeBartolozzi'],
      },
      ui: {
        ...DEFAULT_CONFIG.ui,
        hideMixes: true,
      },
    });

    const data = {
      playerOverlays: {
        playerOverlayRenderer: {
          endScreen: {
            watchNextEndScreenRenderer: {
              results: [
                {
                  endScreenVideoRenderer: {
                    videoId: 'scam123',
                    title: { simpleText: 'The $230,000,000 Crypto Scam' },
                    shortBylineText: {
                      runs: [
                        {
                          text: 'Joe Bartolozzi',
                          navigationEndpoint: {
                            browseEndpoint: {
                              browseId: 'UCjoe123',
                              canonicalBaseUrl: '/@JoeBartolozzi',
                            },
                          },
                        },
                      ],
                    },
                  },
                },
                {
                  endScreenPlaylistRenderer: {
                    playlistId: 'RDmix123',
                    title: { simpleText: 'Mix - Music' },
                  },
                },
                {
                  endScreenVideoRenderer: {
                    videoId: 'ok123',
                    title: { simpleText: '4 Weeks with DJI Osmo Nano - My Honest Thoughts' },
                    shortBylineText: {
                      runs: [
                        {
                          text: 'TechTok',
                          navigationEndpoint: {
                            browseEndpoint: {
                              browseId: 'UCtechtok',
                              canonicalBaseUrl: '/@TechTok',
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            },
          },
        },
      },
    };

    const removed = pruneYouTubeData(data, filter);
    expect(removed).toBe(2);
    const results = data.playerOverlays.playerOverlayRenderer.endScreen.watchNextEndScreenRenderer.results;
    expect(results).toHaveLength(1);
    expect(results[0]?.endScreenVideoRenderer?.videoId).toBe('ok123');
  });
});
