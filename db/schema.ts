import { integer, real, sqliteTable, text, primaryKey, index } from "drizzle-orm/sqlite-core";

export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  ownerId: text("owner_id").notNull(),
  deputyId: text("deputy_id"),
  createdAt: text("created_at").notNull(),
});

export const members = sqliteTable("members", {
  groupId: text("group_id").notNull().references(() => groups.id),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  avatar: text("avatar"),
  stampShapes: text("stamp_shapes"),
  kickedAt: text("kicked_at"),
  blockedAt: text("blocked_at"),
  joinedAt: text("joined_at").notNull(),
}, (table) => [primaryKey({ columns: [table.groupId, table.userId] }), index("idx_members_user_id").on(table.userId)]);

export const goals = sqliteTable("goals", {
  id: text("id").primaryKey(),
  deletedAt: text("deleted_at"),
  groupId: text("group_id").notNull().references(() => groups.id),
  userId: text("user_id").notNull(),
  title: text("title").notNull(),
  icon: text("icon"),
  memo: text("memo").notNull().default(""),
  period: text("period").notNull(),
  target: integer("target").notNull(),
  targetValue: real("target_value"),
  unit: text("unit").notNull().default("회"),
  visibility: text("visibility").notNull().default("group"),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_goals_group_id").on(table.groupId)]);

export const checkins = sqliteTable("checkins", {
  goalId: text("goal_id").notNull().references(() => goals.id),
  date: text("date").notNull(),
  amount: real("amount").notNull().default(1),
  performedAt: text("performed_at"),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.goalId, table.date] })]);

export const memberCredentials = sqliteTable("member_credentials", {
  groupId: text("group_id").notNull(),
  userId: text("user_id").notNull(),
  pinSalt: text("pin_salt").notNull(),
  pinHash: text("pin_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: text("locked_until"),
}, (table) => [primaryKey({ columns: [table.groupId, table.userId] })]);

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  groupId: text("group_id").notNull(),
  userId: text("user_id").notNull(),
  expiresAt: text("expires_at").notNull(),
});

export const sharedGoals = sqliteTable("shared_goals", {
  id: text("id").primaryKey(),
  deletedAt: text("deleted_at"),
  groupId: text("group_id").notNull().references(() => groups.id),
  creatorId: text("creator_id").notNull(),
  title: text("title").notNull(),
  icon: text("icon"),
  memo: text("memo").notNull().default(""),
  period: text("period").notNull(),
  eventDate: text("event_date"),
  target: integer("target").notNull(),
  targetValue: real("target_value"),
  unit: text("unit").notNull().default("회"),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_shared_goals_group_id").on(table.groupId)]);

export const sharedParticipants = sqliteTable("shared_participants", {
  goalId: text("goal_id").notNull().references(() => sharedGoals.id),
  userId: text("user_id").notNull(),
  target: integer("target"),
  targetValue: real("target_value"),
  joinedAt: text("joined_at").notNull(),
}, (table) => [primaryKey({ columns: [table.goalId, table.userId] })]);

export const sharedCheckins = sqliteTable("shared_checkins", {
  goalId: text("goal_id").notNull().references(() => sharedGoals.id),
  userId: text("user_id").notNull(),
  date: text("date").notNull(),
  amount: real("amount").notNull().default(1),
  performedAt: text("performed_at"),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.goalId, table.userId, table.date] })]);

export const activityMedia = sqliteTable("activity_media", {
  scope: text("scope").notNull(),
  goalId: text("goal_id").notNull(),
  userId: text("user_id").notNull(),
  date: text("date").notNull(),
  photoKey: text("photo_key").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.scope, table.goalId, table.userId, table.date] }), index("idx_activity_media_goal").on(table.goalId)]);

export const posts = sqliteTable("posts", {
  id: text("id").primaryKey(),
  deletedAt: text("deleted_at"),
  groupId: text("group_id").notNull(),
  userId: text("user_id").notNull(),
  updatedAt: text("updated_at"),
  body: text("body").notNull().default(""),
  photoKey: text("photo_key"),
  scope: text("scope"),
  goalId: text("goal_id"),
  goalTitle: text("goal_title"),
  amount: real("amount"),
  unit: text("unit"),
  date: text("date").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_posts_group_created").on(table.groupId, table.createdAt)]);

export const postReactions = sqliteTable("post_reactions", {
  postId: text("post_id").notNull(),
  userId: text("user_id").notNull(),
}, (table) => [primaryKey({ columns: [table.postId, table.userId] })]);

export const postComments = sqliteTable("post_comments", {
  id: text("id").primaryKey(),
  postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
}, table => [index("idx_post_comments_post_created").on(table.postId, table.createdAt, table.id)]);

export const groupNotices = sqliteTable("group_notices", {
  groupId: text("group_id").primaryKey().references(() => groups.id),
  body: text("body").notNull(),
  authorId: text("author_id").notNull(),
  updatedAt: text("updated_at").notNull(),
});
