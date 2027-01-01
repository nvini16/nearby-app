import { Tabs } from "expo-router";
import { AppTabs } from "../../components/app-tabs";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { display: "none" },
      }}
      tabBar={() => <AppTabs />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="explore" />
      <Tabs.Screen name="profile" />
      <Tabs.Screen name="resenha" options={{ href: null }} />
    </Tabs>
  );
}