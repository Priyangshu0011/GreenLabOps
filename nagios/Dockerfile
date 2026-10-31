FROM jasonrivers/nagios@sha256:fee9cd6a2933e790dde613d70c3a603f96978d65fa6bbc3d617fce807e00f2e2

COPY conf/objects/greenlabops.cfg /opt/nagios/etc/conf.d/greenlabops.cfg
COPY plugins/ /opt/nagios/libexec/greenlabops/

RUN chmod 0755 /opt/nagios/libexec/greenlabops/*.py
