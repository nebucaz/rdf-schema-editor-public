import { describe, it, expect } from 'vitest';
import { checkShaclWellFormedness, checkStructural, checkCatalogStructural } from './validation';
import { parseTurtle } from './turtle';
import { BACKSTAGE_KIND_PREDICATE_IRI } from '#lib/utils/iri.js';

/** A configured catalog marker class IRI (Sprint 5 Story 014) — an arbitrary user-owned class, no
 *  longer the hardcoded `AUTHORITATIVE_ENTITY_IRI` constant, threaded into `checkStructural` as its
 *  second parameter wherever these tests need marker-ancestry behavior. */
const MARKER_IRI = 'urn:GovCatalogMarker';

const PREFIXES = `
	@prefix owl: <http://www.w3.org/2002/07/owl#> .
	@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
	@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
	@prefix sh: <http://www.w3.org/ns/shacl#> .
`;

const CATALOG_PREFIXES = `
	@prefix dcat: <http://www.w3.org/ns/dcat#> .
	@prefix dct: <http://purl.org/dc/terms/> .
`;

describe('checkShaclWellFormedness (STORY-013)', () => {
	it('passes a known-good shape (modeled on semantic-crm gcrms:PersonShape)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:Person> a owl:Class .
			<urn:PersonShape> a sh:NodeShape ;
				sh:targetClass <urn:Person> ;
				sh:property [ sh:path rdfs:label ; sh:datatype xsd:string ; sh:minCount 1 ; sh:maxCount 1 ] ;
				sh:property [ sh:path <urn:nickname> ; sh:datatype xsd:string ; sh:maxCount 1 ] .
		`);
		const declaredClasses = new Set(['urn:Person']);
		expect(checkShaclWellFormedness(quads, declaredClasses)).toEqual([]);
	});

	it('rejects a sh:property blank node missing sh:path', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:PersonShape> a sh:NodeShape ;
				sh:property [ sh:datatype xsd:string ] .
		`);
		const issues = checkShaclWellFormedness(quads, new Set());
		expect(issues).toHaveLength(1);
		expect(issues[0]).toMatchObject({ layer: 'shacl' });
		expect(issues[0].message).toMatch(/missing sh:path/);
	});

	it('rejects a sh:NodeShape whose sh:targetClass is not declared as owl:Class', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:PersonShape> a sh:NodeShape ; sh:targetClass <urn:NotAClass> .
		`);
		const issues = checkShaclWellFormedness(quads, new Set());
		expect(issues).toHaveLength(1);
		expect(issues[0].message).toMatch(/not declared as owl:Class/);
	});
});

describe('checkStructural (STORY-013)', () => {
	it('passes a well-formed schema', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:Person> a owl:Class .
			<urn:Car> a owl:Class .
			<urn:owns> a owl:ObjectProperty ; rdfs:domain <urn:Person> ; rdfs:range <urn:Car> .
			<urn:name> a owl:DatatypeProperty ; rdfs:domain <urn:Person> ; rdfs:range xsd:string .
		`);
		expect(checkStructural(quads)).toEqual([]);
	});

	it('detects an rdfs:subClassOf cycle spanning classes outside any single edited scope', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:A> a owl:Class ; rdfs:subClassOf <urn:B> .
			<urn:B> a owl:Class ; rdfs:subClassOf <urn:C> .
			<urn:C> a owl:Class ; rdfs:subClassOf <urn:A> .
		`);
		const issues = checkStructural(quads);
		expect(issues.some((i) => i.layer === 'structural' && /cycle/.test(i.message))).toBe(true);
	});

	it('rejects rdfs:domain pointing at an undeclared class', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:owns> a owl:ObjectProperty ; rdfs:domain <urn:Ghost> ; rdfs:range <urn:Car> .
			<urn:Car> a owl:Class .
		`);
		const issues = checkStructural(quads);
		expect(issues.some((i) => /rdfs:domain/.test(i.message) && /urn:Ghost/.test(i.message))).toBe(
			true
		);
	});

	it('accepts an XSD datatype as rdfs:range without requiring an owl:Class declaration', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:Person> a owl:Class .
			<urn:name> a owl:DatatypeProperty ; rdfs:domain <urn:Person> ; rdfs:range xsd:string .
		`);
		expect(checkStructural(quads)).toEqual([]);
	});

	it('rejects two different rdfs:range declarations for the same property', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:Car> a owl:Class .
			<urn:Truck> a owl:Class .
			<urn:owns> a owl:ObjectProperty ; rdfs:domain <urn:Person> ; rdfs:range <urn:Car> .
			<urn:owns> rdfs:range <urn:Truck> .
		`);
		const issues = checkStructural(quads);
		expect(issues.some((i) => /conflicting rdfs:range/.test(i.message))).toBe(true);
	});

	it('accepts an individual whose rdf:type target is a declared local owl:Class (STORY-019)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:RelationType> a owl:Class .
			<urn:nutzt> a <urn:RelationType> ; rdfs:label "nutzt" .
			<urn:verbucht> a <urn:RelationType> ; rdfs:label "verbucht" .
		`);
		expect(checkStructural(quads)).toEqual([]);
	});

	it('rejects an individual whose rdf:type target is not a declared local owl:Class (STORY-019)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:nutzt> a <urn:Ghost> ; rdfs:label "nutzt" .
		`);
		const issues = checkStructural(quads);
		expect(
			issues.some(
				(i) => i.layer === 'structural' && /urn:nutzt/.test(i.message) && /urn:Ghost/.test(i.message) && /not declared as owl:Class/.test(i.message)
			)
		).toBe(true);
	});

	it('accepts an owl:Ontology header without requiring it declared as owl:Class (fix-import)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:MyOntology> a owl:Ontology ; rdfs:label "My Ontology" ; owl:versionInfo "0.1.0" .
			<urn:Person> a owl:Class .
		`);
		expect(checkStructural(quads)).toEqual([]);
	});

	it('accepts an owl:AnnotationProperty declaration (the app declares backstageKind this way)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<${BACKSTAGE_KIND_PREDICATE_IRI}> a owl:AnnotationProperty ; rdfs:label "backstageKind" .
			<urn:Ghost2> a <urn:Ghost> .
		`);
		const issues = checkStructural(quads);
		expect(issues.some((i) => i.message.includes(BACKSTAGE_KIND_PREDICATE_IRI))).toBe(false);
		// ...without loosening the check for genuinely undeclared types
		expect(issues.some((i) => /urn:Ghost>/.test(i.message))).toBe(true);
	});

	it('accepts a reified statement (`a rdf:Statement`) without requiring it declared as owl:Class (relation-assertions Story 003)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
			<urn:Person> a owl:Class .
			<urn:owns> a owl:ObjectProperty ; rdfs:domain <urn:Person> ; rdfs:range <urn:Person> .
			<urn:alice> a <urn:Person> .
			<urn:stmt1> a rdf:Statement ;
				rdf:subject <urn:alice> ;
				rdf:predicate <urn:owns> ;
				rdf:object <urn:alice> .
		`);
		expect(checkStructural(quads)).toEqual([]);
	});

	it('still rejects an unlisted a-typed subject alongside a reified statement, unchanged (regression)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
			<urn:stmt1> a rdf:Statement ;
				rdf:subject <urn:alice> ;
				rdf:predicate <urn:owns> ;
				rdf:object <urn:alice> .
			<urn:nutzt> a <urn:Ghost> ; rdfs:label "nutzt" .
		`);
		const issues = checkStructural(quads);
		expect(
			issues.some(
				(i) => i.layer === 'structural' && /urn:nutzt/.test(i.message) && /urn:Ghost/.test(i.message) && /not declared as owl:Class/.test(i.message)
			)
		).toBe(true);
		expect(issues.some((i) => /urn:stmt1/.test(i.message))).toBe(false);
	});

	it('warns (non-blocking) when a backstageKind-tagged class has no configured-marker ancestry (Backstage-mapping Story 005)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:Application> a owl:Class ; <${BACKSTAGE_KIND_PREDICATE_IRI}> "Component" .
		`);
		const issues = checkStructural(quads, MARKER_IRI);
		const warning = issues.find((i) => i.message.includes('backstageKind'));
		expect(warning).toBeDefined();
		expect(warning?.severity).toBe('warning');
		expect(warning?.layer).toBe('structural');
	});

	it('does not warn when a backstageKind-tagged class is rdfs:subClassOf the configured marker class', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<${MARKER_IRI}> a owl:Class .
			<urn:Application> a owl:Class ; rdfs:subClassOf <${MARKER_IRI}> ; <${BACKSTAGE_KIND_PREDICATE_IRI}> "Component" .
		`);
		const issues = checkStructural(quads, MARKER_IRI);
		expect(issues.some((i) => i.message.includes('backstageKind'))).toBe(false);
	});

	it('does not warn when a backstageKind-tagged class inherits the configured marker class transitively', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<${MARKER_IRI}> a owl:Class .
			<urn:Base> a owl:Class ; rdfs:subClassOf <${MARKER_IRI}> .
			<urn:Application> a owl:Class ; rdfs:subClassOf <urn:Base> ; <${BACKSTAGE_KIND_PREDICATE_IRI}> "Component" .
		`);
		const issues = checkStructural(quads, MARKER_IRI);
		expect(issues.some((i) => i.message.includes('backstageKind'))).toBe(false);
	});

	it('skips the backstageKind/ancestry warning entirely when no marker class is configured (Sprint 5 Story 014)', () => {
		const quads = parseTurtle(`
			${PREFIXES}
			<urn:Application> a owl:Class ; <${BACKSTAGE_KIND_PREDICATE_IRI}> "Component" .
		`);
		const issues = checkStructural(quads);
		expect(issues.some((i) => i.message.includes('backstageKind'))).toBe(false);
	});
});

describe('hand-written sh:or of a class and a datatype (ontologist STORY-490)', () => {
	// SHACL allows what OWL forbids: one union holding a class alternative and a datatype alternative.
	const MIXED = `
		${PREFIXES}
		<urn:Agent> a owl:Class .
		<urn:Person> a owl:Class .
		<urn:owner> a owl:ObjectProperty ; rdfs:domain <urn:Agent> ; rdfs:range <urn:Person> .
		<urn:AgentShape> a sh:NodeShape ;
			sh:targetClass <urn:Agent> ;
			sh:property [
				sh:path <urn:owner> ;
				sh:or ( [ sh:class <urn:Person> ] [ sh:datatype xsd:string ] )
			] .
	`;

	it('passes the SHACL well-formedness and structural checks', () => {
		const quads = parseTurtle(MIXED);
		const declared = new Set(['urn:Agent', 'urn:Person']);
		expect(checkShaclWellFormedness(quads, declared)).toEqual([]);
		expect(checkStructural(quads)).toEqual([]);
	});

	it('is not rejected when the owning property is a datatype property', () => {
		const quads = parseTurtle(`
			${MIXED.replace('a owl:ObjectProperty ; rdfs:domain <urn:Agent> ; rdfs:range <urn:Person>', 'a owl:DatatypeProperty ; rdfs:domain <urn:Agent> ; rdfs:range xsd:string')}
		`);
		expect(checkStructural(quads)).toEqual([]);
	});
});

describe('checkCatalogStructural (data-catalog Story 010)', () => {
	const COMPLETE_DATASET = `
		${CATALOG_PREFIXES}
		<urn:ApplicationDataset> a dcat:Dataset ;
			dct:identifier "core-application" ;
			dct:title "Application Inventory" ;
			dct:conformsTo <urn:Application> ;
			dct:publisher "Application Architecture Authority" ;
			dct:license <https://example.com/license/v1> ;
			dcat:distribution <urn:ApplicationTurtleDistribution> .
		<urn:ApplicationTurtleDistribution> a dcat:Distribution ;
			dct:format <https://www.iana.org/assignments/media-types/text/turtle> ;
			dcat:mediaType <https://www.iana.org/assignments/media-types/text/turtle> ;
			dcat:accessURL <https://example.com/distribution/application.ttl> .
	`;

	it('passes a fully-populated catalog draft (matching catalog-v2.ttl\'s shape)', () => {
		const quads = parseTurtle(COMPLETE_DATASET);
		expect(checkCatalogStructural(quads)).toEqual([]);
	});

	it('a draft with dcat:theme/dcat:keyword omitted produces no issue for those fields', () => {
		const quads = parseTurtle(COMPLETE_DATASET);
		const issues = checkCatalogStructural(quads);
		expect(issues.some((i) => /theme/.test(i.message) || /keyword/.test(i.message))).toBe(false);
	});

	it('flags a missing dct:publisher', () => {
		const quads = parseTurtle(`
			${CATALOG_PREFIXES}
			<urn:ApplicationDataset> a dcat:Dataset ;
				dct:identifier "core-application" ;
				dct:title "Application Inventory" ;
				dct:conformsTo <urn:Application> ;
				dct:license <https://example.com/license/v1> ;
				dcat:distribution <urn:ApplicationTurtleDistribution> .
			<urn:ApplicationTurtleDistribution> a dcat:Distribution ;
				dct:format <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:mediaType <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:accessURL <https://example.com/distribution/application.ttl> .
		`);
		const issues = checkCatalogStructural(quads);
		expect(issues.some((i) => i.layer === 'structural' && /dct:publisher/.test(i.message))).toBe(true);
	});

	it('flags an empty-placeholder dct:license', () => {
		const quads = parseTurtle(`
			${CATALOG_PREFIXES}
			<urn:ApplicationDataset> a dcat:Dataset ;
				dct:identifier "core-application" ;
				dct:title "Application Inventory" ;
				dct:conformsTo <urn:Application> ;
				dct:publisher "Application Architecture Authority" ;
				dct:license "" ;
				dcat:distribution <urn:ApplicationTurtleDistribution> .
			<urn:ApplicationTurtleDistribution> a dcat:Distribution ;
				dct:format <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:mediaType <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:accessURL <https://example.com/distribution/application.ttl> .
		`);
		const issues = checkCatalogStructural(quads);
		expect(issues.some((i) => i.layer === 'structural' && /dct:license/.test(i.message))).toBe(true);
	});

	it('flags a missing dcat:Distribution entirely', () => {
		const quads = parseTurtle(`
			${CATALOG_PREFIXES}
			<urn:ApplicationDataset> a dcat:Dataset ;
				dct:identifier "core-application" ;
				dct:title "Application Inventory" ;
				dct:conformsTo <urn:Application> ;
				dct:publisher "Application Architecture Authority" ;
				dct:license <https://example.com/license/v1> .
		`);
		const issues = checkCatalogStructural(quads);
		expect(issues.some((i) => /dcat:Distribution/.test(i.message))).toBe(true);
	});

	it('flags an incomplete dcat:Distribution block (missing dct:format)', () => {
		const quads = parseTurtle(`
			${CATALOG_PREFIXES}
			<urn:ApplicationDataset> a dcat:Dataset ;
				dct:identifier "core-application" ;
				dct:title "Application Inventory" ;
				dct:conformsTo <urn:Application> ;
				dct:publisher "Application Architecture Authority" ;
				dct:license <https://example.com/license/v1> ;
				dcat:distribution <urn:ApplicationTurtleDistribution> .
			<urn:ApplicationTurtleDistribution> a dcat:Distribution ;
				dcat:mediaType <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:accessURL <https://example.com/distribution/application.ttl> .
		`);
		const issues = checkCatalogStructural(quads);
		expect(issues.some((i) => /dct:format/.test(i.message))).toBe(true);
	});

	it('flags a hand-deleted dct:title even though it is normally inferable', () => {
		const quads = parseTurtle(`
			${CATALOG_PREFIXES}
			<urn:ApplicationDataset> a dcat:Dataset ;
				dct:identifier "core-application" ;
				dct:conformsTo <urn:Application> ;
				dct:publisher "Application Architecture Authority" ;
				dct:license <https://example.com/license/v1> ;
				dcat:distribution <urn:ApplicationTurtleDistribution> .
			<urn:ApplicationTurtleDistribution> a dcat:Distribution ;
				dct:format <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:mediaType <https://www.iana.org/assignments/media-types/text/turtle> ;
				dcat:accessURL <https://example.com/distribution/application.ttl> .
		`);
		const issues = checkCatalogStructural(quads);
		expect(issues.some((i) => /dct:title/.test(i.message))).toBe(true);
	});
});
