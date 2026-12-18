package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// fakeProvider is a translation.Provider test double: it upper-cases every text, or returns err
// when set, so handler tests never make a real network call.
type fakeProvider struct {
	err error
}

func (f *fakeProvider) Translate(_ context.Context, items []translation.Item, _, _ string) ([]translation.Item, error) {
	if f.err != nil {
		return nil, f.err
	}
	out := make([]translation.Item, len(items))
	for i, it := range items {
		out[i] = translation.Item{ID: it.ID, Text: strings.ToUpper(it.Text)}
	}
	return out, nil
}

func TestTranslateHandler_HappyPath(t *testing.T) {
	h := NewTranslateHandler(&fakeProvider{}, 200)
	body := `{"sourceLang":"en","targetLang":"de","items":[{"id":"prefLabel","text":"hello"},{"id":"definition","text":"world"}]}`
	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Translate(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
	}
	var resp struct {
		Items []struct {
			ID   string `json:"id"`
			Text string `json:"text"`
		} `json:"items"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Items) != 2 || resp.Items[0].ID != "prefLabel" || resp.Items[0].Text != "HELLO" ||
		resp.Items[1].ID != "definition" || resp.Items[1].Text != "WORLD" {
		t.Errorf("items = %+v", resp.Items)
	}
}

func TestTranslateHandler_OverCapIsRejected(t *testing.T) {
	h := NewTranslateHandler(&fakeProvider{}, 1)
	body := `{"sourceLang":"en","targetLang":"de","items":[{"id":"a","text":"x"},{"id":"b","text":"y"}]}`
	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Translate(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for over-cap request", w.Code)
	}
}

func TestTranslateHandler_MalformedBodyIs400(t *testing.T) {
	h := NewTranslateHandler(&fakeProvider{}, 200)
	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader("not json"))
	w := httptest.NewRecorder()
	h.Translate(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a malformed body", w.Code)
	}
}

func TestTranslateHandler_ProviderErrorIs502(t *testing.T) {
	h := NewTranslateHandler(&fakeProvider{err: fmt.Errorf("provider exploded")}, 200)
	body := `{"sourceLang":"en","targetLang":"de","items":[{"id":"a","text":"x"}]}`
	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Translate(w, req)

	if w.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502 when the provider errors", w.Code)
	}
}

func TestTranslateHandler_ProviderErrorIsLogged(t *testing.T) {
	origOutput := log.Writer()
	var logBuf bytes.Buffer
	log.SetOutput(&logBuf)
	defer log.SetOutput(origOutput)

	h := NewTranslateHandler(&fakeProvider{err: fmt.Errorf("provider exploded")}, 200)
	body := `{"sourceLang":"en","targetLang":"de","items":[{"id":"a","text":"x"}]}`
	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Translate(w, req)

	if w.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502 when the provider errors", w.Code)
	}
	gotBody := w.Body.String()
	if !strings.Contains(gotBody, "provider exploded") {
		t.Errorf("response body = %q, want it unchanged, still containing the provider error", gotBody)
	}
	if !strings.Contains(logBuf.String(), "provider exploded") {
		t.Errorf("log output = %q, want it to contain the provider error", logBuf.String())
	}
}

func TestTranslateHandler_RequiresEveryField(t *testing.T) {
	h := NewTranslateHandler(&fakeProvider{}, 200)
	cases := []string{
		`{"targetLang":"de","items":[{"id":"a","text":"x"}]}`,
		`{"sourceLang":"en","items":[{"id":"a","text":"x"}]}`,
		`{"sourceLang":"en","targetLang":"de","items":[]}`,
		`{"sourceLang":"en","targetLang":"de","items":[{"id":"","text":"x"}]}`,
	}
	for _, body := range cases {
		req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
		w := httptest.NewRecorder()
		h.Translate(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("body %q: status = %d, want 400", body, w.Code)
		}
	}
}
