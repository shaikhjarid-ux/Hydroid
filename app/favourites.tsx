import * as Clipboard from "expo-clipboard";
import * as React from "react";
import { Share } from "react-native";

import { AppRow } from "@/components/store/app-cards";
import { ScreenHeader } from "@/components/store/common";
import { Button, SafeAreaView, ScrollView, Text, View } from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import { enqueue } from "@/services/installManager";
import { exportFavourites, getFavourites, importFavourites, libraryEvents } from "@/services/library";
import { CURATED, getAppSources, pickVersion, repoEvents } from "@/services/repoService";
import type { AppInfo } from "@/services/types";
import { getInstalled } from "@/services/updates";

async function loadFavourites(): Promise<AppInfo[]> {
  const ids = await getFavourites();
  return Promise.all(
    ids.map(async (id) => {
      const [app] = await getAppSources(id).catch(() => []);
      const entry = CURATED.find((c) => c.id === id);
      return app
        ? { ...app, id }
        : ({ id, name: entry?.name ?? id, summary: entry?.summary ?? "", category: "", sourceRepo: "", version: "", versions: [] } as unknown as AppInfo);
    })
  );
}

export default function FavouritesScreen() {
  const { data: apps = [] } = useLoad(loadFavourites, [], [libraryEvents, repoEvents]);
  const [message, setMessage] = React.useState("");

  const installAll = async () => {
    const present = new Set((await getInstalled(true)).map((a) => a.packageName));
    let queued = 0;
    for (const app of apps) {
      const version = !present.has(app.id) && (await pickVersion(app));
      if (version) {
        enqueue(app, version);
        queued++;
      }
    }
    setMessage(`${queued} download(s) queued. Follow them under Installed.`);
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} className="flex-1">
      <ScreenHeader title="Favourites" />
      <ScrollView className="flex-1" contentContainerClassName="p-4">
        {apps.map((a) => <AppRow key={a.id} app={a} />)}
        {!apps.length && <Text variant="muted">Tap the heart on an app to save it here.</Text>}
        <View className="mt-4 gap-3">
          {!!apps.length && <Button onPress={installAll}><Text>Install all</Text></Button>}
          <Button variant="outline" onPress={async () => Share.share({ message: await exportFavourites() })}>
            <Text>Export</Text>
          </Button>
          <Button
            variant="outline"
            onPress={async () => {
              try {
                const n = await importFavourites(await Clipboard.getStringAsync());
                setMessage(`Imported ${n} favourite(s).`);
              } catch (e) {
                setMessage((e as Error).message);
              }
            }}
          >
            <Text>Import from clipboard</Text>
          </Button>
          {!!message && <Text variant="muted">{message}</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
