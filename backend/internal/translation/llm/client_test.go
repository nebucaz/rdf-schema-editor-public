package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// captureLog redirects the standard logger's output to a buffer for the duration of fn, restoring
// the previous output afterward, and returns what was logged.
func captureLog(fn func()) string {
	orig := log.Writer()
	var buf bytes.Buffer
	log.SetOutput(&buf)
	defer log.SetOutput(orig)
	fn()
	return buf.String()
}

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

func TestUnreachableServerLogsTheTargetHost(t *testing.T) {
	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = "http://127.0.0.1:1"
	var err error
	logOutput := captureLog(func() {
		_, err = c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	})
	if err == nil {
		t.Fatal("want an error for an unreachable host")
	}
	if !strings.Contains(logOutput, "127.0.0.1:1") {
		t.Errorf("log output = %q, want it to mention the target host", logOutput)
	}
}

func TestNon2xxResponseLogsTheHostAndStatusCode(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	var err error
	logOutput := captureLog(func() {
		_, err = c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	})
	if err == nil {
		t.Fatal("want an error for a 429 response")
	}
	if !strings.Contains(logOutput, server.URL) || !strings.Contains(logOutput, "429") {
		t.Errorf("log output = %q, want it to mention the host and status 429", logOutput)
	}
}

func TestDecodeFailureLogsATruncatedBodySnippet(t *testing.T) {
	htmlBody := "<html><body>502 Bad Gateway from upstream proxy, this is a long error page not JSON at all " +
		strings.Repeat("x", 400) + "</body></html>"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(htmlBody))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	var err error
	logOutput := captureLog(func() {
		_, err = c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	})
	if err == nil {
		t.Fatal("want an error for a non-JSON response body")
	}
	if !strings.Contains(logOutput, server.URL) {
		t.Errorf("log output = %q, want it to mention the host", logOutput)
	}
	if !strings.Contains(logOutput, "502 Bad Gateway from upstream proxy") {
		t.Errorf("log output = %q, want it to contain a prefix of the body", logOutput)
	}
	if strings.Contains(logOutput, htmlBody) {
		t.Errorf("log output contains the full body untruncated: %q", logOutput)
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
