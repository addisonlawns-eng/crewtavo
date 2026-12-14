/**
 * The Routes page's map: the shop as a square, each stop as a numbered pin in the crew's color, and
 * a line through them in route order (back to the shop when routes end there). The same street map
 * as the schedule's map view (MapLibre, OpenFreeMap). Pins open nothing: the list beside the map is
 * where stops are moved. Loaded only with the Routes page, since MapLibre is large.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

export interface RouteMapStop {
  id: string;
  lat: number;
  lng: number;
  label: string;
  title: string;
  /** Started or finished today: drawn faded and left off the line. */
  done?: boolean;
}

const STREETS = "https://tiles.openfreemap.org/styles/liberty";
const LINE = "route-line";

export default function RouteMap({ shop, back, stops, color }: { shop: { lat: number; lng: number } | null; back: boolean; stops: RouteMapStop[]; color: string }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({ container: el.current, style: STREETS, center: [-97.15, 31.55], zoom: 10, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.on("load", () => {
      map.addSource(LINE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: LINE, type: "line", source: LINE, layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": 4, "line-opacity": ["get", "opacity"] } });
      setReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const key = JSON.stringify([shop, back, stops, color]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers: maplibregl.Marker[] = [];
    if (shop) {
      const box = document.createElement("div");
      box.className = "routes-shop";
      box.title = "Shop";
      markers.push(new maplibregl.Marker({ element: box }).setLngLat([shop.lng, shop.lat]).addTo(map));
    }
    for (const s of stops) {
      const pin = document.createElement("div");
      pin.className = "schedule-pin";
      pin.textContent = s.label;
      pin.title = s.title;
      pin.style.setProperty("--crew", color);
      if (s.done) pin.style.opacity = "0.45";
      markers.push(new maplibregl.Marker({ element: pin }).setLngLat([s.lng, s.lat]).addTo(map));
    }
    const ahead = stops.filter((s) => !s.done);
    const path = [...(shop ? [shop] : []), ...ahead, ...(shop && back && ahead.length ? [shop] : [])].map((p) => [p.lng, p.lat]);
    if (ready) {
      (map.getSource(LINE) as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: path.length > 1 ? [{ type: "Feature", properties: { color, opacity: 0.8 }, geometry: { type: "LineString", coordinates: path } }] : [],
      });
    }
    const all = [...(shop ? [shop] : []), ...stops];
    if (all.length) {
      const bounds = new maplibregl.LngLatBounds();
      for (const p of all) bounds.extend([p.lng, p.lat]);
      map.fitBounds(bounds, { padding: 48, maxZoom: 14, duration: 0 });
    }
    return () => markers.forEach((m) => m.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  if (failed) return <p className="muted">This browser can't show the map (WebGL is turned off or not supported).</p>;
  return <div ref={el} className="schedule-map routes-map" role="region" aria-label="Map of the route" />;
}
