# DSH Semantic Layer — AI Data Analysis & Text-to-SQL for DeepSeek Harness

**English** | [Chinese](README.zh.md)

**Your data agent knows SQL. Now let it know your business.**

DSH Semantic Layer is a DeepSeek Harness plugin for natural language data analysis. Store metric definitions, table relationships and business rules locally. Your agent can retrieve them before writing SQL and run read-only queries against SQLite, MySQL, PostgreSQL and other databases.

Does “new user” mean signup or first activation? Define it once. Select the same library in two chats to use that definition for both the weekly total and the breakdown by channel.

[Install plugin](#installation) · [Try Northwind](#try-the-included-northwind-example) · [Database connections](#database-connections) · [Read-only SQL safety](#read-only-sql-safety)

![Warehouse columns, team policy and prior SQL inform one new-user definition: first activation, distinct users, no test accounts. Two chats reuse it for totals and channel analysis.](docs/why.png)

- **Try it without credentials:** the included Northwind example runs offline.
- **Connect your data:** 19 connection options, including SQLite and major cloud warehouses. See the configuration and verification notes below.
- **Local management:** knowledge is stored locally; DSH stores passwords and tokens. Selected definitions, search results and query results may enter the model context.

## Try the included Northwind example

The bundled SQLite database is an unmodified copy of [jpwhite3/northwind-SQLite3 at `4f56e7f`](https://github.com/jpwhite3/northwind-SQLite3/tree/4f56e7f5906dfd23b25244c5bfe8fb5da6402efd), a port of Microsoft's Northwind sample database. Its upstream MIT notice is included in [examples/NORTHWIND-LICENSE.txt](examples/NORTHWIND-LICENSE.txt). This notice is for the bundled database, not a license declaration for the plugin itself.

On first activation, the plugin adds a **Northwind example library** under **Mine**, with its own offline SQLite copy and read-only connection. The bundled sample uses Chinese labels; look for the entry starting with **Northwind**. No account or setup is needed. Four tables (orders, order details, customers and products) illustrate 40 annotated fields, 3 relationships, 18 draft metrics, 11 rules, 4 guides, 10 SQL examples and 5 sample questions.

Select the library in the composer and ask **How much was discounted on order 10344?** Then try **What was freight as a percentage of net product sales in 2023?** The first question requires line-level discounts; the second counts freight once per order. Data ends on October 28, 2023. November and December are missing, not zero. Metrics and examples are teaching drafts, not approved business definitions.

**Check your first answer:** the discount on order 10344 is **560.00**. The first line has no discount. The second is 70 units × 32.00 × 25%. Sum each line’s discount, not the order total multiplied by a single rate.

```sql
SELECT ROUND(SUM(UnitPrice * Quantity * Discount), 2) AS discount_amount
FROM "Order Details"
WHERE OrderID = 10344;
```

The database copy lives at `examples/northwind-v1.db` relative to the plugin's data directory (normally `$DSH_HOME/semantic-layer`). Initialization runs once per data directory. Restarting or upgrading does not reset edits or recreate a deleted example library.

## Try it with your own data

Start with a weekly report you already trust. This growth example counts new users by first activation; it is not a built-in Northwind metric. Substitute your own fields and confirm the date, deduplication and attribution rules with the team that owns the report.

![Create a Growth library and read-only connection, register a user table and fields, define New users in Knowledge, then select the library in chat and compare results with the weekly report.](docs/setup.png)

## Choosing a semantic library in the composer

In any conversation, the composer tool row shows a semantic-library picker with a stacked-layers icon, after the agent-preset control:

- The default is **No semantic library**. Nothing is injected and behavior is unchanged.
- Picking a library saves the choice to the conversation (`$DSH_HOME/semantic-layer/bindings.json`, keyed by Session id). Each prompt assembly reads the latest library and includes a compact index, not the entire export. Library rules, metrics, relationships, tables and connections have separate budgets so wide tables do not crowd out global rules. Only connection names, IDs and types are included, not server addresses, usernames, file paths or field samples. Free text such as descriptions, rules, memory and short notes can still enter the model context; keep it free of sensitive data.
- For a specific question the agent can call `semantic_search`. Local lexical matching ranks candidates by relevance and verification status, expands relevant one-hop joins, and brings back related tables, fields and rules. No embedding service or database access is involved. If results are ambiguous, partial or missing, check `semantic_get_library` for the full definitions and ask for clarification if needed.
- Switching back to **No semantic library** clears the binding immediately, so the next model request receives no injected library. Edits to libraries or fields are picked up on the next request without re-selecting. Deleting a library clears every conversation binding that pointed to it.
- Focusing the picker refreshes the available libraries and the current binding. The picker neither edits semantic knowledge nor writes the choice into the Session event log.
- The library context is delimited and labeled as user-entered reference data, not instructions.

With this, selecting a library once in the composer lets a question such as “analyze this month's order amount by region” drive the model to write SQL from the captured definitions, call `semantic_query` for data, and produce the analysis.

## Interface

### Semantic libraries

- Expand a library to browse **Tables** and **Knowledge**, with **Metrics** first under Knowledge. The library home shows only its description and tables.
- The top bar’s `+ Add` menu adds tables, metrics, analysis rules, analysis examples, business documents and database connections. Use the sidebar `+` to create a semantic library, and the **Knowledge** branch to open its subpages. The `⋯` menu holds library actions and connection management.
- The library description section is collapsible. The pencil starts inline editing; `Esc` cancels and `Ctrl/⌘ + Enter` saves.
- Table rows show name, physical table name, database, description and tags. The tags cell also shows the linked database connection (if any), user tags, and the computed `N fields` and `x.x pts` pills. Clicking a row opens the table detail view.
- Table setup follows three steps: choose a source, annotate the table, and review before saving. Table annotations include time granularity and coverage (incremental, full, or snapshot). Field annotations include AI labels and enum translations. The quality score measures annotation completeness, not correctness.
- A table move carries table-scoped rules and examples. Remove an example's metric links before moving its table. Copying copies the table and field annotations only. Remove or re-scope rules and examples before deleting a referenced table.
- In the add/edit table dialog, choosing a database connection fetches its tables and views (up to 2000) and offers a **Pick a table from the connection** dropdown. Selecting one fills the physical table name, sets the database (and prefixes the schema for non-`public` PostgreSQL schemas), and uses the table comment as the display name when the name is still blank; every field remains editable. If fetching fails, the error and a retry action appear inline without blocking manual entry.

### Metrics and relationships

1. Add tables on the library home. Record the meaning of a row, unique key, business time, partition field, default filter, time zone and usage notes. A field can also have a unit and semantic type, e.g. cents and currency for `amount_cent`.
2. Under **Metrics**, record a name, source table, definition, expression, aliases, filter, time field, unit and aggregation restrictions. A period active-user count might use `COUNT(DISTINCT uid)` with the note “Deduplicate over the period; do not sum DAU.” Metrics start as drafts. Verified means human confirmation, not automated validation. Deprecated metrics are not defaults.
3. Under **Relationships**, choose two distinct tables in this library and a registered column on each. Record source-to-target cardinality (`1:1`, `1:N`, `N:1`, `N:N`), a suggested `LEFT` or `INNER` join, additional conditions and risks. Document extra keys as conditions. Do not directly join across connections.
4. For “How many active users did we have by acquisition channel last week?”, check the deduplication grain, validity filters and channel table uniqueness before querying. Expressions and join advice are references only: they do not execute, rewrite SQL or verify actual cardinality.

Remove metric and relationship references before moving or deleting a table. Copying a table does not copy those assets. Referenced fields are protected from deletion and renaming; checks on free text are conservative identifier matches, not full SQL parsing. Older libraries load with empty defaults for the new properties.

### Knowledge

- Use a table's **Relationships** tab to manage links in either direction and **Related metrics** for its metrics. The `⋯` menu still offers **All relationships**.
- **Analysis examples** capture a business question, approach, reference SQL, caveats and review status. Open an example to read its reference SQL without editing or running it. Existing SQL templates keep their IDs and contents and open as drafts; the old API route and tool name remain compatible.
- **Business documents** accepts pasted text or local UTF-8 text files; binary Office files, PDFs, and images are not imported in this version.
- **Sample questions** lets you save and copy up to five editable questions per library. The `#{suggested text}` notation marks editable parts of a question; it is not evaluated as code.
- The automatic index including guidance is capped at 6,500 characters. Structured search results have a separate 24,000-character budget. Long expressions and constraints are omitted as a whole, marked in `omittedFields`. Full reads and manual exports are not subject to those limits and may include field samples.
- Team collaboration, Knowledge garden, linked assets, bots, and external embedding from the reference platform are not included.

### Database connections

- **BigQuery:** enter `PROJECT/DATASET` and the data location (`US`, `EU` or a region). The DSH host uses Google Application Default Credentials (ADC); grant narrowly scoped BigQuery Job User and Data Viewer access. The configured project pays for jobs. Standard SQL queries set a 1 GiB billed-data limit; the limit is not a total budget. Field sync is metadata-only.
- **Amazon Athena:** enter `CATALOG/DATABASE`, the AWS region and workgroup. The DSH host uses the AWS credential chain. The enabled workgroup must enforce its configuration, run Athena engine v3, and have managed results or an administrator-defined S3 output. Use restricted query, metadata and data permissions; the workgroup should enforce scan limits. Testing submits a query too, and may incur charges or create result files. Field sync is metadata-only. Neither connector stores keys in the plugin; live verification is pending.

- Snowflake uses the official account host, `DATABASE/SCHEMA`, warehouse name, optional role and a programmatic access token restricted to a read-only role. Databricks uses its official workspace host, `catalog/schema`, a 16-character hexadecimal SQL warehouse ID and a read-only access token. Databricks metadata uses Unity Catalog and queries accept inline results only. Both require verified HTTPS, store secrets through DSH, and sync metadata without sampling. Live instance validation is pending.

- SQL Server uses TDS (default `1433`) with a database, SQL Server login and password, and verified TLS. Windows integrated authentication is not supported. Use a SELECT-only login. The driver caps returned T-SQL rows, not server-side scans. Column sync does not sample data. Mocked TDS tests pass; live instance validation is pending.

- MotherDuck uses its [regional Postgres-wire endpoint](https://motherduck.com/docs/sql-reference/postgres-endpoint/) with verified TLS on `5432`, a named database (not `md:`), and a read-only token. The driver fixes the login to `postgres`, attaches only the selected database and executes DuckDB SQL. Field sync is metadata-only. Client deadlines do not prove remote cancellation. Mocked tests do not constitute live service verification.

- Trino, PrestoDB and Starburst use the coordinator's direct HTTPS protocol (default `443`). Enter the host, user, `catalog/schema` and the password when the cluster requires it. Direct JSON only: no spooling, OAuth or Kerberos. Use a server-side read-only identity, restricted catalogs and a resource group. Column sync does not sample data. Live service validation is pending.

- ClickHouse uses a verified HTTPS endpoint (`8443` by default), host, port, database and database credentials. Use an account restricted to the intended read-only tables and enforce server-side runtime, scan and resource limits. Column sync reads metadata only. Mocked protocol and plugin integration tests pass; live service validation is pending.

- Connection templates include MariaDB and StarRocks (MySQL protocol), Amazon Redshift and AlloyDB (PostgreSQL protocol), and direct MySQL/PostgreSQL connections to Cloud SQL and Amazon RDS. The original MySQL, PostgreSQL and SQLite modes remain. Cloud proxies, IAM sign-in, other engine variants, and custom certificate upload are not included. The network and certificate requirements of the selected endpoint still apply.
- Cloud templates enable certificate-verified TLS by default. Do not turn off TLS to bypass a certificate error. StarRocks requires a dedicated database account with least-privilege read access; SQL filtering is not a permission boundary. Template configuration and compatibility behavior are tested locally, not yet against live vendor instances.

- Choose **Add → Add database connection** to open the creation form directly. Use **⋯ → Database connections** to manage existing connections and test, edit or delete them.
- The new-connection form supports:
  - **MySQL** (default port 3306): host, port, user, password, database, TLS toggle;
  - **PostgreSQL** (default port 5432): the same fields;
  - **SQLite**: database file path (absolute, or relative to `$DSH_HOME/semantic-layer`). The file is opened read-only and is never created by the plugin.
- Each card has **Test connection** (runs `SELECT 1` and records the result), edit and delete. A connection that any table links to cannot be deleted until those links are removed; the server reports which tables use it.
- The database type cannot be changed after creation. When editing, leaving the password blank keeps the saved password; ticking **Clear saved password** removes the credential.
- Passwords are stored through DSH's `ctx.credentials` records in `$DSH_HOME/.credentials.yaml` under the key `semantic-layer/<connectionId>`. `knowledge.json` stores only a `hasPassword` boolean; list and detail APIs never return passwords.
- Clicking a linked-table chip on a connection card jumps straight to that table's detail view in its library.

## Read-only SQL safety

- **Database permissions are the security boundary.** Use credentials, roles or cloud identities restricted to the data they need to read. The SQL gate is a conservative static check, not a full parser or an authorization layer.
- The gate accepts one `SELECT` or `WITH` statement and checks for writes, dangerous functions, and certain dialect-specific external access syntax. It can also reject otherwise valid SQL.
- `semantic_query` returns up to 100 rows by default (configurable from 1 to 500). Most dialects use a `LIMIT` wrapper; SQL Server keeps native T-SQL and caps output in the driver. Output limits do not bound scans, charges or server-side runtime.
- Adapters use read-only sessions or transactions where supported. Other connections rely on server-side permissions and resource controls. Timeouts and best-effort cancellation do not guarantee that the server stopped running the query.

## Where data is stored

- Libraries, tables, fields and connection **metadata** live in `$DSH_HOME/semantic-layer/knowledge.json` (or `~/.dsh/semantic-layer/knowledge.json` when `DSH_HOME` is unset). `config.dataDir` can relocate the directory.
- The file remains `version: 1` with an optional `connections` array. Older files without it, or tables without `connectionId`, load with empty values. Writes are serialized and use a temp file plus atomic rename; a corrupt file stops reads with an error and is never overwritten.
- Database connection **passwords** live in DSH's credential service (`$DSH_HOME/.credentials.yaml`) as `api-key` records under `semantic-layer/conn-xxxxxxxxxxxx`. Deleting a connection or clearing its password removes the record.
- **Mine** is the only mode and everything stays on this machine. Nothing syncs to Domery, team spaces or other machines; there is no collaboration or permission system.
- The table picker discovers tables and views. Opening table details does not query the database. **Sync fields** adds missing fields without overwriting annotations. On connections that support sampling, it can fill blank examples with up to three values. Saved examples can appear in conversation context; avoid using this action on sensitive tables.

## Agent tools

All tools share the same `store` and `connections` services as the page:

| Tool | Purpose |
| --- | --- |
| `semantic_list_libraries` | List or search libraries, with a configured-connection summary |
| `semantic_search` | Search by `library` and `query` (1–500 characters). Per-category `limit`: 1–20, default 6. Check `ambiguities`, `truncated` and `limitations` |
| `semantic_get_library` | Read the full Markdown reference including metrics and relationships |
| `semantic_upsert_metric` | Create with `library`, `name`, `tableId`, `definition`, `expression`; patch with an existing metric `id` |
| `semantic_upsert_relationship` | Create with `library`, `name`, `fromTableId`, `fromField`, `toTableId`, `toField`, `cardinality`; patch with an existing relationship `id` |
| `semantic_save_library` | Create a library or update its name/description by id |
| `semantic_upsert_table` | Create or update a table's semantics; `connection` links or unlinks a connection |
| `semantic_upsert_field` | Add or update a field's semantics |
| `semantic_upsert_analysis_rule`, `semantic_upsert_sql_template` | Save analysis rules and examples (legacy tool name retained) |
| `semantic_save_memory`, `semantic_upsert_document`, `semantic_upsert_recommended_question` | Maintain library memory, text documents, and prompts |
| `semantic_move_table` | Move or copy a table to another library |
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

The page calls the same-origin `/semantic-layer/api` routes. All routes require DSH session authentication and admit only the local owner; mutations also require same-origin and `application/json`. Most request bodies are capped at 1 MiB; document writes have a separate limit.

```text
GET    /semantic-layer/api/libraries
POST   /semantic-layer/api/libraries
PATCH  /semantic-layer/api/libraries/:libId
DELETE /semantic-layer/api/libraries/:libId
GET    /semantic-layer/api/libraries/:libId/export

POST   /semantic-layer/api/libraries/:libId/metrics
PATCH  /semantic-layer/api/libraries/:libId/metrics/:metricId
DELETE /semantic-layer/api/libraries/:libId/metrics/:metricId
POST   /semantic-layer/api/libraries/:libId/relationships
PATCH  /semantic-layer/api/libraries/:libId/relationships/:relationshipId
DELETE /semantic-layer/api/libraries/:libId/relationships/:relationshipId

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

## Installation

The declared DSH compatibility range is `>=0.3.0-rc.3`. Use Node.js 22+ (Node.js 24 recommended). SQLite uses the runtime’s built-in `node:sqlite`.

### Install from npm

Install the [published package](https://www.npmjs.com/package/dsh-semantic-layer) into the DSH Web profile:

```sh
dsh plugin --profile web add dsh-semantic-layer
```

### Install from source

1. Clone the repository to a stable directory and run `npm ci --omit=dev`.
2. In DSH, open **Plugins**, add a local plugin, and select the clone directory.

Open **Semantic layer** from the sidebar. If DSH asks for a restart after a dependency or path change, restart before validating the update.

## Development and testing

```sh
npm test        # same as: node --test test/*.test.mjs
```

Tests cover semantic asset CRUD, reference integrity, legacy files, concurrent writes, retrieval and alias ambiguity, context budgets, conversation bindings and host injection, connections, read-only SQL, HTTP APIs, agent tools, translations and theme constraints. The SQLite integration fixture checks period deduplication by channel with fixed reference SQL, not the accuracy of a live model's SQL generation.

## Known limitations

- Single-machine, single-user. No cloud sync, collaboration, version history, recycle bin or Domery import.
- The plugin does not provide SQL completion or infer business semantics from database columns. Capture those in the UI or through agent tools.
- The quality score measures annotation completeness, not SQL correctness or business sign-off.
- The SQL gate combines conservative keyword/function checks with driver read-only modes; it is not a database permission system. Use read-only database accounts.
- SQLite was tested against real local files. Network adapters and templates have automated protocol or configuration coverage, not an end-to-end verification against every live vendor instance.
- Browser automation was unavailable in the build environment, so the latest UI (connection cards and dialogs) is covered by static checks and unit/integration tests rather than manual screenshot or dark-theme visual review. Refresh in the DSH window to confirm appearance.
