# rdf-schema-editor

A visual ERD-style editor for RDF Schema (`owl:Class`, `owl:ObjectProperty`/`owl:DatatypeProperty`,
`rdfs:domain`/`rdfs:range`) and SHACL shapes (`sh:NodeShape`/`sh:PropertyShape`), backed directly by a
GraphDB repository — the diagram reads and writes the graph, there is no separate "export" step.

See `spec/setup/plan.md` for the full implementation plan, architecture decisions, and story breakdown.

## How it's organized

- **`app/`** — the web application (SvelteKit + Svelte 5 + TypeScript), built as static files and served by
  nginx — no Node at runtime. This is the primary user-facing piece; see below for running it.
- **`backend/`** — a standalone Go service that talks to GraphDB on the app's behalf (SPARQL gateway, user
  sessions, annotations, share links, Backstage sync — see `spec/report/plan.md`). See `backend/README.md`.
- **`spec/`** — design notes, architecture decisions, and the sprint/story plan.

## Running a local GraphDB instance (Docker)

The app needs a SPARQL 1.1 endpoint to talk to. This project uses its **own** dedicated GraphDB
container and repository — independent of any other project's GraphDB instance (e.g. `semantic-crm`'s
`graphcrm` repository), per the ADR in `spec/setup/plan.md`.

1. **Start GraphDB in a container**, persisting its data to a named volume. Port `7201` (not GraphDB's
   default `7200`) is used on the host so this can run alongside another GraphDB instance:

   ```sh
   docker run -d \
     --name rdf-schema-editor-graphdb \
     -p 7201:7200 \
     -v rdf-schema-editor-graphdb-data:/opt/graphdb/home \
     ontotext/graphdb:10.7.0
   ```

   Give it a few seconds to start, then open the Workbench at [http://localhost:7201](http://localhost:7201).

2. **Create the repository.** In the Workbench, go to *Setup → Repositories → Create new repository*,
   choose *GraphDB Repository*, and set the repository ID to `rdfschema` — this must match the path in
   `SPARQL_ENDPOINT_URL` (`.../repositories/rdfschema`). Accept the defaults (a plain repository, **not**
   SHACL-enabled — see the ADR table for why) and create it.

   Equivalently, from the command line:

   ```sh
   curl -X POST http://localhost:7201/rest/repositories \
     -F "config=@app/scripts/rdfschema-repo-config.ttl;type=text/turtle"
   ```

3. **Verify** by running a query in the Workbench's *SPARQL* tab, e.g. `SELECT * WHERE { ?s ?p ?o } LIMIT 10`.

To stop/start the container later: `docker stop rdf-schema-editor-graphdb` /
`docker start rdf-schema-editor-graphdb`. The volume keeps your data across restarts;
`docker rm -v rdf-schema-editor-graphdb` removes both the container and its data.

## Running the backend

The app no longer talks to GraphDB directly — `backend/`, a standalone Go service, is the sole thing
that does, and the app forwards its SPARQL query/update calls there over HTTP. **Start it before the
app** (the app's `/api/sparql*` routes will fail with a 502 "Backend unreachable" error otherwise).

Requires Go 1.25+ (`go version` to check).

1. **Configure it.** Copy the example env file and point it at the GraphDB repository set up above:

   ```sh
   cd backend
   cp .env.example .env
   ```

   ```
   GRAPHDB_ENDPOINT_URL=http://localhost:7201/repositories/rdfschema
   GRAPHDB_USER=
   GRAPHDB_PASSWORD=
   PORT=8090
   AUTH_JWT_SECRET=
   ```

   Leave `GRAPHDB_USER`/`GRAPHDB_PASSWORD` blank for an unauthenticated repository (the default from
   the Docker setup above); `PORT` is optional and defaults to `8090`. `AUTH_JWT_SECRET` is
   **required** — the backend refuses to start without it (the data routes need a signed bearer JWT,
   see "Tokens" below and `backend/README.md`'s "Authentication" section). Generate one with
   `openssl rand -base64 64` — it must be at least 64 bytes (HS512), otherwise the backend refuses to start.

2. **Run it:**

   ```sh
   go run ./cmd/server
   ```

   Verify it started: `curl http://localhost:8090/health` → `{"status":"ok"}`.

   Alternatively, build and run a standalone binary: `go build -o backend-server ./cmd/server &&
   ./backend-server`. Or via Docker Compose from the repo root: `docker compose up --build backend`
   (needs the root `.env` from "Running the whole stack" below, because compose validates the whole file; reads the same `backend/.env`; no database service of its own — GraphDB is the only store).

3. **Run its tests** (optional): `go test ./...` from `backend/`.

See `backend/README.md` for more detail.

## Running the whole stack (Docker Compose)

`docker-compose.yml` runs the Go backend and the frontend (nginx serving the static build). GraphDB is not part
of it — run it separately as described above. Only the frontend is published; the **backend has no host
port** and is reachable only on the compose network, which is what makes the model sound: nginx adds the
service token and forwards the user's cookie, so a client that could reach the backend directly could skip both.

1. `cp backend/.env.example backend/.env` and fill it in (see "Running the backend" and "Tokens" below). Inside
   a container `localhost` is the container itself, so point `GRAPHDB_ENDPOINT_URL` at the host's GraphDB with
   e.g. `http://host.docker.internal:7201/repositories/rdfschema`.
2. `cp .env.example .env` and set `BACKEND_AUTH_TOKEN` to a service token signed with the backend's
   `AUTH_JWT_SECRET` (see "Tokens"). `.env` is git-ignored; compose refuses to start without the token.
3. `docker compose up --build`, then open `http://localhost:8080` (`FRONTEND_PORT` in `.env` changes the port).

Checks: `curl http://localhost:8080/api/config` returns JSON; `curl http://localhost:8090/health` from the host
must fail (connection refused); opening `http://localhost:8080/reports/<id>` directly loads the report.
For development without nginx use `bun run dev` (next section).

**Security headers.** nginx sets a Content-Security-Policy (`script-src 'self'` plus the hash of SvelteKit's inline
bootstrap script, computed at image build time; `style-src` allows inline styles for the canvas libraries;
no `unsafe-eval`), `X-Content-Type-Options`, `Referrer-Policy`, and `X-Frame-Options`/`frame-ancestors`. HSTS is
off by default; set `ENABLE_HSTS=true` on the `frontend` service **only** when TLS is terminated in front of it.
If something is blocked, the browser console names the violated directive.

## Deploying under a sub-path

Behind a corporate gateway the app often lives at `<host>/path/` and the backend at `<host>/<prefix>/api`. Two
**build-time** settings (not secrets, baked into the bundle — one image serves exactly one path) cover this:

| Variable | Meaning | Example |
|---|---|---|
| `APP_BASE_PATH` | the SPA is served at `<host><APP_BASE_PATH>/` (SvelteKit `paths.base`) | `/path` |
| `API_PREFIX` | the browser calls the backend at `<host><API_PREFIX>/api/...` | `/prefix` |

Both are optional and independent; empty means today's `/` and `/api`. They must start with `/`, have no trailing
`/`, and contain only letters, digits and `. _ ~ -` per segment — anything else fails the build with a message.

- **Dev / local build:** set them in `app/.env` (see `app/.env.example`); `bun run dev` then serves under
  `<APP_BASE_PATH>/` and proxies `<API_PREFIX>/api` to the backend.
- **Docker:** set them in the root `.env`; `docker-compose.yml` passes them as build args, so run
  `docker compose build frontend` after changing them. `app/.env` is excluded from the image build.
- **Gateway contract:** the gateway strips both prefixes before traffic reaches the container, so nginx and the Go
  backend need no change: `<APP_BASE_PATH>/...` → nginx `/...` (SPA fallback included) and `<API_PREFIX>/api/...` →
  nginx `/api/...`. The user's `Oglala` cookie must be sent on `<API_PREFIX>/api` requests (its `Path` must cover it).

Example (`APP_BASE_PATH=/path`, `API_PREFIX=/prefix`): the app is `https://host/path/workbench`, it calls
`https://host/prefix/api/me`, which the gateway forwards to `http://frontend:8080/api/me`.

In code, build URLs only with `apiUrl()` / `appUrl()` / `absoluteAppUrl()` from `app/src/lib/utils/urls.ts`;
`urls-guard.spec.ts` fails on a bare `/api/...` literal or an absolute `href="/…"` / `goto('/…')`.

## Running the app in dev mode

The app lives in `app/` and expects the backend above running.

1. **Install dependencies** (the project uses [bun](https://bun.sh) only: `bun.lock` is the single lockfile, so do not use `npm`/`pnpm`/`yarn`. SvelteKit 3 also needs Node >= 22.17 on the machine that runs the build tools):

   ```sh
   cd app
   bun install
   ```

2. **Configure the dev proxy.** `bun run dev` has no nginx in front of it, so the Vite dev server proxies
   `/api/*` to the Go backend (stripping the `/api` prefix) and adds the service token itself. Copy the
   example env file and fill in the token (the old `SPARQL_*` vars live in `backend/.env` now — see above):

   ```sh
   cp .env.example .env
   ```

   ```
   DEV_BACKEND_URL=http://localhost:8090
   DEV_BACKEND_AUTH_TOKEN=<service token, see "Tokens" below>
   ```

   Both are read by `vite.config.ts` only and never reach the client bundle. If unset, they fall back to
   `BACKEND_URL` / `BACKEND_AUTH_TOKEN`.

3. **Start the dev server:**

   ```sh
   bun run dev
   # or: bun run dev -- --open   (also opens a browser tab)
   ```

   The app is served by Vite, typically at `http://localhost:5173`, with `/api` proxied to the backend. Log in with
   **Login with user role** on the "Sign in required" screen (needs `DEV_LOGIN_ENABLED=true` in `backend/.env`).

### Tokens

Two different tokens are involved. Only the first one is ever pasted into a file; the second is created for you.

| | Service token | User token |
|---|---|---|
| **Says** | "this request comes from our own frontend" | "this is user *X*" |
| **Needed by** | the data routes: `/sparql`, `/sparql/update`, `/sources/*`, `/validation/report`, `/shared-queries`, `/annotations`, `/glossary*` | `/sparql*`, `/validation/report`, `/shared-queries`, `/annotations` — each also needs a signed-in user (401 "Sign in required" otherwise). `/sources/*` does not (the sync worker and `importctl` have no user) |
| **Signed with** | `AUTH_JWT_SECRET` (`backend/.env`) | `USER_JWT_SECRET` (`backend/.env`) |
| **Sent as** | `Authorization: Bearer …` header | HttpOnly cookie `Oglala` |
| **In production** | nginx adds it to every `/api/` request | issued by the corporate SSO |
| **In dev** | the Vite proxy adds it from `app/.env` | the "Login with user role" button creates it |

Both tokens are **HS512** (the corporate SSO issues the `Oglala` cookie as HS512); HS256 tokens are
rejected with a `401`, and both secrets must be at least 64 bytes.

> **Upgrading from an HS256 build:** every previously minted service token stops working. After deploying,
> re-mint `BACKEND_AUTH_TOKEN` (root `.env`), `DEV_BACKEND_AUTH_TOKEN` (`app/.env`) and `IMPORTCTL_AUTH_TOKEN`
> with `go run ./cmd/cli mint-token`, and make sure `AUTH_JWT_SECRET` / `USER_JWT_SECRET` are ≥ 64 bytes.

While signed out the app shows a "Sign in required" screen instead of the workbench.

`/config`, `/me` and the dev login/logout routes need **no** service token — the login button works before
any token is configured.

**Dev setup, step by step**

1. In `backend/.env`:

   ```
   AUTH_JWT_SECRET=<openssl rand -base64 64>
   USER_JWT_SECRET=<a different openssl rand -base64 64>
   DEV_LOGIN_ENABLED=true     # shows the "Login with user role" button on the sign-in screen; refused when APP_ENV=production
   COOKIE_SECURE=false        # plain http on localhost
   ```

   Restart `go run ./cmd/server` after any change.

2. Mint the service token (same `AUTH_JWT_SECRET`) and put it in `app/.env` as `DEV_BACKEND_AUTH_TOKEN`:

   ```sh
   cd backend
   AUTH_JWT_SECRET=<value from backend/.env> go run ./cmd/cli mint-token --sub frontend-app
   ```

   It is valid for one year by default (`--ttl` changes that). Re-mint it if you change `AUTH_JWT_SECRET`.

3. Start `bun run dev` (restart it after editing `app/.env`), open `http://localhost:5173` and click
   **Login with user role** on the "Sign in required" screen. You never create or paste a user token: the backend signs one and sets the
   cookie. **Logout** in the hamburger menu clears it.

**Checking it**

- `http://localhost:5173/api/config` → JSON with `"devLoginEnabled": true` (no token needed). `false` means
  `DEV_LOGIN_ENABLED` is not set in the backend that is actually running.
- `http://localhost:5173/api/me` → `{"user":null}` before login, your user after.
- Data requests (loading the canvas) failing with 401 → `DEV_BACKEND_AUTH_TOKEN` is missing, expired or signed
  with a different `AUTH_JWT_SECRET`.

Other useful scripts (run from `app/`):

```sh
bun run build     # production build
bun run preview   # preview the production build
bun run check     # type-check with svelte-check
bun run test      # run unit tests (vitest)
```

## Enabling ServiceNow tickets

Validation issues can get a real ServiceNow ticket (an `incident`), created by hand or in bulk after a dry run, and
kept in step by a background sync and *Sync now* on the Issues page. It is **off** unless the backend has
`SERVICENOW_BASE_URL` (https); a set but incomplete configuration refuses startup. Configure it in `backend/.env`
(every variable is commented in `backend/.env.example`) plus an optional JSON file, `SERVICENOW_CONFIG_FILE`, for the
state map, close code and routing. Recommended activation order: deploy with the URL empty, point it at a test
instance, create single tickets, try a bulk dry run, then let the worker run; `SERVICENOW_SYNC_ENABLED=false`
pauses the worker and automatic pushes. The browser never sees the instance URL or credentials. Details:
`backend/README.md` ("Enabling ServiceNow") and the in-app "Validation Issues" page. The live check against a real
instance is a human runbook (`spec/service-now-ticket/`, STORY-405).

## Enabling Translation

The Vocabulary page's **Translate** and **Translate scheme** actions get a machine-translated suggestion for a
concept's preferred label and definition in a language it is missing, so a multi-language vocabulary does not
have to be typed by hand in every language. It is **off** unless the backend has `TRANSLATION_PROVIDER` set; a
set but incomplete configuration (missing the matching API key) refuses startup, and `GET /config` reports
`translation: {enabled: false}` so the app grays the actions out with a tooltip instead of guessing.

Three concrete providers, chosen by `TRANSLATION_PROVIDER`:

| Provider | Needs | Notes |
|---|---|---|
| `deepl` | `TRANSLATION_DEEPL_API_KEY` | dedicated machine-translation API; `TRANSLATION_DEEPL_BASE_URL` defaults to the free-tier endpoint — point it at `https://api.deepl.com` for a paid plan |
| `llm` | `TRANSLATION_LLM_API_KEY` | the Claude/Anthropic Messages API; `TRANSLATION_LLM_MODEL` defaults to a small/cheap model suitable for short-text batch translation |
| `compat` | `TRANSLATION_COMPAT_API_KEY`, `TRANSLATION_COMPAT_BASE_URL`, `TRANSLATION_COMPAT_MODEL` (all required, no default) | generic provider for any service speaking the OpenAI Chat Completions wire format — OpenAI, OpenRouter, Groq, Together, Azure OpenAI, or a self-hosted vLLM/Ollama/LM Studio server, among others. Optional `TRANSLATION_COMPAT_MAX_TOKENS` pins the response's `max_tokens`; unset, it defaults to a batch-scaled formula (`1024 + 256 * item count`) — pin it when running against a self-hosted/enterprise gateway (vLLM, llama.cpp server, etc.) that rejects the request or truncates the response without it |

Configure it in `backend/.env` (every variable is commented in `backend/.env.example`); `TRANSLATION_BULK_CAP`
(default 200) bounds how many fields one "Translate scheme" pass can send in a single call. The browser never
calls a provider or sees a key — it only reads `GET /config`'s `translation.enabled` flag. Every accepted
suggestion is written with provenance (field, language, provider, timestamp) that is cleared the moment a
human edits that value again. Details: `backend/README.md`'s "Enabling Translation" and the in-app
Documentation panel's "Vocabulary" page.

**Configuring and testing it, step by step**

1. Leave `TRANSLATION_PROVIDER` unset and start the backend (`go run ./cmd/server`, from `backend/`). Confirm
   `GET /config` (`http://localhost:5173/api/config` under `bun run dev`) reports `"translation":{"enabled":false}`,
   and that **Translate**/**Translate scheme** on the Vocabulary page are visible but disabled.
2. Run the automated tests, which exercise all three providers against fake HTTP servers and need no real API
   key: `go test ./...` from `backend/` (`internal/translation/deepl`, `internal/translation/llm`,
   `internal/translation/compat`) and `bun run test` from `app/` (`services/translation.spec.ts`,
   `services/translate-concept.spec.ts`, `services/bulk-translate.spec.ts`).
3. Set `TRANSLATION_PROVIDER=deepl` (or `llm`) and the matching API key in `backend/.env`, restart the backend,
   and confirm `GET /config` now reports `"translation":{"enabled":true}` and the two actions are enabled.
4. **Pointing `compat` at a local/self-hosted model** (vLLM, llama.cpp server, text-generation-webui, LM Studio,
   or any other OpenAI-Chat-Completions-compatible gateway): set `TRANSLATION_PROVIDER=compat`,
   `TRANSLATION_COMPAT_API_KEY` (any non-empty value if your gateway doesn't check it),
   `TRANSLATION_COMPAT_BASE_URL` to the gateway's `/v1`-style base (must be `https://` — put a local `http://`
   server behind your own TLS-terminating proxy), and `TRANSLATION_COMPAT_MODEL` to the model id your gateway
   expects. Leave `TRANSLATION_COMPAT_MAX_TOKENS` unset first — the backend then sizes `max_tokens` to the batch
   automatically — and only set it to a specific positive integer if your gateway still rejects requests or
   truncates responses (some self-hosted servers default `max_tokens` very low or require it to fit a known
   context window). Restart the backend and confirm `GET /config` reports `"translation":{"enabled":true}`.
5. For a full check against the real DeepL/Claude/compat APIs — translating an actual concept, accepting a
   suggestion, bulk-translating a scheme — follow the human runbook `spec/auto-translate-voc/RUNBOOK.md`
   (STORY-677), which also covers switching providers and the disabled state above.

## AI-assisted concept definitions

Next to a concept's **Definition** field on the Vocabulary page, an assist icon opens a popup where you type
free-text instructions ("what the definition should be or what to change") and get three alternative
definitions back, grounded in the concept's own preferred label, scope note, disambiguation, examples,
broader/related concepts and the owning scheme's stated purpose and boundaries. Apply one into the open form
(it never writes to GraphDB directly), regenerate with the same or edited instructions, or cancel. It only
appears when editing an existing concept, since resolving that context needs a saved concept's IRI — same
gating as the Translate button. An accepted alternative is saved with the same kind of provenance mark
Translate already records (field, language, provider, timestamp), cleared the moment a human edits the field
again.

It has **no environment variable of its own** — like Graph Assistant, it piggybacks entirely on
`TRANSLATION_PROVIDER` above: enabled whenever that's `llm` or `compat`, and unavailable when it's unset or
`deepl` (DeepL has no chat/completion API to compose free text with). `GET /config` reports it as
`conceptWriter: {enabled}`, which the app reads to gray the icon out with an explanatory tooltip when it's
off. For the live check against a real `llm`/`compat` gateway, see `spec/ai-writer/RUNBOOK.md`.

## AI-assisted competency questions

On the Questions page, **Suggest questions** (next to the Question field) takes a pasted use-case or
capability description plus whichever classes, properties and vocabulary concepts you've already checked in
the elements picker, and returns three alternative plain-language questions grounded in them. **Draft the
query** (next to the SPARQL field, once at least one element is checked and the query source is "Own
SPARQL") returns one drafted SPARQL candidate built from the question's text, its expected-result shape and
the real IRIs of the checked elements — never a guessed IRI — and flags any IRI in the result that isn't
one of those as a non-blocking warning. Both actions only fill the open form; nothing is written to GraphDB,
and no query is ever run automatically, until you review, optionally edit, and click the form's own Save.
A saved question or query that still carries its AI-assist mark shows an "AI-assisted, unreviewed" badge on
the Questions table, its report and the Overview dashboard's Questions tile, until a human edits and re-saves
that field.

It has **no environment variable of its own** — same piggyback on `TRANSLATION_PROVIDER` as the concept
writer above: enabled whenever that's `llm` or `compat`, unavailable when it's unset or `deepl`. `GET /config`
reports it as `questionWriter: {enabled}`, which the app reads to show both actions disabled with an
explanatory tooltip when it's off. For the live check against a real `llm`/`compat` gateway, see
`spec/competency-question-assistant/RUNBOOK.md`.

## App version

The version shown at the bottom of the Settings menu is `version` in `app/package.json`, followed by
`git describe` in brackets, baked into the bundle at build time (`__APP_VERSION__` in `vite.config.ts`, read
through `lib/utils/app-version.ts`):

| Build | Shows |
|---|---|
| clean, exactly on tag `v1.0.9` | `1.0.9` |
| 3 commits after the tag | `1.0.9 (v1.0.9-3-ga1b2c3d)` |
| uncommitted changes | `… -dirty` appended inside the brackets |

Release: bump `version` in `app/package.json`, merge, then tag the merge commit `v<version>` and push the
tag. The Docker build has no `.git`, so pass the value in:
`APP_GIT_DESCRIBE=$(git describe --tags --always --dirty --match 'v*') docker compose up --build`
(unset = version only).

## SKOS vocabulary: import, export, glossary

The Vocabulary page imports and exports standard SKOS (Turtle, CSV), merges duplicate concepts and keeps collections and scheme metadata. `/review/glossary` and `/review/scheme?scheme=<id>` are read-only pages for signed-in readers (the second prints). Other tools pull the vocabulary from the backend's read-only `/glossary/*` routes with the service token, or with `go run ./cmd/cli glossary export`; see `backend/README.md`'s "Glossary API". In-app: Documentation, "SKOS: Import, Export and API". The checks only a person with a running app and GraphDB can do are in `spec/skos-support/RUNBOOK.md`.

## Practitioner guide

`docs/ontology-pipeline-practitioner-guide.md` is the governance sheet and the six stage guides of the ontology
pipeline in one file, with a printable checklist at the end. It is generated from the in-app documentation
(Documentation panel, "Ontology Pipeline"): after editing one of those sections, run `bun run docs:guide` in `app/`
and commit the result. `bun run test` fails while the file is out of date.

## Syncing from Backstage

The backend can pull entities from a [Backstage](https://backstage.io) software catalog and mint them
as individuals in GraphDB, mapped to whichever local class you've tagged with the matching
`backstageKind` — see `spec/report/plan.md` (Sprint 2/3) for the full design. Requires the backend and
app already running per the sections above.

1. **Configure the Backstage source**, in `backend/.env`:

   ```
   BACKSTAGE_BASE_URL=https://your-backstage-instance/api/catalog
   BACKSTAGE_TOKEN=                # leave blank if your instance doesn't require auth
   BACKSTAGE_SYNC_INTERVAL=1h      # how often the background worker runs a real sync (optional, default 1h)
   ```

   Restart `go run ./cmd/server` after changing `.env`.

2. **Mint a bearer token for `importctl`** — every backend route but `/health` requires one (see
   `backend/README.md`'s "Authentication" section):

   ```sh
   cd backend
   export IMPORTCTL_AUTH_TOKEN=$(AUTH_JWT_SECRET=<same value as backend/.env> go run ./cmd/cli mint-token --sub importctl)
   ```

3. **See what Backstage has that you haven't mapped locally yet** — either open the app's hamburger
   menu → **Missing concepts** panel, or from the command line:

   ```sh
   go run ./cmd/cli discover backstage
   ```

4. **Map at least one kind to a local class.** In the Missing Concepts panel, use "Create class now"
   against one of the listed kinds (e.g. `Component`) — or, on an existing class, set its
   `backstageKind` field (in the entity edit form) to match a kind by hand.

5. **Dry-run the sync** to preview what it would do, without writing anything to GraphDB:

   ```sh
   go run ./cmd/cli sync backstage
   ```

6. **Run it for real:**

   ```sh
   go run ./cmd/cli sync backstage --apply
   ```

   (Equivalently: `curl -X POST "http://localhost:8090/sources/backstage/sync?dryRun=false" -H "Authorization: Bearer $IMPORTCTL_AUTH_TOKEN"`.)
   A background worker also re-runs this automatically every `BACKSTAGE_SYNC_INTERVAL` — the CLI/route
   above is for on-demand runs, not a replacement for it.

7. **Check the app.** Switch the canvas to **Instances** view mode — synced individuals show a small
   `⇄ backstage` badge and have their edit (pencil) button disabled, since a sync overwrites manual
   edits on the next run. An individual that disappears from Backstage in a later sync is soft-flagged
   stale (`⚠` badge) rather than deleted — see `spec/report/story-009-staleness-handling.md`.

See `backend/README.md`'s "CLI (`importctl`)" section for the full command reference (`--backend-url`,
error/exit-code behavior, etc.).

### Testing the `represents` link (Component/API → an existing core concept)

Beyond minting a bare individual per Backstage entity, a synced `backstage:Component`/`backstage:API`
individual can also be linked to an existing "real" concept individual you already modeled by hand
(e.g. `core:Application`, `core:Schnittstelle`) — via one `represents` object property, resolved from a
fixed Backstage annotation, `metadata.annotations["enterprise.catalog.iri"]`. Its value must be the
**exact IRI** of the target individual — this is a direct reference, not an identifier lookup, so the
target individual's IRI needs to be predictable and stable before you can annotate anything in
Backstage with it. Setting this up end-to-end:

1. **Give the target class a Concept Namespace**, so its individuals mint under a predictable base IRI
   instead of whichever namespace happens to be active in the canvas. Open the class's edit form (e.g.
   `core:Application`) and set **Concept namespace** to the base IRI you want its individuals' IRIs
   prefixed with, e.g. `https://ld.pageagent.com/application/`. This is stored as
   `<classIri> rse:namespace <baseIri>` and is inherited by subclasses that don't declare their own
   (STORY-099/100).

2. **Create the target individual with an explicit Identifier.** Node menu → **Manage Instances** →
   add a new member, and fill in the **Identifier** field (e.g. `871944`) rather than leaving it blank.
   With a Concept Namespace declared (step 1), the individual mints as
   `<conceptNamespaceBaseIri>#<identifier>` — e.g. `https://ld.pageagent.com/application#871944` — not
   under the namespace selected in the dropdown above it. (An identifier-less, label-derived member
   still mints under the selected namespace as before — the Concept Namespace override only applies
   to this explicit-identifier path.) Copy this IRI (open the individual's "View triples") — Backstage
   needs it verbatim in the next step.

3. **Configure the `represents` predicate once, in the app.** Hamburger menu → **Settings** →
   **Represents predicate** → pick (or first create, via a normal relation edge) the
   `owl:ObjectProperty` you want `represents` links written with. Draw a relation edge using that same
   predicate from `backstage:Component` to `core:Schnittstelle`'s class, and from `backstage:API` to
   `core:Application`'s class — each class's own SHACL shape needs an `sh:property`/`sh:class` entry
   for this predicate, one per (shadow class, target class) pair, or the link resolves to a
   "no shape entry for `<predicate>`" failure at sync time (see step 5).

4. **Annotate the Backstage entity.** On the Component/API entity in Backstage
   (`catalog-info.yaml`'s `metadata.annotations`), set:

   ```yaml
   metadata:
     annotations:
       enterprise.catalog.iri: "https://ld.pageagent.com/application#871944"
   ```

   using the exact IRI copied in step 2.

5. **Dry-run the sync and inspect the full JSON** — `importctl`'s table view (`go run ./cmd/cli sync
   backstage`) only shows proposed individual counts, not per-entity link failures. To see whether the
   `represents` link actually resolved (bad/missing IRI, missing shape entry, or a target-type
   mismatch all fail silently in the table view), call the route directly and check
   `representsFailures`:

   ```sh
   curl -s -X POST "http://localhost:8090/sources/backstage/sync?dryRun=true" \
     -H "Authorization: Bearer $IMPORTCTL_AUTH_TOKEN" | jq .
   ```

   An empty/absent `representsFailures` array means every annotated entity's link resolved cleanly.

6. **Apply the sync** (`go run ./cmd/cli sync backstage --apply`), then check the app: the synced
   `backstage:Component`/`backstage:API` individual should show a relation edge (using the predicate
   from step 3) pointing at the `core:Application`/`core:Schnittstelle` individual from step 2.

## Backstage Relations

| Source Entity | Forward Relation Type | Inverse Relation Type | Target Entity |
| --- | --- | --- | --- |
| User | memberOf | hasMember | Group |
| Group or User | ownerOf | ownedBy | Component |
| Group or User | ownerOf | ownedBy | System |
| Group or User | ownerOf | ownedBy | Domain |
| Group or User | ownerOf | ownedBy | API |
| Group or User | ownerOf | ownedBy | Resource |
| Group or User | ownerOf | ownedBy | Template |
| Domain | hasSystem | partOf (or childOf) | System |
| System | hasComponent | partOf | Component |
| System | hasApi | partOf | API |
| Component | dependsOn | dependencyOf | Component |
| Component | dependsOn | dependencyOf | Resource |
| Component | providesApi | apiProvidedBy | API |
| Component | consumesApi | apiConsumedBy | API |
| Resource | dependencyOf | dependsOn | Component |
| Location | contains | managedByLocation | Any Entity |