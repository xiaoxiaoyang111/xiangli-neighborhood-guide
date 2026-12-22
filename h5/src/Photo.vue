<script setup lang="ts">
import atlas from '../../assets/city-atlas.png'
defineProps<{ index: number; name?: string }>()
</script>

<template>
  <div v-if="index >= 0" class="photo" :role="name ? 'img' : undefined" :aria-label="name" :aria-hidden="!name"
       :style="{ backgroundImage: 'url(' + atlas + ')', backgroundPosition: ((index % 3) * 50) + '% ' + (index >= 3 ? '100%' : '0%') }"></div>
  <div v-else class="photo photo-empty" aria-hidden="true">
    <svg width="31" height="31" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
      <path d="M4 10v10h16V10M3 10l2-6h14l2 6M3 10h18M9 20v-6h6v6" />
    </svg>
  </div>
</template>
