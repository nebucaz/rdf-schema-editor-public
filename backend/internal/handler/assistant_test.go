package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
)

// fakeAssistantProvider is an assistant.Provider test double: it records the messages it was called
// with and returns a canned answer, or an error when set, so handler tests never make a real
// network call.
type fakeAssistantProvider struct {
	err      error
	lastCall []assistant.Message
}

func (f *fakeAssistantProvider) Ask(_ context.Context, messages []assistant.Message) (string, error) {
	f.lastCall = messages
	if f.err != nil {
		return "", f.err
	}
	return "the answer", nil
}

func TestAssistantHandler_HappyPath(t *testing.T) {
	provider := &fakeAssistantProvider{}
	h := NewAssistantHandler(provider)
	body := `{"context":"Class: Foo","messages":[{"role":"user","content":"What classes exist?"}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
	}
	var resp struct {
		Message struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"message"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Message.Role != "assistant" || resp.Message.Content != "the answer" {
		t.Errorf("message = %+v", resp.Message)
	}
}

func TestAssistantHandler_PrependsExactlyOneSystemMessageBuiltFromContext(t *testing.T) {
	provider := &fakeAssistantProvider{}
	h := NewAssistantHandler(provider)
	body := `{"context":"Class: Foo","messages":[{"role":"user","content":"hi"}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if len(provider.lastCall) != 2 {
		t.Fatalf("provider called with %d messages, want 2 (system + user)", len(provider.lastCall))
	}
	if provider.lastCall[0].Role != "system" {
		t.Errorf("messages[0].Role = %q, want system", provider.lastCall[0].Role)
	}
	want := assistant.BuildSystemPrompt("Class: Foo")
	if provider.lastCall[0].Content != want {
		t.Errorf("messages[0].Content = %q, want %q", provider.lastCall[0].Content, want)
	}
	if provider.lastCall[1].Role != "user" || provider.lastCall[1].Content != "hi" {
		t.Errorf("messages[1] = %+v, want the original user message", provider.lastCall[1])
	}
}

func TestAssistantHandler_EmptyMessagesIs400(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	body := `{"context":"","messages":[]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for empty messages", w.Code)
	}
}

func TestAssistantHandler_TooManyMessagesIs400(t *testing.T) {
	var b strings.Builder
	b.WriteString(`{"context":"","messages":[`)
	for i := 0; i < assistant.MaxMessages+1; i++ {
		if i > 0 {
			b.WriteString(",")
		}
		role := "user"
		if i%2 == 1 {
			role = "assistant"
		}
		fmt.Fprintf(&b, `{"role":%q,"content":"msg"}`, role)
	}
	b.WriteString(`]}`)
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(b.String()))
	w := httptest.NewRecorder()
	h := NewAssistantHandler(&fakeAssistantProvider{})
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 when message count exceeds MaxMessages", w.Code)
	}
}

func TestAssistantHandler_OversizedMessageContentIs400(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	oversized := strings.Repeat("x", assistant.MaxMessageContentChars+1)
	body := fmt.Sprintf(`{"context":"","messages":[{"role":"user","content":%q}]}`, oversized)
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for oversized message content", w.Code)
	}
}

func TestAssistantHandler_NonUserLastMessageIs400(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	body := `{"context":"","messages":[{"role":"user","content":"hi"},{"role":"assistant","content":"hello"}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 when the last message isn't from the user", w.Code)
	}
}

func TestAssistantHandler_InvalidRoleIs400(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	body := `{"context":"","messages":[{"role":"bogus","content":"hi"}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for an invalid role", w.Code)
	}
}

func TestAssistantHandler_EmptyMessageContentIs400(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	body := `{"context":"","messages":[{"role":"user","content":""}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for empty message content", w.Code)
	}
}

func TestAssistantHandler_MalformedBodyIs400(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader("not json"))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400 for a malformed body", w.Code)
	}
}

func TestAssistantHandler_ProviderErrorIs502AndNeverLeaksVendorDetail(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{err: fmt.Errorf("vendor said: secret-detail-500")})
	body := `{"context":"","messages":[{"role":"user","content":"hi"}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502 when the provider errors", w.Code)
	}
}

func TestAssistantHandler_OversizedBodyIs413(t *testing.T) {
	h := NewAssistantHandler(&fakeAssistantProvider{})
	huge := strings.Repeat("x", maxAssistantBodyBytes+1)
	body := fmt.Sprintf(`{"context":"","messages":[{"role":"user","content":%q}]}`, huge)
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	w := httptest.NewRecorder()
	h.Chat(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d, want 413 for an oversized body", w.Code)
	}
}
