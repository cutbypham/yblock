import { addRuleToConfig, loadConfig, saveConfig } from '../shared/storage';
import type { FilterRules } from '../shared/types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

async function init(): Promise<void> {
  let config = await loadConfig();

  const enabledEl = byId<HTMLInputElement>('enabled');
  const enabledLabel = byId<HTMLSpanElement>('enabled-label');
  const hideShortsEl = byId<HTMLInputElement>('hideShorts');
  const hideMoviesEl = byId<HTMLInputElement>('hideMovies');
  const hideMixesEl = byId<HTMLInputElement>('hideMixes');
  const hideWatchedEl = byId<HTMLInputElement>('hideWatched');
  const autoNotInterestedEl = byId<HTMLInputElement>('autoNotInterested');
  const shortcutHint = byId<HTMLElement>('shortcutHint');

  const quickField = byId<HTMLSelectElement>('quickField');
  const quickValue = byId<HTMLInputElement>('quickValue');
  const quickAddBtn = byId<HTMLButtonElement>('quickAddBtn');
  const quickStatus = byId<HTMLSpanElement>('quickStatus');
  const openOptionsBtn = byId<HTMLButtonElement>('openOptionsBtn');

  function render(): void {
    enabledEl.checked = config.enabled;
    enabledLabel.textContent = config.enabled ? 'Enabled' : 'Paused';
    hideShortsEl.checked = config.ui.hideShorts;
    hideMoviesEl.checked = config.ui.hideMovies;
    hideMixesEl.checked = config.ui.hideMixes;
    hideWatchedEl.checked = config.ui.hideWatched;
    autoNotInterestedEl.checked = config.ui.autoNotInterested;
  }

  render();

  chrome.commands.getAll((commands) => {
    const cmd = commands.find((c) => c.name === 'block-hovered-channel');
    shortcutHint.textContent = cmd?.shortcut || 'Not set';
  });

  const bindToggle = (el: HTMLInputElement, apply: (checked: boolean) => void) => {
    el.addEventListener('change', async () => {
      apply(el.checked);
      config = await saveConfig(config);
      render();
    });
  };

  bindToggle(enabledEl, (v) => (config.enabled = v));
  bindToggle(hideShortsEl, (v) => (config.ui.hideShorts = v));
  bindToggle(hideMoviesEl, (v) => (config.ui.hideMovies = v));
  bindToggle(hideMixesEl, (v) => (config.ui.hideMixes = v));
  bindToggle(hideWatchedEl, (v) => (config.ui.hideWatched = v));
  bindToggle(autoNotInterestedEl, (v) => (config.ui.autoNotInterested = v));

  async function addQuickRule(): Promise<void> {
    const field = quickField.value as keyof FilterRules;
    const val = quickValue.value.trim();
    if (!val) return;
    const res = await addRuleToConfig(field, val);
    config = res.config;
    quickValue.value = '';
    quickStatus.textContent = res.added ? 'Rule added!' : 'Already in list';
    quickStatus.className = res.added ? 'status-ok' : 'muted';
  }

  quickAddBtn.addEventListener('click', addQuickRule);
  quickValue.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addQuickRule();
  });

  openOptionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
}

init();
