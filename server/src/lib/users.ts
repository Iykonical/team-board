// The fields of a user that are safe to send to the client.
// Use this as Prisma's `select` so passwordHash never leaves the database layer.
export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
} as const;

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
};
