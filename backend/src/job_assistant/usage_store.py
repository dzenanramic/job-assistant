"""How many times each caller used each paid feature this week or month (PAY-001).

A small SQLite file, because an allowance has to survive a restart. It holds
keyed hashes (see services/plans.py), a feature name, the first day of the period and a count: no license
key, IP address or install id, and nothing about a CV or a job.
"""

import sqlite3
from contextlib import closing

from .config import get_billing_settings


def _connect() -> sqlite3.Connection:
    # A connection per operation: requests run in a thread pool. Autocommit, so that
    # reserve() controls its own transaction.
    connection = sqlite3.connect(
        get_billing_settings().usage_db_file, timeout=10, isolation_level=None
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS usage ("
        "subject TEXT, feature TEXT, period TEXT, count INTEGER NOT NULL, "
        "PRIMARY KEY (subject, feature, period))"
    )
    return connection


def _count(connection, subject, feature, period) -> int:
    row = connection.execute(
        "SELECT count FROM usage WHERE subject = ? AND feature = ? AND period = ?",
        (subject, feature, period),
    ).fetchone()
    return row[0] if row else 0


def count(subject: str, feature: str, period: str) -> int:
    with closing(_connect()) as connection:
        return _count(connection, subject, feature, period)


def reserve(
    limits: dict[str, int], feature: str, period: str, oldest: str
) -> str | None:
    """Count one use under every subject, or return the first one at its limit.

    Rows of periods before `oldest` are dropped. All or nothing, and safe with parallel requests: the write lock is taken before
    the counts are read.
    """
    with closing(_connect()) as connection:
        connection.execute("BEGIN IMMEDIATE")
        try:
            for subject, limit in limits.items():
                if _count(connection, subject, feature, period) >= limit:
                    connection.execute("ROLLBACK")
                    return subject
            connection.execute("DELETE FROM usage WHERE period < ?", (oldest,))
            connection.executemany(
                "INSERT INTO usage VALUES (?, ?, ?, 1) "
                "ON CONFLICT DO UPDATE SET count = count + 1",
                [(subject, feature, period) for subject in limits],
            )
            connection.execute("COMMIT")
        except BaseException:
            if connection.in_transaction:
                connection.execute("ROLLBACK")
            raise
    return None


def refund(subjects, feature: str, period: str) -> None:
    with closing(_connect()) as connection:
        connection.executemany(
            "UPDATE usage SET count = count - 1 "
            "WHERE subject = ? AND feature = ? AND period = ? AND count > 0",
            [(subject, feature, period) for subject in subjects],
        )
