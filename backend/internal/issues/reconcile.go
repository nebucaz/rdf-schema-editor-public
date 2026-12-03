package issues

import (
	"context"
	"sort"
	"strings"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/validation"
)

// Repository is what Reconcile and the Service need from the store; *Store satisfies it.
type Repository interface {
	All(ctx context.Context) ([]Issue, error)
	BulkCreate(ctx context.Context, is []Issue) error
	Update(ctx context.Context, is ...Issue) error
	Delete(ctx context.Context, ids []string) error
	Touch(ctx context.Context, ids []string, at string) error
	SaveRun(ctx context.Context, r RunRecord) error
	LastRun(ctx context.Context) (RunRecord, bool, error)
}

// Run is what one reconcile reports: an outcome per current finding, and how many issues the run
// resolved because their findings are gone.
type Run struct {
	Outcomes         []Outcome
	ResolvedBySystem int
}

// Outcome is what a run reports per current finding. Every finding of one individual names the same issue.
type Outcome struct {
	FindingID   string `json:"findingId"`
	IssueID     string `json:"issueId"`
	Status      string `json:"status"`
	Assignee    string `json:"assignee"`
	ExternalURL string `json:"externalUrl"`
	// IsNew is true only on the run that created the issue; it is never stored.
	IsNew bool `json:"isNew"`

	issue Issue
}

func newIssue(id, individualIri, label string, fs []FindingSnapshot, by, byName, at string) Issue {
	i := Issue{
		ID: id, IndividualIri: individualIri, Status: StatusOpen, CreatedAt: at,
		UpdatedBy: by, UpdatedByName: byName, UpdatedAt: at, LastSeenAt: at, Tickets: []Ticket{},
	}
	i, _ = withFindings(i, label, fs)
	return i
}

// covered reports whether a constraint the run could not check may have produced the finding; such a finding stays
// on its issue, because its absence from the run proves nothing.
func covered(f FindingSnapshot, notChecked []validation.NotChecked) bool {
	for _, nc := range notChecked {
		if (nc.ShapeIri != "" && nc.ShapeIri == f.ShapeIri) || (nc.RuleId != "" && nc.RuleId == f.RuleId) {
			return true
		}
	}
	return false
}

type reconcileOptions struct{ noPush bool }

// ReconcileOption tunes one Reconcile call.
type ReconcileOption func(*reconcileOptions)

// WithoutPush leaves ticketed issues out of the push queue (SERVICENOW_SYNC_ENABLED=false).
func WithoutPush() ReconcileOption { return func(o *reconcileOptions) { o.noPush = true } }

// statusRank says which of several issues of one individual keeps its state when they are merged: work in
// progress, then open, then a decision not to fix, then a user's resolution, last a system resolution.
func statusRank(i Issue) int {
	switch {
	case i.Status == StatusInProgress:
		return 4
	case i.Status == StatusOpen:
		return 3
	case i.Status == StatusWontFix:
		return 2
	case i.ResolvedBy != SystemUser && i.ResolvedBy != ServiceNowUser:
		return 1
	}
	return 0
}

// mergeIssues folds the issues of one individual into one with id `id`: the one with the highest status rank leads
// (ties: the oldest), every ticket is kept, notes are joined, the assignee is the lead's or the first set one, and the
// ServiceNow fields come from the issue that holds the newest ticket. `base` is an already per-individual issue, if any.
func mergeIssues(id string, base *Issue, legacy []Issue) Issue {
	all := append([]Issue(nil), legacy...)
	if base != nil {
		all = append(all, *base)
	}
	sort.SliceStable(all, func(a, b int) bool {
		if ra, rb := statusRank(all[a]), statusRank(all[b]); ra != rb {
			return ra > rb
		}
		if all[a].CreatedAt != all[b].CreatedAt {
			return all[a].CreatedAt < all[b].CreatedAt
		}
		return all[a].ID < all[b].ID
	})
	m := all[0]
	m.ID = id
	m.Tickets = nil
	m.Findings = nil
	seenTicket := map[string]bool{}
	var notes []string
	var owner *Issue
	for n := range all {
		o := &all[n]
		for _, t := range o.Tickets {
			if !seenTicket[t.CorrelationID] {
				seenTicket[t.CorrelationID] = true
				m.Tickets = append(m.Tickets, t)
			}
		}
		if note := strings.TrimSpace(o.Note); note != "" {
			label := o.RuleId
			if base != nil && o.ID == base.ID {
				label = ""
			}
			if label != "" {
				note = "[" + label + "] " + note
			}
			dup := false
			for _, e := range notes {
				dup = dup || strings.Contains(e, strings.TrimSpace(o.Note))
			}
			if !dup {
				notes = append(notes, note)
			}
		}
		if m.Assignee == "" && o.Assignee != "" {
			m.Assignee, m.AssigneeName = o.Assignee, o.AssigneeName
		}
		if o.CreatedAt != "" && (m.CreatedAt == "" || o.CreatedAt < m.CreatedAt) {
			m.CreatedAt = o.CreatedAt
		}
		if cur, ok := o.CurrentTicket(); ok {
			if owner == nil {
				owner = o
			} else if oc, _ := owner.CurrentTicket(); cur.CreatedAt > oc.CreatedAt {
				owner = o
			}
		}
	}
	if owner != nil {
		m.ExternalSystem, m.ExternalID = owner.ExternalSystem, owner.ExternalID
		m.ServiceNowAssignee, m.ServiceNowGroup, m.SyncState = owner.ServiceNowAssignee, owner.ServiceNowGroup, owner.SyncState
		m.LastSyncedAt, m.LastError, m.ServiceNowResolution, m.FollowUpNeeded = owner.LastSyncedAt, owner.LastError, owner.ServiceNowResolution, owner.FollowUpNeeded
	}
	if m.Tickets == nil {
		m.Tickets = []Ticket{}
	}
	sortTickets(m.Tickets)
	if joined := strings.Join(notes, "\n\n"); len(joined) <= MaxNote {
		m.Note = joined
	} else {
		m.Note = joined[:MaxNote]
	}
	return m
}

// Reconcile brings the stored issues in line with one validation run and returns an outcome per current
// finding. There is one issue per individual (spec/issue-per-identity): all findings of an individual, whatever their
// rule, path, constraint or type, are listed on it. An individual with findings but no issue gets one (open, stamped
// with the caller); an issue whose findings are all gone is resolved by SystemUser, and a system- or ServiceNow-resolved
// one whose finding returns is re-opened (the latter is flagged FollowUpNeeded). A user-resolved issue that gets a
// finding it did not list before is re-opened and flagged NewFindings; `wontfix` is never changed automatically, and
// a finding covered by a `notChecked` constraint stays on its issue and keeps the issue from being auto-resolved.
// Issues stored one per finding are merged into the issue of their individual on the first run (tickets and notes kept)
// and the old nodes are removed. Every issue still present gets a fresh `lastSeenAt`.
func Reconcile(ctx context.Context, repo Repository, violations []validation.Violation, notChecked []validation.NotChecked, by, byName, at string, opts ...ReconcileOption) (Run, error) {
	var o reconcileOptions
	for _, opt := range opts {
		opt(&o)
	}
	markPending := markPending
	if o.noPush {
		markPending = func(i Issue) Issue { return i }
	}
	existing, err := repo.All(ctx)
	if err != nil {
		return Run{}, err
	}

	// Group the stored issues by individual; those not stored under the individual's issue id are legacy ones.
	type group struct {
		base   *Issue
		legacy []Issue
	}
	groups := map[string]*group{}
	var order []string
	for n := range existing {
		i := existing[n]
		if i.IndividualIri == "" {
			continue
		}
		g, ok := groups[i.IndividualIri]
		if !ok {
			g = &group{}
			groups[i.IndividualIri] = g
			order = append(order, i.IndividualIri)
		}
		if i.ID == validation.IssueID(i.IndividualIri) {
			g.base = &existing[n]
		} else {
			g.legacy = append(g.legacy, i)
		}
	}

	byIndividual := map[string][]validation.Violation{}
	labels := map[string]string{}
	var individuals []string
	seenFinding := map[string]bool{}
	for _, v := range violations {
		if seenFinding[v.ID] {
			continue
		}
		seenFinding[v.ID] = true
		if _, ok := byIndividual[v.IndividualIri]; !ok {
			individuals = append(individuals, v.IndividualIri)
			labels[v.IndividualIri] = v.IndividualLabel
		}
		byIndividual[v.IndividualIri] = append(byIndividual[v.IndividualIri], v)
	}
	for _, iri := range individuals {
		if _, ok := groups[iri]; !ok {
			groups[iri] = &group{}
			order = append(order, iri)
		}
	}

	var created, changed []Issue
	var deleted, seen []string
	var outcomes []Outcome
	resolved := 0
	for _, iri := range order {
		g := groups[iri]
		id := validation.IssueID(iri)
		cur := byIndividual[iri]
		var issue Issue
		have, migrated := g.base != nil, len(g.legacy) > 0
		if migrated {
			issue = mergeIssues(id, g.base, g.legacy)
			for _, l := range g.legacy {
				deleted = append(deleted, l.ID)
			}
		} else if have {
			issue = *g.base
		}
		if !have && !migrated && len(cur) == 0 {
			continue
		}

		// The findings the issue lists from this run: the current ones, plus earlier ones a constraint the run could
		// not check may still be producing.
		var snaps []FindingSnapshot
		current := map[string]bool{}
		for _, v := range cur {
			snaps = append(snaps, snapshotOf(v))
			current[v.ID] = true
		}
		var previous []FindingSnapshot
		if have {
			previous = FindingsOf(*g.base)
		} else {
			for _, l := range g.legacy {
				previous = append(previous, FindingsOf(l)...)
			}
		}
		listed := map[string]bool{}
		for _, f := range previous {
			listed[f.ID] = true
			if !current[f.ID] && covered(f, notChecked) {
				snaps = append(snaps, f)
			}
		}
		label := labels[iri]
		if label == "" {
			label = issue.IndividualLabel
		}

		isNew := !have && !migrated
		write := migrated // a merged issue is written even when nothing else changes
		switch {
		case isNew:
			issue = newIssue(id, iri, label, snaps, by, byName, at)
		case len(snaps) == 0:
			if issue.Status == StatusOpen || issue.Status == StatusInProgress {
				issue.Status, issue.ResolvedBy = StatusResolved, SystemUser
				issue.UpdatedBy, issue.UpdatedByName, issue.UpdatedAt = SystemUser, "", at
				resolved++
				write = true
			}
		default:
			newFinding := false
			for _, f := range snaps {
				newFinding = newFinding || !listed[f.ID]
			}
			switch {
			case issue.Status == StatusResolved && (issue.ResolvedBy == SystemUser || issue.ResolvedBy == ServiceNowUser):
				// a ticket ServiceNow resolved while the finding is still there needs a follow-up, created by hand
				issue.FollowUpNeeded = issue.FollowUpNeeded || (issue.ResolvedBy == ServiceNowUser && issue.HasTickets())
				issue.Status, issue.ResolvedBy = StatusOpen, ""
				issue.UpdatedBy, issue.UpdatedByName, issue.UpdatedAt = SystemUser, "", at
				write = true
			case issue.Status == StatusResolved && newFinding && (have || migrated):
				issue.Status, issue.ResolvedBy, issue.NewFindings = StatusOpen, "", true
				issue.UpdatedBy, issue.UpdatedByName, issue.UpdatedAt = SystemUser, "", at
				write = true
			}
			var differs bool
			issue, differs = withFindings(issue, label, snaps)
			write = write || differs
		}
		if !isNew {
			if write {
				if len(cur) > 0 { // only an issue with findings in this run is part of the run's report
					issue.LastSeenAt = at
				}
				issue = markPending(issue)
			}
			switch {
			case write && have:
				changed = append(changed, issue)
			case write:
				created = append(created, issue)
			case len(cur) > 0:
				seen = append(seen, issue.ID)
			}
		} else {
			created = append(created, issue)
		}
		for _, v := range cur {
			outcomes = append(outcomes, Outcome{FindingID: v.ID, IssueID: issue.ID, Status: issue.Status, Assignee: issue.Assignee, IsNew: isNew, issue: issue})
		}
	}

	if len(created) > 0 {
		if err := repo.BulkCreate(ctx, created); err != nil {
			return Run{}, err
		}
	}
	if len(changed) > 0 {
		if err := repo.Update(ctx, changed...); err != nil {
			return Run{}, err
		}
	}
	if len(deleted) > 0 { // after the merged issues are written, so no ticket or note is ever only in a deleted node
		if err := repo.Delete(ctx, deleted); err != nil {
			return Run{}, err
		}
	}
	if len(seen) > 0 {
		if err := repo.Touch(ctx, seen, at); err != nil {
			return Run{}, err
		}
	}
	if err := repo.SaveRun(ctx, RunRecord{At: at, NotChecked: notChecked}); err != nil {
		return Run{}, err
	}
	return Run{Outcomes: outcomes, ResolvedBySystem: resolved}, nil
}
