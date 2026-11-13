using System;
using System.IO;
using System.Linq;
using Onto.Game;
using Onto.Native;
using Xunit;

namespace Onto.Tests;

/// <summary>
/// Plays the game through the binding, as the client does: the library is
/// found, a game opened, moves read from the state and made, and the game
/// closed. The library holds one game at a time, so these run in turn.
/// </summary>
[Collection("libonto")]
public class BindingTests : IDisposable
{
    readonly string _dir = Directory.CreateTempSubdirectory("onto-tests-").FullName;

    public BindingTests() =>
        OntoLibrary.Directory = Environment.GetEnvironmentVariable("ONTO_LIB_DIR")
            ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../../bin"));

    public void Dispose() => Directory.Delete(_dir, recursive: true);

    [Fact]
    public void OpensAGameAtHome()
    {
        using var game = OntoGame.Open(_dir);
        var s = game.State().Session;
        Assert.Equal("home", s.Location);
        Assert.StartsWith("onto://", s.ShortOntoAddress);
        Assert.True(s.Energy > 0);
    }

    [Fact]
    public void TheWaysOnAreInTheState()
    {
        using var game = OntoGame.Open(_dir);
        var ways = game.State().Session.Ways;
        var park = Assert.Single(ways, w => w.Command == "travel park");
        Assert.Equal("travel", park.Kind);
        Assert.Equal("Park", park.Label);
        Assert.Contains(ways, w => w.Kind == "reality" && w.Mode == "quantum");
        Assert.Contains(ways, w => w.Command == "observe" && w.Ask);
    }

    [Fact]
    public void TakingAWayMoves()
    {
        using var game = OntoGame.Open(_dir);
        var way = game.State().Session.Ways.First(w => w.Kind == "travel");
        var after = game.Run(way.Command);
        Assert.Equal(way.To, after.Session.Location);
        Assert.NotEmpty(after.Response);
    }

    [Fact]
    public void TheGameIsKeptBetweenOpenings()
    {
        using (var game = OntoGame.Open(_dir)) game.Run("travel park");
        using var again = OntoGame.Open(_dir);
        Assert.Equal("park", again.State().Session.Location);
    }

    [Fact]
    public void AClosedGameRefuses()
    {
        var game = OntoGame.Open(_dir);
        game.Dispose();
        Assert.Throws<InvalidOperationException>(() => game.Run("look"));
    }
}
