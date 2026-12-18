# Hosted main reference and snapshot releases

## Automatic main deployment

The [hosted reference](https://chryw.github.io/vscode-design-system/) always targets `microsoft/vscode` **main**. It has no snapshot-version picker or checkout controls. The toolbar's GitHub icon (**Source repository**) opens `microsoft/vscode`; the deployed revision and capture time are recorded in `snapshot.json`. The local canvas still supports different checkouts and branches.

**Deploy main design reference** checks upstream every 30 minutes, at minutes 17 and 47. It hashes the tracked `*.design.md` paths and contents under `.github/skills/design-system/` and `src/vs/`, including additions, renames, and deletions. A design change or viewer revision change builds the latest main checkout. Unrelated upstream commits do not rebuild. A manual **Run workflow** forces a refresh; a `repository_dispatch` event of type `design-specs-updated` can request an earlier check without supplying or executing a source ref.

The workflow installs the Node and pnpm versions pinned by VS Code, prepares the client, exports only chapter guidance, and renders every chapter and available live example in Chromium before deployment. Build or pre-deployment validation failures leave the last successful site intact. The deployed manifest records the exact source and viewer commits and design fingerprint, so failed builds do not advance the change-detection baseline. A post-deployment check verifies the served revisions and HTML checksum. Deployments are serialized to prevent an older build overwriting a newer one.

### GitHub Actions setup

- Enable Pages with **GitHub Actions** as its source.
- No repository secrets are required. Like VS Code's own GitHub Actions, the workflow installs VS Code dependencies from the public npm registry against the frozen lockfile, retrying transient failures. Local VS Code development keeps using the internal feed.
- Run **Deploy main design reference** once from the default branch and verify its deployment and **Verify the deployed main revision** step.

Upstream changes are detected by polling; a workflow in this repository cannot subscribe directly to pushes in `microsoft/vscode`. GitHub can delay scheduled jobs and disables schedules in public repositories after 60 days without repository activity. Monitor failed/disabled workflow notifications and re-enable the schedule if needed; manual dispatch remains the recovery path.

Historical `snapshots/<tag>/` URLs and release downloads remain frozen and available, without an injected version picker. New automatic refreshes replace only the main reference and do not create GitHub Releases or tags.

## Frozen offline releases

A snapshot is a frozen book that opens in a browser without VS Code. For a software release and its matching snapshot, follow the [release workflow](../.github/skills/release/SKILL.md). For access-controlled sharing, use [private review snapshots](private-review.md).

### Build and inspect without publishing

From the viewer clone, build against a [prepared VS Code checkout](setup.md#component-apis-and-live-examples). Use a new output directory:

```sh
node scripts/release-snapshot.mjs \
  --root /path/to/vscode-checkout \
  --tag snapshot-vX.Y.Z \
  --output /tmp/design-system-snapshot
```

The build validates the book, embeds fixture resources such as syntax grammars and the Codicon font in the HTML, and opens every chapter in Chromium. Inspect `design-system.html` and its embedded content before sharing. Release builds include only documents referenced as chapter guidance; review that selection for unpublished or confidential material.

The toolbar's **Snapshot details** popup shows the viewer version, capture date, source checkout branch and base revision, and whether saved working changes are included. It replaces the introductory snapshot notice. Narrow layouts keep a compact chevron button; snapshots have no checkout-switching or Refresh action.

### Publish a release

Use a clean viewer checkout whose source commit exists in the destination repository. Configure Pages to deploy with **GitHub Actions**. When public publication is approved, publish the reviewed output:

```sh
node scripts/release-snapshot.mjs \
  --output /tmp/design-system-snapshot \
  --publish --repository chryw/vscode-design-system --allow-public
```

Wait for **Deploy main design reference** to succeed before sharing `snapshots/<snapshot-tag>/` under the Pages URL. The Pages root continues to show main; GitHub Releases provides the frozen HTML download. Preserve existing snapshot tags and assets so those links keep working.
