// Package compat implements conceptwriter.Provider against the OpenAI Chat Completions wire format
// generically, mirroring internal/translation/compat's plumbing exactly: generic
// POST {baseURL}/chat/completions, Authorization: Bearer, temperature: 0, and —
// critically — translation.CompatChatCompletionsURL(c.settings.BaseURL) for the request URL, so the
// same real-world gateway quirk already found and fixed for Translate (never double-append
// /chat/completions when the configured base URL is already the full endpoint) is inherited for
// free rather than re-introduced.
package compat

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// APIError is a non-2xx Chat Completions response, carrying only the status code — never the raw
// response body, which may echo the request text back.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("conceptwriter/compat: request failed with status %d", e.StatusCode)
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

// Client implements conceptwriter.Provider via one Chat Completions request per Generate, against
// whatever service Settings.BaseURL points at.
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

// Generate implements conceptwriter.Provider: one Chat Completions request per call, instructing
// the model to return only a JSON array of alternative definition strings.
func (c *Client) Generate(ctx context.Context, context_ string, instructions string) ([]string, error) {
	maxTokens := c.settings.MaxTokens
	if maxTokens == 0 {
		maxTokens = conceptwriter.DefaultMaxTokens()
	}
	body := chatCompletionsRequest{
		Model:       c.settings.Model,
		Messages:    []chatMessage{{Role: "user", Content: conceptwriter.BuildPrompt(context_, instructions)}},
		Temperature: 0,
		MaxTokens:   maxTokens,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/compat: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, translation.CompatChatCompletionsURL(c.settings.BaseURL), bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/compat: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.settings.APIKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/compat: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, &APIError{StatusCode: resp.StatusCode}
	}

	var decoded chatCompletionsResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return nil, fmt.Errorf("conceptwriter/compat: decode response: %w", err)
	}
	if len(decoded.Choices) == 0 {
		return nil, fmt.Errorf("conceptwriter/compat: empty response choices")
	}

	out, err := conceptwriter.ParseAlternatives(decoded.Choices[0].Message.Content)
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/compat: %w", err)
	}
	return out, nil
}
