<template>
  <div ref="rootRef" class="cp-model-effort-picker">
    <button
      type="button"
      class="cp-model-effort-trigger"
      :class="{ 'is-open': isOpen }"
      :aria-expanded="isOpen"
      aria-haspopup="dialog"
      :aria-label="triggerAriaLabel"
      :disabled="disabled"
      @click="togglePopover"
    >
      <span class="cp-model-effort-name">{{ displayModelName }}</span>
      <span
        class="cp-model-effort-value"
        :data-effort="selectedReasoningEffort || 'medium'"
        >{{ triggerEffortLabel }}</span
      >
    </button>

    <Teleport to="body">
      <div
        v-if="isOpen"
        ref="popoverRef"
        class="cp-model-picker-popover"
        :style="popoverStyle"
        role="dialog"
        aria-label="Model and reasoning"
        @pointerdown.stop
        @click.stop
      >
        <template v-if="view === 'power'">
          <div class="cp-power-panel">
            <div class="cp-power-header">
              <div class="cp-power-effort-title" :data-effort="activeEffort">
                {{ headerEffortLabel }}
              </div>
              <button
                type="button"
                class="cp-power-model-toggle"
                :title="t('Select model')"
                @click="switchToModelsView"
              >
                <span class="cp-power-model-name">{{ displayModelName }}</span>
                <svg
                  class="cp-power-model-chevron"
                  viewBox="0 0 12 12"
                  width="12"
                  height="12"
                  aria-hidden="true"
                >
                  <path
                    d="M4.21875 8.71875c-0.159375 0.15-0.159375 0.4125 0 0.5625 0.15 0.159375 0.4125 0.159375 0.5625 0l2.821875-2.821875c0.253125-0.253125 0.253125-0.665625 0-0.91875l-2.821875-2.821875c-0.15-0.159375-0.4125-0.159375-0.5625 0-0.159375 0.15-0.159375 0.4125 0 0.5625l2.71875 2.71875-2.71875 2.71875z"
                    fill="currentColor"
                  />
                </svg>
              </button>
            </div>

            <div class="cp-power-slider-wrap">
              <div
                class="cp-power-slider"
                :class="{ 'is-persistent': isPersistentSelected, 'has-orbit': hasPersistentOption }"
                role="slider"
                tabindex="0"
                :aria-label="t('Reasoning effort')"
                :aria-valuemin="0"
                :aria-valuemax="Math.max(0, trackEfforts.length - 1)"
                :aria-valuenow="trackIndex"
                :aria-valuetext="headerEffortLabel"
                :aria-disabled="isPersistentSelected"
                @keydown.left.prevent="stepTrack(-1)"
                @keydown.right.prevent="stepTrack(1)"
                @keydown.down.prevent="stepTrack(-1)"
                @keydown.up.prevent="stepTrack(1)"
                @pointerdown="onTrackPointerDown"
              >
                <div
                  class="cp-power-slider-fill"
                  :style="{ right: `calc(100% - (${thumbPositionCss}))` }"
                ></div>
                <span
                  v-for="(effort, index) in trackEfforts"
                  :key="effort"
                  class="cp-power-tick"
                  :style="{ left: tickPositionCss(index) }"
                  :data-filled="!isPersistentSelected && index <= trackIndex ? 'true' : 'false'"
                ></span>
                <div
                  class="cp-power-thumb"
                  :class="{ 'is-hidden': isPersistentSelected }"
                  :style="{ left: `calc(${thumbPositionCss})` }"
                ></div>
              </div>

              <button
                v-if="hasPersistentOption"
                type="button"
                class="cp-power-orbit-button"
                :class="{ 'is-selected': isPersistentSelected }"
                :aria-pressed="isPersistentSelected"
                aria-label="Persistent"
                :title="t('Persistent mode')"
                @click="togglePersistent"
              >
                <svg
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  aria-hidden="true"
                >
                  <path
                    d="M14.475 8c0-0.6125-0.2375-1.2-0.6625-1.6375-0.4375-0.425-1.0125-0.675-1.6125-0.675-0.725 0-1.35 0.2875-1.975 0.775-0.525 0.4125-1.0125 0.95-1.525 1.5375 0.5125 0.5875 1 1.125 1.525 1.5375 0.625 0.4875 1.25 0.775 1.975 0.775 0.6 0 1.175-0.25 1.6125-0.675 0.425-0.4375 0.6625-1.025 0.6625-1.6375zM1.525 8c0 0.6125 0.2375 1.2 0.6625 1.6375 0.4375 0.425 1.0125 0.675 1.6125 0.675 0.725 0 1.35-0.2875 1.975-0.775 0.525-0.4125 1.0125-0.95 1.525-1.5375-0.5125-0.5875-1-1.125-1.525-1.5375-0.625-0.4875-1.25-0.775-1.975-0.775-0.6 0-1.175 0.25-1.6125 0.675-0.425 0.4375-0.6625 1.025-0.6625 1.6375zM15.525 8c0 0.8875-0.35 1.75-0.975 2.375-0.625 0.625-1.4625 0.9875-2.35 0.9875-1.025 0-1.8875-0.425-2.625-1-0.5625-0.45-1.0875-1-1.575-1.5625-0.4875 0.5625-1.0125 1.1125-1.575 1.5625-0.7375 0.575-1.6 1-2.625 1-0.8875 0-1.725-0.3625-2.35-0.9875-0.625-0.625-0.975-1.4875-0.975-2.375 0-0.8875 0.35-1.7375 0.975-2.375 0.625-0.625 1.4625-0.9875 2.35-0.9875 1.025 0 1.8875 0.425 2.625 1 0.5625 0.45 1.0875 1.0125 1.575 1.5625 0.4875-0.55 1.0125-1.1125 1.575-1.5625 0.7375-0.575 1.6-1 2.625-1 0.8875 0 1.725 0.3625 2.35 0.9875 0.625 0.6375 0.975 1.4875 0.975 2.375z"
                    fill="currentColor"
                  />
                </svg>
              </button>
            </div>
          </div>
        </template>

        <div v-else class="cp-model-list-panel">
          <div class="cp-model-list-header">
            <button
              type="button"
              class="cp-model-list-back"
              :aria-label="t('Back')"
              @click="view = 'power'"
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path
                  d="M9.8 3.3a.62.62 0 0 1 0 .88L6.98 7H12.5a.65.65 0 1 1 0 1.3H6.98l2.82 2.82a.62.62 0 1 1-.88.88L5.12 8.2a.88.88 0 0 1 0-1.24l3.8-3.8a.62.62 0 0 1 .88.14Z"
                  fill="currentColor"
                />
              </svg>
            </button>
            <span>{{ t("Select model") }}</span>
          </div>
          <div class="cp-model-list">
            <button
              v-for="option in availablePickerOptions"
              :key="option.value"
              type="button"
              class="cp-model-option"
              :class="{ 'is-selected': option.value === selectedModel }"
              role="menuitemradio"
              :aria-checked="option.value === selectedModel"
              @click="chooseModel(option.value)"
            >
              <span class="cp-model-option-label">{{ option.label }}</span>
              <svg
                v-if="option.value === selectedModel"
                class="cp-model-option-check"
                viewBox="0 0 16 16"
                width="14"
                height="14"
                aria-hidden="true"
              >
                <path
                  d="M13.2 4.3a.7.7 0 0 1 0 .98l-5.1 5.1a.7.7 0 0 1-.98 0L2.8 10.1a.7.7 0 1 1 .98-.98l3.33 3.3 4.61-4.62a.7.7 0 0 1 .98 0Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type { ReasoningEffort, UiModelOption } from "../../types/codex";
import { useUiLanguage } from "../../composables/useUiLanguage";

const EFFORT_LABELS: Record<ReasoningEffort, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Light",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
  ultra: "Ultra",
  persistent: "Persistent",
};

const EFFORT_ORDER: ReasoningEffort[] = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
];

const FALLBACK_TRACK_EFFORTS: ReasoningEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
];

const props = withDefaults(
  defineProps<{
    selectedModel: string;
    selectedReasoningEffort: ReasoningEffort | "";
    models: string[];
    modelOptions?: UiModelOption[];
    disabled?: boolean;
  }>(),
  {
    modelOptions: () => [],
  },
);

const emit = defineEmits<{
  "update:selected-model": [modelId: string];
  "update:selected-reasoning-effort": [effort: ReasoningEffort | ""];
}>();

const { t } = useUiLanguage();
const rootRef = ref<HTMLElement | null>(null);
const popoverRef = ref<HTMLElement | null>(null);
const isOpen = ref(false);
const view = ref<"power" | "models">("power");
const popoverStyle = ref<Record<string, string>>({});
const lastNonPersistentEffort = ref<ReasoningEffort>("high");
let layoutListenerAttached = false;
let dragging = false;

const availablePickerOptions = computed(() => {
  const metaById = new Map(
    (props.modelOptions ?? []).map((option) => [option.id, option]),
  );
  const ids = props.models.length
    ? props.models
    : (props.modelOptions ?? []).map((option) => option.id);
  return ids.map((id) => ({
    value: id,
    label: metaById.get(id)?.displayName || fallbackModelLabel(id),
  }));
});

const currentModelMeta = computed<UiModelOption | undefined>(() =>
  (props.modelOptions ?? []).find(
    (option) => option.id === props.selectedModel,
  ),
);

const displayModelName = computed(() => {
  const meta = currentModelMeta.value;
  if (meta?.displayName) return meta.displayName;
  const found = availablePickerOptions.value.find(
    (option) => option.value === props.selectedModel,
  );
  return found?.label || fallbackModelLabel(props.selectedModel) || t("Model");
});

const supportedEfforts = computed<ReasoningEffort[]>(() => {
  const fromMeta = currentModelMeta.value?.supportedReasoningEfforts ?? [];
  if (fromMeta.length > 0) return fromMeta;
  return [
    ...FALLBACK_TRACK_EFFORTS,
    "persistent",
  ];
});

const trackEfforts = computed<ReasoningEffort[]>(() => {
  const nonPersistent = supportedEfforts.value.filter(
    (effort) => effort !== "persistent",
  );
  if (nonPersistent.length > 0) {
    return [...nonPersistent].sort(
      (a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b),
    );
  }
  return [...FALLBACK_TRACK_EFFORTS];
});

const hasPersistentOption = computed(
  () =>
    supportedEfforts.value.includes("persistent") ||
    props.selectedReasoningEffort === "persistent",
);

const activeEffort = computed<ReasoningEffort>(
  () => props.selectedReasoningEffort || "medium",
);
const isPersistentSelected = computed(
  () => activeEffort.value === "persistent",
);

const trackIndex = computed(() => {
  const idx = trackEfforts.value.indexOf(activeEffort.value);
  if (idx >= 0) return idx;
  if (isPersistentSelected.value) {
    const lastIdx = trackEfforts.value.indexOf(lastNonPersistentEffort.value);
    return lastIdx >= 0 ? lastIdx : trackEfforts.value.length - 1;
  }
  return Math.min(2, trackEfforts.value.length - 1);
});

function tickPositionExpression(index: number): string {
  const n = trackEfforts.value.length;
  if (n <= 1) return "50% + 0px";
  const pct = (index / (n - 1)) * 100;
  const offset = 13 - (26 * index) / (n - 1);
  const roundedOffset = Math.round(offset * 100) / 100;
  return `${Number(pct.toFixed(4))}% + ${roundedOffset}px`;
}

function tickPositionCss(index: number): string {
  return `calc(${tickPositionExpression(index)})`;
}

const thumbPositionCss = computed(() =>
  tickPositionExpression(trackIndex.value),
);

function effortLabel(effort: ReasoningEffort | ""): string {
  return EFFORT_LABELS[(effort || "medium") as ReasoningEffort] || "Medium";
}

const triggerEffortLabel = computed(() => effortLabel(activeEffort.value));
const headerEffortLabel = computed(() =>
  isPersistentSelected.value ? "Persistent" : effortLabel(activeEffort.value),
);
const triggerAriaLabel = computed(
  () => `${displayModelName.value} ${triggerEffortLabel.value}`,
);

function fallbackModelLabel(id: string): string {
  const bare = id.split("/").filter(Boolean).pop() || id;
  return bare
    .replace(/^gpt/i, "GPT")
    .replace(/[-_]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) =>
      /^\d+(?:\.\d+)?$/.test(part)
        ? part
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");
}

function emitEffort(effort: ReasoningEffort): void {
  if (effort !== "persistent") lastNonPersistentEffort.value = effort;
  emit("update:selected-reasoning-effort", effort);
}

function selectTrackIndex(index: number): void {
  const target = trackEfforts.value[index];
  if (target) emitEffort(target);
}

function stepTrack(delta: number): void {
  const next = Math.max(
    0,
    Math.min(trackEfforts.value.length - 1, trackIndex.value + delta),
  );
  selectTrackIndex(next);
}

function togglePersistent(): void {
  if (isPersistentSelected.value) {
    emitEffort(
      trackEfforts.value.includes(lastNonPersistentEffort.value)
        ? lastNonPersistentEffort.value
        : trackEfforts.value[trackEfforts.value.length - 1],
    );
    return;
  }
  emit("update:selected-reasoning-effort", "persistent");
}

function indexFromClientX(clientX: number): number {
  const trackEl = popoverRef.value?.querySelector(".cp-power-slider");
  if (!trackEl || trackEfforts.value.length === 0) return 0;
  const rect = trackEl.getBoundingClientRect();
  const relX = clientX - rect.left;
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  trackEfforts.value.forEach((_, index) => {
    const n = trackEfforts.value.length;
    const pos =
      n <= 1
        ? rect.width / 2
        : (rect.width * index) / (n - 1) + 13 - (26 * index) / (n - 1);
    const distance = Math.abs(pos - relX);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  });
  return bestIndex;
}

function onTrackPointerDown(event: PointerEvent): void {
  if (props.disabled) return;
  dragging = true;
  selectTrackIndex(indexFromClientX(event.clientX));
  const target = event.currentTarget as HTMLElement | null;
  try {
    target?.setPointerCapture(event.pointerId);
  } catch {
    // Ignore pointer capture failures in synthetic environments.
  }
  window.addEventListener("pointermove", onTrackPointerMove);
  window.addEventListener("pointerup", onTrackPointerUp, { once: true });
}

function onTrackPointerMove(event: PointerEvent): void {
  if (!dragging) return;
  selectTrackIndex(indexFromClientX(event.clientX));
}

function onTrackPointerUp(): void {
  dragging = false;
  window.removeEventListener("pointermove", onTrackPointerMove);
}

function chooseModel(modelId: string): void {
  if (!modelId) return;
  emit("update:selected-model", modelId);
  const meta = (props.modelOptions ?? []).find(
    (option) => option.id === modelId,
  );
  if (meta) {
    const supported = meta.supportedReasoningEfforts;
    const current = activeEffort.value;
    if (!supported.includes(current)) {
      const preferred =
        meta.defaultReasoningEffort && supported.includes(meta.defaultReasoningEffort)
          ? meta.defaultReasoningEffort
          : supported.find((effort) => effort !== "persistent") ||
            supported[0] ||
            "medium";
      emit("update:selected-reasoning-effort", preferred);
    }
  }
  view.value = "power";
  nextTick(updatePopoverPosition);
}

function switchToModelsView(): void {
  view.value = "models";
  nextTick(updatePopoverPosition);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function updatePopoverPosition(): void {
  if (!isOpen.value) return;
  const trigger = rootRef.value?.querySelector(
    ".cp-model-effort-trigger",
  ) as HTMLElement | null;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const width = Math.min(254, vw - 16);
  const measuredHeight =
    popoverRef.value?.offsetHeight || (view.value === "models" ? 240 : 100);
  const left = clamp(rect.right - width, 8, Math.max(8, vw - width - 8));
  let top = rect.top - measuredHeight - 8;
  if (top < 8) top = Math.min(vh - measuredHeight - 8, rect.bottom + 8);
  popoverStyle.value = {
    position: "fixed",
    left: `${Math.round(left)}px`,
    top: `${Math.round(Math.max(8, top))}px`,
    width: `${width}px`,
  };
}

function addLayoutListeners(): void {
  if (layoutListenerAttached) return;
  window.addEventListener("resize", updatePopoverPosition);
  window.addEventListener("scroll", updatePopoverPosition, true);
  document.addEventListener("keydown", onDocumentKeydown);
  layoutListenerAttached = true;
}

function removeLayoutListeners(): void {
  if (!layoutListenerAttached) return;
  window.removeEventListener("resize", updatePopoverPosition);
  window.removeEventListener("scroll", updatePopoverPosition, true);
  document.removeEventListener("keydown", onDocumentKeydown);
  layoutListenerAttached = false;
}

function onDocumentPointerDown(event: PointerEvent): void {
  handleOutsideInteraction(event);
}

function onDocumentClick(event: MouseEvent): void {
  handleOutsideInteraction(event);
}

function handleOutsideInteraction(event: Event): void {
  if (!isOpen.value) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (rootRef.value?.contains(target) || popoverRef.value?.contains(target))
    return;
  isOpen.value = false;
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (!isOpen.value) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    if (view.value === "models") view.value = "power";
    else isOpen.value = false;
  }
}

function togglePopover(): void {
  if (props.disabled) return;
  isOpen.value = !isOpen.value;
  if (isOpen.value) view.value = "power";
}

watch(isOpen, (open) => {
  if (!open) {
    removeLayoutListeners();
    popoverStyle.value = {};
    return;
  }
  addLayoutListeners();
  nextTick(() => {
    updatePopoverPosition();
    window.requestAnimationFrame(() => {
      updatePopoverPosition();
    });
  });
});

watch(view, () => {
  nextTick(updatePopoverPosition);
});

onMounted(() => {
  document.addEventListener("pointerdown", onDocumentPointerDown);
  document.addEventListener("click", onDocumentClick);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onDocumentPointerDown);
  document.removeEventListener("click", onDocumentClick);
  window.removeEventListener("pointermove", onTrackPointerMove);
  removeLayoutListeners();
});
</script>

<style scoped>
.cp-model-effort-picker {
  position: relative;
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
}

.cp-model-effort-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  min-height: 28px;
  max-width: 100%;
  min-width: 0;
  padding: 0 8px;
  border: 0;
  border-radius: 9999px;
  background: transparent;
  box-shadow: none;
  font-family:
    -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI",
    sans-serif;
  font-size: 14px;
  font-weight: 400;
  line-height: 18px;
  letter-spacing: normal;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.cp-model-effort-trigger:hover,
.cp-model-effort-trigger.is-open {
  background: rgba(13, 13, 13, 0.053);
}

.cp-model-effort-trigger:active {
  background: rgba(13, 13, 13, 0.12);
}

.cp-model-effort-trigger:focus-visible {
  outline: 2px solid #0169cc;
  outline-offset: -2px;
}

.cp-model-effort-trigger:disabled {
  opacity: 0.4;
  cursor: default;
}

.cp-model-effort-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #0d0d0d;
  font-size: 14px;
  font-weight: 400;
  line-height: 18px;
}

.cp-model-effort-value {
  flex: none;
  color: rgba(13, 13, 13, 0.494);
  font-size: 14px;
  font-weight: 400;
  line-height: 18px;
}

.cp-model-effort-value[data-effort="ultra"] {
  color: #924ff7;
}

.cp-model-effort-value[data-effort="persistent"] {
  color: #532d8d;
}

.cp-model-picker-popover {
  z-index: 1200;
  box-sizing: border-box;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow:
    rgba(13, 13, 13, 0.08) 0 0 0 0.5px,
    rgba(0, 0, 0, 0.12) 0 8px 16px -4px;
  color: #0d0d0d;
  font-family:
    -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI",
    sans-serif;
  overflow: hidden;
  animation: cp-picker-pop-in 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes cp-picker-pop-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.cp-power-panel {
  display: flex;
  flex-direction: column;
  padding: 4px;
}

.cp-power-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4px 0 0;
  min-height: 51px;
}

.cp-power-effort-title {
  font-size: 15px;
  font-weight: 500;
  line-height: 21.43px;
  letter-spacing: normal;
  color: #0d0d0d;
  text-align: center;
}

.cp-power-effort-title[data-effort="high"],
.cp-power-effort-title[data-effort="xhigh"] {
  color: #004f99;
}

.cp-power-effort-title[data-effort="ultra"],
.cp-power-effort-title[data-effort="max"] {
  color: #924ff7;
}

.cp-power-effort-title[data-effort="persistent"] {
  color: #532d8d;
}

.cp-power-model-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  max-width: 100%;
  margin: 0 auto;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  box-shadow: none;
  color: rgba(13, 13, 13, 0.65);
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 17.33px;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.cp-power-model-toggle:hover,
.cp-power-model-toggle:focus-visible {
  background: rgba(13, 13, 13, 0.055);
}

.cp-power-model-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cp-power-model-chevron {
  flex: none;
  color: rgba(13, 13, 13, 0.494);
}

.cp-power-slider-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  margin: 0 2px;
  padding: 4px 6px;
  box-sizing: border-box;
}

.cp-power-slider {
  position: relative;
  flex: 1 1 auto;
  height: 24px;
  border-radius: 12px;
  background: #e3e4e4;
  box-shadow: inset 0 0 0 0.5px rgba(13, 13, 13, 0.08);
  cursor: pointer;
  touch-action: none;
  user-select: none;
  outline: none;
}

.cp-power-slider:focus-visible {
  box-shadow: 0 0 0 2px #0169cc;
}

.cp-power-slider.is-persistent {
  background: linear-gradient(90deg, #532d8d 0%, #6b3fb5 60%, #532d8d 100%);
  box-shadow: none;
  cursor: default;
}

.cp-power-slider-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-radius: 12px 0 0 12px;
  background: #0285ff;
  transition: width 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
  pointer-events: none;
}

.cp-power-slider.is-persistent .cp-power-slider-fill {
  opacity: 0;
}

.cp-power-tick {
  position: absolute;
  top: 50%;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(13, 13, 13, 0.28);
  transform: translate(-50%, -50%);
  transition: background-color 120ms ease;
  pointer-events: none;
}

.cp-power-tick[data-filled="true"] {
  background: rgba(255, 255, 255, 0.3);
}

.cp-power-slider.is-persistent .cp-power-tick {
  background: rgba(255, 255, 255, 0.32);
}

.cp-power-thumb {
  position: absolute;
  top: -2px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #ffffff;
  border: 0.5px solid rgba(13, 13, 13, 0.117);
  box-shadow: rgba(0, 0, 0, 0.1) 0 0 2px;
  transform: translateX(-50%);
  transition: left 160ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 120ms ease;
  pointer-events: none;
}

.cp-power-thumb.is-hidden {
  opacity: 0;
}

.cp-power-orbit-button {
  display: inline-flex;
  flex: none;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: 50%;
  border: 0;
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(13, 13, 13, 0.1);
  color: rgba(13, 13, 13, 0.44);
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease,
    box-shadow 140ms ease;
}

.cp-power-orbit-button:hover {
  background: #f5f5f5;
  color: rgba(13, 13, 13, 0.7);
}

.cp-power-orbit-button.is-selected {
  background: #532d8d;
  color: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}

.cp-power-orbit-button.is-selected:hover {
  background: #532d8d;
  color: #ffffff;
}

.cp-model-list-panel {
  display: flex;
  flex-direction: column;
  padding: 4px;
}

.cp-model-list-header {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  padding: 2px 4px 4px 2px;
  color: rgba(13, 13, 13, 0.494);
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
}

.cp-model-list-back {
  display: inline-flex;
  width: 24px;
  height: 24px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: rgba(13, 13, 13, 0.6);
  cursor: pointer;
}

.cp-model-list-back:hover {
  background: rgba(13, 13, 13, 0.055);
}

.cp-model-list {
  display: flex;
  flex-direction: column;
  max-height: 268px;
  overflow-y: auto;
  gap: 1px;
  scrollbar-width: none;
}

.cp-model-list::-webkit-scrollbar {
  display: none;
}

.cp-model-option {
  display: flex;
  width: 100%;
  min-height: 30px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  box-shadow: none;
  color: #0d0d0d;
  font-family: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.cp-model-option:hover {
  background: rgba(13, 13, 13, 0.053);
}

.cp-model-option.is-selected {
  background: rgba(13, 13, 13, 0.045);
}

.cp-model-option-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cp-model-option-check {
  flex: none;
  color: #004f99;
}

:global(:root.dark) .cp-model-effort-trigger:hover,
:global(:root.dark) .cp-model-effort-trigger.is-open {
  background: rgba(255, 255, 255, 0.08);
}

:global(:root.dark) .cp-model-effort-name {
  color: #ececec;
}

:global(:root.dark) .cp-model-effort-value {
  color: rgba(236, 236, 236, 0.55);
}

:global(:root.dark) .cp-model-effort-value[data-effort="persistent"] {
  color: #be95fa;
}

:global(:root.dark) .cp-model-picker-popover {
  background: rgba(32, 33, 36, 0.96);
  color: #ececec;
  box-shadow:
    rgba(255, 255, 255, 0.1) 0 0 0 0.5px,
    rgba(0, 0, 0, 0.4) 0 8px 24px -4px;
}

:global(:root.dark) .cp-power-effort-title {
  color: #ececec;
}

:global(:root.dark) .cp-power-effort-title[data-effort="high"],
:global(:root.dark) .cp-power-effort-title[data-effort="xhigh"] {
  color: #60a5fa;
}

:global(:root.dark) .cp-power-effort-title[data-effort="persistent"] {
  color: #be95fa;
}

:global(:root.dark) .cp-power-model-toggle {
  color: rgba(236, 236, 236, 0.7);
}

:global(:root.dark) .cp-power-model-toggle:hover {
  background: rgba(255, 255, 255, 0.08);
}

:global(:root.dark) .cp-power-slider {
  background: #343539;
}

:global(:root.dark) .cp-power-orbit-button {
  background: #2c2d30;
  color: rgba(236, 236, 236, 0.6);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
}

:global(:root.dark) .cp-power-orbit-button.is-selected {
  background: #532d8d;
  color: #ffffff;
}

:global(:root.dark) .cp-model-option {
  color: #ececec;
}

:global(:root.dark) .cp-model-option:hover,
:global(:root.dark) .cp-model-option.is-selected {
  background: rgba(255, 255, 255, 0.08);
}
</style>
