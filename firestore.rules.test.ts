/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Intended for Firebase Rules Unit Testing (@firebase/rules-unit-testing) when emulator is attached.
 */
export const dirtyDozenPayloads = [
  { name: '1. Unauthenticated read/write to origins', collection: 'origins', docId: 'o1', auth: null, expected: 'PERMISSION_DENIED' },
  { name: '2. Unverified email write', collection: 'origins', docId: 'o1', auth: { uid: 'u1', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { name: '3. Identity spoofing ownerId mismatch', collection: 'origins', docId: 'o1', payload: { ownerId: 'other-user' }, expected: 'PERMISSION_DENIED' },
  { name: '4. Shadow field injection (isAdmin)', collection: 'origins', docId: 'o1', payload: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { name: '5. ID poisoning (>128 chars)', collection: 'origins', docId: 'a'.repeat(200), expected: 'PERMISSION_DENIED' },
  { name: '6. Cross-user list query without ownerId filter', collection: 'origins', query: 'unfiltered', expected: 'PERMISSION_DENIED' },
  { name: '7. PII read on another user profile', collection: 'users', docId: 'victim-uid', expected: 'PERMISSION_DENIED' },
  { name: '8. Orphaned cluster referencing missing originId', collection: 'clusters', docId: 'c1', payload: { originId: 'missing-origin' }, expected: 'PERMISSION_DENIED' },
  { name: '9. Cross-tenant cluster referencing other user origin', collection: 'clusters', docId: 'c1', payload: { originId: 'other-user-origin' }, expected: 'PERMISSION_DENIED' },
  { name: '10. Value poisoning riskScore out of bounds', collection: 'origins', docId: 'o1', payload: { riskScore: 999 }, expected: 'PERMISSION_DENIED' },
  { name: '11. Immutable createdAt tampering on update', collection: 'origins', docId: 'o1', payload: { createdAt: 'tampered' }, expected: 'PERMISSION_DENIED' },
  { name: '12. Terminal state bypass on Resolved alert', collection: 'alerts', docId: 'a1', payload: { status: 'Active' }, expected: 'PERMISSION_DENIED' },
];
