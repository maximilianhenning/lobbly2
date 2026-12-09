# Too Real To Be True — can you spot a fake Brussels lobby organisation?

A browser-based quiz game. You see the **full name of a Brussels lobby
organisation** — and you must decide: **REAL** (registered in the EU
Transparency Register) or **FAKE** (made up for this game). Three lives,
represented by three EU-flag stars; a third wrong answer ends the run.

Brussels lobby names have a very specific texture: "European Federation of…",
"Conseil Européen des…", "The Union of European…", often with a surprising
subject. The comedy of the bubble is that the real names often sound made up —
a real federation for European soap and detergent producers exists — and
plausible-sounding invented names sound perfectly real. This game weaponises
exactly that.

The premise, in one line: *Some of these lobby organisations are registered
with the EU Transparency Register. Some we made up. Can you tell the
difference? (Warning: it's harder than it sounds, and that's the point.)*

## Play

- `npm install && npm run dev` — local dev server
- `make build` — static production build into `dist/` (deployable anywhere, works fully offline; also served from this repository's GitHub Pages)
- Keyboard: press **←** for REAL, **→** for FAKE, **H** to reveal the hint, **Enter** for the next organisation
- Modes: **Deadline** (10 seconds per question) and **Pro** (no hints)
- Hints: one neutral hint per card — the claimed sector and country — reveals for a point cost; disabled entirely in Pro mode
- UI languages: English, Français, Deutsch, Español (organisation names stay verbatim in their original language — half the joke)
- Your best score, longest streak, real-vs-fake accuracy and decoded organisations are stored locally in your browser (localStorage). No tracking, no backend.

## How the game works

Every REAL card links to the organisation's actual register entry, so every
REAL answer is verifiable in one click. Every FAKE card says clearly that it
was made up for the game — and shows 1–2 REAL register entries from the same
sector, because the fake teaches by contrast.

Runs draw **exactly 50/50 real/fake**, seeded and shuffled, with never more
than three of the same kind in a row. Scoring is carried over from the
original game: 100 points per correct answer, +25 per streak step, capped at
+150; hints cost 25 points; three lives; the end screen lists your homework
(every miss, with its proof) and the run seed.

## Register dump schema

The REAL corpus is built offline from a dated **dump of the EU Transparency
Register** — never fetched at runtime. The pipeline auto-detects the delivered
format:

**XML** (the shipped format): the register's open-data export
(`<ListOfIRPublicDetail>` schema, ~95 MB, 15,018 registrants). Download the
latest from
`https://ec.europa.eu/transparencyregister/public/files/ODP/download/XML/latest`
via `make fetch`, or place a dump at `transparency_register_dump.xml`.

**CSV** / **JSON**: the documented alternative schema (see
`data/samples/sample-register-dump.csv` and `.json`). Required columns/keys
(fail loudly if missing): `register_id`, `name`. Optional: `acronym`,
`category`, `country`, `registration_date`, `website`, `goals`,
`fields_of_interest` (separated by `;`), `cost_kind` (`range`|`absolute`),
`cost_min`, `cost_max`, `cost_exact`. Common header spellings
("Identification code", "Original name", "Head Office country", …) are
mapped defensively; unmapped fields are reported. A sample of each format
lives in `data/samples/` — `tests/pipeline.test.mjs` proves all three parse
to the same records.

## Data pipeline

```
make fetch       # download the latest register export (~95 MB) to data/raw/ODP_latest.xml
make rebuild     # ingest dump → filter eligible organisations → generate fakes
                 # → collision-validate → emit question bank + provenance
make check       # validation gate; refuses to ship on any violation
make test        # unit + pipeline + UI smoke tests
```

Pipeline stages (`scripts/build-bank.mjs`):

1. **Ingest** the register dump (XML/CSV/JSON auto-detected): name, register
   ID, country, category, budget band, fields of interest, registration date,
   website. Fails loudly on missing required fields.
2. **REAL corpus**: keep only organisation-style names (associations,
   federations, confederations, platforms, councils, bureaus, NGOs,
   consultancies — in any EU language); exclude person names and generic
   companies without institutional texture; require full reveal data
   (register ID, country, category, budget band); keep declared costs ≤
   €20,000,000 (non-commercial registrants declare whole annual budgets —
   see `costCapNote` in `data/provenance.json`); remove duplicates and
   near-duplicates (same organisation re-registered under variants).
3. **FAKE corpus**: deterministic, seeded generation (`scripts/lib/fakegen.mjs`)
   from a closed, hand-curated vocabulary of sector, craft and actor terms —
   never from mutated real names. Texture families mirror the register
   ("European … Federation", "Union of European …", "Conseil Européen des…",
   German Verband textures, "The … Initiative", "European Bureau for …"),
   mixing mundane subjects (packaging, standards, waterways) with deliberate
   ones (funicular railways, accordion makers, asparagus growers). Subjects
   gain a modifier layer (Alpine, Baltic, Organic, Artisanal, French regional
   suffixes) for corpus depth. Brand names and real people cannot enter by
   construction. The claimed sector and country of a fake mirror the real
   corpus's distributions, so players cannot shortcut by sector or country.
4. **Collision validation**: every fake is checked against the full REAL
   corpus (all 15,018 registered names *and* acronyms) with normalised fuzzy
   matching: exact match after normalisation (case, accents, punctuation,
   legal forms aisbl/ASBL/EEIG/IVZW/… stripped), substring containment ≥ 10
   chars, edit distance ≤ 8% of the longer name, content-word overlap
   (3+ shared words covering ≥75% of the shorter name, or 2 shared covering
   ≥80% — catches changed-one-word mutations). Colliding candidates are
   discarded and regenerated; the check re-runs over the whole shipped
   corpus. If a **later register snapshot** happens to register a name that
   matches a previously shipped fake, the build prints a loud
   **REBUILD FLAG** listing them before regenerating.
5. **Emit** `src/data/question-bank.json` (bundled with the app: 600 REAL +
   600 FAKE questions, exactly 50/50), `data/provenance.json` (manifest
   covering 100% of questions: register ID + URL for reals, fake-manifest
   pointer for fakes), `data/fake-corpus.json` (every generated fake with the
   seed and generation parameters — the auditable corpus), and
   `data/real-names.json` (the real-name index used for collision checks).

`scripts/validate-bank.mjs` **refuses to ship** if: any fake collides with a
real name; any real question lacks a register ID/URL; any question lacks
provenance; the bank is not exactly 50/50; the fake corpus is outside the
1500–3000 target; any fake reveal lacks contrast register entries; ids or
names repeat; or the real corpus fell below the usability floor.

**Snapshot discipline**: the shipped bank was built from the ODP export of
**22 June 2025** (15,018 registrants). The snapshot date is shown in the game
footer. Register entries change — run `make fetch && make rebuild` to rebuild
with a fresh snapshot without code changes; the rebuild is deterministic
(same snapshot + seed → byte-identical output, proven by the test suite).

## Sourcing & disclaimer

Real names come from the EU Transparency Register (self-declared data,
snapshot dated in the footer). Register figures are self-declared by
registrants and have not been independently verified. Fake names are invented
for this game and are **not claimed to exist** — the UI says so in the
footer, in every fake reveal, and never presents a fake as real.

## Repository layout

```
scripts/build-bank.mjs      offline pipeline: dump → real corpus → fakes → bank + manifests
scripts/fetch-register.mjs downloads the latest ODP XML export (needs network)
scripts/validate-bank.mjs  refuse-to-ship validation gate
scripts/lib/odp.mjs        ODP XML parser
scripts/lib/register-io.mjs format detection + defensive field mapping (XML/CSV/JSON)
scripts/lib/sectors.mjs    sector taxonomy + record→sector mapping
scripts/lib/fakegen.mjs    seeded fake-name generator + its closed vocabulary
scripts/lib/text.mjs       normalisation + fuzzy collision rules (shared with the gate)
scripts/lib/rng.mjs        deterministic PRNG helpers
src/                       vanilla TypeScript UI (Vite, no framework)
src/data/question-bank.json generated question bank (committed)
data/provenance.json       generated provenance manifest (committed)
data/fake-corpus.json      generated fake-corpus manifest (committed)
data/real-names.json       generated real-name index for collision checks (committed)
data/samples/              sample dumps in all three supported formats (committed)
data/raw/                  register snapshots (NOT committed — ~95 MB each)
tests/                     engine + pipeline + UI smoke tests
```

## License

MIT.
