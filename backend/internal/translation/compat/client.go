// Package compat implements translation.Provider against the OpenAI Chat Completions wire format
// generically — not a single named vendor. It works with OpenAI itself, but just as easily with
// OpenRouter, Groq, Together, Fireworks, Azure OpenAI, or a self-hosted server (vLLM, Ollama, LM
// Studio) — anything speaking `POST {baseURL}/chat/completions` with `Authorization: Bearer <key>`.
package compat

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

// logBodySnippetBytes bounds how much of a non-JSON response body is ever logged on a decode
// failure — enough to recognize an HTML error page, never the whole thing.
const logBodySnippetBytes = 200

// APIError is a non-2xx Chat Completions response, carrying only the status code — never the raw
// response body, which may echo the request text back.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("compat: request failed with status %d", e.StatusCode)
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

// Client implements translation.Provider via one Chat Completions request per batch, against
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

// Translate implements translation.Provider: one Chat Completions request per call, instructing the
// model to return only a JSON array of translated strings in the same order as the input.
func (c *Client) Translate(ctx context.Context, items []translation.Item, sourceLang, targetLang string) ([]translation.Item, error) {
	maxTokens := c.settings.MaxTokens
	if maxTokens == 0 {
		maxTokens = translation.DefaultMaxTokens(len(items))
	}
	body := chatCompletionsRequest{
		Model:       c.settings.Model,
		Messages:    []chatMessage{{Role: "user", Content: translation.BuildChatPrompt(items, sourceLang, targetLang)}},
		Temperature: 0,
		MaxTokens:   maxTokens,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("compat: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, translation.CompatChatCompletionsURL(c.settings.BaseURL), bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("compat: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.settings.APIKey)

	resp, err := c.http.Do(req)
	if err != nil {
		log.Printf("compat: %s: unreachable: %v", c.settings.BaseURL, err)
		return nil, fmt.Errorf("compat: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		log.Printf("compat: %s: request failed with status %d", c.settings.BaseURL, resp.StatusCode)
		return nil, &APIError{StatusCode: resp.StatusCode}
	}

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("compat: %s: read response: %v", c.settings.BaseURL, err)
		return nil, fmt.Errorf("compat: read response: %w", err)
	}

	var decoded chatCompletionsResponse
	if err := json.Unmarshal(respBody, &decoded); err != nil {
		log.Printf("compat: %s: decode response: %v (body prefix: %q)", c.settings.BaseURL, err, snippet(respBody, logBodySnippetBytes))
		return nil, fmt.Errorf("compat: decode response: %w", err)
	}
	if len(decoded.Choices) == 0 {
		return nil, fmt.Errorf("compat: empty response choices")
	}

	out, err := translation.ParseChatTranslations(decoded.Choices[0].Message.Content, items)
	if err != nil {
		return nil, fmt.Errorf("compat: %w", err)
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
