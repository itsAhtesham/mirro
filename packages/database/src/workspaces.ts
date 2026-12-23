import { and, asc, eq } from 'drizzle-orm'
import type { Database } from './client.js'
import { StorageError } from './errors.js'
import { boardMembers, boards, workspaceMembers, workspaces } from './schema.js'

export function listWorkspaces(db: Database, userId: string) {
  return db
    .select({ id: workspaces.id, name: workspaces.name, creatorId: workspaces.creatorId })
    .from(workspaces)
    .innerJoin(workspaceMembers, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId))
    .orderBy(asc(workspaces.createdAt), asc(workspaces.id))
}

// Call inside the account or workspace transaction so creation always includes membership.
export async function createWorkspace(tx: Database, userId: string, name: string) {
  const [workspace] = await tx
    .insert(workspaces)
    .values({ name, creatorId: userId })
    .returning({ id: workspaces.id, name: workspaces.name, creatorId: workspaces.creatorId })
  if (!workspace) throw new Error('Workspace creation failed')
  await tx.insert(workspaceMembers).values({ workspaceId: workspace.id, userId })
  return workspace
}

export async function createBoard(
  tx: Database,
  userId: string,
  workspaceId: string,
  title: string,
) {
  const [owned] = await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.id, workspaceId), eq(workspaces.creatorId, userId)))
  if (!owned) throw new StorageError('BOARD_EDIT_DENIED')
  const [board] = await tx
    .insert(boards)
    .values({ workspaceId, title })
    .returning({ id: boards.id, title: boards.title, workspaceId: boards.workspaceId })
  if (!board) throw new Error('Board creation failed')
  await tx.insert(boardMembers).values({ boardId: board.id, userId, role: 'owner' })
  return { ...board, role: 'owner' }
}

const summary = {
  id: boards.id,
  title: boards.title,
  workspaceId: boards.workspaceId,
  role: boardMembers.role,
}

export async function listBoards(db: Database, userId: string, workspaceId: string) {
  const [membership] = await db
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
  if (!membership) throw new StorageError('BOARD_EDIT_DENIED')
  return db
    .select(summary)
    .from(boards)
    .innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
    .where(and(eq(boards.workspaceId, workspaceId), eq(boardMembers.userId, userId)))
    .orderBy(asc(boards.createdAt), asc(boards.id))
}

export async function getBoard(db: Database, userId: string, id: string) {
  const [board] = await db
    .select(summary)
    .from(boards)
    .innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
    .where(and(eq(boards.id, id), eq(boardMembers.userId, userId)))
  if (!board) throw new StorageError('BOARD_EDIT_DENIED')
  return board
}
