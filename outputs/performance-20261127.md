# NEUPortal performance check — 2026-11-27

## Scope

This pass targets service-catalog search work, catalog-cache correctness, and duplicate homepage agenda derivation. It does **not** claim that all app performance opportunities are exhausted, nor that synthetic widget-runner timings represent physical phones.

## Changes under test

- `lib/pages/services_page.dart` caches category counts, category-specific app lists, and category position indexes by catalog snapshot; normalized app/service search names and lazily lowercased app descriptions are reused. Category-scoped searches now visit only the selected category and lazily fill any names skipped by an earlier scoped search. Search results preserve section position, including repeated section references. The search sliver has a stable key; non-empty queries use an 80ms trailing debounce and clearing remains immediate.
- `lib/core/models.dart` avoids copying and sorting already-ordered agenda occurrences before merging adjacent classes. Unordered input still takes the same sort-and-merge path.
- `lib/core/app_state.dart` snapshots app catalogs and service sections/entries as unmodifiable lists on assignment, making identity-based UI indexes safe against caller mutation. Catalog replacement creates a new snapshot; `agendaForDate` also reuses one ISO day key for demo-exam and event lookups.
- `lib/pages/home_page.dart` derives the agenda once from the same captured `DateTime`; the “next” item is selected from that list rather than calculating and sorting the agenda a second time.
- Automatic idle tab preparation remains in place: existing first-switch tests explicitly require prepared tabs and this pass did not establish a device-level trade-off that justifies changing it.

## Verification

- `flutter test --no-pub`: **164 tests passed** (including the standalone diagnostic benchmarks added below).
- `flutter test test/performance_regression_test.dart --no-pub --reporter expanded`: **25 tests passed** on Android and iOS widget configurations, including visible-grid bounds, search focus retention, rapid-edit debounce and immediate clearing, repeated service-section results, category-switch search correctness, cache refresh on catalog replacement, agenda ordering/merge behavior, and tab-return state.
- `flutter test test/performance_benchmark_test.dart --no-pub --reporter expanded`: passed; includes 10,000 synthetic apps, 2,000 synthetic services, 7-day agenda aggregation, and category-filtered rebuilds.
- `flutter analyze --no-pub`: **No issues found**.
- `node tools/test_portal_document.mjs`, `node tools/test_learning_bridges.mjs`, `python tools/test_verify_ipa.py`: passed (IPA suite: 7 tests).
- `flutter build web --release --no-pub`: passed. Flutter's optional Wasm dry run still reports the existing `flutter_secure_storage_web` dependency on `dart:html` / `dart:js_util`; the JavaScript release build completes.
- Android SDK and Xcode are not installed in this environment; native release builds need CI or suitable toolchains.

## Reproducible diagnostic benchmark

Run:

```powershell
D:/flutter/bin/flutter.bat test test/performance_benchmark_test.dart --no-pub --reporter expanded --concurrency=1
```

The exact same benchmark file was run in three sequential candidate/baseline pairs. The baseline used a detached worktree at `943da1dec62d97f416472697a6012232d63287c7`; both used Flutter 3.47.8 / Dart 3.13.7. Each run exercised 10,000 apps, 2,000 services and 25 warm nonmatching queries; the table shows medians across the three runs.

| Measurement | Baseline | Candidate | Change |
| --- | ---: | ---: | ---: |
| Cold query | 96,239 µs | 103,690 µs | 7.7% slower |
| Warm median | 23,437 µs | 20,046 µs | 14.5% faster |
| Warm p95 | 35,458 µs | 30,469 µs | 14.1% faster |

This exposes a real trade-off: building the cache costs more on the first query, while repeated queries improve. The experiment is synthetic and limited to a widget-test runner; no phone-level speedup is claimed. Values are diagnostic, not CI thresholds.

The benchmark invokes the same search callback and pumps 100ms of test-clock time per sample, enough for the candidate's 80ms debounce timer. The pump duration is virtual, not 100ms of elapsed wall time; measured values reflect test-runner callback/frame processing. The baseline performs immediate filtering and does not have the debounce. Re-run on a fixed machine/runtime before comparing revisions.

## Additional diagnostic measurements

The same agenda widget-runner benchmark was run three times before and after removing the redundant sort/copy for ordered agenda input. It calculates seven dates from 490 synthetic weekly slots (70 per weekday) and records 21 samples per run. The median of the three run medians was **585 µs before** and **541 µs after** (about **7.5% lower**); the median per-run p95 was 2,508 µs before and 1,352 µs after. This synthetic workload does not establish a real-device frame improvement.

A single preliminary comparison of a batched week-aggregation alternative on the same 490-slot workload measured 418 µs for seven per-day calls versus 426 µs for the batch path. It showed no benefit, so that more complex API and call-site change was discarded.

A category-filter rebuild benchmark used 10,000 apps and 25 repeated state-triggered rebuilds, run in isolation three times per variant. The median rebuild across run medians was **33,410 µs before** and **31,855 µs after** (about **4.7% lower**). Initial page-mount medians were 616,937 µs before and 611,924 µs after; p95 rebuild was effectively unchanged (44,822 µs vs 45,018 µs). These widget-runner timings are noisy and indicate only a small median improvement, not a universal speedup. The category cache now retains both grouped app references and source-list positions; the latter lets a category-scoped search skip unrelated apps. The benchmark also emits a category-scoped cold-search sample, but no baseline/candidate A/B result has been established for that new measurement.

## Known remaining measurement gaps

- No physical Android/iOS frame, startup, thermal, or memory profile was available in this environment.
- The benchmark is a repeatable widget-runner diagnostic, not an end-user device benchmark. The cold search scan is still expensive and remains a candidate for device-level profiling before further algorithm changes. Non-empty search results may lag the last keystroke by up to 80ms; this coalesces rapid edits but does not remove the cold scan cost.
- Broad `AppScope` notification fan-out and tab-warmup trade-offs remain unmeasured; no claims are made that these or every other optimization opportunity have been exhausted.
