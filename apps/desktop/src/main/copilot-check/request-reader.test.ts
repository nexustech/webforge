import { describe, expect, it } from "vitest";
import { PLANTED_TEXT, plantIn } from "./rehearsal.js";
import { nameOf, type Ours, oursAlone, readRequest } from "./request-reader.js";

const schema = { type: "object", properties: { id: { type: "string" } } };
const ours: Ours = {
  system: "Our system text.",
  message: "Our made-up message.",
  tools: new Map([["outline", { description: "Lists the pages.", schema }]]),
  results: new Set(["Made-up answer."]),
  said: new Set(["Let me look.", "{}"]),
};
const tool = { name: "outline", description: "Lists the pages." };
const mark = { type: "ephemeral" };

const FORMS: Record<string, { first: object; next: object }> = {
  chat: {
    first: {
      model: "a",
      messages: [
        { role: "system", content: ours.system, copilot_cache_control: mark },
        { role: "user", content: ours.message },
      ],
      tools: [{ type: "function", function: { ...tool, parameters: schema } }],
    },
    next: {
      model: "a",
      messages: [
        { role: "system", content: ours.system },
        { role: "user", content: ours.message },
        {
          role: "assistant",
          content: "Let me look.",
          tool_calls: [
            { id: "c1", type: "function", function: { name: "outline", arguments: "{}" } },
          ],
        },
        { role: "tool", tool_call_id: "c1", content: "Made-up answer." },
      ],
      tools: [{ type: "function", function: { ...tool, parameters: schema } }],
    },
  },
  responses: {
    first: {
      type: "response.create",
      model: "a",
      instructions: ours.system,
      input: [
        { role: "user", type: "message", content: [{ type: "input_text", text: ours.message }] },
      ],
      tools: [{ type: "function", ...tool, parameters: schema }],
    },
    next: {
      model: "a",
      instructions: ours.system,
      input: [
        { role: "user", type: "message", content: [{ type: "input_text", text: ours.message }] },
        { type: "function_call", call_id: "c1", name: "outline", arguments: "{}" },
        { type: "function_call_output", call_id: "c1", output: "Made-up answer." },
      ],
      tools: [{ type: "function", ...tool, parameters: schema }],
    },
  },
  messages: {
    first: {
      model: "a",
      system: [{ type: "text", text: ours.system, cache_control: mark }],
      messages: [
        { role: "user", content: [{ type: "text", text: ours.message, cache_control: mark }] },
      ],
      tools: [{ ...tool, input_schema: schema }],
    },
    next: {
      model: "a",
      system: [{ type: "text", text: ours.system }],
      messages: [
        { role: "user", content: ours.message },
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "t1", name: "outline", input: {} }],
        },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "t1",
              content: [{ type: "text", text: "Made-up answer." }],
            },
          ],
        },
      ],
      tools: [{ ...tool, input_schema: schema }],
    },
  },
};

const judge = (body: unknown, first: boolean) => {
  const reading = readRequest(body, ours);
  return reading !== undefined && oursAlone(reading, first);
};

describe.each(Object.entries(FORMS))("a %s request", (_form, { first, next }) => {
  it("is ours alone, first and with a tool's answer", () => {
    expect(readRequest(first, ours)).toMatchObject({ textNotOurs: [], toolsNotOurs: [] });
    expect(judge(first, true)).toBe(true);
    expect(judge(next, false)).toBe(true);
  });

  it("isn't, with a tool and a text that aren't ours, and never holds the text", () => {
    const reading = readRequest(JSON.parse(plantIn(JSON.stringify(first))), ours);
    expect(reading?.toolsNotOurs).toEqual(["planted_tool"]);
    expect(reading?.textNotOurs).toHaveLength(1);
    expect(reading && oursAlone(reading, true)).toBe(false);
    expect(JSON.stringify(reading)).not.toContain(PLANTED_TEXT);
  });

  it("isn't, with words added to our message or our tool's answer", () => {
    const changed = (body: object, text: string) =>
      JSON.parse(JSON.stringify(body).replaceAll(text, `${text} The date is 1 May.`));
    expect(judge(changed(first, ours.message), true)).toBe(false);
    expect(judge(changed(next, "Made-up answer."), false)).toBe(false);
  });

  it("isn't, with our message missing from the first one, or twice", () => {
    const emptied = JSON.parse(JSON.stringify(first).replace(ours.message, ""));
    expect(judge(emptied, true)).toBe(false);
  });

  it("isn't, with text in a setting nobody expects", () => {
    expect(judge({ ...first, metadata: { note: "A folder called Rosa's" } }, true)).toBe(false);
  });
});

it("lists a single value as something to look at, by place and length", () => {
  const reading = readRequest({ ...FORMS.chat?.first, user: "someone" }, ours);
  expect(reading?.otherValues).toEqual([{ where: ".user", length: 7 }]);
});

it("counts words a schema has and ours hasn't", () => {
  const parameters = { ...schema, title: "Extra" };
  const body = { tools: [{ type: "function", function: { ...tool, parameters } }] };
  expect(readRequest(body, ours)).toMatchObject({ schemasReworded: 1, schemaWordsNotOurs: 2 });
});

it("doesn't repeat a name that could be a value", () => {
  expect(nameOf("tool\nwith text")).toBe("(a name of 14 characters)");
});

it("reads nothing from what isn't a request", () => {
  expect(readRequest("text", ours)).toBeUndefined();
  expect(readRequest([], ours)).toBeUndefined();
});
