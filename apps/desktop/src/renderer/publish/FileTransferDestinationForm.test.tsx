// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog, DialogContent } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { FileTransferDestination, FileTransferTrust } from "@webforge/model";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublishApi } from "../../shared/ipc/publish.js";
import { failureContexts, watchLogs } from "../testing/log-watch.test-helper.js";
import { FileTransferDestinationForm, valuesOf } from "./FileTransferDestinationForm.js";

afterEach(cleanup);

/** The form as a step of Publish (#1456): in a dialog, gone after Back. */
function InPublish({ form }: { readonly form: (back: () => void) => ReactNode }) {
  const [shown, setShown] = useState(true);
  return (
    <Dialog open={shown} onOpenChange={(next) => (next ? undefined : setShown(false))}>
      <DialogContent className="flex flex-col sm:max-w-2xl">
        {form(() => setShown(false))}
      </DialogContent>
    </Dialog>
  );
}

const HOST_KEY = "SHA256:nThbg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8";
const KEY_HANDLE = "6f1c2b3a-1111-4222-8333-444455556666";
const OTHER_KEY = "SHA256:AAAAg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8";

/** A publish API whose calls the test sets, each a spy. */
function fakePublish(overrides: Partial<PublishApi> = {}) {
  return {
    testConnection: vi.fn<PublishApi["testConnection"]>(async () => ({ ok: true })),
    readHostKey: vi.fn<PublishApi["readHostKey"]>(async () => ({
      status: "read",
      hostKey: HOST_KEY,
    })),
    chooseKeyFile: vi.fn<PublishApi["chooseKeyFile"]>(async () => ({ status: "cancelled" })),
    ...overrides,
  };
}

/** A field by its label, opening More Options first when it's folded there (#1172). */
function field(name: string): HTMLElement {
  const shown = screen.queryByLabelText(name, { exact: true });
  if (shown !== null) return shown;
  const more = screen.getByRole("button", { name: "More Options" });
  if (more.getAttribute("aria-expanded") === "false") fireEvent.click(more);
  return screen.getByLabelText(name, { exact: true });
}

function setUp(
  destination?: FileTransferDestination,
  publish = fakePublish(),
  trust?: FileTransferTrust,
  webAddress?: string,
) {
  const onSave = vi.fn();
  render(
    <InPublish
      form={(back) => (
        <FileTransferDestinationForm
          destination={destination}
          webAddress={webAddress}
          trust={trust}
          publish={publish}
          onSave={onSave}
          onBack={back}
        />
      )}
    />,
  );
  const user = userEvent.setup({ delay: null });
  const fill = async (name: string, text: string) => {
    await user.clear(field(name));
    await user.type(field(name), text);
  };
  const save = () => user.click(screen.getByRole("button", { name: "Save" }));
  const testConnection = () => user.click(screen.getByRole("button", { name: "Test Connection" }));
  return { onSave, user, field, fill, save, testConnection, publish };
}

describe("a file-transfer publish destination (4.3, F-PB-1, B5)", () => {
  it("asks for the host, user name and password, then Test Connection, the rest folded (#1172)", async () => {
    const { user } = setUp();
    // The form's controls in order, by their labels or their text.
    const asked = () =>
      [...(document.querySelector("form")?.querySelectorAll("input, select, button") ?? [])].map(
        (control) =>
          control.tagName === "BUTTON"
            ? (control.getAttribute("aria-label") ?? control.textContent)
            : (control as HTMLInputElement).labels?.[0]?.textContent,
      );
    expect(asked()).toEqual([
      "Host",
      "User name",
      "Password",
      // Shows what was typed (#1735).
      "Show password",
      "Test Connection",
      "More Options",
      "Back",
      "Save",
    ]);

    await user.click(screen.getByRole("button", { name: "More Options" }));
    expect(asked().slice(6, -2)).toEqual([
      "Control panel",
      "Connection",
      "Port (optional)",
      "Folder",
      "Web address (optional)",
      "Name (optional)",
      "Redirect old addresses on Apache hosts (.htaccess)",
    ]);
  });

  it("writes the password nowhere, shown, hidden, or through a failed test (#1794)", async () => {
    const publish = fakePublish({
      testConnection: vi.fn(async () => ({ ok: false as const, code: "no-encryption" as const })),
    });
    const { user, fill, testConnection } = setUp(undefined, publish);
    const logs = watchLogs();
    await fill("Host", "sftp-only.example.com");
    await fill("User name", "rosa");
    await fill("Password", "test-only-sftp-password-1794");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    await user.click(screen.getByRole("button", { name: "Show password" }));

    await testConnection();
    expect(await screen.findByText(/doesn't offer FTPS/)).toBeTruthy();
    expect(logs.holds("test-only-sftp-password-1794")).toBe(false);
    logs.stop();
  });

  it("shows the folded setting a failed test names, with the focus on it (#1172)", async () => {
    const publish = fakePublish({
      testConnection: vi.fn(async () => ({ ok: false as const, code: "no-encryption" as const })),
    });
    const { fill, testConnection } = setUp(undefined, publish);
    await fill("Host", "sftp-only.example.com");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    expect(screen.queryByLabelText("Connection", { exact: true })).toBeNull();

    await testConnection();
    expect(await screen.findByText(/doesn't offer FTPS/)).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Connection", { exact: true })),
    );
  });

  it("sums up an existing destination's folded settings beside More Options (#1172)", () => {
    setUp({
      protocol: "sftp",
      host: "sftp.rosasbakery.co.uk",
      port: 2222,
      user: "rosa",
      folder: "/site",
      signIn: "password",
      redirectRules: true,
    });
    const more = screen.getByRole("button", { name: "More Options" });
    const summary = document.getElementById(more.getAttribute("aria-describedby") ?? "");
    expect(summary?.textContent).toBe("SFTP · port 2222 · /site · Apache redirects on");
  });

  it("opens More Options to show a problem folded there (#1172)", async () => {
    const { user, fill, save, onSave } = setUp();
    await fill("Host", "ftp.rosasbakery.co.uk");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    await user.clear(field("Folder"));
    await user.click(screen.getByRole("button", { name: "More Options" }));
    expect(screen.queryByLabelText("Folder", { exact: true })).toBeNull();
    await save();

    expect(onSave).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Folder", { exact: true })),
    );
  });

  it("starts with cPanel's folder over FTPS, and saves the settings and the password apart", async () => {
    const { fill, save, onSave, field } = setUp();
    expect((field("Folder") as HTMLInputElement).value).toBe("/public_html");

    await fill("Host", "ftp.rosasbakery.co.uk");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    await fill("Web address (optional)", "https://www.rosasbakery.co.uk");
    await save();

    expect(onSave).toHaveBeenCalledWith({
      // Left unnamed, it is listed by its host.
      name: "ftp.rosasbakery.co.uk",
      destination: {
        protocol: "ftps",
        host: "ftp.rosasbakery.co.uk",
        user: "rosa",
        folder: "/public_html",
        url: "https://www.rosasbakery.co.uk",
      },
      signIn: { password: "test-only-password" },
      trust: {},
    });
  });

  it("leaves redirects for Apache hosts off until turned on, and keeps them on (5.15)", async () => {
    const { user, fill, save, onSave } = setUp();
    const redirects = () =>
      field("Redirect old addresses on Apache hosts (.htaccess)") as HTMLInputElement;
    expect(redirects().checked).toBe(false);

    await fill("Host", "ftp.rosasbakery.co.uk");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    await user.click(redirects());
    await save();

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        destination: expect.objectContaining({ redirectRules: true }),
      }),
    );
    cleanup();

    // Opened again, it shows as on.
    setUp({
      protocol: "ftps",
      host: "ftp.rosasbakery.co.uk",
      user: "rosa",
      folder: "/public_html",
      redirectRules: true,
    });
    expect(redirects().checked).toBe(true);
  });

  it("says a host isn't a host's name or address in its own words", async () => {
    const { fill, save, onSave } = setUp();
    await fill("Host", "192.168.1.");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    await save();

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Use the host's name, such as ftp.example.com.")).toBeTruthy();
  });

  it("fills in Plesk's folder unless one of the person's own is typed", async () => {
    const { user, field, fill } = setUp();

    await user.selectOptions(field("Control panel"), "plesk");
    expect((field("Folder") as HTMLInputElement).value).toBe("/httpdocs");

    await fill("Folder", "/www/shop");
    await user.selectOptions(field("Control panel"), "cpanel");
    expect((field("Folder") as HTMLInputElement).value).toBe("/www/shop");
  });

  it("tests the connection as typed, and words what it found", async () => {
    const publish = fakePublish({
      testConnection: vi.fn(async () => ({ ok: false as const, code: "no-encryption" as const })),
    });
    const { fill, testConnection } = setUp(undefined, publish);
    await fill("Host", "ftp.rosasbakery.co.uk");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");

    await testConnection();

    expect(publish.testConnection).toHaveBeenCalledWith(
      { protocol: "ftps", host: "ftp.rosasbakery.co.uk", user: "rosa", folder: "/public_html" },
      { password: "test-only-password" },
      {},
    );
    expect(await screen.findByText(/doesn't offer FTPS/)).toBeTruthy();
  });

  it("checks the form before Test Connection: what's missing is marked and focused, and nothing connects (#1014)", async () => {
    const { field, testConnection, publish } = setUp();
    await testConnection();

    expect(publish.testConnection).not.toHaveBeenCalled();
    expect(publish.readHostKey).not.toHaveBeenCalled();
    // Each field says what to type, by name.
    expect(screen.getByText("Enter your host's address, such as ftp.example.com.")).toBeTruthy();
    expect(screen.getByText("Enter the user name your host gave you.")).toBeTruthy();
    expect(screen.getByText("Type the password.")).toBeTruthy();
    expect(field("Host").getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(field("Host")));
    // Not a Save: the note about saving isn't shown.
    expect(screen.queryByText(/before they can be saved/)).toBeNull();
    expect(
      screen.queryByText(
        "The connection didn't work. Check the host, user name and password, then try again.",
      ),
    ).toBeNull();
  });

  it("names an emptied folder in its own words (#1014)", async () => {
    const { user, field, save } = setUp();
    await user.clear(field("Folder"));
    await save();
    expect(
      screen.getByText("Enter the folder your host serves your site from, such as /public_html."),
    ).toBeTruthy();
  });

  it("starts a new destination at the site's web address, from Site Settings (#1014)", () => {
    const { field } = setUp(undefined, undefined, undefined, "https://www.rosasbakery.co.uk");
    expect((field("Web address (optional)") as HTMLInputElement).value).toBe(
      "https://www.rosasbakery.co.uk",
    );
  });

  it("warns once before plain FTP, and remembers it for the destination on this computer (S2)", async () => {
    const plain: FileTransferDestination = {
      protocol: "ftp",
      host: "ftp.rosasbakery.co.uk",
      user: "rosa",
      folder: "/httpdocs",
    };
    const { user, fill, save, onSave, testConnection, publish } = setUp(plain);
    expect(screen.getByRole("alert").textContent).toContain("Plain FTP isn't encrypted");

    await fill("Password", "test-only-password");
    await save();
    expect(onSave).not.toHaveBeenCalled();
    // Nor tested, sending the password unencrypted, until the warning is read (#1014).
    await testConnection();
    expect(publish.testConnection).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Use Plain FTP Anyway" }));
    expect(screen.queryByText("Plain FTP isn't encrypted")).toBeNull();
    await save();
    // Remembered with what this computer trusts, never in the site's settings.
    expect(onSave).toHaveBeenCalledWith({
      name: plain.host,
      destination: plain,
      signIn: { password: "test-only-password" },
      trust: { plainFtpWarned: true },
    });

    // Opened again with it, it doesn't warn.
    cleanup();
    setUp(plain, undefined, { plainFtpWarned: true });
    expect(screen.queryByText("Plain FTP isn't encrypted")).toBeNull();
  });

  it("trusts an SFTP host's key the first time, then tests with it", async () => {
    const { user, field, fill, save, onSave, testConnection, publish } = setUp();
    await user.selectOptions(field("Connection"), "sftp");
    await fill("Host", "sftp.rosasbakery.co.uk");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    await fill("Folder", "/home/rosa/public_html");

    // Not saved until the host's key is trusted.
    await save();
    expect(onSave).not.toHaveBeenCalled();

    await testConnection();
    expect(publish.testConnection).not.toHaveBeenCalled();
    expect(await screen.findByText(HOST_KEY, { exact: false })).toBeTruthy();
    // The key the test reads isn't a problem with the form while it's read (#1014).
    expect(screen.queryByText("Test the connection to check this host first.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Trust This Host" }));

    expect(await screen.findByText(/Connected/)).toBeTruthy();
    expect(publish.testConnection).toHaveBeenCalledWith(
      expect.objectContaining({ protocol: "sftp", signIn: "password" }),
      { password: "test-only-password" },
      { hostKey: HOST_KEY },
    );
    await save();
    // The key is trusted on this computer, never written into the site's settings (S2).
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        destination: expect.not.objectContaining({ hostKey: expect.anything() }),
        trust: { hostKey: HOST_KEY },
      }),
    );

    // Another host is another connection: its key isn't trusted.
    onSave.mockClear();
    await fill("Host", "sftp.example.com");
    await save();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows a changed SFTP host key, to trust only knowingly", async () => {
    const publish = fakePublish({
      testConnection: vi.fn(async () => ({ ok: false as const, code: "untrusted-host" as const })),
      readHostKey: vi.fn(async () => ({ status: "read" as const, hostKey: OTHER_KEY })),
    });
    const { fill, testConnection } = setUp(
      {
        protocol: "sftp",
        host: "sftp.rosasbakery.co.uk",
        user: "rosa",
        folder: "/site",
        signIn: "password",
      },
      publish,
      { hostKey: HOST_KEY },
    );
    await fill("Password", "test-only-password");

    await testConnection();

    expect(await screen.findByText("The host's key has changed")).toBeTruthy();
    expect(screen.getByText(OTHER_KEY, { exact: false })).toBeTruthy();
  });

  it("signs in to SFTP with a key file and its passphrase", async () => {
    const publish = fakePublish({
      chooseKeyFile: vi.fn(async () => ({
        status: "chosen" as const,
        name: "id_ed25519",
        encrypted: true,
        handle: KEY_HANDLE,
      })),
    });
    const { user, field, fill, save, onSave } = setUp(
      {
        protocol: "sftp",
        host: "sftp.rosasbakery.co.uk",
        user: "rosa",
        folder: "/site",
        signIn: "password",
      },
      publish,
      { hostKey: HOST_KEY },
    );
    await user.click(screen.getByRole("radio", { name: "A private key file" }));
    expect(screen.queryByLabelText("Password")).toBeNull();
    await save();
    expect(onSave).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Choose Key File…" }));
    expect(await screen.findByText("Using “id_ed25519”")).toBeTruthy();
    const logs = watchLogs();
    await fill("Key passphrase", "test-only-passphrase");
    // Its button says what it shows (#1794); shown and hidden, the passphrase is written nowhere.
    const passphrase = screen.getByRole("button", { name: "Show passphrase" });
    await user.click(passphrase);
    await user.click(passphrase);
    await save();
    expect(logs.holds("test-only-passphrase")).toBe(false);
    logs.stop();

    expect(onSave).toHaveBeenCalledWith({
      name: "sftp.rosasbakery.co.uk",
      destination: expect.objectContaining({ signIn: "key" }),
      // The key's handle: its text stays in the main process.
      signIn: { keyHandle: KEY_HANDLE, passphrase: "test-only-passphrase" },
      trust: { hostKey: HOST_KEY },
    });
    expect(field("Key passphrase").getAttribute("type")).toBe("password");
  });

  it("shows a saved key as saved, with no file name to show", () => {
    render(
      <InPublish
        form={(back) => (
          <FileTransferDestinationForm
            destination={{
              protocol: "sftp",
              host: "sftp.rosasbakery.co.uk",
              user: "rosa",
              folder: "/site",
              signIn: "key",
            }}
            savedSignIn
            trust={{ hostKey: HOST_KEY }}
            publish={fakePublish()}
            onSave={vi.fn()}
            onBack={back}
          />
        )}
      />,
    );

    expect(screen.getByText("Using your saved key.")).toBeTruthy();
  });

  it("says why a chosen file isn't a key", async () => {
    const publish = fakePublish({
      chooseKeyFile: vi.fn(async () => ({
        status: "failed" as const,
        reason: "not-a-key" as const,
      })),
    });
    const { user, field } = setUp(undefined, publish);
    await user.selectOptions(field("Connection"), "sftp");
    await user.click(screen.getByRole("radio", { name: "A private key file" }));
    await user.click(screen.getByRole("button", { name: "Choose Key File…" }));

    expect((await screen.findByRole("alert")).textContent).toContain("isn't a private key");
  });

  it("keeps an edited destination's own web address, never the site's (#1014)", () => {
    const destination: FileTransferDestination = {
      protocol: "ftps",
      host: "ftp.rosasbakery.co.uk",
      user: "rosa",
      folder: "/public_html",
    };
    expect(valuesOf(destination, "Rosa's", "https://www.rosasbakery.co.uk").url).toBe("");
    expect(valuesOf(undefined, "", "https://www.rosasbakery.co.uk").url).toBe(
      "https://www.rosasbakery.co.uk",
    );
  });

  it("reads a destination back into the form, never its password", () => {
    expect(
      valuesOf(
        { protocol: "ftps", host: "h.example", port: 990, user: "u", folder: "/httpdocs" },
        "Shop",
      ),
    ).toMatchObject({
      name: "Shop",
      preset: "plesk",
      port: "990",
      password: "",
      signIn: "password",
    });
  });

  it("names the destination as typed", async () => {
    const { fill, save, onSave } = setUp();
    await fill("Name (optional)", "  My shop  ");
    await fill("Host", "ftp.rosasbakery.co.uk");
    await fill("User name", "rosa");
    await fill("Password", "test-only-password");
    await save();

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: "My shop" }));
  });

  it("marks the password optional only while the saved one still applies (#1757)", async () => {
    const saved: FileTransferDestination = {
      protocol: "sftp",
      host: "sftp.rosasbakery.co.uk",
      user: "rosa",
      folder: "/site",
      signIn: "password",
    };
    render(
      <InPublish
        form={(back) => (
          <FileTransferDestinationForm
            destination={saved}
            name="Live"
            savedSignIn
            trust={{ hostKey: HOST_KEY }}
            publish={fakePublish()}
            onSave={vi.fn()}
            onBack={back}
          />
        )}
      />,
    );
    const user = userEvent.setup({ delay: null });
    // Left empty, the saved one is kept: the label says it may be.
    expect(screen.getByLabelText("Password (optional)", { exact: true })).toBeTruthy();

    // Another user: the saved password no longer applies, and one is needed.
    const name = screen.getByLabelText("User name", { exact: true });
    await user.clear(name);
    await user.type(name, "baker");
    expect(screen.queryByLabelText("Password (optional)", { exact: true })).toBeNull();
    expect(screen.getByLabelText("Password", { exact: true })).toBeTruthy();
  });

  it("keeps a saved password left empty, while the host, user and key are the same (S2)", async () => {
    const saved: FileTransferDestination = {
      protocol: "sftp",
      host: "sftp.rosasbakery.co.uk",
      user: "rosa",
      folder: "/site",
      signIn: "password",
    };
    const testSaved = vi.fn(async () => ({ ok: true as const }));
    const onSave = vi.fn();
    const publish = fakePublish();
    render(
      <InPublish
        form={(back) => (
          <FileTransferDestinationForm
            destination={saved}
            name="Live"
            savedSignIn
            trust={{ hostKey: HOST_KEY }}
            publish={publish}
            testSaved={testSaved}
            onSave={onSave}
            onBack={back}
          />
        )}
      />,
    );
    const user = userEvent.setup({ delay: null });
    expect(screen.getByText(/Leave it empty to keep it/)).toBeTruthy();

    // Tested with the saved password, which the renderer never has.
    await user.click(screen.getByRole("button", { name: "Test Connection" }));
    expect(await screen.findByText(/connected/i)).toBeTruthy();
    expect(testSaved).toHaveBeenCalledWith(saved, { hostKey: HOST_KEY });
    expect(publish.testConnection).not.toHaveBeenCalled();

    await user.clear(field("Folder"));
    await user.type(field("Folder"), "/shop");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Live", signIn: { keep: true } }),
    );

    // Another host: the password is typed again.
    onSave.mockClear();
    await user.clear(field("Host"));
    await user.type(field("Host"), "evil.example");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("the file-transfer form's lists, each value labelled by its key (#2586)", () => {
  /** A select's options, as value and words. */
  const choices = (select: HTMLElement) =>
    [...select.querySelectorAll("option")].map((option) => [option.value, option.textContent]);

  it("offers the control panels and the connections, in order", () => {
    setUp();
    expect(choices(field("Control panel"))).toEqual([
      ["cpanel", "cPanel"],
      ["plesk", "Plesk"],
      ["other", "Another, or I don't know"],
    ]);
    expect(choices(field("Connection"))).toEqual([
      ["ftps", "FTPS (encrypted)"],
      ["sftp", "SFTP (encrypted)"],
      ["ftp", "FTP (not encrypted)"],
    ]);
  });

  it.each([
    ["password", "A password"],
    ["key", "A private key file"],
  ] as const)(
    "offers a password or a private key file to sign in over SFTP, %s as %s",
    (signIn, words) => {
      setUp(
        {
          protocol: "sftp",
          host: "sftp.rosasbakery.co.uk",
          user: "rosa",
          folder: "/site",
          signIn,
        },
        fakePublish(),
        { hostKey: HOST_KEY },
      );
      const group = screen.getByRole("radiogroup", { name: "Sign in with" });
      // Each radio found by its words is the group's radio in that place, and a destination's
      // `signIn` picks the radio with its words: the value, order and words of each.
      const named = ["A password", "A private key file"].map((name) =>
        within(group).getByRole("radio", { name }),
      );
      expect(within(group).getAllByRole("radio")).toEqual(named);
      expect(
        named
          .filter((radio) => radio.getAttribute("aria-checked") === "true")
          .map((radio) => radio.textContent),
      ).toEqual([words]);
    },
  );
});

describe("the file-transfer form when main can't be asked (#3138)", () => {
  const gone = async () => Promise.reject(new Error("IPC failed"));

  it("says a test of the connection failed, and logs it", async () => {
    const { fill, testConnection } = setUp(undefined, fakePublish({ testConnection: gone }));
    const { logged, stop } = failureContexts();
    await fill("Host", "ftp.example.com");
    await fill("User name", "rosa");
    await fill("Password", "test-only");
    await testConnection();
    expect(await screen.findByText(t("publish.test.failed"))).toBeTruthy();
    expect(logged).toEqual(["publish.testConnection"]);
    stop();
  });

  it("says a key file couldn't be read", async () => {
    const { user } = setUp(
      { protocol: "sftp", host: "sftp.example.com", user: "rosa", folder: "/site", signIn: "key" },
      fakePublish({ chooseKeyFile: gone }),
      { hostKey: HOST_KEY },
    );
    await user.click(screen.getByRole("button", { name: /Key File/ }));
    expect(await screen.findByText(t("publish.keyFile.unreadable"))).toBeTruthy();
  });
});
