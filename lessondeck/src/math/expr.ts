// 함수 그래프의 식 (v0.80, SPEC 5장 "그래프"): 손으로 쓰는 대로 적은 식 → 계산하는 함수 + LaTeX.
// "2sin(x+pi/3)", "x^2-2x", "log_2 x", "|x-1|", "[x]", "√(x+1)", "x²", "sin^2 x" 처럼 곱하기와 괄호를 줄여 써도 알아본다.

export type Env = Record<string, number>;
export type Node =
  | { t: "num"; v: number }
  | { t: "var"; name: string }
  | { t: "neg"; a: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node; /** 곱하기 기호 없이 붙여 씀 */ tight?: boolean }
  /** base: 로그의 밑 · 거듭제곱근의 지수 */
  | { t: "fn"; name: string; a: Node; base?: Node }
  | { t: "abs"; a: Node }
  | { t: "floor"; a: Node };

export type Rel = "=" | "<" | ">" | "<=" | ">=";

/** 식 한 줄이 뜻하는 것 */
export type Parsed =
  /** y = f(x) */
  | { kind: "y"; f: Node; tex: string; params: string[] }
  /** x = f(y) (세로선 등) */
  | { kind: "x"; f: Node; tex: string; params: string[] }
  /** 왼쪽 - 오른쪽 = 0 (원·쌍곡선 등) */
  | { kind: "curve"; f: Node; tex: string; params: string[] }
  /** 부등식의 영역: f > 0. open이면 경계를 뺀다 */
  | { kind: "region"; f: Node; open: boolean; tex: string; params: string[] }
  | { kind: "point"; x: Node; y: Node; name: string; tex: string; params: string[] };

export class ExprError extends Error {}

const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
  cot: (x) => 1 / Math.tan(x),
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  ln: (x) => (x > 0 ? Math.log(x) : NaN),
  exp: Math.exp,
  sgn: Math.sign,
};
/** 긴 이름부터 (arcsin이 a·r·c·sin으로 읽히지 않게) */
const WORDS = [...Object.keys(FUNCS), "log", "sqrt", "cbrt", "root", "abs", "floor", "pi"].sort((a, b) => b.length - a.length);
/** 값을 정해 줄 수 있는 문자 */
export const PARAMS = ["a", "b", "c", "k", "m", "n", "p", "q", "r", "t"];

type Tok = { k: "num"; v: number } | { k: "word"; v: string } | { k: "sym"; v: string } | { k: "end" };

const SUP: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", ˣ: "x", ⁿ: "n" };
const SUB: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9" };

/** 여러 가지 글자를 한 가지로 */
export function normalize(src: string): string {
  return src
    .replace(/[⁰¹²³⁴-⁹⁻ˣⁿ]+/g, (m) => `^(${[...m].map((c) => SUP[c]).join("")})`)
    .replace(/[₀-₉]+/g, (m) => `_(${[...m].map((c) => SUB[c]).join("")})`)
    .replace(/[−–—]/g, "-")
    .replace(/[×·∙⋅]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[≤≦]/g, "<=")
    .replace(/[≥≧]/g, ">=")
    .replace(/=</g, "<=")
    .replace(/=>/g, ">=")
    .replace(/∛/g, "cbrt")
    .replace(/√/g, "sqrt")
    .replace(/π/g, "pi")
    .replace(/\*\*/g, "^")
    .replace(/[（]/g, "(")
    .replace(/[）]/g, ")")
    .replace(/[，]/g, ",");
}

function lex(src: string): Tok[] {
  const s = normalize(src);
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (num) {
      out.push({ k: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      const low = s.slice(i).toLowerCase();
      const w = WORDS.find((x) => low.startsWith(x));
      out.push({ k: "word", v: w ?? c.toLowerCase() });
      i += w?.length ?? 1;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "<=" || two === ">=") {
      out.push({ k: "sym", v: two });
      i += 2;
      continue;
    }
    if ("+-*/^()|[],=<>_{}".includes(c)) {
      out.push({ k: "sym", v: c === "{" ? "(" : c === "}" ? ")" : c });
      i++;
      continue;
    }
    throw new ExprError(`'${c}'는 알아볼 수 없는 글자입니다`);
  }
  out.push({ k: "end" });
  return out;
}

class Parser {
  private i = 0;
  /** |…| 안쪽 깊이: 안에서는 | 가 닫는 것 */
  private bars = 0;
  constructor(private toks: Tok[]) {}

  peek(): Tok {
    return this.toks[this.i];
  }
  is(v: string): boolean {
    const t = this.peek();
    return t.k === "sym" && t.v === v;
  }
  take(v: string): boolean {
    if (!this.is(v)) return false;
    this.i++;
    return true;
  }
  need(v: string, what: string) {
    if (!this.take(v)) throw new ExprError(what);
  }
  done(): boolean {
    return this.peek().k === "end";
  }

  sum(): Node {
    let a = this.product();
    for (;;) {
      if (this.take("+")) a = { t: "bin", op: "+", a, b: this.product() };
      else if (this.take("-")) a = { t: "bin", op: "-", a, b: this.product() };
      else return a;
    }
  }

  private product(): Node {
    // -2x는 -(2x): 앞의 빼기는 곱 전체에
    if (this.take("-")) return { t: "neg", a: this.product() };
    let a = this.unary();
    for (;;) {
      if (this.take("*")) a = { t: "bin", op: "*", a, b: this.unary() };
      else if (this.take("/")) a = { t: "bin", op: "/", a, b: this.unary() };
      else if (this.startsAtom()) a = { t: "bin", op: "*", a, b: this.power(), tight: true };
      else return a;
    }
  }

  private unary(): Node {
    if (this.take("-")) return { t: "neg", a: this.unary() };
    if (this.take("+")) return this.unary();
    return this.power();
  }

  /** 곱하기 기호 없이 이어질 수 있는 것 */
  private startsAtom(): boolean {
    const t = this.peek();
    if (t.k === "num" || t.k === "word") return true;
    return t.k === "sym" && (t.v === "(" || t.v === "[" || (t.v === "|" && !this.bars));
  }

  private power(): Node {
    const a = this.atom();
    if (!this.take("^")) return a;
    return { t: "bin", op: "^", a, b: this.exponent() };
  }

  private exponent(): Node {
    if (this.take("-")) return { t: "neg", a: this.exponent() };
    return this.power();
  }

  private atom(): Node {
    const t = this.peek();
    if (t.k === "end") throw new ExprError("식이 끝나지 않았습니다");
    if (t.k === "num") {
      this.i++;
      return { t: "num", v: t.v };
    }
    if (t.k === "sym") {
      if (this.take("(")) {
        const bars = this.bars;
        this.bars = 0;
        const a = this.sum();
        this.bars = bars;
        this.need(")", "괄호가 닫히지 않았습니다");
        return a;
      }
      if (this.take("[")) {
        const a = this.sum();
        this.need("]", "대괄호가 닫히지 않았습니다");
        return { t: "floor", a };
      }
      if (this.take("|")) {
        this.bars++;
        const a = this.sum();
        this.bars--;
        this.need("|", "절댓값 기호가 닫히지 않았습니다");
        return { t: "abs", a };
      }
      throw new ExprError(`'${t.v}' 자리가 맞지 않습니다`);
    }
    this.i++;
    const name = t.v;
    if (name === "pi" || name === "e" || name === "x" || name === "y" || PARAMS.includes(name)) return { t: "var", name };
    if (FUNCS[name] || WORDS.includes(name)) return this.call(name);
    throw new ExprError(`'${name}'는 쓸 수 없는 문자입니다`);
  }

  private call(name: string): Node {
    let base: Node | undefined;
    if (name === "log" && this.take("_")) base = this.atom();
    // sin^2 x = (sin x)^2
    const pow = name !== "sqrt" && name !== "cbrt" && this.take("^") ? this.exponent() : null;
    let a: Node;
    if (this.take("(")) {
      const bars = this.bars;
      this.bars = 0;
      a = this.sum();
      if (name === "root") {
        this.need(",", "root(3, x)처럼 쉼표로 나눠 적으세요");
        base = a;
        a = this.sum();
      }
      this.bars = bars;
      this.need(")", "괄호가 닫히지 않았습니다");
    } else {
      // 괄호 없이: sin 2x → sin(2x), sin x cos x → sin(x)·cos(x)
      const neg = this.take("-");
      a = this.power();
      while (name !== "sqrt" && name !== "cbrt" && this.startsAtom() && !this.isFunction()) a = { t: "bin", op: "*", a, b: this.power(), tight: true };
      if (neg) a = { t: "neg", a };
    }
    const node: Node = name === "abs" ? { t: "abs", a } : name === "floor" ? { t: "floor", a } : { t: "fn", name, a, ...(base ? { base } : {}) };
    return pow ? { t: "bin", op: "^", a: node, b: pow } : node;
  }

  private isFunction(): boolean {
    const t = this.peek();
    return t.k === "word" && t.v !== "pi" && t.v.length > 1;
  }
}

/** 분수 지수의 분모가 홀수면 음수의 거듭제곱도 (x^(1/3)) */
function pow(a: number, b: Node, env: Env): number {
  const e = evaluate(b, env);
  if (a < 0 && b.t === "bin" && b.op === "/" && b.a.t === "num" && b.b.t === "num" && b.b.v % 2 === 1) {
    const r = Math.pow(-a, e);
    return b.a.v % 2 ? -r : r;
  }
  return Math.pow(a, e);
}

export function evaluate(n: Node, env: Env): number {
  switch (n.t) {
    case "num":
      return n.v;
    case "var":
      return n.name === "pi" ? Math.PI : n.name === "e" ? Math.E : (env[n.name] ?? 1);
    case "neg":
      return -evaluate(n.a, env);
    case "abs":
      return Math.abs(evaluate(n.a, env));
    case "floor":
      return Math.floor(evaluate(n.a, env) + 1e-12);
    case "bin": {
      const a = evaluate(n.a, env);
      if (n.op === "^") return pow(a, n.b, env);
      const b = evaluate(n.b, env);
      return n.op === "+" ? a + b : n.op === "-" ? a - b : n.op === "*" ? a * b : a / b;
    }
    case "fn": {
      const a = evaluate(n.a, env);
      if (n.name === "log") {
        const base = n.base ? evaluate(n.base, env) : 10;
        return a > 0 && base > 0 && base !== 1 ? Math.log(a) / Math.log(base) : NaN;
      }
      if (n.name === "sqrt") return Math.sqrt(a);
      if (n.name === "cbrt") return Math.cbrt(a);
      if (n.name === "root") {
        const k = n.base ? evaluate(n.base, env) : 2;
        return a < 0 && k % 2 === 1 ? -Math.pow(-a, 1 / k) : Math.pow(a, 1 / k);
      }
      return FUNCS[n.name](a);
    }
  }
}

function walk(n: Node, fn: (n: Node) => void) {
  fn(n);
  if ("a" in n) walk(n.a, fn);
  if (n.t === "bin") walk(n.b, fn);
  if (n.t === "fn" && n.base) walk(n.base, fn);
}

const uses = (n: Node, name: string) => {
  let hit = false;
  walk(n, (x) => (hit ||= x.t === "var" && x.name === name));
  return hit;
};

function paramsOf(...ns: Node[]): string[] {
  const set = new Set<string>();
  for (const n of ns) walk(n, (x) => x.t === "var" && PARAMS.includes(x.name) && set.add(x.name));
  return PARAMS.filter((p) => set.has(p));
}

// ── LaTeX ──

const LEVEL = { sum: 1, product: 2, unary: 2, power: 4, atom: 5 };
const level = (n: Node): number =>
  n.t === "bin" ? (n.op === "+" || n.op === "-" ? LEVEL.sum : n.op === "^" ? LEVEL.power : n.op === "/" ? LEVEL.atom - 0.5 : LEVEL.product) : n.t === "neg" ? LEVEL.sum : n.t === "fn" && n.name !== "sqrt" && n.name !== "cbrt" && n.name !== "root" ? 3 : LEVEL.atom;
const wrap = (n: Node, min: number) => (level(n) < min ? `\\left(${toTex(n)}\\right)` : toTex(n));
const COMMANDS = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "ln", "log", "exp"]);

export function toTex(n: Node): string {
  switch (n.t) {
    case "num":
      return String(n.v);
    case "var":
      return n.name === "pi" ? "\\pi " : n.name;
    case "neg":
      return `-${wrap(n.a, LEVEL.product)}`;
    case "abs":
      return `\\left|${toTex(n.a)}\\right|`;
    case "floor":
      return `\\left[${toTex(n.a)}\\right]`;
    case "bin":
      if (n.op === "/") return `\\frac{${toTex(n.a)}}{${toTex(n.b)}}`;
      if (n.op === "^") {
        // (sin x)^2 → sin²x
        if (n.a.t === "fn" && COMMANDS.has(n.a.name) && !n.a.base && !(n.b.t === "neg")) return `\\${n.a.name}^{${toTex(n.b)}}${argTex(n.a.a)}`;
        return `${wrap(n.a, LEVEL.atom)}^{${toTex(n.b)}}`;
      }
      if (n.op === "*") {
        const dot = !n.tight || n.b.t === "num" ? "\\cdot " : "";
        return `${wrap(n.a, LEVEL.product)}${dot}${wrap(n.b, LEVEL.product)}`;
      }
      return `${toTex(n.a)}${n.op}${n.op === "-" || n.b.t === "neg" ? wrap(n.b, LEVEL.product) : toTex(n.b)}`;
    case "fn":
      if (n.name === "sqrt") return `\\sqrt{${toTex(n.a)}}`;
      if (n.name === "cbrt") return `\\sqrt[3]{${toTex(n.a)}}`;
      if (n.name === "root") return `\\sqrt[${n.base ? toTex(n.base) : ""}]{${toTex(n.a)}}`;
      return `${COMMANDS.has(n.name) ? `\\${n.name}` : `\\operatorname{${n.name}}`}${n.base ? `_{${toTex(n.base)}}` : ""}${argTex(n.a)}`;
  }
}

/** 함수의 괄호: x·2x·x²는 없이, 나머지는 묶어서 */
function argTex(a: Node): string {
  const plain = a.t === "num" || a.t === "var" || a.t === "abs" || (a.t === "bin" && ((a.op === "*" && a.tight && a.a.t === "num" && a.b.t === "var") || a.op === "/" || (a.op === "^" && a.a.t === "var")));
  return plain ? ` ${toTex(a)}` : `\\left(${toTex(a)}\\right)`;
}

const REL_TEX: Record<Rel, string> = { "=": "=", "<": "<", ">": ">", "<=": "\\leq ", ">=": "\\geq " };

/** 값 하나 (그릴 범위 등): 수나 "pi/2" 같은 식 */
export function parseValue(src: string, env: Env = {}): number {
  const p = new Parser(lex(src));
  const n = p.sum();
  if (!p.done() || uses(n, "x") || uses(n, "y")) throw new ExprError("숫자나 pi/2 같은 값을 적으세요");
  return evaluate(n, env);
}

/** 식 한 줄 읽기. 읽을 수 없으면 까닭을 담은 ExprError */
export function parseLine(src: string): Parsed {
  const text = src.trim();
  if (!text) throw new ExprError("식을 적으세요");
  // 점: (1, 2) · A(1, 2)
  const point = /^([A-Z]['′]?)?\s*[(（](.*)[)）]$/.exec(text);
  if (point && !/[=<>≤≥]/.test(text)) {
    const p = new Parser(lex(point[2]));
    let x: Node | null = null;
    try {
      x = p.sum();
    } catch {
      x = null;
    }
    if (x && p.take(",")) {
      const y = p.sum();
      if (!p.done()) throw new ExprError("점은 (1, 2)처럼 적으세요");
      if (uses(x, "x") || uses(x, "y") || uses(y, "x") || uses(y, "y")) throw new ExprError("점의 좌표에는 x, y를 쓸 수 없습니다");
      const name = point[1] ?? "";
      return { kind: "point", x, y, name, tex: `${name ? `\\mathrm{${name}}` : ""}(${toTex(x)},\\ ${toTex(y)})`, params: paramsOf(x, y) };
    }
  }
  // f(x) = … 는 y = … 와 같다
  const named = /^\s*([fgh])\s*\(\s*x\s*\)\s*=/.exec(text);
  const p = new Parser(lex(named ? `y=${text.slice(named[0].length)}` : text));
  const left = p.sum();
  const t = p.peek();
  if (t.k === "end") {
    if (uses(left, "y")) throw new ExprError("y가 있으면 = 로 이은 식으로 적으세요");
    return { kind: "y", f: left, tex: `y=${toTex(left)}`, params: paramsOf(left) };
  }
  const rel = t.k === "sym" && ["=", "<", ">", "<=", ">="].includes(t.v) ? (t.v as Rel) : null;
  if (!rel) throw new ExprError("식을 끝까지 읽지 못했습니다");
  p.take(rel);
  const right = p.sum();
  if (!p.done()) throw new ExprError("= 나 부등호는 한 번만 쓸 수 있습니다");
  const params = paramsOf(left, right);
  const lhs = named ? `${named[1]}(x)` : toTex(left);
  const tex = `${lhs}${REL_TEX[rel]}${toTex(right)}`;
  const isVar = (n: Node, name: string) => n.t === "var" && n.name === name;
  if (rel === "=") {
    if (isVar(left, "y") && !uses(right, "y")) return { kind: "y", f: right, tex, params };
    if (isVar(right, "y") && !uses(left, "y")) return { kind: "y", f: left, tex, params };
    if (isVar(left, "x") && !uses(right, "x")) return { kind: "x", f: right, tex, params };
    if (isVar(right, "x") && !uses(left, "x")) return { kind: "x", f: left, tex, params };
  }
  if (![left, right].some((n) => uses(n, "x") || uses(n, "y"))) throw new ExprError("x나 y가 들어간 식을 적으세요");
  const [big, small] = rel === "<" || rel === "<=" ? [right, left] : [left, right];
  const f: Node = { t: "bin", op: "-", a: big, b: small };
  return rel === "=" ? { kind: "curve", f, tex, params } : { kind: "region", f, open: rel === "<" || rel === ">", tex, params };
}
