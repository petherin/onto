package persistence

import (
	"path/filepath"
	"testing"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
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

func TestJSONUnlocks_RoundTrip(t *testing.T) {
	store := NewJSONUnlocks(filepath.Join(t.TempDir(), "unlocks.json"))
	if got, err := store.Load(); err != nil || len(got) != 0 {
		t.Fatalf("none learned yet, got %v, %v", got, err)
	}
	want := []universe.TravelModeVO{universe.ConsensusShift, universe.ObserverShift}
	if err := store.Save(want); err != nil {
		t.Fatal(err)
	}
	if got, err := store.Load(); err != nil || len(got) != 2 || got[1] != universe.ObserverShift {
		t.Fatalf("got %v, %v", got, err)
	}
}

func TestJSONJournal_RoundTrip(t *testing.T) {
	store := NewJSONJournal(filepath.Join(t.TempDir(), "journal.json"))
	if got, err := store.Load(); err != nil || len(got.Photos) != 0 {
		t.Fatalf("empty to begin with, got %v, %v", got, err)
	}
	want := game.Journal{Photos: []string{"two-moons", "sky-grid"}, Achievements: []string{"first-photo"}}
	if err := store.Save(want); err != nil {
		t.Fatal(err)
	}
	if got, err := store.Load(); err != nil || len(got.Photos) != 2 || got.Achievements[0] != "first-photo" {
		t.Fatalf("got %v, %v", got, err)
	}
}
