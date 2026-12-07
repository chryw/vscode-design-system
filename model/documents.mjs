/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- Shared no-build document contracts. */
import { lexer } from './marked.mjs';

export const documentFormat = 'vscode-design-document';
export const documentIndexFormat = 'vscode-design-document-index';

export class DocumentError extends Error {
	constructor(code, message) { super(message); this.code = code; }
}

export function isRepositoryPath(value) {
	return typeof value === 'string' && value.length > 0 && !/^(?:\/|[a-z]:)/i.test(value)
		&& !value.includes('\\') && ![...value].some(character => character.charCodeAt(0) < 32)
		&& value.split('/').every(part => part && part !== '.' && part !== '..');
}

/** Matches GitHub and the VS Code Markdown preview: punctuation is removed and each space becomes a hyphen. */
export function headingId(title) {
	return title.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
}

export function plainText(text) {
	return text.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '').trim();
}

function removeIndent(text, width) {
	let offset = 0;
	let column = 0;
	while (offset < text.length && column < width && /[ \t]/.test(text[offset])) {
		const next = column + (text[offset] === '\t' ? 4 : 1);
		if (next > width) { return ' '.repeat(next - width) + text.slice(offset + 1); }
		column = next;
		offset++;
	}
	return text.slice(offset);
}

/** Uses the bundled product lexer for block boundaries, retaining original code text and source line positions. */
export function markdownLines(lines) {
	const result = lines.map(content => ({ kind: 'text', nested: false, content, language: '' }));
	const marker = /^ {0,3}<!--[ \t]*design-example:[ \t]*[a-z0-9]+(?:-[a-z0-9]+)*[ \t]*-->\s*$/;
	const indentation = text => text.match(/^[ \t]*/)[0].replaceAll('\t', '    ').length;
	const sourceLine = (original, row) => {
		if (original[row] === undefined) { throw new DocumentError('DOCUMENT_PARSE_FAILED', 'Cannot map Markdown token to its source line'); }
		return original[row];
	};
	const walk = (tokens, original, start, nested) => {
		let row = 0;
		for (const token of tokens) {
			const raw = token.raw.split('\n');
			const length = raw.length - (raw.at(-1) === '' ? 1 : 0);
			if (token.type !== 'space') {
				const live = new Set();
				if (!nested && token.type === 'html') {
					for (const comment of token.raw.matchAll(/<!--[\s\S]*?-->/g)) {
						const preceding = token.raw.slice(0, comment.index);
						const before = preceding.split('\n').at(-1) ?? '';
						const after = token.raw.slice(comment.index + comment[0].length).split('\n')[0];
						if (marker.test(before + comment[0] + after)) { live.add(preceding.split('\n').length - 1); }
					}
				}
				for (let index = 0; index < length && start + row + index < result.length; index++) {
					const content = sourceLine(original, row + index);
					result[start + row + index] = {
						kind: token.type === 'hr' ? 'thematic-break' : 'text',
						nested: nested || token.type === 'list' || token.type === 'blockquote'
							|| token.type === 'html' && !live.has(index) || marker.test(content) && !live.has(index),
						content, language: '',
					};
				}
				if (token.type === 'code') {
					const delimiter = /^(?<indent> {0,3})(?<fence>`{3,}|~{3,})/.exec(raw[0]);
					const width = delimiter ? indentation(raw[0]) : 4;
					for (let index = 0; index < length; index++) {
						const closing = delimiter && index > 0 && new RegExp(`^ {0,3}${delimiter.groups.fence[0]}{${delimiter.groups.fence.length},}[ \\t]*$`).test(raw[index]);
						result[start + row + index] = {
							kind: delimiter && index === 0 ? 'fence-start' : closing ? 'fence-end' : 'code',
							nested, content: removeIndent(sourceLine(original, row + index), width),
							language: delimiter && index === 0 ? token.lang ?? '' : '',
						};
					}
				}
				if (token.type === 'blockquote') {
					walk(lexer(token.text), original.slice(row, row + length).map(line => line.replace(/^(?: {0,3}>[ \t]?)+/, '')), start + row, true);
				}
				if (token.type === 'list') {
					let position = 0;
					for (const item of token.items) {
						const offset = token.raw.indexOf(item.raw, position);
						if (offset < 0) { throw new DocumentError('DOCUMENT_PARSE_FAILED', 'Cannot map Markdown list item to its source'); }
						const itemRow = token.raw.slice(0, offset).split('\n').length - 1;
						const text = item.text.split('\n');
						const source = text.map((line, index) => {
							const value = sourceLine(original, row + itemRow + index);
							if (!index) {
								return value.replace(/^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/, ' '.repeat(indentation(line)));
							}
							return removeIndent(value, Math.max(0, indentation(value) - indentation(line)));
						});
						walk(lexer(item.text), source, start + row + itemRow, true);
						position = offset + item.raw.length;
					}
				}
			}
			row += raw.length - 1;
		}
	};
	walk(lexer(lines.join('\n')), lines, 0, false);
	return result;
}

export function parseDocument(text, { id, origin = 'book' } = {}) {
	const lines = text.replace(/\r\n?/g, '\n').split('\n');
	let start = 0;
	if (lines[0] === '---') {
		const end = lines.indexOf('---', 1);
		const metadata = /^[\w-]+\s*:/.test(lines[1] ?? '');
		if (end < 0 && metadata) { throw new DocumentError('DOCUMENT_PARSE_FAILED', `Unclosed document metadata: ${id}`); }
		if (end >= 0 && metadata) { start = end + 1; }
	}
	const markdown = lines.slice(start).join('\n');
	const headings = [];
	const references = [];
	const counts = new Map();
	let offset = 0;
	let aliases = [];
	let aliasOffset;
	const blocks = markdownLines(lines.slice(start));
	for (const [index, line] of lines.slice(start).entries()) {
		if (blocks[index].kind === 'text' && !blocks[index].nested) {
			const anchor = line.match(/^\s*<a\s+id=["'](?<id>[\w:-]+)["']\s*>\s*(?:<\/a>)?\s*$/);
			if (anchor) { aliases.push(anchor.groups.id); aliasOffset ??= offset; }
			const underline = line.trim() && lines[start + index + 1]?.match(/^\s*(?<rule>={3,}|-{3,})\s*$/);
			const match = line.match(/^(?<marks>#{1,6})\s+(?<title>.+?)\s*#*\s*$/)
				?? (underline ? { groups: { marks: underline.groups.rule[0] === '=' ? '#' : '##', title: line.trim() } } : undefined);
			if (match) {
				const title = plainText(match.groups.title);
				const base = headingId(title) || 'section';
				const count = counts.get(base) ?? 0;
				counts.set(base, count + 1);
				headings.push({
					id: count ? `${base}-${count}` : base, title, rawTitle: match.groups.title, aliases,
					level: match.groups.marks.length, line: start + index + 1, offset, startOffset: aliasOffset ?? offset,
					bodyOffset: offset + line.length + 1 + (underline ? lines[start + index + 1].length + 1 : 0), underline: Boolean(underline),
				});
				aliases = [];
				aliasOffset = undefined;
			}
			else if (line.trim() && !anchor) { aliases = []; aliasOffset = undefined; }
		}
		if (blocks[index].kind === 'text') {
			for (const reference of line.matchAll(/`[^`]*`|(?<image>!)?\[(?<label>[^\]]*)\]\((?<target><[^>]+>|[^\s)]+)(?:\s+["'][^"']*["'])?\)/g)) {
				if (!reference.groups.target) { continue; }
				references.push({ target: reference.groups.target.replace(/^<|>$/g, ''), image: Boolean(reference.groups.image) });
			}
			if (headings.length > 1000 || references.length > 1000) { throw new DocumentError('DOCUMENT_LIMIT', `Too many headings or references in ${id}`); }
		}
		offset += line.length + 1;
	}
	const title = headings.find(heading => heading.level === 1)?.title
		?? id?.split('/').slice(-2).join(' / ') ?? 'Document';
	return { format: documentFormat, version: 1, id, title, origin, metadata: start ? lines.slice(1, start - 1).join('\n') : '',
		markdown, headings, references, source: { file: id, line: start + 1 } };
}

/**
 * Blanks presentation-only front matter (`specimens`, `sectionCopy`) so guidance payloads and bounded agent reads spend
 * their budget on prose. Line numbers stay stable for source links; chapters read those values from the specification.
 */
export function withoutPresentationData(text) {
	const lines = text.split('\n');
	if (lines[0].replace(/^\uFEFF/, '').trimEnd() !== '---') { return text; }
	const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
	let omitting = false;
	for (let index = 1; index < end; index++) {
		if (/^\S/.test(lines[index])) {
			const key = lines[index].match(/^(?<key>specimens|sectionCopy):/)?.groups.key;
			omitting = Boolean(key);
			if (key) { lines[index] = `# ${key}: presentation data omitted; read the source file`; }
		} else if (omitting) { lines[index] = ''; }
	}
	return lines.join('\n');
}

export function documentSection(document, { heading, anchor } = {}) {
	if (heading === undefined && anchor === undefined) { return document; }
	if (typeof (heading ?? anchor) !== 'string' || !(heading ?? anchor).trim() || heading !== undefined && anchor !== undefined) {
		throw new DocumentError('DOCUMENT_SECTION_INVALID', 'Select one document heading or anchor');
	}
	const matches = document.headings.filter(item => heading !== undefined
		? item.title === heading || item.rawTitle === heading : item.id === anchor || item.aliases.includes(anchor));
	if (matches.length !== 1) { throw new DocumentError('DOCUMENT_SECTION_INVALID', `Expected one section "${heading ?? anchor}" in ${document.id}; found ${matches.length}`); }
	const selected = matches[0];
	const end = document.headings.find(item => item.offset > selected.offset && item.level <= selected.level)?.startOffset ?? document.markdown.length;
	return {
		...document,
		title: selected.title,
		markdown: document.markdown.slice(selected.bodyOffset, end).trim(),
		headings: document.headings.filter(item => item.offset > selected.offset && item.offset < end),
		source: { file: document.id, line: selected.line },
		anchor: selected.id,
	};
}

export function resolveDocumentReference(id, target) {
	if (typeof target !== 'string' || !target || target.length > 4096 || /[\u0000-\u001f]/.test(target)) {
		throw new DocumentError('DOCUMENT_REFERENCE_INVALID', 'Invalid document reference');
	}
	if (/^(?:https?:)?\/\//i.test(target)) {
		const url = new URL(target.startsWith('//') ? `https:${target}` : target);
		if (url.username || url.password) { throw new DocumentError('DOCUMENT_REFERENCE_INVALID', 'Document links cannot contain credentials'); }
		return { kind: 'external', href: url.href };
	}
	if (/^[a-z][a-z0-9+.-]*:/i.test(target)) { return { kind: 'unsupported' }; }
	const [rawPath, ...fragment] = target.split('#');
	const anchor = fragment.length ? decodeURIComponent(fragment.join('#')) : '';
	if (!rawPath) { return { kind: 'document', id, anchor }; }
	const relative = decodeURIComponent(rawPath.split('?')[0]).replaceAll('\\', '/');
	const parts = relative.startsWith('/') ? [] : id.split('/').slice(0, -1);
	for (const part of relative.split('/')) {
		if (!part || part === '.') { continue; }
		if (part === '..') {
			if (!parts.length) { throw new DocumentError('DOCUMENT_REFERENCE_INVALID', 'Document reference leaves the repository'); }
			parts.pop();
		} else { parts.push(part); }
	}
	const file = parts.join('/');
	if (!isRepositoryPath(file)) { throw new DocumentError('DOCUMENT_REFERENCE_INVALID', 'Document reference must identify a repository file'); }
	return { kind: file.toLowerCase().endsWith('.md') ? 'document' : 'source', id: file, anchor };
}

export function queryDocuments(index, options = {}) {
	if (!options || typeof options !== 'object' || Array.isArray(options)
		|| Object.keys(options).some(key => !['query', 'scope', 'offset', 'limit'].includes(key))) {
		throw new DocumentError('DOCUMENT_QUERY_INVALID', 'Unknown document query fields');
	}
	const { query = '', scope = '', offset = 0, limit = 30 } = options;
	if (typeof query !== 'string' || query.length > 200 || typeof scope !== 'string'
		|| !Number.isSafeInteger(offset) || offset < 0 || offset > 1000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
		throw new DocumentError('DOCUMENT_QUERY_INVALID', 'Invalid document query or page bounds');
	}
	if (scope && !index.scopes.some(item => item.id === scope)) { throw new DocumentError('DOCUMENT_QUERY_INVALID', `Unknown documentation scope: ${scope}`); }
	const words = [...new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean))];
	const matches = index.documents.filter(document => (!scope || document.scope === scope)
		&& words.every(word => `${document.title}\n${document.id}\n${document.metadata}\n${document.markdown}`.toLowerCase().includes(word)));
	const phrase = query.trim().toLowerCase();
	const rank = document => {
		if (!phrase) { return 0; }
		const title = document.title.toLowerCase();
		const id = document.id.toLowerCase();
		return id === phrase || title === phrase ? 0 : title.includes(phrase) ? 1
			: words.every(word => title.includes(word)) ? 2 : id.includes(phrase) ? 3 : 4;
	};
	matches.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'en') || a.id.localeCompare(b.id, 'en'));
	const results = matches.slice(offset, offset + limit).map(document => {
		const lines = document.markdown.split('\n');
		const matching = words.length ? lines.find(line => !/^(?:#|<|```|~~~)/.test(line.trim()) && words.some(word => line.toLowerCase().includes(word))) : undefined;
		const description = matching ?? lines.find(line => line.trim() && !/^(?:#|<|```|~~~)/.test(line.trim())) ?? '';
		return {
			id: document.id, title: document.title, origin: document.origin, scope: document.scope,
			revision: document.revision, source: document.source, excerpt: plainText(description).slice(0, 240),
		};
	});
	return {
		format: documentIndexFormat, version: 1, revision: index.revision, scopes: index.scopes,
		query, scope, offset, limit, total: matches.length, indexed: index.documents.length,
		nextOffset: offset + results.length < matches.length ? offset + results.length : undefined,
		results, diagnostics: index.diagnostics, complete: index.diagnostics.length === 0,
	};
}

export function findDocument(index, id) {
	const canonical = index.aliases?.[id] ?? id;
	return index.documents.find(document => document.id === canonical);
}

export function selectDocuments(index, documentIds) {
	const selected = new Set([...documentIds].map(id => {
		const document = findDocument(index, id);
		if (!document) { throw new DocumentError('DOCUMENT_NOT_FOUND', `Document is not available in the configured library: ${id}`); }
		return document.id;
	}));
	const documents = index.documents.filter(document => selected.has(document.id));
	const scopes = new Set(documents.map(document => document.scope));
	return {
		...index, documents,
		aliases: Object.fromEntries(Object.entries(index.aliases ?? {}).filter(([, target]) => selected.has(target))),
		scopes: index.scopes.filter(scope => scopes.has(scope.id)),
		diagnostics: index.diagnostics.filter(diagnostic => selected.has(diagnostic.file)),
	};
}

export function documentView(index, view) {
	const listing = queryDocuments(index, { query: view.query ?? '', scope: view.documentScope ?? '', offset: view.documentOffset ?? 0 });
	const document = view.documentId ? findDocument(index, view.documentId) : undefined;
	if (view.documentId && !document) { throw new DocumentError('DOCUMENT_NOT_FOUND', `Document is not available in the configured library: ${view.documentId}`); }
	return { listing, document };
}

export function documentExcerpt(document, limit = 12000) {
	if (!Number.isSafeInteger(limit) || limit < 100 || limit > 24000) {
		throw new DocumentError('DOCUMENT_QUERY_INVALID', 'Document read limit must be 100–24000 characters');
	}
	const metadata = document.metadata.slice(0, Math.floor(limit / 4));
	const markdown = document.markdown.slice(0, limit - metadata.length);
	return {
		format: documentFormat, version: 1, id: document.id, title: document.title, origin: document.origin, scope: document.scope,
		revision: document.revision, source: document.source, anchor: document.anchor,
		metadata, markdown,
		headings: document.headings.slice(0, 200).map(({ id, title, level, line }) => ({ id, title, level, line })),
		headingCount: document.headings.length, truncated: metadata.length < document.metadata.length || markdown.length < document.markdown.length || document.headings.length > 200,
	};
}
