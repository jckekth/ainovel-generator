import { afterEach, describe, expect, it, vi } from "vitest";
import { askToNotify, notifyWaiting, windowIsAway } from "./notify";
import { DEFAULT_SETTINGS, saveSettings } from "./settings";

/** A stand-in for the browser's Notification, which jsdom does not have. */
function stubNotification(permission: NotificationPermission, answer: NotificationPermission = permission) {
  const sent: { title: string; body?: string; note: { onclick: (() => void) | null } }[] = [];
  class FakeNotification {
    static permission = permission;
    static requestPermission = vi.fn(async () => {
      FakeNotification.permission = answer;
      return answer;
    });
    onclick: (() => void) | null = null;
    constructor(title: string, options?: NotificationOptions) {
      sent.push({ title, body: options?.body, note: this });
    }
  }
  vi.stubGlobal("Notification", FakeNotification);
  return { sent, ask: FakeNotification.requestPermission };
}

const away = (isAway: boolean) => vi.spyOn(document, "hasFocus").mockReturnValue(!isAway);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("notifications (spec 9, decision 161)", () => {
  it("sends one when the setting is on and the window is not in front", async () => {
    const { sent } = stubNotification("granted");
    away(true);
    await saveSettings({ ...DEFAULT_SETTINGS, notifications: true });
    expect(await notifyWaiting("Azure Peaks: chapter 3 is ready to review.")).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: "AI Novel Generator", body: "Azure Peaks: chapter 3 is ready to review." });
  });

  it("sends nothing while the window is in front", async () => {
    const { sent } = stubNotification("granted");
    away(false);
    await saveSettings({ ...DEFAULT_SETTINGS, notifications: true });
    expect(windowIsAway()).toBe(false);
    expect(await notifyWaiting("ready")).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("sends nothing with the setting off, which is the default", async () => {
    const { sent } = stubNotification("granted");
    away(true);
    expect(await notifyWaiting("ready")).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("sends nothing when the system refused, or has no notifications at all", async () => {
    away(true);
    await saveSettings({ ...DEFAULT_SETTINGS, notifications: true });
    const { sent } = stubNotification("denied");
    expect(await notifyWaiting("ready")).toBe(false);
    expect(sent).toHaveLength(0);
    vi.unstubAllGlobals();
    expect(await notifyWaiting("ready")).toBe(false);
  });

  it("a click on the notification brings the window to the front", async () => {
    const { sent } = stubNotification("granted");
    away(true);
    const focus = vi.spyOn(window, "focus").mockImplementation(() => undefined);
    await saveSettings({ ...DEFAULT_SETTINGS, notifications: true });
    await notifyWaiting("ready");
    sent[0].note.onclick?.();
    expect(focus).toHaveBeenCalled();
  });

  it("asks the system for permission, and says whether it was given", async () => {
    // jsdom has no notifications at all.
    expect(await askToNotify()).toBe(false);
    const allowed = stubNotification("default", "granted");
    expect(await askToNotify()).toBe(true);
    expect(await askToNotify()).toBe(true);
    // Already granted the second time: not asked again.
    expect(allowed.ask).toHaveBeenCalledTimes(1);
    const refused = stubNotification("default", "denied");
    expect(await askToNotify()).toBe(false);
    expect(refused.ask).toHaveBeenCalledTimes(1);
  });
});
