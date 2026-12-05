"""Prove the per-key Cookie merge abstraction, including tombstones.

Requires z3-solver==4.15.4.0. Integers model monotonic revisions before u64
exhaustion; the final counterexample explicitly checks that implementation limit.
This does not prove Rust compilation, server behavior, or all application state.
"""
from itertools import combinations
from z3 import And, BitVec, BitVecVal, Bool, BoolVal, If, Implies, Int, Not, Or, Solver, String, sat, unsat


def state(name):
    return (Int(name + '_revision'), Bool(name + '_present'), String(name + '_value'))


def equal(a, b):
    # Deleted Cookie payloads are equivalent regardless of their unused value.
    return And(a[0] == b[0], a[1] == b[1], Implies(a[1], a[2] == b[2]))


def payload_equal(a, b):
    return And(a[1] == b[1], Implies(a[1], a[2] == b[2]))


def merge(target, baseline, fork):
    # portal.rs::merge_cookie_delta: unchanged baseline or older fork is skipped.
    accept = And(fork[0] != baseline[0], fork[0] > target[0])
    return tuple(If(accept, f, t) for t, f in zip(target, fork))


def valid(baseline, *states):
    # Clone-based forks cannot precede their baseline. A globally unique stamp
    # cannot describe two different payloads; this includes deletion tombstones.
    all_states = (baseline,) + states
    return And(baseline[0] >= 0,
               *[s[0] >= baseline[0] for s in states],
               *[Implies(a[0] == b[0], payload_equal(a, b))
                 for a, b in combinations(all_states, 2)])


def check(name, formula, expected=unsat):
    solver = Solver()
    solver.set(timeout=10_000)
    solver.add(formula)
    actual = solver.check()
    if actual != expected:
        raise AssertionError(f'{name}: expected {expected}, got {actual}')
    print(f'{name}: {actual}')
    if actual == sat:
        print('  synthetic witness:', solver.model())


base, target, first, second, third = [state(n) for n in ('base', 'target', 'first', 'second', 'third')]
merged = merge(target, base, first)
constraints = valid(base, target, first)
check('unchanged fork is identity', And(constraints, first[0] == base[0], Not(equal(merged, target))))
check('stale fork cannot overwrite', And(constraints, first[0] <= target[0], Not(equal(merged, target))))
check('newer response supplies payload and revision', And(constraints, first[0] > target[0], Not(equal(merged, first))))
check('revision after merge is the maximum', And(constraints, merged[0] != If(first[0] > target[0], first[0], target[0])))
check('inductive maximum-payload step', And(constraints, Not(equal(merged, tuple(If(first[0] > target[0], f, t) for t, f in zip(target, first))))))
check('replaying a response is idempotent', And(constraints, Not(equal(merge(merged, base, first), merged))))
check('newer deletion remains deleted', And(constraints, first[0] > target[0], Not(first[1]), merged[1]))
check('stale refresh cannot resurrect a tombstone', And(constraints, Not(target[1]), first[0] < target[0], merged[1]))
check('newer refresh can replace a tombstone', And(constraints, Not(target[1]), first[0] > target[0], first[1], Not(merged[1])))
check('merge order commutes', And(valid(base, target, first, second),
      Not(equal(merge(merge(target, base, first), base, second), merge(merge(target, base, second), base, first)))))
left = merge(merge(merge(target, base, first), base, second), base, third)
right = merge(target, base, merge(merge(first, base, second), base, third))
check('grouping response batches is associative', And(valid(base, target, first, second, third), Not(equal(left, right))))

# Counterexample to a variant that drops the deletion stamp with the Cookie.
# The absent target revision becomes zero, so the stale refresh wins incorrectly.
dropped_tombstone = (Int('dropped_revision'), BoolVal(False), target[2])
check('dropping tombstone permits stale resurrection', And(constraints,
      base[0] == 0, target[0] == 2, Not(target[1]), first[0] == 1, first[1],
      dropped_tombstone[0] == 0, merge(dropped_tombstone, base, first)[1]), sat)

# Actual mark_cookie_response uses fetch_add(1) + 1 on u64. Its monotonicity
# assumption has a finite limit; release wrapping loses ordering at exhaustion.
counter = BitVec('global_counter', 64)
check('u64 exhaustion defeats strict monotonicity', And(counter == BitVecVal(2**64 - 1, 64),
      counter + BitVecVal(1, 64) == BitVecVal(0, 64)), sat)
print('11 merge obligations UNSAT; 2 counterexamples SAT; no-overflow assumption is explicit')
