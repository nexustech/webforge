// THE CHECK (#2865): never merges. Reads a model request, and says whether it's ours alone. What it
// gives holds names, counts and yes or no: never a value that isn't ours, only where it was.

/** What we gave the runtime: anything else in a request isn't ours. */
export type Ours = {
  readonly system: string;
  readonly message: string;
  /** Each tool's description and schema, by name. */
  readonly tools: ReadonlyMap<string, { readonly description: string; readonly schema: unknown }>;
  /** What our tools have answered so far. */
  readonly results: ReadonlySet<string>;
  /** What the model has written so far, which goes back with the next request. */
  readonly said: ReadonlySet<string>;
};

export type Place = { readonly where: string; readonly length: number };
export type Reading = {
  readonly parts: readonly string[];
  /** How many system texts there are, and how many are exactly ours. */
  readonly system: { readonly all: number; readonly ours: number };
  readonly message: { readonly all: number; readonly ours: number };
  readonly roles: Readonly<Record<string, number>>;
  readonly tools: number;
  readonly toolsNotOurs: readonly string[];
  readonly toolsMissing: number;
  readonly descriptionsChanged: number;
  /** Tools whose schema has words that aren't in ours, and how many words in all. */
  readonly schemasReworded: number;
  readonly schemaWordsNotOurs: number;
  /** Text that isn't ours. */
  readonly textNotOurs: readonly Place[];
  /** Single values that aren't ours: ids and settings. Listed for a person to judge. */
  readonly otherValues: readonly Place[];
  /** Text in the model's own turns that we didn't see it write: listed, and not judged. */
  readonly modelText: readonly Place[];
};

/** A name as the record may hold it: anything else could be a value. */
export const nameOf = (name: string): string =>
  /^[\w.$:/ ()-]{1,60}$/.test(name) ? name : `(a name of ${name.length} characters)`;

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
const isObject = (value: Json | undefined): value is { readonly [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: Json | undefined): readonly Json[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];

/** Settings every form has, whose values are the API's own words. */
const SETTINGS = new Set(["model", "type", "role", "effort", "tool_choice", "summary", "display"]);
/** Settings of the whole request, by place: only a value listed here is taken as known. */
const KNOWN = new Set(["response.create", "reasoning.encrypted_content", "ephemeral", "auto"]);
/** Items that are the model's own, going back to it. */
const MODELS_OWN = new Set([
  "function_call",
  "reasoning",
  "tool_use",
  "thinking",
  "redacted_thinking",
]);
const RESULTS = new Set(["function_call_output", "tool_result"]);

/** JSON without its spacing, as a call's arguments may come back spaced otherwise. */
export function compact(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text;
  }
}

const wordsIn = (value: unknown) =>
  new Set(
    JSON.stringify(value)
      .toLowerCase()
      .match(/[a-z0-9]+/g),
  );

/** Reads `body`, one HTTP body or one WebSocket message, already parsed. */
export function readRequest(body: unknown, ours: Ours): Reading | undefined {
  let top = body as Json;
  if (!isObject(top)) return undefined;
  if (isObject(top.response)) top = { ...top, ...top.response, response: null };
  const system = { all: 0, ours: 0 };
  const message = { all: 0, ours: 0 };
  const roles: Record<string, number> = {};
  const textNotOurs: Place[] = [];
  const otherValues: Place[] = [];
  const modelText: Place[] = [];

  /** Every string below `value` that isn't a known setting. */
  const strings = (value: Json, where: string, found: (text: string, where: string) => void) => {
    if (typeof value === "string") return found(value, where);
    if (Array.isArray(value)) {
      for (const each of value) strings(each, `${where}[]`, found);
    } else if (isObject(value)) {
      for (const [key, each] of Object.entries(value)) {
        // A name is what's sent too: a key could carry text.
        const at = `${where}.${nameOf(key)}`;
        if (/\s/.test(key)) textNotOurs.push({ where: `${where} (a key)`, length: key.length });
        if (SETTINGS.has(key) && typeof each === "string" && /^[\w.:-]{1,64}$/.test(each)) continue;
        strings(each, at, found);
      }
    }
  };
  const setting = (text: string, where: string) => {
    if (text === "" || KNOWN.has(text)) return;
    (/\s/.test(text) ? textNotOurs : otherValues).push({ where, length: text.length });
  };
  /** Text that must be exactly `expected`, beside settings such as a cache mark. */
  const exact = (
    value: Json,
    where: string,
    is: (text: string) => boolean,
    count?: { all: number; ours: number },
  ) =>
    strings(value, where, (text, at) => {
      if (count !== undefined) count.all += 1;
      if (is(text)) {
        if (count !== undefined) count.ours += 1;
      } else textNotOurs.push({ where: at, length: text.length });
    });
  /** An id beside an item's text: never judged as text. */
  const beside = (
    item: { readonly [key: string]: Json },
    where: string,
    not: readonly string[],
  ) => {
    for (const [key, value] of Object.entries(item)) {
      if (!not.includes(key)) strings({ [key]: value }, where, setting);
    }
  };
  /** Text parts, whose cache marks and types are settings. */
  const texts = (content: Json | undefined): readonly Json[] =>
    listOf(content).map((part) => {
      if (!isObject(part)) return part;
      const { cache_control: _a, copilot_cache_control: _b, annotations: _c, ...rest } = part;
      return rest;
    });

  const model = (item: Json, where: string) =>
    strings(item, where, (text, at) => {
      if (text === "" || ours.said.has(text) || ours.said.has(compact(text))) return;
      // Ids, signatures and sealed reasoning come back as the service gave them.
      if (/\s/.test(text)) modelText.push({ where: at, length: text.length });
    });

  const item = (value: Json, where: string) => {
    if (!isObject(value)) {
      strings(value, where, setting);
      return;
    }
    const type = typeof value.type === "string" ? value.type : "";
    const role = typeof value.role === "string" ? value.role : `(${type})`;
    roles[nameOf(role)] = (roles[nameOf(role)] ?? 0) + 1;
    if (role === "assistant" || MODELS_OWN.has(type)) return model(value, `${where}(model)`);
    if (RESULTS.has(type) || role === "tool") {
      const text = type === "function_call_output" ? "output" : "content";
      for (const part of texts(value[text])) {
        exact(part, `${where}(result)`, (given) => ours.results.has(given));
      }
      return beside(value, `${where}(result)`, [text]);
    }
    const isSystem = role === "system" || role === "developer";
    for (const part of texts(value.content)) {
      const partType = isObject(part) && typeof part.type === "string" ? part.type : "";
      if (RESULTS.has(partType)) item(part, where);
      else if (isSystem) exact(part, `${where}(${role})`, (text) => text === ours.system, system);
      else exact(part, `${where}(${nameOf(role)})`, (text) => text === ours.message, message);
    }
    beside(value, `${where}(${nameOf(role)})`, ["content"]);
  };

  for (const key of ["system", "instructions"]) {
    for (const part of texts(top[key])) {
      exact(part, key, (text) => text === ours.system, system);
    }
  }
  for (const key of ["messages", "input"]) {
    for (const each of listOf(top[key])) item(each, `${key}[]`);
  }

  const toolsNotOurs: string[] = [];
  const seen = new Set<string>();
  let descriptionsChanged = 0;
  let schemasReworded = 0;
  let schemaWordsNotOurs = 0;
  const tools = listOf(top.tools);
  for (const tool of tools) {
    const given = isObject(tool) && isObject(tool.function) ? tool.function : tool;
    const name = isObject(given) && typeof given.name === "string" ? given.name : "";
    const mine = ours.tools.get(name);
    if (!isObject(given) || mine === undefined || seen.has(name)) {
      const kind = isObject(tool) && typeof tool.type === "string" ? tool.type : "no name";
      toolsNotOurs.push(nameOf(name === "" ? `(${kind})` : name));
      continue;
    }
    seen.add(name);
    if (given.description !== mine.description) descriptionsChanged += 1;
    const known = wordsIn([mine.schema, mine.description]);
    const words = [...wordsIn(given.parameters ?? given.input_schema ?? {})];
    const extra = words.filter((word) => !known.has(word)).length;
    if (extra > 0) schemasReworded += 1;
    schemaWordsNotOurs += extra;
    const { name: _n, description: _d, parameters: _p, input_schema: _i, ...rest } = given;
    const { function: _f, ...outer } = isObject(tool) ? tool : {};
    strings(given === tool ? rest : { ...outer, ...rest }, "tools[]", setting);
  }
  beside(top, "", ["system", "instructions", "messages", "input", "tools"]);
  return {
    parts: Object.entries(top).flatMap(([key, value]) => (value === null ? [] : [nameOf(key)])),
    system,
    message,
    roles,
    tools: tools.length,
    toolsNotOurs,
    toolsMissing: ours.tools.size - seen.size,
    descriptionsChanged,
    schemasReworded,
    schemaWordsNotOurs,
    textNotOurs,
    otherValues,
    modelText,
  };
}

/** Whether a request is ours alone: `first` in its session has to hold our text and message. */
export function oursAlone(reading: Reading, first: boolean): boolean {
  const { system, message } = reading;
  const once = (count: { all: number; ours: number }) =>
    count.all === count.ours && (first ? count.ours === 1 : count.ours <= 1);
  return (
    once(system) &&
    once(message) &&
    reading.toolsNotOurs.length === 0 &&
    reading.descriptionsChanged === 0 &&
    reading.textNotOurs.length === 0
  );
}
