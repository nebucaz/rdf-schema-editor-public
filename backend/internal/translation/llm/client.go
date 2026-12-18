// Package llm implements translation.Provider against the Anthropic Messages API
// (https://docs.anthropic.com/en/api/messages). The Go backend has no existing Anthropic SDK
// dependency, so this is a small hand-written HTTP client, same spirit as
// internal/backstage/client.go rather than a new third-party SDK dependency.
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"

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
	return fmt.Sprintf("llm: request failed with status %d", e.StatusCode)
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

// Client implements translation.Provider via one Anthropic Messages API call per batch.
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

// Translate implements translation.Provider: one Messages API request per call, instructing the
// model to return only a JSON array of translated strings in the same order as the input.
func (c *Client) Translate(ctx context.Context, items []translation.Item, sourceLang, targetLang string) ([]translation.Item, error) {
	body := messagesRequest{
		Model:     c.settings.Model,
		MaxTokens: translation.DefaultMaxTokens(len(items)),
		Messages:  []message{{Role: "user", Content: translation.BuildChatPrompt(items, sourceLang, targetLang)}},
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("llm: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("llm: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", c.settings.APIKey)
	req.Header.Set("anthropic-version", anthropicVersion)

	resp, err := c.http.Do(req)
	if err != nil {
		log.Printf("llm: %s: unreachable: %v", c.BaseURL, err)
		return nil, fmt.Errorf("llm: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		log.Printf("llm: %s: request failed with status %d", c.BaseURL, resp.StatusCode)
		return nil, &APIError{StatusCode: resp.StatusCode}
	}

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("llm: %s: read response: %v", c.BaseURL, err)
		return nil, fmt.Errorf("llm: read response: %w", err)
	}

	var decoded messagesResponse
	if err := json.Unmarshal(respBody, &decoded); err != nil {
		log.Printf("llm: %s: decode response: %v (body prefix: %q)", c.BaseURL, err, snippet(respBody, logBodySnippetBytes))
		return nil, fmt.Errorf("llm: decode response: %w", err)
	}
	if len(decoded.Content) == 0 {
		return nil, fmt.Errorf("llm: empty response content")
	}

	out, err := translation.ParseChatTranslations(decoded.Content[0].Text, items)
	if err != nil {
		return nil, fmt.Errorf("llm: %w", err)
	}
	return out, nil
}

// snippet truncates body to at most n bytes, for logging a hint of a non-JSON response without
// ever logging the whole thing.
func snippet(body []byte, n int) string {
	if len(body) <= n {
		return string(body)
	}
	return string(body[:n])
}
