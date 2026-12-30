'use client'
import { useEffect, useRef, useState } from 'react'
import { field } from './ui'
import { loadGoogleMaps, onGoogleMapsRefused } from '../lib/googleMaps'
import type { OnVenueSelect, VenueLocation } from '../lib/venueLocation'

const BANGALORE = { lat: 12.9716, lng: 77.5946 }

// The address comes from Google's geocoder, not from Place Details: Google's terms let an app
// keep geocoder addresses, but not names and addresses from Place Details.
function toVenue(result: any, lat: number, lng: number, placeId?: string): VenueLocation {
  const part = (...types: string[]) => {
    for (const type of types) {
      const found = result.address_components.find((c: any) => c.types.includes(type))
      if (found) return found.long_name as string
    }
    return undefined
  }
  return {
    lat, lng, placeId,
    display_name: result.formatted_address,
    address: {
      amenity: placeId && part('establishment', 'point_of_interest', 'premise'),
      city: part('locality', 'postal_town', 'administrative_area_level_3'),
      county: part('administrative_area_level_2'),
      state: part('administrative_area_level_1'),
      postcode: part('postal_code'),
    },
  }
}

export default function GoogleVenueMap({ onLocationSelect, onUnavailable }: {
  onLocationSelect: OnVenueSelect
  onUnavailable: () => void
}) {
  const mapBox = useRef<HTMLDivElement>(null)
  const google = useRef<any>(null) // { map, marker, geocoder, AutocompleteSuggestion }
  const latestSearch = useRef(0)
  const latestLookup = useRef(0)
  const select = useRef(onLocationSelect)
  const [ready, setReady] = useState(false)
  const [text, setText] = useState('')
  const [suggestions, setSuggestions] = useState<any[]>([])
  const [message, setMessage] = useState('')

  useEffect(() => { select.current = onLocationSelect })

  // Look up the address of a place or a dropped pin, then fill in the form
  const lookup = async (request: any, placeId?: string) => {
    const id = ++latestLookup.current
    const { map, marker, geocoder } = google.current
    setMessage('Getting the address…')
    try {
      const { results } = await geocoder.geocode(request)
      if (id !== latestLookup.current) return
      const pin = placeId ? results[0].geometry.location : marker.getPosition()
      marker.setPosition(pin)
      map.panTo(pin)
      if (placeId) map.setZoom(16)
      setMessage('')
      select.current(toVenue(results[0], pin.lat(), pin.lng(), placeId))
    } catch (e: any) {
      if (id !== latestLookup.current) return
      if (e?.code === 'ZERO_RESULTS') { setMessage('No address found here. Move the pin or type the address below.'); return }
      console.error(e)
      onUnavailable()
    }
  }

  useEffect(() => {
    let closed = false
    const stopListening = onGoogleMapsRefused(onUnavailable)
    const open = async () => {
      try {
        const maps = await loadGoogleMaps()
        const [{ Map }, { Marker }, { Geocoder }, { AutocompleteSuggestion }] = await Promise.all(
          ['maps', 'marker', 'geocoding', 'places'].map(name => maps.importLibrary(name))
        )
        if (closed || !mapBox.current) return
        const map = new Map(mapBox.current, {
          center: BANGALORE, zoom: 13, streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
        })
        const marker = new Marker({ map, position: BANGALORE, draggable: true, title: 'Venue' })
        google.current = { map, marker, geocoder: new Geocoder(), AutocompleteSuggestion }
        marker.addListener('dragend', () => lookup({ location: marker.getPosition() }))
        setReady(true)
      } catch (e) {
        console.error(e)
        if (!closed) onUnavailable()
      }
    }
    open()
    return () => { closed = true; stopListening() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Suggest places shortly after the typing stops
  useEffect(() => {
    const id = ++latestSearch.current
    const input = text.trim()
    if (!ready || input.length < 3) return
    const timer = setTimeout(async () => {
      try {
        const found = await google.current.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input,
          includedRegionCodes: ['in'],
          locationBias: { center: google.current.marker.getPosition(), radius: 50000 },
        })
        if (id !== latestSearch.current) return
        const places = found.suggestions.map((s: any) => s.placePrediction).filter(Boolean)
        setSuggestions(places)
        setMessage(places.length ? '' : 'Nothing found. Try another name, or drag the pin.')
      } catch (e) {
        if (id !== latestSearch.current) return
        console.error(e)
        onUnavailable()
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [text, ready, onUnavailable])

  const type = (value: string) => {
    setText(value)
    setMessage('')
    if (value.trim().length < 3) setSuggestions([])
  }

  const choose = (place: any) => {
    setSuggestions([])
    setText('')
    lookup({ placeId: place.placeId }, place.placeId)
  }

  return (
    <div className="relative rounded-xl border border-gray-200 bg-white overflow-hidden">
      <div className="p-2 border-b border-gray-200">
        <input
          className={`${field} w-full`}
          placeholder="Find the venue on Google Maps"
          aria-label="Find the venue on Google Maps"
          autoComplete="off"
          value={text}
          disabled={!ready}
          onChange={e => type(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); if (suggestions[0]) choose(suggestions[0]) }
            if (e.key === 'Escape' && suggestions.length) { e.stopPropagation(); setSuggestions([]) }
          }}
        />
      </div>

      <div className="relative h-64 w-full bg-gray-200 z-0">
        <div ref={mapBox} className="h-full w-full" />
        {suggestions.length > 0 && (
          <div className="absolute inset-x-2 top-1 max-h-60 overflow-y-auto bg-white border border-gray-300 rounded-lg shadow-xl z-10">
            {suggestions.map(place => (
              <button
                key={place.placeId}
                type="button"
                onClick={() => choose(place)}
                className="w-full min-h-11 text-left px-3 py-2 border-b border-gray-200 hover:bg-leaf-50 text-sm"
              >
                <span className="block font-semibold truncate">{place.mainText?.text || place.text.text}</span>
                {place.secondaryText && <span className="block text-gray-500 truncate">{place.secondaryText.text}</span>}
              </button>
            ))}
            <div translate="no" className="px-3 py-1.5 text-right text-xs text-gray-500">Google Maps</div>
          </div>
        )}
      </div>

      <div className="px-3 py-2 text-sm text-gray-500" role="status">
        {message || (ready ? 'Drag the pin to the exact spot.' : 'Opening Google Maps…')}
      </div>
    </div>
  )
}
