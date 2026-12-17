// Package translation defines the pluggable machine-translation provider boundary behind the
// Translate action (spec/auto-translate-voc): one Provider interface, env-gated Settings, and the
// concrete DeepL/Claude implementations that satisfy it.
package translation

import "context"

// Item is one text to translate, carried through by its caller-assigned id so a batch response can
// be matched back to its request item without relying on array position alone.
type Item struct {
	ID   string
	Text string
}

// Provider translates a batch of items from sourceLang to targetLang (BCP-47 tags), returning one
// translated Item per input item, in the same order with the same ids.
type Provider interface {
	Translate(ctx context.Context, items []Item, sourceLang, targetLang string) ([]Item, error)
}
