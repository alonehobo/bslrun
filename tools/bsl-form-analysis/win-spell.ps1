# Windows' spell checker (ISpellChecker, Windows 8+) for node: words on stdin, one a line; a line out each:
# "+" the dictionary knows the word, "-<tab>guess<tab>guess" it does not. Exit 3: no dictionary of the language.
# The interop assembly is compiled once into %TEMP% (win-spell.mjs; the native hosts call ISpellChecker themselves).
param([string]$Lang = 'ru-RU')
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$dll = Join-Path ([IO.Path]::GetTempPath()) 'bsl-win-spell-v1.dll'
if (-not ('BslWinSpell' -as [type])) {
  if (Test-Path $dll) { Add-Type -Path $dll } else {
    $src = @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
[ComImport, Guid("8E018A9D-2415-4677-BF08-794EA61F94BB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IBslSpellCheckerFactory {
  IEnumString get_SupportedLanguages();
  [return: MarshalAs(UnmanagedType.Bool)] bool IsSupported([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
  IBslSpellChecker CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
}
[ComImport, Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IBslSpellChecker {
  [return: MarshalAs(UnmanagedType.LPWStr)] string get_LanguageTag();
  IBslEnumSpellingError Check([MarshalAs(UnmanagedType.LPWStr)] string text);
  IEnumString Suggest([MarshalAs(UnmanagedType.LPWStr)] string word);
}
[ComImport, Guid("803E3BD4-2828-4410-8290-418D1D73C762"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IBslEnumSpellingError { [PreserveSig] int Next(out IntPtr value); }
public static class BslWinSpell {
  public static string Run(string lang, string[] words) {
    var t = Type.GetTypeFromCLSID(new Guid("7AB36653-1796-484B-BDFA-E74F1DB7C1DC"));
    var f = (IBslSpellCheckerFactory)Activator.CreateInstance(t);
    if (!f.IsSupported(lang)) return null;
    var c = f.CreateSpellChecker(lang);
    var sb = new System.Text.StringBuilder();
    foreach (var w in words) {
      IntPtr e; bool bad = c.Check(w).Next(out e) == 0;
      if (e != IntPtr.Zero) Marshal.Release(e);
      if (!bad) { sb.Append("+\n"); continue; }
      sb.Append('-');
      var s = c.Suggest(w); var one = new string[1];
      for (int k = 0; k < 5 && s.Next(1, one, IntPtr.Zero) == 0; k++) sb.Append('\t').Append(one[0]);
      sb.Append('\n');
    }
    return sb.ToString();
  }
}
'@
    try { Add-Type -TypeDefinition $src -OutputAssembly $dll; Add-Type -Path $dll } catch { Add-Type -TypeDefinition $src }
  }
}
$words = @([Console]::In.ReadToEnd() -split "`r?`n" | Where-Object { $_ -ne '' })
$out = [BslWinSpell]::Run($Lang, [string[]]$words)
if ($null -eq $out) { exit 3 }
[Console]::Out.Write($out)
