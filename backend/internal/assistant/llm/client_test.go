package llm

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

func messagesResponseBody(text string) string {
	raw, _ := json.Marshal(map[string]any{
		"content": []map[string]string{{"type": "text", "text": text}},
	})
	return string(raw)
}

func TestAskLiftsALeadingSystemMessageIntoTheSystemField(t *testing.T) {
	var gotBody map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(messagesResponseBody("the answer")))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-secret", Model: "claude-haiku-5-5"}, nil)
	c.BaseURL = server.URL

	_, err := c.Ask(context.Background(), []assistant.Message{
		{Role: "system", Content: "ground yourself"},
		{Role: "user", Content: "what classes exist?"},
	})
	if err != nil {
		t.Fatalf("Ask error = %v", err)
	}

	if gotBody["system"] != "ground yourself" {
		t.Errorf("system field = %v, want the leading system message's content", gotBody["system"])
	}
	msgs, _ := gotBody["messages"].([]any)
	if len(msgs) != 1 {
		t.Fatalf("messages = %+v, want exactly one entry (the system message must not be duplicated)", msgs)
	}
	first, _ := msgs[0].(map[string]any)
	if first["role"] != "user" || first["content"] != "what classes exist?" {
		t.Errorf("messages[0] = %+v, want the user turn only", first)
	}
}

func TestAskSendsAMultiTurnRequestAndReturnsTheAnswer(t *testing.T) {
	var gotAPIKey, gotVersion, gotModel string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAPIKey = r.Header.Get("x-api-key")
		gotVersion = r.Header.Get("anthropic-version")
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		gotModel, _ = body["model"].(string)
		_, _ = w.Write([]byte(messagesResponseBody("Paris is the capital of France.")))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-ant-secret", Model: "claude-haiku-5-5"}, nil)
	c.BaseURL = server.URL

	out, err := c.Ask(context.Background(), []assistant.Message{
		{Role: "user", Content: "What's the capital of France?"},
	})
	if err != nil {
		t.Fatalf("Ask error = %v", err)
	}
	if out != "Paris is the capital of France." {
		t.Errorf("Ask() = %q", out)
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
}

func TestAskNonTwoXXResponseIsAnAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}})
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("error = %v, want *APIError{StatusCode: 429}", err)
	}
}

func TestAskEmptyContentArrayIsAnError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"content": []}`))
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "k", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}})
	if err == nil {
		t.Fatal("want an error for an empty content array")
	}
}

func TestAskAPIKeyNeverAppearsInTheErrorMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewClient(translation.LLMSettings{APIKey: "sk-super-secret", Model: "m"}, nil)
	c.BaseURL = server.URL
	_, err := c.Ask(context.Background(), []assistant.Message{{Role: "user", Content: "hi"}})
	if err == nil {
		t.Fatal("want an error")
	}
	if containsSubstr(err.Error(), "sk-super-secret") {
		t.Errorf("error message leaked the API key: %q", err.Error())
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
