// Command server runs the rdf-schema-editor backend — a standalone Go service that starts as a
// SPARQL gateway passthrough in front of GraphDB and grows into the deployable substrate later
// stories attach Backstage-sync routes and a background worker to (see spec/report/plan.md).
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/joho/godotenv"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/annotations"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/assistant"
	assistantcompat "github.com/nebucaz/rdf-schema-editor/backend/internal/assistant/compat"
	assistantllm "github.com/nebucaz/rdf-schema-editor/backend/internal/assistant/llm"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/backstage"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/changelog"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter"
	conceptwritercompat "github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter/compat"
	conceptwriterllm "github.com/nebucaz/rdf-schema-editor/backend/internal/conceptwriter/llm"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/glossary"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/handler"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/issues"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/preferences"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter"
	questionwritercompat "github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter/compat"
	questionwriterllm "github.com/nebucaz/rdf-schema-editor/backend/internal/questionwriter/llm"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/servicenow"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/sync"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation/compat"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation/deepl"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/translation/llm"
)

func main() {
	if err := godotenv.Load(); err != nil {
		log.Println("no .env file found, using environment variables")
	}

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
	}

	// A set but invalid ServiceNow configuration refuses startup; an empty SERVICENOW_BASE_URL leaves the
	// integration off (spec/service-now-ticket Q14). The ticket routes and the worker that use it follow in later stories.
	snSettings, err := servicenow.LoadSettings(os.Getenv, os.ReadFile)
	if err != nil {
		log.Fatalf("config: %v", err)
	}
	if snSettings.Enabled() {
		log.Printf("ServiceNow integration configured (%s, sync enabled: %t)", snSettings.Table, snSettings.SyncEnabled)
	}

	// An empty TRANSLATION_PROVIDER leaves the feature off with no error; a set but incomplete one
	// (missing the matching API key) refuses startup, same shape as ServiceNow above.
	translationSettings, err := translation.LoadSettings(os.Getenv)
	if err != nil {
		log.Fatalf("config: %v", err)
	}
	var translationHandler *handler.TranslateHandler
	if translationSettings.Enabled() {
		var provider translation.Provider
		switch translationSettings.Provider {
		case translation.ProviderDeepL:
			provider = deepl.NewClient(translationSettings.DeepL, nil)
		case translation.ProviderLLM:
			provider = llm.NewClient(translationSettings.LLM, nil)
		case translation.ProviderCompat:
			provider = compat.NewClient(translationSettings.Compat, nil)
		}
		translationHandler = handler.NewTranslateHandler(provider, translationSettings.BulkCap)
		log.Printf("translation provider configured (%s)", translationSettings.Provider)
		if translationSettings.Provider == translation.ProviderCompat {
			log.Printf("translation: compat base URL = %s", translationSettings.Compat.BaseURL)
		}
	}

	// The Graph Assistant chat feature reuses translationSettings as-is (plan.md's ADR: same API
	// key, same model, same base URL as Translate) and is enabled whenever a chat-capable provider
	// is configured — DeepL has no chat completions API, so it never enables Chat.
	var assistantHandler *handler.AssistantHandler
	if translationSettings.Enabled() && translationSettings.Provider != translation.ProviderDeepL {
		var assistantProvider assistant.Provider
		switch translationSettings.Provider {
		case translation.ProviderLLM:
			assistantProvider = assistantllm.NewClient(translationSettings.LLM, nil)
		case translation.ProviderCompat:
			assistantProvider = assistantcompat.NewClient(translationSettings.Compat, nil)
		}
		assistantHandler = handler.NewAssistantHandler(assistantProvider)
		log.Printf("assistant chat provider configured (%s)", translationSettings.Provider)
	}

	// The AI-assisted concept definitions feature (spec/ai-writer) reuses translationSettings as-is,
	// same formula and same reasoning as the Graph Assistant above.
	var conceptWriterHandler *handler.ConceptWriterHandler
	if translationSettings.Enabled() && translationSettings.Provider != translation.ProviderDeepL {
		var conceptWriterProvider conceptwriter.Provider
		switch translationSettings.Provider {
		case translation.ProviderLLM:
			conceptWriterProvider = conceptwriterllm.NewClient(translationSettings.LLM, nil)
		case translation.ProviderCompat:
			conceptWriterProvider = conceptwritercompat.NewClient(translationSettings.Compat, nil)
		}
		conceptWriterHandler = handler.NewConceptWriterHandler(conceptWriterProvider)
		log.Printf("concept writer provider configured (%s)", translationSettings.Provider)
	}

	// The AI-assisted competency-question feature (spec/competency-question-assistant) reuses
	// translationSettings as-is, same formula and same reasoning as the concept writer above.
	var questionWriterHandler *handler.QuestionWriterHandler
	if translationSettings.Enabled() && translationSettings.Provider != translation.ProviderDeepL {
		var questionWriterProvider questionwriter.Provider
		switch translationSettings.Provider {
		case translation.ProviderLLM:
			questionWriterProvider = questionwriterllm.NewClient(translationSettings.LLM, nil)
		case translation.ProviderCompat:
			questionWriterProvider = questionwritercompat.NewClient(translationSettings.Compat, nil)
		}
		questionWriterHandler = handler.NewQuestionWriterHandler(questionWriterProvider)
		log.Printf("question writer provider configured (%s)", translationSettings.Provider)
	}

	healthHandler := &handler.HealthHandler{}
	sparqlHandler := handler.NewSparqlHandler(cfg)

	gdbClient := graphdb.NewClient(cfg)
	sourceRegistry := sync.NewRegistry()
	backstageSource := backstage.NewClient(cfg.BackstageBaseURL, cfg.BackstageToken)
	sourceRegistry.Register(backstageSource)

	syncEngine := sync.NewEngine(gdbClient, sync.Vocabulary{
		DefaultNamespaceBaseIRI:       cfg.DefaultNamespaceBaseIRI(),
		BackstageKindPredicateIRI:     cfg.BackstageKindPredicateIRI(),
		SyncSourcePredicateIRI:        cfg.SyncSourcePredicateIRI(),
		SyncStatusPredicateIRI:        cfg.SyncStatusPredicateIRI(),
		NamespaceClassIRI:             cfg.NamespaceClassIRI(),
		NamespacePrefixIRI:            cfg.NamespacePrefixPredicateIRI(),
		NamespacePredicateIRI:         cfg.NamespacePredicateIRI(),
		SourceFieldPredicateIRI:       cfg.SourceFieldPredicateIRI(),
		AppSettingsIRI:                cfg.AppSettingsIRI(),
		RepresentsPredicateSettingIRI: cfg.RepresentsPredicateSettingIRI(),
		SourceRelationPredicateIRI:    cfg.SourceRelationPredicateIRI(),
		SyncSourceRefPredicateIRI:     cfg.SyncSourceRefPredicateIRI(),
	})
	sourceHandler := handler.NewSourceHandler(sourceRegistry, gdbClient, cfg.BackstageKindPredicateIRI(), syncEngine)
	validationHandler := handler.NewValidationHandler(gdbClient)
	sharedQueryHandler := handler.NewSharedQueryHandler(gdbClient, cfg.DefaultNamespaceBaseIRI())
	annotationHandler := handler.NewAnnotationHandler(annotations.New(gdbClient, cfg.DefaultNamespaceBaseIRI()))

	changeLogHandler := handler.NewChangeLogHandler(changelog.New(gdbClient, cfg.DefaultNamespaceBaseIRI()))
	preferencesHandler := handler.NewPreferencesHandler(preferences.New(gdbClient, cfg.DefaultNamespaceBaseIRI()))

	var snRunner *servicenow.Runner
	issueStore := issues.NewStore(gdbClient, cfg.DefaultNamespaceBaseIRI())
	issuesService := issues.NewService(issueStore, cfg.DefaultNamespaceBaseIRI(), cfg.IssueTrackerURLTemplate)
	if snSettings.Enabled() {
		snClient := servicenow.NewClient(snSettings, nil)
		snCreator := servicenow.NewCreator(snClient, servicenow.NewRouter(snSettings.File.Routing, gdbClient), snSettings)
		issuesService.EnableTickets(snCreator, issues.TicketOptions{AppURL: snSettings.AppURL, BulkCap: snSettings.BulkCap, NoAutoPush: !snSettings.SyncEnabled})
		issuesService.EnablePush(servicenow.NewPusher(snClient, snSettings))
		snRunner = servicenow.NewRunner(servicenow.NewSyncer(snClient, issueStore, snSettings), issuesService)
	}
	issuesHandler := handler.NewIssuesHandler(issuesService, handler.NewCheckRunner(gdbClient))
	if snRunner != nil {
		issuesHandler.EnableSync(snRunner)
	}
	meHandler := handler.MeHandler{Users: issues.NewDirectory(issueStore)}
	glossaryHandler := handler.NewGlossaryHandler(glossary.New(gdbClient, cfg.DefaultNamespaceBaseIRI(), cfg.SchemaNamespace))

	r := newRouter(cfg, healthHandler, sparqlHandler, sourceHandler, validationHandler, sharedQueryHandler, annotationHandler, changeLogHandler, preferencesHandler, issuesHandler, meHandler, handler.ServiceNowPublic{Enabled: snSettings.Enabled(), Name: "ServiceNow", BulkCap: snSettings.BulkCap, SyncEnabled: snSettings.Enabled() && snSettings.SyncEnabled}, glossaryHandler, translationHandler, assistantHandler, conceptWriterHandler, questionWriterHandler)

	rootCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	syncWorker := &sync.BackstageSyncWorker{
		Engine:   syncEngine,
		Source:   backstageSource,
		Interval: cfg.BackstageSyncInterval,
	}
	go syncWorker.Run(rootCtx)
	if snRunner != nil && snSettings.SyncEnabled {
		snWorker := &servicenow.SyncWorker{Runner: snRunner, Interval: snSettings.SyncInterval}
		go snWorker.Run(rootCtx)
	}

	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		log.Printf("rdf-schema-editor backend listening on :%s\n", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	<-rootCtx.Done()
	stop()

	log.Println("shutting down…")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("server shutdown: %v", err)
	}
}

// newRouter builds the service's chi router: /health stays open (docker-compose.yml's `wget`
// healthcheck can't attach a header, and the route discloses nothing sensitive), every other route except
// the session routes below requires a validly-signed, unexpired bearer JWT (STORY-002) verified against cfg.AuthJWTSecret.
// Extracted from main() so it's testable without starting a real listener.
func newRouter(cfg config.Config, healthHandler *handler.HealthHandler, sparqlHandler *handler.SparqlHandler, sourceHandler *handler.SourceHandler, validationHandler *handler.ValidationHandler, sharedQueryHandler *handler.SharedQueryHandler, annotationHandler *handler.AnnotationHandler, changeLogHandler *handler.ChangeLogHandler, preferencesHandler *handler.PreferencesHandler, issuesHandler *handler.IssuesHandler, meHandler handler.MeHandler, serviceNow handler.ServiceNowPublic, glossaryHandler *handler.GlossaryHandler, translationHandler *handler.TranslateHandler, assistantHandler *handler.AssistantHandler, conceptWriterHandler *handler.ConceptWriterHandler, questionWriterHandler *handler.QuestionWriterHandler) chi.Router {
	r := chi.NewRouter()
	r.Use(chimiddleware.Logger)
	r.Use(chimiddleware.Recoverer)

	r.Get("/health", healthHandler.Check)

	// Session routes: no service token. They carry nothing secret (public settings, the caller's own
	// cookie identity, a dev-only login that is refused in production), and the frontend needs them
	// before it can do anything else — including before a service token is configured in dev.
	// Browser-originated POSTs are still CSRF-guarded.
	r.Group(func(r chi.Router) {
		r.Use(handler.CSRFGuard(cfg.AllowedOrigins))
		r.Use(handler.UserIdentity(cfg.UserJWTSecret))
		r.Get("/me", meHandler.Get)
		r.Get("/config", handler.NewConfigHandler(cfg).WithServiceNow(serviceNow).WithTranslation(handler.TranslationPublic{Enabled: translationHandler != nil}).WithAssistant(handler.AssistantPublic{Enabled: assistantHandler != nil}).WithConceptWriter(handler.ConceptWriterPublic{Enabled: conceptWriterHandler != nil}).WithQuestionWriter(handler.QuestionWriterPublic{Enabled: questionWriterHandler != nil}).Get)
		if cfg.DevLoginEnabled {
			devLogin := handler.NewDevLoginHandler(cfg.UserJWTSecret, cfg.CookieSecure)
			r.Post("/auth/dev-login", devLogin.Login)
			r.Post("/auth/logout", devLogin.Logout)
		}
	})

	r.Group(func(r chi.Router) {
		r.Use(handler.JWTAuth(cfg.AuthJWTSecret))
		r.Use(handler.CSRFGuard(cfg.AllowedOrigins))
		r.Use(handler.UserIdentity(cfg.UserJWTSecret))
		// Service-only: the Backstage sync worker and importctl act without a user.
		r.Get("/sources/{source}/discover", sourceHandler.Discover)
		r.Get("/sources/{source}/raw/{kind}", sourceHandler.Raw)
		r.Post("/sources/{source}/sync", sourceHandler.Sync)
		r.Post("/issues/tickets/sync", issuesHandler.SyncTickets)
		// The glossary API for other tools (STORY-428): read only, service token only, never a cookie alone.
		r.Get("/glossary/schemes", glossaryHandler.Schemes)
		r.Get("/glossary/concepts", glossaryHandler.Concepts)
		r.Get("/glossary/concepts/{id}", glossaryHandler.Concept)

		// Everything the app itself reads or writes needs a signed-in user as well.
		r.Group(func(r chi.Router) {
			r.Use(handler.RequireUser)
			r.Post("/sparql", sparqlHandler.Query)
			r.Post("/sparql/update", sparqlHandler.Update)
			r.Get("/validation/report", validationHandler.Report)
			r.Post("/shared-queries", sharedQueryHandler.Create)
			r.Get("/shared-queries/{id}", sharedQueryHandler.Get)
			r.Post("/annotations", annotationHandler.Create)
			r.Delete("/annotations", annotationHandler.Delete)
			r.Post("/changelog", changeLogHandler.Create)
			r.Get("/changelog", changeLogHandler.List)
			r.Get("/preferences/{key}", preferencesHandler.Get)
			r.Put("/preferences/{key}", preferencesHandler.Put)
			r.Post("/issues/reconcile", issuesHandler.Reconcile)
			r.Get("/issues/report", issuesHandler.Report)
			r.Get("/issues", issuesHandler.List)
			r.Get("/issues/assignees", issuesHandler.Assignees)
			r.Patch("/issues/{id}", issuesHandler.Patch)
			r.Post("/issues/{id}/ticket", issuesHandler.CreateTicket)
			r.Post("/issues/tickets/dry-run", issuesHandler.PlanTickets)
			r.Post("/issues/tickets", issuesHandler.CreateTickets)
			// Only registered when translation.Settings.Enabled() (main.go): absent, not 503, when off.
			if translationHandler != nil {
				r.Post("/translation/translate", translationHandler.Translate)
			}
			// Only registered when translationSettings.Enabled() && Provider != ProviderDeepL
			// (main.go): absent, not 503, when off.
			if assistantHandler != nil {
				r.Post("/assistant/chat", assistantHandler.Chat)
			}
			// Only registered when translationSettings.Enabled() && Provider != ProviderDeepL
			// (main.go): absent, not 503, when off.
			if conceptWriterHandler != nil {
				r.Post("/conceptwriter/generate", conceptWriterHandler.Generate)
			}
			// Only registered when translationSettings.Enabled() && Provider != ProviderDeepL
			// (main.go): absent, not 503, when off.
			if questionWriterHandler != nil {
				r.Post("/questionwriter/generate-questions", questionWriterHandler.GenerateQuestions)
				r.Post("/questionwriter/generate-query", questionWriterHandler.GenerateQuery)
			}
		})
	})

	return r
}
