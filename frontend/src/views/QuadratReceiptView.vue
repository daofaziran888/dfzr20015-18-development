<template>
  <section class="page qr-page" data-testid="quadrat-page">
    <header class="page-head">
      <div>
        <h2>样方接收回执</h2>
        <p class="page-desc">
          收割测产 · 跨小队样方称重文件接收：导入另一支小队手机发来的文件，核验地块并生成样方接收回执；
          保留面积与重量原始单位，缺面积进入待查，核认后按「同一茬同一队同样方号最多入账一次」办理入账。
        </p>
      </div>
    </header>
    <QuadratReceiptConsole />
    <PlotQuadratLinkPanel />
  </section>
</template>

<script setup lang="ts">
import QuadratReceiptConsole from '@/components/QuadratReceiptConsole.vue'
import PlotQuadratLinkPanel from '@/components/PlotQuadratLinkPanel.vue'
</script>
