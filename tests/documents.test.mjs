/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- Tests for the no-build document contract. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { documentExcerpt, documentSection, documentView, markdownLines, parseDocument, resolveDocumentReference, selectDocuments } from '../model/documents.mjs';
import { initialView, readViewURL, validateViewFields, viewProperties, writeViewURL } from '../model/view-state.mjs';
import { DocumentLibrary } from '../runtime/documents.mjs';
import { createExplorer } from '../runtime/server.mjs';
import { readPage, readSpecification, resolveContent } from '../adapters/vscode/groups/authored.mjs';
import { repository } from './repository-helpers.mjs';
import { canvasRoot as packageRoot, checkoutRoot as root, createDocumentCheckout as checkout } from './document-helpers.mjs';

test('documents preserve source metadata, scoped headings, fences, and stable duplicate anchors', () => {
	const text = '---\napplyTo: "**/*.css"\n---\n# Guide\n\n<a id="choice"></a>\n## Choosing\n\nFirst.\n\n### Detail\n\nNested.\n\n```md\n## Not a heading\n```\n\n## Choosing\n\nSecond.\n';
	const document = parseDocument(text, { id: 'src/vs/feature/DESIGN.md', origin: 'product' });
	const section = documentSection(document, { anchor: 'choice' });
	assert.deepEqual({
		title: document.title, metadata: document.metadata,
		headings: document.headings.map(({ id, line }) => [id, line]),
		section: { title: section.title, line: section.source.line, nested: section.markdown.includes('### Detail'), second: section.markdown.includes('Second.') },
	}, {
		title: 'Guide', metadata: 'applyTo: "**/*.css"',
		headings: [['guide', 4], ['choosing', 7], ['detail', 11], ['choosing-1', 19]],
		section: { title: 'Choosing', line: 7, nested: true, second: false },
	});
	assert.throws(() => documentSection(document, { heading: 'Choosing' }), /Expected one section/);
	assert.throws(() => documentSection(document, { anchor: 'missing' }), /Expected one section/);
	assert.equal(parseDocument('---\n\nOrdinary Markdown.\n', { id: 'plain.md' }).markdown.includes('Ordinary Markdown'), true);
});

test('a heading owns its preceding anchors, not the previous section', () => {
	const document = parseDocument('# Guide\n\n## First\n\nFirst body.\n\n<a id="stable-second"></a>\n\n## Second\n\nSecond body.\n', { id: 'guide.md' });
	assert.deepEqual([
		documentSection(document, { anchor: 'first' }).markdown,
		documentSection(document, { anchor: 'stable-second' }).markdown,
	], ['First body.', 'Second body.']);
});

test('fence suffix text does not expose literal headings or references', () => {
	const document = parseDocument('# Guide\n\n```\n``` not a close\n## Literal\n[Literal](missing.md)\n```  \n\n## Actual\n[Actual](actual.md)\n');
	assert.deepEqual({
		headings: document.headings.map(heading => heading.id),
		references: document.references.map(reference => reference.target),
	}, { headings: ['guide', 'actual'], references: ['actual.md'] });
});

test('heading identifiers match GitHub links to the same Markdown', () => {
	const document = parseDocument('# Guide\n\n## 9. Text overflow & ellipsis\n\n## Signals, sounds & `announcements`\n', { id: 'guide.md' });
	assert.deepEqual(document.headings.map(heading => heading.id), ['guide', '9-text-overflow--ellipsis', 'signals-sounds--announcements']);
});

test('container fences and literal markers do not hide subsequent document headings', () => {
	const marker = '<!-- design-example: actions -->';
	const text = `# Guide\n\n- A list item\n${marker}\n\n${marker}\n\n1. Outer\n   - ~~~html\n     ${marker}\n     ## Literal\n     ~~~\n\n> \`\`\`md\n> ${marker}\n> ## Quoted code\n> \`\`\`\n\n    ${marker}\n    ## Indented code\n\n## Actual\n\n${marker}\n\n~~~html\n${marker}\n~~~\n\n## Last\n`;
	const blocks = markdownLines(text.split('\n'));
	assert.deepEqual({
		headings: parseDocument(text).headings.map(heading => heading.title),
		live: blocks.filter(block => block.kind === 'text' && !block.nested && block.content === marker).length,
		literal: blocks.filter(block => block.content.trim() === marker && (block.nested || block.kind === 'code')).length,
	}, { headings: ['Guide', 'Actual', 'Last'], live: 2, literal: 5 });
});

test('only top-level comments bind examples after tight and loose list blocks', () => {
	const marker = '<!-- design-example: actions -->';
	const cases = [
		[`- item\n${marker}`, 0],
		[`- item\n\n${marker}`, 1],
		[`1. item\n${marker}`, 0],
		[`1. item\n\n${marker}`, 1],
		[`- outer\n  - inner\n    ${marker}\n\n${marker}`, 1],
		[`- outer\n  - inner\n\n  ${marker}\n\n${marker}`, 1],
		[`- ~~~\n  ${marker}\n  ~~~\n${marker}`, 1],
		[`1. ~~~\n   ${marker}\n   ~~~\n\n${marker}`, 1],
		[`- item\n\n  continued\n${marker}`, 1],
		[`> item\n> ${marker}\n\n${marker}`, 1],
		[`>> ~~~\n>> ${marker}\n>> ~~~\n\n${marker}`, 1],
		[`    ${marker}\n\n${marker}`, 1],
		[`\t${marker}\n\n   ${marker}`, 1],
	];
	assert.deepEqual(cases.map(([text]) => markdownLines(text.split('\n'))
		.filter(block => block.kind === 'text' && !block.nested && block.content.trim() === marker).length),
	cases.map(([, expected]) => expected));
	const document = parseDocument('- [List](list.md)\n\n> [Quote](quote.md)\n\n- ~~~\n  [Code](code.md)\n  ~~~\n\n## After\n');
	assert.deepEqual({ headings: document.headings.map(heading => heading.title), links: document.references.map(reference => reference.target) },
		{ headings: ['After'], links: ['list.md', 'quote.md'] });
	assert.deepEqual(parseDocument(`- ~~~\n  ## Literal\n\n## After list\n\n> ~~~\n> ## Literal quote\n\n## After quote\n`).headings.map(heading => heading.title),
		['After list', 'After quote']);
	const continued = parseDocument('- Preserve the\n  complete list item.\n- Another item.\n\n## After\n\n[Source](source.md)');
	assert.deepEqual({ headings: continued.headings.map(({ title, line }) => [title, line]), references: continued.references.map(reference => reference.target) },
		{ headings: [['After', 5]], references: ['source.md'] });
});

test('indented comments continue paragraphs and quotes while a subsequent top-level example stays live', () => {
	const marker = '<!-- design-example: actions -->';
	const prefixes = ['Paragraph', '> quoted', '- item', '1. item', '- outer\n  - inner'];
	const actual = prefixes.flatMap(prefix => [0, 1, 2, 3].map(indent => {
		const text = `${prefix}\n${' '.repeat(indent)}${marker}\n\n${marker}`;
		return markdownLines(text.split('\n')).filter(block => block.kind === 'text' && !block.nested && block.content.trim() === marker).length;
	}));
	assert.deepEqual(actual, [2, 1, 1, 1, 2, 1, 1, 1, ...Array(12).fill(1)]);
});

test('standalone example comments in a top-level HTML block match the validator', () => {
	const text = '<div>\n<!-- design-example: actions -->\n<!-- design-example: details -->\n</div>\n\n<!-- outer\n<!-- design-example: literal -->\n-->';
	const blocks = markdownLines(text.split('\n'));
	assert.deepEqual(blocks.filter(block => block.content.includes('design-example:')).map(({ content, nested }) => ({ content, nested })), [
		{ content: '<!-- design-example: actions -->', nested: false },
		{ content: '<!-- design-example: details -->', nested: false },
		{ content: '<!-- design-example: literal -->', nested: true },
	]);
});

test('fenced code retains literal tabs after removing only its container indentation', () => {
	assert.deepEqual([
		markdownLines(['```js', '\tconst x = 1;', '```'])[1].content,
		markdownLines(['- ```js', '  \tconst x = 1;', '  ```'])[1].content,
		markdownLines(['> ```js', '> \tconst x = 1;', '> ```'])[1].content,
	], ['\tconst x = 1;', '\tconst x = 1;', '\tconst x = 1;']);
	assert.deepEqual(markdownLines(['    ```js', '    \tconst x = 1;', '    ```']).map(({ kind, content }) => ({ kind, content })), [
		{ kind: 'code', content: '```js' }, { kind: 'code', content: '\tconst x = 1;' }, { kind: 'code', content: '```' },
	]);
});

test('thematic breaks and ordered-list interruption keep subsequent live markers top-level', () => {
	const marker = '<!-- design-example: actions -->';
	const cases = ['---', '***', '___', '* * *', '  ---'].map(rule => `- item\n${rule}\n${marker}`);
	cases.push(`Paragraph\n2. item\n${marker}`, `Paragraph\n2) item\n${marker}`, `1234567890. item\n${marker}`);
	assert.deepEqual(cases.map(text => markdownLines(text.split('\n')).filter(block =>
		block.kind === 'text' && !block.nested && block.content === marker).length), cases.map(() => 1));
	assert.deepEqual(markdownLines(['-\t~~~html', `\t${marker}`, '\t~~~', '', '## After']).map(({ kind, content }) => ({ kind, content })), [
		{ kind: 'fence-start', content: '~~~html' }, { kind: 'code', content: marker },
		{ kind: 'fence-end', content: '~~~' }, { kind: 'text', content: '' }, { kind: 'text', content: '## After' },
	]);
	assert.deepEqual(parseDocument(`-\t~~~html\n\t${marker}\n\t~~~\n\n## After`).headings.map(heading => heading.title), ['After']);
});

test('discovery and search locate ordinary Markdown by content, path, and metadata without a chapter mapping', t => {
	const fixture = checkout(t);
	const library = new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot });
	try {
		fixture.write('src/vs/feature/other.md', '# A reference\n\nRead the feature notes for details.\n');
		const byContent = library.list({ query: '7f31' });
		const byMetadata = library.list({ query: 'special-scope' });
		assert.deepEqual({
			ids: byContent.results.map(item => item.id),
			scope: byMetadata.results.map(item => item.origin),
			metadata: library.read(byMetadata.results[0].id).metadata.includes('applyTo:'),
			complete: byContent.complete,
			titleMatch: library.list({ query: 'feature notes', limit: 1 }).results[0].id,
		}, { ids: ['src/vs/feature/feature-notes.md'], scope: ['instruction'], metadata: true, complete: true, titleMatch: 'src/vs/feature/feature-notes.md' });
		fixture.write('src/vs/new-feature/DESIGN.md', '# New feature sentinel 4d92\n\nNew guidance.\n');
		assert.equal(library.list({ query: '4d92' }).total, 1);
		fixture.write('src/vs/new-feature/DESIGN.md', '# New feature sentinel 4d92\n\nRevised guidance.\n');
		assert.match(library.read('src/vs/new-feature/DESIGN.md').markdown, /Revised guidance/);
		rmSync(path.join(fixture.root, 'src/vs/new-feature/DESIGN.md'));
		assert.equal(library.list({ query: '4d92' }).total, 0);
		assert.throws(() => library.read('src/vs/new-feature/DESIGN.md'), error => error.code === 'DOCUMENT_NOT_FOUND');
		assert.throws(() => library.list({ scope: 'unconfigured' }), /Unknown documentation scope/);
		assert.throws(() => library.list({ limit: 101 }), /page bounds/);
	} finally { library.close(); }
});

test('portable guidance selection excludes unrelated documents, scopes, diagnostics, and aliases', t => {
	const fixture = checkout(t);
	const library = new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot });
	try {
		const id = 'src/vs/feature/feature-notes.md';
		const index = {
			...library.snapshot(),
			aliases: { 'old-guide.md': id, 'unrelated.md': '.github/instructions/special.instructions.md' },
			diagnostics: [{ file: '.github/instructions/unrelated.md', reason: 'missing-document' }],
		};
		const selected = selectDocuments(index, ['old-guide.md']);
		assert.deepEqual({
			documents: selected.documents.map(document => document.id),
			scopes: selected.scopes.map(scope => scope.id), aliases: selected.aliases, diagnostics: selected.diagnostics,
			originalRetained: index.documents.length > selected.documents.length,
		}, { documents: [id], scopes: ['product'], aliases: { 'old-guide.md': id }, diagnostics: [], originalRetained: true });
		assert.throws(() => selectDocuments(index, ['missing.md']), /not available in the configured library/);
	} finally { library.close(); }
});

test('discovery watches additions and closes its bounded source watchers when inactive', async t => {
	const fixture = checkout(t);
	const watched = [];
	let notify;
	const changed = new Promise(resolve => { notify = resolve; });
	const library = new DocumentLibrary(fixture.root, {
		bookRoot: fixture.bookRoot, onChange: notify,
		watchFactory: (directory, options, callback) => {
			const watcher = new EventEmitter();
			watcher.closed = false;
			watcher.close = () => { watcher.closed = true; };
			watched.push({ directory, options, callback, watcher });
			return watcher;
		},
	});
	try {
		library.setActive(true);
		library.list();
		fixture.write('src/vs/feature/new-spec.md', '# Newly authored\n\nFind me.\n');
		watched.find(item => item.directory === path.join(fixture.root, 'src/vs')).callback('rename', 'feature/new-spec.md');
		const timeout = setTimeout(() => notify(new Error('Document change was not announced')), 3000);
		try { assert.equal(await changed, undefined); } finally { clearTimeout(timeout); }
		assert.equal(library.list({ query: 'Newly authored' }).total, 1);
		library.setActive(false);
		assert.ok(watched.every(item => item.options.recursive === ['darwin', 'win32'].includes(process.platform) && item.watcher.closed));
		fixture.write('src/vs/feature/new-spec.md', '# Changed while hidden sentinel 2a4c\n');
		library.setActive(true);
		assert.equal(library.list({ query: '2a4c' }).total, 1);
	} finally { library.close(); }
});

test('older checkouts that map renamed documents keep bookmarks without duplicate search entries', t => {
	const fixture = checkout(t);
	const old = 'src/vs/feature/old-design.md';
	const canonical = 'src/vs/feature/feature.design.md';
	fixture.write(canonical, '---\ntitle: Feature design bookmark sentinel\nkind: composite\nstatus: draft\n---\n# Feature design bookmark sentinel\n\n## Usage\n\nKeep the original intent.\n');
	const file = path.join(fixture.bookRoot, 'content/legacy-document-paths.json');
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, JSON.stringify({ [old]: canonical }));
	const library = new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot });
	try {
		const index = library.snapshot();
		assert.deepEqual({
			read: library.read(old, { anchor: 'usage' }).id,
			selected: documentView(index, { documentId: old }).document.id,
			portable: documentView(JSON.parse(JSON.stringify(index)), { documentId: old }).document.id,
			results: library.list({ query: 'feature design bookmark sentinel' }).results.map(document => document.id),
			diagnostics: index.diagnostics,
		}, { read: canonical, selected: canonical, portable: canonical, results: [canonical], diagnostics: [] });
		fixture.write(old, '# Conflicting copy\n');
		assert.equal(library.snapshot({ refresh: true }).diagnostics.some(item => item.reason === 'alias-shadows-document'), true);
		rmSync(path.join(fixture.root, old));
		rmSync(path.join(fixture.root, canonical));
		assert.equal(library.snapshot({ refresh: true }).diagnostics.some(item => item.reason === 'missing-alias-target'), true);
	} finally { library.close(); }
	for (const aliases of [null, [], { [old]: '../outside.md' }, { [old]: canonical, [canonical]: old }]) {
		writeFileSync(file, JSON.stringify(aliases));
		assert.throws(() => new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot }), /Invalid document aliases/);
	}
});

test('document resources cannot escape the checkout or serve unreferenced files', t => {
	const fixture = checkout(t);
	const id = 'src/vs/feature/DESIGN.md';
	fixture.write(id, '# Images\n\n![Diagram](diagram.svg)\n\n[Picture](linked.svg)\n\n[Code](component.ts)\n\n`[Example](literal.ts)`\n');
	fixture.write('src/vs/feature/diagram.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>');
	fixture.write('src/vs/feature/linked.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
	fixture.write('src/vs/feature/component.ts', 'export const value = true;');
	symlinkSync(path.join(packageRoot, 'README.md'), path.join(fixture.root, 'src/vs/feature/linked.md'));
	const library = new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot });
	try {
		assert.deepEqual({
			image: library.resource(id, 'diagram.svg').type,
			linkedImage: library.resource(id, 'linked.svg').type,
			code: library.resource(id, 'component.ts').type,
			symlink: library.list().diagnostics.some(item => item.reason === 'symlink-excluded'),
		}, { image: 'image/svg+xml', linkedImage: 'image/svg+xml', code: 'text/plain; charset=utf-8', symlink: true });
		assert.throws(() => library.resource(id, '../../../package.json'), /not referenced/);
		assert.throws(() => library.resource(id, 'literal.ts'), /not referenced/);
		assert.throws(() => library.read('../outside.md'), /not available/);
		assert.throws(() => resolveDocumentReference(id, '../../../../outside.md'), /leaves the repository/);
		assert.deepEqual(resolveDocumentReference(id, 'javascript:alert(1)'), { kind: 'unsupported' });
		assert.deepEqual(resolveDocumentReference(id, '../other/DESIGN.md#behavior'),
			{ kind: 'document', id: 'src/vs/other/DESIGN.md', anchor: 'behavior' });
	} finally { library.close(); }
});

test('oversized documents are explicit diagnostics, and bounded reads retain provenance', t => {
	const fixture = checkout(t);
	fixture.write('src/vs/feature/large.md', '# Large\n' + 'x'.repeat(512 * 1024));
	const library = new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot });
	try {
		const listing = library.list();
		const document = library.read('.github/instructions/example.instructions.md');
		const excerpt = documentExcerpt(document, 100);
		assert.deepEqual({
			complete: listing.complete, reason: listing.diagnostics[0].reason,
			bounded: excerpt.metadata.length + excerpt.markdown.length <= 100,
			revision: excerpt.revision === document.revision,
			source: excerpt.source.file,
			truncated: excerpt.truncated,
		}, {
			complete: false, reason: 'document-too-large', bounded: true, revision: true,
			source: '.github/instructions/example.instructions.md', truncated: true,
		});

		test('upstream-sized architecture guidance remains discoverable', t => {
			const fixture = checkout(t);
			const id = 'src/vs/feature/AGENTS.md';
			fixture.write(id, '# Architecture\n' + 'Guidance.\n'.repeat(30000));
			const library = new DocumentLibrary(fixture.root, { bookRoot: fixture.bookRoot });
			try {
				assert.equal(library.read(id).id, id);
			} finally { library.close(); }
		});
	} finally { library.close(); }
});

test('authored chapters reread their owning specification and reject broken section references', () => {
	const spec = '.github/skills/design-system/foundations/tokens.design.md';
	const file = '.github/instructions/design-tokens.instructions.md';
	const original = readFileSync(path.join(root, spec), 'utf8');
	const read = key => key === spec ? original.replace('| Decision | Guidance owner |', '| Decision | Current guidance owner |') : readFileSync(path.join(root, key), 'utf8');
	const chapter = readSpecification(read, 'tokens', repository);
	const section = chapter.sourceSections.find(item => item.title === 'Find the owning foundation');
	const reference = { $text: { file, heading: 'Choose by role' } };
	assert.deepEqual({
		source: section.source.file,
		changed: section.markdown.includes('Current guidance owner'),
		referenced: resolveContent(reference, read).length > 0,
	}, { source: spec, changed: true, referenced: true });
	assert.throws(() => resolveContent(reference, key => key === file ? read(key).replace('## Choose by role', '## Renamed guidance') : read(key)), /Choose by role/);
});

test('older checkouts compose chapters from source sections of the canonical document', () => {
	const file = '.github/instructions/design-tokens.instructions.md';
	const original = readFileSync(path.join(root, file), 'utf8');
	const book = { version: 1, topics: [{ section: 'tokens', page: 'content/topics/tokens.json', renderer: 'tokens' }] };
	const page = JSON.stringify({
		version: 1, id: 'tokens', renderer: 'tokens', source: '.github/skills/design-system/foundations/tokens.design.md', content: {}, sources: [{ file }],
		guidance: [{ file, id: 'tokens-usage', title: 'Using tokens', anchor: 'choose-by-role', before: 'tokens-reference' }],
	});
	const reader = text => key => key.endsWith('content/topics/tokens.json') ? page : key === file ? text : readFileSync(path.join(root, key), 'utf8');
	const composed = readPage(reader(original.replace('Use the token variable', 'Use the current source-backed variable')), 'tokens', book);
	assert.deepEqual({
		source: composed.sourceSections[0].source.file,
		anchor: composed.sourceSections[0].anchor,
		changed: composed.sourceSections[0].markdown.includes('Use the current source-backed variable'),
	}, { source: file, anchor: 'choose-by-role', changed: true });
	assert.throws(() => readPage(reader(original.replace('## Choose by role', '## Renamed guidance')), 'tokens', book), /Expected one section/);
});

test('view fields round-trip document selection, scope and pagination without exposing private renderer addresses', () => {
	const view = { ...initialView(), section: 'documentation', documentId: 'src/vs/feature/DESIGN.md', documentScope: 'product', documentOffset: 30, query: 'state ownership', anchor: 'behavior', explorerUrl: 'http://localhost:5000/___explorer' };
	const url = writeViewURL(new URL('http://127.0.0.1/'), view);
	const restored = readViewURL(url);
	assert.deepEqual({
		document: restored.documentId, scope: restored.documentScope, offset: restored.documentOffset,
		query: restored.query, anchor: restored.anchor, privateAddress: url.searchParams.has('explorerUrl'),
		schemaType: viewProperties.documentOffset.type,
	}, { document: view.documentId, scope: 'product', offset: 30, query: 'state ownership', anchor: 'behavior', privateAddress: false, schemaType: 'integer' });
	assert.throws(() => readViewURL(new URL('http://127.0.0.1/?documentOffset=invalid')), /Invalid documentOffset/);
	assert.throws(() => validateViewFields({ documentId: {} }), /Invalid documentId/);
});

test('HTTP and topic controls expose the same document identities and reject invalid selection before saving', async t => {
	const fixture = checkout(t);
	const panel = await createExplorer(fixture.root, { bookRoot: fixture.bookRoot });
	try {
		const origin = new URL(panel.url).origin;
		const listing = await (await fetch(`${origin}/api/documents?query=7f31`)).json();
		const id = listing.results[0].id;
		const response = await fetch(`${origin}/api/document?id=${encodeURIComponent(id)}&anchor=behavior`);
		const document = await response.json();
		assert.deepEqual({ status: response.status, id: document.id, text: document.markdown, source: document.source.line },
			{ status: 200, id, text: 'Keep user choices.', source: 5 });
		panel.setView({ section: 'documentation', documentId: id });
		const before = panel.state;
		assert.throws(() => panel.setView({ documentId: 'src/vs/missing.md' }), /not available/);
		assert.deepEqual(panel.state, before);
		const invalid = await fetch(`${origin}/api/documents?limit=invalid`);
		assert.deepEqual({ status: invalid.status, code: (await invalid.json()).error.code }, { status: 400, code: 'DOCUMENT_QUERY_INVALID' });
		const model = await panel.inspectTopic('documentation', true);
		assert.equal(model.data.library.document.id, id);
		for (let index = 0; index < 20; index++) {
			const query = `Feature notes${' '.repeat(index)}`;
			const projection = await panel.store.read('documentation', { ...panel.view, documentId: '', query });
			assert.equal(projection.data.library.listing.query, query);
		}
		assert.equal([...panel.store.groups.values()].filter(group => group.name === 'documents').length, 1);
		panel.setScope({ operation: 'all', active: 'principles' });
		await panel.inspectTopic('documentation', true);
		fixture.write(id, '# Feature notes\n\nUpdated while not subscribed.\n');
		const refreshed = await panel.inspectTopic('documentation', true);
		assert.match(refreshed.data.library.document.markdown, /Updated while not subscribed/);
	} finally { await panel.close(); }
});
