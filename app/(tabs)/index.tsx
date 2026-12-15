import { router } from "expo-router";
import * as React from "react";

import { AppRow, AppShelf } from "@/components/store/app-cards";
import { AppIcon, Chips, openApp } from "@/components/store/common";
import {
  Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, Badge,
  HeartIcon, SafeAreaView, ScrollView, SearchIcon, SettingsIcon, Spinner, Text, View,
} from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import {
  CATEGORIES, CURATED, FEATURED_ID, getCuratedApps, getRecentApps, repoEvents, searchApps, syncRepos, syncState,
  type Category,
} from "@/services/repoService";

// Hand-picked order; these are the widely known names across categories.
const TOP_PICKS = [
  "org.schabi.newpipe", "org.videolan.vlc", "com.x8bit.bitwarden", "com.termux",
  "org.mozilla.fennec_fdroid", "app.lawnchair",
];
const SHELVES = ["Privacy", "Media", "Tools", "Launchers", "Customization", "Browsers", "Communication"];

export default function HomeScreen() {
  const [category, setCategory] = React.useState<Category>("All");
  const { data: curated = [] } = useLoad(getCuratedApps, [], [repoEvents]);
  const { data: recent = [] } = useLoad(() => getRecentApps(8), [], [repoEvents]);
  const { data: more = [] } = useLoad(
    () => (category === "All" ? Promise.resolve([]) : searchApps("", category, 30)),
    [category],
    [repoEvents]
  );
  const [refreshing, setRefreshing] = React.useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await syncRepos({ force: true });
    setRefreshing(false);
  };

  const featured = curated.find((a) => a.id === FEATURED_ID);
  const inCategory = curated.filter((a) => a.category === category);
  const catalog = more.filter((a) => !CURATED.some((c) => c.id === a.id));

  return (
    <SafeAreaView edges={["top"]} className="flex-1">
      <ScrollView className="flex-1" contentContainerClassName="p-4" refreshing={refreshing} onRefresh={refresh}>
        <View className="mb-4 flex-row items-center justify-between">
          <Text variant="h1">Hydroid</Text>
          <View className="flex-row">
            <Button variant="ghost" size="icon" accessibilityLabel="Favourites" onPress={() => router.push("/favourites")}>
              <HeartIcon size={22} className="text-foreground" />
            </Button>
            <Button variant="ghost" size="icon" accessibilityLabel="Settings" onPress={() => router.push("/settings")}>
              <SettingsIcon size={22} className="text-foreground" />
            </Button>
          </View>
        </View>

        <Button variant="outline" className="mb-4 flex-row justify-start gap-2" onPress={() => router.push("/search")}>
          <SearchIcon size={18} className="text-muted-foreground" />
          <Text className="text-muted-foreground">Search apps</Text>
        </Button>

        <View className="mb-6">
          <Chips options={CATEGORIES} value={category} onChange={setCategory} />
        </View>

        {!!syncState.message && (
          <View className="mb-4 flex-row items-center gap-3">
            <Spinner size="small" />
            <Text variant="muted">{syncState.message}</Text>
          </View>
        )}

        {category === "All" ? (
          <>
            {featured && (
              <Card className="mb-8">
                <CardHeader>
                  <Badge variant="secondary" className="self-start"><Text>Featured</Text></Badge>
                  <View className="flex-row items-center gap-3">
                    <AppIcon uri={featured.iconUrl} name={featured.name} size={64} />
                    <CardTitle><Text>{featured.name}</Text></CardTitle>
                  </View>
                  <CardDescription><Text>{featured.summary}</Text></CardDescription>
                </CardHeader>
                <CardFooter>
                  <Button className="w-full" onPress={() => openApp(featured.id)}><Text>View app</Text></Button>
                </CardFooter>
              </Card>
            )}
            <Text variant="h2" className="mb-4">Popular apps</Text>
            <View className="mb-5">
              {TOP_PICKS.map((id) => curated.find((a) => a.id === id)).map((a) => a && <AppRow key={a.id} app={a} />)}
            </View>
            {SHELVES.map((name) => (
              <AppShelf key={name} title={name} apps={curated.filter((a) => a.category === name)} />
            ))}
            {!!recent.length && <Text variant="h2" className="mb-4">Recently updated</Text>}
            {recent.filter((a) => a.versions.length).map((a) => <AppRow key={a.id} app={a} />)}
          </>
        ) : (
          <>
            <Text variant="h2" className="mb-4">Popular in {category}</Text>
            {inCategory.map((a) => <AppRow key={a.id} app={a} />)}
            {!!catalog.length && <Text variant="h2" className="mb-4 mt-5">More {category}</Text>}
            {catalog.map((a) => <AppRow key={a.id} app={a} />)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
