import { describe, expect, it } from 'vitest';
import { severityConstraint, severityFromIri, severityUpdate } from './shape-severity';

describe('shape severity fragments', () => {
	it('writes nothing for Violation or for no choice', () => {
		expect(severityConstraint('violation')).toBeNull();
		expect(severityConstraint(undefined)).toBeNull();
		expect(severityConstraint('warning')).toBe('sh:severity sh:Warning');
		expect(severityConstraint('info')).toBe('sh:severity sh:Info');
	});

	it('an update without a choice touches nothing, Violation only deletes, the others replace', () => {
		expect(severityUpdate(undefined)).toEqual({ del: '', insert: '', optional: '' });
		const violation = severityUpdate('violation');
		expect(violation.del).toContain('sh:severity ?oldSeverity');
		expect(violation.insert).toBe('');
		expect(severityUpdate('warning').insert).toBe('?propShape sh:severity sh:Warning .');
	});

	it('reads the SHACL IRIs and treats anything else as Violation', () => {
		expect(severityFromIri('http://www.w3.org/ns/shacl#Warning')).toBe('warning');
		expect(severityFromIri('http://www.w3.org/ns/shacl#Info')).toBe('info');
		expect(severityFromIri('http://www.w3.org/ns/shacl#Violation')).toBe('violation');
		expect(severityFromIri('http://x/Critical')).toBe('violation');
		expect(severityFromIri(undefined)).toBe('violation');
	});
});
