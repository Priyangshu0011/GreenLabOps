#!/usr/bin/env python3
import json
import os
import shutil
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def read_cpu_sample():
    with open("/proc/stat", encoding="ascii") as stat_file:
        values = [int(value) for value in stat_file.readline().split()[1:]]
    idle = values[3] + (values[4] if len(values) > 4 else 0)
    return sum(values), idle


def read_cgroup_cpu_sample():
    with open("/sys/fs/cgroup/cpu.stat", encoding="ascii") as stat_file:
        fields = dict(line.split() for line in stat_file)
    with open("/sys/fs/cgroup/cpu.max", encoding="ascii") as limit_file:
        quota, period = limit_file.read().split()
    period_usec = int(period)
    if period_usec <= 0:
        raise ValueError("CPU period must be positive")
    capacity = float(os.cpu_count() or 1) if quota == "max" else int(quota) / period_usec
    if capacity <= 0:
        raise ValueError("CPU quota must be positive")
    return int(fields["usage_usec"]), time.monotonic(), capacity


def host_cpu_usage_percent():
    total_before, idle_before = read_cpu_sample()
    time.sleep(0.15)
    total_after, idle_after = read_cpu_sample()
    total_delta = total_after - total_before
    if total_delta <= 0:
        return 0.0
    return round(100 * (1 - (idle_after - idle_before) / total_delta), 2)


def cpu_usage_percent():
    try:
        usage_before, time_before, capacity = read_cgroup_cpu_sample()
        time.sleep(0.15)
        usage_after, time_after, _ = read_cgroup_cpu_sample()
    except (OSError, KeyError, ValueError):
        return host_cpu_usage_percent()

    elapsed_usec = (time_after - time_before) * 1_000_000
    if elapsed_usec <= 0:
        return 0.0
    usage_percent = 100 * (usage_after - usage_before) / (elapsed_usec * capacity)
    return round(min(100.0, max(0.0, usage_percent)), 2)


def memory_usage_percent():
    values = {}
    with open("/proc/meminfo", encoding="ascii") as memory_file:
        for line in memory_file:
            key, raw_value = line.split(":", 1)
            values[key] = int(raw_value.strip().split()[0])
    total = values["MemTotal"]
    available = values.get("MemAvailable", values.get("MemFree", total))
    return round(100 * (total - available) / total, 2)


def collect_metrics():
    disk = shutil.disk_usage("/")
    disk_percent = round(100 * disk.used / disk.total, 2)
    try:
        with open("/etc/greenlabops/identity", encoding="utf-8") as identity_file:
            node_name = identity_file.read().strip()
    except OSError:
        node_name = os.environ.get("LAB_NODE_NAME", "unknown")
    try:
        with open("/etc/greenlabops/lab.conf", encoding="utf-8") as config:
            settings = dict(
                line.strip().split("=", 1)
                for line in config
                if "=" in line
            )
    except OSError:
        settings = {}
    return {
        "node": node_name,
        "cpu_percent": cpu_usage_percent(),
        "memory_percent": memory_usage_percent(),
        "disk_percent": disk_percent,
        "configuration_compliant": (
            settings.get("node_name") == node_name and settings.get("debug") == "false"
        ),
        "sampled_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in ("/health", "/metrics"):
            self.send_error(404)
            return
        try:
            payload = (
                {"status": "ok", "node": os.environ.get("LAB_NODE_NAME", "unknown")}
                if self.path == "/health"
                else collect_metrics()
            )
            body = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (OSError, ValueError, KeyError) as error:
            self.send_error(503, str(error))

    def log_message(self, format_string, *args):
        print(json.dumps({"service": "lab-health", "message": format_string % args}))


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
