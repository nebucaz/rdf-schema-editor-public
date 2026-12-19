package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter"
)

// fakeQuestionWriterProvider is a QuestionWriterProvider test double: it records the context,
// instructions it was called with and returns canned results, or an error when set, so handler
// tests never make a real network call.
type fakeQuestionWriterProvider struct {
	err              error
	lastQContext     string
	lastInstructions string
	lastQueryContext string
}

func (f *fakeQuestionWriterProvider) GenerateQuestions(_ context.Context, ctx string, instructions string) ([]string, error) {
	f.lastQContext = ctx
	f.lastInstructions = instructions
	if f.err != nil {
		return nil, f.err
	}
	return []string{"q one", "q two", "q three"}, nil
}

func (f *fakeQuestionWriterProvider) GenerateQuery(_ context.Context, ctx string) (string, error) {
	f.lastQueryContext = ctx
	if f.err != nil {
		return "", f.err
	}
	return "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }", nil
}

func TestQuestionWriterHandler_GenerateQuestionsHappyPath(t *testing.T) {
	provider := &fakeQuestionWriterProvider{}
	h := NewQuestionWriterHandler(provider)
	body := `{"context":"Class: Employee","instructions":"cover onboarding"}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
	}
	var resp struct {
		Alternatives []string `json:"alternatives"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	want := []string{"q one", "q two", "q three"}
	if len(resp.Alternatives) != len(want) {
		t.Fatalf("alternatives = %v, want %v", resp.Alternatives, want)
	}
	for i := range want {
		if resp.Alternatives[i] != want[i] {
			t.Errorf("alternatives[%d] = %q, want %q", i, resp.Alternatives[i], want[i])
		}
	}
	if provider.lastQContext != "Class: Employee" || provider.lastInstructions != "cover onboarding" {
		t.Errorf("provider called with context=%q instructions=%q", provider.lastQContext, provider.lastInstructions)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsEmptyContextIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	body := `{"context":"","instructions":"anything"}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for an empty context", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsEmptyInstructionsIsAccepted(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	body := `{"context":"Class: Employee","instructions":""}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("status = %d, want 200 for empty instructions", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsContextOverCapIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	oversized := strings.Repeat("x", questionwriter.MaxContextChars+1)
	body := fmt.Sprintf(`{"context":%q,"instructions":""}`, oversized)
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a context over the length cap", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsInstructionsOverCapIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	oversized := strings.Repeat("x", questionwriter.MaxInstructionsChars+1)
	body := fmt.Sprintf(`{"context":"Class: Employee","instructions":%q}`, oversized)
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for instructions over the length cap", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsMalformedBodyIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader("not json"))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a malformed body", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsProviderErrorIs502AndNeverLeaksVendorDetail(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{err: fmt.Errorf("vendor said: secret-detail-500")})
	body := `{"context":"Class: Employee","instructions":""}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502 when the provider errors", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQuestionsOversizedBodyIs413(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	huge := strings.Repeat("x", maxQuestionWriterBodyBytes+1)
	body := fmt.Sprintf(`{"context":%q,"instructions":""}`, huge)
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuestions(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d, want 413 for an oversized body", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQueryHappyPath(t *testing.T) {
	provider := &fakeQuestionWriterProvider{}
	h := NewQuestionWriterHandler(provider)
	body := `{"context":"Question: how many employees?"}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-query", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuery(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
	}
	var resp struct {
		Query string `json:"query"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Query != "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }" {
		t.Errorf("query = %q", resp.Query)
	}
	if provider.lastQueryContext != "Question: how many employees?" {
		t.Errorf("provider called with context=%q", provider.lastQueryContext)
	}
}

func TestQuestionWriterHandler_GenerateQueryEmptyContextIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	body := `{"context":""}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-query", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuery(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for an empty context", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQueryContextOverCapIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	oversized := strings.Repeat("x", questionwriter.MaxContextChars+1)
	body := fmt.Sprintf(`{"context":%q}`, oversized)
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-query", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuery(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a context over the length cap", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQueryMalformedBodyIs400(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-query", strings.NewReader("not json"))
	w := httptest.NewRecorder()
	h.GenerateQuery(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a malformed body", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQueryProviderErrorIs502AndNeverLeaksVendorDetail(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{err: fmt.Errorf("vendor said: secret-detail-500")})
	body := `{"context":"Question: how many employees?"}`
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-query", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuery(w, req)

	if w.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502 when the provider errors", w.Code)
	}
}

func TestQuestionWriterHandler_GenerateQueryOversizedBodyIs413(t *testing.T) {
	h := NewQuestionWriterHandler(&fakeQuestionWriterProvider{})
	huge := strings.Repeat("x", maxQuestionWriterBodyBytes+1)
	body := fmt.Sprintf(`{"context":%q}`, huge)
	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-query", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.GenerateQuery(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d, want 413 for an oversized body", w.Code)
	}
}
