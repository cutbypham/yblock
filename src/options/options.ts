import { loadConfig, sanitizeConfig, saveConfig } from '../shared/storage';
import type { YBlockConfig } from '../shared/types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function linesToArray(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function renderConfig(cfg: YBlockConfig): void {
  byId<HTMLTextAreaElement>('channelNames').value = cfg.filterRules.channelNames.join('\n');
  byId<HTMLTextAreaElement>('channelIds').value = cfg.filterRules.channelIds.join('\n');
  byId<HTMLTextAreaElement>('titles').value = cfg.filterRules.titles.join('\n');
  byId<HTMLTextAreaElement>('videoIds').value = cfg.filterRules.videoIds.join('\n');
  byId<HTMLTextAreaElement>('commentUsers').value = cfg.filterRules.commentUsers.join('\n');
  byId<HTMLTextAreaElement>('commentKeywords').value = cfg.filterRules.commentKeywords.join('\n');

  byId<HTMLInputElement>('enabled').checked = cfg.enabled;
  byId<HTMLInputElement>('hideShorts').checked = cfg.ui.hideShorts;
  byId<HTMLInputElement>('hideMovies').checked = cfg.ui.hideMovies;
  byId<HTMLInputElement>('hideMixes').checked = cfg.ui.hideMixes;
  byId<HTMLInputElement>('hideWatched').checked = cfg.ui.hideWatched;
  byId<HTMLInputElement>('watchedThreshold').value = String(cfg.ui.watchedThreshold);
  byId<HTMLInputElement>('autoNotInterested').checked = cfg.ui.autoNotInterested;
}

function readFormConfig(): YBlockConfig {
  return sanitizeConfig({
    enabled: byId<HTMLInputElement>('enabled').checked,
    filterRules: {
      channelNames: linesToArray(byId<HTMLTextAreaElement>('channelNames').value),
      channelIds: linesToArray(byId<HTMLTextAreaElement>('channelIds').value),
      titles: linesToArray(byId<HTMLTextAreaElement>('titles').value),
      videoIds: linesToArray(byId<HTMLTextAreaElement>('videoIds').value),
      commentUsers: linesToArray(byId<HTMLTextAreaElement>('commentUsers').value),
      commentKeywords: linesToArray(byId<HTMLTextAreaElement>('commentKeywords').value),
    },
    ui: {
      hideShorts: byId<HTMLInputElement>('hideShorts').checked,
      hideMovies: byId<HTMLInputElement>('hideMovies').checked,
      hideMixes: byId<HTMLInputElement>('hideMixes').checked,
      hideWatched: byId<HTMLInputElement>('hideWatched').checked,
      watchedThreshold: Number(byId<HTMLInputElement>('watchedThreshold').value),
      autoNotInterested: byId<HTMLInputElement>('autoNotInterested').checked,
    },
  });
}

async function init(): Promise<void> {
  const saveStatus = byId<HTMLSpanElement>('saveStatus');
  const saveBtn = byId<HTMLButtonElement>('saveBtn');
  const exportBtn = byId<HTMLButtonElement>('exportBtn');
  const importBtn = byId<HTMLButtonElement>('importBtn');
  const importFile = byId<HTMLInputElement>('importFile');
  const currentShortcutEl = byId<HTMLElement>('currentShortcut');
  const openShortcutsBtn = byId<HTMLButtonElement>('openShortcutsBtn');

  renderConfig(await loadConfig());

  chrome.commands.getAll((commands) => {
    const cmd = commands.find((c) => c.name === 'block-hovered-channel');
    currentShortcutEl.textContent = cmd?.shortcut || 'Not set';
  });

  openShortcutsBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  function flashStatus(msg: string): void {
    saveStatus.textContent = msg;
    window.setTimeout(() => {
      if (saveStatus.textContent === msg) saveStatus.textContent = '';
    }, 2500);
  }

  saveBtn.addEventListener('click', async () => {
    const saved = await saveConfig(readFormConfig());
    renderConfig(saved);
    flashStatus('Saved!');
  });

  exportBtn.addEventListener('click', async () => {
    const cfg = await loadConfig();
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yblock-config.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  importBtn.addEventListener('click', () => {
    importFile.click();
  });

  importFile.addEventListener('change', async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const saved = await saveConfig(parsed);
      renderConfig(saved);
      flashStatus('Imported & saved!');
    } catch {
      flashStatus('Invalid JSON file');
    } finally {
      importFile.value = '';
    }
  });
}

init();
