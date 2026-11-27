# GreenLabOps

**A self-healing, sustainability-focused infrastructure management platform for university computer labs.**

GreenLabOps is an academic project that brings infrastructure provisioning, configuration management, monitoring, and controlled remediation together in a reproducible local lab. Terraform provisions Docker-based lab nodes; Ansible orchestrates setup and approved recovery actions; Puppet applies the desired configuration; Nagios monitors node health and resource use; and a Node.js API, MongoDB, and React dashboard provide operational visibility and an event history.

> **Project scope:** GreenLabOps is a local simulation, not a production or cloud deployment. The `dev` workspace is the primary demonstrated profile. The `prod` four-node profile and final course evidence still require verification.

## What it does

- Provisions isolated lab nodes and networks with Terraform.
- Generates Ansible inventory and Nagios node definitions from Terraform outputs.
- Applies a Puppet baseline and demonstrates configuration-drift recovery.
- Monitors application health, configuration compliance, and CPU, memory, and disk usage with Nagios Core and custom plugins.
- Supports controlled backend recovery, Puppet baseline enforcement, and resource optimization.
- Displays live node measurements and recent automation events in a React dashboard.
- Records remediation outcomes in MongoDB and restricts automation to allowlisted operations and lab nodes.

## Architecture

```text
                         +--------------------+
                         | React dashboard    |
                         +---------+----------+
                                   | API
Terraform --> Docker lab nodes --> Node.js API <--> MongoDB event history
                   ^               |       ^
                   |               |       | approved remediation
            Ansible + Puppet       |   Automation controller
                   ^               |       ^
                   +---------- Nagios Core -+
```

| Component | Role |
| --- | --- |
| Terraform + Docker provider | Creates workspace-specific lab nodes and network |
| Ansible | Configures nodes and runs bounded remediation playbooks |
| Puppet | Enforces the node configuration baseline |
| Nagios Core | Checks node, application, compliance, and resource health |
| Node.js API + MongoDB | Serves operational data and stores automation events |
| React | Presents node metrics, status, and automation history |

The GreenOps score is a documented resource-efficiency measure, not a carbon-emissions measurement.

## Quick start

### Prerequisites

- Docker Desktop running with Linux containers
- Windows PowerShell
- OpenSSH `ssh-keygen` (included with current Windows)
- Network access for the initial image and provider downloads

Terraform, Ansible, Puppet, and Nagios run in containers; they do not need to be installed on Windows.

### Start the local lab

From the repository root:

```powershell
Copy-Item .env.example .env
.\scripts\bootstrap.ps1 -Workspace dev
docker compose ps
Invoke-RestMethod http://localhost:5000/api/health
```

The bootstrap process builds the lab-node image, provisions the selected Terraform workspace, generates inventory and monitoring configuration, applies the Ansible/Puppet baseline, and starts the dashboard, API, database, automation controller, and Nagios.

| Service | Address |
| --- | --- |
| Dashboard | [http://localhost:3000](http://localhost:3000) |
| API health | [http://localhost:5000/api/health](http://localhost:5000/api/health) |
| Nagios | [http://localhost:8080/nagios](http://localhost:8080/nagios) |

Nagios sign-in uses `NAGIOSADMIN_USER` and `NAGIOSADMIN_PASS` from `.env`. The example credentials are for an isolated local demo only.

## Demonstrations

Run controlled scenarios against a provisioned node:

```powershell
.\scripts\simulate-backend-failure.ps1 -Node lab-node-01
.\scripts\simulate-config-drift.ps1 -Node lab-node-01
.\scripts\simulate-cpu-load.ps1 -Node lab-node-01
```

View detection, recovery, and recorded events in Nagios and the dashboard. The CPU demonstration is bounded and exits automatically; it can also be stopped with the eco-mode playbook. Restore the demo environment with:

```powershell
.\scripts\reset-demo.ps1
```

## API

The API is available at `http://localhost:5000`:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | API and MongoDB health |
| `GET` | `/api/nodes` | Current node status and metrics |
| `GET` | `/api/metrics` | Node metrics |
| `GET` | `/api/automation` | Recent remediation events |
| `GET` | `/api/audit` | Automation event history |
| `POST` | `/api/remediation` | Request an allowlisted action for a lab node |

Remediation accepts only the operations `restart_health_service`, `apply_puppet_baseline`, and `optimize_resources`. Arbitrary command execution is not exposed.

## Stop and clean up

Stop Compose-managed services while preserving Terraform-managed nodes and MongoDB data:

```powershell
docker compose down
```

To destroy lab resources, select the workspace you provisioned and destroy its Terraform state. For example:

```powershell
docker compose run --rm terraform workspace select dev
docker compose run --rm terraform destroy -auto-approve -var-file=environments/dev/terraform.tfvars
```

Removing the MongoDB volume is a separate destructive operation: `docker compose down --volumes`.

## Documentation

- [Installation and startup guide](docs/INSTALLATION.md) — workspaces, demonstrations, verification, and teardown
- [Beginner's guide](docs/GREENLABOPS_BEGINNER_GUIDE.md) — walkthrough of the tools and data flow
- [Project specification](docs/PROJECT_SPEC.md) — objectives, architecture, acceptance evidence, and implementation scope
- [Rubric traceability](docs/RUBRIC_TRACEABILITY.md) — mapping to course requirements
- [Project report](docs/GREENLABOPS_PROJECT_REPORT.md) — editable report source

## Development

Run the API test suite from the repository root:

```powershell
npm --prefix backend test
```

See the installation guide for full-stack startup and the project specification for current verification status. Do not treat local demo credentials as suitable for shared or production environments.
