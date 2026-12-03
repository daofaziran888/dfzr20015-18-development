/**
 * 样方接收功能的本地服务装配：
 * - 接收台账持久化在独立的 localStorage 键（关闭应用 / 刷新后仍在）；
 * - 地块核验与编号更正复用 `field-patrol:entries` 里的地块档案（plot 模块），
 *   管理员更正编号会直接写回地块档案，地块页与样方台读到同一份现行编号。
 */
import {
  createQuadratReceptionService,
  type CorrectNumberInput,
  type KvStore,
  type PlotDirectory,
  type QuadratReceptionService,
  type ReceiveFileInput,
} from '@/domain/quadrat-receipt'
import { listRows, saveRows } from '@/data/local-store'

export const localKv: KvStore = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage.getItem(key)
  },
  setItem(key: string, value: string): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value)
    }
  },
  removeItem(key: string): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key)
    }
  },
}

export const localPlotDirectory: PlotDirectory = {
  listPlots() {
    return listRows('plot').map((row) => ({
      id: Number(row.id),
      地块编号: String(row['地块编号'] ?? ''),
      登记编号: String(row['登记编号'] ?? ''),
      status: String(row.status ?? ''),
    }))
  },
  applyCorrection({ plotId, field, newNumber }) {
    const rows = listRows('plot')
    const index = rows.findIndex((row) => Number(row.id) === plotId)
    if (index < 0) throw new Error('地块档案中找不到该地块，无法更正编号')
    const updatedRow = { ...rows[index], [field]: newNumber }
    const next = [...rows]
    next[index] = updatedRow
    saveRows('plot', next)
    return {
      id: Number(updatedRow.id),
      地块编号: String(updatedRow['地块编号'] ?? ''),
      登记编号: String(updatedRow['登记编号'] ?? ''),
      status: String(updatedRow.status ?? ''),
    }
  },
}

/** 工作台 / 地块页 / 独立样方接收页共用的单例服务。 */
export const quadratReceipt: QuadratReceptionService = createQuadratReceptionService({
  kv: localKv,
  plots: localPlotDirectory,
})

/* 便于按业务动作直接调用的函数式 façade（与 local-service 的动作风格一致）。 */
export function receiveQuadratFile(input: ReceiveFileInput) {
  return quadratReceipt.receiveFile(input)
}
export function acknowledgeQuadrat(key: string, operator?: string) {
  return quadratReceipt.acknowledgeQuadrat(key, operator)
}
export function postQuadrat(key: string, operator?: string) {
  return quadratReceipt.postQuadrat(key, operator)
}
export function correctPlotNumber(input: CorrectNumberInput) {
  return quadratReceipt.correctPlotNumber(input)
}
export function assignUnknownPlot(key: string, plotId: number, operator?: string) {
  return quadratReceipt.assignUnknownPlot(key, plotId, operator)
}
export function reloadQuadratState() {
  return quadratReceipt.reload()
}
export function resetQuadratReception() {
  quadratReceipt.resetAll()
}
