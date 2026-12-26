# YBlock

A fast, Chrome-only Manifest V3 TypeScript extension for blocking YouTube channels, videos, comments, Shorts, Movies, Mixes, and watched videos.

## Screenshots

| Hover Block Button on Thumbnail | Undo Toast |
| :---: | :---: |
| ![Hover Block button on YouTube thumbnail](docs/screenshots/thumbnail-block.png) | ![Undo toast after blocking a channel](docs/screenshots/undo-toast.png) |

| Block Button on Channel Page | Popup UI |
| :---: | :---: |
| ![Block button in YouTube channel header](docs/screenshots/channel-page-block.png) | ![YBlock popup controls](docs/screenshots/popup.png) |

### Full Rules & Settings
![YBlock Settings page](docs/screenshots/options.png)

## Features

- **Channel & Video Filtering:** Block by channel name, channel ID / `@handle`, video ID, or video title (supports plain text and `/regex/flags`).
- **Pre-Render JSON Pruning:** Intercepts `ytInitialData`, `ytInitialPlayerResponse`, `fetch`, and `XMLHttpRequest` `/youtubei/v1/` responses in `world: "MAIN"` before YouTube renders elements.
- **Channel Pages & Search:** Hides blocked channel cards in search results as well as videos on a blocked channel's `/videos` page.
- **Comment Filtering:** Block comments by author name, channel ID/`@handle`, or keyword/RegEx.
- **Content Toggles:** Hide Shorts, Movies, Mixes, and watched videos (with a configurable watch percentage threshold).
- **One-Click & Hover-Shortcut Blocking:**
  - Floating **Block** button on hovered thumbnails (even over inline video previews).
  - **Block / Blocked** button next to **Subscribe** on `/watch` pages and in channel page headers.
  - Chrome extension shortcut (`Alt+F` by default, configurable in `chrome://extensions/shortcuts`) when hovering a thumbnail/video card or channel owner.
  - Right-click context menu to block a channel, video, or comment author.
  - **Undo** button on every block toast notification.
  - Optional **Auto "Not interested" on Home** toggle.
- **Popup & Options UI:** Quick toggles, full rule editor, light/dark theme support, and JSON import/export.

## Installation

- **Chrome Web Store:** [Install YBlock on the Chrome Web Store](https://chromewebstore.google.com/detail/cobnhcbgpednclacnplnokcelaookhfh) *(currently pending review — link goes live once approved)*

### Manual (Load Unpacked)

1. Download the built `yblock-*.zip` from the latest [GitHub Actions](https://github.com/cutbypham/yblock/actions) artifact or [Releases](https://github.com/cutbypham/yblock/releases) (or build locally—see below).
2. Extract the zip so you have the `dist/` folder.
3. Open `chrome://extensions` in Chrome and enable **Developer mode**.
4. Click **Load unpacked** and select the `dist` folder.

## Development

```bash
npm install
npm run typecheck
npm run test
npm run build
```

- `npm run watch` — rebuilds `dist/` automatically on file changes.
- `npm run test` — runs unit tests with Vitest.
- `npm run typecheck` — runs `tsc --noEmit`.
