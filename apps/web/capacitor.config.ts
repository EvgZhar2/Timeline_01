import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ru.prettytimeline.app",
  appName: "Timeline",
  webDir: "dist",
  server: {
    url: "https://pretty-timeline.ru/m",
    allowNavigation: ["pretty-timeline.ru", "*.pretty-timeline.ru"],
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
