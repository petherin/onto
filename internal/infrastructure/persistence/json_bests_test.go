package persistence

import (
	"path/filepath"
	"testing"

	"github.com/petherin/onto/internal/domain/game"
)

func TestJSONBests_RoundTrip(t *testing.T) {
	store := NewJSONBests(filepath.Join(t.TempDir(), "sub", "bests.json"))
	got, err := store.Load()
	if err != nil || len(got) != 0 {
		t.Fatalf("a missing file loads as no bests, got %v, %v", got, err)
	}
	want := map[string]game.Best{"daily-2026-11-09": {Stars: 3, Cost: 212, Par: 230}}
	if err := store.Save(want); err != nil {
		t.Fatal(err)
	}
	got, err = store.Load()
	if err != nil || got["daily-2026-11-09"] != want["daily-2026-11-09"] {
		t.Fatalf("got %v, %v; want %v", got, err, want)
	}
}
