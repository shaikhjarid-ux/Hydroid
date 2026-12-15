import * as React from "react";

import { Card, CardContent, Pressable, ScrollView, Text, View } from "@/components/ui";
import type { AppInfo } from "@/services/types";
import { AppIcon, appSubtitle, openApp } from "./common";

export function AppRow({ app, detail }: { app: AppInfo; detail?: string }) {
  return (
    <Pressable onPress={() => openApp(app.id)} accessibilityRole="button">
      <Card className="mb-3">
        <CardContent className="flex-row items-center gap-3 p-4">
          <AppIcon uri={app.iconUrl} name={app.name} />
          <View className="flex-1">
            <Text variant="h6" numberOfLines={1}>{app.name}</Text>
            <Text variant="muted" numberOfLines={1}>{app.summary}</Text>
            <Text variant="muted" numberOfLines={1}>{detail ?? appSubtitle(app)}</Text>
          </View>
        </CardContent>
      </Card>
    </Pressable>
  );
}

export function AppShelf({ title, apps }: { title: string; apps: AppInfo[] }) {
  if (!apps.length) return null;
  return (
    <View className="mb-8">
      <Text variant="h3" className="mb-4">{title}</Text>
      <ScrollView horizontal className="grow-0" contentContainerClassName="gap-3" showsHorizontalScrollIndicator={false}>
        {apps.map((app) => (
          <Pressable key={app.id} onPress={() => openApp(app.id)} accessibilityRole="button">
            <Card className="w-36">
              <CardContent className="items-center gap-2 p-4">
                <AppIcon uri={app.iconUrl} name={app.name} size={64} />
                <Text variant="small" numberOfLines={1}>{app.name}</Text>
                <Text variant="muted" numberOfLines={2} className="h-10 text-center">{app.summary}</Text>
              </CardContent>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
