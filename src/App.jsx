import React from "react";
import { useDropzone } from "react-dropzone";
import pica from "pica";
import JSZip from "jszip";
import { saveAs } from "file-saver";

const PRESETS = [
  { key: "square", label: "Post Square", ratio: "1:1", w: 1080, h: 1080 },
  { key: "portrait", label: "Post Portrait", ratio: "4:5", w: 1080, h: 1350 },
  {
    key: "landscape",
    label: "Post Landscape",
    ratio: "1.91:1",
    w: 1080,
    h: 566,
  },
  { key: "story", label: "Story", ratio: "9:16", w: 1080, h: 1920 },
  { key: "reels", label: "Reels", ratio: "9:16", w: 1080, h: 1920 },
  { key: "profile", label: "Profile", ratio: "1:1", w: 1080, h: 1080 },
];

const PRESET_MAP = new Map(PRESETS.map((preset) => [preset.key, preset]));

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const bytesToMB = (bytes) => (bytes / (1024 * 1024)).toFixed(2);

function prettyExt(fmt) {
  if (fmt === "image/jpeg") return "jpg";
  if (fmt === "image/png") return "png";
  if (fmt === "image/webp") return "webp";
  return "img";
}

function baseName(filename) {
  return filename.replace(/\.[^.]+$/, "");
}

function safeName(name) {
  return name
    .replace(/[^\w\-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
}

function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

async function renderTransformed({
  img,
  targetW,
  targetH,
  mode,
  bgMode,
  bgColor,
  bgColor2,
  outMime,
  jpegQuality,
}) {
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  const out = document.createElement("canvas");
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext("2d", { alpha: outMime !== "image/jpeg" });

  if (mode === "fit") {
    if (bgMode === "color") {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, targetW, targetH);
    } else if (bgMode === "gradient") {
      const g = ctx.createLinearGradient(0, 0, targetW, targetH);
      g.addColorStop(0, bgColor);
      g.addColorStop(1, bgColor2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, targetW, targetH);
    } else {
      const coverScale = Math.max(targetW / srcW, targetH / srcH);
      const coverW = Math.round(srcW * coverScale);
      const coverH = Math.round(srcH * coverScale);
      const coverX = Math.round((targetW - coverW) / 2);
      const coverY = Math.round((targetH - coverH) / 2);

      ctx.save();
      ctx.filter = "blur(22px)";
      ctx.drawImage(img, coverX, coverY, coverW, coverH);
      ctx.restore();

      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, 0, targetW, targetH);
    }
  } else {
    if (outMime === "image/jpeg") {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, targetW, targetH);
    } else {
      ctx.clearRect(0, 0, targetW, targetH);
    }
  }

  let drawW;
  let drawH;
  let dx;
  let dy;

  if (mode === "stretch") {
    drawW = targetW;
    drawH = targetH;
    dx = 0;
    dy = 0;
  } else {
    const sFit = Math.min(targetW / srcW, targetH / srcH);
    const sFill = Math.max(targetW / srcW, targetH / srcH);
    const s = mode === "fit" ? sFit : sFill;

    drawW = Math.round(srcW * s);
    drawH = Math.round(srcH * s);
    dx = Math.round((targetW - drawW) / 2);
    dy = Math.round((targetH - drawH) / 2);
  }

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  srcCanvas.getContext("2d").drawImage(img, 0, 0);

  const scaled = document.createElement("canvas");
  scaled.width = Math.max(1, drawW);
  scaled.height = Math.max(1, drawH);

  await pica().resize(srcCanvas, scaled, {
    quality: 3,
    unsharpAmount: 80,
    unsharpRadius: 0.6,
    unsharpThreshold: 2,
  });

  ctx.drawImage(scaled, dx, dy, drawW, drawH);

  const blob = await new Promise((resolve) => {
    if (outMime === "image/jpeg") {
      out.toBlob(resolve, outMime, clamp(jpegQuality, 0.6, 1.0));
    } else {
      out.toBlob(resolve, outMime);
    }
  });

  return { canvas: out, blob };
}

const STORAGE_KEY = "ig_resizer_settings_v2";
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function saveSettings(s) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {}
}

function Pill({ active, onClick, children, title, disabled }) {
  return (
    <button
      className={`pill ${active ? "is-active" : ""}`}
      onClick={onClick}
      title={title}
      disabled={disabled}
      aria-pressed={active}
      type="button"
    >
      {children}
    </button>
  );
}

function Panel({ children, className, style }) {
  return (
    <section className={`panel ${className || ""}`.trim()} style={style}>
      {children}
    </section>
  );
}

export default function App() {
  const persisted = React.useMemo(() => loadSettings(), []);
  const [defaultSettings, setDefaultSettings] = React.useState({
    mode: persisted?.defaultSettings?.mode || persisted?.mode || "fit",
    bgMode: persisted?.defaultSettings?.bgMode || persisted?.bgMode || "blur",
    bgColor:
      persisted?.defaultSettings?.bgColor || persisted?.bgColor || "#0b0b12",
    bgColor2:
      persisted?.defaultSettings?.bgColor2 || persisted?.bgColor2 || "#1b5f5a",
    presetKey:
      persisted?.defaultSettings?.presetKey ||
      persisted?.presetKey ||
      PRESETS[1].key,
  });
  const [outMime, setOutMime] = React.useState(
    persisted?.outMime || "image/jpeg",
  );
  const [jpegQuality, setJpegQuality] = React.useState(
    typeof persisted?.jpegQuality === "number" ? persisted.jpegQuality : 1,
  );

  const [items, setItems] = React.useState([]);
  const [selectedId, setSelectedId] = React.useState(null);
  const [results, setResults] = React.useState([]);
  const [isWorking, setIsWorking] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState(null);
  const [isPreviewing, setIsPreviewing] = React.useState(false);
  const previewRun = React.useRef(0);
  const [collapsed, setCollapsed] = React.useState({
    images: false,
    preview: false,
    settings: false,
    export: false,
    downloads: false,
  });

  const onDrop = React.useCallback(
    async (acceptedFiles) => {
      setResults([]);
      const baseSettings = { ...defaultSettings };

      const mapped = await Promise.all(
        acceptedFiles.map(async (file) => {
          const previewSrc = URL.createObjectURL(file);
          const img = await loadImageFromUrl(previewSrc);
          return {
            id: crypto.randomUUID(),
            file,
            previewUrl: previewSrc,
            width: img.naturalWidth,
            height: img.naturalHeight,
            settings: { ...baseSettings },
          };
        }),
      );

      setItems((prev) => {
        const next = [...prev, ...mapped];
        if (!selectedId && next[0]) setSelectedId(next[0].id);
        return next;
      });
    },
    [defaultSettings, selectedId],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "image/*": [] },
    multiple: true,
  });

  React.useEffect(() => {
    return () => {
      items.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl));
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    saveSettings({
      defaultSettings,
      outMime,
      jpegQuality,
    });
  }, [defaultSettings, outMime, jpegQuality]);

  const removeItem = (id) => {
    setItems((prev) => {
      const found = prev.find((x) => x.id === id);
      if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
      const next = prev.filter((x) => x.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id || null);
      return next;
    });
  };

  const clearAll = () => {
    setItems((prev) => {
      prev.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl));
      return [];
    });
    setSelectedId(null);
    setResults((prev) => {
      prev.forEach((r) => r.url && URL.revokeObjectURL(r.url));
      return [];
    });
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
  };

  const selected = items.find((x) => x.id === selectedId) || items[0] || null;
  const activeSettings = selected?.settings || defaultSettings;
  const activePreset = PRESET_MAP.get(activeSettings.presetKey) || PRESETS[0];

  const updateActiveSettings = (patch) => {
    if (selected) {
      setItems((prev) =>
        prev.map((it) =>
          it.id === selected.id
            ? { ...it, settings: { ...it.settings, ...patch } }
            : it,
        ),
      );
    } else {
      setDefaultSettings((prev) => ({ ...prev, ...patch }));
    }
  };

  async function buildLivePreview() {
    if (!selected) {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      return;
    }

    const runId = ++previewRun.current;
    setIsPreviewing(true);

    try {
      const img = await loadImageFromUrl(selected.previewUrl);
      const preset = PRESET_MAP.get(selected.settings.presetKey) || PRESETS[0];

      const { blob } = await renderTransformed({
        img,
        targetW: preset.w,
        targetH: preset.h,
        mode: selected.settings.mode,
        bgMode: selected.settings.bgMode,
        bgColor: selected.settings.bgColor,
        bgColor2: selected.settings.bgColor2,
        outMime: "image/jpeg",
        jpegQuality: 0.88,
      });

      if (runId !== previewRun.current) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
    } finally {
      if (runId === previewRun.current) setIsPreviewing(false);
    }
  }

  React.useEffect(() => {
    buildLivePreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedId,
    selected?.settings?.presetKey,
    selected?.settings?.mode,
    selected?.settings?.bgMode,
    selected?.settings?.bgColor,
    selected?.settings?.bgColor2,
  ]);

  async function doResizeAll() {
    if (!items.length) return;
    setIsWorking(true);

    setResults((prev) => {
      prev.forEach((r) => r.url && URL.revokeObjectURL(r.url));
      return [];
    });

    const next = [];
    try {
      for (const it of items) {
        const img = await loadImageFromUrl(it.previewUrl);
        const preset = PRESET_MAP.get(it.settings.presetKey) || PRESETS[0];

        const { blob } = await renderTransformed({
          img,
          targetW: preset.w,
          targetH: preset.h,
          mode: it.settings.mode,
          bgMode: it.settings.bgMode,
          bgColor: it.settings.bgColor,
          bgColor2: it.settings.bgColor2,
          outMime,
          jpegQuality,
        });

        const ext = prettyExt(outMime);
        const outName = `${safeName(baseName(it.file.name))}_${preset.w}x${preset.h}_${it.settings.mode}.${ext}`;
        const url = URL.createObjectURL(blob);

        next.push({
          id: it.id,
          name: outName,
          url,
          sizeMB: bytesToMB(blob.size),
          blob,
          preset,
          mode: it.settings.mode,
        });
      }
      setResults(next);
    } finally {
      setIsWorking(false);
    }
  }

  async function downloadAllZip() {
    if (!results.length) return;
    const zip = new JSZip();

    results.forEach((r) => {
      zip.file(r.name, r.blob);
    });

    const blob = await zip.generateAsync({ type: "blob" });
    saveAs(blob, "ig_resized.zip");
  }

  const bgDisabled = activeSettings.mode !== "fit";
  const showQuality = outMime === "image/jpeg";
  const toggleSection = (key) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="app">
      <header className="app__header">
        <div className="app__brand">
          <div className="app__title">IG Resizer</div>
          <div className="app__subtitle">
            Resize each image for Instagram sizes. Runs locally.
          </div>
        </div>
        <div className="app__actions">
          <button
            className="btn btn--ghost"
            onClick={clearAll}
            disabled={!items.length}
            type="button"
          >
            Clear all
          </button>
        </div>
      </header>

      <main className="app__grid">
        <Panel style={{ "--delay": "0ms" }}>
          <div className="panel__header">
            <div className="panel__title">
              <h2>Images</h2>
              <span className="panel__meta">{items.length} files</span>
            </div>
            <button
              className="collapse-btn"
              onClick={() => toggleSection("images")}
              type="button"
              aria-expanded={!collapsed.images}
            >
              {collapsed.images ? "Show" : "Hide"}
            </button>
          </div>

          <div
            className={`panel__body ${collapsed.images ? "is-collapsed" : ""}`}
          >
            <div
              {...getRootProps()}
              className={`drop ${isDragActive ? "is-active" : ""}`}
            >
              <input {...getInputProps()} />
              <div className="drop__text">
                <div className="drop__title">
                  Drop images or click to upload
                </div>
                <div className="drop__subtitle">Multiple files supported</div>
              </div>
              <div className="drop__action">Choose files</div>
            </div>

            {items.length > 0 ? (
              <div className="image-list">
                {items.map((it) => {
                  const isSelected = it.id === selectedId;
                  const itemPreset =
                    PRESET_MAP.get(it.settings.presetKey) || PRESETS[0];
                  return (
                    <div
                      key={it.id}
                      className={`image-card ${isSelected ? "is-selected" : ""}`}
                      onClick={() => setSelectedId(it.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedId(it.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="image-thumb">
                        <img src={it.previewUrl} alt={it.file.name} />
                      </div>
                      <div className="image-info">
                        <div className="image-name">{it.file.name}</div>
                        <div className="image-meta">
                          {it.width}x{it.height}px - {bytesToMB(it.file.size)}{" "}
                          MB
                        </div>
                        <div className="image-settings">
                          {itemPreset.label} - {it.settings.mode}
                        </div>
                      </div>
                      <span className="spacer" />
                      <button
                        className="icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeItem(it.id);
                        }}
                        title="Remove"
                        type="button"
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ marginTop: 10 }} className="empty-state">
                Add images to begin.
              </div>
            )}
          </div>
        </Panel>

        <Panel style={{ "--delay": "80ms" }}>
          <div className="panel__header">
            <div className="panel__title">
              <h2>Preview</h2>
              {selected ? (
                <span className="panel__meta">
                  {activePreset.label} - {activePreset.w}x{activePreset.h}
                </span>
              ) : (
                <span className="panel__meta">No image selected</span>
              )}
            </div>
            <button
              className="collapse-btn"
              onClick={() => toggleSection("preview")}
              type="button"
              aria-expanded={!collapsed.preview}
            >
              {collapsed.preview ? "Show" : "Hide"}
            </button>
          </div>

          <div
            className={`panel__body ${collapsed.preview ? "is-collapsed" : ""}`}
          >
            <div className="preview-stage">
              <div
                className={`preview-frame ${previewUrl ? "" : "is-empty"}`}
                style={{
                  "--ratio": selected
                    ? `${activePreset.w} / ${activePreset.h}`
                    : "1 / 1",
                }}
              >
                {selected ? (
                  previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Preview"
                      className="preview-image"
                    />
                  ) : (
                    <div className="empty-state">Building preview...</div>
                  )
                ) : (
                  <div className="empty-state">Select an image to preview.</div>
                )}
              </div>
            </div>

            {selected && (
              <div className="preview-footer">
                <span className="panel__meta">
                  Mode: {activeSettings.mode}
                  {activeSettings.mode === "fit"
                    ? ` - Background: ${activeSettings.bgMode}`
                    : ""}
                </span>
                <span className="panel__meta">
                  {isPreviewing ? "Updating preview..." : ""}
                </span>
              </div>
            )}
          </div>
        </Panel>
      </main>

      <Panel style={{ "--delay": "160ms" }}>
        <div className="panel__header">
          <div className="panel__title">
            <h2>Resize settings</h2>
            <span className="panel__meta">
              {selected ? "Editing selected image" : "Defaults for new uploads"}
            </span>
          </div>
          <button
            className="collapse-btn"
            onClick={() => toggleSection("settings")}
            type="button"
            aria-expanded={!collapsed.settings}
          >
            {collapsed.settings ? "Show" : "Hide"}
          </button>
        </div>

        <div
          className={`panel__body ${collapsed.settings ? "is-collapsed" : ""}`}
        >
          <div className="settings-grid">
            <div className="settings-group">
              <div className="settings-title">Mode</div>
              <div className="pill-row">
                <Pill
                  active={activeSettings.mode === "fit"}
                  onClick={() => updateActiveSettings({ mode: "fit" })}
                  title="Keep the full image"
                >
                  Fit
                </Pill>
                <Pill
                  active={activeSettings.mode === "fill"}
                  onClick={() => updateActiveSettings({ mode: "fill" })}
                  title="Fill the frame and crop"
                >
                  Fill
                </Pill>
                <Pill
                  active={activeSettings.mode === "stretch"}
                  onClick={() => updateActiveSettings({ mode: "stretch" })}
                  title="Stretch to size"
                >
                  Stretch
                </Pill>
              </div>

              <div className="settings-title">Background (fit only)</div>
              <div
                className="pill-row"
                data-disabled={bgDisabled ? "true" : "false"}
              >
                <Pill
                  active={activeSettings.bgMode === "blur"}
                  onClick={() =>
                    !bgDisabled && updateActiveSettings({ bgMode: "blur" })
                  }
                  disabled={bgDisabled}
                >
                  Blur
                </Pill>
                <Pill
                  active={activeSettings.bgMode === "color"}
                  onClick={() =>
                    !bgDisabled && updateActiveSettings({ bgMode: "color" })
                  }
                  disabled={bgDisabled}
                >
                  Color
                </Pill>
                <Pill
                  active={activeSettings.bgMode === "gradient"}
                  onClick={() =>
                    !bgDisabled && updateActiveSettings({ bgMode: "gradient" })
                  }
                  disabled={bgDisabled}
                >
                  Gradient
                </Pill>
              </div>

              {activeSettings.bgMode !== "blur" && (
                <div className="color-row">
                  <label className="color-input">
                    <span>Color A</span>
                    <input
                      type="color"
                      value={activeSettings.bgColor}
                      onChange={(e) =>
                        updateActiveSettings({ bgColor: e.target.value })
                      }
                      disabled={bgDisabled || activeSettings.bgMode === "blur"}
                    />
                  </label>
                  {activeSettings.bgMode === "gradient" && (
                    <label className="color-input">
                      <span>Color B</span>
                      <input
                        type="color"
                        value={activeSettings.bgColor2}
                        onChange={(e) =>
                          updateActiveSettings({ bgColor2: e.target.value })
                        }
                        disabled={
                          bgDisabled || activeSettings.bgMode !== "gradient"
                        }
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            <div className="settings-group">
              <div className="settings-title">Target size</div>
              <div className="preset-grid">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.key}
                    className={`preset-card ${
                      activeSettings.presetKey === preset.key ? "is-active" : ""
                    }`}
                    onClick={() =>
                      updateActiveSettings({ presetKey: preset.key })
                    }
                    type="button"
                  >
                    <div className="preset-name">{preset.label}</div>
                    <div className="preset-meta">
                      {preset.ratio} - {preset.w}x{preset.h}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Panel>

      <Panel style={{ "--delay": "240ms" }}>
        <div className="panel__header">
          <div className="panel__title">
            <h2>Export</h2>
            <span className="panel__meta">
              {results.length ? `${results.length} ready` : "No exports yet"}
            </span>
          </div>
          <button
            className="collapse-btn"
            onClick={() => toggleSection("export")}
            type="button"
            aria-expanded={!collapsed.export}
          >
            {collapsed.export ? "Show" : "Hide"}
          </button>
        </div>

        <div
          className={`panel__body ${collapsed.export ? "is-collapsed" : ""}`}
        >
          <div className="export-grid">
            <div className="export-controls">
              <div style={{ marginBottom: 5 }} className="settings-title">
                Format
              </div>
              <div className="export-row">
                <select
                  value={outMime}
                  onChange={(e) => setOutMime(e.target.value)}
                >
                  <option
                    style={{ backgroundColor: "black" }}
                    value="image/jpeg"
                  >
                    JPG
                  </option>
                  <option
                    style={{ backgroundColor: "black" }}
                    value="image/png"
                  >
                    PNG
                  </option>
                  <option
                    style={{ backgroundColor: "black" }}
                    value="image/webp"
                  >
                    WebP
                  </option>
                </select>

                {showQuality && (
                  <div className="quality-row">
                    <span>JPG quality</span>
                    <input
                      type="range"
                      min="0.6"
                      max="1"
                      step="0.01"
                      value={jpegQuality}
                      onChange={(e) =>
                        setJpegQuality(parseFloat(e.target.value))
                      }
                    />
                    <span className="mono">{jpegQuality.toFixed(2)}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="export-actions">
              <button
                className="btn btn--primary"
                onClick={doResizeAll}
                disabled={!items.length || isWorking}
                type="button"
              >
                {isWorking
                  ? "Processing..."
                  : `Export ${items.length} image(s)`}
              </button>
              <button
                className="btn btn--ghost"
                onClick={downloadAllZip}
                disabled={!results.length}
                type="button"
              >
                Download ZIP
              </button>
            </div>
          </div>
        </div>
      </Panel>

      {results.length > 0 && (
        <Panel className="downloads" style={{ "--delay": "320ms" }}>
          <div className="panel__header">
            <div className="panel__title">
              <h2>Downloads</h2>
              <span className="panel__meta">{results.length} files</span>
            </div>
            <button
              className="collapse-btn"
              onClick={() => toggleSection("downloads")}
              type="button"
              aria-expanded={!collapsed.downloads}
            >
              {collapsed.downloads ? "Show" : "Hide"}
            </button>
          </div>
          <div
            className={`panel__body ${collapsed.downloads ? "is-collapsed" : ""}`}
          >
            <div className="download-list">
              {results.map((r) => (
                <div key={r.name} className="download-item">
                  <div>
                    <div className="download-name">{r.name}</div>
                    <div className="download-meta">
                      {r.preset.label} - {r.mode} - {r.sizeMB} MB
                    </div>
                  </div>
                  <a className="btn btn--ghost" href={r.url} download={r.name}>
                    Download
                  </a>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
