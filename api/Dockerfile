# syntax=docker/dockerfile:1.4
FROM ghcr.io/osgeo/gdal:ubuntu-full-3.13.1
# gdal 3.13.1 uses ubuntu 26.04 and python 3.14

# we use poetry to install our dependencies in a venv separate from
# the docker image system python environment

ENV PYTHONPATH=/

ENV POETRY_VERSION=2.3.3
# install poetry in this location
ENV POETRY_HOME="/opt/poetry"

# do not ask any interactive question
ENV POETRY_NO_INTERACTION=1
# set the cache location so we can mount docker buildx cache on it
ENV POETRY_CACHE_DIR=/root/.cache

# it seems impossible to set ENV in docker images to the output of a command
# (see https://github.com/moby/moby/issues/29110)
# so we cannot know where poetry puts its venv, unless we force it inside the source
ENV POETRY_VIRTUALENVS_IN_PROJECT=true

# PATH:
# /.venv/bin is where poetry installs our packages (because of IN_PROJECT above)
# $POETRY_HOME/bin is where poetry itself is
ENV PATH="/.venv/bin:$POETRY_HOME/bin:$PATH"

# Changing this value re-runs the apt upgrade below and every later layer.
# CI passes the ISO week so cached images pick up security updates weekly.
# The API workflow also runs on a Monday schedule so that refresh happens
# even when nobody pushes under api/.
ARG APT_REFRESH=
# Ubuntu 26.04 GDAL base image does not ship curl; install it before Poetry bootstrap.
# Apply security updates here too (e.g. GnuPG CVE-2025-68973, libtiff CVE-2025-9900).
# The upgrade downloads ~100 MB and is slow, so it runs before poetry.lock is copied:
# a dependency change then does not repeat it.
RUN --mount=type=cache,target=/var/cache/apt \
    echo "apt refresh: ${APT_REFRESH}" && \
    DEBIAN_FRONTEND=noninteractive apt-get update --fix-missing && \
    DEBIAN_FRONTEND=noninteractive apt-get -y upgrade && \
    DEBIAN_FRONTEND=noninteractive apt-get --no-install-recommends install -y python3-pip libpq-dev curl python3-dev build-essential && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# copy pyproject so that black and isort use the right config
COPY pyproject.toml /

COPY poetry.lock /

RUN --mount=type=cache,target=/root/.cache \
    curl -fsSL https://install.python-poetry.org | python3 - && poetry --version

RUN --mount=type=cache,target=/root/.cache \
    poetry install

# Upgrade pip + tooling (CVE-2026-13346 pip, CVE-2026-24049 wheel, CVE-2026-23949 jaraco.context via setuptools vendor refresh)
RUN poetry run pip install --upgrade 'pip>=26.2' 'setuptools>=84.1.0' 'wheel>=0.46.2' 'jaraco.context>=6.1.0' 'msgpack>=1.2.4'

# pip still vendors msgpack 1.1.2 / lists setuptools 70.3.0 in bom.cdx.json (Trivy).
COPY docker/patch_pip_vendor_cves.py /tmp/patch_pip_vendor_cves.py
RUN poetry run python /tmp/patch_pip_vendor_cves.py && rm -f /tmp/patch_pip_vendor_cves.py

# Drop build-only headers (linux-libc-dev) now that poetry install is done; remove
# GStreamer "bad" codecs not required for headless map export. Security updates were
# applied in the first apt layer.
# Must run before Playwright: autoremove after install-deps strips Chromium runtime libraries.
# The apt lists are gone by now, and without them apt-get fails on names that are not
# installed (the GStreamer packages may be absent), so purge only what dpkg has installed.
RUN pkgs="$(dpkg-query -W -f='${db:Status-Status} ${Package}\n' \
      build-essential python3-dev linux-libc-dev libpq-dev \
      gstreamer1.0-plugins-bad libgstreamer-plugins-bad1.0-0 2>/dev/null \
      | awk '$1 == "installed" {print $2}')" && \
    echo "purging:" $pkgs && \
    DEBIAN_FRONTEND=noninteractive apt-get purge -y $pkgs && \
    rm -f /usr/bin/pebble && \
    DEBIAN_FRONTEND=noninteractive apt-get autoremove -y && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# we must run the playwright install command without mounting the cache, as it seems
# that installed binaries end up being removed from the image if the cache is used
RUN poetry run playwright install chromium

# playwright installs a lot of apt packages to support its browser
RUN --mount=type=cache,target=/root/.cache \
    --mount=type=cache,target=/var/lib/apt \
    --mount=type=cache,target=/var/cache/apt \
    DEBIAN_FRONTEND=noninteractive poetry run playwright install-deps chromium

# Verify Chromium launches after install-deps (CI export_maps tests depend on this).
# The GDAL base image sets LD_PRELOAD=libtcmalloc_minimal.so.4 for GDAL performance,
# but that system tcmalloc conflicts with Chromium's bundled allocator on this image's
# glibc and crashes headless_shell (SIGILL). Runtime strips LD_PRELOAD for the browser
# subprocess via prism_app.utils.chromium_launch_env; mirror that here for the check.
RUN LD_PRELOAD= poetry run python -c "from playwright.sync_api import sync_playwright; p = sync_playwright().start(); b = p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage']); b.close(); p.stop()"

# keep this copy towards the end to help with caching previous layers
COPY ./prism_app /prism_app
COPY ./alembic.ini /alembic.ini
COPY ./alembic /alembic

WORKDIR /prism_app/

# Set by `make deploy` / `make deploy-staging` from the checkout being built.
ARG GIT_SHA=unknown
ARG GIT_BRANCH=
ENV GIT_SHA=${GIT_SHA}
ENV GIT_BRANCH=${GIT_BRANCH}

EXPOSE 80
