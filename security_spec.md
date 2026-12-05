# Security Specification — Vibe Club Portal

## 1. Data Invariants
1. **PII Isolation**: User email addresses and phone numbers live exclusively in `users/{userId}` and `registrations/{regId}` and `contact_messages/{msgId}`. Public reads of `users` or `registrations` or `contact_messages` are strictly forbidden; only the document owner or verified admin can read them. Public directory listings read `members_public/{userId}` which contains zero PII.
2. **No Self-Assigned Admin Roles**: Users cannot create or modify `admins/{uid}` unless they are already verified admins (or match the bootstrapped verified admin email `darweshmohammed665@gmail.com` with `email_verified == true`).
3. **Referential & Seat Atomicity**: Every registration in `registrations/{regId}` must reference an existing event in `events/{eventId}`, use the deterministic key `${eventId}_${request.auth.uid}`, start with `status == 'قيد المراجعة'`, and atomically increment `events/{eventId}.registeredCount` by `+1` while respecting `registeredCount <= maxAttendees`.
4. **Immutable Ownership & Timestamps**: `uid`, `userId`, `createdBy`, `authorId`, and `createdAt` cannot be modified after creation. All `createdAt` and `updatedAt` fields must equal `request.time`.
5. **Terminal State Locking**: Once an admin sets a registration `status` to `'مقبول'` or `'مرفوض'`, non-admin users cannot alter it.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Privilege Escalation**: Regular user writes `/admins/{uid}` to make themselves admin.
2. **Shadow Field Injection**: User creates `/users/{uid}` with an extra ghost field `{ isVerifiedAdmin: true }`.
3. **PII Snooping (Get)**: User A attempts `getDoc(/users/userB)` or `getDoc(/registrations/ev1_userB)`.
4. **PII Snooping (List)**: User A runs an unscoped `getDocs(collection(db, 'registrations'))` without `where('userId', '==', userA)`.
5. **Spoofed Registration Owner**: User A creates `/registrations/ev1_userB` with `userId: 'userB'`.
6. **Pre-Approved Registration Status**: Student creates a registration with `status: 'مقبول'` instead of `'قيد المراجعة'`.
7. **Orphaned Registration**: Student creates registration referencing a non-existent `eventId`.
8. **Seat Counter Desync**: Student creates registration without atomically incrementing `events/{eventId}.registeredCount` by `+1`.
9. **Over-Capacity Registration**: Student increments `events/{eventId}.registeredCount` past `maxAttendees`.
10. **Client-Side Timestamp Forgery**: Payload passes `createdAt: new Date(0)` instead of `serverTimestamp()`.
11. **ID Poisoning**: Document ID contains `/` or spaces or exceeds 128 characters.
12. **Unverified Admin Email Spoof**: Token has admin email claim with `email_verified: false`.
