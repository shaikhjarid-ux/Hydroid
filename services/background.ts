/** Periodic update check with a notification. */
import * as BackgroundTask from "expo-background-task";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";

import { syncRepos } from "./repoService";
import { getSettings } from "./settings";
import { checkUpdates } from "./updates";

const TASK = "hydroid-update-check";

TaskManager.defineTask(TASK, async () => {
  try {
    await syncRepos();
    const updates = await checkUpdates();
    if (updates.length) {
      await Notifications.scheduleNotificationAsync({
        identifier: TASK,
        content: {
          title: `${updates.length} update${updates.length > 1 ? "s" : ""} available`,
          body: updates.map((u) => u.app.name).join(", "),
        },
        trigger: null,
      });
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Call with `reschedule` after the interval changes; re-registering otherwise resets the timer. */
export async function scheduleUpdateChecks({ reschedule = false } = {}) {
  try {
    const { updateCheckHours } = await getSettings();
    const registered = await TaskManager.isTaskRegisteredAsync(TASK);
    if (registered && updateCheckHours && !reschedule) return;
    if (registered) await BackgroundTask.unregisterTaskAsync(TASK);
    if (!updateCheckHours) return;
    await Notifications.requestPermissionsAsync();
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: updateCheckHours * 60 });
  } catch {
    // Not available in Expo Go or on web.
  }
}
