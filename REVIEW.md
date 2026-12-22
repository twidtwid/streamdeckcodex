# Review Guide

Review every change for **correctness, regressions, security/privacy, and behavior tests**. Ignore formatting, naming, and style nits.

- **Correctness:** trace changed keys and dials from input to the provider app; flag logic errors and unhandled failures.
- **Regressions:** check Claude Code, Codex, and Antigravity, plus existing profiles, settings, and supported Stream Deck versions.
- **Security/privacy:** look for exposed secrets, unsafe input handling, wider Accessibility use, and new data collection or retention.
- **Behavior tests:** require tests of user-visible behavior; reject tests that only assert implementation details.
- **Fix loop:** allow at most 2 review-fix iterations; if findings remain, report them and leave the change unmerged.
- **Output:** rank findings by severity with file and line evidence, expected behavior, and a reproducing test or test gap.
