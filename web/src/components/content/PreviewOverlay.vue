<template>
  <Teleport to="body">
    <Transition name="cp-preview-fade">
      <div
        v-if="open"
        class="cp-preview-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="前端预览"
      >
        <div class="cp-preview-bar">
          <button
            type="button"
            class="cp-preview-btn"
            aria-label="返回对话"
            title="返回对话"
            @click="emit('close')"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <div class="cp-preview-title" title="https://dev.huizhi.ink/">
            <span class="cp-preview-name">预览</span>
            <span class="cp-preview-host">dev.huizhi.ink</span>
          </div>
          <div class="cp-preview-actions">
            <button
              type="button"
              class="cp-preview-btn"
              aria-label="刷新预览"
              title="刷新预览"
              @click="reloadFrame"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path d="M20 11a8 8 0 10-2.34 5.66M20 4v7h-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              class="cp-preview-btn"
              aria-label="复制预览链接"
              title="复制预览链接"
              @click="copyLink"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="2" />
                <path d="M5 15V5a2 2 0 012-2h10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>
            <button
              type="button"
              class="cp-preview-btn"
              aria-label="在外部浏览器打开"
              title="在外部浏览器打开"
              @click="openExternal"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-9 9M19 13v5a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2h5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>
        </div>
        <div class="cp-preview-body">
          <iframe
            :key="frameKey"
            ref="frameRef"
            class="cp-preview-frame"
            :src="previewUrl"
            title="前端预览"
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock allow-downloads"
            referrerpolicy="no-referrer"
            loading="eager"
          />
        </div>
        <div v-if="toast" class="cp-preview-toast" role="status">{{ toast }}</div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { copyTextToClipboard } from "../../utils/clipboard";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const previewUrl = "https://dev.huizhi.ink/";
const frameKey = ref(0);
const toast = ref("");
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function reloadFrame(): void {
  frameKey.value += 1;
}

async function copyLink(): Promise<void> {
  try {
    await copyTextToClipboard(previewUrl);
    showToast("链接已复制");
  } catch {
    showToast("复制失败，可在浏览器打开后复制");
  }
}

function openExternal(): void {
  window.open(previewUrl, "_blank", "noopener,noreferrer");
}

function showToast(message: string): void {
  toast.value = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = "";
  }, 1800);
}

function onKeydown(event: KeyboardEvent): void {
  if (props.open && event.key === "Escape") emit("close");
}

watch(
  () => props.open,
  (open) => {
    document.body.style.overflow = open ? "hidden" : "";
  },
);

onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  document.body.style.overflow = "";
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<style scoped>
.cp-preview-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  background: var(--ds-bg, #ffffff);
  color: var(--ds-text-primary, #111827);
}

.cp-preview-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  padding: calc(6px + env(safe-area-inset-top, 0px)) 10px 6px;
  padding-left: max(10px, env(safe-area-inset-left, 0px));
  padding-right: max(10px, env(safe-area-inset-right, 0px));
  border-bottom: 1px solid rgba(13, 13, 13, 0.08);
  background: var(--ds-bg, #ffffff);
}

.cp-preview-title {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  line-height: 1.25;
}

.cp-preview-name {
  font-size: 14px;
  font-weight: 600;
}

.cp-preview-host {
  overflow: hidden;
  font-size: 11px;
  color: #6b7280;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cp-preview-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.cp-preview-btn {
  display: inline-flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.cp-preview-btn:active {
  background: rgba(0, 0, 0, 0.07);
}

.cp-preview-body {
  position: relative;
  flex: 1;
  min-height: 0;
}

.cp-preview-frame {
  width: 100%;
  height: 100%;
  border: none;
  background: #ffffff;
}

.cp-preview-toast {
  position: absolute;
  bottom: calc(24px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  padding: 8px 14px;
  border-radius: 9999px;
  background: rgba(17, 24, 39, 0.9);
  color: #ffffff;
  font-size: 12px;
  max-width: calc(100vw - 32px);
  overflow-wrap: anywhere;
  white-space: normal;
  text-align: center;
}

:global(:root.dark) .cp-preview-overlay,
:global(:root.dark) .cp-preview-bar {
  background: #171819;
  color: #ececec;
}

:global(:root.dark) .cp-preview-bar {
  border-bottom-color: rgba(255, 255, 255, 0.08);
}

.cp-preview-btn:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -4px;
}

.cp-preview-fade-enter-active,
.cp-preview-fade-leave-active {
  transition: opacity 150ms ease;
}

.cp-preview-fade-enter-from,
.cp-preview-fade-leave-to {
  opacity: 0;
}
</style>
