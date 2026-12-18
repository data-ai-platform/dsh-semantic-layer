# 语义层（DSH 插件）

[English](README.md) | **中文**

在 DeepSeek Harness 的左侧导航增加一个全局 **语义层** 入口。它把业务语义沉淀和只读 SQL 数据分析连成一个闭环：

1. 在「数据库连接」中配置 MySQL / PostgreSQL / SQLite 连接（密码存入 DSH 凭证服务）。
2. 在「语义库」中记录业务描述、数据表、字段口径、别名和示例值，并把数据表关联到数据库连接。
3. 在语义库的「SQL 查询」控制台里编写只读 SQL，或者让 Agent 使用 `semantic_get_library` + `semantic_query` 做数据分析。

语义库只保留「我的」一种模式；旧数据文件仍可读取，新界面只展示 `user` 语义库。

## 在对话框里选择语义库（会话上下文注入）

打开任意对话，输入框工具行左侧会出现一个带层叠图标的语义库选择器（在 Agent 预设控件之后）：

- 默认显示「不使用语义库」，此时不会注入任何语义层内容，行为与之前完全一致。
- 选择某个语义库后，选择立即保存到当前会话（`$DSH_HOME/semantic-layer/bindings.json`，key 为 Session id）。之后该会话的**每一次模型请求**都会通过 DSH 的 `system-prompt/assemble` 重新读取该语义库的**最新**内容并作为运行时上下文注入，包括：语义库名称与简介、全部数据表（表名/库名/描述/标签）、全部字段（类型/业务含义/别名/示例值）、已关联的数据库连接，以及「先读语义口径、用 `semantic_query` 只读查询、缺信息要说明不要臆造」的分析指引。
- 在输入框切回「不使用语义库」会立即清除绑定，下一次模型请求不再注入。修改语义库或字段后不需要重新选择，下一次请求自动拿到最新内容。删除语义库会自动清除所有指向它的会话绑定。
- 选择器在获得焦点时会刷新可选的语义库和当前绑定；它不修改语义库内容，也不把选择写入 Session 事件日志。
- 注入内容作为参考数据包裹在「语义库内容开始/结束」之间，并明确标注为用户录入的语义参考、不是指令。

这样，用户只需要在输入框里选一次语义库，然后直接问「帮我分析本月各区域订单金额」，模型就能基于该语义库的口径编写 SQL、调用 `semantic_query` 取数并给出结论。

## 界面与交互

### 语义库

- 左侧只保留语义库列表，支持按名称、简介、表名、库名、描述、标签、字段、别名搜索，搜索框右侧 `+` 新建语义库。
- 顶部栏显示当前语义库名称。右上角 `+ 新建` 新建语义库；`+ 数据库连接` 用于添加或管理数据库连接；`SQL 查询` 打开当前语义库的只读查询控制台；气泡按钮复制 Markdown 对话上下文；铅笔编辑语义库；链条复制语义库引用；`⋯` 菜单可导出 Markdown / JSON、复制语义库 ID、删除语义库。
- 语义库描述可折叠，铅笔进入行内编辑，支持 `Esc` 取消和 `Ctrl/⌘ + Enter` 保存。
- 数据表列表的列为「名称、表名、库名、描述、标签」。标签列显示关联的数据库连接（如果有）、用户标签、自动计算的 `N 个字段` 和 `x.x 分`。点击一行进入数据表详情。
- 数据表详情可编辑名称、表名、库名、描述、标签和**数据库连接**；添加、编辑、删除字段。详情页顶部显示当前关联的连接，并可一键进入该语义库的 SQL 查询。
- 在添加/编辑数据表弹窗中，选择数据库连接后会拉取该连接下的数据表和视图（最多 2000 张），并提供「从连接选择表」下拉框。选中后会自动填入物理表名、库名（PostgreSQL 非 `public` schema 会带 schema 前缀）；如果名称仍为空，会用表注释作为展示名称，所有字段仍可手动修改。拉取失败会在表单内显示错误和重试按钮，不影响手动填写。

### 数据库连接

- 数据库连接不再占用左侧页签。点击右上角 `+ 数据库连接`：没有任何连接时直接打开新建表单；已有连接时打开连接管理窗口，列出连接卡片（名称、类型、状态、地址、用户、是否已保存密码、上次测试时间），并提供 `添加数据库连接`、测试、编辑、删除。取消或保存新建/编辑后回到管理窗口，删除确认后也回到管理窗口。
- 新建连接表单支持：
  - **MySQL**（默认端口 3306）：主机、端口、用户名、密码、数据库名、TLS 开关；
  - **PostgreSQL**（默认端口 5432）：同上；
  - **SQLite**：数据库文件路径（绝对路径，或相对于 `$DSH_HOME/semantic-layer`）。以只读方式打开，不会创建新文件。
- 每张连接卡片提供 `测试连接`（执行 `SELECT 1` 并记录结果）、编辑、删除。删除前必须先解除所有数据表对该连接的关联；否则服务端会拒绝并提示被哪些表占用。
- 连接类型创建后不可修改。编辑时密码留空表示保持原密码；勾选「清除已保存的密码」可删除凭证。
- 密码通过 DSH 的 `ctx.credentials` 记录存储在 `$DSH_HOME/.credentials.yaml`，以 `semantic-layer/<connectionId>` 为 key。`knowledge.json` 只保存 `hasPassword` 布尔值，不保存密码；列表和详情接口也从不返回密码。
- 可点击连接卡片中「关联表」的标签，直接跳到对应语义库的数据表详情进行编辑。

### SQL 查询控制台

- 从语义库顶部栏或数据表详情打开，默认选中当前语义库第一个关联的连接（否则第一个可用连接）。
- 选择连接、填写返回上限（1–500，默认 100），输入单条只读 SQL；`Ctrl/⌘ + Enter` 或「执行查询」运行。
- 若当前语义库在该连接上有关联的数据表，编辑器下方会出现「生成查询模板：表名」按钮，点击填入 `SELECT * FROM <表名> LIMIT 100` 模板（表名使用数据表中登记的物理表名；如数据库需要 schema 前缀，请在表名中登记或手动修改）。
- 结果以表格展示列名、行数、耗时、是否截断；支持复制 TSV 结果、导出带 BOM 的 CSV（便于 Excel 打开）；清楚显示 `NULL`、二进制和对象 JSON。
- 只在浏览器同源下请求宿主服务，不连接外部服务。

## SQL 只读安全

SQL 由 `sql-guard.js` 做第一层检查，数据库驱动的只读模式做第二层：

1. 仅允许单条语句，且必须以 `SELECT` 或 `WITH` 开头。分号只允许出现在末尾（字符串或注释内的分号不影响）。
2. 去除注释并把字符串字面量视为数据后，拒绝以下关键字（作为独立单词出现）：`INSERT / UPDATE / DELETE / MERGE / REPLACE / CREATE / ALTER / DROP / TRUNCATE / RENAME / GRANT / REVOKE / CALL / EXEC / COPY / LOAD / ATTACH / DETACH / PRAGMA / VACUUM / ANALYZE / SET / RESET / BEGIN / COMMIT / ROLLBACK / LOCK / KILL / SHUTDOWN / USE / OPTIMIZE / INTO / ...`。
3. 拒绝 MySQL 可执行注释 `/*! ... */`、未闭合的引号、未闭合的块注释、空字符、超长语句（> 50,000 字符）。
4. 拒绝危险函数：`LOAD_FILE`、`PG_READ_FILE`、`PG_LS_DIR`、`DBLINK`、`LO_IMPORT`、`SLEEP`、`BENCHMARK`、`PG_SLEEP` 等。
5. 用户语句会被包成 `SELECT * FROM ( <用户 SQL> ) AS sl_query LIMIT N+1`，返回最多 N 行，并用多取的一行判断是否截断。
6. 连接层：MySQL 连接使用 `SET SESSION TRANSACTION READ ONLY`；PostgreSQL 使用 `BEGIN TRANSACTION READ ONLY` 并在 `finally` 中回滚；SQLite 以 `{ readOnly: true }` 打开并在独立 Worker 中执行（支持超时终止，默认查询超时 15 秒）。MySQL/PostgreSQL 也设置了连接超时和查询超时。
7. 只读权限的第三层保障是数据库账号本身：**强烈建议为连接配置只读账号**。SQL 门禁是保守的静态检查，不等同于完整的 SQL 语法分析器；不要用高权限账号配置连接。

已知限制：`WITH` 中的 `SELECT` 仍必须是只读；`EXPLAIN` 不是 `SELECT/WITH`，会被拒绝；部分合法函数名如果与禁用列表重名会被保守拒绝（例如 `REPLACE()` 字符串函数）。

## 数据存放位置

- 语义库、数据表、字段和数据库连接**元数据**保存在 `$DSH_HOME/semantic-layer/knowledge.json`（没有设置 `DSH_HOME` 时为 `~/.dsh/semantic-layer/knowledge.json`）。`config.dataDir` 可以改目录。
- 文件格式仍是 `version: 1`，新增可选字段 `connections`；旧文件没有该字段或数据表没有 `connectionId` 时会自动按空值读取。写入串行化、临时文件 + 原子重命名；文件损坏时停止读取并报错，不覆盖原文件。
- 数据库连接**密码**存放在 DSH 凭证服务（`$DSH_HOME/.credentials.yaml`），key 为 `semantic-layer/conn-xxxxxxxxxxxx`，记录类型为 `api-key`。删除连接或清除密码时会同时删除该凭证。
- 「我的」是本机唯一模式；数据不同步到 Domery、团队空间或其他机器，也没有多人协作/权限系统。
- 本插件不自动读取物理表结构；表名、库名和字段仍由用户沉淀。SQL 查询可以直接查询注册连接上的任意只读对象，不仅限于已登记的表（是否可查由数据库账号权限决定）。

## Agent 工具

所有工具与页面共用 `store` 和 `connections` 服务：

| 工具 | 用途 |
| --- | --- |
| `semantic_list_libraries` | 列出或搜索语义库，并附带已配置连接摘要 |
| `semantic_get_library` | 读取完整 Markdown 语义上下文（含每个数据表的数据库连接） |
| `semantic_save_library` | 新建或按 id 更新语义库名称、简介 |
| `semantic_upsert_table` | 新建或更新数据表语义；`connection` 参数可关联/解除数据库连接 |
| `semantic_upsert_field` | 新增或更新字段语义 |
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

页面通过同源 `/semantic-layer/api` 访问；所有路由要求 DSH 会话认证且仅本机所有者可用，写请求还要求同源和 `application/json`，请求体上限 1 MiB。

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

表对象新增 `connectionId`、`connectionName`、`connectionKind`；连接对象返回 `hasPassword` 但永不返回密码。`GET /connections/:id/tables` 返回 `{ name, schema, comment, type }` 列表（表和视图，最多 2000 条），不会暴露凭证。`POST /connections/:id/test` 返回 `{ result: { ok, latencyMs, message }, connection }`，测试失败本身仍为 HTTP 200，由 `result.ok` 表示。

错误码：`INVALID_INPUT` 400、`DUPLICATE` 409、`NOT_FOUND` 404、`IN_USE` 409、`QUERY_REJECTED` 400、`QUERY_FAILED` 400（带 `detail`）、`QUERY_TIMEOUT` 504、`DB_UNAVAILABLE` 502、`NO_CREDENTIALS` 503 等。客户端界面只显示本地化的安全摘要和数据库返回的错误细节，不直接展示密码。

## 依赖与安装

- Node 运行时：DSH `0.3.0-rc.3` 内置 Node 24.22，自带 `node:sqlite`（只读查询不要求额外安装 sqlite 驱动）。
- npm 依赖：`mysql2`（MySQL 驱动）、`pg`（PostgreSQL 驱动）。在当前工作区已执行 `npm install`，`node_modules` 随链接目录直接生效。若把插件目录打包分发，请在目标机器执行 `npm install --omit=dev`。
- 在 DSH 的 **插件** 页面添加本地插件，指向本目录；或 `plugin_manager` 的 `install_bundle` 传绝对路径。
- 兼容范围：`engines.dsh: "^0.3.0-rc.3"`。
- 修改代码后可以通过 `plugin_manager` `set_plugin` 触发 profile 重载；客户端 HMR 会把新 `client.js` 送到已打开的页面，必要时刷新页面。

## 开发与测试

```sh
npm test        # 等价于 node --test test/*.test.mjs
```

测试覆盖：语义库/数据表/字段 CRUD、校验、重复约束、级联删除、质量分、搜索、并发写、损坏文件保护、旧文件兼容、连接元数据校验、密码只存凭证服务、删除连接占用检查、SQL 门禁（写入/DDL/多语句/可执行注释/危险函数/字符串内关键字）、SQLite 真实只读查询与截断、连接服务生命周期、HTTP 鉴权/同源/错误码、9 个 Agent 工具、客户端注册结构（含 `conversation.input.left` 选择器）、字典完整性与主题 token 约束；以及会话绑定存储、HTTP 绑定接口、Markdown 上下文构建与 Host `system-prompt/assemble` 注入测试。

## 已知限制

- 单机、单用户；没有云同步、多人协作、版本历史、回收站或导入 Domery 的功能。
- 本插件不会自动发现数据库里的表和字段，也不做 SQL 语义补全；需要用户在界面或对话中沉淀，或由 Agent 手动写入。
- 质量分是标注完整度，不代表 SQL 是否正确、指标是否被业务认可。
- SQL 门禁是保守的关键字/函数检查与驱动只读模式组合，不是数据库权限系统；请使用只读数据库账号。
- MySQL / PostgreSQL 驱动代码在当前环境未能连接真实服务器端到端验证（环境中没有可用的测试实例）；SQLite 已完成真实查询验证；其他数据库驱动依赖标准 `mysql2` / `pg` 行为，首次连接真实数据库时请在界面点「测试连接」确认。
- 当前环境的浏览器自动化控制不可用，新界面（连接卡片、对话框、SQL 控制台）由静态检查与单元/集成测试验证，未完成人工截图/深色主题视觉验收；请在 DSH 窗口内刷新后确认外观。
