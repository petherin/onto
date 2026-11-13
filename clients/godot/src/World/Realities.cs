using System;
using Godot;
using Onto.Game;

namespace Onto.World;

/// <summary>
/// How a reality looks: each move's colour (the web view's MODE_STYLE, so
/// the two views agree) and how far the place's light, sky and ground are
/// changed by how far it is from home's reality.
/// </summary>
public static class Realities
{
    /// <summary>The colour of a move: travel blue, each reality its own.</summary>
    public static Color ModeColor(string mode) => mode switch
    {
        "quantum" => Rgb(255, 95, 176),
        "hubble" => Rgb(255, 176, 64),
        "universe" => Rgb(178, 123, 255),
        "simulation" => Rgb(87, 226, 165),
        "observer" => Rgb(94, 214, 255),
        "consensus" => Rgb(255, 99, 99),
        "time" => Rgb(240, 208, 96),
        "math" => Rgb(120, 220, 200),
        _ => Rgb(110, 168, 255),
    };

    static Color Rgb(int r, int g, int b) => new(r / 255f, g / 255f, b / 255f);

    /// <summary>The axes this reality has left home's on, as moves.</summary>
    public static string[] Shifts(Session s)
    {
        var modes = new System.Collections.Generic.List<string>();
        if (s.Quantum is not ("" or "Q0")) modes.Add("quantum");
        if (s.HubbleVolume is not ("" or "Local")) modes.Add("hubble");
        if (s.Universe is not ("" or "Origin")) modes.Add("universe");
        if (s.Mathematics is not ("" or "Classical")) modes.Add("math");
        if (s.Simulation > 0) modes.Add("simulation");
        if (s.Consensus > 0) modes.Add("consensus");
        if (s.Observer is not ("" or "Human")) modes.Add("observer");
        return modes.ToArray();
    }

    /// <summary>The tint the reality lays over everything: home's is none.</summary>
    public static Color Tint(Session s)
    {
        var shifts = Shifts(s);
        if (shifts.Length == 0) return Colors.White;
        var c = Colors.White;
        foreach (var m in shifts) c = c.Lerp(ModeColor(m), 0.18f);
        return c;
    }

    /// <summary>A number from the text that is the same every time (string
    /// hashes are not), to build a place the same way each visit.</summary>
    public static int Seed(string text)
    {
        unchecked
        {
            uint h = 2166136261;
            foreach (var ch in text) h = (h ^ ch) * 16777619;
            return (int)(h & 0x7fffffff);
        }
    }

    /// <summary>The sky, light and air of the reality.</summary>
    public static Godot.Environment Environment(Session s)
    {
        var tint = Tint(s);
        var sky = new ProceduralSkyMaterial
        {
            SkyTopColor = new Color(0.32f, 0.52f, 0.85f) * tint,
            SkyHorizonColor = new Color(0.72f, 0.8f, 0.9f) * tint,
            GroundHorizonColor = new Color(0.6f, 0.62f, 0.6f) * tint,
            GroundBottomColor = new Color(0.25f, 0.27f, 0.25f),
        };
        var deep = Shifts(s).Length;
        var env = new Godot.Environment
        {
            BackgroundMode = Godot.Environment.BGMode.Sky,
            Sky = new Sky { SkyMaterial = sky },
            AmbientLightSource = Godot.Environment.AmbientSource.Sky,
            TonemapMode = Godot.Environment.ToneMapper.Filmic,
            TonemapExposure = 0.9f,
            AmbientLightEnergy = 0.6f,
            SsaoEnabled = true,
            GlowEnabled = true,
            GlowBloom = 0.05f,
            FogEnabled = true,
            FogLightColor = new Color(0.7f, 0.76f, 0.85f) * tint,
            FogDensity = 0.004f + 0.004f * deep,
            AdjustmentEnabled = true,
            AdjustmentSaturation = 1f + 0.15f * deep,
        };
        // Another creature's eyes: the world in its colours.
        if (s.Observer is not ("" or "Human"))
        {
            env.AdjustmentSaturation = 0.55f;
            env.AdjustmentContrast = 1.15f;
        }
        return env;
    }

    /// <summary>A shade of colour c, by up to amount either way, from rng.</summary>
    public static Color Vary(Color c, Random rng, float amount) =>
        c.Lightened((float)(rng.NextDouble() * amount)).Darkened((float)(rng.NextDouble() * amount));
}
