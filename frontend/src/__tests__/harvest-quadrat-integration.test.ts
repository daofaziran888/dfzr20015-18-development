/**
 * 端到端接线测试：直接挂载真实的 WorkbenchView（收割测产 / 地块档案），
 * 使用应用单例服务 + happy-dom localStorage，按需求剧本操作并在中途卸载/重挂
 * 组件以模拟关闭页面后重开（持久化恢复另见 quadrat-receipt.test.ts 的新实例用例）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'

import WorkbenchView from '@/views/WorkbenchView.vue'
import { resetRows } from '@/data/local-store'
import { resetQuadratReception, quadratReceipt } from '@/api/quadrat-service'

const SCENARIO_CSV = [
  '样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机',
  'E2E-Q1,PLOT-0001,2026晚稻,第二小队,6.67,平方米,12.34,千克,PHONE-B-07',
  'E2E-Q2,PLOT-0001,2026晚稻,第二小队,,,8.12,千克,PHONE-B-07',
].join('\n')

async function flush(): Promise<void> {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('收割测产页 · 样方接收端到端接线', () => {
  beforeEach(() => {
    localStorage.clear()
    resetRows('plot')
    resetQuadratReception()
  })

  it('在收割测产页完成接收、核认、退出重挂、更号、旧文件重投、核对旧号、继续核认与一次入账', async () => {
    // 第一次打开「收割测产」工作台
    let wrapper = mount(WorkbenchView, { props: { moduleKey: 'harvest' } })
    expect(wrapper.find('[data-testid="quadrat-console"]').exists()).toBe(true)

    await wrapper.find('[data-testid="quadrat-paste"]').setValue(SCENARIO_CSV)
    await wrapper.find('[data-testid="quadrat-paste-submit"]').trigger('click')
    await flush()
    expect(wrapper.text()).toContain('QR-')
    expect(wrapper.find('[data-testid="ack-E2E-Q1"]').exists()).toBe(true)

    await wrapper.find('[data-testid="ack-E2E-Q1"]').trigger('click')
    await flush()
    expect(wrapper.find('[data-testid="quadrat-row-E2E-Q1"]').text()).toContain('已核认')
    expect(wrapper.find('[data-testid="quadrat-row-E2E-Q2"]').text()).toContain('待查')

    // 同一应用退出：卸载页面组件后重新挂载（模拟关闭应用再打开）
    wrapper.unmount()
    wrapper = mount(WorkbenchView, { props: { moduleKey: 'harvest' } })
    await flush()
    expect(wrapper.find('[data-testid="quadrat-row-E2E-Q1"]').text()).toContain('已核认')
    expect(wrapper.find('[data-testid="quadrat-row-E2E-Q2"]').text()).toContain('待查')
    expect(wrapper.find('[data-testid="receipt-card-QR-20261203-0001"], [data-testid^="receipt-card-"]').exists()).toBe(true)

    // 管理员在同一控制台提交编号更正
    await wrapper.find('[data-testid="correction-plot"]').setValue('1')
    await flush()
    expect((wrapper.find('[data-testid="correction-old"]').element as HTMLInputElement).value).toBe('PLOT-0001')
    await wrapper.find('[data-testid="correction-new"]').setValue('PLOT-0011')
    await wrapper.find('[data-testid="correction-form"]').trigger('submit')
    await flush()
    expect(wrapper.find('[data-testid="correction-message"]').text()).toContain('更正为「PLOT-0011」')

    // 同一手机重传那份旧文件（重开后重新选择/粘贴同一份文件内容）
    await wrapper.find('[data-testid="quadrat-paste"]').setValue(SCENARIO_CSV)
    await wrapper.find('[data-testid="quadrat-paste-submit"]').trigger('click')
    await flush()
    const q1Row = wrapper.find('[data-testid="quadrat-row-E2E-Q1"]')
    expect(q1Row.find('[data-testid="old-number"]').text()).toBe('PLOT-0001')
    expect(q1Row.text()).toContain('PLOT-A01')
    expect(q1Row.text()).toContain('PLOT-0011')
    expect(q1Row.text()).toContain('已核认')
    expect(wrapper.find('[data-testid="quadrat-row-E2E-Q2"]').text()).toContain('待查')

    // 尚未办成时仍能继续核认，然后入账
    await wrapper.find('[data-testid="ack-E2E-Q1"]').trigger('click')
    await flush()
    await wrapper.find('[data-testid="post-E2E-Q1"]').trigger('click')
    await flush()
    expect(wrapper.find('[data-testid="posting-no"]').text()).toContain('RZ-')
    expect(quadratReceipt.listPostings()).toHaveLength(1)

    // 再重传 + 再入账不产生第二条
    await wrapper.find('[data-testid="quadrat-paste-submit"]').trigger('click')
    await flush()
    await wrapper.find('[data-testid="post-E2E-Q1"]').exists() === false
    expect(quadratReceipt.listPostings()).toHaveLength(1)
    wrapper.unmount()

    // 打开「地块档案」页：关联面板能核对当前地块、旧编号与待查样方
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/quadrat', component: { template: '<div />' } }],
    })
    await router.push('/quadrat')
    await router.isReady()
    const plotPage = mount(WorkbenchView, {
      props: { moduleKey: 'plot' },
      global: { plugins: [router] },
    })
    await flush()
    expect(plotPage.find('[data-testid="plot-link-panel"]').exists()).toBe(true)
    const plotAssoc = plotPage.find('[data-testid="plot-assoc-1"]')
    expect(plotAssoc.find('[data-testid="plot-current-reg"]').text()).toBe('PLOT-0011')
    expect(plotAssoc.find('[data-testid="old-no-chip-PLOT-0001"]').exists()).toBe(true)
    expect(plotAssoc.find('[data-testid="plot-row-E2E-Q1"]').text()).toContain('PLOT-0001')
    expect(plotAssoc.find('[data-testid="plot-row-E2E-Q2"]').text()).toContain('待查')
    expect(plotPage.find('[data-testid="pending-empty"]').exists()).toBe(true)
    plotPage.unmount()
  })
})
