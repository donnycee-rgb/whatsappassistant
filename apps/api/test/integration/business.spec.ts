import type { CustomerItem, ExportPayload, OwnerProfile } from '@george/shared';
import {
  createTestApp,
  errorCode,
  loadLookupIds,
  resetDb,
  signIn,
  type TestApp,
} from '../helpers/harness';
import { expectStatus } from '../helpers/fixtures';

let app: TestApp;

const BUSINESS_OWNER_PHONE = '+254713300001';
const STAFF_PHONE = '+254713300002';
const BYSTANDER_PHONE = '+254713300003';
const OTHER_BUSINESS_PHONE = '+254713300004';
const BUSINESS_HANDLE = 'ushindi-tailors';

const CUSTOMER_NAME = 'Wanjiku Kamau';
const CUSTOMER_PHONE = '+254722123456';
const CUSTOMER_NOTES = 'Prefers kitenge; allergic to wool dye.';

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDb(app.prisma);
  app.sms.clear();
});

interface BusinessOverview {
  hasBusinessProfile: boolean;
  membership: { handle: string; displayName: string; role: string; canManage: boolean } | null;
  memberships: { handle: string; role: string }[];
  customers: CustomerItem[];
  members: { userId: string; label: string; handle: string | null; role: string }[];
  invites: { id: string; invitee: { userId: string; label: string; handle: string | null }; status: string }[];
  myInvitations: { id: string; business: { handle: string; displayName: string } }[];
}

async function setupBusiness(): Promise<{ owner: ReturnType<TestApp['client']>; userId: string; profileId: string }> {
  const lookups = await loadLookupIds(app.client());
  const owner = app.client();
  const { userId } = await signIn(owner, app.sms, BUSINESS_OWNER_PHONE);
  const created = await owner.post<{ id: string }>('/api/v1/profiles', {
    type: 'BUSINESS',
    handle: BUSINESS_HANDLE,
    displayName: 'Ushindi Tailors',
  });
  expectStatus('create business profile', created.status, 201, created.body);
  const updated = await owner.put<OwnerProfile>('/api/v1/me/profile', {
    occupationId: lookups.tailorOccupationId,
    organisationTypeId: lookups.orgTypeId,
    services: ['Tailoring', 'Kitenge dresses'],
    about: 'A family tailoring shop on Biashara Street in Nairobi.',
    countyId: lookups.nairobiCountyId,
    area: 'Nairobi CBD',
    status: 'PUBLISHED',
  });
  expectStatus('publish business profile', updated.status, 200, updated.body);
  return { owner, userId, profileId: created.body.id };
}

const customerPayload = {
  name: CUSTOMER_NAME,
  phone: CUSTOMER_PHONE,
  notes: CUSTOMER_NOTES,
  consentGiven: true,
  consentSource: 'Signed consent form 2026-12-01',
};

describe('business customer list', () => {
  it('stores customers AES-256-GCM encrypted at rest and returns them decrypted to the owner', async () => {
    const { owner } = await setupBusiness();

    const invalidConsent = await owner.post('/api/v1/business/customers', {
      ...customerPayload,
      consentSource: undefined,
    });
    expect(invalidConsent.status).toBe(400);
    expect(errorCode(invalidConsent.body)).toBe('VALIDATION_ERROR');

    const unknownField = await owner.post('/api/v1/business/customers', {
      ...customerPayload,
      loyaltyId: 'abc',
    });
    expect(unknownField.status).toBe(400);
    expect(errorCode(unknownField.body)).toBe('VALIDATION_ERROR');

    const created = await owner.post<CustomerItem>('/api/v1/business/customers', customerPayload);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: CUSTOMER_NAME,
      phone: CUSTOMER_PHONE,
      notes: CUSTOMER_NOTES,
      consentGiven: true,
      consentSource: 'Signed consent form 2026-12-01',
    });
    expect(created.body.consentRecordedAt).toBeTruthy();
    expect(created.body.id).toMatch(/^[0-9a-f-]{36}$/);

    // Raw database row: every personal field is an AES-GCM envelope, not plaintext.
    const raw = await app.prisma.businessCustomer.findUniqueOrThrow({ where: { id: created.body.id } });
    for (const cipher of [raw.nameCipher, raw.phoneCipher, raw.notesCipher ?? '']) {
      expect(cipher).toMatch(/^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
      for (const secret of [CUSTOMER_NAME, 'Wanjiku', CUSTOMER_PHONE, '722123456', 'kitenge', 'wool']) {
        expect(cipher).not.toContain(secret);
      }
    }
    const serializedRow = JSON.stringify(raw);
    expect(serializedRow).not.toContain(CUSTOMER_NAME);
    expect(serializedRow).not.toContain(CUSTOMER_PHONE);
    expect(serializedRow).not.toContain('wool');
    expect(raw.consentGiven).toBe(true);
    expect(raw.consentRecordedAt).not.toBeNull();

    // A customer without consent is accepted when no source is claimed.
    const noConsent = await owner.post<CustomerItem>('/api/v1/business/customers', {
      name: 'Ochieng Odhiambo',
      phone: '0722 000 111',
      consentGiven: false,
    });
    expect(noConsent.status).toBe(201);
    expect(noConsent.body.consentGiven).toBe(false);
    expect(noConsent.body.consentRecordedAt).toBeNull();
    expect(noConsent.body.notes).toBeNull();

    const overview = await owner.get<BusinessOverview>('/api/v1/business/customers');
    expect(overview.status).toBe(200);
    expect(overview.body.hasBusinessProfile).toBe(true);
    expect(overview.body.membership).toMatchObject({
      handle: BUSINESS_HANDLE,
      role: 'OWNER',
      canManage: true,
    });
    expect(overview.body.customers.map((customer) => customer.name)).toEqual(
      expect.arrayContaining([CUSTOMER_NAME, 'Ochieng Odhiambo']),
    );
    const listed = overview.body.customers.find((customer) => customer.id === created.body.id);
    expect(listed?.notes).toBe(CUSTOMER_NOTES);
    expect(listed?.phone).toBe(CUSTOMER_PHONE);
    expect(overview.body.members).toEqual([
      expect.objectContaining({ role: 'OWNER', handle: BUSINESS_HANDLE }),
    ]);
    expect(overview.body.invites).toEqual([]);

    // The audit log records the event without any PII.
    const audit = await app.prisma.auditLog.findMany({ where: { action: 'CUSTOMER_CREATED' } });
    expect(audit.length).toBeGreaterThanOrEqual(1);
    const auditText = JSON.stringify(audit.map((row) => ({ action: row.action, metadata: row.metadata, subjectId: row.subjectId })));
    expect(auditText).not.toContain(CUSTOMER_NAME);
    expect(auditText).not.toContain(CUSTOMER_PHONE);
    expect(auditText).not.toContain('wool');

    // The owner's own export includes the decrypted customer list.
    const exported = await owner.get<ExportPayload>('/api/v1/me/export');
    expect(exported.status).toBe(200);
    expect(exported.body.business.ownedCustomers.map((customer) => customer.name)).toContain(CUSTOMER_NAME);
    expect(exported.body.business.memberships).toEqual([
      { businessHandle: BUSINESS_HANDLE, role: 'OWNER' },
    ]);
  });

  it('denies non-members, keeps businesses isolated and returns 404 for foreign customer ids', async () => {
    const { owner } = await setupBusiness();
    const customer = await owner.post<CustomerItem>('/api/v1/business/customers', customerPayload);
    expect(customer.status).toBe(201);

    // A user without any business gets an empty dashboard, never someone else's rows.
    const outsider = app.client();
    await signIn(outsider, app.sms, BYSTANDER_PHONE);
    const empty = await outsider.get<BusinessOverview>('/api/v1/business/customers');
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({
      hasBusinessProfile: false,
      membership: null,
      memberships: [],
      customers: [],
      members: [],
      invites: [],
      myInvitations: [],
    });
    expect(empty.text).not.toContain(CUSTOMER_NAME);

    const foreignContext = await outsider.get(`/api/v1/business/customers?business=${BUSINESS_HANDLE}`);
    expect(foreignContext.status).toBe(404);
    expect(errorCode(foreignContext.body)).toBe('BUSINESS_NOT_FOUND');

    const foreignCreate = await outsider.post('/api/v1/business/customers', customerPayload);
    expect(foreignCreate.status).toBe(404);
    expect(errorCode(foreignCreate.body)).toBe('BUSINESS_NOT_FOUND');
    expect(await app.prisma.businessCustomer.count()).toBe(1);

    // Second business.
    const other = app.client();
    await signIn(other, app.sms, OTHER_BUSINESS_PHONE);
    const otherProfile = await other.post('/api/v1/profiles', {
      type: 'BUSINESS',
      handle: 'kisumu-fish',
      displayName: 'Kisumu Fish',
    });
    expect(otherProfile.status).toBe(201);
    const otherCustomer = await other.post<CustomerItem>('/api/v1/business/customers', {
      name: 'Achieng Atieno',
      phone: '+254733000111',
      consentGiven: true,
      consentSource: 'Verbal consent, logged',
    });
    expect(otherCustomer.status).toBe(201);

    // Cross-business customer mutations look like missing rows (404), both ways.
    const crossUpdate = await other.put(`/api/v1/business/customers/${customer.body.id}`, customerPayload);
    expect(crossUpdate.status).toBe(404);
    expect(errorCode(crossUpdate.body)).toBe('CUSTOMER_NOT_FOUND');
    const crossDelete = await other.delete(`/api/v1/business/customers/${customer.body.id}`);
    expect(crossDelete.status).toBe(404);
    expect(errorCode(crossDelete.body)).toBe('CUSTOMER_NOT_FOUND');
    const crossUpdate2 = await owner.put(`/api/v1/business/customers/${otherCustomer.body.id}`, customerPayload);
    expect(crossUpdate2.status).toBe(404);
    const crossContext = await owner.get('/api/v1/business/customers?business=kisumu-fish');
    expect(crossContext.status).toBe(404);
    expect(errorCode(crossContext.body)).toBe('BUSINESS_NOT_FOUND');

    // Both businesses can pass their own context explicitly.
    const ownContext = await owner.get<BusinessOverview>(`/api/v1/business/customers?business=${BUSINESS_HANDLE}`);
    expect(ownContext.status).toBe(200);
    expect(ownContext.body.customers.map((item) => item.name)).toEqual([CUSTOMER_NAME]);

    const otherContext = await other.get<BusinessOverview>('/api/v1/business/customers?business=kisumu-fish');
    expect(otherContext.status).toBe(200);
    expect(otherContext.body.customers.map((item) => item.name)).toEqual(['Achieng Atieno']);
    expect(otherContext.body.memberships).toEqual([
      { handle: 'kisumu-fish', displayName: 'Kisumu Fish', role: 'OWNER' },
    ]);

    // Owner updates and deletes their own customer; consent changes are timestamped correctly.
    const updated = await owner.put<CustomerItem>(`/api/v1/business/customers/${customer.body.id}`, {
      name: CUSTOMER_NAME,
      phone: CUSTOMER_PHONE,
      notes: 'Updated preference: no wool.',
      consentGiven: false,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.notes).toBe('Updated preference: no wool.');
    expect(updated.body.consentGiven).toBe(false);
    expect(updated.body.consentRecordedAt).toBeNull();
    expect(updated.body.consentSource).toBeNull();

    const deleted = await owner.delete(`/api/v1/business/customers/${customer.body.id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: true });
    const deleteAgain = await owner.delete(`/api/v1/business/customers/${customer.body.id}`);
    expect(deleteAgain.status).toBe(404);
    expect(errorCode(deleteAgain.body)).toBe('CUSTOMER_NOT_FOUND');
  });
});

describe('staff invitations and read-only memberships', () => {
  it('invites an existing account, lets the invitee accept, and keeps STAFF read-only', async () => {
    const { owner, userId: ownerId } = await setupBusiness();
    const customer = await owner.post<CustomerItem>('/api/v1/business/customers', customerPayload);
    expect(customer.status).toBe(201);

    const staff = app.client();
    const { userId: staffId } = await signIn(staff, app.sms, STAFF_PHONE);
    const staffProfile = await staff.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'brian-staff',
      displayName: 'Brian Staff',
    });
    expect(staffProfile.status).toBe(201);

    // Invitation validation.
    const unknown = await owner.post('/api/v1/business/invites', { phone: '+254799999999' });
    expect(unknown.status).toBe(404);
    expect(errorCode(unknown.body)).toBe('USER_NOT_FOUND');
    const toSelf = await owner.post('/api/v1/business/invites', { phone: BUSINESS_OWNER_PHONE });
    expect(toSelf.status).toBe(400);
    expect(errorCode(toSelf.body)).toBe('CANNOT_INVITE_SELF');

    const invited = await owner.post<{
      id: string;
      status: string;
      invitee: { userId: string; label: string; handle: string | null };
    }>('/api/v1/business/invites', { phone: STAFF_PHONE });
    expect(invited.status).toBe(201);
    expect(invited.body.status).toBe('PENDING');
    expect(invited.body.invitee).toEqual({ userId: staffId, label: 'Brian Staff', handle: 'brian-staff' });
    const inviteId = invited.body.id;

    const duplicate = await owner.post('/api/v1/business/invites', { phone: STAFF_PHONE });
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate.body)).toBe('INVITE_EXISTS');

    // Invitee sees the pending invitation; outsiders cannot accept it.
    const staffBefore = await staff.get<BusinessOverview>('/api/v1/business/customers');
    expect(staffBefore.body.hasBusinessProfile).toBe(false);
    expect(staffBefore.body.myInvitations).toEqual([
      expect.objectContaining({ id: inviteId, business: { handle: BUSINESS_HANDLE, displayName: 'Ushindi Tailors' } }),
    ]);

    const bystander = app.client();
    await signIn(bystander, app.sms, BYSTANDER_PHONE);
    const stolen = await bystander.post(`/api/v1/business/invites/${inviteId}/accept`);
    expect(stolen.status).toBe(404);
    expect(errorCode(stolen.body)).toBe('INVITE_NOT_FOUND');
    expect(await app.prisma.businessMember.count()).toBe(1);

    const accepted = await staff.post<{ status: string }>(`/api/v1/business/invites/${inviteId}/accept`);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toEqual({ status: 'ACCEPTED' });
    const acceptedAgain = await staff.post(`/api/v1/business/invites/${inviteId}/accept`);
    expect(acceptedAgain.status).toBe(409);
    expect(errorCode(acceptedAgain.body)).toBe('INVITE_INVALID_STATE');

    // Staff sees decrypted customers but no management data.
    const staffView = await staff.get<BusinessOverview>('/api/v1/business/customers');
    expect(staffView.status).toBe(200);
    expect(staffView.body.membership).toMatchObject({
      handle: BUSINESS_HANDLE,
      role: 'STAFF',
      canManage: false,
    });
    expect(staffView.body.hasBusinessProfile).toBe(false);
    expect(staffView.body.customers.map((item) => item.name)).toEqual([CUSTOMER_NAME]);
    expect(staffView.body.invites).toEqual([]);
    expect(staffView.body.members).toHaveLength(2);

    // Every staff mutation is rejected with 403 BUSINESS_READ_ONLY.
    const pendingInvite = await owner.post<{ id: string }>('/api/v1/business/invites', {
      phone: BYSTANDER_PHONE,
    });
    expect(pendingInvite.status).toBe(201);
    const staffWrites = [
      await staff.post('/api/v1/business/customers', {
        name: 'Blocked Write',
        phone: '+254700000001',
        consentGiven: true,
        consentSource: 'Should fail',
      }),
      await staff.put(`/api/v1/business/customers/${customer.body.id}`, customerPayload),
      await staff.delete(`/api/v1/business/customers/${customer.body.id}`),
      await staff.post(`/api/v1/business/invites`, { phone: BYSTANDER_PHONE }),
      await staff.delete(`/api/v1/business/members/${ownerId}`),
    ];
    for (const response of staffWrites) {
      expect(response.status).toBe(403);
      expect(errorCode(response.body)).toBe('BUSINESS_READ_ONLY');
    }
    expect(await app.prisma.businessCustomer.count()).toBe(1);
    expect(await app.prisma.businessMember.count()).toBe(2);
    // Staff cannot revoke sent invites either: non-owners get an indistinguishable 404.
    const staffRevoke = await staff.delete(`/api/v1/business/invites/${pendingInvite.body.id}`);
    expect(staffRevoke.status).toBe(404);
    expect(errorCode(staffRevoke.body)).toBe('INVITE_NOT_FOUND');
    expect((await app.prisma.businessInvite.findUniqueOrThrow({ where: { id: pendingInvite.body.id } })).status).toBe('PENDING');

    // Revoke and decline paths.
    const revoked = await owner.delete(`/api/v1/business/invites/${pendingInvite.body.id}`);
    expect(revoked.status).toBe(200);
    expect(revoked.body).toEqual({ revoked: true });
    const acceptRevoked = await bystander.post(`/api/v1/business/invites/${pendingInvite.body.id}/accept`);
    expect(acceptRevoked.status).toBe(409);
    expect(errorCode(acceptRevoked.body)).toBe('INVITE_INVALID_STATE');

    const inviteAgain = await owner.post<{ id: string }>('/api/v1/business/invites', {
      phone: BYSTANDER_PHONE,
    });
    expect(inviteAgain.status).toBe(201);
    const declined = await bystander.post<{ status: string }>(
      `/api/v1/business/invites/${inviteAgain.body.id}/decline`,
    );
    expect(declined.status).toBe(200);
    expect(declined.body).toEqual({ status: 'DECLINED' });
    expect((await bystander.get<BusinessOverview>('/api/v1/business/customers')).body.myInvitations).toEqual([]);

    // The owner cannot remove themselves; removing staff revokes their access.
    const removeSelf = await owner.delete(`/api/v1/business/members/${ownerId}`);
    expect(removeSelf.status).toBe(409);
    expect(errorCode(removeSelf.body)).toBe('CANNOT_REMOVE_OWNER');
    const removed = await owner.delete(`/api/v1/business/members/${staffId}`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ removed: true });
    const removedAgain = await owner.delete(`/api/v1/business/members/${staffId}`);
    expect(removedAgain.status).toBe(404);
    expect(errorCode(removedAgain.body)).toBe('MEMBER_NOT_FOUND');

    const staffAfter = await staff.get<BusinessOverview>('/api/v1/business/customers');
    expect(staffAfter.status).toBe(200);
    expect(staffAfter.body.membership).toBeNull();
    expect(staffAfter.body.customers).toEqual([]);
    expect(staffAfter.text).not.toContain(CUSTOMER_NAME);
  });
});
