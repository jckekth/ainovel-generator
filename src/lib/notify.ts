/**
 * System notifications for when the story is waiting for the user (spec 9,
 * decision 161): a block or the End Chapter review is ready, or a call failed.
 *
 * Sent only with the setting on and while the app's window is not in front, so
 * a user who is looking at the app gets no noise. In the app they go through
 * the Tauri notification plugin, in the browser preview through the browser's
 * own notifications. A notification that cannot be sent is dropped silently:
 * it must never get in the way of writing.
 */
import { t } from "../i18n";
import { isTauri } from "./platform";
import { loadSettings } from "./settings";

/** True while the user is not looking at the app: the window is hidden, minimised or behind another one. */
export function windowIsAway(): boolean {
  return document.hidden || !document.hasFocus();
}

/**
 * Asks the system whether the app may send notifications, when the setting is
 * turned on. False when the user or the system refuses, or there is no
 * notification support at all.
 */
export async function askToNotify(): Promise<boolean> {
  try {
    if (isTauri()) {
      const plugin = await import("@tauri-apps/plugin-notification");
      if (await plugin.isPermissionGranted()) return true;
      return (await plugin.requestPermission()) === "granted";
    }
    if (typeof Notification === "undefined") return false;
    if (Notification.permission === "granted") return true;
    return (await Notification.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/** Sends one notification with this text, if the setting is on and the window is away. True when it was sent. */
export async function notifyWaiting(text: string): Promise<boolean> {
  try {
    if (!windowIsAway()) return false;
    if (!(await loadSettings()).notifications) return false;
    const title = t("app.name");
    if (isTauri()) {
      const plugin = await import("@tauri-apps/plugin-notification");
      if (!(await plugin.isPermissionGranted())) return false;
      plugin.sendNotification({ title, body: text });
      return true;
    }
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    const note = new Notification(title, { body: text });
    // A click brings the app back in front.
    note.onclick = () => window.focus();
    return true;
  } catch {
    return false;
  }
}
