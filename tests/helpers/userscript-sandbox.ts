import { readFile } from "node:fs/promises";

// A privileged userscript can see a wrapped self while message events retain
// the real window as their source. Keep browser methods bound to their owner.
export async function wrappedUserscriptSource(): Promise<string> {
  const source = await readFile(new URL("../../dist/chatgpt-backup-manager.user.js", import.meta.url), "utf8");
  return `(function(self) {\n${source}\n})(new Proxy(window, {
    set(target, key, value) { return Reflect.set(target, key, value, target); },
    get(target, key) {
      const value = Reflect.get(target, key, target);
      return ["postMessage", "addEventListener", "removeEventListener"].includes(key) && typeof value === "function"
        ? value.bind(target) : value;
    }
  }));`;
}
