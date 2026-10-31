param(
  [ValidateSet("lab-node-01", "lab-node-02", "lab-node-03", "lab-node-04")]
  [string]$Node = "lab-node-01"
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location $root
try {
  docker compose run --rm ansible -i inventory/generated.ini playbooks/simulate-config-drift.yml --limit $Node
  if ($LASTEXITCODE -ne 0) {
    throw "Configuration drift could not be injected and verified."
  }
}
finally {
  Pop-Location
}
