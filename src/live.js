// Optional foreground hints. Neither the native response stream nor the
// inbox's recovery reads depend on this connection being available.
(() => {
  const app = document.getElementById("app");
  if (
    !app ||
    !window.codexPhoneActivity ||
    window.codexPhoneLive ||
    !document.querySelector(
      'meta[name="codex-phone-interactions"][content="1"]',
    )
  )
    return;
  window.codexPhoneLive = true;
  const { route, validId, t } = window.codexPhoneActivity;
  let device = "",
    hash,
    socket,
    retry,
    timeout,
    attempts = 0;
  function notify(detail) {
    window.dispatchEvent(new CustomEvent("codex-phone-live", { detail }));
  }
  function receive(frame) {
    if (!frame || frame.deviceId !== device) return;
    if (frame.type === "progress") {
      return;
    }
    if (
      ["sync", "offline", "activity", "pending", "resolved"].includes(
        frame.type,
      )
    )
      notify(frame);
  }
  function stop() {
    clearTimeout(retry);
    clearTimeout(timeout);
    retry = null;
    const old = socket;
    socket = null;
    old?.close();
  }
  const visible = () => !document.hidden && navigator.onLine !== false;
  function retryLater() {
    stop();
    if (!device || !visible()) return;
    notify({ type: "offline", deviceId: device });
    const delay = Math.min(15000, 750 * 2 ** Math.min(attempts++, 5));
    retry = setTimeout(() => {
      retry = null;
      refresh();
    }, delay);
  }
  function open() {
    const url = new URL("/phone-api/live", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("deviceId", device);
    try {
      socket = new WebSocket(url.href);
    } catch {
      return retryLater();
    }
    const current = socket;
    timeout = setTimeout(retryLater, 12000);
    current.onerror = current.onclose = () => {
      if (socket === current) retryLater();
    };
    current.onmessage = ({ data }) => {
      if (socket !== current) return;
      if (route().device !== device || !visible()) return refresh();
      let frame;
      try {
        frame = JSON.parse(data);
      } catch {
        return;
      }
      if (frame?.deviceId !== device) return;
      attempts = 0;
      clearTimeout(timeout);
      timeout = setTimeout(retryLater, 40000);
      receive(frame);
    };
  }
  function refresh() {
    hash = location.hash;
    const next = visible() ? route().device : "";
    if (next !== device) {
      stop();
      attempts = 0;
      device = next;
    }
    if (!device) return;
    if (!socket && !retry) open();
  }
  // The pinned router may use replaceState.
  new MutationObserver(() => {
    if (hash !== location.hash) refresh();
  }).observe(app, { childList: true, subtree: true });
  for (const name of ["online", "offline", "pageshow", "hashchange", "storage"])
    window.addEventListener(name, refresh);
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", refresh);
  refresh();
})();
