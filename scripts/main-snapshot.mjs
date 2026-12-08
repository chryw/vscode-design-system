/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { packageRoot } from '../runtime/paths.mjs';

const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();

export function mainSnapshotInputs(root) {
	const commit = git(root, ['rev-parse', 'HEAD']);
	assert.equal(commit, git(root, ['rev-parse', 'refs/remotes/origin/main']), 'Snapshot content must be checked out at origin/main');
	assert.equal(git(root, ['status', '--porcelain']), '', 'Snapshot content must have no working changes');
	const specifications = git(root, ['ls-tree', '-r', '-z', 'HEAD', '--', '.github/skills/design-system', 'src/vs'])
		.split('\0').filter(entry => entry.endsWith('.design.md')).sort();
	assert.ok(specifications.length, 'No design specifications found on main');
	return {
		commit, viewer: git(packageRoot, ['rev-parse', 'HEAD']),
		design: createHash('sha256').update(specifications.join('\0')).digest('hex'),
	};
}

export function needsMainSnapshot(inputs, previous) {
	return previous?.channel !== 'main' || previous?.inputs?.design !== inputs.design || previous?.inputs?.viewer !== inputs.viewer;
}

export async function readDeployedSnapshot(url, fetcher = fetch) {
	const response = await fetcher(url, { signal: AbortSignal.timeout(30000), headers: { 'Cache-Control': 'no-cache' } });
	if (response.status === 404) { return undefined; }
	assert.ok(response.ok, `Cannot check deployed snapshot: HTTP ${response.status}`);
	const manifest = await response.json();
	assert.equal(manifest.format, 'vscode-design-system-snapshot', 'Invalid deployed snapshot manifest');
	return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const { values } = parseArgs({ options: {
		root: { type: 'string' }, 'previous-url': { type: 'string' }, force: { type: 'boolean', default: false },
	} });
	assert.ok(values.root && values['previous-url'], 'Use --root <VS Code main> --previous-url <snapshot.json>');
	const inputs = mainSnapshotInputs(values.root);
	const url = new URL(values['previous-url']);
	url.searchParams.set('check', Date.now().toString());
	const previous = values.force ? undefined : await readDeployedSnapshot(url);
	const changed = values.force || needsMainSnapshot(inputs, previous);
	const result = { changed, ...inputs };
	console.log(JSON.stringify(result));
	if (process.env.GITHUB_OUTPUT) {
		await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\ncommit=${inputs.commit}\nviewer=${inputs.viewer}\n`);
	}
	if (process.env.GITHUB_STEP_SUMMARY) {
		await writeFile(process.env.GITHUB_STEP_SUMMARY, `${changed ? 'Building' : 'No design changes since'} the last successful main snapshot.\n\nVS Code: \`${inputs.commit}\`\n`);
	}
}
