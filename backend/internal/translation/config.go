package translation

import (
	"fmt"
	"strconv"
	"strings"
)

// Provider selector values of TRANSLATION_PROVIDER.
const (
	ProviderDeepL  = "deepl"
	ProviderLLM    = "llm"
	ProviderCompat = "compat"
)

const defaultBulkCap = 200

const (
	defaultDeepLBaseURL = "https://api-free.deepl.com"
	defaultLLMModel     = "claude-haiku-5-5"
)

// DeepLSettings is what the DeepL provider needs (STORY-666).
type DeepLSettings struct {
	APIKey  string // TRANSLATION_DEEPL_API_KEY
	BaseURL string // TRANSLATION_DEEPL_BASE_URL, default defaultDeepLBaseURL
}

// LLMSettings is what the Claude/LLM provider needs (STORY-667).
type LLMSettings struct {
	APIKey string // TRANSLATION_LLM_API_KEY
	Model  string // TRANSLATION_LLM_MODEL, default defaultLLMModel
}

// LoadDeepLSettings reads TRANSLATION_DEEPL_API_KEY (required) and TRANSLATION_DEEPL_BASE_URL
// (optional, must be https when set, defaults to the free-tier endpoint).
func LoadDeepLSettings(getenv func(string) string) (DeepLSettings, error) {
	key := strings.TrimSpace(getenv("TRANSLATION_DEEPL_API_KEY"))
	if key == "" {
		return DeepLSettings{}, fmt.Errorf("TRANSLATION_PROVIDER=%s requires TRANSLATION_DEEPL_API_KEY", ProviderDeepL)
	}
	base := strings.TrimRight(strings.TrimSpace(getenv("TRANSLATION_DEEPL_BASE_URL")), "/")
	if base == "" {
		base = defaultDeepLBaseURL
	} else if !strings.HasPrefix(base, "https://") {
		return DeepLSettings{}, fmt.Errorf("TRANSLATION_DEEPL_BASE_URL must be an https URL")
	}
	return DeepLSettings{APIKey: key, BaseURL: base}, nil
}

// LoadLLMSettings reads TRANSLATION_LLM_API_KEY (required) and TRANSLATION_LLM_MODEL (optional,
// defaults to a small/cheap model suitable for short-text batch translation).
func LoadLLMSettings(getenv func(string) string) (LLMSettings, error) {
	key := strings.TrimSpace(getenv("TRANSLATION_LLM_API_KEY"))
	if key == "" {
		return LLMSettings{}, fmt.Errorf("TRANSLATION_PROVIDER=%s requires TRANSLATION_LLM_API_KEY", ProviderLLM)
	}
	model := strings.TrimSpace(getenv("TRANSLATION_LLM_MODEL"))
	if model == "" {
		model = defaultLLMModel
	}
	return LLMSettings{APIKey: key, Model: model}, nil
}

// CompatSettings is what the generic Chat-Completions-compatible provider needs (STORY-678). Unlike
// DeepL and LLM, none of its three variables has a default: the whole point of this provider is that
// no single vendor's endpoint or model-id format is privileged over another's.
type CompatSettings struct {
	APIKey  string // TRANSLATION_COMPAT_API_KEY
	BaseURL string // TRANSLATION_COMPAT_BASE_URL, required, must be https
	Model   string // TRANSLATION_COMPAT_MODEL, required
	// MaxTokens is TRANSLATION_COMPAT_MAX_TOKENS: optional, 0 means unset, in which case
	// compat.Client falls back to translation.DefaultMaxTokens(len(items)).
	MaxTokens int
}

// LoadCompatSettings reads TRANSLATION_COMPAT_API_KEY, TRANSLATION_COMPAT_BASE_URL and
// TRANSLATION_COMPAT_MODEL, all required, refusing startup with a clear error naming whichever is
// missing. TRANSLATION_COMPAT_BASE_URL must be https, same guard as TRANSLATION_DEEPL_BASE_URL.
// TRANSLATION_COMPAT_MAX_TOKENS is optional; when set it must be a positive integer, same
// validation shape as TRANSLATION_BULK_CAP.
func LoadCompatSettings(getenv func(string) string) (CompatSettings, error) {
	key := strings.TrimSpace(getenv("TRANSLATION_COMPAT_API_KEY"))
	if key == "" {
		return CompatSettings{}, fmt.Errorf("TRANSLATION_PROVIDER=%s requires TRANSLATION_COMPAT_API_KEY", ProviderCompat)
	}
	base := strings.TrimRight(strings.TrimSpace(getenv("TRANSLATION_COMPAT_BASE_URL")), "/")
	if base == "" {
		return CompatSettings{}, fmt.Errorf("TRANSLATION_PROVIDER=%s requires TRANSLATION_COMPAT_BASE_URL", ProviderCompat)
	}
	if !strings.HasPrefix(base, "https://") {
		return CompatSettings{}, fmt.Errorf("TRANSLATION_COMPAT_BASE_URL must be an https URL")
	}
	model := strings.TrimSpace(getenv("TRANSLATION_COMPAT_MODEL"))
	if model == "" {
		return CompatSettings{}, fmt.Errorf("TRANSLATION_PROVIDER=%s requires TRANSLATION_COMPAT_MODEL", ProviderCompat)
	}
	var maxTokens int
	if v := strings.TrimSpace(getenv("TRANSLATION_COMPAT_MAX_TOKENS")); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return CompatSettings{}, fmt.Errorf("TRANSLATION_COMPAT_MAX_TOKENS must be a positive number")
		}
		maxTokens = n
	}
	return CompatSettings{APIKey: key, BaseURL: base, Model: model, MaxTokens: maxTokens}, nil
}

// Settings is everything the translation feature needs. The zero value, and any value with an empty
// Provider, is disabled: no routes, no client (mirrors servicenow.Settings' shape).
type Settings struct {
	Provider string
	DeepL    DeepLSettings
	LLM      LLMSettings
	Compat   CompatSettings
	// BulkCap is the most items one /translation/translate request may carry (TRANSLATION_BULK_CAP,
	// default 200).
	BulkCap int
}

// Enabled reports whether a provider is configured at all.
func (s Settings) Enabled() bool { return s.Provider != "" }

// LoadSettings reads TRANSLATION_PROVIDER from getenv (the process environment): empty or unset
// leaves the feature disabled with no error. A set value dispatches to that provider's own settings
// loader, whose errors (e.g. a missing API key) propagate as a startup refusal. TRANSLATION_BULK_CAP
// defaults to 200 and must be a positive number when set. No secret is ever included in an error
// message this function returns.
func LoadSettings(getenv func(string) string) (Settings, error) {
	provider := strings.ToLower(strings.TrimSpace(getenv("TRANSLATION_PROVIDER")))
	if provider == "" {
		return Settings{}, nil
	}

	s := Settings{Provider: provider, BulkCap: defaultBulkCap}
	switch provider {
	case ProviderDeepL:
		deepL, err := LoadDeepLSettings(getenv)
		if err != nil {
			return Settings{}, err
		}
		s.DeepL = deepL
	case ProviderLLM:
		llm, err := LoadLLMSettings(getenv)
		if err != nil {
			return Settings{}, err
		}
		s.LLM = llm
	case ProviderCompat:
		compat, err := LoadCompatSettings(getenv)
		if err != nil {
			return Settings{}, err
		}
		s.Compat = compat
	default:
		return Settings{}, fmt.Errorf("TRANSLATION_PROVIDER must be %q, %q or %q", ProviderDeepL, ProviderLLM, ProviderCompat)
	}

	if v := strings.TrimSpace(getenv("TRANSLATION_BULK_CAP")); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return Settings{}, fmt.Errorf("TRANSLATION_BULK_CAP must be a positive number")
		}
		s.BulkCap = n
	}
	return s, nil
}
