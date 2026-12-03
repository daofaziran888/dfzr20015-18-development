# 田间巡检记录助手

农技员在田间进行作物长势巡检、病虫害调查和农事记录，支持离线拍摄、GPS定位标记和恢复草稿，返回工作站后同步上传巡检成果。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 地块档案 | `plot` | 地块 | 地块编号、种植作物、播种日期 |
| 田间巡检 | `inspection` | 巡检记录 | 巡检日期、作物阶段、长势评分 |
| 病虫害记录 | `pest` | 虫害记录 | 发现日期、病虫种类、发生程度 |
| 植保措施 | `treatment` | 防治记录 | 药剂名称、施药用量、施用日期 |
| 施肥管理 | `fertilizer` | 施肥记录 | 肥料名称、施肥方式、用量公斤 |
| 灌溉记录 | `irrigation` | 浇灌记录 | 灌溉方式、水量立方、灌溉日期 |
| 生长监测 | `growth` | 监测数据 | 株高厘米、叶片数量、果穗状态 |
| 播种记录 | `sowing` | 播种档案 | 种子品种、播种方式、播种密度 |
| 土壤检测 | `soil` | 检测报告 | 取样地点、pH值、有机质 |
| 收割测产 | `harvest` | 测产记录 | 地块编号、理论亩产、实际亩产 |
| 样方接收 | `/quadrat`（独立页面 + 收割测产/地块档案内嵌面板） | 样方接收回执 | 样方编号、茬、小队、面积（原值+原单位）、重量（原值+原单位）、来源手机、当前地块、旧编号、状态 |
| 离线草稿 | `draft` | 草稿箱 | 草稿类型、创建时间、最后编辑 |
| 同步队列 | `sync_queue` | 待同步 | 记录类型、数据大小、创建时间 |
| 设备管理 | `equipment` | 设备档案 | 设备名称、设备型号、购置日期 |
| 任务派发 | `task_assign` | 巡检任务 | 任务内容、执行人员、截止日期 |
| GPS标点 | `marker` | 坐标标记 | 经度坐标、纬度坐标、标记描述 |
| 影像相册 | `photo_album` | 照片记录 | 拍摄时间、拍摄地点、影像描述 |
| 总结报告 | `report` | 巡检报告 | 报告周期、覆盖地块、问题汇总 |
| 离线缓存 | `offline_cache` | 缓存数据 | 数据模块、缓存时间、数据大小 |

## 收割测产 · 跨小队样方接收

收割测产支持接收**另一支小队手机发来的同批样方称重文件**，入口有三处：左侧导航「样方接收」（`/quadrat`）、「收割测产」页顶部的接收控制台、「地块档案」页顶部的关联核对面板。核心实现：

- `frontend/src/domain/quadrat-receipt.ts`：文件解析、地块核验、回执/核认/入账/编号更正的纯领域服务（存储与地块目录可注入）。
- `frontend/src/api/quadrat-service.ts`：对接 localStorage 与 `plot` 地块档案的单例装配。
- `frontend/src/components/QuadratReceiptConsole.vue`、`PlotQuadratLinkPanel.vue`：接收台与地块关联核对界面。

**文件格式**：CSV（首行表头，支持 BOM、引号转义）或 JSON 对象数组。表头兼容中文/英文别名，例如 `样方编号,地块编号（或登记编号）,茬（茬口/季节）,小队（队伍/班组）,面积,面积单位,重量,重量单位,来源手机（设备）`；单位可放在独立列、表头括号（`面积（亩）`）或数值后缀（`0.15亩`）。

**业务规则**：

1. 面积与重量的**原始数值和原始单位原样保留**（平方米/亩/公顷/千克/克/斤等不做换算）；缺面积或资料不可识别的样方进入「待查」，不能核认/入账。
2. 接收文件并逐行核验地块后生成**样方接收回执**（`QR-日期-序号`）；核验不到地块的样方为「地块不明」，进入地块档案的「尚需人工确认的样方来源」，只能人工显式绑定。
3. 接收人对有效样方点「样方核认」（可重复操作，状态持久化）；核认后可「入账」并生成**入账回执**（`RZ-日期-序号`）。
4. 唯一性：同一 `茬 + 小队 + 样方编号` 的记录重传只合并到同一条样方，**最多入账一次**；旧文件重投会追加新的接收回执，但不重复建样方、不重复入账。
5. 管理员提交地块编号更正（旧编号 → 新编号）后写回地块档案，并保留旧编号别名；旧文件重投时按编号字符串重新核验到当前地块并展示旧号。编号更正**不会**按来源手机/小队把「地块不明」的旧文件误绑到其他地块。
6. 接收台账持久化在 localStorage 键 `field-patrol:quadrat-reception:v1`，地块更正写回统一数据键 `field-patrol:entries`；关闭应用再打开后，已确认归属/已核认/已入账与待查、地块不明等未办成状态仍可区分。

验收剧本的自动化覆盖见 `src/__tests__/quadrat-receipt.test.ts`（含 localStorage 新实例模拟重开、防误绑、单位保留）、`quadrat-console.test.ts`（组件交互与文件选择）和 `harvest-quadrat-integration.test.ts`（挂载真实 WorkbenchView 的端到端接线）。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `field-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。
