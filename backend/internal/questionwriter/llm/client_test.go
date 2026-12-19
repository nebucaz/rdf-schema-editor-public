package llm

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

func messagesResponseBody(text string) string {
	raw, _ := json.Marshal(map[string]any{
		"content": []map[string]string{{"type": "text", "text": text}},
	})
	return string(raw)
}

func alternativesJSON() string {
	raw, _ := json.Marshal([]string{"one", "two", "three"})
	return string(raw)
}

var _ questionwriter.Provider = (*Client)(nil)

func TestGenerateQuestionsSendsOneRequestAndReturnsTheAlternatives(t *testing.T) {
	var gotAPIKey, gotVersion, gotModel string
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAPIKey = r.Header.Get("x-api-key")
		gotVersion = r.Header.Get("anthropic-version")
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		gotModel, _ = gotBody["model"].(string)
		_, _ = w.Write([]byte(messagesResponseBody(alternativesJSON())))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-ant-secret", Model: "claude-haiku-5-5"}, nil)
	c.BaseURL = server.URL

	got, err := c.GenerateQuestions(context.Background(), "Class: Employee", "cover onboarding")
	if err != nil {
		t.Fatalf("GenerateQuestions error = %v", err)
	}
	want := []string{"one", "two", "three"}
	if len(got) != len(want) {
		t.Fatalf("GenerateQuestions() = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("got[%d] = %q, want %q", i, got[i], want[i])
		}
	}
	if gotAPIKey != "sk-ant-secret" {
		t.Errorf("x-api-key = %q", gotAPIKey)
	}
	if gotVersion == "" {
		t.Error("anthropic-version header missing")
	}
	if gotModel != "claude-haiku-5-5" {
		t.Errorf("model = %q", gotModel)
	}
	if maxTokens, _ := gotBody["max_tokens"].(float64); int(maxTokens) != questionwriter.DefaultMaxTokens() {
		t.Errorf("max_tokens = %v, want %d", gotBody["max_tokens"], questionwriter.DefaultMaxTokens())
	}
	msgs, _ := gotBody["messages"].([]any)
	if len(msgs) != 1 {
		t.Fatalf("messages = %+v, want exactly one user message", msgs)
	}
	first, _ := msgs[0].(map[string]any)
	wantPrompt := questionwriter.BuildQuestionsPrompt("Class: Employee", "cover onboarding")
	if first["role"] != "user" || first["content"] != wantPrompt {
		t.Errorf("messages[0] = %+v, want the built questions prompt as a user message", first)
	}
}

func TestGenerateQuestionsNonTwoXXResponseIsAnAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestGenerateQuestionsMalformedOrWrongLengthArraySurfacesAParseError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(messagesResponseBody(`["only", "two"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	if err == nil {
		t.Fatal("want an error for a wrong-length alternatives array")
	}
}

func TestGenerateQuestionsEmptyContentArrayIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"content": []}`))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	if err == nil {
		t.Fatal("want an error for an empty content array")
	}
}

func TestGenerateQuestionsAPIKeyNeverAppearsInTheErrorMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-super-secret", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	if err == nil {
		t.Fatal("want an error")
	}
	if containsSubstr(err.Error(), "sk-super-secret") {
		t.Errorf("error message leaked the API key: %q", err.Error())
	}
}

func TestGenerateQuerySendsOneRequestAndReturnsTheQuery(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(messagesResponseBody("SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }")))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-ant-secret", Model: "claude-haiku-5-5"}, nil)
	c.BaseURL = server.URL

	got, err := c.GenerateQuery(context.Background(), "Question: how many employees?")
	if err != nil {
		t.Fatalf("GenerateQuery error = %v", err)
	}
	if got != "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }" {
		t.Errorf("GenerateQuery() = %q", got)
	}
	if maxTokens, _ := gotBody["max_tokens"].(float64); int(maxTokens) != questionwriter.DefaultQueryMaxTokens() {
		t.Errorf("max_tokens = %v, want %d", gotBody["max_tokens"], questionwriter.DefaultQueryMaxTokens())
	}
	msgs, _ := gotBody["messages"].([]any)
	if len(msgs) != 1 {
		t.Fatalf("messages = %+v, want exactly one user message", msgs)
	}
	first, _ := msgs[0].(map[string]any)
	wantPrompt := questionwriter.BuildQueryPrompt("Question: how many employees?")
	if first["role"] != "user" || first["content"] != wantPrompt {
		t.Errorf("messages[0] = %+v, want the built query prompt as a user message", first)
	}
}

func TestGenerateQueryNonTwoXXResponseIsAnAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuery(context.Background(), "ctx")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestGenerateQueryMalformedResponseSurfacesAParseError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(messagesResponseBody("```sparql\n\n```")))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuery(context.Background(), "ctx")
	if err == nil {
		t.Fatal("want an error for an empty query draft")
	}
}

func TestGenerateQueryEmptyContentArrayIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"content": []}`))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.GenerateQuery(context.Background(), "ctx")
	if err == nil {
		t.Fatal("want an error for an empty content array")
	}
}

func containsSubstr(s, substr string) bool {
	for i := 0; i+len(substr) <= len(s); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return len(substr) == 0
}
