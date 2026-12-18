package compat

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

func chatCompletionsResponseBody(content string) string {
	raw, _ := json.Marshal(map[string]any{
		"choices": []map[string]any{
			{"message": map[string]string{"role": "assistant", "content": content}},
		},
	})
	return string(raw)
}

func TestTranslateSendsOneRequestAndParsesTheJSONArray(t *testing.T) {
	requests := 0
	var gotAuth, gotPath string
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`["Beschäftigungszuordnung", "Definiert wer zuständig ist"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "sk-compat-secret", BaseURL: server.URL, Model: "gpt-4o-mini"}, nil)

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
	if gotAuth != "Bearer sk-compat-secret" {
		t.Errorf("Authorization header = %q", gotAuth)
	}
	if gotPath != "/chat/completions" {
		t.Errorf("path = %q, want /chat/completions", gotPath)
	}
	if gotBody["model"] != "gpt-4o-mini" {
		t.Errorf("model = %v", gotBody["model"])
	}
	if len(out) != 2 || out[0].ID != "prefLabel" || out[0].Text != "Beschäftigungszuordnung" ||
		out[1].ID != "definition" || out[1].Text != "Definiert wer zuständig ist" {
		t.Errorf("Translate() = %+v", out)
	}
}

func TestMaxTokensDefaultsToTheSharedFormulaWhenUnset(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`["a", "b"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	items := []translation.Item{{ID: "1", Text: "x"}, {ID: "2", Text: "y"}}
	if _, err := c.Translate(context.Background(), items, "en", "de"); err != nil {
		t.Fatalf("Translate error = %v", err)
	}
	want := float64(translation.DefaultMaxTokens(len(items)))
	if gotBody["max_tokens"] != want {
		t.Errorf("max_tokens = %v, want %v (DefaultMaxTokens(%d))", gotBody["max_tokens"], want, len(items))
	}
}

func TestMaxTokensUsesTheConfiguredOverrideRegardlessOfItemCount(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`["a"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m", MaxTokens: 500}, nil)
	if _, err := c.Translate(context.Background(), []translation.Item{{ID: "1", Text: "x"}}, "en", "de"); err != nil {
		t.Fatalf("Translate error = %v", err)
	}
	if gotBody["max_tokens"] != float64(500) {
		t.Errorf("max_tokens = %v, want the configured override 500", gotBody["max_tokens"])
	}
}

func TestRequestShapeIsCorrectWhateverTheBaseURL(t *testing.T) {
	cases := []struct {
		name    string
		baseURL func(serverURL string) string
	}{
		{name: "direct-style endpoint", baseURL: func(u string) string { return u }},
		{name: "gateway-style endpoint with a sub-path", baseURL: func(u string) string { return u + "/api/v1" }},
		{name: "base URL that already is the full completions endpoint", baseURL: func(u string) string { return u + "/chat/completions" }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var gotPath string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotPath = r.URL.Path
				_, _ = w.Write([]byte(chatCompletionsResponseBody(`["x"]`)))
			}))
			defer server.Close()

			c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: tc.baseURL(server.URL), Model: "m"}, nil)
			if _, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "y"}}, "en", "de"); err != nil {
				t.Fatalf("Translate error = %v", err)
			}
			wantSuffix := "/chat/completions"
			if len(gotPath) < len(wantSuffix) || gotPath[len(gotPath)-len(wantSuffix):] != wantSuffix {
				t.Errorf("path = %q, want it to end with %q", gotPath, wantSuffix)
			}
			if gotPath != "/chat/completions" && gotPath != "/api/v1/chat/completions" {
				t.Errorf("path = %q, want the suffix never doubled", gotPath)
			}
		})
	}
}

func TestModelFieldIsOmittedWhenUnconfigured(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`["x"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL}, nil)
	if _, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "y"}}, "en", "de"); err != nil {
		t.Fatalf("Translate error = %v", err)
	}
	if _, present := gotBody["model"]; present {
		t.Errorf("request body has a %q key, want it omitted when TRANSLATION_COMPAT_MODEL is unset", "model")
	}
}

func TestMalformedJSONResponseIsAClearError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`not json at all`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	if err == nil {
		t.Fatal("want an error for a non-JSON model response")
	}
}

func TestMismatchedArrayLengthIsAClearError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`["only one"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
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

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestUnauthorizedResponseBecomesATypedError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusUnauthorized {
		t.Fatalf("error = %v, want *APIError{StatusCode: 401}", err)
	}
}

func TestServerErrorResponseBecomesATypedError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusInternalServerError {
		t.Fatalf("error = %v, want *APIError{StatusCode: 500}", err)
	}
}

func TestAPIKeyNeverAppearsInTheErrorMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "sk-super-secret", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Translate(context.Background(), []translation.Item{{ID: "a", Text: "x"}}, "en", "de")
	if err == nil {
		t.Fatal("want an error")
	}
	if contains(err.Error(), "sk-super-secret") {
		t.Errorf("error message leaked the API key: %q", err.Error())
	}
}

func TestUnreachableServerLogsTheTargetHost(t *testing.T) {
	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: "http://127.0.0.1:1", Model: "m"}, nil)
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

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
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

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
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

func contains(s, substr string) bool {
	return len(s) >= len(substr) && (func() bool {
		for i := 0; i+len(substr) <= len(s); i++ {
			if s[i:i+len(substr)] == substr {
				return true
			}
		}
		return false
	})()
}
