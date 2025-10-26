# Model 1 Placeholder

Drop your custom ONNX model assets in this folder and update `models/model-manifest.json` when everything is in place.

Expected files:

- `config.json`
- `tokenizer_config.json`
- `tokenizer.json`
- `special_tokens_map.json`
- `vocab.txt`
- `model.onnx`

Once the files exist, set `"disabled": false` for `model1` inside `models/model-manifest.json` so the UI can select it.
