#!/usr/bin/env python3
import argparse
import json
import sys
import urllib.error
import urllib.request

OK, WARNING, CRITICAL, UNKNOWN = 0, 1, 2, 3


def score(metrics):
    cpu = float(metrics["cpu_percent"])
    memory = float(metrics["memory_percent"])
    disk = float(metrics["disk_percent"])
    config = bool(metrics["configuration_compliant"])

    resource_headroom = max(0.0, 100.0 - (0.5 * cpu + 0.3 * memory + 0.2 * disk))
    idle_reduction = max(0.0, 100.0 - cpu)
    configuration = 100.0 if config else 0.0
    service_optimization = 100.0 if metrics.get("node") else 0.0
    total = (
        0.40 * resource_headroom
        + 0.30 * idle_reduction
        + 0.20 * configuration
        + 0.10 * service_optimization
    )
    return round(total, 1)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check the measured GreenLabOps resource score.")
    parser.add_argument("--url", required=True)
    parser.add_argument("--warning", type=float, default=75.0)
    parser.add_argument("--critical", type=float, default=55.0)
    args = parser.parse_args(argv)
    if args.warning <= args.critical:
        print("UNKNOWN - warning threshold must exceed critical threshold")
        return UNKNOWN
    try:
        with urllib.request.urlopen(args.url, timeout=5) as response:
            metrics = json.load(response)
        value = score(metrics)
        output = (
            f"GreenOps score {value:.1f}/100 | "
            f"cpu={metrics['cpu_percent']}% memory={metrics['memory_percent']}% "
            f"disk={metrics['disk_percent']}%"
        )
        if value <= args.critical:
            print(f"CRITICAL - {output}")
            return CRITICAL
        if value <= args.warning:
            print(f"WARNING - {output}")
            return WARNING
        print(f"OK - {output}")
        return OK
    except (OSError, ValueError, KeyError, urllib.error.URLError) as error:
        print(f"UNKNOWN - unable to measure GreenOps score: {error}")
        return UNKNOWN


if __name__ == "__main__":
    sys.exit(main())
