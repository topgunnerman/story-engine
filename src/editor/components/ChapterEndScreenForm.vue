<template>
  <q-expansion-item dense-toggle icon="flag_circle" class="panel">
    <template #header>
      <q-item-section avatar><q-icon name="flag_circle" /></q-item-section>
      <q-item-section>
        {{ t('chapterEndScreen.title') }}
        <FieldHelp :text="t('chapterEndScreen.help')" />
      </q-item-section>
    </template>
    <div class="panel-body">
      <div class="toggle-row">
        <q-toggle
          dense
          v-model="chapter.endScreen.showEndGameScreen"
          :label="t('chapterEndScreen.showEndGameScreen')"
        />
        <FieldHelp :text="t('chapterEndScreen.showEndGameScreenHelp')" />
      </div>

      <div class="section-label">{{ t('chapterEndScreen.messageSection') }}</div>
      <FieldHelp :text="t('chapterEndScreen.messageHelp')" />
      <q-input
        dense
        outlined
        ref="messageTextInputRef"
        type="textarea"
        autogrow
        :label="t('chapterEndScreen.messageTextLabel')"
        :placeholder="t('chapterEndScreen.messageTextPlaceholder')"
        v-model="chapter.endScreen.messageText"
      >
        <template #append>
          <EmojiPickerBtn
            @pick="
              (e) =>
                (chapter.endScreen.messageText = insertEmojiAtCaret(
                  messageTextInputRef,
                  chapter.endScreen.messageText,
                  e,
                ))
            "
          />
        </template>
      </q-input>
      <AssetField
        v-model="chapter.endScreen.messageImage"
        :label="t('chapterEndScreen.messageImageLabel')"
        contact-id="developer"
      />

      <template v-if="chapter.endScreen.showEndGameScreen">
        <div class="section-label">{{ t('chapterEndScreen.endScreenSection') }}</div>
        <q-input
          dense
          outlined
          :label="t('chapterEndScreen.titleLabel')"
          v-model="chapter.endScreen.title"
        />
        <q-input
          dense
          outlined
          type="textarea"
          autogrow
          :label="t('chapterEndScreen.textLabel')"
          v-model="chapter.endScreen.text"
        />
        <AssetField v-model="chapter.endScreen.image" :label="t('chapterEndScreen.imageLabel')" />
      </template>
    </div>
  </q-expansion-item>
</template>

<script setup>
// Only ever mounted by EditorPage.vue when the selected chapter currently
// has no outgoing edges (see its own isEndingChapter computed) — same
// condition ChapterGraph.vue already uses for the "FIN" badge, so this
// panel appears and disappears exactly when it's relevant, never dead UI on
// an ordinary chapter.
//
// Default runtime path (showEndGameScreen off / missing): the engine sends
// an SMS from the synthetic Developer contact using messageText /
// messageImage (see story.js deliverDeveloperEndingMessage). Toggle on
// restores the classic EndScreen.vue takeover with title/text/image below.
import { ref } from 'vue'
import AssetField from '@/editor/components/AssetField.vue'
import FieldHelp from '@/editor/components/FieldHelp.vue'
import EmojiPickerBtn from '@/components/shared/EmojiPickerBtn.vue'
import { insertEmojiAtCaret } from '@/components/shared/emojiInsert'
import { useEditorI18n } from '@/editor/i18n'

const { t } = useEditorI18n()
const props = defineProps({ chapter: { type: Object, required: true } })
const messageTextInputRef = ref(null)

// Lazily initializes chapter.endScreen once, at setup — same "ensure the
// optional nested object exists" pattern useCloudSync.js's
// ensureCloudSyncField() uses, just done eagerly here rather than on each
// read (a computed with this side effect trips vue/no-side-effects-in-
// computed-properties, rightfully — a computed can re-run more than once).
// `chapter` is the live reactive project object (mutated in place, standard
// convention across every editor form), so this write is immediately
// visible to the live preview and picked up by EditorPage.vue's generic
// autosave watcher like any other field. Safe to run unconditionally on
// every mount: this component is itself only ever mounted while the
// chapter has no outgoing edges (see EditorPage.vue's isEndingChapter), so
// there's no risk of stamping an empty endScreen onto an ordinary chapter.
// showEndGameScreen defaults false so existing chapters without the key
// take the Developer-message path (intentional; authors opt back into the
// classic screen with the toggle).
if (!props.chapter.endScreen) props.chapter.endScreen = {}
if (props.chapter.endScreen.showEndGameScreen == null) {
  props.chapter.endScreen.showEndGameScreen = false
}
</script>

<style scoped>
.panel-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.section-label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  opacity: 0.7;
  margin-top: var(--space-2);
}
</style>
