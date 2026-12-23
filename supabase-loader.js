const SUPABASE_SDK_URLS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js',
  'https://unpkg.com/@supabase/supabase-js@2.121.0/dist/umd/supabase.js',
];

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Não foi possível carregar ${src}`));
    document.body.appendChild(script);
  });
}

async function loadSupabaseSdk() {
  let lastError;

  for (const url of SUPABASE_SDK_URLS) {
    try {
      await loadScript(url);
      if (!window.supabase?.createClient) {
        throw new Error(`O SDK do Supabase foi carregado sem a API esperada: ${url}`);
      }
      if (lastError) console.warn('O SDK do Supabase foi carregado pela origem alternativa.');
      return;
    } catch (error) {
      console.warn(`Falha ao carregar o SDK do Supabase de ${url}:`, error);
      lastError = error;
    }
  }

  throw lastError || new Error('Nenhuma origem do SDK do Supabase está disponível.');
}

async function startApplication() {
  try {
    await loadSupabaseSdk();
    await loadScript('supabase-config.js');

    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) {
      throw new Error('As configurações do Supabase não foram encontradas.');
    }

    await loadScript('app.js?v=20261222-02');
  } catch (error) {
    console.error('Não foi possível inicializar a aplicação:', error);
    document.getElementById('authSubtitle').textContent =
      'Não foi possível carregar o acesso ao sistema. Verifique sua conexão ou a rede da empresa e tente novamente.';
    document.getElementById('loginButton').disabled = true;
    document.getElementById('retryStartupButton').hidden = false;
  }
}

document.getElementById('retryStartupButton').addEventListener('click', () => {
  window.location.reload();
});

startApplication();
