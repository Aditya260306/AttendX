# Attendance and employee sync refinement

Scope: the edited attendance API, attendance UI, employee comparison/import/removal flow, agent scheduling, command execution, and device reads. This is a targeted reliability audit, not a guarantee that every application feature is defect-free.

## Changes

- Replaced the invalid Promise.settled timer guard with a guard released in finally. Scheduled attendance and queued commands share it to avoid overlapping agent socket operations.
- Commands atomically claim pending status before execution, preventing duplicate execution by competing pollers.
- Live employee slots are used for device enrollment/deletion commands instead of potentially stale cached UIDs.
- Failed device reads throw errors instead of returning empty inventories or reporting successful empty attendance syncs.
- Incremental checkpoints advance only after punch storage and attendance computation succeed, using the fetch start time. Manual historical pulls no longer advance the automatic checkpoint.
- Insert counts use rows actually returned from duplicate-ignoring inserts. Storage failures propagate instead of being silently skipped.
- Manual date filtering includes local midnight. Incremental computation covers all affected local dates and retries duplicate punches after computation failure. Nightly computation uses yesterday's local date.
- Attendance computation fails closed when rules, employees, punches, holidays, device shifts, or manual-edit protection cannot be read. Upsert failures propagate. Both computation paths use the same legacy shift/grace fallbacks.
- API date ranges reject invalid/reversed dates; invalid months return 400. Empty attendance statistics return 0.00 rather than NaN.
- Employee review remains scoped to one device. Database removal also rechecks primary-device assignment in the update predicate.
- Regular employee Delete now archives the database record only, preserving device enrollments and history. Confirmation copy describes this behavior. Bulk failures remain selected and are reported accurately.
- Newly queued general device commands receive a LAN transport value. Historical untagged commands were not activated or altered.
- Attendance reloads ignore stale responses from earlier date selections. Sync controls freeze during work, refresh completion is awaited, and failed downloads dismiss their loading notification.
- Added a page error fallback so a rendering exception displays recovery instructions instead of a blank application.

## Verification

- 20 regression tests pass: `node --test testing/sync-reliability.test.cjs testing/employee-device-review.test.cjs`.
- Frontend production build passes. Full frontend undefined-reference lint check found no undefined references; unrelated existing warnings remain.
- Syntax checks pass for changed backend/agent files.
- Live HTTP 200: health, employees, devices, November attendance for enrollments 123, 115 and 110, and February 2024 attendance. Invalid month returns 400.
- Browser: Employees renders; Factory review shows 23 enrolled, Office 10; both have zero add/missing candidates at inspection time. Switching device clears the previous review. Attendance grid and manual-sync modal render in the existing theme.
- Agent restarted as a background process (PID 33400 at restart). Startup read Office 1520 and Factory 4952 device records, reporting zero newly inserted records. Runtime output: `agent/logs/runtime-refinement.stdout.log` and `.stderr.log`; standard daily logs remain active.
- The next scheduled cycle completed on both devices at 17:36 IST (12:06 UTC), again reading Office 1520 and Factory 4952 records, with zero new inserts and an empty runtime error log. Repeated guard success/failure behavior is additionally covered by isolated tests.
- No live employee additions, restores, removals, or physical-device write commands were executed as tests. Mutation tests use isolated mocks.

## Limits and follow-up context

- Five July commands without transport remain pending (four historical attendance syncs and one restart). Do not replay these indiscriminately.
- Historical Factory punch gaps identified in the earlier audit were not backfilled by this refinement.
- Existing build warnings concern the large JS bundle and an ineffective dynamic API import; they do not prevent the build.
- Agent polling is resumed normally. Physical-device reads can still fail due to network/device availability; failures now surface instead of being mistaken for success.
- Source files contain other pre-existing edits and staged deletions. This work did not reset, commit, or reorganize the user's checkout.
