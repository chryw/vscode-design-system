# Setup reference

Follow the [quick start](../README.md#quick-start) to install and open the canvas.

## Prepare a content checkout

From a prepared VS Code session, select **Shared branch…** in the canvas and enter `https://github.com/microsoft/vscode/tree/main`. No local branch switch or installation in the downloaded source checkout is needed.

For local authoring or live examples, reuse an existing checkout of that branch. If you need a separate checkout:

```sh
git clone --depth 1 --branch main \
  https://github.com/microsoft/vscode.git vscode-design-system-docs
```

Open a Copilot session in that checkout. The current book is discovered from foundation, pattern, and code-local specification front matter under `.github/skills/design-system` and `src/vs`. Older checkouts with `.github/design-system/topics.json` remain supported; a checkout without either layout shows the Source library.

Each component chapter reads its owning code-local specification. The Source library indexes existing repository documents independently of authored chapters.

The design guidance landed in `main` with [microsoft/vscode#350445](https://github.com/microsoft/vscode/pull/350445); the tested revision is recorded in [`compatibility.json`](../compatibility.json). Motion remains browsable as guidance; source-defined interactive motion presentations remain supported in checkouts that provide them.

## Component APIs and live examples

Reading needs no setup in a new worktree. The source readers parse saved files with `js-yaml` and TypeScript from the session worktree, or from its repository's main checkout when the worktree has no dependencies yet. They never execute the selected source checkout. If neither has dependencies, the canvas names the missing tool; run `pnpm install` in the main checkout to restore it.

Live examples run from the session worktree's own build. In a worktree that is missing its dependencies or its client build, each example offers **Prepare this worktree**, which runs `pnpm install` and `pnpm run build-fast --client-only` there and shows progress, output, and cancellation. Agents can start or cancel the same steps with the `prepare_worktree` canvas action. Preparation and live examples run with a Node.js release that satisfies the checkout's `.nvmrc`: the one on `PATH` when it matches, otherwise a matching fnm or nvm installation. If none is installed, preparation names the version to install. Remote content versions need no dependency installation or build. Live examples never borrow another branch's dependencies or build output.

Remote versions show a source-only notice in place of live previews; guidance and source-derived APIs remain available. A specification without a fixture binding states that no live example is defined.

## Local browser

From a clone of this viewer, run with Node.js 22 or later:

```sh
node scripts/book.mjs serve --root /path/to/vscode-checkout
```

Open the printed URL. Press **Ctrl+C** to stop the server.

## Update and troubleshoot

Use the chevron beside **Refresh** to choose a **Content version**:

- **Latest (main)** fetches current `main` from the session checkout's `origin` remote.
- **Shared branch…** accepts a branch name on that remote or a GitHub branch URL, including a branch in a fork. No local branch or checkout is needed.
- **This session** reads the worktree the canvas opened from, including saved uncommitted edits.

New session canvases default to **This session**; readers outside a VS Code worktree default to **Latest (main)** from `microsoft/vscode`. Reopening retains the selected version. **Refresh** refetches a remote version or rereads session files. Remote content lives in a private Git cache: switching never changes the session's branch, index, or worktree. Fetch failures leave the current content available and report the error; they do not silently show an older copy.

To update the published plugin, run `copilot plugin update vscode-design-system@vscode-design-system`. If a session doesn't see the update, refresh its customizations or open a new session. The loaded provider should be `plugin:vscode-design-system:vscode-design-system`.

### Verify the loaded viewer

Use the existing canvas's `inspect_system` action. Its `viewer.version` and `viewer.path` identify the package loaded by that provider; `checkout` identifies the selected documentation source. Switching content versions changes the checkout, not the viewer package.

Keep one discovery owner: either the native plugin or a deliberately selected legacy workspace installation, never both. A live marketplace reads its registered local directory; `plugin update` does not pull that directory's Git branch. Preserve local edits and check the manager's registered source before updating.

If the manager reports the intended path but `inspect_system` reports an older one, refresh customizations through the owning chat's native plugin manager. Extension-only reload can retain the session's previously selected source. Verify the receipt again before claiming adoption; do not copy another installation, change the content checkout, or restart unrelated sessions to hide a stale binding.

### Move from a workspace installation to the plugin

If you still have a legacy workspace installation, preserve local edits and disable `project:vscode-design-system` before enabling the plugin. If the legacy provider owns the panel in your chat, use **Close Canvas** before reopening it with the plugin.

The transactional workspace installer updates only its managed files; it does not disable or replace a native plugin registration. Use it only for an intentional workspace-owned setup with the native plugin disabled. After any ownership change, use the owning chat's supported refresh and verify the expected provider and `viewer.path`, while retaining the existing panel and saved state where supported.

## Development

Use the [local browser](#local-browser) or `copilot --plugin-dir /path/to/vscode-design-system` in a separate development session. Restart the preview or reload the provider after viewer code changes.

From the viewer clone, check the selected checkout's content or run viewer tests:

```sh
node scripts/book.mjs validate --root /path/to/vscode-checkout
node scripts/test.mjs --root /path/to/vscode-checkout
```
