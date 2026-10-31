param(
  [ValidateSet("dev", "prod")]
  [string]$Workspace = "dev"
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location $projectRoot

function Invoke-Compose {
  param([string[]]$ComposeArgs)
  & docker compose @ComposeArgs
  if ($LASTEXITCODE -ne 0) {
    throw "docker compose $($ComposeArgs -join ' ') failed with exit code $LASTEXITCODE"
  }
}

try {
  docker info --format '{{.ServerVersion}}' | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "Docker Engine is not available. Start Docker Desktop with Linux containers."
  }

  if (!(Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
  }

  $env:LAB_NETWORK_NAME = "greenlabops_lab_$Workspace"

  $sshDirectory = Join-Path $projectRoot ".local\ssh"
  $privateKey = Join-Path $sshDirectory "id_ed25519"
  $publicKey = "$privateKey.pub"
  New-Item -ItemType Directory -Force -Path $sshDirectory | Out-Null
  if (!(Test-Path $privateKey)) {
    if (!(Get-Command ssh-keygen -ErrorAction SilentlyContinue)) {
      throw "OpenSSH ssh-keygen is required to create the disposable lab key."
    }
    & ssh-keygen -t ed25519 -f $privateKey -N '""' -C "greenlabops-local-lab"
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to generate the local lab SSH key."
    }
  }

  & docker build -t greenlabops/lab-node:local .\images\lab-node
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to build the lab-node image."
  }

  $imageFingerprintInput = (
    Get-ChildItem ".\images\lab-node" -File |
      Sort-Object Name |
      ForEach-Object { "$($_.Name):$((Get-FileHash $_.FullName -Algorithm SHA256).Hash)" }
  ) -join "`n"
  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try {
    $imageRevision = [BitConverter]::ToString(
      $sha256.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($imageFingerprintInput))
    ).Replace("-", "").ToLowerInvariant()
  }
  finally {
    $sha256.Dispose()
  }

  Invoke-Compose @("run", "--rm", "terraform", "init", "-input=false")

  & docker compose run --rm terraform workspace select $Workspace
  if ($LASTEXITCODE -ne 0) {
    Invoke-Compose @("run", "--rm", "terraform", "workspace", "new", $Workspace)
  }

  Invoke-Compose @(
    "run", "--rm", "terraform", "apply", "-input=false", "-auto-approve",
    "-var-file=environments/$Workspace/terraform.tfvars",
    "-var=lab_node_image_revision=$imageRevision"
  )

  $nodeJson = & docker compose run --rm --no-TTY terraform output -json lab_nodes
  if ($LASTEXITCODE -ne 0) {
    throw "Unable to read the Terraform lab_nodes output."
  }
  $nodes = ($nodeJson -join "`n") | ConvertFrom-Json
  if (!$nodes -or $nodes.Count -lt 1) {
    throw "Terraform returned no lab nodes."
  }

  $inventory = @("[lab_nodes]")
  foreach ($node in $nodes) {
    $inventory += "$($node.name) ansible_host=$($node.address)"
  }
  $inventory += ""
  $inventory += "[lab_nodes:vars]"
  $inventory += "ansible_user=root"
  $inventory += "ansible_port=22"
  $inventory += "ansible_ssh_private_key_file=/tmp/lab_id_ed25519"
  $inventory += "ansible_python_interpreter=/usr/bin/python3"
  Set-Content -Path "ansible/inventory/generated.ini" -Value $inventory -Encoding ascii

  $nagiosConfig = [System.Collections.Generic.List[string]]::new()
  foreach ($node in $nodes) {
    $nagiosConfig.Add(@"
define host {
  use                     generic-host
  host_name               $($node.name)
  alias                   GreenLabOps $($node.name)
  address                 $($node.address)
  max_check_attempts      3
  check_interval          1
  retry_interval          1
  check_period             24x7
  notification_interval   30
  notification_period     24x7
  notification_options    d,u,r
  contact_groups          greenlabops-admins
}
"@)
    foreach ($check in @(
      @{ Name = "Lab HTTP health"; Command = "check_greenlab_http"; Interval = 1; MaxAttempts = 3 },
      @{ Name = "GreenOps resource score"; Command = "check_greenlab_score"; Interval = 1; MaxAttempts = 3 },
      @{ Name = "Configuration compliance"; Command = "check_greenlab_drift"; Interval = 1; MaxAttempts = 3 },
      @{ Name = "CPU utilization"; Command = "check_greenlab_resource!cpu_percent!75!90"; Interval = 0.1; MaxAttempts = 2 },
      @{ Name = "Memory utilization"; Command = "check_greenlab_resource!memory_percent!80!95"; Interval = 1; MaxAttempts = 3 },
      @{ Name = "Disk utilization"; Command = "check_greenlab_resource!disk_percent!80!95"; Interval = 1; MaxAttempts = 3 }
    )) {
      $nagiosConfig.Add(@"
define service {
  use                     generic-service
  host_name               $($node.name)
  service_description     $($check.Name)
  check_command           $($check.Command)
  check_interval          $($check.Interval)
  retry_interval          $($check.Interval)
  max_check_attempts      $($check.MaxAttempts)
  contact_groups          greenlabops-admins
  event_handler           check_greenlab_remediate
}
"@)
    }
  }
  Set-Content -Path "nagios/conf/generated-nodes.cfg" -Value $nagiosConfig -Encoding ascii
  $env:LAB_NODE_NAMES = ($nodes | ForEach-Object { $_.name }) -join ","

  Invoke-Compose @("build", "ansible", "nagios")
  Invoke-Compose @("up", "--build", "-d", "mongodb", "api", "frontend")
  $dashboardReady = $false
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:3000"
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
        $dashboardReady = $true
        break
      }
    }
    catch [System.Net.WebException] {
      Start-Sleep -Seconds 2
    }
  }
  if (!$dashboardReady) {
    throw "The GreenLabOps dashboard did not become ready at http://localhost:3000."
  }

  Invoke-Compose @(
    "run", "--rm", "ansible", "-i", "inventory/generated.ini",
    "playbooks/site.yml"
  )
  Invoke-Compose @("--profile", "monitoring", "up", "--force-recreate", "-d", "nagios")
  Invoke-Compose @(
    "--profile", "monitoring", "exec", "-T", "nagios",
    "/opt/nagios/bin/nagios", "-v", "/opt/nagios/etc/nagios.cfg"
  )

  $nagiosReady = $false
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:8080/nagios"
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
        $nagiosReady = $true
        break
      }
    }
    catch [System.Net.WebException] {
      $response = $_.Exception.Response
      if ($response -and [int]$response.StatusCode -eq 401) {
        $nagiosReady = $true
        break
      }
    }
    Start-Sleep -Seconds 2
  }
  if (!$nagiosReady) {
    throw "Nagios configuration validated, but its web endpoint did not become ready at http://localhost:8080/nagios."
  }

  Write-Host ""
  Write-Host "GreenLabOps bootstrap completed for Terraform workspace '$Workspace'."
  Write-Host "Dashboard: http://localhost:3000"
  Write-Host "API:    http://localhost:5000/api/health"
  Write-Host "Nagios: http://localhost:8080/nagios"
  Write-Host "Run 'docker compose ps' to inspect service health."
}
finally {
  Pop-Location
}
