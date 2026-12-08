/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mainSnapshotInputs, needsMainSnapshot, readDeployedSnapshot } from '../scripts/main-snapshot.mjs';
import { createVersionCheckout } from './content-version-helpers.mjs';

test('main detection includes new, changed, renamed and deleted specs but ignores unrelated main commits', t => {
	const fixture = createVersionCheckout(t);
	writeFileSync(path.join(fixture.root, fixture.document), '# Remote main\n\nPublished main guidance.\n');
	const commit = () => {
		fixture.git(['add', '.']);
		const tree = fixture.git(['write-tree']);
		const sha = fixture.git(['commit-tree', tree, '-p', 'HEAD', '-m', 'Snapshot detection fixture']);
		fixture.git(['update-ref', 'HEAD', sha]);
		fixture.git(['update-ref', 'refs/remotes/origin/main', sha]);
		return mainSnapshotInputs(fixture.root);
	};
	const previous = inputs => ({ channel: 'main', inputs });
	let last = mainSnapshotInputs(fixture.root);
	writeFileSync(path.join(fixture.root, 'README.md'), 'An unrelated change');
	let inputs = commit();
	assert.equal(needsMainSnapshot(inputs, previous(last)), false);
	const directory = path.join(fixture.root, 'src/vs/new-control');
	mkdirSync(directory, { recursive: true });
	let file = path.join(directory, 'control.design.md');
	const changes = [
		() => writeFileSync(file, 'New guidance'),
		() => writeFileSync(file, 'Changed guidance'),
		() => { const next = path.join(directory, 'renamed.design.md'); renameSync(file, next); file = next; },
		() => unlinkSync(file),
	];
	const results = [];
	for (const change of changes) {
		last = inputs;
		change();
		inputs = commit();
		results.push(needsMainSnapshot(inputs, previous(last)));
	}
	assert.deepEqual(results, [true, true, true, true]);
	assert.equal(needsMainSnapshot({ ...inputs, viewer: 'a'.repeat(40) }, previous(inputs)), true);
	assert.equal(needsMainSnapshot(inputs, undefined), true);
	assert.equal(needsMainSnapshot(inputs, { inputs }), true);
	const forced = JSON.parse(execFileSync(process.execPath, [
		fileURLToPath(new URL('../scripts/main-snapshot.mjs', import.meta.url)), '--root', fixture.root,
		'--previous-url', 'https://unavailable.invalid/snapshot.json', '--force',
	], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '' } }));
	assert.equal(forced.changed, true);
	fixture.git(['update-ref', 'refs/remotes/origin/main', 'HEAD~1']);
	assert.throws(() => mainSnapshotInputs(fixture.root), /origin\/main/);
	fixture.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
	writeFileSync(file, 'Uncommitted guidance');
	assert.throws(() => mainSnapshotInputs(fixture.root), /no working changes/);
});

test('deployment lookup distinguishes initial publication from outages and invalid state', async () => {
	const url = 'https://example.test/snapshot.json';
	assert.equal(await readDeployedSnapshot(url, async () => new Response('', { status: 404 })), undefined);
	await assert.rejects(readDeployedSnapshot(url, async () => new Response('', { status: 503 })), /HTTP 503/);
	await assert.rejects(readDeployedSnapshot(url, async () => new Response('{}')), /Invalid deployed snapshot/);
	const manifest = { format: 'vscode-design-system-snapshot', channel: 'main' };
	assert.deepEqual(await readDeployedSnapshot(url, async () => Response.json(manifest)), manifest);
});
