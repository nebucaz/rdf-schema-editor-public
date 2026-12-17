package deepl

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

func TestTranslatePostsOneBatchRequestAndPreservesOrderAndIDs(t *testing.T) {
	var gotForm map[string][]string
	var gotAuth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Fatal(err)
		}
		gotForm = r.PostForm
		gotAuth = r.Header.Get("Authorization")
		if r.URL.RawQuery != "" {
			t.Errorf("auth key must not be sent as a query parameter, got query %q", r.URL.RawQuery)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"translations": []map[string]string{
				{"text": "Beschäftigungszuordnung"},
				{"text": "Definiert wer zuständig ist"},
			},
		})
	}))
	defer server.Close()

	c := NewClient(translation.DeepLSettings{APIKey: "my-key", BaseURL: server.URL}, nil)
	out, err := c.Translate(context.Background(), []translation.Item{
		{ID: "prefLabel", Text: "Employment Assignment"},
		{ID: "definition", Text: "Defines who is responsible"},
	}, "en", "de")
	if err != nil {
		t.Fatalf("Translate error = %v", err)
	}

	if gotAuth != "DeepL-Auth-Key my-key" {
		t.Errorf("Authorization header = %q, want DeepL-Auth-Key my-key", gotAuth)
	}
	if got := gotForm["text"]; len(got) != 2 || got[0] != "Employment Assignment" || got[1] != "Defines who is responsible" {
		t.Errorf("posted text fields = %v", got)
	}
	if len(out) != 2 || out[0].ID != "prefLabel" || out[0].Text != "Beschäftigungszuordnung" ||
		out[1].ID != "definition" || out[1].Text != "Definiert wer zuständig ist" {
		t.Errorf("Translate() = %+v", out)
	}
}

func TestUnsupportedTargetLanguageErrorsBeforeAnyHTTPCall(t *testing.T) {
	called := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
	}))
	defer server.Close()

	c := NewClient(translation.DeepLSettings{APIKey: "k", BaseURL: server.URL}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "klingon")
	if err == nil {
		t.Fatal("want an error for an unsupported target language")
	}
	if called {
		t.Error("no HTTP call should be made for an unsupported target language")
	}
}

func TestQuotaExceededResponseBecomesATypedError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(456)
		_, _ = w.Write([]byte("quota exceeded, text was: Employment Assignment"))
	}))
	defer server.Close()

	c := NewClient(translation.DeepLSettings{APIKey: "k", BaseURL: server.URL}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "Employment Assignment"}}, "en", "de")
	if err == nil {
		t.Fatal("want an error")
	}
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %v (%T), want *APIError", err, err)
	}
	if apiErr.StatusCode != 456 {
		t.Errorf("StatusCode = %d, want 456", apiErr.StatusCode)
	}
	if containsRequestText(err.Error()) {
		t.Errorf("error message must not echo the raw response body: %q", err.Error())
	}
}

func containsRequestText(s string) bool {
	for i := 0; i+len("Employment Assignment") <= len(s); i++ {
		if s[i:i+len("Employment Assignment")] == "Employment Assignment" {
			return true
		}
	}
	return false
}

func TestBaseURLCanBeOverriddenToPaidEndpoint(t *testing.T) {
	var gotPath string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		_ = json.NewEncoder(w).Encode(map[string]any{"translations": []map[string]string{{"text": "Hallo"}}})
	}))
	defer server.Close()

	c := NewClient(translation.DeepLSettings{APIKey: "k", BaseURL: server.URL}, nil)
	if _, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "Hello"}}, "en", "de"); err != nil {
		t.Fatalf("Translate error = %v", err)
	}
	if gotPath != "/v2/translate" {
		t.Errorf("path = %q, want /v2/translate on the overridden base URL", gotPath)
	}
}

func TestNon2xxOtherThanQuotaIsAlsoATypedError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.DeepLSettings{APIKey: "bad-key", BaseURL: server.URL}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusUnauthorized {
		t.Fatalf("error = %v, want *APIError{StatusCode: 401}", err)
	}
}
