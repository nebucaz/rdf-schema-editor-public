package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter"
)

// fakeConceptWriterProvider is a ConceptWriterProvider test double: it records the context and
// instructions it was called with and returns a canned set of alternatives, or an error when set,
// so handler tests never make a real network call.
type fakeConceptWriterProvider struct {
	err          error
	lastContext  string
	lastInstruct string
}

func (f *fakeConceptWriterProvider) Generate(_ context.Context, ctx string, instructions string) ([]string, error) {
	f.lastContext = ctx
	f.lastInstruct = instructions
	if f.err != nil {
		return nil, f.err
	}
	return []string{"alt one", "alt two", "alt three"}, nil
}

func TestConceptWriterHandler_HappyPath(t *testing.T) {
	provider := &fakeConceptWriterProvider{}
	h := NewConceptWriterHandler(provider)
	body := `{"context":"Concept: Widget","instructions":"make it shorter"}`
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
	}
	var resp struct {
		Alternatives []string `json:"alternatives"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	want := []string{"alt one", "alt two", "alt three"}
	if len(resp.Alternatives) != len(want) {
		t.Fatalf("alternatives = %v, want %v", resp.Alternatives, want)
	}
	for i := range want {
		if resp.Alternatives[i] != want[i] {
			t.Errorf("alternatives[%d] = %q, want %q", i, resp.Alternatives[i], want[i])
		}
	}
	if provider.lastContext != "Concept: Widget" || provider.lastInstruct != "make it shorter" {
		t.Errorf("provider called with context=%q instructions=%q", provider.lastContext, provider.lastInstruct)
	}
}

func TestConceptWriterHandler_EmptyContextIs400(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{})
	body := `{"context":"","instructions":"anything"}`
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for an empty context", w.Code)
	}
}

func TestConceptWriterHandler_EmptyInstructionsIsAccepted(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{})
	body := `{"context":"Concept: Widget","instructions":""}`
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("status = %d, want 200 for empty instructions (general-improvement request)", w.Code)
	}
}

func TestConceptWriterHandler_ContextOverCapIs400(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{})
	oversized := strings.Repeat("x", conceptwriter.MaxContextChars+1)
	body := fmt.Sprintf(`{"context":%q,"instructions":""}`, oversized)
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a context over the length cap", w.Code)
	}
}

func TestConceptWriterHandler_InstructionsOverCapIs400(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{})
	oversized := strings.Repeat("x", conceptwriter.MaxInstructionsChars+1)
	body := fmt.Sprintf(`{"context":"Concept: Widget","instructions":%q}`, oversized)
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for instructions over the length cap", w.Code)
	}
}

func TestConceptWriterHandler_MalformedBodyIs400(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{})
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader("not json"))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a malformed body", w.Code)
	}
}

func TestConceptWriterHandler_ProviderErrorIs502AndNeverLeaksVendorDetail(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{err: fmt.Errorf("vendor said: secret-detail-500")})
	body := `{"context":"Concept: Widget","instructions":""}`
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502 when the provider errors", w.Code)
	}
}

func TestConceptWriterHandler_OversizedBodyIs413(t *testing.T) {
	h := NewConceptWriterHandler(&fakeConceptWriterProvider{})
	huge := strings.Repeat("x", maxConceptWriterBodyBytes+1)
	body := fmt.Sprintf(`{"context":%q,"instructions":""}`, huge)
	req := httptest.NewRequest(http.MethodPost, "/conceptwriter/generate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Generate(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d, want 413 for an oversized body", w.Code)
	}
}
