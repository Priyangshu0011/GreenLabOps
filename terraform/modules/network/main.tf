terraform {
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

resource "docker_network" "lab" {
  name       = var.name
  driver     = "bridge"
  internal   = true
  attachable = true
}
