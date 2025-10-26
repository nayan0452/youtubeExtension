// Popup script for YouTube Comment Sentiment Analyzer

document.addEventListener('DOMContentLoaded', () => {
  const toggleSwitch = document.getElementById('toggleSwitch');
  const refreshBtn = document.getElementById('refreshBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const modelStatusEl = document.getElementById('modelStatus');
  const modelSelect = document.getElementById('modelSelect');

  let storedModelType = 'onnx';
  let modelsLoaded = false;

  loadSettings();
  loadModelOptions();
  updateStats();

  // Toggle functionality
  toggleSwitch.addEventListener('click', () => {
    const isActive = toggleSwitch.classList.contains('active');
    const newState = !isActive;

    toggleSwitch.classList.toggle('active', newState);
    chrome.storage.sync.set({ enableAnalysis: newState });

    notifyActiveTab({
      action: 'toggleAnalysis',
      enabled: newState
    });
  });

  // Refresh button
  refreshBtn.addEventListener('click', () => {
    notifyActiveTab({ action: 'refreshAnalysis' });
    setTimeout(updateStats, 500);
  });

  // Settings button
  settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  if (modelSelect) {
    modelSelect.addEventListener('change', () => {
      if (!modelSelect.value) {
        return;
      }
      storedModelType = modelSelect.value;
      chrome.storage.sync.set({ modelType: storedModelType });
      notifyActiveTab({
        action: 'settingsUpdated',
        settings: { modelType: storedModelType }
      });
    });
  }

  function loadSettings() {
    chrome.storage.sync.get(['enableAnalysis', 'modelType'], (result) => {
      if (chrome.runtime.lastError) {
        console.log('Could not read settings:', chrome.runtime.lastError.message);
        toggleSwitch.classList.add('active');
        return;
      }

      const enabled = result.enableAnalysis !== false;
      toggleSwitch.classList.toggle('active', enabled);

      storedModelType = result.modelType || 'onnx';
      applyStoredModelSelection();
    });
  }

  async function loadModelOptions() {
    if (!modelSelect) {
      return;
    }

    const baseModels = new Map([
      ['onnx', { id: 'onnx', label: 'Local ONNX model', description: 'Default TinyBERT sentiment model.', disabled: false }],
      ['simple', { id: 'simple', label: 'Keyword fallback', description: 'Lightweight keyword-based heuristic.', disabled: false }],
      ['api', { id: 'api', label: 'External API (experimental)', description: 'Use a remote service instead of local inference.', disabled: false }]
    ]);

    try {
      const manifestUrl = chrome.runtime.getURL('models/model-manifest.json');
      const response = await fetch(manifestUrl);
      if (response.ok) {
        const manifest = await response.json();
        if (manifest && Array.isArray(manifest.models)) {
          manifest.models.forEach((model) => {
            if (!model?.id) {
              return;
            }
            baseModels.set(model.id, {
              id: model.id,
              label: model.label || model.id,
              description: model.description || '',
              disabled: model.disabled === true
            });
          });
        }
      }
    } catch (error) {
      console.log('Could not load model manifest:', error);
    }

    const models = Array.from(baseModels.values());
    modelSelect.innerHTML = '';
    models.forEach((model) => {
      const option = document.createElement('option');
      option.value = model.id;
      option.textContent = model.disabled ? `${model.label} (setup required)` : model.label;
      if (model.description) {
        option.title = model.description;
      }
      option.disabled = model.disabled === true;
      modelSelect.appendChild(option);
    });

    modelsLoaded = true;
    applyStoredModelSelection();
  }

  function applyStoredModelSelection() {
    if (!modelSelect || !modelsLoaded) {
      return;
    }
    const optionExists = Array.from(modelSelect.options).some(
      (option) => option.value === storedModelType && option.disabled !== true
    );
    modelSelect.value = optionExists ? storedModelType : 'onnx';
  }

  function notifyActiveTab(message) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const [tab] = tabs;
      if (!tab || !tab.url || !tab.url.includes('youtube.com/watch')) {
        return;
      }
      chrome.tabs.sendMessage(tab.id, message, () => {
        if (chrome.runtime.lastError) {
          console.log('Message delivery failed:', chrome.runtime.lastError.message);
        }
      });
    });
  }

  function updateStats() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const [tab] = tabs;
      if (!tab || !tab.url || !tab.url.includes('youtube.com/watch')) {
        document.getElementById('goodCount').textContent = '-';
        document.getElementById('neutralCount').textContent = '-';
        document.getElementById('badCount').textContent = '-';
        renderModelStatus();
        return;
      }

      chrome.tabs.sendMessage(tab.id, { action: 'getStats' }, (response) => {
        if (chrome.runtime.lastError) {
          console.log('Content script not ready:', chrome.runtime.lastError.message);
          document.getElementById('goodCount').textContent = '0';
          document.getElementById('neutralCount').textContent = '0';
          document.getElementById('badCount').textContent = '0';
          renderModelStatus();
          return;
        }

        if (response?.stats) {
          document.getElementById('goodCount').textContent = response.stats.good || 0;
          document.getElementById('neutralCount').textContent = response.stats.neutral || 0;
          document.getElementById('badCount').textContent = response.stats.bad || 0;
        }

        if (response?.modelStatus?.requested) {
          storedModelType = response.modelStatus.requested;
          applyStoredModelSelection();
        }

        renderModelStatus(response?.modelStatus);
      });
    });
  }

  function renderModelStatus(status) {
    if (!modelStatusEl) {
      return;
    }

    if (!status) {
      modelStatusEl.textContent = 'Engine: —';
      modelStatusEl.removeAttribute('title');
      return;
    }

    const activeLabel = status.activeLabel || status.active || 'unknown';
    const requestedLabel = status.requestedLabel || status.requested || 'unknown';
    let text = `Engine: ${activeLabel}`;

    if (status.active === 'loading') {
      text = 'Engine: Loading…';
    } else if (status.fallback && status.active !== status.requested) {
      text += ` (fallback from ${requestedLabel})`;
    }

    modelStatusEl.textContent = text;
    if (status.lastError) {
      modelStatusEl.title = status.lastError;
    } else {
      modelStatusEl.removeAttribute('title');
    }
  }
});
