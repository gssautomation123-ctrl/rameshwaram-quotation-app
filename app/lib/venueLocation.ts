// What the venue pickers (Google and the free map) hand back to the event forms.
export type VenueAddress = {
  amenity?: string
  building?: string
  city?: string
  town?: string
  village?: string
  county?: string
  state?: string
  region?: string
  postcode?: string
}
export type VenueLocation = {
  lat: number
  lng: number
  address: VenueAddress
  display_name: string
  placeId?: string // only from Google
}
export type OnVenueSelect = (venue: VenueLocation) => void

// With a place id the link opens the venue itself on Google Maps, otherwise a pin at the spot.
export function venueLink({ lat, lng, placeId }: VenueLocation) {
  return placeId
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${encodeURIComponent(placeId)}`
    : `https://www.google.com/maps?q=${lat},${lng}`
}

// Maps say "Bengaluru"; the app's city list says "Bangalore".
export function withListedCity(venue: VenueLocation): VenueLocation {
  const address = { ...venue.address }
  for (const key of ['city', 'town', 'village', 'county'] as const) {
    if (address[key] && /^bengaluru\b/i.test(address[key])) address[key] = 'Bangalore'
  }
  return { ...venue, address }
}
