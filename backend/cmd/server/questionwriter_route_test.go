package main

import (
	"context"
	"encoding/json"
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
)

type fakeQuestionWriterRouteProvider struct{}

func (fakeQuestionWriterRouteProvider) GenerateQuestions(context.Context, string, string) ([]string, error) {
	return []string{"one", "two", "three"}, nil
}

func (fakeQuestionWriterRouteProvider) GenerateQuery(context.Context, string) (string, error) {
	return "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }", nil
}

func newQuestionWriterTestRouter(cfg config.Config, questionWriterHandler *handler.QuestionWriterHandler) http.Handler {
	return newRouter(cfg, &handler.HealthHandler{}, handler.NewSparqlHandler(cfg), handler.NewSourceHandler(sync.NewRegistry(), nil, "", nil), handler.NewValidationHandler(graphdb.NewClient(config.Config{GraphDBEndpointURL: "http://unused"})), handler.NewSharedQueryHandler(graphdb.NewClient(config.Config{GraphDBEndpointURL: "http://unused"}), "https://example.com/o"), handler.NewAnnotationHandler(nil), handler.NewChangeLogHandler(nil), handler.NewPreferencesHandler(nil), handler.NewIssuesHandler(nil, nil), handler.MeHandler{}, handler.ServiceNowPublic{}, handler.NewGlossaryHandler(nil), nil, nil, nil, questionWriterHandler)
}

// TestNewRouter_QuestionWriterRoutesAbsentWhenDisabled confirms the disabled feature registers
// neither route at all (404), mirroring the concept writer's "no routes when disabled" pattern.
func TestNewRouter_QuestionWriterRoutesAbsentWhenDisabled(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	r := newQuestionWriterTestRouter(cfg, nil)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	for _, path := range []string{"/questionwriter/generate-questions", "/questionwriter/generate-query"} {
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+svc)
		req.AddCookie(&http.Cookie{Name: "Oglala", Value: userTok})
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if w.Code != http.StatusNotFound {
			t.Errorf("%s status = %d, want 404 when the question writer is disabled", path, w.Code)
		}
	}
}

// TestNewRouter_QuestionWriterRoutesNeedServiceTokenAndUser mirrors the concept writer and other
// app data routes: the service JWT and a verified user are both required.
func TestNewRouter_QuestionWriterRoutesNeedServiceTokenAndUser(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	qh := handler.NewQuestionWriterHandler(fakeQuestionWriterRouteProvider{})
	r := newQuestionWriterTestRouter(cfg, qh)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	cases := []struct {
		path string
		body string
	}{
		{"/questionwriter/generate-questions", `{"context":"Class: Employee","instructions":""}`},
		{"/questionwriter/generate-query", `{"context":"Question: how many employees?"}`},
	}
	for _, tc := range cases {
		call := func(withService, withUser bool) *httptest.ResponseRecorder {
			req := httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader(tc.body))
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
			t.Errorf("%s without service token = %d, want 401", tc.path, w.Code)
		}
		if w := call(true, false); w.Code != http.StatusUnauthorized || !strings.Contains(w.Body.String(), "Sign in required") {
			t.Errorf("%s without user = %d %q, want 401 Sign in required", tc.path, w.Code, w.Body.String())
		}
		if w := call(true, true); w.Code != http.StatusOK {
			t.Errorf("%s with both = %d, want 200", tc.path, w.Code)
		}
	}
}

// TestNewRouter_QuestionWriterRoutesCSRFGuarded confirms a cross-site browser POST is rejected,
// like every other app data route.
func TestNewRouter_QuestionWriterRoutesCSRFGuarded(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	qh := handler.NewQuestionWriterHandler(fakeQuestionWriterRouteProvider{})
	r := newQuestionWriterTestRouter(cfg, qh)
	svc, _ := jwtauth.Mint("svc-secret", "frontend-app", time.Hour)
	userTok, _ := jwtauth.Mint("user-secret", "alice", time.Hour)

	req := httptest.NewRequest(http.MethodPost, "/questionwriter/generate-questions", strings.NewReader(`{"context":"Class: Employee","instructions":""}`))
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

// TestNewRouter_ConfigQuestionWriterEnabledMatchesTheHandler confirms GET /config's
// questionWriter.enabled tracks whether the question writer routes are actually registered.
func TestNewRouter_ConfigQuestionWriterEnabledMatchesTheHandler(t *testing.T) {
	cfg := config.Config{AuthJWTSecret: "svc-secret", UserJWTSecret: "user-secret"}
	qh := handler.NewQuestionWriterHandler(fakeQuestionWriterRouteProvider{})

	cases := []struct {
		name    string
		handler *handler.QuestionWriterHandler
		want    bool
	}{
		{"enabled", qh, true},
		{"disabled", nil, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newQuestionWriterTestRouter(cfg, tc.handler)
			req := httptest.NewRequest(http.MethodGet, "/config", nil)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			var body struct {
				QuestionWriter struct {
					Enabled bool `json:"enabled"`
				} `json:"questionWriter"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if body.QuestionWriter.Enabled != tc.want {
				t.Errorf("questionWriter.enabled = %v, want %v", body.QuestionWriter.Enabled, tc.want)
			}
		})
	}
}
