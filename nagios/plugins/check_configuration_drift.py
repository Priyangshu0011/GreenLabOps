#!/usr/bin/env python3
import argparse
import json
import sys
import urllib.error
import urllib.request


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check Puppet-managed node configuration compliance.")
    parser.add_argument("--url", required=True)
    args = parser.parse_args(argv)
    try:
        with urllib.request.urlopen(args.url, timeout=5) as response:
            metrics = json.load(response)
        if metrics.get("configuration_compliant") is True:
            print(f"OK - {metrics.get('node', 'node')} configuration matches desired state")
            return 0
        print(f"CRITICAL - {metrics.get('node', 'node')} configuration drift detected")
        return 2
    except (OSError, ValueError, KeyError, urllib.error.URLError) as error:
        print(f"UNKNOWN - unable to inspect configuration compliance: {error}")
        return 3


if __name__ == "__main__":
    sys.exit(main())
