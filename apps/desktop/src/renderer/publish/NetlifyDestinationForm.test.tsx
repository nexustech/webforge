// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog, DialogContent } from "@webforge/editor-ui";
import { describedText } from "@webforge/test-utils";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchLogs } from "../testing/log-watch.test-helper.js";
import {
  type NetlifyDestinationApi,
  NetlifyDestinationForm,
  type NetlifyDestinationFormProps,
  type NetlifySite,
} from "./NetlifyDestinationForm.js";

afterEach(cleanup);

/**
 * The form as a step of Publish (#1456): in a dialog, gone after Back, or after Esc or the X
 * close the dialog.
 */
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

/** The form in Publish, drawn again with other `props`. */
function Form(
  props: Pick<NetlifyDestinationFormProps, "netlify"> & Partial<NetlifyDestinationFormProps>,
) {
  return (
    <InPublish
      form={(back) => <NetlifyDestinationForm onSave={() => undefined} onBack={back} {...props} />}
    />
  );
}

const HANDLE = "8d2c1f0e-1111-4222-8333-444455556666";
const SAVED = "c0ffee00-1111-4222-8333-444455556666";
const SHOP: NetlifySite = {
  id: "3d3f0a5e-1111-4222-8333-444455556666",
  name: "rosas-bakery",
  url: "https://rosas-bakery.netlify.app",
};
const STAGING: NetlifySite = {
  id: "7a1b2c3d-1111-4222-8333-444455556666",
  name: "rosas-staging",
  url: "https://rosas-staging.netlify.app",
};

/** A Netlify the test sets: each call a spy, with two sites. */
function fakeNetlify(overrides: Partial<NetlifyDestinationApi> = {}) {
  return {
    canSignIn: false,
    signIn: vi.fn<NetlifyDestinationApi["signIn"]>(async () => ({
      status: "signed-in",
      handle: HANDLE,
    })),
    cancelSignIn: vi.fn(async () => undefined),
    forgetSignIn: vi.fn(),
    signInWithToken: vi.fn<NetlifyDestinationApi["signInWithToken"]>(async () => ({
      status: "signed-in",
      handle: HANDLE,
    })),
    sites: vi.fn<NetlifyDestinationApi["sites"]>(async () => ({
      status: "listed",
      sites: [SHOP, STAGING],
    })),
    // Staging's visitors must log in to Netlify.
    checkAccess: vi.fn<NetlifyDestinationApi["checkAccess"]>(async (_account, siteId) => ({
      status: "checked",
      protected: siteId === STAGING.id,
    })),
    ...overrides,
  };
}

function setUp(netlify = fakeNetlify(), editing?: NetlifyDestinationFormProps["editing"]) {
  const onSave = vi.fn();
  render(
    <InPublish
      form={(back) => (
        <NetlifyDestinationForm
          netlify={netlify}
          {...(editing === undefined ? {} : { editing })}
          onSave={onSave}
          onBack={back}
        />
      )}
    />,
  );
  const user = userEvent.setup({ delay: null });
  /** Back to the list, discarding what changed when it asks. */
  const back = async () => {
    await user.click(screen.getByRole("button", { name: "Back" }));
    const discard = screen.queryByRole("button", { name: "Discard" });
    if (discard !== null) await user.click(discard);
  };
  const field = (name: string) => screen.getByLabelText(name, { exact: true });
  const save = () => user.click(screen.getByRole("button", { name: "Save" }));
  const connect = async (token: string) => {
    await user.type(field("Personal access token"), token);
    await user.click(screen.getByRole("button", { name: "Connect" }));
  };
  return { netlify, onSave, user, field, save, connect, back };
}

describe("a Netlify publish destination (4.4b, F-PB-1)", () => {
  it("connects with a pasted token, lists the account's sites, and saves the one chosen", async () => {
    const { netlify, onSave, user, save, connect } = setUp();
    // Nothing to save before signing in.
    await save();
    expect(
      await screen.findByText("Sign in to Netlify, or paste a token and choose Connect."),
    ).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    // With no token, Connect is off and says why to the keyboard too (#1677).
    const connectButton = screen.getByRole("button", { name: "Connect" });
    expect(connectButton.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(connectButton)).toBe("No token yet: paste yours first.");
    await user.click(connectButton);
    expect(netlify.signInWithToken).not.toHaveBeenCalled();

    await connect(" nfp_secret-token ");
    expect(netlify.signInWithToken).toHaveBeenCalledWith("nfp_secret-token");
    expect(await screen.findByText("Signed in to Netlify.")).toBeTruthy();
    expect(netlify.sites).toHaveBeenCalledWith({ handle: HANDLE });
    await user.selectOptions(await screen.findByLabelText("Netlify site"), SHOP.id);
    await save();

    // Named for its site when left unnamed; its sign-in by the handle main holds it under.
    expect(onSave).toHaveBeenCalledWith({
      name: "rosas-bakery",
      site: SHOP,
      signIn: { handle: HANDLE },
    });
  });

  it("shows the token typed on request, and writes it nowhere (#1735, #1794)", async () => {
    const { user } = setUp();
    const logs = watchLogs();
    const token = screen.getByLabelText<HTMLInputElement>("Personal access token");
    await user.type(token, "test-only-token-1794");
    expect(token.type).toBe("password");

    await user.click(screen.getByRole("button", { name: "Show token" }));
    expect(token.type).toBe("text");
    await user.click(screen.getByRole("button", { name: "Show token" }));
    expect(token.type).toBe("password");
    expect(logs.holds("test-only-token-1794")).toBe(false);
    logs.stop();
  });

  it("offers Sign In with Netlify only once the app can, and signs in in the browser", async () => {
    setUp();
    expect(screen.queryByRole("button", { name: "Sign In with Netlify" })).toBeNull();
    cleanup();

    const { netlify, user } = setUp(fakeNetlify({ canSignIn: true }));
    await user.click(screen.getByRole("button", { name: "Sign In with Netlify" }));

    expect(netlify.signIn).toHaveBeenCalled();
    expect(await screen.findByText("Signed in to Netlify.")).toBeTruthy();
  });

  it("can stop waiting for the browser, saying nothing more when it's cancelled", async () => {
    // The browser's sign-in waits until it's cancelled, which answers it.
    let answer: (result: Awaited<ReturnType<NetlifyDestinationApi["signIn"]>>) => void = () =>
      undefined;
    const signIn = vi.fn<NetlifyDestinationApi["signIn"]>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const cancelSignIn = vi.fn(async () => answer({ status: "failed", reason: "cancelled" }));
    const netlify = fakeNetlify({ canSignIn: true, signIn, cancelSignIn });
    const { user } = setUp(netlify);
    await user.click(screen.getByRole("button", { name: "Sign In with Netlify" }));
    expect(
      await screen.findByText(
        "Approve Webforge in the browser page that opened, then come back here.",
      ),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancel Sign-In" }));

    expect(cancelSignIn).toHaveBeenCalled();
    await screen.findByRole("button", { name: "Sign In with Netlify" });
    expect(
      screen.queryByText("Signing in was cancelled. Sign in again, or paste a token instead."),
    ).toBeNull();
    expect(screen.queryByText(/Approve Webforge/)).toBeNull();
  });

  it("says when a sign-in couldn't be cancelled, still waiting, and can be asked again (#3138)", async () => {
    const cancelSignIn = vi.fn(async () => Promise.reject(new Error("IPC failed")));
    const signIn = vi.fn<NetlifyDestinationApi["signIn"]>(() => new Promise(() => undefined));
    const { user } = setUp(fakeNetlify({ canSignIn: true, signIn, cancelSignIn }));
    await user.click(screen.getByRole("button", { name: "Sign In with Netlify" }));
    await user.click(await screen.findByRole("button", { name: "Cancel Sign-In" }));

    const said = "Webforge couldn't cancel the sign-in. Try Cancel Sign-In again.";
    expect(await screen.findByText(said)).toBeTruthy();
    expect(screen.getByText(/Approve Webforge/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel Sign-In" }));
    expect(cancelSignIn).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(said)).toBeTruthy();
  });

  it("reads the sites again when a new one may have been made (#3138)", async () => {
    const netlify = fakeNetlify();
    const form = (props: Pick<NetlifyDestinationFormProps, "refused" | "unsureSites"> = {}) => (
      <Form netlify={netlify} {...props} />
    );
    const { rerender } = render(form());
    const user = userEvent.setup({ delay: null });
    await user.type(screen.getByLabelText("Personal access token"), "nfp_token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await screen.findByLabelText("Netlify site");
    expect(netlify.sites).toHaveBeenCalledTimes(1);
    rerender(form({ refused: { message: "Not saved." } }));
    expect(netlify.sites).toHaveBeenCalledTimes(1);
    rerender(form({ refused: { message: "It may be there." }, unsureSites: 1 }));
    await waitFor(() => expect(netlify.sites).toHaveBeenCalledTimes(2));
    await screen.findByLabelText("Netlify site");
    // Refused for something else next: the picker stays, with nothing read.
    rerender(form({ refused: { message: "Another has that name." }, unsureSites: 1 }));
    expect(screen.getByLabelText("Netlify site")).toBeTruthy();
    expect(netlify.sites).toHaveBeenCalledTimes(2);
  });

  it("keeps the picker while the sites are read again, and makes no new site until they are (#3138)", async () => {
    let answer: (sites: Awaited<ReturnType<NetlifyDestinationApi["sites"]>>) => void = () =>
      undefined;
    const waits = () =>
      new Promise<Awaited<ReturnType<NetlifyDestinationApi["sites"]>>>((resolve) => {
        answer = resolve;
      });
    const netlify = fakeNetlify({
      sites: vi
        .fn<NetlifyDestinationApi["sites"]>(waits)
        .mockResolvedValueOnce({ status: "listed", sites: [SHOP] }),
    });
    const onSave = vi.fn();
    const form = (props: Pick<NetlifyDestinationFormProps, "refused" | "unsureSites"> = {}) => (
      <Form netlify={netlify} onSave={onSave} {...props} />
    );
    const { rerender } = render(form());
    const user = userEvent.setup({ delay: null });
    const save = () => user.click(screen.getByRole("button", { name: "Save" }));
    await user.type(screen.getByLabelText("Personal access token"), "nfp_token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await user.selectOptions(await screen.findByLabelText("Netlify site"), "new");
    await user.type(screen.getByLabelText("New site's name (optional)"), "rosas-shop");
    await save();
    expect(onSave).toHaveBeenCalledTimes(1);

    /** What the person chose and typed is still on screen, and Save makes nothing. */
    const kept = async (why: string) => {
      expect(screen.getByLabelText<HTMLSelectElement>("Netlify site").value).toBe("new");
      expect(screen.getByLabelText<HTMLInputElement>("New site's name (optional)").value).toBe(
        "rosas-shop",
      );
      await save();
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(describedText(screen.getByRole("button", { name: "Save" }))).toContain(why);
      expect(screen.getByText("Look for it under Netlify site.")).toBeTruthy();
    };
    // Under way.
    rerender(form({ refused: { message: "Look for it under Netlify site." }, unsureSites: 1 }));
    await waitFor(() => expect(netlify.sites).toHaveBeenCalledTimes(2));
    await kept("Getting your Netlify sites: wait until they're listed.");
    // Failed: said, and brought into view, and Try Again reads them again.
    const scrolled = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    await act(async () => answer({ status: "failed", reason: "timeout" }));
    expect(screen.getByText("Your Netlify sites couldn't be read. Try again.")).toBeTruthy();
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
    expect(
      (scrolled.mock.instances[0] as unknown as HTMLElement).contains(
        screen.getByRole("button", { name: "Try Again" }),
      ),
    ).toBe(true);
    scrolled.mockRestore();
    await kept("Your Netlify sites couldn't be read: choose Try Again first.");
    await user.click(screen.getByRole("button", { name: "Try Again" }));
    expect(netlify.sites).toHaveBeenCalledTimes(3);
    // The button stays while they're read, so the focus does too.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Try Again" }));
    await kept("Getting your Netlify sites: wait until they're listed.");
    // Read: the new site is in the list, and Save works again.
    await act(async () => answer({ status: "listed", sites: [SHOP, STAGING] }));
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(screen.getByRole("option", { name: /rosas-staging/ })).toBeTruthy();
    await save();
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it.each(["signed-out", "unauthorized"] as const)(
    "asks to sign in again, not to try again, once the sign-in isn't taken: %s (#3138)",
    async (why) => {
      const netlify = fakeNetlify({
        sites: vi
          .fn<NetlifyDestinationApi["sites"]>(async () => ({ status: "failed", reason: why }))
          .mockResolvedValueOnce({ status: "listed", sites: [SHOP] }),
      });
      const { rerender } = render(<Form netlify={netlify} />);
      const user = userEvent.setup({ delay: null });
      await user.type(screen.getByLabelText("Personal access token"), "nfp_token");
      await user.click(screen.getByRole("button", { name: "Connect" }));
      await user.selectOptions(await screen.findByLabelText("Netlify site"), "new");
      expect(screen.getByText("Signed in to Netlify.")).toBeTruthy();
      rerender(<Form netlify={netlify} unsureSites={1} />);
      await waitFor(() =>
        expect(describedText(screen.getByRole("button", { name: "Save" }))).toContain(
          "Netlify no longer takes this sign-in: sign in to Netlify again first.",
        ),
      );
      expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
      // Nor does it still say it's signed in, over a line that says it isn't.
      expect(screen.queryByText("Signed in to Netlify.")).toBeNull();
    },
  );

  it("offers Try Again only for the read it was pressed for (#3138)", async () => {
    const listed = { status: "listed", sites: [SHOP] } as const;
    const netlify = fakeNetlify({
      sites: vi
        .fn<NetlifyDestinationApi["sites"]>(() => new Promise(() => undefined))
        .mockResolvedValueOnce({ status: "failed", reason: "timeout" })
        .mockResolvedValueOnce(listed),
    });
    const { rerender } = render(<Form netlify={netlify} />);
    const user = userEvent.setup({ delay: null });
    await user.type(screen.getByLabelText("Personal access token"), "nfp_token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await user.click(await screen.findByRole("button", { name: "Try Again" }));
    await screen.findByLabelText("Netlify site");
    rerender(<Form netlify={netlify} unsureSites={1} />);
    await waitFor(() => expect(netlify.sites).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
  });

  it("saves to a site there already while the sites can't be read again (#3138)", async () => {
    const sites = vi
      .fn<NetlifyDestinationApi["sites"]>(async () => ({ status: "failed", reason: "timeout" }))
      .mockResolvedValueOnce({ status: "listed", sites: [SHOP] });
    const netlify = fakeNetlify({ sites });
    const onSave = vi.fn();
    const form = (props: Pick<NetlifyDestinationFormProps, "refused" | "unsureSites"> = {}) => (
      <Form netlify={netlify} onSave={onSave} {...props} />
    );
    const { rerender } = render(form());
    const user = userEvent.setup({ delay: null });
    await user.type(screen.getByLabelText("Personal access token"), "nfp_token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await screen.findByLabelText("Netlify site");
    rerender(form({ refused: { message: "It may be there." }, unsureSites: 1 }));
    await screen.findByRole("button", { name: "Try Again" });
    await user.selectOptions(screen.getByLabelText("Netlify site"), SHOP.id);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({
      name: SHOP.name,
      site: SHOP,
      signIn: { handle: HANDLE },
    });
  });

  it("makes a new site, named or left for Netlify to name", async () => {
    const { onSave, user, field, save, connect } = setUp();
    await connect("nfp_token");
    await user.selectOptions(await screen.findByLabelText("Netlify site"), "new");
    await user.type(field("New site's name (optional)"), " rosas-shop ");
    await user.type(field("Name (optional)"), "The shop");
    await save();

    expect(onSave).toHaveBeenCalledWith({
      name: "The shop",
      site: { create: "rosas-shop" },
      signIn: { handle: HANDLE },
    });
  });

  it("lets go of a sign-in it made when it goes, but not one saved for the destination", async () => {
    const { netlify, connect, back } = setUp();
    await connect("nfp_token");
    await screen.findByText("Signed in to Netlify.");
    await back();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(netlify.forgetSignIn).toHaveBeenCalledWith(HANDLE);
    cleanup();

    // Esc closing Publish lets it go too (#1456).
    const closing = setUp();
    await closing.connect("nfp_token");
    await screen.findByText("Signed in to Netlify.");
    await closing.user.keyboard("{Escape}");
    await closing.user.click(screen.getByRole("button", { name: "Discard" }));
    expect(closing.netlify.forgetSignIn).toHaveBeenCalledWith(HANDLE);
    cleanup();

    const editing = setUp(fakeNetlify(), {
      id: SAVED,
      name: "Shop",
      siteId: SHOP.id,
      signedIn: true,
    });
    await screen.findByLabelText("Netlify site");
    await editing.user.keyboard("{Escape}");
    expect(editing.netlify.forgetSignIn).not.toHaveBeenCalled();
  });

  it("stops a browser sign-in when it goes, and lets go of one that ends after (#826 review)", async () => {
    // Approved in the browser just as the form is cancelled: the answer comes after.
    let answer: (result: Awaited<ReturnType<NetlifyDestinationApi["signIn"]>>) => void = () =>
      undefined;
    const signIn = vi.fn<NetlifyDestinationApi["signIn"]>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { netlify, user, back } = setUp(fakeNetlify({ canSignIn: true, signIn }));
    await user.click(screen.getByRole("button", { name: "Sign In with Netlify" }));
    await screen.findByRole("button", { name: "Cancel Sign-In" });

    await back();
    expect(netlify.cancelSignIn).toHaveBeenCalled();
    answer({ status: "signed-in", handle: HANDLE });

    await waitFor(() => expect(netlify.forgetSignIn).toHaveBeenCalledWith(HANDLE));
  });

  it("says Netlify may keep a new site private until it's made public (#826 review)", async () => {
    const { user, connect } = setUp();
    await connect("nfp_token");
    expect(screen.queryByText(/choose Make public/)).toBeNull();
    await user.selectOptions(await screen.findByLabelText("Netlify site"), "new");
    expect(screen.getByText(/Netlify may keep a new site private/)).toBeTruthy();
    // A note, not the warning a protected site gets.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lets go of the sign-in before when it signs in again (#826 review)", async () => {
    const OTHER = "1a2b3c4d-1111-4222-8333-444455556666";
    const signInWithToken = vi
      .fn<NetlifyDestinationApi["signInWithToken"]>()
      .mockResolvedValueOnce({ status: "signed-in", handle: HANDLE })
      .mockResolvedValueOnce({ status: "signed-in", handle: OTHER });
    const { netlify, user, field, connect } = setUp(fakeNetlify({ signInWithToken }));
    await connect("nfp_first");
    await screen.findByLabelText("Netlify site");
    expect(netlify.forgetSignIn).not.toHaveBeenCalled();

    await user.clear(field("Personal access token"));
    await connect("nfp_second");

    await waitFor(() => expect(netlify.sites).toHaveBeenLastCalledWith({ handle: OTHER }));
    expect(netlify.forgetSignIn).toHaveBeenCalledWith(HANDLE);
    expect(netlify.forgetSignIn).not.toHaveBeenCalledWith(OTHER);
  });

  it("asks for a site once signed in", async () => {
    const { onSave, save, connect } = setUp();
    await connect("nfp_token");
    await screen.findByLabelText("Netlify site");
    await save();

    expect(await screen.findByText("Choose a Netlify site, or a new one.")).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps the sign-in saved for the destination it edits, listing its sites with it", async () => {
    const { netlify, onSave, save } = setUp(fakeNetlify(), {
      id: SAVED,
      name: "Rosa's shop",
      siteId: SHOP.id,
      signedIn: true,
    });

    expect(netlify.sites).toHaveBeenCalledWith({ saved: SAVED });
    const picker = (await screen.findByLabelText("Netlify site")) as HTMLSelectElement;
    expect(picker.value).toBe(SHOP.id);
    await save();

    expect(onSave).toHaveBeenCalledWith({
      name: "Rosa's shop",
      site: SHOP,
      signIn: { keep: true },
    });
    expect(netlify.signInWithToken).not.toHaveBeenCalled();
  });

  it("warns that visitors must log in for a site with visitor access on (ADR 0006)", async () => {
    const { user, connect } = setUp();
    await connect("nfp_token");
    await user.selectOptions(await screen.findByLabelText("Netlify site"), SHOP.id);
    expect(screen.queryByText("Visitors have to sign in to see this site")).toBeNull();

    await user.selectOptions(screen.getByLabelText("Netlify site"), STAGING.id);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Visitors have to sign in to see this site",
    );
  });

  it("logs a sign-in whose call fails, by its code and never the token (#1971)", async () => {
    const logs = watchLogs();
    const failing = setUp(
      fakeNetlify({
        signInWithToken: vi.fn(async (token: string) => {
          throw new Error(`rejected ${token}`);
        }),
      }),
    );
    await failing.connect("nfp_test-only-1971");
    await waitFor(() => expect(logs.holds("publish.netlify.signIn")).toBe(true));
    expect(logs.holds("nfp_test-only-1971")).toBe(false);
    expect(failing.netlify.sites).not.toHaveBeenCalled();
    logs.stop();
  });

  it("says why it couldn't sign in or list the sites, in Test Connection's words", async () => {
    const refused = setUp(
      fakeNetlify({
        signInWithToken: vi.fn(async () => ({ status: "failed", reason: "unauthorized" }) as const),
      }),
    );
    await refused.connect("nfp_wrong");
    expect(
      await screen.findByText(
        "Netlify didn't accept the sign-in. Check the token, or make a new one on Netlify.",
      ),
    ).toBeTruthy();
    expect(refused.netlify.sites).not.toHaveBeenCalled();
    cleanup();

    const offline = setUp(
      fakeNetlify({
        sites: vi.fn(async () => ({ status: "failed", reason: "network" }) as const),
      }),
    );
    await offline.connect("nfp_token");
    expect((await screen.findByRole("alert")).textContent).toContain("Netlify couldn't be reached");
  });

  it("says it's getting the sites while they're read, then lists them (#2009)", async () => {
    const read = Promise.withResolvers<Awaited<ReturnType<NetlifyDestinationApi["sites"]>>>();
    const { connect } = setUp(fakeNetlify({ sites: vi.fn(() => read.promise) }));
    // Before signing in, nothing is read, and nothing says so.
    expect(screen.queryByText("Getting your Netlify sites…")).toBeNull();
    await connect("nfp_token");
    expect(await screen.findByText("Getting your Netlify sites…")).toBeTruthy();
    expect(screen.queryByLabelText("Netlify site")).toBeNull();

    read.resolve({ status: "listed", sites: [SHOP] });
    expect(await screen.findByLabelText("Netlify site")).toBeTruthy();
    expect(screen.queryByText("Getting your Netlify sites…")).toBeNull();
  });

  it("logs a sites list or access check whose call fails, and says only the list's (#2009)", async () => {
    const logs = watchLogs();
    const unlisted = setUp(
      fakeNetlify({
        sites: vi.fn(async () => {
          throw new Error("No answer");
        }),
      }),
    );
    await unlisted.connect("nfp_token");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Netlify didn't answer as expected. Try again.",
    );
    await waitFor(() => expect(logs.holds("publish.netlify.sites")).toBe(true));
    cleanup();

    const unchecked = setUp(
      fakeNetlify({
        checkAccess: vi.fn(async () => {
          throw new Error("No answer");
        }),
      }),
    );
    await unchecked.connect("nfp_token");
    await unchecked.user.selectOptions(await screen.findByLabelText("Netlify site"), STAGING.id);
    await waitFor(() => expect(logs.holds("publish.netlify.checkAccess")).toBe(true));
    // A warning, not a block: a check that can't be made says nothing.
    expect(screen.queryByRole("alert")).toBeNull();
    logs.stop();
  });

  it("warns of visitor access only once the chosen site is checked, never the last one's (#2009)", async () => {
    const held = Promise.withResolvers<Awaited<ReturnType<NetlifyDestinationApi["checkAccess"]>>>();
    const { user, connect } = setUp(
      fakeNetlify({
        checkAccess: vi.fn<NetlifyDestinationApi["checkAccess"]>(async (_account, siteId) =>
          siteId === STAGING.id ? { status: "checked", protected: true } : held.promise,
        ),
      }),
    );
    await connect("nfp_token");
    await user.selectOptions(await screen.findByLabelText("Netlify site"), STAGING.id);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Visitors have to sign in to see this site",
    );

    // Its check held: nothing is said of it, and the warning for Staging goes.
    await user.selectOptions(screen.getByLabelText("Netlify site"), SHOP.id);
    expect(screen.queryByRole("alert")).toBeNull();
    held.resolve({ status: "checked", protected: false });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("lists the sites once, not again when drawn with a Netlify made again (#2009)", async () => {
    const netlify = fakeNetlify();
    const drawn = (calls: NetlifyDestinationApi) => (
      <Dialog open>
        <DialogContent>
          <NetlifyDestinationForm
            netlify={calls}
            editing={{ id: SAVED, name: "Rosa's shop", siteId: SHOP.id, signedIn: true }}
            onSave={vi.fn()}
            onBack={vi.fn()}
          />
        </DialogContent>
      </Dialog>
    );
    const { rerender } = render(drawn(netlify));
    await screen.findByLabelText("Netlify site");
    // The window makes its Netlify object again on each drawing, with the same calls.
    rerender(drawn({ ...netlify }));
    rerender(drawn({ ...netlify, canSignIn: true }));
    await screen.findByLabelText("Netlify site");
    expect(netlify.sites).toHaveBeenCalledOnce();
    expect(netlify.checkAccess).toHaveBeenCalledOnce();
  });
});
