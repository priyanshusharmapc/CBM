function GM_xmlhttpRequest(options) {
  const endpoint = "http://127.0.0.1:8130/cbm-qa";
  if (options.url !== endpoint || options.method !== "POST" ||
      options.anonymous !== true || typeof options.data !== "string") {
    throw new TypeError("Only the fixed local QA archive endpoint is allowed");
  }

  const requestId = crypto.randomUUID();
  let finished = false;
  const finish = (callback) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    callback();
  };
  const cancel = (callback) => finish(() => {
    void chrome.runtime.sendMessage({ kind: "cbm-archive-abort", requestId })
      .catch(() => {});
    callback();
  });
  const timer = setTimeout(() => cancel(options.ontimeout), options.timeout);

  void chrome.runtime.sendMessage({
    kind: "cbm-archive-request",
    requestId,
    body: options.data,
  }).then((result) => finish(() => {
    if (typeof result?.status === "number" &&
        typeof result.responseText === "string") {
      options.onload({ ...result, finalUrl: endpoint });
    } else if (result?.timeout === true) {
      options.ontimeout();
    } else {
      options.onerror();
    }
  }), () => finish(options.onerror));

  return { abort: () => cancel(options.onabort) };
}
