(function () {
  var statusEl = document.getElementById('auth-status');
  function setStatus(msg) {
    if (statusEl) statusEl.textContent = msg;
  }

  try {
    var searchParams = new URLSearchParams(window.location.search || '');
    var hashRaw = (window.location.hash || '').replace(/^#/, '');
    var hashParams = new URLSearchParams(hashRaw);

    var error =
      searchParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error_description') ||
      hashParams.get('error');
    var code = searchParams.get('code');
    var flowId = searchParams.get('sb_flow_id') || '';
    var accessToken = hashParams.get('access_token');
    var refreshToken = hashParams.get('refresh_token');

    if (window.opener && window.opener !== window) {
      if (error) {
        setStatus('Authentication failed: ' + error);
        window.opener.postMessage(
          { type: 'ODIN_SUPABASE_AUTH_ERROR', error: error },
          window.location.origin
        );
      } else if (code) {
        setStatus('Authentication successful. Returning to ODIN...');
        window.opener.postMessage(
          { type: 'ODIN_SUPABASE_AUTH_CODE', code: code, flowId: flowId || undefined },
          window.location.origin
        );
      } else if (accessToken && refreshToken) {
        setStatus('Authentication successful. Returning to ODIN...');
        window.opener.postMessage(
          {
            type: 'ODIN_SUPABASE_AUTH_TOKENS',
            accessToken: accessToken,
            refreshToken: refreshToken,
          },
          window.location.origin
        );
      } else {
        setStatus('No authorization code received. You can close this window.');
        window.opener.postMessage(
          { type: 'ODIN_SUPABASE_AUTH_ERROR', error: 'No authorization code received from provider.' },
          window.location.origin
        );
      }

      setTimeout(function () {
        window.close();
      }, 250);
      return;
    }

    // Top-level navigation fallback (non-popup): forward query & hash to the SPA root
    var target = './' + (window.location.search || '') + (window.location.hash || '');
    window.location.replace(target);
  } catch (err) {
    setStatus('Authentication callback error. You may close this window and try again.');
  }
})();
