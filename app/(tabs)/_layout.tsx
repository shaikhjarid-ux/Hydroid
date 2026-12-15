import { Tabs } from "expo-router/js-tabs";
import React from "react";
import { Platform } from "react-native";

import { HapticTab } from "@/components/HapticTab";
import { HomeIcon, LibraryIcon, SearchIcon, SmartphoneIcon } from "@/components/ui";
import TabBarBackground from "@/components/ui/TabBarBackground";

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: "#FFFFFF",
        tabBarInactiveTintColor: "#71717A",
        tabBarLabelStyle: { fontFamily: "Inter" },
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarBackground: TabBarBackground,
        tabBarStyle: {
          borderTopColor: "#27272A",
          ...Platform.select({
            // Transparent on iOS to show the blur effect.
            ios: { position: "absolute" as const },
            default: { backgroundColor: "#000000" },
          }),
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: "Home", tabBarIcon: ({ color }) => <HomeIcon size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="search"
        options={{ title: "Search", tabBarIcon: ({ color }) => <SearchIcon size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="repos"
        options={{ title: "Repos", tabBarIcon: ({ color }) => <LibraryIcon size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="installed"
        options={{ title: "Installed", tabBarIcon: ({ color }) => <SmartphoneIcon size={22} color={color} /> }}
      />
    </Tabs>
  );
}
