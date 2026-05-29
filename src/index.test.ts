import { describe, expect, it } from "vitest";
import { createParams, labelNames, matchesFilters, parseCardId, statusFromCard, subjectFromCard, updateParams } from "./index.js";

const config = {
  statusLists: {
    ready: "list-ready",
    "in-progress": "list-doing",
    blocked: "list-blocked",
    done: "list-done",
    cancelled: "list-cancelled",
  },
};

const card = {
  id: "5abbe4b7ddc1b351ef961414",
  name: "Ship landing page",
  desc: "Build and publish the page.",
  closed: false,
  dateLastActivity: "2026-01-02T00:00:00.000Z",
  due: "2026-02-01T00:00:00.000Z",
  idList: "list-doing",
  shortUrl: "https://trello.com/c/abc12345",
  url: "https://trello.com/c/abc12345/1-ship-landing-page",
  idLabels: ["label-1"],
  idMembers: ["member-1"],
  labels: [{ id: "label-1", name: "marketing", color: "blue" }],
};

describe("Trello subject mapping", () => {
  it("parses canonical ids and raw ids", () => {
    expect(parseCardId("trello.card:5abbe4b7ddc1b351ef961414")).toBe("5abbe4b7ddc1b351ef961414");
    expect(parseCardId("abc12345")).toBe("abc12345");
  });

  it("maps list ids to status", () => {
    expect(statusFromCard(card, config)).toBe("in-progress");
    expect(statusFromCard({ ...card, idList: "list-done" }, config)).toBe("done");
    expect(statusFromCard({ ...card, closed: true }, config)).toBe("done");
  });

  it("extracts label names", () => {
    expect(labelNames(card)).toEqual(["marketing"]);
    expect(labelNames({ ...card, labels: [{ id: "label-2", color: "red" }] })).toEqual(["red"]);
  });

  it("applies filters locally", () => {
    expect(matchesFilters(card, { labels_all: ["marketing"], assignee: ["member-1"], status: ["in-progress"] }, config)).toBe(true);
    expect(matchesFilters(card, { labels_all: ["engineering"] }, config)).toBe(false);
    expect(matchesFilters(card, { updated_since: "2026-03-01T00:00:00.000Z" }, config)).toBe(false);
  });

  it("builds create and update query params", () => {
    const create = createParams(
      { key: "k", token: "t", boardId: "b", defaultListId: "list-ready", baseUrl: "https://api.trello.com/1", statusLists: config.statusLists },
      { kind: "trello.card", title: "New card", status: "done", labels: ["label-1"], custom: { due: "2026-02-01" } },
    );
    expect(create.get("idList")).toBe("list-done");
    expect(create.get("idLabels")).toBe("label-1");

    const update = updateParams(
      { key: "k", token: "t", boardId: "b", defaultListId: "list-ready", baseUrl: "https://api.trello.com/1", statusLists: config.statusLists },
      { status: "blocked", custom: { name: "Blocked card" } },
    );
    expect(update.get("idList")).toBe("list-blocked");
    expect(update.get("name")).toBe("Blocked card");
  });

  it("emits required Animus subject fields", () => {
    expect(subjectFromCard(card, config)).toMatchObject({
      id: "trello.card:5abbe4b7ddc1b351ef961414",
      kind: "trello.card",
      title: "Ship landing page",
      status: "in-progress",
      native_status: "in-progress:list-doing",
    });
  });
});
