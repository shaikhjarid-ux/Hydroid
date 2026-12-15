import * as React from "react";
import { AppState } from "react-native";

import { AppIcon, Chips, openApp } from "@/components/store/common";
import { DownloadCard } from "@/components/store/download-card";
import { Button, Card, CardContent, FlatList, SafeAreaView, Spinner, Text, View } from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import { ApkManager } from "@/modules/apk-manager";
import { clearFinished, downloadEvents, getTasks } from "@/services/installManager";
import { libraryEvents, setIgnored, getIgnored } from "@/services/library";
import { repoEvents } from "@/services/repoService";
import type { DownloadTask, InstalledApp, UpdateInfo } from "@/services/types";
import { checkUpdates, getInstalled, updateAll } from "@/services/updates";

const VIEWS = ["Updates", "Installed", "Downloads"] as const;

type Row =
  | { kind: "update"; key: string; update: UpdateInfo }
  | { kind: "app"; key: string; app: InstalledApp }
  | { kind: "task"; key: string; task: DownloadTask };

export default function InstalledScreen() {
  const [view, setView] = React.useState<(typeof VIEWS)[number]>("Updates");
  const installed = useLoad(() => getInstalled(), []);
  const updates = useLoad(
    async () => (installed.data ? checkUpdates(installed.data) : []),
    [installed.data],
    [repoEvents, libraryEvents]
  );
  const { data: ignored = {} } = useLoad(getIgnored, [], [libraryEvents]);
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  const tasks = getTasks();
  const finished = tasks.filter((t) => t.status === "installed").length;

  React.useEffect(() => downloadEvents.subscribe(redraw), []);
  // Refresh after returning from an install or uninstall dialog.
  React.useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "active" && installed.reload());
    return () => sub.remove();
  }, [installed.reload]);
  React.useEffect(() => {
    if (finished) installed.reload();
  }, [finished, installed.reload]);

  const rows: Row[] =
    view === "Updates"
      ? (updates.data ?? []).map((u) => ({ kind: "update", key: u.installed.packageName, update: u }))
      : view === "Installed"
        ? (installed.data ?? []).map((a) => ({ kind: "app", key: a.packageName, app: a }))
        : tasks.map((t) => ({ kind: "task", key: t.id, task: t }));

  const render = ({ item }: { item: Row }) => {
    if (item.kind === "task") return <DownloadCard task={item.task} />;
    const app = item.kind === "app" ? item.app : item.update.installed;
    const update = item.kind === "update" ? item.update : undefined;
    const task = tasks.find((t) => t.id === app.packageName);
    return (
      <Card className="mb-3">
        <CardContent className="gap-3 p-4">
          <View className="flex-row items-center gap-3">
            <AppIcon uri={app.iconUri ?? undefined} name={app.label} />
            <View className="flex-1">
              <Text variant="h6" numberOfLines={1}>{app.label}</Text>
              <Text variant="muted" numberOfLines={1}>
                {update ? `${app.versionName} → ${update.version.versionName}` : app.versionName}
              </Text>
              {!!update?.newPermissions.length && (
                <Text variant="muted">Asks for {update.newPermissions.length} new permission(s)</Text>
              )}
            </View>
          </View>
          {update ? (
            <View className="flex-row gap-2">
              <Button size="sm" onPress={() => openApp(app.packageName)}>
                <Text>{task && task.status !== "failed" ? "View progress" : "Review and update"}</Text>
              </Button>
              <Button variant="ghost" size="sm" onPress={() => setIgnored(app.packageName, update.version.versionName)}>
                <Text>Skip version</Text>
              </Button>
              <Button variant="ghost" size="sm" onPress={() => setIgnored(app.packageName, "*")}>
                <Text>Ignore app</Text>
              </Button>
            </View>
          ) : (
            <View className="flex-row gap-2">
              <Button size="sm" onPress={() => ApkManager?.launch(app.packageName)}><Text>Open</Text></Button>
              <Button variant="outline" size="sm" onPress={() => openApp(app.packageName)}><Text>Details</Text></Button>
              <Button variant="ghost" size="sm" onPress={() => ApkManager?.uninstall(app.packageName)}>
                <Text>Uninstall</Text>
              </Button>
            </View>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <SafeAreaView edges={["top"]} className="flex-1">
      <FlatList
        className="flex-1"
        contentContainerClassName="p-4"
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={render}
        refreshing={false}
        onRefresh={installed.reload}
        ListHeaderComponent={
          <View className="mb-4 gap-4">
            <Text variant="h1">Installed</Text>
            <Chips options={VIEWS} value={view} onChange={setView} />
            {view === "Updates" && !!updates.data?.length && (
              <Button onPress={() => updateAll(updates.data!)}>
                <Text>Update all ({updates.data.filter((u) => !u.newPermissions.length).length})</Text>
              </Button>
            )}
            {view === "Downloads" && !!tasks.length && (
              <Button variant="outline" onPress={clearFinished}><Text>Clear finished</Text></Button>
            )}
            {view !== "Downloads" && !installed.data && !installed.error && <Spinner />}
            {installed.error && <Text variant="muted">{installed.error}</Text>}
          </View>
        }
        ListEmptyComponent={
          <Text variant="muted">
            {!ApkManager && view !== "Downloads"
              ? "Listing installed apps needs the development build (npx expo run:android)."
              : view === "Updates" ? "Everything is up to date." : view === "Downloads" ? "No downloads yet." : ""}
          </Text>
        }
        ListFooterComponent={
          view === "Updates" && Object.keys(ignored).length ? (
            <View className="mt-5 gap-2">
              <Text variant="h4">Ignored</Text>
              {Object.entries(ignored).map(([id, rule]) => (
                <View key={id} className="flex-row items-center justify-between">
                  <Text variant="muted" numberOfLines={1} className="flex-1">
                    {id} ({rule === "*" ? "all updates" : rule})
                  </Text>
                  <Button variant="ghost" size="sm" onPress={() => setIgnored(id, null)}><Text>Restore</Text></Button>
                </View>
              ))}
            </View>
          ) : null
        }
      />
    </SafeAreaView>
  );
}
