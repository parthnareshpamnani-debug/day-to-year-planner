# Day to Year — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Private Ownership**: Every document lives under `/users/{userId}` where `{userId}` matches `request.auth.uid`. No user may read, write, list, or delete another user's profile or planner state.
2. **Verified Email Required for Writes**: Every `create`, `update`, and `delete` requires `request.auth != null && request.auth.token.email_verified == true`.
3. **No Public Listing / Scraping**: Neither `/users` nor `/users/{userId}/planner` permits collection `list` queries. Clients access only exact single-document paths keyed by their own UID.
4. **Master Gate Parent Check**: Creating `/users/{userId}/planner/{docId}` requires the parent `/users/{userId}` profile document to exist first.
5. **Immutable Identity & Timestamps**: `ownerId` and `createdAt` can never change after creation; `createdAt` must equal `request.time` on `create`, and `updatedAt` must equal `request.time` on `create` and `update`.
6. **Strict Schema & No Shadow Fields**: Only allowlisted keys are permitted (`hasAll` + `hasOnly` on `create`, `affectedKeys().hasOnly(...)` on `update`). Every string, list, and map has explicit type and upper-bound size checks.
7. **Compact Native Firestore Data**: Planner data uses native Firestore maps and lists (no `JSON.stringify` blobs, no inline base64 images stored in Firestore).

## 2. "Dirty Dozen" Adversarial Test Payloads
1. **Unauthenticated read** of `/users/alice/planner/state` → `PERMISSION_DENIED`.
2. **Cross-user read**: Bob (`uid: bob`) attempts `get` on `/users/alice/planner/state` → `PERMISSION_DENIED`.
3. **Cross-user write**: Bob attempts `update` on `/users/alice` → `PERMISSION_DENIED`.
4. **Unverified email write**: Alice (`email_verified: false`) attempts `create` on `/users/alice` → `PERMISSION_DENIED`.
5. **Identity spoofing**: Alice attempts `create` on `/users/alice` with `{ ownerId: 'bob', ... }` → `PERMISSION_DENIED`.
6. **Shadow / Ghost field injection**: Alice adds `{ isAdmin: true }` to `/users/alice` or `/users/alice/planner/state` → `PERMISSION_DENIED`.
7. **Orphaned planner write**: Alice creates `/users/alice/planner/state` before `/users/alice` exists → `PERMISSION_DENIED`.
8. **ID poisoning**: Alice accesses `/users/alice/planner/invalid$$id..with..dots` → `PERMISSION_DENIED`.
9. **Timestamp forgery**: Alice sets `createdAt` or `updatedAt` to a client timestamp in the past/future instead of `serverTimestamp()` → `PERMISSION_DENIED`.
10. **Immutable field mutation**: Alice attempts to change `ownerId` or `createdAt` during `update` → `PERMISSION_DENIED`.
11. **Value / size poisoning**: Alice updates `displayName` to a 500-character string or `overallTasks` to a non-list or > 300 elements → `PERMISSION_DENIED`.
12. **Blanket collection listing**: Alice attempts `getDocs(collection(db, 'users'))` → `PERMISSION_DENIED`.
