// Package deepl implements translation.Provider against DeepL's documented `POST /v2/translate` API
// (https://www.deepl.com/docs-api), following internal/backstage/client.go's simple shape: a base
// URL plus a key, one HTTP client, no auth-strategy complexity DeepL doesn't need.
package deepl

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// targetCodes maps an input BCP-47 tag (lowercased) to DeepL's documented target_lang code — DeepL
// distinguishes regional variants only for a handful of languages (EN-US/EN-GB, PT-PT/PT-BR).
var targetCodes = map[string]string{
	"en": "EN-US", "en-us": "EN-US", "en-gb": "EN-GB",
	"de": "DE", "fr": "FR", "es": "ES", "it": "IT", "nl": "NL",
	"pt": "PT-PT", "pt-pt": "PT-PT", "pt-br": "PT-BR",
	"pl": "PL", "ru": "RU", "ja": "JA", "zh": "ZH",
	"da": "DA", "sv": "SV", "fi": "FI", "nb": "NB", "no": "NB",
	"cs": "CS", "el": "EL", "hu": "HU", "ro": "RO", "sk": "SK",
	"bg": "BG", "et": "ET", "lv": "LV", "lt": "LT", "sl": "SL",
	"tr": "TR", "uk": "UK", "id": "ID", "ko": "KO",
}

// sourceCodes maps a BCP-47 tag to DeepL's source_lang code, which carries no regional variants.
var sourceCodes = map[string]string{
	"en": "EN", "de": "DE", "fr": "FR", "es": "ES", "it": "IT", "nl": "NL",
	"pt": "PT", "pl": "PL", "ru": "RU", "ja": "JA", "zh": "ZH",
	"da": "DA", "sv": "SV", "fi": "FI", "nb": "NO", "no": "NO",
	"cs": "CS", "el": "EL", "hu": "HU", "ro": "RO", "sk": "SK",
	"bg": "BG", "et": "ET", "lv": "LV", "lt": "LT", "sl": "SL",
	"tr": "TR", "uk": "UK", "id": "ID", "ko": "KO",
}

// APIError is a non-2xx DeepL response, carrying only the status code — never the raw response
// body, which may echo the request text back.
type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("deepl: request failed with status %d", e.StatusCode)
}

// Client implements translation.Provider against one DeepL account.
type Client struct {
	settings translation.DeepLSettings
	http     *http.Client
}

// NewClient builds a Client for settings. A nil httpClient uses http.DefaultClient.
func NewClient(settings translation.DeepLSettings, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	return &Client{settings: settings, http: httpClient}
}

// Translate implements translation.Provider: one DeepL request for the whole batch, `text` sent as
// a repeated form field per DeepL's documented batch shape, mapped back in request order.
func (c *Client) Translate(ctx context.Context, items []translation.Item, sourceLang, targetLang string) ([]translation.Item, error) {
	target, ok := targetCodes[strings.ToLower(targetLang)]
	if !ok {
		return nil, fmt.Errorf("deepl: unsupported target language %q", targetLang)
	}
	source, ok := sourceCodes[strings.ToLower(sourceLang)]
	if !ok {
		return nil, fmt.Errorf("deepl: unsupported source language %q", sourceLang)
	}

	form := url.Values{}
	for _, it := range items {
		form.Add("text", it.Text)
	}
	form.Set("source_lang", source)
	form.Set("target_lang", target)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.settings.BaseURL+"/v2/translate", strings.NewReader(form.Encode()))
	if err != nil {
		return nil, fmt.Errorf("deepl: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Authorization", "DeepL-Auth-Key "+c.settings.APIKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("deepl: unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, &APIError{StatusCode: resp.StatusCode}
	}

	var decoded struct {
		Translations []struct {
			Text string `json:"text"`
		} `json:"translations"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return nil, fmt.Errorf("deepl: decode response: %w", err)
	}
	if len(decoded.Translations) != len(items) {
		return nil, fmt.Errorf("deepl: got %d translations for %d items", len(decoded.Translations), len(items))
	}

	out := make([]translation.Item, len(items))
	for i, it := range items {
		out[i] = translation.Item{ID: it.ID, Text: decoded.Translations[i].Text}
	}
	return out, nil
}
