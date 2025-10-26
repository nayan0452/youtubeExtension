// YouTube Comment Sentiment Analyzer Content Script

class YouTubeSentimentAnalyzer {
  constructor() {
    this.processedComments = new Set();
    this.observer = null;
    this.settings = {
      enabled: true,
      showIcons: true,
      showLabels: true,
      analysisDelay: 500,
      modelType: 'onnx'
    };
    this.stats = { good: 0, bad: 0, neutral: 0 };
    this.settingsReady = Promise.resolve();
    this.modelReady = Promise.resolve();
    this.currentModelType = 'onnx';
    this.modelStatus = {
      requested: 'onnx',
      requestedLabel: 'Local ONNX model',
      active: 'loading',
      activeLabel: 'Loading…',
      fallback: false,
      lastError: null
    };
    
    // Initialize AI model with error handling
    try {
      if (typeof AIModelManager !== 'undefined') {
        this.aiModel = new AIModelManager();
        this.settingsReady = this.loadSettingsFromStorage();
        this.modelReady = this.settingsReady;
      } else {
        console.warn('AIModelManager not available, using fallback analysis');
        this.aiModel = null;
        this.modelStatus.active = 'simple';
        this.modelStatus.activeLabel = this.getModelLabel('simple');
        this.modelStatus.fallback = true;
        this.modelStatus.lastError = 'AIModelManager unavailable';
      }
    } catch (error) {
      console.error('Failed to initialize AI model:', error);
      this.aiModel = null;
      this.modelStatus.active = 'simple';
      this.modelStatus.activeLabel = this.getModelLabel('simple');
      this.modelStatus.fallback = true;
      this.modelStatus.lastError = error?.message || 'Model initialization error';
    }
    
    this.init();
  }

  init() {
    // Wait for page to load
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this.startAnalysis());
    } else {
      this.startAnalysis();
    }
  }

  async startAnalysis() {
    await this.settingsReady;
    console.log('Starting YouTube sentiment analysis...');
    
    // Start observing for new comments
    this.observeComments();
    
    // Process existing comments with a delay to ensure page is loaded
    setTimeout(() => {
      this.processExistingComments();
    }, 2000);
  }

  observeComments() {
    const commentsContainer = document.querySelector('#comments');
    if (!commentsContainer) {
      // Retry after a delay if comments section not found
      setTimeout(() => this.observeComments(), 2000);
      return;
    }

    this.observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            this.processNewComments(node);
          }
        });
      });
    });

    this.observer.observe(commentsContainer, {
      childList: true,
      subtree: true
    });
  }

  processExistingComments() {
    const comments = document.querySelectorAll('ytd-comment-thread-renderer');
    console.log(`Found ${comments.length} comments to process`);
    
    if (comments.length === 0) {
      // Try alternative selectors
      const altComments = document.querySelectorAll('#comment, .comment-renderer, ytd-comment-renderer');
      console.log(`Found ${altComments.length} comments with alternative selector`);
      altComments.forEach(comment => this.processComment(comment));
    } else {
      comments.forEach(comment => this.processComment(comment));
    }
  }

  processNewComments(node) {
    const comments = node.querySelectorAll ? 
      node.querySelectorAll('ytd-comment-thread-renderer') : [];
    
    if (node.matches && node.matches('ytd-comment-thread-renderer')) {
      this.processComment(node);
    }
    
    comments.forEach(comment => this.processComment(comment));
  }

  async processComment(commentElement) {
    const commentId = this.getCommentId(commentElement);
    if (!commentId || this.processedComments.has(commentId)) {
      return;
    }

    const commentText = this.extractCommentText(commentElement);
    if (!commentText) {
      console.log('No comment text found for element:', commentElement);
      return;
    }

    console.log(`Processing comment: "${commentText.substring(0, 50)}..."`);
    this.processedComments.add(commentId);

    try {
      const analysis = await this.analyzeSentiment(commentText);
      const sentimentLabel = analysis?.sentiment ?? 'neutral';
      const confidenceDisplay = typeof analysis?.confidence === 'number'
        ? `${Math.round(analysis.confidence * 100)}%`
        : 'n/a';
      console.log(`Sentiment: ${sentimentLabel} (confidence ${confidenceDisplay}) for comment: "${commentText.substring(0, 30)}..."`);
      this.addSentimentIndicator(commentElement, analysis);
    } catch (error) {
      console.error('Error analyzing sentiment:', error);
    }
  }

  getCommentId(commentElement) {
    // Try to get a unique identifier for the comment
    const authorElement = commentElement.querySelector('#author-text');
    const timeElement = commentElement.querySelector('.published-time-text');
    
    if (authorElement && timeElement) {
      return `${authorElement.textContent.trim()}-${timeElement.textContent.trim()}`;
    }
    
    return Math.random().toString(36).substring(2, 11);
  }

  extractCommentText(commentElement) {
    // Try multiple selectors for comment text
    const selectors = [
      '#content-text',
      '.comment-text',
      '#comment-content',
      'yt-formatted-string#content-text',
      '[id="content-text"]'
    ];
    
    for (const selector of selectors) {
      const contentElement = commentElement.querySelector(selector);
      if (contentElement && contentElement.textContent.trim()) {
        return contentElement.textContent.trim();
      }
    }
    
    console.log('Could not find comment text in element:', commentElement);
    return null;
  }

  async analyzeSentiment(text) {
    try {
      if (!this.aiModel) {
        // Fallback to simple analysis if AI model failed to initialize
        this.modelStatus.active = 'simple';
        this.modelStatus.activeLabel = this.getModelLabel('simple');
        this.modelStatus.fallback = this.modelStatus.requested !== 'simple';
        this.modelStatus.lastError = 'AI model unavailable, using fallback';
        const fallbackResult = this.simpleFallbackAnalysis(text);
        this.updateStats(fallbackResult.sentiment);
        return fallbackResult;
      }

      const ready = await this.ensureModelReady();
      if (!ready) {
        const fallbackResult = this.simpleFallbackAnalysis(text);
        this.modelStatus.activeLabel = this.getModelLabel('simple');
        this.updateStats(fallbackResult.sentiment);
        return fallbackResult;
      }

      const prediction = await this.aiModel.predict(text);
      const result = this.normalizeSentimentResult(prediction);
      const modelInUse = this.aiModel?.modelType || this.modelStatus.requested;
      const activeLabel = this.aiModel?.modelLabel || this.aiModel?.getModelDisplayName?.(modelInUse) || modelInUse;
      if (this.modelStatus.active !== modelInUse) {
        this.modelStatus.active = modelInUse;
      }
      this.modelStatus.fallback = modelInUse !== this.modelStatus.requested;
      if (!this.modelStatus.fallback) {
        this.modelStatus.lastError = null;
      }
      this.modelStatus.activeLabel = activeLabel;
      this.updateStats(result.sentiment);
      return result;
    } catch (error) {
      console.error('Sentiment analysis failed:', error);
      this.modelStatus.active = 'simple';
      this.modelStatus.activeLabel = this.getModelLabel('simple');
      this.modelStatus.fallback = this.modelStatus.requested !== 'simple';
      this.modelStatus.lastError = error?.message || 'Prediction failed, using fallback';
      const fallbackResult = this.simpleFallbackAnalysis(text);
      this.updateStats(fallbackResult.sentiment);
      return fallbackResult;
    }
  }

  simpleFallbackAnalysis(text) {
    const positiveWords = ['good', 'great', 'awesome', 'amazing', 'love', 'excellent'];
    const negativeWords = ['bad', 'terrible', 'awful', 'hate', 'worst', 'horrible'];
    
    const lowerText = text.toLowerCase();
    let positiveScore = 0;
    let negativeScore = 0;

    positiveWords.forEach(word => {
      if (lowerText.includes(word)) positiveScore++;
    });

    negativeWords.forEach(word => {
      if (lowerText.includes(word)) negativeScore++;
    });

    let sentiment = 'neutral';
    if (positiveScore > negativeScore) {
      sentiment = 'good';
    } else if (negativeScore > positiveScore) {
      sentiment = 'bad';
    }

    const totalScore = positiveScore + negativeScore;
    let confidence = null;
    if (totalScore > 0) {
      const dominant = Math.max(positiveScore, negativeScore);
      confidence = dominant === 0 ? 0.5 : dominant / totalScore;
      if (positiveScore === negativeScore) {
        confidence = 0.5;
      }
    } else {
      confidence = 0;
    }

    return {
      sentiment,
      confidence
    };
  }

  updateStats(sentiment) {
    if (this.stats[sentiment] !== undefined) {
      this.stats[sentiment]++;
    }
  }

  getModelLabel(modelId) {
    if (!modelId) {
      return null;
    }

    if (this.aiModel?.getModelDisplayName) {
      const label = this.aiModel.getModelDisplayName(modelId);
      if (label) {
        return label;
      }
    }

    switch (modelId) {
      case 'onnx':
        return 'Local ONNX model';
      case 'simple':
        return 'Keyword fallback';
      case 'api':
        return 'External API model';
      default:
        return modelId;
    }
  }

  normalizeSentimentResult(result) {
    if (result && typeof result === 'object' && typeof result.sentiment === 'string') {
      return {
        sentiment: result.sentiment,
        confidence: this.clampConfidence(result.confidence)
      };
    }

    if (typeof result === 'string') {
      return {
        sentiment: result,
        confidence: null
      };
    }

    return {
      sentiment: 'neutral',
      confidence: null
    };
  }

  clampConfidence(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return null;
    }
    return Math.min(1, Math.max(0, value));
  }

  formatConfidence(confidence) {
    if (typeof confidence !== 'number' || !Number.isFinite(confidence)) {
      return null;
    }
    return `${(confidence * 100).toFixed(confidence >= 0.95 || confidence === 0 ? 0 : 1)}%`;
  }

  addSentimentIndicator(commentElement, analysis) {
    const { sentiment, confidence } = this.normalizeSentimentResult(analysis);
    const icon = this.getSentimentIcon(sentiment);
    const label = sentiment.charAt(0).toUpperCase() + sentiment.slice(1);
    const confidenceText = this.formatConfidence(confidence);

    const existingIndicator = commentElement.querySelector('.sentiment-indicator');
    const indicator = existingIndicator || document.createElement('div');
    indicator.classList.remove('sentiment-good', 'sentiment-bad', 'sentiment-neutral');
    indicator.classList.add('sentiment-indicator', `sentiment-${sentiment}`);

    indicator.innerHTML = `
      <span class="sentiment-icon">${icon}</span>
      <span class="sentiment-label">${label}</span>
      ${confidenceText ? `<span class="sentiment-confidence">${confidenceText}</span>` : ''}
    `;

    if (existingIndicator) {
      return;
    }

    // Try multiple insertion points
    let inserted = false;
    
    // Try #header first (comment header)
    const headerElement = commentElement.querySelector('#header');
    if (headerElement) {
      headerElement.appendChild(indicator);
      inserted = true;
      console.log(`Added ${sentiment} indicator to comment header`);
    }
    
    // If no header, try other locations
    if (!inserted) {
      const authorElement = commentElement.querySelector('#author-text, .author');
      if (authorElement && authorElement.parentNode) {
        authorElement.parentNode.appendChild(indicator);
        inserted = true;
        console.log(`Added ${sentiment} indicator near author`);
      }
    }
    
    // Last resort - add to the comment element itself
    if (!inserted) {
      commentElement.style.position = 'relative';
      indicator.style.position = 'absolute';
      indicator.style.top = '5px';
      indicator.style.right = '5px';
      commentElement.appendChild(indicator);
      console.log(`Added ${sentiment} indicator to comment element`);
    }
  }

  getSentimentIcon(sentiment) {
    switch (sentiment) {
      case 'good': return '👍';
      case 'bad': return '👎';
      case 'neutral': return '😐';
      default: return '❓';
    }
  }

  clearIndicators() {
    const indicators = document.querySelectorAll('.sentiment-indicator');
    indicators.forEach(indicator => indicator.remove());
  }

  applySettings() {
    // Reprocess comments with new settings
    this.clearIndicators();
    this.processedComments.clear();
    if (this.settings.enabled) {
      this.modelReady
        .catch(error => console.error('Model reinitialization failed:', error))
        .finally(() => this.processExistingComments());
    }
  }

  async loadSettingsFromStorage() {
    if (!chrome?.storage?.sync) {
      return;
    }

    this.settingsReady = new Promise((resolve) => {
      chrome.storage.sync.get([
        'enableAnalysis',
        'analysisDelay',
        'showIcons',
        'showLabels',
        'modelType'
      ], async (result) => {
        this.settings.enabled = result.enableAnalysis !== false;
        this.settings.analysisDelay = result.analysisDelay || this.settings.analysisDelay;
        this.settings.showIcons = result.showIcons !== false;
        this.settings.showLabels = result.showLabels !== false;
        this.settings.modelType = result.modelType || 'onnx';
        this.currentModelType = this.settings.modelType;
        this.modelStatus.requested = this.settings.modelType;
        this.modelStatus.requestedLabel = this.getModelLabel(this.settings.modelType);
        if (this.aiModel) {
          this.modelStatus.active = 'loading';
          this.modelStatus.activeLabel = 'Loading…';
          this.modelStatus.fallback = false;
          this.modelStatus.lastError = null;
        }

        if (this.aiModel) {
          this.modelReady = this.setModelType(this.settings.modelType);
          await this.modelReady;
          const activeId = this.aiModel?.modelType || this.modelStatus.active;
          this.modelStatus.active = activeId;
          this.modelStatus.activeLabel = this.aiModel?.modelLabel || this.getModelLabel(activeId);
        }

        resolve();
      });
    });

    return this.settingsReady;
  }

  async ensureModelReady() {
    if (!this.aiModel) {
      return false;
    }

    try {
      await this.modelReady;
      return true;
    } catch (error) {
      console.error('Model readiness check failed:', error);
      this.modelStatus.active = 'simple';
      this.modelStatus.activeLabel = this.getModelLabel('simple');
      this.modelStatus.fallback = this.modelStatus.requested !== 'simple';
      this.modelStatus.lastError = error?.message || 'Model initialization failed';
      return false;
    }
  }

  setModelType(modelType) {
    if (!this.aiModel) {
      return Promise.resolve();
    }

    this.settings.modelType = modelType;
    this.currentModelType = modelType;
    this.modelStatus.requested = modelType;
    this.modelStatus.requestedLabel = this.getModelLabel(modelType);
    this.modelStatus.active = 'loading';
    this.modelStatus.activeLabel = 'Loading…';
    this.modelStatus.fallback = false;
    this.modelStatus.lastError = null;

    return (async () => {
      try {
        const initialized = await this.aiModel.initialize(modelType);
        if (!initialized && modelType !== 'simple') {
          console.warn(`Model "${modelType}" failed to initialize. Falling back to simple model.`);
          await this.aiModel.initialize('simple');
          this.modelStatus.active = 'simple';
          this.modelStatus.activeLabel = this.getModelLabel('simple');
          this.modelStatus.fallback = true;
          this.modelStatus.lastError = `Failed to initialize "${modelType}" model`;
        } else if (!initialized) {
          console.warn('Simple model failed to initialize, using fallback analysis.');
          this.modelStatus.active = 'simple';
          this.modelStatus.activeLabel = this.getModelLabel('simple');
          this.modelStatus.fallback = false;
          this.modelStatus.lastError = 'Simple model initialization failed';
        } else {
          const activeId = this.aiModel?.modelType || modelType;
          this.modelStatus.active = activeId;
          this.modelStatus.activeLabel = this.aiModel?.modelLabel || this.getModelLabel(activeId);
          this.modelStatus.fallback = false;
          this.modelStatus.lastError = null;
        }
      } catch (error) {
        console.error(`Failed to initialize model "${modelType}":`, error);
        if (modelType !== 'simple') {
          await this.aiModel.initialize('simple');
          this.modelStatus.active = 'simple';
          this.modelStatus.activeLabel = this.getModelLabel('simple');
          this.modelStatus.fallback = true;
          this.modelStatus.lastError = error?.message || `Failed to initialize "${modelType}"`;
        } else {
          this.modelStatus.active = 'simple';
          this.modelStatus.activeLabel = this.getModelLabel('simple');
          this.modelStatus.fallback = false;
          this.modelStatus.lastError = error?.message || 'Failed to initialize simple model';
        }
      }
    })();
  }

  getModelStatus() {
    return { ...this.modelStatus };
  }
}

// Message handling
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  try {
    if (!analyzer) {
      sendResponse({ success: false, error: 'Analyzer not initialized' });
      return true;
    }

    switch (request.action) {
      case 'toggleAnalysis':
        analyzer.settings.enabled = request.enabled;
        if (!request.enabled) {
          analyzer.clearIndicators();
        } else {
          analyzer.processExistingComments();
        }
        sendResponse({ success: true });
        break;
        
      case 'refreshAnalysis':
        analyzer.processedComments.clear();
        analyzer.stats = { good: 0, bad: 0, neutral: 0 };
        analyzer.clearIndicators();
        if (analyzer.settings.enabled) {
          analyzer.processExistingComments();
        }
        sendResponse({ success: true });
        break;
        
      case 'getStats':
        sendResponse({ stats: analyzer.stats, modelStatus: analyzer.getModelStatus() });
        break;
        
      case 'settingsUpdated':
        analyzer.settings = { ...analyzer.settings, ...request.settings };
        if (request.settings?.modelType && request.settings.modelType !== analyzer.currentModelType) {
          analyzer.modelReady = analyzer.setModelType(request.settings.modelType);
        }
        if (request.settings?.modelType) {
          analyzer.modelStatus.requested = request.settings.modelType;
          analyzer.modelStatus.requestedLabel = analyzer.getModelLabel(request.settings.modelType);
        }
        analyzer.applySettings();
        sendResponse({ success: true });
        break;
        
      default:
        sendResponse({ success: false, error: 'Unknown action' });
    }
  } catch (error) {
    console.error('Message handler error:', error);
    sendResponse({ success: false, error: error.message });
  }
  return true; // Keep message channel open for async response
});

// Initialize the analyzer when the script loads
let analyzer;
try {
  analyzer = new YouTubeSentimentAnalyzer();
} catch (error) {
  console.error('Failed to initialize YouTube Sentiment Analyzer:', error);
}

// Handle navigation changes (YouTube is a SPA)
let currentUrl = location.href;
new MutationObserver(() => {
  if (location.href !== currentUrl) {
    currentUrl = location.href;
    if (currentUrl.includes('/watch') && analyzer) {
      // Reset and restart analysis for new video
      setTimeout(() => {
        if (analyzer && analyzer.processedComments) {
          analyzer.processedComments.clear();
          analyzer.startAnalysis();
        }
      }, 1000);
    }
  }
}).observe(document, { subtree: true, childList: true });
