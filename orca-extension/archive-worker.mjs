const endpoint = "http://127.0.0.1:8130/cbm-qa";
const pending = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 ||
      !sender.url?.startsWith("https://chatgpt.com/") ||
      !Number.isInteger(sender.tab?.id) ||
      typeof message?.requestId !== "string" ||
      !/^[a-f0-9-]{36}$/.test(message.requestId)) return;

  const key = `${sender.tab.id}:${message.requestId}`;
  if (message.kind === "cbm-archive-abort") {
    pending.get(key)?.abort();
    return;
  }
  if (message.kind !== "cbm-archive-request" ||
      typeof message.body !== "string" ||
      new TextEncoder().encode(message.body).byteLength > 1_500_000 ||
      pending.has(key)) return;

  const controller = new AbortController();
  pending.set(key, controller);
  const deadline = AbortSignal.timeout(29_000);
  void fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CBM-QA": "local-development" },
    body: message.body,
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.any([controller.signal, deadline]),
  }).then(async (response) => ({
    status: response.status,
    responseText: await response.text(),
  })).then(sendResponse, () => {
    sendResponse({ timeout: deadline.aborted });
  }).finally(() => pending.delete(key));
  return true;
});
