import { ref } from 'vue'

const menuVisible = ref(false)

// Android hides its native bottom menu bar when window.codexPhoneMenu() resolves
// to true and opens the connection dialog through phone-ui://connection.
export function installPhoneMenuBridge(): void {
  if (typeof window === 'undefined') return
  window.codexPhoneMobile = true
  window.codexPhoneMenu = () => {
    if (!window.matchMedia('(max-width: 767px)').matches) return false
    menuVisible.value = true
    return true
  }
}

export function usePhoneMenuBridge() {
  return { menuVisible }
}

declare global {
  interface Window {
    codexPhoneMobile?: boolean
    codexPhoneMenu?: () => boolean
  }
}
