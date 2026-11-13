using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;

namespace Onto.Native;

/// <summary>
/// The game, linked in as a native library (libonto, built from cmd/libonto
/// by 'make godot'). One game is open at a time; every call returns JSON:
/// the game's state, or {"error": "..."}. Nothing here knows Godot, so the
/// binding is tested on its own (tests/).
/// </summary>
public static class OntoLibrary
{
    const string Lib = "onto";

    /// <summary>The folder to look for the library in first (the Godot
    /// project's bin/ while it is run from the editor).</summary>
    public static string? Directory { get; set; }

    /// <summary>The library's file name on this system.</summary>
    public static string FileName =>
        OperatingSystem.IsMacOS() ? "libonto.dylib" :
        OperatingSystem.IsWindows() ? "libonto.dll" : "libonto.so";

    static OntoLibrary() =>
        NativeLibrary.SetDllImportResolver(typeof(OntoLibrary).Assembly, Resolve);

    // Resolve finds libonto in Directory, then beside this assembly, then
    // beside the program (an exported game).
    static IntPtr Resolve(string name, Assembly assembly, DllImportSearchPath? path)
    {
        if (name != Lib) return IntPtr.Zero;
        string?[] dirs = [Directory, AppContext.BaseDirectory, Path.GetDirectoryName(Environment.ProcessPath)];
        foreach (var dir in dirs)
        {
            if (string.IsNullOrEmpty(dir)) continue;
            var file = Path.Combine(dir, FileName);
            if (File.Exists(file) && NativeLibrary.TryLoad(file, out var handle)) return handle;
        }
        throw new DllNotFoundException($"{FileName} not found (looked in {string.Join(", ", dirs)}); build it with 'make godot'.");
    }

    [DllImport(Lib)] static extern IntPtr OntoOpen([MarshalAs(UnmanagedType.LPUTF8Str)] string dir);
    [DllImport(Lib)] static extern IntPtr OntoState();
    [DllImport(Lib)] static extern IntPtr OntoRun([MarshalAs(UnmanagedType.LPUTF8Str)] string line);
    [DllImport(Lib)] static extern IntPtr OntoClose();
    [DllImport(Lib)] static extern void OntoFree(IntPtr s);

    /// <summary>Opens the game saved in dir (a new one if there is none).</summary>
    public static string Open(string dir) => Take(OntoOpen(dir));

    /// <summary>The game as it stands.</summary>
    public static string State() => Take(OntoState());

    /// <summary>Plays one line, as typed at the game's prompt.</summary>
    public static string Run(string line) => Take(OntoRun(line));

    /// <summary>Saves and closes the game.</summary>
    public static string Close() => Take(OntoClose());

    // Take copies a string the library returned and frees it there.
    static string Take(IntPtr s)
    {
        try { return Marshal.PtrToStringUTF8(s) ?? ""; }
        finally { OntoFree(s); }
    }
}
