// Options page script

document.addEventListener('DOMContentLoaded', async () => {
  await populateModelOptions();
  loadSettings();

  document.getElementById('saveBtn').addEventListener('click', saveSettings);
});

async function populateModelOptions() {
  const select = document.getElementById('modelType');
  if (!select) {
    return;
  }

  const models = await buildModelOptions();
  select.innerHTML = '';

  models.forEach((model) => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.label;
    if (model.description) {
      option.title = model.description;
    }
    option.disabled = model.disabled === true;
    select.appendChild(option);
  });
}

async function buildModelOptions() {
  const entries = new Map([
    ['onnx', { id: 'onnx', label: 'Local ONNX model', description: 'Default TinyBERT sentiment model bundled with the extension.' }],
    ['simple', { id: 'simple', label: 'Keyword fallback', description: 'Lightweight keyword-based heuristic.' }],
    ['api', { id: 'api', label: 'External API (experimental)', description: 'Delegate sentiment analysis to an external service.' }]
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
          entries.set(model.id, {
            id: model.id,
            label: model.label || model.id,
            description: model.description || '',
            disabled: model.disabled === true
          });
        });
      }
    }
  } catch (error) {
    console.log('Could not load model manifest for options page:', error);
  }

  return Array.from(entries.values());
}

function loadSettings() {
  chrome.storage.sync.get([
    'enableAnalysis',
    'analysisDelay',
    'showIcons',
    'showLabels',
    'modelType',
    'confidenceThreshold',
    'indicatorPosition',
    'colorScheme'
  ], (result) => {
    document.getElementById('enableAnalysis').checked = result.enableAnalysis !== false;
    document.getElementById('analysisDelay').value = result.analysisDelay || 500;
    document.getElementById('showIcons').checked = result.showIcons !== false;
    document.getElementById('showLabels').checked = result.showLabels !== false;

    const modelSelect = document.getElementById('modelType');
    const storedModel = result.modelType || 'onnx';
    const optionExists = Array.from(modelSelect.options).some((option) => option.value === storedModel && option.disabled !== true);
    modelSelect.value = optionExists ? storedModel : 'onnx';

    document.getElementById('confidenceThreshold').value = result.confidenceThreshold || 0.6;
    document.getElementById('indicatorPosition').value = result.indicatorPosition || 'header';
    document.getElementById('colorScheme').value = result.colorScheme || 'default';
  });
}

function saveSettings() {
  const delayValue = parseInt(document.getElementById('analysisDelay').value, 10);
  const confidenceValue = parseFloat(document.getElementById('confidenceThreshold').value);

  const settings = {
    enableAnalysis: document.getElementById('enableAnalysis').checked,
    analysisDelay: Number.isFinite(delayValue) ? delayValue : 500,
    showIcons: document.getElementById('showIcons').checked,
    showLabels: document.getElementById('showLabels').checked,
    modelType: document.getElementById('modelType').value,
    confidenceThreshold: Number.isFinite(confidenceValue) ? confidenceValue : 0.6,
    indicatorPosition: document.getElementById('indicatorPosition').value,
    colorScheme: document.getElementById('colorScheme').value
  };

  chrome.storage.sync.set(settings, () => {
    showStatus('Settings saved successfully!', 'success');

    chrome.tabs.query({}, (tabs) => {
      tabs.forEach((tab) => {
        if (tab.url && tab.url.includes('youtube.com')) {
          chrome.tabs.sendMessage(tab.id, {
            action: 'settingsUpdated',
            settings
          }, () => {
            if (chrome.runtime.lastError) {
              console.log('Could not push settings to tab:', chrome.runtime.lastError.message);
            }
          });
        }
      });
    });
  });
}

function showStatus(message, type) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = `status ${type}`;
  status.style.display = 'block';

  setTimeout(() => {
    status.style.display = 'none';
  }, 3000);
}
