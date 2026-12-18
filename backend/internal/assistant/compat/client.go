// Package compat implements assistant.Provider against the OpenAI Chat Completions wire format
// generically, mirroring internal/translation/compat's plumbing (POST {baseURL}/chat/completions,
// Authorization: Bearer <key>) but as a genuine multi-turn chat completion instead of a
// "translate N items" structured prompt.
package compat

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// APIError is a non-2xx Chat Completions response, carrying only the status code — never the raw
// response body, which may echo the request text back.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("assistant/compat: request failed with status %d", e.StatusCode)
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatCompletionsRequest struct {
	Model       string        `json:"model,omitempty"`
	Messages    []chatMessage `json:"messages"`
	Temperature float64       `json:"temperature"`
	MaxTokens   int           `json:"max_tokens"`
}

type chatCompletionsResponse struct {
	Choices []struct {
		Message chatMessage `json:"message"`
	} `json:"choices"`
}

// Client implements assistant.Provider via one Chat Completions request per Ask, against whatever
// service Settings.BaseURL points at.
type Client struct {
	settings translation.CompatSettings
	http     *http.Client
}

// NewClient builds a Client for settings. A nil httpClient uses http.DefaultClient.
func NewClient(settings translation.CompatSettings, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	return &Client{settings: settings, http: httpClient}
}

// Ask implements assistant.Provider: messages map 1:1 onto the request's messages array with no
// transformation — a leading Message{Role: "system", ...} passes straight through as a
// role: "system" entry, since OpenAI Chat Completions has no separate top-level system field.
func (c *Client) Ask(ctx context.Context, messages []assistant.Message) (string, error) {
	maxTokens := c.settings.MaxTokens
	if maxTokens == 0 {
		maxTokens = assistant.MaxChatTokens
	}

	msgs := make([]chatMessage, len(messages))
	for i, m := range messages {
		msgs[i] = chatMessage{Role: m.Role, Content: m.Content}
	}

	body := chatCompletionsRequest{
		Model:       c.settings.Model,
		Messages:    msgs,
		Temperature: 0,
		MaxTokens:   maxTokens,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", fmt.Errorf("assistant/compat: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, translation.CompatChatCompletionsURL(c.settings.BaseURL), bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("assistant/compat: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.settings.APIKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("assistant/compat: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", &APIError{StatusCode: resp.StatusCode}
	}

	var decoded chatCompletionsResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return "", fmt.Errorf("assistant/compat: decode response: %w", err)
	}
	if len(decoded.Choices) == 0 {
		return "", fmt.Errorf("assistant/compat: empty response choices")
	}

	return decoded.Choices[0].Message.Content, nil
}
