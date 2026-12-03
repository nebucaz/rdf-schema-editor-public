import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { docSections } from './manifest';

/** ontologist STORY-487: the constraint support matrix in `shacl-basics.md` must agree with the Go engine's vocabulary
 *  (`backend/internal/validation/vocab.go`). A construct the engine knows must be marked checked, one it does not know
 *  must be marked not checked, so the page cannot drift from the code. */
const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const section = docSections.find((s) => s.id === 'shacl-basics');
const vocab = readFileSync(here('../../../../../backend/internal/validation/vocab.go'), 'utf8');

interface Row {
	component: string;
	ui: string;
	engine: string;
}

function matrixRows(content: string): Row[] {
	return content
		.split('\n')
		.map((l) => l.split('|').map((c) => c.trim()))
		.filter((cells) => cells.length >= 6 && /^`sh:[A-Za-z]+`$/.test(cells[1]))
		.map((cells) => ({ component: cells[1].slice(1, -1), ui: cells[3], engine: cells[4] }));
}

const rows = matrixRows(section?.content ?? '');
const inEngine = (component: string) => vocab.includes(`http://www.w3.org/ns/shacl#${component.slice(3)}"`);

describe('shacl-basics doc', () => {
	it('is registered under Ontology Pipeline', () => {
		expect(section).toBeDefined();
		expect(section?.category).toBe('Ontology Pipeline');
	});

	it('lists every supported and every missing core component', () => {
		const names = rows.map((r) => r.component);
		for (const c of [
			'sh:minCount', 'sh:maxCount', 'sh:datatype', 'sh:class', 'sh:or', 'sh:minLength', 'sh:pattern', 'sh:uniqueLang', 'sh:sparql',
			'sh:in', 'sh:nodeKind', 'sh:maxLength', 'sh:minInclusive', 'sh:maxInclusive', 'sh:minExclusive', 'sh:maxExclusive',
			'sh:languageIn', 'sh:equals', 'sh:disjoint', 'sh:lessThan', 'sh:lessThanOrEquals', 'sh:not', 'sh:and', 'sh:xone',
			'sh:node', 'sh:qualifiedValueShape', 'sh:hasValue', 'sh:closed'
		]) {
			expect(names, c).toContain(c);
		}
		expect(new Set(names).size).toBe(names.length);
	});

	it('marks a construct checked exactly when the Go engine knows it', () => {
		for (const row of rows) {
			const checked = row.engine.startsWith('Yes');
			expect(row.engine.startsWith('Yes') || row.engine === 'Not checked', row.component).toBe(true);
			expect(inEngine(row.component), `${row.component} engine status`).toBe(checked);
		}
	});

	it('states UI authoring as Yes, Generated or No', () => {
		for (const row of rows) expect(/^(Yes|Generated|No)\b/.test(row.ui), row.component).toBe(true);
	});

	it('is linked from the two validation docs', () => {
		for (const id of ['shacl-validation', 'validation-report-view']) {
			expect(docSections.find((s) => s.id === id)?.content, id).toContain('(shacl-basics)');
		}
	});

	it('cites the book by section only', () => {
		expect(section?.content).toMatch(/SHACL for the Practitioner, §/);
		expect(section?.content).not.toMatch(/pp?\. \d/);
	});
});

describe('shacl-basics: OWL and SHACL section (STORY-489)', () => {
	const content = section?.content ?? '';
	it('says there is no reasoner in this app and cites the book by section', () => {
		expect(content).toContain('## OWL and SHACL: who does what');
		expect(content).toMatch(/Not in this app\./);
		expect(content).toMatch(/§3\.9 and §4\.2/);
	});

	it('has the axiom table with owl:inverseOf as the implemented generator and the rest unsupported', () => {
		const table = content.split('## OWL and SHACL: who does what')[1];
		const row = (needle: string) => table.split('\n').find((l) => l.startsWith('|') && l.includes(needle)) ?? '';
		expect(row('`owl:inverseOf`')).toContain('one implemented generator');
		for (const axiom of ['`owl:SymmetricProperty`', '`owl:TransitiveProperty`', '`owl:Restriction`']) {
			expect(row(axiom), axiom).toContain('Not supported');
		}
		for (const line of table.split('\n').filter((l) => /^\| `/.test(l))) {
			expect(line.split('|').map((c) => c.trim()).at(-2), line).toMatch(/^No/);
		}
	});

	it('is backed by the code: the connector writes owl:inverseOf and nothing else mints the other axioms', () => {
		const connector = readFileSync(here('../../services/sparql-connector.ts'), 'utf8');
		expect(connector).toContain('inverseOf');
		for (const axiom of ['SymmetricProperty', 'TransitiveProperty', 'owl:Restriction']) expect(connector).not.toContain(axiom);
	});
});

describe('shacl-basics: mixed sh:or (STORY-490)', () => {
	it('documents that a class-and-datatype union is accepted but its datatype alternative is not checked', () => {
		const row = (section?.content ?? '').split('\n').find((l) => l.startsWith('| `sh:or`')) ?? '';
		expect(row).toContain('sh:datatype');
		expect(row).toContain('listed as not checked');
	});

	it('is backed by the engine, which reports non-class alternatives as sh:or not checked', () => {
		const snapshot = readFileSync(here('../../../../../backend/internal/validation/snapshot.go'), 'utf8');
		expect(snapshot).toContain('fetchUnsupportedOrBranches');
		expect(snapshot).toContain('Construct: "sh:or"');
	});
});
