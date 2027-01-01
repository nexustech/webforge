import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { BriefOutcome } from "../../shared/ipc/ai.js";
import type { AssistantApi } from "../../shared/ipc/assistant.js";
import type { NewSiteRequest, ProjectApi, ProjectResult } from "../../shared/ipc/project.js";
import type { TemplateSummary, TemplatesApi } from "../../shared/ipc/templates.js";
import { disposers } from "../editor/disposers.js";
import { createGenerations } from "../editor/generations.js";
import { reportFailure } from "../log.js";
import { offerTour } from "../onboarding/index.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { ShellArea, StartContext } from "../shell/shell-context.js";
import { recordUsage } from "../usage.js";
import { NewSiteDialog } from "./NewSiteDialog.js";
import {
  type OpenOutcome,
  openSiteWith,
  siteAsking,
  siteAskingUnsaved,
  siteChosen,
  useSiteOpeningWait,
} from "./open-site.js";
import { QuickStartDialog, type QuickStartStep } from "./QuickStartDialog.js";
import { answersFromBrief, type QuickStartAnswers } from "./quick-start.js";
import { registerOpenRecent } from "./register-open-recent.js";
import type { StartupNotice } from "./startup-notices.js";
import { templateName } from "./template-labels.js";

/** An AI app's brief, shown as the quick start filled in: its answers, and how to say what became of it. */
type Brief = {
  readonly answers: QuickStartAnswers;
  readonly answer: (outcome: BriefOutcome) => Promise<void>;
};

/** The dialog open, New Site or the quick start, with the templates it shows, and the brief, if any. */
type Open = {
  readonly dialog: "newSite" | "quickStart";
  readonly templates: readonly TemplateSummary[];
  /** Main couldn't list them, which the dialog says: only a blank site can be made (#3138). */
  readonly templatesFailed?: boolean;
  readonly brief?: Brief;
  /** Whether the quick start asks about the business, for the assistant (QS-7). */
  readonly askAbout?: boolean;
  /** The language a new site starts in, for the quick start's choice (#3150); none if unknown. */
  readonly siteLanguage?: string | undefined;
  /** Main is asked to make its site (#3162): it stays as it is, held, until main has answered. */
  readonly making?: boolean;
  /** Why main made no site, beside its buttons: a new object each time. */
  readonly refused?: { readonly message: string } | undefined;
};

/** Whether the assistant is on, so the quick start asks about the business (QS-7); no if unsure. */
const assistantOn = (assistant: Pick<AssistantApi, "status">) =>
  Promise.resolve()
    .then(() => assistant.status())
    .then(
      (status) => status.enabled,
      (error: unknown) => {
        // silent: the quick start leaves its question for the assistant out.
        reportFailure("assistant.status", error);
        return false;
      },
    );

/** The language a new site starts in (#3150); unknown if main can't say, so it isn't asked. */
const startingLanguage = (project: Pick<ProjectApi, "newSiteLanguage">) =>
  Promise.resolve()
    .then(() => project.newSiteLanguage())
    .catch((error: unknown) => {
      // silent: the quick start leaves the language out; Site Settings has it.
      reportFailure("project.newSiteLanguage", error);
      return undefined;
    });

type Listed = Pick<Open, "templates" | "templatesFailed">;

/** The templates main lists; none when it can't, so a Blank site can still be made. */
const listTemplates = (templates: Pick<TemplatesApi, "list">) =>
  templates.list().then(
    (list): Listed => ({ templates: list }),
    (error: unknown): Listed => {
      // said: newSite.templatesFailed
      reportFailure("site.templates", error);
      return { templates: [], templatesFailed: true };
    },
  );

/** A template's finished example (PG-3): pre-filled and named after it, its sample business kept. */
const exampleRequest = (template: TemplateSummary): NewSiteRequest => ({
  name: templateName(template.id),
  theme: template.theme,
  template: template.id,
});

/**
 * Runs a create or open request, showing why it failed as a toast. Each shows main's dialog first,
 * so the window says nothing is opening until a file is chosen (#1745).
 */
function openWith(
  startOver: () => void,
  request: () => Promise<ProjectResult>,
  notice?: StartupNotice,
) {
  void openSiteWith(request, startOver, { choosing: true, notice }).then((outcome) => {
    if (outcome.status === "failed") toast.error(outcome.message);
  });
}

/**
 * File › New Site… (Ctrl/Cmd+N), Start a Site… (the quick start, QS-1), Open Site… (Ctrl/Cmd+O),
 * Open Recent (3.18) and Open Site from ZIP… (4.7) (F-SITE-1, F-SITE-2), and with no site open Help › Try an Example (PG-3). New Site and the quick start show
 * their dialogs (2.14a, 3.11b), drawn by the window, with the templates main lists; then main shows
 * the save dialog and saves the open site before switching. A failure appears as a toast. Both
 * windows list it (#2008). Returns what removes it.
 */
export function registerSiteCommands({
  api,
  commands,
  windowDialogs,
  siteOpen,
  preferences,
  recentSites,
  openSite,
  startOver,
}: StartContext): () => void {
  const { project, templates, ai, prefs, assistant } = api;
  const open = createStore<Open | null>(() => null);
  // The dialog's openings, and the reads before one (#2581): each command ends the last and reads
  // in its own, as does every dialog shown, so an answer that comes after something else opened
  // (a brief, the other command, a close) replaces nothing.
  const openings = createGenerations(open);
  const show = (next: Open | null) => {
    openings.end();
    open.setState(next, true);
  };
  const listed = () => listTemplates(templates);
  let removed = false;
  /**
   * The person's command still reading what its dialog shows, while its setter is live: their
   * dialog, all but open. `show` ends it.
   */
  let commandRead: { readonly live: () => boolean } | undefined;

  /** Says the brief shown, if any, came to nothing. */
  const decline = () => {
    void open.getState()?.brief?.answer("declined");
  };

  /**
   * Runs a command's read in an opening of its own, then shows its dialog, unless something else
   * has opened since: the latest command wins. A brief shown (an AI app can run the commands too)
   * hears it came to nothing. Does nothing while a form waits for main to make its site (#3162):
   * replaced, what's typed and chosen there would be gone if none is made.
   */
  const showRead = async (read: () => Promise<Open>) => {
    if (open.getState()?.making === true) return;
    openings.end();
    const set = openings.setter();
    commandRead = set;
    const next = await read();
    if (!set.live() || open.getState()?.making === true) return;
    decline();
    show(next);
  };

  /**
   * Makes the site the form shown asks for (#3162). The form stays, held, until main has answered:
   * a cancelled Save window, or a site that couldn't be made, leaves it as it was, with why beside
   * its buttons, and its brief unanswered, as the person may still make it. `step` is the quick
   * start's, for the site it makes itself; a template's example, or New Site's site, has none.
   */
  const make = async (request: NewSiteRequest, step?: QuickStartStep) => {
    const shown = open.getState();
    if (shown === null || shown.making === true) return;
    const fromBrief = step === undefined ? undefined : shown.brief;
    const asked: Open = { ...shown, making: true, refused: undefined };
    open.setState(asked, true);
    const create = async () => {
      const result = await project.create(
        fromBrief === undefined ? request : { ...request, fromBrief: true },
      );
      if (result.status === "opened" && step !== undefined) {
        recordUsage({ kind: "quickStart", outcome: "created", step });
        // A site the quick start made opens with the tour offered (OB-1), asked for before the
        // window starts over with it: not one an AI app started from its brief, which it goes on
        // to build, the tour over it in the way (#1246). Help › Take the Tour still has it.
        if (fromBrief === undefined) await offerTour(prefs);
      }
      return result;
    };
    const outcome: OpenOutcome = await openSiteWith(
      create,
      () => {
        // The AI app hears what came of its brief before the window starts over with the new site:
        // an example isn't what it asked for.
        const told = shown.brief?.answer(fromBrief === undefined ? "declined" : "created");
        if (told === undefined) startOver();
        else void told.finally(startOver);
      },
      { choosing: true, saidByForm: true, notice: "siteCreated" },
    );
    if (outcome.status === "opened") return;
    if (outcome.status === "saved") {
      // The site is there, with a notice of where: an AI app told otherwise might make it again.
      // An example isn't what it asked for.
      void shown.brief?.answer(fromBrief === undefined ? "declined" : "saved");
      if (open.getState() === asked) show(null);
      return;
    }
    const refused = outcome.status === "failed" ? { message: outcome.message } : undefined;
    if (open.getState() === asked) {
      open.setState({ ...shown, refused }, true);
      return;
    }
    // The form was closed meanwhile, so it can't say so itself.
    void shown.brief?.answer("declined");
    if (refused !== undefined) toast.error(refused.message);
  };

  function SiteDialogs() {
    const shown = useStore(open);
    const wait = useSiteOpeningWait();
    const made = {
      making: shown?.making === true ? (wait ?? "main") : undefined,
      refused: shown?.refused,
    };
    const read: Listed = {
      templates: shown?.templates ?? [],
      templatesFailed: shown?.templatesFailed === true,
    };
    return (
      <>
        <NewSiteDialog
          open={shown?.dialog === "newSite"}
          {...read}
          {...made}
          onCreate={(request) => void make(request)}
          onCancel={() => show(null)}
        />
        <QuickStartDialog
          open={shown?.dialog === "quickStart"}
          {...read}
          {...made}
          askAbout={shown?.askAbout === true}
          siteLanguage={shown?.siteLanguage}
          // A brief opens it filled in, on the step the person checks last.
          {...(shown?.brief === undefined
            ? {}
            : { initialAnswers: shown.brief.answers, initialStep: "details" as const })}
          onCreate={(request, step) => void make(request, step)}
          // The example is the template's, not the quick start's own site.
          onTryExample={(template) => void make(exampleRequest(template))}
          // New Site, with the templates already listed: one click away (QS-4).
          onChooseTemplate={() => {
            decline();
            show({ dialog: "newSite", ...read });
          }}
          onCancel={() => {
            decline();
            show(null);
          }}
        />
      </>
    );
  }

  // Try an example (PG-3, 2.14b), with no site open: the first template marked as one, if the app
  // ships any. Pre-filled and named after the example, straight from the template: no dialog.
  let removeExample: () => void = () => undefined;
  if (!siteOpen) {
    templates.list().then(
      (list) => {
        const example = list.find((template) => template.example);
        if (removed || example === undefined) return;
        removeExample = commands.register({
          id: COMMAND_IDS.tryExample,
          label: t("command.tryExample"),
          menu: "help",
          run: () =>
            openWith(startOver, () => project.create(exampleRequest(example)), "siteCreated"),
        });
      },
      // silent: Help has no Try an Example then; New Site says the templates can't be listed.
      (error: unknown) => reportFailure("site.templates", error),
    );
  }

  // AI apps' briefs (4.12a): the quick start, filled in and on its last step, for the person to
  // check and create, or not. Refused in Content mode (§5.10), and while the person has a New Site
  // or quick start of their own open, which a brief never replaces.
  const stopBriefs = ai.onBrief((brief, answer) => {
    if (siteOpen && preferences.getState().mode === "content") {
      void answer("refused");
      return;
    }
    // Nor while the person's own command is reading what its dialog shows (#2581).
    if (open.getState() !== null || commandRead?.live() === true) {
      void answer("busy");
      return;
    }
    // Overtaken while the templates are read, by a command or another brief, it's busy too.
    const set = openings.setter();
    void listTemplates(templates).then((read) => {
      if (removed || !set.live() || open.getState() !== null) {
        void answer("busy");
        return;
      }
      const answers = answersFromBrief(brief, read.templates);
      show({ dialog: "quickStart", ...read, brief: { answers, answer } });
    });
  });

  const removers = disposers(
    // Main says when the person has chosen a file in its dialog: only then does the window say a
    // site is opening (#1745); and when it asks them something again, the window says nothing
    // (#1788).
    ...(project.onChosen === undefined ? [] : [project.onChosen(siteChosen)]),
    ...(project.onAsking === undefined ? [] : [project.onAsking(siteAsking)]),
    ...(project.onAskingUnsaved === undefined ? [] : [project.onAskingUnsaved(siteAskingUnsaved)]),
    windowDialogs.register({
      id: "siteCommands",
      component: SiteDialogs,
      close: () => {
        // Closed while main makes its site: its brief is answered once main has (`make`).
        if (open.getState()?.making !== true) decline();
        show(null);
      },
    }),
    commands.register({
      id: COMMAND_IDS.newSite,
      label: t("command.newSite"),
      menu: "file",
      run: () => showRead(() => listed().then((read): Open => ({ dialog: "newSite", ...read }))),
    }),
    commands.register({
      id: COMMAND_IDS.quickStart,
      label: t("command.quickStart"),
      menu: "file",
      run: () =>
        showRead(() =>
          Promise.all([listed(), assistantOn(assistant), startingLanguage(project)]).then(
            ([read, askAbout, siteLanguage]): Open => ({
              dialog: "quickStart",
              ...read,
              askAbout,
              siteLanguage,
            }),
          ),
        ),
    }),
    commands.register({
      id: COMMAND_IDS.openSite,
      label: t("command.openSite"),
      menu: "file",
      run: () => openWith(startOver, () => project.open()),
    }),
    // Opens its submenu of sites, which Open Recent fills; it runs nothing itself.
    commands.register({
      id: COMMAND_IDS.openRecent,
      label: t("command.openRecent"),
      menu: "file",
      run: () => undefined,
    }),
    // A site saved as a ZIP (4.7), opened as a new site once main has asked where to save it.
    commands.register({
      id: COMMAND_IDS.openSiteZip,
      label: t("command.openSiteZip"),
      menu: "file",
      run: () => openWith(startOver, () => project.openZip(), "siteOpenedFromZip"),
    }),
    registerOpenRecent({ commands, windowDialogs, project, recentSites, openSite, startOver }),
    () => {
      if (typeof stopBriefs === "function") stopBriefs();
    },
    () => removeExample(),
    () => {
      removed = true;
      openings.end();
    },
  );
  return removers.dispose;
}

/** The site commands (#2008), an area both windows list: New Site, Open Site and the rest. */
export const siteCommandsArea: ShellArea<StartContext> = {
  id: "siteCommands",
  register: (ctx) => registerSiteCommands(ctx),
};
