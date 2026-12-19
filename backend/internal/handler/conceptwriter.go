package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter"
)

// maxConceptWriterBodyBytes bounds a request body: a bounded grounding context plus capped
// instructions, not an unbounded document dump — defense-in-depth alongside
// conceptwriter.MaxContextChars/MaxInstructionsChars.
const maxConceptWriterBodyBytes = 1 << 20

// ConceptWriterProvider is what the handler needs from a conceptwriter.Provider.
type ConceptWriterProvider interface {
	Generate(ctx context.Context, context string, instructions string) ([]string, error)
}

type conceptWriterRequest struct {
	Context      string `json:"context"`
	Instructions string `json:"instructions"`
}

type conceptWriterResponse struct {
	Alternatives []string `json:"alternatives"`
}

// ConceptWriterHandler serves POST /conceptwriter/generate: one "compose alternative definitions"
// call through the configured provider. It is only wired into the router when
// translation.Settings.Enabled() && Provider != ProviderDeepL (cmd/server/main.go) — never present
// at all when the feature is off, so a disabled feature answers 404, not 503.
type ConceptWriterHandler struct {
	provider ConceptWriterProvider
}

// NewConceptWriterHandler builds the handler around provider.
func NewConceptWriterHandler(provider ConceptWriterProvider) *ConceptWriterHandler {
	return &ConceptWriterHandler{provider: provider}
}

// Generate handles POST /conceptwriter/generate: `{context, instructions}` -> `{alternatives}`. An
// empty context is rejected (there is nothing to ground the alternatives in); an empty instructions
// is accepted as a general-improvement request.
func (h *ConceptWriterHandler) Generate(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxConceptWriterBodyBytes+1))
	if err == nil && len(raw) > maxConceptWriterBodyBytes {
		writeJSONError(w, http.StatusRequestEntityTooLarge, "The request is too large")
		return
	}
	var req conceptWriterRequest
	if err != nil || json.Unmarshal(raw, &req) != nil {
		writeJSONError(w, http.StatusBadRequest, "Request body must be a JSON object")
		return
	}

	if req.Context == "" {
		writeJSONError(w, http.StatusBadRequest, "context is required")
		return
	}
	if len(req.Context) > conceptwriter.MaxContextChars {
		writeJSONError(w, http.StatusBadRequest, "context is too long")
		return
	}
	if len(req.Instructions) > conceptwriter.MaxInstructionsChars {
		writeJSONError(w, http.StatusBadRequest, "instructions is too long")
		return
	}

	alternatives, err := h.provider.Generate(r.Context(), req.Context, req.Instructions)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, "Concept writer provider error: "+err.Error())
		return
	}

	writeJSON(w, conceptWriterResponse{Alternatives: alternatives})
}
