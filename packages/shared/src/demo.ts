import { z } from 'zod'

// Only the isolated local demo may select an identity.
export const demoRole = z.enum(['owner', 'editor', 'viewer'])
export type DemoRole = z.infer<typeof demoRole>
export const demoSession = z.strictObject({ board: z.uuid().toLowerCase(), token: z.uuid() })
