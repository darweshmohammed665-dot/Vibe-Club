// Phase 0 Security Rules Test Suite Reference (Dirty Dozen Assertions)
// Verify against Firebase Rules Emulator when running security TDD suites.

export const DIRTY_DOZEN_CASES = [
  { name: 'Privilege escalation on /admins/{uid}', collection: 'admins', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field on /users/{uid}', collection: 'users', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user PII read on /users/{otherUid}', collection: 'users', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Unscoped list on /registrations', collection: 'registrations', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Spoofed userId on /registrations', collection: 'registrations', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Student setting status=مقبول on create', collection: 'registrations', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Orphaned eventId on /registrations', collection: 'registrations', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Desynced registeredCount on /events', collection: 'events', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Over-capacity registeredCount > maxAttendees', collection: 'events', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Client-forged createdAt timestamp', collection: 'news', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Invalid document ID (>128 chars or special chars)', collection: 'events', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified admin email token spoof', collection: 'events', op: 'create', expected: 'PERMISSION_DENIED' }
];
