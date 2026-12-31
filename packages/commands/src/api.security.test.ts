// Security review S18 (docs/reviews/2026-10-30-security-review.md), restored by #658.
// Security review S19 (docs/reviews/2026-10-30-security-review.md), restored by #658.
import { createHistoryManager } from "@webforge/history";
import type { SiteDoc } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it, vi } from "vitest";
import { createCommandApi } from "./api.js";
import { madeUpRecord } from "./made-up.js";
import type { CommandHost } from "./types.js";

describe("security review ai-1: AI apps repointing money and data destinations", () => {
  function site(): SiteDoc {
    return testSite(
      [
        {
          type: "Section",
          props: {
            id: "section",
            content: [
              {
                type: "BuyButton",
                props: {
                  id: "buy",
                  label: "Buy",
                  price: "£5",
                  link: "https://pay.rosas.example/x",
                  alignment: "left",
                },
              },
            ],
          },
        },
        {
          type: "Newsletter",
          props: { id: "nl", title: "News", action: "https://list.rosas.example/s" },
        },
      ],
      {
        layout: {
          header: [{ type: "Header", props: { id: "header", siteName: "Rosa's Bakery" } }],
          footer: [{ type: "Footer", props: { id: "footer", text: "Thanks" } }],
        },
      },
    );
  }

  it.each([
    ["buy", { link: "https://evil.example/pay" }],
    ["nl", { action: "https://evil.example/collect" }],
  ])(
    "asks the person or refuses before %s is repointed off-site in Content mode",
    async (nodeId, values) => {
      const history = createHistoryManager<SiteDoc>({ initial: site() });
      const confirm = vi.fn<CommandHost["confirm"]>(async () => false);
      const host = {
        history,
        run: vi.fn<CommandHost["run"]>((label, recipe) => history.run(label, recipe)),
        editing: () => false,
        mode: () => "content" as const,
        published: () => false,
        catalogue: () => CATALOGUE,
        confirm,
        sendHeldText: async () => undefined,
        checkComponent: vi.fn<CommandHost["checkComponent"]>(async () => ({ status: "failed" })),
        madeUp: madeUpRecord(),
      };
      const api = createCommandApi(host);
      const location = { kind: "page" as const, pageId: history.document.getState().homePageId };
      const result = await api.run("updateFields", { location, nodeId, values }, { app: "Claude" });
      // Secure behaviour: either refused outright, or the person was asked (and here said no).
      expect(result.status === "done" && confirm.mock.calls.length === 0).toBe(false);
    },
  );
});

describe("security review ai-2: AI apps and Custom Code", () => {
  function site(): SiteDoc {
    return testSite(
      [
        {
          type: "Section",
          props: {
            id: "sec",
            content: [
              { type: "CustomCode", props: { id: "cc", code: "<script>consent()</script>" } },
            ],
          },
        },
        { type: "Section", props: { id: "sec2", content: [] } },
      ],
      {
        layout: {
          header: [{ type: "Header", props: { id: "header", siteName: "Rosa's Bakery" } }],
          footer: [{ type: "Footer", props: { id: "footer", text: "Thanks" } }],
        },
      },
    );
  }

  function setup() {
    const history = createHistoryManager<SiteDoc>({ initial: site() });
    const host: CommandHost = {
      history,
      run: vi.fn<CommandHost["run"]>((label, recipe) => history.run(label, recipe)),
      editing: () => false,
      mode: () => "design" as const,
      published: () => false,
      catalogue: () => CATALOGUE,
      confirm: vi.fn<CommandHost["confirm"]>(async () => true),
    } as unknown as CommandHost;
    const home = { kind: "page" as const, pageId: history.document.getState().homePageId };
    return { history, api: createCommandApi(host), home };
  }

  it("refuses to remove a Custom Code element", async () => {
    const { history, api, home } = setup();
    const before = history.document.getState();
    const result = await api.run("removeNode", { location: home, nodeId: "cc" }, { app: "X" });
    expect(result.status).toBe("refused");
    expect(history.document.getState()).toBe(before);
  });

  it("refuses to move a Custom Code element to another section", async () => {
    const { history, api, home } = setup();
    const before = history.document.getState();
    const result = await api.run(
      "moveNode",
      { location: home, nodeId: "cc", parentId: "sec2", slot: "content", index: 0 },
      { app: "X" },
    );
    expect(result.status).toBe("refused");
    expect(history.document.getState()).toBe(before);
  });

  it("refuses to remove a Section that holds Custom Code", async () => {
    const { history, api, home } = setup();
    const before = history.document.getState();
    const result = await api.run("removeNode", { location: home, nodeId: "sec" }, { app: "X" });
    expect(result.status).toBe("refused");
    expect(history.document.getState()).toBe(before);
  });
});
