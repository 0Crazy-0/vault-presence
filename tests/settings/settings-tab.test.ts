import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, debounce, Setting } from "obsidian";
import { DiscordRPCSettings, PluginState } from "../../src/settings/settings";
import { DiscordRPCSettingsTab } from "../../src/settings/settings-tab";
import type ObsidianDiscordRPC from "../../src/main";

const { mockLogIgnoreNoNotice, mockDebounce, createdSettings, MockSetting } =
  vi.hoisted(() => {
    interface MockControl<T> {
      value?: T;
      onChangeCb?: (value: T) => unknown;
      setValue: ReturnType<typeof vi.fn>;
      onChange: ReturnType<typeof vi.fn>;
    }

    const settingsList: MockSettingImpl[] = [];

    class MockSettingImpl {
      name?: string;
      desc?: string;
      isHeading = false;
      textControl?: MockControl<string>;
      toggleControl?: MockControl<boolean>;

      constructor(public containerEl: unknown) {
        settingsList.push(this);
      }

      setName = vi.fn((name: string) => {
        this.name = name;
        return this;
      });

      setDesc = vi.fn((desc: string) => {
        this.desc = desc;
        return this;
      });

      setHeading = vi.fn(() => {
        this.isHeading = true;
        return this;
      });

      addText = vi.fn((cb: (text: MockControl<string>) => void) => {
        const control: MockControl<string> = {
          setValue: vi.fn((v: string) => {
            control.value = v;
            return control;
          }),
          onChange: vi.fn((onChangeCb: (v: string) => unknown) => {
            control.onChangeCb = onChangeCb;
            return control;
          }),
        };
        this.textControl = control;
        cb(control);
        return this;
      });

      addToggle = vi.fn((cb: (toggle: MockControl<boolean>) => void) => {
        const control: MockControl<boolean> = {
          setValue: vi.fn((v: boolean) => {
            control.value = v;
            return control;
          }),
          onChange: vi.fn((onChangeCb: (v: boolean) => unknown) => {
            control.onChangeCb = onChangeCb;
            return control;
          }),
        };
        this.toggleControl = control;
        cb(control);
        return this;
      });
    }

    return {
      mockLogIgnoreNoNotice: vi.fn(),
      mockDebounce: vi.fn((fn: (...args: unknown[]) => unknown) => {
        return (...args: unknown[]) => fn(...args);
      }),
      createdSettings: settingsList,
      MockSetting: MockSettingImpl,
    };
  });

vi.mock("../../src/logger", () => ({
  Logger: vi.fn(function () {
    return {
      logIgnoreNoNotice: mockLogIgnoreNoNotice,
    };
  }),
}));

vi.mock("obsidian", () => ({
  App: vi.fn(),
  PluginSettingTab: class {
    containerEl = { empty: vi.fn() };
    constructor(
      public app: unknown,
      public plugin: unknown,
    ) {}
  },
  Setting: MockSetting,
  debounce: mockDebounce,
}));

function createMockPlugin(settings = new DiscordRPCSettings()) {
  return {
    settings,
    saveData: vi.fn().mockResolvedValue(undefined),
    refreshActivity: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockReturnValue(PluginState.connected),
    setState: vi.fn(),
  };
}

describe("DiscordRPCSettingsTab", () => {
  let app: App;
  let plugin: ReturnType<typeof createMockPlugin>;
  let tab: DiscordRPCSettingsTab;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    createdSettings.length = 0;
    app = {} as App;
    plugin = createMockPlugin();
    tab = new DiscordRPCSettingsTab(
      app,
      plugin as unknown as ObsidianDiscordRPC,
    );
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("configures debounced persistence for custom vault name", () => {
    expect(debounce).toHaveBeenCalledTimes(1);
    expect(debounce).toHaveBeenCalledWith(expect.any(Function), 500, true);
  });

  describe("getSettingDefinitions", () => {
    it("returns all four sections with exact headings, names, and descriptions", () => {
      const groups = tab.getSettingDefinitions();

      expect(groups.map((g) => ({ type: g.type, heading: g.heading }))).toEqual(
        [
          { type: "group", heading: "Privacy" },
          { type: "group", heading: "Presence" },
          { type: "group", heading: "Status bar" },
          { type: "group", heading: "Connection" },
        ],
      );

      expect(groups[0].items.map((i) => i.name)).toEqual([
        "Privacy Mode",
        "Show Vault Name",
        "Set Custom Vault Name",
        "Show Current File Name",
        "Show File Extension",
      ]);
      expect(groups[0].items.map((i) => i.desc)).toEqual([
        "Enable this to hide the name of the vault and hide file names.",
        "Enable this to show the name of the vault you are working with.",
        "Change the vault name shown publicly. Leave blank to use your actual vault name.",
        "Enable this to show the name of the file you are working on.",
        "Enable this to show file extension.",
      ]);

      expect(groups[1].items.map((i) => i.name)).toEqual([
        "Show as Watching",
        "Use Original Obsidian Icon",
        "Show Read/Write Small Image",
        "Use Obsidian Total Time",
      ]);
      expect(groups[1].items.map((i) => i.desc)).toEqual([
        "Show the presence as Watching instead of Playing. This lets it coexist with other Rich Presences that use a different activity type.",
        "Use Obsidian's original purple crystal as the presence icon instead of the plugin's custom dark palette version.",
        "Show a small image next to the main icon that reflects whether you are reading (book) or editing (feather and ink) a note.",
        "Enable to use the total time you have been using Obsidian, instead of the time spent editing a single file.",
      ]);

      expect(groups[2].items.map((i) => i.name)).toEqual([
        "Automatically hide Status Bar",
      ]);
      expect(groups[2].items.map((i) => i.desc)).toEqual([
        "Automatically hide status bar after successfully connecting to Discord.",
      ]);

      expect(groups[3].items.map((i) => i.name)).toEqual([
        "Automatically Connect to Discord",
        "Show Connection Notices",
      ]);
      expect(groups[3].items.map((i) => i.desc)).toEqual([
        "Automatically connect to Discord on startup. You can always click the status bar to manually connect.",
        "Enable this to show Notices when the plugin connects to, disconnects from, or loses connection to Discord.",
      ]);
    });

    it("renders customVaultName and toggle items via render()", async () => {
      plugin.settings.customVaultName = "My Vault";
      const groups = tab.getSettingDefinitions();

      const customItem = groups[0].items[2];
      const customSetting = new MockSetting(tab.containerEl);
      customItem.render(customSetting as unknown as Setting);

      expect(customSetting.textControl?.value).toBe("My Vault");
      await customSetting.textControl?.onChangeCb?.("Renamed Vault");
      expect(plugin.settings.customVaultName).toBe("Renamed Vault");
      expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
      expect(plugin.refreshActivity).toHaveBeenCalledTimes(1);

      const toggleItem = groups[0].items[0]; // privacyMode
      const toggleSetting = new MockSetting(tab.containerEl);
      toggleItem.render(toggleSetting as unknown as Setting);

      expect(toggleSetting.toggleControl?.value).toBe(false);
      await toggleSetting.toggleControl?.onChangeCb?.(true);
      expect(plugin.settings.privacyMode).toBe(true);
      expect(mockLogIgnoreNoNotice).toHaveBeenCalledWith(
        "Privacy Mode Enabled",
      );
    });
  });

  describe("display", () => {
    it("empties containerEl and renders all headings and settings", () => {
      tab.display();

      expect(tab.containerEl.empty).toHaveBeenCalledTimes(1);

      const headings = createdSettings
        .filter((s) => s.isHeading)
        .map((s) => s.name);
      expect(headings).toEqual([
        "Privacy",
        "Presence",
        "Status bar",
        "Connection",
      ]);

      const nonHeadings = createdSettings.filter((s) => !s.isHeading);
      expect(nonHeadings).toHaveLength(12);
      expect(nonHeadings.every((s) => s.containerEl === tab.containerEl)).toBe(
        true,
      );

      const customVaultSetting = nonHeadings.find(
        (s) => s.name === "Set Custom Vault Name",
      );
      expect(customVaultSetting?.desc).toBe(
        "Change the vault name shown publicly. Leave blank to use your actual vault name.",
      );
      expect(customVaultSetting?.textControl).toBeDefined();

      const privacySetting = nonHeadings.find((s) => s.name === "Privacy Mode");
      expect(privacySetting?.desc).toBe(
        "Enable this to hide the name of the vault and hide file names.",
      );
      expect(privacySetting?.toggleControl).toBeDefined();
    });

    it("persists custom vault name changes and refreshes activity", async () => {
      tab.display();
      const customSetting = createdSettings.find(
        (s) => s.name === "Set Custom Vault Name",
      )!;

      await customSetting.textControl?.onChangeCb?.("Public Vault");

      expect(plugin.settings.customVaultName).toBe("Public Vault");
      expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
      expect(plugin.refreshActivity).toHaveBeenCalledTimes(1);
    });
  });

  describe("toggle behavior", () => {
    function getToggleControl(name: string) {
      tab.display();
      const setting = createdSettings.find((s) => s.name === name)!;
      return setting.toggleControl!;
    }

    it.each([
      {
        name: "Privacy Mode",
        key: "privacyMode" as const,
        onNotice: "Privacy Mode Enabled",
        offNotice: "Privacy Mode Disabled",
        refreshes: true,
      },
      {
        name: "Show Vault Name",
        key: "showVaultName" as const,
        onNotice: "Vault Name is now Visible",
        offNotice: "Vault Name is no longer Visible",
        refreshes: true,
      },
      {
        name: "Show Current File Name",
        key: "showCurrentFileName" as const,
        onNotice: "File Name is now Visible",
        offNotice: "File Name is no longer Visible",
        refreshes: true,
      },
      {
        name: "Show Connection Notices",
        key: "showPopups" as const,
        onNotice: "Notices Enabled",
        offNotice: "Notices Disabled",
        refreshes: false,
      },
    ])(
      "shows enabled/disabled notices for $name",
      async ({ name, key, onNotice, offNotice, refreshes }) => {
        const control = getToggleControl(name);

        await control.onChangeCb?.(true);
        expect(plugin.settings[key]).toBe(true);
        expect(mockLogIgnoreNoNotice).toHaveBeenLastCalledWith(onNotice);

        await control.onChangeCb?.(false);
        expect(plugin.settings[key]).toBe(false);
        expect(mockLogIgnoreNoNotice).toHaveBeenLastCalledWith(offNotice);

        if (refreshes) {
          expect(plugin.refreshActivity).toHaveBeenCalledTimes(2);
        } else {
          expect(plugin.refreshActivity).not.toHaveBeenCalled();
        }
        expect(plugin.setState).not.toHaveBeenCalled();
        expect(plugin.saveData).toHaveBeenCalledTimes(2);
      },
    );

    it.each([
      { name: "Show as Watching", key: "useWatchingType" as const },
      { name: "Show File Extension", key: "showFileExtension" as const },
      { name: "Use Obsidian Total Time", key: "useLoadedTime" as const },
      { name: "Use Original Obsidian Icon", key: "useOriginalIcon" as const },
      {
        name: "Show Read/Write Small Image",
        key: "showReadWriteImage" as const,
      },
    ])(
      "refreshes activity without notices for $name",
      async ({ name, key }) => {
        const control = getToggleControl(name);

        await control.onChangeCb?.(true);

        expect(plugin.settings[key]).toBe(true);
        expect(plugin.refreshActivity).toHaveBeenCalledTimes(1);
        expect(mockLogIgnoreNoNotice).not.toHaveBeenCalled();
        expect(plugin.setState).not.toHaveBeenCalled();
        expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
      },
    );

    it("re-renders status bar state when toggling Automatically hide Status Bar", async () => {
      const control = getToggleControl("Automatically hide Status Bar");

      await control.onChangeCb?.(true);

      expect(plugin.settings.autoHideStatusBar).toBe(true);
      expect(plugin.refreshActivity).not.toHaveBeenCalled();
      expect(mockLogIgnoreNoNotice).not.toHaveBeenCalled();
      expect(plugin.getState).toHaveBeenCalledTimes(1);
      expect(plugin.setState).toHaveBeenCalledWith(PluginState.connected);
      expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
    });

    it("only saves settings when toggling Automatically Connect to Discord", async () => {
      const control = getToggleControl("Automatically Connect to Discord");

      await control.onChangeCb?.(false);

      expect(plugin.settings.connectOnStart).toBe(false);
      expect(plugin.refreshActivity).not.toHaveBeenCalled();
      expect(mockLogIgnoreNoNotice).not.toHaveBeenCalled();
      expect(plugin.setState).not.toHaveBeenCalled();
      expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
    });

    it("logs error and warning notice when refreshActivity fails, and still saves settings", async () => {
      const refreshError = new Error("RPC failed");
      plugin.refreshActivity.mockRejectedValueOnce(refreshError);
      const control = getToggleControl("Privacy Mode");

      await control.onChangeCb?.(true);

      expect(errorSpy).toHaveBeenCalledWith(
        "discordrpc: failed to apply Privacy Mode to Discord",
        refreshError,
      );
      expect(mockLogIgnoreNoNotice).toHaveBeenCalledTimes(1);
      expect(mockLogIgnoreNoNotice).toHaveBeenCalledWith(
        "Failed to apply Privacy Mode; presence may still show private details.",
      );
      expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);
    });

    it("logs error when saveData fails", async () => {
      const saveError = new Error("Disk full");
      plugin.saveData.mockRejectedValueOnce(saveError);
      const control = getToggleControl("Show as Watching");

      await control.onChangeCb?.(true);

      expect(errorSpy).toHaveBeenCalledWith(
        "discordrpc: failed to save settings after toggling Show as Watching",
        saveError,
      );
    });
  });
});
