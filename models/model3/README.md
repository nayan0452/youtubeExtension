# Model 3 Placeholder

Use this folder for a third custom ONNX model. Populate it with:

- `config.json`
- `tokenizer_config.json`
- `tokenizer.json`
- `special_tokens_map.json`
- `vocab.txt`
- `model.onnx`

After the files are in place, edit `models/model-manifest.json` to point to them and set `"disabled": false` on the `model3` entry so it appears in the extension UI.
