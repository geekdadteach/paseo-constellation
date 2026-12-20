import {advancedToggles,advancedSelects} from "./shared/advanced";
import { efforts, cacheChoices, modes, extras } from "./shared/claude-settings";
import { useEffect, useState, useRef } from "react";
import { View, ScrollView, Text, Pressable, TextInput } from "react-native";
import {
  useRpc,
  type PluginScreenProps,
  type PluginAgentPanelProps,
  type PluginClientContext,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import {
  control,
  settings,
  images,
  names,
  vendors,
  media,
  manual,
  type Request,
  type Vendor,
  type Scope,
  type Snapshot,
} from "./shared/api";
type Props = {
  theme: PluginScreenProps["theme"];
  chat?: string;
  workspace?: string;
};
function ClaudeGuide({ theme }: { theme: Props["theme"] }) {
  const [open, setOpen] = useState(false);
  const c = theme.colors;
  const groups = [
    { title: "Effort", items: efforts },
    { title: "Reuse repeated input", items: cacheChoices },
    {
      title: "Optional tools",
      items: [
        ...Object.values(extras),
        ...Object.values(advancedToggles),
        ...advancedSelects,
      ],
    },
    { title: "Mode and permissions", items: modes },
  ];
  return (
    <View style={{ backgroundColor: c.surface1, borderRadius: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{
          padding: 15,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Text
          style={{
            flex: 1,
            color: c.foreground,
            fontWeight: "600",
            fontSize: 16,
          }}
        >
          Claude settings explained
        </Text>
        <Text style={{ color: c.foreground }}>{open ? "Hide" : "Show"}</Text>
      </Pressable>
      {open && (
        <View style={{ padding: 15, paddingTop: 0, gap: 12 }}>
          <Text style={{ color: c.foreground, lineHeight: 21 }}>
            Start with Medium effort, 5 minutes of caching and Chat +
            delegation. Leave optional tools off until you need them. Change
            effort in Agent settings before your next message.
          </Text>
          {groups.map((group) => (
            <View key={group.title} style={{ gap: 9 }}>
              <Text
                style={{ color: c.foreground, fontSize: 17, fontWeight: "700" }}
              >
                {group.title}
              </Text>
              {group.items.map((item) => (
                <Text
                  key={item.label}
                  style={{ color: c.foreground, lineHeight: 21 }}
                >
                  <Text style={{ fontWeight: "600" }}>{item.label}. </Text>
                  {item.description}
                </Text>
              ))}
            </View>
          ))}
          <Text style={{ color: c.foreground, lineHeight: 21 }}>
            A daily USD stop blocks web access, the advisor, automatic
            summaries, hosted execution and Fast mode. Cache writes cost extra,
            but reusing cached input can reduce costs. AWS does not offer Fast
            mode. Hosted files from code execution are not downloaded through
            Shared Vault.
          </Text>
        </View>
      )}
    </View>
  );
}
function Panel({ theme, chat, workspace }: Props) {
  const [level, set] = useState(chat ? "Chat" : "Host");
  const c = theme.colors;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.surface0 }}
      contentContainerStyle={{ padding: 18 }}
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={{ width: "100%", maxWidth: 760, alignSelf: "center", gap: 16 }}
      >
        <Text style={{ fontSize: 26, fontWeight: "700", color: c.foreground }}>
          Constellation
        </Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {(chat ? ["Chat", "Workspace", "Host"] : ["Host"]).map((x) => (
            <Pressable
              key={x}
              onPress={() => set(x)}
              style={{
                padding: 10,
                borderRadius: 9,
                backgroundColor: x === level ? c.accent : c.surface1,
              }}
            >
              <Text
                style={{
                  color: x === level ? c.accentForeground : c.foreground,
                }}
              >
                {x}
              </Text>
            </Pressable>
          ))}
        </View>
        <ClaudeGuide theme={theme} />
        <Body
          key={level + (chat ?? "") + (workspace ?? "")}
          theme={theme}
          scope={{
            chat: level === "Chat" ? chat : undefined,
            workspace: level === "Host" ? undefined : workspace,
          }}
        />
      </View>
    </ScrollView>
  );
}
function Body({ theme, scope }: { theme: Props["theme"]; scope: Scope }) {
  const rpc = useRpc(control),
    [data, set] = useState<Snapshot>(),
    [v, choose] = useState<Vendor>("anthropic"),
    [note, say] = useState(""),
    [busy, wait] = useState(false);
  const [manage, setManage] = useState(false);
  const [ip, setIp] = useState(""),
    [sharingNote, setSharingNote] = useState("");
  const [pass, P] = useState(""),
    [key, K] = useState(""),
    [mem, M] = useState<string>(),
    [values, V] = useState<Record<string, string>>({}),
    [block, B] = useState<boolean>(),
    [confirm, C] = useState("");
  const [advanced, expand] = useState(false),
    [temporary, temp] = useState(false),
    [repeat, repeatPass] = useState("");
  const run = useRpc(manual),
    [action, A] = useState<Request["action"]>("ask"),
    [prompt, T] = useState(""),
    [file, F] = useState(""),
    [result, R] = useState(""),
    [ready, Q] = useState(false);
  async function request() {
    if (!ready) {
      Q(true);
      return;
    }
    Q(false);
    wait(true);
    R("Waiting for " + names[v] + "…");
    try {
      const response = await run({
        agent: scope.chat!,
        request: {
          provider: v,
          action,
          prompt,
          ...(action === "edit" || action === "transcribe" ? { file } : {}),
        },
      });
      R(response.text);
    } catch {
      R("No response. Check usage before retrying.");
    } finally {
      wait(false);
    }
  }
  const seq = useRef(0);
  async function send(o: Omit<Parameters<typeof rpc>[0], "scope">) {
    const n = ++seq.current;
    if (o.op !== "view") wait(true);
    try {
      const result = await rpc({ ...o, scope });
      if (n === seq.current) {
        if (result.vault === "open") {
          P("");
          repeatPass("");
        }
        if (
          [
            "host",
            "join",
            "check",
            "disconnect",
            "add",
            "allow",
            "revoke",
            "stop",
          ].includes(o.op)
        )
          setSharingNote(result.note);
        set(result);
        if (o.op !== "view") say(result.note || "Updated.");
      }
    } catch {
      say("Unable to complete request. Check the host and field values.");
    } finally {
      if (o.op !== "view") wait(false);
    }
  }
  useEffect(() => {
    void send({ op: "view" });
  }, []);
  useEffect(() => {
    if (!scope.chat || busy) return;
    const timer = setInterval(() => void send({ op: "view" }), 3500);
    return () => clearInterval(timer);
  }, [busy]);
  const c = theme.colors,
    t = { color: c.foreground, lineHeight: 21 },
    heading = { ...t, fontWeight: "700" as const, fontSize: 17 },
    card = {
      backgroundColor: c.surface1,
      padding: 16,
      borderRadius: 14,
      gap: 10,
    },
    row = { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 7 };
  const button = (label: string, fn: () => void, on = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      disabled={busy}
      onPress={fn}
      style={{
        borderRadius: 9,
        backgroundColor: on ? c.accent : c.surface0,
        paddingVertical: 10,
        paddingHorizontal: 13,
        opacity: busy ? 0.6 : 1,
      }}
    >
      <Text
        style={{
          color: on ? c.accentForeground : c.foreground,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  function submitVault() {
    if (busy || !data || data.vault === "open") return;
    if (pass.length < 12 || pass.length > 512) {
      say("Use 12 to 512 characters.");
      return;
    }
    if (data.vault === "none" && pass !== repeat) {
      say("Passphrases do not match.");
      return;
    }
    temp(false);
    void send({ op: "unlock", pass });
    P("");
    repeatPass("");
  }
  const field = (
    label: string,
    value: string,
    setValue: (x: string) => void,
    secret = false,
    hint = "",
    multi = false,
    credential?: "current-password" | "new-password",
  ) => (
    <View key={label} style={{ gap: 4 }}>
      <Text style={t}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        secureTextEntry={secret}
        autoComplete={credential ?? (secret ? "off" : undefined)}
        importantForAutofill={credential ? "yes" : secret ? "no" : "auto"}
        returnKeyType={credential === "current-password" ? "done" : undefined}
        onSubmitEditing={
          credential === "current-password" ? submitVault : undefined
        }
        value={value}
        onChangeText={setValue}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multi}
        placeholder={hint}
        placeholderTextColor={c.foregroundMuted}
        style={{
          ...t,
          backgroundColor: c.surface0,
          borderRadius: 8,
          padding: 10,
          minHeight: multi ? 86 : 42,
        }}
      />
    </View>
  );
  if (!data) return <Text style={t}>{note || "Connecting to host…"}</Text>;
  const net = data.sharing;
  const linked = net?.mode === "linked" && data.vault === "none";
  const current = data.rows.find((x) => x.vendor === v)!;
  const clear = () => {
    K("");
    V({});
    B(undefined);
    C("");
  };
  const get = (k: string) =>
    values[k] ?? String((current.config as any)[k] ?? "");
  function save() {
    const config: any = {
      shareAws: current.config.shareAws,
      disabled: block ?? current.config.disabled,
    };
    if (key && key.trim().length < 8) {
      say("Check your key. It looks incomplete.");
      return;
    }
    for (const k of [
      "model",
      "image",
      "limit",
      "budget",
      "price",
      "out",
      "read",
    ]) {
      const raw = get(k).trim();
      if (raw) config[k] = k === "image" || k === "model" ? raw : Number(raw);
    }
    if (!settings.safeParse(config).success) {
      say("Check model IDs, nonnegative prices and whole-number limits.");
      return;
    }
    void send({
      op: "save",
      vendor: v,
      key: key || undefined,
      temporary,
      config,
    });
    clear();
  }
  const known = data.usage.filter((x) => x.usd !== undefined);
  const sum = (k: "usd" | "saving" | "hit" | "write" | "input" | "output") =>
    data.usage.reduce((n, x) => n + (x[k] ?? 0), 0);
  return (
    <>
      {data.pending.map((p) => (
        <View key={p.id} style={card}>
          <Text style={heading}>Share with another service?</Text>
          <Text selectable style={t}>
            {p.detail}
          </Text>
          <View style={row}>
            {button(
              "Allow once",
              () => send({ op: "approve", text: p.id }),
              true,
            )}
            {button("Deny", () => send({ op: "deny", text: p.id }))}
          </View>
        </View>
      ))}
      <Text style={t}>
        {scope.chat
          ? "Overrides workspace and host. Approve external requests here."
          : scope.workspace
            ? "Defaults for chats in this workspace."
            : "Defaults for every chat on this host. Open the Constellation panel in an agent tab for chat and workspace overrides."}
      </Text>
      {net && !scope.chat && !scope.workspace && (
        <View style={card}>
          <Text style={heading}>Shared Vault</Text>
          {net.mode === "hub" ? (
            <>
              <Text style={t}>
                {net.online ? "Hosting on this computer" : "Hub offline"} ·{" "}
                {net.peers.length} approved
              </Text>
              {button(manage ? "Hide computers" : "Manage computers", () =>
                setManage(!manage),
              )}
              {manage && (
                <>
                  <Text style={t}>
                    Approved computers can spend using all enabled host keys,
                    including future keys. This vault must stay unlocked.
                    Compare both codes before approving.
                  </Text>
                  <View style={row}>
                    {net.online
                      ? button(
                          net.adding ? "Restart pairing" : "Add computer",
                          () => send({ op: "add" }),
                          true,
                        )
                      : button("Start hub", () => send({ op: "host" }))}
                    {button("Refresh requests", () => send({ op: "view" }))}
                  </View>
                  {net.adding && (
                    <Text style={t}>
                      Enter this hub’s Tailscale IPv4 address on the other
                      computer. Refresh here within five minutes.
                    </Text>
                  )}
                  {net.pending.map((x) => (
                    <View key={x.code} style={{ gap: 5 }}>
                      <Text selectable style={t}>
                        {x.name} · {x.code}
                      </Text>
                      {button(
                        "Approve matching code",
                        () => send({ op: "allow", text: x.code }),
                        true,
                      )}
                    </View>
                  ))}
                  {net.peers.map((x) => (
                    <View key={x.code} style={{ gap: 5 }}>
                      <Text selectable style={t}>
                        {x.name} · {x.code}
                      </Text>
                      {button("Revoke access", () =>
                        send({ op: "revoke", text: x.code }),
                      )}
                    </View>
                  ))}
                  {button(
                    confirm === "stop"
                      ? "Confirm removal of all computers"
                      : "Stop sharing",
                    () =>
                      confirm === "stop" ? send({ op: "stop" }) : C("stop"),
                  )}
                </>
              )}
            </>
          ) : net.mode === "off" ? (
            <>
              <Text style={t}>
                Share saved host keys over Tailscale or connect to a trusted
                hub. Prompts, attachments and responses pass through the hub.
                Provider keys stay there.
              </Text>
              {data.vault === "open" &&
                button("Host this vault", () => send({ op: "host" }))}
              {field("Hub Tailscale IP", ip, setIp, false, "100.x.x.x")}
              {button(
                "Request access",
                () => send({ op: "join", text: ip }),
                true,
              )}
            </>
          ) : (
            <>
              <Text selectable style={t}>
                {net.ip} · {net.code}
              </Text>
              <Text style={t}>
                {net.mode === "pending"
                  ? "Refresh requests on the hub. Approve only if both codes match. Then finish pairing here."
                  : "Paired with a shared vault. Saved local keys take priority. Other calls use the hub, including prompts and attachments."}
              </Text>
              <View style={row}>
                {button(
                  net.mode === "pending"
                    ? "Finish pairing"
                    : "Check connection",
                  () => send({ op: "check" }),
                  true,
                )}
                {button(net.mode === "pending" ? "Cancel" : "Disconnect", () =>
                  send({ op: "disconnect" }),
                )}
              </View>
            </>
          )}
          {!!sharingNote && <Text style={t}>{sharingNote}</Text>}
        </View>
      )}
      {!linked && net?.mode !== "pending" && (
        <View style={card}>
          <Text style={heading}>
            {data.vault === "open"
              ? "Encrypted vault · unlocked"
              : data.vault === "locked"
                ? "Unlock your vault"
                : temporary
                  ? "Temporary keys"
                  : "Create your encrypted vault"}
          </Text>
          {data.vault === "open" ? (
            <View style={row}>
              {button("Lock vault", () => {
                clear();
                R("");
                temp(false);
                void send({ op: "lock" });
              })}
            </View>
          ) : data.vault === "none" && temporary ? (
            <>
              <Text style={t}>
                These keys disappear when the plugin reloads. Creating a vault
                saves all current keys.
              </Text>
              <View style={row}>
                {button("Set up encrypted storage", () => temp(false))}
              </View>
            </>
          ) : (
            <>
              <Text style={t}>
                One passphrase protects all provider keys saved on this host.
                Unlock once after restarting or reloading. Any connected client
                can use unlocked keys. Chat history and usage are stored
                separately.
              </Text>
              {data.vault === "none" && (
                <Text style={t}>
                  Choose a unique passphrase and keep it in your password
                  manager. There is no recovery option.
                </Text>
              )}
              {data.vault === "locked" && (
                <Text style={t}>
                  On iPhone, tap the field and choose Passwords on the keyboard.
                  Select this host’s saved vault passphrase and use Face ID or
                  Touch ID if prompted. Then tap Unlock. Save the passphrase in
                  Passwords once if it’s missing. Keep your API key on the host.
                </Text>
              )}
              {field(
                "Vault passphrase",
                pass,
                P,
                true,
                "At least 12 characters",
                false,
                data.vault === "locked" ? "current-password" : "new-password",
              )}
              {data.vault === "none" &&
                field(
                  "Confirm passphrase",
                  repeat,
                  repeatPass,
                  true,
                  "",
                  false,
                  "new-password",
                )}
              <View style={row}>
                {button(
                  data.vault === "locked" ? "Unlock" : "Create vault",
                  submitVault,
                  true,
                )}
                {data.vault === "none" &&
                  button("Use temporary keys", () => {
                    temp(true);
                    P("");
                    repeatPass("");
                    say("");
                  })}
              </View>
              {note && <Text style={t}>{note}</Text>}
            </>
          )}
        </View>
      )}
      {(linked ||
        data.vault === "open" ||
        (data.vault === "none" && temporary)) && (
        <>
          <View style={card}>
            <Text style={heading}>
              {scope.workspace ? "Optional overrides" : "One key per provider"}
            </Text>
            <Text style={t}>
              {linked
                ? "Choose a provider to test its key on the hub."
                : "Select a service to add or replace its key. All chats inherit host keys by default."}
            </Text>
            {data.rows.map((x) => (
              <Pressable
                key={x.vendor}
                onPress={() => {
                  clear();
                  A("ask");
                  Q(false);
                  T("");
                  F("");
                  R("");
                  choose(x.vendor);
                  say("");
                  expand(false);
                }}
                style={{
                  ...row,
                  justifyContent: "space-between",
                  padding: 12,
                  backgroundColor: v === x.vendor ? c.accent : c.surface0,
                  borderRadius: 9,
                }}
              >
                <Text
                  style={{
                    fontWeight: "700",
                    color: v === x.vendor ? c.accentForeground : c.foreground,
                  }}
                >
                  {names[x.vendor]}
                </Text>
                <Text
                  style={{
                    color: v === x.vendor ? c.accentForeground : c.foreground,
                  }}
                >
                  {x.key === "missing"
                    ? x.vendor === "aws"
                      ? "File missing"
                      : "Add key"
                    : x.key === "locked" || x.key === "disabled"
                      ? x.key
                      : "Key · " + x.key}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={card}>
            <Text style={heading}>{names[v]}</Text>
            <Text style={t}>
              Key · {current.key} / {current.count} calls in 24h
            </Text>
            <Text style={t}>
              {current.key === "shared"
                ? "Uses the enabled host key on the hub. Check connection to see saved providers."
                : v === "aws"
                  ? "Reads ~/.claude/bedrock.env on this computer for each call. Choose AWS in the model picker for AWS billing. Anthropic API uses your direct account."
                  : v === "openrouter"
                    ? "One gateway key for supported models. Requests go through OpenRouter."
                    : "Use a direct " + names[v] + " API key."}{" "}
              Blank options inherit defaults.
            </Text>
            {v === "aws" &&
              net?.mode === "hub" &&
              !scope.chat &&
              !scope.workspace && (
                <View>
                  <Text style={t}>
                    Sharing lets all approved computers use this AWS account
                    while the hub vault is open. The key stays here.
                  </Text>
                  {button(
                    current.config.shareAws
                      ? "Stop sharing Claude on AWS"
                      : "Share Claude on AWS",
                    () =>
                      send({
                        op: "save",
                        vendor: v,
                        config: {
                          ...current.config,
                          shareAws: !current.config.shareAws,
                        },
                      }),
                  )}
                </View>
              )}
            {!linked &&
              v !== "aws" &&
              field(
                current.local ? "Replace key · blank keeps it" : "API key",
                key,
                K,
                true,
              )}
            <View style={row}>
              {!linked && v !== "aws" && button("Save key", save, true)}
              {button(
                v === "aws" ? "Test AWS connection" : "Test saved key",
                () => send({ op: "test", vendor: v }),
              )}
              {button(advanced ? "Hide options" : "Advanced", () =>
                expand(!advanced),
              )}
            </View>
            {note && (
              <Text selectable style={t}>
                {note}
              </Text>
            )}
            {advanced && (
              <>
                <Text style={t}>
                  Claude Sonnet 5.5, Opus 5.5, Haiku 5.5 and Fable 5.2 estimates
                  use built-in per-million rates. Verify current prices. The USD
                  stop checks previous estimated spend before the next call. It
                  can overshoot. It blocks unpriced actions and paid web tools.
                  Use vendor limits for hard caps.
                </Text>
                {[
                  ["model", "Chat model"],
                  ...(images[v] ? [["image", "Image model"]] : []),
                  ["limit", "Requests per 24h · 0 blocks calls"],
                  ["budget", "Daily USD estimate stop · priced chat only"],
                  ["price", "Input USD / million"],
                  ["out", "Output USD / million"],
                  ["read", "Cached read USD / million"],
                ].map(([k, label]) =>
                  field(
                    label,
                    get(k),
                    (x) => V({ ...values, [k]: x }),
                    false,
                    String((current.effective as any)[k] ?? ""),
                  ),
                )}
                <View style={row}>
                  {button(
                    (block ?? current.config.disabled)
                      ? "Blocked here"
                      : "Block here",
                    () => B(!(block ?? current.config.disabled)),
                    !!(block ?? current.config.disabled),
                  )}
                  {button("Save settings", save, true)}
                  {button(
                    confirm === v ? "Confirm removal" : "Remove override",
                    () => {
                      if (confirm === v) {
                        void send({ op: "remove", vendor: v });
                        clear();
                      } else C(v);
                    },
                  )}
                </View>
              </>
            )}
          </View>
          {scope.chat && (
            <View style={card}>
              <Text style={heading}>Send directly to {names[v]}</Text>
              <Text style={t}>
                This sends only your entry and any specified file. The answer
                stays in this panel until you leave. Media saves in the chat’s
                workspace.
              </Text>
              <View style={row}>
                {media.shape.action.options
                  .filter(
                    (a) =>
                      a === "ask" ||
                      (a.startsWith("batch") &&
                        v === "anthropic" &&
                        current.key !== "shared") ||
                      (a === "image" && v !== "anthropic" && v !== "aws") ||
                      (a === "edit" &&
                        ["openai", "openrouter", "gemini"].includes(v)) ||
                      (["speech", "transcribe"].includes(a) &&
                        v === "openai") ||
                      (a.startsWith("video") && v === "xai"),
                  )
                  .map((a) =>
                    button(
                      a,
                      () => {
                        A(a);
                        Q(false);
                        R("");
                      },
                      action === a,
                    ),
                  )}
              </View>
              {["edit", "transcribe"].includes(action) &&
                field("Workspace file to upload", file, (x) => {
                  F(x);
                  Q(false);
                })}
              {action !== "transcribe" &&
                field(
                  action === "batch"
                    ? "JSON array of prompts"
                    : action.includes("_")
                      ? "Job ID"
                      : "Prompt",
                  prompt,
                  (x) => {
                    T(x);
                    Q(false);
                  },
                  false,
                  "",
                  true,
                )}
              {ready && (
                <Text style={t}>
                  Send to {names[v]}? This may incur charges. Confirm the
                  destination and all content first.
                </Text>
              )}
              <View style={row}>
                {button(
                  ready ? "Confirm and send" : "Review request",
                  request,
                  true,
                )}
                {ready && button("Cancel", () => Q(false))}
              </View>
              {result && (
                <Text selectable style={t}>
                  {result}
                </Text>
              )}
            </View>
          )}
        </>
      )}
      <View style={card}>
        <Text style={heading}>Usage · last {data.usage.length} calls</Text>
        <Text style={t}>
          {sum("input")} input · {sum("output")} output · {sum("hit")} cache
          reads · {sum("write")} writes
        </Text>
        <Text style={t}>
          {known.length
            ? "Estimated $" +
              sum("usd").toFixed(5) +
              " · cache savings $" +
              sum("saving").toFixed(5)
            : "Enter model prices for estimates."}{" "}
          {data.usage.length - known.length} unpriced. Excludes extra service
          fees.
        </Text>
        {data.usage.slice(0, 12).map((u) => (
          <Text selectable key={u.id} style={t}>
            {u.device ? u.device + " · " : ""}
            {u.model} · {u.action} · {u.status} {u.file ?? ""}
            {u.usd != null ? " · $" + u.usd.toFixed(5) : ""}
            {u.advisorTokens ? " · " + u.advisorTokens + " advisor tokens" : ""}
            {u.writeHour ? " · " + u.writeHour + " hourly cache writes" : ""}
            {u.searches ? " · " + u.searches + " searches" : ""}
          </Text>
        ))}
        <View style={row}>{button("Refresh", () => send({ op: "view" }))}</View>
      </View>
      <View style={card}>
        {field(
          "Instructions sent to direct agents at this scope",
          mem ?? data.memory,
          M,
          false,
          "Do not include secrets",
          true,
        )}
        <View style={row}>
          {button("Save instructions", () =>
            send({ op: "memory", text: mem ?? data.memory }),
          )}
        </View>
      </View>
    </>
  );
}
export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "providers",
    title: "Provider keys",
    icon: "KeyRound",
    Component: ({ theme }) => (
      <ScrollView contentContainerStyle={{ padding: 12, gap: 14 }}>
        <ClaudeGuide theme={theme} />
        <Body scope={{}} theme={theme} />
      </ScrollView>
    ),
  });
  client.addSlashCommand({
    name: "constellation",
    argumentHint: "Open panel",
    description: "Open API tools, keys and approvals",
    context: "agent",
    async onSubmit({ agent, workspaceLayout }) {
      workspaceLayout.open({
        panelId: "connections",
        params: { agentId: agent.id },
      });
    },
  });
  client.addScreen({
    id: "keys",
    title: "Constellation",
    Component: ({ theme }: PluginScreenProps) => <Panel theme={theme} />,
  });
  client.addSidebarHeaderItem({
    id: "keys",
    title: "Constellation",
    Component: ({ currentScreen, openScreen }) => (
      <SidebarRow
        icon="Orbit"
        active={currentScreen?.screenId === "keys"}
        onPress={() => openScreen({ screenId: "keys" })}
      />
    ),
  });
  client.addAgentPanel({
    id: "connections",
    title: "Constellation",
    icon: "Orbit",
    locations: ["workspace", "explorer"],
    Component: ({ theme, params, workspaceId }: PluginAgentPanelProps) => (
      <Panel theme={theme} chat={params.agentId} workspace={workspaceId} />
    ),
  });
  return () => {};
}
