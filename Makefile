.PHONY: build up down logs smoke test frontend

build:
	docker compose build

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

smoke:
	docker compose -f docker-compose.test.yml up --abort-on-container-exit --exit-code-from bff

test:
	docker compose run --rm engine pytest /app/tests -v
	docker compose run --rm bff pytest /app/tests -v

frontend:
	docker compose up frontend