import {
  hasActiveRules,
  shouldBlockComment,
  shouldBlockVideo,
  type CompiledFilter,
} from '../shared/filter-engine';
import type { CommentMetadata, ContextTarget, VideoMetadata } from '../shared/types';

export const VIDEO_CARD_SELECTOR = [
  'ytd-rich-item-renderer',
  'ytd-rich-grid-media',
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-playlist-video-renderer',
  'ytd-playlist-panel-video-renderer',
  'ytd-reel-item-renderer',
  'ytm-shorts-lockup-view-model',
  'yt-lockup-view-model',
  'ytd-movie-renderer',
  'ytd-compact-movie-renderer',
  'ytd-radio-renderer',
  'ytd-compact-radio-renderer',
  'a.ytp-videowall-still',
  'a.ytp-modern-videowall-still',
].join(', ');

export const COMMENT_SELECTOR = 'ytd-comment-thread-renderer, ytd-comment-view-model';

export const CHANNEL_CARD_SELECTOR =
  'ytd-channel-renderer, ytd-grid-channel-renderer, ytd-compact-channel-renderer';

export const WATCH_OWNER_SELECTOR = 'ytd-watch-metadata #owner, #above-the-fold #owner';

export const HIDDEN_ATTR = 'data-yblock-hidden';

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function getOutermostVideoCard(el: Element | null): Element | null {
  let current = el?.closest(VIDEO_CARD_SELECTOR) ?? null;
  while (current?.parentElement) {
    const parentCard = current.parentElement.closest(VIDEO_CARD_SELECTOR);
    if (!parentCard) break;
    current = parentCard;
  }
  return current;
}

export function isPointInRect(x: number, y: number, rect: RectLike, margin = 0): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    x >= rect.left - margin &&
    x <= rect.right + margin &&
    y >= rect.top - margin &&
    y <= rect.bottom + margin
  );
}

export function distanceToRect(
  x: number,
  y: number,
  rect: Pick<RectLike, 'left' | 'top' | 'right' | 'bottom'>,
): number {
  const dx = Math.max(rect.left - x, 0, x - rect.right);
  const dy = Math.max(rect.top - y, 0, y - rect.bottom);
  return Math.hypot(dx, dy);
}

export interface ThumbButtonPosition {
  top: number;
  left: number;
}

/**
 * Computes the fixed viewport coordinates for the thumbnail Block button,
 * keeping it pinned at the thumbnail's top-left corner and returning null
 * if that corner is scrolled under a sticky top overlay.
 */
export function computeThumbButtonPosition(
  rect: Pick<RectLike, 'left' | 'top' | 'bottom'>,
  minVisibleTop: number,
  buttonHeight = 28,
  inset = 8,
): ThumbButtonPosition | null {
  const top = rect.top + inset;
  if (top < minVisibleTop || top + buttonHeight > rect.bottom - 4) {
    return null;
  }
  const left = Math.max(rect.left + inset, inset);
  return {
    top: Math.round(top),
    left: Math.round(left),
  };
}

export function extractVideoIdFromHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href, 'https://www.youtube.com');
    if (url.pathname === '/watch') {
      return url.searchParams.get('v') ?? undefined;
    }
    const shortsMatch = /^\/shorts\/([a-zA-Z0-9_-]{6,})/.exec(url.pathname);
    if (shortsMatch) return shortsMatch[1];
  } catch {
    // ignore invalid URL
  }
  return undefined;
}

export function extractChannelIdFromHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href, 'https://www.youtube.com');
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // keep raw pathname if percent-decoding fails
    }
    if (path.startsWith('/channel/')) {
      return path.split('/')[2] || undefined;
    }
    if (path.startsWith('/@')) {
      return path.split('/')[1] || undefined;
    }
    if (path.startsWith('/c/')) {
      const slug = path.split('/')[2];
      return slug ? `/c/${slug}` : undefined;
    }
    if (path.startsWith('/user/')) {
      const slug = path.split('/')[2];
      return slug ? `/user/${slug}` : undefined;
    }
  } catch {
    // ignore invalid URL
  }
  return undefined;
}

const CHANNEL_HINT_SELECTOR =
  'ytd-channel-name, #channel-name, yt-content-metadata-view-model, a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]';

export function findVideoCardElementFromAnchor(anchor: Element | null): Element | null {
  if (!anchor) return null;
  const known = getOutermostVideoCard(anchor);
  if (known) return known;

  // Fallback for unlisted/new YouTube card tags: walk up to the smallest ancestor with channel info
  let cur: Element | null = anchor.parentElement;
  for (let depth = 0; depth < 10 && cur; depth++) {
    const tag = cur.tagName.toLowerCase();
    if (tag === 'body' || tag === 'html' || tag === 'ytd-app' || tag === 'ytd-page-manager') {
      break;
    }
    if (cur.querySelector(CHANNEL_HINT_SELECTOR)) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

export function findVideoCardByVideoId(
  root: ParentNode,
  videoId: string,
  x?: number,
  y?: number,
): Element | null {
  const anchors = root.querySelectorAll<HTMLAnchorElement>('a[href*="/watch"], a[href*="/shorts/"]');
  const candidates = new Set<Element>();

  for (const anchor of anchors) {
    if (extractVideoIdFromHref(anchor.getAttribute('href')) !== videoId) continue;
    const card = findVideoCardElementFromAnchor(anchor);
    if (!card || card.hasAttribute(HIDDEN_ATTR)) continue;
    candidates.add(card);
  }

  if (candidates.size === 0) return null;
  if (x === undefined || y === undefined || x < 0 || y < 0) {
    return candidates.values().next().value ?? null;
  }

  let bestCard: Element | null = null;
  let bestDist = Infinity;
  for (const card of candidates) {
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const dist = distanceToRect(x, y, rect);
    if (dist < bestDist) {
      bestDist = dist;
      bestCard = card;
    }
  }
  return bestCard ?? candidates.values().next().value ?? null;
}

export function findVideoCardAtPoint(
  root: ParentNode,
  x: number,
  y: number,
  margin = 14,
): Element | null {
  const rawCards = root.querySelectorAll(VIDEO_CARD_SELECTOR);
  const cards = new Set<Element>();
  for (const raw of rawCards) {
    const outer = getOutermostVideoCard(raw);
    if (outer && !outer.hasAttribute(HIDDEN_ATTR)) {
      cards.add(outer);
    }
  }

  let exactCard: Element | null = null;
  let exactArea = Infinity;
  let nearCard: Element | null = null;
  let nearDist = Infinity;

  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    if (isPointInRect(x, y, rect, 0)) {
      const area = rect.width * rect.height;
      if (area < exactArea) {
        exactArea = area;
        exactCard = card;
      }
      continue;
    }

    if (!exactCard && isPointInRect(x, y, rect, margin)) {
      const dist = distanceToRect(x, y, rect);
      if (dist < nearDist) {
        nearDist = dist;
        nearCard = card;
      }
    }
  }

  if (exactCard ?? nearCard) {
    return exactCard ?? nearCard;
  }

  // Fallback: match any visible video anchor at (x, y) and walk up to its card container
  const anchors = root.querySelectorAll<HTMLAnchorElement>('a[href*="/watch"], a[href*="/shorts/"]');
  for (const anchor of anchors) {
    const rect = anchor.getBoundingClientRect();
    if (!isPointInRect(x, y, rect, margin)) continue;
    const card = findVideoCardElementFromAnchor(anchor);
    if (card && !card.hasAttribute(HIDDEN_ATTR)) {
      return card;
    }
  }

  return null;
}

const NON_CHANNEL_METADATA_RE =
  /^(?:[•·|\-–—]+|No views|\d+(?:[.,]\d+)?\s*[KMB]?(?:\s*(?:views|watching)\b)?|(?:Streamed|Premiered|Scheduled)?\s*\d+\s*(?:s|sec|seconds?|m|min|minutes?|h|hr|hours?|d|days?|w|wk|weeks?|mo|mos|months?|y|yr|years?)\s+ago|LIVE|UPCOMING|PREMIERE|New|4K|HD|CC|Members only|Sponsored)$/i;

const CONTENT_METADATA_ROW_SELECTOR = [
  'yt-content-metadata-view-model .yt-content-metadata-view-model__metadata-row',
  'yt-content-metadata-view-model .yt-content-metadata-view-model-wiz__metadata-row',
  'yt-content-metadata-view-model .ytContentMetadataViewModelMetadataRow',
  'yt-content-metadata-view-model [class*="metadata-row"]',
  'yt-content-metadata-view-model [class*="MetadataRow"]',
].join(', ');

const CONTENT_METADATA_TEXT_SELECTOR =
  '.yt-core-attributed-string, yt-attributed-string, yt-formatted-string, span, a';

function pickChannelTextFromElements(elements: Iterable<Element>): string | undefined {
  for (const el of elements) {
    const text = el.textContent?.trim();
    if (text && !NON_CHANNEL_METADATA_RE.test(text)) {
      return text;
    }
  }
  return undefined;
}

function extractChannelNameFromContentMetadata(card: Element): string | undefined {
  const rows = card.querySelectorAll(CONTENT_METADATA_ROW_SELECTOR);
  for (const row of rows) {
    const inner = pickChannelTextFromElements(row.querySelectorAll(CONTENT_METADATA_TEXT_SELECTOR));
    if (inner) return inner;
    const direct = row.textContent?.trim();
    if (direct && !NON_CHANNEL_METADATA_RE.test(direct)) {
      return direct;
    }
  }

  return pickChannelTextFromElements(
    card.querySelectorAll(
      'yt-content-metadata-view-model .yt-core-attributed-string, yt-content-metadata-view-model yt-attributed-string, yt-content-metadata-view-model span',
    ),
  );
}

export function extractVideoMetadataFromCard(card: Element): VideoMetadata {
  const link = card.querySelector<HTMLAnchorElement>(
    'a#thumbnail[href], a#video-title-link[href], a#video-title[href], a.yt-lockup-view-model__content-image[href], a.yt-lockup-metadata-view-model__title[href], a[class*="ContentImage"][href], a[class*="Title"][href], a[href*="/watch?v="], a[href*="/shorts/"]',
  );
  const href =
    (card.tagName.toLowerCase() === 'a' ? card.getAttribute('href') : null) ??
    link?.getAttribute('href');
  const videoId = extractVideoIdFromHref(href);
  const isShort =
    card.tagName.toLowerCase() === 'ytd-reel-item-renderer' ||
    card.tagName.toLowerCase() === 'ytm-shorts-lockup-view-model' ||
    Boolean(href?.includes('/shorts/'));

  const titleEl = card.querySelector(
    '#video-title, #video-title-link, h3 a, .yt-lockup-metadata-view-model__title, .ytLockupMetadataViewModelTitle, .shortsLockupViewModelHostMetadataTitle, .ytp-videowall-still-info-title, .ytp-modern-videowall-still-info-title',
  );
  const title = titleEl?.textContent?.trim() || undefined;

  const channelLinks = card.querySelectorAll<HTMLAnchorElement>(
    [
      'ytd-channel-name a[href]',
      '#channel-name a[href]',
      'yt-content-metadata-view-model a[href]',
      'a[href^="/@"]',
      'a[href^="/channel/"]',
      'a[href^="/c/"]',
      'a[href^="/user/"]',
      'a[href*="youtube.com/@"]',
      'a[href*="youtube.com/channel/"]',
    ].join(', '),
  );

  let channelId: string | undefined;
  let channelName: string | undefined;
  for (const chLink of channelLinks) {
    if (!channelId) {
      channelId = extractChannelIdFromHref(chLink.getAttribute('href'));
    }
    if (!channelName) {
      const text = chLink.textContent?.trim();
      if (text) channelName = text;
    }
    if (channelId && channelName) break;
  }

  if (!channelName) {
    channelName =
      card
        .querySelector(
          'ytd-channel-name #text, ytd-channel-name yt-formatted-string, #channel-name #text, #byline-container #text, #byline',
        )
        ?.textContent?.trim() || undefined;
  }

  if (!channelName) {
    const videowallAuthor = card
      .querySelector('.ytp-videowall-still-info-author, .ytp-modern-videowall-still-info-author')
      ?.textContent?.trim();
    if (videowallAuthor) {
      const cleaned = videowallAuthor.split(/\s*[•·]\s*/)[0]?.trim();
      if (cleaned && !NON_CHANNEL_METADATA_RE.test(cleaned)) {
        channelName = cleaned;
      }
    }
  }

  if (!channelName) {
    channelName = extractChannelNameFromContentMetadata(card);
  }

  if (!channelName) {
    const avatar = card.querySelector(
      'a#avatar-link[title], a.yt-lockup-metadata-view-model__avatar[aria-label], a[class*="Avatar"][aria-label], a[class*="avatar"][aria-label], #avatar-link[aria-label]',
    );
    const label = avatar?.getAttribute('title') || avatar?.getAttribute('aria-label');
    const cleaned = label?.replace(/^Go to channel\s+/i, '').trim();
    if (cleaned) channelName = cleaned;
  }

  const progressEl = card.querySelector<HTMLElement>(
    'ytd-thumbnail-overlay-resume-playback-renderer #progress',
  );
  let percentWatched: number | undefined;
  if (progressEl?.style.width) {
    const parsed = Number.parseFloat(progressEl.style.width);
    if (Number.isFinite(parsed)) percentWatched = parsed;
  }

  return {
    videoId,
    title,
    channelName,
    channelId,
    isShort,
    percentWatched,
  };
}

export function extractCommentMetadataFromElement(el: Element): CommentMetadata {
  const authorLink = el.querySelector<HTMLAnchorElement>(
    '#author-text[href], a[href^="/@"], a[href^="/channel/"]',
  );
  const authorName =
    el.querySelector('#author-text')?.textContent?.trim() ||
    authorLink?.textContent?.trim() ||
    undefined;
  const authorChannelId = extractChannelIdFromHref(authorLink?.getAttribute('href'));
  const text = el.querySelector('#content-text')?.textContent?.trim() || undefined;

  return { authorName, authorChannelId, text };
}

export function extractContextTargetFromElement(target: Element | null): ContextTarget {
  if (!target) return {};

  const commentEl = target.closest(COMMENT_SELECTOR);
  if (commentEl) {
    const comment = extractCommentMetadataFromElement(commentEl);
    return {
      commentAuthor: comment.authorName,
      commentAuthorId: comment.authorChannelId,
    };
  }

  const card = getOutermostVideoCard(target);
  if (card) {
    const video = extractVideoMetadataFromCard(card);
    return {
      videoId: video.videoId,
      title: video.title,
      channelName: video.channelName,
      channelId: video.channelId,
    };
  }

  return {};
}

export function getPageChannelContext(): { channelId?: string; channelName?: string } {
  if (typeof window === 'undefined' || !window.location) return {};
  const channelId = extractChannelIdFromHref(window.location.href);
  if (!channelId) return {};

  const doc = typeof document !== 'undefined' ? document : null;
  const channelName =
    doc
      ?.querySelector(
        'ytd-browse[page-subtype="channels"] yt-page-header-renderer h1, ytd-browse[page-subtype="channels"] #channel-name #text',
      )
      ?.textContent?.trim() || undefined;

  return { channelId, channelName };
}

export function extractWatchOwnerMetadata(root: ParentNode = document): {
  channelId?: string;
  channelName?: string;
} {
  const owner = root.querySelector(WATCH_OWNER_SELECTOR);
  if (!owner) return {};

  const links = owner.querySelectorAll<HTMLAnchorElement>(
    'ytd-channel-name a[href], #channel-name a[href], a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]',
  );

  let channelId: string | undefined;
  let channelName: string | undefined;
  for (const link of links) {
    if (!channelId) {
      channelId = extractChannelIdFromHref(link.getAttribute('href'));
    }
    if (!channelName) {
      const text = link.textContent?.trim();
      if (text) channelName = text;
    }
    if (channelId && channelName) break;
  }

  if (!channelName) {
    channelName =
      owner
        .querySelector('ytd-channel-name #text, ytd-channel-name yt-formatted-string, #channel-name #text')
        ?.textContent?.trim() || undefined;
  }

  return { channelId, channelName };
}

export function applyDomFallbackFilters(
  root: ParentNode,
  filter: CompiledFilter,
  scanCache?: WeakMap<Element, number>,
  filterVersion = 0,
): number {
  let newlyHidden = 0;
  const queryItems = (selector: string): Element[] => {
    const items = Array.from(root.querySelectorAll(selector));
    if (root instanceof Element && root.matches(selector)) items.unshift(root);
    return items;
  };

  if (!hasActiveRules(filter)) {
    const hiddenEls = queryItems(`[${HIDDEN_ATTR}]`);
    for (const el of hiddenEls) {
      el.removeAttribute(HIDDEN_ATTR);
    }
    return 0;
  }

  const pageChannel = getPageChannelContext();
  const rawCards = queryItems(VIDEO_CARD_SELECTOR);
  const cards = new Set<Element>();
  for (const raw of rawCards) {
    const outer = getOutermostVideoCard(raw);
    if (outer) cards.add(outer);
  }

  for (const card of cards) {
    if (scanCache && scanCache.get(card) === filterVersion) continue;
    scanCache?.set(card, filterVersion);

    const meta = extractVideoMetadataFromCard(card);
    if (!meta.channelId && !meta.channelName && (pageChannel.channelId || pageChannel.channelName)) {
      meta.channelId = pageChannel.channelId;
      meta.channelName = pageChannel.channelName;
    }
    if (shouldBlockVideo(filter, meta)) {
      if (!card.hasAttribute(HIDDEN_ATTR)) {
        card.setAttribute(HIDDEN_ATTR, '1');
        newlyHidden++;
      }
    } else if (card.hasAttribute(HIDDEN_ATTR)) {
      card.removeAttribute(HIDDEN_ATTR);
    }
  }

  const channelCards = queryItems(CHANNEL_CARD_SELECTOR);
  for (const chCard of channelCards) {
    if (scanCache && scanCache.get(chCard) === filterVersion) continue;
    scanCache?.set(chCard, filterVersion);

    const mainLink = chCard.querySelector<HTMLAnchorElement>(
      'a#main-link[href], a[href^="/@"], a[href^="/channel/"], a[href^="/c/"]',
    );
    const channelId = extractChannelIdFromHref(mainLink?.getAttribute('href'));
    const channelName =
      chCard
        .querySelector('#channel-title #text, #channel-title, ytd-channel-name #text')
        ?.textContent?.trim() || undefined;
    if (shouldBlockVideo(filter, { channelId, channelName })) {
      if (!chCard.hasAttribute(HIDDEN_ATTR)) {
        chCard.setAttribute(HIDDEN_ATTR, '1');
        newlyHidden++;
      }
    } else if (chCard.hasAttribute(HIDDEN_ATTR)) {
      chCard.removeAttribute(HIDDEN_ATTR);
    }
  }

  const comments = queryItems(COMMENT_SELECTOR);
  for (const commentEl of comments) {
    if (scanCache && scanCache.get(commentEl) === filterVersion) continue;
    scanCache?.set(commentEl, filterVersion);

    const meta = extractCommentMetadataFromElement(commentEl);
    if (shouldBlockComment(filter, meta)) {
      if (!commentEl.hasAttribute(HIDDEN_ATTR)) {
        commentEl.setAttribute(HIDDEN_ATTR, '1');
        newlyHidden++;
      }
    } else if (commentEl.hasAttribute(HIDDEN_ATTR)) {
      commentEl.removeAttribute(HIDDEN_ATTR);
    }
  }

  const shortsShelves = queryItems('ytd-reel-shelf-renderer, ytd-rich-section-renderer');
  for (const shelf of shortsShelves) {
    const isShortsShelf =
      shelf.tagName.toLowerCase() === 'ytd-reel-shelf-renderer' ||
      shelf.querySelector('ytd-rich-shelf-renderer[is-shorts]') !== null;
    if (!isShortsShelf) continue;

    if (filter.hideShorts) {
      shelf.setAttribute(HIDDEN_ATTR, '1');
    } else {
      shelf.removeAttribute(HIDDEN_ATTR);
    }
  }

  return newlyHidden;
}
