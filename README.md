# DSH Semantic Layer

**English** | [简体中文](README.zh.md)

Ask questions about your data in DeepSeek Harness. Save metric definitions, table relationships, and business rules in a local semantic library. Select that library in chat so the agent can look up your definitions before writing and running read-only SQL.

Does “new user” mean signup or first activation? Define it once, then reuse the same definition for both the weekly total and the breakdown by channel.

**Connect your existing data:** [Import local CSV and Excel files](#import-local-files) or use one of 19 [database connection options](#database-connections), including local SQLite, operational databases, query engines, and cloud warehouses.

[Install](#installation) · [Try Northwind](#try-the-included-northwind-example) · [Connect your data](#database-connections)

![How two conversations reuse the same new-user definition](docs/why.png)

## Installation

The plugin declares support for DSH 0.2.0 and later, including release candidates (`>=0.2.0-rc.0`). It requires Node.js 22+ (24 recommended). To install the [npm package](https://www.npmjs.com/package/dsh-semantic-layer) in the DSH Web profile:

```sh
dsh plugin --profile web add dsh-semantic-layer
```

**From source:** Clone the repository to a stable directory, run `npm ci --omit=dev` in the clone, then open **Plugins** in DSH and add the clone directory as a local plugin.

Once enabled, open **Semantic layer** from the sidebar. If DSH asks you to restart after an installation or update, restart before testing.

## Try the included Northwind example

On first activation, the plugin adds a **Northwind** library under **Mine** and links it to an offline, read-only SQLite database. No database account is needed.

1. Select the **Northwind** library in the chat composer.
2. Ask **How much was discounted on order 10344?** The expected answer is **560.00**. Calculate the discount per line and sum it; do not apply a single rate to the whole order.
3. Then ask **What was freight as a percentage of net product sales in 2023?** Freight should be counted once per order. The data ends on October 28, 2023; missing months are not zeroes.

The bundled metrics and SQL examples are teaching drafts. The SQLite data comes from [northwind-SQLite3](https://github.com/jpwhite3/northwind-SQLite3/tree/4f56e7f5906dfd23b25244c5bfe8fb5da6402efd); see the [database license](examples/NORTHWIND-LICENSE.txt).

## Use your own data

1. In **Semantic layer**, create a library. Use **Add → Add database connection** to configure and test a read-only connection.
2. Add the tables you need. Record what a row represents, the business time field, and any default filters. For joins, record the keys and expected cardinality so one-to-many joins do not accidentally inflate totals.
3. Under **Knowledge → Metrics**, record the definition and calculation, including filters and deduplication rules. A verified metric means someone confirmed it; the plugin does not validate the business definition automatically.
4. Select the library in the chat composer, ask a question, and compare the result against a report you trust.

For example, define **new users** as distinct users by first activation date, excluding test accounts, then ask:

> How many new users did we have last week, broken down by acquisition channel?

The library selection applies to the current conversation. Later requests use the latest definitions. Switch back to **No semantic library** to stop adding library context to that conversation.

![Set up a read-only connection, define a new-user metric, and check the answer against a weekly report](docs/setup.png)

## Import local files

Open a semantic library and choose **Add → Import CSV / Excel**, or open the same import dialog from **Database connections** and select a destination library. The plugin stores a separate, read-only SQLite snapshot on the DSH host without writing to any existing database. It registers tables and fields in the library so you can select it in chat or query the snapshot with `semantic_query`.

- Import comma-delimited UTF-8 CSV (a BOM is optional) or Excel `.xlsx`, not legacy `.xls`. Limits per file: 10 MiB, 50,000 data rows, one million cells, 300 columns per table, and 20 worksheets per workbook.
- The first nonempty row supplies the headers. Each nonempty Excel worksheet becomes a table. Headers that cannot be semantic field names are converted to SQL column names; the original labels are retained as aliases. CSV infers numeric columns but preserves identifiers with leading zeroes. Excel formulas are not recalculated; only saved results are read.
- Later edits to the original are not synced. Import again to capture new data. Delete or unlink semantic tables before deleting their snapshot connection. Deleting the snapshot does not delete the original file.

## Database connections

![19 connection options: 13 direct connections and 6 connection templates](docs/data-sources.svg)

Register multiple connections in DSH and link each table to its source. Each SQL query runs on one connection; the plugin does not perform cross-source joins.

| Connection | What to configure |
| --- | --- |
| SQLite | Path to an existing database file. It opens read-only. |
| MySQL, PostgreSQL | Host, port, database, and read-only account. Templates include MariaDB, StarRocks, Redshift, AlloyDB, Cloud SQL, and Amazon RDS. |
| SQL Server, ClickHouse, Trino, PrestoDB, Starburst | Database or catalog/schema as appropriate, with a least-privilege account and server-side resource limits. Use certificate-verified endpoints. |
| MotherDuck, Snowflake, Databricks | Use a read-only token and the service endpoint. Snowflake and Databricks also require a warehouse. |
| BigQuery | `PROJECT/DATASET` and data location. DSH uses Google Application Default Credentials. |
| Amazon Athena | `CATALOG/DATABASE`, AWS region, and an engine-v3 workgroup with enforced settings and managed results or an administrator-configured S3 output. DSH uses the AWS credential chain. |

Use **⋯ → Database connections** to test or manage saved connections. Network connectors have automated coverage but have not all been tested against live services.

## Read-only SQL safety

- **Database permissions are the security boundary.** The plugin checks that each query is a single `SELECT` or `WITH`, but the check does not replace database authorization.
- The default result limit is 100 rows (configurable up to 500). It does not limit scans, cost, or server-side runtime. Testing a cloud connection can also incur charges.
- Libraries stay on your machine and DSH stores database credentials separately. Selected definitions, saved field examples, and query results may enter the model context; keep sensitive values out of library notes and examples.

## Development

```sh
npm ci
npm test
```

The tests cover local SQLite workflows, semantic search, conversation bindings, SQL checks, and connector behavior. They do not measure the accuracy of SQL generated by a live model.
