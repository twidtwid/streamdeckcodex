(() => {
  let socket;
  let context;
  let actionId = "";
  let settings = {};
  let controller = "";

  const app = document.getElementById("app");

  window.connectElgatoStreamDeckSocket = (
    port,
    uuid,
    registerEvent,
    _info,
    actionInfo,
  ) => {
    context = uuid;
    const info = JSON.parse(actionInfo);
    actionId = info.action;
    settings = info.payload?.settings || {};
    controller = info.payload?.controller || "";
    socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ event: registerEvent, uuid }));
      render();
    });
  };

  const commandOptions = [
    ["accept", "Accept current request"],
    ["reject", "Reject current request"],
    ["dictate", "Push to talk"],
    ["send", "Send composer"],
    ["new-chat", "New chat"],
    ["fast", "Toggle Fast mode"],
    ["plan", "Toggle Plan mode"],
    ["compact", "Compact task"],
    ["skills", "Open Skills"],
    ["sidebar", "Toggle sidebar"],
    ["settings", "Open Settings"],
    ["review-panel", "Open Review"],
    ["browser", "Open Browser"],
    ["files", "Open Files"],
    ["side-chat", "Open Side chat"],
  ];

  const codexOnlyCommands = new Set(["accept", "reject"]);
  const workflowOptions = [
    ["pr-review", "PR review"],
    ["debug", "Debug"],
    ["refactor", "Refactor"],
    ["tests", "Add tests"],
  ];

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  }

  function select(name, label, values, fallback) {
    const current = settings[name] || fallback;
    if (name === "commandId" && !values.some(([value]) => value === current))
      values = [
        [current, "Unavailable in Claude — choose a command"],
        ...values,
      ];
    return `<label>${label}<select data-setting="${name}">${values
      .map(
        ([value, title]) =>
          `<option value="${value}" ${current === value ? "selected" : ""}>${title}</option>`,
      )
      .join("")}</select></label>`;
  }

  function text(name, label, placeholder = "") {
    return `<label>${label}<input data-setting="${name}" value="${esc(settings[name])}" placeholder="${esc(placeholder)}"></label>`;
  }

  function number(name, label, fallback, min, max) {
    return `<label>${label}<input type="number" min="${min}" max="${max}" data-setting="${name}" value="${esc(settings[name] ?? fallback)}"></label>`;
  }

  function checkbox(name, label, fallback = false) {
    const checked = settings[name] ?? fallback;
    return `<label class="check"><input type="checkbox" data-setting="${name}" ${checked ? "checked" : ""}>${label}</label>`;
  }

  function render() {
    let html = "";
    if (actionId.endsWith(".agent-status")) {
      html =
        number("slot", "Agent slot", 1, 1, 8) +
        `<p class="muted note">Slots follow the selected app’s chat recency; the bundled pages place slots 1 to 6. Press a key to open and acknowledge that chat.</p>`;
    } else if (actionId.endsWith(".command")) {
      html =
        controller === "Encoder"
          ? `<p class="muted note">Rotate between FAST, Plan, Compact, Review, Browser, Files, and Side chat. Claude skips commands not available in its current Code view.</p>`
          : select(
              "commandId",
              "Command",
              settings.provider === "claude" || settings.provider === "auto"
                ? commandOptions.filter(([id]) => !codexOnlyCommands.has(id))
                : commandOptions,
              "new-chat",
            ) +
            `<p class="muted note">Commands apply only to the visible active task and fail closed if focus changes.</p>`;
    } else if (actionId.endsWith(".workflow")) {
      html =
        select("workflowId", "Workflow", workflowOptions, "pr-review") +
        (settings.provider === "claude"
          ? `<p class="muted note">Starts an unsent draft in the current folder or Cloud repository. Existing draft text is preserved.</p>`
          : text(
              "path",
              "Workspace path (Codex only)",
              "Focused workspace when empty",
            ));
    } else if (actionId.endsWith(".reasoning")) {
      html = `<p class="muted note">The dial reads the model's supported levels from the selected app and applies changes to the active chat. Current Claude menus offer Low through Max; the separate Ultracode toggle is preserved.</p>`;
    } else if (actionId.endsWith(".usage")) {
      html = `<p class="muted note">Codex shows weekly capacity. Claude shows the quota period and bucket exposed by its Code view. A missing quota is not treated as zero or unlimited.</p>`;
    } else if (actionId.endsWith(".context")) {
      html = `<p class="muted note">Claude reads the Context card in Session Details (or the older Usage control). Keep Session Details visible to refresh its reading.</p>`;
    } else if (actionId.endsWith(".agent-navigator")) {
      html = `<p class="muted note">Rotate to browse recent chats and press to open the selected one. With no recent chats, press starts a new chat. Touch-strip taps and holds are intentionally inert.</p>`;
    } else {
      html = `<p class="muted note">No settings are required for this action.</p>`;
    }
    app.innerHTML =
      select(
        "provider",
        "Application",
        [
          ["codex", "Codex"],
          ["claude", "Claude Code"],
          ["auto", "Follow active app"],
        ],
        "codex",
      ) +
      `<p class="muted note">Existing keys stay on Codex. Claude supports the Code tab only; unavailable controls show their status. Shared profiles follow the foreground app.</p>` +
      html;
    app.querySelectorAll("[data-setting]").forEach((element) => {
      element.addEventListener("change", save);
      if (element.tagName === "TEXTAREA" || element.type === "text") {
        element.addEventListener("input", save);
      }
    });
  }

  function save(event) {
    const element = event.currentTarget;
    let value = element.value;
    if (element.type === "checkbox") value = element.checked;
    if (element.type === "number") value = Number(element.value);
    settings = { ...settings, [element.dataset.setting]: value };
    socket.send(
      JSON.stringify({ event: "setSettings", context, payload: settings }),
    );
    if (element.dataset.setting === "provider") render();
  }
})();
