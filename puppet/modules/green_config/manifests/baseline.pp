class green_config::baseline {
  $node_name = $facts['networking']['hostname']

  package { 'curl':
    ensure => installed,
  }

  file { '/etc/greenlabops':
    ensure => directory,
    owner  => 'root',
    group  => 'root',
    mode   => '0755',
  }

  file { '/etc/greenlabops/lab.conf':
    ensure  => file,
    owner   => 'root',
    group   => 'root',
    mode    => '0644',
    content => epp('green_config/lab.conf.epp', { 'node_name' => $node_name }),
    require => File['/etc/greenlabops'],
  }

  file { '/etc/init.d/greenlab-health':
    ensure  => file,
    owner   => 'root',
    group   => 'root',
    mode    => '0755',
    source  => 'puppet:///modules/green_config/greenlab-health',
    notify  => Service['greenlab-health'],
  }

  service { 'ssh':
    ensure => running,
    enable => true,
  }

  service { 'greenlab-health':
    ensure  => running,
    enable  => true,
    require => File['/etc/init.d/greenlab-health'],
  }

  service { 'greenlab-workload':
    ensure => stopped,
    enable => false,
  }
}
