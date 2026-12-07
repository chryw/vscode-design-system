# Source documents

The book reads Markdown from the selected VS Code checkout. Curated chapters link to their owning files under **Contributor resources**. The **Source library** is the browsing view for checkouts without a curated book. Agents can search and read documents with or without that view.

## Read and search

| Interface | List or search | Read |
| --- | --- | --- |
| Canvas actions | `list_documents` | `read_document`; use `open_document` to show it in the canvas |
| CLI | `documents --query <text>` | `read-document --document <path>` |
| HTTP | `GET /api/documents` | `GET /api/document` |

Run CLI commands through [`scripts/book.mjs`](../scripts/book.mjs). Pass `--root` when running outside the VS Code checkout. Reads accept a heading or anchor and return bounded Markdown with source information.

## Authoring

- **Discovery:** For the current layout, the viewer defines the scopes: product documentation under `src/vs` and `extensions`, repository instructions, other skills, and the design-system skill entry, authoring references, foundations, and patterns. Add normal Markdown files inside those scopes; there is no checkout registry to update. Older checkouts may define `documentSources` in JSON, and the viewer honors them. Discovery skips dependency and build trees and does not follow symlinks.
- **Identity:** A document ID is its repository-relative path. When a document moves, update its inbound links; the current book declares no path aliases. Older checkouts may still map old paths with specification `legacyPaths` or `content/legacy-document-paths.json`, and the viewer honors those mappings when present. Aliases cannot chain or shadow a real document.
- **Composition:** A foundation or pattern chapter renders its own specification, and its headings form the outline. Specifications carry only identity, references, and source bindings; [`adapters/vscode/topics.mjs`](../adapters/vscode/topics.mjs) owns navigation order, chapter renderers, token-domain listing, outline labels, and specimen data, matched by both kind and topic ID. Without a matching entry, the chapter is prose guidance. Front matter fields with the same names still take precedence, so older checkouts keep rendering. Older checkouts may also compose prose chapters from JSON page bindings, where a `guidance` entry identifies the section with `id` and `file`, plus an optional `title` and either `heading` or `anchor`.
- **Headings:** Specifications use plain Markdown headings without HTML anchors; fragment IDs are generated from heading text. `topics.mjs` binds each visual section to its exact `##` heading text, so renaming a bound heading fails the chapter until the binding is updated. Every other level-two section renders as guidance, with its nested headings. Older checkouts' explicit anchors and aliases still resolve.
- **Live examples:** Any topic can bind fixture groups in `examples` and place each `design-example` marker in a rendered Markdown body section. See the checkout's [visual topic authoring](https://github.com/microsoft/vscode/blob/main/.github/skills/design-system/references/visual-topic-authoring.md) for the syntax. Change bindings with **Reload checkout**; **Refresh** updates the surrounding content.
- **Literal examples:** Only a standalone top-level `design-example` comment binds a fixture. List continuations, blockquotes, fenced code, and indented code remain literal; a comment immediately after a list item without a blank line belongs to that item. Markdown block interruptions, including thematic breaks and ordered-list start rules, determine when a following comment is top-level. Tabs follow indentation columns, not character counts. Container fences cannot hide headings that follow the list or quote.
- **Markdown blocks:** The viewer bundles the same MIT-licensed Marked 14 lexer as the product validator, with its license and provenance under `model/`. Block boundaries come from that fixed lexer, not another list/quote heuristic or code imported from the selected checkout. The viewer keeps its non-executing DOM renderer and restores original fenced code text, including literal tabs. Offline exports bundle this lexer with the viewer.
- **Further reading:** Add ordered `references` to the owning foundation or pattern specification's front matter. Each entry has a title, an HTTPS URL, and a description of why it is useful. Older checkouts may still define these bindings in `topics.json`.

Use **Refresh** after changing specifications or adding documents. [Validate the checkout](setup.md#development) to catch missing or ambiguous sources.
