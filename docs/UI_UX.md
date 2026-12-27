# Whiteboard interaction design

The screenshots show the contest portal. They specify capabilities and leave the product layout open. This is a proposed interface for Mirro.

## Phase 9 recovery controls

**Live** indicates a connected board. Each edit syncs immediately. If edits await acknowledgement for 500 ms, the header shows **Saving** and the pending count. Versions and Share stay in place during typing. Saving a version requires an empty queue. **Offline** reports pending edits and local storage progress. If storage or the shell is unavailable, keep this tab open. After a role change or restore, expand **Unsaved draft** in the footer to copy affected text or download object details.

Open **Versions** on a connected account board. Select a saved name to inspect text, types, positions and dimensions. Owners and editors can save a named version. Owners can restore after confirming the reconnect and backup. Other board members can inspect history.

## Main flows

| Surface | Primary actions | Important states |
| --- | --- | --- |
| Workspace | Sign in, switch workspace, create or open a board, follow a share link | Empty workspace, expired link, access denied |
| Board header | Return to workspace, rename, view collaborators, share, open versions | Current role, offline, pending changes, saved, reconnecting |
| Left toolbar | Select, hand, sticky, rectangle, ellipse, text, connector, frame and comment | Selected tool, keyboard hint, role restrictions |
| Canvas | Pan, zoom, select, drag, resize, edit text and attach endpoints | Remote names and cursors, selection handles, comment pins |
| Right panel | Thread replies, @mentions, notifications, AI jobs or version preview | Unread count, running job, retry, restore confirmation |
| Bottom controls | Zoom, fit content, undo and redo personal edits | Current zoom and disabled history actions |

## Canvas behaviour · M2–M4

Phase 6 uses the hand tool, Space-drag, middle-button drag or touch to pan. Use the wheel or pinch to zoom and Fit to return to the notes. Drag on empty space for a selection box. Shift-click a grip to toggle membership. Drag a selected grip to move the group. Select one note to expose its four resize handles. Press Escape to cancel a gesture. Focus a grip or handle to use the arrow keys. The sticky text area edits directly and keeps native typing shortcuts. A stack count cycles through notes that share a centre.

Use a neutral dotted background, high-contrast text and a single accent for active tools. Pair collaborator colours with names. Keep controls screen-sized as the canvas zooms. Show focus outlines and accessible names for icon buttons.

Phase 7 exposes Select (V), Hand (H), Sticky note (S), Text (T), Rectangle (R), Ellipse (E), Connector (C) and Frame (F). Focus the board to use shortcuts. Click to use default dimensions or drag to draw a box. For text, click the inline editor to type. Move objects by their grip and resize with a corner. Click two shapes with Connector or drag between them. A frame moves the fully enclosed objects captured at the start of that drag. Resize a frame to change what it contains.

Use Undo and Redo in the toolbar, or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z on the canvas. Focused text areas keep browser editing shortcuts. Escape cancels a pending gesture or tool and returns focus to the board.

- Drag empty space with the hand tool or hold Space to pan. Zoom around the pointer. Support touch pan and pinch. Fit content provides a way back to distant objects.
- Click to select, Shift-click to extend selection and drag a marquee on empty space. Drag handles to resize. Double-click text to edit inline. Escape exits the current mode.
- Keep connectors attached during movement. Move frame contents with their parent. Show a clear target before attaching a connector or dropping into a frame.
- Use Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z for personal undo and redo. Let focused text inputs handle their own typing shortcuts. One drag produces one undo step.
- The [canvas](../apps/web/src/board/canvas.tsx) renders objects within the viewport plus 144 screen pixels on each side. Selected objects stay mounted while panning. Fit uses the entire document, including distant objects. The [benchmark](TESTING.md#measurement-protocol) times opening and panning separately.
- Show pending edits while offline. On reconnect, announce sync completion only after acknowledgement. On restore, warn about a generation change and preserve unsent local changes for recovery.

## Roles and discussion · M1 and M5

Show the current role beside Share. Follow the [proposed access matrix](API.md). Hide unauthorized editing actions and enforce the same restrictions on the server. Owners can choose a role and revoke a share link. A commenter can pin a thread to an object, reply and mention an authorized teammate. Opening a notification focuses the object or displays its detached thread if deleted.

The local board places **Comments** in the header. Open **New thread** and click an existing object or select it by name. The canvas intercepts that click before any drag starts. A numbered pin groups threads about that object. **All threads** includes discussions whose object is missing. Owners, editors and commenters see a composer. Viewers see the existing discussion and a read-only status.

Choose a board member using the @ picker. The chip binds the member’s ID even when two names match. The workspace inbox spans accessible boards. The board inbox filters to the current board. Opening a mention marks it read, centres the camera and highlights the exact post. A missing object uses its creation coordinates for orientation.

## AI flow · M6

Open **AI facilitator** on an account board. Shift-click two or more stickies for **Group stickies**, enter an architecture prompt for **Draw diagram** or choose **Summarize board**. The panel explains which text goes to Groq. Continue drawing while the job runs. The requester can cancel or retry from **Shared actions**.

Choose **Show result** to navigate to the generated objects. Owners and editors can use **Undo AI action** after reconnect. If someone has changed the affected objects, the panel reports the conflict and preserves their edits. Viewers follow the results on the canvas.

## Optional features

Place PNG, SVG and PDF under Export. Offer retrospective and user journey templates on board creation. Voice capture should show recording status and transcript confirmation. AI critique should create identifiable comment threads.
