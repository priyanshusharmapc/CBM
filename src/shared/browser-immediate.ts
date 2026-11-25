const tasks = new Map<number, () => void>();
let nextHandle = 0;
let channel: MessageChannel | undefined;

function closeWhenIdle(): void {
  if (tasks.size === 0 && channel !== undefined) {
    channel.port1.close();
    channel.port2.close();
    channel = undefined;
  }
}

function run(handle: number): void {
  const task = tasks.get(handle);
  tasks.delete(handle);
  try { task?.(); } finally { closeWhenIdle(); }
}

export function setImmediate<Args extends unknown[]>(callback: (...args: Args) => void, ...args: Args): number {
  if (typeof callback !== "function") throw new TypeError("Immediate callback must be a function");
  const handle = ++nextHandle;
  tasks.set(handle, () => callback(...args));
  if (typeof MessageChannel === "undefined") {
    setTimeout(() => run(handle), 0);
  } else {
    if (channel === undefined) {
      channel = new MessageChannel();
      channel.port1.onmessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data === "number") run(event.data);
      };
    }
    channel.port2.postMessage(handle);
  }
  return handle;
}

export function clearImmediate(handle: number): void {
  tasks.delete(handle);
  closeWhenIdle();
}

// JSZip's browser shim compares window-message source identity with self.
// A userscript sandbox can wrap self, stranding every ZIP continuation. Install
// the missing capability before dependencies load, without window-message IPC.
const scope = (typeof self === "undefined" ? globalThis : self) as unknown as {
  setImmediate?: typeof setImmediate;
  clearImmediate?: typeof clearImmediate;
};
if (typeof scope.setImmediate !== "function") {
  scope.setImmediate = setImmediate;
  scope.clearImmediate = clearImmediate;
}
