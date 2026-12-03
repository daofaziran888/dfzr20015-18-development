<template>
  <section class="qr-console" data-testid="quadrat-console">
    <div class="qr-flow" aria-label="业务流程">
      <span>文件接收</span><i>→</i><span>核验地块</span><i>→</i><span>样方接收回执</span><i>→</i><span>样方核认</span><i>→</i><span>入账回执（每茬每队每号一次）</span>
    </div>

    <!-- ① 文件接收 -->
    <div class="qr-card" data-testid="qr-intake-card">
      <div class="qr-card-head">
        <h3>① 接收另一支小队手机的同批样方称重文件</h3>
        <span class="qr-tag">支持 CSV / JSON</span>
      </div>
      <div class="qr-intake-grid">
        <label class="qr-file-picker">
          <input
            ref="fileInputRef"
            type="file"
            accept=".csv,.txt,.json,text/csv,application/json"
            data-testid="quadrat-file-input"
            @change="handleFileChange"
          />
          <span class="qr-file-hint">选择手机导出的称重文件（也可在下方粘贴内容）</span>
        </label>
        <div class="qr-meta-grid">
          <label>
            <span>来源手机 / 设备（可选）</span>
            <input v-model="deviceId" type="text" data-testid="quadrat-source-device" placeholder="如 PHONE-B-07" />
          </label>
          <label>
            <span>茬（可选）</span>
            <input v-model="season" type="text" data-testid="quadrat-season" placeholder="如 2026晚稻" />
          </label>
          <label>
            <span>小队（可选）</span>
            <input v-model="team" type="text" data-testid="quadrat-team" placeholder="如 第二小队" />
          </label>
        </div>
      </div>
      <details class="qr-paste">
        <summary>没有文件？粘贴 CSV / JSON 内容接收</summary>
        <textarea
          v-model="pasteText"
          rows="6"
          data-testid="quadrat-paste"
          placeholder="样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机&#10;QF-01,PLOT-0001,2026晚稻,第二小队,6.67,平方米,12.34,千克,PHONE-B-07"
        ></textarea>
      </details>
      <div class="qr-actions">
        <button class="btn primary" type="button" data-testid="quadrat-paste-submit" :disabled="busy" @click="submitPaste">
          {{ busy ? '接收中…' : '接收文件并生成回执' }}
        </button>
        <button class="btn" type="button" data-testid="quadrat-demo" @click="fillDemo">填入场景示例文件</button>
      </div>
      <p v-if="notice" class="qr-notice" :class="notice.ok ? 'is-ok' : 'is-err'" role="status" data-testid="quadrat-message">
        {{ notice.text }}
      </p>
      <p class="qr-hint">
        文件里的面积、重量原始数值与原始单位（平方米 / 亩 / 公顷 / 千克 / 克 / 斤 等）都会原样保留，不做换算；
        缺面积的样方自动进入「待查」；核验不到地块的样方进入「地块不明」，需人工确认归属。
      </p>
    </div>

    <!-- 统计 -->
    <div class="stat-row qr-stats" data-testid="quadrat-stats">
      <article class="stat-card"><span class="stat-label">样方接收回执</span><strong class="stat-value">{{ state.receipts.length }}</strong></article>
      <article class="stat-card"><span class="stat-label">样方记录</span><strong class="stat-value">{{ state.records.length }}</strong></article>
      <article class="stat-card"><span class="stat-label">待查</span><strong class="stat-value qr-num-warn">{{ countStatus('待查') }}</strong></article>
      <article class="stat-card"><span class="stat-label">地块不明待确认</span><strong class="stat-value qr-num-warn">{{ countStatus('地块不明') }}</strong></article>
      <article class="stat-card"><span class="stat-label">已核认（未入账）</span><strong class="stat-value">{{ countAcknowledgedNotPosted }}</strong></article>
      <article class="stat-card"><span class="stat-label">已入账</span><strong class="stat-value qr-num-ok">{{ state.postings.length }}</strong></article>
    </div>

    <!-- ② 接收回执 -->
    <div class="qr-card">
      <div class="qr-card-head">
        <h3>② 样方接收回执</h3>
        <span class="qr-hint-inline">同一旧文件每次重投都会追加一张回执，但样方记录按「茬 + 队 + 样方编号合并</span>
      </div>
      <p v-if="!state.receipts.length" class="empty-state" data-testid="receipt-empty">尚未接收任何样方文件</p>
      <article
        v-for="receipt in [...state.receipts].reverse()"
        :key="receipt.receiptNo"
        class="qr-receipt"
        :data-testid="`receipt-card-${receipt.receiptNo}`"
      >
        <header class="qr-receipt-head">
          <strong class="qr-receipt-no" data-testid="receipt-no">{{ receipt.receiptNo }}</strong>
          <span class="qr-receipt-file" data-testid="receipt-file">{{ receipt.fileName }}</span>
          <span>来源手机：<b>{{ receipt.sourceDeviceId || '—' }}</b></span>
          <span>茬：{{ receipt.season || '—' }}</span>
          <span>队：{{ receipt.team || '—' }}</span>
          <span>接收时间：{{ formatTime(receipt.receivedAt) }}</span>
        </header>
        <ul class="qr-receipt-items">
          <li v-for="item in receipt.delivered" :key="item.key" :data-testid="`receipt-item-${item.quadratCode}`">
            <code class="qr-code">{{ item.quadratCode }}</code>
            <span class="qr-badge" :class="badgeClass(item.status)">{{ item.status }}</span>
            <span :class="item.isNew ? 'qr-tag-new' : 'qr-tag-reuse'">{{ item.isNew ? '新建样方记录' : '重投合并已有记录' }}</span>
            <span v-if="!item.plotResolved" class="qr-warn-text">地块待人工确认</span>
          </li>
        </ul>
        <p class="qr-receipt-message">{{ receipt.message }}</p>
      </article>
    </div>

    <!-- ③ 样方台账 -->
    <div class="qr-card">
      <div class="qr-card-head">
        <h3>③ 样方台账：核认与入账</h3>
        <span class="qr-hint-inline">一个样方编号在同一茬同一队重传时最多入账一次</span>
      </div>
      <div class="table-scroll">
        <table class="data-table qr-table">
          <thead>
            <tr>
              <th>样方编号</th>
              <th>茬</th>
              <th>队</th>
              <th>面积（原始单位保留）</th>
              <th>重量（原始单位保留）</th>
              <th>当前地块 / 登记编号</th>
              <th>旧编号</th>
              <th>来源手机 / 文件</th>
              <th>状态与原因</th>
              <th>回执 / 入账回执</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in enriched"
              :key="row.key"
              :data-testid="`quadrat-row-${row.quadratCode}`"
              :data-status="row.status"
            >
              <td><code class="qr-code">{{ row.quadratCode }}</code></td>
              <td>{{ row.season || '—' }}</td>
              <td>{{ row.team || '—' }}</td>
              <td class="qr-measure" data-testid="area-original">{{ formatMeasure(row.area) }}</td>
              <td class="qr-measure" data-testid="weight-original">{{ formatMeasure(row.weight) }}</td>
              <td>
                <div v-if="row.binding.plot" class="qr-plot-cell">
                  {{ row.binding.plot['地块编号'] }}<br /><small>{{ row.binding.plot['登记编号'] }}</small>
                </div>
                <span v-else class="qr-warn-text">未核验</span>
              </td>
              <td>
                <span v-if="row.binding.oldNumber" class="qr-oldno" data-testid="old-number">{{ row.binding.oldNumber }}</span>
                <span v-else>—</span>
              </td>
              <td>
                {{ row.sourceDeviceId || '—' }}<br />
                <small>{{ row.sourceFileName || '—' }}</small>
              </td>
              <td>
                <span class="qr-badge" :class="badgeClass(row.status)" data-testid="quadrat-status">{{ row.status }}</span>
                <div v-if="row.issues.length" class="qr-issues">{{ row.issues.join('；') }}</div>
              </td>
              <td class="qr-receipt-refs">
                <small>接收回执：{{ row.receiptNos.join('、') || '—' }}</small>
                <small v-if="row.postingNo" class="qr-posting-no" data-testid="posting-no">入账回执：{{ row.postingNo }}</small>
              </td>
              <td class="row-actions qr-row-actions">
                <button
                  v-if="row.status === '待核认' || row.status === '已核认'"
                  class="link"
                  type="button"
                  :data-testid="`ack-${row.quadratCode}`"
                  @click="doAck(row.key)"
                >
                  样方核认
                </button>
                <button
                  v-if="row.status === '已核认'"
                  class="link qr-post-link"
                  type="button"
                  :data-testid="`post-${row.quadratCode}`"
                  @click="doPost(row.key)"
                >
                  入账并生成入账回执
                </button>
                <span v-if="row.status === '地块不明'" class="qr-bind-group">
                  <select
                    v-model.number="bindPlot[row.key]"
                    class="qr-bind-select"
                    :data-testid="`bind-select-${row.quadratCode}`"
                    aria-label="选择归属地块"
                  >
                    <option :value="0" disabled>选择地块…</option>
                    <option v-for="plot in plots" :key="plot.id" :value="plot.id">
                      {{ plot['地块编号'] }} / {{ plot['登记编号'] }}
                    </option>
                  </select>
                  <button class="link" type="button" :data-testid="`bind-${row.quadratCode}`" @click="doBind(row.key)">
                    人工确认归属
                  </button>
                </span>
                <span v-if="row.status === '已入账'" class="qr-done-text">已入账</span>
                <span v-if="row.status === '待查'" class="qr-muted-text">待查中，暂不能核认</span>
                <span v-if="row.status === '待核认'" class="qr-muted-text">等待样方核认</span>
              </td>
            </tr>
            <tr v-if="!enriched.length">
              <td colspan="11" class="empty-state">还没有接收样方文件，请先选择手机发来的称重文件</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ④ 编号更正（抽成共享组件，地块档案页也可使用） -->
    <PlotNumberCorrection :service="svc" />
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
  type QuadratReceptionState,
  type QuadratStatus,
  type QuadratRecord,
} from '@/domain/quadrat-receipt'

const props = defineProps<{ service?: QuadratReceptionService }>()
const svc: QuadratReceptionService = props.service ?? quadratReceipt

const fileInputRef = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const pasteText = ref('')
const deviceId = ref('')
const season = ref('')
const team = ref('')
const notice = ref<{ ok: boolean; text: string } | null>(null)

const state = ref<QuadratReceptionState>(svc.snapshot())
const enriched = ref<Array<QuadratRecord & { binding: EnrichedBinding }>>(svc.enrichedRecords())
const associations = ref<PlotAssociation[]>(svc.plotAssociations())
const bindPlot = reactive<Record<string, number>>({})

const plots = computed(() => associations.value.map((item) => item.plot))

function refresh(): void {
  state.value = svc.snapshot()
  enriched.value = svc.enrichedRecords()
  associations.value = svc.plotAssociations()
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

function countStatus(status: QuadratStatus): number {
  return state.value.records.filter((record) => record.status === status).length
}

function countAcknowledgedNotPosted(): number {
  return state.value.records.filter((record) => record.status === '已核认' && !record.postingNo).length
}

const DEMO_CSV = [
  '样方编号,地块编号,茬,小队,面积,面积单位,重量,重量单位,来源手机,称重时间',
  'QF-DEMO-01,PLOT-0001,2026晚稻,第二小队,6.67,平方米,12.34,千克,PHONE-B-07,2026-12-02 09:10',
  'QF-DEMO-02,PLOT-0001,2026晚稻,第二小队,,,8.12,千克,PHONE-B-07,2026-12-02 09:15',
  'QF-DEMO-03,PLOT-UNKNOWN-9,2026晚稻,第二小队,0.18,公顷,3.45,千克,PHONE-B-07,2026-12-02 09:20',
].join('\n')

function fillDemo(): void {
  pasteText.value = DEMO_CSV
  if (!deviceId.value) deviceId.value = 'PHONE-B-07'
  if (!season.value) season.value = '2026晚稻'
  if (!team.value) team.value = '第二小队'
  showNotice(true, '已填入场景示例文件：含一条有效样方、一条缺面积样方和一条地块不明样方，点击「接收文件并生成回执」。')
}

async function submitContent(content: string, fileName: string): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const result = svc.receiveFile({
      fileName,
      content,
      sourceDeviceId: deviceId.value.trim() || undefined,
      season: season.value.trim() || undefined,
      team: team.value.trim() || undefined,
    })
    showNotice(result.ok, result.message)
    if (result.ok) refresh()
  } finally {
    busy.value = false
  }
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const content = await file.text()
    await submitContent(content, file.name)
  } catch (error) {
    showNotice(false, error instanceof Error ? error.message : '读取文件失败')
  } finally {
    input.value = ''
  }
}

function submitPaste(): void {
  if (!pasteText.value.trim()) {
    showNotice(false, '请先选择文件或粘贴文件内容')
    return
  }
  void submitContent(pasteText.value, '跨小队样方称重文件.csv')
}

function doAck(key: string): void {
  const result = svc.acknowledgeQuadrat(key, '接收人')
  showNotice(result.ok, result.message)
  refresh()
}

function doPost(key: string): void {
  const result = svc.postQuadrat(key, '接收人')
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
.qr-console {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 16px 0 24px;
}
.qr-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  background: #e6ede7;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 13px;
  color: #344e40;
}
.qr-flow i {
  font-style: normal;
  color: #708c70;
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
  align-items: baseline;
  gap: 10px;
  justify-content: space-between;
  margin-bottom: 12px;
}
.qr-card-head h3 {
  margin: 0;
  font-size: 16px;
  color: #163e32;
}
.qr-tag {
  font-size: 12px;
  background: #dce9cc;
  color: #163e32;
  border-radius: 999px;
  padding: 2px 10px;
}
.qr-hint-inline {
  font-size: 12px;
  color: var(--muted, #50665e);
}
.qr-intake-grid {
  display: grid;
  grid-template-columns: minmax(260px, 1.4fr) minmax(280px, 1fr);
  gap: 14px;
}
.qr-file-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1.5px dashed #9eafa4;
  border-radius: 10px;
  padding: 16px;
  background: #f7faf6;
}
.qr-file-picker input[type='file'] {
  font-size: 13px;
}
.qr-file-hint {
  font-size: 12px;
  color: var(--muted, #50665e);
}
.qr-meta-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.qr-meta-grid label,
.qr-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted, #50665e);
  min-width: 0;
}
.qr-meta-grid input,
.qr-field input,
.qr-field select,
.qr-bind-select {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  background: #fff;
  min-width: 0;
  width: 100%;
}
.qr-paste {
  margin-top: 12px;
  font-size: 13px;
}
.qr-paste summary {
  cursor: pointer;
  color: #175849;
  padding: 4px 0;
}
.qr-paste textarea {
  width: 100%;
  margin-top: 8px;
  border: 1px solid #9eafa4;
  border-radius: 8px;
  padding: 10px;
  font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.qr-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.qr-notice {
  margin: 10px 0 0;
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
.qr-hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--muted, #50665e);
}
.qr-stats {
  margin: 0;
}
.qr-num-warn {
  color: #b45309;
}
.qr-num-ok {
  color: #1d5a32;
}
.qr-receipt {
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 10px;
  background: #fbfdfa;
}
.qr-receipt-head {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  align-items: baseline;
  font-size: 12px;
  color: var(--muted, #50665e);
}
.qr-receipt-no {
  font-size: 14px;
  color: #163e32;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.qr-receipt-file {
  color: #192e27;
  font-weight: 600;
}
.qr-receipt-items {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.qr-receipt-items li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.qr-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: #eef2f7;
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 12px;
}
.qr-newcode {
  background: #e7f3e4;
  color: #1d5a32;
}
.qr-tag-new {
  font-size: 12px;
  color: #1d5a32;
}
.qr-tag-reuse {
  font-size: 12px;
  color: #8a5a00;
}
.qr-warn-text {
  color: #b45309;
  font-size: 12px;
}
.qr-receipt-message {
  margin: 8px 0 0;
  font-size: 12px;
  color: #344e40;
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
.qr-measure {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.qr-oldno {
  display: inline-block;
  background: #fff4e0;
  border: 1px solid #ecd0a0;
  color: #8a5a00;
  border-radius: 6px;
  padding: 1px 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}
.qr-receipt-refs {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 12em;
}
.qr-posting-no {
  color: #1d5a32;
  font-weight: 600;
}
.qr-row-actions {
  min-width: 15em;
  align-content: flex-start;
}
.qr-bind-select {
  width: auto;
  min-width: 120px;
  padding: 4px 6px;
  font-size: 12px;
}
.qr-bind-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.qr-plot-cell small {
  color: var(--muted, #50665e);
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
.qr-correct-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  align-items: end;
}
.qr-correct-form .btn {
  min-height: 38px;
}
.qr-changes {
  margin-top: 14px;
}
@media (max-width: 860px) {
  .qr-intake-grid {
    grid-template-columns: 1fr;
  }
  .qr-meta-grid {
    grid-template-columns: 1fr;
  }
  .qr-row-actions {
    min-width: 0;
  }
}
</style>
