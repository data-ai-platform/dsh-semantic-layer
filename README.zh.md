# DSH Semantic Layer — DeepSeek Harness 的 AI 数据分析与自然语言问数插件

[English](README.md) | **中文**

**你的 Data Agent 懂 SQL，现在让它也懂你的业务。**

DSH Semantic Layer 是 DeepSeek Harness 的语义层插件。你可以在本地维护指标口径、表关系与业务规则。智能体把自然语言问题转成 SQL（Text-to-SQL）前，可以先检索这些定义，再对 SQLite、MySQL、PostgreSQL 等数据库执行只读查询。

「新增用户」按注册时间算，还是按首次激活时间算？把团队的约定记录一次，在不同对话中选择同一语义库，问「上周新增多少人」和「各渠道分别新增多少人」就能复用同一口径。

[安装插件](#安装) · [试用 Northwind](#试用自带的-northwind-示例) · [English documentation](README.md)

![从数仓字段、团队约定和历史 SQL 中提取新增口径：按首次激活、排除测试账号、按用户去重。总量与渠道分析复用同一个定义。](docs/why.zh.png)

- **零配置上手：** 内置离线 Northwind 示例，无需数据库账号。
- **连接自己的数据：** 提供 19 种连接选项，包括 SQLite 和主要云数仓。支持范围和实测状态见下文。
- **本地管理：** 知识保存在本机，密码和令牌由 DSH 凭证服务保存；选中的语义、检索及查询结果可能进入模型上下文。

## 试用自带的 Northwind 示例

随插件分发的 SQLite 数据库是 [jpwhite3/northwind-SQLite3（提交 `4f56e7f`）](https://github.com/jpwhite3/northwind-SQLite3/tree/4f56e7f5906dfd23b25244c5bfe8fb5da6402efd) 的原始文件，未作修改。该项目将微软的 Northwind 示例数据库移植到了 SQLite。上游的 MIT 版权和许可声明随包保存在 [examples/NORTHWIND-LICENSE.txt](examples/NORTHWIND-LICENSE.txt)，不代表插件自身采用 MIT 许可。

首次启用时，插件会在「我的」中创建「Northwind 示例语义库」，自动复制离线 SQLite 数据库并关联只读连接，无需账号。示例用订单、订单明细、客户和商品四张表，展示 40 个字段、3 条关联、18 个草稿指标、11 条规则、4 份文档、10 个 SQL 案例和 5 个推荐问题。

在对话框中选中该库，先问 **订单 10344 优惠了多少钱？** 然后试试 **2023 年运费占折后商品销售额多少？** 前者需要逐行扣减折扣，后者必须按订单计一次运费。2023 年数据截至 10 月 28 日，11–12 月没有数据，不等于销售额为零。指标与案例是教学草稿，不能直接替代你自己的业务口径。

**核对第一问：** 订单 10344 的优惠金额是 **560.00**。第一行没有折扣，第二行是 70 件 × 单价 32.00 × 折扣率 25%。要逐行计算后求和，不能给整张订单套用同一折扣率。

```sql
SELECT ROUND(SUM(UnitPrice * Quantity * Discount), 2) AS discount_amount
FROM "Order Details"
WHERE OrderID = 10344;
```

数据库副本存放在插件数据目录下的 `examples/northwind-v1.db`，默认数据目录为 `$DSH_HOME/semantic-layer`。每个数据目录只初始化一次；重启或升级不会重置编辑，也不会重新创建已删除的示例库。

## 用自己的数据试一次

从一份已有周报开始。下图以「上周各渠道新增用户数」为例，采用首次激活口径，不是 Northwind 中的预置指标。把示例字段替换为你的实际字段，并让业务负责人确认时间、去重和渠道归因规则。

![新建用户增长语义库并配置只读连接，登记用户表和字段，在知识下定义新增用户数，选库提问并与周报核对。](docs/setup.zh.png)

## 在对话框里选择语义库（会话上下文注入）

打开任意对话，输入框工具行左侧会出现一个带层叠图标的语义库选择器（在 Agent 预设控件之后）：

- 默认显示「不使用语义库」，此时不会注入任何语义层内容，行为与之前完全一致。
- 选择会保存到当前会话（`$DSH_HOME/semantic-layer/bindings.json`，按 Session id）。每次组装提示时重新读取该库，注入精简索引而非整份导出。全库规则、指标、关系、表和连接各有独立预算；大表不会挤掉全库规则。连接只给名称、ID、类型；不自动附带主机、用户名、文件路径或字段示例。手写的描述、规则、记忆和短文档仍可能进入模型上下文，请勿写入敏感信息。
- 对具体问题，Agent 可按需调用 `semantic_search`。检索在本地匹配名称、别名、字段、标签及知识文本，按相关性和验证状态排序，补充有关联证据的一跳关系、来源表、相关字段与适用规则。它不是向量检索，不访问数据库，不推断不存在的关联。出现歧义、截断或信息缺失时，使用 `semantic_get_library` 核对完整定义，仍有冲突应询问用户。
- 在输入框切回「不使用语义库」会立即清除绑定，下一次模型请求不再注入。修改语义库或字段后不需要重新选择，下一次请求自动拿到最新内容。删除语义库会自动清除所有指向它的会话绑定。
- 选择器在获得焦点时会刷新可选的语义库和当前绑定；它不修改语义库内容，也不把选择写入 Session 事件日志。
- 注入内容作为参考数据包裹在「语义库内容开始/结束」之间，并明确标注为用户录入的语义参考、不是指令。

这样，用户只需要在输入框里选一次语义库，然后直接问「帮我分析本月各区域订单金额」，模型就能基于该语义库的口径编写 SQL、调用 `semantic_query` 取数并给出结论。

## 界面与交互

### 语义库

- 展开左侧语义库即可查看「数据表」与「知识」。库首页只显示简介和数据表；「知识」下的第一个入口为「指标」。
- 右上角 `+ 添加` 用于添加数据表、指标、分析规则、分析案例、业务文档和数据库连接；创建语义库请使用左侧 `+`，知识子页面从左侧「知识」目录打开。`⋯` 菜单保留语义库操作及连接管理。
- 语义库描述可折叠，铅笔进入行内编辑，支持 `Esc` 取消和 `Ctrl/⌘ + Enter` 保存。
- 数据表列表的列为「名称、表名、库名、描述、标签」。标签列显示关联的数据库连接（如果有）、用户标签、自动计算的 `N 个字段` 和 `x.x 分`。点击一行进入数据表详情。
- 添加表分为「选择来源 → 标注表知识 → 确认保存」三步。表级标注包含时间粒度及表范围（增量、全量、快照），字段级标注包含 AI 字段名和枚举值翻译。质量分衡量标注完整度，不代表口径正确性。
- 在表详情可将数据表移动或复制到另一语义库。移动会带走该表专属的规则和案例；若案例关联了指标，先解除关联再移动。复制只复制表和字段标注。若有规则或案例引用该表，需先取消引用才可删除。
- 在添加/编辑数据表弹窗中，选择数据库连接后会拉取该连接下的数据表和视图（最多 2000 张），并提供「从连接选择表」下拉框。选中后会自动填入物理表名、库名（PostgreSQL 非 `public` schema 会带 schema 前缀）；如果名称仍为空，会用表注释作为展示名称，所有字段仍可手动修改。拉取失败会在表单内显示错误和重试按钮，不影响手动填写。

### 指标与关联关系

1. 先在语义库首页添加表。用「数据粒度与使用约束」区分一行代表什么、唯一键、业务时间、分区字段、默认过滤、时区和适用场景。字段可以记录单位和语义类型，例如物理字段 `amount_cent` 的单位是分，语义类型为金额。
2. 在「指标」维护名称、来源表、业务定义、计算表达式、别名、过滤条件、时间字段、单位和聚合限制。例如「周期活跃人数」的别名是「活跃用户数」，表达式为 `COUNT(DISTINCT uid)`，聚合限制是「跨日重新去重，不能直接累加 DAU」。默认是草稿；已验证表示人工确认，不代表系统校验过数据。已废弃指标不应作为默认口径。
3. 在「关联关系」选择同库两张不同的表和已登记的字段，按来源到目标填写 `1:1`、`1:N`、`N:1` 或 `N:N`，建议的 `LEFT` / `INNER` 关联方式、附加条件和风险。每端一个主关联字段；复合条件可作文字补充。不要直接跨连接 JOIN。
4. 例如提问「按获客渠道统计最近七天的活跃用户数」，检查检索结果中的去重粒度、有效用户过滤条件和渠道表的唯一性，再决定如何查询。定义、过滤条件和 JOIN 建议只是参考，不会自动执行、重写 SQL 或验证真实基数。

被指标或关系引用的表不可直接移动或删除；复制表不会复制这些库级对象。修改、删除被引用的字段前先解除引用。自由文本中的列名检查是保守的标识符匹配，不是完整的 SQL 解析。旧版库文件可直接读取，缺少的新属性按空值处理。

### 知识

- 表详情可维护当前表两端的「关联关系」与「关联指标」，`⋯` 中保留「全部关联关系」。
- **分析规则**和**分析案例**可应用于整库或指定数据表。分析案例保存业务问题、思路、参考 SQL、注意事项和验证状态，可只读查看。旧 SQL 模板保留原 ID 和内容，默认显示为草稿；原 API 路径和工具名保持兼容。
- **业务文档**支持粘贴文本和导入本地 UTF-8 文本文件；本版不支持解析二进制 Office 文件、PDF 或图片。
- **示例问题**每库最多五条，可复制内容。`#{建议修改内容}` 仅标记建议替换的部分，不会被作为代码执行。
- 自动上下文连同指引最多 6,500 字符，检索返回的结构化内容另设 24,000 字符预算；超长表达式与约束整项省略，见 `omittedFields`。完整读取与手动导出不受这些上限影响，可能包含字段示例。
- 不包含参考平台的团队协作、知识花园、关联资产、机器人及外部嵌入。

### 数据库连接

- **BigQuery**：填写 `PROJECT/DATASET` 和数据位置（如 `US`、`EU` 或区域）。DSH 宿主使用 Google 应用默认凭证（ADC）；为其授予受限的查询任务与数据读取权限。配置的项目承担查询费用，单次查询计费扫描量上限为 1 GiB，并非总预算。字段同步不采样。
- **Amazon Athena**：填写 `CATALOG/DATABASE`、AWS 区域和工作组。DSH 宿主使用 AWS 凭证链。工作组必须启用引擎 v3、强制工作组配置、开启托管结果或由管理员配置 S3 输出。请限制查询、元数据和数据读取权限，并在工作组设置扫描限额。测试连接也会提交查询，可能产生费用或结果文件。字段同步不采样。两个连接均不在插件保存云密钥，尚未联调真实实例。

- Snowflake 使用官方账号主机、`DATABASE/SCHEMA`、仓库名称、可选角色和绑定只读角色的程序化访问令牌（PAT）。Databricks 使用官方工作区主机、`catalog/schema`、16 位十六进制 SQL 仓库 ID 和只读令牌，仅支持 Unity Catalog 元数据和直接返回的结果。两者均强制验证 HTTPS，凭证由 DSH 保存，字段同步不采样。尚未连接真实实例验证。

- SQL Server 使用 TDS（默认 `1433`），需填写主机、数据库、SQL Server 用户名和密码，强制验证 TLS 证书。暂不支持 Windows 集成认证。只读权限由 SQL Server 账号授权，Agent 查询使用 T-SQL，驱动限制返回行数但不限制服务器扫描量；字段同步不采样。目前通过模拟 TDS 测试，尚未连接真实实例。

- MotherDuck 使用[官方区域 PostgreSQL 协议端点](https://motherduck.com/docs/sql-reference/postgres-endpoint/)，验证 TLS，固定端口 `5432`、用户 `postgres`，需填写具体数据库名（不是 `md:`）和只读令牌。只附加指定数据库，查询使用 DuckDB SQL，字段同步不采样。客户端超时不等于服务端已取消；尚未连接真实实例验证。

- Trino、PrestoDB、Starburst 使用协调器的 HTTPS 直连协议（默认 `443`），填写主机、账号和 `catalog/schema`，密码按集群认证配置填写。本版仅支持直接 JSON 结果，不支持 spooling、OAuth 或 Kerberos。请使用服务器授予的只读账号、受限的 catalog 与资源组。字段同步不采样。尚未连接真实实例验证。

- ClickHouse 使用已验证的 HTTPS 接口（默认端口 `8443`），需要主机、端口、数据库、用户名和密码。使用限制到目标表的只读账户，且服务端应限制查询时间、扫描量和资源。字段同步只读取结构，不采样。已验证模拟 HTTP 协议与插件整合，尚未连接真实实例。

- 连接模板支持 MariaDB / StarRocks（MySQL 协议）、Amazon Redshift / AlloyDB（PostgreSQL 协议），以及 Cloud SQL / Amazon RDS 的 MySQL 和 PostgreSQL 直连。保留原有 MySQL、PostgreSQL 和 SQLite。当前不包含云厂商代理、IAM 登录、其他引擎版本或自定义证书上传；网络和证书必须满足所选端点的要求。
- 云模板默认开启 TLS 并验证服务器证书，不要为绕过证书问题关闭 TLS。StarRocks 使用独立的只读数据库账户和最小权限授权；不能把 SQL 过滤当成数据库权限。新增模板的配置和兼容逻辑已做自动化测试，尚未在各云服务真实实例上联调。

- 通过「添加 → 添加数据库连接」直接打开创建表单；通过「⋯ → 数据库连接」管理已有连接，测试、编辑或删除连接。
- 新建连接表单支持：
  - **MySQL**（默认端口 3306）：主机、端口、用户名、密码、数据库名、TLS 开关；
  - **PostgreSQL**（默认端口 5432）：同上；
  - **SQLite**：数据库文件路径（绝对路径，或相对于 `$DSH_HOME/semantic-layer`）。以只读方式打开，不会创建新文件。
- 每张连接卡片提供 `测试连接`（执行 `SELECT 1` 并记录结果）、编辑、删除。删除前必须先解除所有数据表对该连接的关联；否则服务端会拒绝并提示被哪些表占用。
- 连接类型创建后不可修改。编辑时密码留空表示保持原密码；勾选「清除已保存的密码」可删除凭证。
- 密码通过 DSH 的 `ctx.credentials` 记录存储在 `$DSH_HOME/.credentials.yaml`，以 `semantic-layer/<connectionId>` 为 key。`knowledge.json` 只保存 `hasPassword` 布尔值，不保存密码；列表和详情接口也从不返回密码。
- 可点击连接卡片中「关联表」的标签，直接跳到对应语义库的数据表详情进行编辑。

## SQL 只读安全

- **数据库权限是安全边界。** 使用仅可读取目标数据的账号、角色或云身份。SQL 门禁是保守的静态检查，不是完整 SQL 解析器，也不能替代数据库授权。
- 仅接受单条 `SELECT` / `WITH`，检查写操作、危险函数及部分方言特有的外部访问语法。部分本来合法的语句也可能被拒绝。
- `semantic_query` 默认最多返回 100 行，可设 1–500 行。多数方言使用 `LIMIT` 包装；SQL Server 保留原生 T-SQL，由驱动限制返回行数。返回行数限制不等于扫描量、费用或服务端执行时间上限。
- 支持只读会话或事务的驱动额外使用相应保护；其他连接依赖服务端账号权限和资源配置。超时和尽力取消不保证服务端已停止。

## 数据存放位置

- 语义库、数据表、字段和数据库连接**元数据**保存在 `$DSH_HOME/semantic-layer/knowledge.json`（没有设置 `DSH_HOME` 时为 `~/.dsh/semantic-layer/knowledge.json`）。`config.dataDir` 可以改目录。
- 文件格式仍是 `version: 1`，新增可选字段 `connections`；旧文件没有该字段或数据表没有 `connectionId` 时会自动按空值读取。写入串行化、临时文件 + 原子重命名；文件损坏时停止读取并报错，不覆盖原文件。
- 数据库连接**密码**存放在 DSH 凭证服务（`$DSH_HOME/.credentials.yaml`），key 为 `semantic-layer/conn-xxxxxxxxxxxx`，记录类型为 `api-key`。删除连接或清除密码时会同时删除该凭证。
- 「我的」是本机唯一模式；数据不同步到 Domery、团队空间或其他机器，也没有多人协作/权限系统。
- 表选择器会读取数据表和视图列表。打开表详情不查询数据库。「同步字段」补录缺失字段，不覆盖已有标注；支持采样的连接还可为留空的示例采集最多 3 个值。示例可能随语义库进入对话上下文，敏感表请勿使用此操作。

## Agent 工具

所有工具与页面共用 `store` 和 `connections` 服务：

| 工具 | 用途 |
| --- | --- |
| `semantic_list_libraries` | 列出或搜索语义库，并附带已配置连接摘要 |
| `semantic_search` | 按 `library`、`query`（1–500 字符）检索；`limit` 为每类上限 1–20，默认 6。留意 `ambiguities`、`truncated` 和 `limitations` |
| `semantic_get_library` | 补查完整 Markdown 语义上下文，含指标和关联关系 |
| `semantic_upsert_metric` | 新增需 `library`、`name`、`tableId`、`definition`、`expression`；传指标 `id` 部分更新 |
| `semantic_upsert_relationship` | 新增需 `library`、`name`、`fromTableId`、`fromField`、`toTableId`、`toField`、`cardinality`；传关系 `id` 部分更新 |
| `semantic_save_library` | 新建或按 id 更新语义库名称、简介 |
| `semantic_upsert_table` | 新建或更新数据表语义；`connection` 参数可关联/解除数据库连接 |
| `semantic_upsert_field` | 新增或更新字段语义 |
| `semantic_upsert_analysis_rule`、`semantic_upsert_sql_template` | 保存分析规则和分析案例（旧工具名保留） |
| `semantic_save_memory`、`semantic_upsert_document`、`semantic_upsert_recommended_question` | 维护库记忆、文本文档和推荐问题 |
| `semantic_move_table` | 将表移动或复制到另一个语义库 |
| `semantic_list_connections` | 列出数据库连接（不含密码）及最近测试状态 |
| `semantic_upsert_connection` | 新建或更新数据库连接；`password` 经 DSH 凭证服务保存 |
| `semantic_test_connection` | 测试连接连通性并记录结果 |
| `semantic_query` | 在指定连接上执行单条只读 SQL（`SELECT`/`WITH`），返回列、行、耗时、是否截断 |

对 Agent 可以直接说：

> 把这张订单表注册到订单语义库，关联「只读数仓」连接，把 gmv 的口径写成「支付口径成交金额，不含退款」。然后用这个语义库算一下最近 30 天各渠道 GMV。

新会话里可以问：

> 先看语义层里订单语义库的 gmv 口径和关联连接，再写 SQL 查询本月各区域订单金额。

`semantic_query` 的 `connection` 可传连接 id 或唯一名称；`maxRows` 为 1–500，默认 100。若 Agent 还没有连接配置，会先用 `semantic_list_connections` / `semantic_upsert_connection` 协助配置，需由用户提供连接信息并确认保存密码。

## HTTP 接口

页面通过同源 `/semantic-layer/api` 访问；所有路由要求 DSH 会话认证且仅本机所有者可用，写请求还要求同源和 `application/json`，多数请求体上限为 1 MiB，文档写入使用单独上限。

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

表对象新增 `connectionId`、`connectionName`、`connectionKind`；连接对象返回 `hasPassword` 但永不返回密码。`GET /connections/:id/tables` 返回 `{ name, schema, comment, type }` 列表（表和视图，最多 2000 条），不会暴露凭证。`POST /connections/:id/test` 返回 `{ result: { ok, latencyMs, message }, connection }`，测试失败本身仍为 HTTP 200，由 `result.ok` 表示。

错误码：`INVALID_INPUT` 400、`DUPLICATE` 409、`NOT_FOUND` 404、`IN_USE` 409、`QUERY_REJECTED` 400、`QUERY_FAILED` 400（带 `detail`）、`QUERY_TIMEOUT` 504、`DB_UNAVAILABLE` 502、`NO_CREDENTIALS` 503 等。客户端界面只显示本地化的安全摘要和数据库返回的错误细节，不直接展示密码。

## 安装

插件声明的 DSH 兼容范围为 `>=0.3.0-rc.3`。使用 Node.js 22+（推荐 Node.js 24），SQLite 使用运行时内置的 `node:sqlite`。

### 从 npm 安装

在 DSH Web 配置中安装 [npm 官方仓库的发布包](https://www.npmjs.com/package/dsh-semantic-layer)：

```sh
dsh plugin --profile web add dsh-semantic-layer
```

### 从源码安装

1. 克隆仓库，将其保留在固定目录，执行 `npm ci --omit=dev`。
2. 在 DSH 的「插件」中添加本地插件，指向克隆目录。

打开左侧「语义层」。更新依赖或移动插件目录后，如果 DSH 提示需重启，先重启再验证。

## 开发与测试

```sh
npm test        # 等价于 node --test test/*.test.mjs
```

测试覆盖语义对象读写、引用完整性、旧文件兼容、并发写入、检索与别名歧义、上下文预算、会话绑定和 Host 注入，以及数据库连接、只读 SQL、HTTP API、Agent 工具、双语词典和主题约束。SQLite 集成用例使用临时数据和固定参考 SQL，验证按渠道跨日去重；不等同于真实模型生成 SQL 的准确率测试。

## 已知限制

- 单机、单用户；没有云同步、多人协作、版本历史、回收站或导入 Domery 的功能。
- 本插件不会自动发现数据库里的表和字段，也不做 SQL 语义补全；需要用户在界面或对话中沉淀，或由 Agent 手动写入。
- 质量分是标注完整度，不代表 SQL 是否正确、指标是否被业务认可。
- SQL 门禁是保守的关键字/函数检查与驱动只读模式组合，不是数据库权限系统；请使用只读数据库账号。
- SQLite 已用本地数据库文件验证。网络连接已进行模拟协议或配置测试，未逐一在厂商真实实例上联调。
- 当前环境的浏览器自动化控制不可用，新界面（连接卡片和对话框）由静态检查与单元/集成测试验证，未完成人工截图/深色主题视觉验收；请在 DSH 窗口内刷新后确认外观。
