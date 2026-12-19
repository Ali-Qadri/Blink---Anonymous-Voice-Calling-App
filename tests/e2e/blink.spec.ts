import { expect, test, type Browser, type Page } from "@playwright/test";

async function startGuest(browser: Browser): Promise<{ page: Page; id: string }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Start as Guest" }).click();
  const idEl = page.locator("output");
  await expect(idEl).toHaveText(/^[1-9]\d{5}$/, { timeout: 20_000 });
  return { page, id: (await idEl.textContent())!.trim() };
}

/** Blink's own notices (Next.js also renders a hidden role="alert" route announcer). */
const notice = (page: Page) => page.locator('main [role="alert"]');

async function dial(page: Page, id: string) {
  await page.getByLabel("Call someone").fill(id);
  await page.getByRole("button", { name: "Call", exact: true }).click();
}

test.describe("guest identity", () => {
  test("each context gets its own ID and refresh keeps it", async ({ browser }) => {
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    expect(a.id).not.toBe(b.id);

    await a.page.reload();
    await expect(a.page.locator("output")).toHaveText(a.id, { timeout: 20_000 });
  });

  test("a second tab in the same context is a separate identity", async ({ browser }) => {
    const a = await startGuest(browser);
    const tab2 = await a.page.context().newPage();
    await tab2.goto("/");
    await expect(tab2.getByRole("button", { name: "Start as Guest" })).toBeVisible();
  });

  test("closing a tab makes its ID unreachable", async ({ browser }) => {
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    await a.page.close({ runBeforeUnload: true });
    await b.page.waitForTimeout(1_000);
    await dial(b.page, a.id);
    await expect(notice(b.page)).toContainText(/offline|No one is using/i);
  });
});

test.describe("dialing errors", () => {
  test("self call and unknown IDs are explained", async ({ browser }) => {
    const a = await startGuest(browser);
    await dial(a.page, a.id);
    await expect(notice(a.page)).toContainText("your own ID");

    // Pick an ID that is almost certainly unassigned.
    const unknown = a.id === "999999" ? "999998" : "999999";
    await dial(a.page, unknown);
    await expect(notice(a.page)).toContainText(/No one is using|offline/);
  });
});

test.describe("calling", () => {
  test("decline notifies the caller", async ({ browser }) => {
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    await dial(a.page, b.id);
    await expect(b.page.getByText("Incoming call")).toBeVisible({ timeout: 10_000 });
    await expect(b.page.getByText(a.id)).toBeVisible();
    await b.page.getByRole("button", { name: "Decline" }).click();
    await expect(a.page.getByText(`${b.id} declined your call.`)).toBeVisible({ timeout: 10_000 });
  });

  test("caller can cancel while ringing", async ({ browser }) => {
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    await dial(a.page, b.id);
    await expect(b.page.getByText("Incoming call")).toBeVisible({ timeout: 10_000 });
    await a.page.getByRole("button", { name: "Cancel call" }).click();
    await expect(b.page.getByText(`${a.id} cancelled the call.`)).toBeVisible({ timeout: 10_000 });
  });

  test("unanswered calls time out after 30 seconds", async ({ browser }) => {
    test.setTimeout(80_000);
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    await dial(a.page, b.id);
    await expect(b.page.getByText("Incoming call")).toBeVisible({ timeout: 10_000 });
    await expect(a.page.getByText(`No answer from ${b.id}.`)).toBeVisible({ timeout: 40_000 });
    await expect(b.page.getByText("Incoming call")).toBeHidden();
  });

  test("accepted call carries audio both ways; mute and hang up work", async ({ browser }) => {
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    await dial(a.page, b.id);
    await b.page.getByRole("button", { name: "Accept" }).click({ timeout: 10_000 });

    for (const p of [a.page, b.page]) {
      await expect(p.getByText("Connected", { exact: true })).toBeVisible({ timeout: 20_000 });
    }

    // Chromium's fake microphone emits a tone: the remote level meter must move.
    const peerMeter = (p: Page, peer: string) => p.getByRole("meter", { name: `${peer} audio level` });
    await expect
      .poll(async () => Number(await peerMeter(a.page, b.id).getAttribute("aria-valuenow")), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect
      .poll(async () => Number(await peerMeter(b.page, a.id).getAttribute("aria-valuenow")), { timeout: 15_000 })
      .toBeGreaterThan(0);

    // Mute A: B should stop hearing A.
    await a.page.getByRole("button", { name: "Mute" }).click();
    await expect(a.page.getByRole("button", { name: "Unmute" })).toBeVisible();
    await expect
      .poll(async () => Number(await peerMeter(b.page, a.id).getAttribute("aria-valuenow")), { timeout: 10_000 })
      .toBe(0);

    await b.page.getByRole("button", { name: "End call" }).click();
    for (const p of [a.page, b.page]) {
      await expect(p.getByLabel("Call someone")).toBeVisible({ timeout: 10_000 });
    }
  });

  test("closing a tab mid-call ends the call for the other guest", async ({ browser }) => {
    const a = await startGuest(browser);
    const b = await startGuest(browser);
    await dial(a.page, b.id);
    await b.page.getByRole("button", { name: "Accept" }).click({ timeout: 10_000 });
    await expect(a.page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 20_000 });
    await b.page.close({ runBeforeUnload: true });
    await expect(a.page.getByLabel("Call someone")).toBeVisible({ timeout: 30_000 });
  });

  test("microphone denial is explained before a call starts", async ({ browser }) => {
    const context = await browser.newContext({ permissions: [] });
    const page = await context.newPage();
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Start as Guest" }).click();
    await expect(page.locator("output")).toHaveText(/^\d{6}$/, { timeout: 20_000 });
    await dial(page, "123456");
    await expect(notice(page)).toContainText("Microphone access is blocked");
  });
});

test.describe("API authorization", () => {
  test("privileged routes reject missing or forged credentials", async ({ request }) => {
    for (const path of ["/api/call/request", "/api/call/token", "/api/call/end", "/api/guest/heartbeat"]) {
      const res = await request.post(path, { data: { publicId: "482913" } });
      expect(res.status()).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
    }
    const forged = await request.post("/api/call/token", {
      headers: { Authorization: "Bearer not-a-token", "x-blink-session": `${"a".repeat(32)}.${"b".repeat(43)}` },
    });
    expect(forged.status()).toBe(401);
  });

  test("cross-site requests are refused", async ({ request }) => {
    const res = await request.post("/api/guest/create", { headers: { Origin: "https://evil.example" } });
    expect(res.status()).toBe(403);
  });

  test("leave beacon with a forged credential is rejected", async ({ request }) => {
    const res = await request.post("/api/guest/leave", {
      data: { credential: `${"c".repeat(32)}.${"d".repeat(43)}`, mode: "end" },
    });
    expect([401, 410]).toContain(res.status());
  });
});
