package compat

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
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

func TestAskSendsALeadingSystemMessageThroughUnchanged(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody("the answer")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Ask(context.Background(), []assistant.Message{
		{Role: "system", Content: "ground yourself"},
		{Role: "user", Content: "what classes exist?"},
	})
	if err != nil {
		t.Fatalf("Ask error = %v", err)
	}

	msgs, _ := gotBody["messages"].([]any)
	if len(msgs) != 2 {
		t.Fatalf("messages = %+v, want both entries passed straight through", msgs)
	}
	first, _ := msgs[0].(map[string]any)
	if first["role"] != "system" || first["content"] != "ground yourself" {
		t.Errorf("messages[0] = %+v, want the system message unchanged", first)
	}
	second, _ := msgs[1].(map[string]any)
	if second["role"] != "user" || second["content"] != "what classes exist?" {
		t.Errorf("messages[1] = %+v, want the user message unchanged", second)
	}
}

func TestAskSendsOneRequestAndReturnsTheAnswer(t *testing.T) {
	var gotAuth, gotPath string
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody("Paris is the capital of France.")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "sk-compat-secret", BaseURL: server.URL, Model: "gpt-4o-mini"}, nil)
	out, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "What's the capital of France?"}})
	if err != nil {
		t.Fatalf("Ask error = %v", err)
	}
	if out != "Paris is the capital of France." {
		t.Errorf("Ask() = %q", out)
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
}

func TestAskDoesNotDoubleAnAlreadyFullCompletionsEndpoint(t *testing.T) {
	var gotPath string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		_, _ = w.Write([]byte(chatCompletionsResponseBody("ok")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL + "/model/v1/chat/completions", Model: "m"}, nil)
	if _, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}}); err != nil {
		t.Fatalf("Ask error = %v", err)
	}
	if gotPath != "/model/v1/chat/completions" {
		t.Errorf("path = %q, want the already-full endpoint used as-is, never doubled", gotPath)
	}
}

func TestAskOmitsModelFieldWhenUnconfigured(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody("ok")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL}, nil)
	if _, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}}); err != nil {
		t.Fatalf("Ask error = %v", err)
	}
	if _, present := gotBody["model"]; present {
		t.Errorf("request body has a %q key, want it omitted when TRANSLATION_COMPAT_MODEL is unset", "model")
	}
}

func TestAskMaxTokensDefaultsToTheAssistantFixedBudgetWhenUnset(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody("a")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	if _, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "x"}}); err != nil {
		t.Fatalf("Ask error = %v", err)
	}
	if gotBody["max_tokens"] != float64(assistant.MaxChatTokens) {
		t.Errorf("max_tokens = %v, want %v (assistant.MaxChatTokens)", gotBody["max_tokens"], assistant.MaxChatTokens)
	}
}

func TestAskMaxTokensUsesTheConfiguredOverrideWhenSet(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(chatCompletionsResponseBody("a")))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m", MaxTokens: 500}, nil)
	if _, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "x"}}); err != nil {
		t.Fatalf("Ask error = %v", err)
	}
	if gotBody["max_tokens"] != float64(500) {
		t.Errorf("max_tokens = %v, want the configured override 500", gotBody["max_tokens"])
	}
}

func TestAskNonTwoXXResponseIsAnAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}})
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusUnauthorized {
		t.Fatalf("error = %v, want *APIError{StatusCode: 401}", err)
	}
}

func TestAskEmptyChoicesArrayIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices": []}`))
	}))
	defer server.Close()

	c := NewClient(translation.CompatSettings{APIKey: "k", BaseURL: server.URL, Model: "m"}, nil)
	_, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}})
	if err == nil {
		t.Fatal("want an error for an empty choices array")
	}
}
