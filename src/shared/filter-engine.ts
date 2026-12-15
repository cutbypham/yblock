import type { CommentMetadata, VideoMetadata, YBlockConfig } from './types';

interface TextMatcher {
  literals: string[];
  regexes: RegExp[];
}

export interface CompiledFilter {
  enabled: boolean;
  videoIdSet: Set<string>;
  channelIdSet: Set<string>;
  channelIdRegexes: RegExp[];
  channelNameMatcher: TextMatcher;
  titleMatcher: TextMatcher;
  commentUserMatcher: TextMatcher;
  commentKeywordMatcher: TextMatcher;
  hideShorts: boolean;
  hideMovies: boolean;
  hideMixes: boolean;
  hideWatched: boolean;
  watchedThreshold: number;
}

const REGEX_LITERAL_RE = /^\/(.+)\/([a-z]*)$/i;

export function parsePattern(raw: string): RegExp | string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = REGEX_LITERAL_RE.exec(trimmed);
  if (match) {
    const pattern = match[1] ?? '';
    // Strip 'g' and 'y' flags so repeated .test() calls remain stateless.
    const flags = (match[2] ?? '').replace(/[gy]/g, '') || 'i';
    try {
      return new RegExp(pattern, flags);
    } catch {
      return trimmed.toLowerCase();
    }
  }

  return trimmed.toLowerCase();
}

function compileTextMatcher(entries: string[]): TextMatcher {
  const literals: string[] = [];
  const regexes: RegExp[] = [];

  for (const entry of entries) {
    const parsed = parsePattern(entry);
    if (!parsed) continue;
    if (typeof parsed === 'string') {
      literals.push(parsed);
    } else {
      regexes.push(parsed);
    }
  }

  return { literals, regexes };
}

function compileIdMatcher(entries: string[], caseSensitive: boolean): {
  exact: Set<string>;
  regexes: RegExp[];
} {
  const exact = new Set<string>();
  const regexes: RegExp[] = [];

  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const match = REGEX_LITERAL_RE.exec(trimmed);
    if (match) {
      const pattern = match[1] ?? '';
      const flags = (match[2] ?? '').replace(/[gy]/g, '');
      try {
        regexes.push(new RegExp(pattern, flags));
        continue;
      } catch {
        // Fall through to exact match on invalid regex
      }
    }
    exact.add(caseSensitive ? trimmed : trimmed.toLowerCase());
  }

  return { exact, regexes };
}

function matchesSubstring(matcher: TextMatcher, value: string | undefined): boolean {
  if (!value) return false;
  if (matcher.literals.length === 0 && matcher.regexes.length === 0) return false;

  const lower = value.toLowerCase();
  for (let i = 0; i < matcher.literals.length; i++) {
    if (lower.includes(matcher.literals[i]!)) return true;
  }
  for (let i = 0; i < matcher.regexes.length; i++) {
    if (matcher.regexes[i]!.test(value)) return true;
  }
  return false;
}

function matchesExactOrRegex(matcher: TextMatcher, value: string | undefined): boolean {
  if (!value) return false;
  if (matcher.literals.length === 0 && matcher.regexes.length === 0) return false;

  const lower = value.trim().toLowerCase();
  for (let i = 0; i < matcher.literals.length; i++) {
    if (lower === matcher.literals[i]!) return true;
  }
  for (let i = 0; i < matcher.regexes.length; i++) {
    if (matcher.regexes[i]!.test(value)) return true;
  }
  return false;
}

export function compileConfig(config: YBlockConfig): CompiledFilter {
  const videoIds = compileIdMatcher(config.filterRules.videoIds, true);
  const channelIds = compileIdMatcher(config.filterRules.channelIds, false);

  return {
    enabled: config.enabled,
    videoIdSet: videoIds.exact,
    channelIdSet: channelIds.exact,
    channelIdRegexes: channelIds.regexes,
    channelNameMatcher: compileTextMatcher(config.filterRules.channelNames),
    titleMatcher: compileTextMatcher(config.filterRules.titles),
    commentUserMatcher: compileTextMatcher(config.filterRules.commentUsers),
    commentKeywordMatcher: compileTextMatcher(config.filterRules.commentKeywords),
    hideShorts: config.ui.hideShorts,
    hideMovies: config.ui.hideMovies,
    hideMixes: config.ui.hideMixes,
    hideWatched: config.ui.hideWatched,
    watchedThreshold: config.ui.watchedThreshold,
  };
}

export function hasActiveRules(filter: CompiledFilter): boolean {
  if (!filter.enabled) return false;
  return (
    filter.hideShorts ||
    filter.hideMovies ||
    filter.hideMixes ||
    filter.hideWatched ||
    filter.videoIdSet.size > 0 ||
    filter.channelIdSet.size > 0 ||
    filter.channelIdRegexes.length > 0 ||
    filter.channelNameMatcher.literals.length > 0 ||
    filter.channelNameMatcher.regexes.length > 0 ||
    filter.titleMatcher.literals.length > 0 ||
    filter.titleMatcher.regexes.length > 0 ||
    filter.commentUserMatcher.literals.length > 0 ||
    filter.commentUserMatcher.regexes.length > 0 ||
    filter.commentKeywordMatcher.literals.length > 0 ||
    filter.commentKeywordMatcher.regexes.length > 0
  );
}

export function isChannelIdBlocked(filter: CompiledFilter, channelId: string | undefined): boolean {
  if (!channelId) return false;
  const normalized = channelId.trim().toLowerCase();
  if (filter.channelIdSet.has(normalized)) return true;
  for (let i = 0; i < filter.channelIdRegexes.length; i++) {
    if (filter.channelIdRegexes[i]!.test(channelId)) return true;
  }
  return false;
}

export function shouldBlockVideo(filter: CompiledFilter, video: VideoMetadata): boolean {
  if (!filter.enabled) return false;

  if (filter.hideShorts && video.isShort) return true;
  if (filter.hideMovies && video.isMovie) return true;
  if (filter.hideMixes && video.isMix) return true;
  if (
    filter.hideWatched &&
    typeof video.percentWatched === 'number' &&
    video.percentWatched >= filter.watchedThreshold
  ) {
    return true;
  }

  if (video.videoId && filter.videoIdSet.has(video.videoId)) return true;
  if (isChannelIdBlocked(filter, video.channelId) || isChannelIdBlocked(filter, video.channelHandle)) {
    return true;
  }
  if (matchesExactOrRegex(filter.channelNameMatcher, video.channelName)) return true;
  if (matchesSubstring(filter.titleMatcher, video.title)) return true;

  return false;
}

export function shouldBlockComment(filter: CompiledFilter, comment: CommentMetadata): boolean {
  if (!filter.enabled) return false;

  if (isChannelIdBlocked(filter, comment.authorChannelId)) return true;
  if (matchesExactOrRegex(filter.commentUserMatcher, comment.authorName)) return true;
  if (matchesSubstring(filter.commentKeywordMatcher, comment.text)) return true;

  return false;
}
