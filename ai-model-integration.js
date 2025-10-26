// AI Model Integration Module with ONNX Runtime support

const SENTIMENT_LABEL_MAP = {
  LABEL_0: 'bad',
  LABEL_1: 'neutral',
  LABEL_2: 'good'
};

class BertWordPieceTokenizer {
  constructor(vocabList, options = {}) {
    this.vocabList = vocabList;
    this.vocab = new Map();
    this.padToken = options.padToken || '[PAD]';
    this.unkToken = options.unkToken || '[UNK]';
    this.clsToken = options.clsToken || '[CLS]';
    this.sepToken = options.sepToken || '[SEP]';
    this.maskToken = options.maskToken || '[MASK]';
    this.doLowerCase = options.doLowerCase !== false;
    this.maxCharsPerWord = options.maxCharsPerWord || 100;

    for (let i = 0; i < vocabList.length; i++) {
      this.vocab.set(vocabList[i], i);
    }

    this.padTokenId = this.vocab.get(this.padToken) ?? 0;
    this.unkTokenId = this.vocab.get(this.unkToken) ?? 100;
  }

  tokenize(text) {
    const cleaned = this.cleanText(text);
    const tokens = [];
    const origTokens = this.whitespaceTokenize(cleaned);

    for (const token of origTokens) {
      const processed = this.doLowerCase ? this.stripAccents(token.toLowerCase()) : token;
      const splitTokens = this.splitOnPunctuation(processed);
      for (const piece of splitTokens) {
        if (piece) {
          tokens.push(...this.wordpieceTokenize(piece));
        }
      }
    }

    return tokens;
  }

  encode(text, maxLength = 128) {
    const wordpieceTokens = this.tokenize(text);
    const spaceForContent = Math.max(maxLength - 2, 0);
    const truncatedTokens = wordpieceTokens.slice(0, spaceForContent);

    const tokens = [this.clsToken, ...truncatedTokens, this.sepToken];
    const inputIds = new Array(maxLength).fill(this.padTokenId);
    const attentionMask = new Array(maxLength).fill(0);
    const tokenTypeIds = new Array(maxLength).fill(0);

    for (let i = 0; i < tokens.length && i < maxLength; i++) {
      inputIds[i] = this.vocab.get(tokens[i]) ?? this.unkTokenId;
      attentionMask[i] = 1;
    }

    return {
      inputIds,
      attentionMask,
      tokenTypeIds
    };
  }

  cleanText(text) {
    const chars = [];
    for (const char of text) {
      const code = char.charCodeAt(0);
      if (code === 0 || code === 0xfffd || this.isControl(char)) {
        continue;
      }
      if (this.isWhitespace(char)) {
        chars.push(' ');
      } else {
        chars.push(char);
      }
    }
    return chars.join('');
  }

  stripAccents(token) {
    return token.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  whitespaceTokenize(text) {
    return text.trim().split(/\s+/).filter(Boolean);
  }

  wordpieceTokenize(token) {
    if (token.length > this.maxCharsPerWord) {
      return [this.unkToken];
    }

    const subTokens = [];
    let start = 0;
    let isBad = false;

    while (start < token.length) {
      let end = token.length;
      let currentSubStr = null;

      while (start < end) {
        let substr = token.slice(start, end);
        if (start > 0) {
          substr = `##${substr}`;
        }
        if (this.vocab.has(substr)) {
          currentSubStr = substr;
          break;
        }
        end -= 1;
      }

      if (!currentSubStr) {
        isBad = true;
        break;
      }

      subTokens.push(currentSubStr);
      start = end;
    }

    if (isBad) {
      return [this.unkToken];
    }

    return subTokens;
  }

  splitOnPunctuation(token) {
    const chars = Array.from(token);
    const pieces = [];
    let current = '';

    for (const char of chars) {
      if (this.isPunctuation(char)) {
        if (current) {
          pieces.push(current);
          current = '';
        }
        pieces.push(char);
      } else {
        current += char;
      }
    }

    if (current) {
      pieces.push(current);
    }

    return pieces;
  }

  isControl(char) {
    const code = char.charCodeAt(0);
    return (code > 0 && code < 32) || (code >= 127 && code <= 159);
  }

  isWhitespace(char) {
    return /\s/.test(char);
  }

  isPunctuation(char) {
    const code = char.charCodeAt(0);
    if ((code >= 33 && code <= 47) || (code >= 58 && code <= 64) || (code >= 91 && code <= 96) || (code >= 123 && code <= 126)) {
      return true;
    }
    return /[\p{Punctuation}]/u.test(char);
  }
}

class AIModelManager {
  constructor() {
    this.currentModel = null;
    this.modelType = 'onnx';
    this.isLoading = false;
    this.session = null;
    this.tokenizer = null;
    this.id2label = null;
    this.maxSequenceLength = 128;
    this.inferenceQueue = Promise.resolve();
    this.modelManifestPromise = null;
    this.availableModels = new Map();
    const defaultSpec = this.normalizeSpec(this.defaultModelSpec());
    if (defaultSpec) {
      this.availableModels.set(defaultSpec.id, defaultSpec);
    }
    this.modelLabel = 'Local ONNX model';
    this.activeModelId = null;
    this.requestedModelId = 'onnx';
    this.modelSpec = null;
  }

  async initialize(modelType = 'onnx') {
    if (modelType !== this.activeModelId) {
      this.resetCachedModel();
    }
    this.requestedModelId = modelType;
    this.modelType = modelType;

    switch (modelType) {
      case 'api':
        return await this.initializeAPIModel();
      case 'tensorflow':
        return await this.initializeTensorFlowModel();
      case 'simple':
        return this.initializeSimpleModel();
      default:
        return await this.initializeONNXModel();
    }
  }

  initializeSimpleModel() {
    this.modelType = 'simple';
    this.activeModelId = 'simple';
    this.modelLabel = 'Keyword fallback';
    this.currentModel = {
      predict: (text) => this.simpleSentimentAnalysis(text)
    };
    return Promise.resolve(true);
  }

  async initializeTensorFlowModel() {
    console.warn('TensorFlow model initialization is not implemented.');
    this.modelLabel = 'TensorFlow model';
    return false;
  }

  async initializeONNXModel() {
    if (this.session && this.tokenizer && this.currentModel) {
      return true;
    }

    if (typeof ort === 'undefined') {
      console.error('onnxruntime-web is not available in the current context.');
      return false;
    }

    try {
      const spec = await this.getModelSpec(this.requestedModelId || this.modelType || 'onnx');
      console.info(`[AIModelManager] Initializing model "${spec.id}" from ${spec.files.model}`);
      this.modelSpec = spec;
      this.modelLabel = spec.label || spec.id || 'Local ONNX model';
      if (!this.tokenizer) {
        const [tokenizerConfig, vocabText] = await Promise.all([
          this.fetchJSON(spec.files.tokenizerConfig),
          this.fetchText(spec.files.vocab)
        ]);

        const vocabList = vocabText.split('\n').map((line) => line.trim()).filter(Boolean);
        this.tokenizer = new BertWordPieceTokenizer(vocabList, {
          doLowerCase: tokenizerConfig.do_lower_case !== false,
          unkToken: tokenizerConfig.unk_token,
          padToken: tokenizerConfig.pad_token,
          clsToken: tokenizerConfig.cls_token,
          sepToken: tokenizerConfig.sep_token,
          maskToken: tokenizerConfig.mask_token
        });
      }

      if (!this.id2label) {
        const config = await this.fetchJSON(spec.files.config);
        this.id2label = config.id2label || { 0: 'LABEL_0', 1: 'LABEL_1', 2: 'LABEL_2' };
        const specMax = spec.maxSequenceLength || config.max_position_embeddings;
        this.maxSequenceLength = Math.min(256, specMax || config.max_position_embeddings || 256);
      }

      if (!this.session) {
        const basePath = chrome.runtime.getURL('libs/');
        const wasmBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
        if (ort?.env?.wasm) {
          ort.env.wasm.wasmPaths = wasmBase;
          ort.env.wasm.proxy = false;
          if (typeof crossOriginIsolated !== 'undefined' && !crossOriginIsolated) {
            ort.env.wasm.numThreads = 1;
          }
        }

        const modelUrl = chrome.runtime.getURL(spec.files.model);
        const sessionOptions = {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
          ...spec.sessionOptions
        };
        this.session = await ort.InferenceSession.create(modelUrl, sessionOptions);
        this.inferenceQueue = Promise.resolve();
      }

      this.currentModel = {
        predict: async (text) => this.runOnnxPrediction(text)
      };
      this.modelType = spec.id || 'onnx';
      this.activeModelId = this.modelType;

      return true;
    } catch (error) {
      console.error(`Failed to initialize ONNX model "${this.requestedModelId || this.modelType}":`, error);
      return false;
    }
  }

  async initializeAPIModel() {
    this.modelType = 'api';
    this.activeModelId = 'api';
    this.modelLabel = 'External API model';
    this.currentModel = {
      predict: async (text) => {
        try {
          const response = await fetch('https://your-api-endpoint.com/analyze', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer YOUR_API_KEY'
            },
            body: JSON.stringify({ text })
          });

          if (!response.ok) {
            throw new Error('API request failed');
          }

          const result = await response.json();
          return result.sentiment;
        } catch (error) {
          console.error('API prediction failed, using fallback:', error);
          return this.simpleSentimentAnalysis(text);
        }
      }
    };
    return true;
  }

  async predict(text) {
    if (!this.currentModel) {
      await this.initialize(this.modelType);
    }

    if (!this.currentModel) {
      return this.simpleSentimentAnalysis(text);
    }

    return this.currentModel.predict(text);
  }

  async runOnnxPrediction(text) {
    const runTask = async () => {
      if (!this.session || !this.tokenizer) {
        await this.initializeONNXModel();
      }

      if (!this.session || !this.tokenizer) {
        throw new Error('ONNX model unavailable');
      }

      const maxLen = Math.min(128, this.maxSequenceLength || 128);
      const encoded = this.tokenizer.encode(text, maxLen);

      const inputIds = this.toBigInt64(encoded.inputIds);
      const attentionMask = this.toBigInt64(encoded.attentionMask);
      const tokenTypeIds = this.toBigInt64(encoded.tokenTypeIds);

      const feeds = {};
      const inputNames = this.session.inputNames || ['input_ids', 'attention_mask', 'token_type_ids'];

      for (const name of inputNames) {
        switch (name) {
          case 'input_ids':
            feeds[name] = new ort.Tensor('int64', inputIds, [1, inputIds.length]);
            break;
          case 'attention_mask':
            feeds[name] = new ort.Tensor('int64', attentionMask, [1, attentionMask.length]);
            break;
          case 'token_type_ids':
            feeds[name] = new ort.Tensor('int64', tokenTypeIds, [1, tokenTypeIds.length]);
            break;
          default: {
            if (!feeds[name]) {
              feeds[name] = new ort.Tensor('int64', inputIds, [1, inputIds.length]);
            }
          }
        }
      }

      const output = await this.session.run(feeds);
      const outputName = this.session.outputNames ? this.session.outputNames[0] : Object.keys(output)[0];
      const logits = Array.from(output[outputName].data);

      return this.scoresToSentiment(logits);
    };

    const runPromise = this.inferenceQueue.then(runTask, runTask);
    this.inferenceQueue = runPromise.then(
      () => undefined,
      () => undefined
    );
    return runPromise;
  }

  toBigInt64(values) {
    const arr = new BigInt64Array(values.length);
    for (let i = 0; i < values.length; i++) {
      arr[i] = BigInt(values[i]);
    }
    return arr;
  }

  scoresToSentiment(scores) {
    if (!scores || !scores.length) {
      return {
        sentiment: 'neutral',
        confidence: null
      };
    }

    const probabilities = this.softmax(scores);
    const maxIndex = probabilities.indexOf(Math.max(...probabilities));
    const labelKey = this.id2label?.[maxIndex] ?? `LABEL_${maxIndex}`;
    return {
      sentiment: SENTIMENT_LABEL_MAP[labelKey] ?? 'neutral',
      confidence: probabilities[maxIndex] ?? null
    };
  }

  softmax(values) {
    if (!values || !values.length) {
      return [];
    }
    const max = Math.max(...values);
    const expValues = values.map((value) => Math.exp(value - max));
    const sum = expValues.reduce((acc, value) => acc + value, 0);
    return expValues.map((value) => (sum === 0 ? 0 : value / sum));
  }

  resetCachedModel() {
    if (this.session && typeof this.session.release === 'function') {
      try {
        this.session.release();
      } catch (releaseError) {
        console.warn('Failed to release previous ONNX session:', releaseError);
      }
    }
    this.session = null;
    this.tokenizer = null;
    this.id2label = null;
    this.currentModel = null;
    this.modelSpec = null;
    this.inferenceQueue = Promise.resolve();
  }

  defaultModelSpec() {
    return {
      id: 'onnx',
      label: 'Local ONNX model',
      description: 'TinyBERT sentiment model bundled with the extension.',
      files: {
        config: 'models/config.json',
        tokenizerConfig: 'models/tokenizer_config.json',
        vocab: 'models/vocab.txt',
        tokenizerJson: 'models/tokenizer.json',
        specialTokensMap: 'models/special_tokens_map.json',
        model: 'models/onnx/model.onnx'
      },
      maxSequenceLength: 128,
      sessionOptions: {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all'
      }
    };
  }

  normalizeSpec(entry) {
    if (!entry || !entry.id) {
      return null;
    }
    const defaults = this.defaultModelSpec();
    const files = entry.files || {};
    return {
      id: entry.id,
      label: entry.label || entry.id,
      description: entry.description || '',
      disabled: entry.disabled === true,
      files: {
        config: files.config || defaults.files.config,
        tokenizerConfig: files.tokenizerConfig || defaults.files.tokenizerConfig,
        vocab: files.vocab || defaults.files.vocab,
        tokenizerJson: files.tokenizerJson || defaults.files.tokenizerJson,
        specialTokensMap: files.specialTokensMap || defaults.files.specialTokensMap,
        model: files.model || defaults.files.model
      },
      maxSequenceLength: entry.maxSequenceLength || defaults.maxSequenceLength,
      sessionOptions: { ...defaults.sessionOptions, ...(entry.sessionOptions || {}) }
    };
  }

  async loadManifest() {
    if (!this.modelManifestPromise) {
      this.modelManifestPromise = this.fetchJSON('models/model-manifest.json')
        .then((manifest) => {
          const models = new Map();
          const defaultSpec = this.normalizeSpec(this.defaultModelSpec());
          if (defaultSpec) {
            models.set(defaultSpec.id, defaultSpec);
          }
          if (manifest && Array.isArray(manifest.models)) {
            for (const entry of manifest.models) {
              const spec = this.normalizeSpec(entry);
              if (spec) {
                models.set(spec.id, spec);
              }
            }
          }
          this.availableModels = models;
          return models;
        })
        .catch((error) => {
          console.warn('Failed to load model manifest. Using default model only.', error);
          const models = new Map();
          const defaultSpec = this.normalizeSpec(this.defaultModelSpec());
          if (defaultSpec) {
            models.set(defaultSpec.id, defaultSpec);
          }
          this.availableModels = models;
          return models;
        });
    }
    return this.modelManifestPromise;
  }

  async getModelSpec(modelId) {
    await this.loadManifest();
    const models = this.availableModels || new Map();
    const requested = models.get(modelId);
    if (requested && requested.disabled !== true) {
      return requested;
    }
    const fallback = models.get('onnx') || this.normalizeSpec(this.defaultModelSpec());
    return fallback;
  }

  getModelDisplayName(modelId) {
    if (!modelId) {
      return null;
    }
    const models = this.availableModels;
    if (models && models.has(modelId)) {
      return models.get(modelId).label;
    }
    switch (modelId) {
      case 'simple':
        return 'Keyword fallback';
      case 'api':
        return 'External API model';
      case 'onnx':
        return 'Local ONNX model';
      default:
        return modelId;
    }
  }

  async listEnabledModels() {
    await this.loadManifest();
    const entries = [];
    for (const spec of this.availableModels.values()) {
      if (spec.disabled === true) {
        continue;
      }
      entries.push({ id: spec.id, label: spec.label, description: spec.description || '' });
    }
    return entries;
  }

  simpleSentimentAnalysis(text) {
    const positiveWords = [
      'good', 'great', 'awesome', 'amazing', 'love', 'excellent', 'fantastic',
      'wonderful', 'perfect', 'best', 'brilliant', 'outstanding', 'superb',
      'incredible', 'marvelous', 'spectacular', 'phenomenal', 'magnificent'
    ];

    const negativeWords = [
      'bad', 'terrible', 'awful', 'hate', 'worst', 'horrible', 'disgusting',
      'stupid', 'trash', 'sucks', 'pathetic', 'useless', 'garbage', 'crap',
      'annoying', 'boring', 'disappointing', 'frustrating'
    ];

    const lowerText = text.toLowerCase();
    let positiveScore = 0;
    let negativeScore = 0;

    positiveWords.forEach(word => {
      const regex = new RegExp(`\\b${word}\\b`, 'g');
      const matches = lowerText.match(regex);
      if (matches) positiveScore += matches.length;
    });

    negativeWords.forEach(word => {
      const regex = new RegExp(`\\b${word}\\b`, 'g');
      const matches = lowerText.match(regex);
      if (matches) negativeScore += matches.length;
    });

    const threshold = 1;
    let sentiment = 'neutral';
    if (positiveScore >= threshold && positiveScore > negativeScore) {
      sentiment = 'good';
    } else if (negativeScore >= threshold && negativeScore > positiveScore) {
      sentiment = 'bad';
    }

    const totalScore = positiveScore + negativeScore;
    let confidence = null;
    if (totalScore > 0) {
      confidence = Math.max(positiveScore, negativeScore) / totalScore;
    } else if (sentiment !== 'neutral') {
      confidence = 1;
    } else {
      confidence = 0;
    }

    if (sentiment === 'neutral' && totalScore > 0) {
      confidence = 0.5;
    }

    return { sentiment, confidence };
  }

  async fetchJSON(relativePath) {
    const url = chrome.runtime.getURL(relativePath);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load ${relativePath}`);
    }
    return response.json();
  }

  async fetchText(relativePath) {
    const url = chrome.runtime.getURL(relativePath);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load ${relativePath}`);
    }
    return response.text();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AIModelManager;
} else {
  window.AIModelManager = AIModelManager;
}
