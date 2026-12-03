import type { EntryRow } from '@/data/types'
import { evaluateYield } from '@/services/business-rules'
import type { HarvestYieldResult } from '@/services/business-rules'

// 收割测产下的「跨小队样方称重文件接收」能力：文件解析、地块核验、接收回执、
// 样方核认、幂等入账与地块编号更正，详见 ./quadrat-receipt。
export * from './quadrat-receipt'

export const MODULE = 'harvest'
export const ENTITY = '测产记录'
export const NAME = '收割测产'
export const OPERATION_TERM = "登记测产"
export const FIELDS = ["地块编号", "理论亩产", "实际亩产", "收割日期", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["地块编号", "理论亩产", "实际亩产"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记测产": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  if (!missing.length) {
    const theoretical = parseFloat(values['理论亩产'] ?? '')
    const actual = parseFloat(values['实际亩产'] ?? '')
    if (isNaN(theoretical) || theoretical <= 0) {
      missing.push('理论亩产（需为大于0的数字）')
    }
    if (isNaN(actual) || actual < 0) {
      missing.push('实际亩产（需为非负数字）')
    }
  }
  return missing
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 测产结果评估 —— 实际亩产与理论亩产比较
 */
export function analyzeYield(values: Record<string, string>): HarvestYieldResult {
  const theoretical = parseFloat(values['理论亩产'] ?? '0')
  const actual = parseFloat(values['实际亩产'] ?? '0')
  return evaluateYield(actual, theoretical)
}

export function domainSnapshot(rows: EntryRow[]) {
  const yields: HarvestYieldResult[] = []
  for (const row of rows) {
    try {
      const theoretical = parseFloat(String(row['理论亩产'] ?? '0'))
      const actual = parseFloat(String(row['实际亩产'] ?? '0'))
      if (theoretical > 0) {
        yields.push(evaluateYield(actual, theoretical))
      }
    } catch { /* skip invalid */ }
  }
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    yieldStats: {
      欠产: yields.filter((y) => y.status === '欠产').length,
      持平: yields.filter((y) => y.status === '持平').length,
      超产: yields.filter((y) => y.status === '超产').length,
    },
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
