/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- No-build canvas runtime. */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const outputLimit = 16 * 1024;
export const preparationSteps = Object.freeze([
	{ id: 'install', label: 'Install dependencies', args: ['install'] },
	{ id: 'build', label: 'Build the client', args: ['run', 'build-fast', '--client-only'] },
]);

// Installed dependencies alone aren't enough: the client build writes out/main.js and copies the codicon font that
// live previews load from source.
const preparedOutputs = [
	'node_modules/@vscode/component-explorer-cli/dist/index.js',
	'out/main.js',
	'src/vs/base/browser/ui/codicons/codicon/codicon.ttf',
];

export function liveExamplesPrepared(root) {
	return preparedOutputs.every(file => existsSync(path.join(root, file)));
}

const parseVersion = text => /^v?(\d+)\.(\d+)\.(\d+)\s*$/.exec(text ?? '')?.slice(1).map(Number);
// Matches the checkout's own preinstall rule: the same major version, at least the pinned release.
const satisfies = (version, required) => version?.[0] === required[0]
	&& (version[1] > required[1] || (version[1] === required[1] && version[2] >= required[2]));

// Version-manager installs, newest first; the extension host's PATH often has only the manager's default Node.
function installedNodes(env, home) {
	const windows = process.platform === 'win32';
	const sources = [
		...[env.FNM_DIR, path.join(home, '.local/share/fnm'), path.join(home, 'Library/Application Support/fnm'), env.APPDATA && path.join(env.APPDATA, 'fnm')]
			.filter(Boolean).map(dir => ({ dir: path.join(dir, 'node-versions'), bin: name => path.join(name, 'installation', windows ? '' : 'bin') })),
		...[env.NVM_DIR, path.join(home, '.nvm')].filter(Boolean).map(dir => ({ dir: path.join(dir, 'versions/node'), bin: name => path.join(name, 'bin') })),
		...[env.NVM_HOME].filter(Boolean).map(dir => ({ dir, bin: name => name })),
	];
	const nodes = [];
	for (const source of sources) {
		let names = [];
		try { names = readdirSync(source.dir); } catch { continue; }
		for (const name of names) {
			const version = parseVersion(name);
			const bin = path.join(source.dir, source.bin(name));
			if (version && existsSync(path.join(bin, windows ? 'node.exe' : 'node'))) { nodes.push({ version, bin }); }
		}
	}
	return nodes.sort((a, b) => b.version[0] - a.version[0] || b.version[1] - a.version[1] || b.version[2] - a.version[2]);
}

// Selects a Node.js that satisfies the checkout's .nvmrc for its own tooling, preferring the current PATH.
export function checkoutNode(root, env = process.env, { home = homedir() } = {}) {
	let pinned;
	try { pinned = readFileSync(path.join(root, '.nvmrc'), 'utf8').trim(); } catch { return { env }; }
	const required = parseVersion(pinned);
	if (!required) { return { env }; }
	const windows = process.platform === 'win32';
	const current = spawnSync('node', ['-v'], { env, encoding: 'utf8', timeout: 5000, windowsHide: true, shell: windows });
	if (satisfies(parseVersion(current.stdout), required)) { return { env }; }
	const nodes = installedNodes(env, home);
	const match = nodes.find(node => node.version.join('.') === required.join('.')) ?? nodes.find(node => satisfies(node.version, required));
	if (!match) { return { env, missing: `v${required.join('.')}` }; }
	const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'PATH';
	return { env: { ...env, [key]: [match.bin, env[key]].filter(Boolean).join(path.delimiter) } };
}

export function idlePreparation() {
	return { status: 'idle', steps: preparationSteps.map(({ id, label }) => ({ id, label, status: 'pending' })), output: '' };
}

// Runs the checkout's documented setup with its pinned package manager; callers own consent and cancellation.
export async function prepareWorktree(root, { signal, onUpdate = () => { }, command = 'pnpm', env = process.env, home } = {}) {
	const state = { ...idlePreparation(), status: 'running', startedAt: Date.now() };
	const update = () => onUpdate(structuredClone(state));
	const append = text => {
		state.output = `${state.output}${text}`;
		if (state.output.length > outputLimit) { state.output = state.output.slice(-outputLimit); }
	};
	update();
	const node = checkoutNode(root, env, { home });
	if (node.missing) {
		state.status = 'failed';
		state.steps[0].status = 'failed';
		for (const later of state.steps.slice(1)) { later.status = 'skipped'; }
		state.error = `This checkout needs Node.js ${node.missing} or a newer release of the same major version, as pinned in .nvmrc. Install it with your Node.js version manager, then try again.`;
		update();
		return state;
	}
	env = node.env;
	for (const [index, step] of preparationSteps.entries()) {
		const current = state.steps[index];
		current.status = 'running';
		const started = Date.now();
		current.startedAt = started;
		update();
		const result = signal?.aborted ? {} : await new Promise(resolve => {
			const windows = process.platform === 'win32';
			let child;
			try {
				// A separate process group lets cancellation stop the package manager's own children too.
				child = spawn(command, step.args, {
					cwd: root, env, windowsHide: true, shell: windows, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'],
				});
			} catch (error) { resolve({ error }); return; }
			const stop = () => {
				if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) { return; }
				if (windows) { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).once('error', () => child.kill()); }
				else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
			};
			signal?.addEventListener('abort', stop, { once: true });
			const read = chunk => { append(chunk.toString()); update(); };
			child.stdout.on('data', read);
			child.stderr.on('data', read);
			let error;
			child.once('error', spawnError => { error = spawnError; if (child.pid === undefined) { signal?.removeEventListener('abort', stop); resolve({ error }); } });
			// The step settles only after the process exits, so a retry cannot overlap a cancelled run.
			child.once('close', (code, exitSignal) => { signal?.removeEventListener('abort', stop); resolve({ error, code, exitSignal }); });
		});
		current.durationMs = Date.now() - started;
		delete current.startedAt;
		if (signal?.aborted) {
			current.status = 'cancelled';
			state.status = 'cancelled';
			state.error = 'Preparation was cancelled.';
		} else if (result.error || result.code !== 0) {
			current.status = 'failed';
			state.status = 'failed';
			state.error = result.error?.code === 'ENOENT'
				? `${command} isn't available. Install the version pinned in this checkout's package.json, then try again.`
				: `${command} ${step.args.join(' ')} failed${result.error ? `: ${result.error.message}` : ` with exit code ${result.code ?? result.exitSignal}`}.`;
		} else {
			current.status = 'done';
			update();
			continue;
		}
		for (const later of state.steps.slice(index + 1)) { later.status = 'skipped'; }
		update();
		return state;
	}
	state.status = 'done';
	update();
	return state;
}
