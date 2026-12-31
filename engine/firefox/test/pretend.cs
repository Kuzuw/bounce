// Stands in for the studio in try_it.py: writes the arguments it was given next to itself, as JSON.
using System;
using System.IO;
using System.Text;

static class Pretend
{
    static void Main(string[] args)
    {
        var text = new StringBuilder("[");
        foreach (var one in args)
            text.Append(text.Length > 1 ? "," : "").Append('"').Append(one.Replace("\\", "\\\\").Replace("\"", "\\\"")).Append('"');
        var folder = AppDomain.CurrentDomain.BaseDirectory;
        File.WriteAllText(Path.Combine(folder, "yaz"), text + "]");
        File.Move(Path.Combine(folder, "yaz"), Path.Combine(folder, "called.json"));
    }
}
