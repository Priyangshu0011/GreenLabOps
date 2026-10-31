import importlib.util
import json
import pathlib
import unittest
from unittest import mock


ROOT = pathlib.Path(__file__).resolve().parents[2]


def load_plugin(name):
    path = ROOT / "nagios" / "plugins" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


GREEN_SCORE = load_plugin("check_green_score")
DRIFT_CHECK = load_plugin("check_configuration_drift")
RESOURCE_CHECK = load_plugin("check_resource")
REMEDIATION = load_plugin("request_remediation")


class Response:
    def __init__(self, body):
        self.body = json.dumps(body).encode()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return self.body


class NagiosPluginTests(unittest.TestCase):
    def setUp(self):
        self.metrics = {
            "node": "lab-node-01",
            "cpu_percent": 20,
            "memory_percent": 30,
            "disk_percent": 40,
            "configuration_compliant": True,
        }

    def test_green_score_reports_ok_for_healthy_measured_metrics(self):
        with mock.patch.object(GREEN_SCORE.urllib.request, "urlopen", return_value=Response(self.metrics)):
            self.assertEqual(
                GREEN_SCORE.main(["--url", "http://node/metrics"]),
                GREEN_SCORE.OK,
            )

    def test_green_score_reports_critical_when_resources_are_saturated(self):
        saturated = {
            **self.metrics,
            "cpu_percent": 100,
            "memory_percent": 100,
            "disk_percent": 100,
        }
        with mock.patch.object(GREEN_SCORE.urllib.request, "urlopen", return_value=Response(saturated)):
            self.assertEqual(
                GREEN_SCORE.main(["--url", "http://node/metrics"]),
                GREEN_SCORE.CRITICAL,
            )

    def test_green_score_reports_unknown_when_measurement_is_unavailable(self):
        with mock.patch.object(
            GREEN_SCORE.urllib.request,
            "urlopen",
            side_effect=OSError("connection refused"),
        ):
            self.assertEqual(
                GREEN_SCORE.main(["--url", "http://node/metrics"]),
                GREEN_SCORE.UNKNOWN,
            )

    def test_configuration_drift_is_critical(self):
        drifted = {**self.metrics, "configuration_compliant": False}
        with mock.patch.object(DRIFT_CHECK.urllib.request, "urlopen", return_value=Response(drifted)):
            self.assertEqual(
                DRIFT_CHECK.main(["--url", "http://node/metrics"]),
                2,
            )

    def test_configuration_check_reports_unknown_when_node_is_unreachable(self):
        with mock.patch.object(
            DRIFT_CHECK.urllib.request,
            "urlopen",
            side_effect=OSError("connection refused"),
        ):
            self.assertEqual(
                DRIFT_CHECK.main(["--url", "http://node/metrics"]),
                3,
            )

    def test_resource_plugin_reports_warning_and_critical_thresholds(self):
        for value, expected in ((80, 1), (95, 2)):
            with self.subTest(value=value):
                metrics = {**self.metrics, "cpu_percent": value}
                with mock.patch.object(
                    RESOURCE_CHECK.urllib.request,
                    "urlopen",
                    return_value=Response(metrics),
                ):
                    self.assertEqual(
                        RESOURCE_CHECK.main(
                            [
                                "--url",
                                "http://node/metrics",
                                "--metric",
                                "cpu_percent",
                                "--warning",
                                "75",
                                "--critical",
                                "90",
                            ]
                        ),
                        expected,
                    )

    def test_remediation_is_skipped_for_noncritical_or_soft_states(self):
        for state, state_type in (("WARNING", "HARD"), ("CRITICAL", "SOFT")):
            with self.subTest(state=state, state_type=state_type):
                self.assertEqual(
                    REMEDIATION.main(
                        [
                            "--url",
                            "http://api/remediation",
                            "--node",
                            "lab-node-01",
                            "--service",
                            "Lab HTTP health",
                            "--state",
                            state,
                            "--state-type",
                            state_type,
                        ]
                    ),
                    0,
                )

    def test_remediation_selects_only_a_predefined_operation(self):
        response = Response({"status": "succeeded"})
        with mock.patch.object(REMEDIATION.urllib.request, "urlopen", return_value=response) as urlopen:
            self.assertEqual(
                REMEDIATION.main(
                    [
                        "--url",
                        "http://api/remediation",
                        "--node",
                        "lab-node-01",
                        "--service",
                        "Configuration compliance",
                        "--state",
                        "CRITICAL",
                        "--state-type",
                        "HARD",
                    ]
                ),
                0,
            )
            payload = json.loads(urlopen.call_args.args[0].data)
            self.assertEqual(payload["operation"], "apply_puppet_baseline")


if __name__ == "__main__":
    unittest.main()
