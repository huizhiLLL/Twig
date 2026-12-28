import { defineComponent, h, type PropType, type VNodeChild } from "vue";
import { toPreviewUrl } from "../../utils/previewLink";

export type RichInlineSegment =
  | { kind: "text"; value: string }
  | { kind: "bold"; value: string; children?: RichInlineSegment[] }
  | { kind: "italic"; value: string; children?: RichInlineSegment[] }
  | { kind: "strikethrough"; value: string; children?: RichInlineSegment[] }
  | { kind: "code"; value: string }
  | { kind: "url"; value: string; href: string; originalHref?: string }
  | {
      kind: "file";
      value: string;
      path: string;
      displayPath: string;
      downloadName: string;
      browseUrl?: string;
    };

export function renderRichInlineNodes(
  segments: RichInlineSegment[],
  browseUrlFor?: (path: string) => string,
): VNodeChild[] {
  return segments.map((segment) => {
    if (segment.kind === "text") return segment.value;
    if (segment.kind === "bold") {
      return h(
        "strong",
        { class: "message-bold-text" },
        segment.children
          ? renderRichInlineNodes(segment.children, browseUrlFor)
          : segment.value,
      );
    }
    if (segment.kind === "italic") {
      return h(
        "em",
        { class: "message-italic-text" },
        segment.children
          ? renderRichInlineNodes(segment.children, browseUrlFor)
          : segment.value,
      );
    }
    if (segment.kind === "strikethrough") {
      return h(
        "s",
        { class: "message-strikethrough-text" },
        segment.children
          ? renderRichInlineNodes(segment.children, browseUrlFor)
          : segment.value,
      );
    }
    if (segment.kind === "url") {
      const previewHref = toPreviewUrl(segment.href) || segment.href;
      const original = segment.originalHref || (toPreviewUrl(segment.href) ? segment.href : undefined);
      return h("span", { class: "message-preview-link-group" }, [
        h("a", { class: "message-file-link", href: previewHref, target: "_blank", rel: "noopener noreferrer", title: previewHref }, segment.value),
        ...(original
          ? [
              h(
                "button",
                {
                  type: "button",
                  class: "message-preview-copy-original",
                  "data-cp-copy-preview-original": original,
                  title: `复制原文: ${original}`,
                  "aria-label": `复制原文 ${original}`,
                },
                "复制原文",
              ),
            ]
          : []),
      ]);
    }
    if (segment.kind === "file") {
      const href = browseUrlFor
        ? browseUrlFor(segment.path)
        : segment.browseUrl || segment.path;
      return h(
        "a",
        {
          class: "message-file-link",
          href,
          target: "_blank",
          rel: "noopener noreferrer",
          title: segment.path,
        },
        segment.displayPath,
      );
    }
    return h("code", { class: "message-inline-code" }, segment.value);
  });
}

export default defineComponent({
  name: "InlineSegmentRender",
  props: {
    segments: { type: Array as PropType<RichInlineSegment[]>, required: true },
    browseUrlFor: {
      type: Function as PropType<(path: string) => string>,
      default: undefined,
    },
  },
  setup(props) {
    return () => renderRichInlineNodes(props.segments, props.browseUrlFor);
  },
});
