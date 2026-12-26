import { describe, expect, it } from 'vitest';
import {
  computeThumbButtonPosition,
  distanceToRect,
  extractChannelIdFromHref,
  extractVideoIdFromHref,
  extractVideoMetadataFromCard,
  isPointInRect,
} from '../src/content/dom-helpers';

interface MockNode {
  tagName: string;
  textContent?: string;
  attrs?: Record<string, string>;
  classes?: string[];
  children?: MockNode[];
}

function toMockElement(node: MockNode): Element {
  const matchesSingle = (n: MockNode, sel: string): boolean => {
    const trimmed = sel.trim();
    const parts = trimmed.split(/\s+/);
    if (parts.length > 1) return false;

    const attrMatch = /\[([^\]]+)\]/.exec(trimmed);
    let base = trimmed;
    if (attrMatch?.[1]) {
      base = trimmed.slice(0, attrMatch.index);
      const expr = attrMatch[1];
      if (expr.includes('*=')) {
        const [k = '', rawV = ''] = expr.split('*=');
        const v = rawV.replace(/^["']|["']$/g, '');
        const actual = n.attrs?.[k] ?? (k === 'class' ? (n.classes ?? []).join(' ') : '');
        if (!actual.includes(v)) return false;
      } else if (expr.includes('^=')) {
        const [k = '', rawV = ''] = expr.split('^=');
        const v = rawV.replace(/^["']|["']$/g, '');
        const actual = n.attrs?.[k] ?? '';
        if (!actual.startsWith(v)) return false;
      } else if (!n.attrs?.[expr]) {
        return false;
      }
    }

    const tokens = base.split(/(?=[.#])/);
    const tagPart = tokens[0] && !tokens[0].startsWith('.') && !tokens[0].startsWith('#') ? tokens.shift()! : '';
    if (tagPart && n.tagName.toLowerCase() !== tagPart.toLowerCase()) return false;
    for (const token of tokens) {
      if (token.startsWith('#') && n.attrs?.id !== token.slice(1)) return false;
      if (token.startsWith('.') && !(n.classes ?? []).includes(token.slice(1))) return false;
    }
    return true;
  };

  const queryAll = (root: MockNode, selector: string): MockNode[] => {
    const out: MockNode[] = [];
    const selectors = selector.split(',').map((s) => s.trim());

    const walk = (cur: MockNode, ancestors: MockNode[]) => {
      for (const sel of selectors) {
        const chain = sel.split(/\s+/);
        if (chain.length === 1 && chain[0]) {
          if (cur !== root && matchesSingle(cur, chain[0])) {
            out.push(cur);
            break;
          }
        } else if (chain.length >= 2) {
          const last = chain[chain.length - 1];
          if (last && cur !== root && matchesSingle(cur, last)) {
            let idx = chain.length - 2;
            for (let a = ancestors.length - 1; a >= 0 && idx >= 0; a--) {
              const anc = ancestors[a];
              const targetSel = chain[idx];
              if (anc && targetSel && matchesSingle(anc, targetSel)) idx--;
            }
            if (idx < 0) {
              out.push(cur);
              break;
            }
          }
        }
      }
      for (const child of cur.children ?? []) {
        walk(child, [...ancestors, cur]);
      }
    };

    walk(root, []);
    return out;
  };

  return {
    tagName: node.tagName,
    get textContent() {
      if (node.textContent !== undefined) return node.textContent;
      return (node.children ?? []).map((c) => c.textContent ?? '').join('');
    },
    getAttribute(name: string) {
      return node.attrs?.[name] ?? null;
    },
    querySelector(selector: string) {
      const hit = queryAll(node, selector)[0];
      return hit ? toMockElement(hit) : null;
    },
    querySelectorAll(selector: string) {
      return queryAll(node, selector).map(toMockElement) as unknown as NodeListOf<Element>;
    },
  } as unknown as Element;
}

describe('dom-helpers', () => {
  it('extracts video IDs from watch and shorts URLs', () => {
    expect(extractVideoIdFromHref('/watch?v=70QWf607Aig&pp=ygUEEg%3D%3D')).toBe('70QWf607Aig');
    expect(extractVideoIdFromHref('https://www.youtube.com/shorts/abcDEF12345?feature=share')).toBe(
      'abcDEF12345',
    );
    expect(extractVideoIdFromHref('/@xQcOW')).toBeUndefined();
    expect(extractVideoIdFromHref(null)).toBeUndefined();
  });

  it('extracts channel IDs and handles from YouTube URLs', () => {
    expect(extractChannelIdFromHref('/@xQcOW')).toBe('@xQcOW');
    expect(extractChannelIdFromHref('/@xQcOW/videos')).toBe('@xQcOW');
    expect(extractChannelIdFromHref('/@%C3%94ngK%C3%ADnhTV')).toBe('@ÔngKínhTV');
    expect(extractChannelIdFromHref('/channel/UC1234567890abcdef')).toBe('UC1234567890abcdef');
    expect(extractChannelIdFromHref('/c/MyCustomSlug/featured')).toBe('/c/MyCustomSlug');
    expect(extractChannelIdFromHref('/user/LegacyUser')).toBe('/user/LegacyUser');
    expect(extractChannelIdFromHref('/watch?v=70QWf607Aig')).toBeUndefined();
  });

  it('evaluates rect hit testing and distances accurately', () => {
    const rect = { left: 100, top: 200, right: 400, bottom: 450, width: 300, height: 250 };
    expect(isPointInRect(250, 300, rect)).toBe(true);
    expect(isPointInRect(90, 200, rect, 0)).toBe(false);
    expect(isPointInRect(90, 200, rect, 14)).toBe(true);
    expect(isPointInRect(80, 200, rect, 14)).toBe(false);

    const zeroRect = { left: 100, top: 200, right: 100, bottom: 200, width: 0, height: 0 };
    expect(isPointInRect(100, 200, zeroRect, 14)).toBe(false);

    expect(distanceToRect(250, 300, rect)).toBe(0);
    expect(distanceToRect(97, 196, rect)).toBe(5);
  });

  it('keeps thumbnail Block button pinned at top-left and hides when scrolled under sticky header', () => {
    // Fully visible thumbnail below a 112px sticky header + chip bar
    expect(computeThumbButtonPosition({ left: 300, top: 150, bottom: 350 }, 112)).toEqual({
      top: 158,
      left: 308,
    });

    // Partially scrolled under the sticky header: hides instead of sliding down or overlapping tags
    expect(computeThumbButtonPosition({ left: 300, top: 40, bottom: 260 }, 112)).toBeNull();

    // Thumbnail too short to fit the 28px button
    expect(computeThumbButtonPosition({ left: 300, top: 150, bottom: 170 }, 112)).toBeNull();
  });

  it('extracts channel name from lockup cards with camelCase or wiz metadata rows and no channel link', () => {
    const camelCaseCard = toMockElement({
      tagName: 'yt-lockup-view-model',
      children: [
        {
          tagName: 'a',
          classes: ['ytLockupViewModelContentImage'],
          attrs: { href: '/watch?v=abcDEF12345' },
        },
        {
          tagName: 'a',
          classes: ['ytLockupMetadataViewModelTitle'],
          attrs: { href: '/watch?v=abcDEF12345' },
          textContent: '$1 MILLION Lexus LFA Spotted',
        },
        {
          tagName: 'yt-content-metadata-view-model',
          children: [
            {
              tagName: 'div',
              classes: ['ytContentMetadataViewModelMetadataRow'],
              children: [{ tagName: 'span', textContent: 'JamesAtkinsTv' }],
            },
            {
              tagName: 'div',
              classes: ['ytContentMetadataViewModelMetadataRow'],
              children: [
                { tagName: 'span', textContent: '41' },
                { tagName: 'span', textContent: '8h ago' },
              ],
            },
          ],
        },
      ],
    });

    expect(extractVideoMetadataFromCard(camelCaseCard)).toEqual({
      videoId: 'abcDEF12345',
      title: '$1 MILLION Lexus LFA Spotted',
      channelName: 'JamesAtkinsTv',
      channelId: undefined,
      isShort: false,
      percentWatched: undefined,
    });

    const wizCard = toMockElement({
      tagName: 'yt-lockup-view-model',
      children: [
        {
          tagName: 'a',
          attrs: { href: '/watch?v=xyz12345678' },
          textContent: 'Test Video',
        },
        {
          tagName: 'yt-content-metadata-view-model',
          children: [
            {
              tagName: 'div',
              classes: ['yt-content-metadata-view-model-wiz__metadata-row'],
              children: [{ tagName: 'span', textContent: '•' }],
            },
            {
              tagName: 'div',
              classes: ['yt-content-metadata-view-model-wiz__metadata-row'],
              children: [{ tagName: 'span', textContent: '2.4M views' }],
            },
            {
              tagName: 'div',
              classes: ['yt-content-metadata-view-model-wiz__metadata-row'],
              children: [{ tagName: 'span', textContent: 'DRIVETRIBE' }],
            },
          ],
        },
      ],
    });

    expect(extractVideoMetadataFromCard(wizCard).channelName).toBe('DRIVETRIBE');
  });

  it('extracts channel name from #byline fallback', () => {
    const playlistCard = toMockElement({
      tagName: 'ytd-playlist-panel-video-renderer',
      children: [
        {
          tagName: 'a',
          attrs: { id: 'thumbnail', href: '/watch?v=play1234567' },
        },
        {
          tagName: 'span',
          attrs: { id: 'video-title' },
          textContent: 'Playlist Item',
        },
        {
          tagName: 'span',
          attrs: { id: 'byline' },
          textContent: 'Paolo fromTOKYO',
        },
      ],
    });

    expect(extractVideoMetadataFromCard(playlistCard)).toMatchObject({
      videoId: 'play1234567',
      title: 'Playlist Item',
      channelName: 'Paolo fromTOKYO',
    });
  });

  it('extracts metadata from classic and modern end-screen videowall stills', () => {
    const classicStill = toMockElement({
      tagName: 'a',
      classes: ['ytp-videowall-still', 'ytp-suggestion-set'],
      attrs: { href: '/watch?v=classic1234' },
      children: [
        {
          tagName: 'span',
          classes: ['ytp-videowall-still-info-title'],
          textContent: 'The $230,000,000 Crypto Scam',
        },
        {
          tagName: 'span',
          classes: ['ytp-videowall-still-info-author'],
          textContent: 'Joe Bartolozzi • 2M views • 2 years ago',
        },
      ],
    });

    expect(extractVideoMetadataFromCard(classicStill)).toMatchObject({
      videoId: 'classic1234',
      title: 'The $230,000,000 Crypto Scam',
      channelName: 'Joe Bartolozzi',
    });

    const modernStill = toMockElement({
      tagName: 'a',
      classes: ['ytp-modern-videowall-still'],
      attrs: { href: '/watch?v=modern12345' },
      children: [
        {
          tagName: 'span',
          classes: ['ytp-modern-videowall-still-info-title'],
          textContent: 'The $230,000,000 Crypto Scam',
        },
        {
          tagName: 'span',
          classes: ['ytp-modern-videowall-still-info-author'],
          textContent: 'Joe Bartolozzi',
        },
      ],
    });

    expect(extractVideoMetadataFromCard(modernStill)).toMatchObject({
      videoId: 'modern12345',
      title: 'The $230,000,000 Crypto Scam',
      channelName: 'Joe Bartolozzi',
    });
  });
});
