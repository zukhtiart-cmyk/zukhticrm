import type { CheckinAgenda } from "../lib/checkin-types";
import type { LibraryMeta, LibraryPicks } from "@/lib/library";
import type { HomeScene } from "../lib/home-scene";
import type { Look, Theme } from "../lib/themes";
import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const money = (name: string) => numeric(name, { precision: 16, scale: 2, mode: "number" });
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const roleEnum = pgEnum("role", ["OWNER", "ADMIN", "DESIGNER", "SUPERVISOR", "PROCUREMENT", "ACCOUNTS"]);
export const leadStatusEnum = pgEnum("lead_status", ["NEW", "CONTACTED", "SITE_VISIT", "DESIGN", "QUOTED", "WON", "LOST"]);
export const projectStatusEnum = pgEnum("project_status", ["DESIGN", "ACTIVE", "ON_HOLD", "HANDED_OVER"]);
export const stageStatusEnum = pgEnum("stage_status", ["NOT_STARTED", "IN_PROGRESS", "DONE"]);
export const milestoneStatusEnum = pgEnum("milestone_status", ["PENDING", "INVOICED", "PAID"]);
export const orderStatusEnum = pgEnum("order_status", ["ORDERED", "IN_PRODUCTION", "SHIPPED", "CUSTOMS", "DELIVERED"]);
export const quoteStatusEnum = pgEnum("quote_status", ["DRAFT", "SENT", "ACCEPTED"]);
export const updateSourceEnum = pgEnum("update_source", ["VOICE", "MANUAL"]);
export const designStatusEnum = pgEnum("design_status", ["DRAFT", "PENDING", "APPROVED", "CHANGES_REQUESTED"]);
export const waDirectionEnum = pgEnum("wa_direction", ["IN", "OUT"]);
export const waStatusEnum = pgEnum("wa_status", ["RECEIVED", "AUTO_REPLIED", "NEEDS_HUMAN", "PENDING_APPROVAL", "SENT", "QUEUED", "FAILED", "DISCARDED"]);

export const approvalStatusEnum = pgEnum("approval_status", ["PENDING", "APPROVED", "REJECTED", "PAID"]);
export const workOrderStatusEnum = pgEnum("work_order_status", ["OPEN", "DONE", "CANCELLED"]);
export const snagStatusEnum = pgEnum("snag_status", ["OPEN", "FIXED", "VERIFIED"]);

export type Role = (typeof roleEnum.enumValues)[number];
export type LeadStatus = (typeof leadStatusEnum.enumValues)[number];
export type StageStatus = (typeof stageStatusEnum.enumValues)[number];
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type DesignStatus = (typeof designStatusEnum.enumValues)[number];
export type WaStatus = (typeof waStatusEnum.enumValues)[number];

export const offices = pgTable("offices", {
  id: id(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  currency: text("currency").notNull().default("INR"),
  taxLabel: text("tax_label").notNull().default("GST"),
  taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(18),
  /** Printed on quotes and invoices. */
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  /** GSTIN / TRN. */
  taxId: text("tax_id"),
  createdAt: created(),
});

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull(),
  phone: text("phone"),
  active: boolean("active").notNull().default(true),
  officeId: text("office_id").references(() => offices.id),
  /** Included in Zuki's three daily check-in calls. */
  checkinCalls: boolean("checkin_calls").notNull().default(true),
  /** WhatsApp calling: null = not asked yet, waiting = asked, ok = allowed, declined = said no. */
  callState: text("call_state"),
  callStateAt: timestamp("call_state_at", { withTimezone: true }),
  /** Calls missed in a row. WhatsApp withdraws permission after four, so Zuki stops calling before that. */
  missedCalls: integer("missed_calls").notNull().default(0),
  createdAt: created(),
});

export const clients = pgTable("clients", {
  id: id(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  language: text("language").notNull().default("en"),
  officeId: text("office_id")
    .notNull()
    .references(() => offices.id),
  /** Secret part of the client's portal link; null = portal not enabled. */
  portalToken: text("portal_token").unique(),
  portalLastSeenAt: timestamp("portal_last_seen_at", { withTimezone: true }),
  createdAt: created(),
});

export const leads = pgTable("leads", {
  id: id(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  source: text("source").notNull().default("Website"),
  city: text("city"),
  budgetBand: text("budget_band"),
  propertyType: text("property_type"),
  status: leadStatusEnum("status").notNull().default("NEW"),
  nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
  notes: text("notes"),
  officeId: text("office_id")
    .notNull()
    .references(() => offices.id),
  ownerId: text("owner_id").references(() => users.id),
  clientId: text("client_id").references(() => clients.id),
  /** What the client likes and dislikes, gathered from recorded meetings — see lib/meeting-types. */
  taste: jsonb("taste").$type<Record<string, unknown>>(),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const leadActivities = pgTable("lead_activities", {
  id: id(),
  leadId: text("lead_id")
    .notNull()
    .references(() => leads.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  summary: text("summary").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: text("user_id").references(() => users.id),
});

export const projects = pgTable("projects", {
  id: id(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  siteAddress: text("site_address"),
  status: projectStatusEnum("status").notNull().default("DESIGN"),
  progress: integer("progress").notNull().default(0),
  startDate: timestamp("start_date", { withTimezone: true }),
  expectedHandover: timestamp("expected_handover", { withTimezone: true }),
  clientId: text("client_id")
    .notNull()
    .references(() => clients.id),
  officeId: text("office_id")
    .notNull()
    .references(() => offices.id),
  managerId: text("manager_id").references(() => users.id),
  /** Site location, for suggesting the nearest project on the Voice Desk. */
  siteLat: doublePrecision("site_lat"),
  siteLng: doublePrecision("site_lng"),
  /** Handover: set when marked handed over; AMC reminder goes to the client on amcDueAt. */
  handedOverAt: timestamp("handed_over_at", { withTimezone: true }),
  amcDueAt: timestamp("amc_due_at", { withTimezone: true }),
  amcRemindedAt: timestamp("amc_reminded_at", { withTimezone: true }),
  careNotes: text("care_notes"),
  /** How the quotation is presented (price style, GST, round total, room sizes, notes) — see lib/quote-setup. */
  quoteSetup: jsonb("quote_setup").$type<Record<string, unknown>>(),
  /** What the client likes and dislikes, gathered from recorded meetings — see lib/meeting-types. */
  taste: jsonb("taste").$type<Record<string, unknown>>(),
  createdAt: created(),
});

export const stages = pgTable("stages", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  order: integer("order").notNull(),
  status: stageStatusEnum("status").notNull().default("NOT_STARTED"),
  progress: integer("progress").notNull().default(0),
  plannedEnd: timestamp("planned_end", { withTimezone: true }),
  actualStart: timestamp("actual_start", { withTimezone: true }),
  actualEnd: timestamp("actual_end", { withTimezone: true }),
});

export const siteUpdates = pgTable("site_updates", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  stageId: text("stage_id").references(() => stages.id, { onDelete: "set null" }),
  authorId: text("author_id")
    .notNull()
    .references(() => users.id),
  source: updateSourceEnum("source").notNull().default("MANUAL"),
  transcript: text("transcript"),
  audioUrl: text("audio_url"),
  summary: text("summary").notNull(),
  issues: text("issues"),
  changes: jsonb("changes").$type<string[]>(),
  clientMessage: text("client_message"),
  sentToClient: boolean("sent_to_client").notNull().default(false),
  sendStatus: text("send_status"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: created(),
});

export const photos = pgTable("photos", {
  id: id(),
  url: text("url").notNull(),
  caption: text("caption"),
  clientVisible: boolean("client_visible").notNull().default(false),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  updateId: text("update_id").references(() => siteUpdates.id, { onDelete: "set null" }),
  createdAt: created(),
});

export const rateItems = pgTable("rate_items", {
  id: id(),
  category: text("category").notNull(),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  cost: money("cost").notNull(),
  price: money("price").notNull(),
  currency: text("currency").notNull().default("INR"),
  /** Heading on the quote, e.g. "WARDROBE"; the full spec text goes in spec. */
  title: text("title"),
  spec: text("spec"),
  /** Room types this item is offered for when building a BOQ from a floor plan (empty = any). */
  roomTypes: jsonb("room_types").$type<string[]>(),
  /** How the quantity is worked out from the plan — see lib/boq-library. */
  qtyRule: text("qty_rule"),
  /** Ticked by default when building from a plan. */
  preselect: boolean("preselect").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const boqItems = pgTable("boq_items", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  room: text("room").notNull(),
  description: text("description").notNull(),
  unit: text("unit").notNull(),
  qty: numeric("qty", { precision: 12, scale: 2, mode: "number" }).notNull(),
  unitCost: money("unit_cost").notNull(),
  unitPrice: money("unit_price").notNull(),
  rateItemId: text("rate_item_id").references(() => rateItems.id, { onDelete: "set null" }),
  /** Heading on the quote ("WARDROBE"); description holds the full work text. */
  title: text("title"),
  /** Size shown after the description, e.g. 7' x 9'. */
  size: text("size"),
  /** Show this item's amount on the quote even when the quote shows one total (e.g. the sofa). */
  showPrice: boolean("show_price").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: created(),
});

export type QuoteLine = { room: string; description: string; unit: string; qty: number; unitPrice: number; amount: number; title?: string | null; size?: string | null; showPrice?: boolean };
export type QuoteMeta = { title?: string; roomSizes?: Record<string, string>; roomTotals?: Record<string, number>; notes?: Record<string, unknown>; taxMode?: string; sum?: number; amount?: number };

export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    status: quoteStatusEnum("status").notNull().default("DRAFT"),
    currency: text("currency").notNull(),
    taxLabel: text("tax_label").notNull(),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull(),
    subtotal: money("subtotal").notNull(),
    tax: money("tax").notNull(),
    total: money("total").notNull(),
    lines: jsonb("lines").$type<QuoteLine[]>().notNull(),
    /** combined | rooms | itemised — how prices show on this quote. Old quotes: itemised. */
    mode: text("mode").notNull().default("itemised"),
    meta: jsonb("meta").$type<QuoteMeta>(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("quotes_project_version").on(t.projectId, t.version)],
);

export const milestones = pgTable("payment_milestones", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  percent: numeric("percent", { precision: 5, scale: 2, mode: "number" }).notNull(),
  amount: money("amount").notNull(),
  dueStageId: text("due_stage_id").references(() => stages.id, { onDelete: "set null" }),
  status: milestoneStatusEnum("status").notNull().default("PENDING"),
  paidAmount: money("paid_amount"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  reference: text("reference"),
  invoiceNumber: text("invoice_number").unique(),
  invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const orders = pgTable("purchase_orders", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  item: text("item").notNull(),
  /** Free-text vendor name (orders recorded by voice); vendorId when chosen from the vendor list. */
  vendor: text("vendor"),
  vendorId: text("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
  /** Lines created together share one PO number, e.g. PO-2026-0012. */
  poNumber: text("po_number"),
  boqItemId: text("boq_item_id").references(() => boqItems.id, { onDelete: "set null" }),
  qty: numeric("qty", { precision: 12, scale: 2, mode: "number" }),
  unit: text("unit"),
  /** Cost per unit in the vendor's currency. */
  unitCost: money("unit_cost"),
  currency: text("currency"),
  /** 1 unit of order currency = fxRate units of the project's currency, fixed when the PO is raised. */
  fxRate: numeric("fx_rate", { precision: 14, scale: 6, mode: "number" }),
  status: orderStatusEnum("status").notNull().default("ORDERED"),
  eta: timestamp("eta", { withTimezone: true }),
  orderedAt: timestamp("ordered_at", { withTimezone: true }),
  shippedAt: timestamp("shipped_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  containerNo: text("container_no"),
  port: text("port"),
  notes: text("notes"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const vendors = pgTable("vendors", {
  id: id(),
  name: text("name").notNull(),
  country: text("country").notNull().default("China"),
  city: text("city"),
  category: text("category"),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  currency: text("currency").notNull().default("CNY"),
  leadTimeDays: integer("lead_time_days"),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

/** Evening summary of the day across all sites (one per day). */
export const dailyReports = pgTable("daily_reports", {
  id: id(),
  day: text("day").notNull().unique(),
  body: text("body").notNull(),
  createdAt: created(),
});

export const visits = pgTable("site_visits", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  notes: text("notes"),
});

export const designs = pgTable("designs", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  room: text("room").notNull(),
  title: text("title").notNull(),
  version: integer("version").notNull().default(1),
  fileUrl: text("file_url").notNull(),
  fileType: text("file_type").notNull(),
  notes: text("notes"),
  /** DRAFT = internal only; PENDING = shared, waiting for the client. */
  status: designStatusEnum("status").notNull().default("DRAFT"),
  clientComment: text("client_comment"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  sharedAt: timestamp("shared_at", { withTimezone: true }),
  uploadedById: text("uploaded_by_id").references(() => users.id),
  /** Set when this design was made from a floor plan: the plan file, chosen style, and whether the picture is the 3D snapshot yet. */
  render: jsonb("render").$type<{ planUrl?: string; interiorStyle?: string; snapshot?: boolean } | null>(),
  /** The 3D home read from the floor plan (see lib/home-scene.ts). */
  scene: jsonb("scene").$type<HomeScene | null>(),
  /** Theme, mood, room-by-room styling and saved camera shots (see lib/themes.ts). */
  look: jsonb("look").$type<Look | null>(),
  /** Library furniture and materials picked for this design's real renders (see lib/library.ts). */
  library: jsonb("library").$type<LibraryPicks | null>(),
  createdAt: created(),
});

/** One WhatsApp conversation per phone number (client, lead or unknown). */
export const conversations = pgTable("wa_conversations", {
  id: id(),
  /** Digits only, with country code, as WhatsApp sends it, e.g. 919820011111 */
  phone: text("phone").notNull().unique(),
  name: text("name"),
  clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
  leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
  activeProjectId: text("active_project_id").references(() => projects.id, { onDelete: "set null" }),
  awaitingProjectChoice: boolean("awaiting_project_choice").notNull().default(false),
  /** Set when handed to a person; the assistant stays quiet until staff resume it. */
  aiPaused: boolean("ai_paused").notNull().default(false),
  needsHuman: boolean("needs_human").notNull().default(false),
  /** Free-form WhatsApp messages are only allowed within 24 hours of this. */
  lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
});

export const waMessages = pgTable("wa_messages", {
  id: id(),
  conversationId: text("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  direction: waDirectionEnum("direction").notNull(),
  /** WhatsApp's message id; unique so a retried webhook is processed once. */
  waMessageId: text("wa_message_id").unique(),
  kind: text("kind").notNull().default("text"),
  body: text("body").notNull().default(""),
  mediaUrl: text("media_url"),
  intent: text("intent"),
  status: waStatusEnum("status").notNull(),
  authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
  error: text("error"),
  createdAt: created(),
});

/** Small key/value store for app settings (WhatsApp mode, weekly summaries…). */
export const settings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Cash spent on site (material top-ups, transport, tools, small labour) — submitted from the desk, approved by accounts. */
export const siteExpenses = pgTable("site_expenses", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  stageId: text("stage_id").references(() => stages.id, { onDelete: "set null" }),
  category: text("category").notNull().default("Material"),
  description: text("description").notNull(),
  paidTo: text("paid_to"),
  amount: money("amount").notNull(),
  /** Always the project office's currency. */
  currency: text("currency").notNull(),
  billUrl: text("bill_url"),
  spentOn: timestamp("spent_on", { withTimezone: true }).notNull().defaultNow(),
  status: approvalStatusEnum("status").notNull().default("PENDING"),
  submittedById: text("submitted_by_id")
    .notNull()
    .references(() => users.id),
  reviewedById: text("reviewed_by_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNote: text("review_note"),
  createdAt: created(),
});

/** Carpenters, painters, electricians and other site contractors. */
export const contractors = pgTable("contractors", {
  id: id(),
  name: text("name").notNull(),
  trade: text("trade").notNull(),
  phone: text("phone"),
  officeId: text("office_id").references(() => offices.id),
  rateNotes: text("rate_notes"),
  bankDetails: text("bank_details"),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

/** Agreed scope and value for one contractor on one project. */
export const workOrders = pgTable("work_orders", {
  id: id(),
  number: text("number").notNull().unique(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  contractorId: text("contractor_id")
    .notNull()
    .references(() => contractors.id),
  stageId: text("stage_id").references(() => stages.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  scope: text("scope"),
  amount: money("amount").notNull(),
  currency: text("currency").notNull(),
  status: workOrderStatusEnum("status").notNull().default("OPEN"),
  createdById: text("created_by_id").references(() => users.id),
  createdAt: created(),
});

/** Running bills against a work order: submitted → approved → paid. */
export const contractorBills = pgTable("contractor_bills", {
  id: id(),
  workOrderId: text("work_order_id")
    .notNull()
    .references(() => workOrders.id, { onDelete: "cascade" }),
  amount: money("amount").notNull(),
  note: text("note"),
  billUrl: text("bill_url"),
  status: approvalStatusEnum("status").notNull().default("PENDING"),
  submittedById: text("submitted_by_id").references(() => users.id),
  reviewedById: text("reviewed_by_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  reference: text("reference"),
  createdAt: created(),
});

/** Every payout to a contractor or labourer: bill payments, advances, wages. Recorded by owner/accounts only. */
export const contractorPayments = pgTable("contractor_payments", {
  id: id(),
  contractorId: text("contractor_id")
    .notNull()
    .references(() => contractors.id),
  projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
  workOrderId: text("work_order_id").references(() => workOrders.id, { onDelete: "set null" }),
  billId: text("bill_id").references(() => contractorBills.id, { onDelete: "set null" }),
  /** BILL, ADVANCE, WAGES, OTHER */
  kind: text("kind").notNull().default("ADVANCE"),
  amount: money("amount").notNull(),
  currency: text("currency").notNull(),
  /** Cash, UPI, Bank transfer, Cheque */
  mode: text("mode").notNull().default("UPI"),
  reference: text("reference"),
  note: text("note"),
  receiptUrl: text("receipt_url"),
  paidOn: timestamp("paid_on", { withTimezone: true }).notNull().defaultNow(),
  paidById: text("paid_by_id")
    .notNull()
    .references(() => users.id),
  createdAt: created(),
});

/** Zuki on WhatsApp: what a staff member is in the middle of (one row per person). */
export const assistantSessions = pgTable("assistant_sessions", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** AssistantAction[] plus WhatsApp-only extras (photo media ids, project-update proposals). */
  state: jsonb("state").notNull().default({}),
  awaitingConfirm: boolean("awaiting_confirm").notNull().default(false),
  /** Recent WhatsApp message ids, so a retried webhook isn't processed twice. */
  seenIds: jsonb("seen_ids").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Zuki desk devices (ESP32 screens): each one is paired to one staff member and talks as them. */
/** Photo-real pictures, videos and explorable walk-throughs made from a 3D home's saved shots (MeltFlex). */
export const designRenders = pgTable("design_renders", {
  id: id(),
  designId: text("design_id")
    .notNull()
    .references(() => designs.id, { onDelete: "cascade" }),
  /** The saved shot it was made from (photos), or the photo it was made from (videos, walk-throughs). */
  shotId: text("shot_id"),
  parentId: text("parent_id"),
  kind: text("kind").notNull(), // photo | video | world
  status: text("status").notNull().default("working"), // working | ready | failed
  prompt: text("prompt"),
  /** Our 3D picture it started from. */
  sourceUrl: text("source_url"),
  /** Real renders: the exported 3D scene (GLB) the Blender worker rendered. */
  sceneUrl: text("scene_url"),
  /** The result: a stored picture, a video link, or the walk-through viewer link. */
  url: text("url"),
  worldId: text("world_id"),
  poll: text("poll"),
  error: text("error"),
  credits: integer("credits"),
  /** Shown to the client in the portal. */
  chosen: boolean("chosen").notNull().default(false),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The firm's own design themes, e.g. made from a Pinterest mood board. Usable on any project. */
export const designThemes = pgTable("design_themes", {
  id: id(),
  name: text("name").notNull(),
  theme: jsonb("theme").$type<Theme>().notNull(),
  /** The pictures it was made from. */
  refs: jsonb("refs").$type<{ url: string; note?: string }[]>().notNull().default([]),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The firm's furniture models and material photos (laminates, tiles, marble, fabric) for real renders. */
export const libraryItems = pgTable("library_items", {
  id: id(),
  kind: text("kind").notNull(), // model | material
  /** Models: the furniture it is (MODEL_FOR). Materials: laminate, marble, tile… (MATERIAL_TYPES). */
  category: text("category").notNull(),
  name: text("name").notNull(),
  /** The supplier's code, e.g. a laminate number. */
  code: text("code"),
  supplier: text("supplier"),
  fileUrl: text("file_url").notNull(),
  thumbUrl: text("thumb_url").notNull(),
  meta: jsonb("meta").$type<LibraryMeta>().notNull(),
  active: boolean("active").notNull().default(true),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: created(),
});

export const devices = pgTable("devices", {
  id: id(),
  name: text("name").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** 6-digit code typed on the device once; cleared after pairing. */
  pairingCode: text("pairing_code"),
  pairingExpiresAt: timestamp("pairing_expires_at", { withTimezone: true }),
  /** sha256 of the device's secret token; the token itself is only ever on the device. */
  tokenHash: text("token_hash").unique(),
  pairedAt: timestamp("paired_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  battery: integer("battery"),
  firmware: text("firmware"),
  /** The conversation in progress (same shape as the WhatsApp one). */
  state: jsonb("state").notNull().default({}),
  awaitingConfirm: boolean("awaiting_confirm").notNull().default(false),
  stateUpdatedAt: timestamp("state_updated_at", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

/** Punch-list items before (and after) handover. */
export const snags = pgTable("snags", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  room: text("room").notNull().default("General"),
  description: text("description").notNull(),
  photoUrl: text("photo_url"),
  fixedPhotoUrl: text("fixed_photo_url"),
  contractorId: text("contractor_id").references(() => contractors.id, { onDelete: "set null" }),
  status: snagStatusEnum("status").notNull().default("OPEN"),
  /** Raised by the client from the portal. */
  fromClient: boolean("from_client").notNull().default(false),
  createdById: text("created_by_id").references(() => users.id),
  fixedAt: timestamp("fixed_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: created(),
});

/** Warranties handed to the client (appliances, hardware, waterproofing…). */
export const warranties = pgTable("warranties", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  item: text("item").notNull(),
  brand: text("brand"),
  months: integer("months").notNull().default(12),
  startsOn: timestamp("starts_on", { withTimezone: true }),
  docUrl: text("doc_url"),
  notes: text("notes"),
  createdAt: created(),
});

// Relations
export const officesRelations = relations(offices, ({ many }) => ({ users: many(users), projects: many(projects) }));
export const usersRelations = relations(users, ({ one }) => ({ office: one(offices, { fields: [users.officeId], references: [offices.id] }) }));
export const clientsRelations = relations(clients, ({ one, many }) => ({
  office: one(offices, { fields: [clients.officeId], references: [offices.id] }),
  projects: many(projects),
}));
export const leadsRelations = relations(leads, ({ one, many }) => ({
  office: one(offices, { fields: [leads.officeId], references: [offices.id] }),
  owner: one(users, { fields: [leads.ownerId], references: [users.id] }),
  client: one(clients, { fields: [leads.clientId], references: [clients.id] }),
  activities: many(leadActivities),
}));
export const leadActivitiesRelations = relations(leadActivities, ({ one }) => ({
  lead: one(leads, { fields: [leadActivities.leadId], references: [leads.id] }),
  user: one(users, { fields: [leadActivities.userId], references: [users.id] }),
}));
export const projectsRelations = relations(projects, ({ one, many }) => ({
  client: one(clients, { fields: [projects.clientId], references: [clients.id] }),
  office: one(offices, { fields: [projects.officeId], references: [offices.id] }),
  manager: one(users, { fields: [projects.managerId], references: [users.id] }),
  stages: many(stages),
  updates: many(siteUpdates),
  photos: many(photos),
  boqItems: many(boqItems),
  quotes: many(quotes),
  milestones: many(milestones),
  orders: many(orders),
  visits: many(visits),
  designs: many(designs),
  expenses: many(siteExpenses),
  workOrders: many(workOrders),
  snags: many(snags),
  warranties: many(warranties),
}));
export const stagesRelations = relations(stages, ({ one }) => ({ project: one(projects, { fields: [stages.projectId], references: [projects.id] }) }));
export const siteUpdatesRelations = relations(siteUpdates, ({ one, many }) => ({
  project: one(projects, { fields: [siteUpdates.projectId], references: [projects.id] }),
  stage: one(stages, { fields: [siteUpdates.stageId], references: [stages.id] }),
  author: one(users, { fields: [siteUpdates.authorId], references: [users.id] }),
  photos: many(photos),
}));
export const photosRelations = relations(photos, ({ one }) => ({
  project: one(projects, { fields: [photos.projectId], references: [projects.id] }),
  update: one(siteUpdates, { fields: [photos.updateId], references: [siteUpdates.id] }),
}));
export const boqItemsRelations = relations(boqItems, ({ one, many }) => ({
  project: one(projects, { fields: [boqItems.projectId], references: [projects.id] }),
  orders: many(orders),
}));
export const quotesRelations = relations(quotes, ({ one }) => ({ project: one(projects, { fields: [quotes.projectId], references: [projects.id] }) }));
export const milestonesRelations = relations(milestones, ({ one }) => ({
  project: one(projects, { fields: [milestones.projectId], references: [projects.id] }),
  dueStage: one(stages, { fields: [milestones.dueStageId], references: [stages.id] }),
}));
export const ordersRelations = relations(orders, ({ one }) => ({
  project: one(projects, { fields: [orders.projectId], references: [projects.id] }),
  vendorRef: one(vendors, { fields: [orders.vendorId], references: [vendors.id] }),
  boqItem: one(boqItems, { fields: [orders.boqItemId], references: [boqItems.id] }),
}));
export const vendorsRelations = relations(vendors, ({ many }) => ({ orders: many(orders) }));
export const visitsRelations = relations(visits, ({ one }) => ({ project: one(projects, { fields: [visits.projectId], references: [projects.id] }) }));
export const designsRelations = relations(designs, ({ one }) => ({
  project: one(projects, { fields: [designs.projectId], references: [projects.id] }),
  uploadedBy: one(users, { fields: [designs.uploadedById], references: [users.id] }),
}));
export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  client: one(clients, { fields: [conversations.clientId], references: [clients.id] }),
  lead: one(leads, { fields: [conversations.leadId], references: [leads.id] }),
  activeProject: one(projects, { fields: [conversations.activeProjectId], references: [projects.id] }),
  messages: many(waMessages),
}));
export const waMessagesRelations = relations(waMessages, ({ one }) => ({
  conversation: one(conversations, { fields: [waMessages.conversationId], references: [conversations.id] }),
  author: one(users, { fields: [waMessages.authorId], references: [users.id] }),
}));
export const siteExpensesRelations = relations(siteExpenses, ({ one }) => ({
  project: one(projects, { fields: [siteExpenses.projectId], references: [projects.id] }),
  stage: one(stages, { fields: [siteExpenses.stageId], references: [stages.id] }),
  submittedBy: one(users, { fields: [siteExpenses.submittedById], references: [users.id] }),
  reviewedBy: one(users, { fields: [siteExpenses.reviewedById], references: [users.id] }),
}));
export const contractorsRelations = relations(contractors, ({ one, many }) => ({
  office: one(offices, { fields: [contractors.officeId], references: [offices.id] }),
  workOrders: many(workOrders),
  payments: many(contractorPayments),
}));
export const contractorPaymentsRelations = relations(contractorPayments, ({ one }) => ({
  contractor: one(contractors, { fields: [contractorPayments.contractorId], references: [contractors.id] }),
  project: one(projects, { fields: [contractorPayments.projectId], references: [projects.id] }),
  workOrder: one(workOrders, { fields: [contractorPayments.workOrderId], references: [workOrders.id] }),
  bill: one(contractorBills, { fields: [contractorPayments.billId], references: [contractorBills.id] }),
  paidBy: one(users, { fields: [contractorPayments.paidById], references: [users.id] }),
}));
export const workOrdersRelations = relations(workOrders, ({ one, many }) => ({
  project: one(projects, { fields: [workOrders.projectId], references: [projects.id] }),
  contractor: one(contractors, { fields: [workOrders.contractorId], references: [contractors.id] }),
  stage: one(stages, { fields: [workOrders.stageId], references: [stages.id] }),
  bills: many(contractorBills),
  payments: many(contractorPayments),
}));
export const contractorBillsRelations = relations(contractorBills, ({ one }) => ({
  workOrder: one(workOrders, { fields: [contractorBills.workOrderId], references: [workOrders.id] }),
  submittedBy: one(users, { fields: [contractorBills.submittedById], references: [users.id] }),
}));
export const snagsRelations = relations(snags, ({ one }) => ({
  project: one(projects, { fields: [snags.projectId], references: [projects.id] }),
  contractor: one(contractors, { fields: [snags.contractorId], references: [contractors.id] }),
  createdBy: one(users, { fields: [snags.createdById], references: [users.id] }),
}));
export const devicesRelations = relations(devices, ({ one }) => ({ user: one(users, { fields: [devices.userId], references: [users.id] }) }));
export const warrantiesRelations = relations(warranties, ({ one }) => ({ project: one(projects, { fields: [warranties.projectId], references: [projects.id] }) }));

/**
 * A recorded client meeting or site walk (smart glasses, phone): transcribed, read by AI for the client's
 * likes and dislikes, and matched to a lead or project.
 */
export const meetings = pgTable("meetings", {
  id: id(),
  /** Who recorded it (from the uploader, or the Drive sub-folder it synced into). */
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  /** upload | share | drive */
  source: text("source").notNull().default("upload"),
  driveFileId: text("drive_file_id").unique(),
  /** Stored file (/files/… or a Blob URL); null for Drive files, which stay in Drive. */
  mediaUrl: text("media_url"),
  mediaType: text("media_type").notNull().default("video/mp4"),
  fileName: text("file_name"),
  sizeBytes: integer("size_bytes"),
  durationSec: integer("duration_sec"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
  projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
  /** time | name | manual | none */
  matchMethod: text("match_method"),
  matchNote: text("match_note"),
  /** queued | transcribing | thinking | needs_client | done | failed */
  status: text("status").notNull().default("queued"),
  error: text("error"),
  transcript: jsonb("transcript").$type<{ text: string; segments: { speaker: string; start: number; end: number; text: string }[] }>(),
  insights: jsonb("insights").$type<Record<string, unknown>>(),
  /** Still pictures: frames taken from the video, and glasses photos from the same visit. */
  photos: jsonb("photos").$type<string[]>(),
  /** Taste from this meeting has been added to the lead / project profile. */
  appliedTo: text("applied_to"),
  createdAt: created(),
});
export const meetingsRelations = relations(meetings, ({ one }) => ({
  user: one(users, { fields: [meetings.userId], references: [users.id] }),
  lead: one(leads, { fields: [meetings.leadId], references: [leads.id] }),
  project: one(projects, { fields: [meetings.projectId], references: [projects.id] }),
}));

/** Zuki's daily check-ins with the team: one row per person per time slot (or per "Call now"). */
export const checkins = pgTable(
  "checkins",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The person's local date (2026-12-30) and slot ("10:00", or "now-…" when started by hand). */
    day: text("day").notNull(),
    slot: text("slot").notNull(),
    /** placing | calling | waiting (for permission) | done | missed | declined | failed | messaged */
    status: text("status").notNull().default("placing"),
    /** Plain-words reason shown on the Daily calls page. */
    note: text("note"),
    agenda: jsonb("agenda").$type<CheckinAgenda>().notNull(),
    conversationId: text("conversation_id").unique(),
    /** The conversation in progress (same shape as WhatsApp and the desk device). */
    state: jsonb("state").notNull().default({}),
    awaitingConfirm: boolean("awaiting_confirm").notNull().default(false),
    /** How many times the caller passed something to the CRM. */
    turns: integer("turns").notNull().default(0),
    /** What was saved in the CRM, one line each. */
    saved: jsonb("saved").$type<string[]>().notNull().default([]),
    /** Heard but not confirmed: waiting for a YES on WhatsApp. */
    unconfirmed: jsonb("unconfirmed").$type<string[]>().notNull().default([]),
    transcript: jsonb("transcript").$type<{ who: "zuki" | "person"; text: string }[]>(),
    summary: text("summary"),
    durationSec: integer("duration_sec"),
    messagedAt: timestamp("messaged_at", { withTimezone: true }),
    /** The desk device asks too, at most a few times per slot. */
    deviceAsks: integer("device_asks").notNull().default(0),
    deviceAskedAt: timestamp("device_asked_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [uniqueIndex("checkins_user_day_slot").on(t.userId, t.day, t.slot)],
);
export const checkinsRelations = relations(checkins, ({ one }) => ({ user: one(users, { fields: [checkins.userId], references: [users.id] }) }));
