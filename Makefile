.PHONY: rebuild fetch build dev check test clean

RAW := $(shell ls -t data/raw/*.xml 2>/dev/null | head -1)
DUMP := $(shell ls -t transparency_register_dump.xml 2>/dev/null | head -1)

fetch:
	node scripts/fetch-register.mjs data/raw/ODP_latest.xml

rebuild:
	@if [ -n "$(RAW)" ]; then \
		node scripts/build-bank.mjs "$(RAW)" && node scripts/validate-bank.mjs; \
	elif [ -n "$(DUMP)" ]; then \
		echo "No snapshot in data/raw/, using $(DUMP)"; \
		node scripts/build-bank.mjs "$(DUMP)" && node scripts/validate-bank.mjs; \
	else \
		echo "No register dump found. Place one at transparency_register_dump.xml or in data/raw/ (see README), or run: make fetch"; exit 1; \
	fi
	@echo "Commit src/data/question-bank.json, data/provenance.json, data/fake-corpus.json and data/real-names.json to ship it."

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
