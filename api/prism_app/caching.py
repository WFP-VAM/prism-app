"""Methods to cache remote files."""

import hashlib
import json
import logging
import os
import re
from datetime import datetime
from typing import Any, Optional

import rasterio  # type: ignore
import requests
from fastapi import HTTPException
from prism_app.outbound import (
    DownloadTooLargeError,
    UnsafeURLError,
    safe_download,
    validate_outbound_url,
)
from prism_app.timer import timed

from .models import FilePath, GeoJSON

logger = logging.getLogger(__name__)

CACHE_DIRECTORY = os.getenv("CACHE_DIRECTORY", "/cache/")
MAX_TIME_DIFF = int(os.getenv("MAX_TIME_DIFF", 30))  # minutes


def get_kobo_path(form_id: str) -> str:
    """Creates kobo path and file name. Form id is encoded to avoid traversal directory attacks."""
    file_name: str = "{}.json".format(form_id.encode("utf-8").hex())
    return os.path.join(CACHE_DIRECTORY, file_name)


def cache_kobo_form(
    form_id: str, form_responses: dict[str, Any], form_labels: dict[str, Any]
) -> None:
    """Saves kobo form data and metadata in the cache directory"""
    file_path = get_kobo_path(form_id)
    logger.debug(f"Caching form {form_id}")

    form_dict = {
        "labels": form_labels,
        "responses": form_responses,
    }

    with open(file_path, "w") as file:
        json.dump(form_dict, file)


def get_kobo_form_cached(form_id: str) -> Optional[dict[str, Any]]:
    """Checks if the kobo form is cached."""
    file_path = get_kobo_path(form_id)

    if os.path.isfile(file_path) is False:
        return None

    created_timestamp: float = os.path.getctime(file_path)
    created_datetime: datetime = datetime.fromtimestamp(created_timestamp)

    minutes_diff = (
        (datetime.now() - created_datetime).total_seconds()
    ) / 60  # minutes.

    if minutes_diff > MAX_TIME_DIFF:
        return None

    logger.debug(f"Using cached form {form_id}")
    # Get data from cache.
    with open(file_path, "r") as file:
        form_data = json.load(file)

    return form_data


@timed
def cache_file(url: str, prefix: str, extension: str = "cache") -> FilePath:
    """Locally cache files fetched from a caller-supplied url.

    The url is checked by prism_app.outbound (host allow-list, public addresses
    only, redirects re-checked, TLS verified, size cap) before any cache lookup
    or network access.
    """
    url = str(url)
    try:
        validate_outbound_url(url)
    except UnsafeURLError as e:
        raise HTTPException(status_code=400, detail=str(e))

    cache_filepath = _get_cached_filepath(
        prefix=prefix,
        cache_lookup=url,
        extension=extension,
    )
    # If the file exists, return path.
    if is_file_valid(cache_filepath):
        return cache_filepath

    # If the file does not exist, download and return path.
    try:
        safe_download(url, cache_filepath)
    except UnsafeURLError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except DownloadTooLargeError:
        raise HTTPException(
            status_code=413, detail="The file you requested is too large."
        )
    except requests.RequestException as e:
        logger.error(e)
        raise HTTPException(
            status_code=500, detail=f"The file you requested is not available - {url}"
        )

    logger.info("Caching file for {}.".format(url))
    return cache_filepath


@timed
def cache_geojson(
    geojson: GeoJSON, prefix: str, cache_key: str | None = None
) -> FilePath:
    """
    Locally cache geojson for future use.

    Args:
        geojson (GeoJSON): The GeoJSON object to be cached.
        prefix (str): A prefix to be used in the cache file's name.
        cache_key (str | None, optional): A unique key to identify the cache entry.
            If provided, it will be used to generate the cache file path.
            If not provided, the JSON string of the geojson will be used instead.

    Returns:
        FilePath: The path to the cached GeoJSON file.
    """
    json_string = json.dumps(geojson)

    # If cache_key is provided, use it to generate the cache file path.
    # Otherwise, use the JSON string of the geojson.
    cache_filepath = _get_cached_filepath(
        prefix=prefix,
        cache_lookup=json_string if not cache_key else cache_key,
        hash_lookup=cache_key is not None,
        extension="json",
    )

    with open(cache_filepath, "w") as f:
        f.write(json_string)

    logger.info("Caching geojson in file.")
    return cache_filepath


def get_json_file(cached_filepath: FilePath) -> GeoJSON:
    """Return geojson object as python dictionary."""
    with open(cached_filepath, "rb") as f:
        return json.load(f)


def _safe_filename(value: str, max_length: int = 120) -> str:
    """Convert a string into a safe filename by replacing unsafe characters and limiting length.

    Args:
        value (str): The string to convert to a safe filename
        max_length (int): Maximum length of the filename (excluding extension). Defaults to 200.

    Returns:
        str: A safe filename that preserves uniqueness while staying within length limits
    """
    # Get hash to ensure uniqueness
    hashed = _hash_value(value)

    # Convert to safe characters
    safe = re.sub(r"[^a-zA-Z0-9_-]", "_", value)

    if len(safe) <= max_length:
        return safe

    truncated = safe[: max_length - len(hashed)]
    return f"{truncated}_{hashed}"


def _get_cached_filepath(
    prefix: str,
    cache_lookup: str | Any,
    hash_lookup: bool = False,
    extension: str = "cache",
) -> FilePath:
    """
    Return the filepath where a cached response would live for the given inputs.

    Args:
        prefix (str): A prefix to be used in the cache file's name.
        cache_lookup (str | Any): The value used to identify the cache entry.
            If hash_lookup is True, this will be hashed to create the filename.
            If hash_lookup is False, this will be used directly in the filename.
        hash_lookup (bool): Whether to hash the cache_lookup value. Defaults to False.
        extension (str): The file extension for the cached file. Defaults to "cache".

    Returns:
        FilePath: The path where the cached file should be stored.
    """
    if not cache_lookup:
        raise ValueError("cache_lookup must be provided to get_cached_filepath.")

    safe_prefix = _safe_filename(prefix, max_length=30)
    safe_extension = _safe_filename(extension)
    lookup_value = _hash_value(str(cache_lookup)) if hash_lookup else str(cache_lookup)
    safe_lookup = _safe_filename(lookup_value)

    filename = f"{safe_prefix}_{safe_lookup}.{safe_extension}"
    logger.debug("Cached filepath: " + os.path.join(CACHE_DIRECTORY, filename))
    return FilePath(os.path.join(CACHE_DIRECTORY, filename))


def get_cache_by_key(
    prefix: str, cache_key: str, cache_timeout: int = float("inf")
) -> FilePath:
    cache_filepath = _get_cached_filepath(prefix=prefix, cache_lookup=cache_key)
    if is_file_valid(cache_filepath):
        cache_age = get_cache_age(cache_filepath)
        if cache_age < cache_timeout:
            logger.debug("Returning cached GeoJSON data.")
            return get_json_file(cache_filepath)
        else:
            logger.debug("Cached file is expired.")
            return None
    else:
        logger.debug("Cached file does not exist.")
        return None


def _hash_value(value: str) -> str:
    """Hash value to help identify what cached file to use."""
    return hashlib.md5(value.encode("utf-8")).hexdigest()[:9]


def is_file_valid(filepath) -> bool:
    """Test if a file exists and is valid. For .tif, also try to read it."""
    if os.path.isfile(filepath):
        # if the file is a geotiff, confirm that we can open it.
        is_tif = ".tif" in filepath
        if is_tif:
            try:
                rasterio.open(filepath)
                return True
            except rasterio.errors.RasterioError:
                return False
        return True

    return False


def get_cache_age(filepath: FilePath) -> float:
    """Get the age of a cached file in seconds."""
    return (
        datetime.now() - datetime.fromtimestamp(os.path.getctime(filepath))
    ).total_seconds()
