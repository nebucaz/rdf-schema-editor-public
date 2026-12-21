# /// script
# requires-python = ">=3.11"
# dependencies = [
#     "rdflib>=7,<8",
# ]
# ///
"""Rewrites a SKOS vocab.ttl export's three diagnosed incompatibilities with
app/src/lib/services/skos-import.ts's accepted-property subset into a form it accepts:

    uv run scripts/vocab_rewrite.py <input.ttl> <output.ttl> [--report <path>]

See spec/vocab-rewrite/plan.md for the full diagnosis. Only these three patterns are rewritten;
every other triple passes through unchanged.
"""
from __future__ import annotations

import argparse
import dataclasses
import sys
from pathlib import Path

from rdflib import Graph, Literal, RDF
from rdflib.namespace import Namespace

SKOS_NS = "http://www.w3.org/2004/02/skos/core#"
DCT = "http://purl.org/dc/terms/"
RDFS = "http://www.w3.org/2000/01/rdf-schema#"

SKOS = Namespace(SKOS_NS)
DCTERMS = Namespace(DCT)
RDFS_NS = Namespace(RDFS)

REPORT_HEADER = [
    "# Vocab Rewrite Report",
    "",
    "| Statement | About (subject) | Predicate | Object | Comment | Description |",
    "|-----------|------------------|-----------|--------|---------|--------------|",
]


@dataclasses.dataclass
class ReificationRecord:
    statement: str
    subject: str | None
    predicate: str | None
    object: str | None
    comment: str | None
    description: str | None


@dataclasses.dataclass
class Counters:
    reification_removed: int = 0
    scheme_description_converted: int = 0
    concept_subject_converted: int = 0


class _OrderTrackingGraph(Graph):
    """A Graph that also records the order triples were added in.

    rdflib's store indexes triples by hash, so plain iteration over a Graph is not reliably
    insertion-ordered across process runs; the report must list reified statements in document
    order, so parsing records that order explicitly rather than relying on later iteration.
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.triple_order: list[tuple] = []

    def add(self, triple):
        self.triple_order.append(triple)
        return super().add(triple)


def load(path: Path) -> Graph:
    graph = _OrderTrackingGraph()
    graph.parse(str(path), format="turtle")
    return graph


def _statement_order(graph: Graph, statement_subjects: set) -> list:
    source = getattr(graph, "triple_order", None) or graph
    order: list = []
    seen: set = set()
    for s, _p, _o in source:
        if s in statement_subjects and s not in seen:
            seen.add(s)
            order.append(s)
    return order


def _value_literal_and_lang(value) -> tuple[str | None, str | None]:
    if value is None:
        return None, None
    if isinstance(value, Literal):
        return str(value), value.language
    return str(value), None


def convert(graph: Graph) -> tuple[Graph, list[ReificationRecord], Counters]:
    output = Graph()
    for prefix, namespace in graph.namespaces():
        output.bind(prefix, namespace)

    counters = Counters()

    statement_subjects = set(graph.subjects(RDF.type, RDF.Statement))
    order = _statement_order(graph, statement_subjects)

    for s, p, o in graph:
        if s in statement_subjects:
            continue
        output.add((s, p, o))

    records: list[ReificationRecord] = []
    for s in order:
        subject = graph.value(s, RDF.subject)
        predicate = graph.value(s, RDF.predicate)
        obj = graph.value(s, RDF.object)
        comment = graph.value(s, RDFS_NS.comment)
        description = graph.value(s, DCTERMS.description)
        records.append(
            ReificationRecord(
                statement=str(s),
                subject=str(subject) if subject is not None else None,
                predicate=str(predicate) if predicate is not None else None,
                object=str(obj) if obj is not None else None,
                comment=str(comment) if comment is not None else None,
                description=str(description) if description is not None else None,
            )
        )
        counters.reification_removed += 1

    # Rule 2: scheme dcterms:description -> rdfs:comment (merging with any existing
    # same-language comment rather than overwriting it).
    for s in set(output.subjects(RDF.type, SKOS.ConceptScheme)):
        for description in list(output.objects(s, DCTERMS.description)):
            output.remove((s, DCTERMS.description, description))
            text, lang = _value_literal_and_lang(description)

            existing = next(
                (
                    comment
                    for comment in output.objects(s, RDFS_NS.comment)
                    if isinstance(comment, Literal) and comment.language == lang
                ),
                None,
            )
            if existing is not None:
                output.remove((s, RDFS_NS.comment, existing))
                output.add((s, RDFS_NS.comment, Literal(f"{existing} | {text}", lang=lang)))
            else:
                output.add((s, RDFS_NS.comment, Literal(text, lang=lang)))

            counters.scheme_description_converted += 1

    # Rule 3: concept dcterms:subject -> skos:editorialNote (added, never overwriting).
    for s in set(output.subjects(RDF.type, SKOS.Concept)):
        for subject_value in list(output.objects(s, DCTERMS.subject)):
            output.remove((s, DCTERMS.subject, subject_value))
            text, lang = _value_literal_and_lang(subject_value)
            output.add((s, SKOS.editorialNote, Literal(text, lang=lang)))
            counters.concept_subject_converted += 1

    return output, records, counters


def _markdown_cell(value: str | None) -> str:
    if value is None:
        return ""
    return value.replace("|", "\\|").replace("\n", " ")


def write_report(records: list[ReificationRecord], path: Path) -> None:
    lines = list(REPORT_HEADER)
    for record in records:
        lines.append(
            "| {statement} | {subject} | {predicate} | {object} | {comment} | {description} |".format(
                statement=_markdown_cell(record.statement),
                subject=_markdown_cell(record.subject),
                predicate=_markdown_cell(record.predicate),
                object=_markdown_cell(record.object),
                comment=_markdown_cell(record.comment),
                description=_markdown_cell(record.description),
            )
        )
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _format_summary(input_path: Path, output_path: Path, counters: Counters, report_path: Path) -> str:
    lines = [f"vocab_rewrite: {input_path} -> {output_path}"]
    report_note = f"  (see {report_path})" if counters.reification_removed > 0 else ""
    lines.append(f"  reification nodes removed:         {counters.reification_removed}{report_note}")
    lines.append(f"  scheme dcterms:description -> rdfs:comment:  {counters.scheme_description_converted}")
    lines.append(f"  concept dcterms:subject -> skos:editorialNote: {counters.concept_subject_converted}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="vocab_rewrite.py",
        description=(
            "Rewrite a SKOS vocab.ttl export's rdf:Statement reification, scheme "
            "dcterms:description and concept dcterms:subject into a form "
            "app/src/lib/services/skos-import.ts accepts. See spec/vocab-rewrite/plan.md."
        ),
    )
    parser.add_argument("input", type=Path, help="Input Turtle file (never modified)")
    parser.add_argument("output", type=Path, help="Output Turtle file to write")
    parser.add_argument(
        "--report",
        type=Path,
        default=None,
        help="Markdown report path (default: <output>.report.md)",
    )
    args = parser.parse_args(argv)

    report_path = args.report if args.report is not None else Path(str(args.output) + ".report.md")

    try:
        graph = load(args.input)
    except Exception as exc:  # noqa: BLE001 - reported to the user, not re-raised
        print(f"vocab_rewrite: failed to read {args.input}: {exc}", file=sys.stderr)
        return 1

    output, records, counters = convert(graph)

    try:
        output.serialize(destination=str(args.output), format="turtle")
        write_report(records, report_path)
    except OSError as exc:
        print(f"vocab_rewrite: failed to write output: {exc}", file=sys.stderr)
        return 1

    print(_format_summary(args.input, args.output, counters, report_path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
