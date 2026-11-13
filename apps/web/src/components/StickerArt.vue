<script setup lang="ts">
import { computed, useId } from 'vue';
import { getSticker } from '@chat/contracts/stickers';
const props = defineProps<{ id: string; compact?: boolean }>();
const sticker = computed(() => getSticker(props.id));
const uid = useId().replaceAll(':', '');
</script>
<template>
  <span v-if="sticker" :class="['sticker-art', `sticker-${id}`, { compact }]" role="img" :aria-label="sticker.label">
    <span class="sticker-ground"></span>
    <svg class="sticker-character" viewBox="0 0 160 160" aria-hidden="true">
      <defs>
        <radialGradient :id="`${uid}-body`" cx="30%" cy="22%" r="90%">
          <stop offset="0" stop-color="white" /><stop offset="0.3" :stop-color="sticker.color" />
          <stop offset="1" :stop-color="sticker.color" stop-opacity="0.8" />
        </radialGradient>
        <linearGradient :id="`${uid}-shine`" x2="0.7" y2="1"><stop stop-color="white" stop-opacity="0.8"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
        <filter :id="`${uid}-depth`" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="2" dy="7" stdDeviation="4" flood-color="#302043" flood-opacity="0.2"/></filter>
      </defs>
      <g :filter="`url(#${uid}-depth)`">
        <path v-if="id === 'hello' || id === 'bye'" d="M111 78 Q134 39 142 51 Q151 64 125 92" :fill="sticker.color" />
        <path v-if="id === 'hug'" d="M35 88 Q5 70 13 100 Q20 119 52 111 M124 87 Q155 70 147 100 Q138 119 108 111" :fill="sticker.color" />
        <rect x="29" y="32" width="104" height="104" rx="42" :fill="`url(#${uid}-body)`" />
        <ellipse cx="59" cy="47" rx="22" ry="8" :fill="`url(#${uid}-shine)`" transform="rotate(-20 59 47)" />
        <ellipse cx="49" cy="91" rx="10" ry="6" fill="#f16b8d" opacity="0.4"/><ellipse cx="113" cy="91" rx="10" ry="6" fill="#f16b8d" opacity="0.4"/>
        <g fill="#342c48" stroke="#342c48" stroke-width="4" stroke-linecap="round">
          <template v-if="id === 'hehe' || id === 'yes' || id === 'thanks'"><path d="M49 77 Q59 62 68 77 M94 77 Q103 62 112 77" fill="none"/></template>
          <template v-else-if="id === 'sleepy'"><path d="M49 78 Q59 85 69 78 M94 78 Q104 85 114 78" fill="none"/></template>
          <template v-else-if="id === 'cool'"><rect x="43" y="65" width="34" height="23" rx="8"/><rect x="87" y="65" width="34" height="23" rx="8"/><path d="M76 71 H88"/></template>
          <template v-else-if="id === 'love'"><path d="M48 72 C42 59 64 56 65 69 C78 53 87 74 65 88 Z M96 72 C90 59 112 56 113 69 C126 53 135 74 113 88 Z" fill="#d9497f" stroke="none" transform="translate(-6 0)"/></template>
          <template v-else><ellipse cx="59" cy="76" rx="5" ry="8"/><ellipse cx="104" cy="76" rx="5" ry="8"/></template>
          <ellipse v-if="id === 'wow' || id === 'oops'" cx="82" cy="102" rx="10" ry="13"/>
          <path v-else-if="id === 'hehe' || id === 'party'" d="M64 95 Q82 124 100 95 Z"/>
          <path v-else-if="id === 'sleepy'" d="M76 101 Q82 96 89 101" fill="none"/>
          <path v-else d="M67 99 Q82 113 97 99" fill="none"/>
        </g>
        <path v-if="id === 'party'" d="M44 36 L76 6 L102 35 Z" fill="#9879e9"/><circle v-if="id === 'party'" cx="76" cy="9" r="6" fill="#ffd670"/>
      </g>
      <g class="sticker-spark" :fill="id === 'love' ? '#e85f94' : '#b08adf'">
        <path v-if="id === 'love' || id === 'hug'" d="M124 32 C113 16 133 10 138 22 C151 10 161 30 138 43 Z"/>
        <path v-else d="M132 17 L136 27 L146 31 L136 35 L132 45 L128 35 L118 31 L128 27 Z"/>
      </g>
      <text v-if="id === 'sleepy'" x="114" y="33" fill="#7865ac" font-size="26" font-weight="800">z</text>
    </svg>
    <span class="sticker-caption">{{ sticker.label }}</span>
  </span>
</template>
