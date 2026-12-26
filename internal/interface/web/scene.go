package web

import (
	"net/http"
	"strconv"
	"time"

	"github.com/petherin/onto/internal/application/facade"
	"github.com/petherin/onto/internal/domain/universe"
)

// maxObserverLen bounds the observer name a scene is asked for.
const maxObserverLen = 40

// maxJourneyLen bounds the name of a journey.
const maxJourneyLen = 20

// handleScene describes the reality named by the query (a level for each axis
// by travel mode, observer, time, journey). It is for the street view, which keeps its
// own reality, so it reads no traveller's game and changes nothing.
func (s *Server) handleScene(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	levels := map[universe.TravelModeVO]int{}
	for _, a := range universe.Axes() {
		if n, err := strconv.Atoi(q.Get(string(a.Mode))); err == nil {
			levels[a.Mode] = n
		}
	}
	observer := q.Get("observer")
	if len(observer) > maxObserverLen {
		observer = observer[:maxObserverLen]
	}
	journey := q.Get("journey")
	if len(journey) > maxJourneyLen {
		journey = journey[:maxJourneyLen]
	}
	// A time that doesn't parse is no time.
	at, _ := time.Parse(time.RFC3339, q.Get("time"))
	writeJSON(w, facade.SceneAt(s.home, levels, observer, at, journey))
}
