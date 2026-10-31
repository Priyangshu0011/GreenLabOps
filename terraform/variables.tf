variable "lab_network_name" {
  description = "Docker bridge network shared by the lab nodes and monitoring tools."
  type        = string
  default     = "greenlabops_lab"
}

variable "lab_node_image" {
  description = "Local image tag built for the disposable lab nodes."
  type        = string
  default     = "greenlabops/lab-node:local"
}

variable "lab_node_image_revision" {
  description = "Build-context fingerprint used to recreate nodes when their image changes."
  type        = string
  default     = "development"
}

variable "dev_node_count" {
  description = "Number of simulated lab nodes in the dev workspace."
  type        = number
  default     = 2

  validation {
    condition     = var.dev_node_count >= 1 && var.dev_node_count <= 4
    error_message = "dev_node_count must be between 1 and 4."
  }
}

variable "prod_node_count" {
  description = "Number of simulated lab nodes in the prod workspace."
  type        = number
  default     = 4

  validation {
    condition     = var.prod_node_count >= 1 && var.prod_node_count <= 4
    error_message = "prod_node_count must be between 1 and 4."
  }
}

variable "ssh_public_key_path" {
  description = "Path to the local public SSH key injected into disposable lab nodes."
  type        = string
  default     = "/workspace/.local/ssh/id_ed25519.pub"
}
