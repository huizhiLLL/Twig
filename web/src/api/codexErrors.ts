function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export type CodexErrorCode =
  | "http_error"
  | "rpc_error"
  | "network_error"
  | "invalid_response"
  | "unknown_error";

export class CodexApiError extends Error {
  code: CodexErrorCode;
  method?: string;
  status?: number;

  constructor(
    message: string,
    options: { code: CodexErrorCode; method?: string; status?: number },
  ) {
    super(message);
    this.name = "CodexApiError";
    this.code = options.code;
    this.method = options.method;
    this.status = options.status;
  }
}

export function extractErrorMessage(
  payload: unknown,
  fallback: string,
): string {
  if (typeof payload === "string" && payload.length > 0) return payload;

  const record = asRecord(payload);
  if (!record) return fallback;

  const error = record.error;
  if (typeof error === "string" && error.length > 0) {
    return error;
  }

  const nested = asRecord(error);
  if (
    nested &&
    typeof nested.message === "string" &&
    nested.message.length > 0
  ) {
    return nested.message;
  }

  if (typeof record.message === "string" && record.message.length > 0) {
    return record.message;
  }
  if (typeof record.detail === "string" && record.detail.length > 0)
    return record.detail;

  return fallback;
}

export function normalizeCodexApiError(
  error: unknown,
  fallback: string,
  method?: string,
): CodexApiError {
  if (error instanceof CodexApiError) {
    return error;
  }

  if (error instanceof Error) {
    return new CodexApiError(error.message || fallback, {
      code: "unknown_error",
      method,
    });
  }

  return new CodexApiError(fallback, {
    code: "unknown_error",
    method,
  });
}

export function formatTurnStartError(error: unknown, chinese: boolean): string {
  const message = error instanceof Error ? error.message : String(error || "");
  const statusMatch = /failed with HTTP (\d{3})/i.exec(message);
  const status = statusMatch ? Number(statusMatch[1]) : 0;
  const isNetwork =
    /fetch failed|Failed to fetch|network_error|network request failed/i.test(
      message,
    );
  const isGatewayError = status === 502 || status === 503 || status === 504;
  if (isGatewayError || (isNetwork && status === 0)) {
    if (chinese) {
      return isGatewayError
        ? `网络中断（Cloudflare 网关 ${status}）：消息可能未发送成功，未自动重发。请检查外网连接，并在确认会话未收到后手动重试。`
        : "网络连接中断：消息可能未发送成功，未自动重发。请恢复网络并确认会话未收到后手动重试。";
    }
    return isGatewayError
      ? `Connection interrupted (Cloudflare ${status}): the message may not have been sent and was not auto-retried. Check your network and retry manually after confirming it did not reach the thread.`
      : "Connection lost: the message may not have been sent and was not auto-retried. Reconnect and retry manually after confirming it did not reach the thread.";
  }
  return message.length > 300 ? message.slice(0, 300) + "…" : message;
}
