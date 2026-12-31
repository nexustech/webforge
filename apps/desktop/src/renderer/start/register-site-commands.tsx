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
import { NewSiteDialog } from "./NewSiteDialog.js";
import { openSiteWith, siteAsking, siteChosen } from "./open-site.js";
import { QuickStartDialog } from "./QuickStartDialog.js";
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

/** The templates main lists; none when it can't, so a Blank site can still be made. */
type Listed = Pick<Open, "templates" | "templatesFailed">;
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
  void openSiteWith(request, startOver, { choosing: true, notice }).then((message) => {
    if (message !== undefined) toast.error(message);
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
   * hears it came to nothing.
   */
  const showRead = (read: Promise<Open>) => {
    openings.end();
    const set = openings.setter();
    commandRead = set;
    return read.then((next) => {
      if (!set.live()) return;
      decline();
      show(next);
    });
  };

  const create = (request: NewSiteRequest) => {
    const shown = open.getState();
    const brief = shown?.brief;
    const quickStart = shown?.dialog === "quickStart";
    show(null);
    // A site the quick start made opens with the tour offered (OB-1), asked for before the window
    // starts over with it: not one an AI app started from its brief, which it goes on to build, the
    // tour over it in the way (#1246). Help › Take the Tour still has it.
    const made = async () => {
      const result = await project.create(
        brief === undefined ? request : { ...request, fromBrief: true },
      );
      if (result.status === "opened" && quickStart && brief === undefined) {
        await offerTour(prefs);
      }
      return result;
    };
    if (brief === undefined) {
      openWith(startOver, made, "siteCreated");
      return;
    }
    // The AI app hears it was made before the window starts over with the new site.
    let created = false;
    void openSiteWith(
      made,
      () => {
        created = true;
        void brief.answer("created").finally(startOver);
      },
      { choosing: true, notice: "siteCreated" },
    ).then((message) => {
      if (message !== undefined) toast.error(message);
      if (!created) void brief.answer("declined");
    });
  };

  function SiteDialogs() {
    const shown = useStore(open);
    const listedTemplates = shown?.templates ?? [];
    return (
      <>
        <NewSiteDialog
          open={shown?.dialog === "newSite"}
          templates={listedTemplates}
          templatesFailed={shown?.templatesFailed === true}
          onCreate={create}
          onCancel={() => show(null)}
        />
        <QuickStartDialog
          open={shown?.dialog === "quickStart"}
          templates={listedTemplates}
          templatesFailed={shown?.templatesFailed === true}
          askAbout={shown?.askAbout === true}
          siteLanguage={shown?.siteLanguage}
          // A brief opens it filled in, on the step the person checks last.
          {...(shown?.brief === undefined
            ? {}
            : { initialAnswers: shown.brief.answers, initialStep: "details" as const })}
          onCreate={create}
          onTryExample={(template) => {
            // The example is the template's, not the brief's.
            decline();
            show(null);
            openWith(startOver, () => project.create(exampleRequest(template)), "siteCreated");
          }}
          // New Site, with the templates already listed: one click away (QS-4).
          onChooseTemplate={() => {
            decline();
            show({
              dialog: "newSite",
              templates: listedTemplates,
              templatesFailed: shown?.templatesFailed === true,
            });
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
    windowDialogs.register({
      id: "siteCommands",
      component: SiteDialogs,
      close: () => {
        decline();
        show(null);
      },
    }),
    commands.register({
      id: COMMAND_IDS.newSite,
      label: t("command.newSite"),
      menu: "file",
      run: () => showRead(listed().then((read): Open => ({ dialog: "newSite", ...read }))),
    }),
    commands.register({
      id: COMMAND_IDS.quickStart,
      label: t("command.quickStart"),
      menu: "file",
      run: () =>
        showRead(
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
    registerOpenRecent({ commands, windowDialogs, project, recentSites, startOver }),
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
