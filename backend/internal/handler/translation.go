package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

// maxTranslationBodyBytes bounds a request body: a batch of short label/definition texts, not a
// bulk document dump.
const maxTranslationBodyBytes = 1 << 20

// TranslationProvider is what the handler needs from a translation.Provider.
type TranslationProvider interface {
	Translate(ctx context.Context, items []translation.Item, sourceLang, targetLang string) ([]translation.Item, error)
}

type translateItem struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

type translateRequest struct {
	SourceLang string          `json:"sourceLang"`
	TargetLang string          `json:"targetLang"`
	Items      []translateItem `json:"items"`
}

type translateResponse struct {
	Items []translateItem `json:"items"`
}

// TranslateHandler serves POST /translation/translate: translates a batch of texts through the
// configured provider. It is only wired into the router when translation.Settings.Enabled()
// (cmd/server/main.go) — never present at all when the feature is off, so a disabled feature answers
// 404, not 503.
type TranslateHandler struct {
	provider TranslationProvider
	bulkCap  int
}

// NewTranslateHandler builds the handler around provider, capping one request's item count at bulkCap.
func NewTranslateHandler(provider TranslationProvider, bulkCap int) *TranslateHandler {
	return &TranslateHandler{provider: provider, bulkCap: bulkCap}
}

// Translate handles POST /translation/translate: `{sourceLang, targetLang, items}` -> `{items}`, in
// the same order. More than bulkCap items is a 400 (not a partial translation); a provider error is
// a 502.
func (h *TranslateHandler) Translate(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxTranslationBodyBytes+1))
	if err == nil && len(raw) > maxTranslationBodyBytes {
		writeJSONError(w, http.StatusRequestEntityTooLarge, "The request is too large")
		return
	}
	var req translateRequest
	if err != nil || json.Unmarshal(raw, &req) != nil {
		writeJSONError(w, http.StatusBadRequest, "Request body must be a JSON object")
		return
	}
	if req.SourceLang == "" || req.TargetLang == "" || len(req.Items) == 0 {
		writeJSONError(w, http.StatusBadRequest, "sourceLang, targetLang and at least one item are required")
		return
	}
	if len(req.Items) > h.bulkCap {
		writeJSONError(w, http.StatusBadRequest, fmt.Sprintf("at most %d items are allowed in one request", h.bulkCap))
		return
	}
	for _, it := range req.Items {
		if it.ID == "" || it.Text == "" {
			writeJSONError(w, http.StatusBadRequest, "every item needs a non-empty id and text")
			return
		}
	}

	items := make([]translation.Item, len(req.Items))
	for i, it := range req.Items {
		items[i] = translation.Item{ID: it.ID, Text: it.Text}
	}

	translated, err := h.provider.Translate(r.Context(), items, req.SourceLang, req.TargetLang)
	if err != nil {
		log.Printf("translation: provider error: %v", err)
		writeJSONError(w, http.StatusBadGateway, "Translation provider error: "+err.Error())
		return
	}

	out := make([]translateItem, len(translated))
	for i, it := range translated {
		out[i] = translateItem{ID: it.ID, Text: it.Text}
	}
	writeJSON(w, translateResponse{Items: out})
}
