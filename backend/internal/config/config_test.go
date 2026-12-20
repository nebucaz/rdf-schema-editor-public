package config

import (
	"strings"
	"testing"
	"time"
)

// 64-byte secrets: the shortest the backend accepts (MinJWTSecretBytes).
var (
	testAuthSecret = strings.Repeat("a", MinJWTSecretBytes)
	testUserSecret = strings.Repeat("u", MinJWTSecretBytes)
)

func TestLoad_RequiredVarPresent(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("PORT", "")
	t.Setenv("GRAPHDB_USER", "")
	t.Setenv("GRAPHDB_PASSWORD", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error with required var set: %v", err)
	}
	if cfg.GraphDBEndpointURL != "http://localhost:7201/repositories/rdfschema" {
		t.Errorf("GraphDBEndpointURL = %q, want the configured endpoint", cfg.GraphDBEndpointURL)
	}
	if cfg.Port != "8090" {
		t.Errorf("Port = %q, want default 8090", cfg.Port)
	}
	if cfg.AuthJWTSecret != testAuthSecret {
		t.Errorf("AuthJWTSecret = %q, want the configured secret", cfg.AuthJWTSecret)
	}
}

func TestLoad_RequiredVarMissing(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)

	_, err := Load()
	if err == nil {
		t.Fatal("Load() returned no error with GRAPHDB_ENDPOINT_URL unset, want a fail-fast error")
	}
}

func TestLoad_AuthJWTSecretMissing(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", "")

	_, err := Load()
	if err == nil {
		t.Fatal("Load() returned no error with AUTH_JWT_SECRET unset, want a fail-fast error")
	}
}

func TestLoad_AuthJWTSecretPresent(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.AuthJWTSecret != testAuthSecret {
		t.Errorf("AuthJWTSecret = %q, want the configured secret", cfg.AuthJWTSecret)
	}
}

func TestLoad_PortOverride(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("PORT", "9999")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.Port != "9999" {
		t.Errorf("Port = %q, want 9999", cfg.Port)
	}
}

func TestLoad_SchemaNamespaceDefault(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("PUBLIC_SCHEMA_NAMESPACE", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.SchemaNamespace != defaultSchemaNamespace {
		t.Errorf("SchemaNamespace = %q, want default %q", cfg.SchemaNamespace, defaultSchemaNamespace)
	}
	if cfg.BackstageKindPredicateIRI() != defaultSchemaNamespace+"backstageKind" {
		t.Errorf("BackstageKindPredicateIRI() = %q", cfg.BackstageKindPredicateIRI())
	}
}

func TestLoad_SchemaNamespaceOverride(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("PUBLIC_SCHEMA_NAMESPACE", "http://example.org/schema#")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.SchemaNamespace != "http://example.org/schema#" {
		t.Errorf("SchemaNamespace = %q, want override", cfg.SchemaNamespace)
	}
}

func TestLoad_BackstageSettings(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("BACKSTAGE_BASE_URL", "https://backstage.example.com/api/catalog")
	t.Setenv("BACKSTAGE_TOKEN", "s3cret")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.BackstageBaseURL != "https://backstage.example.com/api/catalog" {
		t.Errorf("BackstageBaseURL = %q", cfg.BackstageBaseURL)
	}
	if cfg.BackstageToken != "s3cret" {
		t.Errorf("BackstageToken = %q", cfg.BackstageToken)
	}
}

func TestLoad_BackstageSettingsOptional(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("BACKSTAGE_BASE_URL", "")
	t.Setenv("BACKSTAGE_TOKEN", "")

	if _, err := Load(); err != nil {
		t.Fatalf("Load() returned error with Backstage settings unset: %v", err)
	}
}

func TestLoad_BackstageSyncIntervalDefault(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("BACKSTAGE_SYNC_INTERVAL", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.BackstageSyncInterval != time.Hour {
		t.Errorf("BackstageSyncInterval = %v, want 1h default", cfg.BackstageSyncInterval)
	}
}

func TestLoad_BackstageSyncIntervalOverride(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("BACKSTAGE_SYNC_INTERVAL", "30m")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.BackstageSyncInterval != 30*time.Minute {
		t.Errorf("BackstageSyncInterval = %v, want 30m", cfg.BackstageSyncInterval)
	}
}

func TestLoad_BackstageSyncIntervalInvalid(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("BACKSTAGE_SYNC_INTERVAL", "not-a-duration")

	if _, err := Load(); err == nil {
		t.Fatal("Load() returned no error with malformed BACKSTAGE_SYNC_INTERVAL")
	}
}

func TestLoad_SessionHeartbeatIntervalDefault(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("SESSION_HEARTBEAT_INTERVAL", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.SessionHeartbeatInterval != 10*time.Minute {
		t.Errorf("SessionHeartbeatInterval = %v, want 10m default", cfg.SessionHeartbeatInterval)
	}
}

func TestLoad_SessionHeartbeatIntervalOverride(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("SESSION_HEARTBEAT_INTERVAL", "5m")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() returned error: %v", err)
	}
	if cfg.SessionHeartbeatInterval != 5*time.Minute {
		t.Errorf("SessionHeartbeatInterval = %v, want 5m", cfg.SessionHeartbeatInterval)
	}
}

func TestLoad_SessionHeartbeatIntervalInvalid(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("SESSION_HEARTBEAT_INTERVAL", "notaduration")

	if _, err := Load(); err == nil {
		t.Fatal("Load() returned no error with malformed SESSION_HEARTBEAT_INTERVAL")
	}
}

func TestLoad_SessionHeartbeatIntervalBelowMinimum(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("SESSION_HEARTBEAT_INTERVAL", "30s")

	_, err := Load()
	if err == nil {
		t.Fatal("Load() returned no error with below-minimum SESSION_HEARTBEAT_INTERVAL")
	}
	if !strings.Contains(err.Error(), "at least 1m0s") {
		t.Errorf("error = %q, want it to mention the 1m minimum", err.Error())
	}
}

func TestConfig_DerivedVocabularyIRIs(t *testing.T) {
	cfg := Config{SchemaNamespace: "http://ld.pageagent.com/rdf-schema-editor/schema#"}

	if got, want := cfg.SyncSourcePredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#syncSource"; got != want {
		t.Errorf("SyncSourcePredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.SyncStatusPredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#syncStatus"; got != want {
		t.Errorf("SyncStatusPredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.NamespaceClassIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#Namespace"; got != want {
		t.Errorf("NamespaceClassIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.NamespacePrefixPredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#prefix"; got != want {
		t.Errorf("NamespacePrefixPredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.NamespacePredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#namespace"; got != want {
		t.Errorf("NamespacePredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.SourceFieldPredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#sourceField"; got != want {
		t.Errorf("SourceFieldPredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.AppSettingsIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#AppSettings"; got != want {
		t.Errorf("AppSettingsIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.RepresentsPredicateSettingIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#representsPredicate"; got != want {
		t.Errorf("RepresentsPredicateSettingIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.SourceRelationPredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#sourceRelation"; got != want {
		t.Errorf("SourceRelationPredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.SyncSourceRefPredicateIRI(), "http://ld.pageagent.com/rdf-schema-editor/schema#syncSourceRef"; got != want {
		t.Errorf("SyncSourceRefPredicateIRI() = %q, want %q", got, want)
	}
	if got, want := cfg.DefaultNamespaceBaseIRI(), "http://ld.pageagent.com/rdf-schema-editor"; got != want {
		t.Errorf("DefaultNamespaceBaseIRI() = %q, want %q", got, want)
	}
}

func TestLoad_AllowedOrigins(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("ALLOWED_ORIGINS", " https://a.example, ,https://b.example ")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() error: %v", err)
	}
	if len(cfg.AllowedOrigins) != 2 || cfg.AllowedOrigins[0] != "https://a.example" || cfg.AllowedOrigins[1] != "https://b.example" {
		t.Errorf("AllowedOrigins = %v, want the two trimmed origins", cfg.AllowedOrigins)
	}
}

func TestLoad_UserJWTSecretOptional(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("USER_JWT_SECRET", "")
	cfg, err := Load()
	if err != nil || cfg.UserJWTSecret != "" {
		t.Fatalf("Load() = %q, %v; want empty secret and no error", cfg.UserJWTSecret, err)
	}
	t.Setenv("USER_JWT_SECRET", testUserSecret)
	if cfg, _ = Load(); cfg.UserJWTSecret != testUserSecret {
		t.Errorf("UserJWTSecret = %q", cfg.UserJWTSecret)
	}
}

func TestLoad_DevLoginEnabled(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("USER_JWT_SECRET", testUserSecret) // required when the dev login is on
	for value, want := range map[string]bool{"": false, "false": false, "true": true} {
		t.Setenv("DEV_LOGIN_ENABLED", value)
		cfg, err := Load()
		if err != nil || cfg.DevLoginEnabled != want {
			t.Errorf("DEV_LOGIN_ENABLED=%q: DevLoginEnabled = %v, err %v; want %v", value, cfg.DevLoginEnabled, err, want)
		}
	}
}

func TestLoad_DevLoginRefusals(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("DEV_LOGIN_ENABLED", "true")
	t.Setenv("USER_JWT_SECRET", testUserSecret)

	t.Setenv("APP_ENV", "production")
	if _, err := Load(); err == nil {
		t.Error("Load() accepted DEV_LOGIN_ENABLED=true with APP_ENV=production")
	}

	t.Setenv("APP_ENV", "development")
	if _, err := Load(); err != nil {
		t.Errorf("Load() with APP_ENV=development: %v", err)
	}

	t.Setenv("USER_JWT_SECRET", "")
	if _, err := Load(); err == nil {
		t.Error("Load() accepted DEV_LOGIN_ENABLED=true without USER_JWT_SECRET")
	}

	t.Setenv("DEV_LOGIN_ENABLED", "false")
	t.Setenv("APP_ENV", "production")
	if _, err := Load(); err != nil {
		t.Errorf("production without dev login must start: %v", err)
	}
}

func TestLoad_CookieSecure(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
	t.Setenv("COOKIE_SECURE", "true")
	if cfg, _ := Load(); !cfg.CookieSecure {
		t.Error("COOKIE_SECURE=true not parsed")
	}
}

func TestLoad_JWTSecretMinimumLength(t *testing.T) {
	t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
	short, exact := strings.Repeat("a", MinJWTSecretBytes-1), strings.Repeat("a", MinJWTSecretBytes)

	cases := []struct {
		name, auth, user string
		wantErr          string // substring; empty = Load must succeed
	}{
		{"auth 63 bytes", short, "", "AUTH_JWT_SECRET"},
		{"auth 64 bytes", exact, "", ""},
		{"user 63 bytes", exact, short, "USER_JWT_SECRET"},
		{"user 64 bytes", exact, exact, ""},
		{"user unset", exact, "", ""},
		{"auth unset keeps the required error", "", "", "AUTH_JWT_SECRET is required"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("AUTH_JWT_SECRET", tc.auth)
			t.Setenv("USER_JWT_SECRET", tc.user)
			_, err := Load()
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("Load() error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("Load() error = %v, want it to contain %q", err, tc.wantErr)
			}
			if tc.auth != "" && strings.Contains(err.Error(), tc.auth) || tc.user != "" && strings.Contains(err.Error(), tc.user) {
				t.Errorf("error %q echoes a secret", err)
			}
			if tc.auth != "" && !strings.Contains(err.Error(), "64") {
				t.Errorf("error %q does not state the required length", err)
			}
		})
	}
}

func TestLoad_IssueTrackerTemplate(t *testing.T) {
	cases := []struct {
		name, tpl string
		wantErr   string
	}{
		{"unset", "", ""},
		{"valid", "https://x.service-now.com/nav_to.do?uri=incident.do?number={id}", ""},
		{"missing placeholder", "https://x.example/incident", "{id}"},
		{"http", "http://x.example/?n={id}", "https"},
		{"no host", "https:///?n={id}", "https"},
		{"not a url", "https://x.example/%zz?n={id}", "valid URL"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("GRAPHDB_ENDPOINT_URL", "http://localhost:7201/repositories/rdfschema")
			t.Setenv("AUTH_JWT_SECRET", testAuthSecret)
			t.Setenv("ISSUE_TRACKER_URL_TEMPLATE", tc.tpl)
			t.Setenv("ISSUE_TRACKER_NAME", " ServiceNow ")
			cfg, err := Load()
			if tc.wantErr == "" {
				if err != nil || cfg.IssueTrackerURLTemplate != tc.tpl || cfg.IssueTrackerName != "ServiceNow" {
					t.Errorf("cfg = %+v err = %v", cfg, err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Errorf("err = %v, want it to mention %q", err, tc.wantErr)
			}
		})
	}
}
