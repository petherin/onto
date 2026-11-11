package persistence

import (
	"path/filepath"
	"testing"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

func TestWallet_KeptInAFileAndPerPlayer(t *testing.T) {
	want := game.Wallet{Credit: 42, Pool: 2, Permits: []universe.TravelModeVO{universe.UniverseShift}}

	f := NewJSONWallet(filepath.Join(t.TempDir(), "sub", "wallet.json"))
	if w, err := f.Load(); err != nil || w.Credit != 0 {
		t.Fatalf("none yet is an empty wallet: %+v %v", w, err)
	}
	if err := f.Save(want); err != nil {
		t.Fatal(err)
	}
	if w, err := f.Load(); err != nil || w.Credit != 42 || w.Pool != 2 || !w.HasPermit(universe.UniverseShift) {
		t.Fatalf("kept: %+v %v", w, err)
	}

	s, err := OpenStore(filepath.Join(t.TempDir(), "onto.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	a, _, _ := s.NewPlayer()
	b, _, _ := s.NewPlayer()
	if err := s.Player(a).Wallet().Save(want); err != nil {
		t.Fatal(err)
	}
	if w, err := s.Player(a).Wallet().Load(); err != nil || w.Credit != 42 {
		t.Fatalf("a's wallet: %+v %v", w, err)
	}
	if w, err := s.Player(b).Wallet().Load(); err != nil || w.Credit != 0 {
		t.Fatalf("b's is b's own: %+v %v", w, err)
	}
}
