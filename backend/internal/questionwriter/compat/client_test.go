package compat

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

func chatCompletionsResponseBody(content string) string {
	raw, _ := json.Marshal(map[string]any{
		"choices": []map[string]any{
			{"message": map[string]string{"role": "assistant", "content": content}},
		},
	})
	return string(raw)
}

func alternativesJSON() string {
	raw, _ := json.Marshal([]string{"one", "two", "three"})
	return string(raw)
}

var _ questionwriter.Provider = (*Client)(nil)

func TestGenerateQuestionsSendsOneRequestAndParsesTheAlternatives(t *testing.T) {
	var gotAuth, gotPath string
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(alternativesJSON())))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "sk-compat-secret", BaseURL: server.URL, Model: "gpt-4o-mini"}, nil)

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
	if gotAuth != "Bearer sk-compat-secret" {
		t.Errorf("Authorization header = %q", gotAuth)
	}
	if gotPath != "/chat/completions" {
		t.Errorf("path = %q, want /chat/completions", gotPath)
	}
	if gotBody["model"] != "gpt-4o-mini" {
		t.Errorf("model = %v", gotBody["model"])
	}
	if gotBody["temperature"] != float64(0) {
		t.Errorf("temperature = %v, want 0", gotBody["temperature"])
	}
	wantMaxTokens := float64(questionwriter.DefaultMaxTokens())
	if gotBody["max_tokens"] != wantMaxTokens {
		t.Errorf("max_tokens = %v, want %v", gotBody["max_tokens"], wantMaxTokens)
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

func TestGenerateQuestionsMaxTokensUsesTheConfiguredOverrideWhenNonZero(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(alternativesJSON())))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m", MaxTokens: 500}, nil)
	if _, err := c.GenerateQuestions(context.Background(), "ctx", "instr"); err != nil {
		t.Fatalf("GenerateQuestions error = %v", err)
	}
	if gotBody["max_tokens"] != float64(500) {
		t.Errorf("max_tokens = %v, want the configured override 500", gotBody["max_tokens"])
	}
}

func TestGenerateQuestionsModelFieldIsOmittedWhenUnconfigured(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody(alternativesJSON())))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL}, nil)
	if _, err := c.GenerateQuestions(context.Background(), "ctx", "instr"); err != nil {
		t.Fatalf("GenerateQuestions error = %v", err)
	}
	if _, present := gotBody["model"]; present {
		t.Errorf("request body has a %q key, want it omitted when Model is unset", "model")
	}
}

func TestGenerateQuestionsRequestURLUsesCompatChatCompletionsURLNeverDoubled(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(chatCompletionsResponseBody(alternativesJSON())))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL + "/chat/completions", Model: "m"}, nil)
	if _, err := c.GenerateQuestions(context.Background(), "ctx", "instr"); err != nil {
		t.Fatalf("GenerateQuestions error = %v", err)
	}
}

func TestGenerateQuestionsNonTwoXXResponseIsAnAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestGenerateQuestionsEmptyChoicesArrayIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices": []}`))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	if err == nil {
		t.Fatal("want an error for an empty choices array")
	}
}

func TestGenerateQuestionsMalformedOrWrongLengthArraySurfacesAParseError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(chatCompletionsResponseBody(`["only", "two"]`)))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	if err == nil {
		t.Fatal("want an error for a wrong-length alternatives array")
	}
}

func TestGenerateQuestionsAPIKeyNeverAppearsInTheErrorMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "sk-super-secret", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuestions(context.Background(), "ctx", "instr")
	if err == nil {
		t.Fatal("want an error")
	}
	if contains(err.Error(), "sk-super-secret") {
		t.Errorf("error message leaked the API key: %q", err.Error())
	}
}

func TestGenerateQuerySendsOneRequestAndReturnsTheQuery(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody("SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "sk-compat-secret", BaseURL: server.URL, Model: "gpt-4o-mini"}, nil)

	got, err := c.GenerateQuery(context.Background(), "Question: how many employees?")
	if err != nil {
		t.Fatalf("GenerateQuery error = %v", err)
	}
	if got != "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }" {
		t.Errorf("GenerateQuery() = %q", got)
	}
	wantMaxTokens := float64(questionwriter.DefaultQueryMaxTokens())
	if gotBody["max_tokens"] != wantMaxTokens {
		t.Errorf("max_tokens = %v, want %v", gotBody["max_tokens"], wantMaxTokens)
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

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuery(context.Background(), "ctx")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestGenerateQueryEmptyChoicesArrayIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices": []}`))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuery(context.Background(), "ctx")
	if err == nil {
		t.Fatal("want an error for an empty choices array")
	}
}

func TestGenerateQueryMalformedResponseSurfacesAParseError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(chatCompletionsResponseBody("```sparql\n\n```")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.GenerateQuery(context.Background(), "ctx")
	if err == nil {
		t.Fatal("want an error for an empty query draft")
	}
}

func contains(s, substr string) bool {
	for i := 0; i+len(substr) <= len(s); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return len(substr) == 0
}
