#!/usr/bin/env python3
import argparse
import json
import math
import sys
import urllib.error
import urllib.request


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check a measured lab-node resource percentage.")
    parser.add_argument("--url", required=True)
    parser.add_argument("--metric", required=True, choices=("cpu_percent", "memory_percent", "disk_percent"))
    parser.add_argument("--warning", type=float, required=True)
    parser.add_argument("--critical", type=float, required=True)
    args = parser.parse_args(argv)

    if not 0 <= args.warning < args.critical <= 100:
        print("UNKNOWN - thresholds must satisfy 0 <= warning < critical <= 100")
        return 3

    try:
        with urllib.request.urlopen(args.url, timeout=5) as response:
            metrics = json.load(response)
        value = float(metrics[args.metric])
        if not math.isfinite(value) or not 0 <= value <= 100:
            raise ValueError(f"invalid {args.metric} value")
        perfdata = f"| {args.metric}={value:.2f}%;{args.warning};{args.critical};0;100"
        label = args.metric.removesuffix("_percent").upper()
        if value >= args.critical:
            print(f"CRITICAL - {label} {value:.1f}%{perfdata}")
            return 2
        if value >= args.warning:
            print(f"WARNING - {label} {value:.1f}%{perfdata}")
            return 1
        print(f"OK - {label} {value:.1f}%{perfdata}")
        return 0
    except (OSError, ValueError, KeyError, urllib.error.URLError) as error:
        print(f"UNKNOWN - unable to read {args.metric}: {error}")
        return 3


if __name__ == "__main__":
    sys.exit(main())
