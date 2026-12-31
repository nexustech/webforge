import {
  Button,
  type FormActions,
  type FormField,
  FormPane,
  type FormSaveReturn,
  type FormSchema,
  type FormSpec,
} from "@webforge/editor-ui";
import { formatFacts, reason, t } from "@webforge/i18n";
import { optionsOf } from "@webforge/i18n/components";
import {
  DEFAULT_PORTS,
  DESTINATION_NAME_MAX,
  FILE_TRANSFER_USER_MAX,
  type FileTransferDestination,
  type FileTransferProtocol,
  type FileTransferTrust,
  FOLDER_MAX,
  fileTransferDestinationSchema,
  HOST_MAX,
  SECRET_MAX,
} from "@webforge/model";
import { useState } from "react";
import type {
  ConnectionResult,
  KeyFileResult,
  PublishApi,
  SavedSignInRef,
} from "../../shared/ipc/publish.js";
import { callMain } from "../call-main.js";
import { reportFailure } from "../log.js";
import "../shell/form-messages.js";

/** Control panels whose usual settings the form fills in (research 08: host presets). */
const PRESETS = ["cpanel", "plesk", "other"] as const;
type Preset = (typeof PRESETS)[number];

/** Where each control panel serves a site from, from the FTP user's root. */
const PRESET_FOLDER: Readonly<Record<Exclude<Preset, "other">, string>> = {
  cpanel: "/public_html",
  plesk: "/httpdocs",
};

/** The form's values, as the person types them; secrets too, which the site never keeps. */
export type FileTransferValues = {
  readonly name: string;
  readonly preset: Preset;
  readonly protocol: FileTransferProtocol;
  readonly host: string;
  readonly port: string;
  readonly user: string;
  readonly signIn: "password" | "key";
  readonly password: string;
  readonly passphrase: string;
  readonly folder: string;
  readonly url: string;
  /** *Redirect old addresses on Apache hosts* (5.15, CC-7). */
  readonly redirectRules: boolean;
};

/**
 * What the dialog saves, kept apart (4.4a, security review S2): the destination's name and
 * settings, for the site's file; and how it signs in and what this computer trusts about it, for
 * the keychain. A private key is named by its handle: its text stays in the main process (review).
 * `keep` keeps the sign-in saved for it, which the dialog offers only while the connection, user
 * and host key are those it was saved for.
 */
export type FileTransferSaved = {
  readonly name: string;
  readonly destination: FileTransferDestination;
  readonly signIn: SavedSignInRef;
  readonly trust: FileTransferTrust;
};

/** Why a test of the connection failed. */
type ConnectionFailure = Extract<ConnectionResult, { ok: false }>["code"];

/** A key file the person chose. */
type KeyFile = Extract<KeyFileResult, { status: "chosen" }>;

/** What the person chose, trusted and accepted beside the fields. */
type Extra = {
  readonly keyFile: KeyFile | undefined;
  readonly hostKey: string | undefined;
  readonly plainFtpWarned: boolean;
  /** The sign-in saved for the destination still applies: nothing new typed or chosen keeps it. */
  readonly keepable: boolean;
};

/** The values a new destination starts from: cPanel's, over FTPS. */
const NEW_VALUES: FileTransferValues = {
  name: "",
  preset: "cpanel",
  protocol: "ftps",
  host: "",
  port: "",
  user: "",
  signIn: "password",
  password: "",
  passphrase: "",
  folder: PRESET_FOLDER.cpanel,
  url: "",
  redirectRules: false,
};

/**
 * The form's values for `destination`, called `name`; a new one's web address is the site's, from
 * Site Settings (#1014). Never its password or passphrase: those stay in the main process once
 * saved (4.4a).
 */
export function valuesOf(
  destination: FileTransferDestination | undefined,
  name = "",
  webAddress = "",
): FileTransferValues {
  if (destination === undefined) return { ...NEW_VALUES, url: webAddress };
  const preset =
    (Object.entries(PRESET_FOLDER) as [Preset, string][]).find(
      ([, folder]) => folder === destination.folder,
    )?.[0] ?? "other";
  return {
    name,
    preset,
    protocol: destination.protocol,
    host: destination.host,
    port: destination.port === undefined ? "" : String(destination.port),
    user: destination.user,
    signIn: destination.protocol === "sftp" ? destination.signIn : "password",
    password: "",
    passphrase: "",
    folder: destination.folder,
    url: destination.url ?? "",
    redirectRules: destination.redirectRules === true,
  };
}

/** What the values, the key file and what the person trusted make, before any check. */
function toOutput(values: FileTransferValues, extra: Extra) {
  const port = values.port.trim() === "" ? undefined : Number(values.port);
  const common = {
    host: values.host.trim(),
    ...(port === undefined ? {} : { port }),
    user: values.user.trim(),
    folder: values.folder.trim(),
    ...(values.url.trim() === "" ? {} : { url: values.url.trim() }),
    ...(values.redirectRules ? { redirectRules: true } : {}),
  };
  const destination =
    values.protocol === "sftp"
      ? { protocol: "sftp" as const, ...common, signIn: values.signIn }
      : { protocol: values.protocol, ...common };
  // Only what applies to the connection as it is now: a key for SFTP, the warning for plain FTP.
  const trust: FileTransferTrust = {
    ...(values.protocol === "sftp" && extra.hostKey !== undefined
      ? { hostKey: extra.hostKey }
      : {}),
    ...(values.protocol === "ftp" && extra.plainFtpWarned ? { plainFtpWarned: true as const } : {}),
  };
  const withKey = values.protocol === "sftp" && values.signIn === "key";
  // Nothing new typed, or no key file chosen: the saved sign-in, while it applies.
  const keep = extra.keepable && (withKey ? extra.keyFile === undefined : values.password === "");
  const signIn: SavedSignInRef = keep
    ? { keep: true }
    : withKey
      ? {
          keyHandle: extra.keyFile?.handle ?? "",
          ...(values.passphrase === "" ? {} : { passphrase: values.passphrase }),
        }
      : { password: values.password };
  // A destination left unnamed is listed by its host.
  const name = values.name.trim() === "" ? common.host : values.name.trim();
  return { name, destination, signIn, trust };
}

/** The form's own words for a value in the wrong form, by the destination's field. */
const MESSAGES = {
  host: "publish.fileTransfer.error.host",
  folder: "publish.fileTransfer.error.folder",
} as const;

/** The form's words for a field left empty, naming what to type (#1014). */
const EMPTY = {
  host: "publish.fileTransfer.error.host.empty",
  user: "publish.fileTransfer.error.user.empty",
  folder: "publish.fileTransfer.error.folder.empty",
} as const;

/**
 * The model's destination schema, with the form's words, and the sign-in checked by how the
 * destination signs in: a password, or a key file and, when it needs one, its passphrase.
 */
function outputSchema(keyFile: KeyFile | undefined): FormSchema<FileTransferSaved> {
  return {
    "~standard": {
      validate: (value) => {
        const { name, destination, signIn, trust } = value as ReturnType<typeof toOutput>;
        const issues: { path: PropertyKey[]; message: string }[] = [];
        const parsed = fileTransferDestinationSchema.safeParse(destination);
        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            const field = String(issue.path[0]);
            const own = Object.hasOwn(MESSAGES, field)
              ? MESSAGES[field as keyof typeof MESSAGES]
              : undefined;
            const empty =
              Object.hasOwn(EMPTY, field) &&
              (destination as Readonly<Record<string, unknown>>)[field] === ""
                ? EMPTY[field as keyof typeof EMPTY]
                : undefined;
            issues.push({
              path: ["destination", ...issue.path],
              message:
                empty !== undefined
                  ? t(empty)
                  : // A host in the wrong form fails each of name, IPv4 and IPv6 (`invalid_union`).
                    (issue.code === "invalid_format" || issue.code === "invalid_union") &&
                      own !== undefined
                    ? t(own)
                    : issue.message,
            });
          }
        }
        const problem =
          "keep" in signIn
            ? undefined
            : "password" in signIn
              ? signIn.password === ""
                ? (["password", "publish.fileTransfer.error.password"] as const)
                : undefined
              : signIn.keyHandle === ""
                ? (["keyHandle", "publish.fileTransfer.error.key"] as const)
                : keyFile?.encrypted === true && signIn.passphrase === undefined
                  ? (["passphrase", "publish.fileTransfer.error.passphrase"] as const)
                  : undefined;
        if (problem !== undefined)
          issues.push({ path: ["signIn", problem[0]], message: t(problem[1]) });
        if (!parsed.success || issues.length > 0) return { issues };
        return {
          value: { name, destination: parsed.data, signIn, trust },
        };
      },
    },
  };
}

/**
 * The fields, as the protocol and the way it signs in ask; `keepable` while the sign-in saved for
 * the destination still applies, which an empty password keeps.
 */
function fieldsFor(
  values: FileTransferValues,
  keyFile: KeyFile | undefined,
  keepable: boolean,
): FormField[] {
  const sftp = values.protocol === "sftp";
  const withKey = sftp && values.signIn === "key";
  const secret = { kind: "text", inputType: "password", maxLength: SECRET_MAX } as const;
  const signInFields: FormField[] = withKey
    ? keyFile?.encrypted === true
      ? [
          {
            ...secret,
            // Its button says what it shows (#1794, UI rules §8.3).
            secret: "passphrase",
            name: "passphrase",
            label: t("publish.fileTransfer.passphrase"),
            path: "signIn.passphrase",
          },
        ]
      : []
    : [
        {
          ...secret,
          name: "password",
          label: t("publish.fileTransfer.password"),
          help: t(
            keepable ? "publish.fileTransfer.password.saved" : "publish.fileTransfer.password.help",
          ),
          // Left empty, the saved one is kept, while it still applies (#1757).
          optional: keepable,
          path: "signIn.password",
        },
      ];
  // Host, user name and sign-in first: the rest has usual values, folded under More Options
  // (#1172).
  return [
    {
      kind: "text",
      name: "host",
      label: t("publish.fileTransfer.host"),
      placeholder: t("publish.fileTransfer.host.placeholder"),
      path: "destination.host",
      maxLength: HOST_MAX,
    },
    {
      kind: "text",
      name: "user",
      label: t("publish.fileTransfer.user"),
      path: "destination.user",
      maxLength: FILE_TRANSFER_USER_MAX,
    },
    ...(sftp
      ? [
          {
            kind: "choice",
            name: "signIn",
            label: t("publish.fileTransfer.signIn"),
            path: "signIn.keyHandle",
            options: optionsOf("publish.fileTransfer.signIn.", ["password", "key"]),
          } as const,
        ]
      : []),
    ...signInFields,
    {
      kind: "select",
      name: "preset",
      label: t("publish.fileTransfer.preset"),
      help: t("publish.fileTransfer.preset.help"),
      options: optionsOf("publish.fileTransfer.preset.", PRESETS),
      more: true,
    },
    {
      kind: "select",
      name: "protocol",
      label: t("publish.fileTransfer.protocol"),
      path: "destination.protocol",
      options: optionsOf("publish.fileTransfer.protocol.", ["ftps", "sftp", "ftp"]),
      more: true,
    },
    {
      kind: "number",
      name: "port",
      label: t("publish.fileTransfer.port"),
      help: t("publish.fileTransfer.port.help", { port: DEFAULT_PORTS[values.protocol] }),
      path: "destination.port",
      min: 1,
      max: 65_535,
      width: "sm",
      more: true,
    },
    {
      kind: "text",
      name: "folder",
      label: t("publish.fileTransfer.folder"),
      help: t("publish.fileTransfer.folder.help"),
      path: "destination.folder",
      maxLength: FOLDER_MAX,
      more: true,
    },
    {
      kind: "text",
      name: "url",
      label: t("publish.fileTransfer.url"),
      help: t("publish.fileTransfer.url.help"),
      inputType: "url",
      path: "destination.url",
      more: true,
    },
    {
      kind: "text",
      name: "name",
      label: t("publish.fileTransfer.name"),
      help: t("publish.fileTransfer.name.help"),
      maxLength: DESTINATION_NAME_MAX,
      more: true,
    },
    {
      kind: "toggle",
      name: "redirectRules",
      label: t("publish.fileTransfer.redirectRules"),
      help: t("publish.fileTransfer.redirectRules.help"),
      path: "destination.redirectRules",
      more: true,
    },
  ];
}

/**
 * A choice of control panel fills in its folder, unless the person typed one of their own, and
 * moves plain FTP back to FTPS, which each of them offers (B5).
 */
function adjust(next: FileTransferValues, previous: FileTransferValues): FileTransferValues {
  if (next.preset === previous.preset || next.preset === "other") return next;
  const typed = previous.folder.trim();
  const ownFolder = typed !== "" && !Object.values(PRESET_FOLDER).includes(typed);
  return {
    ...next,
    folder: ownFolder ? next.folder : PRESET_FOLDER[next.preset],
    protocol: next.protocol === "ftp" ? "ftps" : next.protocol,
  };
}

/**
 * Where Test connection is, for the connection it ran on (`at`): running, its result, or an SFTP
 * host's key for the person to trust, the first time or after it changed.
 */
type TestState =
  | { readonly status: "testing"; readonly at: string }
  | { readonly status: "done"; readonly at: string; readonly result: ConnectionResult }
  | {
      readonly status: "host-key";
      readonly at: string;
      readonly hostKey: string;
      readonly changed: boolean;
    };

/**
 * The connection `values` describe, which a test or a trusted host key is for: another protocol,
 * host or port is another connection, untested and untrusted.
 */
const connectionOf = (values: FileTransferValues) =>
  `${values.protocol}://${values.host.trim()}:${values.port.trim()}`;

export type FileTransferDestinationFormProps = {
  /** The destination to edit, and its name; a new one when left out. */
  readonly destination?: FileTransferDestination | undefined;
  readonly name?: string | undefined;
  /** The site's web address, from Site Settings: a new destination's, to start with (#1014). */
  readonly webAddress?: string | undefined;
  /**
   * Whether this computer has its sign-in saved for it as it is (4.4a): then an empty password, or
   * no key file chosen, keeps it, while the connection, user and host key stay the same (S2).
   */
  readonly savedSignIn?: boolean | undefined;
  /** What this computer trusts about it, from the keychain (4.4a): never the site's file. */
  readonly trust?: FileTransferTrust | undefined;
  /** Test connection, the host key and the key file, through the main process. */
  readonly publish: Pick<PublishApi, "testConnection" | "readHostKey" | "chooseKeyFile">;
  /** Test connection with the sign-in saved for it, which the renderer never sees. */
  readonly testSaved?:
    | ((
        destination: FileTransferDestination,
        trust: FileTransferTrust,
      ) => Promise<ConnectionResult>)
    | undefined;
  /** Saves it; a promise holds the form's Save until it settles (#2522). */
  readonly onSave: (saved: FileTransferSaved) => FormSaveReturn;
  /** Why the last Save was refused, said by the form's buttons (#1737). */
  readonly refused?: { readonly message: string } | undefined;
  /** Back to Publish's list, which asks first when a value changed (#1456). */
  readonly onBack: () => void;
};

/**
 * The setting a failed test's message asks the person to check, by its field (#1172): one folded
 * under More Options would otherwise be out of sight. The host and the sign-in are always shown.
 */
const CHECK_FIELD: Partial<Record<ConnectionFailure, keyof FileTransferValues>> = {
  "no-encryption": "protocol",
  network: "port",
  timeout: "port",
  "not-found": "folder",
  rejected: "folder",
  "other-site": "folder",
};

/** After a test: the setting its message names shown, with the focus on it. */
function showFor(result: ConnectionResult | undefined, form: FormActions) {
  const field = result === undefined || result.ok ? undefined : CHECK_FIELD[result.code];
  if (field !== undefined) form.show(field);
}

/** What More Options holds while it's folded, in a few words: "SFTP · port 2222 · /site". */
function settingsSummary(values: FileTransferValues): string {
  return formatFacts(
    [
      t(`publish.fileTransfer.summary.${values.protocol}`),
      values.port.trim() === ""
        ? undefined
        : t("publish.fileTransfer.summary.port", { port: values.port.trim() }),
      values.folder.trim() === "" ? undefined : values.folder.trim(),
      values.redirectRules ? t("publish.fileTransfer.summary.redirects") : undefined,
    ].filter((part) => part !== undefined),
  );
}

/** What Test connection found, in the person's words: for the list of destinations too. */
export function connectionMessage(result: ConnectionResult): string {
  return result.ok ? t("publish.test.ok") : t(`publish.test.${result.code}`);
}

/**
 * An FTP, FTPS or SFTP publish destination (4.3, F-PB-1, B5): a control panel's usual settings,
 * the connection (FTPS first; plain FTP after a warning shown once per destination), the host,
 * the user and the password or private key, the folder and the web address, and Test connection.
 * An SFTP host's key is trusted the first time its connection is tested. The settings and the
 * sign-in are saved apart: the site keeps only the settings (4.4). A step of Publish (#1456),
 * drawn in its dialog in place of the list, with Back to it.
 */
export function FileTransferDestinationForm({
  destination,
  name,
  webAddress,
  savedSignIn = false,
  trust,
  publish,
  testSaved,
  onSave,
  refused,
  onBack,
}: FileTransferDestinationFormProps) {
  const [keyFile, setKeyFile] = useState<KeyFile | undefined>();
  const [keyProblem, setKeyProblem] = useState<string | undefined>();
  // The SFTP host key trusted, for the connection it was trusted on.
  const [trusted, setTrusted] = useState<
    { readonly at: string; readonly hostKey: string } | undefined
  >(
    destination?.protocol === "sftp" && trust?.hostKey !== undefined
      ? { at: connectionOf(valuesOf(destination)), hostKey: trust.hostKey }
      : undefined,
  );
  const [plainFtpWarned, setPlainFtpWarned] = useState(
    destination?.protocol === "ftp" && trust?.plainFtpWarned === true,
  );
  const [test, setTest] = useState<TestState | undefined>();

  /**
   * Whether the sign-in saved for the destination applies to `values`, trusting `hostKey`: the
   * same connection, user, way of signing in and host key it was saved for (S2).
   */
  const keepableFor = (values: FileTransferValues, hostKey: string | undefined) => {
    if (!savedSignIn || destination === undefined) return false;
    const saved = valuesOf(destination);
    return (
      connectionOf(values).toLowerCase() === connectionOf(saved).toLowerCase() &&
      values.user.trim() === saved.user &&
      (values.protocol !== "sftp" || (values.signIn === saved.signIn && hostKey === trust?.hostKey))
    );
  };

  /** What the person chose, trusted and accepted, for these values' connection. */
  const extraFor = (values: FileTransferValues): Extra => {
    const hostKey = trusted?.at === connectionOf(values) ? trusted.hostKey : undefined;
    return { keyFile, plainFtpWarned, hostKey, keepable: keepableFor(values, hostKey) };
  };

  /** Test connection, as {@link connect} runs it: a call that fails is a test that failed (#3138). */
  const runTest = async (
    values: FileTransferValues,
    hostKey: string | undefined,
  ): Promise<ConnectionResult | undefined> => {
    try {
      return await connect(values, hostKey);
    } catch (error) {
      // said: publish.test.failed
      reportFailure("publish.testConnection", error);
      const result = { ok: false, code: "failed" } as const;
      setTest({ status: "done", at: connectionOf(values), result });
      return result;
    }
  };

  /**
   * Connects with `values`, and the SFTP host key trusted for it, if any: what it found, or
   * nothing while a host key waits to be trusted.
   */
  const connect = async (
    values: FileTransferValues,
    hostKey: string | undefined,
  ): Promise<ConnectionResult | undefined> => {
    const at = connectionOf(values);
    const done = (result: ConnectionResult) => {
      setTest({ status: "done", at, result });
      return result;
    };
    const output = toOutput(values, {
      ...extraFor(values),
      hostKey,
      keepable: keepableFor(values, hostKey),
    });
    setTest({ status: "testing", at });
    const parsed = fileTransferDestinationSchema.safeParse(output.destination);
    if (!parsed.success) return done({ ok: false, code: "failed" });
    const tested = parsed.data;
    if (tested.protocol === "sftp" && hostKey === undefined) {
      const read = await publish.readHostKey(tested.host, tested.port);
      if (read.status !== "read") return done({ ok: false, code: read.code });
      setTest({ status: "host-key", at, hostKey: read.hostKey, changed: false });
      return undefined;
    }
    const result =
      "keep" in output.signIn
        ? ((await testSaved?.(tested, output.trust)) ?? { ok: false, code: "unauthorized" })
        : await publish.testConnection(tested, output.signIn, output.trust);
    // A trusted SFTP key the host no longer presents: show the new one, to trust or not.
    if (!result.ok && result.code === "untrusted-host" && tested.protocol === "sftp") {
      const read = await publish.readHostKey(tested.host, tested.port);
      if (read.status === "read" && read.hostKey !== hostKey) {
        setTest({ status: "host-key", at, hostKey: read.hostKey, changed: true });
        return undefined;
      }
    }
    return done(result);
  };

  const chooseKey = async () => {
    // said: publish.keyFile.unreadable
    const chosen = (await callMain(() => publish.chooseKeyFile(), {
      context: "publish.chooseKeyFile",
    })) ?? { status: "failed" as const, reason: "unreadable" as const };
    if (chosen.status === "cancelled") return;
    if (chosen.status === "chosen") {
      setKeyFile(chosen);
      setKeyProblem(undefined);
      return;
    }
    setKeyProblem(
      t(
        chosen.reason === "too-large"
          ? "publish.keyFile.tooLarge"
          : chosen.reason === "not-a-key"
            ? "publish.keyFile.notAKey"
            : chosen.reason === "unsupported"
              ? "publish.keyFile.unsupported"
              : "publish.keyFile.unreadable",
      ),
    );
  };

  const spec: FormSpec<FileTransferValues, FileTransferSaved> = {
    fields: (values) => fieldsFor(values, keyFile, extraFor(values).keepable),
    schema: outputSchema(keyFile),
    toModel: (values) => toOutput(values, extraFor(values)),
    adjust,
    // Plain FTP's warning, which is beside the connection, shows as the form opens.
    moreOpen: (values) => values.protocol === "ftp" && !plainFtpWarned,
    // Save with a field left empty is likely here: its errors move nothing (#1441).
    reserveErrorRoom: true,
    // An existing destination's own connection, port and folder, folded but not hidden.
    moreSummary: settingsSummary,
    check: (values) => [
      ...(values.protocol === "ftp" && !plainFtpWarned
        ? [{ path: ["destination", "protocol"], message: t("publish.fileTransfer.error.plainFtp") }]
        : []),
      ...(values.protocol === "sftp" && extraFor(values).hostKey === undefined
        ? [{ path: ["destination", "host"], message: t("publish.fileTransfer.error.hostKey") }]
        : []),
    ],
    after: (values, form) => {
      const withKey = values.protocol === "sftp" && values.signIn === "key";
      const keyRow = withKey ? (
        <KeyFileRow
          keyFile={keyFile}
          saved={extraFor(values).keepable}
          problem={keyProblem}
          onChoose={() => void chooseKey()}
        />
      ) : undefined;
      const testRow = (
        <TestConnection
          // Only a test of the connection as it is now.
          state={test?.at === connectionOf(values) ? test : undefined}
          onTest={() => {
            // The form first, as Save checks it (#1014): what's missing is marked, and nothing
            // connects. An SFTP host's key the test is to read doesn't stop it.
            const hostKey = t("publish.fileTransfer.error.hostKey");
            if (form.validate((issue) => issue.message !== hostKey).length > 0) return;
            void runTest(values, extraFor(values).hostKey).then((result) => showFor(result, form));
          }}
          onTrust={(hostKey) => {
            setTrusted({ at: connectionOf(values), hostKey });
            void runTest(values, hostKey).then((result) => showFor(result, form));
          }}
        />
      );
      // Test Connection after the sign-in, above More Options: in view as the form opens, with
      // Save and Cancel, in a short window too (#1172). A key file with no passphrase ends the
      // sign-in with its own row.
      const lastSignIn = !withKey ? "password" : keyFile?.encrypted === true ? "passphrase" : "";
      return {
        protocol:
          values.protocol === "ftp" && !plainFtpWarned ? (
            <PlainFtpWarning onAccept={() => setPlainFtpWarned(true)} />
          ) : undefined,
        signIn:
          lastSignIn === "" ? (
            <>
              {keyRow}
              {testRow}
            </>
          ) : (
            keyRow
          ),
        ...(lastSignIn === "" ? {} : { [lastSignIn]: testRow }),
      };
    },
  };

  return (
    <FormPane
      title={t("publish.fileTransfer.title")}
      description={t("publish.fileTransfer.description")}
      confirm={t("publish.fileTransfer.confirm")}
      spec={spec}
      initial={valuesOf(destination, name, webAddress)}
      onSave={(saved) => onSave(saved)}
      refused={refused}
      onBack={onBack}
    />
  );
}

/** Plain FTP's warning (B5), until the person accepts it for this destination. */
function PlainFtpWarning({ onAccept }: { readonly onAccept: () => void }) {
  return (
    <div
      role="alert"
      className="space-y-2 rounded-md border border-warning bg-warning/10 p-3 text-sm"
    >
      <p className="font-medium">{t("publish.plainFtp.title")}</p>
      <p>{t("publish.plainFtp.body")}</p>
      <Button type="button" size="sm" variant="outline" onClick={onAccept}>
        {t("publish.plainFtp.accept")}
      </Button>
    </div>
  );
}

/** The private key file: which one, or why the one chosen can't be used, and a button to choose. */
function KeyFileRow({
  keyFile,
  saved,
  problem,
  onChoose,
}: {
  readonly keyFile: KeyFile | undefined;
  /** The key saved for the destination still applies, until another is chosen. */
  readonly saved: boolean;
  readonly problem: string | undefined;
  readonly onChoose: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button type="button" size="sm" variant="outline" onClick={onChoose}>
        {t("publish.keyFile.choose")}
      </Button>
      <span
        role={problem === undefined ? undefined : "alert"}
        className={problem === undefined ? "text-muted-foreground" : "text-destructive-text"}
      >
        {problem ??
          (keyFile === undefined
            ? t(saved ? "publish.keyFile.saved" : "publish.keyFile.none")
            : t("publish.keyFile.chosen", { name: keyFile.name }))}
      </span>
    </div>
  );
}

/** Test connection: its button, what it found, and an SFTP host's key to trust. */
function TestConnection({
  state,
  onTest,
  onTrust,
}: {
  readonly state: TestState | undefined;
  readonly onTest: () => void;
  readonly onTrust: (hostKey: string) => void;
}) {
  return (
    <div className="space-y-2 pt-2 text-sm">
      {/* Secondary: Save is the form's one primary (#1014). */}
      <Button
        type="button"
        size="sm"
        variant="outline"
        unavailable={state?.status === "testing" && reason("publish.destinations.testing.reason")}
        onClick={onTest}
      >
        {t("publish.test.button")}
      </Button>
      <div role="status" aria-live="polite">
        {state?.status === "testing" && <p>{t("publish.test.testing")}</p>}
        {state?.status === "done" && (
          <p className={state.result.ok ? "text-success" : "text-destructive-text"}>
            {connectionMessage(state.result)}
          </p>
        )}
      </div>
      {state?.status === "host-key" && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="font-medium">
            {t(state.changed ? "publish.hostKey.changedTitle" : "publish.hostKey.title")}
          </p>
          <p className="break-all">
            {t(state.changed ? "publish.hostKey.changedBody" : "publish.hostKey.body", {
              hostKey: state.hostKey,
            })}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => onTrust(state.hostKey)}>
            {t("publish.hostKey.trust")}
          </Button>
        </div>
      )}
    </div>
  );
}
