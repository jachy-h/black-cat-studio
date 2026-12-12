<script setup lang="ts">
import { computed } from 'vue'
import type { ResolvedRegion } from '../../packages/animation-core/anatomy'

const props = defineProps<{ regions: ResolvedRegion[]; selected: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const current = computed(() => props.regions.find(item => item.region.id === props.selected))
const parent = computed(() => props.regions.find(item => item.region.id === current.value?.region.parent))
const kinds = { rigid: '刚性', flexible: '柔性', expression: '表情', control: '控制' }
const strategies = { transform: '部件变换', skin: '路径蒙皮', curve: '曲线变形', morph: '表情形变', target: '控制点' }
</script>

<template>
 <section class="anatomy-inspector" aria-label="身体区域">
  <label class="stack">
   身体区域
   <select :value="selected" @change="emit('select', ($event.target as HTMLSelectElement).value)">
    <option v-for="{ region } in regions" :key="region.id" :value="region.id">{{ region.name }}</option>
   </select>
  </label>
  <dl v-if="current">
   <dt>区域 ID</dt><dd>{{ current.region.id }}</dd>
   <dt>类型</dt><dd>{{ kinds[current.region.kind] }}</dd>
   <dt>解剖父级</dt><dd>{{ parent?.region.name ?? '—' }}</dd>
   <dt>图形部件</dt><dd>{{ current.geometry?.id ?? '—' }}</dd>
   <dt>图形父级</dt><dd>{{ current.geometry?.parent ?? '—' }}</dd>
   <dt>绘制层</dt><dd>{{ current.geometry?.z ?? '—' }}</dd>
   <dt>锚点</dt><dd>{{ current.anchor.join(', ') }}</dd>
   <dt>旋转中心</dt><dd>{{ current.pivot.join(', ') }}</dd>
   <dt>变形策略</dt><dd>{{ strategies[current.region.deformation] }}</dd>
  </dl>
 </section>
</template>
