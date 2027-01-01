<template>
  <section v-if="items.length" class="media-attachments">
    <article
      v-for="(item, index) in items"
      :key="`${item.fileId ?? item.generationId ?? index}-${item.type}`"
      class="media-card"
      :class="{ 'is-audio': item.type === 'AUDIO' }"
    >
      <div v-if="item.status === 'GENERATING'" class="media-placeholder">
        {{ $t('CS_CHAT_MEDIA_GENERATING', '生成中') }}
      </div>
      <div v-else-if="item.status === 'FAILED'" class="media-placeholder is-failed">
        {{ $t('CS_CHAT_MEDIA_FAILED', '生成失败') }}
      </div>
      <template v-else-if="item.fileId && links[item.fileId]">
        <button
          v-if="item.type === 'IMAGE'"
          type="button"
          class="media-thumb"
          @click="previewUrl = links[item.fileId!]"
        >
          <img :src="links[item.fileId]" :alt="item.title || $t('CS_CHAT_MEDIA_IMAGE', '图片')" />
        </button>
        <audio
          v-else-if="item.type === 'AUDIO'"
          class="media-audio"
          controls
          preload="none"
          :src="links[item.fileId]"
          :aria-label="$t('CS_CHAT_VOICE_PLAY', '播放录音')"
        />
        <video
          v-else
          class="media-video"
          controls
          preload="metadata"
          :src="links[item.fileId]"
        />
      </template>
      <div v-else-if="item.type === 'AUDIO' && item.fileId && failed[item.fileId]" class="media-placeholder">
        {{ $t('CS_CHAT_VOICE_EXPIRED', '录音已过期') }}
      </div>
      <div v-else class="media-placeholder">{{ $t('CS_CHAT_MEDIA_LOADING', '加载中…') }}</div>
    </article>

    <Teleport to="body">
      <div v-if="previewUrl" class="media-preview" @click="previewUrl = null">
        <img :src="previewUrl" alt="" @click.stop />
      </div>
    </Teleport>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { getFileLink } from './file-link-cache'
import type { ReplyAttachment } from './type'

const props = defineProps<{ attachments?: ReplyAttachment[] }>()

const items = computed(
  () =>
    props.attachments?.filter(
      (item) => item.type === 'IMAGE' || item.type === 'VIDEO' || item.type === 'AUDIO',
    ) ?? [],
)

const links = reactive<Record<number, string>>({})
/** 取链接失败的文件；录音到期清理后会进入这里 */
const failed = reactive<Record<number, boolean>>({})
const previewUrl = ref<string | null>(null)
let cancelled = false

async function resolveLinks(): Promise<void> {
  for (const item of items.value) {
    if (item.status === 'GENERATING' || item.status === 'FAILED') continue
    const fileId = item.fileId
    if (fileId == null || links[fileId]) continue
    try {
      const url = await getFileLink(fileId)
      if (!cancelled) links[fileId] = url
    } catch {
      /* 单张失败不影响其余 */
      if (!cancelled) failed[fileId] = true
    }
  }
}

watch(
  items,
  () => {
    void resolveLinks()
  },
  { immediate: true, deep: true },
)

onBeforeUnmount(() => {
  cancelled = true
  previewUrl.value = null
})
</script>

<style scoped>
.media-attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.media-card {
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  background: var(--g2-bg-muted, #f5f5f5);
}

.media-thumb {
  display: block;
  padding: 0;
  border: none;
  background: transparent;
  cursor: zoom-in;
}

.media-thumb img,
.media-video {
  display: block;
  max-width: 220px;
  max-height: 180px;
  object-fit: cover;
}

.media-video {
  width: 220px;
  background: #000;
}

.media-card.is-audio {
  border: none;
  border-radius: 999px;
  background: transparent;
}

.media-audio {
  display: block;
  width: 260px;
  max-width: 100%;
  height: 40px;
}

.media-card.is-audio .media-placeholder {
  width: 160px;
  height: 40px;
}

.media-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 140px;
  height: 100px;
  color: var(--g2-text-secondary);
  font-size: 13px;
}

.media-placeholder.is-failed {
  color: var(--g2-color-danger, #f56c6c);
}

.media-preview {
  position: fixed;
  inset: 0;
  z-index: 4000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(0 0 0 / 72%);
  cursor: zoom-out;
}

.media-preview img {
  max-width: min(96vw, 1200px);
  max-height: 92vh;
  object-fit: contain;
  border-radius: 8px;
}
</style>
