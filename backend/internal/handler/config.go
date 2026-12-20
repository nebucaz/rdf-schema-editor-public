package handler

import (
	"encoding/json"
	"net/http"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
)

// ConfigHandler serves GET /config — the runtime settings a statically built frontend cannot read
// from a server of its own. Nothing secret belongs in the response.
type ConfigHandler struct {
	defaultNamespaceBaseIRI         string
	devLoginEnabled                 bool
	issueTrackerName                string
	issueTrackerEnabled             bool
	sessionHeartbeatIntervalSeconds int
	serviceNow                      ServiceNowPublic
	translation                     TranslationPublic
	assistant                       AssistantPublic
	conceptWriter                   ConceptWriterPublic
	questionWriter                  QuestionWriterPublic
}

// TranslationPublic is the part of the translation settings the UI may see: whether a provider is
// configured at all. No provider name, no key — just enough for the UI to gray itself out.
type TranslationPublic struct {
	Enabled bool `json:"enabled"`
}

// WithTranslation sets the translation block of the reply; without it the feature reads as off.
func (h *ConfigHandler) WithTranslation(p TranslationPublic) *ConfigHandler {
	h.translation = p
	return h
}

// AssistantPublic is the part of the Graph Assistant settings the UI may see: whether the chat
// provider is configured at all (translation.Settings.Enabled() && Provider != ProviderDeepL). No
// provider name, no key — just enough for the UI to gray itself out.
type AssistantPublic struct {
	Enabled bool `json:"enabled"`
}

// WithAssistant sets the assistant block of the reply; without it the feature reads as off.
func (h *ConfigHandler) WithAssistant(p AssistantPublic) *ConfigHandler {
	h.assistant = p
	return h
}

// ConceptWriterPublic is the part of the AI-assisted concept definitions settings the UI may see:
// whether the provider is configured at all (translation.Settings.Enabled() && Provider !=
// ProviderDeepL, identical formula to AssistantPublic). No provider name, no key — just enough for
// the UI to gray itself out.
type ConceptWriterPublic struct {
	Enabled bool `json:"enabled"`
}

// WithConceptWriter sets the conceptWriter block of the reply; without it the feature reads as off.
func (h *ConfigHandler) WithConceptWriter(p ConceptWriterPublic) *ConfigHandler {
	h.conceptWriter = p
	return h
}

// QuestionWriterPublic is the part of the AI-assisted competency-question settings the UI may see:
// whether the provider is configured at all (translation.Settings.Enabled() && Provider !=
// ProviderDeepL, identical formula to ConceptWriterPublic/AssistantPublic). No provider name, no
// key — just enough for the UI to gray itself out.
type QuestionWriterPublic struct {
	Enabled bool `json:"enabled"`
}

// WithQuestionWriter sets the questionWriter block of the reply; without it the feature reads as off.
func (h *ConfigHandler) WithQuestionWriter(p QuestionWriterPublic) *ConfigHandler {
	h.questionWriter = p
	return h
}

// ServiceNowPublic is the part of the ServiceNow settings the UI may see: whether the integration exists,
// its display name, the bulk cap and whether automatic sync runs. No URL, credential or table.
type ServiceNowPublic struct {
	Enabled     bool   `json:"enabled"`
	Name        string `json:"name"`
	BulkCap     int    `json:"bulkCap"`
	SyncEnabled bool   `json:"syncEnabled"`
}

// WithServiceNow sets the ServiceNow block of the reply; without it the integration reads as off.
func (h *ConfigHandler) WithServiceNow(p ServiceNowPublic) *ConfigHandler {
	h.serviceNow = p
	return h
}

// NewConfigHandler snapshots the public settings out of cfg.
func NewConfigHandler(cfg config.Config) *ConfigHandler {
	return &ConfigHandler{
		defaultNamespaceBaseIRI:         cfg.DefaultNamespaceBaseIRI(),
		devLoginEnabled:                 cfg.DevLoginEnabled,
		issueTrackerName:                cfg.IssueTrackerName,
		issueTrackerEnabled:             cfg.IssueTrackerURLTemplate != "",
		sessionHeartbeatIntervalSeconds: int(cfg.SessionHeartbeatInterval.Seconds()),
	}
}

// Get replies `{"defaultNamespaceBaseIri", "devLoginEnabled", "issueTracker": {"name", "enabled"},
// "sessionHeartbeatIntervalSeconds", "serviceNow": {"enabled", "name", "bulkCap", "syncEnabled"},
// "translation": {"enabled"}, "assistant": {"enabled"}, "conceptWriter": {"enabled"},
// "questionWriter": {"enabled"}}`. The tracker URL template itself is never exposed.
func (h *ConfigHandler) Get(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"defaultNamespaceBaseIri":         h.defaultNamespaceBaseIRI,
		"devLoginEnabled":                 h.devLoginEnabled,
		"issueTracker":                    map[string]any{"name": h.issueTrackerName, "enabled": h.issueTrackerEnabled},
		"sessionHeartbeatIntervalSeconds": h.sessionHeartbeatIntervalSeconds,
		"serviceNow":                      h.serviceNow,
		"translation":                     h.translation,
		"assistant":                       h.assistant,
		"conceptWriter":                   h.conceptWriter,
		"questionWriter":                  h.questionWriter,
	})
}
