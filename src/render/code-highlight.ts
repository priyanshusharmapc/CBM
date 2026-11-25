/**
 * Round 10: small deterministic syntax colouring for DOCX code blocks.
 * Presentation only: the segments always concatenate back to the exact code,
 * and an unknown language (or none) is left uncoloured.
 */
export type CodeTokenKind = "plain" | "comment" | "string" | "keyword" | "number" | "literal";

export interface CodeToken {
  readonly kind: CodeTokenKind;
  readonly text: string;
}

interface LanguageRules {
  readonly line: readonly string[];
  readonly block: readonly (readonly [string, string])[];
  readonly quotes: readonly string[];
  readonly triple: boolean;
  readonly keywords: ReadonlySet<string>;
  readonly literals: ReadonlySet<string>;
  readonly caseInsensitive: boolean;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/u).filter((word) => word.length > 0));
const C_LITERALS = words("true false null undefined NaN Infinity nil");
const JS = words("as async await break case catch class const continue debugger default delete do else enum export extends finally for from function if implements import in instanceof interface let new of package private protected public readonly return static super switch this throw try type typeof var void while with yield");
const PY = words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case");
const SH = words("if then else elif fi for while until do done case esac in function return local export set unset echo exit source alias");
const C_LIKE = words("abstract auto bool break byte case catch char class const continue default do double else enum extends final finally float for fn func go goto if impl implements import int interface let long loop match mod mut namespace new package private protected pub public return self short static struct super switch this throw throws trait try type typedef union unsafe unsigned use using var void volatile where while");
const SQL = words("select from where insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset as and or not null is in like between distinct union all case when then else end primary key foreign references default");

const RULES: Record<string, LanguageRules> = {
  js: { line: ["//"], block: [["/*", "*/"]], quotes: ['"', "'", "`"], triple: false, keywords: JS, literals: C_LITERALS, caseInsensitive: false },
  py: { line: ["#"], block: [], quotes: ['"', "'"], triple: true, keywords: PY, literals: words("True False None"), caseInsensitive: false },
  sh: { line: ["#"], block: [], quotes: ['"', "'"], triple: false, keywords: SH, literals: words("true false"), caseInsensitive: false },
  c: { line: ["//"], block: [["/*", "*/"]], quotes: ['"', "'"], triple: false, keywords: C_LIKE, literals: C_LITERALS, caseInsensitive: false },
  json: { line: [], block: [], quotes: ['"'], triple: false, keywords: words(""), literals: words("true false null"), caseInsensitive: false },
  sql: { line: ["--"], block: [["/*", "*/"]], quotes: ["'", '"'], triple: false, keywords: SQL, literals: words("true false null"), caseInsensitive: true },
  yaml: { line: ["#"], block: [], quotes: ['"', "'"], triple: false, keywords: words(""), literals: words("true false null yes no"), caseInsensitive: false },
};

const ALIASES: Record<string, keyof typeof RULES> = {
  js: "js", javascript: "js", jsx: "js", mjs: "js", cjs: "js", ts: "js", typescript: "js", tsx: "js",
  py: "py", python: "py", python3: "py",
  sh: "sh", bash: "sh", shell: "sh", zsh: "sh", console: "sh", powershell: "sh", ps1: "sh",
  c: "c", h: "c", cpp: "c", "c++": "c", cs: "c", csharp: "c", java: "c", go: "c", golang: "c", rust: "c", rs: "c",
  kotlin: "c", kt: "c", swift: "c", php: "c", scala: "c", dart: "c",
  json: "json", jsonc: "json", sql: "sql", yaml: "yaml", yml: "yaml", toml: "yaml",
};

export function highlightCode(code: string, language: string | null): readonly CodeToken[] {
  const key = language === null ? undefined : ALIASES[language.trim().toLowerCase()];
  const rules = key === undefined ? undefined : RULES[key];
  if (rules === undefined) {
    return [{ kind: "plain", text: code }];
  }
  return scan(code, rules);
}

function scan(code: string, rules: LanguageRules): CodeToken[] {
  const tokens: CodeToken[] = [];
  const push = (kind: CodeTokenKind, text: string): void => {
    if (text.length === 0) return;
    const last = tokens[tokens.length - 1];
    if (last !== undefined && last.kind === kind) {
      tokens[tokens.length - 1] = { kind, text: last.text + text };
    } else {
      tokens.push({ kind, text });
    }
  };
  let index = 0;
  while (index < code.length) {
    const rest = code.slice(index);
    const line = rules.line.find((marker) => rest.startsWith(marker));
    if (line !== undefined) {
      const end = code.indexOf("\n", index);
      const stop = end === -1 ? code.length : end;
      push("comment", code.slice(index, stop));
      index = stop;
      continue;
    }
    const block = rules.block.find(([open]) => rest.startsWith(open));
    if (block !== undefined) {
      const end = code.indexOf(block[1], index + block[0].length);
      const stop = end === -1 ? code.length : end + block[1].length;
      push("comment", code.slice(index, stop));
      index = stop;
      continue;
    }
    const quote = rules.quotes.find((mark) => rest.startsWith(mark));
    if (quote !== undefined) {
      const tripleMark = quote.repeat(3);
      if (rules.triple && rest.startsWith(tripleMark)) {
        const end = code.indexOf(tripleMark, index + 3);
        const stop = end === -1 ? code.length : end + 3;
        push("string", code.slice(index, stop));
        index = stop;
        continue;
      }
      let cursor = index + 1;
      while (cursor < code.length && code[cursor] !== quote && (quote === "`" || code[cursor] !== "\n")) {
        cursor += code[cursor] === "\\" ? 2 : 1;
      }
      const stop = Math.min(code.length, code[cursor] === quote ? cursor + 1 : cursor);
      push("string", code.slice(index, stop));
      index = stop;
      continue;
    }
    const number = /^(?:0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)/u.exec(rest);
    if (number !== null && !/[\p{L}\p{N}_$]/u.test(code[index - 1] ?? "")) {
      push("number", number[0]);
      index += number[0].length;
      continue;
    }
    const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(rest);
    if (word !== null) {
      const value = rules.caseInsensitive ? word[0].toLowerCase() : word[0];
      push(rules.keywords.has(value) ? "keyword" : rules.literals.has(value) ? "literal" : "plain", word[0]);
      index += word[0].length;
      continue;
    }
    push("plain", code[index] ?? "");
    index += 1;
  }
  return tokens;
}
