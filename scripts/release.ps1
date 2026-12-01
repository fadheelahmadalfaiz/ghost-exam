<#
    Naikkan @version, commit, tag, push. Tag memicu .github/workflows/release.yml.

    Pemakaian:
        .\scripts\release.ps1 1.2
        .\scripts\release.ps1 1.2 -Message "feat: ..."

    Prasyarat: bagian '## [1.2]' sudah ada di CHANGELOG.md.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [string]$Version,

    [string]$Message
)

$ErrorActionPreference = 'Stop'

$root      = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $root 'sisku-exam-ghost.user.js'
$changelog  = Join-Path $root 'CHANGELOG.md'

if (-not (Test-Path $scriptPath)) { throw "Tidak menemukan $scriptPath" }
if (-not (Test-Path $changelog))  { throw "Tidak menemukan $changelog" }

$Version = $Version.TrimStart('v')
if ($Version -notmatch '^\d+\.\d+$') {
    throw "Versi harus berbentuk MAJOR.MINOR, misal 1.2 (diterima: '$Version')"
}

$tag = "v$Version"

if ((git -C $root tag --list $tag) -eq $tag) { throw "Tag $tag sudah ada" }
if ((git -C $root status --porcelain) -ne $null) { throw "Working tree tidak bersih; commit atau stash dulu" }

$content = [System.IO.File]::ReadAllText($scriptPath)
$versionLine = ($content -split "`n" | Where-Object { $_ -match '^// @version' } | Select-Object -First 1)
if (-not $versionLine) { throw "Baris '// @version' tidak ditemukan di header" }

$current = ($versionLine -replace '^//\s*@version\s+', '').Trim()
if ($current -eq $Version) { throw "@version sudah $Version" }

$log = [System.IO.File]::ReadAllText($changelog)
if ($log -notmatch "(?m)^## \[$([regex]::Escape($Version))\]") {
    throw "CHANGELOG.md belum punya bagian '## [$Version]'. Tambahkan dulu, lalu jalankan ulang."
}

$newLine = $versionLine -replace '\S+$', $Version
$content = $content.Replace($versionLine, $newLine)
[System.IO.File]::WriteAllText($scriptPath, $content, [System.Text.UTF8Encoding]::new($false))

$subject = if ($Message) { $Message } else { "release: v$Version" }

git -C $root add -A
if ($LASTEXITCODE -ne 0) { throw "git add gagal" }

git -C $root commit -m $subject
if ($LASTEXITCODE -ne 0) { throw "git commit gagal" }

git -C $root tag -a $tag -m $tag
if ($LASTEXITCODE -ne 0) { throw "git tag gagal" }

git -C $root push
if ($LASTEXITCODE -ne 0) { throw "git push gagal" }

git -C $root push --tags
if ($LASTEXITCODE -ne 0) { throw "git push --tags gagal" }

Write-Host "$tag terkirim. Pantau workflow: https://github.com/fadheelahmadalfaiz/ghost-exam/actions"
