// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { toast } from "@webforge/editor-ui";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { IpcEntry } from "../../../shared/ipc-api.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { createCommandRegistry } from "../../shell/commands.js";
import { button, type CallEntry, judge, type } from "./call-judge.test-helper.js";

// The judge itself (#3100), on a small form that saves a note: right as it stands, and with one
// thing wrong at a time, which the judge must find and say, and nothing else.

/** What's wrong with the form, or that it says nothing of a save that did nothing. */
type Wrong =
  | "says nothing"
  | "stays off"
  | "is stuck working"
  | "loses the note"
  | "changes the site"
  | "takes any answer as saved"
  | "ignores an empty answer"
  | "saves twice"
  | "shows nothing while it saves"
  | "has no Cancel"
  | "empties the field late"
  | "never saves";

/** How main answers a save, in each shape a contract gives it (#3138). */
type Answer = { readonly status: string } | { readonly ok: boolean } | boolean | string | null;

type Api = { save: (note: string) => Promise<Answer> };

/** Whether `answer` says the note is saved. */
const isSaved = (answer: Answer) => {
  if (typeof answer !== "object" || answer === null) return answer === true || answer === "saved";
  return "ok" in answer ? answer.ok : answer.status === "saved";
};

function NoteForm({ api, wrong, site }: { api: Api; wrong?: Wrong; site: { name: string } }) {
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const saving = state === "saving";
  const failed = () => {
    if (wrong === "is stuck working") return;
    if (wrong === "changes the site") site.name = "Changed";
    if (wrong === "loses the note") setNote("");
    setState(wrong === "says nothing" ? "idle" : "failed");
  };
  const save = async () => {
    if ((saving && wrong !== "saves twice") || wrong === "never saves") return;
    setState("saving");
    try {
      const sent = note;
      const answer = await api.save(sent);
      if (answer === null && wrong === "ignores an empty answer") return setState("idle");
      if (!isSaved(answer) && wrong !== "takes any answer as saved") return failed();
      site.name = "Saved";
      setNote((now) => (now === sent || wrong === "empties the field late" ? "" : now));
      setState("saved");
    } catch {
      failed();
    }
  };
  return (
    <div>
      <label>
        Note
        <input value={note} onChange={(event) => setNote(event.currentTarget.value)} />
      </label>
      <button
        type="button"
        disabled={
          (saving && wrong !== "saves twice" && wrong !== "shows nothing while it saves") ||
          (state === "failed" && wrong === "stays off")
        }
        onClick={() => void save()}
      >
        Save
      </button>
      {saving && wrong !== "has no Cancel" ? <button type="button">Cancel</button> : null}
      {saving && wrong !== "shows nothing while it saves" ? <p role="status">Saving…</p> : null}
      {state === "saved" ? <p role="status">Saved.</p> : null}
      {state === "failed" ? <p role="alert">Not saved. Try again.</p> : null}
    </div>
  );
}

/** A save that says how it came out; `full` is a failure of its own. */
const SAVES: IpcEntry = {
  channel: "notes:save",
  request: z.tuple([z.string()]),
  response: z.strictObject({ status: z.enum(["saved", "full"]) }),
};

/** A save that answers nothing, so can't say that it did nothing. */
const SAVES_QUIETLY: IpcEntry = { ...SAVES, response: z.null() };

const formWith = (
  wrong?: Wrong,
  more: Partial<CallEntry> = {},
  saved: Answer = { status: "saved" },
): CallEntry => ({
  name: "Save, in the note's form",
  draw: (give) => {
    const api: Api = { save: async () => saved };
    give(api);
    const site = { name: "Bakery" };
    render(<NoteForm api={api} site={site} {...(wrong === undefined ? {} : { wrong })} />);
    return { site: () => site };
  },
  before: () => type("Note", "Buy flour"),
  press: () => button("Save"),
  typedMeanwhile: { field: "Note", text: "Buy flour and eggs" },
  long: { stoppedBy: () => button("Cancel") },
  ...more,
});

const found = (wrong?: Wrong, contract = SAVES, more?: Partial<CallEntry>) =>
  judge(formWith(wrong, more), "save", contract);

describe("the judge of the calls check (#3100)", () => {
  it("finds nothing wrong with a form that says how each save came out", async () => {
    expect(await found()).toEqual([]);
    expect(await found(undefined, SAVES_QUIETLY)).toEqual([]);
  });

  it.each<[Wrong, readonly { readonly when: string; readonly what: string }[]]>([
    [
      "says nothing",
      [
        { when: "fails", what: "nothing is said" },
        { when: "answers full", what: "nothing is said" },
      ],
    ],
    [
      "stays off",
      [
        { when: "fails", what: "nothing to press to go on" },
        { when: "answers full", what: "nothing to press to go on" },
      ],
    ],
    [
      "is stuck working",
      [
        { when: "fails", what: "nothing is said" },
        { when: "fails", what: "nothing to press to go on" },
        { when: "answers full", what: "nothing is said" },
        { when: "answers full", what: "nothing to press to go on" },
      ],
    ],
    [
      "loses the note",
      [
        { when: "fails", what: "what was typed is gone: Note" },
        { when: "answers full", what: "what was typed is gone: Note" },
      ],
    ],
    [
      "changes the site",
      [
        { when: "fails", what: "the site changed" },
        { when: "answers full", what: "the site changed" },
      ],
    ],
    [
      "takes any answer as saved",
      [
        { when: "answers full", what: "nothing is said" },
        { when: "answers full", what: "what was typed is gone: Note" },
        { when: "answers full", what: "the site changed" },
      ],
    ],
    ["saves twice", [{ when: "pressed twice", what: "main is asked 2 times" }]],
    [
      "shows nothing while it saves",
      [{ when: "takes a second", what: "nothing shows that it's going" }],
    ],
    ["has no Cancel", [{ when: "takes ten seconds", what: "nothing stops it" }]],
    [
      "empties the field late",
      [{ when: "answers late", what: "what was typed meanwhile is gone: Note" }],
    ],
    ["never saves", [{ when: "goes well", what: "the call wasn't made" }]],
  ])("finds a form that %s, and says when", async (wrong, findings) => {
    expect(await found(wrong)).toEqual(findings);
  });

  it("finds a call that answers as if it worked and did nothing", async () => {
    expect(await found("ignores an empty answer", SAVES_QUIETLY)).toEqual([
      { when: "does nothing", what: "it looks as if the button is broken" },
    ]);
  });

  it.each<[string, Answer, z.ZodType, string]>([
    [
      "ok: false",
      { ok: true },
      z.discriminatedUnion("ok", [
        z.strictObject({ ok: z.literal(true) }),
        z.strictObject({ ok: z.literal(false), code: z.enum(["timeout", "network"]) }),
      ]),
      "answers not ok",
    ],
    ["no, to a yes or no", true, z.boolean(), "answers false"],
    ["another word", "saved", z.enum(["saved", "missing"]), "answers missing"],
  ])(
    "tries an answer of %s, which a form can take as saved (#3138)",
    async (_, saved, response, when) => {
      const contract: IpcEntry = { ...SAVES, response };
      const judged = (wrong?: Wrong) => judge(formWith(wrong, {}, saved), "save", contract);
      expect(await judged()).toEqual([]);
      expect(await judged("takes any answer as saved")).toEqual([
        { when, what: "nothing is said" },
        { when, what: "what was typed is gone: Note" },
        { when, what: "the site changed" },
      ]);
    },
  );

  it("tries each reason a row names, besides the first, and refuses one there isn't", async () => {
    const contract: IpcEntry = {
      ...SAVES,
      response: z.discriminatedUnion("status", [
        z.strictObject({ status: z.literal("saved") }),
        z.strictObject({ status: z.literal("failed"), reason: z.enum(["unknown", "disk-full"]) }),
      ]),
    };
    const reasons = ["disk-full"];
    expect(await found("says nothing", contract, { reasons })).toEqual([
      { when: "fails", what: "nothing is said" },
      { when: "answers failed", what: "nothing is said" },
      { when: "answers failed: disk-full", what: "nothing is said" },
    ]);
    await expect(found(undefined, contract, { reasons: ["no-such"] })).rejects.toThrow("no-such");
  });

  it("tries each answer a row gives, though its kind says nothing went wrong (#3144)", async () => {
    const response = z.discriminatedUnion("status", [
      z.strictObject({ status: z.literal("saved") }),
      z.strictObject({ status: z.literal("cancelled"), unsure: z.literal(true).optional() }),
    ]);
    const contract: IpcEntry = { ...SAVES, response };
    const answers = { "cancelled, unsure": { status: "cancelled", unsure: true } };
    expect(await found("says nothing", contract)).toEqual([
      { when: "fails", what: "nothing is said" },
    ]);
    expect(await found("says nothing", contract, { answers })).toEqual([
      { when: "fails", what: "nothing is said" },
      { when: "answers cancelled, unsure", what: "nothing is said" },
    ]);
    // One the contract doesn't allow is a fault in the row.
    await expect(
      found(undefined, contract, { answers: { gone: { status: "gone" } } }),
    ).rejects.toThrow();
  });

  it("refuses a contract whose failed answer it can't make, so none goes untried", async () => {
    const response = z.strictObject({
      status: z.enum(["saved", "failed"]),
      id: z.string().regex(/^note-\d{7}$/),
    });
    await expect(found(undefined, { ...SAVES, response })).rejects.toThrow("No answer can be made");
  });

  it("puts the fault in the method that makes the call, where that has another name", async () => {
    const through = {
      method: "save",
      gives: () => ({ status: "full" }),
      reads: (given: unknown) => given,
    };
    const internal = judge(formWith("says nothing", { through }), "savePaths", SAVES);
    expect(await internal).toEqual([
      { when: "fails", what: "nothing is said" },
      { when: "answers full", what: "nothing is said" },
    ]);
  });

  it("leaves out the finding that's excused, no other, and finds an excuse for nothing", async () => {
    const why = "Saving the same note again changes nothing";
    const excused = [{ when: "pressed twice", what: "main is asked 2 times", why }];
    expect(await found("saves twice", SAVES, { excused })).toEqual([]);
    expect(await found(undefined, SAVES, { excused })).toEqual([
      { when: "pressed twice", what: "it's excused, and isn't found: main is asked 2 times" },
    ]);
    // Another thing wrong at the same moment is still found.
    const quiet = [{ when: "answers full", what: "nothing is said", why }];
    expect(await found("takes any answer as saved", SAVES, { excused: quiet })).toEqual([
      { when: "answers full", what: "what was typed is gone: Note" },
      { when: "answers full", what: "the site changed" },
    ]);
  });

  it("finds a call whose only words are the command registry's own (#3162)", async () => {
    const contract: IpcEntry = {
      channel: "notes:save",
      request: z.tuple([]),
      response: z.boolean(),
    };
    const entry = (say: (run: Promise<void>) => Promise<void>): CallEntry => ({
      name: "a made-up command",
      draw: (give) => {
        const api = { save: async () => true };
        give(api);
        const registry = createCommandRegistry();
        registry.register({
          id: COMMAND_IDS.about,
          label: "Save",
          run: () =>
            say(
              api.save().then((saved) => {
                if (!saved) throw new Error("not saved");
              }),
            ),
        });
        render(
          <button type="button" onClick={() => registry.run(COMMAND_IDS.about)}>
            Save
          </button>,
        );
        return undefined;
      },
      press: () => button("Save"),
    });

    const unsaid = { what: "nothing is said" };
    expect(
      await judge(
        entry((run) => run),
        "save",
        contract,
      ),
    ).toMatchObject([
      { when: "fails", ...unsaid },
      { when: "answers false", ...unsaid },
      { when: "pressed twice" },
    ]);
    // With words of its own, only the second press is left.
    const own = (run: Promise<void>) => run.catch(() => void toast.error("The note wasn't saved."));
    expect(await judge(entry(own), "save", contract)).toMatchObject([{ when: "pressed twice" }]);
  });

  it("doesn't check how long a call takes unless its work can be long", async () => {
    const { long: _, ...quick } = formWith("has no Cancel");
    expect(await judge(quick, "save", SAVES)).toEqual([]);
  });
});
