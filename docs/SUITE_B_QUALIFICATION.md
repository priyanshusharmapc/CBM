# Suite B browser x userscript-manager qualification

T048 qualifies the packaged candidate userscript through real userscript-manager/browser lifecycle semantics on isolated synthetic/local ChatGPT-compatible targets.

## Release support policy

This release claims only combinations that have deterministic retained runtime evidence. Availability of a browser extension in a vendor store or upstream project does not create a support claim.

Current intended release claim:

- **Chromium + Violentmonkey 2.49.0** — claimed only if the real-manager qualification passes.

Explicitly not claimed for this release:

- Chromium + Tampermonkey;
- Microsoft Edge + Violentmonkey;
- Microsoft Edge + Tampermonkey;
- Firefox + Violentmonkey;
- Firefox + Tampermonkey.

These rows remain visible as `not-supported` rather than disappearing from the matrix.

## Pinned real manager

Violentmonkey is downloaded from its official GitHub release and pinned to:

- version: `2.49.0`;
- artifact: `Violentmonkey-mv3-v2.49.0.zip`;
- SHA-256: `3fa676c803a9698453ed23dfe496d4bc29a4bec52f6a95e55c43c2955921f8ee`;
- license: MIT.

The runner refuses a digest or manifest-version mismatch.

## Runtime qualification

`scripts/suite-b-qualification.mjs`:

1. verifies the exact built candidate userscript SHA-256;
2. downloads and verifies the pinned manager artifact;
3. extracts the unpacked extension into a temporary directory;
4. launches an isolated persistent Chromium profile with only the pinned manager extension;
5. resolves the actual extension ID from the manager service worker;
6. enables Chromium's per-extension user-script permission when exposed by the browser;
7. serves the exact built candidate from a loopback installer origin;
8. installs it through Violentmonkey's actual confirmation UI;
9. proves the script appears in Violentmonkey's installed-script dashboard;
10. intercepts `https://chatgpt.com/**` to a synthetic local HTML target so the packaged `@match` contract is exercised without a personal ChatGPT account;
11. proves launcher/dialog injection, one-host idempotence, reload reinjection, SPA navigation, and rebuilt profile-anchor survival;
12. writes explicit PASS/FAIL/NOT-SUPPORTED matrix evidence to `test-results/suite-b/t048-suite-b-matrix.json`;
13. destroys the temporary browser profile and extension copy.

No personal ChatGPT account is used and live automated/programmatic acquisition remains disabled.

## Evidence and claims

A claimed row must have runtime `pass`. Unclaimed rows must have an explicit `not-supported` disposition and reason. The support claim fails closed if any claimed row lacks passing evidence.

The evidence file binds:

- candidate userscript SHA-256;
- browser version;
- manager version;
- manager artifact SHA-256;
- persistent-profile behavior;
- manager installation lifecycle;
- packaged script injection;
- reload reinjection;
- SPA lifecycle;
- explicit matrix disposition for all intended rows.

T054 fingerprints the Suite B matrix and qualification runner so later changes invalidate stale support/release evidence.
