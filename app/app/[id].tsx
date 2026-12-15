import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import * as React from "react";
import { AppState, Linking, Share } from "react-native";

import { AppIcon, Chips, ScreenHeader, SourceBadge, sourceName } from "@/components/store/common";
import { DownloadStatusView } from "@/components/store/download-card";
import {
  Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, DownloadIcon, HeartIcon, SafeAreaView, ScrollView,
  Share2Icon, Spinner, Text, View,
} from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import { ApkManager } from "@/modules/apk-manager";
import { getDeviceInfo } from "@/services/device";
import { downloadEvents, enqueue, getInstallRecords, getTask, isBusy } from "@/services/installManager";
import { getFavourites, getIgnored, libraryEvents, setIgnored, toggleFavourite } from "@/services/library";
import { bestVersion, compareVersionNames, formatSize } from "@/services/normalize";
import { CURATED, getAppSources, mirrorLinks } from "@/services/repoService";
import type { AppInfo, AppVersion } from "@/services/types";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle><Text>{title}</Text></CardTitle>
      </CardHeader>
      <CardContent className="gap-3">{children}</CardContent>
    </Card>
  );
}

function LongText({ text }: { text: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Text numberOfLines={open ? undefined : 6}>{text}</Text>
      {text.length > 240 && (
        <Button variant="link" size="sm" className="self-start px-0" onPress={() => setOpen(!open)}>
          <Text>{open ? "Show less" : "Read more"}</Text>
        </Button>
      )}
    </>
  );
}

const shortPermission = (p: string) => p.replace(/^android\.permission\./, "").replace(/_/g, " ").toLowerCase();

export default function AppDetailsScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = String(params.id ?? "").replace("~", "/");
  const sources = useLoad(() => getAppSources(id), [id]);
  const installed = useLoad(async () => (ApkManager ? ApkManager.getInstalledApp(id) : null), [id]);
  const { data: record } = useLoad(async () => (await getInstallRecords())[id] ?? null, [id, installed.data]);
  const { data: device } = useLoad(getDeviceInfo, []);
  const { data: favourites = [] } = useLoad(getFavourites, [], [libraryEvents]);
  const { data: ignored = {} } = useLoad(getIgnored, [], [libraryEvents]);
  const [chosen, setChosen] = React.useState<string>();
  const [showAll, setShowAll] = React.useState(false);
  const [confirm, setConfirm] = React.useState<{ app: AppInfo; version: AppVersion; added: string[] } | null>(null);
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => downloadEvents.subscribe(redraw), []);
  const task = getTask(id);
  React.useEffect(() => {
    if (task?.status === "installed") installed.reload();
  }, [task?.status, installed.reload]);
  React.useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "active" && installed.reload());
    return () => sub.remove();
  }, [installed.reload]);

  const list = sources.data ?? [];
  const current = installed.data;
  // Prefer a source whose signature matches the installed copy.
  const compatible = device && list.find((a) => bestVersion(a.versions, device, current?.signers));
  const app = list.find((a) => sourceName(a.sourceRepo) === chosen) ?? compatible ?? list[0];
  const curated = CURATED.find((c) => c.id === id);
  const name = app?.name ?? curated?.name ?? id.replace(/^gh:/, "");

  const version = app && device ? bestVersion(app.versions, device, current?.signers) : null;
  const newer =
    current && version
      ? version.versionCode
        ? version.versionCode > current.versionCode
        : record?.version !== version.versionName && compareVersionNames(version.versionName, current.versionName) > 0
      : false;

  const start = (target: AppInfo, v: AppVersion) => {
    const added = current ? v.permissions.filter((p) => !current.permissions.includes(p)) : [];
    // The download is keyed by this screen's id so progress shows here.
    if (added.length) setConfirm({ app: { ...target, id }, version: v, added });
    else enqueue({ ...target, id }, v);
  };

  const favourite = favourites.includes(id);
  const shown = app?.versions.find((v) => v.apkUrl === version?.apkUrl) ?? app?.versions[0];

  return (
    <SafeAreaView edges={["top", "bottom"]} className="flex-1">
      <ScreenHeader
        title={name}
        right={
          <Button variant="ghost" size="icon" accessibilityLabel="Favourite" onPress={() => toggleFavourite(id)}>
            <HeartIcon size={22} className="text-foreground" fill={favourite ? "#FFFFFF" : "transparent"} />
          </Button>
        }
      />
      <ScrollView className="flex-1" contentContainerClassName="p-4">
        <View className="mb-4 flex-row items-center gap-4">
          <AppIcon uri={app?.iconUrl ?? current?.iconUri ?? undefined} name={name} size={80} />
          <View className="flex-1 gap-1">
            <Text variant="h3">{name}</Text>
            {app?.author && (
              <Button
                variant="link"
                size="sm"
                className="h-auto self-start px-0"
                onPress={() => router.push({ pathname: "/search", params: { q: app.author! } })}
              >
                <Text>{app.author}</Text>
              </Button>
            )}
            {app && <SourceBadge source={app.sourceRepo} />}
          </View>
        </View>

        {list.length > 1 && app && (
          <View className="mb-4">
            <Chips
              options={[...new Set(list.map((a) => sourceName(a.sourceRepo)))]}
              value={sourceName(app.sourceRepo)}
              onChange={setChosen}
            />
          </View>
        )}

        {!sources.data && !sources.error && <Spinner />}
        {sources.error && <Text variant="muted" className="mb-4">{sources.error}</Text>}

        <View className="mb-4 gap-3">
          {task && task.status !== "installed" && <DownloadStatusView task={task} />}
          {current && (
            <View className="flex-row gap-2">
              <Button className="flex-1" variant={newer ? "secondary" : "default"} onPress={() => ApkManager?.launch(id)}>
                <Text>Open</Text>
              </Button>
              <Button className="flex-1" variant="outline" onPress={() => ApkManager?.uninstall(id)}>
                <Text>Uninstall</Text>
              </Button>
            </View>
          )}
          {app && version && (!current || newer) && !isBusy(task) && (
            <Button size="lg" className="w-full flex-row gap-2" onPress={() => start(app, version)}>
              <DownloadIcon size={18} className="text-primary-foreground" />
              <Text>{current ? "Update" : "Download & Install APK"}</Text>
            </Button>
          )}
          {app && device && !version && (
            <Text variant="muted">
              {current
                ? "No version here is signed like your installed copy. Uninstall it to switch sources."
                : "No version is compatible with this device."}
            </Text>
          )}
          {current && app && (
            <Button variant="ghost" size="sm" onPress={() => setIgnored(id, ignored[id] ? null : "*")}>
              <Text>{ignored[id] ? "Stop ignoring updates" : "Ignore updates"}</Text>
            </Button>
          )}
        </View>

        {app && (
          <>
            {!!app.screenshots.length && (
              <ScrollView horizontal className="mb-4 grow-0" contentContainerClassName="gap-3">
                {app.screenshots.map((uri) => (
                  <Card key={uri} className="overflow-hidden">
                    <Image source={{ uri }} style={{ width: 160, height: 320 }} contentFit="cover" />
                  </Card>
                ))}
              </ScrollView>
            )}

            <Section title="About">
              <Text variant="muted">{app.summary}</Text>
              {app.description && <LongText text={app.description} />}
            </Section>

            {shown?.whatsNew && (
              <Section title="What's new">
                <LongText text={shown.whatsNew} />
              </Section>
            )}

            <Section title="Version">
              <Text variant="muted">
                {[
                  `Version ${shown?.versionName ?? app.version}`,
                  current && `installed ${current.versionName}`,
                  shown && formatSize(shown.size),
                  shown?.added ? new Date(shown.added).toLocaleDateString() : "",
                  app.license,
                ].filter(Boolean).join(" · ")}
              </Text>
              <Text variant="muted">{id.startsWith("gh:") ? "" : id}</Text>
              <Text variant="muted">
                {shown?.signers.length
                  ? "Checksum and signer are verified against the repository before installing."
                  : shown?.sha256
                    ? "Checksum is verified before installing. The publisher's signature is checked by Android on updates."
                    : "This source publishes no checksum. Only HTTPS and Android's signature check protect this file."}
              </Text>
            </Section>

            {!!shown?.antiFeatures.length && (
              <Section title="Anti-features">
                {shown.antiFeatures.map((f) => <Text key={f}>• {f}</Text>)}
              </Section>
            )}

            {!!shown?.permissions.length && (
              <Section title={`Permissions (${shown.permissions.length})`}>
                {(showAll ? shown.permissions : shown.permissions.slice(0, 5)).map((p) => (
                  <Text key={p} variant="muted">• {shortPermission(p)}</Text>
                ))}
                {shown.permissions.length > 5 && (
                  <Button variant="link" size="sm" className="self-start px-0" onPress={() => setShowAll(!showAll)}>
                    <Text>{showAll ? "Show less" : "Show all"}</Text>
                  </Button>
                )}
              </Section>
            )}

            {app.versions.length > 1 && (
              <Section title="Other versions">
                <Text variant="muted">Android blocks downgrades. Uninstall first to go back.</Text>
                {app.versions.map((v) => (
                  <View key={v.apkUrl} className="flex-row items-center justify-between">
                    <Text variant="muted" className="flex-1">
                      {v.versionName}{v.beta ? " (beta)" : ""} {v.abis.length === 1 ? v.abis[0] : ""}
                    </Text>
                    <Button variant="outline" size="sm" disabled={isBusy(task)} onPress={() => start(app, v)}>
                      <Text>Install</Text>
                    </Button>
                  </View>
                ))}
              </Section>
            )}
          </>
        )}

        <Section title="Links">
          {app?.sourceCode && (
            <Button variant="outline" onPress={() => Linking.openURL(app.sourceCode!)}><Text>Source code</Text></Button>
          )}
          {app?.website && (
            <Button variant="outline" onPress={() => Linking.openURL(app.website!)}><Text>Website</Text></Button>
          )}
          {!id.startsWith("gh:") && (
            <Button
              variant="outline"
              onPress={() => Linking.openURL(`https://reports.exodus-privacy.eu.org/en/reports/${id}/latest/`)}
            >
              <Text>Tracker report (Exodus)</Text>
            </Button>
          )}
          <Button
            variant="outline"
            className="flex-row gap-2"
            onPress={() => Share.share({ message: app?.sourceCode ?? `market://details?id=${id}` })}
          >
            <Share2Icon size={16} className="text-foreground" />
            <Text>Share</Text>
          </Button>
        </Section>

        <Section title="APK mirrors">
          <Text variant="muted">External sites. Hydroid does not verify these downloads.</Text>
          {mirrorLinks(name).map((m) => (
            <Button key={m.name} variant="ghost" onPress={() => Linking.openURL(m.url)}><Text>{m.name}</Text></Button>
          ))}
        </Section>
      </ScrollView>

      <Dialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle><Text variant="h4">New permissions</Text></DialogTitle>
            <DialogDescription>
              <Text variant="muted">{confirm?.added.map(shortPermission).join(", ")}</Text>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onPress={() => setConfirm(null)}><Text>Cancel</Text></Button>
            <Button
              onPress={() => {
                if (confirm) enqueue(confirm.app, confirm.version);
                setConfirm(null);
              }}
            >
              <Text>Update</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SafeAreaView>
  );
}
