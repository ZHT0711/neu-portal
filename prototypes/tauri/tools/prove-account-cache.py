"""SMT proofs for the account-cache abstraction; not a proof of the whole app.

Install proof-only dependency: python -m pip install z3-solver==4.15.4.0
Run: python prototypes/tauri/tools/prove-account-cache.py
The paired Rust/UI regressions check correspondence with the implementation.
"""
from z3 import And, Array, BoolSort, Const, If, Not, Or, Select, Solver, String, StringSort, sat, unsat


def same(a, b):
    """lib.rs::same_profile_account, including UID precedence."""
    return If(Or(a[0] != "", b[0] != ""),
              And(a[0] != "", a[0] == b[0]),
              And(a[1] != "", a[1] == b[1]))


def profile(name):
    return (String(name + "_uid"), String(name + "_xgh"))


def check(name, negation, expected=unsat):
    solver = Solver()
    solver.set(timeout=10_000)
    solver.add(negation)
    actual = solver.check()
    if actual != expected:
        raise AssertionError(f"{name}: expected {expected}, got {actual}: {solver}")
    print(f"{name}: {actual}")
    if actual == sat:
        print(f"  synthetic witness: {solver.model()}")


a, b, c = profile("a"), profile("b"), profile("c")
check("identity symmetry", same(a, b) != same(b, a))
check("identity transitivity", And(same(a, b), same(b, c), Not(same(a, c))))
check("conflicting UID rejects even equal student numbers",
      And(a[0] != "", b[0] != "", a[0] != b[0], same(a, b)))
check("one missing UID cannot use a student-number fallback",
      And((a[0] == "") != (b[0] == ""), same(a, b)))
check("empty identities cannot verify an account", same(("", ""), ("", "")))
check("student-number fallback works only without UID",
      And(a[0] == "", b[0] == "", a[1] != "", a[1] == b[1], Not(same(a, b))))

# Model data as an arbitrary set of present keys; values are copied unchanged.
# No finite bound on strings, key names, or input key count is imposed.
key = String("key")
old = Array("old_present", StringSort(), BoolSort())
allowed = Or(*[key == k for k in (
    "preferences", "events", "localEvents", "plannerEvents", "appsCache", "apps")])
public_portal_key = Or(*[key == k for k in ("apps", "news", "hotSearches")])
filtered = And(Select(old, key), allowed)
filtered_portal = And(Select(old, key), public_portal_key)
new = If(same(a, b), Select(old, key), filtered)
new_portal = If(same(a, b), Select(old, key), filtered_portal)
check("unverified transition removes every private top-level key",
      And(Not(same(a, b)), Not(allowed), new))
check("unverified transition removes every private portal key",
      And(Not(same(a, b)), Not(public_portal_key), new_portal))
check("verified transition preserves every prior key",
      And(same(a, b), new != Select(old, key)))
check("filter preserves every allowed device/public key",
      And(allowed, filtered != Select(old, key)))
check("filter is idempotent", And(filtered, allowed) != filtered)

# Shared capture helper restores credentials only after a verified match.
old_credentials = Const("old_credentials", BoolSort())
credentials = And(same(a, b), old_credentials)
check("unverified captured profile cannot restore saved credentials",
      And(Not(same(a, b)), credentials))

# Previous algorithms have concrete countermodels, independently of tickets.
unchanged_ticket = Const("unchanged_ticket", BoolSort())
old_capture_data = If(unchanged_ticket, Select(old, key), filtered)
check("old cookie-equality retention counterexample",
      And(a[0] == "A", b[0] == "B", unchanged_ticket,
          Not(same(a, b)), key == "gradeCache", old_capture_data), sat)
# Old hydrateLocal uses previous.data when new-account response omits data.
missing_data = Const("missing_data", BoolSort())
old_ui_data = If(missing_data, Select(old, key), False)
check("old frontend missing-data fallback counterexample",
      And(a[0] == "A", b[0] == "B", Not(same(a, b)), missing_data,
          key == "gradeCache", old_ui_data), sat)
print("12 universal obligations UNSAT; 2 old-behavior counterexamples SAT")
