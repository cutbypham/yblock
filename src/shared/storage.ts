import { DEFAULT_CONFIG, type FilterRules, type YBlockConfig } from './types';

const STORAGE_KEY = 'yblock_config';

function normalizeList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function sanitizeConfig(raw: unknown): YBlockConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<YBlockConfig>;
  const rules = (input.filterRules && typeof input.filterRules === 'object'
    ? input.filterRules
    : {}) as Partial<FilterRules>;
  const ui = (input.ui && typeof input.ui === 'object' ? input.ui : {}) as Partial<YBlockConfig['ui']>;
  const shortcut = (input.hoverShortcut && typeof input.hoverShortcut === 'object'
    ? input.hoverShortcut
    : {}) as Partial<YBlockConfig['hoverShortcut']>;

  const threshold =
    typeof ui.watchedThreshold === 'number' && Number.isFinite(ui.watchedThreshold)
      ? Math.min(100, Math.max(1, Math.round(ui.watchedThreshold)))
      : DEFAULT_CONFIG.ui.watchedThreshold;

  const key =
    typeof shortcut.key === 'string' && shortcut.key.trim().length > 0
      ? shortcut.key.trim().toLowerCase()
      : DEFAULT_CONFIG.hoverShortcut.key;

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : DEFAULT_CONFIG.enabled,
    filterRules: {
      channelNames: normalizeList(rules.channelNames),
      channelIds: normalizeList(rules.channelIds),
      videoIds: normalizeList(rules.videoIds),
      titles: normalizeList(rules.titles),
      commentUsers: normalizeList(rules.commentUsers),
      commentKeywords: normalizeList(rules.commentKeywords),
    },
    ui: {
      hideShorts: Boolean(ui.hideShorts),
      hideMovies: Boolean(ui.hideMovies),
      hideMixes: Boolean(ui.hideMixes),
      hideWatched: Boolean(ui.hideWatched),
      watchedThreshold: threshold,
      autoNotInterested: Boolean(ui.autoNotInterested),
    },
    hoverShortcut: {
      enabled:
        typeof shortcut.enabled === 'boolean'
          ? shortcut.enabled
          : DEFAULT_CONFIG.hoverShortcut.enabled,
      key,
      shiftKey:
        typeof shortcut.shiftKey === 'boolean'
          ? shortcut.shiftKey
          : DEFAULT_CONFIG.hoverShortcut.shiftKey,
      ctrlKey:
        typeof shortcut.ctrlKey === 'boolean'
          ? shortcut.ctrlKey
          : DEFAULT_CONFIG.hoverShortcut.ctrlKey,
      altKey:
        typeof shortcut.altKey === 'boolean'
          ? shortcut.altKey
          : DEFAULT_CONFIG.hoverShortcut.altKey,
    },
  };
}

export async function loadConfig(): Promise<YBlockConfig> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return sanitizeConfig(result[STORAGE_KEY]);
}

export async function saveConfig(config: YBlockConfig): Promise<YBlockConfig> {
  const sanitized = sanitizeConfig(config);
  await chrome.storage.local.set({ [STORAGE_KEY]: sanitized });
  return sanitized;
}

let configLock: Promise<unknown> = Promise.resolve();

function withConfigLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = configLock.then(fn, fn);
  configLock = next.catch(() => {});
  return next;
}

export async function addRuleToConfig(
  field: keyof FilterRules,
  value: string,
): Promise<{ config: YBlockConfig; added: boolean }> {
  return withConfigLock(async () => {
    const trimmed = value.trim();
    const config = await loadConfig();
    if (!trimmed) return { config, added: false };
    if (config.filterRules[field].includes(trimmed)) {
      return { config, added: false };
    }
    config.filterRules[field].push(trimmed);
    const saved = await saveConfig(config);
    return { config: saved, added: true };
  });
}

export async function removeRuleFromConfig(
  field: keyof FilterRules,
  value: string,
): Promise<YBlockConfig> {
  return withConfigLock(async () => {
    const config = await loadConfig();
    config.filterRules[field] = config.filterRules[field].filter((item) => item !== value);
    return saveConfig(config);
  });
}

export function watchConfig(callback: (config: YBlockConfig) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    callback(sanitizeConfig(changes[STORAGE_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
