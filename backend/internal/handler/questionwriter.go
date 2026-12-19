package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter"
)

// maxQuestionWriterBodyBytes bounds a request body: a bounded grounding context plus capped
// instructions, not an unbounded document dump — defense-in-depth alongside
// questionwriter.MaxContextChars/MaxInstructionsChars.
const maxQuestionWriterBodyBytes = 1 << 20

// QuestionWriterProvider is what the handler needs from a questionwriter.Provider.
type QuestionWriterProvider interface {
	GenerateQuestions(ctx context.Context, context string, instructions string) ([]string, error)
	GenerateQuery(ctx context.Context, context string) (string, error)
}

type questionsRequest struct {
	Context      string `json:"context"`
	Instructions string `json:"instructions"`
}

type questionsResponse struct {
	Alternatives []string `json:"alternatives"`
}

type queryRequest struct {
	Context string `json:"context"`
}

type queryResponse struct {
	Query string `json:"query"`
}

// QuestionWriterHandler serves POST /questionwriter/generate-questions and
// POST /questionwriter/generate-query through the configured provider. It is only wired into the
// router when translation.Settings.Enabled() && Provider != ProviderDeepL (cmd/server/main.go) —
// never present at all when the feature is off, so a disabled feature answers 404, not 503.
type QuestionWriterHandler struct {
	provider QuestionWriterProvider
}

// NewQuestionWriterHandler builds the handler around provider.
func NewQuestionWriterHandler(provider QuestionWriterProvider) *QuestionWriterHandler {
	return &QuestionWriterHandler{provider: provider}
}

// GenerateQuestions handles POST /questionwriter/generate-questions: `{context, instructions}` ->
// `{alternatives}`. An empty context is rejected (there is nothing to ground the alternatives in);
// an empty instructions is accepted as a general "propose useful questions" request.
func (h *QuestionWriterHandler) GenerateQuestions(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxQuestionWriterBodyBytes+1))
	if err == nil && len(raw) > maxQuestionWriterBodyBytes {
		writeJSONError(w, http.StatusRequestEntityTooLarge, "The request is too large")
		return
	}
	var req questionsRequest
	if err != nil || json.Unmarshal(raw, &req) != nil {
		writeJSONError(w, http.StatusBadRequest, "Request body must be a JSON object")
		return
	}

	if req.Context == "" {
		writeJSONError(w, http.StatusBadRequest, "context is required")
		return
	}
	if len(req.Context) > questionwriter.MaxContextChars {
		writeJSONError(w, http.StatusBadRequest, "context is too long")
		return
	}
	if len(req.Instructions) > questionwriter.MaxInstructionsChars {
		writeJSONError(w, http.StatusBadRequest, "instructions is too long")
		return
	}

	alternatives, err := h.provider.GenerateQuestions(r.Context(), req.Context, req.Instructions)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, "Question writer provider error: "+err.Error())
		return
	}

	writeJSON(w, questionsResponse{Alternatives: alternatives})
}

// GenerateQuery handles POST /questionwriter/generate-query: `{context}` -> `{query}`. An empty
// context is rejected. There is no instructions field for this operation: the drafted query is
// grounded entirely in the already-chosen question's context.
func (h *QuestionWriterHandler) GenerateQuery(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxQuestionWriterBodyBytes+1))
	if err == nil && len(raw) > maxQuestionWriterBodyBytes {
		writeJSONError(w, http.StatusRequestEntityTooLarge, "The request is too large")
		return
	}
	var req queryRequest
	if err != nil || json.Unmarshal(raw, &req) != nil {
		writeJSONError(w, http.StatusBadRequest, "Request body must be a JSON object")
		return
	}

	if req.Context == "" {
		writeJSONError(w, http.StatusBadRequest, "context is required")
		return
	}
	if len(req.Context) > questionwriter.MaxContextChars {
		writeJSONError(w, http.StatusBadRequest, "context is too long")
		return
	}

	query, err := h.provider.GenerateQuery(r.Context(), req.Context)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, "Question writer provider error: "+err.Error())
		return
	}

	writeJSON(w, queryResponse{Query: query})
}
