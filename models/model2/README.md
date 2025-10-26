# Model 2 Placeholder

This directory is ready for a second ONNX model. Add the same set of files used by the default model:

- `config.json`
- `tokenizer_config.json`
- `tokenizer.json`
- `special_tokens_map.json`
- `vocab.txt`
- `model.onnx`

Update the `model2` entry in `models/model-manifest.json`, then flip `"disabled"` to `false` so the popup and options dropdowns include it.
