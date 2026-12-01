import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { sharedId } from "./shared-profile.mjs";

const prefix = "com.todd.streamdeckcodex.";
const id = (value) => sharedId(`master-v2:${value}`);
const command = (commandId, name) => ({
  name,
  uuid: prefix + "command",
  settings: { commandId },
});
export function masterGroups(contract) {
  const controls = [
    ...["Codex Left", "Claude Left", "Codex Context", "Claude Context"].map(
      (name) => ({
        name,
        uuid:
          prefix +
          name.toLowerCase().replaceAll(" ", "-").replace("-left", "-weekly"),
        settings: {},
      }),
    ),
    command("dictate", "PTT"),
    command("send", "Send"),
    command("fast", "Fast"),
    { name: "Permissions", uuid: prefix + "approval-mode", settings: {} },
  ];
  // The dedicated quota action is named Left, but its stable ID predates that label.
  controls[0].uuid = prefix + "codex-weekly";
  controls[1].uuid = prefix + "claude-weekly";
  const workspace = [
    command("new-chat", "New chat"),
    command("plan", "Plan"),
    command("compact", "Compact"),
    command("skills", "Skills"),
    command("settings", "Settings"),
    command("review-panel", "Review"),
    command("browser", "Browser"),
    command("files", "Files"),
    command("side-chat", "Side chat"),
    command("sidebar", "Sidebar"),
  ];
  const workflows = contract.pages.flatMap((page) =>
    page.keys.filter((key) =>
      String(key.settings.action ?? "").startsWith("workflow:"),
    ),
  );
  return [
    { name: "Live controls", keys: controls },
    { name: "Workspace", keys: workspace },
    { name: "Workflows", keys: workflows },
  ];
}
export async function writeMasterProfile(root, device, contract, assetsRoot) {
  const capacity = device.columns * device.rows;
  // Every device can navigate from its own keys, including Mini (no swipe surface).
  const contentCapacity = capacity - 2;
  const groups = masterGroups(contract);
  const pages = groups.flatMap((group) =>
    Array.from(
      { length: Math.ceil(group.keys.length / contentCapacity) },
      (_, i) => ({
        id: id(`${device.slug}:${group.name}:${i}`),
        name: `${group.name}${group.keys.length > contentCapacity ? ` ${i + 1}` : ""}`,
        keys: group.keys.slice(i * contentCapacity, (i + 1) * contentCapacity),
      }),
    ),
  );
  const defaultId = id(`${device.slug}:default`);
  const name = `Codex + Claude Master — ${device.name}`;
  const json = async (path, value) => {
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, JSON.stringify(value, null, 2) + "\n");
  };
  await json(join(root, "manifest.json"), {
    Device: { Model: device.model, UUID: "" },
    InstalledByPluginUUID: "com.todd.streamdeckcodex",
    Name: name,
    PreconfiguredName: name,
    Version: "3.0",
    Pages: {
      Current: pages[0].id,
      Default: defaultId,
      Pages: pages.map((p) => p.id),
    },
  });
  await json(join(root, "Profiles", defaultId, "manifest.json"), {
    Controllers: [{ Type: "Keypad", Actions: null }],
    Name: "",
    Icon: "",
  });
  function action(key, identity) {
    return {
      ActionID: id(identity),
      LinkedTitle: false,
      Name: key.name,
      Resources: null,
      Settings: { ...key.settings, provider: "auto" },
      State: 0,
      States: [{ Image: "", TitleAlignment: "bottom" }],
      UUID: key.uuid,
    };
  }
  for (const page of pages) {
    const actions = Object.fromEntries(
      page.keys.map((key, index) => [
        `${index % device.columns},${Math.floor(index / device.columns)}`,
        action(key, `${device.slug}:${page.id}:${index}`),
      ]),
    );
    const pageRoot = join(root, "Profiles", page.id);
    await mkdir(join(pageRoot, "Images"), { recursive: true });
    for (const [offset, direction] of [
      [2, "previous"],
      [1, "next"],
    ]) {
      const index = capacity - offset;
      const image = `${direction}.png`;
      await writeFile(
        join(pageRoot, "Images", image),
        await readFile(join(assetsRoot, image)),
      );
      actions[
        `${index % device.columns},${Math.floor(index / device.columns)}`
      ] = {
        ActionID: id(`${device.slug}:${page.id}:${direction}`),
        LinkedTitle: false,
        Name: direction === "next" ? "Next Page" : "Previous Page",
        Plugin: {
          Name: "Pages",
          UUID: "com.elgato.streamdeck.page",
          Version: "1.0",
        },
        Resources: null,
        Settings: {},
        State: 0,
        States: [{ Image: `Images/${image}` }],
        UUID: `com.elgato.streamdeck.page.${direction}`,
      };
    }
    const controllers = [{ Type: "Keypad", Actions: actions }];
    if (device.slug === "plus")
      controllers.push({
        Type: "Encoder",
        Actions: Object.fromEntries(
          [
            {
              name: "Workflows",
              uuid: prefix + "workflow",
              settings: { workflowId: "pr-review" },
            },
            {
              name: "Actions",
              uuid: prefix + "command",
              settings: { commandId: "fast" },
            },
            { name: "Model", uuid: prefix + "model", settings: {} },
            { name: "Effort", uuid: prefix + "reasoning", settings: {} },
          ].map((key, index) => [
            `${index},0`,
            action(key, `${device.slug}:${page.id}:encoder:${index}`),
          ]),
        ),
      });
    await json(join(pageRoot, "manifest.json"), {
      Controllers: controllers,
      Name: page.name,
      Icon: "",
    });
  }
}
