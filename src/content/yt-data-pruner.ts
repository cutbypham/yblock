import {
  hasActiveRules,
  shouldBlockComment,
  shouldBlockVideo,
  type CompiledFilter,
} from '../shared/filter-engine';
import type { CommentMetadata, VideoMetadata } from '../shared/types';

type JsonRecord = Record<string, unknown>;

function asRecord(val: unknown): JsonRecord | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as JsonRecord)
    : null;
}

function readText(node: unknown): string | undefined {
  if (typeof node === 'string') return node;
  const rec = asRecord(node);
  if (!rec) return undefined;
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (typeof rec.content === 'string') return rec.content;
  if (Array.isArray(rec.runs)) {
    let out = '';
    for (const run of rec.runs) {
      const r = asRecord(run);
      if (r && typeof r.text === 'string') out += r.text;
    }
    return out || undefined;
  }
  return undefined;
}

function parseBrowseEndpoint(browse: JsonRecord | null): {
  channelId?: string;
  channelHandle?: string;
} {
  if (!browse) return {};
  const channelId = typeof browse.browseId === 'string' ? browse.browseId : undefined;
  let channelHandle: string | undefined;
  const canonical = browse.canonicalBaseUrl;
  if (typeof canonical === 'string' && canonical.startsWith('/@')) {
    const rawHandle = canonical.slice(1).split('/')[0];
    if (rawHandle) {
      try {
        channelHandle = decodeURIComponent(rawHandle);
      } catch {
        channelHandle = rawHandle;
      }
    }
  }
  return { channelId, channelHandle };
}

function extractBrowseInfo(node: unknown): { channelId?: string; channelHandle?: string } {
  const rec = asRecord(node);
  if (!rec) return {};
  const runs = Array.isArray(rec.runs) ? rec.runs : null;
  if (runs && runs[0]) {
    const first = asRecord(runs[0]);
    const nav = asRecord(first?.navigationEndpoint);
    const browse = asRecord(nav?.browseEndpoint);
    const info = parseBrowseEndpoint(browse);
    if (info.channelId || info.channelHandle) return info;
  }
  const nav = asRecord(rec.navigationEndpoint);
  const browse = asRecord(nav?.browseEndpoint);
  return parseBrowseEndpoint(browse);
}

function extractPercentWatched(renderer: JsonRecord): number | undefined {
  const overlays = Array.isArray(renderer.thumbnailOverlays) ? renderer.thumbnailOverlays : null;
  if (!overlays) return undefined;
  for (const overlay of overlays) {
    const o = asRecord(overlay);
    const resume = asRecord(o?.thumbnailOverlayResumePlaybackRenderer);
    if (typeof resume?.percentDurationWatched === 'number') {
      return resume.percentDurationWatched;
    }
  }
  return undefined;
}

function extractVideoFromStandardRenderer(
  renderer: JsonRecord,
  flags: { isShort?: boolean; isMovie?: boolean; isMix?: boolean } = {},
): VideoMetadata {
  const videoId = typeof renderer.videoId === 'string' ? renderer.videoId : undefined;
  const title = readText(renderer.title);
  const owner = renderer.ownerText ?? renderer.longBylineText ?? renderer.shortBylineText;
  const channelName = readText(owner);
  const { channelId, channelHandle } = extractBrowseInfo(owner);
  const percentWatched = extractPercentWatched(renderer);

  const nav = asRecord(renderer.navigationEndpoint);
  const watch = asRecord(nav?.watchEndpoint);
  const playlistId = typeof watch?.playlistId === 'string' ? watch.playlistId : undefined;
  const isMix = flags.isMix || (typeof playlistId === 'string' && playlistId.startsWith('RD'));

  return {
    videoId,
    title,
    channelName,
    channelId,
    channelHandle,
    isShort: flags.isShort,
    isMovie: flags.isMovie,
    isMix,
    percentWatched,
  };
}

function extractVideoFromLockupViewModel(lockup: JsonRecord): VideoMetadata {
  const contentId = typeof lockup.contentId === 'string' ? lockup.contentId : undefined;
  const contentType = typeof lockup.contentType === 'string' ? lockup.contentType : '';
  const metadata = asRecord(lockup.metadata);
  const lockupMeta = asRecord(metadata?.lockupMetadataViewModel);
  const title = readText(lockupMeta?.title);

  let channelName: string | undefined;
  let channelId: string | undefined;
  let channelHandle: string | undefined;

  const metaRows = asRecord(lockupMeta?.metadata);
  const contentMeta = asRecord(metaRows?.contentMetadataViewModel);
  const rows = Array.isArray(contentMeta?.metadataRows) ? contentMeta.metadataRows : [];
  if (rows[0]) {
    const row0 = asRecord(rows[0]);
    const parts = Array.isArray(row0?.metadataParts) ? row0.metadataParts : [];
    if (parts[0]) {
      const part0 = asRecord(parts[0]);
      const partText = asRecord(part0?.text);
      channelName = readText(partText);
      const commandRuns = Array.isArray(partText?.commandRuns) ? partText.commandRuns : [];
      if (commandRuns[0]) {
        const run0 = asRecord(commandRuns[0]);
        const onTap = asRecord(run0?.onTap);
        const innertube = asRecord(onTap?.innertubeCommand);
        const info = parseBrowseEndpoint(asRecord(innertube?.browseEndpoint));
        channelId = info.channelId;
        channelHandle = info.channelHandle;
      }
    }
  }

  if (!channelId || !channelHandle) {
    const image = asRecord(lockupMeta?.image);
    const avatar = asRecord(image?.decoratedAvatarViewModel);
    const avatarCtx = asRecord(avatar?.rendererContext);
    const avatarCmd = asRecord(avatarCtx?.commandContext);
    const avatarTap = asRecord(avatarCmd?.onTap);
    const avatarInnertube = asRecord(avatarTap?.innertubeCommand);
    const avatarInfo = parseBrowseEndpoint(asRecord(avatarInnertube?.browseEndpoint));
    channelId = channelId ?? avatarInfo.channelId;
    channelHandle = channelHandle ?? avatarInfo.channelHandle;
  }

  const rendererContext = asRecord(lockup.rendererContext);
  const commandContext = asRecord(rendererContext?.commandContext);
  const onTap = asRecord(commandContext?.onTap);
  const innertube = asRecord(onTap?.innertubeCommand);
  const watch = asRecord(innertube?.watchEndpoint);
  const playlistId = typeof watch?.playlistId === 'string' ? watch.playlistId : undefined;

  const isMix =
    contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' &&
    typeof playlistId === 'string' &&
    playlistId.startsWith('RD');

  return {
    videoId: contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' ? contentId : undefined,
    title,
    channelName,
    channelId,
    channelHandle,
    isMix,
  };
}

function extractVideoFromShortsLockup(shorts: JsonRecord): VideoMetadata {
  const entityId = typeof shorts.entityId === 'string' ? shorts.entityId : undefined;
  const videoId = entityId?.replace(/^shorts-shelf-item-/, '');
  const overlay = asRecord(shorts.overlayMetadata);
  const primary = asRecord(overlay?.primaryText);
  const title = readText(primary);

  return {
    videoId,
    title,
    isShort: true,
  };
}

function isVideoNode(node: JsonRecord): boolean {
  if (
    node.videoRenderer ||
    node.compactVideoRenderer ||
    node.gridVideoRenderer ||
    node.playlistVideoRenderer ||
    node.endScreenVideoRenderer ||
    node.endScreenPlaylistRenderer ||
    node.reelItemRenderer ||
    node.shortsLockupViewModel ||
    node.lockupViewModel ||
    node.movieRenderer ||
    node.compactMovieRenderer ||
    node.radioRenderer ||
    node.compactRadioRenderer
  ) {
    return true;
  }
  const richItem = asRecord(node.richItemRenderer);
  if (richItem) {
    const content = asRecord(richItem.content);
    if (content && isVideoNode(content)) return true;
  }
  return false;
}

function isBlockedVideoNode(node: JsonRecord, filter: CompiledFilter): boolean {
  const videoKeys = [
    'videoRenderer',
    'compactVideoRenderer',
    'gridVideoRenderer',
    'playlistVideoRenderer',
    'endScreenVideoRenderer',
  ] as const;

  for (const key of videoKeys) {
    const inner = asRecord(node[key]);
    if (inner) {
      return shouldBlockVideo(filter, extractVideoFromStandardRenderer(inner));
    }
  }

  const endScreenPlaylist = asRecord(node.endScreenPlaylistRenderer);
  if (endScreenPlaylist) {
    const playlistId =
      typeof endScreenPlaylist.playlistId === 'string' ? endScreenPlaylist.playlistId : undefined;
    const isMix = typeof playlistId === 'string' && playlistId.startsWith('RD');
    return shouldBlockVideo(
      filter,
      extractVideoFromStandardRenderer(endScreenPlaylist, { isMix }),
    );
  }

  const reel = asRecord(node.reelItemRenderer);
  if (reel) {
    return shouldBlockVideo(filter, extractVideoFromStandardRenderer(reel, { isShort: true }));
  }

  const shortsLockup = asRecord(node.shortsLockupViewModel);
  if (shortsLockup) {
    return shouldBlockVideo(filter, extractVideoFromShortsLockup(shortsLockup));
  }

  const lockup = asRecord(node.lockupViewModel);
  if (lockup) {
    return shouldBlockVideo(filter, extractVideoFromLockupViewModel(lockup));
  }

  const movie = asRecord(node.movieRenderer) ?? asRecord(node.compactMovieRenderer);
  if (movie) {
    return shouldBlockVideo(filter, extractVideoFromStandardRenderer(movie, { isMovie: true }));
  }

  const radio = asRecord(node.radioRenderer) ?? asRecord(node.compactRadioRenderer);
  if (radio) {
    return shouldBlockVideo(filter, extractVideoFromStandardRenderer(radio, { isMix: true }));
  }

  const channelKeys = [
    'channelRenderer',
    'gridChannelRenderer',
    'compactChannelRenderer',
  ] as const;

  for (const key of channelKeys) {
    const channel = asRecord(node[key]);
    if (channel) {
      const channelName = readText(channel.title);
      const directChannelId =
        typeof channel.channelId === 'string' ? channel.channelId : undefined;
      const browse = extractBrowseInfo(channel);
      return shouldBlockVideo(filter, {
        channelId: directChannelId ?? browse.channelId,
        channelHandle: browse.channelHandle,
        channelName,
      });
    }
  }

  // Unwrap richItemRenderer
  const richItem = asRecord(node.richItemRenderer);
  if (richItem) {
    const content = asRecord(richItem.content);
    if (content && isBlockedVideoNode(content, filter)) {
      return true;
    }
  }

  // Hide Shorts shelf when hideShorts is enabled
  if (filter.hideShorts) {
    if (node.reelShelfRenderer) return true;
    const richSection = asRecord(node.richSectionRenderer);
    if (richSection) {
      const content = asRecord(richSection.content);
      const shelf = asRecord(content?.richShelfRenderer);
      const title = readText(shelf?.title)?.toLowerCase();
      if (title === 'shorts') return true;
    }
  }

  return false;
}

function extractCommentMetadata(commentRenderer: JsonRecord): CommentMetadata {
  const authorName = readText(commentRenderer.authorText);
  const authorEndpoint = asRecord(commentRenderer.authorEndpoint);
  const browse = asRecord(authorEndpoint?.browseEndpoint);
  const authorChannelId =
    typeof browse?.browseId === 'string' ? browse.browseId : undefined;
  const text = readText(commentRenderer.contentText);
  return { authorName, authorChannelId, text };
}

function isBlockedCommentNode(node: JsonRecord, filter: CompiledFilter): boolean {
  const thread = asRecord(node.commentThreadRenderer);
  if (thread) {
    const comment = asRecord(thread.comment);
    const renderer = asRecord(comment?.commentRenderer);
    if (renderer) {
      return shouldBlockComment(filter, extractCommentMetadata(renderer));
    }
  }

  const renderer = asRecord(node.commentRenderer);
  if (renderer) {
    return shouldBlockComment(filter, extractCommentMetadata(renderer));
  }

  // Modern YouTube commentEntityPayload inside frameworkUpdates.entityBatchUpdate.mutations
  const payload = asRecord(node.payload);
  const commentEntity = asRecord(payload?.commentEntityPayload);
  if (commentEntity) {
    const author = asRecord(commentEntity.author);
    const props = asRecord(commentEntity.properties);
    const content = asRecord(props?.content);
    return shouldBlockComment(filter, {
      authorName: typeof author?.displayName === 'string' ? author.displayName : undefined,
      authorChannelId: typeof author?.channelId === 'string' ? author.channelId : undefined,
      text: typeof content?.content === 'string' ? content.content : undefined,
    });
  }

  return false;
}

function extractPageChannelContext(root: JsonRecord): {
  channelId?: string;
  channelHandle?: string;
  channelName?: string;
} {
  const metadata = asRecord(root.metadata);
  const chMeta = asRecord(metadata?.channelMetadataRenderer);
  if (chMeta) {
    const channelId = typeof chMeta.externalId === 'string' ? chMeta.externalId : undefined;
    const channelName = typeof chMeta.title === 'string' ? chMeta.title : undefined;
    let channelHandle: string | undefined;
    const vanity = typeof chMeta.vanityChannelUrl === 'string' ? chMeta.vanityChannelUrl : '';
    const atIdx = vanity.indexOf('/@');
    if (atIdx !== -1) {
      const raw = vanity.slice(atIdx + 1).split('/')[0];
      if (raw) {
        try {
          channelHandle = decodeURIComponent(raw);
        } catch {
          channelHandle = raw;
        }
      }
    }
    return { channelId, channelHandle, channelName };
  }

  const header = asRecord(root.header);
  const c4 = asRecord(header?.c4TabbedHeaderRenderer);
  if (c4) {
    return {
      channelId: typeof c4.channelId === 'string' ? c4.channelId : undefined,
      channelName: typeof c4.title === 'string' ? c4.title : undefined,
    };
  }

  return {};
}

// Large non-content subtrees in InnerTube payloads that never contain video/comment/channel items
const SKIP_KEYS = new Set([
  'responseContext',
  'trackingParams',
  'clickTrackingParams',
  'loggingDirectives',
  'commandMetadata',
  'serviceTrackingParams',
  'thumbnail',
  'thumbnails',
  'playerConfig',
  'captions',
  'storyboards',
  'accessibility',
  'webResponseContextExtensionData',
]);

export function pruneYouTubeData(root: unknown, filter: CompiledFilter): number {
  if (!hasActiveRules(filter) || root === null || typeof root !== 'object') return 0;

  let removed = 0;
  const rootRec = asRecord(root);
  const pageChannel = rootRec ? extractPageChannelContext(rootRec) : {};
  const isPageChannelBlocked = Boolean(
    (pageChannel.channelId || pageChannel.channelHandle || pageChannel.channelName) &&
      shouldBlockVideo(filter, pageChannel),
  );

  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      let writeIdx = 0;
      for (let readIdx = 0; readIdx < node.length; readIdx++) {
        const item = node[readIdx];
        const rec = asRecord(item);
        if (
          rec &&
          (isBlockedVideoNode(rec, filter) ||
            isBlockedCommentNode(rec, filter) ||
            (isPageChannelBlocked && isVideoNode(rec)))
        ) {
          removed++;
          continue;
        }
        node[writeIdx++] = item;
        walk(item);
      }
      node.length = writeIdx;
      return;
    }

    const rec = asRecord(node);
    if (!rec) return;

    for (const key in rec) {
      if (!Object.hasOwn(rec, key) || SKIP_KEYS.has(key)) continue;
      const child = rec[key];
      if (child !== null && typeof child === 'object') {
        walk(child);
      }
    }
  }

  walk(root);
  return removed;
}
