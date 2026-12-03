/**
 * 样方接收功能验收测试：
 * 文件接收 → 地块核验 → 样方接收回执 → 样方核认 → 管理员编号更正 → 旧文件重投 →
 * 关闭应用重开后核对当前地块与旧编号 → 继续核认 → 幂等入账；缺面积样方始终待查；
 * 同来源但地块不明的旧文件不会被编号更正误绑。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { resetRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import { localKv, localPlotDirectory } from '@/api/quadrat-service'
import {
  createMemoryKv,
  createQuadratReceptionService,
  formatMeasure,
  parseMeasure,
  parseQuadratFile,
  quadratKey,
  resolvePlotRef,
  QUADRAT_STORAGE_KEY,
  type PlotDirectory,
  type PlotInfo,
  type QuadratReceptionService,
} from '@/domain/quadrat-receipt'

const FIXED_NOW = () => '2026-12-03T08:00:00.000Z'

/** 与验收脚本一致的旧文件：两行同批样方，一行资料完整，一行缺面积。 */
const OLD_FILE_CSV = [
  '样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机,称重时间',
  'QF-A01-01,PLOT-0001,2026晚稻,第二小队,6.67,平方米,12.34,千克,PHONE-B-07,2026-12-02 09:10',
  'QF-A01-02,PLOT-0001,2026晚稻,第二小队,,,8.12,千克,PHONE-B-07,2026-12-02 09:15',
].join('\n')

const Q1_KEY = quadratKey('2026晚稻', '第二小队', 'QF-A01-01')
const Q2_KEY = quadratKey('2026晚稻', '第二小队', 'QF-A01-02')

function memoryPlotDirectory(initial?: PlotInfo[]): PlotDirectory & { plots: PlotInfo[] } {
  const plots: PlotInfo[] = initial ?? SEED_ROWS.plot.map((row) => ({
    id: Number(row.id),
    地块编号: String(row['地块编号']),
    登记编号: String(row['登记编号']),
    status: String(row.status),
  }))
  return {
    plots,
    listPlots: () => plots.map((plot) => ({ ...plot })),
    applyCorrection: ({ plotId, field, newNumber }) => {
      const plot = plots.find((item) => item.id === plotId)
      if (!plot) throw new Error(`地块 ${plotId} 不存在`)
      plot[field] = newNumber
      return { ...plot }
    },
  }
}

function createMemoryService(plots?: PlotDirectory): {
  svc: QuadratReceptionService
  kv: ReturnType<typeof createMemoryKv>
  plots: PlotDirectory
} {
  const kv = createMemoryKv()
  const plotDir = plots ?? memoryPlotDirectory()
  const svc = createQuadratReceptionService({ kv, plots: plotDir, now: FIXED_NOW })
  return { svc, kv, plots: plotDir }
}

describe('样方文件解析与原始单位保留', () => {
  it('保留面积/重量的原始数值与单位，缺面积解析为空测量', () => {
    const parsed = parseQuadratFile(OLD_FILE_CSV, 'old-batch.csv')
    expect(parsed.format).toBe('csv')
    expect(parsed.rows).toHaveLength(2)

    const first = parsed.rows[0]
    expect(first.quadratCode).toBe('QF-A01-01')
    expect(first.plotRef).toBe('PLOT-0001')
    expect(first.season).toBe('2026晚稻')
    expect(first.team).toBe('第二小队')
    expect(first.deviceId).toBe('PHONE-B-07')

    const area = parseMeasure(first.areaRaw, first.areaUnitRaw)
    expect(area.raw).toBe('6.67')
    expect(area.value).toBe(6.67)
    expect(area.unit).toBe('平方米')
    expect(formatMeasure(area)).toBe('6.67 平方米')

    const weight = parseMeasure(first.weightRaw, first.weightUnitRaw)
    expect(weight.raw).toBe('12.34')
    expect(weight.value).toBe(12.34)
    expect(weight.unit).toBe('千克')
    expect(formatMeasure(weight)).toBe('12.34 千克')

    const missingArea = parseMeasure(parsed.rows[1].areaRaw, parsed.rows[1].areaUnitRaw)
    expect(missingArea.raw).toBe('')
    expect(missingArea.value).toBeNull()
    expect(formatMeasure(missingArea)).toBe('缺失')
  })

  it('支持单元格内嵌单位、引号转义、BOM 与 JSON 文件', () => {
    const embedded = parseMeasure('0.15亩')
    expect(embedded.value).toBe(0.15)
    expect(embedded.unit).toBe('亩')
    expect(embedded.raw).toBe('0.15亩')

    const grams = parseMeasure('12,340', '克')
    expect(grams.value).toBe(12340)
    expect(grams.unit).toBe('克')

    const csvWithQuotes = '样方编号,地块编号,面积,面积单位,重量,重量单位\n"QF-Q,1",PLOT-A01,"1,2",平方米,3.4,千克\n'
    const parsedCsv = parseQuadratFile(`﻿${csvWithQuotes}`)
    expect(parsedCsv.rows[0].quadratCode).toBe('QF-Q,1')
    expect(parsedCsv.rows[0].areaRaw).toBe('1,2')

    const json = JSON.stringify([
      { 样方编号: 'QF-J-1', 登记编号: 'PLOT-0002', 茬口: '2026晚稻', 小队: '第一小队', 面积: '8.2', 面积单位: '亩', 重量: '410.5', 重量单位: '千克', 来源手机: 'PHONE-A-01' },
    ])
    const parsedJson = parseQuadratFile(json, 'batch.json')
    expect(parsedJson.format).toBe('json')
    expect(parsedJson.rows[0].plotRef).toBe('PLOT-0002')
    expect(parsedJson.rows[0].season).toBe('2026晚稻')
    expect(parsedJson.rows[0].areaUnitRaw).toBe('亩')
  })
})

describe('样方接收主流程：回执 → 核认 → 更号 → 旧文件重投 → 幂等入账', () => {
  it('完整走通验收剧本且所有约束成立', () => {
    const { svc } = createMemoryService()

    // 1. 接收旧文件，生成样方接收回执
    const received = svc.receiveFile({ fileName: 'old-batch.csv', content: OLD_FILE_CSV })
    expect(received.ok).toBe(true)
    expect(received.receipt).not.toBeNull()
    expect(received.receipt?.receiptNo).toMatch(/^QR-\d{8}-\d{4}$/)
    expect(svc.listReceipts()).toHaveLength(1)

    const q1Before = svc.getRecord(Q1_KEY)
    const q2Before = svc.getRecord(Q2_KEY)
    expect(q1Before?.status).toBe('待核认')
    expect(q1Before?.plotId).toBe(1)
    expect(q1Before?.plotNumber).toBe('PLOT-0001')
    expect(q1Before?.area.unit).toBe('平方米')
    expect(q1Before?.weight.unit).toBe('千克')
    // 缺面积 → 待查，但地块已随同批文件核验
    expect(q2Before?.status).toBe('待查')
    expect(q2Before?.issues.some((issue) => issue.includes('缺少面积'))).toBe(true)
    expect(q2Before?.plotId).toBe(1)

    // 2. 接收人点样方核认（有效样方）；缺面积样方不能核认
    const ack = svc.acknowledgeQuadrat(Q1_KEY, '接收人张三')
    expect(ack.ok).toBe(true)
    expect(svc.getRecord(Q1_KEY)?.status).toBe('已核认')
    expect(svc.getRecord(Q1_KEY)?.acknowledgedBy).toBe('接收人张三')
    expect(svc.acknowledgeQuadrat(Q2_KEY).ok).toBe(false)

    // 3. 管理员提交地块编号更正：PLOT-0001 → PLOT-0011
    const correction = svc.correctPlotNumber({
      plotId: 1,
      oldNumber: 'PLOT-0001',
      newNumber: 'PLOT-0011',
      operator: '管理员',
      reason: '登记编号统一换发',
    })
    expect(correction.ok).toBe(true)
    expect(correction.change?.oldNumber).toBe('PLOT-0001')
    expect(correction.change?.newNumber).toBe('PLOT-0011')
    expect(svc.plotAssociations().find((item) => item.plot.id === 1)?.plot['登记编号']).toBe('PLOT-0011')

    // 4. 队员用旧文件重投（同一内容、同一来源手机）
    const reupload = svc.receiveFile({ fileName: 'old-batch.csv', content: OLD_FILE_CSV, sourceDeviceId: 'PHONE-B-07' })
    expect(reupload.ok).toBe(true)
    expect(reupload.newKeys).toEqual([])
    expect(reupload.reusedKeys).toContain(Q1_KEY)
    expect(reupload.reusedKeys).toContain(Q2_KEY)
    expect(svc.listRecords()).toHaveLength(2) // 按 茬+队+样方号 合并，不产生重复样方
    expect(svc.listReceipts()).toHaveLength(2) // 重投追加一张接收回执

    const q1AfterReupload = svc.getRecord(Q1_KEY)
    expect(q1AfterReupload?.status).toBe('已核认') // 核认状态不被重投冲掉
    expect(q1AfterReupload?.plotId).toBe(1)
    expect(q1AfterReupload?.plotNumber).toBe('PLOT-0011') // 现地块新编号
    expect(q1AfterReupload?.matchedOldNumber).toBe('PLOT-0001') // 旧号别名命中
    expect(q1AfterReupload?.receiptNos).toHaveLength(2)
    const q2AfterReupload = svc.getRecord(Q2_KEY)
    expect(q2AfterReupload?.status).toBe('待查') // 缺面积保持待查
    expect(q2AfterReupload?.issues.some((issue) => issue.includes('缺少面积'))).toBe(true)

    // 5. 从现地块核对：当前地块 + 旧编号都能看到
    const q1View = svc.enrichedRecords().find((record) => record.key === Q1_KEY)
    expect(q1View?.binding.plot?.['地块编号']).toBe('PLOT-A01')
    expect(q1View?.binding.plot?.['登记编号']).toBe('PLOT-0011')
    expect(q1View?.binding.oldNumber).toBe('PLOT-0001')
    expect(q1View?.binding.label).toContain('PLOT-0011')
    expect(q1View?.binding.label).toContain('PLOT-0001')
    const association = svc.plotAssociations().find((item) => item.plot.id === 1)
    expect(association?.numberChanges.map((change) => change.oldNumber)).toContain('PLOT-0001')
    expect(association?.viaOldNumber.map((record) => record.key)).toContain(Q1_KEY)

    // 6. 尚未办成（未入账）时仍可继续核认，幂等不覆盖首次核认时间
    const firstAckAt = q1AfterReupload?.acknowledgedAt
    const ackAgain = svc.acknowledgeQuadrat(Q1_KEY)
    expect(ackAgain.ok).toBe(true)
    expect(ackAgain.already).toBe(true)
    expect(svc.getRecord(Q1_KEY)?.acknowledgedAt).toBe(firstAckAt)
    expect(svc.getRecord(Q1_KEY)?.status).toBe('已核认')

    // 7. 办理入账，生成入账回执，原始单位进入台账
    const posting = svc.postQuadrat(Q1_KEY, '接收人张三')
    expect(posting.ok).toBe(true)
    expect(posting.duplicated).toBe(false)
    expect(posting.posting?.postingNo).toMatch(/^RZ-\d{8}-\d{4}$/)
    expect(posting.posting?.oldNumber).toBe('PLOT-0001')
    expect(posting.posting?.areaText).toBe('6.67 平方米')
    expect(posting.posting?.weightText).toBe('12.34 千克')
    expect(svc.getRecord(Q1_KEY)?.status).toBe('已入账')
    expect(svc.listPostings()).toHaveLength(1)

    // 8. 再次重投旧文件 + 重复入账：最多入账一次
    const thirdUpload = svc.receiveFile({ fileName: 'old-batch.csv', content: OLD_FILE_CSV })
    expect(thirdUpload.ok).toBe(true)
    expect(svc.listRecords()).toHaveLength(2)
    expect(svc.listReceipts()).toHaveLength(3)
    const postAgain = svc.postQuadrat(Q1_KEY)
    expect(postAgain.ok).toBe(true)
    expect(postAgain.duplicated).toBe(true)
    expect(postAgain.posting?.postingNo).toBe(posting.posting?.postingNo)
    expect(svc.listPostings()).toHaveLength(1)

    // 9. 待查样方始终不能核认 / 入账
    expect(svc.acknowledgeQuadrat(Q2_KEY).ok).toBe(false)
    const postQ2 = svc.postQuadrat(Q2_KEY)
    expect(postQ2.ok).toBe(false)
    expect(svc.getRecord(Q2_KEY)?.status).toBe('待查')

    // 10. 唯一性作用域是同一茬 + 同一队：换队的同样方号是另一条记录，可独立入账
    const otherTeamCsv = OLD_FILE_CSV.replace(/第二小队/g, '第三小队')
    const other = svc.receiveFile({ fileName: 'other-team.csv', content: otherTeamCsv })
    expect(other.ok).toBe(true)
    const q1OtherTeamKey = quadratKey('2026晚稻', '第三小队', 'QF-A01-01')
    expect(svc.getRecord(q1OtherTeamKey)?.status).toBe('待核认')
    svc.acknowledgeQuadrat(q1OtherTeamKey)
    expect(svc.postQuadrat(q1OtherTeamKey).ok).toBe(true)
    expect(svc.listPostings()).toHaveLength(2)
  })
})

describe('编号更正的防误绑边界', () => {
  it('来源相同但地块不明的旧文件不会被更正自动绑到另一地块，只能人工确认', () => {
    const { svc } = createMemoryService()
    const unknownFile = [
      '样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机',
      'QF-U-01,PLOT-UNKNOWN-9,2026晚稻,第二小队,5.2,平方米,9.9,千克,PHONE-B-07',
    ].join('\n')
    const knownFile = [
      '样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机',
      'QF-K-01,PLOT-0001,2026晚稻,第二小队,7.1,平方米,15.2,千克,PHONE-B-07',
    ].join('\n')

    const unknown = svc.receiveFile({ fileName: 'unknown-plot.csv', content: unknownFile })
    const known = svc.receiveFile({ fileName: 'known-plot.csv', content: knownFile })
    expect(unknown.ok && known.ok).toBe(true)

    const unknownKey = quadratKey('2026晚稻', '第二小队', 'QF-U-01')
    const knownKey = quadratKey('2026晚稻', '第二小队', 'QF-K-01')
    expect(svc.getRecord(unknownKey)?.status).toBe('地块不明')
    expect(svc.getRecord(unknownKey)?.plotId).toBeNull()
    expect(svc.getRecord(knownKey)?.plotId).toBe(1)

    // 管理员更正的是 PLOT-0001（与不明文件同手机、同队、同茬）
    const correction = svc.correctPlotNumber({ plotId: 1, oldNumber: 'PLOT-0001', newNumber: 'PLOT-0011' })
    expect(correction.ok).toBe(true)

    // 关键断言：不明来源记录仍未绑定，且仍出现在「尚需人工确认」清单
    expect(svc.getRecord(unknownKey)?.plotId).toBeNull()
    expect(svc.getRecord(unknownKey)?.status).toBe('地块不明')
    expect(svc.pendingManualSources().map((record) => record.key)).toContain(unknownKey)
    const plotOne = svc.plotAssociations().find((item) => item.plot.id === 1)
    expect(plotOne?.records.map((record) => record.key)).toEqual([knownKey])

    // 旧文件再次重投，依旧地块不明
    svc.receiveFile({ fileName: 'unknown-plot.csv', content: unknownFile })
    expect(svc.getRecord(unknownKey)?.plotId).toBeNull()

    // 人工显式确认归属后才绑定，之后可正常核认入账
    const bind = svc.assignUnknownPlot(unknownKey, 1, '地块档案管理员')
    expect(bind.ok).toBe(true)
    const bound = svc.getRecord(unknownKey)
    expect(bound?.plotId).toBe(1)
    expect(bound?.plotMatch).toBe('manual')
    expect(bound?.status).toBe('待核认')
    expect(svc.pendingManualSources()).toHaveLength(0)
    svc.acknowledgeQuadrat(unknownKey)
    expect(svc.postQuadrat(unknownKey).ok).toBe(true)
  })

  it('resolvePlotRef 只按编号字符串匹配别名，不做来源关联', () => {
    const plots: PlotInfo[] = [{ id: 1, 地块编号: 'PLOT-A01', 登记编号: 'PLOT-0011' }]
    const changes = [
      {
        id: 'BG-0001', plotId: 1, plotCode: 'PLOT-A01', field: '登记编号' as const,
        oldNumber: 'PLOT-0001', newNumber: 'PLOT-0011', operator: '管理员', reason: '', changedAt: FIXED_NOW(),
      },
    ]
    expect(resolvePlotRef('PLOT-0001', plots, changes).match).toBe('alias')
    expect(resolvePlotRef('PLOT-0011', plots, changes).match).toBe('current')
    const sameDeviceUnknown = resolvePlotRef('PLOT-UNKNOWN-9', plots, changes)
    expect(sameDeviceUnknown.match).toBe('none')
    expect(sameDeviceUnknown.plot).toBeNull()
    expect(resolvePlotRef('', plots, changes).match).toBe('none')
  })
})

describe('关闭应用再打开：localStorage 持久化与新实例恢复', () => {
  beforeEach(() => {
    localStorage.clear()
    resetRows('plot')
    localStorage.removeItem(QUADRAT_STORAGE_KEY)
  })

  it('在核认与更号之间退出；重开更号并重投旧文件；再次重开仍区分已确认归属与未办成接收', () => {
    const openApp = () =>
      createQuadratReceptionService({ kv: localKv, plots: localPlotDirectory, now: FIXED_NOW })

    // 第一次打开：同一手机接收旧文件并核认有效样方
    const app1 = openApp()
    const first = app1.receiveFile({ fileName: 'old-batch.csv', content: OLD_FILE_CSV, sourceDeviceId: 'PHONE-B-07' })
    expect(first.ok).toBe(true)
    expect(app1.acknowledgeQuadrat(Q1_KEY, '接收人').ok).toBe(true)
    expect(app1.getRecord(Q2_KEY)?.status).toBe('待查')

    // 退出应用（丢弃内存实例），重新打开：状态从 localStorage 恢复
    const app2 = openApp()
    const restored = app2.snapshot()
    expect(restored.records).toHaveLength(2)
    expect(restored.receipts).toHaveLength(1)
    expect(app2.getRecord(Q1_KEY)?.status).toBe('已核认')
    expect(app2.getRecord(Q1_KEY)?.acknowledgedAt).toBeTruthy()
    expect(app2.getRecord(Q2_KEY)?.status).toBe('待查')

    // 管理员在地块档案提交编号更正（写回地块档案 localStorage）
    const correction = app2.correctPlotNumber({ plotId: 1, oldNumber: 'PLOT-0001', newNumber: 'PLOT-0011' })
    expect(correction.ok).toBe(true)
    expect(localPlotDirectory.listPlots().find((plot) => plot.id === 1)?.登记编号).toBe('PLOT-0011')

    // 同一手机重传那份旧文件
    const reupload = app2.receiveFile({ fileName: 'old-batch.csv', content: OLD_FILE_CSV, sourceDeviceId: 'PHONE-B-07' })
    expect(reupload.ok).toBe(true)
    expect(reupload.reusedKeys).toContain(Q1_KEY)

    // 再次关闭重开：从现地块核对一条有效样方及它的旧号
    const app3 = openApp()
    const association = app3.plotAssociations().find((item) => item.plot.id === 1)
    expect(association?.plot['地块编号']).toBe('PLOT-A01')
    expect(association?.plot['登记编号']).toBe('PLOT-0011')
    expect(association?.numberChanges.some((change) => change.oldNumber === 'PLOT-0001')).toBe(true)

    const q1View = app3.enrichedRecords().find((record) => record.key === Q1_KEY)
    expect(q1View?.status).toBe('已核认') // 已确认的核认归属跨重开保留
    expect(q1View?.binding.oldNumber).toBe('PLOT-0001')
    expect(q1View?.binding.plot?.['登记编号']).toBe('PLOT-0011')

    // 尚未办成入账时仍能继续核认
    const continueAck = app3.acknowledgeQuadrat(Q1_KEY)
    expect(continueAck.ok).toBe(true)
    expect(app3.getRecord(Q1_KEY)?.status).toBe('已核认')

    // 缺面积样方重开后保持待查
    const q2 = app3.getRecord(Q2_KEY)
    expect(q2?.status).toBe('待查')
    expect(q2?.issues.join('；')).toContain('缺少面积')

    // 办理入账，再重开验证入账回执持久且唯一
    const posted = app3.postQuadrat(Q1_KEY)
    expect(posted.ok).toBe(true)
    const app4 = openApp()
    expect(app4.listPostings()).toHaveLength(1)
    expect(app4.getRecord(Q1_KEY)?.postingNo).toBe(posted.posting?.postingNo)
    expect(app4.postQuadrat(Q1_KEY).duplicated).toBe(true)
    expect(app4.listPostings()).toHaveLength(1)

    // 持久化原文同时包含旧号别名与新号，供后续核对
    const persisted = localStorage.getItem(QUADRAT_STORAGE_KEY) ?? ''
    expect(persisted).toContain('PLOT-0001')
    expect(persisted).toContain('PLOT-0011')
  })
})
