# Offline infrastructure validation for Krikbuzz (read-only).
# Checks file presence, Compose syntax (does not require Docker daemon),
# .env.example parity with backend/api/src/config.ts, and placeholder safety.

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Failed = $false

function Report($Label, $Ok, $Detail) {
  $Tag = if ($Ok) { "PASS" } else { "FAIL" }
  Write-Host "[$Tag] ${Label}: $Detail"
  if (-not $Ok) { $script:Failed = $true }
}

# 1. Required infrastructure files
$RequiredFiles = @(
  "compose.yaml",
  ".env.example",
  ".github/workflows/ci.yml",
  "infra/docker/web.Dockerfile",
  "infra/nginx/default.conf",
  "infra/railway/README.md",
  "infra/railway/api.env.example",
  "infra/scripts/smoke-check.mjs",
  "docs/deployment.md",
  "docs/runbook.md"
)
foreach ($Rel in $RequiredFiles) {
  $Full = Join-Path $RepoRoot $Rel
  Report "File $Rel" (Test-Path $Full) $(if (Test-Path $Full) { "present" } else { "missing" })
}

# 2. Docker Compose config validation (works without running daemon)
$DockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if ($DockerCmd) {
  $PrevPg = $env:POSTGRES_PASSWORD
  $PrevJwt = $env:JWT_SECRET
  try {
    $env:POSTGRES_PASSWORD = "validate-only-postgres-password"
    $env:JWT_SECRET = "validate-only-secret-at-least-32-characters"
    $ComposeOut = & docker compose -f (Join-Path $RepoRoot "compose.yaml") config --quiet 2>&1
    $Ok = ($LASTEXITCODE -eq 0)
    Report "docker compose config" $Ok $(if ($Ok) { "valid syntax and interpolation" } else { ($ComposeOut -join " ") })
  } finally {
    $env:POSTGRES_PASSWORD = $PrevPg
    $env:JWT_SECRET = $PrevJwt
  }
} else {
  Write-Host "[SKIP] docker compose config: docker CLI not found"
}

# 3. .env.example covers all EnvSchema keys from backend/api/src/config.ts
$ConfigPath = Join-Path $RepoRoot "backend/api/src/config.ts"
$EnvExamplePath = Join-Path $RepoRoot ".env.example"
$ConfigText = Get-Content -Raw $ConfigPath
$EnvText = Get-Content -Raw $EnvExamplePath

$SchemaKeys = [regex]::Matches($ConfigText, '(?m)^\s{2}([A-Z][A-Z0-9_]+):') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
$MissingKeys = @()
foreach ($Key in $SchemaKeys) {
  if ($EnvText -notmatch "(?m)^${Key}=") {
    $MissingKeys += $Key
  }
}
Report ".env.example key parity" ($MissingKeys.Count -eq 0) $(if ($MissingKeys.Count -eq 0) { "$($SchemaKeys.Count) config keys covered" } else { "missing: $($MissingKeys -join ', ')" })

# 4. Placeholder safety check (no obvious live API key prefixes in env templates)
$Suspicious = @("gsk_", "sk-or-v1-", "nvapi-", "AIzaSy")
$RailwayEnvText = Get-Content -Raw (Join-Path $RepoRoot "infra/railway/api.env.example")
$Hits = @()
foreach ($Prefix in $Suspicious) {
  if ($EnvText.Contains($Prefix) -or $RailwayEnvText.Contains($Prefix)) { $Hits += $Prefix }
}
Report "env template secret hygiene" ($Hits.Count -eq 0) $(if ($Hits.Count -eq 0) { "no live key prefixes detected" } else { "found prefix: $($Hits -join ', ')" })

# 5. nginx proxy configuration basic checks
$NginxText = Get-Content -Raw (Join-Path $RepoRoot "infra/nginx/default.conf")
$HasApiProxy = $NginxText -match "location /api/" -and $NginxText -match "proxy_pass http://api:4000;"
$HasWsUpgrade = $NginxText -match "location /ws" -and $NginxText -match "proxy_set_header Upgrade"
$HasSpa = $NginxText -match 'try_files \$uri \$uri/ /index\.html;'
Report "nginx config rules" ($HasApiProxy -and $HasWsUpgrade -and $HasSpa) "apiProxy=$HasApiProxy wsUpgrade=$HasWsUpgrade spaFallback=$HasSpa"

# 6. Smoke check script syntax check (Node)
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($NodeCmd) {
  $SyntaxOut = & node --check (Join-Path $RepoRoot "infra/scripts/smoke-check.mjs") 2>&1
  Report "smoke-check.mjs syntax" ($LASTEXITCODE -eq 0) $(if ($LASTEXITCODE -eq 0) { "ok" } else { ($SyntaxOut -join " ") })
} else {
  Write-Host "[SKIP] smoke-check.mjs syntax: node not found"
}

if ($Failed) {
  exit 1
}
Write-Host "All offline infrastructure checks passed."
