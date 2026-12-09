.PHONY: rebuild fetch build dev check test clean

RAW := $(shell ls -t data/raw/*.xml 2>/dev/null | head -1)

fetch:
	node scripts/fetch-register.mjs data/raw/ODP_latest.xml

rebuild:
	@test -n "$(RAW)" || { echo "No register snapshot in data/raw/. Run: make fetch"; exit 1; }
	node scripts/build-bank.mjs "$(RAW)" && node scripts/validate-bank.mjs
	@echo "Question bank rebuilt from $(RAW)."
	@echo "Commit src/data/question-bank.json and data/provenance.json to ship it."

check:
	node scripts/validate-bank.mjs

build:
	npm run build

dev:
	npm run dev

test:
	npm test

clean:
	rm -rf dist
