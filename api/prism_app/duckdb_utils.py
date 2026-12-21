import os

import duckdb
from prism_app.allowed_hosts import PARQUET_ZONES_PREFIXES


def _sql_literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def setup_duckdb_connection():
    """Set up a DuckDB connection with necessary extensions and S3 credentials.

    The vector-store credentials are scoped to the allowed zones prefixes, so a
    read anywhere else on S3 never carries them.
    """
    con = duckdb.connect()
    con.install_extension("spatial")
    con.load_extension("spatial")
    con.install_extension("httpfs")
    con.load_extension("httpfs")

    key_id = os.environ["VECTOR_STORE_ACCESS_KEY_ID"]
    secret = os.environ["VECTOR_STORE_SECRET_ACCESS_KEY"]
    region = os.environ["VECTOR_STORE_DEFAULT_REGION"]
    for index, prefix in enumerate(PARQUET_ZONES_PREFIXES):
        con.sql(f"""
                CREATE SECRET vector_store_{index} (
                    TYPE S3,
                    KEY_ID {_sql_literal(key_id)},
                    SECRET {_sql_literal(secret)},
                    REGION {_sql_literal(region)},
                    SCOPE {_sql_literal(prefix)}
                );
            """)

    return con
