# Samples the machine once a minute for $Hours hours into a CSV: CPU, memory, Docker's VM and
# which heavy runs are going. Read-only; writes only the CSV.
param([double]$Hours = 4, [string]$Out = "$PSScriptRoot\machine-load-week.csv")

if (-not (Test-Path $Out)) {
  "time,cpu_pct,free_gb,committed_pct,compressed_gb,wsl_vm_gb,pages_per_s,containers,vitest,playwright,tsc,electron,check_quick,visual_docker" |
    Set-Content -Path $Out -Encoding utf8
}
$end = (Get-Date).AddHours($Hours)
while ((Get-Date) -lt $end) {
  try {
    # WMI's formatted counters: Get-Counter crashes PowerShell 7 here (0xC0000005 in PDH).
    $cpu = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" -ErrorAction Stop).PercentProcessorTime
    $m = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -ErrorAction Stop
    $v = @($cpu, $m.AvailableMBytes, $m.PercentCommittedBytesInUse, $m.PagesPersec)
    $procs = Get-CimInstance Win32_Process -Property Name, CommandLine, WorkingSetSize
    $mem = { param($name) [math]::Round((($procs | Where-Object Name -eq $name | Measure-Object WorkingSetSize -Sum).Sum) / 1GB, 2) }
    $node = $procs | Where-Object { $_.Name -eq "node.exe" -and $_.CommandLine }
    $count = { param($pattern) ($node | Where-Object { $_.CommandLine -match $pattern } | Measure-Object).Count }
    $containers = (docker ps -q 2>$null | Measure-Object).Count
    $row = @(
      (Get-Date -Format "yyyy-MM-dd HH:mm"),
      [math]::Round($v[0], 0),
      [math]::Round($v[1] / 1024, 2),
      [math]::Round($v[2], 0),
      (& $mem "Memory Compression"),
      (& $mem "vmmemWSL"),
      [math]::Round($v[3], 0),
      $containers,
      (& $count "vitest"),
      (& $count "playwright"),
      (& $count "typescript|tsgo|\btsc\b"),
      (($procs | Where-Object Name -eq "electron.exe" | Measure-Object).Count),
      (& $count "check-quick"),
      (& $count "visual-docker")
    ) -join ","
    Add-Content -Path $Out -Value $row -Encoding utf8
  } catch {
    Add-Content -Path $Out -Value "$(Get-Date -Format "yyyy-MM-dd HH:mm"),error: $($_.Exception.Message -replace ',',';')" -Encoding utf8
  }
  Start-Sleep -Seconds 58
}
"done: $Out"
