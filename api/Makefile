SHELL := /bin/bash

GIT_SHA ?= $(shell git rev-parse HEAD 2>/dev/null || echo unknown)
GIT_BRANCH ?= $(shell git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
export GIT_SHA GIT_BRANCH

build:
	docker compose -f docker-compose.yml -f docker-compose.test.yml build --no-cache
	docker compose -f docker-compose.yml -f docker-compose.test.yml pull --ignore-buildable

api:
	docker compose -f docker-compose.yml -f docker-compose.develop.yml up

deploy:
	docker network create traefik_default || true
	source set_envs.sh && docker compose build && docker compose -f docker-compose.yml -f docker-compose.deploy.yml up -d --scale export_map_worker=2
	-source set_envs.sh && ./scripts/health_check.sh

# Same EC2 as prod, separate compose project, local PostGIS, one worker.
# Does not select the prod project. See api/README.md (Staging).
deploy-staging:
	./scripts/deploy_staging.sh

health:
	source set_envs.sh && ./scripts/health_check.sh

logs:
	source set_envs.sh && docker compose -f docker-compose.yml -f docker-compose.deploy.yml logs --tail=500 -f --timestamps

logs-staging:
	source set_envs.sh && source scripts/staging_env.sh && staging_apply_overrides && docker compose logs --tail=500 -f --timestamps

# Temporary: remove once allowed_hosts.py is confirmed complete (added with the security hardening)
# Count refused hosts, grouped by kind, from the running containers (since the last deploy) and
# the cron worker logs (all runs kept in the file). Each process logs a host once, so a count is
# the number of processes or cron runs that refused it, not the number of requests.
# stats-host and stats-private-ip are data servers; alert-worker is an alert skipped for its
# link or its data source; the other kinds are frontends.
.PHONY: untrusted-hosts
untrusted-hosts:
	@source set_envs.sh && set -o pipefail && \
	{ docker compose -f docker-compose.yml -f docker-compose.deploy.yml logs --no-color api export_map_worker 2>&1 \
	|| { echo "Could not read the container logs. Try: make logs" >&2; exit 1; }; \
	cat alert_worker.log scheduled_public_maps_cron.log 2>/dev/null || true; } \
	| sed -nE 's/.*untrusted host refused: (kind=[a-z-]+ host=[^ ]+).*/\1/p' \
	| sort | uniq -c | sort -k2,2 -k1,1rn

api-lint:
	poetry run black --check .
	poetry run isort --check .

api-typecheck:
	docker compose run --no-deps api bash -c "mypy ."

# Starts api and testdb only. The frontend service is behind the "frontend" profile:
# only the xfail report test uses it. Start it with
# `docker compose -f docker-compose.yml -f docker-compose.test.yml --profile frontend up -d`.
test-services:
	docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --remove-orphans api

# Use exec (not run) so commands share the long-running api container's network — one-off
# `docker compose run api` containers often cannot reach testdb by hostname.
# testdb readiness is enforced by docker-compose.test.yml (depends_on + healthcheck); no wait-for-it needed.
# GitHub sets CI=true on the runner. Pytest runs inside the api container, which
# does not inherit that variable, so pass it through when present.
ifneq ($(CI),)
API_TEST_EXEC_ENV := -e CI
endif

api-test: test-services
	docker compose -f docker-compose.yml -f docker-compose.test.yml exec -T api bash -c "cd / && poetry run alembic -c /alembic.ini upgrade head"
	docker compose -f docker-compose.yml -f docker-compose.test.yml exec -T $(API_TEST_EXEC_ENV) api bash -c "cd / && PYTHONPATH=. poetry run pytest -s prism_app/tests -v --tb=long"
# --profile frontend: also stop the frontend if it was started by hand.
	docker compose -f docker-compose.yml -f docker-compose.test.yml --profile frontend down

DEV_COMPOSE=docker compose -f docker-compose.yml -f docker-compose.develop.yml

db-migrate:
	$(DEV_COMPOSE) exec -T api bash -c "cd / && poetry run alembic -c /alembic.ini upgrade head"

# Downgrades the dev database by one revision
db-downgrade:
	$(DEV_COMPOSE) exec -T api bash -c "cd / && poetry run alembic -c /alembic.ini downgrade -1"

db-seed: db-migrate
	$(DEV_COMPOSE) exec -T api bash -c "poetry run python /scripts/seed_alerts_db.py"

# Verify all worker entrypoints import in the slim worker image (CI parity).
worker-import-smoke:
	docker compose -f docker-compose.yml build export_map_worker
	docker compose -f docker-compose.yml run --rm --no-deps export_map_worker \
	  python -m prism_app.ci.worker_import_smoke

# Enqueue map_export_jobs from active map_export_schedules (requires `make api` running).
schedule-cron:
	$(DEV_COMPOSE) exec -T api poetry run python -m prism_app.workers.scheduled_public_maps.cron

schedule-cron-dry-run:
	$(DEV_COMPOSE) exec -T api poetry run python -m prism_app.workers.scheduled_public_maps.cron --dry-run

api-add-users:
	docker compose -f docker-compose.yml -f docker-compose.develop.yml run api bash -c "python scripts/add_users.py"

BACKEND_COVERAGE=poetry run pytest --cov=. --cov-fail-under=50 --cov-report term-missing
api-coverage:
	docker compose run --no-deps api ${BACKEND_COVERAGE}

# AA flood + storm + threshold emails → Ethereal (Playwright in api image). PRISM_E2E_* optional on host.
api-alert-email-e2e:
	./scripts/alert_email_ethereal_e2e_docker.sh

# AA test email via Ethereal (develop ``db`` on Docker network + Playwright map capture).
# Usage: make send-test-email EMAIL=you@example.com [WORKER=aa-flood|aa-storm]
WORKER ?= aa-flood
EMAIL ?= you@example.com
send-test-email:
	PRISM_ALERTS_USE_ETHEREAL=true $(DEV_COMPOSE) run --rm \
	  -e PRISM_ALERTS_USE_ETHEREAL \
	  export_map_worker \
	  python -m prism_app.workers.alert_runner $(WORKER) --test-email='$(EMAIL)'

# Scheduled map export notification via Ethereal (sample job; no DB). Preview URL on stdout.
# Usage: make send-schedule-export-test-email EMAIL=you@example.com [JOB_ID=<uuid>]
JOB_ID ?=
send-schedule-export-test-email:
	PRISM_ALERTS_USE_ETHEREAL=true $(DEV_COMPOSE) run --rm \
	  -e PRISM_ALERTS_USE_ETHEREAL \
	  export_map_worker \
	  python -m prism_app.workers.schedule_export_email_runner --test-email='$(EMAIL)' \
	  $(if $(JOB_ID),--job-id=$(JOB_ID),)

# Run tests for all components.
test:
	$(MAKE) api-lint
	$(MAKE) api-test
	$(MAKE) api-coverage

bash:
	docker compose -f docker-compose.yml -f docker-compose.develop.yml run api bash

# [Dummy dependency to force a make command to always run.]
FORCE:

# Notes on docker errors
# If you are getting "permission denied" errors while shutting/restarting the API, you can try using the following command:
# sudo aa-remove-unknown
