# TOTO performance report

This pass targets a deployment used by around four people total. The largest local RAM spike came from repeated, overlapping voice uploads. Session validation had the largest avoidable delay in the measured request path. Idle API RAM stayed about the same.

## Before and after

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Idle API resident RAM | 39 MiB | 39 MiB | No measurable change |
| API module load to first liveness response | 44 ms | 43 ms | Within run-to-run variation |
| Database operations for 80 authenticated requests | 160 | 80 | 50% fewer |
| Session validation p95 with simulated database latency | 26.8 ms | 13.7 ms | 49% lower |
| Voice upload workload peak API RAM | 155 MiB | 127 MiB | 18% lower |
| Voice upload processing p95 | 5.6 ms | 5.4 ms | Within run-to-run variation |
| Compressed JavaScript and CSS needed to open chat | 119.3 KiB | 116.6 KiB | 2.6 KiB smaller |

## What changed

- Session validation now joins the session and its account in a single database operation. The API reuses its imported signing keys and checks revocation, expiry, account status, and credential version on every protected request.
- Voice uploads reuse the bounded request reader. A fragmented upload is copied into a bounded buffer as it arrives, so the server can release incoming chunks while it continues reading. The 2 MiB cap and encryption format stay the same.
- The browser loads the Settings dialog code on first use and unmounts the dialog on close. The inbox and composer can load independently of Settings.

## How to reproduce

From the repo root, run each scenario separately so its reported RSS peak is isolated. The optional second argument selects a checkout or snapshot containing the version under test and its workspace dependencies.

```sh
for scenario in startup auth voice; do
  bun --smol scripts/benchmark-performance.ts "$scenario" /path/to/baseline
  bun --smol scripts/benchmark-performance.ts "$scenario" .
done
```

The table uses the median of five alternating before-and-after runs on the same Apple Silicon Mac with Bun 1.4.4. The baseline was the working tree immediately before this pass, including the earlier inbox-startup changes. The auth scenario used 80 validations in batches of four and 12 ms of simulated latency per database operation. The voice scenario used 48 uploads at the full 2 MiB allowance, sent four at a time in 64 KiB fragments. It ran the real body reader, validation, and encryption with storage and message persistence replaced by fixtures. Peak voice workload RSS ranged from 144–162 MiB before and 125–134 MiB after.

For the browser measurement, build each version with Vite's `--manifest` flag. Sum the gzip sizes of the unique JavaScript and CSS assets reachable through static imports from the HTML entry, chat view, and chat-startup module. Settings is loaded separately on demand.

These measurements exclude live Atlas queries, Railway networking and container overhead, actual browser rendering time, and Railway cold starts. Use Railway's API memory graph under the same usage and compare start time, idle memory, and peaks separately. The local idle figure does not establish a 25 MB deployment cap.

## Verification

Both builds, type checks, 49 automated tests, and both production-style WebSocket smoke tests passed. A mobile Chrome test verified that Settings still opens on demand and that custom photo preview and saving work with a mocked API. Atlas integration tests require a separate test database.
