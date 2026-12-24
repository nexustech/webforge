// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { reason, t } from "@webforge/i18n";
import type { ImageMeta, MediaId, SiteDoc } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { SiteSettingsDialog } from "./SiteSettingsDialog.js";

afterEach(cleanup);

const photo: ImageMeta = {
  id: "photo" as MediaId,
  hash: "a".repeat(64),
  name: "shop",
  fileName: "shop.jpg",
  kind: "image",
  mimeType: "image/jpeg",
  width: 800,
  height: 600,
  alt: "",
};

function setUp(site: SiteDoc = starterSite()) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(
    <SiteSettingsDialog
      open
      site={site}
      onSave={onSave}
      onCancel={onCancel}
      imageUrl={(item) => `test://${item.name}`}
    />,
  );
  // No delay between keys: typing whole addresses one key at a time is slow in happy-dom.
  return { onSave, onCancel, user: userEvent.setup({ delay: null }) };
}

describe("SiteSettingsDialog", () => {
  it("saves what was changed across sections as one set of settings", async () => {
    const site = starterSite();
    site.media = { [photo.id]: photo };
    const { onSave, user } = setUp(site);

    const name = screen.getByLabelText("Site name");
    await user.clear(name);
    await user.type(name, "Rosa's Bakery");
    // The logo (HF-1) and the site icon each choose from Media.
    for (const choice of ["Logo", "Site icon"]) {
      const group = screen.getByRole("radiogroup", { name: choice });
      await user.click(within(group).getByRole("radio", { name: "shop.jpg" }));
    }
    const backToTop = screen.getByRole("checkbox", { name: "Show a back-to-top button" });
    // Only the published site shows it, which the option says.
    expect(backToTop.getAttribute("aria-describedby")).toBe(
      screen.getByText("Shows on the published site once visitors scroll down.").id,
    );
    await user.click(backToTop);
    // AI tools' copies are off for a new site, and their switch is in General (3.15, SEO-12).
    await user.click(screen.getByLabelText("Help AI tools read your site"));
    await user.click(screen.getByRole("tab", { name: "Contact & hours" }));
    await user.type(screen.getByLabelText("Phone number (optional)"), "+44 1234 567890");
    await user.click(screen.getByRole("button", { name: "Add Opening Hours" }));
    await user.click(screen.getByText("Tue"));
    await user.click(screen.getByRole("tab", { name: "Search engines" }));
    await user.click(screen.getByLabelText("Include a sitemap for search engines"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      general: { name: "Rosa's Bakery", icon: "photo", logo: "photo", backToTop: true },
      contact: {
        phone: "+44 1234 567890",
        openingHours: [{ days: ["tue"], opens: "09:00", closes: "17:00" }],
      },
      search: { includeSitemap: false, readableByAi: true },
    });
  });

  it("says what to fix, shows its section and keeps the dialog open", async () => {
    const { onSave, user } = setUp();
    await user.click(screen.getByRole("tab", { name: "Contact & hours" }));
    await user.type(screen.getByLabelText("Email address (optional)"), "rosa at example");
    await user.click(screen.getByRole("tab", { name: "Analytics" }));

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "Some values can't be saved yet. Fix the ones marked, then save again.",
    );
    // The first section with something to fix comes forward, the field pointing at its message.
    const email = screen.getByLabelText("Email address (optional)");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(email.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Use an email address such as hello@example.com.",
    );

    await user.clear(email);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("adds and removes social profiles, and asks for the form service's value", async () => {
    const { onSave, user } = setUp();
    await user.click(screen.getByRole("tab", { name: "Social & sharing" }));
    // Each added profile opens; the second is removed again.
    await user.click(screen.getByRole("button", { name: "Add a Profile" }));
    await user.selectOptions(screen.getByLabelText("Network"), "instagram");
    await user.type(screen.getByLabelText("Profile address"), "https://instagram.com/rosas");
    await user.click(screen.getByRole("button", { name: "Add a Profile" }));
    // Each Remove button names its profile, as its row does (#1736).
    expect(
      screen.getByRole("button", { name: "Remove “https://instagram.com/rosas”" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove “Facebook”" }));
    await user.click(screen.getByRole("tab", { name: "Forms" }));
    await user.selectOptions(screen.getByLabelText("Form service"), "formsubmit");
    await user.type(screen.getByLabelText("Email address for messages"), "hi@example.com");

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      social: { profiles: [{ network: "instagram", url: "https://instagram.com/rosas" }] },
      forms: { service: { kind: "formsubmit", email: "hi@example.com" } },
    });
  });

  it("says beside the banner switch that, with it off, visits are counted without cookies (#650)", async () => {
    const { user } = setUp();
    await user.click(screen.getByRole("tab", { name: "Analytics" }));

    const banner = screen.getByLabelText("Ask visitors before counting them (cookie banner)");
    expect(
      (banner.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" "),
    ).toContain(
      "With the banner off, visits are still counted, without cookies and in less detail.",
    );
  });

  it("says why Help AI tools read your site is off, after the mark, in place of its help (#2272)", async () => {
    const { user } = setUp();
    const line = () =>
      document.querySelector('[data-field$="readableByAi"] [data-slot="disabled-reason"]')
        ?.textContent;
    const help = t("site.settings.readableByAiHint");
    expect(line()).toBeUndefined();
    expect(screen.getByText(help)).toBeTruthy();

    await user.click(screen.getByLabelText(t("site.settings.askNoAiTraining")));
    expect(line()).toBe(reason("site.settings.readableByAi.off"));
    expect(screen.queryByText(help)).toBeNull();
  });

  it("closes without saving on Cancel", async () => {
    const { onSave, onCancel, user } = setUp();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
