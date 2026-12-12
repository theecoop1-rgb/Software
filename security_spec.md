# SentinelTrace Security Specification (Phase 0)

## 1. Data Invariants
1. **User Profile Isolation (`/users/{userId}`)**: A user profile document can only be read, created, or updated by the authenticated, email-verified user whose `request.auth.uid == userId`, with `uid == userId` immutable and server-validated timestamps (`createdAt`, `updatedAt`).
2. **Origin Ownership (`/origins/{originId}`)**: Every tracked single-location origin belongs strictly to its creator (`ownerId == request.auth.uid`). No cross-user read, list, update, or delete is permitted.
3. **Cluster Parent Sync (`/clusters/{clusterId}`)**: A repeated conversation cluster must reference an existing `/origins/{originId}` document whose `ownerId == request.auth.uid` (verified via `exists()` and `get()`).
4. **Protection Alert Parent Sync (`/alerts/{alertId}`)**: A protection alert must reference an existing `/origins/{originId}` document whose `ownerId == request.auth.uid` (verified via `exists()` and `get()`). Once an alert transitions to `status: 'Resolved'`, further updates are blocked (terminal state locking).
5. **Bounded Arrays & Strings**: All IDs match `^[a-zA-Z0-9_\-]+$` and are <= 128 chars; all strings have strict `.size()` bounds; `iocs` <= 10 items; `sampleMessages` <= 6 items.

## 2. Dirty Dozen Attack Payloads
1. Unauthenticated read/write to `/origins/o1` -> `PERMISSION_DENIED`
2. Unverified email (`email_verified: false`) attempting write to `/origins/o1` -> `PERMISSION_DENIED`
3. Identity spoofing: creating `/origins/o1` with `ownerId: "victim-uid"` -> `PERMISSION_DENIED`
4. Shadow field injection: creating `/origins/o1` with extra key `isAdmin: true` -> `PERMISSION_DENIED`
5. ID poisoning: creating `/origins/` + 200-char invalid ID with slashes/spaces -> `PERMISSION_DENIED`
6. Cross-user list query: listing `/origins` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`
7. PII leak: reading `/users/otherUserId` as signed-in user -> `PERMISSION_DENIED`
8. Orphaned cluster: creating `/clusters/c1` referencing non-existent `originId: "missing"` -> `PERMISSION_DENIED`
9. Cross-tenant cluster: creating `/clusters/c1` referencing an `originId` owned by another user -> `PERMISSION_DENIED`
10. Value poisoning: updating `/origins/o1` `riskScore` to `999` or string `"high"` -> `PERMISSION_DENIED`
11. Immutable field tampering: updating `/origins/o1` `createdAt` or `ownerId` -> `PERMISSION_DENIED`
12. Terminal state bypass: updating `/alerts/a1` after `status == 'Resolved'` -> `PERMISSION_DENIED`
