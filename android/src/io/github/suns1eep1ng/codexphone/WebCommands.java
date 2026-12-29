package io.github.suns1eep1ng.codexphone;

/** WebView commands run only in an authenticated Codex document. No native object is exported. */
final class WebCommands {
  private WebCommands() {}

  // WebView can navigate between the native URL check and evaluateJavascript.
  // gatewayJson and cssJson must be JSON-quoted strings. The JS is an APK asset.
  private static String guard(String gatewayJson) {
    return "if(location.protocol!=='https:' || location.origin!==new URL("
        + gatewayJson
        + ").origin || location.pathname!=='/' || !document.getElementById('app')) return null;\n";
  }

  static String install(String gatewayJson, String injectJs) {
    return "(()=>{"
        + guard(gatewayJson)
        + "if(!window.codexPhonePictures || typeof"
        + " window.codexPhoneActivity?.back!=='function'||"
        + "(document.querySelector('meta[name=codex-phone-interactions]')&&"
        + "(!window.codexPhoneInbox||!window.codexPhoneLive))){\n"
        + injectJs
        + "\n}\nreturn window.codexPhoneMenu?.()===true;})()";
  }

  static String gallerySelection(String gatewayJson, int count) {
    return "(()=>{" + guard(gatewayJson)
        + "document.querySelector('input[data-gallery-pending]')?.dispatchEvent("
        + "new CustomEvent('gallery-count',{detail:" + count + "}));})()";
  }

  static String pictures(String gatewayJson) {
    return "(()=>{" + guard(gatewayJson)
        + "if(typeof window.__cpCloseConnectionSheet==='function'&&window.__cpCloseConnectionSheet())return 'handled';" + "return window.codexPhonePictures?.open?.()===true})()";
  }

  static String back(String gatewayJson) {
    // Handled first so custom bottom sheets dismiss before page navigation.
    return "(()=>{"
        + guard(gatewayJson)
        + "if(window.codexPhoneInbox?.back?.()===true)return 'handled';"
        + "if(window.codexPhonePictures?.back?.()===true)return 'handled';"
        + "if(window.codexPhoneActivity?.back?.()===true)return 'handled';"
        + "const preview=document.querySelector('.diff-viewer-mobile-sheet-backdrop')"
        + "||document.querySelector('.diff-viewer-close,.image-modal-content .image-modal-close');"
        + "if(preview){preview.click();return 'handled';}"
        + "const drawer=document.querySelector('.mobile-drawer-backdrop');"
        + "if(drawer){drawer.click();return 'handled';}"
        // Vue clears the file picker after creating attachment previews.
        + "const"
        + " draft=window.codexPhoneInbox?.hasDraft?.()||document.querySelector('.thread-composer-attachment,.thread-composer-file-chip,"
        + ".thread-composer-folder-chip,.thread-composer-skill-chip')"
        + "||Array.from(document.querySelectorAll('textarea')).some(n=>n.value.length)"
        + "||Array.from(document.querySelectorAll('[contenteditable]:not([contenteditable=false])'))"
        + ".some(n=>n.textContent.trim())"
        + "||Array.from(document.querySelectorAll('input[type=file]')).some(n=>n.files?.length);return"
        + " draft?'draft':'navigate';})()";
  }
}
