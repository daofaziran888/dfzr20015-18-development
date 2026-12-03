<template>
  <section class="qr-plot-link" data-testid="plot-link-panel">
    <div v-if="showCorrection" class="qr-correction-slot">
      <PlotNumberCorrection :service="svc" />
    </div>
    <div class="qr-card">
      <div class="qr-card-head">
        <h3>地块档案 · 样方接收回执关联核对</h3>
        <RouterLink class="link qr-goto-console" to="/quadrat" data-testid="goto-quadrat-console">
          打开样方接收台（文件接收 / 核认 / 入账）
        </RouterLink>
      </div>
      <p class="qr-hint">
        这里按<strong>当前地块</strong>核对现行地块编号与登记编号、编号更正留下的<strong>旧编号</strong>，以及
        <strong>尚需人工确认的样方来源</strong>。所有归属与核认结果都持久化在本机，关闭应用再打开后，
        仍能区分「已经确认的归属」与「还未办成的接收」。
      </p>

      <article
        v-for="assoc in associations"
        :key="assoc.plot.id"
        class="qr-plot-block"
        :data-testid="`plot-assoc-${assoc.plot.id}`"
      >
        <header class="qr-plot-head">
          <strong class="qr-plot-code" data-testid="plot-current-code">{{ assoc.plot['地块编号'] }}</strong>
          <span>当前登记编号：<code class="qr-code" data-testid="plot-current-reg">{{ assoc.plot['登记编号'] || '—' }}</code></span>
          <span class="qr-plot-status">档案状态：{{ assoc.plot.status || '—' }}</span>
          <span class="qr-plot-count">关联样方 {{ assoc.records.length }} 条 · 经旧号核对 {{ assoc.viaOldNumber.length }} 条</span>
        </header>

        <div v-if="assoc.numberChanges.length" class="qr-oldnos" data-testid="plot-old-numbers">
          <span class="qr-oldnos-label">旧编号（更正别名，重投旧文件仍可核对）：</span>
          <span
            v-for="change in assoc.numberChanges"
            :key="change.id"
            class="qr-oldno-chip"
            :data-testid="`old-no-chip-${change.oldNumber}`"
          >
            {{ change.field }}「{{ change.oldNumber }}」→「{{ change.newNumber }}」· {{ change.operator }} · {{ formatTime(change.changedAt) }}
          </span>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>样方编号</th>
                <th>茬 / 队</th>
                <th>原始面积（单位保留）</th>
                <th>原始重量（单位保留）</th>
                <th>当前地块 / 旧编号核对</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="record in assoc.records" :key="record.key" :data-testid="`plot-row-${record.quadratCode}`">
                <td><code class="qr-code">{{ record.quadratCode }}</code></td>
                <td>{{ record.season || '—' }} / {{ record.team || '—' }}</td>
                <td class="qr-measure">{{ formatMeasure(record.area) }}</td>
                <td class="qr-measure">{{ formatMeasure(record.weight) }}</td>
                <td>
                  <div>{{ bindingOf(record.key).label }}</div>
                  <span v-if="bindingOf(record.key).oldNumber" class="qr-oldno" data-testid="plot-row-old-number">
                    旧号 {{ bindingOf(record.key).oldNumber }}
                  </span>
                </td>
                <td>
                  <span class="qr-badge" :class="badgeClass(record.status)">{{ record.status }}</span>
                  <div v-if="record.issues.length" class="qr-issues">{{ record.issues.join('；') }}</div>
                </td>
                <td class="row-actions">
                  <button
                    v-if="record.status === '待核认' || record.status === '已核认'"
                    class="link"
                    type="button"
                    :data-testid="`plot-ack-${record.quadratCode}`"
                    @click="doAck(record.key)"
                  >
                    样方核认
                  </button>
                  <button
                    v-if="record.status === '已核认'"
                    class="link qr-post-link"
                    type="button"
                    :data-testid="`plot-post-${record.quadratCode}`"
                    @click="doPost(record.key)"
                  >
                    入账
                  </button>
                  <span v-if="record.status === '已入账'" class="qr-done-text">入账回执 {{ record.postingNo }}</span>
                  <span v-if="record.status === '待查'" class="qr-muted-text">缺面积等待查</span>
                </td>
              </tr>
              <tr v-if="!assoc.records.length">
                <td colspan="7" class="empty-state">该地块暂未关联样方接收回执</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>

      <h4 class="qr-pending-title" data-testid="pending-title">尚需人工确认的样方来源（地块不明）</h4>
      <p class="qr-hint">
        这些样方来自已接收文件，但文件中的地块编号无法核验。编号更正只建立「旧编号 → 新编号」别名，
        <strong>不会因为来源手机或小队相同就把它们自动绑到某个地块</strong>；请逐个人工确认归属。
      </p>
      <div class="table-scroll">
        <table class="data-table" data-testid="pending-sources-table">
          <thead>
            <tr>
              <th>样方编号</th>
              <th>茬 / 队</th>
              <th>文件中的地块编号</th>
              <th>来源手机 / 设备</th>
              <th>来源文件 / 回执</th>
              <th>原始面积 / 重量</th>
              <th>状态</th>
              <th>人工确认归属</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="record in pending" :key="record.key" :data-testid="`pending-row-${record.quadratCode}`">
              <td><code class="qr-code">{{ record.quadratCode }}</code></td>
              <td>{{ record.season || '—' }} / {{ record.team || '—' }}</td>
              <td><code class="qr-code">{{ record.plotRef || '（文件未填）' }}</code></td>
              <td>{{ record.sourceDeviceId || '—' }}</td>
              <td>
                {{ record.sourceFileName || '—' }}<br />
                <small>{{ record.receiptNos.join('、') || '—' }}</small>
              </td>
              <td class="qr-measure">
                {{ formatMeasure(record.area) }}<br />{{ formatMeasure(record.weight) }}
              </td>
              <td><span class="qr-badge qr-badge-地块不明">{{ record.status }}</span></td>
              <td class="row-actions">
                <select
                  v-model.number="bindPlot[record.key]"
                  class="qr-bind-select"
                  :data-testid="`pending-bind-select-${record.quadratCode}`"
                  aria-label="选择归属地块"
                >
                  <option :value="0" disabled>选择地块…</option>
                  <option v-for="plot in plots" :key="plot.id" :value="plot.id">
                    {{ plot['地块编号'] }} / {{ plot['登记编号'] }}
                  </option>
                </select>
                <button class="link" type="button" :data-testid="`pending-bind-${record.quadratCode}`" @click="doBind(record.key)">
                  确认归属
                </button>
              </td>
            </tr>
            <tr v-if="!pending.length">
              <td colspan="8" class="empty-state" data-testid="pending-empty">没有尚需人工确认的样方来源</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-if="notice" class="qr-notice" :class="notice.ok ? 'is-ok' : 'is-err'" role="status" data-testid="plot-link-message">
        {{ notice.text }}
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'

import { quadratReceipt } from '@/api/quadrat-service'
import PlotNumberCorrection from '@/components/PlotNumberCorrection.vue'
import {
  formatMeasure,
  type EnrichedBinding,
  type PlotAssociation,
  type QuadratReceptionService,
  type QuadratRecord,
  type QuadratStatus,
} from '@/domain/quadrat-receipt'

const props = withDefaults(defineProps<{ service?: QuadratReceptionService; showCorrection?: boolean }>(), {
  showCorrection: false,
})
const svc: QuadratReceptionService = props.service ?? quadratReceipt

const notice = ref<{ ok: boolean; text: string } | null>(null)
const associations = ref<PlotAssociation[]>(svc.plotAssociations())
const pending = ref<QuadratRecord[]>(svc.pendingManualSources())
const enriched = ref<Array<QuadratRecord & { binding: EnrichedBinding }>>(svc.enrichedRecords())
const bindPlot = reactive<Record<string, number>>({})

const plots = computed(() => associations.value.map((item) => item.plot))

function refresh(): void {
  associations.value = svc.plotAssociations()
  pending.value = svc.pendingManualSources()
  enriched.value = svc.enrichedRecords()
}

function showNotice(ok: boolean, text: string): void {
  notice.value = { ok, text }
}

function badgeClass(status: QuadratStatus): string {
  return `qr-badge-${status}`
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}

function bindingOf(key: string): EnrichedBinding {
  return enriched.value.find((item) => item.key === key)?.binding ?? {
    plot: null,
    oldNumber: null,
    match: 'none',
    label: '地块未核验',
  }
}

function doAck(key: string): void {
  const result = svc.acknowledgeQuadrat(key, '地块档案核认')
  showNotice(result.ok, result.message)
  refresh()
}

function doPost(key: string): void {
  const result = svc.postQuadrat(key, '地块档案入账')
  showNotice(result.ok, result.message)
  refresh()
}

function doBind(key: string): void {
  const plotId = Number(bindPlot[key] ?? 0)
  if (!plotId) {
    showNotice(false, '请先选择要归属的地块')
    return
  }
  const result = svc.assignUnknownPlot(key, plotId, '地块档案')
  showNotice(result.ok, result.message)
  refresh()
}

let unsubscribe: (() => void) | undefined
onMounted(() => {
  refresh()
  unsubscribe = svc.subscribe(refresh)
})
onUnmounted(() => unsubscribe?.())
</script>

<style scoped>
.qr-plot-link {
  margin: 16px 0 24px;
}
.qr-correction-slot {
  margin-bottom: 14px;
}
.qr-card {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 12px;
  padding: 16px 18px;
  box-shadow: 0 1px 2px rgb(23 60 50 / 0.04);
}
.qr-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.qr-card-head h3 {
  margin: 0;
  font-size: 16px;
  color: #163e32;
}
.qr-goto-console {
  font-size: 13px;
  white-space: nowrap;
}
.qr-hint {
  margin: 6px 0 14px;
  font-size: 12px;
  line-height: 1.8;
  color: var(--muted, #50665e);
}
.qr-plot-block {
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 14px;
  background: #fbfdfa;
}
.qr-plot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 16px;
  font-size: 13px;
  margin-bottom: 10px;
}
.qr-plot-code {
  font-size: 16px;
  color: #163e32;
}
.qr-plot-status,
.qr-plot-count {
  color: var(--muted, #50665e);
  font-size: 12px;
}
.qr-oldnos {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-bottom: 10px;
  font-size: 12px;
}
.qr-oldnos-label {
  color: #8a5a00;
}
.qr-oldno-chip,
.qr-oldno {
  display: inline-block;
  background: #fff4e0;
  border: 1px solid #ecd0a0;
  color: #8a5a00;
  border-radius: 6px;
  padding: 2px 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}
.qr-pending-title {
  margin: 18px 0 4px;
  font-size: 15px;
  color: #b42318;
}
.qr-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: #eef2f7;
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 12px;
}
.qr-measure {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.qr-badge {
  display: inline-block;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  line-height: 1.6;
  white-space: nowrap;
  border: 1px solid transparent;
}
.qr-badge-待核认 {
  background: #e8eefc;
  color: #274690;
  border-color: #c9d8f5;
}
.qr-badge-待查 {
  background: #fdf1e3;
  color: #9a4b08;
  border-color: #f3d6b4;
}
.qr-badge-地块不明 {
  background: #fdeceb;
  color: #b42318;
  border-color: #f3c2be;
}
.qr-badge-已核认 {
  background: #e6f4ea;
  color: #1d5a32;
  border-color: #bfe0b8;
}
.qr-badge-已入账 {
  background: #dce9cc;
  color: #163e32;
  border-color: #b9d2a3;
}
.qr-issues {
  color: #b45309;
  font-size: 12px;
  margin-top: 2px;
}
.qr-row-actions {
  flex-wrap: wrap;
}
.qr-bind-select {
  min-width: 120px;
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 4px 6px;
  font-size: 12px;
  background: #fff;
}
.qr-post-link {
  color: #175849;
  font-weight: 700;
}
.qr-done-text {
  color: #1d5a32;
  font-size: 12px;
}
.qr-muted-text {
  color: var(--muted, #50665e);
  font-size: 12px;
}
.qr-notice {
  margin: 12px 0 0;
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.5;
}
.qr-notice.is-ok {
  background: #e7f3e4;
  color: #1d5a32;
  border: 1px solid #bfe0b8;
}
.qr-notice.is-err {
  background: #fdeceb;
  color: #b42318;
  border: 1px solid #f3c2be;
}
</style>
