# Keeps Windows awake while a shift runs. Changes no power settings; ends with the process.
# Usage: powershell -File scripts/keep-awake.ps1 -Hours 7
param([double]$Hours = 7)
Add-Type -Name Power -Namespace Custos -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
$end = (Get-Date).AddHours($Hours)
while ((Get-Date) -lt $end) {
  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
  [void][Custos.Power]::SetThreadExecutionState([uint32]"0x80000001")
  Start-Sleep -Seconds 30
}
