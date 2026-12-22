# ODYSSEUS independent QA and plan — 2026-12-22

Repository danskrthewhite/azeroth-character-studio, branch feature/character-content-packs, PR #10. Starting remote HEAD a1341a162e5e3539191d5a016b5a417af3877ba3. Baseline f4086c2a5357fbea38409a23bec6a8d58a65a629; implemented 4bda65243883668c3217fe4eeb7fe6bf5bf70be2; corrected implementation 0e7d30778ebe796233aad834d6798c59d9feb027. No newer commit at initial sync.

**CHANGES REQUIRED:** task 1 storage PASS, task 2 ordinary editor PASS but source-collision sibling-loss defect independently reproduced; reopen task 2. Task 3 ordinary packaged and two consecutive Android suites PASS, residual diagnostics limits. Actual localCatalog source probe with alpha:a, alpha:b, beta:c sharing race ID, choose alpha:a, returns only a despite three installed records; expected a,b. Different order passes. No data loss established. Fix grouping by source/race before active-source selection; test source collisions through picker/normal body selector and both packages. No ODYSSEUS application edits.

Local focused 35/35 and 8 syntax checks on blob-verified changed source copies, Node 24.24.0/Three.js 0.180.0; no valid Git checkout. CI evidence 76/76/build and final independent 51052709890 5/5, studio 51052709850 4/4, appearance 51052709813, Windows/Android 51052709979, docs 51056209888 5/5. Native 51050783467 12/12 at 4bda652, not retested at final menu correction. Forever 1.60.1.71542, Retail 12.1.7.71586; no texture audit or new native coverage.

Android initial menu timeout retained PID 9818 before teardown, PSS/RSS 93192/228740 KB. Corrected job 157628598274 ten scenarios, twenty attached targets, two complete same-APK suites. 68 uncategorized console errors, prior WebView closure still unexplained. No general reliability or physical-device claim. Unique 14688 bytes models only, metadata separate. See full verdict and evidence in 02_ACTIVE_PLAN.md.

New Active Sprint exactly three unchecked tasks: (1) source-scoped grouping/Node regression, (2) actual editor collision regression including provider refresh/failed update and truthful byte evidence, (3) packaged proof and improved safe Android diagnostics. Preserve ordinary synthetic cases and all historical evidence. Authorized content, authentic fitting/layers/effects, physical devices, performance and release readiness remain pending.

Save is documentation-only fast-forward via connected GitHub, guarded by expected old HEAD. CI for this save to be verified after creation.

## ARGOS resume prompt

Sync branch and read all controls including AGENTS.md, PROJECT.md, ASSETS.md and CONTENT-RELEASES.md. ODYSSEUS QA CHANGES REQUIRED for source-collision editor scope only; storage and existing packaged evidence accepted. Execute the three new unchecked Active Sprint tasks in order. Preserve existing behavior, avoid new extraction jobs, run all applicable tests/CI, record exact revisions and failures, separate implementation and documentation commits, push, verify remote HEAD; stop for independent QA. Do not restart previous implementation.
