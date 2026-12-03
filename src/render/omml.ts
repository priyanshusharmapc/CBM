/**
 * Native Word equations (REQ-OUT-029, spec 05 section 43.7).
 *
 * LaTeX source -> KaTeX MathML (public, DOM-free `renderToString`) -> a small
 * MathML tree -> Office Math (OMML) components that the docx library writes
 * verbatim. Any formula KaTeX rejects, or that contains an element this
 * mapper does not know, returns null so the caller can fall back to the LaTeX
 * source in a math font (and report the fallback).
 *
 * The LGPL `mathml2omml` package was deliberately not used (licence); this is
 * a project-owned mapper over the MathML subset KaTeX emits.
 */
import katex from "katex";
import { ImportedXmlComponent } from "docx";

export const OMML_MAPPER_VERSION = "omml-1" as const;

interface MathNode {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly MathChild[];
}

type MathChild = MathNode | string;

class UnsupportedMathError extends Error {}

/* ------------------------------------------------------------------------ */
/* Minimal XML reader for KaTeX's well-formed MathML output.                  */
/* ------------------------------------------------------------------------ */

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_whole, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        return String.fromCodePoint(
          entity.startsWith("#x") ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10),
        );
    }
  });
}

function parseMathMl(xml: string): MathNode {
  let index = 0;
  const root: MathNode = { name: "#root", attributes: {}, children: [] };
  const stack: { name: string; attributes: Record<string, string>; children: MathChild[] }[] = [
    { name: root.name, attributes: {}, children: [] },
  ];
  while (index < xml.length) {
    const lt = xml.indexOf("<", index);
    const textEnd = lt === -1 ? xml.length : lt;
    if (textEnd > index) {
      const text = decodeEntities(xml.slice(index, textEnd));
      if (text.length > 0) {
        stack[stack.length - 1]!.children.push(text);
      }
    }
    if (lt === -1) {
      break;
    }
    const gt = xml.indexOf(">", lt);
    if (gt === -1) {
      throw new UnsupportedMathError("unterminated tag");
    }
    const tag = xml.slice(lt + 1, gt);
    index = gt + 1;
    if (tag.startsWith("/")) {
      const closed = stack.pop();
      if (closed === undefined || stack.length === 0) {
        throw new UnsupportedMathError("unbalanced tag");
      }
      stack[stack.length - 1]!.children.push({
        name: closed.name,
        attributes: closed.attributes,
        children: closed.children,
      });
      continue;
    }
    if (tag.startsWith("?") || tag.startsWith("!")) {
      continue;
    }
    const selfClosing = tag.endsWith("/");
    const body = selfClosing ? tag.slice(0, -1) : tag;
    const nameMatch = /^\s*([A-Za-z][\w:.-]*)/.exec(body);
    if (nameMatch === null) {
      throw new UnsupportedMathError("bad tag");
    }
    const attributes: Record<string, string> = {};
    for (const attribute of body.slice(nameMatch[0].length).matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
      attributes[attribute[1]!] = decodeEntities(attribute[2]!);
    }
    const element = { name: nameMatch[1]!, attributes, children: [] as MathChild[] };
    if (selfClosing) {
      stack[stack.length - 1]!.children.push(element);
    } else {
      stack.push(element);
    }
  }
  if (stack.length !== 1) {
    throw new UnsupportedMathError("unclosed tags");
  }
  // KaTeX wraps the <math> element in a <span class="katex">.
  const findMath = (children: readonly MathChild[]): MathNode | undefined => {
    for (const child of children) {
      if (typeof child === "string") {
        continue;
      }
      if (child.name === "math") {
        return child;
      }
      const nested = findMath(child.children);
      if (nested !== undefined) {
        return nested;
      }
    }
    return undefined;
  };
  const math = findMath(stack[0]!.children);
  if (math === undefined) {
    throw new UnsupportedMathError("no math element");
  }
  return math;
}

/* ------------------------------------------------------------------------ */
/* OMML construction                                                         */
/* ------------------------------------------------------------------------ */

function el(name: string, attributes?: Record<string, string>, ...children: (ImportedXmlComponent | string)[]): ImportedXmlComponent {
  const component = new ImportedXmlComponent(name, attributes);
  for (const child of children) {
    component.push(child);
  }
  return component;
}

function val(name: string, value: string): ImportedXmlComponent {
  return el(name, { "m:val": value });
}

type Sty = "p" | "i" | "b" | "bi";

function run(text: string, options: { readonly sty?: Sty; readonly scr?: string; readonly normalText?: boolean; readonly align?: boolean } = {}): ImportedXmlComponent {
  const props: ImportedXmlComponent[] = [];
  if (options.normalText === true) {
    props.push(el("m:nor"));
  }
  if (options.scr !== undefined) {
    props.push(val("m:scr", options.scr));
  }
  if (options.sty !== undefined) {
    props.push(val("m:sty", options.sty));
  }
  if (options.align === true) {
    props.push(el("m:aln"));
  }
  const children: ImportedXmlComponent[] = [];
  if (props.length > 0) {
    children.push(el("m:rPr", undefined, ...props));
  }
  children.push(el("m:t", { "xml:space": "preserve" }, text));
  return el("m:r", undefined, ...children);
}

/** A zero-width run so a structurally required argument never shows Word's empty placeholder box. */
function emptyArgument(): ImportedXmlComponent {
  return run("​");
}

function container(name: string, items: readonly ImportedXmlComponent[]): ImportedXmlComponent {
  return el(name, undefined, ...(items.length === 0 ? [emptyArgument()] : items));
}

const LARGE_OPERATORS = new Set([
  "∑", "∏", "∐", "∫", "∬", "∭", "∮", "∯", "∰", "⋃", "⋂", "⋁", "⋀", "⨁", "⨂", "⨀", "⨄", "⨆",
]);

const RELATIONS = new Set([
  "=", "<", ">", "≤", "≥", "≈", "≠", "≡", "∼", "≃", "≅", "∝", "→", "←", "↔", "⇒", "⇐", "⇔", "⟹", "⟸", "⟺", "↦", "∈", "∉", "⊂", "⊆", "⊃", "⊇",
]);

const PAIRED_BARS = new Set(["|", "∣", "‖", "∥"]);

function delimiter(begin: string, end: string, inner: ImportedXmlComponent[]): ImportedXmlComponent {
  // LibreOffice recognizes ASCII vertical bars as absolute-value delimiters.
  return el(
    "m:d",
    undefined,
    el("m:dPr", undefined, val("m:begChr", begin.replace("∣", "|")), val("m:endChr", end.replace("∣", "|"))),
    container("m:e", inner),
  );
}

const ACCENTS: Readonly<Record<string, string>> = {
  "^": "̂", "ˆ": "̂", "~": "̃", "˜": "̃", "¯": "̅", "‾": "̅", "→": "⃗",
  "⃗": "⃗", "˙": "̇", "¨": "̈", "ˇ": "̌", "˘": "̆", "´": "́", "`": "̀", "ˊ": "́", "ˋ": "̀",
};

function elements(node: MathNode): MathNode[] {
  return node.children.filter((child): child is MathNode => typeof child !== "string");
}

function textOf(node: MathChild): string {
  if (typeof node === "string") {
    return node;
  }
  return node.children.map(textOf).join("");
}

function variantStyle(variant: string | undefined, fallback: Sty): { sty?: Sty; scr?: string } {
  switch (variant) {
    case undefined:
      return { sty: fallback };
    case "normal":
      return { sty: "p" };
    case "italic":
      return { sty: "i" };
    case "bold":
      return { sty: "b" };
    case "bold-italic":
      return { sty: "bi" };
    case "double-struck":
      return { scr: "double-struck", sty: "p" };
    case "script":
    case "bold-script":
      return { scr: "script", sty: variant === "bold-script" ? "b" : "p" };
    case "fraktur":
    case "bold-fraktur":
      return { scr: "fraktur", sty: variant === "bold-fraktur" ? "b" : "p" };
    case "sans-serif":
    case "bold-sans-serif":
    case "sans-serif-italic":
    case "sans-serif-bold-italic":
      return { scr: "sans-serif", sty: variant.includes("bold") ? "b" : variant.includes("italic") ? "i" : "p" };
    case "monospace":
      return { scr: "monospace", sty: "p" };
    default:
      return { sty: fallback };
  }
}

function baseOperator(node: MathNode): string | null {
  if (node.name === "mo") {
    const text = textOf(node).trim();
    return LARGE_OPERATORS.has(text) ? text : null;
  }
  if (node.name === "mrow" || node.name === "mstyle") {
    const kids = elements(node);
    return kids.length === 1 ? baseOperator(kids[0]!) : null;
  }
  return null;
}

/** Converts a sequence of sibling MathML nodes (one mrow's children). */
function convertSequence(nodes: readonly MathNode[]): ImportedXmlComponent[] {
  const out: ImportedXmlComponent[] = [];
  // \left ... \right: a fenced row becomes one growing delimiter.
  if (
    nodes.length >= 2 &&
    nodes[0]!.name === "mo" &&
    nodes[0]!.attributes.fence === "true" &&
    nodes[nodes.length - 1]!.name === "mo" &&
    nodes[nodes.length - 1]!.attributes.fence === "true"
  ) {
    const begin = textOf(nodes[0]!).trim();
    const end = textOf(nodes[nodes.length - 1]!).trim();
    const inner = convertSequence(nodes.slice(1, -1));
    out.push(delimiter(begin, end, inner));
    return out;
  }
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!;
    if (node.name === "mo" && textOf(node) === "{") {
      let depth = 1;
      for (let close = index + 1; close < nodes.length; close += 1) {
        const candidate = nodes[close]!;
        if (candidate.name !== "mo") continue;
        const glyph = textOf(candidate);
        if (glyph === "{") depth += 1;
        if (glyph === "}") depth -= 1;
        if (depth === 0) {
          out.push(delimiter("{", "}", convertSequence(nodes.slice(index + 1, close))));
          index = close;
          break;
        }
      }
      if (depth === 0) continue;
    }
    // |x| and ‖x‖ written with plain bars: pair them into one delimiter so
    // Word does not space the bars like binary operators.
    if ((node.name === "mo" || node.name === "mi") && node.attributes.fence !== "true") {
      const bar = textOf(node).trim();
      if (PAIRED_BARS.has(bar)) {
        // The closing bar may carry a script (\|y\|^2): then the whole
        // delimiter takes that script.
        const isBar = (candidate: MathNode | undefined): boolean =>
          candidate !== undefined && (candidate.name === "mo" || candidate.name === "mi") && textOf(candidate).trim() === bar;
        const close = nodes.findIndex((candidate, position) => {
          if (position <= index) {
            return false;
          }
          if (isBar(candidate)) {
            return true;
          }
          return (candidate.name === "msup" || candidate.name === "msub" || candidate.name === "msubsup") && isBar(elements(candidate)[0]);
        });
        if (close > index + 1) {
          const fenced = delimiter(bar, bar, convertSequence(nodes.slice(index + 1, close)));
          const closer = nodes[close]!;
          const scripts = elements(closer).slice(1);
          if (closer.name === "msup" && scripts[0] !== undefined) {
            out.push(el("m:sSup", undefined, container("m:e", [fenced]), container("m:sup", convertNode(scripts[0]))));
          } else if (closer.name === "msub" && scripts[0] !== undefined) {
            out.push(el("m:sSub", undefined, container("m:e", [fenced]), container("m:sub", convertNode(scripts[0]))));
          } else if (closer.name === "msubsup" && scripts[1] !== undefined) {
            out.push(
              el(
                "m:sSubSup",
                undefined,
                container("m:e", [fenced]),
                container("m:sub", convertNode(scripts[0]!)),
                container("m:sup", convertNode(scripts[1])),
              ),
            );
          } else {
            out.push(fenced);
          }
          index = close;
          continue;
        }
      }
    }
    // Function application (\sin x, \log n, \lim ...): name + argument.
    const next = nodes[index + 1];
    if (
      next !== undefined &&
      next.name === "mo" &&
      textOf(next) === "⁡" &&
      nodes[index + 2] !== undefined &&
      !(nodes[index + 2]!.name === "mo" && textOf(nodes[index + 2]!) === "{")
    ) {
      out.push(
        el(
          "m:func",
          undefined,
          container("m:fName", convertNode(node)),
          container("m:e", convertNode(nodes[index + 2]!)),
        ),
      );
      index += 2;
      continue;
    }
    const nary = naryParts(node);
    if (nary !== null) {
      // The operand of a large operator runs to the next relation or row end.
      let stop = index + 1;
      while (stop < nodes.length) {
        const next = nodes[stop]!;
        if (next.name === "mo" && RELATIONS.has(textOf(next).trim())) {
          break;
        }
        stop += 1;
      }
      const operand = convertSequence(nodes.slice(index + 1, stop));
      const props: ImportedXmlComponent[] = [val("m:chr", nary.chr), val("m:limLoc", nary.limLoc)];
      if (nary.sub === null) {
        props.push(val("m:subHide", "1"));
      }
      if (nary.sup === null) {
        props.push(val("m:supHide", "1"));
      }
      out.push(
        el(
          "m:nary",
          undefined,
          el("m:naryPr", undefined, ...props),
          container("m:sub", nary.sub ?? []),
          container("m:sup", nary.sup ?? []),
          container("m:e", operand),
        ),
      );
      index = stop - 1;
      continue;
    }
    out.push(...convertNode(node));
  }
  return out;
}

function naryParts(
  node: MathNode,
): { chr: string; limLoc: "undOvr" | "subSup"; sub: ImportedXmlComponent[] | null; sup: ImportedXmlComponent[] | null } | null {
  const kids = elements(node);
  const loc = (op: string): "undOvr" | "subSup" => (op.startsWith("∫") || "∬∭∮∯∰".includes(op) ? "subSup" : "undOvr");
  if (node.name === "mo") {
    const op = baseOperator(node);
    return op === null ? null : { chr: op, limLoc: loc(op), sub: null, sup: null };
  }
  const op = kids[0] === undefined ? null : baseOperator(kids[0]);
  if (op === null) {
    return null;
  }
  switch (node.name) {
    case "munderover":
    case "msubsup":
      return { chr: op, limLoc: node.name === "msubsup" ? "subSup" : loc(op), sub: convertNode(kids[1]!), sup: convertNode(kids[2]!) };
    case "munder":
    case "msub":
      return { chr: op, limLoc: node.name === "msub" ? "subSup" : loc(op), sub: convertNode(kids[1]!), sup: null };
    case "mover":
    case "msup":
      return { chr: op, limLoc: node.name === "msup" ? "subSup" : loc(op), sub: null, sup: convertNode(kids[1]!) };
    default:
      return null;
  }
}

function requireChildren(node: MathNode, count: number): MathNode[] {
  const kids = elements(node);
  if (kids.length < count) {
    throw new UnsupportedMathError(`${node.name} needs ${String(count)} arguments`);
  }
  return kids;
}

function convertNode(node: MathNode): ImportedXmlComponent[] {
  switch (node.name) {
    case "math":
    case "semantics":
    case "mrow":
    case "mstyle":
    case "mpadded":
    case "mtd":
      return convertSequence(elements(node).filter((kid) => kid.name !== "annotation" && kid.name !== "annotation-xml"));
    case "annotation":
    case "annotation-xml":
    case "mphantom":
      return [];
    case "mi": {
      const text = textOf(node);
      const style = variantStyle(node.attributes.mathvariant, [...text].length > 1 ? "p" : "i");
      return [run(text, style)];
    }
    case "mn":
      return [run(textOf(node), variantStyle(node.attributes.mathvariant, "p"))];
    case "mo": {
      const text = textOf(node);
      // Invisible function application / times carry no glyph.
      if (text === "⁡" || text === "⁢" || text === "⁣") {
        return [];
      }
      return [run(text, variantStyle(node.attributes.mathvariant, "p"))];
    }
    case "mtext":
    case "ms":
      return [run(textOf(node), { normalText: true })];
    case "mspace": {
      const width = Number.parseFloat(node.attributes.width ?? "0");
      return Number.isFinite(width) && width >= 0.2 ? [run(width >= 0.9 ? " " : " ", { normalText: true })] : [];
    }
    case "msub": {
      const [base, sub] = requireChildren(node, 2);
      return [el("m:sSub", undefined, container("m:e", convertNode(base!)), container("m:sub", convertNode(sub!)))];
    }
    case "msup": {
      const [base, sup] = requireChildren(node, 2);
      return [el("m:sSup", undefined, container("m:e", convertNode(base!)), container("m:sup", convertNode(sup!)))];
    }
    case "msubsup": {
      const [base, sub, sup] = requireChildren(node, 3);
      return [
        el(
          "m:sSubSup",
          undefined,
          container("m:e", convertNode(base!)),
          container("m:sub", convertNode(sub!)),
          container("m:sup", convertNode(sup!)),
        ),
      ];
    }
    case "mfrac": {
      const [num, den] = requireChildren(node, 2);
      const thickness = (node.attributes.linethickness ?? "").replace(/[a-z%]+$/i, "");
      const noBar = thickness !== "" && Number.parseFloat(thickness) === 0;
      return [
        el(
          "m:f",
          undefined,
          ...(noBar ? [el("m:fPr", undefined, val("m:type", "noBar"))] : []),
          container("m:num", convertNode(num!)),
          container("m:den", convertNode(den!)),
        ),
      ];
    }
    case "msqrt":
      return [
        el(
          "m:rad",
          undefined,
          el("m:radPr", undefined, val("m:degHide", "1")),
          el("m:deg"),
          container("m:e", convertSequence(elements(node))),
        ),
      ];
    case "mroot": {
      const [base, degree] = requireChildren(node, 2);
      return [el("m:rad", undefined, container("m:deg", convertNode(degree!)), container("m:e", convertNode(base!)))];
    }
    case "mover":
    case "munder":
    case "munderover":
      return convertUnderOver(node);
    case "menclose": {
      const inner = convertSequence(elements(node));
      return (node.attributes.notation ?? "").includes("box") ? [el("m:borderBox", undefined, container("m:e", inner))] : inner;
    }
    case "mtable":
      return [convertTable(node)];
    case "merror":
      throw new UnsupportedMathError("KaTeX reported an error element");
    default:
      throw new UnsupportedMathError("unsupported MathML element " + node.name);
  }
}

function convertUnderOver(node: MathNode): ImportedXmlComponent[] {
  const kids = elements(node);
  const base = kids[0];
  if (base === undefined) {
    throw new UnsupportedMathError(node.name + " without base");
  }
  if (node.name === "mover" || node.name === "munder") {
    const script = kids[1];
    if (script === undefined) {
      throw new UnsupportedMathError(node.name + " without script");
    }
    const scriptText = textOf(script).trim();
    const isAccent = node.attributes.accent === "true" || node.attributes.accentunder === "true";
    if (node.name === "mover" && isAccent && script.name === "mo") {
      if (scriptText === "¯" || scriptText === "‾" || scriptText === "_") {
        return [el("m:bar", undefined, el("m:barPr", undefined, val("m:pos", "top")), container("m:e", convertNode(base)))];
      }
      const accent = ACCENTS[scriptText] ?? scriptText;
      return [el("m:acc", undefined, el("m:accPr", undefined, val("m:chr", accent)), container("m:e", convertNode(base)))];
    }
    if (node.name === "munder" && isAccent && script.name === "mo" && (scriptText === "_" || scriptText === "‾" || scriptText === "¯")) {
      return [el("m:bar", undefined, el("m:barPr", undefined, val("m:pos", "bot")), container("m:e", convertNode(base)))];
    }
    const name = node.name === "mover" ? "m:limUpp" : "m:limLow";
    return [el(name, undefined, container("m:e", convertNode(base)), container("m:lim", convertNode(script)))];
  }
  const [, under, over] = requireChildren(node, 3);
  const lower = el("m:limLow", undefined, container("m:e", convertNode(base)), container("m:lim", convertNode(under!)));
  return [el("m:limUpp", undefined, container("m:e", [lower]), container("m:lim", convertNode(over!)))];
}

function convertTable(node: MathNode): ImportedXmlComponent {
  const rows = elements(node).filter((row) => row.name === "mtr" || row.name === "mlabeledtr");
  const width = Math.max(1, ...rows.map((row) => elements(row).filter((cell) => cell.name === "mtd").length));
  const aligns = (node.attributes.columnalign ?? "center").split(/\s+/);
  // KaTeX uses a two-column, zero-gap table for a single aligned equation.
  // Keep each row in one math argument so a relation never loses its left
  // operand at a matrix cell boundary.
  if (width === 2 && node.attributes.columnalign === "right left" && node.attributes.columnspacing === "0em") {
    const equations = rows.map((row) => {
      const [left, right] = elements(row);
      const prefix = left === undefined ? [] : convertNode(left);
      return container("m:e", [
        // A continuation can begin with "=". LibreOffice needs an operand
        // before that relation to preserve it, even when the operand is blank.
        ...(prefix.length === 0 ? [emptyArgument()] : prefix),
        run("", { align: true }),
        ...(right === undefined ? [] : convertNode(right)),
      ]);
    });
    return el("m:eqArr", undefined, ...equations);
  }
  const columns: ImportedXmlComponent[] = [];
  for (let column = 0; column < width; column += 1) {
    const align = aligns[Math.min(column, aligns.length - 1)] ?? "center";
    columns.push(
      el(
        "m:mc",
        undefined,
        el("m:mcPr", undefined, val("m:count", "1"), val("m:mcJc", align === "left" ? "left" : align === "right" ? "right" : "center")),
      ),
    );
  }
  const matrixRows = rows.map((row) => {
    const cells = elements(row).filter((cell) => cell.name === "mtd");
    const converted = cells.map((cell) => container("m:e", convertNode(cell)));
    while (converted.length < width) {
      converted.push(container("m:e", []));
    }
    return el("m:mr", undefined, ...converted);
  });
  return el("m:m", undefined, el("m:mPr", undefined, el("m:mcs", undefined, ...columns)), ...matrixRows);
}

/* ------------------------------------------------------------------------ */
/* Public API                                                                */
/* ------------------------------------------------------------------------ */

export interface OmmlResult {
  /** `m:oMathPara` (display) or `m:oMath` (inline), ready as a paragraph child. */
  readonly component: ImportedXmlComponent;
}

/**
 * Converts LaTeX to an OMML component, or null when KaTeX rejects the source
 * or the MathML uses an element this mapper does not support. Never throws.
 */
export function latexToOmml(tex: string, display: boolean): OmmlResult | null {
  const source = tex.trim();
  if (source.length === 0) {
    return null;
  }
  let mathml: string;
  try {
    mathml = katex.renderToString(source, {
      output: "mathml",
      displayMode: display,
      throwOnError: true,
      strict: "ignore",
      trust: false,
    });
  } catch {
    return null;
  }
  try {
    const math = parseMathMl(mathml);
    const items = convertNode(math);
    if (items.length === 0) {
      return null;
    }
    const oMath = el("m:oMath", undefined, ...items);
    return {
      component: display
        ? el("m:oMathPara", undefined, el("m:oMathParaPr", undefined, val("m:jc", "center")), oMath)
        : oMath,
    };
  } catch (error) {
    if (error instanceof UnsupportedMathError) {
      return null;
    }
    throw error;
  }
}
