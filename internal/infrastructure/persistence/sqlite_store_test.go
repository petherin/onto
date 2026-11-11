package persistence

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/petherin/onto/internal/domain/game"
	"github.com/petherin/onto/internal/domain/universe"
)

func TestStore_PlayersKeepTheirOwn(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "onto.db")
	s, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	a, codeA, err := s.NewPlayer()
	if err != nil || len(a) != 32 || len(codeA) != 11 || codeA[5] != '-' {
		t.Fatalf("a secret id and a readable code: %q %q %v", a, codeA, err)
	}
	b, _, _ := s.NewPlayer()
	if a == b || !s.Known(a) || s.Known("nobody") || s.Known("") {
		t.Fatal("players are told apart")
	}
	if id, ok := s.Claim(" " + codeA[:5] + codeA[6:] + " "); !ok || id != a {
		t.Fatal("a code claims its player, however it's typed")
	}
	if _, ok := s.Claim("AAAAA-AAAAA"); ok {
		t.Fatal("not just any code")
	}

	// Each keeps their own.
	if err := s.Player(a).Bests().Save(map[string]game.Best{"daily-x": {Stars: 3, Cost: 10}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Player(a).Unlocks().Save([]universe.TravelModeVO{universe.ConsensusShift}); err != nil {
		t.Fatal(err)
	}
	if err := s.Player(a).Journal().Save(game.Journal{Photos: []string{"two-moons"}}); err != nil {
		t.Fatal(err)
	}
	u := universe.NewAggregate()
	if err := u.AddLocation(universe.LocationEntity{ID: "home", Name: "Home", Coordinate: universe.DefaultCoordinateVO()}); err != nil {
		t.Fatal(err)
	}
	if err := s.Player(a).Universe().Save(u); err != nil {
		t.Fatal(err)
	}
	if err := s.Player(a).Put(KindGame, map[string]int{"x": 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Player(b).Universe().Load(); !IsNoMap(err) {
		t.Fatal("b has no map yet")
	}
	if bests, _ := s.Player(b).Bests().Load(); len(bests) != 0 {
		t.Fatal("b has no bests")
	}

	// And it's all there after a restart.
	_ = s.Close()
	s, err = OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	if bests, _ := s.Player(a).Bests().Load(); bests["daily-x"].Stars != 3 {
		t.Fatal("bests kept")
	}
	if m, _ := s.Player(a).Unlocks().Load(); len(m) != 1 {
		t.Fatal("unlocks kept")
	}
	if j, _ := s.Player(a).Journal().Load(); len(j.Photos) != 1 {
		t.Fatal("journal kept")
	}
	if got, err := s.Player(a).Universe().Load(); err != nil || len(got.AllLocations()) != 1 {
		t.Fatalf("map kept: %v", err)
	}
	var g map[string]int
	if ok, err := s.Player(a).Get(KindGame, &g); !ok || err != nil || g["x"] != 1 {
		t.Fatal("game kept")
	}

	// Players gone for good are forgotten, with everything they kept.
	s.now = func() time.Time { return time.Now().Add(400 * 24 * time.Hour) }
	s.Known(b)
	if n, err := s.Forget(time.Now().Add(200 * 24 * time.Hour)); err != nil || n != 1 {
		t.Fatalf("one forgotten: %d %v", n, err)
	}
	if s.Known(a) {
		t.Fatal("a is gone")
	}
	if n, _ := s.Players(); n != 1 {
		t.Fatal("b remains")
	}
}
