import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, MarkdownView, PluginManifest, TFile, debounce } from "obsidian";
import ObsidianDiscordRPC from "../src/main";
import { DiscordRPCSettings, PluginState } from "../src/settings/settings";

const {
  mockLoggerLog,
  mockStatusBarDisplayState,
  mockStatusBarCtor,
  mockSettingsTabCtor,
  mockDebounce,
  createdClients,
  MockClient,
  MockMarkdownView,
} = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;

  interface MockRpcClient {
    options: unknown;
    user?: { clearActivity: ReturnType<typeof vi.fn> };
    transport: {
      socket?: {
        once: ReturnType<typeof vi.fn>;
        emitClose: () => void;
      };
    };
    once: ReturnType<typeof vi.fn>;
    login: ReturnType<typeof vi.fn>;
    request: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    emit: (event: string, ...args: unknown[]) => void;
  }

  const clients: MockRpcClient[] = [];

  class MockClientImpl implements MockRpcClient {
    private listeners = new Map<string, Listener[]>();
    user?: { clearActivity: ReturnType<typeof vi.fn> } = {
      clearActivity: vi.fn().mockResolvedValue(undefined),
    };
    transport: {
      socket?: {
        once: ReturnType<typeof vi.fn>;
        emitClose: () => void;
      };
    };

    once = vi.fn((event: string, cb: Listener) => {
      const list = this.listeners.get(event) ?? [];
      list.push(cb);
      this.listeners.set(event, list);
      return this;
    });

    login = vi.fn().mockResolvedValue(undefined);
    request = vi.fn().mockResolvedValue(undefined);
    destroy = vi.fn().mockResolvedValue(undefined);

    constructor(public options: unknown) {
      let socketListeners: Listener[] = [];
      this.transport = {
        socket: {
          once: vi.fn((event: string, cb: Listener) => {
            if (event === "close") {
              socketListeners.push(cb);
            }
          }),
          emitClose: () => {
            const toRun = socketListeners;
            socketListeners = [];
            for (const cb of toRun) cb();
          },
        },
      };
      clients.push(this);
    }

    emit(event: string, ...args: unknown[]) {
      const toRun = this.listeners.get(event) ?? [];
      this.listeners.delete(event);
      for (const cb of toRun) cb(...args);
    }
  }

  class MockMarkdownViewImpl {
    constructor(private mode: string = "source") {}
    getMode() {
      return this.mode;
    }
  }

  const statusBarDisplay = vi.fn();
  const statusBarCtor = vi.fn(function () {
    return { displayState: statusBarDisplay };
  });
  const settingsTabCtor = vi.fn(function () {
    return {};
  });

  return {
    mockLoggerLog: vi.fn(),
    mockStatusBarDisplayState: statusBarDisplay,
    mockStatusBarCtor: statusBarCtor,
    mockSettingsTabCtor: settingsTabCtor,
    mockDebounce: vi.fn((fn: (...args: unknown[]) => unknown) => {
      return (...args: unknown[]) => fn(...args);
    }),
    createdClients: clients,
    MockClient: MockClientImpl,
    MockMarkdownView: MockMarkdownViewImpl,
  };
});

vi.mock("@xhayper/discord-rpc", () => ({
  Client: MockClient,
}));

vi.mock("../src/logger", () => ({
  Logger: vi.fn(function () {
    return { log: mockLoggerLog };
  }),
}));

vi.mock("../src/status-bar", () => ({
  StatusBar: mockStatusBarCtor,
}));

vi.mock("../src/settings/settings-tab", () => ({
  DiscordRPCSettingsTab: mockSettingsTabCtor,
}));

vi.mock("obsidian", () => ({
  Plugin: class {
    app: unknown;
    manifest: unknown;
    constructor(app: unknown, manifest: unknown) {
      this.app = app;
      this.manifest = manifest;
    }
    addStatusBarItem = vi.fn();
    loadData = vi.fn();
    saveData = vi.fn().mockResolvedValue(undefined);
    registerEvent = vi.fn();
    registerDomEvent = vi.fn();
    addSettingTab = vi.fn();
    addCommand = vi.fn();
  },
  MarkdownView: MockMarkdownView,
  debounce: mockDebounce,
}));

function createMockApp() {
  const workspaceEvents = new Map<string, (...args: unknown[]) => unknown>();
  return {
    workspaceEvents,
    vault: {
      getName: vi.fn().mockReturnValue("MyVault"),
    },
    workspace: {
      on: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
        workspaceEvents.set(event, cb);
        return { event };
      }),
      getActiveFile: vi.fn().mockReturnValue(null),
      getActiveViewOfType: vi.fn().mockReturnValue(null),
    },
  };
}

function createPlugin(
  app = createMockApp(),
  manifest: PluginManifest = {
    id: "vault-presence",
    name: "Vault Presence",
    version: "1.2.0",
    minAppVersion: "1.0.0",
    author: "Crazy",
    description: "Test",
  },
) {
  const plugin = new ObsidianDiscordRPC(app as unknown as App, manifest);
  const statusBarEl = { id: "status-bar" } as unknown as HTMLElement;
  vi.spyOn(plugin, "addStatusBarItem").mockReturnValue(statusBarEl);
  vi.spyOn(plugin, "loadData").mockResolvedValue(null);
  vi.spyOn(plugin, "saveData").mockResolvedValue(undefined);
  vi.spyOn(plugin, "registerEvent").mockImplementation(() => {});
  vi.spyOn(plugin, "registerDomEvent").mockImplementation(() => {});
  vi.spyOn(plugin, "addSettingTab").mockImplementation(() => {});
  vi.spyOn(plugin, "addCommand").mockImplementation((command) => command);
  return { plugin, app, manifest, statusBarEl };
}

function clearRpcUser(rpc: NonNullable<ObsidianDiscordRPC["rpc"]>) {
  (rpc as { user: unknown }).user = undefined;
}

describe("ObsidianDiscordRPC", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    createdClients.length = 0;

    (globalThis as unknown as { window: unknown }).window = {
      setTimeout: (...args: Parameters<typeof setTimeout>) =>
        globalThis.setTimeout(...args),
      clearTimeout: (id?: ReturnType<typeof setTimeout>) =>
        globalThis.clearTimeout(id),
    };

    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    errorSpy.mockRestore();
  });

  it("initializes defaults, getters, and debounced mode-change handler", () => {
    const { plugin, app, manifest } = createPlugin();

    expect(plugin.getState()).toBe(PluginState.disconnected);
    expect(plugin.getApp()).toBe(app);
    expect(plugin.getPluginManifest()).toBe(manifest);
    expect(debounce).toHaveBeenCalledWith(expect.any(Function), 500, true);

    plugin.settings = new DiscordRPCSettings();
    plugin.setState(PluginState.connecting);
    expect(plugin.getState()).toBe(PluginState.connecting);
  });

  describe("onload", () => {
    it("sets up status bar, settings, events, commands, active file, and connects on start", async () => {
      const activeFile = { basename: "Note", extension: "md" } as TFile;
      const app = createMockApp();
      app.workspace.getActiveFile.mockReturnValue(activeFile);

      const { plugin, statusBarEl } = createPlugin(app);
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        autoHideStatusBar: true,
        connectOnStart: true,
      });

      await plugin.onload();

      expect(mockStatusBarCtor).toHaveBeenCalledWith(statusBarEl);
      expect(plugin.settings.autoHideStatusBar).toBe(true);
      expect(plugin.settings.showVaultName).toBe(true);
      expect(plugin.currentFile).toBe(activeFile);

      expect(plugin.addSettingTab).toHaveBeenCalledTimes(1);
      expect(mockSettingsTabCtor).toHaveBeenCalledWith(app, plugin);

      expect(plugin.registerEvent).toHaveBeenCalledTimes(3);
      expect(app.workspace.on).toHaveBeenCalledWith(
        "file-open",
        expect.any(Function),
      );
      expect(app.workspace.on).toHaveBeenCalledWith(
        "active-leaf-change",
        expect.any(Function),
      );
      expect(app.workspace.on).toHaveBeenCalledWith(
        "layout-change",
        expect.any(Function),
      );

      expect(createdClients).toHaveLength(1);
      expect(createdClients[0].options).toEqual({
        clientId: "1571667739095990462",
        transport: { type: "ipc" },
      });
    });

    it("stays disconnected when connectOnStart is false and handles null loadData", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });

      await plugin.onload();

      expect(createdClients).toHaveLength(0);
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(mockStatusBarDisplayState).toHaveBeenCalledWith(
        PluginState.disconnected,
        false,
      );
      expect(plugin.currentFile).toBeUndefined();
    });

    it("wires statusBar click and commands to connect and disconnect", async () => {
      const { plugin, statusBarEl } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });

      await plugin.onload();

      const domCall = vi.mocked(plugin.registerDomEvent).mock.calls[0];
      expect(domCall[0]).toBe(statusBarEl);
      expect(domCall[1]).toBe("click");
      const onClick = domCall[2] as () => Promise<void>;

      // Click while disconnected -> connects
      await onClick();
      expect(createdClients).toHaveLength(1);

      // Simulate ready -> connected, then click -> disconnects
      createdClients[0].emit("ready");
      expect(plugin.getState()).toBe(PluginState.connected);
      await onClick();
      expect(plugin.getState()).toBe(PluginState.disconnected);

      // Click while connecting -> no-op
      plugin.setState(PluginState.connecting);
      await onClick();
      expect(createdClients).toHaveLength(1);
      expect(plugin.getState()).toBe(PluginState.connecting);

      // Commands
      const commands = vi.mocked(plugin.addCommand).mock.calls.map((c) => c[0]);
      expect(commands).toHaveLength(2);
      expect(commands[0].id).toBe("reconnect-discord");
      expect(commands[0].name).toBe("Reconnect to Discord");
      expect(commands[1].id).toBe("disconnect-discord");
      expect(commands[1].name).toBe("Disconnect from Discord");

      await commands[0].callback?.();
      expect(createdClients).toHaveLength(2);
      await commands[1].callback?.();
      expect(plugin.getState()).toBe(PluginState.disconnected);
    });

    it("handles workspace file-open, active-leaf-change, and layout-change events", async () => {
      const app = createMockApp();
      const { plugin } = createPlugin(app);
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      const refreshSpy = vi
        .spyOn(plugin, "refreshActivity")
        .mockResolvedValue(undefined);

      const newFile = { basename: "Opened", extension: "md" } as TFile;
      app.workspaceEvents.get("file-open")?.(newFile);
      expect(plugin.currentFile).toBe(newFile);
      expect(refreshSpy).not.toHaveBeenCalled();

      // Mode-change events are ignored while disconnected
      app.workspace.getActiveViewOfType.mockReturnValue(
        new MockMarkdownView("preview"),
      );
      app.workspaceEvents.get("active-leaf-change")?.();
      await Promise.resolve();
      expect(refreshSpy).not.toHaveBeenCalled();

      // Connect and test mode-change events
      app.workspace.getActiveViewOfType.mockReturnValue(null);
      await plugin.connectDiscord();
      createdClients[0].emit("ready");

      app.workspace.getActiveViewOfType.mockReturnValue(
        new MockMarkdownView("preview"),
      );
      app.workspaceEvents.get("active-leaf-change")?.();
      await Promise.resolve();
      expect(refreshSpy).toHaveBeenCalledTimes(2); // 1 from connect + 1 from mode change

      app.workspaceEvents.get("layout-change")?.();
      await Promise.resolve();
      expect(refreshSpy).toHaveBeenCalledTimes(3);
    });

    it("skips refreshActivityIfModeChanged when mode did not change or showReadWriteImage is false", async () => {
      const app = createMockApp();
      const { plugin } = createPlugin(app);
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();
      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");
      await plugin.refreshActivity();
      expect(client.request).toHaveBeenCalledTimes(1);

      // Same mode ("write") -> no republish
      app.workspaceEvents.get("layout-change")?.();
      await Promise.resolve();
      expect(client.request).toHaveBeenCalledTimes(1);

      // Disabled showReadWriteImage -> smallImage is null -> no republish
      plugin.settings.showReadWriteImage = false;
      app.workspace.getActiveViewOfType.mockReturnValue(
        new MockMarkdownView("preview"),
      );
      app.workspaceEvents.get("layout-change")?.();
      await Promise.resolve();
      expect(client.request).toHaveBeenCalledTimes(1);
    });
  });

  describe("connectDiscord, waitForReady, and disconnectDiscord", () => {
    it("waits for ready event with 3000ms timeout when rpc.user is missing and clears timeout on ready", async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
      const setTimeoutSpy = vi.spyOn(window, "setTimeout");

      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        if (plugin.rpc) {
          clearRpcUser(plugin.rpc);
        }
      });

      const connectPromise = plugin.connectDiscord();
      await vi.waitFor(() =>
        expect(createdClients[0]?.login).toHaveBeenCalled(),
      );
      await vi.waitFor(() =>
        expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 3000),
      );

      createdClients[0].emit("ready");
      await connectPromise;

      expect(clearTimeoutSpy).toHaveBeenCalled();
      expect(plugin.getState()).toBe(PluginState.connected);
      expect(mockLoggerLog).toHaveBeenCalledWith("Connected to Discord", true);
      expect(createdClients[0].request).toHaveBeenCalledTimes(1);
    });
  });

  describe("connection lifecycle & error handling", () => {
    it("handles waitForReady timeout when ready is delayed past 3000ms", async () => {
      vi.useFakeTimers();
      const setTimeoutSpy = vi.spyOn(window, "setTimeout");
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      // Clear rpc.user when connectDiscord transitions to connecting so waitForReady is entered.
      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        if (plugin.rpc) {
          clearRpcUser(plugin.rpc);
        }
      });

      const connectPromise = plugin.connectDiscord();
      let settled = false;
      const settledPromise = connectPromise.finally(() => {
        settled = true;
      });

      // Flush microtasks so destroyClient() and rpc.login() resolve and register
      // the 3000ms waitForReady timer at t=0 without advancing fake time.
      await vi.advanceTimersByTimeAsync(0);
      expect(createdClients[0]?.login).toHaveBeenCalled();
      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 3000);

      // Advance 2999ms: waitForReady timeout has not fired yet
      await vi.advanceTimersByTimeAsync(2999);
      expect(settled).toBe(false);

      // Advance the final 1ms to hit the 3000ms deadline
      await vi.advanceTimersByTimeAsync(1);
      await settledPromise;
      expect(settled).toBe(true);

      expect(plugin.getState()).toBe(PluginState.connecting);
    });

    it("handles connection loss via disconnected event and socket close idempotently", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const client = createdClients[0];

      // Ignored if not yet connected
      client.emit("disconnected");
      expect(mockLoggerLog).not.toHaveBeenCalled();

      // Fresh connected client: socket close followed by "disconnected" only logs once
      await plugin.connectDiscord();
      const client2 = createdClients[1];
      client2.emit("ready");
      expect(plugin.getState()).toBe(PluginState.connected);
      mockLoggerLog.mockClear();

      // Socket close triggers onLost
      client2.transport.socket?.emitClose();
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(mockLoggerLog).toHaveBeenCalledTimes(1);
      expect(mockLoggerLog).toHaveBeenCalledWith(
        "Lost connection to Discord",
        true,
      );

      // Subsequent disconnected event is ignored because state is no longer connected
      client2.emit("disconnected");
      expect(mockLoggerLog).toHaveBeenCalledTimes(1);
    });

    it("handles connection loss via disconnected event while connected and ignores if rpc was cleared", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");
      mockLoggerLog.mockClear();

      // If rpc was cleared without changing currentAttempt, onLost is ignored
      plugin.rpc = undefined;
      client.emit("disconnected");
      expect(plugin.getState()).toBe(PluginState.connected);
      expect(mockLoggerLog).not.toHaveBeenCalled();

      // Fresh connection: emit "disconnected" -> transitions to disconnected
      await plugin.connectDiscord();
      const client2 = createdClients[1];
      client2.emit("ready");
      mockLoggerLog.mockClear();

      client2.emit("disconnected");
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(mockLoggerLog).toHaveBeenCalledWith(
        "Lost connection to Discord",
        true,
      );
    });

    it("connects cleanly when transport.socket is undefined", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        if (plugin.rpc) {
          (plugin.rpc.transport as { socket?: unknown }).socket = undefined;
        }
      });

      await expect(plugin.connectDiscord()).resolves.toBeUndefined();
      expect(createdClients[0].login).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it("ignores onLost from a replaced client", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const firstClient = createdClients[0];
      firstClient.emit("ready");

      await plugin.connectDiscord();
      const secondClient = createdClients[1];
      secondClient.emit("ready");
      mockLoggerLog.mockClear();

      firstClient.emit("disconnected");
      expect(plugin.getState()).toBe(PluginState.connected);
      expect(mockLoggerLog).not.toHaveBeenCalled();
    });

    it("logs error and sets disconnected state when rpc.login fails", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      const loginError = new Error("IPC not found");
      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        vi.mocked(plugin.rpc!.login).mockRejectedValueOnce(loginError);
      });

      await plugin.connectDiscord();

      expect(errorSpy).toHaveBeenCalledWith(
        "discordrpc: failed to connect to Discord",
        loginError,
      );
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(mockLoggerLog).toHaveBeenCalledWith(
        "Failed to connect to Discord",
        true,
      );
    });

    it("disconnectDiscord clears activity, destroys client, and logs", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");
      mockLoggerLog.mockClear();

      await plugin.disconnectDiscord();

      expect(client.user?.clearActivity).toHaveBeenCalledTimes(1);
      expect(client.destroy).toHaveBeenCalledTimes(1);
      expect(plugin.rpc).toBeUndefined();
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(mockLoggerLog).toHaveBeenCalledWith(
        "Disconnected from Discord",
        true,
      );
    });

    it("destroyClient still calls destroy if clearActivity throws, and swallows destroy errors", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const client = createdClients[0];
      client.user!.clearActivity.mockRejectedValueOnce(new Error("clear fail"));
      client.destroy.mockRejectedValueOnce(new Error("destroy fail"));

      await expect(plugin.disconnectDiscord()).resolves.toBeUndefined();
      expect(client.destroy).toHaveBeenCalledTimes(1);
    });

    it("invalidates in-flight connectDiscord when disconnectDiscord is called", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      let resolveLogin!: () => void;
      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        clearRpcUser(plugin.rpc!);
        vi.mocked(plugin.rpc!.login).mockImplementationOnce(
          () =>
            new Promise<void>((r) => {
              resolveLogin = r;
            }),
        );
      });

      const setTimeoutSpy = vi.spyOn(window, "setTimeout");
      const connectPromise = plugin.connectDiscord();
      await vi.waitFor(() => expect(createdClients).toHaveLength(1));
      const client = createdClients[0];

      await plugin.disconnectDiscord();
      resolveLogin();
      await connectPromise;

      // Ready fired after invalidation is ignored, and waitForReady was never entered
      client.emit("ready");
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(client.request).not.toHaveBeenCalled();
    });

    it("aborts after waitForReady and ignores login errors when attempt is invalidated", async () => {
      vi.useFakeTimers();
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      // Case 1: invalidated while awaiting waitForReady
      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        clearRpcUser(plugin.rpc!);
      });
      const refreshSpy = vi.spyOn(plugin, "refreshActivity");
      const connect1 = plugin.connectDiscord();
      await vi.waitFor(() =>
        expect(createdClients[0]?.login).toHaveBeenCalled(),
      );
      await plugin.disconnectDiscord();
      await vi.advanceTimersByTimeAsync(3000);
      await connect1;
      expect(refreshSpy).not.toHaveBeenCalled();

      // Case 2: invalidated before login rejects -> error is ignored
      let rejectLogin!: (err: Error) => void;
      vi.spyOn(plugin, "setState").mockImplementationOnce((state) => {
        plugin.state = state;
        vi.mocked(plugin.rpc!.login).mockImplementationOnce(
          () =>
            new Promise<void>((_, rej) => {
              rejectLogin = rej;
            }),
        );
      });
      mockLoggerLog.mockClear();
      errorSpy.mockClear();

      const connect2 = plugin.connectDiscord();
      await vi.waitFor(() => expect(createdClients).toHaveLength(2));
      await plugin.disconnectDiscord();
      mockLoggerLog.mockClear();

      rejectLogin(new Error("late failure"));
      await connect2;
      expect(errorSpy).not.toHaveBeenCalled();
      expect(mockLoggerLog).not.toHaveBeenCalled();
    });

    it("skips disconnectDiscord state/log if a newer connectDiscord started during destroyClient", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const firstClient = createdClients[0];
      firstClient.emit("ready");
      let resolveDestroy!: () => void;
      firstClient.destroy.mockImplementationOnce(
        () =>
          new Promise<void>((r) => {
            resolveDestroy = r;
          }),
      );

      const disconnectPromise = plugin.disconnectDiscord();
      await vi.waitFor(() => expect(resolveDestroy).toBeTypeOf("function"));
      const connectPromise = plugin.connectDiscord();
      await vi.waitFor(() =>
        expect(plugin.getState()).toBe(PluginState.connecting),
      );
      resolveDestroy();

      await Promise.all([disconnectPromise, connectPromise]);
      expect(plugin.getState()).toBe(PluginState.connecting);
      expect(mockLoggerLog).not.toHaveBeenCalledWith(
        "Disconnected from Discord",
        expect.anything(),
      );
    });

    it("aborts connectDiscord if invalidated during initial destroyClient", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.connectDiscord();
      const firstClient = createdClients[0];
      let resolveDestroy!: () => void;
      firstClient.destroy.mockImplementationOnce(
        () =>
          new Promise<void>((r) => {
            resolveDestroy = r;
          }),
      );

      const connectPromise = plugin.connectDiscord();
      await vi.waitFor(() => expect(resolveDestroy).toBeTypeOf("function"));
      const disconnectPromise = plugin.disconnectDiscord();
      resolveDestroy();

      await Promise.all([connectPromise, disconnectPromise]);
      expect(createdClients).toHaveLength(1);
    });

    it("onunload shuts down, saves settings, prevents future connects, and logs unload errors", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();
      await plugin.connectDiscord();
      const client = createdClients[0];

      plugin.onunload();
      await vi.waitFor(() => expect(plugin.saveData).toHaveBeenCalled());

      expect(client.destroy).toHaveBeenCalledTimes(1);
      expect(plugin.getState()).toBe(PluginState.disconnected);
      expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings);

      // Subsequent connectDiscord is a no-op because stopping = true (does not call destroyClient)
      const destroySpy = vi.spyOn(
        plugin as unknown as { destroyClient: () => Promise<void> },
        "destroyClient",
      );
      await plugin.connectDiscord();
      expect(destroySpy).not.toHaveBeenCalled();
      expect(createdClients).toHaveLength(1);

      // Unload error is logged
      const saveError = new Error("Save failed");
      vi.spyOn(plugin, "saveData").mockRejectedValueOnce(saveError);
      plugin.onunload();
      await vi.waitFor(() =>
        expect(errorSpy).toHaveBeenCalledWith(
          "discordrpc: error during unload",
          saveError,
        ),
      );
    });
  });

  describe("onFileOpen, refreshActivity, and setActivity", () => {
    it("does nothing in setActivity when disconnected or rpc is missing", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();

      await plugin.setActivity("Vault", "Note", "md");
      expect(createdClients).toHaveLength(0);
    });

    it("publishes full activity payload with default settings and updates on file open", async () => {
      const { plugin, app } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();
      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");

      // Connected but no file yet -> uses "..." and ""
      await plugin.refreshActivity();
      expect(client.request).toHaveBeenLastCalledWith("SET_ACTIVITY", {
        pid: process.pid,
        activity: {
          timestamps: { start: plugin.loadedTime.getTime() },
          assets: {
            large_image: "vault_logo",
            large_text: "Obsidian",
            small_image: "write",
            small_text: "Editing",
          },
          details: "...",
          state: "Vault: MyVault",
        },
      });

      // Open a file -> includes extension
      const file = { basename: "Daily", extension: "md" } as TFile;
      app.workspace.getActiveViewOfType.mockReturnValue(
        new MockMarkdownView("preview"),
      );
      await plugin.onFileOpen(file);

      expect(client.request).toHaveBeenLastCalledWith("SET_ACTIVITY", {
        pid: process.pid,
        activity: {
          timestamps: { start: plugin.loadedTime.getTime() },
          assets: {
            large_image: "vault_logo",
            large_text: "Obsidian",
            small_image: "read",
            small_text: "Reading",
          },
          details: "Daily.md",
          state: "Vault: MyVault",
        },
      });

      // Closing file (null) clears currentFile
      await plugin.onFileOpen(null);
      expect(plugin.currentFile).toBeUndefined();
    });

    it("supports privacyMode, watching type, original icon, custom vault name, and hidden fields", async () => {
      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
        privacyMode: true,
        useWatchingType: true,
        useOriginalIcon: true,
        showReadWriteImage: false,
      });
      await plugin.onload();
      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");

      await plugin.setActivity("RealVault", "Secret", "md");
      expect(client.request).toHaveBeenLastCalledWith("SET_ACTIVITY", {
        pid: process.pid,
        activity: {
          type: 3,
          timestamps: { start: plugin.loadedTime.getTime() },
          assets: {
            large_image: "vault_logo_original",
            large_text: "Obsidian",
          },
          details: "Editing Notes",
          state: "Working in a Vault",
        },
      });

      // Non-privacy mode with customVaultName, no extension, hidden details & state
      plugin.settings.privacyMode = false;
      plugin.settings.customVaultName = "PublicVault";
      plugin.settings.showFileExtension = false;
      await plugin.setActivity("RealVault", "Note", "md");
      expect(client.request).toHaveBeenLastCalledWith("SET_ACTIVITY", {
        pid: process.pid,
        activity: {
          type: 3,
          timestamps: { start: plugin.loadedTime.getTime() },
          assets: {
            large_image: "vault_logo_original",
            large_text: "Obsidian",
          },
          details: "Note",
          state: "Vault: PublicVault",
        },
      });

      plugin.settings.showCurrentFileName = false;
      plugin.settings.showVaultName = false;
      await plugin.setActivity("RealVault", "Note", "md");
      const lastCall = client.request.mock.calls.at(-1)?.[1];
      expect(lastCall.activity.details).toBeUndefined();
      expect(lastCall.activity.state).toBeUndefined();
    });

    it("tracks per-file start timestamp when useLoadedTime is false", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(1_000_000));

      const { plugin } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
        useLoadedTime: false,
      });
      await plugin.onload();

      vi.setSystemTime(new Date(2_000_000));
      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");

      const file1 = { basename: "One", extension: "md" } as TFile;
      await plugin.onFileOpen(file1);
      expect(
        client.request.mock.calls.at(-1)?.[1].activity.timestamps.start,
      ).toBe(2_000_000);

      // Same file republished later keeps same timestamp
      vi.setSystemTime(new Date(3_000_000));
      await plugin.refreshActivity();
      expect(
        client.request.mock.calls.at(-1)?.[1].activity.timestamps.start,
      ).toBe(2_000_000);

      // New file gets fresh timestamp
      const file2 = { basename: "Two", extension: "md" } as TFile;
      await plugin.onFileOpen(file2);
      expect(
        client.request.mock.calls.at(-1)?.[1].activity.timestamps.start,
      ).toBe(3_000_000);
    });

    it("ignores SET_ACTIVITY completion if rpc was replaced while in flight", async () => {
      const { plugin, app } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();
      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");

      let resolveRequest!: () => void;
      client.request.mockImplementationOnce(
        () =>
          new Promise<void>((r) => {
            resolveRequest = r;
          }),
      );

      const p = plugin.setActivity("MyVault", "Note", "md");
      // Replace rpc with a new client while request is in flight
      const replacementClient = new MockClient({});
      plugin.rpc = replacementClient as unknown as typeof plugin.rpc;
      app.workspace.getActiveViewOfType.mockReturnValue(
        new MockMarkdownView("preview"),
      );
      resolveRequest();
      await p;

      // Should not re-enter refreshActivityIfModeChanged
      expect(client.request).toHaveBeenCalledTimes(1);
      expect(replacementClient.request).not.toHaveBeenCalled();
    });

    it("logs error if refreshActivityIfModeChanged fails after mode changes mid-request", async () => {
      const { plugin, app } = createPlugin();
      vi.spyOn(plugin, "loadData").mockResolvedValue({
        connectOnStart: false,
      });
      await plugin.onload();
      await plugin.connectDiscord();
      const client = createdClients[0];
      client.emit("ready");

      let resolveFirst!: () => void;
      client.request.mockImplementationOnce(
        () =>
          new Promise<void>((r) => {
            resolveFirst = r;
          }),
      );

      const p = plugin.setActivity("MyVault", "Note", "md");
      // Mode changes while first SET_ACTIVITY is in flight
      app.workspace.getActiveViewOfType.mockReturnValue(
        new MockMarkdownView("preview"),
      );
      const secondError = new Error("Mode update failed");
      client.request.mockRejectedValueOnce(secondError);

      resolveFirst();
      await p;

      await vi.waitFor(() =>
        expect(errorSpy).toHaveBeenCalledWith(
          "discordrpc: failed to update read/write image",
          secondError,
        ),
      );
    });
  });
});
