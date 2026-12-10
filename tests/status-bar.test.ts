import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginState } from "../src/settings/settings";
import { StatusBar } from "../src/status-bar";

const DISCORD_ICON_PATH =
  "M216.856 16.597A208.502 208.502 0 0 0 164.042 0c-2.275 4.113-4.933 9.645-6.766 14.046-19.692-2.961-39.203-2.961-58.533 0-1.832-4.4-4.55-9.933-6.846-14.046a207.809 207.809 0 0 0-52.855 16.638C5.618 67.147-3.443 116.4 1.087 164.956c22.169 16.555 43.653 26.612 64.775 33.193A161.094 161.094 0 0 0 79.735 175.3a136.413 136.413 0 0 1-21.846-10.632 108.636 108.636 0 0 0 5.356-4.237c42.122 19.702 87.89 19.702 129.51 0a131.66 131.66 0 0 0 5.355 4.237 136.07 136.07 0 0 1-21.886 10.653c4.006 8.02 8.638 15.67 13.873 22.848 21.142-6.58 42.646-16.637 64.815-33.213 5.316-56.288-9.08-105.09-38.056-148.36ZM85.474 135.095c-12.645 0-23.015-11.805-23.015-26.18s10.149-26.2 23.015-26.2c12.867 0 23.236 11.804 23.015 26.2.02 14.375-10.148 26.18-23.015 26.18Zm85.051 0c-12.645 0-23.014-11.805-23.014-26.18s10.148-26.2 23.014-26.2c12.867 0 23.236 11.804 23.015 26.2 0 14.375-10.148 26.18-23.015 26.18Z";

function createMockElement() {
  const el = {
    empty: vi.fn(),
    addClass: vi.fn(),
    setAttribute: vi.fn(),
    appendChild: vi.fn(),
    setText: vi.fn(),
    remove: vi.fn(),
    createSvg: vi.fn(),
  };
  el.createSvg.mockImplementation(() => createMockElement());
  return el;
}

describe("StatusBar", () => {
  let statusBarEl: ReturnType<typeof createMockElement>;
  let createdSpans: ReturnType<typeof createMockElement>[];
  let createSpanMock: ReturnType<typeof vi.fn>;
  let statusBar: StatusBar;

  beforeEach(() => {
    vi.useFakeTimers();
    createdSpans = [];

    (globalThis as unknown as { window: unknown }).window = {
      setTimeout: (...args: Parameters<typeof setTimeout>) =>
        globalThis.setTimeout(...args),
      clearTimeout: (id?: ReturnType<typeof setTimeout>) =>
        globalThis.clearTimeout(id),
    };

    createSpanMock = vi.fn(() => {
      const span = createMockElement();
      createdSpans.push(span);
      return span;
    });
    (globalThis as unknown as { createSpan: unknown }).createSpan =
      createSpanMock;

    statusBarEl = createMockElement();
    statusBar = new StatusBar(statusBarEl as unknown as HTMLElement);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("creates icon SVG and text spans in constructor", () => {
    expect(createSpanMock).toHaveBeenCalledTimes(2);
    expect(createSpanMock).toHaveBeenNthCalledWith(1, "vault-presence-icon");
    expect(createSpanMock).toHaveBeenNthCalledWith(2, "vault-presence-text");

    const iconEl = createdSpans[0];
    expect(iconEl.createSvg).toHaveBeenCalledWith("svg", {
      attr: {
        viewBox: "0 0 256 199",
        preserveAspectRatio: "xMidYMid",
        fill: "currentColor",
      },
    });

    const svgEl = iconEl.createSvg.mock.results[0].value;
    expect(svgEl.createSvg).toHaveBeenCalledWith("path", {
      attr: { d: DISCORD_ICON_PATH },
    });
  });

  it("empties status bar immediately when connected with autoHide enabled", () => {
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");

    statusBar.displayState(PluginState.connected, true);

    expect(statusBarEl.empty).toHaveBeenCalledTimes(1);
    expect(statusBarEl.addClass).not.toHaveBeenCalled();
    expect(statusBarEl.setAttribute).not.toHaveBeenCalled();
    expect(statusBarEl.appendChild).not.toHaveBeenCalled();
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("renders connected text and collapses to icon-only after 5000ms", () => {
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
    const [iconEl, textEl] = createdSpans;

    statusBar.displayState(PluginState.connected, false);

    expect(statusBarEl.empty).toHaveBeenCalledTimes(1);
    expect(statusBarEl.addClass).toHaveBeenCalledWith("vault-presence-status");
    expect(statusBarEl.setAttribute).toHaveBeenCalledWith(
      "aria-label",
      "Connected to Discord",
    );
    expect(statusBarEl.appendChild).toHaveBeenNthCalledWith(1, iconEl);
    expect(textEl.setText).toHaveBeenCalledWith("Connected to Discord");
    expect(statusBarEl.appendChild).toHaveBeenNthCalledWith(2, textEl);
    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 5000);

    vi.advanceTimersByTime(4999);
    expect(textEl.remove).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(textEl.remove).toHaveBeenCalledTimes(1);
    expect(statusBarEl.setAttribute).toHaveBeenCalledTimes(2);
    expect(statusBarEl.setAttribute).toHaveBeenLastCalledWith(
      "aria-label",
      "Connected to Discord",
    );

    // Timer was cleared inside the timeout callback, so a subsequent state
    // change does not call clearTimeout.
    statusBar.displayState(PluginState.disconnected, false);
    expect(clearTimeoutSpy).not.toHaveBeenCalled();
  });

  it("renders connecting and disconnected states without scheduling a timer", () => {
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    const [iconEl, textEl] = createdSpans;

    statusBar.displayState(PluginState.connecting, false);
    expect(statusBarEl.addClass).toHaveBeenCalledWith("vault-presence-status");
    expect(statusBarEl.setAttribute).toHaveBeenCalledWith(
      "aria-label",
      "Connecting to Discord...",
    );
    expect(textEl.setText).toHaveBeenCalledWith("Connecting to Discord...");
    expect(statusBarEl.appendChild).toHaveBeenNthCalledWith(1, iconEl);
    expect(statusBarEl.appendChild).toHaveBeenNthCalledWith(2, textEl);

    statusBar.displayState(PluginState.disconnected, true);
    expect(statusBarEl.setAttribute).toHaveBeenLastCalledWith(
      "aria-label",
      "Reconnect to Discord",
    );
    expect(textEl.setText).toHaveBeenLastCalledWith("Reconnect to Discord");
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("clears pending connected timer when state changes before 5000ms", () => {
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
    const [, textEl] = createdSpans;

    statusBar.displayState(PluginState.connected, false);
    statusBar.displayState(PluginState.disconnected, false);

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);
    expect(textEl.remove).not.toHaveBeenCalled();
  });

  it("clears pending connected timer when switching to autoHide connected", () => {
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
    const [, textEl] = createdSpans;

    statusBar.displayState(PluginState.connected, false);
    statusBar.displayState(PluginState.connected, true);

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);
    expect(textEl.remove).not.toHaveBeenCalled();
  });
});
