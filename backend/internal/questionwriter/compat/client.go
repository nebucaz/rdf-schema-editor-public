// Package compat implements questionwriter.Provider against the OpenAI Chat Completions wire
// format generically, mirroring internal/conceptwriter/compat's plumbing exactly: generic
// POST {baseURL}/chat/completions, Authorization: Bearer, temperature: 0, and —
// critically — translation.CompatChatCompletionsURL(c.settings.BaseURL) for the request URL, so the
// same real-world gateway quirk already found and fixed for Translate/conceptwriter (never double-
// append /chat/completions when the configured base URL is already the full endpoint) is inherited
// for free rather than re-introduced.
package compat

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// APIError is a non-2xx Chat Completions response, carrying only the status code — never the raw
// response body, which may echo the request text back.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("questionwriter/compat: request failed with status %d", e.StatusCode)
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

// Client implements questionwriter.Provider via one Chat Completions request per method call,
// against whatever service Settings.BaseURL points at.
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

// GenerateQuestions implements questionwriter.Provider: one Chat Completions request, instructing
// the model to return only a JSON array of alternative competency question strings.
func (c *Client) GenerateQuestions(ctx context.Context, context_ string, instructions string) ([]string, error) {
	content, err := c.request(ctx, questionwriter.BuildQuestionsPrompt(context_, instructions), questionwriter.DefaultMaxTokens())
	if err != nil {
		return nil, err
	}
	out, err := questionwriter.ParseQuestionAlternatives(content)
	if err != nil {
		return nil, fmt.Errorf("questionwriter/compat: %w", err)
	}
	return out, nil
}

// GenerateQuery implements questionwriter.Provider: one Chat Completions request, instructing the
// model to return only the drafted SPARQL query text.
func (c *Client) GenerateQuery(ctx context.Context, context_ string) (string, error) {
	content, err := c.request(ctx, questionwriter.BuildQueryPrompt(context_), questionwriter.DefaultQueryMaxTokens())
	if err != nil {
		return "", err
	}
	out, err := questionwriter.ParseQueryDraft(content)
	if err != nil {
		return "", fmt.Errorf("questionwriter/compat: %w", err)
	}
	return out, nil
}

// request sends one Chat Completions call with prompt as the single user message and returns the
// first choice's raw message content.
func (c *Client) request(ctx context.Context, prompt string, defaultMaxTokens int) (string, error) {
	maxTokens := c.settings.MaxTokens
	if maxTokens == 0 {
		maxTokens = defaultMaxTokens
	}
	body := chatCompletionsRequest{
		Model:       c.settings.Model,
		Messages:    []chatMessage{{Role: "user", Content: prompt}},
		Temperature: 0,
		MaxTokens:   maxTokens,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", fmt.Errorf("questionwriter/compat: build request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, translation.CompatChatCompletionsURL(c.settings.BaseURL), bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("questionwriter/compat: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.settings.APIKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("questionwriter/compat: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", &APIError{StatusCode: resp.StatusCode}
	}

	var decoded chatCompletionsResponse
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return "", fmt.Errorf("questionwriter/compat: decode response: %w", err)
	}
	if len(decoded.Choices) == 0 {
		return "", fmt.Errorf("questionwriter/compat: empty response choices")
	}

	return decoded.Choices[0].Message.Content, nil
}
