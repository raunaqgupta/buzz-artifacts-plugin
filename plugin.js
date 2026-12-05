// Artifacts: one gallery of everything a chat has produced.
// A header button in every chat opens a side tab listing the chat's images,
// videos, files, documents (markdown files, `details` write-ups, markdown
// blocks), diagrams (mermaid, buzz-chart) and long code blocks.

export const inject = ["react", "panels", "relay", "conversation", "navigation"];

const FILTERS = [
  { id: "all", label: "All" },
  { id: "media", label: "Media" },
  { id: "docs", label: "Docs" },
  { id: "diagrams", label: "Diagrams" },
  { id: "code", label: "Code" },
  { id: "files", label: "Files" },
];

const CODE_MIN_LINES = 12;
const TEXT_FILE = /\.(md|markdown|mdx|txt|csv|json|ya?ml|log)$/i;
const MARKDOWN_FILE = /\.(md|markdown|mdx)$/i;

/** Every artifact in one message, newest last within it. */
function artifactsOf(row) {
  const out = [];
  const at = row.createdAtMs ?? row.createdAt * 1000;
  const base = { messageId: row.id, threadRootId: row.threadRootId, authorId: row.authorId, at };
  (row.attachments || []).forEach((a, i) => {
    if (a.voiceNote || a.kind === "audio") return;
    const key = `${row.id}:a${i}`;
    const name = a.name || fileNameOf(a.url);
    if (a.kind === "image" || a.kind === "video") {
      out.push({ ...base, key, group: "media", type: a.kind, name, attachment: a });
    } else if (TEXT_FILE.test(name) || (a.mime && a.mime.startsWith("text/"))) {
      out.push({ ...base, key, group: "docs", type: "textfile", name, attachment: a,
        markdown: MARKDOWN_FILE.test(name) || a.mime === "text/markdown" });
    } else {
      out.push({ ...base, key, group: "files", type: "file", name, attachment: a });
    }
  });
  const text = row.sourceContent || row.content || "";
  if (row.audience === "details" && text.trim()) {
    out.push({ ...base, key: `${row.id}:details`, group: "docs", type: "details",
      name: titleOf(text), content: text });
  }
  const fence = /(^|\n)(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n\2[ \t]*(?=\n|$)/g;
  let m;
  let n = 0;
  while ((m = fence.exec(text))) {
    const lang = (m[3] || "").trim().split(/\s+/)[0].toLowerCase();
    const body = m[4];
    const key = `${row.id}:c${n++}`;
    if (lang === "mermaid") {
      out.push({ ...base, key, group: "diagrams", type: "mermaid", name: diagramTitle(body), lang, content: body });
    } else if (lang === "buzz-chart") {
      out.push({ ...base, key, group: "diagrams", type: "chart", name: chartTitle(body), lang, content: body });
    } else if (lang === "md" || lang === "markdown") {
      out.push({ ...base, key, group: "docs", type: "mdblock", name: titleOf(body), lang, content: body });
    } else if (body.split("\n").length >= CODE_MIN_LINES) {
      out.push({ ...base, key, group: "code", type: "code", name: `${lang || "Code"} · ${body.split("\n").length} lines`, lang, content: body });
    }
  }
  return out;
}

function fileNameOf(url) {
  try {
    const last = new URL(url).pathname.split("/").pop();
    return decodeURIComponent(last || "") || "File";
  } catch {
    return "File";
  }
}
function titleOf(text) {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean) || "Document";
  const clean = line.replace(/^#+\s*/, "").replace(/[*_`]/g, "");
  return clean.length > 80 ? `${clean.slice(0, 77)}…` : clean;
}
function diagramTitle(body) {
  const first = body.split("\n").map((l) => l.trim()).find(Boolean) || "";
  const t = body.match(/^\s*title[:\s]+(.+)$/m);
  return t ? t[1].trim() : `Mermaid ${first.split(/\s/)[0] || "diagram"}`;
}
function chartTitle(body) {
  try {
    const spec = JSON.parse(body);
    const t = spec.title || spec.option?.title?.text;
    if (typeof t === "string" && t) return t;
  } catch {}
  return "Chart";
}
function when(ms) {
  const d = new Date(ms);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" }) +
        " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// Tabler's layout-grid, the set Buzz's own icons come from.
const ICON_PATHS = [
  "M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
  "M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
  "M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
  "M14 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
];

export function apply(ctx) {
  const React = ctx.react;
  const h = React.createElement;
  const conv = ctx.conversation;

  function GridIcon({ size = 16 }) {
    const rem = `${size / 16}rem`;
    return h("svg", { width: rem, height: rem, viewBox: "0 0 24 24", fill: "none",
      stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round",
      "aria-hidden": "true", focusable: "false" },
      ICON_PATHS.map((d) => h("path", { key: d, d })));
  }

  function useRelay() {
    return React.useSyncExternalStore(ctx.relay.subscribe, ctx.relay.snapshot);
  }

  function useWindow(session, channelId) {
    const channels = session.channels;
    const subscribe = React.useCallback(
      (listener) => channels.subscribeWindow(channelId, listener),
      [channels, channelId],
    );
    const read = React.useCallback(() => channels.window(channelId), [channels, channelId]);
    React.useEffect(() => {
      try { channels.ensure(channelId); } catch {}
    }, [channels, channelId]);
    return React.useSyncExternalStore(subscribe, read);
  }

  // The host's toolbar IconButton markup (size "toolbar"), so the button gets
  // the same box, padding, colors and states as Terminal and the actions menu.
  function Launcher({ context, pressed, toggle }) {
    return h("button", {
      type: "button",
      "data-buzz-ui": "",
      className: "buzz-button",
      "data-variant": "ghost",
      "data-size": "sm",
      "data-icon-variant": "ghost",
      "data-icon-size": "toolbar",
      "data-icon-shape": "control",
      "aria-label": "Artifacts",
      title: "Artifacts",
      "aria-expanded": pressed,
      onClick: (e) => { e.currentTarget.focus(); toggle(context.channelId); },
    }, h("span", { className: "buzz-button-label" }, h(GridIcon, { size: 16 })));
  }

  function Chip({ active, label, count, onClick }) {
    return h("button", {
      type: "button", onClick, "aria-pressed": active,
      style: {
        border: "1px solid var(--border-standard)", borderRadius: 999, padding: "2px 10px",
        fontSize: 12, cursor: "pointer", whiteSpace: "nowrap",
        color: active ? "var(--text-control-selected)" : "var(--text-secondary)",
        background: active ? "var(--surface-control-selected)" : "transparent",
      },
    }, count != null ? `${label} ${count}` : label);
  }

  function TypeBadge({ item }) {
    const label = { image: "IMG", video: "VID", textfile: item.markdown ? "MD" : "TXT", file: (item.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase(),
      details: "DOC", mdblock: "MD", mermaid: "MMD", chart: "CHART", code: (item.lang || "CODE").slice(0, 5).toUpperCase() }[item.type] || "•";
    return h("span", {
      style: { flex: "0 0 auto", minWidth: 44, textAlign: "center", fontSize: 10, fontWeight: 600, letterSpacing: "0.04em",
        padding: "4px 4px", borderRadius: 4, color: "var(--text-secondary)", background: "var(--surface-inset)" },
    }, label);
  }

  function Thumb({ item, session, channelId, onOpen }) {
    const a = item.attachment;
    const src = session.media(a.previewUrl || a.url, "small", channelId) || session.media(a.url, undefined, channelId);
    return h("button", {
      type: "button", onClick: onOpen, title: item.name,
      style: { position: "relative", padding: 0, border: "1px solid var(--border-image)", borderRadius: 6, overflow: "hidden",
        aspectRatio: "1 / 1", background: "var(--bg-media-canvas)", cursor: "zoom-in" },
    },
      src && (a.kind === "image" || a.previewUrl)
        ? h("img", { src, alt: item.name, loading: "lazy", style: { width: "100%", height: "100%", objectFit: "cover", display: "block" } })
        : h("span", { style: { fontSize: 11, color: "var(--text-on-media)" } }, "▶ Video"),
      a.kind === "video" && h("span", { style: { position: "absolute", right: 4, bottom: 4, fontSize: 10, padding: "1px 4px",
        borderRadius: 3, color: "var(--text-on-media)", background: "var(--bg-media-glass)" } }, "▶"),
    );
  }

  function Row({ item, onOpen }) {
    return h("button", {
      type: "button", onClick: onOpen,
      style: { display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", padding: "6px 8px",
        border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", color: "var(--text-primary)" },
      onMouseEnter: (e) => (e.currentTarget.style.background = "var(--affordance-subtle-hover)"),
      onMouseLeave: (e) => (e.currentTarget.style.background = "transparent"),
    },
      h(TypeBadge, { item }),
      h("span", { style: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 } }, item.name),
      h("span", { style: { flex: "0 0 auto", fontSize: 11, color: "var(--text-tertiary)" } }, when(item.at)),
    );
  }

  function TextFile({ item, session, channelId }) {
    const [state, setState] = React.useState({ status: "loading" });
    React.useEffect(() => {
      const ac = new AbortController();
      const src = session.media(item.attachment.url, undefined, channelId);
      if (!src) { setState({ status: "error" }); return; }
      fetch(src, { signal: ac.signal })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
        .then((text) => setState({ status: "ready", text }))
        .catch(() => !ac.signal.aborted && setState({ status: "error" }));
      return () => ac.abort();
    }, [item.key]);
    if (state.status === "loading") return h("p", { style: { color: "var(--text-secondary)" } }, "Loading…");
    if (state.status === "error")
      return h("p", { style: { color: "var(--text-secondary)" } }, "Couldn't load this file here. Use Open file or Show in chat.");
    if (item.markdown) return h(conv.ui.Markdown, { content: state.text, session, scale: "document" });
    return h("pre", { style: { whiteSpace: "pre-wrap", fontSize: 12, margin: 0 } }, state.text);
  }

  function Detail({ item, session, channelId, onBack, onJump }) {
    let body;
    if (item.type === "textfile") body = h(TextFile, { item, session, channelId });
    else if (item.type === "details" || item.type === "mdblock")
      body = h(conv.ui.Markdown, { content: item.content, session, scale: "document" });
    else if (item.type === "mermaid" || item.type === "chart" || item.type === "code")
      body = h(conv.ui.Markdown, { content: "```" + (item.lang || "") + "\n" + item.content + "\n```", session });
    else if (item.type === "file") {
      const src = session.media(item.attachment.url, undefined, channelId);
      body = h("div", { style: { display: "grid", gap: 8 } },
        h("p", null, item.name),
        item.attachment.mime && h("p", { style: { color: "var(--text-secondary)", fontSize: 12 } }, item.attachment.mime),
        src && h("a", { href: src, target: "_blank", rel: "noreferrer", download: item.name }, "Open file"));
    }
    const fileSrc = item.attachment && item.type === "textfile" && session.media(item.attachment.url, undefined, channelId);
    return h("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 } },
      h("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "8px var(--space-panel-inset, 12px)",
        borderBottom: "1px solid var(--border-standard)" } },
        h("button", { type: "button", onClick: onBack, "aria-label": "Back to all artifacts",
          style: { border: "none", background: "transparent", cursor: "pointer", color: "var(--text-secondary)", fontSize: 13, padding: "2px 4px" } }, "← All"),
        h("span", { style: { flex: 1, minWidth: 0, fontWeight: 600, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, item.name),
        fileSrc && h("a", { href: fileSrc, target: "_blank", rel: "noreferrer", style: { fontSize: 12 } }, "Open file"),
        h("button", { type: "button", onClick: onJump,
          style: { border: "none", background: "transparent", cursor: "pointer", color: "var(--text-link)", fontSize: 12 } }, "Show in chat")),
      h("div", { style: { flex: 1, minHeight: 0, overflow: "auto", padding: "var(--space-panel-inset, 12px)" } }, body));
  }

  function Gallery({ state, channelId, panelContext, close }) {
    const session = state.session;
    const win = useWindow(session, channelId);
    const [filter, setFilter] = React.useState("all");
    const [selected, setSelected] = React.useState(null);
    const [viewing, setViewing] = React.useState(null);

    const items = React.useMemo(() => {
      const all = [];
      for (const row of win.rows) {
        if (row.channelId && row.channelId !== channelId) continue;
        for (const a of artifactsOf(row)) all.push(a);
      }
      return all.sort((a, b) => b.at - a.at);
    }, [win.rows, channelId]);

    const counts = React.useMemo(() => {
      const c = { all: items.length };
      for (const i of items) c[i.group] = (c[i.group] || 0) + 1;
      return c;
    }, [items]);

    const shown = filter === "all" ? items : items.filter((i) => i.group === filter);
    const media = shown.filter((i) => i.group === "media");
    const rest = shown.filter((i) => i.group !== "media");

    const jump = (item) => {
      ctx.navigation.open({
        version: 1, kind: "conversation",
        scope: { viewer: state.viewer || "", communityOrigin: state.origin || "" },
        channelId, messageId: item.messageId,
        ...(item.threadRootId ? { threadRootId: item.threadRootId } : {}),
      });
    };
    const openItem = (item) => {
      if (item.group === "media") {
        if (panelContext?.openMedia && panelContext.openMedia(item.messageId, item.attachment)) return;
        setViewing(item);
        return;
      }
      setSelected(item);
    };

    if (selected) {
      return h(Detail, { item: selected, session, channelId, onBack: () => setSelected(null), onJump: () => jump(selected) });
    }

    const older = () => { try { session.channels.loadOlder(channelId, 50, true); } catch {} };

    return h("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 } },
      h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", padding: "8px var(--space-panel-inset, 12px)",
        borderBottom: "1px solid var(--border-standard)" } },
        FILTERS.filter((f) => f.id === "all" || counts[f.id]).map((f) =>
          h(Chip, { key: f.id, label: f.label, count: counts[f.id] || 0, active: filter === f.id, onClick: () => setFilter(f.id) }))),
      h("div", { style: { flex: 1, minHeight: 0, overflow: "auto", padding: "var(--space-panel-inset, 12px)", display: "grid", gap: 12, alignContent: "start" } },
        !items.length && h("p", { style: { color: "var(--text-secondary)", fontSize: 13 } },
          win.status === "loading" ? "Reading this chat…" : "No images, files, documents or diagrams in the loaded messages yet."),
        media.length > 0 && h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 6 } },
          media.map((item) => h(Thumb, { key: item.key, item, session, channelId, onOpen: () => openItem(item) }))),
        rest.length > 0 && h("div", { style: { display: "grid", gap: 2 } },
          rest.map((item) => h(Row, { key: item.key, item, onOpen: () => openItem(item) }))),
        win.hasMore && h("div", { style: { paddingTop: 4 } },
          h("button", { type: "button", onClick: older, disabled: win.loadingOlder,
            style: { border: "1px solid var(--border-standard)", borderRadius: 6, padding: "4px 10px", fontSize: 12,
              background: "transparent", color: "var(--text-secondary)", cursor: win.loadingOlder ? "default" : "pointer" } },
            win.loadingOlder ? "Loading older messages…" : "Look in older messages")),
      ),
      viewing && h(conv.ui.ImageViewer, { src: viewing.attachment.url, name: viewing.name, onClose: () => setViewing(null) }),
    );
  }

  function Panel({ channelContext, context, close }) {
    const state = useRelay();
    const channelId = channelContext?.channelId || context?.channelId;
    const ready = !!channelId && state.status === "ready" && state.session &&
      (!channelContext || state.scope === channelContext.scope);
    if (ctx.panels.useTabTitle) ctx.panels.useTabTitle("Artifacts");
    if (!ready)
      return h("p", { role: "status", style: { padding: "var(--space-panel-inset, 12px)", color: "var(--text-secondary)" } },
        "Artifacts are unavailable while the connection recovers.");
    return h(Gallery, { key: `${state.scope}:${state.generation}:${channelId}`, state, channelId, panelContext: context, close });
  }

  ctx.panels.register({
    id: "artifacts",
    title: "Artifacts",
    matches: () => false,
    channelLauncher: Launcher,
    channelPlacement: "tab",
    tabIcon: () => h(GridIcon, { size: 14 }),
    channelMenu: { label: "View artifacts", eligible: () => true },
    component: Panel,
  });
}
