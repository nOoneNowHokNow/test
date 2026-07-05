(() => ({
  tauri: window.__TAURI__,
  tauriKeys: Object.keys(window.__TAURI__ || {}),
  internalsKeys: Object.keys(window.__TAURI_INTERNALS__ || {}),
  pluginsKeys: Object.keys(window.__TAURI_INTERNALS__?.plugins || {}),
  internalsString: String(window.__TAURI_INTERNALS__?.invoke || window.__TAURI_INTERNALS__?.transformCallback || '')
}))()
