package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
)

// maxAssistantBodyBytes bounds a request body: a bounded, truncation-aware grounding context plus a
// capped message history, not an unbounded document dump — defense-in-depth alongside
// assistant.MaxMessages/MaxMessageContentChars.
const maxAssistantBodyBytes = 1 << 20

// AssistantProvider is what the handler needs from an assistant.Provider.
type AssistantProvider interface {
	Ask(ctx context.Context, messages []assistant.Message) (string, error)
}

type assistantMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type assistantChatRequest struct {
	Context  string             `json:"context"`
	Messages []assistantMessage `json:"messages"`
}

type assistantChatResponse struct {
	Message assistantMessage `json:"message"`
}

// AssistantHandler serves POST /assistant/chat: one chat turn through the configured provider. It
// is only wired into the router when translation.Settings.Enabled() && Provider != ProviderDeepL
// (cmd/server/main.go) — never present at all when the feature is off, so a disabled feature
// answers 404, not 503.
type AssistantHandler struct {
	provider AssistantProvider
}

// NewAssistantHandler builds the handler around provider.
func NewAssistantHandler(provider AssistantProvider) *AssistantHandler {
	return &AssistantHandler{provider: provider}
}

// Chat handles POST /assistant/chat: `{context, messages}` -> `{message}`. It validates and caps
// messages (assistant.MaxMessages/MaxMessageContentChars), prepends one system message built from
// assistant.BuildSystemPrompt(context), and calls provider.Ask.
func (h *AssistantHandler) Chat(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxAssistantBodyBytes+1))
	if err == nil && len(raw) > maxAssistantBodyBytes {
		writeJSONError(w, http.StatusRequestEntityTooLarge, "The request is too large")
		return
	}
	var req assistantChatRequest
	if err != nil || json.Unmarshal(raw, &req) != nil {
		writeJSONError(w, http.StatusBadRequest, "Request body must be a JSON object")
		return
	}

	if len(req.Messages) == 0 {
		writeJSONError(w, http.StatusBadRequest, "at least one message is required")
		return
	}
	if len(req.Messages) > assistant.MaxMessages {
		writeJSONError(w, http.StatusBadRequest, "too many messages in one request")
		return
	}
	for _, m := range req.Messages {
		if m.Role != "user" && m.Role != "assistant" {
			writeJSONError(w, http.StatusBadRequest, "every message's role must be \"user\" or \"assistant\"")
			return
		}
		if m.Content == "" {
			writeJSONError(w, http.StatusBadRequest, "every message needs non-empty content")
			return
		}
		if len(m.Content) > assistant.MaxMessageContentChars {
			writeJSONError(w, http.StatusBadRequest, "a message's content is too long")
			return
		}
	}
	if req.Messages[len(req.Messages)-1].Role != "user" {
		writeJSONError(w, http.StatusBadRequest, "the last message must be from the user")
		return
	}

	messages := make([]assistant.Message, 0, len(req.Messages)+1)
	messages = append(messages, assistant.Message{Role: "system", Content: assistant.BuildSystemPrompt(req.Context)})
	for _, m := range req.Messages {
		messages = append(messages, assistant.Message{Role: m.Role, Content: m.Content})
	}

	answer, err := h.provider.Ask(r.Context(), messages)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, "Assistant provider error: "+err.Error())
		return
	}

	writeJSON(w, assistantChatResponse{Message: assistantMessage{Role: "assistant", Content: answer}})
}
