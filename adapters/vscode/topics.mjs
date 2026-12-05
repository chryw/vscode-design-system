/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/* eslint-disable local/code-no-new-javascript-files -- Fixed no-build canvas modules execute directly in Node or the browser. */

/**
 * How the Explorer presents VS Code design specifications. Specifications stay plain guidance for people and agents;
 * this file owns navigation order, chapter renderers, token-domain listing, outline labels, specimen data, and the
 * Markdown headings each visual binds to. Headings are matched by their exact text, so renaming a bound heading fails
 * the chapter until this file is updated.
 *
 * Front matter fields with the same names still take precedence, so checkouts that predate this file keep rendering.
 *
 * - `sections` binds a chapter section key to its `##` heading.
 * - `captions` names the `###` subsection whose text captions a section's illustration; the illustration renders there.
 * - `sectionCopy` supplies compact outline labels.
 */
const foundations = {
	principles: { order: 1, presentation: 'guidance', sections: { practice: 'Principles' } },
	accessibility: { order: 2 },
	content: { order: 3 },
	tokens: { order: 4, presentation: 'tokens' },
	typography: {
		order: 5, presentation: 'typography', tokenDomain: true,
		sections: {
			composition: 'Hierarchy and reading rhythm', styles: 'UI type roles', emphasis: 'Weight and emphasis',
			metrics: 'Reading metrics', families: 'Font families',
		},
		headings: { sampleText: 'Sample text', baseline: 'Baseline specimen' },
		specimens: { composition: { tokens: ['fontSize.heading2', 'fontSize.body1', 'fontSize.body2', 'fontSize.label1', 'fontSize.label3'] } },
		sectionCopy: { composition: { label: 'Hierarchy' }, styles: { label: 'Type roles' }, emphasis: { label: 'Emphasis' } },
	},
	colors: {
		order: 6, presentation: 'foundations', tokenDomain: true,
		sections: {
			usage: 'Choose color by purpose', surfaces: 'Let neutrals establish hierarchy',
			accent: 'Reserve accent for the leading action', feedback: 'Use semantic color only when it has meaning',
			states: 'Keep selection separate from focus', palette: 'Color reference',
		},
		specimens: {
			previews: {
				surfaces: ['icon-label', 'Names, icons, and supporting descriptions in light and dark themes.'],
				accent: ['button', 'Primary, secondary, and disabled buttons. Use Tab to compare keyboard focus states.'],
				feedback: ['input', 'Information, warning, and error validation. Edit a field to see validation change.'],
				states: ['radio', 'Use Tab to focus a group and the arrow keys to change its selected option.'],
			},
		},
		sectionCopy: {
			usage: { label: 'Color roles' }, surfaces: { label: 'Neutral hierarchy' }, accent: { label: 'Accent and actions' },
			feedback: { label: 'Semantic feedback' }, states: { label: 'Interaction states' },
		},
	},
	theming: {
		order: 7, presentation: 'theming',
		sections: { guidance: 'Keep meaning in high contrast', comparison: 'Theme comparisons' },
		specimens: { specimen: 'Semantic roles stay the same while theme values change.' },
	},
	layout: {
		order: 8, presentation: 'foundations', tokenDomain: true,
		sections: { hierarchy: 'Arrange the primary task', responsive: 'Adapt to available space' },
	},
	spacing: {
		order: 9, presentation: 'foundations', tokenDomain: true,
		sections: {
			grouping: 'Make relationships visible', ownership: 'Give each interval one owner', patterns: 'Choose a spacing pattern',
			product: 'Spacing between controls', responsive: 'When space gets tight', ramp: 'Spacing ramp',
		},
		specimens: {
			preview: { control: 'button', summary: 'Related actions in light and dark themes.' },
			spacing: {
				patternsFile: 'src/vs/sessions/contrib/automations/browser/media/automationDialog.css',
				responsiveFile: 'src/vs/workbench/contrib/chat/browser/aiCustomization/media/agentGlobalConfigurationSettings.css',
				patterns: [
					{ id: 'association', heading: 'Keep a label and its icon together', rules: [{ selector: '.automation-owner-label', properties: ['gap'] }] },
					{ id: 'field', heading: 'Keep a field close to its label', rules: [{ selector: '.automation-prompt-section', properties: ['gap'] }] },
					{ id: 'siblings', heading: 'Give sibling controls a steady rhythm', rules: [{ selector: '.automation-provider-tools', properties: ['gap'] }] },
					{
						id: 'inset', heading: 'Let the surface own its inset', rules: [{
							selector: '.agent-global-configuration-settings-row', properties: ['padding', 'gap'],
							file: 'src/vs/workbench/contrib/chat/browser/aiCustomization/media/agentGlobalConfigurationSettings.css',
						}],
					},
					{
						id: 'sections', heading: 'Use a larger break for a new section', rules: [
							{
								selector: '.agent-global-configuration-settings-section', properties: ['margin-top'],
								file: 'src/vs/workbench/contrib/chat/browser/aiCustomization/media/agentGlobalConfigurationSettings.css',
							},
							{
								selector: '.agent-global-configuration-settings-section h2', properties: ['margin'],
								file: 'src/vs/workbench/contrib/chat/browser/aiCustomization/media/agentGlobalConfigurationSettings.css',
							},
						],
					},
				],
				responsive: [
					{ selector: '.agent-global-configuration-settings-content', properties: ['padding'] },
					{ selector: '.agent-global-configuration-settings.narrow .agent-global-configuration-settings-content', properties: ['padding'] },
					{ selector: '.agent-global-configuration-settings.narrow .agent-global-configuration-settings-row', properties: ['flex-wrap'] },
				],
			},
		},
		sectionCopy: {
			grouping: { label: 'Relationships' }, ownership: { label: 'Padding, gap, and margin' }, patterns: { label: 'Usage patterns' },
			product: { label: 'Live example' }, responsive: { label: 'Narrow layouts' }, ramp: { label: 'Spacing tokens' },
		},
	},
	size: { order: 10, presentation: 'foundations', sections: { glyphs: 'Choose a glyph size', reference: 'Size reference' } },
	shape: {
		order: 11, presentation: 'foundations', tokenDomain: true,
		sections: { roles: 'Round by surface role', scale: 'Corner scale' },
		specimens: {
			contexts: [
				{ kind: 'control', label: 'Control', token: 'cornerRadius.small' },
				{ kind: 'contained', label: 'Contained surface', token: 'cornerRadius.medium' },
				{ kind: 'overlay', label: 'Overlay', token: 'cornerRadius.large' },
			],
		},
	},
	stroke: {
		order: 12, presentation: 'foundations', tokenDomain: true,
		sections: { usage: 'Use strokes to define boundaries', reference: 'Stroke reference' },
	},
	elevation: {
		order: 13, presentation: 'foundations', tokenDomain: true,
		sections: {
			tiers: 'Choose the surface relationship', anatomy: 'What makes elevation', scenarios: 'Apply elevation to real tasks',
			shadows: 'Use the existing shadow scale', role: 'Compose a reusable surface', guidance: 'Keep surfaces accessible and responsive',
		},
		captions: { anatomy: 'Surface construction study', shadows: 'Shadow comparison study', role: 'Overlay hosting study' },
		headings: {
			scenarios: {
				'Navigate without losing the editor': 'navigation', 'Inspect a symbol in place': 'inspection',
				'Jump to another file or command': 'picker', 'Resolve a decision before continuing': 'decision',
			},
			shadows: { 'Small shadow': 'sm', 'Medium shadow': 'md', 'Large shadow': 'lg', 'Extra-large shadow': 'xl' },
		},
		specimens: {
			construction: {
				labels: ['Receiving surface', 'Overlay', 'Contained group'],
				tokens: [
					['editorHoverWidget.background', 'editorHoverWidget.foreground'],
					['editorHoverWidget.border', 'cornerRadius.large'],
					['--vscode-shadow-lg'],
				],
			},
			hosting: { labels: ['Clipped descendant', 'Owned overlay host', 'Scroll container', 'Overlay'] },
		},
		sectionCopy: {
			tiers: { label: 'Surface relationships' }, anatomy: { label: 'Depth cues' }, scenarios: { label: 'Product scenarios' },
			shadows: { label: 'Shadow scale' }, role: { label: 'Implementation' }, guidance: { label: 'Accessibility and performance' },
		},
	},
	iconography: { order: 14, presentation: 'icons', tokenDomain: true },
	illustration: { order: 15 },
	motion: { order: 16 },
};

export const topicPresentations = {
	...Object.fromEntries(Object.entries(foundations).map(([id, presentation]) => [id, { kind: 'foundation', ...presentation }])),
	'designing-for-ai': { kind: 'pattern', order: 1 },
	modal: { kind: 'pattern', order: 2 },
	patterns: { kind: 'pattern', order: 3 },
};

const metadataFields = ['order', 'presentation', 'tokenDomain', 'specimens', 'sectionCopy'];

/** Fills presentation fields a specification's front matter omits from its Explorer configuration. */
export function withTopicPresentation(metadata, id) {
	const topic = topicPresentations[id];
	if (!topic || topic.kind !== metadata.kind) { return metadata; }
	return { ...metadata, ...Object.fromEntries(metadataFields.filter(key => metadata[key] === undefined && topic[key] !== undefined
		&& (!['specimens', 'sectionCopy'].includes(key) || metadata.presentation === undefined || metadata.presentation === topic.presentation))
		.map(key => [key, structuredClone(topic[key])])) };
}

/** Returns the Markdown headings a topic's visuals bind to. */
export function topicHeadings(id) {
	const { sections = {}, captions = {}, headings = {} } = topicPresentations[id] ?? {};
	return { sections, captions, ...headings };
}

/** Returns the section keys consumed by the selected chapter presentation. */
export function topicSectionKeys(spec) {
	return spec.presentation === undefined || spec.presentation === 'guidance' && spec.id !== 'principles'
		? [] : Object.keys(topicHeadings(spec.id).sections);
}
