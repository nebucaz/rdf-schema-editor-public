package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/handler"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/jwtauth"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/sync"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
)

type fakeTranslationProvider struct{}

func (fakeTranslationProvider) Translate(context.Context, []translation.Item, string, string) ([]translation.Item, error) {
	return []translation.Item{{ID: "a", Text: "x"}}, nil
}

func newTestRouter(cfg config.Config, translationHandler *handler.TranslateHandler) http.Handler {
	return newRouter(cfg, &handler.HealthHandler{}, handler.NewSparqlHandler(cfg), handler.NewSourceHandler(sync.NewRegistry(), nil, "", nil), handler.NewValidationHandler(graphdb.NewClient(config.Config{GraphDBEndpointURL: "http://unused"})), handler.NewSharedQueryHandler(graphdb.NewClient(config.Config{GraphDBEndpointURL: "http://unused"}), "https://example.com/o"), handler.NewAnnotationHandler(nil), handler.NewChangeLogHandler(nil), handler.NewPreferencesHandler(nil), handler.NewIssuesHandler(nil, nil), handler.MeHandler{}, handler.ServiceNowPublic{}, handler.NewGlossaryHandler(nil), translationHandler, nil, nil, nil)
}

// TestNewRouter_TranslationRouteAbsentWhenDisabled confirms the disabled feature is not registered
// at all (404), mirroring ServiceNow's "no routes when disabled" pattern (STORY-668's AC).
func TestNewRouter_TranslationRouteAbsentWhenDisabled(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	r := newTestRouter(cfg, nil)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+svc)
	req.AddCookie(&http.Cookie{Name: "Oglala", Value: userTok})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404 when translation is disabled", w.Code)
	}
}

// TestNewRouter_TranslationRouteNeedsServiceTokenAndUser mirrors the other app data routes
// (/sparql, /validation/report, /annotations): the service JWT and a verified user are both
// required, same as RequireUser elsewhere.
func TestNewRouter_TranslationRouteNeedsServiceTokenAndUser(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	th := handler.NewTranslateHandler(fakeTranslationProvider{}, 200)
	r := newTestRouter(cfg, th)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	body := `{"sourceLang":"en","targetLang":"de","items":[{"id":"a","text":"x"}]}`
	call := func(withService, withUser bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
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

// TestNewRouter_TranslationRouteCSRFGuarded confirms a cross-site browser POST is rejected, like
// every other app data route.
func TestNewRouter_TranslationRouteCSRFGuarded(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	th := handler.NewTranslateHandler(fakeTranslationProvider{}, 200)
	r := newTestRouter(cfg, th)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	body := `{"sourceLang":"en","targetLang":"de","items":[{"id":"a","text":"x"}]}`
	req := httptest.NewRequest(http.MethodPost, "/translation/translate", strings.NewReader(body))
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
