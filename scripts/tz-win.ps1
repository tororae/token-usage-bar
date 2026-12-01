# Prints this computer's offset from UTC, in minutes.
[Console]::Out.Write([int][TimeZoneInfo]::Local.GetUtcOffset([DateTime]::UtcNow).TotalMinutes)
