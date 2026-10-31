FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-client \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir ansible-core==2.18.6 \
    && useradd --create-home --uid 10001 ansible

WORKDIR /workspace/ansible
COPY entrypoint.sh /usr/local/bin/greenlabops-ansible
RUN chmod 0755 /usr/local/bin/greenlabops-ansible
ENTRYPOINT ["/usr/local/bin/greenlabops-ansible"]
