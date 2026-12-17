package llm

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

func messagesResponseBody(text string) string {
	raw, _ := json.Marshal(map[string]any{
		"content": []map[string]string{{"type": "text", "text": text}},
	})
	return string(raw)
}

func TestTranslateSendsOneRequestAndParsesTheJSONArray(t *testing.T) {
	requests := 0
	var gotAPIKey, gotVersion string
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		gotAPIKey = r.Header.Get("x-api-key")
		gotVersion = r.Header.Get("anthropic-version")
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(messagesResponseBody(`["Beschäftigungszuordnung", "Definiert wer zuständig ist"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-ant-secret", Model: "claude-haiku-5-5"}, nil)
	c.BaseURL = server.URL

	out, err := c.Translate(context.Background(), []translation.Item{
		{ID: "prefLabel", Text: "Employment Assignment"},
		{ID: "definition", Text: "Defines who is responsible"},
	}, "en", "de")
	if err != nil {
		t.Fatalf("Translate error = %v", err)
	}
	if requests != 1 {
		t.Errorf("requests = %d, want exactly 1 (one call per batch, not per item)", requests)
	}
	if gotAPIKey != "sk-ant-secret" {
		t.Errorf("x-api-key = %q", gotAPIKey)
	}
	if gotVersion == "" {
		t.Error("anthropic-version header missing")
	}
	if gotBody["model"] != "claude-haiku-5-5" {
		t.Errorf("model = %v", gotBody["model"])
	}
	if len(out) != 2 || out[0].ID != "prefLabel" || out[0].Text != "Beschäftigungszuordnung" ||
		out[1].ID != "definition" || out[1].Text != "Definiert wer zuständig ist" {
		t.Errorf("Translate() = %+v", out)
	}
}

func TestMalformedJSONResponseIsAClearError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(messagesResponseBody(`not json at all`)))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	if err == nil {
		t.Fatal("want an error for a non-JSON model response")
	}
}

func TestMismatchedArrayLengthIsAClearError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(messagesResponseBody(`["only one"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}, {ID: "b", Text: "y"}}, "en", "de")
	if err == nil {
		t.Fatal("want an error when the array length doesn't match the input")
	}
}

func TestRateLimitResponseBecomesATypedError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestModelOverrideIsSentAsIs(t *testing.T) {
	var gotModel string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		gotModel, _ = body["model"].(string)
		_, _ = w.Write([]byte(messagesResponseBody(`["x"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "claude-opus-5-5"}, nil)
	c.BaseURL = server.URL
	if _, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "y"}}, "en", "de"); err != nil {
		t.Fatalf("Translate error = %v", err)
	}
	if gotModel != "claude-opus-5-5" {
		t.Errorf("model sent = %q, want the overridden model", gotModel)
	}
}
