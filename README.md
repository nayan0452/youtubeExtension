# YouTube Comment Sentiment Analyzer

A Chrome extension that augments YouTube with live sentiment insights. As you browse video comments, the extension scores each comment as good, neutral, or bad and overlays color-coded indicators in-line—no server calls required when you use the bundled on-device models.

## Highlights

*   **On-device inference** – TinyBERT ONNX model that runs through `onnxruntime-web`, keeping all comment text local.
*   **Model switcher** – Choose between the ONNX model, a keyword heuristic fallback, or bring your own model through the manifest.
*   **YouTube aware** – Content scripts watch for dynamically loaded comment batches and annotate them in real time.
*   **Customizable UI** – Toggle icons/labels, tweak confidence thresholds, and move indicators via the options page.
*   **Extensible** – Plug in additional ONNX exports or wire up an external API without rewriting the extension.

## Quick Start (Chrome/Edge)

1.  Clone or download this repository.
2.  Open Chrome and navigate to `chrome://extensions/` (or `edge://extensions/`).
3.  Enable **Developer mode** in the top-right corner.
4.  Click **Load unpacked** and select the root folder of this project.
5.  Open a YouTube video; sentiment badges should start appearing beside comments.

## Daily Usage

*   **Popup** – Click the toolbar icon to see the active model, toggle analysis, and view quick stats.
*   **Options page** – `chrome://extensions/` → Details → Extension options. Pick the model backend, adjust UI preferences, and set the minimum confidence before an indicator appears.
*   **Model selection** – The model dropdown lists every enabled entry in `models/model-manifest.json` plus the heuristic and API placeholders.

## How Sentiment Is Calculated

1.  `content.js` observes the comment thread for new nodes.
2.  Text is routed to `ai-model-integration.js`, which selects the requested backend.
3.  For ONNX models, the manager loads tokenizer assets, encodes the text, and runs the exported transformer through `onnxruntime-web`.
4.  Scores are converted to probabilities and mapped to `bad`, `neutral`, or `good`.
5.  UI helpers in `content.js` inject badges/copy with the sentiment label, color, and confidence.

If anything fails to load (for example, a missing model file), the manager falls back to the keyword heuristic so the extension keeps working.

## Managing Models

### Default TinyBERT

The shipped model lives in `models/onnx/` with the standard Hugging Face export files (`config.json`, `tokenizer_config.json`, `tokenizer.json`, `special_tokens_map.json`, `vocab.txt`, `model.onnx`). Runtime assets for WebAssembly live in `libs/`.

### Adding Your Own ONNX Model

1.  Create a new subfolder under `models/` (for example `models/hindi/`) and copy in the Hugging Face ONNX export files.
2.  Open `models/model-manifest.json` and either edit an existing placeholder (`model1`, `model2`, `model3`) or add a new entry:
    *   Set a unique `id`, human-readable `label`, and optional `description`.
    *   Update each path under `files` to point at your folder.
    *   Remove or set `"disabled": false` to expose it in the UI.
3.  Reload the extension on `chrome://extensions/` and refresh YouTube. Your model now appears in the popup/options dropdown.

### Keyword / API Backends

*   **Keyword** – A lightweight heuristic for quick testing; enabled under the “Keyword fallback” choice.
*   **API stub** – Replace the placeholder fetch logic in `ai-model-integration.js` with your endpoint to move inference off-device.

## Project Layout

```
├── manifest.json              # Extension metadata and permissions
├── content.js                 # Injected script that decorates YouTube comments
├── ai-model-integration.js    # Model loader, tokenizer, ONNX runtime wiring, fallbacks
├── background.js              # Service worker handling options/storage
├── popup.html / popup.js      # Toolbar popup UI
├── options.html / options.js  # Settings page for model & UI preferences
├── styles.css                 # Sentiment badge theming
├── models/                    # Model manifest plus ONNX assets
├── libs/                      # onnxruntime-web binaries (wasm/worker)
├── simple_inference.js        # Standalone script for testing models outside the extension
└── INSTALLATION.md            # Detailed installation and troubleshooting guide
```

## Development Tips

*   **Testing locally** – Use `simple_inference.js` in a modern browser to sanity-check ONNX exports before dropping them into the extension.
*   **Debugging** – Open DevTools on YouTube, check the content script console for tokenizer/runtime logs, and confirm network requests are limited to YouTube and wasm assets.
*   **Hot reload** – After editing files, click **Reload** on `chrome://extensions/` and refresh your YouTube tab; background/content scripts will pick up the changes immediately.

## Troubleshooting

*   Missing indicators? Ensure analysis is enabled in the popup, the active model is not disabled, and no errors appear in the content script console.
*   ONNX failures? Confirm every path in `models/model-manifest.json` resolves to an actual file and that the tokenizer files share the same vocabulary as the model.
*   Performance issues? Switch to the keyword fallback or reduce analysis frequency in options while inspecting large threads.