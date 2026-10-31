terraform {
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

resource "docker_container" "lab_node" {
  for_each = toset(var.node_names)

  name       = "greenlabops-${each.value}"
  image      = var.image_name
  hostname   = each.value
  must_run   = true
  restart    = "unless-stopped"
  privileged = false
  cpu_period = 100000
  cpu_quota  = 50000

  env = [
    "LAB_NODE_NAME=${each.value}",
    "LAB_SSH_PUBLIC_KEY=${var.ssh_public_key}",
  ]

  networks_advanced {
    name    = var.network_name
    aliases = [each.value, "greenlabops-${each.value}"]
  }

  labels {
    label = "app"
    value = "greenlabops"
  }
  labels {
    label = "managed-by"
    value = "terraform"
  }
  labels {
    label = "image-revision"
    value = var.image_revision
  }
}
