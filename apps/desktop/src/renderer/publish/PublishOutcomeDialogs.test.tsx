// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPublishOutcomes, PublishOutcomeDialogs } from "./PublishOutcomeDialogs.js";
import type { LivePublish } from "./publish-flow.js";

const LIVE: LivePublish = {
  operationId: "1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f",
  url: "https://rosas-bakery.netlify.app",
  check: "live",
  uploaded: 14,
  unchanged: 0,
  removed: 0,
  versionSaved: true,
};

afterEach(cleanup);

describe("Your site is live, for a Netlify site visitors can't see (4.4b, #826 review)", () => {
  it("warns once the check finds the publish's site protected, and not for another publish", () => {
    const outcomes = createPublishOutcomes();
    outcomes.showLive(LIVE);
    render(<PublishOutcomeDialogs state={outcomes.state} openLive={vi.fn()} copyLink={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Your Site Is Live" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    // A check for an earlier publish, answering late: not this one's.
    act(() => outcomes.markVisitors("9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a", "protected"));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => outcomes.markVisitors(LIVE.operationId, "protected"));
    expect(screen.getByRole("alert").textContent).toContain(
      "Visitors have to sign in to see this site",
    );
  });

  it("says when that couldn't be checked (#3138)", () => {
    const outcomes = createPublishOutcomes();
    outcomes.showLive(LIVE);
    render(<PublishOutcomeDialogs state={outcomes.state} openLive={vi.fn()} copyLink={vi.fn()} />);
    expect(screen.getByText(/^Visitors can see it at /)).toBeTruthy();
    act(() => outcomes.markVisitors(LIVE.operationId, "unchecked"));
    // The address without the claim.
    expect(screen.queryByText(/^Visitors can see it at /)).toBeNull();
    expect(screen.getByText(`It's at ${LIVE.url}.`)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "Webforge couldn't check whether visitors can see it. Open it in a private browser window to make sure.",
    );
  });
});

describe("Your site is live, the host's .htaccess put back (#3249)", () => {
  it("says so, and what to check, only then", () => {
    const outcomes = createPublishOutcomes();
    outcomes.showLive({ ...LIVE, rulesPutBack: true });
    render(<PublishOutcomeDialogs state={outcomes.state} openLive={vi.fn()} copyLink={vi.fn()} />);
    expect(
      screen.getByText(
        "Webforge put .htaccess back on your host from the copy it had kept there. If you deleted or changed that file yourself, check that it's as you want it.",
      ),
    ).toBeTruthy();
    act(() => outcomes.showLive(LIVE));
    expect(screen.queryByText(/put \.htaccess back/)).toBeNull();
  });
});

describe("Your site is live, though Cancel was pressed (#3144)", () => {
  it("says it came too late, and how to go back", () => {
    const outcomes = createPublishOutcomes();
    outcomes.showLive({ ...LIVE, check: "unchecked", tooLate: true });
    render(<PublishOutcomeDialogs state={outcomes.state} openLive={vi.fn()} copyLink={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toBe(
      "Cancel came too late, so your site was published. To go back, open Version History and republish the version you want.",
    );
  });
});

describe("Your site is live, with what Site Check lists to fix (#1171)", () => {
  it("says how many, and shows them in Site Check, closing itself", async () => {
    const outcomes = createPublishOutcomes();
    const showSiteCheck = vi.fn();
    outcomes.showLive(LIVE, 3);
    render(
      <PublishOutcomeDialogs
        state={outcomes.state}
        openLive={vi.fn()}
        copyLink={vi.fn()}
        showSiteCheck={showSiteCheck}
      />,
    );
    const live = screen.getByRole("dialog", { name: "Your Site Is Live" });
    expect(live.textContent).toContain("Site Check lists 3 things to fix.");

    await userEvent.click(screen.getByRole("button", { name: "Show in Site Check" }));
    expect(showSiteCheck).toHaveBeenCalledOnce();
    expect(outcomes.state.getState().shown).toBeNull();
  });

  it("says nothing of Site Check when it lists nothing to fix", () => {
    const outcomes = createPublishOutcomes();
    outcomes.showLive(LIVE);
    render(<PublishOutcomeDialogs state={outcomes.state} openLive={vi.fn()} copyLink={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Your Site Is Live" }).textContent).not.toContain(
      "Site Check",
    );
  });
});

describe("closing the publish's outcome (#1320)", () => {
  it("answers no to replacing, and closes Your site is live", async () => {
    const outcomes = createPublishOutcomes();
    const replace = outcomes.askReplace("Rosa's Bakery");
    outcomes.close();
    await expect(replace).resolves.toBe(false);
    expect(outcomes.state.getState().shown).toBeNull();

    outcomes.showLive(LIVE);
    outcomes.close();
    expect(outcomes.state.getState().shown).toBeNull();
  });
});
