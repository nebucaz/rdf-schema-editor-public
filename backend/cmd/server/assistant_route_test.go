package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/handler"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/jwtauth"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/sync"
)

type fakeAssistantProvider struct{}

func (fakeAssistantProvider) Ask(context.Context, []assistant.Message) (string, error) {
	return "the answer", nil
}

func newAssistantTestRouter(cfg config.Config, assistantHandler *handler.AssistantHandler) http.Handler {
	return newRouter(cfg, &handler.HealthHandler{}, handler.NewSparqlHandler(cfg), handler.NewSourceHandler(sync.NewRegistry(), nil, "", nil), handler.NewValidationHandler(graphdb.NewClient(config.Config{GraphDBEndpointURL: "http://unused"})), handler.NewSharedQueryHandler(graphdb.NewClient(config.Config{GraphDBEndpointURL: "http://unused"}), "https://example.com/o"), handler.NewAnnotationHandler(nil), handler.NewChangeLogHandler(nil), handler.NewPreferencesHandler(nil), handler.NewIssuesHandler(nil, nil), handler.MeHandler{}, handler.ServiceNowPublic{}, handler.NewGlossaryHandler(nil), nil, assistantHandler, nil, nil)
}

// TestNewRouter_AssistantRouteAbsentWhenDisabled confirms the disabled feature is not registered at
// all (404), mirroring the translation route's "no routes when disabled" pattern.
func TestNewRouter_AssistantRouteAbsentWhenDisabled(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	r := newAssistantTestRouter(cfg, nil)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+svc)
	req.AddCookie(&http.Cookie{Name: "Oglala", Value: userTok})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404 when the assistant is disabled", w.Code)
	}
}

// TestNewRouter_AssistantRouteNeedsServiceTokenAndUser mirrors the other app data routes
// (/sparql, /translation/translate, /annotations): the service JWT and a verified user are both
// required.
func TestNewRouter_AssistantRouteNeedsServiceTokenAndUser(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	ah := handler.NewAssistantHandler(fakeAssistantProvider{})
	r := newAssistantTestRouter(cfg, ah)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	body := `{"context":"","messages":[{"role":"user","content":"hi"}]}`
	call := func(withService, withUser bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if withService {
			req.Header.Set("Authorization", "Bearer "+svc)
		}
		if withUser {
			req.AddCookie(&http.Cookie{Name: "Oglala", Value: userTok})
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	if w := call(false, true); w.Code != http.StatusUnauthorized {
		t.Errorf("without service token = %d, want 401", w.Code)
	}
	if w := call(true, false); w.Code != http.StatusUnauthorized || !strings.Contains(w.Body.String(), "Sign in required") {
		t.Errorf("without user = %d %q, want 401 Sign in required", w.Code, w.Body.String())
	}
	if w := call(true, true); w.Code != http.StatusOK {
		t.Errorf("with both = %d, want 200", w.Code)
	}
}

// TestNewRouter_AssistantRouteCSRFGuarded confirms a cross-site browser POST is rejected, like every
// other app data route.
func TestNewRouter_AssistantRouteCSRFGuarded(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	ah := handler.NewAssistantHandler(fakeAssistantProvider{})
	r := newAssistantTestRouter(cfg, ah)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	body := `{"context":"","messages":[{"role":"user","content":"hi"}]}`
	req := httptest.NewRequest(http.MethodPost, "/assistant/chat", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+svc)
	req.AddCookie(&http.Cookie{Name: "Oglala", Value: userTok})
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("cross-site POST status = %d, want 403", w.Code)
	}
}

// TestNewRouter_ConfigAssistantEnabledMatchesTheHandler confirms GET /config's assistant.enabled
// tracks whether the assistant route is actually registered.
func TestNewRouter_ConfigAssistantEnabledMatchesTheHandler(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	ah := handler.NewAssistantHandler(fakeAssistantProvider{})

	cases := []struct {
		name    string
		handler *handler.AssistantHandler
		want    bool
	}{
		{"enabled", ah, true},
		{"disabled", nil, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newAssistantTestRouter(cfg, tc.handler)
			req := httptest.NewRequest(http.MethodGet, "/config", nil)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			var body struct {
				Assistant struct {
					Enabled bool `json:"enabled"`
				} `json:"assistant"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if body.Assistant.Enabled != tc.want {
				t.Errorf("assistant.enabled = %v, want %v", body.Assistant.Enabled, tc.want)
			}
		})
	}
}
