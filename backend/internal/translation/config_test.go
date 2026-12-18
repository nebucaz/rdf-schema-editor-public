package translation

import (
	"strings"
	"testing"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func TestUnsetProviderDisablesTheFeature(t *testing.T) {
	cases := []map[string]string{
		{},
		{"TRANSLATION_PROVIDER": ""},
		{"TRANSLATION_PROVIDER": "  "},
	}
	for _, m := range cases {
		s, err := LoadSettings(env(m))
		if err != nil {
			t.Fatalf("LoadSettings(%v) error = %v, want nil", m, err)
		}
		if s.Enabled() {
			t.Errorf("LoadSettings(%v).Enabled() = true, want false", m)
		}
	}
}

func TestDeepLProviderDispatchesToItsOwnSettings(t *testing.T) {
	s, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":       "deepl",
		"TRANSLATION_DEEPL_API_KEY":  "secret-key",
		"TRANSLATION_DEEPL_BASE_URL": "https://api.deepl.com",
	}))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if !s.Enabled() {
		t.Fatal("Enabled() = false, want true")
	}
	if s.DeepL.APIKey != "secret-key" || s.DeepL.BaseURL != "https://api.deepl.com" {
		t.Errorf("DeepL settings = %+v", s.DeepL)
	}
}

func TestDeepLProviderRequiresItsAPIKey(t *testing.T) {
	_, err := LoadSettings(env(map[string]string{"TRANSLATION_PROVIDER": "deepl"}))
	if err == nil {
		t.Fatal("want an error when TRANSLATION_DEEPL_API_KEY is missing")
	}
}

func TestLLMProviderDispatchesToItsOwnSettings(t *testing.T) {
	s, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":    "llm",
		"TRANSLATION_LLM_API_KEY": "sk-ant-secret",
		"TRANSLATION_LLM_MODEL":   "claude-haiku-5-5",
	}))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if !s.Enabled() {
		t.Fatal("Enabled() = false, want true")
	}
	if s.LLM.APIKey != "sk-ant-secret" || s.LLM.Model != "claude-haiku-5-5" {
		t.Errorf("LLM settings = %+v", s.LLM)
	}
}

func TestLLMProviderRequiresItsAPIKey(t *testing.T) {
	_, err := LoadSettings(env(map[string]string{"TRANSLATION_PROVIDER": "llm"}))
	if err == nil {
		t.Fatal("want an error when TRANSLATION_LLM_API_KEY is missing")
	}
}

func TestUnrecognizedProviderRefusesStartup(t *testing.T) {
	_, err := LoadSettings(env(map[string]string{"TRANSLATION_PROVIDER": "google"}))
	if err == nil {
		t.Fatal("want an error for an unrecognized TRANSLATION_PROVIDER")
	}
	if got := err.Error(); !strings.Contains(got, "deepl") || !strings.Contains(got, "llm") || !strings.Contains(got, "compat") {
		t.Errorf("error = %q, want it to name all three allowed values", got)
	}
}

func TestCompatProviderDispatchesToItsOwnSettings(t *testing.T) {
	s, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":        "compat",
		"TRANSLATION_COMPAT_API_KEY":  "sk-compat-secret",
		"TRANSLATION_COMPAT_BASE_URL": "https://openrouter.ai/api/v1",
		"TRANSLATION_COMPAT_MODEL":    "openai/gpt-4o-mini",
	}))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if !s.Enabled() {
		t.Fatal("Enabled() = false, want true")
	}
	if s.Compat.APIKey != "sk-compat-secret" || s.Compat.BaseURL != "https://openrouter.ai/api/v1" || s.Compat.Model != "openai/gpt-4o-mini" {
		t.Errorf("Compat settings = %+v", s.Compat)
	}
}

func TestCompatProviderRequiresAPIKeyAndBaseURL(t *testing.T) {
	full := map[string]string{
		"TRANSLATION_PROVIDER":        "compat",
		"TRANSLATION_COMPAT_API_KEY":  "k",
		"TRANSLATION_COMPAT_BASE_URL": "https://example.com/v1",
		"TRANSLATION_COMPAT_MODEL":    "m",
	}
	for _, missing := range []string{"TRANSLATION_COMPAT_API_KEY", "TRANSLATION_COMPAT_BASE_URL"} {
		m := map[string]string{}
		for k, v := range full {
			if k != missing {
				m[k] = v
			}
		}
		if _, err := LoadSettings(env(m)); err == nil {
			t.Errorf("missing %s: want an error, got nil", missing)
		} else if !strings.Contains(err.Error(), missing) {
			t.Errorf("missing %s: error = %q, want it to name the missing variable", missing, err.Error())
		}
	}
}

func TestCompatModelIsOptional(t *testing.T) {
	s, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":        "compat",
		"TRANSLATION_COMPAT_API_KEY":  "k",
		"TRANSLATION_COMPAT_BASE_URL": "https://example.com/v1",
	}))
	if err != nil {
		t.Fatalf("LoadSettings error = %v, want TRANSLATION_COMPAT_MODEL to be optional", err)
	}
	if s.Compat.Model != "" {
		t.Errorf("Compat.Model = %q, want empty when TRANSLATION_COMPAT_MODEL is unset", s.Compat.Model)
	}
}

func TestCompatChatCompletionsURLAppendsSuffixOnce(t *testing.T) {
	if got := CompatChatCompletionsURL("https://api.openai.com/v1"); got != "https://api.openai.com/v1/chat/completions" {
		t.Errorf("CompatChatCompletionsURL() = %q", got)
	}
}

func TestCompatChatCompletionsURLDoesNotDoubleAnAlreadyFullEndpoint(t *testing.T) {
	full := "https://xyz.com/model/v1/chat/completions"
	if got := CompatChatCompletionsURL(full); got != full {
		t.Errorf("CompatChatCompletionsURL() = %q, want %q unchanged", got, full)
	}
}

func TestCompatBaseURLMustBeHTTPS(t *testing.T) {
	_, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":        "compat",
		"TRANSLATION_COMPAT_API_KEY":  "k",
		"TRANSLATION_COMPAT_BASE_URL": "http://example.com/v1",
		"TRANSLATION_COMPAT_MODEL":    "m",
	}))
	if err == nil {
		t.Fatal("want an error for a non-https TRANSLATION_COMPAT_BASE_URL")
	}
}

func TestCompatProviderNoDefaultBaseURLOrModel(t *testing.T) {
	_, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":       "compat",
		"TRANSLATION_COMPAT_API_KEY": "k",
	}))
	if err == nil {
		t.Fatal("want an error: compat has no default base URL or model")
	}
}

func TestCompatMaxTokensUnsetLeavesItZero(t *testing.T) {
	s, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":        "compat",
		"TRANSLATION_COMPAT_API_KEY":  "k",
		"TRANSLATION_COMPAT_BASE_URL": "https://example.com/v1",
		"TRANSLATION_COMPAT_MODEL":    "m",
	}))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if s.Compat.MaxTokens != 0 {
		t.Errorf("MaxTokens = %d, want 0 (unset)", s.Compat.MaxTokens)
	}
}

func TestCompatMaxTokensValidPositiveIntegerIsSet(t *testing.T) {
	s, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER":          "compat",
		"TRANSLATION_COMPAT_API_KEY":    "k",
		"TRANSLATION_COMPAT_BASE_URL":   "https://example.com/v1",
		"TRANSLATION_COMPAT_MODEL":      "m",
		"TRANSLATION_COMPAT_MAX_TOKENS": "2048",
	}))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if s.Compat.MaxTokens != 2048 {
		t.Errorf("MaxTokens = %d, want 2048", s.Compat.MaxTokens)
	}
}

func TestCompatMaxTokensRejectsNonPositiveOrNonNumeric(t *testing.T) {
	for _, bad := range []string{"0", "-5", "not-a-number"} {
		_, err := LoadSettings(env(map[string]string{
			"TRANSLATION_PROVIDER":          "compat",
			"TRANSLATION_COMPAT_API_KEY":    "k",
			"TRANSLATION_COMPAT_BASE_URL":   "https://example.com/v1",
			"TRANSLATION_COMPAT_MODEL":      "m",
			"TRANSLATION_COMPAT_MAX_TOKENS": bad,
		}))
		if err == nil {
			t.Errorf("TRANSLATION_COMPAT_MAX_TOKENS=%q: want a startup error", bad)
		} else if !strings.Contains(err.Error(), "TRANSLATION_COMPAT_MAX_TOKENS") {
			t.Errorf("TRANSLATION_COMPAT_MAX_TOKENS=%q: error = %q, want it to name the variable", bad, err.Error())
		}
	}
}

func TestBulkCapDefaultsAndValidates(t *testing.T) {
	base := map[string]string{"TRANSLATION_PROVIDER": "deepl", "TRANSLATION_DEEPL_API_KEY": "k"}

	s, err := LoadSettings(env(base))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if s.BulkCap != 200 {
		t.Errorf("BulkCap = %d, want default 200", s.BulkCap)
	}

	withCap := func(v string) map[string]string {
		m := map[string]string{}
		for k, val := range base {
			m[k] = val
		}
		m["TRANSLATION_BULK_CAP"] = v
		return m
	}

	s, err = LoadSettings(env(withCap("50")))
	if err != nil {
		t.Fatalf("LoadSettings error = %v", err)
	}
	if s.BulkCap != 50 {
		t.Errorf("BulkCap = %d, want 50", s.BulkCap)
	}

	for _, bad := range []string{"0", "-5", "not-a-number"} {
		if _, err := LoadSettings(env(withCap(bad))); err == nil {
			t.Errorf("TRANSLATION_BULK_CAP=%q: want a startup error", bad)
		}
	}
}

func TestNoErrorMessageContainsTheAPIKey(t *testing.T) {
	_, err := LoadSettings(env(map[string]string{
		"TRANSLATION_PROVIDER": "deepl", "TRANSLATION_DEEPL_API_KEY": "super-secret-key", "TRANSLATION_BULK_CAP": "nope",
	}))
	if err == nil {
		t.Fatal("want an error")
	}
	if strings.Contains(err.Error(), "super-secret-key") {
		t.Errorf("error message leaked the API key: %q", err.Error())
	}
}
