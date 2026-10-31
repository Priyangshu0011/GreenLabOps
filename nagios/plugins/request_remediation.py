#!/usr/bin/env python3
import argparse
import json
import sys
import urllib.error
import urllib.request

SERVICE_OPERATIONS = {
    "Lab HTTP health": "restart_health_service",
    "Configuration compliance": "apply_puppet_baseline",
    "GreenOps resource score": "optimize_resources",
    "CPU utilization": "optimize_resources",
    "Memory utilization": "optimize_resources",
    "Disk utilization": "optimize_resources",
}


def main(argv=None):
    parser = argparse.ArgumentParser(description="Request a predefined GreenLabOps remediation.")
    parser.add_argument("--url", required=True)
    parser.add_argument("--node", required=True)
    parser.add_argument("--service", required=True)
    parser.add_argument("--state", required=True)
    parser.add_argument("--state-type", required=True)
    args = parser.parse_args(argv)

    if args.state != "CRITICAL" or args.state_type != "HARD":
        print(f"OK - remediation skipped for {args.state_type} {args.state} state")
        return 0

    operation = SERVICE_OPERATIONS.get(args.service)
    if not operation:
        print(f"UNKNOWN - no remediation is defined for service {args.service}")
        return 3

    payload = json.dumps(
        {
            "operation": operation,
            "node": args.node,
            "trigger": "nagios",
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        args.url,
        data=payload,
        headers={"content-type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=100) as response:
            outcome = json.load(response)
        if outcome.get("status") != "succeeded":
            print(f"CRITICAL - remediation did not succeed: {outcome}")
            return 2
        print(f"OK - requested {operation.replace('_', ' ')} on {args.node}")
        return 0
    except (OSError, ValueError, urllib.error.URLError) as error:
        print(f"UNKNOWN - remediation request failed: {error}")
        return 3


if __name__ == "__main__":
    sys.exit(main())
