import subprocess
import sys
from pathlib import Path

import rdflib
import pytest
from rdflib import Literal, RDF
from rdflib.namespace import Namespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import vocab_rewrite as vr

TESTDATA = Path(__file__).resolve().parent.parent / "testdata"
SAMPLE = TESTDATA / "vocab-sample.ttl"
COMPATIBLE = TESTDATA / "vocab-already-compatible.ttl"

SKOS = Namespace(vr.SKOS_NS)
DCTERMS = Namespace(vr.DCT)
RDFS_NS = Namespace(vr.RDFS)

STATEMENT_R001 = rdflib.URIRef("https://example.org/vocab/statement/R001")
STATEMENT_R999 = rdflib.URIRef("https://example.org/vocab/statement/R999")
PF_EC_002 = rdflib.URIRef("https://example.org/vocab/concept/PF-EC-002")
PF_EC_003 = rdflib.URIRef("https://example.org/vocab/concept/PF-EC-003")
SCHEME_FOUNDATION = rdflib.URIRef("https://example.org/vocab/scheme/foundation")
SCHEME_MERGE_TEST = rdflib.URIRef("https://example.org/vocab/scheme/merge-test")
OTHER_UNTOUCHED = rdflib.URIRef("https://example.org/vocab/other/untouched")


def load_sample():
    return vr.load(SAMPLE)


def test_reification_subject_entirely_absent():
    graph = load_sample()
    output, records, counters = vr.convert(graph)

    assert list(output.triples((STATEMENT_R001, None, None))) == []
    assert list(output.triples((STATEMENT_R999, None, None))) == []
    assert counters.reification_removed == 2


def test_reification_record_captured():
    graph = load_sample()
    _, records, _ = vr.convert(graph)

    by_statement = {r.statement: r for r in records}
    r001 = by_statement[str(STATEMENT_R001)]
    assert r001.subject == str(PF_EC_003)
    assert r001.predicate == str(SKOS.broader)
    assert r001.object == str(PF_EC_002)
    assert r001.comment == "Organizational Unit is narrower than Organization; to be confirmed."
    assert r001.description == "Draft, not released"


def test_reification_records_in_document_order():
    graph = load_sample()
    _, records, _ = vr.convert(graph)

    statements = [r.statement for r in records]
    assert statements == [str(STATEMENT_R999), str(STATEMENT_R001)]


def test_plain_triple_restating_reified_relation_survives():
    graph = load_sample()
    output, _, _ = vr.convert(graph)

    assert (PF_EC_003, SKOS.broader, PF_EC_002) in output
    assert (PF_EC_002, SKOS.narrower, PF_EC_003) in output


def test_scheme_description_rewritten_to_comment():
    graph = load_sample()
    output, _, counters = vr.convert(graph)

    assert list(output.triples((SCHEME_FOUNDATION, DCTERMS.description, None))) == []
    comments = list(output.objects(SCHEME_FOUNDATION, RDFS_NS.comment))
    assert comments == [Literal("Vorgeschlagenes Concept Scheme; fachlicher Owner noch nicht bestätigt.", lang="de")]
    assert counters.scheme_description_converted == 2


def test_scheme_description_merges_with_existing_comment_same_language():
    graph = load_sample()
    output, _, _ = vr.convert(graph)

    assert list(output.triples((SCHEME_MERGE_TEST, DCTERMS.description, None))) == []
    comments = list(output.objects(SCHEME_MERGE_TEST, RDFS_NS.comment))
    assert len(comments) == 1
    merged = comments[0]
    assert merged.language == "de"
    assert "Existing comment." in str(merged)
    assert "Additional description." in str(merged)


def test_dcterms_description_on_non_scheme_subject_untouched():
    graph = load_sample()
    output, _, _ = vr.convert(graph)

    assert (OTHER_UNTOUCHED, DCTERMS.description, Literal("Should stay untouched.", lang="en")) in output


def test_concept_subject_rewritten_to_editorial_note():
    graph = load_sample()
    output, _, counters = vr.convert(graph)

    assert list(output.triples((PF_EC_002, DCTERMS.subject, None))) == []
    notes = set(output.objects(PF_EC_002, SKOS.editorialNote))
    assert notes == {Literal("Human Resources", lang="en")}
    assert counters.concept_subject_converted == 2


def test_concept_keeps_pre_existing_editorial_note_and_adds_new_one():
    graph = load_sample()
    output, _, _ = vr.convert(graph)

    assert list(output.triples((PF_EC_003, DCTERMS.subject, None))) == []
    notes = set(output.objects(PF_EC_003, SKOS.editorialNote))
    assert notes == {
        Literal("Pre-existing editorial note.", lang="en"),
        Literal("Human Resources", lang="en"),
    }


def test_pass_through_is_isomorphic_for_already_compatible_input():
    graph = vr.load(COMPATIBLE)
    output, records, counters = vr.convert(graph)

    assert records == []
    assert counters.reification_removed == 0
    assert counters.scheme_description_converted == 0
    assert counters.concept_subject_converted == 0
    assert set(output) == set(graph)


def test_idempotent_second_pass_changes_nothing():
    graph = load_sample()
    output1, _, _ = vr.convert(graph)
    output2, records2, counters2 = vr.convert(output1)

    assert records2 == []
    assert counters2.reification_removed == 0
    assert counters2.scheme_description_converted == 0
    assert counters2.concept_subject_converted == 0
    assert set(output1) == set(output2)


def test_report_content_matches_records(tmp_path):
    graph = load_sample()
    _, records, _ = vr.convert(graph)
    report_path = tmp_path / "report.md"

    vr.write_report(records, report_path)
    text = report_path.read_text(encoding="utf-8")

    assert "| Statement | About (subject) | Predicate | Object | Comment | Description |" in text
    assert str(STATEMENT_R001) in text
    assert str(STATEMENT_R999) in text
    assert "Draft, not released" in text
    assert "Second draft note." in text


def test_report_has_only_header_when_nothing_to_report(tmp_path):
    report_path = tmp_path / "empty-report.md"

    vr.write_report([], report_path)
    text = report_path.read_text(encoding="utf-8")

    assert "| Statement | About (subject) | Predicate | Object | Comment | Description |" in text
    lines = [line for line in text.splitlines() if line.strip()]
    data_rows = [
        line
        for line in lines
        if line.startswith("|")
        and "Statement" not in line
        and "---" not in line
    ]
    assert data_rows == []


def test_cli_end_to_end_prints_summary_and_writes_report(tmp_path):
    output_path = tmp_path / "vocab.compatible.ttl"
    result = subprocess.run(
        [sys.executable, str(Path(vr.__file__)), str(SAMPLE), str(output_path)],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert str(SAMPLE) in result.stdout
    assert str(output_path) in result.stdout
    assert "reification nodes removed:         2" in result.stdout
    assert "scheme dcterms:description -> rdfs:comment:  2" in result.stdout
    assert "concept dcterms:subject -> skos:editorialNote: 2" in result.stdout

    default_report = Path(str(output_path) + ".report.md")
    assert default_report.exists()
    assert str(STATEMENT_R001) in default_report.read_text(encoding="utf-8")
    assert str(output_path) in result.stdout


def test_cli_never_modifies_input_file(tmp_path):
    output_path = tmp_path / "vocab.compatible.ttl"
    before = SAMPLE.read_bytes()

    subprocess.run(
        [sys.executable, str(Path(vr.__file__)), str(SAMPLE), str(output_path)],
        capture_output=True,
        text=True,
        check=False,
    )

    assert SAMPLE.read_bytes() == before


def test_cli_explicit_report_path(tmp_path):
    output_path = tmp_path / "out.ttl"
    report_path = tmp_path / "custom-report.md"

    result = subprocess.run(
        [
            sys.executable,
            str(Path(vr.__file__)),
            str(SAMPLE),
            str(output_path),
            "--report",
            str(report_path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert report_path.exists()
    assert not Path(str(output_path) + ".report.md").exists()


def test_cli_help_prints_usage_without_traceback():
    result = subprocess.run(
        [sys.executable, str(Path(vr.__file__)), "--help"],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0
    assert "usage" in result.stdout.lower()
    assert "Traceback" not in result.stderr


def test_cli_summary_has_no_report_pointer_when_no_reification(tmp_path):
    output_path = tmp_path / "out.ttl"
    result = subprocess.run(
        [sys.executable, str(Path(vr.__file__)), str(COMPATIBLE), str(output_path)],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert "reification nodes removed:         0" in result.stdout
    assert "(see" not in result.stdout


def test_cli_no_arguments_prints_usage_without_traceback():
    result = subprocess.run(
        [sys.executable, str(Path(vr.__file__))],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode != 0
    assert "usage" in result.stderr.lower()
    assert "Traceback" not in result.stderr
