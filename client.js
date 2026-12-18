window.__ModuleLoader__.load({
  id: '@local/semantic-layer',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback, useId } = React

    const NS = 'semanticLayer'
    const PANEL_ID = 'semantic-layer'
    const MAX_LIB_DESC = 2000
    const CONNECTION_KINDS = ['mysql', 'postgres', 'sqlite']

    const zh = {
      panel: '语义层', pageTitle: '语义层',
      bindLabel: '选择语义库（加入对话上下文）', bindNone: '不使用语义库', bindLoading: '加载语义库…', bindErrorLoad: '语义库加载失败', bindSaveFailed: '语义库选择保存失败',
      bindSelectedTitle: '当前会话已选择语义库「{name}」，会自动加入对话上下文', bindHint: '选择一个语义库加入当前对话上下文，辅助模型写 SQL 和做数据分析',
      scopeUser: '我的',
      searchPlaceholder: '搜索', searchLabel: '搜索语义库', clearSearch: '清空搜索',
      new: '新建', newLibraryTitle: '新建语义库', newLibraryAria: '新建语义库',
      copyContext: '复制为对话上下文', copyReference: '复制语义库引用', editLibrary: '编辑语义库',
      moreActions: '更多操作', menuExportMd: '导出 Markdown', menuExportJson: '导出 JSON',
      menuCopyId: '复制语义库 ID', menuDelete: '删除语义库',
      noDescription: '暂无简介', descTitle: '语义库描述', editDesc: '编辑语义库描述',
      save: '保存', cancel: '取消', saving: '保存中…', delete: '删除', deleting: '删除中…',
      close: '关闭', create: '创建', creating: '创建中…',
      tables: '数据表', addTable: '添加数据表', addTableShort: '添加数据表',
      colName: '名称', colTableName: '表名', colDbName: '库名', colDescription: '描述', colTags: '标签',
      fieldCountPill: '{count} 个字段', scorePill: '{score} 分',
      qualityTitle: '质量分：标注完整度，满分 10 分',
      qualityHint: '质量分 {score} / 10，由标注完整度计算：表描述、标签、库名/表名、字段描述、别名或示例。',
      noTablesTitle: '还没有数据表', noTablesBody: '把常被问到的表沉淀进来，写清粒度、口径和字段含义。',
      emptyTitle: '还没有语义库', emptyBody: '把常用的表、字段口径和业务黑话沉淀成语义库，之后在对话里就能直接引用。',
      emptyTip: '也可以直接对 Agent 说：把刚才确认的口径沉淀到语义层。',
      noSearchTitle: '没有找到匹配的语义库', noSearchBody: '换个关键词试试，或清空搜索查看当前范围的全部语义库。',
      clearSearchAction: '清空搜索', sidebarEmpty: '暂无语义库', sidebarNoMatch: '没有匹配的语义库',
      loadErrorTitle: '语义层加载失败', retry: '重试', loading: '正在加载语义层…', loadingShort: '加载中…',
      errorUnauthorized: '登录状态已失效，请重新打开窗口', errorRequest: '请求失败（{status}）', errorGeneric: '操作失败，请稍后重试',
      errorInvalidInput: '输入不符合要求，请检查必填项、长度和格式后重试', errorDuplicate: '名称重复了，请换一个名称或表名/字段名', errorNotFound: '内容不存在，可能已被删除，请刷新后重试', errorCorrupt: '语义知识文件损坏，已停止读取以保护原数据', errorPayloadTooLarge: '请求内容过大', errorUnsupportedMediaType: '请求格式不受支持', errorForbidden: '没有权限执行此操作',
      tableRowSummary: '{name}；表名 {tableName}；库名 {database}；描述 {description}；连接 {connection}；标签 {tags}', toastSavedStale: '已保存，但刷新列表失败，请重新打开页面查看',
      nameRequired: '名称不能为空', fieldNameRequired: '字段名不能为空', referenceText: '请参考语义库「{name}」（id: {id}）',
      libraryName: '语义库名称', libraryNamePlaceholder: '例如：销售语义库',
      libraryDesc: '简介', libraryDescPlaceholder: '这个语义库用于回答什么问题？涉及哪些业务黑话、别名和口径约定？',
      createLibrary: '新建语义库', editLibraryTitle: '编辑语义库',
      createTableTitle: '添加数据表', editTableTitle: '编辑数据表',
      tableDisplayName: '名称', tableDisplayNamePlaceholder: '例如：订单明细',
      tablePhysicalName: '表名', tablePhysicalNamePlaceholder: '例如：dwd_order_detail',
      tableDatabase: '库名', tableDatabasePlaceholder: '例如：dwd',
      tableDesc: '描述', tableDescPlaceholder: '这张表存什么数据、一行代表什么、适合回答哪些问题？',
      tableTags: '标签', tableTagsPlaceholder: '用逗号分隔，例如 dola、订单、核心表', tableTagsHint: '用逗号分隔，最多 20 个。',
      addFieldTitle: '添加字段', editFieldTitle: '编辑字段', fieldsTitle: '字段',
      fieldName: '字段名', fieldNamePlaceholder: '例如：gmv',
      fieldType: '类型', fieldTypePlaceholder: '例如：decimal(18,2)',
      fieldDesc: '业务含义', fieldDescPlaceholder: '这个字段怎么算、包含什么、不包含什么？例如：支付口径成交金额，不含退款。',
      fieldAlias: '别名 / 业务黑话', fieldAliasPlaceholder: '例如：成交额、GMV',
      fieldExample: '示例值', fieldExamplePlaceholder: '例如：1280.50',
      backToTables: '返回数据表', editTable: '编辑数据表', deleteTable: '删除数据表',
      addField: '添加字段', edit: '编辑', editField: '编辑字段',
      colFieldName: '字段名', colFieldType: '类型', colFieldMeaning: '业务含义', colFieldAlias: '别名', colFieldExample: '示例值', colActions: '操作',
      noFieldsTitle: '还没有字段', noFieldsBody: '补全字段的业务含义、别名和示例值，质量分会随之提高。',
      openTableAria: '查看并编辑数据表 {name}', editFieldAria: '编辑字段 {name}', deleteFieldAria: '删除字段 {name}',
      editTableAria: '编辑数据表 {name}', deleteTableAria: '删除数据表 {name}', deleteTableButton: '删除数据表',
      deleteLibraryConfirmTitle: '删除语义库',
      deleteLibraryConfirmBody: '确定删除语义库「{name}」吗？其中的 {count} 张数据表和全部字段语义会一并删除，无法恢复。',
      deleteTableConfirmTitle: '删除数据表', deleteTableConfirmBody: '确定删除数据表「{name}」吗？其中的字段语义也会一并删除，无法恢复。',
      deleteFieldConfirmTitle: '删除字段', deleteFieldConfirmBody: '确定删除字段「{name}」吗？它的业务含义、别名和示例值会一并删除，无法恢复。',
      toastLibraryCreated: '已创建语义库「{name}」', toastLibraryUpdated: '已保存语义库修改', toastLibraryDeleted: '已删除语义库「{name}」',
      toastTableCreated: '已添加数据表「{name}」，继续补充字段吧', toastTableUpdated: '已保存数据表修改', toastTableDeleted: '已删除数据表「{name}」',
      toastFieldCreated: '已添加字段「{name}」', toastFieldUpdated: '已保存字段修改', toastFieldDeleted: '已删除字段「{name}」',
      toastDescSaved: '已保存简介', toastCopiedContext: '已复制语义上下文，可粘贴到对话中', toastCopiedReference: '已复制语义库引用',
      toastCopiedId: '已复制语义库 ID', toastExported: '已导出 {name}', toastCopyFailed: '复制失败，请手动选择文本复制', toastExportFailed: '导出失败：{message}',
      navLibraries: '语义库', navConnections: '数据库连接', connectionsTitle: '数据库连接',
      connectionsEmptyTitle: '还没有数据库连接', connectionsEmptyBody: '配置一个 MySQL、PostgreSQL 或 SQLite 连接，把数据表关联到语义库后，就可以让 Agent 直接查询，或在 SQL 控制台里自己查。',
      connectionsSideHint: '在这里管理数据库连接，再到语义库里关联数据表并查询数据。',
      newConnection: '新建连接', newConnectionTitle: '新建数据库连接', editConnectionTitle: '编辑数据库连接',
      connButton: '数据库连接', connButtonTitle: '添加或管理数据库连接', connManagerHint: '连接配置保存在本机；密码保存在 DSH 凭证服务中，不会回显。', connAdd: '添加数据库连接',
      connectionName: '连接名称', connectionNamePlaceholder: '例如：只读数仓', connectionDescription: '用途说明', connectionDescriptionPlaceholder: '例如：核心交易只读库，用于订单分析',
      connectionKind: '数据库类型', connectionHost: '主机地址', connectionHostPlaceholder: '例如：db.internal 或 127.0.0.1', connectionPort: '端口', connectionPortPlaceholder: '3306',
      connectionUser: '用户名', connectionUserPlaceholder: '建议使用只读账号', connectionPassword: '密码', connectionPasswordPlaceholderNew: '数据库密码（可留空）', connectionPasswordPlaceholderEdit: '留空保持不变',
      connectionDatabase: '数据库名', connectionDatabasePlaceholder: '例如：dwd', connectionFilePath: 'SQLite 文件路径', connectionFilePathPlaceholder: '例如：/Users/me/data/shop.sqlite',
      connectionFilePathHint: '绝对路径，或相对于 DSH_HOME/semantic-layer 的路径。只读打开，不会创建新文件。', connectionSsl: '使用 TLS（不校验证书）',
      connectionPasswordSaved: '密码已保存在 DSH 凭证服务中，不会显示，也不会写入知识文件。', connectionPasswordNotSaved: '尚未保存密码。', clearSavedPassword: '清除已保存的密码', connectionKindLocked: '连接类型创建后不可修改。',
      connectionFilePathRequired: '请填写 SQLite 数据库文件路径', connectionHostRequired: '请填写主机地址', connectionUserRequired: '请填写用户名', connectionDatabaseRequired: '请填写数据库名', connectionPortInvalid: '端口必须是 1 到 65535 之间的整数',
      connectionCreate: '保存并创建', connectionEditing: '保存修改', connectionSaving: '保存中…',
      connTest: '测试连接', connTesting: '测试中…', connTestOk: '连接测试成功', connTestFailed: '连接测试失败，请查看卡片上的错误信息',
      connStatusOk: '连接正常', connStatusError: '连接失败', connStatusUntested: '尚未测试', connTestedAt: '测试于 {time}', connPasswordSavedShort: '已保存', connPasswordNone: '未设置', connLinkedTables: '关联表', connLinkedCount: '{count} 张', connLastMessage: '错误信息',
      toastConnectionCreated: '已创建数据库连接「{name}」', toastConnectionUpdated: '已保存数据库连接修改', toastConnectionDeleted: '已删除数据库连接「{name}」',
      deleteConnectionConfirmTitle: '删除数据库连接', deleteConnectionConfirmBody: '确定删除数据库连接「{name}」吗？连接配置和已保存的密码会一并删除，无法恢复。', deleteConnectionButton: '删除连接',
      errorInUse: '该连接正被数据表使用，请先解除这些数据表的关联', errorNoCredentials: '当前 DSH 未提供凭证服务，无法保存数据库密码', errorQueryRejected: '只允许执行单条只读 SELECT / WITH 查询（禁止写入、DDL、多语句与可执行注释）', errorQueryFailed: '查询失败：{detail}', errorDbUnavailable: '数据库连接失败：{detail}', errorQueryTimeout: '查询超时，请缩小查询范围或添加过滤条件后重试', errorNoDriver: '数据库驱动不可用：{detail}',
      tableConnection: '数据库连接', tableConnectionHint: '选择执行 SQL 时使用的连接；保存后可在数据表详情或 SQL 控制台中查询这张表。', tableNoConnection: '暂不关联', tableConnectionNone: '未关联数据库连接', linkToQuery: '查询数据',
      pickTableFromConnection: '从连接选择表', pickTablePlaceholder: '选择要添加的数据表或视图', pickTableLoading: '正在拉取数据表…', pickTableEmpty: '该连接下没有可用的数据表或视图', pickTableError: '拉取数据表失败：{message}', pickTableRetry: '重试', pickTableHint: '已从连接拉取 {count} 张表/视图，选择后会自动填入表名；仍可手动修改。', pickTableViewSuffix: '视图',
      sqlConsole: 'SQL 查询', sqlConsoleTitle: 'SQL 查询', sqlBack: '返回语义库', sqlConsoleHint: '使用当前语义库沉淀的表和字段口径，编写只读 SQL 做数据分析。查询在服务端执行，最多返回 500 行。',
      sqlConnection: '数据库连接', sqlConnectionPlaceholder: '选择数据库连接', sqlMaxRows: '返回上限', sqlEditorLabel: '只读 SQL', sqlPlaceholder: 'SELECT * FROM ... LIMIT 100', sqlRun: '执行查询', sqlRunning: '查询中…', sqlNoConnection: '请先选择数据库连接', sqlNoSql: '请输入 SQL 查询',
      sqlNoConnectionsTitle: '还没有可用的数据库连接', sqlNoConnectionsBody: '先配置一个数据库连接，就可以在这里执行只读 SQL 查询。', sqlNoLinkedTables: '当前语义库还没有关联到这个连接的数据表。', sqlLinkedTables: '当前语义库在此连接上的数据表', sqlUseTable: '生成查询模板：{name}',
      sqlReadOnlyNote: '只读 · 单条 SELECT / WITH · 最多 500 行 · 超时 15 秒', sqlResultTitle: '查询结果', sqlResultMeta: '{rows} 行 · {ms} ms', sqlResultTruncated: '结果超过上限，只展示前 {limit} 行', sqlResultEmpty: '查询成功，没有返回数据行。', sqlResultColumns: '{count} 列',
      sqlCopyResult: '复制结果', sqlExportCsv: '导出 CSV', sqlCopied: '已复制查询结果', sqlNoResult: '执行查询后，结果会显示在这里。', sqlRowLimitError: '返回上限必须是 1 到 500 的整数', sqlReadOnlyBadge: '只读', sqlResultRows: '{count} 行',
      dbKindMysql: 'MySQL', dbKindPostgres: 'PostgreSQL', dbKindSqlite: 'SQLite',
      charCount: '{count} / 2000',
    }
    const en = {
      panel: 'Semantic layer', pageTitle: 'Semantic layer',
      bindLabel: 'Choose semantic library (adds to conversation context)', bindNone: 'No semantic library', bindLoading: 'Loading libraries…', bindErrorLoad: 'Could not load libraries', bindSaveFailed: 'Could not save the library selection',
      bindSelectedTitle: 'This conversation uses semantic library “{name}”; it is added to the conversation context automatically', bindHint: 'Choose a semantic library for this conversation to guide SQL and data analysis',
      scopeUser: 'Mine',
      searchPlaceholder: 'Search', searchLabel: 'Search semantic libraries', clearSearch: 'Clear search',
      new: 'New', newLibraryTitle: 'New semantic library', newLibraryAria: 'New semantic library',
      copyContext: 'Copy as conversation context', copyReference: 'Copy semantic library reference', editLibrary: 'Edit semantic library',
      moreActions: 'More actions', menuExportMd: 'Export Markdown', menuExportJson: 'Export JSON',
      menuCopyId: 'Copy library ID', menuDelete: 'Delete semantic library',
      noDescription: 'No description yet', descTitle: 'Library description', editDesc: 'Edit library description',
      save: 'Save', cancel: 'Cancel', saving: 'Saving…', delete: 'Delete', deleting: 'Deleting…',
      close: 'Close', create: 'Create', creating: 'Creating…',
      tables: 'Tables', addTable: 'Add table', addTableShort: 'Add table',
      colName: 'Name', colTableName: 'Table name', colDbName: 'Database', colDescription: 'Description', colTags: 'Tags',
      fieldCountPill: '{count} fields', scorePill: '{score} pts',
      qualityTitle: 'Quality score: annotation completeness, out of 10',
      qualityHint: 'Quality score {score} / 10 measures annotation completeness: table description, tags, database/table name, field descriptions, and aliases or examples.',
      noTablesTitle: 'No tables yet', noTablesBody: 'Capture the tables people ask about, with their grain, definitions and field meanings.',
      emptyTitle: 'No semantic libraries yet', emptyBody: 'Capture commonly used tables, field definitions and business slang in a semantic library, then reference it in conversation.',
      emptyTip: 'You can also tell the agent: save the definitions we just confirmed to the semantic layer.',
      noSearchTitle: 'No matching semantic libraries', noSearchBody: 'Try another keyword, or clear the search to see every library in this scope.',
      clearSearchAction: 'Clear search', sidebarEmpty: 'No semantic libraries', sidebarNoMatch: 'No matches',
      loadErrorTitle: 'Could not load the semantic layer', retry: 'Retry', loading: 'Loading semantic layer…', loadingShort: 'Loading…',
      errorUnauthorized: 'Your sign-in has expired. Reopen this window.', errorRequest: 'Request failed ({status})', errorGeneric: 'Something went wrong. Try again.',
      errorInvalidInput: 'Some input is invalid. Check required fields, lengths and formats, then try again.', errorDuplicate: 'That name is already in use. Choose another name, table name or field name.', errorNotFound: 'This item no longer exists. It may have been deleted; refresh and try again.', errorCorrupt: 'The semantic knowledge file is damaged. Reading stopped to protect the original data.', errorPayloadTooLarge: 'The request is too large.', errorUnsupportedMediaType: 'Unsupported request format.', errorForbidden: 'You do not have permission to do that.',
      tableRowSummary: '{name}; table name {tableName}; database {database}; description {description}; connection {connection}; tags {tags}', toastSavedStale: 'Saved, but the list could not refresh. Reopen the page to see the change.',
      nameRequired: 'Name is required', fieldNameRequired: 'Field name is required', referenceText: 'Refer to semantic library “{name}” (id: {id})',
      libraryName: 'Library name', libraryNamePlaceholder: 'e.g. Sales semantic library',
      libraryDesc: 'Description', libraryDescPlaceholder: 'What questions is this library for? Which business slang, aliases and definitions does it cover?',
      createLibrary: 'New semantic library', editLibraryTitle: 'Edit semantic library',
      createTableTitle: 'Add table', editTableTitle: 'Edit table',
      tableDisplayName: 'Name', tableDisplayNamePlaceholder: 'e.g. Order details',
      tablePhysicalName: 'Table name', tablePhysicalNamePlaceholder: 'e.g. dwd_order_detail',
      tableDatabase: 'Database', tableDatabasePlaceholder: 'e.g. dwd',
      tableDesc: 'Description', tableDescPlaceholder: 'What does this table store, what is one row, and which questions is it good for?',
      tableTags: 'Tags', tableTagsPlaceholder: 'Comma-separated, e.g. dola, orders, core', tableTagsHint: 'Separate with commas; up to 20 tags.',
      addFieldTitle: 'Add field', editFieldTitle: 'Edit field', fieldsTitle: 'Fields',
      fieldName: 'Field name', fieldNamePlaceholder: 'e.g. gmv',
      fieldType: 'Type', fieldTypePlaceholder: 'e.g. decimal(18,2)',
      fieldDesc: 'Business meaning', fieldDescPlaceholder: 'How is it calculated, what is included or excluded? e.g. Paid GMV, excluding refunds.',
      fieldAlias: 'Alias / business slang', fieldAliasPlaceholder: 'e.g. GMV, turnover',
      fieldExample: 'Example value', fieldExamplePlaceholder: 'e.g. 1280.50',
      backToTables: 'Back to tables', editTable: 'Edit table', deleteTable: 'Delete table',
      addField: 'Add field', edit: 'Edit', editField: 'Edit field',
      colFieldName: 'Field', colFieldType: 'Type', colFieldMeaning: 'Business meaning', colFieldAlias: 'Alias', colFieldExample: 'Example', colActions: 'Actions',
      noFieldsTitle: 'No fields yet', noFieldsBody: 'Document the business meaning, alias and example value to raise the quality score.',
      openTableAria: 'View and edit table {name}', editFieldAria: 'Edit field {name}', deleteFieldAria: 'Delete field {name}',
      editTableAria: 'Edit table {name}', deleteTableAria: 'Delete table {name}', deleteTableButton: 'Delete table',
      deleteLibraryConfirmTitle: 'Delete semantic library',
      deleteLibraryConfirmBody: 'Delete semantic library “{name}”? Its {count} tables and every field definition will be permanently removed.',
      deleteTableConfirmTitle: 'Delete table', deleteTableConfirmBody: 'Delete table “{name}”? Its field definitions will also be permanently removed.',
      deleteFieldConfirmTitle: 'Delete field', deleteFieldConfirmBody: 'Delete field “{name}”? Its meaning, alias and example value will also be permanently removed.',
      toastLibraryCreated: 'Created semantic library “{name}”', toastLibraryUpdated: 'Library changes saved', toastLibraryDeleted: 'Deleted semantic library “{name}”',
      toastTableCreated: 'Added table “{name}”. Add its fields next.', toastTableUpdated: 'Table changes saved', toastTableDeleted: 'Deleted table “{name}”',
      toastFieldCreated: 'Added field “{name}”', toastFieldUpdated: 'Field changes saved', toastFieldDeleted: 'Deleted field “{name}”',
      toastDescSaved: 'Description saved', toastCopiedContext: 'Semantic context copied. Paste it into the conversation.', toastCopiedReference: 'Semantic library reference copied',
      toastCopiedId: 'Library ID copied', toastExported: 'Exported {name}', toastCopyFailed: 'Copy failed. Select the text and copy it manually.', toastExportFailed: 'Export failed: {message}',
      navLibraries: 'Semantic libraries', navConnections: 'Database connections', connectionsTitle: 'Database connections',
      connectionsEmptyTitle: 'No database connections yet', connectionsEmptyBody: 'Configure a MySQL, PostgreSQL or SQLite connection, link tables to a semantic library, then let the agent query them or run read-only SQL yourself.',
      connectionsSideHint: 'Manage database connections here, then link tables in a semantic library and query the data.',
      newConnection: 'New connection', newConnectionTitle: 'New database connection', editConnectionTitle: 'Edit database connection',
      connButton: 'Database connections', connButtonTitle: 'Add or manage database connections', connManagerHint: 'Connection settings stay on this machine; passwords are kept in the DSH credential service and never shown.', connAdd: 'Add database connection',
      connectionName: 'Connection name', connectionNamePlaceholder: 'e.g. Read-only warehouse', connectionDescription: 'Purpose', connectionDescriptionPlaceholder: 'e.g. Read-only production database for order analysis',
      connectionKind: 'Database type', connectionHost: 'Host', connectionHostPlaceholder: 'e.g. db.internal or 127.0.0.1', connectionPort: 'Port', connectionPortPlaceholder: '3306',
      connectionUser: 'User', connectionUserPlaceholder: 'Prefer a read-only account', connectionPassword: 'Password', connectionPasswordPlaceholderNew: 'Database password (optional)', connectionPasswordPlaceholderEdit: 'Leave blank to keep current password',
      connectionDatabase: 'Database', connectionDatabasePlaceholder: 'e.g. dwd', connectionFilePath: 'SQLite file path', connectionFilePathPlaceholder: 'e.g. /Users/me/data/shop.sqlite',
      connectionFilePathHint: 'Use an absolute path, or one relative to DSH_HOME/semantic-layer. Opened read-only; no new file is created.', connectionSsl: 'Use TLS (certificate not verified)',
      connectionPasswordSaved: 'The password is stored in the DSH credential service. It is never shown or written to the knowledge file.', connectionPasswordNotSaved: 'No password saved yet.', clearSavedPassword: 'Clear saved password', connectionKindLocked: 'The database type cannot be changed after creation.',
      connectionFilePathRequired: 'Enter the SQLite database file path', connectionHostRequired: 'Enter the host', connectionUserRequired: 'Enter the user name', connectionDatabaseRequired: 'Enter the database name', connectionPortInvalid: 'Port must be an integer from 1 to 65535',
      connectionCreate: 'Save and create', connectionEditing: 'Save changes', connectionSaving: 'Saving…',
      connTest: 'Test connection', connTesting: 'Testing…', connTestOk: 'Connection test passed', connTestFailed: 'Connection test failed. See the error on the card.',
      connStatusOk: 'Connected', connStatusError: 'Connection failed', connStatusUntested: 'Not tested', connTestedAt: 'Tested at {time}', connPasswordSavedShort: 'Saved', connPasswordNone: 'Not set', connLinkedTables: 'Linked tables', connLinkedCount: '{count}', connLastMessage: 'Error',
      toastConnectionCreated: 'Created database connection “{name}”', toastConnectionUpdated: 'Database connection changes saved', toastConnectionDeleted: 'Deleted database connection “{name}”',
      deleteConnectionConfirmTitle: 'Delete database connection', deleteConnectionConfirmBody: 'Delete database connection “{name}”? Its configuration and saved password will be permanently removed.', deleteConnectionButton: 'Delete connection',
      errorInUse: 'This connection is used by one or more tables. Unlink those tables first.', errorNoCredentials: 'This DSH installation does not provide a credential service, so the database password cannot be saved.', errorQueryRejected: 'Only one read-only SELECT or WITH query is allowed. Writes, DDL, multiple statements and executable comments are rejected.', errorQueryFailed: 'Query failed: {detail}', errorDbUnavailable: 'Could not connect to the database: {detail}', errorQueryTimeout: 'The query timed out. Narrow its scope or add filters and try again.', errorNoDriver: 'Database driver unavailable: {detail}',
      tableConnection: 'Database connection', tableConnectionHint: 'Choose the connection used for SQL queries; after saving, query this table from its detail page or the SQL console.', tableNoConnection: 'Not linked for now', tableConnectionNone: 'No database connection linked', linkToQuery: 'Query data',
      pickTableFromConnection: 'Pick a table from the connection', pickTablePlaceholder: 'Choose a table or view to add', pickTableLoading: 'Fetching tables…', pickTableEmpty: 'No tables or views found on this connection', pickTableError: 'Could not fetch tables: {message}', pickTableRetry: 'Retry', pickTableHint: '{count} tables/views fetched. Choosing one fills the table name; you can still edit it.', pickTableViewSuffix: 'view',
      sqlConsole: 'SQL query', sqlConsoleTitle: 'SQL query', sqlBack: 'Back to semantic library', sqlConsoleHint: 'Use the tables and field definitions captured in this semantic library to write read-only SQL for analysis. Queries run on the server and return at most 500 rows.',
      sqlConnection: 'Database connection', sqlConnectionPlaceholder: 'Choose a database connection', sqlMaxRows: 'Row limit', sqlEditorLabel: 'Read-only SQL', sqlPlaceholder: 'SELECT * FROM ... LIMIT 100', sqlRun: 'Run query', sqlRunning: 'Running…', sqlNoConnection: 'Choose a database connection first', sqlNoSql: 'Enter a SQL query',
      sqlNoConnectionsTitle: 'No database connections available', sqlNoConnectionsBody: 'Configure a database connection first, then run read-only SQL queries here.', sqlNoLinkedTables: 'This semantic library has no tables linked to this connection yet.', sqlLinkedTables: 'Tables in this library on this connection', sqlUseTable: 'Use query template: {name}',
      sqlReadOnlyNote: 'Read-only · single SELECT / WITH · up to 500 rows · 15s timeout', sqlResultTitle: 'Results', sqlResultMeta: '{rows} rows · {ms} ms', sqlResultTruncated: 'Result exceeded the limit; showing the first {limit} rows only', sqlResultEmpty: 'Query succeeded and returned no rows.', sqlResultColumns: '{count} columns',
      sqlCopyResult: 'Copy results', sqlExportCsv: 'Export CSV', sqlCopied: 'Query results copied', sqlNoResult: 'Run a query to see results here.', sqlRowLimitError: 'The row limit must be an integer from 1 to 500', sqlReadOnlyBadge: 'Read-only', sqlResultRows: '{count} rows',
      dbKindMysql: 'MySQL', dbKindPostgres: 'PostgreSQL', dbKindSqlite: 'SQLite',
      charCount: '{count} / 2000',
    }

    const CSS = `
.sl-page { height:100%; min-height:0; display:flex; overflow:hidden; position:relative; box-sizing:border-box;
  background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary);
  font-family:inherit; font-size:14px; line-height:1.5; font-weight:400; -webkit-font-smoothing:antialiased; }
.sl-page *, .sl-page *::before, .sl-page *::after { box-sizing:border-box; }
.sl-page button, .sl-page input, .sl-page textarea, .sl-modal button, .sl-modal input, .sl-modal textarea { font-family:inherit; }
.sl-page button:focus-visible, .sl-modal button:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sl-page input:focus-visible, .sl-page textarea:focus-visible, .sl-modal input:focus-visible, .sl-modal textarea:focus-visible { outline:none; }

/* inner sidebar */
.sl-side { width:256px; flex:none; min-height:0; display:flex; flex-direction:column; overflow:hidden; border-right:1px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-base); }
.sl-side-search { display:flex; align-items:center; gap:8px; padding:12px 14px 8px; flex:none; }
.sl-search { position:relative; flex:1; min-width:0; }
.sl-search-icon { position:absolute; left:9px; top:50%; transform:translateY(-50%); color:var(--dsw-alias-label-secondary); pointer-events:none; }
.sl-search input { width:100%; height:34px; padding:0 28px 0 31px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13px; line-height:20px; outline:none; }
.sl-search input::placeholder { color:var(--dsw-alias-label-secondary); opacity:.82; }
.sl-search input:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-search input::-webkit-search-cancel-button { -webkit-appearance:none; display:none; }
.sl-search-clear { position:absolute; right:3px; top:50%; transform:translateY(-50%); display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.sl-search-clear:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-square-btn { flex:none; width:34px; height:34px; display:inline-flex; align-items:center; justify-content:center; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); cursor:pointer; }
.sl-square-btn:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-lib-list { flex:1; min-height:0; overflow-y:auto; padding:4px 10px 16px; display:flex; flex-direction:column; gap:2px; }
.sl-lib { width:100%; height:38px; flex:none; display:flex; align-items:center; gap:7px; padding:0 10px; border:0; border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); text-align:left; font-size:14px; line-height:20px; cursor:pointer; }
.sl-lib:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-lib[aria-current="true"] { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-base)); font-weight:600; }
.sl-lib-chevron { color:var(--dsw-alias-label-secondary); }
.sl-lib[aria-current="true"] .sl-lib-chevron { color:var(--dsw-alias-label-primary); }
.sl-lib-glyph { color:var(--dsw-alias-label-secondary); }
.sl-lib-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sl-side-empty { padding:22px 12px; color:var(--dsw-alias-label-secondary); font-size:13px; text-align:center; }

/* main column */
.sl-main { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; overflow:hidden; background:var(--dsw-alias-bg-base); }
.sl-topbar { flex:none; display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding:18px 28px 10px; position:relative; z-index:20; }
.sl-title { margin:0; padding-top:3px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:20px; line-height:28px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sl-topbar-actions { flex:none; display:flex; align-items:center; gap:4px; }
.sl-new-btn { height:32px; display:inline-flex; align-items:center; gap:4px; padding:0 12px 0 9px; margin-right:5px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); font-size:13px; line-height:20px; font-weight:500; cursor:pointer; white-space:nowrap; }
.sl-new-btn:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-icon-btn { width:30px; height:30px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:7px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.sl-icon-btn:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-icon-btn:disabled { opacity:.45; cursor:default; }
.sl-menu-wrap { position:relative; display:inline-flex; }
.sl-menu { position:absolute; top:calc(100% + 6px); right:0; min-width:180px; padding:6px; border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-overlay); z-index:40; }
.sl-menu-item { width:100%; display:flex; align-items:center; gap:8px; padding:8px 10px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font-size:13px; line-height:18px; text-align:left; white-space:nowrap; cursor:pointer; }
.sl-menu-item:hover, .sl-menu-item:focus-visible { background:var(--dsw-alias-bg-layer-2); outline:none; }
.sl-menu-item--danger { color:var(--dsw-alias-state-error-primary); }
.sl-menu-sep { height:1px; margin:5px 4px; background:var(--dsw-alias-border-l2); }
.sl-content { flex:1; min-height:0; overflow-y:auto; padding:6px 28px 52px; }

/* sections */
.sl-section { margin-bottom:22px; }
.sl-section-head { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:32px; margin-bottom:10px; }
.sl-section-left { display:flex; align-items:center; gap:2px; min-width:0; }
.sl-section-toggle { display:inline-flex; align-items:center; gap:7px; padding:4px 6px 4px 2px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font-size:14px; line-height:20px; font-weight:600; cursor:pointer; }
.sl-section-toggle:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-section-toggle .sl-chevron { color:var(--dsw-alias-label-secondary); }
.sl-section-count { color:var(--dsw-alias-label-secondary); font-weight:500; }
.sl-inline-edit { width:26px; height:26px; }
.sl-link-btn { display:inline-flex; align-items:center; gap:4px; height:28px; padding:0 8px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; font-weight:500; cursor:pointer; white-space:nowrap; }
.sl-link-btn:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-overview { min-height:52px; padding:13px 16px; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-base); }
.sl-overview p { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:14px; line-height:22px; color:var(--dsw-alias-label-primary); }
.sl-overview p.sl-placeholder { color:var(--dsw-alias-label-secondary); }
.sl-desc-edit:focus-within { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-desc-edit textarea { display:block; width:100%; min-height:96px; padding:0; border:0; background:transparent; color:var(--dsw-alias-label-primary); font-size:14px; line-height:22px; resize:vertical; outline:none; }
.sl-desc-edit textarea::placeholder { color:var(--dsw-alias-label-secondary); }
.sl-desc-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:10px; padding-top:10px; border-top:1px solid var(--dsw-alias-border-l1); }
.sl-desc-count { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-variant-numeric:tabular-nums; }
.sl-desc-error { margin:0 0 8px; color:var(--dsw-alias-state-error-primary); font-size:12.5px; line-height:18px; }
.sl-inline-btns { display:flex; align-items:center; gap:8px; }

/* buttons */
.sl-btn { height:34px; display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:0 14px; border:1px solid transparent; border-radius:8px; font-size:13.5px; line-height:20px; font-weight:500; white-space:nowrap; cursor:pointer; }
.sl-btn:disabled { opacity:.5; cursor:default; }
.sl-btn--primary { background:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); }
.sl-btn--primary:hover:not(:disabled) { opacity:.88; }
.sl-btn--secondary { background:transparent; border-color:var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); }
.sl-btn--secondary:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.sl-btn--ghost-danger { background:transparent; color:var(--dsw-alias-state-error-primary); }
.sl-btn--ghost-danger:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.sl-btn--danger { background:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-bg-base); }
.sl-btn--danger:hover:not(:disabled) { opacity:.88; }
.sl-btn--small { height:30px; padding:0 11px; font-size:13px; }

/* table list */
.sl-table-scroll { overflow-x:auto; }
.sl-table { --sl-cols: minmax(160px,1.2fr) minmax(140px,1fr) minmax(100px,.8fr) minmax(190px,1.5fr) minmax(160px,auto); min-width:780px; }
.sl-table-head, .sl-table-row { display:grid; grid-template-columns:var(--sl-cols); column-gap:16px; align-items:center; padding:0 16px; }
.sl-table-head { min-height:40px; border-radius:8px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; font-weight:500; }
.sl-table-row { width:100%; min-height:64px; padding-top:12px; padding-bottom:12px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1); border-radius:0; background:transparent; color:var(--dsw-alias-label-primary); text-align:left; font-size:13.5px; line-height:20px; cursor:pointer; }
.sl-table-row:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 65%, transparent); }
.sl-table-row:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:-2px; border-radius:8px; }
.sl-cell-name { display:flex; align-items:center; gap:8px; min-width:0; font-weight:500; }
.sl-cell-name span { min-width:0; overflow-wrap:anywhere; }
.sl-cell-icon { color:var(--dsw-alias-label-secondary); }
.sl-cell-mono { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; line-height:19px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-cell-desc { color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-cell-desc.sl-empty-val, .sl-cell-mono.sl-empty-val { color:var(--dsw-alias-label-secondary); opacity:.65; }
.sl-cell-tags { display:flex; flex-wrap:wrap; align-items:center; gap:6px; min-width:0; }
.sl-pill { display:inline-flex; align-items:center; height:24px; padding:0 9px; border-radius:6px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-weight:500; white-space:nowrap; font-variant-numeric:tabular-nums; }
.sl-pill--score[data-warn="true"] { color:var(--dsw-alias-state-warn-primary); }
.sl-empty-inline { display:flex; flex-direction:column; align-items:center; text-align:center; padding:32px 20px; border:1px dashed var(--dsw-alias-border-l2); border-radius:12px; }
.sl-empty-inline-icon { display:inline-flex; align-items:center; justify-content:center; width:42px; height:42px; margin-bottom:10px; border-radius:12px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); }
.sl-empty-inline h3 { margin:0 0 4px; font-size:14px; line-height:22px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sl-empty-inline p { margin:0 0 14px; max-width:420px; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; }

/* detail view */
.sl-back { display:inline-flex; align-items:center; gap:5px; height:28px; margin:0 0 6px -6px; padding:0 8px 0 5px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; cursor:pointer; }
.sl-back:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-detail-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:16px; }
.sl-detail-titleline { display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-width:0; }
.sl-detail-titleline h2 { margin:0 4px 0 0; font-size:19px; line-height:28px; font-weight:600; overflow-wrap:anywhere; }
.sl-detail-titleline h2:focus { outline:none; }
.sl-detail-sub { margin:8px 0 0; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:19px; }
.sl-detail-actions { display:flex; align-items:center; gap:6px; flex:none; }
.sl-meta-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:1px; margin-bottom:24px; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; overflow:hidden; background:var(--dsw-alias-border-l2); }
.sl-meta-item { min-width:0; padding:12px 15px; background:var(--dsw-alias-bg-base); }
.sl-meta-item--wide { grid-column:1 / -1; }
.sl-meta-item dt { margin:0 0 4px; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-weight:500; }
.sl-meta-item dd { margin:0; color:var(--dsw-alias-label-primary); font-size:13.5px; line-height:20px; overflow-wrap:anywhere; white-space:pre-wrap; }
.sl-meta-item dd.sl-meta-empty { color:var(--dsw-alias-label-secondary); }
.sl-meta-code { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; }
.sl-meta-tags { display:flex; flex-wrap:wrap; gap:6px; }
.sl-fields-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:10px; }
.sl-fields-head h3 { margin:0; font-size:14px; line-height:20px; font-weight:600; }
.sl-fields-head .sl-section-count { margin-left:5px; font-weight:500; }
.sl-field-table { --sl-cols: minmax(140px,.9fr) minmax(105px,.7fr) minmax(210px,1.7fr) minmax(100px,.7fr) minmax(110px,.8fr) 64px; min-width:830px; }
.sl-field-table .sl-table-row { cursor:default; min-height:56px; }
.sl-field-table .sl-table-row:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 45%, transparent); }
.sl-field-name { padding:0; border:0; background:transparent; color:var(--dsw-alias-label-primary); font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; line-height:19px; font-weight:600; text-align:left; cursor:pointer; overflow-wrap:anywhere; }
.sl-field-name:hover { text-decoration:underline; text-underline-offset:3px; }
.sl-field-type { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-field-meaning { color:var(--dsw-alias-label-primary); white-space:pre-wrap; overflow-wrap:anywhere; }
.sl-row-actions { display:flex; align-items:center; justify-content:flex-end; gap:1px; }
.sl-row-actions .sl-icon-btn { width:27px; height:27px; }
.sl-row-actions .sl-icon-btn--danger:hover { color:var(--dsw-alias-state-error-primary); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }

/* empty / loading / error states */
.sl-center-state { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:28px 28px 64px; }
.sl-empty-art { margin-bottom:16px; color:var(--dsw-alias-label-secondary); }
.sl-center-state h2 { margin:0 0 6px; font-size:17px; line-height:26px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sl-center-state p { margin:0 0 18px; max-width:420px; color:var(--dsw-alias-label-secondary); font-size:13.5px; line-height:22px; }
.sl-empty-tip { margin:18px 0 0 !important; font-size:12.5px !important; color:var(--dsw-alias-label-secondary) !important; opacity:.9; max-width:460px !important; }
.sl-state-error { color:var(--dsw-alias-state-error-primary); }
.sl-spin { animation:sl-spin .85s linear infinite; }
@keyframes sl-spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .sl-spin { animation:none; } .sl-toast { animation:none; } }

/* menu */
.sl-actions-sep { width:1px; height:18px; margin:0 3px; background:var(--dsw-alias-border-l2); }

/* modal (portalled) */
.sl-modal-overlay { position:fixed; inset:0; z-index:1000; display:flex; align-items:center; justify-content:center; padding:24px 16px; background:color-mix(in srgb, var(--dsw-alias-bg-base) 68%, transparent); backdrop-filter:blur(3px); }
.sl-modal.sl-modal--wide { width:min(680px, 100%); }
.sl-conn-manager-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; }
.sl-conn-manager-head p { margin:0; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:19px; }
.sl-modal { width:min(500px, 100%); max-height:calc(100vh - 48px); overflow-y:auto; padding:22px 24px 20px; border:1px solid var(--dsw-alias-border-l2); border-radius:14px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); box-sizing:border-box; }
.sl-modal * { box-sizing:border-box; }
.sl-modal-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
.sl-modal-head h2 { margin:0; font-size:17px; line-height:24px; font-weight:600; }
.sl-modal-close { width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.sl-modal-close:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-modal p.sl-modal-text { margin:0 0 18px; color:var(--dsw-alias-label-secondary); font-size:13.5px; line-height:22px; overflow-wrap:anywhere; }
.sl-field { display:flex; flex-direction:column; gap:6px; margin-bottom:14px; min-width:0; }
.sl-field-row { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
.sl-field label, .sl-field-label { color:var(--dsw-alias-label-primary); font-size:13px; line-height:18px; font-weight:500; }
.sl-req { color:var(--dsw-alias-state-error-primary); margin-left:3px; }
.sl-field input, .sl-field textarea { width:100%; padding:8px 10px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13.5px; line-height:20px; }
.sl-field input { height:36px; }
.sl-field textarea { min-height:82px; resize:vertical; }
.sl-field input::placeholder, .sl-field textarea::placeholder { color:var(--dsw-alias-label-secondary); opacity:.72; }
.sl-field input:focus, .sl-field textarea:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-field input.sl-mono { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; }
.sl-hint { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
.sl-field-error { color:var(--dsw-alias-state-error-primary); font-size:12px; line-height:18px; }
.sl-field select.sl-select { width:100%; height:36px; padding:0 10px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13.5px; line-height:20px; outline:none; }
.sl-field select.sl-select:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-remote-error { display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--dsw-alias-state-error-primary); font-size:12px; line-height:18px; overflow-wrap:anywhere; }
.sl-remote-error .sl-link-btn { flex:none; color:inherit; }
.sl-secret-note { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin:0 0 12px; padding:8px 10px; border:1px solid var(--dsw-alias-border-l1); border-radius:8px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
.sl-secret-plain { margin:-4px 0 12px; }
.sl-form-error { margin:0 0 12px; padding:8px 10px; border:1px solid var(--dsw-alias-state-error-primary); border-radius:8px; background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color:var(--dsw-alias-state-error-primary); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; }
.sl-modal-foot { display:flex; align-items:center; justify-content:flex-end; gap:8px; margin-top:18px; }
.sl-seg { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:4px; padding:3px; border-radius:10px; background:var(--dsw-alias-bg-layer-2); }
.sl-seg-btn { height:30px; padding:0 6px; border:1px solid transparent; border-radius:7px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; font-weight:500; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sl-seg-btn:hover { color:var(--dsw-alias-label-primary); }
.sl-seg-btn[aria-checked="true"] { background:var(--dsw-alias-bg-base); border-color:var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); font-weight:600; }

/* toast */
.sl-toast { position:absolute; left:50%; bottom:26px; transform:translateX(-50%); z-index:100; max-width:min(520px, 78%); padding:9px 16px; border-radius:999px; background:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); font-size:13px; line-height:19px; font-weight:500; text-align:center; animation:sl-toast-in .18s ease-out; pointer-events:none; }
.sl-toast[data-kind="error"] { background:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-bg-base); }
@keyframes sl-toast-in { from { opacity:0; transform:translate(-50%, 6px); } to { opacity:1; transform:translate(-50%, 0); } }


/* database connections */
.sl-conn-list { display:flex; flex-direction:column; gap:10px; }
.sl-conn-card { border:1px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-base); padding:14px 16px; }
.sl-conn-card[aria-current="true"] { border-color:var(--dsw-alias-brand-primary); }
.sl-conn-card-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.sl-conn-card-name { display:flex; align-items:center; gap:8px; min-width:0; font-size:14px; line-height:22px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sl-conn-card-name span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sl-conn-card-meta { margin:4px 0 0; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; }
.sl-conn-card-actions { display:flex; align-items:center; gap:6px; flex:none; }
.sl-status { display:inline-flex; align-items:center; gap:5px; height:22px; padding:0 8px; border-radius:999px; font-size:12px; line-height:18px; font-weight:500; white-space:nowrap; }
.sl-status--ok { color:var(--dsw-alias-state-success-primary); background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }
.sl-status--error { color:var(--dsw-alias-state-error-primary); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.sl-status--idle { color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-bg-layer-2); }
.sl-status-dot { width:6px; height:6px; border-radius:50%; background:currentColor; }
.sl-status-dot--ok { background:var(--dsw-alias-state-success-primary); }
.sl-status-dot--error { background:var(--dsw-alias-state-error-primary); }
.sl-side-new { width:100%; margin:0; height:34px; justify-content:center; }
.sl-conn-detail { margin-bottom:18px; }
.sl-conn-detail-head { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:12px; }
.sl-conn-detail-title { display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-width:0; }
.sl-conn-detail-title h2 { margin:0; font-size:19px; line-height:28px; font-weight:600; overflow-wrap:anywhere; }
.sl-conn-detail-desc { margin:4px 0 0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; overflow-wrap:anywhere; }
.sl-conn-detail-actions { display:flex; align-items:center; gap:6px; flex:none; flex-wrap:wrap; }
.sl-conn-error { margin:0 0 12px; padding:9px 11px; border:1px solid var(--dsw-alias-state-error-primary); border-radius:8px; background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color:var(--dsw-alias-state-error-primary); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; }
.sl-conn-linked { margin-top:6px; }
.sl-conn-linked h3 { margin:0 0 8px; font-size:13.5px; line-height:20px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sl-conn-linked .sl-section-count { font-weight:500; }
.sl-linked-table { display:inline-flex; align-items:center; gap:6px; height:28px; margin:0 6px 6px 0; padding:0 9px; border:1px solid var(--dsw-alias-border-l2); border-radius:7px; background:transparent; color:var(--dsw-alias-label-primary); font-size:12.5px; line-height:18px; cursor:pointer; }
.sl-linked-table:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-linked-table em { font-style:normal; color:var(--dsw-alias-label-secondary); }
.sl-pill--conn { gap:4px; color:var(--dsw-alias-label-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-base)); border:1px solid var(--dsw-alias-border-l2); }
.sl-check { display:flex; align-items:center; gap:8px; font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary); }
.sl-check input { width:15px; height:15px; margin:0; accent-color:var(--dsw-alias-brand-primary); }
.sl-kind-row { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
.sl-kind-btn { height:34px; padding:0 6px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; font-weight:500; cursor:pointer; }
.sl-kind-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-kind-btn[aria-checked="true"] { border-color:var(--dsw-alias-brand-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-base)); color:var(--dsw-alias-label-primary); font-weight:600; }
.sl-kind-btn:disabled { opacity:.55; cursor:default; }
.sl-kind-btn[aria-checked="true"]:disabled { opacity:1; }
.sl-clear-secret { display:inline-flex; align-items:center; gap:6px; color:var(--dsw-alias-label-secondary); font-size:12.5px; cursor:pointer; }

/* SQL console */
.sl-sql-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-bottom:4px; }
.sl-sql-title { display:flex; align-items:center; gap:8px; }
.sl-sql-title h2 { margin:0; font-size:19px; line-height:28px; font-weight:600; }
.sl-sql-hint { margin:0 0 14px; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; }
.sl-sql-card { padding:14px 16px; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-base); margin-bottom:16px; }
.sl-sql-controls { display:flex; flex-wrap:wrap; align-items:flex-end; gap:12px; margin-bottom:12px; }
.sl-sql-control { display:flex; flex-direction:column; gap:5px; min-width:0; }
.sl-sql-control--grow { flex:1 1 240px; }
.sl-sql-control--rows { width:108px; flex:none; }
.sl-sql-control label { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-weight:500; }
.sl-sql-control select, .sl-sql-control input { height:34px; width:100%; padding:0 9px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13px; line-height:20px; outline:none; }
.sl-sql-control select:focus, .sl-sql-control input:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-sql-editor { display:block; width:100%; min-height:170px; padding:11px 12px; border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; line-height:20px; resize:vertical; outline:none; tab-size:2; }
.sl-sql-editor:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-sql-editor::placeholder { color:var(--dsw-alias-label-secondary); opacity:.72; }
.sl-sql-templates { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:10px 0 0; }
.sl-sql-templates-label { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; margin-right:2px; }
.sl-sql-template { height:26px; padding:0 8px; border:1px solid var(--dsw-alias-border-l2); border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font-size:12px; line-height:18px; cursor:pointer; }
.sl-sql-template:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-sql-foot { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-top:12px; }
.sl-sql-note { display:inline-flex; align-items:center; gap:6px; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
.sl-sql-error { margin:0 0 14px; padding:9px 11px; border:1px solid var(--dsw-alias-state-error-primary); border-radius:8px; background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color:var(--dsw-alias-state-error-primary); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; white-space:pre-wrap; }
.sl-result { border:1px solid var(--dsw-alias-border-l2); border-radius:12px; overflow:hidden; background:var(--dsw-alias-bg-base); }
.sl-result-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:11px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sl-result-title { display:flex; flex-wrap:wrap; align-items:center; gap:8px; font-size:13.5px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sl-result-meta { color:var(--dsw-alias-label-secondary); font-size:12px; font-weight:400; font-variant-numeric:tabular-nums; }
.sl-result-actions { display:flex; align-items:center; gap:6px; }
.sl-result-warn { padding:8px 14px; color:var(--dsw-alias-state-warn-primary); font-size:12.5px; line-height:19px; border-bottom:1px solid var(--dsw-alias-border-l1); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); }
.sl-result-scroll { max-height:420px; overflow:auto; }
.sl-result-table { width:max-content; min-width:100%; border-collapse:collapse; font-size:12.5px; line-height:19px; }
.sl-result-table th { position:sticky; top:0; z-index:1; padding:8px 12px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); text-align:left; font-weight:600; white-space:nowrap; border-bottom:1px solid var(--dsw-alias-border-l2); }
.sl-result-table th .sl-result-col-type { display:block; color:var(--dsw-alias-label-secondary); font-weight:400; font-size:11px; opacity:.78; }
.sl-result-table td { padding:7px 12px; border-bottom:1px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-primary); vertical-align:top; max-width:420px; white-space:pre-wrap; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
.sl-result-table tr:last-child td { border-bottom:0; }
.sl-result-table tbody tr:hover td { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 45%, transparent); }
.sl-result-null { color:var(--dsw-alias-label-secondary); font-style:italic; }
.sl-sql-placeholder { display:flex; flex-direction:column; align-items:center; text-align:center; padding:30px 20px; border:1px dashed var(--dsw-alias-border-l2); border-radius:12px; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; }
.sl-sql-placeholder .sl-empty-inline-icon { margin-bottom:8px; }
.sl-sql-running { display:inline-flex; align-items:center; justify-content:center; gap:6px; }

@media (max-width: 780px) {
  .sl-side { width:212px; }
  .sl-topbar { padding:16px 18px 8px; }
  .sl-content { padding:6px 18px 44px; }
}
@media (max-width: 560px) {
  .sl-side { width:168px; }
  .sl-field-row { grid-template-columns:1fr; gap:0; }
  .sl-detail-head { flex-direction:column; }
  .sl-meta-grid { grid-template-columns:1fr; }
}
`


    const SEAT_CSS = `
.sl-bind { display:inline-flex; align-items:center; gap:1px; min-width:0; max-width:230px; height:28px; padding:0 2px 0 7px; border-radius:7px; color:var(--dsw-alias-label-secondary); background:transparent; transition:background-color .12s ease; }
.sl-bind:hover { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); }
.sl-bind[data-bound="true"] { color:var(--dsw-alias-label-primary); background:transparent; }
.sl-bind[data-bound="true"]:hover { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); }
.sl-bind-icon { flex:none; display:inline-flex; align-items:center; justify-content:center; }
.sl-bind-wrap { position:relative; display:inline-flex; align-items:center; min-width:0; }
.sl-bind-select { appearance:none; -webkit-appearance:none; height:28px; max-width:178px; min-width:0; margin:0; padding:0 21px 0 5px; border:0; outline:none; background:transparent; color:inherit; font-family:inherit; font-size:13px; line-height:20px; font-weight:500; text-overflow:ellipsis; white-space:nowrap; cursor:pointer; }
.sl-bind-select:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; border-radius:5px; }
.sl-bind-select:disabled { opacity:.6; cursor:default; }
.sl-bind-chevron { position:absolute; right:2px; top:50%; transform:translateY(-50%); pointer-events:none; display:inline-flex; }
.sl-bind-error { max-width:170px; margin-left:4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-state-error-primary); font-size:12px; line-height:18px; }
.sl-bind-retry { height:24px; padding:0 7px; margin-left:2px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; cursor:pointer; }
.sl-bind-retry:hover { background:var(--dsw-alias-bg-layer-2); }
`

    /* ------------------------------------------------------------------ */
    /* icons                                                               */
    /* ------------------------------------------------------------------ */
    function Icon({ name, size = 16 }) {
      const common = {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false', style: { display: 'block', flex: 'none' },
      }
      let children
      switch (name) {
        case 'plus': children = [h('path', { key: 'p', d: 'M8 3.2v9.6M3.2 8h9.6' })]; break
        case 'search': children = [h('circle', { key: 'c', cx: 7, cy: 7, r: 4.1 }), h('path', { key: 'p', d: 'M10.1 10.1L13.2 13.2' })]; break
        case 'chevronRight': children = [h('path', { key: 'p', d: 'M6 3.8L10.2 8 6 12.2' })]; break
        case 'chevronDown': children = [h('path', { key: 'p', d: 'M3.8 6L8 10.2 12.2 6' })]; break
        case 'table': children = [h('rect', { key: 'r', x: 2.4, y: 3, width: 11.2, height: 10, rx: 1.6 }), h('path', { key: 'p', d: 'M2.4 6.5h11.2M6.4 6.5V13' })]; break
        case 'layers': children = [h('path', { key: 'a', d: 'M8 2.4l5.4 2.9L8 8.2 2.6 5.3 8 2.4z' }), h('path', { key: 'b', d: 'M2.6 8.1L8 11l5.4-2.9M2.6 10.8L8 13.7l5.4-2.9' })]; break
        case 'message': children = [h('path', { key: 'p', d: 'M3 3h10a1.2 1.2 0 0 1 1.2 1.2v6a1.2 1.2 0 0 1-1.2 1.2H7.2l-3.1 2.1v-2.1H3A1.2 1.2 0 0 1 1.8 10.2v-6A1.2 1.2 0 0 1 3 3z' })]; break
        case 'pencil': children = [h('path', { key: 'a', d: 'M10.9 2.7l2.4 2.4-7.6 7.6-3 .6.6-3 7.6-7.6z' }), h('path', { key: 'b', d: 'M9.4 4.2l2.4 2.4' })]; break
        case 'link': children = [h('path', { key: 'a', d: 'M6.7 9.3a2.8 2.8 0 0 0 4 0l1.6-1.6a2.8 2.8 0 0 0-4-4l-.8.8' }), h('path', { key: 'b', d: 'M9.3 6.7a2.8 2.8 0 0 0-4 0L3.7 8.3a2.8 2.8 0 0 0 4 4l.8-.8' })]; break
        case 'more': children = [3.5, 8, 12.5].map((cy, i) => h('circle', { key: i, cx: 8, cy, r: 1.15, fill: 'currentColor', stroke: 'none' })); break
        case 'trash': children = [h('path', { key: 'p', d: 'M3 4.3h10M6.1 4.3V2.9h3.8v1.4M4.2 4.3l.6 8.8h6.4l.6-8.8M6.6 6.9v3.8M9.4 6.9v3.8' })]; break
        case 'x': children = [h('path', { key: 'p', d: 'M4 4l8 8M12 4l-8 8' })]; break
        case 'arrowLeft': children = [h('path', { key: 'a', d: 'M9.5 3.4L4.9 8l4.6 4.6M5.1 8h8.3' })]; break
        case 'check': children = [h('path', { key: 'p', d: 'M3 8.3l3.2 3.2L13 4.7' })]; break
        case 'alert': children = [h('circle', { key: 'c', cx: 8, cy: 8, r: 5.8 }), h('path', { key: 'a', d: 'M8 4.9v3.7' }), h('circle', { key: 'd', cx: 8, cy: 10.9, r: .65, fill: 'currentColor', stroke: 'none' })]; break
        case 'copy': children = [h('rect', { key: 'r', x: 5.4, y: 5.4, width: 8, height: 8, rx: 1.5 }), h('path', { key: 'p', d: 'M3.2 10.5V3.7a1.2 1.2 0 0 1 1.2-1.2h6.1' })]; break
        case 'download': children = [h('path', { key: 'p', d: 'M8 2.4v7.4M5 7l3 3 3-3M2.8 12.9h10.4' })]; break
        case 'refresh': children = [h('path', { key: 'p', d: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.7v2.7h-2.7' })]; break
        case 'database': children = [h('ellipse', { key: 'a', cx: 8, cy: 3.8, rx: 4.8, ry: 1.9 }), h('path', { key: 'b', d: 'M3.2 3.8v8.4c0 1 2.1 1.9 4.8 1.9s4.8-.9 4.8-1.9V3.8' }), h('path', { key: 'c', d: 'M3.2 8c0 1 2.1 1.9 4.8 1.9s4.8-.9 4.8-1.9' })]; break
        case 'lock': children = [h('rect', { key: 'r', x: 3.2, y: 7.2, width: 9.6, height: 6.4, rx: 1.5 }), h('path', { key: 'p', d: 'M5.3 7.2V5.4a2.7 2.7 0 0 1 5.4 0v1.8' })]; break
        case 'play': children = [h('path', { key: 'p', d: 'M5 3.3l7 4.7-7 4.7V3.3z', fill: 'currentColor', stroke: 'none' })]; break
        case 'spark': children = [h('path', { key: 'a', d: 'M8 2.2l1.3 3.4L12.7 7l-3.4 1.4L8 11.8 6.7 8.4 3.3 7l3.4-1.4L8 2.2z' }), h('path', { key: 'b', d: 'M12.3 10.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5.5-1.2z' })]; break
        default: children = []
      }
      return h('svg', common, children)
    }

    function SemanticPanelIcon({ size = 18 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
        style: { display: 'block' },
      },
      h('path', { d: 'M12 3.2l8.2 4.4L12 12 3.8 7.6 12 3.2z', fill: 'currentColor', fillOpacity: .16 }),
      h('path', { d: 'M3.8 12L12 16.4 20.2 12' }),
      h('path', { d: 'M3.8 16.2L12 20.6l8.2-4.4' }),
      h('circle', { cx: 12, cy: 7.6, r: 1.45, fill: 'currentColor', stroke: 'none' }))
    }

    function EmptyArt() {
      return h('svg', { width: 104, height: 84, viewBox: '0 0 104 84', fill: 'none', 'aria-hidden': true, className: 'sl-empty-art' },
        h('rect', { x: 14, y: 18, width: 76, height: 52, rx: 12, fill: 'var(--dsw-alias-bg-layer-2)', stroke: 'var(--dsw-alias-border-l2)', strokeWidth: 1.5 }),
        h('path', { d: 'M32 36h40M32 45h28M32 54h18', stroke: 'var(--dsw-alias-label-secondary)', strokeWidth: 2, strokeLinecap: 'round', opacity: .55 }),
        h('circle', { cx: 76, cy: 52, r: 14, fill: 'var(--dsw-alias-bg-base)', stroke: 'var(--dsw-alias-border-l2)', strokeWidth: 1.5 }),
        h('path', { d: 'M76 46v12M70 52h12', stroke: 'var(--dsw-alias-label-primary)', strokeWidth: 2, strokeLinecap: 'round' }))
    }

    /* ------------------------------------------------------------------ */
    /* small utilities                                                     */
    /* ------------------------------------------------------------------ */
    class ApiError extends Error {
      constructor(message, status, code, detail, reason) {
        super(message); this.name = 'ApiError'; this.status = status; this.code = code; this.detail = detail; this.reason = reason
      }
    }

    async function api(path, options = {}) {
      const init = { method: options.method ?? 'GET', credentials: 'same-origin', headers: {} }
      if (options.body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(options.body)
      }
      let res
      try {
        res = await fetch('/semantic-layer/api' + path, init)
      } catch {
        throw new ApiError('', 0, 'NETWORK')
      }
      let payload
      const text = await res.text()
      try { payload = text === '' ? undefined : JSON.parse(text) } catch { payload = undefined }
      if (!res.ok) {
        const code = payload && payload.error && payload.error.code
        const message = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : ''
        const detail = payload && payload.error && typeof payload.error.detail === 'string' ? payload.error.detail : ''
        const reason = payload && payload.error && typeof payload.error.reason === 'string' ? payload.error.reason : ''
        throw new ApiError(message, res.status, code, detail, reason)
      }
      if (payload === undefined) throw new ApiError('', res.status, 'BAD_RESPONSE')
      return payload
    }

    const ERROR_KEYS = {
      INVALID_INPUT: 'errorInvalidInput', INVALID_JSON: 'errorInvalidInput',
      DUPLICATE: 'errorDuplicate', NOT_FOUND: 'errorNotFound', CORRUPT: 'errorCorrupt',
      PAYLOAD_TOO_LARGE: 'errorPayloadTooLarge', UNSUPPORTED_MEDIA_TYPE: 'errorUnsupportedMediaType',
      FORBIDDEN: 'errorForbidden', IN_USE: 'errorInUse', NO_CREDENTIALS: 'errorNoCredentials',
      QUERY_REJECTED: 'errorQueryRejected',
    }

    function messageFor(error, t) {
      if (error instanceof ApiError) {
        if (error.code === 'NETWORK') return t('errorGeneric')
        if (error.code === 'QUERY_FAILED') return t('errorQueryFailed', { detail: error.detail || error.message })
        if (error.code === 'DB_UNAVAILABLE') return t('errorDbUnavailable', { detail: error.detail || error.message })
        if (error.code === 'QUERY_TIMEOUT') return t('errorQueryTimeout')
        if (error.code === 'DRIVER_MISSING') return t('errorNoDriver', { detail: error.detail || error.message })
        if (ERROR_KEYS[error.code]) return t(ERROR_KEYS[error.code])
        if (error.status === 401 || error.status === 403) return t('errorUnauthorized')
        if (error.status) return t('errorRequest', { status: error.status })
        return t('errorGeneric')
      }
      return (error && error.message) || t('errorGeneric')
    }

    function parseTags(text) {
      const seen = new Set()
      const tags = []
      for (const part of String(text ?? '').split(/[,，]/)) {
        const tag = part.trim()
        if (tag === '') continue
        const key = tag.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        tags.push(tag)
      }
      return tags
    }

    function matchesQuery(lib, query) {
      const needle = query.trim().toLowerCase()
      if (needle === '') return true
      const hay = [lib.name, lib.description]
      for (const table of lib.tables) {
        hay.push(table.name, table.tableName, table.database, table.description, ...(table.tags || []))
        for (const field of table.fields || []) hay.push(field.name, field.type, field.description, field.alias, field.example)
      }
      return hay.some(value => String(value ?? '').toLowerCase().includes(needle))
    }

    function safeFileName(name) {
      return String(name).replace(/[\\/:*?"<>|]/g, '_').trim() || 'semantic-library'
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch { /* fall through to the selection-based path */ }
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      area.style.pointerEvents = 'none'
      document.body.appendChild(area)
      let ok = false
      try {
        area.select()
        ok = document.execCommand('copy')
      } catch { ok = false }
      area.remove()
      return ok
    }

    function downloadText(filename, text, mime) {
      const blob = new Blob([text], { type: mime })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    /* ------------------------------------------------------------------ */
    /* modal primitives                                                    */
    /* ------------------------------------------------------------------ */
    function Modal({ title, onClose, t, children, wide = false }) {
      const ref = useRef(null)
      const titleId = useId()
      const closeRef = useRef(onClose)
      closeRef.current = onClose
      const tRef = useRef(t)
      tRef.current = t
      useEffect(() => {
        const previous = document.activeElement
        const node = ref.current
        if (node) {
          const preferred = node.querySelector('[data-autofocus="true"]') || node.querySelector('button, input, textarea, select, [tabindex]')
          if (preferred) preferred.focus()
        }
        const hostRoot = document.querySelector('[data-semantic-layer-root]')
        const hostWasInert = hostRoot ? hostRoot.hasAttribute('inert') : false
        if (hostRoot && !hostWasInert) hostRoot.setAttribute('inert', '')
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeRef.current && closeRef.current()
            return
          }
          if (event.key !== 'Tab' || !node) return
          const list = Array.from(node.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(el => el.offsetParent !== null || el === document.activeElement)
          if (list.length === 0) { event.preventDefault(); node.focus(); return }
          const active = document.activeElement
          const index = list.indexOf(active)
          if (index === -1) {
            event.preventDefault()
            ;(event.shiftKey ? list[list.length - 1] : list[0]).focus()
            return
          }
          if (event.shiftKey && index === 0) { event.preventDefault(); list[list.length - 1].focus() }
          else if (!event.shiftKey && index === list.length - 1) { event.preventDefault(); list[0].focus() }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown, true)
          if (hostRoot && !hostWasInert) hostRoot.removeAttribute('inert')
          if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
            try { previous.focus() } catch { /* the opener may be gone */ }
          }
        }
      }, [])
      return h('div', {
        className: 'sl-modal-overlay',
        onMouseDown: (event) => { if (event.target === event.currentTarget) closeRef.current && closeRef.current() },
      },
      h('div', {
        ref, className: 'sl-modal' + (wide ? ' sl-modal--wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabIndex: -1,
      },
      h('div', { className: 'sl-modal-head' },
        h('h2', { id: titleId }, title),
        h('button', { type: 'button', className: 'sl-modal-close', 'aria-label': t('close'), title: t('close'), onClick: () => closeRef.current && closeRef.current() }, h(Icon, { name: 'x', size: 16 }))),
      children))
    }

    function FormField({ id, label, required, hint, children }) {
      return h('div', { className: 'sl-field' },
        h('label', { htmlFor: id }, label, required ? h('span', { className: 'sl-req', 'aria-hidden': true }, '*') : null),
        children,
        hint ? h('span', { className: 'sl-hint' }, hint) : null)
    }

    function LibraryDialog({ t, mode, initial, onSubmit, onClose }) {
      const ids = { name: useId(), desc: useId() }
      const [name, setName] = useState(initial ? initial.name : '')
      const [description, setDescription] = useState(initial ? initial.description : '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      const close = () => { if (!busy) onClose() }
      const submit = async (event) => {
        event.preventDefault()
        if (busy) return
        const trimmed = name.trim()
        if (trimmed === '') { setError(t('nameRequired')); return }
        setBusy(true); setError('')
        try {
          await onSubmit({ name: trimmed, description })
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      return h(Modal, { title: mode === 'create' ? t('createLibrary') : t('editLibraryTitle'), onClose: close, t },
        h('form', { onSubmit: submit, noValidate: true },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h(FormField, { id: ids.name, label: t('libraryName'), required: true },
            h('input', { id: ids.name, value: name, onChange: e => setName(e.target.value), maxLength: 120, placeholder: t('libraryNamePlaceholder'), 'data-autofocus': 'true', autoComplete: 'off', disabled: busy, 'aria-required': 'true' })),
          h(FormField, { id: ids.desc, label: t('libraryDesc') },
            h('textarea', { id: ids.desc, value: description, onChange: e => setDescription(e.target.value), maxLength: MAX_LIB_DESC, rows: 4, placeholder: t('libraryDescPlaceholder'), disabled: busy })),
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? (mode === 'create' ? t('creating') : t('saving')) : (mode === 'create' ? t('create') : t('save'))))))
    }

    function TableDialog({ t, mode, initial, connections, onSubmit, onClose }) {
      const ids = { name: useId(), tableName: useId(), database: useId(), description: useId(), tags: useId(), connection: useId(), remoteTable: useId() }
      const [name, setName] = useState(initial ? initial.name : '')
      const [tableName, setTableName] = useState(initial ? initial.tableName : '')
      const [database, setDatabase] = useState(initial ? initial.database : '')
      const [description, setDescription] = useState(initial ? initial.description : '')
      const [tags, setTags] = useState(initial ? (initial.tags || []).join('，') : '')
      const [connectionId, setConnectionId] = useState(initial && initial.connectionId ? initial.connectionId : '')
      const [remoteTables, setRemoteTables] = useState([])
      const [tablesStatus, setTablesStatus] = useState('idle')
      const [tablesError, setTablesError] = useState('')
      const [remotePick, setRemotePick] = useState('')
      const [tablesReload, setTablesReload] = useState(0)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const close = () => { if (!busy) onClose() }

      useEffect(() => {
        setRemotePick('')
        setTablesError('')
        if (connectionId === '') { setRemoteTables([]); setTablesStatus('idle'); return }
        let cancelled = false
        setRemoteTables([])
        setTablesStatus('loading')
        const target = connectionOptions.find(item => item.id === connectionId) || null
        const loadTables = async () => {
          try {
            const result = await api('/connections/' + encodeURIComponent(connectionId) + '/tables')
            return Array.isArray(result.tables) ? result.tables : []
          } catch (err) {
            // Compatibility: a Host still running the previous bundle has no
            // /connections/:id/tables route. Fall back to the already-available
            // read-only query endpoint so the picker works before a Host restart.
            if (!(err instanceof ApiError) || err.status !== 404 || !target) throw err
            let sql
            if (target.kind === 'mysql') {
              sql = "SELECT table_name AS name, table_schema AS db_name, table_comment AS comment, table_type AS type FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type IN ('BASE TABLE', 'VIEW') ORDER BY table_name LIMIT 500"
            } else if (target.kind === 'postgres') {
              sql = "SELECT table_schema AS schema, table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_type IN ('BASE TABLE', 'VIEW') AND table_catalog = current_database() ORDER BY table_schema, table_name LIMIT 500"
            } else if (target.kind === 'sqlite') {
              sql = "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 500"
            } else {
              throw err
            }
            const response = await api('/query', { method: 'POST', body: { connectionId, sql, maxRows: 500 } })
            const result = response.result || {}
            const columns = (result.columns || []).map(name => String(name).toLowerCase())
            const at = (...names) => { for (const name of names) { const index = columns.indexOf(name); if (index >= 0) return index } return -1 }
            const nameAt = at('name', 'table_name')
            const schemaAt = at('schema', 'db_name', 'table_schema')
            const commentAt = at('comment', 'table_comment')
            const typeAt = at('type', 'table_type')
            return (result.rows || []).map(row => ({
              name: String(nameAt >= 0 ? row[nameAt] ?? '' : ''),
              schema: String(schemaAt >= 0 ? row[schemaAt] ?? '' : ''),
              comment: String(commentAt >= 0 ? row[commentAt] ?? '' : ''),
              type: String(typeAt >= 0 ? row[typeAt] ?? 'table' : 'table').toLowerCase() === 'view' ? 'view' : 'table',
            })).filter(item => item.name !== '')
          }
        }
        loadTables().then((tables) => {
          if (cancelled) return
          setRemoteTables(tables)
          setTablesStatus('ready')
        }).catch((err) => {
          if (cancelled) return
          setRemoteTables([])
          setTablesStatus('error')
          setTablesError(messageFor(err, t))
        })
        return () => { cancelled = true }
      }, [connectionId, tablesReload, t])

      const submit = async (event) => {
        event.preventDefault()
        if (busy) return
        const trimmed = name.trim()
        if (trimmed === '') { setError(t('nameRequired')); return }
        setBusy(true); setError('')
        try {
          await onSubmit({ name: trimmed, tableName: tableName.trim(), database: database.trim(), description, tags: parseTags(tags), connectionId })
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      const kindLabel = kind => kind === 'mysql' ? t('dbKindMysql') : kind === 'postgres' ? t('dbKindPostgres') : kind === 'sqlite' ? t('dbKindSqlite') : kind
      const connectionOptions = connections || []
      const currentMissing = connectionId !== '' && !connectionOptions.some(item => item.id === connectionId)
      const selectedConnection = connectionOptions.find(item => item.id === connectionId) || null
      const remoteKey = item => (item.schema || '') + '\u0000' + item.name
      const remoteDisplay = (item) => {
        const qualified = selectedConnection && selectedConnection.kind === 'postgres' && item.schema && item.schema !== 'public'
          ? item.schema + '.' + item.name
          : item.name
        const view = item.type === 'view' ? ' · ' + t('pickTableViewSuffix') : ''
        return qualified + view + (item.comment ? ' — ' + item.comment : '')
      }
      const pickRemoteTable = (key) => {
        setRemotePick(key)
        const item = remoteTables.find(candidate => remoteKey(candidate) === key)
        if (!item) return
        const qualified = selectedConnection && selectedConnection.kind === 'postgres' && item.schema && item.schema !== 'public'
          ? item.schema + '.' + item.name
          : item.name
        setTableName(qualified)
        if (selectedConnection) {
          if (selectedConnection.kind === 'mysql') setDatabase(item.schema || selectedConnection.database || '')
          else if (selectedConnection.kind === 'postgres') setDatabase(selectedConnection.database || '')
        }
        if (name.trim() === '') setName((item.comment || '').trim() || item.name)
        setError('')
      }
      const remotePicker = connectionId === '' ? null : h('div', { className: 'sl-field' },
        h('label', { htmlFor: ids.remoteTable }, t('pickTableFromConnection')),
        tablesStatus === 'loading'
          ? h('select', { id: ids.remoteTable, className: 'sl-select', disabled: true }, h('option', { value: '' }, t('pickTableLoading')))
          : tablesStatus === 'error'
            ? h('div', { className: 'sl-remote-error', role: 'alert' },
              h('span', null, t('pickTableError', { message: tablesError })),
              h('button', { type: 'button', className: 'sl-link-btn', onClick: () => setTablesReload(value => value + 1) }, h(Icon, { name: 'refresh', size: 13 }), t('pickTableRetry')))
            : tablesStatus === 'ready' && remoteTables.length === 0
              ? h('span', { className: 'sl-hint' }, t('pickTableEmpty'))
              : h(React.Fragment, null,
                h('select', { id: ids.remoteTable, className: 'sl-select sl-mono', value: remotePick, onChange: e => pickRemoteTable(e.target.value), disabled: busy || tablesStatus !== 'ready' },
                  h('option', { value: '' }, t('pickTablePlaceholder')),
                  remoteTables.map(item => h('option', { key: remoteKey(item), value: remoteKey(item) }, remoteDisplay(item)))),
                h('span', { className: 'sl-hint' }, t('pickTableHint', { count: remoteTables.length }))))
      return h(Modal, { title: mode === 'create' ? t('createTableTitle') : t('editTableTitle'), onClose: close, t },
        h('form', { onSubmit: submit, noValidate: true },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h(FormField, { id: ids.name, label: t('tableDisplayName'), required: true },
            h('input', { id: ids.name, value: name, onChange: e => setName(e.target.value), maxLength: 120, placeholder: t('tableDisplayNamePlaceholder'), 'data-autofocus': 'true', autoComplete: 'off', disabled: busy, 'aria-required': 'true' })),
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: ids.tableName, label: t('tablePhysicalName') },
              h('input', { id: ids.tableName, className: 'sl-mono', value: tableName, onChange: e => setTableName(e.target.value), maxLength: 160, placeholder: t('tablePhysicalNamePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy })),
            h(FormField, { id: ids.database, label: t('tableDatabase') },
              h('input', { id: ids.database, className: 'sl-mono', value: database, onChange: e => setDatabase(e.target.value), maxLength: 120, placeholder: t('tableDatabasePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy }))),
          h(FormField, { id: ids.description, label: t('tableDesc') },
            h('textarea', { id: ids.description, value: description, onChange: e => setDescription(e.target.value), maxLength: 2000, rows: 3, placeholder: t('tableDescPlaceholder'), disabled: busy })),
          h(FormField, { id: ids.tags, label: t('tableTags'), hint: t('tableTagsHint') },
            h('input', { id: ids.tags, value: tags, onChange: e => setTags(e.target.value), placeholder: t('tableTagsPlaceholder'), autoComplete: 'off', disabled: busy })),
          h(FormField, { id: ids.connection, label: t('tableConnection'), hint: t('tableConnectionHint') },
            h('select', { id: ids.connection, className: 'sl-select', value: connectionId, onChange: e => setConnectionId(e.target.value), disabled: busy },
              h('option', { value: '' }, t('tableNoConnection')),
              currentMissing ? h('option', { value: connectionId }, connectionId) : null,
              connectionOptions.map(item => h('option', { key: item.id, value: item.id }, `${item.name} · ${kindLabel(item.kind)}`)))),
          remotePicker,
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? t('saving') : t('save')))))
    }

    function FieldDialog({ t, mode, initial, onSubmit, onClose }) {
      const ids = { name: useId(), type: useId(), description: useId(), alias: useId(), example: useId() }
      const [name, setName] = useState(initial ? initial.name : '')
      const [type, setType] = useState(initial ? initial.type : '')
      const [description, setDescription] = useState(initial ? initial.description : '')
      const [alias, setAlias] = useState(initial ? initial.alias : '')
      const [example, setExample] = useState(initial ? initial.example : '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const close = () => { if (!busy) onClose() }
      const submit = async (event) => {
        event.preventDefault()
        if (busy) return
        const trimmed = name.trim()
        if (trimmed === '') { setError(t('fieldNameRequired')); return }
        setBusy(true); setError('')
        try {
          await onSubmit({ name: trimmed, type: type.trim(), description, alias, example })
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      return h(Modal, { title: mode === 'create' ? t('addFieldTitle') : t('editFieldTitle'), onClose: close, t },
        h('form', { onSubmit: submit, noValidate: true },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: ids.name, label: t('fieldName'), required: true },
              h('input', { id: ids.name, className: 'sl-mono', value: name, onChange: e => setName(e.target.value), maxLength: 128, placeholder: t('fieldNamePlaceholder'), 'data-autofocus': 'true', autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' })),
            h(FormField, { id: ids.type, label: t('fieldType') },
              h('input', { id: ids.type, className: 'sl-mono', value: type, onChange: e => setType(e.target.value), maxLength: 60, placeholder: t('fieldTypePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy }))),
          h(FormField, { id: ids.description, label: t('fieldDesc') },
            h('textarea', { id: ids.description, value: description, onChange: e => setDescription(e.target.value), maxLength: 1000, rows: 3, placeholder: t('fieldDescPlaceholder'), disabled: busy })),
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: ids.alias, label: t('fieldAlias') },
              h('input', { id: ids.alias, value: alias, onChange: e => setAlias(e.target.value), maxLength: 200, placeholder: t('fieldAliasPlaceholder'), autoComplete: 'off', disabled: busy })),
            h(FormField, { id: ids.example, label: t('fieldExample') },
              h('input', { id: ids.example, value: example, onChange: e => setExample(e.target.value), maxLength: 500, placeholder: t('fieldExamplePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy }))),
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? t('saving') : t('save')))))
    }

    function ConfirmDialog({ t, title, message, confirmLabel, onConfirm, onClose }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const close = () => { if (!busy) onClose() }
      const confirm = async () => {
        if (busy) return
        setBusy(true); setError('')
        try { await onConfirm() } catch (err) { setError(messageFor(err, t)); setBusy(false) }
      }
      return h(Modal, { title, onClose: close, t },
        error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
        h('p', { className: 'sl-modal-text' }, message),
        h('div', { className: 'sl-modal-foot' },
          h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy, 'data-autofocus': 'true' }, t('cancel')),
          h('button', { type: 'button', className: 'sl-btn sl-btn--danger', onClick: confirm, disabled: busy }, busy ? t('deleting') : (confirmLabel || t('delete')))))
    }

    function ConnectionDialog({ t, mode, initial, onSubmit, onClose }) {
      const ids = { name: useId(), desc: useId(), host: useId(), port: useId(), user: useId(), password: useId(), database: useId(), filePath: useId(), kind: useId() }
      const [name, setName] = useState(initial ? initial.name : '')
      const [description, setDescription] = useState(initial ? initial.description : '')
      const [kind, setKind] = useState(initial ? initial.kind : 'mysql')
      const [host, setHost] = useState(initial ? initial.host : '')
      const [port, setPort] = useState(initial && initial.port ? String(initial.port) : '3306')
      const [user, setUser] = useState(initial ? initial.user : '')
      const [password, setPassword] = useState('')
      const [database, setDatabase] = useState(initial ? initial.database : '')
      const [filePath, setFilePath] = useState(initial ? initial.filePath : '')
      const [ssl, setSsl] = useState(Boolean(initial && initial.ssl))
      const [clearPassword, setClearPassword] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const kindLocked = mode === 'edit'
      const hasSavedPassword = Boolean(initial && initial.hasPassword)
      const close = () => { if (!busy) onClose() }
      const chooseKind = (next) => {
        if (kindLocked || next === kind) return
        if (port === '3306' || port === '5432' || port === '') setPort(next === 'mysql' ? '3306' : next === 'postgres' ? '5432' : '')
        setKind(next)
      }
      const kindLabel = k => k === 'mysql' ? t('dbKindMysql') : k === 'postgres' ? t('dbKindPostgres') : t('dbKindSqlite')
      const submit = async (event) => {
        event.preventDefault()
        if (busy) return
        const trimmed = name.trim()
        if (trimmed === '') { setError(t('nameRequired')); return }
        let values
        if (kind === 'sqlite') {
          if (filePath.trim() === '') { setError(t('connectionFilePathRequired')); return }
          values = { name: trimmed, kind, description, filePath: filePath.trim() }
        } else {
          if (host.trim() === '') { setError(t('connectionHostRequired')); return }
          if (user.trim() === '') { setError(t('connectionUserRequired')); return }
          if (database.trim() === '') { setError(t('connectionDatabaseRequired')); return }
          const portNumber = /^\d+$/.test(port.trim()) ? Number(port.trim()) : NaN
          if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) { setError(t('connectionPortInvalid')); return }
          values = { name: trimmed, kind, description, host: host.trim(), port: portNumber, user: user.trim(), database: database.trim(), ssl }
        }
        if (mode === 'create') {
          if (password !== '') values.password = password
        } else if (clearPassword) {
          values.password = null
        } else if (password !== '') {
          values.password = password
        }
        setBusy(true); setError('')
        try {
          await onSubmit(values)
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      return h(Modal, { title: mode === 'create' ? t('newConnectionTitle') : t('editConnectionTitle'), onClose: close, t },
        h('form', { onSubmit: submit, noValidate: true },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h(FormField, { id: ids.name, label: t('connectionName'), required: true },
            h('input', { id: ids.name, value: name, onChange: e => setName(e.target.value), maxLength: 80, placeholder: t('connectionNamePlaceholder'), 'data-autofocus': 'true', autoComplete: 'off', disabled: busy, 'aria-required': 'true' })),
          h('div', { className: 'sl-field' },
            h('span', { className: 'sl-field-label', id: ids.kind }, t('connectionKind')),
            h('div', { className: 'sl-kind-row', role: 'radiogroup', 'aria-labelledby': ids.kind },
              CONNECTION_KINDS.map(k => h('button', {
                key: k, type: 'button', role: 'radio', 'aria-checked': kind === k, className: 'sl-kind-btn',
                disabled: busy || kindLocked, onClick: () => chooseKind(k),
              }, kindLabel(k)))),
            kindLocked ? h('span', { className: 'sl-hint' }, t('connectionKindLocked')) : null),
          h(FormField, { id: ids.desc, label: t('connectionDescription') },
            h('input', { id: ids.desc, value: description, onChange: e => setDescription(e.target.value), maxLength: 500, placeholder: t('connectionDescriptionPlaceholder'), autoComplete: 'off', disabled: busy })),
          kind === 'sqlite'
            ? h(FormField, { id: ids.filePath, label: t('connectionFilePath'), required: true, hint: t('connectionFilePathHint') },
              h('input', { id: ids.filePath, className: 'sl-mono', value: filePath, onChange: e => setFilePath(e.target.value), maxLength: 1024, placeholder: t('connectionFilePathPlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' }))
            : h(React.Fragment, null,
              h('div', { className: 'sl-field-row' },
                h(FormField, { id: ids.host, label: t('connectionHost'), required: true },
                  h('input', { id: ids.host, className: 'sl-mono', value: host, onChange: e => setHost(e.target.value), maxLength: 255, placeholder: t('connectionHostPlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' })),
                h(FormField, { id: ids.port, label: t('connectionPort'), required: true },
                  h('input', { id: ids.port, className: 'sl-mono', value: port, onChange: e => setPort(e.target.value), maxLength: 5, inputMode: 'numeric', placeholder: t('connectionPortPlaceholder'), autoComplete: 'off', disabled: busy, 'aria-required': 'true' }))),
              h('div', { className: 'sl-field-row' },
                h(FormField, { id: ids.user, label: t('connectionUser'), required: true },
                  h('input', { id: ids.user, value: user, onChange: e => setUser(e.target.value), maxLength: 120, placeholder: t('connectionUserPlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' })),
                h(FormField, { id: ids.password, label: t('connectionPassword') },
                  h('input', {
                    id: ids.password, type: 'password', value: password, onChange: e => { setPassword(e.target.value); if (e.target.value !== '') setClearPassword(false) },
                    maxLength: 2048, autoComplete: 'new-password', spellCheck: false, disabled: busy || clearPassword,
                    placeholder: mode === 'edit' ? t('connectionPasswordPlaceholderEdit') : t('connectionPasswordPlaceholderNew'),
                  }))),
              h(FormField, { id: ids.database, label: t('connectionDatabase'), required: true },
                h('input', { id: ids.database, className: 'sl-mono', value: database, onChange: e => setDatabase(e.target.value), maxLength: 120, placeholder: t('connectionDatabasePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' })),
              hasSavedPassword
                ? h('div', { className: 'sl-secret-note' },
                  h('span', null, t('connectionPasswordSaved')),
                  h('label', { className: 'sl-clear-secret' },
                    h('input', { type: 'checkbox', checked: clearPassword, onChange: e => { setClearPassword(e.target.checked); if (e.target.checked) setPassword('') }, disabled: busy }),
                    t('clearSavedPassword')))
                : (mode === 'edit' ? h('p', { className: 'sl-hint sl-secret-plain' }, t('connectionPasswordNotSaved')) : null),
              h('label', { className: 'sl-check', style: { marginTop: 4 } },
                h('input', { type: 'checkbox', checked: ssl, onChange: e => setSsl(e.target.checked), disabled: busy }),
                t('connectionSsl'))),
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? t('connectionSaving') : (mode === 'create' ? t('connectionCreate') : t('connectionEditing'))))))
    }

    function formatSqlCell(value) {
      if (value === null || value === undefined) return null
      if (typeof value === 'object') {
        if (typeof value.$binary === 'string') return `[binary ${value.bytes || 0} B] ${value.$binary.slice(0, 44)}${value.$binary.length > 44 ? '…' : ''}`
        return JSON.stringify(value)
      }
      return String(value)
    }

    function csvEscape(text) {
      const value = String(text ?? '')
      return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value
    }

    function resultToDelimited(result, delimiter) {
      const lines = [result.columns.map(csvEscape).join(delimiter)]
      for (const row of result.rows) lines.push(row.map(cell => csvEscape(formatSqlCell(cell) ?? '')).join(delimiter))
      return lines.join('\n')
    }

    function SQLConsole({ t, library, connections, onBack, onNewConnection, onToast }) {
      const linkedTables = (library.tables || []).filter(table => table.connectionId && connections.some(item => item.id === table.connectionId))
      const initialConnectionId = (linkedTables[0] && linkedTables[0].connectionId) || (connections[0] && connections[0].id) || ''
      const [connectionId, setConnectionId] = useState(initialConnectionId)
      const [sql, setSql] = useState('')
      const [maxRows, setMaxRows] = useState('100')
      const [running, setRunning] = useState(false)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      const sqlRef = useRef(null)

      useEffect(() => {
        if (connectionId && connections.some(item => item.id === connectionId)) return
        const fallback = initialConnectionId
        setConnectionId(fallback)
        setResult(null); setError('')
      }, [connections, connectionId, initialConnectionId])
      useEffect(() => {
        if (connectionId && !connections.some(item => item.id === connectionId) && connections[0]) setConnectionId(connections[0].id)
      }, [connections, connectionId])
      useEffect(() => { setResult(null); setError('') }, [connectionId])

      const templates = linkedTables.filter(table => table.connectionId === connectionId && table.tableName)
      const kindLabel = kind => kind === 'mysql' ? t('dbKindMysql') : kind === 'postgres' ? t('dbKindPostgres') : kind === 'sqlite' ? t('dbKindSqlite') : kind
      const useTemplate = (table) => {
        setSql(`SELECT * FROM ${table.tableName}\nLIMIT 100`)
        setError('')
        window.setTimeout(() => { if (sqlRef.current) sqlRef.current.focus() }, 0)
      }
      const run = async () => {
        if (running) return
        if (!connectionId) { setError(t('sqlNoConnection')); return }
        if (sql.trim() === '') { setError(t('sqlNoSql')); return }
        const rows = Number(maxRows)
        if (!Number.isInteger(rows) || rows < 1 || rows > 500) { setError(t('sqlRowLimitError')); return }
        setRunning(true); setError('')
        try {
          const response = await api('/query', { method: 'POST', body: { connectionId, sql, maxRows: rows } })
          setResult(response.result)
        } catch (err) {
          setResult(null); setError(messageFor(err, t))
        } finally { setRunning(false) }
      }
      const copyResults = async () => {
        if (!result) return
        const ok = await copyText(resultToDelimited(result, '\t'))
        onToast(ok ? t('sqlCopied') : t('toastCopyFailed'), ok ? 'success' : 'error')
      }
      const exportCsv = () => {
        if (!result) return
        const name = safeFileName(library.name + '-query') + '.csv'
        downloadText(name, '\ufeff' + resultToDelimited(result, ',') + '\n', 'text/csv;charset=utf-8')
      }
      if (connections.length === 0) {
        return h('div', { className: 'sl-content' },
          h('div', { className: 'sl-sql-head' },
            h('div', { className: 'sl-sql-title' }, h('button', { type: 'button', className: 'sl-back', style: { margin: '0 6px 0 0' }, onClick: onBack }, h(Icon, { name: 'arrowLeft', size: 14 }), t('sqlBack')), h('h2', null, t('sqlConsoleTitle'))),
            h('span', { className: 'sl-pill' }, t('sqlReadOnlyBadge'))),
          h('p', { className: 'sl-sql-hint' }, t('sqlConsoleHint')),
          h('div', { className: 'sl-empty-inline' },
            h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'database', size: 20 })),
            h('h3', null, t('sqlNoConnectionsTitle')),
            h('p', null, t('sqlNoConnectionsBody')),
            h('button', { type: 'button', className: 'sl-btn sl-btn--primary sl-btn--small', onClick: onNewConnection }, h(Icon, { name: 'plus', size: 14 }), t('newConnection'))))
      }
      const selectedConnection = connections.find(item => item.id === connectionId)
      return h('div', { className: 'sl-content' },
        h('div', { className: 'sl-sql-head' },
          h('div', { className: 'sl-sql-title' },
            h('button', { type: 'button', className: 'sl-back', style: { margin: '0 6px 0 0' }, onClick: onBack }, h(Icon, { name: 'arrowLeft', size: 14 }), t('sqlBack')),
            h('h2', null, t('sqlConsoleTitle'))),
          selectedConnection ? h('span', { className: 'sl-pill' }, `${selectedConnection.name} · ${kindLabel(selectedConnection.kind)}`) : null),
        h('p', { className: 'sl-sql-hint' }, t('sqlConsoleHint')),
        h('div', { className: 'sl-sql-card' },
          h('div', { className: 'sl-sql-controls' },
            h('div', { className: 'sl-sql-control sl-sql-control--grow' },
              h('label', { htmlFor: 'sl-sql-connection' }, t('sqlConnection')),
              h('select', { id: 'sl-sql-connection', value: connectionId, onChange: e => setConnectionId(e.target.value), disabled: running },
                h('option', { value: '' }, t('sqlConnectionPlaceholder')),
                connections.map(item => h('option', { key: item.id, value: item.id }, `${item.name} · ${kindLabel(item.kind)}${item.database ? ' · ' + item.database : ''}`)))),
            h('div', { className: 'sl-sql-control sl-sql-control--rows' },
              h('label', { htmlFor: 'sl-sql-rows' }, t('sqlMaxRows')),
              h('input', { id: 'sl-sql-rows', type: 'number', min: 1, max: 500, step: 1, value: maxRows, onChange: e => setMaxRows(e.target.value), disabled: running }))),
          h('textarea', {
            ref: sqlRef, className: 'sl-sql-editor', value: sql, onChange: e => setSql(e.target.value), rows: 7,
            spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', wrap: 'off', 'aria-label': t('sqlEditorLabel'), placeholder: t('sqlPlaceholder'), disabled: running,
            onKeyDown: e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void run() } },
          }),
          templates.length > 0 ? h('div', { className: 'sl-sql-templates' },
            h('span', { className: 'sl-sql-templates-label' }, t('sqlLinkedTables')),
            templates.map(table => h('button', { key: table.id, type: 'button', className: 'sl-sql-template', onClick: () => useTemplate(table), disabled: running }, t('sqlUseTable', { name: table.name })))) : null,
          h('div', { className: 'sl-sql-foot' },
            h('span', { className: 'sl-sql-note' }, h(Icon, { name: 'lock', size: 13 }), t('sqlReadOnlyNote')),
            h('button', { type: 'button', className: 'sl-btn sl-btn--primary sl-btn--small', onClick: run, disabled: running || !connectionId },
              running ? h('span', { className: 'sl-sql-running' }, h('span', { className: 'sl-spin' }, h(Icon, { name: 'refresh', size: 14 })), t('sqlRunning')) : h(React.Fragment, null, h(Icon, { name: 'play', size: 14 }), t('sqlRun'))))),
        error ? h('div', { className: 'sl-sql-error', role: 'alert' }, error) : null,
        result
          ? h('div', { className: 'sl-result' },
            h('div', { className: 'sl-result-head' },
              h('div', { className: 'sl-result-title' }, t('sqlResultTitle'), h('span', { className: 'sl-result-meta' }, t('sqlResultMeta', { rows: result.rowCount, ms: result.durationMs }), ' · ', t('sqlResultColumns', { count: result.columns.length }))),
              h('div', { className: 'sl-result-actions' },
                h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: copyResults }, h(Icon, { name: 'copy', size: 13 }), t('sqlCopyResult')),
                h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: exportCsv }, h(Icon, { name: 'download', size: 13 }), t('sqlExportCsv')))),
            result.truncated ? h('div', { className: 'sl-result-warn' }, t('sqlResultTruncated', { limit: result.limit })) : null,
            result.rows.length === 0
              ? h('div', { className: 'sl-sql-placeholder', style: { border: 0, borderRadius: 0 } }, t('sqlResultEmpty'))
              : h('div', { className: 'sl-result-scroll' },
                h('table', { className: 'sl-result-table' },
                  h('thead', null, h('tr', null, result.columns.map((column, index) => h('th', { key: index, scope: 'col' }, column)))),
                  h('tbody', null, result.rows.map((row, rowIndex) => h('tr', { key: rowIndex }, row.map((cell, cellIndex) => {
                    const text = formatSqlCell(cell)
                    return h('td', { key: cellIndex, className: text === null ? 'sl-result-null' : undefined }, text === null ? 'NULL' : text)
                  })))))))
          : h('div', { className: 'sl-sql-placeholder' },
            h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'database', size: 20 })),
            t('sqlNoResult'))
      )
    }

    /**
     * Composer toolbar chip: the user's manual semantic-library pick for this
     * Session. Selection is saved on the Host; the Host injects the library
     * into every prompt assembly for the Session while this binding exists.
     */
    function SemanticBindingSeat({ sessionId, t }) {
      const [libraries, setLibraries] = useState([])
      const [binding, setBinding] = useState('')
      const [status, setStatus] = useState('loading')
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const requestSeq = useRef(0)

      const refresh = useCallback(async () => {
        const seq = ++requestSeq.current
        try {
          const [libraryResult, bindingResult] = await Promise.all([
            api('/libraries'),
            api('/sessions/' + encodeURIComponent(sessionId) + '/binding'),
          ])
          if (seq !== requestSeq.current) return
          const list = Array.isArray(libraryResult.libraries) ? libraryResult.libraries : []
          const boundId = bindingResult.binding && bindingResult.binding.libraryId ? bindingResult.binding.libraryId : ''
          setLibraries(list)
          setBinding(list.some(lib => lib.id === boundId) ? boundId : '')
          setStatus('ready')
          setError('')
        } catch (err) {
          if (seq !== requestSeq.current) return
          setStatus('error')
          setError(messageFor(err, t))
        }
      }, [sessionId, t])

      useEffect(() => {
        setStatus('loading'); setBinding(''); setError('')
        void refresh()
        return () => { requestSeq.current += 1 }
      }, [refresh])

      const change = async (event) => {
        const next = event.target.value
        if (next === binding || saving) return
        requestSeq.current += 1
        const previous = binding
        setBinding(next)
        setSaving(true); setError('')
        try {
          const result = await api('/sessions/' + encodeURIComponent(sessionId) + '/binding', { method: 'PUT', body: { libraryId: next || null } })
          setBinding(result.binding && result.binding.libraryId ? result.binding.libraryId : '')
        } catch (err) {
          setBinding(previous)
          setError(messageFor(err, t))
        } finally { setSaving(false) }
      }

      const selected = libraries.find(lib => lib.id === binding) || null
      const title = status === 'error' ? error : selected ? t('bindSelectedTitle', { name: selected.name }) : t('bindHint')
      const optionText = status === 'loading' ? t('bindLoading') : status === 'error' ? t('bindErrorLoad') : null
      return h(React.Fragment, null,
        h('style', null, SEAT_CSS),
        h('span', { className: 'sl-bind', 'data-bound': selected ? 'true' : 'false', title },
          h('span', { className: 'sl-bind-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'layers', size: 14 })),
          h('span', { className: 'sl-bind-wrap' },
            h('select', {
              className: 'sl-bind-select', value: binding, 'aria-label': t('bindLabel'), title,
              disabled: status !== 'ready' || saving,
              onFocus: () => { if (!saving) void refresh() },
              onChange: change,
            },
            optionText !== null
              ? h('option', { value: '' }, optionText)
              : [h('option', { key: '__none__', value: '' }, t('bindNone')), ...libraries.map(lib => h('option', { key: lib.id, value: lib.id }, lib.name))]),
            h('span', { className: 'sl-bind-chevron', 'aria-hidden': 'true' }, h(Icon, { name: 'chevronDown', size: 12 }))),
          error && status === 'ready' ? h('span', { className: 'sl-bind-error', role: 'alert' }, error) : null,
          status === 'error' ? h('button', { type: 'button', className: 'sl-bind-retry', onClick: () => { setStatus('loading'); void refresh() } }, t('retry')) : null))
    }

    /* ------------------------------------------------------------------ */
    /* page                                                                */
    /* ------------------------------------------------------------------ */
    function SemanticLayerPage(props) {
      const { t } = props
      const Portal = props.useDocumentPortal()
      const [status, setStatus] = useState('loading')
      const [libraries, setLibraries] = useState([])
      const [connections, setConnections] = useState([])
      const [loadError, setLoadError] = useState('')
      const [query, setQuery] = useState('')
      const [selectedLibId, setSelectedLibId] = useState(null)
      const [selectedTableId, setSelectedTableId] = useState(null)
      const [sqlOpen, setSqlOpen] = useState(false)
      const [testingConnectionId, setTestingConnectionId] = useState(null)
      const [collapsed, setCollapsed] = useState({ description: false, tables: false })
      const [editingDesc, setEditingDesc] = useState(false)
      const [descDraft, setDescDraft] = useState('')
      const [descError, setDescError] = useState('')
      const [savingDesc, setSavingDesc] = useState(false)
      const [modal, setModal] = useState(null)
      const [toast, setToast] = useState(null)
      const toastTimer = useRef(null)
      const descRef = useRef(null)
      const toastSeq = useRef(0)

      const showToast = useCallback((message, kind = 'success') => {
        toastSeq.current += 1
        const id = toastSeq.current
        setToast({ id, message, kind })
        if (toastTimer.current) window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => {
          setToast(current => current && current.id === id ? null : current)
        }, 4200)
      }, [])
      useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

      const refresh = useCallback(async () => {
        const [libraryResult, connectionResult] = await Promise.all([api('/libraries'), api('/connections')])
        setLibraries(libraryResult.libraries)
        setConnections(connectionResult.connections)
        setStatus('ready')
        setLoadError('')
        return libraryResult.libraries
      }, [])
      const load = useCallback(async () => {
        setStatus(current => current === 'ready' ? 'ready' : 'loading')
        try { await refresh() } catch (error) {
          setLoadError(messageFor(error, t))
          setStatus(current => current === 'ready' ? 'ready' : 'error')
        }
      }, [refresh, t])
      useEffect(() => { void load() }, [load])

      const detailTitleRef = useRef(null)
      const refreshAfterWrite = useCallback(async () => {
        try { await refresh(); return true } catch { return false }
      }, [refresh])
      const finishWrite = useCallback((refreshed, key, params) => {
        if (refreshed) showToast(t(key, params))
        else showToast(t('toastSavedStale'), 'error')
      }, [showToast, t])

      const visibleLibraries = useMemo(() => libraries.filter(lib => matchesQuery(lib, query)), [libraries, query])
      const selectedLib = useMemo(() => visibleLibraries.find(lib => lib.id === selectedLibId) || visibleLibraries[0] || null, [visibleLibraries, selectedLibId])
      const selectedTable = useMemo(() => {
        if (!selectedLib || !selectedTableId) return null
        return selectedLib.tables.find(table => table.id === selectedTableId) || null
      }, [selectedLib, selectedTableId])

      // Keep a visible library selected; when search or data changes and the old
      // selection is gone, fall back to the first visible one.
      useEffect(() => {
        if (selectedLibId && visibleLibraries.some(lib => lib.id === selectedLibId)) return
        const next = visibleLibraries.length > 0 ? visibleLibraries[0].id : null
        setSelectedLibId(next)
        setSelectedTableId(null)
        setEditingDesc(false)
        setDescError('')
        setSqlOpen(false)
      }, [visibleLibraries, selectedLibId])

      useEffect(() => {
        setEditingDesc(false); setDescError('')
      }, [selectedLibId])
      useEffect(() => {
        if (selectedTableId && !selectedTable) setSelectedTableId(null)
      }, [selectedTableId, selectedTable])
      useEffect(() => {
        if (selectedTableId && detailTitleRef.current) {
          try { detailTitleRef.current.focus({ preventScroll: true }) } catch { /* focus is best-effort */ }
        }
      }, [selectedTableId])
      const startEditDesc = () => {
        if (!selectedLib) return
        setDescDraft(selectedLib.description || '')
        setDescError('')
        setEditingDesc(true)
        window.setTimeout(() => { if (descRef.current) descRef.current.focus() }, 0)
      }
      const cancelEditDesc = () => { setEditingDesc(false); setDescError('') }
      const saveDesc = async () => {
        if (!selectedLib || savingDesc) return
        setSavingDesc(true); setDescError('')
        try {
          await api('/libraries/' + encodeURIComponent(selectedLib.id), { method: 'PATCH', body: { description: descDraft } })
          const refreshed = await refreshAfterWrite()
          setEditingDesc(false)
          finishWrite(refreshed, 'toastDescSaved')
        } catch (error) {
          setDescError(messageFor(error, t))
        } finally { setSavingDesc(false) }
      }

      const openNewLibrary = () => setModal({ type: 'library', mode: 'create' })
      const openEditLibrary = (lib) => setModal({ type: 'library', mode: 'edit', initial: lib })
      const openNewTable = () => setModal({ type: 'table', mode: 'create' })
      const openEditTable = (table) => setModal({ type: 'table', mode: 'edit', initial: table })
      const openNewField = () => setModal({ type: 'field', mode: 'create' })
      const openEditField = (field) => setModal({ type: 'field', mode: 'edit', initial: field })
      const openNewConnection = (backToConnections = false) => setModal({ type: 'connection', mode: 'create', backToConnections })
      const openEditConnection = (connection) => setModal({ type: 'connection', mode: 'edit', initial: connection, backToConnections: true })
      const openConnectionManager = () => {
        if (connections.length === 0) setModal({ type: 'connection', mode: 'create', backToConnections: false })
        else setModal({ type: 'connections' })
      }

      const createLibrary = async (values) => {
        const result = await api('/libraries', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setQuery(current => matchesQuery(result.library, current) ? current : '')
        setSelectedLibId(result.library.id)
        setSelectedTableId(null)
        setEditingDesc(false)
        setSqlOpen(false)
        setModal(null)
        finishWrite(refreshed, 'toastLibraryCreated', { name: result.library.name })
      }
      const updateLibrary = async (id, values) => {
        const result = await api('/libraries/' + encodeURIComponent(id), { method: 'PATCH', body: values })
        const refreshed = await refreshAfterWrite()
        setQuery(current => matchesQuery(result.library, current) ? current : '')
        setSelectedLibId(result.library.id)
        setModal(null)
        finishWrite(refreshed, 'toastLibraryUpdated')
      }
      const deleteLibrary = async (lib) => {
        await api('/libraries/' + encodeURIComponent(lib.id), { method: 'DELETE' })
        const refreshed = await refreshAfterWrite()
        setSelectedTableId(null)
        setSqlOpen(false)
        setModal(null)
        finishWrite(refreshed, 'toastLibraryDeleted', { name: lib.name })
      }
      const createTable = async (libId, values) => {
        const result = await api('/libraries/' + encodeURIComponent(libId) + '/tables', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setSelectedTableId(result.table.id)
        setModal(null)
        finishWrite(refreshed, 'toastTableCreated', { name: result.table.name })
      }
      const updateTable = async (libId, tableId, values) => {
        await api('/libraries/' + encodeURIComponent(libId) + '/tables/' + encodeURIComponent(tableId), { method: 'PATCH', body: values })
        const refreshed = await refreshAfterWrite()
        setModal(null)
        finishWrite(refreshed, 'toastTableUpdated')
      }
      const deleteTable = async (lib, table) => {
        await api('/libraries/' + encodeURIComponent(lib.id) + '/tables/' + encodeURIComponent(table.id), { method: 'DELETE' })
        const refreshed = await refreshAfterWrite()
        setSelectedTableId(null)
        setModal(null)
        finishWrite(refreshed, 'toastTableDeleted', { name: table.name })
      }
      const createField = async (libId, tableId, values) => {
        const result = await api('/libraries/' + encodeURIComponent(libId) + '/tables/' + encodeURIComponent(tableId) + '/fields', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setModal(null)
        finishWrite(refreshed, 'toastFieldCreated', { name: result.field.name })
      }
      const updateField = async (libId, tableId, fieldId, values) => {
        await api('/libraries/' + encodeURIComponent(libId) + '/tables/' + encodeURIComponent(tableId) + '/fields/' + encodeURIComponent(fieldId), { method: 'PATCH', body: values })
        const refreshed = await refreshAfterWrite()
        setModal(null)
        finishWrite(refreshed, 'toastFieldUpdated')
      }
      const deleteField = async (libId, tableId, fieldId, name) => {
        await api('/libraries/' + encodeURIComponent(libId) + '/tables/' + encodeURIComponent(tableId) + '/fields/' + encodeURIComponent(fieldId), { method: 'DELETE' })
        const refreshed = await refreshAfterWrite()
        setModal(null)
        finishWrite(refreshed, 'toastFieldDeleted', { name })
      }
      const afterConnectionWrite = () => setModal(modal && modal.backToConnections ? { type: 'connections' } : null)
      const createConnection = async (values) => {
        const result = await api('/connections', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setSelectedTableId(null)
        setSqlOpen(false)
        afterConnectionWrite()
        finishWrite(refreshed, 'toastConnectionCreated', { name: result.connection.name })
      }
      const updateConnection = async (id, values) => {
        await api('/connections/' + encodeURIComponent(id), { method: 'PATCH', body: values })
        const refreshed = await refreshAfterWrite()
        afterConnectionWrite()
        finishWrite(refreshed, 'toastConnectionUpdated')
      }
      const deleteConnection = async (connection) => {
        await api('/connections/' + encodeURIComponent(connection.id), { method: 'DELETE' })
        const refreshed = await refreshAfterWrite()
        afterConnectionWrite()
        finishWrite(refreshed, 'toastConnectionDeleted', { name: connection.name })
      }
      const testConnection = async (connection) => {
        if (testingConnectionId) return
        setTestingConnectionId(connection.id)
        try {
          const response = await api('/connections/' + encodeURIComponent(connection.id) + '/test', { method: 'POST', body: {} })
          const refreshed = await refreshAfterWrite()
          if (response.result.ok) showToast(refreshed ? t('connTestOk') : t('toastSavedStale'), refreshed ? 'success' : 'error')
          else showToast(t('connTestFailed') + (response.result.message ? '：' + response.result.message : ''), 'error')
        } catch (error) {
          showToast(messageFor(error, t), 'error')
        } finally { setTestingConnectionId(null) }
      }

      const copyContext = async (lib) => {
        try {
          const result = await api('/libraries/' + encodeURIComponent(lib.id) + '/export')
          const ok = await copyText(result.markdown)
          showToast(ok ? t('toastCopiedContext') : t('toastCopyFailed'), ok ? 'success' : 'error')
        } catch (error) { showToast(messageFor(error, t), 'error') }
      }
      const copyReference = async (lib) => {
        const ok = await copyText(t('referenceText', { name: lib.name, id: lib.id }))
        showToast(ok ? t('toastCopiedReference') : t('toastCopyFailed'), ok ? 'success' : 'error')
      }
      const copyId = async (lib) => {
        const ok = await copyText(lib.id)
        showToast(ok ? t('toastCopiedId') : t('toastCopyFailed'), ok ? 'success' : 'error')
      }
      const exportMarkdown = async (lib) => {
        try {
          const result = await api('/libraries/' + encodeURIComponent(lib.id) + '/export')
          const file = safeFileName(lib.name) + '.md'
          downloadText(file, result.markdown + '\n', 'text/markdown;charset=utf-8')
          showToast(t('toastExported', { name: file }))
        } catch (error) { showToast(t('toastExportFailed', { message: messageFor(error, t) }), 'error') }
      }
      const exportJson = (lib) => {
        try {
          const file = safeFileName(lib.name) + '.json'
          downloadText(file, JSON.stringify({ exportedAt: new Date().toISOString(), library: lib }, null, 2) + '\n', 'application/json;charset=utf-8')
          showToast(t('toastExported', { name: file }))
        } catch (error) { showToast(t('toastExportFailed', { message: messageFor(error, t) }), 'error') }
      }

      const selectLibrary = (id) => {
        if (id !== selectedLibId) { setSelectedLibId(id); setSelectedTableId(null); setEditingDesc(false); setDescError(''); setSqlOpen(false) }
      }
      const openTableFromConnection = (libId, tableId) => {
        setQuery(''); setSelectedLibId(libId); setSelectedTableId(tableId); setSqlOpen(false); setModal(null)
      }

      const kindLabel = k => k === 'mysql' ? t('dbKindMysql') : k === 'postgres' ? t('dbKindPostgres') : k === 'sqlite' ? t('dbKindSqlite') : k
      const linkedTablesFor = (connectionId) => {
        const out = []
        for (const lib of libraries) for (const table of lib.tables) if (table.connectionId === connectionId) out.push({ lib, table })
        return out
      }
      const statusLabel = c => c.lastTestStatus === 'ok' ? t('connStatusOk') : c.lastTestStatus === 'error' ? t('connStatusError') : t('connStatusUntested')
      const connectionWhere = c => c.kind === 'sqlite' ? c.filePath : `${c.host}:${c.port}/${c.database}`
      const formatTime = value => { if (!value) return ''; const date = new Date(value); return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString() }

      const renderSidebar = () => h('aside', { className: 'sl-side' },
        h('div', { className: 'sl-side-search' },
          h('div', { className: 'sl-search' },
            h('span', { className: 'sl-search-icon' }, h(Icon, { name: 'search', size: 15 })),
            h('input', {
              type: 'search', value: query, 'aria-label': t('searchLabel'), placeholder: t('searchPlaceholder'),
              onChange: e => setQuery(e.target.value), spellCheck: false, autoComplete: 'off',
              onKeyDown: e => { if (e.key === 'Escape' && query !== '') { e.preventDefault(); setQuery('') } },
            }),
            query !== '' ? h('button', { type: 'button', className: 'sl-search-clear', 'aria-label': t('clearSearch'), title: t('clearSearch'), onClick: () => setQuery('') }, h(Icon, { name: 'x', size: 13 })) : null),
          h('button', { type: 'button', className: 'sl-square-btn', 'aria-label': t('newLibraryAria'), title: t('newLibraryTitle'), onClick: openNewLibrary }, h(Icon, { name: 'plus', size: 16 }))),
        h('div', { className: 'sl-lib-list', role: 'navigation', 'aria-label': t('navLibraries') },
          status === 'loading' ? h('div', { className: 'sl-side-empty' }, t('loadingShort')) : null,
          status === 'error' ? h('div', { className: 'sl-side-empty sl-state-error' }, t('loadErrorTitle')) : null,
          status === 'ready' && visibleLibraries.length === 0 ? h('div', { className: 'sl-side-empty' }, query !== '' ? t('sidebarNoMatch') : t('sidebarEmpty')) : null,
          visibleLibraries.map(lib => h('button', {
            key: lib.id, type: 'button', className: 'sl-lib', 'aria-current': selectedLib && selectedLib.id === lib.id ? 'true' : undefined,
            title: lib.name, onClick: () => selectLibrary(lib.id),
          },
          h('span', { className: 'sl-lib-chevron' }, h(Icon, { name: 'chevronRight', size: 13 })),
          h('span', { className: 'sl-lib-glyph' }, h(Icon, { name: 'layers', size: 14 })),
          h('span', { className: 'sl-lib-name' }, lib.name)))))

      const renderTopbar = () => {
        const title = selectedLib ? selectedLib.name : t('pageTitle')
        return h('header', { className: 'sl-topbar' },
          h('h1', { className: 'sl-title', title }, title),
          h('div', { className: 'sl-topbar-actions' },
            h('button', { type: 'button', className: 'sl-new-btn', onClick: openNewLibrary, title: t('newLibraryTitle') }, h(Icon, { name: 'plus', size: 15 }), t('new')),
            h('button', { type: 'button', className: 'sl-new-btn', onClick: openConnectionManager, title: t('connButtonTitle') }, h(Icon, { name: 'plus', size: 15 }), t('connButton')),
            selectedLib && !sqlOpen ? h(React.Fragment, null,
              h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', style: { marginRight: 4 }, onClick: () => setSqlOpen(true) }, h(Icon, { name: 'database', size: 14 }), t('sqlConsole')),
              h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('copyContext'), title: t('copyContext'), onClick: () => copyContext(selectedLib) }, h(Icon, { name: 'message', size: 17 })),
              h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('editLibrary'), title: t('editLibrary'), onClick: () => openEditLibrary(selectedLib) }, h(Icon, { name: 'pencil', size: 16 })),
              h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('copyReference'), title: t('copyReference'), onClick: () => copyReference(selectedLib) }, h(Icon, { name: 'link', size: 17 })),
              h(MoreMenu, { t, items: [
                { key: 'md', label: t('menuExportMd'), icon: 'download', onSelect: () => exportMarkdown(selectedLib) },
                { key: 'json', label: t('menuExportJson'), icon: 'download', onSelect: () => exportJson(selectedLib) },
                { key: 'id', label: t('menuCopyId'), icon: 'copy', onSelect: () => copyId(selectedLib) },
                { key: 'sep', separator: true },
                { key: 'delete', label: t('menuDelete'), icon: 'trash', danger: true, onSelect: () => setModal({ type: 'confirm', title: t('deleteLibraryConfirmTitle'), message: t('deleteLibraryConfirmBody', { name: selectedLib.name, count: selectedLib.tables.length }), confirmLabel: t('delete'), action: () => deleteLibrary(selectedLib) }) },
              ] })) : null))
      }

      const renderDescription = (lib) => h('section', { className: 'sl-section' },
        h('div', { className: 'sl-section-head' },
          h('div', { className: 'sl-section-left' },
            h('button', {
              type: 'button', className: 'sl-section-toggle', 'aria-expanded': !collapsed.description,
              onClick: () => setCollapsed(prev => ({ ...prev, description: !prev.description })),
            },
            h('span', { className: 'sl-chevron' }, h(Icon, { name: collapsed.description ? 'chevronRight' : 'chevronDown', size: 15 })),
            h('span', null, t('descTitle'))),
            !collapsed.description && !editingDesc ? h('button', { type: 'button', className: 'sl-icon-btn sl-inline-edit', 'aria-label': t('editDesc'), title: t('editDesc'), onClick: startEditDesc }, h(Icon, { name: 'pencil', size: 15 })) : null)),
        !collapsed.description ? (editingDesc
          ? h('div', { className: 'sl-overview sl-desc-edit' },
            descError ? h('p', { className: 'sl-desc-error', role: 'alert' }, descError) : null,
            h('textarea', {
              ref: descRef, value: descDraft, onChange: e => setDescDraft(e.target.value), maxLength: MAX_LIB_DESC, rows: 4,
              'aria-label': t('libraryDesc'), placeholder: t('libraryDescPlaceholder'), disabled: savingDesc,
              onKeyDown: e => {
                if (e.key === 'Escape') { e.preventDefault(); cancelEditDesc() }
                else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void saveDesc() }
              },
            }),
            h('div', { className: 'sl-desc-foot' },
              h('span', { className: 'sl-desc-count' }, t('charCount', { count: descDraft.length })),
              h('div', { className: 'sl-inline-btns' },
                h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', disabled: savingDesc, onClick: cancelEditDesc }, t('cancel')),
                h('button', { type: 'button', className: 'sl-btn sl-btn--primary sl-btn--small', disabled: savingDesc, onClick: saveDesc }, savingDesc ? t('saving') : t('save')))))
          : h('div', { className: 'sl-overview' },
            h('p', { className: (lib.description || '').trim() === '' ? 'sl-placeholder' : undefined }, (lib.description || '').trim() === '' ? t('noDescription') : lib.description)))
          : null)

      const renderTableList = (lib) => {
        const rows = lib.tables.map(table => h('button', {
          key: table.id, type: 'button', className: 'sl-table-row',
          title: t('openTableAria', { name: table.name }),
          'aria-label': t('tableRowSummary', {
            name: table.name, tableName: table.tableName || '—', database: table.database || '—', description: table.description || '—',
            connection: table.connectionName || t('tableConnectionNone'),
            tags: [...(table.tags || []), t('fieldCountPill', { count: table.fieldCount }), t('scorePill', { score: table.qualityScore.toFixed(1) })].join(', '),
          }),
          onClick: () => { setSelectedTableId(table.id); setSqlOpen(false) },
        },
        h('span', { className: 'sl-cell-name' }, h('span', { className: 'sl-cell-icon' }, h(Icon, { name: 'table', size: 16 })), h('span', null, table.name)),
        h('span', { className: 'sl-cell-mono' + (table.tableName ? '' : ' sl-empty-val') }, table.tableName || '—'),
        h('span', { className: 'sl-cell-mono' + (table.database ? '' : ' sl-empty-val') }, table.database || '—'),
        h('span', { className: 'sl-cell-desc' + (table.description ? '' : ' sl-empty-val') }, table.description || '—'),
        h('span', { className: 'sl-cell-tags' },
          table.connectionName ? h('span', { className: 'sl-pill sl-pill--conn', title: t('tableConnection') }, h(Icon, { name: 'database', size: 11 }), table.connectionName) : null,
          (table.tags || []).map(tag => h('span', { key: tag, className: 'sl-pill' }, tag)),
          h('span', { className: 'sl-pill', title: t('qualityTitle') }, t('fieldCountPill', { count: table.fieldCount })),
          h('span', { className: 'sl-pill sl-pill--score', 'data-warn': table.qualityScore < 6 ? 'true' : undefined, title: t('qualityTitle') }, t('scorePill', { score: table.qualityScore.toFixed(1) })))))
        const tableBody = lib.tables.length === 0
          ? h('div', { className: 'sl-empty-inline' },
            h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'table', size: 20 })),
            h('h3', null, t('noTablesTitle')),
            h('p', null, t('noTablesBody')),
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: openNewTable }, h(Icon, { name: 'plus', size: 14 }), t('addTableShort')))
          : h('div', { className: 'sl-table-scroll' },
            h('div', { className: 'sl-table' },
              h('div', { className: 'sl-table-head', 'aria-hidden': 'true' },
                ['colName', 'colTableName', 'colDbName', 'colDescription', 'colTags'].map(key => h('span', { key }, t(key)))),
              rows))
        return h('section', { className: 'sl-section' },
          h('div', { className: 'sl-section-head' },
            h('button', {
              type: 'button', className: 'sl-section-toggle', 'aria-expanded': !collapsed.tables,
              onClick: () => setCollapsed(prev => ({ ...prev, tables: !prev.tables })),
            },
            h('span', { className: 'sl-chevron' }, h(Icon, { name: collapsed.tables ? 'chevronRight' : 'chevronDown', size: 15 })),
            h('span', null, t('tables')),
            h('span', { className: 'sl-section-count' }, '(' + lib.tables.length + ')')),
            h('button', { type: 'button', className: 'sl-link-btn', onClick: openNewTable }, h(Icon, { name: 'plus', size: 14 }), t('addTable'))),
          !collapsed.tables ? tableBody : null)
      }

      const renderTableDetail = (lib, table) => h('div', null,
        h('div', { className: 'sl-detail-head' },
          h('div', { style: { minWidth: 0 } },
            h('button', { type: 'button', className: 'sl-back', onClick: () => setSelectedTableId(null) }, h(Icon, { name: 'arrowLeft', size: 14 }), t('backToTables')),
            h('div', { className: 'sl-detail-titleline' },
              h('h2', { ref: detailTitleRef, tabIndex: -1 }, table.name),
              h('span', { className: 'sl-pill sl-pill--score', 'data-warn': table.qualityScore < 6 ? 'true' : undefined, title: t('qualityTitle') }, t('scorePill', { score: table.qualityScore.toFixed(1) })),
              h('span', { className: 'sl-pill' }, t('fieldCountPill', { count: table.fields.length }))),
            h('p', { className: 'sl-detail-sub' }, t('qualityHint', { score: table.qualityScore.toFixed(1) }))),
          h('div', { className: 'sl-detail-actions' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: () => openEditTable(table), 'aria-label': t('editTableAria', { name: table.name }) }, h(Icon, { name: 'pencil', size: 14 }), t('edit')),
            h('button', {
              type: 'button', className: 'sl-btn sl-btn--ghost-danger sl-btn--small',
              'aria-label': t('deleteTableAria', { name: table.name }), onClick: () => setModal({ type: 'confirm', title: t('deleteTableConfirmTitle'), message: t('deleteTableConfirmBody', { name: table.name }), confirmLabel: t('deleteTableButton'), action: () => deleteTable(lib, table) }),
            }, h(Icon, { name: 'trash', size: 14 }), t('delete')))),
        h('dl', { className: 'sl-meta-grid' },
          h('div', { className: 'sl-meta-item sl-meta-item--wide' }, h('dt', null, t('tableConnection')),
            h('dd', null, table.connectionId
              ? h('div', { className: 'sl-meta-tags' },
                h('span', { className: 'sl-pill sl-pill--conn' }, h(Icon, { name: 'database', size: 11 }), table.connectionName || table.connectionId),
                h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: () => setSqlOpen(true) }, h(Icon, { name: 'play', size: 12 }), t('linkToQuery')))
              : h('span', { className: 'sl-meta-empty' }, t('tableConnectionNone')))),
          h('div', { className: 'sl-meta-item' }, h('dt', null, t('colTableName')), h('dd', { className: table.tableName ? 'sl-meta-code' : 'sl-meta-empty' }, table.tableName || '—')),
          h('div', { className: 'sl-meta-item' }, h('dt', null, t('colDbName')), h('dd', { className: table.database ? 'sl-meta-code' : 'sl-meta-empty' }, table.database || '—')),
          h('div', { className: 'sl-meta-item sl-meta-item--wide' }, h('dt', null, t('colDescription')), h('dd', { className: table.description ? undefined : 'sl-meta-empty' }, table.description || '—')),
          h('div', { className: 'sl-meta-item sl-meta-item--wide' }, h('dt', null, t('colTags')),
            h('dd', null, table.tags.length > 0
              ? h('div', { className: 'sl-meta-tags' }, table.tags.map(tag => h('span', { key: tag, className: 'sl-pill' }, tag)))
              : h('span', { className: 'sl-meta-empty' }, '—')))),
        h('section', { className: 'sl-section', style: { marginBottom: 0 } },
          h('div', { className: 'sl-fields-head' },
            h('h3', null, t('fieldsTitle'), h('span', { className: 'sl-section-count' }, '(' + table.fields.length + ')')),
            h('button', { type: 'button', className: 'sl-btn sl-btn--primary sl-btn--small', onClick: openNewField }, h(Icon, { name: 'plus', size: 14 }), t('addField'))),
          table.fields.length === 0
            ? h('div', { className: 'sl-empty-inline' },
              h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'spark', size: 20 })),
              h('h3', null, t('noFieldsTitle')),
              h('p', null, t('noFieldsBody')),
              h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: openNewField }, h(Icon, { name: 'plus', size: 14 }), t('addField')))
            : h('div', { className: 'sl-table-scroll' },
              h('div', { className: 'sl-table sl-field-table', role: 'table', 'aria-label': t('fieldsTitle') },
                h('div', { className: 'sl-table-head', role: 'row' },
                  ['colFieldName', 'colFieldType', 'colFieldMeaning', 'colFieldAlias', 'colFieldExample', 'colActions'].map(key => h('span', { key, role: 'columnheader', style: key === 'colActions' ? { textAlign: 'right' } : undefined }, t(key)))),
                table.fields.map(field => h('div', { key: field.id, className: 'sl-table-row', role: 'row' },
                  h('span', { role: 'cell', style: { minWidth: 0 } }, h('button', { type: 'button', className: 'sl-field-name', onClick: () => openEditField(field) }, field.name)),
                  h('span', { className: 'sl-field-type' + (field.type ? '' : ' sl-empty-val'), role: 'cell' }, field.type || '—'),
                  h('span', { className: 'sl-field-meaning' + (field.description ? '' : ' sl-empty-val'), role: 'cell' }, field.description || '—'),
                  h('span', { role: 'cell', className: field.alias ? undefined : 'sl-empty-val' }, field.alias || '—'),
                  h('span', { role: 'cell', className: field.example ? 'sl-cell-mono' : 'sl-empty-val' }, field.example || '—'),
                  h('span', { role: 'cell', className: 'sl-row-actions' },
                    h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('editFieldAria', { name: field.name }), title: t('editField'), onClick: () => openEditField(field) }, h(Icon, { name: 'pencil', size: 14 })),
                    h('button', {
                      type: 'button', className: 'sl-icon-btn sl-icon-btn--danger', 'aria-label': t('deleteFieldAria', { name: field.name }), title: t('deleteFieldAria', { name: field.name }),
                      onClick: () => setModal({ type: 'confirm', title: t('deleteFieldConfirmTitle'), message: t('deleteFieldConfirmBody', { name: field.name }), confirmLabel: t('delete'), action: () => deleteField(lib.id, table.id, field.id, field.name) }),
                    }, h(Icon, { name: 'trash', size: 14 })))))))))

      const renderConnections = () => h(Modal, { title: t('connectionsTitle'), onClose: () => setModal(null), t, wide: true },
        h('div', { className: 'sl-conn-manager-head' },
          h('p', null, t('connManagerHint')),
          h('button', { type: 'button', className: 'sl-btn sl-btn--primary sl-btn--small', onClick: () => openNewConnection(true) }, h(Icon, { name: 'plus', size: 14 }), t('connAdd'))),
        h('div', { className: 'sl-conn-list' },
          connections.map((conn) => {
            const linked = linkedTablesFor(conn.id)
            const status = conn.lastTestStatus || 'idle'
            const testing = testingConnectionId === conn.id
            return h('div', { key: conn.id, id: 'sl-connection-' + conn.id, className: 'sl-conn-card' },
              h('div', { className: 'sl-conn-card-head' },
                h('div', { style: { minWidth: 0 } },
                  h('div', { className: 'sl-conn-card-name' }, h(Icon, { name: 'database', size: 17 }), h('span', { title: conn.name }, conn.name),
                    h('span', { className: 'sl-pill' }, kindLabel(conn.kind)),
                    h('span', { className: 'sl-status sl-status--' + status }, h('span', { className: 'sl-status-dot', 'aria-hidden': 'true' }), statusLabel(conn)),
                    h('span', { className: 'sl-pill' }, conn.hasPassword ? t('connPasswordSavedShort') : t('connPasswordNone'))),
                  h('p', { className: 'sl-conn-card-meta' }, connectionWhere(conn) + (conn.kind !== 'sqlite' ? ' · ' + conn.user : '') + (conn.description ? ' · ' + conn.description : '')),
                  conn.lastTestedAt ? h('p', { className: 'sl-conn-card-meta' }, t('connTestedAt', { time: formatTime(conn.lastTestedAt) })) : null),
                h('div', { className: 'sl-conn-card-actions' },
                  h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: () => testConnection(conn), disabled: Boolean(testingConnectionId) },
                    testing ? h('span', { className: 'sl-sql-running' }, h('span', { className: 'sl-spin' }, h(Icon, { name: 'refresh', size: 13 })), t('connTesting')) : h(React.Fragment, null, h(Icon, { name: 'play', size: 12 }), t('connTest'))),
                  h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('editConnectionTitle') + '：' + conn.name, title: t('editConnectionTitle'), onClick: () => openEditConnection(conn) }, h(Icon, { name: 'pencil', size: 15 })),
                  h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('deleteConnectionConfirmTitle'), title: t('deleteConnectionConfirmTitle'), onClick: () => setModal({ type: 'confirm', title: t('deleteConnectionConfirmTitle'), message: t('deleteConnectionConfirmBody', { name: conn.name }), confirmLabel: t('deleteConnectionButton'), action: () => deleteConnection(conn), backToConnections: true }) }, h(Icon, { name: 'trash', size: 15 })))),
              conn.lastTestStatus === 'error' && conn.lastTestMessage ? h('p', { className: 'sl-conn-error', role: 'alert' }, h('strong', null, t('connLastMessage') + '：'), conn.lastTestMessage) : null,
              linked.length > 0 ? h('div', { className: 'sl-conn-linked' },
                h('h3', null, t('connLinkedTables'), h('span', { className: 'sl-section-count' }, ' (' + linked.length + ')')),
                linked.map(({ lib, table }) => h('button', { key: lib.id + ':' + table.id, type: 'button', className: 'sl-linked-table', onClick: () => openTableFromConnection(lib.id, table.id) },
                  h(Icon, { name: 'table', size: 13 }), lib.name, h('em', null, '/'), table.name))) : null)
          })))

      const dialog = modal ? h(Portal, { key: modal.type + ':' + (modal.mode || '') + ':' + ((modal.initial && modal.initial.id) || '') },
        modal.type === 'library' ? h(LibraryDialog, {
          t, mode: modal.mode, initial: modal.initial || null, onClose: () => setModal(null),
          onSubmit: async (values) => {
            if (modal.mode === 'create') await createLibrary(values)
            else await updateLibrary(modal.initial.id, values)
          },
        }) : null,
        modal.type === 'table' ? h(TableDialog, {
          t, mode: modal.mode, initial: modal.initial || null, connections, onClose: () => setModal(null),
          onSubmit: async (values) => {
            if (!selectedLib) throw new Error(t('errorGeneric'))
            if (modal.mode === 'create') await createTable(selectedLib.id, values)
            else await updateTable(selectedLib.id, modal.initial.id, values)
          },
        }) : null,
        modal.type === 'field' ? h(FieldDialog, {
          t, mode: modal.mode, initial: modal.initial || null, onClose: () => setModal(null),
          onSubmit: async (values) => {
            if (!selectedLib || !selectedTable) throw new Error(t('errorGeneric'))
            if (modal.mode === 'create') await createField(selectedLib.id, selectedTable.id, values)
            else await updateField(selectedLib.id, selectedTable.id, modal.initial.id, values)
          },
        }) : null,
        modal.type === 'connection' ? h(ConnectionDialog, {
          t, mode: modal.mode, initial: modal.initial || null, onClose: () => setModal(modal.backToConnections ? { type: 'connections' } : null),
          onSubmit: async (values) => {
            if (modal.mode === 'create') await createConnection(values)
            else await updateConnection(modal.initial.id, values)
          },
        }) : null,
        modal.type === 'connections' ? renderConnections() : null,
        modal.type === 'confirm' ? h(ConfirmDialog, {
          t, title: modal.title, message: modal.message, confirmLabel: modal.confirmLabel, onConfirm: modal.action, onClose: () => setModal(modal.backToConnections ? { type: 'connections' } : null),
        }) : null) : null

      let body
      if (status === 'loading') {
        body = h('div', { className: 'sl-center-state' },
          h('span', { className: 'sl-spin', style: { display: 'inline-flex', marginBottom: 12 } }, h(Icon, { name: 'refresh', size: 22 })),
          h('p', { role: 'status' }, t('loading')))
      } else if (status === 'error') {
        body = h('div', { className: 'sl-center-state' },
          h('span', { className: 'sl-empty-art sl-state-error' }, h(Icon, { name: 'alert', size: 30 })),
          h('h2', null, t('loadErrorTitle')),
          h('p', { role: 'alert' }, loadError),
          h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: () => { setStatus('loading'); void load() } }, h(Icon, { name: 'refresh', size: 14 }), t('retry')))
      } else if (libraries.length === 0) {
        body = h('div', { className: 'sl-center-state' },
          h(EmptyArt),
          h('h2', null, t('emptyTitle')),
          h('p', null, t('emptyBody')),
          h('button', { type: 'button', className: 'sl-btn sl-btn--primary', onClick: openNewLibrary }, h(Icon, { name: 'plus', size: 15 }), t('newLibraryAria')),
          h('p', { className: 'sl-empty-tip' }, t('emptyTip')))
      } else if (!selectedLib) {
        body = h('div', { className: 'sl-center-state' },
          h(EmptyArt),
          h('h2', null, t('noSearchTitle')),
          h('p', null, t('noSearchBody')),
          h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: () => setQuery('') }, t('clearSearchAction')))
      } else if (sqlOpen) {
        body = h(SQLConsole, { t, library: selectedLib, connections, onBack: () => setSqlOpen(false), onNewConnection: () => openNewConnection(false), onToast: showToast })
      } else if (selectedTable) {
        body = h('div', { className: 'sl-content' }, renderTableDetail(selectedLib, selectedTable))
      } else {
        body = h('div', { className: 'sl-content' }, renderDescription(selectedLib), renderTableList(selectedLib))
      }

      return h('div', { className: 'sl-page', 'data-semantic-layer-root': '' },
        h('style', null, CSS),
        renderSidebar(),
        h('main', { className: 'sl-main' }, renderTopbar(), body),
        toast ? h('div', { className: 'sl-toast', 'data-kind': toast.kind, role: 'status', 'aria-live': 'polite' }, toast.message) : null,
        dialog)
    }

    function MoreMenu({ t, items }) {
      const [open, setOpen] = useState(false)
      const wrapRef = useRef(null)
      const triggerRef = useRef(null)
      const menuRef = useRef(null)
      useEffect(() => {
        if (!open) return
        const onPointerDown = (event) => {
          if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        const first = menuRef.current && menuRef.current.querySelector('[role="menuitem"]')
        if (first) first.focus()
        return () => document.removeEventListener('pointerdown', onPointerDown, true)
      }, [open])
      const onKeyDown = (event) => {
        if (!open) return
        const list = Array.from(menuRef.current.querySelectorAll('[role="menuitem"]'))
        const index = list.indexOf(document.activeElement)
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); if (triggerRef.current) triggerRef.current.focus() }
        else if (event.key === 'ArrowDown') { event.preventDefault(); if (list.length) list[(index + 1 + list.length) % list.length].focus() }
        else if (event.key === 'ArrowUp') { event.preventDefault(); if (list.length) list[(index - 1 + list.length) % list.length].focus() }
        else if (event.key === 'Home') { event.preventDefault(); if (list.length) list[0].focus() }
        else if (event.key === 'End') { event.preventDefault(); if (list.length) list[list.length - 1].focus() }
      }
      return h('div', { className: 'sl-menu-wrap', ref: wrapRef, onKeyDown },
        h('button', {
          ref: triggerRef, type: 'button', className: 'sl-icon-btn', 'aria-label': t('moreActions'), title: t('moreActions'),
          'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen(v => !v),
          onKeyDown: e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true) } },
        }, h(Icon, { name: 'more', size: 17 })),
        open ? h('div', { className: 'sl-menu', role: 'menu', ref: menuRef, 'aria-label': t('moreActions') },
          items.map(item => item.separator
            ? h('div', { key: item.key, className: 'sl-menu-sep', role: 'separator' })
            : h('button', {
              key: item.key, type: 'button', role: 'menuitem', className: 'sl-menu-item' + (item.danger ? ' sl-menu-item--danger' : ''),
              onClick: () => { setOpen(false); if (triggerRef.current) triggerRef.current.focus(); item.onSelect() },
            }, item.icon ? h(Icon, { name: item.icon, size: 15 }) : null, item.label))) : null)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'semantic-layer: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS,
        }, SemanticLayerPage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 20, locale: NS, label: () => t('panel'),
        }, SemanticPanelIcon))
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'semantic-layer-binding', order: 20, locale: NS,
        }, SemanticBindingSeat))
      },
    }
  },
})
