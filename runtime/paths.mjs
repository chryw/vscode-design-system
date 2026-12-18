/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- No-build canvas runtime. */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const packageRoot = fileURLToPath(new URL('../', import.meta.url));
export const viewRoot = path.join(packageRoot, 'view');
export const workspaceRoot = process.cwd();

// Reading tools come from the session workspace. A worktree without dependencies borrows them from its repository's
// main checkout, which the user owns; selected content versions and other checkouts never supply tool code.
let toolRoots;
function sessionToolRoots() {
	if (toolRoots) { return toolRoots; }
	toolRoots = [workspaceRoot];
	const git = args => {
		const result = spawnSync('git', args, { cwd: workspaceRoot, encoding: 'utf8', timeout: 5000, windowsHide: true });
		return result.status === 0 ? result.stdout.trim() : undefined;
	};
	const packageName = root => { try { return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).name; } catch { return undefined; } };
	try {
		const top = git(['rev-parse', '--show-toplevel']);
		const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
		if (top && common && path.basename(common) === '.git') {
			const main = realpathSync(path.dirname(common));
			if (main !== realpathSync(top) && packageName(main) && packageName(main) === packageName(top)) { toolRoots.push(main); }
		}
	} catch { /* Without Git metadata, only the session workspace supplies tools. */ }
	return toolRoots;
}

function installedTool(root, relative) {
	try {
		const target = contained(root, `node_modules/${relative}`);
		return existsSync(target) ? target : undefined;
	} catch { return undefined; }
}

export function sessionTool(specifier) {
	const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
	const [session, ...fallbacks] = sessionToolRoots();
	const require = createRequire(path.join(session, 'package.json'));
	try { return require(specifier); }
	catch (error) { if (error.code !== 'MODULE_NOT_FOUND' || installedTool(session, `${name}/package.json`)) { throw error; } }
	for (const root of fallbacks) {
		if (installedTool(root, `${name}/package.json`)) { return createRequire(path.join(root, 'package.json'))(specifier); }
	}
	throw Object.assign(new Error(`Cannot find ${specifier} in this worktree or its repository's main checkout. Restore the main checkout's dependencies`), { code: 'MODULE_NOT_FOUND', sessionToolUnavailable: true });
}

export function sessionToolPath(relative) {
	return sessionToolRoots().map(root => installedTool(root, relative)).find(Boolean) ?? path.join(workspaceRoot, 'node_modules', relative);
}

export function contained(root, file) {
	if (typeof file !== 'string' || !file || file.includes('\0') || path.isAbsolute(file) || /^[a-z]:/i.test(file) || file.split(/[\\/]/).includes('..')) {
		throw new Error('Source path must be repository-relative');
	}
	const target = path.resolve(root, file);
	let parent = target;
	while (!existsSync(parent)) { parent = path.dirname(parent); }
	const actual = realpathSync(parent);
	const canonical = realpathSync(root);
	if (actual !== canonical && !actual.startsWith(`${canonical}${path.sep}`)) { throw new Error('Source symlink leaves checkout'); }
	return target;
}
