package validation

import (
	"encoding/json"
	"os"
	"testing"
)

func tagged(value, lang string) AssertedValue {
	return AssertedValue{Predicate: "p", Value: value, Datatype: rdfLangString, Lang: lang}
}

func languageSnapshot(list []string, values ...AssertedValue) ValidationSnapshot {
	return lengthSnapshot(PropertyConstraint{LanguageIn: list}, values...)
}

func TestCheckSnapshot_LanguageInFlagsUnlistedAndMissingTags(t *testing.T) {
	list := []string{"en", "de"}
	if got := CheckSnapshot(languageSnapshot(list, tagged("a", "en"), tagged("b", "de"))); len(got) != 0 {
		t.Errorf("listed tags: %+v", got)
	}
	got := CheckSnapshot(languageSnapshot(list, tagged("c", "fr")))
	if countByConstraint(got, "languageIn") != 1 || got[0].Value == nil || *got[0].Value != "c" {
		t.Errorf("unlisted tag: %+v", got)
	}
	if got := CheckSnapshot(languageSnapshot(list, text("untagged"))); countByConstraint(got, "languageIn") != 1 {
		t.Errorf("an untagged literal has no language: %+v", got)
	}
	for _, v := range []AssertedValue{{Predicate: "p", IsIRI: true, Value: "http://ns#a"}, {Predicate: "p", IsBlank: true, Value: "b0"}} {
		if got := CheckSnapshot(languageSnapshot(list, v)); countByConstraint(got, "languageIn") != 1 {
			t.Errorf("%+v is not a language-tagged literal: %+v", v, got)
		}
	}
}

func TestCheckSnapshot_LanguageInUsesLanguageRanges(t *testing.T) {
	if got := CheckSnapshot(languageSnapshot([]string{"en"}, tagged("a", "en-US"), tagged("b", "EN-gb"))); len(got) != 0 {
		t.Errorf("the range en matches en-US and EN-gb: %+v", got)
	}
	if got := CheckSnapshot(languageSnapshot([]string{"en"}, tagged("a", "eng"))); countByConstraint(got, "languageIn") != 1 {
		t.Errorf("en must not match eng: %+v", got)
	}
	if got := CheckSnapshot(languageSnapshot([]string{"de-CH"}, tagged("a", "de"))); countByConstraint(got, "languageIn") != 1 {
		t.Errorf("de-CH does not cover plain de: %+v", got)
	}
}

func TestFetchListConstraints_LanguageInLandsOnTheConstraint(t *testing.T) {
	server, _ := newCapturingServer(t, func(query string) string {
		return `{"results":{"bindings":[
			{"class":{"type":"uri","value":"http://ns#T"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#p"},"kind":{"type":"literal","value":"languageIn"},"value":{"type":"literal","value":"en"}},
			{"class":{"type":"uri","value":"http://ns#T"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#p"},"kind":{"type":"literal","value":"languageIn"},"value":{"type":"literal","value":"de-CH"}}
		]}}`
	})
	defer server.Close()
	own := map[string][]PropertyConstraint{"http://ns#T": {{ShapeIri: "http://ns#S", Path: "http://ns#p"}}}
	if err := addListConstraints(testCtx(), testClient(server.URL), own); err != nil {
		t.Fatal(err)
	}
	if got := own["http://ns#T"][0].LanguageIn; len(got) != 2 || got[0] != "en" || got[1] != "de-CH" {
		t.Errorf("LanguageIn = %v", got)
	}
}

func TestIgnoredPropertyKeys_LanguageInIsEvaluated(t *testing.T) {
	if !isIgnoredPropertyKey(shLanguageIn) {
		t.Error("sh:languageIn is checked now")
	}
}

// Shared with the TypeScript suite (facet-golden.spec.ts): both sides accept and refuse the same language tags.
func TestLanguageTags_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/facets.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		LanguageTag []struct {
			Name  string `json:"name"`
			Tag   string `json:"tag"`
			Valid bool   `json:"valid"`
		} `json:"languageTag"`
		LanguageMatch []struct {
			Name    string `json:"name"`
			Range   string `json:"range"`
			Tag     string `json:"tag"`
			Matches bool   `json:"matches"`
		} `json:"languageMatch"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if len(golden.LanguageTag) < 8 || len(golden.LanguageMatch) < 5 {
		t.Fatal("too few vectors")
	}
	for _, v := range golden.LanguageTag {
		if got := validLanguageRange(v.Tag); got != v.Valid {
			t.Errorf("%s: valid = %v, want %v", v.Name, got, v.Valid)
		}
	}
	for _, v := range golden.LanguageMatch {
		if got := languageMatches(v.Tag, v.Range); got != v.Matches {
			t.Errorf("%s: matches = %v, want %v", v.Name, got, v.Matches)
		}
	}
}
