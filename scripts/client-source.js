window.__ModuleLoader__.load({
  id: 'dsh-semantic-layer',
  factory(require) {
    const React = require('react')
    /* bundled updater */
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback, useId } = React

    const NS = 'semanticLayer'
    const PANEL_ID = 'semantic-layer'
    const MAX_LIB_DESC = 2000
    const MAX_IMPORT_BYTES = 10 * 1024 * 1024
    const TRINO_KINDS = ['trino', 'presto', 'starburst']
    const WAREHOUSE_KINDS = ['snowflake', 'databricks']
    const CLOUD_IDENTITY_KINDS = ['bigquery', 'athena']
    const CONNECTION_KINDS = ['mysql', 'postgres', 'sqlite', 'clickhouse', ...TRINO_KINDS, 'motherduck', 'mssql', ...WAREHOUSE_KINDS, ...CLOUD_IDENTITY_KINDS]
    const isHttpsKind = kind => kind === 'clickhouse' || TRINO_KINDS.includes(kind) || WAREHOUSE_KINDS.includes(kind)
    const isMetadataOnly = kind => isHttpsKind(kind) || ['motherduck', 'mssql', ...CLOUD_IDENTITY_KINDS].includes(kind)
    const CONNECTION_TEMPLATES = {
      mariadb: { label: 'MariaDB', kinds: ['mysql'] },
      starrocks: { label: 'StarRocks', kinds: ['mysql'], port: 9030 },
      redshift: { label: 'Amazon Redshift', kinds: ['postgres'], port: 5439, tls: true },
      alloydb: { label: 'AlloyDB', kinds: ['postgres'], tls: true },
      'cloud-sql': { label: 'Cloud SQL', kinds: ['mysql', 'postgres'], tls: true },
      rds: { label: 'Amazon RDS', kinds: ['mysql', 'postgres'], tls: true },
    }
    const connectionTypeName = (connection, t) => CONNECTION_TEMPLATES[connection.provider]?.label
      ?? ({ mysql: t('dbKindMysql'), postgres: t('dbKindPostgres'), sqlite: t('dbKindSqlite'), clickhouse: 'ClickHouse', trino: 'Trino', presto: 'Presto', starburst: 'Starburst', motherduck: 'MotherDuck', mssql: 'SQL Server', snowflake: 'Snowflake', databricks: 'Databricks', bigquery: 'BigQuery', athena: 'Amazon Athena' }[connection.kind] || connection.kind)

    const zh = {
      panel: '语义层', pageTitle: '语义层',
      languageTag: 'zh-CN', separator: '：',
      bindLabel: '选择语义库（加入对话上下文）', bindNone: '不使用语义库', bindLoading: '加载语义库…', bindErrorLoad: '语义库加载失败', bindSaveFailed: '语义库选择保存失败',
      bindSelectedTitle: '当前会话已选择语义库「{name}」，会自动加入对话上下文', bindHint: '选择一个语义库加入当前对话上下文，辅助模型写 SQL 和做数据分析',
      scopeUser: '我的语义库', libraryCountLabel: '语义库数量：{count}',
      searchPlaceholder: '搜索', searchLabel: '搜索语义库', clearSearch: '清空搜索',
      addMenu: '添加', newLibraryTitle: '新建语义库', newLibraryAria: '新建语义库',
      moreActions: '更多操作', menuExportMd: '导出 Markdown', menuExportJson: '导出 JSON',
      menuCopyId: '复制语义库 ID', menuDelete: '删除语义库',
      noDescription: '暂无简介', descTitle: '语义库描述', editDesc: '编辑语义库描述',
      save: '保存', cancel: '取消', saving: '保存中…', delete: '删除', deleting: '删除中…',
      close: '关闭', create: '创建', creating: '创建中…',
      tables: '数据表', addTable: '添加数据表',
      colName: '名称', colTableName: '表名', colDbName: '库名', colDescription: '描述', colTags: '标签',
      fieldCountPill: '{count} 个字段', scorePill: '{score} 分',
      qualityTitle: '质量分：标注完整度，满分 10 分',
      qualityHint: '质量分 {score} / 10，按表和字段的标注完整度计算。', detailQuality: '质量分', detailFieldCount: '字段数', fieldPosition: '序号', fieldRemark: '字段备注',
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
      createLibrary: '新建语义库', renameLibrary: '重命名语义库',
      createTableTitle: '添加数据表', editTableTitle: '编辑数据表',
      tableDisplayName: '名称', tableDisplayNamePlaceholder: '例如：订单明细',
      tablePhysicalName: '表名', tablePhysicalNamePlaceholder: '例如：dwd_order_detail',
      tableDatabase: '库名', tableDatabasePlaceholder: '例如：dwd',
      tableDesc: '描述', tableDescPlaceholder: '这张表存什么数据、一行代表什么、适合回答哪些问题？',
      tableTags: '标签', tableTagsPlaceholder: '用逗号分隔，例如 dola、订单、核心表', tableTagsHint: '用逗号分隔，最多 20 个。',
      editFieldTitle: '编辑字段', fieldsTitle: '字段',
      fieldName: '字段名', physicalFieldName: '物理字段名',
      fieldType: '类型', physicalFieldType: '数据库字段类型', physicalFieldHint: '物理字段名和类型来自数据库结构，不在此处编辑。',
      fieldDesc: '业务含义', fieldDescPlaceholder: '这个字段怎么算、包含什么、不包含什么？例如：支付口径成交金额，不含退款。',
      fieldAlias: '别名 / 业务黑话', fieldAliasPlaceholder: '例如：成交额、GMV',
      fieldExample: '示例值', fieldExamplePlaceholder: '例如：1280.50',
      backToTables: '返回数据表', editTable: '编辑数据表', deleteTable: '删除数据表',
      edit: '编辑', editField: '编辑字段',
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
      connectionsEmptyTitle: '还没有数据库连接', connectionsEmptyBody: '配置一个 MySQL、PostgreSQL 或 SQLite 连接并关联数据表后，Agent 即可执行只读查询。',
      connectionsSideHint: '在这里管理数据库连接，再到语义库里关联数据表并查询数据。',
      newConnection: '新建连接', newConnectionTitle: '新建数据库连接', editConnectionTitle: '编辑数据库连接',
      connButton: '数据库连接', connButtonTitle: '添加或管理数据库连接', connManagerHint: '连接配置保存在本机；密码保存在 DSH 凭证服务中，不会回显。', connAdd: '添加数据库连接',
      fileImport: '导入 CSV / Excel', fileImportTarget: '目标语义库', fileImportNoLibrary: '请先新建语义库，再导入 CSV 或 Excel 文件。',
      fileImportSource: '本地文件', fileImportHelp: '导入会创建只读快照，原文件不变，后续修改也不会同步。Excel 每张非空工作表各生成一张表；公式不重新计算，未保存的结果留空。',
      fileImportDuplicate: '数据源名称已被占用，请填写其他名称。', fileImportAlreadyRunning: '已有文件正在导入，请稍后重试。',
      fileImportUnlinkFirst: '请先删除下列语义表或解除它们与此数据源的关联，再删除快照。',
      fileImportFormat: '支持 UTF-8 逗号分隔的 CSV 或 Excel (.xlsx)，最大 10 MiB。首个非空行用作表头。',
      fileImportName: '连接名称（选填）', fileImportNameHint: '留空时使用不带扩展名的文件名。',
      fileImportSubmit: '导入', fileImportBusy: '正在导入文件并创建数据表…', fileImportDone: '已从「{name}」导入 {count} 张数据表', fileImportDoneOne: '已从「{name}」导入 1 张数据表',
      fileImportInvalid: '无法导入此文件。请检查文件格式和表头后重试。',
      fileImportUnconfirmed: '无法确认导入是否完成。再次导入前，请先在目标语义库中查看是否已有新表。',
      fileImportType: '请选择 .csv 或 .xlsx 文件。不支持旧版 Excel (.xls) 文件。', fileImportTooLarge: '文件超过 10 MiB。请缩小文件后重试。',
      fileImportEmpty: '文件中没有可导入的数据表。请检查表头和内容。', fileImportCsv: '此 CSV 文件的格式无效。请重新导出为以逗号分隔的 CSV。',
      fileImportXlsx: '无法读取此 Excel 工作簿。请另存为有效的 .xlsx 文件后重试。', fileImportEncoding: 'CSV 不是 UTF-8 编码。请重新导出为 UTF-8 CSV。',
      fileImportShape: '数据行的列与表头不匹配。请检查表头和各行的列数。', fileImportLimit: '数据量超出导入限制。请拆分成较小的文件后重试。',
      fileImportTimeout: '导入超时。请尝试导入较小的文件。', fileImportSnapshot: '文件快照 · 只读',
      fileImportTestFailed: '无法打开导入的快照。请尝试重新导入原文件。',
      deleteFileImportConfirmBody: '确定删除「{name}」及其只读快照吗？原文件不会被修改或删除。',
      recheckTableSource: '已切换到新连接。请重新选择数据表，或确认草稿中的库名和物理表名仍适用。',
      connectionName: '连接名称', connectionNamePlaceholder: '例如：只读数仓', connectionDescription: '用途说明', connectionDescriptionPlaceholder: '例如：核心交易只读库，用于订单分析',
      connectionKind: '数据库类型', connectionHost: '主机地址', connectionHostPlaceholder: '例如：db.internal 或 127.0.0.1', connectionPort: '端口', connectionPortPlaceholder: '3306',
      connectionUser: '用户名', connectionUserPlaceholder: '建议使用只读账号', connectionPassword: '密码', connectionPasswordPlaceholderNew: '数据库密码（可留空）', connectionPasswordPlaceholderEdit: '留空保持不变',
      connectionDatabase: '数据库名', connectionDatabasePlaceholder: '例如：dwd', connectionFilePath: 'SQLite 文件路径', connectionFilePathPlaceholder: '例如：/data/shop.sqlite',
      connectionFilePathHint: '绝对路径，或相对于 DSH_HOME/semantic-layer 的路径。只读打开，不会创建新文件。', connectionSsl: '使用 TLS（不校验证书）',
      connectionPasswordSaved: '密码已保存在 DSH 凭证服务中，不会显示，也不会写入知识文件。', connectionPasswordNotSaved: '尚未保存密码。', clearSavedPassword: '清除已保存的密码', connectionKindLocked: '连接类型创建后不可修改。',
      connectionFilePathRequired: '请填写 SQLite 数据库文件路径', connectionHostRequired: '请填写主机地址', connectionUserRequired: '请填写用户名', connectionDatabaseRequired: '请填写数据库名', connectionPortInvalid: '端口必须是 1 到 65535 之间的整数',
      connectionCreate: '保存并创建', connectionEditing: '保存修改', connectionSaving: '保存中…',
      connTest: '测试连接', connTesting: '测试中…', connTestOk: '连接测试成功', connTestFailed: '连接测试失败，请查看卡片上的错误信息',
      connStatusOk: '连接正常', connStatusError: '连接失败', connStatusUntested: '尚未测试', connTestedAt: '测试于 {time}', connPasswordSavedShort: '已保存', connPasswordNone: '未设置', connLinkedTables: '关联表', connLinkedCount: '{count} 张', connLastMessage: '错误信息',
      toastConnectionCreated: '已创建数据库连接「{name}」', toastConnectionUpdated: '已保存数据库连接修改', toastConnectionDeleted: '已删除数据库连接「{name}」',
      deleteConnectionConfirmTitle: '删除数据库连接', deleteConnectionConfirmBody: '确定删除数据库连接「{name}」吗？连接配置和已保存的密码会一并删除，无法恢复。', deleteConnectionButton: '删除连接',
      errorInUse: '该连接正被数据表使用，请先解除这些数据表的关联', errorNoCredentials: '当前 DSH 未提供凭证服务，无法保存数据库密码', errorQueryRejected: '只允许执行单条只读 SELECT / WITH 查询（禁止写入、DDL、多语句与可执行注释）', errorQueryFailed: '查询失败：{detail}', errorDbUnavailable: '数据库连接失败：{detail}', errorQueryTimeout: '查询超时，请缩小查询范围或添加过滤条件后重试', errorNoDriver: '数据库驱动不可用：{detail}',
      tableConnection: '数据库连接', tableConnectionHint: '选择 Agent 对这张表执行只读查询时使用的连接。', tableNoConnection: '暂不关联', tableConnectionNone: '未关联数据库连接',
      pickTableFromConnection: '从连接选择表', pickTablePlaceholder: '选择要添加的数据表或视图', pickTableLoading: '正在拉取数据表…', pickTableEmpty: '该连接下没有可用的数据表或视图', pickTableError: '拉取数据表失败：{message}', pickTableRetry: '重试', pickTableHint: '已从连接拉取 {count} 张表/视图，选择后会自动填入表名；仍可手动修改。', pickTableViewSuffix: '视图',
      dbKindMysql: 'MySQL', dbKindPostgres: 'PostgreSQL', dbKindSqlite: 'SQLite',
      connectionTemplate: '连接模板', connectionProtocol: '数据库协议', cloudConnectionTls: '使用 TLS 并验证服务器证书',
      mssqlHint: '使用 SQL Server 登录名、密码和只读账号。默认端口 1433。命名实例请填写主机和实际 TCP 端口，不填实例名。必须验证 TLS 证书；不支持 Windows 集成认证。',
      mssqlPasswordRequired: '请输入 SQL Server 登录密码。',
      warehouseName: '计算仓库名称', warehouseIdLabel: 'SQL 仓库 ID', warehouseInvalid: '请填写有效的仓库名称或 ID。', snowRole: '角色（可选）', snowDbSchema: '数据库 / 模式', warehouseTokenRequired: '请输入此连接的只读访问令牌。',
      snowflakeHint: '填写 Snowflake 官方账号主机名，使用限定为只读角色的程序化访问令牌（PAT）。数据库、模式、仓库和角色区分大小写。',
      databricksHint: '填写 Databricks 官方工作区主机名、SQL 仓库 ID 和只读访问令牌。仅支持直接返回的查询结果。',
      bigqueryScope: '项目 / 数据集', athenaScope: '目录 / 数据库', cloudLocation: '位置或区域', athenaWorkgroup: '工作组', bigqueryScopeInvalid: '请输入项目 ID/数据集，例如 my-project/analytics。', athenaScopeInvalid: '请输入目录/数据库，例如 AwsDataCatalog/analytics。', cloudLocationInvalid: '请输入有效的数据位置或区域。', athenaWorkgroupInvalid: '请输入有效的 Athena 工作组名。',
      bigqueryTestNote: '测试会提交查询任务。', athenaTestNote: '测试会提交查询，可能产生费用和结果文件。',
      bigqueryHint: '使用运行 DSH 的 Google 应用默认凭证，不在此处粘贴密钥。测试连接也会提交查询任务，单次计费扫描上限为 1 GiB。', athenaHint: '使用运行 DSH 的 AWS 凭证链。选择启用了引擎 v3、强制工作组配置且已配置查询结果的工作组。测试连接也会提交查询任务，可能产生费用和结果文件。', cloudIdentityLabel: '宿主云身份',
      warehouseHostInvalid: '请输入该服务的官方主机名，不含 https:// 或路径。', warehouseDatabaseInvalid: '用 / 分隔数据库或目录与模式，两部分都不要加引号。', snowRoleInvalid: '角色名称不要加引号。',
      cloudCaHint: '若端点使用私有或云厂商专用 CA，请先在运行 DSH 的环境中配置信任，再测试连接。',
      clickhouseHint: '填写 ClickHouse HTTPS 接口（默认端口 8443），并使用仅有 SELECT 权限的账号。该类型同步字段时不会采集示例值。',
      accessToken: '访问令牌', tokenRequired: '请输入 MotherDuck 只读访问令牌。', motherduckHint: '填写 MotherDuck 官方区域端点和具体数据库名。固定使用端口 5432、用户 postgres，并验证 TLS 证书。请使用只读令牌。',
      motherduckHostInvalid: '请输入官方区域主机名，例如 pg.us-east-1-aws.motherduck.com。', tokenSaved: '令牌已保存在 DSH 凭证服务中。',
      clickhouseHostHint: '只填主机名或 IP，不含协议、端口和路径。', syncMetadataHint: '只同步字段结构，不采集示例值。',
      catalogSchema: '目录 / 模式', catalogSchemaRequired: '请输入 catalog/schema（例如 hive/default）。', trinoHint: '使用 HTTPS（默认端口 443）和只读账号。支持无认证或用户名/密码（Basic），不支持 SSO 或令牌。',
      charCount: '{count} / 2000',
    }
    const en = {
      panel: 'Semantic layer', pageTitle: 'Semantic layer',
      languageTag: 'en', separator: ': ',
      bindLabel: 'Choose semantic library (adds to conversation context)', bindNone: 'No semantic library', bindLoading: 'Loading libraries…', bindErrorLoad: 'Could not load libraries', bindSaveFailed: 'Could not save the library selection',
      bindSelectedTitle: 'This conversation uses semantic library “{name}”; it is added to the conversation context automatically', bindHint: 'Choose a semantic library for this conversation to guide SQL and data analysis',
      scopeUser: 'My libraries', libraryCountLabel: 'Library count: {count}',
      searchPlaceholder: 'Search', searchLabel: 'Search semantic libraries', clearSearch: 'Clear search',
      addMenu: 'Add', newLibraryTitle: 'New semantic library', newLibraryAria: 'New semantic library',
      moreActions: 'More actions', menuExportMd: 'Export Markdown', menuExportJson: 'Export JSON',
      menuCopyId: 'Copy library ID', menuDelete: 'Delete semantic library',
      noDescription: 'No description yet', descTitle: 'Library description', editDesc: 'Edit library description',
      save: 'Save', cancel: 'Cancel', saving: 'Saving…', delete: 'Delete', deleting: 'Deleting…',
      close: 'Close', create: 'Create', creating: 'Creating…',
      tables: 'Tables', addTable: 'Add table',
      colName: 'Name', colTableName: 'Table name', colDbName: 'Database', colDescription: 'Description', colTags: 'Tags',
      fieldCountPill: '{count} fields', scorePill: '{score} pts',
      qualityTitle: 'Quality score: annotation completeness, out of 10',
      qualityHint: 'Quality score {score} / 10 measures table and field annotation completeness.', detailQuality: 'Quality score', detailFieldCount: 'Field count', fieldPosition: 'No.', fieldRemark: 'Field notes',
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
      createLibrary: 'New semantic library', renameLibrary: 'Rename semantic library',
      createTableTitle: 'Add table', editTableTitle: 'Edit table',
      tableDisplayName: 'Name', tableDisplayNamePlaceholder: 'e.g. Order details',
      tablePhysicalName: 'Table name', tablePhysicalNamePlaceholder: 'e.g. dwd_order_detail',
      tableDatabase: 'Database', tableDatabasePlaceholder: 'e.g. dwd',
      tableDesc: 'Description', tableDescPlaceholder: 'What does this table store, what is one row, and which questions is it good for?',
      tableTags: 'Tags', tableTagsPlaceholder: 'Comma-separated, e.g. dola, orders, core', tableTagsHint: 'Separate with commas; up to 20 tags.',
      editFieldTitle: 'Edit field', fieldsTitle: 'Fields',
      fieldName: 'Field name', physicalFieldName: 'Physical field name',
      fieldType: 'Type', physicalFieldType: 'Database field type', physicalFieldHint: 'Physical names and types come from the database schema and cannot be edited here.',
      fieldDesc: 'Business meaning', fieldDescPlaceholder: 'How is it calculated, what is included or excluded? e.g. Paid GMV, excluding refunds.',
      fieldAlias: 'Alias / business slang', fieldAliasPlaceholder: 'e.g. GMV, turnover',
      fieldExample: 'Example value', fieldExamplePlaceholder: 'e.g. 1280.50',
      backToTables: 'Back to tables', editTable: 'Edit table', deleteTable: 'Delete table',
      edit: 'Edit', editField: 'Edit field',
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
      connectionsEmptyTitle: 'No database connections yet', connectionsEmptyBody: 'Configure a MySQL, PostgreSQL or SQLite connection and link tables so the agent can run read-only queries.',
      connectionsSideHint: 'Manage database connections here, then link tables in a semantic library and query the data.',
      newConnection: 'New connection', newConnectionTitle: 'New database connection', editConnectionTitle: 'Edit database connection',
      connButton: 'Database connections', connButtonTitle: 'Add or manage database connections', connManagerHint: 'Connection settings stay on this machine; passwords are kept in the DSH credential service and never shown.', connAdd: 'Add database connection',
      fileImport: 'Import CSV / Excel', fileImportTarget: 'Destination library', fileImportNoLibrary: 'Create a semantic library before importing a CSV or Excel file.',
      fileImportSource: 'Local file', fileImportHelp: 'Import creates a read-only snapshot. The original file is unchanged, and later edits are not synced. Each nonempty Excel worksheet becomes a table. Formulas are not recalculated; unsaved results are left blank.',
      fileImportDuplicate: 'That data source name is already in use. Enter a different name.', fileImportAlreadyRunning: 'Another file is being imported. Try again shortly.',
      fileImportUnlinkFirst: 'Delete or unlink the semantic tables listed below before deleting the snapshot.',
      fileImportFormat: 'Choose a comma-separated UTF-8 CSV or Excel (.xlsx) file, up to 10 MiB. The first nonempty row supplies the column headers.',
      fileImportName: 'Connection name (optional)', fileImportNameHint: 'If left blank, the filename without its extension is used.',
      fileImportSubmit: 'Import', fileImportBusy: 'Importing the file and creating tables…', fileImportDone: 'Imported {count} tables from “{name}”', fileImportDoneOne: 'Imported 1 table from “{name}”',
      fileImportInvalid: 'Could not import this file. Check the file format and column headers and try again.',
      fileImportUnconfirmed: 'Could not confirm that the import finished. Check the destination library for new tables before importing again.',
      fileImportType: 'Choose a .csv or .xlsx file. Older Excel (.xls) files are not supported.', fileImportTooLarge: 'The file exceeds 10 MiB. Reduce its size and try again.',
      fileImportEmpty: 'There are no tables to import. Check the file for headers and data.', fileImportCsv: 'This CSV is not formatted correctly. Export it as a comma-separated CSV and try again.',
      fileImportXlsx: 'Could not read this Excel workbook. Save it as a valid .xlsx file and try again.', fileImportEncoding: 'This CSV is not encoded as UTF-8. Export it as a UTF-8 CSV and try again.',
      fileImportShape: 'Data rows do not match the headers. Check the headers and the number of columns in each row.', fileImportLimit: 'The data exceeds the import limits. Split it into smaller files and try again.',
      fileImportTimeout: 'The import timed out. Try importing a smaller file.', fileImportSnapshot: 'File snapshot · Read-only',
      fileImportTestFailed: 'Could not open the imported snapshot. Try importing the original file again.',
      deleteFileImportConfirmBody: 'Delete “{name}” and its read-only snapshot? The original file will not be changed or deleted.',
      recheckTableSource: 'The new connection is selected. Choose a table again or verify the database and physical table name in your draft.',
      connectionName: 'Connection name', connectionNamePlaceholder: 'e.g. Read-only warehouse', connectionDescription: 'Purpose', connectionDescriptionPlaceholder: 'e.g. Read-only production database for order analysis',
      connectionKind: 'Database type', connectionHost: 'Host', connectionHostPlaceholder: 'e.g. db.internal or 127.0.0.1', connectionPort: 'Port', connectionPortPlaceholder: '3306',
      connectionUser: 'User', connectionUserPlaceholder: 'Prefer a read-only account', connectionPassword: 'Password', connectionPasswordPlaceholderNew: 'Database password (optional)', connectionPasswordPlaceholderEdit: 'Leave blank to keep current password',
      connectionDatabase: 'Database', connectionDatabasePlaceholder: 'e.g. dwd', connectionFilePath: 'SQLite file path', connectionFilePathPlaceholder: 'e.g. /data/shop.sqlite',
      connectionFilePathHint: 'Use an absolute path, or one relative to DSH_HOME/semantic-layer. Opened read-only; no new file is created.', connectionSsl: 'Use TLS (certificate not verified)',
      connectionPasswordSaved: 'The password is stored in the DSH credential service. It is never shown or written to the knowledge file.', connectionPasswordNotSaved: 'No password saved yet.', clearSavedPassword: 'Clear saved password', connectionKindLocked: 'The database type cannot be changed after creation.',
      connectionFilePathRequired: 'Enter the SQLite database file path', connectionHostRequired: 'Enter the host', connectionUserRequired: 'Enter the user name', connectionDatabaseRequired: 'Enter the database name', connectionPortInvalid: 'Port must be an integer from 1 to 65535',
      connectionCreate: 'Save and create', connectionEditing: 'Save changes', connectionSaving: 'Saving…',
      connTest: 'Test connection', connTesting: 'Testing…', connTestOk: 'Connection test passed', connTestFailed: 'Connection test failed. See the error on the card.',
      connStatusOk: 'Connected', connStatusError: 'Connection failed', connStatusUntested: 'Not tested', connTestedAt: 'Tested at {time}', connPasswordSavedShort: 'Saved', connPasswordNone: 'Not set', connLinkedTables: 'Linked tables', connLinkedCount: '{count}', connLastMessage: 'Error',
      toastConnectionCreated: 'Created database connection “{name}”', toastConnectionUpdated: 'Database connection changes saved', toastConnectionDeleted: 'Deleted database connection “{name}”',
      deleteConnectionConfirmTitle: 'Delete database connection', deleteConnectionConfirmBody: 'Delete database connection “{name}”? Its configuration and saved password will be permanently removed.', deleteConnectionButton: 'Delete connection',
      errorInUse: 'This connection is used by one or more tables. Unlink those tables first.', errorNoCredentials: 'This DSH installation does not provide a credential service, so the database password cannot be saved.', errorQueryRejected: 'Only one read-only SELECT or WITH query is allowed. Writes, DDL, multiple statements and executable comments are rejected.', errorQueryFailed: 'Query failed: {detail}', errorDbUnavailable: 'Could not connect to the database: {detail}', errorQueryTimeout: 'The query timed out. Narrow its scope or add filters and try again.', errorNoDriver: 'Database driver unavailable: {detail}',
      tableConnection: 'Database connection', tableConnectionHint: 'Choose the connection the agent uses for read-only queries on this table.', tableNoConnection: 'Not linked for now', tableConnectionNone: 'No database connection linked',
      pickTableFromConnection: 'Pick a table from the connection', pickTablePlaceholder: 'Choose a table or view to add', pickTableLoading: 'Fetching tables…', pickTableEmpty: 'No tables or views found on this connection', pickTableError: 'Could not fetch tables: {message}', pickTableRetry: 'Retry', pickTableHint: '{count} tables/views fetched. Choosing one fills the table name; you can still edit it.', pickTableViewSuffix: 'view',
      dbKindMysql: 'MySQL', dbKindPostgres: 'PostgreSQL', dbKindSqlite: 'SQLite',
      connectionTemplate: 'Connection template', connectionProtocol: 'Database protocol', cloudConnectionTls: 'Use TLS and verify the server certificate',
      mssqlHint: 'Use SQL Server login credentials and a read-only account. Default port 1433. For named instances, enter the host and actual TCP port, not the instance name. Verified TLS is required; Windows integrated authentication is not supported.',
      mssqlPasswordRequired: 'Enter the SQL Server login password.',
      warehouseName: 'Warehouse name', warehouseIdLabel: 'SQL warehouse ID', warehouseInvalid: 'Enter a valid warehouse name or ID.', snowRole: 'Role (optional)', snowDbSchema: 'Database / schema', warehouseTokenRequired: 'Enter a read-only access token for this connection.',
      snowflakeHint: 'Enter your Snowflake account host and a programmatic access token (PAT) restricted to a read-only role. Database, schema, warehouse and role names are case-sensitive.',
      databricksHint: 'Enter the official Databricks workspace host, SQL warehouse ID and a read-only access token. Direct query results only.',
      bigqueryScope: 'Project / dataset', athenaScope: 'Catalog / database', cloudLocation: 'Location or region', athenaWorkgroup: 'Workgroup', bigqueryScopeInvalid: 'Enter project ID/dataset, e.g. my-project/analytics.', athenaScopeInvalid: 'Enter catalog/database, e.g. AwsDataCatalog/analytics.', cloudLocationInvalid: 'Enter a valid data location or region.', athenaWorkgroupInvalid: 'Enter a valid Athena workgroup name.',
      bigqueryTestNote: 'Testing submits a query job.', athenaTestNote: 'Testing submits a query and may incur charges or create result files.',
      bigqueryHint: 'Uses Google Application Default Credentials from the DSH runtime. Do not paste keys here. Connection tests also submit a job. Each query is capped at 1 GiB billed.', athenaHint: 'Uses the AWS credential chain from the DSH runtime. Select an engine v3 workgroup with enforced configuration and query results configured. Connection tests also submit a query, which may incur charges and create result files.', cloudIdentityLabel: 'Runtime cloud identity',
      warehouseHostInvalid: 'Enter the official service hostname, without https:// or a path.', warehouseDatabaseInvalid: 'Separate the database or catalog and schema with /. Do not quote either name.', snowRoleInvalid: 'Enter an unquoted role name.',
      cloudCaHint: 'If the endpoint uses a private or provider-specific CA, configure trust in the DSH runtime before testing the connection.',
      clickhouseHint: 'Use a ClickHouse HTTPS endpoint (default port 8443) and a SELECT-only account. Field sync does not collect sample values for this connection type.',
      accessToken: 'Access token', tokenRequired: 'Enter a read-only MotherDuck access token.', motherduckHint: 'Enter the official regional MotherDuck host and a named database. Uses port 5432, user postgres and verified TLS. Use a read-only token.',
      motherduckHostInvalid: 'Enter an official regional host, e.g. pg.us-east-1-aws.motherduck.com.', tokenSaved: 'The token is stored in the DSH credential service.',
      clickhouseHostHint: 'Enter only the hostname or IP, without a protocol, port or path.', syncMetadataHint: 'Sync field metadata without collecting sample values.',
      catalogSchema: 'Catalog / schema', catalogSchemaRequired: 'Enter catalog/schema (e.g. hive/default).', trinoHint: 'Use HTTPS (port 443 by default) and a read-only account. Supports no authentication or HTTP Basic; SSO and tokens are not supported.',
      charCount: '{count} / 2000',
    }

    Object.assign(zh, {
      knowledge: '知识', addDocument: '添加业务文档', addRule: '添加分析规则', addQuestion: '添加示例问题', ruleList: '分析规则', templateList: '分析案例', docList: '业务文档', questionList: '示例问题',
      ruleHelp: '记录分析规范、取数口径和输出要求。', templateHelp: '记录业务问题、分析方法与参考 SQL；参考 SQL 不会自动执行。',
      exampleQuestion: '业务问题', exampleApproach: '分析思路', exampleCaveats: '注意事项', relatedMetrics: '关联指标', allRelationships: '全部关联关系',
      exampleReference: '分析案例「{name}」仍在引用此项。可在案例中调整适用范围；旧指标关联可请 Agent 解除。', exampleReview: '案例内容已修改，已切回草稿。复核后可重新选择「已验证」。',
      addExample: '添加分析案例',
      docHelp: '整理 Markdown 或纯文本文档，作为分析参考。',
      questionHelp: '每个库最多保存 5 个示例问题。可用 #{建议修改内容} 标出待替换的部分。',
      emptyKnowledge: '暂无内容', scopeAllTables: '库内全部数据表',
      scopeTable: '适用范围', updated: '更新时间',
      knowledgeContent: '内容', documentFile: '从本地文件导入', documentFileError: '请选用不超过 900 KB 的 UTF-8 文本文件。',
      sqlCode: 'SQL 代码', questionPrompt: '问题内容', editKnowledge: '编辑：{name}', deleteKnowledge: '删除「{name}」？',
      knowledgeSaved: '已保存', knowledgeDeleted: '已删除', knowledgeCopied: '已复制问题内容', knowledgeCopyFailed: '无法复制问题内容', copyQuestion: '复制问题内容',
      moveTable: '移动或复制数据表', moveTarget: '目标语义库', moveKeep: '在原语义库保留副本', movedTable: '已移至「{name}」', copiedTable: '已复制至「{name}」',
      tableGrain: '时间粒度', tableCoverage: '表范围', notConfigured: '未配置',
      grain_s: '秒', grain_mi: '分钟', grain_h: '小时', grain_d: '天', grain_w: '周', grain_m: '月', grain_q: '季度', grain_y: '年', grain_none: '无时间粒度',
      coverage_incremental: '增量表', coverage_full: '全量表', coverage_snapshot: '快照表', fieldAiName: 'AI 字段名', fieldEnumMap: '枚举值翻译',
           sourceStep: '选择来源', annotateStep: '标注表知识', reviewStep: '确认保存', previousStep: '上一步', nextStep: '下一步',
      reviewSource: '数据来源', reviewAnnotations: '业务标注',
      copyTableAction: '复制表', moveTableAction: '移动表', moveHelp: '移动会一并转移该表专属的规则和分析案例。请先解除跨库引用；复制只复制表及字段标注。',
      syncColumns: '同步字段', syncingColumns: '正在同步…', syncColumnsFailed: '无法同步字段：{message}',
      columnsSynced: '字段已同步，已有标注保留', syncEmptyHint: '点击「同步字段」从数据库导入字段。',
      linkTableToSync: '编辑数据表，填写物理表名并关联数据库连接后即可同步字段。', editAiField: '编辑 {name} 的 AI 字段名', addAiFieldLabel: '填写 AI 字段名',
      editFieldEnums: '编辑 {name} 的枚举翻译', enterFieldEnums: '录入', fieldEnumsHint: '建议每行填写一组原值和含义，例如：1 = 有效。清空后保存可删除翻译。',
      syncColumnsHint: '同步字段结构，并为留空的示例采集最多 3 个值。示例可能进入对话上下文。',
      columnsSkipped: '已有标注保留；{count} 个字段因名称不兼容未导入', columnSourceChanged: '同步期间表或连接配置发生变化，请刷新后重试。',
      columnsNotFound: '没有找到可读取的字段，请检查表名、库名和数据库账号权限。',
    })
    Object.assign(en, {
      knowledge: 'Knowledge', addDocument: 'Add business document', addRule: 'Add analysis rule', addQuestion: 'Add sample question', ruleList: 'Analysis rules', templateList: 'Analysis examples', docList: 'Business documents', questionList: 'Sample questions',
      ruleHelp: 'Capture analysis conventions, metric definitions, and output requirements.', templateHelp: 'Save a business question, approach and reference SQL. Examples do not run automatically.',
      exampleQuestion: 'Business question', exampleApproach: 'Approach', exampleCaveats: 'Caveats', relatedMetrics: 'Related metrics', allRelationships: 'All relationships',
      exampleReference: 'The analysis example “{name}” still references this item. Edit its scope or ask the agent to remove a legacy metric link.', exampleReview: 'Example changed. Status reset to Draft. Select Verified again after review.',
      addExample: 'Add analysis example',
      docHelp: 'Keep Markdown or plain-text documents as references for analysis.',
      questionHelp: 'Save up to 5 questions per library. Use #{suggested text} to mark parts to replace.',
      emptyKnowledge: 'Nothing here yet', scopeAllTables: 'All tables in this library',
      scopeTable: 'Scope', updated: 'Last updated',
      knowledgeContent: 'Content', documentFile: 'Import a local file', documentFileError: 'Choose a UTF-8 text file no larger than 900 KB.',
      sqlCode: 'SQL code', questionPrompt: 'Question prompt', editKnowledge: 'Edit: {name}', deleteKnowledge: 'Delete “{name}”?',
      knowledgeSaved: 'Saved', knowledgeDeleted: 'Deleted', knowledgeCopied: 'Question prompt copied', knowledgeCopyFailed: 'Could not copy the question prompt', copyQuestion: 'Copy question prompt',
      moveTable: 'Move or copy table', moveTarget: 'Destination library', moveKeep: 'Keep the table in the original library', movedTable: 'Moved to “{name}”', copiedTable: 'Copied to “{name}”',
      tableGrain: 'Time granularity', tableCoverage: 'Table coverage', notConfigured: 'Not configured',
      grain_s: 'Second', grain_mi: 'Minute', grain_h: 'Hour', grain_d: 'Day', grain_w: 'Week', grain_m: 'Month', grain_q: 'Quarter', grain_y: 'Year', grain_none: 'No time granularity',
      coverage_incremental: 'Incremental', coverage_full: 'Full', coverage_snapshot: 'Snapshot', fieldAiName: 'AI field label', fieldEnumMap: 'Enum translations',
           sourceStep: 'Choose source', annotateStep: 'Annotate table', reviewStep: 'Review and save', previousStep: 'Back', nextStep: 'Next',
      reviewSource: 'Data source', reviewAnnotations: 'Business annotations',
      copyTableAction: 'Copy table', moveTableAction: 'Move table', moveHelp: 'Moving transfers table-scoped rules and examples. Remove cross-library references first. Copying only copies the table and field annotations.',
      syncColumns: 'Sync fields', syncingColumns: 'Syncing…', syncColumnsFailed: 'Could not sync fields: {message}',
      columnsSynced: 'Fields synced. Existing annotations kept.', syncEmptyHint: 'Select Sync fields to import columns from the database.',
      linkTableToSync: 'Edit the table to set its physical name and link a database connection before syncing.', editAiField: 'Edit AI field label for {name}', addAiFieldLabel: 'Set AI field label',
      editFieldEnums: 'Edit enum translations for {name}', enterFieldEnums: 'Enter', fieldEnumsHint: 'Use one value and meaning per line, for example: 1 = Active. Save an empty field to clear its translations.',
      syncColumnsHint: 'Sync field metadata and fill blank examples with up to 3 values. Saved examples can appear in conversation context.',
      columnsSkipped: 'Existing annotations kept; {count} fields were skipped because their names are unsupported.', columnSourceChanged: 'The table or connection changed during sync. Refresh and try again.',
      columnsNotFound: 'No readable columns found. Check the table name, database name, and account permissions.',
    })
    Object.assign(zh, {
      metrics: '指标', relationships: '关联关系', addMetric: '添加指标', addRelationship: '添加关联关系',
      aliasLimit: '最多 20 个别名，每个不超过 80 个字符。', chooseCardinality: '选择关联基数', offlineFields: '关联数据库并填写物理表名后，即可同步字段。',
      metricHelp: '定义业务口径、来源表和计算方式。表达式仅作为分析参考，不会自动执行。',
      metricSearch: '搜索名称、别名或业务定义', metricAll: '全部', metricSources: '全部来源表', metricName: '指标名称',
      metricReset: '清除筛选', metricNone: '没有匹配的指标', metricCount: '显示 {shown} / {total} 个指标',
      metricFormulaHint: '表达式仅供参考，不会自动执行。',
      metricHidden: '「{name}」已更新，不符合当前筛选条件。',
      relationshipHelp: '按来源表到目标表的方向定义关联字段、基数及重复计算风险。',
      needMetricTable: '请先在库中添加一张数据表，再定义指标。', needRelationshipTables: '请先添加两张不同的数据表，并同步两张表的字段。',
      noMetrics: '还没有指标', noRelationships: '还没有关联关系', assetDetails: '查看详情',
      tableId: '来源表', definition: '业务定义', expression: '计算表达式', aliases: '别名（逗号分隔）', filter: '指标过滤条件', unit: '单位',
      aggregationNote: '聚合限制', status: '状态', draft: '草稿', verified: '已验证', deprecated: '已废弃',
      fromTableId: '来源表', toTableId: '目标表', fromField: '来源字段', toField: '目标字段', cardinality: '关联基数（来源 : 目标）', joinType: '关联方式', condition: '附加条件', risk: '关联风险',
      tableDetails: '表详情', tableConstraints: '数据粒度与使用约束', rowGrain: '一行代表什么', uniqueKey: '唯一键', partitionField: '分区字段', timeField: '业务时间字段', defaultFilter: '默认过滤条件', timezone: '时区', usageNotes: '适用场景与注意事项', semanticType: '语义类型',
      rowGrainHint: '例如：每个用户每天一行', semanticTypeHint: '例如：金额、标识符、维度', unitHint: '例如：元、秒、人', aggregationHint: '例如：跨天需重新去重',
      chooseTable: '选择数据表', chooseField: '选择字段', inputRequired: '请填写「{label}」', assetInUse: '存在引用。请检查数据表约束、关联关系、指标、规则和案例后重试。',
      completeTableFields: '前往「{name}」同步字段', missingFieldOptions: '仅列出已登记字段的数据表。',
      metricNeedsReview: '口径已变更，已切回草稿。复核后可重新选择「已验证」。',
      backToMetrics: '返回指标', backToRelationships: '返回关联关系',
      metricReference: '指标「{name}」仍在使用该项，请先修改指标定义。', relationshipReference: '关联关系「{name}」仍在使用该项，请先调整关联关系。', tableReference: '数据表「{name}」仍在使用该项，请先修改表约束。',
    })
    Object.assign(en, {
      metrics: 'Metrics', relationships: 'Relationships', addMetric: 'Add metric', addRelationship: 'Add relationship',
      aliasLimit: 'Up to 20 aliases, each at most 80 characters.', chooseCardinality: 'Choose cardinality', offlineFields: 'Link a database and enter the physical table name to sync fields.',
      metricHelp: 'Define the business meaning, source table and calculation. Expressions are references, not executable queries.',
      metricSearch: 'Search names, aliases or definitions', metricAll: 'All', metricSources: 'All source tables', metricName: 'Metric name',
      metricReset: 'Clear filters', metricNone: 'No matching metrics', metricCount: 'Showing {shown} of {total} metrics',
      metricFormulaHint: 'Expressions are for reference only and do not run automatically.',
      metricHidden: '“{name}” was updated and no longer matches these filters.',
      relationshipHelp: 'Specify join keys, cardinality and risks of double counting, from source to target.',
      needMetricTable: 'Add a table to this library before defining a metric.', needRelationshipTables: 'Add two different tables and sync their fields before linking them.',
      noMetrics: 'No metrics yet', noRelationships: 'No relationships yet', assetDetails: 'View details',
      tableId: 'Source table', definition: 'Business definition', expression: 'Calculation expression', aliases: 'Aliases (comma-separated)', filter: 'Metric filter', unit: 'Unit',
      aggregationNote: 'Aggregation constraints', status: 'Status', draft: 'Draft', verified: 'Verified', deprecated: 'Deprecated',
      fromTableId: 'Source table', toTableId: 'Target table', fromField: 'Source field', toField: 'Target field', cardinality: 'Cardinality (source : target)', joinType: 'Join type', condition: 'Additional condition', risk: 'Join risks',
      tableDetails: 'Table details', tableConstraints: 'Row grain and usage constraints', rowGrain: 'What each row represents', uniqueKey: 'Unique key', partitionField: 'Partition field', timeField: 'Business time field', defaultFilter: 'Default filter', timezone: 'Time zone', usageNotes: 'When to use this table and caveats', semanticType: 'Semantic type',
      rowGrainHint: 'e.g. One row per user per day', semanticTypeHint: 'e.g. Amount, identifier, dimension', unitHint: 'e.g. USD, seconds, users', aggregationHint: 'e.g. Deduplicate across days',
      chooseTable: 'Choose a table', chooseField: 'Choose a field', inputRequired: 'Enter a value for “{label}”.', assetInUse: 'This item is in use. Check table constraints, relationships, metrics, rules and examples before retrying.',
      completeTableFields: 'Go to “{name}” to sync fields', missingFieldOptions: 'Only tables with documented fields are listed.',
      metricNeedsReview: 'Definition changed. Status reset to Draft. Select Verified again after review.',
      backToMetrics: 'Back to metrics', backToRelationships: 'Back to relationships',
      metricReference: 'This item is used by the metric “{name}”. Update its definition first.', relationshipReference: 'This item is used by the relationship “{name}”. Update the relationship first.', tableReference: 'This item is used by the table “{name}”. Update its constraints first.',
    })
    const ASSET_SECTIONS = ['metrics', 'relationships']
    const METRIC_DEFINITION_KEYS = ['tableId', 'definition', 'expression', 'filter', 'timeField', 'unit', 'aggregationNote']
    const TABLE_NOTES = ['rowGrain', 'uniqueKey', 'partitionField', 'timeField', 'timezone', 'defaultFilter', 'usageNotes']
    function formatTime(value, t) {
      if (!value) return ''
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(t('languageTag'))
    }
     Object.assign(zh, {
       metricNamePlaceholder: '例如：新增用户数', metricDefinitionPlaceholder: '例如：统计期内首次激活的去重用户数，不含测试账号。',
       metricAliasesPlaceholder: '例如：新增、首次激活用户', metricFilterPlaceholder: '例如：is_test = 0 AND first_activated_at IS NOT NULL',
       relationshipNamePlaceholder: '例如：订单关联客户', relationshipConditionPlaceholder: '例如：orders.order_date = customers.snapshot_date', relationshipRiskPlaceholder: '例如：确认客户 ID 与快照日期的组合唯一，避免重复计算订单金额。',
       ruleNamePlaceholder: '例如：报表统一使用北京时间', ruleContentPlaceholder: '例如：按首次激活时间统计新增，使用北京时间，排除测试账号。',
       documentNamePlaceholder: '例如：用户增长口径手册', documentContentPlaceholder: '写下业务背景、关键术语和注意事项，也可粘贴 Markdown。',
       sampleNamePlaceholder: '例如：按渠道查看新增趋势', sampleContentPlaceholder: '例如：近 #{天数} 天各渠道每天新增了多少用户？',
       exampleNamePlaceholder: '例如：按渠道统计上周新增用户', exampleSqlPlaceholder: 'SELECT acquisition_channel, COUNT(DISTINCT user_id) AS new_users\nFROM users\nWHERE is_test = 0 AND first_activated_at >= :start_at AND first_activated_at < :end_at\nGROUP BY acquisition_channel',
       exampleQuestionPlaceholder: '例如：上周各渠道分别新增了多少用户？', exampleApproachPlaceholder: '例如：按首次激活时间筛选，排除测试账号，再按获客渠道统计去重用户数。',
       exampleCaveatsPlaceholder: '例如：用已结束的统计周期，避免把尚未同步的数据算进去。', exampleSummaryPlaceholder: '例如：用于增长周报的渠道拆解，查询前需替换起止时间。',
     })
     Object.assign(en, {
       metricNamePlaceholder: 'e.g. New users', metricDefinitionPlaceholder: 'e.g. Distinct users first activated during the reporting period, excluding test accounts.',
       metricAliasesPlaceholder: 'e.g. New users, first-time activations', metricFilterPlaceholder: 'e.g. is_test = 0 AND first_activated_at IS NOT NULL',
       relationshipNamePlaceholder: 'e.g. Orders to customers', relationshipConditionPlaceholder: 'e.g. orders.order_date = customers.snapshot_date', relationshipRiskPlaceholder: 'e.g. Check that customer ID and snapshot date form a unique key to avoid double-counting order totals.',
       ruleNamePlaceholder: 'e.g. Use Beijing time for reports', ruleContentPlaceholder: 'e.g. Count new users by first activation in Beijing time. Exclude test accounts.',
       documentNamePlaceholder: 'e.g. Growth metric glossary', documentContentPlaceholder: 'Add business context, definitions and caveats. You can also paste Markdown.',
       sampleNamePlaceholder: 'e.g. New-user trends by channel', sampleContentPlaceholder: 'e.g. How many new users did each channel bring in per day over the last #{number of days} days?',
       exampleNamePlaceholder: 'e.g. Last week’s new users by channel', exampleSqlPlaceholder: 'SELECT acquisition_channel, COUNT(DISTINCT user_id) AS new_users\nFROM users\nWHERE is_test = 0 AND first_activated_at >= :start_at AND first_activated_at < :end_at\nGROUP BY acquisition_channel',
       exampleQuestionPlaceholder: 'e.g. How many new users did each channel bring in last week?', exampleApproachPlaceholder: 'e.g. Filter by first activation, exclude test accounts, then count distinct users by acquisition channel.',
       exampleCaveatsPlaceholder: 'e.g. Use a complete reporting period to avoid counting partially synced data.', exampleSummaryPlaceholder: 'e.g. Breaks down the weekly growth report by channel. Replace the start and end times before querying.',
     })
     const KNOWLEDGE_PLACEHOLDERS = {
       'analysis-rules': ['ruleNamePlaceholder', 'ruleContentPlaceholder'],
       'sql-templates': ['exampleNamePlaceholder', 'exampleSqlPlaceholder'],
       documents: ['documentNamePlaceholder', 'documentContentPlaceholder'],
       'recommended-questions': ['sampleNamePlaceholder', 'sampleContentPlaceholder'],
     }
     const EXAMPLE_PLACEHOLDERS = {
       exampleQuestion: 'exampleQuestionPlaceholder', exampleApproach: 'exampleApproachPlaceholder',
       exampleCaveats: 'exampleCaveatsPlaceholder', colDescription: 'exampleSummaryPlaceholder',
     }
     const KNOWLEDGE = {
      'analysis-rules': ['analysisRules', 'ruleList', 'ruleHelp', 'description', 'content', 500, 8000, 'addRule'],
      'sql-templates': ['sqlTemplates', 'templateList', 'templateHelp', 'name', 'code', 120, 20000, 'addExample'],
      documents: ['documents', 'docList', 'docHelp', 'name', 'content', 200, 400000, 'addDocument'],
      'recommended-questions': ['recommendedQuestions', 'questionList', 'questionHelp', 'description', 'prompt', 500, 5000, 'addQuestion'],
    }
    const KNOWLEDGE_NAV = [
      ['metrics', 'metrics', 'metrics'],
      ...Object.entries(KNOWLEDGE).map(([section, [key, label]]) => [section, label, key]),
    ]
    const GRAINS = ['s', 'mi', 'h', 'd', 'w', 'm', 'q', 'y', 'none']
    const COVERAGES = ['incremental', 'full', 'snapshot']
    const CSS = `
.sl-page { --sl-gutter:clamp(20px, 3cqi, 42px); --sl-content-width:1450px;
  height:100%; min-height:0; display:flex; overflow:hidden; position:relative; box-sizing:border-box;
  background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary);
  font-family:inherit; font-size:14px; line-height:1.5; font-weight:400; -webkit-font-smoothing:antialiased; }
.sl-page *, .sl-page *::before, .sl-page *::after { box-sizing:border-box; }
.sl-layout { display:flex; flex:1; min-width:0; min-height:0; }
.sl-page button, .sl-page input, .sl-page textarea, .sl-modal button, .sl-modal input, .sl-modal textarea { font-family:inherit; }
.sl-page button:focus-visible, .sl-modal button:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sl-page input:focus-visible, .sl-page textarea:focus-visible, .sl-modal input:focus-visible, .sl-modal textarea:focus-visible { outline:none; }

/* inner sidebar */
.sl-side { width:244px; flex:none; min-height:0; display:flex; flex-direction:column; overflow:hidden; border-right:1px solid var(--dsw-alias-border-l1); }
.sl-side-search { display:flex; align-items:center; gap:6px; padding:14px 13px 12px; flex:none; }
.sl-side-caption { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 16px; font-size:12px; color:var(--dsw-alias-label-secondary); }
.sl-search { position:relative; flex:1; min-width:0; }
.sl-search-icon { position:absolute; left:9px; top:50%; transform:translateY(-50%); color:var(--dsw-alias-label-secondary); pointer-events:none; }
.sl-search input { width:100%; height:34px; padding:0 28px 0 31px; border:1px solid var(--dsw-alias-border-l1); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13px; line-height:20px; outline:none; }
.sl-search input::placeholder { color:var(--dsw-alias-label-secondary); opacity:.82; }
.sl-search input:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-search input::-webkit-search-cancel-button { -webkit-appearance:none; display:none; }
.sl-search-clear { position:absolute; right:3px; top:50%; transform:translateY(-50%); display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.sl-search-clear:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-square-btn { flex:none; width:34px; height:34px; display:inline-flex; align-items:center; justify-content:center; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); cursor:pointer; }
.sl-square-btn:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-lib-list { flex:1; min-height:0; overflow-y:auto; padding:4px 10px 16px; display:flex; flex-direction:column; gap:2px; }
.sl-lib { width:100%; height:36px; flex:none; display:flex; align-items:center; gap:7px; padding:0 9px; border:1px solid transparent; border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); text-align:start; font-size:13px; line-height:20px; cursor:pointer; }
.sl-lib:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-lib:is([aria-current="true"], [data-active-library]) { position:relative; font-weight:500; }
.sl-lib:is([aria-current="true"], [data-active-library])::before { content:''; position:absolute; inset-inline-start:0; top:25%; height:50%; width:2px; border-radius:2px; background:var(--dsw-alias-brand-primary); }
.sl-lib-chevron { color:var(--dsw-alias-label-secondary); }
.sl-lib[aria-current="true"] .sl-lib-chevron { color:var(--dsw-alias-label-primary); }
.sl-lib-glyph { color:var(--dsw-alias-label-secondary); }
.sl-lib-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sl-side-empty { padding:22px 12px; color:var(--dsw-alias-label-secondary); font-size:13px; text-align:center; }

/* main column */
.sl-main { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; overflow:hidden; background:var(--dsw-alias-bg-base); }
.sl-topbar { flex:none; border-bottom:1px solid var(--dsw-alias-border-l1); position:relative; z-index:20; }
.sl-topbar-inner { max-width:var(--sl-content-width); margin-inline:auto; display:flex; align-items:center; justify-content:space-between; gap:10px 20px; padding:16px var(--sl-gutter); }
.sl-title { margin:0; min-width:0; overflow-wrap:anywhere; font-size:16px; line-height:24px; font-weight:500; color:var(--dsw-alias-label-primary); }
.sl-topbar-actions { flex:0 0 auto; max-width:100%; display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
.sl-action-group { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:2px; margin-inline-start:auto; }
.sl-topbar-actions .sl-icon-btn--danger:hover { color:var(--dsw-alias-state-error-primary); }
.sl-icon-btn { width:30px; height:30px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:7px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.sl-icon-btn:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-icon-btn:disabled { opacity:.45; cursor:default; }
.sl-menu-wrap { position:relative; display:inline-flex; }
.sl-menu { position:absolute; top:calc(100% + 6px); inset-inline-end:0; width:max-content; min-width:min(168px, 100cqi - 2 * var(--sl-gutter)); max-width:calc(100cqi - 2 * var(--sl-gutter)); max-height:min(60dvh, 420px); overflow:auto; padding:5px; border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-overlay); box-shadow:0 8px 24px color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); z-index:40; }
.sl-menu-item > svg { stroke-width:1.35; }
.sl-menu-item { width:100%; display:flex; align-items:center; gap:8px; padding:8px 10px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font-size:13px; line-height:18px; text-align:start; cursor:pointer; }
.sl-menu-item:hover, .sl-menu-item:focus-visible { background:var(--dsw-alias-bg-layer-2); outline:none; }
.sl-menu-item--danger { color:var(--dsw-alias-state-error-primary); }
.sl-menu-sep { height:1px; margin:5px 4px; background:var(--dsw-alias-border-l2); }
.sl-content { flex:1; min-height:0; overflow-y:auto; scrollbar-gutter:stable; padding:22px max(var(--sl-gutter), calc((100% - var(--sl-content-width)) / 2 + var(--sl-gutter))) 48px; }

/* sections */
.sl-section { margin-bottom:26px; }
.sl-section-head { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:32px; margin-bottom:10px; }
.sl-section-left { display:flex; align-items:center; gap:2px; min-width:0; }
.sl-section-toggle { display:inline-flex; align-items:center; gap:7px; padding:4px 6px 4px 2px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-primary); font-size:14px; line-height:20px; font-weight:500; cursor:pointer; }
.sl-section-toggle:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-section-toggle .sl-chevron { color:var(--dsw-alias-label-secondary); }
.sl-section-count { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:16px; font-weight:400; font-variant-numeric:tabular-nums; }
.sl-inline-edit { width:26px; height:26px; }
.sl-link-btn { display:inline-flex; align-items:center; gap:4px; height:28px; padding:0 8px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; font-weight:500; cursor:pointer; white-space:nowrap; }
.sl-link-btn:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-section > .sl-overview:not(.sl-desc-edit) { padding-inline-start:24px; }
.sl-desc-edit { padding:12px 14px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; }
.sl-overview p { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:13.5px; line-height:22px; color:var(--dsw-alias-label-primary); }
.sl-overview p.sl-placeholder { color:var(--dsw-alias-label-secondary); }
.sl-desc-edit:focus-within { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.sl-desc-edit textarea { display:block; width:100%; min-height:96px; padding:0; border:0; background:transparent; color:var(--dsw-alias-label-primary); font-size:14px; line-height:22px; resize:vertical; outline:none; }
.sl-desc-edit textarea::placeholder { color:var(--dsw-alias-label-secondary); }
.sl-desc-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:10px; padding-top:10px; border-top:1px solid var(--dsw-alias-border-l1); }
.sl-desc-count { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-variant-numeric:tabular-nums; }
.sl-desc-error { margin:0 0 8px; color:var(--dsw-alias-state-error-primary); font-size:12.5px; line-height:18px; }
.sl-inline-btns { display:flex; align-items:center; gap:8px; }

/* buttons */
.sl-btn { height:34px; display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:0 14px; border:1px solid transparent; border-radius:7px; font-size:13px; line-height:20px; font-weight:400; white-space:nowrap; cursor:pointer; }
.sl-btn:disabled { opacity:.5; cursor:default; }
.sl-btn--primary { background:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); }
.sl-btn--primary:hover:not(:disabled) { opacity:.88; }
.sl-btn--secondary { background:transparent; border-color:var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); }
.sl-btn--secondary:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.sl-topbar-actions .sl-btn--primary { background:transparent; color:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-border-l2); }
.sl-topbar-actions .sl-btn--primary:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-topbar-actions .sl-btn--secondary { border-color:transparent; }
.sl-btn--ghost-danger { background:transparent; color:var(--dsw-alias-state-error-primary); }
.sl-btn--ghost-danger:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.sl-btn--danger { background:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-bg-base); }
.sl-btn--danger:hover:not(:disabled) { opacity:.88; }
.sl-btn--small { height:30px; padding:0 11px; font-size:13px; }

/* table list */
.sl-table-scroll { overflow-x:auto; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sl-table-scroll:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sl-overview-table { --sl-cols: minmax(116px,1.1fr) minmax(112px,1fr) minmax(72px,.62fr) minmax(128px,1.5fr) minmax(135px,1.15fr); min-width:646px; }
.sl-table-head, .sl-table-row { display:grid; grid-template-columns:var(--sl-cols); column-gap:12px; align-items:center; padding:0 16px; }
.sl-table-head { min-height:36px; border-bottom:1px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-weight:400; }
.sl-table-row { width:100%; min-height:64px; padding-top:12px; padding-bottom:12px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1); border-radius:0; background:transparent; color:var(--dsw-alias-label-primary); text-align:left; font-size:13.5px; line-height:20px; cursor:pointer; }
.sl-table-row:last-child { border-bottom:0; }
.sl-table-row:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 65%, transparent); }
.sl-table-row:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:-2px; border-radius:8px; }
.sl-cell-name { display:flex; align-items:center; gap:7px; min-width:0; font-weight:400; }
.sl-cell-name span { min-width:0; overflow-wrap:anywhere; }
.sl-cell-icon { flex:none; color:var(--dsw-alias-label-secondary); }
.sl-cell-mono { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; line-height:19px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-cell-desc { color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-cell-desc.sl-empty-val, .sl-cell-mono.sl-empty-val { color:var(--dsw-alias-label-secondary); opacity:.65; }
.sl-cell-tags { display:flex; flex-wrap:wrap; align-items:center; gap:3px 10px; min-width:0; }
.sl-pill { display:inline-flex; align-items:center; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-weight:400; white-space:nowrap; font-variant-numeric:tabular-nums; }
.sl-cell-tags .sl-pill { max-width:100%; white-space:normal; overflow-wrap:anywhere; }
.sl-pill--score[data-warn="true"] { color:var(--dsw-alias-state-warn-primary); }
.sl-empty-inline { display:flex; flex-direction:column; align-items:center; text-align:center; padding:32px 20px; border:1px dashed var(--dsw-alias-border-l2); border-radius:12px; }
.sl-empty-inline-icon { display:inline-flex; margin-bottom:10px; color:var(--dsw-alias-label-secondary); }
.sl-empty-inline h3 { margin:0 0 4px; font-size:14px; line-height:22px; font-weight:500; color:var(--dsw-alias-label-primary); }
.sl-empty-inline p { margin:0 0 14px; max-width:420px; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; }

/* detail view */
.sl-back { display:inline-flex; align-items:center; gap:5px; height:28px; margin:0 0 6px -6px; padding:0 8px 0 5px; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; cursor:pointer; }
.sl-back:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-detail-heading { min-width:0; }
.sl-detail-heading .sl-back { margin-bottom:2px; }
.sl-detail-heading .sl-title { white-space:normal; overflow-wrap:anywhere; }
.sl-detail-heading .sl-title:focus { outline:none; }
.sl-detail-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-inline-start:auto; padding-block:4px; }
.sl-detail-meta { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 185px),1fr)); gap:12px 20px; margin:0 0 20px; padding-bottom:20px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sl-detail-meta .sl-meta-item { background:transparent; padding:0; }
.sl-detail-meta .sl-meta-item dt { margin:0 0 3px; }
.sl-detail-meta .sl-meta-item dd { min-width:0; }
.sl-table-overview { margin-bottom:16px; }
.sl-table-overview-line { display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 9px; margin:0; font-size:13px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-table-overview-line code { color:var(--dsw-alias-label-primary); }
.sl-table-details > summary { width:fit-content; padding-block:4px; color:var(--dsw-alias-label-secondary); font-size:12px; cursor:pointer; }
.sl-table-details > summary:hover { color:var(--dsw-alias-label-primary); }
.sl-table-details > summary:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sl-table-details .sl-detail-meta { margin:8px 0 0; padding-bottom:12px; }
.sl-table-review section + section { border-top:1px solid var(--dsw-alias-border-l1); margin-top:14px; padding-top:12px; }
.sl-table-review h3 { margin:0 0 9px; font-size:13px; line-height:20px; font-weight:500; }
.sl-review-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 220px),1fr)); gap:9px 18px; margin:0; }
.sl-review-grid .sl-meta-item { padding:0; background:transparent; }
.sl-review-grid .sl-meta-item dt { margin-bottom:2px; font-weight:400; }
.sl-meta-item { min-width:0; padding:12px 15px; background:var(--dsw-alias-bg-base); }
.sl-meta-item--wide { grid-column:1 / -1; }
.sl-meta-item dt { margin:0 0 4px; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; font-weight:500; }
.sl-meta-item dd { margin:0; color:var(--dsw-alias-label-primary); font-size:13.5px; line-height:20px; overflow-wrap:anywhere; white-space:pre-wrap; }
.sl-meta-item dd.sl-meta-empty { color:var(--dsw-alias-label-secondary); }
.sl-meta-code { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; }
.sl-meta-tags { display:flex; flex-wrap:wrap; gap:6px; }
.sl-field-table { --sl-cols: 34px minmax(112px,1fr) minmax(76px,.65fr) minmax(95px,1fr) minmax(145px,1.65fr) minmax(100px,.85fr) minmax(130px,1.5fr) 60px; min-width:850px; }
.sl-field-table .sl-table-head, .sl-field-table .sl-table-row { column-gap:10px; padding-inline:10px; }
.sl-field-table .sl-table-head { min-height:32px; }
.sl-field-position { color:var(--dsw-alias-label-secondary); font-variant-numeric:tabular-nums; text-align:center; }
.sl-field-annotation { min-width:0; overflow-wrap:anywhere; white-space:pre-wrap; }
.sl-field-alias { display:block; font-size:12px; color:var(--dsw-alias-label-secondary); }
.sl-tree-row { display:flex; align-items:center; }
.sl-tree-row .sl-lib { flex:1; min-width:0; }
.sl-tree-row > .sl-icon-btn { flex:none; width:24px; }
.sl-tree-children { margin-inline-start:11px; padding-inline-start:7px; border-inline-start:1px solid var(--dsw-alias-border-l1); }
.sl-tree-children .sl-lib { height:32px; font-size:13px; }
.sl-tree-count { flex:none; margin-inline-start:auto; color:var(--dsw-alias-label-secondary); font-size:11px; font-variant-numeric:tabular-nums; }
.sl-knowledge-help { margin:0 0 14px; }
.sl-page { container:sl-workspace / inline-size; }
.sl-main { container:sl-main / inline-size; }
.sl-main { --sl-gutter:clamp(18px, 3.2cqi, 42px); }
@container sl-workspace (max-width: 760px) {
  .sl-side { width:194px; }
}
@container sl-main (max-width: 650px) {
  .sl-topbar-inner { flex-wrap:wrap; }
  .sl-topbar-actions { flex:1 1 100%; }
  .sl-menu-wrap--leading .sl-menu { inset-inline:0 auto; }
}
@container sl-workspace (max-width: 500px) {
  .sl-layout { flex-direction:column; }
  .sl-side { width:100%; max-height:min(32%, 185px); border-right:0; border-bottom:1px solid var(--dsw-alias-border-l1); }
  .sl-side-search { padding-top:9px; padding-bottom:4px; }
  .sl-main { --sl-gutter:14px; }
  .sl-topbar-inner { padding-block:12px; }
  .sl-content { padding-top:16px; }
}
.sl-knowledge-grid { --sl-cols: minmax(112px,1fr) minmax(144px,2fr) minmax(146px,.9fr) 88px; min-width:558px; }
.sl-knowledge-grid--scoped { --sl-cols: minmax(112px,1fr) minmax(144px,2fr) minmax(104px,.85fr) minmax(146px,.9fr) 80px; min-width:680px; }
.sl-knowledge-grid--examples { --sl-cols: minmax(112px,1fr) minmax(144px,2fr) minmax(104px,.85fr) 100px 80px; min-width:620px; }
.sl-knowledge-grid .sl-table-row { cursor:default; }
.sl-knowledge-grid .sl-row-actions { justify-content:center; }
.sl-knowledge-actions-head { text-align:center; }
.sl-knowledge-grid [role="cell"] { min-width:0; overflow-wrap:anywhere; }
.sl-knowledge-grid .sl-field-name { font-family:inherit; }
.sl-knowledge-updated { font-size:12px; color:var(--dsw-alias-label-secondary); font-variant-numeric:tabular-nums; }
.sl-knowledge-text { white-space:pre-wrap; overflow-wrap:anywhere; }
.sl-table-nav { display:flex; flex-wrap:wrap; align-items:center; gap:2px 20px; margin:-6px 0 16px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sl-table-nav > button { display:inline-flex; align-items:center; gap:6px; padding:8px 0; background:transparent; border:0; border-bottom:1px solid transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; cursor:pointer; }
.sl-table-nav > button:hover, .sl-table-nav > button[aria-current] { color:var(--dsw-alias-label-primary); }
.sl-table-nav > button[aria-current] { border-bottom-color:currentColor; }
.sl-asset-head { display:flex; align-items:center; justify-content:flex-end; gap:6px 12px; flex-wrap:wrap; margin:0 0 8px; }
.sl-asset-head h2, .sl-asset-head .sl-link-btn { margin-inline-end:auto; }
.sl-link-btn.sl-complete-fields { min-height:28px; height:auto; white-space:normal; overflow-wrap:anywhere; }
.sl-asset-row { display:flex; align-items:flex-start; gap:12px; padding-block:14px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sl-asset-row details, .sl-asset-plain { min-width:0; flex:1; font-size:13px; overflow-wrap:anywhere; }
.sl-asset-plain { line-height:26px; }
.sl-asset-row summary { cursor:pointer; line-height:26px; }
.sl-asset-row summary::marker { color:var(--dsw-alias-label-secondary); }
.sl-asset-row summary span, .sl-asset-plain span { margin-inline-start:10px; color:var(--dsw-alias-label-secondary); font-size:12px; }
.sl-asset-row .sl-detail-meta { padding:10px 0 0 14px; margin:0; border:0; }
.sl-metrics { container:sl-metrics / inline-size; }
.sl-metrics .sl-asset-head { margin-bottom:14px; }
.sl-metrics .sl-asset-head h2 { display:flex; align-items:center; gap:9px; }
.sl-metric-count { font-size:12px; font-weight:400; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-secondary); }
.sl-metric-tools, .sl-metric-tabs { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.sl-metric-tools { margin-bottom:14px; }
.sl-metric-tools .sl-search { flex:1 1 240px; max-width:420px; }
.sl-metric-tools select { height:34px; padding:0 8px; font:inherit; font-size:13px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; max-width:min(100%,220px); }
.sl-metric-tools select:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:-2px; }
.sl-metric-tabs { gap:4px; margin-inline-end:auto; }
.sl-metric-tabs button { border:0; border-bottom:1px solid transparent; padding:7px 9px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:18px; font-weight:400; cursor:pointer; }
.sl-metric-tabs button:hover, .sl-metric-tabs button[aria-pressed=true] { color:var(--dsw-alias-label-primary); }
.sl-metric-tabs button[aria-pressed=true] { border-bottom-color:currentColor; }
.sl-metric-tabs small { margin-inline-start:6px; font-size:12px; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-secondary); }
.sl-metric-list { --sl-cols:minmax(0,1.35fr) minmax(0,2.5fr) minmax(0,.9fr) 92px 80px; }
.sl-metric-head > :last-child { text-align:center; }
.sl-metric-row { position:relative; border-bottom:1px solid var(--dsw-alias-border-l1); }
.sl-metric-row:last-child { border-bottom:0; }
.sl-metric-row > .sl-row-actions { position:absolute; top:0; inset-inline-end:16px; width:80px; min-height:64px; justify-content:center; pointer-events:none; }
.sl-metric-row > .sl-row-actions button { pointer-events:auto; }
.sl-metric-summary { border-bottom:0; cursor:default; }
.sl-metric-name { min-width:0; overflow-wrap:anywhere; }
.sl-metric-name > button { font-family:inherit; }
.sl-metric-match { display:block; font-size:12px; line-height:17px; color:var(--dsw-alias-label-secondary); font-weight:400; }
.sl-metric-description,.sl-metric-source { color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sl-metric-state { display:inline-flex; align-items:center; justify-self:start; gap:5px; font-size:12px; line-height:20px; color:var(--dsw-alias-label-secondary); }
.sl-metric-state::before { content:''; width:6px; height:6px; background:var(--dsw-alias-state-warn-primary); border-radius:50%; }
.sl-metric-state[data-state=verified]::before { background:var(--dsw-alias-state-success-primary); }
.sl-metric-state[data-state=deprecated]::before { background:var(--dsw-alias-label-secondary); }
.sl-metric-feedback { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin:0 0 10px; color:var(--dsw-alias-label-secondary); font-size:12px; }
@container sl-metrics (max-width: 880px) {
  .sl-metric-tabs { width:100%; }
  .sl-metric-tools .sl-search { max-width:none; }
}
@container sl-metrics (max-width: 720px) {
  .sl-metric-head { display:none; }
  .sl-metric-row > .sl-row-actions { min-height:0; top:8px; inset-inline-end:12px; width:auto; }
  .sl-metric-summary { grid-template-columns:minmax(0,1fr) auto; gap:4px 10px; padding:12px; }
  .sl-metric-name { grid-column:1/-1; padding-right:64px; }
  .sl-metric-description { grid-column:1/-1; padding-left:21px; white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow-wrap:anywhere; }
  .sl-metric-source { padding-left:21px; font-size:12px; }
}
.sl-advanced { margin-bottom:14px; }
.sl-advanced summary { cursor:pointer; font-size:13px; line-height:26px; color:var(--dsw-alias-label-secondary); }
.sl-advanced[open] summary { margin-bottom:10px; }
.sl-advanced summary:focus-visible, .sl-asset-row summary:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sl-asset-form textarea { min-height:60px; }
.sl-asset-form .sl-mono { font-family:var(--dsw-font-mono, ui-monospace, monospace); font-size:13px; }
.sl-knowledge-preview { display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; white-space:pre-wrap; }
.sl-steps { display:flex; flex-wrap:wrap; gap:2px 16px; margin:0 0 16px; padding:0; border-bottom:1px solid var(--dsw-alias-border-l1); list-style:none; color:var(--dsw-alias-label-secondary); font-size:12px; }
.sl-steps li { padding:5px 0 7px; border-bottom:1px solid transparent; }
.sl-steps [aria-current="step"] { color:var(--dsw-alias-label-primary); border-bottom-color:currentColor; }
.sl-table-wizard-foot { border-top:1px solid var(--dsw-alias-border-l1); padding-top:12px; }
.sl-table-wizard-foot .sl-step-back { margin-inline-end:auto; }
.sl-table-source-label { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 12px; }
.sl-field-table .sl-table-row { cursor:default; min-height:42px; padding-block:6px; }
.sl-field-table .sl-table-row:hover { background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 45%, transparent); }
.sl-field-name { padding:0; border:0; background:transparent; color:var(--dsw-alias-label-primary); font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12.5px; line-height:19px; font-weight:500; text-align:left; cursor:pointer; overflow-wrap:anywhere; }
.sl-field-name:hover { text-decoration:underline; text-underline-offset:3px; }
.sl-ai-field-button { font-family:inherit; font-weight:500; }
.sl-ai-field-button[data-empty="true"] { color:var(--dsw-alias-label-secondary); text-decoration:underline; text-underline-offset:3px; }
.sl-ai-field-button:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sl-field-type { font-family:var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.sl-field-meaning { color:var(--dsw-alias-label-primary); white-space:pre-wrap; overflow-wrap:anywhere; }
.sl-row-actions { display:flex; align-items:center; justify-content:flex-end; gap:1px; }
.sl-row-actions .sl-icon-btn { width:27px; height:27px; }
.sl-row-actions .sl-icon-btn--danger:hover { color:var(--dsw-alias-state-error-primary); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }

/* empty / loading / error states */
.sl-center-state { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; align-items:center; justify-content:safe center; text-align:center; padding:28px var(--sl-gutter) 48px; }
.sl-empty-art { margin-bottom:16px; color:var(--dsw-alias-label-secondary); }
.sl-center-state h2 { margin:0 0 8px; font-size:15px; line-height:22px; font-weight:500; color:var(--dsw-alias-label-primary); }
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
.sl-conn-manager-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
.sl-conn-manager-head p { margin:0; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:19px; }
.sl-modal { width:min(500px, 100%); max-height:calc(100vh - 48px); overflow-y:auto; padding:22px 24px 20px; border:1px solid var(--dsw-alias-border-l2); border-radius:14px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); box-sizing:border-box; }
.sl-modal * { box-sizing:border-box; }
.sl-modal-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
.sl-modal-head h2, .sl-section-head h2, .sl-asset-head h2, .sl-conn-detail-title h2 { margin-block:0; font-size:15px; line-height:22px; font-weight:500; overflow-wrap:anywhere; }
.sl-modal-close { width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.sl-modal-close:hover { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-modal p.sl-modal-text { margin:0 0 18px; color:var(--dsw-alias-label-secondary); font-size:13.5px; line-height:22px; overflow-wrap:anywhere; }
.sl-field { display:flex; flex-direction:column; gap:6px; margin-bottom:14px; min-width:0; }
.sl-field-row { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
.sl-field label, .sl-field-label { color:var(--dsw-alias-label-primary); font-size:13px; line-height:18px; font-weight:500; }
.sl-req { color:var(--dsw-alias-state-error-primary); margin-left:3px; }
.sl-field input, .sl-field textarea { width:100%; padding:8px 10px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:13.5px; line-height:20px; }
.sl-field input { height:36px; }
.sl-field input[type="file"] { height:auto; }
.sl-field input[type="file"]::file-selector-button { margin-inline-end:10px; padding:4px 9px; border:1px solid var(--dsw-alias-border-l2); border-radius:6px; background:var(--dsw-alias-bg-layer-2); color:inherit; font:inherit; cursor:pointer; }
.sl-field input[type="file"]:disabled::file-selector-button { cursor:default; }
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
.sl-seg-btn[aria-checked="true"] { background:var(--dsw-alias-bg-base); border-color:var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); font-weight:500; }

/* toast */
.sl-toast { position:absolute; left:50%; bottom:26px; transform:translateX(-50%); z-index:100; max-width:min(520px, 78%); padding:9px 16px; border-radius:999px; background:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); font-size:13px; line-height:19px; font-weight:500; text-align:center; animation:sl-toast-in .18s ease-out; pointer-events:none; }
.sl-toast[data-kind="error"] { background:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-bg-base); }
@keyframes sl-toast-in { from { opacity:0; transform:translate(-50%, 6px); } to { opacity:1; transform:translate(-50%, 0); } }


/* database connections */
.sl-conn-list { display:flex; flex-direction:column; gap:10px; }
.sl-conn-card { border:1px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-base); padding:14px 16px; }
.sl-conn-card[aria-current="true"] { border-color:var(--dsw-alias-brand-primary); }
.sl-conn-card-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px 14px; }
.sl-conn-card-name { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; min-width:0; font-size:14px; line-height:22px; font-weight:500; color:var(--dsw-alias-label-primary); }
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
.sl-conn-detail-desc { margin:4px 0 0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; overflow-wrap:anywhere; }
.sl-conn-detail-actions { display:flex; align-items:center; gap:6px; flex:none; flex-wrap:wrap; }
.sl-conn-error { margin:0 0 12px; padding:9px 11px; border:1px solid var(--dsw-alias-state-error-primary); border-radius:8px; background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color:var(--dsw-alias-state-error-primary); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; }
.sl-conn-linked { margin-top:6px; }
.sl-conn-linked h3 { margin:0 0 8px; font-size:13.5px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary); }
.sl-conn-linked .sl-section-count { font-weight:500; }
.sl-linked-table { display:inline-flex; align-items:center; gap:6px; height:28px; margin:0 6px 6px 0; padding:0 9px; border:1px solid var(--dsw-alias-border-l2); border-radius:7px; background:transparent; color:var(--dsw-alias-label-primary); font-size:12.5px; line-height:18px; cursor:pointer; }
.sl-linked-table:hover { background:var(--dsw-alias-bg-layer-2); }
.sl-linked-table em { font-style:normal; color:var(--dsw-alias-label-secondary); }
.sl-pill--conn { gap:4px; }
.sl-check { display:flex; align-items:center; gap:8px; font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary); }
.sl-check input { width:15px; height:15px; margin:0; accent-color:var(--dsw-alias-brand-primary); }
.sl-kind-row { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
.sl-kind-btn { height:34px; padding:0 6px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:13px; font-weight:500; cursor:pointer; }
.sl-kind-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); }
.sl-kind-btn[aria-checked="true"] { border-color:var(--dsw-alias-brand-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-base)); color:var(--dsw-alias-label-primary); font-weight:500; }
.sl-kind-btn:disabled { opacity:.55; cursor:default; }
.sl-kind-btn[aria-checked="true"]:disabled { opacity:1; }
.sl-clear-secret { display:inline-flex; align-items:center; gap:6px; color:var(--dsw-alias-label-secondary); font-size:12.5px; cursor:pointer; }

.sl-conn-testing { display:inline-flex; align-items:center; justify-content:center; gap:6px; }

@media (max-width: 560px) {
  .sl-field-row { grid-template-columns:1fr; gap:0; }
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
        case 'metrics': children = h('path', { d: 'M2 13.5h12M3.5 10V7.5M8 10V2.5M12.5 10V5' }); break
        case 'relationships': children = h('path', { d: 'M2 2h4v4H2zM10 10h4v4h-4zM6 4h4a2 2 0 0 1 2 2v4' }); break
        case 'analysis-rules': children = h('path', { d: 'm2 4.4 1.3 1.3 2.5-2.8M8.3 4.4H14M2 10.9l1.3 1.3 2.5-2.8M8.3 10.9H14' }); break
        case 'sql-templates': children = h('path', { d: 'm5 4.8-3.2 3.2L5 11.2m6-6.4 3.2 3.2-3.2 3.2M9.4 2.4 6.6 13.6' }); break
        case 'documents': children = h('path', { d: 'M9 1.8H4.4c-.8 0-1.3.5-1.3 1.3v9.8c0 .8.5 1.3 1.3 1.3h7.2c.8 0 1.3-.5 1.3-1.3V5.7L9 1.8Zm0 0v3.9h3.9M5.8 8.4h4.4m-4.4 2.7h3' }); break
        case 'recommended-questions': children = [
          h('path', { key: 'bubble', d: 'M8 1.9c3.5 0 6.2 2.4 6.2 5.6S11.5 13.1 8 13.1a7 7 0 0 1-2.5-.5l-3.3 1.3.9-3.2a5.2 5.2 0 0 1-1.3-3.2C1.8 4.3 4.5 1.9 8 1.9Z' }),
          h('path', { key: 'question', d: 'M6.5 5.9a1.55 1.55 0 1 1 2.4 1.5c-.6.4-.9.6-.9 1.1M8 10.6v.05' }),
        ]; break
        case 'memory': children = h('path', { d: 'M4 13.8V3.4A1.4 1.4 0 0 1 5.4 2h5.2A1.4 1.4 0 0 1 12 3.4v10.4L8 11l-4 2.8Z' }); break
        case 'markdown': children = h('path', { d: 'M2 11.2V4.8l2.8 3.6 2.8-3.6v6.4m4.4-6.4v6.4M9.9 9.1l2.1 2.1 2.1-2.1' }); break
        case 'json': children = h('path', { d: 'M6 2.1c-1.6 0-2.1.7-2.1 2.1v1.7c0 1.3-.6 2.1-2 2.1 1.4 0 2 .8 2 2.1v1.7c0 1.4.5 2.1 2.1 2.1m4-11.8c1.6 0 2.1.7 2.1 2.1v1.7c0 1.3.6 2.1 2 2.1-1.4 0-2 .8-2 2.1v1.7c0 1.4-.5 2.1-2.1 2.1' }); break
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

    function EmptyArt({ search = false }) {
      return h('span', { className: 'sl-empty-art' }, search ? h(Icon, { name: 'search', size: 22 }) : h(SemanticPanelIcon, { size: 24 }))
    }

    /* ------------------------------------------------------------------ */
    /* small utilities                                                     */
    /* ------------------------------------------------------------------ */
    class ApiError extends Error {
      constructor(message, status, code, detail, reason, reference) {
        super(message); this.name = 'ApiError'; this.status = status; this.code = code; this.detail = detail; this.reason = reason
        this.reference = reference
      }
    }

    async function api(path, options = {}) {
      const init = { method: options.method ?? 'GET', credentials: 'same-origin', headers: { ...options.headers } }
      if (options.signal) init.signal = options.signal
      if (options.rawBody !== undefined) {
        init.body = options.rawBody
      } else if (options.body !== undefined) {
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
      let text
      try { text = await res.text() } catch { throw new ApiError('', res.status, 'BAD_RESPONSE') }
      try { payload = text === '' ? undefined : JSON.parse(text) } catch { payload = undefined }
      if (!res.ok) {
        const code = payload && payload.error && payload.error.code
        const message = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : ''
        const detail = payload && payload.error && typeof payload.error.detail === 'string' ? payload.error.detail : ''
        const reason = payload && payload.error && typeof payload.error.reason === 'string' ? payload.error.reason : ''
        throw new ApiError(message, res.status, code, detail, reason, payload?.error?.reference)
      }
      if (payload === undefined) throw new ApiError('', res.status, 'BAD_RESPONSE')
      return payload
    }

    const ERROR_KEYS = {
      INVALID_INPUT: 'errorInvalidInput', INVALID_JSON: 'errorInvalidInput',
      DUPLICATE: 'errorDuplicate', NOT_FOUND: 'errorNotFound', CORRUPT: 'errorCorrupt',
      PAYLOAD_TOO_LARGE: 'errorPayloadTooLarge', UNSUPPORTED_MEDIA_TYPE: 'errorUnsupportedMediaType',
      FORBIDDEN: 'errorForbidden', IN_USE: 'assetInUse', NO_CREDENTIALS: 'errorNoCredentials',
      QUERY_REJECTED: 'errorQueryRejected',
    }

    const FILE_IMPORT_ERROR_KEYS = new Map([
      ['UNSUPPORTED_FORMAT', 'fileImportType'], ['EMPTY_FILE', 'fileImportEmpty'],
      ['INVALID_CSV', 'fileImportCsv'], ['INVALID_XLSX', 'fileImportXlsx'], ['CSV_ENCODING', 'fileImportEncoding'],
      ['ROW_SHAPE', 'fileImportShape'], ['IMPORT_LIMIT', 'fileImportLimit'], ['IMPORT_TIMEOUT', 'fileImportTimeout'],
      ['IMPORT_BUSY', 'fileImportAlreadyRunning'],
    ])

    function messageFor(error, t) {
      if (error instanceof ApiError) {
        if (error.code === 'NETWORK') return t('errorGeneric')
        if (error.code === 'QUERY_FAILED') return t('errorQueryFailed', { detail: error.detail || error.message })
        if (error.code === 'DB_UNAVAILABLE') return t('errorDbUnavailable', { detail: error.detail || error.message })
        if (error.code === 'QUERY_TIMEOUT') return t('errorQueryTimeout')
        if (error.code === 'DRIVER_MISSING') return t('errorNoDriver', { detail: error.detail || error.message })
        if (error.code === 'SOURCE_CHANGED') return t('columnSourceChanged')
        if (error.code === 'IN_USE' && error.reference?.name && ['metric', 'relationship', 'table', 'example'].includes(error.reference.kind)) {
          return t(error.reference.kind + 'Reference', { name: error.reference.name })
        }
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
      for (const section of ASSET_SECTIONS) {
        for (const item of lib[section] || []) hay.push(...Object.values(item))
      }
      for (const [key, , , nameKey, contentKey] of Object.values(KNOWLEDGE)) {
        for (const item of lib[key] || []) hay.push(item[nameKey], item[contentKey], item.description, item.question, item.approach, item.caveats)
      }
      for (const table of lib.tables) {
        hay.push(table.name, table.tableName, table.database, table.description, ...(table.tags || []), ...TABLE_NOTES.map(key => table[key]))
        for (const field of table.fields || []) hay.push(field.name, field.type, field.description, field.alias, field.example, field.aiName, field.enumMap, field.unit, field.semanticType)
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
    function Modal({ title, onClose, t, children, wide = false, dismissible = true }) {
      const ref = useRef(null)
      const titleId = useId()
      const closeRef = useRef(onClose)
      closeRef.current = dismissible ? onClose : null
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
        className: 'sl-modal-overlay', lang: t('languageTag'),
        onMouseDown: (event) => { if (event.target === event.currentTarget) closeRef.current && closeRef.current() },
      },
      h('div', {
        ref, className: 'sl-modal' + (wide ? ' sl-modal--wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabIndex: -1,
      },
      h('div', { className: 'sl-modal-head' },
        h('h2', { id: titleId }, title),
        h('button', { type: 'button', className: 'sl-modal-close', disabled: !dismissible, 'aria-label': t('close'), title: t('close'), onClick: () => closeRef.current && closeRef.current() }, h(Icon, { name: 'x', size: 16 }))),
      children))
    }

    function FormField({ id, label, required, hint, children }) {
      return h('div', { className: 'sl-field' },
        h('label', { htmlFor: id }, label, required ? h('span', { className: 'sl-req', 'aria-hidden': true }, '*') : null),
        children,
        hint ? h('span', { id: id + '-hint', className: 'sl-hint' }, hint) : null)
    }

    function AssetDialog({ t, section, initial, tables, contextTable, onSubmit, onClose }) {
      const prefix = useId()
      const metric = section === 'metrics'
      const [needsReview, setNeedsReview] = useState(false)
      const [statusChosen, setStatusChosen] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [draft, setDraft] = useState(() => {
        const defaults = metric
          ? { name: '', tableId: contextTable?.id || (tables.length === 1 ? tables[0].id : ''), definition: '', expression: '', aliases: '', filter: '', timeField: '', unit: '', aggregationNote: '', status: 'draft' }
          : { name: '', fromTableId: contextTable?.id || '', toTableId: '', fromField: '', toField: '', cardinality: '', joinType: 'LEFT', condition: '', risk: '' }
        return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key,
          key === 'aliases' ? (initial?.aliases || []).join(', ') : initial?.[key] ?? value]))
      })
      const close = () => { if (!busy) onClose() }
      const linkable = tables.filter(table => table.fields?.length)
      const options = list => list.map(item => [item.id, item.tableName ? `${item.name} · ${item.tableName}` : item.name])
      const fields = id => (tables.find(table => table.id === id)?.fields || []).map(field => [field.name, field.name])
      const row = (...children) => h('div', { className: 'sl-field-row' }, ...children)
      function field(key, { choices, placeholder, hint, rows, maxLength = 2000, required = false, code = false } = {}) {
        const id = prefix + '-' + key
        const label = t(key === 'name' ? 'colName' : key)
        function change(event) {
          const value = event.target.value
          const reset = { tableId: 'timeField', fromTableId: 'fromField', toTableId: 'toField' }[key]
          const patch = { [key]: value }
          if (reset) patch[reset] = ''
          if (metric && initial && draft.status === 'verified' && METRIC_DEFINITION_KEYS.includes(key) && value !== draft[key]) {
            patch.status = 'draft'
            setNeedsReview(true)
            setStatusChosen(false)
          } else if (key === 'status') {
            setNeedsReview(false)
            setStatusChosen(true)
          }
          setDraft(prev => ({ ...prev, ...patch }))
        }
        const control = { id, value: draft[key], onChange: change, required, disabled: busy, 'data-autofocus': key === 'name' ? 'true' : undefined }
        const anchored = contextTable && ['tableId', 'fromTableId', 'toTableId'].includes(key) && draft[key] === contextTable.id
        return h(FormField, { id, label, required, hint }, choices
          ? h('select', { ...control, className: 'sl-select', disabled: busy || !choices.length || Boolean(anchored) },
            placeholder ? h('option', { value: '' }, placeholder) : null,
            choices.map(([value, text]) => h('option', { key: value, value }, text)))
          : h(rows ? 'textarea' : 'input', { ...control, rows, maxLength, placeholder, className: code ? 'sl-mono' : undefined }))
      }
      async function submit(event) {
        event.preventDefault()
        if (busy) return
        const values = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()]))
        const required = metric ? ['name', 'tableId', 'definition', 'expression'] : ['name', 'fromTableId', 'fromField', 'toTableId', 'toField', 'cardinality', 'joinType']
        const missing = required.find(key => !values[key])
        if (missing) { setError(t('inputRequired', { label: t(missing === 'name' ? 'colName' : missing) })); return }
        if (metric) {
          values.aliases = initial?.aliases && draft.aliases === initial.aliases.join(', ') ? initial.aliases : parseTags(values.aliases)
          if (values.aliases.length > 20 || values.aliases.some(alias => alias.length > 80)) { setError(t('aliasLimit')); return }
          if (initial && !needsReview && !statusChosen) delete values.status
        }
        setBusy(true); setError('')
        try { await onSubmit(values) } catch (err) { setError(messageFor(err, t)); setBusy(false) }
      }
      const title = initial ? t('editKnowledge', { name: initial.name }) : t(metric ? 'addMetric' : 'addRelationship')
      return h(Modal, { t, title, wide: true, onClose: close },
        h('form', { className: 'sl-asset-form', onSubmit: submit },
           row(field('name', { maxLength: 120, required: true, placeholder: t(metric ? 'metricNamePlaceholder' : 'relationshipNamePlaceholder') }), metric
            ? field('status', { choices: ['draft', 'verified', 'deprecated'].map(value => [value, t(value)]),
              hint: needsReview ? h('span', { role: 'status' }, t('metricNeedsReview')) : null })
            : field('joinType', { choices: [['LEFT', 'LEFT JOIN'], ['INNER', 'INNER JOIN']] })),
          metric ? h(React.Fragment, null,
            row(field('tableId', { choices: options(tables), required: true, placeholder: t('chooseTable') }), field('timeField', { choices: fields(draft.tableId), placeholder: t('notConfigured') })),
             field('definition', { rows: 2, required: true, placeholder: t('metricDefinitionPlaceholder') }),
            field('expression', { rows: 2, code: true, maxLength: 8000, placeholder: 'COUNT(DISTINCT user_id)', required: true }),
             row(field('aliases', { hint: t('aliasLimit'), placeholder: t('metricAliasesPlaceholder') }), field('unit', { maxLength: 64, placeholder: t('unitHint') })),
             field('filter', { rows: 2, code: true, placeholder: t('metricFilterPlaceholder') }), field('aggregationNote', { rows: 2, placeholder: t('aggregationHint') }))
          : h(React.Fragment, null,
            linkable.length !== tables.length ? h('p', { className: 'sl-hint' }, t('missingFieldOptions')) : null,
            row(field('fromTableId', { choices: options(linkable.filter(table => table.id !== draft.toTableId)), required: true, placeholder: t('chooseTable') }),
              field('fromField', { choices: fields(draft.fromTableId), required: true, placeholder: t('chooseField') })),
            row(field('toTableId', { choices: options(linkable.filter(table => table.id !== draft.fromTableId)), required: true, placeholder: t('chooseTable') }),
              field('toField', { choices: fields(draft.toTableId), required: true, placeholder: t('chooseField') })),
            field('cardinality', { choices: ['1:1', '1:N', 'N:1', 'N:N'].map(value => [value, value]), required: true, placeholder: t('chooseCardinality') }),
             field('condition', { rows: 2, code: true, placeholder: t('relationshipConditionPlaceholder') }), field('risk', { rows: 2, placeholder: t('relationshipRiskPlaceholder') })),
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, t(busy ? 'saving' : 'save')))))
    }

    function tableAssets(library, section, table) {
      const items = library[section] || []
      if (!table) return items
      return items.filter(item => section === 'metrics' ? item.tableId === table.id : item.fromTableId === table.id || item.toTableId === table.id)
    }

    function MetricCatalog({ t, library, contextTable, onAdd, onEdit, onPreview, onDelete, onNewTable }) {
      const [query, setQuery] = useState('')
      const [status, setStatus] = useState('')
      const [source, setSource] = useState('')
      const items = tableAssets(library, 'metrics', contextTable)
      const tables = new Map(library.tables.map(table => [table.id, table]))
      const needle = query.trim().toLowerCase()
      const candidates = items.filter(item => {
        if (source && item.tableId !== source) return false
        const table = tables.get(item.tableId)
        return !needle || [item.name, ...(item.aliases || []), item.definition, table?.name, table?.tableName]
          .some(value => value?.toLowerCase().includes(needle))
      })
      const visible = status ? candidates.filter(item => (item.status || 'draft') === status) : candidates
      const filtered = Boolean(needle || status || source)
      const [hidden, setHidden] = useState('')
      const previous = useRef(null)
      useEffect(() => {
        const last = previous.current
        const ids = new Set(visible.map(item => item.id))
        if (filtered && last && last.needle === needle && last.source === source && last.status === status) {
          const moved = items.find(item => last.ids.has(item.id) && !ids.has(item.id))
          if (moved) setHidden(moved.name)
        } else setHidden('')
        previous.current = { ids, needle, source, status }
      }, [library.metrics, needle, status, source])
      const reset = () => { setQuery(''); setStatus(''); setSource('') }
      function renderMetric(item) {
        const table = tables.get(item.tableId)
        const state = item.status || 'draft'
        const match = value => value?.toLowerCase().includes(needle)
        const alias = needle && !match(item.name) && item.aliases?.find(match)
        const hint = alias ? t('colFieldAlias') + t('separator') + alias
          : needle && !match(table?.name) && match(table?.tableName) ? table.tableName : ''
        return h('article', { className: 'sl-metric-row', key: item.id },
          h('div', { className: 'sl-table-row sl-metric-summary' },
            h('span', { className: 'sl-metric-name' },
              h('button', { type: 'button', className: 'sl-field-name', onClick: () => onPreview(item) }, item.name),
              hint && h('small', { className: 'sl-metric-match' }, hint)),
            h('span', { className: 'sl-metric-description' }, item.definition),
            h('span', { className: 'sl-metric-source', title: table?.tableName }, table?.name || '—'),
            h('span', { className: 'sl-metric-state', 'data-state': state }, t(state))),
          h('div', { className: 'sl-row-actions' },
            h('button', { type: 'button', className: 'sl-icon-btn', title: t('edit'), 'aria-label': t('editKnowledge', { name: item.name }), onClick: () => onEdit(item) }, h(Icon, { name: 'pencil', size: 15 })),
            h('button', { type: 'button', className: 'sl-icon-btn sl-icon-btn--danger', title: t('delete'), 'aria-label': t('deleteKnowledge', { name: item.name }), onClick: () => onDelete(item) }, h(Icon, { name: 'trash', size: 15 }))))
      }
      return h('section', { className: 'sl-metrics', 'aria-label': t('metrics') },
        h('div', { className: 'sl-asset-head' },
          h('h2', null, t(contextTable ? 'relatedMetrics' : 'metrics'), h('span', { className: 'sl-metric-count' }, items.length)),
           h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: tables.size ? onAdd : onNewTable }, h(Icon, { name: 'plus', size: 14 }), t(tables.size ? 'addMetric' : 'addTable'))),
        !items.length ? h('div', { className: 'sl-empty-inline' },
          h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'metrics', size: 20 })),
          h('h3', null, t('noMetrics')), h('p', null, t(tables.size ? 'metricHelp' : 'needMetricTable'))) : h(React.Fragment, null,
          h('div', { className: 'sl-metric-tools' },
            h('div', { className: 'sl-metric-tabs', role: 'group', 'aria-label': t('status') },
              ['', 'verified', 'draft', 'deprecated'].map(key => h('button', { key, type: 'button', 'aria-pressed': key === status, onClick: () => setStatus(key) },
                t(key || 'metricAll'), h('small', null, key ? candidates.filter(item => (item.status || 'draft') === key).length : candidates.length)))),
            h('div', { className: 'sl-search' },
              h('span', { className: 'sl-search-icon' }, h(Icon, { name: 'search', size: 15 })),
              h('input', { type: 'search', 'aria-label': t('metricSearch'), placeholder: t('metricSearch'), value: query, onChange: e => setQuery(e.target.value) }),
              query && h('button', { type: 'button', className: 'sl-search-clear', 'aria-label': t('clearSearch'), onClick: () => setQuery('') }, h(Icon, { name: 'x', size: 13 }))),
            !contextTable && h('select', { value: source, 'aria-label': t('tableId'), onChange: e => setSource(e.target.value) },
              h('option', { value: '' }, t('metricSources')), library.tables.map(table => h('option', { key: table.id, value: table.id }, table.name)))),
          filtered && h('div', { className: 'sl-metric-feedback' }, h('span', { role: 'status' }, visible.length ? t('metricCount', { shown: visible.length, total: items.length }) : t('metricNone')),
            hidden && h('span', { role: 'status' }, t('metricHidden', { name: hidden })),
            h('button', { type: 'button', className: 'sl-link-btn', onClick: reset }, t('metricReset'))),
           visible.length > 0 && h('div', { className: 'sl-table-scroll sl-metric-list' },
             h('div', { className: 'sl-table-head sl-metric-head', 'aria-hidden': true }, ['metricName', 'definition', 'tableId', 'status', 'colActions'].map(label => h('span', { key: label }, t(label)))),
            visible.map(renderMetric)),
          h('p', { className: 'sl-hint' }, t('metricFormulaHint'))))
    }

    function RelationshipList({ t, library, contextTable, onAdd, onEdit, onDelete, onNewTable, onTable, onAll }) {
      const items = tableAssets(library, 'relationships', contextTable)
      const needsFields = contextTable && !contextTable.fields.length
      const ready = !needsFields && library.tables.filter(table => table.fields?.length).length >= 2
      const tableNames = new Map(library.tables.map(table => [table.id, table.name]))
      const showAdd = ready || (!needsFields && library.tables.length < 2)
      function renderItem(item) {
        const source = [tableNames.get(item.fromTableId), item.fromField].join('.')
        const target = [tableNames.get(item.toTableId), item.toField].join('.')
        const summary = `${source} → ${target} · ${item.cardinality} · ${item.joinType} JOIN`
        const details = ['condition', 'risk'].filter(key => item[key]?.length).map(key => h('div', { key, className: 'sl-meta-item sl-meta-item--wide' },
          h('dt', null, t(key)), h('dd', { className: key === 'condition' ? 'sl-meta-code' : undefined }, item[key])))
        const caption = h(React.Fragment, null, item.name, h('span', null, summary))
        return h('div', { className: 'sl-asset-row', key: item.id },
          details.length ? h('details', null, h('summary', { title: t('assetDetails') }, caption), h('dl', { className: 'sl-detail-meta' }, details))
            : h('div', { className: 'sl-asset-plain' }, caption),
          h('div', { className: 'sl-row-actions' },
            h('button', { type: 'button', className: 'sl-icon-btn', title: t('editKnowledge', { name: item.name }), onClick: () => onEdit(item) }, h(Icon, { name: 'pencil', size: 15 })),
            h('button', { type: 'button', className: 'sl-icon-btn sl-icon-btn--danger', title: t('deleteKnowledge', { name: item.name }), onClick: () => onDelete(item) }, h(Icon, { name: 'trash', size: 15 }))))
      }
      return h('section', { 'aria-label': t(contextTable ? 'relationships' : 'allRelationships') },
        h('div', { className: 'sl-asset-head' },
          contextTable ? h('button', { type: 'button', className: 'sl-link-btn', onClick: onAll }, t('allRelationships'), h(Icon, { name: 'chevronRight', size: 12 })) : h('h2', null, t('allRelationships')),
          showAdd ? h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: ready ? onAdd : onNewTable }, h(Icon, { name: 'plus', size: 14 }), t(ready ? 'addRelationship' : 'addTable')) : null),
        h('p', { className: 'sl-hint sl-knowledge-help' }, t('relationshipHelp')),
        items.length ? items.map(renderItem) : h('div', { className: 'sl-empty-inline' },
          h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'relationships', size: 20 })),
          h('h3', null, t('noRelationships')),
          !ready ? h('p', null, t('needRelationshipTables')) : null,
          !ready ? (needsFields ? [contextTable] : library.tables.filter(table => !table.fields?.length)).map(table =>
            h('button', { type: 'button', className: 'sl-link-btn sl-complete-fields', key: table.id, onClick: () => onTable(table) }, t('completeTableFields', { name: table.name }))) : null))
    }

     function KnowledgeDialog({ t, section, initial, tables, onSubmit, onClose }) {
       const [, , , nameKey, contentKey, nameLimit, contentLimit, addLabel] = KNOWLEDGE[section]
       const [namePlaceholder, contentPlaceholder] = KNOWLEDGE_PLACEHOLDERS[section]
      const formId = useId()
      const [name, setName] = useState(initial?.[nameKey] ?? '')
      const [content, setContent] = useState(initial?.[contentKey] ?? '')
      const [description, setDescription] = useState(initial?.description ?? '')
      const [scope, setScope] = useState(initial?.scope ?? 'all')
      const example = section === 'sql-templates'
      const [question, setQuestion] = useState(initial?.question || '')
      const [approach, setApproach] = useState(initial?.approach || '')
      const [caveats, setCaveats] = useState(initial?.caveats || '')
      const [review, setReview] = useState(initial?.status || 'draft')
      const [statusChanged, setStatusChanged] = useState(false)
      const [needsReview, setNeedsReview] = useState(false)
      function revise(setter, value) {
        setter(value)
        if (example && review === 'verified') {
          setReview('draft'); setStatusChanged(true); setNeedsReview(true)
        }
      }
      const [busy, setBusy] = useState(false)
      const [reading, setReading] = useState(false)
      const [error, setError] = useState('')
      const scoped = section === 'analysis-rules' || section === 'sql-templates'
      const close = () => { if (!busy) onClose() }
      async function importFile(event) {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setReading(true); setError('')
        try {
          if (file.size > 900000) throw new Error()
          const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
          if (text.includes('\u0000') || text.length > contentLimit) throw new Error()
          setName(file.name.slice(0, nameLimit)); setContent(text)
        } catch { setError(t('documentFileError')) } finally { setReading(false) }
      }
      async function submit(event) {
        event.preventDefault()
        if (busy || reading) return
        setBusy(true); setError('')
        try {
          const values = { [nameKey]: name, [contentKey]: content }
          if (scoped) values.scope = scope
          if (example) {
             Object.assign(values, { description, question, approach, caveats })
            if (!initial || statusChanged) values.status = review
          }
          await onSubmit(values)
        } catch (error) { setError(messageFor(error, t)); setBusy(false) }
      }
      const exampleText = (key, value, setter, maxLength) => h(FormField, { id: formId + key, label: t(key) },
         h('textarea', { id: formId + key, rows: 2, value, maxLength, placeholder: t(EXAMPLE_PLACEHOLDERS[key]), disabled: busy, onChange: e => revise(setter, e.target.value) }))
      return h(Modal, { title: initial ? t('editKnowledge', { name: initial[nameKey] }) : t(addLabel), t, onClose: close, wide: true },
        h('form', { onSubmit: submit, className: example ? 'sl-asset-form' : undefined },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          section === 'documents' ? h(FormField, { id: formId + '-file', label: t('documentFile') },
            h('input', { id: formId + '-file', type: 'file', accept: '.md,.txt,.csv,.tsv,.json,.sql,text/*', disabled: busy || reading, onChange: importFile })) : null,
          h(FormField, { id: formId + '-name', label: t(nameKey === 'name' ? 'colName' : 'colDescription'), required: true },
             h('input', { id: formId + '-name', value: name, maxLength: nameLimit, required: true, placeholder: t(namePlaceholder), disabled: busy || reading, onChange: e => setName(e.target.value) })),
          scoped ? h(FormField, { id: formId + '-scope', label: t('scopeTable') },
            h('select', { id: formId + '-scope', className: 'sl-select', value: scope, disabled: busy, onChange: e => revise(setScope, e.target.value) },
              h('option', { value: 'all' }, t('scopeAllTables')), tables.map(table => h('option', { key: table.id, value: table.id }, table.name)))) : null,
          example ? h(React.Fragment, null,
            exampleText('exampleQuestion', question, setQuestion, 2000),
            exampleText('exampleApproach', approach, setApproach, 4000)) : null,
          h(FormField, { id: formId + '-content', label: t(contentKey === 'code' ? 'sqlCode' : contentKey === 'prompt' ? 'questionPrompt' : 'knowledgeContent'), required: section !== 'documents' },
             h('textarea', { id: formId + '-content', className: contentKey === 'code' ? 'sl-mono' : undefined, rows: example ? 5 : 9, value: content, maxLength: contentLimit, required: section !== 'documents', placeholder: t(contentPlaceholder), disabled: busy || reading, onChange: e => revise(setContent, e.target.value) })),
          example ? h(React.Fragment, null,
            exampleText('exampleCaveats', caveats, setCaveats, 2000),
            initial?.description ? exampleText('colDescription', description, setDescription, 2000)
              : h('details', { className: 'sl-advanced' }, h('summary', null, t('colDescription')), exampleText('colDescription', description, setDescription, 2000)),
            h(FormField, { id: formId + '-status', label: t('status'), hint: needsReview ? h('span', { role: 'status' }, t('exampleReview')) : null },
              h('select', { className: 'sl-select', id: formId + '-status', value: review, disabled: busy,
                onChange: e => { setReview(e.target.value); setStatusChanged(true); setNeedsReview(false) } },
                ['draft', 'verified', 'deprecated'].map(value => h('option', { key: value, value }, t(value)))))) : null,
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy || reading }, t(busy ? 'saving' : 'save')))))
    }

     function KnowledgePreview({ t, section, item, library, onClose }) {
       const [, , , nameKey, contentKey] = KNOWLEDGE[section] || ['', '', '', 'name']
       const scopeRow = () => ['scopeTable', !item.scope || item.scope === 'all' ? t('scopeAllTables') : library.tables.find(table => table.id === item.scope)?.name || item.scope]
       const sourceTable = section === 'metrics' ? library.tables.find(table => table.id === item.tableId) : null
       const rows = section === 'metrics' ? [
         ['status', t(item.status || 'draft')], ['tableId', [sourceTable?.name, sourceTable?.tableName !== sourceTable?.name ? sourceTable?.tableName : null].filter(Boolean).join(' · ') || '—'],
         ['definition', item.definition], ['expression', item.expression], ['unit', item.unit], ['timeField', item.timeField],
         ['colFieldAlias', item.aliases?.join(', ')], ['filter', item.filter], ['aggregationNote', item.aggregationNote],
       ] : section === 'sql-templates' ? [
         ['status', t(item.status || 'draft')], scopeRow(), ['exampleQuestion', item.question],
         ['exampleApproach', item.approach], ['sqlCode', item.code], ['exampleCaveats', item.caveats], ['colDescription', item.description],
       ] : [
         ...(section === 'analysis-rules' ? [scopeRow()] : []),
         [section === 'recommended-questions' ? 'questionPrompt' : 'knowledgeContent', item[contentKey] || t('emptyKnowledge')],
       ]
       return h(Modal, { t, title: item[nameKey], wide: true, onClose },
        h('dl', { className: 'sl-detail-meta' }, rows.filter(([, value]) => value).map(([key, value]) =>
          h('div', { key, className: 'sl-meta-item sl-meta-item--wide' },
             h('dt', null, t(key)), h('dd', { className: ['sqlCode', 'expression', 'filter'].includes(key) ? 'sl-meta-code' : undefined }, value)))),
        h('div', { className: 'sl-modal-foot' },
          h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: onClose }, t('close'))))
    }

     function KnowledgePage({ t, library, section, onAdd, onEdit, onPreview, onDelete, onUse, onBack }) {
       const example = section === 'sql-templates'
       const [key, title, help, nameKey, contentKey, , , addLabel] = KNOWLEDGE[section]
       const items = library[key] || []
       const scoped = section === 'analysis-rules' || section === 'sql-templates'
      return h('section', { className: 'sl-content' },
        h('button', { type: 'button', className: 'sl-back', onClick: onBack }, h(Icon, { name: 'arrowLeft', size: 14 }), library.name),
        h('div', { className: 'sl-section-head' }, h('h2', null, t(title)),
           h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', disabled: section === 'recommended-questions' && items.length >= 5, onClick: onAdd }, h(Icon, { name: 'plus', size: 14 }), t(addLabel))),
        h('p', { className: 'sl-hint sl-knowledge-help' }, t(help)),
         items.length === 0 ? h('div', { className: 'sl-empty-inline' }, h('p', null, t('emptyKnowledge')))
               : h('div', { className: 'sl-table-scroll' }, h('div', { className: 'sl-table sl-knowledge-grid' + (example ? ' sl-knowledge-grid--examples' : scoped ? ' sl-knowledge-grid--scoped' : ''), role: 'table', 'aria-label': t(title) },
                 h('div', { className: 'sl-table-head', role: 'row' }, ['colName', 'knowledgeContent', ...(scoped ? ['scopeTable'] : []), example ? 'status' : 'updated', 'colActions'].map(label => h('span', { key: label, role: 'columnheader', className: label === 'colActions' ? 'sl-knowledge-actions-head' : undefined }, t(label)))),
                 items.map(item => h('div', { key: item.id, className: 'sl-table-row', role: 'row' },
                   h('span', { role: 'cell' }, h('button', { type: 'button', className: 'sl-field-name', onClick: () => onPreview(item) }, item[nameKey])),
                   h('span', { role: 'cell' }, h('span', { className: 'sl-knowledge-preview' }, example ? item.question || item.description || item.approach || item.code : item[contentKey])),
                   scoped ? h('span', { role: 'cell' }, !item.scope || item.scope === 'all' ? t('scopeAllTables') : library.tables.find(table => table.id === item.scope)?.name || item.scope) : null,
                   example
                     ? h('span', { role: 'cell', className: 'sl-metric-state', 'data-state': item.status || 'draft' }, t(item.status || 'draft'))
                     : h('span', { role: 'cell', className: 'sl-knowledge-updated' }, formatTime(item.updatedAt, t) || '—'),
                  h('span', { role: 'cell', className: 'sl-row-actions' },
                    section === 'recommended-questions' ? h('button', { type: 'button', className: 'sl-icon-btn', title: t('copyQuestion'), 'aria-label': t('copyQuestion'), onClick: () => onUse(item) }, h(Icon, { name: 'copy', size: 14 })) : null,
                     h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('editKnowledge', { name: item[nameKey] }), title: t('edit'), onClick: () => onEdit(item) }, h(Icon, { name: 'pencil', size: 14 })),
                     h('button', { type: 'button', className: 'sl-icon-btn sl-icon-btn--danger', title: t('delete'), 'aria-label': t('deleteKnowledge', { name: item[nameKey] }), onClick: () => onDelete(item) }, h(Icon, { name: 'trash', size: 14 }))))))))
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
          await onSubmit(mode === 'create' ? { name: trimmed, description } : { name: trimmed })
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      return h(Modal, { title: t(mode === 'create' ? 'createLibrary' : 'renameLibrary'), onClose: close, t },
        h('form', { onSubmit: submit, noValidate: true },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h(FormField, { id: ids.name, label: t('libraryName'), required: true },
            h('input', { id: ids.name, value: name, onChange: e => setName(e.target.value), maxLength: 120, placeholder: t('libraryNamePlaceholder'), 'data-autofocus': 'true', autoComplete: 'off', disabled: busy, 'aria-required': 'true' })),
          mode === 'create' ? h(FormField, { id: ids.desc, label: t('libraryDesc') },
            h('textarea', { id: ids.desc, value: description, onChange: e => setDescription(e.target.value), maxLength: MAX_LIB_DESC, rows: 4, placeholder: t('libraryDescPlaceholder'), disabled: busy })) : null,
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? (mode === 'create' ? t('creating') : t('saving')) : (mode === 'create' ? t('create') : t('save'))))))
    }

    function TableDialog({ t, mode, initial, connections, onCreateConnection, onSubmit, onClose }) {
      const notesId = useId()
      const [notes, setNotes] = useState(() => Object.fromEntries(TABLE_NOTES.map(key => [key, initial?.[key] || ''])))
      const noteLimits = { rowGrain: 500, uniqueKey: 500, partitionField: 128, timeField: 128, timezone: 64, defaultFilter: 2000, usageNotes: 2000 }
      function note(key, placeholder) {
        const id = notesId + '-' + key
        const long = ['defaultFilter', 'usageNotes'].includes(key)
        return h(FormField, { id, label: t(key) }, h(long ? 'textarea' : 'input', {
          id, value: notes[key], placeholder, maxLength: noteLimits[key], rows: long ? 2 : undefined, disabled: busy,
          onChange: event => { const value = event.target.value; setNotes(prev => ({ ...prev, [key]: value })) },
        }))
      }
      const ids = { name: useId(), tableName: useId(), database: useId(), description: useId(), tags: useId(), connection: useId(), remoteTable: useId(), grain: useId(), coverage: useId() }
      const [name, setName] = useState(initial ? initial.name : '')
      const [tableName, setTableName] = useState(initial ? initial.tableName : '')
      const [database, setDatabase] = useState(initial ? initial.database : '')
      const [description, setDescription] = useState(initial ? initial.description : '')
      const [tags, setTags] = useState(initial ? (initial.tags || []).join('，') : '')
      const [timeGranularity, setGrain] = useState(initial?.timeGranularity ?? '')
      const [tableScope, setCoverage] = useState(initial?.tableScope ?? '')
      const [step, setStep] = useState(mode === 'create' ? 0 : 1)
      const stepRef = useRef(null)
      const initialStep = useRef(step)
      useEffect(() => {
        if (step !== initialStep.current) stepRef.current?.focus()
        initialStep.current = step
      }, [step])
      const [connectionId, setConnectionId] = useState(initial && initial.connectionId ? initial.connectionId : '')
      const [addingConnection, setAddingConnection] = useState(false)
      const [recheckSource, setRecheckSource] = useState(false)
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
        if (step === 0) { setStep(1); return }
        const trimmed = name.trim()
        if (trimmed === '') { setError(t('nameRequired')); return }
        if (step === 1) { setError(''); setStep(2); return }
        setBusy(true); setError('')
        try {
          await onSubmit({ name: trimmed, tableName: tableName.trim(), database: database.trim(), description, tags: parseTags(tags), connectionId, timeGranularity, tableScope, ...notes })
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      const connectionOptions = connections || []
      const currentMissing = connectionId !== '' && !connectionOptions.some(item => item.id === connectionId)
      const selectedConnection = connectionOptions.find(item => item.id === connectionId) || null
      const remoteKey = item => (item.schema || '') + '\u0000' + item.name
      const remoteDisplay = (item) => {
        const defaultSchema = selectedConnection?.kind === 'motherduck' ? 'main' : 'public'
         const qualified = ['postgres', 'motherduck', 'mssql'].includes(selectedConnection?.kind) && item.schema && item.schema !== defaultSchema
          ? item.schema + '.' + item.name
          : item.name
        const view = item.type === 'view' ? ' · ' + t('pickTableViewSuffix') : ''
        return qualified + view + (item.comment ? ' — ' + item.comment : '')
      }
      const pickRemoteTable = (key) => {
        setRemotePick(key)
         const item = remoteTables.find(candidate => remoteKey(candidate) === key)
         if (!item) return
         setRecheckSource(false)
        const defaultSchema = selectedConnection?.kind === 'motherduck' ? 'main' : 'public'
         const qualified = ['postgres', 'motherduck'].includes(selectedConnection?.kind) && item.schema && item.schema !== defaultSchema
          ? item.schema + '.' + item.name
          : item.name
        setTableName(selectedConnection?.kind === 'mssql' ? [item.schema || 'dbo', item.name].map(part => '[' + part.replaceAll(']', ']]') + ']').join('.') : qualified)
        if (selectedConnection) {
            if (selectedConnection.kind === 'mysql' || selectedConnection.kind === 'clickhouse' || TRINO_KINDS.includes(selectedConnection.kind) || WAREHOUSE_KINDS.includes(selectedConnection.kind) || CLOUD_IDENTITY_KINDS.includes(selectedConnection.kind)) setDatabase(item.schema || selectedConnection.database || '')
          else if (['postgres', 'motherduck', 'mssql'].includes(selectedConnection.kind)) setDatabase(selectedConnection.database || '')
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
       const reviewSection = (heading, rows) => {
         const filled = rows.filter(([, value]) => typeof value === 'string' && value.trim())
         return filled.length ? h('section', null, h('h3', null, t(heading)),
           h('dl', { className: 'sl-review-grid' }, filled.map(([key, value, wide = false, code = false]) =>
             h('div', { key, className: 'sl-meta-item' + (wide ? ' sl-meta-item--wide' : '') },
               h('dt', null, t(key)), h('dd', { className: code ? 'sl-meta-code' : undefined }, value))))) : null
       }
       if (addingConnection) return h(ConnectionDialog, {
         t, mode: 'create', initial: null, onClose: () => setAddingConnection(false),
         onSubmit: async values => {
           const created = await onCreateConnection(values)
           setConnectionId(created.id)
           setRecheckSource(Boolean(tableName.trim() || database.trim()))
           setAddingConnection(false)
         },
       })
       return h(Modal, { title: mode === 'create' ? t('createTableTitle') : t('editTableTitle'), onClose: close, t, wide: true },
        h('form', { onSubmit: submit, noValidate: true },
          h('ol', { className: 'sl-steps' }, ['sourceStep', 'annotateStep', 'reviewStep'].map((key, index) =>
            h('li', { key, ref: index === step ? stepRef : undefined, tabIndex: index === step ? -1 : undefined, 'aria-current': index === step ? 'step' : undefined }, `${index + 1}. ${t(key)}`))),
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          h('div', { hidden: step !== 1 },
          h(FormField, { id: ids.name, label: t('tableDisplayName'), required: true },
            h('input', { id: ids.name, value: name, onChange: e => setName(e.target.value), maxLength: 120, placeholder: t('tableDisplayNamePlaceholder'), 'data-autofocus': step === 1 ? 'true' : undefined, autoComplete: 'off', disabled: busy, 'aria-required': 'true' })),
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: ids.tableName, label: t('tablePhysicalName') },
              h('input', { id: ids.tableName, className: 'sl-mono', value: tableName, onChange: e => setTableName(e.target.value), maxLength: 160, placeholder: t('tablePhysicalNamePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy })),
            h(FormField, { id: ids.database, label: t('tableDatabase') },
              h('input', { id: ids.database, className: 'sl-mono', value: database, onChange: e => setDatabase(e.target.value), maxLength: 120, placeholder: t('tableDatabasePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy }))),
          h(FormField, { id: ids.description, label: t('tableDesc') },
            h('textarea', { id: ids.description, value: description, onChange: e => setDescription(e.target.value), maxLength: 2000, rows: 3, placeholder: t('tableDescPlaceholder'), disabled: busy })),
          h(FormField, { id: ids.tags, label: t('tableTags'), hint: t('tableTagsHint') },
            h('input', { id: ids.tags, value: tags, onChange: e => setTags(e.target.value), placeholder: t('tableTagsPlaceholder'), autoComplete: 'off', disabled: busy })),
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: ids.grain, label: t('tableGrain') }, h('select', { id: ids.grain, className: 'sl-select', value: timeGranularity, onChange: e => setGrain(e.target.value) },
              h('option', { value: '' }, t('notConfigured')), GRAINS.map(value => h('option', { key: value, value }, t(`grain_${value}`))))),
            h(FormField, { id: ids.coverage, label: t('tableCoverage') }, h('select', { id: ids.coverage, className: 'sl-select', value: tableScope, onChange: e => setCoverage(e.target.value) },
              h('option', { value: '' }, t('notConfigured')), COVERAGES.map(value => h('option', { key: value, value }, t(`coverage_${value}`)))))),
          h('details', { className: 'sl-advanced' },
            h('summary', null, t('tableConstraints')),
            note('rowGrain', t('rowGrainHint')),
            h('div', { className: 'sl-field-row' }, note('uniqueKey', 'dt, user_id'), note('partitionField', 'dt')),
            h('div', { className: 'sl-field-row' }, note('timeField', 'event_time'), note('timezone', 'Asia/Shanghai')),
            note('defaultFilter', 'is_test = 0'), note('usageNotes'))),
          h('div', { hidden: step !== 0 },
           h('div', { className: 'sl-field' },
             h('div', { className: 'sl-table-source-label' },
               h('label', { htmlFor: ids.connection }, t('tableConnection')),
               h('button', { type: 'button', className: 'sl-link-btn', disabled: busy, onClick: () => setAddingConnection(true) }, h(Icon, { name: 'plus', size: 14 }), t('connAdd'))),
             h('select', { id: ids.connection, className: 'sl-select', value: connectionId, onChange: e => setConnectionId(e.target.value), disabled: busy, 'data-autofocus': step === 0 ? 'true' : undefined, 'aria-describedby': ids.connection + '-hint' },
              h('option', { value: '' }, t('tableNoConnection')),
              currentMissing ? h('option', { value: connectionId }, connectionId) : null,
                connectionOptions.map(item => h('option', { key: item.id, value: item.id }, `${item.name} · ${connectionTypeName(item, t)}`))),
             h('span', { className: 'sl-hint', id: ids.connection + '-hint' }, t('tableConnectionHint'))),
           remotePicker,
           recheckSource ? h('p', { className: 'sl-hint', role: 'status' }, t('recheckTableSource')) : null),
           step === 2 ? h('div', { className: 'sl-table-review' },
             reviewSection('reviewSource', [
               ['colName', name], ['colTableName', tableName, false, true], ['colDbName', database, false, true],
               ['tableConnection', selectedConnection?.name || connectionId || t('tableConnectionNone')],
             ]),
             reviewSection('reviewAnnotations', [
               ['tableGrain', timeGranularity && t(`grain_${timeGranularity}`)], ['tableCoverage', tableScope && t(`coverage_${tableScope}`)],
               ['colTags', tags, true], ['colDescription', description, true],
               ...TABLE_NOTES.map(key => [key, notes[key], ['rowGrain', 'usageNotes', 'defaultFilter'].includes(key), ['uniqueKey', 'partitionField', 'timeField', 'defaultFilter'].includes(key)]),
             ])) : null,
           h('div', { className: 'sl-modal-foot sl-table-wizard-foot' },
             step > 0 ? h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-step-back', disabled: busy, onClick: () => { setError(''); setStep(step - 1) } }, t('previousStep')) : null,
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? t('saving') : t(step === 2 ? 'save' : 'nextStep')))))
    }

    function FieldDialog({ t, mode, initial, onSubmit, onClose }) {
      const unitId = useId()
      const semanticTypeId = useId()
      const [unit, setUnit] = useState(initial?.unit ?? '')
      const [semanticType, setSemanticType] = useState(initial?.semanticType ?? '')
      const labelOnly = mode === 'label'
      const enumOnly = mode === 'enum'
      const ids = { name: useId(), type: useId(), description: useId(), alias: useId(), example: useId(), aiName: useId(), enumMap: useId() }
       const [description, setDescription] = useState(initial ? initial.description : '')
      const [alias, setAlias] = useState(initial ? initial.alias : '')
      const [example, setExample] = useState(initial ? initial.example : '')
      const [aiName, setAiName] = useState(initial?.aiName ?? '')
      const [enumMap, setEnumMap] = useState(initial?.enumMap ?? '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const close = () => { if (!busy) onClose() }
      const submit = async (event) => {
        event.preventDefault()
        if (busy) return
         setBusy(true); setError('')
        try {
           await onSubmit(labelOnly ? { aiName } : enumOnly ? { enumMap } : { description, alias, example, aiName, enumMap, semanticType, unit })
        } catch (err) {
          setError(messageFor(err, t)); setBusy(false)
        }
      }
      const labelInput = h(FormField, { id: ids.aiName, label: t('fieldAiName') },
        h('input', { id: ids.aiName, value: aiName, onChange: e => setAiName(e.target.value), maxLength: 200, disabled: busy, 'data-autofocus': labelOnly ? 'true' : undefined }))
      const enumInput = h(FormField, { id: ids.enumMap, label: t('fieldEnumMap'), hint: t('fieldEnumsHint') },
        h('textarea', { id: ids.enumMap, value: enumMap, onChange: e => setEnumMap(e.target.value), maxLength: 2000, rows: enumOnly ? 6 : 2, disabled: busy, 'data-autofocus': enumOnly ? 'true' : undefined }))
      return h(Modal, { title: labelOnly ? t('editAiField', { name: initial.name }) : enumOnly ? t('editFieldEnums', { name: initial.name }) : t('editFieldTitle'), onClose: close, t },
        h('form', { onSubmit: submit, noValidate: true },
          error ? h('p', { className: 'sl-form-error', role: 'alert' }, error) : null,
          labelOnly ? labelInput : enumOnly ? enumInput : h(React.Fragment, null, h('div', { className: 'sl-field-row' },
             h(FormField, { id: ids.name, label: t('physicalFieldName') },
               h('input', { id: ids.name, className: 'sl-mono', value: initial.name, readOnly: true })),
             h(FormField, { id: ids.type, label: t('physicalFieldType') },
               h('input', { id: ids.type, className: 'sl-mono', value: initial.type || '—', readOnly: true }))),
           h('p', { className: 'sl-hint sl-knowledge-help' }, t('physicalFieldHint')),
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: semanticTypeId, label: t('semanticType') },
              h('input', { id: semanticTypeId, value: semanticType, maxLength: 64, disabled: busy, placeholder: t('semanticTypeHint'), onChange: e => setSemanticType(e.target.value) })),
            h(FormField, { id: unitId, label: t('unit') },
              h('input', { id: unitId, value: unit, maxLength: 64, disabled: busy, placeholder: t('unitHint'), onChange: e => setUnit(e.target.value) }))),
          h(FormField, { id: ids.description, label: t('fieldDesc') },
             h('textarea', { id: ids.description, value: description, onChange: e => setDescription(e.target.value), maxLength: 1000, rows: 3, placeholder: t('fieldDescPlaceholder'), 'data-autofocus': 'true', disabled: busy })),
          labelInput,
          enumInput,
          h('div', { className: 'sl-field-row' },
            h(FormField, { id: ids.alias, label: t('fieldAlias') },
              h('input', { id: ids.alias, value: alias, onChange: e => setAlias(e.target.value), maxLength: 200, placeholder: t('fieldAliasPlaceholder'), autoComplete: 'off', disabled: busy })),
            h(FormField, { id: ids.example, label: t('fieldExample') },
              h('input', { id: ids.example, value: example, onChange: e => setExample(e.target.value), maxLength: 500, placeholder: t('fieldExamplePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy })))),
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

    function MoveTableDialog({ t, table, libraries, onSubmit, onClose }) {
      const id = useId()
      const [target, setTarget] = useState('')
      const [keepOriginal, setKeepOriginal] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const close = () => { if (!busy) onClose() }
      async function submit(event) {
        event.preventDefault()
        if (!target || busy) return
        setBusy(true); setError('')
        try { await onSubmit({ targetLibraryId: target, keepOriginal }) }
        catch (err) { setError(messageFor(err, t)); setBusy(false) }
      }
      return h(Modal, { title: t('moveTable'), t, onClose: close }, h('form', { onSubmit: submit },
        h('p', null, table.name), h('p', { className: 'sl-hint' }, t('moveHelp')),
        error ? h('p', { role: 'alert', className: 'sl-form-error' }, error) : null,
        h(FormField, { id, label: t('moveTarget'), required: true }, h('select', { id, value: target, className: 'sl-select', required: true, disabled: busy, onChange: e => setTarget(e.target.value) },
          h('option', { value: '' }, '—'), libraries.map(lib => h('option', { key: lib.id, value: lib.id }, lib.name)))),
        h('label', null, h('input', { type: 'checkbox', checked: keepOriginal, disabled: busy, onChange: e => setKeepOriginal(e.target.checked) }), ' ', t('moveKeep')),
        h('div', { className: 'sl-modal-foot' },
          h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', disabled: busy, onClick: close }, t('cancel')),
          h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy || !target }, t(busy ? 'saving' : keepOriginal ? 'copyTableAction' : 'moveTableAction')))))
    }

    function FileImportDialog({ t, libraries, initialLibraryId, chooseLibrary, onSubmit, onClose }) {
      const ids = { library: useId(), file: useId(), name: useId(), help: useId() }
      const [libraryId, setLibraryId] = useState(initialLibraryId || (libraries.length === 1 ? libraries[0].id : ''))
      const [file, setFile] = useState(null)
      const [connectionName, setConnectionName] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const inFlight = useRef(false)
      const target = libraries.find(lib => lib.id === libraryId)
      const fileIssue = !file ? '' : !/\.(csv|xlsx)$/i.test(file.name) ? 'fileImportType'
        : file.size > MAX_IMPORT_BYTES ? 'fileImportTooLarge' : file.size === 0 ? 'fileImportEmpty' : ''

      const close = () => { if (!inFlight.current) onClose() }
      const submit = async event => {
        event.preventDefault()
        if (!target || !file || fileIssue || inFlight.current) return
        inFlight.current = true
        setBusy(true); setError('')
        try {
          await onSubmit(target.id, file, connectionName.trim())
        } catch (err) {
          if (err instanceof ApiError && err.code === 'IMPORT_INVALID') {
            setError(t(FILE_IMPORT_ERROR_KEYS.get(err.reason) || 'fileImportInvalid'))
          } else if (err instanceof ApiError && err.code === 'DUPLICATE') {
            setError(t('fileImportDuplicate'))
          } else if (err instanceof ApiError && (err.status === 413 || err.code === 'PAYLOAD_TOO_LARGE')) {
            setError(t('fileImportTooLarge'))
          } else if (err instanceof ApiError && (err.code === 'NETWORK' || err.code === 'BAD_RESPONSE')) {
            setError(t('fileImportUnconfirmed'))
          } else {
            setError(messageFor(err, t))
          }
          inFlight.current = false
          setBusy(false)
        }
      }

      return h(Modal, { title: t('fileImport'), t, onClose: close, dismissible: !busy },
        h('p', { id: ids.help, className: 'sl-modal-text' }, t('fileImportHelp')),
        h('form', { onSubmit: submit },
          error || fileIssue ? h('p', { className: 'sl-form-error', role: 'alert' }, error || t(fileIssue)) : null,
          h(FormField, { id: ids.library, label: t('fileImportTarget'), required: chooseLibrary }, chooseLibrary
            ? h('select', { id: ids.library, className: 'sl-select', value: target?.id || '', required: true, disabled: busy, 'data-autofocus': !target ? 'true' : undefined, onChange: e => { setLibraryId(e.target.value); setError('') } },
              h('option', { value: '', disabled: true }, '—'), libraries.map(lib => h('option', { key: lib.id, value: lib.id }, lib.name)))
            : h('input', { id: ids.library, readOnly: true, value: target?.name || '—' })),
          h(FormField, { id: ids.file, label: t('fileImportSource'), required: true, hint: t('fileImportFormat') },
            h('input', { id: ids.file, type: 'file', accept: '.csv,.xlsx', required: true, disabled: busy, 'data-autofocus': target ? 'true' : undefined,
              'aria-describedby': ids.file + '-hint ' + ids.help, 'aria-invalid': fileIssue ? 'true' : undefined,
              onChange: e => { setFile(e.currentTarget.files?.[0] || null); setError('') } })),
          h(FormField, { id: ids.name, label: t('fileImportName'), hint: t('fileImportNameHint') },
            h('input', { id: ids.name, value: connectionName, maxLength: 80, autoComplete: 'off', disabled: busy, 'aria-describedby': ids.name + '-hint', onChange: e => { setConnectionName(e.target.value); setError('') } })),
          h('p', { className: 'sl-hint sl-conn-testing', role: 'status' }, busy ? h(React.Fragment, null,
            h('span', { className: 'sl-spin' }, h(Icon, { name: 'refresh', size: 13 })), t('fileImportBusy')) : null),
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', disabled: busy, onClick: close }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy || !target || !file || Boolean(fileIssue) }, t('fileImportSubmit')))))
    }

    function ConnectionDialog({ t, mode, initial, onSubmit, onClose }) {
      const ids = { name: useId(), desc: useId(), host: useId(), port: useId(), user: useId(), password: useId(), database: useId(), filePath: useId(), kind: useId() }
      const [name, setName] = useState(initial ? initial.name : '')
      const [description, setDescription] = useState(initial ? initial.description : '')
      const [kind, setKind] = useState(initial ? initial.kind : 'mysql')
      const [warehouseId, setWarehouseId] = useState(initial?.warehouseId || '')
      const [location, setLocation] = useState(initial?.location || '')
      const cloudIdentity = CLOUD_IDENTITY_KINDS.includes(kind)
      const warehouse = WAREHOUSE_KINDS.includes(kind)
      const tokenAuth = warehouse || kind === 'motherduck'
      const [template, setTemplate] = useState(initial?.provider || initial?.kind || 'mysql')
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
      const chooseKind = (next, nextTemplate = template) => {
        const config = CONNECTION_TEMPLATES[nextTemplate]
        setPort(String(config?.port ?? (WAREHOUSE_KINDS.includes(next) ? 443 : ({ mysql: 3306, postgres: 5432, motherduck: 5432, mssql: 1433, clickhouse: 8443, trino: 443, presto: 443, starburst: 443 }[next] ?? ''))))
        setKind(next)
      }
      const chooseTemplate = next => {
        const config = CONNECTION_TEMPLATES[next]
        setTemplate(next)
        setSsl(isMetadataOnly(next) || Boolean(config?.tls))
        chooseKind(config?.kinds[0] || next, next)
      }
      const kindLabel = k => connectionTypeName({ kind: k }, t)
      const submit = async (event) => {
        event.preventDefault()
        if (busy) return
        const trimmed = name.trim()
        if (trimmed === '') { setError(t('nameRequired')); return }
        let values
        if (kind === 'sqlite') {
          if (filePath.trim() === '') { setError(t('connectionFilePathRequired')); return }
          values = { name: trimmed, kind, description, filePath: filePath.trim() }
        } else if (cloudIdentity) {
          const scope = database.trim(), region = location.trim(), workgroup = warehouseId.trim()
          const isBigQuery = kind === 'bigquery'
          if (!(isBigQuery ? /^[a-z][a-z0-9-]{4,28}[a-z0-9]\/[A-Za-z0-9_]+$/ : /^[\w-]+\/[\w-]+$/).test(scope)) { setError(t(isBigQuery ? 'bigqueryScopeInvalid' : 'athenaScopeInvalid')); return }
          if (!(isBigQuery ? /^(?:US|EU|[a-z]+(?:-[a-z0-9]+)+)$/i : /^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/).test(region)) { setError(t('cloudLocationInvalid')); return }
          if (!isBigQuery && !/^[\w.-]{1,128}$/.test(workgroup)) { setError(t('athenaWorkgroupInvalid')); return }
          values = { name: trimmed, kind, description, database: scope, location: region, ...(isBigQuery ? {} : { warehouseId: workgroup }) }
        } else {
          if (host.trim() === '') { setError(t('connectionHostRequired')); return }
          if (warehouse) {
            const hostname = host.trim()
            const validHost = kind === 'snowflake' ? /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+snowflakecomputing\.com$/i.test(hostname)
              : /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloud\.databricks\.com|adb-\d{1,20}\.\d{1,20}\.azuredatabricks\.net|\d{1,20}\.\d{1,20}\.gcp\.databricks\.com)$/i.test(hostname)
            if (!validHost) { setError(t('warehouseHostInvalid')); return }
            if (!/^[A-Za-z_][\w$]*\/[A-Za-z_][\w$]*$/.test(database.trim())) { setError(t('warehouseDatabaseInvalid')); return }
            if (kind === 'snowflake' && user.trim() && !/^[A-Za-z_][\w$]*$/.test(user.trim())) { setError(t('snowRoleInvalid')); return }
          }
           if (kind === 'motherduck' && !/^pg\.[a-z0-9]+(?:-[a-z0-9]+)*-(?:aws|azure)\.motherduck\.com$/i.test(host.trim())) { setError(t('motherduckHostInvalid')); return }
           if (!tokenAuth && user.trim() === '') { setError(t('connectionUserRequired')); return }
          if (TRINO_KINDS.includes(kind) && !/^[\w-]+\/[\w-]+$/.test(database.trim())) { setError(t('catalogSchemaRequired')); return }
          if (database.trim() === '') { setError(t('connectionDatabaseRequired')); return }
          const portNumber = /^\d+$/.test(port.trim()) ? Number(port.trim()) : NaN
          if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) { setError(t('connectionPortInvalid')); return }
           if (tokenAuth && (clearPassword || (!hasSavedPassword && !password.trim()))) { setError(t(warehouse ? 'warehouseTokenRequired' : 'tokenRequired')); return }
           if (warehouse && !(kind === 'databricks' ? /^[a-fA-F0-9]{16}$/ : /^[A-Za-z_][\w$]*$/).test(warehouseId.trim())) { setError(t('warehouseInvalid')); return }
           if (kind === 'mssql' && !hasSavedPassword && !password) { setError(t('mssqlPasswordRequired')); return }
          values = { name: trimmed, kind, description, host: host.trim(), port: portNumber, user: kind === 'motherduck' ? 'postgres' : user.trim(), database: database.trim(), ssl: isMetadataOnly(kind) || ssl }
          if (warehouse) values.warehouseId = warehouseId.trim()
          if (mode === 'create' && CONNECTION_TEMPLATES[template]) values.provider = template
        }
        if (!cloudIdentity && mode === 'create') {
          if (password !== '') values.password = password
        } else if (!cloudIdentity && clearPassword) {
          values.password = null
        } else if (!cloudIdentity && password !== '') {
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
          h(FormField, { id: ids.kind, label: t('connectionTemplate'), hint: kindLocked ? t('connectionKindLocked') : null },
            h('select', { className: 'sl-select', id: ids.kind, value: template, disabled: busy || kindLocked, onChange: e => chooseTemplate(e.target.value) },
              CONNECTION_KINDS.map(k => h('option', { key: k, value: k }, kindLabel(k))),
              Object.entries(CONNECTION_TEMPLATES).map(([key, config]) => h('option', { key, value: key }, config.label)))),
          CONNECTION_TEMPLATES[template]?.kinds.length > 1 ? h(FormField, { id: ids.kind + '-protocol', label: t('connectionProtocol') },
            h('select', { className: 'sl-select', id: ids.kind + '-protocol', value: kind, disabled: busy || kindLocked, onChange: e => chooseKind(e.target.value) },
              CONNECTION_TEMPLATES[template].kinds.map(k => h('option', { key: k, value: k }, kindLabel(k))))) : null,
          h(FormField, { id: ids.desc, label: t('connectionDescription') },
            h('input', { id: ids.desc, value: description, onChange: e => setDescription(e.target.value), maxLength: 500, placeholder: t('connectionDescriptionPlaceholder'), autoComplete: 'off', disabled: busy })),
           cloudIdentity ? h(React.Fragment, null,
             h(FormField, { id: ids.database, label: t(kind === 'bigquery' ? 'bigqueryScope' : 'athenaScope'), required: true },
               h('input', { id: ids.database, value: database, onChange: e => setDatabase(e.target.value), maxLength: 120, placeholder: kind === 'bigquery' ? 'my-project/analytics' : 'AwsDataCatalog/analytics', disabled: busy, autoComplete: 'off', 'aria-required': 'true' })),
             h(FormField, { id: ids.database + '-region', label: t('cloudLocation'), required: true },
               h('input', { id: ids.database + '-region', value: location, onChange: e => setLocation(e.target.value), maxLength: 64, placeholder: kind === 'bigquery' ? 'US' : 'us-east-1', disabled: busy, autoComplete: 'off', 'aria-required': 'true' })),
             kind === 'athena' ? h(FormField, { id: ids.database + '-workgroup', label: t('athenaWorkgroup'), required: true },
               h('input', { id: ids.database + '-workgroup', value: warehouseId, onChange: e => setWarehouseId(e.target.value), maxLength: 128, disabled: busy, autoComplete: 'off', 'aria-required': 'true' })) : null,
             h('p', { className: 'sl-hint' }, t(kind === 'bigquery' ? 'bigqueryHint' : 'athenaHint')))
           : kind === 'sqlite'
            ? h(FormField, { id: ids.filePath, label: t('connectionFilePath'), required: true, hint: t('connectionFilePathHint') },
              h('input', { id: ids.filePath, className: 'sl-mono', value: filePath, onChange: e => setFilePath(e.target.value), maxLength: 1024, placeholder: t('connectionFilePathPlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' }))
            : h(React.Fragment, null,
              h('div', { className: 'sl-field-row' },
                 h(FormField, { id: ids.host, label: t('connectionHost'), required: true, hint: isMetadataOnly(kind) ? t('clickhouseHostHint') : null },
                   h('input', { id: ids.host, className: 'sl-mono', value: host, onChange: e => setHost(e.target.value), maxLength: 255, placeholder: kind === 'snowflake' ? 'org-account.snowflakecomputing.com' : kind === 'databricks' ? 'dbc-example.cloud.databricks.com' : kind === 'motherduck' ? 'pg.us-east-1-aws.motherduck.com' : t('connectionHostPlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' })),
                h(FormField, { id: ids.port, label: t('connectionPort'), required: true },
                   h('input', { id: ids.port, className: 'sl-mono', value: port, onChange: e => setPort(e.target.value), maxLength: 5, inputMode: 'numeric', placeholder: t('connectionPortPlaceholder'), autoComplete: 'off', disabled: busy || tokenAuth, 'aria-required': 'true' }))),
              h('div', { className: 'sl-field-row' },
                 ['motherduck', 'databricks'].includes(kind) ? null : h(FormField, { id: ids.user, label: t(kind === 'snowflake' ? 'snowRole' : 'connectionUser'), required: kind !== 'snowflake' },
                   h('input', { id: ids.user, value: user, onChange: e => setUser(e.target.value), maxLength: 120, placeholder: kind === 'snowflake' ? undefined : t('connectionUserPlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': kind !== 'snowflake' ? 'true' : undefined })),
                  h(FormField, { id: ids.password, label: t(tokenAuth ? 'accessToken' : 'connectionPassword'), required: (tokenAuth || kind === 'mssql') && !hasSavedPassword },
                  h('input', {
                    id: ids.password, type: 'password', value: password, onChange: e => { setPassword(e.target.value); if (e.target.value !== '') setClearPassword(false) },
                       maxLength: kind === 'mssql' ? 128 : 2048, autoComplete: 'new-password', spellCheck: false, disabled: busy || clearPassword, 'aria-required': (tokenAuth || kind === 'mssql') && !hasSavedPassword ? 'true' : undefined,
                     placeholder: mode === 'edit' ? t('connectionPasswordPlaceholderEdit') : tokenAuth ? undefined : t('connectionPasswordPlaceholderNew'),
                  }))),
                h(FormField, { id: ids.database, label: t(kind === 'snowflake' ? 'snowDbSchema' : (kind === 'databricks' || TRINO_KINDS.includes(kind)) ? 'catalogSchema' : 'connectionDatabase'), required: true },
                  h('input', { id: ids.database, className: 'sl-mono', value: database, onChange: e => setDatabase(e.target.value), maxLength: 120, placeholder: kind === 'snowflake' ? 'ANALYTICS/PUBLIC' : kind === 'databricks' ? 'main/default' : TRINO_KINDS.includes(kind) ? 'hive/default' : t('connectionDatabasePlaceholder'), autoComplete: 'off', spellCheck: false, disabled: busy, 'aria-required': 'true' })),
               warehouse ? h(FormField, { id: ids.database + '-warehouse', label: t(kind === 'snowflake' ? 'warehouseName' : 'warehouseIdLabel'), required: true },
                 h('input', { id: ids.database + '-warehouse', value: warehouseId, onChange: e => setWarehouseId(e.target.value), maxLength: kind === 'databricks' ? 16 : 128, disabled: busy, autoComplete: 'off', spellCheck: false, 'aria-required': 'true' })) : null,
              hasSavedPassword
                ? h('div', { className: 'sl-secret-note' },
                    h('span', null, t(tokenAuth ? 'tokenSaved' : 'connectionPasswordSaved')),
                    (tokenAuth || kind === 'mssql') ? null : h('label', { className: 'sl-clear-secret' },
                    h('input', { type: 'checkbox', checked: clearPassword, onChange: e => { setClearPassword(e.target.checked); if (e.target.checked) setPassword('') }, disabled: busy }),
                    t('clearSavedPassword')))
                : (mode === 'edit' ? h('p', { className: 'sl-hint sl-secret-plain' }, t('connectionPasswordNotSaved')) : null),
                isMetadataOnly(kind) ? h('p', { className: 'sl-hint' }, t(kind === 'snowflake' ? 'snowflakeHint' : kind === 'databricks' ? 'databricksHint' : kind === 'mssql' ? 'mssqlHint' : kind === 'motherduck' ? 'motherduckHint' : kind === 'clickhouse' ? 'clickhouseHint' : 'trinoHint')) : h('label', { className: 'sl-check', style: { marginTop: 4 } },
                h('input', { type: 'checkbox', checked: ssl, onChange: e => setSsl(e.target.checked), disabled: busy }),
                 t(CONNECTION_TEMPLATES[template]?.tls ? 'cloudConnectionTls' : 'connectionSsl')),
               CONNECTION_TEMPLATES[template]?.tls ? h('p', { className: 'sl-hint' }, t('cloudCaHint')) : null),
          h('div', { className: 'sl-modal-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: close, disabled: busy }, t('cancel')),
            h('button', { type: 'submit', className: 'sl-btn sl-btn--primary', disabled: busy }, busy ? t('connectionSaving') : (mode === 'create' ? t('connectionCreate') : t('connectionEditing'))))))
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
        h('span', { className: 'sl-bind', lang: t('languageTag'), 'data-bound': selected ? 'true' : 'false', title },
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
      updates.usePluginView(true)
      const { t } = props
      const Portal = props.useDocumentPortal()
      const [status, setStatus] = useState('loading')
      const [libraries, setLibraries] = useState([])
      const [connections, setConnections] = useState([])
      const [loadError, setLoadError] = useState('')
      const [query, setQuery] = useState('')
      const [selectedLibId, setSelectedLibId] = useState(null)
      const [selectedTableId, setSelectedTableId] = useState(null)
      const [knowledgeSection, setKnowledgeSection] = useState(null)
      const [tableOrigin, setTableOrigin] = useState(null)
      const [relationshipOrigin, setRelationshipOrigin] = useState(null)
      const [tableSection, setTableSection] = useState('fields')
      const [expanded, setExpanded] = useState({})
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

      const refresh = useCallback(async (signal) => {
        const [libraryResult, connectionResult] = await Promise.all([api('/libraries', { signal }), api('/connections', { signal })])
        const mine = libraryResult.libraries.filter(lib => lib.scope === 'user')
        setLibraries(mine)
        setConnections(connectionResult.connections)
        setStatus('ready')
        setLoadError('')
        return mine
      }, [])
      const load = useCallback(async () => {
        setStatus(current => current === 'ready' ? 'ready' : 'loading')
        try { await refresh() } catch (error) {
          setLoadError(error)
          setStatus(current => current === 'ready' ? 'ready' : 'error')
        }
      }, [refresh])
      useEffect(() => { void load() }, [load])

      const detailTitleRef = useRef(null)
      const tablesHeadingRef = useRef(null)
      const assetNavRef = useRef(null)
      const returnToTables = useRef(false)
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
      const columnPath = selectedTable?.connectionId && selectedTable.tableName
        ? '/libraries/' + encodeURIComponent(selectedLib.id) + '/tables/' + encodeURIComponent(selectedTable.id) + '/columns' : ''
      const columnSource = JSON.stringify([columnPath, selectedTable?.connectionId, selectedTable?.database, selectedTable?.tableName])
      const [columnSync, setColumnSync] = useState(null)
      const updatingColumns = columnSync?.source === columnSource && columnSync.busy
      async function syncColumns() {
        if (!columnPath || columnSync?.busy) return
        const libId = selectedLib.id
        const tableId = selectedTable.id
        setColumnSync({ source: columnSource, busy: true })
        try {
           const { table, skippedUnsupported } = await api(columnPath, { method: 'POST', body: { sampleExamples: !isMetadataOnly(selectedTable.connectionKind) } })
          setLibraries(current => current.map(lib => lib.id === libId ? {
            ...lib, tables: lib.tables.map(item => item.id === tableId && item.connectionId === table.connectionId && item.tableName === table.tableName && item.database === table.database ? table : item),
          } : lib))
          setColumnSync(null)
          showToast(skippedUnsupported ? t('columnsSkipped', { count: skippedUnsupported }) : t('columnsSynced'))
        } catch (error) { setColumnSync({ source: columnSource, error }) }
      }
      const columnError = error => error instanceof ApiError && error.code === 'NOT_FOUND' ? t('columnsNotFound') : messageFor(error, t)

      // Keep a visible library selected; when search or data changes and the old
      // selection is gone, fall back to the first visible one.
      useEffect(() => {
        if (selectedLibId && visibleLibraries.some(lib => lib.id === selectedLibId)) return
        const next = visibleLibraries.length > 0 ? visibleLibraries[0].id : null
        setSelectedLibId(next)
        setSelectedTableId(null)
        setTableOrigin(null)
        setRelationshipOrigin(null)
        setKnowledgeSection(null)
        setEditingDesc(false)
        setDescError('')
      }, [visibleLibraries, selectedLibId])

      useEffect(() => {
        setEditingDesc(false); setDescError('')
      }, [selectedLibId])
      useEffect(() => {
        if (selectedTableId && !selectedTable) setSelectedTableId(null)
      }, [selectedTableId, selectedTable])
      useEffect(() => {
        if (!selectedTableId && returnToTables.current) {
          returnToTables.current = false
          ;(assetNavRef.current || tablesHeadingRef.current)?.focus()
        } else if (selectedTableId && detailTitleRef.current) {
          try { detailTitleRef.current.focus({ preventScroll: true }) } catch { /* focus is best-effort */ }
        }
      }, [selectedTableId, knowledgeSection])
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
      const openNewTable = () => setModal({ type: 'table', mode: 'create' })
      const openEditTable = (table) => setModal({ type: 'table', mode: 'edit', initial: table })
      const openEditField = (field) => setModal({ type: 'field', mode: 'edit', initial: field })
      const openEditAiField = (field) => setModal({ type: 'field', mode: 'label', initial: field })
      const openEditEnumField = (field) => setModal({ type: 'field', mode: 'enum', initial: field })
      const openNewConnection = (backToConnections = false) => setModal({ type: 'connection', mode: 'create', backToConnections })
      const openEditConnection = (connection) => {
        if (!connection.sourceFile) setModal({ type: 'connection', mode: 'edit', initial: connection, backToConnections: true })
      }
      const openConnectionManager = () => setModal({ type: 'connections' })
      const openFileImport = (backToConnections = false) => setModal({ type: 'file-import', libraryId: selectedLib?.id, backToConnections })

      const importFile = async (libraryId, file, connectionName) => {
        const result = await api('/libraries/' + encodeURIComponent(libraryId) + '/file-imports', {
          method: 'POST', rawBody: file, signal: AbortSignal.timeout(60_000),
          headers: {
            'content-type': 'application/octet-stream',
            'x-file-name': encodeURIComponent(file.name),
            ...(connectionName ? { 'x-connection-name': encodeURIComponent(connectionName) } : {}),
          },
        })
        if (!Array.isArray(result?.tables) || !result.tables[0]?.id || result.libraryId !== libraryId) {
          throw new ApiError('', 0, 'BAD_RESPONSE')
        }
        const updated = await refresh(AbortSignal.timeout(10_000)).catch(() => [])
        const library = updated.find(lib => lib.id === result.libraryId)
        const firstTable = library?.tables.find(table => table.id === result.tables[0].id)
        setModal(null)
        if (firstTable) {
          setQuery(current => matchesQuery(library, current) ? current : '')
          openNestedTable(library, firstTable)
        }
        finishWrite(Boolean(firstTable), result.tables.length === 1 ? 'fileImportDoneOne' : 'fileImportDone', { name: file.name, count: result.tables.length })
      }

      const createLibrary = async (values) => {
        const result = await api('/libraries', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setQuery(current => matchesQuery(result.library, current) ? current : '')
        selectLibrary(result.library.id)
        setExpanded(current => ({ ...current, [result.library.id]: true }))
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
        setModal(null)
        finishWrite(refreshed, 'toastLibraryDeleted', { name: lib.name })
      }
      const createTable = async (libId, values) => {
        const result = await api('/libraries/' + encodeURIComponent(libId) + '/tables', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setTableOrigin(ASSET_SECTIONS.includes(knowledgeSection) ? knowledgeSection : tableSection === 'relationships' && selectedTable ? { table: selectedTable } : null)
        setTableSection('fields')
        setKnowledgeSection(null)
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
      const updateField = async (libId, tableId, fieldId, values) => {
        const path = '/libraries/' + encodeURIComponent(libId) + '/tables/' + encodeURIComponent(tableId) + '/fields'
        await api(path + '/' + encodeURIComponent(fieldId), { method: 'PATCH', body: values })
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
       const createConnectionForTable = async (values) => {
         const { connection } = await api('/connections', { method: 'POST', body: values })
         setConnections(current => [...current.filter(item => item.id !== connection.id), connection])
         showToast(t('toastConnectionCreated', { name: connection.name }))
         return connection
       }
      const createConnection = async (values) => {
        const result = await api('/connections', { method: 'POST', body: values })
        const refreshed = await refreshAfterWrite()
        setSelectedTableId(null)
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
        try { await api('/connections/' + encodeURIComponent(connection.id), { method: 'DELETE' }) }
        catch (err) { if (err.code === 'IN_USE') throw new Error(t('errorInUse')); throw err }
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
          else showToast(connection.sourceFile ? t('fileImportTestFailed') : t('connTestFailed') + (response.result.message ? t('separator') + response.result.message : ''), 'error')
        } catch (error) {
          showToast(connection.sourceFile ? t('fileImportTestFailed') : messageFor(error, t), 'error')
        } finally { setTestingConnectionId(null) }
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
        setTableOrigin(null)
        setRelationshipOrigin(null)
        setTableSection('fields')
        setSelectedLibId(id); setSelectedTableId(null); setKnowledgeSection(null); setEditingDesc(false); setDescError('')
      }
      const openKnowledge = (lib, section, originTableId = null) => {
        selectLibrary(lib.id)
        if (section === 'relationships') setRelationshipOrigin(originTableId)
        setExpanded(current => ({ ...current, [lib.id]: true, ...(section !== 'relationships' && { [lib.id + ':docs']: true }) }))
        setKnowledgeSection(section)
      }
      const openNestedTable = (lib, table, origin = null) => {
        selectLibrary(lib.id)
        setTableOrigin(origin)
        setExpanded(current => ({ ...current, [lib.id]: true, [lib.id + ':tables']: true }))
        setSelectedTableId(table.id)
      }
      const leaveAssets = lib => {
        const origin = knowledgeSection === 'relationships' && lib.tables.find(table => table.id === relationshipOrigin)
        if (origin) {
          openNestedTable(lib, origin)
          setTableSection('relationships')
        } else {
          returnToTables.current = true
          setKnowledgeSection(null)
          setRelationshipOrigin(null)
        }
      }
      const openTableFromConnection = (libId, tableId) => {
        setQuery(''); selectLibrary(libId); setSelectedTableId(tableId); setModal(null)
      }
      const knowledgePath = (lib, section, item) => '/libraries/' + encodeURIComponent(lib.id) + '/' + section + (item ? '/' + encodeURIComponent(item.id) : '')
      const editKnowledge = (lib, section, item, contextTable) => setModal({ type: 'knowledge', section, library: lib, initial: item, contextTable })
      const addFromMenu = (lib, section) => {
        openKnowledge(lib, section)
        // With no source tables, the metrics page explains the prerequisite and offers Add table.
        if (section !== 'metrics' || lib.tables.length > 0) editKnowledge(lib, section)
      }
      const writeKnowledge = async (lib, section, item, method, body) => {
        await api(knowledgePath(lib, section, item), { method, body })
        const refreshed = await refreshAfterWrite()
        setModal(null)
        finishWrite(refreshed, method === 'DELETE' ? 'knowledgeDeleted' : 'knowledgeSaved')
      }
      const deleteKnowledge = (lib, section, item) => {
        const name = ASSET_SECTIONS.includes(section) ? item.name : item[KNOWLEDGE[section][3]]
        setModal({ type: 'confirm', title: t('delete'), message: t('deleteKnowledge', { name }), confirmLabel: t('delete'), action: () => writeKnowledge(lib, section, item, 'DELETE') })
      }
      const toggleBranch = key => setExpanded(current => ({ ...current, [key]: !current[key] }))

      const linkedTablesFor = (connectionId) => {
        const out = []
        for (const lib of libraries) for (const table of lib.tables) if (table.connectionId === connectionId) out.push({ lib, table })
        return out
      }
      const statusLabel = c => c.lastTestStatus === 'ok' ? t('connStatusOk') : c.lastTestStatus === 'error' ? t('connStatusError') : t('connStatusUntested')
      const connectionWhere = c => c.sourceFile || (CLOUD_IDENTITY_KINDS.includes(c.kind) ? [c.database, c.location, c.warehouseId].filter(Boolean).join(' · ') : c.kind === 'sqlite' ? c.filePath : `${c.host}:${c.port}/${c.database}`)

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
        h('div', { className: 'sl-side-caption' }, t('scopeUser'), status === 'ready' ? h('span', { className: 'sl-section-count', title: t('libraryCountLabel', { count: visibleLibraries.length }) }, visibleLibraries.length) : null),
        h('div', { className: 'sl-lib-list', role: 'navigation', 'aria-label': t('navLibraries') },
          status === 'loading' ? h('div', { className: 'sl-side-empty' }, t('loadingShort')) : null,
          status === 'error' ? h('div', { className: 'sl-side-empty sl-state-error' }, t('loadErrorTitle')) : null,
          status === 'ready' && visibleLibraries.length === 0 ? h('div', { className: 'sl-side-empty' }, query !== '' ? t('sidebarNoMatch') : t('sidebarEmpty')) : null,
          visibleLibraries.map(lib => {
            const active = selectedLib?.id === lib.id
            const visibleChild = expanded[lib.id] && (
              (selectedTable && expanded[lib.id + ':tables']) || (knowledgeSection && knowledgeSection !== 'relationships' && expanded[lib.id + ':docs'])
            )
            const subtree = (key, label, count, children) => h(React.Fragment, null,
              h('button', { type: 'button', className: 'sl-lib', 'aria-expanded': Boolean(expanded[key]), onClick: () => toggleBranch(key) },
                h(Icon, { name: expanded[key] ? 'chevronDown' : 'chevronRight', size: 13 }), t(label), h('span', { className: 'sl-tree-count' }, count)),
              expanded[key] ? h('div', { className: 'sl-tree-children' }, children) : null)
            return h('div', { key: lib.id },
              h('div', { className: 'sl-tree-row' },
                h('button', { type: 'button', className: 'sl-icon-btn', title: lib.name, 'aria-label': lib.name, 'aria-expanded': Boolean(expanded[lib.id]), onClick: () => toggleBranch(lib.id) }, h(Icon, { name: expanded[lib.id] ? 'chevronDown' : 'chevronRight', size: 13 })),
                h('button', { type: 'button', className: 'sl-lib', 'data-active-library': active && !visibleChild ? '' : undefined, 'aria-current': active && !selectedTable && !knowledgeSection ? 'true' : undefined, title: lib.name, onClick: () => { selectLibrary(lib.id); setExpanded(current => ({ ...current, [lib.id]: true })) } },
                  h(Icon, { name: 'layers', size: 14 }), h('span', { className: 'sl-lib-name' }, lib.name))),
              expanded[lib.id] ? h('div', { className: 'sl-tree-children' },
                subtree(lib.id + ':tables', 'tables', lib.tables.length, lib.tables.map(table => h('button', { key: table.id, type: 'button', className: 'sl-lib', title: table.name, 'aria-current': active && selectedTable?.id === table.id ? 'true' : undefined, onClick: () => openNestedTable(lib, table) }, h(Icon, { name: 'table', size: 13 }), h('span', { className: 'sl-lib-name' }, table.name)))),
                subtree(lib.id + ':docs', 'knowledge', KNOWLEDGE_NAV.reduce((sum, [, , key]) => sum + (key ? lib[key]?.length || 0 : 0), 0),
                  KNOWLEDGE_NAV.map(([key, label, dataKey]) =>
                    h('button', { key, type: 'button', className: 'sl-lib', 'aria-current': active && knowledgeSection === key ? 'true' : undefined, onClick: () => openKnowledge(lib, key) },
                      h('span', { className: 'sl-lib-name' }, t(label)), dataKey ? h('span', { className: 'sl-tree-count' }, lib[dataKey]?.length || 0) : null)))) : null)
          })))

      const renderTopbar = () => {
        const topbar = (heading, actions) => h('header', { className: 'sl-topbar' }, h('div', { className: 'sl-topbar-inner' }, heading,
          h('div', { className: 'sl-topbar-actions' }, actions)))
        if (selectedTable && !knowledgeSection) {
          const table = selectedTable
          const lib = selectedLib
          const action = (label, icon, onClick, extra = {}) => h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': label, title: label, onClick, ...extra }, h(Icon, { name: icon, size: 17 }))
          return topbar(
            h('div', { className: 'sl-detail-heading' },
              h('button', { type: 'button', className: 'sl-back', title: lib.name, onClick: () => {
                if (tableOrigin?.table) {
                  openNestedTable(lib, tableOrigin.table)
                  setTableSection('relationships')
                  return
                }
                returnToTables.current = true
                 if (tableOrigin) openKnowledge(lib, tableOrigin, tableOrigin === 'relationships' ? relationshipOrigin : null)
                else setSelectedTableId(null)
              } }, h(Icon, { name: 'arrowLeft', size: 14 }), t(tableOrigin === 'metrics' ? 'backToMetrics' : tableOrigin ? 'backToRelationships' : 'backToTables')),
              h('h1', { className: 'sl-title', ref: detailTitleRef, tabIndex: -1, title: table.name }, table.name)),
            h('div', { className: 'sl-action-group' },
              action(t('editTableAria', { name: table.name }), 'pencil', () => openEditTable(table)),
              action(t('moveTable'), 'copy', () => setModal({ type: 'move', library: lib, initial: table }), { disabled: !libraries.some(item => item.id !== lib.id && item.scope === 'user') }),
              action(t('deleteTableAria', { name: table.name }), 'trash', () => setModal({ type: 'confirm', title: t('deleteTableConfirmTitle'), message: t('deleteTableConfirmBody', { name: table.name }), confirmLabel: t('deleteTableButton'), action: () => deleteTable(lib, table) }), { className: 'sl-icon-btn sl-icon-btn--danger' })))
        }
        const title = selectedLib ? selectedLib.name : t('pageTitle')
        return topbar(
          h('h1', { className: 'sl-title', title }, title),
          h(React.Fragment, null,
             h(MoreMenu, { t, triggerLabel: t('addMenu'), items: [
               ...(selectedLib ? [
                { key: 'table', label: t('addTable'), icon: 'table', onSelect: openNewTable },
                { key: 'file-import', label: t('fileImport'), icon: 'documents', onSelect: () => openFileImport() },
               { key: 'metrics', label: t('addMetric'), icon: 'metrics', onSelect: () => addFromMenu(selectedLib, 'metrics') },
               { key: 'analysis-rules', label: t('addRule'), icon: 'analysis-rules', onSelect: () => addFromMenu(selectedLib, 'analysis-rules') },
               { key: 'sql-templates', label: t('addExample'), icon: 'sql-templates', onSelect: () => addFromMenu(selectedLib, 'sql-templates') },
               { key: 'document', label: t('addDocument'), icon: 'documents', onSelect: () => addFromMenu(selectedLib, 'documents') },
               ] : []),
               { key: 'connection-add', label: t('connAdd'), icon: 'database', onSelect: () => openNewConnection(false) },
             ] }),
             h('div', { className: 'sl-action-group' },
               h(MoreMenu, { t, items: [
                 { key: 'connections', label: t('connButton'), icon: 'database', onSelect: openConnectionManager },
                 ...(selectedLib ? [
                 { key: 'relationships', label: t('allRelationships'), icon: 'relationships', onSelect: () => openKnowledge(selectedLib, 'relationships') },
                 { key: 'navigation-sep', separator: true },
                 { key: 'rename', label: t('renameLibrary'), icon: 'pencil', onSelect: () => setModal({ type: 'library', mode: 'rename', initial: selectedLib }) },
                { key: 'md', label: t('menuExportMd'), icon: 'markdown', onSelect: () => exportMarkdown(selectedLib) },
                { key: 'json', label: t('menuExportJson'), icon: 'json', onSelect: () => exportJson(selectedLib) },
                { key: 'id', label: t('menuCopyId'), icon: 'copy', onSelect: () => copyId(selectedLib) },
                { key: 'sep', separator: true },
                { key: 'delete', label: t('menuDelete'), icon: 'trash', danger: true, onSelect: () => setModal({ type: 'confirm', title: t('deleteLibraryConfirmTitle'), message: t('deleteLibraryConfirmBody', { name: selectedLib.name, count: selectedLib.tables.length }), confirmLabel: t('delete'), action: () => deleteLibrary(selectedLib) }) },
                 ] : []),
               ] }))))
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
           onClick: () => openNestedTable(lib, table),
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
             h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: openNewTable }, h(Icon, { name: 'plus', size: 14 }), t('addTable')))
          : h('div', { className: 'sl-table-scroll', role: 'region', tabIndex: 0, 'aria-label': t('tables') },
            h('div', { className: 'sl-table sl-overview-table' },
              h('div', { className: 'sl-table-head', 'aria-hidden': 'true' },
                ['colName', 'colTableName', 'colDbName', 'colDescription', 'colTags'].map(key => h('span', { key }, t(key)))),
              rows))
        return h('section', { className: 'sl-section' },
          h('div', { className: 'sl-section-head' },
            h('button', {
              type: 'button', ref: tablesHeadingRef, className: 'sl-section-toggle', 'aria-expanded': !collapsed.tables,
              onClick: () => setCollapsed(prev => ({ ...prev, tables: !prev.tables })),
            },
            h('span', { className: 'sl-chevron' }, h(Icon, { name: collapsed.tables ? 'chevronRight' : 'chevronDown', size: 15 })),
            h('span', null, t('tables')),
            h('span', { className: 'sl-section-count' }, lib.tables.length)),
            lib.tables.length > 0 || collapsed.tables ? h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: openNewTable }, h(Icon, { name: 'plus', size: 14 }), t('addTable')) : null),
          !collapsed.tables ? tableBody : null)
      }

      const renderAssets = (lib, section, table) => h(section === 'metrics' ? MetricCatalog : RelationshipList, {
        key: section, t, library: lib, contextTable: table, onNewTable: openNewTable,
        onAll: () => openKnowledge(lib, 'relationships', table?.id),
        onTable: target => {
          if (target.id === table?.id) setTableSection('fields')
          else {
            openNestedTable(lib, target, table ? { table } : section)
            if (!table && section === 'relationships') setRelationshipOrigin(relationshipOrigin)
          }
        },
         onAdd: () => editKnowledge(lib, section, undefined, table),
         onPreview: item => setModal({ type: 'knowledge-preview', section, initial: item, library: lib }),
        onEdit: item => editKnowledge(lib, section, item, table),
        onDelete: item => deleteKnowledge(lib, section, item),
      })
      const renderTableDetail = (lib, table) => {
        const displayFields = table.fields
        const score = table.qualityScore.toFixed(1)
        const meta = (label, value, { wide = false, code = false } = {}) => h('div', { key: label, className: 'sl-meta-item' + (wide ? ' sl-meta-item--wide' : '') },
          h('dt', null, t(label)), h('dd', { className: value ? code ? 'sl-meta-code' : undefined : 'sl-meta-empty' }, value || '—'))
        return h('div', null,
         h('div', { className: 'sl-table-overview' },
           h('p', { className: 'sl-table-overview-line' },
             table.tableName ? h(React.Fragment, null, h('code', { title: t('colTableName') }, table.tableName), h('span', { 'aria-hidden': true }, '·')) : null,
             h('span', { title: t('tableConnection') }, table.connectionName || table.connectionId || t('tableConnectionNone'))),
           h('details', { className: 'sl-table-details' },
             h('summary', null, t('tableDetails')),
             h('dl', { className: 'sl-detail-meta' },
               table.database ? meta('colDbName', table.database, { code: true }) : null,
               meta('detailQuality', h('span', { title: t('qualityHint', { score }) }, `${score} / 10`)),
               GRAINS.includes(table.timeGranularity) ? meta('tableGrain', t(`grain_${table.timeGranularity}`)) : null,
               COVERAGES.includes(table.tableScope) ? meta('tableCoverage', t(`coverage_${table.tableScope}`)) : null,
               table.tags.length ? meta('colTags', table.tags.join(', ')) : null,
               TABLE_NOTES.filter(key => table[key]).map(key => meta(key, table[key], { wide: ['defaultFilter', 'usageNotes'].includes(key), code: ['defaultFilter', 'partitionField', 'timeField', 'uniqueKey'].includes(key) })),
               table.description ? meta('colDescription', table.description, { wide: true }) : null))),
        h('nav', { className: 'sl-table-nav', 'aria-label': table.name },
          [['fields', 'fieldsTitle'], ['relationships', 'relationships'], ['metrics', 'relatedMetrics']].map(([section, label]) =>
            h('button', { key: section, type: 'button', 'aria-current': section === tableSection ? 'page' : undefined, onClick: () => setTableSection(section) },
              t(label), h('span', { className: 'sl-section-count' }, section === 'fields' ? displayFields.length : tableAssets(lib, section, table).length))),
          tableSection === 'fields' && columnPath ? h('div', { className: 'sl-detail-actions' },
                 columnPath ? h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', disabled: Boolean(columnSync?.busy), title: t(isMetadataOnly(table.connectionKind) ? 'syncMetadataHint' : 'syncColumnsHint'), onClick: syncColumns }, h(Icon, { name: 'refresh', size: 14 }), t(updatingColumns ? 'syncingColumns' : 'syncColumns')) : null,
              ) : null),
        tableSection !== 'fields' ? renderAssets(lib, tableSection, table) : h('section', { className: 'sl-section', style: { marginBottom: 0 } },
          columnSync?.source === columnSource && columnSync.error ? h('p', { className: 'sl-form-error', role: 'alert' }, t('syncColumnsFailed', { message: columnError(columnSync.error) })) : null,
          displayFields.length === 0
            ? h('div', { className: 'sl-empty-inline' },
              h('span', { className: 'sl-empty-inline-icon' }, h(Icon, { name: 'spark', size: 20 })),
              h('h3', null, t('noFieldsTitle')),
              h('p', null, t(columnPath ? 'syncEmptyHint' : 'offlineFields')))
             : h('div', { className: 'sl-table-scroll', role: 'region', tabIndex: 0, 'aria-label': t('fieldsTitle') },
              h('div', { className: 'sl-table sl-field-table', role: 'table', 'aria-label': t('fieldsTitle') },
                h('div', { className: 'sl-table-head', role: 'row' },
                   ['fieldPosition', 'colFieldName', 'colFieldType', 'fieldAiName', 'colFieldExample', 'fieldEnumMap', 'fieldRemark', 'colActions'].map(key => h('span', { key, role: 'columnheader', className: key === 'fieldPosition' ? 'sl-field-position' : undefined }, t(key)))),
                 displayFields.map((field, index) => h('div', { key: field.id, className: 'sl-table-row', role: 'row' },
                   h('span', { role: 'cell', className: 'sl-field-position' }, index + 1),
                   h('span', { role: 'cell', style: { minWidth: 0 } }, h('button', { type: 'button', className: 'sl-field-name', onClick: () => openEditField(field) }, field.name)),
                    h('span', { className: 'sl-field-type' + (field.type ? '' : ' sl-empty-val'), role: 'cell' }, field.type || '—',
                      ['semanticType', 'unit'].map(key => field[key] ? h('small', { className: 'sl-field-alias', key }, t(key), t('separator'), field[key]) : null)),
                   h('span', { role: 'cell', className: 'sl-field-annotation' },
                     h('button', { type: 'button', className: 'sl-field-name sl-ai-field-button', 'data-empty': !field.aiName, onClick: () => openEditAiField(field), 'aria-label': t('editAiField', { name: field.name }) + (field.aiName ? ': ' + field.aiName : '') }, field.aiName || t('addAiFieldLabel')),
                     field.alias ? h('small', { className: 'sl-field-alias' }, t('colFieldAlias') + t('separator') + field.alias) : null),
                   h('span', { role: 'cell', className: 'sl-field-annotation' }, field.example || '—'),
                   h('div', { role: 'cell', className: 'sl-field-annotation' },
                     field.enumMap ? h('div', null, field.enumMap) : null,
                     h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: () => openEditEnumField(field), 'aria-label': t('editFieldEnums', { name: field.name }) }, t(field.enumMap ? 'edit' : 'enterFieldEnums'))),
                   h('span', { role: 'cell', className: 'sl-field-annotation' }, field.description || '—'),
                  h('span', { role: 'cell', className: 'sl-row-actions' },
                    h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('editFieldAria', { name: field.name }), title: t('editField'), onClick: () => openEditField(field) }, h(Icon, { name: 'pencil', size: 14 })),
                    h('button', {
                      type: 'button', className: 'sl-icon-btn sl-icon-btn--danger', 'aria-label': t('deleteFieldAria', { name: field.name }), title: t('deleteFieldAria', { name: field.name }),
                      onClick: () => setModal({ type: 'confirm', title: t('deleteFieldConfirmTitle'), message: t('deleteFieldConfirmBody', { name: field.name }), confirmLabel: t('delete'), action: () => deleteField(lib.id, table.id, field.id, field.name) }),
                    }, h(Icon, { name: 'trash', size: 14 })))))))))
      }

      const renderConnections = () => h(Modal, { title: t('connectionsTitle'), onClose: () => setModal(null), t, wide: true },
        h('div', { className: 'sl-conn-manager-head' },
          h('p', null, t('connManagerHint')),
          h('div', { className: 'sl-conn-detail-actions' },
            h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', disabled: !libraries.length, onClick: () => openFileImport(true) }, h(Icon, { name: 'documents', size: 14 }), t('fileImport')),
            h('button', { type: 'button', className: 'sl-btn sl-btn--primary sl-btn--small', onClick: () => openNewConnection(true) }, h(Icon, { name: 'plus', size: 14 }), t('connAdd'))),
          !libraries.length ? h('p', null, t('fileImportNoLibrary')) : null),
        h('div', { className: 'sl-conn-list' },
          connections.map((conn) => {
            const linked = linkedTablesFor(conn.id)
            const status = conn.lastTestStatus || 'idle'
            const testing = testingConnectionId === conn.id
            return h('div', { key: conn.id, id: 'sl-connection-' + conn.id, className: 'sl-conn-card' },
              h('div', { className: 'sl-conn-card-head' },
                h('div', { style: { minWidth: 0 } },
                  h('div', { className: 'sl-conn-card-name' }, h(Icon, { name: conn.sourceFile ? 'documents' : 'database', size: 17 }), h('span', { title: conn.name }, conn.name),
                     h('span', { className: 'sl-pill' }, conn.sourceFile ? t('fileImportSnapshot') : connectionTypeName(conn, t)),
                     h('span', { className: 'sl-status sl-status--' + status }, h('span', { className: 'sl-status-dot', 'aria-hidden': 'true' }), statusLabel(conn)),
                     !conn.sourceFile ? h('span', { className: 'sl-pill' }, t(CLOUD_IDENTITY_KINDS.includes(conn.kind) ? 'cloudIdentityLabel' : conn.hasPassword ? 'connPasswordSavedShort' : 'connPasswordNone')) : null),
                   h('p', { className: 'sl-conn-card-meta' }, connectionWhere(conn) + (conn.kind !== 'sqlite' && conn.user ? ' · ' + conn.user : '') + (conn.description ? ' · ' + conn.description : '')),
                  conn.lastTestedAt ? h('p', { className: 'sl-conn-card-meta' }, t('connTestedAt', { time: formatTime(conn.lastTestedAt, t) })) : null),
                h('div', { className: 'sl-conn-card-actions' },
                  h('button', { type: 'button', className: 'sl-btn sl-btn--secondary sl-btn--small', onClick: () => testConnection(conn), disabled: Boolean(testingConnectionId) },
                    testing ? h('span', { className: 'sl-conn-testing' }, h('span', { className: 'sl-spin' }, h(Icon, { name: 'refresh', size: 13 })), t('connTesting')) : h(React.Fragment, null, h(Icon, { name: 'play', size: 12 }), t('connTest'))),
                  !conn.sourceFile ? h('button', { type: 'button', className: 'sl-icon-btn', 'aria-label': t('editConnectionTitle') + t('separator') + conn.name, title: t('editConnectionTitle'), onClick: () => openEditConnection(conn) }, h(Icon, { name: 'pencil', size: 15 })) : null,
                   h('button', { type: 'button', className: 'sl-icon-btn', disabled: Boolean(conn.sourceFile && linked.length), 'aria-label': t('deleteConnectionConfirmTitle') + t('separator') + conn.name, title: t(conn.sourceFile && linked.length ? 'fileImportUnlinkFirst' : 'deleteConnectionConfirmTitle'), onClick: () => setModal({ type: 'confirm', title: t('deleteConnectionConfirmTitle'), message: t(conn.sourceFile ? 'deleteFileImportConfirmBody' : 'deleteConnectionConfirmBody', { name: conn.name }), confirmLabel: t('deleteConnectionButton'), action: () => deleteConnection(conn), backToConnections: true }) }, h(Icon, { name: 'trash', size: 15 })))),
               CLOUD_IDENTITY_KINDS.includes(conn.kind) ? h('p', { className: 'sl-hint' }, t(conn.kind === 'athena' ? 'athenaTestNote' : 'bigqueryTestNote')) : null,
               status === 'error' && (conn.sourceFile || conn.lastTestMessage) ? h('p', { className: 'sl-conn-error', role: 'alert' }, h('strong', null, t('connLastMessage') + t('separator')), conn.sourceFile ? t('fileImportTestFailed') : conn.lastTestMessage) : null,
               linked.length > 0 ? h('div', { className: 'sl-conn-linked' },
                 h('h3', null, t('connLinkedTables'), h('span', { className: 'sl-section-count' }, ' (' + linked.length + ')')),
                 conn.sourceFile ? h('p', { className: 'sl-hint' }, t('fileImportUnlinkFirst')) : null,
                linked.map(({ lib, table }) => h('button', { key: lib.id + ':' + table.id, type: 'button', className: 'sl-linked-table', onClick: () => openTableFromConnection(lib.id, table.id) },
                  h(Icon, { name: 'table', size: 13 }), lib.name, h('em', null, '/'), table.name))) : null)
          })))

      const dialog = modal ? h(Portal, { key: modal.type + ':' + (modal.mode || '') + ':' + ((modal.initial && modal.initial.id) || '') },
         modal.type === 'knowledge-preview' ? h(KnowledgePreview, { t, section: modal.section, item: modal.initial, library: modal.library, onClose: () => setModal(null) }) : null,
        modal.type === 'knowledge' ? h(ASSET_SECTIONS.includes(modal.section) ? AssetDialog : KnowledgeDialog, {
           t, section: modal.section, initial: modal.initial, tables: modal.library.tables, contextTable: modal.contextTable, onClose: () => setModal(null),
          onSubmit: values => writeKnowledge(modal.library, modal.section, modal.initial, modal.initial ? 'PATCH' : 'POST', values),
        }) : null,
        modal.type === 'move' ? h(MoveTableDialog, {
          t, table: modal.initial, libraries: libraries.filter(lib => lib.id !== modal.library.id && lib.scope === 'user'), onClose: () => setModal(null),
          onSubmit: async values => {
            const moved = await api(knowledgePath(modal.library, 'tables', modal.initial) + '/move', { method: 'POST', body: values })
            const refreshed = await refreshAfterWrite()
            if (refreshed) { setQuery(''); openNestedTable({ id: moved.targetLibraryId }, moved.table) }
            setModal(null)
            finishWrite(refreshed, moved.copied ? 'copiedTable' : 'movedTable', { name: moved.targetLibraryName })
          },
        }) : null,
        modal.type === 'library' ? h(LibraryDialog, {
          t, mode: modal.mode, initial: modal.initial || null, onClose: () => setModal(null),
          onSubmit: async (values) => {
            if (modal.mode === 'create') await createLibrary(values)
            else await updateLibrary(modal.initial.id, values)
          },
        }) : null,
         modal.type === 'table' ? h(TableDialog, {
           t, mode: modal.mode, initial: modal.initial || null, connections, onCreateConnection: createConnectionForTable, onClose: () => setModal(null),
          onSubmit: async (values) => {
            if (!selectedLib) throw new Error(t('errorGeneric'))
            if (modal.mode === 'create') await createTable(selectedLib.id, values)
            else await updateTable(selectedLib.id, modal.initial.id, values)
          },
        }) : null,
        modal.type === 'field' ? h(FieldDialog, {
          t, mode: modal.mode, initial: modal.initial, onClose: () => setModal(null),
          onSubmit: async (values) => {
            if (!selectedLib || !selectedTable) throw new Error(t('errorGeneric'))
            await updateField(selectedLib.id, selectedTable.id, modal.initial.id, values)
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
        modal.type === 'file-import' ? h(FileImportDialog, {
          t, libraries, initialLibraryId: modal.libraryId, chooseLibrary: modal.backToConnections,
          onSubmit: importFile, onClose: () => setModal(modal.backToConnections ? { type: 'connections' } : null),
        }) : null,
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
          h('p', { role: 'alert' }, messageFor(loadError, t)),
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
          h(EmptyArt, { search: true }),
          h('h2', null, t('noSearchTitle')),
          h('p', null, t('noSearchBody')),
          h('button', { type: 'button', className: 'sl-btn sl-btn--secondary', onClick: () => setQuery('') }, t('clearSearchAction')))
      } else if (knowledgeSection && !ASSET_SECTIONS.includes(knowledgeSection)) {
        body = h(KnowledgePage, {
          key: selectedLib.id + ':' + knowledgeSection, t, library: selectedLib, section: knowledgeSection,
          onBack: () => setKnowledgeSection(null),
          onAdd: () => editKnowledge(selectedLib, knowledgeSection),
          onEdit: item => editKnowledge(selectedLib, knowledgeSection, item),
           onPreview: item => setModal({ type: 'knowledge-preview', section: knowledgeSection, initial: item, library: selectedLib }),
          onDelete: item => deleteKnowledge(selectedLib, knowledgeSection, item),
          onUse: async item => {
            if (knowledgeSection === 'recommended-questions') {
              const copied = await copyText(item.prompt)
              showToast(t(copied ? 'knowledgeCopied' : 'knowledgeCopyFailed'), copied ? 'success' : 'error')
            }
          },
        })
      } else if (selectedTable) {
        body = h('div', { key: selectedLib.id + ':' + selectedTable.id, className: 'sl-content' }, renderTableDetail(selectedLib, selectedTable))
      } else if (knowledgeSection) {
        body = h('div', { key: selectedLib.id + ':' + knowledgeSection, className: 'sl-content' },
          h('button', { className: 'sl-back', type: 'button', ref: assetNavRef, onClick: () => leaveAssets(selectedLib) }, h(Icon, { name: 'arrowLeft', size: 14 }),
            (knowledgeSection === 'relationships' && selectedLib.tables.find(table => table.id === relationshipOrigin)?.name) || selectedLib.name),
           renderAssets(selectedLib, knowledgeSection))
      } else {
        body = h('div', { key: selectedLib.id, className: 'sl-content' }, renderDescription(selectedLib), renderTableList(selectedLib))
      }

      return h('div', { className: 'sl-page', lang: t('languageTag'), 'data-semantic-layer-root': '' },
        h('style', null, CSS),
        h('div', { className: 'sl-layout' }, renderSidebar(), h('main', { className: 'sl-main' }, renderTopbar(), body)),
        toast ? h('div', { className: 'sl-toast', 'data-kind': toast.kind, role: 'status', 'aria-live': 'polite' }, toast.message) : null,
        dialog)
    }

    function MoreMenu({ t, items, triggerLabel }) {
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
       return h('div', { className: 'sl-menu-wrap' + (triggerLabel ? ' sl-menu-wrap--leading' : ''), ref: wrapRef, onKeyDown,
         onBlur: event => { if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false) },
       },
         h('button', {
           ref: triggerRef, type: 'button', className: triggerLabel ? 'sl-btn sl-btn--primary sl-btn--small' : 'sl-icon-btn', 'aria-label': triggerLabel || t('moreActions'), title: triggerLabel || t('moreActions'),
          'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen(v => !v),
          onKeyDown: e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true) } },
         }, h(Icon, { name: triggerLabel ? 'plus' : 'more', size: triggerLabel ? 15 : 17 }), triggerLabel, triggerLabel ? h(Icon, { name: 'chevronDown', size: 12 }) : null),
        open ? h('div', { className: 'sl-menu', role: 'menu', ref: menuRef, 'aria-label': triggerLabel || t('moreActions') },
          items.map(item => item.separator
            ? h('div', { key: item.key, className: 'sl-menu-sep', role: 'separator' })
            : h('button', {
               key: item.key, type: 'button', role: 'menuitem', tabIndex: -1, className: 'sl-menu-item' + (item.danger ? ' sl-menu-item--danger' : ''),
              onClick: () => { setOpen(false); if (triggerRef.current) triggerRef.current.focus(); item.onSelect() },
            }, item.icon ? h(Icon, { name: item.icon, size: 15 }) : null, item.label))) : null)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'semantic-layer: dictionaries')
        updates.registerHome(ctx)
        ctx.effect(updates.startUpdates, 'semantic-layer: updates')
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: 'dsh-semantic-layer', locale: NS,
        }, () => h(updates.Preferences, { t: {
          lang: updates.updateLocale(ctx.locale.getSnapshot?.()?.active ?? ctx.locale.getLocale?.()?.active),
        } })))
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
