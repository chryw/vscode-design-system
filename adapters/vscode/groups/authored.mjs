/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- Fixed no-build canvas modules execute directly in Node or the browser. */
import { documentSection, isRepositoryPath, parseDocument, withoutPresentationData } from '../../../model/documents.mjs';
import { parseSpecMetadata, readBook, readBookSource } from '../../../runtime/book.mjs';
import { isDeepStrictEqual } from 'node:util';
import { topicHeadings, topicPresentations } from '../topics.mjs';

export const bookRoot = '.github/skills/design-system/';
const requiredSections = {
	principles: ['practice'], typography: ['composition', 'emphasis', 'styles', 'metrics', 'families'],
	spacing: ['grouping', 'ownership', 'patterns', 'product', 'responsive', 'ramp'],
	shape: ['roles', 'scale'], size: ['glyphs', 'reference'], stroke: ['usage', 'reference'],
	layout: ['hierarchy', 'responsive'], elevation: ['tiers', 'anatomy', 'scenarios', 'shadows', 'guidance', 'role'],
	theming: ['guidance', 'comparison'], colors: ['usage', 'surfaces', 'accent', 'feedback', 'states', 'palette'],
};
// Front-matter `specimens` fields each chapter reads. `true` accepts the value as authored; an object or a one-item
// array checks nested keys, so a field no renderer reads fails instead of silently accumulating. Explicit copy fields
// (for example Typography `sampleText` or Elevation `scenarios`) remain readable for specifications that predate
// Markdown-derived copy.
const field = true;
const spacingRule = { selector: field, properties: field, file: field };
const specimenFields = {
	colors: { previews: { surfaces: field, accent: field, feedback: field, states: field }, roles: field, statusRoles: field },
	elevation: {
		construction: { labels: field, tokens: field, caption: field, parts: field },
		hosting: { labels: field, caption: field }, scenarios: field, shadowRoles: field,
	},
	spacing: {
		preview: { control: field, summary: field }, relationships: field, ownership: field,
		spacing: {
			patternsFile: field, responsiveFile: field, responsive: [spacingRule],
			// `heading` and `context` are the pre-anchor pattern fields; only `heading` is still read as a fallback.
			patterns: [{ id: field, rules: [spacingRule], heading: field, context: field }],
		},
	},
	typography: { composition: field, sampleText: field, baseline: field },
	shape: { contexts: [{ kind: field, label: field, token: field }] },
	theming: { specimen: field },
};
const specimenPresentations = {
	colors: 'foundations', elevation: 'foundations', spacing: 'foundations', shape: 'foundations',
	typography: 'typography', theming: 'theming',
};
// Motion spreads its specimens into the page descriptor; its reader validates nested shapes and limits section copy to
// `description`.
const motionSpecimenFields = Object.fromEntries(['textSource', 'sources', 'bindings', 'examples', 'intro', 'durationIntro',
	'durationNote', 'durations', 'curveNote', 'easings', 'analyses', 'properties', 'responses', 'recipes'].map(key => [key, field]));
const sectionCopyFields = { label: field, title: field, description: field };
const paragraphSections = {
	colors: ['usage', 'accent', 'feedback', 'states'],
	elevation: requiredSections.elevation,
	spacing: ['ownership', 'responsive', 'ramp'],
	typography: ['families'],
};

function checkFields(value, fields, path, file) {
	if (fields === field || value === undefined) { return; }
	if (Array.isArray(fields)) {
		if (Array.isArray(value)) { value.forEach((item, index) => checkFields(item, fields[0], `${path}[${index}]`, file)); }
		return;
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) { return; }
	for (const [key, child] of Object.entries(value)) {
		if (!Object.hasOwn(fields, key)) {
			throw new Error(`${file}: ${path}.${key} is not read by the Design System Explorer; remove it or move its copy into a Markdown subsection`);
		}
		checkFields(child, fields[key], `${path}.${key}`, file);
	}
}

function checkFrontMatter(spec) {
	if (spec.id === 'motion' && spec.presentation === 'motion') {
		checkFields(spec.specimens, motionSpecimenFields, 'specimens', spec.path);
		return;
	}
	checkFields(spec.specimens, specimenPresentations[spec.id] === spec.presentation ? specimenFields[spec.id] ?? {} : {}, 'specimens', spec.path);
	const patterns = spec.specimens?.spacing?.patterns;
	for (const [index, pattern] of (Array.isArray(patterns) ? patterns : []).entries()) {
		if (pattern?.context !== undefined && pattern.heading === undefined) {
			throw new Error(`${spec.path}: specimens.spacing.patterns[${index}].context is not read by the Design System Explorer; remove it or move its copy into a Markdown subsection`);
		}
	}
	// Without a presentation no section is bound, so section copy has no reader.
	const keys = boundSectionKeys(spec);
	checkFields(spec.sectionCopy, Object.fromEntries(keys.map(key => [key, {
		...sectionCopyFields,
		...(paragraphSections[spec.id]?.includes(key) ? { paragraphs: field } : {}),
	}])), 'sectionCopy', spec.path);
}

function boundSectionKeys(spec) {
	return spec.presentation === undefined || spec.presentation === 'guidance' && spec.id !== 'principles'
		? [] : requiredSections[spec.id] ?? [];
}

// Two-column specimen rows that a section's `###` subsections supply as `[heading, body]` when front matter omits them.
const subsectionRows = {
	spacing: { relationships: 'grouping', ownership: 'ownership' },
	colors: { roles: 'usage', statusRoles: 'feedback' },
};

export function contentPath(file) {
	if (typeof file !== 'string' || !/^(?:content|pages)\/[a-z0-9/-]+\.(?:json|md)$/.test(file)
		|| file.split('/').some(segment => !segment || segment === '.' || segment === '..')) {
		throw new Error(`Invalid book content path: ${file}`);
	}
	return `${bookRoot}${file}`;
}

export function sourcePath(file) {
	if (!isRepositoryPath(file) || !file.toLowerCase().endsWith('.md') || file.startsWith('.github/extensions/')) {
		throw new Error(`Invalid book source reference: ${file}`);
	}
	return file;
}

export function markdownSection(text, heading, file) {
	if (typeof heading !== 'string' || !heading.trim()) { throw new Error(`Invalid content heading in ${file}`); }
	const result = documentSection(parseDocument(text, { id: file }), { heading }).markdown;
	if (!result) { throw new Error(`Empty content section "${heading}" in ${file}`); }
	return result;
}

function chapterIntroduction(document) {
	const title = document.headings.find(heading => heading.level === 1);
	const start = title?.bodyOffset ?? 0;
	const first = document.headings.find(heading => heading.offset >= start);
	const preamble = document.markdown.slice(start, first?.startOffset).trim();
	const introduction = first?.title === 'Introduction' ? documentSection(document, { anchor: first.id }).markdown : '';
	return [preamble, introduction].filter(Boolean).join('\n\n');
}

/**
 * Returns the owning specification with its saved composition. The catalog keeps identity and placement; `specimens`
 * and `sectionCopy` are reread through the tracked reader so a saved front-matter edit refreshes its chapter.
 */
export function currentSpecification(read, topic, repository) {
	const spec = repository.projection.designSpecs.find(spec => spec.id === topic);
	if (!spec) { throw new Error(`Missing owning specification: ${topic}`); }
	const current = parseSpecMetadata(read(spec.path), spec.path, ['component', 'primitive', 'composite'].includes(spec.kind) ? 'component' : spec.kind);
	if (current.id !== spec.id || current.presentation !== spec.presentation) {
		throw new Error(`${spec.path}: identity or presentation changed; reload the checkout`);
	}
	const entries = value => Object.entries(value ?? {}).sort(([a], [b]) => a.localeCompare(b));
	if (JSON.stringify(entries(current.examples)) !== JSON.stringify(entries(spec.examples))) {
		throw new Error(`${spec.path}: example bindings changed; reload the checkout`);
	}
	const result = { ...spec, specimens: current.specimens, sectionCopy: current.sectionCopy };
	checkFrontMatter(result);
	return result;
}

export function readSpecification(read, topic, repository) {
	const spec = currentSpecification(read, topic, repository);
	if (spec.presentation === 'motion') {
		// Motion projects its selected headings and visual bindings separately; generic source sections would repeat them.
		return { documents: { [topic]: [{ file: spec.path, text: withoutPresentationData(read(spec.path)) }] } };
	}
	const document = parseDocument(read(spec.path), { id: spec.path, origin: 'product' });
	const specimens = resolveContent(spec.specimens ?? {}, read, { source: spec.path });
	const consumed = new Set();
	const collectReferences = value => {
		if (!value || typeof value !== 'object') { return; }
		if (Object.hasOwn(value, '$text')) {
			const reference = typeof value.$text === 'string' ? { heading: value.$text } : value.$text;
			if (!reference.file || reference.file === spec.path) { consumed.add(reference.heading); }
		} else { Object.values(value).forEach(collectReferences); }
	};
	collectReferences(spec.specimens);
	collectReferences(spec.sectionCopy);
	const required = boundSectionKeys(spec);
	const composed = required.length > 0;
	// The Explorer topic configuration binds sections and captions by heading text; `<a id>` anchors remain a legacy binding.
	const headings = topicHeadings(topic);
	const bindings = document.headings.flatMap(heading => {
		const key = required.find(key => heading.id === `${topic}-${key}` || heading.aliases.includes(`${topic}-${key}`)
			|| heading.level === 2 && headings.sections[key] === heading.title);
		return key ? [{ key, heading, id: `${topic}-${key}` }] : [];
	});
	const missing = required.find(key => !bindings.some(binding => binding.key === key));
	if (missing) {
		throw new Error(`${spec.path}: missing section "${missing}"; expected ## ${headings.sections[missing] ?? `heading with anchor ${topic}-${missing}`}`);
	}
	const sectionEnd = heading => document.headings.slice(document.headings.indexOf(heading) + 1)
		.find(item => item.level <= heading.level)?.startOffset ?? document.markdown.length;
	// A bound section's direct subsections can supply specimen copy. The configured caption subsection captions the
	// section's illustration, which renders at that position.
	const outlines = Object.fromEntries(bindings.map(({ key, heading }) => {
		const end = sectionEnd(heading);
		const children = document.headings.filter(item => item.offset > heading.offset && item.offset < end && item.level === heading.level + 1);
		return [key, {
			intro: document.markdown.slice(heading.bodyOffset, children[0]?.startOffset ?? end).trim(),
			children: children.map((child, index) => {
				const stop = children[index + 1]?.startOffset ?? end;
				return {
					heading: child, title: child.title, aliases: child.aliases, caption: child.aliases.includes(`${topic}-${key}-caption`) || headings.captions[key] === child.title,
					body: document.markdown.slice(child.bodyOffset, stop).trim(), markdown: document.markdown.slice(child.offset, stop).trim(),
				};
			}),
		}];
	}));
	// Legacy front matter supplies its own captions; configured captions are required only with configured specimens.
	const configured = isDeepStrictEqual(spec.specimens, topicPresentations[topic]?.specimens);
	for (const [key, title] of Object.entries(headings.captions)) {
		if (configured && outlines[key] && !outlines[key].children.some(child => child.caption)) {
			throw new Error(`${spec.path}: missing caption heading "### ${title}" under section "${key}"`);
		}
	}
	const taken = new Set();
	const take = child => { taken.add(child.heading); return child; };
	for (const outline of Object.values(outlines)) { outline.children.filter(child => child.caption).forEach(take); }
	for (const [field, key] of Object.entries(subsectionRows[topic] ?? {})) {
		if (composed && specimens[field] === undefined && outlines[key]?.children.length) {
			specimens[field] = outlines[key].children.map(child => [take(child).title, child.body]);
		}
	}
	if (composed && topic === 'spacing') {
		const patternHeadings = new Set((spec.specimens?.spacing?.patterns ?? []).map(pattern => pattern?.heading));
		// Legacy documents keep pattern copy in separate major headings.
		patternHeadings.forEach(heading => consumed.add(heading));
		for (const child of outlines.patterns?.children ?? []) {
			if (patternHeadings.has(child.title) || child.aliases.some(alias => /^spacing-pattern-[a-z0-9-]+$/.test(alias))) { take(child); }
		}
	}
	if (composed && topic === 'typography') { deriveTypography(specimens, outlines, take, headings); }
	if (composed && topic === 'elevation') { deriveElevation(specimens, outlines, take, headings); }
	// A heading whose own body is empty and whose every subheading supplies specimen or section copy only holds that copy.
	const holdsConsumedCopy = heading => {
		const index = document.headings.indexOf(heading);
		const end = document.headings.findIndex((item, at) => at > index && item.level <= heading.level);
		const children = document.headings.slice(index + 1, end < 0 ? undefined : end);
		return children.length > 0 && children.every(child => consumed.has(child.title))
			&& !document.markdown.slice(heading.bodyOffset, children[0].startOffset).trim();
	};
	// Subsections render with their bound section, so their anchors do not select separate guidance.
	const unbound = document.headings.filter(heading => !bindings.some(binding => binding.heading === heading
		|| heading.offset > binding.heading.offset && heading.offset < sectionEnd(binding.heading))
		&& heading.level > 1 && heading.title !== 'Introduction');
	const guidance = unbound.filter(heading => heading.level === 2
		&& (!composed || !consumed.has(heading.title) && !holdsConsumedCopy(heading)));
	const sourceSections = guidance.map(heading => ({
		...documentSection(document, { anchor: heading.id }),
		sectionId: heading.aliases[0] ?? `${topic}-${heading.id}`,
		aliases: heading.aliases.slice(1),
		...(bindings.find(binding => binding.heading.offset > heading.offset)
			? { before: bindings.find(binding => binding.heading.offset > heading.offset).id } : {}),
	}));
	// `sectionCopy.<key>.title` replaces the rendered heading; `label` is the compact outline entry for that section.
	const labels = {};
	const authoredSections = Object.fromEntries(bindings.map(({ key, heading }) => {
		const section = documentSection(document, { anchor: heading.id });
		const { label, ...copy } = resolveContent(spec.sectionCopy?.[key] ?? {}, read, { source: spec.path });
		for (const [field, value] of [['label', label], ['title', copy.title]]) {
			if (value !== undefined && (typeof value !== 'string' || !value.trim())) {
				throw new Error(`${spec.path}: sectionCopy.${key}.${field} must be non-empty text`);
			}
		}
		labels[key] = label ?? copy.title ?? section.title;
		return [key, { title: section.title, ...composeSection(outlines[key], section.markdown, taken),
			source: { ...section.source, anchor: section.anchor }, ...copy }];
	}));
	const authored = {
		...specimens,
		version: 1, id: topic, status: 'book-authored', markdownSource: spec.path,
		intro: chapterIntroduction(document), sections: authoredSections,
		sectionIds: Object.fromEntries(bindings.map(({ key, id }) => [key, id])),
	};
	if (composed) { validateChapter(authored, topic, sourceSections.length > 0); }
	return {
		documents: { [topic]: [{ file: spec.path, text: withoutPresentationData(read(spec.path)) }] },
		page: {
			version: 1, id: topic, renderer: spec.presentation ?? 'guidance', source: spec.path,
			sources: [{ file: spec.path }],
			sections: [
				...bindings.map(({ key, heading, id }) => ({ key, id, title: labels[key], offset: heading.offset,
					aliases: heading.aliases.filter(alias => alias !== id) })),
				...sourceSections.map(section => ({ id: section.sectionId, title: section.title,
					offset: document.headings.find(heading => heading.id === section.anchor).offset })),
			].sort((a, b) => a.offset - b.offset).map(({ offset, ...section }) => section),
		},
		authored,
		sourceSections,
	};
}

/**
 * Without consumed subsections, a section renders whole. Otherwise its introduction and remaining subsections render
 * in Markdown order: those before the caption precede the illustration and the rest follow it.
 */
function composeSection(outline, markdown, taken) {
	if (!outline.children.some(child => taken.has(child.heading))) { return { description: markdown, paragraphs: [] }; }
	const at = outline.children.findIndex(child => child.caption);
	const kept = children => children.filter(child => !taken.has(child.heading)).map(child => child.markdown);
	return {
		description: [outline.intro, ...kept(at < 0 ? outline.children : outline.children.slice(0, at))].filter(Boolean).join('\n\n'),
		paragraphs: at < 0 ? [] : kept(outline.children.slice(at + 1)),
		...(at < 0 ? {} : { caption: outline.children[at].body }),
	};
}

function deriveTypography(specimens, outlines, take, headings) {
	const sample = outlines.styles?.children.find(child => child.title === headings.sampleText || child.aliases.includes('typography-sample-text'));
	if (specimens.sampleText === undefined && sample) { specimens.sampleText = take(sample).body; }
	const baseline = outlines.metrics?.children.find(child => child.title === headings.baseline || child.aliases.includes('typography-baseline'));
	if (specimens.baseline === undefined && baseline) { specimens.baseline = take(baseline).body; }
	const composition = specimens.composition;
	if (!Array.isArray(composition) && Array.isArray(composition?.tokens) && outlines.composition) {
		const examples = outlines.composition.children.filter(child => !child.caption);
		if (composition.tokens.length !== examples.length) {
			throw new Error('Typography composition needs one Markdown subsection per token');
		}
		specimens.composition = composition.tokens.map((token, index) => [token, take(examples[index]).body]);
	}
}

/**
 * Derives Elevation's diagram copy from its Markdown: construction cues pair in order with their token lists, each
 * scenario leads with its relationship summary, and configured shadow headings (or legacy `elevation-shadow-<id>`
 * anchors) select shadow-role notes.
 */
function deriveElevation(specimens, outlines, take, headings) {
	const { anatomy, role, scenarios, shadows } = outlines;
	const caption = outline => outline?.children.find(child => child.caption)?.body;
	const construction = specimens.construction;
	if (construction && !construction.parts && Array.isArray(construction.tokens) && anatomy) {
		const cues = anatomy.children.filter(child => !child.caption);
		const { tokens, ...rest } = construction;
		specimens.construction = { ...rest, caption: rest.caption ?? caption(anatomy),
			parts: tokens.map((list, index) => cues[index] && { title: take(cues[index]).title, description: cues[index].body, tokens: list }) };
	}
	if (specimens.hosting && specimens.hosting.caption === undefined) {
		specimens.hosting = { ...specimens.hosting, caption: caption(role) };
	}
	if (!specimens.scenarios && scenarios) {
		specimens.scenarios = scenarios.children.filter(child => !child.caption).map(child => {
			const [summary, ...rest] = take(child).body.split(/\n\s*\n/);
			return { id: headings.scenarios?.[child.title] ?? child.aliases[0]?.replace(/^elevation-/, '') ?? child.heading.id, title: child.title,
				caption: summary, description: rest.join('\n\n') };
		});
	}
	if (!specimens.shadowRoles && shadows) {
		specimens.shadowRoles = shadows.children.filter(child => !child.caption).flatMap(child => {
			const id = headings.shadows?.[child.title]
				?? child.aliases.map(alias => alias.match(/^elevation-shadow-(?<id>[a-z0-9]+)$/)?.groups.id).find(Boolean);
			return id ? [{ id, description: take(child).body }] : [];
		});
		const unmatched = Object.entries(headings.shadows ?? {}).find(([, id]) => !specimens.shadowRoles.some(role => role.id === id));
		if (unmatched && !shadows.children.some(child => child.aliases.some(alias => alias.startsWith('elevation-shadow-')))) {
			throw new Error(`Missing Elevation shadow heading "### ${unmatched[0]}"`);
		}
	}
}

export function resolveContent(value, read, { source } = {}) {
	if (source !== undefined) { sourcePath(source); }
	return resolveContentValue(value, read, 0, source);
}

function resolveContentValue(value, read, depth, source) {
	if (depth > 20) { throw new Error('Book content nesting exceeds the supported depth'); }
	if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) { return value; }
	if (Array.isArray(value)) { return value.map(item => resolveContentValue(item, read, depth + 1, source)); }
	if (!value || typeof value !== 'object') { throw new Error('Invalid book content value'); }
	if (Object.hasOwn(value, '$text')) {
		const reference = typeof value.$text === 'string' ? { file: source, heading: value.$text }
			: value.$text && typeof value.$text === 'object' ? { file: source, ...value.$text } : value.$text;
		if (Object.keys(value).length !== 1 || !reference || typeof reference !== 'object'
			|| Object.keys(reference).some(key => !['file', 'heading', 'paragraph', 'list'].includes(key))
			|| typeof reference.file !== 'string' || !reference.file.endsWith('.md')
			|| reference.paragraph !== undefined && (!Number.isInteger(reference.paragraph) || reference.paragraph < 0)
			|| reference.list !== undefined && reference.list !== true
			|| reference.list && reference.paragraph !== undefined) {
			throw new Error('Invalid Markdown content reference');
		}
		const file = reference.file.startsWith('content/') ? contentPath(reference.file) : sourcePath(reference.file);
		const text = markdownSection(read(file), reference.heading, file);
		if (reference.list) {
			const rows = text.split('\n').filter(line => line.trim());
			if (!rows.length || rows.some(line => !line.startsWith('- '))) {
				throw new Error(`Content section is not a list: ${file}, ${reference.heading}`);
			}
			return rows.map(line => line.slice(2));
		}
		if (reference.paragraph === undefined) { return text; }
		const paragraph = text.split(/\n\s*\n/)[reference.paragraph];
		if (!paragraph) { throw new Error(`Missing content paragraph: ${file}, ${reference.heading}, ${reference.paragraph}`); }
		return paragraph;
	}
	if (Object.keys(value).some(key => key.startsWith('$') || ['__proto__', 'constructor', 'prototype'].includes(key))) {
		throw new Error('Unsupported book content binding');
	}
	return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveContentValue(child, read, depth + 1, source)]));
}

export function readContent(read, file) {
	const value = JSON.parse(read(contentPath(file)));
	if (value?.version !== 1 || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error(`Invalid book content version: ${file}`);
	}
	const { textSource, ...content } = value;
	return resolveContent(content, read, { source: textSource });
}

function validateChapter(authored, topic, hasGuidance) {
	const text = value => typeof value === 'string' && value.trim().length > 0;
	const rows = (value, columns) => Array.isArray(value) && value.length > 0
		&& value.every(row => Array.isArray(row) && row.length === columns && row.every(text));
	if (authored.id !== topic || authored.status !== 'book-authored' || typeof authored.intro !== 'string' || !authored.sections || Array.isArray(authored.sections)
		|| typeof authored.sections !== 'object' || (requiredSections[topic] ?? []).some(id => !authored.sections[id])
		|| Object.values(authored.sections).some(section => !section || !text(section.title) || !text(section.description)
			|| !Array.isArray(section.paragraphs) || !section.paragraphs.every(text))
		|| topic === 'typography' && (!text(authored.sampleText) || !text(authored.baseline) || !rows(authored.composition, 2))
		|| topic === 'spacing' && (!rows(authored.relationships, 2) || !rows(authored.ownership, 2) || !text(authored.preview?.control) || !text(authored.preview?.summary))
		|| topic === 'shape' && (!Array.isArray(authored.contexts) || !authored.contexts.length || authored.contexts.some(context =>
			!context || !['control', 'contained', 'overlay'].includes(context.kind) || !text(context.label) || !text(context.token)))
		|| topic === 'elevation' && (!text(authored.markdownSource)
			|| !authored.construction || !text(authored.construction.caption) || !rows([authored.construction.labels], 3)
			|| !Array.isArray(authored.construction.parts) || !authored.construction.parts.length
			|| authored.construction.parts.some(part => !part || !text(part.title) || !text(part.description)
				|| !Array.isArray(part.tokens) || !part.tokens.length || !part.tokens.every(text))
			|| !authored.hosting || !text(authored.hosting.caption) || !rows([authored.hosting.labels], 4)
			|| !Array.isArray(authored.scenarios) || !authored.scenarios.length
			|| authored.scenarios.some(scenario => !scenario || !/^[a-z0-9-]+$/.test(scenario.id)
				|| !text(scenario.title) || !text(scenario.description) || !text(scenario.caption))
			|| !Array.isArray(authored.shadowRoles) || !authored.shadowRoles.length
			|| authored.shadowRoles.some(role => !role || !/^[a-z0-9]+$/.test(role.id) || !text(role.description)))
		|| topic === 'theming' && !text(authored.specimen)
		|| topic === 'colors' && (!rows(authored.roles, 2) || !rows(authored.statusRoles, 2)
			|| !['surfaces', 'accent', 'feedback', 'states'].every(id => rows([authored.previews?.[id]], 2)))
		|| (topic === 'content' || topic === 'accessibility' && !hasGuidance) && (!Array.isArray(authored.headingOrder) || !authored.headingOrder.length || !authored.headingOrder.every(text))) {
		throw new Error(`Invalid authored chapter: ${topic}`);
	}
}

export function readPage(read, topic, book) {
	const manifest = book ?? readBookSource(file => read(`${bookRoot}${file}`))?.book ?? readBook();
	if (manifest?.version !== 1 || !Array.isArray(manifest.topics) || manifest.topics.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
		throw new Error('Invalid book manifest');
	}
	const topics = topic === 'components' && manifest.components
		? [{ page: manifest.components.page, renderer: 'components' }]
		: manifest.topics.filter(item => item.section === topic);
	const bindings = new Set(topics.map(item => item.page));
	if (!topics.length || bindings.size !== 1) { throw new Error(`Missing or conflicting page binding: ${topic}`); }
	const [binding] = bindings;
	let page = JSON.parse(read(contentPath(binding)));
	const composed = typeof page?.source === 'string';
	if (composed) {
		if (page.sources === undefined) { page.sources = []; }
		if (page.sections === undefined) { page.sections = []; }
	}
	if (page?.version !== 1 || page.id !== topic || typeof page.renderer !== 'string'
		|| topics.some(topic => topic.renderer !== page.renderer)
		|| !Array.isArray(page.sources) || page.sources.some(item => !item || typeof item.file !== 'string'
			|| item.heading !== undefined && typeof item.heading !== 'string'
			|| Object.keys(item).some(key => !['file', 'heading'].includes(key)))
		|| !Array.isArray(page.sections) || page.sections.some(item => !item || typeof item.id !== 'string'
			|| !/^[a-z][a-z0-9-]*$/.test(item.id) || (!composed || !item.heading) && (typeof item.title !== 'string' || !item.title))
		|| new Set(page.sections.map(item => item.id)).size !== page.sections.length
		|| (composed ? !page.content || typeof page.content !== 'object' || Array.isArray(page.content)
			: typeof page.content !== 'string' || !page.content.startsWith('content/') || !page.content.endsWith('.json'))) {
		throw new Error(`Invalid book page: ${topic}`);
	}
	if (composed && ['version', 'id', 'status', 'intro', 'sections', 'markdownSource', 'sectionIds'].some(key => Object.hasOwn(page.content, key))) {
		throw new Error(`Page content must not duplicate source guidance: ${topic}`);
	}
	for (const reference of page.sources) {
		const file = sourcePath(reference.file);
		const text = read(file);
		if (reference.heading !== undefined) { markdownSection(text, reference.heading, file); }
	}
	let authored;
	if (composed) {
		const file = sourcePath(page.source);
		const document = parseDocument(read(file), { id: file, origin: 'product' });
		const sections = {};
		const sectionIds = {};
		const normalized = page.sections.map(section => {
			if (typeof section.key !== 'string' || !/^[a-z][a-z0-9-]*$/.test(section.key)
				|| Object.hasOwn(sections, section.key) || typeof section.heading !== 'string'
				|| Object.keys(section).some(key => !['id', 'key', 'heading', 'title', 'label', 'aliases', 'description', 'paragraphs'].includes(key))
				|| section.title !== undefined && (typeof section.title !== 'string' || !section.title.trim())
				|| section.label !== undefined && (typeof section.label !== 'string' || !section.label.trim())
				|| section.description !== undefined && (!section.description || typeof section.description !== 'object' || !Object.hasOwn(section.description, '$text'))
				|| section.paragraphs !== undefined && (!Array.isArray(section.paragraphs)
					|| section.paragraphs.some(paragraph => !paragraph || typeof paragraph !== 'object' || !Object.hasOwn(paragraph, '$text')))
				|| section.aliases !== undefined && (!Array.isArray(section.aliases)
					|| section.aliases.some(alias => typeof alias !== 'string' || !/^[a-z][a-z0-9-]*$/.test(alias)))) {
				throw new Error(`Invalid authored section binding: ${topic}`);
			}
			const excerpt = documentSection(document, { heading: section.heading });
			const text = resolveContent({ description: section.description ?? excerpt.markdown, paragraphs: section.paragraphs ?? [] }, read, { source: file });
			sections[section.key] = { title: section.title ?? excerpt.title, ...text, source: excerpt.source };
			sectionIds[section.key] = section.id;
			return { ...section, title: section.label ?? section.title ?? excerpt.title };
		});
		const anchors = normalized.flatMap(section => [section.id, ...(section.aliases ?? [])]);
		if (new Set(anchors).size !== anchors.length) { throw new Error(`Duplicate chapter section anchor: ${topic}`); }
		authored = { ...resolveContent(page.content, read, { source: file }),
			version: 1, id: topic, status: 'book-authored', markdownSource: file,
			intro: chapterIntroduction(document), sections, sectionIds };
		page = { ...page, sections: normalized };
	} else {
		authored = readContent(read, page.content);
	}
	if (topic === 'elevation' && page.source !== authored.markdownSource && !page.sources.some(reference => reference.file === authored.markdownSource)) {
		throw new Error(`Elevation Markdown source must be listed in page sources: ${authored.markdownSource}`);
	}
	const sourceBindings = page.guidance ?? [];
	if (!Array.isArray(sourceBindings) || sourceBindings.length > 20 || new Set(sourceBindings.map(binding => binding?.id)).size !== sourceBindings.length) {
		throw new Error(`Invalid source-section bindings: ${topic}`);
	}
	const sourceSections = sourceBindings.map(binding => {
		if (!binding || typeof binding.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(binding.id)
			|| binding.file !== undefined && typeof binding.file !== 'string'
			|| (binding.file ?? page.source) === undefined || binding.title !== undefined && typeof binding.title !== 'string'
			|| binding.before !== undefined && (typeof binding.before !== 'string' || !/^[a-z][a-z0-9-]*$/.test(binding.before))
			|| Object.keys(binding).some(key => !['id', 'file', 'heading', 'anchor', 'title', 'before'].includes(key))) {
			throw new Error(`Invalid source-section binding in ${topic}`);
		}
		const source = binding.file ?? page.source;
		const file = typeof source === 'string' && source.startsWith('content/') ? contentPath(source) : sourcePath(source);
		const document = documentSection(parseDocument(read(file), { id: file }), binding);
		return { ...document, sectionId: binding.id, title: binding.title ?? document.title, before: binding.before };
	});
	validateChapter(authored, topic, sourceSections.length > 0);
	return { page, authored, sourceSections };
}
