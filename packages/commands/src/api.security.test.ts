// Security review S18 (docs/reviews/2026-10-30-security-review.md), restored by #658.
// Security review S19 (docs/reviews/2026-10-30-security-review.md), restored by #658.
import { createHistoryManager } from "@webforge/history";
import { type SiteDoc, shortHash } from "@webforge/model";
import { testComponent, testSite } from "@webforge/model/testing";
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
        codeWritten: () => undefined,
        linksLeft: () => undefined,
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
    const host: { -readonly [K in keyof CommandHost]: CommandHost[K] } = {
      history,
      run: vi.fn<CommandHost["run"]>((label, recipe) => history.run(label, recipe)),
      editing: () => false,
      mode: () => "design" as const,
      published: () => false,
      catalogue: () => CATALOGUE,
      confirm: vi.fn<CommandHost["confirm"]>(async () => true),
      sendHeldText: async () => undefined,
      checkComponent: async () => ({ status: "failed" }),
      madeUp: madeUpRecord(),
      codeWritten: () => undefined,
      linksLeft: () => undefined,
    };
    const home = { kind: "page" as const, pageId: history.document.getState().homePageId };
    return { history, host, api: createCommandApi(host), home };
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

  it("neither reads nor changes the owner's own code through a component's tools (S19, #2169)", async () => {
    const own = testComponent("card000000000000", { label: "Price card", place: "section" });
    const planted = {
      code: { js: "ownerJs()", head: "<!--ownerHead-->", bodyEnd: "<!--ownerEnd-->" },
      css: ".owner{}",
      addresses: ["https://owner.example/"],
    };
    const { history, host, api } = setup();
    history.run("The owner's own code", (site) => {
      Object.assign(site.code, planted.code);
      site.code.css = planted.css;
      site.settings.allowedExternalUrls = planted.addresses;
      site.components[own.id] = own;
    });
    const owners = () => {
      const { code, settings, pages } = history.document.getState();
      return structuredClone({ code, urls: settings.allowedExternalUrls, pages });
    };
    const before = owners();
    // Each is there first, or finding it unchanged would say nothing.
    const secrets = [
      "ownerJs()",
      "ownerHead",
      "ownerEnd",
      ".owner{}",
      "owner.example",
      "consent()",
    ];
    for (const secret of secrets) expect(JSON.stringify(before)).toContain(secret);

    const source = "export default function New() { return null; }";
    host.checkComponent = async () => ({
      status: "passed",
      draft: { source, contract: own.contract, descriptor: own.descriptor },
      warnings: [],
    });
    const app = { app: "Claude" };
    const codeVersion = shortHash(own.source);
    const answers = [
      api.query("componentCode", { type: own.type }),
      await api.run("changeComponent", { type: own.type, codeVersion, source }, app),
    ];
    expect(answers).toMatchObject([{ status: "done" }, { status: "done" }]);
    for (const type of ["CustomCode", "cc", "js", "head", "css"]) {
      const refused = [
        api.query("componentCode", { type }),
        await api.run("changeComponent", { type, codeVersion, source }, app),
      ];
      expect(refused).toMatchObject([{ status: "invalid" }, { status: "invalid" }]);
      answers.push(...refused);
    }
    for (const secret of secrets) expect(JSON.stringify(answers)).not.toContain(secret);
    expect(owners()).toEqual(before);
  });
});
