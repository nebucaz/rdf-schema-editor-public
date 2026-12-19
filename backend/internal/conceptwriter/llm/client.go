// Package llm implements conceptwriter.Provider against the Anthropic Messages API, mirroring
// internal/translation/llm's wire-level plumbing (base URL, x-api-key/anthropic-version headers,
// APIError shape, bounded response-body-snippet logging on a decode failure) exactly, swapping in
// conceptwriter.BuildPrompt/ParseAlternatives/DefaultMaxTokens in place of translation's own
// prompt/parse/cap functions. One Messages API request per Generate call: a single user message, no
// system prompt — the instruction is embedded in the user message itself, same as
// translation.llm.Translate, not lifted into a top-level system field the way assistant.llm.Ask does
// for genuine chat turns.
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

const (
	defaultBaseURL   = "https://api.anthropic.com"
	anthropicVersion = "2023-06-01"

	// logBodySnippetBytes bounds how much of a non-JSON response body is ever logged on a decode
	// failure — enough to recognize an HTML error page, never the whole thing.
	logBodySnippetBytes = 200
)

// APIError is a non-2xx Anthropic Messages API response, carrying only the status code.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("conceptwriter/llm: request failed with status %d", e.StatusCode)
}

type message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type messagesRequest struct {
	Model     string    `json:"model"`
	MaxTokens int       `json:"max_tokens"`
	Messages  []message `json:"messages"`
}

type contentBlock struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type messagesResponse struct {
	Content []contentBlock `json:"content"`
}

// Client implements conceptwriter.Provider via one Anthropic Messages API call per Generate.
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

// Generate implements conceptwriter.Provider: one Messages API request per call, instructing the
// model to return only a JSON array of alternative definition strings.
func (c *Client) Generate(ctx context.Context, context_ string, instructions string) ([]string, error) {
	body := messagesRequest{
		Model:     c.settings.Model,
		MaxTokens: conceptwriter.DefaultMaxTokens(),
		Messages:  []message{{Role: "user", Content: conceptwriter.BuildPrompt(context_, instructions)}},
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/llm: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/llm: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", c.settings.APIKey)
	req.Header.Set("anthropic-version", anthropicVersion)

	resp, err := c.http.Do(req)
	if err != nil {
		log.Printf("conceptwriter/llm: %s: unreachable: %v", c.BaseURL, err)
		return nil, fmt.Errorf("conceptwriter/llm: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		log.Printf("conceptwriter/llm: %s: request failed with status %d", c.BaseURL, resp.StatusCode)
		return nil, &APIError{StatusCode: resp.StatusCode}
	}

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("conceptwriter/llm: %s: read response: %v", c.BaseURL, err)
		return nil, fmt.Errorf("conceptwriter/llm: read response: %w", err)
	}

	var decoded messagesResponse
	if err := json.Unmarshal(respBody, &decoded); err != nil {
		log.Printf("conceptwriter/llm: %s: decode response: %v (body prefix: %q)", c.BaseURL, err, snippet(respBody, logBodySnippetBytes))
		return nil, fmt.Errorf("conceptwriter/llm: decode response: %w", err)
	}
	if len(decoded.Content) == 0 {
		return nil, fmt.Errorf("conceptwriter/llm: empty response content")
	}

	out, err := conceptwriter.ParseAlternatives(decoded.Content[0].Text)
	if err != nil {
		return nil, fmt.Errorf("conceptwriter/llm: %w", err)
	}
	return out, nil
}

// snippet truncates body to at most n bytes, for logging a hint of a non-JSON response without ever
// logging the whole thing.
func snippet(body []byte, n int) string {
	if len(body) <= n {
		return string(body)
	}
	return string(body[:n])
}
