package game

import (
	"testing"

	"github.com/petherin/onto/internal/domain/universe"
	"github.com/stretchr/testify/require"
)

func TestSnare_WhatEachHoldsYouFrom(t *testing.T) {
	lock := Snare{Kind: universe.ObserverLock, CaughtAt: "park-o-bat", Creature: "bat"}
	require.True(t, lock.Holds("shift", "", "park-o-bat"), "no rift")
	require.True(t, lock.Holds("observe", "back", "park-o-bat"), "not even back, where it caught you")
	require.False(t, lock.Holds("observe", "back", "station-o-bat"), "back, once you've walked on")
	require.False(t, lock.Holds("travel", "station", "park-o-bat"), "walking is free")

	eddy := Snare{Kind: universe.TimeEddy}
	require.Equal(t, EddyJourneys, eddy.EddyLeft())
	require.True(t, eddy.Holds("drift", "", "x"))
	for i := 1; i < EddyJourneys; i++ {
		require.False(t, eddy.Walk())
	}
	require.True(t, eddy.Walk(), "the circle closes on the last journey")
	require.Zero(t, eddy.EddyLeft())
	require.False(t, eddy.Holds("drift", "", "x"), "and the rifts open")

	require.False(t, Snare{Kind: universe.SigmaLeak}.Holds("shift", "", "x"), "a leak stops nothing")
	require.False(t, Snare{Kind: universe.ConsensusCollapse}.Holds("shift", "", "x"), "nor does a collapse of consensus")
}

func TestOnTheWay_TheDirectRouteOnly(t *testing.T) {
	home := universe.DefaultCoordinateVO()
	target := home
	target.Quantum, target.Simulation = "Q2", 1
	mid := home
	mid.Quantum = "Q1"
	require.True(t, OnTheWay(mid, home, target))
	beyond := home
	beyond.Quantum = "Q3"
	require.False(t, OnTheWay(beyond, home, target), "further than the target")
	aside := mid
	aside.Consensus = 1
	require.False(t, OnTheWay(aside, home, target), "off to one side")
}
