import { boardRole } from './schema.js'

export function fixture(team: 1 | 2) {
  const id = (slot: number) => `00000000-0000-4000-8000-0000000000${team}${slot}`
  return {
    workspaceId: id(1),
    boardId: id(2),
    members: boardRole.enumValues.map((role, i) => ({ userId: id(i + 3), role })),
  }
}
