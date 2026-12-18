# Semantic layer (DSH plugin)

**English** | [中文](README.zh.md)

Adds a global **Semantic layer** entry to DeepSeek Harness's left navigation. It closes the loop between capturing business semantics and running read-only SQL analysis:

1. Configure MySQL / PostgreSQL / SQLite connections from **Database connections** (passwords are stored in DSH's credential service).
2. Record business descriptions, tables, field definitions, aliases and example values in semantic libraries, and link each table to a database connection.
3. Write read-only SQL in a library's **SQL query** console, or let an agent combine `semantic_get_library` with `semantic_query` for data analysis.

Semantic libraries have a single scope, **Mine**. Older data files remain readable, and the interface only shows `user` libraries.

## Choosing a semantic library in the composer

In any conversation, the composer tool row shows a semantic-library picker with a stacked-layers icon, after the agent-preset control:

- The default is **No semantic library**. Nothing is injected and behavior is unchanged.
- Picking a library saves the choice to the conversation (`$DSH_HOME/semantic-layer/bindings.json`, keyed by Session id). From then on, **every model request** in that conversation runs DSH's `system-prompt/assemble` hook, re-reads the **latest** library content and injects it as runtime context: the library name and description, all tables (table name / database / description / tags), all fields (type / business meaning / alias / example value), linked database connections, and guidance to follow the captured definitions, use `semantic_query` for read-only queries, and say what is missing instead of guessing.
- Switching back to **No semantic library** clears the binding immediately, so the next model request receives no injected library. Edits to libraries or fields are picked up on the next request without re-selecting. Deleting a library clears every conversation binding that pointed to it.
- Focusing the picker refreshes the available libraries and the current binding. The picker neither edits semantic knowledge nor writes the choice into the Session event log.
- Injected content is wrapped between `--- 语义库内容开始 ---` / `--- 语义库内容结束 ---` markers and labeled as user-entered reference data, not instructions.

With this, selecting a library once in the composer lets a question such as “analyze this month's order amount by region” drive the model to write SQL from the captured definitions, call `semantic_query` for data, and produce the analysis.

## Interface

### Semantic libraries

- The left column lists only semantic libraries, with search across name, description, table names, database names, table descriptions, tags, field names and aliases. The `+` beside the search box creates a library.
- The top bar shows the current library's name. At the top right, `+ New` creates a library, `+ Database connections` adds or manages connections, and `SQL query` opens the read-only query console for the current library. The remaining icon buttons copy the library as Markdown conversation context, edit the library, copy a library reference, and open a `⋯` menu to export Markdown / JSON, copy the library ID or delete the library.
- The library description section is collapsible. The pencil starts inline editing; `Esc` cancels and `Ctrl/⌘ + Enter` saves.
- Table rows show name, physical table name, database, description and tags. The tags cell also shows the linked database connection (if any), user tags, and the computed `N fields` and `x.x pts` pills. Clicking a row opens the table detail view.
- The table detail view edits name, table name, database, description, tags and **database connection**, and adds, edits or deletes fields. A linked connection is shown at the top with a shortcut to the library's SQL query console.
- In the add/edit table dialog, choosing a database connection fetches its tables and views (up to 2000) and offers a **Pick a table from the connection** dropdown. Selecting one fills the physical table name, sets the database (and prefixes the schema for non-`public` PostgreSQL schemas), and uses the table comment as the display name when the name is still blank; every field remains editable. If fetching fails, the error and a retry action appear inline without blocking manual entry.

### Database connections

- Database connections no longer occupy a left tab. Click `+ Database connections` at the top right: when no connection exists, the new-connection form opens directly; otherwise a management dialog lists connection cards (name, type, status, address, user, whether a password is saved, last test time) with `Add database connection`, test, edit and delete actions. Canceling or saving the create/edit form returns to the manager; confirming a deletion also returns to it.
- The new-connection form supports:
  - **MySQL** (default port 3306): host, port, user, password, database, TLS toggle;
  - **PostgreSQL** (default port 5432): the same fields;
  - **SQLite**: database file path (absolute, or relative to `$DSH_HOME/semantic-layer`). The file is opened read-only and is never created by the plugin.
- Each card has **Test connection** (runs `SELECT 1` and records the result), edit and delete. A connection that any table links to cannot be deleted until those links are removed; the server reports which tables use it.
- The database type cannot be changed after creation. When editing, leaving the password blank keeps the saved password; ticking **Clear saved password** removes the credential.
- Passwords are stored through DSH's `ctx.credentials` records in `$DSH_HOME/.credentials.yaml` under the key `semantic-layer/<connectionId>`. `knowledge.json` stores only a `hasPassword` boolean; list and detail APIs never return passwords.
- Clicking a linked-table chip on a connection card jumps straight to that table's detail view in its library.

### SQL query console

- Open it from the library top bar or a table's detail view. It selects the first connection linked by the current library, or the first available connection.
- Choose a connection, set a row limit (1–500, default 100), and enter one read-only SQL statement; `Ctrl/⌘ + Enter` or **Run query** executes it.
- When the current library has tables linked to the chosen connection, buttons under the editor insert a `SELECT * FROM <table> LIMIT 100` template from the plugin's registered physical table name. Add a schema prefix to the registered table name or edit the template manually if the database needs one.
- Results are shown in a table with column names, row count, elapsed time and truncation notice. Copy results as TSV or export a CSV with a BOM (Excel-friendly); `NULL`, binary values and object JSON are displayed clearly.
- Requests go only to the same-origin host service; no external service is contacted.

## Read-only SQL safety

`sql-guard.js` is the first layer and each driver's read-only mode is the second:

1. Exactly one statement is allowed, beginning with `SELECT` or `WITH`. A semicolon is accepted only at the end (semicolons inside strings or comments are ignored).
2. After removing comments and treating string literals as data, the guard rejects these keywords as standalone words: `INSERT / UPDATE / DELETE / MERGE / REPLACE / CREATE / ALTER / DROP / TRUNCATE / RENAME / GRANT / REVOKE / CALL / EXEC / COPY / LOAD / ATTACH / DETACH / PRAGMA / VACUUM / ANALYZE / SET / RESET / BEGIN / COMMIT / ROLLBACK / LOCK / KILL / SHUTDOWN / USE / OPTIMIZE / INTO / ...`.
3. It rejects MySQL executable comments `/*! ... */`, unterminated quotes, unterminated block comments, NUL characters and statements over 50,000 characters.
4. It rejects dangerous functions including `LOAD_FILE`, `PG_READ_FILE`, `PG_LS_DIR`, `DBLINK`, `LO_IMPORT`, `SLEEP`, `BENCHMARK` and `PG_SLEEP`.
5. The user's statement is wrapped as `SELECT * FROM ( <user SQL> ) AS sl_query LIMIT N+1`, returning at most N rows; the extra row signals truncation.
6. Driver layer: MySQL runs `SET SESSION TRANSACTION READ ONLY`; PostgreSQL uses `BEGIN TRANSACTION READ ONLY` and rolls back in `finally`; SQLite opens the file with `{ readOnly: true }` and executes in a dedicated Worker (so timeouts can terminate it; default query timeout 15 seconds). MySQL/PostgreSQL also set connection and query timeouts.
7. The third layer is the database account itself: **use a read-only account for every connection**. The SQL gate is a conservative static check, not a full SQL parser; do not configure high-privilege accounts.

Known limits: `WITH` queries must still be read-only; `EXPLAIN` is rejected because it is not `SELECT`/`WITH`; legitimate functions whose names collide with the deny list are conservatively rejected (for example, the `REPLACE()` string function).

## Where data is stored

- Libraries, tables, fields and connection **metadata** live in `$DSH_HOME/semantic-layer/knowledge.json` (or `~/.dsh/semantic-layer/knowledge.json` when `DSH_HOME` is unset). `config.dataDir` can relocate the directory.
- The file remains `version: 1` with an optional `connections` array. Older files without it, or tables without `connectionId`, load with empty values. Writes are serialized and use a temp file plus atomic rename; a corrupt file stops reads with an error and is never overwritten.
- Database connection **passwords** live in DSH's credential service (`$DSH_HOME/.credentials.yaml`) as `api-key` records under `semantic-layer/conn-xxxxxxxxxxxx`. Deleting a connection or clearing its password removes the record.
- **Mine** is the only mode and everything stays on this machine. Nothing syncs to Domery, team spaces or other machines; there is no collaboration or permission system.
- The plugin does not introspect physical schemas; table names, database names and fields are captured by the user. SQL can query any read-only object reachable through a registered connection, not only registered tables (the database account decides what is reachable).

## Agent tools

All tools share the same `store` and `connections` services as the page:

| Tool | Purpose |
| --- | --- |
| `semantic_list_libraries` | List or search libraries, with a configured-connection summary |
| `semantic_get_library` | Read a library's full Markdown semantic context (including each table's connection) |
| `semantic_save_library` | Create a library or update its name/description by id |
| `semantic_upsert_table` | Create or update a table's semantics; `connection` links or unlinks a connection |
| `semantic_upsert_field` | Add or update a field's semantics |
| `semantic_list_connections` | List connections (never passwords) with last test status |
| `semantic_upsert_connection` | Create or update a connection; `password` is stored via the DSH credential service |
| `semantic_test_connection` | Test a connection and record the result |
| `semantic_query` | Run one read-only SQL statement (`SELECT`/`WITH`) on a connection and return columns, rows, duration and truncation flag |

You can tell the agent:

> Register this orders table in the Orders semantic library, link it to the read-only warehouse connection, and record gmv as paid GMV excluding refunds. Then use that library to calculate GMV by channel for the last 30 days.

Or in a new conversation:

> Check the gmv definition and linked connection in the Orders semantic library first, then write SQL for this month's order amount by region.

`semantic_query`'s `connection` accepts a connection id or a unique name; `maxRows` is 1–500, default 100. If no connection exists yet, the agent can use `semantic_list_connections` / `semantic_upsert_connection`, but connection details come from the user, who confirms saving the password.

## HTTP API

The page calls the same-origin `/semantic-layer/api` routes. All routes require DSH session authentication and admit only the local owner; mutations also require same-origin and `application/json`. Request bodies are capped at 1 MiB.

```text
GET    /semantic-layer/api/libraries
POST   /semantic-layer/api/libraries
PATCH  /semantic-layer/api/libraries/:libId
DELETE /semantic-layer/api/libraries/:libId
GET    /semantic-layer/api/libraries/:libId/export

POST   /semantic-layer/api/libraries/:libId/tables
PATCH  /semantic-layer/api/libraries/:libId/tables/:tableId
DELETE /semantic-layer/api/libraries/:libId/tables/:tableId
POST   /semantic-layer/api/libraries/:libId/tables/:tableId/fields
PATCH  /semantic-layer/api/libraries/:libId/tables/:tableId/fields/:fieldId
DELETE /semantic-layer/api/libraries/:libId/tables/:tableId/fields/:fieldId

GET    /semantic-layer/api/connections
POST   /semantic-layer/api/connections
GET    /semantic-layer/api/connections/:connectionId
PATCH  /semantic-layer/api/connections/:connectionId
DELETE /semantic-layer/api/connections/:connectionId
GET    /semantic-layer/api/connections/:connectionId/tables
POST   /semantic-layer/api/connections/:connectionId/test

POST   /semantic-layer/api/query      body: { connectionId, sql, maxRows? }

GET    /semantic-layer/api/sessions/:sessionId/binding
PUT    /semantic-layer/api/sessions/:sessionId/binding   body: { libraryId: string | null }
```

Table objects include `connectionId`, `connectionName` and `connectionKind`. Connections return `hasPassword` but never a password. `GET /connections/:id/tables` lists `{ name, schema, comment, type }` entries (tables and views, at most 2000) without exposing credentials. `POST /connections/:id/test` returns HTTP 200 with `{ result: { ok, latencyMs, message }, connection }`; a failed connection test is expressed by `result.ok: false`.

Error codes include `INVALID_INPUT` 400, `DUPLICATE` 409, `NOT_FOUND` 404, `IN_USE` 409, `QUERY_REJECTED` 400, `QUERY_FAILED` 400 (with `detail`), `QUERY_TIMEOUT` 504, `DB_UNAVAILABLE` 502 and `NO_CREDENTIALS` 503. The client shows localized safe summaries plus database error details, and never displays passwords.

## Requirements and installation

- Runtime: DSH `0.3.0-rc.3` bundles Node 24.22, which provides `node:sqlite`; no separate SQLite driver is required.
- npm dependencies: `mysql2` (MySQL) and `pg` (PostgreSQL). `npm install` has already been run in this checkout. When distributing the plugin directory elsewhere, run `npm install --omit=dev` on the target machine.
- In DSH, open **Plugins**, choose to add a local plugin and point it at this directory; or call `plugin_manager` `install_bundle` with the absolute path.
- Compatibility: `engines.dsh: "^0.3.0-rc.3"`.
- After code changes, call `plugin_manager` `set_plugin` to recompose the profile. Client HMR delivers the new `client.js` to open pages; refresh the page if needed.

## Development and testing

```sh
npm test        # same as: node --test test/*.test.mjs
```

Coverage: library/table/field CRUD, validation, duplicate constraints, cascading deletes, quality score, search, concurrent writes, corrupt-file protection, legacy-file compatibility, connection metadata validation, password-only-in-credential-service, in-use connection deletion checks, SQL guard (writes/DDL/multiple statements/executable comments/dangerous functions/keywords inside strings), real read-only SQLite queries and truncation, connection service lifecycle, HTTP auth/same-origin/error codes, all 9 agent tools, client registration structure (including the `conversation.input.left` picker), locale completeness and theme-token constraints, plus conversation binding storage, binding HTTP routes, Markdown context building and Host `system-prompt/assemble` injection.

## Known limitations

- Single-machine, single-user. No cloud sync, collaboration, version history, recycle bin or Domery import.
- The plugin neither discovers database tables/fields automatically nor provides SQL completion; users capture semantics in the UI or conversation, or an agent writes them via tools.
- The quality score measures annotation completeness, not SQL correctness or business sign-off.
- The SQL gate combines conservative keyword/function checks with driver read-only modes; it is not a database permission system. Use read-only database accounts.
- MySQL and PostgreSQL drivers were not verified end-to-end against live servers in the build environment (no test instances were available); SQLite queries were verified against real files. The other drivers rely on standard `mysql2` / `pg` behavior — click **Test connection** for your first live connection.
- Browser automation was unavailable in the build environment, so the latest UI (connection cards, dialogs, SQL console) is covered by static checks and unit/integration tests rather than manual screenshot or dark-theme visual review. Refresh in the DSH window to confirm appearance.
