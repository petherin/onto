package universe

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// describeUniverse is a base-reality Home with a hand-written description, and
// copies of it in other realities carrying a stale stored description, as a
// place copied from another reality used to.
func describeUniverse(t *testing.T) *Aggregate {
	t.Helper()
	u := NewAggregate()
	home := DefaultCoordinateVO()
	require.NoError(t, u.AddLocation(LocationEntity{ID: "home", Name: "Home", Description: "A quiet residential location.", Coordinate: home}))
	return u
}

// TestDescribe_BaseRealityIsTheStoredDescription: in our own reality a place
// reads as it was written.
func TestDescribe_BaseRealityIsTheStoredDescription(t *testing.T) {
	u := describeUniverse(t)
	home, _ := u.GetLocation("home")
	assert.Equal(t, "A quiet residential location.", Describe(u, home))
}

// TestDescribe_FollowsTheCoordinate: a place in another reality reads as its
// base-reality self plus a sentence for each axis it is on, whatever was stored
// for it, so a copy never keeps another reality's sentence.
func TestDescribe_FollowsTheCoordinate(t *testing.T) {
	u := describeUniverse(t)
	c := DefaultCoordinateVO()
	c.Observer = "Child"
	c.Time = time.Date(1970, 3, 8, 12, 27, 42, 0, time.UTC)
	stale := LocationEntity{ID: "home-at-19700308t122742z-o-child", Name: "Home", Coordinate: c,
		Description: "Seen as Dog would see it. A distant Hubble volume where a place like Home exists too."}

	got := Describe(u, stale)

	assert.True(t, strings.HasPrefix(got, "A quiet residential location. "), got)
	assert.Contains(t, got, "Child")
	assert.Contains(t, got, "1970-03-08")
	assert.NotContains(t, got, "Dog")
	assert.NotContains(t, got, "Hubble")
	assert.Equal(t, got, Describe(u, stale), "the same place and coordinate always read the same")
}

// TestPhysicalDescription_GeneratedPlaces: a generated place with no
// base-reality counterpart reads as it would in base reality: its own
// generated description, with no reality in it.
func TestPhysicalDescription_GeneratedPlaces(t *testing.T) {
	u := describeUniverse(t)
	c := DefaultCoordinateVO()
	c.Location = "The Forgotten Causeway"
	c.Observer = "Dog"
	c.HubbleVolume = "H1"
	loc := LocationEntity{ID: "park-1-h1-o-dog", Name: "The Forgotten Causeway", Coordinate: c, Description: "stale"}

	got := PhysicalDescription(u, loc)

	assert.Equal(t, GenerateDescription(baseRealityOf(c)), got)
	assert.NotContains(t, got, "Dog")
	assert.NotContains(t, got, "H1")
	assert.Equal(t, got, PhysicalDescription(nil, loc), "works without a universe to look in")
}
