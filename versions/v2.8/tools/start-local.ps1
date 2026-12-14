# start-local.ps1 - one-click local server for TransLedger (zero dependency, uses built-in HttpListener)
# Double-click 启动.bat in the project root to use. No node/python required.

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Definition
$root = Split-Path -Parent $root
$port = 8080

$MIME = @{
  '.html'        = 'text/html; charset=utf-8'
  '.js'          = 'text/javascript; charset=utf-8'
  '.mjs'         = 'text/javascript; charset=utf-8'
  '.css'         = 'text/css; charset=utf-8'
  '.json'        = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.svg'         = 'image/svg+xml'
  '.png'         = 'image/png'
  '.txt'         = 'text/plain; charset=utf-8'
  '.md'          = 'text/plain; charset=utf-8'
  '.ico'         = 'image/x-icon'
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add('http://localhost:' + $port + '/')
$listener.Prefixes.Add('http://127.0.0.1:' + $port + '/')
$listener.Start()

Write-Host ('Server started: http://localhost:' + $port + '/') -ForegroundColor Green
Write-Host 'Press Ctrl+C to stop.' -ForegroundColor DarkGray

try {
  Start-Process ('http://localhost:' + $port + '/')
} catch { }

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $req = $ctx.Request
    $res = $ctx.Response
    $p = $req.Url.AbsolutePath
    if ($p -eq '/' -or $p -eq '') { $p = '/index.html' }
    $fsPath = [System.IO.Path]::GetFullPath((Join-Path $root ($p.TrimStart('/').Replace('/', '\'))))
    if (-not $fsPath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
      $res.StatusCode = 403
      $res.Close()
      continue
    }
    if ([System.IO.Directory]::Exists($fsPath)) {
      $fsPath = Join-Path $fsPath 'index.html'
    }
    if ([System.IO.File]::Exists($fsPath)) {
      $ext = [System.IO.Path]::GetExtension($fsPath).ToLower()
      $res.ContentType = if ($MIME.ContainsKey($ext)) { $MIME[$ext] } else { 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($fsPath)
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
      $res.Close()
    } else {
      $res.StatusCode = 404
      $res.Close()
    }
  } catch {
    try { $ctx.Response.StatusCode = 500; $ctx.Response.Close() } catch { }
  }
}