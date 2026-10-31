$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location $root
try {
  docker compose run --rm ansible -i inventory/generated.ini playbooks/site.yml
  if ($LASTEXITCODE -ne 0) {
    throw "Demo reset did not restore the Puppet and service baseline."
  }
}
finally {
  Pop-Location
}
