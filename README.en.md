# DSH Message Timeline

English | [中文](README.md)

A per-session user-message timeline plugin for the DeepSeek Harness Web GUI: a vertical tick strip at the left edge of the conversation column showing the most recent 30 user messages, with hover previews (time + full content) and click-to-jump navigation.

## Features

- **Complete history, unaffected by window truncation**: a Host-side fold over the **complete durable log** through the Harness session-projection seam — when the chat view only materializes the recent window, older user messages still appear in the timeline.
- **Hover preview**: hovering a tick shows that message's local time and full text; the bubble follows the tick's vertical position.
- **Click to jump**: clicking a tick scrolls the conversation to that message; targets outside the loaded window first page older history automatically (bounded at 20 pages).
- **Gaussian hover effect**: the hovered tick grows rightward only; neighbouring ticks decay in width and colour by a Gaussian weight (`#361115` centre over a dark-glass base).
- User messages only (in-window steering messages excluded where identifiable); equal-height rows, vertically centred, 4 px gaps.

## Relationship with DeepSeek

**This is not an official DeepSeek project.** It is a third-party extension built on the Cordis plugin system of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (MIT licensed): it uses the Web client slot system (`shell.overlay`) and the **session-projection seam** to read session logs and push values to the browser. All data comes from Harness' own session logs and snapshots; no external service is involved.

## Installation and Usage

Prerequisites: a deepseek-harness source checkout (with the Web GUI), Node `^22.19 || >=24`, pnpm.

### Option A: deploy as a workspace package (recommended, verified)

1. Place this directory into the harness checkout at `packages/client/ui-message-timeline` (the layout matches the in-repo integration, so the directory can be copied over as a whole).
2. Confirm the registration surfaces (already present in a repo version that integrates the plugin):
   - the `ui-message-timeline` row in `packages/bundle/web-app/cordis.patch.yml`;
   - the dependency in `packages/bundle/web-app/package.json`;
   - the paths entry in `tsconfig.base.json` and the reference in `tsconfig.client.json`.
3. Install and build:
   ```sh
   pnpm install
   pnpm --filter dsh-message-timeline run bundle
   pnpm run build
   ```
4. Restart the Web server: `pnpm dsh web`, then open `http://127.0.0.1:3080`.

### Option B: install as an npm package (after publishing, recommended for existing deployments)

1. Install from the harness checkout root (npm or pnpm both work; pnpm workspaces should use pnpm):
   ```sh
   npm install dsh-message-timeline
   # or (pnpm workspace): pnpm add dsh-message-timeline
   # or (direct from GitHub): npm install git+https://github.com/Guan0923/dsh-message-timeline.git
   ```
   > The `@deepseek-ai/*` and cordis peer dependencies are marked **optional**: they are not published to npm and are provided by the harness checkout, so installation succeeds out of the box; installing outside a harness checkout only obtains the package files — running requires the harness environment.
2. Add a plugin row to the Web surface configuration (`packages/bundle/web-app/cordis.patch.yml`, or a `--patch` overlay):
   ```yaml
   - insert:
       - id: dsh-message-timeline
         name: 'dsh-message-timeline'
   ```
3. Restart `pnpm dsh web`.

### Publishing to npm (maintainers)

```sh
# 1. Build the lib artifacts inside a deepseek-harness checkout (they depend on
#    unpublished @deepseek-ai/* workspace packages):
pnpm --filter dsh-message-timeline run bundle
# 2. Sync the built lib/ directory into this standalone project (npm publish
#    follows the `files` field; .gitignore does not affect publishing):
#    (copy from <checkout>/packages/client/ui-message-timeline/lib to ./lib)
# 3. Publish:
npm publish
```

### Usage

Open any session that has user messages: the tick strip appears at the left edge of the conversation column. Hover a tick to preview time and content; click to jump; the product's "back to bottom" button returns to the latest message.

### Building

`tsconfig.json` / `tsdown.config.ts` follow the harness workspace layout (relative references to `../../../tsconfig.base.client.json` and `../tsdown.client.ts`) and depend on unpublished `@deepseek-ai/*` workspace packages plus the harness client bundling pipeline — **the package must be built inside a deepseek-harness checkout** (Option A step 3).

## License and Copyright

Licensed under the **MIT License**, copyright © 2026 Guan0923. See [LICENSE](LICENSE).

This project is derived from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (© deepseek-ai, MIT License): the plugin is implemented on its Web client slot system and session-projection architecture; the derived portions remain under the upstream MIT terms.

## Maintenance Status and Maintainers

- **Status**: actively maintained.
- **Maintainer**: Guan0923.
- Issues and pull requests are welcome.

## Known Risks, Limitations, and Compatibility

- **Compatibility**: targets the Web GUI of deepseek-harness `0.1.0-rc.x`; depends on unpublished `@deepseek-ai/*` workspace packages, so standalone builds must happen inside a harness checkout.
- **Product DOM data attributes are a de-facto contract**: placement reads `[data-conversation-scroll]` / `[data-composer-seat]`, jumping reads `[data-chat-anchor-key]` (the same attributes the harness' own paging machinery uses). A layout change that renames or removes them breaks positioning or jumping silently.
- **Out-of-window steering messages appear as ticks**: the log carries no steering marker, so the fold cannot distinguish steering from ordinary user messages outside the window; clicking such a tick pages history and lands on the steering bubble.
- **Jumping requires the chat view mounted**: clicking a tick while another conversation view tab (e.g. trajectory) is active has no effect.
- **Message text is unbounded**: very large messages grow the projection payload proportionally.
- **Always visible, no toggle**: the strip renders whenever the current session has at least one user message.
- **Effect parameters are built-in constants**: the Gaussian amplitude/sigma/radius, colours, and tick dimensions are not configurable yet.
