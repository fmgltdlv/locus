import { HUB_ORGANIZATION_ID } from '../../auth.js';
import { runPacwebPollCore } from './pollRoutes.js';

export async function runScheduledUsanFullSync() {
  const orgId = HUB_ORGANIZATION_ID;
  const userId = 1;
  const fakeReq = {
    user: { id: userId, role: 'dev', organizationId: orgId, adminOrganizationIds: [] },
    body: { organizationId: orgId, fullSync: true },
  };
  return runPacwebPollCore(fakeReq, {});
}
