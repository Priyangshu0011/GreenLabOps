locals {
  node_count   = terraform.workspace == "prod" ? var.prod_node_count : var.dev_node_count
  network_name = "${var.lab_network_name}_${terraform.workspace}"
  node_names = [
    for index in range(local.node_count) : format("lab-node-%02d", index + 1)
  ]
}

module "network" {
  source = "./modules/network"
  name   = local.network_name
}

module "lab_nodes" {
  source         = "./modules/lab-node"
  node_names     = local.node_names
  network_name   = module.network.name
  ssh_public_key = trimspace(file(var.ssh_public_key_path))
  image_name     = var.lab_node_image
  image_revision = var.lab_node_image_revision

  depends_on = [module.network]
}
