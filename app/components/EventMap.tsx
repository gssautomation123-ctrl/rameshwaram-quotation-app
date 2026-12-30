'use client'
import { useCallback, useState } from 'react'
import FreeVenueMap from './FreeVenueMap'
import GoogleVenueMap from './GoogleVenueMap'
import { GOOGLE_MAPS_KEY, googleMapsRefused } from '../lib/googleMaps'
import { withListedCity, type OnVenueSelect, type VenueLocation } from '../lib/venueLocation'

// Venue picker: Google Maps when a key is set, the free map otherwise or when Google fails.
export default function EventMap({ onLocationSelect }: { onLocationSelect: OnVenueSelect }) {
  const [useGoogle, setUseGoogle] = useState(() => !!GOOGLE_MAPS_KEY && !googleMapsRefused())
  const switchToFreeMap = useCallback(() => setUseGoogle(false), [])
  const select = (venue: VenueLocation) => onLocationSelect(withListedCity(venue))

  return useGoogle
    ? <GoogleVenueMap onLocationSelect={select} onUnavailable={switchToFreeMap} />
    : <FreeVenueMap onLocationSelect={select} />
}
