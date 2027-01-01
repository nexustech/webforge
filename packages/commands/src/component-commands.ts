import { formatNames, t } from "@webforge/i18n";
import {
  COMPONENT_SOURCE_MAX,
  type ComponentDraft,
  type SiteDoc,
  type StoredComponent,
  shortHash,
  TEXT_FROM_THE_CODE,
} from "@webforge/model";
import {
  addedComponent,
  changedComponent,
  componentOfType,
  componentReach,
  componentsNamed,
  componentWithSource,
  fieldsLosing,
  shownComponentName,
} from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import { type CheckedCode, defineCodeCommand } from "./define.js";
import { examplesInput, givenBy, madeUpIn, markStarting, startingUnchanged } from "./examples.js";
import { type Failure, invalid, type PlanContext, type Refused, refused } from "./plan.js";
import type { CodeProblem } from "./types.js";

// An AI's two commands that write code (C10, C11; #2169, ADR 0028): a section or an element of the
// site's own, new or changed. Each is checked, sealed off, before it's planned; neither is trusted
// by it, so nothing of it shows until its owner keeps the code. Never Custom Code (S19).

/**
 * What an AI is told of putting a file right (the trial of 30 Dec 2026, #3121): four of eight came
 * back with something changed that nobody had asked about.
 */
export const SMALLEST_CHANGE =
  "Change only what's named here, and leave the rest of the file as it was.";

/** How the person keeps a component's code, by the button's own name. */
// pieces: part of an answer to an AI app, in English
const keptWith = () =>
  `with ${t("componentImport.keep.command")}, in its menu in the Add panel or in the Edit panel with it selected`;

const source = z.string().min(1).max(COMPONENT_SOURCE_MAX);

/**
 * Which version of a component's code it is (#3203), told an AI as it reads or writes one and asked
 * back as it changes one. Of the code alone: a held reply's component is made again under another
 * type. It tells two versions apart, and has no say in what's trusted.
 */
const codeVersionOf = ({ source: code }: Pick<StoredComponent, "source">) => shortHash(code);

/** What an app is told that sends no `codeVersion`, its list of tools being an old one perhaps. */
const NO_VERSION =
  "Missing: read the component's code with componentCode, then send the codeVersion it gives. If this tool shows no codeVersion, its list of tools is old: ask the person to reconnect the app.";

/** What both descriptions say, after what each does. */
const BOTH = [
  "Read componentGuide first: it says how one is written. source is the whole file, kept as short as you can.",
  "The file is checked before anything changes. If it's refused, problems says what's wrong and on which lines: put those right and send the file again, three tries at most.",
  "Until the person keeps the code, a placeholder stands in for it on the page and it's left off the website, so tell them that, and don't say it's done before they have.",
  "Tell the person what you made in words they'd use themselves, and what it can't do; never speak of fields, code or the check.",
  "For a fact you weren't given (a price, a review, a name), write a plausible example in its defaults and name that field in examples: a list's own name covers every text in its items.",
  "It can't read, add or change Custom Code, and it isn't a way round that.",
].join(" ");

/** Why there's no component of the site's own of `type` to read or change. */
const notOwn = (type: string, catalogue?: PlanContext["catalogue"]) =>
  catalogue !== undefined && Object.hasOwn(catalogue, type)
    ? invalid(
        `"${type}" isn't one of the site's own components, so its code can't be read or changed. Set its fields with updateFields.`,
      )
    : invalid(
        `The site has no component "${type}" of its own. The components query lists what it has.`,
      );

const quoted = (component: Pick<StoredComponent, "descriptor">) =>
  t("ai.confirm.quoted", { text: shownComponentName(component.descriptor) });

/**
 * Why a change made from version `read` of `component` can't be made: its code has changed since
 * (#3203), by the person, an Undo or another AI. The present version isn't given, or it could be
 * sent back with the code still unread.
 */
const changedSince = (component: StoredComponent, read: string): Refused | undefined =>
  codeVersionOf(component) === read
    ? undefined
    : refused(
        `${quoted(component)} has changed since you read it, so nothing changed. Read its code again with componentCode, make the person's change in that, and send it with the codeVersion it gives.`,
      );

/** Why code can't be used that the site has already, or whose name it has for that place. */
function alreadyHas(
  site: SiteDoc,
  draft: ComponentDraft,
  self?: StoredComponent,
): Refused | undefined {
  const same = componentWithSource(site, draft.source);
  if (same !== undefined) {
    return refused(
      same.type === self?.type
        ? `${quoted(same)} has this very code already, so nothing would change.`
        : `The site has this very code already, as ${quoted(same)}, type "${same.type}": place it with addNode.`,
    );
  }
  const [named] = componentsNamed(site, draft.descriptor).filter(({ type }) => type !== self?.type);
  if (named === undefined) return undefined;
  return refused(
    `The site has ${draft.descriptor.place === "section" ? "a section" : "an element"} called ${quoted(named)} already, type "${named.type}". To change that one, use changeComponent with its type; to have both, give this one another name.`,
  );
}

/** `found`, the warnings a check that passed gave, as the app is told them: none for none. */
function warned(found: readonly CodeProblem[]): readonly string[] {
  if (found.length === 0) return [];
  const each = found.map(({ problem, lines, textFromTheCode }) =>
    [
      // pieces: an answer to an AI app, in English
      lines === undefined ? "" : `Line ${lines.join(", ")}: `,
      problem,
      textFromTheCode === undefined ? "" : ` (textFromTheCode: ${JSON.stringify(textFromTheCode)})`,
    ].join(""),
  );
  return [
    `It passed the check, which also found this: ${each.join(" ")} ${TEXT_FROM_THE_CODE} If one matters, send the whole file again with changeComponent. ${SMALLEST_CHANGE}`,
  ];
}

/** What a draft no file could keep is refused with. */
const NOT_KEPT = refused("The site's file can't keep this component, so nothing changed.");

/** The answer to code the check refused: every problem, and what to do about them. */
export const refusedCode = (problems: readonly CodeProblem[]): Failure => ({
  ...refused(
    `The code wasn't used: nothing changed. problems says what's wrong, with the lines. Put those right and send the whole file again. ${SMALLEST_CHANGE} ${TEXT_FROM_THE_CODE}`,
  ),
  problems,
});

/** The commands whose code is checked before they're planned. */
export const CODE_COMMANDS = {
  /** Makes one of the site's own sections or elements, from its code (C10). */
  createComponent: defineCodeCommand({
    description: `Makes a new kind of section or element of the site's own, for what the built-in types can't do: look at components first, and use one of those if it's close. It joins the Add panel, on no page yet: its answer's id is its type, which addNode places. One undo step. ${BOTH}`,
    input: z.strictObject({ source, examples: examplesInput }),
    codeOf: (_site, input) => ({ source: input.source }),
    plan(site, input, context, { draft, warnings }: CheckedCode) {
      const has = alreadyHas(site, draft);
      if (has !== undefined) return has;
      const added = addedComponent(draft);
      if (added === undefined) return NOT_KEPT;
      const { component, recipe } = added;
      const name = shownComponentName(component.descriptor);
      return {
        action: t("history.addedComponent", { name }),
        structural: true,
        kind: "insert",
        id: component.type,
        codeVersion: codeVersionOf(component),
        recipe,
        madeUp: {
          component,
          words: {
            madeUp: madeUpIn(component, input.examples ?? [], givenBy(site, context)),
            notKnown: [],
          },
          losing: [],
        },
        notes: [
          `Its type is "${component.type}": place it with addNode, with values for the facts you were given. The person keeps its code ${keptWith()}. Until then the page shows a placeholder and it's left off the website: tell them so.`,
          ...warned(warnings),
        ],
      };
    },
  }),
  /** Changes one of them, wherever it's used (C11). */
  changeComponent: defineCodeCommand({
    description: `Changes one of the site's own sections or elements (its type starts with "custom:"), on every page that has it. Read its code with componentCode first, and send the whole file back with only what the person asked for changed. ${SMALLEST_CHANGE} Send the codeVersion that componentCode gave with that code, or the one your own last change of it answered with: if the code has changed since, nothing changes and you read it again. It stays a section or an element, as it was. A field you take away, or whose kind you change, loses what the pages hold in it. If it's on more than one page, the person is asked first. One undo step. ${BOTH}`,
    input: z.strictObject({
      type: z.string().min(1).max(64),
      source,
      codeVersion: z.string(NO_VERSION).min(1).max(64),
      examples: examplesInput,
    }),
    codeOf(site, input, catalogue) {
      const old = componentOfType(site, input.type);
      if (old === undefined) return notOwn(input.type, catalogue);
      if (old.source === input.source) {
        return refused(`${quoted(old)} has this very code already, so nothing would change.`);
      }
      const changed = changedSince(old, input.codeVersion);
      if (changed !== undefined) return changed;
      return { source: input.source };
    },
    plan(site, input, context, { draft, warnings }: CheckedCode) {
      const old = componentOfType(site, input.type);
      if (old === undefined) return notOwn(input.type);
      // Again: the check takes up to a minute, and a question as long as the person likes.
      const since = changedSince(old, input.codeVersion);
      if (since !== undefined) return since;
      const { place } = old.descriptor;
      if (draft.descriptor.place !== place) {
        return refused(
          `${quoted(old)} is ${place === "section" ? "a section" : "an element"} and stays one: keep its place as "${place}", or make a new one with createComponent.`,
        );
      }
      const has = alreadyHas(site, draft, old);
      if (has !== undefined) return has;
      const given = givenBy(site, context);
      const names = input.examples ?? [];
      const unchanged = startingUnchanged(old.descriptor, draft.descriptor);
      const changed = changedComponent(site, old, draft, {
        // Not the code its owner kept any more.
        kept: false,
        // A use that shows the new starting words is marked for them, as a new one is.
        use: (node, component) => markStarting(node, component, { names, given, unchanged }),
      });
      if (changed === undefined || changed === "unchanged") return NOT_KEPT;
      const known = context.madeUp?.(old);
      // Whatever starting words it keeps are as they were: made up, not known, or neither (#2169).
      const madeUp = [
        ...madeUpIn(changed.component, names, given).filter((name) => !unchanged.includes(name)),
        ...unchanged.filter((name) => known?.madeUp.includes(name) || names.includes(name)),
      ];
      const notKnown = unchanged.filter(
        (name) => !madeUp.includes(name) && (known === undefined || known.notKnown.includes(name)),
      );
      const name = shownComponentName(changed.component.descriptor);
      const losing = fieldsLosing(site, old, draft.descriptor);
      const { uses, pages } = componentReach(site, old);
      const lost = formatNames(losing);
      return {
        action: t("history.changedComponent", { name }),
        structural: true,
        kind: "props",
        id: old.type,
        codeVersion: codeVersionOf(changed.component),
        recipe: changed.recipe,
        madeUp: {
          component: changed.component,
          before: old,
          losing,
          words: { madeUp, notKnown },
        },
        ...(pages <= 1
          ? {}
          : {
              confirm: (app: string) => ({
                action: t("ai.confirm.component", {
                  app,
                  name: shownComponentName(old.descriptor),
                }),
                description: [
                  t("ai.confirm.componentKeep"),
                  ...(losing.length === 0
                    ? []
                    : [t("componentImport.replaces.losing", { fields: lost })]),
                ].join(" "),
                confirm: t("ai.confirm.allow"),
                affectedPages: pages,
              }),
            }),
        notes: [
          uses === 0
            ? `It isn't on a page yet. Its new code has to be kept by the person, ${keptWith()}.`
            : // pieces: an answer to an AI app, in English
              `Tell the person: ${t("ai.component.keepNew", { name })} Until then a placeholder stands in for it on the page. They keep it ${keptWith()}.`,
          ...(losing.length === 0
            ? []
            : [
                `The new code has no place for some of what the pages had in ${lost}, so that went.`,
              ]),
          ...warned(warnings),
        ],
      };
    },
  }),
} as const;

/** The code of `site`'s own component `type`, for {@link CODE_COMMANDS}' changes; none of another. */
export function componentCodeOf(site: SiteDoc, type: string, catalogue: PlanContext["catalogue"]) {
  const component = componentOfType(site, type);
  if (component === undefined) return notOwn(type, catalogue);
  const { descriptor, source: code } = component;
  return {
    data: {
      type,
      name: shownComponentName(descriptor),
      place: descriptor.place,
      source: code,
      // Last: an answer cut short on its way to the AI has none, so it can't change what it
      // hasn't read whole.
      codeVersion: codeVersionOf(component),
    },
  };
}
