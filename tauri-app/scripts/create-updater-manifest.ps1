param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern("^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")]
  [string]$Tag
)

$projectRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $projectRoot "src-tauri\tauri.conf.json"
$config = Get-Content $configPath -Raw | ConvertFrom-Json
$version = $config.version

if ($Tag -ne "v$version") {
  throw "La etiqueta $Tag no coincide con la version configurada ($version)."
}

$bundleDirectory = Join-Path $projectRoot "src-tauri\target\release\bundle\nsis"
$installerName = "Dayly_${version}_x64-setup.exe"
$signaturePath = Join-Path $bundleDirectory "$installerName.sig"

if (-not (Test-Path $signaturePath)) {
  throw "No se encontro la firma $signaturePath. Ejecuta primero npm run tauri build con la clave local configurada."
}

$signature = (Get-Content $signaturePath -Raw).Trim()
$manifest = @{
  version = $version
  notes = "Dayly update $version"
  pub_date = (Get-Date).ToUniversalTime().ToString("o")
  platforms = @{
    "windows-x86_64" = @{
      signature = $signature
      url = "https://github.com/JJBars/TO-DO-LIST/releases/download/$Tag/$installerName"
    }
  }
} | ConvertTo-Json -Depth 5

$manifestPath = Join-Path $bundleDirectory "latest.json"
$utf8WithoutBom = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText($manifestPath, $manifest, $utf8WithoutBom)
Write-Output "Manifiesto creado: $manifestPath"
