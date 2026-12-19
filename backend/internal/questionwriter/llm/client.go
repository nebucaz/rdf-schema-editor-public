// Package llm implements questionwriter.Provider against the Anthropic Messages API, mirroring
// internal/conceptwriter/llm's wire-level plumbing (base URL, x-api-key/anthropic-version headers,
// APIError shape, bounded response-body-snippet logging on a decode failure) exactly, swapping in
// questionwriter's own prompt/parse/cap functions. Each of the two Provider methods is its own
// single Messages API request: a single user message, no system prompt.
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter"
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
	return fmt.Sprintf("questionwriter/llm: request failed with status %d", e.StatusCode)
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

// Client implements questionwriter.Provider via one Anthropic Messages API call per method call.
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

// GenerateQuestions implements questionwriter.Provider: one Messages API request, instructing the
// model to return only a JSON array of alternative competency question strings.
func (c *Client) GenerateQuestions(ctx context.Context, context_ string, instructions string) ([]string, error) {
	text, err := c.request(ctx, questionwriter.BuildQuestionsPrompt(context_, instructions), questionwriter.DefaultMaxTokens())
	if err != nil {
		return nil, err
	}
	out, err := questionwriter.ParseQuestionAlternatives(text)
	if err != nil {
		return nil, fmt.Errorf("questionwriter/llm: %w", err)
	}
	return out, nil
}

// GenerateQuery implements questionwriter.Provider: one Messages API request, instructing the
// model to return only the drafted SPARQL query text.
func (c *Client) GenerateQuery(ctx context.Context, context_ string) (string, error) {
	text, err := c.request(ctx, questionwriter.BuildQueryPrompt(context_), questionwriter.DefaultQueryMaxTokens())
	if err != nil {
		return "", err
	}
	out, err := questionwriter.ParseQueryDraft(text)
	if err != nil {
		return "", fmt.Errorf("questionwriter/llm: %w", err)
	}
	return out, nil
}

// request sends one Messages API call with prompt as the single user message and returns the
// first content block's raw text.
func (c *Client) request(ctx context.Context, prompt string, maxTokens int) (string, error) {
	body := messagesRequest{
		Model:     c.settings.Model,
		MaxTokens: maxTokens,
		Messages:  []message{{Role: "user", Content: prompt}},
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", fmt.Errorf("questionwriter/llm: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("questionwriter/llm: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", c.settings.APIKey)
	req.Header.Set("anthropic-version", anthropicVersion)

	resp, err := c.http.Do(req)
	if err != nil {
		log.Printf("questionwriter/llm: %s: unreachable: %v", c.BaseURL, err)
		return "", fmt.Errorf("questionwriter/llm: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		log.Printf("questionwriter/llm: %s: request failed with status %d", c.BaseURL, resp.StatusCode)
		return "", &APIError{StatusCode: resp.StatusCode}
	}

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("questionwriter/llm: %s: read response: %v", c.BaseURL, err)
		return "", fmt.Errorf("questionwriter/llm: read response: %w", err)
	}

	var decoded messagesResponse
	if err := json.Unmarshal(respBody, &decoded); err != nil {
		log.Printf("questionwriter/llm: %s: decode response: %v (body prefix: %q)", c.BaseURL, err, snippet(respBody, logBodySnippetBytes))
		return "", fmt.Errorf("questionwriter/llm: decode response: %w", err)
	}
	if len(decoded.Content) == 0 {
		return "", fmt.Errorf("questionwriter/llm: empty response content")
	}

	return decoded.Content[0].Text, nil
}

// snippet truncates body to at most n bytes, for logging a hint of a non-JSON response without ever
// logging the whole thing.
func snippet(body []byte, n int) string {
	if len(body) <= n {
		return string(body)
	}
	return string(body[:n])
}
