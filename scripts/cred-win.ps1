# Prints the Antigravity sign-in that go-keyring keeps in Windows Credential Manager
# (target "gemini:antigravity"), base64-encoded; prints nothing when there is none.
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Runtime.InteropServices;
public class TokenUsageBarCred {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct C { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int BlobSize; public IntPtr Blob; public int Persist; public int AttrCount; public IntPtr Attrs; public string Alias; public string User; }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredRead(string t, int type, int f, out IntPtr p);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
  public static string Get(string t) { IntPtr p; if (!CredRead(t, 1, 0, out p)) return null; try { var c = (C)Marshal.PtrToStructure(p, typeof(C)); var b = new byte[c.BlobSize]; Marshal.Copy(c.Blob, b, 0, c.BlobSize); return Convert.ToBase64String(b); } finally { CredFree(p); } }
}
'@
$b64 = [TokenUsageBarCred]::Get('gemini:antigravity')
if ($b64) { [Console]::Out.Write($b64) }
