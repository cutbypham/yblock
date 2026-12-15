import { compileConfig, hasActiveRules, type CompiledFilter } from '../shared/filter-engine';
import { sanitizeConfig } from '../shared/storage';
import {
  BLOCK_NOTIFICATION_EVENT,
  CONFIG_BRIDGE_EVENT,
  DEFAULT_CONFIG,
  type YBlockConfig,
} from '../shared/types';
import { pruneYouTubeData } from './yt-data-pruner';

let currentFilter: CompiledFilter = compileConfig(DEFAULT_CONFIG);

function updateFilter(rawConfig: unknown): void {
  const config: YBlockConfig = sanitizeConfig(rawConfig);
  currentFilter = compileConfig(config);
}

// Read synchronous attribute if isolated script already wrote it
const initialAttr = document.documentElement?.getAttribute('data-yblock-config');
if (initialAttr) {
  try {
    updateFilter(JSON.parse(initialAttr));
  } catch {
    // ignore malformed initial config
  }
}

window.addEventListener(CONFIG_BRIDGE_EVENT, (event: Event) => {
  const custom = event as CustomEvent<YBlockConfig>;
  if (custom.detail) {
    updateFilter(custom.detail);
  }
});

function notifyBlocked(count: number): void {
  if (count <= 0) return;
  window.dispatchEvent(new CustomEvent(BLOCK_NOTIFICATION_EVENT, { detail: { count } }));
}

const FILTERABLE_API_RE = /\/youtubei\/v1\/(browse|search|next|guide|comment|player|get_watch)\b/;

function isYouTubeApiUrl(url: string): boolean {
  return FILTERABLE_API_RE.test(url);
}

// 1. Intercept window.ytInitialData assignment at document_start
function hookGlobalDataProperty(propName: 'ytInitialData' | 'ytInitialPlayerResponse'): void {
  let storedValue: unknown = (window as unknown as Record<string, unknown>)[propName];
  if (storedValue && typeof storedValue === 'object') {
    const removed = pruneYouTubeData(storedValue, currentFilter);
    notifyBlocked(removed);
  }

  try {
    Object.defineProperty(window, propName, {
      configurable: true,
      enumerable: true,
      get() {
        return storedValue;
      },
      set(nextValue: unknown) {
        if (nextValue && typeof nextValue === 'object') {
          const removed = pruneYouTubeData(nextValue, currentFilter);
          notifyBlocked(removed);
        }
        storedValue = nextValue;
      },
    });
  } catch {
    // Property may already be non-configurable in rare cases
  }
}

hookGlobalDataProperty('ytInitialData');
hookGlobalDataProperty('ytInitialPlayerResponse');

// 2. Intercept fetch() for YouTube InnerTube API responses
const originalFetch = window.fetch.bind(window);
window.fetch = async function yblockFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

  const response = await originalFetch(input, init);
  if (!hasActiveRules(currentFilter) || !isYouTubeApiUrl(url)) {
    return response;
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return response;
  }

  try {
    const cloned = response.clone();
    const data = await cloned.json();
    const removed = pruneYouTubeData(data, currentFilter);
    notifyBlocked(removed);

    if (removed === 0) {
      return response;
    }

    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return new Response(JSON.stringify(data), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return response;
  }
};

// 3. Intercept XMLHttpRequest for any XHR-based YouTube API calls
const origOpen = XMLHttpRequest.prototype.open;
const origSend = XMLHttpRequest.prototype.send;
const xhrUrls = new WeakMap<XMLHttpRequest, string>();

XMLHttpRequest.prototype.open = function yblockXhrOpen(
  method: string,
  url: string | URL,
  async = true,
  username?: string | null,
  password?: string | null,
): void {
  xhrUrls.set(this, typeof url === 'string' ? url : url.href);
  origOpen.call(this, method, url, Boolean(async), username, password);
};

XMLHttpRequest.prototype.send = function yblockXhrSend(
  body?: Document | XMLHttpRequestBodyInit | null,
): void {
  const url = xhrUrls.get(this) ?? '';
  if (hasActiveRules(currentFilter) && isYouTubeApiUrl(url)) {
    this.addEventListener('readystatechange', function () {
      if (this.readyState !== 4 || this.status < 200 || this.status >= 300) return;
      if (this.responseType && this.responseType !== 'text' && this.responseType !== 'json') return;
      try {
        const raw =
          this.responseType === 'json'
            ? this.response
            : JSON.parse(this.responseText);
        if (!raw || typeof raw !== 'object') return;
        const removed = pruneYouTubeData(raw, currentFilter);
        if (removed > 0) {
          notifyBlocked(removed);
          const serialized = JSON.stringify(raw);
          Object.defineProperty(this, 'response', {
            configurable: true,
            get: () => (this.responseType === 'json' ? raw : serialized),
          });
          if (this.responseType !== 'json') {
            Object.defineProperty(this, 'responseText', {
              configurable: true,
              get: () => serialized,
            });
          }
        }
      } catch {
        // Ignore non-JSON payloads
      }
    });
  }
  return origSend.call(this, body);
};
