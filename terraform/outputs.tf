output "lab_network_name" {
  description = "Docker network used by lab nodes, Ansible, and Nagios."
  value       = module.network.name
}

output "lab_nodes" {
  description = "Inventory data for the nodes in the active Terraform workspace."
  value       = module.lab_nodes.nodes
}

output "workspace" {
  description = "Active infrastructure scale profile."
  value       = terraform.workspace
}
