<template>
  <div class="compose-row">
    <button
      type="button"
      class="speed-btn"
      :aria-label="t('messages.playbackSpeedAria', { speed: story.playbackSpeed })"
      @click="story.cyclePlaybackSpeed()"
    >
      {{ story.playbackSpeed }}x
    </button>
    <div class="input-bar" :class="{ populated: hasText }">
      <span v-if="!hasText" class="compose-placeholder">{{
        t('messages.composePlaceholder')
      }}</span>
      <template v-else>
        <span class="compose-text">{{ text }}</span>
        <span class="send-chrome" aria-hidden="true">
          <q-icon name="arrow_upward" size="16px" />
        </span>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useStoryStore } from '@/engine/stores/story'

// Shared SMS/DM/custom-app footer chrome: speed cycle on the left of the
// typing margin, iMessage-like "Message" placeholder when empty, and a
// decorative (disabled) up-arrow send affordance only when compose text is
// actually populated. The arrow never sends — real replies still go through
// choice buttons / makeChoice().
const props = defineProps({
  text: { type: String, default: '' },
})

const story = useStoryStore()
const { t } = useI18n()
const hasText = computed(() => Boolean((props.text || '').trim()))
</script>

<style scoped>
.compose-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.speed-btn {
  flex-shrink: 0;
  min-width: 36px;
  height: 36px;
  padding: 0 8px;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #2e2e3d;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease,
    transform 0.12s ease;
}

.speed-btn:hover {
  background: #3a3a4d;
  color: #fff;
}

.speed-btn:active {
  transform: scale(0.96);
}

.input-bar {
  flex: 1;
  min-width: 0;
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-radius: 18px;
  background: #2e2e3d;
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.4);
  font-size: 14px;
  line-height: 1.3;
}

.input-bar.populated {
  color: #fff;
}

.compose-placeholder {
  flex: 1;
  text-align: left;
}

.compose-text {
  flex: 1;
  min-width: 0;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-chrome {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--phone-accent, #4c8bf5);
  color: #fff;
  opacity: 0.55;
  pointer-events: none;
}
</style>
