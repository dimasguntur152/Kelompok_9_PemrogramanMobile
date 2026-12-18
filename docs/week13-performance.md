# Week 13 - Performance Measurement

## Measurement record

No measured before/after device results were present in the workspace when this
work started. The previous application revision was not available as a running
baseline in this session, and no FPS, CPU, or device-RAM measurements were
captured. Values are intentionally left unreported rather than estimated.

| Metric | Before optimization | After optimization |
| --- | --- | --- |
| UI FPS | Not recorded | Not measured on a device |
| JS FPS | Not recorded | Not measured on a device |
| CPU usage | Not recorded | Not measured on a device |
| Total app RAM | Not recorded | Not measured on a device |
| React screen render duration | No saved snapshot | Instrumentation available; no runtime snapshot captured |
| Async menu request duration | No saved snapshot | Instrumentation available; no runtime snapshot captured |
| Hermes JS heap | No saved snapshot | Optional runtime metric; no value captured |

## Available development instrumentation

`src/utils/performanceMonitor.js` records React Profiler render counts and
durations, slow renders at the 16 ms frame budget, asynchronous operation
durations, screen transitions, and Hermes allocated JS heap when the runtime
exposes it. Screen Profiler wrappers and menu-fetch timing are connected in the
app. A snapshot is logged when the app enters the background.

These are JavaScript/React diagnostics, not substitutes for UI FPS, JS FPS,
CPU, or total process-memory measurements.

## Device follow-up

To complete a comparable before/after table, run the pre-optimization revision
and this revision on the same physical device, with the same Expo Go/runtime,
menu data, and navigation sequence. Capture the monitor snapshot and use
device-level profiling tools for both FPS counters, CPU, and total app memory.
Record the device, OS/runtime, scenario, and repeated-run averages alongside
the results. No result should be entered until measured.
