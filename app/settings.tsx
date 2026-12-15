import * as React from "react";

import { Chips, ScreenHeader } from "@/components/store/common";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KeyboardAvoidingView,
  Label, SafeAreaView, ScrollView, Switch, Text, View,
} from "@/components/ui";
import { useLoad } from "@/hooks/useLoad";
import { scheduleUpdateChecks } from "@/services/background";
import { DEFAULT_SETTINGS, getSettings, settingsEvents, updateSettings } from "@/services/settings";

const INTERVALS = { Off: 0, "6 h": 6, "12 h": 12, Daily: 24, Weekly: 168 } as const;
type Interval = keyof typeof INTERVALS;

function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <View className="flex-row items-center justify-between">
      <Label><Text>{props.label}</Text></Label>
      <Switch checked={props.checked} onCheckedChange={props.onChange} />
    </View>
  );
}

export default function SettingsScreen() {
  const { data: settings = DEFAULT_SETTINGS } = useLoad(getSettings, [], [settingsEvents]);
  const interval =
    (Object.keys(INTERVALS) as Interval[]).find((k) => INTERVALS[k] === settings.updateCheckHours) ?? "12 h";

  return (
    <SafeAreaView edges={["top", "bottom"]} className="flex-1">
      <ScreenHeader title="Settings" />
      <KeyboardAvoidingView className="flex-1">
        <ScrollView className="flex-1" contentContainerClassName="p-4">
          <Card className="mb-4">
            <CardHeader><CardTitle><Text>Downloads</Text></CardTitle></CardHeader>
            <CardContent className="gap-4">
              <Toggle label="Wi-Fi only" checked={settings.wifiOnly} onChange={(wifiOnly) => updateSettings({ wifiOnly })} />
              <Toggle
                label="Delete APK after install"
                checked={settings.deleteApkAfterInstall}
                onChange={(deleteApkAfterInstall) => updateSettings({ deleteApkAfterInstall })}
              />
            </CardContent>
          </Card>
          <Card className="mb-4">
            <CardHeader>
              <CardTitle><Text>Update checks</Text></CardTitle>
              <CardDescription><Text>Android decides the exact time.</Text></CardDescription>
            </CardHeader>
            <CardContent>
              <Chips
                options={Object.keys(INTERVALS) as Interval[]}
                value={interval}
                onChange={async (k) => {
                  await updateSettings({ updateCheckHours: INTERVALS[k] });
                  await scheduleUpdateChecks({ reschedule: true });
                }}
              />
            </CardContent>
          </Card>
          <Card className="mb-4">
            <CardHeader>
              <CardTitle><Text>GitHub token</Text></CardTitle>
              <CardDescription>
                <Text>Optional. Raises the rate limit. A token with no scopes is enough; it stays on this device.</Text>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Input
                secureTextEntry
                autoCapitalize="none"
                placeholder="ghp_…"
                defaultValue={settings.githubToken}
                key={settings.githubToken ? "set" : "empty"}
                onEndEditing={(e) => updateSettings({ githubToken: e.nativeEvent.text.trim() })}
              />
            </CardContent>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
