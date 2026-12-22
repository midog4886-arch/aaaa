"""Small, data-free timing probes for high-traffic read endpoints."""

import logging
import os
from time import perf_counter


class ReadTiming:
    def __init__(self, route: str):
        self.route = route
        self.started = perf_counter()
        self.previous = self.started
        self.steps = {}

    def mark(self, name: str) -> None:
        now = perf_counter()
        self.steps[name] = round((now - self.previous) * 1000)
        self.previous = now

    def finish(self, logger: logging.Logger, **dimensions) -> None:
        total_ms = round((perf_counter() - self.started) * 1000)
        try:
            threshold_ms = max(0, int(os.getenv('SLOW_READ_THRESHOLD_MS', '500')))
        except ValueError:
            threshold_ms = 500
        verbose = os.getenv('READ_TIMING_LOG_ALL', '').lower() in {'1', 'true', 'yes'}
        if total_ms < threshold_ms and not verbose:
            return
        level = logging.WARNING if total_ms >= threshold_ms else logging.INFO
        logger.log(level, 'read_timing route=%s total_ms=%s steps_ms=%s dimensions=%s',
                   self.route, total_ms, self.steps, dimensions)
