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
      <Transition name="cp-label-fade" mode="out-in">
        <span :key="displayModelName" class="cp-model-effort-name">{{
          displayModelName
        }}</span>
      </Transition>
      <span class="cp-trigger-effort-stage" :data-effort="activeEffort">
        <TransitionGroup name="cp-effort-morph-stack" tag="span" class="cp-trigger-effort-stack">
          <span
            :key="triggerEffortLabel"
            class="cp-model-effort-value"
            :data-effort="activeEffort"
            >{{ triggerEffortLabel }}</span
          >
        </TransitionGroup>
      </span>
    </button>

    <Teleport to="body">
      <Transition name="cp-popover" appear>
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
          <div
            ref="viewportRef"
            class="cp-picker-viewport"
            :style="{ height: `${panelHeight}px` }"
          >
            <Transition name="cp-view-switch" @enter="onViewEnter" @after-enter="syncPanelHeight">
              <div
                v-if="view === 'power'"
                key="power"
                class="cp-power-panel"
                ref="powerPanelRef"
              >
                <div class="cp-power-header">
                  <div class="cp-effort-title-stage">
                    <TransitionGroup name="cp-effort-morph-stack" tag="div" class="cp-effort-stack">
                      <div
                        :key="displayTitleLabel"
                        class="cp-power-effort-title"
                        :data-effort="activeEffort"
                      >
                        {{ displayTitleLabel }}
                      </div>
                    </TransitionGroup>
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
                    ref="sliderRef"
                    class="cp-power-slider"
                    :style="{ '--track-pos': trackPosCss }"
                    :class="{
                      'is-persistent': isPersistentSelected,
                      'is-dragging': isDragging,
                      'is-keyboard-focus': isKeyboardFocus,
                    }"
                    role="slider"
                    tabindex="0"
                    :aria-label="t('Reasoning effort')"
                    :aria-valuemin="0"
                    :aria-valuemax="Math.max(0, trackEfforts.length - 1)"
                    :aria-valuenow="trackIndex"
                    :aria-valuetext="headerEffortLabel"
                    @keydown.left.prevent="stepTrack(-1)"
                    @keydown.right.prevent="stepTrack(1)"
                    @keydown.down.prevent="stepTrack(-1)"
                    @keydown.up.prevent="stepTrack(1)"
                    @keydown.home.prevent="selectTrackIndex(0)"
                    @keydown.end.prevent="selectTrackIndex(trackEfforts.length - 1)"
                    @pointerdown="onTrackPointerDown"
                  >
                    <div class="cp-power-track-surface">
                      <div
                        class="cp-power-slider-fill"
                      ></div>
                      <div
                        v-if="hasPersistentOption"
                        class="cp-power-persistent-wash"
                        :class="{ 'is-active': isPersistentSelected }"
                      ></div>
                    </div>
                    <span
                      v-for="(effort, index) in trackEfforts"
                      :key="effort"
                      class="cp-power-tick"
                      :class="{
                        'is-under-thumb':
                          !isPersistentSelected &&
                          Math.abs(index - visualIndexFloat) < 0.48,
                      }"
                      :style="{ left: tickPositionCss(index) }"
                      :data-filled="
                        !isPersistentSelected && index <= trackIndex
                          ? 'true'
                          : 'false'
                      "
                    ></span>
                    <div
                      class="cp-power-thumb"
                    >
                      <div
                        class="cp-power-thumb-disc"
                        :class="{ 'is-off-track': isPersistentSelected }"
                      ></div>
                    </div>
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

              <div
                v-else
                key="models"
                ref="modelsPanelRef"
                class="cp-model-list-panel"
              >
                <div class="cp-model-list-header">
                  <button
                    type="button"
                    class="cp-model-list-back"
                    :aria-label="t('Back')"
                    @click="switchToPowerView"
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
                    <Transition name="cp-label-fade">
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
                    </Transition>
                  </button>
                </div>
              </div>
            </Transition>
          </div>
        </div>
      </Transition>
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
const viewportRef = ref<HTMLElement | null>(null);
const powerPanelRef = ref<HTMLElement | null>(null);
const modelsPanelRef = ref<HTMLElement | null>(null);
const sliderRef = ref<HTMLElement | null>(null);
const isOpen = ref(false);
const view = ref<"power" | "models">("power");
const popoverStyle = ref<Record<string, string>>({});
const panelHeight = ref(99);
const lastNonPersistentEffort = ref<ReasoningEffort>("high");
const dragIndexFloat = ref<number | null>(null);
const isDragging = ref(false);
const isKeyboardFocus = ref(false);
let layoutListenerAttached = false;
let resizeObserver: ResizeObserver | null = null;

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
  return (
    found?.label || fallbackModelLabel(props.selectedModel) || t("Model")
  );
});

const supportedEfforts = computed<ReasoningEffort[]>(() => {
  const fromMeta = currentModelMeta.value?.supportedReasoningEfforts ?? [];
  if (fromMeta.length > 0) return fromMeta;
  return [...FALLBACK_TRACK_EFFORTS, "persistent"];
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
    return lastIdx >= 0
      ? lastIdx
      : trackEfforts.value.length - 1;
  }
  return Math.min(2, trackEfforts.value.length - 1);
});

const visualIndexFloat = computed(() =>
  dragIndexFloat.value !== null ? dragIndexFloat.value : trackIndex.value,
);

const displayTitleLabel = computed(() => {
  if (isDragging.value) {
    const idx = Math.max(
      0,
      Math.min(trackEfforts.value.length - 1, Math.round(visualIndexFloat.value)),
    );
    return effortLabel(trackEfforts.value[idx] || activeEffort.value);
  }
  return headerEffortLabel.value;
});

const trackFraction = computed(() => {
  const n = trackEfforts.value.length;
  if (n <= 1) return 0.5;
  return Math.max(0, Math.min(1, visualIndexFloat.value / (n - 1)));
});

// Position inside main track width (100% here refers to track width)
function positionExpressionForFraction(fractionExpr: string): string {
  return `13px + ${fractionExpr} * (100% - 26px)`;
}

function tickPositionCss(index: number): string {
  const n = trackEfforts.value.length;
  const frac = n <= 1 ? "0.5" : (index / (n - 1)).toFixed(6);
  return `calc(${positionExpressionForFraction(frac)})`;
}

const trackPosCss = computed(() => {
  const pct = (trackFraction.value * 100).toFixed(4);
  const offsetPx = (13 - 26 * trackFraction.value).toFixed(3);
  return `calc(${pct}% + ${offsetPx}px)`;
});

function effortLabel(effort: ReasoningEffort | ""): string {
  return (
    EFFORT_LABELS[(effort || "medium") as ReasoningEffort] || "Medium"
  );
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
  if (props.selectedReasoningEffort === effort) return;
  emit("update:selected-reasoning-effort", effort);
}

function selectTrackIndex(index: number): void {
  const target = trackEfforts.value[index];
  if (target) emitEffort(target);
}

function stepTrack(delta: number): void {
  isKeyboardFocus.value = true;
  const base = trackIndex.value;
  const next = Math.max(
    0,
    Math.min(trackEfforts.value.length - 1, base + delta),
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
  const currentIdx = trackEfforts.value.indexOf(activeEffort.value);
  if (currentIdx >= 0) lastNonPersistentEffort.value = activeEffort.value;
  emit("update:selected-reasoning-effort", "persistent");
}

function fractionFromClientX(clientX: number): number {
  const trackEl = sliderRef.value;
  if (!trackEl) return 0;
  const rect = trackEl.getBoundingClientRect();
  if (rect.width <= 0) return 0;
  const raw = (clientX - rect.left - 13) / (rect.width - 26);
  return Math.max(0, Math.min(1, raw));
}

function onTrackPointerDown(event: PointerEvent): void {
  if (props.disabled || event.button !== 0) return;
  isKeyboardFocus.value = false;
  isDragging.value = true;
  const frac = fractionFromClientX(event.clientX);
  const idxFloat = frac * Math.max(1, trackEfforts.value.length - 1);
  dragIndexFloat.value = idxFloat;
  if (isPersistentSelected.value) {
    // Leave persistent on first touch of main track
    const nearest = Math.round(idxFloat);
    selectTrackIndex(nearest);
  }
  const target = event.currentTarget as HTMLElement | null;
  try {
    target?.setPointerCapture(event.pointerId);
  } catch {
    // Ignore synthetic pointer capture errors.
  }
  window.addEventListener("pointermove", onTrackPointerMove);
  window.addEventListener("pointerup", onTrackPointerUp);
  window.addEventListener("pointercancel", onTrackPointerUp);
}

function onTrackPointerMove(event: PointerEvent): void {
  if (!isDragging.value) return;
  const frac = fractionFromClientX(event.clientX);
  const idxFloat = frac * Math.max(1, trackEfforts.value.length - 1);
  dragIndexFloat.value = idxFloat;
}

function onTrackPointerUp(): void {
  if (!isDragging.value) return;
  isDragging.value = false;
  // Commit final snapped index; keep visual position until emit resolves
  if (dragIndexFloat.value !== null) {
    selectTrackIndex(Math.round(dragIndexFloat.value));
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      dragIndexFloat.value = null;
    });
  });
  window.removeEventListener("pointermove", onTrackPointerMove);
  window.removeEventListener("pointerup", onTrackPointerUp);
  window.removeEventListener("pointercancel", onTrackPointerUp);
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
    if (supported.length > 0 && !supported.includes(current)) {
      const preferred =
        meta.defaultReasoningEffort &&
        supported.includes(meta.defaultReasoningEffort)
          ? meta.defaultReasoningEffort
          : supported.find((effort) => effort !== "persistent") ||
            supported[0] ||
            "medium";
      emit("update:selected-reasoning-effort", preferred);
    }
  }
  switchToPowerView();
}

function syncPanelHeight(): void {
  nextTick(() => {
    const panel =
      view.value === "power"
        ? powerPanelRef.value
        : modelsPanelRef.value;
    if (panel) {
      const h = panel.offsetHeight;
      if (h > 0) panelHeight.value = h;
    }
    updatePopoverPosition();
  });
}

function switchToModelsView(): void {
  view.value = "models";
  nextTick(syncPanelHeight);
}

function switchToPowerView(): void {
  view.value = "power";
  nextTick(syncPanelHeight);
}

function onViewEnter(el: Element): void {
  const nextPanel = el as HTMLElement;
  // Pin entering panel over viewport so both views overlap cleanly during crossfade
  nextPanel.style.position = "absolute";
  nextPanel.style.left = "0";
  nextPanel.style.right = "0";
  nextPanel.style.top = "0";
  window.setTimeout(() => {
    nextPanel.style.position = "";
    nextPanel.style.left = "";
    nextPanel.style.right = "";
    nextPanel.style.top = "";
    syncPanelHeight();
  }, 280);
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
  const measuredHeight = panelHeight.value || 100;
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
    resizeObserver?.disconnect();
    resizeObserver = null;
    popoverStyle.value = {};
    return;
  }
  addLayoutListeners();
  nextTick(() => {
    syncPanelHeight();
    updatePopoverPosition();
    if (typeof ResizeObserver !== "undefined" && viewportRef.value) {
      resizeObserver = new ResizeObserver(() => {
        syncPanelHeight();
      });
      if (powerPanelRef.value)
        resizeObserver.observe(powerPanelRef.value);
      if (modelsPanelRef.value)
        resizeObserver.observe(modelsPanelRef.value);
    }
  });
});

onMounted(() => {
  document.addEventListener("pointerdown", onDocumentPointerDown);
  document.addEventListener("click", onDocumentClick);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onDocumentPointerDown);
  document.removeEventListener("click", onDocumentClick);
  window.removeEventListener("pointermove", onTrackPointerMove);
  window.removeEventListener("pointerup", onTrackPointerUp);
  window.removeEventListener("pointercancel", onTrackPointerUp);
  resizeObserver?.disconnect();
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
  transition: background-color 140ms ease;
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
  display: inline-block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #0d0d0d;
  font-size: 14px;
  font-weight: 400;
  line-height: 18px;
}

.cp-trigger-effort-stage {
  display: inline-grid;
  grid-template-columns: auto;
  align-items: center;
  flex: none;
  transition: min-width 240ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cp-model-effort-value {
  display: inline-block;
  flex: none;
  color: rgba(13, 13, 13, 0.494);
  font-size: 14px;
  font-weight: 400;
  line-height: 18px;
  white-space: nowrap;
  transition: color 180ms ease;
}

.cp-model-effort-value[data-effort="ultra"] {
  color: #924ff7;
}

.cp-model-effort-value[data-effort="persistent"] {
  color: #532d8d;
}

/* Continuous text morph (blur + fade + slide, matching Codex) */
.cp-effort-stack,
.cp-trigger-effort-stack {
  position: relative;
  display: inline-grid;
  align-items: center;
  justify-items: center;
}

.cp-effort-stack > * {
  grid-area: 1 / 1;
}

.cp-trigger-effort-stack > * {
  grid-area: 1 / 1;
}

.cp-effort-morph-stack-enter-active,
.cp-effort-morph-stack-leave-active {
  transition:
    opacity 160ms cubic-bezier(0.23, 1, 0.32, 1),
    filter 160ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cp-effort-morph-stack-leave-active {
  position: absolute;
}

.cp-effort-morph-stack-enter-from {
  opacity: 0;
  filter: blur(4px);
  transform: translateY(3px);
}

.cp-effort-morph-stack-leave-to {
  opacity: 0;
  filter: blur(4px);
  transform: translateY(-3px);
}

.cp-label-fade-enter-active,
.cp-label-fade-leave-active {
  transition: opacity 150ms ease;
}

.cp-label-fade-enter-from,
.cp-label-fade-leave-to {
  opacity: 0;
}

/* Popover card */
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
  transform-origin: bottom right;
}

.cp-popover-enter-active {
  transition:
    opacity 180ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cp-popover-leave-active {
  transition:
    opacity 120ms ease,
    transform 140ms ease;
}

.cp-popover-enter-from {
  opacity: 0;
  transform: translateY(6px) scale(0.97);
}

.cp-popover-leave-to {
  opacity: 0;
  transform: translateY(4px) scale(0.98);
}

/* Height-animated viewport for smooth view switching */
.cp-picker-viewport {
  position: relative;
  overflow: hidden;
  transition: height 280ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cp-view-switch-enter-active {
  transition:
    opacity 200ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cp-view-switch-leave-active {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  transition:
    opacity 120ms ease,
    transform 160ms ease;
}

.cp-view-switch-enter-from {
  opacity: 0;
  transform: translateX(14px);
}

.cp-view-switch-leave-to {
  opacity: 0;
  transform: translateX(-14px);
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

.cp-effort-title-stage {
  display: grid;
  place-items: center;
  min-height: 22px;
  min-width: 120px;
}

.cp-effort-title-stage > * {
  grid-area: 1 / 1;
}

.cp-power-effort-title {
  font-size: 15px;
  font-weight: 500;
  line-height: 21.43px;
  letter-spacing: normal;
  white-space: nowrap;
  text-align: center;
  transition: color 180ms ease;
  color: #0d0d0d;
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
  transition: background-color 140ms ease;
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

/* Slider container holds main track + orbit button (194 + 8 + 28 = 230px) */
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
  outline: none;
  cursor: pointer;
  touch-action: none;
  user-select: none;
}

.cp-power-track-surface {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 12px;
  background: #e3e4e4;
  box-shadow: inset 0 0 0 0.5px rgba(13, 13, 13, 0.08);
  transition: background-color 240ms ease, box-shadow 200ms ease;
}

.cp-power-slider.is-keyboard-focus:focus .cp-power-track-surface {
  box-shadow: 0 0 0 2px #0169cc;
}

.cp-power-slider-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 100%;
  border-radius: 12px 0 0 12px;
  background: #0285ff;
  transform: translateX(calc(var(--track-pos, 50%) - 100%));
  transition: transform 300ms cubic-bezier(0.23, 1, 0.32, 1),
    background-color 240ms ease;
  pointer-events: none;
}

.cp-power-slider.is-persistent .cp-power-slider-fill {
  transform: translateX(0);
}

.cp-power-slider.is-dragging .cp-power-slider-fill,
.cp-power-slider.is-dragging .cp-power-thumb {
  transition: none !important;
}

.cp-power-persistent-wash {
  position: absolute;
  inset: 0;
  border-radius: 12px;
  background: linear-gradient(90deg, #532d8d 0%, #6e44bc 50%, #532d8d 100%);
  opacity: 0;
  transition: opacity 260ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
}

.cp-power-persistent-wash.is-active {
  opacity: 1;
}

.cp-power-tick {
  position: absolute;
  top: 50%;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(13, 13, 13, 0.28);
  transform: translate(-50%, -50%) scale(1);
  transition:
    transform 240ms cubic-bezier(0.23, 1, 0.32, 1),
    background-color 180ms ease,
    opacity 180ms ease;
  pointer-events: none;
  z-index: 1;
}

.cp-power-tick[data-filled="true"] {
  background: rgba(255, 255, 255, 0.32);
}

.cp-power-tick.is-under-thumb {
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.6);
}

.cp-power-slider.is-persistent .cp-power-tick {
  background: rgba(255, 255, 255, 0.34);
}

.cp-power-thumb {
  position: absolute;
  top: -2px;
  left: 0;
  width: 100%;
  height: 28px;
  transform: translateX(var(--track-pos, 50%));
  transition: transform 300ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
  z-index: 3;
}

.cp-power-thumb-disc {
  margin-left: -14px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #ffffff;
  border: 0.5px solid rgba(13, 13, 13, 0.117);
  box-shadow: rgba(0, 0, 0, 0.1) 0 0 2px;
  transition:
    transform 280ms cubic-bezier(0.23, 1, 0.32, 1),
    opacity 200ms ease;
}

.cp-power-thumb-disc.is-off-track {
  transform: scale(0.45);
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
    background-color 220ms ease,
    color 200ms ease,
    box-shadow 220ms ease,
    transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.cp-power-orbit-button:hover {
  background: #f5f5f5;
  color: rgba(13, 13, 13, 0.7);
}

.cp-power-orbit-button:active {
  transform: scale(0.94);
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

/* Model list view */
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
  transition: background-color 120ms ease;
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
  transition: background-color 140ms ease;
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

@media (prefers-reduced-motion: reduce) {
  .cp-power-slider-fill,
  .cp-power-thumb,
  .cp-power-thumb-disc,
  .cp-picker-viewport,
  .cp-power-orbit-button {
    transition: none !important;
  }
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
