"""Structured logging: one JSON object per line.

Log metadata only (sizes, counts, timings, outcomes). Never pass CV text, job
text, model output or keys to a logger.
"""

import json
import logging
import re
import time
import traceback
from datetime import datetime, timezone

from .request_context import request_id

# the only values passed through `extra` that are written out
FIELDS = (
    "requestId",
    "code",
    "status",
    "model",
    "prompt_tokens",
    "completion_tokens",
    "total_tokens",
    "latency_ms",
    "guard_latency_ms",
    "model_latency_ms",
    "cv_chars",
    "job_chars",
    "reply_chars",
    "guard_score",
    "outcome",
    "log_level",
    "config",
)


# starts the message of startup.ConfigurationError
CONFIG_ERROR = "Configuration error: "


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        message = record.getMessage()
        # uvicorn logs a failed startup as a whole traceback; keep the one line
        # that says what to fix
        if message.startswith("Traceback") and CONFIG_ERROR in message:
            message = message[message.index(CONFIG_ERROR) :].strip()
        entry = {
            "timestamp": datetime.fromtimestamp(record.created, timezone.utc).isoformat(
                timespec="milliseconds"
            ),
            "level": record.levelname,
            "logger": record.name,
            "message": message,
        }
        entry.update(
            (name, record.__dict__[name]) for name in FIELDS if name in record.__dict__
        )
        # the exception type and frames only: its message can quote the CV
        if record.exc_info and record.exc_info[0]:
            entry["exception"] = record.exc_info[0].__name__
            entry["traceback"] = "".join(traceback.format_tb(record.exc_info[2]))
        return json.dumps(entry, default=str)


_make_record = logging.getLogRecordFactory()


def _record_with_request_id(*args, **kwargs):
    """Stamped when the record is made, so any handler, at any time, sees it.

    So never pass `requestId` in `extra`: logging refuses to overwrite it.
    """
    record = _make_record(*args, **kwargs)
    current = request_id.get()
    if current is not None:
        record.requestId = current
    return record


logging.setLogRecordFactory(_record_with_request_id)

_handler = logging.StreamHandler()
_handler.setFormatter(JsonFormatter())


# an uploaded CV's id gives access to its text, so it is kept out of access lines
_CV_ID = re.compile(r"(/api/v1/cv/)[^?\s]+")


def _hide_cv_id(record: logging.LogRecord) -> bool:
    # uvicorn's access arguments: client, method, path, HTTP version, status
    if isinstance(record.args, tuple) and len(record.args) == 5:
        client, method, path, *rest = record.args
        record.args = (client, method, _CV_ID.sub(r"\1***", str(path)), *rest)
    return True


def configure_logging(level: str) -> None:
    """Set up this package's logger and give uvicorn's lines the same format.

    The level is set on this package only. At DEBUG the provider libraries log
    request bodies, which hold the CV, so the root logger is left alone.
    """
    package = logging.getLogger(__package__)
    package.addHandler(_handler)  # a handler already there is not added twice
    package.setLevel(level)

    logging.getLogger("uvicorn.access").addFilter(_hide_cv_id)

    # uvicorn sets up its handlers before it imports the app
    for name in ("uvicorn", "uvicorn.access"):
        for handler in logging.getLogger(name).handlers:
            handler.setFormatter(JsonFormatter())


def elapsed_ms(start: float) -> int:
    """Milliseconds since `start`, a time.perf_counter() value."""
    return round((time.perf_counter() - start) * 1000)
