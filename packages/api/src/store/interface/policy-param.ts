import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import { POLICY_KINDS } from '../application/get-policy-page';

/** The `:policy` of a policy page's path; 404 for any page there is not. */
export const policyParam = zValidator('param', z.object({ policy: z.enum(POLICY_KINDS) }), (result, c) => {
  if (!result.success) return c.json({ error: 'not_found' } as const, 404);
});
