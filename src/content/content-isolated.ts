import { compileConfig, shouldBlockVideo, type CompiledFilter } from '../shared/filter-engine';
import { loadConfig, watchConfig } from '../shared/storage';
import {
  BLOCK_NOTIFICATION_EVENT,
  CONFIG_BRIDGE_EVENT,
  DEFAULT_CONFIG,
  type YBlockConfig,
} from '../shared/types';
import {
  HIDDEN_ATTR,
  CHANNEL_CARD_SELECTOR,
  COMMENT_SELECTOR,
  VIDEO_CARD_SELECTOR,
  WATCH_OWNER_SELECTOR,
  applyDomFallbackFilters,
  computeThumbButtonPosition,
  extractContextTargetFromElement,
  extractVideoIdFromHref,
  extractVideoMetadataFromCard,
  extractWatchOwnerMetadata,
  findVideoCardAtPoint,
  findVideoCardByVideoId,
  getOutermostVideoCard,
  getPageChannelContext,
  isPointInRect,
} from './dom-helpers';

const PREVIEW_CONTAINER_SELECTOR = [
  'ytd-video-preview',
  '#video-preview-container',
  '#inline-preview-player',
  'ytd-inline-preview-renderer',
  'ytd-playable-video-preview',
].join(', ');

const DOM_SCAN_ITEM_SELECTOR = [
  VIDEO_CARD_SELECTOR,
  CHANNEL_CARD_SELECTOR,
  COMMENT_SELECTOR,
  'ytd-reel-shelf-renderer',
  'ytd-rich-section-renderer',
].join(', ');

// YouTube can render comment panels above the feed while leaving video cards
// underneath them hit-testable. Never show the floating thumbnail action over
// those panels, even when the geometric card fallback finds a card below.
const THUMB_BUTTON_BLOCKING_SURFACE_SELECTOR = [
  'ytd-engagement-panel-section-list-renderer',
  'ytd-comments',
  'ytd-comment-thread-renderer',
  'ytd-comment-view-model',
  'ytd-popup-container',
  'tp-yt-iron-dropdown',
  '[role="dialog"]',
  'ytd-notification-menu-renderer',
  'ytd-multi-page-menu-renderer',
  '#notification-container',
].join(', ');

const THUMB_BUTTON_BLOCKING_OVERLAY_SELECTOR = [
  'ytd-engagement-panel-section-list-renderer',
  'ytd-comments',
  'ytd-popup-container',
  'tp-yt-iron-dropdown',
  '[role="dialog"]',
  'ytd-notification-menu-renderer',
  'ytd-multi-page-menu-renderer',
  '#notification-container',
].join(', ');

let currentConfig: YBlockConfig = DEFAULT_CONFIG;
let currentFilter: CompiledFilter = compileConfig(DEFAULT_CONFIG);
let filterVersion = 1;
const domScanCache = new WeakMap<Element, number>();
let lastMouseX = -1;
let lastMouseY = -1;
let lastPointerTarget: WeakRef<Element> | null = null;
let lastHoveredCard: WeakRef<Element> | null = null;
let activeThumbCard: WeakRef<Element> | null = null;
let thumbBtnEl: HTMLButtonElement | null = null;
let thumbUpdateRaf: number | null = null;
let domScanTimer: number | null = null;
let toastTimer: number | null = null;
const pendingDomScanRoots = new Set<Element>();
let fullDomScanRequested = false;

function isContextValid(): boolean {
  try {
    return Boolean(chrome?.runtime?.id);
  } catch {
    return false;
  }
}

function safeSendMessage(msg: unknown): Promise<unknown> {
  if (!isContextValid()) return Promise.resolve(undefined);
  try {
    return Promise.resolve(chrome.runtime.sendMessage(msg)).catch(() => undefined);
  } catch {
    return Promise.resolve(undefined);
  }
}

function bridgeConfigToMain(config: YBlockConfig): void {
  try {
    document.documentElement?.setAttribute('data-yblock-config', JSON.stringify(config));
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(CONFIG_BRIDGE_EVENT, { detail: config }));
}

function getPageBlockTarget(): {
  container: Element;
  insertAfter?: Element | null;
  getMeta: () => { channelId?: string; channelName?: string };
} | null {
  if (window.location.pathname === '/watch') {
    const owner = document.querySelector(WATCH_OWNER_SELECTOR);
    if (!owner) return null;
    return {
      container: owner,
      insertAfter: owner.querySelector('#subscribe-button'),
      getMeta: () => extractWatchOwnerMetadata(document),
    };
  }

  const pageChannel = getPageChannelContext();
  if (pageChannel.channelId) {
    const channelBrowse =
      document.querySelector('ytd-browse[page-subtype="channels"]') ?? document;
    const headline = channelBrowse.querySelector(
      'yt-page-header-renderer h1, #channel-header-container #channel-name',
    );
    if (headline?.parentElement) {
      return {
        container: headline.parentElement,
        insertAfter: headline,
        getMeta: () => getPageChannelContext(),
      };
    }

    const actions = channelBrowse.querySelector(
      'yt-flexible-actions-view-model, #channel-header-container #buttons',
    );
    if (actions) {
      return {
        container: actions,
        insertAfter: actions.firstElementChild,
        getMeta: () => getPageChannelContext(),
      };
    }
  }

  return null;
}

function ensurePageBlockButton(): void {
  const existing = document.getElementById('yblock-watch-block-btn') as HTMLButtonElement | null;
  if (!currentConfig.enabled) {
    existing?.remove();
    return;
  }

  const target = getPageBlockTarget();
  if (!target) {
    existing?.remove();
    return;
  }

  const meta = target.getMeta();
  if (!meta.channelId && !meta.channelName) return;

  const isBlocked = shouldBlockVideo(currentFilter, {
    channelId: meta.channelId,
    channelName: meta.channelName,
  });

  let btn = existing;
  if (!btn || !target.container.contains(btn)) {
    btn?.remove();
    btn = document.createElement('button');
    btn.id = 'yblock-watch-block-btn';
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const latest = getPageBlockTarget()?.getMeta() ?? {};
      if (!latest.channelId && !latest.channelName) return;
      const currentlyBlocked = btn?.getAttribute('data-blocked') === '1';
      if (currentlyBlocked) {
        safeSendMessage({
          type: 'UNDO_BLOCK',
          channelId: latest.channelId,
          channelName: latest.channelName,
        }).then(() => {
          showToast(`Unblocked channel: ${latest.channelName || latest.channelId || 'Channel'}`);
        });
      } else {
        safeSendMessage({
          type: 'BLOCK_CHANNEL',
          channelId: latest.channelId,
          channelName: latest.channelName,
        }).then(() => {
          const label = latest.channelName || latest.channelId || 'Channel';
          showToast(`Blocked channel: ${label}`, {
            channelId: latest.channelId,
            channelName: latest.channelName,
          });
        });
      }
    });

    if (target.insertAfter && target.insertAfter.parentElement === target.container) {
      target.insertAfter.insertAdjacentElement('afterend', btn);
    } else {
      target.container.appendChild(btn);
    }
  }

  btn.textContent = isBlocked ? 'Blocked' : 'Block';
  if (isBlocked) {
    btn.setAttribute('data-blocked', '1');
  } else {
    btn.removeAttribute('data-blocked');
  }
}

function addDomScanRoot(root: Element): void {
  for (const pending of pendingDomScanRoots) {
    if (pending === root || pending.contains(root)) return;
  }
  for (const pending of pendingDomScanRoots) {
    if (root.contains(pending)) pendingDomScanRoots.delete(pending);
  }
  pendingDomScanRoots.add(root);
  domScanCache.delete(root);
}

function collectDomScanRoots(node: Element): boolean {
  if (node.closest('#yblock-toast, #yblock-thumb-block-btn, #yblock-watch-block-btn')) return false;

  const containingItem = node.closest(DOM_SCAN_ITEM_SELECTOR);
  if (containingItem) {
    const videoCard = getOutermostVideoCard(containingItem);
    addDomScanRoot(videoCard ?? containingItem);
    return true;
  }

  if (node.matches(DOM_SCAN_ITEM_SELECTOR)) {
    addDomScanRoot(node);
    return true;
  }

  if (node.querySelector(DOM_SCAN_ITEM_SELECTOR)) {
    addDomScanRoot(node);
    return true;
  }

  return false;
}

function scheduleDomScan(fullScan = false): void {
  if (!isContextValid()) {
    observer.disconnect();
    return;
  }
  fullDomScanRequested ||= fullScan;
  if (domScanTimer !== null) return;
  domScanTimer = window.setTimeout(() => {
    domScanTimer = null;
    if (!isContextValid() || !document.body) return;
    ensurePageBlockButton();
    const roots = fullDomScanRequested ? [document.body] : Array.from(pendingDomScanRoots);
    fullDomScanRequested = false;
    pendingDomScanRoots.clear();
    let newlyHidden = 0;
    for (const root of roots) {
      if (!root.isConnected) continue;
      newlyHidden += applyDomFallbackFilters(root, currentFilter, domScanCache, filterVersion);
    }
    if (newlyHidden > 0) {
      safeSendMessage({ type: 'INCREMENT_BADGE', count: newlyHidden });
    }
  }, 120);
}

interface UndoPayload {
  channelId?: string;
  channelName?: string;
  videoId?: string;
  commentAuthor?: string;
  commentAuthorId?: string;
}

function showToast(message: string, undoPayload?: UndoPayload): void {
  const existing = document.getElementById('yblock-toast');
  if (existing) existing.remove();
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  const toast = document.createElement('div');
  toast.id = 'yblock-toast';

  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(text);

  const hasUndo = Boolean(
    undoPayload &&
      (undoPayload.channelId ||
        undoPayload.channelName ||
        undoPayload.videoId ||
        undoPayload.commentAuthor ||
        undoPayload.commentAuthorId),
  );

  if (hasUndo && undoPayload) {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.textContent = 'Undo';
    undoBtn.addEventListener('click', () => {
      safeSendMessage({ type: 'UNDO_BLOCK', ...undoPayload });
      toast.remove();
    });
    toast.appendChild(undoBtn);
  }

  (document.body ?? document.documentElement).appendChild(toast);
  toastTimer = window.setTimeout(() => {
    toast.remove();
    toastTimer = null;
  }, 4000);
}

function findCardFromHoverChain(): Element | null {
  const hoveredChain = Array.from(document.querySelectorAll(':hover')).reverse();
  for (const el of hoveredChain) {
    const card = getOutermostVideoCard(el);
    if (card && !card.hasAttribute(HIDDEN_ATTR)) return card;

    const href = el.closest('a[href]')?.getAttribute('href');
    const videoId = extractVideoIdFromHref(href);
    if (videoId) {
      const matched = findVideoCardByVideoId(document, videoId, lastMouseX, lastMouseY);
      if (matched) return matched;
    }
  }
  return null;
}

function findHoveredVideoCard(): Element | null {
  let x = lastMouseX;
  let y = lastMouseY;

  // If mouse coordinates haven't been captured yet, use an active visible preview's center
  if (x < 0 || y < 0) {
    const previews = document.querySelectorAll(PREVIEW_CONTAINER_SELECTOR);
    for (const preview of previews) {
      const rect = preview.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
        break;
      }
    }
  }

  const hasCoords = x >= 0 && y >= 0;

  if (hasCoords) {
    const stack = document.elementsFromPoint(x, y);

    // 1. Direct video card ancestor in the hit stack
    for (const el of stack) {
      const card = getOutermostVideoCard(el);
      if (card && !card.hasAttribute(HIDDEN_ATTR)) return card;
    }

    // 2. Collect candidate videoIds from links/preview containers in the hit stack or under pointer
    const videoIds = new Set<string>();
    for (const el of stack) {
      const directHref = el.closest('a[href]')?.getAttribute('href');
      const directId = extractVideoIdFromHref(directHref);
      if (directId) videoIds.add(directId);

      const preview = el.closest(PREVIEW_CONTAINER_SELECTOR);
      if (preview) {
        const links = preview.querySelectorAll<HTMLAnchorElement>('a[href]');
        for (const link of links) {
          const id = extractVideoIdFromHref(link.getAttribute('href'));
          if (id) videoIds.add(id);
        }
      }
    }

    const previewContainers = document.querySelectorAll(PREVIEW_CONTAINER_SELECTOR);
    for (const preview of previewContainers) {
      const rect = preview.getBoundingClientRect();
      if (!isPointInRect(x, y, rect, 14)) continue;
      const links = preview.querySelectorAll<HTMLAnchorElement>('a[href]');
      for (const link of links) {
        const id = extractVideoIdFromHref(link.getAttribute('href'));
        if (id) videoIds.add(id);
      }
    }

    for (const videoId of videoIds) {
      const matched = findVideoCardByVideoId(document, videoId, x, y);
      if (matched) return matched;
    }

    // 3. Bounding-box geometry hit-test against visible video cards & anchors
    const geomCard = findVideoCardAtPoint(document, x, y, 14);
    if (geomCard) return geomCard;
  }

  // 4. CSS :hover chain fallback
  const hoverChainCard = findCardFromHoverChain();
  if (hoverChainCard) return hoverChainCard;

  // 5. Cached last pointer target or hovered card tracked before preview overlay mounted
  const targetCard = getOutermostVideoCard(lastPointerTarget?.deref() ?? null);
  if (targetCard && targetCard.isConnected && !targetCard.hasAttribute(HIDDEN_ATTR)) {
    return targetCard;
  }

  const cached = lastHoveredCard?.deref() ?? null;
  if (cached && cached.isConnected && !cached.hasAttribute(HIDDEN_ATTR)) {
    return getOutermostVideoCard(cached);
  }

  return null;
}

function dismissActivePreview(): void {
  const previews = document.querySelectorAll(PREVIEW_CONTAINER_SELECTOR);
  for (const preview of previews) {
    const videos = preview.querySelectorAll('video');
    for (const video of videos) {
      video.pause();
    }
    preview.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    preview.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
  }
}

async function tryClickNotInterested(card: Element): Promise<void> {
  if (window.location.pathname !== '/') return;

  const menuBtn = card.querySelector<HTMLElement>(
    [
      'ytd-menu-renderer button',
      'button[aria-label="Action menu"]',
      'button[aria-label*="More actions"]',
      '.yt-lockup-metadata-view-model__menu-button button',
    ].join(', '),
  );
  if (!menuBtn) return;

  menuBtn.click();

  const deadline = Date.now() + 600;
  while (Date.now() < deadline) {
    const items = document.querySelectorAll<HTMLElement>(
      'ytd-popup-container ytd-menu-service-item-renderer, ytd-popup-container yt-list-item-view-model, ytd-popup-container tp-yt-paper-item',
    );
    for (const item of items) {
      if (item.offsetParent === null) continue;
      const text = item.textContent?.trim().toLowerCase();
      if (text === 'not interested') {
        item.click();
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 30));
  }

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

function isHoveringWatchOwner(): boolean {
  if (window.location.pathname !== '/watch') return false;

  if (lastMouseX >= 0 && lastMouseY >= 0) {
    const stack = document.elementsFromPoint(lastMouseX, lastMouseY);
    for (const el of stack) {
      if (el.closest(WATCH_OWNER_SELECTOR)) return true;
    }
  }

  const hoveredChain = document.querySelectorAll(':hover');
  for (const el of hoveredChain) {
    if (el.closest(WATCH_OWNER_SELECTOR)) return true;
  }

  const ptr = lastPointerTarget?.deref();
  if (ptr && ptr.isConnected && ptr.closest(WATCH_OWNER_SELECTOR)) {
    return true;
  }

  return false;
}

async function blockCardChannel(card: Element): Promise<void> {
  if (!currentConfig.enabled) return;

  const meta = extractVideoMetadataFromCard(card);
  if (!meta.channelId && !meta.channelName) {
    showToast('YBlock: Could not detect channel on this card');
    return;
  }

  hideThumbBlockButton();
  dismissActivePreview();

  if (currentConfig.ui.autoNotInterested && window.location.pathname === '/') {
    await tryClickNotInterested(card);
  }

  // Hide immediately so there is zero visual delay on a playing thumbnail preview
  card.setAttribute(HIDDEN_ATTR, '1');

  safeSendMessage({
    type: 'BLOCK_CHANNEL',
    channelId: meta.channelId,
    channelName: meta.channelName,
  }).then(() => {
    const label = meta.channelName || meta.channelId || 'Channel';
    showToast(`Blocked channel: ${label}`, {
      channelId: meta.channelId,
      channelName: meta.channelName,
    });
  });
}

function hideThumbBlockButton(): void {
  if (thumbBtnEl) {
    thumbBtnEl.style.display = 'none';
  }
  activeThumbCard = null;
}

function getThumbBlockButton(): HTMLButtonElement {
  if (thumbBtnEl && thumbBtnEl.isConnected) return thumbBtnEl;
  const btn = document.createElement('button');
  btn.id = 'yblock-thumb-block-btn';
  btn.type = 'button';
  btn.textContent = 'Block';
  btn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const card = activeThumbCard?.deref();
    if (card && card.isConnected && !card.hasAttribute(HIDDEN_ATTR)) {
      blockCardChannel(card);
    }
  });
  (document.body ?? document.documentElement).appendChild(btn);
  thumbBtnEl = btn;
  return btn;
}

const STICKY_TOP_CHROME_SELECTOR = [
  '#masthead-container',
  'ytd-masthead',
  '#chips-wrapper',
  'ytd-feed-filter-chip-bar-renderer',
  '#frosted-glass',
].join(', ');

function getStickyTopOverlayBottom(): number {
  let maxBottom = 0;
  const elements = document.querySelectorAll(STICKY_TOP_CHROME_SELECTOR);
  for (const el of elements) {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.top <= 160 && r.bottom > maxBottom) {
      maxBottom = r.bottom;
    }
  }
  return maxBottom;
}

function updateThumbBlockButtonPosition(): void {
  thumbUpdateRaf = null;
  if (!currentConfig.enabled || lastMouseX < 0 || lastMouseY < 0) {
    hideThumbBlockButton();
    return;
  }

  // Keep button visible while cursor is directly over the button itself
  const ptr = lastPointerTarget?.deref();
  if (thumbBtnEl && ptr && (ptr === thumbBtnEl || thumbBtnEl.contains(ptr))) {
    return;
  }

  const isOverBlockingSurface =
    Boolean(ptr?.closest(THUMB_BUTTON_BLOCKING_SURFACE_SELECTOR)) ||
    document
      .elementsFromPoint(lastMouseX, lastMouseY)
      .some((el) => Boolean(el.closest(THUMB_BUTTON_BLOCKING_SURFACE_SELECTOR))) ||
    Array.from(document.querySelectorAll(THUMB_BUTTON_BLOCKING_OVERLAY_SELECTOR)).some((el) => {
      const rect = el.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        lastMouseX >= rect.left &&
        lastMouseX <= rect.right &&
        lastMouseY >= rect.top &&
        lastMouseY <= rect.bottom
      );
    });
  if (isOverBlockingSurface) {
    hideThumbBlockButton();
    return;
  }

  const minVisibleTop = getStickyTopOverlayBottom();
  if (lastMouseY < minVisibleTop) {
    hideThumbBlockButton();
    return;
  }

  // Never show the thumbnail button over the main watch-page video player
  if (
    ptr?.closest('#movie_player, ytd-watch-flexy #player, ytd-watch-flexy #player-container') &&
    !ptr.closest(PREVIEW_CONTAINER_SELECTOR)
  ) {
    hideThumbBlockButton();
    return;
  }

  const card = findHoveredVideoCard();
  if (!card || card.hasAttribute(HIDDEN_ATTR)) {
    hideThumbBlockButton();
    return;
  }

  // Prefer active floating preview rect if pointer is over it, otherwise the card's thumbnail element
  let rect: DOMRect | null = null;
  const previews = document.querySelectorAll(PREVIEW_CONTAINER_SELECTOR);
  for (const preview of previews) {
    const r = preview.getBoundingClientRect();
    if (
      r.width >= 80 &&
      r.width <= 640 &&
      r.height >= 50 &&
      isPointInRect(lastMouseX, lastMouseY, r, 8)
    ) {
      rect = r;
      break;
    }
  }

  if (!rect) {
    const thumb = card.querySelector(
      'ytd-thumbnail, a#thumbnail, yt-thumbnail-view-model, a.yt-lockup-view-model__content-image, #thumbnail',
    );
    if (thumb) {
      const r = thumb.getBoundingClientRect();
      if (r.width >= 80 && r.height >= 50 && isPointInRect(lastMouseX, lastMouseY, r, 4)) {
        rect = r;
      }
    }
  }

  if (!rect) {
    hideThumbBlockButton();
    return;
  }

  const pos = computeThumbButtonPosition(rect, minVisibleTop);
  if (!pos) {
    hideThumbBlockButton();
    return;
  }

  const btn = getThumbBlockButton();
  activeThumbCard = new WeakRef(card);
  btn.style.top = `${pos.top}px`;
  btn.style.left = `${pos.left}px`;
  btn.style.display = 'inline-flex';
}

function scheduleThumbButtonUpdate(): void {
  if (thumbUpdateRaf !== null) return;
  thumbUpdateRaf = window.requestAnimationFrame(updateThumbBlockButtonPosition);
}

async function blockHoveredChannel(): Promise<void> {
  if (!currentConfig.enabled) return;

  const card = findHoveredVideoCard();
  if (!card) {
    if (isHoveringWatchOwner()) {
      const ownerMeta = extractWatchOwnerMetadata(document);
      if (ownerMeta.channelId || ownerMeta.channelName) {
        safeSendMessage({
          type: 'BLOCK_CHANNEL',
          channelId: ownerMeta.channelId,
          channelName: ownerMeta.channelName,
        }).then(() => {
          const label = ownerMeta.channelName || ownerMeta.channelId || 'Channel';
          showToast(`Blocked channel: ${label}`, {
            channelId: ownerMeta.channelId,
            channelName: ownerMeta.channelName,
          });
        });
      }
    }
    return;
  }

  await blockCardChannel(card);
}

function updatePointerState(clientX: number, clientY: number, target: EventTarget | null): void {
  lastMouseX = clientX;
  lastMouseY = clientY;
  lastPointerTarget = target instanceof Element ? new WeakRef(target) : null;
  scheduleThumbButtonUpdate();
}

const pointerOpts: AddEventListenerOptions = { passive: true, capture: true };
window.addEventListener(
  'pointermove',
  (e: PointerEvent) => updatePointerState(e.clientX, e.clientY, e.target),
  pointerOpts,
);
window.addEventListener(
  'wheel',
  (e: WheelEvent) => updatePointerState(e.clientX, e.clientY, e.target),
  pointerOpts,
);
window.addEventListener('scroll', scheduleThumbButtonUpdate, pointerOpts);
document.addEventListener('mouseleave', hideThumbBlockButton, { passive: true });
window.addEventListener('yt-navigate-start', hideThumbBlockButton, { passive: true });

// Cache :hover card when Alt is pressed before Windows/Chrome Alt handling shifts focus
window.addEventListener(
  'keydown',
  (e: KeyboardEvent) => {
    if (e.key === 'Alt' && !lastHoveredCard?.deref()) {
      const card = findCardFromHoverChain();
      if (card) {
        lastHoveredCard = new WeakRef(card);
      }
    }
  },
  pointerOpts,
);

// Record right-click context target for Chrome contextMenus
window.addEventListener(
  'contextmenu',
  (e: MouseEvent) => {
    updatePointerState(e.clientX, e.clientY, e.target);
    const el = e.target instanceof Element ? e.target : null;
    let target = extractContextTargetFromElement(el);
    if (!target.videoId && !target.channelId && !target.channelName && !target.commentAuthor && !target.commentAuthorId) {
      const card = findHoveredVideoCard();
      if (card) {
        const video = extractVideoMetadataFromCard(card);
        target = {
          videoId: video.videoId,
          title: video.title,
          channelName: video.channelName,
          channelId: video.channelId,
        };
      }
    }
    safeSendMessage({ type: 'SET_CONTEXT_TARGET', target });
  },
  true,
);

// Listen for blocked count notifications from main world
window.addEventListener(BLOCK_NOTIFICATION_EVENT, (e: Event) => {
  const detail = (e as CustomEvent<{ count?: number }>).detail;
  const count = detail?.count ?? 0;
  if (count > 0) {
    safeSendMessage({ type: 'INCREMENT_BADGE', count });
  }
});

// Listen for background messages (e.g., context menu toast or Chrome command shortcut)
chrome.runtime.onMessage.addListener(
  (msg: { type?: string; message?: string; undoPayload?: UndoPayload }) => {
    if (msg?.type === 'SHOW_TOAST' && msg.message) {
      showToast(msg.message, msg.undoPayload);
    } else if (msg?.type === 'BLOCK_HOVERED_CHANNEL') {
      blockHoveredChannel();
    }
  },
);

// Initialize config + observers
loadConfig().then((config) => {
  currentConfig = config;
  currentFilter = compileConfig(config);
  filterVersion++;
  bridgeConfigToMain(config);
  scheduleDomScan(true);
});

watchConfig((config) => {
  currentConfig = config;
  currentFilter = compileConfig(config);
  filterVersion++;
  bridgeConfigToMain(config);
  scheduleDomScan(true);
});

const observer = new MutationObserver((mutations) => {
  let hasAddedElement = false;
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      hasAddedElement = true;
      collectDomScanRoots(node as Element);
    }
  }
  if (hasAddedElement) scheduleDomScan();
});

if (document.documentElement) {
  observer.observe(document.documentElement, { childList: true, subtree: true });
}
