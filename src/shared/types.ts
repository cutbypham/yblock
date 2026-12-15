export interface FilterRules {
  channelNames: string[];
  channelIds: string[];
  videoIds: string[];
  titles: string[];
  commentUsers: string[];
  commentKeywords: string[];
}

export interface UiSettings {
  hideShorts: boolean;
  hideMovies: boolean;
  hideMixes: boolean;
  hideWatched: boolean;
  watchedThreshold: number;
  autoNotInterested: boolean;
}

export interface HoverShortcutSettings {
  enabled: boolean;
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

export interface YBlockConfig {
  enabled: boolean;
  filterRules: FilterRules;
  ui: UiSettings;
  hoverShortcut: HoverShortcutSettings;
}

export interface VideoMetadata {
  videoId?: string;
  title?: string;
  channelName?: string;
  channelId?: string;
  channelHandle?: string;
  isShort?: boolean;
  isMovie?: boolean;
  isMix?: boolean;
  percentWatched?: number;
}

export interface CommentMetadata {
  authorName?: string;
  authorChannelId?: string;
  text?: string;
}

export interface ContextTarget {
  videoId?: string;
  title?: string;
  channelName?: string;
  channelId?: string;
  commentAuthor?: string;
  commentAuthorId?: string;
}

export const DEFAULT_CONFIG: YBlockConfig = {
  enabled: true,
  filterRules: {
    channelNames: [],
    channelIds: [],
    videoIds: [],
    titles: [],
    commentUsers: [],
    commentKeywords: [],
  },
  ui: {
    hideShorts: false,
    hideMovies: false,
    hideMixes: false,
    hideWatched: false,
    watchedThreshold: 90,
    autoNotInterested: false,
  },
  hoverShortcut: {
    enabled: true,
    key: 'b',
    shiftKey: true,
    ctrlKey: false,
    altKey: false,
  },
};

export const CONFIG_BRIDGE_EVENT = 'yblock:config-update';
export const BLOCK_NOTIFICATION_EVENT = 'yblock:blocked-count';
