/**
 * 样方接收控制台组件测试：通过真实 Vue 组件 + 内存服务走一遍验收操作。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'

import QuadratReceiptConsole from '@/components/QuadratReceiptConsole.vue'
import PlotQuadratLinkPanel from '@/components/PlotQuadratLinkPanel.vue'
import {
  createMemoryKv,
  createQuadratReceptionService,
  type PlotDirectory,
  type PlotInfo,
  type QuadratReceptionService,
} from '@/domain/quadrat-receipt'

const UI_CSV = [
  '样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机',
  'QF-UI-01,PLOT-0001,2026晚稻,第二小队,6.67,平方米,12.34,千克,PHONE-B-07',
  'QF-UI-02,PLOT-0001,2026晚稻,第二小队,,,8.12,千克,PHONE-B-07',
  'QF-UI-03,PLOT-UNKNOWN-9,2026晚稻,第二小队,5.2,平方米,9.9,千克,PHONE-B-07',
].join('\n')

function plotDirectory(): PlotDirectory & { plots: PlotInfo[] } {
  const plots: PlotInfo[] = [{ id: 1, 地块编号: 'PLOT-A01', 登记编号: 'PLOT-0001', status: '已确认' }]
  return {
    plots,
    listPlots: () => plots.map((plot) => ({ ...plot })),
    applyCorrection: ({ plotId, field, newNumber }) => {
      const plot = plots.find((item) => item.id === plotId)!
      plot[field] = newNumber
      return { ...plot }
    },
  }
}

function freshService(): QuadratReceptionService {
  return createQuadratReceptionService({ kv: createMemoryKv(), plots: plotDirectory(), now: () => '2026-12-03T08:00:00.000Z' })
}

let svc: QuadratReceptionService

beforeEach(() => {
  svc = freshService()
})

describe('QuadratReceiptConsole 组件', () => {
  it('粘贴文件接收 → 回执与原始单位展示 → 核认 → 编号更正 → 旧文件重投显示旧号 → 入账一次 → 人工绑定不明来源', async () => {
    const wrapper = mount(QuadratReceiptConsole, { props: { service: svc } })

    expect(wrapper.find('[data-testid="quadrat-file-input"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('样方接收回执')

    // 粘贴 CSV 并接收
    await wrapper.find('[data-testid="quadrat-paste"]').setValue(UI_CSV)
    await wrapper.find('[data-testid="quadrat-paste-submit"]').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('QR-20261203-0001')
    expect(wrapper.text()).toContain('QF-UI-01')
    expect(wrapper.find('[data-testid="area-original"]').text()).toContain('6.67 平方米')
    expect(wrapper.find('[data-testid="weight-original"]').text()).toContain('12.34 千克')
    expect(wrapper.find('[data-testid="quadrat-message"]').text()).toContain('已接收 3 行')

    // 缺面积样方保持待查，且没有核认按钮
    const missingRow = wrapper.find('[data-testid="quadrat-row-QF-UI-02"]')
    expect(missingRow.text()).toContain('待查')
    expect(missingRow.find('[data-testid="ack-QF-UI-02"]').exists()).toBe(false)

    // 地块不明样方出现人工绑定控件
    expect(wrapper.find('[data-testid="bind-select-QF-UI-03"]').exists()).toBe(true)

    // 核认有效样方
    await wrapper.find('[data-testid="ack-QF-UI-01"]').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-testid="quadrat-row-QF-UI-01"]').text()).toContain('已核认')
    expect(wrapper.find('[data-testid="post-QF-UI-01"]').exists()).toBe(true)

    // 管理员提交编号更正（选择地块后旧编号自动带出当前登记编号）
    await wrapper.find('[data-testid="correction-plot"]').setValue('1')
    await nextTick()
    expect((wrapper.find('[data-testid="correction-old"]').element as HTMLInputElement).value).toBe('PLOT-0001')
    await wrapper.find('[data-testid="correction-new"]').setValue('PLOT-0011')
    await wrapper.find('[data-testid="correction-form"]').trigger('submit')
    await nextTick()
    expect(wrapper.find('[data-testid="correction-message"]').text()).toContain('PLOT-0001')
    expect(wrapper.find('[data-testid="change-BG-0001"]').text()).toContain('PLOT-0011')

    // 同一内容旧文件重投：旧号在现地块行中可见，核认状态保留
    await wrapper.find('[data-testid="quadrat-paste-submit"]').trigger('click')
    await nextTick()
    const q1Row = wrapper.find('[data-testid="quadrat-row-QF-UI-01"]')
    expect(q1Row.find('[data-testid="old-number"]').text()).toBe('PLOT-0001')
    expect(q1Row.text()).toContain('PLOT-0011')
    expect(q1Row.text()).toContain('已核认')

    // 继续点核认（幂等），然后入账
    await wrapper.find('[data-testid="ack-QF-UI-01"]').trigger('click')
    await nextTick()
    await wrapper.find('[data-testid="post-QF-UI-01"]').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-testid="posting-no"]').text()).toContain('RZ-20261203-0001')
    expect(svc.listPostings()).toHaveLength(1)

    // 再次重投不产生第二条入账
    await wrapper.find('[data-testid="quadrat-paste-submit"]').trigger('click')
    await nextTick()
    expect(svc.listPostings()).toHaveLength(1)
    expect(wrapper.find('[data-testid="quadrat-row-QF-UI-01"]').text()).toContain('已入账')

    // 人工确认不明来源 QF-UI-03 归属到 PLOT-A01
    await wrapper.find('[data-testid="bind-select-QF-UI-03"]').setValue('1')
    await wrapper.find('[data-testid="bind-QF-UI-03"]').trigger('click')
    await nextTick()
    const q3Row = wrapper.find('[data-testid="quadrat-row-QF-UI-03"]')
    expect(q3Row.text()).toContain('PLOT-A01')
    expect(q3Row.text()).toContain('待核认')
    expect(q3Row.find('[data-testid="ack-QF-UI-03"]').exists()).toBe(true)
  })
})

describe('QuadratReceiptConsole 文件选择入口', () => {
  it('选择手机导出的 CSV 文件后读取内容并生成回执', async () => {
    const fileSvc = freshService()
    const wrapper = mount(QuadratReceiptConsole, { props: { service: fileSvc } })
    const input = wrapper.find('[data-testid="quadrat-file-input"]').element as HTMLInputElement
    const file = new File([UI_CSV], 'phone-batch.csv', { type: 'text/csv' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    expect(fileSvc.listReceipts()).toHaveLength(1)
    expect(wrapper.find('[data-testid="receipt-file"]').text()).toBe('phone-batch.csv')
    expect(wrapper.text()).toContain('QF-UI-01')
  })
})

describe('PlotQuadratLinkPanel 地块档案关联核对', () => {
  it('展示当前地块、旧编号别名、关联样方与待人工确认来源', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/quadrat', component: { template: '<div />' } }],
    })
    await router.push('/quadrat')
    await router.isReady()

    svc.receiveFile({ fileName: 'old.csv', content: UI_CSV })
    svc.acknowledgeQuadrat(
      quadratKeyOf('QF-UI-01'),
      '接收人',
    )
    svc.correctPlotNumber({ plotId: 1, oldNumber: 'PLOT-0001', newNumber: 'PLOT-0011' })

    const wrapper = mount(PlotQuadratLinkPanel, {
      props: { service: svc },
      global: { plugins: [router] },
    })

    expect(wrapper.find('[data-testid="plot-assoc-1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="plot-current-code"]').text()).toBe('PLOT-A01')
    expect(wrapper.find('[data-testid="plot-current-reg"]').text()).toBe('PLOT-0011')
    expect(wrapper.find('[data-testid="old-no-chip-PLOT-0001"]').text()).toContain('PLOT-0011')
    expect(wrapper.find('[data-testid="plot-row-QF-UI-01"]').text()).toContain('PLOT-0001')
    // QF-UI-02 缺面积但已随文件核验到地块，显示待查
    expect(wrapper.find('[data-testid="plot-row-QF-UI-02"]').text()).toContain('待查')
    // QF-UI-03 地块不明，进入待人工确认清单
    expect(wrapper.find('[data-testid="pending-row-QF-UI-03"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="pending-row-QF-UI-03"]').text()).toContain('PLOT-UNKNOWN-9')
  })
})

function quadratKeyOf(code: string): string {
  return `2026晚稻||第二小队||${code}`
}
