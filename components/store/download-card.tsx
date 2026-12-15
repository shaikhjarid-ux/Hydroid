import * as React from "react";

import { Button, Card, CardContent, Text, View } from "@/components/ui";
import { ApkManager } from "@/modules/apk-manager";
import { cancel, pause, resume, retry } from "@/services/installManager";
import { formatSize } from "@/services/normalize";
import type { DownloadTask } from "@/services/types";
import { AppIcon, openApp } from "./common";

const LABELS: Record<DownloadTask["status"], string> = {
  queued: "Waiting",
  downloading: "Downloading",
  paused: "Paused",
  verifying: "Verifying",
  installing: "Installing",
  installed: "Installed",
  failed: "Failed",
  cancelled: "Cancelled",
};

export function DownloadStatusView({ task }: { task: DownloadTask }) {
  const percent = Math.round(task.progress * 100);
  return (
    <View className="gap-3">
      <Text variant="muted">
        {LABELS[task.status]}
        {task.status === "downloading" || task.status === "paused" ? ` ${percent}% ${formatSize(task.version.size)}` : ""}
      </Text>
      {(task.status === "downloading" || task.status === "paused") && (
        <View className="h-1 overflow-hidden rounded-full bg-muted">
          <View className="h-1 bg-primary" style={{ width: `${percent}%` }} />
        </View>
      )}
      {task.error && <Text variant="muted">{task.error}</Text>}
      <View className="flex-row gap-2">
        {task.status === "downloading" && (
          <Button variant="outline" size="sm" onPress={() => pause(task.id)}><Text>Pause</Text></Button>
        )}
        {task.status === "paused" && (
          <Button size="sm" onPress={() => resume(task.id)}><Text>Resume</Text></Button>
        )}
        {["queued", "downloading", "paused"].includes(task.status) && (
          <Button variant="ghost" size="sm" onPress={() => cancel(task.id)}><Text>Cancel</Text></Button>
        )}
        {task.status === "installing" && (
          <Button variant="outline" size="sm" onPress={() => ApkManager?.resumeInstall(task.packageName ?? task.id)}>
            <Text>Show install prompt</Text>
          </Button>
        )}
        {(task.status === "failed" || task.status === "cancelled") && (
          <Button size="sm" onPress={() => retry(task.id)}><Text>Retry</Text></Button>
        )}
      </View>
    </View>
  );
}

export function DownloadCard({ task }: { task: DownloadTask }) {
  return (
    <Card className="mb-3">
      <CardContent className="gap-3 p-4">
        <Button variant="ghost" className="h-auto flex-row justify-start gap-3 px-0" onPress={() => openApp(task.id)}>
          <AppIcon uri={task.iconUrl} name={task.name} />
          <Text variant="h6">{task.name}</Text>
        </Button>
        <DownloadStatusView task={task} />
      </CardContent>
    </Card>
  );
}
