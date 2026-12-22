import '../src/index.ts';

const apiUrlInput = document.getElementById('apiUrl') as HTMLInputElement;
const apiKeyInput = document.getElementById('apiKey') as HTMLInputElement;
const modeSelect = document.getElementById('mode') as HTMLSelectElement;
const tokenWrap = document.getElementById('tokenWrap') as HTMLLabelElement;
const shareTokenInput = document.getElementById('shareToken') as HTMLInputElement;
const applyBtn = document.getElementById('applyBtn') as HTMLButtonElement;
const mount = document.getElementById('mount') as HTMLDivElement;

// Filled in by vite.config.ts: local API by default, a live client with BILLCRAFT_INSTANCE.
declare const __BILLCRAFT_PREVIEW__: { instance: string; apiUrl: string; apiKey: string };
const preview = __BILLCRAFT_PREVIEW__;
apiUrlInput.value = preview.apiUrl;
apiKeyInput.value = preview.apiKey;
if (preview.instance) {
  document.title = `LIVE ${preview.instance} - Billcraft`;
  const bar = document.querySelector('.dev-bar') as HTMLElement;
  bar.style.background = '#991b1b';
  bar.querySelector('strong')!.textContent = `LIVE DATA: ${preview.instance}`;
}

function renderMount() {
  const apiUrl = apiUrlInput.value.trim();
  const apiKey = apiKeyInput.value.trim();
  const mode = modeSelect.value;

  tokenWrap.style.display = mode === 'admin' ? 'none' : 'inline-block';
  mount.innerHTML = '';

  if (mode === 'admin') {
    const el = document.createElement('billcraft-app');
    el.setAttribute('api-url', apiUrl);
    if (apiKey) el.setAttribute('api-key', apiKey);
    el.addEventListener('billcraft-share', (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind: 'quote' | 'bill'; shareToken: string }>).detail;
      shareTokenInput.value = detail.shareToken;
      modeSelect.value = detail.kind === 'quote' ? 'public-quote' : 'public-bill';
      renderMount();
    });
    mount.appendChild(el);
  } else {
    const el = document.createElement('billcraft-public-view');
    el.setAttribute('api-url', apiUrl);
    el.setAttribute('kind', mode === 'public-quote' ? 'quote' : 'bill');
    el.setAttribute('token', shareTokenInput.value.trim());
    mount.appendChild(el);
  }
}

modeSelect.addEventListener('change', () => {
  tokenWrap.style.display = modeSelect.value === 'admin' ? 'none' : 'inline-block';
});

applyBtn.addEventListener('click', renderMount);
renderMount();
