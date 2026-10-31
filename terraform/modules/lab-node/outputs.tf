output "nodes" {
  description = "Container names and DNS aliases for Ansible and monitoring."
  value = [
    for name, container in docker_container.lab_node : {
      name    = name
      address = name
      dns     = container.network_data[0].ip_address
      ssh     = 22
      http    = 8080
    }
  ]
}
