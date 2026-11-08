package universe_test

import "github.com/petherin/onto/internal/domain/universe"

// The level-axis branch helpers the tests use: each sets the new value for
// one axis and branches along it through its AxisSpec, as the commands do.

func branchQuantum(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID, nextQ string) error {
	dest := from
	dest.Quantum = nextQ
	return universe.QuantumAxis.Branch(u, fromID, from, fromName, destID, dest)
}

func branchHubbleVolume(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID, nextH string) error {
	dest := from
	dest.HubbleVolume = nextH
	return universe.HubbleAxis.Branch(u, fromID, from, fromName, destID, dest)
}

func branchUniverse(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID, nextU string) error {
	dest := from
	dest.Universe = nextU
	return universe.UniverseAxis.Branch(u, fromID, from, fromName, destID, dest)
}

func branchMathematics(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID, nextM string) error {
	dest := from
	dest.Mathematics = nextM
	return universe.MathematicsAxis.Branch(u, fromID, from, fromName, destID, dest)
}

func branchConsensus(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID string, level int) error {
	dest := from
	dest.Consensus = level
	return universe.ConsensusAxis.Branch(u, fromID, from, fromName, destID, dest)
}

func branchSimulation(u *universe.Aggregate, fromID string, from universe.CoordinateVO, fromName, destID string, depth int) error {
	dest := from
	dest.Simulation = depth
	return universe.SimulationAxis.Branch(u, fromID, from, fromName, destID, dest)
}
