#!/usr/bin/env python3
import time


deadline = time.monotonic() + 45
value = 1
while time.monotonic() < deadline:
    value = (value * 1103515245 + 12345) % 2147483648
