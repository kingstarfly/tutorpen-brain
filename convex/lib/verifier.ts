// The deterministic maths verifier. The same checks run as Python/SymPy in a
// Daytona sandbox and as exact TypeScript rationals; the tutor only shows
// numbers that one of them has reproduced.
import { evaluate, parseRational, SAFE_EXPRESSION, show, eq } from './rational';

export type Check = { id: string; expr: string; expected?: string };
export type CheckResult = {
  id: string;
  value: string | null;
  ok: boolean;
};
export type VerifierEngine = 'daytona-sympy' | 'typescript-rational';
export type Verification = {
  engine: VerifierEngine;
  results: CheckResult[];
  allOk: boolean;
  /** Why the sandbox was not used, when the TypeScript engine answered. */
  fallbackReason?: string;
};

const judge = (value: string | null, expected?: string) => {
  if (value === null) return false;
  if (expected === undefined) return true;
  const a = parseRational(value);
  const b = parseRational(expected);
  return !!a && !!b && eq(a, b);
};

export function verifyLocally(checks: Check[]): CheckResult[] {
  return checks.map((check) => {
    let value: string | null = null;
    try {
      value = show(evaluate(check.expr));
    } catch {
      value = null;
    }
    return { id: check.id, value, ok: judge(value, check.expected) };
  });
}

const MARK = 'TUTORPEN_VERIFY::';

/** Python source for the sandbox. Expressions are whitelisted, then passed as data, never as code. */
export function pythonProgram(checks: Check[]): string {
  const safe = checks.filter((c) => SAFE_EXPRESSION.test(c.expr));
  const payload = JSON.stringify(safe.map((c) => ({ id: c.id, expr: c.expr })));
  return `import json
from sympy import Rational, nsimplify
from sympy.parsing.sympy_parser import parse_expr, standard_transformations, rationalize, implicit_multiplication

T = standard_transformations + (rationalize, implicit_multiplication)
checks = json.loads(${JSON.stringify(payload)})
out = []
for c in checks:
    try:
        v = Rational(nsimplify(parse_expr(c["expr"], transformations=T, evaluate=True, local_dict={}, global_dict={"Integer": __import__("sympy").Integer, "Rational": Rational, "Float": __import__("sympy").Float})))
        out.append({"id": c["id"], "value": str(v.p) if v.q == 1 else f"{v.p}/{v.q}"})
    except Exception:
        out.append({"id": c["id"], "value": None})
print("${MARK}" + json.dumps(out))
`;
}

export function parsePythonOutput(
  stdout: string,
  checks: Check[],
): CheckResult[] | null {
  const line = stdout
    .split('\n')
    .reverse()
    .find((l) => l.startsWith(MARK));
  if (!line) return null;
  try {
    const rows = JSON.parse(line.slice(MARK.length)) as {
      id: string;
      value: string | null;
    }[];
    const byId = new Map(rows.map((r) => [r.id, r.value]));
    return checks.map((check) => {
      const raw = byId.get(check.id) ?? null;
      const value = raw !== null && parseRational(raw) ? raw : null;
      return { id: check.id, value, ok: judge(value, check.expected) };
    });
  } catch {
    return null;
  }
}

/**
 * Run the checks in the sandbox when one is available; otherwise, or when the
 * sandbox fails, answer with the TypeScript engine. If both ran and disagree,
 * nothing is marked verified.
 */
export async function verify(
  checks: Check[],
  runPython?: (source: string) => Promise<string>,
): Promise<Verification> {
  const local = verifyLocally(checks);
  const localAnswer = (reason?: string): Verification => ({
    engine: 'typescript-rational',
    results: local,
    allOk: local.every((r) => r.ok),
    ...(reason ? { fallbackReason: reason } : {}),
  });
  if (!checks.length) return localAnswer();
  if (!runPython) return localAnswer('Daytona is not configured');
  let remote: CheckResult[] | null;
  try {
    remote = parsePythonOutput(await runPython(pythonProgram(checks)), checks);
  } catch (error) {
    return localAnswer(
      `Daytona run failed: ${error instanceof Error ? error.message.slice(0, 120) : 'unknown error'}`,
    );
  }
  if (!remote) return localAnswer('Daytona returned no readable result');
  const agreed = remote.map((r, i) => ({
    ...r,
    ok: r.ok && local[i].ok && r.value === local[i].value,
  }));
  return {
    engine: 'daytona-sympy',
    results: agreed,
    allOk: agreed.every((r) => r.ok),
  };
}
