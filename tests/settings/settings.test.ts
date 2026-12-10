import { describe, expect, it } from "vitest";
import { DiscordRPCSettings, PluginState } from "../../src/settings/settings";

describe("DiscordRPCSettings", () => {
  it("initializes all settings with expected default values", () => {
    const settings = new DiscordRPCSettings();

    expect(settings).toEqual({
      showVaultName: true,
      showCurrentFileName: true,
      showPopups: true,
      customVaultName: "",
      showFileExtension: true,
      useLoadedTime: true,
      connectOnStart: true,
      autoHideStatusBar: false,
      privacyMode: false,
      useWatchingType: false,
      useOriginalIcon: false,
      showReadWriteImage: true,
    });
  });
});

describe("PluginState", () => {
  it("defines connected, connecting, and disconnected states", () => {
    expect(PluginState.connected).toBe(0);
    expect(PluginState.connecting).toBe(1);
    expect(PluginState.disconnected).toBe(2);
  });
});
