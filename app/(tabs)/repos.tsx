import * as React from "react";

import { openApp } from "@/components/store/common";
import {
  Button, Card, CardContent, CardDescription, CardHeader, CardTitle,
  Input, KeyboardAvoidingView, SafeAreaView, ScrollView, Switch, Text, View,
} from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import {
  addRepo, getRepos, getTrackedRepos, removeRepo, repoEvents, setRepoEnabled, syncRepos, syncState,
  trackGitHubRepo, untrackGitHubRepo,
} from "@/services/repoService";

export default function ReposScreen() {
  const { data: repos = [] } = useLoad(getRepos, [], [repoEvents]);
  const { data: tracked = [] } = useLoad(getTrackedRepos, [], [repoEvents]);
  const [url, setUrl] = React.useState("");
  const [github, setGithub] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} className="flex-1">
      <KeyboardAvoidingView className="flex-1">
        <ScrollView className="flex-1" contentContainerClassName="p-4" keyboardShouldPersistTaps="handled">
          <Text variant="h1" className="mb-4">Repos</Text>
          {!!syncState.message && <Text variant="muted" className="mb-4">{syncState.message}</Text>}

          {repos.map((repo) => (
            <Card key={repo.id} className="mb-4">
              <CardHeader>
                <View className="flex-row items-center justify-between">
                  <CardTitle><Text>{repo.name}</Text></CardTitle>
                  <Switch
                    checked={repo.enabled}
                    onCheckedChange={(on) => {
                      setRepoEnabled(repo.id, on).then(() => on && syncRepos({ only: repo.id }));
                    }}
                  />
                </View>
                <CardDescription><Text>{repo.url}</Text></CardDescription>
              </CardHeader>
              <CardContent className="gap-3">
                <Text variant="muted">
                  {repo.kind === "github"
                    ? "Latest APK from each project's releases, fetched when you open it."
                    : repo.lastSynced
                      ? `${repo.appCount ?? 0} apps · updated ${new Date(repo.lastSynced).toLocaleString()}`
                      : "Not downloaded yet"}
                </Text>
                {repo.error && <Text variant="muted">{repo.error}</Text>}
                {repo.kind === "fdroid" && repo.enabled && (
                  <View className="flex-row gap-2">
                    <Button variant="outline" size="sm" disabled={syncState.running} onPress={() => syncRepos({ only: repo.id })}>
                      <Text>Refresh</Text>
                    </Button>
                    {!repo.builtIn && (
                      <Button variant="ghost" size="sm" disabled={syncState.running} onPress={() => removeRepo(repo.id)}>
                        <Text>Remove</Text>
                      </Button>
                    )}
                  </View>
                )}
              </CardContent>
            </Card>
          ))}

          <Card className="mb-4">
            <CardHeader>
              <CardTitle><Text>Add repository</Text></CardTitle>
              <CardDescription><Text>Any F-Droid repo URL. Include ?fingerprint= to pin its key.</Text></CardDescription>
            </CardHeader>
            <CardContent className="gap-3">
              <Input placeholder="https://example.org/fdroid/repo" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} />
              <Button
                disabled={!url.trim() || busy}
                onPress={() =>
                  attempt(async () => {
                    const repo = await addRepo(url);
                    setUrl("");
                    syncRepos({ only: repo.id });
                  })
                }
              >
                <Text>Add repository</Text>
              </Button>
            </CardContent>
          </Card>

          <Card className="mb-4">
            <CardHeader>
              <CardTitle><Text>Track a GitHub app</Text></CardTitle>
              <CardDescription><Text>Install straight from a project's releases.</Text></CardDescription>
            </CardHeader>
            <CardContent className="gap-3">
              <Input placeholder="owner/repository" value={github} onChangeText={setGithub} autoCapitalize="none" autoCorrect={false} />
              <Button
                disabled={!github.trim() || busy}
                onPress={() =>
                  attempt(async () => {
                    const app = await trackGitHubRepo(github);
                    setGithub("");
                    openApp(app.id);
                  })
                }
              >
                <Text>Add app</Text>
              </Button>
              {tracked.map((repo) => (
                <View key={repo} className="flex-row items-center justify-between">
                  <Button variant="link" size="sm" onPress={() => openApp(`gh:${repo}`)}><Text>{repo}</Text></Button>
                  <Button variant="ghost" size="sm" onPress={() => untrackGitHubRepo(repo)}><Text>Remove</Text></Button>
                </View>
              ))}
            </CardContent>
          </Card>
          {!!error && <Text variant="muted">{error}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
