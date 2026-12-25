import {
  addRuleToConfig,
  loadConfig,
  saveConfig,
} from '../shared/storage';
import type { ContextTarget } from '../shared/types';

const MENU_BLOCK_CHANNEL = 'yblock-block-channel';
const MENU_BLOCK_VIDEO = 'yblock-block-video';
const MENU_BLOCK_COMMENT_USER = 'yblock-block-comment-user';

const tabContextTargets = new Map<number, ContextTarget>();
const tabBlockedCounts = new Map<number, number>();

function setupContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_BLOCK_CHANNEL,
      title: 'YBlock: Block this YouTube channel',
      contexts: ['all'],
      documentUrlPatterns: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
    });
    chrome.contextMenus.create({
      id: MENU_BLOCK_VIDEO,
      title: 'YBlock: Block this YouTube video',
      contexts: ['all'],
      documentUrlPatterns: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
    });
    chrome.contextMenus.create({
      id: MENU_BLOCK_COMMENT_USER,
      title: 'YBlock: Block this comment author',
      contexts: ['all'],
      documentUrlPatterns: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await loadConfig();
  await saveConfig(existing);
  setupContextMenus();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    tabBlockedCounts.set(tabId, 0);
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabContextTargets.delete(tabId);
  tabBlockedCounts.delete(tabId);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'block-hovered-channel') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return;
  chrome.tabs.sendMessage(tab.id, { type: 'BLOCK_HOVERED_CHANNEL' }).catch(() => {});
});

async function blockChannel(channelId?: string, channelName?: string): Promise<string | null> {
  const id = channelId?.trim();
  const name = channelName?.trim();
  if (!id && !name) return null;

  const config = await loadConfig();
  let changed = false;

  if (id && !config.filterRules.channelIds.includes(id)) {
    config.filterRules.channelIds.push(id);
    changed = true;
  }
  if (name && !config.filterRules.channelNames.includes(name)) {
    config.filterRules.channelNames.push(name);
    changed = true;
  }

  if (changed) {
    await saveConfig(config);
  }
  return name || id || null;
}

interface UndoPayload {
  channelId?: string;
  channelName?: string;
  videoId?: string;
  commentAuthor?: string;
  commentAuthorId?: string;
}

async function undoBlock(payload: UndoPayload): Promise<void> {
  const config = await loadConfig();
  const channelId = payload.channelId?.trim();
  const channelName = payload.channelName?.trim();
  const videoId = payload.videoId?.trim();
  const commentAuthor = payload.commentAuthor?.trim();
  const commentAuthorId = payload.commentAuthorId?.trim();

  if (channelId) {
    config.filterRules.channelIds = config.filterRules.channelIds.filter((i) => i !== channelId);
  }
  if (channelName) {
    config.filterRules.channelNames = config.filterRules.channelNames.filter(
      (i) => i !== channelName,
    );
  }
  if (videoId) {
    config.filterRules.videoIds = config.filterRules.videoIds.filter((i) => i !== videoId);
  }
  if (commentAuthorId) {
    config.filterRules.channelIds = config.filterRules.channelIds.filter(
      (i) => i !== commentAuthorId,
    );
  }
  if (commentAuthor) {
    config.filterRules.commentUsers = config.filterRules.commentUsers.filter(
      (i) => i !== commentAuthor,
    );
  }

  await saveConfig(config);
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab?.id;
  if (tabId === undefined) return;
  const target = tabContextTargets.get(tabId);
  if (!target) return;

  if (info.menuItemId === MENU_BLOCK_CHANNEL) {
    const label = await blockChannel(target.channelId, target.channelName);
    const msg = label
      ? `Blocked channel: ${label}`
      : 'YBlock: Right-click directly on a video card to block its channel';
    chrome.tabs
      .sendMessage(tabId, {
        type: 'SHOW_TOAST',
        message: msg,
        undoPayload: label
          ? { channelId: target.channelId, channelName: target.channelName }
          : undefined,
      })
      .catch(() => {});
    return;
  }

  if (info.menuItemId === MENU_BLOCK_VIDEO) {
    if (target.videoId) {
      await addRuleToConfig('videoIds', target.videoId);
      chrome.tabs
        .sendMessage(tabId, {
          type: 'SHOW_TOAST',
          message: `Blocked video: ${target.title || target.videoId}`,
          undoPayload: { videoId: target.videoId },
        })
        .catch(() => {});
    } else {
      chrome.tabs
        .sendMessage(tabId, {
          type: 'SHOW_TOAST',
          message: 'YBlock: No video ID found at click target',
        })
        .catch(() => {});
    }
    return;
  }

  if (info.menuItemId === MENU_BLOCK_COMMENT_USER) {
    if (target.commentAuthorId) {
      await addRuleToConfig('channelIds', target.commentAuthorId);
      chrome.tabs
        .sendMessage(tabId, {
          type: 'SHOW_TOAST',
          message: `Blocked comment author: ${target.commentAuthor || target.commentAuthorId}`,
          undoPayload: { commentAuthorId: target.commentAuthorId },
        })
        .catch(() => {});
    } else if (target.commentAuthor) {
      await addRuleToConfig('commentUsers', target.commentAuthor);
      chrome.tabs
        .sendMessage(tabId, {
          type: 'SHOW_TOAST',
          message: `Blocked comment author: ${target.commentAuthor}`,
          undoPayload: { commentAuthor: target.commentAuthor },
        })
        .catch(() => {});
    }
  }
});

type BackgroundMessage =
  | { type: 'SET_CONTEXT_TARGET'; target: ContextTarget }
  | { type: 'BLOCK_CHANNEL'; channelId?: string; channelName?: string }
  | ({ type: 'UNBLOCK_CHANNEL' } & UndoPayload)
  | ({ type: 'UNDO_BLOCK' } & UndoPayload)
  | { type: 'INCREMENT_BADGE'; count: number };

chrome.runtime.onMessage.addListener((msg: BackgroundMessage, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  if (msg?.type === 'SET_CONTEXT_TARGET' && tabId !== undefined) {
    tabContextTargets.set(tabId, msg.target);
    return false;
  }

  if (msg?.type === 'INCREMENT_BADGE' && tabId !== undefined) {
    const next = (tabBlockedCounts.get(tabId) ?? 0) + (msg.count || 0);
    tabBlockedCounts.set(tabId, next);
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#dc2626' }).catch(() => {});
    chrome.action.setBadgeText({ tabId, text: next > 999 ? '999+' : String(next) }).catch(() => {});
    return false;
  }

  if (msg?.type === 'BLOCK_CHANNEL') {
    blockChannel(msg.channelId, msg.channelName)
      .then((label) => sendResponse({ ok: Boolean(label) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg?.type === 'UNBLOCK_CHANNEL' || msg?.type === 'UNDO_BLOCK') {
    undoBlock(msg)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
