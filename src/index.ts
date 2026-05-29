import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectCreateRequest, type SubjectListParams, type SubjectPatch, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-trello";
const VERSION = "0.1.0";
const SUBJECT_KIND = "trello.card";
const CARD_FIELDS = ["id", "name", "desc", "closed", "dateLastActivity", "due", "idList", "shortUrl", "url", "idLabels", "idMembers", "labels"].join(",");

interface Config {
  key: string;
  token: string;
  boardId: string;
  defaultListId: string;
  baseUrl: string;
  statusLists: Partial<Record<SubjectStatus, string>>;
}

interface TrelloLabel {
  id?: string;
  name?: string;
  color?: string;
}

interface TrelloCard {
  id: string;
  name?: string;
  desc?: string;
  closed?: boolean;
  dateLastActivity?: string;
  due?: string | null;
  idList?: string;
  shortUrl?: string;
  url?: string;
  idLabels?: string[];
  idMembers?: string[];
  labels?: TrelloLabel[];
}

function readConfig(): Config {
  const key = process.env.TRELLO_KEY;
  const token = process.env.TRELLO_TOKEN;
  const boardId = process.env.TRELLO_BOARD_ID;
  const defaultListId = process.env.TRELLO_LIST_ID;
  if (!key) throw new Error("TRELLO_KEY is required");
  if (!token) throw new Error("TRELLO_TOKEN is required");
  if (!boardId) throw new Error("TRELLO_BOARD_ID is required");
  if (!defaultListId) throw new Error("TRELLO_LIST_ID is required");
  return {
    key,
    token,
    boardId,
    defaultListId,
    baseUrl: (process.env.TRELLO_BASE_URL ?? "https://api.trello.com/1").replace(/\/+$/, ""),
    statusLists: {
      ready: process.env.TRELLO_READY_LIST_ID ?? defaultListId,
      "in-progress": process.env.TRELLO_IN_PROGRESS_LIST_ID,
      blocked: process.env.TRELLO_BLOCKED_LIST_ID,
      done: process.env.TRELLO_DONE_LIST_ID,
      cancelled: process.env.TRELLO_CANCELLED_LIST_ID,
    },
  };
}

function cardId(id: string): string {
  return `${SUBJECT_KIND}:${id}`;
}

function parseCardId(id: string): string {
  if (id.startsWith(`${SUBJECT_KIND}:`)) return id.slice(`${SUBJECT_KIND}:`.length);
  if (/^[a-f0-9]{24}$/i.test(id) || /^[A-Za-z0-9]{8}$/.test(id)) return id;
  throw new Error(`expected id '${SUBJECT_KIND}:<card-id-or-shortlink>', got '${id}'`);
}

function statusFromCard(card: TrelloCard, config: Pick<Config, "statusLists"> = { statusLists: {} }): SubjectStatus {
  if (card.closed) return "done";
  for (const status of ["cancelled", "done", "blocked", "in-progress", "ready"] as SubjectStatus[]) {
    if (config.statusLists[status] && card.idList === config.statusLists[status]) return status;
  }
  return "ready";
}

function labelNames(card: TrelloCard): string[] {
  return (card.labels ?? []).map((label) => label.name || label.color || label.id).filter((label): label is string => Boolean(label));
}

function labelKeys(card: TrelloCard): Set<string> {
  const keys = new Set<string>(card.idLabels ?? []);
  for (const label of card.labels ?? []) {
    if (label.id) keys.add(label.id);
    if (label.name) keys.add(label.name);
    if (label.color) keys.add(label.color);
  }
  return keys;
}

function nativeStatus(card: TrelloCard, config: Pick<Config, "statusLists"> = { statusLists: {} }): string {
  const status = statusFromCard(card, config);
  return card.closed ? "closed" : `${status}:${card.idList ?? "unknown-list"}`;
}

function subjectFromCard(card: TrelloCard, config: Pick<Config, "statusLists"> = { statusLists: {} }): Subject {
  return {
    id: cardId(card.id),
    kind: SUBJECT_KIND,
    title: card.name ?? card.id,
    description: card.desc || undefined,
    status: statusFromCard(card, config),
    created_at: card.dateLastActivity ?? new Date().toISOString(),
    updated_at: card.dateLastActivity ?? new Date().toISOString(),
    labels: labelNames(card),
    url: card.url ?? card.shortUrl,
    native_status: nativeStatus(card, config),
    custom: {
      trello_id: card.id,
      short_url: card.shortUrl,
      id_list: card.idList,
      id_labels: card.idLabels,
      id_members: card.idMembers,
      due: card.due,
      closed: card.closed,
    },
  };
}

function matchesFilters(card: TrelloCard, params: SubjectListParams, config: Pick<Config, "statusLists">): boolean {
  if (params.status && params.status.length > 0 && !params.status.includes(statusFromCard(card, config))) return false;
  const labels = labelKeys(card);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.assignee && params.assignee.length > 0) {
    const members = new Set(card.idMembers ?? []);
    if (!params.assignee.some((member) => members.has(member))) return false;
  }
  if (params.updated_since && card.dateLastActivity && new Date(card.dateLastActivity) < new Date(params.updated_since)) return false;
  return true;
}

function listForStatus(config: Config, status: SubjectStatus | undefined): string | undefined {
  return status ? config.statusLists[status] : undefined;
}

function createParams(config: Config, params: SubjectCreateRequest): URLSearchParams {
  const query = new URLSearchParams();
  query.set("idList", listForStatus(config, params.status) ?? config.defaultListId);
  query.set("name", params.title);
  if (params.description) query.set("desc", params.description);
  if (params.assignee) query.set("idMembers", params.assignee);
  if (params.labels && params.labels.length > 0) query.set("idLabels", params.labels.join(","));
  if (params.custom && typeof params.custom.due === "string") query.set("due", params.custom.due);
  return query;
}

function updateParams(config: Config, patch: SubjectPatch): URLSearchParams {
  const query = new URLSearchParams();
  if (patch.status) {
    const listId = listForStatus(config, patch.status);
    if (listId) query.set("idList", listId);
    else if (patch.status === "done" || patch.status === "cancelled") query.set("closed", "true");
    else query.set("closed", "false");
  }
  if (patch.assignee) query.set("idMembers", patch.assignee);
  if (patch.custom && typeof patch.custom.name === "string") query.set("name", patch.custom.name);
  if (patch.custom && typeof patch.custom.description === "string") query.set("desc", patch.custom.description);
  if (patch.custom && typeof patch.custom.due === "string") query.set("due", patch.custom.due);
  return query;
}

class TrelloClient {
  constructor(private readonly config: Config) {}

  auth(path: string, params?: URLSearchParams): string {
    const query = params ? new URLSearchParams(params) : new URLSearchParams();
    query.set("key", this.config.key);
    query.set("token", this.config.token);
    return `${path}${path.includes("?") ? "&" : "?"}${query}`;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    const response = await fetch(`${this.config.baseUrl}${path}`, { ...init, headers });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Trello API ${response.status} ${response.statusText}: ${body.slice(0, 500)}`);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  async list(params: SubjectListParams): Promise<TrelloCard[]> {
    const query = new URLSearchParams({
      fields: CARD_FIELDS,
      limit: String(Math.max(1, Math.min(params.limit ?? 50, 1000))),
    });
    if (params.cursor) query.set("before", params.cursor);
    return this.request<TrelloCard[]>(this.auth(`/boards/${encodeURIComponent(this.config.boardId)}/cards/open`, query));
  }

  async get(id: string): Promise<TrelloCard> {
    const query = new URLSearchParams({ fields: CARD_FIELDS });
    return this.request<TrelloCard>(this.auth(`/cards/${encodeURIComponent(id)}`, query));
  }

  async create(params: SubjectCreateRequest): Promise<TrelloCard> {
    return this.request<TrelloCard>(this.auth("/cards", createParams(this.config, params)), { method: "POST" });
  }

  async update(id: string, patch: SubjectPatch): Promise<TrelloCard> {
    const query = updateParams(this.config, patch);
    if (query.size > 0) await this.request(this.auth(`/cards/${encodeURIComponent(id)}`, query), { method: "PUT" });
    if (patch.assignee === null) await this.clearMembers(id);
    for (const label of patch.labels_add ?? []) await this.addLabel(id, label);
    for (const label of patch.labels_remove ?? []) await this.removeLabel(id, label);
    if (patch.comment) await this.comment(id, patch.comment);
    return this.get(id);
  }

  async addLabel(id: string, label: string): Promise<void> {
    await this.request(this.auth(`/cards/${encodeURIComponent(id)}/idLabels`, new URLSearchParams({ value: label })), { method: "POST" });
  }

  async removeLabel(id: string, label: string): Promise<void> {
    await this.request(this.auth(`/cards/${encodeURIComponent(id)}/idLabels/${encodeURIComponent(label)}`), { method: "DELETE" });
  }

  async clearMembers(id: string): Promise<void> {
    const card = await this.get(id);
    for (const member of card.idMembers ?? []) {
      await this.request(this.auth(`/cards/${encodeURIComponent(id)}/idMembers/${encodeURIComponent(member)}`), { method: "DELETE" });
    }
  }

  async comment(id: string, text: string): Promise<void> {
    await this.request(this.auth(`/cards/${encodeURIComponent(id)}/actions/comments`, new URLSearchParams({ text })), { method: "POST" });
  }
}

function buildBackend(): SubjectBackend {
  let cached: { config: Config; client: TrelloClient } | null = null;
  const runtime = (): { config: Config; client: TrelloClient } => {
    cached ??= (() => {
      const config = readConfig();
      return { config, client: new TrelloClient(config) };
    })();
    return cached;
  };
  return {
    async list(params) {
      const { config, client } = runtime();
      const cards = await client.list(params);
      return {
        subjects: cards.filter((card) => matchesFilters(card, params, config)).map((card) => subjectFromCard(card, config)),
        next_cursor: cards.length > 0 ? cards[cards.length - 1]?.id ?? null : null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { config, client } = runtime();
      return subjectFromCard(await client.get(parseCardId(params.id)), config);
    },
    async create(params) {
      const { config, client } = runtime();
      return subjectFromCard(await client.create(params), config);
    },
    async update(params) {
      const { config, client } = runtime();
      return subjectFromCard(await client.update(parseCardId(params.id), params.patch), config);
    },
    async status(params) {
      const { config, client } = runtime();
      return subjectFromCard(await client.update(parseCardId(params.id), { status: params.status }), config);
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: true,
        supports_pagination: true,
        native_status_values: ["ready:<list>", "in-progress:<list>", "blocked:<list>", "done:<list>", "cancelled:<list>", "closed"],
        status_dispatch_hints: [
          { native_status: "ready:<list>", status: "ready" },
          { native_status: "in-progress:<list>", status: "in-progress" },
          { native_status: "done:<list>", status: "done" },
        ],
        custom_fields: ["trello_id", "short_url", "id_list", "id_labels", "id_members", "due", "closed"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.request(client.auth("/members/me"));
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export { TrelloClient, createParams, labelNames, matchesFilters, parseCardId, statusFromCard, subjectFromCard, updateParams };

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Trello cards subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "TRELLO_KEY", description: "Trello API key.", required: true },
    { name: "TRELLO_TOKEN", description: "Trello API token.", required: true, sensitive: true },
    { name: "TRELLO_BOARD_ID", description: "Default Trello board id.", required: true },
    { name: "TRELLO_LIST_ID", description: "Default Trello list id for created cards.", required: true },
    { name: "TRELLO_BASE_URL", description: "Trello API base URL. Defaults to https://api.trello.com/1.", required: false },
    { name: "TRELLO_READY_LIST_ID", description: "List id mapped to Animus ready status.", required: false },
    { name: "TRELLO_IN_PROGRESS_LIST_ID", description: "List id mapped to Animus in-progress status.", required: false },
    { name: "TRELLO_BLOCKED_LIST_ID", description: "List id mapped to Animus blocked status.", required: false },
    { name: "TRELLO_DONE_LIST_ID", description: "List id mapped to Animus done status.", required: false },
    { name: "TRELLO_CANCELLED_LIST_ID", description: "List id mapped to Animus cancelled status.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
