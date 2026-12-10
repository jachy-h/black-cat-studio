<script setup lang="ts">
defineProps<{name:string; size?:number}>()
const icons: Record<string,string> = {
  edit:'M13 20h8 M16 4l4 4 M4 20l4-1L21 6l-4-4L4 15z',
  image:'M3 4h18v16H3z M3 16l5-5 4 4 3-3 6 6 M15 8h.1',
  graph:'M6 7h12 M6 7v10h12 M3 4h6v6H3z M15 4h6v6h-6z M15 14h6v6h-6z',
  spark:'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
  undo:'M9 5L4 10l5 5 M4 10h10a5 5 0 010 10',
  redo:'M15 5l5 5-5 5 M20 10H10a5 5 0 000 10',
  save:'M5 3h13l3 3v15H3V3z M7 3v6h10V3 M7 21v-7h10v7',
  upload:'M4 16v4h16v-4 M12 16V4 M7 9l5-5 5 5',
  download:'M4 16v4h16v-4 M12 4v12 M7 11l5 5 5-5',
  chevron:'M9 6l6 6-6 6',
  down:'M6 9l6 6 6-6',
  plus:'M12 5v14 M5 12h14',
  minus:'M5 12h14',
  search:'M16 16l4 4 M18 11a7 7 0 11-14 0 7 7 0 0114 0z',
  layers:'M12 3l9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  loop:'M18 2l4 4-4 4 M22 6H7a4 4 0 00-4 4 M6 22l-4-4 4-4 M2 18h15a4 4 0 004-4',
  pulse:'M2 12h5l3-7 4 14 3-7h5',
  arrow:'M3 12h17 M14 6l6 6-6 6',
  eye:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  ghost:'M4 20v-8a8 8 0 0116 0v8l-4-3-4 3-4-3-4 3z M9 11h.1 M15 11h.1',
  cursor:'M4 3l15 9-7 1-3 7z',
  move:'M12 3v18 M3 12h18 M9 6l3-3 3 3 M9 18l3 3 3-3 M6 9l-3 3 3 3 M18 9l3 3-3 3',
  scale:'M3 15h6v6H3z M8 10V4h12v12h-6 M10 14l6-6 M12 8h4v4',
  rotate:'M19 9a7 7 0 1 0 .5 5 M19 4v5h-5',
  hand:'M6 11V6a1.5 1.5 0 013 0v5-7a1.5 1.5 0 013 0v7-6a1.5 1.5 0 013 0v6-4a1.5 1.5 0 013 0v8a6 6 0 01-11 4l-4-6a1.5 1.5 0 012-2l1 1z',
  grid:'M4 4h16v16H4z M4 12h16 M12 4v16',
  cross:'M12 2v5 M12 17v5 M2 12h5 M17 12h5 M16 12a4 4 0 11-8 0 4 4 0 018 0z',
  maximize:'M8 4H4v4 M16 4h4v4 M4 16v4h4 M20 16v4h-4',
  play:'M8 5l12 7-12 7z',
  pause:'M8 5v14 M16 5v14',
  stop:'M6 6h12v12H6z',
  first:'M5 5v14 M19 5l-11 7 11 7z',
  last:'M19 5v14 M5 5l11 7-11 7z',
  box:'M5 5h14v14H5z M9 9h6v6H9z',
  sliders:'M4 6h7 M15 6h5 M4 12h2 M10 12h10 M4 18h11 M19 18h1 M11 4v4 M6 10v4 M15 16v4',
  diamond:'M12 3l9 9-9 9-9-9z',
  more:'M5 12h.1 M12 12h.1 M19 12h.1',
  check:'M5 12l4 4L19 6',
  close:'M6 6l12 12 M6 18L18 6',
  copy:'M8 8h12v12H8z M16 8V4H4v12h4',
  trash:'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  chevrons:'M5 9l3 3-3 3 M19 9l-3 3 3 3',
  keyboard:'M3 6h18v12H3z M6 10h.1 M10 10h.1 M14 10h.1 M18 10h.1 M8 14h8',
}
</script>

<template>
  <svg :width="size ?? 17" :height="size ?? 17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="icons[name] ?? icons.box" :class="{ 'filled-icon': name === 'play' || name === 'stop' }"/>
  </svg>
</template>
