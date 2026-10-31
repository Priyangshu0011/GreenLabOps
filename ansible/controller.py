#!/usr/bin/env python3
import json
import os
import re
import shutil
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


NODE_NAMES = {
    name
    for name in os.environ.get("LAB_NODE_NAMES", "lab-node-01,lab-node-02").split(",")
    if re.fullmatch(r"lab-node-0[1-4]", name)
}
OPERATIONS = {
    "restart_health_service": "playbooks/remediation.yml",
    "apply_puppet_baseline": "playbooks/site.yml",
    "optimize_resources": "playbooks/eco-mode.yml",
}


def run_operation(operation, node):
    playbook = OPERATIONS[operation]
    command = [
        "ansible-playbook",
        "-i",
        "inventory/generated.ini",
        playbook,
        "--limit",
        node,
    ]
    try:
        result = subprocess.run(
            command,
            cwd="/workspace/ansible",
            check=False,
            capture_output=True,
            text=True,
            timeout=90,
        )
    except subprocess.TimeoutExpired:
        return {
            "status": "failed",
            "message": "The allowlisted automation operation exceeded its 90-second limit",
        }
    except OSError as error:
        return {"status": "failed", "message": f"Unable to start Ansible: {error}"}

    return {
        "status": "succeeded" if result.returncode == 0 else "failed",
        "exitCode": result.returncode,
        "stdout": result.stdout[-4000:],
        "stderr": result.stderr[-4000:],
    }


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, body):
        payload = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if self.path != "/remediation":
            self.send_json(404, {"error": "Not found"})
            return

        try:
            content_length = int(self.headers.get("content-length", "0"))
            if not 0 < content_length <= 4096:
                self.send_json(413, {"error": "Request body must be between 1 and 4096 bytes"})
                return
            body = json.loads(self.rfile.read(content_length))
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json(400, {"error": f"Invalid JSON request: {error}"})
            return

        if (
            not isinstance(body, dict)
            or set(body) != {"operation", "node"}
            or not isinstance(body["operation"], str)
            or not isinstance(body["node"], str)
            or body["operation"] not in OPERATIONS
            or body["node"] not in NODE_NAMES
        ):
            self.send_json(400, {"error": "Operation and node must match the allowlist"})
            return

        outcome = run_operation(body["operation"], body["node"])
        self.send_json(200 if outcome["status"] == "succeeded" else 502, outcome)

    def log_message(self, format_string, *args):
        print(
            json.dumps(
                {
                    "service": "greenlabops-automation",
                    "event": "http_request",
                    "message": format_string % args,
                }
            )
        )


def main():
    source_key = "/run/secrets/lab_id_ed25519"
    target_key = "/tmp/lab_id_ed25519"
    if not os.path.isfile(source_key):
        raise RuntimeError("The generated lab SSH private key is not mounted")
    shutil.copyfile(source_key, target_key)
    os.chmod(target_key, 0o600)
    server = ThreadingHTTPServer(("0.0.0.0", 9000), Handler)
    print(json.dumps({"service": "greenlabops-automation", "event": "listening", "port": 9000}))
    server.serve_forever()


if __name__ == "__main__":
    main()
