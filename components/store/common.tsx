import { Image } from "expo-image";
import { router } from "expo-router";
import * as React from "react";

import { ArrowLeftIcon, Badge, Button, Pressable, Text, View } from "@/components/ui";
import type { AppInfo } from "@/services/types";

export const SOURCE_NAMES: Record<string, string> = { fdroid: "F-Droid", izzy: "IzzyOnDroid", github: "GitHub" };
export const sourceName = (id: string) => SOURCE_NAMES[id] ?? "Custom repo";

export function openApp(id: string) {
  // "/" cannot appear in a path segment, so GitHub ids travel with "~".
  router.push({ pathname: "/app/[id]", params: { id: id.replace("/", "~") } });
}

export function SourceBadge({ source }: { source: string }) {
  if (!source) return null;
  return (
    <Badge variant="outline" className="self-start">
      <Text>{sourceName(source)}</Text>
    </Badge>
  );
}

export function AppIcon({ uri, name, size = 48 }: { uri?: string; name: string; size?: number }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [uri]);
  return (
    <View className="items-center justify-center overflow-hidden rounded-lg bg-muted" style={{ width: size, height: size }}>
      {uri && !failed ? (
        <Image source={{ uri }} style={{ width: size, height: size }} onError={() => setFailed(true)} />
      ) : (
        <Text variant="h4">{name.charAt(0).toUpperCase()}</Text>
      )}
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((option) => (
        <Pressable key={option} onPress={() => onChange(option)} accessibilityRole="button">
          <Badge variant={option === value ? "default" : "outline"}>
            <Text>{option}</Text>
          </Badge>
        </Pressable>
      ))}
    </View>
  );
}

export function ScreenHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View className="flex-row items-center justify-between border-b border-border p-4">
      <Button variant="ghost" size="icon" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
        <ArrowLeftIcon size={22} className="text-foreground" />
      </Button>
      <Text variant="h6" numberOfLines={1} className="flex-1 text-center">
        {title}
      </Text>
      {right ?? <View className="w-12" />}
    </View>
  );
}

export const appSubtitle = (app: AppInfo) =>
  [sourceName(app.sourceRepo), app.version].filter((x) => x && x !== "Custom repo").join(" · ") || app.category;
