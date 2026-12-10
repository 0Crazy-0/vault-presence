import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notice } from "obsidian";
import { Logger } from "../src/logger";

vi.mock("obsidian", () => ({
  Notice: vi.fn(),
}));

describe("Logger", () => {
  let logger: Logger;
  let debugSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logger = new Logger();
    debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.clearAllMocks();
    debugSpy.mockRestore();
  });

  it("shows a Notice and logs to console.debug when showPopups is true", () => {
    logger.log("Connected to Discord", true);

    expect(Notice).toHaveBeenCalledTimes(1);
    expect(Notice).toHaveBeenCalledWith("Connected to Discord");
    expect(debugSpy).toHaveBeenCalledTimes(1);
    expect(debugSpy).toHaveBeenCalledWith("discordrpc: Connected to Discord");
  });

  it("does not show a Notice but still logs to console.debug when showPopups is false", () => {
    logger.log("Disconnected from Discord", false);

    expect(Notice).not.toHaveBeenCalled();
    expect(debugSpy).toHaveBeenCalledTimes(1);
    expect(debugSpy).toHaveBeenCalledWith(
      "discordrpc: Disconnected from Discord",
    );
  });

  it("always shows a Notice when logIgnoreNoNotice is called", () => {
    logger.logIgnoreNoNotice("Privacy Mode Enabled");

    expect(Notice).toHaveBeenCalledTimes(1);
    expect(Notice).toHaveBeenCalledWith("Privacy Mode Enabled");
    expect(debugSpy).toHaveBeenCalledTimes(1);
    expect(debugSpy).toHaveBeenCalledWith("discordrpc: Privacy Mode Enabled");
  });
});
