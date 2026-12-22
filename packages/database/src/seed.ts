import { runCommand } from './cli.js'
import { boardMembers, boardRole, boards, users, workspaceMembers, workspaces } from './schema.js'

await runCommand(async (db) => {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Development fixtures are disabled in production')
  await db.transaction(async (tx) => {
    for (const team of [1, 2]) {
      // Stable fixture IDs allow repeat runs without resetting roles, edits or titles.
      const fixtureId = (slot: number) => `00000000-0000-4000-8000-0000000000${team}${slot}`
      const workspaceId = fixtureId(1)
      const boardId = fixtureId(2)
      const members = boardRole.enumValues.map((role, i) => ({
        userId: fixtureId(i + 3),
        role,
      }))
      const owner = members.find((member) => member.role === 'owner')
      if (!owner) throw new Error('Missing owner role')

      await tx
        .insert(users)
        .values(
          members.map(({ userId, role }) => ({
            id: userId,
            email: `${role}.${team}@mirro.invalid`,
            displayName: `Team ${team} ${role}`,
          })),
        )
        .onConflictDoNothing({ target: users.id })
      await tx
        .insert(workspaces)
        .values({
          id: workspaceId,
          name: `Team ${team}`,
          creatorId: owner.userId,
        })
        .onConflictDoNothing()
      await tx
        .insert(workspaceMembers)
        .values(
          members.map(({ userId }) => ({
            workspaceId,
            userId,
          })),
        )
        .onConflictDoNothing()
      await tx
        .insert(boards)
        .values({
          id: boardId,
          workspaceId,
          title: `Demo board ${team}`,
        })
        .onConflictDoNothing()
      await tx
        .insert(boardMembers)
        .values(
          members.map((member) => ({
            boardId,
            ...member,
          })),
        )
        .onConflictDoNothing()
    }
  })
})
console.log('Development boards seeded')
