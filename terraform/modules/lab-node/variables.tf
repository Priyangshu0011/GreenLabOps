variable "node_names" {
  description = "Short names for the lab node containers."
  type        = list(string)
}

variable "network_name" {
  description = "Terraform-managed Docker network to attach to."
  type        = string
}

variable "ssh_public_key" {
  description = "Public key authorized for the isolated Ansible lab."
  type        = string
  sensitive   = true
}

variable "image_name" {
  description = "Tag used for the locally built lab-node image."
  type        = string
}

variable "image_revision" {
  description = "Build-context fingerprint that forces replacement when the image changes."
  type        = string
}
