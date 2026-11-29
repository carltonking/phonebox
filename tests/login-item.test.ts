import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { projectRoot, renderLaunchAgent, startLaunchAgent } from "../scripts/login-item.mjs";

const spaced = "/Users/me/02 - REPOS/phonebox-iphone";

describe("login item", () => {
  it("decodes a file URL so a path with spaces stays intact", () => {
    const moduleUrl = pathToFileURL(`${spaced}/scripts/login-item.mjs`).href;
    expect(moduleUrl).toContain("02%20-%20REPOS");
    expect(projectRoot(moduleUrl)).toBe(spaced);
  });

  it("writes the real path into the LaunchAgent plist", () => {
    const plist = renderLaunchAgent({
      root: spaced,
      nodeBin: "/usr/local/bin/node",
      tsxCli: `${spaced}/node_modules/tsx/dist/cli.mjs`,
      entry: `${spaced}/server/index.ts`,
      logFile: "/Users/me/.phonebox-iphone/host.log",
    });
    expect(plist).toContain("<string>/Users/me/02 - REPOS/phonebox-iphone</string>");
    expect(plist).toContain("<string>/Users/me/02 - REPOS/phonebox-iphone/server/index.ts</string>");
    expect(plist).not.toContain("%20");
    expect(plist).not.toContain("02%20-%20REPOS");
  });

  it("bootstraps and kickstarts so the host runs now", () => {
    const calls: string[][] = [];
    const plist = `${spaced}/Library/LaunchAgents/com.phonebox.iphone.plist`;
    const started = startLaunchAgent(plist, {
      uid: 501,
      spawn(_command, args) {
        calls.push(args);
        return { status: 0, stderr: "" };
      },
    });
    expect(started.status).toBe(0);
    expect(calls).toEqual([
      ["bootout", "gui/501/com.phonebox.iphone"],
      ["bootstrap", "gui/501", plist],
      ["kickstart", "-k", "gui/501/com.phonebox.iphone"],
    ]);
    expect(calls[1][2]).toContain("02 - REPOS");
  });
});
