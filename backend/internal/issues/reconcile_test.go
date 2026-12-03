package issues

import (
	"context"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/validation"
)

type memRepo struct {
	byID    map[string]Issue
	touched []string
	lastRun *RunRecord
}

func newMemRepo(is ...Issue) *memRepo {
	m := &memRepo{byID: map[string]Issue{}}
	for _, i := range is {
		m.byID[i.ID] = i
	}
	return m
}

func (m *memRepo) All(context.Context) ([]Issue, error) {
	var out []Issue
	for _, i := range m.byID {
		out = append(out, i)
	}
	return out, nil
}
func (m *memRepo) BulkCreate(_ context.Context, is []Issue) error {
	for _, i := range is {
		if err := Validate(i); err != nil {
			return err
		}
		m.byID[i.ID] = i
	}
	return nil
}
func (m *memRepo) Update(_ context.Context, is ...Issue) error {
	for _, i := range is {
		m.byID[i.ID] = i
	}
	return nil
}
func (m *memRepo) Delete(_ context.Context, ids []string) error {
	for _, id := range ids {
		delete(m.byID, id)
	}
	return nil
}
func (m *memRepo) Touch(_ context.Context, ids []string, _ string) error {
	m.touched = append(m.touched, ids...)
	return nil
}

func (m *memRepo) SaveRun(_ context.Context, r RunRecord) error {
	m.lastRun = &r
	return nil
}
func (m *memRepo) LastRun(context.Context) (RunRecord, bool, error) {
	if m.lastRun == nil {
		return RunRecord{}, false, nil
	}
	return *m.lastRun, true, nil
}

// issueA is the issue of the individual every `viol` finding belongs to.
var issueA = validation.IssueID(base + "#a")

func viol(id string) validation.Violation {
	return validation.Violation{ID: id, IndividualIri: base + "#a", TypeIri: base + "#T", Path: base + "#p", Constraint: "minCount",
		IndividualLabel: "A", Message: "m", RuleId: "arm-s:1", ShapeIri: base + "/shapes#S", QualityDimension: "completeness"}
}

const (
	t1 = "2026-02-01T00:00:00.000Z"
	t2 = "2026-02-02T00:00:00.000Z"
)

func run(t *testing.T, repo *memRepo, vs []validation.Violation, nc []validation.NotChecked, at string) []Outcome {
	t.Helper()
	out, _ := runCounted(t, repo, vs, nc, at)
	return out
}

func runCounted(t *testing.T, repo *memRepo, vs []validation.Violation, nc []validation.NotChecked, at string) ([]Outcome, int) {
	t.Helper()
	out, err := Reconcile(context.Background(), repo, vs, nc, "alice", "Alice A", at)
	if err != nil {
		t.Fatal(err)
	}
	return out.Outcomes, out.ResolvedBySystem
}

func TestReconcile_NewFindingCreatesOneIssueAndIsNewOnlyOnThatRun(t *testing.T) {
	repo := newMemRepo()
	out := run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa")}, nil, t1)
	if len(repo.byID) != 1 || len(out) != 1 || !out[0].IsNew || out[0].Status != StatusOpen || out[0].FindingID != "aaaaaaaaaaaaaaaa" {
		t.Fatalf("out=%+v issues=%+v", out, repo.byID)
	}
	got := repo.byID[issueA]
	if got.UpdatedBy != "alice" || got.UpdatedByName != "Alice A" || got.CreatedAt != t1 || got.LastSeenAt != t1 || got.Message != "m" {
		t.Errorf("issue = %+v", got)
	}
	out = run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa")}, nil, t2)
	if len(repo.byID) != 1 || out[0].IsNew {
		t.Errorf("second run: out=%+v issues=%d", out, len(repo.byID))
	}
	if len(repo.touched) != 1 {
		t.Errorf("lastSeenAt not refreshed: %v", repo.touched)
	}
}

func TestReconcile_DisappearedFindingIsSystemResolvedAndReappearingReopens(t *testing.T) {
	repo := newMemRepo()
	run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa")}, nil, t1)
	if _, resolved := runCounted(t, repo, nil, nil, t2); resolved != 1 {
		t.Errorf("resolvedBySystem = %d, want 1", resolved)
	}
	got := repo.byID[issueA]
	if got.Status != StatusResolved || got.ResolvedBy != SystemUser || got.UpdatedBy != SystemUser || got.UpdatedAt != t2 {
		t.Fatalf("after disappear = %+v", got)
	}
	out := run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa")}, nil, "2026-02-03T00:00:00.000Z")
	got = repo.byID[issueA]
	if got.Status != StatusOpen || got.ResolvedBy != "" || out[0].IsNew {
		t.Errorf("after return = %+v out=%+v", got, out)
	}
}

// perIndividual gives a test issue the id of its individual's issue.
func perIndividual(i Issue) Issue {
	i.ID = validation.IssueID(i.IndividualIri)
	return i
}

func violFor(id, individual string) validation.Violation {
	v := viol(id)
	v.IndividualIri = individual
	return v
}

func TestReconcile_WontFixIsNeverAutoChangedAndUserResolvedOnlyReopensForANewFinding(t *testing.T) {
	iw, iu := base+"#w", base+"#u"
	wf := Issue{ID: validation.IssueID(iw), IndividualIri: iw, Status: StatusWontFix, ResolvedBy: "bob", UpdatedBy: "bob"}
	ur := Issue{ID: validation.IssueID(iu), IndividualIri: iu, Status: StatusResolved, ResolvedBy: "bob", UpdatedBy: "bob",
		Findings: []FindingSnapshot{{ID: "wwwwwwwwwwwwwwww", RuleId: "arm-s:1", Path: base + "#p", Constraint: "minCount"}}}
	repo := newMemRepo(wf, ur)
	// both disappear: untouched
	run(t, repo, nil, nil, t2)
	// both reappear with the findings the user resolved: untouched
	run(t, repo, []validation.Violation{violFor("wwwwwwwwwwwwwwww", iw), violFor("wwwwwwwwwwwwwwww", iu)}, nil, t2)
	if repo.byID[wf.ID].Status != StatusWontFix || repo.byID[ur.ID].Status != StatusResolved || repo.byID[ur.ID].ResolvedBy != "bob" {
		t.Errorf("auto-changed: %+v %+v", repo.byID[wf.ID], repo.byID[ur.ID])
	}
	// a finding the user did not see: the resolved issue re-opens and says why, wontfix stays
	fresh := violFor("nnnnnnnnnnnnnnnn", iu)
	fresh.RuleId = "arm-s:2"
	freshW := violFor("nnnnnnnnnnnnnnnn", iw)
	run(t, repo, []validation.Violation{violFor("wwwwwwwwwwwwwwww", iu), fresh, freshW}, nil, t2)
	got := repo.byID[ur.ID]
	if got.Status != StatusOpen || got.ResolvedBy != "" || !got.NewFindings || len(got.Findings) != 2 || got.UpdatedBy != SystemUser {
		t.Errorf("user-resolved issue not re-opened by a new finding: %+v", got)
	}
	if w := repo.byID[wf.ID]; w.Status != StatusWontFix || len(w.Findings) != 1 {
		t.Errorf("wontfix changed or did not list the finding: %+v", w)
	}
}

func TestReconcile_NotCheckedConstraintsNeverAutoResolve(t *testing.T) {
	repo := newMemRepo()
	run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa")}, nil, t1)
	nc := []validation.NotChecked{{ShapeIri: base + "/shapes#S", RuleId: "arm-s:1", Construct: "sh:xone", Reason: "unsupported"}}
	run(t, repo, nil, nc, t2)
	if repo.byID[issueA].Status != StatusOpen {
		t.Errorf("resolved despite notChecked: %+v", repo.byID[issueA])
	}
	// a notChecked entry for another shape does not protect it
	other := []validation.NotChecked{{ShapeIri: base + "/shapes#Other", RuleId: "arm-s:9"}}
	run(t, repo, nil, other, t2)
	if repo.byID[issueA].Status != StatusResolved {
		t.Errorf("not resolved: %+v", repo.byID[issueA])
	}
}

func TestReconcile_DuplicateFindingIDsCreateOneIssue(t *testing.T) {
	repo := newMemRepo()
	run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa"), viol("aaaaaaaaaaaaaaaa")}, nil, t1)
	if len(repo.byID) != 1 {
		t.Errorf("issues = %d", len(repo.byID))
	}
}

func TestReconcile_SeenIssuesGetTheirSnapshotRefreshedButKeepTheirUserFields(t *testing.T) {
	repo := newMemRepo()
	first := viol("aaaaaaaaaaaaaaaa")
	first.Value = ptr("old")
	run(t, repo, []validation.Violation{first}, nil, t1)
	i := repo.byID[issueA]
	i.Assignee, i.Note = "bob", "mine"
	repo.byID[issueA] = i
	if got := repo.byID[issueA]; got.Value == nil || *got.Value != "old" {
		t.Fatalf("value not stored on create: %+v", got)
	}
	next := viol("aaaaaaaaaaaaaaaa")
	next.Message, next.IndividualLabel, next.Value = "new wording", "Renamed", ptr("new")
	repo.touched = nil
	run(t, repo, []validation.Violation{next}, nil, t2)
	got := repo.byID[issueA]
	if got.Message != "new wording" || got.IndividualLabel != "Renamed" || got.Value == nil || *got.Value != "new" {
		t.Errorf("snapshot not refreshed: %+v", got)
	}
	if got.Assignee != "bob" || got.Note != "mine" || got.UpdatedAt != t1 || got.LastSeenAt != t2 {
		t.Errorf("user fields or stamps changed: %+v", got)
	}
	if len(repo.touched) != 0 {
		t.Errorf("a refreshed issue is rewritten, not only touched: %v", repo.touched)
	}
}

func TestReconcile_RecordsTheRun(t *testing.T) {
	repo := newMemRepo()
	nc := []validation.NotChecked{{ShapeIri: base + "/shapes#S", RuleId: "r", Construct: "sh:xone", Reason: "unsupported"}}
	run(t, repo, []validation.Violation{viol("aaaaaaaaaaaaaaaa")}, nc, t1)
	if repo.lastRun == nil || repo.lastRun.At != t1 || len(repo.lastRun.NotChecked) != 1 || repo.lastRun.NotChecked[0].Construct != "sh:xone" {
		t.Errorf("run record = %+v", repo.lastRun)
	}
}

func ptr(s string) *string { return &s }

func TestReconcile_SeverityIsSnapshotOnly(t *testing.T) {
	repo := newMemRepo()
	first := viol("bbbbbbbbbbbbbbbb")
	run(t, repo, []validation.Violation{first}, nil, t1)
	if got := repo.byID[issueA]; got.Severity != "" {
		t.Fatalf("a violation stores no severity: %+v", got)
	}
	i := repo.byID[issueA]
	i.Status, i.Note = StatusInProgress, "mine"
	repo.byID[issueA] = i

	next := viol(first.ID)
	next.Severity = validation.SeverityWarning
	run(t, repo, []validation.Violation{next}, nil, t2)
	got := repo.byID[issueA]
	if got.Severity != validation.SeverityWarning || got.Status != StatusInProgress || got.Note != "mine" {
		t.Errorf("severity not refreshed or status changed: %+v", got)
	}

	run(t, repo, []validation.Violation{viol(first.ID)}, nil, t2)
	if got := repo.byID[issueA]; got.Severity != "" || got.Status != StatusInProgress {
		t.Errorf("severity not cleared when the shape is a violation again: %+v", got)
	}
}

// spec/issue-per-identity: the findings of one individual share one issue.
func threeFindings() []validation.Violation {
	a := violFor("1111111111111111", base+"#a")
	a.RuleId, a.Constraint, a.Message = "AC-TECHID-EXIST", "minLength", "Technische ID fehlt."
	b := violFor("2222222222222222", base+"#a")
	b.RuleId, b.Constraint, b.Message = "AC-TECHID-EXIST", "sparql", "Technische ID fehlt."
	c := violFor("3333333333333333", base+"#a")
	c.RuleId, c.Constraint, c.Message = "AC-TECHID-FORMAT", "pattern", "Technische ID ist nicht numerisch."
	return []validation.Violation{a, b, c}
}

func TestReconcile_AllFindingsOfOneIndividualShareOneIssue(t *testing.T) {
	repo := newMemRepo()
	out := run(t, repo, threeFindings(), nil, t1)
	if len(repo.byID) != 1 || len(out) != 3 {
		t.Fatalf("issues=%d outcomes=%d", len(repo.byID), len(out))
	}
	issue := repo.byID[issueA]
	if len(issue.Findings) != 3 || issue.Findings[0].RuleId != "AC-TECHID-EXIST" {
		t.Errorf("findings = %+v", issue.Findings)
	}
	for _, o := range out {
		if o.IssueID != issueA || !o.IsNew {
			t.Errorf("outcome = %+v", o)
		}
	}
	// a second individual gets its own issue
	other := violFor("4444444444444444", base+"#b")
	run(t, repo, append(threeFindings(), other), nil, t2)
	if len(repo.byID) != 2 || len(repo.byID[issueA].Findings) != 3 {
		t.Errorf("issues = %d", len(repo.byID))
	}
}

func TestReconcile_TheIssueResolvesOnlyWhenTheLastFindingIsGone(t *testing.T) {
	repo := newMemRepo()
	run(t, repo, threeFindings(), nil, t1)
	_, resolved := runCounted(t, repo, threeFindings()[:1], nil, t2)
	got := repo.byID[issueA]
	if resolved != 0 || got.Status != StatusOpen || len(got.Findings) != 1 || got.RuleId != "AC-TECHID-EXIST" {
		t.Errorf("one finding left: resolved=%d %+v", resolved, got)
	}
	_, resolved = runCounted(t, repo, nil, nil, "2026-02-03T00:00:00.000Z")
	if got := repo.byID[issueA]; resolved != 1 || got.Status != StatusResolved || got.ResolvedBy != SystemUser {
		t.Errorf("no finding left: resolved=%d %+v", resolved, got)
	}
}

func TestReconcile_AFindingTheEngineCouldNotCheckStaysOnTheIssue(t *testing.T) {
	repo := newMemRepo()
	run(t, repo, threeFindings(), nil, t1)
	nc := []validation.NotChecked{{RuleId: "AC-TECHID-FORMAT", Construct: "sh:pattern", Reason: "x"}}
	run(t, repo, threeFindings()[:1], nc, t2)
	got := repo.byID[issueA]
	if got.Status != StatusOpen || len(got.Findings) != 2 {
		t.Errorf("the unchecked rule's finding must stay listed: %+v", got.Findings)
	}
}

func TestReconcile_MergesIssuesStoredPerFindingKeepingTicketsAndNotes(t *testing.T) {
	mk := func(id, rule, status, note, assignee string, tickets ...Ticket) Issue {
		return Issue{ID: id, IndividualIri: base + "#a", RuleId: rule, Path: base + "#p", Constraint: "minCount", Message: "m", Status: status,
			Note: note, Assignee: assignee, CreatedAt: t1, Tickets: tickets, UpdatedBy: "bob"}
	}
	one := mk("1111111111111111", "R1", StatusOpen, "check with ops", "")
	two := mk("2222222222222222", "R2", StatusInProgress, "", "carol", Ticket{CorrelationID: "2222222222222222", Number: "INC2", CreatedAt: t1})
	two.ExternalSystem, two.ExternalID, two.SyncState = ExternalSystemServiceNow, "INC2", SyncSynced
	three := mk("3333333333333333", "R3", StatusWontFix, "won't", "")
	repo := newMemRepo(one, two, three)
	vs := []validation.Violation{violFor("1111111111111111", base+"#a")}
	run(t, repo, vs, nil, t2)
	if len(repo.byID) != 1 {
		t.Fatalf("legacy issues not removed: %d", len(repo.byID))
	}
	got := repo.byID[issueA]
	if got.Status != StatusInProgress || got.Assignee != "carol" || len(got.Tickets) != 1 || got.Tickets[0].Number != "INC2" || got.ExternalID != "INC2" {
		t.Errorf("merged state = %+v", got)
	}
	if !strings.Contains(got.Note, "check with ops") || !strings.Contains(got.Note, "won't") {
		t.Errorf("notes lost: %q", got.Note)
	}
	if got.SyncState != SyncPending {
		t.Errorf("a merged ticketed issue must be pushed: %q", got.SyncState)
	}
	// a second run changes nothing more
	run(t, repo, vs, nil, "2026-02-03T00:00:00.000Z")
	if len(repo.byID) != 1 || repo.byID[issueA].Status != StatusInProgress {
		t.Errorf("second run: %+v", repo.byID)
	}
}

func TestReconcile_MergedLegacyIssuesOfAnIndividualWithoutFindingsAreResolved(t *testing.T) {
	one := Issue{ID: "1111111111111111", IndividualIri: base + "#a", RuleId: "R1", Status: StatusOpen, CreatedAt: t1, UpdatedBy: "bob"}
	repo := newMemRepo(one)
	run(t, repo, nil, nil, t2)
	if len(repo.byID) != 1 || repo.byID[issueA].Status != StatusResolved || repo.byID[issueA].ResolvedBy != SystemUser {
		t.Errorf("issues = %+v", repo.byID)
	}
}
