<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <q-card class="import-card">
      <q-card-section>
        <div class="text-subtitle1">{{ t('importConversation.title') }}</div>
        <div class="hint">{{ t('importConversation.hint') }}</div>
      </q-card-section>

      <q-card-section class="q-pt-none">
        <q-btn-toggle
          dense
          no-caps
          class="mode-toggle"
          :model-value="mode"
          :options="modeOptions"
          @update:model-value="(v) => (mode = v)"
        />
        <q-input
          dense
          outlined
          type="textarea"
          autogrow
          class="q-mt-md paste-input"
          :label="t('importConversation.pasteLabel')"
          :placeholder="t('importConversation.pastePlaceholder')"
          v-model="paste"
        />
      </q-card-section>

      <q-card-actions align="right">
        <q-btn flat :label="t('common.cancel')" v-close-popup />
        <q-btn
          flat
          color="primary"
          :label="t('importConversation.import')"
          :disable="!paste.trim()"
          @click="runImport"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Notify } from 'quasar'
import { useStoryStore } from '@/engine/stores/story'
import { serializeContacts } from '@/project/serializeChapter'
import { importConversation } from '@/editor/utils/importConversation'
import { useEditorI18n } from '@/editor/i18n'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'imported'])

const { t } = useEditorI18n()
const story = useStoryStore()

const mode = ref('sms')
const paste = ref('')

const modeOptions = computed(() => [
  { label: t('importConversation.modeSms'), value: 'sms' },
  { label: t('importConversation.modeDm'), value: 'dm' },
])

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      paste.value = ''
      mode.value = 'sms'
    }
  },
)

async function persistContactsIfNeeded(createdContacts) {
  if (!createdContacts.length) return
  const rootPath = story.project?.rootPath
  if (!rootPath || !window.storieAPI?.saveContacts) return
  await window.storieAPI.saveContacts({
    rootPath,
    source: serializeContacts(story.project.contacts),
  })
}

async function runImport() {
  const result = importConversation({
    text: paste.value,
    mode: mode.value,
    contacts: story.project.contacts,
  })

  if (result.error === 'empty') {
    Notify.create({ type: 'warning', message: t('importConversation.emptyPaste') })
    return
  }
  if (result.error === 'noNpc') {
    Notify.create({ type: 'warning', message: t('importConversation.needNpc') })
    return
  }

  try {
    await persistContactsIfNeeded(result.createdContacts)
  } catch (err) {
    Notify.create({
      type: 'negative',
      message: err?.message || String(err),
    })
    return
  }

  emit('imported', result.entries)
  emit('update:modelValue', false)

  const created = result.createdContacts.length
  Notify.create({
    type: 'positive',
    message:
      created > 0
        ? t('importConversation.successWithContacts', {
            n: result.entries.length,
            c: created,
          })
        : t('importConversation.success', { n: result.entries.length }),
  })
}
</script>

<style scoped>
.import-card {
  min-width: min(520px, 92vw);
  background: var(--color-surface);
  color: var(--color-text);
}

.hint {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  line-height: 1.45;
}

.mode-toggle {
  width: 100%;
}

.paste-input :deep(textarea) {
  min-height: 180px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}
</style>
