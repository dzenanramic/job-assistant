"""Running two independent provider calls at the same time."""

from concurrent.futures import Future, ThreadPoolExecutor
from contextvars import copy_context


def run_both(function, first, second) -> tuple[Future, Future]:
    """Call `function` on both arguments at once and wait for both to finish.

    Returns the futures, so the caller decides in which order to read results and
    errors. Neither call can be cancelled once started, so no thread outlives this.
    Each runs in a copy of the caller's context, so it has the request id.
    """
    with ThreadPoolExecutor(max_workers=2) as pool:
        return tuple(
            pool.submit(copy_context().run, function, argument)
            for argument in (first, second)
        )
