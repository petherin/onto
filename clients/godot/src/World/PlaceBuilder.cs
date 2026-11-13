using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Onto.Game;

namespace Onto.World;

/// <summary>
/// Builds the place the traveller stands in: a plaza with the place itself
/// at its north side, houses and trees round it, the gates out on the
/// south side, the rifts into other realities to the east and west, and the
/// steps back home's way close behind you. Everything is seeded from the
/// place and its reality, so a place is built the same way each visit.
/// </summary>
public static class PlaceBuilder
{
    /// <summary>Where you arrive, and the way you face (south, toward the gates).</summary>
    public static readonly Vector3 Arrival = new(0, 0.05f, -4);
    public const float ArrivalYaw = Mathf.Pi;

    public static Node3D Build(Session s, Action<Portal> entered)
    {
        var root = new Node3D { Name = "Place" };
        var rng = new Random(Realities.Seed(s.OntoAddress));
        var tint = Realities.Tint(s);

        Ground(root, tint);
        Landmark(root, s, rng, tint);
        Houses(root, rng, tint);
        Trees(root, rng, tint);
        foreach (var p in Portals(s.Ways))
        {
            p.Entered += entered;
            root.AddChild(p);
        }
        return root;
    }

    static void Ground(Node3D root, Color tint)
    {
        var ground = new StaticBody3D();
        ground.AddChild(new CollisionShape3D { Shape = new WorldBoundaryShape3D() });
        ground.AddChild(new MeshInstance3D
        {
            Mesh = new PlaneMesh { Size = new Vector2(600, 600) },
            MaterialOverride = new StandardMaterial3D { AlbedoColor = new Color(0.2f, 0.34f, 0.14f) * tint, Roughness = 1 },
        });
        root.AddChild(ground);
        root.AddChild(new MeshInstance3D
        {
            Mesh = new CylinderMesh { TopRadius = 11, BottomRadius = 11, Height = 0.04f, RadialSegments = 48 },
            Position = new Vector3(0, 0.02f, 0),
            MaterialOverride = new StandardMaterial3D { AlbedoColor = new Color(0.4f, 0.38f, 0.35f) * tint, Roughness = 0.95f },
        });
    }

    // Landmark is the place itself, named, across the plaza's north side.
    static void Landmark(Node3D root, Session s, Random rng, Color tint)
    {
        var at = new Vector3(0, 0, -20);
        var wall = Realities.Vary(new Color(0.6f, 0.52f, 0.44f), rng, 0.15f) * tint;
        Block(root, at + new Vector3(0, 4, 0), new Vector3(14, 8, 7), wall);
        var roof = new MeshInstance3D
        {
            Mesh = new PrismMesh { Size = new Vector3(14.6f, 3, 7.6f) },
            Position = at + new Vector3(0, 9.5f, 0),
            MaterialOverride = new StandardMaterial3D { AlbedoColor = new Color(0.42f, 0.24f, 0.2f) * tint },
        };
        root.AddChild(roof);
        root.AddChild(new Label3D
        {
            Text = Name(s),
            Position = at + new Vector3(0, 6.5f, 3.6f),
            FontSize = 96,
            OutlineSize = 18,
            PixelSize = 0.012f,
        });
    }

    static string Name(Session s)
    {
        var parts = s.ShortOntoAddress.Replace("onto://", "").Split('/');
        return parts.Length > 0 ? parts[^1].Split('@')[0].Replace('_', ' ') : s.Place;
    }

    static void Houses(Node3D root, Random rng, Color tint)
    {
        for (var i = 0; i < 18; i++)
        {
            var angle = (float)(rng.NextDouble() * Mathf.Tau);
            var r = 30 + (float)rng.NextDouble() * 40;
            var size = new Vector3(5 + (float)rng.NextDouble() * 6, 4 + (float)rng.NextDouble() * 6, 5 + (float)rng.NextDouble() * 5);
            var at = new Vector3(Mathf.Sin(angle) * r, size.Y / 2, Mathf.Cos(angle) * r);
            var wall = Realities.Vary(new Color(0.62f, 0.55f, 0.48f), rng, 0.2f) * tint;
            Block(root, at, size, wall, angle);
            root.AddChild(new MeshInstance3D
            {
                Mesh = new PrismMesh { Size = new Vector3(size.X + 0.4f, size.Y * 0.4f, size.Z + 0.4f) },
                Position = at + new Vector3(0, size.Y * 0.7f, 0),
                Rotation = new Vector3(0, angle, 0),
                MaterialOverride = new StandardMaterial3D { AlbedoColor = Realities.Vary(new Color(0.36f, 0.2f, 0.17f), rng, 0.15f) * tint },
            });
        }
    }

    static void Trees(Node3D root, Random rng, Color tint)
    {
        var bark = new StandardMaterial3D { AlbedoColor = new Color(0.33f, 0.24f, 0.16f) };
        for (var i = 0; i < 40; i++)
        {
            var angle = (float)(rng.NextDouble() * Mathf.Tau);
            var r = 19 + (float)rng.NextDouble() * 60;
            var at = new Vector3(Mathf.Sin(angle) * r, 0, Mathf.Cos(angle) * r);
            var h = 3 + (float)rng.NextDouble() * 3;
            var tree = new StaticBody3D { Position = at };
            tree.AddChild(new MeshInstance3D { Mesh = new CylinderMesh { TopRadius = 0.15f, BottomRadius = 0.25f, Height = h }, Position = new Vector3(0, h / 2, 0), MaterialOverride = bark });
            tree.AddChild(new MeshInstance3D
            {
                Mesh = new SphereMesh { Radius = 1.6f, Height = 2.6f },
                Position = new Vector3(0, h + 0.6f, 0),
                MaterialOverride = new StandardMaterial3D { AlbedoColor = Realities.Vary(new Color(0.22f, 0.42f, 0.18f), rng, 0.2f) * tint },
            });
            tree.AddChild(new CollisionShape3D { Shape = new CylinderShape3D { Radius = 0.3f, Height = h }, Position = new Vector3(0, h / 2, 0) });
            root.AddChild(tree);
        }
    }

    static void Block(Node3D root, Vector3 at, Vector3 size, Color color, float yaw = 0)
    {
        var body = new StaticBody3D { Position = at, Rotation = new Vector3(0, yaw, 0) };
        body.AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = size }, MaterialOverride = new StandardMaterial3D { AlbedoColor = color, Roughness = 0.9f } });
        body.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = size } });
        root.AddChild(body);
    }

    /// <summary>
    /// Portals stands a portal for each way: gates spread across the south
    /// side, rifts round the east and west, steps back behind where you
    /// arrive. Each faces the middle of the plaza.
    /// </summary>
    public static List<Portal> Portals(IReadOnlyList<Way> ways)
    {
        var portals = new List<Portal>();
        var gates = ways.Where(w => w.Kind == "travel").ToList();
        for (var i = 0; i < gates.Count; i++)
            portals.Add(Stand(gates[i], 13, Spread(i, gates.Count, 0, 1.2f)));

        var rifts = ways.Where(w => w.Kind == "reality").ToList();
        for (var i = 0; i < rifts.Count; i++)
        {
            // Alternately east and west, working round toward the north.
            var side = i % 2 == 0 ? 1 : -1;
            var row = i / 2;
            var angle = side * (Mathf.Pi * 0.38f + row * 0.32f);
            portals.Add(Stand(rifts[i], 15, angle));
        }

        var backs = ways.Where(w => w.Kind == "back").ToList();
        for (var i = 0; i < backs.Count; i++)
        {
            var x = (i - (backs.Count - 1) / 2f) * 3.4f;
            var p = new Portal(backs[i]) { Position = new Vector3(x, 0, -11) };
            portals.Add(p);
        }
        return portals;
    }

    // Spread is the angle of the i-th of n things spread over width radians
    // about centre.
    static float Spread(int i, int n, float centre, float width) =>
        n <= 1 ? centre : centre - width / 2 + width * i / (n - 1);

    static Portal Stand(Way way, float radius, float angle) => new(way)
    {
        Position = new Vector3(Mathf.Sin(angle) * radius, 0, Mathf.Cos(angle) * radius),
        Rotation = new Vector3(0, angle, 0),
    };
}
