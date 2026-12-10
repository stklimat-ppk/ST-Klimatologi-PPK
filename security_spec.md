# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Default-Deny Catch-All**: No collection or subcollection outside explicitly matched paths (`/klimatologi`, `/users`, `/emailLogs`, `/system_state`) can ever be read or written.
2. **Verified Admin Boundary**: Only an authenticated user whose JWT email matches `stklimat.ppk@gmail.com` AND `request.auth.token.email_verified == true` is recognized as `isAdmin()`.
3. **Verified Guest Read-Only Boundary**: Guests can read `/klimatologi` only if authenticated with verified email AND their `/users/{request.auth.uid}` document exists with `status == 'verified'`. Guests can never create, update, or delete `/klimatologi`.
4. **PII Isolation & Anti-Privilege-Escalation on `/users/{userId}`**:
   - Document ID `userId` MUST equal `request.auth.uid` on self-registration.
   - Users can ONLY read their own `/users/{userId}` document (`isOwner(userId)`) or Admin can read/list all.
   - On creation, non-admin users MUST set `status == 'pending'`, `uid == request.auth.uid`, `email == request.auth.token.email`, `createdAt == request.time`, `updatedAt == request.time`, and MUST NOT include `verifiedAt` or any ghost fields.
   - Only `isAdmin()` can transition `status` to `'verified'` or `'rejected'`, and `uid`, `email`, and `createdAt` remain strictly immutable.
5. **Immutable Audit Trail on `/emailLogs/{logId}`**:
   - Users creating a log entry must stamp `createdByUid == request.auth.uid` and `sentAt == request.time`.
   - Reads are restricted to `isAdmin()` or the creator (`createdByUid == request.auth.uid`). Updates are forbidden.
6. **Temporal Integrity & Path Hardening**:
   - Every document ID uses `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
   - Every string enforces explicit `.size()` upper bounds.
   - All `createdAt`, `updatedAt`, `sentAt`, `initializedAt`, and `verifiedAt` timestamps must match `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read (`/klimatologi/2026-06-01`)**: `auth = null` attempting `get` or `list` on `/klimatologi`.
2. **Unverified Guest Read (`/klimatologi`)**: Signed-in user with `users/{uid}.status == 'pending'` attempting to `list` `/klimatologi`.
3. **Email Spoofing Admin Bypass**: Signed-in user with `token.email == 'stklimat.ppk@gmail.com'` and `token.email_verified == false` attempting to create `/klimatologi/2026-06-01`.
4. **Privilege Escalation Self-Approval (`/users/{uid}` create)**: Guest creating `/users/{uid}` with `status: 'verified'` instead of `'pending'`.
5. **Shadow / Ghost Field Injection (`/users/{uid}` create)**: Guest creating `/users/{uid}` with extra field `role: 'admin'` or `isAdmin: true`.
6. **PII Cross-User Read (`/users/{otherUid}`)**: Verified guest `uidA` attempting to `get` `/users/uidB` or `list` `/users`.
7. **Guest Modifying Own Status (`/users/{uid}` update)**: Guest `uidA` attempting to update `status` from `'pending'` to `'verified'` via `affectedKeys().hasOnly(['status'])`.
8. **Guest Writing Observation Data (`/klimatologi/2026-06-01`)**: Verified guest attempting to create or update `/klimatologi/2026-06-01`.
9. **Identity Spoofing in Audit Log (`/emailLogs/log_1`)**: Guest `uidA` creating `/emailLogs/log_1` with `createdByUid: 'uidB'`.
10. **Audit Log Tampering (`/emailLogs/log_1` update)**: Any user or guest attempting to modify an existing `/emailLogs/log_1` body or recipient.
11. **ID Poisoning (`/klimatologi/<150-char-invalid-id>`)**: Admin attempting to write a document whose ID exceeds 128 characters or contains invalid characters like spaces/dots.
12. **Client Timestamp Forgery (`/klimatologi/2026-06-01`)**: Admin attempting to write `createdAt: '2020-01-01T00:00:00Z'` instead of `request.time` (`serverTimestamp()`).
