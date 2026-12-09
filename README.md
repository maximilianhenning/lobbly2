# Lobbly — decode the Brussels bubble

A browser-based multiple-choice quiz game. You see the **abbreviated name of a real Brussels
lobby organisation** — CEFIC, ETUC, A.I.S.E., FERMA, ESWET, T&E — plus its self-declared lobby
budget band and country of registration, and you pick its correct **full name** out of four
options. Three lives, represented by three EU-flag stars; a third wrong answer ends the run.

Every organisation, budget band, country and category in the game comes from the
**EU Transparency Register** (run jointly by the European Parliament, the Council and the
European Commission), and every reveal panel links to the organisation's actual register entry,
so every answer can be verified in one click. No invented organisations, ever: the three wrong
options are procedurally generated fakes, checked against all real registered names before
shipping.

## Play

**Play now: <https://maximilianhenning.github.io/lobbly/>**

- `npm install && npm run dev` — local dev server
- `make build` — static production build into `dist/` (deployable anywhere; also served from
  this repository's GitHub Pages)
- Keyboard: press **1–4** to answer, **Enter** for the next acronym
- Modes: **Classic** (untimed) and **Deadline** (10 seconds per question)
- UI languages: English, Français, Deutsch, Español (organisation names stay verbatim in their
  register language — half the joke)
- Your best score, longest streak, per-tier accuracy and decoded acronyms are stored locally
  in your browser (localStorage). No tracking, no backend.

## How the tiers work

Difficulty is computed from the register's own declared costs, not hand-picked:

- **Tier 1 — The Big Spenders**: declared costs ≥ €1,000,000
- **Tier 2 — The Professionals**: declared costs ≥ €100,000 and < €1,000,000
- **Tier 3 — The Deep Registry**: declared costs < €100,000

A run starts in Tier 1 and ramps up: after every 5 correct answers the tier mix shifts toward
the next tier. Because tiering is computed from the snapshot, famous names can land anywhere —
in the June 2025 snapshot, EFPIA's declared EU-lobbying costs fell in the €10,000–€24,999 band,
which is exactly the sort of thing this game exists to surface. All figures are **self-declared
by registrants**; only larger registrants declare exact amounts, below that the register uses
bands. Nothing here is audited.

**Cost guardrail:** since 2021, non-commercial registrants (universities, public broadcasters,
research institutes, NGOs) declare their **whole annual organisation budget** rather than lobby
costs, which produces register entries like a public broadcaster at €877,000,000. The pipeline
therefore excludes organisations declaring more than **€20,000,000** — implausible as
interest-representation costs — from the question bank (see `data/provenance.json`,
`costCapNote`).

## Data pipeline

The question bank is built offline from a **dated snapshot** of the register (open data XML
export), never fetched at runtime:

```
make fetch       # download the latest register export (~100 MB) to data/raw/ODP_latest.xml
make rebuild     # parse snapshot → filter eligible acronym entries → compute tiers
                 # → generate deterministic distractors → emit question bank + provenance
make check       # validation gate; refuses to ship on any violation
make test        # unit + pipeline tests (determinism, collision checks, game rules)
```

Pipeline steps (`scripts/build-bank.mjs`):

1. **Ingest** the ODP XML export: acronym, full legal name, register ID, country,
   registration category, declared costs (band or exact amount), fields of interest, goals,
   financial year, website.
2. **Eligibility filter**: only organisations whose registered acronym has a distinct expansion
   (excludes plain personal/company names and self-naming entries without a long form).
3. **Tier assignment**: computed from declared costs as above.
4. **Distractor generation**: deterministic given the seed. Fake names are assembled from
   EU-nomenclature patterns ("European … Federation", "Conseil Européen de l'Industrie …")
   and sector vocabulary. Every fake is checked against the complete real-name list
   (exact, substring and edit-distance fuzzy match) and must differ from the correct answer by
   at least two content words. A question that can't get three clean distractors is dropped.
5. **Emit** `src/data/question-bank.json` (bundled with the app) and `data/provenance.json`
   (machine-readable manifest: register ID, register URL, snapshot date, budget band, country,
   category for every question).

`scripts/validate-bank.mjs` refuses to ship if any question lacks a register ID/URL, if any
distractor collides with a real registered name, if options are duplicated, or if the provenance
manifest does not cover 100% of questions.

**Snapshot discipline**: the shipped bank was built from the ODP export of
**22 June 2025** (15,018 registrants). The snapshot date is shown in the game footer. Register
entries change, are corrected, or are removed — run `make fetch && make rebuild` to rebuild
with a fresh snapshot without code changes.

## Register entry links

Each question links to the organisation's official register entry:
`https://transparency-register.europa.eu/search-register-or-update/organisation-detail_en?id=<register ID>`.
`lobbyfacts.eu` (the NGO-run mirror maintained by Corporate Europe Observatory and LobbyControl)
is a useful secondary cross-check.

## Repository layout

```
scripts/build-bank.mjs      offline pipeline: snapshot → question bank + provenance
scripts/fetch-register.mjs downloads the latest ODP XML export (needs network)
scripts/validate-bank.mjs   validation gate
scripts/lib/odp.mjs         ODP XML parser
src/                        vanilla TypeScript UI (Vite, no framework)
src/data/question-bank.json generated question bank (committed)
data/provenance.json        generated provenance manifest (committed)
data/real-names.json        generated real-name index used for collision checks (committed)
data/raw/                   register snapshots (NOT committed — ~95 MB each)
tests/                      unit + pipeline tests
```

## License

MIT.
