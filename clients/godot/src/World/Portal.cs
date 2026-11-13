using System;
using Godot;
using Onto.Game;

namespace Onto.World;

/// <summary>
/// A way on, standing in the world: a gate (travel to a neighbouring place)
/// or a rift (into another reality, or back toward home's). Walking into it
/// calls Entered with its way.
/// </summary>
public partial class Portal : Node3D
{
    public Way Way { get; }
    public event Action<Portal>? Entered;

    public Portal(Way way) => Way = way;

    // For Godot, which makes nodes of a script's type itself.
    public Portal() => Way = new Way();

    public override void _Ready()
    {
        var open = Way.Barred == "";
        var color = open ? Realities.ModeColor(Way.Mode) : new Color(0.45f, 0.45f, 0.5f);
        if (Way.Kind == "travel") BuildGate(color);
        else BuildRift(color, open);

        var cost = Way.Cost >= 1 ? $"{Way.Cost:0}" : $"{Way.Cost:0.#}";
        var arrow = Way.Kind == "back" ? "↩ " : Way.Kind == "travel" ? "→ " : "";
        var sign = new Label3D
        {
            Text = $"{(open ? "" : "locked · ")}{arrow}{Way.Label}\n{Way.Mode} · {cost}",
            Position = new Vector3(0, Way.Kind == "travel" ? 4f : 4.5f, 0),
            FontSize = 56,
            OutlineSize = 14,
            PixelSize = 0.008f,
            Modulate = open ? Colors.White : new Color(0.75f, 0.75f, 0.8f),
            Billboard = BaseMaterial3D.BillboardModeEnum.FixedY,
        };
        AddChild(sign);

        var trigger = new Area3D();
        trigger.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = new Vector3(2.6f, 3f, 0.8f) }, Position = new Vector3(0, 1.5f, 0) });
        trigger.BodyEntered += body => { if (body is Player) Entered?.Invoke(this); };
        AddChild(trigger);
    }

    // BuildGate is two posts and a lintel, with a veil of the way's colour
    // between them.
    void BuildGate(Color color)
    {
        var wood = new StandardMaterial3D { AlbedoColor = new Color(0.36f, 0.26f, 0.18f), Roughness = 0.85f };
        foreach (var x in new[] { -1.55f, 1.55f })
        {
            var post = new StaticBody3D { Position = new Vector3(x, 1.5f, 0) };
            post.AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = new Vector3(0.28f, 3f, 0.28f) }, MaterialOverride = wood });
            post.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = new Vector3(0.28f, 3f, 0.28f) } });
            AddChild(post);
        }
        AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = new Vector3(3.5f, 0.35f, 0.35f) }, MaterialOverride = wood, Position = new Vector3(0, 3.05f, 0) });
        AddChild(new MeshInstance3D
        {
            Mesh = new QuadMesh { Size = new Vector2(2.8f, 2.85f) },
            Position = new Vector3(0, 1.45f, 0),
            MaterialOverride = Veil(color, 0.22f),
        });
    }

    // BuildRift is a standing ring of light round a shimmering veil, lit
    // in the reality's colour.
    void BuildRift(Color color, bool open)
    {
        var ring = new MeshInstance3D
        {
            Mesh = new TorusMesh { InnerRadius = 1.05f, OuterRadius = 1.25f, Rings = 48, RingSegments = 12 },
            Rotation = new Vector3(Mathf.Pi / 2, 0, 0),
            Scale = new Vector3(1f, 1f, 1.45f),
            Position = new Vector3(0, 1.75f, 0),
            MaterialOverride = new StandardMaterial3D
            {
                AlbedoColor = color,
                EmissionEnabled = true,
                Emission = color,
                EmissionEnergyMultiplier = open ? 2.5f : 0.3f,
            },
        };
        AddChild(ring);
        AddChild(new MeshInstance3D
        {
            Mesh = new QuadMesh { Size = new Vector2(2.1f, 3f) },
            Position = new Vector3(0, 1.75f, 0),
            MaterialOverride = Veil(color, open ? 0.35f : 0.1f),
        });
        if (open) AddChild(new OmniLight3D { LightColor = color, LightEnergy = 1.6f, OmniRange = 6, Position = new Vector3(0, 1.8f, 0.4f) });
    }

    static StandardMaterial3D Veil(Color color, float alpha) => new()
    {
        AlbedoColor = new Color(color, alpha),
        EmissionEnabled = true,
        Emission = color,
        EmissionEnergyMultiplier = 0.6f,
        Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
        ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
        CullMode = BaseMaterial3D.CullModeEnum.Disabled,
    };
}
