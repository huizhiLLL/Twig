const PREVIEW_ORIGIN = "https://dev.huizhi.ink";
const LOCAL_PREVIEW_PORT = "3000";
const ALLOWED_AUTHORITIES = new Set([
  `localhost:${LOCAL_PREVIEW_PORT}`,
  ["127.0.0.1", LOCAL_PREVIEW_PORT].join(":"),
  `[::1]:${LOCAL_PREVIEW_PORT}`,
]);

export const LOCAL_PREVIEW_URL_PATTERN =
  /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):3000(?=[/?#\s<>"'`，。；：！？、()[\]{}「」『』《》]|$)[^\s<>"'`，。；：！？、()[\]{}「」『』《》]*/giu;

export function toPreviewUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!/^https?:\/\//iu.test(value)) return null;
  const withoutProtocol = value.replace(/^https?:\/\//iu, "");
  const boundary = withoutProtocol.search(/[/?#]/u);
  const authority = (
    boundary === -1 ? withoutProtocol : withoutProtocol.slice(0, boundary)
  ).toLowerCase();
  if (!ALLOWED_AUTHORITIES.has(authority)) return null;
  try {
    const parsed = new URL(value);
    return PREVIEW_ORIGIN + parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return null;
  }
}

export function rewriteLocalPreviewTarget(raw: string): {
  href: string;
  originalHref?: string;
} {
  const preview = toPreviewUrl(raw);
  return preview ? { href: preview, originalHref: raw.trim() } : { href: raw };
}
