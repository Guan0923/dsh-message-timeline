# DSH Message Timeline

English | [中文](README.md)

A per-session user-message timeline plugin for the DeepSeek Harness Web GUI: a vertical tick strip at the left edge of the conversation column showing the most recent 30 user messages, with hover previews (time + full content) and click-to-jump navigation.

<img width="413" height="198" alt="image" src="https://github.com/user-attachments/assets/e1a9d6e6-6fc4-4af9-bc82-70073c9556a1" />


## Features

- **Complete history, unaffected by window truncation**: a Host-side fold over the **complete durable log** through the Harness session-projection seam — when the chat view only materializes the recent window, older user messages still appear in the timeline.
- **Hover preview**: hovering a tick shows that message's local time and full text; the bubble follows the tick's vertical position.
- **Click to jump**: clicking a tick scrolls the conversation to that message; targets outside the loaded window first page older history automatically (bounded at 20 pages).
- **Gaussian hover effect**: the hovered tick grows rightward only; neighbouring ticks decay in width and colour by a Gaussian weight (`#361115` centre over a dark-glass base).
- User messages only (in-window steering messages excluded where identifiable); equal-height rows, vertically centred, 4 px gaps.

## Relationship with DeepSeek

**This is not an official DeepSeek project.** It is a third-party extension built on the Cordis plugin system of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (MIT licensed): it uses the Web client slot system (`shell.overlay`) and the **session-projection seam** to read session logs and push values to the browser. All data comes from Harness' own session logs and snapshots; no external service is involved.

## Download

- **npm package** (recommended): `npm install -g dsh-message-timeline@latest`; inside a plain npm project use `npm install dsh-message-timeline`.
- **Source**: `git clone https://github.com/Guan0923/dsh-message-timeline.git`, or Download ZIP from the repository page.

## Installation and Activation (npm-based dsh deployment)

Prerequisites: dsh installed globally via npm (`dsh web` available), Node `^22.19 || >=24`.

1. **Install the plugin package**:
   ```sh
   npm install -g dsh-message-timeline@latest
   ```

2. **Add the package to dsh's web profile** (installs the dependency in the `~/.dsh/profiles/web` workspace):
   ```sh
   dsh plugin --profile web add dsh-message-timeline
   ```

3. **Register the plugin row**: edit `~/.dsh/profiles/web/cordis.patch.yml` (on Windows: `C:\Users\<username>\.dsh\profiles\web\cordis.patch.yml`) and add:
   ```yaml
   - insert:
       - id: dsh-message-timeline
         name: 'dsh-message-timeline'
   ```
   Note: dsh only loads plugin rows explicitly listed in the configuration tree (the shipped plugins are enabled the same way); `dsh plugin add` only installs the dependency — the registration row belongs in this patch file.

4. **Restart the Web server**: `dsh web`.

5. **Verify**: open `http://127.0.0.1:3080`, enter any session that has user messages — the tick strip appears at the left edge of the conversation column.

> The `@deepseek-ai/*` and cordis peer dependencies are marked **optional**: they are provided by the dsh runtime environment, so installation never fails on missing peers.

## Update and Uninstall

- **Update**: `npm install -g dsh-message-timeline@latest`, run `dsh plugin --profile web add dsh-message-timeline` again, then restart `dsh web`.
- **Uninstall**:
  ```sh
  npm uninstall -g dsh-message-timeline
  dsh plugin --profile web remove dsh-message-timeline
  ```
  Remove the registration row from `cordis.patch.yml`, then restart `dsh web`.

## Usage

Open any session that has user messages: the tick strip appears at the left edge of the conversation column. Hover a tick to preview time and content; click to jump; the product's "back to bottom" button returns to the latest message.

## Building (developers)

`tsconfig.json` / `tsdown.config.ts` follow the deepseek-harness workspace layout (relative references to `../../../tsconfig.base.client.json` and `../tsdown.client.ts`) and depend on unpublished `@deepseek-ai/*` workspace packages plus the harness client bundling pipeline — **the package must be built inside a deepseek-harness checkout**.

## License and Copyright

Licensed under the **MIT License**, copyright © 2026 Guan0923. See [LICENSE](LICENSE).

This project is derived from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (© deepseek-ai, MIT License): the plugin is implemented on its Web client slot system and session-projection architecture; the derived portions remain under the upstream MIT terms.

## Maintenance Status and Maintainers

- **Status**: actively maintained.
- **Maintainer**: Guan0923.
- Issues and pull requests are welcome.

## Known Risks, Limitations, and Compatibility

- **Compatibility**: targets the Web GUI of deepseek-harness `0.1.0-rc.x`; depends on `@deepseek-ai/*` runtime packages, so standalone builds must happen inside a harness checkout.
- **Product DOM data attributes are a de-facto contract**: placement reads `[data-conversation-scroll]` / `[data-composer-seat]`, jumping reads `[data-chat-anchor-key]` (the same attributes the harness' own paging machinery uses). A layout change that renames or removes them breaks positioning or jumping silently.
- **Out-of-window steering messages appear as ticks**: the log carries no steering marker, so the fold cannot distinguish steering from ordinary user messages outside the window; clicking such a tick pages history and lands on the steering bubble.
- **Jumping requires the chat view mounted**: clicking a tick while another conversation view tab (e.g. trajectory) is active has no effect.
- **Message text is unbounded**: very large messages grow the projection payload proportionally.
- **Always visible, no toggle**: the strip renders whenever the current session has at least one user message.
- **Effect parameters are built-in constants**: the Gaussian amplitude/sigma/radius, colours, and tick dimensions are not configurable yet.
