// Loads Google Maps once. The key comes from the environment and is visible in the browser by
// design, so it must be restricted to the app's website address in Google Cloud.
export const GOOGLE_MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''

let loading: Promise<any> | null = null
let refused = false
const listeners = new Set<() => void>()

// Google reports a wrong, blocked or unbilled key only through window.gm_authFailure.
export const googleMapsRefused = () => refused
export function onGoogleMapsRefused(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function loadGoogleMaps(): Promise<any> {
  if (loading) return loading
  loading = new Promise((resolve, reject) => {
    const w = window as any
    const timer = setTimeout(() => reject(new Error('Google Maps took too long to load')), 10000)
    w.gm_authFailure = () => {
      refused = true
      listeners.forEach(listener => listener())
    }
    w.__venueMapReady = () => { clearTimeout(timer); resolve(w.google.maps) }
    const script = document.createElement('script')
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}&v=weekly&loading=async&region=IN&language=en&callback=__venueMapReady`
    script.async = true
    script.onerror = () => { clearTimeout(timer); reject(new Error('Google Maps could not be loaded')) }
    document.head.appendChild(script)
  })
  return loading
}
