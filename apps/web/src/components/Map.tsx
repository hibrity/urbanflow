import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";

export interface MapMarker {
  lat: number;
  lng: number;
  color: string;
  label?: string;
}

interface MapViewProps {
  markers: MapMarker[];
  center?: [number, number];
  zoom?: number;
  height?: number;
  trail?: Array<{ lat: number; lng: number }>;
}

/** Mapa 2D com tiles OSM (sem API key). Fase 2: Cesium 3D + dados NGSI-LD. */
export function MapView({ markers, center = [-46.6565, -23.5613], zoom = 12, height = 320, trail }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  useEffect(() => {
    if (!container.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap",
          },
        },
        layers: [{ id: "osm", type: "raster", source: "osm" }],
      },
      center,
      zoom,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onReady = () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = markers.map((m) =>
        new maplibregl.Marker({ color: m.color })
          .setLngLat([m.lng, m.lat])
          .setPopup(new maplibregl.Popup({ offset: 12 }).setText(m.label ?? ""))
          .addTo(map)
      );
      if (trail && trail.length >= 2) {
        const src = map.getSource("trail") as maplibregl.GeoJSONSource | undefined;
        const data = { type: "GeoJSON" as const, geometry: { type: "LineString" as const, coordinates: trail.map((p) => [p.lng, p.lat]) } };
        if (src) {
          src.setData({ type: "Feature", properties: {}, geometry: data.geometry });
        } else {
          map.addSource("trail", { type: "geojson", data: { type: "Feature", properties: {}, geometry: data.geometry } });
          map.addLayer({ id: "trail", type: "line", source: "trail", paint: { "line-color": "#7c3aed", "line-width": 3 } });
        }
      }
    };
    if (map.loaded() || map.isStyleLoaded()) onReady();
    else map.on("load", onReady);
  }, [markers, trail]);

  return <div ref={container} style={{ height }} className="w-full rounded-lg border border-slate-200" />;
}
