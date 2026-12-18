/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- Fixed no-build canvas modules execute directly in Node or the browser. */
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createReferenceModel } from './reference-model.mjs';
import { readProvenance } from './provenance.mjs';
import { contained, sessionToolPath } from '../../runtime/paths.mjs';
import { liveExamplesPrepared, prepareWorktree } from './preparation.mjs';
import { documentView } from '../../model/documents.mjs';
import { createTopicResources } from './topic-resources.mjs';
import { exampleControls } from '../../model/components.mjs';

function isCheckoutRoot(root) {
	return existsSync(path.join(root, 'src/vs/base/common/lifecycle.ts'))
		|| existsSync(path.join(root, 'src/vs/platform/theme/common/sizes/baseSizes.ts'));
}

export function canonicalRoot(root) {
	const result = realpathSync(root);
	if (!isCheckoutRoot(result)) {
		throw new Error('Select a VS Code checkout');
	}
	return result;
}

export function checkoutForWorkspace(workspace) {
	const directory = realpathSync(workspace);
	for (let candidate = directory; ; candidate = path.dirname(candidate)) {
		if (isCheckoutRoot(candidate)) { return candidate; }
		if (lstatSync(path.join(candidate, '.git'), { throwIfNoEntry: false }) || path.dirname(candidate) === candidate) {
			return directory;
		}
	}
}

export const vscodeAdapter = {
	canonicalRoot,
	sourcePath(root, file, bookRoot) {
		const prefix = `${path.relative(root, bookRoot).split(path.sep).join('/')}/`;
		return typeof file === 'string' && file.startsWith(prefix) ? contained(bookRoot, file.slice(prefix.length)) : contained(root, file);
	},
	readTopic: (...args) => readTopic(...args),
	readProvenance,
	loadFixtureCatalog: async (...args) => (await import('./fixtures.mjs')).loadFixtureCatalog(...args),
	liveExamplesPrepared,
	prepareWorktree,
};

const loaders = {
	sizes: () => import('./groups/sizes.mjs'), typography: () => import('./groups/typography.mjs'),
	themes: () => import('./groups/themes.mjs'), icons: () => import('./groups/icons.mjs'),
	guidance: () => import('./groups/guidance.mjs'), philosophy: () => import('./groups/philosophy.mjs'),
	elevation: () => import('./groups/elevation.mjs'), motion: () => import('./groups/motion.mjs'),
	components: () => import('./groups/components.mjs'), spacing: () => import('./groups/spacing.mjs'),
	colorUsage: () => import('./groups/color-usage.mjs'),
	designTokens: () => import('./groups/design-tokens.mjs'),
	motionAppearance: () => import('./groups/motion-appearance.mjs'),
	documents: () => import('./groups/documents.mjs'),
	sourceDocuments: () => import('./groups/source-documents.mjs'),
};
export async function readTopic(store, id, settings) {
	const { sections, getTopic, projection } = store.repository;
	const entry = getTopic(id);
	const section = entry.section;
	const group = (name, args = []) => store.group(name, args, async context => (await loaders[name]()).load(context, ...args));
	const dependencies = [];
	const use = async (name, args) => {
		store.declare(id, store.key(name, args));
		const result = await group(name, args);
		dependencies.push(result);
		return result.value;
	};
	// Empty fields are structural adapters for retained templates, not invented source defaults.
	const data = {
		sections, sizes: [], colors: [], themes: [], themeGallery: [], icons: [], motion: [],
		catalog: store.repository.catalog, repositoryReferences: projection.references,
		topicReferences: entry.references,
		typography: { tokens: [], families: [] }, elevation: { cssShadows: [], shadowUsage: [] },
		documents: {}, controls: [], theme: { id: settings.theme }, chain: [],
		view: { section, controlId: entry.controlId ?? '', ...settings }, controlGaps: [],
		codiconFontAvailable: existsSync(sessionToolPath('@vscode/codicons/dist/codicon.ttf')),
	};
	const authored = projection.mode === 'authored';
	const specification = authored && projection.designSpecs.find(spec => spec.id === (section === 'components' ? entry.controlId : section));
	data.examples = specification ? exampleControls(specification) : [];
	const generic = authored && entry.rendererKind === 'guidance' && section !== 'principles';
	data.genericGuidance = generic;
	if (projection.mode !== 'basic' && (!authored || section !== 'components')) {
		Object.assign(data, await use('guidance', [section]));
	}
	if (!generic) {
		if (['typography', 'spacing', 'shape', 'size', 'stroke', 'tokens', 'layout', 'elevation'].includes(section)) {
			Object.assign(data, await use('sizes'));
		}
		if (section === 'typography' || section === 'tokens') {
			Object.assign(data, await use('typography', [data.sizes]));
			if (section === 'tokens') {
				data.sizes = [...data.sizes, ...data.typography.tokens.filter(item => !data.sizes.some(token => token.id === item.id))];
			}
		}
		if (['colors', 'theming', 'tokens'].includes(section)) {
			Object.assign(data, await use('themes', [settings.theme, settings.compareTheme, section === 'colors']));
		}
		if (section === 'tokens') { Object.assign(data, await use('designTokens', [data.theme, data.colors])); }
		if (section === 'colors') { Object.assign(data, await use('colorUsage')); }
		if (section === 'iconography' || section === 'size') {
			Object.assign(data, await use('icons', [section === 'size']));
		}
		if (section === 'principles') { Object.assign(data, await use('philosophy')); }
		if (section === 'spacing') { Object.assign(data, await use('spacing')); }
		if (section === 'shape' || section === 'tokens') { Object.assign(data, await use('elevation')); }
		if (section === 'elevation') {
			const palettes = [];
			for (const { id, label } of store.repository.corePaletteThemes) {
				const { theme, colors } = await use('themes', [id, id, false, false]);
				palettes.push({ theme, colors, label });
			}
			Object.assign(data, await use('elevation', [palettes]));
		}
		if (section === 'motion') {
			Object.assign(data, await use('motion'));
			if (data.motionDocumentation.status === 'defined') {
				Object.assign(data, await use('sizes'));
				Object.assign(data, await use('typography', [data.sizes]));
				const palettes = await use('themes', ['Dark 2026', 'Light Modern', false, false]);
				Object.assign(data, await use('icons', [['play', 'debug-pause', 'debug-restart', 'loading']]));
				Object.assign(data, await use('motionAppearance', [palettes.theme, palettes.colors, palettes.comparison.theme, palettes.comparison.colors]));
			}
		}
	}
	if (section === 'components') { Object.assign(data, await use('components', [entry.controlId])); }
	if (section === 'documentation') { data.library = documentView(await use('documents'), settings); }
	const primarySource = data.controls[0]?.docs.design?.id ?? data.motionDocumentation?.page.source ?? data.page?.source ?? data.page?.sources?.[0]?.file;
	const sourceDocuments = [...new Set(dependencies.flatMap(item => item.files))].filter(file => file.endsWith('.md'))
		.sort((a, b) => Number(b === primarySource) - Number(a === primarySource));
	if (section !== 'documentation') { Object.assign(data, await use('sourceDocuments', [sourceDocuments])); }
	data.primarySourceDocument = data.sourceDocuments?.find(document => document.id === primarySource);
	data.sourceFiles = [...new Set(dependencies.flatMap(item => item.files))];
	if (data.library?.document) { data.sourceFiles.push(data.library.document.source.file); }
	data.reference = createReferenceModel(data, authored || ['components', 'tokens', 'accessibility', 'content', 'patterns', 'documentation'].includes(section) ? [] : [section]);
	if (['spacing', 'layout'].includes(section)) { data.sizes = data.sizes.filter(token => token.category === 'spacing'); }
	if (section === 'shape') { data.sizes = data.sizes.filter(token => token.id.startsWith('cornerRadius.')); }
	if (section === 'size') { data.sizes = data.sizes.filter(token => token.id.startsWith('codiconFontSize')); }
	if (section === 'stroke') { data.sizes = data.sizes.filter(token => token.id === 'strokeThickness'); }
	if (section === 'typography') { data.sizes = data.sizes.filter(token => token.category === 'typography'); }
	data.resources = createTopicResources(data);
	return { data, dependencies: dependencies.map(item => ({ key: item.key, revision: item.revision })) };
}
