<#
  Genera una versión de UN SOLO ARCHIVO del escritorio (como el DictadoXD original):
  inserta los CSS, los JS y las imágenes (en base64) dentro del HTML.
  Uso (desde la carpeta del proyecto):
    powershell -ExecutionPolicy Bypass -File tools\build-single-file.ps1
  Resultado: dist\DictadoXD_Escritorio.html
#>
param([string]$Out = 'dist\DictadoXD_Escritorio.html')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$utf8 = New-Object Text.UTF8Encoding $false
$read = { param($rel) [IO.File]::ReadAllText((Join-Path $root $rel), [Text.Encoding]::UTF8) }
$html = & $read 'index.html'

# 1) Hojas de estilo -> <style>
$html = [regex]::Replace($html, '<link rel="stylesheet" href="([^"]+)">', {
  param($m) "<style data-src=`"$($m.Groups[1].Value)`">`n" + (& $read $m.Groups[1].Value) + "`n</style>"
})
# 2) Scripts -> <script> en línea
$html = [regex]::Replace($html, '<script src="([^"]+)"></script>', {
  param($m) "<script data-src=`"$($m.Groups[1].Value)`">`n" + ((& $read $m.Groups[1].Value) -replace '</script', '<\/script') + "`n</script>"
})
# 3) Imágenes de DictadoXD -> data URI (rutas relativas del CSS y del HTML)
$cache = @{}
$html = [regex]::Replace($html, '(?:\.\./)?(?:apps/dictadoxd/)?img/(dx-\d+\.(webp|png))', {
  param($m)
  $name = $m.Groups[1].Value
  if (-not $cache.ContainsKey($name)) {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $root "apps\dictadoxd\img\$name"))
    $cache[$name] = "data:image/$($m.Groups[2].Value);base64," + [Convert]::ToBase64String($bytes)
  }
  $cache[$name]
})
# 4) Ícono de la pestaña -> data URI
$html = $html.Replace('href="img/favicon.svg"', 'href="data:image/svg+xml;base64,' + [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $root 'img\favicon.svg'))) + '"')
$dest = Join-Path $root $Out
New-Item -ItemType Directory -Force (Split-Path -Parent $dest) | Out-Null
[IO.File]::WriteAllText($dest, $html, $utf8)
"Listo: $dest ($([math]::Round((Get-Item $dest).Length / 1MB, 2)) MB)"
