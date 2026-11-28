param(
    [Parameter(Mandatory)][ValidateSet('Install', 'Remove', 'Run')][string]$Action,
    [string]$ConfigFile
)

$ErrorActionPreference = 'Stop'
$taskName = 'BSIPL Attendance Office Sync'
$installRoot = Join-Path $env:ProgramW6432 'BSIPL Attendance'
$expectedScript = Join-Path $installRoot 'resources\office-sync.ps1'
$exe = Join-Path $installRoot 'BSIPL Attendance.exe'
$data = Join-Path $env:ProgramData 'BSIPL Attendance Office Sync'
$agentEnv = Join-Path $data 'agent.env'
$powershell = Join-Path $PSHOME 'powershell.exe'
$entry = Join-Path $installRoot 'resources\agent\src\index.js'

if ($PSCommandPath -ne $expectedScript -or !(Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw "Install BSIPL Attendance at its default Program Files location first."
}
foreach ($item in @($installRoot, (Split-Path $expectedScript), $expectedScript, $exe)) {
    if ((Get-Item -LiteralPath $item -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Unexpected link in the installed app path."
    }
}

if ($Action -eq 'Run') {
    $env:ATTENDX_AGENT_ENV = $agentEnv
    $env:ATTENDX_AGENT_LOG_DIR = Join-Path $data 'logs'
    $env:ELECTRON_RUN_AS_NODE = '1'
    Set-Location -LiteralPath $data
    $process = Start-Process -FilePath $exe -ArgumentList ('"' + $entry + '"') -WindowStyle Hidden -Wait -PassThru
    exit $process.ExitCode
}

function Stop-OfficeSync {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task -and $task.State -eq 'Running') { Stop-ScheduledTask -InputObject $task }
    # Stop the packaged agent if Windows ended the task wrapper before its child.
    $pattern = '^\s*"?'+ [regex]::Escape($exe) +'"?\s+"?'+ [regex]::Escape($entry) +'"?\s*$'
    Get-CimInstance Win32_Process -Filter "Name = 'BSIPL Attendance.exe'" |
        Where-Object { $_.ExecutablePath -eq $exe -and $_.CommandLine -match $pattern } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
}

if ($Action -eq 'Remove') {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Stop-OfficeSync
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    exit 0
}

if (Get-Service -DisplayName 'AttendX Agent' -ErrorAction SilentlyContinue | Where-Object StartType -ne 'Disabled') {
    throw 'Disable the legacy AttendX Agent service before enabling this task.'
}
if (!(Test-Path -LiteralPath $ConfigFile -PathType Leaf)) { throw 'The runtime configuration is missing.' }

$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$admins = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$created = !(Test-Path -LiteralPath $data)
if ($created) { New-Item -ItemType Directory -Path $data | Out-Null }
$folder = Get-Item -LiteralPath $data -Force
$owner = (Get-Acl -LiteralPath $data).GetOwner([Security.Principal.SecurityIdentifier])
if (!$folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    (!$created -and $owner.Value -ne $system.Value -and $owner.Value -ne $admins.Value)) {
    throw "The existing service data directory is not owned by Windows administrators."
}
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetOwner($admins)
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($system, $admins)) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
Set-Acl -LiteralPath $data -AclObject $acl

# Stage a fresh file so a previous configuration cannot redirect the write.
$temp = Join-Path $data ([guid]::NewGuid().ToString() + '.tmp')
try {
    [IO.File]::WriteAllBytes($temp, [IO.File]::ReadAllBytes($ConfigFile))
    Stop-OfficeSync
    Move-Item -LiteralPath $temp -Destination $agentEnv -Force
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
}

$taskAction = New-ScheduledTaskAction -Execute $powershell -Argument (
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $expectedScript + '" -Action Run')
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $trigger -Settings $settings `
    -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
