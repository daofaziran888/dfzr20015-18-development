/**
 * 收割测产 · 跨小队样方称重文件接收领域服务
 *
 * 业务主线（对应需求场景）：
 * 1. 接收另一支小队手机发来的同批样方称重文件（CSV / JSON）；
 * 2. 逐行核验地块（当前地块编号 / 登记编号 / 编号更正留下的旧编号别名）；
 * 3. 生成「样方接收回执」，面积与重量的原始数值、原始单位原样保留；
 * 4. 缺面积（或资料不可识别）的样方进入「待查」；地块无法核验的进入「地块不明」，
 *    只能由人工显式确认归属，编号更正绝不会按来源手机/队伍把它们误绑到别的地块；
 * 5. 接收人对有效样方做「样方核认」（可重复操作，状态持久化）；
 * 6. 核认后办理「入账」并生成入账回执：同一 (茬, 队, 样方编号) 最多入账一次，
 *    旧文件重投只会合并到同一条样方记录并追加接收回执，不会重复入账；
 * 7. 管理员提交地块编号更正后，旧编号作为别名长期可查；关闭应用再打开，
 *    已确认归属 / 已核认 / 已入账与尚未办成的接收仍可区分。
 *
 * 该模块不直接依赖浏览器或 localStorage：存储（KvStore）与地块目录（PlotDirectory）
 * 由工厂注入，便于在测试中用内存实现模拟「关闭应用再打开」。
 */

export const QUADRAT_STORAGE_KEY = 'field-patrol:quadrat-reception:v1'

/** 样方在接收流程中的状态。文案与业务口径保持一致，UI 直接展示。 */
export type QuadratStatus =
  | '待核认' // 资料齐全、地块已核验，等待接收人样方核认
  | '待查' // 缺面积等关键资料，进入待查
  | '地块不明' // 文件里的地块编号无法在地块档案 / 旧编号别名中核验
  | '已核认' // 接收人已点样方核认，尚未办理入账回执
  | '已入账' // 已生成入账回执（同一茬同队同样方号仅一次）

export const QUADRAT_STATUS_ORDER: QuadratStatus[] = ['待核认', '待查', '地块不明', '已核认', '已入账']

/** 带原始单位的测量值：raw/unit 永远保留文件原样，value 仅用于校验与统计，不做单位换算。 */
export interface Measure {
  /** 文件中该测量单元格的原始文本（如 "6.67"、"12.34千克"、"0.15 亩"） */
  raw: string
  /** 从原始文本解析出的数值；无法解析时为 null */
  value: number | null
  /** 原始单位（单位列原文或单元格后缀，如 "平方米"、"千克"、"克"、"亩"、"m²"）；没有单位时为 "" */
  unit: string
}

export type PlotMatchKind = 'current' | 'alias' | 'manual' | 'none'

export interface QuadratEvent {
  at: string
  action: string
  detail?: string
}

/** 一条规范化后的样方记录，业务唯一键为 season + team + quadratCode。 */
export interface QuadratRecord {
  /** 业务唯一键：`${茬}||${队}||${样方编号}` */
  key: string
  quadratCode: string
  season: string
  team: string
  /** 面积（原始数值 + 原始单位，必须保留） */
  area: Measure
  /** 重量（原始数值 + 原始单位，必须保留） */
  weight: Measure
  /** 文件中携带的地块引用原文（旧文件里可能是更正前的登记编号） */
  plotRef: string
  /** 核验到的地块档案行 id；地块不明时为 null */
  plotId: number | null
  /** 当前地块编号（地块档案「地块编号」字段） */
  plotCode: string | null
  /** 当前登记编号（地块档案「登记编号」字段，可能已被更正） */
  plotNumber: string | null
  /** 通过旧编号别名命中时的旧编号 */
  matchedOldNumber: string | null
  plotMatch: PlotMatchKind
  /** 来源手机 / 设备标识 */
  sourceDeviceId: string | null
  /** 最近一次投递的文件名 */
  sourceFileName: string | null
  /** 投递过该样方的文件 id 列表（含重投的旧文件） */
  fileIds: string[]
  /** 对应的样方接收回执号列表（每次文件接收生成一张） */
  receiptNos: string[]
  status: QuadratStatus
  /** 待查 / 异常原因（如「缺少面积」） */
  issues: string[]
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  postedAt: string | null
  /** 入账回执号；存在即表示已入账且不可重复 */
  postingNo: string | null
  createdAt: string
  updatedAt: string
  events: QuadratEvent[]
}

/** 一次文件接收的原始文件台账。 */
export interface QuadratFileRecord {
  id: string
  fileName: string
  contentHash: string
  sourceDeviceId: string | null
  season: string
  team: string
  receivedAt: string
  rowCount: number
  warnings: string[]
}

/** 样方接收回执（每接收一个文件生成一张，重投也生成新回执但合并不重复样方）。 */
export interface QuadratReceipt {
  receiptNo: string
  fileId: string
  fileName: string
  contentHash: string
  sourceDeviceId: string | null
  season: string
  team: string
  receivedAt: string
  /** 本回执覆盖的样方业务键 */
  itemKeys: string[]
  /** 每个样方在本回执中的投递情况 */
  delivered: Array<{
    key: string
    quadratCode: string
    /** 是否为首次创建的样方记录；false 表示重投合并到已有记录 */
    isNew: boolean
    status: QuadratStatus
    plotResolved: boolean
  }>
  counts: Record<QuadratStatus, number>
  message: string
}

/** 入账回执 / 入账台账条目，按样方业务键唯一。 */
export interface QuadratPosting {
  postingNo: string
  key: string
  quadratCode: string
  season: string
  team: string
  plotId: number | null
  plotCode: string | null
  plotNumber: string | null
  /** 入账时核对到的旧编号（若经别名命中） */
  oldNumber: string | null
  /** 面积原始展示（保留原单位） */
  areaText: string
  /** 重量原始展示（保留原单位） */
  weightText: string
  /** 来源样方接收回执号（取最近一张） */
  receiptNo: string
  postedAt: string
  postedBy: string
}

/** 管理员提交的地块编号更正记录（旧编号 → 新编号别名）。 */
export interface PlotNumberChange {
  id: string
  plotId: number
  plotCode: string
  field: '登记编号' | '地块编号'
  oldNumber: string
  newNumber: string
  operator: string
  reason: string
  changedAt: string
}

export interface QuadratReceptionState {
  version: 1
  files: QuadratFileRecord[]
  receipts: QuadratReceipt[]
  records: QuadratRecord[]
  postings: QuadratPosting[]
  numberChanges: PlotNumberChange[]
  seq: { file: number; receipt: number; posting: number; change: number }
}

/** 键值存储抽象：浏览器用 localStorage，测试可用内存实现。 */
export interface KvStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

/** 地块档案只读 + 编号更正落盘的目录抽象。 */
export interface PlotInfo {
  id: number
  地块编号: string
  登记编号: string
  status?: string
}

export interface PlotDirectory {
  listPlots(): PlotInfo[]
  /** 把编号更正写回地块档案（默认实现对接 localStorage 数据层）。 */
  applyCorrection(input: {
    plotId: number
    field: '登记编号' | '地块编号'
    oldNumber: string
    newNumber: string
    at: string
  }): PlotInfo
}

export interface ServiceDeps {
  kv: KvStore
  plots: PlotDirectory
  now?: () => string
}

export interface ActionOutcome {
  ok: boolean
  message: string
}

export interface ReceiveFileInput {
  fileName: string
  content: string
  /** 来源手机 / 设备标识；文件行内有「来源手机」列时以行为准 */
  sourceDeviceId?: string
  /** 缺省茬；文件行内有「茬」列时以行为准 */
  season?: string
  /** 缺省小队；文件行内有「小队」列时以行为准 */
  team?: string
  operator?: string
}

export interface ReceiveFileResult extends ActionOutcome {
  receipt: QuadratReceipt | null
  records: QuadratRecord[]
  newKeys: string[]
  reusedKeys: string[]
  pendingCheckKeys: string[]
  plotUnknownKeys: string[]
}

export interface PostQuadratResult extends ActionOutcome {
  posting: QuadratPosting | null
  duplicated: boolean
}

export interface CorrectNumberInput {
  plotId?: number
  plotCode?: string
  field?: '登记编号' | '地块编号'
  /** 旧编号；省略时取地块档案当前值（即更正前编号） */
  oldNumber?: string
  newNumber: string
  operator?: string
  reason?: string
}

export interface PlotAssociation {
  plot: PlotInfo
  /** 该地块全部编号更正别名（旧号 → 新号），按时间正序 */
  numberChanges: PlotNumberChange[]
  /** 已归属到当前地块的样方记录 */
  records: QuadratRecord[]
  /** 经旧编号别名核对到的样方（record.plotRef 命中旧号） */
  viaOldNumber: QuadratRecord[]
}

export interface EnrichedBinding {
  plot: PlotInfo | null
  oldNumber: string | null
  match: PlotMatchKind
  label: string
}

/* ------------------------------------------------------------------ */
/* 文件解析                                                            */
/* ------------------------------------------------------------------ */

type SemanticField =
  | 'quadratCode'
  | 'plotRef'
  | 'season'
  | 'team'
  | 'area'
  | 'areaUnit'
  | 'weight'
  | 'weightUnit'
  | 'device'
  | 'weighedAt'

const HEADER_ALIASES: Record<SemanticField, string[]> = {
  quadratCode: ['样方编号', '样方号', '样方编码', '样方序号', '样方', 'quadratid', 'quadratcode', 'quadratno', 'quadrat', '编号', 'sampleid'],
  plotRef: ['地块编号', '登记编号', '地块登记编号', '地块编码', '地块号', '地块', 'plotcode', 'plotno', 'plotid', 'plot', 'plotnumber'],
  season: ['茬口', '茬次', '作物茬口', '茬', '季茬', '季节', '种植茬口', 'season', 'cropseason', 'stubble'],
  team: ['所属小队', '小队', '所属队', '队伍', '班组', '队', 'team', 'crew', 'squad'],
  area: ['样方面积', '面积数值', '面积', 'area', 'areavalue', 'plotsize'],
  areaUnit: ['面积单位', '面积计量单位', '面积单位名称', 'areaunit', 'area_unit'],
  weight: ['称重重量', '样方重量', '鲜重', '重量', 'weight', 'weightvalue', 'freshweight'],
  weightUnit: ['重量单位', '重量计量单位', '重量单位名称', 'weightunit', 'weight_unit'],
  device: ['来源手机', '来源设备', '手机编号', '手机设备', '设备编号', '设备号', '设备', 'phone', 'deviceid', 'device', 'sourcephone', 'sourcedevice'],
  weighedAt: ['称重时间', '称量时间', '称重日期', '称量日期', '采样时间', '时间', 'weighedat', 'weighedtime', 'weighdate'],
}

function normalizeHeader(text: string): string {
  return text
    .replace(/^﻿/, '')
    .trim()
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s_\-:：/\\.#]/g, '')
}

function headerUnitHint(rawHeader: string): string {
  const match = rawHeader.match(/[（(]([^）)]+)[）)]/)
  return match ? match[1].trim() : ''
}

function matchHeader(header: string): SemanticField | null {
  const normalized = normalizeHeader(header)
  if (!normalized) return null
  for (const field of Object.keys(HEADER_ALIASES) as SemanticField[]) {
    if (HEADER_ALIASES[field].some((alias) => normalizeHeader(alias) === normalized)) {
      return field
    }
  }
  // 启发式：兼容「面积（平方米）」「重量kg」之类的表头写法。
  if (normalized.includes('样方') && normalized.includes('编号')) return 'quadratCode'
  if (normalized.includes('地块') && (normalized.includes('编号') || normalized.includes('登记') || normalized.includes('号'))) return 'plotRef'
  if (normalized.startsWith('面积') || normalized.includes('面积数值')) return 'area'
  if (normalized.includes('面积') && normalized.includes('单位')) return 'areaUnit'
  if (normalized.includes('重量') || normalized.includes('称重') || normalized.includes('鲜重')) return 'weight'
  if (normalized.includes('重量') && normalized.includes('单位')) return 'weightUnit'
  if (normalized.includes('小队') || normalized.includes('班组') || (normalized === '队')) return 'team'
  if (normalized.includes('茬') || normalized.includes('季节')) return 'season'
  if (normalized.includes('手机') || normalized.includes('设备')) return 'device'
  if (normalized.includes('时间') || normalized.includes('日期')) return 'weighedAt'
  return null
}

/** 解析 RFC 风格 CSV（支持引号、转义双引号、逗号、CRLF、BOM）。 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i]
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      inQuotes = true
    } else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (c !== '\r') {
      field += c
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

export interface ParsedQuadratRow {
  rowNo: number
  quadratCode: string
  plotRef: string
  season: string
  team: string
  areaRaw: string
  areaUnitRaw: string
  weightRaw: string
  weightUnitRaw: string
  deviceId: string
  weighedAt: string
}

export interface ParsedQuadratFile {
  format: 'csv' | 'json'
  rows: ParsedQuadratRow[]
  warnings: string[]
}

function pickRecordValue(record: Record<string, unknown>, field: SemanticField): string {
  for (const [key, value] of Object.entries(record)) {
    if (matchHeader(key) === field) {
      if (value === null || value === undefined) return ''
      return String(value).trim()
    }
  }
  return ''
}

function rowsFromObjects(objects: Array<Record<string, unknown>>): ParsedQuadratRow[] {
  return objects.map((obj, index) => {
    return {
      rowNo: index + 1,
      quadratCode: pickRecordValue(obj, 'quadratCode'),
      plotRef: pickRecordValue(obj, 'plotRef'),
      season: pickRecordValue(obj, 'season'),
      team: pickRecordValue(obj, 'team'),
      areaRaw: pickRecordValue(obj, 'area'),
      areaUnitRaw: pickRecordValue(obj, 'areaUnit'),
      weightRaw: pickRecordValue(obj, 'weight'),
      weightUnitRaw: pickRecordValue(obj, 'weightUnit'),
      deviceId: pickRecordValue(obj, 'device'),
      weighedAt: pickRecordValue(obj, 'weighedAt'),
    }
  })
}

/**
 * 解析样方称重文件。支持：
 * - CSV：首行表头，中文/英文别名均可，单位可独立列或写在数值单元格/表头括号里；
 * - JSON：对象数组，或 { rows|data|items: [...] }。
 * 解析只做结构映射，不做任何单位换算，原始文本全部保留。
 */
export function parseQuadratFile(content: string, fileName = ''): ParsedQuadratFile {
  const warnings: string[] = []
  const trimmed = content.trim()
  const looksJson = /\.json$/i.test(fileName) || trimmed.startsWith('{') || trimmed.startsWith('[')
  if (looksJson) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (error) {
      throw new Error(`JSON 文件解析失败：${error instanceof Error ? error.message : '格式错误'}`)
    }
    const list = Array.isArray(parsed)
      ? parsed
      : ((parsed as { rows?: unknown; data?: unknown; items?: unknown })?.rows
        ?? (parsed as { data?: unknown })?.data
        ?? (parsed as { items?: unknown })?.items)
    if (!Array.isArray(list) || list.some((item) => typeof item !== 'object' || item === null)) {
      throw new Error('JSON 文件中没有样方记录数组（需要数组或 rows/data/items 字段）')
    }
    const rows = rowsFromObjects(list as Array<Record<string, unknown>>)
    if (!rows.length) warnings.push('文件中没有数据行')
    return { format: 'json', rows, warnings }
  }

  const table = parseCsv(content)
  if (table.length === 0) {
    return { format: 'csv', rows: [], warnings: ['文件为空'] }
  }
  const headerCells = table[0].map((cell) => cell.trim())
  const columnField: Array<SemanticField | null> = headerCells.map((header) => matchHeader(header))
  const areaHeaderHint = headerCells.map((h) => (matchHeader(h) === 'area' ? headerUnitHint(h) : ''))
  const weightHeaderHint = headerCells.map((h) => (matchHeader(h) === 'weight' ? headerUnitHint(h) : ''))
  const knownColumns = columnField.filter(Boolean).length
  if (knownColumns === 0) {
    warnings.push('未识别到样方表头（需要包含样方编号、面积、重量等列）')
  }

  const rows: ParsedQuadratRow[] = []
  for (let r = 1; r < table.length; r += 1) {
    const cells = table[r]
    const get = (field: SemanticField): string => {
      const idx = columnField.findIndex((f) => f === field)
      return idx >= 0 ? (cells[idx] ?? '').trim() : ''
    }
    const areaIdx = columnField.findIndex((f) => f === 'area')
    const weightIdx = columnField.findIndex((f) => f === 'weight')
    rows.push({
      rowNo: r,
      quadratCode: get('quadratCode'),
      plotRef: get('plotRef'),
      season: get('season'),
      team: get('team'),
      areaRaw: get('area'),
      areaUnitRaw: get('areaUnit') || (areaIdx >= 0 ? areaHeaderHint[areaIdx] ?? '' : ''),
      weightRaw: get('weight'),
      weightUnitRaw: get('weightUnit') || (weightIdx >= 0 ? weightHeaderHint[weightIdx] ?? '' : ''),
      deviceId: get('device'),
      weighedAt: get('weighedAt'),
    })
  }
  if (!rows.length) warnings.push('文件只有表头，没有数据行')
  return { format: 'csv', rows, warnings }
}

const NUMBER_PATTERN = /[-+]?\d+(?:\.\d+)?/

/**
 * 保留原始单位地解析一个测量单元格。
 * 有独立单位列时以单位列为准；否则尝试从单元格尾部拆分单位后缀。
 */
export function parseMeasure(rawCell: string, unitCell = ''): Measure {
  const raw = (rawCell ?? '').trim()
  const explicitUnit = (unitCell ?? '').trim()
  const numberMatch = raw.replace(/,/g, '').match(NUMBER_PATTERN)
  const value = numberMatch ? Number(numberMatch[0]) : null
  if (explicitUnit) {
    return { raw, value: Number.isFinite(value as number) ? value : null, unit: explicitUnit }
  }
  if (raw) {
    const embedded = raw.match(/^\s*[-+]?[\d,]+(?:\.\d+)?\s*(.+?)\s*$/)
    if (embedded && embedded[1] && !/^[-+]?[\d,]+(?:\.\d+)?$/.test(raw)) {
      return { raw, value: Number.isFinite(value as number) ? value : null, unit: embedded[1].trim() }
    }
  }
  return { raw, value: Number.isFinite(value as number) ? value : null, unit: '' }
}

/** 以文件原样展示测量值：原始数值 + 原始单位，不做换算。 */
export function formatMeasure(measure: Measure | undefined | null): string {
  if (!measure) return '—'
  if (!measure.raw) return '缺失'
  return measure.unit ? `${measure.raw} ${measure.unit}` : measure.raw
}

export function quadratKey(season: string, team: string, quadratCode: string): string {
  return `${season.trim()}||${team.trim()}||${quadratCode.trim()}`
}

function hashContent(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `fnv-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

function emptyState(): QuadratReceptionState {
  return {
    version: 1,
    files: [],
    receipts: [],
    records: [],
    postings: [],
    numberChanges: [],
    seq: { file: 0, receipt: 0, posting: 0, change: 0 },
  }
}

function migrateState(raw: unknown): QuadratReceptionState {
  const base = emptyState()
  if (!raw || typeof raw !== 'object') return base
  const parsed = raw as Partial<QuadratReceptionState>
  return {
    version: 1,
    files: Array.isArray(parsed.files) ? parsed.files : [],
    receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
    records: Array.isArray(parsed.records) ? parsed.records : [],
    postings: Array.isArray(parsed.postings) ? parsed.postings : [],
    numberChanges: Array.isArray(parsed.numberChanges) ? parsed.numberChanges : [],
    seq: { ...base.seq, ...(parsed.seq ?? {}) },
  }
}

/** 依据当前地块档案与编号更正别名，解析文件中的地块引用。 */
export function resolvePlotRef(
  ref: string,
  plots: PlotInfo[],
  changes: PlotNumberChange[],
): EnrichedBinding {
  const code = ref.trim()
  if (!code) return { plot: null, oldNumber: null, match: 'none', label: '文件未填地块编号' }
  const current = plots.find((plot) => plot['登记编号'] === code || plot['地块编号'] === code)
  if (current) {
    return { plot: current, oldNumber: null, match: 'current', label: `当前地块 ${current['地块编号']} / ${current['登记编号']}` }
  }
  // 仅按「旧编号字符串」匹配更正别名；绝不按来源手机 / 队伍做关联。
  const change = [...changes].reverse().find((item) => item.oldNumber === code)
  if (change) {
    const plot = plots.find((item) => item.id === change.plotId)
      ?? plots.find((item) => item['地块编号'] === change.plotCode)
      ?? null
    if (plot) {
      return {
        plot,
        oldNumber: code,
        match: 'alias',
        label: `旧编号 ${code} 已更正为 ${plot['登记编号']}（地块 ${plot['地块编号']}）`,
      }
    }
    return { plot: null, oldNumber: code, match: 'none', label: `旧编号 ${code} 的地块档案不存在` }
  }
  return { plot: null, oldNumber: null, match: 'none', label: `地块编号「${code}」无法核验` }
}

/** 为一条持久化样方记录补充当前地块 / 旧编号的核对视图（读取时实时计算，更正后自动反映）。 */
export function enrichRecord(
  record: QuadratRecord,
  state: QuadratReceptionState,
  plots: PlotInfo[],
): EnrichedBinding {
  if (record.plotId !== null) {
    const plot = plots.find((item) => item.id === record.plotId) ?? null
    let oldNumber = record.matchedOldNumber
    if (!oldNumber && record.plotRef) {
      const change = state.numberChanges
        .filter((item) => item.plotId === record.plotId || item.plotCode === record.plotCode)
        .reverse()
        .find((item) => item.oldNumber === record.plotRef)
      if (change) oldNumber = change.oldNumber
    }
    if (plot) {
      const match: PlotMatchKind = record.plotMatch === 'manual' ? 'manual' : oldNumber ? 'alias' : 'current'
      const label = oldNumber
        ? `现地块 ${plot['地块编号']}（现登记编号 ${plot['登记编号']}）· 旧编号 ${oldNumber}`
        : `当前地块 ${plot['地块编号']} / ${plot['登记编号']}`
      return { plot, oldNumber, match, label }
    }
  }
  return resolvePlotRef(record.plotRef, plots, state.numberChanges)
}

export interface QuadratReceptionService {
  /** 订阅台账变更（任意动作落盘后触发）；返回取消订阅函数。 */
  subscribe(listener: () => void): () => void
  /** 从存储重新读取状态（模拟应用重开后的内存重载）。 */
  reload(): QuadratReceptionState
  snapshot(): QuadratReceptionState
  resetAll(): void
  receiveFile(input: ReceiveFileInput): ReceiveFileResult
  acknowledgeQuadrat(key: string, operator?: string): ActionOutcome & { already?: boolean }
  postQuadrat(key: string, operator?: string): PostQuadratResult
  correctPlotNumber(input: CorrectNumberInput): ActionOutcome & { change?: PlotNumberChange }
  assignUnknownPlot(key: string, plotId: number, operator?: string): ActionOutcome
  listRecords(): QuadratRecord[]
  getRecord(key: string): QuadratRecord | undefined
  listReceipts(): QuadratReceipt[]
  listPostings(): QuadratPosting[]
  listNumberChanges(): PlotNumberChange[]
  /** 地块档案关联视图：每个当前地块的现编号、旧编号、归属样方。 */
  plotAssociations(): PlotAssociation[]
  /** 尚需人工确认归属的样方来源（地块不明）。 */
  pendingManualSources(): QuadratRecord[]
  /** 带实时地块/旧编号核对信息的样方视图。 */
  enrichedRecords(): Array<QuadratRecord & { binding: EnrichedBinding }>
}

/**
 * 创建一个样方接收服务实例。每个实例持有自己的状态缓存，但底层 KvStore 共享，
 * 因此新建实例并 reload 即可模拟「关闭应用再打开」后从持久化存储恢复。
 */
export function createQuadratReceptionService(deps: ServiceDeps): QuadratReceptionService {
  const kv = deps.kv
  const plots = deps.plots
  const now = deps.now ?? (() => new Date().toISOString())

  let state: QuadratReceptionState = loadFromStorage()
  const listeners = new Set<() => void>()

  function emitChange(): void {
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        /* 视图监听器异常不影响领域动作 */
      }
    }
  }

  function loadFromStorage(): QuadratReceptionState {
    const raw = kv.getItem(QUADRAT_STORAGE_KEY)
    if (!raw) return emptyState()
    try {
      return migrateState(JSON.parse(raw) as unknown)
    } catch {
      return emptyState()
    }
  }

  function persist(): void {
    kv.setItem(QUADRAT_STORAGE_KEY, JSON.stringify(state))
    emitChange()
  }

  function datePrefix(): string {
    return now().slice(0, 10).replace(/-/g, '') || '00000000'
  }

  function addEvent(record: QuadratRecord, action: string, detail?: string): void {
    record.events.push({ at: now(), action, detail })
    record.updatedAt = now()
  }

  function computeStatus(record: QuadratRecord, hasIssues: boolean, binding: EnrichedBinding): QuadratStatus {
    if (hasIssues) return '待查'
    if (binding.match === 'none' || !binding.plot) return '地块不明'
    if (record.status === '已入账') return '已入账'
    if (record.status === '已核认') return '已核认'
    return '待核认'
  }

  function receiveFile(input: ReceiveFileInput): ReceiveFileResult {
    const fileName = (input.fileName || '样方称重文件').trim()
    if (!input.content || !input.content.trim()) {
      return {
        ok: false,
        message: '文件内容为空，无法接收',
        receipt: null,
        records: [],
        newKeys: [],
        reusedKeys: [],
        pendingCheckKeys: [],
        plotUnknownKeys: [],
      }
    }

    let parsed: ParsedQuadratFile
    try {
      parsed = parseQuadratFile(input.content, fileName)
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : '文件解析失败',
        receipt: null,
        records: [],
        newKeys: [],
        reusedKeys: [],
        pendingCheckKeys: [],
        plotUnknownKeys: [],
      }
    }
    if (parsed.rows.length === 0) {
      return {
        ok: false,
        message: parsed.warnings[0] || '文件中没有可接收的样方数据行',
        receipt: null,
        records: [],
        newKeys: [],
        reusedKeys: [],
        pendingCheckKeys: [],
        plotUnknownKeys: [],
      }
    }

    const at = now()
    const fileId = `FILE-${String(++state.seq.file).padStart(4, '0')}`
    const receiptNo = `QR-${datePrefix()}-${String(state.seq.receipt + 1).padStart(4, '0')}`
    state.seq.receipt += 1
    const contentHash = hashContent(input.content)
    const fileRecord: QuadratFileRecord = {
      id: fileId,
      fileName,
      contentHash,
      sourceDeviceId: input.sourceDeviceId?.trim() || null,
      season: input.season?.trim() || '',
      team: input.team?.trim() || '',
      receivedAt: at,
      rowCount: parsed.rows.length,
      warnings: parsed.warnings,
    }
    state.files.push(fileRecord)

    const plotList = plots.listPlots()
    const affected: QuadratRecord[] = []
    const delivered: QuadratReceipt['delivered'] = []
    const newKeys: string[] = []
    const reusedKeys: string[] = []
    const pendingCheckKeys: string[] = []
    const plotUnknownKeys: string[] = []

    for (const row of parsed.rows) {
      const quadratCode = row.quadratCode || `未编号样方-${row.rowNo}`
      const season = row.season || input.season?.trim() || ''
      const team = row.team || input.team?.trim() || ''
      const deviceId = row.deviceId || input.sourceDeviceId?.trim() || null
      const key = quadratKey(season, team, quadratCode)
      const area = parseMeasure(row.areaRaw, row.areaUnitRaw)
      const weight = parseMeasure(row.weightRaw, row.weightUnitRaw)

      const issues: string[] = []
      if (!row.quadratCode.trim()) issues.push('缺少样方编号')
      if (!area.raw) issues.push('缺少面积')
      else if (area.value === null) issues.push(`面积无法识别：${area.raw}`)
      if (!weight.raw) issues.push('缺少重量')
      else if (weight.value === null) issues.push(`重量无法识别：${weight.raw}`)

      const binding = resolvePlotRef(row.plotRef, plotList, state.numberChanges)
      const existing = state.records.find((item) => item.key === key)

      if (existing) {
        // 重投合并：保留首次核认/入账等业务状态，测量原文以文件为准（同批旧文件内容一致）。
        if (!existing.fileIds.includes(fileId)) existing.fileIds.push(fileId)
        if (!existing.receiptNos.includes(receiptNo)) existing.receiptNos.push(receiptNo)
        existing.sourceFileName = fileName
        if (deviceId) existing.sourceDeviceId = deviceId
        // 原始单位始终保留：仅当新行有原文时覆盖，避免空行把已有原始单位抹掉。
        if (area.raw) existing.area = area
        if (weight.raw) existing.weight = weight
        existing.plotRef = row.plotRef.trim()
        existing.issues = issues
        if (binding.plot) {
          existing.plotId = binding.plot.id
          existing.plotCode = binding.plot['地块编号']
          existing.plotNumber = binding.plot['登记编号']
          existing.matchedOldNumber = binding.match === 'alias' ? binding.oldNumber : null
          existing.plotMatch = binding.match === 'current' && existing.plotMatch === 'manual' ? 'manual' : binding.match
        } else if (existing.plotMatch !== 'manual') {
          existing.plotId = null
          existing.plotCode = null
          existing.plotNumber = null
          existing.matchedOldNumber = null
          existing.plotMatch = 'none'
        }
        existing.status = computeStatus(existing, issues.length > 0, enrichRecord(existing, state, plotList))
        addEvent(existing, '旧文件重投', `${fileName}（回执 ${receiptNo}）`)
        reusedKeys.push(key)
        affected.push(existing)
        delivered.push({ key, quadratCode, isNew: false, status: existing.status, plotResolved: existing.plotId !== null })
        if (existing.status === '待查') pendingCheckKeys.push(key)
        if (existing.status === '地块不明') plotUnknownKeys.push(key)
      } else {
        const record: QuadratRecord = {
          key,
          quadratCode,
          season,
          team,
          area,
          weight,
          plotRef: row.plotRef.trim(),
          plotId: binding.plot ? binding.plot.id : null,
          plotCode: binding.plot ? binding.plot['地块编号'] : null,
          plotNumber: binding.plot ? binding.plot['登记编号'] : null,
          matchedOldNumber: binding.match === 'alias' ? binding.oldNumber : null,
          plotMatch: binding.match,
          sourceDeviceId: deviceId,
          sourceFileName: fileName,
          fileIds: [fileId],
          receiptNos: [receiptNo],
          status: '待核认',
          issues,
          acknowledgedAt: null,
          acknowledgedBy: null,
          postedAt: null,
          postingNo: null,
          createdAt: at,
          updatedAt: at,
          events: [{ at, action: '文件接收', detail: `${fileName}（回执 ${receiptNo}）` }],
        }
        record.status = computeStatus(record, issues.length > 0, binding)
        state.records.push(record)
        newKeys.push(key)
        affected.push(record)
        delivered.push({ key, quadratCode, isNew: true, status: record.status, plotResolved: record.plotId !== null })
        if (record.status === '待查') pendingCheckKeys.push(key)
        if (record.status === '地块不明') plotUnknownKeys.push(key)
      }
    }

    const counts: Record<QuadratStatus, number> = { 待核认: 0, 待查: 0, 地块不明: 0, 已核认: 0, 已入账: 0 }
    for (const item of delivered) counts[item.status] += 1
    const receipt: QuadratReceipt = {
      receiptNo,
      fileId,
      fileName,
      contentHash,
      sourceDeviceId: fileRecord.sourceDeviceId,
      season: fileRecord.season,
      team: fileRecord.team,
      receivedAt: at,
      itemKeys: delivered.map((item) => item.key),
      delivered,
      counts,
      message: `已接收 ${parsed.rows.length} 行样方称重数据，生成接收回执 ${receiptNo}`,
    }
    state.receipts.push(receipt)
    persist()

    const parts = [receipt.message]
    if (pendingCheckKeys.length) parts.push(`缺面积等待查 ${pendingCheckKeys.length} 条`)
    if (plotUnknownKeys.length) parts.push(`地块不明待人工确认 ${plotUnknownKeys.length} 条`)
    if (reusedKeys.length) parts.push(`重投合并 ${reusedKeys.length} 条（不重复入账）`)
    return {
      ok: true,
      message: parts.join('；'),
      receipt,
      records: affected.map((record) => JSON.parse(JSON.stringify(record)) as QuadratRecord),
      newKeys,
      reusedKeys,
      pendingCheckKeys,
      plotUnknownKeys,
    }
  }

  function acknowledgeQuadrat(key: string, operator = '接收人'): ActionOutcome & { already?: boolean } {
    const record = state.records.find((item) => item.key === key)
    if (!record) return { ok: false, message: `没有找到样方接收记录：${key}` }
    if (record.status === '待查') {
      return { ok: false, message: `样方 ${record.quadratCode} 资料待查（${record.issues.join('、') || '资料不全'}），补齐前不能核认` }
    }
    if (record.status === '地块不明' || record.plotId === null) {
      return { ok: false, message: `样方 ${record.quadratCode} 地块尚未核验，请先在地块档案中人工确认归属` }
    }
    if (record.status === '已入账' || record.postingNo) {
      return { ok: true, already: true, message: `样方 ${record.quadratCode} 已入账（回执 ${record.postingNo}），核认状态保持有效` }
    }
    if (record.status === '已核认' && record.acknowledgedAt) {
      return { ok: true, already: true, message: `样方 ${record.quadratCode} 已于 ${record.acknowledgedAt} 核认，尚未办理入账回执，可继续核认或入账` }
    }
    record.status = '已核认'
    record.acknowledgedAt = now()
    record.acknowledgedBy = operator
    addEvent(record, '样方核认', `核认人：${operator}`)
    persist()
    return { ok: true, message: `样方 ${record.quadratCode} 已核认，可办理入账回执` }
  }

  function postQuadrat(key: string, operator = '接收人'): PostQuadratResult {
    const record = state.records.find((item) => item.key === key)
    if (!record) return { ok: false, message: `没有找到样方接收记录：${key}`, posting: null, duplicated: false }
    if (record.postingNo) {
      const existing = state.postings.find((item) => item.postingNo === record.postingNo) ?? null
      return {
        ok: true,
        duplicated: true,
        posting: existing,
        message: `样方 ${record.quadratCode} 在同一茬「${record.season || '未填'}」同一队「${record.team || '未填'}」已入账（${record.postingNo}），重传最多入账一次`,
      }
    }
    if (record.status === '待查') {
      return { ok: false, message: `样方 ${record.quadratCode} 仍为待查（${record.issues.join('、') || '资料不全'}），不能入账`, posting: null, duplicated: false }
    }
    if (record.plotId === null || record.status === '地块不明') {
      return { ok: false, message: `样方 ${record.quadratCode} 地块归属未确认，不能入账`, posting: null, duplicated: false }
    }
    if (record.status !== '已核认') {
      return { ok: false, message: `样方 ${record.quadratCode} 尚未样方核认，请先核认再办理入账回执`, posting: null, duplicated: false }
    }

    // 台账层再做一次唯一键防护：同一 (茬, 队, 样方编号) 只允许一条入账。
    const ledgerHit = state.postings.find((item) => item.key === record.key)
    if (ledgerHit) {
      record.postingNo = ledgerHit.postingNo
      record.status = '已入账'
      record.postedAt = ledgerHit.postedAt
      persist()
      return { ok: true, duplicated: true, posting: ledgerHit, message: `该样方本茬本队已入账（${ledgerHit.postingNo}），不重复入账` }
    }

    const at = now()
    const postingNo = `RZ-${datePrefix()}-${String(++state.seq.posting).padStart(4, '0')}`
    const binding = enrichRecord(record, state, plots.listPlots())
    const posting: QuadratPosting = {
      postingNo,
      key: record.key,
      quadratCode: record.quadratCode,
      season: record.season,
      team: record.team,
      plotId: record.plotId,
      plotCode: record.plotCode,
      plotNumber: record.plotNumber,
      oldNumber: binding.oldNumber,
      areaText: formatMeasure(record.area),
      weightText: formatMeasure(record.weight),
      receiptNo: record.receiptNos[record.receiptNos.length - 1] ?? '',
      postedAt: at,
      postedBy: operator,
    }
    state.postings.push(posting)
    record.status = '已入账'
    record.postingNo = postingNo
    record.postedAt = at
    if (binding.oldNumber) record.matchedOldNumber = binding.oldNumber
    addEvent(record, '入账', `入账回执 ${postingNo}`)
    persist()
    return { ok: true, duplicated: false, posting, message: `样方 ${record.quadratCode} 已入账，入账回执 ${postingNo}` }
  }

  function correctPlotNumber(input: CorrectNumberInput): ActionOutcome & { change?: PlotNumberChange } {
    const newNumber = input.newNumber?.trim() ?? ''
    const field = input.field ?? '登记编号'
    const operator = input.operator?.trim() || '管理员'
    if (!newNumber) return { ok: false, message: '请填写更正后的新编号' }

    const plotList = plots.listPlots()
    const plot = plotList.find((item) =>
      input.plotId !== undefined ? item.id === Number(input.plotId) : item['地块编号'] === (input.plotCode ?? '').trim(),
    )
    if (!plot) return { ok: false, message: '地块档案中没有找到要更正编号的地块' }

    const oldNumber = (input.oldNumber?.trim() || plot[field]?.trim() || '')
    if (!oldNumber) return { ok: false, message: `该地块当前${field}为空，无法建立旧编号别名` }
    if (oldNumber === newNumber) return { ok: false, message: '旧编号与新编号相同，无需更正' }
    if (plot[field] && plot[field] !== oldNumber) {
      return { ok: false, message: `地块当前${field}为「${plot[field]}」，与填报旧编号「${oldNumber}」不一致` }
    }
    // 新编号不能与其他地块的现行编号冲突。
    const conflict = plotList.find((item) => item.id !== plot.id && item[field] === newNumber)
    if (conflict) return { ok: false, message: `新编号「${newNumber}」已被地块 ${conflict['地块编号']} 占用` }

    const at = now()
    const updated = plots.applyCorrection({ plotId: plot.id, field, oldNumber, newNumber, at })
    const change: PlotNumberChange = {
      id: `BG-${String(++state.seq.change).padStart(4, '0')}`,
      plotId: plot.id,
      plotCode: updated['地块编号'] || plot['地块编号'],
      field,
      oldNumber,
      newNumber,
      operator,
      reason: input.reason?.trim() || '管理员提交编号更正',
      changedAt: at,
    }
    state.numberChanges.push(change)

    // 只按编号别名刷新引用了该旧号的已绑定记录的核对信息；
    // 绝不扫描「来源相同但地块不明」的记录做自动绑定。
    for (const record of state.records) {
      if (record.plotId === plot.id) {
        const binding = enrichRecord(record, state, plots.listPlots())
        if (binding.oldNumber) record.matchedOldNumber = binding.oldNumber
      }
    }
    persist()
    return {
      ok: true,
      change,
      message: `地块 ${change.plotCode} 的${field}已由「${oldNumber}」更正为「${newNumber}」，旧编号保留为核对别名`,
    }
  }

  function assignUnknownPlot(key: string, plotId: number, operator = '地块档案'): ActionOutcome {
    const record = state.records.find((item) => item.key === key)
    if (!record) return { ok: false, message: `没有找到样方接收记录：${key}` }
    const plot = plots.listPlots().find((item) => item.id === Number(plotId))
    if (!plot) return { ok: false, message: '请选择有效的地块档案' }
    record.plotId = plot.id
    record.plotCode = plot['地块编号']
    record.plotNumber = plot['登记编号']
    record.plotMatch = 'manual'
    record.matchedOldNumber = null
    if (record.status === '地块不明') {
      record.status = record.issues.length ? '待查' : '待核认'
    }
    addEvent(record, '人工确认地块归属', `${plot['地块编号']} / ${plot['登记编号']}（操作人：${operator}）`)
    persist()
    return { ok: true, message: `样方 ${record.quadratCode} 的来源已人工确认归属到地块 ${plot['地块编号']}` }
  }

  function plotAssociations(): PlotAssociation[] {
    const plotList = plots.listPlots()
    return plotList.map((plot) => {
      const numberChanges = state.numberChanges.filter((item) => item.plotId === plot.id)
      const records = state.records.filter((record) => record.plotId === plot.id)
      const viaOldNumber = records.filter((record) => {
        const binding = enrichRecord(record, state, plotList)
        return binding.match === 'alias' && binding.oldNumber
      })
      return { plot, numberChanges, records, viaOldNumber }
    })
  }

  function enrichedRecords() {
    const plotList = plots.listPlots()
    return state.records.map((record) => ({ ...record, binding: enrichRecord(record, state, plotList) }))
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    reload() {
      state = loadFromStorage()
      return JSON.parse(JSON.stringify(state)) as QuadratReceptionState
    },
    snapshot() {
      return JSON.parse(JSON.stringify(state)) as QuadratReceptionState
    },
    resetAll() {
      state = emptyState()
      kv.removeItem?.(QUADRAT_STORAGE_KEY)
      persist()
    },
    receiveFile,
    acknowledgeQuadrat,
    postQuadrat,
    correctPlotNumber,
    assignUnknownPlot,
    listRecords: () => JSON.parse(JSON.stringify(state.records)) as QuadratRecord[],
    getRecord(key) {
      const record = state.records.find((item) => item.key === key)
      return record ? (JSON.parse(JSON.stringify(record)) as QuadratRecord) : undefined
    },
    listReceipts: () => JSON.parse(JSON.stringify(state.receipts)) as QuadratReceipt[],
    listPostings: () => JSON.parse(JSON.stringify(state.postings)) as QuadratPosting[],
    listNumberChanges: () => JSON.parse(JSON.stringify(state.numberChanges)) as PlotNumberChange[],
    plotAssociations,
    pendingManualSources: () =>
      JSON.parse(JSON.stringify(state.records.filter((record) => record.plotId === null))) as QuadratRecord[],
    enrichedRecords,
  }
}

/** 内存键值存储，供测试 / 无 localStorage 环境使用。 */
export function createMemoryKv(initial: Record<string, string> = {}): KvStore & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
    dump: () => Object.fromEntries(map.entries()),
  }
}
