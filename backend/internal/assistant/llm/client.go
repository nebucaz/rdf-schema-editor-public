// Package llm implements assistant.Provider against the Anthropic Messages API, mirroring
// internal/translation/llm's wire-level plumbing (base URL, x-api-key/anthropic-version headers,
// APIError shape) but as a genuine multi-turn chat completion instead of a "translate N items"
// structured prompt.
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

const (
	defaultBaseURL   = "https://api.anthropic.com"
	anthropicVersion = "2023-06-01"
)

// APIError is a non-2xx Anthropic Messages API response, carrying only the status code.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("assistant/llm: request failed with status %d", e.StatusCode)
}

type message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type messagesRequest struct {
	Model     string    `json:"model"`
	MaxTokens int       `json:"max_tokens"`
	System    string    `json:"system,omitempty"`
	Messages  []message `json:"messages"`
}

type contentBlock struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type messagesResponse struct {
	Content []contentBlock `json:"content"`
}

// Client implements assistant.Provider via one Anthropic Messages API call per Ask.
type Client struct {
	settings translation.LLMSettings
	http     *http.Client
	// BaseURL defaults to the real Anthropic API; overridable for tests.
	BaseURL string
}

// NewClient builds a Client for settings. A nil httpClient uses http.DefaultClient.
func NewClient(settings translation.LLMSettings, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	return &Client{settings: settings, http: httpClient, BaseURL: defaultBaseURL}
}

// Ask implements assistant.Provider: a leading Message{Role: "system", ...} is lifted into the
// request's top-level system field (Anthropic's dedicated mechanism for it) rather than sent as a
// messages array entry; every other message maps 1:1 onto the messages array.
func (c *Client) Ask(ctx context.Context, messages []assistant.Message) (string, error) {
	var system string
	rest := messages
	if len(messages) > 0 && messages[0].Role == "system" {
		system = messages[0].Content
		rest = messages[1:]
	}

	msgs := make([]message, len(rest))
	for i, m := range rest {
		msgs[i] = message{Role: m.Role, Content: m.Content}
	}

	body := messagesRequest{
		Model:     c.settings.Model,
		MaxTokens: assistant.MaxChatTokens,
		System:    system,
		Messages:  msgs,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", fmt.Errorf("assistant/llm: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("assistant/llm: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", c.settings.APIKey)
	req.Header.Set("anthropic-version", anthropicVersion)

	resp, err := c.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("assistant/llm: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", &APIError{StatusCode: resp.StatusCode}
	}

	var decoded messagesResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return "", fmt.Errorf("assistant/llm: decode response: %w", err)
	}
	if len(decoded.Content) == 0 {
		return "", fmt.Errorf("assistant/llm: empty response content")
	}

	return decoded.Content[0].Text, nil
}
