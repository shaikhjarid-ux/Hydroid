import { useLocalSearchParams } from "expo-router";
import * as React from "react";
import { Linking } from "react-native";

import { AppRow } from "@/components/store/app-cards";
import { Chips } from "@/components/store/common";
import { Button, ExternalLinkIcon, FlatList, Input, SafeAreaView, Text, View } from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import { readKv, writeKv } from "@/services/db";
import { CATEGORIES, mirrorLinks, repoEvents, searchApps, type Category } from "@/services/repoService";

export default function SearchScreen() {
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [category, setCategory] = React.useState<Category>("All");
  const { data: history = [], reload } = useLoad(() => readKv<string[]>("searches", []), []);
  const { data: results = [] } = useLoad(() => searchApps(term, category), [term, category], [repoEvents]);

  React.useEffect(() => {
    if (params.q) setQuery(params.q);
  }, [params.q]);

  // Wait for a pause in typing before querying.
  React.useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const remember = async () => {
    if (!term) return;
    await writeKv("searches", [term, ...history.filter((h) => h !== term)].slice(0, 6));
    reload();
  };

  return (
    <SafeAreaView edges={["top"]} className="flex-1">
      <FlatList
        className="flex-1"
        contentContainerClassName="p-4"
        keyboardShouldPersistTaps="handled"
        data={results}
        keyExtractor={(a) => a.id}
        renderItem={({ item }) => <AppRow app={item} />}
        ListHeaderComponent={
          <View className="mb-4 gap-4">
            <Text variant="h1">Search</Text>
            <Input
              placeholder="App name, package or developer"
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={remember}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            <Chips options={CATEGORIES} value={category} onChange={setCategory} />
            {!query && !!history.length && (
              <View className="flex-row flex-wrap gap-2">
                {history.map((h) => (
                  <Button key={h} variant="secondary" size="sm" onPress={() => setQuery(h)}><Text>{h}</Text></Button>
                ))}
              </View>
            )}
          </View>
        }
        ListEmptyComponent={<Text variant="muted" className="mb-4">No apps found in your repositories.</Text>}
        ListFooterComponent={
          term ? (
            <View className="mt-4 gap-3">
              <Text variant="h4">Not here? Search elsewhere</Text>
              <Text variant="muted">Opens in your browser. Hydroid does not verify these downloads.</Text>
              {mirrorLinks(term).map((m) => (
                <Button key={m.name} variant="outline" className="flex-row gap-2" onPress={() => Linking.openURL(m.url)}>
                  <Text>{m.name}</Text>
                  <ExternalLinkIcon size={16} className="text-foreground" />
                </Button>
              ))}
            </View>
          ) : null
        }
      />
    </SafeAreaView>
  );
}
