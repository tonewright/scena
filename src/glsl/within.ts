import { within, type Layer } from "../contract/shading.ts";

type Token = { readonly text: string; readonly at: number };

const TOKENS = /[A-Za-z_]\w*|\d[\w.]*|\.\d[\w.]*|[^\s\w]/g;
const DIRECTIVES = /^[ \t]*#(?:[^\n\\]|\\[\s\S])*/gm;
const MACROS = /^[ \t]*#[ \t]*define[ \t]+(\w+)/gm;
const QUALIFIERS = new Set(["const", "highp", "mediump", "lowp", "flat", "smooth", "centroid", "invariant", "uniform", "in", "out"]);
const NAMED = /^[A-Za-z_]/;

/**
 * A layer's text, renamed for use in one shader with the shading and other layers. Every name it declares outside its
 * functions, and its textures and values, get the layer's prefix. Line numbers do not change.
 */
export function textWithin(layer: Layer, text: string): string {
  const own = new Set(["surface", "shade", ...layer.textures.flatMap((one) => [one, `has_${one}`])]);
  // Collected from both of its texts, because `shade` may call what is written with `surface`.
  for (const one of [layer.surface, layer.shade]) for (const name of declared(one ?? "")) own.add(name);
  const read: Readonly<Record<string, object>> = { material: layer.values, scene: layer.scene };

  const bare = withoutComments(text);
  const tokens = tokensOf(bare);
  const members = membersOf(tokens);
  let [out, from] = ["", 0];
  tokens.forEach(({ text: word, at }, i) => {
    const kept = tokens[i - 1]?.text === "." ? !Object.hasOwn(read[tokens[i - 2]?.text] ?? {}, word) : !own.has(word) || members.has(at);
    if (kept) return;
    const [, has = "", name] = /^(has_)?(.*)$/.exec(word)!;
    out += text.slice(from, at) + (has && layer.textures.includes(name) ? has + within(layer, name) : within(layer, word.replace(/^_/, "x_")));
    from = at + word.length;
  });
  return out + text.slice(from);
}

/** Leave identifiers and macro bodies intact when checking which passes a shading reads. */
export function withoutComments(text: string): string {
  const opening = /\/\/|\/\*/g;
  let out = "", from = 0;
  for (let match; (match = opening.exec(text));) {
    const close = match[0] === "//" ? "\n" : "*/";
    const end = text.indexOf(close, opening.lastIndex);
    const after = end < 0 ? text.length : end + close.length;
    out += text.slice(from, match.index) + spaces(text.slice(match.index, after));
    opening.lastIndex = from = after;
  }
  return out + text.slice(from);
}

/** The macros `text` defines, which would otherwise stay defined in the text after it. */
export function macrosOf(text: string): readonly string[] {
  return [...withoutComments(text).matchAll(MACROS)].map(([, name]) => name);
}

/** Every name `text` declares outside its functions, macros included. */
function declared(text: string): readonly string[] {
  const tokens = tokensOf(withoutComments(text).replace(DIRECTIVES, spaces));
  const names = [...macrosOf(text)];
  let i = 0;
  const is = (one: string) => tokens[i]?.text === one;
  while (i < tokens.length) {
    while (QUALIFIERS.has(tokens[i]?.text)) i++;
    if (is("precision")) {
      i = past(tokens, i, ";") + 1;
      continue;
    }
    if (is("struct")) {
      names.push(tokens[i + 1]?.text ?? "");
      i = past(tokens, i, "{");
      i = past(tokens, i + 1, "}") + 1;
    } else {
      i++;
    }
    while (is("[")) i = past(tokens, i + 1, "]") + 1;
    if (tokens[i + 1]?.text === "(") {
      names.push(tokens[i].text);
      i = past(tokens, i + 2, ")") + 1;
      i = is("{") ? past(tokens, i + 1, "}") + 1 : i + 1;
      continue;
    }
    while (i < tokens.length && !is(";")) {
      if (NAMED.test(tokens[i].text)) names.push(tokens[i].text);
      i = past(tokens, i, ",", ";");
      if (is(",")) i++;
    }
    i++;
  }
  return names;
}

/** The index of the first of `ends` from `i` on that is not inside brackets. */
function past(tokens: readonly Token[], i: number, ...ends: readonly string[]): number {
  for (let depth = 0; i < tokens.length; i++) {
    const { text } = tokens[i];
    if (depth === 0 && ends.includes(text)) return i;
    if ("([{".includes(text)) depth++;
    if (")]}".includes(text)) depth--;
  }
  return i;
}

/** The positions of struct member names. They are read after a dot, where names are not changed. */
function membersOf(tokens: readonly Token[]): ReadonlySet<number> {
  const members = new Set<number>();
  tokens.forEach(({ text }, i) => {
    if (text !== "struct") return;
    const from = past(tokens, i, "{") + 1;
    const to = past(tokens, from, "}");
    for (let at = from + 1; at < to; at++) {
      const isName = NAMED.test(tokens[at].text) && [";", ",", "["].includes(tokens[at + 1]?.text);
      if (isName && tokens[at - 1].text !== "[" && !QUALIFIERS.has(tokens[at].text)) members.add(tokens[at].at);
    }
  });
  return members;
}

function tokensOf(text: string): readonly Token[] {
  return [...text.matchAll(TOKENS)].map(({ 0: one, index }) => ({ text: one, at: index }));
}

function spaces(text: string): string {
  return text.replace(/[^\n]/g, " ");
}
