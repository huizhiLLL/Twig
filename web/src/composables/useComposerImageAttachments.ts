import { computed, ref } from "vue";

export type ComposerImageAttachment = {
  id: string;
  name: string;
  url: string;
  previewUrl: string;
  status: "uploading" | "ready" | "error";
  thumbnailFailed?: boolean;
  file?: File;
};

export type ComposerImageAttachmentOptions = {
  upload: (file: File) => Promise<string | null>;
  createPreviewUrl?: (file: File) => string;
  revokePreviewUrl?: (url: string) => void;
};

export function useComposerImageAttachments(
  options: ComposerImageAttachmentOptions,
) {
  const createPreviewUrl =
    options.createPreviewUrl ?? ((file: File) => URL.createObjectURL(file));
  const revokePreviewUrl =
    options.revokePreviewUrl ?? ((url: string) => URL.revokeObjectURL(url));

  const images = ref<ComposerImageAttachment[]>([]);

  const hasUnreadyImages = computed(() =>
    images.value.some((image) => image.status !== "ready"),
  );
  const uploadingImageCount = computed(
    () => images.value.filter((image) => image.status === "uploading").length,
  );
  const failedImageCount = computed(
    () => images.value.filter((image) => image.status === "error").length,
  );
  const readyImageUrls = computed(() =>
    images.value
      .filter((image) => image.status === "ready" && image.url)
      .map((image) => image.url),
  );

  function releasePreview(image: ComposerImageAttachment): void {
    if (image.previewUrl.startsWith("blob:")) {
      try {
        revokePreviewUrl(image.previewUrl);
      } catch {
        // Ignore preview cleanup errors.
      }
    }
  }

  function createId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function runUpload(
    id: string,
    file: File,
    isSessionActive: () => boolean,
  ): Promise<void> {
    let serverPath: string | null = null;
    try {
      serverPath = await options.upload(file);
    } catch {
      serverPath = null;
    }
    if (!isSessionActive()) return;
    const current = images.value.find((image) => image.id === id);
    if (!current || current.status !== "uploading") return;
    if (!serverPath) {
      current.status = "error";
      current.url = "";
      return;
    }
    current.url = `/codex-local-image?path=${encodeURIComponent(serverPath)}`;
    current.status = "ready";
    current.file = undefined;
  }

  function addFiles(files: File[], isSessionActive: () => boolean): void {
    if (files.length === 0) return;
    const added: ComposerImageAttachment[] = files.map((file) => {
      let previewUrl = "";
      try {
        previewUrl = createPreviewUrl(file);
      } catch {
        previewUrl = "";
      }
      return {
        id: createId(),
        name: file.name || "image.png",
        url: "",
        previewUrl,
        status: "uploading",
        file,
      };
    });
    images.value = [...images.value, ...added];
    for (const item of added) {
      if (item.file) {
        void runUpload(item.id, item.file, isSessionActive);
      }
    }
  }

  function retry(id: string, isSessionActive: () => boolean): void {
    const current = images.value.find((image) => image.id === id);
    if (!current || current.status !== "error" || !current.file) return;
    current.status = "uploading";
    void runUpload(current.id, current.file, isSessionActive);
  }

  function remove(id: string): void {
    const target = images.value.find((image) => image.id === id);
    images.value = images.value.filter((image) => image.id !== id);
    if (target) releasePreview(target);
  }

  function replaceFromUrls(urls: string[]): void {
    for (const image of images.value) releasePreview(image);
    images.value = urls.map((url, index) => ({
      id: createId(),
      name: `Image ${index + 1}`,
      url,
      previewUrl: url,
      status: "ready",
    }));
  }

  function clear(): void {
    for (const image of images.value) releasePreview(image);
    images.value = [];
  }

  return {
    images,
    hasUnreadyImages,
    uploadingImageCount,
    failedImageCount,
    readyImageUrls,
    addFiles,
    retry,
    remove,
    replaceFromUrls,
    clear,
  };
}
