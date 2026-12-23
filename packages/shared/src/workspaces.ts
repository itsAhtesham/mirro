import { z } from 'zod'

export const resourceId = z.uuid().toLowerCase()
export const role = z.enum(['owner', 'editor', 'commenter', 'viewer'])
export type Role = z.infer<typeof role>
export function canEdit(value: Role) {
  return value === 'owner' || value === 'editor'
}

const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => !value.includes('\0') && !/\p{Surrogate}/u.test(value))
export const workspaceInput = z.strictObject({ name })
export const boardInput = z.strictObject({ title: name })
export const workspace = workspaceInput.extend({ id: resourceId, creatorId: resourceId })
export const boardInfo = boardInput.extend({ id: resourceId, workspaceId: resourceId, role })
export type BoardInfo = z.infer<typeof boardInfo>
export type Workspace = z.infer<typeof workspace>

export const changeRole = z.strictObject({ role })
export const linkInput = z.strictObject({ role: role.exclude(['owner']) })
const invitationToken = z.string().regex(/^[a-f0-9]{64}$/)
export const acceptInput = z.strictObject({ token: invitationToken })
const link = linkInput.extend({ id: resourceId, expiresAt: z.iso.datetime() })
export const issuedLink = link.extend({ token: invitationToken })
export const boardAccess = z.strictObject({
  members: z.array(
    changeRole.extend({ id: resourceId, displayName: z.string(), email: z.string() }),
  ),
  links: z.array(link),
})
export type BoardAccess = z.infer<typeof boardAccess>
