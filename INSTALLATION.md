# Installation Guide

This guide walks through installing, testing, and customizing the YouTube Comment Sentiment Analyzer extension.

## Requirements

*   Google Chrome or Microsoft Edge (Chromium-based) version 95 or later
*   macOS, Windows, or Linux with permission to load unpacked extensions
*   Optional: Node.js or a modern browser if you plan to run `simple_inference.js` for model spot checks

## 1\. Get the Source

```
git clone https://github.com/your-account/youtubeExtension.git
cd youtubeExtension
```

or download the repository as a ZIP and extract it.

## 2\. Verify Model Assets

*   Ensure the folder `models/onnx/` includes `config.json`, `tokenizer_config.json`, `tokenizer.json`, `special_tokens_map.json`, `vocab.txt`, and `model.onnx`.
*   Open `models/model-manifest.json` to confirm the `"onnx"` entry points to those files. If you have a custom model, add or update its manifest entry now.

## 3\. Load the Extension

1.  Open `chrome://extensions/` (or `edge://extensions/`).
2.  Toggle **Developer mode** on in the top-right corner.
3.  Click **Load unpacked**.
4.  Select the root folder of this project (`youtubeExtension/`).
5.  The extension should appear in the list with its icon and name.

## 4\. Run a Quick Sanity Check

1.  Pin the “YouTube Comment Sentiment Analyzer” icon if desired.
2.  Navigate to any YouTube video (e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ).
3.  Scroll through the comments; badges reading _good_, _neutral_, or _bad_ should appear beside each comment.
4.  Click the extension icon and confirm:
    *   The popup reports the active model (TinyBERT ONNX by default).
    *   Analysis is enabled. Toggle it off/on to make sure the indicators respond.

If you do not see badges, check the troubleshooting section below.

## Optional Extras

*   **Standalone inference test** – Open `simple_inference.js` in a browser console or Deno environment to run a one-off classification using the same ONNX assets.

## Updating / Adding Models

1.  Place new ONNX export files in `models/<your-model-id>/`.
2.  Update `models/model-manifest.json`:
    *   Give the model a unique `id` and `label`.
    *   Point each `files.*` path at your folder.
    *   Set `"disabled": false` (or remove the field) to expose it in the UI.
3.  Reload the extension from `chrome://extensions/`.
4.  Open the extension options page (Details → Extension options) or the popup dropdown to select your model.