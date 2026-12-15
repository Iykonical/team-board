// Shapes of the JSON the API returns.

export type User = { id: string; email: string; name: string };

export type Role = "OWNER" | "MEMBER";

export type BoardSummary = {
  id: string;
  name: string;
  role: Role;
  memberCount: number;
  updatedAt: string;
};

export type Member = { id: string; name: string; email: string; role: Role; joinedAt: string };

export type BoardDetail = { id: string; name: string; role: Role; members: Member[] };

export type Card = { id: string; listId: string; title: string; description: string; position: string };

// Realtime messages from the server (see server/src/realtime.ts).
export type BoardEvent = { boardId: string; type: "lists" | "board" | "deleted" | "removed" };
export type OnlineUser = { id: string; name: string };
export type Presence = { boardId: string; users: OnlineUser[] };

export type List ={ id: string; boardId: string; title: string; position: string; cards: Card[] };
