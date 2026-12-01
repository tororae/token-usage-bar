# Codex and Gemini (Antigravity) usage as one JSON line. Window values are used fractions (0..1).
# Codex: GET chatgpt.com/backend-api/wham/usage and /wham/rate-limit-reset-credits with ~/.codex/auth.json;
#        falls back to rate_limits in the newest ~/.codex/sessions log when the live call fails.
# Gemini: POST daily-cloudcode-pa .../v1internal:retrieveUserQuotaSummary with the Antigravity login
#        (Credential Manager gemini:antigravity). The User-Agent must look like "antigravity/hub/<2.x>":
#        without "hub/" the daily host leaves out the Gemini group.
param([string]$Skip = '')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$out = [ordered]@{ codex = $null; gemini = $null; at = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  tzMinutes = [int][TimeZoneInfo]::Local.GetUtcOffset([DateTime]::UtcNow).TotalMinutes }
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$skipList = @($Skip -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })

function Win($used, $resetUnix) { [ordered]@{ used = [double]$used; resetsAt = $resetUnix } }
function ToUnix($t) { if ($t) { ([DateTimeOffset]::Parse($t)).ToUnixTimeSeconds() } else { $null } }

# --- Codex ---
if ($skipList -notcontains 'codex') { try {
  $codex = $null
  try {
    $auth = Get-Content (Join-Path $env:USERPROFILE '.codex\auth.json') -Raw | ConvertFrom-Json
    $h = @{ Authorization = "Bearer $($auth.tokens.access_token)"; 'ChatGPT-Account-Id' = $auth.tokens.account_id; 'User-Agent' = 'codex_cli_rs' }
    $u = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 -Uri 'https://chatgpt.com/backend-api/wham/usage' -Headers $h).Content | ConvertFrom-Json
    $p = $u.rate_limit.primary_window; $s = $u.rate_limit.secondary_window
    $codex = [ordered]@{
      h5 = $(if ($p) { Win ($p.used_percent / 100) $p.reset_at } else { $null })
      week = $(if ($s) { Win ($s.used_percent / 100) $s.reset_at } else { $null })
      source = 'live'; plan = $u.plan_type; account = $u.email; limitReached = [bool]$u.rate_limit.limit_reached
      models = @($u.model_usage.PSObject.Properties | ForEach-Object { [ordered]@{ name = $_.Name; available = [bool]$_.Value.available } })
      resets = $null
    }
    try {
      $c = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 -Uri 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits' -Headers $h).Content | ConvertFrom-Json
      $list = @($c.credits | Where-Object { $_.status -eq 'available' } | Sort-Object { $_.expires_at } | ForEach-Object {
        [ordered]@{ title = $_.title; expiresAt = (ToUnix $_.expires_at) } })
      $codex.resets = [ordered]@{
        count = [int]$u.rate_limit_reset_credits.available_count
        usableNow = [int]$u.rate_limit_reset_credits.applicable_available_count
        list = $list }
    } catch { }
  } catch { $codex = $null }

  if (-not $codex) {
    $root = Join-Path $env:USERPROFILE '.codex\sessions'
    $files = Get-ChildItem $root -Recurse -File -Filter '*.jsonl' | Sort-Object LastWriteTime -Descending | Select-Object -First 5
    $found = $null
    foreach ($f in $files) {
      $fs = [IO.File]::Open($f.FullName, 'Open', 'Read', 'ReadWrite')
      try {
        $len = $fs.Length; $take = [Math]::Min($len, 400000); $null = $fs.Seek($len - $take, 'Begin')
        $buf = New-Object byte[] $take; $null = $fs.Read($buf, 0, $take)
      } finally { $fs.Close() }
      $lines = [Text.Encoding]::UTF8.GetString($buf) -split "`n"
      for ($i = $lines.Count - 1; $i -ge 0; $i--) {
        if ($lines[$i] -like '*"rate_limits":{*"primary"*') {
          try { $found = ($lines[$i] | ConvertFrom-Json).payload.rate_limits; break } catch { }
        }
      }
      if ($found) { break }
    }
    if (-not $found) { throw 'no-codex-data' }
    $w = { param($x) if ($x.resets_at -and $x.resets_at -lt $now) { Win 0 $null } else { Win ($x.used_percent / 100) $x.resets_at } }
    $codex = [ordered]@{ h5 = (& $w $found.primary); week = (& $w $found.secondary); source = 'log' }
  }
  $out.codex = $codex
} catch { $out.codex = [ordered]@{ error = "$($_.Exception.Message)" } } }

# --- Gemini (Antigravity) ---
if ($skipList -notcontains 'gemini') { try {
  if (-not ('TokenUsageBarCred' -as [type])) {
    Add-Type @'
using System; using System.Runtime.InteropServices;
public class TokenUsageBarCred {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct C { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int BlobSize; public IntPtr Blob; public int Persist; public int AttrCount; public IntPtr Attrs; public string Alias; public string User; }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredRead(string t, int type, int f, out IntPtr p);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
  public static string Get(string t) { IntPtr p; if (!CredRead(t, 1, 0, out p)) return null; try { var c = (C)Marshal.PtrToStructure(p, typeof(C)); var b = new byte[c.BlobSize]; Marshal.Copy(c.Blob, b, 0, c.BlobSize); return System.Text.Encoding.UTF8.GetString(b); } finally { CredFree(p); } }
}
'@
  }
  $askSummary = {
    $raw = [TokenUsageBarCred]::Get('gemini:antigravity')
    if (-not $raw) { throw 'no-login' }
    $script:cred = $raw | ConvertFrom-Json
    $hdr = @{ Authorization = "Bearer $($script:cred.token.access_token)"; 'User-Agent' = 'antigravity/hub/2.36.0 (aidev_client; os_type=windows; arch=amd64)' }
    try {
      (Invoke-WebRequest -UseBasicParsing -Method Post -TimeoutSec 15 `
        -Uri 'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary' `
        -Headers $hdr -ContentType 'application/json' -Body '{"project":"aicode-consumers"}').Content | ConvertFrom-Json
    } catch {
      $code = [int]$_.Exception.Response.StatusCode
      if ($code -eq 401) { throw 'expired' }
      throw "http-$code"
    } }
  try { $sum = & $askSummary } catch {
    if ("$($_.Exception.Message)" -ne 'expired') { throw }
    # The stored sign-in went stale while the Antigravity app was closed: the agy CLI renews it
    # (listing models makes no model call), then ask once more.
    $agy = Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'
    if (-not (Test-Path $agy)) { throw 'expired' }
    $p = Start-Process -FilePath $agy -ArgumentList 'models' -WindowStyle Hidden -PassThru
    if (-not $p.WaitForExit(30000)) { try { $p.Kill() } catch { } }
    $sum = & $askSummary
  }
  $cred = $script:cred
  $bucket = { param($g, $win)
    $x = $g.buckets | Where-Object { $_.window -eq $win } | Select-Object -First 1
    if ($x) { Win (1 - [double]$x.remainingFraction) (ToUnix $x.resetTime) } else { $null } }
  $groups = @($sum.groups | ForEach-Object {
    $models = ''; if ($_.description -match ':\s*(.+)$') { $models = $Matches[1].Trim() }
    [ordered]@{ name = $_.displayName; models = $models; h5 = (& $bucket $_ '5h'); week = (& $bucket $_ 'weekly') } })
  $gem = $groups | Where-Object { $_.name -match 'Gemini' } | Select-Object -First 1
  if (-not $gem) { throw 'no-quota' }
  $out.gemini = [ordered]@{ h5 = $gem.h5; week = $gem.week; groups = $groups; account = $cred.id_token_email }
} catch { $out.gemini = [ordered]@{ error = "$($_.Exception.Message)" } } }

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$out | ConvertTo-Json -Depth 6 -Compress
