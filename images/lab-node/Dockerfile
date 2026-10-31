FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && curl -fsSLo /tmp/puppet8-release-jammy.deb https://apt.puppet.com/puppet8-release-jammy.deb \
    && dpkg -i /tmp/puppet8-release-jammy.deb \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        openssh-server supervisor python3 curl puppet-agent \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /tmp/puppet8-release-jammy.deb \
    && mkdir -p /run/sshd /etc/greenlabops /opt/greenlabops

COPY sshd_config /etc/ssh/sshd_config
COPY supervisord.conf /etc/supervisor/conf.d/greenlabops.conf
COPY entrypoint.sh /usr/local/sbin/greenlabops-entrypoint
COPY health_server.py /opt/greenlabops/health_server.py
COPY eco_workload.py /opt/greenlabops/eco_workload.py
COPY greenlab-health /etc/init.d/greenlab-health
COPY greenlab-workload /etc/init.d/greenlab-workload

RUN chmod 0755 /usr/local/sbin/greenlabops-entrypoint /etc/init.d/greenlab-health \
        /etc/init.d/greenlab-workload \
    && chmod 0644 /etc/ssh/sshd_config /etc/supervisor/conf.d/greenlabops.conf

EXPOSE 22 8080
ENTRYPOINT ["/usr/local/sbin/greenlabops-entrypoint"]
