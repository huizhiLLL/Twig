import { defineComponent, h, type PropType, type VNodeChild } from "vue";

export type RichInlineSegment =
  | { kind: "text"; value: string }
  | { kind: "bold"; value: string; children?: RichInlineSegment[] }
  | { kind: "italic"; value: string; children?: RichInlineSegment[] }
  | { kind: "strikethrough"; value: string; children?: RichInlineSegment[] }
  | { kind: "code"; value: string }
  | { kind: "url"; value: string; href: string }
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
      return h(
        "a",
        {
          class: "message-file-link",
          href: segment.href,
          target: "_blank",
          rel: "noopener noreferrer",
          title: segment.href,
        },
        segment.value,
      );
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
