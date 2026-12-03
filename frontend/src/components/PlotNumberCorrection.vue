<template>
  <div class="qr-card qr-correction" data-testid="plot-number-correction">
    <div class="qr-card-head">
      <h3>管理员提交地块编号更正</h3>
      <span class="qr-hint-inline">旧编号保留为别名；旧文件重投仍能核对到当前地块，且不会把来源相同但地块不明的文件误绑过来</span>
    </div>
    <form class="qr-correct-form" data-testid="correction-form" @submit.prevent="submitCorrection">
      <label class="qr-field">
        <span>地块</span>
        <select v-model="correctionPlotId" data-testid="correction-plot" @change="syncCorrectionOld">
          <option value="" disabled>选择地块档案…</option>
          <option v-for="assoc in associations" :key="assoc.plot.id" :value="assoc.plot.id">
            {{ assoc.plot['地块编号'] }}（当前{{ correctionField }}：{{ assoc.plot[correctionField] || '空' }}）
          </option>
        </select>
      </label>
      <label class="qr-field">
        <span>更正字段</span>
        <select v-model="correctionField" data-testid="correction-field" @change="syncCorrectionOld">
          <option value="登记编号">登记编号</option>
          <option value="地块编号">地块编号</option>
        </select>
      </label>
      <label class="qr-field">
        <span>旧编号（旧文件里的编号）</span>
        <input v-model="correctionOld" type="text" data-testid="correction-old" placeholder="默认取地块当前编号" />
      </label>
      <label class="qr-field">
        <span>新编号</span>
        <input v-model="correctionNew" type="text" data-testid="correction-new" placeholder="更正后的编号" />
      </label>
      <label class="qr-field">
        <span>操作人</span>
        <input v-model="correctionOperator" type="text" data-testid="correction-operator" />
      </label>
      <button class="btn primary" type="submit" data-testid="correction-submit">提交编号更正</button>
    </form>
    <p v-if="notice" class="qr-notice" :class="notice.ok ? 'is-ok' : 'is-err'" role="status" data-testid="correction-message">
      {{ notice.text }}
    </p>
    <div v-if="state.numberChanges.length" class="table-scroll qr-changes">
      <table class="data-table">
        <thead>
          <tr><th>地块</th><th>字段</th><th>旧编号</th><th>新编号</th><th>操作人</th><th>说明</th><th>时间</th></tr>
        </thead>
        <tbody>
          <tr v-for="change in [...state.numberChanges].reverse()" :key="change.id" :data-testid="`change-${change.id}`">
            <td>{{ change.plotCode }}</td>
            <td>{{ change.field }}</td>
            <td><code class="qr-code">{{ change.oldNumber }}</code></td>
            <td><code class="qr-code qr-newcode">{{ change.newNumber }}</code></td>
            <td>{{ change.operator }}</td>
            <td>{{ change.reason }}</td>
            <td>{{ formatTime(change.changedAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

import { quadratReceipt } from '@/api/quadrat-service'
import type {
  PlotAssociation,
  QuadratReceptionService,
  QuadratReceptionState,
} from '@/domain/quadrat-receipt'

const props = defineProps<{ service?: QuadratReceptionService }>()
const svc: QuadratReceptionService = props.service ?? quadratReceipt

const notice = ref<{ ok: boolean; text: string } | null>(null)
const state = ref<QuadratReceptionState>(svc.snapshot())
const associations = ref<PlotAssociation[]>(svc.plotAssociations())
const correctionPlotId = ref<number | ''>('')
const correctionField = ref<'登记编号' | '地块编号'>('登记编号')
const correctionOld = ref('')
const correctionNew = ref('')
const correctionOperator = ref('管理员')

function refresh(): void {
  state.value = svc.snapshot()
  associations.value = svc.plotAssociations()
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}

function syncCorrectionOld(): void {
  if (correctionPlotId.value === '') {
    correctionOld.value = ''
    return
  }
  const assoc = associations.value.find((item) => item.plot.id === Number(correctionPlotId.value))
  correctionOld.value = assoc?.plot[correctionField.value] ?? ''
}

function submitCorrection(): void {
  if (correctionPlotId.value === '') {
    notice.value = { ok: false, text: '请选择要更正编号的地块' }
    return
  }
  if (!correctionNew.value.trim()) {
    notice.value = { ok: false, text: '请填写更正后的新编号' }
    return
  }
  const result = svc.correctPlotNumber({
    plotId: Number(correctionPlotId.value),
    field: correctionField.value,
    oldNumber: correctionOld.value.trim() || undefined,
    newNumber: correctionNew.value.trim(),
    operator: correctionOperator.value.trim() || '管理员',
    reason: '管理员提交编号更正',
  })
  notice.value = { ok: result.ok, text: result.message }
  if (result.ok) {
    correctionNew.value = ''
    refresh()
    syncCorrectionOld()
  } else {
    refresh()
  }
}

let unsubscribe: (() => void) | undefined
onMounted(() => {
  refresh()
  unsubscribe = svc.subscribe(refresh)
})
onUnmounted(() => unsubscribe?.())
</script>

<style scoped>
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
.qr-hint-inline {
  font-size: 12px;
  color: var(--muted, #50665e);
}
.qr-correct-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  align-items: end;
}
.qr-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted, #50665e);
  min-width: 0;
}
.qr-field input,
.qr-field select {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  background: #fff;
  min-width: 0;
  width: 100%;
}
.qr-correct-form .btn {
  min-height: 38px;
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
.qr-changes {
  margin-top: 14px;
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
</style>
